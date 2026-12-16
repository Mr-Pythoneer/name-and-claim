# Name & Claim

A world conquest game played on a map with no labels, solo or with friends on one shared map. To take a country you have to type its name.
To sail across a body of water you have to name that too.

It covers exactly the places on a class map test: 76 countries and 15 bodies of water.

**Play:** https://mr-pythoneer.github.io/name-and-claim/

## How it plays
- Pick a homeland and name it. Then expand into countries that touch your land, spending troops.
- Build Markets (gold), Barracks (troops), Forts (survive one loss), Map Offices (hint tokens) and Ports.
- Every country pays in by its size and position. Big countries give more troops and supplies (Russia gives about
  twice what Japan does). Countries on more seas, or with more land neighbours, give more gold through trade. Click
  any country to see what it yields before you take it. Areas are measured from the map shapes (`src/data/geo.js`).
  That is Classic; World War counts real population and economy instead (see "Population and economy" below).
- Click a building again to upgrade it. Markets, Barracks, Factories and Plazas go to level 10, Map Offices to 5,
  Forts to 3. Each level adds the same amount again (a level 3 Market makes 3.6 gold a second). A Plaza adds +20 happiness
  at level 1 and 5 more a level after that (+65 at 10). A Map Office lets you run 1 more country per extra level and makes
  hints faster. A Fort holds once per level; in the shared world it adds 15 to the siege cost per level. Every level
  costs half as much again as the one before, so a level 10 Plaza costs about 3,400 gold in all.
- Building or upgrading is one click on the building card. Your own countries are named in their panel on every map;
  a revolt, attack or disaster still hides the name until you've typed it.
- A Port lets you chart the water on its coast. Once you name that water, every country on its shores is in reach.
- Your lands rebel and storms close your sea routes. Name the flashing place before the timer runs out.
  Places you've missed come up more often.
- Rival empires grow and invade. Name the country under attack to defend it.
- Campaigns: the whole world, or one region (Americas, Europe, Africa, Asia & Oceania). Easy, Normal or Hard.
- **Entire world**: every country on the map, 198 of them, not just the 76 on the study list (`src/data/full.js`).
  Borders come from the map shapes themselves, so you expand through Bolivia, Honduras or Pakistan instead of
  skipping past them. Territories (Guam, Hong Kong, the Falklands...) and Antarctica stay grey. Four rival empires.
  Picking it reloads the page into the bigger map; picking any other campaign switches back. The Practice test and
  the Atlas always stay on the study list.
- **Training (Simulation 00)**: a guided three-minute run on a corner of Africa. It's offered the first time someone
  opens the site and can be replayed from Training on the menu.

### Running an empire (solo and the shared world use the same rules, in `src/data/economy.js`)
- **Supplies**: every claim costs supplies as well as troops, and every country you hold uses a little each second.
  Your capital makes a trickle; **Factories** make more. Past about seven countries you need Factories to keep growing.
- **Limit**: you can run 6 countries comfortably, plus 3 for each Map Office. Every country past the limit makes all
  your land less happy.
- **Happiness** (per country, 0–100): drops with distance from your capital, going past your limit and running out of
  supplies; land you conquer starts unhappy. A **Plaza** raises it, and so does a **festival**: pay some gold and type
  the country's name. Unhappy land pays less gold and troops. Below 15 it revolts: name it within 12 seconds or it breaks away.
- **Morale** (per empire): right answers, won sieges and held invasions raise it; wrong answers and lost land lower it.
  High morale makes claims cheaper and gives defenders less time against you (and you more time to defend in solo).

### Wonders (rules in `src/data/wonders.js`)
Each region has one wonder, and only one can be built per solo game or per simulation in the shared world.

| Wonder | Region | Effect for whoever holds it |
| --- | --- | --- |
| Grand Canal | Americas | +40% gold |
| Great Library | Europe | a free hint token every 90 s; in World War, research takes 30% less time. Where there are no hints (solo Hard) it gives +15% gold instead |
| Sun Citadel | Africa | +40% troops (in World War, +40% garrison growth) |
| Silk Exchange | Asia | +60% supplies made |
| Southern Lighthouse | Oceania | charting water is free, and your land is 10 happier |

- **Building one**: hold 3 of the region's study-list countries (2 in Oceania), open one of them and press the Wonder
  card. It costs 300 gold and 80 supplies up front. The map zooms to the region and highlights every study-list country
  there, one at a time in random order: type each name. No hints, no timer per name, and the clock keeps
  running. Every answer counts toward your Mastery.
- **Failing**: one wrong name ends it. Half the cost comes back and that wonder can't be tried again for 60 s.
  Esc twice gives up (it counts as a failure). If you lose the country you're building in, you get the full cost back.
- **Afterwards**: the wonder stays in its country and goes to whoever holds it, AI rivals included (they don't build
  them). A nuclear strike on it destroys it for the rest of the game. A small temple marker shows where each one stands;
  other countries in the region show who holds it without naming the country.
- **Shared world**: the server picks the order and checks each name. One player at a time per wonder; a run left idle
  for 2 minutes by a player who went offline is ended as a failure. Wonders are cleared at each new simulation.

## Sounds and alerts

