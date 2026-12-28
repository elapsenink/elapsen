#!/usr/bin/env node
// Elapsen Cloud node.
//   node server/main.js                          serve the API
//   node server/main.js credit <account> <USDC>  add funds to an account (operator only, runs against the local ledger)
//   node server/main.js account <account>        show an account
// Config (env): ELAPSEN_HOST 127.0.0.1, ELAPSEN_PORT 8787, ELAPSEN_DATA ./data, ELAPSEN_RATE 0.0004,
//   ELAPSEN_RUNNER docker|bwrap|process (bwrap: ELAPSEN_BOXES dir, ELAPSEN_SECCOMP bpf file, ELAPSEN_PYTHON / ELAPSEN_NODE_BIN dirs), ELAPSEN_NETWORK none, ELAPSEN_MEMORY 512m, ELAPSEN_CPUS 1,
//   ELAPSEN_PIDS 256, ELAPSEN_DOCKER_RUNTIME (e.g. runsc for gVisor), ELAPSEN_MAX_SESSIONS 20, ELAPSEN_MAX_PER_ACCOUNT 3, ELAPSEN_IDLE 300, ELAPSEN_MAX_BUDGET 10, ELAPSEN_CURRENCY USDC,
//   ELAPSEN_TRIAL 0.02 (free credit for a new account, once; ELAPSEN_TRIAL_PER_CLIENT 2 per address per day, ELAPSEN_TRIAL_DAY 1 USDC per day in all),
//   ELAPSEN_RATE_LIMIT 240 (requests per minute per client address, 0 = off)
// On-chain deposits (all four to enable): ELAPSEN_CHAIN_RPC, ELAPSEN_CHAIN_ID, ELAPSEN_VAULT, ELAPSEN_VAULT_FROM (deploy block),
//   plus ELAPSEN_TOKEN (shown to depositors) and ELAPSEN_CONFIRMATIONS (default 3)
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { nodeKey } from "../src/receipt.js";
import { toMicro, fromMicro } from "../src/index.js";
import { openLedger } from "./ledger.js";
import { dockerRunner, bwrapRunner, processRunner } from "./runner.js";
import { createApp } from "./app.js";
import { watchDeposits } from "./deposits.js";

const env = process.env;
const data = resolve(env.ELAPSEN_DATA || "data");
const ledger = openLedger(join(data, "ledger.db"));
const [cmd, ...args] = process.argv.slice(2);
// Private mode (ELAPSEN_PRIVATE=1): only accounts listed in data/allow.txt may open sessions; edit it with allow/deny.
const ALLOW = join(data, "allow.txt");
const readAllow = () => new Set((existsSync(ALLOW) ? readFileSync(ALLOW, "utf8") : "").split(/\s+/).filter((x) => /^0x[0-9a-f]{40}$/.test(x)));
if (cmd === "allow" || cmd === "deny") {
  const acct = (args[0] ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(acct)) { console.error(`usage: ${cmd} <account 0x…40 hex>`); process.exit(2); }
  const set = readAllow(); cmd === "allow" ? set.add(acct) : set.delete(acct);
  writeFileSync(ALLOW, [...set].join("\n") + "\n", { mode: 0o600 });
  console.log(`${cmd === "allow" ? "allowed" : "removed"} ${acct} · ${set.size} account(s) on the list`);
  process.exit(0);
}

if (cmd === "credit") {
  const [account, amount, ...note] = args;
  if (!/^0x[0-9a-f]{40}$/.test(account ?? "") || !amount) { console.error("usage: credit <account 0x…40 hex> <USDC> [note]"); process.exit(2); }
  const a = ledger.credit(account, toMicro(amount), note.join(" "));
  const cur = env.ELAPSEN_CURRENCY || "USDC";
  console.log(`credited ${amount} ${cur} · ${a.id} balance ${fromMicro(a.balance, 6)} ${cur}`);
  process.exit(0);
}
if (cmd === "account") {
  const a = ledger.account(args[0] ?? "");
  if (!a) { console.error("no such account"); process.exit(1); }
  const cur = env.ELAPSEN_CURRENCY || "USDC";
  console.log(`${a.id}\nbalance ${fromMicro(a.balance, 6)} ${cur}\nheld    ${fromMicro(a.held, 6)} ${cur}`);
  process.exit(0);
}
if (cmd) { console.error(`unknown command "${cmd}"`); process.exit(2); }

