#!/usr/bin/env node
// Name & Claim world server. No dependencies: Node's http module, Server-Sent Events for live
// updates, JSON POSTs for moves. Serves the game page too, so friends just open the printed address.
//
//   node server/server.js            start (port 8790, or PORT=...)
//   node server/server.js --reset    wipe the shared world first
//   node server/server.js --save test.json    use another save file (for testing)
//   node server/server.js --end-at 0.05       end the simulation at 5% claimed (for testing)
//   node server/server.js --war      World War rules (same as typing "war on"; it's kept in the save)
//   node server/server.js --classic  Classic rules (same as typing "war off")
//   A new world starts on the entire world map with World War on; --map study picks the study list.
//
// Every answer is checked here, not in the browser, so nobody can claim land from the console.
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const readline = require("readline");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT) || 8790;
// --save <file> keeps a test world apart from the real one
const saveArg = process.argv.indexOf("--save");
const SAVE = saveArg > 0 && process.argv[saveArg + 1] ? path.resolve(process.argv[saveArg + 1]) : path.join(__dirname, "world.json");
const PAGE = path.join(ROOT, "docs", "index.html");

// ---------- shared game data (same files the page uses) ----------
const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ["src/data/places.js", "src/data/links.js", "src/data/full-links.js", "src/data/full.js", "src/data/geo.js", "src/data/calendar.js", "src/data/seasons.js", "src/data/terrain.js", "src/data/economy.js", "src/data/stats.js", "src/data/war.js", "src/data/tech.js", "src/data/plans.js", "src/data/spies.js", "src/data/wonders.js", "src/data/disasters.js", "src/data/occupation.js", "src/answer.js"]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
}
const D = ctx.window, Answer = D.Answer, E = D.ECON; // E: happiness, morale, supplies (shared with the page)
const WAR = D.WAR;
const CAL = D.CAL; // World War calendar: the date, seasons and hard winters (src/data/calendar.js, shared with the page)
const SEASONS = D.SEASONS; // World War seasons' effects and building times (src/data/seasons.js, shared with the page)
const TERRAIN = D.TERRAIN; // World War terrain and hard landings (src/data/terrain.js, shared with the page)
const SPY = D.SPY; // spies (src/data/spies.js, shared with the page)
const WONDERS = D.WONDERS; // regional wonders (src/data/wonders.js, shared with the page)
const DIS = D.DIS; // natural disasters in World War (src/data/disasters.js, shared with the page)
const PLANS = D.PLANS; // World War battle plans and supply lines (src/data/plans.js, shared with the page)
const OCC = D.OCC; // World War occupation and encirclement (src/data/occupation.js, shared with the page)
const TECH = D.TECH; // World War research in the capital (src/data/tech.js, shared with the page) // World War: armies, routes and battles (src/data/war.js, shared with the page)
// The map is "study" (the 76 on the list) or "full" (every country, src/data/full.js). These tables are
// filled in place, so the host can switch maps while the server runs (admin "map").
const COUNTRIES = {}, WATERS = {}, PLACES = {}, LAND = {}, COAST = {};
const hopCache = new Map(); // capital -> hops to every country
const YIELD = {};              // country -> what it pays in a second (size, seas, neighbours); rebuilt with the map
const STATS = D.STATS;         // World War yields from real population and economy (src/data/stats.js, shared with the page)
const geoOf = (k) => ({ area: D.COUNTRY_AREA[k], coasts: COAST[k].length, neighbours: LAND[k].size });
const yieldOf = (k) => (warOn() ? warYieldOf(k) : YIELD[k] || (YIELD[k] = E.yieldOf(geoOf(k))));
const warYieldOf = (k) => YIELD["war:" + k] || (YIELD["war:" + k] = STATS.yieldOf(k, geoOf(k)));
let INDEX = null, TOTAL = 0, MAP = "study";
function loadMap(name) {
  MAP = name === "full" ? "full" : "study";
  const m = D.buildMapset(MAP);
  for (const o of [COUNTRIES, WATERS, PLACES, LAND, COAST]) for (const k in o) delete o[k];
  for (const [key, , name, region, aliases] of m.COUNTRY_ROWS) COUNTRIES[key] = PLACES[key] = { key, name, region, aliases };
  for (const w of m.WATER_ROWS) WATERS[w.key] = PLACES[w.key] = w;
  INDEX = Answer.buildIndex(Object.values(PLACES));
  for (const k in COUNTRIES) { LAND[k] = new Set(); COAST[k] = []; }
  for (const [a, b] of m.LAND_LINKS) { LAND[a].add(b); LAND[b].add(a); }
  for (const w of m.WATER_ROWS) for (const c of w.coasts) COAST[c].push(w.key);
  TOTAL = Object.keys(COUNTRIES).length;
  hopCache.clear();
  for (const k in YIELD) delete YIELD[k];
}
loadMap("study");

// ---------- rules (all the balance numbers live here) ----------
const R = {
  startGold: 40, startTroops: 20,
  shieldMs: 5 * 60e3,          // new empires can't be attacked for 5 minutes
  siegeMs: 10e3,               // owner (or an ally) has about 10 s to name the country and break a siege when armies are even
  siegeMin: 4e3, siegeMax: 20e3, // a much bigger attacking army cuts that toward 4 s; a much bigger defending army stretches it toward 20 s
  recaptureMs: 2 * 60e3,       // a country that just changed hands can't be attacked again for 2 minutes
  revealAfter: 2, scoutCooldownMs: 6e3,
  missPenalty: 0.3,
  offlineIncome: 0.25,         // offline empires earn a quarter of their normal rate
  offlineDefence: 1.5,         // and are harder to attack (cost x1.5), so nobody gets wiped overnight
  troopCap: Infinity, goldCap: Infinity, // no ceilings on stored troops or gold
  hintMax: 4, officeEverySec: 110,
  endShare: 0.95,              // once 95% of the countries are claimed, nuclear war ends the simulation
  endWarnMs: 60e3,             // after a 60 s countdown everyone can see
  // no cyans or teals: the map's own land colour is cyan, so players need to stand out from it
  palette: ["#ffb000", "#ff4fd8", "#ff5555", "#f4f450", "#b6ff3a", "#e6e6e6", "#ff8a3d", "#b18cff",
    "#ff9ec7", "#5bff8f", "#6f7dff", "#c8a06a", "#d94cff", "#ff7a7a", "#fff3a0", "#ffd1a1"],
};
const FAST = process.argv.includes("--fast");
if (FAST) { R.shieldMs = 4e3; R.recaptureMs = 6e3; R.endWarnMs = 12e3; E.rebelCheckMs = 5e3; console.log("--fast: short timers for testing"); }
const endArg = process.argv.indexOf("--end-at"); // e.g. --end-at 0.05 to test the world ending with a few countries
if (endArg > 0) R.endShare = Math.min(1, Math.max(0.01, Number(process.argv[endArg + 1]) || R.endShare));
const endAt = () => Math.ceil((TOTAL - Object.keys((typeof W !== "undefined" && W.nuked) || {}).length) * R.endShare);
const FAC = { market: 25, barracks: 25, port: 30, fort: 35, office: 60, factory: E.buildings.factory.cost, plaza: E.buildings.plaza.cost, airfield: WAR.airfield.cost, depot: WAR.depot.cost }; // airfield, depot: World War only

const claimCost = (pid) => 6 + Math.floor(landsOf(pid).length * 1.1);
const chartCost = (pid) => (wfx(pid).freeChart ? 0 : 15 + 5 * (W.charted[pid] || []).length); // free with the Southern Lighthouse
const lvOf = (k, type) => E.levelOf(W.fac[k], type);
// cost of the next level of a building in country k (level 1 = building it); more of the same elsewhere costs more
const facCost = (pid, type, k) => {
  const l = k ? lvOf(k, type) : 0;
  return E.levelCost(FAC[type], l, landsOf(pid).filter((c) => c !== k && (lvOf(c, type) || (W.builds && W.builds[c] && W.builds[c].type === type))).length); // one under construction counts
};
function attackCost(country) {
  const def = W.owner[country];
  let c = 10 + (W.garrison[country] || 0) + 15 * lvOf(country, "fort") + guardAt(country); // a capital's guard on top
  if (def && !online(def)) c = Math.ceil(c * R.offlineDefence);
  return c;
}
const happyOf = (k) => (W.happy[k] === undefined ? E.happyStart : W.happy[k]);
function rates(pid) {
  const lands = landsOf(pid);
  let gold = 0.6 + 0.7 * (W.charted[pid] || []).length, troops = 0.5, land = 0;
  for (const k of lands) { // each country pays in by its size and position, and according to its mood
    const m = E.incomeMult(happyOf(k)) * damageMult(k) * occMult(k) * cutMult(k), f = W.fac[k] || {}, y = yieldOf(k); // damageMult: natural disasters; occMult, cutMult: occupation and encirclement
    gold += (y.gold + E.marketGold(E.levelOf(f, "market"))) * m;
    troops += (y.troops + E.barracksTroops(E.levelOf(f, "barracks"))) * m;
    land += y.supplies * m;
  }
  const factories = lands.reduce((a, k) => a + lvOf(k, "factory") * damageMult(k) * occMult(k) * cutMult(k), 0); // levels, not buildings (less in struck land)
  const im = W.admin.income ?? 1, fx = wfx(pid); // fx: the wonders they hold
  // in World War each country trains its own troops (warGrowth already includes the income setting and the Sun Citadel)
  return { gold: gold * im * fx.gold, troops: warOn() ? warRate(lands) : troops * im * fx.troops, supplies: (E.baseSupplies + land + E.factorySupplies * factories) * fx.supplies - E.upkeep * lands.length };
}
const adminCap = (pid) => E.adminCap(landsOf(pid).reduce((a, k) => a + E.officeAdmin(lvOf(k, "office")), 0));
const overBy = (pid) => Math.max(0, landsOf(pid).length - adminCap(pid));
function hopsFrom(home) {
  if (!home) return {};
  if (!hopCache.has(home)) hopCache.set(home, E.hops(home, LAND));
  return hopCache.get(home);
}
// the capital guard (E.capitalGuard): it never moves and can't be sent or traded. Its full size follows the land the
// owner holds; in World War its current strength is W.guard[pid] (missing = full), which battles and air strikes wear
// down and the clock refills. In Classic it's always at full size.
const guardCap = (p) => (p && p.home && W.owner[p.home] === p.id ? E.capitalGuard(landsOf(p.id).length) : 0);
const guardOf = (p) => { const c = guardCap(p); return !c ? 0 : warOn() ? Math.min(c, W.guard[p.id] ?? c) : c; };
const capitalOf = (k) => { const p = W.players[W.owner[k]]; return p && p.home === k ? p : null; };
const guardAt = (k) => guardOf(capitalOf(k)); // the guard fighting for country k (0 unless it's someone's capital)
// losing your capital: morale and happiness crash, and far-off unhappy land breaks away
function capitalFell(d, lost, now, by) {
  scene("capitalFalls", { to: d.id, k: lost, name: COUNTRIES[lost].name, by: by ? by.name : "", byId: by ? by.id : null });
  const hops = hopsFrom(lost), left = landsOf(d.id);
  d.morale = E.clampMorale(d.morale + E.capitalFallMorale);
  let gone = 0;
  for (const k of left) {
    W.happy[k] = Math.max(0, happyOf(k) + E.capitalFallHappy);
    if (E.hopsOf(hops, k) >= E.capitalFallHops && W.happy[k] < 50) {
      dropOwner(k); delete W.garrison[k]; delete W.fac[k]; delete W.happy[k]; delete W.revolts[k]; delete W.festCool[k];
      W.changed[k] = now;
      gone++;
    }
  }
  const rest = landsOf(d.id).sort((a, b) => (W.garrison[b] || 0) - (W.garrison[a] || 0));
  d.home = rest[0] || null;
  W.guard[d.id] = 0; // the guard fell with it; the new capital's guard grows from nothing
  log(`${d.name}'s capital fell.${gone ? ` ${gone} ${gone === 1 ? "country" : "countries"} broke away.` : ""}`);
}
// switch the map: land on countries the new map doesn't have goes back to nobody
function setMap(name) {
  loadMap(name);
  W.map = MAP;
  let freed = 0;
  for (const k of Object.keys(W.owner)) {
    if (COUNTRIES[k]) continue;
    dropOwner(k); freed++;
    for (const o of [W.garrison, W.fac, W.happy, W.revolts, W.festCool, W.revoltCool, W.sieges, W.changed]) delete o[k];
  }
  for (const a of Object.values(W.armies || {})) if (!COUNTRIES[a.to] || !COUNTRIES[a.from]) { delete W.armies[a.id]; retreat(a.owner, a.n, a.from); }
  for (const b of Object.values(W.battles || {})) if (!COUNTRIES[b.country]) { delete W.battles[b.country]; retreat(b.att, b.a, b.from); }
  W.clashes = W.clashes || {};
  for (const c of Object.values(W.clashes)) if (!PLACES_OK(c)) { delete W.clashes[c.id]; retreat(c.att, c.a, c.armyA.from); retreat(c.def, c.d, c.armyB.from); }
  for (const p of Object.values(W.players)) if (p.home && !COUNTRIES[p.home]) p.home = landsOf(p.id).sort((a, b) => (W.garrison[b] || 0) - (W.garrison[a] || 0))[0] || null;
  for (const v of Object.values(W.sieges)) if (!COUNTRIES[v.country]) delete W.sieges[v.country];
  for (const w in W.wonders || {}) if (!COUNTRIES[W.wonders[w].at]) delete W.wonders[w];
  landsCache = null;
  return freed;
}
const bumpMorale = (p, what) => { if (p) p.morale = E.clampMorale((p.morale ?? E.moraleStart) + E.morale[what]); };

// ---------- world state ----------
function blankWorld() {
  return { v: 1, sim: 1, doom: null, lastEnd: null, history: [], alliances: {}, invites: {}, truces: {}, happy: {}, revolts: {}, festCool: {}, revoltCool: {}, players: {}, owner: {}, garrison: {}, fac: {}, charted: {}, sieges: {}, changed: {}, log: [], created: Date.now(),
    nuked: {}, // countries wiped off the map by a nuke: nobody can hold them until the next simulation
    wonders: {}, // regional wonders built this simulation (src/data/wonders.js)
    armies: {}, battles: {}, clashes: {}, // World War: armies on the move (id -> army), battles (country -> battle), clashes (id -> two armies that met)
    calSecs: 0, // game seconds since this simulation began: the calendar's clock (stops while paused; src/data/calendar.js)
    builds: {}, // World War constructions: country -> { type, to, left (seconds of work at full speed), total, cost, owner }
    guard: {}, // World War: each player's capital guard now (pid -> troops; missing = full)
    occ: {}, cut: {}, // World War occupation (country -> OCC.occupy record) and cut-off land (country -> { o, at, pt }); src/data/occupation.js
    admin:{ paused: 0, peaceUntil: 0, noRebels: false, income: 1, fatigue: 1, war: false }, // host settings, kept in the save
    map: "study" };
}
let W = blankWorld();
let loaded = false; // false: a brand-new world, which starts on the entire world map with World War on
if (!process.argv.includes("--reset") && fs.existsSync(SAVE)) {
  try { W = { ...blankWorld(), ...JSON.parse(fs.readFileSync(SAVE, "utf8")) }; loaded = true; } catch (e) { console.error("world.json unreadable, starting fresh:", e.message); }
}
W.guard = W.guard || {};
W.occ = W.occ || {}; W.cut = W.cut || {};
for (const p of Object.values(W.players)) { p.supplies ??= E.startSupplies; p.morale ??= E.moraleStart; }
// --full-world (or --map full / --map study) picks the map; otherwise the saved world's map is kept
const mapArg = process.argv.includes("--full-world") ? "full" : process.argv.includes("--map") ? process.argv[process.argv.indexOf("--map") + 1] : null;
if (mapArg) W.map = mapArg === "full" ? "full" : "study";
else if (!loaded) W.map = "full";
const misses = {}; // `${pid}:${key}` -> count (not saved)
const cooldown = {}; // `${pid}:${key}` -> until ms

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = SAVE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(W));
    fs.renameSync(tmp, SAVE);
  }, 1500);
}

// after the 16 hand-picked colours: spread hues by the golden angle, skipping the cyans the map is drawn in
const lastJoin = new Map();
function extraColor(used) {
  for (let i = Object.keys(W.players).length; ; i++) {
    let h = (i * 137.508) % 360;
    if (h > 165 && h < 210) continue;
    const l = [62, 52, 72][i % 3];
    const c = hsl(h, 88, l);
    if (!used.has(c) || i > 5000) return c;
  }
}
function hsl(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return "#" + f(0) + f(8) + f(4);
}
// time the defender gets: 10 s at even troops, scaled by the square root of defender/attacker troops
// (+10 on each side so small early armies don't swing it wildly). Same formula in src/world.js.
// the attacker's morale scales it too (E.siegeMult)
// ---------- army fatigue: every take tires your army; it wears off with time (rules in economy.js) ----------
const FT = E.fatigue;
const fatScale = () => (W.admin.war ? 0 : W.admin.fatigue ?? 1); // host setting: 0 = off, 2 = tire twice as fast; always off in World War
const fatigueOf = (p, now = Date.now()) => (p.fat ? Math.max(0, p.fat - FT.regen * (now - (p.fatAt || now)) / 1000) : 0);
function tire(p, add, now) {
  p.fat = Math.min(FT.max, fatigueOf(p, now) + add);
  p.fatAt = now;
  p.restUntil = now + FT.restSec(p.fat) * 1000;
}
const siegeTime = (att, def, morale = E.moraleRest) =>
  Math.round(Math.min(R.siegeMax, Math.max(R.siegeMin, R.siegeMs * Math.sqrt((def + 10) / (att + 10)) * E.siegeMult(morale))) / 100) * 100;
// lands by owner: built once and thrown away whenever an owner changes (reads far outnumber writes)
let landsCache = null;
let cutDirty = true; // ownership, a capital, charting or an alliance changed: work out the cut-off land again (cutUpdate)
function setOwner(k, pid) { W.owner[k] = pid; landsCache = null; cutDirty = true; replayNote(k); if (W.builds && W.builds[k] && W.builds[k].owner !== pid) delete W.builds[k]; } // a construction is lost with the land
function dropOwner(k) { delete W.owner[k]; landsCache = null; cutDirty = true; replayNote(k); if (W.builds) delete W.builds[k]; }
const landsOf = (pid) => {
  if (!landsCache) {
    landsCache = new Map();
    for (const k in W.owner) { const o = W.owner[k]; (landsCache.get(o) || landsCache.set(o, []).get(o)).push(k); }
  }
  return (landsCache.get(pid) || []).slice();
};
// ---------- the replay: every change of hands in this simulation, for the timelapse at its end ----------
// W.replay = { sim, t0, start: {country: pid|"x"}, owners: {pid: {name, color}}, events: [[ms after t0, country, pid|null|"x"]] }
// ("x" is land wiped out by a nuke). At the end of a simulation it moves to W.lastReplay. Served by GET /api/replay.
const REPLAY_MAX = 20000; // events; past that it stops recording and is marked cut short
function newReplay(now) {
  const rp = { sim: W.sim, t0: now, start: {}, owners: {}, events: [] };
  for (const k in W.owner) { rp.start[k] = W.owner[k]; replayWho(rp, W.owner[k]); }
  for (const k in W.nuked || {}) if (W.nuked[k]) rp.start[k] = "x";
  return rp;
}
function replayWho(rp, pid) {
  const p = W.players[pid];
  if (p && !rp.owners[pid]) rp.owners[pid] = { name: p.name, color: p.color };
}
function replayNames(rp) { // players can be renamed; anyone kicked keeps the name they had
  for (const pid in rp.owners) { const p = W.players[pid]; if (p) rp.owners[pid] = { name: p.name, color: p.color }; }
}
function replayNote(k) {
  if (!W.replay) W.replay = newReplay(Date.now()); // after a wipe
  const rp = W.replay;
  if (rp.cut) return;
  if (rp.events.length >= REPLAY_MAX) { rp.cut = true; return; }
  const o = W.nuked && W.nuked[k] ? "x" : W.owner[k] || null;
  if (o && o !== "x") replayWho(rp, o);
  rp.events.push([Date.now() - rp.t0, k, o]);
}
// worlds saved before replays (or a different simulation's) start one now, from the land as it is
if (!W.replay || W.replay.sim !== W.sim) W.replay = newReplay(Date.now());

const streams = new Map(); // pid -> Set(res)
const anon = new Set();    // spectator streams
const online = (pid) => (streams.get(pid) || new Set()).size > 0;
function log(text) {
  W.log.push({ t: Date.now(), text });
  if (W.log.length > 40) W.log.shift();
}

// ---------- alliances ----------
const ALLY_MAX = 4;            // small enough that the whole server can't team up
const TRUCE_MS = 2 * 60e3;     // after a split, ex-allies can't attack each other for 2 minutes
const INVITE_MS = 5 * 60e3;
const allianceOf = (pid) => Object.values(W.alliances).find((a) => a.members.includes(pid)) || null;
const allied = (a, b) => !!a && !!b && a !== b && !!allianceOf(a) && allianceOf(a) === allianceOf(b);
const pairKey = (a, b) => [a, b].sort().join(":");
const truceLeft = (a, b) => Math.max(0, (W.truces[pairKey(a, b)] || 0) - Date.now());
function removeMember(pid) {
  const al = allianceOf(pid);
  if (!al) return null;
  al.members = al.members.filter((m) => m !== pid);
  cutDirty = true; // an ally's land no longer joins theirs
  for (const m of al.members) W.truces[pairKey(pid, m)] = Date.now() + TRUCE_MS;
  if (!al.members.length) delete W.alliances[al.id];
  else if (al.leader === pid) al.leader = al.members[0];
  return al;
}
const allianceLands = (al) => al.members.reduce((n, m) => n + landsOf(m).length, 0);

// give every country a player holds back to the world
function freeLands(pid) {
  for (const k of landsOf(pid)) { dropOwner(k); delete W.garrison[k]; delete W.fac[k]; delete W.changed[k]; delete W.happy[k]; delete W.revolts[k]; delete W.festCool[k]; }
  for (const k in W.sieges) if (W.sieges[k].attacker === pid || W.sieges[k].defender === pid) delete W.sieges[k];
  for (const a of Object.values(W.armies)) if (a.owner === pid) delete W.armies[a.id];
  for (const b of Object.values(W.battles)) { // their attacks stop; land they were defending fights on as free land
    if (b.att === pid) delete W.battles[b.country];
    else if (b.def === pid) b.def = null;
  }
  delete W.charted[pid];
}
function freshStart(p) {
  Object.assign(p, { gold: R.startGold, troops: R.startTroops, supplies: E.startSupplies, morale: E.moraleStart, hints: 1, hintClock: 0, home: null, shieldUntil: 0, wonderRun: null, wonderCd: {}, libClock: 0, crossed: {} });
  for (const k in misses) if (k.startsWith(p.id + ":")) delete misses[k];
  for (const k in cooldown) if (k.startsWith(p.id + ":")) delete cooldown[k];
}

// the end of a simulation: rank everyone, wipe the map, start the next one
// opt.cause "void" / "moon": opt.by finished a secret research (the void ship, Moonshot) and wins alone;
// "contact": First Contact went badly and the world fell, so nobody wins
function endSimulation(now, opt = {}) {
  const top = Object.values(W.players)
    .map((p) => ({ id: p.id, name: p.name, color: p.color, lands: landsOf(p.id).length }))
    .filter((r) => r.lands > 0)
    .sort((a, b) => b.lands - a.lands)
    .slice(0, 8);
  const cause = opt.cause || null;
  const by = (cause === "void" || cause === "moon") && opt.by ? { id: opt.by.id, name: opt.by.name, color: opt.by.color } : null;
  const best = by ? [by] : cause === "contact" ? [] : top.filter((r) => r.lands === top[0].lands); // a tie shares the win; a secret's winner wins alone
  for (const r of best) if (W.players[r.id]) W.players[r.id].wins = (W.players[r.id].wins || 0) + 1;
  const allies = Object.values(W.alliances).map((a) => ({ name: a.name, lands: allianceLands(a), size: a.members.length }))
    .filter((a) => a.lands > 0).sort((a, b) => b.lands - a.lands).slice(0, 3);
  W.lastEnd = { sim: W.sim, at: now, claimed: Object.keys(W.owner).length, top, allies, ...(cause ? { cause } : {}), ...(by ? { by } : {}) };
  W.history = [...(W.history || []), { sim: W.sim, at: now, winners: best.map((r) => r.name), lands: top[0] ? top[0].lands : 0, ...(cause ? { cause } : {}) }].slice(-20);
  if (W.replay) { replayNames(W.replay); W.lastReplay = { ...W.replay, t1: now }; }
  for (const p of Object.values(W.players)) { freshStart(p); p.stats = { claimed: 0, taken: 0, defended: 0 }; }
  for (const p of Object.values(W.players)) { p.fat = 0; p.restUntil = 0; } // a new simulation starts rested
  W.owner = {}; landsCache = null; W.garrison = {}; W.fac = {}; W.charted = {}; W.sieges = {}; W.changed = {}; W.doom = null; W.doomHold = false; W.nuked = {};
  W.wonders = {}; // every wonder can be built again
  W.disasters = null; // no damage carries over, and nothing strikes in the first 2 minutes
  W.events = null; // asteroids, the sea creature and First Contact start their clocks again
  for (const p of Object.values(W.players)) p.tech = null; // research starts over each simulation
  W.spies = null; // and so do spy rings
  W.armies = {}; W.battles = {}; W.clashes = {}; W.guard = {};
  W.occ = {}; W.cut = {}; cutDirty = true; // nothing occupied or cut off (src/data/occupation.js)
  for (const p of Object.values(W.players)) p.occNews = [];
  W.builds = {}; W.calSecs = 0; // constructions are gone, and the calendar starts again on 1 March
  W.lines = {}; W.raids = {}; for (const p of Object.values(W.players)) { p.planRun = null; p.raidAt = 0; } // battle plans and supply lines
  W.truces = {}; W.invites = {}; // alliances themselves carry on into the next simulation
  W.trades = {}; // open trade offers don't carry over
  W.happy = {}; W.revolts = {}; W.festCool = {}; W.revoltCool = {};
  W.log = [];
  const names = best.map((r) => r.name);
  if (by && cause === "void") log(`Simulation ${String(W.sim).padStart(2, "0")} ended: a void ship took ${by.name} away, and the world was destroyed.`);
  else if (by) log(`Simulation ${String(W.sim).padStart(2, "0")} ended: ${by.name} put a flag on the moon and won.`);
  else if (cause === "contact") log(`Simulation ${String(W.sim).padStart(2, "0")} ended: the ships won and the world fell. Nobody wins this one.`);
  else log(`Simulation ${String(W.sim).padStart(2, "0")} ended in nuclear war.` +
    (!names.length ? "" : names.length === 1 ? ` ${names[0]} held the most land (${top[0].lands}).` : ` ${names.slice(0, -1).join(", ")} and ${names.at(-1)} tied with ${top[0].lands}.`));
  W.sim++;
  W.replay = newReplay(now);
  log(`Simulation ${String(W.sim).padStart(2, "0")} has begun. Every country is free.`);
}

