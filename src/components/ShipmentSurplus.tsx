import { beforeShipping } from "@/lib/beforeShipping";
import { fmt } from "@/lib/data";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { distributionPorts } from "@/lib/distributionPorts";
import { slowPickup } from "@/lib/pickupReview";
import { GoodIcon } from "./GoodIcon";

export function ShipmentSurplus({ledgers}:{ledgers:Record<string,LedgerRow[]>}) {
  const {data}=useCompanion();
  const hubs=distributionPorts(data);
  const ships=data.ships;
  const legs=ships.flatMap(ship=>{
    const {from,to,cargo,collection,returnCargo}=ship;
    if (!from || !to || !cargo?.length || ship.doing!=="Trade route") return [];
    const stops=collection?.pickups ?? [{from,goods:cargo}];
    const legs=stops.map(stop=>({...stop,to,ship:ship.name}));
    if (returnCargo?.length) legs.push({from:to,to:from,goods:returnCargo,ship:ship.name});
    return legs;
  });
  if (!legs.length) return null;
  return <section aria-label="Surplus before shipping" className="my-4 border border-(--line) bg-card text-sm">
    <header className="flex flex-wrap items-baseline justify-between gap-1 p-3">
      <h2 className="m-0! text-lg!">Surplus before shipping</h2>
      <span>Made locally minus local use · Includes goods already assigned to ships</span>
    </header>
    {legs.map(({ship,from,to,goods},i)=><div key={i} className="grid items-center gap-2 border-t border-(--line) px-3 py-2 sm:grid-cols-[12rem_1fr]">
      <div><b>{ship}</b><div className="text-xs">{from} → {to}</div>
        {hubs.has(to) && <span className="text-xs font-semibold text-[#24615d]">For distribution</span>}</div>
      <div className="grid grid-cols-2 gap-1 lg:grid-cols-4">{goods.map((good,j)=>{
        const row=ledgers[from]?.find(r=>r.name===good);
        const local=row && beforeShipping(row);
        const n=local?.spare;
        const stock=hubs.has(to) ? data.islandSetups[to]?.stocks?.[good]?.stock : undefined;
        const title=local ? from+" · Made "+fmt(local.made,3)+" · Used locally "+fmt(local.used,3)+" · Already shipping "+fmt(local.outgoing,3) : "No ledger entry";
        return <div key={j} title={title} className="flex items-center gap-2 bg-[#fffaf0] px-2 py-1">
          <GoodIcon name={good} size={26}/>
          <div className="min-w-0 break-words text-xs">{good}
            <strong className={"block text-sm "+(n==null?"":n<=1e-9?"text-[#9a311d]":n<slowPickup?"text-[#885411]":"text-[#276144]")}>
              {n==null?"—":Math.abs(n)<1e-9?"0":(n>0?"+":"−")+(Math.abs(n)<.0005?"<0.001":fmt(Math.abs(n),3))}
            </strong>
            {stock!=null && <span>{stock} t at {to}</span>}
          </div>
        </div>;
      })}</div>
    </div>)}
  </section>;
}
