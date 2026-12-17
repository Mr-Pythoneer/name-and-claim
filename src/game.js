// Name & Claim: game state, conquest loop, events, rivals, practice test, atlas, saving.
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const coarse = matchMedia("(pointer: coarse)").matches;

  // ---------- data ----------
  const COUNTRIES = {}, WATERS = {}, PLACES = {};
  for (const [key, id, name, region, aliases] of window.COUNTRY_ROWS) {
    COUNTRIES[key] = PLACES[key] = { key, id, name, region, aliases, type: "country" };
  }
  for (const w of window.WATER_ROWS) WATERS[w.key] = PLACES[w.key] = { ...w, type: "water" };
  const INDEX = Answer.buildIndex(Object.values(PLACES));
  const LAND = {};
  for (const k in COUNTRIES) LAND[k] = new Set();
  for (const [a, b] of window.LAND_LINKS) { LAND[a].add(b); LAND[b].add(a); }
  const COAST = {};
  for (const k in COUNTRIES) COAST[k] = [];
  for (const w of window.WATER_ROWS) for (const c of w.coasts) COAST[c].push(w.key);
  const ALL_REGIONS = window.REGIONS.map((r) => r.key);
  // Practice and the Atlas always stay on the study list, whichever map is loaded
  const onList = (k) => !!WATERS[k] || !window.STUDY_KEYS || window.STUDY_KEYS.has(k);
  const STUDY_COUNT = Object.keys(PLACES).filter(onList).length;
  // switch between the study map and the entire world: remember the choice, reload, then carry on with `then`
  function switchMap(to, then) {
    try { localStorage.setItem("nameclaim.map", to); sessionStorage.setItem("nameclaim.then", JSON.stringify(then)); } catch { /* storage blocked */ }
    history.replaceState(null, "", location.pathname + location.search);
    location.reload();
  }
  const mapOf = (campaign) => (CAMPAIGNS[campaign] && CAMPAIGNS[campaign].map) || "study";
  const REGION_NAME = Object.fromEntries(window.REGIONS.map((r) => [r.key, r.name]));

  const CAMPAIGNS = {
    world: { name: "Whole world", regions: ALL_REGIONS, waters: window.WATER_ROWS.map((w) => w.key), rivals: 3 },
    // every country on the map, not just the study list (src/data/full.js); the page reloads into that map
    full: { name: "Entire world", regions: ALL_REGIONS, waters: window.WATER_ROWS.map((w) => w.key), rivals: 4, map: "full" },
    americas: { name: "The Americas", regions: ["americas"], waters: window.REGION_WATERS.americas, rivals: 2 },
    europe: { name: "Europe", regions: ["europe"], waters: window.REGION_WATERS.europe, rivals: 2 },
    africa: { name: "Africa", regions: ["africa"], waters: window.REGION_WATERS.africa, rivals: 2 },
    // Simulation 00, the guided training run (src/tutorial.js): a few countries, one scripted rival, never saved
    training: { name: "Training", countries: ["kenya", "tanzania", "uganda", "ethiopia", "somalia", "sudan", "egypt", "drcongo", "malawi", "mozambique", "madagascar"],
      regions: ["africa"], waters: ["indian", "redsea"], rivals: 1, training: true },
    asia_oceania: { name: "Asia & Oceania", regions: ["asia", "oceania"], waters: window.REGION_WATERS.asia_oceania, rivals: 2 },
  };
  // World War only: warGrow scales rival garrison growth, rivalBarracks is the Barracks level of a rival capital,
  // warMargin is the share of its army a rival expects to have left after a win before it attacks
  const DIFF = {
    easy: { name: "Easy", startHints: 3, hintMax: 6, officeEvery: 80, review: [50, 70], reviewTime: 20, rivalMove: 34, rivalAttack: 100, revealAfter: 2, letterAfter: 1, missPenalty: 0.2,
      warGrow: 0.7, rivalBarracks: 0, warMargin: 0.35 },
    normal: { name: "Normal", startHints: 1, hintMax: 4, officeEvery: 110, review: [38, 55], reviewTime: 14, rivalMove: 24, rivalAttack: 65, revealAfter: 2, letterAfter: 0, missPenalty: 0.35,
      warGrow: 1, rivalBarracks: 1, warMargin: 0.2 },
    hard: { name: "Hard", startHints: 0, hintMax: 0, officeEvery: 0, review: [28, 40], reviewTime: 9, rivalMove: 16, rivalAttack: 45, revealAfter: 3, letterAfter: 0, missPenalty: 0.5,
      warGrow: 1.35, rivalBarracks: 2, warMargin: 0.05 },
  };
  const FAC = {
    market: { name: "Market", cost: 25, desc: "+1.2 gold a second" },
    barracks: { name: "Barracks", cost: 25, desc: "+0.9 troops a second" },
    port: { name: "Port", cost: 30, desc: "Lets you chart the seas on this coast", coastal: true },
    fort: { name: "Fort", cost: 35, desc: "Saves this country from one rebellion or invasion" },
    office: { name: "Map Office", cost: 60, desc: "Makes a hint token every couple of minutes", hints: true },
    factory: { ...ECON.buildings.factory },
    plaza: { ...ECON.buildings.plaza },
    airfield: { ...WAR.airfield }, // World War campaigns only (war: true)
    depot: { ...WAR.depot },
  };
  const snd = (n) => window.Sound && window.Sound.play(n);
  const REVOLT_GAP = 60; // game seconds before the same country can revolt again
  const RIVALS = [
    { id: "r0", name: "Teal Empire" },
    { id: "r1", name: "Ochre Empire" },
    { id: "r2", name: "Slate Empire" },
    { id: "r3", name: "Rust Empire" },
  ];
  // each rival is one of the AIs in src/data/ais.js; old saves (and anything unknown) fall back to the plain empires
  const AI_BY = Object.fromEntries([...window.AIS, window.AI_DRILL].map((a) => [a.key, a]));
  const AI_PLAIN = { acc: 1, speed: 1, attack: 1, minLands: 4, grow: 1 };
  const rivalOf = (id) => (S && S.rivals ? S.rivals.find((r) => r.id === id) : null);
  const aiOf = (rv) => ({ ...AI_PLAIN, ...((rv && AI_BY[rv.ai]) || {}) });
  const rivalName = (id) => { const r = rivalOf(id); return (r && r.name) || (RIVALS.find((x) => x.id === id) || {}).name || "A rival"; };

  // ---------- storage ----------
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: play on without saving */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const SAVE_KEY = "nameclaim.save.v1", MASTERY_KEY = "nameclaim.mastery.v1";

  // ---------- mastery ----------
  const Mastery = {
    data: store.get(MASTERY_KEY) || {},
    rec(key) { return this.data[key] || { c: 0, m: 0, s: 0 }; },
    record(key, ok, assisted) {
      const r = this.rec(key);
      if (ok) { r.c++; r.s = assisted ? r.s : r.s + 1; } else { r.m++; r.s = 0; }
      r.t = Date.now();
      this.data[key] = r;
      store.set(MASTERY_KEY, this.data);
    },
    level(key) {
      const r = this.rec(key);
      if (!r.c) return 0;
      if (r.c >= 6 && r.s >= 3) return 3;
      if (r.c >= 3 && r.c / (r.c + r.m) >= 0.6) return 2;
      return 1;
    },
    acc(key) { const r = this.rec(key); return r.c + r.m ? r.c / (r.c + r.m) : 0; },
  };

  // ---------- map ----------
  const map = WorldMap($("#map"), {
    onCountry: (k, e) => onCountryClick(k, e),
    onWater: (k) => onWaterClick(k),
    onWild: () => onWildClick(),
    onEmpty: () => deselect(),
  });

  // ---------- UI helpers ----------
  const ui = {
    prompt: $("#prompt"), input: $("#answer"), feedback: $("#feedback"), panel: $("#panel"),
    go: $("#btn-go"), hint: $("#btn-hint"), skip: $("#btn-skip"), log: $("#log"),
  };
  function feedback(text, cls = "info") {
    ui.feedback.textContent = text;
    ui.feedback.className = cls;
    ui.feedback.classList.remove("pop"); void ui.feedback.offsetWidth; ui.feedback.classList.add("pop");
  }
  function log(text, cls = "") {
    const d = document.createElement("div");
    d.className = "entry " + cls;
    d.textContent = text;
    ui.log.prepend(d);
    while (ui.log.children.length > 4) ui.log.lastChild.remove();
    setTimeout(() => d.classList.add("fade"), 6500);
    setTimeout(() => d.remove(), 7600);
  }
  function show(id) {
    const was = $$(".screen").find((s) => !s.hidden)?.id || null;
    $$(".screen").forEach((s) => (s.hidden = s.id !== id));
    document.body.classList.toggle("screen-open", !!id);
    if (window.SimFX && was !== id) window.SimFX.screenChange(was, id);
  }
  function focusInput() { if (!coarse) ui.input.focus(); }
  const fmt = (n) => Math.floor(n).toLocaleString("en-US");
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const placeXY = (key) => (WATERS[key] ? map.waterPoint(key) : map.centroid(key));
  const theName = (key) => {
    const n = PLACES[key].name;
    return /Ocean|Sea|Gulf|River|Lakes/.test(n) || key === "usa" || key === "uk" || key === "philippines" ? "the " + n : n;
  };
  function letterHint(name) {
    return name.split("").map((ch, i) => (i === 0 ? ch : /[a-z]/i.test(ch) ? "_" : ch === " " ? "   " : ch)).join(" ").replace(/ {5}/g, "   ")
      + `  (${name.replace(/[^a-z]/gi, "").length} letters)`;
  }

  // ---------- game state ----------
  let mode = "title"; // title | campaign | practice
  let S = null;
  let sel = null; // { type: "country"|"water", key }
  let event = null;
  let bonus = false;
  let fest = null; // key of the country waiting for its festival answer
  // On the study map your own countries aren't named in their panel, so late in a game you still practise them.
  const ownUnnamed = () => false; // your own countries are named on every map now (they used to stay unnamed on the study map)
  let P = null; // practice state
  let camp = { countries: new Set(), waters: new Set() };

  function setCamp() {
    const c = CAMPAIGNS[S.campaign];
    camp = {
      countries: new Set(c.countries || Object.values(COUNTRIES).filter((x) => c.regions.includes(x.region)).map((x) => x.key)),
      waters: new Set(c.waters),
    };
  }

  function newCampaign(campaign, diff, war) {
    war = !!war && !CAMPAIGNS[campaign].training; // training is always classic
    if (mapOf(campaign) !== window.MAPSET) return switchMap(mapOf(campaign), { start: [campaign, diff, war] });
    S = {
      v: 1, campaign, diff, t: 0, gold: 30, troops: 18, hints: DIFF[diff].startHints, hintClock: 0,
      owner: {}, fac: {}, charted: {}, rivals: [], misses: {}, cooldown: {}, scouted: {}, hinted: {},
      nextReview: 1e9, recent: [], queue: [], started: false, homeland: null, lakes: [], over: false, paused: false,
      supplies: ECON.startSupplies, morale: ECON.moraleStart, happy: {}, festCd: {}, revoltCd: {},
      stats: { right: 0, wrong: 0, claimed: 0, defended: 0, lost: 0, charted: 0 },
      wonders: {}, wonderCd: {}, wonderRun: null, libClock: 0, // regional wonders (src/data/wonders.js)
    };
    if (CAMPAIGNS[campaign].training) Object.assign(S, { training: true, gold: 60, troops: 40 });
    // World War: troops live in countries (gar), attacks travel as armies and end in battles
    S.war = war;
    if (war) Object.assign(S, { troops: 0, gar: {}, armies: [], battles: [], clashes: [], nextArmy: 1, tech: newTech(), nuked: {}, builds: {}, guard: {}, occ: {}, cut: {} });
    setCamp();
    startCampaignView();
    feedback("Choose your homeland. Click any lit country, then type its name.", "info");
  }

  function startCampaignView() {
    mode = "campaign";
    event = null; bonus = false; fest = null; sel = null; clearTrouble(); strike = null; nukeRun = null; spyRun = null; raid = null;
    document.body.classList.remove("practicing");
    show(null);
    ui.go.textContent = "Claim";
    ui.skip.hidden = true;
    ui.hint.hidden = DIFF[S.diff].hintMax === 0;
    $("#s-lands-t").textContent = "/" + camp.countries.size;
    $("#s-waters-t").textContent = "/" + camp.waters.size;
    $("#s-troops").parentNode.title = S.war ? "Troops: every country trains its own and keeps them there. The total of your garrisons" : "Troops: spent to claim countries";
    order = null; moving = null; shownMonth = -1; cutDirty = true;
    if (!S.replay) S.replay = freshReplay();
    warSync();
    buildJump();
    paint();
    hud(true);
    updatePanel();
    setPaused(false);
    const stage = $("#stage");
    const tall = stage.clientHeight > stage.clientWidth * 1.1;
    if (tall && S.started && myLands().length) map.focusCountry(S.homeland && mine(S.homeland) ? S.homeland : myLands()[0], { pad: 3, minZoom: 2.4, maxZoom: 3.5 });
    else if (S.campaign === "world") tall ? map.focusPoint([520, 230], 1.8) : map.reset();
    else map.fitBounds(map.boundsOf([...camp.countries]), { pad: 0.08, maxZoom: 5, minZoom: tall ? 1.8 : 1 });
  }

  const mine = (k) => S.owner[k] === "p";
  const myLands = () => Object.keys(S.owner).filter((k) => S.owner[k] === "p");
  // ---- the replay (src/replay.js): every change of hands is noted here, with real colours so it doesn't depend on
  // the theme. S.replay = { t0, start: {country: owner}, owners: {id: {name, color}}, events: [[t, country, owner|null|"x"]] }
  // Saves from before replays start theirs from the moment they're loaded.
  const repNow = new WeakMap(); // replay -> who holds what as of its last event
  function freshReplay() {
    const rp = { t0: Math.round(S.t * 10) / 10, start: {}, owners: {}, events: [] };
    for (const k in S.owner) { rp.start[k] = S.owner[k]; repWho(rp, S.owner[k]); }
    for (const k in S.nuked || {}) if (S.nuked[k]) rp.start[k] = "x";
    return rp;
  }
  function repWho(rp, o) {
    if (o && o !== "x" && !rp.owners[o]) rp.owners[o] = { name: o === "p" ? "You" : rivalName(o), color: cssColor(o) || "#888" };
  }
  let cutDirty = true; // ownership, a capital or charting changed: work out the cut-off land again (src/data/occupation.js)
  function note(k) {
    cutDirty = true;
    const rp = S && S.replay;
    if (!rp) return;
    let cur = repNow.get(rp);
    if (!cur) { cur = { ...rp.start }; for (const [, key, o] of rp.events) cur[key] = o; repNow.set(rp, cur); }
    const o = nukedAt(k) ? "x" : S.owner[k] || null;
    if ((cur[k] || null) === o) return;
    cur[k] = o;
    repWho(rp, o);
    rp.events.push([Math.round(S.t * 10) / 10, k, o]);
  }
  let lastRun = null; // the replay of the campaign that just ended (its save is gone by then)
  const facOf = (k) => S.fac[k] || {};
  const lvOf = (k, type) => ECON.levelOf(facOf(k), type);
  const countFac = (type) => myLands().filter((k) => lvOf(k, type) || (S.builds && S.builds[k] && S.builds[k].type === type)).length; // one under construction counts
  const sumLv = (type, fn = (l) => l) => myLands().reduce((a, k) => a + fn(lvOf(k, type)), 0);
  const chartedCount = () => Object.keys(S.charted).filter((w) => S.charted[w]).length;
  const campCoasts = (k) => COAST[k].filter((w) => camp.waters.has(w));

  function reach(key) {
    if (!camp.countries.has(key) || mine(key) || nukedAt(key)) return null;
    if (!S.started) return "home";
    if (S.war) return sourceKeys(key).length ? "war" : null;
    for (const n of LAND[key]) if (camp.countries.has(n) && mine(n)) return "land";
    for (const w of campCoasts(key)) {
      if (S.charted[w] && WATERS[w].coasts.some((c) => mine(c) && facOf(c).port)) return "sea";
    }
    return null;
  }
  function canChart(w) {
    return camp.waters.has(w) && !S.charted[w] && WATERS[w].coasts.some((c) => mine(c) && facOf(c).port);
  }
  function claimCost(key, how) {
    if (!S.started) return 0;
    let c = 6 + Math.floor(myLands().length * 1.1);
    if (S.owner[key]) c = c * 2 + 4;
    if (how === "sea") c += 3;
    c *= spyCut(S.owner[key]); // a spy ring on its owner
    return Math.ceil(c * ECON.costMult(S.morale));
  }
  const supplyCost = (key) => (S.started ? ECON.claimSupplies(myLands().length, !!S.owner[key] && !mine(key)) : 0);
  const chartCost = () => (wfx().freeChart ? 0 : 15 + 5 * chartedCount());
  // cost of the next level of a building in country k (level 1 = building it)
  // what a country is worth: its size, the campaign's seas it touches, its land neighbours (ECON.yieldOf)
  const geoOf = (k) => ({ area: (window.COUNTRY_AREA || {})[k], coasts: campCoasts(k).length, neighbours: [...LAND[k]].filter((n) => camp.countries.has(n)).length });
  let yieldCache = { camp: null, y: {} };
  function yieldOf(k) {
    const war = !!(S && S.war); // World War: from real population and economy (STATS); Classic: size, seas, neighbours
    if (yieldCache.camp !== camp || yieldCache.war !== war) yieldCache = { camp, war, y: {} };
    return yieldCache.y[k] || (yieldCache.y[k] = war ? STATS.yieldOf(k, geoOf(k)) : ECON.yieldOf(geoOf(k)));
  }
  // the panel's yield line; named: the panel shows the country's name, so World War can show its real figures too
  const yieldLine = (k, mult, named) => (S && S.war ? STATS.yieldLine(k, geoOf(k), mult, named) : ECON.yieldLine(geoOf(k), mult));
  const facCost = (type, k) => { const l = k ? lvOf(k, type) : 0; return ECON.levelCost(FAC[type].cost, l, countFac(type) - (l ? 1 : 0)); };
  function facDesc(type, l) {
    if (type === "port") return S.war ? "Lets you chart the seas on this coast, and armies sail from here at full speed" : FAC.port.desc;
    if (type === "airfield") return `Armies fly from here to countries nearby, up to ${WAR.airCap(l)} troops a flight`;
    if (type === "depot") return `Armies setting off from here travel ${Math.round(WAR.depotBoost * l * 100)}% faster`;
    if (S.war && type === "barracks") return `+${(WAR.growth(0, l)).toFixed(1)} troops a second here`;
    if (S.war && type === "fort") return `Defenders here fight ${Math.round(100 * WAR.fortBonus * l / WAR.defend)}% harder. Also saves it from ${l === 1 ? "one rebellion" : l + " rebellions"}`;
    if (type === "office") {
      const hints = DIFF[S.diff].hintMax ? (l > 1 ? `Hints come ${l} times as fast. ` : "Makes a hint token every couple of minutes. ") : "";
      return `${hints}Raises your administration limit by ${ECON.officeAdmin(l)}`;
    }
    return ECON.facEffect(type, l);
  }
  function rates() {
    const lands = myLands();
    let gold = 0.6 + 0.7 * chartedCount(), troops = 0.5, land = 0;
    for (const k of lands) {
      const m = ECON.incomeMult(happyOf(k)) * damageMult(k) * occMult(k) * cutMult(k), f = facOf(k), y = yieldOf(k); // damageMult: natural disasters; occMult, cutMult: occupation and encirclement
      gold += m * (y.gold + ECON.marketGold(ECON.levelOf(f, "market")));
      troops += m * (y.troops + ECON.barracksTroops(ECON.levelOf(f, "barracks")));
      land += m * y.supplies;
    }
    const fx = wfx(); // wonders you hold
    troops *= fx.troops;
    if (S.war) troops = lands.reduce((a, k) => a + (battleAt(k) ? 0 : warGrowth(k)), 0); // each country grows its own garrison
    return { gold: gold * fx.gold, troops, supplies: (ECON.baseSupplies + land + lands.reduce((a, k) => a + ECON.factoryAt(lvOf(k, "factory")) * damageMult(k) * occMult(k) * cutMult(k), 0)) * fx.supplies - ECON.upkeep * lands.length };
  }

  // ---------- happiness, morale, administration ----------
  const happyOf = (k) => (S.happy[k] == null ? ECON.happyStart : S.happy[k]);
  const adminCap = () => ECON.adminCap(sumLv("office", ECON.officeAdmin));
  const overCap = () => Math.max(0, myLands().length - adminCap());
  const isShort = (r) => S.supplies <= 0 && (r || rates()).supplies < 0;
  const addMorale = (what) => { S.morale = ECON.clampMorale(S.morale + ECON.morale[what]); };
  const moraleWord = (m) => (m >= 75 ? "high" : m >= 45 ? "steady" : "low");
  let hopCache = { home: undefined, dist: {} };
  function hopsTo(k) {
    if (!S.homeland) return 6;
    if (hopCache.home !== S.homeland) hopCache = { home: S.homeland, dist: ECON.hops(S.homeland, LAND) };
    return ECON.hopsOf(hopCache.dist, k);
  }
  const happyTarget = (k, r) => Math.min(100, ECON.target({ plaza: lvOf(k, "plaza"), hops: hopsTo(k), over: overCap(), short: isShort(r) }) + wfx().happy);
  const festCost = () => ECON.festivalCost(myLands().length);
  function moodOf(k) {
    if (!mine(k)) return false;
    if (event && event.key === k && event.kind === "revolt") return "revolt";
    return happyOf(k) < 30 ? "angry" : false;
  }
  let moodShown = {};
  function happyTick(dt, r) {
    const over = overCap(), short = isShort(r), step = ECON.happyDrift * dt, lift = wfx().happy;
    for (const k of myLands()) {
      const h = happyOf(k);
      const t = Math.min(100, ECON.target({ plaza: lvOf(k, "plaza"), hops: hopsTo(k), over, short }) + lift);
      S.happy[k] = h < t ? Math.min(t, h + step) : Math.max(t, h - step);
      if (k !== S.homeland && S.happy[k] < ECON.revoltBelow && (S.revoltCd[k] || 0) <= S.t && !(event && event.key === k)) {
        if (queueEvent({ kind: "revolt", type: "country", key: k })) S.revoltCd[k] = S.t + REVOLT_GAP;
      }
      const m = moodOf(k);
      if (moodShown[k] !== m) { moodShown[k] = m; map.setCountry(k, { "data-mood": m }); }
    }
  }

  // ---------- painting ----------
  function paint() {
    renderPlayers();
    if (mode === "campaign") {
      moodShown = {};
      for (const k of map.countryKeys) {
        let st;
        if (!camp.countries.has(k)) st = "out";
        else if (S.war && nukedAt(k)) st = "nuked";
        else if (mine(k)) st = "mine";
        else if (S.owner[k]) st = S.owner[k];
        else st = reach(k) ? "reach" : "neutral";
        if (S.owner[k] && S.owner[k] !== "p" && reach(k)) st += " reach";
        map.setCountry(k, {
          "data-state": st,
          "data-sel": sel && sel.type === "country" && sel.key === k,
          "data-src": !!(S.war && order && sel && sel.key === order.key && (order.from === k || order.extra.includes(k) || order.stops.includes(k))) || !!(S.war && moving && (moving.stops || []).includes(k)),
          "data-flash": event && event.key === k ? event.kind : wonderNow() === k ? "wonder" : false,
          "data-fort": mine(k) && facOf(k).fort ? "1" : false,
          "data-mood": (moodShown[k] = moodOf(k)),
        });
      }
      for (const w of window.WATER_ROWS) {
        let st = !camp.waters.has(w.key) ? "out" : S.charted[w.key] ? "charted" : canChart(w.key) ? "chartable" : "unknown";
        map.setWater(w.key, {
          "data-state": st,
          "data-sel": sel && sel.type === "water" && sel.key === w.key,
          "data-flash": event && event.key === w.key ? event.kind : false,
        });
      }
      spyMark(); // the place a spy has to name
      WD.draw(map, wondersBuilt(), wonderNow());
      seasonsPaint();
      DIS.draw(map, disMarks());
    }
  }
  // World War: frost over hard winters, rain over wet seasons (src/data/seasons.js), a marker on each construction
  function seasonsPaint() {
    const on = mode === "campaign" && S && S.war && !S.over, m = on ? month() : 0;
    const keys = on ? [...camp.countries].filter((k) => !nukedAt(k)) : [];
    map.setShade("frost", SEASONS.frostKeys(keys, m));
    map.setShade("wet", SEASONS.wetKeys(keys, m));
    occPaint();
    buildMarks();
  }
  function buildMarks() {
    const on = mode === "campaign" && S && S.war && S.builds;
    map.setMarks(on ? Object.entries(S.builds).filter(([k]) => mine(k)).map(([k, b]) => ({ key: k, frac: 1 - b.left / b.total })) : []);
  }

  let lastHud = 0;
  function hud(force) {
    const now = performance.now();
    if (!force && now - lastHud < 200) return;
    lastHud = now;
    if (mode !== "campaign") return;
    const r = rates();
    $("#s-gold").textContent = fmt(S.gold);
    $("#s-gold-r").textContent = "+" + r.gold.toFixed(1) + "/s";
    $("#s-troops").textContent = fmt(S.war ? totalGar() : S.troops);
    $("#s-troops-r").textContent = "+" + r.troops.toFixed(1) + "/s";
    $("#s-hints").textContent = S.hints;
    const lands = myLands().length, sr = r.supplies.toFixed(Math.abs(r.supplies) < 0.1 && r.supplies ? 2 : 1);
    $("#s-supplies").textContent = fmt(S.supplies);
    $("#s-supplies").classList.toggle("low", S.started && S.supplies < ECON.claimSupplies(lands, false));
    $("#s-supplies-r").textContent = (sr.startsWith("-") ? sr : "+" + sr) + "/s";
    $("#s-morale").textContent = Math.round(S.morale);
    $("#s-morale").classList.toggle("low", S.morale < 35);
    $("#s-morale-w").textContent = moraleWord(S.morale);
    $("#s-admin").textContent = adminCap();
    $("#stat-lands").classList.toggle("over", lands > adminCap());
    $("#s-lands").textContent = lands;
    $("#s-waters").textContent = chartedCount();
    $("#stat-date").hidden = !S.war; // the date and seasons: World War only
    if (S.war) {
      const d = SEASONS.hudText(calSecs());
      $("#s-date").textContent = d.date; $("#s-season").textContent = d.note; $("#stat-date").title = SEASONS.hudTip;
      buildMarks();
    }
    if (event) {
      const left = Math.max(0, event.until - S.t);
      $("#alert-bar").style.width = (100 * left) / event.total + "%";
      const sec = Math.ceil(left); // a tick each of the last three seconds
      if (sec >= 1 && sec <= 3 && lastTick !== event.until + ":" + sec) { lastTick = event.until + ":" + sec; snd("tick"); }
    }
    if (sel) updatePanel(true);
  }

  // ---------- selection & panel ----------
  function select(type, key) {
    bonus = false; fest = null;
    if (moving && moving.from !== key) moving = null;
    sel = { type, key };
    paint();
    updatePanel();
    focusInput();
  }
  const WM = () => window.WorldMode;
  function deselect() {
    if (mode === "world") return WM().onEmpty();
    if (mode !== "campaign") return;
    sel = null; bonus = false; fest = null; moving = null;
    paint(); updatePanel();
  }
  // Find it on the map (src/study.js) takes every map click while it runs
  const studyClick = (type, k) => window.Study && window.Study.click(type, k);
  function onCountryClick(k, e) {
    if (mode === "find") return studyClick("country", k);
    if (mode === "world") return WM().onCountry(k, e);
    if (mode === "practice") return;
    if (mode !== "campaign" || S.over) return;
    if (!camp.countries.has(k)) return onWildClick(true);
    if (S.war && order && order.planning && sel && sel.key === order.key) { // planning a route
      if (k === order.key) { order.planning = false; feedback("Route set. Type the country's name to send them.", "info"); paint(); updatePanel(); return focusInput(); }
      if (mine(k)) return addStop(k);
      return feedback("Route stops have to be your own countries. Click Done to finish.", "info");
    }
    if (S.war && moving && moving.planning && moving.to) { // planning the route of a troop move
      if (k === moving.to) { moving.planning = false; feedback("Route set. Press Send.", "info"); paint(); return updatePanel(); }
      if (mine(k)) return addMoveStop(k);
      return feedback("Route stops have to be your own countries. Click Done to finish.", "info");
    }
    if (S.war && moving && mine(k) && k !== moving.from) return pickMoveTo(k); // choosing where to move troops
    if (S.war && e && e.shiftKey && mine(k)) return toggleSource(k); // shift-click: attack from this country too
    select("country", k);
  }
  function onWaterClick(k) {
    if (mode === "find") return studyClick("water", k);
    if (mode === "world") return WM().onWater(k);
    if (mode !== "campaign" || S.over || !camp.waters.has(k)) return;
    select("water", k);
  }
  function onWildClick(listedElsewhere) {
    if (mode === "find") return studyClick("wild");
    if (mode === "world") return WM().onWild();
    if (mode !== "campaign") return;
    sel = null; paint(); updatePanel();
    feedback(listedElsewhere ? "That country isn't part of this campaign." : "Wild land. It isn't on the study list, so nobody can claim it.", "info");
  }

  let panelSig = "";
  // The panel's numbers change every second. Redrawing it between a mouse press and release would swallow the
  // click, so routine redraws wait while a button is held down on it.
  let panelHeld = false;
  ui.panel.addEventListener("pointerdown", () => { panelHeld = true; }, true);
  for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => setTimeout(() => { panelHeld = false; }, 0), true);
  function updatePanel(soft) {
    if (mode !== "campaign") { ui.panel.hidden = true; return; }
    syncPlan();
    const promptText = currentPrompt();
    ui.prompt.innerHTML = promptText;
    if (!sel) { ui.panel.hidden = true; panelSig = ""; return; }
    if (soft && panelHeld) return;
    const html = panelHTML();
    if (soft && html === panelSig) return;
    panelSig = html;
    const f = document.activeElement, keep = f && f.id && ui.panel.contains(f) ? [f.id, f.value, f.selectionStart] : null;
    ui.panel.innerHTML = html;
    const g = keep && document.getElementById(keep[0]);
    if (g) { g.value = keep[1]; g.focus(); try { g.setSelectionRange(keep[2], keep[2]); } catch { /* not a text box */ } }
    ui.panel.hidden = false;
  }

  function currentPrompt() {
    if (nukeRun) return `<b>Launch codes:</b> type this country's name ${TECH.nuke.names} times. ${nukeRun.n} of ${TECH.nuke.names}, ${Math.max(0, Math.ceil(nukeRun.until - S.t))} s left. Esc to call it off.`;
    if (strike) return `<b>Air strike:</b> name this country to send the bombers (${TECH.strike.gold} gold, ${TECH.strike.supplies} supplies). Esc to cancel.`;
    if (raid) return `<b>Raid:</b> name this country to send the raiders (${PL.raid.gold} gold). Esc to cancel.`;
    if (spyRun && !event) return spyPrompt();
    if (!event && S.wonderRun) return wonderPrompt();
    if (event) return `<b>${event.kind === "creature" ? "Sea creature" : event.kind === "disaster" ? DIS.get(event.dis).name : event.kind === "invasion" ? "Invasion" : event.kind === "storm" ? "Storm" : event.kind === "revolt" ? "Revolt" : "Unrest"}:</b> name the flashing ${event.type === "water" ? "body of water" : "country"}${event.kind === "disaster" ? " to send help" : ""}.`;
    if (fest) return `<b>Festival:</b> name this country to hold it (${festCost()} gold). Esc to cancel.`;
    if (bonus) return `<b>Bonus:</b> name one of the five Great Lakes (${S.lakes.length} of 5 found). Esc to stop.`;
    if (!S.started) return sel ? "Type this country's name to make it your homeland." : "Choose your homeland: click any lit country.";
    if (S.war) { const w = warPrompt(); if (w) return w; }
    if (!sel) return "Click a lit country next to your land, or a sea marker.";
    const k = sel.key;
    if (sel.type === "water") {
      if (S.charted[k]) return `${PLACES[k].name} is charted.`;
      if (canChart(k)) return `Name this body of water to chart it (${chartCost()} gold).`;
      return "You need a Port in a country on this water's coast before you can chart it.";
    }
    if (mine(k)) return "Your land. Build facilities here.";
    const how = reach(k);
    if (!how) return "Out of reach. Claim a country next to it, or chart a sea that touches it.";
    const left = (S.cooldown[k] || 0) - S.t;
    if (left > 0) return `Your scouts are regrouping. Try again in ${Math.ceil(left)}s.`;
    return `Name this country to claim it (${claimCost(k, how)} troops, ${supplyCost(k)} supplies${how === "sea" ? ", by sea" : ""}).`;
  }

  function panelHTML() {
    const k = sel.key;
    if (sel.type === "country" && S.war && nukedAt(k)) return `<h3>Wasteland</h3><p class="sub">A nuclear strike wiped this country off the map. Nobody can live here or cross it now, and it no longer counts toward winning.</p>`;
    if (sel.type === "water") {
      const w = WATERS[k];
      if (S.charted[k]) {
        const owned = w.coasts.filter((c) => camp.countries.has(c) && mine(c)).length;
        const total = w.coasts.filter((c) => camp.countries.has(c)).length;
        let h = `<h3>${w.name}</h3><p class="sub">Charted. You hold ${owned} of the ${total} countries on its shores.</p>`;
        if (w.bonus && S.lakes.length < 5) h += `<button class="wide" data-act="lakes">Name the five lakes <small>${S.lakes.length} of 5 found, +12 gold each</small></button>`;
        if (w.bonus && S.lakes.length) h += `<p class="sub">Found: ${S.lakes.join(", ")}</p>`;
        return h;
      }
      return `<h3>Uncharted water</h3><p class="sub">${canChart(k) ? `Name it to chart a route. Costs ${chartCost()} gold.` : "You need a Port on one of its shores."}</p>`;
    }
    if (mine(k)) {
      // its name is the answer while it's in trouble, so it isn't shown then
      // (on the study map your own countries go unnamed too, so you keep practising them)
      const hidden = (event && event.key === k) || fest === k || (S.war && (threatened(k) || disHidden(k)));
      const unnamed = hidden || ownUnnamed() || !!S.wonderRun;
      const f = facOf(k);
      const coasts = campCoasts(k).length;
      let h = `<h3>${unnamed ? "Your land" : COUNTRIES[k].name}${S.homeland === k ? ' <span class="tag">Homeland</span>' : ""}</h3>`;
      h += `<p class="sub">${hidden ? "" : yieldLine(k, ECON.incomeMult(happyOf(k)) * damageMult(k) * occMult(k) * cutMult(k), !unnamed)}</p>`;
      if (S.war) h += SEASONS.line(k, month()) + TERRAIN.line(k, month()) + disHTML(k) + warMineHTML(k);
      const bk = S.war && S.builds[k]; // a construction under way here
      h += moodHTML(k) + wonderCardHTML(k) + (S.war && !bk ? `<p class="sub">${SEASONS.buildNote}</p>` : "") + `<div class="facs">`;
      for (const type in FAC) {
        const def = FAC[type];
        if (def.coastal && !coasts) continue;
        if (def.war && !S.war) continue;
        if (bk && bk.type === type) { h += buildCard(k, def.name, bk, buildRate(k)); continue; }
        h += facCard(type, def.name, lvOf(k, type), facDesc, facCost(type, k), bk ? -1 : S.gold); // one construction at a time
      }
      return h + "</div>";
    }
    const owner = S.owner[k];
    const how = reach(k);
    let h = `<h3>${owner ? `Held by ${rivalName(owner)}` : S.started ? "Unclaimed land" : "Homeland?"}</h3>`;
    h += `<p class="sub">${yieldLine(k)}</p>`;
    if (!S.started) return h + `<p class="sub">Found your empire here. You get a Barracks free, plus a Port if it's on the coast.${S.war ? ` It starts with ${WAR.startGarrison} troops.` : ""}</p>`;
    if (S.war) return h + SEASONS.line(k, month(), true) + TERRAIN.line(k, month()) + warTargetHTML(k) + (S.scouted[k] ? `<p class="sub">Scouted. You've seen its name.</p>` : "") + spyHTML(k) + wonderLineHTML(k);
    if (!how) return h + `<p class="sub">Out of reach.</p>` + spyHTML(k) + wonderLineHTML(k);
    h += `<p class="sub">Reachable by ${how}. Costs ${claimCost(k, how)} troops and ${supplyCost(k)} supplies.${owner ? ` Rival lands cost double${spyOn(owner) ? ", less 20% for your spy ring" : ""}.` : ""}</p>`;
    if (S.scouted[k]) h += `<p class="sub">Scouted. You've seen its name.</p>`;
    return h + spyHTML(k) + wonderLineHTML(k);
  }

  // one building card: build it, upgrade it (showing this level and the next), or a plain card at its top level.
  // Shared with world.js through NC.facCard.
  // note: shown instead of a price, with the card disabled (e.g. a shared-world server too old for upgrades)
  function facCard(type, name, l, desc, cost, gold, note) {
    const max = ECON.maxLevel[type] || 1, tag = max > 1 && l ? ` <em>Lv ${l}/${max}</em>` : "";
    if (note && l && l < max) return `<div class="fac built stale"><b>${name}${tag}</b><small>${desc(type, l)}</small><span>${note}</span></div>`;
    if (l >= max) return `<div class="fac built"><b>${name}${tag}</b><small>${desc(type, l)}</small><span>${max > 1 ? "Top level" : "Built"}</span></div>`;
    if (!l) return `<button class="fac" data-build="${type}" ${gold < cost ? "disabled" : ""}><b>${name}</b><small>${desc(type, 1)}</small><span>${cost} gold</span></button>`;
    return `<button class="fac up" data-build="${type}" ${gold < cost ? "disabled" : ""}><b>${name}${tag}</b><small>${desc(type, l)}</small>` +
      `<small class="next">Level ${l + 1}: ${desc(type, l + 1)}</small><span>Upgrade<br>${cost} gold</span></button>`;
  }

  function moodHTML(k) {
    const h = Math.round(happyOf(k)), t = Math.round(happyTarget(k));
    const why = [];
    if (S.homeland === k) why.push("your capital");
    else if (!S.homeland) why.push("you have no capital");
    else {
      const n = hopsTo(k);
      why.push(hopCache.dist[k] === undefined ? "overseas, no land route to your capital" : `${n} ${n === 1 ? "hop" : "hops"} from your capital`);
    }
    if (lvOf(k, "plaza")) why.push(lvOf(k, "plaza") > 1 ? `a level ${lvOf(k, "plaza")} Plaza` : "a Plaza");
    const over = overCap();
    if (over) why.push(`${over} over your limit`);
    if (isShort()) why.push("no supplies");
    let out = `<div class="mood">Happiness ${h} · ${ECON.moodWord(h)}<div class="bar"><i class="${h >= 60 ? "" : h >= 30 ? "mid" : "bad"}" style="width:${h}%"></i><b style="left:${t}%"></b></div></div>`;
    out += `<p class="sub">Heading for ${t}: ${why.join(", ")}.</p>`;
    const cd = Math.ceil((S.festCd[k] || 0) - S.t), cost = festCost();
    if (fest === k) out += `<button class="fest" disabled>Type this country's name to hold the festival</button>`;
    else if (cd > 0) out += `<button class="fest" disabled>Festival again in ${cd}s</button>`;
    else out += `<button class="fest" data-act="festival" ${S.gold < cost ? "disabled" : ""}>Hold a festival <small>${cost} gold, +${ECON.festivalBoost} happiness</small></button>`;
    return out;
  }

  function startFestival(k) {
    if (!mine(k) || event) return;
    const cost = festCost();
    if ((S.festCd[k] || 0) > S.t) return feedback("Too soon for another festival here.", "info");
    if ((S.cooldown[k] || 0) > S.t) return feedback(`Wait ${Math.ceil(S.cooldown[k] - S.t)}s, then try again.`, "info");
    if (S.gold < cost) return feedback(`Not enough gold. A festival costs ${cost}.`, "bad");
    fest = k;
    updatePanel();
    feedback("Name this country to hold the festival.", "info");
    ui.input.focus();
  }
  function festAnswer(text) {
    const k = fest, cost = festCost();
    fest = null;
    if (!mine(k)) { updatePanel(); return; }
    if (S.gold < cost) { updatePanel(); return feedback(`Not enough gold. A festival costs ${cost}.`, "bad"); }
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) {
      const lost = Math.ceil(cost / 2);
      S.gold = Math.max(0, S.gold - lost);
      hud(true); updatePanel();
      return miss(k, res, `The festival fell flat (-${lost} gold). `);
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    S.gold -= cost;
    S.happy[k] = Math.min(100, happyOf(k) + ECON.festivalBoost);
    S.festCd[k] = S.t + ECON.festivalCooldownMs / 1000;
    feedback(`A festival in ${COUNTRIES[k].name}. Happiness is now ${Math.round(S.happy[k])}.${res.typo ? " (Spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2200);
    paint(); hud(true); updatePanel();
    save();
  }

  ui.panel.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || mode !== "campaign") return;
    if (b.dataset.wonder) return startWonder(sel.key, b.dataset.wonder);
    if (b.dataset.cancelbuild) return cancelBuild(b.dataset.cancelbuild);
    if (S.wonderRun && (b.dataset.build || ["festival", "lakes", "strike", "nuke", "raid"].includes(b.dataset.act))) return feedback(`Finish the ${WD.get(S.wonderRun.key).name} first, or press Esc twice to give up.`, "info");
    if (b.dataset.build) build(sel.key, b.dataset.build);
    if (b.dataset.act === "festival" && sel) startFestival(sel.key);
    if (b.dataset.act === "lakes") { bonus = true; fest = null; updatePanel(); feedback("Name a Great Lake.", "info"); ui.input.focus(); }
    shiftHeld = e.shiftKey;
    if (S.war && sel && b.dataset.act === "repair") return disRepair(sel.key);
    if (S.war && sel) warPanelClick(b.dataset);
  });

  function build(k, type) {
    if (!mine(k)) return;
    const l = lvOf(k, type), max = ECON.maxLevel[type] || 1;
    if (l >= max) return feedback(`That ${FAC[type].name} is already at its top level.`, "info");
    if (S.war && S.builds[k]) return feedback("Something is already being built here. One construction at a time in each country.", "info");
    const cost = facCost(type, k);
    if (S.gold < cost) return feedback(`Not enough gold. ${l ? `Level ${l + 1}` : FAC[type].name} costs ${cost}.`, "bad");
    if (S.war) return startBuild(k, type, l, cost); // World War: building takes time
    S.gold -= cost;
    S.fac[k] = { ...facOf(k), [type]: l + 1 };
    const where = ownUnnamed() || disHidden(k) ? "" : ` in ${COUNTRIES[k].name}`;
    log(l ? `Upgraded the ${FAC[type].name}${where} to level ${l + 1}.` : `Built a ${FAC[type].name}${where}.`);
    paint(); hud(true); updatePanel();
    save();
  }

  // the Empire list: build or upgrade one kind of building in every country of yours that can take it, lowest level
  // first, as far as the gold goes. dry: only work out what it would do.
  function bulkLands(type) {
    const def = FAC[type];
    return myLands().map((k) => ({ k, l: lvOf(k, type), has: !!(lvOf(k, type) || (S.builds && S.builds[k] && S.builds[k].type === type)),
      ok: !(S.war && S.builds[k]) && (!def.coastal || campCoasts(k).length > 0) }));
  }
  function bulkTypes() { return Object.keys(FAC).filter((t) => !(FAC[t].war && !S.war)).map((t) => ({ t, name: FAC[t].name })); }
  function buildAll(type, dry) {
    if (!FAC[type] || (FAC[type].war && !S.war)) return { ok: false, msg: "That building isn't used in this campaign." };
    const plan = ECON.bulkPlan(FAC[type].cost, ECON.maxLevel[type] || 1, bulkLands(type), S.gold);
    if (dry) return { ok: true, plan };
    const no = (msg) => { feedback(msg, "bad"); return { ok: false, msg }; };
    if (S.wonderRun) return no(`Finish the ${WD.get(S.wonderRun.key).name} first, or press Esc twice to give up.`);
    if (!plan.picks.length) return no(plan.can ? `Not enough gold for even one ${FAC[type].name}.` : `No country of yours can take a ${FAC[type].name} right now.`);
    for (const x of plan.picks) {
      if (S.war) { const secs = SEASONS.buildSecs(type, x.to); S.builds[x.k] = { type, to: x.to, left: secs, total: secs, cost: x.cost }; }
      else S.fac[x.k] = { ...facOf(x.k), [type]: x.to };
    }
    S.gold -= plan.cost;
    const n = plan.picks.length, word = `${n} ${FAC[type].name}${n === 1 ? "" : FAC[type].name.endsWith("s") ? "" : "s"}`;
    const msg = `${S.war ? "Started building" : "Built or upgraded"} ${word} for ${plan.cost} gold.` + (plan.short ? ` ${plan.short} more need more gold.` : "");
    log(msg); feedback(msg, "ok"); snd("claim");
    paint(); hud(true); updatePanel(); save();
    return { ok: true, msg, plan };
  }

  // ---- World War: construction takes time (times in src/data/seasons.js) ----
  // S.builds: country -> { type, to (the level it reaches), left (seconds of work at full speed), total, cost }.
  // Paid up front, one per country; the building changes only when it's finished. Cancelling gives half back.
  function startBuild(k, type, l, cost) {
    const secs = SEASONS.buildSecs(type, l + 1), rate = buildRate(k);
    S.gold -= cost;
    S.builds[k] = { type, to: l + 1, left: secs, total: secs, cost };
    const what = l ? `${FAC[type].name} level ${l + 1}` : FAC[type].name;
    log(`Started building: ${what} in ${ownWord(k)}.`);
    feedback(`${what} under construction: ready in ${secsWord(secs / rate)}${rate < 1 ? " (slowed by the season)" : ""}. It works once it's finished.`, "ok");
    paint(); hud(true); updatePanel();
    save();
  }
  function buildTick(dt) {
    for (const k in S.builds) {
      const b = S.builds[k];
      if (!mine(k)) { delete S.builds[k]; continue; } // lost with the country
      b.left -= dt * buildRate(k);
      if (b.left > 0) continue;
      delete S.builds[k];
      S.fac[k] = { ...facOf(k), [b.type]: Math.max(lvOf(k, b.type), b.to) };
      const what = b.to > 1 ? `${FAC[b.type].name} level ${b.to}` : FAC[b.type].name;
      log(`Finished: ${what} in ${ownWord(k)}.`);
      feedback(`${what} finished${sel && sel.key === k ? "" : ` in ${ownWord(k)}`}.`, "ok");
      snd("claim");
      map.ping(map.centroid(k), "Built", "claim", 1800);
      paint(); hud(true); updatePanel(); save();
    }
  }
  function cancelBuild(k) {
    const b = S.builds && S.builds[k];
    if (!b || !mine(k)) return;
    const back = SEASONS.refund(b.cost);
    delete S.builds[k];
    S.gold += back;
    feedback(`Construction called off. ${back} gold back.`, "info");
    paint(); hud(true); updatePanel(); save();
  }
  // the card for a building under construction: a progress bar, the time left and a Cancel button.
  // b: { type, to, left, total, cost }; rate: the construction speed there now (shared with world.js through NC)
  function buildCard(k, name, b, rate) {
    const left = Math.max(0, b.left) / Math.max(0.01, rate), done = Math.min(100, Math.max(0, 100 - (100 * Math.max(0, b.left)) / b.total));
    return `<div class="fac-build"><b>${name}${b.to > 1 ? ` <em>Lv ${b.to - 1} → ${b.to}</em>` : ""}</b>` +
      `<div class="tech-busy"><span>${b.to > 1 ? "Upgrading" : "Building"}: ${secsWord(Math.ceil(left))} left${rate < 1 ? `, ${Math.round(rate * 100)}% speed` : ""}</span><i style="width:${done.toFixed(1)}%"></i></div>` +
      `<small>It works once it's finished. One construction at a time in each country.</small>` +
      `<button class="ghost" data-cancelbuild="${k}">Cancel<small>${SEASONS.refund(b.cost)} gold back</small></button></div>`;
  }

  // ---------- answering ----------
  $("#answer-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = ui.input.value;
    if (!text.trim()) return;
    ui.input.value = "";
    if (mode === "practice") return practiceAnswer(text);
    if (mode === "world") return WM().submit(text);
    if (mode !== "campaign" || S.over || S.paused) return;
    if (event) return eventAnswer(text);
    if (spyRun) return spyAnswer(text);
    if (S.wonderRun) return wonderAnswer(text);
    if (fest) return festAnswer(text);
    if (nukeRun) return nukeAnswer(text);
    if (strike) return strikeAnswer(text);
    if (raid) return raidAnswer(text);
    if (S.war && S.planRun && (!sel || sel.key === S.planRun.key)) return planNext(text);
    if (bonus) return lakeAnswer(text);
    if (S.war && S.started) { const c = clashFor(text); if (c) return clashRally(c, text); }
    if (!sel) return feedback("Click a country or a sea marker first.", "info");
    if (sel.type === "water") return chartAnswer(sel.key, text);
    if (S.war && S.started && disHidden(sel.key) && !(battleAt(sel.key) && canRally(battleAt(sel.key)))) return disNameAnswer(sel.key, text);
    if (S.war && S.started) return warAnswer(sel.key, text);
    return claimAnswer(sel.key, text);
  });

  function wrongTyped(res) {
    // If they typed another real place, show them where that one actually is.
    if (res.exactKey && PLACES[res.exactKey]) {
      const k = res.exactKey;
      if (WATERS[k] || map.countryKeys.includes(k)) map.ping(placeXY(k), `${PLACES[k].name} is here`, "other", 3000);
      return `Not ${PLACES[k].name}. `;
    }
    return "";
  }

  function miss(k, res, penaltyText) {
    snd("wrong");
    S.misses[k] = (S.misses[k] || 0) + 1;
    S.stats.wrong++;
    if (S.misses[k] === 1) Mastery.record(k, false);
    if (S.started) addMorale("wrong");
    let msg = wrongTyped(res) + (penaltyText || "");
    const D = DIFF[S.diff];
    if (S.misses[k] >= D.revealAfter) {
      S.misses[k] = 0;
      S.cooldown[k] = S.t + 6;
      S.scouted[k] = true;
      map.ping(placeXY(k), PLACES[k].name, "reveal", 4200);
      msg += `Scouted: this is ${theName(k)}. Try again in 6 seconds.`;
    } else if (D.letterAfter && S.misses[k] >= D.letterAfter) {
      msg += `Hint: ${letterHint(PLACES[k].name)}`;
    }
    feedback(msg.trim() || "That's not it.", "bad");
  }

  function claimAnswer(k, text) {
    if (mine(k)) return feedback("You already hold this one.", "info");
    const how = reach(k);
    if (!how) return feedback("That country is out of reach.", "bad");
    if ((S.cooldown[k] || 0) > S.t) return feedback(`Scouts regrouping. ${Math.ceil(S.cooldown[k] - S.t)}s left.`, "info");
    const cost = claimCost(k, how);
    if (S.troops < cost) return feedback(`Not enough troops. You need ${cost}.`, "bad");
    const sup = supplyCost(k);
    if (S.supplies < sup) return feedback(`Not enough supplies. You need ${sup}. Build a Factory, or wait.`, "bad");
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) {
      if (!S.started) return miss(k, res, "");
      const lost = Math.max(1, Math.ceil(cost * DIFF[S.diff].missPenalty));
      S.troops = Math.max(0, S.troops - lost);
      hud(true);
      return miss(k, res, `The attack failed (-${lost} troops). `);
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    const prev = S.owner[k];
    if (S.started) {
      if (!S.misses[k] && !S.scouted[k]) addMorale("right");
      if (prev) addMorale("siegeWon");
    }
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    S.troops -= cost;
    S.supplies = Math.max(0, S.supplies - sup);
    S.happy[k] = prev ? ECON.happyConquered : ECON.happyStart;
    S.owner[k] = "p"; note(k);
    S.stats.claimed++;
    snd("claim");
    map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2200);
    if (!S.started) {
      S.started = true;
      S.homeland = k;
      S.fac[k] = { barracks: 1, ...(campCoasts(k).length ? { port: 1 } : {}) };
      if (S.war) S.gar[k] = WAR.startGarrison;
      spawnRivals();
      S.nextReview = S.training ? 1e9 : S.t + 45; // training has no surprise reviews: the coach runs the events
      const note = S.rivals.map((r) => (AI_BY[r.ai] || {}).joinNote).find(Boolean); // a rare AI says hello
      feedback(`${COUNTRIES[k].name} is your homeland. ${note || "Now take its neighbours."}`, note ? "bad" : "ok");
    } else {
      feedback(`Claimed ${theName(k)}${prev ? ` from ${rivalName(prev)}` : ""}.${res.typo ? " (Check the spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
      if (prev) { angered(prev); checkRivalAlive(prev); }
    }
    sel = null;
    paint(); hud(true); updatePanel();
    save();
    checkWin();
  }

  function chartAnswer(w, text) {
    if (S.charted[w]) return feedback("Already charted.", "info");
    if (!canChart(w)) return feedback("Build a Port on this water's coast first.", "bad");
    if ((S.cooldown[w] || 0) > S.t) return feedback(`Your navigators are regrouping. ${Math.ceil(S.cooldown[w] - S.t)}s left.`, "info");
    const cost = chartCost();
    if (S.gold < cost) return feedback(`Not enough gold. Charting costs ${cost}.`, "bad");
    const res = Answer.check(INDEX, text, w);
    if (!res.ok) {
      S.gold = Math.max(0, S.gold - 5);
      hud(true);
      return miss(w, res, "Your ships turned back (-5 gold). ");
    }
    Mastery.record(w, true, S.hinted[w] || S.scouted[w]);
    S.stats.right++; S.stats.charted++;
    if (!S.misses[w] && !S.scouted[w]) addMorale("right");
    delete S.misses[w]; delete S.scouted[w]; delete S.hinted[w];
    S.gold -= cost;
    S.charted[w] = true;
    cutDirty = true; // a new sea can join your land
    snd("claim");
    const n = WATERS[w].coasts.filter((c) => camp.countries.has(c) && !mine(c)).length;
    feedback(`Charted ${theName(w)}. ${n} new ${n === 1 ? "coast is" : "coasts are"} in reach by sea.${res.typo ? " (Spelling: " + WATERS[w].name + ")" : ""}`, "ok");
    map.ping(map.waterPoint(w), WATERS[w].name, "claim", 2200);
    paint(); hud(true); updatePanel();
    save();
    checkWin();
  }

  function lakeAnswer(text) {
    const t = Answer.norm(text).replace(/^lake /, "");
    const left = WATERS.greatlakes.bonus.filter((n) => !S.lakes.includes(n));
    const hit = left.find((n) => Answer.lev(t, n.toLowerCase()) <= Math.max(1, Answer.tolerance(n.length)));
    if (!hit) {
      const dup = S.lakes.find((n) => Answer.lev(t, n.toLowerCase()) <= Math.max(1, Answer.tolerance(n.length)));
      return feedback(dup ? `You already found Lake ${dup}.` : "That isn't one of the five Great Lakes.", "bad");
    }
    S.lakes.push(hit);
    S.gold += 12;
    if (S.lakes.length === 5) {
      S.gold += 25;
      bonus = false;
      Mastery.record("greatlakes", true);
      feedback("All five lakes: Superior, Michigan, Huron, Erie, Ontario. +25 gold bonus.", "ok");
    } else feedback(`Lake ${hit}. +12 gold. ${5 - S.lakes.length} to go.`, "ok");
    hud(true); updatePanel(); save();
  }

  $("#btn-hint").addEventListener("click", () => {
    if (mode === "world") return WM().hint();
    if (mode !== "campaign" || S.over) return;
    if (spyRun && !event) return feedback("Spies work without hints.", "info");
    if (S.wonderRun && !event) return feedback("No hints while you build a wonder.", "info");
    const k = event ? event.key : fest ? fest : sel && ((sel.type === "country" && !mine(sel.key) && reach(sel.key)) || (sel.type === "water" && canChart(sel.key))
      || (S.war && sel.type === "country" && battleAt(sel.key) && canRally(battleAt(sel.key)))) ? sel.key : null;
    if (!k) return feedback("Select a country or sea you're trying to name first.", "info");
    if (S.hints <= 0) return feedback("No hint tokens. A Map Office makes more.", "bad");
    S.hints--;
    S.hinted[k] = true;
    if (event) event.hinted = true;
    feedback("Hint: " + letterHint(PLACES[k].name), "info");
    hud(true);
    focusInput();
  });

  // ---------- events: unrest, storms, invasions ----------
  function queueEvent(ev) {
    if (S.queue.some((q) => q.key === ev.key) || (event && event.key === ev.key)) return false;
    S.queue.push(ev);
    return true;
  }
  function startEvent(ev) {
    const D = DIFF[S.diff];
    // high morale gives your defenders more time against an invasion
    const total = ev.kind === "creature" ? DIS.creature.secs : ev.kind === "disaster" ? DIS.respondSecs : ev.kind === "invasion" ? (D.reviewTime + 3) / ECON.siegeMult(S.morale) : ev.kind === "revolt" ? ECON.revoltMs / 1000 : D.reviewTime;
    event = { ...ev, until: S.t + total, total, tries: 0 };
    sel = null; bonus = false; fest = null; moving = null;
    ui.input.value = "";
    const A = $("#alert");
    A.hidden = false;
    A.dataset.kind = ev.kind;
    $("#alert-kind").textContent = ev.kind === "creature" ? "Sea creature" : ev.kind === "disaster" ? DIS.get(ev.dis).name : ev.kind === "invasion" ? `Invasion: ${rivalName(ev.rival)}` : ev.kind === "storm" ? "Storm" : ev.kind === "revolt" ? "Revolt" : "Unrest";
    $("#alert-text").textContent =
      ev.kind === "creature" ? `Something huge rose out of the water and is wrecking the coasts. Name the flashing water within ${DIS.creature.secs} s to drive it back. Click here to see where.`
      : ev.kind === "disaster" ? `${DIS.get(ev.dis).a} hit one of your countries. Name the flashing country within ${DIS.respondSecs} s to send help. Click here to see where.`
      : ev.kind === "invasion" ? "Name the flashing country to rally its defenders. Click here to see where."
        : ev.kind === "storm" ? "A storm is closing one of your sea routes. Name the flashing water to keep it. Click here to see where."
          : ev.kind === "revolt" ? "Name the flashing country before its people break away. Click here to see where."
            : "One of your lands is about to rebel. Name the flashing country to keep it. Click here to see where.";
    // a sound for the kind of trouble, and a marker so it's easy to find (never its name: that's the question)
    snd(ev.kind === "invasion" ? "raid" : ev.kind === "revolt" ? "police" : "beep");
    showTrouble(ev);
    paint(); updatePanel(); hud(true);
    feedback("", "info");
    focusInput();
    if (ev.kind === "disaster") disScene(ev.dis, ev.key);
    if (ev.kind === "creature") cine("creature", {}, false);
  }
  let alarmOff = null, lastTick = null;
  // the map stays where it is: trouble only gets a marker and the alert box; clicking the alert (go) takes you there
  function showTrouble(ev, go) {
    if (ev.type === "country") { if (go) map.focusCountry(ev.key, { pad: 4, minZoom: 1.5, maxZoom: 4 }); map.raise(ev.key); }
    else if (go) map.ensureVisible(ev.key, true);
    if (alarmOff) alarmOff();
    const label = ev.kind === "disaster" ? DIS.get(ev.dis).label : { invasion: "INVASION", revolt: "REVOLT", storm: "STORM", creature: "CREATURE" }[ev.kind] || "UNREST";
    alarmOff = map.alarm(placeXY(ev.key), label, 120e3);
  }
  function clearTrouble() { if (alarmOff) alarmOff(); alarmOff = null; }
  // the alert box takes you back to the trouble if you've moved the map away
  $("#alert").addEventListener("click", () => {
    if (mode !== "campaign") return;
    if (event) { showTrouble(event, true); focusInput(); }
    else if (S && S.war && warShown && warShown.kind === "clash") { sel = null; map.focusPoint(warShown.c.xy, 3.4); updatePanel(); focusInput(); }
    else if (S && S.war && warShown) { warFocus(warShown.key, warShown.kind === "battle"); select("country", warShown.key); }
  });
  function endEvent() {
    clearTrouble();
    event = null;
    $("#alert").hidden = true;
    paint(); updatePanel(); hud(true);
    save();
  }
  function eventAnswer(text) {
    const ev = event;
    const res = Answer.check(INDEX, text, ev.key);
    if (res.ok) {
      Mastery.record(ev.key, true, ev.hinted);
      S.stats.right++;
      if (ev.kind === "invasion") { S.troops += 8; S.stats.defended++; addMorale("defended"); feedback(`Held ${theName(ev.key)}. The invasion broke. +8 troops.`, "ok"); }
      else if (ev.kind === "creature") { creatureGone(); const R = DIS.creature.reward; S.gold += R.gold; S.supplies += R.supplies; feedback(`${theName(ev.key)}: named in time. The creature sank back. +${R.gold} gold, +${R.supplies} supplies.${res.typo ? " (Spelling: " + PLACES[ev.key].name + ")" : ""}`, "ok"); cine("creatureEnd", {}, false); }
      else if (ev.kind === "disaster") { disNamed(ev.key); feedback(`${PLACES[ev.key].name}: named in time. Repair it from its panel, or let the damage fade.${res.typo ? " (Spelling: " + PLACES[ev.key].name + ")" : ""}`, "ok"); }
      else if (ev.kind === "revolt") { S.happy[ev.key] = Math.max(happyOf(ev.key), ECON.revoltCalm); feedback(`${PLACES[ev.key].name}: the revolt is over. Happiness is back to ${Math.round(S.happy[ev.key])}.`, "ok"); }
      else { S.gold += 6; feedback(`${PLACES[ev.key].name}: order restored. +6 gold.`, "ok"); }
      snd("held");
      return endEvent();
    }
    ev.tries++;
    S.stats.wrong++;
    if (ev.tries === 1) Mastery.record(ev.key, false);
    if (ev.tries >= 2) return failEvent(wrongTyped(res));
    snd("wrong");
    feedback(wrongTyped(res) + "Not that one. One more try.", "bad");
  }
  function failEvent(prefix = "") {
    if (event.kind === "disaster") return disTooSlow(prefix);
    if (event.kind === "creature") return creatureSmash(prefix);
    snd("lost");
    const ev = event;
    const k = ev.key;
    const name = PLACES[k].name;
    map.ping(placeXY(k), name, "reveal", 4500);
    if (ev.type === "water") {
      S.charted[k] = false;
      cutDirty = true; // the sea no longer joins your land
      feedback(`${prefix}It was ${theName(k)}. The route is closed until you chart it again.`, "bad");
    } else if (lvOf(k, "fort")) {
      const left = lvOf(k, "fort") - 1;
      S.fac[k] = { ...facOf(k), fort: left }; if (!left) delete S.fac[k].fort;
      feedback(`${prefix}It was ${name}. Its Fort held, ${left ? `but dropped to level ${left}` : "but the Fort is gone now"}.`, "bad");
    } else {
      delete S.fac[k];
      delete S.happy[k];
      if (ev.kind === "invasion") { S.owner[k] = ev.rival; note(k); addMorale("lost"); feedback(`${prefix}It was ${name}. ${rivalName(ev.rival)} took it.`, "bad"); }
      else { delete S.owner[k]; note(k); if (ev.kind === "revolt") addMorale("revoltLost"); feedback(`${prefix}It was ${name}. It broke away and is unclaimed again.`, "bad"); }
      S.stats.lost++;
      capitalScene(k, ev.kind === "invasion" ? ev.rival : null);
      if (S.homeland === k) S.homeland = null;
    }
    endEvent();
    if (wiped()) lose();
  }

  function scheduleReview() {
    const items = [...myLands().filter((k) => camp.countries.has(k) && k !== S.homeland).map((k) => ["country", k]), ...Object.keys(S.charted).filter((w) => S.charted[w]).map((w) => ["water", w])];
    const pool = items.filter(([, k]) => !S.recent.includes(k));
    if (items.length < 3 || !pool.length) return;
    const weights = pool.map(([, k]) => 1 + 4 * (1 - Mastery.acc(k)) + (Mastery.level(k) < 2 ? 1.5 : 0));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0), i = 0;
    while (r > weights[i]) r -= weights[i++];
    const [type, key] = pool[Math.min(i, pool.length - 1)];
    S.recent = [key, ...S.recent].slice(0, Math.min(5, Math.floor(items.length / 2)));
    queueEvent({ kind: type === "water" ? "storm" : "unrest", type, key });
  }

  // ---------- rivals ----------
  function rivalLands(id) { return Object.keys(S.owner).filter((k) => S.owner[k] === id); }
  function rivalNeighbours(id, filter) {
    const lands = rivalLands(id), out = new Set(), sea = aiOf(rivalOf(id)).sea !== false;
    for (const k of lands) {
      for (const n of LAND[k]) if (camp.countries.has(n) && filter(n)) out.add(n);
      if (sea) for (const w of campCoasts(k)) for (const c of WATERS[w].coasts) if (camp.countries.has(c) && filter(c)) out.add(c);
    }
    return [...out];
  }
  // what an AI knows, worked out once at the start of a campaign (null = everything)
  function knowList(ai) {
    const all = [...camp.countries];
    if (ai.know === "all") return null;
    if (ai.know === "coasts") return all.filter((k) => COAST[k].length);
    if (ai.know === "yours") return all.filter((k) => Mastery.level(k) >= 1);
    if (ai.know.share) { // a random share of the campaign, but never fewer than six countries
      const mixed = all.map((k) => [Math.random(), k]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      return mixed.slice(0, Math.max(Math.round(all.length * ai.know.share), Math.min(all.length, 6)));
    }
    return all.filter((k) => (ai.know.regions || []).includes(COUNTRIES[k].region) || (ai.know.plus || []).includes(k));
  }
  // draw n AIs by weight, leaving out ones that would know almost nothing here (window.__ncForceAI picks them for tests)
  function drawAIs(n) {
    const out = [], forced = (window.__ncForceAI || []).map((k) => AI_BY[k]).filter(Boolean);
    const pool = window.AIS.map((ai) => ({ ai, know: knowList(ai) })).filter((x) => !x.know || x.know.length >= 5);
    for (const f of forced) if (out.length < n) out.push({ ai: f, know: knowList(f) });
    while (out.length < n) {
      const left = pool.filter((x) => !out.some((o) => o.ai === x.ai));
      if (!left.length) break;
      let r = Math.random() * left.reduce((t, x) => t + x.ai.weight, 0);
      out.push(left.find((x) => (r -= x.ai.weight) < 0) || left[0]);
    }
    return out;
  }
  function spawnRivals() {
    if (S.training) { // one rival sitting to the north that never moves on its own
      S.owner.sudan = "r0"; S.owner.egypt = "r0";
      S.rivals = [{ id: "r0", ai: "drill", name: window.AI_DRILL.name, know: null, start: "sudan", alive: true, nextMove: 1e9, nextAttack: 1e9 }];
      note("sudan"); note("egypt");
      return;
    }
    const n = CAMPAIGNS[S.campaign].rivals;
    const home = map.centroid(S.homeland);
    const taken = new Set([S.homeland, ...LAND[S.homeland]]);
    S.rivals = [];
    const picks = drawAIs(n);
    for (let i = 0; i < picks.length; i++) {
      const { ai, know } = picks[i];
      const free = (k) => camp.countries.has(k) && !taken.has(k) && !S.owner[k];
      let k = (ai.start || []).find(free);
      if (!k) {
        const cands = [...camp.countries].filter((x) => free(x) && LAND[x].size > 0 && (!know || know.includes(x)))
          .map((x) => {
            const c = map.centroid(x);
            let d = Math.hypot(c[0] - home[0], c[1] - home[1]);
            for (const r of S.rivals) { const rc = map.centroid(r.start); d = Math.min(d, Math.hypot(c[0] - rc[0], c[1] - rc[1]) * 1.2); }
            return [x, d];
          })
          .sort((a, b) => b[1] - a[1]);
        if (!cands.length) continue;
        k = pick(cands.slice(0, Math.max(1, Math.ceil(cands.length * 0.3))))[0];
      }
      const id = RIVALS[S.rivals.length].id;
      S.owner[k] = id;
      taken.add(k); LAND[k].forEach((x) => taken.add(x));
      const first = pick([...LAND[k]].filter((x) => camp.countries.has(x) && !S.owner[x] && (!know || know.includes(x))));
      if (first) S.owner[first] = id;
      if (S.war) { S.gar[k] = WAR.startGarrison; if (first) S.gar[first] = 6; }
      const D = DIFF[S.diff], P = aiOf({ ai: ai.key });
      const wake = S.t + (P.wake || 0);
      S.rivals.push({ id, ai: ai.key, name: ai.name, know, start: k, alive: true, grudge: false, wake,
        nextMove: wake + D.rivalMove * P.speed * rand(0.7, 1.3), nextAttack: wake + 150 * Math.min(1, P.attack || 1) + D.rivalAttack * rand(0.6, 1.2) });
      note(k); if (first) note(first);
      log(`${ai.name} (AI) joined. ${ai.blurb}`);
      if (ai.joinNote) snd("raid");
    }
    renderPlayers();
  }
  // ---- how each AI plays (src/data/ais.js) ----
  const knowSets = new Map();
  function knows(rv, k) {
    if (!rv.know) return true;
    if (!knowSets.has(rv)) knowSets.set(rv, new Set(rv.know));
    return knowSets.get(rv).has(k);
  }
  function accFor(rv, k) {
    const P = aiOf(rv), o = P.accOf ? P.accOf(k) : null;
    return o != null ? o : knows(rv, k) ? P.acc : P.guess || 0;
  }
  const canTry = (rv, k) => accFor(rv, k) > 0 || (aiOf(rv).accOf && knows(rv, k));
  const awake = (rv) => S.t >= (rv.wake || 0);
  const preferOf = (rv, k) => { const P = aiOf(rv); return P.prefer ? P.prefer(k, { island: (x) => !LAND[x].size }) : 1; };
  function pickWeighted(rv, list) {
    let r = Math.random() * list.reduce((t, k) => t + preferOf(rv, k), 0);
    return list.find((k) => (r -= preferOf(rv, k)) < 0) || list[0];
  }
  // the AI types a name: right `acc` of the time. A wrong guess now and then shows up in your log.
  function aiNames(rv, k) {
    if (Math.random() < accFor(rv, k)) return true;
    if (Math.random() < 0.3) {
      const near = Object.values(COUNTRIES).filter((c) => c.region === COUNTRIES[k].region && c.key !== k);
      if (near.length) log(`${rv.name} typed "${pick(near).name}" for a country and got it wrong.`);
    }
    return false;
  }
  function attackGap(rv) { // seconds between attacks on you, Infinity when it leaves you alone
    const P = aiOf(rv), m = rv.grudge ? P.grudgeAttack || P.attack : P.attack;
    return m > 0 ? DIFF[S.diff].rivalAttack * m : Infinity;
  }
  function angered(id) {
    const rv = rivalOf(id);
    if (!rv || !aiOf(rv).grudge || rv.grudge) return;
    rv.grudge = true;
    rv.nextAttack = S.t + 20;
    log(`${rv.name} will remember that.`, "bad");
  }
  // the players list on the left, like the shared world's, with the AIs marked
  function renderPlayers() {
    const box = $("#players");
    if (mode !== "campaign" || !S || !S.started) { if (mode === "campaign") box.hidden = true; return; }
    const rows = [{ name: "You", color: "var(--me)", lands: myLands().length, me: true },
      ...S.rivals.map((r) => ({ name: r.name, color: `var(--${r.id})`, lands: rivalLands(r.id).length, ai: true, out: !r.alive, tip: (AI_BY[r.ai] || {}).blurb || "",
        asleep: !awake(r) }))];
    rows.sort((a, b) => b.lands - a.lands);
    box.innerHTML = `<div class="pl-h">Players: you and ${S.rivals.length} AI</div>` + rows.map((r) =>
      `<div class="pl${r.me ? " me" : ""}${r.out ? " off" : ""}"${r.tip ? ` title="${r.tip.replace(/"/g, "&quot;")}"` : ""}><i style="background:${r.color}"></i>` +
      `<span class="pn">${r.name}${r.ai ? '<small class="pai">AI</small>' : ""}${r.asleep ? '<small class="pa">asleep</small>' : ""}${r.out ? '<small class="pa">out</small>' : ""}</span><span class="pc">${r.lands}</span></div>`).join("");
    box.hidden = false;
  }
  function rivalMove(r) {
    if (!awake(r)) return;
    const cands = rivalNeighbours(r.id, (k) => !S.owner[k] && canTry(r, k));
    if (!cands.length) return;
    const k = pickWeighted(r, cands);
    if (!aiNames(r, k)) return;
    S.owner[k] = r.id; note(k);
    if (sel && sel.key === k) sel = null;
    map.ping(map.centroid(k), "", "rival-" + r.id, 1600);
    paint(); updatePanel();
  }
  function rivalAttack(r) {
    if (!awake(r) || attackGap(r) === Infinity || myLands().length < (aiOf(r).minLands ?? 4)) return;
    const targets = rivalNeighbours(r.id, (k) => mine(k) && k !== S.homeland && canTry(r, k));
    if (!targets.length) return;
    const k = r.plan && targets.includes(r.plan) ? r.plan : pickWeighted(r, targets); // a plan your spies saw
    r.plan = null;
    if (!aiNames(r, k)) return;
    queueEvent({ kind: "invasion", type: "country", key: k, rival: r.id });
  }
  function checkRivalAlive(id) {
    const r = S.rivals.find((x) => x.id === id);
    if (r && r.alive && !rivalLands(id).length) { r.alive = false; log(`${rivalName(id)} has fallen.`, "ok"); }
  }

  // ---------- world war ----------
  // S.war campaigns (rules in src/data/war.js). Troops live in countries (S.gar). To attack, you name a country and an
  // army sets off from one of yours (S.armies); when it arrives a battle runs for a while (S.battles). Naming a country
  // while a battle is on there rallies your side, once per battle. Moving troops between your own countries needs no name.
  const RIVAL_MORALE = 60;
  const CAPITAL_LEVY = 0.5; // the 0.5 troops a second classic gives every empire, raised in the capital
  const garCap = () => Infinity; // no ceiling: countries keep training
  const VIA = { land: "by land", sea: "by sea", air: "by air" };
  const secsWord = (s) => (s < 90 ? Math.max(0, Math.round(s)) + " s" : mmss(s));
  const roughly = (n) => Math.max(5, Math.round(n / 5) * 5); // what your scouts can tell about a rival's army
  const XY = (k) => (window.COUNTRY_XY || {})[k] || map.centroid(k);
  const gap = (a, b) => { const p = XY(a), q = XY(b); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  // ---- seasons (World War; rules in src/data/seasons.js, the date in src/data/calendar.js) ----
  const calSecs = () => (S ? S.t + (S.calOff || 0) : 0); // the calendar's clock: game time, plus any jump from the test hook
  const month = () => CAL.at(calSecs()).m;
  // construction speed in country k (1 = normal): half in a hard winter
  const buildRate = (k) => SEASONS.buildSeason(k, month()) * damageMult(k) * occMult(k) * (cutOff(k) ? 0 : 1); // winter, disaster damage and occupation slow construction; cut-off land builds nothing
  const seasonSlow = () => (S && S.war ? TERRAIN.slow(SEASONS.slow(month())) : null); // and terrain (src/data/terrain.js)
  const holdsNext = (o, k) => TERRAIN.beachhead(LAND[k], (n) => S.owner[n] === o); // o holds a land neighbour of k: no hard landing
  // own: armies march overland through any of your countries to reach one that borders the target
  const myCtx = { land: (k) => LAND[k], coasts: (k) => campCoasts(k), seaOpen: (w) => !!S.charted[w], port: (k) => lvOf(k, "port"), airfield: (k) => lvOf(k, "airfield"), depot: (k) => lvOf(k, "depot"), own: (k) => S.owner[k] === "p",
    ok: (k) => camp.countries.has(k) && !nukedAt(k), get speed() { return TECH.speedMult(techLv()); }, get slow() { return seasonSlow(); } };
  // rivals sail any sea of the campaign from any coast they hold, and never fly
  const rivalCtx = { land: (k) => LAND[k], coasts: (k) => campCoasts(k), seaOpen: (w) => camp.waters.has(w), port: (k) => (campCoasts(k).length ? 1 : 0), airfield: () => 0,
    get slow() { return seasonSlow(); } };
  const battleAt = (k) => S.battles.find((b) => b.country === k) || null;
  const canRally = (b) => (b.att === "p" && !b.aRally) || (b.def === "p" && !b.dRally);
  const threatened = (k) => mine(k) && (!!battleAt(k) || S.armies.some((a) => a.to === k && a.owner !== "p"));
  const myName = (k) => (threatened(k) ? "Land under attack" : disHidden(k) ? "Struck land" : COUNTRIES[k].name); // never give away an answer
  const placeWord = (k) => (mine(k) ? myName(k) : S.owner[k] ? `${rivalName(S.owner[k])}'s land` : "unclaimed land");
  let order = null;  // the attack being planned: { key, from, via, amt, extra: [more countries sending troops],
                     //   stops: [your countries the main army passes through on the way], planning: true while picking them }
  let moving = null; // troops being moved: { from, to, via, amt }

  // troops guarding unclaimed land: World War counts its people (STATS), Classic its size
  const neutralOf = (k) => (S.war ? STATS.neutralGarrison(k) : WAR.neutralGarrison((window.COUNTRY_AREA || {})[k]));
  // unclaimed land gets its defenders the first time anyone needs to know
  function garOf(k) {
    if (S.gar[k] == null) S.gar[k] = S.owner[k] ? 0 : neutralOf(k);
    return S.gar[k];
  }
  // your garrisons, counting defenders fighting in a battle
  const totalGar = () => myLands().reduce((a, k) => a + (battleAt(k) ? battleAt(k).d - (battleAt(k).g || 0) : garOf(k)), 0); // not the capital guard
  const wiped = () => !myLands().length && !(S.war && (S.armies.some((a) => a.owner === "p") || S.battles.some((b) => b.att === "p") || S.clashes.some((c) => c.att === "p" || c.def === "p")));

  // ---- garrisons grow ----
  function warGrowth(k) {
    return damageMult(k) * occMult(k) * (cutOff(k) || partisansOn(k) ? 0 : 1) * wfx().troops * TECH.growMult(techLv()) * (ECON.incomeMult(happyOf(k)) * WAR.growth(yieldOf(k).troops, lvOf(k, "barracks")) + (k === S.homeland ? CAPITAL_LEVY : 0));
  }
  function rivalHome(k) { const r = S.rivals.find((x) => x.start === k); return r && S.owner[k] === r.id ? r : null; }
  function rivalGrowth(k) {
    const D = DIFF[S.diff], home = !!rivalHome(k);
    return damageMult(k) * occMult(k) * (cutOff(k) || partisansOn(k) ? 0 : 1) * wfx(S.owner[k]).troops * D.warGrow * (aiOf(rivalOf(S.owner[k])).grow || 1) * (WAR.growth(yieldOf(k).troops, home ? D.rivalBarracks : 0) + (home ? CAPITAL_LEVY : 0));
  }
  const capOf = (k) => garCap(mine(k) ? lvOf(k, "barracks") : rivalHome(k) ? DIFF[S.diff].rivalBarracks : 0);
  // ---- the capital guard (ECON.capitalGuard): your homeland's and every rival capital's. It never moves, fights in
  // every battle there on top of the garrison, takes losses with it in proportion and refills in ECON.guardRefillSecs.
  // S.guard[owner] is its strength now (missing = full); its full size follows the land the owner holds.
  const capitalOwner = (k) => (k === S.homeland && mine(k) ? "p" : rivalHome(k) ? rivalHome(k).id : null);
  function capitalKey(o) {
    if (o === "p") return S.homeland && mine(S.homeland) ? S.homeland : null;
    const r = rivalOf(o);
    return r && S.owner[r.start] === o ? r.start : null;
  }
  const guardCap = (o) => (capitalKey(o) ? ECON.capitalGuard(o === "p" ? myLands().length : rivalLands(o).length) : 0);
  const guardOf = (o) => { const c = guardCap(o); return Math.min(c, (S.guard || {})[o] ?? c); };
  const guardAt = (k) => { const o = S.war && capitalOwner(k); return o ? guardOf(o) : 0; }; // the guard defending k
  function guardTick(dt) { // down to its new size at once when land is lost, refilling toward it otherwise
    S.guard = S.guard || {};
    for (const o of ["p", ...S.rivals.map((r) => r.id)]) {
      const c = guardCap(o), cur = Math.min(c, S.guard[o] ?? c), k = capitalKey(o);
      S.guard[o] = k && battleAt(k) ? cur : Math.min(c, cur + (c / ECON.guardRefillSecs) * dt);
    }
  }
  // a battle's defenders lost some troops: the capital guard in it (b.g) loses its share; before: b.d before the loss
  function battleGuard(b, before) {
    if (!b.g) return;
    b.g = before > 0 ? Math.min(b.d, b.g * (b.d / before)) : 0;
    if (b.def) S.guard[b.def] = b.g;
  }
  function growTick(dt) {
    for (const k of camp.countries) {
      if (battleAt(k) || nukedAt(k)) continue; // its troops are in the fight (or it's gone)
      const o = S.owner[k];
      if (!o) { // unclaimed land slowly refills what it lost
        const base = neutralOf(k);
        if (S.gar[k] != null && S.gar[k] < base) S.gar[k] = Math.min(base, S.gar[k] + 0.1 * dt);
        continue;
      }
      const g = garOf(k), cap = capOf(k);
      if (g < cap) S.gar[k] = Math.min(cap, g + (o === "p" ? warGrowth(k) : rivalGrowth(k)) * dt);
    }
  }

  // ---- routes ----
  // countries of yours that might send an army to k (WAR.routes has the final word; this keeps the list short)
  // any of your countries might reach it: over land (through yours and up to 2 others), from any coast by sea, or by
  // air within range (WAR.routes decides). Worked out once per tick and change of owners, since the map asks for
  // every country.
  let srcMemo = { sig: "", map: new Map() };
  function sourceKeys(k) {
    const sig = S.t + "|" + Object.entries(S.owner).filter(([, o]) => o === "p").map(([c]) => c).join(",") + "|" + Object.keys(S.charted).length;
    if (srcMemo.sig !== sig) srcMemo = { sig, map: new Map(), ctx: Object.assign(Object.create(myCtx), { memo: {} }) };
    if (!srcMemo.map.has(k)) srcMemo.map.set(k, myLands().filter((c) => c !== k && WAR.routes(c, k, srcMemo.ctx).length));
    return srcMemo.map.get(k);
  }
  function attackSources(k) {
    const c = Object.create(myCtx); c.memo = {}; // one search over your land for all of them
    return sourceKeys(k).map((s) => ({ k: s, g: garOf(s), busy: !!battleAt(s), routes: WAR.routes(s, k, c) }))
      .filter((s) => s.routes.length).sort((a, b) => full(a) - full(b) || b.g - a.g);
    // a whole army (march or sail) before an airlift of a few, so far-off Airfields never push a neighbour off the list
    function full(s) { return s.routes.some((r) => !r.cap) ? 0 : 1; }
  }
  // the quickest ways over land through `owner`'s own countries from `from` (Dijkstra on map distance)
  function landTree(from, owner) {
    const dist = { [from]: 0 }, prev = {}, done = new Set(), open = [from];
    while (open.length) {
      open.sort((a, b) => dist[a] - dist[b]);
      const k = open.shift();
      if (done.has(k)) continue;
      done.add(k);
      for (const n of LAND[k]) {
        if (S.owner[n] !== owner || done.has(n)) continue;
        const d = dist[k] + gap(k, n);
        if (dist[n] == null || d < dist[n]) { dist[n] = d; prev[n] = k; open.push(n); }
      }
    }
    return { dist, prev };
  }
  function pathOf(tree, from, to) { const out = [to]; while (out[0] !== from) out.unshift(tree.prev[out[0]]); return out; }
  // moving your own troops: overland through any of your countries, or straight there by sea or air
  function moveRoutes(from, to, tree) {
    const out = WAR.routes(from, to, myCtx).filter((r) => r.via !== "land");
    const t = tree || landTree(from, "p");
    if (t.dist[to] != null) {
      const keys = pathOf(t, from, to), season = S.war ? SEASONS.pathSpeed(keys, "land", month()) * TERRAIN.pathSpeed(keys) : 1;
      out.push({ ...WAR.route("land", keys.map(XY), null, WAR.depotMult(lvOf(from, "depot")) * TECH.speedMult(techLv()) * season), keys });
    }
    return out.sort((a, b) => a.secs - b.secs);
  }
  function moveDests(from) {
    const tree = landTree(from, "p");
    return myLands().filter((k) => k !== from).map((k) => ({ k, routes: moveRoutes(from, k, tree) }))
      .filter((d) => d.routes.length).sort((a, b) => a.routes[0].secs - b.routes[0].secs);
  }

  // ---- planning an order ----
  const AMOUNTS = [["half", "Half", (g) => g / 2], ["most", "Most", (g) => g * 0.75], ["all", "All but 1", (g) => g - 1]];
  function amountOf(g, amt, cap) { // amt: "half" | "most" | "all", or an exact number typed in the panel
    if (typeof amt === "number") return Math.max(0, Math.min(cap || Infinity, Math.floor(g - 1), amt));
    const f = (AMOUNTS.find((a) => a[0] === amt) || AMOUNTS[1])[2];
    return Math.max(0, Math.min(cap || Infinity, Math.floor(f(g))));
  }
  // defaults: the source with the most troops, its fastest route, and "most"
  // the nearest of your countries whose army ("Most") is about 1.6 times the defenders (as far as you know them,
  // terrain counted), so a far-off big army isn't picked over a close one that can do the job; else the biggest
  function nearestStrong(k, srcs) {
    const owner = S.owner[k], def = ((owner ? scout(garOf(k), owner) : garOf(k)) + (owner ? guardAt(k) : 0)) * TERRAIN.defendMult(k);
    const fast = (x) => (x.routes.find((r) => !r.cap) || x.routes[0]).secs;
    const ok = srcs.filter((x) => x.routes.some((r) => !r.cap) && amountOf(x.g, "most") >= def * 1.6).sort((a, b) => fast(a) - fast(b));
    return (ok[0] || srcs[0]).k;
  }
  function planAttack(k) {
    const srcs = attackSources(k).filter((s) => !s.busy);
    if (!order || order.key !== k) order = { key: k, from: null, via: null, amt: "most", extra: [], stops: [], planning: false };
    if (!srcs.length) return { srcs, legs: [] };
    if (!order.from) order.from = nearestStrong(k, srcs); // first look: the nearest country that can win it
    const s = srcs.find((x) => x.k === order.from) || srcs[0];
    if (s.k !== order.from) order.stops = []; // a route is planned from one country
    order.stops = order.stops.filter((x) => mine(x));
    // unless you pick one, a whole army (march or sail) before an airlift of a few, even when the airlift is faster
    let route = s.routes.find((r) => r.via === order.via) || s.routes.find((r) => !r.cap) || s.routes[0], broken = false;
    order.from = s.k; order.via = route.via;
    if (order.stops.length) { // the planned route: through each stop in turn, then on to the target
      const c = WAR.chain([s.k, ...order.stops, k], myCtx);
      if (c) route = c; else broken = true;
    }
    const n = amountOf(s.g, order.amt, route.cap), legs = [{ k: s.k, route, n }];
    // shift-clicked extra armies: each takes its fastest route and the same share of its troops
    order.extra = order.extra.filter((x) => x !== s.k && srcs.some((y) => y.k === x));
    for (const x of order.extra) {
      const o = srcs.find((y) => y.k === x), r = o.routes[0], m = amountOf(o.g, order.amt, r.cap);
      if (m >= WAR.minSend) legs.push({ k: x, route: r, n: m });
    }
    const total = legs.reduce((t, l) => t + l.n, 0), secs = Math.max(...legs.map((l) => l.route.secs));
    const line = lineFor("p", k), lineSup = line ? PL.lineCost(total, line.dist) : 0; // the supply line (src/data/plans.js)
    const sup = legs.reduce((t, l) => t + WAR.sendSupplies(l.n, l.route.via), 0) + lineSup;
    return { srcs, s, route, n, legs, total, secs, sup, lineSup, line, broken };
  }
  // planning a route: click your countries in the order the army should pass through them
  function addStop(k) {
    const t = order.key;
    if (k === order.from) return feedback(`The army starts in ${myName(k)}. Click the countries it should pass through.`, "info");
    const i = order.stops.indexOf(k);
    if (i >= 0) { order.stops = order.stops.slice(0, i); feedback(`Route cut back to before ${myName(k)}.`, "info"); }
    else {
      if (order.stops.length >= WAR.maxStops) return feedback(`${WAR.maxStops} stops at most.`, "info");
      const last = order.stops.length ? order.stops[order.stops.length - 1] : order.from;
      if (!WAR.routes(last, k, myCtx).length) return feedback(`No way from ${myName(last)} to ${myName(k)}. A stop has to be next to the one before, across a sea you can sail, or in reach of an Airfield.`, "bad");
      order.stops.push(k);
      feedback(WAR.routes(k, t, myCtx).length ? `${myName(k)} added. Click ${theName(t)} or Done when the route is ready.` : `${myName(k)} added. It can't reach ${theName(t)} itself, so add another stop.`, "info");
    }
    paint(); updatePanel(); focusInput();
  }
  // the route line on the map while it's planned
  function syncPlan() {
    if (!warView) return;
    warView.plans(planPaths()); // a battle plan's groups (src/data/plans.js)
    if (S && S.war && moving && moving.to && (moving.planning || (moving.stops || []).length)) {
      const p = planMove();
      return warView.plan(p.d && !p.broken ? p.route.path : [moving.from, ...moving.stops, moving.to].map(XY));
    }
    const on = S && S.war && order && sel && sel.type === "country" && sel.key === order.key && order.from && (order.planning || order.stops.length);
    if (!on) return warView.plan(null);
    const p = planAttack(order.key);
    warView.plan(p.s && !p.broken ? p.route.path : [order.from, ...order.stops, order.key].map(XY));
  }
  function routeHTML(p, k) {
    const names = [p.s.k, ...order.stops].map(myName).concat(theName(k)).join(" → ");
    const direct = (p.s.routes.find((r) => !r.cap) || p.s.routes[0]).secs;
    let h = `<div class="war-plan-box">`;
    if (order.planning) h += `<p class="sub"><b>Planning a route.</b> Click your countries in the order the army should pass through them. Click a stop again to cut the route back to it.</p>`;
    if (order.stops.length) h += `<p class="sub${p.broken ? " warn" : ""}">Route: ${names}. ${p.broken ? `It can't reach ${theName(k)} from ${myName(order.stops[order.stops.length - 1])}: add another stop, or click that one to remove it.` : `${secsWord(p.route.secs)} instead of ${secsWord(direct)} the direct way.`}</p>`;
    h += `<div class="row">`;
    if (order.planning) h += `<button data-act="plan-undo" ${order.stops.length ? "" : "disabled"}>Undo last stop</button><button data-act="plan-done">Done</button>`;
    else h += `<button data-act="plan">${order.stops.length ? "Change route" : "Plan a route"}</button>`;
    if (order.stops.length) h += `<button data-act="plan-clear">Direct route</button>`;
    return h + `</div></div>`;
  }
  // shift-click one of your countries while an enemy or empty country is selected: it sends an army as well
  function toggleSource(k) {
    if (!sel || sel.type !== "country" || mine(sel.key) || !camp.countries.has(sel.key))
      return feedback("Select a country to attack first, then shift-click your countries to send armies from each of them.", "info");
    const p = planAttack(sel.key), t = sel.key;
    if (!p.srcs.some((x) => x.k === k)) return feedback(`${myName(k)} can't reach ${theName(t)}${battleAt(k) ? ": it's fighting a battle" : ""}.`, "bad");
    if (k === order.from) {
      if (!order.extra.length) return feedback(`${myName(k)} is already sending the army.`, "info");
      order.from = order.extra.shift(); order.via = null;
    } else if (order.extra.includes(k)) order.extra = order.extra.filter((x) => x !== k);
    else if (order.extra.length >= 5) return feedback("Six countries at most in one attack.", "info");
    else order.extra.push(k);
    paint(); updatePanel(); focusInput();
  }
  function planMove() {
    const g = garOf(moving.from), dests = moveDests(moving.from);
    const d = dests.find((x) => x.k === moving.to) || null;
    if (!d) return { dests, g };
    const direct = d.routes.find((r) => r.via === moving.via) || d.routes[0];
    moving.via = direct.via;
    moving.stops = (moving.stops || []).filter((s) => mine(s) && s !== moving.from && s !== d.k);
    if (moving.stops.length) { // a planned route: each hop is an ordinary move from the stop before
      const route = WAR.chain([moving.from, ...moving.stops, d.k], myCtx, (a, b) => moveRoutes(a, b));
      if (!route) return { dests, g, d, route: direct, n: amountOf(g, moving.amt, direct.cap), broken: true, direct };
      return { dests, g, d, route, n: amountOf(g, moving.amt, route.cap), direct };
    }
    return { dests, g, d, route: direct, n: amountOf(g, moving.amt, direct.cap), direct };
  }
  function pickMoveTo(k) {
    if (!moveRoutes(moving.from, k).length) return feedback("No route there. Troops moving between your countries march only through your own land; ships need a sea that touches both coasts, and planes have a range.", "bad");
    moving.to = k; moving.via = null; moving.stops = []; moving.planning = false;
    updatePanel();
  }
  // planning the route of a troop move: click your countries in order
  function addMoveStop(k) {
    if (k === moving.from) return feedback("That's where the troops set off from.", "info");
    const st = moving.stops, i = st.indexOf(k);
    if (i >= 0) { st.splice(i); paint(); updatePanel(); return feedback("Route cut back to before that stop.", "info"); }
    if (st.length >= WAR.maxStops) return feedback(`${WAR.maxStops} stops at most.`, "info");
    const last = st.length ? st[st.length - 1] : moving.from;
    if (!moveRoutes(last, k).length) return feedback(`${myName(k)} can't be reached from ${myName(last)}.`, "bad");
    st.push(k);
    const ok = moveRoutes(k, moving.to).length;
    feedback(ok ? `Stop ${st.length}: ${myName(k)}. Click more stops, or click ${myName(moving.to)} to finish.` : `Stop ${st.length}: ${myName(k)}. It can't reach ${myName(moving.to)} yet: add another stop.`, ok ? "info" : "bad");
    paint(); updatePanel();
  }
  function moveRouteHTML(p) {
    const st = moving.stops, names = [moving.from, ...st, p.d.k].map(myName).join(" → ");
    let h = `<div class="war-plan-box">`;
    if (moving.planning) h += `<p class="sub"><b>Planning a route.</b> Click your countries in the order the troops should pass through them, then ${myName(p.d.k)}. Click a stop again to cut the route back to it.</p>`;
    if (st.length) h += `<p class="sub${p.broken ? " warn" : ""}">Route: ${names}. ${p.broken ? `It can't reach ${myName(p.d.k)} from ${myName(st[st.length - 1])}: add another stop, or click that one to remove it.` : `${secsWord(p.route.secs)} instead of ${secsWord(p.direct.secs)} the direct way.`}</p>`;
    h += `<div class="row">`;
    if (moving.planning) h += `<button data-act="mplan-undo" ${st.length ? "" : "disabled"}>Undo last stop</button><button data-act="mplan-done">Done</button>`;
    else h += `<button data-act="mplan">${st.length ? "Change route" : "Plan a route"}</button>`;
    if (st.length) h += `<button data-act="mplan-clear">Direct route</button>`;
    return h + `</div></div>`;
  }

  // ---- armies ----
  // free: a test army that doesn't come out of a garrison
  function launchArmy(owner, from, to, route, n, free, dep = S.t) { // a later dep: it waits at home, then sets off
    const a = { id: "a" + S.nextArmy++, owner, n, via: route.via, path: route.path, dep, arr: dep + route.secs, from, to, water: route.water || null };
    const stops = route.keys || route.stops; // the countries it passes through, for winter losses on the way
    if (stops && stops.length > 2) a.stops = stops.slice();
    if (!free) S.gar[from] = Math.max(0, garOf(from) - n);
    S.armies.push(a);
    if (owner !== "p" && mine(to)) { snd("raid"); log(`${rivalName(owner)} has sent an army toward your land.`); }
    warSync();
    return a;
  }
  // an army at its destination: joins a garrison, joins a battle, starts one, or waits out someone else's
  function arrive(a) {
    const k = a.to, b = battleAt(k);
    if (a.owner === "p" && a.via === "sea" && a.water && !a.retreat && WATERS[a.water] && !(S.crossed = S.crossed || {})[a.water]) {
      S.crossed[a.water] = true; // your first army over this water: the landing scene, with the water's name
      cine("crossing", { waterName: WATERS[a.water].name, n: Math.round(a.n) });
    }
    if (a.retreat && S.owner[k] !== a.owner) { // where they fell back to was lost on the way: the nearest land they still hold
      const h = nearestOf(a.owner, k), hb = h && battleAt(h);
      if (hb && hb.def === a.owner) { hb.d += a.n; hb.dStart += a.n; } else if (h) S.gar[h] = garOf(h) + a.n;
      else if (a.owner === "p") log(`${Math.round(a.n)} of your troops had nowhere to go and surrendered.`, "bad");
      return true;
    }
    if (b) {
      if (a.owner === b.att) { b.a += a.n; b.aStart += a.n; return true; }
      if (a.owner === b.def) { b.d += a.n; b.dStart += a.n; return true; }
      if (!a.wait) { // a fight between two others: it stops just short and waits until that ends
        a.wait = true;
        const p = a.path, e = p[p.length - 1], s = p[p.length - 2] || e, d = Math.hypot(s[0] - e[0], s[1] - e[1]);
        const u = d ? Math.min(1, 12 / d) : 0;
        a.path = [...p.slice(0, -1), [e[0] + (s[0] - e[0]) * u, e[1] + (s[1] - e[1]) * u]];
      }
      return false;
    }
    if (S.owner[k] === a.owner) {
      S.gar[k] = garOf(k) + a.n;
      if (a.owner === "p") log(`${Math.round(a.n)} troops reached ${myName(k)}.`);
      return true;
    }
    startBattle(k, a);
    return true;
  }
  function startBattle(k, a) {
    const def = S.owner[k] || null, g = def ? guardAt(k) : 0; // a capital's guard fights too (b.g: its share of b.d)
    const b = WAR.newBattle({ country: k, att: a.owner, def, a: a.n, d: garOf(k) + g, g, fort: def === "p" ? lvOf(k, "fort") : 0,
      aMorale: a.owner === "p" ? S.morale : RIVAL_MORALE, dMorale: def === "p" ? S.morale : RIVAL_MORALE, start: S.t, from: a.from, aVia: a.via, aPath: a.path, // the way back if they break
      aBoost: (a.owner === "p" ? TECH.attackMult(techLv()) * spyBoost(def) : 1) * SEASONS.attackMult(k, month()), dBoost: (def === "p" ? TECH.defendMult(techLv()) : 1) * TERRAIN.defendMult(k),
      winter: SEASONS.hard(k, month()), ...TERRAIN.battleFields(a.via, holdsNext(a.owner, k), S.t) }); // attackers fight at 75% in a hard winter; terrain and landings
    TERRAIN.landApply(b, S.t);
    S.gar[k] = 0; // the garrison is in the fight now
    S.battles.push(b);
    if (def === "p") battleOnMine(k, b);
    else if (a.owner === "p") feedback("Your army has reached its target and the battle has started. Name the country to rally your troops.", "info");
  }
  function battleOnMine(k, b) {
    if (event) return; // the alert is busy: the BATTLE marker stays, and the alert takes over once it's free
    map.raise(k); // no camera move: the BATTLE marker and the alert box show where it is
    feedback(`${rivalName(b.att)} attacked. Click the alert to see where, then name the country to rally its defenders.`, "bad");
  }
  function endBattle(b, r) {
    S.battles = S.battles.filter((x) => x !== b);
    const k = b.country, prev = S.owner[k] || null;
    if (r === "att") {
      const fb = b.broke === "d" ? defendersBack(b) : ""; // the defenders broke: they fall back, surrender or scatter
      const stand = prev === "p" && b.broke !== "d" && (b.dStart || 0) >= 30 && k !== S.homeland; // fought to the last man (the capital has its own scene)
      S.gar[k] = b.a; if (b.g) S.guard[b.def] = 0; takeCountry(k, b.att, prev, fb);
      if (stand && !S.over) standScene(false, 0, Math.round(b.dStart));
      return;
    }
    const back = b.broke === "a" ? attackersBack(b) : 0; // the attackers broke: troops on their way home
    S.gar[k] = b.d - (b.g || 0);
    if (b.g) S.guard[b.def] = b.g; // the guard goes back to guarding
    if (prev === "p") {
      S.stats.defended++; addMorale("defended"); snd("held");
      if ((b.dStart || 0) >= 20 && b.d <= Math.max(3, b.dStart * 0.1)) standScene(true, Math.max(1, Math.round(b.d)), Math.round(b.dStart));
      feedback(`Held ${theName(k)} against ${rivalName(b.att)}. ${Math.round(b.d)} defenders are left.${back ? " Their army broke and is falling back." : ""}`, "ok");
    } else if (b.att === "p") {
      snd("lost");
      feedback(back > 0 ? `Your army broke and is falling back (${back} troops).` : back < 0 ? `Your army broke and ${-back} troops surrendered.` : `Your attack on ${theName(k)} failed. Its defenders held.`, "bad");
      if (wiped()) return lose();
    }
    paint(); updatePanel(); save();
  }
  function takeCountry(k, who, prev, extra = "") { // extra: what happened to the defenders (defendersBack)
    const was = occRec(k), freed = OCC.liberates(was, who); // the previous owner taking it back: liberated, not occupied
    S.owner[k] = who; note(k);
    S.occ = S.occ || {};
    if (freed) delete S.occ[k]; else S.occ[k] = OCC.occupy(who, prev, S.t);
    if (who === "p") {
      S.stats.claimed++;
      S.happy[k] = prev ? ECON.happyConquered : ECON.happyStart;
      if (prev) { addMorale("siegeWon"); angered(prev); checkRivalAlive(prev); }
      snd("held");
      map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2200);
      feedback(`Took ${theName(k)}${prev ? ` from ${rivalName(prev)}` : ""}. ${Math.round(S.gar[k])} troops hold it.${extra}` +
        (freed ? " You liberated it, so it isn't occupied." : ` It's occupied: it makes ${Math.round(OCC.start * 100)}% at first. Keep at least ${occMin(k)} troops here against partisans.`), "ok");
    } else if (prev === "p") {
      delete S.fac[k]; delete S.happy[k];
      if (S.builds) delete S.builds[k]; // a construction there is lost with it
      S.stats.lost++; addMorale("lost"); snd("lost");
      capitalScene(k, who);
      if (S.homeland === k) S.homeland = null;
      if (moving && moving.from === k) moving = null;
      map.ping(placeXY(k), COUNTRIES[k].name, "reveal", 4500);
      feedback(`${rivalName(who)} took ${theName(k)}.${extra}`, "bad");
      if (event && event.key === k) endEvent();
    } else {
      map.ping(map.centroid(k), "", "rival-" + who, 1600);
      if (prev) checkRivalAlive(prev);
    }
    paint(); hud(true); updatePanel(); save();
    if (wiped()) return lose();
    checkWin();
  }
  function warTick(dt) {
    growTick(dt);
    occTick(); if (S.over) return; // occupation, partisans and cut-off land (src/data/occupation.js)
    guardTick(dt);
    techTick();
    buildTick(dt);
    const m = month(); // armies in a hard winter lose troops on the way
    for (const a of S.armies) { const k = SEASONS.armyIn(a, S.t); if (k && SEASONS.hard(k, m)) a.n = SEASONS.attrit(a.n, dt); }
    TERRAIN.desertTick(S.armies, S.t, m, dt); // and land armies in a desert summer
    S.armies = S.armies.filter((a) => !(S.t >= a.arr && arrivePlan(a)));
    // your armies that run into a rival's on the way stop and fight (rivals' armies leave each other alone)
    for (const [A, B, xy] of WAR.meetings(S.armies, S.t, (x, y) => x === "p" || y === "p")) {
      S.armies = S.armies.filter((a) => a !== A && a !== B);
      const c = WAR.newClash("c" + S.nextArmy++, A, B, xy, S.t, A.owner === "p" ? S.morale : RIVAL_MORALE, B.owner === "p" ? S.morale : RIVAL_MORALE);
      S.clashes.push(c);
      clashStarted(c);
    }
    planTick(dt); // supply lines, raids and plan bonuses (src/data/plans.js)
    asteroidTick(dt); creatureTick(dt); if (S.over) return; // rare events (src/data/disasters.js)
    for (const c of S.clashes.slice()) {
      if (c.att === "p") c.aMorale = S.morale;
      if (c.def === "p") c.dMorale = S.morale;
      const r = WAR.step(c, dt);
      if (r) endClash(c, r);
      if (S.over) return;
    }
    for (const b of S.battles.slice()) {
      if (b.att === "p") b.aMorale = S.morale; // your morale counts as it changes
      if (b.def === "p") b.dMorale = S.morale;
      if (b.g) { const c = guardCap(b.def); if (b.g > c) { b.d = Math.max(0, b.d - (b.g - c)); b.g = c; } } // land lost meanwhile
      TERRAIN.landApply(b, S.t); // a hard landing wears off after its first seconds
      const before = b.d, r = WAR.step(b, dt);
      battleGuard(b, before);
      if (r) endBattle(b, r);
      if (S.over) return;
    }
    warSync();
    warAlert();
  }

  // ---- retreat (WAR.broken): an attacking army (or either side of a clash) below 30% of its most troops falls back ----
  // as an army on the map (WAR.retreatArmy): it can't be given orders and fights no clashes on the way.
  const nearestOf = (o, k) => { const l = o === "p" ? myLands() : rivalLands(o); return l.length ? l.reduce((m, c) => (gap(c, k) < gap(m, k) ? c : m)) : null; };
  const fallBackArmy = (owner, n, from, to, path, via) => { const a = WAR.retreatArmy({ id: "a" + S.nextArmy++, owner, n, via, path, from, to }, S.t); S.armies.push(a); return a; };
  // defenders who broke in b.country: to the nearest country of theirs next door, or two land hops away through their
  // own land; nowhere to go and they surrender. Unclaimed land's defenders scatter. Returns the words for the news.
  function defendersBack(b) {
    const o = b.def, n = Math.floor(b.d), k = b.country;
    if (!o || n < 1) return o ? "" : " The defenders scattered.";
    const own = (c) => S.owner[c] === o && camp.countries.has(c) && !nukedAt(c);
    const way = WAR.fallback(k, (c) => LAND[c] || [], own, own);
    if (!way) { if (o === "p") log(`${n} troops surrendered.`, "bad"); return o === "p" ? ` Your defenders broke and ${n} troops surrendered.` : ` The defenders broke and ${n} troops surrendered.`; }
    const to = way[way.length - 1];
    fallBackArmy(o, n, k, to, way.map(XY), "land");
    if (o === "p") log(`Your defenders broke; ${n} fell back to ${ownWord(to)}.`, "bad");
    return o === "p" ? ` Your defenders broke; ${n} fell back to ${ownWord(to)}.` : ` The defenders broke; ${b.att === "p" ? aboutN(n, o) : n} fell back to one of their countries.`;
  }
  // attackers who broke go home the way they came, or to the nearest country they still hold. Returns the troops on
  // their way, or minus the troops that surrendered (nothing left to go to), or 0
  function attackersBack(b) {
    const o = b.att, n = Math.floor(b.a), k = b.country;
    if (n < 1) return 0;
    const home = S.owner[b.from] === o ? b.from : nearestOf(o, k);
    if (!home) { if (o === "p") log(`${n} troops surrendered.`, "bad"); return -n; }
    const same = home === b.from && b.aPath && b.aPath.length > 1;
    fallBackArmy(o, n, k, home, same ? b.aPath.slice().reverse() : [XY(k), XY(home)], same ? b.aVia : LAND[k].has(home) ? "land" : b.aVia || "land");
    if (o === "p") log(`Your army broke and is falling back (${n} troops).`, "bad");
    return n;
  }
  // the loser of a clash goes back the way it came, from where they met
  function clashBack(c, side) {
    const army = side === "a" ? c.armyA : c.armyB, n = Math.floor(side === "a" ? c.a : c.d);
    if (n < 1) return 0;
    const path = WAR.backPath(army, c.start);
    path[0] = c.xy;
    fallBackArmy(army.owner, n, army.to, army.from, path, army.via);
    return n;
  }
  // ---- clashes: armies that met on the way ----
  const clashSide = (c) => (c.att === "p" ? "a" : c.def === "p" ? "d" : null);
  const placeKind = (c) => (WATERS[c.place] ? "the water" : "the country");
  const canRallyClash = (c) => { const s = clashSide(c); return s && !c[s + "Rally"] && (c[s + "Tries"] || 0) < 2 ? s : null; };
  function clashStarted(c) {
    const s = clashSide(c), mineA = s === "a" ? c.armyA : c.armyB, foe = s === "a" ? c.def : c.att;
    const whose = mineA.to && mine(mineA.to) && mineA.from && mine(mineA.from) ? "troops on the move" : "army";
    snd("raid");
    map.alarm(c.xy, "CLASH", 3000, { below: true });
    log(`Your ${whose} ran into ${rivalName(foe)}'s army on the way.`);
    feedback(`Your ${whose} (${Math.round(mineA.n)}) ran into ${rivalName(foe)}'s army (${aboutN(s === "a" ? c.d : c.a, foe)}). ` +
      `Name ${placeKind(c)} where they're fighting to rally your side. Click the alert to see it.`, "bad");
    updatePanel();
  }
  function endClash(c, r) {
    S.clashes = S.clashes.filter((x) => x !== c);
    const won = r === "att" ? "a" : "d", w = WAR.resume(c, won, S.t);
    S.armies.push(w);
    const back = c.broke ? clashBack(c, c.broke) : 0; // the loser broke: what's left goes back the way it came
    const s = clashSide(c), foe = s === "a" ? c.def : c.att;
    if (won === s) {
      addMorale("defended"); snd("held");
      feedback(`Your troops won the clash with ${rivalName(foe)}. ${w.n} carry on to ${placeWord(w.to)}.${back ? " Their army broke and is falling back." : ""}`, "ok");
    } else {
      addMorale("lost"); snd("lost");
      feedback(`${rivalName(foe)} beat your troops on the way. Their ${w.n} carry on to ${placeWord(w.to)}.${back ? ` Your army broke and is falling back (${back} troops).` : ""}`, "bad");
      if (wiped()) return lose();
    }
    hud(true); updatePanel(); save();
  }
  // the clash a typed name is for: one whose place it names, or, with nothing selected, the first one waiting
  function clashFor(text) {
    if (!S.war || !S.clashes) return null;
    const open = S.clashes.filter((c) => canRallyClash(c));
    return open.find((c) => Answer.check(INDEX, text, c.place).ok) || (!sel && open[0]) || null;
  }
  function clashRally(c, text) {
    const side = canRallyClash(c), k = c.place;
    if ((S.cooldown[k] || 0) > S.t) return feedback(`Wait ${Math.ceil(S.cooldown[k] - S.t)}s, then try again.`, "info");
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) {
      c[side + "Tries"] = (c[side + "Tries"] || 0) + 1;
      return miss(k, res, c[side + "Tries"] >= 2 ? "Wrong again: no rally in this clash. " : "Your troops didn't rally. One more try. ");
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    if (!S.misses[k] && !S.scouted[k]) addMorale("right");
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    c[side + "Rally"] = true;
    snd("claim");
    feedback(`${PLACES[k].name}: your troops rallied. They fight ${WAR.rally} times as hard until this clash ends.${res.typo ? " (Spelling: " + PLACES[k].name + ")" : ""}`, "ok");
    hud(true); updatePanel(); save();
  }

  // ---- your orders ----
  function warAnswer(k, text) {
    const b = battleAt(k);
    if (b && canRally(b)) return rallyAnswer(k, b, text);
    if (mine(k)) return feedback(b ? "Your defenders are already rallied. Move troops in to help them." : "This is your land. Use Move troops in the panel to send soldiers.", "info");
    if (!reach(k)) return feedback("Out of reach. You need a country next to it, a Port on a charted sea it touches, or an Airfield nearby.", "bad");
    if ((S.cooldown[k] || 0) > S.t) return feedback(`Scouts regrouping. ${Math.ceil(S.cooldown[k] - S.t)}s left.`, "info");
    const p = planAttack(k);
    if (!p.s) return feedback("Every country of yours that can reach it is fighting. Wait for those battles to end.", "bad");
    if (p.n < WAR.minSend) return feedback(`Not enough troops in ${myName(p.s.k)}. Wait for it to grow, or move troops there.`, "bad");
    if (p.broken) return feedback(`Your planned route can't reach ${theName(k)}. Add another stop, or pick Direct route.`, "bad");
    if (order.plan && !battleAt(k)) return planStart(k, text, p);
    const sup = p.sup, many = p.legs.length > 1;
    if (S.supplies < sup) return feedback(`Not enough supplies. Sending ${many ? "these armies" : "this army"} needs ${sup}. Build a Factory, or wait.`, "bad");
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) { // a wrong name costs part of the army, like a failed claim
      const lost = Math.min(Math.floor(garOf(p.s.k)), Math.max(1, Math.ceil(p.n * DIFF[S.diff].missPenalty)));
      S.gar[p.s.k] = garOf(p.s.k) - lost;
      hud(true);
      return miss(k, res, `Wrong orders: the army never set off (-${lost} troops). `);
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    if (!S.misses[k] && !S.scouted[k]) addMorale("right");
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    S.supplies = Math.max(0, S.supplies - sup);
    for (const l of p.legs) launchArmy("p", l.k, k, l.route, l.n, false, S.t + p.secs - l.route.secs); // all arrive together
    snd("launch");
    feedback(`${many ? `${p.total} troops from ${p.legs.length} countries are` : `${p.n} troops are`} on their way to ${theName(k)}${many ? "" : " " + VIA[p.route.via]}. They arrive ${many ? "together " : ""}in ${secsWord(p.secs)}.${res.typo ? " (Check the spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    sel = null; order = null;
    paint(); hud(true); updatePanel(); save();
  }
  function rallyAnswer(k, b, text) {
    if ((S.cooldown[k] || 0) > S.t) return feedback(`Wait ${Math.ceil(S.cooldown[k] - S.t)}s, then try again.`, "info");
    const side = b.att === "p" ? "a" : "d";
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) return miss(k, res, side === "a" ? "Your troops didn't rally. " : "The defenders didn't rally. ");
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    if (!S.misses[k] && !S.scouted[k]) addMorale("right");
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    b[side + "Rally"] = true;
    snd("claim");
    feedback(`${COUNTRIES[k].name}: ${side === "a" ? "your attack" : "the defenders"} rallied. They fight ${WAR.rally} times as hard until this battle ends.${res.typo ? " (Spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    hud(true); updatePanel(); save();
  }
  function sendMove() {
    const p = planMove(), from = moving.from;
    if (!p.d) return feedback("Pick where to send them: click another of your countries.", "info");
    if (p.broken) return feedback("Your planned route can't get there. Add another stop, or pick Direct route.", "bad");
    if (battleAt(from)) return feedback("These troops are fighting. Wait for the battle to end.", "bad");
    if (p.n < 1) return feedback("Not enough troops here to move.", "bad");
    const sup = WAR.sendSupplies(p.n, p.route.via);
    if (S.supplies < sup) return feedback(`Not enough supplies. Moving them needs ${sup}.`, "bad");
    S.supplies -= sup;
    launchArmy("p", from, p.d.k, p.route, p.n);
    snd("launch");
    feedback(`${p.n} troops are moving to ${myName(p.d.k)} ${moving.stops.length ? "along your route" : VIA[p.route.via]}. They arrive in ${secsWord(p.route.secs)}.`, "ok");
    moving = null;
    hud(true); updatePanel(); save();
  }
  // the exact-amount box: digits only; empty goes back to "Most"; Enter goes back to the name box
  ui.panel.addEventListener("input", (e) => {
    if (e.target.id !== "amt-exact" || mode !== "campaign" || !S.war || !sel) return;
    const clean = e.target.value.replace(/\D/g, "").slice(0, 5);
    if (clean !== e.target.value) e.target.value = clean;
    const n = parseInt(clean, 10), amt = n > 0 ? n : "most";
    if (moving && sel.key === moving.from) moving.amt = amt; else if (order) order.amt = amt;
    updatePanel();
  });
  ui.panel.addEventListener("keydown", (e) => {
    if (e.target.id !== "amt-exact" || e.key !== "Enter") return;
    e.preventDefault();
    if (moving && sel && sel.key === moving.from) return sendMove();
    ui.input.focus();
  });
  let shiftHeld = false;
  function warPanelClick(d) {
    if (d.tech) { startResearch(d.tech); return updatePanel(); }
    if (d.act === "src-all" && order) { order.allSrc = !order.allSrc; return updatePanel(); }
    if (planPanelClick(d)) return; // battle plans and raids
    if (d.act === "strike") { strike = { k: sel.key }; nukeRun = null; feedback("Name the country to send the bombers.", "info"); updatePanel(); return focusInput(); }
    if (d.act === "nuke") return startNuke(sel.key);
    const moveUI = moving && sel.key === moving.from;
    if (d.from && order) {
      if (shiftHeld) return toggleSource(d.from); // shift-click a source button: add it alongside
      if (order.from !== d.from) { order.stops = []; order.planning = false; }
      order.from = d.from; order.via = null; order.extra = order.extra.filter((x) => x !== d.from);
    }
    if (order && !moveUI) {
      if (d.act === "plan") { order.planning = true; feedback(`Click the countries the army from ${myName(order.from)} should pass through, in order.`, "info"); }
      if (d.act === "plan-done") order.planning = false;
      if (d.act === "plan-undo") order.stops.pop();
      if (d.act === "plan-clear") { order.stops = []; order.planning = false; }
    }
    if (d.via) { if (moveUI) moving.via = d.via; else if (order) order.via = d.via; }
    if (d.amt) { if (moveUI) moving.amt = d.amt; else if (order) order.amt = d.amt; }
    if (d.to && moveUI) { moving.to = d.to; moving.via = null; moving.stops = []; moving.planning = false; }
    if (d.via && moveUI) { moving.stops = []; moving.planning = false; }
    if (moveUI && d.act === "mplan") { moving.planning = true; feedback(`Click the countries the troops from ${myName(moving.from)} should pass through, in order.`, "info"); }
    if (moveUI && d.act === "mplan-undo") moving.stops.pop();
    if (moveUI && d.act === "mplan-done") moving.planning = false;
    if (moveUI && d.act === "mplan-clear") { moving.stops = []; moving.planning = false; }
    if (d.act && d.act.startsWith("mplan")) paint();
    if (d.act === "move" && mine(sel.key)) moving = { from: sel.key, to: null, via: null, amt: "most", stops: [], planning: false };
    if (d.act === "cancel-move") moving = null;
    if (d.act === "send-move" && moveUI) return sendMove();
    updatePanel(); focusInput();
  }

  // ---- the panel and prompt ----
  function warPrompt() {
    if (S.planRun && (!sel || sel.key === S.planRun.key)) return `<b>Battle plan:</b> type the target's name to order ${S.planRun.kind === "waves" ? `wave ${S.planRun.i + 1}` : `group ${S.planRun.i + 1}`} of ${S.planRun.groups.length}. Esc calls off the rest.`;
    if (moving) return "<b>Move troops:</b> click another of your countries, or pick one in the panel. Esc to cancel.";
    if (!sel) {
      const oc = S.clashes.find((c) => canRallyClash(c));
      if (oc) return `<b>Clash:</b> your troops met ${rivalName(clashSide(oc) === "a" ? oc.def : oc.att)}'s on the way. Name ${placeKind(oc)} where they're fighting to rally them.`;
      const t = warThreat();
      return t && t.kind === "battle" ? "<b>Battle:</b> one of your countries is under attack. Click the alert to find it, then name it to rally the defenders."
        : "Click a country next to your land to plan an attack, or one of yours to move troops.";
    }
    if (sel.type !== "country") return null;
    const k = sel.key, b = battleAt(k);
    if (b && canRally(b)) return `<b>Battle:</b> name this country to rally ${b.att === "p" ? "your attack" : "its defenders"} (once per battle).`;
    if (mine(k) && disHidden(k)) return `<b>${DIS.get(disAt(k).type).name}:</b> name this country to send help.`;
    if (mine(k)) return b ? "Your defenders are rallied. Move troops in from your other countries to help." : "Your land. Move troops from here, or build.";
    if (!reach(k)) return S.war ? `Out of reach: no country of yours can march there (through ${WAR.passMax} other countries at most), sail there, or fly that far.` : "Out of reach. You need a country next to it, a Port on a charted sea it touches, or an Airfield nearby.";
    const left = (S.cooldown[k] || 0) - S.t;
    if (left > 0) return `Your scouts are regrouping. Try again in ${Math.ceil(left)}s.`;
    const p = planAttack(k);
    if (!p.s || p.n < 1) return "Not enough troops nearby. Wait for your garrisons to grow, or move troops closer.";
    if (order.plan && !p.broken && !battleAt(k)) return `<b>Battle plan:</b> type this country's name to order the first ${order.plan.kind === "waves" ? "wave" : "group"}.`;
    if (p.legs.length > 1) return `Name this country to send ${p.total} troops from ${p.legs.length} countries (all there in ${secsWord(p.secs)}, ${p.sup} supplies).`;
    if (p.broken) return `Your planned route can't reach it yet: add another stop, or pick Direct route.`;
    return `Name this country to send ${p.n} troops ${order.stops.length ? "along your route" : VIA[p.route.via]} (${secsWord(p.route.secs)}, ${p.sup} supplies).`;
  }
  const routesWord = (routes) => routes.map((r) => `${VIA[r.via]} ${secsWord(r.secs)}`).join(" / ");
  // land, sea and air are always on the row: one that can't get there is greyed out with the reason
  function viaRow(routes, chosen, from, to) {
    return `<div class="row war-via">${WAR.VIAS.map((v) => {
      const r = routes.find((x) => x.via === v);
      if (!r) return `<button data-via="${v}" class="no" disabled title="${WAR.whyNot(from, to, v, myCtx)}">${VIA[v]}<small>can't reach</small></button>`;
      const slow = r.foreign ? "through other land" : r.noPort ? "no Port, slower" : r.uncharted ? "uncharted, slower" : "";
      return `<button data-via="${v}" class="${v === chosen.via ? "on" : ""}" title="${r.noField ? "No Airfield here: small loads" : slow}">${VIA[v]} ${secsWord(r.secs)}${r.cap ? `<small>${r.cap} at most</small>` : slow ? `<small>${slow}</small>` : ""}</button>`;
    }).join("")}</div>`;
  }
  function amtRow(g, amt, cap) {
    const exact = typeof amt === "number";
    return `<div class="row war-amt">${AMOUNTS.map(([id, label]) => `<button data-amt="${id}" class="${id === amt ? "on" : ""}">${label}<small>${amountOf(g, id, cap)}</small></button>`).join("")}` +
      `<input id="amt-exact" class="amt-exact${exact ? " on" : ""}" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="Exact" title="Type an exact number of troops${order && order.extra && order.extra.length ? " (from each country)" : ""}" value="${exact ? amt : ""}"></div>`;
  }
  function battleHTML(b) {
    const side = (o) => (o === "p" ? "You" : o ? rivalName(o) : "Defenders");
    const me = b.att === "p" ? "a" : b.def === "p" ? "d" : null;
    let h = `<div class="war-battle"><div class="wb-h">Battle here, ${mmss(S.t - b.start)}</div>` +
      `<div class="wb-row"><span>${side(b.att)}${b.aRally ? " (rallied)" : ""}</span><b>${Math.round(b.a)}</b></div>` +
      `<div class="wb-row"><span>${side(b.def)}${b.dRally ? " (rallied)" : ""}${b.g ? `, capital guard ${Math.round(b.g)}` : ""}</span><b>${Math.round(b.d)}</b></div></div>`;
    if (b.winter) h += `<p class="sub season winter">${SEASONS.battleNote}</p>`;
    h += TERRAIN.battleHTML(b, S.t);
    if (b.att === "p" && PL.mult(b, false) > 1) h += `<p class="sub">Battle plan: +${Math.round((PL.mult(b, false) - 1) * 100)}% attack.</p>`;
    h += lineNoteHTML(b.att, b.country);
    if (me && !b[me + "Rally"]) h += `<p class="sub warn">Name this country to rally ${me === "a" ? "your attack" : "its defenders"}. Once per battle: they fight ${WAR.rally} times as hard.</p>`;
    else if (me) h += `<p class="sub">Rallied until this battle ends. Zoom in to watch it.</p>`;
    return h;
  }
  // the attack panel's note on landing from the sea or air (src/data/terrain.js); land: the worst landing, or null
  function landNoteHTML(k, vias, land) {
    if (land) return `<p class="sub warn">${TERRAIN.landWord(land)}</p>`;
    return vias.some((v) => v === "sea" || v === "air") && holdsNext("p", k) ? `<p class="sub">${TERRAIN.beachWord}</p>` : "";
  }
  function armiesHTML(k) {
    const rows = [];
    for (const a of S.armies) {
      const left = a.arr > S.t ? `in ${secsWord(a.arr - S.t)}` : "waiting for a battle to end";
      if (a.owner === "p" && a.from === k) rows.push(`${Math.round(a.n)} sent to ${placeWord(a.to)} ${VIA[a.via]}, arriving ${left}`);
      else if (a.owner === "p" && a.to === k) rows.push(`${Math.round(a.n)} of yours ${a.retreat ? "falling back here" : "arriving"} ${left}`);
      else if (a.to === k) rows.push(`<span class="bad">${rivalName(a.owner)}: ${aboutN(a.n, a.owner)} arriving ${left}${(lineOf(a.owner, k) || {}).cut ? ", supply line cut" : ""}</span>`);
    }
    return rows.length ? `<ul class="war-moves">${rows.map((r) => `<li>${r}</li>`).join("")}</ul>` : "";
  }
  function warMineHTML(k) {
    const b = battleAt(k), g = garOf(k);
    let h = b ? battleHTML(b) : `<p class="sub">Garrison <b>${Math.floor(g)}</b>, +${warGrowth(k).toFixed(1)} a second.</p>`;
    h += occHTML(k); // occupied, cut off
    if (k === S.homeland && guardCap("p") && !b) { // in a battle the guard shows in the battle box
      const gd = Math.floor(guardOf("p")), c = guardCap("p");
      h += `<p class="sub">Capital guard ${gd}${gd < c ? ` (refilling to ${c})` : ""}, garrison ${Math.floor(g)}. The guard never leaves and fights in every battle here; it grows with the land you hold.</p>`;
    }
    h += armiesHTML(k);
    if (moving && moving.from === k) return h + moveHTML();
    return h + `<button class="wide" data-act="move" ${b || g < 2 ? "disabled" : ""}>Move troops<small>${b ? "Not while this country is fighting" : "Send soldiers to another of your countries"}</small></button>` +
      (k === S.homeland ? techHTML() : "");
  }
  function moveHTML() {
    const p = planMove(), cancel = `<button class="wide ghost" data-act="cancel-move">Cancel</button>`;
    let h = `<div class="war-order"><div class="wo-h">Move troops from here</div>`;
    if (!p.dests.length) return h + `<p class="sub">None of your other countries can be reached from here. Overland routes run through your own countries; by sea needs a Port and a charted sea, by air an Airfield.</p>${cancel}</div>`;
    h += `<p class="sub">Click another of your countries on the map, or pick one:</p><div class="war-pick">`;
    for (const d of p.dests.slice(0, 12)) h += `<button data-to="${d.k}" class="${d.k === moving.to ? "on" : ""}"><b>${myName(d.k)}</b><small>${Math.floor(garOf(d.k))} troops · ${routesWord(d.routes)}</small></button>`;
    h += `</div>`;
    if (p.d) {
      h += (moving.stops.length ? "" : viaRow(p.d.routes, p.route, moving.from, p.d.k)) + moveRouteHTML(p) + amtRow(p.g, moving.amt, p.route.cap);
      if (p.broken) return h + cancel + `</div>`;
      const sw = SEASONS.warn(p.d.k, month(), true) || (SEASONS.hard(moving.from, month()) ? SEASONS.leaveWarn : "");
      if (sw) h += `<p class="sub warn">${sw}</p>`;
      h += `<button class="wide primary" data-act="send-move" ${p.n < 1 ? "disabled" : ""}>Send ${p.n} troops to ${myName(p.d.k)}<small>${moving.stops.length ? "along your route" : VIA[p.route.via]}, ${secsWord(p.route.secs)}, ${WAR.sendSupplies(p.n, p.route.via)} supplies</small></button>`;
    }
    return h + cancel + `</div>`;
  }
  function warTargetHTML(k) {
    const b = battleAt(k), owner = S.owner[k];
    let h = b ? battleHTML(b) : `<p class="sub">Defenders: ${owner ? aboutN(garOf(k), owner) : Math.round(garOf(k))}${guardAt(k) ? `, plus a capital guard of ${Math.floor(guardAt(k))}` : ""}.</p>`;
    if (rivalHome(k)) h += `<p class="sub">${rivalName(owner)}'s capital. Its guard never leaves and grows with their land.</p>`;
    h += occHTML(k); // occupied, cut off
    h += weaponsHTML(k) + raidHTML(k);
    if (S.planRun && S.planRun.key === k) return h + planRunHTML();
    if (!reach(k)) return h + `<p class="sub">Out of reach. You need a country next to it, a Port on a charted sea it touches, or an Airfield nearby.</p>`;
    const p = planAttack(k);
    if (!p.s) return h + `<p class="sub">Every country of yours that can reach it is fighting. Wait for those battles to end.</p>`;
    h += `<div class="war-order"><div class="wo-h">Send an army from</div><div class="war-pick">`;
    const picked = (k2) => k2 === p.s.k || order.extra.includes(k2);
    // nearest first; "Show all" lists every country of yours that can reach it, and the picked ones always show
    const fast = (s) => (s.routes.find((r) => !r.cap) || s.routes[0]).secs, whole = (s) => (s.routes.some((r) => !r.cap) ? 0 : 1);
    const near = p.srcs.slice().sort((a, b) => whole(a) - whole(b) || fast(a) - fast(b));
    const shown = order.allSrc ? near : near.slice(0, 6);
    for (const x of [p.s.k, ...order.extra]) if (!shown.some((y) => y.k === x)) shown.push(p.srcs.find((y) => y.k === x));
    for (const s of shown) h += `<button data-from="${s.k}" class="${picked(s.k) ? "on" : ""}" title="Shift-click to add or remove"><b>${myName(s.k)}</b><small>${Math.floor(s.g)} troops · ${routesWord(s.routes)}</small></button>`;
    h += `</div>` + (p.srcs.length > 6 ? `<button class="wide ghost src-all" data-act="src-all">${order.allSrc ? "Show only the nearest" : `Show all ${p.srcs.length} countries that can reach it`}</button>` : "") + (order.stops.length ? "" : viaRow(p.s.routes, p.route, p.s.k, k)) + routeHTML(p, k) + amtRow(p.s.g, order.amt, p.route.cap);
    if (p.n < 1) return h + `<p class="sub warn">Not enough troops there. Wait for the garrison to grow, or move troops in.</p></div>`;
    if (p.broken) return h + `</div>`;
    if (!b) h += planBoxHTML();
    if (order.plan && !b) return h + planOrderHTML(k, p) + `</div>`;
    const lineWord = p.lineSup ? ` (${p.lineSup} of them for the supply line)` : "";
    if (p.legs.length > 1) h += `<p class="sub">Send ${p.total} from ${p.legs.length} countries (${p.legs.map((l) => `${myName(l.k)} ${l.n}`).join(", ")}). They all arrive together in ${secsWord(p.secs)}, costing ${p.sup} supplies${lineWord}.</p>`;
    else h += `<p class="sub">Send ${p.n} ${order.stops.length ? "along your route" : VIA[p.route.via]}: arrives in ${secsWord(p.route.secs)}, costs ${p.sup} supplies${lineWord}.</p>`;
    if (p.srcs.length > 1 && p.legs.length < 2) h += `<p class="sub">Shift-click more of your countries (on the map or here) to attack from several at once.</p>`;
    const sw = SEASONS.warn(k, month()) || (p.legs.some((l) => SEASONS.hard(l.k, month())) ? SEASONS.leaveWarn : "");
    if (sw) h += `<p class="sub warn">${sw}</p>`;
    if (b && b.att === "p") h += `<p class="sub">They join your attack when they arrive.</p>`;
    else if (b) h += `<p class="sub warn">A battle is on there. Your army will wait, then fight whoever wins.</p>`;
    else {
      // rivals' numbers are only a guess, so the forecast is too
      const land = TERRAIN.worstLanding(p.legs.map((l) => l.route.via), holdsNext("p", k)); // a hard landing (src/data/terrain.js)
      const fc = WAR.forecast(p.total, owner ? scout(garOf(k), owner) + guardAt(k) : garOf(k), { aMorale: S.morale, dMorale: RIVAL_MORALE, aBoost: TECH.attackMult(techLv()) * spyBoost(owner) * SEASONS.attackMult(k, month()), dBoost: TERRAIN.defendMult(k), land, g: owner ? guardAt(k) : 0 });
      const word = !fc.win ? "Likely loss: send more troops." : fc.left >= p.total * 0.5 ? "Likely win." : "Close: a narrow win at best.";
      h += `<p class="sub${fc.win ? "" : " warn"}"><b>${word}</b> ${WAR.breakNote}</p>` + landNoteHTML(k, p.legs.map((l) => l.route.via), land);
    }
    return h + `<p class="sub">Type the country's name and press Enter to send them.</p></div>`;
  }

  // ---- research in the capital (World War); rules in src/data/tech.js ----
  function newTech() { return { lv: {}, busy: null, strikeAt: 0, nukeAt: 0 }; }
  const techLv = () => (S && S.tech && S.tech.lv) || {};
  const nukedAt = (k) => !!(S && S.nuked && S.nuked[k]);
  let strike = null;  // { k }: an air strike waiting for the target's name
  let nukeRun = null; // { k, n, until }: the launch codes being typed
  // the secret research shows once every country on this map is gold in the Atlas (src/data/tech.js)
  const allGold = () => TECH.allGold(Object.keys(COUNTRIES), (k) => Mastery.level(k));
  // and Moonshot once you hold every country of one continent on this map
  const continentHeld = () => TECH.continentHeld([...camp.countries], (k) => COUNTRIES[k].region, mine);
  const secretsOpen = () => ({ void: allGold(), moon: !!continentHeld() });
  function researchWhyNot(key) {
    const T = S.tech, lvl = techLv()[key] || 0, c = TECH.costOf(key, lvl), home = S.homeland;
    if (!home || !mine(home)) return "You need to hold your capital.";
    if (T.busy) return `Already researching ${TECH.get(T.busy.key).name}.`;
    const why = TECH.blocked(techLv(), key, secretsOpen());
    if (why) return why;
    if (battleAt(home)) return "Not while your capital is fighting.";
    if (garOf(home) < c.troops + 1) return `Needs ${c.troops} troops in your capital (it has ${Math.floor(garOf(home))}). Move troops in.`;
    if (S.gold < c.gold) return `Needs ${c.gold} gold.`;
    if (S.supplies < c.supplies) return `Needs ${c.supplies} supplies.`;
    return null;
  }
  function startResearch(key) {
    const why = researchWhyNot(key);
    if (why) return feedback(why, "bad");
    const lvl = techLv()[key] || 0, c = TECH.costOf(key, lvl);
    S.gar[S.homeland] = garOf(S.homeland) - c.troops;
    S.gold -= c.gold; S.supplies -= c.supplies;
    const secs = TECH.timeOf(key, lvl, WD.researchSecs, heldWonders());
    S.tech.busy = { key, until: S.t + secs, secs };
    snd("claim");
    log(`Research started: ${TECH.get(key).name}${TECH.get(key).max > 1 ? ` level ${lvl + 1}` : ""}.`);
    feedback(`Researching ${TECH.get(key).name}. Done in ${CAL.span(secs)}, on ${CAL.at(calSecs() + secs).label}.`, "ok");
    hud(true); save();
  }
  function techTick() {
    const T = S.tech;
    if (T && !S.voidSeen && allGold()) { S.voidSeen = true; log("Every country is gold in your Atlas. Something new has appeared in your capital's research.", "ok"); }
    if (T && !S.moonSeen && continentHeld()) { S.moonSeen = true; log(`You hold all of ${REGION_NAME[continentHeld()]}. Something new has appeared in your capital's research.`, "ok"); }
    if (T && T.busy && S.t >= T.busy.until) {
      const key = T.busy.key, l = (T.lv[key] || 0) + 1;
      T.lv[key] = l; T.busy = null;
      if (key === "void") return voidEnding();
      if (key === "moon") return moonEnding();
      snd("held");
      log(`Research done: ${TECH.get(key).name}${TECH.get(key).max > 1 ? ` level ${l}` : ""}.`, "ok");
      feedback(`Research done: ${TECH.get(key).name}. ${TECH.get(key).desc(l)}.`, "ok");
      updatePanel(); save();
    }
    if (nukeRun && S.t > nukeRun.until) { nukeRun = null; snd("wrong"); feedback("Out of time. The launch was called off.", "bad"); updatePanel(); }
  }
  function techHTML() {
    const T = S.tech, lv = techLv();
    let h = `<div class="tech"><div class="wo-h">Research</div>`;
    if (T.busy) {
      const c = TECH.costOf(T.busy.key, lv[T.busy.key] || 0), left = Math.max(0, T.busy.until - S.t);
      h += `<div class="tech-busy"><span>${TECH.get(T.busy.key).name}: ${CAL.span(left)} left, done ${CAL.at(calSecs() + left).label}</span><i style="width:${100 - (100 * left) / (T.busy.secs || c.secs)}%"></i></div>`;
    } else h += `<p class="sub">Costs troops from this country, gold and supplies. One project at a time.</p>`;
    h += `<div class="tech-list">`;
    const gold = secretsOpen();
    for (const t of TECH.list) {
      if (!TECH.shows(t, lv, T.busy, gold)) continue;
      const l = lv[t.key] || 0, top = l >= t.max, blocked = TECH.blocked(lv, t.key, gold), c = TECH.costOf(t.key, l);
      const tag = t.max > 1 ? ` <em>${l}/${t.max}</em>` : l ? " <em>Done</em>" : "";
      if (top) { h += `<div class="tech-node done"><b>${t.name}${tag}</b><small>${t.desc(l)}</small></div>`; continue; }
      const why = researchWhyNot(t.key);
      h += `<button class="tech-node${blocked ? " locked" : ""}${t.key === "nuke" ? " big" : ""}${t.secret ? " big secret" : ""}" data-tech="${t.key}" ${why ? "disabled" : ""} title="${why || ""}">` +
        `<b>${t.name}${tag}</b><small>${t.desc(l + 1)}</small>` +
        `<span>${blocked || `${c.troops} troops · ${c.gold} gold · ${c.supplies} supplies · ${CAL.span(TECH.timeOf(t.key, l, WD.researchSecs, heldWonders()))}`}</span></button>`;
    }
    h += `</div>`;
    if (lv.airstrike) h += `<p class="sub">Air strike: ${S.tech.strikeAt > S.t ? `reloading, ${Math.ceil(S.tech.strikeAt - S.t)} s` : "ready"}. Select a country to use it.</p>`;
    if (lv.nuke) h += `<p class="sub">Warhead: ${S.tech.nukeAt > S.t ? `building, ${Math.ceil(S.tech.nukeAt - S.t)} s` : "ready"}.</p>`;
    return h + `</div>`;
  }
  // in range of the capital or one of your Airfields
  const strikeRange = (k) => [S.homeland, ...myLands().filter((c) => lvOf(c, "airfield"))].some((c) => c && mine(c) && Math.hypot(XY(c)[0] - XY(k)[0], XY(c)[1] - XY(k)[1]) <= TECH.strike.range);
  const isCapital = (k) => k === S.homeland || !!rivalHome(k);
  function weaponsHTML(k) {
    const lv = techLv();
    if (!lv.airstrike || mine(k)) return "";
    let h = `<div class="weapons">`;
    const sReady = S.tech.strikeAt <= S.t, inRange = strikeRange(k);
    h += `<button class="wide" data-act="strike" ${sReady && inRange ? "" : "disabled"}>Air strike<small>${!inRange ? "Out of range: it needs to be near your capital or an Airfield" : !sReady ? `Reloading, ${Math.ceil(S.tech.strikeAt - S.t)} s` : `Kills ${Math.round(TECH.strikeKill(lv) * 100)}% of its defenders. ${TECH.strike.gold} gold, ${TECH.strike.supplies} supplies`}</small></button>`;
    if (lv.nuke) {
      const N2 = TECH.nuke, ready = S.tech.nukeAt <= S.t, silver = Mastery.level(k) >= N2.silver;
      const why = isCapital(k) ? "Capitals can't be nuked" : !silver ? "You have to know this country to silver in the Atlas first" : !ready ? `Building the next warhead, ${Math.ceil(S.tech.nukeAt - S.t)} s` :
        S.gold < N2.gold || S.supplies < N2.supplies ? `Needs ${N2.gold} gold and ${N2.supplies} supplies` : "";
      h += `<button class="wide danger" data-act="nuke" ${why ? "disabled" : ""}>Nuke<small>${why || `Wipes it off the map for good. Type its name ${N2.names} times in ${N2.window} s. ${N2.gold} gold, ${N2.supplies} supplies`}</small></button>`;
    }
    return h + `</div>`;
  }
  function strikeAnswer(text) {
    const k = strike.k;
    strike = null;
    if (mine(k) || nukedAt(k) || !techLv().airstrike) return updatePanel();
    if (S.tech.strikeAt > S.t) return feedback("The bombers are still reloading.", "info");
    if (S.gold < TECH.strike.gold || S.supplies < TECH.strike.supplies) return feedback(`An air strike needs ${TECH.strike.gold} gold and ${TECH.strike.supplies} supplies.`, "bad");
    S.supplies -= TECH.strike.supplies; // the fuel is spent either way
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) { hud(true); return miss(k, res, "Wrong target: the bombers turned back. "); }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    S.gold -= TECH.strike.gold;
    S.tech.strikeAt = S.t + TECH.strikeCooldown(techLv());
    const b = battleAt(k), kill = TECH.strikeKill(techLv());
    let killed;
    if (b) { const side = b.att === "p" ? "d" : "a", before = b[side]; killed = Math.max(TECH.strike.minKill, Math.round(b[side] * kill)); b[side] = Math.max(0.5, b[side] - killed); if (side === "d") battleGuard(b, before); }
    else { // a capital's guard is hit with its garrison, in proportion
      const g = garOf(k), o = capitalOwner(k), gd = guardAt(k), all = g + gd;
      killed = Math.min(Math.floor(all), Math.max(TECH.strike.minKill, Math.round(all * kill)));
      S.gar[k] = g - (all ? (killed * g) / all : 0);
      if (gd) S.guard[o] = gd - (killed * gd) / all;
    }
    snd("raid");
    map.alarm(XY(k), "AIR STRIKE", 2500, { below: true });
    log(`Air strike on ${theName(k)}: about ${killed} of its troops are gone.`, "ok");
    feedback(`Air strike on ${theName(k)}: about ${killed} of its troops are gone. Attack while they're weak.${res.typo ? " (Spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    paint(); hud(true); updatePanel(); save();
  }
  function startNuke(k) {
    if (!k || mine(k) || nukedAt(k) || isCapital(k) || !techLv().nuke || S.tech.nukeAt > S.t || Mastery.level(k) < TECH.nuke.silver) return updatePanel();
    nukeRun = { k, n: 0, until: S.t + TECH.nuke.window };
    strike = null;
    snd("raid");
    feedback(`Launch codes: type this country's name ${TECH.nuke.names} times in ${TECH.nuke.window} seconds.`, "bad");
    updatePanel(); focusInput();
  }
  function nukeAnswer(text) {
    const run = nukeRun;
    if (S.t > run.until) { nukeRun = null; return feedback("Out of time. The launch was called off.", "bad"); }
    const res = Answer.check(INDEX, text, run.k);
    if (!res.ok) { snd("wrong"); return feedback(`Not that one. ${run.n} of ${TECH.nuke.names}.`, "bad"); }
    run.n++;
    if (run.n < TECH.nuke.names) { snd("claim"); updatePanel(); return feedback(`${run.n} of ${TECH.nuke.names}.`, "ok"); }
    nukeRun = null;
    if (S.gold < TECH.nuke.gold || S.supplies < TECH.nuke.supplies) return feedback(`The warhead needs ${TECH.nuke.gold} gold and ${TECH.nuke.supplies} supplies.`, "bad");
    detonate(run.k);
  }
  function detonate(k) {
    const o = S.owner[k], name = COUNTRIES[k].name;
    Mastery.record(k, true, false);
    S.gold -= TECH.nuke.gold; S.supplies -= TECH.nuke.supplies;
    S.tech.nukeAt = S.t + TECH.nuke.cooldown;
    S.nuked[k] = true;
    delete S.owner[k]; delete S.fac[k]; S.gar[k] = 0; note(k);
    wonderNuked(k);
    const lost = S.armies.filter((a) => a.to === k);
    S.armies = S.armies.filter((a) => a.to !== k);
    S.battles = S.battles.filter((b) => b.country !== k);
    for (const r of S.rivals) checkRivalAlive(r.id);
    if (sel && sel.key === k) sel = null;
    if (order && order.key === k) order = null;
    snd("lost");
    map.alarm(XY(k), "NUKED", 8000, { below: true });
    if (window.Cinema) window.Cinema.strike({ shape: map.shape(k) }); // the bomber, the drop and the cloud (src/cinema.js)
    log(`${name} was wiped off the map.${lost.length ? ` ${lost.length} ${lost.length === 1 ? "army" : "armies"} heading there went with it.` : ""}`, "bad");
    feedback(`${name} is gone. Nobody can live there now.${o && o !== "p" ? ` ${rivalName(o)} lost it.` : ""}`, "bad");
    warSync(); paint(); hud(true); updatePanel(); save();
    checkWin();
  }

  // ---------- battle plans and supply lines (World War; rules in src/data/plans.js) ----------
  // order.plan: the plan being set up on the attack panel, { kind: "waves", waves } or { kind: "combined", arms:
  // { land|sea|air: source key, "" left out, or unset for the best one } }. S.planRun: a plan being ordered, one
  // typed name per group: { id, key, kind, groups: [[{ k, route, n }]], i (next group), arr (first landing), dist
  // (supply line length), until }. S.lines: "owner>target" -> { owner, to, base, path, dist, cut, out, clock }.
  // S.raids: [{ k, by, until }]. Rivals leave each other alone, so only your land cuts their lines and theirs yours.
  const PL = window.PLANS;
  let raid = null; // { k }: a raid on a supply line waiting for the country's name
  const lineKey = (o, to) => o + ">" + to;
  const hostileTo = (o) => (k) => { const h = S.owner[k]; return !!h && h !== o && (o === "p" || h === "p"); };
  const raidedFor = (o) => (k) => (S.raids || []).some((r) => r.k === k && r.until > S.t && r.by !== o && (o === "p" || r.by === "p"));
  function lineGraph(o) {
    const sea = o === "p" ? (w) => !!S.charted[w] : (w) => camp.waters.has(w);
    return {
      owns: (k) => S.owner[k] === o,
      lands: () => Object.keys(S.owner).filter((k) => S.owner[k] === o && !nukedAt(k)),
      next: (k) => {
        const out = [...LAND[k]].filter((n) => camp.countries.has(n));
        for (const w of campCoasts(k)) if (sea(w)) for (const c of WATERS[w].coasts) if (c !== k && camp.countries.has(c)) out.push(c);
        return out;
      },
      ok: (k) => !nukedAt(k), hostile: hostileTo(o), depot: (k) => (o === "p" ? lvOf(k, "depot") : 0),
    };
  }
  const lineFor = (o, to) => PL.supplyLine(to, lineGraph(o));
  const lineOf = (o, to) => (S.lines || {})[lineKey(o, to)] || null;
  function planTick(dt) {
    S.lines = S.lines || {};
    S.raids = (S.raids || []).filter((r) => r.until > S.t);
    const want = new Map();
    for (const a of S.armies) if (S.owner[a.to] !== a.owner && !a.retreat) want.set(lineKey(a.owner, a.to), [a.owner, a.to]);
    for (const b of S.battles) want.set(lineKey(b.att, b.country), [b.att, b.country]);
    for (const id of Object.keys(S.lines)) if (!want.has(id)) delete S.lines[id];
    const share = 1 - PL.attrition.share;
    for (const [id, [o, to]] of want) {
      let l = S.lines[id];
      if (!l || !l.base || S.owner[l.base] !== o) { // new, or its home end was lost: find the nearest one again
        const f = lineFor(o, to);
        l = S.lines[id] = { owner: o, to, base: f ? f.base : null, path: f ? f.path : [to], dist: f ? f.dist : 0, cut: l ? l.cut : null, clock: l ? l.clock : 0 };
      }
      const why = l.base ? PL.cutWhy(l, hostileTo(o), raidedFor(o)) : "none";
      if (why && !l.cut && o === "p") cutAlert(l, why);
      l.cut = why;
      l.out = !!why || (o === "p" && S.supplies <= 0);
      if (!l.out) { l.clock = 0; continue; }
      l.clock += dt;
      while (l.clock >= PL.attrition.every) { // out of supply: 2% of the troops every 5 s
        l.clock -= PL.attrition.every;
        for (const a of S.armies) if (a.owner === o && a.to === to) a.n *= share;
        const b = battleAt(to);
        if (b && b.att === o) b.a *= share;
      }
    }
    for (const b of S.battles) {
      const l = lineOf(b.att, b.country);
      PL.apply(b, PL.mult(b, l && l.out));
      if (b.att === "p") S.supplies = Math.max(0, S.supplies - PL.trickle(b.a) * dt); // a battle eats supplies
    }
    const mineOut = Object.values(S.lines).some((l) => l.owner === "p");
    if (mineOut && S.supplies <= 0 && !S.dryWarned) {
      S.dryWarned = true;
      snd("raid");
      feedback(`Out of supplies: your armies away from your land lose ${PL.attrition.share * 100}% of their troops every ${PL.attrition.every} s and fight at ${PL.outPower}. Build a Factory.`, "bad");
    } else if (S.supplies > 1) S.dryWarned = false;
    const run = S.planRun;
    if (run && (S.t > run.until || mine(run.key) || nukedAt(run.key))) planCancel(mine(run.key) ? "The country is yours. The rest of the plan stays home." : "Too slow: the rest of the plan was called off.");
    for (const rv of S.rivals) if (rv.alive) rivalRaid(rv);
  }
  function cutAlert(l, why) {
    snd("raid");
    map.alarm(XY(l.to), "CUT OFF", 3000, { below: true });
    const msg = `Your army attacking ${placeWord(l.to)} is cut off${why === "raid" ? " by a raid" : why === "enemy" ? ": enemy land lies on its supply line" : ""}. ` +
      `It loses ${PL.attrition.share * 100}% of its troops every ${PL.attrition.every} s and fights at ${PL.outPower} until the line is open again.`;
    log(msg, "bad");
    feedback(msg, "bad");
  }
  // an army at its target, for the plan bookkeeping: waves that join, arms that land together
  function arrivePlan(a) {
    const b0 = battleAt(a.to), had = !!b0 && b0.att === a.owner, done = arrive(a);
    if (done && a.plan) PL.arrived(battleAt(a.to), a, had, S.t);
    return done;
  }
  // a rival raids one of your lines now and then: a country on it near its own land, named with its usual accuracy
  function rivalRaid(rv) {
    if (!awake(rv) || attackGap(rv) === Infinity) return;
    if (rv.nextRaid == null) rv.nextRaid = S.t + rand(...PL.aiRaid.every);
    if (S.t < rv.nextRaid) return;
    const home = rivalLands(rv.id), cands = new Set();
    for (const l of Object.values(S.lines || {})) {
      if (l.owner !== "p" || l.cut || !l.base) continue;
      for (const k of l.path) if (S.owner[k] !== rv.id && !nukedAt(k) && home.some((h) => gap(h, k) <= PL.raid.range)) cands.add(k);
    }
    if (!cands.size) { rv.nextRaid = S.t + rand(...PL.aiRaid.retry); return; }
    rv.nextRaid = S.t + rand(...PL.aiRaid.every);
    const k = pick([...cands]);
    if (!aiNames(rv, k)) return; // a wrong name: the raiders never found it
    S.raids.push({ k, by: rv.id, until: S.t + PL.raid.cut });
    log(`${rivalName(rv.id)} raided one of your supply lines.`, "bad");
  }
  // your raids: on a rival's country, or unclaimed land, that a rival's supply line runs through
  const raidLines = (k) => Object.values((S && S.lines) || {}).filter((l) => l.owner !== "p" && l.base && l.path.includes(k));
  function raidWhyNot(k) {
    if (!strikeRange(k)) return "Out of range: it needs to be near your capital or an Airfield";
    if ((S.raidAt || 0) > S.t) return `Raiders regrouping, ${Math.ceil(S.raidAt - S.t)} s`;
    if (S.gold < PL.raid.gold) return `Needs ${PL.raid.gold} gold`;
    return "";
  }
  function raidHTML(k) {
    if (mine(k) || !raidLines(k).length) return "";
    const why = raidWhyNot(k), cut = raidLines(k).every((l) => l.cut);
    return `<div class="weapons"><button class="wide" data-act="raid" ${why ? "disabled" : ""}>Raid the supply line<small>${why ||
      `A rival supply line runs through here${cut ? " (cut already)" : ""}. Cuts it for ${PL.raid.cut} s. ${PL.raid.gold} gold`}</small></button></div>`;
  }
  function raidAnswer(text) {
    const k = raid.k;
    raid = null;
    if (mine(k) || !raidLines(k).length) { updatePanel(); return feedback("No rival supply line runs through there now.", "info"); }
    const why = raidWhyNot(k);
    if (why) { updatePanel(); return feedback(why + ".", "bad"); }
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) { S.gold = Math.max(0, S.gold - PL.raid.miss); hud(true); updatePanel(); return miss(k, res, `Wrong place: the raiders turned back (-${PL.raid.miss} gold). `); }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    S.gold -= PL.raid.gold;
    S.raidAt = S.t + PL.raid.cooldown;
    S.raids.push({ k, by: "p", until: S.t + PL.raid.cut });
    const n = raidLines(k).length;
    planTick(0);
    snd("raid");
    map.alarm(XY(k), "RAID", 2500, { below: true });
    log(`You raided ${theName(k)}: ${n === 1 ? "a rival supply line is" : `${n} rival supply lines are`} cut for ${PL.raid.cut} s.`, "ok");
    feedback(`Raid on ${theName(k)}: ${n === 1 ? "a rival supply line is" : `${n} rival supply lines are`} cut for ${PL.raid.cut} s. Their armies on it lose troops and fight at ${PL.outPower}.${res.typo ? " (Spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    warSync(); paint(); hud(true); updatePanel(); save();
  }
  // the line under a battle or an incoming army, for the panel
  function lineNoteHTML(o, to) {
    const l = lineOf(o, to);
    if (!l) return "";
    if (o === "p") return l.out ? `<p class="sub warn">${l.cut ? "Cut off" : "Out of supplies"}: your army loses ${PL.attrition.share * 100}% every ${PL.attrition.every} s and fights at ${PL.outPower}.</p>` : "";
    return l.cut ? `<p class="sub">Their supply line is cut: they lose troops and fight at ${PL.outPower}.</p>` : "";
  }

  // ---- setting up a plan ----
  const ARM_WORD = { land: "Land", sea: "Sea", air: "Air" };
  // waves: each country of the order splits its share over the waves; wave i lands i x gap seconds after the first
  function planWaves(p) {
    const w = order.plan.waves, split = p.legs.map((l) => PL.waveSizes(l.n, w)), groups = [];
    for (let i = 0; i < w; i++) groups.push(p.legs.map((l, j) => ({ k: l.k, route: l.route, n: split[j][i] })).filter((l) => l.n >= 1));
    return { groups, secs: p.secs };
  }
  // combined: one group by land, one by sea, one by air, each from a different country (best first unless picked)
  function planArms(k) {
    const srcs = attackSources(k).filter((s) => !s.busy), picked = order.plan.arms || (order.plan.arms = {}), cands = {};
    const viaSecs = (s, via) => s.routes.find((r) => r.via === via).secs;
    for (const via of PL.combined.arms) cands[via] = srcs.filter((s) => s.routes.some((r) => r.via === via)).sort((a, b) => viaSecs(a, via) - viaSecs(b, via)); // nearest first
    // the most groups, then the earliest landing (they all land together, so the slowest sets it), then the most
    // troops: try every way to give each arm a different country, from the nearest few for each
    const opts = PL.combined.arms.map((via) => {
      const s = cands[via].find((x) => x.k === picked[via]);
      return picked[via] === "" ? [null] : s ? [s, null] : [...cands[via].slice(0, 4), null];
    });
    let best = null;
    const walk = (i, got) => {
      if (i === opts.length) {
        const n = got.filter(Boolean), slow = Math.max(0, ...got.map((s, j) => (s ? viaSecs(s, PL.combined.arms[j]) : 0)));
        const score = [n.length, -Math.round(slow), n.reduce((t, s) => t + s.g, 0)];
        if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && (score[1] > best.score[1] || (score[1] === best.score[1] && score[2] > best.score[2])))) best = { score, got: got.slice() };
        return;
      }
      for (const s of opts[i]) if (!s || !got.includes(s)) { got.push(s); walk(i + 1, got); got.pop(); }
    };
    walk(0, []);
    const arms = [];
    for (let i = 0; i < opts.length; i++) {
      const s = best.got[i], via = PL.combined.arms[i];
      if (!s) continue;
      const route = { ...s.routes.find((r) => r.via === via) };
      delete route.cap; // no airlift limit in a combined assault
      arms.push({ via, k: s.k, route, n: amountOf(s.g, order.amt) });
    }
    const groups = arms.filter((a) => a.n >= 1).sort((a, b) => b.route.secs - a.route.secs).map((a) => [{ k: a.k, route: a.route, n: a.n }]);
    return { arms, cands, groups, secs: groups.length ? Math.max(...groups.map((g) => g[0].route.secs)) : 0 };
  }
  const groupSum = (g) => g.reduce((t, l) => t + l.n, 0);
  const groupSup = (g, dist) => g.reduce((t, l) => t + WAR.sendSupplies(l.n, l.route.via), 0) + PL.lineCost(groupSum(g), dist);
  function planPaths() {
    if (!(S && S.war && order && order.plan && sel && sel.type === "country" && sel.key === order.key)) return null;
    const p = planAttack(order.key);
    if (!p.s) return null;
    return order.plan.kind === "waves" ? p.legs.map((l) => l.route.path) : planArms(order.key).arms.map((a) => a.route.path);
  }
  function planBoxHTML() {
    const kind = order.plan ? order.plan.kind : "none";
    return `<div class="war-plan-box"><div class="wo-h">Battle plan</div><div class="row war-via">` +
      [["none", "Normal attack"], ["waves", "Waves"], ["combined", "Combined assault"]].map(([id, label]) => `<button data-plankind="${id}" class="${kind === id ? "on" : ""}">${label}</button>`).join("") + `</div></div>`;
  }
  function planOrderHTML(k, p) {
    const owner = S.owner[k], dist = p.line ? p.line.dist : 0, defenders = owner ? scout(garOf(k), owner) + guardAt(k) : garOf(k); // a capital's guard fights too
    const boost = TECH.attackMult(techLv()) * spyBoost(owner) * SEASONS.attackMult(k, month());
    let h = "", count, total, groups, first;
    if (order.plan.kind === "waves") {
      const w = order.plan.waves;
      ({ groups } = planWaves(p));
      h += `<div class="row war-amt">${[2, 3, 4, 5].map((n) => `<button data-waves="${n}" class="${n === w ? "on" : ""}">${n} waves</button>`).join("")}</div>`;
      h += `<ul class="war-moves">${groups.map((g, i) => `<li>Wave ${i + 1}: ${groupSum(g)} troops, lands in ${secsWord(p.secs + i * PL.waves.gap)}, ${groupSup(g, dist)} supplies</li>`).join("")}</ul>`;
      h += `<p class="sub">Each wave that joins the battle adds ${PL.waves.boost * 100}% attack, up to ${PL.waves.maxBoost * 100}%, and the defenders can't rally until ${PL.waves.hold} s after the last one. ` +
        `Type the name once per wave, ${groups.length} times in all. A wrong name calls off the waves not yet ordered.</p>`;
      count = groups.length;
    } else {
      const c = planArms(k);
      groups = c.groups;
      for (const via of PL.combined.arms) {
        const arm = c.arms.find((a) => a.via === via), list = order.plan.armAll ? c.cands[via].slice() : c.cands[via].slice(0, 4);
        if (arm && !list.some((s) => s.k === arm.k)) list.push(c.cands[via].find((s) => s.k === arm.k));
        h += `<div class="row war-via arm-row"><span class="sub">${ARM_WORD[via]}</span>` + (list.length ? list.map((s) => `<button data-arm="${via}" data-armfrom="${s.k}" class="${arm && arm.k === s.k ? "on" : ""}">${myName(s.k)}<small>${Math.floor(s.g)} troops · ${secsWord(s.routes.find((r) => r.via === via).secs)}</small></button>`).join("") +
          `<button data-arm="${via}" data-armfrom="" class="${arm ? "" : "on"}">Leave out</button>` : `<small>${via === "land" ? "None of your countries borders it" : via === "sea" ? "Needs a Port on a charted sea it touches" : "Needs an Airfield in range"}</small>`) + `</div>`;
      }
      if (PL.combined.arms.some((via) => c.cands[via].length > 4)) h += `<button class="wide ghost src-all" data-act="arm-all">${order.plan.armAll ? "Show only the nearest" : "Show all your countries for each"}</button>`;
      if (groups.length < 2) return h + `<p class="sub warn">A combined assault needs at least two groups from different countries: by land, by sea and by air.</p>`;
      h += `<ul class="war-moves">${groups.map((g) => `<li>${ARM_WORD[g[0].route.via]}: ${g[0].n} troops from ${myName(g[0].k)}, ${groupSup(g, dist)} supplies</li>`).join("")}</ul>`;
      h += `<p class="sub">They all land together in ${secsWord(c.secs)}. Two groups landing within ${PL.combined.together} s of each other attack ${PL.combined.boost[2] * 100}% harder, all three ${PL.combined.boost[3] * 100}%. ` +
        `Type the name once per group, ${groups.length} times in all, the slowest first. A wrong name calls off the groups not yet ordered.</p>`;
      count = groups.length;
    }
    total = groups.reduce((t, g) => t + groupSum(g), 0);
    first = groups[0] || [];
    if (!total) return h + `<p class="sub warn">Not enough troops there. Wait for the garrisons to grow, or move troops in.</p>`;
    const vias = groups.flat().map((x) => x.route.via), land = TERRAIN.worstLanding(vias, holdsNext("p", k)); // a hard landing
    const fc = WAR.forecast(total, defenders, { aMorale: S.morale, dMorale: RIVAL_MORALE, aBoost: boost * PL.planBoost(order.plan.kind, count), dBoost: TERRAIN.defendMult(k), land, g: owner ? guardAt(k) : 0 });
    const word = !fc.win ? "Likely loss: send more troops." : fc.left >= total * 0.5 ? "Likely win." : "Close: a narrow win at best.";
    h += `<p class="sub${fc.win ? "" : " warn"}"><b>${word}</b> ${total} troops with the plan's +${Math.round((PL.planBoost(order.plan.kind, count) - 1) * 100)}%. ${WAR.breakNote}</p>` + landNoteHTML(k, vias, land);
    return h + `<p class="sub">Type the country's name to order the first ${order.plan.kind === "waves" ? "wave" : "group"} (${groupSum(first)} troops, ${groupSup(first, dist)} supplies).</p>`;
  }
  function planRunHTML() {
    const run = S.planRun, waves = run.kind === "waves";
    let h = `<div class="war-order"><div class="wo-h">Battle plan: ${waves ? "waves" : "combined assault"}</div><ul class="war-moves">`;
    run.groups.forEach((g, i) => {
      const a = S.armies.find((x) => x.plan && x.plan.id === run.id && x.plan.i === i);
      const what = waves ? `Wave ${i + 1}` : `${ARM_WORD[g[0].route.via]} from ${myName(g[0].k)}`;
      const state = i < run.i ? (a ? (a.arr > S.t ? `on its way, lands in ${secsWord(a.arr - S.t)}` : "waiting for a battle to end") : "landed") : i === run.i ? "type the name to order it" : "waiting for your order";
      h += `<li>${what}: ${groupSum(g)} troops, ${state}</li>`;
    });
    h += `</ul>`;
    const b = battleAt(run.key);
    if (b && b.att === "p" && PL.mult(b, false) > 1) h += `<p class="sub">Plan bonus in the battle: +${Math.round((PL.mult(b, false) - 1) * 100)}% attack.</p>`;
    return h + `<p class="sub">Type the name to order ${waves ? `wave ${run.i + 1}` : "the next group"} of ${run.groups.length}. Esc calls off the rest; the ones on their way still go.</p></div>`;
  }
  // the first name of a plan: as a normal order, then it sends the first group
  function planStart(k, text, p) {
    const kind = order.plan.kind, c = kind === "waves" ? planWaves(p) : planArms(k);
    if (kind === "combined" && c.groups.length < 2) return feedback("A combined assault needs at least two groups from different countries.", "bad");
    if (!c.groups.length || !groupSum(c.groups[0])) return feedback("Not enough troops for the first group.", "bad");
    const dist = p.line ? p.line.dist : 0, sup = groupSup(c.groups[0], dist);
    if (S.supplies < sup) return feedback(`Not enough supplies. The first ${kind === "waves" ? "wave" : "group"} needs ${sup}. Build a Factory, or wait.`, "bad");
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) { // a wrong name costs part of the first group, like a normal order
      const from = c.groups[0][0].k, lost = Math.min(Math.floor(garOf(from)), Math.max(1, Math.ceil(groupSum(c.groups[0]) * DIFF[S.diff].missPenalty)));
      S.gar[from] = garOf(from) - lost;
      hud(true);
      return miss(k, res, `Wrong orders: the plan never started (-${lost} troops). `);
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    if (!S.misses[k] && !S.scouted[k]) addMorale("right");
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    S.planRun = { id: "pl" + S.nextArmy++, key: k, kind, groups: c.groups, i: 0, arr: S.t + c.secs, dist, until: S.t + PL.window };
    order = null;
    planGo(res);
  }
  // send the next group of the plan
  function planGo(res) {
    const run = S.planRun, g = run.groups[run.i], waves = run.kind === "waves", N = run.groups.length;
    const word = waves ? `wave ${run.i + 1}` : `the ${VIA[g[0].route.via].replace("by ", "")} group`;
    const when = run.arr + (waves ? run.i * PL.waves.gap : 0);
    const legs = g.map((l) => ({ ...l, n: Math.min(l.n, Math.floor(garOf(l.k) - 1)) })).filter((l) => l.n >= 1 && mine(l.k) && !battleAt(l.k));
    if (!legs.length) return planCancel(`No troops left to send ${word}. The rest of the plan was called off.`);
    const sup = groupSup(legs, run.dist);
    if (S.supplies < sup) return planCancel(`Not enough supplies for ${word}: it needs ${sup}. The rest of the plan was called off.`);
    S.supplies -= sup;
    let land = 0;
    for (const l of legs) {
      const a = launchArmy("p", l.k, run.key, l.route, l.n, false, Math.max(S.t, when - l.route.secs));
      a.plan = { id: run.id, kind: run.kind, i: run.i };
      land = Math.max(land, a.arr);
    }
    run.i++;
    snd("launch");
    const n = groupSum(legs), typo = res && res.typo ? ` (Check the spelling: ${COUNTRIES[run.key].name})` : "";
    if (run.i >= N) { S.planRun = null; feedback(`${waves ? `Wave ${N}` : "The last group"} is on its way: ${n} troops, landing in ${secsWord(land - S.t)}. The whole plan is ordered.${typo}`, "ok"); }
    else feedback(`${waves ? `Wave ${run.i} of ${N}` : `Group ${run.i} of ${N}`} is on its way: ${n} troops, landing in ${secsWord(land - S.t)}. Type the name again to order ${waves ? `wave ${run.i + 1}` : "the next group"}.${typo}`, "ok");
    paint(); hud(true); updatePanel(); save();
  }
  function planNext(text) {
    const run = S.planRun, k = run.key, res = Answer.check(INDEX, text, k);
    if (!res.ok) {
      const left = run.groups.length - run.i, waves = run.kind === "waves";
      S.planRun = null;
      updatePanel();
      return miss(k, res, `Wrong name: the ${left === 1 ? (waves ? "wave" : "group") : `${left} ${waves ? "waves" : "groups"}`} not yet ordered ${left === 1 ? "was" : "were"} called off. The ones on their way still go. `);
    }
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    planGo(res);
  }
  function planCancel(msg) {
    S.planRun = null;
    feedback(msg, "info");
    updatePanel(); save();
  }
  function planPanelClick(d) {
    if (d.act === "raid") { raid = { k: sel.key }; strike = null; feedback("Name this country to send the raiders.", "info"); updatePanel(); focusInput(); return true; }
    if (!order) return false;
    if (d.plankind) {
      if (d.plankind === "none") order.plan = null;
      else if (!order.plan || order.plan.kind !== d.plankind) order.plan = { kind: d.plankind, waves: 3, arms: {} };
    } else if (d.waves && order.plan) order.plan.waves = Math.max(PL.waves.min, Math.min(PL.waves.max, Number(d.waves) || 3));
    else if (d.act === "arm-all" && order.plan) order.plan.armAll = !order.plan.armAll;
    else if (d.arm && order.plan) order.plan.arms[d.arm] = d.armfrom || "";
    else return false;
    paint(); updatePanel(); focusInput();
    return true;
  }

  // ---------- spies (rules in src/data/spies.js) ----------
  // Pay gold, then name up to three places around a rival's country, one at a time. All right: a spy ring on that
  // rival for a while (its numbers, its next move, and a 20% edge against it). Wrong: the spy is caught, the gold is
  // lost, and the rival comes for you sooner. S.spy = { ring: { rival: until }, caught: { rival: until } } (game seconds).
  let spyRun = null; // { k, owner, list: [places to name], i }: a spy at work
  const spyS = () => S.spy || (S.spy = { ring: {}, caught: {} });
  const spyLeft = (o) => (S && o ? Math.max(0, (spyS().ring[o] || 0) - S.t) : 0);
  const spyOn = (o) => !!o && o !== "p" && spyLeft(o) > 0;
  const spyCut = (o) => (spyOn(o) ? SPY.cut : 1);     // Classic: claims on its land cost less
  const spyBoost = (o) => (spyOn(o) ? SPY.boost : 1); // World War: your armies fight harder against it
  const scout = (n, o) => (spyOn(o) ? Math.round(n) : roughly(n)); // a rival's army: exact with a ring, a guess without
  const aboutN = (n, o) => (spyOn(o) ? `${Math.round(n)}` : `about ${roughly(n)}`);
  // your own country, named only where the game names your land anyway (never on the study map, where your own land goes unnamed)
  const ownWord = (k) => (ownUnnamed() ? "one of your countries" : COUNTRIES[k].name);
  function spyWhyNot(o) {
    const rv = rivalOf(o);
    if (!rv || !rv.alive) return "Nobody to spy on.";
    if (spyRun) return "Your other spy is still at work.";
    if (spyOn(o)) return `Your spy ring on ${rv.name} has ${mmss(spyLeft(o))} left.`;
    const wait = Math.ceil((spyS().caught[o] || 0) - S.t);
    if (wait > 0) return `${rv.name} caught your last spy. Try again in ${wait} s.`;
    if (S.gold < SPY.gold) return `Needs ${SPY.gold} gold.`;
    return null;
  }
  function spyPlaces(k) {
    const n = [...LAND[k]].filter((x) => camp.countries.has(x) && !nukedAt(x));
    const list = SPY.places(n, campCoasts(k), [...LAND[k], ...COAST[k]]);
    return list.length ? list : [k];
  }
  function startSpy(k) {
    const o = S.owner[k];
    if (!o || o === "p") return;
    if (event) return feedback("Deal with the alert first.", "bad");
    if (S.wonderRun) return feedback(`Finish the ${WD.get(S.wonderRun.key).name} first.`, "bad");
    const why = spyWhyNot(o);
    if (why) return feedback(why, "bad");
    S.gold -= SPY.gold;
    spyRun = { k, owner: o, list: spyPlaces(k), i: 0 };
    fest = null; bonus = false; strike = null; nukeRun = null;
    snd("launch");
    feedback(`Your spy is in ${rivalName(o)}'s land. Name each highlighted place around it. No hints: a wrong name gets the spy caught.`, "info");
    spyShow();
    hud(true); updatePanel(); focusInput();
  }
  // light up the place the spy has to name now, and bring it into view
  function spyShow() {
    paint();
    const at = spyRun && spyRun.list[spyRun.i];
    if (!at) return;
    if (WATERS[at]) map.ensureVisible(at, true);
    else { map.focusCountry(at, { pad: 3, minZoom: 1.5, maxZoom: 5 }); map.raise(at); }
  }
  function spyMark() {
    const at = spyRun && spyRun.list[spyRun.i];
    if (!at || mode !== "campaign") return;
    if (WATERS[at]) map.setWater(at, { "data-state": "target" }); else map.setCountry(at, { "data-state": "target" });
  }
  function spyPrompt() {
    const n = spyRun.list.length, at = spyRun.list[spyRun.i];
    return `<b>Spy in ${rivalName(spyRun.owner)}'s land:</b> name the highlighted ${WATERS[at] ? "water" : "neighbour"} (${spyRun.i + 1} of ${n}). Esc to call the spy home.`;
  }
  function spyAnswer(text) {
    const run = spyRun, o = run.owner, rv = rivalOf(o), at = run.list[run.i];
    if (S.owner[run.k] !== o || !rv || !rv.alive) { spyRun = null; paint(); updatePanel(); return feedback("The land changed hands. Your spy came home.", "info"); }
    const res = Answer.check(INDEX, text, at);
    Mastery.record(at, res.ok);
    if (!res.ok) {
      spyRun = null;
      S.stats.wrong++;
      spyS().caught[o] = S.t + SPY.caughtWait;
      const attacks = attackGap(rv) !== Infinity;
      if (attacks) rv.nextAttack = Math.min(rv.nextAttack, S.t + SPY.soonSecs * rand(0.6, 1)); // it comes for you soon
      snd("lost");
      map.ping(placeXY(at), PLACES[at].name, "reveal", 3500);
      log(`${rv.name} caught your spy. The ${SPY.gold} gold is lost${attacks ? ", and it's coming for you sooner" : ""}.`, "bad");
      feedback(`${wrongTyped(res)}It was ${PLACES[at].name}. ${rv.name} caught your spy and the ${SPY.gold} gold is lost.${attacks ? " Expect an attack soon." : ""} You can try again in ${SPY.caughtWait} s.`, "bad");
      paint(); hud(true); updatePanel(); save();
      return;
    }
    S.stats.right++;
    run.i++;
    const typo = res.typo ? ` (Spelling: ${PLACES[at].name})` : "";
    if (run.i < run.list.length) {
      snd("claim");
      feedback(`${PLACES[at].name}. Right.${typo} ${run.list.length - run.i} to go.`, "ok");
      spyShow(); updatePanel();
      return;
    }
    spyRun = null;
    spyS().ring[o] = S.t + SPY.ringSecs;
    delete spyS().caught[o];
    snd("held");
    log(`Your spy ring on ${rv.name} is running for ${mmss(SPY.ringSecs)}.`, "ok");
    feedback(`${PLACES[at].name}. Right.${typo} Your spy ring on ${rv.name} is running: click its land for the report. ${S.war ? "Your armies fight 20% harder against it" : "Claims on its land cost 20% less"} for ${mmss(SPY.ringSecs)}.`, "ok");
    paint(); hud(true); updatePanel(); save();
  }
  function spyStop() {
    spyRun = null;
    feedback(`Your spy came home. The ${SPY.gold} gold is spent.`, "info");
    paint(); updatePanel();
  }
  function spyTick() {
    for (const o in spyS().ring) {
      if (spyS().ring[o] > S.t) continue;
      delete spyS().ring[o];
      log(`Your spy ring on ${rivalName(o)} has ended.`);
      if (sel && S.owner[sel.key] === o) updatePanel();
    }
  }
  // Classic: the rival's next attack on you, worked out now so the spies can report it (rivalAttack keeps to it)
  function spyPlan(rv) {
    const P = aiOf(rv), name = rv.name;
    if (!awake(rv)) return `${name} is asleep for about ${Math.ceil(rv.wake - S.t)} s more.`;
    if (attackGap(rv) === Infinity) return `${name} isn't planning to attack you.`;
    if (myLands().length < (P.minLands ?? 4)) return `${name} won't attack until you hold ${P.minLands ?? 4} countries.`;
    const targets = rivalNeighbours(rv.id, (k) => mine(k) && k !== S.homeland && canTry(rv, k));
    if (!targets.length) return `${name} can't reach any of your land it knows yet.`;
    if (!targets.includes(rv.plan)) rv.plan = pickWeighted(rv, targets);
    const secs = Math.max(5, Math.round(Math.max(0, rv.nextAttack - S.t) / 5) * 5);
    return `${name} plans to attack ${ownWord(rv.plan)} in about ${secsWord(secs)}.`;
  }
  function spyReport(o) {
    const rv = rivalOf(o), P = aiOf(rv), D = DIFF[S.diff], lands = rivalLands(o);
    const out = [];
    if (S.war) {
      const held = lands.reduce((a, k) => a + (battleAt(k) && battleAt(k).def === o ? battleAt(k).d : garOf(k)), 0);
      const away = S.armies.filter((a) => a.owner === o), onWay = away.reduce((a, x) => a + x.n, 0);
      out.push(`It holds ${lands.length} ${lands.length === 1 ? "country" : "countries"} with ${Math.round(held)} troops in them.`);
      out.push(away.length ? `${away.length} ${away.length === 1 ? "army" : "armies"} on the move, ${Math.round(onWay)} troops in all.` : "No armies on the move.");
      const at = away.filter((a) => mine(a.to));
      if (at.length) out.push(`${at.length === 1 ? "One is" : at.length + " are"} heading for your land.`);
      else if (attackGap(rv) !== Infinity && awake(rv)) out.push(`It looks for a way to attack you again in about ${secsWord(Math.max(5, Math.round(Math.max(0, rv.nextAttack - S.t) / 5) * 5))}.`);
      out.push("You see its exact numbers, and your armies fight 20% harder against it.");
    } else {
      const plan = spyPlan(rv);
      out.push(plan);
      if (rv.plan && plan.includes(" plans ")) out.push(`<button class="wide" data-act="spy-show">Show where it plans to attack</button>`);
      out.push(`It holds ${lands.length} ${lands.length === 1 ? "country" : "countries"}, takes new land about every ${Math.round(D.rivalMove * P.speed)} s, and gets about ${Math.round((P.acc || 1) * 100)}% of the names it knows right.`);
      out.push("Claims on its land cost 20% less.");
    }
    return out.map((t) => (t.startsWith("<") ? t : `<p class="sub">${t}</p>`)).join("");
  }
  // the spy card on a rival's country: send one, the spy at work, or the ring's report
  function spyHTML(k) {
    const o = S.owner[k];
    if (!S.started || !o || o === "p" || !rivalOf(o)) return "";
    const name = rivalName(o), left = spyLeft(o);
    const h = `<div class="war-order"><div class="wo-h">Spies</div>`;
    if (spyRun && spyRun.owner === o) return h + `<p class="sub">Your spy is in ${name}'s land: ${spyRun.i} of ${spyRun.list.length} places named.</p><button class="wide" data-act="spy-stop">Call the spy home<small>The ${SPY.gold} gold is spent either way</small></button></div>`;
    if (left > 0) return h + `<div class="tech-busy"><span>Spy ring on ${name}: ${mmss(left)} left</span><i style="width:${(100 * left) / SPY.ringSecs}%"></i></div>` + spyReport(o) + `</div>`;
    const why = spyWhyNot(o);
    return h + `<button class="wide" data-act="spy" ${why ? "disabled" : ""}>Send a spy (${SPY.gold} gold)<small>${why || `Name up to ${SPY.names} places around this country, one at a time. All right: a spy ring on ${name} for ${mmss(SPY.ringSecs)}. One wrong: the spy is caught.`}</small></button></div>`;
  }
  ui.panel.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || mode !== "campaign" || !S || !sel) return;
    if (b.dataset.act === "spy") startSpy(sel.key);
    if (b.dataset.act === "spy-stop" && spyRun) spyStop();
    if (b.dataset.act === "spy-show") {
      const rv = rivalOf(S.owner[sel.key]), k = rv && rv.plan;
      if (k && mine(k)) { map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 }); map.raise(k); map.ping(map.centroid(k), "", "reveal", 2600); }
    }
  });

  // ---- rivals at war ----
  // instead of instant claims and invasion alerts, rivals build up garrisons and march on weaker neighbours
  function rivalTargets(k, rv) {
    const out = new Set(), sea = !rv || aiOf(rv).sea !== false;
    for (const n of LAND[k]) if (camp.countries.has(n)) out.add(n);
    if (sea) for (const w of campCoasts(k)) for (const c of WATERS[w].coasts) if (camp.countries.has(c)) out.add(c);
    out.delete(k);
    for (const n of [...out]) if (nukedAt(n)) out.delete(n);
    return out;
  }
  // send 55-75% of a strong country at a weaker neighbour: unclaimed land, or (hostile) yours
  function rivalSend(rv, hostile) {
    const D = DIFF[S.diff], P = aiOf(rv);
    if (!awake(rv)) return false;
    if (hostile && (attackGap(rv) === Infinity || myLands().length < Math.min(3, P.minLands ?? 3))) return false;
    const margin = P.margin ?? D.warMargin;
    let best = null;
    for (const k of rivalLands(rv.id)) {
      if (battleAt(k) || garOf(k) < 6) continue;
      const n = Math.floor(garOf(k) * rand(0.55, 0.75));
      for (const to of rivalTargets(k, rv)) {
        if (hostile ? !mine(to) : !!S.owner[to]) continue;
        if (!canTry(rv, to)) continue;
        if (battleAt(to) || S.armies.some((a) => a.owner === rv.id && a.to === to)) continue;
        const d = garOf(to) + guardAt(to); // your homeland's guard defends it too
        if (n < d) continue; // dug-in defenders: it can't win with fewer
        const route = WAR.routes(k, to, rivalCtx).find((r) => r.via === "land" || P.sea !== false);
        if (!route) continue;
        const fc = WAR.forecast(n, d, { fort: mine(to) ? lvOf(to, "fort") : 0, aMorale: RIVAL_MORALE, dMorale: mine(to) ? S.morale : RIVAL_MORALE, aBoost: SEASONS.attackMult(to, month()),
          dBoost: TERRAIN.defendMult(to), land: TERRAIN.landingFor(route.via, holdsNext(rv.id, to)) }); // terrain and hard landings too
        if (!fc.win || fc.left < n * margin) continue;
        const score = fc.left / n - route.secs / 120 + Math.log(preferOf(rv, to));
        if (!best || score > best.score) best = { k, to, route, n, score };
      }
    }
    if (best && !aiNames(rv, best.to)) return true; // it got the name wrong: the orders never went out
    if (best) launchArmy(rv.id, best.k, best.to, best.route, best.n);
    return !!best;
  }
  // nothing worth attacking: march troops from its strongest country to its weakest border (facing you, when hostile)
  function rivalShift(rv, hostile) {
    const lands = rivalLands(rv.id).filter((k) => !battleAt(k) && !S.armies.some((a) => a.owner === rv.id && a.to === k));
    if (!lands.length) return false;
    const src = lands.reduce((m, k) => (garOf(k) > garOf(m) ? k : m));
    if (garOf(src) < 12) return false;
    const faces = (k) => [...rivalTargets(k, rv)].some((n) => (hostile ? mine(n) : S.owner[n] !== rv.id));
    const tree = landTree(src, rv.id);
    const dst = lands.filter((k) => k !== src && tree.dist[k] != null && faces(k) && garOf(k) < garOf(src) / 2).sort((a, b) => garOf(a) - garOf(b))[0];
    if (!dst) return false;
    const keys = pathOf(tree, src, dst);
    launchArmy(rv.id, src, dst, { ...WAR.route("land", keys.map(XY), null, SEASONS.pathSpeed(keys, "land", month()) * TERRAIN.pathSpeed(keys)), keys }, Math.floor(garOf(src) * rand(0.5, 0.7)));
    return true;
  }
  function rivalWarTick(rv, D) {
    if (!awake(rv)) return;
    if (S.t >= rv.nextMove) {
      if (!rivalSend(rv, false)) rivalShift(rv, false);
      rv.nextMove = S.t + D.rivalMove * aiOf(rv).speed * rand(0.8, 1.25);
    }
    if (S.t >= rv.nextAttack) { // nothing to attack yet: look again sooner
      const gap = Math.min(600, attackGap(rv));
      const went = gap < 600 && (rivalSend(rv, true) || rivalShift(rv, true));
      rv.nextAttack = S.t + gap * (went ? rand(0.8, 1.25) : rand(0.3, 0.45));
    }
  }

  // ---- drawing, markers and the alert ----
  let warView = null, warShown = null, tickAt = performance.now();
  const warMarks = new Map(); // country -> { label, off }: INCOMING / BATTLE markers on your land
  const cssColor = (o) => getComputedStyle(document.body).getPropertyValue(o === "p" ? "--me" : "--" + o).trim() || null;
  // the other cutscenes (src/cinema-*.js). optional: skipped while another is playing, and never in a hidden tab
  function cine(name, args, optional = true) {
    const C = window.Cinema;
    if (!C || !C[name] || document.hidden || (optional && C.playing)) return Promise.resolve(false);
    return C[name](args).then(() => true);
  }
  // your capital fell to `who`: the flags change over and the lights go down across your land
  function capitalScene(k, who) {
    if (k !== S.homeland) return;
    cine("capitalFalls", { name: COUNTRIES[k].name, by: who ? rivalName(who) : "the rebels", mine: cssColor("p"), theirs: (who && cssColor(who)) || "#8a8a8a", map, keys: myLands().filter((x) => x !== k), capital: k }, false);
  }
  // a defence that fought to the last man (held with a handful left, or fell): at most one every 4 minutes
  let standShown = -1e9;
  function standScene(held, left, start) {
    if (performance.now() - standShown < 240e3) return;
    standShown = performance.now();
    cine("lastStand", { held, left, start });
  }
  // a disaster's alert: a short scene for the big storms, eruptions and tsunamis, each kind at most every 8 minutes
  const DIS_SCENES = ["hurricane", "typhoon", "cyclone", "volcano", "tsunami"], disShown = {};
  function disScene(type, k) {
    if (!DIS_SCENES.includes(type) || performance.now() - (disShown[type] || -1e9) < 480e3) return;
    disShown[type] = performance.now();
    cine("disaster", { type, shape: map.shape(k) });
  }
  // the clock armies move on: game time, plus the real time since the last tick so they glide between ticks
  function warNow() {
    if (!S) return 0;
    const live = mode === "campaign" && !S.paused && !S.over && !document.body.classList.contains("screen-open") && !document.body.classList.contains("cinema");
    return S.t + (live ? Math.min(0.25, (performance.now() - tickAt) / 1000) : 0);
  }
  function warSync() {
    if (!(mode === "campaign" && S && S.war && !S.over)) return warOff();
    $("#war-tag").hidden = false;
    if (!warView) warView = WarView(map, { color: cssColor, name: (o) => (o === "p" ? "You" : rivalName(o)), me: "p", now: warNow });
    warView.set(S.armies, S.battles.concat(S.clashes));
    warView.supply(Object.entries(S.lines || {}).filter(([, l]) => l.base).map(([id, l]) => ({ id, owner: l.owner, pts: l.path.map(XY), cut: !!l.cut })));
    const want = new Map();
    for (const a of S.armies) if (a.owner !== "p" && mine(a.to)) want.set(a.to, "INCOMING");
    for (const b of S.battles) if (b.def === "p" && mine(b.country)) want.set(b.country, "BATTLE");
    markAlarms(want);
  }
  function markAlarms(want) {
    for (const [k, m] of warMarks) if (want.get(k) !== m.label) { m.off(); warMarks.delete(k); }
    for (const [k, label] of want) if (!warMarks.has(k)) warMarks.set(k, { label, off: map.alarm(XY(k), label, 3600e3, { below: label === "BATTLE" }) });
  }
  function warOff() {
    if (warView) warView.clear();
    map.setShade("frost", []); map.setShade("wet", []); map.setMarks([]); // seasons and constructions
    map.setShade("occ", []); map.setShade("cut", []); // occupation and cut-off land
    $("#stat-date").hidden = true;
    markAlarms(new Map());
    if (warShown && !event) $("#alert").hidden = true;
    warShown = null;
    $("#war-tag").hidden = true;
  }
  function warFocus(k, close) {
    map.focusCountry(k, close ? { pad: 4, minZoom: 2.8, maxZoom: 4.5 } : { pad: 4, minZoom: 1.5, maxZoom: 4 });
    map.raise(k);
  }
  // the most urgent trouble: a battle on your land, else the next army heading for it
  function warThreat() {
    const bs = S.battles.filter((b) => b.def === "p" && mine(b.country));
    if (bs.length) { const b = bs[bs.length - 1]; return { kind: "battle", key: b.country, b, more: bs.length - 1 }; }
    const cs = S.clashes.filter((c) => clashSide(c));
    if (cs.length) return { kind: "clash", key: null, c: cs[0], more: cs.length - 1 };
    const as = S.armies.filter((a) => a.owner !== "p" && mine(a.to)).sort((x, y) => x.arr - y.arr);
    return as.length ? { kind: "incoming", key: as[0].to, a: as[0], more: as.length - 1 } : null;
  }
  function warAlert() {
    if (event) return; // unrest, storms and revolts use the alert box first
    const A = $("#alert"), t = mode === "campaign" && S && S.war ? warThreat() : null;
    if (!t) { if (warShown) { A.hidden = true; warShown = null; } return; }
    warShown = t;
    A.hidden = false;
    A.dataset.kind = t.kind;
    const more = t.more ? ` ${t.more} more after this.` : "";
    if (t.kind === "clash") {
      const c = t.c, s = clashSide(c), me = s === "a" ? c.a : c.d, them = s === "a" ? c.d : c.a;
      $("#alert-kind").textContent = `Clash: ${rivalName(s === "a" ? c.def : c.att)}`;
      $("#alert-text").textContent = `Your ${Math.round(me)} against their ${Math.round(them)}, out in the open. ` +
        (canRallyClash(c) ? `Name ${placeKind(c)} where they're fighting to rally your side.` : c[s + "Rally"] ? "Your side has rallied." : "No rally left.") + more + " Click here to see it.";
      $("#alert-bar").style.width = (100 * me) / Math.max(1, me + them) + "%";
    } else if (t.kind === "battle") {
      const b = t.b;
      $("#alert-kind").textContent = `Battle: ${rivalName(b.att)}`;
      $("#alert-text").textContent = (b.dRally ? `Your defenders are rallied: ${Math.round(b.d)} against ${Math.round(b.a)}. Move troops in to help.`
        : `${Math.round(b.d)} defenders against ${Math.round(b.a)}. Name the country under attack to rally them.`) + more + " Click here to see it.";
      $("#alert-bar").style.width = (100 * b.d) / Math.max(1, b.a + b.d) + "%";
    } else {
      const a = t.a;
      $("#alert-kind").textContent = `Incoming: ${rivalName(a.owner)}`;
      $("#alert-text").textContent = `${spyOn(a.owner) ? "" : "About "}${scout(a.n, a.owner)} troops ${VIA[a.via]}, arriving in ${secsWord(a.arr - S.t)}. Move troops in to hold the country.` + more + " Click here to see it.";
      $("#alert-bar").style.width = (100 * Math.max(0, a.arr - S.t)) / Math.max(0.1, a.arr - a.dep) + "%";
    }
  }

  // ---------- natural disasters (World War only; rules and hazards in src/data/disasters.js) ----------
  // S.disasters = { next: { owner: earliest game time of its next disaster }, hits: { country: record (DIS.hit) } }.
  // A disaster on your land queues an event ("disaster"): name the flashing country within 30 s. Too slow (or two
  // wrong names) and the damage is half as bad again; the country stays marked, and you name it from its panel later
  // before you can repair it. Rivals repair on their own after about a minute. Damage fades by itself over 5 minutes.
  const DIS = window.DIS;
  const disS = () => S.disasters || (S.disasters = { next: {}, hits: {} });
  const disAt = (k) => (S && S.war && S.disasters && S.disasters.hits[k]) || null;
  const damageMult = (k) => DIS.mult(disAt(k)); // 0-1: what a struck country still makes
  const disHidden = (k) => { const r = disAt(k); return !!r && r.o === "p" && !r.named; }; // its name is still the question
  const disMarks = () => (S && S.war && S.disasters ? Object.entries(S.disasters.hits).map(([k, r]) => ({ k, state: r.fix ? "fix" : r.o === "p" && !r.named ? (r.missed ? "missed" : "new") : "named" })) : []);
  const disFade = (r) => (r.peak ? (r.dmg * DIS.fadeSecs) / r.peak : 0); // seconds until it fades by itself
  // ---------- occupation and encirclement (World War; rules in src/data/occupation.js) ----------
  // S.occ: country -> OCC.occupy record (times in game seconds, S.t). S.cut: country -> { o, at, pt } for land cut off
  // from its owner's capital: yours over seas you've charted, every rival's over any sea of the campaign (none for a
  // rival that never sails). Worked out again whenever ownership, a capital or charting changes (cutDirty, set in note).
  // A record left behind by a change of hands is stale and counts for nothing.
  const OCC = window.OCC;
  function occRec(k) { const r = S && S.war && S.occ && S.occ[k]; return r && r.o === S.owner[k] ? r : null; }
  function occMult(k) { return OCC.mult(occRec(k), S.t); } // 0.25-1: what newly taken land makes
  function cutOff(k) { const c = S && S.war && S.cut && S.cut[k]; return !!c && c.o === S.owner[k]; }
  function cutMult(k) { return cutOff(k) ? OCC.cut.output : 1; } // half gold and supplies from cut-off land
  function occMin(k) { return OCC.minFor((window.COUNTRY_AREA || {})[k]); } // troops that keep the partisans quiet
  function partisansOn(k) { return OCC.active(occRec(k), garOf(k), occMin(k)); } // no troops train meanwhile
  function cutUpdate() {
    cutDirty = false;
    S.cut = S.cut || {};
    const want = {};
    for (const o of ["p", ...S.rivals.filter((r) => r.alive).map((r) => r.id)]) {
      const sails = o === "p" ? (w) => !!S.charted[w] : aiOf(rivalOf(o)).sea === false ? () => false : () => true;
      const g = { friendly: (k) => S.owner[k] === o, land: (k) => LAND[k], seas: (k) => campCoasts(k).filter(sails), coasts: (w) => WATERS[w].coasts };
      for (const k of OCC.cutOff(o === "p" ? myLands() : rivalLands(o), capitalKey(o), g)) want[k] = o;
    }
    const before = new Set(Object.keys(S.cut).filter((k) => S.cut[k].o === "p"));
    for (const k of Object.keys(S.cut)) if (want[k] !== S.cut[k].o) delete S.cut[k];
    for (const k in want) if (!S.cut[k]) S.cut[k] = { o: want[k], at: S.t, pt: S.t + OCC.pulse };
    // tell the player, never naming the country
    const cut = Object.keys(want).filter((k) => want[k] === "p" && !before.has(k));
    const back = capitalKey("p") ? [...before].filter((k) => mine(k) && want[k] !== "p") : [];
    if (cut.length) {
      snd("beep");
      logWhere(cut.length === 1 ? "One of your countries is cut off from your capital." : `${cut.length} of your countries are cut off from your capital.`, cut, "CUT OFF");
    }
    if (back.length) logWhere(back.length === 1 ? "One of your countries is reconnected to your capital." : `${back.length} of your countries are reconnected to your capital.`, back, "RECONNECTED", "ok");
    if (cut.length || back.length) { paint(); updatePanel(true); }
  }
  // every tick: occupations settle, partisans strike every 10 s, cut-off garrisons wear down
  function occTick() {
    if (cutDirty) cutUpdate();
    let changed = false;
    for (const k of Object.keys(S.occ || {})) {
      const r = occRec(k);
      if (!r || OCC.settled(r, S.t)) { delete S.occ[k]; changed = true; continue; }
      if (S.t < r.pt) continue;
      r.pt = Math.max(r.pt + OCC.pulse, S.t);
      if (battleAt(k)) continue; // its troops are in the fight
      const g = garOf(k), kill = OCC.partisans(g, occMin(k));
      if (!kill) continue;
      S.gar[k] = g - kill;
      if (S.gar[k] < 1) { occUprising(k); changed = true; if (S.over) return; }
    }
    for (const k of Object.keys(S.cut || {})) {
      const c = S.cut[k];
      if (!cutOff(k) || S.t < c.pt) continue;
      c.pt = Math.max(c.pt + OCC.pulse, S.t);
      if (!battleAt(k)) S.gar[k] = Math.max(0, garOf(k) - OCC.cutLoss(garOf(k)));
    }
    if (changed) { paint(); updatePanel(true); }
  }
  // the garrison of an occupied country is gone: it rises up and goes unclaimed, with its own defenders again
  function occUprising(k) {
    const o = S.owner[k];
    delete S.owner[k]; note(k);
    delete S.occ[k]; delete S.cut[k]; delete S.gar[k];
    if (o !== "p") { log(`Partisans rose up in land held by ${rivalName(o)}. It's unclaimed now.`); checkRivalAlive(o); return; }
    delete S.fac[k]; delete S.happy[k];
    if (S.builds) delete S.builds[k];
    if (moving && moving.from === k) moving = null;
    if (event && event.key === k) endEvent();
    S.stats.lost++; addMorale("revoltLost"); snd("police");
    map.alarm(placeXY(k), "UPRISING", 5000);
    logWhere("Partisans rose up in one of your countries. It's unclaimed now.", [k], "UPRISING");
    feedback("Partisans rose up in one of your countries and drove your troops out. It's unclaimed now.", "bad");
    hud(true);
    if (wiped()) lose();
  }
  function occPaint() { // a faint hatch on occupied land, a dashed red outline on cut-off land (everyone's)
    const on = mode === "campaign" && S && S.war && !S.over;
    map.setShade("occ", on ? Object.keys(S.occ || {}).filter((k) => occRec(k)) : []);
    map.setShade("cut", on ? Object.keys(S.cut || {}).filter(cutOff) : []);
  }
  function occHTML(k) {
    if (!S.war || !S.owner[k]) return "";
    const m = mine(k);
    const r = occRec(k);
    return (r ? OCC.occLine(OCC.mult(r, S.t), OCC.left(r, S.t), occMin(k), m ? garOf(k) : 0, m) : "") + (cutOff(k) ? OCC.cutLine(m) : "");
  }
  // a log line about your countries that doesn't name them, with a button that shows where they are
  function logWhere(text, keys, label, cls = "bad") {
    const d = document.createElement("div"), b = document.createElement("button");
    d.className = "entry where " + cls;
    d.append(text + " ");
    b.type = "button"; b.className = "where"; b.textContent = "Show where";
    b.addEventListener("click", () => {
      const ks = keys.filter((k) => map.countryKeys.includes(k));
      if (!ks.length) return;
      if (ks.length === 1) { map.focusCountry(ks[0], { pad: 4, minZoom: 1.5, maxZoom: 4 }); map.raise(ks[0]); }
      else map.fitBounds(map.boundsOf(ks), { pad: 1.6, maxZoom: 4 });
      for (const k of ks) map.alarm(placeXY(k), label, 4000);
    });
    d.append(b);
    ui.log.prepend(d);
    while (ui.log.children.length > 4) ui.log.lastChild.remove();
    setTimeout(() => d.classList.add("fade"), 14000);
    setTimeout(() => d.remove(), 15100);
  }
  // strike country k (held by o): damage, maybe dead soldiers and a wrecked building, and an alert if it's yours
  function disStrike(o, k, type, sev) {
    const D = disS(), T = DIS.get(type);
    if (!T) return null;
    const r = (D.hits[k] = DIS.hit(o, type, sev || DIS.severity(type), S.t));
    D.next[o] = S.t + DIS.gapSecs;
    const share = DIS.killShare(type, r.sev), dead = share && !battleAt(k) ? Math.floor(garOf(k) * share) : 0;
    if (dead) S.gar[k] = garOf(k) - dead;
    let wrecked = null;
    if (o === "p" && Math.random() < DIS.wreckChance(type, r.sev)) { // rivals have no buildings to lose
      const built = Object.keys(facOf(k)).filter((t) => t !== "port" && lvOf(k, t) > 0);
      if (built.length) {
        wrecked = pick(built);
        const l = lvOf(k, wrecked) - 1;
        S.fac[k] = { ...facOf(k), [wrecked]: l };
        if (!l) delete S.fac[k][wrecked];
      }
    }
    if (o === "p") {
      log(`${T.a} hit one of your countries.${dead ? ` ${dead} soldiers died.` : ""}${wrecked ? ` Its ${FAC[wrecked].name} lost a level.` : ""}`, "bad");
      if (sel && sel.key === k) sel = null;
      queueEvent({ kind: "disaster", type: "country", key: k, dis: type });
    } else {
      r.wait = DIS.rivalRepairSecs * rand(0.8, 1.2);
      log(`${T.a} hit ${rivalName(o)}'s land.`);
    }
    paint(); updatePanel(); hud(true);
    return r;
  }
  function disNamed(k) {
    const r = disAt(k);
    if (r) r.named = true;
    paint(); updatePanel(); save();
  }
  function disTooSlow(prefix) {
    const k = event.key, r = disAt(k);
    snd("lost");
    if (r && !r.named) DIS.miss(r);
    feedback(`${prefix}The damage there is worse now: ${Math.round((r ? r.dmg : 0) * 100)}%. Click the marked country and name it to send help.`, "bad");
    endEvent();
  }
  // a struck country you didn't name in time: name it from its panel before help can be sent
  function disNameAnswer(k, text) {
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) return miss(k, res, "Help didn't go out. ");
    Mastery.record(k, true, S.hinted[k] || S.scouted[k]);
    S.stats.right++;
    if (!S.misses[k] && !S.scouted[k]) addMorale("right");
    delete S.misses[k]; delete S.scouted[k]; delete S.hinted[k];
    snd("claim");
    feedback(`${COUNTRIES[k].name}: help can go out now. Repair it from this panel, or let the damage fade.${res.typo ? " (Spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
    disNamed(k);
  }
  // where a repair's soldiers come from: the country itself, then the capital's spare troops (1 always stays)
  function disTroops(k, n) {
    const here = Math.floor(garOf(k));
    if (here >= n) return [[k, n]];
    const h = S.homeland, spare = h && h !== k && mine(h) && !battleAt(h) ? Math.floor(garOf(h)) - 1 : 0;
    return spare >= n - here ? [[k, here], [h, n - here]].filter((x) => x[1] > 0) : null;
  }
  const disCost = (k, r) => DIS.cost(r, (window.COUNTRY_AREA || {})[k]);
  function disWhyNot(k, c) {
    if (battleAt(k)) return "Not while this country is fighting.";
    if (S.gold < c.gold) return `Needs ${c.gold} gold.`;
    if (S.supplies < c.supplies) return `Needs ${c.supplies} supplies.`;
    if (!disTroops(k, c.troops)) return `Needs ${c.troops} troops here or spare in your capital.`;
    return "";
  }
  function disHTML(k) {
    const r = disAt(k);
    if (!r) return "";
    let h = `<div class="dis-card"><p class="sub warn"><b>${DIS.damageLine(r)}.</b>`;
    if (r.fix) return h + ` Repairs finish in ${secsWord(r.fix.t1 - S.t)}.</p></div>`;
    h += ` It fades by itself in about ${secsWord(disFade(r))}.</p>`;
    if (!r.named) return h + `<p class="sub">${event && event.key === k ? "Name the flashing country to send help." : `${r.missed ? "Help didn't go out in time. " : ""}Type this country's name to send help.`}</p></div>`;
    const c = disCost(k, r), why = disWhyNot(k, c), from = disTroops(k, c.troops);
    const where = from && from.length > 1 ? `${from[0][1]} from here and ${from[1][1]} from your capital` : "from here";
    return h + `<button class="wide" data-act="repair" ${why ? "disabled" : ""}>Repair: ${c.gold} gold, ${c.supplies} supplies, ${c.troops} troops` +
      `<small>${why || `Troops ${where}. The damage falls to nothing over ${DIS.repairSecs(r.dmg)} s.`}</small></button></div>`;
  }
  function disRepair(k) {
    const r = disAt(k);
    if (!r || !mine(k) || !r.named || r.fix) return;
    const c = disCost(k, r), why = disWhyNot(k, c);
    if (why) return feedback(why, "bad");
    S.gold -= c.gold;
    S.supplies = Math.max(0, S.supplies - c.supplies);
    for (const [x, n] of disTroops(k, c.troops)) S.gar[x] = garOf(x) - n;
    DIS.startFix(r, S.t);
    snd("launch");
    feedback(`Repairs have started. The damage falls to nothing over ${DIS.repairSecs(r.dmg)} s.`, "ok");
    paint(); hud(true); updatePanel(); save();
  }
  function disTick(dt) {
    const D = disS(), m = CAL.at(S.t).m;
    let changed = false;
    for (const k of Object.keys(D.hits)) {
      const r = D.hits[k];
      if (S.owner[k] !== r.o || nukedAt(k)) { delete D.hits[k]; changed = true; continue; } // the land changed hands
      // a game saved while the alert was up comes back without it: the country stays marked to be named later
      if (r.o === "p" && !r.named && !r.missed && !(event && event.key === k) && !S.queue.some((q) => q.key === k)) { r.missed = true; changed = true; }
      if (r.o !== "p" && !r.fix && S.t >= r.at + (r.wait || DIS.rivalRepairSecs)) { DIS.startFix(r, S.t); changed = true; }
      const was = !!r.fix;
      if (!DIS.step(r, S.t, dt)) {
        delete D.hits[k]; changed = true;
        if (r.o === "p") log(was ? `Repairs are finished in ${disHidden(k) ? "one of your countries" : ownWord(k)}.` : "The damage in one of your countries has faded.");
      }
    }
    if (changed) { paint(); updatePanel(true); }
    if (S.t < DIS.graceSecs) return; // nothing in the first 2 minutes
    for (const o of ["p", ...S.rivals.filter((rv) => rv.alive).map((rv) => rv.id)]) {
      if (S.t < (D.next[o] || 0)) continue;
      if (o === "p" && (Object.values(D.hits).some((r) => r.o === "p" && !r.named && !r.missed) || (event && event.kind === "disaster"))) continue; // one alert at a time
      const lands = (o === "p" ? myLands() : rivalLands(o)).filter((k) => !D.hits[k] && !nukedAt(k));
      if (!lands.length) continue;
      const w = lands.reduce((a, k) => a + DIS.weight(k, m), 0);
      if (Math.random() >= DIS.perSec(w) * dt) continue;
      const k = DIS.pickCountry(lands, m), type = k && DIS.pickType(k, m);
      if (type) disStrike(o, k, type);
    }
  }

  // ---------- regional wonders (rules in src/data/wonders.js) ----------
  // S.wonders: key -> { at, holder } once built (it belongs to the country `at`, so whoever holds that country gets
  // its bonus, rivals too), or { gone: true, at } once nuked. S.wonderCd: key -> game time it can be tried again.
  // S.wonderRun: the challenge under way, { key, at, order, i }: name every study-list country of the region in turn.
  // Rivals never build wonders. Of the bonuses, only the Sun Citadel's (troop training in World War) does anything for
  // a rival, since rivals have no gold, supplies, hints or research.
  const WD = window.WONDERS;
  const onStudyList = (k) => !window.STUDY_KEYS || window.STUDY_KEYS.has(k);
  const wonderSites = (key) => WD.sites(key, camp.countries, (k) => COUNTRIES[k].region, onStudyList);
  const wonderHere = (key) => !!S && !S.training && wonderSites(key).length > 0; // this campaign offers it
  const wonderAt = (key) => { const w = S && S.wonders && S.wonders[key]; return w && !w.gone ? w.at : null; };
  const heldWonders = (who = "p") => WD.list.filter((w) => { const at = wonderAt(w.key); return at && S.owner[at] === who; }).map((w) => w.key);
  const soloHints = () => DIFF[S.diff].hintMax > 0; // no hint tokens on Hard: the Great Library gives gold there
  const wfx = (who = "p") => WD.effects(S && S.wonders ? heldWonders(who) : [], { hints: !!S && soloHints() });
  const wondersBuilt = () => WD.list.filter((w) => wonderAt(w.key)).map((w) => ({ key: w.key, at: wonderAt(w.key) }));
  const wonderNow = () => (S && S.wonderRun ? S.wonderRun.order[S.wonderRun.i] : null); // the highlighted country
  const listWord = () => (window.MAPSET === "full" ? " on the study list" : "");
  const holderWord = (o) => (o === "p" ? "you" : o ? rivalName(o) : null);

  function wonderWhyNot(key, k) {
    const w = WD.get(key), sites = wonderSites(key), C = WD.cost;
    if (!w || !wonderHere(key)) return "There's no wonder to build here in this campaign.";
    if (S.wonders[key]) return S.wonders[key].gone ? `The ${w.name} was destroyed.` : `The ${w.name} is already built.`;
    if (S.wonderRun) return `Finish the ${WD.get(S.wonderRun.key).name} first.`;
    if (!mine(k) || !sites.includes(k)) return `Build it in one of your countries in ${REGION_NAME[w.region]}${listWord()}.`;
    const held = sites.filter(mine).length;
    if (held < w.need) return `Hold ${w.need} countries in ${REGION_NAME[w.region]}${listWord()} first. You hold ${held}.`;
    const cd = (S.wonderCd[key] || 0) - S.t;
    if (cd > 0) return `The builders are regrouping. Try again in ${Math.ceil(cd)} s.`;
    if (event || nukeRun || strike) return "Deal with the alert first.";
    if (S.gold < C.gold) return `Needs ${C.gold} gold.`;
    if (S.supplies < C.supplies) return `Needs ${C.supplies} supplies.`;
    return null;
  }
  // the card on your own country in a wonder's region
  function wonderCardHTML(k) {
    const w = COUNTRIES[k] && WD.ofRegion(COUNTRIES[k].region);
    if (!w || !wonderHere(w.key) || !onStudyList(k)) return "";
    const fx = WD.effectText(w.key, { war: S.war, hints: soloHints() });
    if (wonderAt(w.key) === k) return `<div class="facs wonders"><div class="fac built wonder"><b>${w.name}</b><small>${fx}.</small><span>Built here</span></div></div>`;
    if (S.wonders[w.key]) return wonderLineHTML(k);
    const run = S.wonderRun;
    if (run && run.key === w.key) return `<div class="facs wonders"><div class="fac wonder"><b>${w.name}</b><small>Under way: ${run.i} of ${run.order.length} named.</small><span></span></div></div>`;
    const sites = wonderSites(w.key), why = wonderWhyNot(w.key, k), C = WD.cost;
    return `<div class="facs wonders"><button class="fac wonder" data-wonder="${w.key}" ${why ? "disabled" : ""}><b>Wonder: ${w.name}</b><small>${fx}.</small>` +
      `<small>Needs ${w.need} of the ${sites.length} countries in ${REGION_NAME[w.region]}${listWord()} (you hold ${sites.filter(mine).length}). Then name all ${sites.length} in turn, with no hints. A wrong name ends it and loses half the cost.</small>` +
      `${why ? `<small class="why">${why}</small>` : ""}<span>${C.gold} gold<br>${C.supplies} supplies</span></button></div>`;
  }
  // the region's wonder, in the panel of any country there (never names the country it stands in: the map marks it)
  function wonderLineHTML(k) {
    const w = COUNTRIES[k] && WD.ofRegion(COUNTRIES[k].region);
    if (!w || !wonderHere(w.key)) return "";
    const s = S.wonders[w.key];
    let t;
    if (!s) t = S.wonderRun && S.wonderRun.key === w.key ? "you're building it" : "not built yet";
    else if (s.gone) t = "destroyed by a nuclear strike";
    else t = S.owner[s.at] ? `held by ${holderWord(S.owner[s.at])}. The marker on the map shows where` : "it stands in unclaimed land. The marker on the map shows where";
    return `<p class="sub wonder-line"><b>${w.name}</b>: ${t}.</p>`;
  }
  function wonderPrompt() {
    const r = S.wonderRun;
    return `<b>${WD.get(r.key).name}:</b> name the highlighted country (${r.i + 1} of ${r.order.length}). No hints. Esc twice to give up.`;
  }
  function startWonder(k, key) {
    if (spyRun) return feedback("Your spy is still at work. Finish that first.", "bad");
    const why = wonderWhyNot(key, k);
    if (why) return feedback(why, "bad");
    const w = WD.get(key), C = WD.cost;
    S.gold -= C.gold; S.supplies -= C.supplies;
    S.wonderRun = { key, at: k, order: shuffle(wonderSites(key)), i: 0 };
    fest = null; bonus = false; strike = null; sel = null; escAt = 0;
    snd("claim");
    const stage = $("#stage"), tall = stage.clientHeight > stage.clientWidth * 1.1;
    map.fitBounds(map.boundsOf(S.wonderRun.order), { pad: 0.08, maxZoom: 5, minZoom: tall ? 1.8 : 1 });
    log(`Building the ${w.name}.`);
    feedback(`Building the ${w.name}: name each highlighted country. One wrong name ends it.`, "info");
    paint(); hud(true); updatePanel(); save();
    focusInput();
  }
  function wonderAnswer(text) {
    const run = S.wonderRun, w = WD.get(run.key), k = run.order[run.i];
    const res = Answer.check(INDEX, text, k);
    if (!res.ok) {
      Mastery.record(k, false);
      S.stats.wrong++;
      map.ping(placeXY(k), COUNTRIES[k].name, "reveal", 4200);
      return wonderFail(`${wrongTyped(res)}It was ${theName(k)}. `);
    }
    Mastery.record(k, true, false);
    S.stats.right++;
    run.i++;
    if (run.i < run.order.length) {
      snd("claim");
      feedback(`${COUNTRIES[k].name}. ${run.i} of ${run.order.length}.`, "ok");
      paint(); updatePanel();
      return;
    }
    S.wonderRun = null;
    S.wonders[run.key] = { at: run.at, holder: S.owner[run.at] || null };
    snd("held");
    map.ping(map.centroid(run.at), w.name, "claim", 3000);
    log(`You built the ${w.name}.`, "ok");
    feedback(`The ${w.name} is built. ${WD.effectText(run.key, { war: S.war, hints: soloHints() })}.`, "ok");
    paint(); hud(true); updatePanel(); save();
  }
  // a wrong name or giving up: half the cost back, and a minute before the next try
  function wonderFail(prefix) {
    const run = S.wonderRun, w = WD.get(run.key), C = WD.cost;
    const back = { gold: Math.floor(C.gold * WD.keep), supplies: Math.floor(C.supplies * WD.keep) };
    S.wonderRun = null;
    S.gold += back.gold; S.supplies += back.supplies;
    S.wonderCd[run.key] = S.t + WD.retry;
    snd("lost");
    feedback(`${prefix}The ${w.name} wasn't built. ${back.gold} gold and ${back.supplies} supplies came back. Try again in ${WD.retry} s.`, "bad");
    paint(); hud(true); updatePanel(); save();
  }
  let escAt = 0;
  function wonderEsc() {
    if (performance.now() - escAt < 3000) { escAt = 0; return wonderFail("You gave up. "); }
    escAt = performance.now();
    feedback(`Press Esc again to give up the ${WD.get(S.wonderRun.key).name}. You'd lose half the cost.`, "info");
  }
  function wonderNuked(k) {
    for (const w of WD.list) {
      if (wonderAt(w.key) !== k) continue;
      S.wonders[w.key] = { gone: true, at: k };
      log(`The ${w.name} was destroyed.`, "bad");
    }
  }
  function wonderTick(dt) {
    const run = S.wonderRun;
    if (run && !mine(run.at)) { // the country it was going up in was lost: the builders fled, and the cost comes back
      S.wonderRun = null;
      S.gold += WD.cost.gold; S.supplies += WD.cost.supplies;
      feedback(`You lost the country the ${WD.get(run.key).name} was going up in. The work stopped and the cost came back.`, "bad");
      paint(); updatePanel();
    }
    // a wonder changes hands with its country
    for (const w of WD.list) {
      const s = S.wonders[w.key];
      if (!s || s.gone) continue;
      const o = S.owner[s.at] || null;
      if (o === (s.holder || null)) continue;
      s.holder = o;
      log(o === "p" ? `You hold the ${w.name} now.` : o ? `${rivalName(o)} holds the ${w.name} now.` : `The ${w.name} stands in unclaimed land now.`, o === "p" ? "ok" : "bad");
    }
    // the Great Library's hint tokens
    const every = wfx().hintEvery, D = DIFF[S.diff];
    if (every) {
      S.libClock = (S.libClock || 0) + dt;
      if (S.libClock >= every) { S.libClock -= every; if (S.hints < D.hintMax) { S.hints++; log(`The ${WD.get("library").name} sent you a hint token.`); } }
    }
  }


  // ---------- asteroids and the sea creature (World War; rules in src/data/disasters.js) ----------
  // S.asteroid = { due }: game time the next one can come. Planetary Defense (src/data/tech.js) shoots it down;
  // otherwise it hits 1 to 3 countries anywhere: an "impact" disaster on owned land (yours: name it to send help).
  function asteroidTick(dt) {
    const A = S.asteroid || (S.asteroid = { due: S.t + DIS.asteroid.firstSecs() });
    if (S.t < A.due || event || Math.random() >= DIS.asteroid.perSec() * dt) return;
    asteroidFall();
  }
  function asteroidFall() {
    S.asteroid = { due: S.t + DIS.asteroid.gapSecs() };
    if (techLv().defense) {
      log("An asteroid was heading for Earth. Your Planetary Defense shot it down.", "ok");
      cine("asteroid", { intercepted: true }, false);
      return;
    }
    const sites = DIS.asteroid.sites([...camp.countries].filter((k) => !nukedAt(k) && !battleAt(k)));
    log(`An asteroid hit Earth. ${sites.length === 1 ? "One country was" : `${sites.length} countries were`} struck.${S.tech && !techLv().defense ? " Planetary Defense research would stop the next one." : ""}`, "bad");
    for (const k of sites) {
      const o = S.owner[k];
      if (o) disStrike(o, k, "impact");
      else S.gar[k] = Math.floor(garOf(k) * 0.5);
      map.ping(placeXY(k), "", "reveal", 3000);
    }
    cine("asteroid", { intercepted: false, map, keys: sites }, false);
  }
  // S.creature = { due, on: the water it's in or null }. While it's up, the coasts around it bleed troops.
  const creatureCoasts = (w) => WATERS[w].coasts.filter((k) => camp.countries.has(k) && S.owner[k] && !battleAt(k));
  function creatureTick(dt) {
    const C = S.creature || (S.creature = { due: S.t + DIS.creature.firstSecs(), on: null });
    if (C.on) {
      if (!event || event.kind !== "creature") { if (!S.queue.some((q) => q.kind === "creature")) C.on = null; return; } // waiting in the queue: no harm yet
      for (const k of creatureCoasts(C.on)) S.gar[k] = garOf(k) * (1 - DIS.creature.bleed * dt);
      return;
    }
    if (S.t < C.due || event || Math.random() >= DIS.creature.perSec() * dt) return;
    creatureRise();
  }
  function creatureRise() {
    const C = S.creature || (S.creature = { on: null });
    const ws = [...camp.waters].filter((w) => WATERS[w].coasts.some((c) => mine(c)));
    if (!ws.length) return;
    C.on = pick(ws); C.due = S.t + DIS.creature.gapSecs();
    log("Something huge is moving under the sea.", "bad");
    queueEvent({ kind: "creature", type: "water", key: C.on });
  }
  function creatureGone() { if (S.creature) S.creature.on = null; }
  // not named in time: it smashes every coast on that water (troops, and a building a level down on yours) and sinks
  function creatureSmash(prefix) {
    const w = event.key;
    snd("lost");
    map.ping(placeXY(w), PLACES[w].name, "reveal", 4500);
    let mineHit = 0;
    for (const k of creatureCoasts(w)) {
      S.gar[k] = Math.floor(garOf(k) * (1 - DIS.creature.smash));
      if (mine(k)) {
        mineHit++;
        const built = Object.keys(facOf(k)).filter((t) => lvOf(k, t) > 0);
        const t = built.includes("port") ? "port" : built.length ? pick(built) : null;
        if (t) { const l = lvOf(k, t) - 1; S.fac[k] = { ...facOf(k), [t]: l }; if (!l) delete S.fac[k][t]; }
      }
    }
    creatureGone();
    feedback(`${prefix}It was ${theName(w)}. The creature smashed ${mineHit === 1 ? "one of your coasts" : `${mineHit} of your coasts`} and sank again.`, "bad");
    endEvent();
  }

  // ---------- win / lose ----------
  function checkWin() {
    if ([...camp.countries].every((k) => mine(k) || nukedAt(k)) && [...camp.waters].every((w) => S.charted[w])) {
      S.over = true;
      store.del(SAVE_KEY);
      deselect(); updatePanel();
      // the credits: every place you named rolls past while the map fills with your colour
      const keys = [...camp.countries], names = [...keys.map((k) => COUNTRIES[k].name).sort(), ...[...camp.waters].map((w) => WATERS[w].name)];
      const end = () => endScreen(true);
      if (window.Cinema && window.Cinema.conquered && !document.hidden) { map.reset(); setTimeout(() => cine("conquered", { map, keys, names, color: cssColor("p"), title: "THE MAP IS YOURS" }, false).then(end), 400); }
      else end();
    }
  }
  // the secret research is done: the void ship takes you away and the world ends (you win)
  function voidEnding() {
    S.over = true; S.voidEnd = true;
    store.del(SAVE_KEY);
    log("A void ship came for you. The world is gone.", "ok");
    deselect(); updatePanel();
    const end = () => endScreen("void");
    if (window.Cinema && !document.hidden) { map.reset(); setTimeout(() => window.Cinema.voidship({}).then(end), 400); }
    else end();
  }
  // the other secret: your flag on the moon (you win)
  function moonEnding() {
    S.over = true; S.moonEnd = true;
    store.del(SAVE_KEY);
    log("Your flag is on the moon.", "ok");
    deselect(); updatePanel();
    const end = () => endScreen("moon");
    if (window.Cinema && window.Cinema.moonshot && !document.hidden) { map.reset(); setTimeout(() => window.Cinema.moonshot({ color: cssColor("p") }).then(end), 400); }
    else end();
  }
  function lose() {
    S.over = true;
    store.del(SAVE_KEY);
    endScreen(false);
  }
  function endScreen(won) {
    const st = S.stats, total = st.right + st.wrong;
    $("#end-title").textContent = won === "void" ? "A void ship took you away. The world is gone." : won === "moon" ? "Your flag is on the moon. You win." : won ? `${CAMPAIGNS[S.campaign].name}: the map is yours` : "Your empire has fallen";
    $("#end-body").innerHTML = `<dl class="endstats">
      <div><dt>Time</dt><dd>${mmss(S.t)}</dd></div>
      <div><dt>Names right</dt><dd>${total ? Math.round((100 * st.right) / total) : 0}%</dd></div>
      <div><dt>Countries claimed</dt><dd>${st.claimed}</dd></div>
      <div><dt>Waters charted</dt><dd>${st.charted}</dd></div>
      <div><dt>Invasions held</dt><dd>${st.defended}</dd></div>
      <div><dt>Lands lost</dt><dd>${st.lost}</dd></div></dl>`;
    lastRun = S.replay ? { rep: S.replay, t1: S.t, area: [...camp.countries], title: `Replay: ${CAMPAIGNS[S.campaign].name}, ${DIFF[S.diff].name}${S.war ? ", World War" : ""}` } : null;
    $("#end-btns").innerHTML = `<button class="primary" data-go="title">New campaign</button>${lastRun && window.Replay ? `<button data-go="replay">Watch the replay</button>` : ""}<button data-go="practice">Practice test</button><button class="ghost" data-go="atlas">Atlas</button>`;
    mode = "title";
    warOff();
    WD.clear(map);
    DIS.clear(map);
    show("scr-end");
  }

  // ---------- loop ----------
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    if (mode !== "campaign" || !S || S.over || S.paused || document.body.classList.contains("screen-open")) return;
    if (document.body.classList.contains("cinema")) return; // a cutscene stops the clock (src/cinema.js)
    if (!S.started) return;
    tickAt = now;
    step(dt);
  }, 200);
  // one tick of the campaign: dt game seconds
  // a new month: redraw the frost, and say so when a season turns (World War)
  let shownMonth = -1;
  function monthTick() {
    const m = month();
    if (m === shownMonth) return;
    const turned = shownMonth >= 0 && m % 3 === 2;
    shownMonth = m;
    paint(); updatePanel(true);
    if (!turned) return;
    const n = CAL.seasonWord(m), sth = SEASONS.halves(m).split(" / ")[1].replace(" S", "");
    log(`1 ${CAL.MONTHS[m]}: ${n} in the north, ${sth} in the south.${m === 11 ? " Hard winters slow armies and wear them down in the far north and the cold interiors." : m === 2 ? " The hard winters are over." : ""}`);
  }
  function step(dt) {
    S.t += dt;
    if (S.war) monthTick();
    const r = rates();
    S.gold += r.gold * dt;
    if (!S.war) S.troops += r.troops * dt;
    S.supplies = Math.max(0, Math.min(ECON.supplyCap, S.supplies + r.supplies * dt));
    if (S.war) { warTick(dt); if (S.over) return; }
    if (S.war) disTick(dt); // natural disasters
    S.morale += Math.sign(ECON.moraleRest - S.morale) * Math.min(Math.abs(ECON.moraleRest - S.morale), ECON.moraleDrift * dt);
    happyTick(dt, r);
    const D = DIFF[S.diff], offices = sumLv("office");
    if (D.hintMax && offices) {
      S.hintClock += dt * offices;
      if (S.hintClock >= D.officeEvery) { S.hintClock -= D.officeEvery; if (S.hints < D.hintMax) { S.hints++; log("Your Map Office drew up a new hint."); } }
    }
    wonderTick(dt);
    if (event) { if (S.t >= event.until) failEvent("Too slow. "); }
    else if (S.queue.length) {
      const ev = S.queue.shift();
      const still = ev.kind === "creature" ? S.creature && S.creature.on === ev.key : ev.type === "water" ? S.charted[ev.key] : ev.kind === "disaster" ? mine(ev.key) && disHidden(ev.key) : ev.kind === "revolt" ? mine(ev.key) && happyOf(ev.key) < ECON.revoltBelow : mine(ev.key);
      if (still) startEvent(ev);
    }
    spyTick();
    if (S.t >= S.nextReview) { scheduleReview(); S.nextReview = S.t + rand(...D.review); }
    for (const rv of S.rivals) {
      if (!rv.alive) continue;
      if (S.war) { rivalWarTick(rv, D); continue; }
      if (S.t >= rv.nextMove) { rivalMove(rv); rv.nextMove = S.t + D.rivalMove * aiOf(rv).speed * rand(0.8, 1.25); }
      if (S.t >= rv.nextAttack) { rivalAttack(rv); rv.nextAttack = S.t + Math.min(600, attackGap(rv)) * rand(0.8, 1.25); }
    }
    hud();
    if (Math.floor(S.t) % 10 === 0 && Math.floor(S.t - dt) % 10 !== 0) save();
  }

  function setPaused(p) {
    if (!S) return;
    S.paused = p;
    tickAt = performance.now(); // armies glide from here when the game resumes
    $("#paused-veil").hidden = !p;
    $("#btn-pause").textContent = p ? "Resume" : "Pause";
  }
  $("#btn-pause").addEventListener("click", () => mode === "campaign" && setPaused(!S.paused));
  $("#btn-resume").addEventListener("click", () => setPaused(false));
  document.addEventListener("visibilitychange", () => { if (document.hidden && mode === "campaign" && S && !S.over) { setPaused(true); save(); } });
  window.addEventListener("pagehide", () => save());

  function save() {
    if (!S || S.over || mode !== "campaign" || S.training) return;
    store.set(SAVE_KEY, { ...S, queue: [], paused: false, map: window.MAPSET });
  }
  function load() {
    const s = store.get(SAVE_KEY);
    if (!s || s.v !== 1 || s.over || !CAMPAIGNS[s.campaign] || !DIFF[s.diff]) return null;
    // saves from before supplies, morale and happiness
    if (typeof s.supplies !== "number") s.supplies = ECON.startSupplies;
    if (typeof s.morale !== "number") s.morale = ECON.moraleStart;
    s.happy = s.happy || {}; s.festCd = s.festCd || {}; s.revoltCd = s.revoltCd || {};
    for (const k in s.owner) if (s.owner[k] === "p" && s.happy[k] == null) s.happy[k] = ECON.happyStart;
    // saves from before World War are classic campaigns
    s.war = s.war === true;
    s.wonders = s.wonders || {}; s.wonderCd = s.wonderCd || {}; s.wonderRun = s.wonderRun || null;
    if (s.war) { s.gar = s.gar || {}; s.armies = s.armies || []; s.battles = s.battles || []; s.clashes = s.clashes || []; s.nextArmy = s.nextArmy || 1; s.tech = s.tech || newTech(); s.nuked = s.nuked || {}; s.builds = s.builds || {}; s.guard = s.guard || {}; s.lines = s.lines || {}; s.raids = s.raids || []; s.planRun = s.planRun || null; s.occ = s.occ || {}; s.cut = s.cut || {}; }
    return s;
  }

  // ---------- keyboard ----------
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("#scr-atlas").hidden) return closeAtlas();
      if (mode === "world") return WM().escKey ? WM().escKey() : WM().onEmpty();
      if (mode === "campaign") {
        if (S && S.wonderRun && !event) { wonderEsc(); return; }
        if (spyRun && !event) spyStop();
        else if (fest) { fest = null; updatePanel(); feedback("Festival called off.", "info"); }
        else if (nukeRun) { nukeRun = null; updatePanel(); feedback("Launch called off.", "info"); }
        else if (strike) { strike = null; updatePanel(); feedback("Air strike called off.", "info"); }
        else if (raid) { raid = null; updatePanel(); feedback("Raid called off.", "info"); }
        else if (S.war && S.planRun) planCancel("You called off the rest of the plan. The ones on their way still go.");
        else if (bonus) { bonus = false; updatePanel(); }
        else if (moving) { moving = null; updatePanel(); feedback("Move called off.", "info"); }
        else if (S.war && order && order.planning) { order.planning = false; updatePanel(); feedback("Route planning done.", "info"); }
        else deselect();
      }
    }
    // arrow keys move through menu lines and option rows
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && document.body.classList.contains("screen-open")) {
      const scr = $$(".screen").find((s) => !s.hidden);
      const btns = scr ? $$("button", scr).filter((b) => !b.hidden && b.offsetParent) : [];
      if (btns.length && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        const i = btns.indexOf(document.activeElement);
        btns[(i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length].focus();
      }
    }
    if (e.key === " " && document.activeElement !== ui.input && document.activeElement?.tagName !== "INPUT" && mode === "campaign" && !document.body.classList.contains("screen-open")) {
      e.preventDefault(); setPaused(!S.paused);
    }
  });

  // ---------- zoom controls & region jumps ----------
  $("#zoom").addEventListener("click", (e) => {
    const z = e.target.closest("button")?.dataset.z;
    if (z === "in") map.zoomBy(1.6);
    if (z === "out") map.zoomBy(1 / 1.6);
    if (z === "reset") map.reset();
    if (z === "sound") { window.Sound.toggle(); if (window.Sound.on) window.Sound.play("claim"); }
  });
  function showSound() {
    const b = $("#btn-sound"), on = !!(window.Sound && window.Sound.on);
    b.classList.toggle("off", !on);
    b.setAttribute("aria-pressed", String(on));
    b.title = `Sound effects: ${on ? "on" : "off"}`;
  }
  document.addEventListener("soundchange", showSound);
  showSound();
  function buildJump() {
    const regions = mode === "campaign" ? CAMPAIGNS[S.campaign].regions : ALL_REGIONS;
    const box = $("#jump");
    box.innerHTML = regions.length > 1 ? regions.map((r) => `<button data-r="${r}">${r === "americas" ? "Americas" : REGION_NAME[r]}</button>`).join("") : "";
  }
  $("#jump").addEventListener("click", (e) => {
    const r = e.target.closest("button")?.dataset.r;
    if (!r) return;
    const keys = Object.values(COUNTRIES).filter((c) => c.region === r && c.key !== "russia").map((c) => c.key);
    map.fitBounds(map.boundsOf(keys), { pad: 0.06, maxZoom: 6 });
  });

  // ---------- practice test ----------
  let practiceFilter = "all";
  function practiceItems(filter) {
    const cs = Object.values(COUNTRIES).filter((c) => onList(c.key)), ws = Object.values(WATERS);
    if (filter === "all") return [...cs, ...ws].map((p) => p.key);
    if (filter === "waters") return ws.map((p) => p.key);
    if (filter === "weak") {
      return [...cs, ...ws].map((p) => p.key)
        .sort((a, b) => Mastery.level(a) - Mastery.level(b) || Mastery.acc(a) - Mastery.acc(b) || Math.random() - 0.5)
        .slice(0, 20);
    }
    return cs.filter((c) => c.region === filter).map((c) => c.key);
  }
  function startPractice(keys) {
    if (mode === "campaign") save();
    mode = "practice";
    $("#players").hidden = true;
    event = null; bonus = false; fest = null; sel = null; clearTrouble(); warOff();
    $("#alert").hidden = true;
    $("#paused-veil").hidden = true;
    document.body.classList.add("practicing");
    show(null);
    ui.panel.hidden = true;
    ui.go.textContent = "Answer";
    ui.hint.hidden = true;
    ui.skip.hidden = false;
    P = { queue: shuffle([...keys]), idx: 0, right: [], wrong: [], wait: false };
    WD.clear(map);
    buildJump();
    for (const k of map.countryKeys) map.setCountry(k, { "data-state": "plain", "data-sel": false, "data-src": false, "data-flash": false, "data-fort": false, "data-mood": false });
    for (const w of window.WATER_ROWS) map.setWater(w.key, { "data-state": "plain", "data-sel": false, "data-flash": false });
    feedback("", "info");
    practiceShow();
  }
  function practiceShow() {
    const k = P.queue[P.idx];
    ui.prompt.innerHTML = `<b>Practice:</b> place ${P.idx + 1} of ${P.queue.length}, ${P.right.length} right so far. Name the highlighted ${WATERS[k] ? "body of water" : "country"}.`;
    if (WATERS[k]) { map.setWater(k, { "data-state": "target" }); map.focusPoint(map.waterPoint(k), k === "greatlakes" || k === "stlawrence" ? 5 : k === "persiangulf" || k === "redsea" || k === "blacksea" ? 4 : 2); }
    else { map.setCountry(k, { "data-state": "target" }); map.raise(k); map.focusCountry(k, { pad: 2.2, maxZoom: 6.5 }); }
    P.wait = false;
    focusInput();
  }
  function practiceAnswer(text, skipped) {
    if (!P || P.wait) return;
    const k = P.queue[P.idx];
    const res = skipped ? { ok: false } : Answer.check(INDEX, text, k);
    P.wait = true;
    Mastery.record(k, res.ok);
    const done = res.ok ? "ok" : "miss";
    if (WATERS[k]) map.setWater(k, { "data-state": "done-" + done }); else map.setCountry(k, { "data-state": "done-" + done });
    if (res.ok) {
      P.right.push(k);
      feedback(`Right: ${PLACES[k].name}.${res.typo ? " (Watch the spelling.)" : ""}`, "ok");
    } else {
      P.wrong.push(k);
      feedback(`${skipped ? "Skipped. " : wrongTyped(res)}It's ${PLACES[k].name}.`, "bad");
      map.ping(placeXY(k), PLACES[k].name, "reveal", 1800);
    }
    setTimeout(() => {
      P.idx++;
      if (P.idx >= P.queue.length) return practiceEnd();
      practiceShow();
    }, res.ok ? 650 : 1900);
  }
  ui.skip.addEventListener("click", () => mode === "practice" && practiceAnswer("", true));
  function practiceEnd() {
    const n = P.queue.length, r = P.right.length;
    $("#end-title").textContent = `Practice: ${r} of ${n} (${Math.round((100 * r) / n)}%)`;
    $("#end-body").innerHTML = P.wrong.length
      ? `<p class="sub">Missed:</p><ul class="missed">${P.wrong.map((k) => `<li>${PLACES[k].name}</li>`).join("")}</ul>`
      : `<p class="sub">Clean sheet.</p>`;
    const missed = P.wrong.slice();
    $("#end-btns").innerHTML = (missed.length ? `<button class="primary" data-go="retry">Retry the ${missed.length} I missed</button>` : "")
      + `<button data-go="practice">Practice menu</button><button class="ghost" data-go="title">Title</button>`;
    $("#end-btns").dataset.retry = JSON.stringify(missed);
    mode = "title";
    show("scr-end");
  }

  // ---------- atlas ----------
  let atlasMap = null;
  function openAtlas() {
    if (mode === "campaign" && event) return feedback("Deal with the alert first.", "bad");
    if (mode === "campaign" && S && !S.paused) setPaused(true);
    show("scr-atlas");
    if (!atlasMap) {
      atlasMap = WorldMap($("#atlas-map"), {
        hoverName: (k, w) => (k ? COUNTRIES[k]?.name : w ? WATERS[w].name : null),
        onCountry: (k) => atlasMap.ping(atlasMap.centroid(k), COUNTRIES[k].name, "reveal", 2000),
        onWater: (k) => atlasMap.ping(atlasMap.waterPoint(k), WATERS[k].name, "reveal", 2000),
      });
    }
    const counts = [0, 0, 0, 0];
    for (const k in PLACES) {
      if (!onList(k)) continue;
      const lv = Mastery.level(k);
      counts[lv]++;
      if (WATERS[k]) atlasMap.setWater(k, { "data-lv": lv }); else atlasMap.setCountry(k, { "data-lv": lv });
    }
    $("#atlas-sum").textContent = `${counts[3]} gold, ${counts[2]} silver, ${counts[1]} bronze, ${counts[0]} not yet learned, out of ${STUDY_COUNT} places. Hover or tap the map to see names.`;
    const groups = [...window.REGIONS.map((r) => [r.name, Object.values(COUNTRIES).filter((c) => c.region === r.key && onList(c.key))]), ["Bodies of water", Object.values(WATERS)]];
    $("#atlas-list").innerHTML = groups.map(([title, list]) => `<div class="agroup"><h4>${title}</h4>${list
      .slice().sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => { const r = Mastery.rec(p.key); return `<div class="arow"><span class="lv lv${Mastery.level(p.key)}"></span><span class="an">${p.name}</span><span class="aa">${r.c + r.m ? `${r.c}/${r.c + r.m}` : ""}</span></div>`; })
      .join("")}</div>`).join("");
  }
  function closeAtlas() {
    if (mode === "campaign" || mode === "world") show(null);
    else show(atlasReturn);
  }
  let atlasReturn = "scr-title";

  // ---------- title & screens ----------
  let pickC = "world", pickD = "normal";
  function choice(boxSel, attr, cb) {
    $(boxSel).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$(boxSel + " button").forEach((x) => x.classList.toggle("on", x === b));
      cb(b.dataset[attr]);
    });
  }
  choice("#pick-campaign", "c", (v) => (pickC = v));
  choice("#pick-diff", "d", (v) => (pickD = v));
  // rules: Classic or World War, remembered
  const RULES_NOTE = {
    classic: "Name a country next to your land to claim it at once.",
    war: "Troops live in your countries. Name a country to send an army there; it takes time to arrive, then fights a battle you can zoom in on.",
  };
  let pickR = store.get("nameclaim.rules") === "war" ? "war" : "classic";
  function showRules() {
    $$("#pick-rules button").forEach((x) => x.classList.toggle("on", x.dataset.w === pickR));
    const n = $("#rules-note"); if (n) n.textContent = RULES_NOTE[pickR];
  }
  if ($("#pick-rules")) { choice("#pick-rules", "w", (v) => { pickR = v; store.set("nameclaim.rules", v); showRules(); }); showRules(); }
  choice("#pick-practice", "p", (v) => (practiceFilter = v));

  function toTitle() {
    if (mode === "campaign") { save(); setPaused(true); }
    const s = (mode === "campaign" && S && !S.over) ? S : load();
    const cont = $("#btn-continue");
    cont.hidden = !s;
    if (s) $("#continue-info").textContent = `${CAMPAIGNS[s.campaign].name}, ${DIFF[s.diff].name}, ${s.war ? "World War" : "Classic"}, ${(n => n + (n === 1 ? " country" : " countries"))(Object.values(s.owner).filter((o) => o === "p").length)}, ${mmss(s.t)}`;
    mode = mode === "campaign" ? "campaign" : "title";
    atlasReturn = "scr-title";
    show("scr-title");
    if (WM()) WM().probe();
    setTimeout(() => { const f = $$("#main-menu button").find((b) => !b.hidden); if (f && !coarse) f.focus(); }, 0);
  }
  $("#btn-solo-open")?.addEventListener("click", () => show("scr-solo"));
  $("#btn-help-open")?.addEventListener("click", () => show("scr-help"));
  $("#btn-join-open").addEventListener("click", () => {
    if (mode === "campaign") { save(); setPaused(true); }
    WM().openJoin();
  });
  $("#btn-continue").addEventListener("click", () => {
    if (!(S && !S.over && mode === "campaign")) {
      const s = load(); if (!s) return;
      if ((s.map || "study") !== window.MAPSET) return switchMap(s.map || "study", { cont: true });
      S = s; setCamp();
    }
    startCampaignView();
    feedback(S.started ? "Welcome back." : "Choose your homeland.", "info");
  });
  $("#btn-new").addEventListener("click", () => { if (mode === "world") WM().leave(); newCampaign(pickC, pickD, pickR === "war"); });
  $("#btn-menu").addEventListener("click", () => {
    if (mode === "practice") { mode = "title"; document.body.classList.remove("practicing"); }
    if (mode === "world") WM().leave();
    toTitle();
  });
  $("#btn-practice").addEventListener("click", () => { atlasReturn = "scr-practice"; show("scr-practice"); });
  $("#btn-practice-go").addEventListener("click", () => {
    if (mode === "campaign") { save(); setPaused(true); mode = "title"; }
    if (mode === "world") WM().leave();
    startPractice(practiceItems(practiceFilter));
  });
  $("#btn-atlas").addEventListener("click", () => { atlasReturn = mode === "practice" ? null : "scr-title"; openAtlas(); });
  $("#btn-atlas2").addEventListener("click", () => { atlasReturn = "scr-title"; openAtlas(); });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-back]");
    if (b) {
      if (b.closest("#scr-atlas")) return closeAtlas();
      return toTitle();
    }
    const g = e.target.closest("[data-go]");
    if (!g) return;
    const go = g.dataset.go;
    if (go === "title") { S = mode === "campaign" ? S : S && !S.over ? S : null; mode = "title"; document.body.classList.remove("practicing"); toTitle(); }
    if (go === "practice") { document.body.classList.remove("practicing"); mode = "title"; show("scr-practice"); }
    if (go === "atlas") { atlasReturn = "scr-end"; openAtlas(); }
    if (go === "retry") startPractice(JSON.parse($("#end-btns").dataset.retry || "[]"));
    if (go === "replay" && lastRun && window.Replay) {
      window.Replay.open(lastRun.rep, { clock: "game", t1: lastRun.t1, area: lastRun.area, title: lastRun.title,
        note: lastRun.rep.t0 > 0 ? "This game was saved before replays were recorded, so it starts from when the game was loaded." : "" });
    }
  });

  // shared pieces for world.js (multiplayer)
  // The Empire list (src/empire.js): your countries and what each needs. A name stays hidden whenever the
  // country panel would hide it (it's the answer to something), and on the study map.
  (window.EmpireProviders = window.EmpireProviders || {}).campaign = {
    active: () => mode === "campaign" && !!S && S.started && !S.over,
    rows() {
      const K = window.EmpireKit, out = [];
      for (const k of myLands()) {
        const hidden = (event && event.key === k) || fest === k || (S.war && (threatened(k) || disHidden(k)));
        const flags = [], acts = [];
        if (event && event.key === k) flags.push({ lv: 3, t: `${event.kind === "disaster" ? "Disaster" : event.kind === "invasion" ? "Invasion" : event.kind === "revolt" ? "Revolt" : "Unrest"}: name it now` });
        if (S.war) {
          if (battleAt(k)) flags.push({ lv: 3, t: "Battle: name it to rally" });
          else if (S.armies.some((a) => a.to === k && a.owner !== "p")) flags.push({ lv: 3, t: "Enemy army on the way" });
          const d = disAt(k);
          if (d && d.o === "p" && !d.named) { if (!(event && event.key === k)) flags.push({ lv: 3, t: "Disaster: name it" }); }
          else if (d && damageMult(k) < 1) { flags.push({ lv: 2, t: `Damaged: ${Math.round((1 - damageMult(k)) * 100)}% less` }); if (!d.fix) acts.push({ a: "repair", label: "Repair" }); }
          if (partisansOn(k)) flags.push({ lv: 3, t: "Partisans: send troops" });
          else if (occRec(k)) flags.push({ lv: 1, t: `Occupied: ${Math.round(occMult(k) * 100)}% output` });
          if (cutOff(k)) flags.push({ lv: 3, t: "Cut off from your capital" });
          if (!battleAt(k) && garOf(k) < 5 && [...LAND[k]].some((n) => S.owner[n] && S.owner[n] !== "p")) flags.push({ lv: 2, t: "Few troops on a border" });
          if (S.builds[k]) flags.push({ lv: 1, t: `Building: ${FAC[S.builds[k].type] ? FAC[S.builds[k].type].name : "under way"}` });
        }
        const h = happyOf(k), m = K.mood(h, ECON.revoltBelow);
        if (m) flags.push(m);
        if (h < 50 && fest !== k && (S.festCd[k] || 0) <= S.t) acts.push({ a: "festival", label: "Festival" });
        // named even on the study map (it's your own list of your own land), but never while the name is an answer
        out.push({ k, named: !hidden && !S.wonderRun, capital: S.homeland === k, troops: S.war ? garOf(k) : null, rate: S.war && !battleAt(k) ? warGrowth(k) : 0, happy: h, flags, acts });
      }
      return out;
    },
    open(k) { if (mode !== "campaign" || !mine(k)) return; map.focusCountry(k, { pad: 2.2, maxZoom: 5 }); select("country", k); },
    act(k, a) { this.open(k); window.EmpireKit.press(a); },
    types: () => bulkTypes(),
    buildAll: (type, dry) => buildAll(type, dry),
    busy: () => !!event, // a timed "name the flashing place" alert
    // the Find box: any country or sea in this campaign, yours or not. Found this way, it counts as hinted.
    find(k) {
      if (WATERS[k]) { if (!camp.waters.has(k)) return `${WATERS[k].name} isn't part of this campaign.`; map.focusPoint(map.waterPoint(k), 3); select("water", k); }
      else { if (!camp.countries.has(k)) return `${COUNTRIES[k].name} isn't part of this campaign.`; map.focusCountry(k, { pad: 2.2, maxZoom: 5 }); select("country", k); }
      S.hinted[k] = true;
      return null;
    },
  };
  window.NC = {
    facCard, buildCard, logWhere,
    map, ui, feedback, log, show, Mastery, INDEX, PLACES, COUNTRIES, WATERS, LAND, COAST, ALL_REGIONS,
    theName, letterHint, placeXY, coarse, buildJump, toTitle, switchMap,
    get mode() { return mode; },
    setMode(m) {
      if (mode === "campaign" && S && !S.over) { save(); setPaused(true); }
      mode = m;
      fest = null;
      warOff(); // the shared world draws its own armies
      WD.clear(map); // and its own wonders
      DIS.clear(map); // and its own disaster marks
      for (const k of map.countryKeys) map.setCountry(k, { "data-mood": false });
      $("#alert").hidden = true;
      $("#paused-veil").hidden = true;
      document.body.classList.remove("practicing");
    },
    startTraining() {
      if (mode === "world") WM().leave();
      if (mode === "campaign" && S && !S.over) { save(); setPaused(true); }
      newCampaign("training", "easy");
      feedback("Training: follow the Simulation 00 box.", "info");
    },
    // study modes in src/study.js ("find"): the same clean slate the practice test starts from
    practiceItems,
    studyMode(m) {
      if (mode === "world") WM().leave();
      this.setMode(m);
      event = null; bonus = false; sel = null; clearTrouble();
      $("#players").hidden = true;
      ui.panel.hidden = true;
    },
    quitTraining() {
      if (!S || !S.training) return toTitle();
      S.over = true;
      event = null; fest = null; S.queue = []; clearTrouble();
      $("#alert").hidden = true;
      mode = "title";
      toTitle();
    },
  };

  // boot
  buildJump();
  for (const k of map.countryKeys) map.setCountry(k, { "data-state": "plain" });
  for (const w of window.WATER_ROWS) map.setWater(w.key, { "data-state": "plain" });
  let then = null;
  try { then = JSON.parse(sessionStorage.getItem("nameclaim.then") || "null"); sessionStorage.removeItem("nameclaim.then"); } catch { /* none */ }
  if (then) { // the page just reloaded into another map: skip the boot screen and do what was asked
    toTitle();
    const after = (fn) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn) : setTimeout(fn, 0));
    after(() => { // once the later scripts (tutorial.js, world.js) have run
      if (then.start) newCampaign(then.start[0], then.start[1], then.start[2]);
      else if (then.cont) $("#btn-continue").click();
      else if (then.training && window.Training) window.Training.start();
      else if (then.world && WM()) WM().openJoin(then.world);
    });
  } else if (window.SimFX) {
    const lands = Object.keys(PLACES).filter((k) => Mastery.level(k) >= 1).length;
    window.SimFX.boot(show, { known: lands, total: Object.keys(PLACES).length }).then(() => { toTitle(); window.Training && window.Training.offer(); });
  } else { toTitle(); window.Training && window.Training.offer(); }

  // test hook for automated checks (no effect on play)
  window.__nc = { asteroidFall: () => asteroidFall(), creatureRise: () => creatureRise(), get S() { return S; }, get sel() { return sel; }, get event() { return event; }, get fest() { return fest; }, get mode() { return mode; }, get spy() { return spyRun; }, PLACES, reach: (k) => S && reach(k), queueEvent: (ev) => queueEvent(ev), scheduleReview: () => scheduleReview(),
    // World War: the state, and ways to force things for testing
    get war() { return S && S.war ? { armies: S.armies, battles: S.battles, gar: S.gar, order, moving } : null; },
    garOf: (k) => garOf(k),
    guardOf: (o) => guardOf(o), guardCap: (o) => guardCap(o), // capital guards: "p" or a rival id
    sources: (k) => attackSources(k),
    // battle plans and supply lines: the state, and a raid by a rival on country k (skips its naming)
    get plans() { return S && S.war ? { lines: S.lines, raids: S.raids, run: S.planRun } : null; },
    rivalRaid(k, rival) { const rv = S.rivals.find((r) => r.id === rival) || S.rivals.find((r) => r.alive); if (rv) S.raids.push({ k, by: rv.id, until: S.t + PL.raid.cut }); return !!rv; },
    // send a rival army of n at country k (rival: "r0".."r3", default the first alive). It leaves from a rival country
    // with a route if there is one, else from the rival's capital straight overland; it doesn't come out of a garrison.
    rivalAttack(k, n = 20, rival, via) {
      if (!S || !S.war || !S.started) return null;
      const rv = S.rivals.find((r) => r.id === rival) || S.rivals.find((r) => r.alive) || S.rivals[0];
      if (!rv) return null;
      for (const from of rivalLands(rv.id)) { const r = WAR.routes(from, k, rivalCtx).find((x) => !via || x.via === via); if (r) return launchArmy(rv.id, from, k, r, n, true); }
      const from = rivalLands(rv.id)[0] || rv.start;
      return launchArmy(rv.id, from, k, WAR.route("land", [XY(from), XY(k)]), n, true);
    },
    // natural disasters: strike country k now (type from src/data/disasters.js, default one of its hazards this month)
    disaster(k, type, sev) { if (!S || !S.war || !S.owner[k]) return null; return disStrike(S.owner[k], k, type || DIS.pickType(k, CAL.at(S.t).m) || "flood", sev); },
    damageMult: (k) => damageMult(k),
    // occupation and encirclement (src/data/occupation.js)
    occMult: (k) => occMult(k), cutOff: (k) => cutOff(k), occMin: (k) => occMin(k), get occ() { return S && S.occ; }, get cut() { return S && S.cut; },
    // run the game forward by `secs` game seconds in 0.2 s ticks, as if unpaused
    advance(secs) { for (let t = 0; t < secs && S && !S.over; t += 0.2) step(0.2); },
    // World War seasons: jump the calendar to the 1st of month m (0 = January), this year or next. Only the date
    // moves (S.calOff); every timer stays where it was.
    setMonth(m) {
      if (!S) return null;
      S.calOff = SEASONS.jumpTo(calSecs(), m) - S.t;
      paint(); hud(true); updatePanel(); save();
      return CAL.at(calSecs()).label;
    },
    get date() { return S ? CAL.at(calSecs()) : null; },
    get builds() { return S && S.builds; },
  };
})();
