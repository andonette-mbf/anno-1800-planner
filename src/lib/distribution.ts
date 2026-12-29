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

export function distributes(data: Ports, hub: string, good: string) {
  const rule = data.islandSetups[hub]?.distribution;
  return !rule?.selective || residentGoods.has(good) || rule.extras.includes(good)
    || data.islands.some(n => data.islandSetups[n]?.importOnly?.includes(good));
}

export function destination(data: Ports, good: string) {
  const hub = centralHub(data);
  return hub && distributes(data, hub, good) ? hub : undefined;
}

export function usePoolFor(data: Ports, island: string, good: string) {
  return !data.islandSetups[island]?.noPool?.includes(good) && !!destination(data,good);
}

export function exportSpare(data: Ports, island: string, good: string) {
  const setup = data.islandSetups[island];
  return !!destination(data,good) && !setup?.keepLocal?.includes(good)
    && (setup?.stocks?.[good]?.policy ?? "share") === "share";
}
