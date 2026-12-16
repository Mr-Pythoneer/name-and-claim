// SVG world map: unlabeled shapes, water markers, zoom/pan/pinch, click targets.
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const W = 1000, H = 520;
  const el = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };

  let shared = null; // geometry is computed once and reused by every map instance
  function geometry() {
    if (shared) return shared;
    const topo = window.WORLD_TOPO;
    const proj = d3.geoNaturalEarth1().rotate([-10, 0]).fitExtent([[2, 2], [W - 2, H - 2]], { type: "Sphere" });
    const path = d3.geoPath(proj);
    const idToKey = {};
    for (const [key, id] of window.COUNTRY_ROWS) idToKey[id] = key;
    const feats = topojson.feature(topo, topo.objects.countries).features;
    const listed = {}; // key -> [features]
    const wild = [];
    for (const f of feats) {
      const key = window.SHAPE_MERGE[f.properties.name] || idToKey[f.id];
      if (key) (listed[key] = listed[key] || []).push(f);
      else wild.push(f);
    }
    const countries = {};
    for (const key in listed) {
      const fc = { type: "FeatureCollection", features: listed[key] };
      // centroid of the largest piece, so islands far away don't drag the label into the sea
      let big = listed[key][0], bigA = 0;
      for (const f of listed[key]) {
        if (f.geometry.type === "MultiPolygon") {
          for (const poly of f.geometry.coordinates) {
            const g = { type: "Polygon", coordinates: poly };
            const a = path.area(g);
            if (a > bigA) { bigA = a; big = g; }
          }
        } else {
          const a = path.area(f);
          if (a > bigA) { bigA = a; big = f; }
        }
      }
      countries[key] = {
        d: listed[key].map((f) => path(f)).join(""),
        area: path.area(fc),
        centroid: path.centroid(big),
        bounds: path.bounds(fc),
        bigBounds: path.bounds(big),
      };
    }
    const waters = {};
    for (const w of window.WATER_ROWS) waters[w.key] = { points: w.markers.map((m) => proj(m)) };
    shared = {
      proj, path, countries, waters,
      wildD: wild.map((f) => path(f)).join(""),
      sphere: path({ type: "Sphere" }),
      grat: path(d3.geoGraticule10()),
    };
    return shared;
  }

  function WorldMap(svg, opts = {}) {
    const G = geometry();
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.innerHTML = "";
    const defs = el("defs", {}, svg);
    // World War seasons: frost over hard winters, light rain hatching over the wet season (src/data/seasons.js)
    defs.innerHTML = `<clipPath id="${svg.id}-clip"><path d="${G.sphere}"/></clipPath>` +
      `<pattern id="${svg.id}-frost" class="shade-pat" patternUnits="userSpaceOnUse" width="6" height="6"><rect width="6" height="6" class="frost-tint"/>` +
      `<path d="M1.5 0.6v1.8M0.6 1.5h1.8M4.5 3.6v1.8M3.6 4.5h1.8" class="frost-mark"/></pattern>` +
      `<pattern id="${svg.id}-wet" class="shade-pat" patternUnits="userSpaceOnUse" width="5" height="5"><path d="M0 5 5 0M-1 1 1-1M4 6 6 4" class="wet-mark"/></pattern>`;
    // World War occupation (a faint hatch) and cut-off land (small dark crosses under a dashed red outline; src/data/occupation.js)
    defs.innerHTML += `<pattern id="${svg.id}-occ" class="shade-pat" patternUnits="userSpaceOnUse" width="5" height="5"><path d="M0 0 5 5M4-1 6 1M-1 4 1 6" class="occ-mark"/></pattern>` +
      `<pattern id="${svg.id}-cut" class="shade-pat" patternUnits="userSpaceOnUse" width="5" height="5"><path d="M1.6 1.6 3.4 3.4M3.4 1.6 1.6 3.4" class="cut-mark"/></pattern>`;
    const root = el("g", { class: "world" }, svg);
    el("path", { d: G.sphere, class: "sea" }, root);
    el("path", { d: G.grat, class: "grat" }, root);
    el("path", { d: G.wildD, class: "wild" }, root);
    const countryLayer = el("g", { class: "countries" }, root);
    const shadeLayer = el("g", { class: "shades" }, root); // seasons, drawn over the countries; clicks go through
    const ringLayer = el("g", { class: "rings" }, root);
    const waterLayer = el("g", { class: "waters" }, root);
    const markLayer = el("g", { class: "marks" }, root); // small markers on countries (World War constructions)
    const unitLayer = el("g", { class: "units" }, root); // World War armies and battles (src/warview.js)
    const pingLayer = el("g", { class: "pings" }, root);

    const cPaths = {}, rings = {}, wMarks = {};
    for (const key in G.countries) {
      const c = G.countries[key];
      cPaths[key] = el("path", { d: c.d, class: "land", "data-key": key }, countryLayer);
      if (c.area < 30) {
        rings[key] = el("circle", { cx: c.centroid[0], cy: c.centroid[1], r: 6, class: "ring", "data-key": key }, ringLayer);
      }
    }
    if (opts.waters !== false) {
      for (const w of window.WATER_ROWS) {
        wMarks[w.key] = G.waters[w.key].points.map(([x, y]) => {
          const g = el("g", { class: "water", "data-water": w.key, transform: `translate(${x},${y})` }, waterLayer);
          const inner = el("g", { class: "wm" }, g);
          el("circle", { r: 11, class: "hit" }, inner);
          el("circle", { r: 7.5, class: "disc" }, inner);
          el("path", { d: "M-4.2 0.6c1.4-1.6 2.8-1.6 4.2 0s2.8 1.6 4.2 0M-4.2-2.6c1.4-1.6 2.8-1.6 4.2 0s2.8 1.6 4.2 0M-4.2 3.8c1.4-1.6 2.8-1.6 4.2 0s2.8 1.6 4.2 0", class: "wave" }, inner);
          return { g, inner, x, y };
        });
      }
    }

    // ---- zoom / pan ----
    let k = 1, tx = 0, ty = 0, anim = null;
    const maxK = 28;
    function clamp() {
      k = Math.max(1, Math.min(maxK, k));
      const slackX = W * 0.35, slackY = H * 0.35;
      tx = Math.min(slackX, Math.max(W - W * k - slackX, tx));
      ty = Math.min(slackY, Math.max(H - H * k - slackY, ty));
      if (k === 1) { tx = Math.min(slackX * 0.3, Math.max(-slackX * 0.3, tx)); ty = Math.min(slackY * 0.3, Math.max(-slackY * 0.3, ty)); }
    }
    function apply() {
      root.setAttribute("transform", `translate(${tx},${ty}) scale(${k})`);
      const inv = 1 / Math.pow(k, 0.85);
      for (const key in wMarks) for (const m of wMarks[key]) m.inner.setAttribute("transform", `scale(${inv})`);
      for (const key in rings) rings[key].setAttribute("r", 6 * inv);
      for (const p of pingLayer.children) p.querySelector(".pi")?.setAttribute("transform", `scale(${inv})`);
      for (const m of markLayer.children) m.firstChild.setAttribute("transform", `scale(${inv})`);
      for (const p of defs.querySelectorAll(".shade-pat")) p.setAttribute("patternTransform", `scale(${inv})`);
      svg.style.setProperty("--k", k);
    }
    function toLocal(clientX, clientY) {
      const m = svg.getScreenCTM();
      if (!m) return [0, 0];
      const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
      return [p.x, p.y];
    }
    function zoomAt(px, py, factor) {
      const nk = Math.max(1, Math.min(maxK, k * factor));
      const f = nk / k;
      tx = px - (px - tx) * f;
      ty = py - (py - ty) * f;
      k = nk;
      clamp(); apply();
    }
    function animateTo(nk, ntx, nty, ms = 450) {
      if (anim) cancelAnimationFrame(anim);
      const k0 = k, x0 = tx, y0 = ty, t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
        k = k0 + (nk - k0) * e; tx = x0 + (ntx - x0) * e; ty = y0 + (nty - y0) * e;
        apply();
        if (t < 1) anim = requestAnimationFrame(step); else { anim = null; clamp(); apply(); }
      };
      anim = requestAnimationFrame(step);
    }
    function fitBox([[x0, y0], [x1, y1]], { pad = 0.25, maxZoom = 8, minZoom = 1 } = {}) {
      const bw = Math.max(x1 - x0, 8), bh = Math.max(y1 - y0, 8);
      const nk = Math.max(minZoom, Math.min(maxZoom, Math.min(W / (bw * (1 + pad * 2)), H / (bh * (1 + pad * 2)))));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      animateTo(nk, W / 2 - cx * nk, H / 2 - cy * nk);
    }
    function isVisible([x, y], margin = 0.08) {
      const sx = x * k + tx, sy = y * k + ty;
      return sx > W * margin && sx < W * (1 - margin) && sy > H * margin && sy < H * (1 - margin);
    }

    // pointers: drag to pan, pinch to zoom, tap to select
    const ptrs = new Map();
    let downTarget = null, moved = false, pinchD = 0, lastMid = null;
    svg.addEventListener("pointerdown", (e) => {
      try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1) { downTarget = e.target; moved = false; }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinchD = Math.hypot(a[0] - b[0], a[1] - b[1]);
        lastMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        moved = true;
      }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const prev = ptrs.get(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1) {
        const [a0, a1] = toLocal(prev[0], prev[1]);
        const [b0, b1] = toLocal(e.clientX, e.clientY);
        if (!moved && Math.hypot(e.clientX - downStart(e)[0], e.clientY - downStart(e)[1]) < 6) return;
        moved = true;
        tx += b0 - a0; ty += b1 - a1;
        clamp(); apply();
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const [mx, my] = toLocal(mid[0], mid[1]);
        const [lx, ly] = toLocal(lastMid[0], lastMid[1]);
        tx += mx - lx; ty += my - ly;
        if (pinchD > 0) zoomAt(mx, my, d / pinchD);
        pinchD = d; lastMid = mid;
      }
    });
    const starts = new Map();
    svg.addEventListener("pointerdown", (e) => starts.set(e.pointerId, [e.clientX, e.clientY]), true);
    function downStart(e) { return starts.get(e.pointerId) || [e.clientX, e.clientY]; }
    const end = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      starts.delete(e.pointerId);
      if (ptrs.size === 0) {
        if (!moved && downTarget && e.type === "pointerup") {
          const pk = downTarget.closest && downTarget.closest("[data-pick]"); // anything with its own click action
          if (pk && pk._pick) { pk._pick(); downTarget = null; pinchD = 0; return; }
          const w = downTarget.closest && downTarget.closest("[data-water]");
          const c = downTarget.closest && downTarget.closest("[data-key]");
          if (w && opts.onWater) opts.onWater(w.getAttribute("data-water"));
          else if (c && opts.onCountry) opts.onCountry(c.getAttribute("data-key"), e);
          else if (downTarget.classList && downTarget.classList.contains("wild") && opts.onWild) opts.onWild();
          else if (opts.onEmpty) opts.onEmpty();
        }
        downTarget = null;
      }
      if (ptrs.size < 2) pinchD = 0;
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const [px, py] = toLocal(e.clientX, e.clientY);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(px, py, Math.exp(-dy * 0.0022));
    }, { passive: false });

    // hover names (only where the caller allows it)
    if (opts.hoverName) {
      const tip = el("g", { class: "tip", visibility: "hidden" }, svg);
      const tipBg = el("rect", { rx: 3 }, tip);
      const tipText = el("text", {}, tip);
      svg.addEventListener("pointermove", (e) => {
        const t = e.target.closest && (e.target.closest("[data-key]") || e.target.closest("[data-water]"));
        const name = t && opts.hoverName(t.getAttribute("data-key"), t.getAttribute("data-water"));
        if (!name) { tip.setAttribute("visibility", "hidden"); return; }
        const [x, y] = toLocal(e.clientX, e.clientY);
        tipText.textContent = name;
        tip.setAttribute("visibility", "visible");
        const bb = tipText.getBBox();
        tipBg.setAttribute("x", bb.x - 5); tipBg.setAttribute("y", bb.y - 3);
        tipBg.setAttribute("width", bb.width + 10); tipBg.setAttribute("height", bb.height + 6);
        const left = x + bb.width + 24 > W;
        tip.setAttribute("transform", `translate(${left ? x - bb.width - 18 : x + 14},${y - 10})`);
      });
      svg.addEventListener("pointerleave", () => tip.setAttribute("visibility", "hidden"));
    }

    apply();

    return {
      W, H,
      countryKeys: Object.keys(G.countries),
      // [lon, lat] under a screen point, or null off the globe
      lonLat(clientX, clientY) {
        const [x, y] = toLocal(clientX, clientY);
        const ll = G.proj.invert([(x - tx) / k, (y - ty) / k]);
        return ll && isFinite(ll[0]) && isFinite(ll[1]) && d3.geoContains({ type: "Sphere" }, ll) ? ll : null;
      },
      get zoom() { return k; },
      unitLayer,
      setCountry(key, attrs) {
        const nodes = [cPaths[key], rings[key]].filter(Boolean);
        for (const n of nodes) for (const a in attrs) {
          if (attrs[a] == null || attrs[a] === false) n.removeAttribute(a);
          else n.setAttribute(a, attrs[a] === true ? "" : attrs[a]);
        }
      },
      setWater(key, attrs) {
        for (const m of wMarks[key] || []) for (const a in attrs) {
          if (attrs[a] == null || attrs[a] === false) m.g.removeAttribute(a);
          else m.g.setAttribute(a, attrs[a] === true ? "" : attrs[a]);
        }
      },
      raise(key) { if (cPaths[key]) countryLayer.appendChild(cPaths[key]); },
      // a pattern over some countries: kind "frost" (hard winter) or "wet" (the wet season). [] clears it
      setShade(kind, keys) {
        const want = (keys || []).filter((k) => G.countries[k]), sig = want.join(",");
        let g = shadeLayer.querySelector(`[data-shade="${kind}"]`);
        if (g && g.dataset.sig === sig) return;
        if (!g) g = el("g", { "data-shade": kind, class: "shade " + kind }, shadeLayer);
        g.dataset.sig = sig;
        g.innerHTML = "";
        for (const k of want) el("path", { d: G.countries[k].d, fill: `url(#${svg.id}-${kind})` }, g);
      },
      // small markers on countries: [{ key, frac (0-1, drawn as a ring filling up), title }]. [] clears them
      setMarks(list) {
        const seen = new Set();
        for (const m of list || []) {
          const c = G.countries[m.key];
          if (!c) continue;
          seen.add(m.key);
          let g = markLayer.querySelector(`[data-mark="${m.key}"]`);
          if (!g) {
            g = el("g", { "data-mark": m.key, class: "mark", transform: `translate(${c.centroid[0]},${c.centroid[1]})` }, markLayer);
            const inner = el("g", { transform: `scale(${1 / Math.pow(k, 0.85)})` }, g);
            el("circle", { r: 6.5, class: "mk-bg" }, inner);
            el("circle", { r: 4.6, class: "mk-ring", pathLength: 100, transform: "rotate(-90)" }, inner);
            el("path", { d: "M-2.2 2.2v-3.2l2.2-1.6 2.2 1.6v3.2z", class: "mk-house" }, inner);
            el("title", {}, inner);
          }
          const f = Math.max(0, Math.min(1, m.frac || 0));
          g.querySelector(".mk-ring").setAttribute("stroke-dasharray", `${(f * 100).toFixed(1)} 100`);
          g.querySelector("title").textContent = m.title || "";
        }
        for (const g of [...markLayer.children]) if (!seen.has(g.dataset.mark)) g.remove();
      },
      centroid: (key) => G.countries[key].centroid,
      bounds: (key) => G.countries[key].bounds, bigBounds: (key) => G.countries[key].bigBounds, // [[x0, y0], [x1, y1]]
      waterPoint(key) {
        // the marker closest to the current view centre
        const pts = G.waters[key].points;
        const cx = (W / 2 - tx) / k, cy = (H / 2 - ty) / k;
        return pts.reduce((b, p) => (Math.hypot(p[0] - cx, p[1] - cy) < Math.hypot(b[0] - cx, b[1] - cy) ? p : b));
      },
      focusCountry(key, o = {}) {
        const c = G.countries[key];
        const b = o.whole ? c.bounds : c.bigBounds;
        fitBox(b, { pad: o.pad ?? 1.2, maxZoom: o.maxZoom ?? 7, minZoom: o.minZoom ?? 1 });
      },
      focusPoint([x, y], zoom = 3) { animateTo(zoom, W / 2 - x * zoom, H / 2 - y * zoom); },
      ensureVisible(key, isWater) {
        const p = isWater ? this.waterPoint(key) : G.countries[key].centroid;
        if (!isWater && G.countries[key].area * k * k < 40) return this.focusCountry(key, { minZoom: Math.max(k, 2), maxZoom: 9 });
        if (!isVisible(p)) animateTo(k, W / 2 - p[0] * k, H / 2 - p[1] * k);
      },
      fitBounds: (b, o) => fitBox(b, o),
      boundsOf(keys) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const key of keys) {
          const [[a, b], [c, d]] = G.countries[key].bigBounds;
          // skip shapes that wrap around the map edge (Russia's far east, Fiji-like islands)
          if (c - a > W * 0.6) continue;
          x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
        }
        return [[x0, y0], [x1, y1]];
      },
      zoomBy(f) { zoomAt(W / 2, H / 2, f); },
      reset() { animateTo(1, 0, 0); },
      // a country's outline (SVG path in map units) and its bounds, for the cutscenes (src/cinema.js)
      shape(key) { const c = G.countries[key]; return c ? { d: c.d, bounds: c.bigBounds || c.bounds } : null; },
      // a map point [x, y] where it is on the screen right now (client pixels)
      toClient([x, y]) {
        const m = root.getScreenCTM();
        if (!m) return [x, y];
        const p = new DOMPoint(x, y).matrixTransform(m);
        return [p.x, p.y];
      },
      ping(xy, text, cls = "", ms = 2600) {
        const g = el("g", { class: "ping " + cls, transform: `translate(${xy[0]},${xy[1]})` }, pingLayer);
        const inner = el("g", { class: "pi", transform: `scale(${1 / Math.pow(k, 0.85)})` }, g);
        el("circle", { r: 5, class: "dot" }, inner);
        if (text) {
          const t = el("text", { x: 9, y: 4 }, inner);
          t.textContent = text;
          const bb = t.getBBox();
          const r = el("rect", { x: bb.x - 4, y: bb.y - 2, width: bb.width + 8, height: bb.height + 4, rx: 2 }, inner);
          inner.insertBefore(r, t);
        }
        setTimeout(() => g.remove(), ms);
      },
      // a pulsing red marker on a country in trouble; it stays until the returned function is called (or ms runs out)
      // o.below puts the label under the dot (World War battles draw their close-up above the country)
      alarm(xy, text, ms = 20000, o = {}) {
        const g = el("g", { class: "ping alarm", transform: `translate(${xy[0]},${xy[1]})` }, pingLayer);
        const inner = el("g", { class: "pi", transform: `scale(${1 / Math.pow(k, 0.85)})` }, g);
        for (let i = 0; i < 2; i++) el("circle", { r: 16, class: "ring" + (i ? " r2" : "") }, inner);
        el("circle", { r: 5, class: "dot" }, inner);
        if (text) {
          const t = el("text", { x: 0, y: o.below ? 34 : -24, "text-anchor": "middle" }, inner);
          t.textContent = text;
          const bb = t.getBBox();
          inner.insertBefore(el("rect", { x: bb.x - 5, y: bb.y - 2, width: bb.width + 10, height: bb.height + 4, rx: 2 }, inner), t);
        }
        const timer = setTimeout(() => g.remove(), ms);
        return () => { clearTimeout(timer); g.remove(); };
      },
    };
  }

  window.WorldMap = WorldMap;
})();
