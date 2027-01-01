import { Label } from "./ui/label";
import { ScreenPanel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { activeHubs } from "@/lib/distribution";
import { useMemo, useState } from "react";
import { fmt } from "@/lib/data";
import { distributionStrategy, strategyFleet } from "@/lib/distributionStrategy";
import type { RouteBoard } from "@/lib/routes";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import type { Ledgers, TradeIdea } from "./trackerShared";
import { GoodIcon } from "./GoodIcon";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

const rate=(n:number)=>(n<0.0005 ? "<0.001" : fmt(n,3))+" t/min";
type Props={page?:boolean;board:RouteBoard;ledgers:Ledgers;suggestions:TradeIdea[]};

export function DistributionStrategy({page=false,board,ledgers,suggestions}:Props) {
  const {data}=useCompanion();
  const [open,setOpen]=useState(false);
  const strategy=useMemo(()=>distributionStrategy(data,ledgers,board,suggestions),[data,board,ledgers,suggestions]);
  const {plans,spareOnly}=strategy;
  const first=plans[0];
  const lead=first?.legs[0];
  const status = lead ?
      lead.good+" from "+lead.from+" to "+lead.to+" · "+rate(lead.tpm) :
      "No new deliveries to suggest";
  return <ScreenPanel page={page} id="goto-strategy" onToggle={e=>{if(e.currentTarget===e.target)setOpen(e.currentTarget.open);}}
        summary={<><strong>Distribution strategy</strong> · {status}</>}>
    {page && <p>{status}</p>}
    {(page || open) && <div className="flex flex-col gap-3 pt-3">
      {!!plans.length && <p>Check stock before loading. The rates below show how much to send each minute.</p>}
      {plans.map(p=><div className="border-t border-border pt-2" key={p.good}>
        <div className="flex flex-wrap items-center gap-2"><GoodIcon name={p.good} game="anno1800" size={20}/>
          <strong>{p.good} · {p.kind}</strong> {p.reason}</div>
        {p.legs.map((l,i)=><div key={i}>{p.kind==="Circuit" ? (i+1)+". " : ""}
          {l.from} → {l.to} · {rate(l.tpm)}</div>)}
        {p.kind==="Hub" && <small>Wait for the feeder to unload before sending goods on.</small>}
      </div>)}
      {!!spareOnly.length && <Disclosure><DisclosureTitle className="cursor-pointer">Leave at source · {spareOnly.length} goods</DisclosureTitle>
        <p>No new delivery matched these goods. {spareOnly.join(", ")}.</p></Disclosure>}
      <Fleet board={board} ledgers={ledgers} strategy={strategy}/>
    </div>}
  </ScreenPanel>;
}

function Fleet({board,ledgers,strategy}:Pick<Props,"board"|"ledgers"> & {strategy:ReturnType<typeof distributionStrategy>}) {
  const {data}=useCompanion();
  const [raw,set]=useState("");
  const [type,choose]=useState("Schooner");
  const [mode,select]=useState("recommended");
  const compare=strategy.plans.some(p=>p.bypass);
  const plan=(legs:TradeIdea[])=>strategyFleet(data,ledgers,board,legs,raw,type);
  const suggested=plan(strategy.recommended);
  const pooled=compare ? plan(strategy.pooled) : suggested;
  const fleet=mode==="pooled" ? pooled : suggested;
  const trial=lapMinutes(raw);
  const valid=!raw || (trial && trial<=10000);
  const summary=(n:number)=>n===1 ? "1 extra ship" : n+" extra ships";
  return <>
    {!!fleet.missing.length && <Disclosure><DisclosureTitle className="cursor-pointer">Still short · {fleet.missing.length}</DisclosureTitle>
      {fleet.missing.map((m,i)=><div key={i}>{m.island} · {m.good} · {rate(m.rate)}</div>)}</Disclosure>}
    {!!fleet.runs.length && <Disclosure>
      <DisclosureTitle className="cursor-pointer"><strong>Fleet, return cargo and reserves</strong></DisclosureTitle>
      <div className="flex flex-col gap-2 pt-2">
        {compare && <Dropdown ariaLabel="Strategy routes" value={mode} onChange={select} options={[
          {value:"recommended",label:"Suggested runs"},{value:"pooled",label:activeHubs(data).length>1 ? "Via assigned hubs" : "Via "+strategy.hub}]}/>}
        <div className="flex flex-wrap items-center gap-2">
          <Label>Trial round trip <Input className="w-28!" aria-label="Strategy round trip" value={raw}
            onChange={e=>set(e.target.value)} placeholder="min or m:ss"/></Label>
          <Dropdown ariaLabel="Strategy extra ship" value={type} onChange={choose}
            options={["Schooner","Clipper","Cargo Ship"].map(value=>({value,label:value}))}/>
        </div>
        <p>Recorded times take priority. The trial time applies to all other ships. Each pair of ports counts as one run, including individual legs of suggested circuits.</p>
        {!valid ? <p role="alert">Enter a positive round trip up to 10,000 minutes.</p> :
          fleet.extra==null ? <p>Check missing times, ship types and cargo rates before adding ships.</p> :
          <strong>{fleet.assigned} assigned · {fleet.idle} idle ships used · {summary(fleet.extra)}</strong>}
        {valid && compare && pooled.extra!=null && suggested.extra!=null &&
          <p>Suggested runs need {summary(suggested.extra)}. Routing through {strategy.hub} needs {summary(pooled.extra)}.</p>}
        {fleet.runs.map(r=><div key={r.id} className="border-t border-border pt-2">
          <strong>{r.from} → {r.to}</strong> · {r.goods.map(g=>g.good+" "+rate(g.rate)).join(", ")}
          {r.trader && <div>Sell outbound leftovers at {r.trader.name}. Include the stop in the lap and keep pickup slots separate.</div>}
          {r.returns.length>0 && <div>Return after unloading · {r.returns.map(g=>g.good+" "+rate(g.rate)).join(", ")}</div>}
          {!!r.unknown.length && <div>Check rates for {r.unknown.join(", ")}.</div>}
          {!!r.unsized.length && <div>Check cargo slots on {r.unsized.join(", ")}.</div>}
          {valid && r.minutes!=null && r.loads.map((l,i)=><div key={i}>
            {l.count>1 && l.count+" × "}{l.name} ({l.kind}) · {l.used}/{l.holds} slots out · {l.returnUsed}/{l.holds} back
          </div>)}
        </div>)}
        {valid && !!fleet.reserves.length && <Disclosure>
          <DisclosureTitle className="cursor-pointer">Minimum stock by island</DisclosureTitle>
          <p>Allow for local use until the longest round trip ends, plus commitments and trader loads. Check unrecorded sales and keep onward cargo separate.</p>
          {fleet.reserves.map(r=><div key={JSON.stringify([r.name,r.good])}>{r.name} · {r.good} · keep {r.keep} t
            {r.incomplete && " or more · check sales"}
            {r.stage>0 && " · stage another "+r.stage+" t for onward deliveries"}
            {r.stock!=null && r.stock<r.keep+r.stage && " · insufficient stock"}</div>)}
        </Disclosure>}
      </div>
    </Disclosure>}
  </>;
}
