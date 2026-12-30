#!/bin/sh
# Opens the demo's accounts, gives them credit and loads the prices. Safe to run again: every write has an id.
set -eu
T=http://adam-treasury:8080
call() { # procedure, key, args
  code=$(curl -s -o /tmp/answer -w '%{http_code}' -X POST "$T/v1/\$procs/$1" -H 'content-type: application/json' \
    -H 'x-edge-sub: demo-operator' -H "idempotency-key: $2" -d "{\"args\":$3}")
  [ "$code" = 200 ] || { echo "$1 answered $code: $(cat /tmp/answer)" >&2; exit 1; }
}
until curl -sf "$T/readyz" >/dev/null; do sleep 1; done

account() { # owner, micro-euros (1 EUR = 1000000)
  call openAccount "open-$1" "{\"accountId\":\"$1-eur\",\"owner\":\"$1\",\"currency\":\"EUR\",\"label\":\"main\"}"
  call grantCredit "credit-$1" "{\"creditId\":\"welcome-$1\",\"source\":\"promotion\",\"owner\":\"$1\",\"currency\":\"EUR\",\"label\":\"main\",\"amountMicros\":\"$2\"}"
  echo "account $1"
}
account demo-team 25000000   # 25.00 EUR: pays for the agents
account alice     10000000   # 10.00 EUR: a developer with an API key
account trial         1000   #  0.001 EUR: runs out after a few calls, on purpose

if [ -f /state/prices-loaded ]; then echo "prices already loaded"; exit 0; fi
from=$(date -u -d "@$(($(date +%s) + 3))" +%Y-%m-%dT%H:%M:%SZ)
yaml="effective_from: \\\"$from\\\"\\nmeters:\\n"
for m in input cached output; do yaml="$yaml  - {name: tokens.$m, unit: token, dimensions: [model]}\\n"; done
yaml="${yaml}prices:\\n"
for model in demo-assistant demo-chat demo-researcher demo-title demo-coder; do
  for p in input:2000000 cached:200000 output:10000000; do   # micro-euros per million tokens
    yaml="$yaml  - {meter: tokens.${p%%:*}, currency: EUR, dimensions: {model: $model}, price_micros: ${p##*:}, per: 1000000}\\n"
  done
done
call loadPriceList "prices-$from" "{\"yaml\":\"$yaml\"}"
sleep 4
touch /state/prices-loaded
echo "prices loaded"