When your land is in trouble the game makes a sound and shows you where:
- an air-raid siren when your land (or an ally's) is under siege, or a rival invades in a campaign
- a police siren when one of your countries revolts or rebels
- a klaxon when the nuclear-war countdown starts
- ticks for the last three seconds, then a fanfare if you held it or a thud if you lost it
- smaller sounds for taking land and for wrong answers

The map centres on the country with a pulsing red marker ("SIEGE", "REVOLT", "INVASION"). The marker never shows the
name, because naming it is the point. If you've moved the map away, click the alert box to go back. The speaker button
under the zoom buttons turns sound off or on, and the choice is remembered. The sounds are made in the browser with Web
Audio (`src/sound.js`), so there are no sound files and nothing is downloaded.

## Solo opponents
Each solo campaign draws its rivals at random from a pool of AIs (`src/data/ais.js`). They're listed on the left like
players in the shared world, marked AI; hover one to see how it plays. They play the naming game too: an AI only claims
countries it knows, and even then it gets the name wrong some of the time (some of its misses show up in your log).

| AI | How rare | Plays like |
| --- | --- | --- |
| Ethen | very rare | knows every country, takes the map in a few minutes |
| Trump | rare | starts in the USA if free, goes for Greenland, then Canada and the Panama Canal |
| Napoleon | rare | starts in France, knows only Europe, keeps trying Russia and never gets it |
| Genghis | rare | starts in Mongolia, fast over land, never crosses water |
| Pip | common | knows only Africa, almost never wrong |
| The Intern | common | knows a fifth of the map, guesses the rest, slow |
| Turtle | common | slow, never attacks you, big garrisons in World War |
| Blitz | common | fast, attacks early, misspells a lot |
| Captain Mira | common | knows every coast, islands first |
| Copycat | common | knows exactly the countries you've learned in the Atlas |
| Sleepy | common | does nothing for three minutes, then wakes up fast |
| Grudge | common | leaves you alone until you take one of its countries |
| Bookworm | common | knows everything, slow, never attacks |

An AI that would know fewer than five countries in a campaign isn't drawn for it (no Trump in an Africa campaign).

## World War rules
A second ruleset, for solo (pick **World War** under the difficulty buttons) and the shared world (on by default; the host can turn it off).
It plays like a war simulation:
- Troops live in countries. Every country you hold trains its own soldiers (more with Barracks), up to a limit.
- To attack, click a country. The panel shows which of your countries can reach it, each way to get there and how
  long it takes, and lets you send half, most, all but one, or an exact number (type it in the Exact box; it's capped
  so one troop stays behind). Type the country's name to send them.
- To attack from several countries at once, shift-click more of your countries (on the map or in the panel) while the
  target is selected. Each sends the same share by its fastest route, and they leave at different times so they all
  arrive together. Shift-click one again to take it out. Up to six countries per order; this also works for moving
  troops to your own or an ally's land in the shared world.
- Plan a route: with a target selected, press **Plan a route** and click your own countries in the order the army
  should pass through them, then click the target (or Done). Each hop is a normal march, sail or flight from the
  country before, so a route can take the long way on purpose, for example to land at the same time as an army from
  somewhere else. The panel shows the route's time next to the direct one, and a dotted line shows it on the map.
  Click a stop again to cut the route back to it; Direct route drops it. Moving troops between your own countries
  works the same way: pick where they go, then **Plan a route**.
- A **Depot** (World War only, up to level 3) makes every army setting off from its country 25% faster a level,
  including each hop of a planned route that leaves from it.
- **Research** (World War, in your capital's panel): one project at a time, paid for with troops from the capital,
  gold and supplies, and each level costs half as much again as the one before. It takes months of game time (a
  game month is 3 minutes of play), and each level a quarter as long again: Logistics and Conscription 2 months,
  Drill and Entrenchment 3, Air Strikes 4, Heavy Bombers 6, and the Nuclear Program a full year. It runs on the game
  calendar, so it stops while the game or the shared world is paused. The panel shows the time left and the date it
  finishes.
  - Logistics (3 levels): every army travels 15% faster a level.
  - Conscription (3): every country trains troops 15% faster a level.
  - Drill (3, needs Conscription): attacking armies fight 10% harder a level.
  - Entrenchment (2, needs Conscription): defenders fight 12% harder a level.
  - Air Strikes (needs Logistics): select a country near your capital or one of your Airfields, press Air strike
    and name it. The bombers kill 30% of its defenders (40 gold, 15 supplies; a wrong name wastes the fuel). They
    reload in 45 s.
  - Heavy Bombers (2, needs Air Strikes): strikes kill 12% more and reload 10 s sooner a level.
  - Nuclear Program (needs Heavy Bombers, Drill and Logistics 2): wipes a country off the map until the next
    simulation. You can only nuke a country you know to silver in your Atlas, and you have to type its name 15
    times within 60 seconds. Capitals can't be nuked. 400 gold and 120 supplies a warhead, and the next one takes
    5 minutes. Wasteland can't be claimed, crossed or attacked, and it no longer counts toward winning.
    A strike plays a cutscene (`src/cinema.js`, about 13 s, any key or click skips): the bomb is loaded into a
    bomber, it flies out, crosses the target country (its outline, never its name), drops the bomb, and a wide shot
    of the mushroom cloud. In solo the clock stops while it plays. In the shared world everyone sees it, except a
    player in the middle of a timed alert (a siege, a battle on their land, a revolt or a disaster to name).
  - A secret project, hidden until every country on the map is gold in your Atlas (the log says when it appears).
    It costs 400 troops, 4000 gold and 1200 supplies and takes 12 game years (the Great Library doesn't speed it
    up). When it finishes, a void ship comes through a rift, lifts you off the surface and jumps away as the world
    breaks apart (`Cinema.voidship`, about 17 s). Solo, that wins the campaign. In the shared world it ends the
    simulation for everyone, and the player who left wins it alone.
  - Planetary Defense (needs Air Strikes; 8 months): shoots down asteroids (below). In the shared world one player
    having it protects everyone.
  - Moonshot, a second secret: it appears once you hold every country of one continent on the map (a continent with
    at least 5 countries on it). 300 troops, 2500 gold, 800 supplies and 3 game years. When it finishes your flag goes
    up on the moon (`Cinema.moonshot`): solo, you win; in the shared world the simulation ends and you win it alone.
- No ceilings: countries keep training troops, and gold and supplies keep piling up. Airlifts still carry a few
  troops at a time.
- Armies travel across the map and you can watch them: tanks over land, ships by sea, planes by air. The time comes
  from the real distance. The attack panel always shows all three, and greys out one that can't get there (hover it
  for why):
  - **Land**: through your own countries, and through up to 2 countries that aren't yours (slower there).
  - **Sea**: from any coast, across a sea both coasts touch. Without a Port, or across a sea you haven't charted,
    ships are slower.
  - **Air**: anywhere in range (fast). With no Airfield a flight carries only 6 troops; an Airfield carries more.
- When they arrive, a battle runs for 10 to 30 seconds. Zoom in on it (or click its marker) to see the two armies, the
  front line, the gunfire and the losses. Forts and good morale help.
- **Retreat**: attacking armies break when their troops fall below 30% of the most they have had in that battle
  (troops and waves that joined count), and the battle ends there. **Defenders never break: they fight for their
  country to the last man.** In a clash between two armies on the move, either side can break.
  - An army falling back is drawn dimmer, with a fainter route line. It can't be given new orders and doesn't fight
    clashes on the way. If the country it's heading for is lost meanwhile, it joins the nearest land its owner holds.
  - The forecast still says who should win, and adds that attackers fall back below 30%.
- Each side can rally once per battle by naming the country: that side fights 1.5 times as hard until it ends.
- Enemy armies that meet on the way fight it out where they meet: tanks with tanks, ships with ships, planes with
  planes. Neither side gets a defender's bonus. The winner carries on to where it was going with whoever is left; the
  loser breaks at 30% like in a battle and falls back the way it came. Rally
  by naming the place it's fought over: the sea for ships, otherwise the nearest country either army is going to or
  coming from. In solo only your armies get caught this way; rivals' armies pass each other.
- Moving troops between your own countries needs no name: select one, press Move troops, click where they should go.
- An enemy army heading for your land sounds the siren and puts an INCOMING marker on the target with a countdown, so
  you have time to move troops in. When it lands the marker becomes BATTLE and the map zooms in on it.
- **Capital guard** (shared world, and solo World War for your homeland and every rival capital): every capital has a
  guard that never moves, sized by how many countries its owner holds: `ECON.capitalGuard(lands)` =
  15 × lands^1.25, rounded (1 country: 15, 2: 36, 4: 85, 8: 202, 16: 480, 30: 1053). A country trains about 0.1 to
  0.25 troops a second (plus 0.54 a Barracks level), so a 1-country capital is about as hard as a starting garrison and
  an 8-country capital takes roughly 2 to 3 minutes of that empire's own training to beat. Capitals can always be
  attacked, so moving every troop out of a big capital (or hiding it behind other land) doesn't leave it open.
  - It fights in every battle at the capital on top of the garrison and takes losses with it in proportion. The panel
    and the forecast show it separately ("Capital guard 106, garrison 40").
  - Afterwards it refills toward its full size, from empty to full in about 60 s. Losing land shrinks it at once;
    gaining land raises the full size and it grows into it. If the capital falls, the new capital's guard starts empty.
  - It can never be sent, moved, traded or airlifted, and isn't counted in the troops you can send. Air strikes on a
    capital hit the garrison and the guard in proportion. Capitals still can't be nuked.
  - Solo Classic keeps its own homeland rules.

### Population and economy (World War only; rules and figures in `src/data/stats.js`)
In World War a country yields by its real population and economy (about 2023: people in millions, economy size in
billions of US dollars, rounded), not by its land area. Classic is unchanged.
- **Troops** come from people: `0.08 × (population / 9.1 million)^0.38` a second. 9.1 million is the median of the
  198 countries.
- **Gold** comes from the economy, plus a little sea trade: `0.16 × (economy / $38 billion)^0.33 + 0.025` for each sea
  it touches (up to 4).
- **Supplies** come from industry (the economy) and a little from land (farmland and mines):
  `0.009 × (economy / $38 billion)^0.32`, times 0.8 to 1.25 for its area.
- Nothing yields less than 0.12 of a median country. The powers keep it playable: China and India train about 7 times
  what a median country does, the USA makes about 8.5 times its gold, and Nauru or Tonga train a sixth or less. The
  average study-list country trains what it did before (0.145 troops a second), so the capital guard and research
  costs still fit.
- **Unclaimed land** is guarded by its people: `4 + 7 × (population / 9.1 million)^0.38` troops, at most 60. China and
  India have 52, Germany 20, Mongolia 9, Nauru 5.
- Solo rivals use the same yields. Barracks, Markets and Factories add the same amounts as in Classic.
- The country panel says it in words: "Large population, strong economy: +0.14 troops, +0.44 gold, +0.03 supplies a
  second". Each word band holds at least a dozen countries. The real figures ("85 million people, economy $4.5
  trillion a year") only show on your own land when the panel shows its name: on the Entire world map, and not while
  you might have to type the name (under attack, a revolt, a disaster). On the study map your own land is "Your land"
  and the figures stay hidden.

| | troops a second (old, new) | gold (old, new) | supplies (old, new) | defenders when unclaimed (old, new) |
|---|---|---|---|---|
| China | 0.26, 0.54 | 0.29, 1.27 | 0.032, 0.080 | 26, 52 |
| India | 0.26, 0.55 | 0.29, 0.77 | 0.032, 0.048 | 26, 52 |
| USA | 0.26, 0.31 | 0.33, 1.50 | 0.032, 0.092 | 26, 32 |
| Germany | 0.11, 0.19 | 0.24, 0.80 | 0.014, 0.044 | 14, 20 |
| Mongolia | 0.20, 0.06 | 0.16, 0.13 | 0.026, 0.009 | 22, 9 |
| Iceland | 0.07, 0.02 | 0.22, 0.20 | 0.009, 0.008 | 10, 6 |
| Median of 198 | 0.07, 0.08 | 0.20, 0.18 | 0.009, 0.009 | 10, 11 |

(Gold here counts the seas each touches on the Entire world map.) `node tools/check_data.js` checks that all 198
countries have both figures.

### Time of year and building times (World War only; rules in `src/data/seasons.js`)
- The HUD shows the date, for example "12 Jan, year 2", and the season in each half of the world ("winter N /
  summer S"). A month lasts 3 minutes and a new game starts on 1 March, so a year takes 36 minutes. The date stops
  while the game or the shared world is paused, and a new simulation starts again at 1 March, year 1.
- **Hard winter** (December to February, in the far north and a few cold inland countries; nowhere in the south is
  cold enough) frosts those countries over on the map. Armies on a leg that starts or ends in one move 40% slower,
  armies inside one lose 1% of their troops every 10 seconds, and attackers there fight at 75%. The season when an
  army sets off decides its speed for the whole trip.
- **Wet season** in the tropics (rain hatching on the map) makes armies on land 20% slower on legs that start or end
  there. Ships and planes don't mind the mud.
- The country panel says what the season is doing there, and the attack panel warns you before you send an army into
  a hard winter.
- **Buildings take time.** A new building takes 20 seconds; each level after that takes longer (20 s times the level to
  the power 0.8: level 2 is 35 s, level 5 is 72 s, level 10 is 126 s). Airfields, Depots and Ports work the same way.
  You pay when you start; the building only works once it's finished. The panel shows a progress bar and the time
  left, and a small ring on the map shows how far along it is.
- One construction at a time in each country. **Cancel** gives back half the cost. A hard winter halves the building
  speed. Losing the country cancels its construction, with nothing back.
- Classic rules have no date and buildings still finish at once. When the host turns World War off, every
  construction under way finishes at once.

### Terrain and hard landings (World War only; rules in `src/data/terrain.js`)
- Every country has one main terrain. About 100 are written out by hand (Afghanistan, Switzerland, Nepal, the Caucasus,
  the Andes: mountains; the Congo basin, New Guinea, the Guianas: jungle; the Sahara and Arabia: desert; Finland,
  Sweden, Russia, Canada: forest; Poland, Ukraine, Hungary, Argentina, Kazakhstan: plains); the rest count as mixed
  ground.

  | Terrain   | Defenders  | Armies on land          |
  |-----------|------------|-------------------------|
  | Mountains | ×1.35      | 30% slower              |
  | Jungle    | ×1.25      | 30% slower              |
  | Forest    | ×1.15      | 10% slower              |
  | Desert    | ×1.0       | 15% slower, and they lose 1% of their troops every 15 s in that country's summer |
  | Plains    | ×0.95      | 15% faster              |
  | Mixed     | ×1.0       | normal                  |

- The speed counts on any land leg that starts or ends in that country: if either end slows armies down, the slower one
  counts, otherwise plains speed them up. It adds to the season's effect (a march into Afghanistan in a hard winter
  goes at 0.6 × 0.7). Ships and planes don't mind the terrain.
- **Hard landings.** An army that lands from the sea fights at 70% for the first 15 s of its battle, paratroopers at
  85%; after that, at full strength. No penalty if the attacker already holds a land neighbour of the target (a
  beachhead). This works with battle plans and research: each keeps its own share of the attack bonus.
- The country panel names the terrain and what it does ("Mountains: defenders fight 35% harder, armies on land move 30%
  slower."). The attack forecast counts the terrain and the landing and says so ("Landing from the sea: your troops
  fight at 70% for the first 15 s."), and the battle box shows both while they last. Solo rivals plan with them too.

The shared rules are in `src/data/war.js`; the map drawing is `src/warview.js`.

### Natural disasters
World War only (solo, and the shared world while the host has World War on). Classic has none.
- Each country has its own hazards, and they follow the calendar's seasons: tornadoes in the US in spring, hurricanes
  there from August to October and in the Caribbean from June to November, typhoons in Japan and the Philippines in
  late summer, monsoon floods in South Asia from June to September, bushfires in Australia from December to February,
  blizzards in Russia and Canada in winter, droughts in the Sahel and East Africa, earthquakes in Japan, Indonesia,
  Turkey, Iran, Italy, Chile and Peru at any time. Small, calm countries see very little.
- On average an empire of 5 countries gets one every 3 minutes or so, 10 countries every 2 and a quarter, 20 every 1
  and three quarters: more land means more disasters, but much less than in proportion. Japan alone gets one about
  every 3 minutes, a single ordinary country every 7. Never in the first 2 minutes of a game, a simulation or a new
  empire, and at least 40 s apart. Solo AI rivals get them too, and repair them on their own after about a minute.
- When one strikes, the alert says what it was ("A typhoon hit one of your countries") and the country flashes with a
  marker. Click the alert to see where. You have 30 s and two tries to name it; it counts in your Atlas. Name it in
  time and help goes out. Too slow, and the damage is half as bad again; the country stays marked on the map, and you
  can still click it and type its name later to send help.
- Damage (20 to 70%) cuts that country's gold, supplies, troop training and what its buildings make by that much.
  Earthquakes, tsunamis, hurricanes, typhoons and cyclones also kill 10 to 30% of its troops; earthquakes, floods,
  hurricanes and storm surges may knock a building down a level.
- Once it's named, its panel shows a **Repair** button: gold, supplies and troops, more for worse damage and bigger
  countries. The troops come from the country itself, or from the capital's spare troops if it's short. The damage
  then falls to nothing over 20 to 40 s. Left alone, it fades by itself over about 5 minutes.
- The shared world's log says "A typhoon hit Ana's land." and never names the country. The host can turn disasters off
  (`disasters off`) or strike one on purpose (`disaster <name> <country> <type>`).

Each country's hazards (written out for about 100 countries, from rules by region and climate for the rest) and the
numbers are in `src/data/disasters.js`.

### Asteroids, the sea creature and First Contact (World War)
- **Asteroids**: from game year 2, one every 1.5 to 3 game years or so. Planetary Defense shoots it down in orbit.
  If nobody has it, it hits 1 to 3 countries anywhere: half the garrison dies, buildings can lose a level, and on
  your own land it's a disaster you name to send help.
- **The sea creature**: rare, from game month 9. It rises out of a body of water next to your land and wrecks every
  coast on it, bleeding their troops, until someone names the water (40 s). Named in time: +150 gold, +40 supplies.
  Too slow: those coasts lose a third of their troops and a building (a Port first) and it sinks again by itself. In
  the shared world anyone can name it, and it picks a water with an online player on the coast.
- **First Contact** (shared world only, once a simulation at most, from game year 2 with at least 2 players online):
  a ship hovers over every online player's capital and drains its garrison. Anyone fires on any ship by naming the
  country under it (3 hits bring one down). All down: they leave and every empire gets 250 gold and 60 supplies. Still
  up after 3 game months: they leave if at least half went down; if not, the world falls and the simulation ends
  with nobody winning.
- The host can trigger them (`asteroid`, `creature [water]`, `contact`) or turn all three off (`events off`).

### Cutscenes
Every cutscene is drawn live on a canvas (no files), skips on any key or click, and stops the solo clock while it
plays: the nuke strike and nuclear war (`src/cinema.js`), the void ship, and in `src/cinema-*.js`:
- your capital falls (the flags change over, then the lights dim across your land);
- your first army over each ocean or sea (a radar plot, then landing craft on a beach, and the water's name);
- a last stand: a defence held by a handful, or a country that fought to the last man (at most every 4 minutes);
- a hurricane, typhoon or cyclone from a satellite, an eruption, or a tsunami, when one hits your land (never named:
  you still have to name the country);
- the asteroid (shot down, or hitting the map), the sea creature rising and being driven back, First Contact and
  how it ends, the moon landing;
- winning a solo campaign: the map fills with your colour while every place you named rolls past as credits.
In the shared world the server sends each page the cues meant for it (`pub.scenes`), and a page plays each once.

### Occupation and encirclement (rules in `src/data/occupation.js`)
World War only (solo, and the shared world while the host has World War on). Classic is unchanged.
- **Occupation.** A country you take in battle starts out occupied, whether it was a player's, an AI rival's or
  unclaimed land. Your founding capital, countries the host gives out with `take` and countries you get in a trade
  are never occupied.
- An occupied country makes 25% of its gold, supplies and troops at first, rising evenly to 100% over 4 minutes
  (2 minutes for land that was unclaimed). Its construction runs at the same reduced speed. The panel says
  "Occupied: makes 40% now, settles in 2:24." and the map shows a faint hatch.
- **Partisans** are active while the garrison is below a minimum: 30% of the defenders the country had when it was
  unclaimed, and never under 3 (3 for small and mid-sized countries, up to 8 for the biggest). While they are active
  the country trains no troops, and every 10 seconds they kill 1% of the garrison (at least 1 troop). If the garrison
  reaches 0 the country rises up and goes back to unclaimed land. This is separate from a revolt over happiness. The
  alert says "Partisans rose up in one of your countries" and never names it; click it to see where.
- If the country's previous owner takes it back while it is still occupied, it is liberated and the occupation ends
  at once.
- **Cut off.** A country is cut off when there is no path from it to your capital through your land or an ally's
  land over land borders, or across a sea you have charted whose coasts on both sides are yours or an ally's (no
  Port needed). Your capital is never cut off; without a capital, nothing is.
- A cut-off country trains no troops, makes half its gold and supplies, loses 1% of its garrison every 10 seconds and
  its construction pauses. The map gives it a dashed red outline with small dark crosses, and the panel says how to
  fix it: take a country between. You get an alert when land is cut off and another when it reconnects, each with a
  **Show where** button.
- Solo AI rivals follow both rules. In the shared world, which countries are occupied or cut off is public, and a new
  simulation clears both.

## Battle plans and supply lines
World War only (solo and the shared world). Classic is unchanged.

**Battle plans.** The attack panel for an enemy's or unclaimed country has a **Battle plan** row next to the normal
attack. The panel lists each group, its size, when it lands and what it costs, the map shows every group's path as a
dotted line, and the forecast includes the plan's bonus.
- **Waves**: the army splits into 2 to 5 waves that land 12 s apart. You type the target's name once per wave (4
  waves, 4 names), and every name counts in the Atlas. A wrong name calls off the waves not yet ordered; the ones
  already on their way still go. A wave that reaches a battle still going on there joins the attackers: +10% attack
  each, up to +30%. While fresh waves keep landing the defenders can't rally, until 12 s after the last one.
- **Combined assault**: a land, a sea and an air group, each from a different country of yours, timed to land at the
  same moment (sea needs a Port on a charted sea, air an Airfield in range). Type the name once per group, the slowest
  first. Two groups landing within 3 s of each other attack 20% harder, all three 40%. The air group can be as big as
  you like: no airlift limit. The panel picks the best country for each arm; click another, or Leave out.
- You have 90 s to finish ordering a plan. Esc calls off the rest.

**Supply lines.** Every army on its way to, or fighting in, a country its owner (or an ally) doesn't hold draws a dotted line, in
its owner's colour, back to the nearest country its owner holds (one with a Depot if it's no more than half as far
again). The line follows the same paths armies use: land borders and charted seas. Everyone sees everyone's lines.
- Sending an army to attack costs supplies for the line on top of the usual transport: troops × (0.1 + the line's
  length / 400), rounded up. Next door that comes to about a sixth of the troops (90 troops: 15 supplies, plus 16 to ship
  them by sea); 112 troops on a 24-unit line, 18 plus 19. A battle also eats 0.08 + 0.003 supplies a second for each
  attacking troop (100 attackers: about 0.4 a second).
