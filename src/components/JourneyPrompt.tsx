import { useState } from "react";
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

export function JourneyPrompt({ board }: { board: RouteBoard }) {
  const { setShip } = useCompanion();
  const pending = board.legs.flatMap(({ from, to, ships }) =>
    ships.filter(s => !s.rt && s.goods.length).map(ship => ({
      from, to, ship, key: JSON.stringify([from, to, ship.name, ship.idx]),
    })));
  if (!pending.length) return null;
  return <details className="card mb-3 p-3 text-sm" aria-label="Journey times">
    <summary className="cursor-pointer font-semibold">
      ⏱ Record round trips after two drop-offs · {pending.length} {pending.length === 1 ? "ship" : "ships"} waiting
    </summary>
    <p>At the destination, open Storage → one cargo good → Trade Routes.
      Find two consecutive deliveries by the same ship. Read both ages together in minutes or m:ss.
      If the ship skipped a delivery, wait for another pair.</p>
    {pending.map(({from,to,ship,key}) => <div key={key} className="border-t border-border py-2">
      <b>{ship.name}</b> · {from} → {to}
      <div className="muted">Check {ship.goods.join(" or ")} at {to}</div>
      <JourneyTime name={ship.name} save={rt => setShip(ship.idx, { rt })} />
    </div>)}
  </details>;
}

function JourneyTime({ name, save }: { name: string; save: (rt: number) => void }) {
  const [older, setOlder] = useState("");
  const [latest, setLatest] = useState("");
  const a = age(older), b = age(latest);
  const minutes = a != null && b != null ? Math.round((a - b) * 60000) / 60000 : 0;
  const valid = minutes > 0 && minutes <= 10000;
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    <label>Previous drop <Input className="w-24!" aria-label={name+" previous drop"} placeholder="12:30"
      value={older} onChange={e => setOlder(e.target.value)} /></label>
    <label>Latest drop <Input className="w-24!" aria-label={name+" latest drop"} placeholder="2:00"
      value={latest} onChange={e => setLatest(e.target.value)} /></label>
    <span>ago</span>
    <Button variant="outline" disabled={!valid} onClick={() => save(minutes)}>
      {valid ? "Save "+fmt(minutes, 2)+" min" : "Save round trip"}
    </Button>
    {!valid && older.trim() && latest.trim() && <small role="alert">
      Enter ages in minutes or m:ss. The previous drop must be further back.
    </small>}
  </div>;
}
