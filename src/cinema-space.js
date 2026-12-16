// More cutscenes, in the style of cinema.js (which loads first and lends its pieces through Cinema.kit). Everything is
// drawn here; nothing is loaded.
//   Cinema.moonshot({ color, who }) - the secret research's win ending: a rocket lifts off at dawn, drops its first
//     stage in space, its lander comes down on the moon, and a small suited figure plants a flag in color (the player's
//     empire colour, any CSS colour) with the Earth in the sky. who: the player's name, or "" for you. About 15.8 s.
//   Cinema.contact({ map, keys }) - First Contact: an enormous craft comes down through the clouds over a city at dusk
//     and its shadow crosses the city; then a ship hovers over every capital on the real map (keys: country keys).
//     About 11.4 s.
//   Cinema.contactEnd({ won }) - how First Contact ends. won: the ships climb away trailing smoke and one breaks up.
//     Not won: beams come down on the city and the sky goes white-green. About 7.4 s.
// Each returns a promise that settles when the scene ends; a click or any key skips. Sounds added here: liftoff, hum.
(function () {
  if (!window.Cinema || !window.Cinema.kit) return;
  const K = window.Cinema.kit;
  const { play, chrome, cutIn, ease, easeIn, clamp01, lerp, mix, rgba, rng, snd, AMBER, starField, brackets, bigText, planetBits, planet } = K;
  const FONT = "ui-monospace, SFMono-Regular, Menlo, monospace";
  const TAU = Math.PI * 2;
  // sized to the strip between the 21:9 bars (1600 x 686 design units), like voidship
  const scale = (w, h) => Math.min(w / 1600, Math.min(h, (w * 9) / 21) / 686);
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const once = () => { const heard = {}; return (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } }; };

  // soft round puffs, drawn once into small canvases and stamped (much cheaper than a gradient per puff)
  const sprites = {};
  function sprite(col) {
    const key = col.join();
    if (sprites[key]) return sprites[key];
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d"), gr = x.createRadialGradient(24, 22, 3, 32, 32, 32);
    gr.addColorStop(0, rgba(mix(col, [255, 255, 255], 0.15), 1)); gr.addColorStop(0.6, rgba(col, 0.9)); gr.addColorStop(1, rgba(col, 0));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return (sprites[key] = c);
  }
  function stamp(g, spr, x, y, r, a, sy = 1) {
    if (r <= 0.5 || a <= 0.01) return;
    g.globalAlpha = Math.min(1, a);
    g.drawImage(spr, x - r, y - r * sy, 2 * r, 2 * r * sy);
    g.globalAlpha = 1;
  }
  // a small fire: a soft glow and a hot middle, added onto what is there
  function fireAt(g, spr, x, y, r, t) {
    const f = 0.8 + 0.2 * Math.sin(t * 23 + x);
    g.save(); g.globalCompositeOperation = "lighter";
    stamp(g, spr, x, y, r * 2.2 * f, 0.3); stamp(g, spr, x, y - r * 0.2, r * 0.8 * f, 0.85);
    g.restore();
  }
  // amber readout lines; size: font size in design units
  function hud(g, S, x, y, lines, { a = 1, size = 13, align = "left" } = {}) {
    const fs = Math.round(size * S + 5);
    g.font = `${fs}px ${FONT}`; g.textBaseline = "top"; g.textAlign = align;
    g.fillStyle = `rgba(255,178,56,${a})`;
    lines.forEach((ln, i) => { if (ln) g.fillText(ln, x, y + i * fs * 1.45); });
    g.textAlign = "left";
  }
  function ell(g, x, y, rx, ry, rot = 0) { g.beginPath(); g.ellipse(x, y, Math.max(1e-6, rx), Math.max(1e-6, ry), rot, 0, TAU); }

  // ---------- the moon shot: pieces ----------
  // a generic two-stage rocket. (x, y) is the base of the first stage, H its height, rot its turn (0: nose up).
  // part: "all", "lower" (first stage) or "upper" (second stage and nose). stripe: a band in the player's colour
  function rocket(g, x, y, H, rot, { part = "all", stripe = AMBER } = {}) {
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(H, H);
    const W1 = 0.085, W2 = 0.07, W3 = 0.078;
    const shade = g.createLinearGradient(-0.045, 0, 0.045, 0); // round look, lit from the right
    shade.addColorStop(0, "rgba(8,12,20,.62)"); shade.addColorStop(0.5, "rgba(8,12,20,.08)");
    shade.addColorStop(0.78, "rgba(255,246,230,.1)"); shade.addColorStop(1, "rgba(8,12,20,.3)");
    if (part !== "upper") {
      g.fillStyle = "#2a2d31"; // three engine bells
      for (const ex of [-0.026, 0, 0.026]) { g.beginPath(); g.moveTo(ex - 0.008, 0); g.lineTo(ex + 0.008, 0); g.lineTo(ex + 0.014, 0.03); g.lineTo(ex - 0.014, 0.03); g.closePath(); g.fill(); }
      g.fillStyle = "#2c3036"; // fins
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * W1 / 2, -0.12); g.lineTo(s * (W1 / 2 + 0.034), -0.01); g.lineTo(s * (W1 / 2 + 0.034), 0.012); g.lineTo(s * W1 / 2, 0.0); g.closePath(); g.fill(); }
      g.fillStyle = "#eceef0"; g.fillRect(-W1 / 2, -0.56, W1, 0.56);
      g.fillStyle = "#16181b"; g.fillRect(-W1 / 2, -0.05, W1, 0.05); g.fillRect(-W1 / 2, -0.29, W1, 0.022);
      g.fillStyle = AMBER; g.fillStyle = stripe; g.fillRect(-W1 / 2, -0.43, W1, 0.034);
      g.fillStyle = shade; g.fillRect(-W1 / 2, -0.56, W1, 0.56);
      g.fillStyle = "#1c1e22"; // interstage
      g.beginPath(); g.moveTo(-W1 / 2, -0.56); g.lineTo(W1 / 2, -0.56); g.lineTo(W2 / 2, -0.6); g.lineTo(-W2 / 2, -0.6); g.closePath(); g.fill();
    }
    if (part !== "lower") {
      if (part === "upper") { g.fillStyle = "#33363b"; g.beginPath(); g.moveTo(-0.01, -0.6); g.lineTo(0.01, -0.6); g.lineTo(0.02, -0.565); g.lineTo(-0.02, -0.565); g.closePath(); g.fill(); }
      g.fillStyle = "#eceef0"; g.fillRect(-W2 / 2, -0.8, W2, 0.2);
      g.fillStyle = "#16181b"; g.fillRect(-W2 / 2, -0.71, W2 / 2, 0.035); g.fillRect(0, -0.75, W2 / 2, 0.035);
      g.fillStyle = shade; g.fillRect(-W2 / 2, -0.8, W2, 0.2);
      const nose = new Path2D();
      nose.moveTo(-W2 / 2, -0.8); nose.lineTo(-W3 / 2, -0.815); nose.lineTo(-W3 / 2, -0.88);
      nose.quadraticCurveTo(-W3 / 2, -0.965, 0, -1); nose.quadraticCurveTo(W3 / 2, -0.965, W3 / 2, -0.88);
      nose.lineTo(W3 / 2, -0.815); nose.lineTo(W2 / 2, -0.8); nose.closePath();
      g.fillStyle = "#eceef0"; g.fill(nose); g.fillStyle = shade; g.fill(nose);
      g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 0.002; g.beginPath(); g.moveTo(-W3 / 2, -0.85); g.lineTo(W3 / 2, -0.85); g.stroke();
    }
    g.restore();
  }
  // an engine flame from (x, y), pointing along rot (0: down). wd: width at the nozzle, len: length. cold: a pale
  // vacuum flame instead of a fiery one
  function flame(g, x, y, wd, len, rot, t, { cold = false, a = 1 } = {}) {
    if (len <= 1 || a <= 0) return;
    g.save(); g.translate(x, y); g.rotate(rot);
    g.globalCompositeOperation = "lighter";
    const L = len * (1 + 0.07 * Math.sin(t * 53) + 0.05 * Math.sin(t * 31));
    const gl = g.createRadialGradient(0, L * 0.1, 0, 0, L * 0.1, L * 0.7);
    gl.addColorStop(0, cold ? `rgba(170,210,255,${0.35 * a})` : `rgba(255,190,110,${0.5 * a})`); gl.addColorStop(1, "rgba(255,150,80,0)");
    g.fillStyle = gl; g.fillRect(-L * 0.7, -L * 0.6, L * 1.4, L * 1.4);
    const gr = g.createLinearGradient(0, 0, 0, L);
    if (cold) { gr.addColorStop(0, `rgba(240,250,255,${a})`); gr.addColorStop(0.3, `rgba(150,200,255,${0.55 * a})`); gr.addColorStop(1, "rgba(80,140,255,0)"); }
    else { gr.addColorStop(0, `rgba(255,255,240,${a})`); gr.addColorStop(0.25, `rgba(255,215,120,${0.95 * a})`); gr.addColorStop(0.6, `rgba(255,130,45,${0.6 * a})`); gr.addColorStop(1, "rgba(255,80,20,0)"); }
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-wd / 2, 0); g.quadraticCurveTo(-wd * 0.8, L * 0.35, 0, L); g.quadraticCurveTo(wd * 0.8, L * 0.35, wd / 2, 0); g.closePath(); g.fill();
    g.fillStyle = `rgba(255,255,255,${0.8 * a})`;
    g.beginPath(); g.moveTo(-wd * 0.3, 0); g.quadraticCurveTo(-wd * 0.35, L * 0.15, 0, L * 0.38); g.quadraticCurveTo(wd * 0.35, L * 0.15, wd * 0.3, 0); g.closePath(); g.fill();
    g.restore();
  }
  // the service tower beside the pad: a lattice, (x, ground) the foot of its middle
  function tower(g, x, ground, H, W, S, t, arms = []) {
    g.strokeStyle = "#16191d"; g.lineWidth = Math.max(1, 2.2 * S);
    g.beginPath();
    g.moveTo(x - W / 2, ground); g.lineTo(x - W / 2, ground - H); g.moveTo(x + W / 2, ground); g.lineTo(x + W / 2, ground - H);
    for (let y = ground; y > ground - H + W * 0.5; y -= W) {
      g.moveTo(x - W / 2, y); g.lineTo(x + W / 2, y - W); g.moveTo(x + W / 2, y); g.lineTo(x - W / 2, y - W);
      g.moveTo(x - W / 2, y); g.lineTo(x + W / 2, y);
    }
    g.stroke();
    g.fillStyle = "#16191d";
    for (const [fy, len] of arms) g.fillRect(x + W / 2, ground - fy * H, len, 5 * S);
    g.fillRect(x - W / 2 - 3 * S, ground - H - 4 * S, W + 6 * S, 5 * S);
    g.fillStyle = `rgba(255,60,40,${Math.sin(t * 5) > 0 ? 1 : 0.25})`;
    g.beginPath(); g.arc(x, ground - H - 8 * S, 2.5 * S + 1, 0, TAU); g.fill();
  }
  // a generic lander: feet on (x, y), Wd its width across the legs. Lit from the left.
  function lander(g, x, y, Wd) {
    g.save(); g.translate(x, y); g.scale(Wd, Wd);
    g.lineCap = "round";
    g.strokeStyle = "#7f848c"; g.lineWidth = 0.022;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(s * 0.28, -0.34); g.lineTo(s * 0.47, -0.01); g.stroke();
      g.beginPath(); g.moveTo(s * 0.22, -0.2); g.lineTo(s * 0.43, -0.04); g.stroke();
    }
    g.fillStyle = "#a4a9b0";
    for (const s of [-1, 1]) { ell(g, s * 0.48, -0.006, 0.06, 0.016); g.fill(); }
    // descent stage: a wide box with cut corners
    const body = g.createLinearGradient(-0.32, 0, 0.32, 0);
    body.addColorStop(0, "#d2d5d9"); body.addColorStop(0.55, "#9a9fa6"); body.addColorStop(1, "#4f545b");
    g.fillStyle = body;
    g.beginPath(); g.moveTo(-0.28, -0.42); g.lineTo(0.28, -0.42); g.lineTo(0.32, -0.38); g.lineTo(0.32, -0.22); g.lineTo(0.28, -0.18);
    g.lineTo(-0.28, -0.18); g.lineTo(-0.32, -0.22); g.lineTo(-0.32, -0.38); g.closePath(); g.fill();
    g.strokeStyle = "rgba(30,32,36,.45)"; g.lineWidth = 0.006;
    for (const px of [-0.16, 0, 0.16]) { g.beginPath(); g.moveTo(px, -0.42); g.lineTo(px, -0.18); g.stroke(); }
    g.fillStyle = "#3a3d42"; g.fillRect(-0.3, -0.215, 0.6, 0.03);
    g.fillStyle = "#2b2e33"; // engine bell
    g.beginPath(); g.moveTo(-0.04, -0.18); g.lineTo(0.04, -0.18); g.lineTo(0.07, -0.1); g.lineTo(-0.07, -0.1); g.closePath(); g.fill();
    // front leg, in front of the body
    g.strokeStyle = "#8d929a"; g.lineWidth = 0.024;
    g.beginPath(); g.moveTo(0.02, -0.2); g.lineTo(0.03, -0.01); g.stroke();
    g.fillStyle = "#b4b9c0"; ell(g, 0.03, -0.004, 0.065, 0.017); g.fill();
    // the cabin on top
    const cab = g.createLinearGradient(-0.24, 0, 0.22, 0);
    cab.addColorStop(0, "#f1f2f4"); cab.addColorStop(0.6, "#c6cad0"); cab.addColorStop(1, "#7b8088");
    g.fillStyle = cab;
    g.beginPath(); g.moveTo(-0.2, -0.42); g.lineTo(-0.25, -0.52); g.lineTo(-0.17, -0.66); g.lineTo(0.12, -0.68); g.lineTo(0.22, -0.56); g.lineTo(0.2, -0.42); g.closePath(); g.fill();
    g.fillStyle = "#14181d";
    g.beginPath(); g.moveTo(-0.15, -0.61); g.lineTo(-0.04, -0.62); g.lineTo(-0.04, -0.54); g.lineTo(-0.17, -0.54); g.closePath(); g.fill();
    g.fillStyle = "rgba(160,200,230,.35)"; g.fillRect(-0.13, -0.6, 0.05, 0.012);
    g.fillStyle = "#5d626a"; for (const s of [-1, 1]) g.fillRect(s * 0.235 - 0.02, -0.6, 0.04, 0.035);
    g.strokeStyle = "#9aa0a7"; g.lineWidth = 0.01;
    g.beginPath(); g.moveTo(0.06, -0.68); g.lineTo(0.1, -0.79); g.stroke();
    g.fillStyle = "#d9dce0"; g.beginPath(); g.ellipse(0.11, -0.81, 0.065, 0.022, -0.35, Math.PI, TAU); g.fill();
    g.restore();
  }
  // a small suited figure, feet on (x, y), Hf tall, facing right. hand: where its near hand is ([x, y] in figure
  // heights from the feet); salute 0-1 raises that hand high
  function figure(g, x, y, Hf, { hand = [0.35, -0.55], salute = 0 } = {}) {
    g.save(); g.translate(x, y); g.scale(Hf, Hf);
    g.lineCap = "round"; g.lineJoin = "round";
    const suit = "#e2e4e7", dim = "#a3a8ae";
    g.fillStyle = "#b3b7bd"; g.fillRect(-0.31, -0.81, 0.17, 0.38); // backpack
    g.strokeStyle = dim; g.lineWidth = 0.1; // far arm
    g.beginPath(); g.moveTo(-0.1, -0.73); g.lineTo(-0.16, -0.53); g.lineTo(-0.12, -0.41); g.stroke();
    g.lineWidth = 0.13; // legs
    g.beginPath(); g.moveTo(-0.06, -0.44); g.lineTo(-0.1, -0.22); g.lineTo(-0.13, -0.04); g.stroke();
    g.strokeStyle = suit;
    g.beginPath(); g.moveTo(0.05, -0.44); g.lineTo(0.08, -0.22); g.lineTo(0.1, -0.04); g.stroke();
    g.strokeStyle = "#7b8086"; g.lineWidth = 0.1;
    g.beginPath(); g.moveTo(-0.17, -0.03); g.lineTo(-0.08, -0.03); g.moveTo(0.07, -0.03); g.lineTo(0.17, -0.03); g.stroke();
    g.fillStyle = suit; // torso
    g.beginPath();
    if (g.roundRect) g.roundRect(-0.18, -0.83, 0.34, 0.43, 0.07); else g.rect(-0.18, -0.83, 0.34, 0.43);
    g.fill();
    const sh = g.createLinearGradient(-0.18, 0, 0.16, 0);
    sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(20,24,30,.3)");
    g.fillStyle = sh; g.fill();
    g.fillStyle = "#8c9198"; g.fillRect(-0.03, -0.71, 0.14, 0.09);
    g.fillStyle = "#d24a3a"; g.fillRect(0.0, -0.69, 0.025, 0.02);
    g.fillStyle = "#4a8fd0"; g.fillRect(0.05, -0.69, 0.025, 0.02);
    g.fillStyle = suit; g.beginPath(); g.arc(0, -0.91, 0.135, 0, TAU); g.fill(); // helmet
    const vz = g.createLinearGradient(0, -0.98, 0.08, -0.84);
    vz.addColorStop(0, "#e9b04a"); vz.addColorStop(1, "#5e3a10");
    g.fillStyle = vz; ell(g, 0.052, -0.905, 0.088, 0.078); g.fill();
    g.strokeStyle = "rgba(255,255,255,.65)"; g.lineWidth = 0.014;
    g.beginPath(); g.arc(0.06, -0.91, 0.05, -2.4, -1.5); g.stroke();
    // near arm: shoulder, elbow, hand
    const s0 = [0.1, -0.74], tgt = [lerp(hand[0], 0.3, salute), lerp(hand[1], -1.16, salute)];
    const dx = tgt[0] - s0[0], dy = tgt[1] - s0[1], L = Math.max(0.001, Math.hypot(dx, dy));
    const bend = Math.sqrt(Math.max(0, 0.27 * 0.27 - (L / 2) * (L / 2)));
    let px = -dy / L, py = dx / L;
    if (px + py < 0) { px = -px; py = -py; }
    const el = [(s0[0] + tgt[0]) / 2 + px * bend, (s0[1] + tgt[1]) / 2 + py * bend];
    g.strokeStyle = suit; g.lineWidth = 0.1;
    g.beginPath(); g.moveTo(s0[0], s0[1]); g.lineTo(el[0], el[1]); g.lineTo(tgt[0], tgt[1]); g.stroke();
    g.fillStyle = "#c2c6cb"; g.beginPath(); g.arc(tgt[0], tgt[1], 0.05, 0, TAU); g.fill();
    g.restore();
  }
  // the flag: hangs from a bar at the top of the pole (no wind up there). (x, y): top of the pole, fw x fh its size
  function flagCloth(g, x, y, rot, fw, fh, col, S) {
    if (fw < 1) return;
    g.save(); g.translate(x, y); g.rotate(rot);
    const p = new Path2D();
    p.moveTo(0, 0); p.lineTo(fw, 0);
    for (let i = 0; i <= 8; i++) { const f = 1 - i / 8; p.lineTo(fw * f, fh + Math.sin(f * 9 + 1) * 2.5 * S); }
    p.closePath();
    g.fillStyle = AMBER; g.fillStyle = col; g.fill(p);
    const fold = g.createLinearGradient(0, 0, fw, 0);
    fold.addColorStop(0, "rgba(0,0,0,.28)"); fold.addColorStop(0.3, "rgba(255,255,255,.12)"); fold.addColorStop(0.52, "rgba(0,0,0,.22)");
    fold.addColorStop(0.78, "rgba(255,255,255,.1)"); fold.addColorStop(1, "rgba(0,0,0,.3)");
    g.fillStyle = fold; g.fill(p);
    g.strokeStyle = "#d8dadc"; g.lineWidth = Math.max(1, 2.4 * S);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(fw + 2 * S, 0); g.stroke();
    g.restore();
  }
  // grey ground with craters from the horizon (hy) down
  function moonGround(g, w, h, S, hy, craters, ridge, rocks) {
    const cx = w / 2, bottom = h / 2 + 360 * S;
    g.fillStyle = "#45474c";
    g.beginPath(); g.moveTo(0, hy + 2);
    ridge.forEach((r, i) => g.lineTo((i / (ridge.length - 1)) * w, hy - (3 + r * 20) * S * (0.6 + 0.4 * Math.sin(i * 0.7))));
    g.lineTo(w, hy + 2); g.closePath(); g.fill();
    const gr = g.createLinearGradient(0, hy, 0, bottom);
    gr.addColorStop(0, "#6f7176"); gr.addColorStop(0.3, "#999b9f"); gr.addColorStop(1, "#5a5c60");
    g.fillStyle = gr; g.fillRect(0, hy, w, h - hy);
    for (const c of craters) {
      const y = hy + Math.pow(c.d, 1.7) * (bottom - hy), k = 0.15 + c.d;
      const x = cx + (c.x - 0.5) * 2000 * S, r = (10 + 70 * c.r * c.r) * S * k, ry = r * (0.14 + 0.22 * c.d);
      g.fillStyle = "rgba(38,39,43,.5)"; ell(g, x, y, r, ry); g.fill();
      g.fillStyle = "rgba(150,152,156,.55)"; ell(g, x + r * 0.12, y + ry * 0.2, r * 0.84, ry * 0.72); g.fill();
      g.strokeStyle = "rgba(210,212,216,.25)"; g.lineWidth = Math.max(1, 1.4 * S * k);
      g.beginPath(); g.ellipse(x, y, r, ry, 0, 0.2, Math.PI - 0.2); g.stroke();
    }
    for (const [rx, rd, rs] of rocks) {
      const y = hy + Math.pow(rd, 1.5) * (bottom - hy), s = (1 + rs * 4) * S * (0.3 + rd);
      const x = cx + (rx - 0.5) * 2000 * S;
      g.fillStyle = "rgba(30,31,34,.6)"; g.fillRect(x + s * 0.4, y - s * 0.2, s * 1.6, s * 0.5);
      g.fillStyle = "#b0b2b6"; g.fillRect(x, y - s, s, s);
    }
  }

  // ---------- Cinema.moonshot ----------
  function moonshot({ color = "", who = "", from = 0 } = {}) {
    const col = typeof color === "string" && color.trim() ? color.trim() : AMBER;
    const sub = who ? `${who} got there first` : "You got there first";
    const T1 = 3.4, T2 = 6.6, T3 = 9.0, T4 = 11.8, END = 15.8;
    const R = rng(41);
    const stars = Array.from({ length: 260 }, () => [R(), R(), R()]);
    const steam = Array.from({ length: 14 }, () => ({ y: 0.06 + R() * 0.5, side: R() < 0.5 ? -1 : 1, ph: R(), v: 0.6 + R() * 0.8 }));
    const cloud = Array.from({ length: 90 }, () => ({ side: R() < 0.5 ? -1 : 1, up: R() < 0.2, h: R(), v: 0.35 + R() * 0.9, at: R() * 1.6, s: 0.6 + R() * 0.9, k: R() }));
    const sepPuffs = Array.from({ length: 18 }, () => ({ a: R() * TAU, v: 0.4 + R(), s: 0.5 + R() }));
    const dust = Array.from({ length: 120 }, () => ({ side: R() < 0.5 ? -1 : 1, v: 0.4 + R(), at: R(), lift: R(), s: 0.5 + R() }));
    const craters = Array.from({ length: 34 }, () => ({ x: R(), d: 0.04 + R() * 0.96, r: R() }));
    const ridge = Array.from({ length: 26 }, () => R());
    const rocks = Array.from({ length: 50 }, () => [R(), R(), R()]);
    const steps = Array.from({ length: 12 }, () => R());
    const P = planetBits(12);
    const sGrey = sprite([168, 166, 168]), sShade = sprite([110, 108, 112]), sLit = sprite([255, 170, 90]), sWhite = sprite([235, 238, 242]), sDust = sprite([196, 196, 200]);
    const hear = once();
    return play("moon", END, (g, t, w, h) => {
      const S = scale(w, h), cx = w / 2, cy = h / 2;
      // ---- 1. the pad at dawn, counting down ----
      if (t < T1) {
        const ground = cy + 215 * S;
        const sky = g.createLinearGradient(0, cy - 343 * S, 0, ground);
        sky.addColorStop(0, "#0a1426"); sky.addColorStop(0.45, "#2c3b5c"); sky.addColorStop(0.82, "#b0705a"); sky.addColorStop(1, "#f0b878");
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        g.globalAlpha = 0.5; starField(g, w, cy - 120 * S, stars.slice(0, 90)); g.globalAlpha = 1;
        const sun = g.createRadialGradient(cx + 430 * S, ground, 0, cx + 430 * S, ground, 460 * S);
        sun.addColorStop(0, "rgba(255,232,175,.9)"); sun.addColorStop(0.22, "rgba(255,180,110,.35)"); sun.addColorStop(1, "rgba(255,150,90,0)");
        g.fillStyle = sun; g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(255,196,150,.16)";
        for (const [ox, oy, rw] of [[-420, -70, 260], [160, -40, 320], [520, -95, 200], [-80, -120, 180]]) { ell(g, cx + ox * S, ground + oy * S, rw * S, 5 * S); g.fill(); }
        // flat ground, a far shore and still water catching the sky
        g.fillStyle = "#0b0d10"; g.fillRect(0, ground, w, h - ground);
        g.fillStyle = "rgba(240,180,120,.14)"; g.fillRect(0, ground + 22 * S, w, 5 * S); g.fillRect(0, ground + 40 * S, w, 2 * S);
        g.fillStyle = "#0b0d10";
        g.beginPath(); g.moveTo(0, ground);
        for (let i = 0; i <= 30; i++) g.lineTo((i / 30) * w, ground - (2 + ((i * 7) % 5)) * S);
        g.lineTo(w, ground); g.closePath(); g.fill();
        const rx = cx - 150 * S, H = 390 * S, base = ground - 18 * S;
        tower(g, rx - 64 * S, base, H * 1.1, 30 * S, S, t, [[0.62, 40 * S], [0.86, 42 * S]]);
        g.fillStyle = "#14171b"; g.fillRect(rx - 110 * S, base, 220 * S, 18 * S);
        rocket(g, rx, base, H, 0, { stripe: col });
        for (const s of steam) { // vapour boiling off the tanks
          const k = (t * 0.3 * s.v + s.ph) % 1;
          stamp(g, sWhite, rx + s.side * (H * 0.045 + k * 50 * S), base - s.y * H + k * 30 * S, (6 + k * 22) * S, 0.35 * (1 - k));
        }
        if (t > 2.75) { // ignition
          const f = clamp01((t - 2.75) / 0.5);
          flame(g, rx, base + 0.03 * H, H * 0.08, H * 0.22 * f, 0, t);
          for (const c of cloud) {
            const a = (t - 2.75) - c.at * 0.4; if (a <= 0) continue;
            stamp(g, sGrey, rx + c.side * (20 + c.v * 260 * ease(a / 1.6)) * S, base + 4 * S - c.h * 30 * S, (20 + 40 * c.s) * S * (0.4 + a), 0.85);
          }
        }
        // the countdown
        const n = Math.max(0, 5 - Math.floor(t / 0.55));
        hear("c" + n, "tick");
        const hx = cx + 250 * S, hy = cy - 210 * S;
        hud(g, S, hx, hy, ["COUNTDOWN"]);
        const big = t > 2.75 ? (Math.floor(t * 6) % 2 ? "IGNITION" : "") : `T-00:0${n}`;
        hud(g, S, hx, hy + 26 * S, [big], { size: 44 });
        hud(g, S, hx, hy + 100 * S, [t > 0.5 ? "FUEL      GO" : "", t > 1.1 ? "GUIDANCE  GO" : "", t > 1.7 ? "RANGE     GO" : "", t > 2.3 ? "WEATHER   GO" : ""]);
        if (t > 2.75) hear("lift", "liftoff");
        chrome(g, w, h, t, "FEED 01 // LAUNCH PAD");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. liftoff: flame and a huge cloud of smoke ----
      if (t < T2) {
        const u = t - T1, uu = u + 0.65; // uu: seconds since ignition
        const shake = (2 + 6 * clamp01(u / 1.0)) * S * (1 - 0.6 * clamp01((u - 2) / 1.2));
        g.save(); g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        const lift = easeIn(clamp01((u - 0.35) / 2.85)) * 820 * S, cam = lift * 0.78; // the camera tilts up after it
        const ground = cy + 235 * S + cam, rx = cx + 60 * S, H = 440 * S, base = ground - 22 * S - lift;
        const sky = g.createLinearGradient(0, ground - 900 * S, 0, ground);
        sky.addColorStop(0, "#0e1a30"); sky.addColorStop(0.5, "#34446a"); sky.addColorStop(0.85, "#b8775c"); sky.addColorStop(1, "#f2bd7c");
        g.fillStyle = sky; g.fillRect(-20, -20, w + 40, h + 40);
        const sun = g.createRadialGradient(cx + 560 * S, ground, 0, cx + 560 * S, ground, 520 * S);
        sun.addColorStop(0, "rgba(255,232,175,.9)"); sun.addColorStop(0.22, "rgba(255,180,110,.3)"); sun.addColorStop(1, "rgba(255,150,90,0)");
        g.fillStyle = sun; g.fillRect(-20, -20, w + 40, h + 40);
        g.fillStyle = "#0b0d10"; g.fillRect(-20, ground, w + 40, h + 40);
        tower(g, rx - 110 * S, ground - 22 * S, H * 1.12, 34 * S, S, t);
        g.fillStyle = "#14171b"; g.fillRect(rx - 150 * S, ground - 22 * S, 300 * S, 22 * S);
        const fire = clamp01(1 - lift / (420 * S)); // how close the flame still is to the ground
        if (lift > 0) for (let i = 0; i < 28; i++) { // the exhaust column under the rocket
          const f = i / 27, yy = lerp(base + H * 0.3, ground - 30 * S, f);
          if (yy > h + 150 * S) continue;
          stamp(g, f < 0.5 ? sGrey : sShade, rx + Math.sin(i * 1.7 + u * 2) * 14 * S * f, yy, (20 + 130 * f) * S, 0.6 * clamp01((yy - base) / (H * 0.4)));
        }
        const puffs = (front) => { // the cloud, rolling out from the pad
          for (const c of cloud) {
            if ((c.up || c.k < 0.5) === front) continue;
            const a = uu - c.at; if (a <= 0) continue;
            let x, y;
            if (c.up) { x = rx + c.side * (40 + c.v * 80) * S * ease(a / 2); y = ground - 30 * S - (40 + c.v * 130) * S * ease(a / 1.8); }
            else { x = rx + c.side * (60 + 780 * c.v) * S * ease(a / 2.6); y = ground - 20 * S - (6 + c.h * 60) * S * ease(a / 2) - a * 8 * S * c.k; }
            const r = (34 + 70 * c.s) * S * (0.35 + 0.8 * ease(a / 2.2));
            stamp(g, c.k < 0.3 ? sShade : sGrey, x, y, r, 0.92);
            stamp(g, sLit, x, y + r * 0.15, r * 0.8, fire * clamp01(1 - Math.abs(x - rx) / (520 * S)) * 0.55);
          }
        };
        puffs(false);
        flame(g, rx, base + 0.03 * H, H * 0.085, H * (0.3 + 0.12 * clamp01(u / 1.5)), 0, t);
        rocket(g, rx, base, H, 0, { stripe: col });
        puffs(true);
        if (fire > 0) { // the flame's light on top of the smoke
          const gl = g.createRadialGradient(rx, ground - 30 * S, 0, rx, ground - 30 * S, 380 * S);
          gl.addColorStop(0, `rgba(255,200,120,${0.45 * fire})`); gl.addColorStop(1, "rgba(255,140,60,0)");
          g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gl; g.fillRect(-20, -20, w + 40, h + 40); g.restore();
        }
        g.restore();
        const bar = Math.max(0, (h - (w * 9) / 21) / 2);
        hud(g, S, 18, bar + 44, ["LIFTOFF", `ALT ${(lift / S * 0.0026).toFixed(2)} KM`, `VEL ${Math.round(lift / S * 0.31)} M/S`]);
        chrome(g, w, h, t, "FEED 02 // LIFTOFF");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 3. stage separation, high above the Earth ----
      if (t < T3) {
        const u = t - T2;
        g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
        starField(g, w, h, stars, u * 30);
        const PR = 1700 * S, pcx = cx + 200 * S, pcy = cy + 1980 * S;
        const air = g.createRadialGradient(pcx, pcy, PR * 0.985, pcx, pcy, PR * 1.05);
        air.addColorStop(0, "rgba(120,180,255,.6)"); air.addColorStop(1, "rgba(120,180,255,0)");
        g.fillStyle = air; g.beginPath(); g.arc(pcx, pcy, PR * 1.05, 0, TAU); g.fill();
        const sea = g.createLinearGradient(0, pcy - PR, 0, pcy - PR + 360 * S);
        sea.addColorStop(0, "#2a5f92"); sea.addColorStop(1, "#071a2e");
        g.fillStyle = sea; g.beginPath(); g.arc(pcx, pcy, PR, 0, TAU); g.fill();
        g.save(); g.beginPath(); g.arc(pcx, pcy, PR, 0, TAU); g.clip();
        g.fillStyle = "rgba(235,240,250,.22)";
        for (const [ox, oy, rw] of [[-500, 40, 220], [-120, 70, 300], [260, 30, 180], [540, 90, 260], [-760, 120, 200]]) { ell(g, cx + ox * S - u * 14 * S, pcy - PR + oy * S, rw * S, 10 * S, -0.05); g.fill(); }
        g.restore();
        const a = -0.2, rot = a + Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a);
        const H = 620 * S, bx = cx - 40 * S - dx * H * 0.55, by = cy - 30 * S - dy * H * 0.55;
        const sep = Math.max(0, u - 0.6), back = sep * (40 + 70 * sep) * S;
        const fwd = u > 1.0 ? easeIn((u - 1.0) / 1.4) * 260 * S : 0;
        if (u < 0.6) {
          flame(g, bx, by, H * 0.085, H * 0.3, rot, t, { a: 1 - clamp01((u - 0.45) / 0.15) });
          rocket(g, bx, by, H, rot, { stripe: col });
        } else {
          const ix = bx + dx * H * 0.58, iy = by + dy * H * 0.58; // the interstage, where they part
          for (const p of sepPuffs) {
            const k = clamp01((u - 0.6) / 1.3);
            stamp(g, sWhite, ix + Math.cos(p.a) * p.v * 120 * S * ease(k) - dx * back * 0.5, iy + Math.sin(p.a) * p.v * 120 * S * ease(k), (12 + 44 * p.s * k) * S, 0.3 * (1 - k));
          }
          rocket(g, bx - dx * back, by - dy * back + sep * 12 * S, H, rot - sep * 0.3, { part: "lower", stripe: col });
          const ux = bx + dx * fwd, uy = by + dy * fwd;
          if (u > 1.0) flame(g, ux + dx * H * 0.565, uy + dy * H * 0.565, H * 0.035, H * 0.2 * clamp01((u - 1.0) / 0.25), rot, t, { cold: true });
          rocket(g, ux, uy, H, rot, { part: "upper", stripe: col });
          if (u > 0.6) hear("sep", "beep");
        }
        hud(g, S, cx + 380 * S, cy - 250 * S, [u > 0.45 ? "STAGE 1 CUTOFF" : "STAGE 1", u > 0.6 ? "STAGE SEP" : "", u > 1.0 ? "STAGE 2 IGNITION" : "", "", `VEL ${(2.2 + u * 0.9).toFixed(2)} KM/S`]);
        chrome(g, w, h, t, "FEED 03 // STAGING");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 4. the lander comes down, kicking up dust ----
      if (t < T4) {
        const u = t - T3, cut = 2.25;
        g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
        g.globalAlpha = 0.6; starField(g, w, h, stars, 0); g.globalAlpha = 1;
        const hy = cy - 70 * S;
        moonGround(g, w, h, S, hy, craters, ridge, rocks);
        const gy = cy + 200 * S, lx = cx + 30 * S, LW = 230 * S;
        const alt = (1 - ease(u / 2.2)) * 520 * S, near = clamp01(1 - alt / (300 * S));
        g.fillStyle = `rgba(14,14,16,${0.2 + 0.45 * near})`; // its shadow
        ell(g, lx + 70 * S + alt * 0.35, gy + 3 * S, LW * (0.35 + 0.2 * near), LW * 0.05); g.fill();
        const settle = u > cut ? clamp01(1 - (u - cut) / 1.2) : 1;
        if (u > 0.4) { // a flat sheet of dust under it, then the spray
          stamp(g, sDust, lx, gy - 6 * S, (140 + 300 * near) * S, 0.7 * near * settle, 0.25);
          for (const d of dust) {
            const born = 0.45 + d.at * (cut - 0.45), a = u - born;
            if (a <= 0) continue;
            const dist = (30 + 640 * d.v * (1 - Math.exp(-a * 1.5))) * S;
            stamp(g, sDust, lx + d.side * dist, gy - (4 + d.lift * 40 * a) * S, (16 + 36 * d.s) * S * (0.5 + a * 0.8), 0.75 * clamp01(1 - a / 2.4) * settle, 0.5);
          }
        }
        const fy = gy - alt;
        if (u < cut) flame(g, lx, fy - LW * 0.1, LW * 0.12, LW * 0.3, 0, t, { cold: true, a: 0.55 });
        lander(g, lx, fy, LW);
        const altM = Math.round((alt / S) * 0.25);
        hud(g, S, cx + 380 * S, cy - 250 * S, [u < cut ? "DESCENT" : "CONTACT", `ALT ${String(altM).padStart(4, "0")} M`, u < cut ? `RATE ${(3 * (1 - u / 2.2) + 0.4).toFixed(1)} M/S` : "ENGINE STOP"]);
        if (u > 2.2) hear("touch", "beep");
        chrome(g, w, h, t, "FEED 04 // DESCENT");
        cutIn(g, w, h, u);
        return;
      }
      // ---- 5. on the surface: the flag goes in, the Earth in the black sky ----
      const u = t - T4;
      g.fillStyle = "#010103"; g.fillRect(0, 0, w, h);
      g.save();
      const z = 1 + 0.035 * ease(u / 4);
      g.translate(cx, cy); g.scale(z, z); g.translate(-cx, -cy);
      starField(g, w, h, stars, 0);
      planet(g, cx - 500 * S, cy - 170 * S, 66 * S, P);
      const hy = cy - 30 * S;
      moonGround(g, w, h, S, hy, craters, ridge, rocks);
      const lx = cx + 380 * S, ly = cy + 70 * S, LW = 150 * S;
      g.fillStyle = "rgba(14,14,16,.5)"; ell(g, lx + 95 * S, ly - 6 * S, LW * 0.5, LW * 0.06, -0.1); g.fill();
      lander(g, lx, ly, LW);
      g.fillStyle = "rgba(50,51,55,.35)"; // footprints from the lander
      steps.forEach((r, i) => { const f = i / (steps.length - 1); ell(g, lerp(lx - 40 * S, cx - 20 * S, f) + (i % 2 ? 7 : -7) * S, lerp(ly + 12 * S, cy + 196 * S, f * f), (2.5 + 3.5 * f) * S, (1 + 1.5 * f) * S); g.fill(); });
      const fx = cx + 30 * S, fgy = cy + 200 * S, poleH = 220 * S;
      const plant = ease((u - 0.2) / 0.7), tilt = 0.3 * (1 - plant), sink = 38 * S * (1 - plant);
      const top = [fx + Math.sin(tilt) * poleH, fgy - sink - Math.cos(tilt) * poleH];
      const unf = ease((u - 0.95) / 0.8);
      g.fillStyle = "rgba(14,14,16,.45)"; // long shadows away from the low sun
      g.beginPath(); g.moveTo(fx, fgy); g.lineTo(fx + 170 * S * plant, fgy - 26 * S * plant); g.lineTo(fx + 172 * S * plant, fgy - 22 * S * plant); g.lineTo(fx + 2 * S, fgy + 1 * S); g.closePath(); g.fill();
      if (unf > 0) { g.beginPath(); g.moveTo(fx + 170 * S, fgy - 26 * S); g.lineTo(fx + (170 + 100 * unf) * S, fgy - 41 * S); g.lineTo(fx + (150 + 100 * unf) * S, fgy - 30 * S); g.lineTo(fx + 135 * S, fgy - 16 * S); g.closePath(); g.fill(); }
      const figX = cx - 52 * S, figY = fgy + 4 * S, Hf = 150 * S;
      g.beginPath(); g.ellipse(figX + 95 * S, figY - 14 * S, 95 * S, 11 * S, -0.16, 0, TAU); g.fill();
      flagCloth(g, top[0], top[1] + 2 * S, tilt, 132 * S * unf, 82 * S, col, S);
      g.strokeStyle = "#d8dadc"; g.lineWidth = Math.max(1.5, 3.4 * S); g.lineCap = "round";
      g.beginPath(); g.moveTo(fx, fgy - sink); g.lineTo(top[0], top[1]); g.stroke();
      const grip = [lerp(fx, top[0], 0.42), lerp(fgy - sink, top[1], 0.42)];
      const salute = ease((u - 2.2) / 0.45);
      figure(g, figX, figY, Hf, { hand: [(grip[0] - figX) / Hf, (grip[1] - figY) / Hf], salute });
      g.restore();
      if (u > 1.2) hear("flag", "held");
      if (u > 1.9) bigText(g, w, cy - 255 * S, S, [["ON THE MOON", 52, "rgba(255,178,56,A)"], [sub, 24, "rgba(220,235,255,A)"]], clamp01((u - 1.9) / 0.6));
      chrome(g, w, h, t, "FEED 05 // SURFACE");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.8, from });
  }

  // ---------- First Contact: pieces ----------
  // the visitors' craft, seen from below: a dark flat lens with slow rings of light under it. (x, y) its middle,
  // D its width; glow 0-1; tint: the rings' colour
  function craft(g, x, y, D, t, { glow = 1, tint = [190, 235, 255], tilt = 0 } = {}) {
    if (D < 2) return;
    const rx = D / 2, k = 0.26; // squash: how flat the underside looks from down here
    g.save(); g.translate(x, y); g.rotate(tilt);
    g.fillStyle = "#050609"; ell(g, 0, -rx * k * 0.35, rx * 0.97, rx * k * 0.85); g.fill(); // the upper hull's edge
    g.scale(1, k);
    const ug = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    ug.addColorStop(0, rgba(mix([26, 32, 40], tint, 0.3 * glow), 1)); ug.addColorStop(0.55, "#12151a"); ug.addColorStop(1, "#08090c");
    g.fillStyle = ug; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill();
    g.strokeStyle = "rgba(255,160,110,.3)"; g.lineWidth = rx * 0.012; // the low sun catching the near rim
    g.beginPath(); g.arc(0, 0, rx * 0.995, 0.15, Math.PI - 0.15); g.stroke();
    g.strokeStyle = "rgba(120,130,145,.12)"; g.lineWidth = rx * 0.006; // plates between the rings
    g.beginPath();
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; g.moveTo(Math.cos(a) * rx * 0.36, Math.sin(a) * rx * 0.36); g.lineTo(Math.cos(a) * rx * 0.95, Math.sin(a) * rx * 0.95); }
    g.stroke();
    if (glow > 0) {
      g.globalCompositeOperation = "lighter";
      [0.88, 0.7, 0.52, 0.34].forEach((f, i) => { // rings of segmented light, turning slowly, every other one the other way
        const rr = rx * f, a = glow * (0.55 + 0.3 * Math.sin(t * 1.4 + i * 1.3));
        g.setLineDash([rr * 0.2, rr * 0.08]); g.lineDashOffset = t * rr * 0.05 * (i % 2 ? -1 : 1);
        g.strokeStyle = rgba(tint, a * 0.25); g.lineWidth = rx * 0.03; g.beginPath(); g.arc(0, 0, rr, 0, TAU); g.stroke();
        g.strokeStyle = rgba(mix(tint, [255, 255, 255], 0.5), a); g.lineWidth = rx * 0.007; g.beginPath(); g.arc(0, 0, rr, 0, TAU); g.stroke();
      });
      g.setLineDash([]);
      const core = g.createRadialGradient(0, 0, 0, 0, 0, rx * 0.26);
      const p = 0.75 + 0.25 * Math.sin(t * 2.1);
      core.addColorStop(0, rgba(mix(tint, [255, 255, 255], 0.7), glow * p)); core.addColorStop(0.35, rgba(tint, 0.45 * glow * p)); core.addColorStop(1, rgba(tint, 0));
      g.fillStyle = core; g.beginPath(); g.arc(0, 0, rx * 0.26, 0, TAU); g.fill();
      for (let i = 0; i < 28; i++) { // running lights round the rim
        const a = (i / 28) * TAU + t * 0.12, la = glow * (0.3 + 0.7 * Math.max(0, Math.sin(a)));
        g.fillStyle = rgba(mix(tint, [255, 255, 255], 0.4), la);
        g.beginPath(); g.arc(Math.cos(a) * rx * 0.96, Math.sin(a) * rx * 0.96, rx * 0.009, 0, TAU); g.fill();
      }
    }
    g.restore();
  }
  // a city skyline, drawn once per window size into a canvas. Buildings are laid out in design units along x 0-3000.
  const CR = rng(77), FAR = [], NEAR = [];
  for (let X = 0; X < 3000;) { const bw = 26 + CR() * 60; FAR.push({ x: X, w: bw, h: 70 + CR() * 170, s: CR() }); X += bw + CR() * 5; }
  for (let X = 0; X < 3000;) {
    const bw = 40 + CR() * 85, tall = CR();
    NEAR.push({ x: X, w: bw, h: 50 + tall * tall * 290, top: tall > 0.82 ? "spire" : CR() < 0.3 ? "step" : "flat", s: CR() });
    X += bw + 3 + CR() * 18;
  }
  let cityCache = null;
  function city(w, h, S) {
    const r = dpr(), key = `${w}x${h}x${r}`;
    if (cityCache && cityCache.key === key) return cityCache;
    const mk = () => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * r)); c.height = Math.max(1, Math.round(h * r)); return c; };
    const cv = mk(), x = cv.getContext("2d");
    x.setTransform(r, 0, 0, r, 0, 0);
    const cx = w / 2, cy = h / 2, ground = cy + 290 * S, X = (v) => cx + (v - 1500) * S;
    const tips = [];
    for (const b of FAR) {
      const x0 = X(b.x), bw = b.w * S, bh = b.h * S;
      if (x0 > w || x0 + bw < 0) continue;
      x.fillStyle = "#151b26"; x.fillRect(x0, ground - bh, bw, bh + 2);
      const R = rng(1000 + Math.floor(b.s * 1e6));
      for (let wy = ground - bh + 6 * S; wy < ground - 4 * S; wy += 9 * S) for (let wx = x0 + 4 * S; wx < x0 + bw - 4 * S; wx += 8 * S) {
        if (R() < 0.82) continue;
        x.fillStyle = `rgba(255,210,140,${0.25 + R() * 0.3})`; x.fillRect(wx, wy, Math.max(1, 2 * S), Math.max(1, 2.5 * S));
      }
    }
    for (const b of NEAR) {
      const x0 = X(b.x), bw = b.w * S, bh = b.h * S;
      if (x0 > w || x0 + bw < 0) continue;
      x.fillStyle = "#07090d";
      x.fillRect(x0, ground - bh, bw, bh + 2);
      if (b.top === "step") x.fillRect(x0 + bw * 0.2, ground - bh - 26 * S, bw * 0.6, 27 * S);
      if (b.top === "spire") {
        x.beginPath(); x.moveTo(x0 + bw * 0.25, ground - bh + 1); x.lineTo(x0 + bw * 0.5, ground - bh - 60 * S); x.lineTo(x0 + bw * 0.75, ground - bh + 1); x.closePath(); x.fill();
        x.fillRect(x0 + bw * 0.5 - 1, ground - bh - 100 * S, 2, 42 * S);
        tips.push([x0 + bw * 0.5, ground - bh - 100 * S, b.s]);
      }
      const R = rng(5000 + Math.floor(b.s * 1e6)), warm = R() < 0.7;
      for (let wy = ground - bh + 8 * S; wy < ground - 6 * S; wy += 10 * S) for (let wx = x0 + 5 * S; wx < x0 + bw - 6 * S; wx += 8 * S) {
        if (R() < 0.66) continue;
        const v = R();
        x.fillStyle = warm ? `rgba(255,${200 + Math.floor(v * 40)},${120 + Math.floor(v * 50)},${0.45 + v * 0.45})` : `rgba(190,220,255,${0.35 + v * 0.4})`;
        x.fillRect(wx, wy, Math.max(1, 3.5 * S), Math.max(1, 4.5 * S));
      }
    }
    x.fillStyle = "#040507"; x.fillRect(0, ground, w, h - ground);
    return (cityCache = { key, cv, tmp: mk(), ground, tips });
  }
  // the city, with shade(ctx) painted over the buildings only (not the sky)
  function drawCity(g, w, h, c, t, shade, lights = 1) {
    if (shade) {
      const r = dpr(), x = c.tmp.getContext("2d");
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, c.tmp.width, c.tmp.height);
      x.setTransform(r, 0, 0, r, 0, 0); x.drawImage(c.cv, 0, 0, w, h);
      x.globalCompositeOperation = "source-atop"; shade(x); x.globalCompositeOperation = "source-over";
      g.drawImage(c.tmp, 0, 0, w, h);
    } else g.drawImage(c.cv, 0, 0, w, h);
    if (lights > 0) for (const [tx, ty, s] of c.tips) {
      if (Math.sin(t * 3 + s * 20) < 0.2) continue;
      g.fillStyle = `rgba(255,60,40,${lights})`; g.beginPath(); g.arc(tx, ty, 2.2, 0, TAU); g.fill();
    }
  }
  // a dusk sky above the city. stops: [pos, [r,g,b]] top to the ground line
  function sky(g, w, h, S, ground, stops, sunA = 1) {
    const gr = g.createLinearGradient(0, ground - 640 * S, 0, ground);
    for (const [p, c] of stops) gr.addColorStop(p, rgba(c, 1));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    if (sunA > 0) {
      const sun = g.createRadialGradient(w / 2 + 380 * S, ground, 0, w / 2 + 380 * S, ground, 520 * S);
      sun.addColorStop(0, `rgba(255,170,100,${0.55 * sunA})`); sun.addColorStop(1, "rgba(255,130,80,0)");
      g.fillStyle = sun; g.fillRect(0, 0, w, h);
    }
  }
  const DUSK = [[0, [9, 14, 27]], [0.45, [30, 40, 62]], [0.8, [96, 68, 70]], [1, [190, 112, 72]]];
  const DAWN = [[0, [22, 38, 66]], [0.5, [66, 92, 128]], [0.85, [196, 150, 112]], [1, [248, 200, 140]]];
  const PALE = [[0, [120, 160, 132]], [0.45, [170, 206, 178]], [0.8, [206, 236, 210]], [1, [234, 250, 234]]];
  const blend = (A, B, f) => A.map(([p, c], i) => [p, mix(c, B[i] ? B[i][1] : c, f)]);

  // ---------- Cinema.contact ----------
  function contact({ map, keys, from = 0 } = {}) {
    const T1 = 6.0, END = 11.4;
    const R = rng(61);
    const clouds = Array.from({ length: 70 }, () => ({ x: R(), y: R(), r: 0.6 + R() * 0.8, k: R() }));
    const XY = (k) => (window.COUNTRY_XY || {})[k];
    const ok = (p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]);
    const live = map && typeof map.toClient === "function" && Array.isArray(keys) ? keys.filter((k) => ok(XY(k))) : [];
    const marks = (live.length ? live : Array.from({ length: 36 }, (_, i) => i)).slice().sort(() => R() - 0.5)
      .map((k, i, all) => ({ k, at: 0.25 + (i / Math.max(1, all.length)) * 1.6 + R() * 0.15, ph: R(), fx: 0.08 + R() * 0.84, fy: 0.22 + R() * 0.56 }));
    const sDark = sprite([52, 56, 72]), sLit = sprite([170, 120, 104]);
    const hear = once();
    return play("contact", END, (g, t, w, h) => {
      const S = scale(w, h), cx = w / 2, cy = h / 2;
      // ---- 1. over the city at dusk: the clouds part and the craft comes down ----
      if (t < T1) {
        const c = city(w, h, S), top = cy - 343 * S;
        const pass = ease((t - 2.0) / 3.4); // how far its shadow has crossed
        sky(g, w, h, S, c.ground, DUSK, 1 - 0.6 * pass);
        const leak = ease((t - 0.4) / 1.6);
        if (leak > 0) { // light through the clouds before it shows
          const gl = g.createRadialGradient(cx, top + 90 * S, 0, cx, top + 90 * S, 560 * S);
          gl.addColorStop(0, `rgba(200,235,255,${0.45 * leak})`); gl.addColorStop(1, "rgba(150,200,255,0)");
          g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gl; g.fillRect(0, 0, w, h); g.restore();
        }
        const p = smooth((t - 1.0) / 4.4), D = lerp(1100, 1520, p) * S, ky = lerp(top - 280 * S, cy - 200 * S, p);
        craft(g, cx, ky, D, t, { glow: 0.4 + 0.6 * p });
        const part = smooth((t - 0.8) / 3.2); // the clouds pull apart
        for (const cl of clouds) {
          const X = (cl.x - 0.5) * 1900 * S, sgn = X < 0 ? -1 : 1;
          const x = cx + X + sgn * part * Math.max(0, 1000 * S - Math.abs(X) * 0.5), y = top + (30 + cl.y * 140) * S - part * 30 * S * cl.k;
          const r = (80 + 90 * cl.r) * S, a = 1 - part * 0.45;
          stamp(g, sDark, x, y, r, 0.8 * a, 0.7);
          stamp(g, sLit, x, y + r * 0.25, r * 0.8, 0.3 * a, 0.6);
        }
        g.fillStyle = `rgba(0,0,0,${0.3 * pass})`; g.fillRect(0, 0, w, h); // the sky dims under it
        const fx = lerp(-0.25 * w, 1.3 * w, pass); // the edge of its shadow, sweeping across the buildings
        drawCity(g, w, h, c, t, pass > 0 ? (x) => {
          const sh = x.createLinearGradient(fx - 300 * S, 0, fx, 0);
          sh.addColorStop(0, "rgba(0,2,6,.78)"); sh.addColorStop(1, "rgba(0,2,6,0)");
          x.fillStyle = sh; x.fillRect(0, 0, w, h);
        } : null);
        if (t > 3.8) {
          const a = clamp01((t - 3.8) / 0.3) * (0.6 + 0.4 * Math.sin(t * 18) * Math.sin(t * 18));
          brackets(g, cx - 190 * S, ky - 70 * S, cx + 190 * S, ky + 70 * S, a, S);
          hud(g, S, cx - 190 * S, ky + 82 * S, ["UNIDENTIFIED CRAFT", "WIDTH 4.2 KM"], { a });
        }
        if (t > 0.5) hear("hum", "hum");
        chrome(g, w, h, t, "FEED 01 // SKY WATCH");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. on the real map: a ship over every capital ----
      const u = t - T1;
      const o = live.length ? map.toClient([0, 0]) : [0, 0], e = live.length ? map.toClient([1000, 0]) : [1000, 0];
      const unit = Math.max(0.4, (e[0] - o[0]) / 1000);
      if (live.length) { g.fillStyle = `rgba(0,16,12,${0.5 * clamp01(u / 0.4)})`; g.fillRect(0, 0, w, h); }
      else { // no map: a plain grid instead
        g.fillStyle = "#020806"; g.fillRect(0, 0, w, h);
        g.strokeStyle = "rgba(120,255,190,.08)"; g.lineWidth = 1;
        for (let x = 0; x < w; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
        for (let y = 0; y < h; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }
      g.fillStyle = "rgba(0,0,0,.12)";
      for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
      const s = Math.max(4, Math.min(10, 4.5 * unit));
      let shown = 0;
      g.lineWidth = 1.2;
      for (const m of marks) {
        const a = clamp01((u - m.at) / 0.35);
        if (a <= 0) continue;
        shown++;
        const [x, y] = live.length ? map.toClient(XY(m.k)) : [m.fx * w, m.fy * h];
        for (let j = 0; j < 2; j++) {
          const ph = (u * 0.7 + m.ph + j * 0.5) % 1;
          g.strokeStyle = `rgba(120,255,190,${a * (1 - ph) * 0.7})`;
          g.beginPath(); g.arc(x, y, s * (0.8 + ph * 2.6), 0, TAU); g.stroke();
        }
        const sy = y - s * 1.7 - (1 - a) * 30 + Math.sin(u * 2 + m.ph * 6) * 1.5;
        g.fillStyle = `rgba(150,255,200,${0.18 * a})`;
        g.beginPath(); g.moveTo(x - s * 0.3, sy); g.lineTo(x + s * 0.3, sy); g.lineTo(x + s * 0.7, y); g.lineTo(x - s * 0.7, y); g.closePath(); g.fill();
        g.fillStyle = `rgba(6,8,10,${a})`; ell(g, x, sy, s, s * 0.34); g.fill();
        g.strokeStyle = `rgba(170,255,215,${0.9 * a})`; g.stroke();
        g.fillStyle = `rgba(210,255,235,${a})`; g.beginPath(); g.arc(x, sy + s * 0.12, 1.6, 0, TAU); g.fill();
      }
      if (u > 0.1) hear("beep", "beep");
      if (u > 0.2) hear("hum2", "hum");
      const fs = Math.max(12, Math.min(16, w / 80));
      g.font = `${fs}px ${FONT}`; g.textBaseline = "top"; g.textAlign = "center"; g.fillStyle = AMBER;
      const sec = Math.floor(t), cs = Math.floor((t - sec) * 100);
      g.fillText(`FEED 02 // ALL CAPITALS   CONTACTS ${shown}   T+00:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`, w / 2, 70);
      g.fillStyle = "rgba(255,178,56,.55)"; g.fillText("Click or press any key to skip", w / 2, 70 + fs * 1.6);
      g.textAlign = "left";
      if (u > 1.0) {
        const a = clamp01((u - 1.0) / 0.4);
        g.fillStyle = `rgba(0,0,0,${0.62 * a})`; g.fillRect(0, cy - 78 * S, w, 150 * S);
        bigText(g, w, cy - 28 * S, S, [["FIRST CONTACT", 52, "rgba(255,178,56,A)"], ["Ships over every capital. Hold them off together.", 22, "rgba(220,235,255,A)"]], a);
      }
      cutIn(g, w, h, u);
    }, { fadeOut: 0.6, from });
  }

  // ---------- Cinema.contactEnd ----------
  function contactEnd({ won = false, from = 0 } = {}) {
    const END = 7.4;
    const R = rng(83);
    // the big craft overhead and two more further off; dx, dy in design units from the middle
    const ships = [
      { dx: -610, dy: -40, D: 250, at: 0.8, climb: 560 },
      { dx: 610, dy: -30, D: 200, at: 0.65, climb: 420, breaks: 2.4 },
      { dx: 0, dy: -240, D: 1400, at: 0.5, climb: 700, dur: 5.5, hurt: true }, // the big one, nearest: drawn last
    ];
    const pieces = Array.from({ length: 6 }, () => ({ vx: (R() - 0.5) * 260, vy: -60 - R() * 120, spin: (R() - 0.5) * 5, s: 10 + R() * 18, sh: Array.from({ length: 6 }, () => 0.6 + R() * 0.5) }));
    const beams = Array.from({ length: 8 }, (_, i) => ({ ship: i < 4 ? 2 : i < 6 ? 0 : 1, off: i < 4 ? (i - 1.5) * 0.24 : (R() - 0.5) * 0.4, tx: (R() - 0.5) * 1500, at: 0.5 + i * 0.22 + R() * 0.1 }));
    beams.forEach((b) => { if (b.ship === 0) b.tx = -610 + (R() - 0.5) * 300; if (b.ship === 1) b.tx = 610 + (R() - 0.5) * 260; });
    const sSmoke = sprite([70, 70, 76]), sBlack = sprite([30, 28, 30]), sFire = sprite([255, 140, 50]);
    const hear = once();
    return play("contact", END, (g, t, w, h) => {
      const S = scale(w, h), cx = w / 2, cy = h / 2, c = city(w, h, S);
      // where ship i is at time u
      const pos = (sp, u) => {
        const k = won ? easeIn(clamp01((u - sp.at) / (sp.dur || 4.0))) : 0;
        const wob = sp.breaks && won ? Math.sin(u * 7) * 3 * S : Math.sin(u * 1.3 + sp.dx) * 3 * S;
        return { x: cx + sp.dx * S + wob, y: cy + sp.dy * S - k * sp.climb * S, D: sp.D * S * (1 - 0.55 * k), k };
      };
      if (won) {
        // ---- they leave: climbing away trailing smoke, one breaks up ----
        const lift = ease((t - 0.8) / 4.5);
        sky(g, w, h, S, c.ground, blend(DUSK, DAWN, lift), 1);
        for (const sp of ships) { // smoke trails, then the ships
          const broke = sp.breaks && t > sp.breaks;
          const tEnd = broke ? sp.breaks : t;
          for (let i = 1; i <= 30; i++) {
            const tt = tEnd - i * 0.06; if (tt < 0) break;
            const p = pos(sp, tt), f = i / 30, fade = broke ? clamp01(1 - (t - sp.breaks) / 2) : 1;
            if (sp.hurt) for (const side of [-0.32, 0.26]) stamp(g, sBlack, p.x + side * p.D, p.y + p.D * 0.05 + f * 10 * S, (8 + f * 40) * S * (p.D / (800 * S) + 0.3), 0.55 * (1 - f) * fade);
            else stamp(g, sp.breaks ? sBlack : sSmoke, p.x, p.y + p.D * 0.1, (4 + f * 26) * S * (p.D / (220 * S)), 0.5 * (1 - f) * fade);
          }
          if (broke) continue;
          const p = pos(sp, t);
          if (p.D < 2) continue;
          craft(g, p.x, p.y, p.D, t, { glow: 1 - 0.5 * p.k, tilt: sp.dx ? Math.sign(sp.dx) * 0.06 * p.k : 0 });
          if (sp.hurt || sp.breaks) for (const side of sp.hurt ? [-0.32, 0.26] : [0.1]) fireAt(g, sFire, p.x + side * p.D, p.y + p.D * 0.05, (sp.hurt ? 12 : 6) * S * Math.max(0.4, p.D / (sp.D * S)), t);
        }
        const br = ships[1];
        if (t > br.breaks) { // the break-up: a flash, then the pieces fall behind the skyline, burning
          const u = t - br.breaks, o = pos(br, br.breaks);
          if (u < 0.6) {
            const fl = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, 160 * S);
            fl.addColorStop(0, `rgba(255,240,200,${1 - u / 0.6})`); fl.addColorStop(1, "rgba(255,140,60,0)");
            g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = fl; g.fillRect(0, 0, w, h); g.restore();
          }
          for (const pc of pieces) {
            const at = (tt) => [o.x + pc.vx * tt * S, o.y + (pc.vy * tt + 0.5 * 300 * tt * tt) * S];
            for (let i = 1; i <= 10; i++) { const tt = u - i * 0.08; if (tt < 0) break; const [px, py] = at(tt); stamp(g, sBlack, px, py, (5 + i * 2.6) * S, 0.5 * (1 - i / 10)); }
            const [px, py] = at(u);
            fireAt(g, sFire, px, py, pc.s * 0.45 * S, t);
            g.save(); g.translate(px, py); g.rotate(pc.spin * u);
            g.fillStyle = "#0b0c0f"; g.beginPath();
            pc.sh.forEach((m, i) => { const an = (i / pc.sh.length) * TAU, rr = pc.s * 0.5 * m * S; i ? g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr * 0.5) : g.moveTo(Math.cos(an) * rr, Math.sin(an) * rr * 0.5); });
            g.closePath(); g.fill(); g.restore();
          }
          hear("break", "lost");
        }
        const shade = 1 - lift;
        drawCity(g, w, h, c, t, shade > 0.01 ? (x) => { x.fillStyle = `rgba(0,2,6,${0.55 * shade})`; x.fillRect(0, 0, w, h); } : null);
        if (t > 0.6) hear("go", "warp");
        if (t > 3.8) {
          const a = clamp01((t - 3.8) / 0.6);
          g.fillStyle = `rgba(0,0,0,${0.35 * a})`; g.fillRect(0, cy - 200 * S, w, 140 * S);
          bigText(g, w, cy - 150 * S, S, [["THEY'RE LEAVING", 52, "rgba(255,178,56,A)"], ["The capitals held", 24, "rgba(220,235,255,A)"]], a);
        }
        chrome(g, w, h, t, "FEED 03 // SKY WATCH");
        cutIn(g, w, h, t);
        return;
      }
      // ---- not won: beams come down on the city and the sky goes white-green ----
      const white = ease((t - 2.3) / 1.3), after = ease((t - 3.7) / 1.0); // the flash, then what is left
      sky(g, w, h, S, c.ground, after > 0 ? blend(DUSK, PALE, after) : DUSK, 1 - after);
      const tint = [150, 255, 175];
      for (const sp of ships) { const p = pos(sp, t); craft(g, p.x, p.y, p.D, t, { glow: 0.6 + 0.4 * clamp01(t / 0.8), tint }); }
      drawCity(g, w, h, c, t, (x) => { x.fillStyle = `rgba(0,3,2,${0.45 + 0.5 * after})`; x.fillRect(0, 0, w, h); }, 1 - after);
      if (after < 1) {
        g.save(); g.globalCompositeOperation = "lighter";
        for (const b of beams) {
          const f = ease((t - b.at) / 0.3);
          if (f <= 0) continue;
          const p = pos(ships[b.ship], t), sx = p.x + b.off * p.D, sy = p.y + p.D * 0.06;
          const tx = cx + b.tx * S, ty = lerp(sy, c.ground, f), half = (b.ship === 2 ? 46 : 26) * S;
          const a = (1 - after) * (0.8 + 0.2 * Math.sin(t * 30 + b.tx));
          const bg = g.createLinearGradient(0, sy, 0, ty);
          bg.addColorStop(0, `rgba(235,255,240,${0.85 * a})`); bg.addColorStop(1, `rgba(140,255,180,${0.45 * a})`);
          g.fillStyle = bg;
          g.beginPath(); g.moveTo(sx - half * 0.25, sy); g.lineTo(sx + half * 0.25, sy); g.lineTo(lerp(sx, tx, f) + half, ty); g.lineTo(lerp(sx, tx, f) - half, ty); g.closePath(); g.fill();
          if (f >= 1) {
            const gl = g.createRadialGradient(tx, c.ground, 0, tx, c.ground, 220 * S);
            gl.addColorStop(0, `rgba(200,255,215,${0.6 * a})`); gl.addColorStop(1, "rgba(120,255,170,0)");
            g.fillStyle = gl; g.fillRect(tx - 220 * S, c.ground - 220 * S, 440 * S, 440 * S);
          }
        }
        g.restore();
      }
      if (t > 0.5) hear("rift", "rift");
      if (t > 2.6) hear("boom", "boom");
      const flash = white * (1 - after);
      if (flash > 0) { g.fillStyle = `rgba(222,255,226,${0.95 * flash})`; g.fillRect(0, 0, w, h); }
      if (t > 4.3) {
        const a = clamp01((t - 4.3) / 0.6);
        g.fillStyle = `rgba(0,0,0,${0.6 * a})`; g.fillRect(0, cy - 200 * S, w, 140 * S);
        bigText(g, w, cy - 150 * S, S, [["THE WORLD FELL", 52, "rgba(255,178,56,A)"], ["No one held them off", 24, "rgba(220,235,255,A)"]], a);
      }
      chrome(g, w, h, t, "FEED 03 // SKY WATCH");
      cutIn(g, w, h, t);
    }, { fadeOut: 0.8, from });
  }

  // ---------- sounds ----------
  if (window.Sound && Sound.define) {
    // a rocket lifting off: a low rumble that builds into a crackling roar, then rolls away
    Sound.define("liftoff", (t, k) => {
      const { ac, out } = k, dur = 7;
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      n.buffer = k.noise(); n.loop = true; lp.type = "lowpass";
      lp.frequency.setValueAtTime(90, t); lp.frequency.exponentialRampToValueAtTime(1300, t + 2.4); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.8); g.gain.exponentialRampToValueAtTime(0.8, t + 2.4);
      g.gain.setValueAtTime(0.8, t + 3.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(g); g.connect(out); n.start(t); n.stop(t + dur + 0.05);
      const c = ac.createBufferSource(), bp = ac.createBiquadFilter(), cg = ac.createGain(); // the crackle
      c.buffer = k.noise(); c.loop = true; bp.type = "bandpass"; bp.frequency.value = 2200; bp.Q.value = 0.8;
      cg.gain.setValueAtTime(0, t);
      for (let s = t + 1.0; s < t + 5.6; s += 0.025) { const env = Math.min(1, (s - t - 1.0) / 1.2) * Math.min(1, (t + 5.6 - s) / 2); cg.gain.setValueAtTime(Math.pow(Math.random(), 3) * 0.3 * env, s); }
      cg.gain.setValueAtTime(0, t + 5.6);
      c.connect(bp); bp.connect(cg); cg.connect(out); c.start(t); c.stop(t + 5.7);
      const f = k.voice("sine", t, dur, 0.45); f.setValueAtTime(30, t); f.exponentialRampToValueAtTime(48, t + 2.5); f.exponentialRampToValueAtTime(26, t + dur);
      const f2 = k.voice("sawtooth", t + 0.5, dur - 1, 0.08, { lp: 160 }); f2.setValueAtTime(41, t);
      return dur;
    });
    // the craft overhead: a deep detuned drone that pulses slowly, with a faint high tone
    Sound.define("hum", (t, k) => {
      const { ac, out } = k, dur = 5.6;
      const lp = ac.createBiquadFilter(), pulse = ac.createGain(), g = ac.createGain();
      lp.type = "lowpass"; lp.frequency.value = 230; lp.Q.value = 3;
      pulse.gain.value = 0.6;
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.frequency.value = 1.3; lg.gain.value = 0.4; lfo.connect(lg); lg.connect(pulse.gain);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.34, t + 1.2); g.gain.setValueAtTime(0.34, t + dur - 1.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      lp.connect(pulse); pulse.connect(g); g.connect(out);
      for (const fq of [36, 36.6, 54, 72.4]) { const o = ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = fq; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
      lfo.start(t); lfo.stop(t + dur + 0.05);
      const hi = k.voice("sine", t + 0.6, dur - 1, 0.018); hi.setValueAtTime(880, t); hi.linearRampToValueAtTime(860, t + dur);
      return dur;
    });
  }

  Object.assign(window.Cinema, { moonshot, contact, contactEnd });
})();
