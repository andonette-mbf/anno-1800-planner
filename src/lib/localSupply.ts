import { empirePop } from "./lifestyle";
import { buildingWorkforce, missingProducerTier } from "./workforce";
import unlocks from "./unlocks-1800.json";
import { GOODS, POP } from "./data";
import { depositRoom, regionFertility } from "./fertility";
import { GAME_CONTENT, type Game } from "./games";
import { itemGood, itemNameForGood, type LedgerRow } from "./ledger";
import { plannedSeeds } from "./seeds";
import type { CompanionData } from "./store";

type IslandData = Pick<CompanionData,"islandSetups"|"islandRegions"> &
  Partial<Pick<CompanionData,"islandChecks"|"islandItems"|"islandPop"|"islands"|"workforceBonus">>;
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

const home = ["farmers", "workers", "artisans", "engineers", "investors"];
export const growthLines: Record<string, string[]> = {
  ow: home, ct: home, nw: ["jornaleros", "obreros", "artista"],
  ar: ["explorers", "technicians"], en: ["shepherds", "elders"],
};

// A partial save may start with Workers entered and no Farmers. Earlier
// unlocks still apply, but later tiers cannot be inferred.
function passedTier(d:IslandData,name:string,tier:string) {
  const line = growthLines[d.islandRegions?.[name]] ?? [];
  const i = line.indexOf(tier);
  return i>=0 && line.slice(i+1).some(t=>(d.islandPop?.[name]?.[t] ?? 0)>0);
}

// A shared building name can have different unlocks in each region.
// Only apply this to starting a new line. Recorded output remains real.
const gates = unlocks as [string,number,string,number][];
export function producerGate(d:IslandData,name:string,building:string) {
  const region = GAME_CONTENT.anno1800.regionNum[d.islandRegions?.[name]];
  const base = building.replace(/ \(New World\)$/, "");
  const rows = gates.filter(([, , b])=>b===base);
  const local = rows.filter(([tier])=>POP[tier]?.r===region);
  const required = local.length ? local : rows;
  if (!required.length && building.startsWith("Hacienda")) required.push(["obreros",1,building,0]);
  if (!required.length) return;
  const empire = empirePop(d.islandPop);
  if (!required.some(([tier,n])=>passedTier(d,name,tier) || (empire[tier]??0)>=Math.max(1,n))) return required[0];
}

export function canStartLine(d:IslandData,name:string,building:string,allowEarlier=false) {
  if (!d.islandPop || !d.islands) return true;
  if (producerGate(d,name,building)) return false;
  if (allowEarlier) {
    const job = buildingWorkforce(building,d.islandRegions?.[name],"anno1800");
    if (job && passedTier(d,name,job.tier)) return true;
  }
  return !missingProducerTier({
    islands:d.islands, islandRegions:d.islandRegions, islandChecks:d.islandChecks ?? {},
    islandPop:d.islandPop, workforceBonus:d.workforceBonus
  },name,building);
}

// A real resident need can be unlocked elsewhere. Stop at the missing
// factory before constructionSteps reserves any of its inputs.
function needsDelivery(d:IslandData,name:string,row:LedgerRow) {
  if (!row.res || row.net>=0 || row.produced>0) return false;
  const building = localBuilding(d,name,row.name);
  return !!building && !canStartLine(d,name,building,true);
}

export function constructionImports(d:IslandData,name:string,game:Game,rows:LedgerRow[]) {
  const imports = requiredImports(d,name,game);
  if (game!=="anno1800") return imports;
  return [...imports,...rows.filter(r=>needsDelivery(d,name,r)).map(r=>r.name)];
}

// Existing deliveries settle first. Keep a recorded supplier eligible
// for an uncovered balance, subject to the route's remaining capacity.
export function prefersLocal(d:IslandData,name:string,row:LedgerRow) {
  const building = localBuilding(d,name,row.name);
  if (!building || needsDelivery(d,name,row) || row.imp?.length || requiredImports(d,name).includes(row.name)) return false;
  const room = depositRoom("anno1800",d.islandItems?.[name],d.islandChecks?.[name] ?? []);
  // A charcoal kiln works even without a free coal deposit.
  return row.name==="Coal" || room?.[building.toLowerCase()] !== 0;
}
