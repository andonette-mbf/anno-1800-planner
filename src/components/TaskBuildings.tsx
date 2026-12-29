import { IslandName } from "./IslandName";
import { useEffect, useMemo, useState } from "react";
import { useCompanion, type CheckItem } from "@/lib/store";
import { buildingsFor } from "./QuickAdd";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Suggest } from "./ui/Suggest";

const normalize = (name: string) => name.toLowerCase().replace(/[\s’'-]/g, "");

export function TaskBuildings({ preferred, review, fixed }: { fixed?: boolean; preferred?: string; review?: (island: string) => void }) {
  const { data, game, recordBuilt, undoBuild } = useCompanion();
  const [chosen, choose] = useState("");
  const [query, search] = useState("");
  const [last, setLast] = useState<{ name: string; before: CheckItem[]; after?: CheckItem[] }>();
  const island = data.islands.includes(chosen) ? chosen : preferred || (data.islands.length === 1 ? data.islands[0] : "");
  const region = data.islandRegions[island] || "";
  const options = useMemo(() => buildingsFor(game, region), [game, region]);
  const items = data.islandChecks[island];
  useEffect(() => {
    if (last && !last.after && items) setLast({ ...last, after: items });
    else if (last && last.after !== items) setLast(undefined);
  }, [items, last]);
  if (!data.islands.length || !options.length) return null;

  const count = (name: string) => {
    const line = items?.find(c => c.t.trim().toLowerCase() === name.toLowerCase());
    return line?.done ? line.n || 1 : 0;
  };
  const add = (name: string) => {
    if (!island) return;
    setLast({ name, before: items || [] });
    recordBuilt(island, name, count(name) + 1);
    search("");
  };
  const q = normalize(query);
  const matches = options.filter(name => normalize(name).includes(q))
    .sort((a, b) => Number(normalize(b) === q) - Number(normalize(a) === q));
  return <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Record a building">
    {!fixed && (data.islands.length === 1 ? <IslandName name={island} review={review} /> :
      <div role="group" aria-label="Choose an island to update" className="flex flex-wrap gap-1">
        {data.islands.map(name => <Chip key={name} on={island === name}
          onClick={() => { choose(name); setLast(undefined); search(""); }}>{name}</Chip>)}
      </div>)}
    {island && <>
    <span>Choose what you built. Each selection adds one.</span>
    <Suggest filter={false} options={matches} value={query} disabled={!island}
      className="max-w-52" onChange={e => search(e.target.value)} onPick={add}
      onKeyDown={e => {
        if (e.key === "Enter" && q && matches.length && (matches.length === 1 || normalize(matches[0]) === q)) {
          e.preventDefault();
          add(matches[0]);
        }
      }}
      aria-label="Add building" placeholder="Find building…" empty="No matching building" />

    {last && items && last.after === items && <span role="status" className="inline-flex items-center gap-2">
      {last.name} × {count(last.name)}
      <Button variant="ghost" aria-label={`Add another ${last.name} on ${island}`}
        onClick={() => add(last.name)}>Add another</Button>
      <Button variant="ghost" onClick={() => { undoBuild(island, items, last.before); setLast(undefined); }}>Undo</Button>
    </span>}
    </>}
  </div>;
}
