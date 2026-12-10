#!/usr/bin/env node
// Name & Claim world server. No dependencies: Node's http module, Server-Sent Events for live
// updates, JSON POSTs for moves. Serves the game page too, so friends just open the printed address.
//
//   node server/server.js            start (port 8790, or PORT=...)
//   node server/server.js --reset    wipe the shared world first
//   node server/server.js --save test.json    use another save file (for testing)
//   node server/server.js --end-at 0.05       end the simulation at 5% claimed (for testing)
//
// Every answer is checked here, not in the browser, so nobody can claim land from the console.
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT) || 8790;
// --save <file> keeps a test world apart from the real one
const saveArg = process.argv.indexOf("--save");
const SAVE = saveArg > 0 && process.argv[saveArg + 1] ? path.resolve(process.argv[saveArg + 1]) : path.join(__dirname, "world.json");
const PAGE = path.join(ROOT, "docs", "index.html");

// ---------- shared game data (same files the page uses) ----------
const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ["src/data/places.js", "src/data/links.js", "src/answer.js"]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
}
const D = ctx.window, Answer = D.Answer;
const COUNTRIES = {}, WATERS = {}, PLACES = {};
for (const [key, , name, region, aliases] of D.COUNTRY_ROWS) COUNTRIES[key] = PLACES[key] = { key, name, region, aliases };
for (const w of D.WATER_ROWS) WATERS[w.key] = PLACES[w.key] = w;
const INDEX = Answer.buildIndex(Object.values(PLACES));
const LAND = {};
for (const k in COUNTRIES) LAND[k] = new Set();
for (const [a, b] of D.LAND_LINKS) { LAND[a].add(b); LAND[b].add(a); }
const COAST = {};
for (const k in COUNTRIES) COAST[k] = [];
for (const w of D.WATER_ROWS) for (const c of w.coasts) COAST[c].push(w.key);

// ---------- rules (all the balance numbers live here) ----------
const R = {
  startGold: 40, startTroops: 20,
  shieldMs: 5 * 60e3,          // new empires can't be attacked for 5 minutes
  siegeMs: 20e3,               // owner has 20 s to name the country and break a siege
  recaptureMs: 2 * 60e3,       // a country that just changed hands can't be attacked again for 2 minutes
  revealAfter: 2, scoutCooldownMs: 6e3,
  missPenalty: 0.3,
  offlineIncome: 0.25,         // offline empires earn a quarter of their normal rate
  offlineDefence: 1.5,         // and are harder to attack (cost x1.5), so nobody gets wiped overnight
  troopCap: 600, goldCap: 3000,
  hintMax: 4, officeEverySec: 110,
  endShare: 0.75,              // once 75% of the countries are claimed, nuclear war ends the simulation
  endWarnMs: 60e3,             // after a 60 s countdown everyone can see
  // no cyans or teals: the map's own land colour is cyan, so players need to stand out from it
  palette: ["#ffb000", "#ff4fd8", "#ff5555", "#f4f450", "#b6ff3a", "#e6e6e6", "#ff8a3d", "#b18cff",
    "#ff9ec7", "#5bff8f", "#6f7dff", "#c8a06a", "#d94cff", "#ff7a7a", "#fff3a0", "#ffd1a1"],
};
if (process.argv.includes("--fast")) { R.shieldMs = 4e3; R.recaptureMs = 6e3; R.endWarnMs = 12e3; console.log("--fast: short timers for testing"); }
const endArg = process.argv.indexOf("--end-at"); // e.g. --end-at 0.05 to test the world ending with a few countries
if (endArg > 0) R.endShare = Math.min(1, Math.max(0.01, Number(process.argv[endArg + 1]) || R.endShare));
const TOTAL = Object.keys(COUNTRIES).length;
const endAt = () => Math.ceil(TOTAL * R.endShare);
const FAC = { market: 25, barracks: 25, port: 30, fort: 35, office: 60 };

