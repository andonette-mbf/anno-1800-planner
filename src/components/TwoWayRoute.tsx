import { useState } from "react";
import { collectionRoutes, slotSize } from "@/lib/collectionRoutes";
import { goodsOverview } from "@/lib/goodsOverview";
import type { LedgerRow } from "@/lib/ledger";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion, type ShipItem } from "@/lib/store";
import { salePorts } from "@/lib/traderStops";
import { deliveryCheck, stationName } from "@/lib/twoWay";
import { permanentPlan } from "@/lib/permanentCargo";
import { fleetBatch } from "@/lib/fleetOrders";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

type Ledgers=Record<string,LedgerRow[]>;
const traders=salePorts.filter(p=>p.region==="ow").map(p=>({value:p.name,label:stationName(p.name)+" · "+p.name}));

export function TwoWayRoute({ledgers}:{ledgers:Ledgers}) {
  const {data}=useCompanion();
  const ships=data.ships.filter(s=>s.type==="Schooner" && s.doing==="Trade route" && s.from && s.to &&
    !s.a7sRoute && !s.observed && !s.via?.length && !s.collection?.pickups &&
    (s.collection?.returnTrader ? s.returnCargo?.length===1 : !s.collection && !s.returnCargo?.length &&
      s.cargo?.length===1 && data.goodsPlans?.[s.cargo[0]]?.action==="Sell") &&
    data.islandRegions[s.from]==="ow" && data.islandRegions[s.to]==="ow");
  const [selected,select]=useState("");
  const ship=ships.find(s=>s.name===selected) ?? ships[0];
  if (!ship) return null;
  return <div className="my-3 rounded-lg border border-border bg-card p-4">
    <h2 className="text-lg font-semibold">Trade + collection</h2>
    {ships.length>1 && <Dropdown ariaLabel="Two-way schooner" value={ship.name} onChange={select}
      options={ships.map(s=>({value:s.name,label:s.name}))}/>}
    <RouteEditor key={JSON.stringify(ship)} ship={ship} ledgers={ledgers}/>
  </div>;
}

