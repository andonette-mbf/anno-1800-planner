import { destination } from "@/lib/distribution";
import { shareableRate } from "@/lib/surplus";
import { protectedStock, spareRate } from "@/lib/stock";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { GAME_CONTENT, gameKey } from "@/lib/games";
import { useCompanion } from "@/lib/store";
import { buildingOptionsFor, itemGood } from "@/lib/ledger";
import { DATASETS } from "@/lib/dataset";
import { settledLedgers } from "@/lib/autotasks";
import { lapEstimate } from "@/lib/tradeHistory";
import { pickupOrder, pickupTime, sailingGear, shipBonuses } from "@/lib/pickup";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dropdown } from "./ui/Dropdown";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type Props = { island: string; good: string; rate: number; label?: string; onBuy?: () => void };
type Draft = { source:string; ship:string; gear:string[]; actual:string; sailing:string; handling:string; delay:string };
const blank = { source:"", ship:"", gear:[], actual:"", sailing:"", handling:"", delay:"" };
function read(key: string, fallback: Draft): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved && Object.keys(blank).every(k => k === "gear" ? Array.isArray(saved.gear) &&
      saved.gear.every((v: unknown) => typeof v === "string") : typeof saved[k] === "string")) return saved;
  } catch { /* Start without a preview. */ }
  return fallback;
}
function clock(minutes: number) {
  const seconds = Math.max(1,Math.floor(minutes * 60 + 1e-8));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");
}

export function SupplyPickup(props: Props) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button variant="outline" className="sourceChoice" aria-label={`Plan ${props.good} for ${props.island}`}>
        {props.label || "Choose source"}
      </Button>
    </PopoverTrigger>
    <PopoverContent collisionPadding={10} className="pickupPlan">
      {open && <Pickup {...props} close={() => setOpen(false)} />}
    </PopoverContent>
  </Popover>;
}