const claimCost = (pid) => 6 + Math.floor(landsOf(pid).length * 1.1);
const chartCost = (pid) => 15 + 5 * (W.charted[pid] || []).length;
const facCost = (pid, type) => Math.round(FAC[type] * (1 + 0.15 * landsOf(pid).filter((k) => (W.fac[k] || {})[type]).length));
function attackCost(country) {
  const def = W.owner[country];
  let c = 10 + (W.garrison[country] || 0) + ((W.fac[country] || {}).fort ? 15 : 0);
  if (def && !online(def)) c = Math.ceil(c * R.offlineDefence);
  return c;
}
function rates(pid) {
  const lands = landsOf(pid);
  const n = (t) => lands.filter((k) => (W.fac[k] || {})[t]).length;
  return {
    gold: 0.6 + 0.22 * lands.length + 1.2 * n("market") + 0.7 * (W.charted[pid] || []).length,
    troops: 0.5 + 0.12 * lands.length + 0.9 * n("barracks"),
  };
}

// ---------- world state ----------
function blankWorld() {
  return { v: 1, sim: 1, doom: null, lastEnd: null, history: [], players: {}, owner: {}, garrison: {}, fac: {}, charted: {}, sieges: {}, changed: {}, log: [], created: Date.now() };
}
let W = blankWorld();
if (!process.argv.includes("--reset") && fs.existsSync(SAVE)) {
  try { W = { ...blankWorld(), ...JSON.parse(fs.readFileSync(SAVE, "utf8")) }; } catch (e) { console.error("world.json unreadable, starting fresh:", e.message); }
}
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

const landsOf = (pid) => Object.keys(W.owner).filter((k) => W.owner[k] === pid);
const streams = new Map(); // pid -> Set(res)
const anon = new Set();    // spectator streams
const online = (pid) => (streams.get(pid) || new Set()).size > 0;
function log(text) {
  W.log.push({ t: Date.now(), text });
  if (W.log.length > 40) W.log.shift();
}

// give every country a player holds back to the world
function freeLands(pid) {
  for (const k of landsOf(pid)) { delete W.owner[k]; delete W.garrison[k]; delete W.fac[k]; delete W.changed[k]; }
  for (const k in W.sieges) if (W.sieges[k].attacker === pid || W.sieges[k].defender === pid) delete W.sieges[k];
  delete W.charted[pid];
}
function freshStart(p) {
  Object.assign(p, { gold: R.startGold, troops: R.startTroops, hints: 1, hintClock: 0, home: null, shieldUntil: 0 });
  for (const k in misses) if (k.startsWith(p.id + ":")) delete misses[k];
  for (const k in cooldown) if (k.startsWith(p.id + ":")) delete cooldown[k];
}

// the end of a simulation: rank everyone, wipe the map, start the next one
function endSimulation(now) {
  const top = Object.values(W.players)
    .map((p) => ({ id: p.id, name: p.name, color: p.color, lands: landsOf(p.id).length }))
    .filter((r) => r.lands > 0)
    .sort((a, b) => b.lands - a.lands)
    .slice(0, 8);
  const best = top.filter((r) => r.lands === top[0].lands); // a tie shares the win
  for (const r of best) if (W.players[r.id]) W.players[r.id].wins = (W.players[r.id].wins || 0) + 1;
  W.lastEnd = { sim: W.sim, at: now, claimed: Object.keys(W.owner).length, top };
  W.history = [...(W.history || []), { sim: W.sim, at: now, winners: best.map((r) => r.name), lands: top[0] ? top[0].lands : 0 }].slice(-20);
  for (const p of Object.values(W.players)) { freshStart(p); p.stats = { claimed: 0, taken: 0, defended: 0 }; }
  W.owner = {}; W.garrison = {}; W.fac = {}; W.charted = {}; W.sieges = {}; W.changed = {}; W.doom = null;
  W.log = [];
  const names = best.map((r) => r.name);
  log(`Simulation ${String(W.sim).padStart(2, "0")} ended in nuclear war.` +
    (!names.length ? "" : names.length === 1 ? ` ${names[0]} held the most land (${top[0].lands}).` : ` ${names.slice(0, -1).join(", ")} and ${names.at(-1)} tied with ${top[0].lands}.`));
  W.sim++;
  log(`Simulation ${String(W.sim).padStart(2, "0")} has begun. Every country is free.`);
}