function reach(pid, key) {
  if (!COUNTRIES[key] || W.owner[key] === pid) return null;
  for (const n of LAND[key]) if (W.owner[n] === pid) return "land";
  for (const n of LAND[key]) if (allied(pid, W.owner[n])) return "ally"; // march through an ally's land
  const charted = W.charted[pid] || [];
  for (const w of COAST[key]) {
    if (charted.includes(w) && WATERS[w].coasts.some((c) => W.owner[c] === pid && (W.fac[c] || {}).port)) return "sea";
  }
  return null;
}
const canChart = (pid, w) => WATERS[w] && !(W.charted[pid] || []).includes(w) && WATERS[w].coasts.some((c) => W.owner[c] === pid && (W.fac[c] || {}).port);

function whyNotAttackable(pid, key) {
  const def = W.owner[key];
  const p = W.players[def];
  if (!p) return null;
  if (Date.now() < (W.admin.peaceUntil || 0)) return `The host has called a peace. No attacks for ${Math.ceil((W.admin.peaceUntil - Date.now()) / 60e3)} more min.`;
  if (allied(pid, def)) return `That's your ally ${p.name}'s land.`;
  const tl = truceLeft(pid, def);
  if (tl) return `You and ${p.name} just split up. Truce for ${Math.ceil(tl / 1000)}s more.`;
  if (Date.now() < (p.shieldUntil || 0)) return `${p.name} is new here and protected for ${Math.ceil((p.shieldUntil - Date.now()) / 60e3)} more min.`;
  if (W.sieges[key]) return "That country is already under siege.";
  if (Date.now() < (W.changed[key] || 0) + R.recaptureMs) return "That country just changed hands. Give it a couple of minutes.";
  if (Object.values(W.sieges).some((s) => s.attacker === pid)) return "You already have a siege going. Wait for it to finish.";
  return null;
}

// ---------- World War (rules in src/data/war.js) ----------
// A host toggle (admin "war on|off", or --war at startup), kept in W.admin.war. While it's on, troops live in
// countries (W.garrison) and each country trains its own. To attack you send an army (W.armies) from one of your
// countries; it travels by land, sea or air, and when it lands a battle (W.battles) decides who holds the country.
// Army and battle times are in seconds (Date.now() / 1000), the clock the page's WarView draws them with.
const warOn = () => !!W.admin.war;
const nowS = () => Date.now() / 1000;
const ARMY_MAX = 12; // armies one player can have on the move at once
const VIA = { land: "by land", sea: "by sea", air: "by air" };
// a country trains troops up to this many: bigger countries and more Barracks hold more (armies can bring more)
const warCap = () => Infinity; // no ceiling: every country keeps training (Barracks train faster)
const warGrowth = (k) => damageMult(k) * occMult(k) * (cutOff(k) || partisansOn(k) ? 0 : 1) * WAR.growth(yieldOf(k).troops, lvOf(k, "barracks")) * E.incomeMult(happyOf(k)) * (W.admin.income ?? 1) * wfx(W.owner[k]).troops *
  (W.players[W.owner[k]] ? TECH.growMult(techOf(W.players[W.owner[k]]).lv) : 1); // Conscription research
const warTraining = (k) => !W.battles[k] && (W.garrison[k] || 0) < warCap(k);
const warRate = (lands) => lands.reduce((a, k) => a + (warTraining(k) ? warGrowth(k) : 0), 0);
// a player's troops: their own pool in the classic game, every garrison they hold in World War
const troopsOf = (p) => (warOn() ? landsOf(p.id).reduce((a, k) => a + Math.floor(W.garrison[k] || 0), 0) : p.troops);
const neutralOf = (k) => (warOn() ? STATS.neutralGarrison(k) : WAR.neutralGarrison(D.COUNTRY_AREA[k])); // World War: by population
const friendlyTo = (pid, k) => W.owner[k] === pid || allied(pid, W.owner[k]);
// ---- the calendar and seasons (src/data/calendar.js, src/data/seasons.js) ----
// W.calSecs counts game seconds since this simulation began; the 1 s clock below moves it, except while paused
const calSecs = () => W.calSecs || 0;
const month = () => CAL.at(calSecs()).m;
// construction speed in country k (1 = normal): half in a hard winter
const buildRate = (k) => SEASONS.buildSeason(k, month()) * damageMult(k) * occMult(k) * (cutOff(k) ? 0 : 1); // winter, disaster damage and occupation slow construction; cut-off land builds nothing
function warCtx(pid) {
  const charted = W.charted[pid] || [];
  return {
    land: (k) => LAND[k] || new Set(), coasts: (k) => COAST[k] || [], seaOpen: (w) => charted.includes(w),
    port: (k) => lvOf(k, "port"), airfield: (k) => lvOf(k, "airfield"), depot: (k) => lvOf(k, "depot"),
    own: (k) => W.owner[k] === pid, memo: {}, // armies march overland through the player's countries and up to 2 others
    ok: (k) => !W.nuked[k],
    speed: W.players[pid] ? TECH.speedMult(techOf(W.players[pid]).lv) : 1, // Logistics research
    slow: TERRAIN.slow(SEASONS.slow(month())), // hard winter and mud as it sets off, and terrain (src/data/terrain.js)
  };
}
// World War constructions, once a second: finished ones change the building; lost land loses them
function buildTick(dt) {
  for (const k of Object.keys(W.builds || {})) {
    const b = W.builds[k];
    if (W.owner[k] !== b.owner || !W.players[b.owner]) { delete W.builds[k]; continue; }
    b.left -= dt * buildRate(k);
    if (b.left > 0) continue;
    delete W.builds[k];
    W.fac[k] = { ...(W.fac[k] || {}), [b.type]: Math.max(lvOf(k, b.type), b.to) };
  }
}
// World War ends: what's being built is finished at once (Classic builds instantly)
function buildsFinish() {
  for (const [k, b] of Object.entries(W.builds || {})) if (W.owner[k] === b.owner) W.fac[k] = { ...(W.fac[k] || {}), [b.type]: Math.max(lvOf(k, b.type), b.to) };
  W.builds = {};
}
// troops coming home: to the country they left if it's still theirs, else their capital, else any land they hold
function retreat(pid, n, from) {
  n = Math.floor(n);
  const p = W.players[pid];
  if (n <= 0 || !p) return;
  const k = W.owner[from] === pid ? from : p.home && W.owner[p.home] === pid ? p.home : landsOf(pid)[0];
  if (!k) return;
  const b = W.battles[k];
  if (b && b.def === pid) { b.d += n; b.dStart += n; } else W.garrison[k] = (W.garrison[k] || 0) + n;
}
// ---- retreat (WAR.broken): an attacking army (or either side of a clash) below 30% of its most troops falls back ----
// as an army everyone can see (WAR.retreatArmy). It can't be given orders and fights no clashes on the way.
const rid = () => "r" + crypto.randomBytes(4).toString("hex");
const xyOf = (k) => (D.COUNTRY_XY || {})[k] || [0, 0];
// defenders who broke in k fall back to the nearest country d holds next door, or 2 land hops away through their own
// or allied land; nowhere to go and they surrender
function defendersBack(d, k, n) {
  const way = WAR.fallback(k, (c) => LAND[c] || [], (c) => W.owner[c] === d.id && !W.nuked[c], (c) => friendlyTo(d.id, c) && !W.nuked[c]);
  if (!way) { log(`${d.name}'s defenders broke and ${n} troops surrendered.`); return; }
  const to = way[way.length - 1], a = WAR.retreatArmy({ id: rid(), owner: d.id, n, via: "land", path: way.map(xyOf), from: k, to }, nowS());
  W.armies[a.id] = a;
  log(`${d.name}'s defenders broke; about ${WAR.rough(n)} fell back to one of their countries.`);
}
// attackers who broke go home to the country they came from (the way they came), or the nearest one they still hold
function attackersBack(p, b, n) {
  const k = b.country, lands = landsOf(p.id);
  const home = W.owner[b.from] === p.id ? b.from : lands.length ? lands.reduce((m, c) => (Math.hypot(xyOf(c)[0] - xyOf(k)[0], xyOf(c)[1] - xyOf(k)[1]) < Math.hypot(xyOf(m)[0] - xyOf(k)[0], xyOf(m)[1] - xyOf(k)[1]) ? c : m)) : null;
  if (!home) { log(`${p.name}'s army broke and ${n} troops surrendered.`); return; }
  const same = home === b.from && b.aPath && b.aPath.length > 1;
  const via = same ? b.aVia : (LAND[k] || new Set()).has(home) ? "land" : b.aVia || "land";
  const a = WAR.retreatArmy({ id: rid(), owner: p.id, n, via, path: same ? b.aPath.slice().reverse() : [xyOf(k), xyOf(home)], from: k, to: home }, nowS());
  W.armies[a.id] = a;
  log(`${p.name}'s army broke and fell back.`);
}
// the loser of a clash goes back the way it came, from where they met
function clashBack(c, side, t) {
  const army = side === "a" ? c.armyA : c.armyB, n = Math.floor(side === "a" ? c.a : c.d);
  if (n < 1 || !W.players[army.owner]) return;
  const path = WAR.backPath(army, c.start);
  path[0] = c.xy;
  const a = WAR.retreatArmy({ id: rid(), owner: army.owner, n, via: army.via, path, from: army.to, to: army.from }, t);
  W.armies[a.id] = a;
}
function noRoute(pid, from, to, via) {
  const name = COUNTRIES[from].name;
  if (via === "land") return `No way over land from ${name}: it's across the sea, or more than ${WAR.passMax} other countries away.`;
  if (via === "sea") return !(COAST[from] || []).length ? `${name} has no coast to sail from.` : "No sea touches both coasts.";
  if (via === "air") return `Too far to fly from ${name}.`;
  return `Nothing gets there from ${name}: no way over land, by sea or in the air reaches it.`;
}

function warStart() {
  W.admin.war = true;
  W.armies = {}; W.battles = {}; W.clashes = {}; W.guard = {}; W.lines = {}; W.raids = {}; // every capital guard starts full
  W.occ = {}; W.cut = {}; cutDirty = true; // occupation and encirclement (src/data/occupation.js)
  const sieges = Object.keys(W.sieges).length;
  W.sieges = {}; // called off: the defenders keep their land
  for (const p of Object.values(W.players)) {
    if (p.home && W.owner[p.home] === p.id && p.troops > 0) { W.garrison[p.home] = (W.garrison[p.home] || 0) + Math.floor(p.troops); p.troops = 0; }
  }
  log("World War has begun. Troops now live in countries. Armies travel by land, sea or air, and battles decide who holds the land.");
  return sieges;
}
function warEnd() {
  const na = Object.keys(W.armies).length, nb = Object.keys(W.battles).length;
  for (const a of Object.values(W.armies)) retreat(a.owner, a.n, a.back ? a.to : a.from);
  W.armies = {};
  for (const b of Object.values(W.battles)) battleHeld(b);
  W.battles = {};
  for (const c of Object.values(W.clashes || {})) { retreat(c.att, c.a, c.armyA.from); retreat(c.def, c.d, c.armyB.from); }
  W.clashes = {}; W.lines = {}; W.raids = {};
  for (const p of Object.values(W.players)) p.planRun = null;
  buildsFinish();
  W.occ = {}; W.cut = {}; // occupation and encirclement are World War rules
  W.admin.war = false;
  // troops pool again: each country keeps 5 (a capital also keeps its capital guard), the rest goes back to its owner
  for (const p of Object.values(W.players)) {
    let pool = p.troops || 0;
    for (const k of landsOf(p.id)) {
      const keep = 5, g = W.garrison[k] || 0; // a capital's guard stays on top of this
      if (g > keep) { pool += g - keep; W.garrison[k] = keep; } else W.garrison[k] = Math.floor(g);
    }
    p.troops = Math.min(R.troopCap, Math.floor(pool));
  }
  log("World War is over. Troops are pooled again and land is taken by naming it.");
  return [na, nb];
}

// ---- occupation and encirclement (World War; rules in src/data/occupation.js, shared with the page) ----
// W.occ: country -> { o, prev, t0, secs, pt } (times in calendar seconds, which stop while paused). W.cut: country ->
// { o, at, pt } for land cut off from its owner's capital, worked out again whenever ownership, a capital, charting or an
// alliance changes (cutDirty). Records left behind by a change of hands are stale and count for nothing.
function occRec(k) { const r = W.occ && W.occ[k]; return r && r.o === W.owner[k] ? r : null; }
function occMult(k) { return warOn() ? OCC.mult(occRec(k), calSecs()) : 1; } // 0.25-1: what newly taken land makes
function cutOff(k) { const c = W.cut && W.cut[k]; return warOn() && !!c && c.o === W.owner[k]; }
function cutMult(k) { return cutOff(k) ? OCC.cut.output : 1; } // half gold and supplies from cut-off land
function partisansOn(k) { return warOn() && OCC.active(occRec(k), W.garrison[k] || 0, occMin(k)); } // no troops train meanwhile
const occMin = (k) => OCC.minFor(D.COUNTRY_AREA[k]);
// one breadth-first search from each capital; true when anything changed
function cutUpdate() {
  cutDirty = false;
  if (!warOn()) { const had = Object.keys(W.cut).length; W.cut = {}; return had > 0; }
  const t = calSecs(), want = {};
  for (const p of Object.values(W.players)) {
    const lands = landsOf(p.id);
    if (!lands.length) continue;
    const charted = W.charted[p.id] || [];
    const g = { friendly: (k) => friendlyTo(p.id, k), land: (k) => LAND[k], seas: (k) => (COAST[k] || []).filter((w) => charted.includes(w)), coasts: (w) => (WATERS[w] || {}).coasts || [] };
    for (const k of OCC.cutOff(lands, p.home, g)) want[k] = p.id;
  }
  let changed = false;
  for (const k of Object.keys(W.cut)) if (want[k] !== W.cut[k].o) { delete W.cut[k]; changed = true; }
  for (const k in want) if (!W.cut[k]) { W.cut[k] = { o: want[k], at: t, pt: t + OCC.pulse }; changed = true; }
  return changed;
}
// once a second: occupations settle, partisans strike, cut-off garrisons wear down
function occTick() {
  const t = calSecs();
  for (const k of Object.keys(W.occ)) {
    const r = occRec(k);
    if (!r || OCC.settled(r, t)) { delete W.occ[k]; continue; }
    if (t < r.pt) continue;
    r.pt = Math.max(r.pt + OCC.pulse, t);
    if (W.battles[k]) continue; // its troops are in the fight
    const g = W.garrison[k] || 0, kill = OCC.partisans(g, occMin(k));
    if (!kill) continue;
    W.garrison[k] = g - kill;
    if (W.garrison[k] < 1) occUprising(k);
  }
  for (const k of Object.keys(W.cut)) {
    const c = W.cut[k];
    if (!cutOff(k) || t < c.pt) continue;
    c.pt = Math.max(c.pt + OCC.pulse, t);
    if (!W.battles[k]) W.garrison[k] = Math.max(0, (W.garrison[k] || 0) - OCC.cutLoss(W.garrison[k] || 0));
  }
}
// the garrison of an occupied country is gone: it rises up and goes unclaimed (the log never names it)
function occUprising(k) {
  const p = W.players[W.owner[k]], now = Date.now();
  dropOwner(k);
  for (const o of [W.garrison, W.fac, W.happy, W.revolts, W.festCool, W.sieges, W.occ, W.cut]) delete o[k];
  W.changed[k] = now;
  if (!p) return;
  bumpMorale(p, "revoltLost");
  p.occNews = [...(p.occNews || []).filter((n) => now - n.t < 60e3), { t: now, kind: "rose", k }].slice(-6);
  if (p.home === k) p.home = landsOf(p.id).sort((a, b) => (W.garrison[b] || 0) - (W.garrison[a] || 0))[0] || null;
  log(`Partisans rose up in land held by ${p.name}. It's free land now.`);
  if (!landsOf(p.id).length) { log(`${p.name}'s empire has fallen.`); p.home = null; }
}
function occPublic() {
  const t = calSecs(), out = {};
  for (const k in W.occ) { const r = occRec(k); if (r && !OCC.settled(r, t)) out[k] = { o: r.o, m: Math.round(OCC.mult(r, t) * 100) / 100, left: Math.ceil(OCC.left(r, t)), min: occMin(k) }; }
  return out;
}

// an army reaches its target: true when it's done (joined a garrison or a battle, or turned back),
// false when it has to wait at the border for someone else's battle there to end
function arrive(a, t) {
  const k = a.to, o = W.owner[k], b = W.battles[k];
  const sailor = a.via === "sea" && a.water && WATERS[a.water] && !a.back && !a.retreat && W.players[a.owner];
  if (sailor && !(sailor.crossed = sailor.crossed || {})[a.water]) { sailor.crossed[a.water] = true; scene("crossing", { to: sailor.id, water: a.water, n: Math.round(a.n) }); } // their first army over this water
  if (a.back && o !== a.owner && !allied(a.owner, o) && !(b && b.def === a.owner)) { retreat(a.owner, a.n, a.to); return true; } // home was lost while they were away
  if (b) {
    if (a.owner === b.att) { b.a += a.n; b.aStart += a.n; return true; }
    if (b.def && (a.owner === b.def || allied(a.owner, b.def))) { b.d += a.n; b.dStart += a.n; return true; }
    return false;
  }
  if (o === a.owner || allied(a.owner, o)) { W.garrison[k] = (W.garrison[k] || 0) + a.n; return true; }
  if (a.back) { retreat(a.owner, a.n, a.to); return true; } // home was lost while they were away
  const d = W.players[o], att = W.players[a.owner];
  // a peace, a truce or a new player's protection that started on the way: the army turns round
  if (d && (Date.now() < (W.admin.peaceUntil || 0) || truceLeft(a.owner, o) || Date.now() < (d.shieldUntil || 0))) {
    const id = crypto.randomBytes(4).toString("hex");
    W.armies[id] = { ...a, id, path: a.path.slice().reverse(), from: a.to, to: a.from, dep: t, arr: t + (a.arr - a.dep), back: true };
    return true;
  }
  const g = d && d.home === k ? guardOf(d) : 0; // a capital's guard fights too (b.g: its share of b.d)
  W.battles[k] = WAR.newBattle({
    country: k, att: a.owner, def: d ? o : null, a: a.n, d: d ? Math.floor(W.garrison[k] || 0) + g : Math.floor(W.garrison[k] ?? neutralOf(k)), g, // unclaimed land an air strike hit is weaker
    start: t, fort: lvOf(k, "fort"), aMorale: att.morale, dMorale: d ? d.morale : E.moraleRest, from: a.from, aVia: a.via, aPath: a.path, aTries: 0, dTries: 0, // aVia, aPath: the way back if they break
    aBoost: TECH.attackMult(techOf(att).lv) * spyBoost(att.id, d ? o : null) * SEASONS.attackMult(k, month()), dBoost: d ? TECH.defendMult(techOf(d).lv) : 1, // Drill, Entrenchment; 75% in a hard winter
    winter: SEASONS.hard(k, month()),
    ...TERRAIN.battleFields(a.via, TERRAIN.beachhead(LAND[k], (n) => W.owner[n] === a.owner), t), // a hard landing from the sea or air
  });
  W.battles[k].dBoost *= TERRAIN.defendMult(k); // mountains, jungle, forest and plains (src/data/terrain.js)
  TERRAIN.landApply(W.battles[k], t);
  if (d) log(`${att.name} attacked land held by ${d.name}.`);
  return true;
}
// the battle ends with the defenders still holding: they keep whoever is left, the attackers' survivors go home
function battleHeld(b) {
  delete W.battles[b.country];
  if (b.def && W.owner[b.country] === b.def) {
    if (b.g) { W.garrison[b.country] = Math.max(0, Math.round(b.d - b.g)); W.guard[b.def] = b.g; } // a capital: the guard goes back to guarding
    else W.garrison[b.country] = Math.max(1, Math.round(b.d));
  }
  retreat(b.att, b.a, b.from);
}
// a battle's defenders lost some troops: the capital guard in it (b.g) loses its share; before: b.d before the loss
function battleGuard(b, before) {
  if (!b.g) return;
  b.g = before > 0 ? Math.min(b.d, b.g * (b.d / before)) : 0;
  if (b.def) W.guard[b.def] = b.g;
}
// the attackers won: the same bookkeeping as a siege that worked (or a claim, for free land)
function battleWon(b, now) {
  const k = b.country, a = W.players[b.att], d = W.players[W.owner[k]];
  delete W.battles[k];
  if (!a) return;
  const was = occRec(k); // taken back by the previous owner while occupied: liberated, not occupied
  const left = b.broke === "d" ? Math.floor(b.d) : 0; // defenders who broke and live: they fall back (unclaimed land's scatter)
  setOwner(k, a.id);
  if (OCC.liberates(was, a.id)) delete W.occ[k]; else W.occ[k] = OCC.occupy(a.id, d ? d.id : null, calSecs()); // src/data/occupation.js
  W.garrison[k] = Math.max(1, Math.round(b.a));
  W.happy[k] = d ? E.happyConquered : E.happyStart;
  delete W.revolts[k]; delete W.sieges[k];
  W.changed[k] = now;
  if (!a.home) a.home = k;
  if (!d) { a.stats.claimed++; bumpMorale(a, "right"); return; }
  bumpMorale(a, "siegeWon"); bumpMorale(d, "lost");
  if (W.fac[k]) delete W.fac[k].fort; // the walls don't change sides
  a.stats.taken++;
  if (d.home !== k && b.broke !== "d" && (b.dStart || 0) >= 30) scene("lastStand", { to: d.id, held: false, left: 0, start: Math.round(b.dStart) }); // fought to the last man
  if (d.home === k) capitalFell(d, k, now, a);
  log(`${a.name} won a battle and took a country from ${d.name}.`);
  if (left > 0) defendersBack(d, k, left);
  if (!landsOf(d.id).length) { log(`${d.name}'s empire has fallen.`); d.home = null; }
}
function battleLost(b) {
  const a = W.players[b.att], d = W.players[b.def], left = b.broke === "a" ? Math.floor(b.a) : 0;
  if (left > 0) b.a = 0; // they march home as an army instead (attackersBack)
  battleHeld(b);
  bumpMorale(a, "lost");
  if (d) {
    bumpMorale(d, "defended");
    d.stats.defended++;
    if ((b.dStart || 0) >= 20 && b.d <= Math.max(3, b.dStart * 0.1)) scene("lastStand", { to: d.id, held: true, left: Math.max(1, Math.round(b.d)), start: Math.round(b.dStart) }); // held by a handful
    if (a) log(`${d.name} held off an attack by ${a.name}.`);
  }
  if (left > 0 && a) attackersBack(a, b, left);
}
// whether two players' armies fight when they meet: not allies, no truce or peace, and nobody still protected
function clashFoes(x, y) {
  const a = W.players[x], b = W.players[y], now = Date.now();
  return !!a && !!b && !allied(x, y) && !truceLeft(x, y) && now >= (W.admin.peaceUntil || 0) && now >= (a.shieldUntil || 0) && now >= (b.shieldUntil || 0);
}
function PLACES_OK(c) { return !!(c && c.armyA && c.armyB && COUNTRIES[c.armyA.to] && COUNTRIES[c.armyB.to] && (COUNTRIES[c.place] || WATERS[c.place])); }
// arrivals and battles, four times a second; the 1 s clock below sends the numbers out
let lastWar = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(2, (now - lastWar) / 1000);
  lastWar = now;
  if (!warOn() || W.admin.paused) return;
  const t = now / 1000;
  let changed = false;
  if (cutDirty && cutUpdate()) changed = true; // encirclement (src/data/occupation.js)
  const m = month(); // armies in a hard winter lose troops on the way
  for (const a of Object.values(W.armies)) { const k = SEASONS.armyIn(a, t); if (k && SEASONS.hard(k, m)) a.n = SEASONS.attrit(a.n, dt); }
  TERRAIN.desertTick(Object.values(W.armies), t, m, dt); // and land armies in a desert summer
  for (const a of Object.values(W.armies).sort((x, y) => x.arr - y.arr)) {
    if (t < a.arr) continue;
    if (!W.players[a.owner]) { delete W.armies[a.id]; continue; }
    const had = !!W.battles[a.to] && W.battles[a.to].att === a.owner;
    if (arrive(a, t)) { if (a.plan) PLANS.arrived(W.battles[a.to], a, had, t); delete W.armies[a.id]; changed = true; }
  }
  // enemy armies that meet on the way stop and fight it out
  for (const [A, B, xy] of WAR.meetings(Object.values(W.armies), t, clashFoes)) {
    delete W.armies[A.id]; delete W.armies[B.id];
    const id = "c" + crypto.randomBytes(4).toString("hex");
    W.clashes[id] = WAR.newClash(id, A, B, xy, t, W.players[A.owner].morale, W.players[B.owner].morale);
    log(`${W.players[A.owner].name}'s and ${W.players[B.owner].name}'s armies met on the way and are fighting.`);
    changed = true;
  }
  for (const c of Object.values(W.clashes)) {
    const pa = W.players[c.att], pd = W.players[c.def];
    if (!pa || !pd) { // someone left the game: the other army goes on
      delete W.clashes[c.id];
      if (pa || pd) { const w = WAR.resume(c, pa ? "a" : "d", t); W.armies[w.id] = w; }
      changed = true; continue;
    }
    const r = WAR.step(c, dt);
    if (!r) continue;
    delete W.clashes[c.id];
    const w = WAR.resume(c, r === "att" ? "a" : "d", t);
    W.armies[w.id] = w;
    const win = r === "att" ? pa : pd, lose = r === "att" ? pd : pa;
    bumpMorale(win, "defended"); bumpMorale(lose, "lost");
    log(`${win.name}'s army beat ${lose.name}'s on the way.`);
    if (c.broke) clashBack(c, c.broke, t); // the loser broke: what's left of it goes back the way it came
    changed = true;
  }
  if (planTick(dt, now)) changed = true; // supply lines, raids and plan bonuses (src/data/plans.js)
  for (const b of Object.values(W.battles)) {
    const o = W.owner[b.country];
    if (b.def !== (o || null)) { // the land changed hands some other way (a revolt, the host)
      if (o && (o === b.att || allied(o, b.att))) { delete W.battles[b.country]; retreat(b.att, b.a, b.country); changed = true; continue; }
      b.def = o || null;
      if (b.g) { b.d = Math.max(0, b.d - b.g); b.g = 0; } // the old owner's capital guard isn't theirs
    }
    if (!W.players[b.att]) { delete W.battles[b.country]; changed = true; continue; }
    if (b.g) { const c = guardCap(W.players[b.def]); if (b.g > c) { b.d = Math.max(0, b.d - (b.g - c)); b.g = c; } } // land lost meanwhile
    TERRAIN.landApply(b, t); // a hard landing wears off after its first seconds
    const before = b.d, r = WAR.step(b, dt);
    battleGuard(b, before);
    if (b.def) W.garrison[b.country] = b.d - (b.g || 0);
    if (r === "att") { battleWon(b, now); changed = true; }
    else if (r === "def") { battleLost(b); changed = true; }
  }
  if (techTick()) changed = true;
  if (changed) { broadcastSoon(); save(); }
}, 250);

