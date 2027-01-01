"use client";
import { useActionDialog } from "./ui/ActionDialog";

import { Empty } from "./ui/empty";
import { Card } from "./ui/card";
/* Quick add (build 86) — on every tab, because that is where you are when you
 * decide something changed: you've just worked out you need four more
 * sawmills, bought a clipper, or read a new headcount off the city panel.
 * Without this you have to leave what you're looking at, find the right tab,
 * find the island, and by then you've forgotten the third thing.
 *
 * It writes into the same lists the tabs own — a ship joins the fleet, a
 * building joins an island's inventory, residents land in the island's 👥
 * counts — and says where it went, with a way to go and look. Nothing new is
 * stored: it is the tabs' own actions, closer to hand.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { GAME_CONTENT, type Game } from "@/lib/games";
import { buildingOptionsFor } from "@/lib/ledger";
import { nextShipLabel, useCompanion } from "@/lib/store";
import { growthTiers } from "./trackerShared";
import { Dropdown } from "./ui/Dropdown";
import { Suggest } from "./ui/Suggest";
import { Chip } from "./ui/Chip";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Fa, faPlus } from "@/lib/fa";

type Kind = "ship" | "building" | "pop";
export type QuickTab = "islands" | "ships";

// ---------------------------------------------------------- ⏲ quick timer
//
// A kitchen timer with a bell (asked for, build 118): "expedition back in
// ten", "check the war in five". Deliberately device-local — one browser,
// one timer, nothing synced — so the key sits outside CompanionData. The
// bell is Web Audio (no sound file); browsers only allow audio after a user
// gesture, so the AudioContext is created on the START tap and kept for the
// ring. A timer that expires while the page is closed shows Time's up on
// return but stays silent — there was no gesture to unlock a speaker.

const TIMER_KEY = "anno_quick_timer";

/** A ship's-bell-ish double strike, three times over two seconds. */
function ringBell(ctx: AudioContext | null) {
  try {
    if (!ctx) return;
    void ctx.resume?.();
    const strike = (freq: number, at: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      const t = ctx.currentTime + at;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.65);
    };
    for (let i = 0; i < 3; i++) {
      strike(880, i * 0.8); // A5…
      strike(1174.66, i * 0.8 + 0.25); // …D6, a rising pair
    }
  } catch {}
}

