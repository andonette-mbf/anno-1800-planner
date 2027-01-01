import { Label } from "./ui/label";
import { DisclosurePanel, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { timingGroups } from "@/lib/journey";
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

export const pendingJourneys = timingGroups;

export function JourneyPrompt({ board,ledgers }: { board: RouteBoard; ledgers:Ledgers }) {
  const { setShip } = useCompanion();
  const pending = pendingJourneys(board,ledgers);
  if (!pending.length) return null;
  return <DisclosurePanel aria-label="Journey times">
    <DisclosureTitle className="cursor-pointer font-semibold">
      ⏱ Record round trips after two drop-offs · {pending.length} {pending.length === 1 ? "route" : "routes"} waiting
    </DisclosureTitle>
    <p>Open Storage → one cargo good → Trade Routes.
      Use two or three consecutive drop-offs or pickups by the same ship at the same port. Read all ages together in minutes or m:ss.
      If the ship skipped a delivery, wait for another pair.</p>
    {pending.map(({stops,to,ship,names,checkGoods,key}) => <div key={key} className="border-t border-border py-2">
      <b>{ship.type} · {names.join(", ")}</b> · {stops.join(" → ")}
      <div className="muted">Check {checkGoods.join(" or ")} on {ship.name} at {to}. One time covers matching ships.</div>
      <JourneyTime name={ship.name} save={(rt,laps) => setShip(ship.idx, { rt,laps })} />
    </div>)}
  </DisclosurePanel>;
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
    <Label>Oldest (optional) <Input className="w-24!" aria-label={name+" oldest drop"} placeholder="22:30"
      value={oldest} onChange={e=>setOldest(e.target.value)} /></Label>
    <Label>Previous drop <Input className="w-24!" aria-label={name+" previous drop"} placeholder="12:30"
      value={older} onChange={e => setOlder(e.target.value)} /></Label>
    <Label>Latest drop <Input className="w-24!" aria-label={name+" latest drop"} placeholder="2:00"
      value={latest} onChange={e => setLatest(e.target.value)} /></Label>
    <span>ago</span>
    <Button variant="outline" disabled={!valid} onClick={() => save(minutes,laps)}>
      {valid ? "Save "+fmt(minutes, 2)+" min" : "Save round trip"}
    </Button>
    {!valid && older.trim() && latest.trim() && <small role="alert">
      Enter ages in minutes or m:ss. Use consecutive visits, oldest first.
    </small>}
  </div>;
}
