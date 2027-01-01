import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { POP, fmt } from "@/lib/data";
import { empireBalance } from "@/lib/empireBalance";
import { GAME_CONTENT } from "@/lib/games";
import { islandPaused } from "@/lib/islandSetup";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Segmented } from "./ui/Segmented";
import { Dropdown } from "./ui/Dropdown";

const count = (n:number) => n.toLocaleString("en-GB");
const rate = (n:number) => Math.abs(n) < 1e-9 ? "0" : Math.abs(n) < 0.0005 ?
  (n < 0 ? "−" : "+") + "<0.001" : fmt(n,3);
const tierName = (id:string) => POP[id]?.lbl ?? id;

export function EmpireBalance({ledgers,review}:{
  ledgers:Record<string,LedgerRow[]>;
  review:(island:string,panel?:"resources")=>void;
}) {
  const {data, setWorkforceBonus} = useCompanion();
  const [choice,choose] = useState("");
  const [open,toggle] = useState(false);
  const {islands,tiers,population,gap,unchecked,goods} = empireBalance(data,ledgers);
  const active = goods.find(g=>g.name === choice) ?? goods[0];
  const missing = islands.filter(i=>!i.pop.length).length;
  return <Disclosure className="w-full min-w-0 border-t border-neutral-300 py-2 text-sm" open={open}
    onToggle={e=>{if(e.target === e.currentTarget) toggle(e.currentTarget.open);}}>
    <DisclosureTitle className="cursor-pointer"><strong>Empire balance</strong> · {islands.length} islands · {count(population)} recorded residents · {count(gap)} unfilled jobs
      {!!data.workforceBonus && " · Workforce +"+data.workforceBonus}
      {!!unchecked && " · Check staffing counts"}</DisclosureTitle>
    {open && <div className="grid min-w-0 gap-3 pt-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <strong>Expansion workforce bonus</strong>
          <Segmented aria-label="Expansion workforce bonus" value={String(data.workforceBonus ?? 0)}
            options={["0","50","100","200"].map(value=>({value,label:value==="0"?"Off":"+"+value}))}
            onPick={value=>setWorkforceBonus(Number(value))} />
        </div>
        <p>Applies to each workforce tier on every Old World, New World and Cape Trelawney island in this save.
          Resident counts and unlocks stay the same.</p>
      </div>
      <div className="rounded-md bg-muted p-3">
        <strong>Population by tier</strong>
        <p>{tiers.map(([id,n])=>count(n)+" "+tierName(id)).join(" · ") || "No residents recorded"}</p>
        {!!missing && <p>Islands without resident counts · {missing}</p>}
        <p>Includes paused islands. Jobs come from active buildings with known staffing requirements.
          Each commuter network counts once. Missing tier counts are excluded from the gap.</p>
      </div>
      <strong>Compare islands</strong>
      {islands.map(i=><Disclosure key={i.island} className="border-b border-neutral-300 pb-2">
        <DisclosureTitle className="cursor-pointer">
          <b>{i.island}</b> · {GAME_CONTENT.anno1800.regionLabels[i.region] || "Region unset"}
          {islandPaused(data.islandSetups[i.island]) && " · Paused"} · {i.pop.length ? count(i.residents)+" residents" : "Population unknown"}
          {" · "+i.shortages.length+" goods short"}
          {i.staffing.some(w=>w.missing) && " · Staffing gap"}
        </DisclosureTitle>
        <p>{i.pop.map(([id,n])=>count(n)+" "+tierName(id)).join(" · ")}</p>
        {i.members.length > 1 && <p>Shared workforce · {i.members.join(", ")}</p>}
        {i.staffing.map(w=><p key={w.tier}>{w.lbl} · {count(w.need)} jobs · {w.missing == null ?
          "Check resident count" : count(w.have)+" available · "+count(w.missing)+" short"}</p>)}
        {!i.staffing.length && <p>No staffed jobs recorded.</p>}
        {!!i.shortages.length && <p>Short after trade · {i.shortages.join(", ")}</p>}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button variant="outline" onClick={()=>review(i.island)}>Review {i.island}</Button>
          {i.region && <Button variant="outline" aria-label={"Record fertilities on "+i.island}
            onClick={()=>review(i.island,"resources")}>Fertilities &amp; deposits</Button>}
        </div>
      </Disclosure>)}
      <strong>Goods balance · tonnes per minute</strong>
      {active ? <>
        <div className="flex flex-wrap items-center gap-2">
          <GoodIcon name={active.name} game="anno1800" size={24}/>
          <Dropdown ariaLabel="Compare empire good" value={active.name} onChange={choose}
            options={goods.map(g=>({value:g.name,label:g.name+" · "+rate(g.net)+" net"+(g.short ? " · "+rate(g.short)+" short locally" : "")}))}/>
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 tabular-nums sm:grid-cols-4">
          <div>After trade<br/><b>{rate(active.net)}</b></div>
          <div>Short locally<br/><b>{rate(active.short)}</b></div>
          <div>Buying externally<br/><b>{rate(active.external)} needed</b></div>
          <div>After recorded sales<br/><b>{active.afterSales == null ? "Check sales" : rate(active.afterSales)}</b></div>
        </div>
        <p>Net adds the island ledgers after trade. Local shortages still need a delivery even when the total is positive.
          External purchases show demand awaiting supply. Only measured exchanges count as arrivals.</p>
        {active.entries.map(({island,row,net,external,sales})=><div key={island} className="border-t border-neutral-300 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" onClick={()=>review(island)}>{island}</Button>
            <b>{rate(net)} net{external > 0 && " · External purchase"}</b>
          </div>
          {row ? <p>Supply {rate(row.produced)} − use {rate(row.used)} · Residents use {rate(row.res ?? 0)}</p> :
            <p>Stock plan only. No ledger activity.</p>}
          {row?.imp?.map((r,i)=><p key={i}>Includes {rate(r.tpm)} from {r.from}</p>)}
          {row?.exp?.map((r,i)=><p key={i}>Includes {rate(r.tpm)} to {r.to}</p>)}
          {!!(row?.dockIn || row?.dockOut) && <p>Includes Docklands · {rate(row.dockIn ?? 0)} in · {rate(row.dockOut ?? 0)} out</p>}
          {sales !== 0 && <p>Additional sales · {sales == null ? "Check quantities or timing" : rate(sales)}</p>}
        </div>)}
      </> : <p>Record buildings or residents to compare goods.</p>}
    </div>}
  </Disclosure>;
}
