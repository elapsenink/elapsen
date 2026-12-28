#!/usr/bin/env node
// elapsen: wrap any command, meter it by the second, get a signed receipt.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { constants } from "node:os";
import { open, quote, receipts, verifyReceipt, whoami, cloud, DEFAULT_RATE, DEFAULT_CLOUD, scanUrl } from "../src/index.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/* ---------- how the CLI looks: one accent, a dim grey, labels in a fixed column. Colour only on a terminal, never with NO_COLOR. ---------- */
const tty = process.stderr.isTTY && !process.env.NO_COLOR;
const sgr = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : String(s));
const dim = sgr("2"), bold = sgr("1"), ok = sgr("38;5;108"), red = sgr("38;5;167");
const short = (h) => h.slice(0, 6) + "…" + h.slice(-4);
const money = (m) => String(m).replace(/(\.\d{4})\d+/, "$1");
const home = (p) => (process.env.HOME ? p.replace(process.env.HOME, "~") : p);
const host = (u) => { try { return new URL(u).host; } catch { return u; } };
const row = (k, v, note) => `  ${dim(k.padEnd(9))} ${v}${note ? "  " + dim(note) : ""}`;
const title = (what) => `\n  ${bold("elapsen")} ${dim(pkg.version + " · " + what)}\n`;
const rule = (label = "") => "  " + dim(label ? `── ${label} ` + "─".repeat(Math.max(4, 44 - label.length)) : "─".repeat(48));
const bar = (n, max) => { const w = 24, k = Math.max(n > 0 ? 1 : 0, Math.min(w, Math.round((n / max) * w))); return ok("━".repeat(k)) + dim("─".repeat(w - k)); };
const err = (...a) => process.stderr.write(a.join(" ") + "\n");
const out = (...a) => console.log(a.join(" "));
const fail = (msg, hint) => { err(`  ${red("✗")} ${msg}`); if (hint) err(`    ${dim(hint)}`); };

const sec = (t) => dim(t.toUpperCase());
const cmdRow = (c, d) => `    ${c.padEnd(26)}${dim(d)}`;
const HELP = `${title("per-second compute for agents, with signed receipts")}
  ${sec("Usage")}
    elapsen <command> [options]

  ${sec("Commands")}
${cmdRow("run -- <command>", "Run a command, metered by the second")}
${cmdRow("account", "Your account id; with --cloud, balance and sessions")}
${cmdRow("quote <seconds>", "What that many seconds cost")}
${cmdRow("receipts", "Every receipt saved on this machine (--json)")}
${cmdRow("verify <receipt>", "Check a receipt and who signed it: a file, a session id or a URL")}
${cmdRow("whoami", "Your key and where it is stored")}
${cmdRow("mcp", "Start the MCP server, so agents rent the sandbox")}
${cmdRow("mcp setup", "Config for Claude Code, Claude Desktop, Cursor")}

  ${sec("Run options")}
${cmdRow("--cloud [url]", "Run in a sealed sandbox on a node")}
${cmdRow("", "bare --cloud uses ELAPSEN_CLOUD, else " + DEFAULT_CLOUD)}
${cmdRow("--budget <USDC>", "Most this run may cost (2.00 local, 0.24 cloud)")}
${cmdRow("--worker <name>", "Cloud: shell, python or node")}
${cmdRow("--rate <USDC/s>", "Local runs only (default " + DEFAULT_RATE + ")")}
${cmdRow("--local", "Ignore ELAPSEN_CLOUD for this run")}

  ${sec("Examples")}
    elapsen run -- python scraper.py
    elapsen run --cloud --budget 0.02 -- echo hello
    elapsen run --budget 0.01 -- sleep 60   ${dim("stopped at 25 s, when the budget runs out")}
    elapsen verify 0x7f3a…c21e

  Money is in USDC, billed per started second.
  ${bold("Local")} runs use your own machine: metered and signed, no funds move.
  ${bold("Cloud")} runs use a sandbox on an Elapsen node, paid from your balance there.
  Your account is the key in ~/.elapsen (ELAPSEN_HOME); no sign-up.
`;

function flags(argv) {
  const f = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { rest.push(...argv.slice(i + 1)); f["--"] = true; break; }
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=");
      if (["json", "help", "version", "local"].includes(k)) f[k] = true;
      else if (k === "cloud" && v === undefined && (i + 1 >= argv.length || argv[i + 1].startsWith("--"))) f[k] = process.env.ELAPSEN_CLOUD || DEFAULT_CLOUD; // bare --cloud: your ELAPSEN_CLOUD, else the public node
      else f[k] = v ?? argv[++i];
    } else rest.push(a);
  }
  return { f, rest };
}

