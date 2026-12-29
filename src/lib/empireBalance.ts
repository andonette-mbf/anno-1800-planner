import type { LedgerRow } from "./ledger";
import { saleRate } from "./stock";
import type { CompanionData } from "./store";
import { islandWorkforce, poolWorkforce } from "./workforce";

type Snapshot = Pick<CompanionData, "islands" | "islandChecks" | "islandRegions" | "islandPop" | "islandSetups">;
type Contribution = {
  island: string;
  row?: LedgerRow;
  sales?: number;
  net: number;
  short: number;
  external: number;
};

// Each ledger already contains its imports and exports. Adding just its net
// cancels internal transfers once and preserves both sides of Docklands.
// An external purchase flag has no measured quantity. Keep its dependency
// visible without treating it as an unmet need or inventing a delivery.
export function empireBalance(d: Snapshot, ledgers: Record<string,LedgerRow[]>) {
  const tiers = new Map<string,number>();
  const byGood = new Map<string,Contribution[]>();
  let population = 0, gap = 0, unchecked = 0;
  const islands = d.islands.map(island => {
    const pop = Object.entries(d.islandPop[island] ?? {});
    const residents = pop.reduce((total,[tier,n]) => {
      tiers.set(tier,(tiers.get(tier) ?? 0) + n);
      return total + n;
    },0);
    population += residents;
    const region = d.islandRegions[island] ?? "";
    const pool = poolWorkforce(d,island,"anno1800");
    const members = pool?.members ?? [island];
    const jobs = pool?.rows ?? islandWorkforce(d.islandChecks[island] ?? [],d.islandPop[island] ?? {},region,"anno1800");
    const staffing = jobs.map(job => {
      const recorded = members.some(name => d.islandPop[name]?.[job.tier] != null);
      const missing = recorded ? Math.max(0,job.need-job.have) : undefined;
      if (members[0] === island) {
        gap += missing ?? 0;
        if (!recorded) unchecked++;
      }
      return {...job,missing};
    });
    const stocks = d.islandSetups[island]?.stocks ?? {};
    const rows = new Map((ledgers[island] ?? []).map(row=>[row.name,row]));
    const shortages: string[] = [];
    for (const name of new Set([...rows.keys(),...Object.keys(stocks)])) {
      const row = rows.get(name);
      const net = row?.net ?? 0;
      const deficit = net < -1e-9 ? -net : 0;
      const short = row?.traded ? 0 : deficit;
      if (short) shortages.push(name);
      const entries = byGood.get(name) ?? [];
      entries.push({island,row,net,short,external:row?.traded ? deficit : 0,
        sales:stocks[name] ? saleRate(stocks[name]) : 0});
      byGood.set(name,entries);
    }
    return {island,region,pop,residents,staffing,members,shortages};
  });
  const goods = [...byGood].map(([name,entries]) => {
    const net = entries.reduce((n,e)=>n+e.net,0);
    const short = entries.reduce((n,e)=>n+e.short,0);
    const external = entries.reduce((n,e)=>n+e.external,0);
    const sales = entries.some(e=>e.sales == null) ? undefined : entries.reduce((n,e)=>n+e.sales!,0);
    return {name,entries,net,short,external,sales,afterSales:sales == null ? undefined : net-sales};
  }).sort((a,b)=>b.short-a.short || a.net-b.net || a.name.localeCompare(b.name));
  return {islands,tiers:[...tiers],population,gap,unchecked,goods};
}
