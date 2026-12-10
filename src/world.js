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
  const FAC = {
    market: ["Market", "+1.2 gold a second"], barracks: ["Barracks", "+0.9 troops a second"], port: ["Port", "Lets you chart the water here"],
    fort: ["Fort", "Makes it cost 15 more to attack"], office: ["Map Office", "Makes hint tokens"],
  };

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

  async function openJoin() {
    show("scr-join");
    $("#join-body").hidden = false;
    $("#join-offline").hidden = true;
    $("#join-msg").textContent = "Connecting...";
    const ok = await probe();
    if (!ok) { $("#join-body").hidden = true; $("#join-offline").hidden = false; return; }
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
    $("#s-lands-t").textContent = "/76";
    $("#s-waters-t").textContent = "/15";
    sel = null; pub = null; mySieges = {}; shownSiege = null; lastLogT = Date.now() - 60e3;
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
    $("#alert").hidden = true;
    $("#btn-surrender").hidden = true;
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
  const player = (id) => pub && pub.players.find((p) => p.id === id);
  const myPlayer = () => player(myId);
  const mine = (k) => pub && pub.owner[k] === myId;
  const myLands = () => (pub ? Object.keys(pub.owner).filter(mine) : []);
  const fac = (k) => (pub && pub.fac[k]) || {};
  const charted = () => (pub && pub.charted[myId]) || [];
  const siegeOn = (k) => pub && pub.sieges.find((s) => s.country === k);
  function reach(k) {
    if (!pub || mine(k)) return null;
    if (!myLands().length) return pub.owner[k] ? null : "start";
    for (const n of LAND[k]) if (mine(n)) return "land";
    for (const w of COAST[k]) if (charted().includes(w) && WATERS[w].coasts.some((c) => mine(c) && fac(c).port)) return "sea";
    return null;
  }
  const canChart = (w) => myLands().length && !charted().includes(w) && WATERS[w].coasts.some((c) => mine(c) && fac(c).port);
  function whyNot(k) {
    const d = player(pub.owner[k]);
    if (!d) return null;
    if (now() < d.shieldUntil) return `${esc(d.name)} is new and protected for ${Math.ceil((d.shieldUntil - now()) / 60e3)} more min.`;
    if (k === d.home && d.lands > 1) return `This is ${esc(d.name)}'s capital. Take the rest of their land first.`;
    if (siegeOn(k)) return "Already under siege.";
    const left = (pub.changed[k] || 0) + pub.rules.recaptureMs - now();
    if (left > 0) return `Just changed hands. Attackable in ${Math.ceil(left / 1000)}s.`;
    if (pub.sieges.some((s) => s.attacker === myId)) return "Finish your current siege first.";
    return null;
  }
  const defending = () => pub && pub.sieges.filter((s) => s.defender === myId && s.ends > now()).sort((a, b) => a.ends - b.ends)[0];
  const attacking = () => pub && pub.sieges.find((s) => s.attacker === myId);

  // ---------- drawing ----------
  let raf = 0;
  // setTimeout, not requestAnimationFrame: background tabs must keep up with sieges too
  function render() { if (!raf) raf = setTimeout(() => { raf = 0; draw(); }, 16); }
  function draw() {
    if (!active || !pub) return;
    const p = myPlayer();
    const def = defending();
    if (gaveUp && !myLands().length) { gaveUp = false; hadLands = false; } // the surrender has reached us
    else if (!gaveUp && myLands().length) hadLands = true;

    // map
    for (const k of map.countryKeys) {
      const o = pub.owner[k];
      let st = o ? "owned" + (o === myId ? " me" : "") : "free";
      if (reach(k)) st += " reach";
      const s = siegeOn(k);
      map.setCountry(k, {
        "data-state": st,
        style: o ? `--pc:${player(o)?.color || "#888"}` : null,
        "data-sel": sel && sel.type === "country" && sel.key === k,
        "data-siege": s ? "1" : false,
        "data-flash": def && def.country === k ? "siege" : false,
        "data-fort": o && fac(k).fort ? "1" : false,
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
      $("#s-gold-r").textContent = "+" + p.rates.gold.toFixed(1) + "/s";
      $("#s-troops").textContent = p.troops;
      $("#s-troops-r").textContent = "+" + p.rates.troops.toFixed(1) + "/s";
      $("#s-hints").textContent = p.hints;
      $("#s-lands").textContent = p.lands;
      $("#s-waters").textContent = charted().length;
    }
    $("#btn-surrender").hidden = !myLands().length;
    if (window.SimFX) window.SimFX.setSim(pub.sim || 1);

    // players
    const rows = pub.players.slice().sort((a, b) => b.lands - a.lands || a.name.localeCompare(b.name));
    const claimed = Object.keys(pub.owner).length;
    $("#players").innerHTML = `<div class="pl-h">Players ${rows.filter((r) => r.online).length}/${rows.length}</div>` + rows.slice(0, 12).map((r) =>
      `<div class="pl${r.id === myId ? " me" : ""}${r.online ? "" : " off"}"><i style="background:${r.color}"></i><span class="pn">${esc(r.name)}${r.id === myId ? " (you)" : ""}${r.wins ? `<small class="pw" title="Simulations won">${r.wins} won</small>` : ""}</span><span class="pc">${r.lands}</span></div>`).join("") +
      `<div class="pl-w"><span>World claimed ${claimed}/${pub.total}</span><span>war at ${pub.endAt}</span></div>` +
      `<div class="pl-bar"><i style="width:${(100 * claimed) / pub.total}%"></i><b style="left:${(100 * pub.endAt) / pub.total}%"></b></div>`;

    // log
    for (const e of pub.log) if (e.t > lastLogT) { lastLogT = e.t; N.log(e.text); }

    // siege outcomes for my attacks
    for (const k in mySieges) {
      if (siegeOn(k)) continue;
      const s = mySieges[k];
      delete mySieges[k];
      if (mine(k)) { feedback(`The siege worked. ${COUNTRIES[k].name} is yours.`, "ok"); map.ping(map.centroid(k), COUNTRIES[k].name, "claim", 2500); }
      else feedback(`${esc(player(s.defender)?.name || "They")} held ${COUNTRIES[k].name}. You lost ${s.cost} troops.`, "bad");
    }
    const att = attacking();
    if (att) mySieges[att.country] = att;

    // the end of the simulation
    document.body.classList.toggle("doom", !!pub.doom);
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
    const A = $("#alert");
    if (def) {
      if (shownSiege !== def.country + def.started) {
        shownSiege = def.country + def.started;
        map.ensureVisible(def.country, false);
        map.raise(def.country);
        if (!N.coarse) ui.input.focus();
      }
      A.hidden = false;
      A.dataset.kind = "siege";
      $("#alert-kind").textContent = `Under siege: ${player(def.attacker)?.name || "someone"}`;
      $("#alert-text").textContent = def.tries >= 2 ? "Out of chances. Brace for it." : "Type the name of the flashing country to break the siege.";
      $("#alert-bar").style.width = Math.max(0, (100 * (def.ends - now())) / pub.rules.siegeMs) + "%";
    } else if (att) {
      A.hidden = false;
      A.dataset.kind = "attacking";
      $("#alert-kind").textContent = `Siege: ${player(att.defender)?.name || "defender"} has ${Math.max(0, Math.ceil((att.ends - now()) / 1000))}s`;
      $("#alert-text").textContent = player(att.defender)?.online ? "They're online. If they name it in time, the siege breaks." : "They're offline. Hold on.";
      $("#alert-bar").style.width = Math.max(0, (100 * (att.ends - now())) / pub.rules.siegeMs) + "%";
    } else {
      A.hidden = true;
      shownSiege = null;
    }

    ui.prompt.innerHTML = prompt();
    panel();
  }
  setInterval(() => { if (active && pub) render(); }, 400);

  function prompt() {
    const def = defending();
    if (def) return "<b>Siege:</b> name the flashing country.";
    if (!myLands().length) {
      const lead = hadLands ? "Your empire fell. " : "";
      return sel && sel.type === "country" && !pub.owner[sel.key]
        ? `${lead}Type this country's name to start your empire here.`
        : `${lead}Pick a starting country: click any unclaimed one.`;
    }
    if (!sel) return "Click a lit country next to your land, or a sea marker.";
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `${WATERS[k].name} is charted.`;
      if (canChart(k)) return `Name this water to chart it (${me ? me.chartCost : "?"} gold).`;
      return "You need a Port on this water's coast to chart it.";
    }
    if (mine(k)) return "Your land.";
    const how = reach(k);
    if (!how) return "Out of reach. Take a country next to it, or chart a sea that touches it.";
    const cd = me && me.cooldown[k] ? Math.ceil((me.cooldown[k] - now()) / 1000) : 0;
    if (cd > 0) return `Scouts regrouping. ${cd}s.`;
    if (pub.owner[k]) {
      const why = whyNot(k);
      return why || `Name it to lay siege (${pub.costs[k]} troops).`;
    }
    return `Name it to take it (${me ? me.claimCost + (how === "sea" ? 3 : 0) : "?"} troops${how === "sea" ? ", by sea" : ""}).`;
  }

  let panelSig = "";
  function panel() {
    if (!sel) { ui.panel.hidden = true; panelSig = ""; return; }
    const html = panelHTML();
    if (html !== panelSig) { panelSig = html; ui.panel.innerHTML = html; }
    ui.panel.hidden = false;
  }
  function panelHTML() {
    const k = sel.key;
    if (sel.type === "water") {
      if (charted().includes(k)) return `<h3>${WATERS[k].name}</h3><p class="sub">Charted. Ships reach every country on its shores.</p>`;
      return `<h3>Uncharted water</h3><p class="sub">${canChart(k) ? `Name it to chart it. ${me.chartCost} gold.` : "Needs a Port on one of its shores."}</p>`;
    }
    const o = pub.owner[k], g = pub.garrison[k] || 0, s = siegeOn(k);
    if (o === myId) {
      const d = defending();
      const hide = d && d.country === k;
      const p = myPlayer();
      let h = `<h3>${hide ? "Your land" : COUNTRIES[k].name}${p && p.home === k ? ' <span class="tag">Capital</span>' : ""}</h3>`;
      h += `<p class="sub">Garrison ${g}. Attacking it costs ${pub.costs[k]} troops.${s ? " Under siege." : ""}</p>`;
      h += `<div class="reinf"><span>Move troops in</span>${[5, 20, 50].map((n) => `<button data-reinf="${n}" ${p && p.troops >= 1 ? "" : "disabled"}>+${n}</button>`).join("")}</div><div class="facs">`;
      for (const t in FAC) {
        if (t === "port" && !COAST[k].length) continue;
        if (fac(k)[t]) { h += `<div class="fac built"><b>${FAC[t][0]}</b><small>${FAC[t][1]}</small><span>Built</span></div>`; continue; }
        const c = me ? me.facCost[t] : 0;
        h += `<button class="fac" data-build="${t}" ${p && p.gold >= c ? "" : "disabled"}><b>${FAC[t][0]}</b><small>${FAC[t][1]}</small><span>${c} gold</span></button>`;
      }
      return h + "</div>";
    }
    if (o) {
      const d = player(o);
      let h = `<h3><i class="sw" style="background:${d?.color}"></i>${esc(d?.name || "?")}${d && !d.online ? " (offline)" : ""}</h3>`;
      h += `<p class="sub">Garrison ${g}${fac(k).fort ? ", fort" : ""}. Siege cost ${pub.costs[k]} troops.${d && !d.online ? " Offline players are 50% harder to attack." : ""}</p>`;
      if (s) h += `<p class="sub">Under siege by ${esc(player(s.attacker)?.name || "?")}.</p>`;
      if (!reach(k)) h += `<p class="sub">Out of your reach.</p>`;
      else { const why = whyNot(k); if (why) h += `<p class="sub">${why}</p>`; }
      return h;
    }
    if (!myLands().length) return `<h3>Unclaimed land</h3><p class="sub">Start here: you get a Barracks, plus a Port if it's on the coast, and 5 minutes of protection.</p>`;
    return `<h3>Unclaimed land</h3><p class="sub">${reach(k) ? `Reachable by ${reach(k)}. ${me.claimCost + (reach(k) === "sea" ? 3 : 0)} troops.` : "Out of reach."}</p>`;
  }

  ui.panel.addEventListener("click", async (e) => {
    if (!active || !sel) return;
    const b = e.target.closest("button");
    if (!b) return;
    let r;
    if (b.dataset.build) r = await move("build", { country: sel.key, facility: b.dataset.build });
    else if (b.dataset.reinf) r = await move("reinforce", { country: sel.key, amount: Number(b.dataset.reinf) });
    if (r) feedback(r.msg, r.ok ? "ok" : "bad");
  });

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
    sel = null; hadLands = false; mySieges = {}; shownSiege = null;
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

  // ---------- input ----------
  function select(type, key) { sel = { type, key }; render(); if (!N.coarse) ui.input.focus(); }
  function onCountry(k) { if (active) select("country", k); }
  function onWater(k) { if (active) select("water", k); }
  function onWild() { if (!active) return; sel = null; render(); feedback("Not on the list. Nobody can claim it.", "info"); }
  function onEmpty() { if (!active) return; sel = null; render(); }

  function handle(r, key) {
    feedback(r.msg, r.ok ? "ok" : "bad");
    const g = r.grade;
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
    if (def) return handle(await move("defend", { country: def.country, answer: text }), def.country);
    if (!sel) return feedback(myLands().length ? "Click a country or a sea marker first." : "Click an unclaimed country first.", "info");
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
    const k = def ? def.country : sel && (sel.type === "water" ? (canChart(sel.key) ? sel.key : null) : !mine(sel.key) && reach(sel.key) ? sel.key : null);
    if (!k) return feedback("Select something you're trying to name first.", "info");
    const r = await move("hint", { key: k });
    if (r.ok) assisted.add(k);
    feedback(r.msg, r.ok ? "info" : "bad");
  }

  window.WorldMode = { probe, openJoin, leave, onCountry, onWater, onWild, onEmpty, submit, hint };
  probe();
})();
