import { ArrowRight, Warehouse } from "lucide-react";
import { useState } from "react";
import { type pickupReview, slowPickup } from "@/lib/pickupReview";
import { useCompanion } from "@/lib/store";
import type { FleetTask } from "@/lib/fleetOrders";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const rate=(n:number)=>n>1e-9 && n<.001 ? "<0.001" : Number(n.toFixed(3));
function Stock({island,good}:{island:string;good:string}) {
  const {data,setIslandSetup}=useCompanion();
  const stocks=data.islandSetups[island]?.stocks;
  const current=stocks?.[good];
  const [raw,setRaw]=useState("");
  const [open,show]=useState(false);
  const label=good+" stock at "+island;
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger asChild><Button variant="ghost" aria-label={label} className="gap-1 text-xs">
      <Warehouse size={14}/>{island} · {current?.stock==null?"Add stock":current.stock+" t recorded"}
    </Button></PopoverTrigger>
    <PopoverContent><form className="grid gap-2 text-sm" onSubmit={e=>{
      e.preventDefault();
      if (!/^\d+$/.test(raw) || Number(raw)>(current?.capacity ?? 1e9)) return;
      setIslandSetup(island,{stocks:{...stocks,[good]:{...(current ?? {sales:"none" as const}),stock:Number(raw),observed:Date.now()}}});
      show(false);setRaw("");
    }}>
      <label>{label} (t)
        <Input required type="number" min={0} max={current?.capacity ?? 1e9} step={1}
          value={raw} placeholder={current?.stock?.toString()} onChange={e=>setRaw(e.target.value)}/>
      </label>
      {!current && <small>Assumes no extra sales. Adjust in Surplus if needed.</small>}
      <Button type="submit" variant="outline">Save stock</Button>
    </form></PopoverContent>
  </Popover>;
}

export function PickupReview({items,suggested}:{items:ReturnType<typeof pickupReview>;suggested?:FleetTask}) {
  const {queueFleet}=useCompanion();
  if (!items.length) return null;
  return <section aria-label="Low surplus pickups" className="my-4 border border-(--line) bg-card text-sm">
    <div className="flex flex-wrap items-baseline justify-between gap-1 p-3">
      <h2 className="m-0! text-lg!">Low surplus pickups</h2>
      <span>Under {slowPickup} t/min spare · Stock can still build up between trips.</span>
    </div>
    {items.map(({ship,from,to,good,slot,rate:spare,hubOutput,ready,reason,replacement,task})=>
      <div key={JSON.stringify([ship.name,from,good])} className="grid items-center gap-2 border-t border-(--line) p-3 sm:grid-cols-[1fr_1.25fr_1fr]">
        <div className="flex items-center gap-2">
          <GoodIcon name={good} size={34}/>
          <div><b>{good}</b><div className="text-xs">{ship.name}{slot>=0?" · Slot "+(slot+1):""}</div>
            <strong className={spare<=1e-9?"text-[#9a311d]":"text-[#885411]"}>
              {spare<=1e-9?"No surplus":rate(spare)+" spare per min"}
            </strong>
          </div>
        </div>
        <div>
          {hubOutput!=null && hubOutput>0 && <div>{to} makes {rate(hubOutput)}/min locally</div>}
          {ready!=null && <div>{ready} t above reserve at {from}</div>}
          <div className="flex flex-wrap"><Stock island={from} good={good}/><Stock island={to} good={good}/></div>
        </div>
        <div>
          {replacement && task ? <>
            <div className="flex items-center gap-2"><ArrowRight size={16}/><GoodIcon name={replacement.good} size={26}/>
              <div><b>{replacement.good}</b><div>{rate(replacement.rate)} spare per min</div></div></div>
            {task!==suggested ? <Button variant="outline" onClick={()=>queueFleet([task])}>Plan swap</Button> :
              <small>See suggested change below</small>}
          </> : reason || (spare>1e-9 ? "Occasional pickup" : "Check stock before clearing this slot")}
        </div>
      </div>)}
  </section>;
}
