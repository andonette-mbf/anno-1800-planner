import { Label } from "./ui/label";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { ProductionCost } from "./ProductionCost";
import { useMemo, useState } from "react";
import { fmt, POP } from "@/lib/data";
import { compareGrowth, expansionTiers, fleetEstimate, type GrowthOption } from "@/lib/expansion";
import { GAME_CONTENT } from "@/lib/games";
import { islandPaused } from "@/lib/islandSetup";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

const rate = (n:number) => n > 0 && n < 0.0005 ? "<0.001" : fmt(n,3);
const cargo = (n?:number) => n==null ? "unknown" : rate(n);
const count = (n:number,word:string) => fmt(n,0)+" "+word+(n===1 ? "" : "s");

export function ExpansionComparison({review}:{review:(name:string,panel:"ledger"|"resources")=>void}) {
  const {data} = useCompanion();
  const [open,toggle] = useState(false);
  const [choice,select] = useState("");
  const [raw,set] = useState("100");
  const tiers = useMemo(()=>expansionTiers(data),[data]);
  const tier = tiers.find(t=>t.value===choice) ?? tiers[0];
  const extra = Number(raw);
  const valid = Number.isSafeInteger(extra) && extra>0 && extra<=10000000;
  const options = useMemo(()=>open && tier && valid ? compareGrowth(data,tier.value,extra) : [],
    [open,tier,data,extra,valid]);
  if (!tier) return null;
  return <Disclosure className="w-full min-w-0 border-t border-neutral-300 py-2 text-sm"
    onToggle={e=>{if(e.target===e.currentTarget) toggle(e.currentTarget.open);}}>
    <DisclosureTitle className="cursor-pointer"><strong>Compare population growth</strong></DisclosureTitle>
    {open && <div className="grid gap-3 pt-3 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <Label>Add <Input aria-label="Additional residents" className="w-28!" type="number"
          min={1} max={10000000} step={1} value={raw} onChange={e=>set(e.target.value)}/></Label>
        <Dropdown ariaLabel="Resident tier to compare" value={tier.value} options={tiers} onChange={select}/>
      </div>
      {!valid ? <p role="alert">Enter a whole number from 1 to 10 million.</p> :
        !options.length ? <p>No island can take that increase within its population limit.</p> : <>
        <p>Choose an island to see what you’d need. Each estimate starts from your current save.</p>
        {options.map(o=>{
          const h=o.housing, setup=data.islandSetups[o.name];
          const imports=o.changes.flatMap(c=>c.additions).filter(a=>a.imported).length;
          const budgets=o.construction.map(p=>p.budget);
          const checks=o.construction.reduce((sum,c)=>sum+c.warnings.length,0);
          return <Disclosure key={JSON.stringify([o.name,tier.value,extra])} className="rounded-md bg-muted p-3">
            <DisclosureTitle className="cursor-pointer">
              <strong>{o.name}</strong> · {fmt(h.now,0)} → {fmt(h.target,0)} {tier.label}
              {setup?.hold && " · Housing on hold"}{islandPaused(setup) && " · Tasks paused"}
              <span className="block mt-1">
                {h.per ? count(h.count,"house")+" total" : "Check housing"} · {count(o.builds,"extra build")}
                {imports>0 && " · "+count(imports,"import")+" to arrange"}
                {checks>0 && " · "+count(checks,"resource check")}
                {o.short>0 && " · "+fmt(o.short,0)+" jobs unfilled"}
                {o.runs.length>0 && " · "+count(o.runs.length,"route")+" affected"}
                {o.demand.some(r=>r.bought && r.gap>1e-9) && " · Buy more"}
              </span>
              {budgets.some(b=>b.lines.length>0) && <span className="block mt-1">
                Production {budgets.some(b=>b.missing.length>0) && "(partial) "}· {fmt(budgets.reduce((n,b)=>n+b.credits,0),0)} coins to build
                {" · "}{fmt(budgets.reduce((n,b)=>n+b.upkeep,0),0)} coins/min
              </span>}
            </DisclosureTitle>
            <div className="grid gap-2 pt-3">
              {h.per>0 && <p>Allow {h.per} per regular house with basic needs met. Existing quarters count separately.
                {h.recorded!=null && " You have "+count(h.recorded,"house")+" recorded."}
                {!!h.recorded && h.now>h.recorded*h.per && " Your current population exceeds that standard estimate. Check occupancy before building."}
                {!!h.services.length && " Check access to "+h.services.join(", ")+"."}</p>}
              {!!o.demand.length && <div><b>Supply changes in t/min</b>
                {o.demand.map(r=><div key={JSON.stringify([r.island,r.good])}>
                  {r.island!==o.name && r.island+" · "}{r.good}
                  {r.more>1e-9 && " · residents use "+rate(r.more)+" more"}
                  {r.gap>1e-9 ? (r.bought ? " · buy another " : " · shortfall grows by ")+rate(r.gap) :
                    " · no extra shortfall"}
                </div>)}
              </div>}
              {o.changes.length ? <div><b>Extra work at full staffing</b>
                {o.changes.map(c=><div key={c.name}>{c.name} · {c.additions.map(a=>a.imported ?
                  a.building+" (+"+rate(a.extra)+" t/min)" : fmt(a.extra,0)+" × "+a.building).join(", ")}</div>)}
              </div> : <p>Your build list stays the same.</p>}
              {!!o.labour.length && <div><b>Staffing after growth</b>
                {o.labour.map(w=><div key={JSON.stringify([w.members,w.tier])}>
                  {w.members.join(" + ")} · {POP[w.tier]?.lbl ?? w.tier} · {count(w.jobs,"new job")}, {fmt(Math.max(0,w.available),0)} available
                </div>)}
                <p>These figures allow for existing jobs. Set aside workers for any buildings already on your list.</p>
              </div>}
              <Construction option={o} review={name=>review(name,"resources")}/>
              {!!o.runs.length && <Freight option={o}/>}
              <div><Button variant="outline" onClick={()=>review(o.name,"ledger")}>Review {o.name} ledger</Button></div>
            </div>
          </Disclosure>;
        })}
      </>}
    </div>}
  </Disclosure>;
}

