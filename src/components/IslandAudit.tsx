"use client";
import { useActionDialog } from "./ui/ActionDialog";

import React, { useState } from "react";
import type { Game } from "@/lib/games";
import { GOODS } from "@/lib/data";
import { AUDIT_SOCKET, auditInventory, auditKey, readAudit } from "@/lib/islandAudit";
import { useCompanion } from "@/lib/store";
import { iconGoodName } from "./trackerShared";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Chip } from "./ui/Chip";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Input } from "./ui/input";

// Approximate Statistics categories. The pack's progression order breaks ties
// within a category, keeping alternate producers next to the same good.
const categories = [
  ["Consumer goods", ""],
  ["Construction materials", "Timber|Bricks|Sails|Steel Beams|Weapons|Windows|Reinforced Concrete|Steam Motors|Advanced Weapons|Wanza Timber|Mud Bricks|Aluminium Profiles"],
  ["Agricultural products", "Potatoes|Wool|Pigs|Grain|Hops|Beef|Red Peppers|Grapes|Plantains|Cotton|Sugar Cane|Alpaca Wool|Caoutchouc|Corn|Coffee Beans|Tobacco|Cocoa|Huskies|Linseed|Sanga Cattle|Hibiscus Petals|Teff|Indigo|Spices|Beeswax|Jam|Herbs|Nandu Leather|Orchid|Coconut Oil|Camphor Wax|Cinnamon|Resin|Cherry Wood|Citrus|Milk"],
  ["Raw materials", "Wood|Clay|Iron|Coal|Quartz Sand|Furs|Cement|Zinc|Copper|Gold Ore|Saltpeter|Pearls|Fish Oil|Whale Oil|Caribou Meat|Seal Skin|Goose Feathers|Bear Furs|Salt|Lobsters|Minerals|Bauxite|Calamari"],
  ["Intermediate products", "Flour|Tallow|Steel|Malt|Glass|Goulash|Brass|Gold|Filament|Dynamite|Wood Veneers|Chassis|Cotton Fabric|Felt|Sugar|Sleds|Linen|Spiced Flour|Paper|Ethanol|Motor|Electric Cables|Celluloid|Pigments|Lacquer"],
  ["Services and landmarks", ""],
  ["Other recorded buildings", ""],
] as const;
const groupFor = new Map(categories.flatMap(([, goods], i) => goods.split("|").map(g => [g, i] as const)));
const order = new Map([...new Set(Object.values(GOODS).map(g => g.name))].map((name, i) => [name, i]));

export const auditAvailable: Partial<Record<Game, boolean>> = { anno1800: true };

export function IslandAudit({ island, region, options }: { island: string; region: string; options: string[] }) {
  const { game, data, bumpIslandCheck, toggleIslandCheck, recordBuilt, verifyBuilding, clearIslandItems } = useCompanion();
  const {ask, dialog} = useActionDialog();
  const title = React.useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [query, setQuery] = useState("");
  const lines = data.islandChecks[island] || [];
  const { last, marks } = readAudit(data.islandItems[island]?.[AUDIT_SOCKET]);
  const rows = [...auditInventory(lines, options)].map(([key, row]) => {
    return { ...row, key, mark: marks.get(key) === row.count };
  });
  const checked = rows.filter(r => r.mark).length;
  const known = new Set(options.map(auditKey));
  const visible = !open ? [] : rows.map(row => {
    const good = iconGoodName(row.name, game);
    const group = !known.has(row.key) ? 6 : !good ? 5 : groupFor.get(good) ?? 0;
    return { ...row, good, group };
  }).filter(r => (!pending || !r.mark) &&
    auditKey(r.name + " " + (r.good || "")).includes(auditKey(query)))
    .sort((a, b) => (order.get(a.good || "") ?? Infinity) - (order.get(b.good || "") ?? Infinity)
      || a.name.localeCompare(b.name));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" aria-label={`Audit ${island}`}>
          Audit{checked > 0 && ` · ${checked}/${rows.length}`}
        </Button>
      </DialogTrigger>
      {open && <DialogContent onOpenAutoFocus={event => {
        event.preventDefault();
        title.current?.focus();
      }} className="box-border flex max-h-[90dvh] flex-col gap-2 p-4 sm:max-w-xl">
        {dialog}
      <DialogTitle ref={title} tabIndex={-1} className="m-0 pr-8 text-lg outline-none">Island audit · {island}</DialogTitle>
        <DialogDescription className="m-0 text-sm">
          {region || "All regions"} · Compare with Statistics → Production. Counts are built inventory,
          including paused buildings. Calculator suggestions are excluded. Changes save immediately.
          Tick each count you confirm, even zero.
        </DialogDescription>
        <div className="flex items-center justify-between gap-2 text-sm">
          <div>
            <strong aria-live="polite">{checked}/{rows.length} verified</strong>
            <div className="text-xs">{last
              ? <>Last checked <time dateTime={last}>{new Date(last).toLocaleDateString()}</time></>
              : "No checks yet"}</div>
          </div>
          <Button variant="ghost" disabled={!last} onClick={() => ask({title:`Clear verification ticks for ${island}? Building counts will stay as recorded.`, action:"Clear ticks", submit:()=>clearIslandItems(island, AUDIT_SOCKET)})}>Start over</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-0 flex-1" aria-label="Find building or good" placeholder="Find building or good…"
            value={query} onChange={e => setQuery(e.target.value)} />
          <Chip on={pending} onClick={() => setPending(!pending)}>Unchecked only</Chip>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {!visible.length && <p>{checked === rows.length && !query ? "All counts verified." : "No matching buildings."}</p>}
          {categories.map(([label], i) => {
            const group = visible.filter(r => r.group === i);
            if (!group.length) return null;
            return <section key={label}>
              <h3 className="sticky top-0 z-10 m-0 bg-accent px-2 py-1 text-sm">{label}</h3>
              {group.map(({ key, name, good, count, paused, indices, mark }) => {
                // Prefer the running line when both exist. A paused-only line
                // stays paused. Unticked plan quantities never become stock.
                const index = indices.find(j => !lines[j].off) ?? indices[0];
                function step(delta: 1 | -1) {
                  if (!count) recordBuilt(island, name, 1);
                  else if (delta < 0 && (lines[index].n || 1) === 1) toggleIslandCheck(island, index, false);
                  else bumpIslandCheck(island, index, delta);
                }
                return <div key={key} className="flex items-center gap-2 border-0 border-b border-solid border-border px-1 py-1.5 text-sm">
                  <Checkbox className="size-5" aria-label={`Verify ${name}`} checked={mark}
                    onCheckedChange={on => verifyBuilding(island, name, on === true ? count : null)} />
                  <GoodIcon name={good} game={game} size={22} />
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <strong>{good || name}</strong>
                    {good && <div className="text-xs text-muted-foreground">{name}</div>}
                    {paused > 0 && <small>{paused} paused</small>}
                  </div>
                  <Button variant="step" className="size-8 text-base" disabled={!count}
                    aria-label={`Decrease ${name}`} onClick={() => step(-1)}>−</Button>
                  <strong className="min-w-6 text-center tabular-nums" aria-label={`Recorded ${name}`}>{count}</strong>
                  <Button variant="step" className="size-8 text-base"
                    aria-label={`Increase ${name}`} onClick={() => step(1)}>+</Button>
                </div>;
              })}
            </section>;
          })}
        </div>
      </DialogContent>}
    </Dialog>
  );
}
