// World War battle plans and supply lines, shared by the page (solo and the shared world) and the server.
//
// Battle plans (picked on the attack panel next to the normal attack):
//   Waves: the attacking force splits into 2 to 5 waves that land one after another, `waves.gap` seconds apart. Each
//     wave is ordered by typing the target's name; a wrong name calls off the waves not yet ordered. A later wave that
//     reaches a battle still going on there joins the attackers: +10% attack each, up to +30%, and the defenders can't
//     rally until `waves.hold` seconds after the last wave.
//   Combined assault: a land, a sea and an air group from different countries of yours, timed to land at the same
//     moment. The name is typed once per group. Two groups landing within `combined.together` seconds of each other
//     give +20% attack, all three +40%. The air group has no airlift limit.
// Supply lines: every army on its way to, or fighting in, a country its owner doesn't hold draws a line back to the
//   nearest country its owner holds (one with a Depot if it isn't much further). It's cut while a country it passes
//   through is held by an enemy, or for `raid.cut` seconds after an enemy raids a country on it. An army that is cut
//   off, or whose owner has run out of supplies, loses 2% of its troops every 5 s and fights at 0.7.
// Battles carry: waveJoins (waves that joined), arms ({ planId: [arrival times] }), noRally (time the defenders can
// rally again), aPlan (the multiplier this file put into aBoost, so other effects on aBoost are kept).
(function () {
  const XY = () => window.COUNTRY_XY || {};
  const gap = (a, b) => { const p = XY()[a], q = XY()[b]; return p && q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : Infinity; };

  const P = {
    waves: { min: 2, max: 5, gap: 12, boost: 0.1, maxBoost: 0.3, hold: 12 },
    combined: { together: 3, boost: [0, 0, 0.2, 0.4], arms: ["land", "sea", "air"] },
    window: 90,          // seconds to finish ordering a plan before the rest is called off
    // supply lines
    line: { perTroop: 0.1, perUnit: 1 / 400, depotReach: 1.5, hostileCost: 3 },
    attrition: { share: 0.02, every: 5 },
    outPower: 0.7,
    raid: { gold: 30, miss: 15, range: 320, cut: 60, cooldown: 30 },
    aiRaid: { every: [150, 270], retry: [40, 70] }, // solo rivals: seconds between raid attempts, and after finding nothing

    // what a supply line costs at launch: troops x (a flat part + the line's length in map units)
    lineCost(n, d) { return n > 0 ? Math.ceil(n * (P.line.perTroop + (d || 0) * P.line.perUnit)) : 0; },
    // supplies a second while a battle goes on
    trickle(n) { return 0.08 + 0.003 * Math.max(0, n || 0); },

    // n troops in w waves, the bigger ones first
    waveSizes(n, w) {
      n = Math.floor(n); w = Math.max(1, Math.floor(w));
      const base = Math.floor(n / w), out = [];
      for (let i = 0; i < w; i++) out.push(base + (i < n % w ? 1 : 0));
      return out;
    },
    waveBonus(joins) { return Math.min(P.waves.maxBoost, P.waves.boost * (joins || 0)); },
    // how many arms of one plan landed together: the most within `together` seconds of each other
    armsTogether(times) {
      const t = (times || []).slice().sort((a, b) => a - b);
      let best = 0;
      for (let i = 0; i < t.length; i++) { let c = 0; for (let j = i; j < t.length && t[j] - t[i] <= P.combined.together; j++) c++; best = Math.max(best, c); }
      return best;
    },
    armsBonus(arms) {
      let best = 0;
      for (const id in arms || {}) best = Math.max(best, P.combined.boost[Math.min(3, P.armsTogether(arms[id]))] || 0);
      return best;
    },
    // the whole multiplier a battle's attackers get from this file
    mult(b, out) { return (1 + P.waveBonus(b.waveJoins)) * (1 + P.armsBonus(b.arms)) * (out ? P.outPower : 1); },
    // put it into aBoost without touching what else is there (research, spies, seasons)
    apply(b, m) {
      const old = b.aPlan || 1;
      if (Math.abs(old - m) < 1e-9) return;
      b.aBoost = ((b.aBoost || 1) / old) * m;
      b.aPlan = m;
    },
    // an army of a plan has reached its target. had: whether its owner was already attacking there. t: the clock
    arrived(b, army, had, t) {
      const pl = army.plan;
      if (!b || !pl || b.att !== army.owner) return;
      if (pl.kind === "waves") {
        if (had) b.waveJoins = (b.waveJoins || 0) + 1;
        b.noRally = Math.max(b.noRally || 0, t + P.waves.hold); // no rally while fresh waves keep arriving
      } else if (pl.kind === "combined") {
        b.arms = b.arms || {};
        (b.arms[pl.id] = b.arms[pl.id] || []).push(t);
      }
    },
    // the forecast bonus for a plan before it starts
    planBoost(kind, count) {
      if (kind === "waves") return 1 + P.waveBonus(Math.max(0, count - 1));
      if (kind === "combined") return 1 + (P.combined.boost[Math.min(3, count)] || 0);
      return 1;
    },

    // ---- supply lines ----
    // The line from `to` back to the nearest country its owner holds. g: { owns(k), lands() -> owner's countries,
    // next(k) -> neighbours by land or a sea the owner sails, ok(k) -> can be crossed (not nuked), hostile(k),
    // depot(k) -> level }. Enemy land counts 3 times its length, so a line goes round it if it can.
    // Returns { base, path: [base, ..., to], dist } (dist: real map length) or null if the owner holds nothing.
    supplyLine(to, g) {
      const d = { [to]: 0 }, prev = {}, done = new Set(), open = [to], found = [];
      let limit = Infinity;
      while (open.length) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (d[open[i]] < d[open[bi]]) bi = i;
        const k = open.splice(bi, 1)[0];
        if (done.has(k)) continue;
        if (d[k] > limit) break;
        done.add(k);
        if (k !== to && g.owns(k)) {
          found.push(k);
          if (limit === Infinity) limit = d[k] * P.line.depotReach;
          continue; // a line ends at the first of the owner's countries it meets
        }
        for (const n of g.next(k) || []) {
          if (done.has(n) || !g.ok(n)) continue;
          const c = d[k] + gap(k, n) * (g.hostile(n) && !g.owns(n) ? P.line.hostileCost : 1);
          if (d[n] == null || c < d[n]) { d[n] = c; prev[n] = k; open.push(n); }
        }
      }
      let base = found.find((k) => g.depot(k)) || found[0];
      let path;
      if (base) { path = [base]; while (path[path.length - 1] !== to) path.push(prev[path[path.length - 1]]); }
      else { // no way over land or a sea it sails: straight back to the nearest country it holds
        const lands = g.lands().filter((k) => k !== to);
        if (!lands.length) return null;
        base = lands.reduce((m, k) => (gap(k, to) < gap(m, to) ? k : m));
        path = [base, to];
      }
      let dist = 0;
      for (let i = 1; i < path.length; i++) dist += gap(path[i - 1], path[i]);
      return { base, path, dist: Math.round(dist) };
    },
    // why a line is cut right now, or null. hostileAt(k): an enemy holds k; raidedAt(k): an enemy raid on k is on
    cutWhy(line, hostileAt, raidedAt) {
      if (!line) return "none";
      const p = line.path;
      for (let i = 1; i < p.length - 1; i++) if (hostileAt(p[i])) return "enemy";
      for (const k of p) if (raidedAt(k)) return "raid";
      return null;
    },
    // a raid's targets: countries on enemy lines. raidable(line) says whether that line's owner is an enemy
    onLine(lines, k, raidable) { return (lines || []).filter((l) => l.path.includes(k) && raidable(l)); },
  };
  window.PLANS = P;
})();
