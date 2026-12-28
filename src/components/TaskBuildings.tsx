import { useEffect, useMemo, useState } from "react";
import { useCompanion, type CheckItem } from "@/lib/store";
import { buildingsFor } from "./QuickAdd";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Suggest } from "./ui/Suggest";

const normalize = (name: string) => name.toLowerCase().replace(/[\s’'-]/g, "");

export function TaskBuildings({ preferred }: { preferred?: string }) {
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
  const shortcuts = [...new Set(["Clay Pit", last?.name])].filter((n): n is string => !!n && options.includes(n));
  return <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Record a building">
    <strong>Built on</strong>
    {data.islands.length === 1 ? <span>{island}</span> :
      <Dropdown ariaLabel="Record building on island" value={island} placeholder="Choose island"
        className="max-w-44" options={data.islands.map(name => ({ value:name, label:name }))}
        onChange={name => { choose(name); setLast(undefined); search(""); }} />}
    <Suggest filter={false} options={matches} value={query} disabled={!island}
      className="max-w-52" onChange={e => search(e.target.value)} onPick={add}
      onKeyDown={e => {
        if (e.key === "Enter" && q && matches.length && (matches.length === 1 || normalize(matches[0]) === q)) {
          e.preventDefault();
          add(matches[0]);
        }
      }}
      aria-label="Record one building" placeholder="+ Find building…" empty="No matching building" />
    {shortcuts.map(name => <Button key={name} variant="outline" disabled={!island}
      aria-label={`Add one ${name} on ${island || "selected island"}`} onClick={() => add(name)}>+ {name}</Button>)}
    {last && items && last.after === items && <span role="status" className="inline-flex items-center gap-2">
      {last.name} × {count(last.name)}
      <Button variant="ghost" onClick={() => { undoBuild(island, items, last.before); setLast(undefined); }}>Undo</Button>
    </span>}
  </div>;
}
