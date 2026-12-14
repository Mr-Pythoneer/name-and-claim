// The Empire list: every country you hold, the ones that need you first. Opened from the Empire button in the
// top bar, in a solo campaign (game.js) and in the shared world (world.js). Each mode registers a provider in
// window.EmpireProviders[mode]:
//   active()    -> bool: you're playing and hold land
//   rows()      -> [{ k, named, capital, troops, rate, happy, flags: [{ lv: 3|2|1, t }], acts: [{ a, label }] }]
//                  named is false while the country's name is the answer to something (a revolt, a disaster to
//                  name, a battle, a festival) and on the study map, where your own land stays unnamed so you
//                  keep practising it. Those rows show the country's outline instead of its name.
//   open(k)     -> select the country and bring it into view (its own panel does the managing)
//   act(k, a)   -> open it and press that button in its panel (festival, repair)
(function () {
  const N = window.NC;
  if (!N) return;
  const P = (window.EmpireProviders = window.EmpireProviders || {});
  const $ = (s) => document.getElementById(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked */ } } };
  const PINS = "nameclaim.empire.pins", PREFS = "nameclaim.empire.prefs";
  let pins = new Set(); try { pins = new Set(JSON.parse(store.get(PINS) || "[]")); } catch { /* none */ }
  let prefs = { sort: "need", group: "none", only: false }; try { prefs = { ...prefs, ...JSON.parse(store.get(PREFS) || "{}") }; } catch { /* none */ }
  const savePrefs = () => store.set(PREFS, JSON.stringify(prefs));
  const REGION = Object.fromEntries(window.REGIONS.map((r) => [r.key, r.name]));

  const btn = $("btn-empire"), badge = $("empire-badge"), box = $("empire"), list = $("emp-list"), sum = $("emp-sum");
  const prov = () => { const p = P[N.mode]; return p && p.active() ? p : null; };
  let open = false, last = [];

  // the country's outline, drawn from its own path on the map
  const shapes = {};
  function shape(k) {
    if (shapes[k]) return shapes[k];
    const p = document.querySelector(`#map path.land[data-key="${k}"]`);
    if (!p) return "";
    // the whole country, unless far-off pieces (French Guiana, Alaska) would shrink the main one to a dot
    const all = N.map.bounds(k), big = N.map.bigBounds(k), area = (q) => (q[1][0] - q[0][0]) * (q[1][1] - q[0][1]);
    const q = area(all) > 6 * area(big) ? big : all, w = q[1][0] - q[0][0], hgt = q[1][1] - q[0][1];
    const grow = q === big ? 0.25 : 0.06, b = { x: q[0][0], y: q[0][1], width: w, height: hgt };
    const pad = Math.max(w, hgt) * grow;
    return (shapes[k] = `<svg overflow="hidden" viewBox="${b.x - pad} ${b.y - pad} ${b.width + 2 * pad} ${b.height + 2 * pad}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${p.getAttribute("d")}"/></svg>`);
  }
  const need = (r) => r.flags.reduce((s, f) => s + (f.lv === 3 ? 100 : f.lv === 2 ? 10 : 1), 0);
  const top = (r) => r.flags.reduce((m, f) => Math.max(m, f.lv), 0);

  function order(rows) {
    const s = prefs.sort, anyNamed = rows.some((r) => r.named);
    const by = {
      need: (a, b) => need(b) - need(a) || (a.happy ?? 100) - (b.happy ?? 100),
      troops: (a, b) => (a.troops ?? 0) - (b.troops ?? 0),
      happy: (a, b) => (a.happy ?? 100) - (b.happy ?? 100),
      name: (a, b) => (anyNamed ? (a.named ? N.COUNTRIES[a.k].name : "~").localeCompare(b.named ? N.COUNTRIES[b.k].name : "~") : 0),
    }[s] || (() => 0);
    return rows.slice().sort((a, b) => (pins.has(b.k) - pins.has(a.k)) || by(a, b) || (b.capital - a.capital));
  }
  function groups(rows) {
    if (prefs.group === "region") {
      const g = {};
      for (const r of rows) (g[N.COUNTRIES[r.k].region] = g[N.COUNTRIES[r.k].region] || []).push(r);
      return Object.entries(g).sort((a, b) => b[1].reduce((s, r) => s + need(r), 0) - a[1].reduce((s, r) => s + need(r), 0)).map(([k, rs]) => [REGION[k] || k, rs]);
    }
    if (prefs.group === "status") {
      const out = [["Needs you now", rows.filter((r) => top(r) === 3)], ["Worth a look", rows.filter((r) => top(r) === 2)], ["Doing fine", rows.filter((r) => top(r) < 2)]];
      return out.filter(([, rs]) => rs.length);
    }
    return [["", rows]];
  }

  const chip = (f) => `<span class="emp-chip l${f.lv}">${esc(f.t)}</span>`;
  function rowHTML(r) {
    const name = r.named ? esc(N.COUNTRIES[r.k].name) : `<i>Your land</i>`;
    const where = esc(REGION[N.COUNTRIES[r.k].region] || "");
    const h = r.happy == null ? "" : `<span class="emp-mood" title="Happiness ${Math.round(r.happy)}"><i class="${r.happy >= 60 ? "" : r.happy >= 30 ? "mid" : "bad"}" style="width:${Math.max(4, Math.round(r.happy))}%"></i></span>`;
    const t = r.troops == null ? "" : `<span class="emp-tr" title="Troops here">${Math.floor(r.troops)}${r.rate ? `<small>+${r.rate.toFixed(1)}/s</small>` : ""}</span>`;
    const acts = (r.acts || []).map((a) => `<button class="emp-act" data-act="${a.a}" data-k="${r.k}">${esc(a.label)}</button>`).join("");
    return `<li class="emp-row lv${top(r)}${pins.has(r.k) ? " pinned" : ""}" data-k="${r.k}">
      <button class="emp-pin" data-pin="${r.k}" title="${pins.has(r.k) ? "Unpin" : "Pin to the top"}" aria-pressed="${pins.has(r.k)}"><svg viewBox="0 0 12 12"><path d="M6 1l1.5 3.2 3.5.4-2.6 2.4.7 3.5L6 8.8 2.9 10.5l.7-3.5L1 4.6l3.5-.4z"/></svg></button>
      <span class="emp-shape">${shape(r.k)}</span>
      <span class="emp-main"><b>${name}${r.capital ? ' <em class="tag">Capital</em>' : ""}</b><small>${where}</small>
        <span class="emp-chips">${r.flags.length ? r.flags.slice().sort((a, b) => b.lv - a.lv).map(chip).join("") : '<span class="emp-chip l0">All quiet</span>'}</span></span>
      <span class="emp-side">${t}${h}${acts}</span>
    </li>`;
  }

  // Build across your empire: one kind of building in every country that can take it, lowest level first, as far
  // as the gold goes (the provider's buildAll; the preview is the same plan, worked out without building)
  const bType = $("emp-btype"), bGo = $("emp-bgo"), bNote = $("emp-bnote");
  let bBusy = false;
  function drawBuild(p) {
    const types = p.types ? p.types() : [];
    const sig = types.map((x) => x.t).join();
    if (bType.dataset.sig !== sig) {
      bType.innerHTML = types.map((x) => `<option value="${x.t}">${esc(x.name)}</option>`).join("");
      bType.dataset.sig = sig;
      if (types.some((x) => x.t === prefs.btype)) bType.value = prefs.btype;
    }
    const t = bType.value, name = (types.find((x) => x.t === t) || {}).name || "";
    if (!t) { bGo.disabled = true; bNote.textContent = ""; return; }
    const r = p.buildAll(t, true), pl = r && r.plan;
    if (!pl) return;
    const n = pl.picks.length, ups = pl.picks.filter((x) => x.to > 1).length;
    bGo.disabled = bBusy || !n;
    bGo.textContent = n ? `${ups === n ? "Upgrade" : ups ? "Build or upgrade" : "Build"} in ${n} ${n === 1 ? "country" : "countries"}: ${pl.cost} gold` : `Build ${name}`;
    const bits = [];
    if (pl.short) bits.push(`${pl.short} more need more gold`);
    if (pl.busy) bits.push(`${pl.busy} ${pl.busy === 1 ? "is" : "are"} busy building something else`);
    if (pl.top) bits.push(`${pl.top} ${pl.top === 1 ? "is" : "are"} at the top level`);
    if (!pl.can && !pl.top && !pl.busy) bits.push(`none of your countries can take one`);
    bNote.textContent = (n ? "Lowest level first. " : "") + (bits.length ? bits.join(", ").replace(/^./, (c) => c.toUpperCase()) + "." : "");
  }
  bType.addEventListener("change", () => { prefs.btype = bType.value; savePrefs(); draw(); });
  bGo.addEventListener("click", async () => {
    const p = prov(); if (!p || !bType.value || bBusy) return;
    bBusy = true; bGo.disabled = true;
    try { await p.buildAll(bType.value, false); } finally { bBusy = false; draw(); }
  });

  function draw() {
    const p = prov();
    if (!p) { btn.hidden = true; if (open) setOpen(false); return; }
    const rows = p.rows();
    btn.hidden = !rows.length;
    const urgent = rows.filter((r) => top(r) === 3).length;
    badge.hidden = !urgent; badge.textContent = urgent;
    btn.classList.toggle("alarm", urgent > 0);
    if (!open) return;
    last = rows;
    drawBuild(p);
    const shown = order(prefs.only ? rows.filter((r) => top(r) >= 2 || pins.has(r.k)) : rows);
    $("emp-sort").querySelector('option[value="name"]').disabled = !rows.some((r) => r.named);
    const warn = rows.filter((r) => top(r) === 2).length;
    sum.textContent = `${rows.length} ${rows.length === 1 ? "country" : "countries"}. ${urgent ? `${urgent} need${urgent === 1 ? "s" : ""} you now` : "Nothing urgent"}${warn ? `, ${warn} worth a look` : ""}.`;
    let html = "";
    for (const [title, rs] of groups(shown)) html += (title ? `<li class="emp-group">${esc(title)} <small>${rs.length}</small></li>` : "") + rs.map(rowHTML).join("");
    if (!shown.length) html = `<li class="emp-empty">${prefs.only ? "Nothing needs you right now." : "No land yet."}</li>`;
    if (html !== list.dataset.sig) { const y = list.scrollTop; list.innerHTML = html; list.dataset.sig = html; list.scrollTop = y; }
  }
  function setOpen(v) {
    open = v;
    box.hidden = !v;
    btn.setAttribute("aria-expanded", String(v));
    btn.classList.toggle("on", v);
    if (v) { list.dataset.sig = ""; draw(); }
  }

  btn.addEventListener("click", () => setOpen(!open));
  $("emp-close").addEventListener("click", () => setOpen(false));
  $("emp-sort").value = prefs.sort; $("emp-group").value = prefs.group; $("emp-only").checked = prefs.only;
  $("emp-sort").addEventListener("change", (e) => { prefs.sort = e.target.value; savePrefs(); draw(); });
  $("emp-group").addEventListener("change", (e) => { prefs.group = e.target.value; savePrefs(); draw(); });
  $("emp-only").addEventListener("change", (e) => { prefs.only = e.target.checked; savePrefs(); draw(); });
  const narrow = () => window.matchMedia("(max-width: 760px)").matches;
  list.addEventListener("click", (e) => {
    const p = prov(); if (!p) return;
    const pin = e.target.closest("[data-pin]");
    if (pin) { const k = pin.dataset.pin; pins.has(k) ? pins.delete(k) : pins.add(k); store.set(PINS, JSON.stringify([...pins])); list.dataset.sig = ""; return draw(); }
    const act = e.target.closest(".emp-act");
    if (act) { p.act(act.dataset.k, act.dataset.act); if (narrow()) setOpen(false); return; }
    const row = e.target.closest(".emp-row");
    if (row) { list.querySelectorAll(".emp-row.sel").forEach((r) => r.classList.remove("sel")); row.classList.add("sel"); p.open(row.dataset.k); if (narrow()) setOpen(false); }
  });
  // Find any country (or sea) by typing its name: suggestions as you type, Enter takes the best match.
  // Paused while a timed "name the flashing place" alert runs, and a country found this way counts as hinted.
  const findBox = $("emp-find"), sug = $("emp-sug"), fmsg = $("emp-find-msg");
  const say = (t, bad) => { fmsg.textContent = t; fmsg.classList.toggle("warn", !!bad); };
  function matches(text) {
    const t = Answer.norm(text);
    if (t.length < 2) return [];
    const seen = new Set(), out = [];
    for (const f of N.INDEX.forms) if (f.form.startsWith(t) && !seen.has(f.key) && N.PLACES[f.key]) { seen.add(f.key); out.push(f.key); }
    for (const f of N.INDEX.forms) if (!seen.has(f.key) && f.form.includes(" " + t) && N.PLACES[f.key]) { seen.add(f.key); out.push(f.key); }
    return out.slice(0, 6);
  }
  function find(k) {
    const p = prov(); if (!p) return;
    if (p.busy && p.busy()) return say("Name the flashing place first. Search is off until then.", true);
    const r = p.find(k);
    if (r) say(r, true); else { say(`${N.PLACES[k].name}: on the map now. Found this way, it counts as a hint.`); findBox.value = ""; sug.innerHTML = ""; }
  }
  findBox.addEventListener("input", () => {
    const ks = matches(findBox.value);
    sug.innerHTML = ks.map((k) => `<button type="button" data-find="${k}">${esc(N.PLACES[k].name)}</button>`).join("");
    if (!findBox.value.trim()) say("");
  });
  sug.addEventListener("click", (e) => { const b = e.target.closest("[data-find]"); if (b) find(b.dataset.find); });
  $("emp-find-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = findBox.value.trim(); if (!text) return;
    const r = Answer.check(N.INDEX, text, null), k = r.exactKey || matches(text)[0];
    if (!k) return say(`No country or sea called "${text}".`, true);
    find(k);
  });
  findBox.addEventListener("keydown", (e) => { if (e.key === "Escape") { findBox.value = ""; sug.innerHTML = ""; say(""); findBox.blur(); e.preventDefault(); } e.stopPropagation(); });

  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open && !e.defaultPrevented && document.activeElement && document.activeElement.id !== "answer" && document.activeElement.id !== "emp-find") setOpen(false); });
  setInterval(draw, 1000);
  window.Empire = { refresh: draw, get open() { return open; }, setOpen };

  // shared helpers for the providers
  window.EmpireKit = {
    // press a button in the country's own panel once it has drawn
    press(a) { setTimeout(() => { const b = document.querySelector(`#panel [data-act="${a}"]`); if (b && !b.disabled) b.click(); }, 90); },
    mood(h, revolt) {
      if (h < revolt) return { lv: 3, t: "Revolting" };
      if (h < 30) return { lv: 2, t: "Angry" };
      if (h < 50) return { lv: 1, t: "Restless" };
      return null;
    },
  };
})();