/** One metered run, local or cloud: the same five rows before, the command's own output between two rules, the bill after. */
async function run(f, cmd) {
  if (!cmd.length) { fail("nothing to run", "put the command after --, for example: elapsen run -- python main.py"); return 2; }
  const url = f.local ? null : (f.cloud ?? process.env.ELAPSEN_CLOUD);
  const isCloud = !!url, c = isCloud ? cloud(url) : null;
  const worker = f.worker || (isCloud ? "shell" : basename(cmd[0]));
  let line = "";
  const draw = () => { if (tty) process.stderr.write("\r\x1b[2K" + line); };
  const clear = () => { if (tty && line) process.stderr.write("\r\x1b[2K"); };
  const onTick = (t) => { line = `  ${dim("running".padEnd(9))} ${String(t.seconds).padStart(3)} s  ${bar(t.seconds, t.max)}  ${money(t.cost)}`; draw(); };

  let s;
  try {
    s = isCloud ? await c.open({ worker, budget: f.budget ?? "0.24", onTick }) : await open({ worker, budget: f.budget ?? "2.00", rate: f.rate ?? DEFAULT_RATE, onTick });
  } catch (e) {
    if (isCloud && e.status === 402) { fail("this account has no balance on the node", `the free trial is given to a limited number of new accounts per network each day. Deposit to start now: elapsen account --cloud`); return 3; }
    fail(e.message); return 1;
  }
  const cur = s.currency || "USDC", max = s.maxSeconds;
  err(title(isCloud ? "cloud run" : "local run"));
  err(row("session", short(s.id)));
  err(row("node", short(s.node), isCloud ? host(c.url) : "this machine"));
  err(row("worker", worker, isCloud && s.image ? s.image : ""));
  err(row("rate", `${s.rate.replace(/0+$/, "")} ${cur}/s`));
  err(row("budget", `${s.budget.replace(/0{1,4}$/, "")} ${cur}`, max ? `up to ${Number(max).toLocaleString("en-US")} s` : ""));
  err("\n" + rule("output"));

  let res = { code: 1 }, interrupted = false;
  const onSig = isCloud ? () => { interrupted = true; s.stop().catch(() => {}); } : () => {}; // local: the child gets Ctrl-C itself; either way we sign what was used
  process.on("SIGINT", onSig);
  const onData = (k, b) => { clear(); (k === "stdout" ? process.stdout : process.stderr).write(b); draw(); };
  try { res = await s.exec(cmd, isCloud ? { onData } : { stdio: "tee", onData }); }
  catch (e) { clear(); fail(isCloud ? e.message : `could not start ${cmd[0]}: ${e.message}`); if (!isCloud) res = { code: 127 }; }
  process.off("SIGINT", onSig);
  const r = await s.stop();
  clear();
  err(rule() + "\n");
  err(row("metered", `${r.seconds} s`, max ? `of ${Number(max).toLocaleString("en-US")} s` : ""));
  err(row("paid", bold(money(r.paid).replace(/ .*/, "")) + ` ${cur}`));
  err(row("refund", `${money(r.refund).replace(/ .*/, "")} ${cur}`));
  err(row("receipt", home(r.file)));
  const scan = isCloud ? scanUrl(c.url, r.session) : null;
  if (scan) err(row("proof", scan));
  err("");
  if (r.status === "budget_exhausted") err(`  ${red("■")} Budget exhausted: ${isCloud ? "the sandbox" : "the command"} was stopped after ${r.seconds} s.`);
  err(`  ${ok("✓")} Receipt signed, session settled. ${dim(isCloud ? "Paid from your balance on the node." : "Local run: metered and signed, no funds moved. Add --cloud for a paid sandbox.")}\n`);
  if (r.status === "budget_exhausted") return 124;
  if (interrupted) return 130;
  return res.code ?? (res.signal ? 128 + (constants.signals[res.signal] ?? 0) : 1); // 130 after Ctrl-C, like a shell
}

/** Finds a receipt from anything the CLI prints or a user might paste: a file path (with ~), a full or shortened
 *  session id (0x2a9b…03d1), a public receipt URL, a receipts list, or a node reply that wraps the receipt. */
