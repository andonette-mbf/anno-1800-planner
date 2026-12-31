import { useState } from "react";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { timingGroups } from "@/lib/journey";

type Reminder = ReturnType<typeof timingGroups>[number];

export function TimingReminders({ groups }: { groups: Reminder[] }) {
  const { saveId } = useCompanion();
  if (!groups.length) return null;
  return <section aria-label="Route timing reminders" className="my-3 grid gap-2">
    <strong>Time a route · {groups.length} waiting</strong>
    <p className="text-sm">Time one full lap, including queues, loading and sales. One time covers every ship of the same type on this circuit.</p>
    {groups.map(group => <TimingRow key={JSON.stringify([saveId, group.key])} group={group}/>)}
  </section>;
}

function TimingRow({group}: {group: Reminder}) {
  const {setShip} = useCompanion();
  const [value, change] = useState("");
  const minutes = lapMinutes(value);
  const title = [group.ship.type || group.ship.name, group.stops.join(" → ")].join(" · ");
  return <form className="flex flex-wrap items-center gap-2 border-t border-border py-2"
    onSubmit={event => {
      event.preventDefault();
      if (minutes) setShip(group.ship.idx, {rt: minutes});
    }}>
    <div className="min-w-0 flex-1 basis-64">
      <strong>{title}</strong>
      <div className="text-sm">{group.names.join(", ")} · {group.goods.join(", ")}</div>
    </div>
    <Input className="w-24!" placeholder="m:ss" aria-label={"Full lap for " + title}
      value={value} onChange={e=>change(e.target.value)}/>
    <Button type="submit" variant="outline" disabled={!minutes}>Save time</Button>
  </form>;
}
