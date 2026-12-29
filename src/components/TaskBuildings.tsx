import { GAME_CONTENT } from "@/lib/games";
import { houseAddition, upgradeSource } from "@/lib/houseAddition";
import { growthTiers } from "./trackerShared";
import { IslandName } from "./IslandName";
import { useEffect, useMemo, useState } from "react";
import { useCompanion, type CheckItem } from "@/lib/store";
import { buildingsFor } from "./QuickAdd";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Input } from "./ui/input";
import { Suggest } from "./ui/Suggest";

const normalize = (name: string) => name.toLowerCase().replace(/[\s’'-]/g, "");

function QuickHouses({ island }: { island: string }) {
  const { data, game, addHouses } = useCompanion();
  const [selected, select] = useState("");
  const [amount, setAmount] = useState("1");
  const [warning, warn] = useState("");
  const region = GAME_CONTENT[game].regionNum[data.islandRegions[island] || ""];
  const tiers = growthTiers(game, data.popCfg?.romePacks).filter(t => !region || t.region === region);
  const tier = tiers.find(t => t.tid === selected) || tiers[0];
  if (!tier) return null;
  const setup = data.islandSetups[island];
  const source = upgradeSource(data, game, island, tier.tid);
  const label = tier.lbl.replace(/s$/, "");
  const n = Number(amount);
  const valid = Number.isSafeInteger(n) && n > 0 && n <= 1000000;
  const short = source && n > source.available;
  const add = () => {
    if (!valid || short) return;
    if (setup?.quarters?.[tier.tid] && !setup.houses?.[tier.tid]) {
      warn("Enter the existing ordinary house count under Residents first.");
      return;
    }
    const preview = houseAddition(data, game, island, tier.tid, n);
    if (!preview?.increase) {
      warn("Check occupancy and supply under Residents before adding houses.");
      return;
    }
    addHouses(island, tier.tid, n);
    setAmount("1");
    warn("");
  };
  return <span className="inline-flex flex-wrap items-center gap-1">
    <span role="group" aria-label={`Quick housing tier on ${island}`} className="flex flex-wrap gap-1">
      {tiers.map(t => <Chip key={t.tid} on={tier.tid === t.tid}
        onClick={() => { select(t.tid); setAmount("1"); warn(""); }}>
        {t.lbl} · {setup?.houses?.[t.tid] ?? "—"}
      </Chip>)}
    </span>
    <Input type="number" min={1} max={1000000} step={1} className="w-16"
      aria-label={`${label} houses to add on ${island}`} value={amount}
      onFocus={e => e.currentTarget.select()} onChange={e => { setAmount(e.target.value); warn(""); }}
      onKeyDown={e => {
        if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) add(); }
      }} />
    <Button variant="outline" disabled={!valid || !!short}
      aria-label={`${source ? "Upgrade to" : "Add"} ${label} houses on ${island}`}
      onClick={add}>{source ? `Upgrade from ${source.label}` : "+ Add"}</Button>
    {short && <small role="status">Only {source.available} available to upgrade.</small>}
    {warning && <small role="alert">{warning}</small>}
  </span>;
}

export function TaskBuildings({ preferred, review, fixed, mode }: { mode: "houses" | "building"; fixed?: boolean; preferred?: string; review?: (island: string) => void }) {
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
  return <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={mode === "building" ? "Record a building" : "Update housing"}>
    {!fixed && (data.islands.length === 1 ? <IslandName name={island} review={review} /> :
      <div role="group" aria-label="Choose an island to update" className="flex flex-wrap gap-1">
        {data.islands.map(name => <Chip key={name} on={island === name}
          onClick={() => { choose(name); setLast(undefined); search(""); }}>{name}</Chip>)}
      </div>)}
    {mode === "building" && island && <>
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
    {mode === "houses" && island && <QuickHouses key={island} island={island} />}
  </div>;
}
