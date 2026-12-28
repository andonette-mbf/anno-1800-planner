import { useState } from "react";
import { fmt } from "@/lib/data";
import type { Game } from "@/lib/games";
import { thinRow, type LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { isShort } from "./trackerShared";
import { GoodIcon, hasGoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const signed = (n: number) => (n > 1e-9 ? "+" : n < -1e-9 ? "−" : "") + fmt(Math.abs(n));

/** Build 174: the ledger as tiles, the way build 173 did the buildings. A row
 *  per good made an opened island very long; each good is now a small
 *  rectangle — its picture and its net t/min — and pressing one opens a
 *  popover with everything the row carried (makes / uses / net, trade chips,
 *  the export picker, "buy in"). A short good is bold with a dark edge, so
 *  the strip still reads at a glance. The whole row rides the tile's
 *  aria-label, which is also what the tests read. One popover at a time. */
export function LedgerTiles({ island: name, game, rows }: {
  island: string;
  game: Game;
  rows: LedgerRow[];
}) {
  const { data, addIslandLink, removeIslandLink, setIslandLinkCap, toggleIslandTrade } = useCompanion();
  const [open, setOpen] = useState<string | null>(null);
  const islands = data.islands || [];
  return (
    <div className="ledgtiles mt-1.5 flex flex-wrap gap-1.5">
      {rows.map((r) => {
        // A ticked link is removable and cappable here; a ship route is
        // edited in the Ships tab. Returns the link so the chip reads its cap.
        const manual = (from: string, to: string) =>
          (data.islandLinks || []).find(
            (l) =>
              l.good.toLowerCase() === r.name.toLowerCase() &&
              l.from.toLowerCase() === from.toLowerCase() &&
              l.to.toLowerCase() === to.toLowerCase()
          );
        const exportable = islands.filter(
          (o) => o !== name && !r.exp?.some((d) => d.to.toLowerCase() === o.toLowerCase())
        );
        const short = isShort(r);
        const thin = thinRow(r);
        const moves = !!(r.imp?.length || r.exp?.length || r.dockIn || r.dockOut);
        const label =
          `${r.name}: makes ${fmt(r.produced)}, uses ${fmt(r.used)}, net ${signed(r.net)} t/min` +
          (short ? " — short" : "") +
          (r.dockIn ? ` · Docklands +${fmt(r.dockIn)}` : "") +
          (r.dockOut ? ` · Docklands −${fmt(r.dockOut)}` : "") +
          (r.imp || []).map((i) => ` · 🚢← ${i.from} ${fmt(i.tpm)}`).join("") +
          (r.exp || []).map((e) => ` · 🚢→ ${e.to} ${fmt(e.tpm)}`).join("") +
          (thin ? " · ⚠ thin" : "") +
          (r.res != null ? ` · 👥 ${fmt(r.res)}` : "") +
          (r.traded ? " · bought in" : "");
        const marks = (moves ? "🚢" : "") + (r.traded ? "⚓" : "") + (thin ? "⚠" : "");
        const isOpen = open === r.name;
        return (
          <Popover
            key={r.name}
            open={isOpen}
            // Closing only ever clears THIS tile (the build-173 trap).
            onOpenChange={(v) => setOpen((cur) => (v ? r.name : cur === r.name ? null : cur))}
          >
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={
                  "ledgtile inline-flex h-auto min-w-11 flex-col items-center justify-center gap-0.5 px-1.5 py-1 leading-tight" +
                  (short ? " short border-2 border-foreground font-bold text-foreground" : " border-(color:--line) text-foreground") +
                  (r.final && !short ? " fin" : "") +
                  (isOpen ? " ring-2 ring-ring/50" : "")
                }
                aria-label={label}
                title={label + " · press for more"}
              >
                {hasGoodIcon(r.name, game) ? (
                  <GoodIcon name={r.name} game={game} size={22} />
                ) : (
                  <span className="max-w-28 text-[11px]">{r.name}</span>
                )}
                {short && hasGoodIcon(r.name, game) && <span className="text-xs">{r.name}</span>}
                <span className={"text-[11px] whitespace-nowrap" + (short ? " font-bold" : "")}>
                  {short && r.net > -0.005 ? "<0.01 short" : signed(r.net)}
                  {marks && <span className="ml-0.5 text-[9px]">{marks}</span>}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="ledgpop flex w-auto max-w-[min(92vw,26rem)] flex-col gap-1.5 p-2.5 text-xs"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <div className="flex items-center gap-1.5 text-[13px] font-bold">
                <GoodIcon name={r.name} game={game} />
                {r.name}
                {short && <span className="font-normal">⚠ short</span>}
              </div>
              <div className="text-muted-foreground">
                makes {r.produced > 0 ? `+${fmt(r.produced)}` : "0"} · uses{" "}
                {r.used > 0 ? `−${fmt(r.used)}` : "0"} · net{" "}
                <b className={short ? "text-foreground" : ""}>{signed(r.net)}</b> t/min
              </div>
              <div className="-ml-1.5 flex flex-wrap items-center gap-y-1.5">
                {!!r.dockIn && <span className="trchip">Docklands +{fmt(r.dockIn)}</span>}
                {!!r.dockOut && <span className="trchip">Docklands −{fmt(r.dockOut)}</span>}
                {r.imp?.map((i) =>
                  manual(i.from, name) ? (
                    <Button
                      key={i.from}
                      className="trchip"
                      title={`${fmt(i.tpm)} t/min imported from ${i.from}${i.tpm <= 0 ? " — nothing spare there to send right now" : ""} — press to unlink`}
                      onClick={() => removeIslandLink(r.name, i.from, name)}
                    >
                      🚢← {i.from} {fmt(i.tpm)} ✕
                    </Button>
                  ) : (
                    <span
                      key={i.from}
                      className="trchip"
                      title={`${fmt(i.tpm)} t/min arrives from ${i.from} by ship route — edit in the Ships tab`}
                    >
                      🚢← {i.from} {fmt(i.tpm)}
                    </span>
                  )
                )}
                {r.exp?.map((e) => {
                  const link = manual(name, e.to);
                  return link ? (
                    // Cappable: the box holds the link's cap; the grey
                    // placeholder is what actually moved ("everything spare"),
                    // a typed number is a ceiling.
                    <span
                      key={e.to}
                      className="trchip trcapchip"
                      title={`${fmt(e.tpm)} t/min exported to ${e.to}${e.tpm <= 0 ? " — no surplus to send right now" : ""}`}
                    >
                      🚢→ {e.to}{" "}
                      <Input
                        className="trcapin"
                        type="number"
                        min={0}
                        step={0.5}
                        value={link.tpm ?? ""}
                        placeholder={fmt(e.tpm)}
                        aria-label={`Cap on ${r.name} to ${e.to}`}
                        title={`At most this many t/min ride to ${e.to} — empty means everything spare, 0 keeps it all here`}
                        onChange={(ev) =>
                          setIslandLinkCap(
                            r.name,
                            name,
                            e.to,
                            ev.target.value === "" ? null : Math.max(0, Number(ev.target.value))
                          )
                        }
                      />
                      <Button
                        className="trcapx"
                        title={`Unlink ${r.name} to ${e.to}`}
                        onClick={() => removeIslandLink(r.name, name, e.to)}
                      >
                        ✕
                      </Button>
                    </span>
                  ) : (
                    <span
                      key={e.to}
                      className="trchip"
                      title={`${fmt(e.tpm)} t/min ships to ${e.to} by route — edit in the Ships tab`}
                    >
                      🚢→ {e.to} {fmt(e.tpm)}
                    </span>
                  );
                })}
                {thin && (
                  <span
                    className="trchip thin"
                    title="Covered, but with less than a tenth to spare — the next street of houses puts it short"
                  >
                    ⚠ thin
                  </span>
                )}
                {r.res != null && (
                  <span
                    className="trchip"
                    title={`Residents here eat ${fmt(r.res)} t/min of this — the 👥 counts × per-resident need rates`}
                  >
                    👥 {fmt(r.res)}
                  </span>
                )}
                {/* ⚓ (build 132) — bought in from off the map: the third
                    answer to a shortfall beside building and shipping. Stays
                    on show once ticked, so it can be unticked. */}
                {(r.net < -1e-9 || r.traded) && (
                  <Label
                    className={"trbuy" + (r.traded ? " on" : "")}
                    title={
                      r.traded
                        ? `${r.name} is bought in — this ledger stops asking you to build or ship it. Untick to hear about it again.`
                        : `Tick if you buy ${r.name} in — a Docklands contract, say — and this good stops counting as short`
                    }
                  >
                    <Checkbox
                      checked={!!r.traded}
                      aria-label={`${r.name} bought in from outside ${name}`}
                      className="size-[11px] rounded-[2px]"
                      onCheckedChange={() => toggleIslandTrade(name, r.name)}
                    />
                    {r.traded ? "bought in" : "buy in"}
                  </Label>
                )}
                {r.net > 1e-9 && exportable.length > 0 && (
                  <Dropdown
                    className="trlink"
                    ariaLabel={`Export ${r.name} to another island`}
                    title={`Surplus ${r.name} — link it to the island that imports it, and that ledger stops alarming`}
                    placeholder="→ export…"
                    value=""
                    onChange={(v) => v && addIslandLink(r.name, name, v)}
                    options={exportable.map((o) => ({ value: o, label: o }))}
                  />
                )}
              </div>
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}