function reach(pid, key) {
  if (!COUNTRIES[key] || W.owner[key] === pid) return null;
  for (const n of LAND[key]) if (W.owner[n] === pid) return "land";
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
  if (Date.now() < (p.shieldUntil || 0)) return `${p.name} is new here and protected for ${Math.ceil((p.shieldUntil - Date.now()) / 60e3)} more min.`;
  if (key === p.home && landsOf(def).length > 1) return `That's ${p.name}'s capital. Take the rest of their land first.`;
  if (W.sieges[key]) return "That country is already under siege.";
  if (Date.now() < (W.changed[key] || 0) + R.recaptureMs) return "That country just changed hands. Give it a couple of minutes.";
  if (Object.values(W.sieges).some((s) => s.attacker === pid)) return "You already have a siege going. Wait for it to finish.";
  return null;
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

const moves = {
  found(p, { country, answer }) {
    if (landsOf(p.id).length) return { ok: false, msg: "You already have an empire." };
    if (!COUNTRIES[country]) return { ok: false, msg: "Pick a country." };
    if (W.owner[country]) return { ok: false, msg: "Someone already holds that one. Pick an unclaimed country." };
    if (cooling(p, country)) return { ok: false, msg: `Wait ${Math.ceil(cooling(p, country) / 1000)}s.` };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) return miss(p, country, res, "Not quite.");
    W.owner[country] = p.id;
    W.garrison[country] = 5;
    W.fac[country] = { barracks: 1, ...(COAST[country].length ? { port: 1 } : {}) };
    W.changed[country] = Date.now();
    p.home = country;
    p.shieldUntil = Date.now() + R.shieldMs;
    if (p.gold < R.startGold) p.gold = R.startGold;
    if (p.troops < R.startTroops) p.troops = R.startTroops;
    log(`${p.name} founded an empire.`);
    return { ok: true, msg: `${COUNTRIES[country].name} is your capital. You're protected for 5 minutes.`, grade: graded(country, res) };
  },

  claim(p, { country, answer }) {
    if (!landsOf(p.id).length) return { ok: false, msg: "Found your empire first." };
    if (!COUNTRIES[country]) return { ok: false, msg: "Pick a country." };
    if (W.owner[country] === p.id) return { ok: false, msg: "You already hold that one." };
    const how = reach(p.id, country);
    if (!how) return { ok: false, msg: "Out of reach. Take a country next to it, or chart a sea that touches it." };
    if (cooling(p, country)) return { ok: false, msg: `Scouts regrouping. ${Math.ceil(cooling(p, country) / 1000)}s.` };
    const def = W.owner[country];
    if (def) {
      const why = whyNotAttackable(p.id, country);
      if (why) return { ok: false, msg: why };
    }
    const cost = def ? attackCost(country) : claimCost(p.id) + (how === "sea" ? 3 : 0);
    if (p.troops < cost) return { ok: false, msg: `Not enough troops. You need ${cost}.` };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      const lost = Math.max(1, Math.ceil(cost * R.missPenalty));
      p.troops = Math.max(0, p.troops - lost);
      return miss(p, country, res, `Wrong name. Lost ${lost} troops.`);
    }
    delete misses[`${p.id}:${country}`];
    p.troops -= cost;
    if (!def) {
      W.owner[country] = p.id;
      W.garrison[country] = 3;
      W.changed[country] = Date.now();
      p.stats.claimed++;
      return { ok: true, msg: `Took ${COUNTRIES[country].name}.${res.typo ? ` (Spelled ${COUNTRIES[country].name}.)` : ""}`, grade: graded(country, res) };
    }
    W.sieges[country] = { country, attacker: p.id, defender: def, cost, started: Date.now(), ends: Date.now() + R.siegeMs, tries: 0 };
    log(`${p.name} laid siege to land held by ${W.players[def].name}.`);
    return { ok: true, msg: `Siege started. If ${W.players[def].name} can't name it in ${R.siegeMs / 1000}s, it's yours.`, grade: graded(country, res) };
  },

  defend(p, { country, answer }) {
    const s = W.sieges[country];
    if (!s || s.defender !== p.id) return { ok: false, msg: "No siege there." };
    if (s.tries >= 2) return { ok: false, msg: "Your defenders are out of chances." };
    const res = Answer.check(INDEX, answer, country);
    if (!res.ok) {
      s.tries++;
      return { ok: false, msg: s.tries >= 2 ? "Wrong again. The walls won't hold." : "Wrong. One more try.", grade: graded(country, res) };
    }
    delete W.sieges[country];
    W.garrison[country] = (W.garrison[country] || 0) + 5;
    W.changed[country] = Date.now();
    p.stats.defended++;
    const a = W.players[s.attacker];
    if (a) log(`${p.name} broke ${a.name}'s siege.`);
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
    return { ok: true, msg: `Charted ${WATERS[water].name}. Its coasts are in reach.`, grade: graded(water, res) };
  },

  build(p, { country, facility: type }) { // not "type": that field names the move itself
    if (W.owner[country] !== p.id) return { ok: false, msg: "Not your land." };
    if (!FAC[type]) return { ok: false, msg: "Unknown building." };
    if ((W.fac[country] || {})[type]) return { ok: false, msg: "Already built." };
    if (type === "port" && !COAST[country].length) return { ok: false, msg: "Landlocked. No port." };
    const cost = facCost(p.id, type);
    if (p.gold < cost) return { ok: false, msg: `Needs ${cost} gold.` };
    p.gold -= cost;
    W.fac[country] = { ...(W.fac[country] || {}), [type]: 1 };
    return { ok: true, msg: `Built.` };
  },

  reinforce(p, { country, amount }) {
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

  hint(p, { key }) {
    if (!PLACES[key]) return { ok: false, msg: "Select something to name first." };
    if (p.hints <= 0) return { ok: false, msg: "No hint tokens. A Map Office makes them." };
    p.hints--;
    const n = PLACES[key].name;
    return { ok: true, msg: "Hint: " + n.split("").map((ch, i) => (i === 0 ? ch : /[a-z]/i.test(ch) ? "_" : ch === " " ? "  " : ch)).join(" ") + `  (${n.replace(/[^a-z]/gi, "").length})`, assisted: key };
  },
};

