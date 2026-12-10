// Simulation 00: a guided training run on a few East African countries.
// Offered the first time someone opens the site, and replayable from the menu.
// It drives a real solo campaign (game.js builds it with NC.startTraining) and only moves on
// when the player has actually done each thing.
(function () {
  const $ = (s) => document.querySelector(s);
  const TRAINED_KEY = "nameclaim.trained";
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return "1"; } }, // storage blocked: never nag
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };
  const NC = () => window.NC, G = () => window.__nc;
  const S = () => G() && G().S;
  const inTraining = () => NC() && NC().mode === "campaign" && S() && S().training;

  let step = -1, snap = {}, timer = null, sawEvent = false;
  const coach = $("#coach"), cTitle = $("#coach-title"), cText = $("#coach-text"), cBtns = $("#coach-btns"), cStep = $("#coach-step");

  const point = (k, label) => { const n = NC(); if (n && n.PLACES[k]) n.map.ping(n.placeXY(k), label || "", "reveal", 4000); };
  const glow = (sel) => {
    document.querySelectorAll(".coach-hl").forEach((e) => e.classList.remove("coach-hl"));
    if (sel) document.querySelectorAll(sel).forEach((e) => e.classList.add("coach-hl"));
  };
  const owns = (k) => S() && S().owner[k] === "p";
  const topUp = (gold, troops, supplies) => { // the training run never stalls on money
    const s = S(); if (!s) return;
    if (gold && s.gold < gold) s.gold = gold;
    if (troops && s.troops < troops) s.troops = troops;
    if (supplies && s.supplies < supplies) s.supplies = supplies;
  };

  // each step: what to say, what to point at, and when it's done
  const STEPS = [
    {
      title: "Your capital",
      text: "Every country starts unnamed. To claim one, click it and type its name.<br>Click the marked country in East Africa, then type <b>Kenya</b> and press Enter.",
      enter() { point("kenya", "Click here"); NC().map.focusCountry("kenya", { pad: 4, minZoom: 2.5, maxZoom: 3.5 }); },
      every() { if (!S().started) point("kenya", "Click here"); },
      done: () => owns("kenya"),
    },
    {
      title: "Expand",
      text: "Kenya is your capital. Countries that touch your land light up: they're in reach.<br>Take the country to the south. It's <b>Tanzania</b>. Claims cost troops and supplies (top bar).",
      enter() { topUp(0, 30, 20); point("tanzania", "Tanzania"); glow("#s-troops, #s-supplies"); },
      done: () => owns("tanzania"),
    },
    {
      title: "Wrong answers cost you",
      text: "A wrong name loses troops and lowers <b>morale</b> (the flag in the top bar). Two misses and the game shows you the name.<br>Try it: click the country west of Kenya and type <b>Chad</b>.",
      enter() { snap.wrong = S().stats.wrong; snap.morale = S().morale; topUp(0, 30, 20); point("uganda", "This one"); glow("#s-morale"); },
      done: () => S().stats.wrong > snap.wrong,
    },
    {
      title: "Now the right name",
      text: () => `Morale went from ${Math.round(snap.morale)} to ${Math.round(S().morale)}. High morale makes attacks cheaper and gives defenders less time; low morale does the opposite.<br>Now take it properly: it's <b>Uganda</b>.`,
      enter() { topUp(0, 30, 20); point("uganda", "Uganda"); },
      done: () => owns("uganda"),
    },
    {
      title: "Factories make supplies",
      text: "Every claim uses supplies, and every country you hold uses a little each second. Without Factories you run out and your people get unhappy.<br>Click <b>Kenya</b>, then build a <b>Factory</b>. (Training gives you the gold.)",
      enter() { topUp(80); point("kenya", "Kenya"); glow("#s-supplies"); },
      every() { topUp(50); },
      done: () => !!(S().fac.kenya || {}).factory,
    },
    {
      title: "Happy people pay",
      text: "Each country has a happiness bar. It drops for land far from your capital or past your limit, and when supplies run out. Unhappy land pays less, and at the bottom it revolts.<br>Click <b>Tanzania</b> and hold a festival: press the festival button, then type its name.",
      enter() { topUp(40); snap.happy = Math.round((S().happy || {}).tanzania || 0); point("tanzania", "Tanzania"); glow(null); },
      every() { topUp(30); },
      done: () => ((S().happy || {}).tanzania || 0) >= snap.happy + 20,
    },
    {
      title: "Chart the sea",
      text: "Kenya came with a Port. Ports let you chart the water they touch, and every country on that water comes into reach.<br>Click the sea marker off Kenya's coast and type <b>Indian Ocean</b>.",
      enter() { topUp(40); point("indian", "Indian Ocean"); },
      every() { topUp(30); },
      done: () => !!S().charted.indian,
    },
    {
      title: "Defend your land",
      text: "Rivals attack your borders. When a country flashes, type its name before the bar runs out, or you lose it.<br>Here comes one now.",
      enter() { sawEvent = false; setTimeout(() => G() && G().queueEvent({ kind: "invasion", type: "country", key: "uganda", rival: "r0" }), 1500); },
      every() { if (G().event) sawEvent = true; },
      done: () => sawEvent && !G().event,
    },
    {
      title: "Know your limit",
      text: () => `${owns("uganda") ? "Held. " : "Lost that one, but that's how it goes. "}The flag in the top bar shows how many countries you hold and your <b>limit</b>. Past the limit, every country gets less happy. Map Offices raise it.<br>That's the whole game: name it to claim it, keep your people happy, and keep supplies coming.`,
      enter() { glow("#stat-lands"); },
      buttons: [["Finish training", () => finish(true)]],
      done: () => false,
    },
  ];

  // on a phone the box sits just under the top bar, which can wrap to two rows
  function place() {
    if (innerWidth > 760) { coach.style.top = ""; return; }
    const hud = $("#hud");
    coach.style.top = (hud ? Math.round(hud.getBoundingClientRect().bottom) + 6 : 8) + "px";
  }
  addEventListener("resize", () => { if (step >= 0) place(); });

  function render() {
    place();
    const st = STEPS[step];
    cStep.textContent = `Simulation 00 · step ${step + 1} of ${STEPS.length}`;
    cTitle.textContent = st.title;
    cText.innerHTML = typeof st.text === "function" ? st.text() : st.text;
    cBtns.innerHTML = "";
    for (const [label, fn] of st.buttons || []) {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("click", fn);
      cBtns.appendChild(b);
    }
    const q = document.createElement("button");
    q.className = "ghost";
    q.textContent = "Leave training";
    q.addEventListener("click", () => finish(false));
    cBtns.appendChild(q);
  }
  function go(i) {
    step = i;
    snap = { ...snap };
    STEPS[i].enter && STEPS[i].enter();
    render();
  }
  function tick() {
    if (step < 0) return;
    if (!inTraining()) { // they went to the menu or started something else
      if (NC() && NC().mode !== "campaign") return stop();
      return;
    }
    const st = STEPS[step];
    try {
      st.every && st.every();
      if (st.done()) return go(step + 1);
    } catch (e) { console.error(e); }
    if (typeof st.text === "function") cText.innerHTML = st.text();
  }

  function start() {
    $("#train-offer").hidden = true;
    if (window.MAPSET !== "study") return NC().switchMap("study", { training: true });
    NC().startTraining();
    coach.hidden = false;
    document.body.classList.add("training");
    go(0);
    clearInterval(timer);
    timer = setInterval(tick, 300);
  }
  function stop() {
    clearInterval(timer); timer = null;
    step = -1;
    coach.hidden = true;
    glow(null);
    document.body.classList.remove("training");
  }
  function finish(done) {
    store.set(TRAINED_KEY, "1");
    stop();
    NC().quitTraining();
    if (done) $("#train-done").hidden = false;
  }

  // first visit: offer it once on the title screen
  function offer() {
    if (store.get(TRAINED_KEY)) return;
    $("#train-offer").hidden = false;
  }
  $("#train-start").addEventListener("click", start);
  $("#train-skip").addEventListener("click", () => { store.set(TRAINED_KEY, "1"); $("#train-offer").hidden = true; });
  $("#btn-training").addEventListener("click", start);
  $("#train-done-ok").addEventListener("click", () => { $("#train-done").hidden = true; });

  window.Training = { offer, start, get active() { return step >= 0; } };
})();
