// The study list: 76 countries and 15 bodies of water. Nothing else is playable.
// ids are ISO 3166 numeric codes, matching world-atlas countries-50m.json.
// Source-list typos are fixed here: St Lawerence, Rea Sea, Saudia Arabia, Ugunda.

window.REGIONS = [
  { key: "americas", name: "North & South America" },
  { key: "europe", name: "Europe" },
  { key: "asia", name: "Asia" },
  { key: "africa", name: "Africa" },
  { key: "oceania", name: "Oceania" },
];

// [key, iso id, display name, region, aliases]
window.COUNTRY_ROWS = [
  ["canada", "124", "Canada", "americas", []],
  ["greenland", "304", "Greenland", "americas", ["kalaallit nunaat"]],
  ["usa", "840", "USA", "americas", ["united states", "united states of america", "us", "america", "the us", "the usa"]],
  ["mexico", "484", "Mexico", "americas", []],
  ["guatemala", "320", "Guatemala", "americas", []],
  ["costarica", "188", "Costa Rica", "americas", []],
  ["panama", "591", "Panama", "americas", []],
  ["venezuela", "862", "Venezuela", "americas", []],
  ["cuba", "192", "Cuba", "americas", []],
  ["jamaica", "388", "Jamaica", "americas", []],
  ["colombia", "170", "Colombia", "americas", []],
  ["peru", "604", "Peru", "americas", []],
  ["brazil", "076", "Brazil", "americas", ["brasil"]],
  ["argentina", "032", "Argentina", "americas", []],
  ["chile", "152", "Chile", "americas", []],
  ["ecuador", "218", "Ecuador", "americas", []],

  ["uk", "826", "United Kingdom", "europe", ["uk", "britain", "great britain", "england", "the uk"]],
  ["france", "250", "France", "europe", []],
  ["spain", "724", "Spain", "europe", ["espana"]],
  ["portugal", "620", "Portugal", "europe", []],
  ["italy", "380", "Italy", "europe", []],
  ["greece", "300", "Greece", "europe", []],
  ["germany", "276", "Germany", "europe", ["deutschland"]],
  ["poland", "616", "Poland", "europe", []],
  ["ukraine", "804", "Ukraine", "europe", []],
  ["turkey", "792", "Turkey", "europe", ["turkiye"]],
  ["norway", "578", "Norway", "europe", []],
  ["finland", "246", "Finland", "europe", []],
  ["sweden", "752", "Sweden", "europe", []],
  ["ireland", "372", "Ireland", "europe", ["republic of ireland", "eire"]],
  ["denmark", "208", "Denmark", "europe", []],
  ["croatia", "191", "Croatia", "europe", []],
  ["romania", "642", "Romania", "europe", []],
  ["bulgaria", "100", "Bulgaria", "europe", []],
  ["czechia", "203", "Czechia", "europe", ["czech republic"]],
  ["serbia", "688", "Serbia", "europe", []],

  ["saudi", "682", "Saudi Arabia", "asia", []],
  ["iraq", "368", "Iraq", "asia", []],
  ["iran", "364", "Iran", "asia", []],
  ["kazakhstan", "398", "Kazakhstan", "asia", []],
  ["india", "356", "India", "asia", []],
  ["mongolia", "496", "Mongolia", "asia", []],
  ["china", "156", "China", "asia", []],
  ["russia", "643", "Russia", "asia", ["russian federation"]],
  ["japan", "392", "Japan", "asia", []],
  ["southkorea", "410", "South Korea", "asia", ["korea", "republic of korea", "s korea"]],
  ["indonesia", "360", "Indonesia", "asia", []],
  ["vietnam", "704", "Vietnam", "asia", ["viet nam"]],
  ["philippines", "608", "Philippines", "asia", ["the philippines"]],
  ["thailand", "764", "Thailand", "asia", []],
  ["malaysia", "458", "Malaysia", "asia", []],
  ["singapore", "702", "Singapore", "asia", []],

  ["egypt", "818", "Egypt", "africa", []],
  ["libya", "434", "Libya", "africa", []],
  ["algeria", "012", "Algeria", "africa", []],
  ["morocco", "504", "Morocco", "africa", []],
  ["ethiopia", "231", "Ethiopia", "africa", []],
  ["somalia", "706", "Somalia", "africa", []],
  ["chad", "148", "Chad", "africa", []],
  ["sudan", "729", "Sudan", "africa", []],
  ["niger", "562", "Niger", "africa", []],
  ["nigeria", "566", "Nigeria", "africa", []],
  ["ghana", "288", "Ghana", "africa", []],
  ["tanzania", "834", "Tanzania", "africa", []],
  ["angola", "024", "Angola", "africa", []],
  ["madagascar", "450", "Madagascar", "africa", []],
  ["southafrica", "710", "South Africa", "africa", []],
  ["drcongo", "180", "DR Congo", "africa", ["drc", "democratic republic of the congo", "democratic republic of congo", "congo kinshasa", "dem rep congo"]],
  ["kenya", "404", "Kenya", "africa", []],
  ["mozambique", "508", "Mozambique", "africa", []],
  ["malawi", "454", "Malawi", "africa", []],
  ["uganda", "800", "Uganda", "africa", []],

  ["australia", "036", "Australia", "oceania", []],
  ["newzealand", "554", "New Zealand", "oceania", ["aotearoa"]],
  ["png", "598", "Papua New Guinea", "oceania", ["png"]],
  ["solomon", "090", "Solomon Islands", "oceania", ["solomons", "solomon is"]],
];

