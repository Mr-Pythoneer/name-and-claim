// World War rules, shared by the page (solo and the shared world) and the server.
// Troops live in countries. To attack you send an army from one of your countries; it travels across the map by
// land, by sea or by air, and when it arrives a battle runs for a while instead of the country flipping at once.
// Distances are in map units (src/map.js draws the world 1000 wide); COUNTRY_XY / WATER_XY come from src/data/geo.js.
(function () {
  const E = window.ECON;
  const XY = () => window.COUNTRY_XY || {};
  const WXY = () => window.WATER_XY || {};
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // The map (src/map.js: Natural Earth, centred on 10°E, scale 181.38 around [500, 260]) is cut down the middle of
  // the Pacific at 170°W. Ships and planes may sail or fly off one side and come back in on the other: a path then
  // holds two edge points at the same height, one on each side, and that hop between them has no length.
  const K = 181.38478763684958, CX = 500, CY = 260;
  const neY = (f) => { const f2 = f * f, f4 = f2 * f2; return f * (1.007226 + f2 * (0.015085 + f4 * (-0.044475 + 0.028874 * f2 - 0.005916 * f4))); };
  const neL = (f) => { const f2 = f * f, f4 = f2 * f2; return 0.8707 - 0.131979 * f2 + f4 * (-0.013791 + f4 * (0.003971 * f2 - 0.001529 * f4)); };
  const halfMemo = new Map();
  function halfW(y) { // half the map's width at height y
    const r = Math.round(Math.max(2, Math.min(518, y)) * 2) / 2;
    if (halfMemo.has(r)) return halfMemo.get(r);
    let lo = -Math.PI / 2, hi = Math.PI / 2;
    const want = (CY - r) / K;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (neY(m) < want) lo = m; else hi = m; }
    const w = K * Math.PI * neL((lo + hi) / 2) - 0.6;
    halfMemo.set(r, w);
    return w;
  }
  const isJump = (p, q) => p[1] === q[1] && Math.abs(p[0] - q[0]) > 2 * halfW(p[1]) - 2;
  const segLen = (p, q) => (isJump(p, q) ? 0 : dist(p, q));
  // the shorter way from a to b: straight across the map, or off the nearer edge and in from the far one
  function wrapPath(a, b) {
    const direct = dist(a, b), right = a[0] > b[0]; // right: leave by the right edge, come in on the left
    let y = (a[1] + b[1]) / 2;
    for (let i = 0; i < 3; i++) { // cross at the height that splits the trip by how far each end is from its edge
      const w = halfW(y), da = Math.max(0.01, right ? CX + w - a[0] : a[0] - (CX - w)), db = Math.max(0.01, right ? b[0] - (CX - w) : CX + w - b[0]);
      y = a[1] + (b[1] - a[1]) * (da / (da + db));
    }
    y = Math.round(y * 2) / 2;
    const w = halfW(y), out = [right ? CX + w : CX - w, y], inn = [right ? CX - w : CX + w, y], len = dist(a, out) + dist(inn, b);
    return len < direct ? { path: [a, out, inn, b], len } : { path: [a, b], len: direct };
  }
  // join legs into one path, each the shorter way round
  function joinWrapped(points) {
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) for (const p of wrapPath(points[i - 1], points[i]).path.slice(1)) { const q = out[out.length - 1]; if (q[0] !== p[0] || q[1] !== p[1]) out.push(p); }
    return out;
  }

  const WAR = {
    // map units a second, and seconds to get going (loading ships, fuelling planes)
    speed: { land: 3.2, sea: 6, air: 20 },
    mobilize: { land: 2, sea: 4, air: 3 },
    airRange: 260,                       // an Airfield reaches this far
    airCap(level) { return 12 * Math.max(1, level); }, // troops one airlift can carry
    minSend: 1,
    airfield: { name: "Airfield", cost: 50, desc: "Bigger airlifts from here (with none, a flight carries only 6 troops)", war: true },
    // a Depot (trucks, rail, fuel) speeds up every army setting off from its country, and every hop of a planned route
    // that leaves from it
    depot: { name: "Depot", cost: 40, desc: "Armies setting off from here travel faster", war: true },
    depotBoost: 0.25,                        // +25% speed a level
    depotMult(level) { return 1 + WAR.depotBoost * (level || 0); },
    maxStops: 6,                             // countries a planned route can pass through

    // what sending costs in supplies: food, fuel and ships
    sendSupplies(n, via) { return Math.ceil(n * 0.15 + (via === "sea" ? 2 : via === "air" ? 4 : 0)); },

    // troops guarding an unclaimed country: bigger countries have more people to fight back
    neutralGarrison(area) { return Math.round(4 + 7 * E.sizeFactor(area || 150000)); },
    // a freshly founded capital
    startGarrison: 15,
    // each country grows its own troops (its yield plus its Barracks); the shared world uses the same numbers
    growth(yieldTroops, barracksLevel) { return yieldTroops + E.barracksTroops(barracksLevel) * 0.6; },

    // ---- routes ----
    // ways an army can get from `from` to `to`. ctx: { land(a) -> Set of neighbours, coasts(k) -> [water keys],
    // seaOpen(w) -> bool (charted), port(k) -> level, airfield(k) -> level, depot(k) -> level (optional),
    // slow(from, to, via) -> speed multiplier for the season (optional), own(k) -> yours (the player's ctx only),
    // ok(k) -> can be marched through (not nuked, in the campaign) }
    routes(from, to, ctx) {
      const out = [];
      const a = XY()[from], b = XY()[to];
      if (!a || !b || from === to) return out;
      const m = WAR.depotMult(ctx.depot ? ctx.depot(from) : 0) * (ctx.speed || 1); // speed: Logistics research
      const sl = (via) => (ctx.slow ? ctx.slow(from, to, via) : 1); // slow: hard winter and mud (src/data/seasons.js)
      if (ctx.land(from).has(to)) out.push(WAR.route("land", [a, b], null, m * sl("land")));
      else if (ctx.own && ctx.own(from)) { // march across your own countries, and up to 2 others, to one that borders it
        const lp = WAR.landPath(from, to, ctx);
        if (lp) out.push({ ...WAR.route("land", lp.keys.map((k) => XY()[k]), null, m * sl("land") * lp.mult), keys: lp.keys, ...(lp.foreign ? { foreign: lp.foreign } : {}) });
      }
      // ships sail from any coast; without a Port, or across a sea you haven't charted, they're slower
      if (ctx.coasts(from).length) {
        const shared = ctx.coasts(from).filter((w) => ctx.coasts(to).includes(w));
        const port = ctx.port(from);
        let best = null;
        for (const w of shared) {
          const pts = WXY()[w] || [];
          if (!pts.length) continue;
          // sail out to one marker and in from another (or the same one), whichever trip is shortest
          // (each leg the shorter way round the map: the Pacific is split between its two edges)
          let path = null, len = Infinity;
          for (const p1 of pts) for (const p2 of pts) {
            const l = wrapPath(a, p1).len + (p1 === p2 ? 0 : wrapPath(p1, p2).len) + wrapPath(p2, b).len;
            if (l < len) { len = l; path = joinWrapped(p1 === p2 ? [a, p1, b] : [a, p1, p2, b]); }
          }
          // a big ocean's markers sit mid-ocean; for two nearby coasts, bow out toward the sea instead of crossing it
          const wd = wrapPath(a, b), direct = wd.len;
          if (len > direct * 1.6 && wd.path.length > 2) path = wd.path; // near each other across the map's edge
          else if (len > direct * 1.6) {
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const m = pts.reduce((q, p) => (dist(p, mid) < dist(q, mid) ? p : q));
            const pull = Math.min(0.45, (direct * 0.35) / Math.max(1, dist(m, mid)));
            path = [a, [mid[0] + (m[0] - mid[0]) * pull, mid[1] + (m[1] - mid[1]) * pull], b];
          }
          const open = ctx.seaOpen(w);
          const r = WAR.route("sea", path, w, m * sl("sea") * (port ? 1 : WAR.noPort) * (open ? 1 : WAR.uncharted));
          if (!port) r.noPort = true;
          if (!open) r.uncharted = true;
          if (!best || r.secs < best.secs) best = r;
        }
        if (best) out.push(best);
      }
      const af = ctx.airfield(from);
      const fly = wrapPath(a, b);
      // planes fly from anywhere in range; an Airfield carries bigger loads (solo rivals, with no ctx.own, never fly)
      if (fly.len <= WAR.airRange && (af || ctx.own)) out.push({ ...WAR.route("air", fly.path, null, m * sl("air")), cap: af ? WAR.airCap(af) : WAR.airNoField, ...(af ? {} : { noField: true }) });
      return out.sort((x, y) => x.secs - y.secs);
    },
    noPort: 0.6,      // ships setting off from a coast with no Port go this much as fast
    uncharted: 0.7,   // and across a sea you haven't charted
    foreignMarch: 0.7, // armies marching through other countries' land
    passMax: 2,       // how many other countries an army can march through on its way
    airNoField: 6,    // troops one airlift carries from a country with no Airfield
    VIAS: ["land", "sea", "air"],
    // why an army can't go from `from` to `to` by `via` (routes(...) has none of that kind): the words for the button
    whyNot(from, to, via, ctx) {
      if (via === "land") return ctx.land(from).has(to) ? "" : "No way over land: it's across the sea or too far through other countries";
      if (via === "sea") return !ctx.coasts(from).length ? "No coast here to sail from" : !ctx.coasts(to).length ? "It has no coast" : "No sea touches both coasts";
      return `Too far to fly (${WAR.airRange} at most)`;
    },
    // the fastest march from `from` to `to` through your own countries (ctx.own) and at most passMax others; other
    // countries' land is slower (foreignMarch). { keys: [from, ..., to], mult: speed multiplier, foreign: countries
    // crossed that aren't yours } or null. The search from `to` is kept on ctx.memo when given. ctx.ok(k): can be crossed.
    landPath(from, to, ctx) {
      const memo = ctx.memo || {};
      let t = memo["land:" + to];
      if (!t) {
        const P = XY(), ok = (k) => !!P[k] && (!ctx.ok || ctx.ok(k)), M = WAR.passMax;
        const d = {}, next = {}, heap = [];
        const push = (n, c) => {
          heap.push([c, n]);
          for (let i = heap.length - 1; i > 0;) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; }
        };
        const pop = () => {
          const top = heap[0], last = heap.pop();
          if (heap.length) {
            heap[0] = last;
            for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; }
          }
          return top;
        };
        // states "key|n": at country key having crossed n countries not your own; cost is marching time (distance,
        // stretched in other countries' land)
        const step = (n, c, used, from) => {
          const own = ctx.own(n), u = used + (own ? 0 : 1);
          if (u > M) return;
          const id = n + "|" + u, nc = c + dist(P[from], P[n]) / (own ? 1 : WAR.foreignMarch);
          if (d[id] == null || nc < d[id]) { d[id] = nc; next[id] = from === to ? to : from + "|" + used; push(id, nc); }
        };
        if (ok(to)) for (const n of ctx.land(to)) if (ok(n)) step(n, 0, 0, to);
        const done = new Set();
        while (heap.length) {
          const [c, id] = pop();
          if (done.has(id) || c > d[id]) continue;
          done.add(id);
          const [k, used] = [id.slice(0, id.lastIndexOf("|")), +id.slice(id.lastIndexOf("|") + 1)];
          for (const n of ctx.land(k)) if (n !== to && ok(n)) step(n, c, used, k);
        }
        t = memo["land:" + to] = { d, next };
      }
      // `from` is yours, so it adds nothing to the count: take its best state
      let best = null;
      for (let u = 0; u <= WAR.passMax; u++) { const id = from + "|" + u; if (t.d[id] != null && (!best || t.d[id] < t.d[best])) best = id; }
      if (!best) return null;
      const keys = [from];
      let id = best;
      while (id !== to && keys.length < 400) { id = t.next[id]; keys.push(id === to ? to : id.slice(0, id.lastIndexOf("|"))); }
      let len = 0;
      for (let i = 1; i < keys.length; i++) len += dist(XY()[keys[i - 1]], XY()[keys[i]]);
      const foreign = keys.slice(1, -1).filter((k) => !ctx.own(k));
      return { keys, mult: len / Math.max(0.001, t.d[best]), foreign };
    },
    // the quickest way over land from `from` to a country of yours bordering `to`, through only your own countries
    // (ctx.own(k): yours). Keys from `from` to `to`, or null. The search from `to` is kept on ctx.memo when given.
    ownLandPath(from, to, ctx) {
      const memo = ctx.memo || {};
      let t = memo["own:" + to];
      if (!t) {
        const d = {}, next = {}, done = new Set(), open = [];
        for (const n of ctx.land(to)) if (ctx.own(n) && XY()[n]) { d[n] = dist(XY()[n], XY()[to]); next[n] = to; open.push(n); }
        while (open.length) {
          let bi = 0;
          for (let i = 1; i < open.length; i++) if (d[open[i]] < d[open[bi]]) bi = i;
          const k = open.splice(bi, 1)[0];
          if (done.has(k)) continue;
          done.add(k);
          for (const n of ctx.land(k)) {
            if (done.has(n) || n === to || !ctx.own(n) || !XY()[n]) continue;
            const nd = d[k] + dist(XY()[k], XY()[n]);
            if (d[n] == null || nd < d[n]) { d[n] = nd; next[n] = k; open.push(n); }
          }
        }
        t = memo["own:" + to] = { d, next };
      }
      if (t.d[from] == null) return null;
      const keys = [from];
      while (keys[keys.length - 1] !== to && keys.length < 400) keys.push(t.next[keys[keys.length - 1]]);
      return keys;
    },
    wrapPath, segLen, joinWrapped,
    // mult: speed multiplier (a Depot where it sets off)
    route(via, path, water, mult) {
      let d = 0;
      for (let i = 1; i < path.length; i++) d += segLen(path[i - 1], path[i]);
      return { via, path, water: water || null, dist: d, secs: Math.round((WAR.mobilize[via] + d / (WAR.speed[via] * (mult || 1))) * 10) / 10 };
    },
    // a planned route: stops = [from, stop, stop, ..., to], each hop one ordinary route (the fastest that isn't an
    // airlift, unless flying is the only way). Takes the long way on purpose, e.g. so it lands with another army.
    // Its kind (for clashes and the supply cost) is the boldest hop's: air, else sea, else land. null if a hop is impossible.
    // routesOf: how one hop is found (solo troop moves pass their own, which marches through your own land)
    chain(stops, ctx, routesOf = (a, b) => WAR.routes(a, b, ctx)) {
      if (!stops || stops.length < 2 || new Set(stops).size !== stops.length) return null;
      const hops = [];
      for (let i = 1; i < stops.length; i++) {
        const rs = routesOf(stops[i - 1], stops[i]);
        if (!rs.length) return null;
        hops.push(rs.find((r) => !r.cap) || rs[0]);
      }
      if (hops.length === 1) return hops[0];
      const path = [];
      for (const h of hops) for (const p of h.path) { const q = path[path.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) path.push(p); }
      const via = hops.some((h) => h.via === "air") ? "air" : hops.some((h) => h.via === "sea") ? "sea" : "land";
      const caps = hops.filter((h) => h.cap).map((h) => h.cap);
      return {
        via, path, water: (hops.find((h) => h.water) || {}).water || null, dist: hops.reduce((t, h) => t + h.dist, 0),
        secs: Math.round(hops.reduce((t, h) => t + h.secs, 0) * 10) / 10, ...(caps.length ? { cap: Math.min(...caps) } : {}),
        hops: hops.map((h) => h.via), stops: stops.slice(),
      };
    },

    // where an army is at time t (seconds on the same clock as dep/arr): [x, y, heading in degrees]
    posAt(army, t) {
      const p = army.path;
      const go = WAR.mobilize[army.via];
      const total = Math.max(0.001, army.arr - army.dep - go);
      const f = Math.max(0, Math.min(1, (t - army.dep - go) / total));
      let L = 0;
      const seg = [];
      for (let i = 1; i < p.length; i++) { const d = segLen(p[i - 1], p[i]); seg.push(d); L += d; }
      let want = f * L;
      for (let i = 0; i < seg.length; i++) {
        if (!seg[i] && i < seg.length - 1) continue; // the hop across the map's edge
        if (want <= seg[i] || i === seg.length - 1) {
          const u = seg[i] ? Math.min(1, want / seg[i]) : 1;
          const [x0, y0] = p[i], [x1, y1] = p[i + 1];
          return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI];
        }
        want -= seg[i];
      }
      const e = p[p.length - 1];
      return [e[0], e[1], 0];
    },

    // ---- battles ----
    // b = { country, att, def (owner id or null for unclaimed), a, d (troops), aStart, dStart, start,
    //       fort (level), aMorale, dMorale, aRally, dRally (true once that side named the country) }
    newBattle(o) {
      return { a: 0, d: 0, fort: 0, aMorale: E.moraleRest, dMorale: E.moraleRest, aRally: false, dRally: false, ...o, aStart: o.a, dStart: o.d, aPeak: o.a || 0, dPeak: o.d || 0 };
    },
    power(b) {
      const morale = (m) => 1 / E.costMult(m);          // 1.33 at 100 morale, 0.73 at 0
      const ap = morale(b.aMorale) * (b.aRally ? WAR.rally : 1) * (b.aBoost || 1); // aBoost, dBoost: research (Drill, Entrenchment)
      // a clash in the open (b.field) has no dug-in side
      const dp = morale(b.dMorale) * (b.dRally ? WAR.rally : 1) * (b.dBoost || 1) * (b.field ? 1 : WAR.defend + WAR.fortBonus * (b.fort || 0));
      return { ap, dp };
    },
    rally: 1.5,       // naming the country mid-battle: that side fights this much harder for the rest of it
    defend: 1.25,     // dug-in defenders
    fortBonus: 0.3,   // per Fort level
    lossRate: 0.05,   // share of the enemy's strength lost each second
    // advance a battle by dt seconds; returns "att", "def" or null while it goes on. A side that breaks (WAR.broken)
    // loses with troops left: b.broke is "a" or "d", and the caller sends the survivors back (WAR.fallback, retreatArmy)
    step(b, dt) {
      b.aPeak = Math.max(b.aPeak || 0, b.a); // reinforcements and waves that joined count
      b.dPeak = Math.max(b.dPeak || 0, b.d);
      const { ap, dp } = WAR.power(b);
      const hitA = Math.max(0.35, WAR.lossRate * b.d * dp) * dt; // what the attackers lose
      const hitD = Math.max(0.35, WAR.lossRate * b.a * ap) * dt;
      b.a = Math.max(0, b.a - hitA);
      b.d = Math.max(0, b.d - hitD);
      if (b.d < 0.5) { b.d = 0; return "att"; }
      if (b.a < 0.5) { b.a = 0; return "def"; }
      const br = WAR.broken(b);
      if (br) { b.broke = br; return br === "d" ? "att" : "def"; }
      return null;
    },
    // ---- retreat ----
    // An attacking army breaks when its troops fall below `breakAt` of the most it has had in this battle (b.aPeak).
    // Defenders never break: they fight for their country to the last man. In a clash in the open (b.field) both
    // sides are armies on the move, so either can break.
    breakAt: 0.3,
    breakNote: "Attackers fall back when they drop below 30% of their troops; defenders fight to the last man.",
    // "a" or "d": the side that has broken (the one further down if both have), or null
    broken(b) {
      const ra = b.a / Math.max(1, b.aPeak || b.a), rd = b.d / Math.max(1, b.dPeak || b.d);
      const ba = ra < WAR.breakAt, bd = !!b.field && rd < WAR.breakAt;
      return ba && bd ? (ra <= rd ? "a" : "d") : ba ? "a" : bd ? "d" : null;
    },
    // where defenders who broke in country k fall back to: the nearest country of their own (`own(c)`) next to it by
    // land, else the nearest one two land hops away through their own or allied land (`pass(c)`).
    // Returns the countries on the way, [k, ..., there], or null: nowhere to go, so they surrender.
    fallback(k, land, own, pass) {
      const p = (c) => XY()[c] || [0, 0];
      let best = null, bd = Infinity;
      for (const n of land(k)) if (own(n) && dist(p(k), p(n)) < bd) { bd = dist(p(k), p(n)); best = [k, n]; }
      if (best) return best;
      for (const n of land(k)) if (pass(n)) for (const m of land(n)) {
        if (m === k || !own(m)) continue;
        const l = dist(p(k), p(n)) + dist(p(n), p(m));
        if (l < bd) { bd = l; best = [k, n, m]; }
      }
      return best;
    },
    // the survivors of a side that broke, on their way back along `path` (map points). They set off at once, can't
    // be given new orders and fight no clashes on the way (WAR.meetings leaves them out). back: true, so an army whose
    // destination was lost meanwhile goes to the nearest land its owner still holds.
    retreatArmy({ id, owner, n, via, path, from, to }, t) {
      let d = 0;
      for (let i = 1; i < path.length; i++) d += segLen(path[i - 1], path[i]);
      return { id, owner, n, via: via || "land", path, dep: t - WAR.mobilize[via || "land"], arr: t + Math.max(0.5, d / WAR.speed[via || "land"]), from, to, retreat: true, back: true };
    },
    // the way an army came, from where it is at time t back to where it set off: [[x, y], ..., start]
    backPath(army, t) {
      const p = army.path, go = WAR.mobilize[army.via];
      const f = Math.max(0, Math.min(1, (t - army.dep - go) / Math.max(0.001, army.arr - army.dep - go)));
      let L = 0;
      const cum = [0];
      for (let i = 1; i < p.length; i++) { L += segLen(p[i - 1], p[i]); cum.push(L); }
      const [x, y] = WAR.posAt(army, t), out = [[x, y]];
      for (let i = p.length - 1; i >= 0; i--) if (cum[i] < f * L - 1e-6) out.push(p[i]);
      if (out.length < 2) out.push(p[0]);
      return out;
    },
    // what an enemy number looks like to someone who can't see it exactly: rounded to 5, never under 5 (fog of war)
    rough(n) { return Math.max(5, Math.round((n || 0) / 5) * 5); },
    // ---- armies that meet on the way ----
    // Two enemy armies on the same kind of route (tanks and tanks, ships and ships, planes and planes) that come this
    // close stop where they are and fight a clash: a battle in the open, with no defenders' bonus. The winner goes on
    // to where it was heading with whoever is left; the loser falls back the way it came once it breaks (WAR.broken). Either side can rally once by naming the place
    // it's fought over (the sea for ships, otherwise the nearest country either army is going to or coming from).
    meetDist: 9, // map units
    moving(a, t) { return !a.wait && t >= a.dep + WAR.mobilize[a.via] && t < a.arr; },
    // armies that have just met: [[armyA, armyB, [x, y]], ...]; foe(ownerA, ownerB) says whether they'd fight
    meetings(armies, t, foe) {
      const live = armies.filter((a) => WAR.moving(a, t) && !a.retreat).map((a) => ({ a, p: WAR.posAt(a, t) }));
      const out = [], used = new Set();
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const A = live[i], B = live[j];
        if (A.a.via !== B.a.via || A.a.owner === B.a.owner || used.has(A.a.id) || used.has(B.a.id)) continue;
        if (Math.abs(A.p[0] - B.p[0]) > WAR.meetDist || dist(A.p, B.p) > WAR.meetDist || !foe(A.a.owner, B.a.owner)) continue;
        used.add(A.a.id); used.add(B.a.id);
        out.push([A.a, B.a, [(A.p[0] + B.p[0]) / 2, (A.p[1] + B.p[1]) / 2]]);
      }
      return out;
    },
    placeOf(A, B, xy) {
      if (A.via === "sea") {
        if (A.water || B.water) return A.water || B.water;
        let best = null, bd = Infinity;
        for (const [k, pts] of Object.entries(WXY())) for (const p of pts) if (dist(p, xy) < bd) { bd = dist(p, xy); best = k; }
        if (best) return best;
      }
      let best = A.to, bd = Infinity;
      for (const k of [A.from, A.to, B.from, B.to]) { const p = XY()[k]; if (p && dist(p, xy) < bd) { bd = dist(p, xy); best = k; } }
      return best;
    },
    // where an army is now and the corners it still has to pass
    restPath(army, t) {
      const p = army.path, [x, y] = WAR.posAt(army, t), go = WAR.mobilize[army.via];
      const f = Math.max(0, Math.min(1, (t - army.dep - go) / Math.max(0.001, army.arr - army.dep - go)));
      const seg = [];
      let L = 0;
      for (let i = 1; i < p.length; i++) { const d = segLen(p[i - 1], p[i]); seg.push(d); L += d; }
      const out = [[x, y]];
      let walked = 0;
      for (let i = 0; i < seg.length; i++) { walked += seg[i]; if (walked > f * L + 1e-6) out.push(p[i + 1]); }
      if (out.length < 2) out.push(p[p.length - 1]);
      return out;
    },
    newClash(id, A, B, xy, t, aMorale, dMorale) {
      return { ...WAR.newBattle({ a: A.n, d: B.n, aMorale, dMorale }), id, field: true, xy: [xy[0], xy[1]], via: A.via,
        place: WAR.placeOf(A, B, xy), att: A.owner, def: B.owner, start: t, aTries: 0, dTries: 0,
        armyA: A, armyB: B, restA: WAR.restPath(A, t), restB: WAR.restPath(B, t) };
    },
    // the winner of a clash sets off again from where it fought, already loaded up
    resume(c, side, t) {
      const army = side === "a" ? c.armyA : c.armyB, rest = side === "a" ? c.restA : c.restB;
      const path = [c.xy, ...rest.slice(1)];
      let d = 0;
      for (let i = 1; i < path.length; i++) d += dist(path[i - 1], path[i]);
      return { ...army, n: Math.max(1, Math.round(side === "a" ? c.a : c.d)), path, dep: t - WAR.mobilize[army.via], arr: t + Math.max(0.5, d / WAR.speed[army.via]) };
    },
    // what goes out to the page: the clash without the armies' insides
    clashView(c) {
      return { id: c.id, field: true, xy: c.xy, via: c.via, place: c.place, att: c.att, def: c.def, a: Math.round(c.a * 10) / 10, d: Math.round(c.d * 10) / 10,
        aStart: c.aStart, dStart: c.dStart, aRally: c.aRally, dRally: c.dRally, aTries: c.aTries || 0, dTries: c.dTries || 0, start: c.start,
        aTo: c.armyA.to, dTo: c.armyB.to, aArmy: c.armyA.id, dArmy: c.armyB.id };
    },

    // a rough guess for the order screen: who wins, and roughly how long it takes
    // land: { mult, secs } (src/data/terrain.js): the attackers fight at mult for the first secs, landing from the sea or air
    // g: a capital guard among the defenders (they don't break while it stands)
    forecast(a, d, { fort = 0, aMorale = E.moraleRest, dMorale = E.moraleRest, aBoost = 1, dBoost = 1, land = null, g = 0 } = {}) {
      const b = WAR.newBattle({ a, d, fort, aMorale, dMorale, aBoost, dBoost, g });
      let t = 0, r = null;
      while (!r && t < 600) { if (land) b.aBoost = aBoost * (t < land.secs ? land.mult : 1); r = WAR.step(b, 0.5); t += 0.5; }
      return { win: r === "att", secs: t, left: Math.round(r === "att" ? b.a : b.d) };
    },
  };
  window.WAR = WAR;
})();
