import { GOODCAT, GOODS } from "./data";
import type { IslandSetup } from "./islandSetup";

// All tiers and regions, including locked needs. Regional recipes for the
// same cargo share one display name in the ledger.
export const residentGoods = new Set(Object.keys(GOODCAT).map(id => GOODS[id].name).sort());
export const optionalGoods = [...new Set(Object.values(GOODS).map(g => g.name))]
  .filter(g => !residentGoods.has(g)).sort();

type Ports = { islands: string[]; islandSetups: Record<string, IslandSetup> };
export function configuredHub(data: Ports) {
  return data.islands.find(n => data.islandSetups?.[n]?.distribution != null);
}

export function centralHub(data: Ports) {
  const hub = configuredHub(data);
  return hub && data.islandSetups[hub].distribution?.enabled ? hub : undefined;
}

export function destination(data: Ports, good: string) {
  const hub = centralHub(data);
  return hub && (residentGoods.has(good) || data.islandSetups[hub].distribution?.extras.includes(good)
    || data.islands.some(n => data.islandSetups[n]?.importOnly?.includes(good))) ? hub : undefined;
}