- A line is cut while a country it passes through is held by an enemy (not an ally), or for 60 s after an enemy raids
  a country on it. Cut lines turn red and flash, and you're told: "Your army attacking ... is cut off."
- Out of supply (cut off, or its owner has no supplies left): the army loses 2% of its troops every 5 s and fights at
  0.7 until the line is open again.
- **Raid the supply line**: on an enemy's country, or unclaimed land an enemy's line runs through, if it's near your
  capital or one of your Airfields (the same range as an air strike). Name the country to send the raiders: 30 gold,
  and a wrong name loses 15. Every enemy line through there is cut for 60 s; your raiders then need 30 s to regroup.
- Solo: AI rivals' attacks have lines you can raid, and each rival tries to raid one of yours every 2.5 to 4.5 minutes
  when one runs near its land (with its usual accuracy). Rivals don't cut each other's lines.
- Shared world: the server works out every line, checks every raid and keeps lines and cuts in the world file; a new
  simulation clears them.

The numbers are in `src/data/plans.js`.

## Spies
Click a country held by an AI rival (solo) or by another player who isn't your ally (shared world; a truce is fine) and
press **Send a spy (40 gold)**. The spy names up to 3 places around that country: its land neighbours on the current
map, one at a time, highlighted, topped up with the waters off its coast if it has fewer. No hints, and
every answer counts in the Atlas.
- All right: a spy ring on that owner for 3 minutes. Click any of their countries to read the report. In solo Classic
  it says where the AI plans to attack next and roughly when, how many countries it holds and how strong it is; in solo
  World War you see its exact troop numbers. In the shared world you see their gold, troops, supplies, morale and (in
  World War) research. Claims and sieges on their land cost 20% less in Classic; in World War your armies fight 20%
  harder against them, and the forecast shows it.
