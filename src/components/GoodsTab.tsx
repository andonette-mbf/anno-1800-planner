import { AirServices } from "./AirServices";
import { portNames, salePorts } from "@/lib/traderStops";
import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fmt, POP, REGIONS } from "@/lib/data";
import { byUnlock, goodsOverview, inputUses, policies, residentRegions } from "@/lib/goodsOverview";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { CollectionReview } from "./CollectionReview";
import { collectionReview } from "@/lib/collectionReview";
import { CollectionEditor } from "./CollectionEditor";
import { CollectionRoutes } from "./CollectionRoutes";
import { GoodIcon, hasGoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";


const options = (values: string[]) => values.map(value=>({value,label:value}));
const actions = [{value:"",label:"Undecided"}, ...options(policies)];
const traders = salePorts.map(p=>({
    value:"trader:"+p.id, label:portNames[p.id] ? portNames[p.id]+" · "+p.name :
    p.name+" · "+(p.region==="ct" ? "Cape Trelawney" : p.region==="ar" ? "The Arctic" : "Enbesa"),
}));
const categories = ["Need","Want","Lifestyle","Construction","Input"];
const filters = ["All goods","Surplus","Shortage","Unbuilt",...categories];
const amount = (n:number) => Math.abs(n)<1e-9 ? "0" : Math.abs(n)<0.0005 ? "<0.001" : fmt(Math.abs(n),3);
function Balance({value}:{value:number}) {
  const sign = value>1e-9 ? "+" : value< -1e-9 ? "−" : "";
  return <strong className={sign==="+" ? "goods-positive" : sign ? "goods-negative" : "goods-dim"}>{sign}{amount(value)}</strong>;
}

function InputUses({uses}:{uses:ReturnType<typeof inputUses>}) {
  return <>
    {[true,false].map(now=>{
      const rows=uses.outputs.filter(g=>g.unlocked===now);
      return rows.length ? <div key={String(now)} className="mt-2">
        <div className="text-xs font-semibold text-muted-foreground">{now?"Unlocked":"Future uses"}</div>
        {rows.map(g=><div key={g.name} className="mt-1">
          <div className="flex flex-wrap items-center gap-1">
            <GoodIcon name={g.name} size={18}/><b>{g.name}</b>
            {!now && g.milestone!=="Milestone unknown" && <span className="ml-auto text-xs text-muted-foreground">{g.milestone}</span>}
          </div>
          {!!g.next.length && <div className="pl-5 text-xs text-muted-foreground">
            → {g.next.map(n=>n.name+(now && !n.unlocked?" (later)":"")).join(", ")}
          </div>}
        </div>)}
      </div> : null;
    })}
    {!!uses.silos.length && <div className="mt-2">
      <div className="text-xs font-semibold text-muted-foreground">Optional silo feed</div>
      {uses.silos.join(", ")}
    </div>}
  </>;
}

function UseBadge({good, use, names, active, setActive, inputs}:{
  inputs?:ReturnType<typeof inputUses>;
  good:string; use:string; names:string[];
  active:string; setActive:React.Dispatch<React.SetStateAction<string>>;
}) {
  const label = good + " · " + use;
  const setOpen = (open:boolean) => setActive(current=>open ? label : current===label ? "" : current);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const show = () => { cancel(); setOpen(true); };
  const leave = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") {
      cancel();
      timer.current = window.setTimeout(() => setOpen(false), 120);
    }
  };
  return <Popover open={active===label} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button data-use={use} aria-label={label + " for " + names.join(", ")}
        onPointerEnter={e=>{ if (e.pointerType === "mouse") show(); }}
        onPointerLeave={leave}
        onFocus={e=>{ if (e.currentTarget.matches(":focus-visible")) show(); }}>
        {use}
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" sideOffset={6} collisionPadding={10} aria-label={label}
      className={inputs ? "w-80 max-w-[90vw] overflow-y-auto px-3 py-2 text-sm" : "w-fit max-w-64 px-3 py-2 text-sm"}
      style={inputs ? {maxHeight:"min(65vh, var(--radix-popover-content-available-height))"} : undefined}
      onOpenAutoFocus={e=>e.preventDefault()} onCloseAutoFocus={e=>e.preventDefault()}
      onPointerEnter={cancel} onPointerLeave={leave}>
      <strong>{label}</strong>
      {inputs ? <InputUses uses={inputs}/> : Object.entries(REGIONS).map(([id,region])=>{
        const local = names.filter(name=>residentRegions.get(name)===Number(id));
        return local.length ? <div key={region} className="mt-2">
          <div className="text-xs font-semibold text-muted-foreground">{region}</div>
          {local.join(", ")}
        </div> : null;
      })}
    </PopoverContent>
  </Popover>;
}

