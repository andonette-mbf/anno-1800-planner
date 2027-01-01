"use client";

import { Panel } from "./ui/PageLayout";
import { CardTitle } from "./ui/card";
import { useState } from "react";
import { GAME_CONTENT } from "@/lib/games";
import { useCompanion, type CompanionData } from "@/lib/store";
import { lapEstimate } from "@/lib/tradeHistory";
import { mergeFleet } from "@/lib/a7sFleet";
import { Input } from "./ui/input";
import { collectionLoop, distance, lapHint, type NamedPort } from "@/lib/portMap";
import { settledLedgers } from "@/lib/settlement";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import Dropdown from "./ui/Dropdown";

const regionName = (p: NamedPort) => GAME_CONTENT.anno1800.regionLabels[p.region] || p.region;
const clock = (minutes: number) => {
  const sec = Math.round(minutes * 60);
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
};

function laps(d: CompanionData) {
  return d.ships.flatMap(ship => {
    const lap = lapEstimate(ship.observed);
    return lap ? [{ name: ship.name, route: ship.a7sRoute, ...lap }] : [];
  });
}

const landmarks: Record<string,string> = {
  moderate_c_01: "Crown Falls", colony01_c_01: "Manola",
  colony02_3rdparty10_01: "Taborime", community_island: "Community Island",
};

export function PortMap() {
  const { data, game, saveId, saves } = useCompanion();
  const [preview, setPreview] = useState<{ ports: NamedPort[]; laps: ReturnType<typeof laps> }>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function read(file: File) {
    setBusy(true);
    try {
      const { readA7sSnapshot } = await import("@/lib/a7s");
      const snapshot = await readA7sSnapshot(file);
      const ports = snapshot.islands.flatMap(i => i.port ? [{ ...i.port, name: i.name }] : []);
      // Use the same timing rules as import, without mixing the file
      // with the player's current ships, prior readings or manual times.
      const fleet = mergeFleet({ ...data, ships: [], islandLinks: [], islandItems: {} },
        snapshot.islands.map(source => ({ source, target: source.name })), snapshot);
      setPreview({ ports, laps: laps(fleet) });
      setStatus(file.name + " · " + ports.length + " of " + snapshot.islands.length + " trading posts located");
    } catch {
      setPreview(undefined);
      setStatus("Couldn’t read that file. Choose a complete Anno 1800 single-player save.");
    } finally {
      setBusy(false);
    }
  }
  const trips = preview?.laps ?? (game === "anno1800" ? laps(data) : []);
  const ports = preview?.ports ?? (game === "anno1800" ? data.islands.flatMap(name => {
    const port = data.islandSetups[name]?.port;
    return port && port.region === data.islandRegions[name] ? [{ ...port, name }] : [];
  }) : []);
  return <>
    <Panel>
      <b>{preview ? "File preview" : game === "anno1800" ? saves.find(s => s.id === saveId)?.name : "Anno 1800"}</b>
      <p>Preview a local .a7s file without changing your tracker. Import it in the planner to keep the map and add timing tasks.</p>
      <Input aria-label="Preview Anno 1800 save" type="file" accept=".a7s" disabled={busy}
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }} />
      {preview && <Button variant="outline" onClick={() => { setPreview(undefined); setStatus(""); }}>Close preview</Button>}
      <div role="status">{busy ? "Reading trading posts…" : status}</div>
    </Panel>
    {ports.length > 0 && <PortChart key={JSON.stringify([saveId, status, ports.map(p=>p.name)])}
      ports={ports} preview={!!preview} />}
    {!!trips.length && <Panel>
      <CardTitle role="heading" aria-level={3}>Measured round trips · {trips.length}</CardTitle>
      <p>Average time between calls at the same port, using up to five recent intervals per ship.</p>
      {trips.map((trip,i)=><div key={i} className="border-t border-border py-2">
        <b>{trip.name} · {clock(trip.mean)}</b> · {trip.count} {trip.count===1?"interval":"intervals"} at {trip.port}
        <div className="muted">{trip.route}</div>
      </div>)}
    </Panel>}
  </>;
}

