// The shared world: one map, everyone on it. Talks to server/server.js
// (live state over Server-Sent Events, moves as POSTs). The server checks every answer.
(function () {
  "use strict";
  const N = window.NC;
  const { map, ui, feedback, show, Mastery, PLACES, COUNTRIES, WATERS, LAND, COAST } = N;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TOKEN_KEY = "nameclaim.world.token", NAME_KEY = "nameclaim.world.name", SEEN_KEY = "nameclaim.world.seenEnd";
  const pad = (n) => String(n).padStart(2, "0");
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window: you'll rejoin as new */ } },
  };
  const FAC = { market: "Market", barracks: "Barracks", port: "Port", fort: "Fort", office: "Map Office", factory: ECON.buildings.factory.name, plaza: ECON.buildings.plaza.name };
  const facDesc = (t, l) => (t === "airfield" ? `${WAR.airfield.desc}. Up to ${WAR.airCap(l)} troops a flight` : t === "depot" ? `Armies setting off from here travel ${Math.round(WAR.depotBoost * l * 100)}% faster` : t === "fort" && war() ? `Defenders here fight ${Math.round(WAR.fortBonus * l * 100)}% harder` :
    t === "port" ? (war() ? "Lets you chart the water here and ship armies across it" : "Lets you chart the water here") : t === "fort" ? `Makes it cost ${15 * l} more to attack` : t === "office" ? `${l > 1 ? `Hints come ${l} times as fast. ` : "Makes hint tokens. "}Lets you run ${ECON.officeAdmin(l)} more countries` : ECON.facEffect(t, l));

  let active = false, es = null, pub = null, me = null, myId = null, token = store.get(TOKEN_KEY);
  let skew = 0, sel = null, lastLogT = 0, hadLands = false, gaveUp = false;
  const missedOnce = new Set(), assisted = new Set();
  let mySieges = {}; // country -> siege I was running, to report the outcome
  let shownSiege = null;
  let seenEnd = Number(store.get(SEEN_KEY)) || 0;
  // World War (the host's "war on"; rules in src/data/war.js, drawing in src/warview.js)
  const WAR = window.WAR;
  const VIA = { land: "by land", sea: "by sea", air: "by air" }, VIA_SHORT = { land: "Land", sea: "Sea", air: "Air" };
  let warView = null;      // armies and battles on the map, made the first time a war is on
  let pendingFrom = null;  // "Move troops from here": the next country clicked is where they go
  let myBattles = {};      // country -> battle I'm attacking, to report the outcome
  let myArmies = {};       // id -> army of mine on the move, to report arrivals
  let seenArmies = new Set(); // enemy armies already announced

  // ---------- server calls ----------
  const hasServer = () => location.protocol === "http:" || location.protocol === "https:";
  async function api(path, body) {
    try {
      const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
      return await r.json();
    } catch {
      return { ok: false, msg: "Can't reach the world server.", down: true };
    }
  }
  async function move(type, extra) {
    const r = await api("/api/move", { token, type, ...extra });
    if (r.msg === "Unknown player. Join again." && active) gone();
    return r;
  }
  // kicked by the host, or the world was wiped
  function gone() {
    store.set(TOKEN_KEY, ""); token = null;
    leave();
    openJoin().then(() => { $("#join-msg").textContent = "You're no longer in this world. Join again with a name."; });
  }

  async function probe() {
    const st = $("#world-status");
    if (!hasServer()) { st.textContent = "needs a host"; return null; }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    try {
      const r = await fetch("/api/hello", { cache: "no-store", signal: ctl.signal });
      const d = await r.json();
      st.textContent = d.ok ? `${d.online} online` : "needs a host";
      return d.ok ? d : null;
    } catch {
      st.textContent = "needs a host";
      return null;
    } finally { clearTimeout(t); }
  }

  // the host picks the map (study list or entire world); reload into it and come straight back to the world
  function followMap(m) {
    let last = 0;
    try { last = Number(sessionStorage.getItem("nameclaim.followed")) || 0; } catch { /* none */ }
    if (Date.now() - last < 3000) return false; // never loop reloading
    if (es) es.close();
    try { sessionStorage.setItem("nameclaim.followed", String(Date.now())); sessionStorage.setItem("nameclaim.then", JSON.stringify({ world: true })); } catch { /* storage blocked */ }
    history.replaceState(null, "", location.pathname + location.search + "#map=" + m);
    location.reload();
    return true;
  }

  async function openJoin() {
    show("scr-join");
    $("#join-body").hidden = false;
    $("#join-offline").hidden = true;
    $("#join-msg").textContent = "Connecting...";
    const ok = await probe();
    if (!ok) { $("#join-body").hidden = true; $("#join-offline").hidden = false; return; }
    if (ok.map && ok.map !== window.MAPSET && followMap(ok.map)) { $("#join-msg").textContent = "Loading the host's map..."; return; }
    joinRules(!!ok.war);
    $("#join-name").value = store.get(NAME_KEY) || "";
    if (token) {
      const r = await api("/api/join", { token });
      if (r.ok) return enter(r);
    }
    $("#join-msg").textContent = `${ok.players} ${ok.players === 1 ? "player has" : "players have"} joined this world so far.`;
    if (!N.coarse) $("#join-name").focus();
  }
  $("#join-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#join-name").value.trim();
    $("#join-msg").textContent = "Joining...";
    const r = await api("/api/join", { name });
    if (!r.ok) { $("#join-msg").textContent = r.msg; return; }
    store.set(NAME_KEY, r.name);
    enter(r);
  });

  function enter(r) {
    token = r.token; myId = r.id;
    store.set(TOKEN_KEY, token);
    N.setMode("world");
    active = true;
    document.body.classList.add("world");
    show(null);
    ui.go.textContent = "Take";
    ui.skip.hidden = true;
    ui.hint.hidden = false;
    $("#players").hidden = false;
    $("#stat-army").hidden = false;
    $("#s-lands-t").textContent = "/" + Object.keys(N.COUNTRIES).length;
    $("#s-waters-t").textContent = "/" + Object.keys(N.WATERS).length;
    sel = null; pub = null; mySieges = {}; shownSiege = null; lastLogT = Date.now() - 60e3; troubles = {}; clearTrouble();
    pendingFrom = null; myBattles = {}; myArmies = {}; seenArmies = new Set(); seenFights = new Set(); alertKey = null;
    N.buildJump();
    map.reset();
    feedback(`Welcome, ${r.name}.`, "info");
    connect();
  }
  let firstState = true;
  function connect() {
    if (es) es.close();
    firstState = true;
    es = new EventSource("/api/stream?token=" + encodeURIComponent(token));
    es.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (!d.me && active) return gone();
      if (d.pub.map && d.pub.map !== window.MAPSET && followMap(d.pub.map)) return;
      pub = d.pub; me = d.me;
      skew = Date.now() - pub.now;
      syncWar();
      if (firstState) {
        firstState = false;
        if (pub.lastEnd && pub.lastEnd.at > seenEnd && Date.now() - skew - pub.lastEnd.at > 10 * 60e3) markSeen(pub.lastEnd.at);
        const p = myPlayer();
        if (p && p.home && mine(p.home)) map.focusCountry(p.home, { pad: 3, minZoom: 2, maxZoom: 3 });
      }
      render();
    };
    es.onerror = () => { if (active) feedback("Lost the connection. Retrying...", "bad"); };
  }
  function leave() {
    if (es) { es.close(); es = null; }
    active = false;
    document.body.classList.remove("world");
    $("#players").hidden = true;
    $("#stat-army").hidden = true;
    $("#alert").hidden = true;
    $("#btn-surrender").hidden = true;
    $("#btn-ally").hidden = true;
    $("#doom").hidden = true;
    $("#nuke").hidden = true;
    document.body.classList.remove("doom");
    if (warView) warView.clear();
    WONDERS.clear(map);
    warBadge.hidden = true;
    warBadge.title = soloTitle;
    document.body.classList.remove("war");
    $("#s-troops").closest(".stat").title = TROOPS_TIP;
    ui.panel.hidden = true;
    ui.go.textContent = "Claim";
    sel = null;
    for (const k of map.countryKeys) map.setCountry(k, { "data-state": "plain", style: null, "data-sel": false, "data-src": false, "data-siege": false, "data-flash": false, "data-fort": false });
    for (const w of window.WATER_ROWS) map.setWater(w.key, { "data-state": "plain", "data-sel": false, "data-flash": false });
  }

  // ---------- reading the world ----------
  const now = () => Date.now() - skew;
  const player = (id) => (pub && pub.players.find((p) => p.id === id)) || (me && me.self && me.self.id === id ? me.self : undefined);
  const myPlayer = () => player(myId);
  const mine = (k) => pub && pub.owner[k] === myId;
  const myLands = () => (pub ? Object.keys(pub.owner).filter(mine) : []);
  const fac = (k) => (pub && pub.fac[k]) || {};
  // size, seas and neighbours decide what a country pays in (same rule as the server)
  const geoOf = (k) => ({ area: (window.COUNTRY_AREA || {})[k], coasts: COAST[k].length, neighbours: LAND[k].size });
  const worth = (k, mult) => `<p class="sub">${ECON.yieldLine(geoOf(k), mult)}</p>`;
  const fortWord = (k) => { const l = ECON.levelOf(fac(k), "fort"); return l > 1 ? `, level ${l} fort` : l ? ", fort" : ""; };
  const charted = () => (pub && pub.charted[myId]) || [];
  const siegeOn = (k) => pub && pub.sieges.find((s) => s.country === k);
  // same formula as the server's siegeTime
  function siegeTime(defId) {
    const a = myPlayer(), d = player(defId), R = pub.rules;
    if (!a || !d || !R.siegeMin) return R.siegeMs;
    const m = me ? ECON.siegeMult(me.morale) : 1;
    return Math.round(Math.min(R.siegeMax, Math.max(R.siegeMin, R.siegeMs * Math.sqrt((d.troops + 10) / (a.troops + 10)) * m)) * FT.siegeMult(fatNow()) / 100) * 100;
  }
  // what a claim costs me right now: troops scaled by morale, plus supplies
  // army fatigue (rules in economy.js): it wears off between server updates, so work it out here
  const FT = ECON.fatigue;
  const ARMY_TIP = "Every country you take tires your army, and it recovers with time. From 30 it must rest between takes and pays more; from 60 a take can fall back; at 100 it can't attack. Defending never tires it.";
  const fatNow = () => (me && me.fatigueOn && me.fat ? Math.max(0, me.fat - FT.regen * (now() - me.fatAt) / 1000) : 0);
  const restLeft = () => (me && me.fatigueOn ? Math.max(0, Math.ceil((me.restUntil - now()) / 1000)) : 0);
  function armyBlock() { // why I can't take land right now, or ""
    const f = fatNow();
    if (f >= FT.exhausted) return `<b>Exhausted:</b> your soldiers can't take land for ${Math.ceil((f - FT.exhausted + 1) / FT.regen)} s. You can still defend.`;
    if (restLeft()) return `<b>Resting:</b> your soldiers need ${restLeft()} s before the next take.`;
    return "";
  }
  const armyRisk = () => { const c = FT.failChance(fatNow()); return c > 0 ? ` Your army is worn out: ${Math.round(c * 100)}% chance it falls back.` : ""; };
  const troopCost = (base) => (me ? Math.ceil(base * me.costMult * FT.costMult(fatNow())) : base);
  const supCost = (attack) => (me ? me.claimSupplies[attack ? 1 : 0] : 0);
  const myRevolt = () => pub && (pub.revolts || []).filter((v) => v.owner === myId && v.ends > now() && v.tries < 2).sort((a, b) => a.ends - b.ends)[0];
  const happy = (k) => (pub.happy && pub.happy[k] !== undefined ? pub.happy[k] : ECON.happyStart);
  const secs = (ms) => (ms / 1000).toFixed(ms % 1000 ? 1 : 0) + "s";
  const myAlliance = () => pub && (pub.alliances || []).find((a) => a.members.includes(myId));
  const allianceOfP = (pid) => pub && (pub.alliances || []).find((a) => a.members.includes(pid));
  const isAlly = (pid) => !!pid && pid !== myId && !!myAlliance() && myAlliance().members.includes(pid);
  const truceLeft = (pid) => Math.max(0, ((me && me.truces && me.truces[pid]) || 0) - now());
  function reach(k) {
    if (!pub || mine(k) || isAlly(pub.owner[k])) return null; // can't take your own or an ally's land
    if (!myLands().length) return pub.owner[k] ? null : "start";
    if (war()) return sourcesFor(k).length ? "army" : null;
    for (const n of LAND[k]) if (mine(n)) return "land";
    for (const n of LAND[k]) if (isAlly(pub.owner[n])) return "ally";
    for (const w of COAST[k]) if (charted().includes(w) && WATERS[w].coasts.some((c) => mine(c) && fac(c).port)) return "sea";
    return null;
  }
  const canChart = (w) => myLands().length && !charted().includes(w) && WATERS[w].coasts.some((c) => mine(c) && fac(c).port);
  function whyNot(k) {
    const d = player(pub.owner[k]);
    if (!d) return null;
    if (pub.peaceUntil > now()) return `The host has called a peace. No attacks for ${Math.ceil((pub.peaceUntil - now()) / 60e3)} more min.`;
    if (isAlly(d.id)) return `That's your ally ${esc(d.name)}'s land.`;
    if (truceLeft(d.id)) return `You and ${esc(d.name)} just split up. Truce for ${Math.ceil(truceLeft(d.id) / 1000)}s more.`;
    if (now() < d.shieldUntil) return `${esc(d.name)} is new and protected for ${Math.ceil((d.shieldUntil - now()) / 60e3)} more min.`;
    if (k === d.home && d.lands > 1 && d.lands < ECON.capitalOpenAt) return `This is ${esc(d.name)}'s capital. Take the rest of their land first.`;
    if (siegeOn(k)) return "Already under siege.";
    const left = (pub.changed[k] || 0) + pub.rules.recaptureMs - now();
    if (left > 0) return `Just changed hands. Attackable in ${Math.ceil(left / 1000)}s.`;
    if (pub.sieges.some((s) => s.attacker === myId)) return "Finish your current siege first.";
    return null;
  }
  const defending = () => pub && pub.sieges.filter((s) => (s.defender === myId || isAlly(s.defender)) && s.ends > now() && s.tries < 2)
    .sort((a, b) => (a.defender === myId ? 0 : 1) - (b.defender === myId ? 0 : 1) || a.ends - b.ends)[0];
  const attacking = () => pub && pub.sieges.find((s) => s.attacker === myId);

  // ---------- World War ----------
  // Troops live in countries. Select a country to send an army there from one of yours (naming it if it isn't
  // yours or an ally's); the army travels, then a battle decides it. Anyone in a battle can name it once to rally.
  const war = () => !!(pub && pub.war);
  const TROOPS_TIP = $("#s-troops").closest(".stat").title;
  // the same small tag the solo game uses in the title (index.html), so the top bar doesn't wrap
  const warBadge = $("#war-tag");
  const soloTitle = warBadge.title, worldTitle = "The host has started a World War: armies travel by land, sea or air and fight battles. You still name a country to attack it.";
  warBadge.hidden = true;
  const howList = $("#scr-join .how"), classicHow = howList ? howList.innerHTML : "";
  function joinRules(on) {
    if (!howList) return;
    howList.innerHTML = !on ? classicHow : [
      "<b>World War is on.</b> Troops live in countries, and each country trains its own: bigger countries and a Barracks train more.",
      "To attack, click a country, pick which of your countries the troops come from and how many, then type its name. Armies march to a neighbour by land, sail from a Port across a sea you've charted, or fly from an Airfield.",
      "When an army arrives, a battle starts. Zoom in on it to watch. Anyone in the battle can type the country's name once to rally their side, and they fight harder.",
      "Moving troops between your own countries (or to an ally) needs no name. A Fort makes defenders fight harder.",
    ].map((t) => `<li>${t}</li>`).join("");
  }
  function syncWar() {
    const on = war();
    warBadge.hidden = !on;
    warBadge.title = worldTitle;
    document.body.classList.toggle("war", on);
    $("#s-troops").closest(".stat").title = on ? "Troops: every garrison you hold added up. Each country trains its own; select one to see it" : TROOPS_TIP;
    if (!on) { if (warView) warView.clear(); pendingFrom = null; return; }
    if (!warView) {
      warView = window.WarView(map, {
        color: (o) => player(o)?.color, name: (o) => player(o)?.name,
        get me() { return myId; },
        now: () => now() / 1000,
      });
    }
    warView.set(pub.armies || [], (pub.battles || []).concat(pub.clashes || []));
    warView.plan(planPath());
  }
  const tNow = () => now() / 1000; // the clock armies and battles use
  const xyOf = (k) => (window.COUNTRY_XY || {})[k] || map.centroid(k);
  const armiesList = () => (war() && pub.armies) || [];
  const battleAt = (k) => war() && (pub.battles || []).find((b) => b.country === k);
  const guarded = (k) => !!pub && (mine(k) || isAlly(pub.owner[k])); // mine or an ally's
  const hostile = (pid) => pid !== myId && !isAlly(pid);
  // my side in a battle: "a" attacking, "d" defending (my land or an ally's), or null
  const sideIn = (b) => (b.att === myId ? "a" : b.def && (b.def === myId || isAlly(b.def)) ? "d" : null);
  const canRally = (b) => { const s = b && sideIn(b); return s && !b[s + "Rally"] && (b[s + "Tries"] || 0) < 2 ? s : null; };
  // battles on my land or an ally's: mine first, then the oldest
  const guardBattles = () => (war() ? (pub.battles || []).filter((b) => b.def && (b.def === myId || isAlly(b.def)))
    .sort((a, b) => (a.def === myId ? 0 : 1) - (b.def === myId ? 0 : 1) || a.start - b.start) : []);
  const rallyBattle = () => guardBattles().find((b) => canRally(b)); // typing goes here first
  // clashes: my army and an enemy's met on the way (a battle in the open; rally by naming the place it's fought over)
  const myClashes = () => (war() ? (pub.clashes || []).filter((c) => c.att === myId || c.def === myId) : []);
  const clashSide = (c) => (c.att === myId ? "a" : "d");
  const canRallyClash = (c) => { const s = clashSide(c); return !c[s + "Rally"] && (c[s + "Tries"] || 0) < 2; };
  const clashPlace = (c) => (WATERS[c.place] ? "the water" : "the country");
  // the clash a typed name is for: one whose place it names, or, with nothing selected, the first one waiting
  const clashFor = (text) => { const open = myClashes().filter(canRallyClash); return open.find((c) => Answer.check(N.INDEX, text, c.place).ok) || (!sel && open[0]) || null; };
  const seenClash = new Map(); // clash id -> my army's id, to tell afterwards whether it won
  // enemy armies heading for my land or an ally's, soonest first
  const incomingAll = () => armiesList().filter((a) => hostile(a.owner) && guarded(a.to) && !a.back).sort((a, b) => a.arr - b.arr);
  const myAttack = () => war() && (pub.battles || []).find((b) => b.att === myId);
  const etaOf = (a) => Math.max(0, Math.ceil(a.arr - tNow()));
  const fmtS = (x) => (x >= 60 ? `${Math.floor(x / 60)}:${pad(Math.round(x % 60))}` : `${Math.round(x)} s`);
  const ctxW = () => ({
    land: (k) => LAND[k] || new Set(), coasts: (k) => COAST[k] || [], seaOpen: (w) => charted().includes(w),
    port: (k) => ECON.levelOf(fac(k), "port"), airfield: (k) => ECON.levelOf(fac(k), "airfield"), depot: (k) => ECON.levelOf(fac(k), "depot"),
  });
  // my countries that can send at least 1 troop to k, fastest first (worked out once per update)
  let srcCache = { pub: null, map: new Map() };
  function sourcesFor(k) {
    if (nukedW(k)) return [];
    if (srcCache.pub !== pub) srcCache = { pub, map: new Map() };
    if (srcCache.map.has(k)) return srcCache.map.get(k);
    const c = ctxW(), out = [];
    for (const s of myLands()) {
      const g = pub.garrison[s] || 0;
      if (s === k || g < 2 || battleAt(s)) continue;
      const routes = WAR.routes(s, k, c);
      if (routes.length) out.push({ s, g, routes });
    }
    const best = (x) => (x.routes.find((r) => !r.cap) || x.routes[0]).secs; // airlifts are small, so they're never the default
    const full = (x) => (x.routes.some((r) => !r.cap) ? 0 : 1);
    // countries that can send a whole army (march or sail) come before ones that can only airlift a few,
    // so a neighbour is never pushed off the list by far-off Airfields
    out.sort((a, b) => full(a) - full(b) || best(a) - best(b));
    srcCache.map.set(k, out);
    return out;
  }
  const AMT = [["half", "Half"], ["most", "Most"], ["all", "All but 1"]];
  // amt: "half" | "most" | "all", or an exact number typed in the panel
  const amountOf = (amt, g, cap) => Math.max(1, Math.min(g - 1, cap || Infinity, typeof amt === "number" ? amt : amt === "half" ? Math.floor(g / 2) : amt === "all" ? g - 1 : Math.floor(g * 0.75)));
  // the army the panel would send to k right now: { from, g, via, route, n, sup } or null
  function order(k) {
    const list = sourcesFor(k);
    if (!list.length) return null;
    const o = list.find((x) => x.s === sel.src) || list[0];
    let r = o.routes.find((x) => x.via === sel.via) || o.routes.find((x) => !x.cap) || o.routes[0], broken = false;
    // a planned route (sel.stops, my countries in order) for the main army
    sel.stops = (sel.stops || []).filter((x) => mine(x) && x !== o.s && x !== k);
    if (sel.stops.length) { const c = WAR.chain([o.s, ...sel.stops, k], ctxW()); if (c) r = c; else broken = true; }
    const n = amountOf(sel.amt || "most", o.g, r.cap);
    // shift-clicked extra countries: each sends the same share by its fastest route, and they all arrive together
    sel.extra = (sel.extra || []).filter((x) => x !== o.s && list.some((y) => y.s === x));
    const also = sel.extra.map((x) => {
      const y = list.find((z) => z.s === x), yr = y.routes.find((z) => !z.cap) || y.routes[0], m = amountOf(sel.amt || "most", y.g, yr.cap);
      return { from: x, via: yr.via, n: m, secs: yr.secs, sup: WAR.sendSupplies(m, yr.via) };
    });
    const total = n + also.reduce((t, a) => t + a.n, 0), secs = Math.max(r.secs, ...also.map((a) => a.secs));
    return { from: o.s, g: o.g, via: r.via, route: r, n, sup: WAR.sendSupplies(n, r.via) + also.reduce((t, a) => t + a.sup, 0), also, total, secs, broken, direct: (o.routes.find((x) => !x.cap) || o.routes[0]).secs };
  }
  const stopsOf = () => (sel && sel.stops && sel.stops.length ? sel.stops.slice() : undefined);
  // planning a route: click my countries in the order the army should pass through them
  function addStop(k) {
    const t = sel.key, o = order(t);
    if (!o) return;
    sel.src = o.from;
    if (k === o.from) return feedback(`The army starts in ${COUNTRIES[k].name}. Click the countries it should pass through.`, "info");
    const i = sel.stops.indexOf(k);
    if (i >= 0) { sel.stops = sel.stops.slice(0, i); feedback(`Route cut back to before ${COUNTRIES[k].name}.`, "info"); }
    else {
      if (sel.stops.length >= WAR.maxStops) return feedback(`${WAR.maxStops} stops at most.`, "info");
      const last = sel.stops.length ? sel.stops[sel.stops.length - 1] : o.from;
      if (!WAR.routes(last, k, ctxW()).length) return feedback(`No way from ${COUNTRIES[last].name} to ${COUNTRIES[k].name}. A stop has to be next to the one before, across a sea you've charted, or in reach of an Airfield.`, "bad");
      sel.stops.push(k);
      feedback(WAR.routes(k, t, ctxW()).length ? `${COUNTRIES[k].name} added. Click ${COUNTRIES[t].name} or Done when the route is ready.` : `${COUNTRIES[k].name} added. It can't reach ${COUNTRIES[t].name} itself, so add another stop.`, "info");
    }
    render();
    if (!N.coarse) ui.input.focus();
  }
  // the dotted line of a route being planned
  function planPath() {
    if (!war() || !sel || sel.type !== "country" || !(sel.planning || (sel.stops && sel.stops.length))) return null;
    const o = order(sel.key);
    if (!o) return null;
    return o.broken ? [o.from, ...sel.stops, sel.key].map(xyOf) : o.route.path;
  }
  function routeHTML(o, k) {
    const stops = sel.stops || [], name = (c) => COUNTRIES[c].name;
    let h = `<div class="war-plan-box">`;
    if (sel.planning) h += `<p class="sub"><b>Planning a route.</b> Click your countries in the order the army should pass through them. Click a stop again to cut the route back to it.</p>`;
    if (stops.length) h += `<p class="sub${o.broken ? " warn" : ""}">Route: ${[o.from, ...stops, k].map(name).join(" → ")}. ${o.broken ? `It can't reach ${name(k)} from ${name(stops[stops.length - 1])}: add another stop, or click that one to remove it.` : `${fmtS(o.route.secs)} instead of ${fmtS(o.direct)} the direct way.`}</p>`;
    h += `<div class="row">`;
    if (sel.planning) h += `<button data-plan="undo" ${stops.length ? "" : "disabled"}>Undo last stop</button><button data-plan="done">Done</button>`;
    else h += `<button data-plan="start">${stops.length ? "Change route" : "Plan a route"}</button>`;
    if (stops.length) h += `<button data-plan="clear">Direct route</button>`;
    return h + `</div></div>`;
  }
  const alsoOf = (o) => o.also.map((a) => ({ from: a.from, n: a.n, via: a.via }));
  // shift-click one of my countries while a target is selected: it sends an army too
  function toggleSrc(k) {
    if (!sel || sel.type !== "country" || sel.key === k) return feedback("Select where the troops should go first, then shift-click your countries to send from each of them.", "info");
    const list = sourcesFor(sel.key), o = order(sel.key);
    if (!list.some((x) => x.s === k)) return feedback(`${COUNTRIES[k].name} can't send troops there${battleAt(k) ? ": it's fighting a battle" : (pub.garrison[k] || 0) < 2 ? ": it has too few troops" : ""}.`, "bad");
    sel.src = o.from; // the main army shows on the map too
    if (k === o.from) {
      if (!sel.extra.length) return feedback(`${COUNTRIES[k].name} is already sending the army.`, "info");
      sel.src = sel.extra.shift(); sel.via = null;
    } else if (sel.extra.includes(k)) sel.extra = sel.extra.filter((x) => x !== k);
    else if (sel.extra.length >= 5) return feedback("Six countries at most in one order.", "info");
    else sel.extra.push(k);
    render();
    if (!N.coarse) ui.input.focus();
  }
  const defendersOf = (k) => { const b = battleAt(k); return b ? Math.round(b.d) : pub.owner[k] ? pub.garrison[k] || 0 : pub.garrison[k] ?? WAR.neutralGarrison((window.COUNTRY_AREA || {})[k]); };
  function orderHTML(k, friendly) {
    const list = sourcesFor(k), o = order(k);
    if (!o) return `<p class="sub">${friendly ? "None of your other countries can reach it with troops to spare." : "No army of yours can reach it. Armies march to a neighbour, sail from a Port across a sea you've charted, or fly from an Airfield nearby."}</p>`;
    let h = `<div class="wo"><div class="wo-h">${friendly ? "Send troops from" : "Attack from"}</div>`;
    const shown = list.slice(0, 6);
    for (const a of o.also) if (!shown.some((x) => x.s === a.from)) shown.push(list.find((x) => x.s === a.from));
    for (const x of shown) {
      const ex = o.also.find((a) => a.from === x.s);
      h += `<div class="wo-src${x.s === o.from || ex ? " on" : ""}"><span class="wo-n">${COUNTRIES[x.s].name}</span><span class="wo-g" title="Troops there">${x.g}</span><span class="wo-r">` +
        x.routes.map((r) => `<button data-src="${x.s}" data-via="${r.via}" class="${(x.s === o.from && r.via === o.via) || (ex && ex.via === r.via) ? "on" : ""}" title="${VIA[r.via]}${r.cap ? `, ${r.cap} troops at most` : ""}. Shift-click to add or remove this country">${VIA_SHORT[r.via]} ${fmtS(r.secs)}</button>`).join("") + `</span></div>`;
    }
    if (list.length > shown.length) h += `<p class="sub">And ${list.length - shown.length} more further away.</p>`;
    h += routeHTML(o, k);
    const exact = typeof sel.amt === "number";
    h += `<div class="wo-amt">` + AMT.map(([a, l]) => `<button data-amt="${a}" class="${(sel.amt || "most") === a ? "on" : ""}">${l} <small>${amountOf(a, o.g, o.route.cap)}</small></button>`).join("") +
      `<input id="amt-exact" class="amt-exact${exact ? " on" : ""}" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="Exact" title="Type an exact number of troops${o.also.length ? " (from each country)" : ""}" value="${exact ? sel.amt : ""}"></div>`;
    const short = me && me.supplies < o.sup;
    if (o.broken) return h + `</div>`;
    if (o.also.length) h += `<p class="sub${short ? " warn" : ""}">${o.total} troops from ${o.also.length + 1} countries (${[[o.from, o.n], ...o.also.map((a) => [a.from, a.n])].map(([c, m]) => `${COUNTRIES[c].name} ${m}`).join(", ")}), all arriving together in ${fmtS(o.secs)}. Uses ${o.sup} supplies${short ? `, and you have ${me.supplies}` : ""}.</p>`;
    else h += `<p class="sub${short ? " warn" : ""}">${o.n} ${o.n === 1 ? "troop" : "troops"} ${sel.stops && sel.stops.length ? "along your route" : VIA[o.via]}, ${fmtS(o.route.secs)} on the way. Uses ${o.sup} supplies${short ? `, and you have ${me.supplies}` : ""}.</p>`;
    if (list.length > 1 && !o.also.length) h += `<p class="sub">Shift-click more of your countries (on the map or here) to send from several at once.</p>`;
    if (!friendly) {
      const b = battleAt(k);
      if (b && b.att === myId) h += `<p class="sub">They'll join your battle there.</p>`;
      else {
        const fc = WAR.forecast(o.total, defendersOf(k), { fort: ECON.levelOf(fac(k), "fort"), aMorale: me ? me.morale : ECON.moraleRest, aBoost: TECH.attackMult(techLvW()) });
        h += `<p class="sub fc ${fc.win ? "win" : "lose"}">${fc.win ? `Forecast: you should win in about ${fmtS(fc.secs)}, with about ${fc.left} left.` : `Forecast: the defenders should hold, with about ${fc.left} left. Send more, or rally once it starts.`}</p>`;
      }
      h += `<p class="sub"><b>Type its name</b> and press Enter to send them.</p>`;
    } else h += `<button class="wide" data-go>Send ${o.total} ${o.total === 1 ? "troop" : "troops"}</button>`;
    return h + `</div>`;
  }
  // armies heading for k (and mine leaving it)
  function armiesHTML(k) {
    const list = armiesList().filter((a) => a.to === k || (a.from === k && a.owner === myId && !a.back)).sort((a, b) => a.arr - b.arr);
    if (!list.length) return "";
    return `<div class="wa">` + list.slice(0, 6).map((a) => {
      const when = etaOf(a) ? `arrives in ${fmtS(etaOf(a))}` : "waiting for the battle there to end";
      if (a.owner === myId && a.to !== k) return `<div>${a.n} of yours leaving ${VIA[a.via]} for ${guarded(a.to) ? COUNTRIES[a.to].name : "an attack"}, ${when}</div>`;
      if (a.owner === myId) return `<div>${a.n} of yours ${a.back ? "coming home" : "coming"} ${VIA[a.via]}${mine(a.from) ? ` from ${COUNTRIES[a.from].name}` : ""}, ${when}</div>`;
      const p = player(a.owner);
      return `<div class="${hostile(a.owner) ? "foe" : ""}"><i class="sw" style="background:${p?.color || "#888"}"></i>${esc(p?.name || "?")}: ${a.n} ${VIA[a.via]}, ${when}</div>`;
    }).join("") + (list.length > 6 ? `<div>and ${list.length - 6} more</div>` : "") + `</div>`;
  }
  function battleHTML(k) {
    const b = battleAt(k);
    if (!b) return "";
    const s = sideIn(b), an = esc(player(b.att)?.name || "?"), dn = b.def ? esc(player(b.def)?.name || "?") : "the defenders";
    let h = `<p class="sub warn"><b>Battle:</b> ${an} ${Math.round(b.a)} against ${dn} ${Math.round(b.d)}.`;
    if (s) h += canRally(b) ? ` <b>Type its name</b> to rally your side (${WAR.rally} times as strong, once).` : b[s + "Rally"] ? " Your side has rallied." : " No rally left for your side.";
    return h + `</p>`;
  }
  function warPanelHTML(k) {
    const o = pub.owner[k], g = pub.garrison[k] || 0, p = myPlayer();
    if (nukedW(k)) return `<h3>Wasteland</h3><p class="sub">A nuclear strike wiped this country off the map. Nobody can live here or cross it until the next simulation.</p>`;
    if (!myLands().length) return `<h3>${o ? "Someone's land" : "Unclaimed land"}</h3>${worth(k)}<p class="sub">${o ? "Start in an unclaimed country." : `Start here: name it to found your empire with ${WAR.startGarrison} troops, a Barracks, and a Port if it's on the coast.`}</p>`;
    if (o === myId) {
      // its name stays hidden while you may have to type it (a revolt, a festival, a battle or an army on its way)
      const rv = myRevolt(), hide = (rv && rv.country === k) || sel.fest || battleAt(k) || incomingAll().some((a) => a.to === k);
      let h = `<h3>${hide || nameToBuild() || wRun() ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      if (!hide) h += worth(k, ECON.incomeMult(happy(k)));
      const cap = me && me.war && me.war.cap[k], grow = me && me.war && me.war.grow[k];
      h += `<p class="sub">Troops here: <b>${g}</b>${grow ? `, training ${grow.toFixed(2)} a second` : ""}${cap ? (grow ? ` up to ${cap}` : g >= cap ? `, full (${cap}): it only grows past that with troops sent in` : "") : ""}.</p>`;
      if (p && p.home === k && me) {
        const need = me.capitalNeed, weakCap = g < need && p.lands >= ECON.rebelMinLands;
        h += `<p class="sub${weakCap ? " warn" : ""}">Capital needs ${need} troops.${weakCap ? " Too weak: every country is less happy and rebellions come more often." : ""}</p>`;
      }
      h += battleHTML(k) + armiesHTML(k);
      h += moodHTML(k, p) + wonderCardW(k);
      h += pendingFrom === k ? `<button class="wide armed" data-movefrom="">Moving troops: click where they go (click here to cancel)</button>`
        : `<button class="wide" data-movefrom="${k}" ${g >= 2 && !battleAt(k) ? "" : "disabled"}>Move troops from here</button>`;
      if (p && p.home === k) h += techHTMLW(k);
      h += `<h4 class="wo-t">Bring troops here</h4>` + orderHTML(k, true) + `<div class="facs">`;
      for (const t of [...Object.keys(FAC), "airfield", "depot"]) {
        if (t === "port" && !COAST[k].length) continue;
        const l = ECON.levelOf(fac(k), t), c = !me ? 0 : l ? ((me.upCost || {})[k] || {})[t] : me.facCost[t];
        h += N.facCard(t, t === "airfield" ? WAR.airfield.name : t === "depot" ? WAR.depot.name : FAC[t], l, facDesc, c > 0 ? c : Infinity, p ? p.gold : 0);
      }
      return h + "</div>";
    }
    if (o && isAlly(o)) {
      const d = player(o);
      return `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")} <span class="tag ally">Ally</span></h3>` +
        `<p class="sub">Troops here ${g}${fortWord(k)}. You can send troops to help hold it.</p>` + battleHTML(k) + armiesHTML(k) + orderHTML(k, true);
    }
    let h;
    if (o) {
      const d = player(o), al = allianceOfP(o), mineA = myAlliance();
      h = `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")}${d && !d.online ? " (offline)" : ""}</h3>`;
      if (al) h += `<p class="sub">In the alliance ${esc(al.name)}.</p>`;
      else if (mineA && mineA.members.length < pub.allyMax) h += `<button class="wide" data-invite="${o}">Invite ${esc(d?.name || "")} to ${esc(mineA.name)}</button>`;
      h += worth(k);
      h += `<p class="sub">Defenders ${defendersOf(k)}${fortWord(k)}.</p>`;
      if (d && d.home === k) h += `<p class="sub">Their capital. ${d.lands >= ECON.capitalOpenAt ? "If it falls, their far-off land breaks away." : `It can't be attacked until they hold ${ECON.capitalOpenAt} countries or it's their last.`}</p>`;
      if ((pub.revolts || []).some((v) => v.country === k)) h += `<p class="sub warn">Rebellion here. If they don't put it down, it becomes free land.</p>`;
    } else h = `<h3>Unclaimed land</h3>${worth(k)}<p class="sub">About ${defendersOf(k)} defenders would fight for it.</p>`;
    h += weaponsHTMLW(k) + battleHTML(k) + armiesHTML(k);
    const why = o && whyNot(k);
    return h + (why ? `<p class="sub">${why}</p>` : orderHTML(k, false));
  }
  // ---- research in the capital, air strikes and the bomb (rules in src/data/tech.js, checked by the server) ----
  let nukeCount = 0;
  const nukedW = (k) => !!(pub && pub.nuked && pub.nuked.includes(k));
  const techLvW = () => (me && me.tech && me.tech.lv) || {};
  function handleGrade(g) {
    if (g.right) { Mastery.record(g.key, true, assisted.has(g.key)); missedOnce.delete(g.key); assisted.delete(g.key); }
    else if (!missedOnce.has(g.key)) { Mastery.record(g.key, false); missedOnce.add(g.key); }
  }
  function techHTMLW(home) {
    if (!me || !me.tech) return "";
    const T = me.tech, lv = T.lv, g = pub.garrison[home] || 0, p = myPlayer();
    let h = `<div class="tech"><div class="wo-h">Research</div>`;
    if (T.busy) {
      const left = Math.max(0, (T.busy.until - now()) / 1000);
      h += `<div class="tech-busy"><span>${TECH.get(T.busy.key).name}: ${Math.ceil(left)} s left</span><i style="width:${100 - (100 * left) / T.busy.secs}%"></i></div>`;
    } else h += `<p class="sub">Costs troops from your capital, gold and supplies. One project at a time.</p>`;
    h += `<div class="tech-list">`;
    for (const t of TECH.list) {
      const l = lv[t.key] || 0, blocked = TECH.blocked(lv, t.key), c = TECH.costOf(t.key, l);
      const tag = t.max > 1 ? ` <em>${l}/${t.max}</em>` : l ? " <em>Done</em>" : "";
      if (l >= t.max) { h += `<div class="tech-node done"><b>${t.name}${tag}</b><small>${t.desc(l)}</small></div>`; continue; }
      const short = T.busy ? "Another project is under way." : blocked ? null : g < c.troops + 1 ? `Needs ${c.troops} troops in your capital.` : p && p.gold < c.gold ? `Needs ${c.gold} gold.` : me.supplies < c.supplies ? `Needs ${c.supplies} supplies.` : null;
      h += `<button class="tech-node${blocked ? " locked" : ""}${t.key === "nuke" ? " big" : ""}" data-tech="${t.key}" ${blocked || short ? "disabled" : ""} title="${short || ""}">` +
        `<b>${t.name}${tag}</b><small>${t.desc(l + 1)}</small><span>${blocked || `${c.troops} troops · ${c.gold} gold · ${c.supplies} supplies · ${WONDERS.researchSecs(c.secs, myWonders())} s`}</span></button>`;
    }
    h += `</div>`;
    if (lv.airstrike) h += `<p class="sub">Air strike: ${T.strikeAt > now() ? `reloading, ${Math.ceil((T.strikeAt - now()) / 1000)} s` : "ready"}. Select a country to use it.</p>`;
    if (lv.nuke) h += `<p class="sub">Warhead: ${T.nukeAt > now() ? `building, ${Math.ceil((T.nukeAt - now()) / 1000)} s` : "ready"}.</p>`;
    return h + `</div>`;
  }
  function inRangeW(k) {
    const XY = window.COUNTRY_XY || {}, b = XY[k], p = myPlayer();
    return !!b && myLands().filter((c) => (p && c === p.home) || ECON.levelOf(fac(c), "airfield")).some((c) => XY[c] && Math.hypot(XY[c][0] - b[0], XY[c][1] - b[1]) <= TECH.strike.range);
  }
  function weaponsHTMLW(k) {
    const T = me && me.tech;
    if (!T || !T.lv.airstrike) return "";
    if (T.run && T.run.k === k) return `<div class="weapons"><p class="sub warn"><b>Launch codes:</b> ${nukeCount} of ${TECH.nuke.names} typed.</p><button class="wide" data-weapon="stop">Call off the launch</button></div>`;
    const p = myPlayer(), gold = p ? p.gold : 0, sup = me.supplies, ready = T.strikeAt <= now(), range = inRangeW(k);
    let h = `<div class="weapons"><button class="wide" data-weapon="strike" ${ready && range ? "" : "disabled"}>Air strike<small>${!range ? "Out of range: it needs to be near your capital or an Airfield" : !ready ? `Reloading, ${Math.ceil((T.strikeAt - now()) / 1000)} s` : `Kills ${Math.round(TECH.strikeKill(T.lv) * 100)}% of its defenders. ${TECH.strike.gold} gold, ${TECH.strike.supplies} supplies`}</small></button>`;
    if (T.lv.nuke) {
      const N2 = TECH.nuke, cap = (pub.players || []).some((q) => q.home === k && pub.owner[k] === q.id);
      const why = cap ? "Capitals can't be nuked" : Mastery.level(k) < N2.silver ? "You have to know this country to silver in the Atlas first" : T.nukeAt > now() ? `Building the next warhead, ${Math.ceil((T.nukeAt - now()) / 1000)} s` : gold < N2.gold || sup < N2.supplies ? `Needs ${N2.gold} gold and ${N2.supplies} supplies` : "";
      h += `<button class="wide danger" data-weapon="nuke" ${why ? "disabled" : ""}>Nuke<small>${why || `Wipes it off the map for good. Type its name ${N2.names} times in ${N2.window} s. ${N2.gold} gold, ${N2.supplies} supplies`}</small></button>`;
    }
    return h + `</div>`;
  }
  function warPrompt() {
    const run = me && me.tech && me.tech.run;
    if (run) return `<b>Launch codes:</b> type ${COUNTRIES[run.k] ? "the target's" : "its"} name ${TECH.nuke.names} times. ${nukeCount} of ${TECH.nuke.names}, ${Math.max(0, Math.ceil((run.until - now()) / 1000))} s left.`;
    if (sel && sel.type === "country" && nukedW(sel.key)) return "Wasteland: nothing can live there. Click another country.";
    if (sel && sel.strike) return `<b>Air strike:</b> name this country to send the bombers (${TECH.strike.gold} gold, ${TECH.strike.supplies} supplies). Click it again to cancel.`;
    const rb = rallyBattle();
    if (rb) return rb.def === myId ? "<b>Battle:</b> name the flashing country to rally its defenders." : "<b>Ally in battle:</b> name the flashing country to rally its defenders.";
    const oc = !sel && myClashes().find(canRallyClash);
    if (oc) return `<b>Clash:</b> your troops met ${player(clashSide(oc) === "a" ? oc.def : oc.att)?.name || "an enemy"}'s on the way. Name ${clashPlace(oc)} where they're fighting to rally them.`;
    if (myRevolt()) return `<b>${myRevolt().rebellion ? "Rebellion" : "Revolt"}:</b> name the flashing country before it breaks away.`;
    if (wRun()) return wonderPromptW();
    if (sel && sel.fest && mine(sel.key)) return `<b>Festival:</b> type this country's name to hold it (${me ? me.festCost : "?"} gold).`;
    if (sel && sel.build && mine(sel.key)) return `<b>Building:</b> type this country's name to ${buildWord(sel.key, sel.build)}. Click the country again to cancel.${N.autoFillButton(sel.key)}`;
    if (!myLands().length) {
      const lead = hadLands ? "Your empire fell. " : "";
      return sel && sel.type === "country" && !pub.owner[sel.key] ? `${lead}Type this country's name to start your empire here.` : `${lead}World War: pick a starting country. Click any unclaimed one.`;
    }
    const inc = incomingAll()[0];
    if (inc && (!sel || sel.type === "alliance")) return `<b>Enemy army:</b> it reaches the flashing country in ${fmtS(etaOf(inc))}. Click it and bring troops in.`;
    if (pendingFrom && mine(pendingFrom)) return `<b>Move troops:</b> click the country they go to from ${COUNTRIES[pendingFrom].name}.`;
    if ((!sel || sel.type === "alliance") && me && me.capitalWeak) {
      const p = myPlayer(), g = pub.garrison[p.home] || 0;
      return `<b>Your capital is weak:</b> it needs ${me.capitalNeed - g} more troops. Click it and bring troops in, or rebellions will spread.`;
    }
    if (!sel || sel.type === "alliance") return "World War: click a lit country to send an army there, or one of yours to move troops.";
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `${WATERS[k].name} is charted. Ships from your Ports can cross it.`;
      if (canChart(k)) return `Name this water to chart it (${me ? me.chartCost : "?"} gold). Armies can then sail across it.`;
      return "You need a Port on this water's coast to chart it.";
    }
    const b = battleAt(k);
    if (b && b.att === myId && canRally(b)) return "<b>Your battle:</b> name it to rally your army (once).";
    if (mine(k)) return "Your land. Pick where to bring troops from, then press Send.";
    if (isAlly(pub.owner[k])) return "Your ally's land. Send troops to help hold it.";
    const why = pub.owner[k] && whyNot(k);
    if (why) return why;
    const o = order(k);
    if (!o) return "No army of yours can reach it yet.";
    const cd = me && me.cooldown[k] ? Math.ceil((me.cooldown[k] - now()) / 1000) : 0;
    if (cd > 0) return `Scouts regrouping. ${cd}s.`;
    if (o.also.length) return `Type its name to send ${o.total} troops from ${o.also.length + 1} countries (${fmtS(o.secs)}).`;
    return `Type its name to send ${o.n} ${o.n === 1 ? "troop" : "troops"} ${sel.stops && sel.stops.length ? "along your route" : VIA[o.via]} from ${COUNTRIES[o.from].name} (${fmtS(o.route.secs)}). Shift-click your countries to add more.`;
  }
  // outcomes of my attacks, and my armies reaching my own land
  function warNews() {
    if (!war()) { myBattles = {}; myArmies = {}; return; }
    for (const k in myBattles) {
      const b = battleAt(k);
      if (b && b.att === myId) continue;
      delete myBattles[k];
      if (mine(k)) { snd("held"); feedback(`Victory. ${COUNTRIES[k].name} is yours.`, "ok"); map.ping(N.placeXY(k), COUNTRIES[k].name, "claim", 2500); }
      else { snd("lost"); feedback(`Your attack on ${COUNTRIES[k].name} failed. The defenders held.`, "bad"); }
    }
    for (const b of pub.battles || []) if (b.att === myId) myBattles[b.country] = b;
    const ids = new Set(armiesList().map((a) => a.id));
    for (const id in myArmies) {
      if (ids.has(id)) continue;
      const a = myArmies[id];
      delete myArmies[id];
      if (mine(a.to) && !myBattles[a.to]) feedback(`${a.n} ${a.n === 1 ? "troop" : "troops"} reached ${COUNTRIES[a.to].name}.`, "info");
    }
    for (const a of armiesList()) if (a.owner === myId) myArmies[a.id] = a;
  }

  // ---------- trouble: sounds, and showing where it is ----------
  const snd = (n) => window.Sound && window.Sound.play(n);
  let troubles = {};        // country -> { kind, ally } for every siege on me or my allies, and every revolt in my land
  let alarmOff = null, alarmKey = null, lastTick = null, doomHeard = 0;
  let alertKey = null, seenFights = new Set(); // World War: my attack the alert box points at; my battles already zoomed to
  function showTrouble(k, label, ms, close) { // centre the map on it with some land around it, and mark it until it's over
    if (close) closeUp(k); // a World War battle: zoom in far enough for the battle close-up
    else map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 });
    map.raise(k);
    if (alarmOff) alarmOff();
    // a battle's label goes under its dot, so it doesn't cover the close-up drawn above the country
    alarmOff = map.alarm(war() ? xyOf(k) : N.placeXY(k), label, Math.max(2000, ms + 1500), { below: label === "BATTLE" });
    alarmKey = k;
  }
  const BATTLE_ZOOM = 3.2; // past WarView's 2.6, so the battle opens into its close-up
  function closeUp(k) { const [x, y] = xyOf(k); map.focusPoint([x, y - 10 / BATTLE_ZOOM], Math.min(6, Math.max(map.zoom, BATTLE_ZOOM))); }
  function countdown(ends) { // a tick each of the last three seconds
    const left = Math.ceil((ends - now()) / 1000);
    if (left >= 1 && left <= 3 && lastTick !== ends + ":" + left) { lastTick = ends + ":" + left; snd("tick"); }
  }
  function clearTrouble() { if (alarmOff) alarmOff(); alarmOff = null; alarmKey = null; }
  function watchTrouble() {
    const now_ = {};
    for (const s of pub.sieges) if ((s.defender === myId || isAlly(s.defender)) && s.ends > now() - 1500) now_[s.country] = { kind: "siege", ally: s.defender !== myId };
    for (const v of pub.revolts || []) if (v.owner === myId) now_[v.country] = { kind: "revolt" };
    if (war()) {
      for (const a of incomingAll()) now_[a.to] = { kind: "incoming", ally: !mine(a.to) };
      for (const b of guardBattles()) now_[b.country] = { kind: "battle", ally: b.def !== myId };
      // a new enemy army on its way: the siren, once per army
      let fresh = false;
      for (const a of incomingAll()) if (!seenArmies.has(a.id)) { seenArmies.add(a.id); fresh = true; }
      if (fresh) snd("raid");
    }
    const ENDED = {
      siege: ["Siege broken. The land is still yours.", "The siege worked. You lost that country."],
      revolt: ["The revolt is over. The land is still yours.", "It broke away. You lost that country."],
      battle: ["Battle won. The land is still yours.", "The battle is lost. You lost that country."],
      incoming: ["The enemy army turned back.", "You lost that country before the army arrived."],
    };
    for (const k in troubles) {
      if (now_[k]) continue;
      const t = troubles[k], ok = t.ally ? isAlly(pub.owner[k]) : mine(k);
      snd(ok ? "held" : "lost");
      if (!t.ally) feedback(ENDED[t.kind][ok ? 0 : 1], ok ? "ok" : "bad");
      if (k === alarmKey) clearTrouble();
    }
    for (const k in now_) if (!troubles[k] && now_[k].kind === "revolt") snd("police");
    troubles = now_;
  }

  // ---------- drawing ----------
  let raf = 0;
  // setTimeout, not requestAnimationFrame: background tabs must keep up with sieges too
  function render() { if (!raf) raf = setTimeout(() => { raf = 0; draw(); }, 16); }
  function draw() {
    if (!active || !pub) return;
    if (warView) warView.plan(planPath()); // the route being planned
    const p = myPlayer();
    const def = defending(), rv = myRevolt();
    if (gaveUp && !myLands().length) { gaveUp = false; hadLands = false; } // the surrender has reached us
    else if (!gaveUp && myLands().length) hadLands = true;

    // map
    const wb = war() ? rallyBattle() || guardBattles()[0] : null, inc = war() ? incomingAll()[0] : null;
    for (const k of map.countryKeys) {
      const o = pub.owner[k];
      let st = o ? "owned" + (o === myId ? " me" : isAlly(o) ? " ally" : "") : "free";
      if (nukedW(k)) st = "nuked";
      else if (reach(k)) st += " reach";
      const s = siegeOn(k);
      map.setCountry(k, {
        "data-state": st,
        style: o ? `--pc:${player(o)?.color || "#888"}` : null,
        "data-sel": sel && sel.type === "country" && sel.key === k,
        "data-src": !!(war() && sel && sel.type === "country" && sel.key !== k && (sel.src === k || (sel.extra || []).includes(k) || (sel.stops || []).includes(k)) && mine(k)),
        "data-siege": s || battleAt(k) ? "1" : false,
        "data-flash": (def && def.country === k) || (wb && wb.country === k) || (!wb && inc && inc.to === k) ? "siege" : rv && rv.country === k ? "unrest" : wRun() && wRun().now === k ? "wonder" : false,
        "data-fort": o && fac(k).fort ? "1" : false,
        "data-mood": o !== myId ? false : rv && rv.country === k ? "revolt" : happy(k) < 30 ? "angry" : false,
      });
    }
    WONDERS.draw(map, WONDERS.list.filter((w) => wonderAtW(w.key)).map((w) => ({ key: w.key, at: wonderAtW(w.key) })), wRun() ? wRun().now : null);
    wonderWatch();
    for (const w of window.WATER_ROWS) {
      map.setWater(w.key, {
        "data-state": charted().includes(w.key) ? "charted" : canChart(w.key) ? "chartable" : "unknown",
        "data-sel": sel && sel.type === "water" && sel.key === w.key,
        "data-flash": false,
      });
    }

    // HUD
    if (p) {
      $("#s-gold").textContent = p.gold;
      const rt = (me && me.rates) || { gold: 0, troops: 0 };
      $("#s-gold-r").textContent = "+" + rt.gold.toFixed(1) + "/s";
      $("#s-troops").textContent = p.troops;
      $("#s-troops-r").textContent = "+" + rt.troops.toFixed(1) + "/s";
      $("#s-hints").textContent = p.hints;
      $("#s-lands").textContent = p.lands;
      if (me) {
        const need = supCost(false);
        $("#s-supplies").textContent = me.supplies;
        const f = fatNow(), rest = restLeft();
        $("#stat-army").hidden = war(); // no fatigue in World War
        $("#s-army").textContent = Math.round(f); // fatigue; the word and the rules are in the tooltip and the prompt
        $("#s-army").classList.toggle("low", f >= FT.failFrom);
        $("#s-army-r").textContent = f >= FT.exhausted ? `${Math.ceil((f - FT.exhausted + 1) / FT.regen)}s` : rest ? `${rest}s` : "";
        $("#stat-army").title = `Army fatigue ${Math.round(f)}: ${FT.word(f).toLowerCase()}. ` + ARMY_TIP;
        $("#s-supplies").classList.toggle("low", me.supplies < need);
        $("#s-supplies-r").textContent = (me.supplyRate >= 0 ? "+" : "") + me.supplyRate.toFixed(1) + "/s";
        $("#s-morale").textContent = me.morale;
        $("#s-morale").classList.toggle("low", me.morale < 35);
        $("#s-morale-w").textContent = me.morale >= 75 ? "high" : me.morale >= 45 ? "steady" : "low";
        $("#s-admin").textContent = me.adminCap;
        $("#stat-lands").classList.toggle("over", p.lands > me.adminCap);
      }
      $("#s-waters").textContent = charted().length;
    }
    $("#btn-surrender").hidden = !myLands().length;
    allianceHUD();
    if (window.SimFX) window.SimFX.setSim(pub.sim || 1);

    // players
    const rows = pub.players.slice();
    if (me && me.self && !rows.some((r) => r.id === myId)) rows.push(me.self);
    const total = pub.playerCount || rows.length, onlineN = pub.onlineCount != null ? pub.onlineCount : rows.filter((r) => r.online).length;
    const claimed = Object.keys(pub.owner).length;
    // top 12 by land (online players first among the landless), and always you
    const ranked = rows.slice().sort((a, b) => b.lands - a.lands || b.online - a.online || a.name.localeCompare(b.name));
    let shown = ranked.slice(0, 12);
    const meRow = ranked.find((r) => r.id === myId);
    if (meRow && !shown.includes(meRow)) shown = [...shown.slice(0, 11), meRow];
    const more = total - shown.length;
    $("#players").innerHTML = `<div class="pl-h">Players ${onlineN} online, ${total} in all</div>` + shown.map((r) =>
      `<div class="pl${r.id === myId ? " me" : ""}${isAlly(r.id) ? " al" : ""}${r.online ? "" : " off"}"><i style="background:${r.color}"></i><span class="pn">${esc(r.name)}${r.id === myId ? " (you)" : ""}${allianceOfP(r.id) ? `<small class="pa">${esc(allianceOfP(r.id).name)}</small>` : ""}${r.wins ? `<small class="pw" title="Simulations won">${r.wins} won</small>` : ""}</span><span class="pc">${r.lands}</span></div>`).join("") +
      (more > 0 ? `<div class="pl-more">and ${more} more</div>` : "") +
      `<div class="pl-w"><span>World claimed ${claimed}/${pub.total}</span><span>war at ${pub.endAt}</span></div>` +
      `<div class="pl-bar"><i style="width:${(100 * claimed) / pub.total}%"></i><b style="left:${(100 * pub.endAt) / pub.total}%"></b></div>`;

    // log
    for (const e of pub.log) if (e.t > lastLogT) { lastLogT = e.t; N.log(e.text); }

    // siege outcomes for my attacks
    for (const k in mySieges) {
      if (siegeOn(k)) continue;
      const s = mySieges[k];
      delete mySieges[k];
      if (mine(k)) { snd("held"); feedback(`The siege worked. ${COUNTRIES[k].name} is yours.`, "ok"); map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2500); }
      else snd("wrong"), feedback(`${esc(player(s.defender)?.name || "They")} held ${COUNTRIES[k].name}. You lost ${s.cost} troops.`, "bad");
    }
    const att = attacking();
    if (att) mySieges[att.country] = att;
    warNews();

    // the end of the simulation
    document.body.classList.toggle("doom", !!pub.doom);
    if (pub.doom && pub.doom.started !== doomHeard) { doomHeard = pub.doom.started; snd("alarm"); }
    if (pub.doom) {
      const left = Math.max(0, pub.doom.ends - now());
      const lead = rows.find((r) => r.lands > 0);
      $("#doom").hidden = false;
      const secs = Math.ceil(left / 1000);
      $("#doom-time").textContent = `${Math.floor(secs / 60)}:${pad(secs % 60)}`;
      $("#doom-sim").textContent = `Simulation ${pad(pub.sim)}`;
      $("#doom-text").textContent = `${claimed} of ${pub.total} countries are claimed. When the timer hits zero the map is wiped and the next simulation starts.` +
        (!lead ? "" : rows[1] && rows[1].lands === lead.lands ? ` Most land wins. It's tied at ${lead.lands}.`
          : ` Most land wins: ${lead.id === myId ? "you are" : lead.name + " is"} ahead with ${lead.lands}.`);
      $("#doom-bar").style.width = Math.max(0, (100 * left) / (pub.doom.ends - pub.doom.started)) + "%";
    } else $("#doom").hidden = true;
    if (pub.lastEnd && pub.lastEnd.at > seenEnd) playEnd(pub.lastEnd);

    // alert
    watchTrouble();
    const live = new Set();
    for (const c of myClashes()) {
      live.add(c.id);
      if (seenClash.has(c.id)) continue;
      const s = clashSide(c), foe = player(s === "a" ? c.def : c.att)?.name || "an enemy";
      seenClash.set(c.id, { army: s === "a" ? c.aArmy : c.dArmy, foe });
      snd("raid");
      map.alarm(c.xy, "CLASH", 3000, { below: true });
      feedback(`Your troops (${Math.round(s === "a" ? c.a : c.d)}) ran into ${foe}'s army (${Math.round(s === "a" ? c.d : c.a)}) on the way. Name ${clashPlace(c)} where they're fighting to rally your side.`, "bad");
    }
    for (const [id, v] of seenClash) {
      if (live.has(id)) continue;
      seenClash.delete(id);
      const w = armiesList().find((a) => a.id === v.army && a.owner === myId);
      if (w) { snd("held"); feedback(`Your troops beat ${v.foe}'s on the way. ${w.n} carry on.`, "ok"); }
      else { snd("lost"); feedback(`${v.foe}'s army beat your troops on the way.`, "bad"); }
    }
    for (const b of war() ? pub.battles || [] : []) {
      if (b.att !== myId || seenFights.has(b.country + b.start)) continue;
      seenFights.add(b.country + b.start);
      if (alarmKey) continue; // trouble at home comes first
      closeUp(b.country);
      if (!sel || sel.type !== "country" || sel.key === b.country) sel = { type: "country", key: b.country };
    }
    const A = $("#alert");
    const ab = myAttack();
    alertKey = null;
    if (def) {
      if (shownSiege !== def.country + def.started) {
        shownSiege = def.country + def.started;
        snd("raid");
        showTrouble(def.country, def.defender === myId ? "SIEGE" : "ALLY", def.ends - now());
        if (!N.coarse) ui.input.focus();
      }
      countdown(def.ends);
      A.hidden = false;
      A.dataset.kind = "siege";
      const forAlly = def.defender !== myId;
      $("#alert-kind").textContent = forAlly ? `Ally under siege: ${player(def.attacker)?.name || "someone"} is attacking ${player(def.defender)?.name || "your ally"}`
        : `Under siege: ${player(def.attacker)?.name || "someone"}`;
      $("#alert-text").textContent = def.tries >= 2 ? "Out of chances. Brace for it." : forAlly ? "Type the name of the flashing country to help break the siege." : "Type the name of the flashing country to break the siege.";
      $("#alert-bar").style.width = Math.max(0, (100 * (def.ends - now())) / (def.ends - def.started)) + "%";
    } else if (wb) { // World War: a battle on my land or an ally's
      if (shownSiege !== "b" + wb.country + wb.start) {
        shownSiege = "b" + wb.country + wb.start;
        showTrouble(wb.country, "BATTLE", 600e3, true);
        if (!N.coarse) ui.input.focus();
      }
      A.hidden = false;
      A.dataset.kind = "siege";
      const an = player(wb.att)?.name || "Someone";
      $("#alert-kind").textContent = wb.def !== myId ? `Ally in battle: ${an} is attacking ${player(wb.def)?.name || "your ally"}` : `Battle: ${an} is attacking your land`;
      $("#alert-text").textContent = `Defenders ${Math.round(wb.d)} against ${Math.round(wb.a)}. ` + (canRally(wb) ? (wb.dTries ? "Wrong once. One more try to rally them." : "Name the flashing country to rally them.")
        : wb.dRally ? "Your side has rallied. Send more troops in to help." : "No rally left. Send more troops in to help.");
      $("#alert-bar").style.width = (100 * wb.d) / Math.max(1, wb.a + wb.d) + "%";
    } else if (rv) {
      if (shownSiege !== "rv" + rv.country + rv.started) {
        shownSiege = "rv" + rv.country + rv.started;
        showTrouble(rv.country, rv.rebellion ? "REBELLION" : "REVOLT", rv.ends - now());
        if (!N.coarse) ui.input.focus();
      }
      countdown(rv.ends);
      A.hidden = false;
      A.dataset.kind = "unrest";
      $("#alert-kind").textContent = rv.rebellion ? "Rebellion" : "Revolt";
      $("#alert-text").textContent = rv.tries ? "Wrong once. One more try." : `${rv.cause || "Your people are angry."} Name the flashing country before it breaks away.`;
      $("#alert-bar").style.width = Math.max(0, (100 * (rv.ends - now())) / (rv.ends - rv.started)) + "%";
    } else if (inc) { // World War: an enemy army on its way to my land or an ally's
      if (shownSiege !== "i" + inc.to) {
        shownSiege = "i" + inc.to;
        showTrouble(inc.to, "INCOMING", 600e3);
      }
      countdown(inc.arr * 1000);
      A.hidden = false;
      A.dataset.kind = "siege";
      const an = player(inc.owner)?.name || "Someone", more = incomingAll().length - 1;
      $("#alert-kind").textContent = `${mine(inc.to) ? "Incoming" : "Ally attacked"}: ${an} is sending ${inc.n} troops ${VIA[inc.via]}`;
      $("#alert-text").textContent = (etaOf(inc) ? `They reach the flashing country in ${fmtS(etaOf(inc))}. Click here, then bring troops in to hold it.` : "They're at its border, waiting for another battle there to end.") +
        (more > 0 ? ` ${more} more ${more === 1 ? "army is" : "armies are"} on the way.` : "");
      $("#alert-bar").style.width = Math.max(0, (100 * (inc.arr - tNow())) / Math.max(0.1, inc.arr - inc.dep)) + "%";
    } else if (ab) { // World War: my own attack
      A.hidden = false;
      A.dataset.kind = "attacking";
      alertKey = ab.country;
      const dn = ab.def ? `${player(ab.def)?.name || "their"} defenders` : "defenders";
      $("#alert-kind").textContent = `Your attack: ${Math.round(ab.a)} against ${Math.round(ab.d)} ${dn}`;
      $("#alert-text").textContent = canRally(ab) ? (sel && sel.key === ab.country ? "Name the country to rally your army." : "Click here, then name the country to rally your army.")
        : ab.aRally ? "Your army has rallied." : "No rally left in this battle.";
      $("#alert-bar").style.width = (100 * ab.a) / Math.max(1, ab.a + ab.d) + "%";
    } else if (att) {
      A.hidden = false;
      A.dataset.kind = "attacking";
      $("#alert-kind").textContent = `Siege: ${player(att.defender)?.name || "defender"} has ${Math.max(0, Math.ceil((att.ends - now()) / 1000))}s`;
      $("#alert-text").textContent = player(att.defender)?.online ? "They're online. If they name it in time, the siege breaks." : "They're offline. Hold on.";
      $("#alert-bar").style.width = Math.max(0, (100 * (att.ends - now())) / (att.ends - att.started)) + "%";
    } else {
      A.hidden = true;
      shownSiege = null;
      if (alarmKey && !troubles[alarmKey]) clearTrouble();
    }

    ui.prompt.innerHTML = prompt();
    N.syncAutoFill();
    panel();
  }
  setInterval(() => { if (active && pub) render(); }, 400);

  function prompt() {
    if (pub && pub.paused) return "<b>Paused:</b> the host has stopped the clock. Moves wait until they resume.";
    if (war()) return warPrompt();
    const def = defending();
    if (def) return def.defender === myId ? "<b>Siege:</b> name the flashing country." : "<b>Ally under siege:</b> name the flashing country to help.";
    if (myRevolt()) return `<b>${myRevolt().rebellion ? "Rebellion" : "Revolt"}:</b> name the flashing country before it breaks away.`;
    if (wRun()) return wonderPromptW();
    if (sel && sel.fest && mine(sel.key)) return `<b>Festival:</b> type this country's name to hold it (${me ? me.festCost : "?"} gold).`;
    if (sel && sel.build && mine(sel.key)) return `<b>Building:</b> type this country's name to ${buildWord(sel.key, sel.build)}. Click the country again to cancel.${N.autoFillButton(sel.key)}`;
    if (!myLands().length) {
      const lead = hadLands ? "Your empire fell. " : "";
      return sel && sel.type === "country" && !pub.owner[sel.key]
        ? `${lead}Type this country's name to start your empire here.`
        : `${lead}Pick a starting country: click any unclaimed one.`;
    }
    if ((!sel || sel.type === "alliance") && me && me.capitalWeak) {
      const p = myPlayer(), g = pub.garrison[p.home] || 0;
      return `<b>Your capital is weak:</b> it needs ${me.capitalNeed - g} more troops. Click it and move troops in, or rebellions will spread.`;
    }
    if (!sel || sel.type === "alliance") return "Click a lit country next to your land, or a sea marker.";
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `${WATERS[k].name} is charted.`;
      if (canChart(k)) return `Name this water to chart it (${me ? me.chartCost : "?"} gold).`;
      return "You need a Port on this water's coast to chart it.";
    }
    if (mine(k)) return happy(k) < 30 ? "Your land. Its people are unhappy: a Plaza or a festival will help." : "Your land.";
    if (isAlly(pub.owner[k])) return siegeOn(k) ? "Your ally is under siege here. Name it to help." : "Your ally's land. You can expand through it.";
    const how = reach(k);
    if (!how) return "Out of reach. Take a country next to it, or chart a sea that touches it.";
    const cd = me && me.cooldown[k] ? Math.ceil((me.cooldown[k] - now()) / 1000) : 0;
    if (cd > 0) return `Scouts regrouping. ${cd}s.`;
    if (pub.owner[k]) {
      const why = whyNot(k);
      return why || armyBlock() || `Name it to lay siege (${troopCost(pub.costs[k])} troops, ${supCost(true)} supplies). ${esc(player(pub.owner[k])?.name || "They")} would get ${secs(siegeTime(pub.owner[k]))} to answer.${armyRisk()}`;
    }
    return armyBlock() || `Name it to take it (${me ? troopCost(me.claimCost + (how === "sea" ? 3 : 0)) : "?"} troops, ${supCost(false)} supplies${how === "sea" ? ", by sea" : ""}).${armyRisk()}`;
  }

  let panelSig = "";
  // numbers in the panel change with every update; redrawing it between a mouse press and release would swallow
  // the click, so redraws wait while a button is held down on it (the next update catches up)
  let panelHeld = false;
  ui.panel.addEventListener("pointerdown", () => { panelHeld = true; }, true);
  for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => setTimeout(() => { panelHeld = false; }, 0), true);
  function panel() {
    if (!sel) { ui.panel.hidden = true; panelSig = ""; return; }
    if (panelHeld && !ui.panel.hidden && panelSig) return;
    const html = panelHTML() + wonderExtraW();
    if (html !== panelSig) {
      const f = document.activeElement, keep = f && f.id && ui.panel.contains(f) ? [f.id, f.value, f.selectionStart] : null;
      panelSig = html;
      ui.panel.innerHTML = html;
      const g = keep && document.getElementById(keep[0]);
      if (g) { g.value = keep[1]; g.focus(); try { g.setSelectionRange(keep[2], keep[2]); } catch { /* not a text box */ } }
    }
    ui.panel.hidden = false;
  }
  function panelHTML() {
    if (sel.type === "alliance") return allianceHTML();
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `<h3>${WATERS[k].name}</h3><p class="sub">Charted. Ships reach every country on its shores.</p>`;
      return `<h3>Uncharted water</h3><p class="sub">${canChart(k) ? `Name it to chart it. ${me.chartCost} gold.` : "Needs a Port on one of its shores."}</p>`;
    }
    if (war()) return warPanelHTML(k);
    const o = pub.owner[k], g = pub.garrison[k] || 0, s = siegeOn(k);
    if (o === myId) {
      const d = defending(), rv = myRevolt();
      const hide = (d && d.country === k) || (rv && rv.country === k) || sel.fest;
      const p = myPlayer();
      let h = `<h3>${hide || nameToBuild() || wRun() ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      if (!hide) h += worth(k, ECON.incomeMult(happy(k)));
      if (p && p.home === k && me) {
        const need = me.capitalNeed, weakCap = g < need && p.lands >= ECON.rebelMinLands;
        h += `<p class="sub${weakCap ? " warn" : ""}">Capital garrison ${g} of ${need} needed.${weakCap ? " Too weak: every country is less happy and rebellions come more often." : ""}${p.lands >= ECON.capitalOpenAt ? " Others can besiege your capital now. If it falls, far-off land breaks away." : ""}</p>`;
      }
      h += moodHTML(k, p) + wonderCardW(k);
      h += `<p class="sub">Garrison ${g}. Attacking it costs ${pub.costs[k]} troops.${s ? " Under siege." : ""}</p>`;
      h += `<div class="reinf"><span>Move troops in</span>${[5, 20, 50].map((n) => `<button data-reinf="${n}" ${p && p.troops >= 1 ? "" : "disabled"}>+${n}</button>`).join("")}</div><div class="facs">`;
      for (const t in FAC) {
        if (t === "port" && !COAST[k].length) continue;
        const l = ECON.levelOf(fac(k), t), c = !me ? 0 : l ? ((me.upCost || {})[k] || {})[t] : me.facCost[t];
        // a server started before upgrades existed sends no upgrade prices and refuses them: say so, never "0 gold"
        const old = me && l && !me.upCost ? "Host must restart the server to upgrade" : "";
        h += N.facCard(t, FAC[t], l, facDesc, c > 0 ? c : Infinity, p ? p.gold : 0, old);
      }
      return h + "</div>";
    }
    if (o && isAlly(o)) {
      const d = player(o);
      let h = `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")} <span class="tag ally">Ally</span></h3>`;
      h += `<p class="sub">Garrison ${g}${fortWord(k)}. Countries next to it are in your reach.</p>`;
      if (s) h += `<p class="sub"><b>Under siege by ${esc(player(s.attacker)?.name || "?")}.</b> Type the country's name to help break it.</p>`;
      return h;
    }
    if (o) {
      const d = player(o);
      const al = allianceOfP(o), mineA = myAlliance();
      let h = `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")}${d && !d.online ? " (offline)" : ""}</h3>`;
      if (al) h += `<p class="sub">In the alliance ${esc(al.name)}.</p>`;
      else if (mineA && mineA.members.length < pub.allyMax) h += `<button class="wide" data-invite="${o}">Invite ${esc(d?.name || "")} to ${esc(mineA.name)}</button>`;
      h += worth(k);
      h += `<p class="sub">Garrison ${g}${fortWord(k)}. Siege cost ${pub.costs[k]} troops.${d && !d.online ? " Offline players are 50% harder to attack." : ""}</p>`;
      if (d && myPlayer()) h += `<p class="sub">Your ${myPlayer().troops} troops against their ${d.troops}: they'd get ${secs(siegeTime(o))} to answer. More troops means less time for them.</p>`;
      if (s) h += `<p class="sub">Under siege by ${esc(player(s.attacker)?.name || "?")}.</p>`;
      if (d && d.home === k) h += `<p class="sub">Their capital. ${d.lands >= ECON.capitalOpenAt ? "It can be besieged: if it falls, their far-off land breaks away." : `It can't be attacked until they hold ${ECON.capitalOpenAt} countries or it's their last.`}</p>`;
      if ((pub.revolts || []).some((v) => v.country === k)) h += `<p class="sub warn">Rebellion here. If they don't put it down, it becomes free land.</p>`;
      if (!reach(k)) h += `<p class="sub">Out of your reach.</p>`;
      else { const why = whyNot(k); if (why) h += `<p class="sub">${why}</p>`; }
      return h;
    }
    if (!myLands().length) return `<h3>Unclaimed land</h3>${worth(k)}<p class="sub">Start here: you get a Barracks, plus a Port if it's on the coast, and 5 minutes of protection.</p>`;
    return `<h3>Unclaimed land</h3>${worth(k)}<p class="sub">${reach(k) ? `Reachable by ${reach(k)}. ${troopCost(me.claimCost + (reach(k) === "sea" ? 3 : 0))} troops.` : "Out of reach."}</p>`;
  }

  function moodHTML(k, p) {
    const hv = happy(k), hops = p && p.home ? ECON.hopsOf(ECON.hops(p.home, LAND), k) : 6;
    const over = me ? Math.max(0, p.lands - me.adminCap) : 0, short = me && me.supplies <= 0 && me.supplyRate < 0;
    const weak = me && me.capitalWeak;
    const pl = ECON.levelOf(fac(k), "plaza");
    const t = Math.min(100, ECON.target({ plaza: pl, hops, over, short, weak }) + WONDERS.effects(myWonders()).happy);
    const why = [hops ? `${hops} ${hops === 1 ? "hop" : "hops"} from your capital` : "your capital", pl > 1 ? `a level ${pl} Plaza` : pl ? "a Plaza" : "",
      over ? `${over} over your limit` : "", short ? "no supplies" : "", weak ? "a weak capital" : ""].filter(Boolean).join(", ");
    const cls = hv >= 60 ? "" : hv >= 30 ? "mid" : "bad";
    let h = `<div class="mood">Happiness ${hv} · ${ECON.moodWord(hv)}, heading to ${Math.round(t)} (${why}).` +
      `<div class="bar"><i class="${cls}" style="width:${hv}%"></i><b style="left:${t}%"></b></div></div>`;
    if (hv < 60 && ECON.incomeMult(hv) < 1) h += `<p class="sub">Paying ${Math.round(ECON.incomeMult(hv) * 100)}% of its gold and troops.</p>`;
    const cool = me && me.festCool[k] ? Math.ceil((me.festCool[k] - now()) / 1000) : 0;
    if (sel.fest) h += `<p class="sub"><b>Type this country's name</b> to hold the festival. A wrong name wastes half the gold.</p>`;
    else h += `<button class="fest" data-act="festival" ${cool > 0 || !me || p.gold < me.festCost ? "disabled" : ""}>${cool > 0 ? `Next festival in ${cool}s` : `Hold a festival: ${me ? me.festCost : "?"} gold, +${ECON.festivalBoost} happiness`}</button>`;
    return h;
  }

  ui.panel.addEventListener("click", async (e) => {
    if (!active || !sel) return;
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.wonder) return wonderStartW(b.dataset.wonder);
    if (b.dataset.wonderStop !== undefined) return wonderGiveUp();
    if (wRun() && (b.dataset.build || b.dataset.act === "festival" || b.dataset.weapon)) return feedback(`Finish the ${WONDERS.get(wRun().key).name} first, or press Esc twice to give up.`, "info");
    if (b.dataset.build && nameToBuild()) { // study map: building takes the country's name too
      sel = { type: "country", key: sel.key, build: b.dataset.build };
      feedback(`Type the country's name to ${buildWord(sel.key, sel.build)}.`, "info");
      if (!N.coarse) ui.input.focus();
      return render();
    }
    if (b.dataset.act === "festival") {
      sel = { type: "country", key: sel.key, fest: true };
      feedback("Type the country's name to hold the festival.", "info");
      if (!N.coarse) ui.input.focus();
      return render();
    }
    let r;
    const d = b.dataset;
    if (d.invite) r = await move("allyInvite", { player: d.invite });
    else if (d.accept || d.decline) r = await move("allyAnswer", { alliance: d.accept || d.decline, accept: !!d.accept });
    else if (d.sendTo) r = await move("send", { player: d.sendTo, what: d.what, amount: 20 });
    else if (d.remove) r = await move("allyRemove", { player: d.remove });
    else if (d.create !== undefined) r = await move("allyCreate", { name: $("#ally-name").value });
    else if (d.leave !== undefined) {
      if (Date.now() > leaveArmed) { leaveArmed = Date.now() + 6000; b.textContent = "Click again to leave"; b.classList.add("armed"); return; }
      leaveArmed = 0;
      r = await move("allyLeave");
    }
    else if (d.tech) r = await move("research", { tech: d.tech });
    else if (d.weapon === "strike") { sel = { type: "country", key: sel.key, strike: true }; feedback("Name the country to send the bombers.", "info"); if (!N.coarse) ui.input.focus(); return render(); }
    else if (d.weapon === "nuke") { nukeCount = 0; r = await move("nukeStart", { country: sel.key, silver: Mastery.level(sel.key) >= TECH.nuke.silver }); if (r.ok) { snd("raid"); if (!N.coarse) ui.input.focus(); } }
    else if (d.weapon === "stop") r = await move("nukeStop");
    else if (d.plan) { // planning a route
      if (d.plan === "start") { sel.planning = true; sel.stops = sel.stops || []; const o = order(sel.key); if (o) { sel.src = o.from; feedback(`Click the countries the army from ${COUNTRIES[o.from].name} should pass through, in order.`, "info"); } }
      if (d.plan === "done") sel.planning = false;
      if (d.plan === "undo") (sel.stops || []).pop();
      if (d.plan === "clear") { sel.stops = []; sel.planning = false; }
      return render();
    }
    else if (d.src) { // World War order: where from, and how (shift-click adds the country alongside)
      if (e.shiftKey) return toggleSrc(d.src);
      sel.stops = []; sel.planning = false; // picking a route by hand replaces a planned one
      const ex = (sel.extra || []).includes(d.src);
      if (ex) return; // an added country always takes its fastest route
      sel.src = d.src; sel.via = d.via; return render();
    }
    else if (d.amt) { sel.amt = d.amt; return render(); }
    else if (d.movefrom !== undefined) {
      pendingFrom = d.movefrom || null;
      if (pendingFrom) feedback(`Now click the country to move troops to from ${COUNTRIES[pendingFrom].name}.`, "info");
      return render();
    }
    else if (d.go !== undefined) {
      const o = order(sel.key);
      if (!o) return;
      if (o.broken) return feedback("Your planned route can't get there. Add another stop, or pick Direct route.", "bad");
      r = await move("send", { from: o.from, to: sel.key, n: o.n, via: o.via, also: alsoOf(o), stops: stopsOf() });
      if (r.ok) snd("launch");
    }
    else if (b.dataset.build) r = await move("build", { country: sel.key, facility: b.dataset.build });
    else if (b.dataset.reinf) r = await move("reinforce", { country: sel.key, amount: Number(b.dataset.reinf) });
    if (r) feedback(r.msg, r.ok ? "ok" : "bad");
    render();
  });
  // the exact-amount box: digits only; empty goes back to "Most"; Enter sends (own land) or goes back to the name box
  ui.panel.addEventListener("input", (e) => {
    if (e.target.id !== "amt-exact" || !sel) return;
    const clean = e.target.value.replace(/\D/g, "").slice(0, 5);
    if (clean !== e.target.value) e.target.value = clean;
    const n = parseInt(clean, 10);
    sel.amt = n > 0 ? n : "most";
    render();
  });
  ui.panel.addEventListener("keydown", (e) => {
    if (e.target.id !== "amt-exact" || e.key !== "Enter") return;
    e.preventDefault();
    const go = ui.panel.querySelector("[data-go]");
    if (go) go.click(); else ui.input.focus();
  });
  ui.panel.addEventListener("submit", (e) => { // Enter in the alliance name box
    e.preventDefault();
    ui.panel.querySelector("[data-create]")?.click();
  });

  // ---------- alliances ----------
  let leaveArmed = 0, seenInvites = new Set();
  function allianceHTML() {
    const a = myAlliance(), inv = (me && me.invites) || [];
    let h = "";
    for (const i of inv) h += `<div class="invite"><p class="sub"><b>${esc(i.from)}</b> invited you to <b>${esc(i.name)}</b>.</p>` +
      `<div class="row"><button data-accept="${i.id}" ${a ? "disabled" : ""}>Join</button><button class="ghost" data-decline="${i.id}">No thanks</button></div></div>`;
    if (!a) {
      return h + `<h3>Alliance</h3><p class="sub">Allies can't attack each other, can expand through each other's land, can send each other gold and troops, and can break each other's sieges. Up to ${pub.allyMax} players.</p>` +
        `<form class="ally-form"><input id="ally-name" maxlength="16" placeholder="Alliance name" autocomplete="off" spellcheck="false"><button data-create type="button">Start</button></form>` +
        (inv.length ? "" : `<p class="sub">Or wait for someone to invite you.</p>`);
    }
    const lead = a.leader === myId;
    h += `<h3>${esc(a.name)}</h3><p class="sub">${a.members.length} of ${pub.allyMax} players. ${a.lands} countries together.</p><div class="members">`;
    for (const m of a.members) {
      const p = player(m);
      if (!p) continue;
      h += `<div class="mem"><i class="sw" style="background:${p.color}"></i><span class="mn">${esc(p.name)}${m === myId ? " (you)" : ""}${m === a.leader ? " <small>leader</small>" : ""}</span><span class="ml">${p.lands}</span>`;
      if (m !== myId) h += `<span class="mb">${war() ? "" : `<button data-send-to="${m}" data-what="troops" title="Send 20 troops">+20 T</button>`}<button data-send-to="${m}" data-what="gold" title="Send 20 gold">+20 G</button>${lead ? `<button class="ghost" data-remove="${m}" title="Remove from the alliance">x</button>` : ""}</span>`;
      h += `</div>`;
    }
    h += `</div>`;
    if (a.members.length < pub.allyMax) {
      const free = pub.players.filter((p) => p.id !== myId && !allianceOfP(p.id)).sort((x, y) => y.online - x.online || y.lands - x.lands);
      h += `<p class="sub">Invite</p><div class="members">` + (free.length ? free.slice(0, 8).map((p) =>
        `<div class="mem${p.online ? "" : " off"}"><i class="sw" style="background:${p.color}"></i><span class="mn">${esc(p.name)}</span><span class="ml">${p.lands}</span><span class="mb"><button data-invite="${p.id}">Invite</button></span></div>`).join("")
        : `<p class="sub">Everyone else is already in an alliance.</p>`) + `</div>`;
    }
    return h + `<button class="wide ghost" data-leave>${lead && a.members.length > 1 ? "Leave (someone else becomes leader)" : "Leave alliance"}</button>`;
  }
  const allyBtn = $("#btn-ally");
  allyBtn.addEventListener("click", () => {
    if (!active) return;
    sel = sel && sel.type === "alliance" ? null : { type: "alliance" };
    leaveArmed = 0;
    render();
  });
  function allianceHUD() {
    const inv = (me && me.invites) || [];
    allyBtn.hidden = false;
    allyBtn.textContent = inv.length ? `Alliance (${inv.length})` : "Alliance";
    allyBtn.classList.toggle("has-invite", inv.length > 0);
    for (const i of inv) if (!seenInvites.has(i.id)) { seenInvites.add(i.id); feedback(`${i.from} invited you to ${i.name}. Open Alliance to answer.`, "info"); }
  }

  // ---------- giving up ----------
  let armedUntil = 0;
  const surrenderBtn = $("#btn-surrender");
  function disarm() { armedUntil = 0; surrenderBtn.textContent = "Surrender"; surrenderBtn.classList.remove("armed"); }
  surrenderBtn.addEventListener("click", async () => {
    if (!active) return;
    if (Date.now() > armedUntil) { // first click only asks
      armedUntil = Date.now() + 6000;
      surrenderBtn.textContent = "Really surrender?";
      surrenderBtn.classList.add("armed");
      feedback(`Click again to give up all ${myLands().length} of your countries and start over.`, "bad");
      setTimeout(() => { if (Date.now() >= armedUntil) disarm(); }, 6100);
      return;
    }
    disarm();
    const r = await move("surrender");
    if (r.ok) { sel = null; gaveUp = true; mySieges = {}; myBattles = {}; myArmies = {}; pendingFrom = null; }
    feedback(r.msg, r.ok ? "info" : "bad");
    render();
  });

  // ---------- the end of a simulation ----------
  function markSeen(at) { seenEnd = at; store.set(SEEN_KEY, String(at)); }
  let typing = 0;
  function playEnd(e) {
    markSeen(e.at);
    sel = null; hadLands = false; mySieges = {}; shownSiege = null; troubles = {}; clearTrouble();
    myBattles = {}; myArmies = {}; pendingFrom = null;
    const box = $("#nuke"), out = $("#nuke-text"), go = $("#nuke-go");
    box.hidden = false; go.hidden = true; out.textContent = "";
    box.classList.remove("go"); void box.offsetWidth; box.classList.add("go");
    const lines = [
      `SIMULATION ${pad(e.sim)} TERMINATED`,
      "CAUSE: NUCLEAR EXCHANGE",
      `COUNTRIES CLAIMED: ${e.claimed} OF ${pub.total}`,
      "",
      "FINAL STANDINGS",
      ...(e.top.length ? e.top.map((r, i) => `${String(i + 1).padStart(2)}. ${(r.name + " ").padEnd(18, ".")} ${String(r.lands).padStart(2)}${r.lands === e.top[0].lands ? "  WIN" : ""}${r.id === myId ? "   < YOU" : ""}`) : ["    NOBODY HELD ANY LAND"]),
      ...((e.allies || []).length ? ["", "TOP ALLIANCES", ...e.allies.map((a, i) => `${String(i + 1).padStart(2)}. ${(a.name + " ").padEnd(18, ".")} ${String(a.lands).padStart(2)}`)] : []),
      "",
      `LOADING SIMULATION ${pad(e.sim + 1)}...`,
    ];
    const run = ++typing;
    let text = "";
    (async () => {
      await new Promise((r) => setTimeout(r, 1400)); // let the flash burn out first
      for (const l of lines) {
        if (run !== typing) return;
        text += l + "\n";
        out.textContent = text + "_";
        await new Promise((r) => setTimeout(r, l ? 170 : 90));
      }
      go.hidden = false;
      if (!N.coarse) go.focus();
    })();
  }
  $("#nuke-go").addEventListener("click", () => {
    typing++;
    $("#nuke").hidden = true;
    map.reset();
    if (window.SimFX) window.SimFX.screenChange("nuke", null);
    feedback("A new simulation. Every country is free: pick one to start in.", "info");
    render();
  });

  // the alert box takes you back to the trouble if you've moved the map away
  // (World War: it also selects that country, so you can bring troops in or rally at once)
  $("#alert").addEventListener("click", () => {
    const k = alarmKey || alertKey;
    if (!active || !k) return;
    if (war()) { if (battleAt(k)) closeUp(k); else map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 }); sel = { type: "country", key: k }; render(); }
    else map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 });
    if (!N.coarse) ui.input.focus();
  });

  // ---------- regional wonders (rules in src/data/wonders.js; the server owns the challenge and checks each name) ----------
  // pub.wonders: key -> { at } once built, { gone: true } once nuked. me.wonderRun: my challenge under way
  // { key, at, now (the country to name), i, total }. me.wonders: the wonders I hold now.
  const WD = window.WONDERS;
  const onStudyList = (k) => !window.STUDY_KEYS || window.STUDY_KEYS.has(k);
  const wonderSites = (key) => WD.sites(key, Object.keys(COUNTRIES), (k) => COUNTRIES[k].region, onStudyList);
  const wonderAtW = (key) => { const w = pub && pub.wonders && pub.wonders[key]; return w && !w.gone ? w.at : null; };
  const wRun = () => (me && me.wonderRun) || null;
  const myWonders = () => (me && me.wonders) || [];
  const wListWord = () => (window.MAPSET === "full" ? " on the study list" : "");
  const regionName = (r) => (window.REGIONS.find((x) => x.key === r) || {}).name || r;
  let runSeen = null, runAnswered = false, giveUpAt = 0;
  function wonderWhyNotW(key, k) {
    const w = WD.get(key), C = WD.cost, sites = wonderSites(key), s = pub.wonders && pub.wonders[key], p = myPlayer();
    if (s) return s.gone ? `The ${w.name} was destroyed this simulation.` : `The ${w.name} is already built.`;
    if (wRun()) return `Finish the ${WD.get(wRun().key).name} first.`;
    if ((pub.wonderBusy || []).includes(key)) return `Someone else is building the ${w.name} right now.`;
    const held = sites.filter(mine).length;
    if (held < w.need) return `Hold ${w.need} countries in ${regionName(w.region)}${wListWord()} first. You hold ${held}.`;
    const cd = me && me.wonderCd && me.wonderCd[key] ? Math.ceil((me.wonderCd[key] - now()) / 1000) : 0;
    if (cd > 0) return `The builders are regrouping. Try again in ${cd} s.`;
    if (!p || p.gold < C.gold) return `Needs ${C.gold} gold.`;
    if (!me || me.supplies < C.supplies) return `Needs ${C.supplies} supplies.`;
    return null;
  }
  // the card on my own country in a wonder's region
  function wonderCardW(k) {
    const w = COUNTRIES[k] && WD.ofRegion(COUNTRIES[k].region);
    if (!w || !onStudyList(k) || !pub) return "";
    const sites = wonderSites(w.key);
    if (!sites.length) return "";
    const fx = WD.effectText(w.key, { war: war() });
    if (wonderAtW(w.key) === k) return `<div class="facs wonders"><div class="fac built wonder"><b>${w.name}</b><small>${fx}.</small><span>Built here</span></div></div>`;
    if (pub.wonders && pub.wonders[w.key]) return wonderLineW(k);
    const run = wRun();
    if (run && run.key === w.key) return `<div class="facs wonders"><div class="fac wonder"><b>${w.name}</b><small>Under way: ${run.i} of ${run.total} named.</small><span></span></div><button class="wide" data-wonder-stop>Give up (half the cost is lost)</button></div>`;
    const why = wonderWhyNotW(w.key, k), C = WD.cost;
    return `<div class="facs wonders"><button class="fac wonder" data-wonder="${w.key}" ${why ? "disabled" : ""}><b>Wonder: ${w.name}</b><small>${fx}.</small>` +
      `<small>Needs ${w.need} of the ${sites.length} countries in ${regionName(w.region)}${wListWord()} (you hold ${sites.filter(mine).length}). Then name all ${sites.length} in turn, with no hints. A wrong name ends it and loses half the cost.</small>` +
      `${why ? `<small class="why">${why}</small>` : ""}<span>${C.gold} gold<br>${C.supplies} supplies</span></button></div>`;
  }
  // the region's wonder, under the panel of any other country there (never names the country it stands in)
  function wonderLineW(k) {
    const w = COUNTRIES[k] && WD.ofRegion(COUNTRIES[k].region);
    if (!w || !pub || !wonderSites(w.key).length) return "";
    const s = pub.wonders && pub.wonders[w.key];
    let t;
    if (!s) t = wRun() && wRun().key === w.key ? "you're building it" : (pub.wonderBusy || []).includes(w.key) ? "someone is building it now" : "not built yet";
    else if (s.gone) t = "destroyed by a nuclear strike";
    else {
      const o = pub.owner[s.at];
      t = o === myId ? "held by you" : o ? `held by ${esc(player(o)?.name || "someone")}` : "it stands in unclaimed land";
      t += ". The marker on the map shows where";
    }
    return `<p class="sub wonder-line"><b>${w.name}</b>: ${t}.</p>`;
  }
  // what goes under the panel: the wonder line for any country that isn't mine (mine show the card instead)
  const wonderExtraW = () => (sel && sel.type === "country" && !mine(sel.key) && !nukedW(sel.key) ? wonderLineW(sel.key) : "");
  function wonderPromptW() {
    const r = wRun();
    return `<b>${WD.get(r.key).name}:</b> name the highlighted country (${r.i + 1} of ${r.total}). No hints. Esc twice to give up.`;
  }
  async function wonderStartW(key) {
    const k = sel.key;
    const r = await move("wonderStart", { wonder: key, country: k });
    feedback(r.msg, r.ok ? "info" : "bad");
    if (r.ok) {
      snd("claim");
      runAnswered = false; giveUpAt = 0;
      sel = null;
      const stage = $("#stage"), tall = stage.clientHeight > stage.clientWidth * 1.1;
      map.fitBounds(map.boundsOf(wonderSites(key)), { pad: 0.08, maxZoom: 5, minZoom: tall ? 1.8 : 1 });
      if (!N.coarse) ui.input.focus();
    }
    render();
  }
  async function wonderSubmit(text) {
    const r = await move("wonderName", { answer: text });
    if (r.grade) {
      handleGrade(r.grade);
      if (r.grade.typed && PLACES[r.grade.typed]) map.ping(N.placeXY(r.grade.typed), `${PLACES[r.grade.typed].name} is here`, "other", 3000);
    }
    if (r.revealKey) map.ping(N.placeXY(r.revealKey), r.reveal, "reveal", 4200);
    if (r.wonderEnd || r.built) runAnswered = true;
    if (r.ok && r.next && me && me.wonderRun) { me.wonderRun.now = r.next; me.wonderRun.i = r.count; } // don't wait for the next update
    if (r.built) { me.wonderRun = null; snd("held"); }
    else snd(r.ok ? "claim" : "lost");
    feedback(r.msg, r.ok ? "ok" : "bad");
    render();
  }
  async function wonderGiveUp() {
    const r = await move("wonderStop");
    runAnswered = true;
    if (r.ok === false && r.wonderEnd) snd("lost");
    feedback(r.msg, r.wonderEnd ? "bad" : "info");
    render();
  }
  // a challenge that ended without an answer of mine (the country was lost, or I was away too long)
  function wonderWatch() {
    const r = wRun();
    if (r) { runSeen = r.key; return; }
    if (runSeen && !runAnswered) feedback(`The ${WD.get(runSeen).name} challenge ended.`, "bad");
    runSeen = null; runAnswered = false;
  }
  // Esc: twice to give up a challenge, otherwise deselect
  function escKey() {
    if (!active) return;
    if (!wRun()) return onEmpty();
    if (Date.now() - giveUpAt < 3000) { giveUpAt = 0; return wonderGiveUp(); }
    giveUpAt = Date.now();
    feedback(`Press Esc again to give up the ${WD.get(wRun().key).name}. You'd lose half the cost.`, "info");
  }

  // ---------- input ----------
  function select(type, key) {
    sel = { type, key };
    if (pendingFrom && type === "country" && war()) { // "Move troops from here": this is where they go
      if (key !== pendingFrom) sel.src = pendingFrom;
      pendingFrom = null;
    }
    render();
    if (!N.coarse) ui.input.focus();
  }
  function onCountry(k, e) {
    if (!active) return;
    if (war() && sel && sel.type === "country" && sel.planning) { // planning a route
      if (k === sel.key) { sel.planning = false; feedback(guarded(k) ? "Route set. Press Send." : "Route set. Type its name to send them.", "info"); return render(); }
      if (mine(k)) return addStop(k);
      return feedback("Route stops have to be your own countries. Click Done to finish.", "info");
    }
    if (e && e.shiftKey && war() && mine(k) && sel && sel.type === "country" && sel.key !== k) return toggleSrc(k);
    select("country", k);
  }
  function onWater(k) { if (active) select("water", k); }
  function onWild() { if (!active) return; sel = null; render(); feedback("Not on the list. Nobody can claim it.", "info"); }
  function onEmpty() { if (!active) return; sel = null; render(); }

  // quiet: a defence or a calmed revolt, whose ending (held or lost) has its own sound
  function handle(r, key, quiet) {
    feedback(r.msg, r.ok ? "ok" : "bad");
    const g = r.grade;
    if (g && !g.right) snd("wrong");
    else if (r.tired) snd("lost");
    else if (r.ok && !quiet) snd("claim");
    if (g) {
      if (g.right) { Mastery.record(g.key, true, assisted.has(g.key)); missedOnce.delete(g.key); assisted.delete(g.key); }
      else if (!missedOnce.has(g.key)) { Mastery.record(g.key, false); missedOnce.add(g.key); }
      if (g.typed && PLACES[g.typed]) map.ping(N.placeXY(g.typed), `${PLACES[g.typed].name} is here`, "other", 3000);
    }
    if (r.reveal) map.ping(N.placeXY(key), r.reveal, "reveal", 4200);
    if (r.ok && g && g.right) {
      map.ping(N.placeXY(key), PLACES[key].name, "claim", 2200);
      sel = null;
    }
    render();
  }

  // On the study map, building and upgrading take the country's name (server.js checks it), so the late game
  // still practises the names of land you already hold; your own countries aren't named in the panel there.
  const nameToBuild = () => window.MAPSET === "study";
  function buildWord(k, type) {
    const l = ECON.levelOf(fac(k), type), name = type === "airfield" ? WAR.airfield.name : type === "depot" ? WAR.depot.name : FAC[type] || type;
    return l ? `upgrade its ${name} to level ${l + 1}` : `build a ${name} here`;
  }

  async function submit(text) {
    if (!pub) return;
    if (war()) return warSubmit(text);
    const def = defending();
    if (def) return handle(await move("defend", { country: def.country, answer: text }), def.country, true);
    const rv = myRevolt();
    if (rv) return handle(await move("calm", { country: rv.country, answer: text }), rv.country, true);
    if (wRun()) return wonderSubmit(text);
    if (sel && sel.fest) {
      const k = sel.key;
      sel = { type: "country", key: k };
      return handle(await move("festival", { country: k, answer: text }), k);
    }
    if (sel && sel.build) {
      const k = sel.key, facility = sel.build;
      sel = { type: "country", key: k };
      const filled = N.wasAutoFilled(k, text); // a filled-in name doesn't count towards the Atlas
      N.clearAutoFill();
      const r = await move("build", { country: k, facility, answer: text });
      return handle(filled && r.grade && r.grade.right ? { ...r, grade: null } : r, k);
    }
    if (!sel || sel.type === "alliance") return feedback(myLands().length ? "Click a country or a sea marker first." : "Click an unclaimed country first.", "info");
    const k = sel.key;
    if (!myLands().length) {
      if (sel.type !== "country") return feedback("Pick a country to start in.", "info");
      return handle(await move("found", { country: k, answer: text }), k);
    }
    if (sel.type === "water") return handle(await move("chart", { water: k, answer: text }), k);
    if (mine(k)) return feedback("Already yours.", "info");
    return handle(await move("claim", { country: k, answer: text }), k);
  }

  // World War: rally a battle on my land first, then a revolt, a festival, a founding, a chart;
  // then for the selected country: rally my battle there, or send the army the panel shows
  async function warSubmit(text) {
    const run = me && me.tech && me.tech.run;
    if (run) {
      const r = await move("nukeName", { answer: text });
      if (typeof r.count === "number") nukeCount = r.count;
      if (r.nuked) { nukeCount = 0; snd("lost"); map.alarm(N.placeXY(r.nuked), "NUKED", 8000, { below: true }); if (sel && sel.key === r.nuked) sel = null; }
      else snd(r.ok ? "claim" : "wrong");
      if (r.grade) handleGrade(r.grade);
      feedback(r.msg, r.ok ? "ok" : "bad");
      return render();
    }
    if (sel && sel.strike) {
      const k = sel.key;
      sel = { type: "country", key: k };
      const r = await move("strike", { country: k, answer: text });
      if (r.grade) handleGrade(r.grade);
      if (r.strike) { snd("raid"); map.alarm(N.placeXY(k), "AIR STRIKE", 2500, { below: true }); }
      else if (!r.ok) snd("wrong");
      feedback(r.msg, r.ok ? "ok" : "bad");
      return render();
    }
    const rb = rallyBattle();
    if (rb) return handle(await move("rally", { country: rb.country, answer: text }), rb.country);
    const oc = clashFor(text);
    if (oc) return handle(await move("rally", { clash: oc.id, answer: text }), oc.place);
    const rv = myRevolt();
    if (rv) return handle(await move("calm", { country: rv.country, answer: text }), rv.country, true);
    if (wRun()) return wonderSubmit(text);
    if (sel && sel.fest) {
      const k = sel.key;
      sel = { type: "country", key: k };
      return handle(await move("festival", { country: k, answer: text }), k);
    }
    if (sel && sel.build) {
      const k = sel.key, facility = sel.build;
      sel = { type: "country", key: k };
      const filled = N.wasAutoFilled(k, text); // a filled-in name doesn't count towards the Atlas
      N.clearAutoFill();
      const r = await move("build", { country: k, facility, answer: text });
      return handle(filled && r.grade && r.grade.right ? { ...r, grade: null } : r, k);
    }
    if (!sel || sel.type === "alliance") return feedback(myLands().length ? "Click a country to send an army there, or a sea marker." : "Click an unclaimed country first.", "info");
    const k = sel.key;
    if (!myLands().length) {
      if (sel.type !== "country") return feedback("Pick a country to start in.", "info");
      return handle(await move("found", { country: k, answer: text }), k);
    }
    if (sel.type === "water") return handle(await move("chart", { water: k, answer: text }), k);
    const b = battleAt(k);
    if (b && b.att === myId && canRally(b)) return handle(await move("rally", { country: k, answer: text }), k);
    if (guarded(k)) return feedback("No name needed for your own land or an ally's: pick where the troops come from and press Send.", "info");
    const o = order(k);
    if (!o) return feedback("No army of yours can reach it yet.", "info");
    if (o.broken) return feedback("Your planned route can't get there. Add another stop, or pick Direct route.", "bad");
    const r = await move("send", { from: o.from, to: k, n: o.n, via: o.via, answer: text, also: alsoOf(o), stops: stopsOf() });
    if (r.ok) snd("launch"); // an army setting off has its own sound
    return handle(r, k, true);
  }

  async function hint() {
    const def = defending() || (war() && rallyBattle());
    if (wRun() && !def) return feedback("No hints while you build a wonder.", "info");
    const k = def ? def.country : sel && sel.type !== "alliance" && (sel.type === "water" ? (canChart(sel.key) ? sel.key : null) : !mine(sel.key) && reach(sel.key) ? sel.key : null);
    if (!k) return feedback("Select something you're trying to name first.", "info");
    const r = await move("hint", { key: k });
    if (r.ok) assisted.add(k);
    feedback(r.msg, r.ok ? "info" : "bad");
  }

  window.WorldMode = { probe, openJoin, leave, onCountry, onWater, onWild, onEmpty, submit, hint, escKey };
  probe();
})();