// ---------- clock ----------
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  for (const p of Object.values(W.players)) {
    if (!landsOf(p.id).length) continue;
    const r = rates(p.id), f = online(p.id) ? 1 : R.offlineIncome;
    p.gold = Math.min(R.goldCap, p.gold + r.gold * dt * f);
    p.troops = Math.min(R.troopCap, p.troops + r.troops * dt * f);
    const offices = landsOf(p.id).filter((k) => (W.fac[k] || {}).office).length;
    if (offices && p.hints < R.hintMax) {
      p.hintClock = (p.hintClock || 0) + dt * offices * f;
      if (p.hintClock >= R.officeEverySec) { p.hintClock -= R.officeEverySec; p.hints++; }
    }
  }
  for (const s of Object.values(W.sieges)) {
    if (now < s.ends) continue;
    delete W.sieges[s.country];
    if (W.owner[s.country] !== s.defender) continue;
    const a = W.players[s.attacker], d = W.players[s.defender];
    W.owner[s.country] = s.attacker;
    W.garrison[s.country] = Math.max(3, Math.floor(s.cost * 0.3));
    if (W.fac[s.country]) delete W.fac[s.country].fort;
    W.changed[s.country] = now;
    if (a) a.stats.taken++;
    if (d && d.home === s.country) d.home = landsOf(d.id)[0] || null;
    if (a && d) log(`${a.name} took a country from ${d.name}.`);
    if (d && !landsOf(d.id).length) { log(`${d.name}'s empire has fallen.`); d.home = null; }
  }
  const claimed = Object.keys(W.owner).length;
  if (!W.doom && claimed >= endAt()) {
    W.doom = { started: now, ends: now + R.endWarnMs };
    log(`${claimed} of ${TOTAL} countries are claimed. Nuclear war in ${Math.round(R.endWarnMs / 1000)} seconds.`);
  }
  if (W.doom && now >= W.doom.ends) endSimulation(now);
  broadcast();
  save();
}, 1000);

