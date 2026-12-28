# elapsen

**[elapsen.cloud](https://elapsen.cloud)** · [Playground](https://elapsen.cloud/play) · [Scan](https://elapsen.cloud/scan) · [Docs](https://elapsen.cloud/docs/) · [npm](https://www.npmjs.com/package/elapsen) · [X](https://x.com/elapsenink)

Per-second compute and settlement for agents. Wrap any command, pay only for the seconds it ran, and get back a receipt signed by the node that ran it.

```
$ elapsen run --budget 2.00 -- python scraper.py
  elapsen 0.1.7 · local run

  session   0x7f3a…c21e
  node      0x3a93…306e  this machine
  worker    python
  rate      0.0004 USDC/s
  budget    2.00 USDC  up to 5,000 s

  ── output ──────────────────────────────────────
  (your command's output)
  ────────────────────────────────────────────────

  metered   412 s  of 5,000 s
  paid      0.1648 USDC
  refund    1.8352 USDC
  receipt   ~/.elapsen/receipts/0x7f3a….json

  ✓ Receipt signed, session settled. Local run: metered and signed, no funds moved.
```

> **Two modes.** *Local* (default) runs the command on your own machine: seconds are metered and receipts signed for real, but no money moves (`"settlement": "local"`). *Cloud* (`--cloud <url>`) runs it in a locked-down sandbox on a Elapsen node and pays from your balance on that node (`"settlement": "ledger"`). Balances are funded on chain through the ElapsenVault contract (or credited by the operator).

**Free trial:** a new account gets 0.02 USDC of cloud time on its first request to elapsen.cloud (about 50 seconds, once): `npx elapsen run --cloud -- echo hello`. Public node data: [/v1/node](https://elapsen.cloud/v1/node) · [/v1/stats](https://elapsen.cloud/v1/stats).


## Install

Needs Node 18.17 or newer. No dependencies.

```sh
# run it once
npx elapsen --help

# or install the `elapsen` command
npm install -g elapsen
```

## Cloud

Your account is your local ed25519 key (`~/.elapsen/node.key`). There is no sign-up and no API key: every request is signed with that key.

```sh
export ELAPSEN_CLOUD=https://<your node>
elapsen account                 # prints your account id and balance
elapsen run --worker python --budget 0.05 -- python -c "print(6*7)"
```

```
  elapsen 0.1.7 · cloud run

  session   0xe964…5e47
  node      0x7efd…af48  <your node>
  worker    python  python:3.12-slim
  rate      0.0004 USDC/s
  budget    0.05 USDC  up to 125 s

  ── output ──────────────────────────────────────
42
  ────────────────────────────────────────────────

  metered   1 s  of 125 s
  paid      0.0004 USDC
  refund    0.0496 USDC
  receipt   ~/.elapsen/receipts/0xe964….json

  ✓ Receipt signed, session settled. Paid from your balance on the node.
```

- Opening a session holds the budget from your balance. Stopping it pays the seconds the sandbox was up (per started second) and returns the rest.
- When the budget runs out the sandbox is destroyed. An idle sandbox is closed after 2 minutes on elapsen.cloud (5 by default).
- Workers: `shell` (POSIX sh), `python` (3.12), `node` (24). On elapsen.cloud each session is a bubblewrap sandbox (`ELAPSEN_RUNNER=bwrap`): no network, separate namespaces, a seccomp filter, read-only programs and libraries, a private `/work` deleted at the end, and 64 MB per file. Open sandboxes share up to 150 MB of memory, half a CPU core and 64 processes. A self-hosted node can use `ELAPSEN_RUNNER=docker` instead (one container per session, optional gVisor).
- The receipt is signed by the node; `elapsen verify` checks it, and the CLI refuses a receipt signed by a different node than the one that opened the session.
- Plain `http://` is only accepted for localhost.

### Funding an account

Deposits go through `ElapsenVault` (`contracts/`): `deposit(bytes20 account, uint256 amount)` pulls a 6-decimal stablecoin (USDC on Ink by default) and emits `Deposit(account, from, amount)`. The node watches those events and credits the account once, after `ELAPSEN_CONFIRMATIONS` blocks (default 3), keyed by transaction and log index so a rescan never pays twice.

- In a browser: `https://elapsen.cloud/fund?account=<your account>` connects a wallet and does the approve and the deposit.
- From any wallet or script: approve the vault for the amount, then call `deposit(account, amount)`.

Deposits pay for compute on that node; they are not withdrawable back to the depositor. Unused session budget always returns to the account balance. The vault owner (the node operator) can withdraw what was paid in.

To deploy a vault: `cd contracts && npm install && npx hardhat test`, then
`DEPLOYER_KEY=… OWNER=0x… npx hardhat run scripts/deploy.js --network ink` and put the printed `ELAPSEN_VAULT` / `ELAPSEN_VAULT_FROM` into the node's service file.

### API

| | |
| --- | --- |
| `GET /v1/node` | node id, rate, workers (public) |
| `GET /v1/account` | balance, held funds, recent sessions |
| `POST /v1/sessions` `{worker, budget}` | open a sandbox, hold the budget |
| `POST /v1/sessions/:id/exec` `{cmd}` | run a command, output streamed as NDJSON |
| `POST /v1/sessions/:id/stop` | close, settle, return the signed receipt |
| `GET /v1/sessions/:id` | status, and the receipt once closed |
| `GET /v1/receipts/:id` | a closed session's receipt (public) |

Signed requests carry `x-elapsen-key` (spki, base64), `x-elapsen-ts` (ms), `x-elapsen-nonce` and `x-elapsen-sig`: an ed25519 signature over `METHOD\nPATH\nTS\nNONCE\nsha256(body)`. Requests older than 60 seconds or with a reused nonce are refused.

## Elapsen Scan

[elapsen.cloud/scan](https://elapsen.cloud/scan) lists the latest sessions on the public node with live totals, and opens any session by its id. Opening one fetches its receipt and checks the ed25519 signature in your browser (WebCrypto), with a tamper test: edit the seconds or the price and the check fails. Cloud runs on the public node print their Scan link.

## Agents (MCP)

Elapsen is also an MCP server, so an agent can rent the sandbox itself: run code, pay by the second, get a verified receipt.

```sh
# Claude Code
claude mcp add elapsen -- npx -y elapsen mcp

# Claude Desktop, Cursor and other MCP clients: prints the JSON block
npx elapsen mcp setup
```

| tool | what the agent gets |
| --- | --- |
| `elapsen_run` | One-shot: runs `code` (python, node or sh) or a `command` in a sealed sandbox, with optional input `files` and `outputs` to bring back. Returns stdout, stderr, exit code, seconds, paid and refund, and the receipt, already verified. |
| `elapsen_session_open` | Opens a sandbox that stays up across calls for multi-step work. Billed per second while open, closed after 2 idle minutes. |
| `elapsen_exec` | Runs in an open session; `/work` is kept between calls. Takes `files` and `outputs`. |
| `elapsen_session_close` | Pays the seconds, refunds the rest, returns the verified receipt. |
| `elapsen_account` | Account id, balance, free trial, rate, workers, how to fund. |
| `elapsen_quote` | The price of a number of seconds. |
| `elapsen_verify` | Checks a receipt by session id, URL or JSON. |
| `elapsen_receipts` | The latest receipts on this machine. |

`files` places inputs in `/work` (text `content` or a `local_path`, 512 KB per call); `outputs` brings files back to `~/.elapsen/files/<session>/`, with text up to 64 KB inline. Paths must stay inside `/work`.

Each `elapsen_run` may hold at most 0.10 USDC by default (`--max-budget` or `ELAPSEN_MAX_BUDGET` to change it). The account is the same local key the CLI uses.

## Run a node

A node needs a Linux server of its own: strangers' code runs on it, inside containers. Do not use a machine that hosts anything else.

```sh
# on a fresh Ubuntu 22.04/24.04 server, with DNS for the hostname pointing at it
# copy this folder to the server first (rsync or scp), then inside it:
sudo DOMAIN=api.example.com bash deploy/install.sh

# credit an account (the id comes from `elapsen account`)
sudo -u elapsen ELAPSEN_DATA=/var/lib/elapsen node /opt/elapsen/server/main.js credit 0x… 5.00
```

The script installs Docker, Node 22 and Caddy (HTTPS), creates a `elapsen` system user, pulls the worker images, and starts `elapsen.service`. Settings are environment variables in `deploy/elapsen.service`: `ELAPSEN_RATE`, `ELAPSEN_NETWORK` (`none` by default), `ELAPSEN_MEMORY`, `ELAPSEN_CPUS`, `ELAPSEN_MAX_SESSIONS`, `ELAPSEN_MAX_PER_ACCOUNT`, `ELAPSEN_IDLE`, `ELAPSEN_MAX_BUDGET`. The ledger is SQLite at `/var/lib/elapsen/ledger.db`; the node key sits next to it. If the node restarts with sessions open, it removes their sandboxes and refunds them in full.

To try it locally: `ELAPSEN_RUNNER=docker node server/main.js` with Docker running (needs Node 22.13+ for `node:sqlite`).

## Commands

| command | what it does |
| --- | --- |
| `elapsen run [--budget 2.00] [--worker name] [--cloud [url]] -- <cmd> [args]` | Runs the command, meters it by the second, stops it if the budget runs out, signs a receipt. Exits with the command's exit code (124 if the budget ran out). |
| `elapsen quote <seconds> [--rate]` | What that many seconds cost. |
| `elapsen receipts [--json]` | Every receipt on this machine, newest first. |
| `elapsen verify <file \| session id>` | Checks a receipt's signature and who signed it (the public node, this machine, or `--node <id>`). Any edit to any field breaks it. |
| `elapsen account [--cloud [url]]` | Your account id, and with a node, its balance and recent sessions. |
| `elapsen whoami` | Your key's id and public key. |
| `elapsen mcp [--max-budget 0.10]` | MCP server on stdio for agents; `elapsen mcp setup` prints the client config. |

Billing is per started second, in USDC with 6 decimals, computed in integers so it never rounds wrong. The default rate is 0.0004 USDC/s and the default budget 2.00 USDC.

## The receipt

```json
{
  "v": 1,
  "mode": "local",
  "session": "0x7f3a…c21e",
  "worker": "python",
  "seconds": 412,
  "rate": "0.000400 USDC/s",
  "budget": "2.000000 USDC",
  "paid": "0.164800 USDC",
  "refund": "1.835200 USDC",
  "status": "completed",
  "settlement": "local",
  "execs": [{ "cmd": "python scraper.py", "code": 0, "signal": null }],
  "output": "sha256:91c7…",
  "node": { "id": "0x3a93…306e", "pub": "MCowBQYDK2VwAyEA…" },
  "sig": "5d0a…"
}
```

- `output` is the sha256 of everything the command wrote to stdout and stderr, in order.
- `sig` is an ed25519 signature over the canonical JSON of every other field (keys sorted, no whitespace).
- `node.id` is the first 20 bytes of sha256 of the node's public key, so a receipt can't swap in another key.

The node key is created on first use at `~/.elapsen/node.key` with mode 0600 and is never printed. Set `ELAPSEN_HOME` to keep state somewhere else.

## SDK

```js
import elapsen from "elapsen"; // npm install elapsen

const session = await elapsen.open({ worker: "python", seconds: 600 });
const out = await session.exec("python main.py");
const receipt = await session.stop();

elapsen.verifyReceipt(receipt); // { ok: true }
```

`open` takes `budget` (USDC) or `seconds` (the same cap in time), plus `rate` and an `onTick` callback. `exec` takes a shell string or an `[cmd, ...args]` array and resolves with `{ code, signal, stdout, stderr }`.

## Develop

```sh
npm test                             # everything except the docker sandbox
ELAPSEN_TEST_DOCKER=1 npm test      # with Docker running
cd contracts && npm install && npx hardhat test
# deposits end to end: (cd contracts && npx hardhat node) & ELAPSEN_TEST_CHAIN=http://127.0.0.1:8545 npm test
```

The landing page is in `web/`.

## License

MIT
