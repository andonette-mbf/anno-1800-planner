import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { Label } from "./ui/label";
import { destination, usePoolFor } from "@/lib/distribution";
import { shareableRate } from "@/lib/surplus";
import { protectedStock, spareRate } from "@/lib/stock";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { GAME_CONTENT, gameKey } from "@/lib/games";
import { carries } from "@/lib/routes";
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
  const { data, game } = useCompanion();
  const links = data.islandLinks.filter(l => l.good === props.good && l.to === props.island);
  const incoming = settledLedgers(data,game)[props.island]?.find(r=>r.name===props.good)?.imp ?? [];
  for (const {from} of incoming) if (!links.some(l=>l.from===from))
    links.push({from,to:props.island,good:props.good});
  const hub = destination(data,props.good);
  const saved = links.find(l => l.make) ?? links.find(l => l.from === hub) ?? links[0];
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button variant="outline" className="sourceChoice" aria-label={`Plan ${props.good} for ${props.island}`}>
        {props.label || (saved ? "From "+saved.from : "Choose source")}
      </Button>
    </PopoverTrigger>
    <PopoverContent collisionPadding={10} className="pickupPlan">
      {open && <Pickup {...props} links={links.map(l=>l.from)} saved={saved?.from} close={() => setOpen(false)} />}
    </PopoverContent>
  </Popover>;
}

