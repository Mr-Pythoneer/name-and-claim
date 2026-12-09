// Forgiving name matching: ignores case, accents, punctuation and a leading "the",
// allows small typos scaled to name length, but never accepts another listed place.
(function () {
  function norm(s) {
    return String(s || "")
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/\bst\b\.?/g, "st")
      .replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^the /, "");
  }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
        // adjacent swap ("Brazli")
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev[j - 1]);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }

  function tolerance(len) {
    if (len <= 5) return 0;
    if (len <= 8) return 1;
    return 2;
  }

  // places: array of { key, name, aliases }
  function buildIndex(places) {
    const forms = []; // { form, key }
    const exact = new Map();
    for (const p of places) {
      const all = [p.name, ...(p.aliases || [])].map(norm).filter(Boolean);
      for (const f of new Set(all)) {
        forms.push({ form: f, key: p.key });
        exact.set(f, p.key);
      }
    }
    return { forms, exact };
  }

  // Returns { ok, exactKey, typo } for whether `typed` names the place `targetKey`.
  function check(index, typed, targetKey) {
    const t = norm(typed);
    if (!t) return { ok: false, empty: true };
    const hit = index.exact.get(t);
    if (hit) return { ok: hit === targetKey, exactKey: hit, typo: false };
    let best = null;
    for (const f of index.forms) {
      const d = lev(t, f.form);
      if (d <= tolerance(f.form.length) && (!best || d < best.d)) best = { d, key: f.key };
    }
    if (!best) return { ok: false };
    return { ok: best.key === targetKey, exactKey: best.key, typo: true };
  }

  const api = { norm, lev, tolerance, buildIndex, check };
  if (typeof window !== "undefined") window.Answer = api;
  if (typeof module !== "undefined") module.exports = api;
})();
