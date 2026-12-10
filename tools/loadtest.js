// Load test for the shared-world server.
//   node server/server.js --reset --fast --save /tmp/load-world.json     (a scratch world, never your real one)
//   node tools/loadtest.js 250 8790 20                                     (players, port, seconds)
// Each fake player joins, keeps a live update stream open (gzip, like a browser) and makes a move every 3-5 s.
// --fast also lifts the one-join-per-1.5 s limit so the bots can all join from this one machine.
const http = require("http"), zlib = require("zlib"), vm = require("vm"), fs = require("fs"), path = require("path");
const N = +(process.argv[2] || 50), PORT = +(process.argv[3] || 8790), SECS = +(process.argv[4] || 20);
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/data/places.js"), "utf8"), ctx);
const C = Object.fromEntries(ctx.window.COUNTRY_ROWS.map(([k, , name]) => [k, name])), keys = Object.keys(C);
const agent = new http.Agent({ keepAlive: true, maxSockets: 4096 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const post = (p, body) => new Promise((res) => {
  const t0 = Date.now(), data = JSON.stringify(body);
  const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method: "POST", agent, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data) } }, (rs) => {
    let b = ""; rs.on("data", (c) => (b += c));
    rs.on("end", () => { try { res({ ms: Date.now() - t0, ...JSON.parse(b) }); } catch { res({ ms: Date.now() - t0, ok: false, msg: b.slice(0, 80) }); } });
  });
  r.on("error", (e) => res({ ms: Date.now() - t0, ok: false, msg: e.code })); r.end(data);
});
(async () => {
  const players = [];
  for (let i = 0; i < N; i += 25) {
    const batch = await Promise.all(Array.from({ length: Math.min(25, N - i) }, (_, j) => post("/api/join", { name: "Bot" + (i + j) })));
    for (const b of batch) if (b.ok) players.push(b); else console.log("join failed:", b.msg);
  }
  let bytes = 0, msgs = 0, streamErr = 0, measuring = false; const lag = [];
  await Promise.all(players.map((p) => new Promise((ok) => {
    p.req = http.get({ host: "127.0.0.1", port: PORT, path: "/api/stream?token=" + p.token, agent: false, headers: { "accept-encoding": "gzip" } }, (rs) => {
      let buf = ""; ok();
      rs.on("data", (c) => { bytes += c.length; });
      const body = rs.headers["content-encoding"] === "gzip" ? rs.pipe(zlib.createGunzip({ flush: zlib.constants.Z_SYNC_FLUSH })) : rs;
      body.on("data", (c) => {
        buf += c; let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const ev = buf.slice(0, i); buf = buf.slice(i + 2);
          if (ev.startsWith("data: ")) { msgs++; const m = /"now":(\d+)/.exec(ev); if (m && measuring) lag.push(Date.now() - +m[1]); }
        }
      });
    });
    p.req.on("error", () => { streamErr++; ok(); });
  })));
  await sleep(1500);
  const moveMs = []; let okMoves = 0, failMoves = 0;
  measuring = true; bytes = 0; msgs = 0; const t0 = Date.now();
  await Promise.all(players.map(async (p, i) => {
    await sleep(Math.random() * 4000);
    while (Date.now() - t0 < SECS * 1000) {
      const k = keys[(i * 7 + Math.floor(Math.random() * keys.length)) % keys.length];
      const r = await post("/api/move", { token: p.token, type: p.home ? "claim" : "found", country: k, answer: C[k] });
      moveMs.push(r.ms); if (r.ok) { okMoves++; if (!p.home) p.home = k; } else failMoves++;
      await sleep(3000 + Math.random() * 2000);
    }
  }));
  const secs = (Date.now() - t0) / 1000;
  console.log(JSON.stringify({
    players: players.length, streamErrors: streamErr, seconds: Math.round(secs), movesPerSec: +((okMoves + failMoves) / secs).toFixed(1),
    moveReplyMs: { p50: pct(moveMs, 0.5), p95: pct(moveMs, 0.95), max: pct(moveMs, 1) },
    updateDelayMs: { p50: pct(lag, 0.5), p95: pct(lag, 0.95), max: pct(lag, 1) },
    perPlayerKBps: +(bytes / 1024 / secs / players.length).toFixed(1), totalMBps: +(bytes / 1048576 / secs).toFixed(2),
  }, null, 1));
  for (const p of players) p.req.destroy();
  process.exit(0);
})();
