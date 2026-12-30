# Vendored files

Copies from [adam-system](https://github.com/adam-gateway/adam-system) at commit
`f40d53020eec0fdd12c266c2cedb38213a50d026`, dual-licensed Apache-2.0 or MIT (the licences are beside them). Don't edit
them here: change them upstream, then copy again.

| Here | Upstream |
|---|---|
| `adam-system/mock-oidc`, `mock-mcp-search`, `model-unwrap`, `searxng`, `searxng-mcp` | `dev/` (tests left out) |
| `adam-system/coder/{agent,coder-agent,git-server}` | `dev/coder/` |
| `adam-system/coder/{mock-github,mock-github-mcp}` | `dev/coder/wiremock/` |
| `adam-system/agents` | `dev/agents/` |
| `adam-system/scripted-model/chat` | `dev/wiremock/model/mappings` |
| `adam-system/scripted-model/coder` | `dev/coder/wiremock/mock-openai/mappings` |

`config/grafana/adam-gateway.json` is `charts/adam-gateway/dashboards/adam-gateway.json` of
[adam-gateway](https://github.com/adam-gateway/adam-gateway) at `195db3726fbe1526dfd51c4d16101bc7652f0e36` (Apache-2.0).
`config/grafana/adam-treasury.json` is `deploy/dashboards/adam-treasury-service.json` of
[adam-treasury](https://github.com/adam-gateway/adam-treasury) at `817f63f9efbc05cf67a45f85c45cc1c1e45493f2`.
This one is unchanged. In the gateway's, only the data source was set to the demo's Prometheus.