// ---------- research in the capital (rules in src/data/tech.js) ----------
// Research times (busy.until) are calendar seconds (calSecs(), which stop while the host has paused the world); the
// reload timers (strikeAt, nukeAt) are Date.now() milliseconds. Research needs World War, the player's capital, and troops in it.
const NUKED_MSG = "That country was nuked. Nobody can live there now.";
const techOf = (p) => p.tech || (p.tech = { lv: {}, busy: null, strikeAt: 0, nukeAt: 0, run: null });
const techView = (p) => { const t = techOf(p); return { lv: t.lv, busy: t.busy, strikeAt: t.strikeAt, nukeAt: t.nukeAt, run: t.run }; };
const levelName = (key, l) => `${TECH.get(key).name}${TECH.get(key).max > 1 ? ` level ${l}` : ""}`;
// the secrets this player has open: void (every country gold in their Atlas, which only the page can check) and
// moon (every country of one continent held; a nuked country counts as held)
const secretsOf = (p, allGold) => ({ void: !!allGold, moon: !!TECH.continentHeld(Object.keys(COUNTRIES), (k) => COUNTRIES[k].region, (k) => W.owner[k] === p.id || !!W.nuked[k]) });
function startResearch(p, key, allGold) {
  if (!warOn()) return { ok: false, msg: "Research only happens in World War." };
  const T = techOf(p), t = TECH.get(key);
  if (!t) return { ok: false, msg: "Unknown research." };
  const home = p.home;
  if (!home || W.owner[home] !== p.id) return { ok: false, msg: "You need to hold your capital." };
  if (T.busy) return { ok: false, msg: `Already researching ${TECH.get(T.busy.key).name}.` };
  const why = TECH.blocked(T.lv, key, secretsOf(p, allGold)); // allGold: every country gold in the player's Atlas (the page checks it)
  if (why) return { ok: false, msg: why };
  if (W.battles[home]) return { ok: false, msg: "Not while your capital is fighting." };
  const l = T.lv[key] || 0, c = TECH.costOf(key, l);
  if ((W.garrison[home] || 0) < c.troops + 1) return { ok: false, msg: `Needs ${c.troops} troops in your capital (it has ${Math.floor(W.garrison[home] || 0)}).` };
  if (p.gold < c.gold) return { ok: false, msg: `Needs ${c.gold} gold.` };
  if (p.supplies < c.supplies) return { ok: false, msg: `Needs ${c.supplies} supplies.` };
  W.garrison[home] -= c.troops; p.gold -= c.gold; p.supplies -= c.supplies;
  const secs = TECH.timeOf(key, l, WONDERS.researchSecs, wondersOf(p.id)); // faster with the Great Library (not the secret one)
  T.busy = { key, until: calSecs() + secs, secs };
  return { ok: true, msg: `Researching ${levelName(key, l + 1)}. Done in ${CAL.span(secs)} (${CAL.at(calSecs() + secs).label}).` };
}
function techTick() {
  let changed = false;
  const now = Date.now();
  for (const p of Object.values(W.players)) {
    const T = p.tech;
    if (!T) continue;
    // saves from before research ran on the calendar kept Date.now() milliseconds: carry the time that was left over
    if (T.busy && T.busy.until > 1e11) T.busy.until = calSecs() + Math.max(0, (T.busy.until - now) / 1000);
    if (T.busy && calSecs() >= T.busy.until) {
      const key = T.busy.key, l = (T.lv[key] || 0) + 1;
      T.lv[key] = l; T.busy = null; changed = true;
      if (key === "nuke") log(`${p.name} has built a nuclear bomb.`);
      if (key === "void") { endSimulation(now, { cause: "void", by: p }); return true; } // the void ship: the world ends
      if (key === "moon") { endSimulation(now, { cause: "moon", by: p }); return true; } // a flag on the moon: they win
    }
    if (T.run && now > T.run.until) { T.run = null; changed = true; }
  }
  // unclaimed land that was bombed slowly refills (0.1 troops a second, this runs 4 times a second)
  for (const k in W.garrison) {
    if (W.owner[k] || W.battles[k]) continue;
    const base = neutralOf(k);
    if (W.nuked[k] || W.garrison[k] >= base) { delete W.garrison[k]; continue; }
    W.garrison[k] += 0.025;
  }
  return changed;
}
// in range of the attacker's capital or one of their Airfields
function inStrikeRange(p, k) {
  const XY = D.COUNTRY_XY || {}, b = XY[k];
  if (!b) return false;
  return landsOf(p.id).filter((c) => c === p.home || lvOf(c, "airfield")).some((c) => XY[c] && Math.hypot(XY[c][0] - b[0], XY[c][1] - b[1]) <= TECH.strike.range);
}
// the things every attack checks: a peace, an ally, a truce, a new player's protection
function weaponTarget(p, k) {
  if (!warOn()) return "Only in World War.";
  if (!COUNTRIES[k]) return "Pick a country.";
  if (W.nuked[k]) return NUKED_MSG;
  if (friendlyTo(p.id, k)) return "That's your own side's land.";
  if (W.owner[k]) { const why = whyNotAttackable(p.id, k); if (why) return why; }
  return null;
}
function airStrike(p, k, answer) {
  const T = techOf(p), S2 = TECH.strike;
  if (!T.lv.airstrike) return { ok: false, msg: "Research Air Strikes first." };
  const why = weaponTarget(p, k);
  if (why) return { ok: false, msg: why };
  if (!inStrikeRange(p, k)) return { ok: false, msg: "Out of range. It needs to be near your capital or one of your Airfields." };
  if (T.strikeAt > Date.now()) return { ok: false, msg: `The bombers are reloading. ${Math.ceil((T.strikeAt - Date.now()) / 1000)} s.` };
  if (p.gold < S2.gold || p.supplies < S2.supplies) return { ok: false, msg: `An air strike needs ${S2.gold} gold and ${S2.supplies} supplies.` };
  p.supplies -= S2.supplies; // the fuel is spent either way
  const res = Answer.check(INDEX, answer, k);
  if (!res.ok) { bumpMorale(p, "wrong"); return miss(p, k, res, "Wrong target: the bombers turned back."); }
  p.gold -= S2.gold;
  T.strikeAt = Date.now() + TECH.strikeCooldown(T.lv) * 1000;
  const kill = TECH.strikeKill(T.lv), b = W.battles[k];
  let killed;
  if (b) {
    const side = b.att === p.id || allied(p.id, b.att) ? "d" : "a", before = b[side];
    killed = Math.max(S2.minKill, Math.round(b[side] * kill)); b[side] = Math.max(0.5, b[side] - killed);
    if (side === "d") { battleGuard(b, before); if (b.def) W.garrison[k] = b.d - (b.g || 0); }
  } else {
    const g = W.owner[k] ? W.garrison[k] || 0 : W.garrison[k] ?? neutralOf(k), cp = capitalOf(k), gd = guardOf(cp), all = g + gd; // a capital's guard is hit in proportion
    killed = Math.min(Math.floor(all), Math.max(S2.minKill, Math.round(all * kill)));
    W.garrison[k] = g - (all ? killed * g / all : 0);
    if (gd) W.guard[cp.id] = gd - killed * gd / all;
  }
  const o = W.players[W.owner[k]];
  log(`${p.name} bombed ${o ? `land held by ${o.name}` : "unclaimed land"}.`);
  broadcastSoon(); save();
  return { ok: true, msg: `Air strike on ${COUNTRIES[k].name}: about ${killed} of its troops are gone. Attack while they're weak.${res.typo ? ` (Spelled ${COUNTRIES[k].name}.)` : ""}`, grade: graded(k, res), strike: k };
}
function nukeStart(p, k, silver) {
  const T = techOf(p), N = TECH.nuke;
  if (!T.lv.nuke) return { ok: false, msg: "Research the Nuclear Program first." };
  const why = weaponTarget(p, k);
  if (why) return { ok: false, msg: why };
  if (Object.values(W.players).some((q) => q.home === k && W.owner[k] === q.id)) return { ok: false, msg: "Capitals can't be nuked." };
  // the Atlas lives in each player's browser, so the page checks silver and says so
  if (!silver) return { ok: false, msg: "You have to know this country to silver in the Atlas first." };
  if (T.nukeAt > Date.now()) return { ok: false, msg: `The next warhead is still being built. ${Math.ceil((T.nukeAt - Date.now()) / 1000)} s.` };
  if (p.gold < N.gold || p.supplies < N.supplies) return { ok: false, msg: `The warhead needs ${N.gold} gold and ${N.supplies} supplies.` };
  T.run = { k, n: 0, until: Date.now() + N.window * 1000 };
  return { ok: true, msg: `Launch codes: type this country's name ${N.names} times in ${N.window} seconds.` };
}
function nukeName(p, answer) {
  const T = techOf(p), run = T.run, N = TECH.nuke;
  if (!run) return { ok: false, msg: "No launch under way." };
  if (Date.now() > run.until) { T.run = null; return { ok: false, msg: "Out of time. The launch was called off." }; }
  const why = weaponTarget(p, run.k);
  if (why) { T.run = null; return { ok: false, msg: why }; }
  const res = Answer.check(INDEX, answer, run.k);
  if (!res.ok) return { ok: false, msg: `Not that one. ${run.n} of ${N.names}.`, count: run.n };
  run.n++;
  if (run.n < N.names) return { ok: true, msg: `${run.n} of ${N.names}.`, count: run.n };
  T.run = null;
  if (p.gold < N.gold || p.supplies < N.supplies) return { ok: false, msg: `The warhead needs ${N.gold} gold and ${N.supplies} supplies.` };
  p.gold -= N.gold; p.supplies -= N.supplies;
  T.nukeAt = Date.now() + N.cooldown * 1000;
  const k = run.k, o = W.players[W.owner[k]];
  detonate(k);
  log(`${p.name} nuked ${COUNTRIES[k].name}${o ? `, which ${o.name} held` : ""}. It's wasteland now.`);
  broadcastSoon(); save();
  return { ok: true, msg: `${COUNTRIES[k].name} is gone. Nobody can live there now.`, grade: graded(k, res), nuked: k };
}
function detonate(k) {
  W.nuked[k] = true;
  wonderNuked(k);
  dropOwner(k);
  for (const o of [W.garrison, W.fac, W.happy, W.revolts, W.festCool, W.revoltCool, W.sieges]) delete o[k];
  delete W.battles[k];
  for (const a of Object.values(W.armies)) if (a.to === k) delete W.armies[a.id]; // armies on their way there go with it
  W.changed[k] = Date.now();
}

// ---------- regional wonders (rules in src/data/wonders.js, shared with the page) ----------
// W.wonders: key -> { at, by, holder, built } once built. It belongs to the country `at`, so whoever holds that
// country gets its bonus (captured, rebellion, handed over). { gone: true, at } once nuked. Reset each simulation.
// A challenge under way is p.wonderRun { key, at, order, i, last }: the server owns the order and checks each name,
// like the nuke's launch codes. One run per wonder at a time; p.wonderCd: key -> ms when it can be tried again.
let studySet = null;
const onStudy = (k) => (studySet || (studySet = new Set(D.STUDY_DATA.COUNTRY_ROWS.map((r) => r[0])))).has(k);
const regionName = (r) => (D.REGIONS.find((x) => x.key === r) || {}).name || r;
const wonderSites = (key) => WONDERS.sites(key, Object.keys(COUNTRIES), (k) => COUNTRIES[k].region, onStudy);
const wonderAt = (key) => { const w = W.wonders && W.wonders[key]; return w && !w.gone && COUNTRIES[w.at] ? w.at : null; };
const wondersOf = (pid) => (pid ? WONDERS.list.filter((w) => { const at = wonderAt(w.key); return at && W.owner[at] === pid; }).map((w) => w.key) : []);
const wfx = (pid) => WONDERS.effects(wondersOf(pid)); // the shared world has hint tokens, so the Great Library makes them
const wonderBusy = (key) => Object.values(W.players).find((q) => q.wonderRun && q.wonderRun.key === key) || null;
function wonderWhyNot(p, key, k) {
  const w = WONDERS.get(key), C = WONDERS.cost;
  if (!w) return "Unknown wonder.";
  const sites = wonderSites(key);
  if (!sites.length) return "There's no wonder to build on this map.";
  const s = W.wonders[key];
  if (s) return s.gone ? `The ${w.name} was destroyed this simulation.` : `The ${w.name} is already built.`;
  if (p.wonderRun) return `Finish the ${WONDERS.get(p.wonderRun.key).name} first.`;
  const other = wonderBusy(key);
  if (other) return `${other.name} is building the ${w.name} right now.`;
  const list = MAP === "full" ? " on the study list" : "";
  if (W.owner[k] !== p.id || !sites.includes(k)) return `Build it in one of your countries in ${regionName(w.region)}${list}.`;
  const held = sites.filter((c) => W.owner[c] === p.id).length;
  if (held < w.need) return `Hold ${w.need} countries in ${regionName(w.region)}${list} first. You hold ${held}.`;
  const cd = ((p.wonderCd || {})[key] || 0) - Date.now();
  if (cd > 0) return `The builders are regrouping. Try again in ${Math.ceil(cd / 1000)} s.`;
  if (p.gold < C.gold) return `Needs ${C.gold} gold.`;
  if (p.supplies < C.supplies) return `Needs ${C.supplies} supplies.`;
  return null;
}
function wonderStart(p, key, k) {
  if (spies().runs[p.id]) return { ok: false, msg: "Your spy is still at work. Finish that first." };
  const why = wonderWhyNot(p, key, k);
  if (why) return { ok: false, msg: why };
  const w = WONDERS.get(key), C = WONDERS.cost, order = wonderSites(key);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  p.gold -= C.gold; p.supplies -= C.supplies;
  p.wonderRun = { key, at: k, order, i: 0, started: Date.now(), last: Date.now() };
  return { ok: true, msg: `Building the ${w.name}: name each highlighted country. One wrong name ends it.`, wonder: key };
}
// a wrong name or giving up: half the cost back, and a minute before the next try
function wonderFailed(p, prefix) {
  const run = p.wonderRun, w = WONDERS.get(run.key), C = WONDERS.cost;
  const back = { gold: Math.floor(C.gold * WONDERS.keep), supplies: Math.floor(C.supplies * WONDERS.keep) };
  p.wonderRun = null;
  p.gold += back.gold; p.supplies += back.supplies;
  (p.wonderCd = p.wonderCd || {})[run.key] = Date.now() + WONDERS.retry * 1000;
  return { ok: false, msg: `${prefix}The ${w.name} wasn't built. ${back.gold} gold and ${back.supplies} supplies came back. Try again in ${WONDERS.retry} s.`, wonderEnd: true };
}
// the country it was going up in was lost: the work stops and the whole cost comes back
function wonderLost(p) {
  const run = p.wonderRun, w = WONDERS.get(run.key);
  p.wonderRun = null;
  p.gold += WONDERS.cost.gold; p.supplies += WONDERS.cost.supplies;
  return { ok: false, msg: `You lost the country the ${w.name} was going up in. The work stopped and the cost came back.`, wonderEnd: true };
}
function wonderName(p, answer) {
  const run = p.wonderRun;
  if (!run) return { ok: false, msg: "No wonder is under way." };
  if (W.owner[run.at] !== p.id) return wonderLost(p);
  const w = WONDERS.get(run.key), k = run.order[run.i];
  const res = Answer.check(INDEX, answer, k);
  run.last = Date.now();
  if (!res.ok) {
    bumpMorale(p, "wrong");
    return { ...wonderFailed(p, `It was ${COUNTRIES[k].name}. `), grade: graded(k, res), reveal: COUNTRIES[k].name, revealKey: k };
  }
  run.i++;
  if (run.i < run.order.length) return { ok: true, msg: `${COUNTRIES[k].name}. ${run.i} of ${run.order.length}.`, grade: graded(k, res), count: run.i, next: run.order[run.i] };
  p.wonderRun = null;
  W.wonders[run.key] = { at: run.at, by: p.id, holder: p.id, built: Date.now() };
  bumpMorale(p, "right");
  log(`${p.name} built the ${w.name}.`);
  broadcastSoon(); save();
  return { ok: true, msg: `The ${w.name} is built. ${WONDERS.effectText(run.key, { war: warOn() })}.`, grade: graded(k, res), built: run.key };
}
// once a second: runs whose country was lost end, a run left by someone who went offline ends after 2 minutes,
// and a wonder that changed hands with its country is announced
function wonderTick(now) {
  for (const p of Object.values(W.players)) {
    const run = p.wonderRun;
    if (!run) continue;
    if (W.owner[run.at] !== p.id || !COUNTRIES[run.at]) wonderLost(p);
    else if (!online(p.id) && now - (run.last || 0) > 120e3) wonderFailed(p, "");
  }
  for (const w of WONDERS.list) {
    const s = W.wonders[w.key];
    if (!s || s.gone) continue;
    const o = W.owner[s.at] || null;
    if (o === (s.holder || null)) continue;
    s.holder = o;
    log(o && W.players[o] ? `${W.players[o].name} holds the ${w.name} now.` : `The ${w.name} stands in unclaimed land now.`);
  }
}
function wonderNuked(k) {
  for (const w of WONDERS.list) {
    if (wonderAt(w.key) !== k) continue;
    W.wonders[w.key] = { gone: true, at: k };
    log(`The ${w.name} was destroyed.`);
  }
}

// rally your side of a clash by naming the place it's fought over (the sea, or the nearest country)
function rallyClash(p, c, answer) {
  if (!c) return { ok: false, msg: "That clash is over." };
  const side = p.id === c.att ? "a" : p.id === c.def ? "d" : null;
  if (!side) return { ok: false, msg: "You're not in that clash." };
  if (c[side + "Rally"]) return { ok: false, msg: "Your side has already rallied in this clash." };
  if ((c[side + "Tries"] || 0) >= 2) return { ok: false, msg: "Out of chances to rally in this clash." };
  const res = Answer.check(INDEX, answer, c.place);
  if (!res.ok) {
    c[side + "Tries"] = (c[side + "Tries"] || 0) + 1;
    bumpMorale(p, "wrong");
    return { ok: false, msg: c[side + "Tries"] >= 2 ? "Wrong again. No rally in this clash." : "Wrong. One more try.", grade: graded(c.place, res) };
  }
  c[side + "Rally"] = true;
  bumpMorale(p, "right");
  return { ok: true, msg: `Rallied at ${PLACES[c.place].name}. Your troops fight ${WAR.rally} times as hard until the clash ends.`, grade: graded(c.place, res) };
}

// one leg of an order: an army from `from` to `to`. Returns { from, want, r, sup } or { err }
// stops: a planned route, the player's own countries to pass through on the way (main army only)
function warLeg(p, from, to, n, via, stops, free) { // free: no airlift limit (a combined assault)
  if (!COUNTRIES[from] || W.owner[from] !== p.id) return { err: "Send troops from one of your own countries." };
  if (W.battles[from]) return { err: `${COUNTRIES[from].name} is fighting a battle. Its troops can't leave.` };
  const have = Math.floor(W.garrison[from] || 0), want = Math.floor(Number(n) || 0);
  if (want < WAR.minSend) return { err: "Send at least 1 troop." };
  if (want > have - 1) return { err: `${COUNTRIES[from].name} has ${have} ${have === 1 ? "troop" : "troops"}, and 1 must stay behind.` };
  let r;
  if (Array.isArray(stops) && stops.length) {
    if (stops.length > WAR.maxStops) return { err: `${WAR.maxStops} stops at most on a route.` };
    if (stops.some((s) => !COUNTRIES[s] || W.owner[s] !== p.id || s === from || s === to)) return { err: "Route stops have to be your own countries." };
    r = WAR.chain([from, ...stops, to], warCtx(p.id));
    if (!r) return { err: "Your planned route can't get there. Each stop has to be reachable from the one before." };
  } else {
    const routes = WAR.routes(from, to, warCtx(p.id));
    r = via ? routes.find((x) => x.via === via) : routes[0];
    if (!r) return { err: noRoute(p.id, from, to, via) };
  }
  if (r.via === "air" && want > r.cap && !free) return { err: `One airlift carries ${r.cap} troops at most.` };
  return { from, have, want, r, sup: WAR.sendSupplies(want, r.via) };
}
// send an army, or several at once (`also`: more { from, n, via } from other countries of yours, shift-clicked on
// the page). A group times its departures so every army arrives together.
function warSend(p, { from, to, n, via, answer, also, stops }) {
  if (!warOn()) return { ok: false, msg: "World War is off. Armies only march while it's on." };
  if (!COUNTRIES[to] || to === from) return { ok: false, msg: "Pick where to send them." };
  if (W.nuked[to]) return { ok: false, msg: NUKED_MSG };
  const asked = [{ from, n, via, stops }, ...(Array.isArray(also) ? also.slice(0, 5).map((x) => ({ ...x, stops: null })) : [])];
  const legs = [];
  for (const x of asked) {
    if (!x || x.from === to || legs.some((l) => l.from === x.from)) continue;
    const l = warLeg(p, x.from, to, x.n, x.via, x.stops);
    if (l.err) return { ok: false, msg: l.err };
    legs.push(l);
  }
  if (!legs.length) return { ok: false, msg: "Pick where the troops come from." };
  if (Object.values(W.armies).filter((a) => a.owner === p.id && !a.retreat).length + legs.length > ARMY_MAX) return { ok: false, msg: `You can have ${ARMY_MAX} armies on the move. Wait for some to arrive, or send from fewer countries.` };
  const lineSup = friendlyTo(p.id, to) ? 0 : PLANS.lineCost(legs.reduce((t, l) => t + l.want, 0), (lineFor(p.id, to) || { dist: 0 }).dist); // src/data/plans.js
  const sup = legs.reduce((t, l) => t + l.sup, 0) + lineSup;
  if (p.supplies < sup) return { ok: false, msg: `Not enough supplies. ${legs.length > 1 ? "These armies need" : "This army needs"} ${sup}. Factories make more.` };
  const friendly = friendlyTo(p.id, to);
  let res = null;
  if (!friendly) { // an attack: name the country, as with a claim
    if (W.owner[to]) { const why = whyNotAttackable(p.id, to); if (why) return { ok: false, msg: why }; }
    if (cooling(p, to)) return { ok: false, msg: `Scouts regrouping. ${Math.ceil(cooling(p, to) / 1000)}s.` };
    res = Answer.check(INDEX, answer, to);
    if (!res.ok) { // the first army pays for the wrong name
      const l = legs[0], lost = Math.min(l.have - 1, Math.max(1, Math.ceil(Math.min(l.want, 40) * R.missPenalty)));
      W.garrison[l.from] -= lost;
      bumpMorale(p, "wrong");
      return miss(p, to, res, `Wrong name. ${lost} ${lost === 1 ? "troop" : "troops"} deserted from ${COUNTRIES[l.from].name}.`);
    }
    if (!misses[`${p.id}:${to}`]) bumpMorale(p, "right"); // first try
    delete misses[`${p.id}:${to}`];
  }
  const t = nowS(), arr = t + Math.max(...legs.map((l) => l.r.secs));
  let first = null, total = 0;
  for (const l of legs) {
    const id = crypto.randomBytes(4).toString("hex");
    W.armies[id] = { id, owner: p.id, n: l.want, via: l.r.via, path: l.r.path.map(([x, y]) => [x, y]), dep: arr - l.r.secs, arr, from: l.from, to, water: l.r.water || null,
      ...(l.r.stops ? { stops: l.r.stops.slice() } : {}) }; // a planned route's countries, for winter losses on the way
    W.garrison[l.from] -= l.want;
    total += l.want;
    first = first || id;
  }
  p.supplies -= sup;
  const d = W.players[W.owner[to]];
  if (!friendly && d) log(`${p.name} sent ${legs.length > 1 ? `${legs.length} armies` : "an army"} toward land held by ${d.name}.`);
  const many = legs.length > 1;
  return {
    ok: true, army: first, ...(res ? { grade: graded(to, res) } : {}),
    msg: `${total} ${total === 1 ? "troop" : "troops"} set off${many ? ` from ${legs.length} countries` : legs[0].r.stops ? " along your route" : ` ${VIA[legs[0].r.via]}`}${friendly ? ` to ${COUNTRIES[to].name}` : ""}. ${many ? "They all arrive together" : "They arrive"} in ${Math.round(arr - t)} s.`,
  };
}
const WAR_CLAIM = "World War is on: to take a country, send an army. Select it, pick which of your countries the troops come from, then type its name.";
const WAR_DEFEND = "World War is on: there are no sieges. When an enemy army reaches your land, name the country to rally your defenders.";

