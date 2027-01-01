"use client";

import { Card } from "./ui/card";
import { arrangedImports } from "../lib/arrangedImports";
import { spareRate } from "../lib/stock";

/* Build 206: every good an island needs shipped in, in one place.
 *
 * The same two answers a "ship in X" task row carries — which island it
 * comes from, or that you buy it — but for all of them at once, so a save
 * with a dozen imports is set in one pass instead of hunting rows in the
 * list. Nothing new is stored: "needed" is `buildSteps`' ship-in entries
 * (what the tasks are made from), "arranged" is the make-links and the
 * bought-in marks, and every button is a store call the rows already use.
 */

import { SupplyPickup } from "./SupplyPickup";
import { IslandName } from "./IslandName";
import { useState } from "react";
import { useCompanion } from "../lib/store";
import { SHIP_IN, type BuildWhy } from "../lib/autotasks";
import type { LedgerRow } from "../lib/ledger";
import { depositNote } from "../lib/fertility";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { GoodIcon } from "./GoodIcon";
import { Fa, faChevronDown, faChevronRight, faCoins, faShip, faXmark } from "../lib/fa";

const tpm = (n?: number) => (n && n > 0.005 ? `${Number(n.toFixed(2))} t/min` : "");

export function ImportsCard({
  why,
  all,
  filter,
  review,
}: {
  review?: (island: string) => void;
  why: Record<string, Record<string, BuildWhy>>;
  /** Every island's settled ledger — says which island has the good spare. */
  all: Record<string, LedgerRow[]>;
  /** The Tasks page's island filter, or null for every island. */
  filter: string | null;
}) {
  const { data, game, makeOn, toggleIslandTrade, removeIslandLink } = useCompanion();
  const [open, setOpen] = useState(false);
  const islands = data.islands.filter((n) => !filter || n === filter);

  const needed = islands.flatMap((island) =>
    Object.entries(why[island] || {})
      .filter(([b]) => b.startsWith(SHIP_IN))
      .map(([, w]) => ({ island, good: w.good, tpm: w.tpm }))
  );
  const made = (data.islandLinks || []).filter((l) => l.make && islands.includes(l.to));
  const bought = islands.flatMap((island) => (data.islandTrade?.[island] || []).map((good) => ({ island, good })));
  const shipments = game === "anno1800" ? arrangedImports(data).routes.filter(r =>
    islands.includes(r.to) && !r.make) : [];
  const arranged = made.length + bought.length + shipments.length;
  if (!needed.length && !arranged) return null;

  // Best source first: an island with the good spare, then one that makes it.
  const sources = (island: string, good: string) =>
    data.islands
      .filter((n) => n !== island)
      .map((n) => {
        const r = all[n]?.find((x) => x.name === good);
        const rate = r ? spareRate(r, data.islandSetups[n]?.stocks?.[good]) : 0;
        const spare = rate > 0.005 ? rate : 0;
        return { n, spare, makes: !!r && r.produced > 1e-9 };
      })
      .sort((a, b) => b.spare - a.spare || Number(b.makes) - Number(a.makes))
      .map((o) => ({
        value: o.n,
        label: (o.spare ? `${o.n} — ${Number(o.spare.toFixed(1))} spare` : o.makes ? `${o.n} — makes it, none spare` : `${o.n} — makes none yet`) +
          depositNote(game, good, data.islandItems?.[o.n], data.islandChecks?.[o.n] || []),
      }));

  // Build 207: an arranged row can be CHANGED, not only undone — "bought from
  // a trader" with nothing but Undo read as a dead end.
  const change = (island: string, good: string, label: string, skip?: string) =>
    data.islands.length > 1 && (
      <Dropdown
        className="importschange w-auto! flex-none px-2! py-1! text-[13px]! font-medium border-[var(--dim)]! *:data-[slot=select-value]:text-foreground!"
        value=""
        ariaLabel={`Import ${good} to ${island} from an island instead`}
        placeholder={label}
        onChange={(v) => v && makeOn(good, v, island)}
        options={sources(island, good).filter((o) => o.value !== skip)}
      />
    );

  const byIsle = islands
    .map((island) => ({ island, rows: needed.filter((n) => n.island === island) }))
    .filter((g) => g.rows.length);

  return (
    <Card className="card" id="imports">
      <div className="hd">
        <h2>
          <Button
            variant="bare"
            className="importstog flex items-center gap-2 text-left uppercase"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Fa icon={open ? faChevronDown : faChevronRight} />
            <Fa icon={faShip} /> Imports
          </Button>
        </h2>
        <span className="text-[13px] font-medium">
          {needed.length ? <b>{needed.length} to arrange</b> : "nothing to arrange"}
          {arranged ? ` · ${arranged} arranged` : ""}
        </span>
      </div>
      {open && (
        <div className="bd flex flex-col gap-3">
          {byIsle.map(({ island, rows }) => (
            <div key={island} className="importsisle">
              <div className="mb-1 text-[13px] font-bold"><IslandName name={island} review={review} /></div>
              {rows.map((r) => (
                <div key={r.good} className="importsrow flex flex-wrap items-center gap-2 border-b border-[#e6e6e6] py-1.5 text-[13px]">
                  <span className="flex min-w-[180px] flex-1 items-center gap-1.5 font-medium">
                    <GoodIcon name={r.good} game={game} />
                    {r.good}
                    <span className="font-normal text-[var(--dim)]">{tpm(r.tpm)}</span>
                  </span>
                  {game === "anno1800" && r.tpm ? <SupplyPickup island={island} good={r.good} rate={r.tpm} /> : <>
                  {data.islands.length > 1 && (
                    <Dropdown
                      className="importsfrom w-auto! flex-none px-2! py-1! text-[13px]! font-medium border-[var(--dim)]! *:data-[slot=select-value]:text-foreground!"
                      value=""
                      ariaLabel={`Import ${r.good} to ${island} from another island`}
                      placeholder="Import from…"
                      onChange={(v) => v && makeOn(r.good, v, island)}
                      options={sources(island, r.good)}
                    />
                  )}
                  <Button
                    variant="outline"
                    className="importsbuy whitespace-nowrap"
                    aria-label={`Buy ${r.good} for ${island} from a trader`}
                    onClick={() => toggleIslandTrade(island, r.good)}
                  >
                    <Fa icon={faCoins} /><span className="ml-1">Buy from trader</span>
                  </Button>
                  </>}
                </div>
              ))}
            </div>
          ))}
          {arranged > 0 && (
            <div className="importsdone">
              <div className="mb-1 text-[13px] font-bold">Arranged</div>
              {made.map((l) => (
                <div key={`m|${l.good}|${l.from}|${l.to}`} className="importsset flex flex-wrap items-center gap-2 border-b border-[#e6e6e6] py-1.5 text-[13px]">
                  <span className="flex min-w-[220px] flex-1 items-center gap-1.5">
                    <GoodIcon name={l.good} game={game} />
                    <b>{l.good}</b> for <IslandName name={l.to} review={review} /> — made on <IslandName name={l.from} review={review} />
                  </span>
                  {change(l.to, l.good, "Change island…", l.from)}
                  <Button variant="outline" className="whitespace-nowrap" aria-label={`Buy ${l.good} for ${l.to} from a trader instead`}
                    onClick={() => { removeIslandLink(l.good, l.from, l.to); toggleIslandTrade(l.to, l.good); }}>
                    <Fa icon={faCoins} /><span className="ml-1">Buy instead</span>
                  </Button>
                  <Button variant="outline" aria-label={`Stop importing ${l.good} to ${l.to} from ${l.from}`}
                    onClick={() => removeIslandLink(l.good, l.from, l.to)}>
                    <Fa icon={faXmark} /><span className="ml-1">Undo</span>
                  </Button>
                </div>
              ))}
              {shipments.map(r => (
                <div key={JSON.stringify([r.from,r.to,r.good])} className="importsset flex flex-wrap items-center gap-2 border-b border-border py-1.5 text-[13px]">
                  <GoodIcon name={r.good} game={game} />
                  <b>{r.good}</b> for <IslandName name={r.to} review={review} /> from <IslandName name={r.from} review={review} />
                  {r.ships.length ? <span>· {r.ships.join(", ")}</span> :
                    r.linked && <Button variant="outline" aria-label={`Stop importing ${r.good} to ${r.to} from ${r.from}`}
                      onClick={() => removeIslandLink(r.good,r.from,r.to)}>Undo</Button>}
                </div>
              ))}
              {bought.map((b) => (
                <div key={`b|${b.island}|${b.good}`} className="importsset flex flex-wrap items-center gap-2 border-b border-[#e6e6e6] py-1.5 text-[13px]">
                  <span className="flex min-w-[220px] flex-1 items-center gap-1.5">
                    <GoodIcon name={b.good} game={game} />
                    <b>{b.good}</b> for <IslandName name={b.island} review={review} /> — bought from a trader
                  </span>
                  {game === "anno1800" && <SupplyPickup label="Review pickup" island={b.island} good={b.good}
                    rate={Math.max(0,-(all[b.island]?.find(r=>r.name===b.good)?.net || 0))} />}
                  {change(b.island, b.good, "Import from island instead…")}
                  <Button variant="outline" aria-label={`Stop buying ${b.good} for ${b.island}`}
                    onClick={() => toggleIslandTrade(b.island, b.good)}>
                    <Fa icon={faXmark} /><span className="ml-1">Undo</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export default ImportsCard;