- One wrong: the spy is caught and the 40 gold is lost. A solo rival attacks you sooner; a player is told ("A spy from
  Ana was caught in Kenya"). You can't spy on that owner again for 60 s.
- One spy at a time, one ring per owner. Esc or **Call the spy home** stops a spy; the gold stays spent. Rings are kept
  in the solo save and the world file, and cleared when a new simulation starts.

The shared numbers are in `src/data/spies.js`.

## The shared world (multiplayer)
One map, everyone on it. One computer hosts it:

```
node server/server.js
```

No installs are needed beyond Node. The server prints addresses like `http://192.168.1.20:8790`, and the rules and
map it's using. Everyone on the same Wi-Fi opens that address, picks **JOIN THE WORLD** and types a name.
The world is saved to `server/world.json`, so stopping and starting the server keeps it.
`node server/server.js --reset` wipes it.
- **Rules**: World War is the default. A new world starts with it on, and a save that never chose its rules (one from
  before this default) switches it on at the next start. A world where the host typed `war off` stays Classic.
  `--classic` and `--war` pick the rules at startup, and the choice is kept in the save.
- **Map**: a new world starts on the Entire world map (all 198 countries); an existing save keeps its map.
  `--map study` plays on the study list instead, `--full-world` (or `--map full`) on every country. Everyone's page
  loads the host's map.

The GitHub Pages copy has no server, so there JOIN THE WORLD only explains how to host.

**Empire list** (the Empire button in the top bar, solo and shared world): every country you hold, the ones that
need you first. Each row shows the country's outline, troops, happiness and what's wrong: a revolt, battle, enemy
army on the way, disaster, partisans, cut off, a thin border, unrest; a red count on the button says how many need
you now. Sort (needs you first, fewest troops, least happy, name), group (status, region), pin with the star, or show
only the ones that need you. **Build across your empire** picks one kind of building and builds or upgrades it in every country that can take
one, lowest level first, as far as your gold goes; the button shows how many and the total before you click. Click a row to see the country and manage it in its own panel; Festival and Repair work
straight from the row. A country's name stays hidden whenever its panel would hide it (it's the answer to a revolt,
disaster, battle or festival, or a Wonder run), so the list never gives answers away. **Find** takes any country
or sea by name, anyone's, with suggestions as you type; it's off during a timed "name the flashing place" alert, and
a country found this way counts as hinted (no Atlas credit for naming it next). Code: `src/empire.js`, with a
provider in `game.js` and in `world.js`.