// ---------- battle plans and supply lines (rules in src/data/plans.js, shared with the page) ----------
// A plan is ordered one typed name per group, like the launch codes: the first name comes with the "send" move
// (plan: { kind: "waves", waves } or { kind: "combined", arms: [{ from, via, n }] }), then "planNext" for each group
// after it. p.planRun = { id, to, kind, groups: [[{ from, n, r }]], i (next group), arr (first landing, s), dist, until (ms) }.
// W.lines: "owner>target" -> { owner, to, base, path, dist, cut, out, clock }, worked out on the 250 ms clock.
// W.raids: country -> [{ by, until (ms) }]. A raid cuts the lines through that country of every player who is the
// raider's foe (no alliance, truce, peace or new player's protection between them).
const lineMap = () => W.lines || (W.lines = {});
const raidMap = () => W.raids || (W.raids = {});
const foeLand = (o) => (k) => { const h = W.owner[k]; return !!h && h !== o && !allied(o, h); };
const raidedFor = (o, now) => (k) => (raidMap()[k] || []).some((r) => r.until > now && r.by !== o && clashFoes(o, r.by));
function lineGraph(o) {
  const charted = W.charted[o] || [];
  return {
    owns: (k) => W.owner[k] === o, lands: () => landsOf(o),
    next: (k) => {
      const out = [...(LAND[k] || [])];
      for (const w of COAST[k] || []) if (charted.includes(w) && WATERS[w]) for (const c of WATERS[w].coasts) if (c !== k && COUNTRIES[c]) out.push(c);
      return out;
    },
    ok: (k) => !!COUNTRIES[k] && !W.nuked[k], hostile: foeLand(o), depot: (k) => lvOf(k, "depot"),
  };
}
const lineFor = (o, to) => PLANS.supplyLine(to, lineGraph(o));
const planSup = (g, dist) => g.reduce((t, x) => t + WAR.sendSupplies(x.n, x.r.via), 0) + PLANS.lineCost(g.reduce((t, x) => t + x.n, 0), dist);
// lines, cuts, attrition, the supplies battles eat, and plan bonuses. True when something others can see changed
function planTick(dt, now) {
  const L = lineMap(), R2 = raidMap(), want = new Map();
  let changed = false;
  for (const k of Object.keys(R2)) { R2[k] = R2[k].filter((r) => r.until > now); if (!R2[k].length) { delete R2[k]; changed = true; } }
  for (const a of Object.values(W.armies)) if (!a.back && W.players[a.owner] && !friendlyTo(a.owner, a.to)) want.set(a.owner + ">" + a.to, [a.owner, a.to]);
  for (const b of Object.values(W.battles)) if (W.players[b.att]) want.set(b.att + ">" + b.country, [b.att, b.country]);
  for (const id of Object.keys(L)) if (!want.has(id)) { delete L[id]; changed = true; }
  const keep = 1 - PLANS.attrition.share;
  for (const [id, [o, to]] of want) {
    let l = L[id];
    if (!l || !l.base || W.owner[l.base] !== o) {
      const f = lineFor(o, to);
      l = L[id] = { owner: o, to, base: f ? f.base : null, path: f ? f.path : [to], dist: f ? f.dist : 0, cut: l ? l.cut : null, clock: l ? l.clock : 0 };
      changed = true;
    }
    const why = l.base ? PLANS.cutWhy(l, foeLand(o), raidedFor(o, now)) : "none";
    if ((why || null) !== (l.cut || null)) {
      changed = true;
      const p = W.players[o];
      if (why && p) log(`${p.name}'s army ${why === "raid" ? "was cut off by a raid" : "is cut off: enemy land lies on its supply line"}.`);
    }
    l.cut = why;
    const p = W.players[o];
    l.out = !!why || !p || p.supplies <= 0;
    if (!l.out) { l.clock = 0; continue; }
    l.clock += dt;
    while (l.clock >= PLANS.attrition.every) { // out of supply: 2% of the troops every 5 s
      l.clock -= PLANS.attrition.every;
      for (const a of Object.values(W.armies)) if (a.owner === o && a.to === to) a.n *= keep;
      const b = W.battles[to];
      if (b && b.att === o) b.a *= keep;
      changed = true;
    }
  }
  for (const b of Object.values(W.battles)) {
    const l = L[b.att + ">" + b.country], p = W.players[b.att];
    PLANS.apply(b, PLANS.mult(b, l && l.out));
    if (p) p.supplies = Math.max(0, p.supplies - PLANS.trickle(b.a) * dt); // a battle eats supplies
  }
  for (const p of Object.values(W.players)) if (p.planRun && (now > p.planRun.until || W.owner[p.planRun.to] === p.id || W.nuked[p.planRun.to])) p.planRun = null;
  return changed;
}
// the first name of a plan: the same checks as an ordinary attack, then the first group sets off
function planSend(p, { to, answer, plan, from, n, via, also, stops }) {
  if (!warOn()) return { ok: false, msg: "World War is off. Armies only march while it's on." };
  if (!COUNTRIES[to]) return { ok: false, msg: "Pick where to send them." };
  if (W.nuked[to]) return { ok: false, msg: NUKED_MSG };
  if (friendlyTo(p.id, to)) return { ok: false, msg: "Battle plans are for attacks. Send troops to your own side's land the usual way." };
  if (p.planRun) return { ok: false, msg: "Finish ordering the plan you started, or call it off." };
  const kind = plan && plan.kind;
  let groups;
  if (kind === "waves") {
    const w = Math.floor(Number(plan.waves));
    if (!(w >= PLANS.waves.min && w <= PLANS.waves.max)) return { ok: false, msg: `A plan has ${PLANS.waves.min} to ${PLANS.waves.max} waves.` };
    const asked = [{ from, n, via, stops }, ...(Array.isArray(also) ? also.slice(0, 5).map((x) => ({ ...x, stops: null })) : [])], legs = [];
    for (const x of asked) {
      if (!x || x.from === to || legs.some((l) => l.from === x.from)) continue;
      const l = warLeg(p, x.from, to, x.n, x.via, x.stops);
      if (l.err) return { ok: false, msg: l.err };
      legs.push(l);
    }
    if (!legs.length) return { ok: false, msg: "Pick where the troops come from." };
    const split = legs.map((l) => PLANS.waveSizes(l.want, w));
    groups = [];
    for (let i = 0; i < w; i++) groups.push(legs.map((l, j) => ({ from: l.from, r: l.r, n: split[j][i] })).filter((x) => x.n >= 1));
    if (groups.some((g) => !g.length)) return { ok: false, msg: `Not enough troops for ${w} waves.` };
  } else if (kind === "combined") {
    const arms = Array.isArray(plan.arms) ? plan.arms.slice(0, 3) : [], legs = [];
    for (const x of arms) {
      if (!x || !PLANS.combined.arms.includes(x.via) || legs.some((l) => l.from === x.from || l.r.via === x.via)) return { ok: false, msg: "Each group needs its own country and its own way there: land, sea or air." };
      const l = warLeg(p, x.from, to, x.n, x.via, null, true); // no airlift limit in a combined assault
      if (l.err) return { ok: false, msg: l.err };
      legs.push(l);
    }
    if (legs.length < 2) return { ok: false, msg: "A combined assault needs at least two groups from different countries." };
    groups = legs.sort((a, b) => b.r.secs - a.r.secs).map((l) => [{ from: l.from, r: l.r, n: l.want }]); // the slowest first
  } else return { ok: false, msg: "Unknown battle plan." };
  if (W.owner[to]) { const why = whyNotAttackable(p.id, to); if (why) return { ok: false, msg: why }; }
  if (cooling(p, to)) return { ok: false, msg: `Scouts regrouping. ${Math.ceil(cooling(p, to) / 1000)}s.` };
  const line = lineFor(p.id, to), dist = line ? line.dist : 0, first = planSup(groups[0], dist);
  if (p.supplies < first) return { ok: false, msg: `Not enough supplies. The first ${kind === "waves" ? "wave" : "group"} needs ${first}. Factories make more.` };
  const res = Answer.check(INDEX, answer, to);
  if (!res.ok) { // the first group pays for the wrong name, as with an ordinary attack
    const x = groups[0][0], have = Math.floor(W.garrison[x.from] || 0), lost = Math.min(have - 1, Math.max(1, Math.ceil(Math.min(x.n, 40) * R.missPenalty)));
    if (lost > 0) W.garrison[x.from] -= lost;
    bumpMorale(p, "wrong");
    return miss(p, to, res, `Wrong name. The plan never started, and ${Math.max(0, lost)} ${lost === 1 ? "troop" : "troops"} deserted from ${COUNTRIES[x.from].name}.`);
  }
  if (!misses[`${p.id}:${to}`]) bumpMorale(p, "right");
  delete misses[`${p.id}:${to}`];
  const secs = kind === "waves" ? Math.max(...groups[0].map((x) => x.r.secs)) : groups[0][0].r.secs;
  p.planRun = { id: crypto.randomBytes(4).toString("hex"), to, kind, groups, i: 0, arr: nowS() + secs, dist, until: Date.now() + PLANS.window * 1000 };
  return { ...planGo(p), grade: graded(to, res) };
}
// send the next group of the plan
function planGo(p) {
  const run = p.planRun, waves = run.kind === "waves", N = run.groups.length, g = run.groups[run.i];
  const word = waves ? `wave ${run.i + 1}` : `the ${g[0].r.via} group`, t = nowS(), when = run.arr + (waves ? run.i * PLANS.waves.gap : 0);
  const legs = g.map((x) => ({ ...x, n: Math.min(x.n, Math.floor((W.garrison[x.from] || 0) - 1)) })).filter((x) => x.n >= 1 && W.owner[x.from] === p.id && !W.battles[x.from]);
  if (!legs.length) { p.planRun = null; return { ok: false, msg: `No troops left to send ${word}. The rest of the plan was called off.` }; }
  if (Object.values(W.armies).filter((a) => a.owner === p.id && !a.retreat).length + legs.length > ARMY_MAX) { p.planRun = null; return { ok: false, msg: `You have ${ARMY_MAX} armies on the move. The rest of the plan was called off.` }; }
  const sup = planSup(legs, run.dist);
  if (p.supplies < sup) { p.planRun = null; return { ok: false, msg: `Not enough supplies for ${word}: it needs ${sup}. The rest of the plan was called off.` }; }
  p.supplies -= sup;
  let land = 0, n = 0;
  for (const x of legs) {
    const id = crypto.randomBytes(4).toString("hex"), dep = Math.max(t, when - x.r.secs);
    W.armies[id] = { id, owner: p.id, n: x.n, via: x.r.via, path: x.r.path.map(([a, b]) => [a, b]), dep, arr: dep + x.r.secs, from: x.from, to: run.to, water: x.r.water || null, plan: { id: run.id, kind: run.kind, i: run.i } };
    W.garrison[x.from] -= x.n;
    land = Math.max(land, dep + x.r.secs); n += x.n;
  }
  run.i++;
  const d = W.players[W.owner[run.to]];
  if (run.i === 1 && d) log(`${p.name} sent an army toward land held by ${d.name}.`);
  const when2 = Math.round(land - t);
  if (run.i >= N) { p.planRun = null; return { ok: true, msg: `${waves ? `Wave ${N}` : "The last group"} is on its way: ${n} troops, landing in ${when2} s. The whole plan is ordered.` }; }
  return { ok: true, msg: `${waves ? `Wave ${run.i} of ${N}` : `Group ${run.i} of ${N}`} is on its way: ${n} troops, landing in ${when2} s. Type the name again to order ${waves ? `wave ${run.i + 1}` : "the next group"}.`, run: planView(p).run };
}
function planNext(p, answer) {
  const run = p.planRun;
  if (!warOn() || !run) return { ok: false, msg: "No battle plan is being ordered." };
  if (Date.now() > run.until) { p.planRun = null; return { ok: false, msg: "Too slow: the rest of the plan was called off." }; }
  if (W.owner[run.to]) { const why = whyNotAttackable(p.id, run.to); if (why) { p.planRun = null; return { ok: false, msg: `${why} The rest of the plan was called off.` }; } }
  const res = Answer.check(INDEX, answer, run.to);
  if (!res.ok) {
    const left = run.groups.length - run.i, waves = run.kind === "waves";
    p.planRun = null;
    bumpMorale(p, "wrong");
    return miss(p, run.to, res, `Wrong name: the ${left === 1 ? (waves ? "wave" : "group") : `${left} ${waves ? "waves" : "groups"}`} not yet ordered ${left === 1 ? "was" : "were"} called off. The ones on their way still go.`);
  }
  delete misses[`${p.id}:${run.to}`];
  return { ...planGo(p), grade: graded(run.to, res) };
}
const planView = (p) => {
  const r = p.planRun;
  return { raidAt: p.raidAt || 0, run: r ? { to: r.to, kind: r.kind, i: r.i, until: r.until, groups: r.groups.map((g) => g.map((x) => ({ from: x.from, n: x.n, via: x.r.via }))) } : null };
};
// raid a supply line: on a foe's country, or unclaimed land a foe's line runs through; in range like an air strike
function raidLine(p, k, answer) {
  if (!warOn()) return { ok: false, msg: "Only in World War." };
  if (!COUNTRIES[k]) return { ok: false, msg: "Pick a country." };
  if (W.nuked[k]) return { ok: false, msg: NUKED_MSG };
  if (friendlyTo(p.id, k)) return { ok: false, msg: "That's your own side's land." };
  const now = Date.now(), hit = Object.values(lineMap()).filter((l) => l.base && l.path.includes(k) && clashFoes(p.id, l.owner));
  if (!hit.length) return { ok: false, msg: "No enemy supply line runs through there." };
  if (!inStrikeRange(p, k)) return { ok: false, msg: "Out of range. It needs to be near your capital or one of your Airfields." };
  if ((p.raidAt || 0) > now) return { ok: false, msg: `Your raiders are regrouping. ${Math.ceil((p.raidAt - now) / 1000)} s.` };
  if (p.gold < PLANS.raid.gold) return { ok: false, msg: `A raid needs ${PLANS.raid.gold} gold.` };
  const res = Answer.check(INDEX, answer, k);
  if (!res.ok) { p.gold = Math.max(0, p.gold - PLANS.raid.miss); bumpMorale(p, "wrong"); return miss(p, k, res, `Wrong place: the raiders turned back (-${PLANS.raid.miss} gold).`); }
  p.gold -= PLANS.raid.gold;
  p.raidAt = now + PLANS.raid.cooldown * 1000;
  (raidMap()[k] = raidMap()[k] || []).push({ by: p.id, until: now + PLANS.raid.cut * 1000 });
  const owners = [...new Set(hit.map((l) => l.owner))].map((o) => (W.players[o] || {}).name).filter(Boolean);
  log(`${p.name} raided a supply line of ${owners.join(" and ")}.`);
  planTick(0, now);
  return { ok: true, msg: `Raid on ${COUNTRIES[k].name}: ${hit.length === 1 ? "a supply line is" : `${hit.length} supply lines are`} cut for ${PLANS.raid.cut} s. The armies on ${hit.length === 1 ? "it" : "them"} lose troops and fight at ${PLANS.outPower}.${res.typo ? ` (Spelled ${COUNTRIES[k].name}.)` : ""}`, grade: graded(k, res), raid: k };
}

// ---------- moves ----------
function graded(key, res) { return { key, right: !!res.ok, typed: res.exactKey && res.exactKey !== key ? res.exactKey : null }; }

function miss(p, key, res, penaltyMsg) {
  const id = `${p.id}:${key}`;
  misses[id] = (misses[id] || 0) + 1;
  const out = { ok: false, msg: penaltyMsg, grade: graded(key, res) };
  if (misses[id] >= R.revealAfter) {
    misses[id] = 0;
    cooldown[id] = Date.now() + R.scoutCooldownMs;
    out.reveal = PLACES[key].name;
    out.msg += ` Scouted: it's ${PLACES[key].name}. Try again in ${R.scoutCooldownMs / 1000}s.`;
  }
  return out;
}
const cooling = (p, key) => Math.max(0, (cooldown[`${p.id}:${key}`] || 0) - Date.now());

// ---------- natural disasters (World War only; rules and hazards in src/data/disasters.js) ----------
// W.disasters = { t, next: { pid: earliest t of their next disaster }, hits: { country: record (DIS.hit) } }.
// t is its own clock in seconds: it only runs while World War is on and the world isn't paused, so timers need no
// shifting. The month for the seasons comes from the calendar, through calSecs(). A disaster on your land: name
// the struck country within 30 s (disasterName) or the damage is half as bad again; once it's named you can pay to
// repair it (disasterRepair). Damage fades by itself over 5 minutes. Logs never name the country.
// (calSecs: the calendar clock, defined above)
const disW = () => W.disasters || (W.disasters = { t: 0, next: {}, hits: {} });
const disAt = (k) => (warOn() && W.disasters && W.disasters.hits[k]) || null;
const damageMult = (k) => DIS.mult(disAt(k)); // 0-1: what a struck country still makes
function disStrike(p, k, type, sev) {
  const X = disW(), r = (X.hits[k] = DIS.hit(p.id, type, sev || DIS.severity(type), X.t));
  X.next[p.id] = X.t + DIS.gapSecs;
  const share = DIS.killShare(type, r.sev);
  if (share && !W.battles[k]) {
    r.dead = Math.floor((W.garrison[k] || 0) * share);
    W.garrison[k] = (W.garrison[k] || 0) - r.dead;
  }
  if (Math.random() < DIS.wreckChance(type, r.sev)) {
    const built = Object.keys(W.fac[k] || {}).filter((t) => t !== "port" && lvOf(k, t) > 0);
    if (built.length) {
      const t = built[Math.floor(Math.random() * built.length)], l = lvOf(k, t) - 1;
      W.fac[k] = { ...W.fac[k], [t]: l };
      if (!l) delete W.fac[k][t];
      r.wrecked = t;
    }
  }
  W.changed[k] = Date.now();
  if (DIS_SCENES.includes(type)) scene("disaster", { to: p.id, type, k }); // the struck country's owner sees the storm (the page never names it)
  log(`${DIS.get(type).a} hit ${p.name}'s land.`);
  broadcastSoon();
  return r;
}
function disTick(dt) {
  if (W.admin.noDisasters) { if (W.disasters) W.disasters = null; return; }
  const X = disW(), m = CAL.at(calSecs()).m;
  X.t += dt;
  for (const k of Object.keys(X.hits)) {
    const r = X.hits[k];
    if (W.owner[k] !== r.o || W.nuked[k] || !W.players[r.o]) { delete X.hits[k]; W.changed[k] = Date.now(); continue; } // the land changed hands
    if (!r.named && !r.missed && X.t >= r.due) { DIS.miss(r); W.changed[k] = Date.now(); }
    if (!DIS.step(r, X.t, dt)) { delete X.hits[k]; W.changed[k] = Date.now(); }
  }
  if (X.t < DIS.graceSecs) return; // nothing in the first 2 minutes of a simulation
  for (const p of Object.values(W.players)) {
    if (!online(p.id)) continue;
    if (X.next[p.id] === undefined) { X.next[p.id] = X.t + DIS.graceSecs; continue; } // nor in a new empire's first 2 minutes
    if (X.t < X.next[p.id]) continue;
    if (Object.values(X.hits).some((r) => r.o === p.id && !r.named && !r.missed)) continue; // one alert at a time
    const lands = landsOf(p.id).filter((k) => !X.hits[k]);
    if (!lands.length) continue;
    const w = lands.reduce((a, k) => a + DIS.weight(k, m), 0);
    if (Math.random() >= DIS.perSec(w) * dt) continue;
    const k = DIS.pickCountry(lands, m), type = k && DIS.pickType(k, m);
    if (type) disStrike(p, k, type);
  }
}
function disName(p, k, answer) {
  const r = disAt(k);
  if (!r || r.o !== p.id) return { ok: false, msg: "No disaster there." };
  if (r.named) return { ok: false, msg: "You've already named it. Repair it from its panel." };
  const res = Answer.check(INDEX, answer, k);
  if (!res.ok) {
    if (!r.missed) {
      r.tries = (r.tries || 0) + 1;
      if (r.tries >= 2) {
        DIS.miss(r);
        W.changed[k] = Date.now();
        return { ok: false, msg: `Wrong again. The damage there is worse now: ${Math.round(r.dmg * 100)}%. Name it later from its panel to send help.`, grade: graded(k, res), missed: true };
      }
    }
    return { ok: false, msg: r.missed ? "Not quite. Help didn't go out." : "Wrong. One more try.", grade: graded(k, res) };
  }
  const late = r.missed;
  r.named = true;
  W.changed[k] = Date.now();
  if (!late) bumpMorale(p, "defended");
  return { ok: true, msg: `${COUNTRIES[k].name}: ${late ? "help can go out now" : "named in time"}. Repair it from its panel, or let the damage fade.`, grade: graded(k, res) };
}
const disCost = (k, r) => DIS.cost(r, D.COUNTRY_AREA[k]);

// ---------- cutscene cues (src/cinema-*.js) ----------
// W.scenes: the last few { id, kind, at, to?, ...args }. Each page plays the new ones meant for it (to: one player's
// id; everyone when it's missing), once. A page that opens later doesn't replay old ones.
const DIS_SCENES = ["hurricane", "typhoon", "cyclone", "volcano", "tsunami"];
function scene(kind, args = {}) {
  W.sceneId = (W.sceneId || 0) + 1;
  W.scenes = [...(W.scenes || []), { id: W.sceneId, kind, at: Date.now(), ...args }].slice(-12);
  broadcastSoon();
}

// ---------- asteroids, the sea creature and First Contact (World War) ----------
// W.events = { asteroid: calSecs when the next can come, creature: { due, on: water or null, until }, contact }.
// Times are calendar seconds (calSecs), so they wait while the host has paused the world. Asteroid and creature
// rules are in src/data/disasters.js; all three are off with "events off" (admin).
const evW = () => W.events || (W.events = {});
function asteroidTick(dt) {
  const X = evW();
  if (X.asteroid === undefined) X.asteroid = calSecs() + DIS.asteroid.firstSecs();
  if (calSecs() < X.asteroid || Math.random() >= DIS.asteroid.perSec() * dt) return;
  asteroidFall();
}
// anyone's Planetary Defense shoots it down; otherwise 1 to 3 countries anywhere are struck ("impact" disasters on held land)
function asteroidFall() {
  const X = evW();
  X.asteroid = calSecs() + DIS.asteroid.gapSecs();
  const guard = Object.values(W.players).find((p) => p.tech && p.tech.lv.defense && landsOf(p.id).length);
  if (guard) { log(`An asteroid was heading for Earth. ${guard.name}'s Planetary Defense shot it down.`); scene("asteroid", { intercepted: true }); return "shot down"; }
  const sites = DIS.asteroid.sites(Object.keys(COUNTRIES).filter((k) => !W.nuked[k] && !W.battles[k]));
  for (const k of sites) {
    const p = W.players[W.owner[k]];
    if (p) disStrike(p, k, "impact");
    else W.garrison[k] = Math.floor((W.garrison[k] ?? neutralOf(k)) * 0.5); // free land refills slowly (techTick)
  }
  log(`An asteroid hit Earth. ${sites.length === 1 ? "One country was" : `${sites.length} countries were`} struck. Planetary Defense research stops the next one.`);
  scene("asteroid", { intercepted: false, keys: sites });
  return sites.map((k) => COUNTRIES[k].name).join(", ");
}
// the sea creature: up in one water at a time; the held coasts around it bleed troops until someone names the water
const creatureCoasts = (w) => WATERS[w].coasts.filter((k) => W.players[W.owner[k]] && !W.battles[k]);
function creatureTick(dt) {
  const X = evW(), C = X.creature || (X.creature = { due: calSecs() + DIS.creature.firstSecs(), on: null });
  if (C.on) {
    for (const k of creatureCoasts(C.on)) W.garrison[k] = (W.garrison[k] || 0) * (1 - DIS.creature.bleed * dt);
    if (calSecs() >= C.until) creatureSmash();
    return;
  }
  if (calSecs() < C.due || Math.random() >= DIS.creature.perSec() * dt) return;
  creatureRise();
}
// in w, or in a water with an online player's land on its coast
function creatureRise(w) {
  const X = evW(), C = X.creature || (X.creature = { on: null });
  if (C.on) return null;
  const pool = Object.keys(WATERS).filter((x) => creatureCoasts(x).some((k) => online(W.owner[k])));
  w = w || pool[Math.floor(Math.random() * pool.length)];
  if (!w) return null;
  Object.assign(C, { on: w, until: calSecs() + DIS.creature.secs, due: calSecs() + DIS.creature.gapSecs() });
  log("Something huge rose out of the sea and is wrecking its coasts. Name the water it's in to drive it back.");
  scene("creature", {});
  return w;
}
function creatureSmash() {
  const C = evW().creature, w = C.on;
  for (const k of creatureCoasts(w)) {
    W.garrison[k] = Math.floor((W.garrison[k] || 0) * (1 - DIS.creature.smash));
    const built = Object.keys(W.fac[k] || {}).filter((t) => lvOf(k, t) > 0);
    const t = built.includes("port") ? "port" : built.length ? built[Math.floor(Math.random() * built.length)] : null;
    if (t) { const l = lvOf(k, t) - 1; W.fac[k] = { ...W.fac[k], [t]: l }; if (!l) delete W.fac[k][t]; }
  }
  C.on = null;
  log(`Nobody named the water in time. The creature smashed the coasts of the ${WATERS[w].name} and sank again.`);
  broadcastSoon();
}
// First Contact: once a simulation at most, from game year 2, when at least 2 players with capitals are online.
// A ship hovers over every online player's capital and drains its garrison. Anyone fires on any ship by naming the
// country under it (CONTACT.hit off its hp; a short reload). All down: they leave and every player gets a reward.
// Still up after CONTACT.months: they leave if at least half went down; if not, the world falls and the
// simulation ends with no winner.
const CONTACT = { hp: 60, hit: 20, months: 3, drain: 0.004, cdMs: 2500, wrongCdMs: 4000, reward: { gold: 250, supplies: 60 },
  first: () => 12 * DIS.month(), perSec: () => 1 / (8 * DIS.month()) };
function contactTick(dt) {
  const K = evW().contact;
  if (K && K.on) {
    const ships = Object.values(K.ships);
    for (const s of ships) if (s.hp > 0 && W.owner[s.k] === s.owner && !W.battles[s.k]) W.garrison[s.k] = (W.garrison[s.k] || 0) * (1 - CONTACT.drain * dt);
    const up = ships.filter((s) => s.hp > 0).length;
    if (!up) contactEnd(true);
    else if (calSecs() >= K.until) contactEnd(up <= ships.length / 2);
    return;
  }
  if (K || calSecs() < CONTACT.first() || Math.random() >= CONTACT.perSec() * dt) return; // K: it already came this simulation
  contactStart(2);
}
function contactStart(min = 1) {
  const X = evW();
  if (X.contact && X.contact.on) return null;
  const homes = Object.values(W.players).filter((p) => online(p.id) && p.home && W.owner[p.home] === p.id);
  if (homes.length < min) return null;
  X.contact = { on: true, until: calSecs() + CONTACT.months * DIS.month(), ships: Object.fromEntries(homes.map((p) => [p.home, { k: p.home, owner: p.id, hp: CONTACT.hp }])) };
  log(`First contact: ships are hovering over ${homes.length} capitals and draining them. Name the country under a ship to fire on it. Hold them off together.`);
  scene("contact", { keys: homes.map((p) => p.home) });
  return homes.length;
}
function contactEnd(won) {
  const K = evW().contact;
  K.on = false; K.won = won;
  if (!won) return endSimulation(Date.now(), { cause: "contact" }); // the page plays the ending from lastEnd
  const rw = CONTACT.reward;
  for (const p of Object.values(W.players)) if (landsOf(p.id).length) { p.gold = Math.min(R.goldCap, p.gold + rw.gold); p.supplies = Math.min(E.supplyCap, p.supplies + rw.supplies); }
  log(`The ships are leaving. The capitals held. Every empire gets ${rw.gold} gold and ${rw.supplies} supplies.`);
  scene("contactEnd", { won: true });
}
const eventsPublic = () => {
  const X = W.events || {}, C = X.creature, K = X.contact;
  return {
    creature: C && C.on ? { water: C.on, until: C.until } : null,
    contact: K && K.on ? { until: K.until, hp: CONTACT.hp, ships: Object.values(K.ships).map((s) => ({ k: s.k, hp: s.hp })) } : null,
  };
};
// where a repair's soldiers come from: the country itself, then the capital's troops above what it needs
function disTroops(p, k, n) {
  const here = Math.floor(W.garrison[k] || 0);
  if (here >= n) return [[k, n]];
  const h = p.home, spare = h && h !== k && W.owner[h] === p.id && !W.battles[h] ? Math.floor(W.garrison[h] || 0) : 0; // the capital guard never leaves; the movable garrison can
  return spare >= n - here ? [[k, here], [h, n - here]].filter((x) => x[1] > 0) : null;
}
function disRepair(p, k) {
  const r = disAt(k);
  if (!r || r.o !== p.id) return { ok: false, msg: "No disaster there." };
  if (!r.named) return { ok: false, msg: "Name the country first." };
  if (r.fix) return { ok: false, msg: "Repairs are already under way." };
  if (W.battles[k]) return { ok: false, msg: "Not while this country is fighting." };
  const c = disCost(k, r), from = disTroops(p, k, c.troops);
  if (p.gold < c.gold) return { ok: false, msg: `Needs ${c.gold} gold.` };
  if (p.supplies < c.supplies) return { ok: false, msg: `Needs ${c.supplies} supplies.` };
  if (!from) return { ok: false, msg: `Needs ${c.troops} troops there, or in your capital (the capital guard can't help).` };
  p.gold -= c.gold;
  p.supplies -= c.supplies;
  for (const [x, n] of from) W.garrison[x] = (W.garrison[x] || 0) - n;
  DIS.startFix(r, disW().t);
  W.changed[k] = Date.now();
  return { ok: true, msg: `Repairs have started. The damage falls to nothing over ${DIS.repairSecs(r.dmg)} s.` };
}
// for the map marks: struck countries and their state (only places, never names)
const disPublic = () => (warOn() && W.disasters ? Object.entries(W.disasters.hits).map(([k, r]) => ({ k, o: r.o, state: r.fix ? "fix" : r.named ? "named" : r.missed ? "missed" : "new" })) : []);
// my own: what struck, how bad, the time left to name it, the repair cost and where its troops would come from
function disPrivate(p) {
  if (!warOn() || !W.disasters) return [];
  const X = W.disasters, now = Date.now();
  return Object.entries(X.hits).filter(([, r]) => r.o === p.id).map(([k, r]) => {
    const c = disCost(k, r), from = disTroops(p, k, c.troops);
    return {
      k, type: r.type, dmg: r.dmg, named: !!r.named, missed: !!r.missed, tries: r.tries || 0,
      dueAt: r.named || r.missed ? 0 : now + (r.due - X.t) * 1000,
      fixUntil: r.fix ? now + (r.fix.t1 - X.t) * 1000 : 0,
      fadeAt: r.peak ? now + ((r.dmg * DIS.fadeSecs) / r.peak) * 1000 : 0,
      line: DIS.damageLine(r), cost: c, repairSecs: DIS.repairSecs(r.dmg),
      fromCapital: from && from.length > 1 ? from[1][1] : 0, canTroops: !!from,
    };
  });
}

