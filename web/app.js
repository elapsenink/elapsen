/* ELAPSEN · the landing page: live node numbers, the guide, the simulated terminal, a metered visit signed in the browser,
   the latest receipts checked here, the node specification and the command builder.
   Motion: word reveals, sliding thumbs, the stacked node cards, paper sheets rising over the world. */
(function () {
  "use strict";
  const V = window.ELAPSEN, { $, fmt, esc, short, ago, reduce, hex, ENGINE } = V;
  const root = document.documentElement;

  /* ---------------- commands ---------------- */
  for (const id of ["c-hero", "c-first", "c-start1"]) $(id).textContent = V.cmds.first;
  $("c-receipts").textContent = V.cmds.receipts;
  $("c-verify").textContent = V.cmds.verify;
  $("c-account").textContent = V.cmds.account;
  for (const id of ["c-mcp", "c-mcp2", "c-start2"]) $(id).textContent = V.cmds.mcp;

  /* ---------------- a thumb that slides under the active button ---------------- */
  function thumb(hl, el) {
    if (!hl || !el) return;
    hl.style.width = el.offsetWidth + "px";
    hl.style.transform = `translateX(${el.offsetLeft}px)`;
  }

  /* ---------------- your system: the guide shows the lines for it ---------------- */
  const osBtns = [...document.querySelectorAll("[data-os]")], osHl = document.querySelector(".os-hl");
  function setOs(os) {
    osBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.os === os)));
    root.dataset.osNow = os;
    thumb(osHl, osBtns.find((b) => b.dataset.os === os));
  }
  osBtns.forEach((b) => b.addEventListener("click", () => { setOs(b.dataset.os); refreshLayout(); }));
  const ua = navigator.userAgent;
  setOs(/Windows/i.test(ua) ? "win" : /Linux/i.test(ua) && !/Android/i.test(ua) ? "linux" : "mac");

  /* ---------------- the contract, shown once it is posted ---------------- */
  fetch("/api/token", { cache: "no-store" }).then((r) => r.json()).then((j) => {
    if (!j || !j.live || !/^0x[0-9a-fA-F]{40}$/.test(j.ca || "")) return;
    $("c-ca").textContent = j.ca; if (j.symbol) $("ca-sym").textContent = "$" + j.symbol; $("ca-chip").hidden = false;
  }).catch(() => {});

  /* ---------------- the live node ---------------- */
  let net = null;
  const checks = new Map();   // session -> "checking" | "valid" | "invalid" | "unsupported"
  async function stats() {
    if (document.hidden) return;
    try {
      const r = await fetch("/api/scan/stats", { cache: "no-store" });
      if (!r.ok) throw new Error();
      net = await r.json();
      $("h-dot").classList.add("on"); $("h-state").textContent = "Node online";
      render(); checkNew();
    } catch (e) {
      $("h-dot").classList.remove("on"); $("h-state").textContent = "Reconnecting";
      if (!net) $("t-receipts").innerHTML = `<tr><td colspan="6" class="empty">The node did not answer. Retrying every 10 seconds.</td></tr>`;
    }
  }
  const MARK = { valid: ["ok", "✓", "Signature valid"], checking: ["wait", "…", "Checking"], unsupported: ["wait", "?", "This browser cannot check ed25519"], invalid: ["bad", "✗", "Signature invalid"] };
  function render() {
    if (!net) return;
    const paid = Number(net.paid) || 0;
    $("h-sessions").textContent = fmt(net.sessions);
    $("h-seconds").textContent = fmt(net.seconds);
    $("h-paid").textContent = fmt(paid, 4);
    $("n-sessions").textContent = fmt(net.sessions);
    $("n-seconds").textContent = fmt(net.seconds);
    $("n-paid").textContent = fmt(paid, paid >= 100 ? 2 : 4);
    $("n-accounts").textContent = fmt(net.accounts);
    const rows = (net.recent || []).slice(0, 6);
    $("t-receipts").innerHTML = rows.length ? rows.map((r) => {
      const [cls, sym, label] = MARK[checks.get(r.session) || "checking"];
      return `<tr><td><i class="ck ${cls}" title="${label}" aria-label="${label}">${sym}</i></td><td><a href="/scan#${esc(r.session)}" title="${esc(r.session)}">${esc(short(r.session))}</a></td><td>${esc(r.worker)}</td><td class="r">${fmt(r.seconds)} s</td><td class="r"><span class="y">${fmt(Number(r.paid), 4)}</span></td><td class="r">${ago(r.closed)}</td></tr>`;
    }).join("") : `<tr><td colspan="6" class="empty">No sessions closed yet. Run the first one.</td></tr>`;
    const ok = rows.filter((r) => checks.get(r.session) === "valid").length;
    $("t-valid").textContent = rows.length ? `${ok}/${rows.length} signatures valid` : "checked by your browser";
  }
  // each new session in the list gets its receipt fetched and checked once
  function checkNew() {
    for (const r of (net.recent || []).slice(0, 6)) {
      if (checks.has(r.session)) continue;
      checks.set(r.session, "checking");
      fetch("/api/scan/receipt/" + r.session).then((x) => x.json()).then(V.verifyReceipt).catch(() => "invalid").then((state) => { checks.set(r.session, state); render(); });
    }
    render();
  }
  setInterval(() => { if (net) render(); }, 15_000);   // keeps "12s ago" moving

  /* ---------------- the simulated terminal: one cloud run, start to receipt ---------------- */
  const pre = $("term");
  const S = (c, s) => `<span class="${c}">${esc(s)}</span>`;
  const bar = (f, w) => S("ok", "━".repeat(Math.max(1, Math.round(f * w)))) + S("g", "─".repeat(w - Math.max(1, Math.round(f * w))));
  const RUN = `npx ${V.NPM} run --cloud --worker python -- python3 job.py`;
  const trow = (k, v, note) => "  " + S("g", k.padEnd(9)) + " " + v + (note ? "  " + S("g", note) : "");
  function frame(k, done) {
    const sec = Math.min(8, k), price = (Math.max(1, sec) * ENGINE.rate).toFixed(4);
    const lines = [
      "  " + S("w", "elapsen") + S("g", " · cloud run"), "",
      trow("session", "0xe964…5e47"),
      trow("node", "0xc5d6…8050", "elapsen.cloud"),
      trow("worker", "python", "python3.12"),
      trow("budget", "0.02 USDC", "up to 50 s"),
      "", S("g", "  ── output ──────────────────────────────"),
    ];
    if (k >= 2) lines.push("rows read     1,204");
    if (k >= 5) lines.push("chart saved   /work/chart.png");
    if (!done) lines.push(trow("running", String(sec).padStart(2) + " s", "") + "  " + bar(sec / 8, 20) + "  " + price);
    else lines.push(S("g", "  ────────────────────────────────────────"), "",
      trow("metered", "8 s", "of 50 s"), trow("paid", S("w", "0.0032") + " USDC"), trow("refund", "0.0168 USDC"),
      trow("receipt", "~/.elapsen/receipts/0xe964….json"), "",
      "  " + S("ok", "✓") + " Receipt signed, session settled.");
    return lines.join("\n");
  }
  let termOn = false;
  async function playTerm() {
    if (termOn) return; termOn = true;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const pr = S("p", "you@laptop") + S("g", " ~ % ");
    for (;;) {
      if (reduce) { pre.innerHTML = pr + esc(RUN) + "\n" + frame(8, true); return; }
      for (let i = 0; i <= RUN.length; i++) { pre.innerHTML = pr + esc(RUN.slice(0, i)) + '<span class="caret"></span>'; await sleep(28 + Math.random() * 30); }
      await sleep(380);
      for (let k = 0; k <= 8; k++) { pre.innerHTML = pr + esc(RUN) + "\n" + frame(k, false); await sleep(520); }
      pre.innerHTML = pr + esc(RUN) + "\n" + frame(8, true);
      await sleep(5200);
    }
  }

  /* ---------------- your visit as a session: metered per second, closed by you, signed in this browser ---------------- */
  const CELLS = 16, barEl = $("l-bar");
  barEl.innerHTML = "<i></i>".repeat(CELLS);
  const cells = [...barEl.children];
  const canon = (b) => new TextEncoder().encode(JSON.stringify(b));
  let t0 = Date.now(), started = new Date().toISOString(), running = true, signed = null, shown = null, edited = false;
  async function makeKeys() {
    try { return { keys: await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]), alg: "ed25519", params: { name: "Ed25519" } }; }
    catch (e) { return { keys: await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), alg: "p-256", params: { name: "ECDSA", hash: "SHA-256" } }; }
  }
  function meter() {
    const sec = running ? Math.floor((Date.now() - t0) / 1000) : shown.seconds;
    $("l-sec").textContent = fmt(sec);
    $("l-price").textContent = "seconds · " + (running ? (Math.max(1, sec) * ENGINE.rate).toFixed(4) : shown.price) + " USDC";
    const lit = running ? sec % (CELLS + 1) : CELLS;
    cells.forEach((c, i) => { c.className = i < lit ? (running ? "on" : "hit") : ""; });
  }
  function ticket() {
    $("l-id").textContent = shown ? shown.session : "open";
    $("l-secs").innerHTML = shown ? esc(shown.seconds) + (edited ? ' <span class="z">edited</span>' : "") : "–";
    $("l-paid").textContent = shown ? shown.price + " USDC" : "–";
    $("l-hash").textContent = signed ? short(signed.hash, 14, 8) : "–";
    $("l-sig").textContent = signed ? short(hex(signed.sig), 14, 8) : "–";
    $("l-verify").hidden = $("l-edit").hidden = !signed;
    $("l-end").textContent = running ? "End session" : "New session";
    $("l-edit").textContent = edited ? "Undo edit" : "Edit one digit";
    $("l-tag").textContent = running ? "Live, in this browser" : "Session closed · " + signed.alg + " signed";
  }
  const sayCheck = (t, cls) => { const el = $("l-check"); el.textContent = t; el.className = cls || ""; };
  $("l-end").addEventListener("click", async () => {
    if (!crypto.subtle) return sayCheck("This browser cannot sign here. Open the page over https.", "bad");
    if (!running) {   // a new session
      t0 = Date.now(); started = new Date().toISOString(); running = true; signed = shown = null; edited = false;
      ticket(); meter(); return sayCheck("End the session to sign a receipt.");
    }
    const seconds = Math.max(1, Math.ceil((Date.now() - t0) / 1000));   // per started second, like the node
    const body = { session: hex(crypto.getRandomValues(new Uint8Array(6))), worker: "browser", started, seconds, rate: ENGINE.rate, price: (seconds * ENGINE.rate).toFixed(4) };
    const { keys, alg, params } = await makeKeys(), data = canon(body);
    const [hash, sig] = await Promise.all([crypto.subtle.digest("SHA-256", data), crypto.subtle.sign(params, keys.privateKey, data)]);
    running = false; signed = { body, hash: hex(hash), sig, alg, params, keys }; shown = body; edited = false;
    ticket(); meter();
    sayCheck("Signed just now by a key made in your browser, the way a node signs every session. Press Verify.");
  });
  $("l-verify").addEventListener("click", async () => {
    if (!signed) return;
    const ok = await crypto.subtle.verify(signed.params, signed.keys.publicKey, signed.sig, canon(shown));
    sayCheck(ok ? "Valid. The signature matches every field on this receipt." : "Fails. A field changed after signing, so the signature no longer matches.", ok ? "ok" : "bad");
  });
  // change one digit of the seconds, the way someone would shave a bill
  $("l-edit").addEventListener("click", () => {
    if (!signed) return;
    if (edited) { shown = signed.body; edited = false; }
    else {
      const s = String(signed.body.seconds), last = Number(s.at(-1));
      const next = Number(s.slice(0, -1) + String(last === 0 ? 9 : last - 1)) || 1;
      shown = { ...signed.body, seconds: next === signed.body.seconds ? next + 1 : next }; edited = true;
    }
    ticket(); meter(); sayCheck(edited ? "One digit changed. Press Verify to see what the signature says." : "Back to the signed receipt. Press Verify.");
  });
  setInterval(() => { if (running) meter(); }, 250);
  meter();

  /* ---------------- the examples: a bar that runs for as long as the job ---------------- */
  function clocks() {
    document.querySelectorAll(".clock i").forEach((el, i) => {
      if (!window.gsap || reduce) { el.style.width = "70%"; return; }
      const run = () => gsap.fromTo(el, { width: "0%" }, { width: "100%", duration: i ? 6.5 : 2.4, ease: "none", onComplete: () => setTimeout(run, 500) });
      setTimeout(run, i * 400);
    });
  }

  /* ---------------- the node specification ---------------- */
  const HOW = [
    ["Workers", "Three workers to pick from", "Python 3.12, Node 24 or a plain POSIX shell. Pick the one your agent needs and run any command inside it.", [["Python and Node", "The python worker ships numpy and matplotlib for data work."], ["Shell", "A plain POSIX sh for quick commands."]]],
    ["Limits", "150 MB and half a core", "Open sandboxes share up to 150 MB of memory and half a CPU core. A command that goes over the memory limit is stopped.", [["Processes", "At most 64 at a time across open sandboxes."], ["Files", "Up to 64 MB per file in /work."]]],
    ["Sandbox", "A fresh box every session", "Its own namespaces, a syscall filter, a read-only runtime and no root user. There is no traffic in or out.", [["/work", "A private folder, deleted when the session stops."], ["Idle", "A session with no command running closes after 120 seconds."]]],
    ["Budget", "0.0004 USDC a second", "Billed per started second. The budget is held when the session opens and the unused part returns the moment it stops.", [["Smallest", "0.0004 USDC, which covers one second."], ["Largest", "2 USDC per session, which covers 5,000 seconds."]]],
    ["Keys", "Signed in both directions", "Your ed25519 key signs every request. The node's ed25519 key signs every receipt.", [["Requests", "Unsigned or replayed requests are refused."], ["Receipts", "Saved on your machine and checkable offline."]]],
    ["Deposits", "USDC on Ink", "Deposit into the Elapsen vault on chain 57073 from any wallet, straight to your account address.", [["Credited", "After 3 confirmations, once per deposit."], ["Free trial", "0.02 USDC for a new account, about 50 seconds."]]],
  ];
  const tabs = $("how-tabs"), panel = $("how-panel");
  tabs.innerHTML = `<i class="tab-hl" aria-hidden="true"></i>` + HOW.map(([n], i) => `<button type="button" role="tab" id="ht-${i}" aria-selected="${i === 0}" aria-controls="how-panel">${esc(n)}</button>`).join("");
  const tabHl = tabs.querySelector(".tab-hl"), tabBtns = [...tabs.querySelectorAll("button")];
  let howAt = -1;
  function showHow(i) {
    if (i === howAt) return;
    const first = howAt < 0; howAt = i;
    const [, h, p, pts] = HOW[i];
    tabBtns.forEach((b, j) => b.setAttribute("aria-selected", String(i === j)));
    thumb(tabHl, tabBtns[i]);
    panel.setAttribute("aria-labelledby", "ht-" + i);
    const html = `<article class="solid card"><span class="n">${String(i + 1).padStart(2, "0")} / ${String(HOW.length).padStart(2, "0")}</span><div><h3>${esc(h)}</h3><p>${esc(p)}</p></div></article>` +
      pts.map(([b, t], j) => `<article class="glass card"><b>${esc(b)}</b><p>${esc(t)}</p></article>`).join("");
    if (first || !window.gsap || reduce) { panel.innerHTML = html; return; }
    gsap.to(panel.children, { opacity: 0, y: -10, filter: "blur(6px)", duration: 0.22, stagger: 0.03, ease: "power2.in", onComplete: () => {
      panel.innerHTML = html;
      gsap.from(panel.children, { opacity: 0, y: 18, scale: 0.97, filter: "blur(8px)", duration: 0.7, stagger: 0.06, ease: "expo.out", clearProps: "all" });
    } });
  }
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) showHow(tabBtns.indexOf(b)); });
  tabs.addEventListener("keydown", (e) => {
    const j = e.key === "ArrowRight" ? (howAt + 1) % HOW.length : e.key === "ArrowLeft" ? (howAt - 1 + HOW.length) % HOW.length : -1;
    if (j >= 0) { e.preventDefault(); showHow(j); tabBtns[j].focus(); }
  });
  showHow(0);

  /* ---------------- the command builder ---------------- */
  // python3 works in both places: the cloud sandbox ships it, and most Macs only have python3
  const example = (w) => (w === "python" ? `python3 -c "print(6*7)"` : w === "node" ? `node -e "console.log(6*7)"` : "echo hello");
  const isExample = (c) => ["python", "node", "shell"].some((w) => example(w) === c);
  const draft = { where: "cloud", worker: "python", budget: "0.02", command: example("python") };
  const whereBtns = [...document.querySelectorAll("[data-where]")];
  function budgetError() {
    const b = Number(draft.budget);
    return !/^\d+(\.\d{1,6})?$/.test(draft.budget.trim()) ? "Use a number like 0.02" : b < ENGINE.minBudget ? `At least ${ENGINE.minBudget} USDC` : b > ENGINE.maxBudget ? `At most ${ENGINE.maxBudget} USDC per session` : "";
  }
  function build() {
    const err = budgetError(), hint = $("b-hint");
    whereBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.where === draft.where)));
    hint.textContent = err || `Covers up to ${fmt(Math.floor(Number(draft.budget) / ENGINE.rate))} s at ${ENGINE.rate} USDC/s`;
    hint.classList.toggle("bad", !!err); $("b-budget").setAttribute("aria-invalid", String(!!err));
    $("b-line").innerHTML = S("g", "$ ") + esc(V.buildCommand(draft));
    $("b-note").textContent = ""; $("b-note").className = "note";
  }
  whereBtns.forEach((b) => b.addEventListener("click", () => { draft.where = b.dataset.where; build(); }));
  $("b-worker").addEventListener("change", (e) => { const keep = !isExample(draft.command); draft.worker = e.target.value; if (!keep) $("b-cmd").value = draft.command = example(draft.worker); build(); });
  $("b-budget").addEventListener("input", (e) => { draft.budget = e.target.value; build(); });
  $("b-cmd").addEventListener("input", (e) => { draft.command = e.target.value; build(); });
  $("build").addEventListener("submit", async (e) => {
    e.preventDefault();
    const note = $("b-note"), err = budgetError() || (draft.command.trim() ? "" : "Type the command to run");
    if (err) { note.textContent = err; note.className = "note bad"; return; }
    try { await navigator.clipboard.writeText(V.buildCommand(draft)); note.textContent = "Copied. Paste it into your terminal."; note.className = "note ok"; }
    catch (x) { note.textContent = "Your browser blocked the clipboard. Select the line above and copy it."; note.className = "note bad"; }
  });
  $("b-cmd").value = draft.command; build();

  /* ---------------- the pill: a highlight that follows, a menu that unfolds ---------------- */
  const pill = $("pill"), pillHl = $("pill-hl"), navLinks = [...document.querySelectorAll(".pill-nav a")];
  const secLinks = navLinks.filter((a) => !a.hasAttribute("data-page"));
  let navOn = null;
  const hl = (a) => { if (!a) { pillHl.style.opacity = "0"; return; } pillHl.style.opacity = "1"; thumb(pillHl, a); };
  navLinks.forEach((a) => { a.addEventListener("pointerenter", () => hl(a)); });
  $("pill-nav").addEventListener("pointerleave", () => hl(navOn));
  $("menu-btn").addEventListener("click", () => { const open = !pill.classList.contains("open"); pill.classList.toggle("open", open); $("menu-btn").setAttribute("aria-expanded", String(open)); });
  navLinks.forEach((a) => a.addEventListener("click", () => { pill.classList.remove("open"); $("menu-btn").setAttribute("aria-expanded", "false"); }));
  const sections = secLinks.map((a) => document.querySelector(a.getAttribute("href")));
  const covers = [...document.querySelectorAll("[data-cover]")];
  function onScroll() {
    // which section is in view, and is there paper under the brand?
    const mid = innerHeight * 0.4;
    let cur = null;
    sections.forEach((s, i) => { const r = s.getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) cur = secLinks[i]; });
    if (cur !== navOn) { navOn = cur; navLinks.forEach((a) => a.classList.toggle("on", a === cur)); if (!pill.matches(":hover")) hl(cur); }
    document.body.classList.toggle("paper-under", covers.some((el) => { const r = el.getBoundingClientRect(); return r.top <= 40 && r.bottom >= 40; }));
    guideProgress();
    stackProgress();
  }

  /* ---------------- the guide: which step you are on ---------------- */
  const steps = [...document.querySelectorAll(".step")], railLinks = [...document.querySelectorAll("#g-rail a")], gBar = $("g-bar");
  function guideProgress() {
    const mid = innerHeight * 0.45;
    let at = -1;
    steps.forEach((s, i) => { if (s.getBoundingClientRect().top <= mid) at = i; });
    railLinks.forEach((a, i) => { a.classList.toggle("on", i === at); a.classList.toggle("done", i < at); });
    const first = steps[0].getBoundingClientRect(), last = steps[steps.length - 1].getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (mid - first.top) / Math.max(1, last.bottom - first.top)));
    gBar.style.transform = `scaleY(${p.toFixed(4)})`;
  }

  /* ---------------- the node stack: one card at a time turns to paper ---------------- */
  const stackSec = $("network"), track = $("stack-track"), cards = [...track.children], dots = [...document.querySelectorAll("#stack-dots li")];
  let stackAt = -1;
  function stackProgress() {
    const r = stackSec.getBoundingClientRect(), span = r.height - innerHeight;
    const p = Math.min(1, Math.max(0, -r.top / Math.max(1, span)));
    const f = p * (cards.length - 1), i = Math.floor(f), t = f - i;
    const c = (k) => cards[Math.min(cards.length - 1, k)];
    const y = c(i).offsetTop + c(i).offsetHeight / 2, y2 = c(i + 1).offsetTop + c(i + 1).offsetHeight / 2;
    const ease = t * t * (3 - 2 * t);
    track.style.transform = `translate3d(0, ${(-(y + (y2 - y) * ease)).toFixed(1)}px, 0)`;
    const on = Math.round(f);
    if (on !== stackAt) { stackAt = on; cards.forEach((el, k) => el.classList.toggle("on", k === on)); dots.forEach((d, k) => d.classList.toggle("on", k === on)); }
  }

  /* ---------------- glass that catches the cursor ---------------- */
  let lit = null;
  document.addEventListener("pointermove", (e) => {
    const el = e.target.closest && e.target.closest(".glass, .solid, .st");
    if (el !== lit) { if (lit) lit.classList.remove("lit"); lit = el; if (el) el.classList.add("lit"); }
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", (e.clientX - r.left).toFixed(0) + "px");
    el.style.setProperty("--my", (e.clientY - r.top).toFixed(0) + "px");
  }, { passive: true });

  /* ---------------- FAQ: open and close with a measured height ---------------- */
  document.querySelectorAll(".faq-list details").forEach((d) => {
    const s = d.querySelector("summary"), a = d.querySelector(".ans");
    s.addEventListener("click", (e) => {
      if (!window.gsap || reduce) return;
      e.preventDefault();
      if (d.open) gsap.to(a, { height: 0, opacity: 0, duration: 0.45, ease: "expo.out", onComplete: () => { d.open = false; gsap.set(a, { clearProps: "all" }); } });
      else { d.open = true; gsap.fromTo(a, { height: 0, opacity: 0 }, { height: "auto", opacity: 1, duration: 0.7, ease: "expo.out", clearProps: "height" }); }
    });
  });

  function refreshLayout() { if (window.ScrollTrigger) ScrollTrigger.refresh(); if (window.ELAPSEN_WORLD) ELAPSEN_WORLD.measure(); onScroll(); }

  /* ---------------- motion ---------------- */
  function splitWords(el) {
    const text = el.textContent; el.setAttribute("aria-label", text);
    el.innerHTML = text.split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? w : `<span class="w" aria-hidden="true">${esc(w)}</span>`)).join("");
    return el.querySelectorAll(".w");
  }
  function motion() {
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", () => { thumb(osHl, osBtns.find((b) => b.getAttribute("aria-pressed") === "true")); thumb(tabHl, tabBtns[howAt]); onScroll(); });
    onScroll();
    const watch = (el, fn) => new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); fn(); } }, { threshold: 0.2 }).observe(el);
    watch($("term"), playTerm);

    if (!window.gsap || reduce) { clocks(); return; }
    gsap.registerPlugin(ScrollTrigger);
    root.classList.add("js-motion");

    // one clock for everything: Lenis eases the wheel, GSAP's ticker drives it, ScrollTrigger and the 3D camera read the result
    if (window.Lenis) {
      const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9, anchors: { offset: -96 } });
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    }

    // hero: words rise out of a blur once the world is up; the pill unfolds from its button
    const heroWords = splitWords($("hero-t"));
    const intro = gsap.timeline({ paused: true, defaults: { ease: "expo.out" } });
    intro.from(heroWords, { yPercent: 70, opacity: 0, filter: "blur(14px)", duration: 1.5, stagger: 0.07 }, 0.1)
      .from(".hero .eyebrow, .hero-lead, .hero .acts", { y: 24, opacity: 0, filter: "blur(8px)", duration: 1.2, stagger: 0.08 }, 0.35)
      .from(".hero-foot > *", { y: 30, opacity: 0, duration: 1.2, stagger: 0.08 }, 0.6)
      .from(pill, { clipPath: "inset(0 0 0 calc(100% - 48px) round 999px)", duration: 1.3, clearProps: "clipPath" }, 0.2)
      .from(".brand", { opacity: 0, x: -10, duration: 1 }, 0.3);
    const go = () => intro.play();
    if (root.classList.contains("world-on") || root.classList.contains("no-webgl")) go();
    else { new MutationObserver((m, o) => { if (root.classList.contains("world-on") || root.classList.contains("no-webgl")) { o.disconnect(); setTimeout(go, 250); } }).observe(root, { attributes: true, attributeFilter: ["class"] }); setTimeout(go, 2500); }

    // headings: word by word, sharpening as they arrive
    document.querySelectorAll(".split:not(#hero-t)").forEach((h) => {
      const w = splitWords(h);
      gsap.from(w, { yPercent: 60, opacity: 0, filter: "blur(10px)", duration: 1.1, stagger: 0.05, ease: "expo.out", scrollTrigger: { trigger: h, start: "top 85%", once: true } });
    });
    ScrollTrigger.batch(".rv", { start: "top 90%", once: true, onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1, stagger: 0.07, ease: "expo.out", overwrite: "auto" }) });

    // glass cards morph in: they arrive tipped back and a little small, and settle flat as they reach the reading line.
    // Transform only, so the compositor does the work and the frame stays at 60.
    document.querySelectorAll(".card:not(.how .card):not(.st), .lab, .tabs, .how, .start-cmds").forEach((c) => {
      gsap.fromTo(c, { rotationX: 16, scale: 0.93, transformPerspective: 1400, transformOrigin: "50% 100%" },
        { rotationX: 0, scale: 1, ease: "none", scrollTrigger: { trigger: c, start: "top bottom", end: "top 62%", scrub: true } });
    });
    // section heads lift away as they leave the top, so one chapter folds into the next
    document.querySelectorAll(".about-head, .sheet-head").forEach((h) => {
      gsap.to(h, { y: -40, scale: 0.97, opacity: 0.2, ease: "none", scrollTrigger: { trigger: h, start: "top 18%", end: "bottom -10%", scrub: true } });
    });

    // paper sheets rise over the world: they grow from a slightly smaller card into full width
    document.querySelectorAll(".sheet").forEach((s) => {
      gsap.fromTo(s, { scale: 0.94, y: 40 }, { scale: 1, y: 0, ease: "none", scrollTrigger: { trigger: s, start: "top bottom", end: "top 35%", scrub: 0.6 } });
    });
    // the dark terminal tilts up into place, like a screen being raised
    gsap.fromTo(".term", { rotationX: 24, y: 40, transformPerspective: 1200, transformOrigin: "50% 100%" }, { rotationX: 0, y: 0, ease: "none", scrollTrigger: { trigger: ".term", start: "top bottom", end: "top 55%", scrub: 0.6 } });
    // the hero copy drifts and fades as the camera starts to move
    gsap.to(".hero-in, .hero-foot", { yPercent: -18, opacity: 0, ease: "none", scrollTrigger: { trigger: "#hero", start: "top top", end: "bottom 25%", scrub: true } });
    clocks();
    document.fonts.ready.then(refreshLayout);
  }

  stats(); setInterval(stats, 10_000);
  if (document.readyState === "complete") motion(); else addEventListener("load", motion);
})();