**Routes.** An army marches overland through your own countries, and up to 2 others (`WAR.passMax`, slower there),
to reach one that borders the target, so land far behind your front can still attack and a narrow strip of someone
else's land doesn't block you (Saudi Arabia to Egypt goes through Jordan and Israel). Ships and planes take the short way round the world: the map is cut
in the middle of the Pacific, and a route can leave one edge and come back in at the other (Asia to the Americas
across the Pacific, not across the whole map). The route maths lives in `src/data/war.js`, shared by the page and
the server.

**Attack from** lists your countries nearest first, with Show all for every one that can reach the target. The first
pick is the nearest country whose army is about 1.6 times the defenders (as far as you know them, terrain counted),
else your biggest army.

**The Vault** (bottom of the home page) holds two video guides: *Hosting a class world* (for teachers: Node.js,
Download ZIP, `node server/server.js`, the admin commands) and *How the game plays* (a four-player World War game
and the study modes). The videos live in `docs/media/` and are served by GitHub Pages and by the shared-world server
(`/media/...`). They were recorded from real runs in headless Chrome; there is no sound, the captions carry it.

**Fog of war** (World War): you only see exact enemy troop numbers where your scouts can see them.
- Exact: your own and your allies' countries and armies; every country that borders one of yours by land, or shares a
  sea you've charted with one of your Port countries; everything of a player your spy ring is on; battles on any of
  those countries; and battles and clashes you or an ally fight in.
