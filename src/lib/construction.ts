import { buildSteps, buildTaskText, findTask } from "./autotasks";
import pack from "./construction-1800.json";
import { depositForBuilding, depositUse, regionFertility } from "./fertility";
import { QUARTERS, SILO_ON } from "./ledger";
import type { growthImpact } from "./lookAhead";
import { plannedSeeds } from "./seeds";
import { balance } from "./stock";
import type { CompanionData } from "./store";
import { taskKey } from "./taskKey";

type Costs = Record<string,number>;
const costs = new Map((pack.rows as [string,string,Costs,number][]).map(([name,region,bill])=>[region+"|"+name,bill]));
const housing = [
  ["farmers","workers","artisans","engineers","investors"],
  ["jornaleros","obreros","artista"], ["shepherds","elders"], ["explorers","technicians"],
];
function residence(id:string) {
  const name = id[0].toUpperCase()+id.slice(1).replace(/s$/,"");
  return name + (id==="explorers" || id==="technicians" ? " Shelter" : " Residence");
}
function page(building:string) {
  if (building.startsWith(SILO_ON)) return "Silo";
  return building.replace(/:.*| \(.*$/,"").replace(/^(Bootmaker|Clockmaker|Coachmaker|Goldsmith|Jeweller)'s$/,"$1s")
    .replace("Oil Lamps Factory","Oil Lamp Factory");
}

type Work = { text:string; note:string; existing?:string };
type Impact = ReturnType<typeof growthImpact>;

// Price only the additional work. A forecast is never an inventory edit.
// Count each island's stores once, after adding housing and production.
export function constructionPlan(d:CompanionData, future:CompanionData, target:string, impact:Impact) {
  const before = buildSteps(d,"anno1800");
  const after = buildSteps(future,"anno1800");
  const h = impact.housing[0];
  const islands = new Set([target,...impact.changes.map(c=>c.name)]);
  return [...islands].map(name=>{
    const region = d.islandRegions[name];
    const setup = d.islandSetups[name];
    const placed = d.islandItems[name];
    const seeds = plannedSeeds(d,name);
    const crops = regionFertility("anno1800",region)?.fert ?? [];
    const deposits = depositUse("anno1800",placed,d.islandChecks[name] || []);
    const warnings = new Set<string>();
    const resources = new Set<string>();
    const missing = new Set<string>();
    const tasks:Work[] = [];
    const totals:Costs = {};
    const context = "For "+h.target+" "+h.label+" on "+target+".";
    function price(building:string,n:number) {
      if (!n) return;
      const bill = costs.get((region==="ct" ? "ow" : region)+"|"+page(building));
      if (!bill) { missing.add(building); return; }
      for (const [good,qty] of Object.entries(bill)) totals[good]=(totals[good] || 0)+qty*n;
    }
    function task(building:string,n:number,note:string) {
      const text = buildTaskText(name,building,n);
      const old = findTask(d.quests,name,building,taskKey("build",setup?.id,building));
      // Unlock tasks and hand-written reminders can omit the quantity.
      const plain = (name+": build "+building).toLowerCase();
      const existing = d.quests[old] ?? d.quests.find(q=>!q.done && q.t.trim().toLowerCase()===plain);
      tasks.push({text,note:context+" "+note,existing:existing?.t});
    }
    if (name===target) {
      const quarters=(setup?.quarters?.[h.id] || 0)*(QUARTERS.anno1800?.[h.id]?.cap || 0);
      const line=housing.find(ids=>ids.includes(h.id));
      if (!line || !h.per || h.now>(h.recorded || 0)*h.per+quarters) {
        missing.add("housing for "+h.label);
      } else {
        const n=h.count-(h.recorded || 0);
        if (n>0) {
          // Upgrading occupied homes would lower another tier's headcount.
          const stages=line.slice(0,line.indexOf(h.id)+1).map(residence);
          for (const stage of stages) price(stage,n);
          task(residence(h.id),n,"Start with new homes. "+stages.join(" → ")+".");
        }
      }
    }
    const additions = impact.changes.find(c=>c.name===name)?.additions || [];
    for (const {building,extra,imported} of additions) {
      const step=after[name][building];
      if (imported) {
        if (step.full) warnings.add("No free deposit for "+step.good+".");
        task(building,1,"Bring in another "+Number(extra.toFixed(4))+" t/min.");
        continue;
      }
      price(building,extra);
      const silos=Math.max(0,(step.newSilos || 0)-(before[name]?.[building]?.newSilos || 0));
      price("Silo",silos);
      task(building,extra,silos ? "Include "+silos+(silos===1 ? " silo." : " silos.") : "Allow for this in addition to today’s build list.");
      if (building.startsWith(SILO_ON)) continue;
      if (crops.includes(step.good)) {
        if (seeds.has(building.toLowerCase())) resources.add(step.good+" from seeds");
        else if (placed?.fert?.includes(step.good)) resources.add(step.good+" fertility");
        else warnings.add("Check "+step.good+" fertility before building.");
      }
      const deposit=depositForBuilding("anno1800",building);
      if (deposit) {
        const use=deposits.find(u=>u.name===deposit);
        const free=use && Math.max(0,use.total-use.used);
        if (free==null || free<step.count) warnings.add("Check space for "+step.count+" × "+building+" including current plans.");
        else resources.add(deposit+" · "+free+" free, "+step.count+" planned");
      }
    }
    const materials=Object.entries(totals).map(([good,required])=>{
      const {available}=balance(good,undefined,setup?.stocks?.[good]);
      return {good,required,available};
    });
    return {name,materials,tasks,resources:[...resources],warnings:[...warnings],missing:[...missing]};
  });
}
