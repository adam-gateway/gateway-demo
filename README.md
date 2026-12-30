# Adam demo

The open-source Adam products working together on one machine. You chat with agents, every model call goes through one
gateway, an account pays for it, and a dashboard shows it. It starts with one command and needs no account and no model
key: a scripted model answers. [Use a real model](#use-a-real-model) when you want real answers.

## Start

You need Docker with Compose 2.24 or later, about 4 GB of free memory and 10 GB of disk. The images are built for
Intel and AMD processors; Docker emulates them on Apple silicon, which is slower.

```sh
git clone https://github.com/adam-gateway/gateway-demo.git
cd gateway-demo
./demo up
```

| Open | What it is |
|---|---|
| <http://127.0.0.1:8090> | The demo page: balances, a model call, messages to devices |
| <http://127.0.0.1:8080> | The chat with the agents. You are signed in as a demo user |
| <http://127.0.0.1:3000> | Dashboards of the gateway and the billing (Grafana, folder "Adam") |

`./demo check` walks through everything below and says what works.

## What to show

1. **One model, two protocols.** On the demo page, send a message as `alice` with OpenAI Responses, then with Anthropic
   Messages. The same model answers both, and Alice's balance goes down.
2. **No credit, no call.** Send a few messages as `trial`. The account runs out and the gateway refuses the next call.
3. **Agents on the same gateway.** In the chat, say hello to Chat, or ask the Researcher "Who won the football world cup
   in 2014?". The `demo-team` account pays.
4. **An agent that changes code.** Choose Adam and send:
   > In http://git-server:8080/local/sandbox.git (base branch main), add a file hello.txt containing the single line
   > hello. Run the checks and open a pull request.

   Adam clones the repository, commits on a new branch and runs the checks. Its branch is on <http://127.0.0.1:8093>.
5. **A message that waits.** On the demo page, switch Alice's phone off, send a message and switch it on again. The relay
   kept the message.
6. **An agent on Kubernetes.** Run `./demo platform`, reload the chat and choose Planner. See [below](#agents-on-kubernetes).

## What runs

| Product | Its part here |
|---|---|
| [adam-gateway](https://github.com/adam-gateway/adam-gateway) | The one way to the models: checks the balance, sends the call, reports the tokens |
| [adam-treasury](https://github.com/adam-gateway/adam-treasury) | Accounts, prices and balances |
| [adam-system](https://github.com/adam-gateway/adam-system) | The chat, and the orchestrator that gives work to agents |
| [adam-rs](https://github.com/adam-gateway/adam-rs) | The agents: Chat, Researcher, Adam and Planner |
| [adam-beacon](https://github.com/adam-gateway/adam-beacon) | The relay that keeps messages until a device has them |
| [adam-platform](https://github.com/adam-gateway/adam-platform) | Runs agents on Kubernetes (only with `./demo platform`) |

[adam-stream](https://github.com/adam-gateway/adam-stream) is a library, so it has no container of its own.

`compose.yaml` holds the containers and `config/` their settings. Read those two to see how the parts connect.

## Call the gateway yourself

The model API is at `http://127.0.0.1:8088`. Three made-up keys work: `demo-key-alice`, `demo-key-team` and `demo-key-trial`.

```sh
curl http://127.0.0.1:8088/openai/v1/responses \
  -H 'Authorization: Bearer demo-key-alice' -H 'Content-Type: application/json' \
  -d '{"model": "demo-assistant", "input": "Say hello."}'

curl http://127.0.0.1:8088/anthropic/v1/messages \
  -H 'x-api-key: demo-key-alice' -H 'Content-Type: application/json' \
  -d '{"model": "demo-assistant", "max_tokens": 200, "messages": [{"role": "user", "content": "Say hello."}]}'
```

## Use a real model

```sh
cp .env.example .env      # then fill in the address, the key and the model
./demo up --live
```

Any endpoint that speaks OpenAI's Chat Completions works. The Researcher then searches the real web through SearXNG.
Your provider bills you for these calls. The balances in the demo are play money and use the demo's own prices.
`./demo up` goes back to the scripted model.

## Agents on Kubernetes

```sh
./demo platform           # needs kind 0.33, kubectl 1.37 and Helm 4.3.2 or later
```

This makes a throwaway cluster in Docker, installs the operator of adam-platform and applies
[`platform/agent.yaml`](platform/agent.yaml). The operator starts the agent Planner and lists it. The chat reads that list,
so Planner appears there without a restart. Your own Kubernetes settings are not touched. `./demo platform down` removes it.

## Stop

`./demo down` stops everything and keeps the chats and balances. `./demo reset` also deletes those.

## What is not real

- The keys, passwords and sign-in are made up and public. Everything listens on `127.0.0.1` only. Don't put this on a server.
- GitHub is a stand-in: Adam's branch and commit are real, on the local Git server, but the pull request is only answered for.
- The edge in `config/edge.Caddyfile` knows three fixed keys. A real one looks keys up and checks signatures.
- The scripted model knows a few answers. It greets, searches and does the one code change above.
- `vendor/` holds the stand-ins, copied from adam-system. [vendor/README.md](vendor/README.md) says from where.

## When something is off

- `docker compose ps -a` shows what is not running, and `docker compose logs <name>` says why.
- "Port is already allocated": something else uses 3000, 8080, 8088, 8090, 8093 or 8099. Stop it, then start again.
- To use other images, set the variables in `.env.example`.

## Licence

[Apache 2.0](LICENSE). The files in `vendor/` keep their own licences, named in [vendor/README.md](vendor/README.md).
