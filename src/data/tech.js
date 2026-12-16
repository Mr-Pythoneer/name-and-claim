// World War research: a tech tree that lives in your capital. Shared by the page (solo and the shared world) and
// the server. Research costs troops from the capital's garrison (manpower), gold and supplies, and takes months of
// game time (CAL in src/data/calendar.js: a game month is CAL.secsPerMonth seconds, so it stops while the game or the
// shared world is paused); one project at a time. Its top is the Nuclear Program, a year's work.
//   lv = { key: level } of what's done.
(function () {
  const T = {
    list: [
      { key: "logistics", name: "Logistics", max: 3, needs: {}, cost: { troops: 40, gold: 120, supplies: 30, months: 2 },
        desc: (l) => `Every army of yours travels ${15 * l}% faster` },
      { key: "conscription", name: "Conscription", max: 3, needs: {}, cost: { troops: 30, gold: 140, supplies: 25, months: 2 },
        desc: (l) => `Every country of yours trains troops ${15 * l}% faster` },
      { key: "drill", name: "Drill", max: 3, needs: { conscription: 1 }, cost: { troops: 60, gold: 180, supplies: 40, months: 3 },
        desc: (l) => `Your attacking armies fight ${10 * l}% harder` },
      { key: "entrench", name: "Entrenchment", max: 2, needs: { conscription: 1 }, cost: { troops: 60, gold: 160, supplies: 40, months: 3 },
        desc: (l) => `Your defenders fight ${12 * l}% harder` },
      { key: "airstrike", name: "Air Strikes", max: 1, needs: { logistics: 1 }, cost: { troops: 80, gold: 250, supplies: 60, months: 4 },
        desc: () => `Bomb a country before you attack it: name it to kill ${Math.round(T.strikeKill({}) * 100)}% of its defenders` },
      { key: "bombers", name: "Heavy Bombers", max: 2, needs: { airstrike: 1 }, cost: { troops: 100, gold: 320, supplies: 80, months: 6 },
        desc: (l) => `Air strikes kill ${Math.round(T.strikeKill({ bombers: l }) * 100)}% and reload in ${T.strikeCooldown({ bombers: l })} s` },
      { key: "nuke", name: "Nuclear Program", max: 1, needs: { bombers: 1, drill: 1, logistics: 2 }, cost: { troops: 250, gold: 1500, supplies: 400, months: 12 },
        desc: () => `Wipe a country off the map for good. Only one you know to silver in the Atlas, and you have to type its name ${T.nuke.names} times in ${T.nuke.window} s` },
      // secret: hidden from the panel until every country on the map is gold in your Atlas (the Atlas lives in the
      // browser, so the page checks it and tells the server, as with the bomb's silver). It takes 12 game years, which
      // the Great Library doesn't shorten, and ends the game: solo, you win; in the shared world, the simulation ends.
      { key: "void", name: "Warhammer 40K", max: 1, secret: true, needs: {}, cost: { troops: 400, gold: 4000, supplies: 1200, months: 144 },
        desc: () => "Call a void ship to take you away. The world won't survive it leaving" },
    ],
    get(key) { return T.list.find((t) => t.key === key); },
    // what the next level costs: each level half as much again as the one before, and takes a quarter as long again.
    // secs is game seconds (months x CAL.secsPerMonth)
    costOf(key, level) {
      const c = T.get(key).cost, m = Math.pow(1.5, level || 0), months = c.months * (1 + 0.25 * (level || 0));
      return { troops: Math.round(c.troops * m), gold: Math.round(c.gold * m), supplies: Math.round(c.supplies * m), months, secs: Math.round(months * T.secsPerMonth()) };
    },
    // how long a project takes in game seconds, given the Great Library's rule (WONDERS.researchSecs) and what you hold
    timeOf(key, level, researchSecs, held) { const c = T.costOf(key, level); return T.get(key).secret ? c.secs : researchSecs(c.secs, held); },
    // shown in the panel: everything except a secret you haven't unlocked, started or finished
    shows(t, lv, busy, allGold) { return !t.secret || allGold || (lv || {})[t.key] || (busy && busy.key === t.key); },
    // every country of the map (keys) is gold (level 3) in the Atlas (level: Mastery.level)
    allGold: (keys, level) => keys.length > 0 && keys.every((k) => level(k) >= 3),
    secsPerMonth: () => (window.CAL && window.CAL.secsPerMonth) || 180,
    // why it can't be researched yet (null when it can): prerequisites and top level only; costs are checked apart
    blocked(lv, key, allGold) {
      const t = T.get(key), l = (lv || {})[key] || 0;
      if (!t) return "Unknown research.";
      if (l >= t.max) return "Done.";
      if (t.secret && !allGold) return "Unknown research.";
      const miss = Object.entries(t.needs).filter(([k, n]) => ((lv || {})[k] || 0) < n);
      const words = miss.map(([k, n]) => `${T.get(k).name}${T.get(k).max > 1 ? " " + n : ""}`);
      return words.length ? `Needs ${words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words[words.length - 1] : words[0]}.` : null;
    },
    // effects
    speedMult: (lv) => 1 + 0.15 * ((lv || {}).logistics || 0),
    growMult: (lv) => 1 + 0.15 * ((lv || {}).conscription || 0),
    attackMult: (lv) => 1 + 0.1 * ((lv || {}).drill || 0),
    defendMult: (lv) => 1 + 0.12 * ((lv || {}).entrench || 0),
    // air strikes: name a country within range of your capital or one of your Airfields
    strike: { gold: 40, supplies: 15, range: 320, minKill: 3 },
    strikeKill: (lv) => 0.3 + 0.12 * ((lv || {}).bombers || 0),
    strikeCooldown: (lv) => 45 - 10 * ((lv || {}).bombers || 0),
    // the bomb: name the country `names` times within `window` seconds of starting
    nuke: { gold: 400, supplies: 120, names: 15, window: 60, cooldown: 300, silver: 2 },
  };
  window.TECH = T;
})();
