/* ELAPSEN · shared by every page: formatting, copy buttons, the command lines, receipt checks. */
(function () {
  "use strict";
  const SOCIAL = { x: "https://x.com/elapsenink", github: "https://github.com/elapsenink/elapsen" };
  const NPM = "elapsen";                     // the package name the commands use
  const ENGINE = { rate: 0.0004, currency: "USDC", minBudget: 0.0004, maxBudget: 2, trial: 0.02, chainId: 57073 };

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 0) => (n === null || n === undefined || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const short = (a, x = 8, z = 4) => (a ? a.slice(0, x) + "…" + a.slice(-z) : "–");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ago = (ts) => { const s = Math.max(0, Math.round((Date.now() - (typeof ts === "string" ? Date.parse(ts) : ts)) / 1000)); return s < 60 ? s + "s ago" : s < 3600 ? Math.floor(s / 60) + "m ago" : s < 86400 ? Math.floor(s / 3600) + "h ago" : Math.floor(s / 86400) + "d ago"; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

  /* copy buttons */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    const el = $(b.dataset.copy), text = el && el.textContent.trim();
    if (!text || text === "–") return;
    navigator.clipboard.writeText(text).then(() => {
      const was = b.textContent; b.textContent = "Copied"; b.classList.add("done");
      setTimeout(() => { b.textContent = was; b.classList.remove("done"); }, 1300);
    }).catch(() => {});
  });

  const cmds = {
    first: `npx ${NPM} run --cloud --budget 0.02 -- echo hello`,   // 0.02 is what the free trial covers
    account: `npx ${NPM} account --cloud`,
    verify: `npx ${NPM} verify <session id>`,
    receipts: `npx ${NPM} receipts`,
    mcp: `claude mcp add ${NPM} -- npx -y ${NPM} mcp`,
  };
  /** the form's draft as the exact CLI line; the CLI takes everything after -- as argv */
  function buildCommand(d) {
    const parts = ["npx", NPM, "run"];
    if (d.where === "cloud") parts.push("--cloud");
    parts.push("--worker", d.worker, "--budget", d.budget.trim() || "0", "--", d.command.trim().replace(/\s*\n\s*/g, " "));
    return parts.join(" ");
  }


  /* a node receipt, checked the way `elapsen verify` checks it: the key must hash to the node id, the signature must cover every field */
  const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
    : JSON.stringify(v);
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function verifyReceipt(r) {
    try {
      const pub = b64(r.node.pub);
      if ("0x" + hex(await crypto.subtle.digest("SHA-256", pub)).slice(0, 40) !== r.node.id) return "invalid";
      let key;
      try { key = await crypto.subtle.importKey("spki", pub, { name: "Ed25519" }, false, ["verify"]); } catch (e) { return "unsupported"; }
      const { sig, file, ...body } = r;
      return (await crypto.subtle.verify({ name: "Ed25519" }, key, b64(sig), new TextEncoder().encode(canonical(body)))) ? "valid" : "invalid";
    } catch (e) { return "invalid"; }
  }

  window.ELAPSEN = { $, fmt, short, esc, ago, reduce, hex, cmds, buildCommand, verifyReceipt, ENGINE, NPM };
})();