export function QuickTimer() {
  const {ask, dialog} = useActionDialog();
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [rang, setRang] = useState(false);
  const [, setTick] = useState(0);
  const audio = useRef<AudioContext | null>(null);
  // A looped SILENT buffer that plays while the timer runs. Phones suspend
  // background tabs — a frozen tab can't ring — but a tab that is playing
  // audio is kept alive, so this is what lets the bell sound with the screen
  // off or the browser in the background. Stopped when the timer ends.
  const keepalive = useRef<AudioBufferSourceNode | null>(null);
  const stopKeepalive = () => {
    try {
      keepalive.current?.stop();
    } catch {}
    keepalive.current = null;
  };
  // A reload picks the timer back up; one that expired while away just says so.
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(TIMER_KEY));
      if (v > Date.now()) setEndsAt(v);
      else if (v) {
        setRang(true);
        localStorage.removeItem(TIMER_KEY);
      }
    } catch {}
  }, []);
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => {
      if (Date.now() >= endsAt) {
        setEndsAt(null);
        setRang(true);
        try {
          localStorage.removeItem(TIMER_KEY);
        } catch {}
        ringBell(audio.current);
        // The strikes are scheduled; let them finish before the audio
        // session is allowed to wind down.
        setTimeout(stopKeepalive, 3500);
        try {
          navigator.vibrate?.([200, 100, 200]);
        } catch {}
      } else setTick((t) => t + 1); // re-render the countdown
    }, 500);
    return () => clearInterval(id);
  }, [endsAt]);
  const start = (min: number) => {
    if (!Number.isFinite(min) || min <= 0) return;
    try {
      type AC = typeof AudioContext;
      const Ctor: AC | undefined =
        window.AudioContext ?? (window as { webkitAudioContext?: AC }).webkitAudioContext;
      if (Ctor) {
        audio.current ??= new Ctor();
        void audio.current.resume?.(); // the tap unlocks the ring
        const ctx = audio.current;
        if (ctx && !keepalive.current) {
          // One second of digital silence, looped — see keepalive above.
          const src = ctx.createBufferSource();
          src.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          src.loop = true;
          src.connect(ctx.destination);
          src.start();
          keepalive.current = src;
        }
      }
    } catch {}
    const t = Date.now() + min * 60000;
    setEndsAt(t);
    setRang(false);
    try {
      localStorage.setItem(TIMER_KEY, String(t));
    } catch {}
  };
  const cancel = () => {
    setEndsAt(null);
    stopKeepalive();
    try {
      localStorage.removeItem(TIMER_KEY);
    } catch {}
  };
  if (rang)
    return (
      <Chip lit className="schip" title="Dismiss" onClick={() => setRang(false)}>
        Time&rsquo;s up ×
      </Chip>
    );
  if (endsAt) {
    const left = Math.max(0, endsAt - Date.now());
    const mm = Math.floor(left / 60000);
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
    return (
      <Chip lit className="schip" title="Press to cancel the timer" onClick={cancel}>
        {mm}:{ss}
      </Chip>
    );
  }
  return (
    <>{dialog}<Dropdown
      className="qisle"
      ariaLabel="Start a quick timer — it rings when the time is up"
      placeholder="Timer"
      title="A kitchen timer with a bell — rings in this browser when it's up"
      value=""
      onChange={(v) => {
        if (v === "c") {
          ask({title:"Custom timer",field:"Minutes",initial:"10",minutes:true,action:"Start timer",submit:m=>start(Number(m))});
        } else start(Number(v));
      }}
      options={[
        ...[5, 10, 15, 20, 30, 45, 60].map((m) => ({ value: String(m), label: `${m} min` })),
        { value: "c", label: "Custom…" },
      ]}
    /></>
  );
}

/** Everything an island of this region might hold: the ledger's production
 *  buildings plus the public ones, which make nothing and so aren't in it. */
export function buildingsFor(game: Game, region: string): string[] {
  const C = GAME_CONTENT[game];
  const inRegion = (s: { regions?: string[] }) =>
    !s.regions || !region || s.regions.includes(region);
  return [
    ...new Set([
      ...buildingOptionsFor(C.regionNum[region], game),
      ...[...C.suggestions, ...C.services].filter(inRegion).map((s) => s.t),
    ]),
  ].sort();
}

