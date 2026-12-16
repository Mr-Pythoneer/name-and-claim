// War cutscenes, drawn on a canvas over the page like the ones in cinema.js. Nothing is loaded.
//   Cinema.capitalFalls({ name, by, mine, theirs, map, keys, capital }) - your capital falls: your flag comes down over
//     a government building at dusk and the conqueror's goes up, then a wide shot of the map where the lights of the
//     land you still hold (keys) flicker and dim in a ripple. name: your capital country, by: who took it, mine /
//     theirs: CSS colours. capital (optional): its country key, the centre of the ripple. About 10.5 s.
//   Cinema.crossing({ waterName, n }) - your first army across an ocean or sea: a naval radar with the fleet crossing,
//     then landing craft running onto a beach. Ends on the water's name and how many troops got ashore. About 9.2 s.
//   Cinema.lastStand({ held, left, start }) - a defence fought to the last man: a slow-motion night trench under flares
//     and tracer fire, with a heartbeat. Ends on HELD (left of start standing) or FALLEN. About 5.6 s.
//   Cinema.conquered({ map, keys, names, color, title }) - the whole map is yours: the countries (keys) fill with
//     color one after another, then the names roll up like film credits under title, ending on THE END.
//     About 9 s for a short list, growing with the names to at most 24 s.
// Each returns a promise that settles when the scene ends; a click or any key skips.
(function () {
  if (!window.Cinema || !window.Cinema.kit) return;
  const K = window.Cinema.kit;
  const { ease, easeIn, clamp01, lerp, mix, rgba, rng, snd, AMBER, puff, chrome, cutIn, bigText } = K;
  const TAU = Math.PI * 2;
  const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

  // the picture between the 21:9 bars, and a scale that fits a 1600 x 686 design into it
  function frame(w, h) {
    const bar = Math.max(0, (h - (w * 9) / 21) / 2);
    return { bar, S: Math.min(w / 1600, (h - 2 * bar) / 686) };
  }
  const onceIn = () => { const heard = {}; return (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } }; };
  // a CSS colour, or the fallback if it isn't one
  function css(c, fallback) {
    if (typeof c !== "string" || !c) return fallback;
    const s = new Option().style; s.color = c;
    return s.color ? c : fallback;
  }
  // the map's map-unit -> screen transform (it's affine), or null
  function mapMatrix(map) {
    if (!map || !map.toClient) return null;
    const o = map.toClient([0, 0]), ex = map.toClient([1, 0]), ey = map.toClient([0, 1]);
    return [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]];
  }
  const XY = (k) => (window.COUNTRY_XY || {})[k];
  // a dark strip behind the end titles so they read over anything
  function titleBand(g, w, y, hh, a) {
    const gr = g.createLinearGradient(0, y - hh, 0, y + hh);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.3, `rgba(0,0,0,${0.6 * a})`);
    gr.addColorStop(0.7, `rgba(0,0,0,${0.6 * a})`); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, y - hh, w, hh * 2);
  }

  // ---------- sounds ----------
  if (window.Sound && Sound.define) {
    // a bell tolling once: inharmonic partials with a long ring
    Sound.define("toll", (t, k) => {
      const bus = k.ac.createGain(); bus.gain.value = 1; bus.connect(k.out);
      for (const [r, p, d] of [[0.5, 0.22, 4], [1, 0.2, 3.2], [1.19, 0.09, 2.4], [1.56, 0.07, 2], [2, 0.06, 1.6], [2.66, 0.04, 1.1]]) {
        const o = k.ac.createOscillator(), g = k.ac.createGain();
        o.type = "sine"; o.frequency.value = 196 * r;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(bus); o.start(t); o.stop(t + d + 0.05);
      }
      return 4;
    });
    // a radar return: a soft high ping with a faint echo
    Sound.define("radar", (t, k) => {
      for (const [d, p] of [[0, 0.09], [0.22, 0.03]]) {
        const f = k.voice("sine", t + d, 0.5, p); f.setValueAtTime(1320, t + d); f.exponentialRampToValueAtTime(1250, t + d + 0.5);
      }
      return 0.8;
    });
    // surf: a wash of noise that swells and pulls back
    Sound.define("surf", (t, k) => {
      const dur = 3.2, n = k.ac.createBufferSource(), lp = k.ac.createBiquadFilter(), g = k.ac.createGain();
      n.buffer = k.noise(); n.loop = true; lp.type = "lowpass";
      lp.frequency.setValueAtTime(400, t); lp.frequency.linearRampToValueAtTime(1600, t + 1.1); lp.frequency.exponentialRampToValueAtTime(300, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 1.0); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(g); g.connect(k.out); n.start(t); n.stop(t + dur + 0.05);
      return dur;
    });
    // a steel ramp slamming down
    Sound.define("clank", (t, k) => {
      const n = k.ac.createBufferSource(), bp = k.ac.createBiquadFilter(), g = k.ac.createGain();
      n.buffer = k.noise(); bp.type = "bandpass"; bp.frequency.value = 700; bp.Q.value = 2.5;
      g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      n.connect(bp); bp.connect(g); g.connect(k.out); n.start(t); n.stop(t + 0.4);
      const f = k.voice("sine", t, 0.4, 0.35); f.setValueAtTime(130, t); f.exponentialRampToValueAtTime(55, t + 0.4);
      return 0.45;
    });
    // a heartbeat through the whole last stand: lub-dub, a little slow
    Sound.define("heartbeat", (t, k) => {
      const dur = 5.6;
      for (let b = 0.05; b < dur - 0.4; b += 1.05) {
        for (const [d, p, f0] of [[0, 0.6, 62], [0.27, 0.42, 54]]) {
          const f = k.voice("sine", t + b + d, 0.2, p, { lp: 160 });
          f.setValueAtTime(f0, t + b + d); f.exponentialRampToValueAtTime(34, t + b + d + 0.2);
        }
      }
      return dur;
    });
    // a short brass fanfare: a pickup, then chords climbing to a held major chord
    Sound.define("fanfare", (t, k) => {
      const brass = (freq, t0, dur, peak) => {
        const lp = k.ac.createBiquadFilter(), g = k.ac.createGain();
        lp.type = "lowpass"; lp.Q.value = 1.5;
        lp.frequency.setValueAtTime(500, t0); lp.frequency.exponentialRampToValueAtTime(2600, t0 + 0.07); lp.frequency.exponentialRampToValueAtTime(1300, t0 + dur);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + 0.05); g.gain.setValueAtTime(peak * 0.8, t0 + dur * 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        lp.connect(g); g.connect(k.out);
        for (const det of [-4, 5]) { const o = k.ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = freq; o.detune.value = det; o.connect(lp); o.start(t0); o.stop(t0 + dur + 0.05); }
      };
      const C4 = 261.6, E4 = 329.6, G4 = 392, A4 = 440, F4 = 349.2, C5 = 523.3, E5 = 659.3, G3 = 196;
      brass(G3, t, 0.14, 0.07); brass(G3, t + 0.16, 0.14, 0.07);
      for (const f of [C4, E4, G4]) brass(f, t + 0.34, 0.42, 0.05);
      for (const f of [F4, A4, C5]) brass(f, t + 0.8, 0.36, 0.05);
      for (const f of [C4, G4, C5, E5]) brass(f, t + 1.2, 1.0, 0.05);
      return 2.3;
    });
  }

  // ---------- capital falls ----------
  // a flag on a pole: hoist (x, y) is its top-left at the pole, fw x fh in px, rippling in the wind
  function flag(g, x, y, fw, fh, col, t, kind, a = 1) {
    if (a <= 0) return;
    const N = 14, amp = fh * 0.09;
    const wave = (u) => Math.sin(u * 7 - t * 6) * amp * u;
    g.save(); g.globalAlpha = a;
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N;
      const x0 = x + u0 * fw, x1 = x + u1 * fw + 0.6, y0 = wave(u0), y1 = wave(u1);
      g.beginPath(); g.moveTo(x0, y + y0); g.lineTo(x1, y + y1); g.lineTo(x1, y + fh + y1 * 0.9); g.lineTo(x0, y + fh + y0 * 0.9); g.closePath();
      g.fillStyle = col; g.fill();
      // the design: a pale band across (yours) or a pale bar at the hoist (theirs)
      g.fillStyle = "rgba(240,236,226,.8)";
      if (kind === "mine") { g.beginPath(); g.moveTo(x0, y + y0 + fh * 0.42); g.lineTo(x1, y + y1 + fh * 0.42); g.lineTo(x1, y + y1 + fh * 0.56); g.lineTo(x0, y + y0 + fh * 0.56); g.closePath(); g.fill(); }
      else if (u0 > 0.18 && u0 < 0.32) { g.beginPath(); g.moveTo(x0, y + y0); g.lineTo(x1, y + y1); g.lineTo(x1, y + fh + y1 * 0.9); g.lineTo(x0, y + fh + y0 * 0.9); g.closePath(); g.fill(); }
      // dusk light: folds facing away go dark
      const slope = Math.cos(((u0 + u1) / 2) * 7 - t * 6);
      g.fillStyle = `rgba(10,6,12,${0.35 + 0.25 * slope})`;
      g.beginPath(); g.moveTo(x0, y + y0); g.lineTo(x1, y + y1); g.lineTo(x1, y + fh + y1 * 0.9); g.lineTo(x0, y + fh + y0 * 0.9); g.closePath(); g.fill();
    }
    g.restore();
  }
  // a figure in silhouette, standing at (x, foot y), h tall; pull 0-1 moves the arms on a rope
  function figure(g, x, y, h, col, pull = -1) {
    g.fillStyle = col;
    g.beginPath(); g.arc(x, y - h * 0.9, h * 0.075, 0, TAU); g.fill(); // head
    g.beginPath(); g.ellipse(x, y - h * 0.935, h * 0.095, h * 0.04, 0, Math.PI, TAU); g.fill(); // helmet
    g.fillRect(x - h * 0.09, y - h * 0.8, h * 0.18, h * 0.38); // body
    g.fillRect(x - h * 0.08, y - h * 0.44, h * 0.065, h * 0.44); g.fillRect(x + h * 0.015, y - h * 0.44, h * 0.065, h * 0.44); // legs
    g.strokeStyle = col; g.lineWidth = h * 0.05; g.lineCap = "round";
    if (pull >= 0) { const ay = y - h * (0.85 + 0.25 * pull); g.beginPath(); g.moveTo(x, y - h * 0.74); g.lineTo(x + h * 0.2, ay); g.stroke(); }
    else { g.beginPath(); g.moveTo(x - h * 0.08, y - h * 0.74); g.lineTo(x - h * 0.12, y - h * 0.45); g.moveTo(x + h * 0.08, y - h * 0.74); g.lineTo(x + h * 0.12, y - h * 0.45); g.stroke(); }
  }
  let glowSpr = null;
  function glowSprite() {
    if (glowSpr) return glowSpr;
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,246,220,1)"); gr.addColorStop(0.12, "rgba(255,210,130,.95)"); gr.addColorStop(0.4, "rgba(255,150,60,.35)"); gr.addColorStop(1, "rgba(255,120,40,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return (glowSpr = c);
  }

  function capitalFalls({ name = "", by = "", mine, theirs, map, keys, capital, from = 0 } = {}) {
    const T1 = 5.0, END = 10.5;
    const MINE = css(mine, "#3d78c8"), THEIRS = css(theirs, "#b8382c");
    const R = rng(41);
    const smoke = [[-0.37, 0.9, 200], [0.42, 0.75, 150], [-0.95, 0.55, 60]].map(([ox, s, oy]) =>
      ({ ox, s, oy, puffs: Array.from({ length: 11 }, (_, i) => ({ ph: i / 11 + R() * 0.05, dx: (R() - 0.5) * 40, r: 0.8 + R() * 0.5 })) }));
    const embers = Array.from({ length: 50 }, () => [R(), R(), R()]);
    const windows = Array.from({ length: 7 }, () => [R(), R()]);
    // the lights over the land still held, dimming in a ripple out from the capital
    const live = Array.isArray(keys) ? keys.filter((k) => XY(k)) : [];
    let origin = capital && XY(capital);
    if (!origin && live.length) origin = live.reduce((s, k) => [s[0] + XY(k)[0] / live.length, s[1] + XY(k)[1] / live.length], [0, 0]);
    const far = Math.max(1, ...live.map((k) => Math.hypot(XY(k)[0] - origin[0], XY(k)[1] - origin[1])));
    const lights = live.map((k) => {
      const d = Math.hypot(XY(k)[0] - origin[0], XY(k)[1] - origin[1]) / far;
      return { k, at: T1 + 0.7 + d * 2.0 + R() * 0.25, ph: R() * 10, fq: 9 + R() * 8 };
    });
    const line2 = name && by ? `${name} fell to ${by}` : name ? `${name} has fallen` : by ? `Taken by ${by}` : "";
    const once = onceIn();
    return K.play("capital", END, (g, t, w, h) => {
      const { S } = frame(w, h), cx = w / 2, cy = h / 2;
      // ---- 1. the capital camera: flags change over a government building at dusk ----
      if (t < T1) {
        const zoom = 1 + 0.05 * (t / T1);
        g.save(); g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
        const gy = cy + 200 * S, bx = cx + 140 * S;
        const sky = g.createLinearGradient(0, 0, 0, gy);
        sky.addColorStop(0, "#0b1020"); sky.addColorStop(0.5, "#2c2236"); sky.addColorStop(0.85, "#7a3c34"); sky.addColorStop(1, "#c0643a");
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        // a far skyline
        g.fillStyle = "#1a1219";
        for (let i = 0; i < 40; i++) { const x = (i / 40) * w, bw = w / 40 + 2, bh = (18 + ((i * 37) % 11) * 6) * S; g.fillRect(x, gy - bh - 30 * S, bw, bh + 30 * S); }
        // smoke rising behind, lit orange at the base, drifting right
        for (const c of smoke) {
          const x0 = bx + c.ox * 500 * S, y0 = gy - c.oy * S;
          for (const p of c.puffs) {
            const f = (p.ph + t * 0.07) % 1, rise = f * 560 * S * c.s;
            puff(g, x0 + p.dx * S + f * f * 260 * S, y0 - rise, (30 + 90 * f) * S * c.s * p.r, mix([90, 52, 38], [40, 36, 40], f * 1.6), 0.55 * (1 - f * 0.6));
          }
        }
        // the building: steps, columns, a pediment, and a dome behind it
        const B = (x) => bx + x * S, Y = (y) => gy - y * S;
        g.fillStyle = "#120d10";
        g.fillRect(B(-95), Y(330), 190 * S, 110 * S); // drum
        g.beginPath(); g.ellipse(B(0), Y(330), 112 * S, 100 * S, 0, Math.PI, TAU); g.fill(); // dome
        g.fillRect(B(-14), Y(462), 28 * S, 40 * S); g.fillRect(B(-2), Y(492), 4 * S, 32 * S); // lantern and spire
        g.strokeStyle = "rgba(255,150,90,.25)"; g.lineWidth = 1.5 * S;
        for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) { g.beginPath(); g.ellipse(B(0), Y(330), 112 * S * Math.abs(Math.sin(a + 1.57)), 100 * S, 0, Math.PI, TAU); g.stroke(); }
        for (const [sw, sy] of [[660, 0], [620, 12], [580, 24]]) { g.fillStyle = sy ? "#17111a" : "#100b0e"; g.fillRect(B(-sw / 2), Y(sy + 12), sw * S, 12 * S); }
        g.fillStyle = "#0e0a0d"; g.fillRect(B(-270), Y(220), 540 * S, 184 * S); // the back wall
        for (const [wx, wy] of windows) { // doors and windows glowing with fire inside
          const fl = 0.45 + 0.4 * Math.sin(t * 11 + wx * 40) * Math.sin(t * 7 + wy * 30);
          g.fillStyle = `rgba(255,${120 + Math.floor(60 * wy)},50,${fl})`;
          g.fillRect(B(-250 + wx * 470), Y(70 + wy * 90), 18 * S, 34 * S);
        }
        g.fillStyle = "#1c1519";
        for (let i = 0; i < 8; i++) g.fillRect(B(-252 + i * 70), Y(212), 22 * S, 176 * S); // columns
        g.fillStyle = "#1f171c"; g.fillRect(B(-285), Y(240), 570 * S, 28 * S); // entablature
        g.beginPath(); g.moveTo(B(-290), Y(240)); g.lineTo(B(0), Y(312)); g.lineTo(B(290), Y(240)); g.closePath(); g.fill(); // pediment
        g.strokeStyle = "rgba(255,170,110,.3)"; g.lineWidth = 1.2 * S; g.stroke();
        // the plaza
        g.fillStyle = "#0a0809"; g.fillRect(0, gy, w, h - gy);
        g.strokeStyle = "rgba(255,140,80,.08)"; g.lineWidth = 1;
        for (let i = 0; i < 18; i++) { const x = (i / 17) * w; g.beginPath(); g.moveTo(cx + (x - cx) * 0.35, gy); g.lineTo(x * 1.6 - cx * 0.3, h); g.stroke(); }
        // the flagpole, with the halyard
        const px = cx - 360 * S, top = gy - 450 * S;
        g.fillStyle = "#2a2226"; g.fillRect(px - 3 * S, top, 6 * S, gy - top);
        g.fillStyle = "#8a7a66"; g.beginPath(); g.arc(px, top - 4 * S, 6 * S, 0, TAU); g.fill();
        g.fillStyle = "#1a1418"; g.fillRect(px - 26 * S, gy - 14 * S, 52 * S, 14 * S);
        g.strokeStyle = "rgba(180,160,140,.45)"; g.lineWidth = 1;
        g.beginPath(); g.moveTo(px + 4 * S, top); g.lineTo(px + 4 * S, gy - 110 * S); g.lineTo(px + 36 * S, gy - 82 * S); g.stroke();
        const fw = 160 * S, fh = 100 * S, hiY = top + 8 * S, loY = gy - 125 * S - fh * 0.2;
        // yours comes down; theirs goes up
        const down = ease((t - 0.5) / 1.9), up = ease((t - 2.9) / 1.8);
        if (t < 2.75) flag(g, px + 4 * S, lerp(hiY, loY, down), fw, fh * lerp(1, 0.85, down), MINE, t, "mine", t < 2.45 ? 1 : 1 - (t - 2.45) / 0.3);
        if (t > 2.9) flag(g, px + 4 * S, lerp(loY, hiY, up), fw, fh, THEIRS, t, "theirs");
        // the soldier on the rope, and two more watching
        const pulling = t > 0.5 && t < 2.4 ? (Math.sin(t * 7) * 0.5 + 0.5) : t > 2.9 && t < 4.7 ? (Math.sin(t * 7) * 0.5 + 0.5) : -1;
        figure(g, px + 50 * S, gy, 92 * S, "#060405", pulling);
        figure(g, px + 130 * S, gy + 10 * S, 100 * S, "#050304");
        figure(g, px + 190 * S, gy + 6 * S, 96 * S, "#050304");
        // embers in the air
        for (const [ex, ey, eb] of embers) {
          const yy = ((ey - t * (0.04 + eb * 0.05)) % 1 + 1) % 1;
          g.fillStyle = `rgba(255,${150 + Math.floor(eb * 80)},70,${0.3 + 0.5 * eb})`;
          g.fillRect(ex * w + Math.sin(t * 2 + ey * 20) * 10 * S, yy * h, 2 * S, 2 * S);
        }
        g.restore();
        if (t > 0.5) once("down", "lost");
        if (t > 3.0) once("up", "alarm");
        chrome(g, w, h, t, "FEED 01 // CAPITAL CAMERA");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. wide: the map goes dark and the lights of what's left flicker and dim ----
      const u = t - T1;
      g.fillStyle = `rgba(4,3,8,${0.66 * clamp01(u / 0.5)})`; g.fillRect(0, 0, w, h);
      if (map && map.toClient && origin) {
        const m = mapMatrix(map), unit = Math.max(0.4, Math.hypot(m[0], m[1]));
        // the edge of the ripple, in their colour
        const front = (u - 0.7) / 2.0;
        if (front > 0 && front < 1.15) {
          const [ox, oy] = map.toClient(origin);
          g.strokeStyle = THEIRS; g.globalAlpha = 0.55 * (1 - clamp01((front - 0.8) / 0.35)); g.lineWidth = 2;
          g.beginPath(); g.arc(ox, oy, Math.max(2, front * far * unit), 0, TAU); g.stroke();
          g.globalAlpha = 1;
        }
        if (capital && XY(capital)) { // the capital itself: a dead light marked in their colour
          const [ox, oy] = map.toClient(XY(capital)), pr = 6 + 10 * ((u * 1.2) % 1);
          g.strokeStyle = THEIRS; g.lineWidth = 2; g.globalAlpha = 1 - ((u * 1.2) % 1);
          g.beginPath(); g.arc(ox, oy, pr, 0, TAU); g.stroke(); g.globalAlpha = 1;
          g.fillStyle = THEIRS; g.beginPath(); g.arc(ox, oy, 3.5, 0, TAU); g.fill();
        }
        const spr = glowSprite(), s = Math.max(18, Math.min(48, 20 * unit));
        g.save(); g.globalCompositeOperation = "lighter";
        for (const L of lights) {
          const [x, y] = map.toClient(XY(L.k));
          const flick = Math.sin(u * L.fq + L.ph) * Math.sin(u * L.fq * 0.37 + L.ph * 2);
          let b;
          if (u < L.at - T1) b = 0.85 + 0.12 * flick;
          else if (u < L.at - T1 + 0.55) b = (Math.sin(u * 40 + L.ph) > 0.1 ? 1 : 0.15) * lerp(0.9, 0.35, (u - (L.at - T1)) / 0.55);
          else b = 0.3 + 0.05 * flick;
          g.globalAlpha = clamp01(u / 0.4) * b;
          g.drawImage(spr, x - s / 2, y - s / 2, s, s);
        }
        g.restore();
      }
      if (u > 0.05) once("toll", "toll");
      if (u > 2.6) {
        const a = clamp01((u - 2.6) / 0.5), ty = cy + 150 * S;
        titleBand(g, w, ty + 30 * S, 110 * S, a);
        bigText(g, w, ty, S, [["CAPITAL LOST", 58, "rgba(255,178,56,A)"], [line2, 24, "rgba(230,225,220,A)"]], a);
      }
      chrome(g, w, h, t, "FEED 02 // WIDE");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.7, from });
  }

  // ---------- the first crossing ----------
  function crossing({ waterName = "", n, from = 0 } = {}) {
    const T1 = 4.2, END = 9.2;
    const R = rng(77);
    // a made-up coastline across the right of the scope (scope units, -1..1)
    const coast = [];
    for (let i = 0; i <= 26; i++) { const v = i / 26; coast.push([0.28 + 0.22 * Math.sin(v * 3.2 + 0.5) + (R() - 0.5) * 0.09, -1.05 + v * 2.1]); }
    const fleet = Array.from({ length: 9 }, (_, i) => [(i % 3) * 0.06 - (Math.floor(i / 3)) * 0.05 + (R() - 0.5) * 0.02, (Math.floor(i / 3) - 1) * 0.07 + (i % 3 - 1) * 0.02 + (R() - 0.5) * 0.02, R()]);
    const clutter = Array.from({ length: 40 }, () => { const a = R() * TAU, d = Math.sqrt(R()); return [Math.cos(a) * d, Math.sin(a) * d, R()]; });
    const waves = Array.from({ length: 14 }, () => [R(), R(), R()]);
    const craft = [ // depth (1 near), start delay, lane
      { sc: 0.48, y: -50, at: 0.0, run: 2.0 },
      { sc: 0.72, y: 30, at: 0.35, run: 2.1 },
      { sc: 1.0, y: 150, at: 0.15, run: 2.3 },
    ];
    const smokeB = Array.from({ length: 12 }, (_, i) => ({ ph: i / 12, x: R(), r: 0.7 + R() * 0.6 }));
    const spouts = [{ at: 0.9, x: 0.32 }, { at: 1.9, x: 0.58 }, { at: 2.7, x: 0.2 }];
    const troops = Array.from({ length: 18 }, () => [R(), R()]);
    const big = waterName ? String(waterName).toUpperCase() : "FIRST CROSSING";
    const num = Number.isFinite(+n) && n !== null && n !== "" ? Math.round(+n) : null;
    const line2 = waterName ? (num !== null ? `First crossing. ${num.toLocaleString()} troops ashore` : "First crossing. Troops ashore") : (num !== null ? `${num.toLocaleString()} troops ashore` : "Troops ashore");
    const once = onceIn();
    return K.play("crossing", END, (g, t, w, h) => {
      const { S } = frame(w, h), cx = w / 2, cy = h / 2;
      // ---- 1. naval radar: the fleet's blips crossing toward a coast ----
      if (t < T1) {
        g.fillStyle = "#020805"; g.fillRect(0, 0, w, h);
        const RR = 300 * S, ox = cx, oy = cy;
        const P = (x, y) => [ox + x * RR, oy + y * RR];
        g.save(); g.beginPath(); g.arc(ox, oy, RR, 0, TAU); g.clip();
        g.fillStyle = "#041a0e"; g.fillRect(ox - RR, oy - RR, 2 * RR, 2 * RR);
        // land past the coastline, faintly filled
        g.beginPath(); coast.forEach(([x, y], i) => { const [px, py] = P(x, y); i ? g.lineTo(px, py) : g.moveTo(px, py); });
        g.lineTo(ox + RR * 1.2, oy + RR * 1.2); g.lineTo(ox + RR * 1.2, oy - RR * 1.2); g.closePath();
        g.fillStyle = "rgba(60,200,110,.08)"; g.fill();
        g.beginPath(); coast.forEach(([x, y], i) => { const [px, py] = P(x, y); i ? g.lineTo(px, py) : g.moveTo(px, py); });
        g.strokeStyle = "rgba(110,255,160,.55)"; g.lineWidth = 1.5 * S; g.stroke();
        // range rings and bearing lines
        g.strokeStyle = "rgba(80,220,130,.18)"; g.lineWidth = 1;
        for (const f of [0.25, 0.5, 0.75]) { g.beginPath(); g.arc(ox, oy, RR * f, 0, TAU); g.stroke(); }
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a) * RR, oy + Math.sin(a) * RR); g.stroke(); }
        // the sweep, with a fading wake behind it
        const sw = t * (TAU / 2.0) - Math.PI / 2;
        for (let i = 0; i < 22; i++) {
          const a1 = sw - i * 0.04, a0 = a1 - 0.045;
          g.fillStyle = `rgba(90,255,150,${0.22 * (1 - i / 22)})`;
          g.beginPath(); g.moveTo(ox, oy); g.arc(ox, oy, RR, a0, a1); g.closePath(); g.fill();
        }
        g.strokeStyle = "rgba(170,255,200,.9)"; g.lineWidth = 2 * S;
        g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(sw) * RR, oy + Math.sin(sw) * RR); g.stroke();
        // returns light up as the sweep passes and fade until it comes round again
        const glow = (x, y) => { const a = Math.atan2(y, x); const d = (((sw - a) % TAU) + TAU) % TAU; return Math.exp(-d * 0.9); };
        for (const [x, y, b] of clutter) { const v = glow(x, y) * (0.15 + 0.25 * b); if (v > 0.03) { g.fillStyle = `rgba(110,255,160,${v})`; g.fillRect(...P(x, y), 2 * S, 2 * S); } }
        const fp = ease(t / (T1 + 0.4)), fx = lerp(-0.72, 0.08, fp), fy = lerp(0.42, 0.02, fp);
        for (let k = 4; k >= 0; k--) { // the trail of old returns, then the fleet
          const q = ease((t - k * 0.45) / (T1 + 0.4)), tx = lerp(-0.72, 0.08, q), ty = lerp(0.42, 0.02, q);
          for (const [dx, dy, b] of fleet) {
            const x = tx + dx, y = ty + dy, v = k ? 0.12 * (1 - k / 5) : 0.25 + 0.75 * glow(x, y);
            g.fillStyle = `rgba(${k ? 110 : 200},255,${k ? 160 : 210},${v})`;
            const [px, py] = P(x, y), r = (k ? 1.6 : 3 + b) * S;
            g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
          }
        }
        g.restore();
        // the scope's rim and its readouts
        g.strokeStyle = "rgba(110,255,160,.6)"; g.lineWidth = 2 * S; g.beginPath(); g.arc(ox, oy, RR, 0, TAU); g.stroke();
        g.fillStyle = "rgba(110,255,160,.7)"; g.font = `${Math.round(Math.max(10, 12 * S + 2))}px ${MONO}`; g.textAlign = "center"; g.textBaseline = "middle";
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU - Math.PI / 2; g.fillText(String(i * 30).padStart(3, "0"), ox + Math.cos(a) * (RR + 18 * S), oy + Math.sin(a) * (RR + 18 * S)); }
        g.textAlign = "left";
        const [bx, by] = P(fx, fy);
        const ba = clamp01((t - 0.8) / 0.3) * (0.7 + 0.3 * Math.sin(t * 9));
        K.brackets(g, bx - 46 * S, by - 42 * S, bx + 46 * S, by + 42 * S, ba, S * 0.7);
        g.font = `${Math.round(13 * S + 4)}px ${MONO}`; g.fillStyle = `rgba(255,178,56,${ba})`; g.textBaseline = "top";
        g.fillText("FRIENDLY FLEET // 9 CONTACTS", bx - 46 * S, by + 48 * S);
        g.fillStyle = "rgba(110,255,160,.75)"; g.font = `${Math.round(Math.max(11, 13 * S + 2))}px ${MONO}`;
        const lx = ox + RR + 70 * S, rows = [`HDG  ${String(68 + Math.round(t * 2)).padStart(3, "0")}`, `SPD  14 KN`, `RNG  ${(42 - t * 4.1).toFixed(1)} NM`, `SEA  STATE 4`];
        if (lx + 150 * S < w) rows.forEach((r, i) => g.fillText(r, lx, oy - 60 * S + i * 26 * S));
        if (t > 0.3) once("p1", "radar");
        if (t > 2.3) once("p2", "radar");
        chrome(g, w, h, t, "FEED 01 // NAVAL RADAR");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. the landing: craft run onto a beach through the surf and drop their ramps ----
      const u = t - T1;
      const hz = cy - 120 * S, sy0 = hz + 14 * S;
      // the shoreline runs from near the right edge at the horizon down to left of centre at the bottom of the picture
      const shoreX = (y) => lerp(cx + 560 * S, cx - 60 * S, (y - sy0) / (449 * S));
      const sky = g.createLinearGradient(0, 0, 0, hz);
      sky.addColorStop(0, "#1c2228"); sky.addColorStop(1, "#6b6a66");
      g.fillStyle = sky; g.fillRect(0, 0, w, hz + 1);
      const sea = g.createLinearGradient(0, hz, 0, h);
      sea.addColorStop(0, "#3c4a50"); sea.addColorStop(1, "#141d22");
      g.fillStyle = sea; g.fillRect(0, hz, w, h - hz);
      // swell lines moving in
      g.strokeStyle = "rgba(200,215,220,.12)"; g.lineWidth = 1.2 * S;
      for (const [wx, wy, wb] of waves) {
        const y = lerp(hz + 6 * S, h, wy * wy), x = ((wx * w + u * (20 + 40 * wy) * S * 3) % (w + 200 * S)) - 100 * S, len = (60 + 140 * wy) * S;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len / 2, y - 3 * S * (1 + wb), x + len, y); g.stroke();
      }
      // the beach: sand to the right of the shoreline, a dark wet edge, dunes along the top
      const yb = h + 20;
      g.fillStyle = "#4d4538";
      g.beginPath(); g.moveTo(shoreX(sy0), sy0); g.lineTo(shoreX(yb), yb); g.lineTo(w + 10, yb); g.lineTo(w + 10, sy0); g.closePath(); g.fill();
      g.strokeStyle = "rgba(34,30,25,.55)"; g.lineWidth = 26 * S;
      g.beginPath(); g.moveTo(shoreX(sy0) + 10 * S, sy0); g.lineTo(shoreX(yb) + 13 * S, yb); g.stroke();
      g.fillStyle = "#29241e";
      g.beginPath(); g.moveTo(shoreX(sy0) + 30 * S, sy0 + 6 * S);
      for (let i = 0; i <= 12; i++) { const x = lerp(shoreX(sy0) + 30 * S, w + 10, i / 12); g.lineTo(x, sy0 - (8 + ((i * 7) % 5) * 7) * S); }
      g.lineTo(w + 10, sy0 + 30 * S); g.closePath(); g.fill();
      // obstacles: crossed beams up the sand
      g.strokeStyle = "#17130f";
      for (const [fy, ox] of [[0.08, 50], [0.2, 90], [0.33, 40], [0.45, 120], [0.62, 70]]) {
        const y = sy0 + fy * 449 * S, x = shoreX(y) + ox * S, sc = 0.5 + fy;
        g.lineWidth = 3 * S * sc;
        g.beginPath(); g.moveTo(x - 10 * S * sc, y); g.lineTo(x + 10 * S * sc, y - 18 * S * sc); g.moveTo(x + 10 * S * sc, y); g.lineTo(x - 10 * S * sc, y - 18 * S * sc); g.stroke();
      }
      // smoke off the beach, drifting left
      for (const p of smokeB) {
        const f = (p.ph + u * 0.08) % 1;
        puff(g, shoreX(cy) + (150 + p.x * 300) * S - f * 300 * S, cy - 40 * S - f * 240 * S, (40 + 80 * f) * S * p.r, [70, 68, 66], 0.5 * (1 - f));
      }
      // surf: foam lines washing in along the shoreline
      for (let i = 0; i < 3; i++) {
        const f = ((u * 0.45 + i / 3) % 1), d = (1 - f) * 46 * S;
        g.strokeStyle = `rgba(235,240,240,${0.6 * Math.sin(Math.PI * f)})`; g.lineWidth = (4 - 2 * f) * S;
        g.beginPath();
        for (let j = 0; j <= 12; j++) { const y = lerp(sy0 + 4 * S, yb, j / 12), x = shoreX(y) - d * (0.4 + 0.6 * j / 12) + Math.sin(j * 1.9 + i) * 4 * S; j ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
      // water spouts from shells landing short
      for (const sp of spouts) {
        const f = (u - sp.at) / 1.3;
        if (f < 0 || f > 1) continue;
        const x = sp.x * w, y = hz + 90 * S, hh = 160 * S * Math.sin(Math.PI * Math.min(1, f * 1.3));
        for (let i = 0; i < 5; i++) puff(g, x + (i - 2) * 9 * S, y - hh * (i / 5), (18 + 10 * (1 - i / 5)) * S, [210, 220, 222], 0.55 * (1 - f));
        if (f < 0.1) once("sp" + sp.at, "lost");
      }
      // the craft, far to near, each in its own lane
      for (const c of craft) {
        const sc = c.sc * S, L = 280 * sc, H = 62 * sc, y = cy + c.y * S;
        const stopX = shoreX(y) - L + 16 * sc;
        const p = ease((u - c.at) / c.run), x = lerp(-L - 60 * S, stopX, p);
        const bob = Math.sin(u * 3 + c.y) * 3 * sc * (1 - p * 0.8), tilt = Math.sin(u * 2.4 + c.y) * 0.02 * (1 - p);
        const ramp = ease((u - c.at - c.run - 0.1) / 0.45);
        if (ramp > 0 && ramp < 0.2) once("clank" + c.sc, "clank");
        g.save(); g.translate(x, y + bob); g.rotate(tilt);
        // hull: a flat-bottomed box, the ramp at the bow (right)
        g.fillStyle = "#2b3134"; g.fillRect(0, -H, L, H + 10 * sc);
        g.fillStyle = "#3b4246"; g.fillRect(0, -H, L, 8 * sc);
        g.fillStyle = "#1c2124"; g.fillRect(14 * sc, -H - 26 * sc, 40 * sc, 26 * sc); // the coxswain's box at the stern
        g.fillStyle = "rgba(160,190,200,.25)"; g.fillRect(20 * sc, -H - 20 * sc, 28 * sc, 7 * sc);
        g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 1.2 * sc;
        for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo((L / 6) * i, -H + 8 * sc); g.lineTo((L / 6) * i, 6 * sc); g.stroke(); }
        // helmets showing over the side until the ramp drops
        if (ramp < 0.5) { g.fillStyle = "#1a1d18"; for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(70 * sc + i * 26 * sc, -H, 9 * sc, 6 * sc, 0, Math.PI, TAU); g.fill(); } }
        // the ramp, hinged at the bottom of the bow, falling forward onto the sand
        g.save(); g.translate(L, 4 * sc); g.rotate(ramp * 1.4);
        g.fillStyle = "#353c40"; g.fillRect(-8 * sc, -H - 4 * sc, 10 * sc, H + 4 * sc);
        g.restore();
        g.restore();
        // the bow wave and wake while under way, then the water over the hull's foot
        const under = 1 - p;
        if (under > 0.05) {
          puff(g, x + L + 6 * sc, y + bob - 4 * sc, 26 * sc, [225, 232, 235], 0.5 * under);
          g.strokeStyle = `rgba(220,230,232,${0.4 * under})`; g.lineWidth = 3 * sc;
          g.beginPath(); g.moveTo(x - 140 * sc, y + 9 * sc); g.quadraticCurveTo(x - 30 * sc, y + 4 * sc, x + L * 0.4, y + 4 * sc); g.stroke();
        } else puff(g, x + L - 6 * sc, y - 2 * sc, 18 * sc, [225, 232, 235], 0.25 + 0.2 * Math.sin(u * 2.8));
        g.fillStyle = "rgba(28,40,46,.9)"; g.fillRect(x - 10 * sc, y + 6 * sc, L + 4 * sc, 10 * sc);
        // troops running out up the beach
        if (ramp > 0.8) {
          const k0 = u - c.at - c.run - 0.55;
          for (let i = 0; i < 6; i++) {
            const [r1, r2] = troops[(i + Math.round(c.sc * 10)) % troops.length];
            const f = (k0 - i * 0.22) * (0.32 + r1 * 0.1);
            if (f < 0) continue;
            const tx = x + L + 40 * sc + f * 520 * sc, ty = y + (2 + r2 * 10) * sc - f * 40 * sc;
            if (tx > w + 20) continue;
            const step = Math.sin((u + r1) * 14) * 0.6, fh = 34 * sc;
            g.fillStyle = "#0f110d";
            g.beginPath(); g.arc(tx, ty - fh * 0.92, fh * 0.1, 0, TAU); g.fill();
            g.save(); g.translate(tx, ty - fh * 0.5); g.rotate(0.25); g.fillRect(-fh * 0.08, -fh * 0.35, fh * 0.16, fh * 0.42); g.restore();
            g.strokeStyle = "#0f110d"; g.lineWidth = fh * 0.08; g.lineCap = "round";
            g.beginPath(); g.moveTo(tx, ty - fh * 0.45); g.lineTo(tx + step * fh * 0.3, ty); g.moveTo(tx, ty - fh * 0.45); g.lineTo(tx - step * fh * 0.3, ty); g.stroke();
          }
        }
      }
      if (u > 0.05) once("surf", "surf");
      if (u > 2.9) {
        const a = clamp01((u - 2.9) / 0.5), ty = cy + 150 * S;
        titleBand(g, w, ty + 30 * S, 110 * S, a);
        bigText(g, w, ty, S, [[big, 58, "rgba(255,178,56,A)"], [line2, 24, "rgba(230,232,235,A)"]], a);
      }
      chrome(g, w, h, t, "FEED 02 // LANDING");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.6, from });
  }

  // ---------- the last stand ----------
  function lastStand({ held = false, left, start, from = 0 } = {}) {
    const END = 5.6, SLOW = 0.28;
    const R = rng(13);
    const N = 5;
    const lost = held ? (Number.isFinite(+start) && +start > 0 && Number.isFinite(+left) ? Math.min(N - 1, Math.round(N * (1 - +left / +start))) : 1) : N;
    const falls = Array.from({ length: N }, (_, i) => i).sort(() => R() - 0.5).slice(0, lost).map((k, i) => ({ k, at: 1.2 + i * (held ? 0.9 : 0.55) + R() * 0.2 }));
    const fallAt = {}; for (const f of falls) fallAt[f.k] = f.at;
    const bags = []; for (let row = 0; row < 3; row++) for (let i = -1; i < 22; i++) bags.push([i + (row % 2) * 0.5, row, R()]);
    const tracers = Array.from({ length: 26 }, () => ({ at: R() * 5.4, inc: R() < 0.6, y0: R(), y1: R(), sp: 0.7 + R() * 0.6 }));
    const flares = [{ x: 0.3, at: -0.5, drift: 0.04 }, { x: 0.72, at: 0.4, drift: -0.03 }];
    const dust = Array.from({ length: 70 }, () => [R(), R(), R()]);
    const burst = Array.from({ length: 10 }, () => [R() * 2 - 1, R(), R()]);
    const ridge = Array.from({ length: 24 }, (_, i) => (Math.sin(i * 1.3) * 0.5 + 0.5) * 0.6 + R() * 0.4);
    const line2 = held ? (Number.isFinite(+left) && Number.isFinite(+start) && +start > 0 ? `${Math.round(+left)} of ${Math.round(+start)} still standing` : "Still standing") : "They fought to the last";
    const once = onceIn();
    return K.play("stand", END, (g, t, w, h) => {
      const { S } = frame(w, h), cx = w / 2, cy = h / 2, s = t * SLOW; // s: slowed time
      const zoom = 1.04 + 0.04 * (t / END);
      g.save(); g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#05070b"); sky.addColorStop(1, "#151b22");
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      // flares hanging under their smoke, lighting the scene
      const lit = [];
      for (const f of flares) {
        const k = (t - f.at) / 7;
        if (k < 0) continue;
        const x = (f.x + f.drift * k + Math.sin(t * 0.9 + f.x * 9) * 0.004) * w, y = cy - (260 - 170 * k) * S;
        g.strokeStyle = "rgba(170,175,180,.18)"; g.lineWidth = 5 * S;
        g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 10 * S, y - 60 * S, x + 20 * S, y - 120 * S, x + 5 * S, y - 200 * S); g.stroke();
        const b = 0.85 + 0.15 * Math.sin(t * 23 + f.x * 50);
        lit.push([x, y, b]);
        g.fillStyle = "#fffbe8"; g.beginPath(); g.arc(x, y, 4 * S, 0, TAU); g.fill();
      }
      for (const [x, y, b] of lit) {
        const gl = g.createRadialGradient(x, y, 0, x, y, 700 * S);
        gl.addColorStop(0, `rgba(235,240,230,${0.45 * b})`); gl.addColorStop(0.35, `rgba(170,180,180,${0.18 * b})`); gl.addColorStop(1, "rgba(120,130,140,0)");
        g.fillStyle = gl; g.fillRect(0, 0, w, h);
      }
      // a ridge and a ruined line of houses far off
      g.fillStyle = "#0d1116";
      g.beginPath(); g.moveTo(0, h);
      ridge.forEach((r, i) => { const x = (i / (ridge.length - 1)) * w; g.lineTo(x, cy + (20 - r * 50) * S); });
      g.lineTo(w, h); g.closePath(); g.fill();
      g.fillStyle = "#0a0d11";
      for (let i = 0; i < 9; i++) { const x = w * (0.08 + i * 0.1), bw = 34 * S, bh = (22 + ((i * 5) % 4) * 12) * S; g.fillRect(x, cy - bh, bw, bh + 30 * S); if (i % 3 === 1) { g.fillStyle = "#151b22"; g.fillRect(x + 8 * S, cy - bh + 6 * S, 7 * S, 9 * S); g.fillStyle = "#0a0d11"; } }
      // a shell burst behind the trench, slowed right down
      const bu = t - 0.6;
      if (bu > 0) {
        const f = bu / 5;
        for (const [px, py, pr] of burst) puff(g, cx + 330 * S + px * 110 * S * (0.4 + ease(f * 2)), cy + 120 * S - (py * 120 + 200 * ease(f * 1.5)) * S, (30 + 40 * pr + 50 * f) * S, [74, 70, 66], 0.55 * (1 - f));
        if (bu < 0.6) { const fl = g.createRadialGradient(cx + 330 * S, cy + 120 * S, 0, cx + 330 * S, cy + 120 * S, 200 * S); fl.addColorStop(0, `rgba(255,220,170,${0.8 * (1 - bu / 0.6)})`); fl.addColorStop(1, "rgba(255,160,80,0)"); g.fillStyle = fl; g.fillRect(0, 0, w, h); }
      }
      // the defenders behind the sandbags, rim-lit by the flares
      const wallY = cy + 170 * S, ground = h + 10;
      for (let i = 0; i < N; i++) {
        const x = cx - 420 * S + i * 190 * S + (i % 2) * 30 * S, fa = fallAt[i] !== undefined ? ease((t - fallAt[i]) / 1.2) : 0;
        const hh = (i === 2 ? 250 : 205 + (i % 2) * 15) * S, u0 = hh / 200;
        g.save(); g.translate(x, wallY + 40 * S); g.rotate(-fa * 0.9); g.translate(0, fa * hh * 0.85);
        g.beginPath();
        g.ellipse(0, -hh, 19 * S * u0, 12 * S * u0, 0, Math.PI, TAU); // helmet
        g.moveTo(14 * S * u0, -hh + 8 * S * u0); g.arc(0, -hh + 8 * S * u0, 14 * S * u0, 0, TAU); // head
        g.moveTo(-30 * S * u0, -hh + 30 * S * u0); g.lineTo(26 * S * u0, -hh + 26 * S * u0); g.lineTo(32 * S * u0, 0); g.lineTo(-34 * S * u0, 0); g.closePath(); // body
        g.strokeStyle = "rgba(210,215,220,.24)"; g.lineWidth = 3.2 * S; g.stroke(); // the rim first, so only its outer half shows
        g.fillStyle = "#06080a"; g.fill();
        // the rifle, aimed to the right, with a muzzle flash now and then (not after he falls)
        const ry = -hh + 34 * S * u0;
        g.strokeStyle = "#06080a"; g.lineWidth = 6 * S * u0;
        g.beginPath(); g.moveTo(-14 * S * u0, ry + 8 * S); g.lineTo(96 * S * u0, ry - 4 * S); g.stroke();
        g.strokeStyle = "#06080a"; g.lineWidth = 9 * S * u0; g.lineCap = "round";
        g.beginPath(); g.moveTo(20 * S * u0, -hh + 34 * S * u0); g.lineTo(50 * S * u0, ry + 2 * S); g.stroke(); // arm
        const shot = (t * 0.9 + i * 0.37) % 1;
        if (fa === 0 && shot < 0.08) {
          const mx = 100 * S * u0, my = ry - 4 * S, fl = g.createRadialGradient(mx, my, 0, mx, my, 44 * S);
          fl.addColorStop(0, "rgba(255,240,200,.95)"); fl.addColorStop(1, "rgba(255,170,80,0)");
          g.fillStyle = fl; g.beginPath(); g.arc(mx, my, 44 * S, 0, TAU); g.fill();
        }
        g.restore();
      }
      // the sandbag wall in front of them
      const bw = Math.max(70 * S, w / 18), bh = 34 * S;
      for (const [i, row, r] of bags) {
        const x = i * bw, y = wallY + 40 * S - row * bh * 0.82;
        g.fillStyle = rgba(mix([22, 24, 24], [42, 44, 42], r), 1);
        g.beginPath(); g.ellipse(x, y, bw * 0.54, bh * 0.55, 0, 0, TAU); g.fill();
        g.strokeStyle = "rgba(200,205,200,.08)"; g.lineWidth = 1.5 * S;
        g.beginPath(); g.ellipse(x, y - bh * 0.12, bw * 0.44, bh * 0.32, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      }
      g.fillStyle = "#060708"; g.fillRect(0, wallY + 54 * S, w, ground - wallY);
      // dust hanging in the air, barely moving
      for (const [dx, dy, db] of dust) { g.fillStyle = `rgba(210,210,200,${0.1 + 0.25 * db})`; g.fillRect(dx * w + s * 30 * S * (db - 0.5), dy * h - s * 20 * S, 2 * S, 2 * S); }
      g.restore();
      // drain the colour, a cold cast, and a slow pulse with the heartbeat
      g.save(); g.globalCompositeOperation = "saturation"; g.fillStyle = "rgba(128,128,128,.85)"; g.fillRect(0, 0, w, h); g.restore();
      g.fillStyle = "rgba(30,45,70,.12)"; g.fillRect(0, 0, w, h);
      // tracers, drawn after the colour is drained so they keep theirs: incoming from the right (red), outgoing
      // from the trench (pale yellow), moving slowly
      g.save(); g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
      g.lineCap = "round";
      for (const tr of tracers) {
        const k = (t - tr.at) * tr.sp * 0.45;
        if (k < 0 || k > 1) continue;
        const y0 = cy + (tr.inc ? -40 + tr.y0 * 140 : tr.y0 * 40) * S, y1 = cy + (tr.inc ? 60 + tr.y1 * 140 : -60 + tr.y1 * 120) * S;
        const x0 = tr.inc ? w + 40 : cx - 320 * S + tr.y0 * 760 * S, x1 = tr.inc ? -40 : w + 40;
        const hx = lerp(x0, x1, k), hy = lerp(y0, y1, k), bx = lerp(x0, x1, Math.max(0, k - 0.06)), by = lerp(y0, y1, Math.max(0, k - 0.06));
        g.strokeStyle = tr.inc ? "rgba(255,120,90,.85)" : "rgba(255,230,160,.85)"; g.lineWidth = 2.4 * S;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(hx, hy); g.stroke();
      }
      g.restore();
      const beat = (t - 0.05) % 1.05, pulse = Math.exp(-beat * 9) + 0.7 * Math.exp(-Math.max(0, beat - 0.27) * 9) * (beat > 0.27 ? 1 : 0);
      const vg = g.createRadialGradient(cx, cy, Math.min(w, h) * 0.25, cx, cy, Math.max(w, h) * 0.7);
      vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, `rgba(0,0,0,${0.35 + 0.3 * pulse})`);
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
      once("hb", "heartbeat");
      if (t > 3.7) {
        const a = clamp01((t - 3.7) / 0.5), ty = cy - 210 * S;
        titleBand(g, w, ty + 30 * S, 110 * S, a);
        bigText(g, w, ty, S, [[held ? "HELD" : "FALLEN", 64, held ? "rgba(255,178,56,A)" : "rgba(235,225,215,A)"], [line2, 24, "rgba(220,220,220,A)"]], a);
      }
      chrome(g, w, h, t, "FEED 01 // LAST POSITION");
      g.font = `${Math.max(11, Math.min(15, w / 90))}px ${MONO}`; g.fillStyle = "rgba(255,178,56,.8)"; g.textBaseline = "top"; g.textAlign = "right";
      g.fillText("x0.25", w - 18, frame(w, h).bar + 34); g.textAlign = "left";
      cutIn(g, w, h, t);
    }, { fadeOut: 0.6, from });
  }

  // ---------- the map is yours ----------
  function conquered({ map, keys, names, color, title = "THE MAP IS YOURS", from = 0 } = {}) {
    const COL = css(color, AMBER);
    const ks = map && map.shape && Array.isArray(keys) ? keys.filter((k) => { try { return !!map.shape(k); } catch { return false; } }) : [];
    const list = Array.isArray(names) ? names.filter((s) => s !== null && s !== undefined && s !== "").map(String) : [];
    if (!ks.length && !list.length) return Promise.resolve();
    // fill outward from the first country
    const o = XY(ks[0]) || [500, 260];
    const order = ks.slice().sort((a, b) => { const A = XY(a) || o, B = XY(b) || o; return Math.hypot(A[0] - o[0], A[1] - o[1]) - Math.hypot(B[0] - o[0], B[1] - o[1]); });
    const FILL = ks.length ? Math.min(6, Math.max(1.5, 1.2 + ks.length * 0.025)) : 0;
    const fills = order.map((k, i) => ({ k, at: 0.4 + (FILL * i) / Math.max(1, order.length), path: null }));
    const ROLL0 = ks.length ? Math.min(4, FILL * 0.6 + 0.8) : 0.5;
    const rows = Math.ceil(list.length / 2);
    const ROLL = Math.min(24 - 2.6 - ROLL0, Math.max(6, 5 + rows * 0.3));
    const END = ROLL0 + ROLL + 2.6;
    const pathOf = (f) => { if (!f.path) { try { f.path = new Path2D(map.shape(f.k).d); } catch { f.path = new Path2D(); } } return f.path; };
    // settled countries are drawn once into a layer; only the ones still flashing are drawn every frame
    let layer = null, lg = null, sig = "", done = 0;
    const FLASH = 0.45;
    let ticked = 0;
    const once = onceIn();
    return K.play("conquered", END, (g, t, w, h) => {
      const { bar, S } = frame(w, h), cx = w / 2, cy = h / 2;
      g.fillStyle = `rgba(4,4,8,${0.3 * clamp01(t / 0.6)})`; g.fillRect(0, 0, w, h);
      const m = ks.length ? mapMatrix(map) : null;
      if (m) {
        const r = Math.min(2, window.devicePixelRatio || 1), s2 = `${w}x${h}x${r}|${m.map((v) => v.toFixed(2)).join(",")}`;
        if (s2 !== sig) { // first frame, or the window changed: (re)build the layer
          sig = s2;
          layer = layer || document.createElement("canvas");
          layer.width = Math.round(w * r); layer.height = Math.round(h * r);
          lg = layer.getContext("2d"); lg.setTransform(r * m[0], r * m[1], r * m[2], r * m[3], r * m[4], r * m[5]);
          lg.fillStyle = COL; lg.globalAlpha = 0.82;
          for (let i = 0; i < done; i++) lg.fill(pathOf(fills[i]));
        }
        while (done < fills.length && t > fills[done].at + FLASH) { lg.fill(pathOf(fills[done])); done++; }
        g.drawImage(layer, 0, 0, w, h);
        // the ones filling now: a bright flash settling to the colour
        g.save(); g.transform(...m);
        const unit = Math.hypot(m[0], m[1]);
        for (let i = done; i < fills.length && t > fills[i].at; i++) {
          const f = (t - fills[i].at) / FLASH, p = pathOf(fills[i]);
          g.globalAlpha = 0.82; g.fillStyle = COL; g.fill(p);
          g.globalAlpha = 0.9 * (1 - f); g.fillStyle = "#fff4dc"; g.fill(p);
          g.globalAlpha = 1 - f; g.strokeStyle = "#fff4dc"; g.lineWidth = 2 / unit; g.stroke(p);
        }
        g.restore();
        if (t > 0.4 && t < 0.4 + FILL && t > ticked) { ticked = t + 0.22; snd("tick"); }
      }
      if (t > 0.3) once("fan", "fanfare");
      // the credits: a dark band down the middle, names rolling up in two columns under the title
      const u = t - ROLL0;
      if (u > 0) {
        const a = clamp01(u / 0.8), BW = Math.min(w - 40, 900 * S + 120), top = bar, bot = h - bar;
        const band = g.createLinearGradient(cx - BW / 2, 0, cx + BW / 2, 0);
        band.addColorStop(0, "rgba(0,0,0,0)"); band.addColorStop(0.15, `rgba(2,2,6,${0.88 * a})`); band.addColorStop(0.85, `rgba(2,2,6,${0.88 * a})`); band.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = band; g.fillRect(cx - BW / 2, top, BW, bot - top);
        const fs = Math.max(13, Math.round(22 * S)), rowH = fs * 1.55, tfs = Math.max(22, Math.round(46 * S));
        // the layout, from the top of the roll down: title, names, then THE END
        const titleH = tfs * 2.6, endGap = rowH * 4, contentH = titleH + rows * rowH + endGap;
        const startY = bot + 10, endY = cy - contentH; // THE END lands in the middle
        const y0 = lerp(startY, endY, clamp01(u / ROLL));
        g.save(); g.beginPath(); g.rect(0, top, w, bot - top); g.clip();
        const fade = (y) => clamp01((y - top) / (60 * S + 20)) * clamp01((bot - y) / (60 * S + 20));
        g.textBaseline = "middle";
        let y = y0 + tfs;
        if (y > top - tfs && y < bot + tfs) { g.font = `${tfs}px ${MONO}`; g.textAlign = "center"; g.fillStyle = `rgba(255,178,56,${fade(y)})`; g.fillText(String(title).toUpperCase(), cx, y); }
        y = y0 + titleH;
        const colW = BW / 2 - 50 * S - 20, gap = 22 * S;
        for (let r = 0; r < rows; r++, y += rowH) {
          if (y < top - rowH || y > bot + rowH) continue;
          const al = fade(y);
          if (al <= 0) continue;
          g.fillStyle = `rgba(235,230,220,${al})`;
          for (const [i, side] of [[r * 2, -1], [r * 2 + 1, 1]]) {
            if (i >= list.length) continue;
            const txt = list[i];
            let size = fs;
            g.font = `${size}px ${MONO}`;
            const tw = g.measureText(txt).width;
            if (tw > colW) { size = Math.max(9, Math.floor((fs * colW) / tw)); g.font = `${size}px ${MONO}`; }
            g.textAlign = side < 0 ? "right" : "left";
            g.fillText(txt, cx + side * gap, y);
          }
        }
        const ey = y0 + contentH;
        if (ey < bot + tfs) {
          g.font = `${tfs}px ${MONO}`; g.textAlign = "center"; g.fillStyle = `rgba(255,178,56,${clamp01(fade(ey) * 1.5)})`;
          g.fillText("THE END", cx, ey);
        }
        g.restore(); g.textAlign = "left";
      }
      chrome(g, w, h, t, "FEED 01 // WORLD");
      cutIn(g, w, h, t);
    }, { fadeOut: 1.0, from });
  }

  Object.assign(window.Cinema, { capitalFalls, crossing, lastStand, conquered });
})();
