# Name & Claim

A world conquest game played on a map with no labels. To take a country you have to type its name.
To sail across a body of water you have to name that too.

It covers exactly the places on a class map test: 76 countries and 15 bodies of water.

**Play:** https://mr-pythoneer.github.io/name-and-claim/

## How it plays
- Pick a homeland and name it. Then expand into countries that touch your land, spending troops.
- Build Markets (gold), Barracks (troops), Forts (survive one loss), Map Offices (hint tokens) and Ports.
- A Port lets you chart the water on its coast. Once you name that water, every country on its shores is in reach.
- Your lands rebel and storms close your sea routes. Name the flashing place before the timer runs out.
  Places you've missed come up more often.
- Rival empires grow and invade. Name the country under attack to defend it.
- Campaigns: the whole world, or one region (Americas, Europe, Africa, Asia & Oceania). Easy, Normal or Hard.

## Study tools
- **Practice test**: each place lights up one at a time and you type its name. Your misses come back at the end.
- **Atlas**: every place, coloured by how well you know it (bronze, silver, gold). Hover or tap to see names.
- Answers ignore case and accents, allow small typos and accept common alternatives (USA / United States, UK / Britain, DRC, Czech Republic…).
  Typing a different real place (Niger for Nigeria) is never accepted, and the map shows you where that place actually is.

## Development
```
python3 tools/build.py      # bundles src/ + vendor/ into docs/index.html (one offline file, no network requests)
node tools/check_data.js    # every place has a shape, all campaigns are connected, aliases don't collide
```
Map data comes from world-atlas 2.0.2 (Natural Earth 1:50m), and d3-geo / topojson-client are vendored in `vendor/`.
