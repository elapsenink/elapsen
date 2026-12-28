#!/bin/bash
# Deploy ElapsenVault to Ink and connect it to the elapsen.cloud node in one go.
# Run from your own machine: ./contracts/deploy-and-connect.sh
# The deployer key is read without echo, kept only in this process, and never written to disk or sent to the server.
set -euo pipefail
cd "$(dirname "$0")"
HOST="${ELAPSEN_SSH:?set ELAPSEN_SSH to your node server, e.g. ELAPSEN_SSH=root@1.2.3.4}"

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
# write the vault into the node service and restart it
ssh "$HOST" "sed -i -e 's|^#\\?Environment=ELAPSEN_CHAIN_RPC=.*|Environment=ELAPSEN_CHAIN_RPC=https://rpc-gel.inkonchain.com|' -e 's|^#\\?Environment=ELAPSEN_CHAIN_ID=.*|Environment=ELAPSEN_CHAIN_ID=57073|' -e 's|^#\\?Environment=ELAPSEN_VAULT=.*|Environment=ELAPSEN_VAULT=$VAULT|' -e 's|^#\\?Environment=ELAPSEN_VAULT_FROM=.*|Environment=ELAPSEN_VAULT_FROM=$FROM|' -e 's|^#\\?Environment=ELAPSEN_TOKEN=.*|Environment=ELAPSEN_TOKEN=0x2D270e6886d130D724215A266106e6832161EAEd|' -e 's|^#\\?Environment=ELAPSEN_FUND_URL=.*|Environment=ELAPSEN_FUND_URL=https://elapsen.cloud/fund|' /etc/systemd/system/elapsen.service && systemctl daemon-reload && systemctl restart elapsen && sleep 2 && curl -fsS http://127.0.0.1:8787/v1/node"
echo
echo "Done. Deposits: https://elapsen.cloud/fund"
