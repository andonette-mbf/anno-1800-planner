import { ArrowRight, Clock3, Sailboat, Pin } from "lucide-react";
import { GoodIcon } from "./GoodIcon";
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
  const buyerFor=(good:string)=>salePorts.find(p=>p.id===data.goodsPlans?.[good]?.traderId);
  const ships=data.ships.filter(s=>s.type==="Schooner" && s.doing==="Trade route" && s.from && s.to &&
    !s.a7sRoute && !s.observed && !s.via?.length && !s.collection?.pickups &&
    (s.collection?.returnTrader ? s.returnCargo?.length===1 : !s.collection && !s.returnCargo?.length &&
      s.cargo?.length===1 && data.goodsPlans?.[s.cargo[0]]?.action==="Sell" && (buyerFor(s.cargo[0])?.region ?? "ow")==="ow") &&
    data.islandRegions[s.from]==="ow" && data.islandRegions[s.to]==="ow");
  const [selected,select]=useState("");
  const ship=ships.find(s=>s.name===selected) ?? ships[0];
  if (!ship) return null;
  return <div className="my-5 border border-(--line) bg-card shadow-sm">

    {ships.length>1 && <Dropdown ariaLabel="Two-way schooner" value={ship.name} onChange={select}
      options={ships.map(s=>({value:s.name,label:s.name}))}/>}
    <RouteEditor key={JSON.stringify({...ship,buyer:ship.cargo?.map(buyerFor),collection:{...ship.collection,permanent:undefined}})} ship={ship} ledgers={ledgers}/>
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
  const suggested=routes.find(r=>r.ship===ship.name);
  const initial=saved ? ship.cargo! : (suggested?.cargo ?? options).map(c=>c.good).slice(0,2);
  const [cargo,change]=useState(initial);
  const [buyer,buy]=useState(ship.collection?.returnTrader ?? suggested?.returnTrader ?? salePorts.find(p=>p.id===data.goodsPlans?.[good]?.traderId)?.name ?? traders[0].value);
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
  const dirty=!unchanged || goods.join()!==ship.cargo?.join();
  const timeOnly=saved && !dirty && !edit && !!time;
  const save=()=> {
    if (timeOnly && minutes) {
      setShip(data.ships.indexOf(ship),{rt:minutes});
      setTime("");
      return;
    }
    if (!valid || (time && !minutes)) return;
    setShip(data.ships.indexOf(ship),{from:to,to:from,cargo:goods,returnCargo:[good],
      collection:{returnTrader:buyer,trader:overflow,minimums,...(pins.length && {permanent:pins})},...(!unchanged || time ? {rt:minutes} : {})});
    show(false);
  };
  const others=[...new Set([...fixed,...choices.map(c=>c.good)])].filter(g=>g!==good && !goods.includes(g));
  function tile(name:string,caption?:string) {
    const checked=pins.includes(name);
    const disabled=busy || edit || (!checked && name!==good && fixed.length>=2);
    return <label key={name} className={"flex items-center gap-2 border px-2 py-2 text-sm "+
      (checked?"border-[#84623b] bg-[#ffedc7] ":"border-[#d6c5a8] bg-[#fffbf1] ")+
      (saved && !disabled ? "cursor-pointer hover:border-primary" : "")}>
      <GoodIcon name={name} size={caption?36:24}/>
      <span className="flex-1"><b>{name}</b>{caption && <span className="block text-xs text-muted-foreground">{caption}</span>}</span>
      {saved && <Checkbox aria-label={"Permanent "+name} checked={checked} disabled={disabled}
        onCheckedChange={()=>toggle(name)}/>}
    </label>;
  }
  function leg(out:boolean) {
    const start=out?from:to, end=out?to:from, port=out?buyer:overflow;
    const color=out?"#285b69":"#74502a";
    return <div className={"min-w-0 border-t-4 p-3 sm:p-4 "+(out?"bg-[#edf4f3]":"bg-[#f7edda]")} style={{borderTopColor:color}}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider" style={{color}}>
        <span>{out?"Outbound · delivery":"Return · collection"}</span>
        <span>{out?"2 slots":goods.length+" / 2 slots"}</span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-base font-semibold sm:text-lg">
        <span>{start}</span><ArrowRight aria-hidden size={20} color={color}/><span>{end}</span>
      </div>
      <div className={"grid gap-2 "+(out?"":"sm:grid-cols-2")}>
        {out ? tile(good,"Both slots · up to "+2*slotSize+" t") :
          goods.map((g,i)=>tile(g,"Keep "+minimums[i]+" t"))}
        {!out && goods.length<2 && <div className="border border-dashed border-(--line) p-2 text-sm">Empty slot</div>}
      </div>
      <div className="mt-4 grid grid-cols-[1fr_1fr_1.25fr] gap-1 text-xs">
        {[start,end,stationName(port)].map((place,i)=><div key={i} className="relative min-w-0">
          {i<2 && <span className="absolute top-3 left-4 h-px w-full opacity-50" style={{background:color}}/>}
          <span className="relative mb-1 flex size-6 items-center justify-center rounded-full font-bold text-white"
            style={{background:color}}>{(out?1:4)+i}</span>
          <div style={{color}}>{["Load","Unload","Sell excess"][i]}</div>
          <strong className="block wrap-anywhere text-sm" title={i===2?port:place}>{place}</strong>
        </div>)}
      </div>
    </div>;
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex items-center gap-3">
        <Sailboat aria-hidden size={32} className="text-primary"/>
        <div><div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Trade + collection</div>
          <h2 className="m-0! text-xl!">{ship.name}</h2></div>
        <span className={"px-2 py-1 text-xs font-semibold "+(dirty?"bg-[#ffedc7] text-[#714119]":"bg-[#e0efdf] text-[#27552d]")}>
          {dirty ? saved?"Preview":"Suggested" : "Running"}</span>
      </div>
      <Button variant="outline" disabled={busy} onClick={()=>show(!edit)}>{edit?"Hide options":"Change cargo or traders"}</Button>
    </div>
    {edit && <div className="grid gap-3 px-4 pb-4 text-sm sm:grid-cols-2">
      <label>Sell excess {good}<Dropdown ariaLabel="Delivery trader" value={buyer} options={traders} onChange={buy}/></label>
      <label>Sell collection overflow<Dropdown ariaLabel="Collection trader" value={overflow} options={traders} onChange={sell}/></label>
      {[0,1].map(i=><label key={i}>Collection slot {i+1}
        <Dropdown ariaLabel={"Collection slot "+(i+1)} value={cargo[i] ?? ""}
          options={[{value:"",label:"Empty"},...choices.map(c=>({value:c.good,label:c.good}))]}
          onChange={value=>{const next=[...cargo];next[i]=value;change(next)}}/>
      </label>)}
    </div>}
    <section aria-label="Permanent cargo">
      <div className="grid md:grid-cols-2">{leg(true)}{leg(false)}</div>
      {saved && <div className="p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Pin size={16} aria-hidden/><strong>Permanent cargo</strong>
          <span>Tick goods to keep them on this ship.</span>
          <span className="ml-auto font-semibold">{fixed.length} / 2 return slots pinned</span>
        </div>
        {!!others.length && <div className="mt-2">
          <div className="mb-1 text-xs text-muted-foreground">Other choices for {to} → {from}</div>
          <div className="flex flex-wrap gap-2">{others.map(g=>tile(g))}</div>
        </div>}
        {proposal?.changed && proposal.after && <div className="mt-3 flex flex-wrap items-center gap-3 border-l-4 border-primary bg-[#ede5ef] p-2">
          <strong>Suggested return</strong>
          {proposal.after.cargo!.map(g=><span key={g}><GoodIcon name={g} size={26}/> {g} · {fixed.includes(g)?"Pinned":"Flexible"}</span>)}
        </div>}
        {busy && <div>Finish or refresh the checklist to edit permanent cargo.</div>}
      </div>}
    </section>
    <div className="border-t border-(--line) bg-[#fff9ec] p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex flex-wrap items-center gap-2"><Clock3 aria-hidden size={20}/>
          <span><b>Full lap</b><small className="block text-muted-foreground">Include queues and trading</small></span>
          <Input className="w-24!" placeholder={unchanged && ship.rt ? Number(ship.rt.toFixed(2))+" min" : "mm:ss"}
            aria-label={"Full lap for "+ship.name} value={time} onChange={e=>setTime(e.target.value)}/></label>
        {check?.max!=null && <div className="grow basis-48">
          <div className="flex justify-between gap-2"><b>{good}</b><span>Max {Math.floor(check.max*10)/10} min</span></div>
          {minutes && <div className="mt-1 h-2 bg-[#ddd4bd]"><div className="h-full" style={{
            background:minutes>check.max?"#af4428":"#387769",width:Math.min(100,100*minutes/check.max)+"%"}}/></div>}
          {minutes && <div className="mt-1 text-xs">{check.required} t needed / {check.capacity} t capacity
            {minutes<=check.max && <> · {Math.floor((check.max-minutes)*10)/10} min spare</>}</div>}
        </div>}
        <strong role="status">{time && !minutes ? "Use minutes or mm:ss" : check?.status ?? "Check production and demand"}</strong>
      </div>
      {proposal?.limits?.map(({good:name,max})=><div className="mt-2" key={name}>
        <GoodIcon name={name} size={20}/> {name} · Max lap {Math.floor(max*10)/10} min to collect all surplus
        {minutes ? (minutes<=max ? " · Fits" : " · Some stays behind") : ""}
      </div>)}
      {!valid && (edit || !saved) && <p>{fixed.some(g=>!goods.includes(g)) ? "Include all permanent return goods." : "Choose one or two different surplus goods for this return trip."}</p>}
      {(dirty || edit || time) &&
        <Button variant="primary" className="mt-2" disabled={busy || (!valid && !timeOnly) || !!time && !minutes} onClick={save}>
          {timeOnly?"Save lap":saved?"Save route changes":"Mark as running in game"}
        </Button>}
    </div>
  </>;
}
