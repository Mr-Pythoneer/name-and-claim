// Spies: shared by the page (solo and the shared world) and the server (loaded with vm, like war.js and tech.js).
// Pay gold and send a spy into a rival's country. The spy has to report the places around it: up to `names` of its
// land neighbours, one at a time, filled up with its coast waters when it has fewer neighbours. A wrong name gets the
// spy caught (the gold is lost, and the rival has to wait `caughtWait` s before trying that owner again). All right,
// and a spy ring runs on that owner for `ringSecs`: you see their numbers, and you fight them more cheaply.
(function () {
  const SPY = {
    gold: 40,          // what a spy costs, paid when it sets off
    names: 3,          // places to name, at most
    ringSecs: 180,     // how long a ring lasts (game seconds in solo, real seconds on the server)
    caughtWait: 60,    // after a spy is caught: seconds before you can send another at that owner
    cut: 0.8,          // Classic: claims and sieges on the owner's land cost 20% less
    boost: 1.2,        // World War: your armies fight 20% harder in battles against the owner (aBoost)
    soonSecs: 10,      // solo: a caught spy brings the rival's next attack on you to within about this many seconds
    // the places a spy has to name for country k, in the order they're asked:
    //   neighbours: k's land neighbours on the current map; coasts: k's coast waters on the current map;
    //   more: anything else to fall back on (all its neighbours and coasts), so there's always at least one place
    places(neighbours, coasts, more, rnd) {
      const r = rnd || Math.random;
      const mix = (a) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
      const out = mix(neighbours).slice(0, SPY.names);
      if (out.length < SPY.names) out.push(...mix(coasts).slice(0, SPY.names - out.length));
      if (!out.length) out.push(...mix(more).slice(0, 1));
      return out;
    },
  };
  window.SPY = SPY;
})();
