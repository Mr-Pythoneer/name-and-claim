// Sound effects, made on the spot with Web Audio: no sound files, nothing downloaded.
// Sound.play(name): raid (your land under attack), police (a revolt), alarm (nuclear war), claim, held, lost, wrong, tick, beep.
// The browser only allows sound after a click or key press, so the first one unlocks it.
(function () {
  const KEY = "nameclaim.sound";
  let on = true;
  try { on = localStorage.getItem(KEY) !== "off"; } catch { /* storage blocked: sound stays on */ }
  let ac = null, master = null, noise = null;
  const busy = {}; // name -> time it finishes, so a siren never stacks on itself

  function ctx() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.5;
      const comp = ac.createDynamicsCompressor(); // keeps sirens on top of each other from clipping
      master.connect(comp); comp.connect(ac.destination);
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => { if (on) ctx(); }, { passive: true });

  // one oscillator through an optional low-pass filter, with an attack/release envelope
  function voice(type, t0, dur, peak, { lp, out } = {}) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.08, dur / 4));
    g.gain.setValueAtTime(peak, t0 + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = o;
    if (lp) { const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; o.connect(f); node = f; }
    node.connect(g); g.connect(out || master);
    o.start(t0); o.stop(t0 + dur + 0.05);
    return o.frequency;
  }
  function note(freq, t0, dur, peak = 0.25, type = "sine") { voice(type, t0, dur, peak).setValueAtTime(freq, t0); }
  function noiseBuf() {
    if (noise) return noise;
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noise;
  }

  const SOUNDS = {
    // air-raid siren: winds up, holds, winds down, with a little wobble
    raid(t) {
      const dur = 3.4;
      for (const [type, mult, peak] of [["sawtooth", 1, 0.12], ["sine", 2, 0.06]]) {
        const f = voice(type, t, dur, peak, { lp: 1400 });
        f.setValueAtTime(140 * mult, t);
        f.exponentialRampToValueAtTime(560 * mult, t + 1.3);
        f.setValueAtTime(560 * mult, t + 2.1);
        f.exponentialRampToValueAtTime(200 * mult, t + dur);
        const lfo = ac.createOscillator(), lg = ac.createGain();
        lfo.frequency.value = 5.5; lg.gain.value = 6 * mult;
        lfo.connect(lg); lg.connect(f); lfo.start(t); lfo.stop(t + dur);
      }
      return dur;
    },
    // police wail: rises and falls twice
    police(t) {
      const dur = 2.6, f = voice("triangle", t, dur, 0.2, { lp: 3000 });
      f.setValueAtTime(650, t);
      for (let i = 0; i < 2; i++) {
        f.linearRampToValueAtTime(1450, t + i * 1.3 + 0.55);
        f.linearRampToValueAtTime(650, t + (i + 1) * 1.3);
      }
      return dur;
    },
    // klaxon: three rising honks
    alarm(t) {
      for (let i = 0; i < 3; i++) {
        const s = t + i * 0.7, f = voice("sawtooth", s, 0.55, 0.13, { lp: 1800 });
        f.setValueAtTime(260, s); f.exponentialRampToValueAtTime(520, s + 0.5);
      }
      return 2.1;
    },
    claim(t) { note(659, t, 0.18); note(988, t + 0.09, 0.3); return 0.4; },
    held(t) { [523, 659, 784, 1047].forEach((n, i) => note(n, t + i * 0.09, 0.35, 0.2, "triangle")); return 0.7; },
    wrong(t) { const f = voice("square", t, 0.28, 0.08, { lp: 900 }); f.setValueAtTime(140, t); f.linearRampToValueAtTime(100, t + 0.28); return 0.3; },
    tick(t) { note(1200, t, 0.05, 0.12, "square"); return 0.06; },
    beep(t) { note(880, t, 0.12, 0.18); note(880, t + 0.18, 0.12, 0.18); return 0.35; },
    // land lost: a low thud with a rumble
    lost(t) {
      const f = voice("sine", t, 0.9, 0.4); f.setValueAtTime(110, t); f.exponentialRampToValueAtTime(35, t + 0.9);
      const src = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noiseBuf(); lp.type = "lowpass"; lp.frequency.value = 300;
      g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      src.connect(lp); lp.connect(g); g.connect(master); src.start(t); src.stop(t + 0.85);
      return 0.9;
    },
  };

  function play(name) {
    if (!on || !SOUNDS[name] || !ctx() || ac.state !== "running") return;
    const t = ac.currentTime + 0.02;
    if ((busy[name] || 0) > t) return;
    try { busy[name] = t + SOUNDS[name](t); } catch (e) { console.warn("sound", name, e); } // an old browser missing a node type: stay quiet
  }
  function set(v) {
    on = !!v;
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* not kept */ }
    if (on) ctx();
    document.dispatchEvent(new CustomEvent("soundchange"));
  }
  window.Sound = { play, set, toggle: () => set(!on), get on() { return on; }, get state() { return ac ? ac.state : "not started"; }, names: Object.keys(SOUNDS) };
})();