const moves = {
  found(p, { country, answer }) {
    if (landsOf(p.id).length) return { ok: false, msg: "You already have an empire." };
    if (!COUNTRIES[country]) return { ok: false, msg: "Pick a country." };
    if (W.nuked[country]) return { ok: false, msg: NUKED_MSG };
    if (W.owner[country]) return { ok: false, msg: "Someone already holds that one. Pick an unclaimed country." };
    if (cooling(p, country)) return { ok: false, msg: `Wait ${Math.ceil(cooling(p, country) / 1000)}s.` };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) return miss(p, country, res, "Not quite.");
    setOwner(country, p.id);
    W.garrison[country] = warOn() ? WAR.startGarrison : 5;
    W.fac[country] = { barracks: 1, ...(COAST[country].length ? { port: 1 } : {}) };
    W.changed[country] = Date.now();
    W.happy[country] = E.happyStart;
    p.home = country;
    delete W.guard[p.id]; // a new capital's guard starts full
    p.shieldUntil = Date.now() + R.shieldMs;
    if (p.gold < R.startGold) p.gold = R.startGold;
    if (p.troops < R.startTroops) p.troops = R.startTroops;
    log(`${p.name} founded an empire.`);
    return { ok: true, msg: `${COUNTRIES[country].name} is your capital. You're protected for 5 minutes.`, grade: graded(country, res) };
  },

  research(p, { tech, gold }) { return startResearch(p, tech, !!gold); },
  strike(p, { country, answer }) { return airStrike(p, country, answer); },
  nukeStart(p, { country, silver }) { return nukeStart(p, country, silver); },
  nukeName(p, { answer }) { return nukeName(p, answer); },
  nukeStop(p) { if (p.tech) p.tech.run = null; return { ok: true, msg: "Launch called off." }; },
  planNext(p, { answer }) { return planNext(p, answer); },
  planStop(p) { if (!p.planRun) return { ok: false, msg: "No battle plan is being ordered." }; p.planRun = null; return { ok: true, msg: "You called off the rest of the plan. The ones on their way still go." }; },
  raid(p, { country, answer }) { return raidLine(p, country, answer); },
  wonderStart(p, { wonder, country }) { return wonderStart(p, wonder, country); },
  wonderName(p, { answer }) { return wonderName(p, answer); },
  wonderStop(p) { return p.wonderRun ? wonderFailed(p, "You gave up. ") : { ok: false, msg: "No wonder is under way." }; },
  disasterName(p, { country, answer }) { return disName(p, country, answer); },
  // the sea creature: name the water it's in
  creature(p, { answer }) {
    const C = (W.events || {}).creature;
    if (!C || !C.on) return { ok: false, msg: "The creature is gone." };
    if (Date.now() < (p.creatureCd || 0)) return { ok: false, msg: "Wait a moment before you try again." };
    const w = C.on, res = Answer.check(INDEX, answer, w);
    if (!res.ok) { p.creatureCd = Date.now() + 2000; return { ok: false, msg: "That's not the water it's in.", grade: graded(w, res) }; }
    C.on = null;
    const rw = DIS.creature.reward;
    p.gold = Math.min(R.goldCap, p.gold + rw.gold); p.supplies = Math.min(E.supplyCap, p.supplies + rw.supplies);
    bumpMorale(p, "defended");
    log(`${p.name} named the water and drove the creature back.`);
    scene("creatureEnd", { by: p.name, byId: p.id });
    return { ok: true, msg: `${WATERS[w].name}: named. The creature sank back. +${rw.gold} gold, +${rw.supplies} supplies.`, grade: graded(w, res) };
  },
  // First Contact: fire on the ship over a country by naming it
  fire(p, { country, answer }) {
    const K = (W.events || {}).contact;
    if (!K || !K.on) return { ok: false, msg: "There are no ships." };
    const s = K.ships[country];
    if (!s || s.hp <= 0) return { ok: false, msg: "No ship over that country." };
    if (Date.now() < (p.fireCd || 0)) return { ok: false, msg: "Reloading." };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) { p.fireCd = Date.now() + CONTACT.wrongCdMs; return { ok: false, msg: "Wrong name: the shot missed.", grade: graded(country, res) }; }
    p.fireCd = Date.now() + CONTACT.cdMs;
    s.hp = Math.max(0, s.hp - CONTACT.hit);
    if (!s.hp) log(`${p.name} brought down a ship.`);
    broadcastSoon();
    return { ok: true, msg: s.hp ? `Hit. That ship has ${s.hp} of ${CONTACT.hp} left.` : "Hit. That ship is going down.", grade: graded(country, res) };
  },
  disasterRepair(p, { country }) { return disRepair(p, country); },

  claim(p, { country, answer }) {
    if (warOn()) return { ok: false, msg: WAR_CLAIM };
    if (!landsOf(p.id).length) return { ok: false, msg: "Found your empire first." };
    if (!COUNTRIES[country]) return { ok: false, msg: "Pick a country." };
    if (W.owner[country] === p.id) return { ok: false, msg: "You already hold that one." };
    if (W.nuked[country]) return { ok: false, msg: NUKED_MSG };
    const how = reach(p.id, country);
    if (!how) return { ok: false, msg: "Out of reach. Take a country next to it, or chart a sea that touches it." };
    if (cooling(p, country)) return { ok: false, msg: `Scouts regrouping. ${Math.ceil(cooling(p, country) / 1000)}s.` };
    const def = W.owner[country];
    if (def) {
      const why = whyNotAttackable(p.id, country);
      if (why) return { ok: false, msg: why };
    }
    const now = Date.now(), fat = fatScale() ? fatigueOf(p, now) : 0;
    if (fatScale()) {
      if (fat >= FT.exhausted) return { ok: false, msg: `Your soldiers are exhausted. They can fight again in ${Math.ceil((fat - FT.exhausted + 1) / FT.regen)} s. You can still defend.` };
      if ((p.restUntil || 0) > now) return { ok: false, msg: `Your soldiers are resting after the last battle. Ready in ${Math.ceil((p.restUntil - now) / 1000)} s.` };
    }
    // morale makes it cheaper or dearer; a tired army costs more
    const cost = Math.ceil((def ? attackCost(country) * spyCut(p.id, def) : claimCost(p.id) + (how === "sea" ? 3 : 0)) * E.costMult(p.morale) * FT.costMult(fat));
    if (p.troops < cost) return { ok: false, msg: `Not enough troops. You need ${cost}.` };
    const sup = E.claimSupplies(landsOf(p.id).length, !!def);
    if (p.supplies < sup) return { ok: false, msg: `Not enough supplies. You need ${sup}. Factories make more.` };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      const lost = Math.max(1, Math.ceil(cost * R.missPenalty));
      p.troops = Math.max(0, p.troops - lost);
      bumpMorale(p, "wrong");
      return miss(p, country, res, `Wrong name. Lost ${lost} troops.`);
    }
    if (!misses[`${p.id}:${country}`]) bumpMorale(p, "right"); // first try
    delete misses[`${p.id}:${country}`];
    p.troops -= cost;
    p.supplies -= sup;
    if (fatScale()) {
      tire(p, FT.perTake(landsOf(p.id).length, !!def) * fatScale(), now);
      if (Math.random() < FT.failChance(fat)) {
        return { ok: false, tired: true, msg: `Right name, but your worn-out soldiers fell back from ${COUNTRIES[country].name}. The ${cost} troops are spent. Let them rest.`, grade: graded(country, res) };
      }
    }
    if (!def) {
      setOwner(country, p.id);
      W.garrison[country] = 3;
      W.changed[country] = Date.now();
      W.happy[country] = E.happyStart;
      p.stats.claimed++;
      return { ok: true, msg: `Took ${COUNTRIES[country].name}.${res.typo ? ` (Spelled ${COUNTRIES[country].name}.)` : ""}`, grade: graded(country, res) };
    }
    const ms = Math.round(siegeTime(p.troops + cost, W.players[def].troops + guardAt(country), p.morale) * FT.siegeMult(fat) / 100) * 100; // the army as it was before paying (a capital's guard defends too); tired armies are slower
    W.sieges[country] = { country, attacker: p.id, defender: def, cost, started: Date.now(), ends: Date.now() + ms, tries: 0 };
    log(`${p.name} laid siege to land held by ${W.players[def].name}.`);
    return { ok: true, msg: `Siege started. If ${W.players[def].name} can't name it in ${(ms / 1000).toFixed(ms % 1000 ? 1 : 0)}s, it's yours.`, grade: graded(country, res) };
  },

  defend(p, { country, answer }) {
    if (warOn()) return { ok: false, msg: WAR_DEFEND };
    const s = W.sieges[country];
    if (!s || (s.defender !== p.id && !allied(p.id, s.defender))) return { ok: false, msg: "No siege there." };
    if (s.tries >= 2) return { ok: false, msg: "The defenders are out of chances." };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      s.tries++;
      return { ok: false, msg: s.tries >= 2 ? "Wrong again. The walls won't hold." : "Wrong. One more try.", grade: graded(country, res) };
    }
    delete W.sieges[country];
    W.garrison[country] = (W.garrison[country] || 0) + 5;
    W.changed[country] = Date.now();
    p.stats.defended++;
    bumpMorale(p, "defended");
    const a = W.players[s.attacker], d = W.players[s.defender];
    const helped = s.defender !== p.id && d;
    if (a) log(helped ? `${p.name} came to ${d.name}'s aid and broke ${a.name}'s siege.` : `${p.name} broke ${a.name}'s siege.`);
    return { ok: true, msg: `Siege broken. ${a ? a.name : "The attacker"} lost ${s.cost} troops. +5 garrison.`, grade: graded(country, res) };
  },

  chart(p, { water, answer }) {
    if (!WATERS[water]) return { ok: false, msg: "Pick a body of water." };
    if ((W.charted[p.id] || []).includes(water)) return { ok: false, msg: "Already charted." };
    if (!canChart(p.id, water)) return { ok: false, msg: "You need a Port on this water's coast first." };
    if (cooling(p, water)) return { ok: false, msg: `Navigators regrouping. ${Math.ceil(cooling(p, water) / 1000)}s.` };
    const cost = chartCost(p.id);
    if (p.gold < cost) return { ok: false, msg: `Charting costs ${cost} gold.` };
    const res = Answer.check(INDEX, answer, water);
    if (!res.ok) { p.gold = Math.max(0, p.gold - 5); return miss(p, water, res, "Wrong name. Lost 5 gold."); }
    p.gold -= cost;
    (W.charted[p.id] = W.charted[p.id] || []).push(water);
    cutDirty = true; // a new sea can join their land
    return { ok: true, msg: `Charted ${WATERS[water].name}. Its coasts are in reach.`, grade: graded(water, res) };
  },

  build(p, { country, facility: type }) { // not "type": that field names the move itself
    if (W.owner[country] !== p.id) return { ok: false, msg: "Not your land." };
    if (!FAC[type]) return { ok: false, msg: "Unknown building." };
    const l = lvOf(country, type);
    if (l >= (E.maxLevel[type] || 1)) return { ok: false, msg: "Already at its top level." };
    if (type === "port" && !COAST[country].length) return { ok: false, msg: "Landlocked. No port." };
    if (type === "airfield" && !warOn()) return { ok: false, msg: "Airfields are only used in World War." };
    if (type === "depot" && !warOn()) return { ok: false, msg: "Depots are only used in World War." };
    if (warOn() && W.builds[country]) return { ok: false, msg: "Something is already being built there. One construction at a time in each country." };
    const cost = facCost(p.id, type, country);
    if (p.gold < cost) return { ok: false, msg: `Needs ${cost} gold.` };
    p.gold -= cost;
    const name = { market: "Market", barracks: "Barracks", port: "Port", fort: "Fort", office: "Map Office", factory: E.buildings.factory.name, plaza: E.buildings.plaza.name, airfield: WAR.airfield.name, depot: WAR.depot.name }[type] || type;
    const where = ` in ${COUNTRIES[country].name}`;
    if (warOn()) { // World War: it takes time, and works once it's finished (src/data/seasons.js)
      const secs = SEASONS.buildSecs(type, l + 1), rate = buildRate(country);
      W.builds[country] = { type, to: l + 1, left: secs, total: secs, cost, owner: p.id };
      return { ok: true, msg: `${l ? `${name} level ${l + 1}` : name} under construction: ready in ${Math.round(secs / rate)} s${rate < 1 ? " (slowed by the season)" : ""}. It works once it's finished.` };
    }
    W.fac[country] = { ...(W.fac[country] || {}), [type]: l + 1 };
    return { ok: true, msg: l ? `Upgraded the ${name}${where} to level ${l + 1}.` : `Built a ${name}${where}.` };
  },
  // the Empire list: one kind of building in every country of yours that can take it, lowest level first, as far as
  // the gold goes (ECON.bulkPlan, which the page uses for its preview too)
  buildAll(p, { facility: type }) {
    if (!FAC[type]) return { ok: false, msg: "Unknown building." };
    if ((type === "airfield" || type === "depot") && !warOn()) return { ok: false, msg: "That building is only used in World War." };
    const lands = landsOf(p.id).map((k) => ({ k, l: lvOf(k, type), has: !!(lvOf(k, type) || (W.builds && W.builds[k] && W.builds[k].type === type)),
      ok: !(warOn() && W.builds[k]) && (type !== "port" || COAST[k].length > 0) }));
    const plan = E.bulkPlan(FAC[type], E.maxLevel[type] || 1, lands, p.gold);
    const name = { market: "Market", barracks: "Barracks", port: "Port", fort: "Fort", office: "Map Office", factory: E.buildings.factory.name, plaza: E.buildings.plaza.name, airfield: WAR.airfield.name, depot: WAR.depot.name }[type] || type;
    if (!plan.picks.length) return { ok: false, msg: plan.can ? `Not enough gold for even one ${name}.` : `No country of yours can take a ${name} right now.` };
    for (const x of plan.picks) {
      if (warOn()) { const secs = SEASONS.buildSecs(type, x.to); W.builds[x.k] = { type, to: x.to, left: secs, total: secs, cost: x.cost, owner: p.id }; }
      else W.fac[x.k] = { ...(W.fac[x.k] || {}), [type]: x.to };
    }
    p.gold -= plan.cost;
    const n = plan.picks.length;
    return { ok: true, msg: `${warOn() ? "Started building" : "Built or upgraded"} ${n} ${name}${n === 1 || name.endsWith("s") ? "" : "s"} for ${plan.cost} gold.` + (plan.short ? ` ${plan.short} more need more gold.` : "") };
  },
  // call off a World War construction: half the price back
  cancelBuild(p, { country }) {
    const b = W.builds[country];
    if (!b || b.owner !== p.id || W.owner[country] !== p.id) return { ok: false, msg: "Nothing of yours is being built there." };
    const back = SEASONS.refund(b.cost);
    delete W.builds[country];
    p.gold += back;
    return { ok: true, msg: `Construction called off. ${back} gold back.` };
  },

  reinforce(p, { country, amount }) {
    if (warOn()) return { ok: false, msg: "World War is on: troops live in countries. Select the country and bring troops in from one of yours." };
    if (W.owner[country] !== p.id) return { ok: false, msg: "Not your land." };
    const n = Math.min(Math.floor(Number(amount) || 0), Math.floor(p.troops), 200 - (W.garrison[country] || 0));
    if (n <= 0) return { ok: false, msg: "No troops to move (garrisons max out at 200)." };
    p.troops -= n;
    W.garrison[country] = (W.garrison[country] || 0) + n;
    return { ok: true, msg: `Moved ${n} troops in.` };
  },

  surrender(p) {
    const n = landsOf(p.id).length;
    if (!n) return { ok: false, msg: "You don't hold any land to give up." };
    freeLands(p.id);
    freshStart(p);
    log(`${p.name} surrendered. ${n} ${n === 1 ? "country is" : "countries are"} free.`);
    return { ok: true, msg: "You surrendered. Pick any unclaimed country to start again." };
  },

  festival(p, { country, answer }) {
    if (W.owner[country] !== p.id) return { ok: false, msg: "Not your land." };
    const wait = (W.festCool[country] || 0) - Date.now();
    if (wait > 0) return { ok: false, msg: `They just had one. Next festival in ${Math.ceil(wait / 1000)}s.` };
    const cost = E.festivalCost(landsOf(p.id).length);
    if (p.gold < cost) return { ok: false, msg: `A festival costs ${cost} gold.` };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) { p.gold -= Math.ceil(cost / 2); return miss(p, country, res, `Wrong name. The festival flopped (-${Math.ceil(cost / 2)} gold).`); }
    p.gold -= cost;
    W.happy[country] = Math.min(100, happyOf(country) + E.festivalBoost);
    W.festCool[country] = Date.now() + E.festivalCooldownMs;
    return { ok: true, msg: `Festival in ${COUNTRIES[country].name}. +${E.festivalBoost} happiness.`, grade: graded(country, res) };
  },

  calm(p, { country, answer }) {
    const v = W.revolts[country];
    if (!v || v.owner !== p.id) return { ok: false, msg: "No revolt there." };
    if (v.tries >= 2) return { ok: false, msg: "Out of chances." };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      v.tries++;
      if (v.tries >= 2) v.ends = Date.now();
      return { ok: false, msg: v.tries >= 2 ? "Wrong again. They're breaking away." : "Wrong. One more try.", grade: graded(country, res) };
    }
    delete W.revolts[country];
    W.happy[country] = Math.max(happyOf(country), E.revoltCalm);
    W.revoltCool[country] = Date.now() + 60e3;
    bumpMorale(p, "right");
    return { ok: true, msg: `Calmed ${COUNTRIES[country].name}. Happiness is back to ${E.revoltCalm}.`, grade: graded(country, res) };
  },

  allyCreate(p, { name }) {
    if (allianceOf(p.id)) return { ok: false, msg: "Leave your alliance first." };
    const n = cleanName(name);
    if (n.length < 2) return { ok: false, msg: "Alliance names are 2 to 16 letters." };
    if (Object.values(W.alliances).some((a) => a.name.toLowerCase() === n.toLowerCase())) return { ok: false, msg: "That alliance name is taken." };
    const id = crypto.randomBytes(4).toString("hex");
    W.alliances[id] = { id, name: n, leader: p.id, members: [p.id], created: Date.now() };
    delete W.invites[p.id];
    log(`${p.name} founded the alliance ${n}.`);
    return { ok: true, msg: `You lead ${n}. Invite up to ${ALLY_MAX - 1} more players.` };
  },

  allyInvite(p, { player }) {
    const al = allianceOf(p.id);
    if (!al) return { ok: false, msg: "Start or join an alliance first." };
    const t = W.players[player];
    if (!t || t.id === p.id) return { ok: false, msg: "Pick a player to invite." };
    if (allianceOf(t.id)) return { ok: false, msg: `${t.name} is already in an alliance.` };
    if (al.members.length >= ALLY_MAX) return { ok: false, msg: `An alliance holds ${ALLY_MAX} players at most.` };
    (W.invites[t.id] = W.invites[t.id] || {})[al.id] = { from: p.id, until: Date.now() + INVITE_MS };
    return { ok: true, msg: `Invited ${t.name}. The invite lasts 5 minutes.` };
  },

  allyAnswer(p, { alliance, accept }) {
    const mine = W.invites[p.id] || {};
    const inv = mine[alliance], al = W.alliances[alliance];
    delete mine[alliance];
    if (!inv || inv.until < Date.now() || !al) return { ok: false, msg: "That invite has expired." };
    if (!accept) return { ok: true, msg: `Declined ${al.name}.` };
    if (allianceOf(p.id)) return { ok: false, msg: "Leave your alliance first." };
    if (al.members.length >= ALLY_MAX) return { ok: false, msg: `${al.name} is full.` };
    al.members.push(p.id);
    cutDirty = true; // allies' land joins theirs
    delete W.invites[p.id];
    for (const k in W.sieges) if (allied(W.sieges[k].attacker, W.sieges[k].defender)) delete W.sieges[k]; // no fighting inside
    for (const b of Object.values(W.battles)) if (allied(b.att, b.def)) battleHeld(b);
    log(`${p.name} joined ${al.name}.`);
    return { ok: true, msg: `You joined ${al.name}.` };
  },

  allyLeave(p) {
    const al = removeMember(p.id);
    if (!al) return { ok: false, msg: "You're not in an alliance." };
    log(`${p.name} left ${al.name}.`);
    return { ok: true, msg: `You left ${al.name}. Neither side can attack the other for 2 minutes.` };
  },

  allyRemove(p, { player }) {
    const al = allianceOf(p.id), t = W.players[player];
    if (!al || al.leader !== p.id) return { ok: false, msg: "Only the alliance leader can remove members." };
    if (!t || t.id === p.id || !al.members.includes(t.id)) return { ok: false, msg: "They're not in your alliance." };
    removeMember(t.id);
    log(`${t.name} was removed from ${al.name}.`);
    return { ok: true, msg: `Removed ${t.name}.` };
  },

  // { from, to, n, via, answer }: a World War army. { player, what, amount }: a gift to an ally.
  send(p, b) {
    if (b.from !== undefined || b.to !== undefined) return b.plan ? planSend(p, b) : warSend(p, b);
    const { player, what, amount } = b;
    const t = W.players[player];
    if (!t || !allied(p.id, t.id)) return { ok: false, msg: "You can only send to allies." };
    if (what !== "gold" && what !== "troops") return { ok: false, msg: "Send gold or troops." };
    if (what === "troops" && warOn()) return { ok: false, msg: "World War is on: troops live in countries. Send an army to your ally's land instead." };
    const room = Math.floor((what === "gold" ? R.goldCap : R.troopCap) - t[what]);
    const n = Math.min(Math.floor(Number(amount) || 0), Math.floor(p[what]), room);
    if (n <= 0) return { ok: false, msg: room <= 0 ? `${t.name} can't hold any more ${what}.` : `You don't have ${what} to send.` };
    p[what] -= n;
    t[what] += n;
    log(`${p.name} sent ${n} ${what} to ${t.name}.`);
    return { ok: true, msg: `Sent ${n} ${what} to ${t.name}.` };
  },

  // World War: name a country where you're fighting to rally your side (once a battle, two tries)
  rally(p, { country, answer, clash }) {
    if (!warOn()) return { ok: false, msg: "World War is off, so there are no battles." };
    if (clash) return rallyClash(p, W.clashes[clash], answer);
    const b = W.battles[country];
    if (!b) return { ok: false, msg: "No battle there." };
    const side = p.id === b.att ? "a" : b.def && (p.id === b.def || allied(p.id, b.def)) ? "d" : null;
    if (!side) return { ok: false, msg: "You're not in that battle." };
    if (side === "d" && (b.noRally || 0) > nowS()) return { ok: false, msg: `Fresh waves keep landing. Your defenders can rally in ${Math.ceil(b.noRally - nowS())} s.` };
    if (b[side + "Rally"]) return { ok: false, msg: "Your side has already rallied in this battle." };
    if ((b[side + "Tries"] || 0) >= 2) return { ok: false, msg: "Out of chances to rally in this battle." };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      b[side + "Tries"] = (b[side + "Tries"] || 0) + 1;
      bumpMorale(p, "wrong");
      return { ok: false, msg: b[side + "Tries"] >= 2 ? "Wrong again. No rally in this battle." : "Wrong. One more try.", grade: graded(country, res) };
    }
    b[side + "Rally"] = true;
    bumpMorale(p, "right");
    const d = W.players[b.def];
    if (side === "d" && d && d.id !== p.id) log(`${p.name} rallied ${d.name}'s defenders.`);
    return { ok: true, msg: `Rallied. Your side fights ${WAR.rally} times as hard for the rest of this battle.`, grade: graded(country, res) };
  },

  hint(p, { key }) {
    if (!PLACES[key]) return { ok: false, msg: "Select something to name first." };
    if (p.hints <= 0) return { ok: false, msg: "No hint tokens. A Map Office makes them." };
    if (p.wonderRun && p.wonderRun.order[p.wonderRun.i] === key) return { ok: false, msg: "No hints while you build a wonder." };
    p.hints--;
    const n = PLACES[key].name;
    return { ok: true, msg: "Hint: " + n.split("").map((ch, i) => (i === 0 ? ch : /[a-z]/i.test(ch) ? "_" : ch === " " ? "  " : ch)).join(" ") + `  (${n.replace(/[^a-z]/gi, "").length})`, assisted: key };
  },
};

