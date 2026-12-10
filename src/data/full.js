// The entire world: every other country on the map, for the "Entire world" campaign and an entire-world server.
// The study list (places.js, links.js) is untouched; this file adds to it only when that map is chosen.
// Borders between all countries are worked out from the map shapes (tools/make_full_links.js -> full-links.js).
// Territories (Guam, Hong Kong, Puerto Rico, the Falklands...) and Antarctica stay grey and unplayable.

// [key, iso id (null when the map shape has none), display name, region, aliases]
window.EXTRA_ROWS = [
  // Americas
  ["belize", "084", "Belize", "americas", []],
  ["honduras", "340", "Honduras", "americas", []],
  ["elsalvador", "222", "El Salvador", "americas", []],
  ["nicaragua", "558", "Nicaragua", "americas", []],
  ["bahamas", "044", "Bahamas", "americas", ["the bahamas"]],
  ["haiti", "332", "Haiti", "americas", []],
  ["dominicanrep", "214", "Dominican Republic", "americas", ["dominican rep", "dr"]],
  ["trinidad", "780", "Trinidad and Tobago", "americas", ["trinidad", "trinidad & tobago"]],
  ["barbados", "052", "Barbados", "americas", []],
  ["grenada", "308", "Grenada", "americas", []],
  ["stvincent", "670", "Saint Vincent and the Grenadines", "americas", ["st vincent", "saint vincent", "st vincent and the grenadines"]],
  ["stlucia", "662", "Saint Lucia", "americas", ["st lucia"]],
  ["dominica", "212", "Dominica", "americas", []],
  ["antigua", "028", "Antigua and Barbuda", "americas", ["antigua", "antigua & barbuda"]],
  ["stkitts", "659", "Saint Kitts and Nevis", "americas", ["st kitts", "saint kitts", "st kitts and nevis"]],
  ["guyana", "328", "Guyana", "americas", []],
  ["suriname", "740", "Suriname", "americas", ["surinam"]],
  ["bolivia", "068", "Bolivia", "americas", []],
  ["paraguay", "600", "Paraguay", "americas", []],
  ["uruguay", "858", "Uruguay", "americas", []],

  // Europe
  ["iceland", "352", "Iceland", "europe", []],
  ["netherlands", "528", "Netherlands", "europe", ["the netherlands", "holland"]],
  ["belgium", "056", "Belgium", "europe", []],
  ["luxembourg", "442", "Luxembourg", "europe", []],
  ["switzerland", "756", "Switzerland", "europe", []],
  ["austria", "040", "Austria", "europe", []],
  ["liechtenstein", "438", "Liechtenstein", "europe", []],
  ["monaco", "492", "Monaco", "europe", []],
  ["andorra", "020", "Andorra", "europe", []],
  ["sanmarino", "674", "San Marino", "europe", []],
  ["vatican", "336", "Vatican City", "europe", ["vatican", "holy see"]],
  ["malta", "470", "Malta", "europe", []],
  ["slovenia", "705", "Slovenia", "europe", []],
  ["slovakia", "703", "Slovakia", "europe", []],
  ["hungary", "348", "Hungary", "europe", []],
  ["bosnia", "070", "Bosnia and Herzegovina", "europe", ["bosnia", "bosnia & herzegovina", "bosnia herzegovina"]],
  ["montenegro", "499", "Montenegro", "europe", []],
  ["albania", "008", "Albania", "europe", []],
  ["northmacedonia", "807", "North Macedonia", "europe", ["macedonia"]],
  ["kosovo", null, "Kosovo", "europe", []],
  ["moldova", "498", "Moldova", "europe", []],
  ["belarus", "112", "Belarus", "europe", []],
  ["lithuania", "440", "Lithuania", "europe", []],
  ["latvia", "428", "Latvia", "europe", []],
  ["estonia", "233", "Estonia", "europe", []],
  ["cyprus", "196", "Cyprus", "europe", []],

  // Asia
  ["georgia", "268", "Georgia", "asia", []],
  ["armenia", "051", "Armenia", "asia", []],
  ["azerbaijan", "031", "Azerbaijan", "asia", []],
  ["syria", "760", "Syria", "asia", []],
  ["lebanon", "422", "Lebanon", "asia", []],
  ["israel", "376", "Israel", "asia", []],
  ["palestine", "275", "Palestine", "asia", []],
  ["jordan", "400", "Jordan", "asia", []],
  ["kuwait", "414", "Kuwait", "asia", []],
  ["bahrain", "048", "Bahrain", "asia", []],
  ["qatar", "634", "Qatar", "asia", []],
  ["uae", "784", "United Arab Emirates", "asia", ["uae", "the uae", "emirates"]],
  ["oman", "512", "Oman", "asia", []],
  ["yemen", "887", "Yemen", "asia", []],
  ["turkmenistan", "795", "Turkmenistan", "asia", []],
  ["uzbekistan", "860", "Uzbekistan", "asia", []],
  ["kyrgyzstan", "417", "Kyrgyzstan", "asia", ["kirghizia"]],
  ["tajikistan", "762", "Tajikistan", "asia", []],
  ["afghanistan", "004", "Afghanistan", "asia", []],
  ["pakistan", "586", "Pakistan", "asia", []],
  ["nepal", "524", "Nepal", "asia", []],
  ["bhutan", "064", "Bhutan", "asia", []],
  ["bangladesh", "050", "Bangladesh", "asia", []],
  ["srilanka", "144", "Sri Lanka", "asia", ["ceylon"]],
  ["maldives", "462", "Maldives", "asia", ["the maldives"]],
  ["myanmar", "104", "Myanmar", "asia", ["burma"]],
  ["laos", "418", "Laos", "asia", []],
  ["cambodia", "116", "Cambodia", "asia", ["kampuchea"]],
  ["brunei", "096", "Brunei", "asia", []],
  ["timorleste", "626", "Timor-Leste", "asia", ["east timor", "timor leste"]],
  ["northkorea", "408", "North Korea", "asia", ["dprk", "n korea"]],
  ["taiwan", "158", "Taiwan", "asia", []],

  // Africa
  ["tunisia", "788", "Tunisia", "africa", []],
  ["westernsahara", "732", "Western Sahara", "africa", ["w sahara", "sahrawi republic"]],
  ["mauritania", "478", "Mauritania", "africa", []],
  ["mali", "466", "Mali", "africa", []],
  ["senegal", "686", "Senegal", "africa", []],
  ["gambia", "270", "Gambia", "africa", ["the gambia"]],
  ["guineabissau", "624", "Guinea-Bissau", "africa", ["guinea bissau"]],
  ["guinea", "324", "Guinea", "africa", []],
  ["sierraleone", "694", "Sierra Leone", "africa", []],
  ["liberia", "430", "Liberia", "africa", []],
  ["ivorycoast", "384", "Côte d'Ivoire", "africa", ["ivory coast", "cote divoire"]],
  ["burkinafaso", "854", "Burkina Faso", "africa", ["burkina"]],
  ["togo", "768", "Togo", "africa", []],
  ["benin", "204", "Benin", "africa", []],
  ["cameroon", "120", "Cameroon", "africa", []],
  ["car", "140", "Central African Republic", "africa", ["car", "central africa"]],
  ["eqguinea", "226", "Equatorial Guinea", "africa", []],
  ["gabon", "266", "Gabon", "africa", []],
  ["congo", "178", "Republic of the Congo", "africa", ["congo", "congo brazzaville", "republic of congo", "congo republic"]],
  ["southsudan", "728", "South Sudan", "africa", []],
  ["eritrea", "232", "Eritrea", "africa", []],
  ["djibouti", "262", "Djibouti", "africa", []],
  ["rwanda", "646", "Rwanda", "africa", []],
  ["burundi", "108", "Burundi", "africa", []],
  ["zambia", "894", "Zambia", "africa", []],
  ["zimbabwe", "716", "Zimbabwe", "africa", []],
  ["namibia", "516", "Namibia", "africa", []],
  ["botswana", "072", "Botswana", "africa", []],
  ["lesotho", "426", "Lesotho", "africa", []],
  ["eswatini", "748", "Eswatini", "africa", ["swaziland"]],
  ["comoros", "174", "Comoros", "africa", []],
  ["mauritius", "480", "Mauritius", "africa", []],
  ["seychelles", "690", "Seychelles", "africa", []],
  ["capeverde", "132", "Cape Verde", "africa", ["cabo verde"]],
  ["saotome", "678", "São Tomé and Príncipe", "africa", ["sao tome", "sao tome and principe"]],

  // Oceania
  ["fiji", "242", "Fiji", "oceania", []],
  ["vanuatu", "548", "Vanuatu", "oceania", []],
  ["samoa", "882", "Samoa", "oceania", []],
  ["tonga", "776", "Tonga", "oceania", []],
  ["kiribati", "296", "Kiribati", "oceania", []],
  ["marshall", "584", "Marshall Islands", "oceania", ["marshall islands", "the marshall islands"]],
  ["micronesia", "583", "Micronesia", "oceania", ["federated states of micronesia"]],
  ["palau", "585", "Palau", "oceania", []],
  ["nauru", "520", "Nauru", "oceania", []],
];

