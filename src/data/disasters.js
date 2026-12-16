// Natural disasters for World War rules (solo and the shared world; classic games don't have them).
// Shared by the page and server/server.js. Every country gets hazards with seasonal windows: well-known hazard
// countries are written out by hand below (HAND), the rest come from rules on latitude, longitude, climate zone,
// coast, region and size (fromRules). Months use src/data/calendar.js: CAL.at(secs).m is 0-11.
//
// A disaster on one of your countries: name it within 30 s (it counts in the Atlas), else the damage is half as bad
// again and the country stays marked until you name it from its panel. Then pay to repair it, or let it fade by
// itself over about 5 minutes. While damaged, the country's gold, supplies, troop training and buildings make
// (1 - damage) of what they would.
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const CAL = () => root.CAL;

  // kills: can kill part of the garrison. wrecks: can knock one building down a level. sev: [min, max] severity.
  // a: how a sentence starts ("A typhoon hit one of your countries.")
  const TYPES = {
    earthquake: { name: "Earthquake", label: "EARTHQUAKE", a: "An earthquake", kills: true, wrecks: true, sev: [0.3, 0.7] },
    tsunami: { name: "Tsunami", label: "TSUNAMI", a: "A tsunami", kills: true, sev: [0.35, 0.7] },
    volcano: { name: "Volcanic eruption", label: "ERUPTION", a: "A volcanic eruption", sev: [0.3, 0.65] },
    hurricane: { name: "Hurricane", label: "HURRICANE", a: "A hurricane", kills: true, wrecks: true, sev: [0.3, 0.65] },
    typhoon: { name: "Typhoon", label: "TYPHOON", a: "A typhoon", kills: true, sev: [0.3, 0.65] },
    cyclone: { name: "Cyclone", label: "CYCLONE", a: "A cyclone", kills: true, sev: [0.3, 0.65] },
    tornado: { name: "Tornado", label: "TORNADO", a: "A tornado", sev: [0.2, 0.45] },
    flood: { name: "Flood", label: "FLOOD", a: "A flood", wrecks: true, sev: [0.25, 0.55] },
    surge: { name: "Storm surge", label: "STORM SURGE", a: "A storm surge", wrecks: true, sev: [0.25, 0.5] },
    wildfire: { name: "Wildfire", label: "WILDFIRE", a: "A wildfire", sev: [0.2, 0.5] },
    bushfire: { name: "Bushfire", label: "BUSHFIRE", a: "A bushfire", sev: [0.25, 0.55] },
    drought: { name: "Drought", label: "DROUGHT", a: "A drought", sev: [0.2, 0.5] },
    heatwave: { name: "Heatwave", label: "HEATWAVE", a: "A heatwave", sev: [0.2, 0.4] },
    sandstorm: { name: "Sandstorm", label: "SANDSTORM", a: "A sandstorm", sev: [0.15, 0.35] },
    blizzard: { name: "Blizzard", label: "BLIZZARD", a: "A blizzard", sev: [0.2, 0.45] },
    snow: { name: "Heavy snow", label: "HEAVY SNOW", a: "Heavy snow", sev: [0.2, 0.4] },
    // not a hazard of any country: only an asteroid that gets through (DIS.asteroid). kill: its own share of the garrison
    impact: { name: "Asteroid impact", label: "IMPACT", a: "An asteroid", kills: true, wrecks: true, sev: [0.55, 0.75], kill: 0.5 },
  };

  // Hand-written hazards: "type weight months; ...". Months are 1-12 ("8-10" is August to October, "11-3" wraps
  // round the new year, "5,10-11" is May and October to November), "all", or a season of that country from CAL
  // ("summer", "winter", "spring", "autumn", "wet", "dry"). The weight is how likely it is in its months, compared
  // with every other hazard anywhere: about 1 is an ordinary hazard, 5 is one of the world's worst.
  const HAND = {
    // ---- the Americas ----
    usa: "tornado 4 3-6; hurricane 4 8-10; wildfire 3 6-10; blizzard 2 12-2; flood 1.5 3-6; heatwave 1 7-8; earthquake 1 all",
    canada: "blizzard 4 11-3; wildfire 4 5-9; flood 1.5 4-6; tornado 0.6 6-8",
    greenland: "blizzard 2 10-4",
    mexico: "hurricane 3 6-11; earthquake 2.5 all; drought 1.5 3-5; flood 1 7-9; volcano 0.5 all",
    guatemala: "earthquake 2 all; volcano 1.5 all; hurricane 1.5 6-11; flood 1 6-10",
    belize: "hurricane 2.5 6-11; flood 0.8 6-10",
    honduras: "hurricane 2.5 6-11; flood 1.5 6-10; earthquake 0.5 all",
    elsalvador: "earthquake 2 all; volcano 1 all; hurricane 1 6-11; flood 1 6-10",
    nicaragua: "hurricane 2 6-11; earthquake 1.5 all; volcano 1 all; flood 1 6-10",
    costarica: "earthquake 1.5 all; volcano 1 all; flood 1 6-11; hurricane 0.5 9-11",
    panama: "flood 1 5-11; earthquake 0.5 all",
    cuba: "hurricane 3 6-11; drought 0.8 2-5; flood 0.6 6-10",
    jamaica: "hurricane 2.5 6-11; flood 0.6 5-10; earthquake 0.5 all",
    haiti: "hurricane 2.5 6-11; earthquake 1.5 all; flood 1 5-10",
    dominicanrep: "hurricane 2.5 6-11; flood 1 5-10; earthquake 0.6 all",
    bahamas: "hurricane 3 6-11",
    colombia: "flood 2 4-5,10-11; earthquake 1.5 all; volcano 0.8 all; drought 0.5 12-2",
    venezuela: "flood 1.5 6-9; earthquake 0.7 all; drought 0.5 1-4",
    ecuador: "earthquake 2 all; volcano 1.5 all; flood 1 1-4; tsunami 0.3 all",
    peru: "earthquake 3 all; flood 1.5 1-3; tsunami 0.6 all; volcano 0.5 all; snow 0.6 6-8",
    bolivia: "flood 1.5 12-3; drought 1 7-10; wildfire 0.8 8-10; snow 0.4 6-8",
    brazil: "flood 2.5 12-4; wildfire 2.5 7-10; drought 2 7-10; heatwave 0.5 12-2",
    paraguay: "flood 1.2 12-4; drought 1 7-10; wildfire 0.8 7-10",
    uruguay: "flood 0.6 4-6; drought 0.5 12-3",
    argentina: "drought 1.5 12-3; flood 1.2 3-5; wildfire 1 12-3; snow 0.8 6-8; earthquake 0.7 all; heatwave 0.5 12-2",
    chile: "earthquake 3.5 all; wildfire 2 12-3; tsunami 1 all; volcano 1 all; drought 0.8 12-3; flood 0.8 6-8",
    // ---- Europe ----
    iceland: "volcano 2.5 all; blizzard 1.5 11-3; earthquake 1 all",
    uk: "flood 1.5 10-2; surge 0.5 11-2; snow 0.5 12-2; heatwave 0.4 7-8",
    ireland: "flood 1 10-2; surge 0.4 11-2",
    netherlands: "surge 2.5 11-2; flood 0.6 12-3; heatwave 0.3 7-8",
    belgium: "flood 0.8 7,11-2; surge 0.3 11-2",
    france: "flood 1.2 10-1; heatwave 1 7-8; wildfire 1 7-9; surge 0.3 11-2; snow 0.3 12-2",
    germany: "flood 1.5 5-8; heatwave 0.8 7-8; surge 0.4 11-2; snow 0.4 12-2",
    spain: "wildfire 2 6-9; heatwave 1.5 6-8; drought 1.2 5-9; flood 0.8 9-11",
    portugal: "wildfire 2 6-9; heatwave 1 7-8; drought 0.8 6-9; earthquake 0.2 all",
    italy: "earthquake 2.5 all; volcano 1.5 all; flood 1.2 10-11; wildfire 1 7-9; heatwave 0.8 7-8",
    greece: "earthquake 2 all; wildfire 2 6-9; heatwave 1 7-8; flood 0.5 11-1",
    switzerland: "snow 0.6 12-3; flood 0.5 6-8",
    austria: "flood 0.6 6-8; snow 0.6 12-3",
    poland: "flood 0.8 5-9; blizzard 0.6 12-2",
    czechia: "flood 0.8 5-8",
    romania: "flood 1 4-7; earthquake 0.8 all; heatwave 0.5 7-8; snow 0.5 12-2",
    norway: "snow 1 11-3; flood 0.5 5-6",
    sweden: "snow 0.8 12-2; wildfire 0.6 6-8",
    finland: "blizzard 0.8 12-2; wildfire 0.3 6-8",
    ukraine: "blizzard 0.7 12-2; drought 0.5 6-8; flood 0.5 3-6; heatwave 0.4 7-8",
    turkey: "earthquake 3.5 all; flood 1 6-9; wildfire 1 7-9; snow 0.5 12-2",
    // ---- Asia ----
    russia: "blizzard 4 11-3; wildfire 4 5-9; flood 2 4-6; heatwave 1 7-8; earthquake 0.8 all; volcano 0.5 all",
    kazakhstan: "blizzard 2 11-3; flood 1 3-5; drought 1 6-8; wildfire 0.8 6-9; earthquake 0.5 all",
    mongolia: "blizzard 2.5 11-3; drought 1 5-8; sandstorm 0.6 3-5; wildfire 0.4 4-5",
    china: "flood 5 6-8; earthquake 3 all; typhoon 2 7-9; drought 1.5 3-5; heatwave 1 7-8; blizzard 1 12-2; sandstorm 0.8 3-5",
    japan: "earthquake 5 all; typhoon 5 8-10; snow 2.5 12-2; tsunami 1.5 all; flood 1.5 6-7; volcano 1 all; heatwave 0.7 7-8",
    northkorea: "flood 2 7-9; typhoon 0.8 8-9; drought 0.8 4-6; blizzard 0.6 12-2",
    southkorea: "typhoon 2 7-9; flood 1.5 7-8; heatwave 0.5 7-8; snow 0.5 12-2; earthquake 0.3 all",
    taiwan: "typhoon 3.5 7-10; earthquake 3 all; flood 1 5-6",
    philippines: "typhoon 6 6-11; earthquake 2.5 all; flood 2 6-10; volcano 1.5 all; tsunami 0.5 all",
    vietnam: "typhoon 3 8-11; flood 2.5 9-11; drought 1 2-5; heatwave 0.5 4-6",
    laos: "flood 1.5 7-9; drought 0.7 3-5",
    cambodia: "flood 1.5 8-10; drought 1 3-5",
    thailand: "flood 2 8-10; drought 1 3-5; heatwave 0.7 4-5; tsunami 0.3 all",
    myanmar: "cyclone 2 4-5,10-11; flood 2 6-9; earthquake 1 all; heatwave 0.6 4-5",
    malaysia: "flood 2 11-1; wildfire 0.5 6-9",
    singapore: "flood 0.2 11-1",
    indonesia: "earthquake 5 all; volcano 3.5 all; flood 2.5 11-3; tsunami 2 all; wildfire 1.5 7-10; drought 0.7 7-9",
    india: "flood 4 6-9; heatwave 3 4-6; cyclone 2.5 5,10-11; drought 2 3-5; earthquake 1.5 all; snow 0.5 12-1",
    pakistan: "flood 3 7-9; heatwave 2 5-6; earthquake 2 all; drought 1 3-6; cyclone 0.5 5-6; snow 0.5 12-2",
    bangladesh: "flood 5 6-9; cyclone 3.5 4-5,10-11; heatwave 0.6 4-5; earthquake 0.3 all",
    nepal: "earthquake 2.5 all; flood 2 6-9; snow 0.8 12-2",
    srilanka: "flood 1.5 5-6,10-12; drought 0.7 2-4; cyclone 0.5 11-12; tsunami 0.5 all",
    afghanistan: "earthquake 2 all; drought 1.5 5-9; blizzard 1.5 12-2; flood 1 3-5",
    iran: "earthquake 4 all; drought 1.5 6-9; flood 1 3-4; sandstorm 0.8 5-8; heatwave 0.8 6-8; snow 0.5 12-2",
    iraq: "heatwave 2 6-8; sandstorm 1.5 4-8; drought 1.2 5-9; flood 0.4 3-4; earthquake 0.3 all",
    syria: "drought 1 5-9; earthquake 1 all; heatwave 0.6 7-8; snow 0.3 1-2",
    saudi: "heatwave 2 6-8; sandstorm 1.5 3-7; flood 0.5 11-1",
    oman: "cyclone 1 5-6,10-11; heatwave 0.8 6-8; flood 0.4 3-4",
    yemen: "drought 1 all; flood 0.8 7-9; cyclone 0.5 5,10-11",
    maldives: "surge 0.5 5-7; tsunami 0.3 all",
    // ---- Africa ----
    egypt: "heatwave 1.5 6-8; sandstorm 1 3-5; flood 0.3 11-2; earthquake 0.3 all",
    libya: "sandstorm 1 3-5; heatwave 1 6-8; flood 0.5 9-11",
    algeria: "earthquake 1.2 all; wildfire 1 7-9; heatwave 0.8 7-8; sandstorm 0.8 3-5; flood 0.5 9-11",
    morocco: "earthquake 1.2 all; drought 1.2 5-9; heatwave 0.6 7-8; flood 0.4 9-11",
    ethiopia: "drought 3 all; flood 1.5 7-9; earthquake 0.3 all",
    somalia: "drought 3 all; flood 1.2 4-5,10-11; cyclone 0.5 5,11",
    kenya: "drought 2.5 all; flood 1.5 3-5,10-12",
    sudan: "drought 2 3-6; flood 1.5 7-9; heatwave 0.8 4-6; sandstorm 0.6 4-6",
    southsudan: "flood 2 7-10; drought 1 1-4",
    niger: "drought 2 3-6; flood 1 7-9; heatwave 0.8 4-5; sandstorm 0.6 1-4",
    nigeria: "flood 2 7-10; drought 0.8 3-5; heatwave 0.6 3-5",
    drcongo: "flood 1.5 wet; volcano 0.6 all; earthquake 0.3 all",
    mozambique: "cyclone 3 12-3; flood 2 12-3; drought 1 6-10",
    madagascar: "cyclone 3.5 12-3; flood 1 12-3; drought 1 6-10",
    malawi: "flood 1.2 12-3; drought 0.8 5-10; cyclone 0.6 1-3",
    southafrica: "drought 1.5 10-3; flood 1 12-2,4; wildfire 1 12-3; snow 0.3 6-8",
    mauritius: "cyclone 1.2 12-3; flood 0.4 12-3",
    comoros: "cyclone 0.7 12-3; volcano 0.4 all",
    capeverde: "drought 0.8 all; volcano 0.3 all",
    // ---- Oceania ----
    australia: "bushfire 4 12-2; drought 2.5 all; cyclone 2 12-3; flood 2 12-3; heatwave 1.5 12-2",
    newzealand: "earthquake 2.5 all; volcano 1 all; flood 1 1-3,6-8; tsunami 0.3 all",
    png: "earthquake 2.5 all; volcano 2 all; tsunami 1 all; flood 1 12-3; drought 0.5 6-9",
    fiji: "cyclone 2 11-4; flood 0.8 12-3; earthquake 0.2 all",
    vanuatu: "cyclone 2 11-4; earthquake 1.5 all; volcano 1.5 all; tsunami 0.5 all",
    solomon: "earthquake 1.5 all; cyclone 1 11-4; tsunami 0.6 all; flood 0.5 12-3",
    tonga: "cyclone 1.2 11-4; earthquake 0.8 all; volcano 0.6 all; tsunami 0.6 all",
    samoa: "cyclone 1 11-4; tsunami 0.6 all; earthquake 0.4 all",
    kiribati: "drought 0.5 all; surge 0.5 11-3",
  };

  // ---- the rules, for every country not written out above ----
  const inBox = (lon, lat, [x0, x1], [y0, y1]) => lon >= x0 && lon <= x1 && lat >= y0 && lat <= y1;
  let coastSet = null;
  function coastal(k) {
    if (!coastSet) {
      coastSet = new Set();
      for (const w of root.WATER_ROWS || []) for (const c of w.coasts) coastSet.add(c);
      for (const list of Object.values(root.EXTRA_COASTS || {})) for (const c of list) coastSet.add(c);
    }
    return coastSet.has(k);
  }
  let regionMap = null;
  function regionOf(k) {
    if (!regionMap) regionMap = Object.fromEntries((root.COUNTRY_ROWS || []).concat(root.EXTRA_ROWS || []).map((r) => [r[0], r[3]]));
    return regionMap[k] || null;
  }
  // point hazards (storms, waves, volcanoes) hit a small island as hard as a big country; the rest scale with size
  const POINT = new Set(["hurricane", "typhoon", "cyclone", "tsunami", "volcano", "surge"]);
  function fromRules(k) {
    const ll = (root.COUNTRY_LONLAT || {})[k];
    if (!ll) return "flood 0.2 all";
    const [lon, lat] = ll, zone = CAL().zone(k), sea = coastal(k), reg = regionOf(k);
    const area = (root.COUNTRY_AREA || {})[k] || 50000, tiny = area < 5000;
    const out = [];
    const add = (type, w, months) => { if (!out.some((r) => r.type === type)) out.push({ type, w, months }); }; // the first rule for a type wins
    const has = (type) => out.some((r) => r.type === type);
    const horn = reg === "africa" && inBox(lon, lat, [32, 52], [-8, 16]);    // East Africa and the Horn
    const sahel = reg === "africa" && !horn && inBox(lon, lat, [-18, 40], [11.5, 21]);
    const south = reg === "africa" && inBox(lon, lat, [10, 42], [-35, -12]); // southern Africa
    const himalaya = inBox(lon, lat, [80, 98], [26, 30.5]);
    const desert = reg !== "oceania" && !horn && inBox(lon, lat, [-17, 60], [16, 34]);
    const atoll = sea && (lon > 150 || lon < -150) && lat > -3 && lat < 3;  // the equatorial Pacific
    // tropical storms
    if (sea && inBox(lon, lat, [-90, -58], [12, 28])) add("hurricane", 2, "6-11");           // the Caribbean
    if (inBox(lon, lat, [-62, -60.9], [12, 16])) add("volcano", 0.3, "all");                  // the volcanic Lesser Antilles
    if (sea && inBox(lon, lat, [125, 175], [4, 15])) { add("typhoon", 0.6, "7-11"); add("drought", 0.3, "1-4"); } // Micronesia
    if (atoll) { add("drought", 0.4, "all"); add("surge", 0.3, "11-3"); }
    if (sea && (lon > 155 || lon < -165) && lat >= -25 && lat <= -8) add("cyclone", 1.5, "11-4"); // the South Pacific
    if (sea && inBox(lon, lat, [40, 65], [-25, -10])) add("cyclone", 1.2, "12-3");            // the south-west Indian Ocean
    if (sea && inBox(lon, lat, [50, 100], [5, 22.5])) add("cyclone", 0.8, "5,10-11");         // the Arabian Sea and the Bay of Bengal
    // mountains: the Himalaya, Central Asia, the Caucasus, and the earthquake belt from the Adriatic to the Pamirs
    if (himalaya) { add("earthquake", 0.8, "all"); add("flood", 0.8, "6-9"); add("snow", 0.5, "12-2"); }
    if (inBox(lon, lat, [65, 80], [36, 44])) { add("earthquake", 1.2, "all"); add("snow", 0.6, "12-2"); add("flood", 0.4, "4-6"); }
    if (inBox(lon, lat, [40, 50], [38, 44])) add("flood", 0.4, "5-7");
    if (reg !== "africa" && inBox(lon, lat, [12, 75], [30, 46])) add("earthquake", 0.8, "all");
    // dry lands
    if (horn) { add("drought", 1.4, "all"); add("flood", 0.7, "4-5,10-11"); }
    if (sahel) { add("drought", 1.6, "3-6"); add("flood", 0.6, "7-9"); add("sandstorm", 0.4, "1-4"); }
    if (desert) { add("heatwave", 0.8, "6-8"); add("sandstorm", 0.6, "3-6"); }
    if (south) { add("drought", 1.2, "6-11"); add("flood", 0.5, "12-3"); }
    if (inBox(lon, lat, [55, 75], [36, 43])) { add("heatwave", 0.6, "6-8"); add("drought", 0.4, "6-8"); } // the Central Asian deserts
    if (inBox(lon, lat, [25, 40], [44, 50])) add("drought", 0.5, "6-8");                     // the Pontic steppe
    // wet tropics: floods in the rainy season (not on atolls, or tiny islands that already have storms)
    if (zone === "tropical" && !desert && !horn && !sahel && !south && !atoll && !(tiny && out.length)) add("flood", 1, "wet");
    // Europe: Mediterranean summers, river floods, North Sea and Baltic storms
    if (sea && inBox(lon, lat, [-10, 37], [34, 46])) { add("wildfire", 0.5, "6-9"); add("heatwave", 0.4, "7-8"); }
    if (reg === "europe" && (zone === "temperate" || lon < 20)) { add("flood", 0.5, "5-8"); add("heatwave", 0.3, "7-8"); if (lat > 44) add("snow", 0.3, "12-2"); }
    if (reg === "europe" && sea && lat >= 50) add("surge", 0.4, "11-2");
    // hard winters inland (the mild, wet coasts of western Europe don't get blizzards)
    if ((zone === "polar" || zone === "cold") && !himalaya && lon >= 20) { add("blizzard", 0.8, "winter"); add("wildfire", 0.3, "6-8"); }
    if (!out.length) add("flood", 0.2, "autumn");
    // smaller countries see less of what spreads over land; storms, waves and volcanoes hit a small island just as hard
    const sf = Math.max(0.2, Math.min(1.3, Math.pow(area / 150000, 0.35)));
    return out.map((r) => `${r.type} ${Math.round(r.w * (POINT.has(r.type) ? Math.max(sf, 0.6) : sf) * 100) / 100} ${r.months}`).join("; ");
  }

  // "8-10" -> months 7, 8, 9 (0-based); seasons are worked out per month from CAL
  const SEASONS = new Set(["summer", "winter", "spring", "autumn", "wet", "dry"]);
  function monthTest(k, spec) {
    if (spec === "all") return () => true;
    if (SEASONS.has(spec)) return (m) => CAL().season(k, m) === spec;
    const on = new Array(12).fill(false);
    for (const part of spec.split(",")) {
      const [a, b] = part.split("-").map(Number);
      const end = b || a;
      for (let m = a; ; m = (m % 12) + 1) { on[m - 1] = true; if (m === end) break; }
    }
    return (m) => on[m];
  }
  const cache = {};
  // a country's hazards: [{ type, w, spec, test(m) }]
  function hazards(k) {
    if (cache[k]) return cache[k];
    const text = HAND[k] || fromRules(k);
    return (cache[k] = text.split(";").map((s) => s.trim()).filter(Boolean).map((s) => {
      const [type, w, spec] = s.split(/\s+/);
      return { type, w: Number(w), spec, test: monthTest(k, spec) };
    }));
  }

  const DIS = {
    TYPES,
    HAND,
    hazards,
    handWritten: (k) => !!HAND[k],
    rulesFor: fromRules,
    get: (type) => TYPES[type],
    // the hazards of country k in month m (0-11) with their weights
    at(k, m) { return hazards(k).filter((h) => h.test(m)).map((h) => ({ type: h.type, w: h.w })); },
    // how exposed country k is in month m: the sum of its hazards in season
    weight(k, m) { return DIS.at(k, m).reduce((a, h) => a + h.w, 0); },

    // ---- timing ----
    graceSecs: 120,       // nothing in the first 2 minutes of a game, a simulation, or a new empire
    gapSecs: 40,          // at least this long between two disasters on one empire
    respondSecs: 30,      // to name the struck country
    missMult: 1.5,        // too slow: the damage is half as bad again
    maxDamage: 0.9,
    fadeSecs: 300,        // unrepaired damage is gone after about 5 minutes
    rivalRepairSecs: 60,  // solo AI rivals start repairs on their own after about this long
    // the chance of a disaster on one empire in one second, from the summed weight of its land in season.
    // The weight to the power 0.4: more land means more disasters, but much less than in proportion. On average an
    // empire of 5 countries gets one about every 3 minutes, 10 countries every 2 and a quarter, 20 every 1 and
    // three quarters; Japan alone a little under every 3; a single ordinary country every 7; Luxembourg every 20.
    // Never more often than every 75 s on average, however big the empire.
    perSec(weight) { return Math.min(1 / 75, Math.pow(Math.max(0, weight), 0.4) / 400); },

    // ---- picking one ----
    // which of `lands` is hit in month m (weighted by each one's hazards in season), or null
    pickCountry(lands, m, rnd = Math.random) {
      const ws = lands.map((k) => DIS.weight(k, m));
      let x = rnd() * ws.reduce((a, b) => a + b, 0);
      if (!(x > 0)) return null;
      for (let i = 0; i < lands.length; i++) if ((x -= ws[i]) < 0) return lands[i];
      return lands[lands.length - 1];
    },
    pickType(k, m, rnd = Math.random) {
      const hs = DIS.at(k, m);
      let x = rnd() * hs.reduce((a, h) => a + h.w, 0);
      for (const h of hs) if ((x -= h.w) < 0) return h.type;
      return hs.length ? hs[hs.length - 1].type : null;
    },
    severity(type, rnd = Math.random) { const [a, b] = TYPES[type].sev; return Math.round((a + rnd() * (b - a)) * 100) / 100; },
    // the share of the garrison killed (0 for types that don't kill): 10 to 30%, more with a worse disaster
    killShare(type, sev) { return !TYPES[type].kills ? 0 : TYPES[type].kill || Math.min(0.3, Math.max(0.1, 0.1 + (sev - 0.3) * 0.5)); },

    // ---- asteroids (World War, solo and the shared world). Times in game seconds (the calendar's: they stop
    // while the game or the world is paused). The first can't come before game year 2; after one, the next is
    // 1.5 to 3 game years away. It hits 1 to 3 countries anywhere on the map, unless Planetary Defense (src/data/tech.js)
    // shoots it down: solo, yours; in the shared world, anyone's.
    asteroid: {
      firstSecs: () => 12 * DIS.month(), // game year 2 at the earliest
      gapSecs: (rnd = Math.random) => Math.round((1.5 + 1.5 * rnd()) * 12 * DIS.month()),
      perSec: () => 1 / (6 * DIS.month()), // once it's due, about half a game year on average before it comes
      sites(keys, rnd = Math.random) { const n = 1 + Math.floor(rnd() * 3), pool = keys.slice(), out = []; while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]); return out; },
    },
    month: () => (root.CAL && root.CAL.secsPerMonth) || 180,

    // ---- the sea creature (World War, solo and the shared world): it rises out of a body of water and wrecks the
    // coasts around it until someone names the water. While it's up, every country on that water's coasts loses
    // `bleed` of its garrison a second; not named in `secs`, it smashes them (`smash` of each garrison, and a Port
    // or other building down a level) and sinks again by itself. Rare: at most one every `gapSecs` of game time.
    creature: { firstSecs: () => 9 * DIS.month(), gapSecs: (rnd = Math.random) => Math.round((10 + 8 * rnd()) * DIS.month()), perSec: () => 1 / (5 * DIS.month()), secs: 40, bleed: 0.01, smash: 0.35, reward: { gold: 150, supplies: 40 } },
    // the chance one building drops a level
    wreckChance(type, sev) { return TYPES[type].wrecks ? Math.min(0.7, 0.2 + sev * 0.6) : 0; },

    // ---- a disaster's record, the same in solo and on the server. Times are in seconds on the caller's clock.
    // { o: owner, type, sev, dmg (now), peak, at, due, named, missed, fix: null | { t0, t1, d0 } }
    hit(o, type, sev, t) { return { o, type, sev, dmg: sev, peak: sev, at: t, due: t + DIS.respondSecs, named: false, missed: false, fix: null }; },
    miss(rec) { rec.missed = true; rec.dmg = Math.min(DIS.maxDamage, rec.dmg * DIS.missMult); rec.peak = Math.max(rec.peak, rec.dmg); },
    // move a record on by dt seconds; false once the damage is gone
    step(rec, t, dt) {
      if (rec.fix) { rec.dmg = rec.fix.d0 * Math.max(0, (rec.fix.t1 - t) / (rec.fix.t1 - rec.fix.t0)); return t < rec.fix.t1; }
      rec.dmg = Math.max(0, rec.dmg - (rec.peak / DIS.fadeSecs) * dt);
      return rec.dmg > 0.005;
    },
    mult(rec) { return rec ? 1 - rec.dmg : 1; },
    // repairs take 20 to 40 s once paid for, the worse the longer
    repairSecs(dmg) { return Math.round(20 + 20 * Math.min(1, dmg / 0.7)); },
    startFix(rec, t) { rec.fix = { t0: t, t1: t + DIS.repairSecs(rec.dmg), d0: rec.dmg }; },
    // what a repair costs: more for worse damage and bigger countries (area in km²; ECON.sizeFactor is 0.4 to 3.2)
    cost(rec, area) {
      const E = root.ECON, f = E ? E.sizeFactor(area) : 1, d = rec.dmg;
      return { gold: Math.round(20 + 140 * d * f), supplies: Math.round(5 + 35 * d * f), troops: Math.round(2 + 14 * d * f) };
    },
    // "Typhoon damage: this country makes 40% less"
    damageLine(rec) { return `${TYPES[rec.type].name} damage: this country makes ${Math.round(rec.dmg * 100)}% less`; },

    // ---- on the page only: a small glyph on each damaged country ----
    // list: [{ k, state }] with state "new" (waiting to be named), "missed", "named" or "fix" (being repaired)
    draw(map, list) {
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const a in attrs) n.setAttribute(a, attrs[a]); if (parent) parent.appendChild(n); return n; };
      let L = map._disasters;
      if (!L) {
        const g = mk("g", { class: "dis-marks", "aria-hidden": "true" });
        map.unitLayer.parentNode.insertBefore(g, map.unitLayer);
        L = map._disasters = { g, sig: "" };
      }
      const sig = (list || []).map((d) => d.k + ":" + d.state).join(",");
      if (sig === L.sig) return;
      L.sig = sig;
      L.g.textContent = "";
      const xy = (k) => (root.COUNTRY_XY || {})[k] || map.centroid(k);
      for (const d of list || []) {
        if (!map.countryKeys.includes(d.k)) continue;
        const [x, y] = xy(d.k);
        const g = mk("g", { class: "dis-mark " + d.state, transform: `translate(${x + 7},${y - 7})` }, L.g);
        const s = mk("g", { class: "dm-s" }, g);
        // a warning triangle with a crack through it
        mk("path", { class: "dm-tri", d: "M0-6.2 6.4 5H-6.4Z" }, s);
        mk("path", { class: "dm-crack", d: "M-.8-3.4.9-.6-.9 1.2.6 3.6" }, s);
      }
    },
    clear(map) { if (map._disasters) DIS.draw(map, []); },
  };
  root.DIS = DIS;
})();
