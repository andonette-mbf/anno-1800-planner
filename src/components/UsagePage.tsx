import { useState } from "react";
import { fmt, POP } from "@/lib/data";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { isShort } from "./trackerShared";
import { GoodIcon } from "./GoodIcon";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Segmented } from "./ui/Segmented";

const eps=1e-9;
const rate=(v:number)=>v>eps && v<0.01 ? "<0.01" : fmt(v,2);

function usage(row:LedgerRow) {
  const {produced,used}=row;
  const short=isShort(row);
  const bought=row.traded && row.net < -eps;
  // Each bar represents the larger of available supply and demand.
  const width=100*Math.min(used,produced)/Math.max(used,produced,eps);
  const percent=width<1 && width>0 ? "<1" : width>99 && Math.abs(row.net)>eps ? ">99" : Math.round(width);
  const full=Math.abs(row.net)<=eps;
  const rank=short ? 0 : bought ? 3 : full || width>=90 ? 1 : 2;
  const label=short ? percent+"% covered" : bought ? "Bought in" : full ? "All used" : percent+"% used";
  return {row,width,rank,label};
}

function UsageLine({item}:{item:ReturnType<typeof usage>}) {
  const {row:r,rank,width,label}=item;
  const sent=(r.exp ?? []).reduce((sum,e)=>sum+e.tpm,r.dockOut ?? 0);
  const incoming=(r.imp ?? []).reduce((sum,e)=>sum+e.tpm,r.dockIn ?? 0);
  const factories=r.used-(r.res ?? 0)-sent;
  const needs=[
    ...(r.consumers?.length ? r.consumers.map(c=>[POP[c.tier]?.lbl ?? c.tier,c.tpm] as const) : [["Residents",r.res ?? 0] as const]),
    ["Production",factories] as const,["Exports",sent] as const,
  ].filter(([,n])=>n>eps).map(([name,n])=>name+" "+rate(n));
  return <details className="usageLine" data-level={rank}>
    <summary>
      <span className="usageName"><GoodIcon name={r.name} size={28}/>{r.name}</span>
      <span className="usageTrack" aria-hidden="true"><span style={{width:width+"%"}}/></span>
      <strong>{label}</strong>
    </summary>
    <div className="usageInfo">
      {isShort(r) && <b>{r.fix ? "Short by the output of "+r.fix.count+" × "+r.fix.building : "More supply needed"}</b>}
      <div>Supply · {rate(r.produced-incoming)} made here{incoming>eps && " + "+rate(incoming)+" imported"} per minute</div>
      <div>Used · {needs.length ? needs.join(" · ")+" per minute" : "None"}</div>
    </div>
  </details>;
}

export function UsagePage({ledgers,island,choose}:{ledgers:Record<string,LedgerRow[]>; island?:string; choose:(name:string)=>void}) {
  const {data}=useCompanion();
  const [query,search]=useState("");
  const [filter,setFilter]=useState("all");
  const rows=(island ? ledgers[island] ?? [] : []).filter(r=>r.produced>eps || r.used>eps)
    .map(usage).sort((a,b)=>a.rank-b.rank || (a.rank===0 ? a.width-b.width : b.width-a.width) || a.row.name.localeCompare(b.row.name));
  const visible=rows.filter(({row,rank})=>(filter==="all" || rank===Number(filter)) &&
    row.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="goods-page usagePage" id="goto-usage" aria-label="Usage">
    <header><h1>Usage</h1>
      {island && <Dropdown ariaLabel="Usage on island" value={island} onChange={choose}
        options={data.islands.map(name=>({label:name,value:name}))}/>}
    </header>
    <div className="goods-tools">
      <Segmented aria-label="Filter usage" value={filter} onPick={setFilter} options={[
        {value:"all",label:"All "+rows.length},
        {value:"0",label:"Short "+rows.filter(r=>r.rank===0).length},
        {value:"1",label:"Near capacity "+rows.filter(r=>r.rank===1).length},
      ]}/>
      <Input type="search" aria-label="Find a good" placeholder="Find a good…" value={query} onChange={e=>search(e.target.value)}/>
    </div>
    <div className="usageKey"><span>Used</span><span>Spare</span><span>Missing</span></div>
    {visible.map(item=><UsageLine key={island+":"+item.row.name} item={item}/>)}
    {!visible.length && <p>{!rows.length ? "No supply or demand recorded yet." : "No goods match this filter."}</p>}
  </section>;
}
