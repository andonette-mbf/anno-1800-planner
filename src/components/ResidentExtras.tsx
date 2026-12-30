// Build 164 — the rest of what decides whether residents are fed, on the
// Tasks page's 👥 Residents card, right under the headcount boxes:
//   · houses per tier — Anno 1800 charges consumption per residence at full
//     capacity, not per resident, so part-empty houses eat more than their
//     headcount suggests (see `residentUse` in ledger.ts);
//   · the lifestyle-needs switch for this island (the same setting as
//     "Supply priorities" on the island card);
//   · which residents' goods are short, and which are only just covered.
// Threshold games (1800) only: that is where the per-house rule comes from.
import { useId, useState, type ReactNode } from "react";
import {
  Fa, faArrowUp, faPlus, faHouse, faWheatAwn, faHammer, faPalette, faGears, faCoins,
  faGraduationCap, faSuitcaseRolling, faSeedling, faIndustry, faMasksTheater, faCompass,
  faScrewdriverWrench, faPaw, faScroll, faLeaf, faWater, faUsers, faFire, faHorse,
  faScaleBalanced, faLandmark, faShip, faCrown,
} from "@/lib/fa";
import portraits from "@/lib/tierIcons.json";
import { houseAddition, upgradeSource } from "@/lib/houseAddition";
import { fmt } from "@/lib/data";
import { DATASETS } from "@/lib/dataset";
import type { Game } from "@/lib/games";
import { GoodIcon } from "./GoodIcon";
import { isShort } from "./trackerShared";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { AddHouses } from "./AddHouses";
import { estimatePop } from "@/lib/headcount";
import { QUARTERS, THIN, thinRow, type IslandSupply, type LedgerRow } from "@/lib/ledger";
import { useCompanion, type PopCfg } from "@/lib/store";
import type { WorkRow } from "@/lib/workforce";
import { POLICY_SOCKET, policiesFor } from "@/lib/policies";
import { tierLine } from "@/lib/progression";
import { Dropdown } from "./ui/Dropdown";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const tierIcons: Record<string, typeof faHouse> = {
  farmers: faWheatAwn, workers: faHammer, artisans: faPalette, engineers: faGears,
  investors: faCoins, scholars: faGraduationCap, tourists: faSuitcaseRolling,
  jornaleros: faSeedling, obreros: faIndustry, artista: faMasksTheater,
  explorers: faCompass, technicians: faScrewdriverWrench, shepherds: faPaw, elders: faScroll,
  liberti: faLeaf, waders: faWater, plebeians: faUsers, smiths: faFire, equites: faHorse,
  aldermen: faScaleBalanced, patricians: faLandmark, mercators: faShip, nobles: faCrown,
};

const portraitSets: Partial<Record<Game, Record<string, string>>> = portraits;

function TierPortrait({ game, tier }: { game: Game; tier: string }) {
  const src = portraitSets[game]?.[tier];
  const [failed, setFailed] = useState("");
  if (!src || failed === src) return <Fa icon={tierIcons[tier] ?? faHouse} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} width={32} height={32} alt="" aria-hidden onError={() => setFailed(src)} />;
}

