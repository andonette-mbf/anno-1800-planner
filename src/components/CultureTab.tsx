"use client";

import { Empty } from "./ui/empty";
import { IslandName } from "./IslandName";
import { useMemo, useState } from "react";
import { buildingProgress, cultureFor, cultureOn, type CultureBuilding } from "@/lib/culture";
import { useCompanion } from "@/lib/store";
import CultureBlock, { collections, stages, type Stage } from "./CultureBlock";
import { savedLabelOf } from "./trackerShared";
import { PageHeader, PageStack } from "./ui/PageLayout";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

function RecordBuilding({ pack, initial, onAdded }: {
  pack: CultureBuilding[];
  initial: string;
  onAdded: (island: string, building: string) => void;
}) {
  const { data, addIslandCheck, toggleIslandCheck } = useCompanion();
  const [selected, setSelected] = useState(initial);
  const island = data.islands.includes(selected) ? selected : data.islands[0];
  const checks = data.islandChecks[island] || [];
  return (
    <div className="cultureSetup">
      <strong>Which buildings are already built?</strong>
      <p>This marks the building as built in the island inventory.</p>
      <div className="chips">
        <Dropdown ariaLabel="Building location" value={island} onChange={setSelected}
          options={data.islands.map(value => ({ value, label: value }))} />
        {pack.map(b => {
          const index = checks.findIndex(c => c.t.trim().toLowerCase() === b.label.toLowerCase());
          const built = checks[index]?.done;
          return <Button key={b.id} variant="outline" disabled={built} onClick={() => {
            if (index < 0) addIslandCheck(island, b.label);
            else toggleIslandCheck(island, index, true);
            onAdded(island, b.id);
          }}>{built ? "✓ " : "+ "}{b.label}</Button>;
        })}
      </div>
    </div>
  );
}

