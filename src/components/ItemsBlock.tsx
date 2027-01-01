"use client";
import { useActionDialog } from "./ui/ActionDialog";
// M11b: who is socketed where. One panel per item building an island has
// ticked — Trade Union, Town Hall, Harbourmaster's Office, Arctic Lodge —
// listing the specialists you've put in it, because that is the thing you
// forget between sessions and re-derive by clicking round the map.
//
// Not the culture panel's chip wall: a zoo is a finite collection you tick
// off, but a Trade Union holds three or four items out of a thousand — so
// this is a typed add (with the pack as suggestions) and a short row of what
// you placed. Free text is stored as-is: an item newer than the pack still
// deserves remembering, it just renders untinted.
import React, { useMemo, useState } from "react";
import {
  eligibleSocket,
  itemIn,
  itemTitle,
  socketsOn,
  islandSockets,
  suggestItems,
  SOCKET_EMOJI,
  type IslandThing,
  type ItemSocket,
  RARITY_COLOR,
  ITEM_RARITY_ORDER as RARITY_STEP,
} from "@/lib/items";

// Picker order (build 166): the ladder top-down — Mythic, Legendary … Common —
// then the kinds that aren't steps on it (Quest, Character Item, Unique).
const KINDS = new Set(["Quest", "Character Item", "Unique"]);
const rank = (r: string) => (KINDS.has(r) ? -1 : RARITY_STEP[r] ?? -2);
import { datasetFor } from "@/lib/dataset";
import { itemGood } from "@/lib/ledger";
import type { Game } from "@/lib/games";
import type { CheckItem } from "@/lib/store";
import { useCompanion } from "@/lib/store";
import { Suggest } from "./ui/Suggest";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";

