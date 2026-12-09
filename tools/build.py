#!/usr/bin/env python3
"""Bundle src/ and vendor/ into one self-contained page with no network requests.

Writes:
  vendor/world-data.js  - the TopoJSON wrapped as a script (also used when opening src/index.html)
  docs/index.html       - the playable page, served by GitHub Pages
"""
import json
import os
import re

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = os.path.join(root, "src")

# 1. wrap the map data so it loads from file:// too
topo = json.load(open(os.path.join(root, "vendor", "countries-50m.json"), encoding="utf-8"))
with open(os.path.join(root, "vendor", "world-data.js"), "w", encoding="utf-8") as f:
    f.write("window.WORLD_TOPO=" + json.dumps(topo, separators=(",", ":")) + ";\n")

html = open(os.path.join(src, "index.html"), encoding="utf-8").read()


def inline_script(match):
    path = os.path.normpath(os.path.join(src, match.group(1)))
    code = open(path, encoding="utf-8").read().replace("</script>", "<\\/script>")
    return "<script>\n" + code + "\n</script>"


def inline_style(match):
    css = open(os.path.join(src, match.group(1)), encoding="utf-8").read()
    return "<style>\n" + css + "\n</style>"


html = re.sub(r'<script src="([^"]+)"></script>', inline_script, html)
html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', inline_style, html)
icon = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#112a3c"/>'
        '<rect x="10" y="10" width="12" height="12" rx="2" fill="#e4572e" transform="rotate(45 16 16)"/></svg>')
html = html.replace("<!--FAVICON-->", '<link rel="icon" href="data:image/svg+xml,' + icon.replace("#", "%23").replace('"', "'") + '">')

assert "http://" not in re.sub(r'xmlns="http://www.w3.org/2000/svg"|http://www.w3.org/2000/svg', "", html.split("<script>")[0]), "external reference in head"

out = os.path.join(root, "docs", "index.html")
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, "w", encoding="utf-8").write(html)
print(out, round(os.path.getsize(out) / 1e6, 2), "MB")
