import { GAME_CONTENT } from "./games";
import type { CompanionData } from "./store";
import { islandPaused, type Responsibility } from "./islandSetup";

const content = GAME_CONTENT.anno1800;
export function planningRegion(region?: string) {
  if (!region || !Object.prototype.hasOwnProperty.call(content.regionLabels, region)) return "";
  return content.regionAlias?.[region] ?? region;
}

export function regionTitle(group: string) {
  if (!group) return "Region unassigned";
  return Object.entries(content.regionLabels).filter(([id]) => planningRegion(id) === group)
    .map(([, label]) => label).join(" & ");
}

export type IslandPlan = {
  id: string;
  name: string;
  region: string;
  hold: boolean;
  paused: boolean;
  responsibilities: Responsibility[];
};
export type RegionalPlan = { group: string; capital: string; members: IslandPlan[] };

// The capital designation belongs to the island setup, so it travels with a
// rename or copied save and cannot survive deletion as a dangling reference.
export function regionalPlans(d: CompanionData) {
  const groups = new Map<string, RegionalPlan>();
  for (const name of d.islands) {
    const region = d.islandRegions[name] || "";
    const group = planningRegion(region);
    const plan: RegionalPlan = groups.get(group) ?? { group, capital: "", members: [] };
    const s = d.islandSetups[name];
    const id = s?.id || "";
    if (group && s?.capitalFor === group && !plan.capital) plan.capital = id;
    plan.members.push({ name, region, id, paused: islandPaused(s), hold: !!s?.hold, responsibilities: s?.responsibilities ?? [] });
    groups.set(group, plan);
  }
  return [...groups.values()];
}