// ---------- spies (rules in src/data/spies.js) ----------
// Pay gold to send a spy into another player's country (not an ally's; a truce is fine). The server asks for up to
// three places around it, one at a time (spyStart, then spyName for each), like the launch codes. All right: a spy
// ring on that player for SPY.ringSecs of real time: their numbers in your private state, sieges on their land cost
// 20% less, your armies fight 20% harder against them. Wrong: the spy is caught, the gold is lost, the target is told,
// and you wait SPY.caughtWait s before trying them again. Times are Date.now() ms.
//   W.spies = { rings: { "spy>target": until }, caught: { "spy>target": until }, runs: { spy: run }, notes: { target: [...] } }
const spies = () => W.spies || (W.spies = { rings: {}, caught: {}, runs: {}, notes: {} });
const spyKey = (a, b) => `${a}>${b}`;
const spyRing = (a, b) => !!a && !!b && (spies().rings[spyKey(a, b)] || 0) > Date.now();
const spyCut = (a, b) => (spyRing(a, b) ? SPY.cut : 1);     // Classic: sieges on their land
const spyBoost = (a, b) => (spyRing(a, b) ? SPY.boost : 1); // World War: battles against them
function spyReport(q) {
  const T = q.tech;
  return { gold: Math.floor(q.gold), troops: Math.floor(troopsOf(q)), supplies: Math.floor(q.supplies), morale: Math.round(q.morale),
    lands: landsOf(q.id).length, ...(warOn() ? { tech: { ...((T && T.lv) || {}) }, busy: T && T.busy ? T.busy.key : null } : {}) };
}
function spyView(p) {
  const S = spies(), now = Date.now(), run = S.runs[p.id], mineTo = (key) => key.startsWith(p.id + ">");
  return {
    run: run ? { k: run.k, owner: run.owner, at: run.list[run.i], i: run.i, n: run.list.length } : null,
    rings: Object.keys(S.rings).filter((key) => mineTo(key) && S.rings[key] > now && W.players[key.split(">")[1]])
      .map((key) => { const q = W.players[key.split(">")[1]]; return { id: q.id, until: S.rings[key], report: spyReport(q) }; }),
    caught: Object.fromEntries(Object.keys(S.caught).filter((key) => mineTo(key) && S.caught[key] > now).map((key) => [key.split(">")[1], S.caught[key]])),
    notes: (S.notes[p.id] || []).slice(-5),
  };
}
function spyStart(p, country) {
  const S = spies(), now = Date.now();
  if (!landsOf(p.id).length) return { ok: false, msg: "Found your empire first." };
  if (!COUNTRIES[country]) return { ok: false, msg: "Pick a country." };
  if (p.wonderRun) return { ok: false, msg: `Finish the ${WONDERS.get(p.wonderRun.key).name} first.` };
  const o = W.owner[country], q = W.players[o];
  if (!q) return { ok: false, msg: "Spies only go into land another player holds." };
  if (o === p.id) return { ok: false, msg: "That's your own land." };
  if (allied(p.id, o)) return { ok: false, msg: `${q.name} is your ally. Allies don't spy on each other.` };
  if (S.runs[p.id]) return { ok: false, msg: "Your other spy is still at work." };
  const key = spyKey(p.id, o);
  if ((S.rings[key] || 0) > now) return { ok: false, msg: `Your spy ring on ${q.name} has ${Math.ceil((S.rings[key] - now) / 1000)} s left.` };
  if ((S.caught[key] || 0) > now) return { ok: false, msg: `${q.name} caught your last spy. Try again in ${Math.ceil((S.caught[key] - now) / 1000)} s.` };
  if (p.gold < SPY.gold) return { ok: false, msg: `A spy costs ${SPY.gold} gold.` };
  for (const m of [S.rings, S.caught]) for (const k in m) if (m[k] <= now) delete m[k]; // tidy up old ones
  p.gold -= SPY.gold;
  const n = [...LAND[country]].filter((x) => !W.nuked[x]);
  const list = SPY.places(n, COAST[country], [...LAND[country]]);
  S.runs[p.id] = { k: country, owner: o, list: list.length ? list : [country], i: 0 };
  return { ok: true, msg: `Your spy is in ${q.name}'s land. Name each highlighted place around it. No hints: a wrong name gets the spy caught.` };
}
function spyName(p, answer) {
  const S = spies(), run = S.runs[p.id];
  if (!run) return { ok: false, msg: "No spy at work." };
  const q = W.players[run.owner];
  if (!q || W.owner[run.k] !== run.owner || allied(p.id, run.owner)) { delete S.runs[p.id]; return { ok: false, msg: "The land changed hands. Your spy came home." }; }
  const at = run.list[run.i], res = Answer.check(INDEX, answer, at);
  if (!res.ok) {
    delete S.runs[p.id];
    S.caught[spyKey(p.id, q.id)] = Date.now() + SPY.caughtWait * 1000;
    (S.notes[q.id] = S.notes[q.id] || []).push({ t: Date.now(), from: p.name, k: run.k });
    if (S.notes[q.id].length > 5) S.notes[q.id].shift();
    bumpMorale(p, "wrong");
    return { ok: false, caught: true, msg: `It was ${PLACES[at].name}. ${q.name} caught your spy and the ${SPY.gold} gold is lost. You can try again in ${SPY.caughtWait} s.`, grade: graded(at, res), reveal: PLACES[at].name, at };
  }
  run.i++;
  const typo = res.typo ? ` (Spelled ${PLACES[at].name}.)` : "";
  if (run.i < run.list.length) return { ok: true, msg: `${PLACES[at].name}. Right.${typo} ${run.list.length - run.i} to go.`, grade: graded(at, res), at };
  delete S.runs[p.id];
  S.rings[spyKey(p.id, q.id)] = Date.now() + SPY.ringSecs * 1000;
  delete S.caught[spyKey(p.id, q.id)];
  return { ok: true, ring: q.id, at, grade: graded(at, res),
    msg: `${PLACES[at].name}. Right.${typo} Your spy ring on ${q.name} is running for ${SPY.ringSecs / 60} minutes: click their land for the report. ${warOn() ? "Your armies fight 20% harder against them." : "Sieges on their land cost 20% less."}` };
}
Object.assign(moves, {
  spyStart(p, { country }) { return spyStart(p, country); },
  spyName(p, { answer }) { return spyName(p, answer); },
  spyStop(p) { delete spies().runs[p.id]; return { ok: true, msg: `Your spy came home. The ${SPY.gold} gold is spent.` }; },
});
// ---------- trading between players ----------
// An offer waits for the other player, like an alliance invite: gold, troops, supplies and at most one country each
// way. Nothing moves until it's accepted; then everything is checked again and moves at once, or nothing does.
// Offers live in W.trades (id -> offer) and are saved with the world. Answers come back to the sender as notes in
// p.tradeNews, which the page shows once. Countries are never named here: naming them is the game.
const TRADE_MS = FAST ? 30e3 : 2 * 60e3;   // an offer runs out after 2 minutes
const TRADE_OPEN_MAX = 3;                  // open offers one player can have out at once
const TRADE_NEWS_MS = 10 * 60e3;           // how long an answer waits for its sender to come back and see it
const TRADE_MAX = 1e7;
const TRADE_RES = ["gold", "troops", "supplies"];
const trades = () => W.trades || (W.trades = {});
const tradeTime = () => (TRADE_MS >= 120e3 ? `${TRADE_MS / 60e3} minutes` : `${TRADE_MS / 1000} seconds`);
const countryRegion = (k) => ((D.REGIONS || []).find((r) => r.key === (COUNTRIES[k] || {}).region) || {}).name || "the world";
// one side of an offer from the page: { gold, troops, supplies, country }, every amount a whole number from 0
function tradeSide(raw) {
  const r = raw && typeof raw === "object" ? raw : {}, s = {};
  for (const x of TRADE_RES) {
    if (r[x] == null || r[x] === "") continue;
    const v = typeof r[x] === "number" || typeof r[x] === "string" ? Number(r[x]) : NaN;
    if (!Number.isInteger(v) || v < 0 || v > TRADE_MAX) return { err: "Amounts have to be whole numbers, 0 or more." };
    if (v) s[x] = v;
  }
  if (r.country != null && r.country !== "") {
    if (typeof r.country !== "string" || !COUNTRIES[r.country]) return { err: "Pick a country on the map." };
    s.country = r.country;
  }
  return { s };
}
// "50 gold, 1 troop and a country in Europe"
function tradeWords(s) {
  const bits = TRADE_RES.filter((x) => s[x]).map((x) => `${s[x]} ${x === "troops" && s[x] === 1 ? "troop" : x}`);
  if (s.country) bits.push(`a country in ${countryRegion(s.country)}`);
  return !bits.length ? "nothing" : bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}`;
}
// "You gave 50 gold. You got a country in Europe." out: what this player hands over, inn: what they receive
function tradeTerms(out, inn, past) {
  const has = (s) => TRADE_RES.some((x) => s[x]) || !!s.country, [g, t] = past ? ["gave", "got"] : ["give", "get"];
  if (!has(inn)) return `You ${g} ${tradeWords(out)} as a gift.`;
  if (!has(out)) return past ? `You got ${tradeWords(inn)} as a gift.` : `You ${t} ${tradeWords(inn)} and give nothing for it.`;
  return `You ${g} ${tradeWords(out)}. You ${t} ${tradeWords(inn)}.`;
}
// why a player's country can't change hands right now (null if it can). A capital never can, and nothing can leave a
// fight: a siege, a battle, a revolt, or an army on its way there (it would land on the new owner)
function tradeLandWhy(pid, k) {
  if (!COUNTRIES[k] || W.owner[k] !== pid) return "has changed hands";
  const p = W.players[pid];
  if (p && p.home === k) return "is a capital, and capitals can't be traded";
  if (W.sieges[k]) return "is under siege";
  if (W.battles[k]) return "is fighting a battle";
  if (W.revolts[k]) return "is in revolt";
  if (Object.values(W.armies || {}).some((a) => a.to === k) || Object.values(W.clashes || {}).some((c) => c.armyA.to === k || c.armyB.to === k)) return "has an army on its way to it";
  return null;
}
// can p hand over side s? World War troops come out of the capital's garrison (all of it can go; its capital guard
// can't be traded). you: the message is for p. hidden: don't check p's supplies (they're private)
function tradePayWhy(p, s, you, hidden) {
  const who = you ? "You" : p.name, lacks = (n, x) => (you ? `You have only ${n} ${x}.` : hidden ? `${p.name} doesn't have ${s[x]} ${x}.` : `${p.name} doesn't have the ${s[x]} ${x} in the offer any more.`);
  if ((s.gold || 0) > Math.floor(p.gold)) return lacks(Math.floor(p.gold), "gold");
  if (!hidden && (s.supplies || 0) > Math.floor(p.supplies)) return lacks(Math.floor(p.supplies), "supplies");
  if (!s.troops) return null;
  if (!warOn()) return s.troops > Math.floor(p.troops) ? lacks(Math.floor(p.troops), "troops") : null;
  const h = p.home;
  if (!h || W.owner[h] !== p.id) return you ? "In World War traded troops leave from your capital, and you don't hold one." : `${p.name} has no capital to send troops from.`;
  if (W.battles[h]) return `${who === "You" ? "Your" : `${p.name}'s`} capital is fighting a battle. Its troops can't leave.`;
  const g = Math.floor(W.garrison[h] || 0);
  if (s.troops > g) return you ? `In World War traded troops leave from your capital, which has ${g} besides its capital guard. The guard can't be traded.` : `${p.name}'s capital can't spare ${s.troops} troops${hidden ? "" : " any more"}.`;
  return null;
}
function tradeTakeWhy(p, s, you) { // World War troops arrive in the receiver's capital
  if (!s.troops || !warOn()) return null;
  const h = p.home;
  if (!h || W.owner[h] !== p.id) return you ? "In World War traded troops arrive in your capital, and you don't hold one." : `${p.name} has no capital for the troops to arrive in.`;
  if (W.battles[h]) return you ? "Your capital is fighting a battle. Troops can't arrive there now." : `${p.name}'s capital is fighting a battle.`;
  return null;
}
// everything an offer needs, checked when it's made and again when it's accepted; worded for `viewer`
function tradeWhy(o, viewer, offering) {
  const a = W.players[o.from], b = W.players[o.to], now = Date.now();
  if (!a || !b) return "That player has left the world.";
  if (!offering && o.until <= now) return "That offer has run out.";
  for (const p of [a, b]) {
    const me = p.id === viewer;
    if (!landsOf(p.id).length) return me ? "You need an empire to trade. Found one first." : `${p.name} holds no land right now.`;
    // a new empire's protection: nobody can park land in it, and a fresh start can't be handed on again and again
    const left = Math.ceil(((p.shieldUntil || 0) - now) / 60e3);
    if (left > 0) return me ? `You're protected as a new empire for ${left} more min. You can trade once that ends.` : `${p.name} is new here and protected for ${left} more min. You can trade with them once that ends.`;
  }
  for (const [s, what] of [[o.give, "offered"], [o.ask, "asked for"]]) {
    const holder = s === o.give ? a : b;
    if (offering && s.country && W.owner[s.country] !== holder.id) return `That country isn't ${holder.id === viewer ? "yours" : `${holder.name}'s`}.`;
    const why = s.country && tradeLandWhy(holder.id, s.country);
    if (why) return `The country ${a.id === viewer ? "you" : a.name} ${what} ${why}.`;
  }
  return tradePayWhy(a, o.give, a.id === viewer) || tradePayWhy(b, o.ask, b.id === viewer, offering) ||
    tradeTakeWhy(b, o.give, b.id === viewer) || tradeTakeWhy(a, o.ask, a.id === viewer);
}
function tradeNote(p, text, keys) {
  if (!p) return;
  const t = Date.now();
  p.tradeNews = [...(p.tradeNews || []).filter((n) => t - n.t < TRADE_NEWS_MS), { id: crypto.randomBytes(3).toString("hex"), t, text, keys: keys || [] }].slice(-6);
}
// move one side from one player to the other. Countries keep their garrison and buildings; their people start no
// happier than on land you've just settled (E.happyStart), and an unhappy country stays as unhappy as it was
function tradeMove(from, to, s) {
  for (const x of ["gold", "supplies"]) if (s[x]) { from[x] -= s[x]; to[x] += s[x]; }
  if (s.troops) {
    if (warOn()) { W.garrison[from.home] -= s.troops; W.garrison[to.home] = (W.garrison[to.home] || 0) + s.troops; }
    else { from.troops -= s.troops; to.troops += s.troops; }
  }
  if (s.country) {
    const k = s.country;
    setOwner(k, to.id);
    W.happy[k] = Math.min(happyOf(k), E.happyStart);
    delete W.revolts[k]; delete W.sieges[k];
    // W.changed is left alone on purpose: a trade never makes a country safe from attack for a while
  }
}
Object.assign(moves, {
  tradeOffer(p, { player, give, ask }) {
    const t = W.players[player];
    if (!t) return { ok: false, msg: "Pick a player to trade with." };
    if (t.id === p.id) return { ok: false, msg: "You can't trade with yourself." };
    const g = tradeSide(give), k = tradeSide(ask);
    if (g.err || k.err) return { ok: false, msg: g.err || k.err };
    if (!Object.keys(g.s).length && !Object.keys(k.s).length) return { ok: false, msg: "The offer is empty. Put something in it." };
    const open = Object.values(trades());
    if (open.some((o) => pairKey(o.from, o.to) === pairKey(p.id, t.id))) return { ok: false, msg: `There's already an open offer between you and ${t.name}. Wait for the answer, or cancel yours.` };
    if (open.filter((o) => o.from === p.id).length >= TRADE_OPEN_MAX) return { ok: false, msg: `You have ${TRADE_OPEN_MAX} offers waiting already. Cancel one or wait for answers.` };
    const now = Date.now(), o = { id: crypto.randomBytes(4).toString("hex"), from: p.id, to: t.id, give: g.s, ask: k.s, made: now, until: now + TRADE_MS };
    const why = tradeWhy(o, p.id, true);
    if (why) return { ok: false, msg: why };
    trades()[o.id] = o;
    return { ok: true, msg: `Offer sent to ${t.name}. ${tradeTerms(o.give, o.ask)} It lasts ${tradeTime()}.${online(t.id) ? "" : ` ${t.name} is offline, so it may run out.`}` };
  },
  tradeAccept(p, { id }) {
    const o = trades()[id];
    if (!o || o.to !== p.id) return { ok: false, msg: "That offer is gone." };
    const a = W.players[o.from];
    const why = tradeWhy(o, p.id);
    if (why) {
      if (!a || o.until <= Date.now()) return { ok: false, msg: why }; // the clock clears it and tells the sender
      if (!o.warned) { o.warned = true; tradeNote(a, `${p.name} tried to accept your trade, but it couldn't go through: ${tradeWhy(o, a.id)}`); }
      return { ok: false, msg: `${why} The trade didn't happen. The offer stays open until it runs out, or you can decline it.` };
    }
    delete trades()[id];
    tradeMove(a, p, o.give);
    tradeMove(p, a, o.ask);
    log(`${a.name} and ${p.name} made a trade.`);
    const keys = [o.give.country, o.ask.country].filter(Boolean);
    tradeNote(a, `${p.name} accepted your trade. ${tradeTerms(o.give, o.ask, true)}`, keys);
    return { ok: true, msg: `Trade done with ${a.name}. ${tradeTerms(o.ask, o.give, true)}`, keys };
  },
  tradeDecline(p, { id }) {
    const o = trades()[id];
    if (!o || o.to !== p.id) return { ok: false, msg: "That offer is gone." };
    delete trades()[id];
    const a = W.players[o.from];
    tradeNote(a, `${p.name} declined your trade offer (you'd have given ${tradeWords(o.give)} for ${tradeWords(o.ask)}).`);
    return { ok: true, msg: `Declined ${a ? a.name : "their"}'s offer.` };
  },
  tradeCancel(p, { id }) {
    const o = trades()[id];
    if (!o || o.from !== p.id) return { ok: false, msg: "That offer is gone." };
    delete trades()[id];
    const b = W.players[o.to];
    tradeNote(b, `${p.name} withdrew their trade offer.`);
    return { ok: true, msg: `Offer to ${b ? b.name : "them"} cancelled.` };
  },
});
// offers run out (the clock stops while the host has paused the world); offers to or from someone who left go too
setInterval(() => {
  if (W.admin.paused || !W.trades) return;
  const now = Date.now();
  let changed = false;
  for (const o of Object.values(W.trades)) {
    const a = W.players[o.from], b = W.players[o.to];
    if (a && b && o.until > now) continue;
    delete W.trades[o.id];
    changed = true;
    if (a) tradeNote(a, b ? `Your trade offer to ${b.name} ran out. Nobody answered it.` : "Your trade offer was dropped: the other player has left the world.");
  }
  if (changed) { broadcastSoon(); save(); }
}, 1000);
// the offers a player is part of, and the answers waiting for them (in privateState)
function tradeView(pid) {
  const p = W.players[pid], now = Date.now();
  const name = (id) => (W.players[id] || {}).name || "?";
  return {
    trades: Object.values(W.trades || {}).filter((o) => o.from === pid || o.to === pid)
      .map((o) => ({ id: o.id, from: o.from, to: o.to, fromName: name(o.from), toName: name(o.to), give: o.give, ask: o.ask, until: o.until })),
    tradeNews: (p.tradeNews || []).filter((n) => now - n.t < TRADE_NEWS_MS),
    tradeMax: TRADE_OPEN_MAX, tradeMs: TRADE_MS,
  };
}

// ---------- clock ----------
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  if (W.admin.paused) { broadcast(); return; } // the host stopped the clock: no income, no timers
  W.calSecs = calSecs() + dt; // the calendar (World War shows it)
  if (warOn()) { if (cutDirty) cutUpdate(); occTick(); } // occupation, partisans, cut-off land (src/data/occupation.js)
  if (warOn()) buildTick(dt); // constructions
  for (const p of Object.values(W.players)) {
    if (!landsOf(p.id).length) continue;
    const r = rates(p.id), on = online(p.id), f = on ? 1 : R.offlineIncome;
    p.gold = Math.min(R.goldCap, p.gold + r.gold * dt * f);
    if (!warOn()) p.troops = Math.min(R.troopCap, p.troops + r.troops * dt * f);
    else for (const k of landsOf(p.id)) if (warTraining(k)) W.garrison[k] = Math.min(warCap(k), (W.garrison[k] || 0) + warGrowth(k) * dt * f);
    if (warOn()) { // the capital guard: down to its new size at once when land is lost, refilling toward it otherwise
      const c = guardCap(p), cur = Math.min(c, W.guard[p.id] ?? c);
      W.guard[p.id] = W.battles[p.home] ? cur : Math.min(c, cur + (c / E.guardRefillSecs) * dt);
    }
    p.supplies = Math.max(0, Math.min(E.supplyCap, p.supplies + r.supplies * dt * f));
    p.morale = E.clampMorale(p.morale + Math.sign(E.moraleRest - p.morale) * Math.min(Math.abs(E.moraleRest - p.morale), E.moraleDrift * dt));
    if (on) { // moods only move while you're here to see them
      const short = p.supplies <= 0 && r.supplies < 0, over = overBy(p.id), hops = hopsFrom(p.home), lift = wfx(p.id).happy;
      let revolting = Object.values(W.revolts).some((v) => v.owner === p.id);
      for (const k of landsOf(p.id)) {
        const t = Math.min(100, E.target({ plaza: lvOf(k, "plaza"), hops: p.home ? E.hopsOf(hops, k) : 6, over, short }) + lift);
        const h = happyOf(k);
        W.happy[k] = h + Math.sign(t - h) * Math.min(Math.abs(t - h), E.happyDrift * dt);
        if (!revolting && !W.admin.noRebels && k !== p.home && W.happy[k] < E.revoltBelow && !W.sieges[k] && !W.battles[k] && (W.revoltCool[k] || 0) < now) {
          W.revolts[k] = { country: k, owner: p.id, started: now, ends: now + E.revoltMs, tries: 0, cause: "Its people are too unhappy." };
          revolting = true;
        }
      }
      // periodic rebellions: the bigger and sadder the empire, the more often
      const lands = landsOf(p.id);
      if (!p.nextRebel || p.nextRebel < now - 5 * E.rebelCheckMs) p.nextRebel = now + E.rebelCheckMs * (0.5 + Math.random());
      if (now >= p.nextRebel) {
        p.nextRebel = now + E.rebelCheckMs * (0.7 + 0.6 * Math.random());
        const unhappy = lands.filter((k) => happyOf(k) < 40).length / Math.max(1, lands.length);
        const chance = E.rebelChance({ lands: lands.length, over, unhappy, morale: p.morale });
        const pool = lands.filter((k) => k !== p.home && !W.sieges[k] && !W.battles[k] && !W.revolts[k] && (W.revoltCool[k] || 0) < now);
        if (!revolting && !W.admin.noRebels && lands.length >= E.rebelMinLands && pool.length && Math.random() < chance) {
          // the unhappiest, furthest land is most likely to go
          const wts = pool.map((k) => (101 - happyOf(k)) * (1 + E.hopsOf(hops, k) / 3));
          let x = Math.random() * wts.reduce((a, b) => a + b, 0), i = 0;
          while (x > wts[i] && i < pool.length - 1) x -= wts[i++];
          const why = over ? "You hold more land than your government can run." : p.morale < 40 ? "Your army's morale is low." : "Its people are unhappy.";
          W.revolts[pool[i]] = { country: pool[i], owner: p.id, started: now, ends: now + E.revoltMs, tries: 0, cause: why, rebellion: true };
        }
      }
    }
    const offices = landsOf(p.id).reduce((a, k) => a + lvOf(k, "office"), 0); // a level 3 office counts 3 times
    if (offices && p.hints < R.hintMax) {
      p.hintClock = (p.hintClock || 0) + dt * offices * f;
      if (p.hintClock >= R.officeEverySec) { p.hintClock -= R.officeEverySec; p.hints++; }
    }
    const lib = wfx(p.id).hintEvery; // the Great Library
    if (lib && p.hints < R.hintMax) {
      p.libClock = (p.libClock || 0) + dt * f;
      if (p.libClock >= lib) { p.libClock -= lib; p.hints++; }
    }
  }
  wonderTick(now);
  if (warOn()) disTick(dt); else if (W.disasters) W.disasters = null; // natural disasters are a World War rule
  if (warOn() && !W.admin.noEvents) { asteroidTick(dt); creatureTick(dt); contactTick(dt); } // the rare events
  for (const s of Object.values(W.sieges)) {
    if (now < s.ends) continue;
    delete W.sieges[s.country];
    if (W.owner[s.country] !== s.defender) continue;
    const a = W.players[s.attacker], d = W.players[s.defender];
    setOwner(s.country, s.attacker);
    W.garrison[s.country] = Math.max(3, Math.floor(s.cost * 0.3));
    W.happy[s.country] = E.happyConquered;
    delete W.revolts[s.country];
    bumpMorale(a, "siegeWon"); bumpMorale(d, "lost");
    if (W.fac[s.country]) delete W.fac[s.country].fort; // the walls don't change sides
    W.changed[s.country] = now;
    if (a) a.stats.taken++;
    if (d && d.home === s.country) capitalFell(d, s.country, now, a);
    if (a && d) log(`${a.name} took a country from ${d.name}.`);
    if (d && !landsOf(d.id).length) { log(`${d.name}'s empire has fallen.`); d.home = null; }
  }
  for (const v of Object.values(W.revolts)) {
    if (W.owner[v.country] !== v.owner) { delete W.revolts[v.country]; continue; }
    if (now < v.ends) continue;
    delete W.revolts[v.country];
    const p = W.players[v.owner];
    dropOwner(v.country); delete W.garrison[v.country]; delete W.fac[v.country]; delete W.happy[v.country]; delete W.festCool[v.country];
    W.changed[v.country] = now;
    bumpMorale(p, "revoltLost");
    if (p) log(v.rebellion ? `A rebellion in land held by ${p.name} succeeded. It's free land now.` : `Unhappy people in land held by ${p.name} rose up and broke away.`);
  }
  const claimed = Object.keys(W.owner).length;
  if (claimed < endAt()) W.doomHold = false; // an admin "cancel" lasts until claims drop below the line
  if (!W.doom && !W.doomHold && claimed >= endAt()) {
    W.doom = { started: now, ends: now + R.endWarnMs };
    log(`${claimed} of ${TOTAL} countries are claimed. Nuclear war in ${Math.round(R.endWarnMs / 1000)} seconds.`);
  }
  if (W.doom && now >= W.doom.ends) endSimulation(now);
  broadcast();
  save();
}, 1000);

