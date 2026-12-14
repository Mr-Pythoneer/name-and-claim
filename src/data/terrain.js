// Terrain and hard landings for World War rules, shared by the page (solo and the shared world) and server/server.js.
// Classic rules don't use this file.
//
// Each country has one main terrain: mountains, jungle, desert, forest, plains, or mixed (the default).
//   - Defenders there fight harder or less hard (folded into the battle's dBoost when it starts).
//   - Armies on land move slower or faster on any leg that starts or ends there (multiplied into the seasons' ctx.slow).
//   - Land armies in a desert in its summer lose 1% of their troops every 15 s (like hard-winter losses).
// Hard landings: an army that lands from the sea fights at 70% for the first 15 s of its battle, paratroopers at 85%.
//   No penalty when the attacker already holds a land neighbour of the target (a beachhead). The battle carries
//   landMult, landUntil and landVia, and aLand: the factor this file has put into aBoost right now, so research,
//   seasons and battle plans (b.aPlan, src/data/plans.js) keep their own parts of aBoost.
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const CAL = () => root.CAL;
  const XY = () => root.COUNTRY_XY || {};

  // defend: defenders' multiplier; speed: land armies' speed multiplier
  const KINDS = {
    mountains: { word: "Mountains", defend: 1.35, speed: 0.7 },
    jungle: { word: "Jungle", defend: 1.25, speed: 0.7 },
    forest: { word: "Forest", defend: 1.15, speed: 0.9 },
    desert: { word: "Desert", defend: 1, speed: 0.85 },
    plains: { word: "Plains", defend: 0.95, speed: 1.15 },
    mixed: { word: "Mixed ground", defend: 1, speed: 1 },
  };
  // written out by hand; every other country is mixed ground (coasts, farmland, towns, some hills: no clear main terrain)
  const HAND = {
    mountains: ["afghanistan", "switzerland", "nepal", "bhutan", "austria", "georgia", "armenia", "azerbaijan", "kyrgyzstan",
      "tajikistan", "bolivia", "peru", "chile", "lesotho", "andorra", "liechtenstein", "slovenia", "slovakia", "bosnia",
      "montenegro", "albania", "northmacedonia", "greece", "norway", "iran", "lebanon", "ethiopia", "rwanda", "burundi",
      "northkorea", "japan", "laos", "timorleste", "haiti", "honduras"],
    jungle: ["congo", "drcongo", "gabon", "png", "guyana", "suriname", "eqguinea", "liberia", "brunei", "malaysia",
      "indonesia", "solomon", "vanuatu", "belize", "panama", "saotome"],
    desert: ["saudi", "libya", "egypt", "algeria", "niger", "mauritania", "oman", "chad", "sudan", "mali", "westernsahara",
      "kuwait", "qatar", "bahrain", "uae", "jordan", "turkmenistan", "uzbekistan", "namibia", "botswana", "djibouti",
      "somalia", "australia"],
    forest: ["finland", "sweden", "estonia", "latvia", "belarus", "canada", "russia"],
    plains: ["poland", "ukraine", "hungary", "argentina", "kazakhstan", "lithuania", "netherlands", "denmark", "moldova",
      "uruguay", "paraguay", "mongolia", "bangladesh", "southsudan", "burkinafaso", "senegal", "gambia", "zambia"],
  };
  const OF = {};
  for (const [kind, keys] of Object.entries(HAND)) for (const k of keys) OF[k] = kind;

  const pct = (x) => Math.round(Math.abs(x - 1) * 100);
  const T = {
    KINDS, HAND,
    landing: { sea: 0.7, air: 0.85, secs: 15 },
    desertLoss: 0.01,      // share of a land army lost...
    desertEvery: 15,       // ...every this many seconds in a desert in its summer

    of(k) { return OF[k] || "mixed"; },
    kind(k) { return KINDS[T.of(k)]; },
    handWritten(k) { return !!OF[k]; },
    defendMult(k) { return T.kind(k).defend; },

    // ---- movement ----
    // speed multiplier for a land leg from a to b: the slowest end if either slows armies down, else the fastest
    legSpeed(a, b, via) {
      if (via !== "land") return 1;
      const x = T.kind(a).speed, y = T.kind(b).speed;
      return x < 1 || y < 1 ? Math.min(x, y) : Math.max(x, y);
    },
    // ctx.slow for WAR.routes: terrain times whatever the seasons already give (inner may be null)
    slow(inner) { return (a, b, via) => (inner ? inner(a, b, via) : 1) * T.legSpeed(a, b, via); },
    // one multiplier for a march through several countries in a row (keys in order), weighted by distance
    pathSpeed(keys) {
      let d = 0, t = 0;
      for (let i = 1; i < (keys || []).length; i++) {
        const p = XY()[keys[i - 1]], q = XY()[keys[i]];
        if (!p || !q) continue;
        const len = Math.max(0.001, Math.hypot(p[0] - q[0], p[1] - q[1]));
        d += len; t += len / T.legSpeed(keys[i - 1], keys[i], "land");
      }
      return t ? d / t : 1;
    },

    // ---- desert summers ----
    // summer in country k in month m. The calendar gives tropical places a wet and a dry season instead, so for them
    // this is the summer months of their half of the world.
    summer(k, m) {
      const C = CAL(), s = C.season(k, m);
      if (s === "wet" || s === "dry") return C.seasonWord(m) === (C.south(k) ? "winter" : "summer");
      return s === "summer";
    },
    scorching(k, m) { return !!k && T.of(k) === "desert" && T.summer(k, m); },
    attrit(n, dt) { return n * Math.pow(1 - T.desertLoss, dt / T.desertEvery); },
    // land armies in a desert summer lose troops; armies: a list, t: the clock, m: the month
    desertTick(armies, t, m, dt) {
      for (const a of armies) {
        if (a.via !== "land") continue;
        const k = root.SEASONS.armyIn(a, t);
        if (T.scorching(k, m)) a.n = T.attrit(a.n, dt);
      }
    },

    // ---- hard landings ----
    // whether `owns` (k -> bool) holds a land neighbour of k. neighbours: a Set or list of k's land neighbours
    beachhead(neighbours, owns) { for (const n of neighbours || []) if (owns(n)) return true; return false; },
    // the landing for an army that arrives `via` some way: { via, mult, secs } or null when it fights at full strength
    landingFor(via, beachhead) {
      if (beachhead || (via !== "sea" && via !== "air")) return null;
      return { via, mult: T.landing[via], secs: T.landing.secs };
    },
    // the fields a new battle gets for its landing, started at time t
    battleFields(via, beachhead, t) {
      const l = T.landingFor(via, beachhead);
      return l ? { landVia: l.via, landMult: l.mult, landUntil: t + l.secs } : {};
    },
    // put the landing factor into aBoost while it lasts, and take it out after, keeping everything else in aBoost
    landApply(b, t) {
      const want = b.landUntil && t < b.landUntil ? b.landMult || 1 : 1, old = b.aLand || 1;
      if (Math.abs(old - want) < 1e-9) return;
      b.aBoost = ((b.aBoost || 1) / old) * want;
      b.aLand = want;
    },
    // the worst landing among several armies arriving together (vias), for a forecast: { via, mult, secs } or null
    worstLanding(vias, beachhead) {
      let best = null;
      for (const v of vias || []) { const l = T.landingFor(v, beachhead); if (l && (!best || l.mult < best.mult)) best = l; }
      return best;
    },

    // ---- words ----
    // what it does, in lower case without a full stop: "defenders fight 35% harder, armies on land move 30% slower"
    effect(k, m) {
      const o = T.kind(k), parts = [];
      if (o.defend > 1) parts.push(`defenders fight ${pct(o.defend)}% harder`);
      if (o.defend < 1) parts.push(`defenders fight at ${Math.round(o.defend * 100)}%`);
      if (o.speed !== 1) parts.push(`armies on land move ${pct(o.speed)}% ${o.speed < 1 ? "slower" : "faster"}` +
        (T.of(k) === "desert" ? ` and lose ${T.desertLoss * 100}% of their troops every ${T.desertEvery} s in summer${m != null && T.summer(k, m) ? " (it's summer there now)" : ""}` : ""));
      return parts.length ? parts.join(", ") : "no effect on battles or marches";
    },
    // one line for a country's panel
    line(k, m) { return `<p class="sub terrain"><b>${T.kind(k).word}</b>: ${T.effect(k, m)}.</p>`; },
    // the forecast's note on a landing, or ""
    landWord(l) {
      if (!l) return "";
      return l.via === "sea" ? `Landing from the sea: your troops fight at ${Math.round(l.mult * 100)}% for the first ${l.secs} s.`
        : `Landing from the air: your paratroopers fight at ${Math.round(l.mult * 100)}% for the first ${l.secs} s.`;
    },
    beachWord: "You hold land next to it: troops landing there by sea or air fight at full strength.",
    // the battle box's lines: the terrain's effect on the defenders, and a landing while it lasts. t: the battle's clock
    battleHTML(b, t) {
      let h = "";
      const o = T.kind(b.country);
      if (o.defend !== 1) h += `<p class="sub terrain">${o.word}: the defenders fight ${o.defend > 1 ? `${pct(o.defend)}% harder` : `at ${Math.round(o.defend * 100)}%`}.</p>`;
      if (b.landUntil && t < b.landUntil) h += `<p class="sub warn">${b.landVia === "air" ? "Landing from the air" : "Landing from the sea"}: the attackers fight at ${Math.round((b.landMult || 1) * 100)}% for ${Math.ceil(b.landUntil - t)} s more.</p>`;
      return h;
    },
  };
  root.TERRAIN = T;
})();
