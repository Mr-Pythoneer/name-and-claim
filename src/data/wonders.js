// Regional wonders: one for each region. Shared by the page (solo and the shared world) and server/server.js.
// To build one you hold enough of the region's countries, pay up front, then name every study-list country of the
// region in turn (no hints, no Auto fill). One wrong name ends it: half the cost is lost and that wonder can't be
// tried again for a minute. A built wonder belongs to the country it stands in, so whoever holds that country gets
// its bonus. A nuke destroys it until the next game or simulation.
(function () {
  const WD = {
    list: [
      { key: "canal", name: "Grand Canal", region: "americas", need: 3 },
      { key: "library", name: "Great Library", region: "europe", need: 3 },
      { key: "citadel", name: "Sun Citadel", region: "africa", need: 3 },
      { key: "exchange", name: "Silk Exchange", region: "asia", need: 3 },
      { key: "lighthouse", name: "Southern Lighthouse", region: "oceania", need: 2 },
    ],
    cost: { gold: 300, supplies: 80 },
    keep: 0.5,          // share of the cost given back when a name is wrong (the rest is lost)
    retry: 60,          // seconds before the same wonder can be tried again after a wrong name
    canalGold: 1.4,
    citadelTroops: 1.4, // classic: troops; World War: garrison growth
    exchangeSupplies: 1.6,
    libraryHintEvery: 90, libraryResearch: 1.3,
    libraryGold: 1.15,  // where there are no hint tokens (solo Hard), the library gives gold instead
    lighthouseHappy: 10,
    get(key) { return WD.list.find((w) => w.key === key) || null; },
    ofRegion(region) { return WD.list.find((w) => w.region === region) || null; },
    // the countries a wonder's challenge names: study-list countries of its region that are in play
    //   keys: country keys in play; regionOf(k): its region; study(k): on the study list
    sites(key, keys, regionOf, study) {
      const w = WD.get(key);
      return w ? [...keys].filter((k) => regionOf(k) === w.region && study(k)).sort() : [];
    },
    // the effects of every wonder in `held` (an array of keys). o.hints: false where there are no hint tokens
    effects(held, o = {}) {
      const has = (k) => (held || []).includes(k), hints = o.hints !== false;
      return {
        gold: (has("canal") ? WD.canalGold : 1) * (has("library") && !hints ? WD.libraryGold : 1),
        troops: has("citadel") ? WD.citadelTroops : 1,
        supplies: has("exchange") ? WD.exchangeSupplies : 1,
        hintEvery: has("library") && hints ? WD.libraryHintEvery : 0,
        research: has("library") ? WD.libraryResearch : 1,
        happy: has("lighthouse") ? WD.lighthouseHappy : 0,
        freeChart: has("lighthouse"),
      };
    },
    // research time with the Great Library
    researchSecs(secs, held) { return Math.round(secs / WD.effects(held).research); },
    // what it does, in a line. o.war: World War rules; o.hints: false where there are no hint tokens
    effectText(key, o = {}) {
      const hints = o.hints !== false, pct = (m) => Math.round((m - 1) * 100) + "%";
      if (key === "canal") return `+${pct(WD.canalGold)} gold`;
      if (key === "citadel") return o.war ? `+${pct(WD.citadelTroops)} troop training in every country you hold` : `+${pct(WD.citadelTroops)} troops`;
      if (key === "exchange") return `+${pct(WD.exchangeSupplies)} supplies`;
      if (key === "lighthouse") return `Charting water costs no gold, and your land is ${WD.lighthouseHappy} happier`;
      if (key === "library") {
        const parts = [hints ? `A free hint token every ${WD.libraryHintEvery} s` : `+${pct(WD.libraryGold)} gold`];
        if (o.war) parts.push(`research ${pct(WD.libraryResearch)} faster`);
        return parts.join(", and ");
      }
      return "";
    },

    // ---- on the page only: the map markers ----
    // built: [{ key, at }] for every wonder standing; focus: the country to point at during a challenge (or null)
    draw(map, built, focus) {
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const a in attrs) n.setAttribute(a, attrs[a]); if (parent) parent.appendChild(n); return n; };
      let L = map._wonders;
      if (!L) {
        const g = mk("g", { class: "wonder-marks", "aria-hidden": "true" });
        map.unitLayer.parentNode.insertBefore(g, map.unitLayer);
        L = map._wonders = { g, sig: "", focusSig: "", focus: null };
      }
      const xy = (k) => (window.COUNTRY_XY || {})[k] || map.centroid(k);
      const sig = (built || []).map((b) => b.key + "@" + b.at).join(",");
      if (sig !== L.sig) {
        L.sig = sig;
        for (const n of [...L.g.querySelectorAll(".wonder-mark")]) n.remove();
        for (const b of built || []) {
          if (!map.countryKeys.includes(b.at)) continue;
          const [x, y] = xy(b.at);
          const g = mk("g", { class: "wonder-mark", transform: `translate(${x},${y})` }, L.g);
          const s = mk("g", { class: "wm-s" }, g);
          mk("title", {}, s).textContent = WD.get(b.key).name;
          // a small temple: roof, four columns, a step
          mk("path", { class: "wm-glyph", d: "M-6.5-3.2 0-7.6 6.5-3.2ZM-6-2.4h12v1.4H-6ZM-5.4-.6h1.6v5h-1.6ZM-2.2-.6h1.6v5h-1.6ZM.6-.6h1.6v5H.6ZM3.8-.6h1.6v5H3.8ZM-7 4.6h14V6.4H-7Z" }, s);
        }
      }
      const fsig = focus || "";
      if (fsig !== L.focusSig) {
        L.focusSig = fsig;
        if (L.focus) { L.focus.remove(); L.focus = null; }
        if (focus && map.countryKeys.includes(focus)) {
          const [x, y] = xy(focus);
          L.focus = mk("g", { class: "wonder-focus", transform: `translate(${x},${y})` }, L.g);
          const s = mk("g", { class: "wm-s" }, L.focus);
          mk("circle", { r: 13, class: "wf-ring" }, s);
          mk("circle", { r: 13, class: "wf-ring r2" }, s);
        }
      }
    },
    clear(map) { if (map._wonders) WD.draw(map, [], null); },
  };
  window.WONDERS = WD;
})();
