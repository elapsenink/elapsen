#!/bin/bash
# Deploy ElapsenVault to Ink and connect it to the elapsen.cloud node in one go.
# Run from your own machine: ./contracts/deploy-and-connect.sh
# The deployer key is read without echo, kept only in this process, and never written to disk or sent to the server.
set -euo pipefail
cd "$(dirname "$0")"
HOST="${ELAPSEN_SSH:?set ELAPSEN_SSH to your node server, e.g. ELAPSEN_SSH=root@1.2.3.4 (and ELAPSEN_SSH_KEY=~/.ssh/key if it needs one)}"

read -r -p "Owner address (who may withdraw, 0x…): " OWNER
[[ "$OWNER" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "That is not an address."; exit 2; }
read -r -s -p "Deployer private key (hidden, needs a little ETH on Ink for gas): " DEPLOYER_KEY; echo
export DEPLOYER_KEY OWNER
trap 'unset DEPLOYER_KEY' EXIT

[ -d node_modules ] || npm ci --silent
echo "Deploying…"
OUT=$(npx hardhat run scripts/deploy.js --network ink 2>&1) || { echo "$OUT" | grep -v -i key; exit 1; }
unset DEPLOYER_KEY
echo "$OUT" | grep ElapsenVault
VAULT=$(echo "$OUT" | sed -nE 's/.*ELAPSEN_VAULT=(0x[0-9a-fA-F]{40}).*/\1/p')
FROM=$(echo "$OUT" | sed -nE 's/.*ELAPSEN_VAULT_FROM=([0-9]+).*/\1/p')
[ -n "$VAULT" ] && [ -n "$FROM" ] || { echo "Could not read the vault address from the deploy output."; exit 1; }

echo "Connecting $VAULT (block $FROM) to the node…"
SSH=(ssh ${ELAPSEN_SSH_KEY:+-i "$ELAPSEN_SSH_KEY"} "$HOST")
# Two layouts: the elapsen.cloud server (services elapsen-node + elapsen-site), or a self-hosted node (service elapsen, deploy/elapsen.service).
"${SSH[@]}" "VAULT=$VAULT FROM=$FROM bash -s" <<'REMOTE'
set -euo pipefail
TOKEN=0x2D270e6886d130D724215A266106e6832161EAEd
if [ -f /etc/systemd/system/elapsen-node.service ]; then
  U=/etc/systemd/system/elapsen-node.service
  sed -i -E "s|ELAPSEN_VAULT=[^ ]*|ELAPSEN_VAULT=$VAULT|; s|ELAPSEN_VAULT_FROM=[^ ]*|ELAPSEN_VAULT_FROM=$FROM|" "$U"
  grep -q "ELAPSEN_VAULT=$VAULT" "$U" || { echo "Could not write the vault into $U"; exit 1; }
  mkdir -p /etc/systemd/system/elapsen-site.service.d
  printf '[Service]\nEnvironment=ELAPSEN_VAULT=%s ELAPSEN_NODE_URL=https://elapsen.cloud\n' "$VAULT" > /etc/systemd/system/elapsen-site.service.d/vault.conf
  systemctl daemon-reload; systemctl restart elapsen-node elapsen-site; sleep 3
  PORT=$(grep -o 'ELAPSEN_PORT=[0-9]*' "$U" | head -1 | cut -d= -f2)
else
  U=/etc/systemd/system/elapsen.service
  set_env() { if grep -q "^#\?Environment=$1=" "$U"; then sed -i "s|^#\?Environment=$1=.*|Environment=$1=$2|" "$U"; else sed -i "/^\[Service\]/a Environment=$1=$2" "$U"; fi; }
  set_env ELAPSEN_CHAIN_RPC https://rpc-gel.inkonchain.com; set_env ELAPSEN_CHAIN_ID 57073; set_env ELAPSEN_VAULT "$VAULT"; set_env ELAPSEN_VAULT_FROM "$FROM"
  set_env ELAPSEN_TOKEN "$TOKEN"; set_env ELAPSEN_FUND_URL https://elapsen.cloud/fund
  systemctl daemon-reload; systemctl restart elapsen; sleep 3
  PORT=$(grep -o 'ELAPSEN_PORT=[0-9]*' "$U" | head -1 | cut -d= -f2); PORT=${PORT:-8787}
fi
curl -fsS "http://127.0.0.1:$PORT/v1/node" | grep -o '"deposit":{[^}]*}' || { echo "The node is up but does not report the vault yet."; exit 1; }
REMOTE
echo
echo "Done. Deposits: https://elapsen.cloud/fund"
