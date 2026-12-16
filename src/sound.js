// Sound effects, made on the spot with Web Audio: no sound files, nothing downloaded.
// Sound.play(name): raid (your land under attack), police (a revolt), alarm (nuclear war), claim, held, lost, wrong, tick, beep,
// launch (an army sets off), and for the cutscenes engine, whistle, boom, missile, rift, warp.
// The browser only allows sound after a click or key press, so the first one unlocks it.
// Browsers also put audio to sleep (tab in the background, laptop asleep, headphones swapped), so a sound
// that arrives while it's asleep waits for it to wake instead of being dropped.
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
    wake();
    return ac;
  }
  // "interrupted" is Safari's word for asleep
  let waking = null;
  function wake() {
    if (!ac || ac.state === "running" || ac.state === "closed") return Promise.resolve();
    if (!waking) {
      waking = Promise.resolve().then(() => ac.resume()).catch(() => {}).finally(() => { waking = null; });
    }
    return waking;
  }
  // Safari only really unlocks audio once something has played inside a click, so play one silent sample
  let unlocked = false;
  function unlock() {
    if (!on || !ctx()) return;
    if (unlocked) return;
    try {
      const src = ac.createBufferSource();
      src.buffer = ac.createBuffer(1, 1, ac.sampleRate);
      src.connect(ac.destination); src.start(0);
      unlocked = true;
    } catch { /* try again on the next click */ }
  }
  // capture phase, so a handler that stops the event can't swallow the unlock
  for (const ev of ["pointerdown", "keydown", "touchend", "click"]) addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && on && ac) wake(); });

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
    // air-raid siren: a motor-driven siren spinning up, holding and running down. Two rotor tones a minor third
    // apart (the wartime two-tone chord) plus air rushing through the ports. The pitch eases in and out the way a
    // spinning rotor does, and it gets louder as it speeds up. No vibrato: a real siren swells, it doesn't wobble.
    raid(t) {
      const dur = 3.3, low = 115, top = 480, down = t + 2.0;
      const bus = ac.createGain(), lp = ac.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = 2400; lp.Q.value = 0.4;
      bus.gain.setValueAtTime(0.15, t);
      bus.gain.linearRampToValueAtTime(1, t + 0.9); // louder as the rotor speeds up
      bus.gain.setValueAtTime(1, down);
      bus.gain.linearRampToValueAtTime(0, t + dur); // and fades as it runs down
      bus.connect(lp); lp.connect(master);
      const spin = (p, mult) => { // the rotor's speed: quick at first, then levelling off; the same on the way down
        p.setValueAtTime(low * mult, t);
        p.setTargetAtTime(top * mult, t, 0.4);
        p.setTargetAtTime(low * 0.85 * mult, down, 0.45);
      };
      for (const [mult, peak, type] of [[1, 0.11, "triangle"], [1.19, 0.08, "triangle"], [2, 0.018, "sine"]]) { // 1.19: a minor third
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = type; g.gain.value = peak;
        spin(o.frequency, mult);
        o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
      }
      const air = ac.createBufferSource(), bp = ac.createBiquadFilter(), ag = ac.createGain(); // air through the ports
      air.buffer = noiseBuf(); air.loop = true;
      bp.type = "bandpass"; bp.Q.value = 5; spin(bp.frequency, 1.6);
      ag.gain.value = 0.06;
      air.connect(bp); bp.connect(ag); ag.connect(bus); air.start(t); air.stop(t + dur + 0.05);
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
    // an army sets off: two short bugle-like notes, a fourth apart
    launch(t) { note(392, t, 0.13, 0.16, "triangle"); note(523, t + 0.11, 0.24, 0.16, "triangle"); return 0.36; },
    // cutscenes (src/cinema.js): a bomber's engines droning past
    engine(t) {
      const dur = 2.2, lp = ac.createBiquadFilter(), g = ac.createGain();
      lp.type = "lowpass"; lp.frequency.value = 380; lp.connect(g); g.connect(master);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.5); g.gain.setValueAtTime(0.22, t + dur - 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      for (const f of [62, 65.5, 124]) { const o = ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
      const n = ac.createBufferSource(), ng = ac.createGain(); n.buffer = noiseBuf(); n.loop = true; ng.gain.value = 0.35; n.connect(ng); ng.connect(lp); n.start(t); n.stop(t + dur + 0.05);
      return dur;
    },
    // a falling bomb's whistle, dropping in pitch
    whistle(t) { const f = voice("sine", t, 1.3, 0.1); f.setValueAtTime(1900, t); f.exponentialRampToValueAtTime(420, t + 1.3); return 1.3; },
    // a nuclear blast: a crack, then a long low roar rolling away
    boom(t) {
      const dur = 4.5;
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      n.buffer = noiseBuf(); n.loop = true; lp.type = "lowpass";
      lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(90, t + 1.2); lp.frequency.exponentialRampToValueAtTime(50, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.03); g.gain.exponentialRampToValueAtTime(0.25, t + 1.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(g); g.connect(master); n.start(t); n.stop(t + dur + 0.05);
      const f = voice("sine", t, 3, 0.5); f.setValueAtTime(70, t); f.exponentialRampToValueAtTime(24, t + 3);
      return dur;
    },
    // a rift tearing open in space: a deep detuned drone that swells, with a slow rising whine on top
    rift(t) {
      const dur = 3.4, lp = ac.createBiquadFilter(), g = ac.createGain();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(200, t); lp.frequency.exponentialRampToValueAtTime(900, t + 2.4);
      lp.connect(g); g.connect(master);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 1.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      for (const f of [41, 43.5, 82.4]) { const o = ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
      const w = voice("sine", t, dur, 0.05); w.setValueAtTime(300, t); w.exponentialRampToValueAtTime(1400, t + dur);
      return dur;
    },
    // a ship jumping away: a fast sweep up, then a thump
    warp(t) {
      const f = voice("sawtooth", t, 0.7, 0.12); f.setValueAtTime(90, t); f.exponentialRampToValueAtTime(2400, t + 0.6);
      const k = voice("sine", t + 0.6, 0.5, 0.5); k.setValueAtTime(90, t + 0.6); k.exponentialRampToValueAtTime(30, t + 1.1);
      return 1.1;
    },
    // a missile lifting off: a rising hiss
    missile(t) {
      const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      n.buffer = noiseBuf(); bp.type = "bandpass"; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2600, t + 0.9);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
      n.connect(bp); bp.connect(g); g.connect(master); n.start(t); n.stop(t + 1);
      return 0.5;
    },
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

  const LEAD = 0.06; // schedule a little ahead so a busy frame can't clip the start
  const waiting = {}; // sounds held while the audio wakes up
  function now(name) {
    const t = ac.currentTime + LEAD;
    if ((busy[name] || 0) > t) return;
    try { busy[name] = t + SOUNDS[name](t); } catch (e) { console.warn("sound", name, e); } // an old browser missing a node type: stay quiet
  }
  function play(name) {
    if (!on || !SOUNDS[name] || !ctx()) return;
    if (ac.state === "running") return now(name);
    // asleep: wake it and play then, unless waking takes so long the sound is no longer news
    if (waiting[name]) return;
    const asked = Date.now();
    waiting[name] = true;
    wake().then(() => {
      delete waiting[name];
      if (on && ac.state === "running" && Date.now() - asked < 2500) now(name);
    });
  }
  function set(v) {
    on = !!v;
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* not kept */ }
    if (on) ctx();
    document.dispatchEvent(new CustomEvent("soundchange"));
  }
  // more sounds from other files (the extra cutscenes): fn(t, k) schedules it at audio time t and returns its length.
  // k = { ac, out, voice(type, t0, dur, peak, { lp }) -> frequency param, note(freq, t0, dur, peak, type), noise() -> 1 s buffer }
  function define(name, fn) {
    SOUNDS[name] = (t) => fn(t, { ac, out: master, voice, note, noise: noiseBuf });
  }
  window.Sound = { play, set, define, toggle: () => set(!on), get on() { return on; }, get state() { return ac ? ac.state : "not started"; }, get unlocked() { return unlocked; }, get names() { return Object.keys(SOUNDS); } };
})();
