import { GOODS } from "./data";
import { depositRoom, regionFertility } from "./fertility";
import { GAME_CONTENT, type Game } from "./games";
import { itemGood, itemNameForGood, type LedgerRow } from "./ledger";
import { plannedSeeds } from "./seeds";
import type { CompanionData } from "./store";

type IslandData = Pick<CompanionData,"islandSetups"|"islandRegions"> &
  Partial<Pick<CompanionData,"islandChecks"|"islandItems">>;
const recipes = new Map(Object.values(GOODS).filter(g=>g.rate>0).map(g=>[g.region+"|"+g.name,g.id]));
const crops:Record<string,string> = {
  Saltpetre:"Saltpeter", Whales:"Whale Oil", Caribou:"Caribou Meat", Seals:"Seal Skin",
  Bears:"Bear Furs", Hibiscus:"Hibiscus Petals", Lobster:"Lobsters", Bees:"Beeswax",
};

// Check each recipe separately. A mill can still run on imported grain.
// A blank fertility list is unknown. Recorded farms and seeds take precedence.
export function requiredImports(d:IslandData, name:string, game:Game="anno1800") {
  const explicit = d.islandSetups?.[name]?.importOnly ?? [];
  if (game!=="anno1800") return explicit;
  const region = d.islandRegions?.[name];
  const resources = regionFertility(game,region)?.fert;
  const recorded = d.islandItems?.[name]?.fert;
  if (!resources || !recorded?.some(c=>resources.includes(c))) return explicit;
  const seeds = plannedSeeds({islandChecks:d.islandChecks ?? {},islandItems:d.islandItems},name);
  const existing = new Set(d.islandChecks?.[name]?.filter(c=>c.done).map(c=>itemGood(c.t)));
  const id = GAME_CONTENT.anno1800.regionNum[region];
  const missing = resources.flatMap(crop=>{
    if (recorded.includes(crop)) return [];
    const good = crops[crop] ?? crop;
    const recipe = recipes.get(id+"|"+good);
    const building = recipe && itemNameForGood(recipe);
    return recipe && building && !existing.has(recipe) && !seeds.has(building.toLowerCase()) ? [good] : [];
  });
  return [...explicit,...missing];
}

export function localBuilding(d:IslandData,name:string,good:string) {
  const region = GAME_CONTENT.anno1800.regionNum[d.islandRegions?.[name]];
  const id = recipes.get(region+"|"+good);
  return id && itemNameForGood(id);
}

// Existing deliveries settle first. Keep a recorded supplier eligible
// for an uncovered balance, subject to the route's remaining capacity.
export function prefersLocal(d:IslandData,name:string,row:LedgerRow) {
  const building = localBuilding(d,name,row.name);
  if (!building || row.imp?.length || requiredImports(d,name).includes(row.name)) return false;
  const room = depositRoom("anno1800",d.islandItems?.[name],d.islandChecks?.[name] ?? []);
  // A charcoal kiln works even without a free coal deposit.
  return row.name==="Coal" || room?.[building.toLowerCase()] !== 0;
}