- Everything else is an estimate rounded to 5, the same as solo's scouts, shown as "about 300": the country panel, the
  forecast (it says "will likely" and that it works from an estimate), army labels on the map, the incoming alert, and
  the battle box for battles you watch from outside. The capital guard is always shown exactly: it follows the land
  its owner holds.
- The server never sends the exact numbers to anyone who can't see them. The shared update has them rounded, and each
  player's own update carries the exact ones they may see (`me.seen`), which the page puts over the rounded ones.
  Classic rules have no fog.

Rules (all the numbers live at the top of `server/server.js`):
- Pick any unclaimed country and name it to start. You get 5 minutes of protection.
- To take an unclaimed country, name it (costs troops). To take another player's country, name it to start a
  **siege**. If the owner types the name in time, the siege breaks and you lose the troops you sent.
- The owner gets about **10 seconds** when both armies are similar. A bigger attacking army cuts that (down to 4 s); a
  bigger defending army stretches it (up to 20 s). The attack panel shows how long they'd get before you commit.
- Siege cost = 10 + the garrison inside + 15 for a fort, plus the capital guard on a capital. Offline players are 50% harder to attack, and they earn at a quarter of the normal rate.
- Move troops into a country to make it more expensive to attack.
- Capitals can always be attacked. A country that just changed hands is safe for 2 minutes.
- If you lose everything you can start again anywhere unclaimed. You can also **Surrender** (top bar, click twice):
  all your land goes back to the world and you restart with starting gold and troops.
