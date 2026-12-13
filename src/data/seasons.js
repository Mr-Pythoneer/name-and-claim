// Seasons and building times for World War rules, shared by the page (solo and the shared world) and server/server.js.
// The date and each country's season come from CAL (src/data/calendar.js); armies and battles are in src/data/war.js.
//
// Hard winter (a polar or cold country in its winter):
//   - an army whose route starts, passes through or ends there moves 40% slower on those hops (decided when it sets off)
//   - while it's in such a country it loses 1% of its troops every 10 s
//   - attackers in a battle there fight at 75%; the defenders are used to it
//   - construction there goes at half speed
// Wet season (a tropical country): armies on land move 20% slower in the mud; ships and planes don't notice.
//
// Building times (World War only; Classic builds at once): about 20 s x level^0.8 to reach a level, so level 1 takes
// 20 s, level 5 about 72 s, level 10 about 126 s. One construction per country at a time, paid up front; the building
// changes only when it's finished. Cancelling gives half the price back.
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const CAL = () => root.CAL;
  const XY = () => root.COUNTRY_XY || {};

  const SEASONS = {
    winterSpeed: 0.6,      // armies move at 60% of their speed on a hop into, out of or through hard winter
    mudSpeed: 0.8,         // and at 80% over land in the wet season
    winterAttack: 0.75,    // attackers' strength in a battle in hard winter
    attrition: 0.01,       // share of an army lost...
    attritionEvery: 10,    // ...every this many seconds while it's in hard winter
    winterBuild: 0.5,      // construction speed in hard winter

    // ---- the season where it matters ----
    month(secs) { return CAL().at(secs).m; },
    hard(k, m) { return !!k && CAL().hardWinter(k, m); },
    wet(k, m) { return !!k && CAL().zone(k) === "tropical" && CAL().season(k, m) === "wet"; },

    // speed multiplier for one hop from a to b, set off in month m
    legSpeed(a, b, via, m) {
      if (SEASONS.hard(a, m) || SEASONS.hard(b, m)) return SEASONS.winterSpeed;
      if (via === "land" && (SEASONS.wet(a, m) || SEASONS.wet(b, m))) return SEASONS.mudSpeed;
      return 1;
    },
    // ctx.slow for WAR.routes: (from, to, via) -> speed multiplier
    slow(m) { return (a, b, via) => SEASONS.legSpeed(a, b, via, m); },
    // one speed multiplier for a march through several countries in a row (keys in order), weighted by distance
    pathSpeed(keys, via, m) {
      let d = 0, t = 0;
      for (let i = 1; i < (keys || []).length; i++) {
        const p = XY()[keys[i - 1]], q = XY()[keys[i]];
        if (!p || !q) continue;
        const len = Math.max(0.001, Math.hypot(p[0] - q[0], p[1] - q[1]));
        d += len; t += len / SEASONS.legSpeed(keys[i - 1], keys[i], via, m);
      }
      return t ? d / t : 1;
    },
    // attackers' multiplier in a battle in country k
    attackMult(k, m) { return SEASONS.hard(k, m) ? SEASONS.winterAttack : 1; },
    // what's left of n troops after dt seconds in hard winter
    attrit(n, dt) { return n * Math.pow(1 - SEASONS.attrition, dt / SEASONS.attritionEvery); },
    // the country an army is in at time t: of the countries on its route, the one whose centre is nearest.
    // null before it sets off. army: { from, to, stops?, path, dep, arr, via, wait? } (WAR.posAt does the rest)
    armyIn(army, t) {
      if (t < army.dep) return null;
      if (army.wait) return army.to;
      const keys = army.stops && army.stops.length ? army.stops : [army.from, army.to];
      const p = root.WAR.posAt(army, t);
      let best = null, bd = Infinity;
      for (const k of keys) {
        const q = XY()[k];
        if (!q) continue;
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < bd) { bd = d; best = k; }
      }
      return best;
    },

    // ---- building times ----
    buildBase: 20,
    buildPow: 0.8,
    buildScale: { port: 1, airfield: 1, depot: 1 }, // every building takes the same time for now; tune by type here
    // seconds to build or upgrade `type` to level `to`, at full speed
    buildSecs(type, to) { return Math.round(SEASONS.buildBase * Math.pow(Math.max(1, to), SEASONS.buildPow) * (SEASONS.buildScale[type] || 1)); },
    // the seasons' part of the construction speed in country k (each side's buildRate(k) adds the rest)
    buildSeason(k, m) { return SEASONS.hard(k, m) ? SEASONS.winterBuild : 1; },
    refund(cost) { return Math.floor((cost || 0) / 2); },

    // ---- words ----
    // the HUD's note: "winter N / summer S"
    halves(m) {
      const n = CAL().seasonWord(m), s = { winter: "summer", spring: "autumn", summer: "winter", autumn: "spring" }[n];
      return `${n} N / ${s} S`;
    },
    // the HUD: { date: "12 Jan, year 2", note: "winter N / summer S" }
    hudText(secs) { const d = CAL().at(secs); return { date: `${d.day} ${d.name.slice(0, 3)}, year ${d.year}`, note: SEASONS.halves(d.m) }; },
    hudTip:"The game date. A year passes in 36 minutes of play. Seasons are flipped south of the equator: when it's winter in the north it's summer in the south. Near the equator there's a wet and a dry season instead.",
    winterWarn: "Hard winter there: armies move 40% slower and lose troops on the way; attackers fight at 75%.",
    mudWarn: "Wet season there: armies on land move 20% slower in the mud.",
    // the season in country k and what it does, for its panel: { word, effect, cls }
    of(k, m) {
      const s = CAL().season(k, m), word = s === "wet" ? "Wet season" : s === "dry" ? "Dry season" : s[0].toUpperCase() + s.slice(1);
      if (SEASONS.hard(k, m)) return { word: "Hard winter", cls: "winter", effect: "Armies here move 40% slower and lose 1% of their troops every 10 s; attackers fight at 75%; building takes twice as long." };
      if (SEASONS.wet(k, m)) return { word, cls: "wet", effect: "Armies on land move 20% slower in the mud." };
      return { word, cls: "", effect: "" };
    },
    // one line for a country's panel (brief: the season only, when the attack panel spells out the effect)
    line(k, m, brief) {
      const o = SEASONS.of(k, m);
      return `<p class="sub season${o.cls ? " " + o.cls : ""}"><b>${o.word}</b>${o.effect && !brief ? `. ${o.effect}` : "."}</p>`;
    },
    // the warning for an attack panel, or ""; for moving your own troops the attackers' part is left out
    warn(k, m, move) {
      if (SEASONS.hard(k, m)) return move ? "Hard winter there: armies move 40% slower and lose troops on the way." : SEASONS.winterWarn;
      return SEASONS.wet(k, m) ? SEASONS.mudWarn : "";
    },
    leaveWarn: "It sets off in a hard winter: armies move 40% slower and lose troops on the way.",
    battleNote: "Hard winter: the attackers fight at 75%.",
    buildNote: "Buildings take time in World War: 20 s for a new one, longer for each level, twice as long in a hard winter. One at a time in each country.",
    // every country with hard winter / a wet season in month m, for the map overlay
    frostKeys(keys, m) { return keys.filter((k) => SEASONS.hard(k, m)); },
    wetKeys(keys, m) { return keys.filter((k) => SEASONS.wet(k, m)); },
    // the calendar seconds of the start of month m: the next 1st of m from `secs` on (the current month's start if
    // it's already m). For the host's "date" command and the solo test hook.
    jumpTo(secs, m) {
      const C = CAL(), whole = Math.floor(Math.max(0, secs || 0) / C.secsPerMonth) + C.startMonth;
      let w = whole;
      while (((w % 12) + 12) % 12 !== m) w++;
      return (w - C.startMonth) * C.secsPerMonth;
    },
    monthOf(word) {
      const w = String(word || "").trim().toLowerCase();
      if (w.length < 3) return -1;
      return CAL().MONTHS.findIndex((x) => x.toLowerCase().startsWith(w));
    },
  };
  root.SEASONS = SEASONS;
})();