function SocketPanel({
  island,
  s,
  dl,
  things,
  region,
}: {
  island: string;
  s: ItemSocket;
  /** What's on the island for an item to touch — drives the 💡 row. */
  things: IslandThing[];
  /** The island's 🌍 tag — region-wide groups need it. */
  region: string;
  /** Document-unique datalist id — several islands render the same socket. */
  dl: string;
}) {
  const { data, setIslandItem, clearIslandItems } = useCompanion();
  const {ask, dialog} = useActionDialog();
  const [draft, setDraft] = useState("");
  const placed = useMemo(
    () => (data.islandItems || {})[island]?.[s.id] || [],
    [data.islandItems, island, s.id]
  );
  const have = useMemo(
    () => new Set(placed.map((n) => n.toLowerCase())),
    [placed]
  );
  // Build 143: the items that would touch the most of what's built here.
  const ideas = useMemo(() => suggestItems(s, things, placed, 5, region), [s, things, placed, region]);
  const add = () => {
    const n = draft.trim();
    if (!n) return;
    setIslandItem(island, s.id, n, true);
    setDraft("");
  };
  return (
    <div className="itsock">
      <div className="ithd">
      {dialog}
        <span className="itnm">
          {SOCKET_EMOJI[s.id] || "🎖"} {s.label}
        </span>
        <span className="muted">
          {placed.length
            ? `${placed.length} ${s.noun}${placed.length === 1 ? "" : "s"}`
            : `nothing socketed`}
        </span>
        {placed.length > 0 && (
          <Button variant="outline"
            className="linkbtn"
            title={`Take everything out of ${island}'s ${s.label}`}
            onClick={() => ask({title:`Empty ${island}'s ${s.label}?`, action:"Empty", submit:()=>clearIslandItems(island, s.id)})}
          >
            Empty
          </Button>
        )}
      </div>
      {placed.length > 0 && (
        <div className="chips">
          {placed.map((n) => {
            const it = itemIn(s, n);
            return (
              <Chip
                key={n}
                className={"cuitem" + (it ? " rar" + it.r.replace(/\W+/g, "") : "")}
                title={
                  (it ? itemTitle(it) + " — " : "") + `press to take it out of the ${s.label}`
                }
                onClick={() => setIslandItem(island, s.id, n, false)}
              >
                {n} ✕
              </Chip>
            );
          })}
        </div>
      )}
      {ideas.length > 0 && (
        <div
          className="chips itsug"
          title="Worked out from what is ticked on this island: the items that touch the most of your buildings, weighted by what they do. It doesn't know which items you own — treat it as a shopping list."
        >
          <span className="muted text-[11px]">💡 Would fit here:</span>
          {ideas.map((g) => (
            <Chip
              key={g.item.n}
              className={"cuitem rar" + g.item.r.replace(/\W+/g, "")}
              title={`${itemTitle(g.item)} — touches ${g.hits
                .map((h) => (h.n > 1 ? `${h.n}× ` : "") + h.name)
                .join(", ")}. Press to socket it in the ${s.label}.`}
              onClick={() => setIslandItem(island, s.id, g.item.n, true)}
            >
              ＋ {g.item.n} <span className="opacity-70">· {g.why}</span>
            </Chip>
          ))}
        </div>
      )}
      <div className="plrow">
        <Suggest
          id={dl}
          placeholder={`Add ${s.noun}… as the item card names it (Enter to add)`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          // The effect rides as the hint, so typing what an item DOES
          // ("riots", "Charcoal") finds it too; picking inserts the name.
          // Build 166: best first — Legendary down to Common, kinds (Quest…)
          // after, A–Z within a level — each row wearing its level's colour.
          options={s.items
            .filter((i) => !have.has(i.n.toLowerCase()))
            .sort((a, b) => rank(b.r) - rank(a.r) || a.n.localeCompare(b.n))
            .map((i) => ({
              value: i.n,
              hint: [i.r, i.tgt, i.fx].filter(Boolean).join(" · "),
              node: (
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="inline-block size-2 shrink-0"
                      style={{ background: RARITY_COLOR[i.r] || "#8a8a8a" }}
                    />
                    <span>{i.n}</span>
                    <span className="text-xs font-bold" style={{ color: RARITY_COLOR[i.r] || "#8a8a8a" }}>
                      {i.r}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {/* Build 167: a group and its members list some buildings twice. */}
                    {[i.tgt && [...new Set(i.tgt.split(", "))].join(", "), i.fx].filter(Boolean).join(" · ")}
                  </span>
                </span>
              ),
            }))}
        />
        <Button variant="outline"
          className="linkbtn"
          disabled={!draft.trim()}
          title={`Socket it in ${island}'s ${s.label}`}
          onClick={add}
        >
          ＋ Add
        </Button>
      </div>
    </div>
  );
}

export default function ItemsBlock({
  island,
  items,
  game,
  domId,
}: {
  island: string;
  items: CheckItem[];
  game: Game;
  /** Island-unique prefix for the datalists (the island's DOM id). */
  domId: string;
}) {
  const { data } = useCompanion();
  // Build 216: a socket with something fitted shows even when its building
  // was never ticked — specialists can now be fitted from a building's popover.
  const on = new Set(socketsOn(items, game).map((s) => s.id));
  const built = islandSockets(game).map(s=>game==="anno117" ? eligibleSocket(s,data.popCfg?.romePacks??0) : s).filter(
    (s) => on.has(s.id) || ((data.islandItems || {})[island]?.[s.id] || []).length > 0);
  const region = (data.islandRegions || {})[island] || "";
  const pop = (data.islandPop || {})[island];
  // Everything built here an item could touch: ticked lines (producers
  // flagged, for "All Production Buildings") plus a residence per tier that
  // has people in it — Town Hall items name "Worker Residence", not Workers.
  const things = useMemo(() => {
    const out: IslandThing[] = items
      .filter((c) => c.done)
      .map((c) => ({
        name: c.t,
        n: c.n || 1,
        kind: itemGood(c.t, game) ? ("prod" as const) : undefined,
      }));
    const labels = datasetFor({ game }).tierLabels;
    for (const [tier, heads] of Object.entries(pop || {})) {
      const one = (labels[tier] || "").replace(/s$/, "");
      if (!one || !(heads > 0)) continue;
      // The Arctic's two tiers live in Shelters; everyone else in Residences.
      const home = /^(explorer|technician)$/i.test(one) ? "Shelter" : "Residence";
      out.push({ name: `${one} ${home}`, n: 1, kind: "res" });
    }
    return out;
  }, [items, pop, game]);
  if (!built.length) return null;
  return (
    <div
      className="iledger itwrap"
      title="Who is socketed in this island's item buildings. Tick a Trade Union, Town Hall, Harbourmaster's Office or Arctic Lodge (1800) — or a Villa or Guesthouse (117) — in the inventory above and its slots appear here; ship items live on the ship, in the 🚢 tab."
    >
      {built.map((s) => (
        <SocketPanel key={s.id} island={island} s={s} things={things} region={region} dl={`${domId}-it-${s.id}`} />
      ))}
    </div>
  );
}