- **Alliances** (Alliance button, top bar): start one with a name and invite up to 3 other players. Allies can't
  attack each other, can expand through each other's land, can send each other gold and troops, and can break a siege
  on each other's land by naming the country. Leaving or being removed starts a 2-minute truce. Alliances last across
  simulations, and the end screen ranks them by land.
- **Big empires are fragile.** Every 30 seconds each online player with 4 or more countries may get a
  **rebellion** in one of them (never the capital). It's likelier the further you are over your limit, the more of
  your land is unhappy, the lower your morale, and the bigger you are. Name the country in 12 seconds (two tries)
  or it breaks free for anyone to take.
- **Capital guard.** Every capital has a guard that never moves, sized by the land its owner holds (see World War
  rules above: 15 for 1 country, 202 for 8). In Classic it's added to the siege cost of the capital, and it counts as
  defenders when working out how long the owner gets to answer. In World War it fights in every battle there.
- **Capitals can fall.** If yours falls, your morale drops by 20, all your land loses 25 happiness, and unhappy
  countries 3 or more steps from it break away. Your best-defended country becomes the new capital. Taking a big
  empire's capital takes a big army, but it doesn't matter how much other land they hold.
- **Armies get tired.** Every country you take adds army fatigue: 12 plus 0.8 per country you hold, and half as much
  again for an attack. It wears off at 1 point a second and shows in the top bar. From 30 your soldiers must rest
  between takes (up to about 20 s), claims cost more and sieges run slower. From 60 a take can fall back even with the
  right name: the troops are spent and you get nothing (33% at 90). At 100 they can't attack at all until they recover.
  Defending, calming revolts and moving troops never tire them. A player who knows every name now takes about 14
  countries in 3 minutes instead of 30 a minute, and slows down further as the empire grows.
- There's no player limit. The first 16 players get hand-picked colours, then new colours are generated.
  Load test on an M4 MacBook Air (`node tools/loadtest.js <players> <port>`, each fake player moving every 3-5 s):
  about 3 KB/s of upload per player at any size (updates are gzipped, at most 5 a second). 250 players used half a
  CPU core with updates arriving in under 0.05 s; 1,000 used about one core, under 0.1 s. At 2,000 a few
  connections failed while they all opened at once. On a home connection the upload speed runs out first:
  10 Mbit/s of upload is about 400 players.
- **Nuclear war:** once 95% of the world is claimed (73 of 76 countries), a 60-second countdown starts for everyone.
  When it ends, whoever holds the most land wins that simulation (ties share it), the map is wiped, and the next
  simulation begins. Players keep their names, colours and win counts. Before the results, the map plays the war:
  missiles launch from all over the world and a small mushroom cloud rises over every country (about 8 s).
- The server checks every answer, so nobody can claim land from the browser console.

### Trading
Any two players can trade, allied or not. Press **Trade** on a player's row in the players list, or **Trade with
Ana** on their country's panel.
- Each side can hold gold, troops, supplies and at most one country. One side can be empty (a gift); both can't.
  Countries are picked from a list or by clicking the map while the form is open. The form never names them: they
  are numbered west to east, labelled by region and buildings, and outlined on the map.
- A country can't be traded if it's a capital, under siege, in a battle, in revolt, or has an army on its way to it.
  It keeps its garrison and buildings. Its happiness drops to 60 if it was higher, and stays put if it was lower.
  A traded country is not made safe from attack the way a taken one is.
- The other player answers in the **Trade offers** box (top left, with a beep). Offers last 2 minutes (30 seconds
  with `--fast`), can be cancelled, and can go to offline players. Each player can have 3 open offers, and only one
  between the same two players.
- Accepting checks everything again. If either side no longer has what's in the offer, nothing moves, the offer stays
  open, and the sender is told why.
- Both players need land and must be past their 5 minutes of new-player protection, so a fresh name can't be used to
  feed another player.
- In World War, troops leave the giver's capital (all of its garrison can go; its capital guard can't be traded) and
  arrive in the receiver's capital. A player whose capital has fallen or is in a battle can't trade troops.
- The world log only says "Ana and Ben made a trade." Both players get the exact terms. Open offers are saved with
  the world and cleared when a new simulation starts.

### Host commands
Type these into the terminal where the server is running (`help` lists them):

