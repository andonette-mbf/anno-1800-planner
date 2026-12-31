"use client";
import { MapOrders, MapPickups } from "./MapPickups";
import { useEffect, useState } from "react";
import { GAME_CONTENT } from "@/lib/games";
import { circuitKey, lapStops, sites, trader, traders, type ChartLap } from "@/lib/seedChart";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Segmented } from "./ui/Segmented";
import { Input } from "./ui/input";
import Dropdown from "./ui/Dropdown";
import css from "./SeedChart.module.css";

// Local coordinates around the centre of each site on the Old World map.
const coast: Record<string,string> = {
 M8R:"-80,-10 -55,-42 -26,-44 -8,-96 29,-89 70,-20 67,12 28,51 -17,101 -38,84 -32,50",
 M7:"-90,-61 -35,-85 46,-58 98,23 57,33 44,54 29,46 -9,95 -91,49 -55,8 -57,-29",
 L5R:"-103,-2 -73,-39 -91,-69 -53,-74 33,-113 74,-83 66,-33 103,8 50,78 -4,64 -48,115 -87,82",
 L1:"-127,-10 -91,-41 -87,-77 -20,-82 27,-94 92,-12 59,68 72,100 21,84 -45,42 -99,65",
 L12R:"-116,-49 -85,-56 -39,-22 -8,-80 32,-87 107,-39 97,4 118,38 43,73 22,112 -21,80 -95,54",
 L13:"-113,-7 -65,-67 10,-98 78,-70 95,-29 77,12 95,49 31,110 -30,80 -84,92 -119,49",
 L7R:"-75,61 -29,5 0,-72 -25,-100 -5,-152 65,-116 87,-67 140,-9 134,34 73,39 42,106 -15,117",
 L6:"-103,40 -66,-45 -55,-110 8,-133 56,-89 52,-62 121,-53 155,31 106,64 74,42 31,73 -26,65",
 L14:"-110,-40 -75,-24 -49,-107 -13,-144 42,-78 66,-45 44,14 55,93 9,133 -62,76 -111,20",
 CIR:"-116,-47 -61,-92 -21,-84 -22,-139 29,-123 66,-77 53,-33 100,16 69,20 75,74 25,148 -4,131 -12,64 -49,11",
 M1:"-95,20 -60,-42 15,-66 74,-55 91,23 45,10 15,63 -35,87 -63,21",
 M4:"-106,15 -84,-21 -50,-30 -29,-86 8,-49 68,-58 108,-31 95,-6 41,9 15,77 -36,89",
 M6:"-111,-17 -65,-56 -4,-28 48,-78 97,-39 72,-5 102,23 46,77 -15,59 -51,17",
 M9R:"-101,35 -86,-29 -36,-81 11,-18 51,-58 82,-9 54,66 71,99 14,86 -42,97",
};
const clock=(m:number)=>Math.floor(Math.round(m*60)/60)+":"+String(Math.round(m*60)%60).padStart(2,"0");
const hulls=Object.keys(GAME_CONTENT.anno1800.shipHolds!).map(value=>({value,label:value}));

const forbidden=(name:string)=>!name || name in Object.prototype || /[\x00-\x1f]/.test(name) ||
  traders.some(p=>p.name.toLowerCase()===name.toLowerCase());
export function SeedChart() {
  const {game,saveId}=useCompanion();
  return game==="anno1800" ? <Chart key={saveId}/> : <p>Switch to Anno 1800 to use the Old World map.</p>;
}

