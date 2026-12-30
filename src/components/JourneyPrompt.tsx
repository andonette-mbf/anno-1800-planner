import { useState } from "react";
import { residentRate } from "@/lib/journey";
import type { Ledgers } from "./trackerShared";
import { fmt } from "@/lib/data";
import type { RouteBoard } from "@/lib/routes";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

// Zero is valid for a delivery that just arrived.
function age(raw: string) {
  const value = raw.trim();
  if (!/^\d+(?:\.\d+|:[0-5]?\d)?$/.test(value)) return undefined;
  return /^0+(?:\.0+|:00?)?$/.test(value) ? 0 : lapMinutes(value);
}

export function JourneyPrompt({ board,ledgers }: { board: RouteBoard; ledgers:Ledgers }) {
  const { setShip } = useCompanion();
  const pending = board.legs.flatMap(({ from, to, ships }) =>
    ships.filter(s => !s.rt && s.goods.length).flatMap(ship => {
      const stop=[...ship.via ?? [],to].find(n=>ship.goods.some(g=>residentRate(ledgers,from,n,g)>1e-9));
      if (!stop) return [];
      const goods=ship.goods.filter(g=>residentRate(ledgers,from,stop,g)>1e-9);
      return [{from,to:stop,ship,goods,key:JSON.stringify([from,stop,ship.name,ship.idx])}];
    }));
  if (!pending.length) return null;
  return <details className="card mb-3 p-3 text-sm" aria-label="Journey times">
    <summary className="cursor-pointer font-semibold">
      ⏱ Record round trips after two drop-offs · {pending.length} {pending.length === 1 ? "ship" : "ships"} waiting
    </summary>
    <p>Open Storage → one cargo good → Trade Routes.
      Use two or three consecutive drop-offs or pickups by the same ship at the same port. Read all ages together in minutes or m:ss.
      If the ship skipped a delivery, wait for another pair.</p>
    {pending.map(({from,to,ship,goods,key}) => <div key={key} className="border-t border-border py-2">
      <b>{ship.name}</b> · {from} → {to}
      <div className="muted">Check {goods.join(" or ")} at {to}</div>
      <JourneyTime name={ship.name} save={(rt,laps) => setShip(ship.idx, { rt,laps })} />
    </div>)}
  </details>;
}

function JourneyTime({ name, save }: { name: string; save: (rt: number,laps:number[]) => void }) {
  const [older, setOlder] = useState("");
  const [latest, setLatest] = useState("");
  const [oldest,setOldest]=useState("");
  const a = age(older), b = age(latest), c=age(oldest);
  const gap=(x?:number,y?:number)=>x!=null && y!=null ? Math.round((x-y)*60000)/60000 : 0;
  const laps=oldest.trim() ? [gap(c,a),gap(a,b)] : [gap(a,b)];
  const minutes=laps.reduce((s,t)=>s+t,0)/laps.length;
  const valid=laps.every(t=>t>0 && t<=10000);
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    <label>Oldest (optional) <Input className="w-24!" aria-label={name+" oldest drop"} placeholder="22:30"
      value={oldest} onChange={e=>setOldest(e.target.value)} /></label>
    <label>Previous drop <Input className="w-24!" aria-label={name+" previous drop"} placeholder="12:30"
      value={older} onChange={e => setOlder(e.target.value)} /></label>
    <label>Latest drop <Input className="w-24!" aria-label={name+" latest drop"} placeholder="2:00"
      value={latest} onChange={e => setLatest(e.target.value)} /></label>
    <span>ago</span>
    <Button variant="outline" disabled={!valid} onClick={() => save(minutes,laps)}>
      {valid ? "Save "+fmt(minutes, 2)+" min" : "Save round trip"}
    </Button>
    {!valid && older.trim() && latest.trim() && <small role="alert">
      Enter ages in minutes or m:ss. Use consecutive visits, oldest first.
    </small>}
  </div>;
}