function PortChart({ ports, preview }: { ports: NamedPort[]; preview: boolean }) {
  const { data, addQuest } = useCompanion();
  const [target, select] = useState(ports[0].name);
  const [selected, setSelected] = useState<string[]>([]);
  const [good, setGood] = useState("");
  const home = ports.find(p => p.name === target) ?? ports[0];
  const local = ports.filter(p => Number.isFinite(distance(home,p)));
  const others = local.filter(p => p.area !== home.area);
  const ledgers = preview ? {} : settledLedgers(data, "anno1800");
  const goods = [...new Set(others.flatMap(p => (ledgers[p.name] ?? [])
    .filter(row => row.net > 1e-9 && !row.traded).map(row => row.name)))].sort();
  const surplus = (p: NamedPort) => ledgers[p.name]?.find(row => row.name === good && !row.traded)?.net ?? 0;
  const picks = others.filter(p => good ? surplus(p) > 1e-9 : selected.includes(p.name));
  const loop = collectionLoop(home, picks);
  const xs = local.flatMap(p => p.island ? [p.island.x, p.island.x + p.island.size] : [p.x]);
  const ys = local.flatMap(p => p.island ? [p.island.y, p.island.y + p.island.size] : [p.y]);
  const cx = (Math.max(...xs) + Math.min(...xs))/2, cy = (Math.max(...ys) + Math.min(...ys))/2;
  const scale = Math.min(530/Math.max(1, Math.max(...xs)-Math.min(...xs)), 286/Math.max(1, Math.max(...ys)-Math.min(...ys)));
  const x = (p: {x:number}) => 300 + (p.x-cx)*scale, y = (p: {y:number}) => 175 + (cy-p.y)*scale;
  const hulls = [...new Set(ports.flatMap(p => p.passages.map(t=>t.hull)))].sort();
  const [type, setType] = useState("");
  const hull = type || home.passages[0]?.hull || hulls[0];
  const route = loop.path.map(p=>p.name).join(" → ");
  const task = "Time " + (hull ? hull + " · " : "") + route;
  const queued = data.quests.some(q => !q.done && q.t === task);
  const legs = loop.path.slice(1).map((to, i) => {
    const from = loop.path[i];
    const sample = from.passages.find(t => t.to === to.area && t.hull === hull);
    const hint = lapHint(local, from, to, hull);
    return { from, to, sample, minutes: sample?.minutes ?? (hint && hint.minutes/2) };
  });
  const missing = legs.some(l => !l.sample);
  const readings = ports.flatMap(p => p.passages.flatMap(t => {
    const dest = ports.find(q => q.area === t.to && q.seed === p.seed);
    return dest ? [{ from:p.name, ...t, destination:dest.name }] : [];
  }));
  return <>
    <Panel>
      <div className="flex flex-wrap items-center gap-3">
        <strong>Collection destination</strong>
        <Dropdown ariaLabel="Collection destination" value={home.name} onChange={v => {
          select(v); setSelected([]); setGood(""); setType("");
        }} options={ports.map(p=>({ value:p.name, label:p.name+" · "+regionName(p) }))}/>
        {hulls.length > 0 && <Dropdown ariaLabel="Ship type for timing" value={hull} onChange={setType}
          options={hulls.map(value=>({value,label:value}))}/>}
      </div>
      <p>{regionName(home)} · Seed {home.seed ?? "unknown"} · Dots mark trading posts. Boxes show island bounds.</p>
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <svg viewBox="0 0 600 350" role="img" aria-label={"Trading posts in "+regionName(home)}
          style={{width:"100%",borderRadius:10,background:"#e0edef",border:"1px solid #a7c5c6"}}>
          {Array.from({length:11},(_,i)=><path key={i} d={`M${i*60} 0v350 M0 ${i*60}h600`} stroke="#c5dcde"/>)}
          {local.map(p => p.island && <rect key={p.area} x={x(p.island)} y={y(p.island)-p.island.size*scale}
            width={p.island.size*scale} height={p.island.size*scale} rx="5"
            stroke="#889c70" fill="#c4d4a9" fillOpacity=".6"/>)}
          {!!picks.length && <polyline points={loop.path.map(p=>x(p)+","+y(p)).join(" ")}
            fill="none" stroke="#19636a" strokeWidth="3" strokeDasharray="8 5"/>}
          {local.map((p,i)=><g key={p.area} transform={`translate(${x(p)} ${y(p)})`}>
            <title>{p.name}</title>
            <circle r="16" fill={p===home ? "#944323" : picks.includes(p) ? "#135861" : "#5e7277"} stroke="white" strokeWidth="2"/>
            <text textAnchor="middle" y="6" fontSize="17" fontWeight="600" fill="white">{i+1}</text>
          </g>)}
        </svg>
        <div>
          {goods.length > 0 && <Dropdown ariaLabel="Collect spare goods" value={good} onChange={setGood}
            options={[{value:"",label:"Choose pickups manually"}, ...goods.map(value=>({value,label:"Collect spare "+value}))]}/>}
          {local.map((p,i)=><div key={p.area} className="my-2 flex items-center gap-2">
            {p!==home && !good && <Checkbox aria-label={"Collect from "+p.name} checked={picks.includes(p)}
              onCheckedChange={on=>setSelected(on ? [...selected,p.name] : selected.filter(n=>n!==p.name))}/>}
            <span><b>{i+1} · {p.name}</b>{p===home ? " · Home" : good && surplus(p)>0 ? " · "+surplus(p).toFixed(2)+" t/min" : ""}
              <small className="muted block">{p.x}, {p.y}</small></span>
          </div>)}
        </div>
      </div>
      {!picks.length ? <p>{others.length ? "Select pickup ports to compare a collection loop with separate trips." :
        "Only one mapped port in this region. Choose another destination to compare pickups."}</p> : <>
        <h3>{route}</h3>
        <p>{loop.approximate ? "Suggested loop" : "Shortest straight-line loop"} · {Math.round(loop.length)} map units
          {picks.length>1 && " vs "+Math.round(loop.separate)+" on separate trips"}</p>
        {legs.map(l=><div key={l.from.area}>{l.from.name} → {l.to.name} · {l.minutes ?
          clock(l.minutes)+(l.sample ? " observed" : " estimated") : "Timing needed"}</div>)}
        {legs.every(l=>l.minutes) && <p><b>{missing ? "Estimated" : "Observed legs combined"} · {clock(legs.reduce((s,l)=>s+l.minutes!,0))} per loop</b></p>}
        {!preview && missing && <Button variant="outline" disabled={queued} onClick={() => addQuest(task,
          "Check two consecutive arrivals of the same ship at "+home.name+" in Storage → Trade Routes. Include loading and unloading.")}>
          {queued ? "Timing task added" : "Add timing task"}</Button>}
      </>}
      <p className="muted">This compares distances within one region. Lines ignore coastlines and wind. Estimated times scale a two-way trip by the same ship type in this region. Check capacity before combining loads.</p>
    </Panel>
    <Panel>
      <CardTitle role="heading" aria-level={3}>Island matches · {ports.filter(p=>p.island).length} of {ports.length}</CardTitle>
      <p>Each island is identified by region, template and map position. A custom name can replace the original town name in the save.</p>
      {ports.map(p => {
        const file = p.island?.file;
        const alias = !preview && data.islandItems[p.name]?.a7sSource?.[0];
        return <div className="border-t border-border py-2 grid gap-1 sm:grid-cols-2" key={p.area}>
          <div><b>{p.name}</b>{alias && alias!==p.name && " · In game " + alias}
            <small className="muted block">{regionName(p)} · Area {p.area}</small></div>
          {p.island && file ? <div>{landmarks[file] || file}
            <small className="muted block">{landmarks[file] && file+" · "}Origin {p.island.x}, {p.island.y}</small>
          </div> : <div>Trading post only · no unique template</div>}
        </div>;
      })}
    </Panel>
    <Panel>
      <CardTitle role="heading" aria-level={3}>Observed journeys · {readings.length}</CardTitle>
      <p>Minutes and seconds between completed trades, including delays. Only calls in order on a complete circuit count.</p>
      {readings.map((r,i)=><div className="border-t border-border py-2" key={i}>
        <b>{r.from} → {r.destination}</b> · {r.hull} · {clock(r.minutes)} · {r.count} {r.count===1?"trip":"trips"}
      </div>)}
      {!readings.length && <p>There are too few matching port calls. An existing route may still have a measured round trip.</p>}
    </Panel>
  </>;
}
