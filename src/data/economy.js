// Shared rules for happiness, morale, supplies and the administration limit.
// Loaded by the page (solo + shared world client) and by server/server.js, so both modes use the same numbers.
(function () {
  const E = {
    // --- supplies: made by Factories, spent on every claim, eaten by upkeep ---
    startSupplies: 20,
    supplyCap: 400,
    baseSupplies: 0.3,        // per second, from your capital's workshops
    factorySupplies: 0.6,     // per second, per Factory
    upkeep: 0.04,             // per second, per country you hold: past ~7 countries you need Factories
    claimSupplies(lands, attack) { const c = 4 + Math.floor(lands * 0.6); return attack ? c * 2 : c; },

    // --- administration: how many countries you can run before people get unhappy ---
    adminBase: 6,
    adminPerOffice: 3,
    adminCap(offices) { return E.adminBase + E.adminPerOffice * offices; },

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
    target({ plaza, hops, over, short, weak }) {
      return Math.max(0, Math.min(100, E.happyBase + (plaza ? E.plazaBonus : 0) - E.perHop * Math.min(6, hops) - E.perOver * over - (short ? E.shortage : 0) - (weak ? E.capitalWeak : 0)));
    },

    // --- shared world: big empires need a strong capital, and rebel more ---
    capitalNeed(lands) { return 5 + 2 * lands; }, // troops stationed in your capital
    capitalWeak: 12,          // happiness lost everywhere while the capital is under-garrisoned
    capitalOpenAt: 6,         // from this many countries, your capital can be besieged
    capitalFallMorale: -20,
    capitalFallHappy: -25,
    capitalFallHops: 3,       // after the capital falls, land this far from it and under 50 happiness breaks away
    rebelCheckMs: 30000,
    rebelMinLands: 4,
    // chance of a rebellion at each check
    rebelChance({ lands, over, unhappy, morale, weak }) {
      let c = 0.05 * over + 0.3 * unhappy + 0.02 * Math.max(0, lands - 10) + (morale < 40 ? (40 - morale) / 100 : 0) + (weak ? 0.2 : 0);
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
