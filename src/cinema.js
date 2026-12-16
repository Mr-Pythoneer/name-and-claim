// Cutscenes, drawn on a canvas over the page. Nothing is loaded: every plane, cloud and fireball is drawn here.
//   Cinema.strike({ shape, sound }) - a nuke strike: the bomb is loaded into a bomber, it flies out, crosses the target
//     country (shape: { d, bounds } from map.shape(key), drawn from above, never named), drops the bomb, and a wide shot
//     of the mushroom cloud. About 13 s.
//   Cinema.war({ map, keys }) - nuclear war at the end of a shared-world simulation: missiles launch from all over the
//     map and small mushroom clouds rise over every country (keys). About 8 s.
//   Cinema.voidship({ who }) - the secret research's ending: a void ship comes through a rift, takes its passenger off
//     the surface and jumps away as the world breaks apart. About 17 s.
// Both return a promise that settles when the scene ends. A click or any key skips. While one plays the page body
// has the class "cinema" (solo's clock stops for it).
(function () {
  let current = null;
  const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const easeIn = (x) => Math.pow(Math.max(0, Math.min(1, x)), 2);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (c1, c2, t) => c1.map((v, i) => Math.round(lerp(v, c2[i], clamp01(t))));
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function rng(seed) { // mulberry32: the same clouds every time
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const snd = (n) => window.Sound && window.Sound.play(n);
  const AMBER = "#ffb238";

  // a full-window canvas that runs draw(g, t, w, h) every frame for `secs`, then fades out. Skippable.
  function play(cls, secs, draw, { fadeOut = 0.5, from = 0 } = {}) {
    if (current) current.stop();
    return new Promise((resolve) => {
      const cv = document.createElement("canvas");
      cv.className = "cinema " + cls;
      cv.setAttribute("aria-label", "Cutscene. Click or press any key to skip.");
      document.body.appendChild(cv);
      document.body.classList.add("cinema");
      const g = cv.getContext("2d");
      let w = 0, h = 0, raf = 0, ended = false;
      const size = () => {
        const r = Math.min(2, window.devicePixelRatio || 1);
        w = window.innerWidth; h = window.innerHeight;
        cv.width = Math.round(w * r); cv.height = Math.round(h * r);
        g.setTransform(r, 0, 0, r, 0, 0);
      };
      size();
      const t0 = performance.now() - from * 1000; // from: start partway in (for checking a scene)
      const stop = () => {
        if (ended) return;
        ended = true;
        cancelAnimationFrame(raf);
        removeEventListener("resize", size);
        removeEventListener("keydown", key, true);
        cv.remove();
        if (current && current.cv === cv) current = null;
        if (!current) document.body.classList.remove("cinema");
        resolve();
      };
      // any key skips, and doesn't reach the game underneath (no stray letters in the answer box)
      const key = (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); stop(); };
      addEventListener("resize", size);
      addEventListener("keydown", key, true);
      cv.addEventListener("pointerdown", (e) => { e.preventDefault(); stop(); });
      current = { cv, stop };
      const frame = (now) => {
        if (ended) return;
        const t = (now - t0) / 1000;
        g.clearRect(0, 0, w, h);
        g.save();
        try { draw(g, t, w, h); } catch (e) { console.warn("cutscene", e); g.restore(); return stop(); }
        g.restore();
        if (fadeOut && t > secs - fadeOut) { g.fillStyle = `rgba(0,0,0,${clamp01((t - (secs - fadeOut)) / fadeOut)})`; g.fillRect(0, 0, w, h); }
        if (t >= secs) return stop();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    });
  }

  // ---------- pieces ----------
  // the bomber from the side, nose to the right. (x, y) is the tail end of the fuselage's centre line, L its length.
  function bomberSide(g, x, y, L, { bay = 0, gear = false, lights = 0 } = {}) {
    g.save();
    g.translate(x, y); g.scale(L, L);
    const body = "#1b242c", edge = "#4b5e6c";
    // far wing and engines, behind the fuselage
    g.fillStyle = "#121a20";
    g.beginPath(); g.moveTo(0.40, -0.005); g.lineTo(0.62, -0.012); g.lineTo(0.66, 0.0); g.lineTo(0.42, 0.008); g.closePath(); g.fill();
    // tail fin
    g.fillStyle = body;
    g.beginPath(); g.moveTo(0.02, -0.02); g.lineTo(-0.005, -0.165); g.lineTo(0.06, -0.165); g.lineTo(0.17, -0.042); g.closePath(); g.fill();
    // fuselage
    g.beginPath();
    g.moveTo(0.0, -0.012);
    g.lineTo(0.16, -0.046); g.lineTo(0.84, -0.05);
    g.quadraticCurveTo(0.99, -0.048, 1.0, -0.004);
    g.quadraticCurveTo(0.99, 0.045, 0.85, 0.05);
    g.lineTo(0.14, 0.042); g.closePath();
    const grad = g.createLinearGradient(0, -0.05, 0, 0.05);
    grad.addColorStop(0, "#33424d"); grad.addColorStop(0.35, body); grad.addColorStop(1, "#0d1317");
    g.fillStyle = grad; g.fill();
    g.strokeStyle = edge; g.lineWidth = 0.002; g.stroke();
    // panel lines
    g.strokeStyle = "rgba(120,150,170,.18)"; g.lineWidth = 0.0015;
    for (const px of [0.25, 0.38, 0.55, 0.7, 0.8]) { g.beginPath(); g.moveTo(px, -0.048); g.lineTo(px, 0.046); g.stroke(); }
    // cockpit glass
    g.fillStyle = "#0a1a24";
    g.beginPath(); g.moveTo(0.885, -0.044); g.lineTo(0.955, -0.036); g.lineTo(0.965, -0.02); g.lineTo(0.885, -0.024); g.closePath(); g.fill();
    g.fillStyle = "rgba(120,210,240,.35)"; g.fillRect(0.9, -0.04, 0.03, 0.006);
    // tailplane
    g.fillStyle = "#151d23"; g.fillRect(-0.01, -0.03, 0.15, 0.012);
    // near wing (seen edge-on) and its two engines
    g.fillStyle = "#222c34";
    g.beginPath(); g.moveTo(0.42, 0.0); g.lineTo(0.63, -0.006); g.lineTo(0.66, 0.008); g.lineTo(0.43, 0.016); g.closePath(); g.fill();
    for (const ex of [0.47, 0.56]) {
      g.fillStyle = "#283440";
      g.beginPath(); g.ellipse(ex, 0.03, 0.045, 0.014, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0b0f12"; g.beginPath(); g.ellipse(ex + 0.044, 0.03, 0.004, 0.011, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#1b242c"; g.fillRect(ex - 0.006, 0.008, 0.012, 0.012);
    }
    // bomb bay: doors swing open under the belly
    if (bay > 0) {
      g.fillStyle = "#05080a"; g.fillRect(0.6, 0.044, 0.14, 0.006);
      g.strokeStyle = "#2c3944"; g.lineWidth = 0.006;
      g.beginPath(); g.moveTo(0.6, 0.048); g.lineTo(0.6 + 0.03 * Math.cos(bay * 1.3), 0.048 + 0.05 * Math.sin(bay * 1.3)); g.stroke();
      g.beginPath(); g.moveTo(0.74, 0.048); g.lineTo(0.74 - 0.03 * Math.cos(bay * 1.3), 0.048 + 0.05 * Math.sin(bay * 1.3)); g.stroke();
    }
    if (gear) {
      g.strokeStyle = "#11171b"; g.lineWidth = 0.006;
      for (const [gx, gl] of [[0.52, 0.1], [0.86, 0.09]]) {
        g.beginPath(); g.moveTo(gx, 0.04); g.lineTo(gx, 0.04 + gl); g.stroke();
        g.fillStyle = "#0a0d10"; g.beginPath(); g.arc(gx, 0.04 + gl, 0.022, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#2a3238"; g.beginPath(); g.arc(gx, 0.04 + gl, 0.008, 0, Math.PI * 2); g.fill();
      }
    }
    // a blinking red light on the tail and a white one on the belly
    if (lights) {
      g.fillStyle = `rgba(255,60,40,${lights})`; g.beginPath(); g.arc(0.012, -0.16, 0.005, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgba(255,240,220,${lights * 0.8})`; g.beginPath(); g.arc(0.3, 0.045, 0.004, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // the bomber from above, nose along angle a (radians). L: length
  function bomberTop(g, x, y, L, a, shade = "#1f2a33") {
    g.save();
    g.translate(x, y); g.rotate(a); g.scale(L, L);
    g.fillStyle = shade;
    // wings, swept back
    g.beginPath();
    g.moveTo(0.12, -0.03); g.lineTo(-0.12, -0.62); g.lineTo(-0.2, -0.62); g.lineTo(-0.08, -0.03);
    g.lineTo(-0.08, 0.03); g.lineTo(-0.2, 0.62); g.lineTo(-0.12, 0.62); g.lineTo(0.12, 0.03); g.closePath(); g.fill();
    // tailplane
    g.beginPath(); g.moveTo(-0.38, -0.02); g.lineTo(-0.47, -0.2); g.lineTo(-0.51, -0.2); g.lineTo(-0.47, 0); g.lineTo(-0.51, 0.2); g.lineTo(-0.47, 0.2); g.lineTo(-0.38, 0.02); g.closePath(); g.fill();
    // fuselage
    g.beginPath(); g.ellipse(0, 0, 0.52, 0.055, 0, 0, Math.PI * 2); g.fill();
    // engines
    g.fillStyle = "#151d23";
    for (const s of [-1, 1]) for (const d of [0.2, 0.4]) {
      const ex = 0.12 - d * 0.42 + 0.02, ey = s * d;
      g.beginPath(); g.ellipse(ex + 0.05, ey, 0.07, 0.022, 0, 0, Math.PI * 2); g.fill();
    }
    // a highlight along the spine
    g.strokeStyle = "rgba(150,180,200,.25)"; g.lineWidth = 0.008;
    g.beginPath(); g.moveTo(-0.45, 0); g.lineTo(0.48, 0); g.stroke();
    g.restore();
  }
  // the bomb: nose toward angle a. len: length
  function bomb(g, x, y, len, a) {
    g.save();
    g.translate(x, y); g.rotate(a); g.scale(len, len);
    // tail fins (a box tail)
    g.fillStyle = "#2b3126";
    g.fillRect(-0.5, -0.28, 0.2, 0.56);
    g.fillStyle = "#0e110c"; g.fillRect(-0.47, -0.22, 0.14, 0.44);
    // body
    const grad = g.createLinearGradient(0, -0.25, 0, 0.25);
    grad.addColorStop(0, "#6a7259"); grad.addColorStop(0.45, "#454c39"); grad.addColorStop(1, "#1f2319");
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(0.06, 0, 0.44, 0.24, 0, 0, Math.PI * 2); g.fill();
    // a yellow band and a seam
    g.fillStyle = "#c9a227"; g.fillRect(0.02, -0.235, 0.05, 0.47);
    g.strokeStyle = "rgba(0,0,0,.4)"; g.lineWidth = 0.012; g.beginPath(); g.moveTo(-0.2, -0.2); g.lineTo(-0.2, 0.2); g.stroke();
    g.restore();
  }
  // a soft round puff (radial gradient), the building block of every cloud here
  function puff(g, x, y, r, col, a, hot = 0) {
    if (r <= 0.3 || a <= 0) return;
    const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r);
    const lit = mix(col, [255, 240, 210], hot);
    gr.addColorStop(0, rgba(mix(lit, [255, 255, 255], 0.15), a));
    gr.addColorStop(0.6, rgba(lit, a * 0.9));
    gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // a mushroom cloud standing on (x, ground), u seconds after the blast, S its scale (1: a cap about 200 px across at
  // the end). seed keeps its shape steady from frame to frame.
  function mushroom(g, x, ground, u, S, seed = 7) {
    const R = rng(seed);
    const rise = ease(u / 3.4), grow = ease(u / 3.0);
    const heat = clamp01(1 - u / 2.6);                    // white-hot at first, cooling to smoke
    const capY = ground - S * (40 + 330 * rise);
    const capR = S * (30 + 120 * grow);
    const stemW = S * (14 + 26 * grow);
    const smoke = [92, 74, 66], smokeDark = [58, 48, 46], fire = [255, 150, 60];
    const body = mix(fire, smoke, 1 - heat), dark = mix([200, 90, 40], smokeDark, 1 - heat * 0.8);
    // dust skirt along the ground
    const skirt = S * (40 + 260 * ease(u / 3.5));
    for (let i = 0; i < 14; i++) {
      const f = (i / 13) * 2 - 1, px = x + f * skirt * (0.9 + R() * 0.2);
      puff(g, px, ground - S * (6 + R() * 14) * (1 - Math.abs(f) * 0.5), S * (18 + R() * 22) * (0.6 + grow * 0.6), mix([120, 90, 70], [80, 68, 60], 1 - heat), 0.55);
    }
    // the stem: a column of puffs from the ground to the cap, glowing at the bottom early on
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const f = i / (steps - 1), py = lerp(ground - S * 8, capY + capR * 0.3, f);
      const wob = Math.sin(f * 9 + seed) * S * 4;
      puff(g, x + wob + (R() - 0.5) * S * 6, py, stemW * (1.05 - f * 0.35) * (0.8 + R() * 0.4), mix(body, dark, f * 0.3), 0.85, heat * (1 - f) * 0.8);
    }
    // the cap: a rolling ring of puffs, the back half first, then the top, then the front
    const N = 34, ring = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + R() * 0.2, rr = 0.55 + R() * 0.5;
      ring.push({ a, px: x + Math.cos(a) * capR * rr, py: capY + Math.sin(a) * capR * 0.32 * rr - R() * capR * 0.25, r: capR * (0.32 + R() * 0.2), k: R() });
    }
    const drawRing = (front) => {
      for (const p of ring) if ((Math.sin(p.a) > 0) === front) puff(g, p.px, p.py, p.r, mix(body, dark, front ? 0.15 + p.k * 0.2 : 0.45), 0.9, heat * (front ? 0.55 : 0.25));
    };
    drawRing(false);
    for (let i = 0; i < 9; i++) puff(g, x + (R() - 0.5) * capR * 1.1, capY - capR * (0.25 + R() * 0.35), capR * (0.35 + R() * 0.2), mix(body, smoke, 0.2), 0.9, heat * 0.7);
    drawRing(true);
    // fire under the cap, early on
    if (heat > 0) {
      const gl = g.createRadialGradient(x, capY + capR * 0.15, 0, x, capY + capR * 0.15, capR * 1.2);
      gl.addColorStop(0, `rgba(255,220,150,${0.75 * heat})`); gl.addColorStop(1, "rgba(255,120,40,0)");
      g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gl;
      g.beginPath(); g.arc(x, capY + capR * 0.15, capR * 1.2, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }

  // the film look: letterbox bars, scan lines, a corner label and a running timecode
  function chrome(g, w, h, t, label) {
    g.fillStyle = "rgba(0,0,0,.18)";
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.55)");
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    const bar = Math.max(0, (h - w * 9 / 21) / 2); // 21:9 bars
    g.fillStyle = "#000"; g.fillRect(0, 0, w, bar); g.fillRect(0, h - bar, w, bar);
    const fs = Math.max(11, Math.min(15, w / 90));
    g.font = `${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    g.fillStyle = AMBER; g.textBaseline = "top";
    g.fillText(label, 18, bar + 14);
    const s = Math.floor(t), cs = Math.floor((t - s) * 100);
    const tc = `T+00:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
    g.textAlign = "right"; g.fillText(tc, w - 18, bar + 14);
    g.fillStyle = "rgba(255,178,56,.55)"; g.textBaseline = "bottom";
    g.fillText("Click or press any key to skip", w - 18, h - bar - 12);
    g.textAlign = "left";
  }
  // cut in from black
  const cutIn = (g, w, h, since) => { if (since < 0.18) { g.fillStyle = `rgba(0,0,0,${1 - since / 0.18})`; g.fillRect(0, 0, w, h); } };

  // ---------- the strike ----------
  function strike({ shape, from = 0 } = {}) {
    const T1 = 2.8, T2 = 5.0, T3 = 7.7, T4 = 8.9, END = 13.2;
    const R = rng(11);
    const clouds = Array.from({ length: 26 }, () => ({ x: R(), y: R(), s: 0.5 + R(), far: R() < 0.5 }));
    const dots = Array.from({ length: 220 }, () => [R(), R(), R()]);
    const path = shape && shape.d && window.Path2D ? new Path2D(shape.d) : null;
    const heard = {};
    const once = (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } };
    return play("strike", END, (g, t, w, h) => {
      const S = Math.min(w / 1600, h / 900), cx = w / 2, cy = h / 2;
      // ---- 1. loading the bomb ----
      if (t < T1) {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#05080c"); sky.addColorStop(0.7, "#0d1820"); sky.addColorStop(1, "#070a0c");
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        const ground = cy + 210 * S;
        g.fillStyle = "#0a0e11"; g.fillRect(0, ground, w, h - ground);
        g.strokeStyle = "rgba(255,210,120,.12)"; g.lineWidth = 2 * S;
        for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(cx + (i * 160 - 800) * S, ground + 60 * S); g.lineTo(cx + (i * 160 - 720) * S, ground + 60 * S); g.stroke(); }
        // a floodlight from the upper left
        const fl = g.createRadialGradient(cx - 520 * S, cy - 420 * S, 10, cx - 200 * S, cy + 100 * S, 900 * S);
        fl.addColorStop(0, "rgba(255,230,170,.32)"); fl.addColorStop(1, "rgba(255,230,170,0)");
        g.fillStyle = fl; g.fillRect(0, 0, w, h);
        // the bomber, nose off to the right, bay open
        const L = 1500 * S, px = cx - 700 * S, py = ground - 0.162 * L;
        bomberSide(g, px, py, L, { bay: clamp01(t / 0.6), gear: true, lights: 0.5 + 0.5 * Math.sin(t * 6) });
        // the bomb on its cart rolls in, then the hoist lifts it into the bay
        const roll = ease(t / 1.5), lift = ease((t - 1.6) / 0.9);
        const bayX = px + 0.67 * L, bayY = py + 0.05 * L;
        const bx = lerp(-260 * S, bayX, roll), cartY = ground - 34 * S, by = lerp(cartY - 30 * S, bayY + 34 * S, lift);
        g.fillStyle = "#151a1d"; g.fillRect(bx - 90 * S, cartY, 180 * S, 16 * S);
        g.fillStyle = "#080b0d"; for (const wx of [-60, 60]) { g.beginPath(); g.arc(bx + wx * S, cartY + 22 * S, 11 * S, 0, Math.PI * 2); g.fill(); }
        if (lift > 0) { g.strokeStyle = "rgba(170,180,185,.6)"; g.lineWidth = 2 * S; for (const ox of [-40, 40]) { g.beginPath(); g.moveTo(bayX + ox * S, bayY); g.lineTo(bx + ox * S, by - 20 * S); g.stroke(); } }
        bomb(g, bx, by, 170 * S, 0);
        if (t > 0.05) once("load", "tick");
        if (t > 1.6) once("hoist", "beep");
        chrome(g, w, h, t, "FEED 01 // ORDNANCE LOADING");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. en route ----
      if (t < T2) {
        const u = t - T1;
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#0b1526"); sky.addColorStop(0.55, "#2b2a3e"); sky.addColorStop(0.85, "#8a4a2c"); sky.addColorStop(1, "#c7713a");
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        const sun = g.createRadialGradient(cx + 420 * S, h * 0.92, 0, cx + 420 * S, h * 0.92, 260 * S);
        sun.addColorStop(0, "rgba(255,210,150,.9)"); sun.addColorStop(1, "rgba(255,150,80,0)");
        g.fillStyle = sun; g.fillRect(0, 0, w, h);
        const cloudLayer = (far) => {
          for (const c of clouds) if (c.far === far) {
            const speed = far ? 90 : 420, span = w + 600 * S;
            const x = ((c.x * span - u * speed * S) % span + span) % span - 300 * S, y = h * (far ? 0.55 + c.y * 0.25 : 0.7 + c.y * 0.35);
            const r = (far ? 50 : 110) * S * c.s;
            for (let i = -2; i <= 2; i++) puff(g, x + i * r * 0.7, y + Math.abs(i) * r * 0.12, r * (1 - Math.abs(i) * 0.15), far ? [150, 110, 120] : [210, 160, 150], far ? 0.35 : 0.55);
          }
        };
        cloudLayer(true);
        const L = 760 * S, bob = Math.sin(u * 2.2) * 8 * S;
        const px = cx - L / 2, py = cy - 40 * S + bob;
        // contrails from the four engines
        for (const [ex, ey] of [[0.47, 0.03], [0.56, 0.03], [0.5, 0.0], [0.6, -0.004]]) {
          const tr = g.createLinearGradient(px + ex * L, 0, 0, 0);
          tr.addColorStop(0, "rgba(240,235,235,.55)"); tr.addColorStop(1, "rgba(240,235,235,0)");
          g.strokeStyle = tr; g.lineWidth = 5 * S;
          g.beginPath(); g.moveTo(px + ex * L - 20 * S, py + ey * L); g.lineTo(0, py + ey * L + 6 * S); g.stroke();
        }
        bomberSide(g, px, py, L, { lights: Math.sin(u * 7) > 0 ? 1 : 0.2 });
        cloudLayer(false);
        if (u > 0.05) once("engine", "engine");
        chrome(g, w, h, t, "FEED 02 // EN ROUTE");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 3. over the target, from above ----
      if (t < T3) {
        const u = t - T2;
        g.fillStyle = "#050c0d"; g.fillRect(0, 0, w, h);
        for (const [dx, dy, dz] of dots) { g.fillStyle = `rgba(80,140,130,${0.08 + dz * 0.12})`; g.fillRect(dx * w, dy * h, 2, 2); }
        // a slow push in on the target
        const zoom = 1 + 0.12 * ease(u / 2.7);
        g.save();
        g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
        g.strokeStyle = "rgba(92,211,234,.08)"; g.lineWidth = 1;
        for (let x = (cx % (80 * S)); x < w; x += 80 * S) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
        for (let y = (cy % (80 * S)); y < h; y += 80 * S) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
        // the country, fitted to the middle of the screen
        let tx = cx, ty = cy;
        if (path && shape.bounds) {
          const [[x0, y0], [x1, y1]] = shape.bounds;
          const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
          const k = Math.min((w * 0.5) / bw, (h * 0.5) / bh, 400);
          g.save();
          g.translate(cx - ((x0 + x1) / 2) * k, cy - ((y0 + y1) / 2) * k); g.scale(k, k);
          g.fillStyle = "rgba(92,211,234,.10)"; g.fill(path);
          g.strokeStyle = "#5cd3ea"; g.lineWidth = 2 / k; g.shadowColor = "#5cd3ea"; g.shadowBlur = 12; g.stroke(path);
          g.restore();
        } else {
          g.strokeStyle = "#5cd3ea"; g.lineWidth = 2; g.strokeRect(cx - 160 * S, cy - 110 * S, 320 * S, 220 * S);
        }
        // the reticle closing in on the aim point
        const lock = ease(u / 1.4), rr = lerp(220, 46, lock) * S;
        g.strokeStyle = lock >= 1 && Math.floor(u * 6) % 2 ? "#ff5a3c" : AMBER; g.lineWidth = 2;
        g.beginPath(); g.arc(tx, ty, rr, 0, Math.PI * 2); g.stroke();
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + u * 0.6;
          g.beginPath(); g.moveTo(tx + Math.cos(a) * (rr + 8 * S), ty + Math.sin(a) * (rr + 8 * S)); g.lineTo(tx + Math.cos(a) * (rr + 30 * S), ty + Math.sin(a) * (rr + 30 * S)); g.stroke();
        }
        g.fillStyle = AMBER; g.font = `${Math.round(13 * Math.max(1, S * 1.2))}px ui-monospace, Menlo, monospace`; g.textBaseline = "middle";
        if (lock >= 1) g.fillText(Math.floor(u * 3) % 2 ? "TARGET LOCKED" : "", tx + rr + 40 * S, ty);
        // the bomber crosses; the bomb drops over the aim point and falls away
        const drop = 1.5, across = (u - 0.4) / 2.2, L = 300 * S; // halfway across at the drop
        const bxp = lerp(-400 * S, w + 400 * S, across), byp = ty + lerp(160, -160, across) * S;
        const ang = Math.atan2(-320, w / S + 800);
        // its shadow on the ground, then the plane
        bomberTop(g, bxp + 26 * S, byp + 34 * S, L * 0.96, ang, "rgba(0,0,0,.28)");
        if (u > drop) {
          const f = clamp01((u - drop) / 0.9), dropX = lerp(-400 * S, w + 400 * S, (drop - 0.4) / 2.2), dropY = ty + lerp(160, -160, (drop - 0.4) / 2.2) * S;
          bomb(g, lerp(dropX, tx, f), lerp(dropY, ty, f), lerp(40, 6, f) * S, ang);
        }
        bomberTop(g, bxp, byp, L, ang);
        g.restore();
        if (u > 0.1) once("lock", "beep");
        if (u > drop) once("drop", "whistle");
        chrome(g, w, h, t, u > drop ? "FEED 03 // RELEASE" : "FEED 03 // TARGET");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 4. the fall ----
      if (t < T4) {
        const u = t - T3, f = u / (T4 - T3);
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#1a2433"); sky.addColorStop(1, "#5a4a44");
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        // clouds rush up past the bomb
        for (const c of clouds) {
          const y = ((c.y * (h + 400 * S) - u * 1400 * S) % (h + 400 * S) + (h + 400 * S)) % (h + 400 * S) - 200 * S;
          // stretched by the speed of the fall
          g.save(); g.translate(c.x * w, y); g.scale(1, 2.6);
          for (let i = -1; i <= 1; i++) puff(g, i * 55 * S * c.s, Math.abs(i) * 8 * S, (70 - Math.abs(i) * 18) * S * c.s, [205, 195, 190], 0.22);
          g.restore();
        }
        // the ground comes up to meet it
        const gy = lerp(h + 200 * S, cy + 180 * S, easeIn(f));
        g.fillStyle = "#1c1814"; g.fillRect(0, gy, w, h - gy);
        g.strokeStyle = "rgba(255,200,140,.15)"; g.lineWidth = 1;
        for (let i = 0; i < 30; i++) { g.beginPath(); g.moveTo((i / 30) * w, gy); g.lineTo(cx + ((i / 30) * w - cx) * 3, h); g.stroke(); }
        const wob = Math.sin(u * 30) * 0.05;
        bomb(g, cx + Math.sin(u * 9) * 6 * S, cy - 60 * S, 260 * S, Math.PI / 2 + wob);
        chrome(g, w, h, t, "FEED 04 // FALLING");
        cutIn(g, w, h, u);
        // white out
        if (f > 0.8) { g.fillStyle = `rgba(255,255,255,${(f - 0.8) / 0.2})`; g.fillRect(0, 0, w, h); }
        return;
      }
      // ---- 5. the wide shot ----
      const u = t - T4;
      const shake = Math.max(0, 1 - u / 1.4) * 14 * S;
      g.save();
      g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      // sized to the picture between the bars, so the whole cloud stays in frame on any window
      const band = Math.min(h, w * 9 / 21), ground = cy + band * 0.34, MS = Math.min(1.25 * S, (band * 0.7) / 470);
      const sky = g.createLinearGradient(0, 0, 0, ground);
      sky.addColorStop(0, "#0d0a0b"); sky.addColorStop(0.7, "#2a1a16"); sky.addColorStop(1, rgba(mix([90, 50, 30], [200, 110, 50], clamp01(1 - u / 3)), 1));
      g.fillStyle = sky; g.fillRect(-50, -50, w + 100, h + 100);
      // the glow on the sky
      const glow = g.createRadialGradient(cx, ground, 0, cx, ground, 900 * S);
      glow.addColorStop(0, `rgba(255,170,90,${0.55 * clamp01(1 - u / 4)})`); glow.addColorStop(1, "rgba(255,120,60,0)");
      g.fillStyle = glow; g.fillRect(0, 0, w, h);
      mushroom(g, cx, ground, u, MS, 7);
      // hills and the ground in front
      g.fillStyle = "#070505";
      g.beginPath(); g.moveTo(-60, ground + 4 * S);
      for (let i = 0; i <= 20; i++) g.lineTo((i / 20) * (w + 120) - 60, ground - (Math.sin(i * 1.7) * 0.5 + 0.5) * 26 * S - (i % 3) * 6 * S);
      g.lineTo(w + 60, h + 60); g.lineTo(-60, h + 60); g.closePath(); g.fill();
      // the shock wave racing out along the ground, and the condensation ring
      const sw = 1400 * S * ease(u / 2.2);
      g.strokeStyle = `rgba(255,240,220,${0.6 * clamp01(1 - u / 2.2)})`; g.lineWidth = 3 * S;
      g.beginPath(); g.ellipse(cx, ground + 6 * S, sw, sw * 0.06, 0, 0, Math.PI * 2); g.stroke();
      if (u > 0.5 && u < 2.4) {
        const cr = (60 + 240 * ease((u - 0.5) / 1.9)) * S, ca = 0.5 * Math.sin(Math.PI * clamp01((u - 0.5) / 1.9));
        g.strokeStyle = `rgba(245,240,235,${ca})`; g.lineWidth = 10 * S;
        g.beginPath(); g.ellipse(cx, ground - 150 * MS, cr * MS / S, cr * MS / S * 0.18, 0, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
      once("boom", "boom");
      if (u > 3.0) {
        g.fillStyle = AMBER; g.textAlign = "center"; g.textBaseline = "middle";
        g.font = `${Math.round(Math.max(14, 20 * S))}px ui-monospace, Menlo, monospace`;
        g.globalAlpha = clamp01((u - 3) / 0.4);
        g.fillText("TARGET DESTROYED", cx, h - Math.max(0, (h - w * 9 / 21) / 2) - 60 * S);
        g.globalAlpha = 1; g.textAlign = "left";
      }
      chrome(g, w, h, t, "FEED 05 // DETONATION");
      // the flash fades
      if (u < 0.8) { g.fillStyle = `rgba(255,255,255,${1 - u / 0.8})`; g.fillRect(0, 0, w, h); }
    }, { from });
  }

  // ---------- nuclear war ----------
  // small mushroom clouds are drawn once into a strip of frames and stamped onto the map
  let sprites = null;
  function cloudSprites() {
    if (sprites) return sprites;
    const N = 24, size = 96, out = [];
    for (let i = 0; i < N; i++) {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      mushroom(c.getContext("2d"), size / 2, size - 4, (i / (N - 1)) * 3.4, 0.16, 3);
      out.push(c);
    }
    return (sprites = { frames: out, size });
  }
  function war({ map, keys, from = 0 } = {}) {
    if (!map || !keys || !keys.length) return Promise.resolve();
    const R = rng(5);
    const XY = (k) => (window.COUNTRY_XY || {})[k];
    const live = keys.filter((k) => XY(k));
    const order = live.slice().sort(() => R() - 0.5);
    const sites = order.slice(0, Math.max(6, Math.round(live.length / 12)));
    const spr = cloudSprites();
    const missiles = order.map((k, i) => ({
      to: k, from: sites[Math.floor(R() * sites.length)],
      at: 0.5 + (i / order.length) * 3.6 + R() * 0.4, fly: 1.0 + R() * 0.9, bend: 0.35 + R() * 0.25,
    }));
    const last = Math.max(...missiles.map((m) => m.at + m.fly));
    const END = last + 3.0;
    let sounded = 0, boomed = false;
    return play("war", END, (g, t, w, h) => {
      const pt = (k) => map.toClient(XY(k));
      const o = map.toClient([0, 0]), e = map.toClient([1000, 0]);
      const unit = Math.max(0.4, (e[0] - o[0]) / 1000); // screen pixels per map unit
      // the world goes dark red
      g.fillStyle = `rgba(30,0,0,${0.45 * clamp01(t / 0.8)})`; g.fillRect(0, 0, w, h);
      // trails, then heads
      for (const m of missiles) {
        const f = (t - m.at) / m.fly;
        if (f < 0) continue;
        const a = pt(m.from), b = pt(m.to);
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - d * m.bend];
        const at = (s) => [lerp(lerp(a[0], c[0], s), lerp(c[0], b[0], s), s), lerp(lerp(a[1], c[1], s), lerp(c[1], b[1], s), s)];
        if (f < 1) {
          const tail = Math.max(0, f - 0.35);
          g.strokeStyle = "rgba(255,214,160,.75)"; g.lineWidth = 1.4;
          g.beginPath();
          for (let i = 0; i <= 10; i++) { const p = at(lerp(tail, f, i / 10)); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
          g.stroke();
          const hd = at(f);
          g.fillStyle = "#fff"; g.beginPath(); g.arc(hd[0], hd[1], 2.2, 0, Math.PI * 2); g.fill();
          if (f < 0.12) { g.fillStyle = `rgba(255,240,200,${1 - f / 0.12})`; g.beginPath(); g.arc(a[0], a[1], 7, 0, Math.PI * 2); g.fill(); }
        }
      }
      // impacts: a flash, then a cloud rising
      for (const m of missiles) {
        const u = t - m.at - m.fly;
        if (u < 0) continue;
        const [x, y] = pt(m.to);
        if (u < 0.35) {
          const r = (4 + 26 * (u / 0.35)) * Math.min(2, unit);
          const fl = g.createRadialGradient(x, y, 0, x, y, r);
          fl.addColorStop(0, `rgba(255,255,240,${1 - u / 0.35})`); fl.addColorStop(1, "rgba(255,140,60,0)");
          g.fillStyle = fl; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
        const fr = spr.frames[Math.min(spr.frames.length - 1, Math.floor((u / 3.4) * (spr.frames.length - 1)))];
        const s = Math.max(22, Math.min(80, 34 * unit));
        g.drawImage(fr, x - s / 2, y - s + s * 0.06, s, s);
      }
      if (t > 0.5 && sounded < 6 && t > 0.5 + sounded * 0.7) { sounded++; snd("missile"); }
      if (!boomed && t > Math.min(...missiles.slice(0, 5).map((m) => m.at + m.fly))) { boomed = true; snd("boom"); }
      // a label
      const fs = Math.max(12, Math.min(16, w / 80));
      g.font = `${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`; g.textBaseline = "top"; g.fillStyle = AMBER; g.textAlign = "center";
      g.fillText("NUCLEAR EXCHANGE // ALL TARGETS", w / 2, 70);
      g.fillStyle = "rgba(255,178,56,.55)";
      g.fillText("Click or press any key to skip", w / 2, 70 + fs * 1.6); g.textAlign = "left";
      // the last flash before the screen goes white
      if (t > END - 0.9) { g.fillStyle = `rgba(255,255,255,${clamp01((t - (END - 0.9)) / 0.6)})`; g.fillRect(0, 0, w, h); }
    }, { fadeOut: 0, from });
  }

  // ---------- the void ship ----------
  // the void ship from the side, nose to the right; (x, y) is the stern on the centre line, L its length.
  // eng: engine glow 0-1, lit: its windows 0-1
  function voidShip(g, x, y, L, { eng = 0.5, lit = 1 } = {}) {
    const R = rng(3);
    g.save(); g.translate(x, y); g.scale(L, L);
    if (eng > 0) { // engine wash behind the stern
      for (const ey of [-0.032, 0, 0.032]) {
        const gl = g.createRadialGradient(-0.01, ey, 0, -0.01, ey, 0.1 * (0.6 + eng));
        gl.addColorStop(0, `rgba(235,245,255,${0.9 * eng})`); gl.addColorStop(0.3, `rgba(120,190,255,${0.4 * eng})`); gl.addColorStop(1, "rgba(60,120,255,0)");
        g.fillStyle = gl; g.fillRect(-0.2, ey - 0.15, 0.2, 0.3);
      }
    }
    const body = g.createLinearGradient(0, -0.22, 0, 0.09);
    body.addColorStop(0, "#41464f"); body.addColorStop(0.45, "#1b1e23"); body.addColorStop(1, "#07080a");
    g.fillStyle = body; g.strokeStyle = "rgba(150,160,175,.35)"; g.lineWidth = 0.0018;
    // stepped decks rising to a command tower near the stern, with a spire
    g.beginPath();
    g.moveTo(0.06, -0.07); g.lineTo(0.08, -0.105); g.lineTo(0.13, -0.105); g.lineTo(0.14, -0.15); g.lineTo(0.165, -0.15);
    g.lineTo(0.17, -0.215); g.lineTo(0.18, -0.215); g.lineTo(0.185, -0.15); g.lineTo(0.21, -0.15); g.lineTo(0.22, -0.11);
    g.lineTo(0.3, -0.105); g.lineTo(0.33, -0.08); g.closePath(); g.fill(); g.stroke();
    // fins along the spine
    for (let i = 0; i < 9; i++) { const px = 0.36 + i * 0.05, hh = 0.016 + 0.01 * ((i * 7) % 3); g.beginPath(); g.moveTo(px, -0.071); g.lineTo(px + 0.012, -0.071 - hh); g.lineTo(px + 0.03, -0.071); g.closePath(); g.fill(); }
    // the hull: a long slab ending in a blade prow
    g.beginPath();
    g.moveTo(0, -0.058); g.lineTo(0.05, -0.075); g.lineTo(0.8, -0.072); g.lineTo(0.93, -0.035); g.lineTo(1.0, -0.004);
    g.lineTo(0.95, 0.012); g.lineTo(0.88, 0.05); g.lineTo(0.78, 0.07); g.lineTo(0.12, 0.072); g.lineTo(0, 0.055); g.closePath();
    g.fill(); g.stroke();
    // keel, with the hangar under it
    g.beginPath(); g.moveTo(0.3, 0.07); g.lineTo(0.33, 0.092); g.lineTo(0.7, 0.092); g.lineTo(0.74, 0.07); g.closePath(); g.fillStyle = "#0e1013"; g.fill(); g.stroke();
    // armour plates
    g.strokeStyle = "rgba(160,170,185,.13)"; g.lineWidth = 0.0014;
    for (let px = 0.07; px < 0.82; px += 0.045) { g.beginPath(); g.moveTo(px, -0.072); g.lineTo(px, 0.071); g.stroke(); }
    g.beginPath(); g.moveTo(0.02, 0); g.lineTo(0.94, 0); g.stroke();
    // engine bells
    g.fillStyle = "#26292e";
    for (const ey of [-0.032, 0, 0.032]) g.fillRect(-0.02, ey - 0.012, 0.03, 0.024);
    if (eng > 0) { g.fillStyle = `rgba(200,230,255,${eng})`; for (const ey of [-0.032, 0, 0.032]) g.fillRect(-0.022, ey - 0.009, 0.004, 0.018); }
    if (lit > 0) { // rows of lit windows, and a red light on the spire
      for (const wy of [-0.047, -0.022, 0.024, 0.049]) for (let px = 0.08; px < 0.86; px += 0.011) {
        const on = R(), b = R();
        if (on < 0.45) continue;
        g.fillStyle = `rgba(255,${190 + Math.floor(b * 50)},120,${lit * (0.45 + 0.5 * b)})`; g.fillRect(px, wy, 0.004, 0.003);
      }
      g.fillStyle = `rgba(255,70,50,${lit})`; g.beginPath(); g.arc(0.175, -0.218, 0.004, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // a planet seen from space, lit from the upper left. P from planetBits; crack 0-1: how far the glowing cracks have
  // spread; heat 0-1: how red it glows
  function planetBits(seed) {
    const R = rng(seed);
    const disc = (m) => { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * m; return [Math.cos(a) * d, Math.sin(a) * d]; };
    const land = []; // continents: clusters of small overlapping blobs
    for (let c = 0; c < 6; c++) {
      const [x0, y0] = disc(0.8), n = 5 + Math.floor(R() * 6);
      for (let i = 0; i < n; i++) land.push({ x: x0 + (R() - 0.5) * 0.32, y: y0 + (R() - 0.5) * 0.26, rx: 0.04 + R() * 0.1, ry: 0.03 + R() * 0.07, rot: R() * 3 });
    }
    const cloud = Array.from({ length: 10 }, () => ({ x: R() * 2 - 1, y: R() * 1.6 - 0.8, rx: 0.15 + R() * 0.3, ry: 0.02 + R() * 0.04 }));
    const lights = Array.from({ length: 170 }, () => [...disc(0.95), R()]);
    const cracks = Array.from({ length: 24 }, () => {
      let [x, y] = disc(0.75), dir = R() * Math.PI * 2;
      const pts = [[x, y]];
      for (let i = 0; i < 10; i++) { dir += (R() - 0.5) * 1.2; x += Math.cos(dir) * 0.07; y += Math.sin(dir) * 0.07; pts.push([x, y]); }
      return { pts, at: R() * 0.6 };
    });
    return { land, cloud, lights, cracks };
  }
  function planet(g, x, y, r, P, { crack = 0, heat = 0 } = {}) {
    g.save(); g.translate(x, y);
    const at = g.createRadialGradient(0, 0, r * 0.95, 0, 0, r * 1.14);
    at.addColorStop(0, `rgba(110,170,255,${0.35 * (1 - heat)})`); at.addColorStop(1, "rgba(110,170,255,0)");
    g.fillStyle = at; g.beginPath(); g.arc(0, 0, r * 1.14, 0, Math.PI * 2); g.fill();
    if (heat > 0) {
      const hg = g.createRadialGradient(0, 0, r * 0.95, 0, 0, r * 1.3);
      hg.addColorStop(0, `rgba(255,90,30,${0.55 * heat})`); hg.addColorStop(1, "rgba(255,60,20,0)");
      g.fillStyle = hg; g.beginPath(); g.arc(0, 0, r * 1.3, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.clip();
    const sea = g.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
    sea.addColorStop(0, "#2a5a86"); sea.addColorStop(0.6, "#12304e"); sea.addColorStop(1, "#06111d");
    g.fillStyle = sea; g.fillRect(-r, -r, 2 * r, 2 * r);
    g.fillStyle = "#33482f";
    for (const l of P.land) { g.beginPath(); g.ellipse(l.x * r, l.y * r, l.rx * r, l.ry * r, l.rot, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(140,120,80,.4)";
    for (const l of P.land.filter((_, i) => i % 3 === 0)) { g.beginPath(); g.ellipse((l.x + l.rx * 0.2) * r, l.y * r, l.rx * r * 0.5, l.ry * r * 0.5, l.rot, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(235,240,250,.22)";
    for (const c of P.cloud) { g.beginPath(); g.ellipse(c.x * r, c.y * r, c.rx * r, c.ry * r, -0.2, 0, Math.PI * 2); g.fill(); }
    const night = g.createLinearGradient(-r * 0.7, -r * 0.7, r * 0.8, r * 0.8);
    night.addColorStop(0, "rgba(0,0,0,0)"); night.addColorStop(0.4, "rgba(0,0,0,.25)"); night.addColorStop(0.62, "rgba(0,2,6,.82)"); night.addColorStop(1, "rgba(0,2,6,.96)");
    g.fillStyle = night; g.fillRect(-r, -r, 2 * r, 2 * r);
    const ls = Math.max(1, r * 0.007);
    for (const [lx, ly, b] of P.lights) { if (lx + ly < 0.2) continue; g.fillStyle = `rgba(255,200,110,${0.25 + 0.5 * b})`; g.fillRect(lx * r, ly * r, ls, ls); }
    if (heat > 0) { g.fillStyle = `rgba(150,30,10,${0.45 * heat})`; g.fillRect(-r, -r, 2 * r, 2 * r); }
    if (crack > 0) {
      g.lineCap = "round"; g.lineJoin = "round";
      for (const c of P.cracks) {
        const f = clamp01(((crack - c.at) / (1 - c.at)) * 1.6);
        if (f <= 0) continue;
        const pts = c.pts.slice(0, Math.max(2, Math.ceil(c.pts.length * f)));
        for (const [lw, col] of [[0.03, "rgba(255,80,20,.25)"], [0.012, "rgba(255,150,50,.8)"], [0.004, "rgba(255,240,200,.95)"]]) {
          g.strokeStyle = col; g.lineWidth = r * lw; g.beginPath();
          pts.forEach(([px, py], i) => (i ? g.lineTo(px * r, py * r) : g.moveTo(px * r, py * r)));
          g.stroke();
        }
      }
    }
    g.restore();
  }
  // a tear in space: (x, y) its centre, H its full height, open 0-1
  function riftAt(g, x, y, H, open, t) {
    if (open <= 0.01) return;
    const R = rng(5), n = 18, wv = H * 0.09 * open;
    const gl = g.createRadialGradient(x, y, 0, x, y, H * 0.75);
    gl.addColorStop(0, `rgba(200,235,255,${0.35 * open})`); gl.addColorStop(1, "rgba(80,140,255,0)");
    g.fillStyle = gl; g.fillRect(x - H, y - H, 2 * H, 2 * H);
    const edge = (side) => Array.from({ length: n + 1 }, (_, i) => {
      const v = i / n, jit = (R() - 0.5) * 0.6 + Math.sin(t * 7 + i * 1.7) * 0.15;
      return [x + side * wv * Math.sin(v * Math.PI) * (1 + jit), y + (v - 0.5) * H * open];
    });
    const pts = [...edge(-1), ...edge(1).reverse()];
    g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
    g.fillStyle = "#020306"; g.fill();
    g.strokeStyle = `rgba(120,190,255,${0.4 * open})`; g.lineWidth = Math.max(4, H * 0.03); g.stroke();
    g.strokeStyle = `rgba(225,245,255,${0.95 * open})`; g.lineWidth = Math.max(1.5, H * 0.008); g.stroke();
  }
  function starField(g, w, h, list, drift = 0) {
    for (const [sx, sy, b] of list) {
      const px = (((sx * w - drift * (0.3 + b)) % w) + w) % w, s = b > 0.86 ? 2 : 1;
      g.fillStyle = `rgba(220,230,255,${0.2 + 0.6 * b})`; g.fillRect(px, sy * h, s, s);
    }
  }
  // corner brackets round a box, for the "unidentified" tag
  function brackets(g, x0, y0, x1, y1, a, S) {
    const c = 22 * S;
    g.strokeStyle = `rgba(255,178,56,${a})`; g.lineWidth = Math.max(1, 1.6 * S);
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      g.beginPath(); g.moveTo(x + dx * c, y); g.lineTo(x, y); g.lineTo(x, y + dy * c); g.stroke();
    }
  }
  function bigText(g, w, y, S, lines, a) {
    g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach(([txt, size, col], i) => {
      g.font = `${Math.round(size * S)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      g.fillStyle = col.replace("A", a); g.fillText(txt, w / 2, y + i * 64 * S);
    });
    g.textAlign = "left";
  }

  // Cinema.voidship({ who }): the secret research's ending. A rift opens in orbit and a void ship comes through, lifts
  // a passenger off the surface while the ground cracks, jumps back into the rift, and the world breaks apart.
  // who: the passenger's name, or "" for you. About 17 s.
  function voidship({ who = "", from = 0 } = {}) {
    const T1 = 4.6, T2 = 8.6, T3 = 11.0, EXPL = 12.2, END = 17.5;
    const R = rng(23);
    const starList = Array.from({ length: 260 }, () => [R(), R(), R()]);
    const P = planetBits(9);
    const lightsLow = Array.from({ length: 140 }, () => [R(), R(), R()]);
    const groundCracks = Array.from({ length: 9 }, () => {
      let x = R(), y = 0.2 + R() * 0.7, dir = (R() - 0.5) * 0.8;
      const pts = [[x, y]];
      for (let i = 0; i < 12; i++) { dir += (R() - 0.5) * 0.9; x += Math.cos(dir) * 0.035; y += Math.sin(dir) * 0.05; pts.push([x, y]); }
      return { pts, at: R() * 0.5 };
    });
    const chunks = Array.from({ length: 48 }, () => {
      const a = R() * Math.PI * 2, d = 0.15 + R() * 0.85;
      return { a, d, s: 0.05 + R() * 0.12, v: 0.4 + R() * 1.3, spin: (R() - 0.5) * 3, rot: R() * 6, shape: Array.from({ length: 7 }, () => 0.6 + R() * 0.5) };
    });
    const dust = Array.from({ length: 320 }, () => ({ a: R() * Math.PI * 2, v: 0.8 + R() * 3.2, b: R() }));
    const heard = {};
    const once = (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } };
    const away = who ? `${String(who).toUpperCase()} GOT AWAY` : "YOU GOT AWAY";
    return play("void", END, (g, t, w, h) => {
      // sized to the strip between the 21:9 bars (1600 x 686 design units), so nothing important hides behind them
      const S = Math.min(w / 1600, Math.min(h, (w * 9) / 21) / 686), cx = w / 2, cy = h / 2;
      g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
      // ---- 1. a rift opens in orbit and the ship comes through ----
      if (t < T1) {
        starField(g, w, h, starList, t * 6);
        planet(g, cx + 260 * S, cy + 110 * S, 300 * S, P);
        const rx = cx - 400 * S, ry = cy - 90 * S;
        if (t > 0.6) once("rift", "rift");
        riftAt(g, rx, ry, 380 * S, ease((t - 0.6) / 1.3) * (1 - 0.35 * ease((t - 3.6) / 1)), t);
        if (t > 2.0) {
          const p = ease((t - 2.0) / 2.3), L = lerp(70, 600, p) * S;
          const sx = lerp(rx - 0.4 * 70 * S, cx - 520 * S, p), sy = lerp(ry, cy - 150 * S, p);
          voidShip(g, sx, sy, L, { eng: 1 - 0.6 * p, lit: p });
          if (t > 3.3) {
            const a = clamp01((t - 3.3) / 0.3) * (0.6 + 0.4 * Math.sin(t * 18) * Math.sin(t * 18));
            brackets(g, sx - 10 * S, sy - L * 0.24, sx + L + 10 * S, sy + L * 0.12, a, S);
            g.font = `${Math.round(15 * S + 4)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            g.fillStyle = `rgba(255,178,56,${a})`; g.textBaseline = "top"; g.fillText("UNIDENTIFIED VESSEL", sx, sy + L * 0.12 + 8 * S);
          }
        }
        chrome(g, w, h, t, "FEED 01 // HIGH ORBIT");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. over the surface: a shuttle rides a beam up into the hangar, and the ground starts to crack ----
      if (t < T2) {
        const u = t - T1;
        starField(g, w, h, starList, 40 + u * 3);
        const PR = 1650 * S, pcx = cx, pcy = cy + 1800 * S;
        const horizon = (x) => pcy - Math.sqrt(Math.max(0, PR * PR - (x - pcx) * (x - pcx)));
        const air = g.createRadialGradient(pcx, pcy, PR * 0.98, pcx, pcy, PR * 1.06);
        air.addColorStop(0, "rgba(120,180,255,.55)"); air.addColorStop(1, "rgba(120,180,255,0)");
        g.fillStyle = air; g.beginPath(); g.arc(pcx, pcy, PR * 1.06, 0, Math.PI * 2); g.fill();
        const gr = g.createLinearGradient(0, cy + 200 * S, 0, h);
        gr.addColorStop(0, "#14263a"); gr.addColorStop(1, "#04080d");
        g.fillStyle = gr; g.beginPath(); g.arc(pcx, pcy, PR, 0, Math.PI * 2); g.fill();
        for (const [lx, ly, b] of lightsLow) {
          const px = lx * w, top = horizon(px), py = top + 6 * S + ly * ly * (h - top);
          g.fillStyle = `rgba(255,200,110,${0.2 + 0.5 * b})`; g.fillRect(px, py, 1 + b * 1.5 * S, 1 + b * 1.5 * S);
        }
        const crack = clamp01((u - 2.3) / 1.7);
        if (crack > 0) {
          g.lineCap = "round"; g.lineJoin = "round";
          for (const c of groundCracks) {
            const f = clamp01((crack - c.at) / (1 - c.at) * 1.5);
            if (f <= 0) continue;
            const pts = c.pts.slice(0, Math.max(2, Math.ceil(c.pts.length * f))).map(([px, py]) => { const X = px * w, top = horizon(X); return [X, top + 10 * S + py * (h - top)]; });
            for (const [lw, col] of [[12, "rgba(255,80,20,.22)"], [4, "rgba(255,150,50,.8)"], [1.4, "rgba(255,240,200,.95)"]]) {
              g.strokeStyle = col; g.lineWidth = lw * S; g.beginPath();
              pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke();
            }
          }
          g.fillStyle = `rgba(255,70,20,${0.12 * crack})`; g.fillRect(0, horizon(cx), w, h);
        }
        const L = 760 * S, sx = cx - 430 * S + u * 6 * S, sy = cy - 150 * S + Math.sin(u * 1.3) * 5 * S;
        const bx0 = sx + 0.36 * L, bx1 = sx + 0.68 * L, by = sy + 0.092 * L, ground = horizon(cx) + 70 * S;
        const beam = clamp01((u - 0.5) / 0.5) * (1 - clamp01((u - 3.6) / 0.3));
        if (beam > 0) {
          const bg = g.createLinearGradient(0, by, 0, ground);
          bg.addColorStop(0, `rgba(210,235,255,${0.55 * beam})`); bg.addColorStop(1, `rgba(140,200,255,${0.12 * beam})`);
          g.fillStyle = bg;
          g.beginPath(); g.moveTo(bx0, by); g.lineTo(bx1, by); g.lineTo(bx1 + 110 * S, ground); g.lineTo(bx0 - 110 * S, ground); g.closePath(); g.fill();
          for (let i = 0; i < 6; i++) { // rings running up the beam
            const v = 1 - (((u * 0.7 + i / 6) % 1) + 1) % 1, yy = lerp(by, ground, v), half = lerp((bx1 - bx0) / 2, (bx1 - bx0) / 2 + 110 * S, v);
            g.strokeStyle = `rgba(220,240,255,${0.35 * beam})`; g.lineWidth = 1.5 * S;
            g.beginPath(); g.ellipse((bx0 + bx1) / 2, yy, half, 6 * S, 0, 0, Math.PI * 2); g.stroke();
          }
          const q = ease((u - 1.2) / 2.2);
          if (u > 1.2 && q < 1) { // the shuttle carrying the passenger
            const shx = (bx0 + bx1) / 2, shy = lerp(ground - 10 * S, by + 8 * S, q);
            g.fillStyle = "#cfd6de"; g.beginPath(); g.ellipse(shx, shy, 16 * S, 6 * S, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = "#3a4048"; g.fillRect(shx - 8 * S, shy - 9 * S, 16 * S, 4 * S);
            g.fillStyle = "rgba(255,210,140,.9)"; g.fillRect(shx - 2 * S, shy - 1 * S, 4 * S, 2 * S);
          }
        }
        voidShip(g, sx, sy, L, { eng: 0.25, lit: 1 });
        if (u > 3.4) {
          const a = clamp01((u - 3.4) / 0.25);
          g.font = `${Math.round(15 * S + 4)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          g.fillStyle = `rgba(255,178,56,${a})`; g.textBaseline = "top"; g.fillText(who ? `PASSENGER ABOARD: ${String(who).toUpperCase()}` : "PASSENGER ABOARD", sx + 0.36 * L, by + 18 * S);
        }
        chrome(g, w, h, t, "FEED 02 // EXTRACTION");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 3. the ship jumps back into the rift while the planet splits ----
      if (t < T3) {
        const u = t - T2, p = easeIn(u / 1.5);
        starField(g, w, h, starList, 80 + u * 10);
        planet(g, cx - 280 * S, cy + 90 * S, 320 * S, P, { crack: 0.15 + 0.45 * (u / (T3 - T2)), heat: 0.25 * (u / (T3 - T2)) });
        const rx = cx + 440 * S, ry = cy - 120 * S, open = ease(u / 0.5) * (1 - clamp01((u - 1.9) / 0.35));
        riftAt(g, rx, ry, 340 * S, open, t);
        if (u < 1.6) {
          const L = lerp(460, 30, p) * S, sx = lerp(cx - 260 * S, rx - L * 0.5, p), sy = lerp(cy - 140 * S, ry, p);
          if (u > 0.9) { // stretched into a streak as it jumps
            g.strokeStyle = `rgba(220,240,255,${0.7 * clamp01((u - 0.9) / 0.3)})`; g.lineWidth = Math.max(1.5, 5 * S * (1 - p));
            g.beginPath(); g.moveTo(sx - L * 2.5 * p, sy); g.lineTo(rx, ry); g.stroke();
            once("warp", "warp");
          }
          voidShip(g, sx, sy, L, { eng: 0.4 + 0.6 * clamp01(u / 0.8), lit: 1 });
        }
        if (u > 1.9 && u < 2.4) { const f = 1 - (u - 1.9) / 0.5; const fl = g.createRadialGradient(rx, ry, 0, rx, ry, 300 * S); fl.addColorStop(0, `rgba(235,248,255,${f})`); fl.addColorStop(1, "rgba(200,230,255,0)"); g.fillStyle = fl; g.fillRect(0, 0, w, h); }
        chrome(g, w, h, t, "FEED 03 // DEPARTURE");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 4. the wide shot: the world breaks apart ----
      const u = t - T3, te = t - EXPL, r = 230 * S;
      starField(g, w, h, starList, 120);
      if (te < 0) {
        const k = clamp01(u / (EXPL - T3)), shake = 3 * S * k;
        planet(g, cx + (Math.random() - 0.5) * shake, cy + (Math.random() - 0.5) * shake, r, P, { crack: 0.6 + 0.4 * k, heat: 0.3 + 0.7 * k });
      } else {
        once("boom", "boom");
        const core = g.createRadialGradient(cx, cy, 0, cx, cy, r * (0.9 + te * 0.9));
        const ca = Math.max(0, 1 - te / 4.5);
        core.addColorStop(0, `rgba(255,250,230,${ca})`); core.addColorStop(0.3, `rgba(255,170,60,${0.8 * ca})`); core.addColorStop(1, "rgba(200,40,10,0)");
        g.fillStyle = core; g.beginPath(); g.arc(cx, cy, r * (0.9 + te * 0.9), 0, Math.PI * 2); g.fill();
        for (const ring of [0, 0.35]) { // shock rings, flat and tilted
          const rr = r * (1 + Math.max(0, te - ring) * 2.8), ra = Math.max(0, 0.8 - (te - ring) / 3.5);
          if (te < ring || ra <= 0) continue;
          g.strokeStyle = `rgba(200,230,255,${ra})`; g.lineWidth = Math.max(1, 5 * S * ra);
          g.beginPath(); g.ellipse(cx, cy, rr, rr * 0.2, -0.28, 0, Math.PI * 2); g.stroke();
        }
        for (const d of dust) {
          const dd = r * (0.5 + d.v * te * 0.9), a = Math.max(0, 1 - te / 5) * (0.3 + 0.7 * d.b);
          g.fillStyle = `rgba(255,${150 + Math.floor(d.b * 90)},90,${a})`; g.fillRect(cx + Math.cos(d.a) * dd, cy + Math.sin(d.a) * dd * 0.85, 2 * S, 2 * S);
        }
        const hot = Math.max(0, 1 - te / 3);
        for (const c of chunks) {
          const dist = r * (c.d + c.v * te * 0.75), x = cx + Math.cos(c.a) * dist, y = cy + Math.sin(c.a) * dist * 0.85, s = c.s * r;
          g.save(); g.translate(x, y); g.rotate(c.rot + c.spin * te);
          g.beginPath();
          c.shape.forEach((m, i) => { const an = (i / c.shape.length) * Math.PI * 2; const px = Math.cos(an) * s * m, py = Math.sin(an) * s * m; i ? g.lineTo(px, py) : g.moveTo(px, py); });
          g.closePath();
          g.fillStyle = "#1d1a18"; g.fill();
          g.strokeStyle = `rgba(255,${120 + Math.floor(80 * hot)},40,${0.25 + 0.7 * hot})`; g.lineWidth = Math.max(1, 2.5 * S); g.stroke();
          g.restore();
        }
        if (te < 0.9) { g.fillStyle = `rgba(255,252,240,${1 - te / 0.9})`; g.fillRect(0, 0, w, h); }
        if (te > 2.0) {
          const a = clamp01((te - 2.0) / 0.6);
          bigText(g, w, cy + 215 * S, S, [["WORLD DESTROYED", 52, "rgba(255,178,56,A)"], [away, 24, "rgba(220,235,255,A)"]], a);
        }
      }
      chrome(g, w, h, t, "FEED 04 // WIDE");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.8, from });
  }

  // the pieces, for the scenes in the other cinema-*.js files
  const kit = { play, chrome, cutIn, ease, easeIn, clamp01, lerp, mix, rgba, rng, snd, AMBER, bomberSide, bomberTop, bomb, puff, mushroom,
    cloudSprites, voidShip, planetBits, planet, riftAt, starField, brackets, bigText };
  window.Cinema = { kit, strike, war, voidship, get playing() { return !!current; }, skip() { if (current) current.stop(); } };
})();
