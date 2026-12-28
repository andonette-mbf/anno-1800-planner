// Build 164 — the rest of what decides whether residents are fed, on the
// Tasks page's 👥 Residents card, right under the headcount boxes:
//   · houses per tier — Anno 1800 charges consumption per residence at full
//     capacity, not per resident, so part-empty houses eat more than their
//     headcount suggests (see `residentUse` in ledger.ts);
//   · the lifestyle-needs switch for this island (the same setting as
//     "Supply priorities" on the island card);
//   · which residents' goods are short, and which are only just covered.
// Threshold games (1800) only: that is where the per-house rule comes from.
import { useState, type ReactNode } from "react";
import { upgradeSource } from "@/lib/houseAddition";
import { fmt } from "@/lib/data";
import { DATASETS } from "@/lib/dataset";
import type { Game } from "@/lib/games";
import { AddHouses } from "./AddHouses";
import { estimatePop } from "@/lib/headcount";
import { QUARTERS, THIN, thinRow, type IslandSupply, type LedgerRow } from "@/lib/ledger";
import { useCompanion, type PopCfg } from "@/lib/store";
import type { WorkRow } from "@/lib/workforce";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function ResidentExtras({ game, island, tiers, pop, houses, setHouses, quarters = {}, setQuarters, cfg, setPopCfg, rows, controls, work, shared, built, onUse, housingOnly }: {
  housingOnly?: boolean;
  game: Game;
  island: string;
  tiers: { tid: string; lbl: string }[];
  pop: Record<string, number>;
  houses: Record<string, number>;
  setHouses: (houses: Record<string, number>) => void;
  /** Build 185: tier id → hacienda quarters, typed beside the plain houses. */
  quarters?: Record<string, number>;
  setQuarters?: (quarters: Record<string, number>) => void;
  cfg: PopCfg;
  setPopCfg: (patch: Partial<PopCfg>) => void;
  rows: LedgerRow[];
  /** Build 167: the island's other switches (⏸ pause, the cap) — they share
   *  the lifestyle chips' row, and show alone on an island nobody lives on. */
  controls?: ReactNode;
  /** Build 177: workers the island's running buildings need, per tier. */
  work?: WorkRow[];
  /** Build 215: the OTHER islands this one commutes with — `work` is then the
   *  whole network added up. Empty or absent = this island alone. */
  shared?: string[];
  /** Build 197: the island's ticked, running inventory lines by name — the
   *  estimate reads services (School, University…) off it. */
  built?: string[];
  /** Write an estimate into the headcount box. */
  onUse?: (tid: string, n: number) => void;
}) {
  const { data, saveId, addHouses } = useCompanion();
  const estimated = data.islandSetups[island]?.estimatedPop;
  const scope = JSON.stringify([game, saveId, island]);
  const [correction, setCorrection] = useState("");
  const correcting = correction === scope;
  const [draft, setDraft] = useState<{ scope: string; tier: string; value: string }>();
  const [warning, setWarning] = useState<{ scope: string; message: string }>();
  const editTotal = (tier: string, n: number) => {
    const next = { ...houses };
    if (n > 0) next[tier] = n;
    else delete next[tier];
    setHouses(next);
  };
  // Commit the final number once. Typing 10 must not move 1 home and
  // then another 10, or treat a temporary blank as a reset to zero.
  const commit = (tier: string) => {
    if (draft?.scope !== scope || draft.tier !== tier) return;
    setDraft(undefined);
    const total = Number(draft.value);
    const previous = houses[tier] || 0;
    if (total === previous) return;
    const source = upgradeSource(data, game, island, tier);
    if (!Number.isSafeInteger(total) || total < 0) {
      setWarning({ scope, message: "Enter a whole number of houses." });
    } else if (!source || correcting || total < previous) {
      editTotal(tier, total);
    } else if (total - previous > source.available) {
      setWarning({ scope, message: `Only ${source.available} ordinary houses available to upgrade from ${source.label}. Check the count or use Correct totals.` });
    } else {
      addHouses(island, tier, total - previous, previous);
    }
  };
  const lived =
    DATASETS[game].needsModel === "thresholds"
      ? tiers.filter((t) => pop[t.tid] > 0 || houses[t.tid] > 0 || quarters[t.tid] > 0)
      : [];
  // Build 197: a house box is also offered for the next tier up (or the first,
  // on an island nobody lives on) — typing houses is now a way IN: the app
  // works the headcount out from them.
  const top = Math.max(-1, ...lived.map((t) => tiers.indexOf(t)));
  const next = DATASETS[game].needsModel === "thresholds" && built ? tiers[top + 1] : undefined;
  const boxes = next ? [...lived, next] : lived;
  if (!boxes.length)
    return <><AddHouses island={island} tiers={tiers} />
      {controls && <div className="chips taskpopctl mt-1.5 items-center">{controls}</div>}</>;
  const full = (tid: string) => DATASETS[game].pop[tid]?.housed || 0;
  const hac = (tid: string) => (setQuarters ? QUARTERS[game]?.[tid] : undefined);
  const names = (ids: string[]) => ids.map((g) => DATASETS[game].goods[g]?.name || g).join(" and ");
  const supply: IslandSupply = cfg.supply?.[island] ?? {
    basic: true, wants: "all", lifestyle: cfg.lifestyle ? "all" : [],
  };
  const local = supply.lifestyle === "local";
  const life = supply.lifestyle === "all" || supply.lifestyle.length > 0;
  // Build 167: under 0.005 t/min prints as "-0" — not a shortage worth a line.
  const short = rows.filter((r) => r.res && !r.traded && r.net <= -0.005);
  const thin = rows.filter(thinRow);
  return (
    <div className="taskpopmore">
      {game === "anno1800" && <div className="flex flex-wrap items-center gap-2 text-xs">
        <Chip on={correcting} onClick={() => { setCorrection(correcting ? "" : scope); setWarning(undefined); }}>Correct totals</Chip>
        <span>{correcting ? "Editing counts only. No houses will move." :
          "Increasing a higher tier upgrades the difference from the previous tier. Press Enter or leave the box."}</span>
      </div>}
      {warning?.scope === scope && <p role="alert">{warning.message}</p>}
      <div className="ipopedit">
        {boxes.map((t) => (
          <Label
            className="ipoptier"
            key={t.tid}
            title={`A ${t.lbl.replace(/s$/, "")} house eats as if all ${full(t.tid)} lived in it, however many do`}
          >
            {t.lbl.replace(/s$/, "")} houses
            <Input
              type="number"
              min={0}
              step={1}
              placeholder="0"
              aria-label={`${t.lbl} houses on ${island}`}
              value={draft?.scope === scope && draft.tier === t.tid ? draft.value : houses[t.tid] || ""}
              onChange={e => {
                setWarning(undefined);
                if (correcting || !upgradeSource(data, game, island, t.tid)) {
                  editTotal(t.tid, Math.max(0, Math.floor(Number(e.target.value)) || 0));
                } else setDraft({ scope, tier: t.tid, value: e.target.value });
              }}
              onBlur={() => commit(t.tid)}
              onKeyDown={e => {
                if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === "Escape") setDraft(undefined);
              }}
            />
          </Label>
        ))}
        {lived.filter((t) => hac(t.tid)).map((t) => (
          <Label
            className="ipoptier"
            key={`q${t.tid}`}
            title={`Hacienda quarters hold ${hac(t.tid)!.cap} ${t.lbl}, not ${full(t.tid)}${hac(t.tid)!.only.length ? `, and also want ${names(hac(t.tid)!.only)}` : ""}. Count them here, not under houses`}
          >
            Hacienda {t.lbl.replace(/s$/, "")} quarters
            <Input
              type="number"
              min={0}
              step={1}
              placeholder="0"
              aria-label={`${t.lbl} hacienda quarters on ${island}`}
              value={quarters[t.tid] || ""}
              onChange={(e) => {
                const n = Math.max(0, Math.floor(Number(e.target.value)) || 0);
                const next = { ...quarters };
                if (n > 0) next[t.tid] = n;
                else delete next[t.tid];
                setQuarters!(next);
              }}
            />
          </Label>
        ))}
      </div>
      <AddHouses island={island} tiers={tiers} />
      {/* Build 197: the headcount, worked out from the houses and what the
          island actually supplies. Offered, never written unasked — the
          number drives unlock tasks. Skipped where hacienda quarters are
          typed (they hold a different number) and when it already agrees. */}
      {built && boxes.filter((t) => houses[t.tid] > 0 && !(quarters[t.tid] > 0)).map((t) => {
        const e = estimatePop(game, t.tid, houses[t.tid], rows, built);
        if (!e) return null;
        const repair = e.repairs.length > 0;
        if (!repair && (e.est === (pop[t.tid] || 0) || (estimated?.[t.tid] && estimated[t.tid] === pop[t.tid]))) return null;
        const one = t.lbl.replace(/s$/, "");
        const pct = (x: number) => `${Math.round(x * 100)}%`;
        const why = e.short.length
          ? `${fmt(e.perHouse, 1)} of ${e.full} per house — ${e.short
              .map((x) => (x.share > 0 ? `${x.name} only ${pct(x.share)} supplied` : `no ${x.name}`))
              .join(", ")}`
          : `every basic need met, ${e.full} per house${e.extra > 0 ? ` plus ${fmt(e.extra, 1)} from lifestyle needs` : ""}`;
        return (
          <p className="taskpopest m-0 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]" key={`e${t.tid}`}>
            <span>
              {repair && <strong>Target {fmt(e.target, 0)} {t.lbl} after restoring {e.repairs.join(" and ")}. </strong>}
              <strong>About {fmt(e.est, 0)} {t.lbl}</strong> by the houses: {fmt(houses[t.tid], 0)} {one} houses, {why}.
              {e.assumed.length > 0 && ` Assumes ${e.assumed.join(" and ")} within reach.`}
              {pop[t.tid] > 0 && ` You have ${fmt(pop[t.tid], 0)} typed.`}
            </span>
            {onUse && e.est !== pop[t.tid] && (
              <Button
                variant="outline"
                className="taskpopuse py-1! text-[12px]!"
                aria-label={`Set ${t.lbl} on ${island} to ${e.est}`}
                onClick={() => onUse(t.tid, e.est)}
              >
                Use {fmt(e.est, 0)}{repair ? " now" : ""}
              </Button>
            )}
          </p>
        );
      })}
      {lived.filter((t) => (houses[t.tid] > 0 || (hac(t.tid) && quarters[t.tid] > 0)) && pop[t.tid] > 0).map((t) => {
        const q = hac(t.tid) ? quarters[t.tid] || 0 : 0;
        const h = houses[t.tid] || 0;
        const cap = h ? h * full(t.tid) + q * (hac(t.tid)?.cap || 0) : Math.max(pop[t.tid], q * (hac(t.tid)?.cap || 0));
        return (
          <p className="muted taskpophouses text-[12px] mt-1.5 mb-0" key={t.tid}>
            {/* Build 211: one short line. More people than the houses' base
                capacity is normal (lifestyle needs add residents), fewer means
                the houses are not full — either way the houses eat for their
                capacity, and that is all the line says. */}
            {[h && `${fmt(h, 0)} houses`, q && `${fmt(q, 0)} quarters`].filter(Boolean).join(" + ")}
            {` eat as ${fmt(cap, 0)} ${t.lbl}.`}
            {q > 0 && hac(t.tid)!.only.length > 0 && ` Quarters only: ${names(hac(t.tid)!.only)}.`}
          </p>
        );
      })}
      {lived.filter((t) => hac(t.tid)?.only.length && pop[t.tid] > 0 && !(quarters[t.tid] > 0)).map((t) => (
        <p className="muted taskpopnoquarters text-[12px] mt-1.5 mb-0" key={`nq${t.tid}`}>
          {t.lbl}: no quarters typed, so no {names(hac(t.tid)!.only).replace(" and ", " or ")}.
        </p>
      ))}
      {/* Build 179: with no house count the app can only go by headcount,
          which reads LOW whenever houses are not full — say so, where the
          boxes are. */}
      {lived.some((t) => pop[t.tid] > 0 && !(houses[t.tid] > 0)) && (
        <p className="taskpopnohouses text-[12px] mt-1.5 mb-0">
          <strong>Needs are charged per house, not per resident.</strong>{" "}
          <span className="muted">
            Type{" "}
            {lived
              .filter((t) => pop[t.tid] > 0 && !(houses[t.tid] > 0))
              .map((t) => `${t.lbl.replace(/s$/, "")} houses (at least ${Math.ceil(pop[t.tid] / (full(t.tid) || 1))})`)
              .join(" and ")}{" "}
            above.
          </span>
        </p>
      )}
      {!housingOnly && <>
      <div className="chips taskpopctl mt-1.5 items-center">
        {controls}
        <Chip
          on={life}
          aria-label={`Count lifestyle needs on ${island}`}
          title={
            life
              ? `Lifestyle needs are counted on ${island}, each one from the moment your save unlocks it — press to leave them out. Pick individual goods under Supply priorities on the island.`
              : `Lifestyle needs are left out on ${island} — press to count them as they unlock`
          }
          onClick={() =>
            setPopCfg({
              supply: { ...cfg.supply, [island]: { ...supply, lifestyle: life ? [] : "all" } },
            })
          }
        >
          Lifestyle needs {life ? (supply.lifestyle === "all" || local ? "on" : "· some") : "off"}
        </Chip>
        {/* Build 165: only what this island's region can make — no shipping in. */}
        {life && (
          <Chip
            on={local}
            aria-label={`Local lifestyle needs only on ${island}`}
            title={
              local
                ? `Only lifestyle goods ${island}'s own region can make are counted — press to count them all`
                : `Count only the lifestyle goods ${island}'s own region can make`
            }
            onClick={() =>
              setPopCfg({
                supply: { ...cfg.supply, [island]: { ...supply, lifestyle: local ? "all" : "local" } },
              })
            }
          >
            Local only
          </Chip>
        )}
      </div>
      {/* Build 177: who staffs the buildings — needed beside living here. */}
      {!!work?.length && (
        <p
          className="taskpopwork text-[12px] mt-1.5 mb-0"
          title="Workers your running buildings need, beside who lives here (one resident is one worker). Items and tractor barns that change workforce are not counted."
        >
          {shared?.length ? `Workforce, shared with ${shared.join(", ")}: ` : "Workforce: "}
          {work.map((w, i) => {
            const over = w.need > w.have;
            const body = `${w.lbl} ${fmt(w.need, 0)} needed / ${fmt(w.have, 0)} ${shared?.length ? "in all" : "here"}`;
            return (
              <span key={w.tier} className={over ? "" : "muted"}>
                {i > 0 && " · "}
                {over ? <strong>⚠ {body} — {fmt(w.need - w.have, 0)} short{w.have > 0 ? `, so those buildings run at about ${Math.round((w.have / w.need) * 100)}%` : ""}</strong> : body}
              </span>
            );
          })}
        </p>
      )}
      {short.length > 0 && (
        <p className="taskpopshort text-[12px] mt-1.5 mb-0">
          <strong>
            ⚠ Short: {short.map((r) => `${r.name} ${fmt(r.net)}`).join(" · ")}
          </strong>{" "}
          <span className="muted">t/min</span>
        </p>
      )}
      {thin.length > 0 && (
        <p
          className="taskpopthin text-[12px] mt-1.5 mb-0"
          title={`Covered, but with less than ${THIN * 100}% to spare — the next street of houses puts it short`}
        >
          ⚠ Running thin:{" "}
          {thin
            .map((r) => `${r.name} +${fmt(r.net)} (${Math.round((r.net / r.used) * 100)}% spare)`)
            .join(" · ")}
        </p>
      )}
      </>}
    </div>
  );
}