function RouteEditor({ship,ledgers}:{ship:ShipItem;ledgers:Ledgers}) {
  const {data,setShip}=useCompanion();
  const saved=!!ship.collection?.returnTrader;
  const from=(saved ? ship.to : ship.from)!;
  const to=(saved ? ship.from : ship.to)!;
  const good=(saved ? ship.returnCargo : ship.cargo)![0];
  const {routes}=collectionRoutes(data,goodsOverview(data,ledgers));
  const options=routes.filter(r=>r.from===to && r.hub===from).flatMap(r=>r.cargo);
  const existing=saved ? ship.cargo!.map((name,i)=>({good:name,keep:ship.collection!.minimums[i]})) : [];
  const choices=[...existing,...options];
  const pins=ship.collection?.permanent ?? [];
  const fixed=pins.filter(g=>g!==good);
  const busy=!!fleetBatch(data.quests).length;
  const proposal=permanentPlan(data,ship,ledgers,routes);
  const toggle=(name:string)=>{
    const permanent=pins.includes(name) ? pins.filter(g=>g!==name) : [...pins,name];
    setShip(data.ships.indexOf(ship),{collection:{...ship.collection!,permanent:permanent.length ? permanent : undefined}});
  };
  const pin=(name:string,disabled=false)=><label key={name} className="inline-flex items-center gap-2 py-1">
    <Checkbox aria-label={"Permanent "+name} checked={pins.includes(name)}
      disabled={busy || edit || disabled} onCheckedChange={()=>toggle(name)}/>{name}
  </label>;
  const suggested=routes.find(r=>r.ship===ship.name);
  const initial=saved ? ship.cargo! : (suggested?.cargo ?? options).map(c=>c.good).slice(0,2);
  const [cargo,change]=useState(initial);
  const [buyer,buy]=useState(ship.collection?.returnTrader ?? suggested?.returnTrader ?? traders[0].value);
  const [overflow,sell]=useState(ship.collection?.trader ?? suggested?.trader ?? traders[1].value);
  const unchanged=saved && buyer===ship.collection?.returnTrader && overflow===ship.collection.trader;
  const [time,setTime]=useState("");
  const minutes=time ? lapMinutes(time) : unchanged ? ship.rt : undefined;
  const check=deliveryCheck(ledgers[from]?.find(r=>r.name===good),ledgers[to]?.find(r=>r.name===good),
    from,to,good,data.islandSetups,slotSize*2,minutes);
  const [edit,show]=useState(false);
  const goods=cargo.filter(Boolean);
  const valid=fixed.every(g=>goods.includes(g)) && goods.length>0 && new Set(goods).size===goods.length && goods.every(g=>choices.some(c=>c.good===g));
  const minimums=goods.map(g=>choices.find(c=>c.good===g)?.keep ?? 0);
  const save=()=> {
    if (!valid || (time && !minutes)) return;
    setShip(data.ships.indexOf(ship),{from:to,to:from,cargo:goods,returnCargo:[good],
      collection:{returnTrader:buyer,trader:overflow,minimums,...(pins.length && {permanent:pins})},...(!unchanged || time ? {rt:minutes} : {})});
    show(false);
  };
  const lines=[
    [from,"Load "+good+" in both slots"],
    [to,"Unload "+good],
    [stationName(buyer),"Sell leftover "+good],
    [to,"Load "+(goods.join(" + ") || "collection goods")],
    [from,"Unload "+goods.join(" + ")],
    [stationName(overflow),"Sell remaining collection goods"],
  ];
  return <>
    <div className="my-2 flex flex-wrap items-center justify-between gap-2">
      <strong>{ship.name} · {good} {saved && " · Recorded"}</strong>
      <Button variant="outline" disabled={busy} onClick={()=>show(!edit)}>{edit?"Hide options":"Change cargo or traders"}</Button>
    </div>
    {saved && <section aria-label="Permanent cargo" className="my-3 rounded-md border border-border p-3 text-sm">
      <strong>Permanent cargo</strong>
      <p>Tick the goods to keep. The optimiser chooses what else to collect.</p>
      <div className="mt-2 font-semibold">{from} → {to} · Both slots</div>
      {pin(good)}
      <div className="mt-2 font-semibold">{to} → {from} · {fixed.length} of 2 permanent</div>
      <div className="flex flex-wrap gap-x-4">
        {[...new Set([...fixed,...choices.map(c=>c.good)])].filter(g=>g!==good)
          .map(g=>pin(g,fixed.length>=2 && !fixed.includes(g)))}
      </div>
      {proposal?.after && <div className="mt-2">
        <b>{proposal.changed ? "Suggested return" : "Return"}</b> · {proposal.after.cargo!.map(g=>g+(fixed.includes(g)?" (permanent)":" (flexible)")).join(" + ")}
        {proposal.changed && <div>Tick the change below after updating the route in game.</div>}
      </div>}
      {busy && <div>Check for more changes or refresh the list to edit permanent cargo.</div>}
    </section>}
    {edit && <div className="grid gap-2">
      <label>Sell excess {good}<Dropdown ariaLabel="Delivery trader" value={buyer} options={traders} onChange={buy}/></label>
      {[0,1].map(i=><label key={i}>Collection slot {i+1}
        <Dropdown ariaLabel={"Collection slot "+(i+1)} value={cargo[i] ?? ""}
          options={[{value:"",label:"Empty"},...choices.map(c=>({value:c.good,label:c.good}))]}
          onChange={value=>{const next=[...cargo];next[i]=value;change(next)}}/>
      </label>)}
      <label>Sell collection overflow<Dropdown ariaLabel="Collection trader" value={overflow} options={traders} onChange={sell}/></label>
    </div>}
    <div className="text-sm">{saved ? "Running" : "Set up a two-way route"} · {from} ⇄ {to}</div>
    {lines.map(([port,order],i)=><div className="my-1 flex flex-wrap gap-x-2 text-sm" key={i}>
      <b>{i+1}. {port}</b><span>{order}</span>
    </div>)}
    <div className="mt-2 text-sm">Keep at {to} · {goods.map((g,i)=>g+" "+minimums[i]+" t").join(" · ")}</div>
    <p className="text-sm">{good} delivery {check?.max!=null && <>· Max lap {Math.floor(check.max*10)/10} min.</>}</p>
    {proposal?.limits?.map(({good:name,max})=><div className="text-sm" key={name}>
      {name} · Max lap {Math.floor(max*10)/10} min to collect all surplus
      {minutes ? (minutes<=max ? " · Fits" : " · Some stays behind") : ""}
    </div>)}
    <div className="flex flex-wrap items-center gap-2">
      <label>Full lap including queues and trading <Input className="w-24!" placeholder={unchanged && ship.rt ? Number(ship.rt.toFixed(2))+" min" : "mm:ss"}
        aria-label={"Full lap for "+ship.name} value={time} onChange={e=>setTime(e.target.value)}/></label>
      <strong role="status">{time && !minutes ? "Use minutes or mm:ss" : check?.status ?? "Check production and demand"}</strong>
    </div>
    {minutes && check && check.need>1e-9 && <p>{check.required} t needed per lap · {check.capacity} t capacity
      {check.max!=null && minutes<=check.max && <> · {Math.floor((check.max-minutes)*10)/10} min spare</>}</p>}
    {saved && unchanged && ship.rt && !time && <small>Recorded lap · {Number(ship.rt.toFixed(2))} min</small>}
    {!valid && (edit || !saved) && <p>{fixed.some(g=>!goods.includes(g)) ? "Include all permanent return goods." : "Choose one or two different surplus goods for this return trip."}</p>}
    {(!saved || edit || time || !unchanged || goods.join()!==ship.cargo?.join()) &&
      <Button variant="primary" className="mt-2" disabled={busy || !valid || !!time && !minutes} onClick={save}>
        {saved?"Save route changes":"Mark as running in game"}
      </Button>}
  </>;
}