// A good can be basic for one tier and optional for another (e.g. Soap).
// The ledger's consumers already reflect unlocks and the island selection.
function LifestyleSummary({ island, tiers, rows, cfg }: {
  island: string; tiers: { tid: string; lbl: string }[]; rows: LedgerRow[]; cfg: PopCfg;
}) {
  const mode = cfg.supply?.[island]?.lifestyle ?? (cfg.lifestyle ? "all" : []);
  const setting = mode === "all" ? "All unlocked" : mode === "local" ? "Local only" :
    mode.length ? "Selected goods" : "Off";
  const ds = DATASETS.anno1800;
  const groups = tiers.map(({tid, lbl}) => {
    const lifestyle = new Set(Object.entries(ds.pop[tid]?.n || {})
      .filter(([, need]) => need[1] === 2).map(([id]) => ds.goods[id]?.name));
    const active = rows.filter(r => lifestyle.has(r.name) &&
      r.consumers?.some(c => c.tier === tid && c.tpm > 0)).sort((a,b) => a.name.localeCompare(b.name));
    return { tid, lbl, active };
  });
  const count = groups.reduce((sum, group) => sum + group.active.length, 0);
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" className="tierToggle" aria-label={`Lifestyle needs on ${island}`}>
        Lifestyle · {setting === "Off" ? "Off" : count + " on"}
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label={`Active lifestyle needs on ${island}`} collisionPadding={10}
      className="w-80 max-w-[calc(100vw-20px)] max-h-[min(70vh,var(--radix-popover-content-available-height))] overflow-y-auto text-sm">
      <div className="flex justify-between items-center gap-2">
        <strong>{island} · Lifestyle</strong><span className="muted text-xs">{setting}</span>
      </div>
      {groups.map(({tid, lbl, active}) => <section key={tid} aria-label={lbl} className="mt-3">
        <div className="flex items-center gap-2 font-semibold"><TierPortrait game="anno1800" tier={tid} />{lbl}</div>
        {active.length ? active.map(row => <div key={row.name} className="flex items-center gap-2 pl-10 py-1">
          <GoodIcon game="anno1800" name={row.name} size={18} />{row.name}
          <span className={`ml-auto text-xs ${isShort(row) ? "font-bold" : "muted"}`}>
            {isShort(row) ? "Short" : "Covered"}
          </span>
        </div>) : <div className="muted pl-10 text-xs">None on</div>}
      </section>)}
      <div className="mt-3 muted text-xs">Change goods under Edit details → Supply priorities and consumption on the island.</div>
    </PopoverContent>
  </Popover>;
}

export function GrowthControls({ name, tiers }: { name: string; tiers: { tid: string; lbl: string }[] }) {
  const { data, game, setIslandSetup, setIslandItem } = useCompanion();
  const growth = data.islandSetups?.[name]?.growth;
  const line = tierLine(data, name);
  const cap = growth?.cap;
  const label = tiers.find(t => t.tid === cap)?.lbl ?? cap;
  return <>
    {data.islandSetups?.[name]?.hold && <span className="muted text-xs">Housing on Hold · Edit in Overview</span>}
    {line.length > 1 && (
      <Dropdown
        className="planlink taskpopcap"
        ariaLabel={`Highest tier to grow ${name} to`}
        title="How far this island should grow. Tasks for anything above it leave the to-do list — nothing is deleted, raise it later and they come back."
        value={cap || ""}
        onChange={(v) =>
          setIslandSetup(name, {
            growth: { ...growth, cap: v || undefined, capCount: v === cap ? growth?.capCount : undefined },
          })
        }
        options={[
          { value: "", label: "Grows to: any tier" },
          ...line.map((t, k) => ({
            value: t,
            label: `Grows to: ${tiers.find((x) => x.tid === t)?.lbl || t}${k === 0 ? " only" : ""}`,
          })),
        ]}
      />
    )}
    {cap && line.includes(cap) && <label className="inline-flex items-center gap-1 text-xs">
      Max {label}
      <Input className="w-24!" type="number" min={1} max={10000000} step={1}
        aria-label={`Population cap for ${label} on ${name}`}
        title="Stops growth goals at this number. Supply and staffing still use actual counts. Clear for no numeric limit."
        key={`${name}:${cap}:${growth?.capCount}`} defaultValue={growth?.capCount ?? ""} placeholder="No limit"
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={e => {
          const input = e.currentTarget;
          if (!input.validity.valid) {
            input.value = String(growth?.capCount ?? "");
            return;
          }
          const capCount = input.value ? input.valueAsNumber : undefined;
          if (capCount !== growth?.capCount) setIslandSetup(name, { growth: { ...growth, capCount } });
        }} />
    </label>}
    {policiesFor(game, data.islandRegions?.[name] || "").map((p) => {
      const on = (data.islandItems?.[name]?.[POLICY_SOCKET] || []).includes(p.name);
      return (
        <Chip
          key={p.name}
          on={on}
          className="taskpoppolicy"
          aria-label={`${p.name} on ${name}`}
          title={`${p.name}: residents here eat ${Math.round(p.less * 100)}% less ${p.goods.join(", ")}. Press when ${name}'s hacienda runs it.`}
          onClick={() => setIslandItem(name, POLICY_SOCKET, p.name, !on)}
        >
          {p.chip} {on ? "on" : "off"}
        </Chip>
      );
    })}
  </>;
}