async function load(arg) {
  const home = process.env.HOME || "";
  const unwrap = (j) => {
    if (Array.isArray(j)) { if (j.length === 1) j = j[0]; else throw new Error(`that file holds ${j.length} receipts; pass one session id instead`); }
    if (j && !j.sig && j.receipt && typeof j.receipt === "object") j = j.receipt;
    if (j && typeof j === "object") delete j.file;
    return j;
  };
  const byId = (id) => {
    const [a, b] = id.split(/…|\.\.\./);
    const hit = receipts().filter((r) => r.session.startsWith(a) && (!b || r.session.endsWith(b)));
    if (hit.length !== 1) throw new Error(hit.length ? "more than one receipt matches that id" : `no receipt with session ${id} in ${home ? "~/.elapsen/receipts" : "the receipts folder"}`);
    const { file, ...r } = hit[0]; return r;
  };
  if (/^https?:\/\//.test(arg)) {
    const res = await fetch(arg).catch((e) => { throw new Error(`could not fetch ${arg}: ${e.message}`); });
    if (!res.ok) throw new Error(`${arg} answered ${res.status}`);
    return unwrap(await res.json());
  }
  if (/^0x[0-9a-f]{4,}((…|\.\.\.)[0-9a-f]{2,})?$/i.test(arg)) return byId(arg);
  let path = arg.replace(/^~(?=\/|$)/, home), text;
  try { text = readFileSync(path, "utf8"); }
  catch (e) {
    if (e.code === "EISDIR") throw new Error(`${arg} is a folder; pass one receipt file or a session id (see elapsen receipts)`);
    if (e.code !== "ENOENT") throw e;
    const m = arg.match(/0x[0-9a-f]{64}/i);
    if (m) return byId(m[0].toLowerCase());
    throw new Error(`no file at ${arg}`);
  }
  try { return unwrap(JSON.parse(text)); }
  catch (e) {
    const m = text.match(/0x[0-9a-f]{64}/i);
    if (m) return byId(m[0].toLowerCase());
    throw new Error(`${arg} is not a receipt (it is not JSON). Pass the .json file the CLI printed, or the session id`);
  }
}