// Extra map shapes that belong to a listed country (world-atlas splits them out).
window.SHAPE_MERGE = { Somaliland: "somalia" };

// Bodies of water. markers are [lon, lat] points on the map; coasts are listed countries on that water.
window.WATER_ROWS = [
  {
    key: "atlantic", name: "Atlantic Ocean", aliases: ["atlantic", "the atlantic"],
    markers: [[-38, 28], [-22, -22]],
    coasts: ["canada", "greenland", "usa", "brazil", "argentina", "venezuela", "uk", "ireland", "france", "spain",
      "portugal", "morocco", "norway", "denmark", "germany", "ghana", "nigeria", "angola", "drcongo", "southafrica"],
  },
  {
    key: "pacific", name: "Pacific Ocean", aliases: ["pacific", "the pacific"],
    markers: [[-132, 8], [168, 22]],
    coasts: ["usa", "canada", "mexico", "guatemala", "costarica", "panama", "colombia", "ecuador", "peru", "chile",
      "russia", "japan", "southkorea", "china", "philippines", "indonesia", "png", "solomon", "australia", "newzealand"],
  },
  {
    key: "arctic", name: "Arctic Ocean", aliases: ["arctic", "the arctic"],
    markers: [[95, 79], [-150, 76]],
    coasts: ["russia", "canada", "usa", "greenland", "norway"],
  },
  {
    key: "greatlakes", name: "Great Lakes", aliases: ["the great lakes", "great lake"],
    markers: [[-85.5, 44.6]],
    coasts: ["usa", "canada"],
    bonus: ["Superior", "Michigan", "Huron", "Erie", "Ontario"],
  },
  {
    key: "gulfmexico", name: "Gulf of Mexico", aliases: ["the gulf of mexico", "mexican gulf"],
    markers: [[-90, 25.5]],
    coasts: ["usa", "mexico", "cuba"],
  },
  {
    key: "caribbean", name: "Caribbean Sea", aliases: ["caribbean", "the caribbean", "the caribbean sea"],
    markers: [[-74, 14.5]],
    coasts: ["cuba", "jamaica", "mexico", "guatemala", "costarica", "panama", "colombia", "venezuela"],
  },
  {
    key: "stlawrence", name: "St. Lawrence River", aliases: ["st lawrence river", "saint lawrence river", "st lawrence", "saint lawrence", "the st lawrence river", "st laurence river", "saint laurence river"],
    markers: [[-69.5, 48.4]],
    coasts: ["canada", "usa"],
  },
  {
    key: "indian", name: "Indian Ocean", aliases: ["indian", "the indian ocean"],
    markers: [[78, -18]],
    coasts: ["india", "indonesia", "australia", "southafrica", "mozambique", "tanzania", "kenya", "somalia",
      "madagascar", "thailand", "malaysia"],
  },
  {
    key: "persiangulf", name: "Persian Gulf", aliases: ["arabian gulf", "the persian gulf", "the gulf"],
    markers: [[51.2, 27.2]],
    coasts: ["iran", "iraq", "saudi"],
  },
  {
    key: "redsea", name: "Red Sea", aliases: ["the red sea"],
    markers: [[38.6, 20.2]],
    coasts: ["egypt", "sudan", "saudi"],
  },
  {
    key: "mediterranean", name: "Mediterranean Sea", aliases: ["mediterranean", "the mediterranean", "the mediterranean sea", "med"],
    markers: [[17, 34.2]],
    coasts: ["spain", "france", "italy", "greece", "turkey", "croatia", "egypt", "libya", "algeria", "morocco"],
  },
  {
    key: "southern", name: "Antarctic (Southern) Ocean",
    aliases: ["southern ocean", "antarctic ocean", "the southern ocean", "the antarctic ocean", "southern", "antarctic"],
    markers: [[25, -60], [-110, -62]],
    coasts: ["australia", "newzealand", "southafrica", "argentina", "chile"],
  },
  {
    key: "arabian", name: "Arabian Sea", aliases: ["the arabian sea"],
    markers: [[64, 14.5]],
    coasts: ["india", "iran", "somalia"],
  },
  {
    key: "southchina", name: "South China Sea", aliases: ["the south china sea"],
    markers: [[114, 13]],
    coasts: ["china", "vietnam", "philippines", "malaysia", "indonesia", "thailand", "singapore"],
  },
  {
    key: "blacksea", name: "Black Sea", aliases: ["the black sea"],
    markers: [[34, 43.4]],
    coasts: ["turkey", "ukraine", "russia", "romania", "bulgaria"],
  },
];

// Which waters belong to each region campaign.
window.REGION_WATERS = {
  americas: ["atlantic", "pacific", "arctic", "greatlakes", "gulfmexico", "caribbean", "stlawrence"],
  europe: ["atlantic", "mediterranean", "blacksea", "arctic"],
  asia_oceania: ["pacific", "indian", "persiangulf", "arabian", "southchina", "redsea", "arctic", "southern"],
  africa: ["atlantic", "mediterranean", "redsea", "indian"],
};
