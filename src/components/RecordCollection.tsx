import { useState } from "react";
import { useCompanion } from "@/lib/store";
import { availableCarrier } from "@/lib/shipping";
import { GAME_CONTENT } from "@/lib/games";
import { hubGoods } from "@/lib/distribution";
import { salePorts } from "@/lib/traderStops";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

const blank = { from: "", good: "", tons: "50" };
const options = (values: string[]) => values.map(value => ({ value, label: value }));

export function RecordCollection({ report }: { report: (message: string) => void }) {
  const { data, setShip } = useCompanion();
  const [rows, change] = useState([blank, blank]);
  const [hub, deliver] = useState("");
  const [ship, assign] = useState("");
  const [trader, sell] = useState("");
  const idle = data.ships.filter(s => availableCarrier(s) && !s.returnCargo?.length);
  const vessel = idle.find(s => s.name === ship);
  const capacity = vessel?.type && GAME_CONTENT.anno1800.shipHolds?.[vessel.type];
  const slots = rows.reduce((n, r) => n + Math.ceil(Number(r.tons) / 50), 0);
  const allowed = salePorts.filter(p => p.region === data.islandRegions[hub]);
  const ports = options(data.islands);
  const valid = vessel && capacity && slots <= capacity && data.islands.includes(hub) &&
    (!trader || allowed.some(p => p.name === trader)) &&
    new Set([hub, ...rows.map(r => r.from)]).size === rows.length + 1 &&
    rows.every(r => data.islands.includes(r.from) && r.good && Number.isSafeInteger(+r.tons) && +r.tons > 0);
  return <details className="my-3">
    <summary>Record a running collection</summary>
    <div className="grid gap-3 my-3">
      <Dropdown ariaLabel="Idle collection ship" placeholder="Choose idle ship" value={ship}
        options={options(idle.map(s => s.name))} onChange={assign}/>
      {rows.map((row, i) => {
        const update = (patch: Partial<typeof blank>) => change(rows.map((r,j) => i === j ? {...r,...patch} : r));
        return <div key={i} className="flex flex-wrap items-center gap-2">
          <strong>Pickup {i+1}</strong>
          <Dropdown ariaLabel={`Pickup island ${i+1}`} placeholder="Island" value={row.from} options={ports} onChange={from => update({from})}/>
          <Dropdown ariaLabel={`Pickup good ${i+1}`} placeholder="Good" value={row.good} options={options(hubGoods)} onChange={good => update({good})}/>
          <label>Up to <Input className="w-20!" aria-label={`Pickup tonnes ${i+1}`} type="number" min={1} value={row.tons} onChange={e => update({tons:e.target.value})}/> t</label>
          {rows.length > 1 && <Button variant="ghost" onClick={() => change(rows.filter((_,j) => j !== i))}>Remove pickup</Button>}
        </div>;
      })}
      <Button variant="outline" onClick={() => change([...rows,blank])}>Add pickup</Button>
      <Dropdown ariaLabel="Unload collection at" placeholder="Unload at hub" value={hub} options={ports} onChange={n => {deliver(n);sell("");}}/>
      <Dropdown ariaLabel="Sell collection overflow" value={trader} onChange={sell}
        options={[{value:"",label:"Keep overflow"}, ...allowed.map(p=>({value:p.name,label:p.id==="isabel"?"El Puerto · Isabel Sarmento":p.name}))]}/>
      <span>{slots} slots required{capacity ? ` · ${capacity} available` : ""}. Choose a different island for each stop.</span>
      <Button variant="primary" disabled={!valid} onClick={() => {
        if (!valid || !vessel) return;
        const pickups = rows.map(r => ({from:r.from,goods:[r.good],tons:+r.tons}));
        setShip(data.ships.indexOf(vessel), {doing:"Trade route",from:pickups[0].from,to:hub,
          cargo:pickups[0].goods,collection:{pickups,trader,minimums:[0]}});
        report(ship + " collecting for " + hub);
        change([blank,blank]); assign(""); deliver(""); sell("");
      }}>Record collection</Button>
    </div>
  </details>;
}
