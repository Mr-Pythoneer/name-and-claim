#!/usr/bin/env node
// Data sanity checks: every place resolves to a map shape or marker, every campaign's land+sea
// graph is connected, aliases don't collide, and the answer matcher behaves.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ["src/data/places.js", "src/data/links.js", "src/data/full-links.js", "src/data/full.js", "src/data/geo.js", "src/data/calendar.js", "src/data/economy.js", "src/data/stats.js", "src/data/disasters.js", "src/answer.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx);
}
const W = ctx.window;
const A = W.Answer;
let fails = 0;
const fail = (m) => { fails++; console.log("FAIL", m); };

const countries = W.COUNTRY_ROWS.map(([key, id, name, region, aliases]) => ({ key, id, name, region, aliases }));
const waters = W.WATER_ROWS;
const byKey = Object.fromEntries(countries.map((c) => [c.key, c]));

// counts
const per = {};
countries.forEach((c) => (per[c.region] = (per[c.region] || 0) + 1));
const want = { americas: 16, europe: 20, asia: 16, africa: 20, oceania: 4 };
for (const r in want) if (per[r] !== want[r]) fail(`region ${r} has ${per[r]}, want ${want[r]}`);
if (waters.length !== 15) fail(`waters = ${waters.length}, want 15`);
if (new Set(countries.map((c) => c.key)).size !== 76) fail("duplicate country keys");

// shapes
const topo = JSON.parse(fs.readFileSync(path.join(root, "vendor/countries-50m.json"), "utf8"));
const ids = new Set(topo.objects.countries.geometries.map((g) => g.id));
for (const c of countries) if (!ids.has(c.id)) fail(`no shape for ${c.name} (${c.id})`);

// references
for (const [a, b] of W.LAND_LINKS) for (const k of [a, b]) if (!byKey[k]) fail(`link to unknown ${k}`);
for (const w of waters) {
  if (!w.markers.length) fail(`${w.name} has no marker`);
  for (const k of w.coasts) if (!byKey[k]) fail(`${w.name} coast unknown ${k}`);
}
const seen = new Set();
for (const [a, b] of W.LAND_LINKS) {
  const id = [a, b].sort().join("|");
  if (seen.has(id)) fail(`duplicate link ${id}`);
  seen.add(id);
}

// connectivity per campaign (land links + any water)
const campaigns = {
  world: { regions: ["americas", "europe", "asia", "africa", "oceania"], waters: waters.map((w) => w.key) },
  americas: { regions: ["americas"], waters: W.REGION_WATERS.americas },
  europe: { regions: ["europe"], waters: W.REGION_WATERS.europe },
  asia_oceania: { regions: ["asia", "oceania"], waters: W.REGION_WATERS.asia_oceania },
  africa: { regions: ["africa"], waters: W.REGION_WATERS.africa },
};
for (const [name, cfg] of Object.entries(campaigns)) {
  const set = new Set(countries.filter((c) => cfg.regions.includes(c.region)).map((c) => c.key));
  const adj = {};
  set.forEach((k) => (adj[k] = new Set()));
  for (const [a, b] of W.LAND_LINKS) if (set.has(a) && set.has(b)) { adj[a].add(b); adj[b].add(a); }
  for (const w of waters.filter((w) => cfg.waters.includes(w.key))) {
    const cs = w.coasts.filter((k) => set.has(k));
    if (cs.length < 1) fail(`${name}: ${w.name} touches no campaign country`);
    for (const a of cs) for (const b of cs) if (a !== b) adj[a].add(b);
  }
  const start = [...set][0];
  const stack = [start], vis = new Set([start]);
  while (stack.length) for (const n of adj[stack.pop()]) if (!vis.has(n)) { vis.add(n); stack.push(n); }
  const missing = [...set].filter((k) => !vis.has(k));
  if (missing.length) fail(`${name}: unreachable ${missing.join(", ")}`);
  console.log(`campaign ${name}: ${set.size} countries, ${cfg.waters.length} waters, connected=${!missing.length}`);
}

