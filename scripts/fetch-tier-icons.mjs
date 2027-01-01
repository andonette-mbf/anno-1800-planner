// Resident pictures from the Population pages of the Anno 1800 and 117
// Fandom wikis. Keep their 64px thumbnails locally for high-density screens.
// Run with node scripts/fetch-tier-icons.mjs [--force].
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const sources = {
  anno1800: {
    farmers: "Farmer", workers: "Worker", artisans: "Artisan", engineers: "Engineer",
    investors: "Investor", scholars: "Scholar", tourists: "Tourist", jornaleros: "Jornalero",
    obreros: "Obrera", artista: "Artista", explorers: "Explorer", technicians: "Technician",
    shepherds: "Shepherd", elders: "Elder",
  },
  anno117: {
    liberti: "Liberti", waders: "Waders", plebeians: "Plebeians", smiths: "Smiths",
    equites: "Equites", aldermen: "Aldermen", patricians: "Patricians", mercators: "Mercators", nobles: "Nobles",
  },
};
const icons = {};
for (const [game, names] of Object.entries(sources)) {
  const wiki = 'https://' + game + '.fandom.com/';
  const dir = path.join(root, "public/icons/tiers", game);
  fs.mkdirSync(dir, { recursive: true });
  const prefix = game === 'anno1800' ? "Portrait " : "Infoicon ";
  const titles = Object.values(names).map(name => "File:" + prefix + name + ".png");
  const params = new URLSearchParams({ action: "query", format: "json", titles: titles.join("|"),
    prop: "imageinfo", iiprop: "url", iiurlwidth: "64" });
  const response = await fetch(wiki + "api.php?" + params, { headers: { "User-Agent": "anno-1800-planner/1.0 (data extraction; contact via repo)" } });
  const pages = Object.values((await response.json()).query.pages);
  icons[game] = {};
  for (const [id, name] of Object.entries(names)) {
    const file = path.join(dir, id + ".webp");
    const title = "File:" + prefix + name + ".png";
    const url = pages.find(p => p.title === title)?.imageinfo?.[0]?.thumburl;
    if (!url?.startsWith("https://static.wikia.nocookie.net/" + game + "/images/")) throw Error(title);
    if (!fs.existsSync(file) || process.argv.includes("--force")) {
      const bytes = execFileSync("curl", ["-fsSL", "--retry", "2", "-A", "Mozilla/5.0",
        "-e", wiki, "-H", "Accept: image/webp", url.split("?")[0]]);
      if (bytes.toString("ascii", 8, 12) !== "WEBP") throw Error("Invalid thumbnail for " + title);
      fs.writeFileSync(file, bytes);
    }
    icons[game][id] = "/icons/tiers/" + game + "/" + id + ".webp";
    console.log(game, id);
  }
}
fs.writeFileSync(path.join(root, "src/lib/tierIcons.json"), JSON.stringify(icons, null, 2) + "\n");
