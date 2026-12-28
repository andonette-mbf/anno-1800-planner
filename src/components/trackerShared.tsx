"use client";
import React, { useMemo } from "react";
import { fmt, GOODS, POP, TIER_ORDER } from "@/lib/data";
import { POP_117, TIER_ORDER_117, houseCapacity117, popSources117, type PopSource117 } from "@/lib/data117";
import { cultureAt, type CultureAt } from "@/lib/culture";
import { DATASETS } from "@/lib/dataset";
import { type Game } from "@/lib/games";
import { settledLedgers } from "@/lib/autotasks";
import { CHECK_IN, checkInText } from "@/lib/progression";
import { itemGood, suggestTrades, type LedgerRow } from "@/lib/ledger";
import { routeBoard } from "@/lib/routes";
import { GoodIcon } from "./GoodIcon";
import { useCompanion } from "@/lib/store";

// Buying from a trader covers a negative local balance. A missing local
// recipe, on the other hand, still needs a source.
export const isShort = (row: LedgerRow) => row.net < -1e-9 && !row.traded;
export const shortRate = (row: LedgerRow) => -row.net < 0.005 ? "<0.01" : fmt(-row.net);

// Growth goals, generated from the calculator's own POP data: each resident
// tier's need-unlock thresholds are the real "you can grow when…" milestones
// ("Bread unlocks at 150 Workers"). fh = residents per fully-upgraded house,
// so a target converts to a residence count.
export interface GrowthTier {
  tid: string;
  lbl: string;
  region: number;
  /** Residents per fully-supplied house. 1800 reads it straight off the tier;
   *  117 has no such constant and derives it from the needs (see below). */
  fh: number;
  /** Residents per house on basic needs alone — 117 only, where it is well
   *  below `fh`. Undefined for 1800, whose houses have a fixed capacity. */
  fhBasic?: number;
  marks: [number, string[]][]; // 1800: threshold → goods it unlocks
  /** 117: what this tier can be supplied and what each is worth in residents.
   *  Listed under the first tier that asks for it, so a need appears once. */
  gains?: PopSource117[];
  /** 117: needs of this tier worth no residents at all — worth naming, since
   *  supplying them grows nothing. */
  noGain?: string[];
}

const GROWTH_TIERS_1800: GrowthTier[] = Object.keys(POP)
  .sort((a, b) => POP[a].r - POP[b].r || (TIER_ORDER[a] ?? 99) - (TIER_ORDER[b] ?? 99))
  .map((tid) => {
    const t = POP[tid];
    const marks = new Map<number, string[]>();
    for (const gid in t.n) {
      const [, , unlockTier, threshold] = t.n[gid];
      if (unlockTier !== tid || !threshold) continue;
      marks.set(threshold, [...(marks.get(threshold) || []), GOODS[gid]?.name || gid]);
    }
    return {
      tid,
      lbl: t.lbl,
      region: t.r,
      fh: t.fh,
      marks: [...marks.entries()].sort((a, b) => a[0] - b[0]),
    };
  });

export function houses(residents: number, fh: number) {
  return Math.ceil(residents / fh);
}

// Display name of the good an inventory item makes, for its picture.
// Non-building items (landmarks, free text) have none, and a handful of goods
// in each game have no picture on the wiki, so GoodIcon renders nothing for
// them. The name alone isn't enough to pick the art — 24 goods are named the
// same in both games — so every caller passes the game too.
export function iconGoodName(itemName: string, game: Game): string | null {
  const gid = itemGood(itemName, game);
  if (!gid) return null;
  return DATASETS[game].goods[gid]?.name ?? null;
}

