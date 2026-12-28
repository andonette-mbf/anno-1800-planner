"use client";
// Build 216: specialists, from the building they work in. Asked for as "add a
// trade union for a specific building" and "manually enter a specialist if it
// is not on the list" — the user's Baker makes bread from Grain, so the Flour
// Mill is not needed. The socket panels sit at the foot of the island card and
// only for a ticked Trade Union; this is the same store (`islandItems`)
// reached from the building's own popover, offering only items that name it.
// A specialist nobody lists is covered by the row underneath: say what the
// building takes instead, and the ledger and the tasks follow.
import React, { useMemo, useState } from "react";
import type { Game } from "@/lib/games";
import {
  islandSockets, itemsTouching, itemTitle, manualSwaps, swapRow, RARITY_COLOR, SWAP_SOCKET,
} from "@/lib/items";
import { lineInputs } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Dropdown } from "./ui/Dropdown";
import { Suggest } from "./ui/Suggest";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function BuildingSpecialists({ island, building, game, region, goods, onFit }: {
  island: string;
  building: string;
  game: Game;
  region: string;
  goods: string[];
  /** A listed specialist was fitted — the caller applies its productivity. */
  onFit?: (item: string, fx: string) => void;
}) {
  const { data, setIslandItem } = useCompanion();
  const placed = data.islandItems?.[island];
  const touching = useMemo(() => itemsTouching(game, building, region,data.popCfg?.romePacks), [game, building, region,data.popCfg?.romePacks]);
  const sockets = islandSockets(game);
  const [draft, setDraft] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [said, setSaid] = useState("");
  const inputs = useMemo(() => lineInputs(building, game), [building, game]);
  if (!sockets.length) return null;
  const isIn = (socket: string, n: string) => (placed?.[socket] || []).some((x) => same(x, n));
  const fitted = touching.filter((t) => isIn(t.socket.id, t.item.n));
  const swaps = manualSwaps(placed).filter((m) => same(m.building, building));
  const add = () => {
    const n = draft.trim();
    if (!n) return;
    const known = touching.find((t) => same(t.item.n, n));
    setIslandItem(island, (known?.socket || sockets[0]).id, known?.item.n || n, true);
    if (known) onFit?.(known.item.n, known.item.fx || "");
    setSaid(known ? "" : `${n} is not on the list, so it is saved by name in the ${sockets[0].label}.` +
      (inputs.length ? " If it changes what goes in, say so below." : " Type the t/min the game shows above."));
    setDraft("");
  };
  const good = goods.find((g) => same(g, to));
  const input = from || (inputs.length === 1 ? inputs[0] : "");
  const setSwap = () => {
    if (!good || !input) return;
    for (const m of swaps) if (same(m.from, input)) setIslandItem(island, SWAP_SOCKET, m.row, false);
    setIslandItem(island, SWAP_SOCKET, swapRow(building, input, good), true);
    setTo("");
  };
  return (
    <div className="bspec order-[11] flex basis-full flex-wrap items-center gap-2 border-t border-(--line) pt-2">
      <strong>Specialists</strong>
      {fitted.map(({ socket, item }) => (
        <Chip key={item.n} className={"cuitem rar" + item.r.replace(/\W+/g, "")}
          title={`${itemTitle(item)} — press to take it out of the ${socket.label}`}
          aria-label={`Remove ${item.n} from ${building}`}
          onClick={() => setIslandItem(island, socket.id, item.n, false)}>
          {item.n} ✕
        </Chip>
      ))}
      {swaps.map((m) => (
        <Chip key={m.row} className="cuitem"
          title="Typed by you — press to remove"
          aria-label={`Remove ${m.to} instead of ${m.from} on ${building}`}
          onClick={() => setIslandItem(island, SWAP_SOCKET, m.row, false)}>
          {m.to} instead of {m.from} ✕
        </Chip>
      ))}
      <span className="flex min-w-[260px] flex-1 items-center gap-2">
        <Suggest
          className="min-w-0 flex-1"
          aria-label={`Specialist working in ${building}`}
          placeholder="Fit a specialist… pick one or type any name"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") add(); }}
          options={touching.filter((t) => !isIn(t.socket.id, t.item.n)).map(({ socket, item }) => ({
            value: item.n,
            hint: [item.r, socket.label, item.fx].filter(Boolean).join(" · "),
            node: (
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-block size-2 shrink-0"
                    style={{ background: RARITY_COLOR[item.r] || "#8a8a8a" }} />
                  <span>{item.n}</span>
                  <span className="text-xs font-bold" style={{ color: RARITY_COLOR[item.r] || "#8a8a8a" }}>{item.r}</span>
                </span>
                <span className="text-xs text-muted-foreground">{[socket.label, item.fx].filter(Boolean).join(" · ")}</span>
              </span>
            ),
          }))}
        />
        <Button variant="outline" disabled={!draft.trim()} aria-label={`Fit specialist in ${building}`} onClick={add}>
          Fit
        </Button>
      </span>
      {inputs.length > 0 && (
        <span className="flex basis-full flex-wrap items-center gap-2">
          Takes
          <Suggest
            className="w-36!"
            aria-label={`Good ${building} takes instead`}
            placeholder="good"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") setSwap(); }}
            options={goods}
          />
          instead of
          {inputs.length === 1 ? <b>{inputs[0]}</b> : (
            <Dropdown
              ariaLabel={`Input ${building} no longer takes`}
              value={from}
              placeholder="which input"
              options={inputs.map((v) => ({ value: v, label: v }))}
              onChange={setFrom}
            />
          )}
          <Button variant="outline" disabled={!good || !input}
            aria-label={`Set what ${building} takes instead`} onClick={setSwap}>
            Set
          </Button>
        </span>
      )}
      {said && <small className="basis-full">{said}</small>}
    </div>
  );
}
