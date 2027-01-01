import { destination } from "./distribution";
import { depositRoom, regionFertility } from "./fertility";
import { GAME_CONTENT } from "./games";
import { exportGoals, islandPaused } from "./islandSetup";
import { placedSwaps } from "./items";
import { constructionSteps, siloRoom, type LedgerRow } from "./ledger";
import { empirePop } from "./lifestyle";
import { localOutputs } from "./productionPlan";
import { plannedSeeds } from "./seeds";
import { madeFor, skipped } from "./settlement";
import { balance, defaultPolicy, saleRate } from "./stock";
import type { CompanionData } from "./store";
import { buildingWorkforce, labourPool, localWorkforce, poolWorkforce } from "./workforce";

type Ledgers = Record<string,LedgerRow[]>;
const game = "anno1800";
const eps = 1e-9;

// A purchase marker has no quantity. Use only the gap left after the
// recorded deliveries. An explicit comparison may include paused islands.
export function supplyNeeds(data:CompanionData, ledgers:Ledgers) {
  return data.islands.flatMap(island=>(ledgers[island] ?? []).filter(r=>r.net < -eps)
    .map(r=>({island,good:r.name,rate:-r.net,bought:!!r.traded,category:r.res ? r.cat ?? 0 : 4})))
    .sort((a,b)=>Number(b.bought)-Number(a.bought) || a.category-b.category || b.rate-a.rate);
}
type Need = ReturnType<typeof supplyNeeds>[number];

// The post-trade net already paid for existing exports. Hold back only
// the outstanding portion of any production goal and extra recorded sales.
function remaining(data:CompanionData, island:string, row:LedgerRow, local = false) {
  const setup = data.islandSetups[island];
  const goal = exportGoals(setup?.purpose).find(g=>g.good===row.name)?.tpm ?? 0;
  const sent = (row.exp ?? []).reduce((n,e)=>n+e.tpm,row.dockOut ?? 0);
  const incoming = (row.imp ?? []).reduce((n,e)=>n+e.tpm,row.dockIn ?? 0);
  const stock = setup?.stocks?.[row.name];
  const sales = stock ? saleRate(stock) : 0;
  return { sales, net:row.net-(local ? 0 : incoming)-Math.max(0,goal-sent)-(sales ?? 0) };
}

export function compareSupply(data:CompanionData, ledgers:Ledgers, full:Ledgers, need:Need) {
  const {good,island,rate} = need;
  const options = data.islands.flatMap(name=>{
    const local = name===island;
    const setup = data.islandSetups[name];
    const region = data.islandRegions[name];
    const stock = setup?.stocks?.[good];
    const policy = stock?.policy ?? (destination(data,good) ? "share" : defaultPolicy(good));
    const here = ledgers[name]?.find(r=>r.name===good);
    const canMake = localOutputs(region).includes(good);
    if (!local && (!canMake || policy!=="share" || here?.traded || islandPaused(setup))) return [];
    const restrictions = [...(setup?.importOnly ?? []),...skipped(data,name),...madeFor(data,name)];
    const blocked = !canMake || restrictions.includes(good);
    const empty = {name:good,net:0,produced:0,used:0};
    const current = remaining(data,name,here ?? empty);
    const unknown = current.sales == null;
    const held = balance(good,here,stock);
    const spare = local || unknown || held.low || blocked ? 0 : Math.max(0,current.net);
    const missing = Math.max(0,rate-spare);
    const items = data.islandChecks[name] ?? [];
    const placed = data.islandItems[name];
    const crops = regionFertility(game,region)?.fert ?? [];
    const seeds = plannedSeeds(data,name);
    const staffed = full[name] ?? [];
    const output = staffed.find(r=>r.name===good);
    // Local demand is already in the destination row. Elsewhere, price
    // the additional delivery on top of the source's own requirements.
    const target = local ? (output ? -remaining(data,name,output,true).net : rate) :
      rate-remaining(data,name,output ?? empty).net;
    const warnings:string[] = [];
    const missingCrops:string[] = [];
    if (unknown) warnings.push("Check sale quantities and timing before relying on this estimate.");
    if (!local && held.low) warnings.push("Rebuild the reserve of "+held.keep+" t before loading.");
    if (blocked) warnings.push(!canMake ? "There’s no local recipe for this good in the region." :
      "Your plan already calls for this good to come from elsewhere.");
    if (!blocked && target < missing-eps && !held.low && !unknown)
      warnings.push(target<=eps ? "Filling the existing jobs would cover the shortage." :
        "Check staffing first. With every job filled, you’d still need "+Number(target.toFixed(3))+" t/min.");
    const rows = staffed.filter(r=>r.name!==good).map(r=>{
      const input = remaining(data,name,r);
      return {...r,traded:false,net:input.sales == null ? 0 : Math.max(0,input.net)};
    });
    rows.push({...output,name:good,produced:0,used:target,net:-target,traded:false});
    // Treat an existing purchase of an input as an import for this new
    // chain so its extra quantity stays visible in the comparison.
    const bought = (data.islandTrade[name] ?? []).filter(g=>g!==good);
    const steps = blocked || unknown || target<=eps ? [] : constructionSteps(rows,game,GAME_CONTENT[game].regionNum[region],
      [],siloRoom(items,game,region,empirePop(data.islandPop)),
      placedSwaps(game,placed),undefined,depositRoom(game,placed,items),[...restrictions,...bought],seeds);
    const pool = poolWorkforce(data,name,game);
    const staff = pool?.rows ?? localWorkforce(data,name,game);
    const have = pool?.have ?? labourPool(data,name,game);
    const added = new Map<string,number>();
    for (const s of steps) {
      if (!s.building || s.silo) continue;
      if (crops.includes(s.good) && !placed?.fert?.includes(s.good) && !seeds.has(s.building.toLowerCase()))
        missingCrops.push(s.good);
      const job = buildingWorkforce(s.building,region,game);
      if (!job) warnings.push("Check staffing for "+s.building+".");
      else added.set(job.tier,(added.get(job.tier) ?? 0) + job.n*s.count);
    }
    const jobs = [...added].map(([tier,count])=>{
      const available = (have[tier] ?? 0)-(staff.find(w=>w.tier===tier)?.need ?? 0);
      return {tier,count,available,short:Math.max(0,count-available)};
    });
    if (missingCrops.length) warnings.push("Check fertility for "+missingCrops.join(", ")+" before building.");
    return [{name,local,spare,missing,steps,jobs,warnings,blocked,unknown,held,missingCrops,shared:pool?.members}];
  });
  return options.sort((a,b)=>Number(b.local)-Number(a.local) || Number(a.blocked)-Number(b.blocked) ||
    b.spare-a.spare || a.warnings.length-b.warnings.length || a.steps.length-b.steps.length);
}