// ---------- live updates ----------
function publicState() {
  const now = Date.now();
  return {
    now,
    players: Object.values(W.players).map((p) => ({
      id: p.id, name: p.name, color: p.color, gold: Math.floor(p.gold), troops: Math.floor(p.troops), hints: p.hints,
      lands: landsOf(p.id).length, home: p.home, online: online(p.id), shieldUntil: p.shieldUntil || 0,
      rates: rates(p.id), stats: p.stats, wins: p.wins || 0,
    })),
    sim: W.sim, doom: W.doom, lastEnd: W.lastEnd, endAt: endAt(), total: TOTAL,
    owner: W.owner, garrison: W.garrison, fac: W.fac, charted: W.charted,
    sieges: Object.values(W.sieges), changed: W.changed, log: W.log.slice(-8),
    costs: Object.fromEntries(Object.keys(W.owner).map((k) => [k, attackCost(k)])),
    rules: { siegeMs: R.siegeMs, recaptureMs: R.recaptureMs, shieldMs: R.shieldMs, endWarnMs: R.endWarnMs },
  };
}
function privateState(pid) {
  const p = W.players[pid];
  if (!p) return null;
  return {
    id: p.id, claimCost: claimCost(pid), chartCost: chartCost(pid),
    facCost: Object.fromEntries(Object.keys(FAC).map((t) => [t, facCost(pid, t)])),
    cooldown: Object.fromEntries(Object.keys(cooldown).filter((k) => k.startsWith(pid + ":") && cooldown[k] > Date.now()).map((k) => [k.split(":")[1], cooldown[k]])),
  };
}
function send(res, obj) { res.write(`data: ${JSON.stringify(obj)}\n\n`); }
function broadcast() {
  const pub = publicState();
  for (const [pid, set] of streams) for (const res of set) send(res, { pub, me: privateState(pid) });
  for (const res of anon) send(res, { pub, me: null });
}
let pending = null;
function broadcastSoon() { if (!pending) pending = setTimeout(() => { pending = null; broadcast(); }, 60); }

// ---------- http ----------
const byToken = (tok) => Object.values(W.players).find((p) => p.token === tok && tok);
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
    if (req.method === "GET" && url.pathname === "/api/hello") {
      return json(res, 200, { ok: true, players: Object.keys(W.players).length, online: [...streams.values()].filter((s) => s.size).length });
    }
    if (req.method === "GET" && url.pathname === "/api/stream") {
      const p = byToken(url.searchParams.get("token"));
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 2000\n\n");
      const set = p ? (streams.get(p.id) || streams.set(p.id, new Set()).get(p.id)) : anon;
      set.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 20e3);
      req.on("close", () => { clearInterval(ping); set.delete(res); broadcastSoon(); });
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
      if (Object.keys(W.players).length >= 60) return json(res, 403, { ok: false, msg: "The world is full (60 players)." });
      const used = new Set(Object.values(W.players).map((p) => p.color));
      const color = R.palette.find((c) => !used.has(c)) || R.palette[Object.keys(W.players).length % R.palette.length];
      const p = {
        id: crypto.randomBytes(5).toString("hex"), token: crypto.randomBytes(18).toString("hex"), name, color,
        gold: R.startGold, troops: R.startTroops, hints: 1, hintClock: 0, home: null, shieldUntil: 0, joined: Date.now(),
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
      const out = fn(p, b);
      save(); broadcastSoon();
      return json(res, 200, out);
    }
    res.writeHead(404); res.end("not found");
  } catch (e) {
    json(res, 400, { ok: false, msg: "Bad request." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  const addrs = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a.address);
  console.log(`Name & Claim world is running.`);
  console.log(`  You:      http://localhost:${PORT}`);
  for (const a of addrs) console.log(`  Friends:  http://${a}:${PORT}   (same Wi-Fi)`);
  console.log(`  Simulation ${String(W.sim).padStart(2, "0")}, ${endAt()} of ${TOTAL} claimed ends it. Players saved: ${Object.keys(W.players).length}. Ctrl+C to stop; the world is kept in server/world.json.`);
});