function Pickup({island,good,rate,onBuy,close}: Props & {close:()=>void}) {
  const {data,game,saveId,makeOn,addIslandLink,toggleIslandTrade} = useCompanion();
  const key = gameKey(game,"anno_pickup_" + JSON.stringify([saveId,data.islandSetups[island]?.id || island,good]));
  const hub = game === "anno1800" ? destination(data,good) : undefined;
  const [draft,set] = useState(() => {
    return read(key, hub && hub !== island && !data.islandTrade?.[island]?.includes(good)
      ? {...blank,source:hub} : blank);
  });
  const [failed,fail] = useState(false);
  function change(patch: Partial<Draft>) {
    const next = {...draft,...patch};
    set(next);
    try { localStorage.setItem(key,JSON.stringify(next)); fail(false); } catch { fail(true); }
  }
  const {shipHolds:holds,slotTons} = GAME_CONTENT[game];
  if (!holds || !slotTons) return null;
  const kahina = good === "Rum" && data.islandRegions[island] === "ow";
  const trader = kahina ? "Madame Kahina" : "Trader";
  const ledgers = settledLedgers(data,game);
  const sources = data.islands.filter(n=>n!==island).flatMap(n=>{
    const row = ledgers[n]?.find(r=>r.name===good);
    const spare = row ? hub ? shareableRate(data,n,row) : spareRate(row,data.islandSetups[n]?.stocks?.[good]) : 0;
    const region = GAME_CONTENT[game].regionNum[data.islandRegions[n]];
    const local = buildingOptionsFor(region,game).some(t=>{
      const id = itemGood(t,game);
      return id && DATASETS[game].goods[id]?.name===good;
    });
    return n === hub || local || spare || row?.produced ? [{name:n,spare,row}] : [];
  }).sort((a,b)=>b.spare-a.spare);
  const source = sources.find(s=>s.name===draft.source);
  const from = source?.name || trader;
  const fleet = data.ships.filter(s=>s.type && holds[s.type] && !["Destroyed","Decommissioned"].includes(s.doing || ""));
  const ship = fleet.find(s=>"ship/"+s.name===draft.ship);
  const type = ship?.type || (Object.hasOwn(holds,draft.ship) ? draft.ship : "Schooner");
  const gear = ship?.items || draft.gear;
  const bonuses = shipBonuses(gear);
  const timed = ship && ship.from===from && ship.to===island ? ship.rt || lapEstimate(ship.observed)?.mean : undefined;
  const minutes = timed || pickupTime(draft.actual,draft.sailing,draft.handling,draft.delay,gear);
  const invalid = !minutes && !!(draft.actual || draft.sailing);
  const order = !invalid && pickupOrder(rate,holds[type],slotTons,minutes);
  const local = source?.row ? Math.max(0,source.row.used - (source.row.dockOut || 0) -
    (source.row.exp || []).reduce((sum,e)=>sum+e.tpm,0)) : 0;
  const bought = data.islandTrade?.[island]?.includes(good);
  const resetTime = {actual:"", sailing:"", handling:"", delay:""};
  const choose = (name:string) => change({...resetTime,source:name});
  const timeInput = (field:"actual"|"sailing"|"handling"|"delay",label:string) =>
    <label>{label} <Input placeholder="m:ss" value={draft[field]} onChange={e=>change({[field]:e.target.value})} /></label>;
  return <>
    <strong>{rate>0 ? `${island} needs ${fmt(rate,3)} t/min of ${good}` : `${island} has no recorded shortage of ${good}`}</strong>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" aria-pressed={!source} onClick={()=>source && choose("")}>Buy from {trader}</Button>
      {sources.map(s=><Button key={s.name} variant="outline" aria-pressed={s===source}
        onClick={()=>s!==source && choose(s.name)}>From {s.name} · {s.spare ? fmt(s.spare,3)+" t/min spare" : "no surplus"}</Button>)}
    </div>
    {source && source.name === hub && source.spare < rate ?
      <span>Link incoming supply to {hub} in Ships → Distribution circuits. The destination stays short until enough arrives.</span> :
      source && source.spare < rate && <span>Produce {fmt(rate-source.spare,3)} t/min more on {from} first.</span>}
    <Dropdown ariaLabel="Ship for pickup" value={ship ? draft.ship : type}
      onChange={value=>change({...resetTime,ship:value,gear:[]})}
      options={[
        ...fleet.map(s=>({value:"ship/"+s.name,label:s.name+" · "+s.type})),
        ...Object.entries(holds).filter(([name],i,all)=>all.findIndex(([n])=>n.toLowerCase()===name.toLowerCase())===i)
          .map(([value,n])=>({value,label:value+" · "+n+" slots"})),
      ]}/>
    {ship && (ship.from || ship.to) && (ship.from!==from || ship.to!==island) &&
      <small>Already assigned elsewhere. This preview will leave the ship there.</small>}
    {ship ? <small>{gear.join(" · ") || "No equipment recorded in Fleet"}</small> :
      <details open={gear.length>0 || undefined}>
        <summary>Ship equipment</summary>
        {gear.map(n=><Button key={n} variant="ghost" onClick={()=>change({gear:gear.filter(x=>x!==n)})}>{n} ×</Button>)}
        <Dropdown ariaLabel="Add ship equipment" value="" placeholder="Add speed or cargo item" hints
          onChange={n=>change({gear:[...gear,n]})}
          options={[...sailingGear].filter(([n])=>!gear.includes(n)).map(([value,item])=>({value,label:value,title:item.fx}))}/>
      </details>}
    {!!gear.length && <small>Movement {bonuses.speed}% bonus · Loading {bonuses.loading}% bonus · Cargo slowdown {bonuses.slowdown}% change</small>}
    {timed ? <span>Recorded round trip {clock(timed)}</span> : <>
      {timeInput("actual","Round trip including both stops")}
      {!draft.actual && !!gear.length && <details>
        <summary>Estimate from times without this equipment</summary>
        {timeInput("sailing","Sailing both ways")}
        {timeInput("handling","Loading and unloading")}
        {timeInput("delay","Extra time from cargo weight")}
        <small>Approximate. Enter all applicable times. Omitted delays count as zero.</small>
      </details>}
    </>}
    {invalid && <span>Enter minutes or m:ss for a valid time.</span>}
    {order && <div className="pickupOrders">
      {minutes ? <strong>{order.ships} × {type} · repeat every {clock(minutes)} (min:sec){order.ships>1 && " · stagger by "+clock(order.interval)}</strong>
        : <strong>One full slot lasts {clock(order.interval)} (min:sec)</strong>}
      <div>1 · {from} — {source ? "Load" : "Buy"} {order.tons} t of {good}{order.ships>1 ? " per ship" : ""}
        {source && ` · keep ${protectedStock(data.islandSetups[from]?.stocks?.[good] ?? {}, Math.ceil(local * (minutes ?? order.interval) - 1e-9) || 0)} t in reserve`}</div>
      <div>2 · {island} — Unload {order.tons} t · keep {protectedStock(data.islandSetups[island]?.stocks?.[good] ?? {}, order.tons)} t in reserve</div>
      {order.slots.length>1 && <div>Both stops · {order.slots.map((n,i)=>`Slot ${i+1} · ${n} t`).join(" / ")}</div>}
      {!minutes && <small>Deliver at least every {clock(order.interval)} (min:sec). A full {type} can cover up to {clock(order.maxLap)}. Enter a round trip to refine the load.</small>}
      {!source && <small>Check the trader has enough stock. Verify the first delivery before confirming.</small>}
    </div>}
    <small>{failed ? "Preview could not be saved." : "Preview saved on this device. Fleet assignments stay unchanged."}</small>
    {source ? <Button variant="primary" onClick={()=>{
      if (source.name === hub) {
        if (bought) toggleIslandTrade(island,good);
        addIslandLink(good,source.name,island);
      } else makeOn(good,source.name,island);
      close();
    }}>Plan supply from {from}</Button>
      : bought ? <Button variant="outline" onClick={()=>{toggleIslandTrade(island,good);close();}}>Stop buying {good}</Button>
      : <Button variant="primary" onClick={()=>{if(onBuy) onBuy(); else toggleIslandTrade(island,good);close();}}>I’ve arranged this purchase</Button>}
  </>;
}
