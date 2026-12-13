// Two more study modes on top of game.js (window.NC):
// - Find it on the map: we give the name, you click the place. Its own record ("nameclaim.find.v1"), no Atlas medals.
// - Blank map test: a numbered map and an answer sheet, marked all at once like the printed test, and printable.
(function () {
  "use strict";
  const NC = window.NC;
  if (!NC || !window.WorldMap) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const { map, ui, feedback, show, PLACES, COUNTRIES, WATERS, INDEX, Mastery } = NC;
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const onList = (k) => !!WATERS[k] || !window.STUDY_KEYS || window.STUDY_KEYS.has(k);
  const pct = (r, n) => Math.round((100 * r) / n);
  const nameOf = (k) => PLACES[k].name;
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
  };
  function picker(boxSel, cb) {
    $(boxSel).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$(boxSel + " button").forEach((x) => x.classList.toggle("on", x === b));
      cb(b.dataset.p);
    });
  }

  // ======================= Find it on the map =======================
  const FIND_KEY = "nameclaim.find.v1";
  const findStats = store.get(FIND_KEY) || {}; // key -> { c: found, m: missed }
  function findRecord(k, ok) {
    const r = findStats[k] || { c: 0, m: 0 };
    if (ok) r.c++; else r.m++;
    findStats[k] = r;
    store.set(FIND_KEY, findStats);
  }
  // weak spots here come from this mode's own record: most missed first, places never tried after those
  function findItems(filter) {
    if (filter !== "weak") return NC.practiceItems(filter);
    const score = (k) => { const r = findStats[k] || { c: 0, m: 0 }; return (r.c + 1) / (r.c + r.m + 2); };
    return shuffle(NC.practiceItems("all")).sort((a, b) => score(a) - score(b)).slice(0, 20);
  }

  let findFilter = "all";
  let F = null; // { queue, idx, total, right, missed, again, wait, timer }
  let findRetry = [];
  picker("#pick-find", (v) => (findFilter = v));
  $("#btn-find").addEventListener("click", () => show("scr-find"));
  $("#btn-find-go").addEventListener("click", () => startFind(findItems(findFilter)));

  const setState = (k, st) => (WATERS[k] ? map.setWater(k, { "data-state": st }) : map.setCountry(k, { "data-state": st }));

  function startFind(keys) {
    if (!keys.length) return;
    stopFind();
    NC.studyMode("find");
    document.body.classList.add("practicing", "finding");
    show(null);
    ui.skip.hidden = false;
    F = { queue: shuffle([...keys]), idx: 0, total: keys.length, right: [], missed: [], again: new Set(), wait: false, timer: 0 };
    NC.buildJump();
    for (const k of map.countryKeys) {
      map.setCountry(k, { "data-state": onList(k) ? "plain" : "out", "data-sel": false, "data-src": false, "data-flash": false, "data-fort": false, "data-mood": false });
    }
    for (const w of window.WATER_ROWS) map.setWater(w.key, { "data-state": "plain", "data-sel": false, "data-flash": false });
    feedback("Pan and zoom the map yourself, then click the place.", "info");
    // a set from one region starts on that region; anything else starts on the whole map
    const cs = keys.filter((k) => COUNTRIES[k]);
    const regions = new Set(cs.map((k) => COUNTRIES[k].region));
    if (cs.length === keys.length && regions.size === 1) map.fitBounds(map.boundsOf(cs), { pad: 0.06, maxZoom: 6 });
    else map.reset();
    findShow();
  }
  function findShow() {
    const k = F.queue[F.idx];
    setState(k, "plain"); // a place coming round again must not stand out
    const n = F.idx < F.total ? `${F.idx + 1} of ${F.total}` : "Second try";
    ui.prompt.innerHTML = `${WATERS[k] ? "Find the body of water" : "Find"}: <b class="find-name">${esc(nameOf(k))}</b>`
      + ` <span class="find-n">${n}, ${F.right.length} right so far</span>`;
    F.wait = false;
  }
  // every map click while Find it runs comes here (game.js sends them on while mode is "find")
  function click(type, k) {
    if (!F || NC.mode !== "find" || F.wait) return;
    const t = F.queue[F.idx];
    if (type !== "wild" && k === t) return findRight(t);
    if (type === "wild" || !PLACES[k] || !onList(k)) return findMiss(t, "That one isn't on the list.");
    map.ping(NC.placeXY(k), nameOf(k), "other", 2600);
    findMiss(t, `That's ${NC.theName(k)}.`);
  }
  function findRight(k) {
    F.wait = true;
    findRecord(k, true);
    if (F.idx < F.total) F.right.push(k); // only a first-time find counts towards the score
    setState(k, "done-ok");
    map.ping(NC.placeXY(k), nameOf(k), "", 1200);
    feedback(`Right: ${nameOf(k)}.`, "ok");
    findNext(700);
  }
  function findMiss(k, why) {
    F.wait = true;
    findRecord(k, false);
    if (!F.missed.includes(k)) F.missed.push(k);
    if (!F.again.has(k)) { F.again.add(k); F.queue.push(k); } // comes back once more at the end
    const xy = NC.placeXY(k);
    setState(k, "target");
    if (!WATERS[k]) map.raise(k);
    map.ensureVisible(k, !!WATERS[k]);
    map.ping(xy, nameOf(k), "reveal", 2600);
    feedback(`${why} ${nameOf(k)} is here.`, "bad");
    findNext(2400, () => setState(k, "done-miss"));
  }
  function findNext(ms, before) {
    const run = F;
    run.timer = setTimeout(() => {
      if (F !== run || NC.mode !== "find") return;
      if (before) before();
      F.idx++;
      if (F.idx >= F.queue.length) return findEnd();
      findShow();
    }, ms);
  }
  ui.skip.addEventListener("click", () => {
    if (F && NC.mode === "find" && !F.wait) findMiss(F.queue[F.idx], "Skipped.");
  });
  function stopFind() {
    if (F) clearTimeout(F.timer);
    F = null;
    document.body.classList.remove("finding", "practicing");
  }
  function findEnd() {
    const n = F.total, r = F.right.length, missed = F.missed.slice();
    stopFind();
    NC.setMode("title");
    $("#end-title").textContent = `Find it: ${r} of ${n} (${pct(r, n)}%)`;
    $("#end-body").innerHTML = missed.length
      ? `<p class="sub">Missed:</p><ul class="missed">${missed.map((k) => `<li>${esc(nameOf(k))}</li>`).join("")}</ul>`
      : `<p class="sub">Every place found first time.</p>`;
    $("#end-btns").innerHTML = (missed.length ? `<button class="primary" data-go="find-retry">Retry the ${missed.length} I missed</button>` : "")
      + `<button data-go="find-menu">Find it menu</button><button class="ghost" data-go="title">Title</button>`;
    findRetry = missed;
    show("scr-end");
  }
  // game.js's Menu handler runs first and goes to the title; this tidies up after it
  $("#btn-menu").addEventListener("click", () => { if (F) stopFind(); });
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]");
    if (!g) return;
    if (g.dataset.go === "find-retry") startFind(findRetry);
    if (g.dataset.go === "find-menu") show("scr-find");
  });

  // ======================= Blank map test =======================
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const a in attrs) n.setAttribute(a, attrs[a]);
    if (parent) parent.appendChild(n);
    return n;
  };
  let blankFilter = "weak";
  let B = null; // { rows: [{ k, n, lab, row, input, res }], handed, missed, cur, quiet }
  let bmap = null, pmap = null;
  const ptOf = {}; // where each place's number goes: the country's centroid, or the water's first marker
  picker("#pick-blank", (v) => (blankFilter = v));
  $("#btn-blank").addEventListener("click", () => show("scr-blank-setup"));
  $("#btn-blank-go").addEventListener("click", () => {
    // leave a campaign or the shared world the way the practice test does
    if (NC.mode === "world" && window.WorldMode) window.WorldMode.leave();
    if (NC.mode === "campaign" || NC.mode === "world") NC.setMode("title");
    startBlank(NC.practiceItems(blankFilter));
  });

  function ensureMaps() {
    if (bmap) return;
    bmap = WorldMap($("#blank-map"), {
      onCountry: (k) => { const r = B && B.rows.find((x) => x.k === k); if (r) r.input.focus(); },
    });
    pmap = WorldMap($("#blank-print-map"), { waters: false });
    for (const k of bmap.countryKeys) ptOf[k] = bmap.centroid(k);
    for (const w of window.WATER_ROWS) {
      const m = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec($(`#blank-map [data-water="${w.key}"]`).getAttribute("transform"));
      ptOf[w.key] = [+m[1], +m[2]];
    }
    for (const w of window.WATER_ROWS) bmap.setWater(w.key, { "data-state": "out" }); // the numbers mark the waters
  }
  function paintPlain(m) {
    for (const k of m.countryKeys) m.setCountry(k, { "data-state": onList(k) ? "plain" : "out", "data-sel": false });
  }
  // a box around every numbered place, with a little room for the numbers
  function boundsFor(keys) {
    const cs = keys.filter((k) => COUNTRIES[k]);
    let [[x0, y0], [x1, y1]] = cs.length ? bmap.boundsOf(cs) : [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (const k of keys) { const [x, y] = ptOf[k]; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const w = Math.max(x1 - x0, 60), h = Math.max(y1 - y0, 40);
    return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy + h / 2]];
  }
  // a number label: an outer group placed on the map, an inner one scaled so the label keeps its size
  function label(parent, n, xy, water, size) {
    const g = svgEl("g", { class: "bl-pt" + (water ? " water-pt" : ""), transform: `translate(${xy[0]},${xy[1]})` }, parent);
    const inner = svgEl("g", { class: "bl-lab" }, g);
    const h = size.h, w = size.pad + size.digit * String(n).length;
    const rect = svgEl("rect", { x: -w / 2, y: -h / 2, width: w, height: h, rx: water ? h / 2 : size.r }, inner);
    const t = svgEl("text", { x: 0, y: size.base, "text-anchor": "middle" }, inner);
    t.textContent = n;
    return { g, inner, rect, w, h };
  }
  const SCREEN_LABEL = { h: 16, pad: 8, digit: 7.5, r: 1.5, base: 4.3 }; // in screen pixels

  function startBlank(keys) {
    if (!keys.length) return;
    ensureMaps();
    show("scr-blank");
    buildSheet(keys);
  }
  function buildSheet(keys) {
    // numbered from west to east, so each number sits near the ones before and after it
    const order = keys.slice().sort((a, b) => ptOf[a][0] - ptOf[b][0] || ptOf[a][1] - ptOf[b][1]);
    B = { rows: [], handed: false, missed: [], cur: null, quiet: false };
    paintPlain(bmap);
    bmap.unitLayer.innerHTML = "";
    const sheet = $("#blank-sheet");
    sheet.innerHTML = "";
    order.forEach((k, i) => {
      const n = i + 1;
      const lab = label(bmap.unitLayer, n, ptOf[k], !!WATERS[k], SCREEN_LABEL);
      lab.g.setAttribute("data-pick", "");
      const row = document.createElement("div");
      row.className = "bl-row";
      row.setAttribute("role", "listitem");
      row.innerHTML = `<label class="bl-n" for="bl-in-${n}">${n}</label>`
        + `<input id="bl-in-${n}" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">`
        + `<div class="bl-res"></div>`;
      sheet.appendChild(row);
      const r = { k, n, lab, row, input: row.querySelector("input"), res: row.querySelector(".bl-res") };
      lab.g._pick = () => r.input.focus();
      r.input.addEventListener("focus", () => markRow(r));
      r.input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const nx = B.rows[i + 1];
        if (nx) nx.input.focus();
        else if (!B.handed) $("#blank-hand").focus();
      });
      B.rows.push(r);
    });
    labelScale = 0;
    bmap.fitBounds(boundsFor(order), { pad: 0.06, maxZoom: 6 });
    $("#blank-score").textContent = `${order.length} ${order.length === 1 ? "place" : "places"}. Type the name of each numbered place. `
      + "Click a number on the map to go to its line. Zoom in where the numbers crowd together.";
    $("#blank-score").classList.remove("score");
    $("#blank-hand").hidden = false;
    $("#blank-retry").hidden = true;
    buildPrint(order);
    sheet.scrollTop = 0;
    if (!NC.coarse) { B.quiet = true; B.rows[0].input.focus({ preventScroll: true }); B.quiet = false; }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  // focusing a line lights up its number (and its country) on the map, and brings it into view if it's off screen
  function markRow(r) {
    if (!B) return;
    if (B.cur && B.cur !== r) {
      B.cur.lab.g.classList.remove("on");
      if (COUNTRIES[B.cur.k]) bmap.setCountry(B.cur.k, { "data-sel": false });
    }
    B.cur = r;
    r.lab.g.classList.add("on");
    r.lab.g.parentNode.appendChild(r.lab.g); // above its neighbours
    if (COUNTRIES[r.k]) { bmap.setCountry(r.k, { "data-sel": true }); bmap.raise(r.k); }
    if (B.quiet) return;
    const box = $("#blank-map").getBoundingClientRect(), lb = r.lab.g.getBoundingClientRect();
    const cx = (lb.left + lb.right) / 2, cy = (lb.top + lb.bottom) / 2, m = 16;
    if (cx < box.left + m || cx > box.right - m || cy < box.top + m || cy > box.bottom - m) bmap.focusPoint(ptOf[r.k], bmap.zoom);
  }
  // labels keep the same size on screen at any zoom
  let raf = 0, labelScale = 0;
  function tick() {
    raf = 0;
    if (!B || $("#scr-blank").hidden) return;
    const svg = $("#blank-map");
    const ppu = Math.min(svg.clientWidth / 1000, svg.clientHeight / 520) || 1; // screen pixels per map unit at zoom 1
    const s = (svg.clientWidth < 520 ? 0.85 : 1) / (ppu * bmap.zoom);
    if (Math.abs(s - labelScale) > 1e-6) {
      labelScale = s;
      for (const r of B.rows) r.lab.inner.setAttribute("transform", `scale(${s})`);
    }
    raf = requestAnimationFrame(tick);
  }
  $(".blank-zoom").addEventListener("click", (e) => {
    const z = e.target.closest("button")?.dataset.bz;
    if (!bmap || !z) return;
    if (z === "in") bmap.zoomBy(1.6);
    else if (z === "out") bmap.zoomBy(1 / 1.6);
    else bmap.reset();
  });

  // hand in: every line is marked at once and goes into the Atlas
  $("#blank-hand").addEventListener("click", () => {
    if (!B || B.handed) return;
    B.handed = true;
    if (B.cur) { // let the marks show
      B.cur.lab.g.classList.remove("on");
      if (COUNTRIES[B.cur.k]) bmap.setCountry(B.cur.k, { "data-sel": false });
      B.cur = null;
    }
    let right = 0;
    for (const r of B.rows) {
      const text = r.input.value;
      const res = Answer.check(INDEX, text, r.k);
      Mastery.record(r.k, res.ok);
      r.input.readOnly = true;
      r.row.classList.add(res.ok ? "ok" : "miss");
      r.lab.g.classList.add(res.ok ? "ok" : "miss");
      if (COUNTRIES[r.k]) bmap.setCountry(r.k, { "data-state": res.ok ? "done-ok" : "done-miss" });
      if (res.ok) {
        right++;
        r.res.textContent = res.typo ? `Right. Check the spelling: ${nameOf(r.k)}` : "Right";
      } else {
        B.missed.push(r.k);
        const other = res.exactKey && res.exactKey !== r.k && PLACES[res.exactKey] ? `Not ${nameOf(res.exactKey)}. ` : "";
        r.res.textContent = text.trim() ? `${other}It's ${nameOf(r.k)}.` : `Left blank. It's ${nameOf(r.k)}.`;
      }
    }
    const n = B.rows.length;
    $("#blank-score").textContent = `Blank map: ${right} of ${n} (${pct(right, n)}%)`;
    $("#blank-score").classList.add("score");
    $("#blank-hand").hidden = true;
    $("#blank-retry").hidden = !B.missed.length;
    $("#blank-retry").textContent = `Try the ${B.missed.length} missed ${B.missed.length === 1 ? "one" : "ones"} again`;
    if (B.missed.length && !NC.coarse) $("#blank-retry").focus();
  });
  $("#blank-retry").addEventListener("click", () => { if (B && B.missed.length) buildSheet(B.missed); });
  $("#blank-print").addEventListener("click", () => window.print());

  // ---- the printed copy: a still map cut to the places on the test, an empty answer list, then the answer key ----
  const PAGE_MM = 186; // printable width of an A4 page with 12 mm margins (Letter is a little wider)
  const labelSize = (u) => ({ h: 3.4 * u, pad: 1.6 * u, digit: 1.55 * u, r: 0.3 * u, base: 0.95 * u, font: 2.4 * u, dot: 0.45 * u });
  const smallLabelSize = (u) => labelSize(u * 0.8); // close-ups: a little smaller, still easy to read
  const placeLabels = (list, size) => list.map(({ k, n }) => {
    const a = ptOf[k];
    return { k, n, a, x: a[0], y: a[1], w: size.pad + size.digit * String(n).length, h: size.h };
  });
  function drawLabels(layer, labs, size) {
    const lines = svgEl("g", { class: "bp-leaders" }, layer);
    for (const l of labs) {
      if (Math.hypot(l.x - l.a[0], l.y - l.a[1]) > l.h * 0.55) { // moved off its place: a line back to it
        svgEl("line", { x1: l.a[0], y1: l.a[1], x2: l.x, y2: l.y }, lines);
        svgEl("circle", { cx: l.a[0], cy: l.a[1], r: size.dot }, lines);
      }
      const lab = label(layer, l.n, [l.x, l.y], !!WATERS[l.k], size);
      lab.inner.querySelector("text").style.fontSize = size.font + "px";
    }
  }
  function buildPrint(order) {
    paintPlain(pmap);
    const svg = $("#blank-print-map");
    pmap.unitLayer.innerHTML = "";
    let [[x0, y0], [x1, y1]] = boundsFor(order);
    let w = (x1 - x0) * 1.1 + 30, h = (y1 - y0) * 1.1 + 24;
    const minRatio = PAGE_MM / 120; // keeps the map under 120 mm tall
    if (w / h < minRatio) w = h * minRatio;
    w = Math.min(w, 1000); h = Math.min(h, 520);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const vx = w >= 1000 ? 0 : cx - w / 2, vy = h >= 520 ? 0 : cy - h / 2;
    svg.setAttribute("viewBox", `${vx} ${vy} ${w} ${h}`);
    const base = svg.cloneNode(true); // the bare map, for close-ups
    // label sizes in map units: u units to a printed millimetre
    const u = w / PAGE_MM, size = labelSize(u);
    const items = order.map((k, i) => ({ k, n: i + 1 }));
    const labs = placeLabels(items, size);
    spread(labs, 0.5 * u);
    // where the numbers had to be pushed far from their places, print a close-up underneath instead
    const insets = findInsets(labs, order.length);
    const boxed = new Set(insets.flatMap((b) => b.keys));
    const main = placeLabels(items.filter((it) => !boxed.has(it.k)), size);
    spread(main, 0.5 * u, { x0: vx, y0: vy, x1: vx + w, y1: vy + h });
    insets.forEach((b, i) => {
      const g = svgEl("g", { class: "bp-area" }, pmap.unitLayer);
      svgEl("rect", { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }, g);
      const t = svgEl("text", { x: b.x0 + 0.8 * u, y: b.y0 + 3 * u }, g);
      t.textContent = "ABC"[i];
      t.style.fontSize = 2.8 * u + "px";
    });
    drawLabels(pmap.unitLayer, main, size);
    const row = $("#bp-insets");
    row.innerHTML = "";
    let insetsW = 0;
    if (insets.length) {
      const gap = 4, maxH = 60;
      const ratios = insets.map((b) => (b.x1 - b.x0) / (b.y1 - b.y0));
      const H = Math.min(maxH, (PAGE_MM - gap * (insets.length - 1)) / ratios.reduce((x, y) => x + y, 0));
      insets.forEach((b, i) => {
        const wmm = H * ratios[i];
        insetsW += wmm + (i ? gap : 0);
        const box = document.createElement("div");
        box.className = "bp-inset";
        box.style.width = wmm + "mm";
        box.innerHTML = `<b>${"ABC"[i]}</b>`;
        const s2 = base.cloneNode(true);
        s2.removeAttribute("id");
        s2.querySelector("defs")?.remove();
        s2.setAttribute("viewBox", `${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`);
        s2.style.width = wmm + "mm";
        s2.style.height = H + "mm";
        box.appendChild(s2);
        row.appendChild(box);
        const ui2 = (b.x1 - b.x0) / wmm, size2 = smallLabelSize(ui2);
        const l2 = placeLabels(items.filter((it) => b.keys.includes(it.k)), size2);
        spread(l2, 0.5 * ui2, b);
        drawLabels(s2.querySelector(".units"), l2, size2);
      });
    }
    const ol = $("#bp-lines");
    ol.innerHTML = order.map(() => "<li></li>").join("");
    // the answer lines go beside the close-ups when there's room, otherwise underneath
    const beside = insets.length > 0 && insetsW <= 110;
    $("#bp-below").classList.toggle("beside", beside);
    const cols = order.length <= 12 ? 2 : order.length <= 39 ? 3 : order.length <= 60 ? 4 : 5;
    ol.style.columnCount = beside ? Math.max(1, Math.min(cols, Math.floor((PAGE_MM - insetsW - 5) / 31))) : cols;
    const key = $("#bp-key");
    key.innerHTML = order.map((k) => `<li>${esc(nameOf(k))}</li>`).join("");
    key.dataset.cols = order.length <= 12 ? 2 : 3;
  }
  // groups of numbers that were pushed well away from their places: up to three boxes, biggest first
  function findInsets(labs) {
    if (labs.length < 6) return [];
    const h = labs[0].h;
    const far = labs.filter((l) => Math.hypot(l.x - l.a[0], l.y - l.a[1]) > 1.2 * h);
    if (far.length < 3) return [];
    const group = far.map((_, i) => i);
    const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
    for (let i = 0; i < far.length; i++) for (let j = i + 1; j < far.length; j++) {
      if (Math.hypot(far[i].a[0] - far[j].a[0], far[i].a[1] - far[j].a[1]) < 5 * h) group[root(i)] = root(j);
    }
    const sets = {};
    far.forEach((l, i) => (sets[root(i)] = sets[root(i)] || []).push(l));
    let boxes = Object.values(sets).filter((c) => c.length >= 3).map((c) => {
      const xs = c.map((l) => l.a[0]), ys = c.map((l) => l.a[1]);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    });
    // take in every place inside a box, merge boxes that touch, then pad them and keep their shape reasonable
    for (let pass = 0; pass < 3; pass++) {
      for (const b of boxes) {
        const pad = 0.6 * h;
        for (const l of labs) {
          if (l.a[0] >= b.x0 - pad && l.a[0] <= b.x1 + pad && l.a[1] >= b.y0 - pad && l.a[1] <= b.y1 + pad) {
            b.x0 = Math.min(b.x0, l.a[0]); b.x1 = Math.max(b.x1, l.a[0]); b.y0 = Math.min(b.y0, l.a[1]); b.y1 = Math.max(b.y1, l.a[1]);
          }
        }
      }
      const merged = [];
      for (const b of boxes) {
        const m = merged.find((o) => b.x0 <= o.x1 + h && b.x1 >= o.x0 - h && b.y0 <= o.y1 + h && b.y1 >= o.y0 - h);
        if (m) Object.assign(m, { x0: Math.min(m.x0, b.x0), y0: Math.min(m.y0, b.y0), x1: Math.max(m.x1, b.x1), y1: Math.max(m.y1, b.y1) });
        else merged.push({ ...b });
      }
      boxes = merged;
    }
    boxes = boxes.map((b) => {
      let bw = b.x1 - b.x0, bh = b.y1 - b.y0;
      const px = bw * 0.1 + 1.2 * h, py = bh * 0.1 + 1 * h;
      let r = { x0: b.x0 - px, y0: b.y0 - py, x1: b.x1 + px, y1: b.y1 + py };
      bw = r.x1 - r.x0; bh = r.y1 - r.y0;
      if (bw / bh < 0.75) { const d = (bh * 0.75 - bw) / 2; r.x0 -= d; r.x1 += d; }
      if (bw / bh > 2) { const d = (bw / 2 - bh) / 2; r.y0 -= d; r.y1 += d; }
      r.keys = labs.filter((l) => l.a[0] >= r.x0 && l.a[0] <= r.x1 && l.a[1] >= r.y0 && l.a[1] <= r.y1).map((l) => l.k);
      return r;
    });
    // a place inside two boxes belongs to the first
    const taken = new Set();
    for (const b of boxes) { b.keys = b.keys.filter((k) => !taken.has(k)); b.keys.forEach((k) => taken.add(k)); }
    return boxes.sort((a, b) => b.keys.length - a.keys.length).slice(0, 3);
  }
  // push overlapping labels apart, each pulled gently back towards its own place (and kept inside box, if given)
  function spread(labs, gap, box) {
    const keepIn = () => {
      if (box) for (const l of labs) {
        l.x = Math.min(Math.max(l.x, box.x0 + l.w / 2 + gap), box.x1 - l.w / 2 - gap);
        l.y = Math.min(Math.max(l.y, box.y0 + l.h / 2 + gap), box.y1 - l.h / 2 - gap);
      }
    };
    keepIn();
    for (let it = 0; it < 400; it++) {
      if (it) for (const l of labs) { l.x += (l.a[0] - l.x) * 0.03; l.y += (l.a[1] - l.y) * 0.03; }
      let moved = false;
      for (let i = 0; i < labs.length; i++) {
        for (let j = i + 1; j < labs.length; j++) {
          const a = labs[i], b = labs[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          const ox = (a.w + b.w) / 2 + gap - Math.abs(dx), oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          if (!dx && !dy) dy = j % 2 ? 1 : -1;
          if (ox < oy) { const s = (dx < 0 ? -1 : 1) * ox / 2; a.x -= s; b.x += s; }
          else { const s = (dy < 0 ? -1 : 1) * oy / 2; a.y -= s; b.y += s; }
        }
      }
      keepIn();
      if (!moved) break;
    }
  }

  // the print rules only apply while the test is on screen
  new MutationObserver(() => {
    const open = !$("#scr-blank").hidden;
    document.body.classList.toggle("blank-open", open);
    document.documentElement.classList.toggle("blank-open", open);
    if (open && B && !raf) raf = requestAnimationFrame(tick);
  }).observe($("#scr-blank"), { attributes: true, attributeFilter: ["hidden"] });

  window.Study = { click };
})();