function Chart() {
  const {data,saves,saveId,addIsland,unlinkChart,renameIsland,setIslandSetup,setIslandRegion}=useCompanion();
  const [mode,setMode]=useState<"direct"|"collection">("direct");
  const [stops,setStops]=useState<string[]>([]);
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("mode")==="collection") setMode("collection");
  },[]);
  const collecting=mode==="collection";
  const [focus,select]=useState("");
  const [start,from]=useState("");
  const [name,edit]=useState("");
  const [type,hull]=useState("Schooner");
  const [raw,write]=useState("");
  const [notice,say]=useState("");
  const mapped=new Map(data.islands.flatMap(n=>{
    const site=data.islandSetups[n]?.chart?.site;
    return site ? [[site,n] as const] : [];
  }));
  const title=(id:string)=>mapped.get(id) || trader(id)?.name || id;
  const linked=mapped.get(focus);
  const free=data.islands.filter(n=>!data.islandSetups[n]?.chart && (!data.islandRegions[n] || data.islandRegions[n]==="ow"));
  const list=data.islands.flatMap(owner=>{
    const chart=data.islandSetups[owner]?.chart;
    return chart?.laps.map(l=>({...l,owner,site:chart.site})) ?? [];
  });
  function pick(id:string) {
    select(id); edit(mapped.get(id) || ""); write(""); say("");
    if (!start && mapped.has(id)) from(id);
  }
  function reset() {
    setStops([]);from("");pick("");
  }
  function append(id:string) {
    if (!stops.length && trader(id)) return say("Start with one of your islands.");
    if (stops.includes(id)) return say(id===stops[0] ? "The return to stop 1 is included." : "That port is already on the run.");
    setStops([...stops,id]);
  }
  function clickPort(id:string) {
    pick(id);
    if (collecting) {
      if (mapped.has(id) || trader(id)) append(id);
      else say("Link this island to add it to the run.");
    }
  }
  function connect(n:string) {
    const existing=data.islands.find(i=>i.toLowerCase()===n.toLowerCase());
    if (forbidden(n) || (existing && existing!==linked && !free.includes(existing))) {
      say("Choose a unique Old World island name."); return;
    }
    if (linked && existing && existing!==linked) {say("That name already belongs to another island.");return}
    if (linked) renameIsland(linked,n);
    else {
      if (!existing) addIsland(n,[],"ow");
      else if (!data.islandRegions[existing]) setIslandRegion(existing,"ow");
      setIslandSetup(existing || n,{chart:{site:focus,laps:[]}});
    }
    edit(linked?n:existing || n);
    if (!start) from(focus);
    if (collecting) append(focus);
    say("Island saved.");
  }
  const target=focus!==start && (linked || trader(focus)) ? focus : "";
  const path=collecting ? stops : [start,target].filter(Boolean);
  const ready=path.length>=2;
  const key=circuitKey(path);
  function extendTrip() {
    setStops(path);
    setMode("collection");
    say("Click the next island or choose a stop from the list.");
  }
  const nextStops=[...mapped.keys(),...traders.map(p=>p.id)].filter(id=>!path.includes(id));
  const current=ready ? list.find(l=>l.type===type && circuitKey(lapStops(l.site,l))===key) : undefined;
  const describe=(ids:string[])=>ids.length>2 ? [...ids,ids[0]].map(title).join(" → ") : ids.map(title).join(" ↔ ");
  function record(owner:string,lap:ChartLap,remove=false) {
    const chart=data.islandSetups[owner].chart!;
    const route=circuitKey(lapStops(chart.site,lap));
    const laps=chart.laps.filter(l=>circuitKey(lapStops(chart.site,l))!==route || l.type!==lap.type);
    if (!remove) laps.push({to:lap.to,type:lap.type,minutes:lap.minutes,...(lap.via?.length && {via:lap.via})});
    setIslandSetup(owner,{chart:{site:chart.site,laps}});
    write(""); say(remove?"Route removed.":lap.minutes?"Round trip saved.":"Route saved without a time. Add a full lap when you know it.");
  }
  const minutes=lapMinutes(raw);
  const invalidLap=!!raw.trim() && (!minutes || minutes<1/60 || minutes>1440);
  function save() {
    if (invalidLap) return say("Enter a time from 0:01 to 1440:00.");
    const owner=current?.owner || mapped.get(path[0]);
    if (!ready || !owner) return;
    if(!minutes && current) return say("This route is already saved.");
    const route=current ?? {to:path[path.length-1],via:path.slice(1,-1)};
    record(owner,{to:route.to,via:route.via,type,minutes:minutes ? Math.round(minutes*60)/60 : undefined});
  }
  return <section className={css.chart}>
    <header><div><small>OLD WORLD　·　19399145</small><h1>Island map &amp; timings</h1></div>
      <span>Save · <b>{saves.find(s=>s.id===saveId)?.name}</b></span></header>
    <div className={css.modes}>
      <Segmented<"direct"|"collection"> value={mode} aria-label="Route type"
        options={[{value:"direct",label:"Round trip"},{value:"collection",label:"Collection run"}]}
        onPick={v=>{
          if(v===mode) return;
          if(v==="collection" && path.length) extendTrip();
          else {reset();setMode(v)}
        }}/>
      {!collecting && ready && <Button variant="primary" onClick={extendTrip}>+ Add third stop</Button>}
      {collecting && <span>Click ports in sailing order. Return to stop 1 is automatic.</span>}
    </div>
    <MapOrders/>
    <div className={css.grid}>
      <svg viewBox="140 0 1680 1640" aria-label="Old World island map">
        <defs>
          <pattern id="nautical" width="110" height="110" patternUnits="userSpaceOnUse">
            <path d="M0 110V0H110" fill="none" stroke="#ffffff13" strokeWidth="3"/>
          </pattern>
        </defs>
        <path d="M980 8 1810 838 980 1630 150 838Z" fill="url(#nautical)" stroke="#a4d3cb69" strokeWidth="4"/>
        {path.length>=2 && <polyline points={[...path,...(collecting?[path[0]]:[])].map(id=>sites[id as keyof typeof sites].join(",")).join(" ")}
          fill="none" stroke="white" strokeDasharray="15 11" strokeWidth="7" pointerEvents="none"/>}
        {Object.entries(sites).map(([id,[x,y]])=>{
          const label=({archie:"Blake",eli:"Eli",kahina:"Kahina"} as Record<string,string>)[id] || title(id);
          return <g key={id} transform={`translate(${x} ${y})`} tabIndex={0} role="button" aria-label={title(id)}
            aria-pressed={focus===id} onClick={()=>clickPort(id)} onKeyDown={e=>{if (e.key==="Enter" || e.key===" ") { e.preventDefault(); clickPort(id); }}}>
            <title>{title(id)}</title>
            <circle r="79" fill="transparent" stroke={focus===id?"white":id===start?"#ffce62":"transparent"} strokeWidth="9"/>
            <polygon points={coast[id] || "-52,-6 -24,-45 11,-41 51,-16 27,27 -7,49 -36,29"}
              stroke="#f1daa1" strokeWidth="7" fill={trader(id)?"#925530":mapped.has(id)?"#289984":"#a99769"}/>
            <text y="12" textAnchor="middle">{label.length>10?label.slice(0,9)+"…":label}</text>
            {collecting && path.includes(id) && <g className={css.number} transform="translate(0 -58)">
              <circle r="31" fill="#ffda83"/><text y="13" textAnchor="middle">{path.indexOf(id)+1}</text>
            </g>}
          </g>;
        })}
      </svg>
      <aside>
        {collecting && <>
          <h2>Collection run</h2>
          {stops.length ? <ol>{stops.map(id=><li key={id}>{title(id)}</li>)}</ol> : <p>Start by clicking your first island.</p>}
          {!!stops.length && <>
            <div>↩ Return to {title(stops[0])}</div>
            {!!nextStops.length && <Dropdown ariaLabel="Add next stop" value="" onChange={id=>{if(id)clickPort(id)}}
              options={[{value:"",label:"+ Add stop "+(stops.length+1)},...nextStops.map(value=>({value,label:title(value)}))]}/>}
            <small>For an unlinked island, click its coastline and choose its name.</small>
            <Button variant="outline" onClick={()=>{setStops(stops.slice(0,-1));pick("")}}>Undo last stop</Button>
            <Button variant="ghost" onClick={reset}>Clear run</Button>
          </>}
        </>}
        {(!collecting || (focus && !linked && !trader(focus))) && <>
        <h2>{focus ? title(focus) : "Choose an island"}</h2>
        {!focus && <p>Click a coastline to link an existing island or record a new one. Choose a second port to time a trip.</p>}
        {linked && <small>Linked and saved in {saves.find(s=>s.id===saveId)?.name}.</small>}
        {focus && !trader(focus) && <>
          {!linked && !!free.length && <Dropdown ariaLabel="Link existing island" value=""
            options={[{value:"",label:"Link existing island"},...free.map(value=>({value,label:value}))]}
            onChange={n=>{if(n)connect(n)}}/>}
          <form onSubmit={e=>{e.preventDefault();connect(name.trim())}}>
            <label>{linked?"Planner island name":"Or add a settled island"}<Input aria-label="Island name" value={name}
              placeholder="Island name" onChange={e=>edit(e.target.value)}/></label>
            <Button variant="outline" disabled={!name.trim() || name.trim()===linked}>{linked?"Rename island":"Add to planner"}</Button>
          </form>
          {linked && <Button variant="ghost" onClick={()=>{
            if (list.some(l=>lapStops(l.site,l).includes(focus)) &&
                !window.confirm("Remove this map pin and its saved timings? The island stays in your planner.")) return;
            unlinkChart(linked); if(start===focus)from(""); pick(""); say("Island unlinked.");
          }}>Unlink from map</Button>}
        </>}
        </>}
        <div role="status" aria-live="polite">{notice}</div>
        <hr/>
        {!collecting && <>
        <h2>Round trip</h2>
        <Dropdown ariaLabel="Departure island" value={start}
          options={[{value:"",label:"Choose departure"},...[...mapped].map(([value,label])=>({value,label}))]}
          onChange={id=>{from(id); write("");say("")}}/>
        </>}
        {ready ? <form onSubmit={e=>{e.preventDefault();save()}}>
          {!collecting && <b>{describe(path)}</b>}
          <Dropdown ariaLabel="Ship type" value={type} options={hulls} onChange={v=>{hull(v);write("");say("")}}/>
          <label>Full lap including loading (m:ss, optional)
            <Input aria-label="Full lap" placeholder={current?.minutes?clock(current.minutes):"4:30"} value={raw} onChange={e=>write(e.target.value)}/>
          </label>
          {current && !raw.trim() ? <b>{current.minutes?"Saved lap · "+clock(current.minutes):"Route saved · awaiting timing"}</b> :
            <Button variant="primary">{!raw.trim()?"Save route":current?.minutes?"Update timing":"Save timing"}</Button>}
          <small>Saves the stops and ship type.{collecting?" Use Create route below for cargo and ship assignments.":" Choose Add third stop above the map for a collection run."}</small>
        </form> : <p>{collecting?"Choose at least two different ports.":start?"Select another mapped island or trader on the chart.":"Link your departure island first."}</p>}
        {collecting && ready && <MapPickups stops={path} title={title} type={type} invalidLap={invalidLap} onCreate={()=>{
          if (raw.trim()) save();
          reset(); window.scrollTo(0,0);
        }}/>}
        <small>{collecting?"One full lap for this ship type and stop order. The optimiser uses it on matching routes. Saving a time does not assign a ship.":"The fleet optimiser uses this ship type’s time in either direction."} Individual ship measurements take priority.</small>
      </aside>
    </div>
    <h2>Saved round trips ({list.length})</h2>
    {list.map(l=><div className={css.row} key={JSON.stringify([l.site,l.via,l.to,l.type])}>
      <Button variant="outline" onClick={()=>{setMode(l.via?.length?"collection":"direct");setStops(lapStops(l.site,l));pick(l.to);from(l.site);hull(l.type);write(l.minutes?clock(l.minutes):"");window.scrollTo(0,0)}}>
        {describe(lapStops(l.site,l))} · {l.type} · {l.minutes?clock(l.minutes):"Add timing"}</Button>
      <Button variant="ghost" onClick={()=>record(l.owner,l,true)}>Remove</Button>
    </div>)}
    <small>Approximate coastlines from your Old World screenshot · build 365 · Save untimed routes</small>
  </section>;
}
