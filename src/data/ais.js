// Solo opponents. Each campaign draws a few of these at random (by weight, so rare ones are rare) and gives each one
// a colour slot (r0..r3). They play the same naming game you do: an AI can only claim a country it knows, and even
// then it gets the name right only `acc` of the time (a miss wastes its turn). Countries it doesn't know it can only
// guess at, with `guess` accuracy (0 = it never tries).
//
// know:    "all", { regions: [...], plus: [...] }, { share: 0.4 } (a random share of the map), "coasts" (every country
//          on a sea), or "yours" (the countries you've learned in the Atlas)
// speed:   multiplies the time between its claims (0.5 = twice as fast)
// attack:  multiplies the time between its attacks on you (0 = it never attacks)
// minLands: how many countries you need before it attacks you
// grow:    World War: multiplies how fast its garrisons train; margin: World War: share of its army it wants left
//          after a win before it attacks (lower = more reckless)
// start:   countries it starts in when it can; prefer(k): how much it wants country k (1 = normal)
// sea:     false = it never crosses water; wake: seconds before it does anything; grudge: ignores you until you take
//          one of its countries, then attacks at `grudgeAttack`
// accOf(k): its accuracy for one country, when that differs
(function () {
  const AIS = [
    { key: "ethen", name: "Ethen", weight: 1,
      blurb: "Knows every country. Hardly ever shows up. When he does, the map is his in a few minutes.",
      know: "all", acc: 1, speed: 0.12, attack: 0.2, minLands: 1, grow: 2.4, margin: 0, joinNote: "Ethen is in this game. Good luck." },
    { key: "trump", name: "Trump", weight: 4,
      blurb: "Starts in the USA if he can. Wants Greenland first, then Canada, then the Panama Canal.",
      know: { regions: ["americas"], plus: ["denmark", "uk"] }, acc: 0.85, speed: 0.8, attack: 1, start: ["usa"],
      prefer: (k) => ({ greenland: 60, canada: 20, panama: 20, mexico: 6 })[k] || 1 },
    { key: "napoleon", name: "Napoleon", weight: 5,
      blurb: "Starts in France if he can. Knows Europe cold and nothing else. Always tries Russia. It never works.",
      know: { regions: ["europe"], plus: ["egypt", "russia"] }, acc: 0.95, speed: 0.6, attack: 0.6, minLands: 3, start: ["france"],
      prefer: (k) => (k === "russia" ? 4 : 1), accOf: (k) => (k === "russia" ? 0 : null) },
    { key: "genghis", name: "Genghis", weight: 5,
      blurb: "Starts in Mongolia if he can. Very fast over land, and never sets foot on a boat.",
      know: { regions: ["asia", "europe"] }, acc: 0.8, speed: 0.5, attack: 0.7, minLands: 3, start: ["mongolia", "china", "kazakhstan"], sea: false, grow: 1.3 },
    { key: "pip", name: "Pip", weight: 10,
      blurb: "Only knows Africa. Very, very good at Africa.",
      know: { regions: ["africa"] }, acc: 0.97, speed: 0.75, attack: 1 },
    { key: "intern", name: "The Intern", weight: 10,
      blurb: "Knows about a fifth of the map and guesses at the rest. Mostly wrong. Slow.",
      know: { share: 0.2 }, acc: 0.7, guess: 0.15, speed: 1.4, attack: 2, minLands: 6 },
    { key: "turtle", name: "Turtle", weight: 10,
      blurb: "Grows slowly and never attacks you. In World War its garrisons are huge.",
      know: { share: 0.6 }, acc: 0.9, speed: 1.6, attack: 0, grow: 1.4 },
    { key: "blitz", name: "Blitz", weight: 10,
      blurb: "Fast and reckless. Attacks early and misspells a lot.",
      know: { share: 0.75 }, acc: 0.6, speed: 0.5, attack: 0.5, minLands: 2, margin: 0 },
    { key: "mira", name: "Captain Mira", weight: 8,
      blurb: "Knows every coast and sails everywhere. Islands first. Barely bothers with landlocked countries.",
      know: "coasts", acc: 0.9, speed: 0.9, attack: 1, prefer: (k, c) => (c.island(k) ? 6 : 1) },
    { key: "copycat", name: "Copycat", weight: 8,
      blurb: "Knows exactly the countries you've learned in the Atlas. No more, no less.",
      know: "yours", acc: 0.95, speed: 0.9, attack: 1 },
    { key: "sleepy", name: "Sleepy", weight: 8,
      blurb: "Does nothing for three minutes. Then wakes up.",
      know: { share: 0.85 }, acc: 0.95, wake: 180, speed: 0.45, attack: 0.6, minLands: 2 },
    { key: "grudge", name: "Grudge", weight: 8,
      blurb: "Leaves you alone until you take one of its countries. Then it never stops coming.",
      know: { share: 0.7 }, acc: 0.9, speed: 1, attack: 0, grudge: true, grudgeAttack: 0.3, minLands: 1 },
    { key: "bookworm", name: "Bookworm", weight: 8,
      blurb: "Knows every country but never hurries, and never attacks anyone.",
      know: "all", acc: 1, speed: 1.5, attack: 0 },
  ];
  // the guided training run uses this one
  const DRILL = { key: "drill", name: "Sim Rival", weight: 0, blurb: "The training rival. It waits for you.", know: "all", acc: 1, speed: 1, attack: 1 };
  window.AIS = AIS;
  window.AI_DRILL = DRILL;
})();
