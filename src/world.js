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
    t === "port" ? (war() ? "Lets you chart the water here, and armies sail from here at full speed" : "Lets you chart the water here") : t === "fort" ? `Makes it cost ${15 * l} more to attack` : t === "office" ? `${l > 1 ? `Hints come ${l} times as fast. ` : "Makes hint tokens. "}Lets you run ${ECON.officeAdmin(l)} more countries` : ECON.facEffect(t, l));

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
      if (window.Replay) window.Replay.offerLast(d.ok && d.lastReplay); // the title's link to the last simulation's replay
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
    $("#join-msg").textContent = `${ok.players} ${ok.players === 1 ? "player has" : "players have"} joined this world so far. ${ok.war ? "World War rules" : "Classic rules"}, ${ok.map === "full" ? "entire world map" : "study list map"}.`;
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
    spyAtShown = null; spyNoteT = Date.now() - 60e3; spyRingsSeen = new Map();
    N.buildJump();
    map.reset();
    feedback(`Welcome, ${r.name}.`, "info");
    connect();
  }
  let firstState = true;
  function connect() {
    if (es) es.close();
    firstState = true; nukedSeen = null;
    es = new EventSource("/api/stream?token=" + encodeURIComponent(token));
    es.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (!d.me && active) return gone();
      if (d.pub.map && d.pub.map !== window.MAPSET && followMap(d.pub.map)) return;
      pub = d.pub; me = d.me;
      nukeWatch();
      if (!voidNoted && war() && me && me.tech && !me.tech.lv.void && allGoldW()) { voidNoted = true; N.log("Every country is gold in your Atlas. Something new has appeared in your capital's research.", "ok"); }
      if (!moonNoted && war() && me && me.tech && !me.tech.lv.moon && continentW()) { moonNoted = true; N.log("You hold a whole continent. Something new has appeared in your capital's research.", "ok"); }
      sceneWatch();
      fogMerge();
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
    tradeClear();
    document.body.classList.remove("doom");
    if (warView) warView.clear();
    WONDERS.clear(map);
    map.setShade("frost", []); map.setShade("wet", []); map.setMarks([]); $("#stat-date").hidden = true; myBuilds = {}; // seasons
    map.setShade("occ", []); map.setShade("cut", []); cutSeenW = null; occSeenT = null; // occupation and cut-off land
    DIS.clear(map); // natural disaster marks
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

  // ---------- fog of war (World War) ----------
  // The server sends enemy troop numbers rounded (WAR.rough) in pub, and the exact ones I may see in me.seen: my own
  // and my allies' land and armies, countries next to mine by land or across a sea I sail, a spied owner's, and the
  // battles I or an ally fight in. They go over pub's here; whatever is left is an estimate, shown as "about N".
  let seenG = new Set();
  function fogMerge() {
    seenG = new Set();
    if (!pub || !pub.fog) return;
    const s = (me && me.seen) || { garrison: {}, armies: {}, battles: {}, clashes: {}, troops: {} };
    for (const k in s.garrison) { pub.garrison[k] = s.garrison[k]; seenG.add(k); }
    for (const a of pub.armies || []) if (s.armies[a.id] != null) a.n = s.armies[a.id]; else a.est = true;
    for (const b of pub.battles || []) { const x = s.battles[b.country]; if (x) [b.a, b.d, b.aStart, b.dStart] = x; else b.est = true; }
    for (const c of pub.clashes || []) { const x = s.clashes[c.id]; if (x) [c.a, c.d, c.aStart, c.dStart] = x; else c.est = true; }
    for (const p of pub.players || []) if (s.troops[p.id] != null) p.troops = s.troops[p.id]; else p.est = true;
  }
  const exactG = (k) => !pub || !pub.fog || seenG.has(k); // do I see country k's troops exactly?
  const aboutW = (n, exact) => (exact ? `${Math.round(n)}` : `about ${WAR.rough(n)}`);

  // ---------- reading the world ----------
  const now = () => Date.now() - skew;
  const player = (id) => (pub && pub.players.find((p) => p.id === id)) || (me && me.self && me.self.id === id ? me.self : undefined);
  const myPlayer = () => player(myId);
  const mine = (k) => pub && pub.owner[k] === myId;
  const myLands = () => (pub ? Object.keys(pub.owner).filter(mine) : []);
  const fac = (k) => (pub && pub.fac[k]) || {};
  // size, seas and neighbours decide what a country pays in (same rule as the server)
  const geoOf = (k) => ({ area: (window.COUNTRY_AREA || {})[k], coasts: COAST[k].length, neighbours: LAND[k].size });
  // World War yields come from real population and economy (STATS); named: the panel shows the country's name, so
  // its real figures can show too
  const worth = (k, mult, named) => `<p class="sub">${war() ? STATS.yieldLine(k, geoOf(k), mult, named) : ECON.yieldLine(geoOf(k), mult)}</p>`;
  const fortWord = (k) => { const l = ECON.levelOf(fac(k), "fort"); return l > 1 ? `, level ${l} fort` : l ? ", fort" : ""; };
  const charted = () => (pub && pub.charted[myId]) || [];
  const siegeOn = (k) => pub && pub.sieges.find((s) => s.country === k);
  // same formula as the server's siegeTime; k: the country, whose capital guard (if it's a capital) defends too
  function siegeTime(defId, k) {
    const a = myPlayer(), d = player(defId), R = pub.rules;
    if (!a || !d || !R.siegeMin) return R.siegeMs;
    const m = me ? ECON.siegeMult(me.morale) : 1;
    return Math.round(Math.min(R.siegeMax, Math.max(R.siegeMin, R.siegeMs * Math.sqrt((d.troops + guardAt(k) + 10) / (a.troops + 10)) * m)) * FT.siegeMult(fatNow()) / 100) * 100;
  }
  // the capital guard (ECON.capitalGuard): [now, full size] for a capital, from the server; it never moves
  const guardOf = (k) => (pub && pub.guards && pub.guards[k]) || null;
  const guardAt = (k) => (guardOf(k) ? guardOf(k)[0] : 0);
  const guardLine = (k, g) => `Capital guard ${guardAt(k)}${guardOf(k)[0] < guardOf(k)[1] ? ` (refilling to ${guardOf(k)[1]})` : ""}, garrison ${g}`;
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
  const soloTitle = warBadge.title, worldTitle = "This world plays World War rules: armies travel by land, sea or air and fight battles. You still name a country to attack it.";
  warBadge.hidden = true;
  const howList = $("#scr-join .how"), classicHow = howList ? howList.innerHTML : "";
  function joinRules(on) {
    if (!howList) return;
    howList.innerHTML = !on ? classicHow : [
      "<b>World War is on.</b> Troops live in countries, and each country trains its own: countries with more people train more, and so does a Barracks. Rich economies make more gold.",
      "To attack, click a country, pick which of your countries the troops come from and how many, then type its name. Armies march by land (through up to 2 other countries), sail from any coast, or fly to anything in range: all three are always on the list, greyed out when one can't get there.",
      "When an army arrives, a battle starts. Zoom in on it to watch. Anyone in the battle can type the country's name once to rally their side, and they fight harder.",
      "Moving troops between your own countries (or to an ally) needs no name. A Fort makes defenders fight harder.",
      "Every capital has a guard that never leaves. It grows with the land its owner holds, fights in every battle there and refills in about a minute. Capitals can always be attacked; if one falls, far-off land breaks away.",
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
    warView.plans(planPathsW()); // a battle plan's groups (src/data/plans.js)
    warView.supply((pub.lines || []).map((l) => ({ id: l.id, owner: l.owner, pts: l.path.map(xyOf), cut: !!l.cut })));
  }
  const tNow = () => now() / 1000; // the clock armies and battles use
  const xyOf = (k) => (window.COUNTRY_XY || {})[k] || map.centroid(k);
  const armiesList = () => (war() && pub.armies) || [];
  const battleAt = (k) => war() && (pub.battles || []).find((b) => b.country === k);
  const guarded = (k) => !!pub && (mine(k) || isAlly(pub.owner[k])); // mine or an ally's
  const hostile = (pid) => pid !== myId && !isAlly(pid);
  // my side in a battle: "a" attacking, "d" defending (my land or an ally's), or null
  const sideIn = (b) => (b.att === myId ? "a" : b.def && (b.def === myId || isAlly(b.def)) ? "d" : null);
  const canRally = (b) => { const s = b && sideIn(b); return s && !b[s + "Rally"] && (b[s + "Tries"] || 0) < 2 && !(s === "d" && (b.noRally || 0) > tNow()) ? s : null; };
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
  // ---- the calendar and seasons (the server's W.calSecs; rules in src/data/seasons.js) ----
  const calW = () => (pub && pub.calSecs) || 0;
  const monthW = () => CAL.at(calW()).m;
  // construction speed in country k as the server last sent it (1 = normal)
  const buildRate = (k) => { const b = pub && pub.builds && pub.builds[k]; return b && b.rate != null ? b.rate : SEASONS.buildSeason(k, monthW()); };
  const ctxW = () => ({
    land: (k) => LAND[k] || new Set(), coasts: (k) => COAST[k] || [], seaOpen: (w) => charted().includes(w),
    port: (k) => ECON.levelOf(fac(k), "port"), airfield: (k) => ECON.levelOf(fac(k), "airfield"), depot: (k) => ECON.levelOf(fac(k), "depot"),
    own: (k) => mine(k), memo: {}, // armies march overland through your countries and up to 2 others (the server does the same)
    ok: (k) => !nukedW(k),
    slow: TERRAIN.slow(SEASONS.slow(monthW())), // hard winter, mud and terrain, as the server works it out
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
  // the nearest of my countries (the list is nearest first) whose army ("Most") is about 1.6 times the defenders as
  // far as I can see them, terrain counted, so a far-off big army isn't picked over a close one that can do the job;
  // else the biggest. Sending to my own or an ally's land: simply the nearest.
  function nearestStrongW(k, list) {
    if (guarded(k)) return list[0].s;
    const def = defendersOf(k) * TERRAIN.defendMult(k);
    const ok = list.find((x) => x.routes.some((r) => !r.cap) && amountOf("most", x.g) >= def * 1.6);
    return (ok || list.reduce((a, b) => (b.g > a.g ? b : a))).s;
  }
  const AMT = [["half", "Half"], ["most", "Most"], ["all", "All but 1"]];
  // amt: "half" | "most" | "all", or an exact number typed in the panel
  const amountOf = (amt, g, cap) => Math.max(1, Math.min(g - 1, cap || Infinity, typeof amt === "number" ? amt : amt === "half" ? Math.floor(g / 2) : amt === "all" ? g - 1 : Math.floor(g * 0.75)));
  // the army the panel would send to k right now: { from, g, via, route, n, sup } or null
  function order(k) {
    const list = sourcesFor(k);
    if (!list.length) return null;
    if (!sel.src || !list.some((x) => x.s === sel.src)) sel.src = nearestStrongW(k, list); // first look: the nearest that can win it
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
    const lineSup = guarded(k) ? 0 : lineSupW(k, total); // src/data/plans.js
    return { from: o.s, g: o.g, via: r.via, route: r, n, sup: WAR.sendSupplies(n, r.via) + also.reduce((t, a) => t + a.sup, 0) + lineSup, lineSup, also, total, secs, broken, direct: (o.routes.find((x) => !x.cap) || o.routes[0]).secs };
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
      if (!WAR.routes(last, k, ctxW()).length) return feedback(`No way from ${COUNTRIES[last].name} to ${COUNTRIES[k].name}. A stop has to be reachable from the one before: over land, by a sea both coasts touch, or within flying range.`, "bad");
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
  const holdsNextW = (k) => TERRAIN.beachhead(LAND[k], (n) => pub.owner[n] === myId); // I hold a land neighbour: no hard landing
  // the forecast's landing note (src/data/terrain.js); land: the worst landing, or null
  const landNoteW = (k, vias, land) => (land ? `<p class="sub warn">${TERRAIN.landWord(land)}</p>` : vias.some((v) => v === "sea" || v === "air") && holdsNextW(k) ? `<p class="sub">${TERRAIN.beachWord}</p>` : "");
  const defendersOf = (k) => { const b = battleAt(k); return b ? Math.round(b.d) : pub.owner[k] ? (pub.garrison[k] || 0) + guardAt(k) : pub.garrison[k] ?? (war() ? STATS.neutralGarrison(k) : WAR.neutralGarrison((window.COUNTRY_AREA || {})[k])); }; // a capital's guard fights too
  const defExact = (k) => { const b = battleAt(k); return b ? !b.est : exactG(k); }; // false: defendersOf is an estimate (fog of war)
  // a forecast's words: "likely" when the defenders' numbers are an estimate. head: "Forecast" or "Forecast with the plan's +20%"
  const fcText = (fc, exact, head, more) => (exact ? `${head}: ` : `${head}, from an estimate of their numbers: `) +
    (fc.win ? `you ${exact ? "should" : "will likely"} win in about ${fmtS(fc.secs)}, with about ${fc.left} left.` : `the defenders ${exact ? "should" : "will likely"} hold, with about ${fc.left} left. ${more}`) + ` ${WAR.breakNote}`;
  function orderHTML(k, friendly) {
    const list = sourcesFor(k), o = order(k);
    if (!o) return `<p class="sub">${friendly ? "None of your other countries can reach it with troops to spare." : `No army of yours can reach it. Armies march through your land and up to ${WAR.passMax} other countries, sail from any coast across a sea both coasts touch, or fly up to ${WAR.airRange} away.`}</p>`;
    let h = `<div class="wo"><div class="wo-h">${friendly ? "Send troops from" : "Attack from"}</div>`;
    // nearest first; "Show all" lists every country of yours that can reach it, and the one you picked always shows
    const shown = sel.allSrc ? list.slice() : list.slice(0, 6);
    if (!shown.some((x) => x.s === o.from)) shown.push(list.find((x) => x.s === o.from));
    for (const a of o.also) if (!shown.some((x) => x.s === a.from)) shown.push(list.find((x) => x.s === a.from));
    for (const x of shown) {
      const ex = o.also.find((a) => a.from === x.s);
      h += `<div class="wo-src${x.s === o.from || ex ? " on" : ""}"><span class="wo-n">${COUNTRIES[x.s].name}</span><span class="wo-g" title="Troops there">${x.g}</span><span class="wo-r">` +
        WAR.VIAS.map((v) => { // land, sea and air are always on the row: one that can't get there is greyed out with the reason
          const r = x.routes.find((y) => y.via === v);
          if (!r) return `<button class="no" disabled title="${VIA[v]}: ${WAR.whyNot(x.s, k, v, ctxW())}">${VIA_SHORT[v]} <small>no</small></button>`;
          const slow = r.foreign ? ", through other countries' land (slower)" : r.noPort ? ", no Port here (slower)" : r.uncharted ? ", across a sea you haven't charted (slower)" : "";
          return `<button data-src="${x.s}" data-via="${r.via}" class="${(x.s === o.from && r.via === o.via) || (ex && ex.via === r.via) ? "on" : ""}" title="${VIA[r.via]}${r.cap ? `, ${r.cap} troops at most${r.noField ? " (no Airfield here)" : ""}` : ""}${slow}. Shift-click to add or remove this country">${VIA_SHORT[r.via]} ${fmtS(r.secs)}</button>`;
        }).join("") + `</span></div>`;
    }
    if (list.length > 6) h += `<button class="wide ghost src-all" data-allsrc="1">${sel.allSrc ? "Show only the nearest" : `Show all ${list.length} countries that can reach it`}</button>`;
    h += routeHTML(o, k);
    const exact = typeof sel.amt === "number";
    h += `<div class="wo-amt">` + AMT.map(([a, l]) => `<button data-amt="${a}" class="${(sel.amt || "most") === a ? "on" : ""}">${l} <small>${amountOf(a, o.g, o.route.cap)}</small></button>`).join("") +
      `<input id="amt-exact" class="amt-exact${exact ? " on" : ""}" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="Exact" title="Type an exact number of troops${o.also.length ? " (from each country)" : ""}" value="${exact ? sel.amt : ""}"></div>`;
    const short = me && me.supplies < o.sup;
    if (o.broken) return h + `</div>`;
    if (o.also.length) h += `<p class="sub${short ? " warn" : ""}">${o.total} troops from ${o.also.length + 1} countries (${[[o.from, o.n], ...o.also.map((a) => [a.from, a.n])].map(([c, m]) => `${COUNTRIES[c].name} ${m}`).join(", ")}), all arriving together in ${fmtS(o.secs)}. Uses ${o.sup} supplies${o.lineSup ? ` (${o.lineSup} of them for the supply line)` : ""}${short ? `, and you have ${me.supplies}` : ""}.</p>`;
    else h += `<p class="sub${short ? " warn" : ""}">${o.n} ${o.n === 1 ? "troop" : "troops"} ${sel.stops && sel.stops.length ? "along your route" : VIA[o.via]}, ${fmtS(o.route.secs)} on the way. Uses ${o.sup} supplies${o.lineSup ? ` (${o.lineSup} of them for the supply line)` : ""}${short ? `, and you have ${me.supplies}` : ""}.</p>`;
    if (list.length > 1 && !o.also.length) h += `<p class="sub">Shift-click more of your countries (on the map or here) to send from several at once.</p>`;
    const sw = SEASONS.warn(k, monthW(), friendly) || ([o.from, ...o.also.map((a) => a.from)].some((c) => SEASONS.hard(c, monthW())) ? SEASONS.leaveWarn : "");
    if (sw) h += `<p class="sub warn">${sw}</p>`;
    if (!friendly) {
      const b = battleAt(k);
      if (b && b.att === myId) h += `<p class="sub">They'll join your battle there.</p>`;
      else if (sel.plan && !(sel.stops && sel.stops.length)) return h + planBoxW() + planOrderW(k, o) + `</div>`;
      else {
        if (!(sel.stops && sel.stops.length)) h += planBoxW();
        const vias = [o.route.via, ...o.also.map((a) => a.via)], land = TERRAIN.worstLanding(vias, holdsNextW(k)); // a hard landing
        const fc = WAR.forecast(o.total, defendersOf(k), { fort: ECON.levelOf(fac(k), "fort"), aMorale: me ? me.morale : ECON.moraleRest, aBoost: TECH.attackMult(techLvW()) * spyBoostW(pub.owner[k]) * SEASONS.attackMult(k, monthW()), dBoost: TERRAIN.defendMult(k), land, g: guardAt(k) });
        h += `<p class="sub fc ${fc.win ? "win" : "lose"}">${fcText(fc, defExact(k), "Forecast", "Send more, or rally once it starts.")}</p>` + landNoteW(k, vias, land);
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
      if (a.owner === myId) return `<div>${a.n} of yours ${a.retreat ? "falling back" : a.back ? "coming home" : "coming"} ${VIA[a.via]}${mine(a.from) ? ` from ${COUNTRIES[a.from].name}` : ""}, ${when}</div>`;
      const p = player(a.owner);
      return `<div class="${hostile(a.owner) ? "foe" : ""}"><i class="sw" style="background:${p?.color || "#888"}"></i>${esc(p?.name || "?")}: ${aboutW(a.n, !a.est)} ${a.retreat ? "falling back " : ""}${VIA[a.via]}, ${when}</div>`;
    }).join("") + (list.length > 6 ? `<div>and ${list.length - 6} more</div>` : "") + `</div>`;
  }
  function battleHTML(k) {
    const b = battleAt(k);
    if (!b) return "";
    const s = sideIn(b), an = esc(player(b.att)?.name || "?"), dn = b.def ? esc(player(b.def)?.name || "?") : "the defenders";
    let h = `<p class="sub warn"><b>Battle:</b> ${an} ${aboutW(b.a, !b.est)} against ${dn} ${aboutW(b.d, !b.est)}${b.g ? ` (capital guard ${Math.round(b.g)})` : ""}.`;
    if (s) h += canRally(b) ? ` <b>Type its name</b> to rally your side (${WAR.rally} times as strong, once).` : b[s + "Rally"] ? " Your side has rallied." : (b.noRally || 0) > tNow() ? "" : " No rally left for your side.";
    return h + `</p>` + (b.winter ? `<p class="sub season winter">${SEASONS.battleNote}</p>` : "") + TERRAIN.battleHTML(b, tNow()) + planNoteW(b);
  }
  function warPanelHTML(k) {
    const o = pub.owner[k], g = pub.garrison[k] || 0, p = myPlayer();
    if (nukedW(k)) return `<h3>Wasteland</h3><p class="sub">A nuclear strike wiped this country off the map. Nobody can live here or cross it until the next simulation.</p>`;
    if (!myLands().length) return `<h3>${o ? "Someone's land" : "Unclaimed land"}</h3>${worth(k)}<p class="sub">${o ? "Start in an unclaimed country." : `Start here: name it to found your empire with ${WAR.startGarrison} troops, a Barracks, and a Port if it's on the coast.`}</p>`;
    if (o === myId) {
      // its name stays hidden while you may have to type it (a revolt, a festival, a battle or an army on its way)
      const rv = myRevolt(), hide = (rv && rv.country === k) || sel.fest || battleAt(k) || incomingAll().some((a) => a.to === k) || (disAtW(k) && !disAtW(k).named);
      let h = `<h3>${hide || ownUnnamed() || wRun() ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      if (!hide) h += worth(k, ECON.incomeMult(happy(k)) * (1 - (disAtW(k) ? disAtW(k).dmg : 0)) * (occW(k) ? occW(k).m : 1) * (cutW(k) ? OCC.cut.output : 1), !(ownUnnamed() || wRun()));
      h += SEASONS.line(k, monthW()) + TERRAIN.line(k, monthW()) + disHTMLW(k);
      const cap = me && me.war && me.war.cap[k], grow = me && me.war && me.war.grow[k];
      h += `<p class="sub">Troops here: <b>${g}</b>${grow ? `, training ${grow.toFixed(2)} a second` : ""}${cap ? (grow ? ` up to ${cap}` : g >= cap ? `, full (${cap}): it only grows past that with troops sent in` : "") : ""}.</p>`;
      if (p && p.home === k && guardOf(k)) h += `<p class="sub">${guardLine(k, g)}. The guard always stays here and fights in every battle here; it grows with the land you hold. If your capital falls, far-off land breaks away.</p>`;
      h += occHTMLW(k) + battleHTML(k) + armiesHTML(k);
      h += moodHTML(k, p) + wonderCardW(k);
      h += pendingFrom === k ? `<button class="wide armed" data-movefrom="">Moving troops: click where they go (click here to cancel)</button>`
        : `<button class="wide" data-movefrom="${k}" ${g >= 2 && !battleAt(k) ? "" : "disabled"}>Move troops from here</button>`;
      if (p && p.home === k) h += techHTMLW(k);
      const bk = pub.builds && pub.builds[k]; // a construction under way here (one at a time)
      h += `<h4 class="wo-t">Bring troops here</h4>` + orderHTML(k, true) + (bk ? "" : `<p class="sub">${SEASONS.buildNote}</p>`) + `<div class="facs">`;
      for (const t of [...Object.keys(FAC), "airfield", "depot"]) {
        if (t === "port" && !COAST[k].length) continue;
        const l = ECON.levelOf(fac(k), t), c = !me ? 0 : l ? ((me.upCost || {})[k] || {})[t] : me.facCost[t];
        const name = t === "airfield" ? WAR.airfield.name : t === "depot" ? WAR.depot.name : FAC[t];
        if (bk && bk.type === t) { h += N.buildCard(k, name, bk, buildRate(k)); continue; }
        h += N.facCard(t, name, l, facDesc, c > 0 ? c : Infinity, bk ? -1 : p ? p.gold : 0);
      }
      return h + "</div>";
    }
    if (o && isAlly(o)) {
      const d = player(o);
      return `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")} <span class="tag ally">Ally</span></h3>` +
        `<p class="sub">Troops here ${aboutW(g, exactG(k))}${fortWord(k)}. You can send troops to help hold it.</p>` + SEASONS.line(k, monthW(), true) + TERRAIN.line(k, monthW()) + occHTMLW(k) + battleHTML(k) + armiesHTML(k) + orderHTML(k, true);
    }
    let h;
    if (o) {
      const d = player(o), al = allianceOfP(o), mineA = myAlliance();
      h = `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")}${d && !d.online ? " (offline)" : ""}</h3>`;
      if (al) h += `<p class="sub">In the alliance ${esc(al.name)}.</p>`;
      else if (mineA && mineA.members.length < pub.allyMax) h += `<button class="wide" data-invite="${o}">Invite ${esc(d?.name || "")} to ${esc(mineA.name)}</button>`;
      h += worth(k);
      h += `<p class="sub">Defenders ${aboutW(defendersOf(k), defExact(k))}${guardOf(k) && !battleAt(k) ? ` (${guardLine(k, aboutW(pub.garrison[k] || 0, exactG(k)))})` : ""}${fortWord(k)}.</p>` + spyHTMLW(k);
      if (d && d.home === k) h += `<p class="sub">Their capital. Its guard never leaves and grows with their land. If it falls, their far-off land breaks away.</p>`;
      if ((pub.revolts || []).some((v) => v.country === k)) h += `<p class="sub warn">Rebellion here. If they don't put it down, it becomes free land.</p>`;
      h += occHTMLW(k);
    } else h = `<h3>Unclaimed land</h3>${worth(k)}<p class="sub">${defExact(k) ? defendersOf(k) : `About ${WAR.rough(defendersOf(k))}`} defenders would fight for it.</p>`;
    h += SEASONS.line(k, monthW(), true) + TERRAIN.line(k, monthW()) + weaponsHTMLW(k) + raidHTMLW(k) + battleHTML(k) + armiesHTML(k);
    if (myRun() && myRun().to === k) return h + planRunW();
    const why = o && whyNot(k);
    return h + (why ? `<p class="sub">${why}</p>` : orderHTML(k, false));
  }
  // ---- battle plans and supply lines (rules in src/data/plans.js, checked by the server) ----
  // sel.plan: the plan being set up, { kind: "waves", waves } or { kind: "combined", arms: { land|sea|air: from, ""
  // left out, unset for the best } }. me.plans.run: a plan being ordered, one name per group. pub.lines: every supply line.
  const PL = window.PLANS;
  let runOverride = null; // what the last answer said about my plan, until the next update catches up
  const myRun = () => (runOverride && Date.now() - runOverride.at < 1500 ? runOverride.run : (me && me.plans && me.plans.run) || null);
  const foeOfMe = (pid) => !!pid && pid !== myId && !isAlly(pid);
  let lineCache = { pub: null, map: new Map() };
  function lineW(k) { // my supply line if I attacked k now (the server works out the same one)
    if (lineCache.pub !== pub) lineCache = { pub, map: new Map() };
    if (lineCache.map.has(k)) return lineCache.map.get(k);
    const ch = charted(), l = PL.supplyLine(k, {
      owns: (x) => pub.owner[x] === myId, lands: () => myLands(),
      next: (x) => { const out = [...(LAND[x] || [])]; for (const w of COAST[x] || []) if (ch.includes(w) && WATERS[w]) for (const c of WATERS[w].coasts) if (c !== x && COUNTRIES[c]) out.push(c); return out; },
      ok: (x) => !!COUNTRIES[x] && !nukedW(x), hostile: (x) => foeOfMe(pub.owner[x]), depot: (x) => ECON.levelOf(fac(x), "depot"),
    });
    lineCache.map.set(k, l);
    return l;
  }
  const lineSupW = (k, n) => PL.lineCost(n, (lineW(k) || { dist: 0 }).dist);
  const myLineTo = (k) => (pub && pub.lines || []).find((l) => l.owner === myId && l.to === k) || null;
  const raidLinesW = (k) => (pub && pub.lines || []).filter((l) => l.path.includes(k) && foeOfMe(l.owner));
  const ARM_WORD = { land: "Land", sea: "Sea", air: "Air" };
  const gSum = (g) => g.reduce((t, x) => t + x.n, 0);
  const gSup = (g, dist) => g.reduce((t, x) => t + WAR.sendSupplies(x.n, x.via), 0) + PL.lineCost(gSum(g), dist);
  function wavesW(o) {
    const w = sel.plan.waves, legs = [{ from: o.from, via: o.via, n: o.n, path: o.route.path }, ...o.also.map((a) => ({ from: a.from, via: a.via, n: a.n }))];
    const split = legs.map((l) => PL.waveSizes(l.n, w)), groups = [];
    for (let i = 0; i < w; i++) groups.push(legs.map((l, j) => ({ ...l, n: split[j][i] })).filter((x) => x.n >= 1));
    return groups;
  }
  // a different country for each of land, sea and air: the most groups, then the most troops
  function armsW(k) {
    const list = sourcesFor(k), picked = sel.plan.arms || (sel.plan.arms = {}), cands = {};
    const viaSecs = (x, via) => x.routes.find((r) => r.via === via).secs;
    for (const via of PL.combined.arms) cands[via] = list.filter((x) => x.routes.some((r) => r.via === via)).sort((a, b) => viaSecs(a, via) - viaSecs(b, via)); // nearest first
    const opts = PL.combined.arms.map((via) => { const s = cands[via].find((x) => x.s === picked[via]); return picked[via] === "" ? [null] : s ? [s, null] : [...cands[via].slice(0, 4), null]; });
    let best = null;
    const walk = (i, got) => {
      if (i === opts.length) { // the most groups, then the earliest landing (the slowest group sets it), then the most troops
        const n = got.filter(Boolean), slow = Math.max(0, ...got.map((x, j) => (x ? viaSecs(x, PL.combined.arms[j]) : 0)));
        const sc = [n.length, -Math.round(slow), n.reduce((t, x) => t + x.g, 0)];
        if (!best || sc[0] > best.sc[0] || (sc[0] === best.sc[0] && (sc[1] > best.sc[1] || (sc[1] === best.sc[1] && sc[2] > best.sc[2])))) best = { sc, got: got.slice() };
        return;
      }
      for (const s of opts[i]) if (!s || !got.includes(s)) { got.push(s); walk(i + 1, got); got.pop(); }
    };
    walk(0, []);
    const arms = [];
    best.got.forEach((x, i) => {
      if (!x) return;
      const via = PL.combined.arms[i], r = x.routes.find((y) => y.via === via);
      arms.push({ from: x.s, via, n: amountOf(sel.amt || "most", x.g), secs: r.secs, path: r.path });
    });
    return { arms, cands, groups: arms.slice().sort((a, b) => b.secs - a.secs).map((a) => [a]) };
  }
  function planPathsW() {
    if (!war() || !sel || sel.type !== "country" || !sel.plan || guarded(sel.key) || battleAt(sel.key)) return null;
    const o = order(sel.key);
    if (!o) return null;
    if (sel.plan.kind === "combined") return armsW(sel.key).arms.map((a) => a.path);
    const pathOf = (from) => (sourcesFor(sel.key).find((x) => x.s === from) || { routes: [] }).routes.find((r) => !r.cap) || null;
    return [o.route.path, ...o.also.map((a) => (pathOf(a.from) || {}).path)].filter(Boolean);
  }
  function planBoxW() {
    const kind = sel.plan ? sel.plan.kind : "none";
    return `<div class="war-plan-box"><div class="wo-h">Battle plan</div><div class="row">` +
      [["none", "Normal attack"], ["waves", "Waves"], ["combined", "Combined assault"]].map(([id, l]) => `<button data-plankind="${id}" class="${kind === id ? "on" : ""}">${l}</button>`).join("") + `</div></div>`;
  }
  function planOrderW(k, o) {
    const dist = (lineW(k) || { dist: 0 }).dist;
    let h = "", groups;
    if (sel.plan.kind === "waves") {
      groups = wavesW(o);
      h += `<div class="row">${[2, 3, 4, 5].map((n) => `<button data-waves="${n}" class="${n === sel.plan.waves ? "on" : ""}">${n} waves</button>`).join("")}</div>`;
      h += `<div class="wa">${groups.map((g, i) => `<div>Wave ${i + 1}: ${gSum(g)} troops, lands in ${fmtS(o.secs + i * PL.waves.gap)}, ${gSup(g, dist)} supplies</div>`).join("")}</div>`;
      h += `<p class="sub">Each wave that joins the battle adds ${PL.waves.boost * 100}% attack, up to ${PL.waves.maxBoost * 100}%, and the defenders can't rally until ${PL.waves.hold} s after the last one. Type the name once per wave, ${groups.length} times in all. A wrong name calls off the waves not yet ordered.</p>`;
    } else {
      const c = armsW(k);
      groups = c.groups;
      for (const via of PL.combined.arms) {
        const arm = c.arms.find((a) => a.via === via), list = sel.plan.armAll ? c.cands[via].slice() : c.cands[via].slice(0, 4);
        if (arm && !list.some((x) => x.s === arm.from)) list.push(c.cands[via].find((x) => x.s === arm.from));
        h += `<div class="row arm-row"><span class="sub">${ARM_WORD[via]}</span>` + (list.length ? list.map((x) => `<button data-arm="${via}" data-armfrom="${x.s}" class="${arm && arm.from === x.s ? "on" : ""}">${COUNTRIES[x.s].name} <small>${x.g} · ${fmtS(x.routes.find((r) => r.via === via).secs)}</small></button>`).join("") +
          `<button data-arm="${via}" data-armfrom="" class="${arm ? "" : "on"}">Leave out</button>` : `<small>${via === "land" ? "None of your countries borders it" : via === "sea" ? "Needs a Port on a charted sea it touches" : "Needs an Airfield in range"}</small>`) + `</div>`;
      }
      if (PL.combined.arms.some((via) => c.cands[via].length > 4)) h += `<button class="wide ghost src-all" data-armall="1">${sel.plan.armAll ? "Show only the nearest" : "Show all your countries for each"}</button>`;
      if (groups.length < 2) return h + `<p class="sub warn">A combined assault needs at least two groups from different countries: by land from a neighbour, by sea from a Port, by air from an Airfield.</p>`;
      const secs = Math.max(...groups.map((g) => g[0].secs));
      h += `<div class="wa">${groups.map((g) => `<div>${ARM_WORD[g[0].via]}: ${g[0].n} troops from ${COUNTRIES[g[0].from].name}, ${gSup(g, dist)} supplies</div>`).join("")}</div>`;
      h += `<p class="sub">They all land together in ${fmtS(secs)}. Two groups landing within ${PL.combined.together} s of each other attack ${PL.combined.boost[2] * 100}% harder, all three ${PL.combined.boost[3] * 100}%. Type the name once per group, ${groups.length} times in all, the slowest first. A wrong name calls off the groups not yet ordered.</p>`;
    }
    const total = groups.reduce((t, g) => t + gSum(g), 0), boost = PL.planBoost(sel.plan.kind, groups.length);
    if (!total) return h + `<p class="sub warn">Not enough troops there.</p>`;
    const vias = groups.flat().map((x) => x.via), land = TERRAIN.worstLanding(vias, holdsNextW(k)); // a hard landing
    const fc = WAR.forecast(total, defendersOf(k), { fort: ECON.levelOf(fac(k), "fort"), aMorale: me ? me.morale : ECON.moraleRest, aBoost: TECH.attackMult(techLvW()) * spyBoostW(pub.owner[k]) * SEASONS.attackMult(k, monthW()) * boost, dBoost: TERRAIN.defendMult(k), land, g: guardAt(k) });
    h += `<p class="sub fc ${fc.win ? "win" : "lose"}">${fcText(fc, defExact(k), `Forecast with the plan's +${Math.round((boost - 1) * 100)}%`, "Send more.")}</p>` + landNoteW(k, vias, land);
    return h + `<p class="sub"><b>Type its name</b> to order the first ${sel.plan.kind === "waves" ? "wave" : "group"} (${gSum(groups[0])} troops, ${gSup(groups[0], dist)} supplies).</p>`;
  }
  function planRunW() {
    const run = myRun(), waves = run.kind === "waves";
    let h = `<div class="wo"><div class="wo-h">Battle plan: ${waves ? "waves" : "combined assault"}</div><div class="wa">`;
    (run.groups || []).forEach((g, i) => {
      const what = waves ? `Wave ${i + 1}` : `${ARM_WORD[g[0].via]} from ${COUNTRIES[g[0].from].name}`;
      h += `<div>${what}: ${gSum(g)} troops, ${i < run.i ? "sent" : i === run.i ? "type the name to order it" : "waiting for your order"}</div>`;
    });
    return h + `</div><p class="sub">Type the name to order ${waves ? `wave ${run.i + 1}` : "the next group"}. Esc calls off the rest; the ones on their way still go.</p></div>`;
  }
  // a battle's plan bonus, the defenders' rally block, and whether the attackers are cut off
  function planNoteW(b) {
    let h = "";
    if ((b.planBonus || 1) > 1) h += `<p class="sub">Battle plan: the attackers fight ${Math.round((b.planBonus - 1) * 100)}% harder.</p>`;
    if (sideIn(b) === "d" && (b.noRally || 0) > tNow()) h += `<p class="sub warn">Fresh waves keep landing: your side can rally in ${Math.ceil(b.noRally - tNow())} s.</p>`;
    const l = (pub.lines || []).find((x) => x.owner === b.att && x.to === b.country);
    if (l && l.cut) h += `<p class="sub${b.att === myId ? " warn" : ""}">${b.att === myId ? "Your army is cut off" : "The attackers are cut off"}: they lose ${PL.attrition.share * 100}% every ${PL.attrition.every} s and fight at ${PL.outPower}.</p>`;
    else if (b.att === myId && me && me.supplies <= 0) h += `<p class="sub warn">Out of supplies: your army loses ${PL.attrition.share * 100}% every ${PL.attrition.every} s and fights at ${PL.outPower}.</p>`;
    return h;
  }
  function raidHTMLW(k) {
    if (!war() || guarded(k) || !raidLinesW(k).length) return "";
    const p = myPlayer(), gold = p ? p.gold : 0, at = (me && me.plans && me.plans.raidAt) || 0, range = inRangeW(k);
    const why = !range ? "Out of range: it needs to be near your capital or an Airfield" : at > now() ? `Raiders regrouping, ${Math.ceil((at - now()) / 1000)} s` : gold < PL.raid.gold ? `Needs ${PL.raid.gold} gold` : "";
    const names = [...new Set(raidLinesW(k).map((l) => esc(player(l.owner)?.name || "?")))].join(" and ");
    return `<div class="weapons"><button class="wide" data-weapon="raid" ${why ? "disabled" : ""}>Raid the supply line<small>${why || `${names}'s supply line runs through here. Cuts it for ${PL.raid.cut} s. ${PL.raid.gold} gold`}</small></button></div>`;
  }
  // ---- occupation and encirclement (rules in src/data/occupation.js; the server works them out and sends pub.occ,
  // pub.cut and my uprisings in me.occNews). Everyone's is public. ----
  const OCC = window.OCC;
  const occW = (k) => { const r = war() && pub && pub.occ && pub.occ[k]; return r && r.o === pub.owner[k] ? r : null; };
  const cutW = (k) => !!(war() && pub && pub.cut && pub.cut[k] && pub.cut[k] === pub.owner[k]);
  function occHTMLW(k) {
    const r = occW(k), m = mine(k);
    return (r ? OCC.occLine(r.m, r.left, r.min, m ? pub.garrison[k] || 0 : 0, m) : "") + (cutW(k) ? OCC.cutLine(m) : "");
  }
  let cutSeenW = null, occSeenT = null; // my countries cut off at the last update; the last uprising shown
  function occNewsW() {
    if (!war() || !me) { cutSeenW = null; return; }
    const now_ = new Set(Object.keys(pub.cut || {}).filter((k) => cutW(k) && mine(k)));
    if (cutSeenW) {
      const p = myPlayer(), cut = [...now_].filter((k) => !cutSeenW.has(k));
      const back = p && p.home && mine(p.home) ? [...cutSeenW].filter((k) => !now_.has(k) && mine(k)) : [];
      if (cut.length) {
        snd("beep");
        N.logWhere(cut.length === 1 ? "One of your countries is cut off from your capital." : `${cut.length} of your countries are cut off from your capital.`, cut, "CUT OFF");
      }
      if (back.length) N.logWhere(back.length === 1 ? "One of your countries is reconnected to your capital." : `${back.length} of your countries are reconnected to your capital.`, back, "RECONNECTED", "ok");
    }
    cutSeenW = now_;
    const news = (me.occNews || []).slice().sort((a, b) => a.t - b.t);
    if (occSeenT === null) occSeenT = news.length ? news[news.length - 1].t : 0; // older ones were shown before a reload
    for (const n of news) {
      if (n.t <= occSeenT) continue;
      occSeenT = n.t;
      snd("police");
      map.alarm(N.placeXY(n.k), "UPRISING", 5000);
      N.logWhere("Partisans rose up in one of your countries. It's unclaimed now.", [n.k], "UPRISING");
      feedback("Partisans rose up in one of your countries and drove your troops out. It's unclaimed now.", "bad");
    }
  }
  // my lines that were just cut: an alert, once each time
  const cutSeen = new Map();
  function lineNews() {
    const mineL = (pub.lines || []).filter((l) => l.owner === myId), ids = new Set();
    for (const l of mineL) {
      ids.add(l.id);
      if (l.cut && !cutSeen.get(l.id)) {
        snd("raid");
        map.alarm(xyOf(l.to), "CUT OFF", 3000, { below: true });
        const o = pub.owner[l.to];
        feedback(`Your army attacking ${o ? `${esc(player(o)?.name || "someone")}'s land` : "unclaimed land"} is cut off${l.cut === "raid" ? " by a raid" : ": enemy land lies on its supply line"}. It loses ${PL.attrition.share * 100}% of its troops every ${PL.attrition.every} s and fights at ${PL.outPower} until the line is open again.`, "bad");
      }
      cutSeen.set(l.id, !!l.cut);
    }
    for (const id of [...cutSeen.keys()]) if (!ids.has(id)) cutSeen.delete(id);
  }
  // a plan's answer: the target stays selected while more groups wait for their names
  function planHandle(r, k) {
    runOverride = { at: Date.now(), run: r.ok ? r.run || null : null };
    if (r.ok) snd("launch");
    handle(r, k, true);
    if (r.ok && r.run) { sel = { type: "country", key: k }; render(); }
  }
  // ---- research in the capital, air strikes and the bomb (rules in src/data/tech.js, checked by the server) ----
  let nukeCount = 0, voidNoted = false, moonNoted = false;
  const nukedW = (k) => !!(pub && pub.nuked && pub.nuked.includes(k));
  const techLvW = () => (me && me.tech && me.tech.lv) || {};
  function handleGrade(g) {
    if (g.right) { Mastery.record(g.key, true, assisted.has(g.key)); missedOnce.delete(g.key); assisted.delete(g.key); }
    else if (!missedOnce.has(g.key)) { Mastery.record(g.key, false); missedOnce.add(g.key); }
  }
  // the secret research shows once every country on the map is gold in the Atlas (the server takes the page's word)
  const allGoldW = () => TECH.allGold(Object.keys(COUNTRIES), (k) => Mastery.level(k));
  // and Moonshot once you hold every country of one continent (the server checks that itself)
  const continentW = () => (pub ? TECH.continentHeld(Object.keys(COUNTRIES), (k) => COUNTRIES[k].region, (k) => mine(k) || (pub.nuked || []).includes(k)) : null);
  const secretsW = () => ({ void: allGoldW(), moon: !!continentW() });
  function techHTMLW(home) {
    if (!me || !me.tech) return "";
    const T = me.tech, lv = T.lv, g = pub.garrison[home] || 0, p = myPlayer();
    let h = `<div class="tech"><div class="wo-h">Research</div>`;
    if (T.busy) {
      const left = Math.max(0, T.busy.until > 1e11 ? (T.busy.until - now()) / 1000 : T.busy.until - calW()); // calendar seconds (old servers: ms)
      h += `<div class="tech-busy"><span>${TECH.get(T.busy.key).name}: ${CAL.span(left)} left, done ${CAL.at(calW() + left).label}</span><i style="width:${100 - (100 * left) / T.busy.secs}%"></i></div>`;
    } else h += `<p class="sub">Costs troops from your capital, gold and supplies. One project at a time.</p>`;
    h += `<div class="tech-list">`;
    const gold = secretsW();
    for (const t of TECH.list) {
      if (!TECH.shows(t, lv, T.busy, gold)) continue;
      const l = lv[t.key] || 0, blocked = TECH.blocked(lv, t.key, gold), c = TECH.costOf(t.key, l);
      const tag = t.max > 1 ? ` <em>${l}/${t.max}</em>` : l ? " <em>Done</em>" : "";
      if (l >= t.max) { h += `<div class="tech-node done"><b>${t.name}${tag}</b><small>${t.desc(l)}</small></div>`; continue; }
      const short = T.busy ? "Another project is under way." : blocked ? null : g < c.troops + 1 ? `Needs ${c.troops} troops in your capital.` : p && p.gold < c.gold ? `Needs ${c.gold} gold.` : me.supplies < c.supplies ? `Needs ${c.supplies} supplies.` : null;
      h += `<button class="tech-node${blocked ? " locked" : ""}${t.key === "nuke" ? " big" : ""}${t.secret ? " big secret" : ""}" data-tech="${t.key}" ${blocked || short ? "disabled" : ""} title="${short || ""}">` +
        `<b>${t.name}${tag}</b><small>${t.desc(l + 1)}</small><span>${blocked || `${c.troops} troops · ${c.gold} gold · ${c.supplies} supplies · ${CAL.span(TECH.timeOf(t.key, l, WONDERS.researchSecs, myWonders()))}`}</span></button>`;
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
    if (myRun() && (!sel || sel.type !== "country" || sel.key === myRun().to)) { const r = myRun(); return `<b>Battle plan:</b> type the target's name to order ${r.kind === "waves" ? `wave ${r.i + 1} of ${r.groups.length}` : `group ${r.i + 1} of ${r.groups.length}`}. Esc calls off the rest.`; }
    if (sel && sel.raid) return `<b>Raid:</b> name this country to send the raiders (${PL.raid.gold} gold). Click it again to cancel.`;
    if (sel && sel.strike) return `<b>Air strike:</b> name this country to send the bombers (${TECH.strike.gold} gold, ${TECH.strike.supplies} supplies). Click it again to cancel.`;
    const rb = rallyBattle();
    if (rb) return rb.def === myId ? "<b>Battle:</b> name the flashing country to rally its defenders." : "<b>Ally in battle:</b> name the flashing country to rally its defenders.";
    const oc = !sel && myClashes().find(canRallyClash);
    if (oc) return `<b>Clash:</b> your troops met ${player(clashSide(oc) === "a" ? oc.def : oc.att)?.name || "an enemy"}'s on the way. Name ${clashPlace(oc)} where they're fighting to rally them.`;
    if (myRevolt()) return `<b>${myRevolt().rebellion ? "Rebellion" : "Revolt"}:</b> name the flashing country before it breaks away.`;
    if (disNewW()) return `<b>${DIS.get(disNewW().type).name}:</b> name the flashing country to send help.`;
    if (spyRunW()) return spyPromptW();
    if (wRun()) return wonderPromptW();
    if (sel && sel.fest && mine(sel.key)) return `<b>Festival:</b> type this country's name to hold it (${me ? me.festCost : "?"} gold).`;
    if (!myLands().length) {
      const lead = hadLands ? "Your empire fell. " : "";
      return sel && sel.type === "country" && !pub.owner[sel.key] ? `${lead}Type this country's name to start your empire here.` : `${lead}World War: pick a starting country. Click any unclaimed one.`;
    }
    const inc = incomingAll()[0];
    if (inc && (!sel || sel.type === "alliance")) return `<b>Enemy army:</b> it reaches the flashing country in ${fmtS(etaOf(inc))}. Click it and bring troops in.`;
    if (pendingFrom && mine(pendingFrom)) return `<b>Move troops:</b> click the country they go to from ${COUNTRIES[pendingFrom].name}.`;
    if (sel && sel.trade && tradeForm) return "<b>Trade:</b> fill in both sides, or click a country on the map to add it.";
    if (!sel || sel.type === "alliance") return "World War: click a lit country to send an army there, or one of yours to move troops.";
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `${WATERS[k].name} is charted. Ships from your Ports can cross it.`;
      if (canChart(k)) return `Name this water to chart it (${me ? me.chartCost : "?"} gold). Armies can then sail across it.`;
      return "You need a Port on this water's coast to chart it.";
    }
    const b = battleAt(k);
    if (b && b.att === myId && canRally(b)) return "<b>Your battle:</b> name it to rally your army (once).";
    if (mine(k) && disAtW(k) && !disAtW(k).named) return `<b>${DIS.get(disAtW(k).type).name}:</b> name this country to send help.`;
    if (mine(k)) return "Your land. Pick where to bring troops from, then press Send.";
    if (isAlly(pub.owner[k])) return "Your ally's land. Send troops to help hold it.";
    const why = pub.owner[k] && whyNot(k);
    if (why) return why;
    const o = order(k);
    if (!o) return "No army of yours can reach it yet.";
    const cd = me && me.cooldown[k] ? Math.ceil((me.cooldown[k] - now()) / 1000) : 0;
    if (cd > 0) return `Scouts regrouping. ${cd}s.`;
    if (sel.plan && !(sel.stops && sel.stops.length) && !battleAt(k)) return `<b>Battle plan:</b> type its name to order the first ${sel.plan.kind === "waves" ? "wave" : "group"}. You type it once per ${sel.plan.kind === "waves" ? "wave" : "group"}.`;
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
      const back = armiesList().find((a) => a.retreat && a.from === k); // a side that broke, falling back (WAR.broken)
      if (mine(k)) {
        snd("held"); map.ping(N.placeXY(k), COUNTRIES[k].name, "claim", 2500);
        feedback(`Victory. ${COUNTRIES[k].name} is yours.` + (back && back.owner !== myId ? ` The defenders broke; ${aboutW(back.n, !back.est)} fell back to one of their countries.` : ""), "ok");
      } else if (back && back.owner === myId) { snd("lost"); feedback(`Your army broke and is falling back (${back.n} troops).`, "bad"); }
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
  function showTrouble(k, label, ms) { // mark it until it's over; the map stays put (clicking the alert box takes you there)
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
      const back = t.kind === "battle" && armiesList().find((a) => a.retreat && a.from === k); // a side that broke (WAR.broken)
      const why = !back ? "" : back.owner === myId ? ` Your defenders broke; ${back.n} fell back to ${ownUnnamed() ? "one of your countries" : COUNTRIES[back.to].name}.` : ok ? " The attackers broke and are falling back." : "";
      if (!t.ally) feedback(ENDED[t.kind][ok ? 0 : 1] + why, ok ? "ok" : "bad");
      if (k === alarmKey) clearTrouble();
    }
    for (const k in now_) if (!troubles[k] && now_[k].kind === "revolt") snd("police");
    troubles = now_;
  }

  // ---------- drawing ----------
  // World War: the date in the HUD, frost and rain on the map (src/data/seasons.js), a marker on each construction
  // of mine, and a note when one is finished
  let myBuilds = {};
  const facName = (t) => (t === "airfield" ? WAR.airfield.name : t === "depot" ? WAR.depot.name : FAC[t] || t);
  function seasonsDraw() {
    const on = active && war();
    $("#stat-date").hidden = !on;
    const keys = on ? map.countryKeys.filter((k) => !nukedW(k)) : [], m = monthW();
    map.setShade("frost", SEASONS.frostKeys(keys, m));
    map.setShade("wet", SEASONS.wetKeys(keys, m));
    map.setShade("occ", on ? Object.keys(pub.occ || {}).filter((k) => occW(k)) : []); // occupation and cut-off land
    map.setShade("cut", on ? Object.keys(pub.cut || {}).filter(cutW) : []);
    const mineB = on ? Object.entries(pub.builds || {}).filter(([, b]) => b.owner === myId) : [];
    map.setMarks(mineB.map(([k, b]) => ({ key: k, frac: 1 - b.left / b.total })));
    if (!on) { myBuilds = {}; return; }
    const d = SEASONS.hudText(calW());
    $("#s-date").textContent = d.date; $("#s-season").textContent = d.note; $("#stat-date").title = SEASONS.hudTip;
    for (const k in myBuilds) {
      const b = myBuilds[k];
      if ((pub.builds || {})[k] || !mine(k) || ECON.levelOf(fac(k), b.type) < b.to) continue; // still going, lost, or called off
      feedback(`${b.to > 1 ? `${facName(b.type)} level ${b.to}` : facName(b.type)} finished.`, "ok");
      snd("claim");
      map.ping(map.centroid(k), "Built", "claim", 1800);
    }
    myBuilds = Object.fromEntries(mineB);
  }
  let raf = 0;
  // setTimeout, not requestAnimationFrame: background tabs must keep up with sieges too
  function render() { if (!raf) raf = setTimeout(() => { raf = 0; draw(); }, 16); }
  function draw() {
    if (!active || !pub) return;
    if (warView) { warView.plan(planPath()); warView.plans(planPathsW()); } // the route being planned, a battle plan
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
        "data-flash": (def && def.country === k) || (wb && wb.country === k) || (!wb && inc && inc.to === k) ? "siege" : rv && rv.country === k ? "unrest" : wRun() && wRun().now === k ? "wonder" : disNewW() && disNewW().k === k ? "unrest" : false,
        "data-fort": o && fac(k).fort ? "1" : false,
        "data-mood": o !== myId ? false : rv && rv.country === k ? "revolt" : happy(k) < 30 ? "angry" : false,
      });
    }
    WONDERS.draw(map, WONDERS.list.filter((w) => wonderAtW(w.key)).map((w) => ({ key: w.key, at: wonderAtW(w.key) })), wRun() ? wRun().now : null);
    seasonsDraw();
    wonderWatch();
    DIS.draw(map, war() ? disMarksW() : []);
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
      `<div class="pl${r.id === myId ? " me" : ""}${isAlly(r.id) ? " al" : ""}${r.online ? "" : " off"}" data-pid="${r.id}"><i style="background:${r.color}"></i><span class="pn">${esc(r.name)}${r.id === myId ? " (you)" : ""}${allianceOfP(r.id) ? `<small class="pa">${esc(allianceOfP(r.id).name)}</small>` : ""}${r.wins ? `<small class="pw" title="Simulations won">${r.wins} won</small>` : ""}</span>${tradeRowBtn(r)}<span class="pc">${r.lands}</span></div>`).join("") +
      (more > 0 ? `<div class="pl-more">and ${more} more</div>` : "") +
      `<div class="pl-w"><span>World claimed ${claimed}/${pub.total}</span><span>war at ${pub.endAt}</span></div>` +
      `<div class="pl-bar"><i style="width:${(100 * claimed) / pub.total}%"></i><b style="left:${(100 * pub.endAt) / pub.total}%"></b></div>`;
    spyDraw();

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
    if (war()) lineNews();
    occNewsW(); // cut off, reconnected, partisans rose up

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
      seenClash.set(c.id, { army: s === "a" ? c.aArmy : c.dArmy, foe, dest: s === "a" ? c.aTo : c.dTo }); // dest: to find its retreat
      snd("raid");
      map.alarm(c.xy, "CLASH", 3000, { below: true });
      feedback(`Your troops (${Math.round(s === "a" ? c.a : c.d)}) ran into ${foe}'s army (${Math.round(s === "a" ? c.d : c.a)}) on the way. Name ${clashPlace(c)} where they're fighting to rally your side.`, "bad");
    }
    for (const [id, v] of seenClash) {
      if (live.has(id)) continue;
      seenClash.delete(id);
      const w = armiesList().find((a) => a.id === v.army && a.owner === myId && !a.retreat);
      const back = !w && armiesList().find((a) => a.retreat && a.owner === myId && a.from === v.dest); // it broke and falls back
      if (w) { snd("held"); feedback(`Your troops beat ${v.foe}'s on the way. ${w.n} carry on.`, "ok"); }
      else if (back) { snd("lost"); feedback(`${v.foe}'s army beat your troops on the way. Your army broke and is falling back (${back.n} troops).`, "bad"); }
      else { snd("lost"); feedback(`${v.foe}'s army beat your troops on the way.`, "bad"); }
    }
    for (const b of war() ? pub.battles || [] : []) {
      if (b.att !== myId || seenFights.has(b.country + b.start)) continue;
      seenFights.add(b.country + b.start);
      if (alarmKey) continue; // trouble at home comes first
      if (!sel || sel.type !== "country" || sel.key === b.country) sel = { type: "country", key: b.country };
    }
    shipMarks();
    const A = $("#alert");
    const ab = myAttack();
    alertKey = null;
    disTooSlowW();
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
      $("#alert-text").textContent = def.tries >= 2 ? "Out of chances. Brace for it." : forAlly ? "Type the name of the flashing country to help break the siege. Click here to see where." : "Type the name of the flashing country to break the siege. Click here to see where.";
      $("#alert-bar").style.width = Math.max(0, (100 * (def.ends - now())) / (def.ends - def.started)) + "%";
    } else if (wb) { // World War: a battle on my land or an ally's
      if (shownSiege !== "b" + wb.country + wb.start) {
        shownSiege = "b" + wb.country + wb.start;
        showTrouble(wb.country, "BATTLE", 600e3);
        if (!N.coarse) ui.input.focus();
      }
      A.hidden = false;
      A.dataset.kind = "siege";
      const an = player(wb.att)?.name || "Someone";
      $("#alert-kind").textContent = wb.def !== myId ? `Ally in battle: ${an} is attacking ${player(wb.def)?.name || "your ally"}` : `Battle: ${an} is attacking your land`;
      $("#alert-text").textContent = `Defenders ${Math.round(wb.d)} against ${Math.round(wb.a)}. ` + (canRally(wb) ? (wb.dTries ? "Wrong once. One more try to rally them." : "Name the flashing country to rally them. Click here to see where.")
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
      $("#alert-text").textContent = rv.tries ? "Wrong once. One more try." : `${rv.cause || "Your people are angry."} Name the flashing country before it breaks away. Click here to see where.`;
      $("#alert-bar").style.width = Math.max(0, (100 * (rv.ends - now())) / (rv.ends - rv.started)) + "%";
    } else if (disNewW()) { // World War: a natural disaster on my land, waiting to be named
      const dn = disNewW(), T = DIS.get(dn.type);
      if (shownSiege !== "dis" + dn.k + dn.type) {
        shownSiege = "dis" + dn.k + dn.type;
        snd("beep");
        showTrouble(dn.k, T.label, Math.max(0, dn.dueAt - now()));
        if (!N.coarse) ui.input.focus();
      }
      countdown(dn.dueAt);
      A.hidden = false;
      A.dataset.kind = "disaster";
      $("#alert-kind").textContent = T.name;
      $("#alert-text").textContent = dn.tries ? "Wrong once. One more try to send help." : `${T.a} hit one of your countries. Name the flashing country within ${DIS.respondSecs} s to send help. Click here to see where.`;
      $("#alert-bar").style.width = Math.max(0, (100 * (dn.dueAt - now())) / (DIS.respondSecs * 1000)) + "%";
    } else if (creatureW()) { // the sea creature: anyone can drive it back by naming its water
      const cr = creatureW(), left = Math.max(0, cr.until - calW());
      if (shownSiege !== "cr" + cr.water + cr.until) {
        shownSiege = "cr" + cr.water + cr.until;
        snd("raid");
        if (alarmOff) alarmOff();
        alarmOff = map.alarm(N.placeXY(cr.water), "CREATURE", left * 1000 + 1500); alarmKey = cr.water;
        if (!N.coarse) ui.input.focus();
      }
      countdown(now() + left * 1000);
      A.hidden = false;
      A.dataset.kind = "disaster";
      $("#alert-kind").textContent = "Sea creature";
      $("#alert-text").textContent = `Something huge is wrecking the coasts of the flashing water. Anyone can name the water to drive it back. ${Math.ceil(left)} s. Click here to see where.`;
      $("#alert-bar").style.width = Math.max(0, (100 * left) / DIS.creature.secs) + "%";
    } else if (contactW()) { // First Contact: everyone fires on the ships by naming the countries under them
      const K = contactW(), ships = K.ships, up = liveShips().length, left = Math.max(0, K.until - calW());
      A.hidden = false;
      A.dataset.kind = "siege";
      $("#alert-kind").textContent = `First Contact: ${up} of ${ships.length} ${ships.length === 1 ? "ship" : "ships"} still up`;
      $("#alert-text").textContent = `Name a country with a ship over it to fire. Bring down at least half before ${CAL.at(K.until).label} (${CAL.span(left)}), or the world falls.`;
      $("#alert-bar").style.width = (100 * ships.reduce((a, x) => a + x.hp, 0)) / Math.max(1, ships.length * K.hp) + "%";
    } else if (inc) { // World War: an enemy army on its way to my land or an ally's
      if (shownSiege !== "i" + inc.to) {
        shownSiege = "i" + inc.to;
        showTrouble(inc.to, "INCOMING", 600e3);
      }
      countdown(inc.arr * 1000);
      A.hidden = false;
      A.dataset.kind = "siege";
      const an = player(inc.owner)?.name || "Someone", more = incomingAll().length - 1;
      $("#alert-kind").textContent = `${mine(inc.to) ? "Incoming" : "Ally attacked"}: ${an} is sending ${aboutW(inc.n, !inc.est)} troops ${VIA[inc.via]}`;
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
    panel();
    tradeDraw();
  }
  setInterval(() => { if (active && pub) render(); }, 400);

  function prompt() {
    if (pub && pub.paused) return "<b>Paused:</b> the host has stopped the clock. Moves wait until they resume.";
    if (war()) return warPrompt();
    const def = defending();
    if (def) return def.defender === myId ? "<b>Siege:</b> name the flashing country." : "<b>Ally under siege:</b> name the flashing country to help.";
    if (myRevolt()) return `<b>${myRevolt().rebellion ? "Rebellion" : "Revolt"}:</b> name the flashing country before it breaks away.`;
    if (spyRunW()) return spyPromptW();
    if (wRun()) return wonderPromptW();
    if (sel && sel.fest && mine(sel.key)) return `<b>Festival:</b> type this country's name to hold it (${me ? me.festCost : "?"} gold).`;
    if (!myLands().length) {
      const lead = hadLands ? "Your empire fell. " : "";
      return sel && sel.type === "country" && !pub.owner[sel.key]
        ? `${lead}Type this country's name to start your empire here.`
        : `${lead}Pick a starting country: click any unclaimed one.`;
    }
    if (sel && sel.trade && tradeForm) return "<b>Trade:</b> fill in both sides, or click a country on the map to add it.";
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
      return why || armyBlock() || `Name it to lay siege (${troopCost(pub.costs[k] * spyCutW(pub.owner[k]))} troops, ${supCost(true)} supplies). ${esc(player(pub.owner[k])?.name || "They")} would get ${secs(siegeTime(pub.owner[k], k))} to answer.${armyRisk()}`;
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
    const html = panelHTML() + tradeLink() + wonderExtraW();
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
    if (sel.trade && tradeForm) return tradeHTML();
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
      let h = `<h3>${hide || ownUnnamed() || wRun() ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      if (!hide) h += worth(k, ECON.incomeMult(happy(k)));
      if (p && p.home === k && guardOf(k)) h += `<p class="sub">Capital guard ${guardAt(k)}: it never leaves, grows with the land you hold, and adds ${guardAt(k)} to the cost of a siege here. If your capital falls, far-off land breaks away.</p>`;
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
      h += `<p class="sub">${guardOf(k) ? guardLine(k, g) : `Garrison ${g}`}${fortWord(k)}. Siege cost ${pub.costs[k]} troops${spyRingW(o) ? ", less 20% for your spy ring" : ""}.${d && !d.online ? " Offline players are 50% harder to attack." : ""}</p>`;
      if (d && myPlayer()) h += `<p class="sub">Your ${myPlayer().troops} troops against their ${d.troops}${guardAt(k) ? ` and the capital guard's ${guardAt(k)}` : ""}: they'd get ${secs(siegeTime(o, k))} to answer. More troops means less time for them.</p>`;
      if (s) h += `<p class="sub">Under siege by ${esc(player(s.attacker)?.name || "?")}.</p>`;
      h += spyHTMLW(k);
      if (d && d.home === k) h += `<p class="sub">Their capital. Its guard grows with their land and is part of the siege cost. If it falls, their far-off land breaks away.</p>`;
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
    const pl = ECON.levelOf(fac(k), "plaza");
    const t = Math.min(100, ECON.target({ plaza: pl, hops, over, short }) + WONDERS.effects(myWonders()).happy);
    const why = [hops ? `${hops} ${hops === 1 ? "hop" : "hops"} from your capital` : "your capital", pl > 1 ? `a level ${pl} Plaza` : pl ? "a Plaza" : "",
      over ? `${over} over your limit` : "", short ? "no supplies" : ""].filter(Boolean).join(", ");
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
    if (b.dataset.act === "festival") {
      sel = { type: "country", key: sel.key, fest: true };
      feedback("Type the country's name to hold the festival.", "info");
      if (!N.coarse) ui.input.focus();
      return render();
    }
    if (b.dataset.act === "repair") {
      const r = await move("disasterRepair", { country: sel.key });
      snd(r.ok ? "launch" : "wrong");
      feedback(r.msg, r.ok ? "ok" : "bad");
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
    else if (d.tech) r = await move("research", { tech: d.tech, gold: allGoldW() });
    else if (d.spy) { r = await move("spyStart", { country: d.spy }); if (r.ok) { snd("launch"); if (!N.coarse) ui.input.focus(); } }
    else if (d.spyStop !== undefined) r = await move("spyStop");
    else if (d.weapon === "strike") { sel = { type: "country", key: sel.key, strike: true }; feedback("Name the country to send the bombers.", "info"); if (!N.coarse) ui.input.focus(); return render(); }
    else if (d.weapon === "nuke") { nukeCount = 0; r = await move("nukeStart", { country: sel.key, silver: Mastery.level(sel.key) >= TECH.nuke.silver }); if (r.ok) { snd("raid"); if (!N.coarse) ui.input.focus(); } }
    else if (d.weapon === "stop") r = await move("nukeStop");
    else if (d.weapon === "raid") { if (guarded(sel.key) || !raidLinesW(sel.key).length) return render(); sel = { type: "country", key: sel.key, raid: true }; feedback("Name the country to send the raiders.", "info"); if (!N.coarse) ui.input.focus(); return render(); }
    else if (d.plankind) { sel.plan = d.plankind === "none" ? null : { kind: d.plankind, waves: (sel.plan && sel.plan.waves) || 3, arms: {} }; return render(); }
    else if (d.waves) { if (sel.plan) sel.plan.waves = Number(d.waves); return render(); }
    else if (d.armall) { if (sel.plan) sel.plan.armAll = !sel.plan.armAll; return render(); }
    else if (d.arm) { if (sel.plan) sel.plan.arms[d.arm] = d.armfrom; return render(); }
    else if (d.plan) { // planning a route
      if (d.plan === "start") { sel.planning = true; sel.stops = sel.stops || []; const o = order(sel.key); if (o) { sel.src = o.from; feedback(`Click the countries the army from ${COUNTRIES[o.from].name} should pass through, in order.`, "info"); } }
      if (d.plan === "done") sel.planning = false;
      if (d.plan === "undo") (sel.stops || []).pop();
      if (d.plan === "clear") { sel.stops = []; sel.planning = false; }
      return render();
    }
    else if (d.allsrc) { sel.allSrc = !sel.allSrc; return render(); }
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
    else if (b.dataset.cancelbuild) r = await move("cancelBuild", { country: b.dataset.cancelbuild });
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

  // ---------- spies (rules in src/data/spies.js, checked by the server) ----------
  // Send a spy into another player's land (not an ally's) and name the places around it that the server asks for,
  // one at a time. All right: a spy ring with their numbers in a Spy report, and a 20% edge against them.
  const SPY = window.SPY;
  const spyRunW = () => (me && me.spy && me.spy.run) || null;
  const spyRingW = (pid) => (me && me.spy && pid ? me.spy.rings.find((r) => r.id === pid && r.until > now()) : null) || null;
  const spyCutW = (pid) => (spyRingW(pid) ? SPY.cut : 1);
  const spyBoostW = (pid) => (spyRingW(pid) ? SPY.boost : 1);
  let spyAtShown = null, spyNoteT = Date.now(), spyRingsSeen = new Map(); // what's been shown already
  function spyReportHTML(pid) {
    const r = spyRingW(pid), d = player(pid);
    if (!r) return "";
    const left = Math.max(0, (r.until - now()) / 1000), R = r.report;
    let h = `<div class="tech-busy"><span>Spy ring: ${fmtS(Math.ceil(left))} left</span><i style="width:${(100 * left) / SPY.ringSecs}%"></i></div>` +
      `<p class="sub"><b>Spy report on ${esc(d?.name || "?")}:</b> ${R.gold} gold, ${R.troops} troops, ${R.supplies} supplies, morale ${R.morale}, ${R.lands} ${R.lands === 1 ? "country" : "countries"}.</p>`;
    if (R.tech) {
      const done = TECH.list.filter((t) => R.tech[t.key]).map((t) => `${t.name}${t.max > 1 ? " " + R.tech[t.key] : ""}`);
      h += `<p class="sub">Research: ${done.length ? done.join(", ") : "nothing yet"}${R.busy ? `. Working on ${TECH.get(R.busy).name}` : ""}.</p>`;
    }
    return h + `<p class="sub">${war() ? "Your armies fight 20% harder against them." : "Sieges on their land cost 20% less."}</p>`;
  }
  // the spy card on another player's land: send one, the spy at work, or the report
  function spyHTMLW(k) {
    const o = pub.owner[k], d = player(o);
    if (!o || o === myId || isAlly(o) || !myLands().length || !me || !me.spy) return "";
    const run = spyRunW(), h = `<div class="war-order"><div class="wo-h">Spies</div>`;
    if (run && run.owner === o) return h + `<p class="sub">Your spy is in ${esc(d?.name || "their")}'s land: ${run.i} of ${run.n} places named.</p><button class="wide" data-spy-stop>Call the spy home<small>The ${SPY.gold} gold is spent either way</small></button></div>`;
    if (spyRingW(o)) return h + spyReportHTML(o) + `</div>`;
    const caught = me.spy.caught[o] ? Math.ceil((me.spy.caught[o] - now()) / 1000) : 0, p = myPlayer();
    const why = run ? "Your other spy is still at work." : caught > 0 ? `${esc(d?.name || "They")} caught your last spy. Try again in ${caught} s.` : p && p.gold < SPY.gold ? `Needs ${SPY.gold} gold.` : "";
    return h + `<button class="wide" data-spy="${k}" ${why ? "disabled" : ""}>Send a spy (${SPY.gold} gold)<small>${why || `Name up to ${SPY.names} places around this country, one at a time. All right: a spy ring on ${esc(d?.name || "them")} for ${SPY.ringSecs / 60} minutes. One wrong: the spy is caught and they're told.`}</small></button></div>`;
  }
  function spyPromptW() {
    const run = spyRunW();
    if (!run) return null;
    return `<b>Spy in ${esc(player(run.owner)?.name || "their")}'s land:</b> name the highlighted ${WATERS[run.at] ? "water" : "neighbour"} (${run.i + 1} of ${run.n}). No hints.`;
  }
  async function spySubmit(text) {
    const r = await move("spyName", { answer: text });
    if (r.grade) handleGrade(r.grade);
    if (r.grade && r.grade.typed && PLACES[r.grade.typed]) map.ping(N.placeXY(r.grade.typed), `${PLACES[r.grade.typed].name} is here`, "other", 3000);
    if (r.caught && r.at) { snd("lost"); map.ping(N.placeXY(r.at), PLACES[r.at].name, "reveal", 3500); }
    else snd(r.ring ? "held" : r.ok ? "claim" : "wrong");
    if (r.ring) N.log(`Your spy ring on ${player(r.ring)?.name || "them"} is running.`, "ok");
    feedback(r.msg, r.ok ? "ok" : "bad");
    render();
  }
  // each update: light up the place the spy has to name, tell me about spies caught in my land, and rings that end
  function spyDraw() {
    const run = spyRunW(), at = run ? run.at : null;
    if (at) { if (WATERS[at]) map.setWater(at, { "data-state": "target" }); else map.setCountry(at, { "data-state": "target" }); }
    if (at !== spyAtShown) {
      spyAtShown = at;
      if (at && WATERS[at]) map.ensureVisible(at, true);
      else if (at) { map.focusCountry(at, { pad: 3, minZoom: 1.5, maxZoom: 5 }); map.raise(at); }
    }
    if (!me || !me.spy) return;
    for (const n of me.spy.notes) {
      if (n.t <= spyNoteT) continue;
      spyNoteT = n.t;
      const where = !COUNTRIES[n.k] ? "your land" : mine(n.k) && !ownUnnamed() ? COUNTRIES[n.k].name : "your land";
      N.log(`A spy from ${n.from} was caught in ${where}.`, "bad");
      feedback(`A spy from ${esc(n.from)} was caught in ${where}.`, "bad");
      if (COUNTRIES[n.k]) map.ping(N.placeXY(n.k), "", "reveal", 2600);
    }
    const live = new Map(me.spy.rings.filter((r) => r.until > now()).map((r) => [r.id, r]));
    for (const [id] of spyRingsSeen) if (!live.has(id)) N.log(`Your spy ring on ${player(id)?.name || "a player"} has ended.`);
    spyRingsSeen = live;
    // the players list: spied players get a mark, and clicking them shows their land with the report
    for (const row of document.querySelectorAll("#players .pl[data-pid]")) {
      const r = live.get(row.dataset.pid);
      if (!r) continue;
      row.dataset.spied = "1";
      row.style.cursor = "pointer";
      row.title = "Spy report: click to see it";
      row.querySelector(".pn")?.insertAdjacentHTML("beforeend", `<small class="pa">spied ${fmtS(Math.ceil((r.until - now()) / 1000))}</small>`);
    }
  }
  $("#players").addEventListener("click", (e) => {
    const row = active && !e.target.closest("[data-trade-with]") && e.target.closest(".pl[data-spied]");
    if (!row || !pub) return;
    const pid = row.dataset.pid, d = player(pid);
    const k = d && d.home && pub.owner[d.home] === pid ? d.home : Object.keys(pub.owner).find((c) => pub.owner[c] === pid);
    if (!k) return;
    map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 });
    select("country", k);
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

  // ---------- the sea creature and First Contact (World War; server/server.js, src/data/disasters.js) ----------
  const creatureW = () => (war() && pub && pub.events && pub.events.creature) || null;
  const contactW = () => (war() && pub && pub.events && pub.events.contact) || null;
  const liveShips = () => (contactW() ? contactW().ships.filter((x) => x.hp > 0) : []);
  // a typed name: the creature's water, or a country under a ship. While the creature is up and nothing is selected,
  // any name goes to it (a wrong one counts as wrong). Returns false to let the usual handling take it.
  async function eventSubmit(text) {
    const cr = creatureW(), ships = liveShips();
    if (!cr && !ships.length) return false;
    if (cr && (Answer.check(N.INDEX, text, cr.water).ok || (!sel && !ships.length))) { handle(await move("creature", { answer: text }), cr.water); return true; }
    const ship = ships.find((x) => Answer.check(N.INDEX, text, x.k).ok);
    if (ship) {
      const r = await move("fire", { country: ship.k, answer: text });
      handle(r, ship.k, true);
      if (r.ok) { snd("missile"); map.alarm(N.placeXY(ship.k), "HIT", 1600); }
      return true;
    }
    if (!sel && ships.length) { snd("wrong"); feedback("That isn't a country with a ship over it.", "bad"); return true; }
    return false;
  }
  // a mark over every ship still up
  let shipOff = {};
  function shipMarks() {
    const up = new Set(liveShips().map((x) => x.k));
    for (const k of Object.keys(shipOff)) if (!up.has(k)) { shipOff[k](); delete shipOff[k]; }
    for (const k of up) if (!shipOff[k]) shipOff[k] = map.alarm(N.placeXY(k), "SHIP", 3600e3, { below: true });
  }

  // ---------- cutscene cues from the server (pub.scenes; src/cinema-*.js) ----------
  // Each cue is played once, by the pages it's meant for (to: one player, or everyone). The first update after
  // joining only notes what's there. They queue behind each other; a hidden tab drops them.
  let sceneSeen = null, sceneQ = [];
  const sceneShown = {}; // kind (and storm type) -> when it last played, for the ones that shouldn't repeat often
  function sceneWatch() {
    const list = pub.scenes || [], top = list.length ? list[list.length - 1].id : 0;
    if (sceneSeen === null || top < sceneSeen) { sceneSeen = top; return; }
    for (const c of list) if (c.id > sceneSeen && (!c.to || c.to === myId) && now() - c.at < 60e3) sceneQ.push(c);
    sceneSeen = top;
    scenePump();
  }
  function sceneRun(c) {
    const C = window.Cinema, gap = (key, ms) => { if (Date.now() - (sceneShown[key] || -1e9) < ms) return false; sceneShown[key] = Date.now(); return true; };
    const color = (id) => (player(id) || {}).color || "#8a8a8a";
    switch (c.kind) {
      case "capitalFalls": return () => C.capitalFalls({ name: c.name, by: c.byId === myId ? "you" : c.by || "the rebels", mine: color(myId), theirs: color(c.byId), map, keys: myLands(), capital: c.k });
      case "lastStand": return gap("stand", 240e3) && (() => C.lastStand({ held: c.held, left: c.left, start: c.start }));
      case "crossing": return N.WATERS[c.water] && (() => C.crossing({ waterName: N.WATERS[c.water].name, n: c.n }));
      case "disaster": return gap("dis" + c.type, 480e3) && (() => C.disaster({ type: c.type, shape: map.shape(c.k) }));
      case "asteroid": return () => { if (!c.intercepted) map.reset(); return C.asteroid({ intercepted: c.intercepted, map, keys: c.keys || [] }); };
      case "creature": return () => C.creature({});
      case "creatureEnd": return () => C.creatureEnd({ by: c.byId === myId ? "" : c.by });
      case "contact": return () => { map.reset(); return C.contact({ map, keys: c.keys || [] }); };
      case "contactEnd": return () => C.contactEnd({ won: c.won });
    }
    return null;
  }
  function scenePump() {
    const C = window.Cinema;
    if (!C || document.hidden) { sceneQ = []; return; }
    while (sceneQ.length && !C.playing) {
      const c = sceneQ.shift(), run = C[c.kind] ? sceneRun(c) : null;
      if (run) { run().then(() => setTimeout(() => { if (pub) scenePump(); }, 300)); return; }
    }
  }

  // ---------- nuke strikes: everyone sees the cutscene (src/cinema.js) ----------
  // A country new in pub.nuked was just hit. The first update after joining only notes what's already gone. Someone
  // in the middle of a timed alert (a siege, a battle or revolt on their land, a disaster to name) isn't interrupted.
  let nukedSeen = null;
  function nukeWatch() {
    const now = new Set(pub.nuked || []);
    const fresh = nukedSeen ? [...now].filter((k) => !nukedSeen.has(k)) : [];
    nukedSeen = now;
    if (!fresh.length || !window.Cinema || document.hidden || window.Cinema.playing) return;
    const urgent = !!(defending() || myRevolt() || disNewW() || (pub.battles || []).some((b) => b.def === myId));
    if (!urgent) window.Cinema.strike({ shape: map.shape(fresh[0]) });
  }

  // ---------- the end of a simulation ----------
  function markSeen(at) { seenEnd = at; store.set(SEEN_KEY, String(at)); }
  let typing = 0;
  function playEnd(e) {
    markSeen(e.at);
    sel = null; hadLands = false; mySieges = {}; shownSiege = null; troubles = {}; clearTrouble();
    myBattles = {}; myArmies = {}; pendingFrom = null;
    nukedSeen = null; sceneQ = [];
    // nuclear war on the map first: missiles from everywhere, a cloud over every country (src/cinema.js). Or, when
    // someone finished the secret research, their void ship leaving as the world breaks apart
    if (window.Cinema && !document.hidden) {
      map.reset();
      const who = e.by && e.by.id !== myId ? e.by.name : "";
      const C = window.Cinema;
      const scene = e.cause === "void" ? () => C.voidship({ who }) : e.cause === "moon" && C.moonshot ? () => C.moonshot({ who, color: (e.by && e.by.color) || "#e4572e" })
        : e.cause === "contact" && C.contactEnd ? () => C.contactEnd({ won: false }) : () => C.war({ map, keys: map.countryKeys });
      setTimeout(() => scene().then(() => endScreen(e)), 500);
    } else endScreen(e);
  }
  function endScreen(e) {
    const box = $("#nuke"), out = $("#nuke-text"), go = $("#nuke-go"), rp = $("#nuke-replay");
    box.hidden = false; go.hidden = true; out.textContent = "";
    rp.hidden = true; rp.textContent = `Watch the replay of simulation ${pad(e.sim)}`;
    box.classList.remove("go"); void box.offsetWidth; box.classList.add("go");
    const lines = [
      `SIMULATION ${pad(e.sim)} TERMINATED`,
      ...(e.cause === "void" ? ["CAUSE: WORLD DESTROYED", `ESCAPED ON A VOID SHIP: ${e.by ? e.by.name.toUpperCase() : "UNKNOWN"}${e.by && e.by.id === myId ? "   < YOU" : ""}`]
        : e.cause === "moon" ? ["CAUSE: A FLAG ON THE MOON", `FIRST ON THE MOON: ${e.by ? e.by.name.toUpperCase() : "UNKNOWN"}${e.by && e.by.id === myId ? "   < YOU" : ""}`]
          : e.cause === "contact" ? ["CAUSE: FIRST CONTACT", "THE SHIPS WON. NOBODY WINS THIS ONE"] : ["CAUSE: NUCLEAR EXCHANGE"]),
      `COUNTRIES CLAIMED: ${e.claimed} OF ${pub.total}`,
      "",
      "FINAL STANDINGS",
      ...(e.top.length ? e.top.map((r, i) => `${String(i + 1).padStart(2)}. ${(r.name + " ").padEnd(18, ".")} ${String(r.lands).padStart(2)}${e.cause === "void" || e.cause === "moon" ? (e.by && r.id === e.by.id ? "  WIN" : "") : e.cause === "contact" ? "" : r.lands === e.top[0].lands ? "  WIN" : ""}${r.id === myId ? "   < YOU" : ""}`) : ["    NOBODY HELD ANY LAND"]),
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
      rp.hidden = !window.Replay;
      if (!N.coarse) go.focus();
    })();
  }
  $("#nuke-replay").addEventListener("click", (e) => window.Replay && window.Replay.openServer(false, e.currentTarget));
  $("#nuke-go").addEventListener("click", () => {
    typing++;
    $("#nuke").hidden = true;
    map.reset();
    if (window.SimFX) window.SimFX.screenChange("nuke", null);
    feedback("A new simulation. Every country is free: pick one to start in.", "info");
    render();
  });

  // ---------- natural disasters (World War; rules in src/data/disasters.js, the server owns them) ----------
  // me.disasters: my struck countries { k, type, dmg, named, missed, tries, dueAt, fixUntil, fadeAt, line, cost,
  // repairSecs, fromCapital, canTroops }. pub.disasters: every struck country { k, o, state }, for the map marks.
  // A struck country's name stays out of the alert, the prompt, the panel and the log until you've named it.
  const DIS = window.DIS;
  const myDisW = () => (war() && me && me.disasters) || [];
  const disAtW = (k) => myDisW().find((d) => d.k === k) || null;
  const disNewW = () => myDisW().find((d) => !d.named && !d.missed && d.dueAt > now() - 1500) || null; // the one the alert is for
  const disMarksW = () => (pub.disasters || []).map((d) => ({ k: d.k, state: d.state }));
  // the alert's disaster ran out of time (or two wrong names): say so, without the name
  let disAlertK = null;
  function disTooSlowW() {
    const dn = disNewW();
    if (dn) { disAlertK = dn.k; return; }
    if (!disAlertK) return;
    const d = disAtW(disAlertK);
    disAlertK = null;
    if (!d || d.named || !d.missed) return;
    snd("lost");
    feedback(`Too slow. The damage there is worse now: ${Math.round(d.dmg * 100)}%. Click the marked country and name it to send help.`, "bad");
  }
  function disHTMLW(k) {
    const d = disAtW(k);
    if (!d) return "";
    let h = `<div class="dis-card"><p class="sub warn"><b>${d.line}.</b>`;
    if (d.fixUntil) return h + ` Repairs finish in ${fmtS(Math.max(0, (d.fixUntil - now()) / 1000))}.</p></div>`;
    h += ` It fades by itself in about ${fmtS(Math.max(0, (d.fadeAt - now()) / 1000))}.</p>`;
    if (!d.named) return h + `<p class="sub">${disNewW() && disNewW().k === k ? "Name the flashing country to send help." : `${d.missed ? "Help didn't go out in time. " : ""}Type this country's name to send help.`}</p></div>`;
    const p = myPlayer(), c = d.cost, b = battleAt(k);
    const why = b ? "Not while this country is fighting." : p && p.gold < c.gold ? `Needs ${c.gold} gold.` : me.supplies < c.supplies ? `Needs ${c.supplies} supplies.` : !d.canTroops ? `Needs ${c.troops} troops here, or spare in your capital.` : "";
    const where = d.fromCapital ? `${c.troops - d.fromCapital} from here and ${d.fromCapital} from your capital` : "from here";
    return h + `<button class="wide" data-act="repair" ${why ? "disabled" : ""}>Repair: ${c.gold} gold, ${c.supplies} supplies, ${c.troops} troops` +
      `<small>${why || `Troops ${where}. The damage falls to nothing over ${d.repairSecs} s.`}</small></button></div>`;
  }
  async function disSubmitW(k, text) {
    const r = await move("disasterName", { country: k, answer: text });
    if (r.grade) handleGrade(r.grade);
    if (r.grade && r.grade.typed && PLACES[r.grade.typed]) map.ping(N.placeXY(r.grade.typed), `${PLACES[r.grade.typed].name} is here`, "other", 3000);
    snd(r.ok ? "claim" : r.missed ? "lost" : "wrong");
    if (r.missed) disAlertK = null; // the server's answer already says the damage got worse
    feedback(r.msg, r.ok ? "ok" : "bad");
    if (r.ok) { map.ping(N.placeXY(k), PLACES[k].name, "claim", 2200); sel = { type: "country", key: k }; if (alarmKey === k) clearTrouble(); }
    return render();
  }

  // the alert box takes you back to the trouble if you've moved the map away
  // (World War: it also selects that country, so you can bring troops in or rally at once)
  $("#alert").addEventListener("click", () => {
    const k = alarmKey || alertKey;
    if (!active || !k) return;
    if (WATERS[k]) { map.focusPoint(map.waterPoint(k), Math.max(map.zoom, 3)); if (!N.coarse) ui.input.focus(); return; } // the sea creature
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
    if (sel && sel.raid) { sel = { type: "country", key: sel.key }; feedback("Raid called off.", "info"); return render(); }
    if (myRun()) { runOverride = { at: Date.now(), run: null }; return move("planStop").then((r) => { feedback(r.msg, r.ok ? "info" : "bad"); render(); }); }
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
    if (sel && sel.trade && tradeForm) return tradePick(k); // the trade form is open: pick a country for it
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

  // On the study map your own countries aren't named in their panel, so late in a game you still practise them.
  const ownUnnamed = () => false; // your own countries are named on every map now (they used to stay unnamed on the study map)

  async function submit(text) {
    if (!pub) return;
    if (war()) return warSubmit(text);
    const def = defending();
    if (def) return handle(await move("defend", { country: def.country, answer: text }), def.country, true);
    const rv = myRevolt();
    if (rv) return handle(await move("calm", { country: rv.country, answer: text }), rv.country, true);
    if (spyRunW()) return spySubmit(text);
    if (wRun()) return wonderSubmit(text);
    if (sel && sel.fest) {
      const k = sel.key;
      sel = { type: "country", key: k };
      return handle(await move("festival", { country: k, answer: text }), k);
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
    if (await eventSubmit(text)) return render();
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
    if (sel && sel.raid) {
      const k = sel.key;
      sel = { type: "country", key: k };
      const r = await move("raid", { country: k, answer: text });
      if (r.grade) handleGrade(r.grade);
      if (r.raid) { snd("raid"); map.alarm(xyOf(k), "RAID", 2500, { below: true }); }
      else if (!r.ok) snd("wrong");
      feedback(r.msg, r.ok ? "ok" : "bad");
      return render();
    }
    if (myRun() && (!sel || sel.type !== "country" || sel.key === myRun().to)) { const k = myRun().to; return planHandle(await move("planNext", { answer: text }), k); }
    const rb = rallyBattle();
    if (rb) return handle(await move("rally", { country: rb.country, answer: text }), rb.country);
    const oc = clashFor(text);
    if (oc) return handle(await move("rally", { clash: oc.id, answer: text }), oc.place);
    const rv = myRevolt();
    if (rv) return handle(await move("calm", { country: rv.country, answer: text }), rv.country, true);
    if (disNewW()) return disSubmitW(disNewW().k, text);
    if (spyRunW()) return spySubmit(text);
    if (wRun()) return wonderSubmit(text);
    if (sel && sel.fest) {
      const k = sel.key;
      sel = { type: "country", key: k };
      return handle(await move("festival", { country: k, answer: text }), k);
    }
    if (sel && sel.type === "country" && mine(sel.key) && disAtW(sel.key) && !disAtW(sel.key).named && !(battleAt(sel.key) && canRally(battleAt(sel.key)))) return disSubmitW(sel.key, text);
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
    if (sel.plan && !stopsOf() && !(b && b.att === myId)) { // a battle plan: the first group goes now, one name per group after it
      const c = sel.plan.kind === "combined" ? armsW(k) : null;
      const plan = c ? { kind: "combined", arms: c.arms.map((a) => ({ from: a.from, via: a.via, n: a.n })) } : { kind: "waves", waves: sel.plan.waves };
      return planHandle(await move("send", { from: o.from, to: k, n: o.n, via: o.via, answer: text, also: alsoOf(o), plan }), k);
    }
    const r = await move("send", { from: o.from, to: k, n: o.n, via: o.via, answer: text, also: alsoOf(o), stops: stopsOf() });
    if (r.ok) snd("launch"); // an army setting off has its own sound
    return handle(r, k, true);
  }

  async function hint() {
    const def = defending() || (war() && rallyBattle());
    if (!def && !myRevolt() && spyRunW()) return feedback("Spies work without hints.", "info");
    if (wRun() && !def) return feedback("No hints while you build a wonder.", "info");
    const k = def ? def.country : sel && sel.type !== "alliance" && (sel.type === "water" ? (canChart(sel.key) ? sel.key : null) : !mine(sel.key) && reach(sel.key) ? sel.key : null);
    if (!k) return feedback("Select something you're trying to name first.", "info");
    const r = await move("hint", { key: k });
    if (r.ok) assisted.add(k);
    feedback(r.msg, r.ok ? "info" : "bad");
  }

  // ---------- trading between players ----------
  // "Trade with Ana" (her country panel, or her row in the players list) opens a form in the panel: gold, troops,
  // supplies and one country each way. The server keeps the offer until she answers or it runs out (server.js,
  // tradeOffer). While the form is open, clicking a country picks it: yours to give, hers to ask for. Countries are
  // never named here (naming them is the game): the form numbers them west to east and marks them on the map.
  // The form rides on the "alliance" kind of selection, which nothing on the map treats as a target to name.
  let tradeForm = null;      // { with, give: { gold, troops, supplies, country }, ask: { ... } }, amounts as typed
  let tradeMarked = {};      // country -> "give" | "ask", as drawn on the map
  let tradeSig = "", tradeSeenOffers = new Set(), tradeArmed = false;
  const TRADE_RES = ["gold", "troops", "supplies"];
  const tradeOpenSel = () => !!(sel && sel.trade && tradeForm);
  const regionOf = (k) => ((window.REGIONS || []).find((r) => r.key === (COUNTRIES[k] || {}).region) || {}).name || "the world";
  const tradeSeenKey = () => "nameclaim.world.tradeSeen." + myId;
  function tradeWords(s) { // "50 gold, 1 troop and a country in Europe" (same as the server's)
    const bits = TRADE_RES.filter((x) => s[x]).map((x) => `${s[x]} ${x === "troops" && Number(s[x]) === 1 ? "troop" : x}`);
    if (s.country) bits.push(`a country in ${regionOf(s.country)}`);
    return !bits.length ? "nothing" : bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}`;
  }
  function tradeTerms(out, inn) { // "You give 50 gold. You get 20 troops." (as the server words it)
    const has = (s) => TRADE_RES.some((x) => Number(s[x]) > 0) || !!s.country;
    if (!has(inn)) return `You give ${tradeWords(out)} as a gift.`;
    if (!has(out)) return `You get ${tradeWords(inn)} and give nothing for it.`;
    return `You give ${tradeWords(out)}. You get ${tradeWords(inn)}.`;
  }
  // why a country can't change hands now (the server checks the same things), or null
  function tradeLandWhy(k, pid) {
    const o = player(pid);
    if (!pub || pub.owner[k] !== pid) return "it has changed hands";
    if (o && o.home === k) return "capitals can't be traded";
    if (siegeOn(k)) return "it's under siege";
    if (battleAt(k)) return "it's fighting a battle";
    if ((pub.revolts || []).some((v) => v.country === k)) return "it's in revolt";
    if (armiesList().some((a) => a.to === k) || (war() && (pub.clashes || []).some((c) => c.aTo === k || c.dTo === k))) return "an army is on its way to it";
    return null;
  }
  const tradeOffers = () => (me && me.trades) || [];
  const tradeOpenWith = (pid) => tradeOffers().find((o) => o.from === pid || o.to === pid);
  // a player I could trade with: someone else with land, while I have land too
  const tradeable = (pid) => !!pub && pid && pid !== myId && myLands().length > 0 && (player(pid)?.lands || 0) > 0;
  function tradeRowBtn(r) { // in the players list
    return tradeable(r.id) ? `<button class="pt" data-trade-with="${r.id}" title="Trade with ${esc(r.name)}" aria-label="Trade with ${esc(r.name)}">Trade</button>` : "";
  }
  function tradeLink() { // under another player's country panel
    if (!sel || sel.type !== "country" || !pub) return "";
    const o = pub.owner[sel.key];
    return tradeable(o) ? `<button class="wide" data-trade-open="${o}">Trade with ${esc(player(o)?.name || "them")}</button>` : "";
  }
  function openTrade(pid) {
    if (!tradeable(pid)) return feedback(myLands().length ? "They hold no land to trade from." : "Found your empire first.", "info");
    const blank = () => ({ gold: "", troops: "", supplies: "", country: "" });
    if (!tradeForm || tradeForm.with !== pid) tradeForm = { with: pid, give: blank(), ask: blank() };
    sel = { type: "alliance", trade: true };
    pendingFrom = null;
    feedback(`Trade with ${player(pid)?.name || "them"}: fill in both sides. Click a country on the map to add it.`, "info");
    render();
  }
  function tradeClose() { tradeForm = null; if (sel && sel.trade) sel = null; render(); }
  // a map click while the form is open: one of mine to give, one of theirs to ask for (click again to take it out)
  function tradePick(k) {
    const f = tradeForm, them = player(f.with);
    const side = mine(k) ? "give" : pub.owner[k] === f.with ? "ask" : null;
    if (!side) return feedback(`Pick one of your countries or one of ${them?.name || "theirs"}.`, "info");
    if (f[side].country === k) { f[side].country = ""; return render(); }
    const why = tradeLandWhy(k, side === "give" ? myId : f.with);
    if (why) return feedback(`That one can't be traded: ${why}.`, "bad");
    f[side].country = k;
    feedback(side === "give" ? "Marked: you'd give this country." : `Marked: you'd ask for this country of ${them?.name || "theirs"}.`, "info");
    render();
  }
  // the countries a player could put in a trade, west to east, with the one picked kept even if it can't go now
  function tradeChoices(pid, picked) {
    return Object.keys(pub.owner).filter((k) => pub.owner[k] === pid && !nukedW(k) && (k === picked || !tradeLandWhy(k, pid)))
      .sort((a, b) => xyOf(a)[0] - xyOf(b)[0]);
  }
  function tradeLabel(k) {
    const names = { ...FAC, airfield: WAR.airfield.name, depot: WAR.depot.name }, f = fac(k);
    const b = Object.keys(f).filter((t) => names[t] && ECON.levelOf(f, t)).map((t) => names[t] + (ECON.levelOf(f, t) > 1 ? " " + ECON.levelOf(f, t) : ""));
    return regionOf(k) + (b.length ? ": " + b.join(", ") : "");
  }
  function tradeHTML() {
    const f = tradeForm, d = player(f.with);
    if (!d) return `<h3>Trade</h3><p class="sub">That player isn't on the map any more.</p><button class="wide ghost" data-tr-act="close">Close</button>`;
    const field = (side, x) => `<label class="tr-f"><span>${x[0].toUpperCase() + x.slice(1)}</span><input id="tr-${side}-${x}" data-tr="${side}.${x}" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="0" value="${esc(f[side][x])}"></label>`;
    const land = (side, pid) => {
      const list = tradeChoices(pid, f[side].country);
      if (!list.length) return `<p class="sub">${side === "give" ? "None of your countries can be traded right now (never your capital)." : `None of ${esc(d.name)}'s countries can be traded right now (never a capital).`}</p>`;
      return `<select id="tr-${side}-country" data-tr="${side}.country" class="tr-sel"><option value="">No country</option>` +
        list.map((k, i) => `<option value="${k}"${f[side].country === k ? " selected" : ""}>${i + 1}. ${esc(tradeLabel(k))}${tradeLandWhy(k, pid) ? " (can't be traded now)" : ""}</option>`).join("") + `</select>` +
        `<p class="sub" data-tr-land="${side}"></p>`;
    };
    const empty = ![...TRADE_RES.map((x) => Number(f.give[x]) || 0), ...TRADE_RES.map((x) => Number(f.ask[x]) || 0)].some((v) => v > 0) && !f.give.country && !f.ask.country;
    const open = tradeOpenWith(f.with), mineOut = tradeOffers().filter((o) => o.from === myId).length, max = (me && me.tradeMax) || 3;
    const num = (s) => Object.fromEntries([...TRADE_RES.map((x) => [x, Number(s[x]) || 0]), ["country", s.country]]);
    let h = `<h3><i class="sw" style="background:${d.color}"></i>Trade with ${esc(d.name)}</h3>` +
      `<p class="sub">Nothing moves until ${esc(d.name)} accepts. Then both sides move at once, or nothing does. Offers last ${tradeMinutes()}.</p>` +
      `<div class="tr-side"><div class="wo-h">You give</div><div class="tr-res">${TRADE_RES.map((x) => field("give", x)).join("")}</div><p class="sub" data-tr-have="give"></p>${land("give", myId)}</div>` +
      `<div class="tr-side"><div class="wo-h">You ask for</div><div class="tr-res">${TRADE_RES.map((x) => field("ask", x)).join("")}</div><p class="sub" data-tr-have="ask"></p>${land("ask", f.with)}</div>` +
      `<p class="sub">Or click a country on the map: one of yours to give, one of ${esc(d.name)}'s to ask for. The picked ones are outlined.</p>`;
    if (!empty) h += `<p class="sub tr-sum">${esc(tradeTerms(num(f.give), num(f.ask)))}</p>`;
    if (open) h += `<p class="sub warn">There's already an open offer between you and ${esc(d.name)}. It has to be answered, cancelled or run out first.</p>`;
    else if (mineOut >= max) h += `<p class="sub warn">You have ${max} offers waiting, the most you can. Cancel one or wait for answers.</p>`;
    return h + `<div class="row tr-btns"><button data-tr-act="send" ${empty || open || mineOut >= max ? "disabled" : ""}>Send offer</button><button class="ghost" data-tr-act="close">Close</button></div>`;
  }
  const tradeMinutes = () => { const ms = (me && me.tradeMs) || 120e3; return ms >= 120e3 ? `${ms / 60e3} minutes` : `${ms / 1000} seconds`; };
  // numbers that change every second go into the form without redrawing it (a redraw would close an open list)
  function tradeLive() {
    if (!tradeOpenSel() || ui.panel.hidden) return;
    const f = tradeForm, d = player(f.with), p = myPlayer(), set = (q, t) => { const e = ui.panel.querySelector(q); if (e && e.textContent !== t) e.textContent = t; };
    if (!d || !p || !me) return;
    if (war()) {
      const g = p.home && mine(p.home) ? pub.garrison[p.home] || 0 : 0;
      set('[data-tr-have="give"]', `You have ${p.gold} gold and ${me.supplies} supplies. Troops leave from your capital, which has ${g} besides its capital guard (the guard can't be traded).`);
      const dg = d.home && pub.owner[d.home] === d.id ? pub.garrison[d.home] || 0 : 0;
      set('[data-tr-have="ask"]', `${d.name} has ${d.gold} gold. Troops come from their capital, which has ${aboutW(dg, !d.home || exactG(d.home))}.`);
    } else {
      set('[data-tr-have="give"]', `You have ${p.gold} gold, ${p.troops} troops and ${me.supplies} supplies.`);
      set('[data-tr-have="ask"]', `${d.name} has ${d.gold} gold and ${d.troops} troops.`);
    }
    for (const side of ["give", "ask"]) {
      const k = f[side].country, why = k && tradeLandWhy(k, side === "give" ? myId : f.with), g = k ? pub.garrison[k] || 0 : 0;
      set(`[data-tr-land="${side}"]`, !k ? "" : why ? `Can't be traded now: ${why}.` : `Outlined on the map. ${aboutW(g, exactG(k))} ${g === 1 && exactG(k) ? "troop" : "troops"} there, and they go with it.`);
    }
  }
  // offers to me and from me, at the top of the left column
  const tradeBox = document.createElement("div");
  tradeBox.id = "trades";
  tradeBox.hidden = true;
  $("#side").insertBefore(tradeBox, $("#players"));
  function tradeBoxHTML(list) {
    const show = (o) => (o.give.country || o.ask.country ? `<button class="ghost" data-tr-show="${o.id}">Show</button>` : "");
    return `<div class="pl-h">Trade offers</div>` + list.map((o) => {
      const inn = o.to === myId, other = inn ? o.from : o.to, c = player(other)?.color || "#888";
      if (inn) return `<div class="tr-o in"><div class="tr-h"><i class="sw" style="background:${c}"></i><span><b>${esc(o.fromName)}</b> offers you a trade</span><span class="tr-t" data-tr-until="${o.until}"></span></div>` +
        `<div class="tr-l">${esc(tradeTerms(o.ask, o.give))}</div>` +
        `<div class="row"><button data-tr-acc="${o.id}">Accept</button><button class="ghost" data-tr-dec="${o.id}">Decline</button>${show(o)}</div></div>`;
      return `<div class="tr-o"><div class="tr-h"><i class="sw" style="background:${c}"></i><span>Your offer to <b>${esc(o.toName)}</b></span><span class="tr-t" data-tr-until="${o.until}"></span></div>` +
        `<div class="tr-l">${esc(tradeTerms(o.give, o.ask))}</div>` +
        `<div class="row"><button class="ghost" data-tr-can="${o.id}">Cancel offer</button>${show(o)}</div></div>`;
    }).join("");
  }
  // called at the end of every draw
  function tradeDraw() {
    if (!active || !pub || !me) return;
    if (tradeForm && !tradeOpenSel()) tradeForm = null; // the form was closed by picking something else
    // the offers box: redrawn only when the offers change, so the buttons keep their clicks
    const list = tradeOffers().slice().sort((a, b) => (a.to === myId ? 0 : 1) - (b.to === myId ? 0 : 1) || a.until - b.until);
    const html = list.length ? tradeBoxHTML(list) : "";
    if (html !== tradeSig) { tradeSig = html; tradeBox.innerHTML = html; }
    tradeBox.hidden = !list.length;
    tradeBox.classList.toggle("has-in", list.some((o) => o.to === myId)); // phones hide the players list meanwhile
    for (const e of tradeBox.querySelectorAll("[data-tr-until]")) {
      const t = fmtS(Math.max(0, Math.ceil((Number(e.dataset.trUntil) - now()) / 1000)));
      if (e.textContent !== t) e.textContent = t;
    }
    for (const o of list) {
      if (o.to !== myId || tradeSeenOffers.has(o.id)) continue;
      tradeSeenOffers.add(o.id);
      snd("beep");
      feedback(`${o.fromName} offers you a trade. Answer it in the Trade offers box at the top.`, "info");
    }
    // answers to my offers, each shown once (even after a reload)
    let seen = Number(store.get(tradeSeenKey())) || 0;
    for (const n of (me.tradeNews || []).slice().sort((a, b) => a.t - b.t)) {
      if (n.t <= seen) continue;
      seen = n.t;
      const good = n.keys && n.keys.length || /accepted/.test(n.text);
      N.log(n.text, good ? "ok" : "");
      feedback(n.text, good ? "ok" : "info");
      if (good) { snd("held"); tradePing(n.keys, "Traded"); }
    }
    if (seen) store.set(tradeSeenKey(), String(seen));
    // the countries picked in the form, outlined on the map
    const want = {};
    if (tradeOpenSel()) for (const side of ["give", "ask"]) { const k = tradeForm[side].country; if (k && COUNTRIES[k]) want[k] = side; }
    for (const k in tradeMarked) if (!want[k]) map.setCountry(k, { "data-trade": false });
    for (const k in want) if (tradeMarked[k] !== want[k]) { map.setCountry(k, { "data-trade": want[k] }); map.raise(k); } // on top, so the outline shows whole
    tradeMarked = want;
    tradeLive();
  }
  function tradePing(keys, label) {
    for (const k of keys || []) if (COUNTRIES[k]) map.ping(N.placeXY(k), label, "claim", 4000);
  }
  function tradeClear() { // leaving the world
    tradeForm = null; tradeSig = ""; tradeBox.innerHTML = ""; tradeBox.hidden = true;
    for (const k in tradeMarked) map.setCountry(k, { "data-trade": false });
    tradeMarked = {};
  }
  // show where the countries in an offer are
  function tradeShow(o) {
    const ks = [o.give.country, o.ask.country].filter((k) => k && COUNTRIES[k]);
    if (!ks.length) return;
    if (sel && !sel.trade) { sel = null; render(); } // a country's panel would cover the map on a phone
    if (ks.length === 1) map.focusCountry(ks[0], { pad: 4, minZoom: 1.5, maxZoom: 4 });
    else map.fitBounds(map.boundsOf(ks), { pad: 1.6, maxZoom: 4 });
    const inn = o.to === myId;
    if (o.give.country) map.ping(N.placeXY(o.give.country), inn ? "You'd get this" : "You'd give this", "claim", 4500);
    if (o.ask.country) map.ping(N.placeXY(o.ask.country), inn ? "You'd give this" : "You'd get this", "claim", 4500);
  }
  tradeBox.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !active || tradeArmed) return;
    const d = b.dataset, o = tradeOffers().find((x) => x.id === (d.trAcc || d.trDec || d.trCan || d.trShow));
    if (d.trShow) return o && tradeShow(o);
    let r;
    tradeArmed = true; // one answer at a time
    try {
      if (d.trAcc) r = await move("tradeAccept", { id: d.trAcc });
      else if (d.trDec) r = await move("tradeDecline", { id: d.trDec });
      else if (d.trCan) r = await move("tradeCancel", { id: d.trCan });
    } finally { tradeArmed = false; }
    if (!r) return;
    feedback(r.msg, r.ok ? "ok" : "bad");
    if (r.ok && me) me.trades = tradeOffers().filter((x) => x.id !== (d.trAcc || d.trDec || d.trCan)); // gone at once, not at the next update
    if (r.ok && d.trAcc) { snd("held"); tradePing(r.keys, "Traded"); N.log(r.msg, "ok"); }
    else if (!r.ok) snd("wrong");
    render();
  });
  // the players list is redrawn every update, so its Trade buttons act on the press, not the click
  let tradeRowAt = 0;
  $("#players").addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-trade-with]");
    if (!b || !active) return;
    e.preventDefault();
    tradeRowAt = Date.now();
    openTrade(b.dataset.tradeWith);
  });
  $("#players").addEventListener("click", (e) => { // the keyboard
    const b = e.target.closest("[data-trade-with]");
    if (b && active && Date.now() - tradeRowAt > 600) openTrade(b.dataset.tradeWith);
  });
  ui.panel.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !active) return;
    if (b.dataset.tradeOpen) return openTrade(b.dataset.tradeOpen);
    const act = b.dataset.trAct;
    if (!act || !tradeForm) return;
    if (act === "close") return tradeClose();
    if (act === "send" && !tradeArmed) {
      const f = tradeForm, side = (s) => ({ ...Object.fromEntries(TRADE_RES.map((x) => [x, s[x] === "" ? 0 : Number(s[x])])), country: s.country || null });
      tradeArmed = true;
      let r;
      try { r = await move("tradeOffer", { player: f.with, give: side(f.give), ask: side(f.ask) }); } finally { tradeArmed = false; }
      feedback(r.msg, r.ok ? "ok" : "bad");
      if (r.ok) { tradeForm = null; if (sel && sel.trade) sel = null; }
      render();
    }
  });
  ui.panel.addEventListener("input", (e) => {
    const t = e.target.dataset && e.target.dataset.tr;
    if (!t || !tradeForm) return;
    const [side, x] = t.split(".");
    if (x === "country") return; // a list: see "change"
    const clean = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7);
    if (clean !== e.target.value) e.target.value = clean;
    tradeForm[side][x] = clean;
    render();
  });
  ui.panel.addEventListener("change", (e) => {
    const t = e.target.dataset && e.target.dataset.tr;
    if (!t || !tradeForm || !t.endsWith(".country")) return;
    const side = t.split(".")[0], k = e.target.value;
    tradeForm[side].country = k;
    if (k && COUNTRIES[k]) map.ensureVisible(k);
    render();
  });
  ui.panel.addEventListener("keydown", (e) => { // Enter in an amount sends the offer
    if (e.key !== "Enter" || !(e.target.dataset && e.target.dataset.tr) || !tradeForm) return;
    e.preventDefault();
    ui.panel.querySelector('[data-tr-act="send"]:not(:disabled)')?.click();
  });

  // The Empire list (src/empire.js): your countries and what each needs. A name stays hidden whenever the
  // country panel would hide it (it's the answer to something), and on the study map.
  (window.EmpireProviders = window.EmpireProviders || {}).world = {
    active: () => active && !!pub && myLands().length > 0,
    rows() {
      const K = window.EmpireKit, out = [], t = now(), p = myPlayer();
      const revolts = (pub.revolts || []).filter((v) => v.owner === myId && v.ends > t && v.tries < 2);
      const sieges = war() ? [] : (pub.sieges || []).filter((s) => s.defender === myId && s.ends > t && s.tries < 2);
      const coming = war() ? incomingAll() : [];
      for (const k of myLands()) {
        const g = pub.garrison[k] || 0, b = battleAt(k), d = war() && disAtW(k), r = occW(k);
        const flags = [], acts = [];
        const rv = revolts.some((v) => v.country === k), sg = sieges.some((s) => s.country === k), inc = coming.some((a) => a.to === k);
        const hidden = rv || sg || (sel && sel.fest && sel.key === k) || !!b || inc || (d && !d.named);
        if (rv) flags.push({ lv: 3, t: "Revolt: name it now" });
        if (sg) flags.push({ lv: 3, t: "Under siege: name it now" });
        if (b) flags.push({ lv: 3, t: "Battle: name it to rally" });
        else if (inc) flags.push({ lv: 3, t: "Enemy army on the way" });
        if (d && !d.named) flags.push({ lv: 3, t: "Disaster: name it" });
        else if (d && d.dmg > 0) { flags.push({ lv: 2, t: `Damaged: ${Math.round(d.dmg * 100)}% less` }); if (!d.fixUntil) acts.push({ a: "repair", label: "Repair" }); }
        if (r && OCC.active(r, g, r.min)) flags.push({ lv: 3, t: "Partisans: send troops" });
        else if (r) flags.push({ lv: 1, t: `Occupied: ${Math.round(r.m * 100)}% output` });
        if (cutW(k)) flags.push({ lv: 3, t: "Cut off from your capital" });
        if (war() && !b && g < 5 && [...N.LAND[k]].some((n) => pub.owner[n] && pub.owner[n] !== myId && !isAlly(pub.owner[n]))) flags.push({ lv: 2, t: "Few troops on a border" });
        const bk = pub.builds && pub.builds[k];
        if (bk) flags.push({ lv: 1, t: `Building: ${FAC[bk.type] || "under way"}` });
        const h = happy(k), m = K.mood(h, ECON.revoltBelow);
        if (m) flags.push(m);
        if (h < 50) acts.push({ a: "festival", label: "Festival" });
        const grow = me && me.war && me.war.grow[k];
        // named even on the study map (it's your own list of your own land), but never while the name is an answer
        out.push({ k, named: !hidden && !wRun(), capital: !!p && p.home === k, troops: war() ? g : null, rate: grow || 0, happy: h, flags, acts });
      }
      return out;
    },
    open(k) { if (!active || !mine(k)) return; N.map.focusCountry(k, { pad: 2.2, maxZoom: 5 }); select("country", k); },
    act(k, a) { this.open(k); window.EmpireKit.press(a); },
    // build one kind of building across your empire: the preview here, the server decides (ECON.bulkPlan on both)
    types: () => [...Object.keys(FAC), ...(war() ? ["airfield", "depot"] : [])].map((t) => ({ t, name: t === "airfield" ? WAR.airfield.name : t === "depot" ? WAR.depot.name : FAC[t] })),
    buildAll(type, dry) {
      const base = { market: 25, barracks: 25, port: 30, fort: 35, office: 60, factory: ECON.buildings.factory.cost, plaza: ECON.buildings.plaza.cost, airfield: WAR.airfield.cost, depot: WAR.depot.cost }[type];
      if (dry) {
        const p = myPlayer(), bs = (pub && pub.builds) || {};
        const lands = myLands().map((k) => ({ k, l: ECON.levelOf(fac(k), type), has: !!(ECON.levelOf(fac(k), type) || (bs[k] && bs[k].type === type)), ok: !(war() && bs[k]) && (type !== "port" || (COAST[k] || []).length > 0) }));
        return { ok: true, plan: ECON.bulkPlan(base, ECON.maxLevel[type] || 1, lands, p ? p.gold : 0) };
      }
      return move("buildAll", { facility: type }).then((r) => { feedback(r.msg, r.ok ? "ok" : "bad"); return r; });
    },
    busy: () => !!(myRevolt() || defending() || disNewW()), // a timed "name the flashing place" alert
    // the Find box: any country or sea, anyone's. Found this way, naming it doesn't count toward the Atlas.
    find(k) {
      if (WATERS[k]) { N.map.focusPoint(N.map.waterPoint(k), 3); select("water", k); }
      else { N.map.focusCountry(k, { pad: 2.2, maxZoom: 5 }); select("country", k); }
      assisted.add(k);
      return null;
    },
  };
  window.WorldMode = { probe, openJoin, leave, onCountry, onWater, onWild, onEmpty, submit, hint };
  window.WorldMode = { probe, openJoin, leave, onCountry, onWater, onWild, onEmpty, submit, hint, escKey };
  probe();
})();
