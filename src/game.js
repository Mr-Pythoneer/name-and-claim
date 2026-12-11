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
  const DIFF = {
    easy: { name: "Easy", startHints: 3, hintMax: 6, officeEvery: 80, review: [50, 70], reviewTime: 20, rivalMove: 34, rivalAttack: 100, revealAfter: 2, letterAfter: 1, missPenalty: 0.2 },
    normal: { name: "Normal", startHints: 1, hintMax: 4, officeEvery: 110, review: [38, 55], reviewTime: 14, rivalMove: 24, rivalAttack: 65, revealAfter: 2, letterAfter: 0, missPenalty: 0.35 },
    hard: { name: "Hard", startHints: 0, hintMax: 0, officeEvery: 0, review: [28, 40], reviewTime: 9, rivalMove: 16, rivalAttack: 45, revealAfter: 3, letterAfter: 0, missPenalty: 0.5 },
  };
  const FAC = {
    market: { name: "Market", cost: 25, desc: "+1.2 gold a second" },
    barracks: { name: "Barracks", cost: 25, desc: "+0.9 troops a second" },
    port: { name: "Port", cost: 30, desc: "Lets you chart the seas on this coast", coastal: true },
    fort: { name: "Fort", cost: 35, desc: "Saves this country from one rebellion or invasion" },
    office: { name: "Map Office", cost: 60, desc: "Makes a hint token every couple of minutes", hints: true },
    factory: { ...ECON.buildings.factory },
    plaza: { ...ECON.buildings.plaza },
  };
  const snd = (n) => window.Sound && window.Sound.play(n);
  const REVOLT_GAP = 60; // game seconds before the same country can revolt again
  const RIVALS = [
    { id: "r0", name: "Teal Empire" },
    { id: "r1", name: "Ochre Empire" },
    { id: "r2", name: "Slate Empire" },
    { id: "r3", name: "Rust Empire" },
  ];
  const rivalName = (id) => (RIVALS.find((r) => r.id === id) || {}).name || "A rival";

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
    onCountry: (k) => onCountryClick(k),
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
  let P = null; // practice state
  let camp = { countries: new Set(), waters: new Set() };

  function setCamp() {
    const c = CAMPAIGNS[S.campaign];
    camp = {
      countries: new Set(c.countries || Object.values(COUNTRIES).filter((x) => c.regions.includes(x.region)).map((x) => x.key)),
      waters: new Set(c.waters),
    };
  }

  function newCampaign(campaign, diff) {
    if (mapOf(campaign) !== window.MAPSET) return switchMap(mapOf(campaign), { start: [campaign, diff] });
    S = {
      v: 1, campaign, diff, t: 0, gold: 30, troops: 18, hints: DIFF[diff].startHints, hintClock: 0,
      owner: {}, fac: {}, charted: {}, rivals: [], misses: {}, cooldown: {}, scouted: {}, hinted: {},
      nextReview: 1e9, recent: [], queue: [], started: false, homeland: null, lakes: [], over: false, paused: false,
      supplies: ECON.startSupplies, morale: ECON.moraleStart, happy: {}, festCd: {}, revoltCd: {},
      stats: { right: 0, wrong: 0, claimed: 0, defended: 0, lost: 0, charted: 0 },
    };
    if (CAMPAIGNS[campaign].training) Object.assign(S, { training: true, gold: 60, troops: 40 });
    setCamp();
    startCampaignView();
    feedback("Choose your homeland. Click any lit country, then type its name.", "info");
  }

  function startCampaignView() {
    mode = "campaign";
    event = null; bonus = false; fest = null; sel = null; clearTrouble();
    document.body.classList.remove("practicing");
    show(null);
    ui.go.textContent = "Claim";
    ui.skip.hidden = true;
    ui.hint.hidden = DIFF[S.diff].hintMax === 0;
    $("#s-lands-t").textContent = "/" + camp.countries.size;
    $("#s-waters-t").textContent = "/" + camp.waters.size;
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
  const facOf = (k) => S.fac[k] || {};
  const lvOf = (k, type) => ECON.levelOf(facOf(k), type);
  const countFac = (type) => myLands().filter((k) => lvOf(k, type)).length;
  const sumLv = (type, fn = (l) => l) => myLands().reduce((a, k) => a + fn(lvOf(k, type)), 0);
  const chartedCount = () => Object.keys(S.charted).filter((w) => S.charted[w]).length;
  const campCoasts = (k) => COAST[k].filter((w) => camp.waters.has(w));

  function reach(key) {
    if (!camp.countries.has(key) || mine(key)) return null;
    if (!S.started) return "home";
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
    return Math.ceil(c * ECON.costMult(S.morale));
  }
  const supplyCost = (key) => (S.started ? ECON.claimSupplies(myLands().length, !!S.owner[key] && !mine(key)) : 0);
  const chartCost = () => 15 + 5 * chartedCount();
  // cost of the next level of a building in country k (level 1 = building it)
  // what a country is worth: its size, the campaign's seas it touches, its land neighbours (ECON.yieldOf)
  const geoOf = (k) => ({ area: (window.COUNTRY_AREA || {})[k], coasts: campCoasts(k).length, neighbours: [...LAND[k]].filter((n) => camp.countries.has(n)).length });
  let yieldCache = { camp: null, y: {} };
  function yieldOf(k) {
    if (yieldCache.camp !== camp) yieldCache = { camp, y: {} };
    return yieldCache.y[k] || (yieldCache.y[k] = ECON.yieldOf(geoOf(k)));
  }
  const facCost = (type, k) => { const l = k ? lvOf(k, type) : 0; return ECON.levelCost(FAC[type].cost, l, countFac(type) - (l ? 1 : 0)); };
  function facDesc(type, l) {
    if (type === "port") return FAC.port.desc;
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
      const m = ECON.incomeMult(happyOf(k)), f = facOf(k), y = yieldOf(k);
      gold += m * (y.gold + ECON.marketGold(ECON.levelOf(f, "market")));
      troops += m * (y.troops + ECON.barracksTroops(ECON.levelOf(f, "barracks")));
      land += m * y.supplies;
    }
    return { gold, troops, supplies: ECON.baseSupplies + land + sumLv("factory", ECON.factoryAt) - ECON.upkeep * lands.length };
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
  const happyTarget = (k, r) => ECON.target({ plaza: lvOf(k, "plaza"), hops: hopsTo(k), over: overCap(), short: isShort(r) });
  const festCost = () => ECON.festivalCost(myLands().length);
  function moodOf(k) {
    if (!mine(k)) return false;
    if (event && event.key === k && event.kind === "revolt") return "revolt";
    return happyOf(k) < 30 ? "angry" : false;
  }
  let moodShown = {};
  function happyTick(dt, r) {
    const over = overCap(), short = isShort(r), step = ECON.happyDrift * dt;
    for (const k of myLands()) {
      const h = happyOf(k);
      const t = ECON.target({ plaza: lvOf(k, "plaza"), hops: hopsTo(k), over, short });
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
    if (mode === "campaign") {
      moodShown = {};
      for (const k of map.countryKeys) {
        let st;
        if (!camp.countries.has(k)) st = "out";
        else if (mine(k)) st = "mine";
        else if (S.owner[k]) st = S.owner[k];
        else st = reach(k) ? "reach" : "neutral";
        if (S.owner[k] && S.owner[k] !== "p" && reach(k)) st += " reach";
        map.setCountry(k, {
          "data-state": st,
          "data-sel": sel && sel.type === "country" && sel.key === k,
          "data-flash": event && event.key === k ? event.kind : false,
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
    }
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
    $("#s-troops").textContent = fmt(S.troops);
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
    sel = { type, key };
    paint();
    updatePanel();
    focusInput();
  }
  const WM = () => window.WorldMode;
  function deselect() {
    if (mode === "world") return WM().onEmpty();
    if (mode !== "campaign") return;
    sel = null; bonus = false; fest = null;
    paint(); updatePanel();
  }
  function onCountryClick(k) {
    if (mode === "world") return WM().onCountry(k);
    if (mode === "practice") return;
    if (mode !== "campaign" || S.over) return;
    if (!camp.countries.has(k)) return onWildClick(true);
    select("country", k);
  }
  function onWaterClick(k) {
    if (mode === "world") return WM().onWater(k);
    if (mode !== "campaign" || S.over || !camp.waters.has(k)) return;
    select("water", k);
  }
  function onWildClick(listedElsewhere) {
    if (mode === "world") return WM().onWild();
    if (mode !== "campaign") return;
    sel = null; paint(); updatePanel();
    feedback(listedElsewhere ? "That country isn't part of this campaign." : "Wild land. It isn't on the study list, so nobody can claim it.", "info");
  }

  let panelSig = "";
  function updatePanel(soft) {
    if (mode !== "campaign") { ui.panel.hidden = true; return; }
    const promptText = currentPrompt();
    ui.prompt.innerHTML = promptText;
    if (!sel) { ui.panel.hidden = true; panelSig = ""; return; }
    const html = panelHTML();
    if (soft && html === panelSig) return;
    panelSig = html;
    ui.panel.innerHTML = html;
    ui.panel.hidden = false;
  }

  function currentPrompt() {
    if (event) return `<b>${event.kind === "invasion" ? "Invasion" : event.kind === "storm" ? "Storm" : event.kind === "revolt" ? "Revolt" : "Unrest"}:</b> name the flashing ${event.type === "water" ? "body of water" : "country"}.`;
    if (fest) return `<b>Festival:</b> name this country to hold it (${festCost()} gold). Esc to cancel.`;
    if (bonus) return `<b>Bonus:</b> name one of the five Great Lakes (${S.lakes.length} of 5 found). Esc to stop.`;
    if (!S.started) return sel ? "Type this country's name to make it your homeland." : "Choose your homeland: click any lit country.";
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
      const hidden = (event && event.key === k) || fest === k;
      const f = facOf(k);
      const coasts = campCoasts(k).length;
      let h = `<h3>${hidden ? "Your land" : COUNTRIES[k].name}${S.homeland === k ? ' <span class="tag">Homeland</span>' : ""}</h3>`;
      h += `<p class="sub">${hidden ? "" : ECON.yieldLine(geoOf(k), ECON.incomeMult(happyOf(k)))}</p>`;
      h += moodHTML(k) + `<div class="facs">`;
      for (const type in FAC) {
        const def = FAC[type];
        if (def.coastal && !coasts) continue;
        h += facCard(type, def.name, lvOf(k, type), facDesc, facCost(type, k), S.gold);
      }
      return h + "</div>";
    }
    const owner = S.owner[k];
    const how = reach(k);
    let h = `<h3>${owner ? `Held by the ${rivalName(owner)}` : S.started ? "Unclaimed land" : "Homeland?"}</h3>`;
    h += `<p class="sub">${ECON.yieldLine(geoOf(k))}</p>`;
    if (!S.started) return h + `<p class="sub">Found your empire here. You get a Barracks free, plus a Port if it's on the coast.</p>`;
    if (!how) return h + `<p class="sub">Out of reach.</p>`;
    h += `<p class="sub">Reachable by ${how}. Costs ${claimCost(k, how)} troops and ${supplyCost(k)} supplies.${owner ? " Rival lands cost double." : ""}</p>`;
    if (S.scouted[k]) h += `<p class="sub">Scouted. You've seen its name.</p>`;
    return h;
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
    if (b.dataset.build) build(sel.key, b.dataset.build);
    if (b.dataset.act === "festival" && sel) startFestival(sel.key);
    if (b.dataset.act === "lakes") { bonus = true; fest = null; updatePanel(); feedback("Name a Great Lake.", "info"); ui.input.focus(); }
  });

  function build(k, type) {
    if (!mine(k)) return;
    const l = lvOf(k, type), max = ECON.maxLevel[type] || 1;
    if (l >= max) return feedback(`That ${FAC[type].name} is already at its top level.`, "info");
    const cost = facCost(type, k);
    if (S.gold < cost) return feedback(`Not enough gold. ${l ? `Level ${l + 1}` : FAC[type].name} costs ${cost}.`, "bad");
    S.gold -= cost;
    S.fac[k] = { ...facOf(k), [type]: l + 1 };
    log(l ? `Upgraded the ${FAC[type].name} in ${COUNTRIES[k].name} to level ${l + 1}.` : `Built a ${FAC[type].name} in ${COUNTRIES[k].name}.`);
    paint(); hud(true); updatePanel();
    save();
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
    if (fest) return festAnswer(text);
    if (bonus) return lakeAnswer(text);
    if (!sel) return feedback("Click a country or a sea marker first.", "info");
    if (sel.type === "water") return chartAnswer(sel.key, text);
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
    S.owner[k] = "p";
    S.stats.claimed++;
    snd("claim");
    map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2200);
    if (!S.started) {
      S.started = true;
      S.homeland = k;
      S.fac[k] = { barracks: 1, ...(campCoasts(k).length ? { port: 1 } : {}) };
      spawnRivals();
      S.nextReview = S.training ? 1e9 : S.t + 45; // training has no surprise reviews: the coach runs the events
      feedback(`${COUNTRIES[k].name} is your homeland. Now take its neighbours.`, "ok");
    } else {
      feedback(`Claimed ${theName(k)}${prev ? ` from the ${rivalName(prev)}` : ""}.${res.typo ? " (Check the spelling: " + COUNTRIES[k].name + ")" : ""}`, "ok");
      if (prev) checkRivalAlive(prev);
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
    const k = event ? event.key : fest ? fest : sel && ((sel.type === "country" && !mine(sel.key) && reach(sel.key)) || (sel.type === "water" && canChart(sel.key))) ? sel.key : null;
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
    const total = ev.kind === "invasion" ? (D.reviewTime + 3) / ECON.siegeMult(S.morale) : ev.kind === "revolt" ? ECON.revoltMs / 1000 : D.reviewTime;
    event = { ...ev, until: S.t + total, total, tries: 0 };
    sel = null; bonus = false; fest = null;
    ui.input.value = "";
    const A = $("#alert");
    A.hidden = false;
    A.dataset.kind = ev.kind;
    $("#alert-kind").textContent = ev.kind === "invasion" ? `Invasion: ${rivalName(ev.rival)}` : ev.kind === "storm" ? "Storm" : ev.kind === "revolt" ? "Revolt" : "Unrest";
    $("#alert-text").textContent =
      ev.kind === "invasion" ? "Name the flashing country to rally its defenders."
        : ev.kind === "storm" ? "A storm is closing one of your sea routes. Name the flashing water to keep it."
          : ev.kind === "revolt" ? "Name the flashing country before its people break away."
            : "One of your lands is about to rebel. Name the flashing country to keep it.";
    // a sound for the kind of trouble, and a marker so it's easy to find (never its name: that's the question)
    snd(ev.kind === "invasion" ? "raid" : ev.kind === "revolt" ? "police" : "beep");
    showTrouble(ev);
    paint(); updatePanel(); hud(true);
    feedback("", "info");
    focusInput();
  }
  let alarmOff = null, lastTick = null;
  function showTrouble(ev) {
    if (ev.type === "country") { map.focusCountry(ev.key, { pad: 4, minZoom: 1.5, maxZoom: 4 }); map.raise(ev.key); }
    else map.ensureVisible(ev.key, true);
    if (alarmOff) alarmOff();
    const label = { invasion: "INVASION", revolt: "REVOLT", storm: "STORM" }[ev.kind] || "UNREST";
    alarmOff = map.alarm(placeXY(ev.key), label, 120e3);
  }
  function clearTrouble() { if (alarmOff) alarmOff(); alarmOff = null; }
  // the alert box takes you back to the trouble if you've moved the map away
  $("#alert").addEventListener("click", () => { if (mode === "campaign" && event) { showTrouble(event); focusInput(); } });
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
    snd("lost");
    const ev = event;
    const k = ev.key;
    const name = PLACES[k].name;
    map.ping(placeXY(k), name, "reveal", 4500);
    if (ev.type === "water") {
      S.charted[k] = false;
      feedback(`${prefix}It was ${theName(k)}. The route is closed until you chart it again.`, "bad");
    } else if (lvOf(k, "fort")) {
      const left = lvOf(k, "fort") - 1;
      S.fac[k] = { ...facOf(k), fort: left }; if (!left) delete S.fac[k].fort;
      feedback(`${prefix}It was ${name}. Its Fort held, ${left ? `but dropped to level ${left}` : "but the Fort is gone now"}.`, "bad");
    } else {
      delete S.fac[k];
      delete S.happy[k];
      if (ev.kind === "invasion") { S.owner[k] = ev.rival; addMorale("lost"); feedback(`${prefix}It was ${name}. The ${rivalName(ev.rival)} took it.`, "bad"); }
      else { delete S.owner[k]; if (ev.kind === "revolt") addMorale("revoltLost"); feedback(`${prefix}It was ${name}. It broke away and is unclaimed again.`, "bad"); }
      S.stats.lost++;
      if (S.homeland === k) S.homeland = null;
    }
    endEvent();
    if (!myLands().length) lose();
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
    const lands = rivalLands(id), out = new Set();
    for (const k of lands) {
      for (const n of LAND[k]) if (camp.countries.has(n) && filter(n)) out.add(n);
      for (const w of campCoasts(k)) for (const c of WATERS[w].coasts) if (camp.countries.has(c) && filter(c)) out.add(c);
    }
    return [...out];
  }
  function spawnRivals() {
    if (S.training) { // one rival sitting to the north that never moves on its own
      S.owner.sudan = "r0"; S.owner.egypt = "r0";
      S.rivals = [{ id: "r0", start: "sudan", alive: true, nextMove: 1e9, nextAttack: 1e9 }];
      return;
    }
    const n = CAMPAIGNS[S.campaign].rivals;
    const home = map.centroid(S.homeland);
    const taken = new Set([S.homeland, ...LAND[S.homeland]]);
    S.rivals = [];
    for (let i = 0; i < n; i++) {
      const cands = [...camp.countries].filter((k) => !taken.has(k) && !S.owner[k] && LAND[k].size > 0)
        .map((k) => {
          const c = map.centroid(k);
          let d = Math.hypot(c[0] - home[0], c[1] - home[1]);
          for (const r of S.rivals) { const rc = map.centroid(r.start); d = Math.min(d, Math.hypot(c[0] - rc[0], c[1] - rc[1]) * 1.2); }
          return [k, d];
        })
        .sort((a, b) => b[1] - a[1]);
      if (!cands.length) break;
      const k = pick(cands.slice(0, Math.max(1, Math.ceil(cands.length * 0.3))))[0];
      const R = RIVALS[i];
      S.owner[k] = R.id;
      taken.add(k); LAND[k].forEach((x) => taken.add(x));
      const first = pick([...LAND[k]].filter((x) => camp.countries.has(x) && !S.owner[x]));
      if (first) S.owner[first] = R.id;
      const D = DIFF[S.diff];
      S.rivals.push({ id: R.id, start: k, alive: true, nextMove: S.t + D.rivalMove * rand(0.7, 1.3), nextAttack: S.t + 150 + D.rivalAttack * rand(0.6, 1.2) });
    }
  }
  function rivalMove(r) {
    const cands = rivalNeighbours(r.id, (k) => !S.owner[k]);
    if (!cands.length) return;
    const k = pick(cands);
    S.owner[k] = r.id;
    if (sel && sel.key === k) sel = null;
    map.ping(map.centroid(k), "", "rival-" + r.id, 1600);
    paint(); updatePanel();
  }
  function rivalAttack(r) {
    if (myLands().length < 4) return;
    const targets = rivalNeighbours(r.id, (k) => mine(k) && k !== S.homeland);
    if (!targets.length) return;
    queueEvent({ kind: "invasion", type: "country", key: pick(targets), rival: r.id });
  }
  function checkRivalAlive(id) {
    const r = S.rivals.find((x) => x.id === id);
    if (r && r.alive && !rivalLands(id).length) { r.alive = false; log(`The ${rivalName(id)} has fallen.`, "ok"); }
  }

  // ---------- win / lose ----------
  function checkWin() {
    if ([...camp.countries].every(mine) && [...camp.waters].every((w) => S.charted[w])) {
      S.over = true;
      store.del(SAVE_KEY);
      endScreen(true);
    }
  }
  function lose() {
    S.over = true;
    store.del(SAVE_KEY);
    endScreen(false);
  }
  function endScreen(won) {
    const st = S.stats, total = st.right + st.wrong;
    $("#end-title").textContent = won ? `${CAMPAIGNS[S.campaign].name}: the map is yours` : "Your empire has fallen";
    $("#end-body").innerHTML = `<dl class="endstats">
      <div><dt>Time</dt><dd>${mmss(S.t)}</dd></div>
      <div><dt>Names right</dt><dd>${total ? Math.round((100 * st.right) / total) : 0}%</dd></div>
      <div><dt>Countries claimed</dt><dd>${st.claimed}</dd></div>
      <div><dt>Waters charted</dt><dd>${st.charted}</dd></div>
      <div><dt>Invasions held</dt><dd>${st.defended}</dd></div>
      <div><dt>Lands lost</dt><dd>${st.lost}</dd></div></dl>`;
    $("#end-btns").innerHTML = `<button class="primary" data-go="title">New campaign</button><button data-go="practice">Practice test</button><button class="ghost" data-go="atlas">Atlas</button>`;
    mode = "title";
    show("scr-end");
  }

  // ---------- loop ----------
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    if (mode !== "campaign" || !S || S.over || S.paused || document.body.classList.contains("screen-open")) return;
    if (!S.started) return;
    S.t += dt;
    const r = rates();
    S.gold = Math.min(99999, S.gold + r.gold * dt);
    S.troops = Math.min(9999, S.troops + r.troops * dt);
    S.supplies = Math.max(0, Math.min(ECON.supplyCap, S.supplies + r.supplies * dt));
    S.morale += Math.sign(ECON.moraleRest - S.morale) * Math.min(Math.abs(ECON.moraleRest - S.morale), ECON.moraleDrift * dt);
    happyTick(dt, r);
    const D = DIFF[S.diff], offices = sumLv("office");
    if (D.hintMax && offices) {
      S.hintClock += dt * offices;
      if (S.hintClock >= D.officeEvery) { S.hintClock -= D.officeEvery; if (S.hints < D.hintMax) { S.hints++; log("Your Map Office drew up a new hint."); } }
    }
    if (event) { if (S.t >= event.until) failEvent("Too slow. "); }
    else if (S.queue.length) {
      const ev = S.queue.shift();
      const still = ev.type === "water" ? S.charted[ev.key] : ev.kind === "revolt" ? mine(ev.key) && happyOf(ev.key) < ECON.revoltBelow : mine(ev.key);
      if (still) startEvent(ev);
    }
    if (S.t >= S.nextReview) { scheduleReview(); S.nextReview = S.t + rand(...D.review); }
    for (const rv of S.rivals) {
      if (!rv.alive) continue;
      if (S.t >= rv.nextMove) { rivalMove(rv); rv.nextMove = S.t + D.rivalMove * rand(0.8, 1.25); }
      if (S.t >= rv.nextAttack) { rivalAttack(rv); rv.nextAttack = S.t + D.rivalAttack * rand(0.8, 1.25); }
    }
    hud();
    if (Math.floor(S.t) % 10 === 0 && Math.floor(S.t - dt) % 10 !== 0) save();
  }, 200);

  function setPaused(p) {
    if (!S) return;
    S.paused = p;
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
    return s;
  }

  // ---------- keyboard ----------
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("#scr-atlas").hidden) return closeAtlas();
      if (mode === "world") return WM().onEmpty();
      if (mode === "campaign") { if (fest) { fest = null; updatePanel(); feedback("Festival called off.", "info"); } else if (bonus) { bonus = false; updatePanel(); } else deselect(); }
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
    if (e.key === " " && document.activeElement !== ui.input && mode === "campaign" && !document.body.classList.contains("screen-open")) {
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
    event = null; bonus = false; fest = null; sel = null; clearTrouble();
    $("#alert").hidden = true;
    $("#paused-veil").hidden = true;
    document.body.classList.add("practicing");
    show(null);
    ui.panel.hidden = true;
    ui.go.textContent = "Answer";
    ui.hint.hidden = true;
    ui.skip.hidden = false;
    P = { queue: shuffle([...keys]), idx: 0, right: [], wrong: [], wait: false };
    buildJump();
    for (const k of map.countryKeys) map.setCountry(k, { "data-state": "plain", "data-sel": false, "data-flash": false, "data-fort": false, "data-mood": false });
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
  choice("#pick-practice", "p", (v) => (practiceFilter = v));

  function toTitle() {
    if (mode === "campaign") { save(); setPaused(true); }
    const s = (mode === "campaign" && S && !S.over) ? S : load();
    const cont = $("#btn-continue");
    cont.hidden = !s;
    if (s) $("#continue-info").textContent = `${CAMPAIGNS[s.campaign].name}, ${DIFF[s.diff].name}, ${(n => n + (n === 1 ? " country" : " countries"))(Object.values(s.owner).filter((o) => o === "p").length)}, ${mmss(s.t)}`;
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
  $("#btn-new").addEventListener("click", () => { if (mode === "world") WM().leave(); newCampaign(pickC, pickD); });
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
  });

  // shared pieces for world.js (multiplayer)
  window.NC = {
    facCard,
    map, ui, feedback, log, show, Mastery, INDEX, PLACES, COUNTRIES, WATERS, LAND, COAST, ALL_REGIONS,
    theName, letterHint, placeXY, coarse, buildJump, toTitle, switchMap,
    get mode() { return mode; },
    setMode(m) {
      if (mode === "campaign" && S && !S.over) { save(); setPaused(true); }
      mode = m;
      fest = null;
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
      if (then.start) newCampaign(then.start[0], then.start[1]);
      else if (then.cont) $("#btn-continue").click();
      else if (then.training && window.Training) window.Training.start();
      else if (then.world && WM()) WM().openJoin(then.world);
    });
  } else if (window.SimFX) {
    const lands = Object.keys(PLACES).filter((k) => Mastery.level(k) >= 1).length;
    window.SimFX.boot(show, { known: lands, total: Object.keys(PLACES).length }).then(() => { toTitle(); window.Training && window.Training.offer(); });
  } else { toTitle(); window.Training && window.Training.offer(); }

  // test hook for automated checks (no effect on play)
  window.__nc = { get S() { return S; }, get sel() { return sel; }, get event() { return event; }, get fest() { return fest; }, get mode() { return mode; }, PLACES, reach: (k) => S && reach(k), queueEvent: (ev) => queueEvent(ev), scheduleReview: () => scheduleReview() };
})();