// ---------- live updates ----------
const playerRow = (p, fog) => ({ // fog: troops rounded (WAR.rough), for the shared update in World War
  id: p.id, name: p.name, color: p.color, gold: Math.floor(p.gold), troops: fog ? WAR.rough(troopsOf(p)) : Math.floor(troopsOf(p)), hints: p.hints,
  lands: landsOf(p.id).length, home: p.home, online: online(p.id), shieldUntil: p.shieldUntil || 0,
  wins: p.wins || 0, ally: (allianceOf(p.id) || {}).id || null,
});
// with a big crowd, the shared update lists only the players the map and lists need
// (landholders, alliance members, and some online players); everyone gets their own row privately
const LIST_ALL = 40, LIST_EXTRA = 20;
function listedPlayers() {
  const all = Object.values(W.players);
  if (all.length <= LIST_ALL) return all;
  const inAlliance = new Set(Object.values(W.alliances).flatMap((a) => a.members));
  const keep = all.filter((p) => landsOf(p.id).length || inAlliance.has(p.id));
  const extra = all.filter((p) => !keep.includes(p) && online(p.id)).sort((a, b) => (b.wins || 0) - (a.wins || 0)).slice(0, LIST_EXTRA);
  return keep.concat(extra);
}
// ---------- fog of war (World War) ----------
// The shared update (pub) carries enemy troop numbers rounded the way solo scouts see them (WAR.rough: "about 300").
// Each player's own update carries the exact numbers they may see, in me.seen (the page puts them over pub's):
//   garrison: their own and their allies' countries, every country next to one of theirs by land or across a sea they've
//     charted from one of their Ports, and every country of an owner their spy ring is on (unclaimed land included)
//   armies: their own, their allies' and a spied owner's;  battles: the ones they or an ally fight in, or on land in
//   `garrison`;  clashes: their own and their allies';  troops: the empire totals of themselves, allies, spied owners
// The capital guard stays public (pub.guards): it's a fixed formula of land held.
const fogOn = () => warOn();
const rough = (n) => WAR.rough(n);
// the lookups every player's me.seen needs, worked out once per update
function fogCx() {
  const cx = { armies: new Map(), battles: new Map(), clashes: new Map(), rings: new Map() }, now = Date.now();
  const add = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const a of Object.values(W.armies)) add(cx.armies, a.owner, a);
  for (const b of Object.values(W.battles)) { add(cx.battles, b.att, b); if (b.def) add(cx.battles, b.def, b); }
  for (const c of Object.values(W.clashes)) { add(cx.clashes, c.att, c); add(cx.clashes, c.def, c); }
  const R = spies().rings;
  for (const key in R) if (R[key] > now) { const [a, o] = key.split(">"); if (W.players[o]) add(cx.rings, a, o); }
  return cx;
}
const battleSeen = (b) => [Math.round(b.a * 10) / 10, Math.round(b.d * 10) / 10, b.aStart, b.dStart];
function seenBy(pid, cx) {
  const al = allianceOf(pid), friends = al ? al.members.filter((m) => W.players[m]) : [pid], rings = cx.rings.get(pid) || [];
  const ks = new Set(), ch = W.charted[pid] || [];
  for (const f of friends) for (const k of landsOf(f)) ks.add(k);
  for (const k of landsOf(pid)) {
    for (const n of LAND[k] || []) ks.add(n);
    if (lvOf(k, "port")) for (const w of COAST[k] || []) if (ch.includes(w) && WATERS[w]) for (const c of WATERS[w].coasts) ks.add(c);
  }
  for (const o of rings) for (const k of landsOf(o)) ks.add(k);
  const out = { garrison: {}, armies: {}, battles: {}, clashes: {}, troops: {} };
  for (const k of ks) if (COUNTRIES[k] && !W.nuked[k]) out.garrison[k] = Math.floor(W.owner[k] ? W.garrison[k] || 0 : W.garrison[k] ?? neutralOf(k));
  for (const o of [...friends, ...rings]) {
    for (const a of cx.armies.get(o) || []) out.armies[a.id] = Math.round(a.n);
    out.troops[o] = Math.floor(troopsOf(W.players[o]));
  }
  for (const f of friends) {
    for (const b of cx.battles.get(f) || []) out.battles[b.country] = battleSeen(b);
    for (const c of cx.clashes.get(f) || []) out.clashes[c.id] = [Math.round(c.a * 10) / 10, Math.round(c.d * 10) / 10, c.aStart, c.dStart];
  }
  for (const k of ks) if (W.battles[k] && !out.battles[k]) out.battles[k] = battleSeen(W.battles[k]);
  return out;
}
function publicState() {
  const now = Date.now();
  const all = Object.values(W.players);
  const fog = fogOn(), fg = fog ? rough : (n) => n; // World War: enemy numbers go out rounded; me.seen has the exact ones
  return {
    now,
    players: listedPlayers().map((p) => playerRow(p, fog)),
    playerCount: all.length, onlineCount: all.filter((p) => online(p.id)).length,
    happy: Object.fromEntries(Object.keys(W.owner).map((k) => [k, Math.round(happyOf(k))])),
    revolts: Object.values(W.revolts),
    alliances: Object.values(W.alliances).map((a) => ({ id: a.id, name: a.name, leader: a.leader, members: a.members, lands: allianceLands(a) })),
    allyMax: ALLY_MAX, paused: !!W.admin.paused, peaceUntil: W.admin.peaceUntil || 0,
    sim: W.sim, doom: W.doom, lastEnd: W.lastEnd, endAt: endAt(), total: TOTAL, map: MAP,
    owner: W.owner, garrison: Object.fromEntries(Object.entries(W.garrison).map(([k, g]) => [k, fg(Math.floor(g))])), fac: W.fac, charted: W.charted,
    sieges: Object.values(W.sieges), changed: W.changed, log: W.log.slice(-8), nuked: Object.keys(W.nuked),
    wonders: Object.fromEntries(Object.entries(W.wonders || {}).map(([key, w]) => [key, w.gone ? { gone: true } : { at: w.at }])),
    wonderBusy: WONDERS.list.filter((w) => wonderBusy(w.key)).map((w) => w.key), // challenges under way
    disasters: disPublic(), // struck countries, for the map marks (never named: the marks are only places)
    events: eventsPublic(), scenes: W.scenes || [], // the sea creature, First Contact, and cutscene cues
    costs: Object.fromEntries(Object.keys(W.owner).map((k) => [k, fg(attackCost(k))])), // it counts the garrison
    guards: Object.fromEntries(Object.values(W.players).filter((q) => guardCap(q)).map((q) => [q.home, [Math.floor(guardOf(q)), guardCap(q)]])), // capital -> [guard now, full size]
    rules: { siegeMs: R.siegeMs, siegeMin: R.siegeMin, siegeMax: R.siegeMax, recaptureMs: R.recaptureMs, shieldMs: R.shieldMs, endWarnMs: R.endWarnMs },
    calSecs: Math.floor(calSecs()), // the calendar: game seconds since this simulation began (src/data/calendar.js)
    // World War: times in seconds on the server's clock (now / 1000)
    ...(warOn() ? {
      war: true, fog: true, // numbers rounded (fog of war, above)
      // constructions: country -> { type, to, left, total, rate (its speed there now), owner }
      builds: Object.fromEntries(Object.entries(W.builds || {}).map(([k, b]) => [k, { type: b.type, to: b.to, left: Math.round(b.left * 10) / 10, total: b.total, rate: buildRate(k), owner: b.owner, cost: b.cost }])),
      armies: Object.values(W.armies).map((a) => ({ id: a.id, owner: a.owner, n: rough(a.n), via: a.via, path: a.path, dep: a.dep, arr: a.arr, from: a.from, to: a.to, ...(a.back ? { back: true } : {}), ...(a.retreat ? { retreat: true } : {}) })),
      clashes: Object.values(W.clashes).map((c) => ({ ...WAR.clashView(c), a: rough(c.a), d: rough(c.d), aStart: rough(c.aStart), dStart: rough(c.dStart) })),
      battles: Object.values(W.battles).map((b) => ({
        country: b.country, att: b.att, def: b.def, a: rough(b.a), d: rough(b.d), aStart: rough(b.aStart), dStart: rough(b.dStart),
        aRally: b.aRally, dRally: b.dRally, aTries: b.aTries || 0, dTries: b.dTries || 0, start: b.start, fort: b.fort, ...(b.winter ? { winter: true } : {}), ...(b.g ? { g: Math.round(b.g * 10) / 10 } : {}),
        aPlan: b.aPlan || 1, planBonus: PLANS.mult(b, false), noRally: b.noRally || 0, // battle plans (src/data/plans.js)
        ...(b.landUntil ? { landVia: b.landVia, landMult: b.landMult, landUntil: b.landUntil } : {}), // a hard landing (src/data/terrain.js)
      })),
      // occupation and cut-off land, public: country -> { o: owner, m: share it makes now, left: seconds to settle, min: troops
      // the partisans want }, and country -> owner (src/data/occupation.js)
      occ: occPublic(), cut: Object.fromEntries(Object.keys(W.cut).filter(cutOff).map((k) => [k, W.cut[k].o])),
      // supply lines, public so anyone can raid them; cut: "enemy" or "raid" while it's cut
      lines: Object.entries(lineMap()).filter(([, l]) => l.base).map(([id, l]) => ({ id, owner: l.owner, to: l.to, path: l.path, cut: l.cut || null })),
    } : {}),
  };
}
function privateState(pid, cx) {
  const p = W.players[pid];
  if (!p) return null;
  return {
    id: p.id, self: playerRow(p), claimCost: claimCost(pid), chartCost: chartCost(pid),
    fat: fatScale() ? p.fat || 0 : 0, fatAt: p.fatAt || 0, restUntil: fatScale() ? p.restUntil || 0 : 0, fatigueOn: fatScale() > 0,
    rates: rates(pid), supplies: Math.floor(p.supplies), supplyRate: rates(pid).supplies, morale: Math.round(p.morale), costMult: E.costMult(p.morale),
    adminCap: adminCap(pid), claimSupplies: [E.claimSupplies(landsOf(pid).length, false), E.claimSupplies(landsOf(pid).length, true)],
    festCost: E.festivalCost(landsOf(pid).length),
    wonders: wondersOf(pid), // the wonders they hold (their bonuses are already in rates, chartCost and research)
    wonderRun: p.wonderRun ? { key: p.wonderRun.key, at: p.wonderRun.at, now: p.wonderRun.order[p.wonderRun.i], i: p.wonderRun.i, total: p.wonderRun.order.length } : null,
    wonderCd: Object.fromEntries(Object.entries(p.wonderCd || {}).filter(([, t]) => t > Date.now())),
    festCool: Object.fromEntries(landsOf(pid).filter((k) => (W.festCool[k] || 0) > Date.now()).map((k) => [k, W.festCool[k]])),
    invites: Object.entries(W.invites[pid] || {}).filter(([aid, v]) => v.until > Date.now() && W.alliances[aid])
      .map(([aid, v]) => ({ id: aid, name: W.alliances[aid].name, from: (W.players[v.from] || {}).name || "?" })),
    truces: Object.fromEntries(Object.entries(W.truces).filter(([key, until]) => until > Date.now() && key.split(":").includes(pid))
      .map(([key, until]) => [key.split(":").find((o) => o !== pid) || pid, until])),
    facCost: Object.fromEntries(Object.keys(FAC).map((t) => [t, facCost(pid, t)])), // new buildings
    upCost: Object.fromEntries(landsOf(pid).filter((k) => W.fac[k]).map((k) => [k, Object.fromEntries(Object.keys(W.fac[k]).filter((t) => FAC[t] && lvOf(k, t)).map((t) => [t, facCost(pid, t, k)]))])), // next levels
    cooldown: Object.fromEntries(Object.keys(cooldown).filter((k) => k.startsWith(pid + ":") && cooldown[k] > Date.now()).map((k) => [k.split(":")[1], cooldown[k]])),
    ...tradeView(pid), // trade offers I'm part of, and answers to mine
    // World War: what each of my countries trains a second, and up to how many
    spy: spyView(p), // spy rings, the spy at work, spies caught in my land (src/data/spies.js)
    disasters: disPrivate(p), // natural disasters on my land: naming, damage, repair
    occNews: (p.occNews || []).filter((n) => Date.now() - n.t < 60e3), // uprisings on my land (src/data/occupation.js)
    ...(warOn() ? { seen: seenBy(pid, cx || fogCx()), tech: techView(p), plans: planView(p), war: { armyMax: ARMY_MAX, cap: Object.fromEntries(landsOf(pid).map((k) => [k, warCap(k)])), grow: Object.fromEntries(landsOf(pid).map((k) => [k, warTraining(k) ? warGrowth(k) : 0])) } } : {}),
  };
}
// each stream is gzipped when the browser allows it; the shared part is turned into text once per update
function out(res, text) {
  if (res.gz) { res.gz.write(text); res.gz.flush(zlib.constants.Z_SYNC_FLUSH); } else res.write(text);
}
function send(res, obj) { out(res, `data: ${JSON.stringify(obj)}\n\n`); }
let lastBroadcast = 0;
function broadcast() {
  lastBroadcast = Date.now();
  const pub = JSON.stringify(publicState()), cx = warOn() ? fogCx() : null;
  for (const [pid, set] of streams) {
    if (!set.size) continue;
    const text = `data: {"pub":${pub},"me":${JSON.stringify(privateState(pid, cx))}}\n\n`;
    for (const res of set) out(res, text);
  }
  if (anon.size) { const text = `data: {"pub":${pub},"me":null}\n\n`; for (const res of anon) out(res, text); }
}
// at most 5 updates a second however busy the world is
let pending = null;
function broadcastSoon() {
  if (pending) return;
  pending = setTimeout(() => { pending = null; broadcast(); }, Math.max(60, 200 - (Date.now() - lastBroadcast)));
}

// ---------- http ----------
const tokenIndex = new Map();
const byToken = (tok) => {
  if (!tok) return undefined;
  let p = tokenIndex.get(tok);
  if (p && W.players[p.id] === p && p.token === tok) return p;
  p = Object.values(W.players).find((x) => x.token === tok);
  if (p) tokenIndex.set(tok, p); else tokenIndex.delete(tok);
  return p;
};
const lastMove = new Map();
function body(req) {
  return new Promise((ok, bad) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > 4096) { bad(new Error("too big")); req.destroy(); } });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
function json(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}
function cleanName(n) {
  return String(n || "").replace(/[^\p{L}\p{N} _.'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      return fs.createReadStream(PAGE).pipe(res);
    }
    // the Vault's video guides (docs/media), with byte ranges so browsers can seek
    const media = req.method === "GET" && url.pathname.match(/^\/media\/([\w-]+\.(mp4|jpg))$/);
    if (media) {
      const file = path.join(ROOT, "docs", "media", media[1]);
      let size;
      try { size = fs.statSync(file).size; } catch { res.writeHead(404); return res.end(); }
      const type = media[2] === "mp4" ? "video/mp4" : "image/jpeg";
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
      if (range && (range[1] || range[2])) {
        const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
        if (start >= size || start > end) { res.writeHead(416, { "content-range": `bytes */${size}` }); return res.end(); }
        res.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
      res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": size });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method === "GET" && url.pathname === "/api/hello") {
      return json(res, 200, { ok: true, map: MAP, war: warOn(), players: Object.keys(W.players).length, online: [...streams.values()].filter((s) => s.size).length, lastReplay: W.lastReplay ? W.lastReplay.sim : 0 });
    }
    // the replay of the last finished simulation, or with ?live=1 the current one so far (never in the stream: it's big)
    if (req.method === "GET" && url.pathname === "/api/replay") {
      const live = url.searchParams.get("live") === "1";
      if (live && W.replay) replayNames(W.replay);
      const rp = live ? W.replay && { ...W.replay, t1: Date.now() } : W.lastReplay;
      if (!rp) return json(res, 200, { ok: false, msg: "No simulation has finished on this server yet." });
      const text = JSON.stringify({ ok: true, live, map: MAP, replay: rp });
      if (!/\bgzip\b/.test(req.headers["accept-encoding"] || "")) { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); return res.end(text); }
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "content-encoding": "gzip" });
      return res.end(zlib.gzipSync(text, { level: 4 }));
    }
    if (req.method === "GET" && url.pathname === "/api/stream") {
      const p = byToken(url.searchParams.get("token"));
      const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", ...(gzip ? { "content-encoding": "gzip" } : {}) });
      if (gzip) { res.gz = zlib.createGzip({ level: 4, memLevel: 7 }); res.gz.pipe(res); }
      out(res, "retry: 2000\n\n");
      const set = p ? (streams.get(p.id) || streams.set(p.id, new Set()).get(p.id)) : anon;
      set.add(res);
      const ping = setInterval(() => out(res, ": ping\n\n"), 20e3);
      req.on("close", () => { clearInterval(ping); set.delete(res); if (res.gz) res.gz.destroy(); broadcastSoon(); });
      send(res, { pub: publicState(), me: p ? privateState(p.id) : null });
      if (p) broadcastSoon();
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/join") {
      const b = await body(req);
      const existing = byToken(b.token);
      if (existing) return json(res, 200, { ok: true, id: existing.id, token: existing.token, name: existing.name });
      const name = cleanName(b.name);
      if (name.length < 2) return json(res, 400, { ok: false, msg: "Pick a name, 2 to 16 letters." });
      if (Object.values(W.players).some((p) => p.name.toLowerCase() === name.toLowerCase())) return json(res, 409, { ok: false, msg: "Someone already has that name." });
      // no player limit; just stop one device from creating players in a tight loop
      const ip = req.socket.remoteAddress || "?";
      if (!FAST && Date.now() - (lastJoin.get(ip) || 0) < 1500) return json(res, 429, { ok: false, msg: "One moment, then try again." });
      lastJoin.set(ip, Date.now());
      const used = new Set(Object.values(W.players).map((p) => p.color));
      const color = R.palette.find((c) => !used.has(c)) || extraColor(used);
      const p = {
        id: crypto.randomBytes(5).toString("hex"), token: crypto.randomBytes(18).toString("hex"), name, color,
        gold: R.startGold, troops: R.startTroops, supplies: E.startSupplies, morale: E.moraleStart, hints: 1, hintClock: 0, home: null, shieldUntil: 0, joined: Date.now(),
        stats: { claimed: 0, taken: 0, defended: 0 },
      };
      W.players[p.id] = p;
      log(`${name} joined.`);
      save(); broadcastSoon();
      return json(res, 200, { ok: true, id: p.id, token: p.token, name });
    }
    if (req.method === "POST" && url.pathname === "/api/move") {
      const b = await body(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, msg: "Unknown player. Join again." });
      const now = Date.now();
      if (now - (lastMove.get(p.id) || 0) < 120) return json(res, 429, { ok: false, msg: "Slow down a little." });
      lastMove.set(p.id, now);
      const fn = moves[b.type];
      if (!fn) return json(res, 400, { ok: false, msg: "Unknown move." });
      if (W.admin.paused) return json(res, 200, { ok: false, msg: "The host has paused the world. Wait for them to resume." });
      const out = fn(p, b);
      save(); broadcastSoon();
      return json(res, 200, out);
    }
    res.writeHead(404); res.end("not found");
  } catch (e) {
    json(res, 400, { ok: false, msg: "Bad request." });
  }
});

setMap(W.map);
// the rules: World War unless the host chose Classic. --war / --classic pick them; a new world starts with World War,
// and a save from before World War was the default (no "war" setting at all) switches it on; "war off" is kept.
{
  const warArg = process.argv.includes("--war"), classicArg = process.argv.includes("--classic");
  if (warArg && classicArg) { console.error("Pick one: --war or --classic."); process.exit(1); }
  if (warArg) { if (!warOn()) warStart(); }
  else if (classicArg) { if (warOn()) warEnd(); W.admin.war = false; }
  else if (!loaded) W.admin.war = true;
  else if (!("war" in W.admin)) { warStart(); console.log("This save never chose its rules, so it now plays World War (the default). Type \"war off\" for Classic."); }
  save();
}
// No host: Node listens on both IPv4 and IPv6, so "localhost" works in browsers that try ::1 first.
server.listen(PORT, () => {
  // bridge/vmnet/utun adapters belong to VMs and VPNs, not the Wi-Fi classmates are on.
  const addrs = Object.entries(os.networkInterfaces()).filter(([n]) => !/^(bridge|vmnet|utun|awdl|llw|docker|veth|vEthernet)/i.test(n))
    .flatMap(([, l]) => l).filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a.address);
  console.log(`Name & Claim world is running.`);
  console.log(`  You:      http://localhost:${PORT}   (or http://127.0.0.1:${PORT})`);
  for (const a of addrs) console.log(`  Friends:  http://${a}:${PORT}   (same Wi-Fi)`);
  console.log(`  Rules:    ${warOn() ? `World War (type "war off", or start with --classic, for Classic rules)` : `Classic (type "war on", or start with --war, for World War)`}`);
  console.log(`  Map:      ${MAP === "full" ? `the entire world, ${TOTAL} countries (type "map study" for the 76 on the study list)` : `the study list, ${TOTAL} countries (type "map full" for the entire world)`}`);
  console.log(`  Simulation ${String(W.sim).padStart(2, "0")}, ${endAt()} of ${TOTAL} claimed ends it. Players saved: ${Object.keys(W.players).length}. Ctrl+C to stop; the world is kept in ${path.relative(process.cwd(), SAVE).startsWith("..") ? SAVE : path.relative(process.cwd(), SAVE)}.`);
});


