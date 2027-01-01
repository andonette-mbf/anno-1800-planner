"use client";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
// Build 122: what this island got when you settled it — the region's whole
// list as chips, lit where the island has it. Lives on the island card next
// to the patron row. The cross-island answer ("what does the Old World still
// lack?") is the 🌱 strip at the top of the Islands card, fed by the same
// ticks; this block is where the ticks are made.
//
// Storage is the islandItems pseudo-socket FERT_SOCKET (see fertility.ts), so
// sync, saves and island rename/delete are already handled.
import { islandSeeds } from "@/lib/seeds";
import React from "react";
import { DEPOSIT_SOCKET, FERT_SOCKET, depositUse, fertilitiesFor, regionFertility, shortFertName } from "@/lib/fertility";
import type { Game } from "@/lib/games";
import { useCompanion } from "@/lib/store";
import { Chip } from "./ui/Chip";
import { Input } from "./ui/input";

export default function FertilityBlock({
  island,
  game,
  region,
}: {
  island: string;
  game: Game;
  region: string;
}) {
  const { data, setIslandItem } = useCompanion();
  if (!fertilitiesFor(game)) return null;
  const list = regionFertility(game, region);
  const have = (data.islandItems || {})[island]?.[FERT_SOCKET] || [];
  const crops = game === "anno1800" ? [...new Set(islandSeeds(data,island).values())] : [];
  const has = (n: string) => have.includes(n);
  if (!list) {
    return (
      <div className="itwrap fertblk text-xs">
        <div className="ithd">
          <span className="itnm">🌱 Fertilities</span>
          <span className="muted">Tag a 🌍 region above to record what this island has.</span>
        </div>
      </div>
    );
  }
  // Build 209: how many of each deposit. A typed number is what caps the
  // "build N× Iron Mine" advice; an empty box means not told, and caps nothing.
  const placed = (data.islandItems || {})[island];
  const uses = depositUse(game, placed, data.islandChecks?.[island] || []);
  const setCount = (n: string, raw: string) => {
    const old = (placed?.[DEPOSIT_SOCKET] || []).filter((r) => r.startsWith(n + ":"));
    const v = raw.replace(/\D/g, "").slice(0, 2);
    const row = v === "" ? "" : `${n}:${+v}`;
    // New row first, then the old ones go — never a moment with no count.
    if (row) setIslandItem(island, DEPOSIT_SOCKET, row, true);
    for (const r of old) if (r !== row) setIslandItem(island, DEPOSIT_SOCKET, r, false);
    if (row && +v > 0 !== has(n)) setIslandItem(island, FERT_SOCKET, n, +v > 0);
  };
  const countBox = (n: string) => {
    const u = uses.find((x) => x.name === n);
    const short = shortFertName(n);
    return (
      <span key={n + "|n"} className="depcount inline-flex items-center gap-1 text-xs">
        <Input
          inputMode="numeric"
          className="h-6! w-9! px-1! text-center text-xs! font-semibold"
          aria-label={`How many ${short} deposits ${island} has`}
          title={`How many ${short} deposits ${island} has — leave empty if you don't know`}
          placeholder="?"
          value={u ? String(u.total) : ""}
          onChange={(e) => setCount(n, e.target.value)}
        />
        {u?.capped && (
          <span className={u.used >= u.total ? "font-bold" : ""} title={`${u.used} of ${u.total} ${short} deposits have a building on them`}>
            {u.used} used
          </span>
        )}
      </span>
    );
  };
  const total = list.fert.length + list.deposits.length;
  const count = have.filter((n) => list.fert.includes(n) || list.deposits.includes(n)).length;
  const chip = (n: string, kind: "fert" | "deposit") => (
    <Chip
      key={n}
      on={has(n)} className="schip fertchip"
      title={
        (has(n) ? `${island} has ${n}` : `${island} lacks ${n}`) +
        (kind === "deposit" ? " (deposit)" : "") +
        " — press to change"
      }
      onClick={() => setIslandItem(island, FERT_SOCKET, n, !has(n))}
    >
      {shortFertName(n)}
    </Chip>
  );
  return (
    <Disclosure className="itwrap fertblk text-xs">
      <DisclosureTitle>
        <strong>Fertilities &amp; deposits</strong>
        <span className="muted">{count} of {total} selected</span>
      </DisclosureTitle>
      {crops.length > 0 && <div className="text-sm">Trade Union · {crops.map(s => s.crop + " " + s.percent + "%").join(" · ")}</div>}
      <div className="chips fertchips">
        {list.fert.map((n) => chip(n, "fert"))}
        {list.deposits.length > 0 && (
          <span className="fertsep muted" title="Mine, clay and oil deposits">
            ⛏
          </span>
        )}
        {list.deposits.map((n) => (
          <span key={n} className="inline-flex items-center gap-1">
            {chip(n, "deposit")}
            {countBox(n)}
          </span>
        ))}
      </div>
    </Disclosure>
  );
}