export function QuickAdd({ go, preferred, visitIsland, visitShip }: { visitShip?:(name:string)=>void; visitIsland?: (name:string)=>void; preferred?: string; go: (tab: QuickTab) => void }) {
  const { game, data, addShip, addIslandCheck, setIslandPop } = useCompanion();
  const islands = data.islands || [];
  const [kind, setKind] = useState<Kind>("building");
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [isle, setIsle] = useState("");
  // ×N for buildings ("four more sawmills"), the headcount for residents.
  // Kept as text so the box can sit empty; parsed on add.
  const [count, setCount] = useState("");
  const [tid, setTid] = useState("");
  // What just went where, kept until the next add so a glance confirms it
  // landed — you're not on that tab to see it happen.
  const [said, setSaid] = useState<{ text: string; tab: QuickTab; island?:string; ship?:string } | null>(null);
  useEffect(() => {
    if (preferred) setIsle(preferred);
  }, [preferred]);
  // Islands come from storage after mount, and can be renamed or removed on
  // another tab, so the chosen one is re-checked rather than assumed.
  useEffect(() => {
    if (!islands.includes(isle)) setIsle(islands[0] || "");
  }, [islands, isle]);
  const region = (data.islandRegions || {})[isle] || "";
  const buildings = useMemo(() => buildingsFor(game, region), [game, region]);
  // The 👥 kind offers the same region-scoped tiers as the island's own
  // editor; a game with no growth model simply doesn't offer the kind.
  const allTiers = growthTiers(game,data.popCfg?.romePacks);
  const regionNum = GAME_CONTENT[game].regionNum[region] || 0;
  const tiers = regionNum ? allTiers.filter((t) => t.region === regionNum) : allTiers;
  // A region switch can strand a tier pick from elsewhere (no Elders in the
  // Old World) — re-check it like the island above.
  useEffect(() => {
    if (tid && !tiers.some((t) => t.tid === tid)) setTid("");
  }, [tiers, tid]);
  const curPop = tid ? ((data.islandPop || {})[isle] || {})[tid] || 0 : 0;
  const types = GAME_CONTENT[game].shipTypes;
  const known = new Set((data.ships || []).map((s) => s.name.trim().toLowerCase()));
  const dupe = kind === "ship" && !!name.trim() && known.has(name.trim().toLowerCase());
  const canAdd =
    kind === "pop"
      ? !!isle && !!tid && count.trim() !== ""
      : kind === "ship" ? !!(name.trim() || type.trim()) && !dupe : !!name.trim() && !!isle;
  const add = () => {
    if (!canAdd) return;
    if (kind === "pop") {
      // SET, not add: you read the number off the island's population panel
      // and transcribe it, so what you typed is what the island now has.
      const n = Math.max(0, Math.floor(Number(count)) || 0);
      setIslandPop(isle, tid, n);
      const lbl = tiers.find((t) => t.tid === tid)?.lbl || tid;
      setSaid({ text: `${isle}: ${lbl} ${n}`, tab: "islands", island:isle });
      setCount("");
      // The island and tier stay: correcting the next tier of the same
      // island is the common follow-up.
      return;
    }
    const n = name.trim();
    if (kind === "ship") {
      addShip(n, type);
      const ship = n || nextShipLabel(data.ships,type);
      setSaid({ text: `${ship} joined the fleet`, tab: "ships", ship });
    } else {
      // Re-adding a building you already have bumps its count, which is what
      // ×4 (or tapping ＋ four times) for four sawmills should do.
      const by = Math.max(1, Math.floor(Number(count)) || 1);
      addIslandCheck(isle, n, by);
      setSaid({ text: `${by > 1 ? `${by}× ` : ""}${n} added to ${isle}`, tab: "islands", island:isle });
      setCount("");
    }
    setName("");
    // The type stays: fleets come in batches of the same hull.
  };
  const pick = (k: Kind) => {
    setKind(k);
    setSaid(null);
    setCount("");
  };
  const needsIsle = kind !== "ship";
  return (
    <Card className="card qacard">
      <div className="bd qabar flex flex-wrap items-center gap-x-3 gap-y-2 px-3! py-2.5!">
        <h2 className="qatitle m-0 text-[12px] font-semibold tracking-wide whitespace-nowrap uppercase text-muted-foreground">Quick add</h2>
        <div className="chips qakind flex-nowrap!">
          <Chip
            on={kind === "building"}
            title="A building you've just put up — it joins that island's inventory"
            onClick={() => pick("building")}
          >
            🏭 Building
          </Chip>
          {allTiers.length > 0 && (
            <Chip
              on={kind === "pop"}
              title="A headcount read off the game's population panel — it sets that island's 👥 count for the tier"
              onClick={() => pick("pop")}
            >
              👥 Residents
            </Chip>
          )}
          <Chip
            on={kind === "ship"}
            title="A ship you've just bought or built — it joins the fleet"
            onClick={() => pick("ship")}
          >
            🚢 Ship
          </Chip>
        </div>
        {needsIsle && !islands.length ? (
          <Empty className="empty qaempty m-0 flex-[1_1_320px] p-0! text-left!">
            No islands yet — {kind === "pop" ? "residents have" : "a building has"} to go
            somewhere.{" "}
            <Button variant="outline" className="linkbtn" onClick={() => go("islands")}>
              🏝 Add one
            </Button>
          </Empty>
        ) : (
          <div className="plrow qarow min-w-0 flex-[1_1_420px] md:flex-nowrap!">
            {needsIsle && (
              <Dropdown
                className="qaisle"
                ariaLabel={
                  kind === "pop" ? "Which island the residents live on" : "Which island the building is on"
                }
                title={
                  kind === "pop"
                    ? "Which island they live on. Its region decides which tiers are offered."
                    : "Which island it went up on. Its region decides what the box suggests."
                }
                value={isle}
                onChange={setIsle}
                options={islands.map((n) => ({ value: n, label: n }))}
              />
            )}
            {kind === "ship" && (
              <>
                <Suggest
                  options={types}
                  className="qatype"
                  placeholder={types.length ? "type…" : "type… e.g. trireme"}
                  value={type}
                  aria-label="Type of ship"
                  title="Which ship it is. Free text — the list is only the common ones."
                  onChange={(e) => setType(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") add();
                  }}
                />
              </>
            )}
            {kind === "pop" ? (
              <>
                <Input
                  className="qacount qanum"
                  type="number"
                  min={0}
                  step={10}
                  placeholder={tid ? String(curPop) : "how many"}
                  value={count}
                  aria-label="How many residents"
                  title="The tier's headcount, as the game shows it. This SETS the count — the box shows what it is now."
                  onChange={(e) => setCount(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") add();
                  }}
                />
                <Dropdown
                  className="qatier"
                  ariaLabel="Which tier of residents"
                  title="Which tier they are. Only the island's own region's tiers are offered."
                  placeholder="tier…"
                  value={tid}
                  onChange={setTid}
                  options={tiers.map((t) => ({ value: t.tid, label: t.lbl }))}
                />
              </>
            ) : (
              <Suggest
                options={kind === "building" ? buildings : []}
                className="qaname"
                placeholder={
                  kind === "ship" ? "Ship name (optional)" : "building… e.g. Sawmill"
                }
                value={name}
                aria-label={kind === "ship" ? "Name of the ship" : "Building to add"}
                title={
                  kind === "ship"
                    ? "Leave blank to add by type. Rename in Fleet."
                    : "Adding one you already have bumps its count, so pressing it four times is four sawmills."
                }
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                }}
              />
            )}
            {kind === "building" && (
              <>
                <Input
                  className="qacount"
                  type="number"
                  min={1}
                  placeholder="×1"
                  value={count}
                  aria-label="How many of it"
                  title="How many went up — ×4 adds four sawmills in one press."
                  onChange={(e) => setCount(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") add();
                  }}
                />
              </>
            )}
            <Button variant="outline"
              className="linkbtn qaadd"
              disabled={!canAdd}
              title={
                dupe
                  ? "You already have a ship by that name"
                  : kind === "pop"
                    ? "Set the count"
                    : "Add it"
              }
              onClick={add}
            >
              {kind === "pop" ? "✓ Set" : <><Fa icon={faPlus} className="mr-1.5" />Add</>}
            </Button>
          </div>
        )}
        {dupe && <div className="note qanote mt-0! basis-full">You already have a ship called that.</div>}
        {said && (
          <div className="note qasaid qanote mt-0! basis-full">
            ✓ {said.text} —{" "}
            <Button variant="outline" className="linkbtn" onClick={() => {
              if (said.island && visitIsland) visitIsland(said.island);
              else if (said.ship && visitShip) visitShip(said.ship);
              else go(said.tab);
            }}>
              {said.ship && visitShip ? "Edit " + said.ship : said.tab === "ships" ? "🚢 Ships" : said.island && visitIsland ? "View " + said.island : "🏝 Islands"}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

export default QuickAdd;
