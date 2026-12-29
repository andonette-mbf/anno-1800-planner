import pack from "./construction-1800.json";
import { SILO_ON, type BuildStep } from "./ledger";

type RecordRow = [string,string,Record<string,number>,number,number|null,number|null];
const costs = new Map((pack.rows as RecordRow[]).map(([name,region,materials,revision,credits,upkeep])=>
  [region+"|"+name,{materials,revision,credits,upkeep}]));

export function buildingCost(region:string, building:string) {
  const page = building.startsWith(SILO_ON) ? "Silo" :
    building.replace(/:.*| \(.*$/,"").replace(/^(Bootmaker|Clockmaker|Coachmaker|Goldsmith|Jeweller)'s$/,"$1s")
      .replace("Oil Lamps Factory","Oil Lamp Factory");
  return costs.get((region==="ct" ? "ow" : region)+"|"+page);
}

// Only new production is priced. Existing capacity already costs upkeep,
// and a housing upgrade is not a second running factory.
export function productionBudget(region:string, steps:Pick<BuildStep,"building"|"count"|"silo"|"newSilos">[]) {
  let credits=0, upkeep=0;
  const missing=new Set<string>();
  const lines:{building:string;count:number;credits?:number;upkeep?:number}[]=[];
  function add(building:string,count:number) {
    if (!count) return;
    const bill=buildingCost(region,building);
    const build=bill?.credits==null ? undefined : bill.credits*count;
    const maintenance=bill?.upkeep==null ? undefined : bill.upkeep*count;
    if (build==null || maintenance==null) missing.add(building);
    credits+=build ?? 0;
    upkeep+=maintenance ?? 0;
    lines.push({building,count,credits:build,upkeep:maintenance});
  }
  for (const step of steps) {
    if (!step.building) continue;
    add(step.silo ? "Silo" : step.building,step.count);
    if (!step.silo && step.newSilos) add("Silo",step.newSilos);
  }
  return {credits,upkeep,lines,missing:[...missing]};
}

export type Budget = ReturnType<typeof productionBudget>;

export function trialCost(value:string) {
  if (!value.trim()) return;
  const amount=Number(value);
  return Number.isFinite(amount) && amount>=0 && amount<=Number.MAX_SAFE_INTEGER ? amount : undefined;
}

// Compare against buying just the residual amount after shipping spare goods.
// Delivery costs common to both options cancel. A blank extra cost is unknown.
export function compareCosts(budget:Budget, residual:number, price?:number, extra?:number) {
  if (budget.missing.length || residual<=1e-9 || extra==null) return;
  const running=budget.upkeep+extra;
  const saving=price==null ? undefined : residual*price-running;
  return {running,threshold:running/residual,saving,
    minutes:saving!=null && saving>1e-9 ? budget.credits/saving : undefined};
}