// Map shapes matched by name: pieces that belong to another country, and countries whose shape has no iso id.
window.FULL_MERGE = { Somaliland: "somalia", "N. Cyprus": "cyprus", "Siachen Glacier": "india", Kosovo: "kosovo" };

// Which seas each new country sits on, so islands can be reached and coasts can launch fleets.
window.EXTRA_COASTS = {
  atlantic: ["iceland", "netherlands", "belgium", "westernsahara", "mauritania", "senegal", "gambia", "guineabissau", "guinea",
    "sierraleone", "liberia", "ivorycoast", "togo", "benin", "cameroon", "eqguinea", "gabon", "congo", "namibia", "capeverde",
    "saotome", "guyana", "suriname", "uruguay", "bahamas", "barbados", "haiti", "dominicanrep"],
  pacific: ["honduras", "elsalvador", "nicaragua", "northkorea", "taiwan", "fiji", "vanuatu", "samoa", "tonga", "kiribati",
    "marshall", "micronesia", "palau", "nauru"],
  arctic: ["iceland"],
  caribbean: ["belize", "honduras", "nicaragua", "haiti", "dominicanrep", "trinidad", "barbados", "grenada", "stvincent", "stlucia",
    "dominica", "antigua", "stkitts"],
  indian: ["pakistan", "bangladesh", "myanmar", "srilanka", "maldives", "oman", "yemen", "djibouti", "comoros", "mauritius",
    "seychelles", "timorleste"],
  persiangulf: ["kuwait", "bahrain", "qatar", "uae", "oman"],
  arabian: ["pakistan", "oman", "yemen"],
  redsea: ["eritrea", "djibouti", "yemen", "jordan", "israel"],
  mediterranean: ["tunisia", "malta", "cyprus", "lebanon", "syria", "israel", "palestine", "monaco", "albania", "montenegro",
    "bosnia", "slovenia"],
  blacksea: ["georgia"],
  southchina: ["brunei", "cambodia", "taiwan"],
};

