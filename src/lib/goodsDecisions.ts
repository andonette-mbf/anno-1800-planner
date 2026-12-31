import { fmt } from "./data";
import { plannedHub } from "./distribution";
import type { goodsOverview } from "./goodsOverview";
import { balance } from "./stock";
import { localSurplus } from "./surplus";
import { neutralTrader, portNames, salePorts } from "./traderStops";
import type { CompanionData } from "./store";

// Read settled rows only. A Goods decision is an intention, never a shipment
// or a measured sale. A recorded ship covers setup, not guaranteed throughput.
export function goodsDecisions(d:CompanionData, goods:ReturnType<typeof goodsOverview>) {
  const groups = new Map<string,string[]>();
  const add=(label:string,good:string)=>{
    const items=groups.get(label) ?? [];
    items.push(good);
    groups.set(label,items);
  };
  const same=(a:string|undefined,b:string)=>a?.trim().toLowerCase()===b.trim().toLowerCase();
  const rate=(n:number)=> (n<0.0005 ? "<0.001" : fmt(n,3))+" t/min";
  const ships=d.ships.filter(s=>s.doing==="Trade route");
  for (const {name,plan,total,unlocked} of goods) {
    if (!unlocked || !plan.action) continue;
    const hub=plannedHub(d,name);
    const buyer=salePorts.find(p=>p.id===plan.traderId);
    const target=buyer && (portNames[buyer.id] ?? buyer.name);
    if (hub===null || (plan.action==="Store" && !hub)) {
      add("Choose a hub",name);
      continue;
    }
    if (plan.action==="Sell" && !hub && !buyer) {
      add("Choose a destination",name);
      continue;
    }
    if (!total || (!hub && !buyer && plan.action!=="Passive sale")) continue;
    for (const {island,row,sales} of total.entries) {
      if (!row || island===hub || localSurplus(row)<=1e-9) continue;
      const setup=d.islandSetups[island], stock=setup?.stocks?.[name];
      const carrier=ships.find(s=>{
        if (!s.to) return false;
        const matches=hub ? same(s.to,hub) : buyer && !d.islands.some(n=>same(n,s.to!)) &&
          neutralTrader(s.to)===buyer.name;
        if (!matches) return false;
        const pickups=s.collection?.pickups ?? [{from:s.from,goods:s.cargo ?? []}];
        return pickups.some(p=>same(p.from,island) && p.goods.some(g=>same(g,name)));
      });
      if (carrier) {
        if (target) add(island+" → "+target+" · "+carrier.name+" assigned",name);
        continue;
      }
      if (hub && d.islandLinks.some(l=>same(l.from,island) && same(l.to,hub) && same(l.good,name))) continue;
      if (setup?.keepLocal?.includes(name) || balance(name,row,stock).low ||
          (stock?.policy && stock.policy!=="share" && stock.policy!=="sell")) continue;
      if (sales==null || total.sales==null) { add("Check recorded sales · "+island,name); continue; }
      if (localSurplus(row)-sales<=1e-9) continue;
      if (!hub && (total.short>1e-9 || total.external>1e-9 || total.entries.some(e=>e.net-(e.sales ?? 0)< -1e-9))) {
        const gaps=total.entries.filter(e=>e.net-(e.sales ?? 0)< -1e-9)
          .map(e=>e.island+" "+rate((e.sales ?? 0)-e.net)+(e.external ? " bought in" : " short"));
        add("Cover demand before selling · "+island,name+" · "+gaps.join(", "));
        continue;
      }
      if (target) add("Direct sale · "+island+" → "+target,name);
      else if (hub) {
        if (stock?.policy==="sell" || d.islandSetups[hub]?.noPool?.includes(name)) continue;
        // The detailed Old World route builder below handles these pairs.
        if (d.islandRegions[hub]!=="ow" || d.islandRegions[island]!=="ow")
          add("Collect · "+island+" → "+hub,name+" "+rate(localSurplus(row)-sales));
      } else if (!sales) add("Passive sale · "+island,name);
    }
  }
  return [...groups].map(([label,items])=>({label,items:items.sort()}));
}