function Pickup({island,good,rate,onBuy,close,links,saved}: Props & {close:()=>void; links:string[]; saved?:string}) {
  const {data,game,saveId,makeOn,toggleIslandTrade} = useCompanion();
  const hub = game === "anno1800" && usePoolFor(data,island,good) ? destination(data,good) : undefined;
  const key = gameKey(game,"anno_pickup_" + JSON.stringify([saveId,data.islandSetups[island]?.id || island,good])) +
    (hub ? ":hub:" + (data.islandSetups[hub]?.id || hub) : "");
  const [draft,set] = useState(() => {
    const preview = read(key, hub && hub !== island && !data.islandTrade?.[island]?.includes(good)
      ? {...blank,source:hub} : blank);
    // A saved route takes precedence over a stale device-only preview.
    if (saved && !links.includes(preview.source) && !data.islandTrade?.[island]?.includes(good))
      return {...blank,source:saved};
    return preview;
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
    const stock = data.islandSetups[n]?.stocks?.[good]?.stock;
    const linked = links.includes(n);
    const sent = row?.exp?.find(e=>e.to===island)?.tpm ?? 0;
    return n === hub || local || spare || row?.produced || linked || sent || stock != null
      ? [{name:n,spare,row,stock,linked,sent}] : [];
  }).sort((a,b)=>b.spare-a.spare);
  const source = sources.find(s=>s.name===draft.source);
  const from = source?.name || trader;
  const planned = source?.linked && (from === hub || data.islandLinks.some(l =>
    l.make && l.good === good && l.from === from && l.to === island));
  const fleet = data.ships.filter(s=>s.type && holds[s.type] && !["Destroyed","Decommissioned"].includes(s.doing || ""));
  const assigned=fleet.filter(s=>carries(s,from,island,good));
  const ship = fleet.find(s=>"ship/"+s.name===draft.ship) ?? (!draft.ship && assigned.length===1 ? assigned[0] : undefined);
  const type = ship?.type || (Object.hasOwn(holds,draft.ship) ? draft.ship : "Schooner");
  const gear = ship?.items || draft.gear;
  const bonuses = shipBonuses(gear);
  const timed = ship && (assigned.includes(ship) || (ship.from===from && ship.to===island)) ? ship.rt || lapEstimate(ship.observed)?.mean : undefined;
  const minutes = timed || pickupTime(draft.actual,draft.sailing,draft.handling,draft.delay,gear);
  const invalid = !minutes && !!(draft.actual || draft.sailing);
  // The task only carries the remaining gap. Size the whole delivery
  // from this source, including its existing allocation exactly once.
  const delivery = rate + (source?.sent ?? 0);
  const order = !invalid && pickupOrder(delivery,holds[type],slotTons,minutes);
  const local = source?.row ? Math.max(0,source.row.used - (source.row.dockOut || 0) -
    (source.row.exp || []).reduce((sum,e)=>sum+e.tpm,0)) : 0;
  const bought = data.islandTrade?.[island]?.includes(good);
  const resetTime = {actual:"", sailing:"", handling:"", delay:""};
  const choose = (name:string) => change({...resetTime,source:name});
  const timeInput = (field:"actual"|"sailing"|"handling"|"delay",label:string) =>
    <Label>{label} <Input placeholder="m:ss" value={draft[field]} onChange={e=>change({[field]:e.target.value})} /></Label>;
  return <>
    <strong>{rate>0 ? `${island} still needs ${fmt(rate,3)} t/min of ${good}` : `${island} has no recorded shortage of ${good}`}</strong>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" aria-pressed={!source} onClick={()=>source && choose("")}>Buy from {trader}</Button>
      {sources.map(s=><Button key={s.name} variant="outline" aria-pressed={s===source}
        onClick={()=>s!==source && choose(s.name)}>From {s.name}{s.linked && " · saved"} · {fmt(s.spare,3)} t/min extra
          {s.stock != null && " · "+s.stock+" t in stock"}</Button>)}
    </div>
    {source && <>
      <span>{source.linked && <b>Source saved. </b>}{fmt(source.sent,3)} t/min allocated from {from} to {island}.
        {rate > 0 && <> Plan for {fmt(delivery,3)} t/min from {from} to cover the gap.</>}</span>
      <WarehouseStock key={JSON.stringify([from,good])} island={from} good={good} gap={Math.max(0,rate-source.spare)} />
      {source.spare < rate && <small>Stock can cover a temporary gap. For ongoing supply, check
        {source.name === hub ? " deliveries into "+hub : " production at "+from}, reserves and route limits.
        The task stays open while {island} is short.</small>}
    </>}
    <small>{assigned.length ? "Assigned · "+assigned.map(s=>s.name).join(", ") : "Trip preview only · Assign ships in Fleet."}</small>
    <Dropdown ariaLabel="Ship for pickup" value={ship ? "ship/"+ship.name : type}
      onChange={value=>change({...resetTime,ship:value,gear:[]})}
      options={[
        ...fleet.map(s=>({value:"ship/"+s.name,label:s.name+" · "+s.type})),
        ...Object.entries(holds).filter(([name],i,all)=>all.findIndex(([n])=>n.toLowerCase()===name.toLowerCase())===i)
          .map(([value,n])=>({value,label:value+" · "+n+" slots"})),
      ]}/>
    {ship && !assigned.includes(ship) && (ship.from || ship.to) && (ship.from!==from || ship.to!==island) &&
      <small>Already assigned elsewhere. This preview will leave the ship there.</small>}
    {ship ? <small>{gear.join(" · ") || "No equipment recorded in Fleet"}</small> :
      <Disclosure open={gear.length>0 || undefined}>
        <DisclosureTitle>Ship equipment</DisclosureTitle>
        {gear.map(n=><Button key={n} variant="ghost" onClick={()=>change({gear:gear.filter(x=>x!==n)})}>{n} ×</Button>)}
        <Dropdown ariaLabel="Add ship equipment" value="" placeholder="Add speed or cargo item" hints
          onChange={n=>change({gear:[...gear,n]})}
          options={[...sailingGear].filter(([n])=>!gear.includes(n)).map(([value,item])=>({value,label:value,title:item.fx}))}/>
      </Disclosure>}
    {!!gear.length && <small>Movement {bonuses.speed}% bonus · Loading {bonuses.loading}% bonus · Cargo slowdown {bonuses.slowdown}% change</small>}
    {timed ? <span>Recorded round trip {clock(timed)}</span> : <>
      {timeInput("actual","Round trip including both stops")}
      {!draft.actual && !!gear.length && <Disclosure>
        <DisclosureTitle>Estimate from times without this equipment</DisclosureTitle>
        {timeInput("sailing","Sailing both ways")}
        {timeInput("handling","Loading and unloading")}
        {timeInput("delay","Extra time from cargo weight")}
        <small>Approximate. Enter all applicable times. Omitted delays count as zero.</small>
      </Disclosure>}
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
    {planned && !bought ? <Button variant="outline" onClick={close}>Done · source saved</Button>
      : source ? <Button variant="primary" onClick={()=>{
      makeOn(good,source.name,island);
      close();
    }}>Plan supply from {from}</Button>
      : bought ? <Button variant="outline" onClick={()=>{toggleIslandTrade(island,good);close();}}>Stop buying {good}</Button>
      : <Button variant="primary" onClick={()=>{if(onBuy) onBuy(); else toggleIslandTrade(island,good);close();}}>I’ve arranged this purchase</Button>}
  </>;
}

function WarehouseStock({island,good,gap}:{island:string;good:string;gap:number}) {
  const {data,setIslandSetup} = useCompanion();
  const stocks = data.islandSetups[island]?.stocks;
  const existing = stocks?.[good];
  const [raw,setRaw] = useState("");
  const valid = /^\d+$/.test(raw) && Number(raw) <= Math.min(existing?.capacity ?? 1e9,1e9);
  const keep = Math.max(protectedStock(existing ?? {}),existing?.target ?? 0);
  const free = existing?.stock == null ? undefined : Math.max(0,existing.stock-keep);
  return <div className="rounded-md bg-muted p-2">
    <div className="flex flex-wrap items-center gap-2">
      <Label>{good} at {island} (t)
        <Input type="number" min={0} step={1} max={existing?.capacity ?? 1e9}
          aria-label={good+" stock at "+island} placeholder={existing?.stock?.toString() ?? "Unknown"}
          value={raw} onChange={e=>setRaw(e.target.value)} />
      </Label>
      <Button variant="outline" disabled={!valid} onClick={()=>{
        setIslandSetup(island,{stocks:{...stocks,[good]:{
          ...(existing ?? {sales:"none" as const}),stock:Number(raw),observed:Date.now(),
        }}});
        setRaw("");
      }}>Save stock</Button>
    </div>
    {!existing && <small>Assumes no extra sales. Adjust in Surplus if needed.</small>}
    {raw && !valid && <small role="alert">Enter whole tonnes within warehouse capacity.</small>}
    {free != null && <small role="status">{existing?.stock} t recorded · {free} t above recorded holds.
      {gap > 0 && free > 0 && <> At {fmt(gap,3)} t/min extra, that covers about {fmt(free/gap,1)} min
        if used only for this gap.</>}</small>}
  </div>;
}