const host = env.ELAPSEN_HOST || "127.0.0.1", port = Number(env.ELAPSEN_PORT || 8787);
const kind = env.ELAPSEN_RUNNER || "docker";
if (kind === "process" && !["127.0.0.1", "::1", "localhost"].includes(host)) {
  console.error("refusing to start: the process runner has no isolation and may only listen on localhost");
  process.exit(1);
}
const bwrapWorkers = () => {
  const py = env.ELAPSEN_PYTHON, nd = env.ELAPSEN_NODE_BIN;   // dirs holding a python3 / node binary, mounted read-only
  return {
    python: { label: env.ELAPSEN_PYTHON_LABEL || "python3", path: py ? [py] : [] },
    node: { label: env.ELAPSEN_NODE_LABEL || "node", path: nd ? [nd] : [] },
    shell: { label: "sh", path: [] },
  };
};
const runner = kind === "process" ? processRunner()
  : kind === "bwrap" ? bwrapRunner({ root: env.ELAPSEN_BOXES || join(data, "boxes"), workers: bwrapWorkers(), seccomp: env.ELAPSEN_SECCOMP || "",
    nproc: Number(env.ELAPSEN_PIDS || 64), extraRo: (env.ELAPSEN_RO || "").split(",").filter(Boolean) })
  : dockerRunner({ network: env.ELAPSEN_NETWORK || "none", memory: env.ELAPSEN_MEMORY || "512m", cpus: env.ELAPSEN_CPUS || "1",
    pids: Number(env.ELAPSEN_PIDS || 256), runtime: env.ELAPSEN_DOCKER_RUNTIME || "" });
const key = nodeKey(data);
const currency = env.ELAPSEN_CURRENCY || "USDC";
const deposit = env.ELAPSEN_VAULT && env.ELAPSEN_CHAIN_RPC ? {
  chainId: Number(env.ELAPSEN_CHAIN_ID || 57073), vault: env.ELAPSEN_VAULT, token: env.ELAPSEN_TOKEN || null, currency,
  decimals: 6, confirmations: Number(env.ELAPSEN_CONFIRMATIONS || 3), method: "deposit(bytes20 account, uint256 amount)",
  fundUrl: env.ELAPSEN_FUND_URL || null } : null;
const app = createApp({
  ledger, runner, key,
  trial: Number(env.ELAPSEN_TRIAL || 0) > 0 ? { amount: toMicro(env.ELAPSEN_TRIAL), perClient: Number(env.ELAPSEN_TRIAL_PER_CLIENT || 2), dayCap: toMicro(env.ELAPSEN_TRIAL_DAY || "1") } : null,
  rate: env.ELAPSEN_RATE || "0.0004",
  maxSessions: Number(env.ELAPSEN_MAX_SESSIONS || 20), maxPerAccount: Number(env.ELAPSEN_MAX_PER_ACCOUNT || 3), rateLimit: Number(env.ELAPSEN_RATE_LIMIT ?? 240),
  idleSeconds: Number(env.ELAPSEN_IDLE || 300), maxBudget: env.ELAPSEN_MAX_BUDGET || "10", currency, deposit,
  allowed: env.ELAPSEN_PRIVATE === "1" ? (a) => readAllow().has(a) : null,
  log: (s) => console.log(new Date().toISOString(), s),
});
const rec = await app.recover();
if (rec.swept || rec.refunded) console.log(`recovered: removed ${rec.swept} stray sandboxes, refunded ${rec.refunded} interrupted sessions`);
let watcher = null;
if (deposit) {
  watcher = watchDeposits({ ledger, rpc: env.ELAPSEN_CHAIN_RPC, vault: deposit.vault, from: Number(env.ELAPSEN_VAULT_FROM || 0),
    confirmations: deposit.confirmations, log: (s) => console.log(new Date().toISOString(), s) }).start();
  console.log(`watching deposits on chain ${deposit.chainId} vault ${deposit.vault}`);
}
app.server.listen(port, host, () => console.log(`elapsen node ${key.id} · ${kind} runner · ${env.ELAPSEN_PRIVATE === "1" ? "private" : "public"} · http://${host}:${port}`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => {
  console.log("shutting down, closing open sessions");
  app.server.close();
  watcher?.stop();
  await app.shutdown();
  ledger.close();
  process.exit(0);
});
