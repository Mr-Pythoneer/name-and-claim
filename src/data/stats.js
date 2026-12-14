// World War: what a country yields comes from its real people and economy, not its land area.
// Loaded by the page (solo + shared world client) and by server/server.js, so both use the same numbers.
// Classic rules don't use this file: they keep ECON.yieldOf (size, seas, neighbours).
//
// POP: people, in millions (about 2023). GDP: economy size, billions of US dollars (about 2023, nominal).
// Rounded; the order of magnitude matters more than the last digit. Places with little reliable data
// (North Korea, Syria, Western Sahara, Eritrea, South Sudan, Cuba, Turkmenistan) are best estimates.
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const POP = {
    // Americas
    canada: 39, greenland: 0.056, usa: 335, mexico: 129, guatemala: 18.1, costarica: 5.2, panama: 4.5,
    venezuela: 28.8, cuba: 11.1, jamaica: 2.8, colombia: 52, peru: 34.4, brazil: 216, argentina: 46.7, chile: 19.6,
    ecuador: 18.2, belize: 0.41, honduras: 10.6, elsalvador: 6.4, nicaragua: 7, bahamas: 0.41, haiti: 11.7,
    dominicanrep: 11.3, trinidad: 1.5, barbados: 0.28, grenada: 0.126, stvincent: 0.104, stlucia: 0.18,
    dominica: 0.073, antigua: 0.094, stkitts: 0.047, guyana: 0.81, suriname: 0.62, bolivia: 12.4, paraguay: 6.9,
    uruguay: 3.4,
    // Europe
    uk: 68.3, france: 68.2, spain: 48.4, portugal: 10.5, italy: 58.9, greece: 10.4, germany: 84.5, poland: 36.7,
    ukraine: 37, turkey: 85.3, norway: 5.5, finland: 5.6, sweden: 10.5, ireland: 5.3, denmark: 5.9, croatia: 3.9,
    romania: 19, bulgaria: 6.4, czechia: 10.9, serbia: 6.6, iceland: 0.39, netherlands: 17.9, belgium: 11.8,
    luxembourg: 0.66, switzerland: 8.8, austria: 9.1, liechtenstein: 0.039, monaco: 0.038, andorra: 0.08,
    sanmarino: 0.034, vatican: 0.0008, malta: 0.54, slovenia: 2.1, slovakia: 5.4, hungary: 9.6, bosnia: 3.2,
    montenegro: 0.62, albania: 2.8, northmacedonia: 1.8, kosovo: 1.7, moldova: 2.5, belarus: 9.2, lithuania: 2.9,
    latvia: 1.9, estonia: 1.37, cyprus: 1.3, georgia: 3.7, armenia: 3, azerbaijan: 10.1,
    // Asia
    saudi: 36.9, iraq: 45.5, iran: 89.2, kazakhstan: 19.9, india: 1430, mongolia: 3.4, china: 1410, russia: 144,
    japan: 124.5, southkorea: 51.7, indonesia: 278, vietnam: 99, philippines: 117, thailand: 71.8, malaysia: 34.3,
    singapore: 5.9, syria: 23, lebanon: 5.4, israel: 9.8, palestine: 5.4, jordan: 11.3, kuwait: 4.3, bahrain: 1.5,
    qatar: 2.7, uae: 9.5, oman: 4.6, yemen: 34.4, turkmenistan: 6.5, uzbekistan: 35.6, kyrgyzstan: 7,
    tajikistan: 10.1, afghanistan: 41.5, pakistan: 240, nepal: 30.9, bhutan: 0.79, bangladesh: 173, srilanka: 22,
    maldives: 0.52, myanmar: 54.6, laos: 7.7, cambodia: 17.4, brunei: 0.45, timorleste: 1.36, northkorea: 26.2,
    taiwan: 23.4,
    // Africa
    egypt: 112.7, libya: 6.9, algeria: 45.6, morocco: 37.8, ethiopia: 126.5, somalia: 18.1, chad: 18.3, sudan: 48.1,
    niger: 27.2, nigeria: 223.8, ghana: 34.1, tanzania: 67.4, angola: 36.7, madagascar: 30.3, southafrica: 60.4,
    drcongo: 102.3, kenya: 55.1, mozambique: 33.9, malawi: 20.9, uganda: 48.6, tunisia: 12.5, westernsahara: 0.59,
    mauritania: 4.9, mali: 23.3, senegal: 17.8, gambia: 2.8, guineabissau: 2.2, guinea: 14.2, sierraleone: 8.8,
    liberia: 5.4, ivorycoast: 28.9, burkinafaso: 23.3, togo: 9.1, benin: 13.7, cameroon: 28.6, car: 5.7,
    eqguinea: 1.7, gabon: 2.4, congo: 6.1, southsudan: 11.1, eritrea: 3.7, djibouti: 1.1, rwanda: 14.1,
    burundi: 13.2, zambia: 20.6, zimbabwe: 16.7, namibia: 2.6, botswana: 2.7, lesotho: 2.3, eswatini: 1.2,
    comoros: 0.85, mauritius: 1.26, seychelles: 0.12, capeverde: 0.6, saotome: 0.23,
    // Oceania
    australia: 26.6, newzealand: 5.2, png: 10.3, solomon: 0.74, fiji: 0.94, vanuatu: 0.33, samoa: 0.23,
    tonga: 0.107, kiribati: 0.133, marshall: 0.042, micronesia: 0.115, palau: 0.018, nauru: 0.0126,
  };
  const GDP = {
    // Americas
    canada: 2140, greenland: 3.3, usa: 27360, mexico: 1790, guatemala: 104, costarica: 86, panama: 83,
    venezuela: 92, cuba: 107, jamaica: 19, colombia: 364, peru: 268, brazil: 2170, argentina: 640, chile: 335,
    ecuador: 119, belize: 3.2, honduras: 34, elsalvador: 34, nicaragua: 17.8, bahamas: 14, haiti: 20,
    dominicanrep: 121, trinidad: 28, barbados: 6.4, grenada: 1.3, stvincent: 1.1, stlucia: 2.5, dominica: 0.65,
    antigua: 2, stkitts: 1.1, guyana: 17, suriname: 3.6, bolivia: 46, paraguay: 43, uruguay: 77,
    // Europe
    uk: 3340, france: 3030, spain: 1580, portugal: 287, italy: 2250, greece: 238, germany: 4460, poland: 810,
    ukraine: 179, turkey: 1110, norway: 485, finland: 300, sweden: 593, ireland: 545, denmark: 404, croatia: 82,
    romania: 351, bulgaria: 102, czechia: 330, serbia: 75, iceland: 31, netherlands: 1120, belgium: 632,
    luxembourg: 86, switzerland: 885, austria: 516, liechtenstein: 7.4, monaco: 9, andorra: 3.7, sanmarino: 1.9,
    vatican: 0.02, malta: 21, slovenia: 69, slovakia: 133, hungary: 213, bosnia: 27, montenegro: 7.4, albania: 23,
    northmacedonia: 15, kosovo: 10.4, moldova: 16, belarus: 72, lithuania: 79, latvia: 43, estonia: 41, cyprus: 32,
    georgia: 30, armenia: 24, azerbaijan: 72,
    // Asia
    saudi: 1070, iraq: 250, iran: 400, kazakhstan: 262, india: 3570, mongolia: 20, china: 17790, russia: 2020,
    japan: 4210, southkorea: 1710, indonesia: 1370, vietnam: 430, philippines: 437, thailand: 515, malaysia: 400,
    singapore: 501, syria: 15, lebanon: 18, israel: 510, palestine: 17, jordan: 51, kuwait: 160, bahrain: 44,
    qatar: 213, uae: 504, oman: 108, yemen: 21, turkmenistan: 60, uzbekistan: 90, kyrgyzstan: 14, tajikistan: 12,
    afghanistan: 17, pakistan: 338, nepal: 41, bhutan: 2.9, bangladesh: 437, srilanka: 84, maldives: 6.6,
    myanmar: 65, laos: 15.8, cambodia: 31, brunei: 15, timorleste: 2.1, northkorea: 28, taiwan: 757,
    // Africa
    egypt: 396, libya: 50, algeria: 240, morocco: 141, ethiopia: 160, somalia: 11, chad: 13, sudan: 30, niger: 17,
    nigeria: 363, ghana: 76, tanzania: 79, angola: 85, madagascar: 16, southafrica: 377, drcongo: 67, kenya: 108,
    mozambique: 21, malawi: 13, uganda: 49, tunisia: 48, westernsahara: 0.9, mauritania: 10.4, mali: 21,
    senegal: 31, gambia: 2.3, guineabissau: 2, guinea: 23, sierraleone: 3.8, liberia: 4.3, ivorycoast: 79,
    burkinafaso: 20, togo: 9.2, benin: 19.7, cameroon: 48, car: 2.6, eqguinea: 12, gabon: 21, congo: 15,
    southsudan: 5, eritrea: 2.3, djibouti: 3.9, rwanda: 14, burundi: 2.6, zambia: 28, zimbabwe: 35, namibia: 12.4,
    botswana: 19.4, lesotho: 2.1, eswatini: 4.6, comoros: 1.3, mauritius: 14.4, seychelles: 2.1, capeverde: 2.6,
    saotome: 0.6,
    // Oceania
    australia: 1720, newzealand: 253, png: 31, solomon: 1.6, fiji: 5.5, vanuatu: 1.1, samoa: 0.94, tonga: 0.5,
    kiribati: 0.28, marshall: 0.28, micronesia: 0.46, palau: 0.26, nauru: 0.15,
  };

  const S = {
    POP, GDP,
    // the median of the 198 countries on the Entire world map, so a middling country yields about what it did when
    // yields came from land area
    popMid: 9.1, gdpMid: 38,
    // how strongly size counts (1 would be in proportion). China and India train about 7 times a median country,
    // the USA makes about 8.5 times its gold, Nauru trains an eighth as much.
    popPow: 0.38, gdpPow: 0.33, supPow: 0.32,
    floor: 0.12,   // the smallest share of a median country anything yields (Vatican City, Nauru)
    // a median country's yields. Chosen so the average study-list country trains what it did when yields came from
    // land area (0.145 troops a second), which the capital guard and research costs are balanced on.
    troopBase: 0.08, goldBase: 0.16, supBase: 0.009,
    goldPerSea: 0.025, // a little trade gold for each sea it touches (up to 4)

    // people and economy as a share of a median country (1 = median)
    popFactor(k) { return Math.max(S.floor, Math.pow((POP[k] || S.popMid) / S.popMid, S.popPow)); },
    gdpFactor(k, pow) { return Math.max(S.floor, Math.pow((GDP[k] || S.gdpMid) / S.gdpMid, pow || S.gdpPow)); },
    // farmland and mines: a little more supplies from big land (x0.8 to x1.25)
    landFactor(area) { return Math.max(0.8, Math.min(1.25, Math.pow((area || 150000) / 150000, 0.07))); },

    // World War yields a second: troops from people, gold from the economy (plus some sea trade), supplies from
    // industry (the economy, a little from land). k: country key; info: { area, coasts } as for ECON.yieldOf
    yieldOf(k, info) {
      const i = info || {};
      return {
        troops: S.troopBase * S.popFactor(k),
        gold: S.goldBase * S.gdpFactor(k) + S.goldPerSea * Math.min(4, i.coasts || 0),
        supplies: S.supBase * S.gdpFactor(k, S.supPow) * S.landFactor(i.area),
      };
    },
    // troops guarding an unclaimed country in World War: more people fight back harder (Classic: WAR.neutralGarrison)
    neutralGarrison(k) { return Math.round(4 + 7 * Math.min(8, S.popFactor(k))); },

    // words that don't give a country away: every band holds at least a dozen countries (the top ones 15 and 18)
    popWord(k) {
      const p = POP[k] || S.popMid;
      return p >= 80 ? "Very large population" : p >= 25 ? "Large population"
        : p >= 5 ? "Mid-sized population" : p >= 0.5 ? "Small population" : "Tiny population";
    },
    econWord(k) {
      const g = GDP[k] || S.gdpMid;
      return g >= 1000 ? "rich economy" : g >= 150 ? "strong economy"
        : g >= 25 ? "modest economy" : g >= 3 ? "small economy" : "tiny economy";
    },
    // "84.5 million", "1.4 billion", "39,000"
    people(m) {
      if (m >= 1000) return `${(Math.round(m / 100) / 10).toString()} billion`;
      if (m >= 1) return `${(m >= 10 ? Math.round(m) : Math.round(m * 10) / 10).toString()} million`;
      return Math.round(m * 1e6).toLocaleString("en-US");
    },
    // "$4.5 trillion", "$810 billion", "$650 million"
    money(b) {
      if (b >= 1000) return `$${(Math.round(b / 100) / 10).toString()} trillion`;
      if (b >= 1) return `$${(b >= 10 ? Math.round(b) : Math.round(b * 10) / 10).toString()} billion`;
      return `$${Math.round(b * 1000)} million`;
    },
    // one line for the panel. named: the panel shows the country's name, so the real figures can show too.
    // "Large population, rich economy: +0.2 troops, +0.4 gold, +0.02 supplies a second."
    yieldLine(k, info, mult, named) {
      const y = S.yieldOf(k, info), m = mult == null ? 1 : mult, n = (x) => (Math.round(x * m * 100) / 100).toString();
      const facts = named && POP[k] != null ? ` (${S.people(POP[k])} people, economy ${S.money(GDP[k])} a year)` : "";
      return `${S.popWord(k)}, ${S.econWord(k)}${facts}: +${n(y.troops)} troops, +${n(y.gold)} gold, +${n(y.supplies)} supplies a second.`;
    },
  };
  root.STATS = S;
})();
