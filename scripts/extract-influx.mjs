// How many residents each met need puts in a house — the "Influx" column of
// the Anno 1800 Wiki's Needs page. The legacy data has only a tier's full
// capacity (`fh`); this is the breakdown (Farmers: Market 5, Fish 3, Work
// Clothes 2), which is what lets the app estimate a headcount from a house
// count and what is actually supplied (src/lib/headcount.ts).
//
// Same rules as extract-lifestyle.mjs: the API (api.php) is open even though
// the rendered site blocks scrapers, and Fandom 403s a default user-agent, so
// UA is load-bearing. Bump PACK when you regenerate.
//
//   node scripts/extract-influx.mjs      → src/lib/influx-1800.json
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

const tierByLabel = Object.fromEntries(Object.entries(C.POP).map(([id, t]) => [t.lbl.toLowerCase(), id]));
const tierOf = (word) => {
  const w = word.toLowerCase();
  return tierByLabel[w] || tierByLabel[w + "s"] || tierByLabel[w.replace(/s$/, "")] || null;
};
const goodId = new Map(C.g.map((g) => [g[1].toLowerCase(), g[0]]));
// Where the wiki's table and the app's data spell a good differently.
const ALIAS = {
  "penny farthings": "penny-farthings", "bear fur": "bear furs", saltpetre: "saltpeter",
  typewriters: "typewriter", "illuminated script": "illuminated manuscripts",
};
const KIND = { basic: "basic", luxury: "luxury", lifestyle: "lifestyle" };

// [tier, name, kind, residents per house, good id | null]. `name` is the
// good's display name as the app spells it, or — for a service — the wiki's
// label (Market, Pub, Local Mail…).
const rows = [];
const seen = new Set();
// Top-level "=== Farmers ===" tables only — the ==== Hacienda ==== and Eden
// Burning variants repeat them with other numbers.
const parts = text.split(/^===\s*([^=\n]+?)\s*===\s*$/m);
for (let i = 1; i < parts.length; i += 2) {
  const tier = tierOf(parts[i]);
  if (!tier || seen.has(tier)) continue;
  seen.add(tier);
  const body = parts[i + 1].split(/^====/m)[0];
  let kind = null;
  for (const row of body.split(/^\|-\s*$/m)) {
    const head = row.match(/\|\s*(Basic|Luxury|Lifestyle) needs/i);
    if (head) {
      kind = KIND[head[1].toLowerCase()];
      continue;
    }
    if (!kind) continue;
    const link = row.match(/\]\]\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
    if (!link) continue;
    const label = (link[2] || link[1]).trim();
    const cells = row.split(/^\|/m).slice(1).map((c) => c.split(/^\}/m)[0].trim());
    const n = Number(cells[2]);
    if (!(n > 0)) continue;
    const key = label.toLowerCase();
    const gid = goodId.get(ALIAS[key] || key) || null;
    const name = gid ? C.g.find((g) => g[0] === gid)[1] : label;
    rows.push([tier, name, kind, n, gid]);
  }
}

// The check that this read the right column: a tier's basic needs must add up
// to the capacity the app already has for it.
for (const [tid, t] of Object.entries(C.POP)) {
  const sum = rows.filter((r) => r[0] === tid && r[2] === "basic").reduce((a, r) => a + r[3], 0);
  console.log(`${t.lbl.padEnd(12)} basic ${String(sum).padStart(3)} / capacity ${t.fh}${sum === t.fh ? "" : "   ← DIFFERS"}`);
}
const out = { pack: PACK, source: "Anno 1800 Wiki — Needs", rev, rows };
writeFileSync(path.join(root, "src/lib/influx-1800.json"), JSON.stringify(out) + "\n");
console.log(`${rows.length} rows, wiki rev ${rev}`);
console.log("services:", [...new Set(rows.filter((r) => !r[4]).map((r) => r[1]))].join(", "));
