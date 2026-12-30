// The demo console: one page that shows money, models and messages move. Node only, no dependencies.
// It plays three parts: the operator who reads the ledger, a developer with an API key, and a person's two devices.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { decode, encode } from "./cbor.mjs";

const TREASURY = "http://adam-treasury:8080";
const GATEWAY = "http://edge:8088";
const BEACON = "adam-beacon";
const ACCOUNTS = ["demo-team", "alice", "trial"];
const KEYS = { "demo-team": "demo-key-team", alice: "demo-key-alice", trial: "demo-key-trial" };
const page = readFileSync(new URL("./index.html", import.meta.url));

async function treasury(procedure, owner, args) {
  const r = await fetch(`${TREASURY}/v1/$procs/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-account-id": owner, "x-edge-sub": owner },
    body: JSON.stringify({ args }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`${procedure}: ${r.status}`);
  return r.json();
}

// ---- A person's devices, on the relay. In production the edge stamps these headers after it checked the device.
const devices = {};
function device(name, kind) {
  const d = (devices[name] = { name, kind, online: false, wanted: true, messages: [], ws: null });
  d.connect = () => {
    if (!d.wanted || d.ws) return;
    const ws = new WebSocket(`ws://${BEACON}:8500/relay/v1/connect`, {
      headers: { "x-edge-verified": "1", "x-edge-sub": "alice", "x-edge-device": name, "x-edge-kind": kind },
    });
    d.ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onmessage = (e) => {
      const frame = decode(Buffer.from(e.data));
      if (frame[0] === 0) d.online = true;
      if (frame[0] === 1) {
        const [, delivery, [, , , topic, created, , payload]] = frame;
        d.messages.unshift({ topic, text: Buffer.from(payload).toString(), sent: Number(created), received: Date.now() });
        d.messages.length = Math.min(d.messages.length, 8);
        ws.send(encode([2, [delivery]])); // acknowledged: the relay may forget it now
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      d.online = false;
      if (d.ws === ws) d.ws = null;
      if (d.wanted) setTimeout(d.connect, 2000);
    };
  };
  d.set = (on) => {
    d.wanted = on;
    if (on) d.connect();
    else d.ws?.close();
  };
  d.connect();
}
device("alice-laptop", "desktop");
device("alice-phone", "android");

async function notify(topic, text) {
  const r = await fetch(`http://${BEACON}:8501/internal/v1/notify`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-edge-verified": "1", "x-edge-sub": "svc:demo-console", "x-edge-kind": "svc" },
    body: JSON.stringify({ id: randomBytes(16).toString("hex"), account: "alice", topic, ttlSecs: 3600, payload: Buffer.from(text).toString("base64url") }),
  });
  return { status: r.status, body: await r.json() };
}

async function state() {
  const accounts = await Promise.all(
    ACCOUNTS.map(async (owner) => {
      const v = await treasury("getAllowed", owner, { owner, member: owner });
      return { owner, balanceMicros: Number(v.balanceMicros), spentMicros: Number(v.memberSpentMicros), allowed: v.allowed };
    }),
  );
  const models = await (await fetch(`${GATEWAY}/openai/v1/models`, { headers: { authorization: `Bearer ${KEYS.alice}` } })).json();
  return {
    accounts,
    models: models.data.map((m) => ({ id: m.id, name: m.name })),
    devices: Object.values(devices).map(({ name, kind, online, messages }) => ({ name, kind, online, messages })),
  };
}

async function body(req) {
  let text = "";
  for await (const c of req) if ((text += c).length > 20000) throw new Error("too large");
  return JSON.parse(text || "{}");
}

http
  .createServer(async (req, res) => {
    const json = (status, value) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(value));
    };
    try {
      const { pathname } = new URL(req.url, "http://x");
      if (req.method === "GET" && pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(page);
      }
      if (req.method === "GET" && pathname === "/api/state") return json(200, await state());
      // Only this page may act: a JSON body forces other sites' browsers to ask first, and nothing here says yes.
      if (req.method !== "POST" || !String(req.headers["content-type"]).startsWith("application/json")) return json(404, { error: "not found" });
      const input = await body(req);
      if (pathname === "/api/notify") return json(200, await notify("demo.note", String(input.text ?? "").slice(0, 500)));
      if (pathname === "/api/device") {
        if (!Object.hasOwn(devices, input.name)) return json(404, { error: "no such device" });
        devices[input.name].set(Boolean(input.online));
        return json(200, {});
      }
      if (pathname === "/api/ask") {
        if (!Object.hasOwn(KEYS, input.account)) return json(404, { error: "no such account" });
        const anthropic = input.api === "anthropic";
        const upstream = await fetch(GATEWAY + (anthropic ? "/anthropic/v1/messages" : "/openai/v1/responses"), {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${KEYS[input.account]}`, "anthropic-version": "2023-06-01" },
          body: JSON.stringify(
            anthropic
              ? { model: input.model, max_tokens: 1024, messages: [{ role: "user", content: input.text }] }
              : { model: input.model, input: input.text },
          ),
        });
        const answer = await upstream.json();
        const text = anthropic
          ? answer.content?.map((c) => c.text ?? "").join("")
          : answer.output?.flatMap((o) => o.content ?? []).map((c) => c.text ?? "").join("");
        return json(200, { status: upstream.status, text, usage: answer.usage, error: answer.error });
      }
      json(404, { error: "not found" });
    } catch (e) {
      json(502, { error: e.message });
    }
  })
  .listen(8090, "0.0.0.0", () => console.log("console on 8090"));
