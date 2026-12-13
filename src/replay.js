// The end-of-game replay: who held which country over the whole game, played back in about 25 seconds.
// Solo campaigns record into S.replay (src/game.js); the shared world's server records each simulation and
// serves it at GET /api/replay (the last finished one) and GET /api/replay?live=1 (the one going on now).
//
// A replay is { start: {country: owner}, owners: {id: {name, color}}, events: [[time, country, owner|null|"x"]] },
// where "x" is land wiped out by a nuke. Solo times are game seconds; the server's are milliseconds after t0.
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const N = () => window.NC;
  const pad = (n) => String(n).padStart(2, "0");
  const mmss = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
  const WHOLE = 25; // real seconds for the whole game at 1x (a very short game plays at its own speed, 4 s at least)
  const WASTE = "#1d1a16"; // nuked land, as on the game map
  const LEGEND_MAX = 12; // rows before the rest are summed up

  let rmap = null; // the replay's own WorldMap, made the first time it opens
  let R = null;    // the replay being shown
  let raf = 0, lastFrame = 0, back = null;

  const el = {
    get scr() { return $("#scr-replay"); }, get title() { return $("#rp-title"); }, get play() { return $("#rp-play"); },
    get scrub() { return $("#rp-scrub"); }, get clock() { return $("#rp-clock"); }, get legend() { return $("#rp-legend"); },
    get note() { return $("#rp-note"); }, get speeds() { return $("#rp-speed"); },
  };

  // ---------- building the timeline ----------
  // Long quiet stretches (a paused class, a lunch break) are squeezed to `gap`, so the replay spends its time on
  // the fighting. The clock still shows the real time.
  function prepare(rep, opts) {
    const keys = new Set(rmap.countryKeys);
    const area = opts.area ? new Set(opts.area.filter((k) => keys.has(k))) : keys;
    const day = opts.clock === "day";
    const rel = (t) => Math.max(0, day ? t / 1000 : t - (rep.t0 || 0));
    const evs = (rep.events || []).filter((e) => area.has(e[1])).map(([t, k, o], i) => ({ r: rel(t), k, o: o || null, i }))
      .sort((a, b) => a.r - b.r || a.i - b.i);
    const end = rep.t1 != null ? Math.max(0, day ? (rep.t1 - rep.t0) / 1000 : rep.t1 - (rep.t0 || 0)) : 0;
    const total = Math.max(end, evs.length ? evs[evs.length - 1].r : 0);
    const gap = Math.max(60, total / 10);
    // knots: play time -> real time, straight lines between them
    const KP = [0], KR = [0];
    let p = 0, r = 0;
    for (const e of evs) {
      p += Math.min(e.r - r, gap); r = e.r;
      e.p = p;
      if (KR[KR.length - 1] !== r) { KP.push(p); KR.push(r); }
    }
    p += Math.min(total - r, gap);
    if (KR[KR.length - 1] !== total) { KP.push(p); KR.push(total); }
    const D = evs.length ? Math.max(p, 1) : 0;
    const start = {};
    for (const k in rep.start || {}) if (area.has(k) && rep.start[k]) start[k] = rep.start[k];
    return { rep, opts, area, evs, D, KP, KR, total, start, day, t0: rep.t0 || 0, len: Math.min(WHOLE, Math.max(4, D)),
      pos: 0, idx: 0, cur: new Map(), counts: new Map(), dirty: new Set(), legendDirty: true, legendAt: 0,
      playing: false, speed: 1, dragging: false, resumeAfterDrag: false };
  }
  function realAt(pos) {
    const { KP, KR } = R;
    if (KP.length < 2) return KR[0] || 0;
    let lo = 0, hi = KP.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (KP[mid] <= pos) lo = mid; else hi = mid; }
    const span = KP[hi] - KP[lo];
    return span > 0 ? KR[lo] + (KR[hi] - KR[lo]) * Math.min(1, Math.max(0, (pos - KP[lo]) / span)) : KR[hi];
  }

  // ---------- state at a point in time ----------
  function count(o, d) { if (o) R.counts.set(o, (R.counts.get(o) || 0) + d); }
  function rewind() {
    R.cur = new Map(); R.counts = new Map(); R.idx = 0;
    for (const k of R.area) R.dirty.add(k);
    for (const k in R.start) { R.cur.set(k, R.start[k]); count(R.start[k], 1); }
    R.legendDirty = true;
  }
  function apply(e) {
    const was = R.cur.get(e.k) || null;
    if (was === e.o) return;
    count(was, -1); count(e.o, 1);
    if (e.o) R.cur.set(e.k, e.o); else R.cur.delete(e.k);
    R.dirty.add(e.k);
    R.legendDirty = true;
  }
  function seek(pos) {
    pos = Math.max(0, Math.min(R.D, pos));
    if (R.idx > 0 && R.evs[R.idx - 1].p > pos) rewind();
    while (R.idx < R.evs.length && R.evs[R.idx].p <= pos) apply(R.evs[R.idx++]);
    R.pos = pos;
  }

  // ---------- drawing ----------
  const who = (o) => (R.rep.owners || {})[o] || { name: "Unknown", color: "#888" };
  function paintMap() {
    for (const k of R.dirty) {
      const o = R.cur.get(k) || null;
      rmap.setCountry(k, {
        "data-rp": o === "x" ? "x" : o ? "own" : "free",
        style: o === "x" ? `fill:${WASTE}` : o ? `fill:${who(o).color || "#888"}` : null,
      });
    }
    R.dirty.clear();
  }
  function paintLegend(force) {
    const now = performance.now();
    if (!R.legendDirty || (!force && now - R.legendAt < 120)) return;
    R.legendDirty = false; R.legendAt = now;
    const ids = Object.keys(R.rep.owners || {}).filter((id) => id !== "x");
    for (const id of R.counts.keys()) if (id !== "x" && !ids.includes(id)) ids.push(id);
    const rows = ids.map((id) => ({ id, n: R.counts.get(id) || 0, ...who(id) }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const shown = rows.slice(0, LEGEND_MAX), rest = rows.slice(LEGEND_MAX);
    const waste = R.counts.get("x") || 0;
    const row = (color, name, n, cls = "") => `<div class="rp-row${n ? "" : " off"}${cls}"><i style="background:${esc(color)}"></i><span class="rp-n">${esc(name)}</span><b>${n}</b></div>`;
    el.legend.innerHTML = `<div class="rp-lh">Countries held</div>`
      + (rows.length ? shown.map((r) => row(r.color || "#888", r.name, r.n)).join("") : `<p class="sub">Nobody held any land.</p>`)
      + (rest.length ? `<div class="rp-row rp-more"><span class="rp-n">${rest.length} more</span><b>${rest.reduce((a, r) => a + r.n, 0)}</b></div>` : "")
      + (waste ? row(WASTE, "Wasteland", waste, " rp-waste") : "");
  }
  function paintBar() {
    const real = realAt(R.pos);
    let text;
    if (R.day) {
      const at = (s) => new Date(R.t0 + s * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
      text = `${at(real)}<small>${at(0)} to ${at(R.total)}</small>`;
    } else {
      text = `${mmss(R.t0 + real)}<small>game time, of ${mmss(R.t0 + R.total)}</small>`;
    }
    el.clock.innerHTML = text;
    if (!R.dragging) el.scrub.value = R.D ? Math.round((1000 * R.pos) / R.D) : 1000;
    el.play.textContent = R.playing ? "Pause" : R.D && R.pos >= R.D ? "Play again" : "Play";
  }
  function paint(force) { paintMap(); paintLegend(force); paintBar(); }

  // ---------- playing ----------
  function frame(now) {
    raf = 0;
    if (!R) return;
    const dt = Math.min(1, (now - lastFrame) / 1000); // slow devices still finish in about the same time
    lastFrame = now;
    if (R.playing && !R.dragging) {
      seek(R.pos + (dt * R.D * R.speed) / R.len);
      if (R.pos >= R.D) R.playing = false;
    }
    paint();
    if (R.playing) loop();
  }
  function loop() { if (!raf) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); } }
  function setPlaying(on) {
    if (!R || !R.D) return;
    if (on && R.pos >= R.D) { rewind(); seek(0); }
    R.playing = on;
    if (on) loop(); else paint(true);
  }
  function setSpeed(s) {
    if (!R) return;
    R.speed = s;
    for (const b of el.speeds.querySelectorAll("button")) b.classList.toggle("on", Number(b.dataset.s) === s);
  }

  // ---------- open and close ----------
  function ensureMap() {
    if (rmap) return;
    rmap = WorldMap($("#replay-map"), { waters: false });
    for (const k of rmap.countryKeys) rmap.setCountry(k, { "data-rp": "free" });
  }
  // rep: the replay; opts: { title, clock: "game" | "day", area: [countries in play] or null, t1 }
  function open(rep, opts = {}) {
    if (!rep) return;
    ensureMap();
    stop();
    rep = { ...rep, t1: opts.t1 ?? rep.t1 };
    R = prepare(rep, opts);
    for (const k of rmap.countryKeys) if (!R.area.has(k)) rmap.setCountry(k, { "data-rp": "out", style: null });
    el.title.textContent = opts.title || "Replay";
    const notes = [];
    if (!R.evs.length) notes.push("Nothing changed hands, so there is nothing to play.");
    if (opts.note) notes.push(opts.note);
    if (rep.cut) notes.push("The recording stopped at 20,000 changes of hands, so the end of the game is missing.");
    el.note.textContent = notes.join(" ");
    el.note.hidden = !notes.length;
    el.play.disabled = !R.D; el.scrub.disabled = !R.D;
    for (const b of el.speeds.querySelectorAll("button")) b.disabled = !R.D;
    setSpeed(1);
    rewind();
    seek(R.D ? 0 : R.D);
    const vis = [...document.querySelectorAll(".screen")].find((s) => !s.hidden && s.id !== "scr-replay");
    back = vis ? vis.id : null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    N().show("scr-replay");
    if (opts.area && R.area.size) rmap.fitBounds(rmap.boundsOf([...R.area]), { pad: 0.08, maxZoom: 5 });
    else rmap.reset();
    paint(true);
    if (R.D) setTimeout(() => R && R.rep === rep && setPlaying(true), 500); // a moment to see where it starts
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (R) R.playing = false;
  }
  function close() {
    if (!R) return;
    stop();
    R = null;
    N().show(back);
    back = null;
  }
  const isOpen = () => !!R && !el.scr.hidden;

  // ---------- the shared world ----------
  async function openServer(live, btn) {
    const label = btn && btn.innerHTML;
    if (btn) { btn.disabled = true; btn.firstChild.textContent = "Loading the replay..."; }
    let d = null;
    try { d = await (await fetch("/api/replay" + (live ? "?live=1" : ""), { cache: "no-store" })).json(); } catch { d = null; }
    if (btn) { btn.disabled = false; btn.innerHTML = label; }
    if (!d || !d.ok) { // say so on the button itself: the game's message line is hidden behind these screens
      const msg = d && d.msg ? d.msg : "Can't reach the world server for the replay.";
      if (btn) { btn.firstChild.textContent = msg; setTimeout(() => { btn.innerHTML = label; }, 3500); }
      else if (N().feedback) N().feedback(msg, "bad");
      return;
    }
    const rp = d.replay;
    const other = d.map && d.map !== window.MAPSET;
    open(rp, {
      clock: "day",
      title: live ? `Simulation ${pad(rp.sim)} so far` : `Replay of simulation ${pad(rp.sim)}`,
      note: other ? "This simulation was played on the other map, so some countries aren't shown." : "",
    });
  }
  // the title screen's link to the last finished simulation (called by world.js after it asks the server)
  function offerLast(sim) {
    const b = $("#btn-replay-last");
    if (!b) return;
    b.hidden = !sim;
    if (sim) $("#replay-last-info").textContent = `Simulation ${pad(sim)}, sped up`;
  }

  // ---------- controls ----------
  document.addEventListener("DOMContentLoaded", wire);
  if (document.readyState !== "loading") wire();
  let wired = false;
  function wire() {
    if (wired || !el.scr) return;
    wired = true;
    el.play.addEventListener("click", () => R && setPlaying(!R.playing));
    el.speeds.addEventListener("click", (e) => { const b = e.target.closest("button[data-s]"); if (b) setSpeed(Number(b.dataset.s)); });
    $("#rp-close").addEventListener("click", close);
    const scrub = el.scrub;
    scrub.addEventListener("pointerdown", () => { if (!R) return; R.dragging = true; });
    const release = () => { if (!R || !R.dragging) return; R.dragging = false; paint(true); if (R.playing) loop(); };
    scrub.addEventListener("pointerup", release);
    scrub.addEventListener("pointercancel", release);
    scrub.addEventListener("change", release);
    scrub.addEventListener("input", () => {
      if (!R || !R.D) return;
      seek((Number(scrub.value) / 1000) * R.D);
      if (R.pos >= R.D && R.playing && !R.dragging) R.playing = false;
      paint(true);
    });
    $("#btn-replay-last")?.addEventListener("click", (e) => openServer(false, e.currentTarget));
  }
  // Space plays and pauses, Esc closes; this runs before the game's own keys
  window.addEventListener("keydown", (e) => {
    if (!isOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    else if (e.key === " " || e.code === "Space") {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) setPlaying(!R.playing);
    }
  }, true);
  // a button focused by a click would also take the Space as a click of its own
  window.addEventListener("keyup", (e) => { if (isOpen() && (e.key === " " || e.code === "Space")) e.preventDefault(); }, true);

  window.Replay = { open, close, openServer, offerLast, isOpen, get state() { return R; } }; // state: for tests
})();
