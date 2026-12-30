#!/bin/sh
# ./demo platform [up|down]: a throwaway Kubernetes cluster (kind) with adam-platform's operator and one agent on it.
# It joins the demo's network: the agent calls the demo's gateway, and the demo's chat finds the agent in the operator's registry.
set -eu
cd "$(dirname "$0")/.."
name=adam-demo
node=$name-control-plane
version=0.31.0
charts=${ADAM_PLATFORM_CHARTS:-oci://ghcr.io/vymalo/another-agentic-platform/charts}
operator=${ADAM_PLATFORM_IMAGE:-ghcr.io/vymalo/another-agentic-platform/operator}
agent=${ADAM_AGENT_IMAGE:-ghcr.io/vymalo/another-adam-rs/agent:0.59.0}
mkdir -p .platform
export KUBECONFIG="$PWD/.platform/kubeconfig"   # your own kubeconfig is not touched

for tool in kind kubectl helm; do
  command -v $tool >/dev/null || { echo "$tool is missing. The README says which versions work." >&2; exit 2; }
done

case "${1:-up}" in
  up)
    docker network inspect ${name}_default >/dev/null 2>&1 || { echo "Start the demo first: ./demo up" >&2; exit 2; }
    kind get clusters 2>/dev/null | grep -qx $name || kind create cluster --name $name --config platform/kind.yaml
    kind export kubeconfig --name $name >/dev/null 2>&1
    docker network connect --alias planner.adam.svc ${name}_default $node 2>/dev/null || true   # already connected is fine
    for image in "$operator:$version" "$agent"; do
      docker image inspect "$image" >/dev/null 2>&1 || docker pull --platform linux/amd64 "$image"
      docker save "$image" | docker exec -i $node ctr --namespace=k8s.io images import - >/dev/null
    done

    helm template aap-operator-crds "$charts/aap-operator-crds" --version $version | kubectl apply --server-side -f - >/dev/null
    kubectl wait --for=condition=Established --timeout=60s crd/agentservices.agents.vymalo.com \
      crd/agentconfigs.agents.vymalo.com crd/modelendpoints.agents.vymalo.com >/dev/null
    kubectl create namespace adam --dry-run=client -o yaml | kubectl apply -f - >/dev/null
    kubectl config set-context --current --namespace=adam >/dev/null
    # Made-up values, like every other key of the demo.
    secret() { kubectl create secret generic "$@" --dry-run=client -o yaml | kubectl apply -f - >/dev/null; }
    secret registry-token --from-literal=token=demo-registry-token
    secret planner --from-literal=a2a-token=demo-planner-token --from-literal=model-key=demo-key-team \
      --from-literal=database=postgres://postgres:demo@postgres:5432/planner
    helm upgrade --install aap-operator "$charts/aap-operator" --version $version --namespace adam \
      --set "image.repository=$operator" -f platform/operator.values.yaml --wait --timeout 300s >/dev/null
    kubectl apply -f platform/ports.yaml >/dev/null
    sed "s#__AGENT_IMAGE__#$agent#" platform/agent.yaml | kubectl apply -f -
    kubectl wait agentservice/planner --for=condition=Ready --timeout=300s
    kubectl get agentservice planner
    printf '\nPlanner is now in the chat: http://127.0.0.1:8080 (reload the page)\nLook inside: KUBECONFIG=%s kubectl get pods\n' "$KUBECONFIG"
    ;;
  down) kind delete cluster --name $name; rm -rf .platform ;;
  *) echo "usage: ./demo platform [up|down]" >&2; exit 2 ;;
esac
