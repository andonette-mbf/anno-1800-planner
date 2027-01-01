// Build 177 — how many residents each Anno 1800 building employs.
//
// The legacy data has rates and recipes but no workforce, so the island card
// could not say "these buildings need 180 Farmers and 400 live here". This
// cuts that column from the wiki: every building the ledger knows → its page's
// Infobox Building → `Workforce Type X` / `Workforce Amount X` per region tab.
//
// Same rules as extract-culture.mjs: the API (api.php) is open even though the
// rendered site blocks scrapers, and Fandom 403s a default user-agent, so UA
// is load-bearing. Each row pins the page revision it was read from.
//
//   npm run extract:workforce        (bump PACK first)
//
// Output: src/lib/workforce-1800.json
//   { pack, source, rows: [building, region, tier, workers, revision] }
// It prints every building it found no figure for — those simply take no
// part in the workforce line (never a guessed number).
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import Module from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACK = 2;
const API = "https://anno1800.fandom.com/api.php";
const UA = "anno-1800-planner/1.0 (data extraction; contact via repo)";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(root, "tests", "build");
execSync("npx tsc -p tests/tsconfig.items.json", { cwd: root, stdio: "inherit" });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};
const require = createRequire(import.meta.url);
const L = require(path.join(out, "lib/ledger.js"));
const D = require(path.join(out, "lib/data.js"));

// The region is read off the TIER, not the tab title — single-region pages
// leave `Tab A` blank (Potato Farm), and a tier lives in exactly one region.
const REGION = {
  farmers: "ow", workers: "ow", artisans: "ow", engineers: "ow", investors: "ow",
  jornaleros: "nw", obreros: "nw", artista: "nw", explorers: "ar", technicians: "ar",
  shepherds: "en", elders: "en",
};
// The wiki pluralises where the data does not ("Artistas" / "Artista").
const tkey = (s) => s.trim().toLowerCase().replace(/s$/, "");
const TIER = Object.fromEntries(Object.entries(D.POP).map(([id, p]) => [tkey(p.lbl), id]));

// Ledger name → wiki page, where they differ. The ledger's own decorations
// ("(silo)", "Orchard: Jam") are stripped first; these are spelling.
const PAGE = {
  "Bootmaker's": "Bootmakers", "Clockmaker's": "Clockmakers", "Coachmaker's": "Coachmakers",
  "Goldsmith's": "Goldsmiths", "Jeweller's": "Jewellers", "Oil Lamps Factory": "Oil Lamp Factory",
};
const pageOf = (name) => {
  const bare = name.replace(/\s*\((silo|New World|Old World|Enbesa|Arctic)\)\s*$/i, "").replace(/:.*$/, "").trim();
  return PAGE[bare] || PAGE[name] || bare;
};

// Unlock tasks also include buildings without a production recipe, such as shipyards.
const unlocks = require(path.join(root, "src/lib/unlocks-1800.json"));
const names = [...new Set([...L.buildingOptions("anno1800"), ...unlocks.map(row => row[2])])];
const pages = [...new Set(names.map(pageOf))];
const found = new Map(); // page → { rev, tabs: [region, tier, workers] }
for (let i = 0; i < pages.length; i += 40) {
  const batch = pages.slice(i, i + 40);
  const u = `${API}?action=query&format=json&redirects=1&prop=revisions&rvprop=content|ids&rvslots=main&titles=${encodeURIComponent(batch.join("|"))}`;
  const j = await (await fetch(u, { headers: { "User-Agent": UA } })).json();
  const back = {};
  for (const n of j.query.normalized || []) back[n.to] = n.from;
  for (const n of j.query.redirects || []) back[n.to] = back[n.from] || n.from;
  for (const p of Object.values(j.query.pages)) {
    const asked = back[p.title] || p.title;
    if (p.missing !== undefined || !p.revisions) continue;
    const w = p.revisions[0].slots.main["*"];
    const field = (k, tab) => new RegExp(`\\|${k} ${tab}[ \\t]*=[ \\t]*(.*)`).exec(w)?.[1].trim() || "";
    const tabs = [];
    for (const tab of ["A", "B", "C", "D"]) {
      const tier = TIER[tkey(field("Workforce Type", tab))];
      const region = REGION[tier];
      const n = Math.abs(Number(field("Workforce Amount", tab)));
      if (region && tier && n > 0) tabs.push([region, tier, n]);
    }
    found.set(asked, { rev: p.revisions[0].revid, tabs });
  }
}

const rows = [];
const none = [];
for (const name of names) {
  const hit = found.get(pageOf(name));
  if (!hit || !hit.tabs.length) { none.push(name); continue; }
  for (const [region, tier, n] of hit.tabs) rows.push([name, region, tier, n, hit.rev]);
}
rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
writeFileSync(
  path.join(root, "src/lib/workforce-1800.json"),
  JSON.stringify({ pack: PACK, source: "anno1800.fandom.com Infobox Building · Workforce Type / Amount", rows }, null, 0)
    .replace(/\],\[/g, "],\n[") + "\n"
);
console.log(`${rows.length} rows for ${names.length - none.length} of ${names.length} buildings`);
if (none.length) console.log("No workforce figure found for:\n  " + none.join("\n  "));