// Shapes that touch only through an overseas piece (French Guiana), and short crossings players expect.
window.FULL_DROP = [["france", "brazil"], ["france", "suriname"]];
window.FULL_BRIDGES = [["denmark", "sweden"], ["malaysia", "singapore"], ["saudi", "bahrain"], ["uk", "france"]];

// Build the place data for a map: "study" (the 76 on the list) or "full" (every country).
window.buildMapset = function (name) {
  const w = window;
  const base = w.STUDY_DATA || (w.STUDY_DATA = {
    COUNTRY_ROWS: w.COUNTRY_ROWS.slice(), LAND_LINKS: w.LAND_LINKS.slice(),
    WATER_ROWS: w.WATER_ROWS.map((x) => ({ ...x, coasts: x.coasts.slice() })), SHAPE_MERGE: { ...w.SHAPE_MERGE },
  });
  if (name !== "full") return { ...base, WATER_ROWS: base.WATER_ROWS.map((x) => ({ ...x, coasts: x.coasts.slice() })) };
  const drop = new Set(w.FULL_DROP.map((p) => p.slice().sort().join("|")));
  const seen = new Set(), links = [];
  for (const [a, b] of w.FULL_LINKS.concat(w.FULL_BRIDGES)) {
    const id = [a, b].sort().join("|");
    if (drop.has(id) || seen.has(id)) continue;
    seen.add(id); links.push([a, b]);
  }
  return {
    COUNTRY_ROWS: base.COUNTRY_ROWS.concat(w.EXTRA_ROWS),
    LAND_LINKS: links,
    WATER_ROWS: base.WATER_ROWS.map((x) => ({ ...x, coasts: x.coasts.concat(w.EXTRA_COASTS[x.key] || []) })),
    SHAPE_MERGE: { ...w.FULL_MERGE },
  };
};

// In the page: pick the map before the game reads it. The choice is remembered per browser; a one-off
// "#map=full" or "#map=study" in the address wins (the shared world uses that to follow its host).
(function () {
  if (typeof location === "undefined") return;
  let want = "study";
  try { want = localStorage.getItem("nameclaim.map") || "study"; } catch { /* storage blocked */ }
  const m = /[#&]map=(full|study)/.exec(location.hash);
  if (m) want = m[1];
  window.MAPSET = want === "full" ? "full" : "study";
  Object.assign(window, window.buildMapset(window.MAPSET));
  window.STUDY_KEYS = new Set(window.STUDY_DATA.COUNTRY_ROWS.map((r) => r[0]));
})();
