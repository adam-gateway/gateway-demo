// ./demo check: walks through the whole demo and says what works. Runs inside the console's container.
// With a real model (--live) an answer's words differ, so it checks what happened, not what was said.
import { randomUUID } from "node:crypto";
import { decodeAll } from "./cbor.mjs";
const CONSOLE = "http://127.0.0.1:8090", MODELS = "http://edge:8088", CHAT = "http://edge:8080";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, body, headers = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(300000) });
const state = async () => (await fetch(`${CONSOLE}/api/state`)).json();
const account = async (name) => (await state()).accounts.find((a) => a.owner === name);
async function until(what, test, seconds = 20) {
  for (let i = 0; i < seconds * 2; i++) { const v = await test(); if (v) return v; await sleep(500); }
  throw new Error(`${what} did not happen in ${seconds} s`);
}
let failed = 0;
async function step(name, run) {
  try { console.log(`ok    ${name}${await run().then((x) => (x ? `: ${x}` : ""))}`); }
  catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
}
const must = (ok, why) => { if (!ok) throw new Error(why); };
const key = (k) => ({ authorization: `Bearer ${k}` });
const eur = (m) => `EUR ${(m / 1e6).toFixed(6)}`;

await step("a call without a key is refused, whatever it claims to be", async () => {
  const r = await fetch(`${MODELS}/openai/v1/models`, { headers: { "x-account-id": "alice", "x-edge-verified": "1" } });
  must(r.status === 401, `got ${r.status}`);
});
await step("one model answers on both protocols, and Alice pays", async () => {
  const before = (await account("alice")).balanceMicros;
  const a = await post(`${MODELS}/openai/v1/responses`, { model: "demo-assistant", input: "Say hello." }, key("demo-key-alice"));
  must(a.status === 200, `Responses: ${a.status} ${await a.text()}`);
  const b = await post(`${MODELS}/anthropic/v1/messages`, { model: "demo-assistant", max_tokens: 512, messages: [{ role: "user", content: "Say hello." }] }, { "x-api-key": "demo-key-alice" });
  must(b.status === 200, `Messages: ${b.status} ${await b.text()}`);
  const after = await until("the charge", async () => { const x = (await account("alice")).balanceMicros; return x < before ? x : 0; });
  return `${eur(before)} to ${eur(after)}`;
});
await step("a streamed answer arrives in pieces", async () => {
  const r = await post(`${MODELS}/openai/v1/responses`, { model: "demo-assistant", input: "Say hello.", stream: true }, key("demo-key-alice"));
  const text = await r.text();
  must(text.includes("response.output_text.delta") && text.includes("response.completed"), text.slice(0, 300));
});
await step("the trial account is refused once its credit is used up", async () => {
  for (let i = 1; i <= 30; i++) {
    const r = await post(`${MODELS}/openai/v1/responses`, { model: "demo-assistant", input: "Say hello." }, key("demo-key-trial"));
    if (r.status === 402) return (await r.json()).error.code;
    must(r.status === 200, `got ${r.status}`);
    await sleep(700);
  }
  throw new Error("30 calls and still not refused");
});
await step("a message waits for a device that is off", async () => {
  const phone = async () => (await state()).devices.find((d) => d.name === "alice-phone");
  const text = `check ${randomUUID().slice(0, 8)}`;
  await post(`${CONSOLE}/api/device`, { name: "alice-phone", online: false });
  await until("switching off", async () => !(await phone()).online);
  await post(`${CONSOLE}/api/notify`, { text });
  await sleep(2000);
  must(!(await phone()).messages.some((m) => m.text === text), "it arrived while the phone was off");
  await post(`${CONSOLE}/api/device`, { name: "alice-phone", online: true });
  await until("delivery", async () => (await phone()).messages.some((m) => m.text === text));
});

const token = (await (await fetch("http://mock-oidc:8080/token", {
  method: "POST",
  body: new URLSearchParams({ grant_type: "client_credentials", client_id: "demo-chat", client_secret: "demo-client-secret", user: "demo@example.com" }),
})).json()).access_token;
async function ask(agent, content) {
  const r = await post(`${CHAT}/rpc/procedure.runAgent`, { agentId: agent, body: {
    threadId: randomUUID(), runId: randomUUID(), state: {}, tools: [], context: [], forwardedProps: {},
    messages: [{ id: randomUUID(), role: "user", content }],
  } }, { ...key(token), accept: "application/cbor-seq, application/json" });
  const answer = Buffer.from(await r.arrayBuffer());
  must(r.ok, `${r.status} ${answer.toString().slice(0, 300)}`);
  const events = decodeAll(answer).map((frame) => frame.event).filter(Boolean);
  const end = events.findLast((e) => e.type === "RUN_FINISHED" || e.type === "RUN_ERROR");
  must(end?.type === "RUN_FINISHED" && end.outcome?.type === "success", `ended with ${JSON.stringify(end)?.slice(0, 400)}`);
  return events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT").map((e) => e.delta).join("").trim().replace(/\s+/g, " ").slice(0, 140);
}
await step("the chat agent answers, and the team pays", async () => {
  const before = (await account("demo-team")).balanceMicros;
  const said = await ask("chat", "Hello, who are you?");
  await until("the charge", async () => (await account("demo-team")).balanceMicros < before);
  return said;
});
await step("the researcher searches and names a source", () => ask("researcher", "Who won the football world cup in 2014?"));
await step("Adam changes code: branch, checks, commit, pull request", async () => {
  const refs = async () => (await fetch("http://git-server:8080/local/sandbox.git/info/refs?service=git-upload-pack")).text();
  const count = (t) => new Set(t.match(/refs\/heads\/agent\/[^\s\0]+/g)).size;
  const before = count(await refs());
  const said = await ask("adam", "In http://git-server:8080/local/sandbox.git (base branch main), add a file hello.txt containing the single line hello. Run the checks and open a pull request.");
  must(count(await refs()) > before, `no new branch on the Git server; Adam said: ${said}`);
  return said;
});
// Only when ./demo platform runs: its registry is what makes Planner known to the chat.
const platform = await fetch("http://planner.adam.svc:8081/registry/v1/agents", { headers: key("demo-registry-token"), signal: AbortSignal.timeout(5000) }).catch(() => null);
if (platform?.ok) await step("an agent on Kubernetes answers in the same chat, and the team pays", async () => {
  const before = (await account("demo-team")).balanceMicros;
  const said = await ask("planner", "Hello, who are you?");
  await until("the charge", async () => (await account("demo-team")).balanceMicros < before);
  return said;
});
else console.log("skip  the agent on Kubernetes: ./demo platform is not running");
await step("the calls are measured", () => until("a metric of the gateway in Prometheus", async () => {
  const r = await fetch("http://observability:9090/api/v1/query?query=sum(llm_debit_total)").catch(() => null);
  const v = (await r?.json())?.data?.result?.[0]?.value?.[1];
  return v && `${v} charges counted`;
}, 75));
console.log(failed ? `\n${failed} checks failed.` : "\nEverything works.");
process.exit(failed ? 1 : 0);
