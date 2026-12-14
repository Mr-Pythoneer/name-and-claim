// World War occupation and encirclement, shared by the page (solo and the shared world) and the server.
// Classic rules have neither.
//
// Occupation: a country taken in battle (from a player, an AI rival or unclaimed land) starts out occupied. It makes
//   `start` (25%) of its normal gold, supplies and troop training, rising evenly to 100% over `secs` (4 minutes), or
//   `freeSecs` (2 minutes) for land nobody held. A founding capital, land the host hands out and land gained by trade
//   are never occupied. If the previous owner takes it back while it's still occupied, the occupation just ends: they're
//   liberating their own land. While it's occupied, partisans kill `partisan.share` of its garrison (at least one
//   soldier) every `pulse` seconds whenever the garrison is below `minTroops`, and no troops train there meanwhile. If
//   the garrison reaches nothing, the country rises up and goes unclaimed.
//   A record: { o: occupier, prev: who held it before (null for unclaimed land), t0: game seconds when taken,
//   secs: seconds to settle, pt: game seconds of the next partisan attack }. A record whose `o` no longer holds the
//   country is stale and counts for nothing.
// Encirclement: a country is cut off when no path joins it to its owner's capital through land held by the owner or an
//   ally (over land borders), or across a sea the owner has charted whose two coasts there are the owner's or an ally's.
//   No Port is needed: supply ships can land anywhere you hold. The capital is never cut off, and without a capital
//   nothing is. A cut-off country trains no troops, makes `cut.output` (half) of its gold and supplies, builds nothing,
//   and loses `cut.share` of its garrison every `pulse` seconds.
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const O = {
    start: 0.25,        // share of normal output right after it's taken
    secs: 240,          // seconds to settle land taken from someone
    freeSecs: 120,      // unclaimed land settles twice as fast
    pulse: 10,          // seconds between partisan attacks, and between losses in a cut-off country
    partisan: { share: 0.01, min: 3, ofNeutral: 0.3 },
    cut: { output: 0.5, share: 0.01 },

    // ---- occupation ----
    occupy(o, prev, t) { const secs = prev ? O.secs : O.freeSecs; return { o, prev: prev || null, t0: t, secs, pt: t + O.pulse }; },
    // the previous owner taking it back ends the occupation at once
    liberates(rec, who) { return !!rec && !!rec.prev && rec.prev === who; },
    frac(rec, t) { return rec ? Math.max(0, Math.min(1, (t - rec.t0) / (rec.secs || O.secs))) : 1; },
    mult(rec, t) { return rec ? O.start + (1 - O.start) * O.frac(rec, t) : 1; },
    left(rec, t) { return rec ? Math.max(0, rec.t0 + (rec.secs || O.secs) - t) : 0; },
    settled(rec, t) { return !rec || O.frac(rec, t) >= 1; },
    // troops a country needs to keep the partisans quiet: 30% of what would defend it unclaimed, at least 3
    // (WAR.neutralGarrison: 7 for the smallest countries, 11 for a mid-sized one, up to 26 for the biggest)
    minTroops(neutral) { return Math.max(O.partisan.min, Math.round((neutral || 0) * O.partisan.ofNeutral)); },
    minFor(area) { return O.minTroops(root.WAR ? root.WAR.neutralGarrison(area) : 11); },
    // soldiers the partisans kill in one attack on a garrison of g (0 while it's at or above the minimum). While they're
    // active (rec: the occupation, g below min) the country trains no troops, so a small garrison really does run out
    partisans(g, min) { return g < min ? Math.min(g, Math.max(1, g * O.partisan.share)) : 0; },
    active(rec, g, min) { return !!rec && g < min; },
    // soldiers a cut-off garrison of g loses in one pulse
    cutLoss(g) { return Math.max(0, g * O.cut.share); },

    // ---- encirclement ----
    // every country joined to `capital`. g: { friendly(k) -> owner's or an ally's, land(k) -> land neighbours,
    // seas(k) -> waters on k's coast the owner has charted, coasts(w) -> countries on w }. One breadth-first search.
    joined(capital, g) {
      const seen = new Set();
      if (!capital || !g.friendly(capital)) return seen;
      seen.add(capital);
      const q = [capital];
      const visit = (n) => { if (!seen.has(n) && g.friendly(n)) { seen.add(n); q.push(n); } };
      const sailed = new Set();
      while (q.length) {
        const k = q.shift();
        for (const n of g.land(k) || []) visit(n);
        for (const w of g.seas(k) || []) {
          if (sailed.has(w)) continue;
          sailed.add(w);
          for (const c of g.coasts(w) || []) visit(c);
        }
      }
      return seen;
    },
    // the owner's countries that are cut off (lands: the countries it holds)
    cutOff(lands, capital, g) {
      if (!capital || !lands.includes(capital)) return [];
      const ok = O.joined(capital, g);
      return lands.filter((k) => !ok.has(k));
    },

    // ---- words for the panel ----
    clock(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; },
    // mult: share it makes now (O.mult); left: seconds to settle (O.left); min: troops the partisans want to see;
    // g: its garrison now; mine: the line for its owner
    occLine(mult, left, min, g, mine) {
      const pct = Math.round(mult * 100), when = O.clock(left);
      if (!mine) return `<p class="sub occ-note">Occupied: makes ${pct}% now, settles in ${when}. Partisans fight it while fewer than ${min} troops hold it.</p>`;
      const low = g < min;
      return `<p class="sub occ-note">Occupied: makes ${pct}% now, settles in ${when}.</p>` +
        (low ? `<p class="sub warn">Partisans are active: they're killing your garrison and no new troops train here. Get it to ${min} troops; if it reaches none, the country rises up.</p>`
        : `<p class="sub">Keep at least ${min} troops here, or partisans rise against it.</p>`);
    },
    cutLine(mine) {
      return mine ? `<p class="sub warn cut-note">Cut off from your capital: no new troops, half output, the garrison is slowly lost. Reconnect it by taking a country between.</p>`
        : `<p class="sub cut-note">Cut off from its capital: it trains no troops, makes half, and its garrison is slowly lost.</p>`;
    },
  };
  root.OCC = O;
})();