// 117's goals are a different shape, because 117 grows differently. There are
// no unlock thresholds to hit — needs are banded, not gated on a headcount —
// and no residents-per-house constant, because a residence has no fixed
// capacity: it holds the SUM of the residents its supplied needs grant
// (`pop`, pack 2). So a 117 goal is "supply this and every house of the tier
// gains N residents", which is the actual growth lever, and it also exposes
// the needs worth nothing (39 of 81) that look like progress but aren't.
//
// Each need is listed under the FIRST tier of its province that asks for it,
// so Bread is a Plebeian goal rather than repeating under every tier above.
const GROWTH_TIERS_117: GrowthTier[] = (() => {
  const order = Object.keys(POP_117).sort(
    (a, b) =>
      POP_117[a].region - POP_117[b].region ||
      (TIER_ORDER_117[a] ?? 99) - (TIER_ORDER_117[b] ?? 99)
  );
  // Region-major, so walking in order lets each province claim its own needs.
  const claimed: Record<number, Set<string>> = {};
  return order.map((tid) => {
    const t = POP_117[tid];
    const seen = (claimed[t.region] ||= new Set());
    const all = popSources117(tid);
    const fresh = all.filter((s) => !seen.has(s.id));
    all.forEach((s) => seen.add(s.id));
    return {
      tid,
      lbl: t.lbl,
      region: t.region,
      // Wonders are excluded: one Colosseum serves an island, not each
      // settlement, so it would overstate what a house holds.
      fh: houseCapacity117(tid),
      fhBasic: houseCapacity117(tid, 0),
      marks: [],
      gains: fresh.filter((s) => s.pop > 0),
      noGain: fresh.filter((s) => s.pop === 0).map((s) => s.lbl),
    };
  });
})();


// Partial, deliberately: growth is a per-game model (thresholds vs banded
// house capacity), so a game without one — a Tracker-only game especially —
// simply shows no growth dropdown rather than borrowing another game's.
// Exported for the QuickAdd widget's 👥 kind, which offers the same
// region-scoped tier list the per-island editor does.
export const GROWTH_TIERS_BY_GAME: Partial<Record<Game, GrowthTier[]>> = {
  anno1800: GROWTH_TIERS_1800,
  anno117: GROWTH_TIERS_117,
};

/** The line under each card's title: where the save is. */
export const savedLabelOf = (sync: string) =>
  sync === "synced" ? "synced" : sync === "syncing" ? "syncing…" : sync === "error" ? "sync failed" : "saved locally";

  // Check-in tasks (build 62) — "I'm leaving this island, remind me to come
  // back". One tap from the island's own block (👁 on its header) or from the
  // row here. It lands at the bottom of the open list, because a check-in is by
  // definition for later. Deliberately just the island: a typed detail only
  // ended up restating a task already on the list (build 66).
  // Is this island already queued for a look? Keeps double-taps from stacking
  // duplicates, and lets the 👁 show it's already done.
export function useCheckIn() {
  const { data, addQuest } = useCompanion();
  const quests = data.quests || [];
  const checkInQueued = (isle: string) =>
    quests.some((q) => !q.done && q.t.startsWith(`${isle}: ${CHECK_IN}`));
  const addCheckIn = (isle: string) => {
    if (!isle || checkInQueued(isle)) return;
    addQuest(checkInText(isle));
  };
  return { checkInQueued, addCheckIn };
}

  // What each island's zoo / museum / botanical garden holds (build 91). The
  // panel itself is inside the island fold and then inside the building fold,
  // so the answer to "what's on what island" needed to live outside both.
export function useCultureByIsle() {
  const { data, game } = useCompanion();
  const islands = data.islands || [];
  return useMemo(() => {
    const out = new Map<string, CultureAt[]>();
    for (const n of islands) {
      const at = cultureAt(
        (data.islandChecks || {})[n] || [],
        game,
        (bid) => (data.islandCulture || {})[n]?.[bid] || []
      );
      if (at.length) out.set(n, at);
    }
    return out;
  }, [islands, data.islandChecks, data.islandCulture, game]);
}

export type Ledgers = ReturnType<typeof settledLedgers>;
export type TradeIdea = ReturnType<typeof suggestTrades>[number];
export type RouteBoard = ReturnType<typeof routeBoard>;