// alias collisions: no form of one place may be within typo tolerance of another place's form
const places = [...countries, ...waters];
const index = A.buildIndex(places);
for (const a of index.forms) for (const b of index.forms) {
  if (a.key >= b.key) continue;
  const d = A.lev(a.form, b.form);
  if (d <= Math.max(A.tolerance(a.form.length), A.tolerance(b.form.length))) {
    if (d === 0) fail(`alias collision "${a.form}" ${a.key}/${b.key}`);
    else console.log(`note: "${a.form}" (${a.key}) ~ "${b.form}" (${b.key}) d=${d}: exact match wins`);
  }
}

// matcher behaviour
const cases = [
  ["usa", "united states", true], ["usa", "America", true], ["uk", "Great Britain", true],
  ["drcongo", "Democratic Republic of the Congo", true], ["czechia", "czech republic", true],
  ["brazil", "brazli", true], ["philippines", "phillipines", true], ["madagascar", "madagaskar", true],
  ["nigeria", "niger", false], ["niger", "nigeria", false], ["iran", "iraq", false], ["iraq", "iran", false],
  ["sudan", "sudan", true], ["stlawrence", "st. lawerence river", true], ["redsea", "Red sea", true],
  ["southern", "Southern Ocean", true], ["southern", "antarctic ocean", true], ["persiangulf", "persian gulf", true],
  ["saudi", "saudia arabia", true], ["uganda", "ugunda", true], ["southkorea", "south korea", true],
  ["southafrica", "south africa", true], ["southafrica", "somalia", false], ["austria", "australia", false],
  ["greenland", "green land", true], ["costarica", "Costa rica", true], ["peru", "pero", false],
];
for (const [key, typed, want] of cases) {
  const r = A.check(index, typed, key);
  if (r.ok !== want) fail(`check("${typed}" → ${key}) = ${r.ok}, want ${want}`);
}
// the entire-world map: shapes, connectivity, names
{
  const F = W.buildMapset("full");
  const all = F.COUNTRY_ROWS.map(([key, id, name, region, aliases]) => ({ key, id, name, region, aliases }));
  const keys = new Set(all.map((c) => c.key));
  if (keys.size !== all.length) fail("full map: duplicate country keys");
  const names = new Set(topo.objects.countries.geometries.map((g) => g.properties.name));
  for (const c of all) if (c.id ? !ids.has(c.id) : !Object.values(F.SHAPE_MERGE).includes(c.key)) fail(`full map: no shape for ${c.name}`);
  for (const [n, k] of Object.entries(F.SHAPE_MERGE)) { if (!names.has(n)) fail(`full map: no shape named ${n}`); if (!keys.has(k)) fail(`full map: merge into unknown ${k}`); }
  for (const r of all) if (!want[r.region]) fail(`full map: ${r.name} has unknown region ${r.region}`);
  const adj = {}; keys.forEach((k) => (adj[k] = new Set()));
  for (const [a, b] of F.LAND_LINKS) { if (!keys.has(a) || !keys.has(b)) { fail(`full map: link ${a}-${b}`); continue; } adj[a].add(b); adj[b].add(a); }
  for (const w of F.WATER_ROWS) for (const a of w.coasts) { if (!keys.has(a)) fail(`full map: ${w.name} coast ${a}`); for (const b of w.coasts) if (a !== b && keys.has(a) && keys.has(b)) adj[a].add(b); }
  const st = ["france"], vis = new Set(st);
  while (st.length) for (const n of adj[st.pop()]) if (!vis.has(n)) { vis.add(n); st.push(n); }
  const lost = [...keys].filter((k) => !vis.has(k));
  if (lost.length) fail(`full map: unreachable ${lost.join(", ")}`);
  const fidx = A.buildIndex([...all, ...F.WATER_ROWS]);
  const exact = new Map();
  for (const f of fidx.forms) { const o = exact.get(f.form); if (o && o !== f.key) fail(`full map: name "${f.form}" is both ${o} and ${f.key}`); exact.set(f.form, f.key); }
  for (const [key, typed, ok] of [["guinea", "guinea", true], ["guyana", "guinea", false], ["congo", "congo", true], ["drcongo", "drc", true],
    ["northkorea", "north korea", true], ["southkorea", "korea", true], ["mali", "malta", false], ["austria", "austria", true], ["niger", "nigeria", false],
    ["eswatini", "swaziland", true], ["myanmar", "burma", true], ["ivorycoast", "ivory coast", true], ["dominica", "dominican republic", false]]) {
    const r = A.check(fidx, typed, key);
    if (r.ok !== ok) fail(`full map: check("${typed}" -> ${key}) = ${r.ok}, want ${ok}`);
  }
  console.log(`entire world: ${keys.size} countries, ${F.LAND_LINKS.length} borders, connected=${!lost.length}`);
}
// every country on either map has an area (tools/make_geo.js), so its yields can be worked out
for (const [k] of W.COUNTRY_ROWS.concat(W.EXTRA_ROWS)) if (!(W.COUNTRY_AREA[k] > 0)) fail(`no area for ${k}: run node tools/make_geo.js`);
// World War seasons (src/data/seasons.js): January is hard winter in the far north, summer in Australia; building times
for (const f of ["src/data/calendar.js", "src/data/seasons.js"]) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx);
{
  const SE = W.SEASONS, jan = 0;
  for (const k of ["russia", "canada", "finland", "norway", "sweden"]) if (!SE.hard(k, jan)) fail(`seasons: ${k} should have a hard winter in January`);
  if (SE.hard("australia", jan) || W.CAL.season("australia", jan) !== "summer") fail("seasons: January should be summer in Australia");
  if (SE.hard("russia", 6)) fail("seasons: no hard winter in Russia in July");
  const want = { 1: 20, 5: 72, 10: 126 };
  for (const l in want) if (SE.buildSecs("market", +l) !== want[l]) fail(`seasons: level ${l} takes ${SE.buildSecs("market", +l)} s, want ${want[l]}`);
  if (W.CAL.at(SE.jumpTo(0, jan)).m !== jan) fail("seasons: date jump to January lands in the wrong month");
}
// natural disasters (src/data/disasters.js): every country on either map has hazards, written out or from the rules,
// with real types, positive weights and months that parse, and something can happen there at some time of year
{
  const DIS = W.DIS, all = W.COUNTRY_ROWS.concat(W.EXTRA_ROWS).map((r) => r[0]), keys = new Set(all);
  let hand = 0;
  for (const k of Object.keys(DIS.HAND)) if (!keys.has(k)) fail(`disasters: hazards written for unknown country ${k}`);
  for (const k of all) {
    if (DIS.handWritten(k)) hand++;
    const hs = DIS.hazards(k);
    if (!hs.length) { fail(`disasters: no hazards for ${k}`); continue; }
    for (const h of hs) {
      if (!DIS.TYPES[h.type]) fail(`disasters: ${k} has unknown type ${h.type}`);
      if (!(h.w > 0)) fail(`disasters: ${k} ${h.type} has weight ${h.w}`);
      if (!/^(all|summer|winter|spring|autumn|wet|dry|(1[0-2]|[1-9])(-(1[0-2]|[1-9]))?(,(1[0-2]|[1-9])(-(1[0-2]|[1-9]))?)*)$/.test(h.spec)) fail(`disasters: ${k} ${h.type} has bad months "${h.spec}"`);
    }
    let year = 0;
    for (let m = 0; m < 12; m++) year += DIS.weight(k, m);
    if (!(year > 0)) fail(`disasters: nothing can ever happen in ${k}`);
  }
  for (const [t, d] of Object.entries(DIS.TYPES)) if (!(d.sev[0] >= 0.1 && d.sev[1] <= 0.75 && d.sev[0] < d.sev[1]) || !d.label || !d.a) fail(`disasters: type ${t} is incomplete`);
  console.log(`disasters: ${all.length} countries have hazards, ${hand} written out by hand, ${all.length - hand} from the rules`);
}
// World War population and economy (src/data/stats.js): every country on either map has both, nothing extra, and
// the yields keep their order (the most people train the most troops, the biggest economy makes the most gold)
{
  const ST = W.STATS, all = W.COUNTRY_ROWS.concat(W.EXTRA_ROWS).map((r) => r[0]), keys = new Set(all);
  if (all.length !== 198) fail(`stats: ${all.length} countries on the full map, want 198`);
  for (const k of all) {
    if (!(ST.POP[k] > 0)) fail(`stats: no population for ${k}`);
    if (!(ST.GDP[k] > 0)) fail(`stats: no economy size for ${k}`);
  }
  for (const k of Object.keys(ST.POP).concat(Object.keys(ST.GDP))) if (!keys.has(k)) fail(`stats: figures for unknown country ${k}`);
  const y = (k) => ST.yieldOf(k, { area: W.COUNTRY_AREA[k], coasts: 1 });
  if (!(y("india").troops > 4 * y("mongolia").troops)) fail("stats: India should train far more troops than Mongolia");
  if (!(y("germany").troops > y("mongolia").troops)) fail("stats: Germany should train more troops than Mongolia");
  if (!(y("usa").gold > y("china").gold && y("china").gold > y("india").gold)) fail("stats: the USA should make the most gold");
  if (!(ST.neutralGarrison("china") > ST.neutralGarrison("iceland"))) fail("stats: China should be harder to take than Iceland");
  for (const k of all) for (const f of ["troops", "gold", "supplies"]) if (!(y(k)[f] > 0)) fail(`stats: ${k} yields no ${f}`);
}
// terrain (src/data/terrain.js): every country on either map has one, hand-written keys are real and listed once
vm.runInContext(fs.readFileSync(path.join(root, "src/data/terrain.js"), "utf8"), ctx);
{
  const T = W.TERRAIN, all = W.COUNTRY_ROWS.concat(W.EXTRA_ROWS).map((r) => r[0]), keys = new Set(all), seen = new Set(), count = {};
  if (all.length !== 198) fail(`terrain: expected 198 countries, found ${all.length}`);
  for (const [kind, list] of Object.entries(T.HAND)) {
    if (!T.KINDS[kind]) fail(`terrain: unknown kind ${kind}`);
    for (const k of list) { if (!keys.has(k)) fail(`terrain: written for unknown country ${k}`); if (seen.has(k)) fail(`terrain: ${k} listed twice`); seen.add(k); }
  }
  for (const k of all) { const t = T.of(k); if (!T.KINDS[t]) fail(`terrain: no terrain for ${k}`); count[t] = (count[t] || 0) + 1; }
  const want = { afghanistan: "mountains", switzerland: "mountains", peru: "mountains", drcongo: "jungle", png: "jungle", saudi: "desert", egypt: "desert",
    finland: "forest", sweden: "forest", poland: "plains", argentina: "plains", kazakhstan: "plains", france: "mixed" };
  for (const [k, t] of Object.entries(want)) if (T.of(k) !== t) fail(`terrain: ${k} is ${T.of(k)}, want ${t}`);
  if (T.legSpeed("afghanistan", "pakistan", "land") !== 0.7 || T.legSpeed("poland", "germany", "land") !== 1.15 || T.legSpeed("poland", "ukraine", "sea") !== 1) fail("terrain: leg speeds are off");
  if (!T.summer("saudi", 6) || T.summer("saudi", 0) || !T.summer("niger", 6) || !T.summer("namibia", 0)) fail("terrain: desert summers are off");
  console.log(`terrain: ${all.length} countries, ${seen.size} written out by hand (${Object.entries(count).map(([t, n]) => `${t} ${n}`).join(", ")})`);
}
console.log(fails ? `${fails} problem(s)` : "all data checks passed");
process.exit(fails ? 1 : 0);
