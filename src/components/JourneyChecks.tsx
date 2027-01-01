import { Empty } from "./ui/empty";
import { Label } from "./ui/label";
import { DisclosurePanel, DisclosureTitle } from "./ui/PageLayout";
import { fmt } from "@/lib/data";
import { GAME_CONTENT } from "@/lib/games";
import { journeyCheck } from "@/lib/journey";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { saleStop } from "@/lib/traderStops";
import { TraderPicker } from "./TraderStops";
import { Checkbox } from "./ui/checkbox";
import type { Ledgers } from "./trackerShared";

export function JourneyChecks({board,ledgers}:{board:RouteBoard;ledgers:Ledgers}) {
  const {data,setShip}=useCompanion();
  const runs=board.legs.flatMap(({from,to,ships})=>ships.filter(s=>s.goods.length).map(ship=>({from,to,ship})));
  if (!runs.length) return <Empty id="goto-journeys" className="muted text-sm">Record a shipment to check journey times.</Empty>;
  return <DisclosurePanel id="goto-journeys" aria-label="Route checks">
    <DisclosureTitle className="cursor-pointer font-semibold">Route checks · Ship speed, cargo slots and production</DisclosureTitle>
    <p>Only resident needs count here, including onward deliveries. Loads cover the longest recorded interval before any sales.
      Check actual deliveries and warehouse space in game.</p>
    {!runs.some(r=>journeyCheck(data,ledgers,board,r.ship,r.from,r.to,GAME_CONTENT.anno1800.slotTons!).cargo.length) && <p>No recorded ships currently supply residents.</p>}
    {runs.map(({from,to,ship})=>{
      const hull=data.ships[ship.idx];
      const via=ship.via ?? [];
      const trader=saleStop(data.islandSetups,from,to,via);
      const {minutes,cargo,shared,slots,capacity,maxMinutes,holds,other}=journeyCheck(data,ledgers,board,ship,from,to,GAME_CONTENT.anno1800.slotTons!);
      const options=ship.goods.length===1 ? board.legs.filter(l=>l.from===from && l.to!==to &&
        l.goods.some(g=>g.good===ship.goods[0] && g.linked && (!g.ships.length || via.includes(l.to)))) : [];
      if (!cargo.length && !options.length) return null;
      const limited=cargo.some(c=>c.drops.some(d=>d.capped));
      const enough=cargo.every(c=>c.short!=null && c.short<1e-9);
      return <div key={ship.idx} className="mt-2 border-t border-border pt-2">
        <b>{ship.name} · {ship.type}</b> · {[from,...via,to,trader?.id==="isabel" ? "El Puerto" : trader?.name].filter(Boolean).join(" → ")}
        {!!options.length && <div className="my-2 flex flex-wrap items-center gap-2">
          {options.map(l=><Label key={l.to} className="inline-flex items-center gap-1">
            <Checkbox checked={via.includes(l.to)} onCheckedChange={on=>setShip(ship.idx,{
              via:on ? [...via,l.to] : via.filter(n=>n!==l.to),rt:0,
            })}/> Also deliver {ship.goods[0]} to {l.to} before {to}
          </Label>)}
          <small>Changing stops resets timing.</small>
          {!!via.length && <TraderPicker from={from} to={to} via={via} title={"Final sale for "+ship.name}/>}
        </div>}
        {ship.rt && <div>Round trip {fmt(ship.rt)} min{hull?.laps?.length ?
          " · recorded intervals "+hull.laps.join(" / ")+" min · planning for "+minutes+" min" : ""}</div>}
        {!!other && !!cargo.length && <small>Reserving one slot per other good · {other} slots set aside.</small>}
        {!cargo.length ? <p>No resident deliveries needed.</p> : shared ? <p>Several ships share a delivery. Check the cargo split before sizing this trip.</p> : <>
          {cargo.map(c=><div key={c.good} className="my-1">
            <b>{c.good}</b> · {fmt(c.demand,3)} t/min needed · {c.supply==null ? "Check supply" : fmt(c.supply,3)+" t/min available at "+from}
            {c.short!=null && c.short>1e-9 && <div><strong>Increase production or incoming supply by {fmt(c.short,3)} t/min.</strong> Check staffing and inputs first.</div>}
            {minutes>0 && c.demand>0 && <div>{c.drops.map(d=>d.island+" "+d.load+" t").join(" · ")} · {c.load} t total</div>}
            {trader && capacity && minutes>0 && cargo.length===1 && c.supply!=null && c.load<=capacity &&
              <div>Up to {capacity-c.load} t left to sell from a full load on this lap.
                {c.supply*ship.rt!+1e-9<capacity && <> Reloading {capacity} t every {fmt(ship.rt!)} min draws
                  {" "}{fmt(capacity-c.supply*ship.rt!,1)} t from stock per trip. Reduce sales to keep stock steady.</>}</div>}
          </div>)}
          {limited && <strong>Check delivery limits on the saved links.</strong>}
          {!minutes ? "Record a round trip to check ship speed." : !ship.holds ? "Choose a ship type to check capacity." :
            !slots ? "No current drop-off demand." : <>
              <strong>{slots}/{holds} slots · {slots>holds! ? "Use a faster ship or add capacity." :
                enough && !limited ? "Current ship and supply cover demand." : "Ship capacity covers demand."}</strong>
              {maxMinutes!=null && <> Maximum interval at full capacity {fmt(maxMinutes,1)} min.</>}
            </>}
        </>}
      </div>;
    })}
  </DisclosurePanel>;
}
