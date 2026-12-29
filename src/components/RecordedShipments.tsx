import { fmt } from "@/lib/data";
import type { RouteBoard } from "@/lib/routes";
import type { RouteVisit } from "@/lib/supplyAlerts";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

export function RecordedShipments({board, review}: {board:RouteBoard; review?:(leg:RouteVisit)=>void}) {
  return <section aria-label="Recorded shipments" className="card p-4 text-sm">
    <h3>Recorded shipments</h3>
    {!board.legs.length ? <p>No routes recorded yet. Add your first shipment below.</p> : <>
      {board.legs.map(({from,to,goods,ships}) =>
        <div key={JSON.stringify([from,to])} className="mt-3">
          <strong className="text-base">{from} → {to}</strong>
          {ships.map(ship => <div key={ship.idx} className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <div className="min-w-40"><b>{ship.name}</b> <small>{ship.type}</small></div>
            {!ship.goods.length && <span>No cargo selected</span>}
            {ship.goods.map(g => <span key={g} className="inline-flex items-center gap-1">
              <GoodIcon name={g} game="anno1800" size={20}/>{g}
            </span>)}
            {review && <Button variant="outline" className="ml-auto" aria-label={"Edit "+ship.name}
              onClick={()=>review({from,to,ship:{idx:ship.idx,name:ship.name}})}>Edit ship</Button>}
          </div>)}
          {goods.some(g=>!g.ships.length) && <div className="my-2">No ship assigned · {goods.filter(g=>!g.ships.length).map(g=>g.good).join(", ")}</div>}
          {!!goods.length && <div className="my-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-muted p-2 tabular-nums">
            <b>Estimated per minute</b>
            {goods.map(({good,tpm})=><span key={good}>{good} · {tpm == null ? "Rate unknown" :
              tpm <= 1e-9 ? <b>None moving</b> : (tpm < 0.001 ? "<0.001" : fmt(tpm,3))+" t"}</span>)}
          </div>}
        </div>)}
      <p>Rates use the spare supply in your planner. Check your ships in game for actual deliveries.</p>
    </>}
  </section>;
}
