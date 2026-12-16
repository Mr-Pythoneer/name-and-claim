// Natural disaster and asteroid cutscenes, drawn with the pieces in src/cinema.js (Cinema.kit). Nothing is loaded.
//   Cinema.disaster({ type, shape }) - a disaster hits one of your countries. The player has to name it next, so the
//     country is never named. About 4.5 s. type:
//       "hurricane" | "typhoon" | "cyclone" - a weather satellite looks down on the country (shape: { d, bounds } from
//         map.shape(key), dark land in the sea) while a spiral storm turns over it.
//       "volcano" - an observatory camera: a mountain erupts, a lava fountain, an ash column spreading across the sky.
//       "tsunami" - a coast camera: the sea pulls back, a wave rolls in and breaks over the harbour.
//       anything else: no scene (resolves at once).
//   Cinema.asteroid({ intercepted, map, keys }) - an asteroid on its way in. Tracked in deep space, then either shot
//     down by interceptors (intercepted: true) or through the atmosphere and onto the real map, with a flash and shock
//     rings at each of keys (country keys, never named). About 11 s.
// Both return a promise that settles when the scene ends; a click or any key skips. New sounds: wind, rumble, wave.
(function () {
  if (!window.Cinema || !window.Cinema.kit) return;
  const K = window.Cinema.kit;
  const { play, chrome, cutIn, ease, easeIn, clamp01, lerp, mix, rgba, rng, snd, AMBER, puff, planetBits, planet, starField, brackets, bigText } = K;
  const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
  const TAU = Math.PI * 2;
  // design units: 1600 x 686, the strip between the 21:9 bars
  const unitOf = (w, h) => Math.min(w / 1600, Math.min(h, (w * 9) / 21) / 686);
  const barOf = (w, h) => Math.max(0, (h - (w * 9) / 21) / 2);
  const onceSet = () => { const heard = {}; return (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } }; };
  function text(g, s, x, y, size, col, align = "left", base = "top") {
    g.font = `${Math.round(size)}px ${MONO}`; g.fillStyle = col; g.textAlign = align; g.textBaseline = base;
    g.fillText(s, x, y); g.textAlign = "left";
  }
  const hudSize = (S) => 13 * S + 5;
  // the disaster's name, big, near the bottom of the picture
  function headline(g, w, h, S, label, sub, a) {
    if (a <= 0) return;
    const y = h - barOf(w, h) - (sub ? 118 : 84) * S;
    g.save(); g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = 12;
    bigText(g, w, y, S, sub ? [[label, 50, "rgba(255,178,56,A)"], [sub, 20, "rgba(235,225,205,A)"]] : [[label, 50, "rgba(255,178,56,A)"]], a);
    g.restore();
  }
  const shakeBy = (g, amt) => { if (amt > 0.2) g.translate((Math.random() - 0.5) * amt, (Math.random() - 0.5) * amt); };

  // ---------- sounds ----------
  if (window.Sound && Sound.define) {
    // a howling storm: a low roar under two whistling bands of wind that swoop up and down
    Sound.define("wind", (t, k) => {
      const { ac, out } = k, dur = 4.2;
      const bus = ac.createGain();
      bus.gain.setValueAtTime(0.0001, t); bus.gain.exponentialRampToValueAtTime(1, t + 0.9);
      bus.gain.setValueAtTime(1, t + dur - 1.1); bus.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      bus.connect(out);
      const n = ac.createBufferSource(); n.buffer = k.noise(); n.loop = true;
      const lp = ac.createBiquadFilter(), lg = ac.createGain();
      lp.type = "lowpass"; lp.frequency.value = 420; lg.gain.value = 0.32;
      n.connect(lp); lp.connect(lg); lg.connect(bus);
      for (const [f0, q, pk, path] of [[380, 8, 0.9, [1, 1.6, 0.9, 1.8, 1.2, 1.5, 0.8]], [720, 11, 0.55, [1, 0.8, 1.4, 1.0, 1.7, 1.1, 1.3]]]) {
        const bp = ac.createBiquadFilter(), bg = ac.createGain();
        bp.type = "bandpass"; bp.Q.value = q; bp.frequency.setValueAtTime(f0 * path[0], t);
        path.forEach((m, i) => { if (i) bp.frequency.linearRampToValueAtTime(f0 * m, t + (i * dur) / (path.length - 1)); });
        bg.gain.value = pk; n.connect(bp); bp.connect(bg); bg.connect(bus);
      }
      n.start(t); n.stop(t + dur + 0.05);
      return dur;
    });
    // an eruption: a crack, then a deep rumble that swells and rolls on
    Sound.define("rumble", (t, k) => {
      const { ac, out } = k, dur = 3.8;
      const crack = ac.createBufferSource(), hp = ac.createBiquadFilter(), cg = ac.createGain();
      crack.buffer = k.noise(); hp.type = "highpass"; hp.frequency.value = 700;
      cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.5, t + 0.01); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      crack.connect(hp); hp.connect(cg); cg.connect(out); crack.start(t); crack.stop(t + 0.4);
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      n.buffer = k.noise(); n.loop = true; lp.type = "lowpass"; lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(90, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.12); g.gain.setValueAtTime(0.9, t + 1.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(g); g.connect(out); n.start(t); n.stop(t + dur + 0.05);
      const f = k.voice("sine", t, dur, 0.4); f.setValueAtTime(46, t); f.linearRampToValueAtTime(34, t + dur);
      return dur;
    });
    // a big wave: a surge that builds for two seconds, then the crash and the wash
    Sound.define("wave", (t, k) => {
      const { ac, out } = k, hit = t + 2.2, dur = 4.4;
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      n.buffer = k.noise(); n.loop = true; lp.type = "lowpass";
      lp.frequency.setValueAtTime(140, t); lp.frequency.exponentialRampToValueAtTime(900, hit);
      lp.frequency.setValueAtTime(5000, hit); lp.frequency.exponentialRampToValueAtTime(500, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, hit - 0.05);
      g.gain.linearRampToValueAtTime(0.95, hit + 0.04); g.gain.exponentialRampToValueAtTime(0.3, hit + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(g); g.connect(out); n.start(t); n.stop(t + dur + 0.05);
      const f = k.voice("sine", hit, 1.2, 0.45); f.setValueAtTime(70, hit); f.exponentialRampToValueAtTime(28, hit + 1.2);
      return dur;
    });
  }

  // ---------- storm, from a weather satellite ----------
  // the storm is drawn once into a sprite (a spiral of cloud puffs round a clear eye), then turned every frame
  let stormCv = null;
  function stormSprite() {
    if (stormCv) return stormCv;
    const N = 512, c = N / 2, cv = document.createElement("canvas");
    cv.width = cv.height = N;
    const g = cv.getContext("2d"), R = rng(31);
    const hz = g.createRadialGradient(c, c, 0, c, c, c);
    hz.addColorStop(0, "rgba(225,230,238,.6)"); hz.addColorStop(0.35, "rgba(210,218,228,.22)"); hz.addColorStop(1, "rgba(200,210,222,0)");
    g.fillStyle = hz; g.beginPath(); g.arc(c, c, c, 0, TAU); g.fill();
    const arms = 5;
    for (let a = 0; a < arms; a++) {
      const a0 = (a / arms) * TAU + R() * 0.4, len = 0.75 + R() * 0.25;
      for (let i = 0; i < 80; i++) {
        const f = i / 79, r = 28 + f * (c - 46) * len;
        const ang = a0 + Math.log(r / 28) * 2.3 + (R() - 0.5) * 0.18; // outward the bands curl clockwise; it turns the other way
        puff(g, c + Math.cos(ang) * r, c + Math.sin(ang) * r, (5 + 28 * f) * (0.6 + R() * 0.7), [236, 240, 246], (0.62 - 0.44 * f) * (0.5 + R() * 0.5));
      }
    }
    for (let i = 0; i < 70; i++) { // the dense ring of cloud round the eye
      const ang = R() * TAU, r = 22 + Math.pow(R(), 1.5) * 80;
      puff(g, c + Math.cos(ang) * r, c + Math.sin(ang) * r, 12 + R() * 22, [244, 246, 250], 0.5);
    }
    g.globalCompositeOperation = "destination-out"; // clear the eye
    const eye = g.createRadialGradient(c, c, 0, c, c, 30);
    eye.addColorStop(0, "rgba(0,0,0,1)"); eye.addColorStop(0.5, "rgba(0,0,0,.92)"); eye.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = eye; g.beginPath(); g.arc(c, c, 30, 0, TAU); g.fill();
    g.globalCompositeOperation = "source-over";
    const wall = g.createRadialGradient(c, c, 12, c, c, 36);
    wall.addColorStop(0, "rgba(255,255,255,0)"); wall.addColorStop(0.5, "rgba(255,255,255,.55)"); wall.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = wall; g.beginPath(); g.arc(c, c, 36, 0, TAU); g.fill();
    return (stormCv = cv);
  }

  function storm(kind, shape, from) {
    const END = 4.5, R = rng(17);
    const speck = Array.from({ length: 240 }, () => [R(), R(), R()]);
    const flashes = Array.from({ length: 7 }, () => ({ at: 0.6 + R() * 3.6, a: R() * TAU, d: 0.15 + R() * 0.5 }));
    let path = null;
    try { path = shape && shape.d && window.Path2D ? new Path2D(shape.d) : null; } catch { path = null; }
    const bounds = path && shape.bounds && shape.bounds.length === 2 ? shape.bounds : null;
    const label = kind.toUpperCase();
    const facts = { hurricane: ["CATEGORY 4", "WIND 230 KM/H", "PRESSURE 938 HPA"], typhoon: ["SUPER TYPHOON", "WIND 250 KM/H", "PRESSURE 921 HPA"], cyclone: ["SEVERE", "WIND 210 KM/H", "PRESSURE 945 HPA"] }[kind];
    const once = onceSet();
    return play("disaster", END, (g, t, w, h) => {
      const S = unitOf(w, h), cx = w / 2, cy = h / 2, bar = barOf(w, h), band = h - 2 * bar;
      const spr = stormSprite();
      g.fillStyle = "#04101a"; g.fillRect(0, 0, w, h);
      for (const [x, y, z] of speck) { g.fillStyle = `rgba(70,120,140,${0.05 + z * 0.1})`; g.fillRect(x * w, y * h, 2, 2); }
      const zoom = 1 + 0.07 * ease(t / END);
      g.save();
      g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
      // a faint lat/long grid
      g.strokeStyle = "rgba(92,211,234,.07)"; g.lineWidth = 1;
      const step = 90 * S;
      for (let x = cx % step; x < w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = cy % step; y < h; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      // the country: dark land in the sea, fitted to the middle
      let fit = null;
      if (bounds) {
        const [[x0, y0], [x1, y1]] = bounds;
        const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
        const k = Math.min((w * 0.5) / bw, (band * 0.58) / bh, 400);
        fit = { k, tx: cx - ((x0 + x1) / 2) * k, ty: cy - ((y0 + y1) / 2) * k };
        g.save(); g.translate(fit.tx, fit.ty); g.scale(k, k);
        g.fillStyle = "#1b2a1d"; g.fill(path);
        g.strokeStyle = "rgba(150,200,170,.55)"; g.lineWidth = 1.4 / k; g.stroke(path);
        g.restore();
      }
      // the storm drifts in from the sea and turns over the land
      const SR = Math.min(w * 0.26, band * 0.48);
      const sx = lerp(cx + SR * 1.25, cx + SR * 0.55, t / END), sy = lerp(cy - SR * 0.55, cy - SR * 0.2, t / END);
      const sh = g.createRadialGradient(sx + 18 * S, sy + 22 * S, 0, sx + 18 * S, sy + 22 * S, SR); // its shadow on the sea
      sh.addColorStop(0, "rgba(0,0,0,.35)"); sh.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sh; g.fillRect(sx - SR, sy - SR, SR * 2 + 40 * S, SR * 2 + 40 * S);
      const grow = 0.85 + 0.15 * ease(t / 1.2);
      for (const [rot, sc, a] of [[-t * 0.32, 1, 0.85], [-t * 0.2 + 1.3, 0.8, 0.4]]) {
        g.save(); g.translate(sx, sy); g.rotate(rot); g.globalAlpha = a;
        const s = SR * sc * grow * 2;
        g.drawImage(spr, -s / 2, -s / 2, s, s);
        g.restore();
      }
      // lightning in the bands
      for (const f of flashes) {
        const d = t - f.at;
        if (d < 0 || d > 0.14) continue;
        const ang = f.a - t * 0.32, fx = sx + Math.cos(ang) * SR * f.d, fy = sy + Math.sin(ang) * SR * f.d, fr = 40 * S;
        const lg = g.createRadialGradient(fx, fy, 0, fx, fy, fr);
        lg.addColorStop(0, `rgba(235,240,255,${0.9 * (1 - d / 0.14)})`); lg.addColorStop(1, "rgba(200,215,255,0)");
        g.fillStyle = lg; g.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
      }
      // the coastline drawn again over the cloud, the way a weather map shows it
      if (fit) {
        g.save(); g.translate(fit.tx, fit.ty); g.scale(fit.k, fit.k);
        g.strokeStyle = "rgba(255,190,90,.38)"; g.lineWidth = 1.2 / fit.k; g.stroke(path);
        g.restore();
      }
      g.restore();
      // tracking the eye
      const a = clamp01((t - 0.5) / 0.3) * (0.65 + 0.35 * Math.abs(Math.sin(t * 5)));
      if (a > 0) {
        const r = 34 * S;
        brackets(g, sx - r, sy - r, sx + r, sy + r, a, S * 0.7);
        g.strokeStyle = `rgba(255,178,56,${a * 0.6})`; g.lineWidth = 1;
        g.beginPath(); g.moveTo(sx + r + 6 * S, sy - r); g.lineTo(sx + r + 60 * S, sy - r - 40 * S); g.lineTo(sx + r + 200 * S, sy - r - 40 * S); g.stroke();
        g.save(); g.shadowColor = "rgba(0,0,0,.9)"; g.shadowBlur = 6;
        text(g, "EYE", sx + r + 66 * S, sy - r - 46 * S, hudSize(S) + 2, `rgba(255,178,56,${a})`, "left", "bottom");
        text(g, facts[2], sx + r + 66 * S, sy - r - 34 * S, hudSize(S) - 1, `rgba(255,178,56,${a})`);
        g.restore();
      }
      const fs = hudSize(S), lx = 18, ly = h - bar - 16 - fs * 3.6;
      [facts[1], "MOVING NW 18 KM/H", "BAND VISIBLE"].forEach((s, i) => text(g, s, lx, ly + i * fs * 1.25, fs, "rgba(255,178,56,.8)"));
      headline(g, w, h, S, label, facts[0], clamp01((t - 1.2) / 0.4));
      once("wind", "wind");
      chrome(g, w, h, t, "FEED // WEATHER SATELLITE");
      cutIn(g, w, h, t);
    }, { fadeOut: 0.5, from });
  }

  // ---------- volcano, from an observatory ----------
  function volcano(from) {
    const END = 4.5, ERUPT = 0.5, R = rng(43);
    // the cone's profile, -1..1 across, with a notch for the crater
    const cone = Array.from({ length: 61 }, (_, i) => {
      const f = (i / 60) * 2 - 1, a = Math.abs(f);
      let y = Math.pow(1 - a, 1.5) * (1 + 0.012 * Math.sin(f * 23) + 0.008 * Math.sin(f * 57));
      if (a < 0.06) y = 0.885 + a * 0.3;
      return [f, y];
    });
    const ridge = (n, amp, seed) => { const Q = rng(seed); let v = 0.5; return Array.from({ length: n + 1 }, () => (v = clamp01(v + (Q() - 0.5) * amp))); };
    const far = ridge(40, 0.35, 5), near = ridge(30, 0.5, 6);
    const lava = Array.from({ length: 120 }, () => ({ off: R() * 1.2, vx: (R() - 0.5) * 1.4, vy: 0.7 + R() * 0.8, s: 1.5 + R() * 2.5, hot: R() }));
    // lava down the near face: [across, how far below the skyline] pairs
    const flows = [-1, 1, -0.4, 0.5, -0.75].map((side, i) => {
      const span = 0.25 + R() * 0.3, pts = [];
      for (let j = 0; j < 14; j++) { const s = j / 13; pts.push([side * (0.03 + s * span) + Math.sin(s * 11 + i * 2) * 0.022 * s, s * 0.14]); }
      return { pts, at: ERUPT + 0.2 + i * 0.25 };
    });
    const ash = Array.from({ length: 24 }, () => ({ j: R(), r: R(), k: R() }));
    const umb = Array.from({ length: 28 }, () => ({ x: R(), y: R(), r: R(), k: R() }));
    const bolts = [1.9, 2.7, 3.4].map((at, i) => {
      const Q = rng(60 + i), pts = [[0, 0]];
      let x = 0;
      for (let j = 1; j <= 8; j++) { x += (Q() - 0.5) * 0.5; pts.push([x, j / 8]); }
      return { at, pts, x: (Q() - 0.5) * 0.6 };
    });
    const town = Array.from({ length: 60 }, () => [R(), R(), R()]);
    const once = onceSet();
    return play("disaster", END, (g, t, w, h) => {
      const S = unitOf(w, h), cx = w / 2, cy = h / 2, bar = barOf(w, h), band = h - 2 * bar;
      const u = t - ERUPT, gy = cy + band * 0.33, MW = Math.min(w * 0.36, band * 1.0), MH = band * 0.46;
      const craterY = gy - MH * 0.88, spread = clamp01((u - 1.0) / 2.6);
      g.save();
      shakeBy(g, u > 0 ? Math.max(0, 1 - u / 1.6) * 10 * S : 0);
      // sky, darkening as the ash spreads
      const sky = g.createLinearGradient(0, 0, 0, gy);
      sky.addColorStop(0, rgba(mix([22, 28, 44], [8, 6, 6], spread), 1)); sky.addColorStop(1, rgba(mix([78, 64, 70], [70, 42, 30], clamp01(u / 1.5)), 1));
      g.fillStyle = sky; g.fillRect(-40, -40, w + 80, h + 80);
      // far ridges
      for (const [list, base, amp, col] of [[far, gy - 20 * S, 90 * S, "#1d1d26"], [near, gy + 4 * S, 50 * S, "#121218"]]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(-40, h + 40);
        list.forEach((v, i) => g.lineTo((i / (list.length - 1)) * (w + 80) - 40, base - v * amp));
        g.lineTo(w + 40, h + 40); g.closePath(); g.fill();
      }
      // a glow from the crater, before and after
      const glowA = u < 0 ? 0.25 + 0.1 * Math.sin(t * 9) : 0.8 * (1 - 0.3 * clamp01(u / 4));
      const gl = g.createRadialGradient(cx, craterY, 0, cx, craterY, MW * 0.9);
      gl.addColorStop(0, `rgba(255,120,40,${glowA})`); gl.addColorStop(0.5, `rgba(255,100,30,${glowA * 0.3})`); gl.addColorStop(1, "rgba(255,80,20,0)");
      g.fillStyle = gl; g.fillRect(cx - MW, craterY - MW, MW * 2, MW * 2);
      // the mountain
      const mg = g.createLinearGradient(0, craterY, 0, gy);
      mg.addColorStop(0, "#2a2220"); mg.addColorStop(1, "#0c0a0a");
      g.fillStyle = mg; g.beginPath(); g.moveTo(cx - MW * 1.1, gy + 4 * S);
      for (const [f, y] of cone) g.lineTo(cx + f * MW, gy - y * MH);
      g.lineTo(cx + MW * 1.1, gy + 4 * S); g.closePath(); g.fill();
      // its lit rim
      g.strokeStyle = `rgba(255,140,60,${0.25 + 0.4 * clamp01(u)})`; g.lineWidth = 1.5 * S;
      g.beginPath(); cone.slice(24, 37).forEach(([f, y], i) => (i ? g.lineTo(cx + f * MW, gy - y * MH) : g.moveTo(cx + f * MW, gy - y * MH))); g.stroke();
      // lava running down the slopes
      g.lineCap = "round"; g.lineJoin = "round";
      for (const fl of flows) {
        const p = clamp01((t - fl.at) / 2.4);
        if (p <= 0) continue;
        const n = Math.max(2, Math.ceil(fl.pts.length * ease(p)));
        const pts = fl.pts.slice(0, n).map(([f, dn]) => { const a = Math.abs(f); const y = a < 0.06 ? 0.885 : Math.pow(1 - a, 1.5); return [cx + f * MW, gy - y * MH + 4 * S + dn * MH * (0.4 + a)]; });
        for (const [lw, col] of [[9, "rgba(255,90,20,.25)"], [3.5, "rgba(255,140,40,.85)"], [1.3, "rgba(255,230,170,.9)"]]) {
          g.strokeStyle = col; g.lineWidth = lw * S; g.beginPath();
          pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
        }
      }
      // town lights at the foot
      for (const [x, y, b] of town) { g.fillStyle = `rgba(255,205,120,${(0.3 + 0.5 * b) * (u > 2.5 && b < 0.4 ? 0.2 : 1)})`; g.fillRect(cx + MW * (0.55 + x * 0.6), gy - 2 * S + y * 14 * S, 2 * S, 1.5 * S); }
      // the ash column, then the cloud spreading from its top
      if (u < 0) { // a wisp of steam before it goes
        for (let i = 0; i < 5; i++) puff(g, cx + Math.sin(t * 2 + i) * 6 * S + i * 5 * S, craterY - (10 + i * 18) * S, (10 + i * 5) * S, [150, 145, 145], 0.25);
      } else {
        const colH = band * 0.34 * ease(u / 1.6), top = craterY - colH, drift = 30 * S * u;
        for (let i = 0; i < ash.length; i++) {
          const p = ash[i], f = i / (ash.length - 1), y = craterY - f * colH;
          const x = cx + Math.sin(f * 7 + u * 1.5 + p.j * 3) * 10 * S + f * f * drift;
          const r = (44 + 100 * f) * S * (0.75 + p.r * 0.5) * (0.6 + 0.4 * clamp01(u / 1.2));
          const col = f < 0.3 ? mix([190, 90, 45], [100, 90, 84], f / 0.3) : mix([100, 90, 84], [72, 66, 63], p.k);
          puff(g, x, y, r, col, 1);
        }
        if (spread > 0) {
          const span = w * 1.1 * ease(spread);
          for (const p of umb) {
            const x = cx + drift + (p.x - 0.42) * span, y = top - 20 * S + (p.y - 0.5) * 90 * S * (0.4 + spread);
            puff(g, x, y, (60 + 60 * p.r) * S * (0.5 + 0.7 * spread), mix([86, 78, 74], [56, 50, 48], p.k), 0.95);
          }
          const dk = g.createLinearGradient(0, bar, 0, cy);
          dk.addColorStop(0, `rgba(10,8,8,${0.55 * spread})`); dk.addColorStop(1, "rgba(10,8,8,0)");
          g.fillStyle = dk; g.fillRect(0, 0, w, cy);
        }
        // lightning in the ash
        for (const b of bolts) {
          const d = t - b.at;
          if (d < 0 || d > 0.12) continue;
          const bx = cx + b.x * 120 * S + drift * 0.5, by0 = top + colH * 0.1, len = colH * 0.45;
          for (const [lw, col] of [[6, "rgba(180,200,255,.3)"], [1.6, "rgba(245,248,255,.95)"]]) {
            g.strokeStyle = col; g.lineWidth = lw * S; g.beginPath();
            b.pts.forEach(([x, y], i) => (i ? g.lineTo(bx + x * 60 * S, by0 + y * len) : g.moveTo(bx + x * 60 * S, by0 + y * len))); g.stroke();
          }
        }
        // the lava fountain
        for (const p of lava) {
          const tau = (u + p.off) % 1.2;
          if (u + p.off < 1.2 && tau > u) continue;
          const x = cx + p.vx * tau * 230 * S, y = craterY - (p.vy * tau - 0.95 * tau * tau) * 380 * S;
          if (y > craterY + 40 * S) continue;
          g.fillStyle = rgba(mix([255, 120, 30], [255, 235, 170], p.hot), clamp01(1 - tau / 1.2) * 0.95);
          g.fillRect(x, y, p.s * S * 1.4, p.s * S * 1.4);
        }
      }
      g.restore();
      // the flash as it goes
      if (u >= 0 && u < 0.6) {
        const f = 1 - u / 0.6, fr = MW * 1.8;
        const fg = g.createRadialGradient(cx, craterY, 0, cx, craterY, fr);
        fg.addColorStop(0, `rgba(255,245,220,${f})`); fg.addColorStop(0.35, `rgba(255,170,80,${0.6 * f})`); fg.addColorStop(0.65, `rgba(255,140,60,${0.18 * f})`); fg.addColorStop(1, "rgba(255,120,40,0)");
        g.fillStyle = fg; g.fillRect(0, 0, w, h);
      }
      if (u >= 0) once("rumble", "rumble");
      // a seismograph in the corner
      const fs = hudSize(S), bw = 230 * S + 40, bh = 46 * S + 14, bx = 18, by = h - bar - 18 - bh;
      g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(bx, by, bw, bh);
      g.strokeStyle = "rgba(255,178,56,.45)"; g.lineWidth = 1; g.strokeRect(bx, by, bw, bh);
      g.strokeStyle = AMBER; g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i <= 80; i++) {
        const tau = t - (80 - i) * 0.025, d = tau - ERUPT;
        const amp = 0.06 + (d > 0 ? 0.9 * Math.exp(-d * 0.5) : 0.04 * clamp01((tau + 0.3) / 0.8));
        const v = Math.sin(tau * 83) * Math.sin(tau * 31 + 1) * amp;
        const x = bx + (i / 80) * bw, y = by + bh / 2 + v * bh * 0.48;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      text(g, "SEISMIC", bx, by - fs * 1.3, fs, "rgba(255,178,56,.8)");
      headline(g, w, h, S, "ERUPTION", u > 1.6 ? "ASH CLOUD SPREADING" : "", clamp01((u - 0.5) / 0.35));
      chrome(g, w, h, t, "FEED // OBSERVATORY");
      cutIn(g, w, h, t);
    }, { fadeOut: 0.5, from });
  }

  // ---------- tsunami, from a coast camera ----------
  function tsunami(from) {
    const END = 4.6, BREAK = 2.35, R = rng(57);
    const bld = [];
    for (let f = 0.3; f < 1.05;) { const fw = 0.05 + R() * 0.05; bld.push({ f, fw, hh: 40 + R() * 110, win: Array.from({ length: 40 }, () => R()), tone: R() }); f += fw + 0.004 + R() * 0.016; }
    const boats = [0.05, 0.1, 0.22].map((d, i) => ({ d, s: 0.8 + R() * 0.5, off: 70 + i * 45, ph: R() * 6 }));
    const spray = Array.from({ length: 20 }, () => ({ vx: (R() - 0.2) * 1.2, vy: 0.6 + R() * 0.9, r: 0.5 + R(), k: R() }));
    const crest = Array.from({ length: 8 }, () => ({ dx: R(), r: R(), ph: R() * 6 }));
    const clouds = Array.from({ length: 12 }, () => ({ x: R(), y: R(), s: 0.5 + R() }));
    const once = onceSet();
    return play("disaster", END, (g, t, w, h) => {
      const S = unitOf(w, h), cx = w / 2, cy = h / 2, bar = barOf(w, h), band = h - 2 * bar;
      const shoreX = w * 0.6, y0 = cy + band * 0.15, quayY = y0 - 16 * S;
      const landTop = (x) => (x < shoreX + w * 0.2 ? quayY : quayY - (x - shoreX - w * 0.2) * 0.07);
      // the wave: its crest position, its height, and the water level behind it
      const p = clamp01((t - 0.15) / (BREAK - 0.15)), b = clamp01((t - BREAK) / 1.7);
      const xf = t < BREAK ? lerp(-0.12 * w, shoreX, p) : shoreX + (w * 1.02 - shoreX) * (1 - Math.pow(1 - b, 1.5));
      const Hw = S * (t < BREAK ? lerp(10, 200, Math.pow(p, 1.7)) : 200 * (1 - 0.6 * ease(b)));
      const plateau = t < BREAK ? 0 : Hw * 0.85 * ease(b * 2);
      const Lb = 0.22 * w, Lf = 26 * S + Hw * 0.25;
      const recede = 26 * S * ease(t / 1.1) * clamp01(1 - (t - 1.5) / 0.6);
      const surf = (x) => {
        const bump = x <= xf ? Math.max(Hw * Math.exp(-Math.pow((xf - x) / Lb, 2)), plateau) : Hw * Math.pow(Math.max(0, 1 - (x - xf) / Lf), 1.6);
        const rec = x < shoreX ? recede * clamp01((x - shoreX * 0.3) / (shoreX * 0.7)) : 0;
        const y = y0 + rec - bump + Math.sin(x * 0.03 + t * 2.2) * 1.6 * S;
        return x > shoreX ? Math.min(y, landTop(x)) : y;
      };
      g.save();
      shakeBy(g, t > BREAK ? Math.max(0, 1 - (t - BREAK) / 1.4) * 9 * S : 0);
      // sky and the sea's far edge
      const sky = g.createLinearGradient(0, bar, 0, y0);
      sky.addColorStop(0, "#151c28"); sky.addColorStop(1, "#4a4d56");
      g.fillStyle = sky; g.fillRect(-40, -40, w + 80, h + 80);
      for (const c of clouds) {
        const x = ((c.x * (w + 400 * S) + t * 8 * S) % (w + 400 * S)) - 200 * S, y = bar + c.y * (y0 - bar) * 0.55;
        g.fillStyle = "rgba(120,125,140,.12)"; g.beginPath(); g.ellipse(x, y, 160 * S * c.s, 16 * S * c.s, 0, 0, TAU); g.fill();
      }
      // the sea bed, uncovered when the water pulls back
      g.fillStyle = "#2a261f"; g.beginPath(); g.moveTo(0, y0 + 70 * S); g.lineTo(shoreX, y0 + 4 * S); g.lineTo(shoreX, h + 40); g.lineTo(0, h + 40); g.closePath(); g.fill();
      // breakwater and lighthouse
      const lhx = shoreX - 0.13 * w;
      g.fillStyle = "#2b2d31"; g.beginPath(); g.moveTo(shoreX - 0.17 * w, y0 + 6 * S); g.lineTo(shoreX - 0.16 * w, y0 - 6 * S); g.lineTo(shoreX - 0.1 * w, y0 - 6 * S); g.lineTo(shoreX - 0.09 * w, y0 + 6 * S); g.closePath(); g.fill();
      g.fillStyle = "#c9c4ba"; g.beginPath(); g.moveTo(lhx - 9 * S, y0 - 6 * S); g.lineTo(lhx - 6 * S, y0 - 76 * S); g.lineTo(lhx + 6 * S, y0 - 76 * S); g.lineTo(lhx + 9 * S, y0 - 6 * S); g.closePath(); g.fill();
      g.fillStyle = "#8a2a22"; g.fillRect(lhx - 7.5 * S, y0 - 46 * S, 15 * S, 9 * S); g.fillRect(lhx - 8 * S, y0 - 84 * S, 16 * S, 8 * S);
      const beam = (Math.sin(t * 3) + 1) / 2;
      g.fillStyle = `rgba(255,230,160,${0.4 + 0.6 * beam})`; g.beginPath(); g.arc(lhx, y0 - 80 * S, 4 * S, 0, TAU); g.fill();
      // the harbour: cranes, then the town
      g.strokeStyle = "#1a1d22"; g.lineWidth = 4 * S;
      for (const [f, ch] of [[0.03, 110], [0.22, 92]]) {
        const x = shoreX + f * (w - shoreX) + 20 * S, top = quayY - ch * S;
        g.beginPath(); g.moveTo(x - 12 * S, quayY); g.lineTo(x - 12 * S, top); g.moveTo(x + 12 * S, quayY); g.lineTo(x + 12 * S, top);
        g.moveTo(x - 12 * S, quayY - ch * 0.5 * S); g.lineTo(x + 12 * S, top);
        g.moveTo(x - 66 * S, top); g.lineTo(x + 24 * S, top); g.stroke();
        g.lineWidth = 1.2 * S; g.beginPath(); g.moveTo(x - 50 * S, top); g.lineTo(x - 50 * S, top + 46 * S); g.stroke(); g.lineWidth = 4 * S;
      }
      for (const B of bld) {
        const x = shoreX + B.f * (w - shoreX), bw = B.fw * (w - shoreX), base = landTop(x + bw / 2), top = base - B.hh * S;
        g.fillStyle = rgba(mix([22, 25, 31], [36, 38, 44], B.tone), 1); g.fillRect(x, top, bw, B.hh * S + 2);
        const cols = Math.max(1, Math.floor(bw / (9 * S))), rows = Math.max(1, Math.floor((B.hh * S) / (12 * S)));
        for (let r = 0; r < rows && r < 8; r++) for (let c = 0; c < cols && c < 5; c++) {
          const v = B.win[(r * 5 + c) % 40];
          if (v < 0.5) continue;
          g.fillStyle = `rgba(255,210,130,${0.35 + 0.4 * v})`; g.fillRect(x + 4 * S + c * 9 * S, top + 6 * S + r * 12 * S, 4 * S, 5 * S);
        }
      }
      // the water
      const N = 110, pts = [];
      for (let i = 0; i <= N; i++) { const x = -20 + (i / N) * (w + 40); pts.push([x, surf(x)]); }
      const wg = g.createLinearGradient(0, y0 - 190 * S, 0, h);
      wg.addColorStop(0, "#3d6a70"); wg.addColorStop(0.3, "#163a42"); wg.addColorStop(1, "#04161b");
      g.fillStyle = wg; g.beginPath(); g.moveTo(-20, h + 40);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(w + 20, h + 40); g.closePath(); g.fill();
      // the land in front of it (the quay wall and the ground under the town)
      g.fillStyle = "#14161a"; g.beginPath(); g.moveTo(shoreX, h + 40); g.lineTo(shoreX, quayY);
      for (let x = shoreX; x <= w + 20; x += 20) g.lineTo(x, landTop(x));
      g.lineTo(w + 20, h + 40); g.closePath(); g.fill();
      g.strokeStyle = "rgba(255,200,120,.25)"; g.lineWidth = 1; g.beginPath(); g.moveTo(shoreX, quayY); g.lineTo(shoreX + w * 0.2, quayY); g.stroke();
      // foam along the face and back of the wave
      g.lineCap = "round";
      for (let i = 1; i <= N; i++) {
        const [x, y] = pts[i], [px, py] = pts[i - 1], depth = (y0 - y) / Math.max(1, Hw);
        if (x < xf - Lb * 0.35 || x > xf + 2 || depth < 0.3) continue;
        g.strokeStyle = `rgba(235,245,245,${Math.min(0.85, (depth - 0.3) * 1.3)})`; g.lineWidth = (2 + depth * 3) * S;
        g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
      }
      // the lip curling over before it breaks
      if (t < BREAK) {
        const curl = clamp01((p - 0.5) / 0.5);
        if (curl > 0) {
          const tipX = xf + Hw * 0.55 * curl, tipY = y0 - Hw * (1 - 0.55 * curl);
          g.fillStyle = "#3d6a70"; g.beginPath();
          g.moveTo(xf - Hw * 0.2, y0 - Hw * 0.95); g.quadraticCurveTo(xf + Hw * 0.4 * curl, y0 - Hw * 1.15, tipX, tipY); g.lineTo(xf + 2, y0 - Hw * 0.55); g.closePath(); g.fill();
          g.strokeStyle = "rgba(240,248,248,.85)"; g.lineWidth = 3 * S;
          g.beginPath(); g.moveTo(xf - Hw * 0.2, y0 - Hw * 0.95); g.quadraticCurveTo(xf + Hw * 0.4 * curl, y0 - Hw * 1.15, tipX, tipY); g.stroke();
        }
        for (const c of crest) if (p > 0.2) puff(g, xf - c.dx * 40 * S, y0 - Hw - 2 * S + Math.sin(t * 6 + c.ph) * 3 * S, (6 + 12 * c.r) * S * (0.4 + p), [235, 242, 244], 0.45);
      } else {
        // spray where it hits the quay
        for (const s of spray) {
          const d = t - BREAK, x = shoreX + (s.vx + 0.3) * d * 300 * S, y = quayY - 20 * S - (s.vy * d - 0.8 * d * d) * 280 * S;
          puff(g, x, y, (10 + 22 * s.r) * S * (0.6 + d * 0.8), [228, 236, 238], 0.5 * clamp01(1 - d / 1.6));
        }
      }
      // boats ride the wave in
      for (const bt of boats) {
        const x0 = shoreX - bt.d * w, bx = xf - bt.off * S > x0 ? xf - bt.off * S : x0;
        const by = surf(bx), ang = Math.max(-0.5, Math.min(0.5, Math.atan2(surf(bx + 8 * S) - surf(bx - 8 * S), 16 * S))) + Math.sin(t * 2 + bt.ph) * 0.05;
        g.save(); g.translate(bx, by); g.rotate(ang); g.scale(S * bt.s, S * bt.s);
        g.fillStyle = "#d9d4c8"; g.beginPath(); g.moveTo(-22, -6); g.lineTo(24, -6); g.lineTo(16, 4); g.lineTo(-18, 4); g.closePath(); g.fill();
        g.fillStyle = "#30353c"; g.fillRect(-8, -14, 14, 8);
        g.strokeStyle = "#30353c"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(2, -14); g.lineTo(2, -34); g.stroke();
        g.restore();
      }
      g.restore();
      if (t > 0.2) once("wave", "wave");
      const fs = hudSize(S), lx = 18, ly = h - bar - 16 - fs * 2.4;
      text(g, `WAVE HEIGHT ${(Hw / S / 12.5).toFixed(1)} M`, lx, ly, fs, "rgba(255,178,56,.85)");
      text(g, t < 1.6 ? "SEA LEVEL FALLING" : t < BREAK ? "WAVE APPROACHING" : "HARBOUR FLOODING", lx, ly + fs * 1.25, fs, "rgba(255,178,56,.85)");
      headline(g, w, h, S, "TSUNAMI", "", clamp01((t - 1.1) / 0.35));
      chrome(g, w, h, t, "FEED // COAST WATCH");
      cutIn(g, w, h, t);
    }, { fadeOut: 0.5, from });
  }

  function disaster({ type, shape, from = 0 } = {}) {
    const kind = String(type || "").toLowerCase();
    if (kind === "hurricane" || kind === "typhoon" || kind === "cyclone") return storm(kind, shape, from);
    if (kind === "volcano") return volcano(from);
    if (kind === "tsunami") return tsunami(from);
    return Promise.resolve();
  }

  // ---------- asteroid ----------
  // the rock: an uneven outline with craters, tumbling; lit from the upper left
  function rockBits(seed) {
    const R = rng(seed), ph = [R() * 6, R() * 6, R() * 6];
    const edge = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * TAU;
      return 0.84 + 0.1 * Math.sin(a * 2 + ph[0]) + 0.06 * Math.sin(a * 3 + ph[1]) + 0.05 * Math.sin(a * 5 + ph[2]) + (R() - 0.5) * 0.05;
    });
    const craters = Array.from({ length: 11 }, () => { const a = R() * TAU, d = Math.sqrt(R()) * 0.62; return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.06 + R() * 0.16 }; });
    return { edge, craters };
  }
  function rock(g, x, y, r, rot, B, { heat = 0, squash = 1 } = {}) {
    g.save(); g.translate(x, y);
    g.scale(squash, 1);
    g.beginPath();
    B.edge.forEach((m, i) => { const a = (i / B.edge.length) * TAU + rot; const px = Math.cos(a) * r * m, py = Math.sin(a) * r * m; i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.closePath();
    g.fillStyle = "#4a443e"; g.fill();
    g.save(); g.clip();
    g.rotate(rot);
    for (const c of B.craters) {
      g.fillStyle = "rgba(24,20,18,.55)"; g.beginPath(); g.arc(c.x * r, c.y * r, c.r * r, 0, TAU); g.fill();
      g.strokeStyle = "rgba(170,160,145,.35)"; g.lineWidth = Math.max(1, c.r * r * 0.18);
      g.beginPath(); g.arc(c.x * r, c.y * r, c.r * r, Math.PI * 0.9 - rot, Math.PI * 1.9 - rot); g.stroke();
    }
    g.rotate(-rot);
    const sh = g.createLinearGradient(-r * 0.7, -r * 0.7, r * 0.8, r * 0.8);
    sh.addColorStop(0, "rgba(255,240,220,.14)"); sh.addColorStop(0.4, "rgba(0,0,0,.15)"); sh.addColorStop(0.75, "rgba(0,0,0,.7)"); sh.addColorStop(1, "rgba(0,0,0,.92)");
    g.fillStyle = sh; g.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    if (heat > 0) {
      const hg = g.createLinearGradient(r, r, -r, -r);
      hg.addColorStop(0, `rgba(255,200,120,${0.9 * heat})`); hg.addColorStop(0.6, `rgba(255,90,20,${0.5 * heat})`); hg.addColorStop(1, "rgba(255,60,10,0)");
      g.fillStyle = hg; g.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    }
    g.restore();
    g.restore();
  }
  // a sharp shard of rock, for the pieces after the hit
  function shard(g, x, y, s, rot, shape, hot) {
    g.save(); g.translate(x, y); g.rotate(rot);
    g.beginPath();
    shape.forEach((m, i) => { const a = (i / shape.length) * TAU; const px = Math.cos(a) * s * m, py = Math.sin(a) * s * m; i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.closePath(); g.fillStyle = rgba(mix([46, 36, 30], [230, 120, 50], hot * 0.7), 1); g.fill();
    g.strokeStyle = `rgba(255,${150 + Math.floor(90 * hot)},90,${0.2 + 0.5 * hot})`; g.lineWidth = Math.max(1, s * 0.12); g.stroke();
    g.restore();
  }

  function asteroid({ intercepted = false, map = null, keys = [], from = 0 } = {}) {
    const T1 = 4.0, T2 = 7.0, END = 11.0;
    const R = rng(71);
    const stars = Array.from({ length: 260 }, () => [R(), R(), R()]);
    const P = planetBits(13), B = rockBits(5);
    const lightsLow = Array.from({ length: 140 }, () => [R(), R(), R()]);
    const frags = Array.from({ length: 34 }, () => ({
      a: Math.PI * (0.15 + R() * 0.75) + (R() < 0.25 ? Math.PI : 0), v: 0.4 + R() * 1.2, s: 0.06 + R() * 0.16, spin: (R() - 0.5) * 6,
      shape: Array.from({ length: 6 }, () => 0.55 + R() * 0.5), life: 1.4 + R() * 2.4,
    }));
    const dust = Array.from({ length: 10 }, () => ({ a: R() * TAU, v: 0.3 + R() * 0.7, r: R() }));
    const trail = Array.from({ length: 18 }, (_, i) => ({ d: (i + R() * 0.6) / 18, off: (R() - 0.5), r: R() }));
    const sparks = Array.from({ length: 40 }, () => ({ ph: R(), off: (R() - 0.5), s: R() }));
    const deck = Array.from({ length: 14 }, () => ({ x: R(), y: R(), s: 0.6 + R() * 0.8 }));
    const ejecta = Array.from({ length: 16 }, () => ({ a: R() * TAU, v: 0.5 + R() * 0.8 }));
    const XY = (k) => (window.COUNTRY_XY || {})[k];
    const sites = (Array.isArray(keys) ? keys : []).filter((k) => XY(k)).slice(0, 12);
    const once = onceSet();
    const intercept = !!intercepted;
    return play("asteroid", END, (g, t, w, h) => {
      const S = unitOf(w, h), cx = w / 2, cy = h / 2, bar = barOf(w, h), fs = hudSize(S);
      // ---- 1. deep space: the rock is tracked on its way in ----
      if (t < T1) {
        g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
        starField(g, w, h, stars, t * 5);
        const ex = cx + 470 * S, ey = cy + 190 * S, er = 300 * S;
        planet(g, ex, ey, er, P);
        const p = t / T1, rx = lerp(cx - 560 * S, cx - 90 * S, ease(p * 0.9)), ry = lerp(cy - 190 * S, cy - 40 * S, ease(p * 0.9)), rr = lerp(16, 110, easeIn(p)) * S;
        // the predicted path, ending on the planet
        const hx = ex - er * 0.45, hy = ey - er * 0.45, blink = Math.floor(t * 4) % 2;
        g.setLineDash([6 * S, 8 * S]); g.strokeStyle = "rgba(255,90,60,.6)"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(rx, ry); g.lineTo(hx, hy); g.stroke(); g.setLineDash([]);
        g.strokeStyle = blink ? "#ff5a3c" : "rgba(255,90,60,.5)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(hx - 8 * S, hy - 8 * S); g.lineTo(hx + 8 * S, hy + 8 * S); g.moveTo(hx + 8 * S, hy - 8 * S); g.lineTo(hx - 8 * S, hy + 8 * S); g.stroke();
        rock(g, rx, ry, rr, t * 0.8, B, { squash: 0.88 + 0.12 * Math.cos(t * 0.9) });
        const a = clamp01((t - 0.3) / 0.25) * (0.7 + 0.3 * Math.abs(Math.sin(t * 7)));
        const box = rr + 14 * S;
        brackets(g, rx - box, ry - box, rx + box, ry + box, a, S * 0.8);
        text(g, "NEAR-EARTH OBJECT", rx - box, ry - box - 8 * S, fs, `rgba(255,178,56,${a})`, "left", "bottom");
        text(g, "DIA 1.4 KM  VEL 21.7 KM/S", rx - box, ry + box + 8 * S, fs - 2, `rgba(255,178,56,${a * 0.8})`);
        // the countdown
        const rem = Math.max(0, 400 - 97 * t), mm = Math.floor(rem / 60), ss = Math.floor(rem % 60), cs = Math.floor((rem % 1) * 100);
        const lx = 18, ly = h - bar - 18;
        text(g, "TIME TO IMPACT", lx, ly - (30 * S + 10) - fs * 1.4, fs, "rgba(255,178,56,.8)");
        text(g, `00:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(cs).padStart(2, "0")}`, lx, ly, 30 * S + 10, rem < 60 && blink ? "#ff5a3c" : AMBER, "left", "bottom");
        if (t > 2.4) {
          const b = clamp01((t - 2.4) / 0.3);
          text(g, intercept ? "INTERCEPTORS READY" : "NO INTERCEPTORS IN RANGE", cx, h - bar - 40 * S, fs + 4, intercept ? `rgba(255,178,56,${b})` : `rgba(255,110,80,${b})`, "center", "bottom");
        }
        if (t > 0.3) once("lock", "beep");
        if (t > 1.0) once("alarm", "alarm");
        chrome(g, w, h, t, "FEED 01 // DEEP SPACE TRACKING");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2a. interceptors climb from the limb and break it up ----
      if (intercept) {
        const u = t - T1, HIT = 2.5;
        g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
        starField(g, w, h, stars, 30 + u * 3);
        const PR = 1700 * S, pcx = cx, pcy = cy + 1880 * S;
        const horizon = (x) => pcy - Math.sqrt(Math.max(0, PR * PR - (x - pcx) * (x - pcx)));
        const air = g.createRadialGradient(pcx, pcy, PR * 0.985, pcx, pcy, PR * 1.06);
        air.addColorStop(0, "rgba(120,180,255,.55)"); air.addColorStop(1, "rgba(120,180,255,0)");
        g.fillStyle = air; g.beginPath(); g.arc(pcx, pcy, PR * 1.06, 0, TAU); g.fill();
        const gr = g.createLinearGradient(0, horizon(cx), 0, h);
        gr.addColorStop(0, "#15283c"); gr.addColorStop(1, "#04080d");
        g.fillStyle = gr; g.beginPath(); g.arc(pcx, pcy, PR, 0, TAU); g.fill();
        for (const [lx, ly, b] of lightsLow) {
          const px = lx * w, top = horizon(px), py = top + 8 * S + ly * ly * (h - top);
          g.fillStyle = `rgba(255,200,110,${0.2 + 0.5 * b})`; g.fillRect(px, py, 1 + b * 1.5 * S, 1 + b * 1.5 * S);
        }
        const rockAt = (v) => [lerp(cx + 420 * S, cx + 120 * S, v / 4), lerp(cy - 230 * S, cy - 90 * S, v / 4)];
        const hitPt = rockAt(HIT);
        if (u < HIT) {
          const [rx, ry] = rockAt(u);
          rock(g, rx, ry, 88 * S, 3.2 + u * 0.8, B, { squash: 0.88 + 0.12 * Math.cos((u + 4) * 0.9) });
          const a = 0.6 + 0.4 * Math.abs(Math.sin(t * 7)), box = 104 * S;
          brackets(g, rx - box, ry - box, rx + box, ry + box, a, S * 0.8);
        }
        // three interceptors, each on a curve from the limb to the rock
        const birds = [[-0.32, 0.15, HIT - 0.22], [0.12, 0.4, HIT], [-0.08, 0.65, HIT + 0.12]];
        birds.forEach(([fx, at, hitAt], i) => {
          const f = (u - at) / (hitAt - at);
          if (f <= 0) return;
          const lx0 = cx + fx * w, ly0 = horizon(lx0), tgt = i === 2 ? hitPt : rockAt(hitAt);
          const c1 = [lx0 + (tgt[0] - lx0) * 0.1, ly0 - (ly0 - tgt[1]) * 0.8];
          const at2 = (s) => [lerp(lerp(lx0, c1[0], s), lerp(c1[0], tgt[0], s), s), lerp(lerp(ly0, c1[1], s), lerp(c1[1], tgt[1], s), s)];
          const head = Math.min(1, f), tail = Math.max(0, head - 0.5), fade = f > 1 ? clamp01(1 - (u - hitAt) / 1.2) : 1;
          for (const [lw, col] of [[6 * S, `rgba(220,225,235,${0.18 * fade})`], [1.8 * S, `rgba(255,236,200,${0.8 * fade})`]]) {
            g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
            for (let k = 0; k <= 14; k++) { const q = at2(lerp(tail, head, k / 14)); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }
            g.stroke();
          }
          if (f < 1) {
            const [hx, hy] = at2(head);
            const hg = g.createRadialGradient(hx, hy, 0, hx, hy, 12 * S);
            hg.addColorStop(0, "rgba(255,255,240,1)"); hg.addColorStop(1, "rgba(255,170,80,0)");
            g.fillStyle = hg; g.fillRect(hx - 12 * S, hy - 12 * S, 24 * S, 24 * S);
          }
          if (f > 0) once("m" + i, "missile");
        });
        // the hit: a flash, a dust cloud, and the pieces scattering and burning up
        const d = u - HIT;
        if (d >= 0) {
          for (const p of dust) {
            const r = (40 + 120 * p.v * ease(d / 2)) * S, a = 0.4 * clamp01(1 - d / 3);
            puff(g, hitPt[0] + Math.cos(p.a) * r * 0.6, hitPt[1] + Math.sin(p.a) * r * 0.6, r * (0.5 + p.r * 0.4), [120, 104, 92], a);
          }
          for (const p of frags) {
            if (d > p.life) continue;
            const k = d / p.life, dist = (30 + p.v * d * 150) * S;
            const x = hitPt[0] + Math.cos(p.a) * dist, y = hitPt[1] + Math.sin(p.a) * dist + d * d * 30 * S;
            const s = p.s * 88 * S * (1 - k * 0.85);
            const vx = Math.cos(p.a), vy = Math.sin(p.a) + d * 0.4, vl = Math.hypot(vx, vy) || 1;
            const len = (20 + 160 * k) * S; // the streak grows as it burns
            const tg = g.createLinearGradient(x, y, x - (vx / vl) * len, y - (vy / vl) * len);
            tg.addColorStop(0, `rgba(255,220,150,${0.9 * (1 - k)})`); tg.addColorStop(0.3, `rgba(255,120,40,${0.6 * (1 - k)})`); tg.addColorStop(1, "rgba(255,80,20,0)");
            g.strokeStyle = tg; g.lineWidth = Math.max(1.5, s * 0.8); g.lineCap = "round";
            g.beginPath(); g.moveTo(x, y); g.lineTo(x - (vx / vl) * len, y - (vy / vl) * len); g.stroke();
            shard(g, x, y, s, p.spin * d, p.shape, 1 - k * 0.5);
          }
          if (d < 0.9) {
            const f = 1 - d / 0.9, fr = 380 * S;
            const fg = g.createRadialGradient(hitPt[0], hitPt[1], 0, hitPt[0], hitPt[1], fr);
            fg.addColorStop(0, `rgba(255,252,240,${f})`); fg.addColorStop(0.3, `rgba(255,190,110,${0.6 * f})`); fg.addColorStop(0.6, `rgba(255,160,80,${0.2 * f})`); fg.addColorStop(0.82, `rgba(255,140,60,${0.05 * f})`); fg.addColorStop(1, "rgba(255,140,60,0)");
            g.fillStyle = fg; g.fillRect(0, 0, w, h);
            if (d < 0.15) { g.fillStyle = `rgba(255,255,255,${0.6 * (1 - d / 0.15)})`; g.fillRect(0, 0, w, h); }
          }
          once("boom", "boom");
          if (d > 1.4) bigText(g, w, cy + 190 * S, S, [["THREAT DESTROYED", 50, "rgba(255,178,56,A)"], ["FRAGMENTS BURNING UP", 20, "rgba(220,235,255,A)"]], clamp01((d - 1.4) / 0.5));
        }
        chrome(g, w, h, t, "FEED 02 // INTERCEPT");
        cutIn(g, w, h, u);
        if (t > END - 0.7) { g.fillStyle = `rgba(0,0,0,${clamp01((t - (END - 0.7)) / 0.7)})`; g.fillRect(0, 0, w, h); }
        return;
      }
      // ---- 2b. a fireball through the atmosphere ----
      if (t < T2) {
        const u = t - T1, f = u / (T2 - T1);
        g.save();
        shakeBy(g, 3 * S + 10 * S * f);
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#03060f"); sky.addColorStop(0.55, "#1a2b4a"); sky.addColorStop(0.85, "#5a4a52"); sky.addColorStop(1, "#7a5a44");
        g.fillStyle = sky; g.fillRect(-40, -40, w + 80, h + 80);
        starField(g, w, h * 0.45, stars.slice(0, 90), 0);
        // the cloud deck far below, rushing past
        for (const c of deck) {
          const span = w + 500 * S, x = ((c.x * span - u * 700 * S) % span + span) % span - 250 * S, y = cy + 170 * S + c.y * 120 * S;
          for (let i = -1; i <= 1; i++) puff(g, x + i * 70 * S * c.s, y + Math.abs(i) * 8 * S, (60 - Math.abs(i) * 16) * S * c.s, [190, 170, 165], 0.4);
        }
        // the fireball crosses from the upper left, its trail behind it
        const fx = lerp(cx - 560 * S, cx + 240 * S, ease(f * 0.95)), fy = lerp(cy - 250 * S, cy + 70 * S, ease(f * 0.95));
        const dx = 0.93, dy = 0.37, TL = 900 * S;
        for (const p of trail) {
          const x = fx - dx * TL * p.d + -dy * p.off * 30 * S * p.d, y = fy - dy * TL * p.d + dx * p.off * 30 * S * p.d;
          puff(g, x, y, (14 + 70 * p.d) * S * (0.7 + p.r * 0.5), mix([140, 100, 80], [90, 86, 90], p.d), 0.55 * (1 - p.d * 0.7));
        }
        const tg = g.createLinearGradient(fx, fy, fx - dx * TL * 0.7, fy - dy * TL * 0.7);
        tg.addColorStop(0, "rgba(255,240,200,.95)"); tg.addColorStop(0.15, "rgba(255,150,60,.75)"); tg.addColorStop(1, "rgba(255,90,30,0)");
        g.strokeStyle = tg; g.lineCap = "round";
        for (const lw of [34, 14]) { g.lineWidth = lw * S; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx - dx * TL * 0.7, fy - dy * TL * 0.7); g.stroke(); }
        for (const s of sparks) {
          const k = (s.ph + u * 1.6) % 1, x = fx - dx * TL * 0.5 * k - dy * s.off * 60 * S * k, y = fy - dy * TL * 0.5 * k + dx * s.off * 60 * S * k;
          g.fillStyle = `rgba(255,${180 + Math.floor(60 * s.s)},110,${1 - k})`; g.fillRect(x, y, 2.5 * S, 2.5 * S);
        }
        rock(g, fx, fy, 26 * S, 5 + u * 1.5, B, { heat: 1 });
        const pr = 150 * S;
        const pg = g.createRadialGradient(fx, fy, 0, fx, fy, pr);
        pg.addColorStop(0, "rgba(255,250,235,.95)"); pg.addColorStop(0.12, "rgba(255,235,190,.8)"); pg.addColorStop(0.3, "rgba(255,170,90,.55)"); pg.addColorStop(1, "rgba(255,110,40,0)");
        g.fillStyle = pg; g.fillRect(fx - pr, fy - pr, pr * 2, pr * 2);
        // the bow shock in front of it
        g.strokeStyle = "rgba(255,235,200,.7)"; g.lineWidth = 3 * S;
        g.beginPath(); g.arc(fx - dx * 20 * S, fy - dy * 20 * S, 70 * S, Math.atan2(dy, dx) - 1.1, Math.atan2(dy, dx) + 1.1); g.stroke();
        g.restore();
        const alt = Math.max(0, 120 * (1 - f));
        text(g, `ALTITUDE ${alt.toFixed(0)} KM`, 18, h - bar - 18 - fs * 2.5, fs, "rgba(255,178,56,.85)");
        text(g, "VELOCITY 20.9 KM/S", 18, h - bar - 18 - fs * 1.25, fs, "rgba(255,178,56,.85)");
        if (u > 0.05) once("entry", "rumble");
        chrome(g, w, h, t, "FEED 02 // ENTRY");
        cutIn(g, w, h, u);
        if (f > 0.82) { g.fillStyle = `rgba(255,255,255,${clamp01((f - 0.82) / 0.18)})`; g.fillRect(0, 0, w, h); }
        return;
      }
      // ---- 3. impact, over the real map ----
      const v = t - T2, out = clamp01((t - (END - 0.7)) / 0.7);
      g.globalAlpha = 1 - out;
      let pts = [], unit = 1;
      if (map && map.toClient && sites.length) {
        pts = sites.map((k) => map.toClient(XY(k)));
        const o = map.toClient([0, 0]), e = map.toClient([1000, 0]);
        unit = Math.max(0.4, (e[0] - o[0]) / 1000);
      } else pts = [[cx, cy]];
      g.fillStyle = `rgba(40,12,0,${0.4 * clamp01(v / 0.6)})`; g.fillRect(0, 0, w, h);
      const RM = Math.max(90, Math.min(320, 110 * unit));
      pts.forEach(([x, y], i) => {
        const d = v - i * 0.22;
        if (d < 0) return;
        const dk = g.createRadialGradient(x, y, 0, x, y, RM * 0.9 * ease(d / 2));
        dk.addColorStop(0, `rgba(20,8,4,${0.5 * clamp01(d / 0.5)})`); dk.addColorStop(1, "rgba(20,8,4,0)");
        g.fillStyle = dk; g.beginPath(); g.arc(x, y, RM * 0.9 * ease(d / 2) + 1, 0, TAU); g.fill();
        const fr = RM * 0.45, fa = Math.max(0, 1 - d / 3);
        const fg = g.createRadialGradient(x, y, 0, x, y, fr);
        fg.addColorStop(0, `rgba(255,245,220,${fa})`); fg.addColorStop(0.3, `rgba(255,150,60,${0.8 * fa})`); fg.addColorStop(1, "rgba(255,80,20,0)");
        g.fillStyle = fg; g.beginPath(); g.arc(x, y, fr, 0, TAU); g.fill();
        for (const [delay, col] of [[0, "255,245,230"], [0.25, "255,190,110"], [0.6, "255,178,56"]]) {
          const q = (d - delay) / 2.4;
          if (q <= 0 || q >= 1) continue;
          g.strokeStyle = `rgba(${col},${0.85 * (1 - q)})`; g.lineWidth = Math.max(1, 4 * (1 - q));
          g.beginPath(); g.arc(x, y, RM * ease(q) * 1.4, 0, TAU); g.stroke();
        }
        for (const e of ejecta) {
          const q = d / 1.6;
          if (q >= 1) continue;
          const r = RM * 0.9 * e.v * ease(q);
          g.fillStyle = `rgba(255,200,130,${1 - q})`; g.fillRect(x + Math.cos(e.a) * r, y + Math.sin(e.a) * r, 2.5, 2.5);
        }
        if (d < 0.4) {
          const r = (6 + 50 * (d / 0.4)) * Math.min(2.5, unit + 0.5);
          g.fillStyle = `rgba(255,255,245,${1 - d / 0.4})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        }
      });
      once("impact", "boom");
      if (v > 0.6) bigText(g, w, h - Math.max(60, h * 0.16), Math.max(0.7, S), [["IMPACT", 56, "rgba(255,178,56,A)"]], clamp01((v - 0.6) / 0.4));
      const lfs = Math.max(12, Math.min(16, w / 80));
      text(g, "FEED 03 // IMPACT", w / 2, 70, lfs, AMBER, "center");
      text(g, "Click or press any key to skip", w / 2, 70 + lfs * 1.6, lfs, "rgba(255,178,56,.55)", "center");
      if (v < 0.5) { g.fillStyle = `rgba(255,255,255,${1 - v / 0.5})`; g.fillRect(0, 0, w, h); }
      g.globalAlpha = 1;
    }, { fadeOut: 0, from });
  }

  Object.assign(window.Cinema, { disaster, asteroid });
})();
