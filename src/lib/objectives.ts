import { buildSteps, settledLedgers } from "./autotasks";
import { DATASETS, DEFAULT_BAND } from "./dataset";
import { growthSources } from "./rome";
import type { Game } from "./games";
import { unlockedServices } from "./progression";
import type { CompanionData } from "./store";
import { islandWorkforce, poolWorkforce } from "./workforce";
export { objectives, growthTitle } from "./milestones";

export function currentWork(d: CompanionData, game: Game, island: string) {
  const items = d.islandChecks[island] || [];
  const live = d.islandPop[island] || {};
  const staff = poolWorkforce(d, island, game)?.rows || islandWorkforce(items, live, d.islandRegions[island], game);
  const gaps = (settledLedgers(d, game)[island] || []).filter(r => !r.traded && r.net < -1e-9)
    .sort((a,b) => Number(!!b.res) - Number(!!a.res) || a.net - b.net);
  const steps = Object.entries(buildSteps(d, game)[island] || {});
  const built = new Set(items.filter(c => c.done && !c.off).map(c => c.t.trim().toLowerCase()));
  const services = game === "anno1800" ? [...new Set(unlockedServices(d, island))]
    .filter(name => !built.has(name.toLowerCase())) : game === "anno117" ? [...new Set(Object.keys(live).flatMap(id =>
    live[id] > 0 ? growthSources(id,d.popCfg?.romePacks??0).filter(s => s.kind !== "good" &&
      s.cat <= (d.popCfg?.band ?? DEFAULT_BAND) && !built.has(s.lbl.toLowerCase())).map(s => s.lbl) : []))] : [];
  return { gaps, steps, staff: staff.filter(w => w.need > w.have), services };
}

// Empire-wide discovery, separate from deficit planning. Regional twins
// count once. Buying a good keeps it available without a local factory.
export function supplyCoverage(d: CompanionData, game: Game) {
  const ds = DATASETS[game];
  const goods = new Map<string,Set<string>>();
  for (const g of Object.values(ds.goods)) {
    if (!g.building || !g.rate) continue;
    const sources = goods.get(g.name) || new Set<string>();
    for (const [key, region] of Object.entries(ds.regions)) {
      const id = Number(key);
      if (game === "anno1800" && g.region !== id) continue;
      const state = { game, regionFilter: id, coalTime: 30, lifestyle: false, pop: {} };
      for (const recipe of ds.recipes(state, g.id))
        if (recipe.rate > 0) sources.add(region + " · " + recipe.building);
    }
    if (sources.size) goods.set(g.name, sources);
  }
  const covered = new Set<string>();
  for (const rows of Object.values(settledLedgers(d,game,true))) {
    for (const r of rows) if (r.produced > 1e-9 || r.traded) covered.add(r.name);
  }
  for (const name of d.islands)
    for (const good of d.islandTrade?.[name] || []) covered.add(good);
  const missing = [...goods].filter(([name]) => !covered.has(name))
    .sort(([a],[b]) => a.localeCompare(b));
  return { total: goods.size, missing };
}
