import { depositUse, fertilityGroups, FERT_SOCKET, regionFertility } from "./fertility";
import { islandSeeds } from "./seeds";
import type { CompanionData } from "./store";

// Planning assumptions for a large capital. Count individual wells, regardless
// of refinery placement. Gas plants and the Manola dam use no oil.
export const powerDefaults = { crown: 5, other: 6, fuel: 4, buffer: 25, gas: 4 };
export type Targets = Record<string, number>;
export function resourcePlan(d: CompanionData, targets: Targets) {
  const plan = { ...powerDefaults, ...targets };
  const oil = Math.ceil(((plan.crown + plan.other) * 3 + plan.fuel) * (100 + plan.buffer) / 100);
  const groups = fertilityGroups("anno1800");
  const islands = d.islands.map(name => {
    const items = d.islandItems[name];
    const region = d.islandRegions[name];
    return { name, region, list: regionFertility("anno1800", region), have: items?.[FERT_SOCKET] ?? [],
      seeds: [...islandSeeds(d, name).values()].map(seed => seed.crop),
      use: depositUse("anno1800", items, d.islandChecks[name] ?? []) };
  });
  const deposits = [...new Set(["Oil", "Gas", ...groups.flatMap(g => g.all.deposits)])].map(name => {
    const locations = islands.flatMap(i => {
      const count = i.use.find(u => u.name === name);
      if (!count && !i.list?.deposits.includes(name) && !i.have.includes(name)) return [];
      return [{ island: i.name, region: i.region, total: count?.total,
        present: i.have.includes(name), used: count?.capped ? count.used : undefined }];
    });
    const owned = locations.reduce((sum,l) => sum + (l.total ?? 0), 0);
    const unknown = locations.filter(l => l.total == null);
    const suggested = 1 + locations.reduce((sum,l) => sum + (l.used ?? 0), 0);
    const target = name === "Oil" ? oil : name === "Gas" ? plan.gas * 6 : targets[name] ?? suggested;
    const gap = Math.max(0, target - owned);
    const regions = groups.filter(g => g.all.deposits.includes(name)).map(g => g.label);
    return { name, suggested, target, owned, gap, unknown, locations, regions };
  });
  const crops = groups.map(g => {
    const local = islands.filter(i => i.list === g.all);
    return { group: g.key, label: g.label, islands: local.map(i => i.name), missing: g.all.fert.filter(f => !local.some(i => i.have.includes(f) || i.seeds.includes(f))) };
  });
  return { deposits, crops };
}
