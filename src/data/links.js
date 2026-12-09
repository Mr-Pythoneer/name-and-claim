// Land links between listed countries. Two countries are linked if they share a border, or if
// only a narrow strip of unlisted countries lies between them (marked "via"), so nobody is stranded.
// Islands (Greenland, Cuba, Jamaica, Japan, Philippines, Madagascar, Australia, New Zealand,
// Solomon Islands) have no land links on purpose: they are reached by sea.
window.LAND_LINKS = [
  // Americas
  ["canada", "usa"], ["usa", "mexico"], ["mexico", "guatemala"],
  ["guatemala", "costarica", "via Honduras & Nicaragua"], ["costarica", "panama"], ["panama", "colombia"],
  ["colombia", "venezuela"], ["colombia", "ecuador"], ["colombia", "peru"], ["colombia", "brazil"],
  ["venezuela", "brazil"], ["ecuador", "peru"], ["peru", "brazil"], ["peru", "chile"],
  ["peru", "argentina", "via Bolivia"], ["chile", "argentina"], ["argentina", "brazil"],

  // Europe
  ["spain", "portugal"], ["spain", "france"], ["france", "germany"], ["france", "italy"],
  ["germany", "denmark"], ["germany", "poland"], ["germany", "czechia"], ["czechia", "poland"],
  ["poland", "ukraine"], ["czechia", "ukraine", "via Slovakia"], ["ukraine", "romania"],
  ["romania", "serbia"], ["romania", "bulgaria"], ["serbia", "bulgaria"], ["serbia", "croatia"],
  ["croatia", "italy", "via Slovenia"], ["serbia", "greece", "via North Macedonia"],
  ["greece", "bulgaria"], ["greece", "turkey"], ["bulgaria", "turkey"],
  ["norway", "sweden"], ["sweden", "finland"], ["norway", "finland"], ["denmark", "sweden", "Oresund Bridge"],
  ["uk", "ireland"], ["norway", "russia"], ["finland", "russia"], ["ukraine", "russia"], ["poland", "russia"],

  // Europe / Asia
  ["turkey", "iraq"], ["turkey", "iran"],

  // Asia
  ["iraq", "iran"], ["iraq", "saudi"], ["iran", "kazakhstan", "via Turkmenistan & Uzbekistan"],
  ["iran", "india", "via Pakistan"], ["kazakhstan", "russia"], ["kazakhstan", "china"],
  ["mongolia", "russia"], ["mongolia", "china"], ["china", "russia"], ["china", "india"],
  ["china", "vietnam"], ["china", "southkorea", "via North Korea"], ["india", "thailand", "via Myanmar"],
  ["vietnam", "thailand", "via Laos & Cambodia"], ["thailand", "malaysia"], ["malaysia", "singapore"],
  ["malaysia", "indonesia"], ["indonesia", "png"],

  // Africa
  ["egypt", "libya"], ["egypt", "sudan"], ["libya", "algeria"], ["libya", "chad"], ["libya", "niger"],
  ["libya", "sudan"], ["algeria", "morocco"], ["algeria", "niger"], ["niger", "nigeria"], ["niger", "chad"],
  ["chad", "nigeria"], ["chad", "sudan"], ["sudan", "ethiopia"], ["ethiopia", "somalia"], ["ethiopia", "kenya"],
  ["somalia", "kenya"], ["kenya", "uganda"], ["kenya", "tanzania"], ["uganda", "tanzania"],
  ["uganda", "drcongo"], ["tanzania", "drcongo"], ["tanzania", "malawi"], ["tanzania", "mozambique"],
  ["malawi", "mozambique"], ["mozambique", "southafrica"], ["angola", "drcongo"],
  ["sudan", "drcongo", "via South Sudan"], ["sudan", "uganda", "via South Sudan"],
  ["ghana", "nigeria", "via Togo & Benin"], ["ghana", "niger", "via Burkina Faso"],
  ["angola", "southafrica", "via Namibia"], ["chad", "drcongo", "via Central African Republic"],
];
