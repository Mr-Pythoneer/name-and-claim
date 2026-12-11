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
  const facDesc = (t, l) => (t === "port" ? "Lets you chart the water here" : t === "fort" ? `Makes it cost ${15 * l} more to attack` : t === "office" ? `${l > 1 ? `Hints come ${l} times as fast. ` : "Makes hint tokens. "}Lets you run ${ECON.officeAdmin(l)} more countries` : ECON.facEffect(t, l));

  let active = false, es = null, pub = null, me = null, myId = null, token = store.get(TOKEN_KEY);
  let skew = 0, sel = null, lastLogT = 0, hadLands = false, gaveUp = false;
  const missedOnce = new Set(), assisted = new Set();
  let mySieges = {}; // country -> siege I was running, to report the outcome
  let shownSiege = null;
  let seenEnd = Number(store.get(SEEN_KEY)) || 0;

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
    ui.panel.hidden = true;
    ui.go.textContent = "Claim";
    sel = null;
    for (const k of map.countryKeys) map.setCountry(k, { "data-state": "plain", style: null, "data-sel": false, "data-siege": false, "data-flash": false, "data-fort": false });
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

  // ---------- trouble: sounds, and showing where it is ----------
  const snd = (n) => window.Sound && window.Sound.play(n);
  let troubles = {};        // country -> { kind, ally } for every siege on me or my allies, and every revolt in my land
  let alarmOff = null, alarmKey = null, lastTick = null, doomHeard = 0;
  function showTrouble(k, label, ms) { // centre the map on it with some land around it, and mark it until it's over
    map.focusCountry(k, { pad: 4, minZoom: 1.5, maxZoom: 4 });
    map.raise(k);
    if (alarmOff) alarmOff();
    alarmOff = map.alarm(N.placeXY(k), label, Math.max(2000, ms + 1500));
    alarmKey = k;
  }
  function countdown(ends) { // a tick each of the last three seconds
    const left = Math.ceil((ends - now()) / 1000);
    if (left >= 1 && left <= 3 && lastTick !== ends + ":" + left) { lastTick = ends + ":" + left; snd("tick"); }
  }
  function clearTrouble() { if (alarmOff) alarmOff(); alarmOff = null; alarmKey = null; }
  function watchTrouble() {
    const now_ = {};
    for (const s of pub.sieges) if ((s.defender === myId || isAlly(s.defender)) && s.ends > now() - 1500) now_[s.country] = { kind: "siege", ally: s.defender !== myId };
    for (const v of pub.revolts || []) if (v.owner === myId) now_[v.country] = { kind: "revolt" };
    for (const k in troubles) {
      if (now_[k]) continue;
      const t = troubles[k], ok = t.ally ? isAlly(pub.owner[k]) : mine(k);
      snd(ok ? "held" : "lost");
      if (!t.ally) feedback(ok ? (t.kind === "siege" ? "Siege broken. The land is still yours." : "The revolt is over. The land is still yours.")
        : (t.kind === "siege" ? "The siege worked. You lost that country." : "It broke away. You lost that country."), ok ? "ok" : "bad");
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
    const p = myPlayer();
    const def = defending(), rv = myRevolt();
    if (gaveUp && !myLands().length) { gaveUp = false; hadLands = false; } // the surrender has reached us
    else if (!gaveUp && myLands().length) hadLands = true;

    // map
    for (const k of map.countryKeys) {
      const o = pub.owner[k];
      let st = o ? "owned" + (o === myId ? " me" : isAlly(o) ? " ally" : "") : "free";
      if (reach(k)) st += " reach";
      const s = siegeOn(k);
      map.setCountry(k, {
        "data-state": st,
        style: o ? `--pc:${player(o)?.color || "#888"}` : null,
        "data-sel": sel && sel.type === "country" && sel.key === k,
        "data-siege": s ? "1" : false,
        "data-flash": def && def.country === k ? "siege" : rv && rv.country === k ? "unrest" : false,
        "data-fort": o && fac(k).fort ? "1" : false,
        "data-mood": o !== myId ? false : rv && rv.country === k ? "revolt" : happy(k) < 30 ? "angry" : false,
      });
    }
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
    const A = $("#alert");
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
  }
  setInterval(() => { if (active && pub) render(); }, 400);

  function prompt() {
    if (pub && pub.paused) return "<b>Paused:</b> the host has stopped the clock. Moves wait until they resume.";
    const def = defending();
    if (def) return def.defender === myId ? "<b>Siege:</b> name the flashing country." : "<b>Ally under siege:</b> name the flashing country to help.";
    if (myRevolt()) return `<b>${myRevolt().rebellion ? "Rebellion" : "Revolt"}:</b> name the flashing country before it breaks away.`;
    if (sel && sel.fest && mine(sel.key)) return `<b>Festival:</b> type this country's name to hold it (${me ? me.festCost : "?"} gold).`;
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
  function panel() {
    if (!sel) { ui.panel.hidden = true; panelSig = ""; return; }
    const html = panelHTML();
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
    const o = pub.owner[k], g = pub.garrison[k] || 0, s = siegeOn(k);
    if (o === myId) {
      const d = defending(), rv = myRevolt();
      const hide = (d && d.country === k) || (rv && rv.country === k) || sel.fest;
      const p = myPlayer();
      let h = `<h3>${hide ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      if (!hide) h += worth(k, ECON.incomeMult(happy(k)));
      if (p && p.home === k && me) {
        const need = me.capitalNeed, weakCap = g < need && p.lands >= ECON.rebelMinLands;
        h += `<p class="sub${weakCap ? " warn" : ""}">Capital garrison ${g} of ${need} needed.${weakCap ? " Too weak: every country is less happy and rebellions come more often." : ""}${p.lands >= ECON.capitalOpenAt ? " Others can besiege your capital now. If it falls, far-off land breaks away." : ""}</p>`;
      }
      h += moodHTML(k, p);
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
    const t = ECON.target({ plaza: pl, hops, over, short, weak });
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
    else if (b.dataset.build) r = await move("build", { country: sel.key, facility: b.dataset.build });
    else if (b.dataset.reinf) r = await move("reinforce", { country: sel.key, amount: Number(b.dataset.reinf) });
    if (r) feedback(r.msg, r.ok ? "ok" : "bad");
    render();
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
      if (m !== myId) h += `<span class="mb"><button data-send-to="${m}" data-what="troops" title="Send 20 troops">+20 T</button><button data-send-to="${m}" data-what="gold" title="Send 20 gold">+20 G</button>${lead ? `<button class="ghost" data-remove="${m}" title="Remove from the alliance">x</button>` : ""}</span>`;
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
    if (r.ok) { sel = null; gaveUp = true; mySieges = {}; }
    feedback(r.msg, r.ok ? "info" : "bad");
    render();
  });

  // ---------- the end of a simulation ----------
  function markSeen(at) { seenEnd = at; store.set(SEEN_KEY, String(at)); }
  let typing = 0;
  function playEnd(e) {
    markSeen(e.at);
    sel = null; hadLands = false; mySieges = {}; shownSiege = null; troubles = {}; clearTrouble();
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
  $("#alert").addEventListener("click", () => { if (active && alarmKey) { map.focusCountry(alarmKey, { pad: 4, minZoom: 1.5, maxZoom: 4 }); if (!N.coarse) ui.input.focus(); } });

  // ---------- input ----------
  function select(type, key) { sel = { type, key }; render(); if (!N.coarse) ui.input.focus(); }
  function onCountry(k) { if (active) select("country", k); }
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

  async function submit(text) {
    if (!pub) return;
    const def = defending();
    if (def) return handle(await move("defend", { country: def.country, answer: text }), def.country, true);
    const rv = myRevolt();
    if (rv) return handle(await move("calm", { country: rv.country, answer: text }), rv.country, true);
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

  async function hint() {
    const def = defending();
    const k = def ? def.country : sel && sel.type !== "alliance" && (sel.type === "water" ? (canChart(sel.key) ? sel.key : null) : !mine(sel.key) && reach(sel.key) ? sel.key : null);
    if (!k) return feedback("Select something you're trying to name first.", "info");
    const r = await move("hint", { key: k });
    if (r.ok) assisted.add(k);
    feedback(r.msg, r.ok ? "info" : "bad");
  }

  window.WorldMode = { probe, openJoin, leave, onCountry, onWater, onWild, onEmpty, submit, hint };
  probe();
})();
