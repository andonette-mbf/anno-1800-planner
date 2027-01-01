import { constructionImports } from "@/lib/localSupply";
import { destination, usePoolFor } from "@/lib/distribution";
import { shareableRate } from "@/lib/surplus";
import { spareRate } from "@/lib/stock";
import { plannedSeeds } from "@/lib/seeds";
import { useEffect, useState } from "react";
import { DATASETS } from "@/lib/dataset";
import { fmt, POP } from "@/lib/data";
import type { Game } from "@/lib/games";
import { constructionSteps, siloRoom, type LedgerRow } from "@/lib/ledger";
import { depositRoom } from "@/lib/fertility";
import { empirePop } from "@/lib/lifestyle";
import { placedSwaps, swapOptions } from "@/lib/items";
import { buildingWorkforce, labourPool, localWorkforce, poolWorkforce } from "@/lib/workforce";
import { productionPlan, pooledConstruction, constructionRows } from "@/lib/productionPlan";
import { madeFor } from "@/lib/autotasks";
import { isShort, shortRate, siloLabel } from "./trackerShared";
import { useCompanion, type CheckItem, type CompanionData } from "@/lib/store";
import { Fa, faArrowLeft, faXmark } from "@/lib/fa";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

// The overview and island page use identical construction advice, including
// islands without residents and inputs the player skipped in the task list.
export function supplySteps(data: CompanionData, game: Game, island: string, region: number, rows: LedgerRow[]) {
  const items = data.islandChecks?.[island] || [];
  // Build 176: once silos are unlocked, one on a farm you already have is
  // offered before another farm.
  return productionPlan(data, game, island)?.steps ?? constructionSteps(constructionRows(data,game,island,rows), game, region, [...(data.islandTrade?.[island] || []), ...madeFor(data, island)],
    siloRoom(items, game, data.islandRegions?.[island] || "", empirePop(data.islandPop)),
    placedSwaps(game, data.islandItems?.[island]), undefined,
    depositRoom(game, data.islandItems?.[island], items), constructionImports(data,island,game,rows), plannedSeeds(data,island), pooledConstruction(data,game)?.get(island));
}

