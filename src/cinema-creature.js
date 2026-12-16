// The sea creature, a rare event: something huge rises out of one of the game's seas and attacks its coasts until a
// player names that water. The water's name is never shown here.
//   Cinema.creature() - sonar picks up a huge contact rising fast, then a harbour camera watches the sea bulge, the
//     creature come up, roar, and send a wave into the harbour. About 9 s.
//   Cinema.creatureEnd({ by }) - the creature recoils, roars once more and sinks, leaving a whirlpool and foam.
//     by: the player who named the water, or "" for you. About 6 s.
// Both return a promise that settles when the scene ends (canvas class "creature"). Sounds added here: roar (a long
// rough bellow), sonar (a ping), surge (a wave building and crashing).
(function () {
  if (!window.Cinema || !window.Cinema.kit) return;
  const K = window.Cinema.kit;
  const { play, chrome, cutIn, ease, easeIn, clamp01, lerp, rng, snd, AMBER, puff, brackets, bigText } = K;
  const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
  const TAU = Math.PI * 2;
  const frac = (x) => x - Math.floor(x);
  const hash = (a, b) => frac(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453);
  // sized to the strip between the 21:9 bars (1600 x 686 design units)
  const fit = (w, h) => Math.min(w / 1600, Math.min(h, (w * 9) / 21) / 686);

  // ---------- sounds ----------
  if (window.Sound && Sound.define) {
    // a deep, long, rough bellow: low detuned saws bending up then sagging, breath noise, and a growl wobble on top
    Sound.define("roar", (t, k) => {
      const { ac, out } = k, dur = 3.4;
      const bus = ac.createGain(); bus.connect(out);
      bus.gain.setValueAtTime(0.0001, t);
      bus.gain.exponentialRampToValueAtTime(0.55, t + 0.35);
      bus.gain.setValueAtTime(0.55, t + 1.5);
      bus.gain.exponentialRampToValueAtTime(0.3, t + 2.4);
      bus.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 2;
      lp.frequency.setValueAtTime(220, t); lp.frequency.exponentialRampToValueAtTime(950, t + 0.5);
      lp.frequency.exponentialRampToValueAtTime(420, t + 2.0); lp.frequency.exponentialRampToValueAtTime(150, t + dur);
      const am = ac.createGain(); am.gain.value = 0.65; // the growl: the level wobbles 15-30 times a second
      const lfo = ac.createOscillator(), depth = ac.createGain();
      lfo.frequency.setValueAtTime(19, t); lfo.frequency.linearRampToValueAtTime(31, t + 1); lfo.frequency.linearRampToValueAtTime(14, t + dur);
      depth.gain.value = 0.35; lfo.connect(depth); depth.connect(am.gain);
      lp.connect(am); am.connect(bus);
      lfo.start(t); lfo.stop(t + dur + 0.05);
      for (const [f, type, pk] of [[46, "sawtooth", 0.5], [48.7, "sawtooth", 0.5], [69, "square", 0.16], [92.5, "sawtooth", 0.22]]) {
        const o = ac.createOscillator(), og = ac.createGain();
        o.type = type; og.gain.value = pk;
        o.frequency.setValueAtTime(f * 0.75, t); o.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.6);
        o.frequency.exponentialRampToValueAtTime(f * 0.95, t + 2.0); o.frequency.exponentialRampToValueAtTime(f * 0.62, t + dur);
        o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.05);
      }
      const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain(); // breath
      n.buffer = k.noise(); n.loop = true; bp.type = "bandpass"; bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(800, t + 0.6); bp.frequency.exponentialRampToValueAtTime(260, t + dur);
      ng.gain.value = 0.9; n.connect(bp); bp.connect(ng); ng.connect(am); n.start(t); n.stop(t + dur + 0.05);
      const sub = k.voice("sine", t, dur, 0.35); sub.setValueAtTime(34, t); sub.exponentialRampToValueAtTime(40, t + 0.7); sub.exponentialRampToValueAtTime(26, t + dur);
      return dur;
    });
    // an active sonar ping and its faint echo
    Sound.define("sonar", (t, k) => {
      const { ac, out } = k;
      for (const [d, pk] of [[0, 0.2], [0.32, 0.06]]) {
        const o = ac.createOscillator(), gn = ac.createGain();
        o.frequency.setValueAtTime(1180, t + d); o.frequency.exponentialRampToValueAtTime(1100, t + d + 0.8);
        gn.gain.setValueAtTime(0.0001, t + d); gn.gain.exponentialRampToValueAtTime(pk, t + d + 0.01); gn.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.8);
        o.connect(gn); gn.connect(out); o.start(t + d); o.stop(t + d + 0.85);
      }
      return 0.85;
    });
    // a wave: rushing water building for about a second, then the crash and a thump
    Sound.define("surge", (t, k) => {
      const { ac, out } = k, dur = 2.8, hit = t + 1.15;
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), gn = ac.createGain();
      n.buffer = k.noise(); n.loop = true; lp.type = "lowpass";
      lp.frequency.setValueAtTime(250, t); lp.frequency.exponentialRampToValueAtTime(1500, hit); lp.frequency.exponentialRampToValueAtTime(280, t + dur);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.22, hit - 0.1); gn.gain.exponentialRampToValueAtTime(0.65, hit + 0.04);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(gn); gn.connect(out); n.start(t); n.stop(t + dur + 0.05);
      const th = k.voice("sine", hit, 0.8, 0.4); th.setValueAtTime(80, hit); th.exponentialRampToValueAtTime(30, hit + 0.8);
      return dur;
    });
  }

  // ---------- the creature ----------
  // Drawn in its own units, about 1 tall: (0, 0) is where its neck meets the water, y up is negative. Original design:
  // a broad barnacled hump, a long neck in armoured rings with rows of blue gill-lights down its side, a pale ridged
  // throat, and a flat shovel-snouted armoured head with back-swept plate flanges and three small eyes in a row.
  const NS = 22;
  const bz = (a, b, c, d, s) => { const m = 1 - s; return [m * m * m * a[0] + 3 * m * m * s * b[0] + 3 * m * s * s * c[0] + s * s * s * d[0], m * m * m * a[1] + 3 * m * m * s * b[1] + 3 * m * s * s * c[1] + s * s * s * d[1]]; };
  const bzd = (a, b, c, d, s) => { const m = 1 - s; return [3 * m * m * (b[0] - a[0]) + 6 * m * s * (c[0] - b[0]) + 3 * s * s * (d[0] - c[0]), 3 * m * m * (b[1] - a[1]) + 6 * m * s * (c[1] - b[1]) + 3 * s * s * (d[1] - c[1])]; };
  const HUMP = [[[-1.04, 0.32], [-0.97, -0.2], [-0.62, -0.37], [-0.3, -0.31]], [[-0.3, -0.31], [-0.1, -0.27], [0.03, -0.14], [0.12, 0.32]]];
  const humpAt = (s) => { const seg = HUMP[s < 1 ? 0 : 1]; return bz(seg[0], seg[1], seg[2], seg[3], s < 1 ? s : s - 1); };
  function beastBits(seed) {
    const R = rng(seed);
    return {
      neckBarn: Array.from({ length: 46 }, () => ({ i: Math.floor(R() * (NS - 2)) + 1, side: (R() * 2 - 1) * 0.85, r: 0.005 + R() * 0.011 })),
      humpBarn: Array.from({ length: 40 }, () => ({ s: 0.05 + R() * 1.85, d: 0.02 + R() * 0.3, r: 0.006 + R() * 0.014 })),
    };
  }
  function beast(g, st, B) {
    const { sway = 0, pitch = 0, jaw = 0, glow = 1, lift = 0, t = 0, flick = 0 } = st;
    // how bright glowing spot i is: a slow pulse, and when it's hurt (flick) they stutter out
    const lamp = (i) => {
      let a = glow * (0.72 + 0.28 * Math.sin(t * 5 + i * 1.9));
      if (flick > 0 && hash(i, Math.floor(t * 13)) < flick) a *= 0.1;
      return a;
    };
    // ---- the hump ----
    const hg = g.createLinearGradient(0, -0.38, 0, 0.1);
    hg.addColorStop(0, "#2c3337"); hg.addColorStop(0.5, "#13181b"); hg.addColorStop(1, "#06080a");
    g.fillStyle = hg;
    g.beginPath(); g.moveTo(...HUMP[0][0]);
    for (const seg of HUMP) g.bezierCurveTo(...seg[1], ...seg[2], ...seg[3]);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(150,175,195,.3)"; g.lineWidth = 0.01; // cold rim light along the top
    g.beginPath(); g.moveTo(...HUMP[0][0]); for (const seg of HUMP) g.bezierCurveTo(...seg[1], ...seg[2], ...seg[3]); g.stroke();
    for (let s = 0.16; s < 1.8; s += 0.22) { // broad overlapping plates, each with a dark seam and a lit lip
      const [px, py] = humpAt(s);
      g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 0.014; g.beginPath(); g.arc(px, py + 0.16, 0.13, Math.PI * 1.22, Math.PI * 1.78); g.stroke();
      g.strokeStyle = "rgba(150,170,180,.2)"; g.lineWidth = 0.007; g.beginPath(); g.arc(px - 0.01, py + 0.17, 0.13, Math.PI * 1.25, Math.PI * 1.75); g.stroke();
    }
    g.fillStyle = "#5a584d";
    for (const b of B.humpBarn) { const [px, py] = humpAt(b.s); g.beginPath(); g.arc(px, py + b.d, b.r, 0, TAU); g.fill(); }
    g.fillStyle = "#1a1915";
    for (const b of B.humpBarn) { const [px, py] = humpAt(b.s); g.beginPath(); g.arc(px, py + b.d, b.r * 0.45, 0, TAU); g.fill(); }
    // ---- the neck ----
    const P0 = [-0.14, 0.35], P1 = [-0.18 + 0.06 * sway, -0.3], P2 = [-0.02 + 0.16 * sway, -0.78 - 0.08 * lift], P3 = [0.2 + 0.14 * sway, -0.86 - 0.12 * lift];
    const pts = [], nrm = [], tan = [], hw = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, d = bzd(P0, P1, P2, P3, s), L = Math.hypot(d[0], d[1]) || 1;
      pts.push(bz(P0, P1, P2, P3, s)); tan.push([d[0] / L, d[1] / L]); nrm.push([-d[1] / L, d[0] / L]);
      hw.push(0.155 - 0.085 * s);
    }
    const at = (i, f) => [pts[i][0] + nrm[i][0] * hw[i] * f, pts[i][1] + nrm[i][1] * hw[i] * f]; // f: -1 back edge, +1 throat
    const ng = g.createLinearGradient(-0.3, 0, 0.35, 0);
    ng.addColorStop(0, "#0a0d0f"); ng.addColorStop(0.5, "#20272b"); ng.addColorStop(1, "#15191b");
    g.fillStyle = ng;
    g.beginPath();
    for (let i = 0; i <= NS; i++) g.lineTo(...at(i, -1));
    for (let i = NS; i >= 0; i--) g.lineTo(...at(i, 1));
    g.closePath(); g.fill();
    // the pale ridged throat
    g.fillStyle = "rgba(78,76,64,.6)";
    g.beginPath();
    for (let i = 0; i <= NS; i++) g.lineTo(...at(i, 0.32));
    for (let i = NS; i >= 0; i--) g.lineTo(...at(i, 0.93));
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 0.006;
    g.beginPath();
    for (let i = 1; i < NS; i++) { g.moveTo(...at(i, 0.34)); g.lineTo(...at(i, 0.9)); }
    g.stroke();
    // armour rings, each with a dark seam and a lit lip
    for (let i = 2; i < NS; i += 2) {
      const a = at(i, -1), b = at(i, 0.32), m = at(i, -0.35);
      const c = [m[0] + tan[i][0] * 0.035, m[1] + tan[i][1] * 0.035];
      g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 0.012;
      g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...c, ...b); g.stroke();
      g.strokeStyle = "rgba(140,155,160,.17)"; g.lineWidth = 0.006;
      g.beginPath(); g.moveTo(a[0] + tan[i][0] * 0.012, a[1] + tan[i][1] * 0.012); g.quadraticCurveTo(c[0] + tan[i][0] * 0.012, c[1] + tan[i][1] * 0.012, b[0] + tan[i][0] * 0.012, b[1] + tan[i][1] * 0.012); g.stroke();
    }
    g.strokeStyle = "rgba(150,175,195,.3)"; g.lineWidth = 0.01; // cold rim light down the back
    g.beginPath(); for (let i = 0; i <= NS; i++) g.lineTo(...at(i, -1)); g.stroke();
    g.fillStyle = "#5d5b50";
    for (const b of B.neckBarn) { const [px, py] = at(b.i, b.side); g.beginPath(); g.arc(px, py, b.r, 0, TAU); g.fill(); }
    // ---- the head ----
    const dEnd = tan[NS], ha = Math.atan2(dEnd[1], dEnd[0]) + 0.5 + pitch;
    g.save(); g.translate(P3[0], P3[1]); g.rotate(ha); g.scale(1.2, 1.2);
    const J = jaw * 0.6; // lower jaw angle
    if (jaw > 0.03) { // inside the mouth: dark, with a cold glow deep in the throat
      g.fillStyle = "#0d0608";
      g.beginPath(); g.moveTo(0.02, 0.03); g.lineTo(0.44, 0.025);
      g.lineTo(0.04 + Math.cos(J) * 0.4, 0.035 + Math.sin(J) * 0.4); g.closePath(); g.fill();
      g.save(); g.globalCompositeOperation = "lighter";
      const tg = g.createRadialGradient(0.08, 0.06, 0, 0.08, 0.06, 0.2);
      tg.addColorStop(0, `rgba(90,180,255,${0.6 * jaw * glow})`); tg.addColorStop(1, "rgba(40,90,255,0)");
      g.fillStyle = tg; g.beginPath(); g.arc(0.08, 0.06, 0.2, 0, TAU); g.fill();
      g.restore();
    }
    // lower jaw, hinged under the eyes
    g.save(); g.translate(0.04, 0.035); g.rotate(J);
    g.fillStyle = "#14181b";
    g.beginPath(); g.moveTo(-0.06, -0.01); g.lineTo(0.38, -0.012); g.lineTo(0.41, 0.008); g.lineTo(0.3, 0.05); g.lineTo(0.03, 0.065); g.lineTo(-0.08, 0.03); g.closePath(); g.fill();
    g.fillStyle = "rgba(78,76,64,.6)"; g.fillRect(0.02, 0.035, 0.26, 0.012);
    g.fillStyle = "#b4ae98";
    g.beginPath(); for (let x = 0.08; x < 0.38; x += 0.042) { g.moveTo(x, -0.01); g.lineTo(x + 0.01, -0.04); g.lineTo(x + 0.02, -0.01); } g.fill();
    g.restore();
    // the armoured skull: a flat shovel snout, and two plate flanges sweeping back over the neck
    g.fillStyle = "#0f1315";
    g.beginPath(); g.moveTo(-0.02, -0.07); g.lineTo(-0.24, -0.16); g.lineTo(-0.2, -0.12); g.lineTo(-0.27, -0.1); g.lineTo(-0.03, -0.02); g.closePath(); g.fill();
    const sg = g.createLinearGradient(0, -0.13, 0, 0.05);
    sg.addColorStop(0, "#343c40"); sg.addColorStop(0.55, "#1a2023"); sg.addColorStop(1, "#0c0f11");
    g.fillStyle = sg;
    g.beginPath();
    g.moveTo(-0.07, -0.07); g.lineTo(-0.2, -0.14); g.lineTo(0.03, -0.12); g.lineTo(0.2, -0.105);
    g.quadraticCurveTo(0.37, -0.085, 0.47, -0.022); g.lineTo(0.49, 0.004); g.lineTo(0.44, 0.026);
    g.lineTo(0.06, 0.036); g.lineTo(-0.07, 0.07); g.closePath(); g.fill();
    g.strokeStyle = "rgba(160,180,190,.35)"; g.lineWidth = 0.007; // rim on the brow and snout
    g.beginPath(); g.moveTo(-0.2, -0.14); g.lineTo(0.03, -0.12); g.lineTo(0.2, -0.105); g.quadraticCurveTo(0.37, -0.085, 0.47, -0.022); g.stroke();
    g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = 0.008; // plate seams
    g.beginPath();
    g.moveTo(0.02, -0.12); g.quadraticCurveTo(0.0, -0.04, 0.04, 0.03);
    g.moveTo(0.04, -0.07); g.lineTo(0.33, -0.07);
    for (const x of [0.27, 0.34, 0.41]) { g.moveTo(x, -0.09 + (x - 0.27) * 0.4); g.lineTo(x - 0.02, -0.02); }
    g.stroke();
    g.fillStyle = "#5d5b50";
    for (const [bx, by, br] of [[-0.02, -0.04, 0.012], [0.07, -0.095, 0.009], [0.1, 0.0, 0.008], [0.36, -0.06, 0.007], [-0.12, -0.09, 0.01]]) { g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill(); }
    g.fillStyle = "#c7c0a6"; // upper teeth
    g.beginPath(); for (let x = 0.1; x < 0.42; x += 0.045) { g.moveTo(x, 0.032); g.lineTo(x + 0.01, 0.058); g.lineTo(x + 0.02, 0.031); } g.fill();
    // glowing bits on the head: three eyes in a row, and two short rows of gill-lights behind them
    g.save(); g.globalCompositeOperation = "lighter";
    [[0.17, -0.045, 0.016], [0.215, -0.048, 0.013], [0.255, -0.048, 0.01]].forEach(([ex, ey, er], i) => {
      const a = lamp(90 + i);
      g.fillStyle = `rgba(60,170,255,${0.3 * a})`; g.beginPath(); g.arc(ex, ey, er * 2.4, 0, TAU); g.fill();
      g.fillStyle = `rgba(210,245,255,${0.95 * a})`; g.beginPath(); g.arc(ex, ey, er * 0.8, 0, TAU); g.fill();
    });
    for (let r = 0; r < 2; r++) for (let j = 0; j < 3; j++) {
      const a = lamp(70 + r * 3 + j), x = -0.04 + j * 0.035, y = -0.035 + r * 0.035;
      g.fillStyle = `rgba(40,130,255,${0.35 * a})`; g.beginPath(); g.arc(x, y, 0.016, 0, TAU); g.fill();
      g.fillStyle = `rgba(190,235,255,${0.9 * a})`; g.beginPath(); g.arc(x, y, 0.005, 0, TAU); g.fill();
    }
    g.restore();
    g.restore();
    // ---- the gill-lights down the neck and along the hump ----
    g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round";
    for (let i = 3; i <= 19; i += 4) for (let j = 0; j < 3; j++) {
      const [px, py] = at(i, lerp(-0.7, -0.05, j / 2)), a = lamp(i * 4 + j), dx = tan[i][0] * 0.02, dy = tan[i][1] * 0.02;
      g.strokeStyle = `rgba(40,130,255,${0.3 * a})`; g.lineWidth = 0.03;
      g.beginPath(); g.moveTo(px - dx, py - dy); g.lineTo(px + dx, py + dy); g.stroke();
      g.strokeStyle = `rgba(190,235,255,${0.95 * a})`; g.lineWidth = 0.008;
      g.beginPath(); g.moveTo(px - dx, py - dy); g.lineTo(px + dx, py + dy); g.stroke();
    }
    for (let k = 0; k < 1; k++) for (let s = 0.25; s < 1.7; s += 0.14) {
      const [px, py] = humpAt(s), a = lamp(200 + k * 20 + Math.round(s * 10)), y = py + 0.1 + k * 0.075;
      g.fillStyle = `rgba(40,130,255,${0.3 * a})`; g.beginPath(); g.arc(px, y, 0.022, 0, TAU); g.fill();
      g.fillStyle = `rgba(190,235,255,${0.85 * a})`; g.beginPath(); g.arc(px, y, 0.007, 0, TAU); g.fill();
    }
    g.restore();
    const rot = (x, y) => [P3[0] + 1.2 * (Math.cos(ha) * x - Math.sin(ha) * y), P3[1] + 1.2 * (Math.sin(ha) * x + Math.cos(ha) * y)];
    return { mouth: rot(0.47, 0.04), back: pts.map((_, i) => at(i, -1)), throat: pts.map((_, i) => at(i, 1)), gillY: [3, 7, 11, 15].map((i) => at(i, -0.4)) };
  }

  // ---------- the harbour ----------
  // design units from the middle of the picture: the horizon, where the creature comes up, and the near quay
  const HZ = -95, BX = -190, BY = 48, CU = 285, QY = 258;
  function harbourBits(seed) {
    const R = rng(seed);
    const town = [];
    for (let x = 245; x < 820;) {
      const bw = 26 + R() * 46, base = lerp(-50, -12, (x - 230) / 590), k = 0.75 + 0.5 * ((x - 230) / 590);
      town.push({ x, bw, base, top: base - (22 + R() * 62) * k, wins: Array.from({ length: 6 }, () => [R(), R(), R() < 0.55]) });
      x += bw + 2 + R() * 10;
    }
    return {
      swell: Array.from({ length: 150 }, () => [R(), R(), 0.3 + R() * 0.7, R() * TAU]),
      clouds: Array.from({ length: 9 }, () => [R(), R(), 0.5 + R()]),
      town,
      lamps: Array.from({ length: 14 }, (_, i) => 250 + i * 42 + R() * 10),
      foam: Array.from({ length: 46 }, () => [R() * 2 - 1, R(), 0.4 + R() * 0.6, R() * TAU]),
      streams: Array.from({ length: 22 }, () => [R(), R(), R()]),
      spray: Array.from({ length: 30 }, () => [R() * 2 - 1, R(), R()]),
      drops: Array.from({ length: 9 }, () => [0.08 + R() * 0.84, 0.15 + R() * 0.7, 10 + R() * 26]),
      columns: Array.from({ length: 16 }, () => [R() * 2 - 1, R(), R()]),
      smoke: Array.from({ length: 18 }, () => [R(), R(), R()]),
    };
  }
  // sky, sea, the breakwater with its lighthouse, and the docks with their cranes on the right. fires: harbour on fire
  function harbour(g, w, h, t, S, cx, cy, H, { fires = 0 } = {}) {
    const hz = cy + HZ * S, bottom = h;
    const sky = g.createLinearGradient(0, cy - 343 * S, 0, hz);
    sky.addColorStop(0, "#0a0f14"); sky.addColorStop(0.7, "#1c262e"); sky.addColorStop(1, "#3a444a");
    g.fillStyle = sky; g.fillRect(0, 0, w, hz + 1);
    // a moon behind the cloud, to put the creature against
    const mg = g.createRadialGradient(cx - 120 * S, cy - 225 * S, 0, cx - 120 * S, cy - 225 * S, 460 * S);
    mg.addColorStop(0, "rgba(170,188,200,.3)"); mg.addColorStop(1, "rgba(150,170,185,0)");
    g.fillStyle = mg; g.fillRect(0, 0, w, hz + 1);
    g.fillStyle = "rgba(215,225,232,.55)"; g.beginPath(); g.arc(cx - 120 * S, cy - 225 * S, 20 * S, 0, TAU); g.fill();
    g.fillStyle = "rgba(8,12,16,.45)"; // low cloud banks drifting
    for (const [x, y, s] of H.clouds) {
      const px = ((x * (w + 600 * S) + t * 8 * S) % (w + 600 * S)) - 300 * S, py = cy + (-330 + y * 200) * S;
      g.beginPath(); g.ellipse(px, py, 260 * S * s, 22 * S * s, 0, 0, TAU); g.fill();
    }
    // far land on both sides
    g.fillStyle = "#11171b";
    g.beginPath(); g.moveTo(0, hz);
    for (let i = 0; i <= 10; i++) g.lineTo((i / 10) * (cx - 330 * S), hz - (10 + 12 * Math.sin(i * 1.9) + 8 * (i % 2)) * S * (1 - i / 12));
    g.lineTo(cx - 330 * S, hz); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(cx + 150 * S, hz);
    for (let i = 0; i <= 8; i++) g.lineTo(cx + (150 + i * 85) * S, hz - (14 + 10 * Math.sin(i * 2.3)) * S * (i / 8 + 0.3));
    g.lineTo(w, hz); g.closePath(); g.fill();
    // the sea
    const sea = g.createLinearGradient(0, hz, 0, bottom);
    sea.addColorStop(0, "#2b353c"); sea.addColorStop(0.15, "#141d23"); sea.addColorStop(1, "#04070a");
    g.fillStyle = sea; g.fillRect(0, hz, w, bottom - hz);
    for (const [x, d, l, ph] of H.swell) {
      const y = hz + d * d * (bottom - hz), px = x * w + Math.sin(t * 0.8 + ph) * 12 * S, len = (20 + 90 * d) * S * l;
      const warm = x > 0.62 ? 1 : 0, moon = Math.abs(px - (cx - 120 * S)) < (40 + 90 * d) * S;
      g.fillStyle = moon ? `rgba(200,212,220,${0.12 + 0.2 * (1 - d)})` : warm ? `rgba(255,190,110,${0.04 + 0.08 * (1 - d)})` : `rgba(150,172,186,${0.05 + 0.1 * (1 - d)})`;
      g.fillRect(px, y + Math.sin(t * 1.3 + ph) * 2 * S * d, len, Math.max(1, 2 * S * d));
    }
    // the docks: warehouses, cranes and quay lamps, with their light on the water
    for (const b of H.town) {
      const x = cx + b.x * S, y = cy + b.base * S, tp = cy + b.top * S, bw = b.bw * S;
      g.fillStyle = "#090c0e"; g.fillRect(x, tp, bw, y - tp);
      for (const [wx, wy, on] of b.wins) if (on) {
        const f = fires && hash(b.x, Math.floor(t * 7 + wx * 9)) < 0.15 ? 0.3 : 1;
        g.fillStyle = `rgba(255,196,120,${0.55 * f})`; g.fillRect(x + wx * (bw - 4 * S), tp + 4 * S + wy * (y - tp - 10 * S), 3 * S, 2 * S);
      }
    }
    for (const [x0, k] of [[360, 1], [560, 1.15]]) { // two gantry cranes, booms out over the water
      const base = cy + lerp(-50, -12, (x0 - 230) / 590) * S, x = cx + x0 * S, top = base - 125 * S * k;
      g.strokeStyle = "#0c1013"; g.lineWidth = 4 * S;
      g.beginPath(); g.moveTo(x, base); g.lineTo(x, top); g.moveTo(x + 40 * S * k, base); g.lineTo(x + 40 * S * k, top);
      g.moveTo(x, base); g.lineTo(x + 40 * S * k, top + 30 * S); g.stroke();
      g.lineWidth = 6 * S; g.beginPath(); g.moveTo(x - 110 * S * k, top); g.lineTo(x + 70 * S * k, top); g.stroke();
      g.lineWidth = 2 * S; g.beginPath(); g.moveTo(x - 110 * S * k, top); g.lineTo(x + 20 * S, top - 34 * S * k); g.lineTo(x + 70 * S * k, top); g.stroke();
      g.fillStyle = `rgba(255,60,40,${Math.sin(t * 3 + x0) > 0 ? 0.95 : 0.25})`; g.fillRect(x + 18 * S, top - 38 * S * k, 4 * S, 4 * S);
    }
    for (const lx of H.lamps) {
      const x = cx + lx * S, y = cy + lerp(-50, -12, (lx - 230) / 590) * S - 3 * S;
      g.fillStyle = "rgba(255,190,100,.95)"; g.fillRect(x, y - 2 * S, 3 * S, 3 * S);
      g.fillStyle = "rgba(255,170,80,.14)"; g.beginPath(); g.arc(x + 1.5 * S, y, 9 * S, 0, TAU); g.fill();
      for (let k = 1; k < 7; k++) { // the reflection, broken up by the swell
        const ry = y + k * 9 * S, jx = Math.sin(t * 3 + k * 1.7 + lx) * 3 * S;
        g.fillStyle = `rgba(255,180,90,${0.22 - k * 0.028})`; g.fillRect(x + jx - 2 * S, ry, 7 * S, 2 * S);
      }
    }
    // the breakwater and its lighthouse, on the left
    const bwY = cy + 26 * S;
    g.fillStyle = "#07090b";
    g.beginPath(); g.moveTo(-10, bwY + 14 * S);
    for (let i = 0; i <= 16; i++) g.lineTo(lerp(-10, cx - 515 * S, i / 16), bwY - (Math.sin(i * 2.7) * 2 + 3) * S);
    g.lineTo(cx - 500 * S, bwY + 14 * S); g.closePath(); g.fill();
    const lx = cx - 540 * S;
    g.fillStyle = "#0c0f12"; g.beginPath(); g.moveTo(lx - 7 * S, bwY); g.lineTo(lx - 4 * S, bwY - 46 * S); g.lineTo(lx + 4 * S, bwY - 46 * S); g.lineTo(lx + 7 * S, bwY); g.closePath(); g.fill();
    g.fillStyle = "#1c2227"; g.fillRect(lx - 3 * S, bwY - 40 * S, 6 * S, 4 * S);
    const blink = (t % 2.2) < 0.5 ? 1 : 0.15;
    g.fillStyle = `rgba(255,70,50,${blink})`; g.beginPath(); g.arc(lx, bwY - 49 * S, 3.5 * S, 0, TAU); g.fill();
    if (blink > 0.5) { g.fillStyle = "rgba(255,70,50,.15)"; g.beginPath(); g.arc(lx, bwY - 49 * S, 14 * S, 0, TAU); g.fill(); }
    // fires on the docks after the attack, with smoke leaning away
    if (fires > 0) {
      for (const [fx, k] of [[300, 1], [470, 1.3], [690, 0.9]]) {
        const x = cx + fx * S, y = cy + lerp(-50, -12, (fx - 230) / 590) * S - 4 * S, fl = 0.75 + 0.25 * Math.sin(t * 17 + fx);
        for (let i = 0; i < 6; i++) {
          const [a, b, c] = H.smoke[(i + fx) % H.smoke.length], v = frac(t * 0.25 + a);
          puff(g, x + (v * 90 + b * 10) * S * k, y - (10 + v * 150) * S * k, (14 + v * 40) * S * k, [74, 64, 60], 0.5 * (1 - v) * fires);
        }
        g.save(); g.globalCompositeOperation = "lighter";
        const fg = g.createRadialGradient(x, y - 6 * S, 0, x, y - 6 * S, 46 * S * k);
        fg.addColorStop(0, `rgba(255,140,50,${0.4 * fl * fires})`); fg.addColorStop(1, "rgba(255,90,30,0)");
        g.fillStyle = fg; g.beginPath(); g.arc(x, y - 6 * S, 46 * S * k, 0, TAU); g.fill();
        g.fillStyle = `rgba(255,200,110,${0.8 * fl * fires})`; g.beginPath(); g.ellipse(x, y - 6 * S * k, 9 * S * k, 12 * S * k * fl, 0, 0, TAU); g.fill();
        g.fillStyle = `rgba(255,140,60,${0.15 * fires})`; g.fillRect(x - 8 * S, y + 4 * S, 16 * S, 40 * S);
        g.restore();
      }
    }
  }
  // the near quay the camera stands on: concrete edge, bollards, a lamp post, and a moored boat
  function quay(g, w, h, t, S, cx, cy) {
    const bx = cx + 190 * S, by = cy + 222 * S + Math.sin(t * 1.4) * 3 * S, rk = Math.sin(t * 1.1) * 0.03;
    g.save(); g.translate(bx, by); g.rotate(rk);
    g.fillStyle = "#0b0e10";
    g.beginPath(); g.moveTo(-95 * S, -14 * S); g.lineTo(95 * S, -18 * S); g.lineTo(78 * S, 10 * S); g.lineTo(-84 * S, 10 * S); g.closePath(); g.fill();
    g.fillStyle = "#12171a"; g.fillRect(-40 * S, -44 * S, 50 * S, 28 * S);
    g.fillStyle = "rgba(255,200,130,.5)"; g.fillRect(-32 * S, -38 * S, 8 * S, 6 * S); g.fillRect(-16 * S, -38 * S, 8 * S, 6 * S);
    g.strokeStyle = "#0b0e10"; g.lineWidth = 2 * S; g.beginPath(); g.moveTo(-15 * S, -44 * S); g.lineTo(-15 * S, -110 * S); g.stroke();
    g.fillStyle = "rgba(120,255,150,.8)"; g.fillRect(-16.5 * S, -113 * S, 3 * S, 3 * S);
    g.restore();
    const qy = (x) => cy + lerp(QY + 12, QY - 6, x / w) * S;
    g.fillStyle = "#0a0b0c";
    g.beginPath(); g.moveTo(0, qy(0)); g.lineTo(w, qy(w)); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,190,110,.22)"; g.lineWidth = 1.5 * S;
    g.beginPath(); g.moveTo(0, qy(0)); g.lineTo(w, qy(w)); g.stroke();
    g.fillStyle = "#121416";
    for (const x0 of [-620, -180, 410]) { const x = cx + x0 * S, y = qy(x); g.fillRect(x - 9 * S, y - 22 * S, 18 * S, 22 * S); g.beginPath(); g.ellipse(x, y - 22 * S, 13 * S, 4 * S, 0, 0, TAU); g.fill(); }
    // the lamp post and its pool of sodium light
    const px = cx + 640 * S, py = qy(px);
    g.strokeStyle = "#1a1e21"; g.lineWidth = 5 * S;
    g.beginPath(); g.moveTo(px, py); g.lineTo(px, cy + 40 * S); g.lineTo(px - 40 * S, cy + 30 * S); g.stroke();
    const lg = g.createRadialGradient(px - 40 * S, cy + 36 * S, 0, px - 40 * S, cy + 36 * S, 80 * S);
    lg.addColorStop(0, "rgba(255,190,100,.4)"); lg.addColorStop(1, "rgba(255,160,70,0)");
    g.fillStyle = lg; g.fillRect(px - 120 * S, cy - 44 * S, 160 * S, 160 * S);
    g.fillStyle = "#ffd59a"; g.fillRect(px - 48 * S, cy + 31 * S, 16 * S, 4 * S);
  }
  // camera grain and a red REC dot
  function camera(g, w, h, t, S, amt = 1) {
    const bar = Math.max(0, (h - w * 9 / 21) / 2);
    g.fillStyle = `rgba(220,230,240,${0.05 * amt})`;
    for (let i = 0; i < 160; i++) g.fillRect(Math.random() * w, bar + Math.random() * (h - 2 * bar), 1.5, 1.5);
    const fs = Math.max(11, Math.min(15, w / 90));
    g.font = `${fs}px ${MONO}`; g.textBaseline = "top"; g.textAlign = "right";
    if (Math.floor(t * 1.6) % 2 === 0) { g.fillStyle = "#ff4a3a"; g.beginPath(); g.arc(w - 18 - fs * 3.2, bar + 14 + fs * 2.15, fs * 0.32, 0, TAU); g.fill(); }
    g.fillStyle = "rgba(255,178,56,.8)"; g.fillText("REC", w - 18, bar + 14 + fs * 1.6);
    g.textAlign = "left";
  }
  // a bad signal: bright tearing lines across the picture
  function tear(g, w, h, amt) {
    if (amt <= 0.02) return;
    for (let i = 0; i < 10; i++) {
      const y = Math.random() * h, hh = 1 + Math.random() * 8 * amt;
      g.fillStyle = `rgba(${Math.random() < 0.5 ? "200,225,235" : "0,0,0"},${(0.08 + Math.random() * 0.3) * amt})`; g.fillRect(0, y, w, hh);
    }
  }
  // foam where the body meets the water, and the blue of its lights broken up on the sea below it
  function waterline(g, t, S, cx, cy, H, amt, glow) {
    const wl = cy + BY * S, x0 = cx + BX * S;
    for (const [fx, fy, fs, ph] of H.foam) {
      const x = x0 + lerp(-1.05, 0.25, (fx + 1) / 2) * CU * S + Math.sin(t * 1.5 + ph) * 5 * S, y = wl + (fy * 14 - 3) * S;
      g.fillStyle = `rgba(215,228,235,${(0.18 + 0.4 * fs) * amt})`;
      g.beginPath(); g.ellipse(x, y, (10 + 26 * fs) * S, (1.5 + 3 * fs) * S, 0, 0, TAU); g.fill();
    }
    if (glow > 0) {
      g.save(); g.globalCompositeOperation = "lighter";
      for (let i = 0; i < 18; i++) {
        const x = x0 + lerp(-0.9, 0.1, i / 17) * CU * S + Math.sin(t * 2 + i) * 4 * S, y = wl + (8 + (i % 4) * 9) * S;
        g.fillStyle = `rgba(60,150,255,${0.18 * glow * amt})`; g.fillRect(x, y, (14 + (i % 3) * 8) * S, 2 * S);
      }
      g.restore();
    }
  }
  // sheets of water pouring off the body as it rises (the dashes run down)
  function cascade(g, t, S, cx, cy, H, edge, amt) {
    if (amt <= 0) return;
    const wl = cy + BY * S;
    g.save(); g.setLineDash([14 * S, 10 * S]); g.lineDashOffset = -t * 260 * S; g.lineCap = "round";
    for (const [a, b, c] of H.streams) {
      const i = 2 + Math.floor(a * (edge.length - 6)), [ex, ey] = edge[i];
      if (ey > wl) continue;
      const x = ex + (b - 0.5) * 6 * S;
      g.strokeStyle = `rgba(205,220,230,${(0.18 + 0.3 * c) * amt})`; g.lineWidth = (1 + 2.5 * c) * S;
      g.beginPath(); g.moveTo(x, ey); g.quadraticCurveTo(x + 6 * S, (ey + wl) / 2, x + 4 * S, wl); g.stroke();
    }
    g.restore();
  }
  // the creature placed in the picture, cut off at the waterline. rise 0-1: how far out of the water it is
  function placed(g, w, t, S, cx, cy, B, rise, st) {
    const wl = cy + BY * S, k = CU * S, ox = cx + BX * S, oy = wl + (1 - rise) * 1.3 * k;
    g.save();
    g.beginPath(); g.rect(0, 0, w, wl + 1); g.clip();
    g.translate(ox, oy); g.scale(k, k);
    const r = beast(g, { t, ...st }, B);
    g.restore();
    const map = ([x, y]) => [ox + x * k, oy + y * k];
    return { mouth: map(r.mouth), back: r.back.map(map), throat: r.throat.map(map) };
  }
  // cold breath blown out of the mouth on a roar
  function breath(g, S, mouth, dir, amt, t) {
    if (amt <= 0.02) return;
    for (let i = 0; i < 8; i++) {
      const v = frac(t * 1.6 + i / 8), d = v * 170 * S;
      puff(g, mouth[0] + Math.cos(dir) * d, mouth[1] + Math.sin(dir) * d - v * 20 * S, (8 + v * 46) * S, [190, 215, 230], 0.28 * amt * (1 - v));
    }
  }

  // ---------- the sonar ----------
  function sonarBits(seed) {
    const R = rng(seed);
    return {
      speck: Array.from({ length: 170 }, () => [R() * TAU, Math.sqrt(R()), R()]),
      blob: Array.from({ length: 16 }, () => 0.65 + R() * 0.5),
      bed: Array.from({ length: 30 }, () => R()),
    };
  }
  const OM = 6.6; // the sweep, radians a second
  function sonar(g, w, h, t, S, cx, cy, Q, once) {
    g.fillStyle = "#010604"; g.fillRect(0, 0, w, h);
    const sx = cx - 330 * S, sy = cy + 4 * S, R = 268 * S, G = (a) => `rgba(110,255,160,${a})`;
    const grow = ease(t / 2.4), A = -Math.PI / 2 + t * OM;
    const age = (ang) => (((A - ang) % TAU) + TAU) % TAU / OM;
    // the scope face: range rings, bearing ticks
    g.fillStyle = "#02130b"; g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.fill();
    g.strokeStyle = G(0.16); g.lineWidth = 1;
    g.beginPath();
    for (let i = 1; i <= 4; i++) { g.moveTo(sx + R * i / 4, sy); g.arc(sx, sy, R * i / 4, 0, TAU); }
    g.moveTo(sx - R, sy); g.lineTo(sx + R, sy); g.moveTo(sx, sy - R); g.lineTo(sx, sy + R);
    for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, l = i % 6 ? 6 : 12; g.moveTo(sx + Math.cos(a) * R, sy + Math.sin(a) * R); g.lineTo(sx + Math.cos(a) * (R - l * S), sy + Math.sin(a) * (R - l * S)); }
    g.stroke();
    g.strokeStyle = G(0.45); g.lineWidth = 2 * S; g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.stroke();
    const fs = Math.round(11 * S + 4);
    g.font = `${fs}px ${MONO}`; g.fillStyle = G(0.5); g.textAlign = "center"; g.textBaseline = "middle";
    for (const [lab, a] of [["000", -Math.PI / 2], ["090", 0], ["180", Math.PI / 2], ["270", Math.PI]]) g.fillText(lab, sx + Math.cos(a) * (R + 22 * S), sy + Math.sin(a) * (R + 22 * S));
    g.textAlign = "left";
    for (let i = 1; i <= 3; i++) g.fillText(`${i * 2}KM`, sx + 4 * S, sy - R * i / 4 - 8 * S);
    // seabed clutter, lit by the sweep and fading
    for (const [a, r, b] of Q.speck) {
      const al = b * Math.exp(-age(a) * 2.2) * 0.7;
      if (al < 0.03) continue;
      g.fillStyle = G(al); g.fillRect(sx + Math.cos(a) * r * R, sy + Math.sin(a) * r * R, 2 * S, 2 * S);
    }
    // the contact: bearing 035, closing, and bigger on every pass
    const ca = -Math.PI / 2 + 0.61, cd = R * (0.64 - 0.14 * grow), kx = sx + Math.cos(ca) * cd, ky = sy + Math.sin(ca) * cd;
    const size = (7 + 40 * grow) * S, br = Math.exp(-age(ca) * 1.4);
    g.fillStyle = G(0.25 + 0.65 * br); g.strokeStyle = G(0.4 + 0.6 * br); g.lineWidth = 1.5 * S;
    g.beginPath();
    Q.blob.forEach((m, i) => { const a = (i / Q.blob.length) * TAU + ca; const px = kx + Math.cos(a) * size * m * 1.4, py = ky + Math.sin(a) * size * m * 0.8; i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = G(0.35 * br); g.lineWidth = 2 * S; // the echo smeared out behind it
    g.beginPath(); g.arc(sx, sy, cd + size * 1.3, ca - 0.1 - grow * 0.08, ca + 0.1 + grow * 0.08); g.stroke();
    // the sweep and its fading wedge
    for (let i = 0; i < 20; i++) {
      g.fillStyle = G(0.2 * (1 - i / 20));
      g.beginPath(); g.moveTo(sx, sy); g.arc(sx, sy, R, A - (i + 1) * 0.04, A - i * 0.04); g.closePath(); g.fill();
    }
    g.strokeStyle = G(0.95); g.lineWidth = 2 * S;
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(A) * R, sy + Math.sin(A) * R); g.stroke();
    const pass = Math.floor((t * OM - 0.61) / TAU);
    if (pass >= 0) once("ping" + pass, "sonar");
    if (t > 0.7) {
      const a = clamp01((t - 0.7) / 0.2) * (Math.floor(t * 5) % 2 ? 1 : 0.55), b = size * 1.6 + 12 * S;
      brackets(g, kx - b, ky - b, kx + b, ky + b, a, S * 0.8);
      g.font = `${fs}px ${MONO}`; g.fillStyle = `rgba(255,178,56,${a})`; g.textBaseline = "top"; g.fillText("C-01", kx + b + 6 * S, ky - b);
    }
    // the readout on the right
    const x0 = cx + 20 * S, y0 = cy - 262 * S, line = (txt, y, col, size = 16) => { g.font = `${Math.round(size * S + 4)}px ${MONO}`; g.fillStyle = col; g.fillText(txt, x0, y); };
    g.textBaseline = "top";
    line("ACTIVE SONAR // HARBOUR APPROACH", y0, "rgba(255,178,56,.55)", 13);
    line("CONTACT 01", y0 + 34 * S, AMBER);
    const warn = t > 0.9 && Math.floor(t * 4) % 2 === 0;
    line("UNKNOWN CONTACT", y0 + 62 * S, warn ? "#ff5a3c" : AMBER, 34);
    const len = Math.round(lerp(40, 330, grow) + Math.sin(t * 13) * 3), depth = Math.max(60, Math.round(lerp(820, 70, clamp01(t / 2.5))));
    line(`LENGTH   ${String(len).padStart(4)} M`, y0 + 122 * S, AMBER);
    line(`DEPTH    ${String(depth).padStart(4)} M`, y0 + 150 * S, AMBER);
    line(`BEARING   035`, y0 + 178 * S, AMBER);
    line(`ASCENT   ${t > 0.6 && Math.floor(t * 6) % 2 ? "RAPID" : ""}`, y0 + 206 * S, "#ff5a3c");
    line(`CLASS    NO MATCH`, y0 + 234 * S, AMBER);
    // a side view: surface, seabed, and the shape coming up
    const px0 = x0, px1 = cx + 640 * S, py0 = cy + 40 * S, py1 = cy + 250 * S;
    g.strokeStyle = "rgba(255,178,56,.4)"; g.lineWidth = 1; g.strokeRect(px0, py0, px1 - px0, py1 - py0);
    const surf = py0 + 22 * S, bed = (i) => py1 - (12 + Q.bed[i] * 30) * S;
    g.strokeStyle = G(0.6); g.lineWidth = 1.5 * S;
    g.beginPath(); for (let i = 0; i <= 40; i++) { const x = lerp(px0, px1, i / 40); g.lineTo(x, surf + Math.sin(i * 0.9 + t * 3) * 2 * S); } g.stroke();
    g.beginPath(); for (let i = 0; i < 30; i++) g.lineTo(lerp(px0, px1, i / 29), bed(i)); g.stroke();
    g.font = `${fs}px ${MONO}`; g.fillStyle = G(0.6); g.fillText("SURFACE", px0 + 6 * S, py0 + 4 * S);
    for (const [lab, f] of [["250", 0.33], ["500", 0.62]]) { const y = lerp(surf, py1 - 20 * S, f); g.fillText(lab, px1 - 36 * S, y - 6 * S); g.fillRect(px1 - 8 * S, y, 6 * S, 1); }
    const cyy = lerp(py1 - 40 * S, surf + 26 * S, clamp01(t / 2.5)), cxx = lerp(px0, px1, 0.45), cl = (20 + 110 * grow) * S;
    g.fillStyle = G(0.75); g.beginPath(); g.ellipse(cxx, cyy, cl, (5 + 12 * grow) * S, -0.35, 0, TAU); g.fill();
    g.strokeStyle = G(0.25); g.setLineDash([4 * S, 5 * S]); g.beginPath(); g.moveTo(cxx, cyy + 20 * S); g.lineTo(cxx + 30 * S, py1 - 30 * S); g.stroke(); g.setLineDash([]);
  }

  // ---------- Cinema.creature ----------
  function creature({ from = 0 } = {}) {
    const T1 = 2.6, END = 9.2;
    const B = beastBits(41), H = harbourBits(42), Q = sonarBits(43);
    const heard = {};
    const once = (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } };
    return play("creature", END, (g, t, w, h) => {
      const S = fit(w, h), cx = w / 2, cy = h / 2;
      // ---- 1. sonar ----
      if (t < T1) {
        sonar(g, w, h, t, S, cx, cy, Q, once);
        chrome(g, w, h, t, "FEED 01 // SONAR");
        cutIn(g, w, h, t);
        return;
      }
      // ---- 2. the harbour camera ----
      const u = t - T1;
      const bulge = ease((u - 0.3) / 1.2), rise = ease((u - 1.3) / 1.8);
      const rk = Math.sin(Math.PI * clamp01((u - 3.0) / 1.5)); // the roar
      const wp = (u - 3.9) / 1.2, hit = u - 5.1;
      const shake = (rk * 5 + Math.max(0, 1 - hit / 0.9) * (hit > 0 ? 16 : 0) + bulge * (1 - rise) * 2) * S;
      if (u > 0.3) once("bulge", "lost");
      if (u > 1.3) once("rise", "surge");
      if (u > 3.0) once("roar", "roar");
      if (u > 3.95) once("wave", "surge");
      g.save();
      g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      harbour(g, w, h, u, S, cx, cy, H);
      const wl = cy + BY * S, ox = cx + BX * S;
      // the sea bulges, then breaks
      if (bulge > 0 && rise < 1) {
        const rx = (0.3 + 0.75 * bulge) * CU * S, ry = (0.02 + 0.24 * bulge) * CU * S * (1 - rise), mx = ox - 0.25 * CU * S;
        const bg = g.createRadialGradient(mx, wl - ry, 0, mx, wl - ry * 0.3, rx);
        bg.addColorStop(0, "rgba(125,145,155,.9)"); bg.addColorStop(0.45, "rgba(52,66,74,.9)"); bg.addColorStop(1, "rgba(30,40,48,0)");
        g.fillStyle = bg; g.beginPath(); g.ellipse(mx, wl, rx, ry, 0, Math.PI, TAU); g.fill();
        for (const [fx, fy, fs] of H.foam) { // water sheeting off it
          g.fillStyle = `rgba(215,228,235,${0.45 * fs * bulge * (1 - rise)})`;
          g.beginPath(); g.ellipse(mx + fx * rx * 0.95, wl - (1 - fx * fx) * ry * fy * 0.8, (6 + 16 * fs) * S, (1.5 + 2 * fs) * S, 0, 0, TAU); g.fill();
        }
        if (bulge > 0.6) for (let i = 0; i < 5; i++) puff(g, mx + (i - 2) * rx * 0.25, wl - ry * (0.9 - Math.abs(i - 2) * 0.15), (20 + 14 * i % 3) * S, [190, 205, 212], 0.25 * (bulge - 0.6) / 0.4 * (1 - rise));
      }
      let pose = null;
      if (rise > 0) {
        const pitch = lerp(0.35, 0.08, rise) + 0.06 * Math.sin(u * 1.3) - 0.5 * rk;
        pose = placed(g, w, u, S, cx, cy, B, rise, { pitch, jaw: rk, lift: rk, sway: 0.05 * Math.sin(u * 0.9) - 0.15 * rk, glow: 0.4 + 0.6 * rise + 0.4 * rk });
        cascade(g, u, S, cx, cy, H, pose.back.concat(pose.throat), clamp01((u - 1.4) / 0.3) * (1 - clamp01((u - 3.4) / 1.4)));
        waterline(g, u, S, cx, cy, H, Math.min(1, rise * 2), 0.5 + 0.5 * rise);
        // a ring of foam pushed out as it comes up
        const rr = (0.6 + 0.9 * rise) * CU * S;
        g.strokeStyle = `rgba(220,232,238,${0.4 * (1 - rise * 0.6)})`; g.lineWidth = 2 * S;
        g.beginPath(); g.ellipse(ox - 0.3 * CU * S, wl + 4 * S, rr, rr * 0.07, 0, 0, TAU); g.stroke();
      }
      if (pose && rk > 0) {
        const m = pose.mouth;
        breath(g, S, m, -0.35, rk, u);
        // the roar's push flattening the sea in a ring
        const sw = (u - 3.1) / 1.4;
        if (sw > 0 && sw < 1) { g.strokeStyle = `rgba(200,220,230,${0.5 * (1 - sw)})`; g.lineWidth = 2 * S; g.beginPath(); g.ellipse(ox, wl + 6 * S, (100 + 900 * sw) * S, (8 + 60 * sw) * S, 0, 0, TAU); g.stroke(); }
      }
      // the wave rolls in at the harbour
      if (wp > 0 && wp < 1) {
        const p = easeIn(wp), N = 36, top = [], foot = [];
        for (let i = 0; i <= N; i++) {
          const x = -20 + (w + 40) * (i / N), d = (x - ox) / w;
          const y = cy + lerp(BY + 10, QY + 12, p) * S - d * d * 160 * S * (1 - 0.4 * p);
          const hh = (10 + 150 * p) * S * (1 - 0.35 * d * d) + Math.sin(i * 1.3 + u * 6) * 4 * S;
          top.push([x, y - hh]); foot.push([x, y + 4 * S]);
        }
        const wg = g.createLinearGradient(0, top[N >> 1][1], 0, foot[N >> 1][1]);
        wg.addColorStop(0, "#8ea1ab"); wg.addColorStop(0.18, "#2c3c45"); wg.addColorStop(1, "#091116");
        g.fillStyle = wg;
        g.beginPath(); top.forEach((q) => g.lineTo(...q)); for (let i = N; i >= 0; i--) g.lineTo(...foot[i]); g.closePath(); g.fill();
        g.strokeStyle = "rgba(150,175,188,.12)"; g.lineWidth = 2 * S; // streaks down the face
        g.beginPath(); for (let i = 1; i < N; i += 2) { g.moveTo(top[i][0], top[i][1] + 10 * S); g.lineTo(foot[i][0] + 8 * S, foot[i][1] - 4 * S); } g.stroke();
        g.strokeStyle = `rgba(230,240,245,${0.55 + 0.4 * p})`; g.lineWidth = (2 + 7 * p) * S;
        g.beginPath(); top.forEach((q) => g.lineTo(...q)); g.stroke();
        for (let i = 0; i <= N; i++) puff(g, top[i][0], top[i][1] - 6 * S * p, (8 + 40 * p) * S, [210, 222, 228], 0.32 * p);
      }
      quay(g, w, h, u, S, cx, cy);
      // it hits the quay: spray goes up and over the camera
      if (hit > 0) {
        for (const [x, v, s] of H.spray) {
          const age = hit * (0.8 + v * 0.6), px = cx + x * 820 * S, py = cy + QY * S - (age * (260 + v * 300) - age * age * 220) * S;
          puff(g, px, py, (30 + s * 70 + age * 40) * S, [205, 215, 222], 0.55 * Math.max(0, 1 - age / 1.7));
        }
        if (hit < 0.35) { g.fillStyle = `rgba(225,235,240,${0.6 * (1 - hit / 0.35)})`; g.fillRect(0, 0, w, h); }
        for (const [dx, dy, r] of H.drops) { // water left on the lens
          const x = dx * w, y = dy * h, rr = r * S;
          g.fillStyle = "rgba(190,210,225,.06)"; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
          g.strokeStyle = "rgba(220,235,245,.16)"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, rr, 0.6, 2.8); g.stroke();
          g.fillStyle = "rgba(240,248,255,.3)"; g.beginPath(); g.arc(x - rr * 0.35, y - rr * 0.4, rr * 0.15, 0, TAU); g.fill();
        }
      }
      g.restore();
      tear(g, w, h, rk * 0.6 + (hit > 0 ? Math.max(0, 1 - hit / 0.7) : 0));
      if (hit > 0.05) {
        const a = clamp01((hit - 0.05) / 0.4), ty = cy + 150 * S;
        g.fillStyle = `rgba(0,0,0,${0.45 * a})`; g.fillRect(0, ty - 60 * S, w, 140 * S);
        bigText(g, w, ty, S, [["SOMETHING IN THE WATER", 50, "rgba(255,178,56,A)"], ["Name the water it rose from to drive it back", 22, "rgba(220,235,255,A)"]], a);
      }
      camera(g, w, h, u, S);
      chrome(g, w, h, t, "FEED 02 // HARBOUR CAMERA");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.6, from });
  }

  // ---------- Cinema.creatureEnd ----------
  function creatureEnd({ by = "", from = 0 } = {}) {
    const END = 6.2;
    const B = beastBits(41), H = harbourBits(42);
    const heard = {};
    const once = (k, name) => { if (!heard[k]) { heard[k] = true; snd(name); } };
    const who = by ? `${String(by)} named the water` : "You named the water";
    return play("creature", END, (g, t, w, h) => {
      const S = fit(w, h), cx = w / 2, cy = h / 2, u = t;
      const recoil = ease(u / 0.35) * (1 - ease((u - 0.9) / 0.6));
      const rk = Math.sin(Math.PI * clamp01((u - 0.9) / 1.4));
      const sk = easeIn((u - 2.3) / 1.6), rise = 1 - sk;
      const pool = clamp01((u - 2.9) / 0.8) * (1 - 0.6 * clamp01((u - 5.0) / 1.2));
      const shake = (recoil * 7 + rk * 4 + sk * (1 - sk) * 10) * S;
      if (u > 0.05) once("hit", "lost");
      if (u > 0.9) once("roar", "roar");
      if (u > 2.4) once("sink", "surge");
      g.save();
      g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      harbour(g, w, h, u + 20, S, cx, cy, H, { fires: 1 });
      const wl = cy + BY * S, ox = cx + BX * S, px = ox - 0.15 * CU * S;
      // the whirlpool it leaves: dark eye, spiral arms of foam turning
      if (pool > 0) {
        const R0 = (0.95 - 0.25 * clamp01((u - 3) / 3)) * CU * S, flat = 0.13;
        g.fillStyle = `rgba(2,5,7,${0.8 * pool})`; g.beginPath(); g.ellipse(px, wl + 6 * S, R0 * 0.3, R0 * 0.3 * flat, 0, 0, TAU); g.fill();
        g.lineCap = "round";
        for (let arm = 0; arm < 6; arm++) {
          g.beginPath();
          for (let k = 0; k <= 26; k++) {
            const f = k / 26, r = R0 * (0.2 + 0.8 * f), a = arm * (TAU / 6) + f * 3.2 - u * 2.4;
            g.lineTo(px + Math.cos(a) * r, wl + 6 * S + Math.sin(a) * r * flat);
          }
          g.strokeStyle = `rgba(215,228,235,${0.55 * pool})`; g.lineWidth = 3.2 * S; g.stroke();
        }
        for (const [fx, fy, fs, ph] of H.foam) {
          const r = R0 * (0.25 + 0.85 * fy), a = ph - u * (2.8 / (0.4 + fy));
          g.fillStyle = `rgba(220,232,238,${(0.2 + 0.4 * fs) * pool})`;
          g.beginPath(); g.ellipse(px + Math.cos(a) * r, wl + 6 * S + Math.sin(a) * r * flat, (6 + 14 * fs) * S, (1.5 + 2 * fs) * S, 0, 0, TAU); g.fill();
        }
      }
      if (rise > 0.01) {
        const pitch = 0.1 - 0.45 * recoil - 0.7 * rk + 1.2 * sk;
        const pose = placed(g, w, u, S, cx, cy, B, rise, { pitch, jaw: Math.max(rk * 0.85, recoil * 0.3), lift: rk * 0.7, sway: -0.45 * recoil - 0.1 * rk + 0.5 * sk, glow: (0.9 + 0.3 * rk) * (1 - sk * 0.8), flick: 0.25 + 0.5 * sk });
        if (rk > 0) breath(g, S, pose.mouth, -0.5, rk * 0.8, u);
        waterline(g, u, S, cx, cy, H, 1, 0.6 * (1 - sk));
        // water heaving up as it goes under
        if (sk > 0) {
          for (const [x, v, s] of H.columns) {
            const a = u - 2.3 - v * 0.6;
            if (a < 0 || a > 1.6) continue;
            const qx = ox + lerp(-1.0, 0.3, (x + 1) / 2) * CU * S, qy = wl - (a * 220 - a * a * 140) * S * (0.5 + s);
            puff(g, qx, Math.min(wl, qy), (14 + 22 * s + a * 20) * S, [205, 218, 226], 0.4 * (1 - a / 1.6));
          }
        }
      }
      // the splash ring when the head goes under
      const sp = (u - 3.6) / 1.6;
      if (sp > 0 && sp < 1) { g.strokeStyle = `rgba(225,235,240,${0.55 * (1 - sp)})`; g.lineWidth = 3 * S; g.beginPath(); g.ellipse(px, wl + 4 * S, (80 + 700 * ease(sp)) * S, (6 + 50 * ease(sp)) * S, 0, 0, TAU); g.stroke(); }
      quay(g, w, h, u, S, cx, cy);
      g.restore();
      tear(g, w, h, recoil * 0.8 + rk * 0.3);
      if (u > 3.9) {
        const a = clamp01((u - 3.9) / 0.5), ty = cy + 150 * S;
        g.fillStyle = `rgba(0,0,0,${0.4 * a})`; g.fillRect(0, ty - 60 * S, w, 140 * S);
        bigText(g, w, ty, S, [["DRIVEN BACK", 52, "rgba(255,178,56,A)"], [who, 24, "rgba(220,235,255,A)"]], a);
      }
      camera(g, w, h, u, S);
      chrome(g, w, h, t, "FEED 03 // HARBOUR CAMERA");
      cutIn(g, w, h, u);
    }, { fadeOut: 0.7, from });
  }

  Object.assign(window.Cinema, { creature, creatureEnd });
})();