export function CultureTab({ selectIsland, active, initialIsland = "", reviewIsland, openIslands }: {
  selectIsland?: (name:string)=>void;
  active: boolean;
  initialIsland?: string;
  reviewIsland?: (island: string) => void;
  openIslands?: () => void;
}) {
  const { data, game, sync, setIslandCulture } = useCompanion();
  const pack = cultureFor(game);
  const [selected, setSelected] = useState(initialIsland);
  const [building, setBuilding] = useState("");
  const [stage, setStage] = useState<Stage>("All");
  const [query, setQuery] = useState("");
  const [change, setChange] = useState<{
    island: string; building: CultureBuilding; item: string; on: boolean;
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const groups = useMemo(() => active ? data.islands.flatMap(island => {
    const built = cultureOn(data.islandChecks[island] || [], game);
    return built.length ? [{ island, buildings: built.map(b =>
      buildingProgress(b, data.islandCulture[island]?.[b.id] || [])) }] : [];
  }) : [], [active, data.islands, data.islandChecks, data.islandCulture, game]);
  if (!active || !pack) return null;

  const canUndo = change && groups.some(g => g.island === change.island &&
    g.buildings.some(p => p.b === change.building)) &&
    (data.islandCulture[change.island]?.[change.building.id] || [])
      .some(n => n.toLowerCase() === change.item.toLowerCase()) === change.on;
  const requested = selectIsland ? initialIsland : selected;
  const island = groups.some(g => g.island === requested) ? requested : "";
  const term = query.trim().toLowerCase();
  const available = pack.filter(b => groups.some(g => (!island || g.island === island) && g.buildings.some(p => p.b === b)));
  const scope = groups.filter(g => !island || g.island === island).map(g => ({
    ...g, buildings: g.buildings.filter(p => !building || p.b.id === building),
  }));
  const counts: Record<Stage, number> = {
    All: 0, "In progress": 0, "One away": 0, Complete: 0, Displayed: 0,
  };
  const shown = scope.flatMap(g => {
    const matches = g.buildings.flatMap(p => {
      const results = collections(p, stage, term);
      for (const key of stages) counts[key] += results.counts[key];
      return results.rows.length || results.loose.length ? [{ p, results }] : [];
    });
    return matches.length ? [{ island: g.island, matches }] : [];
  });
  const reset = (name = "", id = "") => {
    if (selectIsland) selectIsland(name); else setSelected(name);
    setBuilding(id);
    setStage("All");
    setQuery("");
    setAdding(false);
    setChange(null);
  };
  return (
    <PageStack className="cultureBoard">
      <PageHeader title={island ? island+" collections" : "All collections"} description={savedLabelOf(sync)}
        actions={!!groups.length && <Button variant="primary" aria-expanded={adding}
          onClick={() => setAdding(!adding)}>{adding ? "Close" : "+ Building"}</Button>}/>
      <div className="doc">
        {!data.islands.length && <Empty className="empty">
          <p>Add an island to track your Zoo, Museum and Botanical Garden.</p>
          {openIslands && <Button variant="primary" onClick={openIslands}>Open Islands</Button>}
        </Empty>}
        {!!data.islands.length && (adding || !groups.length) &&
          <RecordBuilding pack={pack} initial={island} onAdded={reset} />}
        {!!groups.length && <>
          <div className="cultureTools">
            <Input type="search" className="cufind" aria-label="Search collections"
              placeholder="Search items, sets, bonuses or rarity" value={query}
              onChange={e => setQuery(e.target.value)} />
            {groups.length > 1 && <Dropdown ariaLabel="Filter by island" value={island}
              onChange={v => { if (selectIsland) selectIsland(v); else setSelected(v); setBuilding(""); }}
              options={[{ value: "", label: "All islands" }, ...groups.map(g => ({ value: g.island, label: g.island }))]} />}
            {available.length > 1 && <Dropdown ariaLabel="Filter by building" value={building} onChange={setBuilding}
              options={[{ value: "", label: "All buildings" }, ...available.map(b => ({ value: b.id, label: b.label }))]} />}
          </div>
          <div className="chips cultureStages">
            {stages.map(s => <Chip key={s} on={stage === s} onClick={() => setStage(s)}>
              {s === "All" ? "All items" : s === "Displayed" ? "Displayed items" : s} {counts[s]}
            </Chip>)}
            {(island || building || term || stage !== "All") &&
              <Button variant="ghost" onClick={() => reset()}>Reset filters</Button>}
          </div>
          <p className="muted cultureHint">Complete a set in one building to activate its bonus.</p>
          {canUndo && change && <div role="status" className="cultureNotice">
            <span>{change.on ? "Displayed" : "Removed"} · {change.item} · <IslandName name={change.island} review={reviewIsland} /> {change.building.label}</span>
            <Button variant="outline" onClick={() => {
              setIslandCulture(change.island, change.building.id, change.item, !change.on);
              setChange(null);
            }}>Undo</Button>
          </div>}
          {!shown.length && <p role="status">{stage === "One away" && !term
            ? "No sets are one piece away here." : "No collections match these filters."}</p>}
          {shown.map(g => (
            <section className="cuisle" key={g.island}>
              <div className="cuislehd">
                <h3><IslandName name={g.island} review={reviewIsland} /></h3>
                {reviewIsland && <Button className="underline underline-offset-4"
                  onClick={() => reviewIsland(g.island)}>View island</Button>}
              </div>
              <div className="cuwrap">
                {g.matches.map(({ p, results }) => (
                  <CultureBlock initiallyOpen={!!island && !!selectIsland && g.matches.length===1} key={p.b.id + stage}
                    island={g.island} progress={p} results={results} stage={stage} searching={!!term}
                    onChange={(item, on) => {
                      setIslandCulture(g.island, p.b.id, item, on);
                      setChange({ island: g.island, building: p.b, item, on });
                    }} />
                ))}
              </div>
            </section>
          ))}
        </>}
      </div>
    </PageStack>
  );
}
