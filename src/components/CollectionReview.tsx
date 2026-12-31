import { collectionReview } from "@/lib/collectionReview";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { GoodIcon } from "./GoodIcon";

export function CollectionReview({ledgers}:{ledgers:Record<string,LedgerRow[]>}) {
  const {data,setShip} = useCompanion();
  const reviews = collectionReview(data,ledgers);
  if (!reviews.length) return null;
  return <section aria-label="Shipping changes" className="my-3 rounded-lg border border-border p-3">
    <h2 className="text-lg font-semibold">Shipping changes ({reviews.length})</h2>
    {reviews.map(({index,ship,changes,remaining,patch})=>
      <div key={ship.name} className="my-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>{ship.name} · {ship.from} → {ship.to}</strong>
          {changes.map(({good,slot,instruction,warning})=><div key={good}>
            <GoodIcon name={good} size={20}/> {good} · Slot {slot+1} · {warning || "Remove from route. "+instruction}
          </div>)}
          {patch && <small>{remaining.length ? "Keep "+remaining.join(" + ")+" on this run via "+ship.collection!.trader+"." : "Return ship to idle."}</small>}
        </div>
        {patch && <Button variant="outline" aria-label={"Updated in game · "+ship.name}
          onClick={()=>setShip(index,patch)}>Updated in game</Button>}
      </div>)}
  </section>;
}