export function GoodsTab({ledgers,destination}:{ledgers: Record<string,LedgerRow[]>; destination?:string}) {
  const [routes,showRoutes] = useState(destination==="goods-collections");
  useLayoutEffect(()=>{
    if (destination) showRoutes(destination==="goods-collections");
  },[destination]);
  const [sort,setSort] = useState("A–Z");
  useEffect(()=>{
    try { if (localStorage.getItem("anno_goods_sort")==="Unlock order") setSort("Unlock order"); } catch {}
  },[]);
  const {data,setGoodsPlan} = useCompanion();
  const [badge,setBadge] = useState("");
  const [locked,showLocked] = useState(false);
  const [search,find] = useState("");
  const [source,setSource] = useState("");
  const island=data.islands.includes(source) ? source : "";
  const [hub,setHub] = useState("*");
  const [intent,setIntent] = useState("*");
  const [filter,select] = useState(filters[0]);
  const [open,expand] = useState("");
  const goods = useMemo(()=>goodsOverview(data,ledgers),[data,ledgers]);
  const reviews = collectionReview(data,ledgers);
  const hubs = [{value:"",label:"No destination"},...data.islands.flatMap(label=>{
    const value = data.islandSetups[label]?.id;
    return value ? [{value,label}] : [];
  })];
  const destinations = [hubs[0],{group:"Neutral traders",options:traders},
    ...(hubs.length>1 ? [{group:"Island hubs",options:hubs.slice(1)}] : [])];
  const ids = new Set([...hubs,...traders].map(h=>h.value));
  const destinationOf = ({hubId,traderId}:{hubId?:string;traderId?:string})=>
    traderId ? "trader:"+traderId : hubId && ids.has(hubId) ? hubId : "";
  const selectedHub = ids.has(hub) ? hub : "*";
  const unlocked = goods.filter(g=>g.unlocked);
  const rows = (locked ? goods : unlocked).map(g=>({...g,
    visible:g.local.filter(e=>island ? e.island===island : e.made>0 || e.used>0)
  })).filter(g=>{
    if (!g.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (selectedHub!=="*" && destinationOf(g.plan)!==selectedHub) return false;
    if (intent!=="*" && (g.plan.action ?? "")!==intent) return false;
    switch(filter) {
      case "All goods": return true;
      case "Surplus": return g.visible.some(e=>e.spare>1e-9);
      case "Shortage": return g.visible.some(e=>e.spare< -1e-9);
      case "Unbuilt": return !g.built;
      default: return g.uses.includes(filter);
    }
  });
  if (sort==="Unlock order") rows.sort(byUnlock);
  if (routes) return <section className="goods-page" aria-label="Collection routes">
    <header><h1>Collection routes</h1>
      <Button variant="outline" onClick={()=>{showRoutes(false); window.scrollTo(0,0);}}>← Goods overview</Button>
    </header>
    <CollectionReview ledgers={ledgers}/>
    <CollectionEditor ledgers={ledgers}/>
    <CollectionRoutes goods={goods}/>
  </section>;
  return <section className="goods-page" aria-label="Goods overview">
    <header><h1>Goods</h1><span>{unlocked.length} unlocked · {unlocked.filter(g=>g.built).length} built</span>
      <Button variant="outline" asChild><Link href="/chart">Island map &amp; timings</Link></Button>
      <Button variant="outline" onClick={()=>{showRoutes(true); window.scrollTo(0,0);}}>Collection routes →</Button>
    </header>
    {!!reviews.length && <Button variant="primary" onClick={()=>{showRoutes(true); window.scrollTo(0,0);}}>
      Review shipping changes ({reviews.length}) · {reviews.flatMap(r=>r.changes.map(c=>c.good)).join(", ")} →
    </Button>}
    <AirServices/>
    <div className="goods-tools">
      <Input type="search" aria-label="Search goods" placeholder="Search goods" value={search} onChange={e=>find(e.target.value)}/>
      <Dropdown ariaLabel="Surplus before shipping by island" value={island} onChange={setSource}
        options={[{value:"",label:"All islands"},...options(data.islands)]}/>
      <Dropdown ariaLabel="Filter goods" value={filter} options={options(filters)} onChange={select}/>
      <Dropdown ariaLabel="Filter by intent" value={intent} options={[{value:"*",label:"All intents"},...actions]} onChange={setIntent}/>
      <Dropdown ariaLabel="Filter by destination" value={selectedHub} options={[{value:"*",label:"All destinations"},...destinations]} onChange={setHub}/>
      <Dropdown ariaLabel="Sort goods" value={sort} options={options(["A–Z","Unlock order"])} onChange={value=>{
        setSort(value);
        try { localStorage.setItem("anno_goods_sort",value); } catch {}
      }}/>
      <label><Checkbox checked={locked} onCheckedChange={v=>showLocked(v===true)}/> Show locked goods</label>
    </div>
    <p>Before shipping = local production minus local use. Select an island to plan pickups or a number to see transfers and sales. Grey icons mean no producer recorded.</p>
    <table aria-label="Goods and surplus"><thead><tr>
      <th>Good</th><th>Used for</th><th>Surplus before shipping</th><th>Surplus action</th><th>Destination</th>
    </tr></thead><tbody>
    {rows.map(({name,unlock,built,uses,tiers,gates,unlocked,automatic,plan,total,balance,local,visible})=>{
      const expanded = open===name;
      return <Fragment key={name}><tr>
        <td><div className="goods-good">
          <span className={!built ? "goods-grey" : ""} title={built ? "Built" : "No producer recorded"}>
            {hasGoodIcon(name) ? <GoodIcon name={name} size={28}/> : name[0]}
          </span>
          <div><b>{name}</b>{sort==="Unlock order" && <div className="text-xs text-muted-foreground">{unlock.label}</div>}</div>
          {!automatic && <Button variant="outline" onClick={()=>setGoodsPlan(name,{unlocked:!unlocked})}
            aria-label={(unlocked?"Undo unlock for ":"Unlock ")+name}>{unlocked?"Undo unlock":"Unlock"}</Button>}
        </div></td>
        <td><div className="goods-uses">{uses.map(u=>{
          if (u==="Input") {
            const inputs=inputUses(name,goods);
            return <UseBadge key={u} active={badge} setActive={setBadge} good={name} use={u}
              inputs={inputs} names={[...inputs.outputs.map(g=>g.name),...inputs.silos]}/>;
          }
          const names = tiers[categories.indexOf(u)];
          return names?.length ? <UseBadge active={badge} setActive={setBadge} key={u} good={name} use={u} names={names}/>
            : <span key={u} data-use={u}>{u}</span>;
        })}</div></td>
        <td><Button className="goods-local" aria-expanded={expanded} aria-label={name+" island breakdown"} onClick={()=>expand(expanded?"":name)}>
          <span>{visible.length ? visible.map(e=><span className="block" key={e.island}>
            {!island && <span className="mr-1 text-xs font-normal">{e.island}</span>}
            <Balance value={e.spare}/>
          </span>) : "—"}</span><span aria-hidden>{expanded?"▴":"▾"}</span>
        </Button></td>
        <td><Dropdown ariaLabel={name+" surplus action"} value={plan.action ?? ""} options={actions}
          onChange={action=>setGoodsPlan(name,{action})}/>
          {reviews.some(r=>r.changes.some(c=>c.good===name)) && <Button onClick={()=>{showRoutes(true); window.scrollTo(0,0);}}>Review shipping →</Button>}
        </td>
        <td>{plan.action==="Passive sale"
          ? <small>At each trading post, sell above your reserve.</small>
          : <Dropdown ariaLabel={name+" destination"} value={destinationOf(plan)}
              options={plan.action==="Sell" ? destinations : hubs}
              disabled={plan.action!=="Sell" && hubs.length===1}
              onChange={value=>setGoodsPlan(name,value.startsWith("trader:")
                ? {traderId:value.slice(7),hubId:undefined}
                : {hubId:value,traderId:undefined})}/>}</td>
      </tr>
      {expanded && <tr className="goods-detail"><td colSpan={5}>
        <b>{name} by island</b>
        {total ? <div className="goods-figures">
          <b>Island</b><b>Made</b><b>Local use</b><b>Before</b><b>After</b>
          {total.entries.map(e=>{
            const row=local.find(r=>r.island===e.island);
            return <Fragment key={e.island}>
              <span>{e.island}</span><span>{row ? amount(row.made) : "—"}</span><span>{row ? amount(row.used) : "—"}</span>
              {row ? <Balance value={row.spare}/> : <span>—</span>}
              <span><Balance value={e.net-(e.sales ?? 0)}/>
                {!!row?.incoming && <span className="block text-xs">In {amount(row.incoming)}</span>}
                {!!row?.outgoing && <span className="block text-xs">Out {amount(row.outgoing)}</span>}
                {e.sales==null ? <small>Sales unknown</small> : e.sales>0 && <span className="block text-xs">Sold {amount(e.sales)}</span>}
              </span>
            </Fragment>;
          })}
          <b>Empire</b><span/><span/><span/><Balance value={balance}/>
        </div> : <p>No supply or consumption recorded.</p>}
        {total && <p>After includes transfers and known sales.{total.sales==null && " Empire total excludes sales because some are unknown."}</p>}
        {tiers.map((names,i)=>names.length>0 && <p key={i}><b>{categories[i]}</b> · {names.join(", ")}</p>)}
        {!unlocked && !!gates.length && <p>Unlocks at {[...new Set(gates.map(([tier,n])=>n+" "+(POP[tier]?.lbl ?? tier)))].join(" or ")}</p>}
      </td></tr>}
      </Fragment>;
    })}
    </tbody></table>
    {!rows.length && <p>No matching goods. Try another filter or show locked goods.</p>}
    <p>Estimates use recorded production, trade, consumption and known sales. Storage limits and unrecorded sales can change what’s available.</p>
    <p>Actions, traders and hubs are saved plans. They leave shipments and island settings unchanged.</p>
  </section>;
}
