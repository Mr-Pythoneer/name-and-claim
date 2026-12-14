// Draws World War armies and battles on the map (rules in src/data/war.js).
// Armies travelling show as a tank column, a ship or a plane heading along their route, with a dashed line to where
// they're going. A battle shows as a small marker; zoom in past BATTLE_ZOOM (or click the marker) and it opens into
// a close-up: both armies in ranks, the front line moving as one side gains, gunfire, and losses as they happen.
//
// const view = WarView(map, { color(owner), name(owner), me, now(), })
//   color(owner) -> CSS colour (owner null = unclaimed land), name(owner) -> label, me = my owner id,
//   now() -> the clock armies' dep/arr use, in seconds (call it as often as you like; it should move smoothly)
// view.set(armies, battles)  armies: [{ id, owner, n, via, path, dep, arr, from, to, retreat?, est? }]
//                            (retreat: survivors falling back after their side broke, drawn dimmer;
//                            est: n is only an estimate under fog of war, labelled "about N"; a battle can have est too)
//                            battles: [{ country, att, def, a, d, aStart, dStart, aRally, dRally, start }]
//                            (a clash between two armies that met on the way has field: true, id and xy instead of country)
// view.clear()
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const BATTLE_ZOOM = 2.6;
  const NEUTRAL = "#8a9aa8";

  // top-down shapes pointing along +x
  const GLYPH = {
    land: '<rect x="-6.5" y="-4" width="13" height="8" rx="1.2" class="hull"/><rect x="-6.5" y="-5.2" width="13" height="1.6" class="track"/><rect x="-6.5" y="3.6" width="13" height="1.6" class="track"/><circle r="2.6" class="turret"/><path d="M1 0h8.5" class="gun"/>',
    sea: '<path d="M10 0 4.5-3.6H-8.5v7.2H4.5Z" class="hull"/><rect x="-5" y="-1.8" width="5" height="3.6" class="turret"/><path d="M1 0h4" class="gun"/>',
    air: '<path d="M10 0 0-1.3-2.5-9h-2.6l1.1 7.6-5.3.5-1.8-3.3h-1.4l.7 4.2-.7 4.2h1.4l1.8-3.3 5.3.5-1.1 7.6h2.6L0 1.3Z" class="hull"/>',
  };
  const VIA_WORD = { land: "by land", sea: "by sea", air: "by air" };

  function WarView(map, opts) {
    const layer = map.unitLayer;
    const routes = el("g", { class: "war-routes" }, layer);
    const units = el("g", { class: "war-armies" }, layer);
    const fights = el("g", { class: "war-battles" }, layer);
    let armies = [], battles = [];
    const aNodes = new Map(), bNodes = new Map();
    const pinned = new Set(); // battles opened by clicking their marker
    let raf = null;
    const color = (o) => (o == null ? NEUTRAL : opts.color(o) || NEUTRAL);
    const nameOf = (o) => (o == null ? "Defenders" : opts.name(o) || "?");
    const xyOf = (k) => (window.COUNTRY_XY || {})[k] || map.centroid(k);

    // an SVG path through pts that lifts the pen where a route crosses the map's edge (the hop has no length)
    const dOf = (pts) => pts.map((q, i) => (i && window.WAR.segLen(pts[i - 1], q) ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1)).join("");
    function set(a, b) {
      armies = a || []; battles = b || [];
      sync();
      if (!raf && (armies.length || battles.length)) raf = requestAnimationFrame(frame);
    }
    function clear() { set([], []); plan(null); plans(null); supply([]); }
    // a route being planned: a dotted line through its stops (null hides it)
    let planLine = null;
    function plan(path) {
      if (!path || path.length < 2) { if (planLine) planLine.remove(); planLine = null; return; }
      if (!planLine) planLine = el("path", { class: "war-plan" }, routes);
      planLine.setAttribute("d", dOf(path));
    }

    // ---- battle plans and supply lines (src/data/plans.js) ----
    // plans(paths): the dotted lines of every group of a battle plan (or of a multi-country order); null hides them
    const planLines = [];
    function plans(paths) {
      const list = (paths || []).filter((p) => p && p.length > 1);
      while (planLines.length > list.length) planLines.pop().remove();
      while (planLines.length < list.length) planLines.push(el("path", { class: "war-plan" }, routes));
      list.forEach((p, i) => planLines[i].setAttribute("d", dOf(p)));
    }
    // supply(lines): [{ id, owner, pts: [[x, y], ...], cut }], drawn dotted in the owner's colour; cut ones red, flashing
    const supLines = new Map();
    function supply(list) {
      const seen = new Set();
      for (const l of list || []) {
        if (!l.pts || l.pts.length < 2) continue;
        seen.add(l.id);
        let n = supLines.get(l.id);
        if (!n) { n = el("path", {}, routes); routes.insertBefore(n, routes.firstChild); supLines.set(l.id, n); }
        const pts = dOf(window.WAR.joinWrapped(l.pts)); // a line over the Pacific goes the short way round
        if (n.getAttribute("d") !== pts) n.setAttribute("d", pts);
        const cls = `war-supply${l.owner === opts.me ? " mine" : ""}${l.cut ? " cut" : ""}`;
        if (n.getAttribute("class") !== cls) n.setAttribute("class", cls);
        n.style.stroke = l.cut ? "" : color(l.owner);
      }
      for (const [id, n] of supLines) if (!seen.has(id)) { n.remove(); supLines.delete(id); }
    }

    // ---- create / remove nodes to match the data ----
    function sync() {
      const seenA = new Set();
      for (const a of armies) {
        seenA.add(a.id);
        let n = aNodes.get(a.id);
        if (!n) {
          const mineA = a.owner === opts.me;
          const g = el("g", { class: `army via-${a.via}${mineA ? " mine" : ""}${a.retreat ? " retreat" : ""}` }, units);
          const s = el("g", {}, g);
          const rot = el("g", { class: "rot" }, s);
          rot.innerHTML = GLYPH[a.via] || GLYPH.land;
          const lbl = el("text", { y: -9, "text-anchor": "middle", class: "n" }, s);
          const line = el("path", { class: `war-route via-${a.via}${mineA ? " mine" : ""}${a.retreat ? " retreat" : ""}` }, routes);
          const dot = el("circle", { r: 2.2, class: "war-dest" }, routes);
          n = { g, s, rot, lbl, line, dot, key: "" };
          aNodes.set(a.id, n);
        }
        const c = color(a.owner);
        n.g.style.setProperty("--c", c); n.line.style.stroke = c; n.dot.style.fill = c;
        n.lbl.textContent = a.est ? `about ${window.WAR.rough(a.n)}` : Math.round(a.n);
        const end = a.path[a.path.length - 1];
        n.dot.setAttribute("cx", end[0]); n.dot.setAttribute("cy", end[1]);
      }
      for (const [id, n] of aNodes) if (!seenA.has(id)) { n.g.remove(); n.line.remove(); n.dot.remove(); aNodes.delete(id); }

      const seenB = new Set();
      for (const b of battles) {
        const key = b.id || b.country;
        seenB.add(key);
        let n = bNodes.get(key);
        if (!n) { n = makeBattle(b, key); bNodes.set(key, n); }
        n.b = b;
      }
      for (const [k, n] of bNodes) if (!seenB.has(k)) { n.g.remove(); bNodes.delete(k); pinned.delete(k); }
    }

    function makeBattle(b, key) {
      const [x, y] = b.xy || xyOf(b.country);
      const g = el("g", { class: `battle${b.field ? " field" : ""}`, transform: `translate(${x},${y})` }, fights);
      // small marker
      const mark = el("g", { class: "bmark", "data-pick": "" }, g);
      mark._pick = () => { pinned.add(key); map.focusPoint([x, y], Math.max(map.zoom, BATTLE_ZOOM + 0.8)); };
      el("circle", { r: 13, class: "bring" }, mark);
      el("circle", { r: 9, class: "bdisc" }, mark);
      el("path", { d: "M-4.5-4.5 4.5 4.5M4.5-4.5-4.5 4.5M-5.5-2.5-2.5-5.5M5.5-2.5 2.5-5.5", class: "swords" }, mark);
      const barA = el("rect", { x: -12, y: 12, height: 3, class: "bar" }, mark);
      const barD = el("rect", { y: 12, height: 3, class: "bar" }, mark);
      // close-up
      // drawn above the country, with a pointer down to it, so the country itself stays visible
      const bigOuter = el("g", { class: "bdetail" }, g);
      el("circle", { r: 3, class: "bpin" }, bigOuter);
      const big = el("g", {}, bigOuter);
      el("path", { d: "M-6 54 0 64 6 54", class: "panel" }, big);
      el("rect", { x: -104, y: -70, width: 208, height: 124, rx: 4, class: "panel" }, big);
      const title = el("text", { x: -96, y: -56, class: "btitle" }, big);
      const clock = el("text", { x: 96, y: -56, "text-anchor": "end", class: "btitle" }, big);
      const nA = el("text", { x: -96, y: -43, class: "bname" }, big);
      const nD = el("text", { x: 96, y: -43, "text-anchor": "end", class: "bname" }, big);
      el("rect", { x: -96, y: -36, width: 192, height: 64, class: "field", ...(b.via === "sea" ? { style: "fill:#0a1c2e" } : b.via === "air" ? { style: "fill:#101b26" } : {}) }, big);
      const ground = el("g", {}, big);
      const ranksA = el("g", { class: "ranks" }, ground), ranksD = el("g", { class: "ranks" }, ground);
      const front = el("path", { class: "front" }, ground);
      const shots = el("g", { class: "shots" }, ground);
      const booms = el("g", {}, ground);
      const cA = el("text", { x: -96, y: 46, class: "bcount" }, big);
      const cD = el("text", { x: 96, y: 46, "text-anchor": "end", class: "bcount" }, big);
      const rA = el("text", { x: -54, y: 45, class: "brally" }, big);
      const rD = el("text", { x: 54, y: 45, "text-anchor": "end", class: "brally" }, big);
      const tracer = [];
      for (let i = 0; i < 7; i++) tracer.push({ line: el("line", { class: "tracer" }, shots), life: 0 });
      return { g, mark, barA, barD, big, bigOuter, title, clock, nA, nD, ranksA, ranksD, front, booms, cA, cD, rA, rD, tracer,
        shownA: b.a, shownD: b.d, lastA: b.a, lastD: b.d, posA: [], posD: [], unit: 1, sqA: -1, sqD: -1, b };
    }

    // lay out a side's ranks: columns of 6 squares, the first column at the front line
    function ranks(g, count, side, frontX, col) {
      const pos = [];
      while (g.childNodes.length < count) el("rect", { width: 6, height: 4.2, rx: 0.6 }, g);
      while (g.childNodes.length > count) g.lastChild.remove();
      for (let i = 0; i < count; i++) {
        const c = Math.floor(i / 6), r = i % 6;
        const x = side < 0 ? frontX - 6 - 4 - c * 8.5 : frontX + 4 + c * 8.5;
        const y = -32 + 3 + r * 10 + (c % 2 ? 3 : 0);
        const node = g.childNodes[i];
        node.setAttribute("x", x.toFixed(1)); node.setAttribute("y", y.toFixed(1));
        node.style.fill = col;
        pos.push([x + 3, y + 2.1]);
      }
      return pos;
    }

    let lastT = performance.now();
    function frame(now) {
      raf = null;
      const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
      const t = opts.now();
      const k = map.zoom;
      const inv = 1 / Math.pow(k, 0.85);

      for (const a of armies) {
        const n = aNodes.get(a.id);
        if (!n) continue;
        const [x, y, h] = window.WAR.posAt(a, t);
        n.g.setAttribute("transform", `translate(${x.toFixed(2)},${y.toFixed(2)})`);
        n.s.setAttribute("transform", `scale(${inv.toFixed(3)})`);
        n.rot.setAttribute("transform", `rotate(${h.toFixed(1)})`);
        const loading = t < a.dep + window.WAR.mobilize[a.via];
        n.g.classList.toggle("loading", loading);
        // the rest of the route, from where it is now
        const p = a.path;
        let pts = [[x, y]];
        // add the corners it hasn't reached yet
        const segs = []; let L = 0;
        for (let i = 1; i < p.length; i++) { const d = window.WAR.segLen(p[i - 1], p[i]); segs.push(d); L += d; }
        let walked = 0;
        const travelled = loading ? 0 : L * Math.max(0, Math.min(1, (t - a.dep - window.WAR.mobilize[a.via]) / Math.max(0.01, a.arr - a.dep - window.WAR.mobilize[a.via])));
        for (let i = 0; i < segs.length; i++) { walked += segs[i]; if (walked > travelled) pts.push(p[i + 1]); }
        n.line.setAttribute("d", dOf(pts));
        n.dot.setAttribute("r", (2.4 * inv).toFixed(2));
      }

      for (const [key, n] of bNodes) {
        const b = n.b;
        const close = k >= BATTLE_ZOOM || pinned.has(key);
        if (pinned.has(key) && k < BATTLE_ZOOM - 0.6) pinned.delete(key); // zoomed back out: close it again
        n.g.classList.toggle("open", close);
        // numbers ease toward the latest
        n.shownA += (b.a - n.shownA) * Math.min(1, dt * 4);
        n.shownD += (b.d - n.shownD) * Math.min(1, dt * 4);
        const tot = Math.max(1, n.shownA + n.shownD);
        const ca = color(b.att), cd = color(b.def);
        if (!close) {
          n.mark.setAttribute("transform", `scale(${inv.toFixed(3)})`);
          n.barA.setAttribute("width", (24 * n.shownA / tot).toFixed(1)); n.barA.style.fill = ca;
          n.barD.setAttribute("x", (-12 + 24 * n.shownA / tot).toFixed(1));
          n.barD.setAttribute("width", (24 * n.shownD / tot).toFixed(1)); n.barD.style.fill = cd;
          continue;
        }
        const sc = 0.78 / k;
        n.big.setAttribute("transform", `scale(${sc.toFixed(4)}) translate(0 -66)`);
        n.bigOuter.firstChild.setAttribute("r", (3 / k).toFixed(3));
        n.title.textContent = b.field ? (b.via === "sea" ? "CLASH AT SEA" : b.via === "air" ? "DOGFIGHT" : "CLASH") : "BATTLE";
        const secs = Math.max(0, Math.floor(t - (b.start ?? t)));
        n.clock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
        n.nA.textContent = nameOf(b.att); n.nA.style.fill = ca;
        n.nD.textContent = nameOf(b.def); n.nD.style.fill = cd;
        n.cA.textContent = b.est ? `about ${window.WAR.rough(n.shownA)}` : Math.round(n.shownA); n.cA.style.fill = ca;
        n.cD.textContent = b.est ? `about ${window.WAR.rough(n.shownD)}` : Math.round(n.shownD); n.cD.style.fill = cd;
        n.rA.textContent = b.aRally ? "RALLIED" : ""; n.rD.textContent = b.dRally ? "RALLIED" : "";
        // one square per `unit` troops, so the bigger army never needs more than 48 squares
        n.unit = Math.max(1, Math.ceil(Math.max(b.aStart || 1, b.dStart || 1) / 48));
        const share = n.shownA / tot;
        const frontX = Math.max(-40, Math.min(40, (share - 0.5) * 110)) + Math.sin(now / 900) * 1.5;
        const sqA = Math.ceil(n.shownA / n.unit - 0.01), sqD = Math.ceil(n.shownD / n.unit - 0.01);
        n.posA = ranks(n.ranksA, Math.max(0, sqA), -1, frontX, ca);
        n.posD = ranks(n.ranksD, Math.max(0, sqD), 1, frontX, cd);
        let d = `M${frontX.toFixed(1)} -34`;
        for (let i = 1; i <= 8; i++) d += `L${(frontX + (i % 2 ? 2.2 : -2.2)).toFixed(1)} ${(-34 + i * 7.5).toFixed(1)}`;
        n.front.setAttribute("d", d);
        // gunfire across the front
        for (const tr of n.tracer) {
          tr.life -= dt;
          if (tr.life <= 0 && n.posA.length && n.posD.length && Math.random() < dt * 6) {
            const fromA = Math.random() < 0.5;
            const src = (fromA ? n.posA : n.posD)[Math.floor(Math.random() * Math.min(12, (fromA ? n.posA : n.posD).length))];
            const dst = (fromA ? n.posD : n.posA)[Math.floor(Math.random() * Math.min(12, (fromA ? n.posD : n.posA).length))];
            tr.line.setAttribute("x1", src[0]); tr.line.setAttribute("y1", src[1]);
            tr.line.setAttribute("x2", dst[0]); tr.line.setAttribute("y2", dst[1]);
            tr.line.style.stroke = fromA ? ca : cd;
            tr.life = 0.18;
          }
          tr.line.style.opacity = Math.max(0, tr.life / 0.18).toFixed(2);
        }
        // a blast wherever a square was just lost
        for (const [side, shown, pos] of [["A", n.shownA, n.posA], ["D", n.shownD, n.posD]]) {
          const last = side === "A" ? n.lastA : n.lastD;
          if (last - shown >= n.unit) {
            const p = pos[Math.floor(Math.random() * Math.min(8, pos.length))] || [frontX, 0];
            const c = el("circle", { cx: p[0], cy: p[1], r: 5, class: "boom" }, n.booms);
            setTimeout(() => c.remove(), 650);
            if (side === "A") n.lastA = shown; else n.lastD = shown;
          } else if (shown > last) { if (side === "A") n.lastA = shown; else n.lastD = shown; } // reinforcements
        }
      }
      if (armies.length || battles.length) raf = requestAnimationFrame(frame);
    }

    return { set, clear, plan, plans, supply, get battleZoom() { return BATTLE_ZOOM; }, open(country) { const n = bNodes.get(country); if (n) n.mark._pick(); } };
  }

  WarView.VIA_WORD = VIA_WORD;
  window.WarView = WarView;
})();
