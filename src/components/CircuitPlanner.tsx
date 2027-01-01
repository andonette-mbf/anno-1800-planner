import { Label } from "./ui/label";
import { Panel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { saleStop } from "@/lib/traderStops";
import { TraderPicker } from "./TraderStops";
import { centralHub, destination } from "@/lib/distribution";
import { useState } from "react";
import { circuit, distributionAdvice, measured, pickup, staging, type Call } from "@/lib/circuits";
import { GOODS, fmt } from "@/lib/data";
import { GAME_CONTENT } from "@/lib/games";
import type { LedgerRow } from "@/lib/ledger";
import { balance, materials } from "@/lib/stock";
import { allocateStock, stockFor } from "@/lib/surplus";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { useDistributionHub } from "./useDistributionHub";
import { Input } from "./ui/input";

type Ledgers = Record<string, LedgerRow[]>;
const goods = [...new Set(Object.values(GOODS).map(g => g.name))].sort();
const tons = GAME_CONTENT.anno1800.slotTons!;
const holds = GAME_CONTENT.anno1800.shipHolds!;
const options = (names: string[]) => names.map(value => ({value,label:value}));
const weight = (n?: number) => n == null ? "Check first" : fmt(n) + " t";
const rate = (n?: number) => n == null ? "Unknown" : fmt(n,3) + " t/min";
type Fields = Record<string, number | undefined>;

export function CircuitPlanner({ledgers, initial}: {ledgers: Ledgers; initial?: string}) {
  const {data, saveId} = useCompanion();
  const [choice, choose] = useState("");
  if (data.islands.length < 2) return <p>Add a second island to compare distribution routes.</p>;
  const spare = new Set(data.islands.flatMap(n => ledgers[n]?.filter(r => r.net > 0).map(r => r.name) ?? []));
  const good = initial || choice || materials.find(g => spare.has(g)) || [...spare][0] || "Timber";
  return <Panel className="shipPlanner grid gap-3 min-w-0">
    <div className="flex flex-wrap items-center gap-2">
      <strong>Distribution circuits</strong>
      {!initial && <Dropdown ariaLabel="Circuit good" value={good} onChange={choose}
        options={options([...new Set([...spare, ...goods])])} />}
    </div>
    <p>Try one good at a time. Each option uses the same stock snapshot independently.
      This preview has its own hub choice on this device. Changing goods resets trip inputs.</p>
    {!initial && !centralHub(data) && <HubIntake ledgers={ledgers} choose={choose} />}
    <Scenario key={JSON.stringify([saveId,good,data.islands])} good={good} ledgers={ledgers} />
  </Panel>;
}

// Group by good across producers. These are candidates from the existing
// stock allocation, never extra shipments to count on top of it.
function HubIntake({ledgers,choose}:{ledgers:Ledgers; choose:(good:string)=>void}) {
  const {data} = useCompanion();
  const {hub,planned} = useDistributionHub();
  if (!hub) return null;
  const tracked = new Set(data.islands.flatMap(n => [
    ...Object.keys(data.islandSetups[n]?.stocks ?? {}),
    ...(ledgers[n] ?? []).filter(r => r.net > 0).map(r => r.name),
  ]));
  const matches = [...tracked].sort().flatMap(good => {
    const offers = allocateStock(data,ledgers,good);
    const destinations = [...new Set(offers.map(o=>o.to))];
    if (!destinations.length) return [];
    const producers = [...new Set(offers.map(o=>o.from))];
    return [{good, producers, destinations}];
  });
  const shared = matches.filter(m=>m.destinations.length > 1);
  return <Disclosure>
    <DisclosureTitle>What should go to the hub? · {shared.length} goods for multiple islands</DisclosureTitle>
    <p>{planned ? "After settlement, review" : "Review"} goods with several destinations for distribution through {hub}.
      Keep single deliveries direct. Leave anything without a destination where it is made.</p>
    {!shared.length && <p>No shared deliveries identified. Keep spare stock at its source.</p>}
    {matches.map(m=><div className="flex flex-wrap items-center gap-2 py-1" key={m.good}>
      <Button variant="outline" onClick={()=>choose(m.good)}>{m.good}</Button>
      <span>{m.destinations.length > 1 ? "Compare hub" : "Direct"} · {m.producers.join(", ")} → {m.destinations.join(", ")}</span>
    </div>)}
  </Disclosure>;
}

function Scenario({good, ledgers}: {good:string; ledgers:Ledgers}) {
  const {data} = useCompanion();
  const {islands} = data;
  const row = (n:string) => ledgers[n]?.find(r => r.name === good);
  const plan = (n:string) => stockFor(data,n,good) ?? {};
  const hubRole = (n:string) => data.islandSetups[n]?.responsibilities?.includes("hub");
  const offers = allocateStock(data,ledgers,good);
  const [source, setSource] = useState(() => offers[0]?.from ?? [...islands].sort((a,b) =>
    (row(b)?.net ?? 0) - (row(a)?.net ?? 0) || Number(hubRole(b) ?? false) - Number(hubRole(a) ?? false))[0]);
  const others = islands.filter(n => n !== source);
  const {hub, planned, selectHub, preview, region} = useDistributionHub(good);
  const [order, reorder] = useState<string[]>();
  const stops = order ?? offers.filter(o => o.from === source).map(o => o.to);
  const [hull, setHull] = useState("Schooner");
  const [values, update] = useState<Fields>({});
  const field = (key:string, label:string, max = 1e9, min = 0, decimal = false) =>
    <Label className="grid gap-1 text-xs">{label}
      <Input className="w-full min-w-0" aria-label={label} type="number" min={min} max={max}
        step={decimal ? "any" : 1} value={values[key] ?? ""} placeholder="Unknown"
        onChange={e => {
          const n = e.target.valueAsNumber;
          if (!e.target.value || (Number.isFinite(n) && n <= max && n >= min && (decimal || Number.isInteger(n))))
            update({...values,[key]: e.target.value ? n : undefined});
        }} />
    </Label>;
  const ships = values.ships || 1;
  const slots = values.slots || 1;
  const capacity = slots * tons;
  const fleet = {ships, slots, tons, interval:values.interval};
  const calls: Call[] = stops.map(name => {
    const r = row(name), s = plan(name);
    const b = balance(good,r,s);
    return { name, free:values["free:"+name] ?? b.free, limit:values["limit:"+name],
      targetRoom:s.target != null && s.stock != null ? Math.max(0,s.target-s.stock) : undefined,
      demand:r?.traded ? 0 : Math.max(0,-b.net) };
  });
  const carry = Array.from({length:ships*slots},(_,i) => values["carry:"+slots+":"+i] ?? 0);
  const direct = calls.slice(0,1);
  const onward = calls.filter(c => c.name !== hub);
  const src = plan(source);
  const local = balance(good,row(source),src);
  const hubStock = plan(hub);
  const hubBalance = balance(good,row(hub),hubStock);
  const producer = (gap?:number) => measured(pickup(good,row(source),src,gap),values.ready);
  const feeder = producer(values.feeder);
  const transfer = measured(staging(good,row(hub),hubStock,values.relay && values.relay / ships),planned ? undefined : values.staged);
  const feed = circuit({ships:1,slots,tons,lap:values.feeder},feeder.available,
    [{name:hub,free:values["free:"+hub] ?? hubBalance.free,demand:0}]);
  const compare = (id:string, title:string, route:Call[], via = false) => {
    const lap = values[id];
    const start = via ? hub : source;
    const last = route[route.length-1].name;
    const through = route.slice(0,-1).map(c=>c.name);
    const canSell = islands.includes(start) && !route.some(c=>c.name===destination(data,good));
    const trader = canSell && saleStop(data.islandSetups,start,last,through);
    const supply = via ? transfer : producer(lap && lap / ships);
    const result = circuit({...fleet,lap}, supply.available, route, via && planned ? [] : carry);
    const feederRate = values.feeder ? capacity / values.feeder : undefined;
    const throughput = via ? feederRate != null && feeder.rate != null && transfer.rate != null ?
      Math.max(0,Math.min(feederRate,Math.max(0,feeder.rate)) + transfer.rate) : undefined : supply.rate;
    const efficiency = !via ? result.efficiency : lap && values.feeder && result.delivered != null ?
      result.delivered / (lap * ships + values.feeder) : undefined;
    return <section className="grid gap-2 rounded-md bg-muted p-3 min-w-0" key={id}>
      <strong>{title}</strong>
      <div>{[start,...route.map(c=>c.name),...(trader ? [trader.name+" ("+GAME_CONTENT.anno1800.regionLabels[trader.region]+")"] : []),start].join(" → ")}</div>
      {canSell && <div className="flex flex-wrap items-center gap-2">Final trader
        <TraderPicker title={title+" final trader"} from={start} via={through} to={last}/>
      </div>}
      {trader && <p>Sell only leftover {good} from the delivery slots. Keep pickups in separate slots.
        Include the trader in your lap time. This choice is saved for these stops in this order.</p>}
      {field(id,title+" lap (min)",1e5,0,true)}
      <div>Keep at least {weight(supply.keep)} at {start} · Available {weight(supply.available)}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 tabular-nums">
        <div>Delivered this pass<br/><b>{weight(result.delivered)}</b></div>
        <div>Visit gap<br/><b>{result.gap ? fmt(result.gap)+" min" : "Time the lap"}</b></div>
        <div>Fleet ceiling<br/><b>{rate(result.ceiling)}</b></div>
        <div>Per ship-minute<br/><b>{efficiency == null ? "Unknown" : fmt(efficiency,3)+" t"}</b></div>
      </div>
      {id === "loop" && !!lap && !!values.direct && lap > values.direct &&
        <p>Extra stops add {fmt(lap-values.direct)} min per lap. The first island waits {fmt((lap-values.direct)/ships)} min longer between visits.</p>}
      {result.needed && <p>For the requested interval, space {result.needed} ships evenly on this run.
        {via && " The trip to the hub is separate."} Check bunching and port queues before adding ships.</p>}
      <p>Ongoing shortfall {rate(result.demand)} · {via ? "Potential hub supply" : "Output after sales"} {rate(throughput)}</p>
      {result.demand > Math.min(result.ceiling ?? Infinity, throughput ?? Infinity) + 1e-9 &&
        <strong>Ongoing demand exceeds supply or lift. Protect essential stops with a dedicated slot or separate run.</strong>}
      {result.stops.map((c,i) => <div key={c.name}>
        <b>{i+1}. {c.name} · {weight(c.delivered)}</b>
        {c.overTarget && " · Above preferred stock. Set a manual unload limit."}
        {(c.exposed || (i > 0 && c.demand > 0 && (throughput == null || result.demand > throughput))) && " · Earlier stops may take everything. Reserve a separate slot or run."}
        {c.demand > 0 && result.gap && " · Needs "+weight(Math.ceil(c.demand * result.gap))+" per visit."}
        {c.limit != null && result.gap && c.limit < c.demand * result.gap && " · Manual limit falls short of ongoing use."}
        {c.delivered === 0 && c.free !== 0 && " · Recheck after earlier stores fill."}
      </div>)}
      <Disclosure><DisclosureTitle className="cursor-pointer">Ship and slot orders</DisclosureTitle>
        {result.trips.map((trip,i) => trip.map((slot,j) => <p key={i+"-"+j}>
          <strong>Ship {i+1} · Slot {j+1}</strong> · Aboard {weight(slot.aboard)} · Load {weight(slot.load)}
          {slot.drops.map((n,k) => <span key={k}> → {route[k].name} {weight(n)}</span>)}
          {trader ? " · Sell remaining "+weight(slot.left)+" · Next pickup space "+weight(tons) :
            " · Return "+weight(slot.left)+" · Next pickup space "+weight(slot.topUp)}
        </p>))}
      </Disclosure>
    </section>;
  };
  function changeStops(next:string[]) {
    reorder(next);
    update({...values,direct:undefined,loop:undefined,relay:undefined});
  }
  const additions = others.filter(n => !stops.includes(n));
  const existing = data.islandLinks.filter(l => l.good === good && l.from === source);
  return <>
    <div className="flex flex-wrap gap-3 items-center">
      <div className="min-w-0 max-w-full">Producer<Dropdown ariaLabel="Circuit producer" value={source} options={options(islands)}
        onChange={n=>{setSource(n);reorder(undefined);update({});}} /></div>
      <div className="min-w-0 max-w-full">Preview hub<Dropdown ariaLabel="Circuit hub" value={hub} onChange={n=>{
        selectHub(n); update({...values,feeder:undefined,relay:undefined,staged:undefined});
      }} options={[{value:preview,label:preview},{value:"",label:"Direct deliveries only"},...islands.map(value=>({
        value,label:value+(data.islandRegions[value] === "ct" ? " · Cape Trelawney" : "")
      }))]} /></div>
    </div>
    {planned && <p><strong>Planned hub · {region}</strong> · Unsettled. No stock or arrivals counted.
      After settlement, choose the settled island above. Until then, use direct deliveries for urgent needs.</p>}
    {hub === source && <p>Load available stock at your hub without a separate trip.</p>}
    <p>{source} · {good} · After trade {rate(local.net)} · After sales {rate(local.remaining)} ·
      Above reserve {weight(local.available)}. Record stock, commitments and sales in Spare goods.</p>
    {(existing.length > 0 || !!row(source)?.exp?.length) &&
      <p>Existing exports are already in the ledger. Check those routes before adding another shipment.</p>}
    {feeder.blocked ? <strong>Keep this good local or on its existing sales plan. No new loads suggested.</strong> : <>
      <p className="rounded-md bg-muted p-3"><strong>{destination(data,good) === hub && hub !== source ?
        "Send available surplus to "+hub+" for distribution." : hub && hub !== source && onward.length > 1 ?
        "Send only the "+good+" needed downstream to "+hub+". Keep the rest at "+source+"." :
        distributionAdvice(source,good,calls)}</strong></p>
      <div className="flex flex-wrap items-center gap-2">
        <strong>Delivery order</strong>
        {additions.length > 0 && <Dropdown ariaLabel="Add circuit stop" value="" onChange={n=>n && changeStops([...stops,n])}
          options={[{value:"",label:"Add stop…"},...options(additions)]} />}
        {order && <Button variant="outline" onClick={()=>{changeStops([]);reorder(undefined);}}>Use stock priorities</Button>}
      </div>
      {!stops.length && <p>No priority deliveries selected. Add a stop to test a project or shortage.
        Check local production and existing imports first.</p>}
      {calls.map((c,i) => <div key={c.name} className="grid gap-2 border-t border-neutral-300 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{i+1}. {c.name}</strong>
          <span>{weight(balance(good,row(c.name),plan(c.name)).free)} free · {rate(c.demand)} short</span>
          <Button variant="outline" disabled={!i} aria-label={"Move "+c.name+" earlier"} onClick={()=>{
            const next = [...stops];
            [next[i-1],next[i]] = [c.name,next[i-1]];
            changeStops(next);
          }}>↑</Button>
          <Button variant="outline" onClick={()=>changeStops(stops.filter(n=>n!==c.name))}>Remove</Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {field("free:"+c.name,c.name+" free space override (t)")}
          {field("limit:"+c.name,c.name+" manual limit per ship (t)",capacity)}
        </div>
      </div>)}
      {!!calls.length && <>
        {field("ready",source+" available after reserves and sales (t)")}
        <p>For a what-if test enter only verified spare tonnes. Blank uses the stock plan.
          A known stock limit still applies. Count any cargo already aboard separately.</p>
        <strong>Shared ship orders · {tons} t per slot</strong>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>Hull<Dropdown ariaLabel="Circuit hull" value={hull} options={Object.entries(holds).map(([value,n])=>({value,label:value+" · "+n}))}
            onChange={n=>{setHull(n);update({...values,slots:Math.min(slots,holds[n]),direct:undefined,loop:undefined,relay:undefined,feeder:undefined});}} /></div>
          {field("ships","Ships (default 1)",30,1)}
          {field("slots","Slots per ship (default 1)",holds[hull],1)}
          {field("interval","Desired visit gap (min)",1e5,0,true)}
        </div>
        <Disclosure><DisclosureTitle className="cursor-pointer">Cargo already aboard · defaults to empty</DisclosureTitle>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {carry.map((_,i)=><div key={i}>{field("carry:"+slots+":"+i,"Ship "+(Math.floor(i/slots)+1)+" slot "+(i%slots+1)+" (t)",tons)}</div>)}
          </div>
        </Disclosure>
        <p>Time full laps including queues. Use the same ports and slots on every ship. Load up to {tons} t per slot.
          At each stop request up to {tons} t from that slot. Keep Wait to unload OFF and Discard cargo OFF.
          Without a trader, return with leftovers and top up only empty space. Keep occupied slots off return loads.</p>
        <p>Automatic unloading follows warehouse space. To protect a later island or respect a stock target,
          set manual quantities across slots. Counts are shared in ship order. Recheck space on arrival.
          Unknown loads pass on only what remains.</p>
        {compare("direct","Direct run",direct)}
        {calls.length > 1 && compare("loop","Producer circuit",calls)}
        {hub && hub !== source && <div className="grid gap-2 border-t border-neutral-300 pt-2">
          <strong>{planned && "Future "}Delivery to hub · {source} → {hub} → {source}</strong>
          {field("feeder","Round trip to hub (min)",1e5,0,true)}
          <p>One {hull} · {slots} dedicated slots · Keep at least {weight(feeder.keep)} at {source}.
            {planned ? "Potential load" : "Load"} {weight(feed.trips.flat().every(s=>s.load!=null) ? feed.trips.flat().reduce((a,s)=>a+s.load!,0) : undefined)} ·
            Space at {hub} {weight(values["free:"+hub] ?? hubBalance.free)} · Can unload now {weight(feed.delivered)}.</p>
          <p>Wait to unload ON at {hub}. Leave a berth free for distribution ships.
            Protect local use, builds and targets. Stage {weight(capacity)} for the next ship.
            Only recorded hub stock counts for onward loads. Recount after the ship unloads at the hub.</p>
          {planned ? <p>Preview the port order and timing only. Outbound loads wait for settlement and a verified stock count.</p> :
            field("staged",hub+" confirmed stock after protection (t)")}
          {transfer.blocked ? <strong>Hub policy prevents redistribution.</strong> :
            onward.length ? <>
              {compare("relay","Hub circuit",onward,true)}
              <p>Hub efficiency includes one round trip to the hub and counts only onward deliveries.
                A late arrival at the hub can reduce supply. Compare the same destinations when timing the two options.</p>
            </> : <p>Add a destination beyond {hub} to test redistribution.</p>}
        </div>}
      </>}
    </>}
  </>;
}
