// Lifestyle needs unlock one at a time, like every other need — but the legacy
// data this app was ported from carries no thresholds for them, so "lifestyle
// on" meant all six at once. This cuts the missing column out of the Anno 1800
// Wiki's Needs page: per resident tier, each lifestyle need and the population
// that unlocks it ("150 workers", "1 artista").
//
// Same rules as extract-culture.mjs: the API (api.php) is open even though the
// rendered site blocks scrapers, and Fandom 403s a default user-agent, so UA
// is load-bearing. Bump PACK when you regenerate.
//
//   node scripts/extract-lifestyle.mjs      → src/lib/lifestyle-1800.json
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACK = 1;
const API = "https://anno1800.fandom.com/api.php";
const UA = "anno-1800-planner/1.0 (data extraction; contact via repo)";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const C = JSON.parse(readFileSync(path.join(root, "src/lib/data.json"), "utf8"))._C;

const u = `${API}?action=query&prop=revisions&rvprop=content|ids&rvslots=main&titles=Needs&format=json`;
const res = await fetch(u, { headers: { "User-Agent": UA } });
if (!res.ok) throw new Error("wiki " + res.status);
const page = Object.values((await res.json()).query.pages)[0];
const rev = page.revisions[0].revid;
const text = page.revisions[0].slots.main["*"];

// Tier ids as POP spells them, by the label the wiki heads each table with.
const tierByLabel = Object.fromEntries(Object.entries(C.POP).map(([id, t]) => [t.lbl.toLowerCase(), id]));
// "150 workers" / "1 artista" / "1000 obreros" → tier id.
const tierOf = (word) => {
  const w = word.toLowerCase();
  return tierByLabel[w] || tierByLabel[w + "s"] || tierByLabel[w.replace(/s$/, "")] || null;
};
const goodName = new Map(C.g.map((g) => [g[1].toLowerCase(), g[1]]));
// Where the wiki's table and the app's data spell a good differently.
const ALIAS = {
  "penny farthings": "Penny-Farthings", "bear fur": "Bear Furs", saltpetre: "Saltpeter",
  typewriters: "Typewriter", "illuminated script": "Illuminated Manuscripts",
};

const rows = [];
const skipped = [];
// Top-level "=== Farmers ===" tables only — the ==== Hacienda ==== and Eden
// Burning variants repeat them with other numbers.
const parts = text.split(/^===\s*([^=\n]+?)\s*===\s*$/m);
for (let i = 1; i < parts.length; i += 2) {
  const tier = tierOf(parts[i]);
  if (!tier || rows.some((r) => r[0] === tier)) continue;
  const body = parts[i + 1].split(/^====/m)[0];
  const at = body.indexOf("Lifestyle needs");
  if (at < 0) continue;
  for (const row of body.slice(at).split(/^\|-\s*$/m).slice(1)) {
    const name = row.match(/\]\]\s*\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/)?.[1]?.trim();
    if (!name) continue;
    const cells = row.split(/^\|/m).slice(1).map((c) => c.trim());
    // The table's last row runs on into "|}" and the prose after it.
    const cond = cells[cells.length - 1].split(/^\}/m)[0].replace(/\|\}[\s\S]*$/, "").trim();
    const m = cond.match(/^([\d,]+)\s+([A-Za-z]+)$/);
    const good = goodName.get((ALIAS[name.toLowerCase()] || name).toLowerCase());
    // An empty cell is a need the tier has from its first resident.
    const by = cond === "" ? tier : m && tierOf(m[2]);
    // Mail, services and skyscraper-level needs aren't goods the ledger can
    // price by headcount.
    if (!good || !by) { skipped.push(`${tier}: ${name} (${cond.slice(0, 40)})`); continue; }
    rows.push([tier, good, by, m ? +m[1].replace(/,/g, "") : 0]);
  }
}

// Every lifestyle need POP knows must have found its row, or the gate would
// silently leave it always-on.
const missing = [];
for (const [tier, t] of Object.entries(C.POP))
  for (const [gid, def] of Object.entries(t.n)) {
    if (def[1] !== 2) continue;
    const name = C.g.find((g) => g[0] === gid)?.[1];
    if (!rows.some((r) => r[0] === tier && r[1] === name)) missing.push(`${tier}: ${name}`);
  }

writeFileSync(
  path.join(root, "src/lib/lifestyle-1800.json"),
  JSON.stringify({ pack: PACK, source: "Anno 1800 Wiki — Needs", rev, rows }, null, 0)
    .replace(/\],\[/g, "],\n[").replace('"rows":[', '"rows":[\n') + "\n"
);
console.log(`rev ${rev}: ${rows.length} rows`);
if (skipped.length) console.log("skipped (not goods):\n  " + skipped.join("\n  "));
if (missing.length) console.log("NO ROW FOR:\n  " + missing.join("\n  "));