// ---------- admin console: type commands into this terminal ----------
const HELP = `
  LOOK
  status                        simulation number, players, how much is claimed, host settings
  players                       every player: land, gold, troops, wins, online
  info <name>                   one player in detail: land, capital, supplies, morale, alliance
  land <country>                who holds a country, its troops, buildings and happiness
  log [lines]                   the world log (default 15 lines)
  alliances                     every alliance, its land and members
  wonders                       the five regional wonders: built or not, by whom, who holds them, any challenge going on
  disasters                     natural disasters going on (World War), or: disasters on|off

  RUN THE CLASS
  pause / resume                stop the clock: no income, no timers, no moves (sieges and revolts wait)
  peace <minutes>               nobody can attack anybody for a while; free land can still be claimed (0 ends it)
  rebels on|off                 turn revolts and rebellions on or off (off also calms the ones going now)
  disasters on|off              natural disasters in World War (on by default; off also clears the damage)
  disaster <name> <country> <type>   strike one of a player's countries now (type: earthquake, typhoon, flood...)
  events on|off                 asteroids, the sea creature and First Contact in World War (on by default)
  asteroid                      an asteroid now (shot down if anyone has Planetary Defense)
  creature [water]              the sea creature rises now (in a water with an online player's coast, or that one)
  contact                       First Contact now: ships over every online player's capital
  income <multiplier>           scale everyone's gold and troop income, 0 to 5 (1 is normal)
  fatigue on|off|<multiplier>   how fast armies tire from taking land, 0 to 5 (1 is normal, off = never)
  rest <name>                   make one player's army fresh again
  war on|off                    World War: troops live in countries, armies travel by land, sea or air and fight
                                battles you can watch; you still name a country to attack it (fatigue is off while on).
                                On: each player's troops move into their capital, sieges are called off.
                                Off: armies go home, battles end with the defenders holding, troops pool again
  date <month>                  jump the calendar to the 1st of that month (this year or next), e.g. "date january"
                                to show the hard winters. Only the date moves; armies and timers don't
  giveall <amount> <gold|troops|hints|supplies|morale>   the same gift to every player
  disband <alliance name>       break up an alliance
  nuke [seconds]                start the nuclear-war countdown now (default ${Math.round(R.endWarnMs / 1000)} s)
  nuke now                      end this simulation right away and start the next
  cancel                        stop a countdown (it won't come back until claims drop below the line)
  say <message>                 put a message in everyone's log

  PLAYERS AND LAND
  give <name> <amount> <gold|troops|hints|supplies|morale>
  take <name> <country>         hand a country to a player (it becomes their capital if they have none)
  free <country>                make a country unclaimed
  garrison <country> <troops>   set the troops stationed in a country
  build <country> <building> [level]  add or upgrade a building: market barracks port fort office factory plaza airfield
                                (level 0 removes it; "none" clears every building there)
  rebel <name>                  start a rebellion in one of a player's countries
  mood <name> <0-100>           set the happiness of all a player's land (under 15 starts revolts)
  surrender <name>              make a player give up all their land
  kick <name>                   remove a player completely; their land is freed
  rename <name> <new name>
  shield <name> <minutes>       nobody can attack this player for a while

  THE WORLD
  map full|study                play on every country, or just the 76 on the study list (players' pages reload)
  endat <percent>               change when nuclear war starts (now ${Math.round(R.endShare * 100)}%)
  backup                        save a copy of the world next to the save file
  prune                         remove players who are offline, landless and in no alliance (asks first)
  wipe                          delete the whole world, players too (asks first)
  help                          this list
`;
function findPlayer(q) {
  const all = Object.values(W.players), n = String(q || "").toLowerCase();
  if (!n) return { err: "Which player?" };
  const exact = all.find((p) => p.name.toLowerCase() === n);
  if (exact) return { p: exact };
  const some = all.filter((p) => p.name.toLowerCase().startsWith(n));
  if (some.length === 1) return { p: some[0] };
  return { err: some.length ? `"${q}" could be ${some.map((p) => p.name).join(", ")}.` : `No player called "${q}". Type "players" to see everyone.` };
}
function dropStreams(pid) {
  for (const res of streams.get(pid) || []) res.end();
  streams.delete(pid);
}
// country from typed words: names, aliases and small typos all work ("south africa", "drc", "argentna")
function findCountry(words) {
  const q = words.join(" ").trim();
  if (!q) return { err: "Which country?" };
  if (COUNTRIES[q.toLowerCase()]) return { k: q.toLowerCase() };
  const r = Answer.check(INDEX, q, "");
  if (r.exactKey && COUNTRIES[r.exactKey]) return { k: r.exactKey };
  return { err: `"${q}" isn't one of the ${TOTAL} countries.` };
}
const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`; };
// after a pause, every deadline moves later by however long the world was stopped
function shiftTimers(since, d) {
  const later = (t) => (t > since ? t + d : t);
  for (const s of Object.values(W.sieges)) { s.started += d; s.ends += d; }
  for (const v of Object.values(W.revolts)) { v.started += d; v.ends += d; }
  if (W.doom) { W.doom.started += d; W.doom.ends += d; }
  for (const a of Object.values(W.armies)) { a.dep += d / 1000; a.arr += d / 1000; } // World War clocks are in seconds
  for (const b of Object.values(W.battles)) b.start += d / 1000;
  for (const c of Object.values(W.clashes || {})) c.start += d / 1000;
  for (const p of Object.values(W.players)) { p.shieldUntil = later(p.shieldUntil || 0); if (p.nextRebel) p.nextRebel += d; for (const w in p.wonderCd || {}) p.wonderCd[w] = later(p.wonderCd[w]); }
  for (const k in W.changed) if (W.changed[k] + R.recaptureMs > since) W.changed[k] += d;
  for (const m of [W.festCool, W.revoltCool, W.truces, cooldown]) for (const k in m) m[k] = later(m[k]);
  for (const inv of Object.values(W.invites)) for (const v of Object.values(inv)) v.until = later(v.until);
  for (const o of Object.values(W.trades || {})) o.until = later(o.until);
  W.admin.peaceUntil = later(W.admin.peaceUntil || 0);
  if (W.spies) for (const m of [W.spies.rings, W.spies.caught]) for (const k in m) m[k] = later(m[k]);
}
// the words before the last one, and the last one (for "garrison south africa 20")
const splitLast = (args) => [args.slice(0, -1), args[args.length - 1]];
const sim2 = () => String(W.sim).padStart(2, "0");
let wipeAsked = 0, pruneAsked = 0;
const admin = {
  help: () => HELP,
  // jump the calendar (World War seasons) to the 1st of a month
  date(...args) {
    const m = SEASONS.monthOf(args.join(" "));
    if (m < 0) return `  Usage: date <month>, e.g. "date january". It's ${CAL.at(calSecs()).label} now.`;
    W.calSecs = SEASONS.jumpTo(calSecs(), m);
    const d = CAL.at(calSecs());
    log(`The host moved the calendar to ${d.label}.`);
    broadcastSoon(); save();
    return `  The date is now ${d.label}: ${SEASONS.halves(d.m)}.${warOn() ? "" : " (Seasons only matter in World War; it's off.)"}`;
  },
  status() {
    const claimed = Object.keys(W.owner).length;
    const on = Object.keys(W.players).filter(online).length;
    const np = Object.keys(W.players).length;
    let out = `  Simulation ${sim2()}. ${np} ${np === 1 ? "player" : "players"}, ${on} online. ${claimed} of ${TOTAL} countries claimed; nuclear war at ${endAt()}.`;
    if (W.doom) out += `\n  Nuclear war in ${Math.max(0, Math.ceil((W.doom.ends - Date.now()) / 1000))} s.`;
    if (W.doomHold) out += `\n  The countdown is held (cancelled by you).`;
    const set = [W.admin.paused ? "PAUSED" : "", W.admin.peaceUntil > Date.now() ? `peace for ${Math.ceil((W.admin.peaceUntil - Date.now()) / 60e3)} more min` : "",
      W.admin.noRebels ? "rebels off" : "", W.admin.noDisasters ? "disasters off" : "", (W.admin.income ?? 1) !== 1 ? `income x${W.admin.income}` : "",
      fatScale() === 0 ? "fatigue off" : fatScale() !== 1 ? `fatigue x${fatScale()}` : "",
      warOn() ? `WORLD WAR (${Object.keys(W.armies).length} armies moving, ${Object.keys(W.battles).length} battles, ${Object.keys(W.builds || {}).length} constructions)` : ""].filter(Boolean);
    if (set.length) out += `\n  Host settings: ${set.join(", ")}.`;
    out += `\n  Date: ${CAL.at(calSecs()).label} (${SEASONS.halves(month())}).`;
    if ((W.history || []).length) out += `\n  Past simulations: ` + W.history.map((h) => `${String(h.sim).padStart(2, "0")}: ${(h.winners || [h.winner]).filter(Boolean).join(" & ") || "nobody"}`).join(", ");
    return out;
  },
  players() {
    const rows = Object.values(W.players).sort((a, b) => landsOf(b.id).length - landsOf(a.id).length);
    if (!rows.length) return "  Nobody has joined yet.";
    return "  NAME              LAND   GOLD  TROOPS  WINS  \n" + rows.map((p) =>
      "  " + p.name.padEnd(16) + String(landsOf(p.id).length).padStart(6) + String(Math.floor(p.gold)).padStart(7) +
      String(Math.floor(troopsOf(p))).padStart(8) + String(p.wins || 0).padStart(6) + (online(p.id) ? "  online" : "")).join("\n");
  },
  wonders() {
    return WONDERS.list.map((w) => {
      const s = W.wonders[w.key], run = wonderBusy(w.key), sites = wonderSites(w.key).length;
      let t = !sites ? "not on this map" : !s ? "not built" : s.gone ? `destroyed (it stood in ${COUNTRIES[s.at] ? COUNTRIES[s.at].name : s.at})`
        : `in ${COUNTRIES[s.at].name}, built by ${(W.players[s.by] || {}).name || "?"}, held by ${(W.players[W.owner[s.at]] || {}).name || "nobody"}`;
      if (run) t += `; ${run.name} is building it (${run.wonderRun.i} of ${run.wonderRun.order.length} named)`;
      return `  ${w.name.padEnd(20)} ${t}`;
    }).join("\n");
  },
  alliances() {
    const list = Object.values(W.alliances);
    if (!list.length) return "  No alliances yet.";
    return list.map((a) => `  ${a.name.padEnd(16)} ${String(allianceLands(a)).padStart(3)} land   ` +
      a.members.map((m) => (W.players[m] || {}).name + (m === a.leader ? " (leader)" : "")).join(", ")).join("\n");
  },
  info(name) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const p = f.p, lands = landsOf(p.id), r = rates(p.id), al = allianceOf(p.id);
    const avg = lands.length ? Math.round(lands.reduce((a, k) => a + happyOf(k), 0) / lands.length) : 0;
    const lines = [
      `  ${p.name}${online(p.id) ? " (online)" : " (offline)"}, joined ${ago(p.joined || W.created)} ago, ${p.wins || 0} simulations won`,
      `  Capital: ${p.home ? `${COUNTRIES[p.home].name}, garrison ${Math.floor(W.garrison[p.home] || 0)}, capital guard ${Math.floor(guardOf(p))} of ${guardCap(p)}` : "none"}`,
      `  Land: ${lands.length} (limit ${adminCap(p.id)})${lands.length ? ": " + lands.map((k) => COUNTRIES[k].name).join(", ") : ""}`,
      `  Gold ${Math.floor(p.gold)} (+${r.gold.toFixed(1)}/s), troops ${Math.floor(troopsOf(p))}${warOn() ? " in garrisons" : ""} (+${r.troops.toFixed(1)}/s), supplies ${Math.floor(p.supplies)} (${r.supplies >= 0 ? "+" : ""}${r.supplies.toFixed(2)}/s), hints ${p.hints}`,
      `  Morale ${Math.round(p.morale)}, average happiness ${avg}, seas charted ${(W.charted[p.id] || []).length}, army ${FT.word(fatigueOf(p)).toLowerCase()} (fatigue ${Math.round(fatigueOf(p))})`,
      `  Alliance: ${al ? al.name + (al.leader === p.id ? " (leader)" : "") : "none"}${Date.now() < (p.shieldUntil || 0) ? `   Protected for ${Math.ceil((p.shieldUntil - Date.now()) / 60e3)} more min` : ""}`,
    ];
    const rv = Object.values(W.revolts).filter((v) => v.owner === p.id);
    if (warOn()) {
      const ar = Object.values(W.armies).filter((a) => a.owner === p.id), bt = Object.values(W.battles).filter((b) => b.att === p.id || b.def === p.id);
      lines.push(`  World War: ${ar.length} ${ar.length === 1 ? "army" : "armies"} moving (${ar.reduce((n, a) => n + a.n, 0)} troops), ${bt.length} ${bt.length === 1 ? "battle" : "battles"}`);
    }
    if (rv.length) lines.push(`  ${rv[0].rebellion ? "Rebellion" : "Revolt"} going on in ${COUNTRIES[rv[0].country].name}`);
    return lines.join("\n");
  },
  land(...words) {
    const c = findCountry(words); if (c.err) return "  " + c.err;
    const k = c.k, o = W.players[W.owner[k]], f = W.fac[k] || {}, b = Object.keys(f).filter((x) => lvOf(k, x)).map((x) => (lvOf(k, x) > 1 ? `${x} ${lvOf(k, x)}` : x));
    const bt = W.battles[k], fight = bt ? `\n  Battle: ${(W.players[bt.att] || {}).name || "?"} ${Math.round(bt.a)} against ${bt.def ? (W.players[bt.def] || {}).name : "the defenders"} ${Math.round(bt.d)}.` : "";
    if (!o) return `  ${COUNTRIES[k].name} is unclaimed.${warOn() ? ` About ${neutralOf(k)} defenders would fight for it.` : ""}` + fight;
    const s = W.sieges[k], v = W.revolts[k];
    return `  ${COUNTRIES[k].name}: held by ${o.name}${o.home === k ? ` (their capital, capital guard ${Math.floor(guardOf(o))} of ${guardCap(o)})` : ""}. Garrison ${Math.floor(W.garrison[k] || 0)}, happiness ${Math.round(happyOf(k))}` + fight +
      `, buildings: ${b.length ? b.join(", ") : "none"}.` + (s ? `\n  Under siege by ${(W.players[s.attacker] || {}).name}, ${Math.max(0, Math.ceil((s.ends - Date.now()) / 1000))} s left.` : "") +
      (v ? `\n  ${v.rebellion ? "Rebellion" : "Revolt"}, ${Math.max(0, Math.ceil((v.ends - Date.now()) / 1000))} s left.` : "");
  },
  log(n) {
    const k = Math.max(1, Math.min(40, Number(n) || 15));
    const rows = W.log.slice(-k);
    return rows.length ? rows.map((e) => `  ${ago(e.t).padStart(4)} ago  ${e.text}`).join("\n") : "  The log is empty.";
  },
  pause() {
    if (W.admin.paused) return "  Already paused. Type \"resume\" to start the clock again.";
    W.admin.paused = Date.now();
    log("The host paused the world.");
    return "  Paused. No income, no timers, no moves until you type \"resume\".";
  },
  resume() {
    if (!W.admin.paused) return "  The world isn't paused.";
    const since = W.admin.paused, d = Date.now() - since;
    W.admin.paused = 0;
    shiftTimers(since, d);
    lastTick = Date.now();
    log("The host resumed the world.");
    return `  Resumed after ${Math.round(d / 1000)} s. Sieges, revolts and countdowns pick up where they stopped.`;
  },
  peace(minutes) {
    const m = Number(minutes);
    if (!(m >= 0 && m <= 24 * 60)) return "  Usage: peace <minutes>   (0 ends it)";
    W.admin.peaceUntil = m ? Date.now() + m * 60e3 : 0;
    log(m ? `The host called a peace: no attacks for ${m} min.` : "The peace is over. Attacks are allowed again.");
    return m ? `  Peace for ${m} min. Sieges already going still finish.` : "  Peace ended.";
  },
  events(arg) {
    if (arg !== "on" && arg !== "off") return `  Events are ${W.admin.noEvents ? "off" : "on"}. Usage: events on|off`;
    W.admin.noEvents = arg === "off";
    if (W.admin.noEvents && W.events) { if (W.events.creature) W.events.creature.on = null; if (W.events.contact && W.events.contact.on) W.events.contact.on = false; }
    return `  Asteroids, the sea creature and First Contact are ${arg}.`;
  },
  asteroid() {
    if (!warOn()) return "  Only in World War.";
    const r = asteroidFall();
    return r === "shot down" ? "  An asteroid came and was shot down." : `  An asteroid hit: ${r}.`;
  },
  creature(...words) {
    if (!warOn()) return "  Only in World War.";
    const q = words.join(" ").toLowerCase().trim();
    const w = q ? Object.keys(WATERS).find((x) => x === q || WATERS[x].name.toLowerCase() === q || WATERS[x].name.toLowerCase().startsWith(q)) : null;
    if (q && !w) return `  No water called "${q}".`;
    const r = creatureRise(w);
    return r ? `  The creature rose in the ${WATERS[r].name}.` : "  It's already up, or no online player has a coast.";
  },
  contact() {
    if (!warOn()) return "  Only in World War.";
    const n = contactStart(1);
    return n ? `  First Contact: ${n} ${n === 1 ? "ship" : "ships"}.` : "  Already going, or no online player holds their capital.";
  },
  disasters(arg) {
    if (arg === "on" || arg === "off") {
      W.admin.noDisasters = arg === "off";
      if (W.admin.noDisasters) { const n = W.disasters ? Object.keys(W.disasters.hits).length : 0; W.disasters = null; log("The host turned natural disasters off."); return `  Natural disasters are off.${n ? ` The damage in ${n} ${n === 1 ? "country was" : "countries was"} cleared.` : ""}`; }
      log("Natural disasters can happen again.");
      return `  Natural disasters are on${warOn() ? "" : " (they only happen while World War is on)"}.`;
    }
    if (arg) return "  Usage: disasters   or   disasters on|off";
    const hits = Object.entries((W.disasters || {}).hits || {});
    const head = `  Natural disasters are ${W.admin.noDisasters ? "off" : warOn() ? "on" : "on, but World War is off"}.`;
    if (!hits.length) return head + " No country is damaged now.";
    return head + "\n" + hits.map(([k, r]) => `  ${COUNTRIES[k].name.padEnd(18)} ${DIS.get(r.type).name.toLowerCase()}, ${(W.players[r.o] || {}).name || "?"}'s, makes ${Math.round(r.dmg * 100)}% less, ` +
      (r.fix ? "being repaired" : r.named ? "named, not repaired" : r.missed ? "missed, not named yet" : `${Math.max(0, Math.ceil(r.due - disW().t))} s left to name it`)).join("\n");
  },
  disaster(name, ...rest) {
    const types = Object.keys(DIS.TYPES).join(", ");
    if (!name || rest.length < 2) return `  Usage: disaster <name> <country> <type>   (types: ${types})`;
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const [words, type] = splitLast(rest), t = String(type).toLowerCase();
    if (!DIS.TYPES[t]) return `  No disaster called "${type}". Types: ${types}.`;
    const c = findCountry(words); if (c.err) return "  " + c.err;
    if (W.owner[c.k] !== f.p.id) return `  ${f.p.name} doesn't hold ${COUNTRIES[c.k].name}.`;
    if (!warOn()) return "  Natural disasters only happen in World War. Type \"war on\" first.";
    if (W.admin.noDisasters) return "  Natural disasters are off. Type \"disasters on\" first.";
    const r = disStrike(f.p, c.k, t);
    return `  ${DIS.get(t).a} hit ${COUNTRIES[c.k].name} (${f.p.name}): it makes ${Math.round(r.dmg * 100)}% less` +
      `${r.dead ? `, ${r.dead} soldiers died` : ""}${r.wrecked ? `, its ${r.wrecked} lost a level` : ""}. They have ${DIS.respondSecs} s to name it.`;
  },
  rebels(arg) {
    if (arg !== "on" && arg !== "off") return `  Usage: rebels on|off   (now ${W.admin.noRebels ? "off" : "on"})`;
    W.admin.noRebels = arg === "off";
    if (W.admin.noRebels) { const n = Object.keys(W.revolts).length; W.revolts = {}; log("The host has calmed every revolt. There won't be more for now."); return `  Revolts and rebellions are off.${n ? ` ${n} going on ${n === 1 ? "was" : "were"} calmed.` : ""}`; }
    log("Revolts and rebellions can happen again.");
    return "  Revolts and rebellions are on.";
  },
  fatigue(x) {
    const v = x === "off" ? 0 : x === "on" ? 1 : Number(x);
    if (x == null || !(v >= 0 && v <= 5)) return `  Usage: fatigue on|off|<multiplier>   0 to 5, 1 is normal (now ${fatScale() ? `x${fatScale()}` : "off"})`;
    W.admin.fatigue = v;
    if (!v) for (const p of Object.values(W.players)) { p.fat = 0; p.restUntil = 0; }
    if (warOn()) return `  Saved: army fatigue will be ${v ? `x${v}` : "off"} once World War ends. It stays off while the war is on.`;
    log(!v ? "The host turned army fatigue off. Armies never tire." : v === 1 ? "Army fatigue is back to normal." : `The host set army fatigue to x${v}.`);
    return !v ? "  Army fatigue is off: no rests, no failed takes." : `  Army fatigue is x${v}${v > 1 ? ": armies tire faster" : v < 1 ? ": armies tire slower" : " (normal)"}.`;
  },
  rest(...words) {
    const f = findPlayer(words.join(" ")); if (f.err) return "  " + f.err;
    f.p.fat = 0; f.p.restUntil = 0;
    return `  ${f.p.name}'s army is fresh again.`;
  },
  war(arg) {
    if (arg !== "on" && arg !== "off") return `  Usage: war on|off   (now ${warOn() ? `on: ${Object.keys(W.armies).length} armies moving, ${Object.keys(W.battles).length} battles` : "off"})`;
    if (arg === "on") {
      if (warOn()) return "  World War is already on.";
      const n = warStart();
      return `  World War is on. Each player's troops moved into their capital${n ? `, and ${n} ${n === 1 ? "siege was" : "sieges were"} called off` : ""}. Army fatigue is off while it lasts.`;
    }
    if (!warOn()) return "  World War is already off.";
    const [na, nb] = warEnd();
    return `  World War is off. ${na} ${na === 1 ? "army" : "armies"} went home and ${nb} ${nb === 1 ? "battle" : "battles"} ended with the defenders holding.` +
      "\n  Each country kept 5 troops (capitals keep their capital guard too); the rest went back to their owners.";
  },
  income(x) {
    const v = Number(x);
    if (!(v >= 0 && v <= 5)) return `  Usage: income <multiplier>   0 to 5, 1 is normal (now ${W.admin.income ?? 1})`;
    W.admin.income = v;
    log(v === 1 ? "Income is back to normal." : `The host set income to x${v}.`);
    return `  Gold and troop income is now x${v} for everyone.`;
  },
  giveall(amount, what = "troops") {
    const n = Number(amount);
    if (!isFinite(n) || !["gold", "troops", "hints", "supplies", "morale"].includes(what)) return "  Usage: giveall <amount> <gold|troops|hints|supplies|morale>";
    const cap = { gold: R.goldCap, troops: R.troopCap, hints: 99, supplies: E.supplyCap, morale: 100 }[what];
    const all = Object.values(W.players);
    for (const p of all) {
      if (what === "troops" && warOn()) { if (p.home && W.owner[p.home] === p.id) W.garrison[p.home] = Math.max(0, (W.garrison[p.home] || 0) + n); continue; }
      p[what] = Math.max(0, Math.min(cap, p[what] + n));
    }
    log(`The host ${n >= 0 ? "gave everyone" : "took from everyone"} ${Math.abs(n)} ${what}.`);
    return `  Done for ${all.length} ${all.length === 1 ? "player" : "players"}.`;
  },
  take(name, ...words) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const c = findCountry(words); if (c.err) return "  " + c.err + "   Usage: take <name> <country>";
    const k = c.k, prev = W.players[W.owner[k]];
    if (prev === f.p) return `  ${f.p.name} already holds ${COUNTRIES[k].name}.`;
    if (prev && prev.home === k) prev.home = landsOf(prev.id).filter((x) => x !== k).sort((a, b) => (W.garrison[b] || 0) - (W.garrison[a] || 0))[0] || null;
    delete W.sieges[k]; delete W.revolts[k];
    if (W.battles[k]) { const bt = W.battles[k]; delete W.battles[k]; retreat(bt.att, bt.a, bt.from); }
    setOwner(k, f.p.id);
    W.garrison[k] = Math.max(5, W.garrison[k] || 0);
    W.happy[k] = E.happyStart;
    W.changed[k] = Date.now();
    if (!f.p.home) f.p.home = k;
    log(`The host gave ${COUNTRIES[k].name} to ${f.p.name}${prev ? ` (it was ${prev.name}'s)` : ""}.`);
    return `  ${COUNTRIES[k].name} now belongs to ${f.p.name}${f.p.home === k ? " and is their capital" : ""}.`;
  },
  free(...words) {
    const c = findCountry(words); if (c.err) return "  " + c.err;
    const k = c.k, prev = W.players[W.owner[k]];
    if (!prev) return `  ${COUNTRIES[k].name} is already unclaimed.`;
    dropOwner(k); delete W.garrison[k]; delete W.fac[k]; delete W.happy[k]; delete W.revolts[k]; delete W.festCool[k]; delete W.sieges[k];
    if (W.battles[k]) { const bt = W.battles[k]; delete W.battles[k]; retreat(bt.att, bt.a, bt.from); }
    W.changed[k] = Date.now();
    if (prev.home === k) prev.home = landsOf(prev.id).sort((a, b) => (W.garrison[b] || 0) - (W.garrison[a] || 0))[0] || null;
    log(`The host freed ${COUNTRIES[k].name}.`);
    return `  ${COUNTRIES[k].name} is unclaimed now${prev.home ? "" : `; ${prev.name} has no land left`}.`;
  },
  garrison(...args) {
    const [words, n] = splitLast(args), v = Number(n);
    if (!(v >= 0 && v <= 9999)) return "  Usage: garrison <country> <troops>";
    const c = findCountry(words); if (c.err) return "  " + c.err;
    if (!W.owner[c.k]) return `  ${COUNTRIES[c.k].name} is unclaimed.`;
    W.garrison[c.k] = Math.floor(v);
    if (W.battles[c.k] && W.battles[c.k].def) W.battles[c.k].d = Math.floor(v);
    return `  ${COUNTRIES[c.k].name} now has ${Math.floor(v)} troops.`;
  },
  build(...args) {
    let lvl = null;
    if (args.length > 2 && /^\d+$/.test(args[args.length - 1])) lvl = Number(args.pop());
    const [words, type] = splitLast(args), t = String(type || "").toLowerCase();
    if (!FAC[t] && t !== "none") return `  Usage: build <country> <${Object.keys(FAC).join("|")}|none> [level]`;
    const c = findCountry(words); if (c.err) return "  " + c.err;
    const k = c.k;
    if (!W.owner[k]) return `  ${COUNTRIES[k].name} is unclaimed. Give it to someone first ("take").`;
    if (t === "port" && !COAST[k].length) return `  ${COUNTRIES[k].name} has no coast on any of the seas.`;
    if (t === "none") { delete W.fac[k]; return `  Every building in ${COUNTRIES[k].name} is gone.`; }
    const max = E.maxLevel[t] || 1, to = lvl == null ? Math.min(max, lvOf(k, t) + 1) : Math.min(max, lvl);
    W.fac[k] = { ...(W.fac[k] || {}), [t]: to };
    if (!to) delete W.fac[k][t];
    return to ? `  ${COUNTRIES[k].name} now has a level ${to} ${t}${to === max && max > 1 ? " (the top level)" : ""}.` : `  The ${t} in ${COUNTRIES[k].name} is gone.`;
  },
  backup() {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const file = path.join(path.dirname(SAVE), `world-backup-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(W));
    return `  Saved a copy to ${file}\n  To go back to it: stop the server, copy it over ${path.basename(SAVE)}, and start again.`;
  },
  prune(arg) {
    const inAlliance = new Set(Object.values(W.alliances).flatMap((a) => a.members));
    const idle = Object.values(W.players).filter((p) => !online(p.id) && !landsOf(p.id).length && !inAlliance.has(p.id));
    if (!idle.length) return "  Nobody to remove: every player is online, holds land, or is in an alliance.";
    if (arg !== "yes" || Date.now() > pruneAsked + 30e3) {
      pruneAsked = Date.now();
      return `  This removes ${idle.length} ${idle.length === 1 ? "player" : "players"} (${idle.slice(0, 8).map((p) => p.name).join(", ")}${idle.length > 8 ? ", ..." : ""}). Type "prune yes" within 30 s to do it.`;
    }
    pruneAsked = 0;
    for (const p of idle) { delete W.invites[p.id]; delete W.charted[p.id]; delete W.players[p.id]; }
    return `  Removed ${idle.length}. They can join again with a new name.`;
  },
  disband(...words) {
    const n = words.join(" ").toLowerCase();
    const a = Object.values(W.alliances).find((x) => x.name.toLowerCase() === n);
    if (!a) return '  No alliance by that name. Type "alliances" to see them.';
    delete W.alliances[a.id];
    log(`The alliance ${a.name} was disbanded.`);
    return `  ${a.name} disbanded.`;
  },
  nuke(arg) {
    const now = Date.now();
    if (arg === "now") { endSimulation(now); return `  Simulation ${String(W.sim - 1).padStart(2, "0")} is over. Simulation ${sim2()} has begun.`; }
    const sec = arg ? Number(arg) : R.endWarnMs / 1000;
    if (!(sec > 0 && sec <= 3600)) return "  Usage: nuke [seconds]   or   nuke now";
    W.doom = { started: now, ends: now + sec * 1000 };
    log(`Nuclear war in ${Math.round(sec)} seconds. Most land wins this simulation.`);
    return `  Countdown started: ${Math.round(sec)} s. Type "cancel" to stop it.`;
  },
  cancel() {
    if (!W.doom) return "  There's no countdown running.";
    W.doom = null; W.doomHold = true;
    log("The nuclear war was called off.");
    return "  Countdown cancelled.";
  },
  say(...words) {
    const msg = words.join(" ").trim().slice(0, 140);
    if (!msg) return "  Usage: say <message>";
    log(`Admin: ${msg}`);
    return "  Sent.";
  },
  give(name, amount, what = "troops") {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const n = Number(amount);
    if (!isFinite(n) || !["gold", "troops", "hints", "supplies", "morale"].includes(what)) return "  Usage: give <name> <amount> <gold|troops|hints|supplies|morale>";
    const cap = { gold: R.goldCap, troops: R.troopCap, hints: 99, supplies: E.supplyCap, morale: 100 }[what];
    if (what === "troops" && warOn()) { // World War: troops live in countries, so they go to the capital
      const h = f.p.home;
      if (!h || W.owner[h] !== f.p.id) return `  ${f.p.name} has no capital to send troops to.`;
      W.garrison[h] = Math.max(0, (W.garrison[h] || 0) + n);
      return `  ${COUNTRIES[h].name} (${f.p.name}'s capital) now has ${Math.floor(W.garrison[h])} troops.`;
    }
    f.p[what] = Math.max(0, Math.min(cap, f.p[what] + n));
    return `  ${f.p.name} now has ${Math.floor(f.p[what])} ${what}.`;
  },
  rebel(name) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const pool = landsOf(f.p.id).filter((k) => k !== f.p.home && !W.revolts[k] && !W.sieges[k] && !W.battles[k]);
    if (!pool.length) return `  ${f.p.name} has no land that can rebel (capitals never do).`;
    const k = pool[Math.floor(Math.random() * pool.length)], now = Date.now();
    W.revolts[k] = { country: k, owner: f.p.id, started: now, ends: now + E.revoltMs, tries: 0, cause: "Rebels have risen up.", rebellion: true };
    return `  Rebellion started in ${COUNTRIES[k].name}. ${online(f.p.id) ? "" : "(They're offline, so it will probably succeed.)"}`;
  },
  mood(name, value) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const v = Number(value);
    if (!(v >= 0 && v <= 100)) return "  Usage: mood <name> <0-100>   (under 15 starts revolts)";
    for (const k of landsOf(f.p.id)) W.happy[k] = v;
    return `  Every country ${f.p.name} holds is now at ${v} happiness.`;
  },
  surrender(name) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const n = landsOf(f.p.id).length;
    if (!n) return `  ${f.p.name} has no land.`;
    freeLands(f.p.id); freshStart(f.p);
    log(`${f.p.name} surrendered. ${n} ${n === 1 ? "country is" : "countries are"} free.`);
    return `  Done. ${n} ${n === 1 ? "country" : "countries"} freed.`;
  },
  kick(name) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    freeLands(f.p.id);
    removeMember(f.p.id);
    delete W.invites[f.p.id];
    delete W.players[f.p.id];
    dropStreams(f.p.id);
    log(`${f.p.name} was removed from the world.`);
    return `  ${f.p.name} removed. They can join again with a new name.`;
  },
  rename(name, ...rest) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const nn = cleanName(rest.join(" "));
    if (nn.length < 2) return "  Usage: rename <name> <new name>  (2 to 16 letters)";
    if (Object.values(W.players).some((p) => p !== f.p && p.name.toLowerCase() === nn.toLowerCase())) return "  Someone already has that name.";
    log(`${f.p.name} is now called ${nn}.`);
    f.p.name = nn;
    return "  Renamed.";
  },
  shield(name, minutes) {
    const f = findPlayer(name); if (f.err) return "  " + f.err;
    const m = Number(minutes);
    if (!(m >= 0 && m <= 24 * 60)) return "  Usage: shield <name> <minutes>   (0 removes it)";
    f.p.shieldUntil = m ? Date.now() + m * 60e3 : 0;
    return m ? `  ${f.p.name} is protected for ${m} min.` : `  ${f.p.name}'s protection is off.`;
  },
  map(name) {
    if (name !== "full" && name !== "study") return `  Usage: map full|study   (now ${MAP}: ${MAP === "full" ? "every country" : "the 76 on the study list"}, ${TOTAL} countries)`;
    if (name === MAP) return `  The map is already ${name}.`;
    const freed = setMap(name);
    log(name === "full" ? `The host opened up the entire world: ${TOTAL} countries.` : `The host switched back to the ${TOTAL} countries on the study list.`);
    return `  Map is now ${name} (${TOTAL} countries, nuclear war at ${endAt()}).${freed ? ` ${freed} ${freed === 1 ? "country" : "countries"} off the list went back to nobody.` : ""} Everyone's page reloads into it.`;
  },
  endat(pct) {
    const v = Number(String(pct).replace("%", ""));
    if (!(v >= 1 && v <= 100)) return `  Usage: endat <percent>   (now ${Math.round(R.endShare * 100)}%, which is ${endAt()} countries)`;
    R.endShare = v / 100;
    W.doomHold = false;
    return `  Nuclear war now starts at ${v}% claimed (${endAt()} of ${TOTAL}). This lasts until the server restarts.`;
  },
  wipe(arg) {
    if (arg !== "yes" || Date.now() > wipeAsked + 30e3) {
      wipeAsked = Date.now();
      return `  This deletes every player and all land, and can't be undone. Type "wipe yes" within 30 s to do it.`;
    }
    wipeAsked = 0;
    for (const pid of [...streams.keys()]) dropStreams(pid);
    const keep = { map: W.map, war: !!W.admin.war }; // the host's map and rules stay
    W = blankWorld(); landsCache = null;
    W.map = keep.map; W.admin.war = keep.war;
    log("The world was wiped. Everyone starts fresh.");
    return "  World wiped. Everyone will need to join again.";
  },
};
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "admin> " });
rl.on("line", (line) => {
  const [cmd, ...args] = line.trim().split(/\s+/);
  if (cmd) {
    const fn = admin[cmd.toLowerCase()];
    try { console.log(fn ? fn(...args) : `  Unknown command "${cmd}". Type "help".`); }
    catch (e) { console.log("  That didn't work: " + e.message); }
    save(); broadcastSoon();
  }
  rl.prompt();
});
let rlOpen = true;
rl.on("close", () => { rlOpen = false; }); // no terminal attached (e.g. started in the background): the world keeps running
setTimeout(() => { if (!rlOpen) return; console.log('  Type "help" here for admin commands.'); rl.prompt(); }, 50);