function Freight({option:o}:{option:GrowthOption}) {
  const {data}=useCompanion();
  const [raw,set]=useState("");
  const [type,select]=useState("Schooner");
  const price=GAME_CONTENT.anno1800.shipUpkeep![type];
  const time=lapMinutes(raw);
  const valid=time && time<=10000;
  const before=fleetEstimate(data,o.before,valid ? raw : "",type);
  const after=fleetEstimate(data,o.after,valid ? raw : "",type);
  return <div><b>Existing routes in t/min</b>
    {o.runs.map(r=><div key={JSON.stringify([r.from,r.to])}>{r.from} → {r.to} · {r.goods.map(g=>
      g.good+" "+cargo(g.was)+" → "+cargo(g.now)).join(", ")}</div>)}
    <div className="flex flex-wrap items-center gap-2 my-2">
      <Label>Trial round trip <Input aria-label={"Trial round trip for "+o.name} className="w-24!"
        placeholder="min or m:ss" value={raw} onChange={e=>set(e.target.value)}/></Label>
      <Dropdown ariaLabel={"Extra ship for "+o.name} value={type} onChange={select}
        options={["Schooner","Clipper","Cargo Ship"].map(value=>({value,label:value}))}/>
    </div>
    {raw && !valid ? <p>Enter a trip time up to 10,000 minutes.</p> :
      before==null || after==null ? <p>{valid ? "Check missing cargo rates and ship types in Ships." :
        "Enter a round trip to estimate extra ships."}</p> :
      <p>Extra ships across the fleet · {before} now → {after} after growth.
        {" "}Upkeep for those ships · {fmt(before*price,0)} → {fmt(after*price,0)} gold/min.</p>}
    <p>Recorded times take priority. The trial time applies to all other ships, including idle ships. Imports without a route are excluded.</p>
  </div>;
}

function Construction({option,review}:{option:GrowthOption;review:(name:string)=>void}) {
  const {addQuest}=useCompanion();
  const [selected,setSelected]=useState<string[]>([]);
  const [added,setAdded]=useState(0);
  const plans=option.construction;
  const tasks=plans.flatMap(p=>p.tasks);
  const chosen=tasks.filter(t=>!t.existing && selected.includes(t.text));
  if (!tasks.length && !plans.some(p=>p.missing.length)) return null;

  return <section className="grid gap-2 border-t border-neutral-300 pt-2">
    <strong>Construction shopping list</strong>
    {plans.map(p=><div key={p.name} className="grid gap-1">
      <b>{p.name}</b>
      <ProductionCost budget={p.budget}/>
      {p.resources.length>0 && <div>{p.resources.join(" · ")}</div>}
      {p.warnings.map(w=><div key={w}>{w}</div>)}
      {p.warnings.length>0 && <div><Button variant="outline" onClick={()=>review(p.name)}>Check fertilities and deposits</Button></div>}
      {p.materials.map(m=><Material key={m.good} island={p.name} {...m}/>)}
      {p.missing.length>0 && <div>Excluded from totals · {p.missing.join(", ")}. Check quantities in game.</div>}
    </div>)}
    {plans.some(p=>p.materials.length>0) &&
      <p>Allow for new homes and upgrades. If stock is unknown, enter what’s free after reserves, commitments and trader loads. Trial amounts stay here.</p>}
    {tasks.length>0 && <Disclosure>
      <DisclosureTitle className="cursor-pointer">Choose tasks for this expansion</DisclosureTitle>
      <div className="grid gap-2 pt-2">
        {tasks.map(t=>t.existing ? <div key={t.text}>Already open · {t.existing}</div> :
          <Label className="flex items-center gap-2" key={t.text}>
            <Checkbox aria-label={t.text} checked={selected.includes(t.text)}
              onCheckedChange={on=>{
                setAdded(0);
                setSelected(prev=>on ? [...prev,t.text] : prev.filter(x=>x!==t.text));
              }}/>
            {t.text}
          </Label>)}
        <div><Button disabled={!chosen.length} variant="primary" onClick={()=>{
          for (const t of chosen) addQuest(t.text,t.note);
          setAdded(chosen.length);
          setSelected([]);
        }}>Add selected tasks ({chosen.length})</Button></div>
        {added>0 && <p role="status">Added {count(added,"task")}. Population and buildings are unchanged.</p>}
      </div>
    </Disclosure>}
  </section>;
}

function Material({island,good,required,available}:{island:string;good:string;required:number;available?:number}) {
  const [trial,set]=useState("");
  const free=available ?? (trial && Number.isSafeInteger(+trial) && +trial>=0 ? +trial : undefined);
  return <div className="flex flex-wrap items-center gap-2">
    <span>{good} · {fmt(required,0)} t needed</span>
    {available==null ? <Label>Free stock <Input type="number" min={0} step={1} value={trial}
      placeholder="Unknown" aria-label={island+" free "+good} className="w-24!" onChange={e=>set(e.target.value)}/> t</Label> :
      <span>{fmt(available,0)} t free</span>}
    {free==null ? trial && <span role="alert">Enter whole tonnes from zero up.</span> :
      free>=required ? <span>Covered by stock</span> : <strong>Make or ship {fmt(required-free,0)} t more</strong>}
  </div>;
}
