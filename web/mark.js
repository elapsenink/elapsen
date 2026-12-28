/* ELAPSEN · the mark. Nine outer nodes are the terminals that mine; each three hand their work to one of three inner
   nodes; the three meet around the ore at the centre. Drawn as metaballs: circles joined by liquid necks
   (after Hiroyuki Sato's metaball construction), so the same code draws the still mark and every frame of its morph.
   Works in the browser (window.ElapsenMark) and in Node (module.exports) for the exported files. */
(function (root) {
  const PI = Math.PI, rad = (d) => (d * PI) / 180;
  // in a 200-unit box centred on 100,100
  const G = { ring: 75.5, inner: 30, r: 20.5, ri: 19.5, core: 8.2, v: 0.4, handle: 2.4, reach: 46 };
  const INNER = [90, 210, 330];                                  // pointing up, then round
  const OUTER = INNER.flatMap((a) => [a - 40, a, a + 40]);       // nine, forty degrees apart

  const f = (n) => +n.toFixed(2);
  const at = (a, d) => [100 + Math.cos(rad(a)) * d, 100 - Math.sin(rad(a)) * d];

  // the neck between two circles; "" when they are too far apart to touch
  function neck(x1, y1, r1, x2, y2, r2, v = G.v, reach = G.reach) {
    const d = Math.hypot(x2 - x1, y2 - y1);
    if (r1 < 0.5 || r2 < 0.5 || v <= 0.001 || d > r1 + r2 + reach || d <= Math.abs(r1 - r2)) return "";
    let u1 = 0, u2 = 0;
    if (d < r1 + r2) {
      u1 = Math.acos(Math.min(1, (r1 * r1 + d * d - r2 * r2) / (2 * r1 * d)));
      u2 = Math.acos(Math.min(1, (r2 * r2 + d * d - r1 * r1) / (2 * r2 * d)));
    }
    const a = Math.atan2(y2 - y1, x2 - x1), spread = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
    const a1 = a + u1 + (spread - u1) * v, a2 = a - u1 - (spread - u1) * v;
    const a3 = a + PI - u2 - (PI - u2 - spread) * v, a4 = a - PI + u2 + (PI - u2 - spread) * v;
    const P = (x, y, ang, r) => [x + Math.cos(ang) * r, y + Math.sin(ang) * r];
    const p1 = P(x1, y1, a1, r1), p2 = P(x1, y1, a2, r1), p3 = P(x2, y2, a3, r2), p4 = P(x2, y2, a4, r2);
    const k = Math.min(v * G.handle, Math.hypot(p1[0] - p3[0], p1[1] - p3[1]) / (r1 + r2)) * Math.min(1, (d * 2) / (r1 + r2));
    const h1 = P(...p1, a1 - PI / 2, r1 * k), h2 = P(...p3, a3 + PI / 2, r2 * k);
    const h3 = P(...p4, a4 - PI / 2, r2 * k), h4 = P(...p2, a2 + PI / 2, r1 * k);
    const pt = (p) => `${f(p[0])} ${f(p[1])}`;
    return `M${pt(p1)}C${pt(h1)} ${pt(h2)} ${pt(p3)}L${pt(p4)}C${pt(h3)} ${pt(h4)} ${pt(p2)}Z`;
  }
  const circle = (x, y, r) => (r < 0.3 ? "" : `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`);

  /* A pose: where every node is and how strongly each neck holds.
     t runs 0 → 1: one drop of ore (0) splits in three (0.35) and the three reach out to the nine (1). */
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3); };
  const spring = (x) => { x = Math.max(0, Math.min(1, x)); return 1 - Math.exp(-6.5 * x) * Math.cos(9.5 * x); };
  const seg = (t, a, b) => (t - a) / (b - a);
  function pose(t = 1) {
    const s1 = spring(seg(t, 0.0, 0.5));
    const nodes = [], links = [];
    // the drop: big at first, it gives itself away to the three
    const dropR = 34 * (1 - ease(seg(t, 0.05, 0.42)));
    INNER.forEach((a, i) => {
      const [x, y] = at(a, G.inner * s1);
      nodes.push({ x, y, r: G.ri * Math.min(1, 0.55 + s1 * 0.45), group: i, inner: true });
    });
    OUTER.forEach((a, j) => {
      const i = Math.floor(j / 3), [ix, iy] = at(INNER[i], G.inner * s1), [ox, oy] = at(a, G.ring);
      // each outer node leaves its inner parent; the side ones a beat later than the middle one
      const lag = j % 3 === 1 ? 0 : 0.08, s = spring(seg(t, 0.32 + lag, 1.0));
      nodes.push({ x: ix + (ox - ix) * s, y: iy + (oy - iy) * s, r: G.r * Math.min(1, ease(seg(t, 0.3 + lag, 0.62))), group: i });
      links.push([i, 3 + j, 1]);
    });
    return { nodes, links, drop: dropR, core: G.core * ease(seg(t, 0.78, 1)) };
  }

  // the ink shape and the ore, as SVG path data
  function paths(t = 1) {
    const p = pose(t), n = p.nodes, out = [];
    if (p.drop > 0.3) { out.push(circle(100, 100, p.drop)); n.slice(0, 3).forEach((a) => out.push(neck(100, 100, p.drop, a.x, a.y, a.r, 0.5, 30))); }
    n.forEach((a) => out.push(circle(a.x, a.y, a.r)));
    p.links.forEach(([i, j, w]) => out.push(neck(n[i].x, n[i].y, n[i].r, n[j].x, n[j].y, n[j].r, G.v * w)));
    return { ink: out.filter(Boolean).join(""), ore: circle(100, 100, p.core) };
  }

  // a complete standalone SVG
  function svg({ ink = "#0e0f0d", ore = "#f3aa3c", bg = null, size = 200, pad = 0 } = {}) {
    const p = paths(1), vb = `${-pad} ${-pad} ${200 + pad * 2} ${200 + pad * 2}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${size}">` +
      (bg ? `<rect x="${-pad}" y="${-pad}" width="${200 + pad * 2}" height="${200 + pad * 2}" fill="${bg}"/>` : "") +
      `<path fill="${ink}" d="${p.ink}"/><path fill="${ore}" d="${p.ore}"/></svg>`;
  }

  // in the page: every [data-mark] svg draws itself, unfolds once, and stirs on hover
  function mount(el) {
    const ink = el.querySelector("[data-ink]"), ore = el.querySelector("[data-ore]");
    if (!ink) return;
    const draw = (t) => { const p = paths(t); ink.setAttribute("d", p.ink); if (ore) ore.setAttribute("d", p.ore); };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const play = (from, ms) => {
      cancelAnimationFrame(raf);
      const t0 = performance.now();
      const step = (now) => { const k = Math.min(1, (now - t0) / ms); draw(from + (1 - from) * k); if (k < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    };
    draw(1);
    if (reduce) return;
    if (el.hasAttribute("data-mark-intro")) {
      // unfold with the page: once the world behind it is up, or after a moment at most
      draw(0);
      const html = document.documentElement, ready = () => /world-on|no-webgl/.test(html.className);
      let done = false;
      const go = () => { if (done) return; done = true; setTimeout(() => play(0, 1900), Number(el.dataset.markIntro) || 0); };
      if (ready()) go();
      else { new MutationObserver((m, o) => { if (ready()) { o.disconnect(); go(); } }).observe(html, { attributes: true, attributeFilter: ["class"] }); setTimeout(go, 2600); }
    }
    const host = el.closest("a, button") || el;
    host.addEventListener("pointerenter", () => play(0.34, 1100));
  }

  const api = { G, neck, circle, pose, paths, svg, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.ElapsenMark = api;
    const run = () => document.querySelectorAll("[data-mark]").forEach(mount);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
  }
})(typeof window !== "undefined" ? window : globalThis);