async function main() {
  const [cmd, ...argv] = process.argv.slice(2);
  const { f, rest } = flags(argv);
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h" || f.help) { console.log(HELP); return 0; }
  if (cmd === "--version" || cmd === "-v" || cmd === "version") { console.log(pkg.version); return 0; }

  if (cmd === "run") return run(f, rest);

  if (cmd === "quote") {
    const n = Number(rest[0]);
    if (!Number.isInteger(n) || n < 1) { fail("give a whole number of seconds", "for example: elapsen quote 600"); return 2; }
    const rate = f.rate ?? DEFAULT_RATE;
    out(title("quote"));
    out(row("seconds", n.toLocaleString("en-US")));
    out(row("rate", `${rate} USDC/s`));
    out(row("price", bold(money(quote(n, rate))) + " USDC") + "\n");
    return 0;
  }

  if (cmd === "receipts") {
    const list = receipts();
    if (f.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
    out(title(`${list.length} receipt${list.length === 1 ? "" : "s"} on this machine`));
    if (!list.length) { out(`  ${dim("None yet. Run something:")} elapsen run -- echo hello\n`); return 0; }
    out("  " + dim(`${"closed (UTC)".padEnd(19)}  ${"session".padEnd(11)}  ${"seconds".padStart(7)}  ${"paid".padStart(13)}  worker`));
    for (const r of list)
      out(`  ${r.closed.slice(0, 19).replace("T", " ")}  ${short(r.session)}  ${String(r.seconds).padStart(7)}  ${money(r.paid).padStart(13)}  ${r.worker}${r.status === "completed" ? "" : "  " + red(r.status.replace(/_/g, " "))}`);
    out(`\n  ${dim("Check one:")} elapsen verify <session>\n`);
    return 0;
  }

  if (cmd === "verify") {
    if (!rest[0]) { fail("give a receipt", "a .json file, a session id or a receipt URL"); return 2; }
    let r;
    try { r = await load(rest[0]); } catch (e) { fail(e.message); return 2; }
    const v = verifyReceipt(r);
    out(title("verify"));
    if (!v.ok) { out(`  ${red("✗")} ${bold("Invalid receipt")}  ${dim(v.reason)}\n`); return 1; }
    // a signature only proves which key signed. Say whose key it is: a node you named, the public node, or this machine.
    const url = f.cloud ?? process.env.ELAPSEN_CLOUD ?? DEFAULT_CLOUD;
    let signer = null;
    if (f.node) signer = String(f.node).toLowerCase() === r.node.id.toLowerCase() ? "the node you named with --node" : null;
    else if (r.node.id === whoami().id) signer = "this machine's own key";
    else { try { const n = await cloud(url).node(); if (n.node.id === r.node.id) signer = `the node at ${host(url)}`; } catch { signer = undefined; } }
    out(row("session", short(r.session)));
    out(row("seconds", String(r.seconds)));
    out(row("paid", money(r.paid)));
    out(row("node", short(r.node.id)));
    if (signer) { out(`\n  ${ok("✓")} ${bold("Valid receipt.")} ${dim(`Signed by ${signer}, checked on this machine.`)}\n`); return 0; }
    if (signer === undefined) { out(`\n  ${red("!")} ${bold("Signature is intact, signer not confirmed.")} ${dim(`Could not reach ${host(url)} to compare its key. Compare the node id above yourself, or pass --node <id>.`)}\n`); return 3; }
    out(`\n  ${red("✗")} ${bold("Unknown signer.")} ${dim(`The signature is intact, but the key is not ${f.node ? "the node you named" : `the node at ${host(url)} or this machine`}. Anyone can sign a receipt with their own key, so do not trust this one unless you know that node. To accept it: --node ${r.node.id}`)}\n`);
    return 1;
  }

  if (cmd === "account") {
    const url = f.cloud ?? process.env.ELAPSEN_CLOUD;
    const w = whoami();
    if (!url) {
      out(title("account"));
      out(row("account", w.id));
      out(`\n  ${dim("Add --cloud to see your balance on the Elapsen node. A new account gets a small free trial there.")}\n`);
      return 0;
    }
    const c = cloud(url);
    const [a, n] = await Promise.all([c.balance(), c.node()]);
    if (f.json) { console.log(JSON.stringify({ ...a, node: n }, null, 2)); return 0; }
    const cur = a.currency || "USDC";
    out(title("account"));
    out(row("account", a.account));
    out(row("node", n.node.id, host(c.url)));
    out(row("balance", bold(a.balance) + ` ${cur}`, a.held !== "0.000000" ? `${a.held} held by open sessions` : ""));
    out(row("rate", `${n.rate} ${cur}/s`, `workers ${n.workers.join(", ")}`));
    if (a.trial) out(row("trial", ok(`${a.trial} ${cur}`), "free time added to this new account, once"));
    else if (a.balance === "0.000000" && a.held === "0.000000" && !(a.deposits || []).length && !a.sessions.length) out(row("trial", dim("not added"), "given to a limited number of new accounts per network each day"));
    if (n.deposit) {
      out(row("fund", n.deposit.fundUrl ? `${n.deposit.fundUrl}?account=${a.account}` : `vault ${n.deposit.vault}`));
      out(row("", dim(`or ${n.deposit.method} on the vault ${n.deposit.vault}, chain ${n.deposit.chainId}`)));
    }
    if ((a.deposits || []).length) {
      out("\n" + rule("deposits"));
      for (const d of a.deposits) out(`  ${d.at.slice(0, 19).replace("T", " ")}  ${("+" + d.amount).padStart(13)} ${cur}  ${dim("tx " + short(d.tx))}`);
    }
    if (a.sessions.length) {
      out("\n" + rule("sessions"));
      for (const x of a.sessions) out(`  ${new Date(x.opened).toISOString().slice(0, 19).replace("T", " ")}  ${short(x.id)}  ${String(x.seconds ?? "-").padStart(5)} s  ${(x.paid ?? "-").padStart(9)}  ${x.worker}  ${dim(String(x.status).replace(/_/g, " "))}`);
    }
    out(a.trial ? `\n  ${dim("Try it:")} elapsen run --cloud -- echo hello\n` : "");
    return 0;
  }

  if (cmd === "mcp") {
    const url = f.cloud ?? process.env.ELAPSEN_CLOUD ?? DEFAULT_CLOUD;
    const max = f["max-budget"] ?? process.env.ELAPSEN_MAX_BUDGET ?? "0.10";
    if (rest[0] === "setup") {
      const args = ["-y", "elapsen", "mcp", ...(f["max-budget"] ? ["--max-budget", max] : [])];
      out(title("MCP setup"));
      out(row("account", whoami().id));
      out(row("node", host(url)));
      out(row("cap", `${max} USDC`, "the most one run may cost") + "\n");
      out(rule("Claude Code"));
      out(`  claude mcp add elapsen -- npx ${args.join(" ")}\n`);
      out(rule("Claude Desktop · Cursor"));
      out(`  ${dim("claude_desktop_config.json or .cursor/mcp.json")}`);
      console.log(JSON.stringify({ mcpServers: { elapsen: { command: "npx", args } } }, null, 2).replace(/^/gm, "  ") + "\n");
      return 0;
    }
    const { serve } = await import("../src/mcp.js");
    if (process.stdin.isTTY) {
      err(title("MCP server on stdio"));
      err(row("node", host(url)));
      err(row("cap", `${max} USDC`, "the most one run may cost"));
      err(`\n  ${dim("An MCP client starts this for you. To add it:")} elapsen mcp setup\n`);
    }
    await serve({ url, maxBudget: max });
    return 0;
  }

  if (cmd === "whoami") {
    const w = whoami();
    out(title("whoami"));
    out(row("account", w.id));
    out(row("key", w.pub, "ed25519, public half"));
    out(row("stored", home(w.home)) + "\n");
    return 0;
  }

  fail(`unknown command "${cmd}"`, "see elapsen --help");
  return 2;
}

main().then((code) => process.exit(code), (e) => { fail(e.message); process.exit(1); });