| Command | What it does |
|---|---|
| **Look** | |
| `status` | simulation number, players online, how much is claimed, any host settings in effect |
| `players` | every player's land, gold, troops and wins |
| `info <name>` | one player in detail: capital with its garrison and capital guard, land, income, supplies, morale, alliance |
| `land <country>` | who holds a country, its troops, buildings, happiness, and any siege or revolt there |
| `log [lines]` | the world log with times (default 15 lines) |
| `alliances` | every alliance, its land and its members |
| `wonders` | each wonder: where it stands, who built it and who holds it |
| `disasters` | natural disasters going on: whose land, how bad, and whether they've been named or repaired |
| **Run the class** | |
| `pause` / `resume` | stop the clock: no income, no timers, no moves. Sieges, revolts and countdowns pick up where they left off |
| `peace <minutes>` | nobody can attack anybody; free land can still be claimed (`peace 0` ends it) |
| `rebels on\|off` | turn revolts and rebellions on or off (off also calms the ones going on) |
| `disasters on\|off` | natural disasters in World War (on by default; off also clears the damage) |
| `disaster <name> <country> <type>` | strike one of a player's countries now (`earthquake`, `typhoon`, `flood`, `blizzard`...; `disaster` alone lists them) |
| `events on\|off` | asteroids, the sea creature and First Contact in World War (on by default) |
| `asteroid` | an asteroid now (shot down if anyone has Planetary Defense) |
| `creature [water]` | the sea creature rises now, in that water or one with an online player's coast |
| `contact` | First Contact now: a ship over every online player's capital |
| `income <multiplier>` | scale everyone's gold and troop income, 0 to 5 (1 is normal) |
| `war on\|off` | World War rules, the default (also `--war` / `--classic` when starting). On: everyone's troops move into their capitals and sieges are called off. Off: armies go home, battles end with the defenders holding, and Classic is kept in the save |
| `date <month>` | World War: jump the calendar to the 1st of that month (`date january` brings the hard winter in the north). Armies already on the way keep their times |
| `fatigue on\|off\|<multiplier>` | how fast armies tire from taking land, 0 to 5 (1 is normal, `off` turns it off) |
| `rest <name>` | make one player's army fresh again |
| `giveall <amount> <gold\|troops\|hints\|supplies\|morale>` | the same gift to every player |
| `disband <alliance name>` | break up an alliance |
| `nuke [seconds]` | start the nuclear-war countdown now (default 60 s) |
| `nuke now` | end this simulation immediately and start the next |
| `cancel` | stop a countdown |
| `say <message>` | put a message in everyone's log |
| **Players and land** | |
| `give <name> <amount> <gold\|troops\|hints\|supplies\|morale>` | hand out (or take away, with a minus) resources |
| `take <name> <country>` | hand a country to a player (their capital if they have none) |
| `free <country>` | make a country unclaimed |
| `garrison <country> <troops>` | set the troops in a country |
| `build <country> <building> [level]` | add or upgrade a market, barracks, port, fort, office, factory or plaza; a level sets it directly (0 removes it, `none` clears them all) |
| `rebel <name>` | start a rebellion in one of a player's countries |
| `mood <name> <0-100>` | set the happiness of all a player's land (under 15 starts revolts) |
| `surrender <name>` | make a player give up all their land |
| `kick <name>` | remove a player; their land is freed |
| `rename <name> <new name>` | change a player's name |
| `shield <name> <minutes>` | protect a player from attacks (0 removes it) |
| **The world** | |
| `map full\|study` | switch to every country or back to the study list, live. Land off the study list goes back to nobody, and everyone's page reloads into the new map |
| `endat <percent>` | change when nuclear war starts, until the server restarts |
| `backup` | save a copy of the world next to the save file |
| `prune` | remove players who are offline, landless and in no alliance (asks you to type `prune yes`) |
| `wipe` | delete everything, players too (asks you to type `wipe yes`) |

Names can be shortened as long as only one player matches (`kick bo` finds Bobby). Countries can be typed the way
players type them: `land south africa`, `free drc`, small typos are fine. Pause, peace, rebels, disasters and income are kept in
the save file, so they survive a restart.

Some school and office Wi-Fi blocks devices from reaching each other. If friends can't connect, try a phone hotspot,
or put the same server on any host that runs Node.

## Replays
At the end of a game you can watch the whole of it again, sped up: every country changes colour as it changes hands,
over about 25 seconds.
- **Solo**: press **Watch the replay** on the end screen, won or lost. The replay is saved with the game. Games saved
  before replays existed still load; their replay starts from the moment they were loaded.
- **Shared world**: the end-of-simulation screen has **Watch the replay of simulation N**, and the title screen has
  **Replay of the last simulation** while the server has one.
- Controls: Play/Pause, 1x/2x/4x, a slider you can drag to any point, and Close. Space plays and pauses, Esc closes.
  The clock shows game time in solo and the time of day in the shared world. The list beside the map shows how many
  countries each empire holds at that moment. Nuked countries show as wasteland. Long quiet stretches (a paused
  class) are shortened so the replay spends its time on the fighting.
- The server records every change of hands in the current simulation, up to 20,000 (after that the replay is marked
  as cut short). `GET /api/replay` returns the last finished simulation, `GET /api/replay?live=1` the current one so
  far. Replays are kept in the save file and never sent in the live updates. The player is `src/replay.js`.

## Study tools
- **Practice test**: each place lights up one at a time and you type its name. Your misses come back at the end.
- **Find it on the map**: the reverse. You get a name and click the place yourself; the map doesn't move to it, so pan,
  zoom or use the region buttons. A wrong click shows what you clicked and where the right place is, and that place comes
  back once at the end. It keeps its own record for its weak spots and doesn't change Atlas medals (`src/study.js`).
- **Blank map test**: like the printed test. A plain map with numbers on it and a numbered answer sheet; click a number
  to go to its line, zoom in where numbers crowd. Hand it in to mark every line at once (small typos pass with a
  spelling note) and the results go into the Atlas. Print gives a black-on-white copy: the numbered map and empty
  answer lines on page 1, with close-ups of crowded areas like Europe, and the answer key on page 2.
- **Atlas**: every place, coloured by how well you know it (bronze, silver, gold). Hover or tap to see names.
- Answers ignore case and accents, allow small typos and accept common alternatives (USA / United States, UK / Britain, DRC, Czech Republic…).
  Typing a different real place (Niger for Nigeria) is never accepted, and the map shows you where that place actually is.

## Development
```
python3 tools/build.py      # bundles src/ + vendor/ into docs/index.html (one offline file, no network requests)
node tools/check_data.js    # every place has a shape, all campaigns are connected, aliases don't collide
node tools/make_full_links.js  # rebuilds src/data/full-links.js (borders for the entire world) after editing full.js
node tools/make_geo.js         # rebuilds src/data/geo.js (each country's area, for its yields) after editing the place lists
```
Map data comes from world-atlas 2.0.2 (Natural Earth 1:50m), and d3-geo / topojson-client are vendored in `vendor/`.
