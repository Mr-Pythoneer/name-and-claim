// Shared rules for happiness, morale, supplies and the administration limit.
// Loaded by the page (solo + shared world client) and by server/server.js, so both modes use the same numbers.
(function () {
  const E = {
    // --- supplies: made by Factories, spent on every claim, eaten by upkeep ---
    startSupplies: 20,
    supplyCap: Infinity,      // no ceiling on stored supplies
    baseSupplies: 0.3,        // per second, from your capital's workshops
    factorySupplies: 0.6,     // per second, per Factory
    upkeep: 0.04,             // per second, per country you hold: past ~7 countries you need Factories
    claimSupplies(lands, attack) { const c = 4 + Math.floor(lands * 0.6); return attack ? c * 2 : c; },

    // --- administration: how many countries you can run before people get unhappy ---
    adminBase: 6,
    adminPerOffice: 3,
    adminCap(officeAdmin) { return E.adminBase + officeAdmin; }, // officeAdmin: the sum of E.officeAdmin over your Map Offices

    // --- happiness, per country, 0 to 100 ---
    happyStart: 60,           // a capital, or free land you settle
    happyConquered: 35,       // land taken from someone else
    happyBase: 70,
    plazaBonus: 20,
    perHop: 3,                // the further from your capital, the less people care about you (max 6 hops)
    overseasHops: 4,          // islands with no land route
    perOver: 5,               // every country past your administration limit costs this everywhere
    shortage: 20,             // when supplies run out
    happyDrift: 1 / 3,        // points a second toward the target
    revoltBelow: 15,
    revoltMs: 12000,          // time to name a revolting country
    revoltCalm: 50,           // happiness after you calm a revolt
    festivalBoost: 30,
    festivalCooldownMs: 45000,
    festivalCost(lands) { return 8 + Math.floor(lands / 2); },
    target({ plaza, hops, over, short }) { // plaza: its level (true counts as 1)
      return Math.max(0, Math.min(100, E.happyBase + E.plazaAt(E.lv(plaza)) - E.perHop * Math.min(6, hops) - E.perOver * over - (short ? E.shortage : 0)));
    },

    // --- shared world: army fatigue, so nobody can sweep the map in a few minutes ---
    // Every take tires your army (more with a bigger empire, more for attacks). It wears off with time.
    // Tired: dearer and slower, and you must rest between takes. Worn out: takes can fail. Exhausted: no takes at all.
    // Defending (breaking sieges, calming revolts, moving troops) never tires you and is never blocked.
    fatigue: {
      perTake(lands, attack) { return (12 + 0.8 * lands) * (attack ? 1.5 : 1); }, // 10 lands: 20 a claim, 30 an attack
      regen: 1,                 // points a second
      max: 120,
      tired: 30,                // from here: rest between takes, dearer, slower sieges
      failFrom: 60,             // from here: a take can fail
      exhausted: 100,           // at or past this: no takes until it drops below
      costMult(f) { return 1 + Math.max(0, f - 30) / 100; },        // up to x1.7
      siegeMult(f) { return 1 + Math.max(0, f - 30) / 70; },        // up to x2 the siege time
      failChance(f) { return Math.max(0, Math.min(0.45, (f - 60) / 90)); }, // 0 at 60, 33% at 90
      restSec(f) { return f <= 30 ? 0 : Math.round((f - 30) / 4); }, // rest after a take: 60 -> 8 s, 90 -> 15 s
      word(f) { return f >= 100 ? "Exhausted" : f >= 60 ? "Worn out" : f >= 30 ? "Tired" : "Fresh"; },
    },

    // --- capitals: every capital has a guard that never moves, sized by how many countries its owner holds ---
    // Calibrated on World War growth (WAR.growth: about 0.1 to 0.25 troops a second per country, +0.54 a Barracks level):
    // 1 country: 15, about a starting garrison (WAR.startGarrison). 8 countries: 202, roughly 2 to 3 minutes of what
    // those 8 train together (8 average study-list countries make about 1.15 a second). It keeps growing: 16 -> 480,
    // 30 -> 1053. Losing land shrinks it at once (8 -> 2 countries: 202 -> 36).
    // Shared world (both rules) and solo World War. In World War it fights in every battle at the capital on top of the
    // garrison, takes losses with it in proportion, and refills from empty to full in guardRefillSecs. In shared-world
    // Classic it adds its size to a siege on the capital. It can never be sent, moved, traded or airlifted.
    capitalGuard(lands) { return lands > 0 ? Math.round(15 * Math.pow(lands, 1.25)) : 0; },
    guardRefillSecs: 60,
    capitalFallMorale: -20,
    capitalFallHappy: -25,
    capitalFallHops: 3,       // after the capital falls, land this far from it and under 50 happiness breaks away
    rebelCheckMs: 30000,
    rebelMinLands: 4,
    // shared world: big, unhappy empires rebel more; chance of a rebellion at each check
    rebelChance({ lands, over, unhappy, morale }) {
      let c = 0.05 * over + 0.3 * unhappy + 0.02 * Math.max(0, lands - 10) + (morale < 40 ? (40 - morale) / 100 : 0);
      return Math.max(0, Math.min(0.85, c));
    },
    // a country's share of gold and troops depends on its mood
    incomeMult(h) { return h >= 60 ? 1 : h >= 30 ? 0.75 : 0.5; },
    moodWord(h) { return h >= 75 ? "Content" : h >= 50 ? "Calm" : h >= 30 ? "Restless" : h >= E.revoltBelow ? "Angry" : "Revolting"; },

    // --- morale, per empire, 0 to 100 ---
    moraleStart: 60,
    moraleRest: 60,           // drifts back here
    moraleDrift: 0.08,        // points a second
    morale: { right: 2, wrong: -5, siegeWon: 6, defended: 6, lost: -8, revoltLost: -6 },
    // claims and attacks cost fewer troops with high morale (x0.75 at 100, x1.375 at 0)
    costMult(m) { return 1 + (E.moraleRest - m) / 160; },
    // defenders get less time against a high-morale attacker (x0.8 at 100, x1.3 at 0)
    siegeMult(m) { return 1 + (E.moraleRest - m) / 200; },
    clampMorale(m) { return Math.max(0, Math.min(100, m)); },

    // --- buildings added with these systems ---
    buildings: {
      factory: { name: "Factory", cost: 40, desc: "+0.6 supplies a second" },
      plaza: { name: "Plaza", cost: 30, desc: "+20 happiness here" },
    },

    // --- what a country yields depends on it: size gives troops and supplies, coasts and neighbours give gold ---
    // area: km² (src/data/geo.js); coasts: how many of the seas it touches; neighbours: land links
    sizeFactor(area) { return Math.max(0.4, Math.min(3.2, Math.pow((area || 150000) / 150000, 0.4))); },
    sizeWord(area) { const f = E.sizeFactor(area); return f >= 2.5 ? "Huge" : f >= 1.5 ? "Large" : f >= 0.8 ? "Mid-sized" : f >= 0.5 ? "Small" : "Tiny"; },
    yieldOf({ area, coasts, neighbours }) {
      const f = E.sizeFactor(area);
      return {
        gold: 0.22 * (0.6 + 0.2 * Math.min(4, coasts || 0) + 0.06 * Math.min(5, neighbours || 0)), // trade by sea and by land
        troops: 0.08 * f,          // people
        supplies: 0.01 * f,        // farmland, mines, timber (upkeep is 0.04, so you still need Factories)
      };
    },
    // one line for the panel: "Large, on 2 seas, 4 neighbours: +0.3 gold, +0.2 troops, +0.04 supplies a second"
    yieldLine(info, mult) {
      const y = E.yieldOf(info), m = mult == null ? 1 : mult, n = (x) => (Math.round(x * m * 100) / 100).toString();
      const seas = info.coasts ? `on ${info.coasts} ${info.coasts === 1 ? "sea" : "seas"}` : "landlocked";
      const nb = info.neighbours ? `${info.neighbours} ${info.neighbours === 1 ? "neighbour" : "neighbours"}` : "no land neighbours";
      return `${E.sizeWord(info.area)}, ${seas}, ${nb}. Yields +${n(y.gold)} gold, +${n(y.troops)} troops, +${n(y.supplies)} supplies a second.`;
    },

    // --- building levels: a building is stored as its level (old saves hold 1 or true) ---
    maxLevel: { market: 10, barracks: 10, factory: 10, plaza: 10, office: 5, fort: 3, port: 1, airfield: 3, depot: 3 }, // airfield, depot: World War only
    lv(v) { return v === true ? 1 : Math.max(0, Math.floor(Number(v) || 0)); },
    levelOf(f, type) { return E.lv((f || {})[type]); },
    // the next level costs half as much again as the one before; more of the same building elsewhere costs 15% more each
    levelCost(base, level, elsewhere) { return Math.round(base * (1 + 0.15 * elsewhere) * Math.pow(1.5, level)); },
    // one kind of building in many countries at once (the Empire list): lowest level first, until the gold runs out.
    // lands: [{ k, l (its level), has (built, or under construction), ok (it may start one now) }].
    // Each new one makes the next cost more, exactly as building them one by one would.
    bulkPlan(base, max, lands, gold) {
      let others = lands.filter((x) => x.has).length;
      const can = lands.filter((x) => x.ok && x.l < max).sort((a, b) => a.l - b.l || (a.k < b.k ? -1 : 1));
      const out = { picks: [], cost: 0, short: 0, can: can.length, top: lands.filter((x) => x.l >= max).length, busy: lands.filter((x) => !x.ok && x.l < max).length };
      for (const x of can) {
        const c = E.levelCost(base, x.l, others - (x.has ? 1 : 0));
        if (c > gold - out.cost) { out.short++; continue; }
        out.picks.push({ k: x.k, to: x.l + 1, cost: c });
        out.cost += c;
        if (!x.has) others++;
      }
      return out;
    },
    marketGold(l) { return 1.2 * l; },
    barracksTroops(l) { return 0.9 * l; },
    factoryAt(l) { return E.factorySupplies * l; },
    plazaAt(l) { return l ? E.plazaBonus + 5 * (l - 1) : 0; },   // 20, 25, ... 65 at level 10
    officeAdmin(l) { return l ? E.adminPerOffice + (l - 1) : 0; }, // 3, 4, ... 7 at level 5
    // what a building does at a level, in words (the page shows this level and the next)
    facEffect(type, l) {
      const n = (x) => (Math.round(x * 10) / 10).toString();
      switch (type) {
        case "market": return `+${n(E.marketGold(l))} gold a second`;
        case "barracks": return `+${n(E.barracksTroops(l))} troops a second`;
        case "factory": return `+${n(E.factoryAt(l))} supplies a second`;
        case "plaza": return `+${E.plazaAt(l)} happiness here`;
        case "office": return `${l > 1 ? `Hints come ${l} times as fast. ` : ""}Lets you run ${E.officeAdmin(l)} more countries`;
        case "fort": return l === 1 ? "Saves this country from one rebellion or invasion" : `Saves this country from ${l} rebellions or invasions`;
        default: return "";
      }
    },

    // hops from the capital over land links; countries with no land route count as overseas
    hops(capital, LAND) {
      const d = {};
      if (!capital || !LAND[capital]) return d;
      d[capital] = 0;
      const q = [capital];
      while (q.length) {
        const k = q.shift();
        for (const n of LAND[k]) if (d[n] === undefined) { d[n] = d[k] + 1; q.push(n); }
      }
      return d;
    },
    hopsOf(dist, k) { return dist[k] === undefined ? E.overseasHops : dist[k]; },
  };
  (typeof window !== "undefined" ? window : globalThis).ECON = E;
})();