export function ResidentExtras({ game, island, tiers, pop, houses, setHouses, quarters = {}, setQuarters, cfg, setPopCfg, rows, controls, work, shared, built, housingOnly, compact = false }: {
  compact?: boolean;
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
}) {
  const { data, saveId, addHouses } = useCompanion();
  const housingId = useId();
  const scope = JSON.stringify([game, saveId, island]);
  const [correction, setCorrection] = useState("");
  const correcting = !compact && correction === scope;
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
  const [totals, setTotals] = useState<Record<string, string> | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const increase = (tier: string, count = 1) => {
    setWarning(undefined);
    const source = upgradeSource(data, game, island, tier);
    if (!correcting && source && count > source.available) {
      setWarning({ scope, message: `Only ${source.available} ${source.label} houses available to upgrade.` });
      return;
    }
    if (!correcting && !houses[tier] && pop[tier] && !quarters[tier]) {
      // An imported headcount is not a zero-house neighbourhood.
      const preview = houseAddition(data, game, island, tier, count);
      if (!preview?.increase) {
        setWarning({ scope, message: "Enter the existing house count under Resident details first." });
        return;
      }
      addHouses(island, tier, count);
    } else if (source && !correcting) {
      // Read the current totals inside the store for each successive click.
      addHouses(island, tier, count);
    } else editTotal(tier, (houses[tier] || 0) + count);
    setAmounts(prev => ({ ...prev, [tier]: "1" }));
  };
  const arrow = ({ tid, lbl }: { tid: string; lbl: string }) => {
    const source = !correcting && upgradeSource(data, game, island, tid);
    const action = source ? `Upgrade one house from ${source.label} to ${lbl}` : `Add one house for ${lbl}`;
    return <Button variant="outline" title={action} aria-label={`${action} on ${island}`}
      onClick={() => increase(tid)}>↑</Button>;
  };
  if (compact) {
    if (totals) {
      const valid = Object.values(totals).every(v => v !== "" && Number.isSafeInteger(Number(v)) && Number(v) >= 0);
      const save = () => {
        if (!valid) return;
        const next = { ...houses };
        for (const [tid, value] of Object.entries(totals)) {
          if (Number(value)) next[tid] = Number(value);
          else delete next[tid];
        }
        if (Object.keys(totals).length) setHouses(next);
        setTotals(null);
      };
      return <div className="houseStrip" role="group" aria-label={`Correct totals on ${island}`}>
        {tiers.map(({ tid, lbl }) => <label className="flex items-center gap-1" key={tid}>
          {lbl}
          <Input className="w-16! px-1! py-1!" type="number" min={0} step={1} inputMode="numeric"
            aria-label={`Correct ${lbl} houses on ${island}`} value={totals[tid] ?? houses[tid] ?? 0}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setTotals({ ...totals, [tid]: e.target.value })}
            onKeyDown={e => {
              if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) save(); }
              if (e.key === "Escape") setTotals(null);
            }} />
        </label>)}
        <Button variant="outline" disabled={!valid} onClick={save}>Save totals</Button>
        <Button variant="ghost" onClick={() => setTotals(null)}>Cancel</Button>
        {!valid && <span role="alert">Enter a whole number of houses, or 0 to clear.</span>}
      </div>;
    }
    // Special residences can be occupied without advancing the regional ladder.
    const occupied = (id: string) => houses[id] > 0 || pop[id] > 0 || quarters[id] > 0;
    const line = game === "anno1800" ? tierLine(data, island) : tiers.map(t => t.tid);
    const next = line[line.reduce((last, id, i) => occupied(id) ? i : last, -1) + 1];
    const visible = tiers.filter(t => occupied(t.tid) || t.tid === next);
    return <>
      <div className="houseStrip" role="group" aria-label={`Housing on ${island}`}>
          {(showAll ? tiers : visible).map(({ tid, lbl }) => {
            const source = upgradeSource(data, game, island, tid);
            const inputId = housingId + "-" + tid;
            const amount = amounts[tid] ?? "1";
            const n = Number(amount);
            const valid = Number.isSafeInteger(n) && n > 0 && n <= 1000000;
            const submit = () => { if (valid) increase(tid, n); };
            const action = source ? `Upgrade from ${source.label} to ${lbl}` : `Build houses for ${lbl}`;
            const preview = source && valid && n <= source.available && !source.inferred &&
              (houses[tid] || !pop[tid]) ? `After upgrade · ${source.label} ${source.available} → ${source.available - n} · ${lbl} ${houses[tid] || 0} → ${(houses[tid] || 0) + n}` : "";
            const hintId = preview ? inputId + "-preview" : undefined;
            return <div className="houseTier" key={tid}>
                <label className="houseLabel" title={lbl + " · Select quantity"} htmlFor={inputId}>
                  <TierPortrait game={game} tier={tid} />
                  <span className="houseName">{lbl}</span>
                  <span className="houseCount" aria-live="polite">{houses[tid] ?? (pop[tid] && !quarters[tid] ? "—" : 0)}<span className="sr-only"> built</span></span>
                </label>
                <Input id={inputId} title={action + " · Type a quantity and press Enter"} className="w-10! shrink-0 px-1! py-1! text-center" type="number" min={1} max={1000000} step={1} inputMode="numeric"
                  aria-label={`Quantity for ${lbl} on ${island}`} aria-describedby={hintId} value={amount}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => {
                    const value = e.target.value;
                    setAmounts(prev => ({ ...prev, [tid]: value }));
                    setWarning(undefined);
                  }}
                  onKeyDown={e => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (!e.repeat) { submit(); e.currentTarget.select(); }
                  }} />
                <Button variant="step" className="size-[30px]! text-[14px]!" aria-describedby={hintId} title={preview ? undefined : action} aria-label={`${action} on ${island}`}
                  disabled={!valid} onClick={submit}><Fa icon={source ? faArrowUp : faPlus} /></Button>
                {preview && <span id={hintId} role="tooltip" className="housePreview">{preview}</span>}
              </div>;
          })}
      </div>
      {warning?.scope === scope && <p role="alert">{warning.message}</p>}
      {game === "anno1800" && tiers.some(t => occupied(t.tid)) &&
        <LifestyleSummary island={island} tiers={tiers.filter(t => occupied(t.tid))} rows={rows} cfg={cfg} />}
      <Button className="tierToggle" variant="ghost" onClick={() => {
        setWarning(undefined);
        setTotals({});
      }}>Correct totals</Button>
      {visible.length < tiers.length && <Button className="tierToggle" variant="ghost" aria-expanded={showAll}
        onClick={() => setShowAll(v => !v)}>{showAll ? "Show fewer tiers" : "Show other tiers"}</Button>}
    </>;
  }
  if (game === "anno117") return <>
    {warning?.scope === scope && <p role="alert">{warning.message}</p>}
    <p className="muted text-xs">Enter houses for demand. Residents track occupancy. Tiers without a house count are excluded from current demand.</p>
    <div className="ipopedit">{tiers.map(t=><div key={t.tid} className="ipoptier">{t.lbl} houses
      <Input onKeyDown={e => { if (e.key === "ArrowUp") { e.preventDefault(); increase(t.tid); } }} aria-label={t.lbl+" houses on "+island} type="number" min={0} step={1}
        value={houses[t.tid]||""} onChange={e=>{const next={...houses};const n=Math.floor(Number(e.target.value));if(n>0)next[t.tid]=n;else delete next[t.tid];setHouses(next)}}/>
    {arrow(t)}</div>)}</div>
    <AddHouses island={island} tiers={tiers} />{controls}
  </>;
  const lived =
    DATASETS[game].needsModel === "thresholds"
      ? tiers.filter((t) => pop[t.tid] > 0 || houses[t.tid] > 0 || quarters[t.tid] > 0)
      : [];
  // Build 197: a house box is also offered for the next tier up (or the first,
  // on an island nobody lives on) — typing houses is now a way IN: the app
  // works the headcount out from them.
  const top = Math.max(-1, ...lived.map((t) => tiers.indexOf(t)));
  const next = DATASETS[game].needsModel === "thresholds" && built ? tiers[top + 1] : undefined;
  // Keep lower tiers available after upgrading the last home of a tier.
  const boxes = housingOnly ? tiers : next ? [...lived, next] : lived;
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
        {housingOnly && <LifestyleSummary island={island} tiers={lived} rows={rows} cfg={cfg} />}
        <Chip on={correcting} onClick={() => { setCorrection(correcting ? "" : scope); setWarning(undefined); }}>Correct totals</Chip>
        <span>{correcting ? "Editing counts only. No houses will move." :
          "Increasing a higher tier upgrades the difference from the previous tier. Press Enter or leave the box."}</span>
      </div>}
      {warning?.scope === scope && <p role="alert">{warning.message}</p>}
      <div className="ipopedit">
        {boxes.map((t) => (
          <div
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
                if (e.key === "ArrowUp" && !(draft?.scope === scope && draft.tier === t.tid)) {
                  e.preventDefault();
                  increase(t.tid);
                }
                if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === "Escape") setDraft(undefined);
              }}
            />
            {arrow(t)}
          </div>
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
      <HousingDetails compact={housingOnly}>
      <AddHouses island={island} tiers={tiers} />
      {built && lived.filter(t => houses[t.tid] && !quarters[t.tid]).map(t => {
        const active = rows.filter(r => r.consumers?.some(c => c.tier === t.tid));
        const e = estimatePop(game, t.tid, houses[t.tid], active, built);
        const recorded = pop[t.tid] || 0;
        if (!e || !recorded) return null;
        if (recorded < e.est) return <p className="taskpopest text-sm" key={t.tid}>
          <strong>{e.est - recorded} fewer {t.lbl} than expected.</strong> Check deliveries and service access if the houses have stopped filling.
        </p>;
        if (recorded === e.est) return null;
        const gaps = e.short.filter(s => active.some(r => r.name === s.name));
        return <p className="taskpopest text-sm" key={t.tid}>
          <strong>Check supply · about {recorded - e.est} {t.lbl} short of plan.</strong>{" "}
          {gaps.map(s => s.name + " " + Math.round(s.share * 100) + "%").join(" · ") || "Check services and deliveries."}
        </p>;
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
      </HousingDetails>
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
      </>}
      {/* Build 177: who staffs the buildings — needed beside living here. */}
      {!!work?.length && (
        <p
          className="taskpopwork text-[12px] mt-1.5 mb-0"
          title="Jobs at running buildings and available workforce, including any expansion bonus. Items and tractor barns that change workforce are not counted."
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
    </div>
  );
}

function HousingDetails({ compact, children }: { compact?: boolean; children: ReactNode }) {
  return compact ? <details className="text-sm mt-2">
    <summary>Add multiple houses and check occupancy</summary>
    {children}
  </details> : <>{children}</>;
}