/** The compact checklist and the grouped view share the same controls. */
export function BuildList({ island, game, region, rows, all }: {
  island: string;
  game: Game;
  region: number;
  rows: LedgerRow[];
  /** Every island's ledger after trade — so the import menu can say who has
   *  the good spare (build 195). */
  all?: Record<string, LedgerRow[]>;
}) {
  const { data, undoBuild, recordBuilt, addIslandLink, removeIslandLink, setIslandOff, setIslandSilo } = useCompanion();
  const [open, setOpen] = useState<string | null>(null);
  const items = data.islandChecks?.[island] || [];
  const [compact, setCompact] = useState(false);
  const [last, setLast] = useState<{ text: string; before: CheckItem[]; after?: CheckItem[] } | null>(null);
  useEffect(() => {
    if (!last) return;
    if (!last.after) setLast({ ...last, after: items });
    else if (last.after !== items) setLast(null);
  }, [items, last]);
  const actual = all?.[island] ?? rows;
  const deficits = new Map(actual.filter(isShort).map(row => [row.name, row]));
  const steps = supplySteps(data, game, island, region, rows);
  // Build 183: a specialist that makes a building here eat something else is
  // the other way out of an import.
  const around = [...items.map(c => c.t), ...steps.flatMap(s => s.building ? [s.building] : [])];
  // Build 177: spare workers per tier, so a chip can say when its building
  // would need more people than live here. Build 215: on a commuting island
  // "here" is the whole network, added up.
  const regionKey = data.islandRegions?.[island] || "";
  const pool = poolWorkforce(data, island, game);
  const work = pool ? pool.rows : localWorkforce(data, island, game);
  const spare: Record<string, number> = {};
  for (const w of work) spare[w.tier] = w.have - w.need;
  const staff = (building: string | undefined, count: number, silo?: boolean) => {
    const w = building && !silo ? buildingWorkforce(building, regionKey, game) : null;
    if (!w) return null;
    const have = spare[w.tier] ?? (pool ? pool.have[w.tier] || 0 : labourPool(data, island, game)[w.tier] || 0);
    const need = w.n * count;
    return { text: `needs ${need} ${POP[w.tier]?.lbl || w.tier}`, over: need > have, have: Math.max(0, have) };
  };
  // Build 180: short of workers — every building of that tier runs slow, and
  // the cure is houses, not more buildings to staff.
  const understaffed = work.filter(w => w.have > 0 && w.need > w.have);
  // Build 193: picking "import X…" took the chip off this list and left
  // nothing to see. Every good that arrives from another island now has a
  // line here saying where from, how much, and whether it is enough.
  // A good ticked "bought in" whose link carries nothing is covered from off
  // the map — no warning to give, so no line.
  const incoming = rows.flatMap(r => (r.imp || []).map(i => ({ r, i })))
    .filter(({ r, i }) => !(r.traded && i.tpm <= 1e-9));
  if (!steps.length && !understaffed.length && !incoming.length && !last) return null;
  const total = steps.reduce((sum, s) => sum + (s.silo ? 0 : s.count), 0);
  const titles = DATASETS[game].needsModel === "thresholds"
    ? ["Basic needs", "Happiness & luxury", "Lifestyle needs"] : [];
  const groups = new Map<string, typeof steps>();
  for (const step of steps) {
    const title = titles.length ? titles[step.priority] || "Production inputs" : "";
    const group = groups.get(title) ?? [];
    group.push(step);
    groups.set(title, group);
  }
  // Follow the first consumer of a shared input so it appears only once.
  // Keep an existing deficit on its own line even when a chain also uses it.
  function chains(group: typeof steps) {
    const result = new Map<string, typeof steps>();
    const byGood = new Map(group.map(step => [step.good, step]));
    for (const step of group) {
      let root = step;
      const seen = new Set<string>();
      while (!seen.has(root.good) && !deficits.has(root.good)) {
        seen.add(root.good);
        const parent = byGood.get(root.forGoods[0]);
        if (!parent) break;
        root = parent;
      }
      const chain = result.get(root.good) ?? [];
      chain.push(step);
      result.set(root.good, chain);
    }
    return [...result];
  }
  const renderStep = ({ good, building, count, forGoods, importTpm, silo, newSilos, full, pooled }: typeof steps[number]) => {
    const index = items.findIndex(c => c.t.trim().toLowerCase() === building?.toLowerCase());
    const line = items[index];
    const built = line?.done ? line.n || 1 : 0;
    const paused = !!(line?.done && line.off);
    const row = rows.find(r => r.name === good);
    // Build 195: the menu was a bare list of islands, with no way to tell
    // which one has any. Each row now says what that island has spare, best
    // first — a link only ever carries what is spare.
    const hub = game === "anno1800" && usePoolFor(data,island,good) ? destination(data, good) : undefined;
    const sources = data.islands.filter(n => n !== island &&
      !row?.imp?.some(i => i.from.toLowerCase() === n.toLowerCase()))
      .map(n => {
        const theirs = all?.[n]?.find(r => r.name === good);
        const spare = theirs && theirs.net > 0.005 ? hub ? shareableRate(data,n,theirs) : spareRate(theirs, data.islandSetups[n]?.stocks?.[good]) : 0;
        return { n, spare, makes: !!theirs && theirs.produced > 1e-9 };
      })
      .sort((a, b) => Number(b.n === hub) - Number(a.n === hub) || b.spare - a.spare || Number(b.makes) - Number(a.makes));
    const anySpare = sources.some(o => o.spare > 0);
    const hint = forGoods.length ? `For ${forGoods.join(", ")}` : `Makes ${good}`;
    const can = !!building && !paused;
    const what = silo ? `silo on ${building}` : building + siloLabel(count, newSilos);
    const text = can ? `${count}× ${what}` : paused ? `Resume ${building}` : `Source ${good}`;
    // Build 209: one good can now have a mine, a kiln and an import side by side.
    const id = good + "|" + (silo ? "silo" : building || "in");
    const crew = can ? staff(building, count, silo) : null;
    const isOpen = open === id;
    // A silo goes onto farms already listed: the first lines with room.
    const record = (n: number) => {
      setLast({ text: `Recorded ${n} × ${newSilos ? building + siloLabel(n, newSilos) : what} on ${island}`, before: items });
      setOpen(null);
      if (!silo) return recordBuilt(island, building!, built + n, Math.min(n, newSilos || 0));
      let left = n;
      items.forEach((c, i) => {
        if (!left || !c.done || c.off || c.t.trim().toLowerCase() !== building!.toLowerCase()) return;
        const add = Math.min(left, (c.n || 1) - Math.min(c.s || 0, c.n || 1));
        if (add) setIslandSilo(island, i, (c.s || 0) + add);
        left -= add;
      });
    };
    return (
      <span
        key={id}
        className={
          "buildtile inline-flex items-center gap-1 rounded-(--rs) border border-dashed border-(color:--line) py-0.5 pr-0.5 pl-1.5 text-xs font-semibold text-foreground" +
          (isOpen ? " ring-2 ring-ring/50" : "")
        }
      >
        {can && (
          <Label className="recordStep">
            <Checkbox checked={false} aria-label={`Build ${count} × ${what}`}
              title={`Built — record ${count} × ${what} on ${island}`}
              onCheckedChange={() => record(count)} />
            {!compact && <span>Built</span>}
          </Label>
        )}
        <Popover
          open={isOpen}
          // Closing only ever clears THIS chip (the build-173 trap).
          onOpenChange={(v) => setOpen((cur) => (v ? id : cur === id ? null : cur))}
        >
          <PopoverTrigger asChild>
            <Button
              variant="bare"
              className="buildmore inline-flex items-center gap-1 px-1 py-0.5"
              aria-label={`${text} — ${hint}`}
              title={`${text} — ${hint} · press for more`}
            >
              <GoodIcon name={good} game={game} />
              {text}
              {!compact && <span className="stepOptions">▾</span>}
              {crew?.over && <span className="font-normal" title={`${crew.text} — ${crew.have} spare`}>👥</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="buildpop flex w-auto max-w-[min(92vw,24rem)] flex-col gap-1.5 p-2.5 text-xs"
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <div className="flex items-center gap-1.5 text-[13px] font-bold">
              <GoodIcon name={good} game={game} />
              {can ? `${count} × ${what}` : paused ? building : good}
            </div>
            <div className="text-muted-foreground">
              {silo ? `${hint} — a silo doubles a farm you already have, for a little feed. Cheaper than another farm.` : can || paused ? hint : `${fmt(importTpm)} t/min${forGoods.length ? " · " + hint : ""} — ${pooled ? fmt(pooled,3) + " t/min planned via distribution" : full ? "every deposit here is taken" : "nothing here can make it"}`}
            </div>
            {!can && !paused && !silo && swapOptions(game, good, around, data.islandItems?.[island]).slice(0, 2).map(a => (
              <div key={a.item} className="text-muted-foreground">
                Or fit <b>{a.item}</b> in a {a.socket}: the {a.building} then takes {a.to} instead.
              </div>
            ))}
            {crew && (
              <div className={crew.over ? "font-semibold" : "text-muted-foreground"}>
                {crew.over ? "⚠ " : ""}{crew.text.replace(/^n/, "N")} — {crew.have} spare{crew.over ? ", so build houses first" : ""}
              </div>
            )}
            <div className="buildActions flex flex-wrap items-center gap-1.5">
              {can && (
                <Button variant="outline" aria-label={`Record ${count} × ${what} as built`}
                  onClick={() => record(count)}>
                  ✓ Built {count > 1 ? `all ${count}` : "it"}
                </Button>
              )}
              {can && count > 1 && (
                <Button variant="outline" aria-label={`Build one ${newSilos ? building + siloLabel(1, newSilos) : what}`}
                  onClick={() => record(1)}>+1</Button>
              )}
              {paused && (
                <Button variant="outline" onClick={() => setIslandOff(island, index, false)}>
                  Resume {building}
                </Button>
              )}
              {sources.length > 0 && (
                <Dropdown className="trlink" value=""
                  ariaLabel={`Import ${good} from another island`}
                  placeholder={`import ${good} from…`}
                  onChange={v => v && addIslandLink(good, v, island)}
                  options={sources.map(o => ({
                    value: o.n,
                    label: o.n === hub ? o.n + " · Central distribution" : !all ? o.n : o.n + (o.spare ? ` — ${fmt(o.spare)} spare` : o.makes ? " — makes it, none spare" : " — makes none"),
                  }))} />
              )}
            </div>
            {sources.length > 0 && (
              <div className="buildimphelp text-foreground">
                {hub && hub !== island ? `Choose ${hub} even with no surplus. Record a shipment to ${hub} from another island. Any remaining gap stays here.` : !all ? "" : anySpare
                  ? `Pick the island that sends its spare ${good} here. It then shows under “Shipped in” below.`
                  : `No island has ${good} spare yet. Pick where it will come from anyway, then build more of it there — the link only carries what is spare.`}
              </div>
            )}
          </PopoverContent>
        </Popover>
      </span>
    );
  };
  return (
    <section className={"iledgfix buildList" + (compact ? "" : " byGood")} aria-label="Production checklist">
      {last && last.after === items && (
        <div className="buildReceipt" role="status">
          {last.text}
          <Button variant="outline" onClick={() => {
            undoBuild(island, items, last.before);
            setLast(null);
          }}>Undo</Button>
        </div>
      )}
      {(steps.length > 0 || understaffed.length > 0 || incoming.length > 0) && <>
      <header>
        <strong>{!steps.length && !understaffed.length ? "Shipped in" : total || !steps.length ? "What to build" : "Supplies needed"}</strong>
        {total > 0 && <span>{total} building{total === 1 ? "" : "s"} left</span>}
        {steps.length > 0 && <Button variant="outline" onClick={() => setCompact(!compact)}>
          {compact ? "Group by good" : "Compact list"}
        </Button>}
      </header>
      <div className="flex flex-col gap-1.5 px-3 py-2">
        {understaffed.map(w => {
          const lack = w.need - w.have;
          const per = DATASETS[game].pop[w.tier]?.housed || 0;
          return (
            <div className="buildstaff text-xs" key={w.tier}>
              ⚠ {lack} {w.lbl} short{pool ? ` across ${pool.members.length} commuting islands` : ""} — your {w.lbl.replace(/s$/, "")}-staffed buildings run at about{" "}
              {Math.round((w.have / w.need) * 100)}%.{" "}
              {per ? `Build ${Math.ceil(lack / per)} more ${w.lbl.replace(/s$/, "")} house${Math.ceil(lack / per) > 1 ? "s" : ""} and fill them` : "Build houses"}{" "}
              <span className="font-normal text-muted-foreground">before more buildings.</span>
            </div>
          );
        })}
        {!!steps.length && !compact && (
          <div className="buildHint">Tick Built to update inventory and tasks. Select a building for quantities or imports.</div>
        )}
        {[...groups].map(([title, group]) => (
          <div className="buildgrp flex flex-wrap items-center gap-1.5" key={title}>
            {title && (
              <span className="text-[11px] font-normal text-muted-foreground">
                {title}
              </span>
            )}
            {compact ? group.map(renderStep) : chains(group).map(([good, chain]) => {
              const row = deficits.get(good);
              return (
                <div className="supplyChain" key={good}>
                  <div className="missingGood">
                    <GoodIcon game={game} name={good} size={22} />
                    <strong>{good}</strong>
                    {row && <span>{shortRate(row)} t/min short</span>}
                  </div>
                  <div className="chainActions">{chain.map(renderStep)}</div>
                </div>
              );
            })}
          </div>
        ))}
        {incoming.length > 0 && (
          <div className="buildinc flex flex-wrap items-center gap-1.5">
            {(steps.length > 0 || understaffed.length > 0) && (
              <span className="text-[11px] font-normal text-muted-foreground">
                Shipped in · {incoming.length}
              </span>
            )}
            {incoming.map(({ r, i }) => {
              const link = (data.islandLinks || []).find(l =>
                l.good.toLowerCase() === r.name.toLowerCase() &&
                l.from.toLowerCase() === i.from.toLowerCase() &&
                l.to.toLowerCase() === island.toLowerCase());
              const none = i.tpm <= 1e-9;
              const lack = r.net < -0.005 ? -r.net : 0;
              const relay = game === "anno1800" && destination(data,r.name) === i.from;
              const say = `${r.name} from ${i.from}: ` +
                (none && relay ? "check incoming supply at the hub" : none ? `nothing spare there yet — make more ${r.name} on ${i.from}`
                  : `${fmt(i.tpm)} t/min` + (lack ? `, still ${fmt(lack)} short` : ""));
              return (
                <span key={r.name + "|" + i.from} aria-label={say}
                  title={link ? say : `${say} · by ship route — edit it on the Ships tab`}
                  className={"buildinctile inline-flex items-center gap-1 rounded-(--rs) border py-0.5 pr-0.5 pl-1.5 text-xs text-foreground " +
                    (none || lack ? "border-2 border-foreground font-bold" : "border-(color:--dim) font-medium")}>
                  <GoodIcon name={r.name} game={game} />
                  {r.name} <Fa icon={faArrowLeft} /> {i.from}
                  <span className="whitespace-nowrap">
                    {none && relay ? "⚠ check deliveries to the hub" : none ? "⚠ nothing spare there" : `+${fmt(i.tpm)}`}{!none && lack ? ` · ⚠ still ${fmt(lack)} short` : ""}
                  </span>
                  {link ? (
                    <Button variant="ghost" className="px-1! py-0.5!"
                      aria-label={`Stop importing ${r.name} from ${i.from}`}
                      title={`Stop importing ${r.name} from ${i.from}`}
                      onClick={() => removeIslandLink(r.name, i.from, island)}>
                      <Fa icon={faXmark} />
                    </Button>
                  ) : <span className="pr-1" />}
                </span>
              );
            })}
          </div>
        )}
      </div>
      </>}
    </section>
  );
}
