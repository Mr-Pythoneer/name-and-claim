// The two looks: menus are an old CRT monitor, the map is a simulation you step into.
// Boot text, screen power on/off, the "entering the simulation" transition and the
// coordinate readout. Purely visual: game.js and world.js work without this file.
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const BOOTED = "nameclaim.booted";

  // ---------- power-on text ----------
  async function serverLine() {
    if (!/^https?:$/.test(location.protocol)) return "NONE";
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 900);
    try {
      const d = await (await fetch("/api/hello", { cache: "no-store", signal: ctl.signal })).json();
      return d.ok ? `FOUND, ${d.online} ONLINE` : "NONE";
    } catch { return "NONE"; } finally { clearTimeout(t); }
  }
  const dots = (label, value) => label + " " + ".".repeat(Math.max(3, 30 - label.length)) + " " + value;

  async function boot(show, { known, total }) {
    let skip = false;
    const seen = (() => { try { return sessionStorage.getItem(BOOTED); } catch { return null; } })();
    show("scr-boot");
    if (seen || calm) { await wait(calm ? 0 : 250); return; }
    try { sessionStorage.setItem(BOOTED, "1"); } catch { /* fine */ }
    const out = $("#boot-text");
    const stop = () => { skip = true; };
    addEventListener("keydown", stop, { once: true });
    addEventListener("pointerdown", stop, { once: true });
    const server = serverLine();
    const lines = [
      ["NAME & CLAIM  /  WORLD SIMULATOR", 0],
      ["", 120],
      [dots("MEMORY CHECK", "640K OK"), 260],
      [dots("MAP SHAPES", "LOADED"), 200],
      [dots("COUNTRIES ON FILE", "76"), 160],
      [dots("BODIES OF WATER", "15"), 160],
      [dots("PLACES YOU KNOW", `${known} / ${total}`), 200],
      [null, 260], // server line, filled when the check returns
      ["", 120],
      ["READY.", 200],
    ];
    let text = "";
    for (const [line, delay] of lines) {
      if (!skip) await wait(delay);
      const l = line === null ? dots("SHARED WORLD SERVER", await server) : line;
      if (skip) { text += l + "\n"; continue; }
      for (let i = 0; i <= l.length && !skip; i += 3) { out.textContent = text + l.slice(0, i) + "_"; await wait(12); }
      text += l + "\n";
      out.textContent = text + "_";
    }
    out.textContent = text + "_";
    if (!skip) await wait(700);
    removeEventListener("keydown", stop);
    removeEventListener("pointerdown", stop);
  }

  // ---------- screen changes ----------
  function replay(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth; // restart the animation
    el.classList.add(cls);
    el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
  }
  function screenChange(from, to) {
    if (calm) { if (!to) updateMode(); return; }
    if (to && !from) replay($("#" + to), "crt-on"); // monitor switches on
    else if (to && from) replay($("#" + to), "crt-flip"); // menu to menu
    else if (!to && from) { // monitor switches off, the simulation comes up behind it
      const off = $("#fx-off");
      off.hidden = false;
      replay(off, "go");
      off.addEventListener("animationend", () => (off.hidden = true), { once: true });
      updateMode();
      replay(document.body, "sim-enter");
    }
  }

  // ---------- readout ----------
  let simNo = 1;
  const setSim = (n) => { if (n !== simNo) { simNo = n; updateMode(); } };
  const MODES = { campaign: "SOLO CAMPAIGN", world: "SHARED WORLD  LIVE", practice: "PRACTICE TEST" };
  function updateMode() {
    const m = window.NC && window.NC.mode;
    $("#sim-mode").textContent = "SIM " + String(m === "world" ? simNo : 1).padStart(2, "0") + "  " + (MODES[m] || "STANDBY");
    document.body.dataset.sim = m || "";
  }
  let raf = 0, last = null;
  function fmt(ll) {
    if (!ll) return "--.-° --.-°";
    const [lon, lat] = ll;
    return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? "E" : "W"}`;
  }
  function readout() {
    raf = 0;
    const map = window.NC && window.NC.map;
    if (!map) return;
    if (last) $("#sim-coord").textContent = fmt(map.lonLat(last[0], last[1]));
    $("#sim-zoom").textContent = "x" + map.zoom.toFixed(1);
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(readout); };
  const svg = $("#map");
  svg.addEventListener("pointermove", (e) => { last = [e.clientX, e.clientY]; queue(); });
  svg.addEventListener("pointerleave", () => { last = null; $("#sim-coord").textContent = fmt(null); });
  svg.addEventListener("wheel", queue, { passive: true });
  setInterval(() => { if (!document.body.classList.contains("screen-open")) queue(); }, 500); // zoom also changes from buttons and jumps

  window.SimFX = { boot, screenChange, updateMode, setSim };
})();
