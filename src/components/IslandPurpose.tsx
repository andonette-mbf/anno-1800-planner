import { useMemo, useState } from "react";
import { siloLabel } from "./trackerShared";
import { fmt, POP } from "@/lib/data";
import type { IslandPurpose } from "@/lib/islandSetup";
import { needLimit } from "@/lib/needLimit";
import { localOutputs, needOptions, productionPlan } from "@/lib/productionPlan";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

export type PurposeDraft = { good: string; amount: string; through: string };
export const blankPurpose: PurposeDraft = { good: "", amount: "1", through: "" };
export const validPurpose = (d: PurposeDraft) =>
  !d.good || (Number.isFinite(+d.amount) && +d.amount > 0 && +d.amount <= 100000);
export function purposeFrom(d: PurposeDraft): IslandPurpose | undefined {
  if (!d.good && !d.through) return;
  return {
    ...(d.good && { output: { good: d.good, tpm: +d.amount } }),
    ...(d.through && { through: d.through }),
  };
}

export function PurposeFields({ island, region, draft, change, exclude = [] }: {
  island?: string; region: string; draft: PurposeDraft; change: (v: PurposeDraft) => void; exclude?: string[];
}) {
  const limit = needLimit(draft.through);
  const { data, game } = useCompanion();
  const plan = useMemo(() => {
    if (!draft.good || !validPurpose(draft)) return;
    let name = island ?? "New island";
    if (!island) while (data.islands.includes(name)) name += "…";
    return productionPlan({
      ...data, islands: island ? data.islands : [...data.islands, name],
      islandRegions: { ...data.islandRegions, [name]: region },
      islandSetups: { ...data.islandSetups, [name]: { ...data.islandSetups[name], purpose: purposeFrom(draft) } },
    }, game, name);
  }, [data, game, island, region, draft]);
  return (
    <div className="my-2 min-w-0 text-sm">
      <div className="portRow">
        <label>Produce for export
          <Dropdown className="w-48! max-w-full" ariaLabel="Production goal" value={draft.good}
            options={[{ value: "", label: "No export target" }, ...localOutputs(region)
              .filter(g => !exclude.includes(g)).map(g => ({ value: g, label: g }))]}
            onChange={good => change({ ...draft, good })} />
        </label>
        {draft.good && <label>Tonnes per minute
          <Input className="w-24" type="number" min="0.01" step="any" aria-label="Export tonnes per minute"
            value={draft.amount} onChange={e => change({ ...draft, amount: e.target.value })} />
        </label>}
      </div>
      {!validPurpose(draft) && <p role="alert">Enter a positive rate up to 100,000 t/min.</p>}
      {plan && <div className="my-3">
        <div aria-live="polite">
          <strong>Estimated workforce</strong>
          {plan.staff.map(w => <div key={w.tier} className="my-1 tabular-nums">
            {POP[w.tier].lbl} · {w.need} needed · {w.have} here · {w.have >= w.need ? "Covered" :
              w.target > w.have ? `Add ${w.target - w.have}` : "Growth limited"}
          </div>)}
          <p>Includes existing jobs, export production and the workforce’s own supplies. Growth stops when those jobs are filled.</p>
          {plan.warnings.filter(w => !w.includes(" unlocks at ")).map(w => <p key={w} className="surplus-warn">{w}</p>)}
        </div>
        {plan.steps.length ? <details>
          <summary>Buildings and imports ({plan.steps.length})</summary>
          {plan.steps.map((s, i) => <div key={i}>{s.building ?
            `${s.count} × ${s.silo ? "Silo on " : ""}${s.building}${siloLabel(s.count, s.newSilos)}` : `Import ${s.good}`}</div>)}
        </details> : <p>No additional production buildings planned.</p>}
        {plan.warnings.some(w => w.includes(" unlocks at ")) && <details>
          <summary>Check building unlocks</summary>
          {plan.warnings.filter(w => w.includes(" unlocks at ")).map(w => <p key={w}>{w}</p>)}
        </details>}
      </div>}
      <details>
        <summary>Optional growth limit{limit && ` · ${POP[limit.tier].lbl} · ${limit.good}`}</summary>
        <label>Last need to include
          <Dropdown ariaLabel="Last resident need" value={draft.through}
            options={[{ value: "", label: draft.good ? "Workforce needed" : "No limit" }, ...needOptions(region)]}
            onChange={through => change({ ...draft, through })} />
        </label>
      {limit && <p>Include needs available at {limit.at} {POP[limit.tier].lbl}, including {limit.good}.
        {Number.isFinite(limit.next) && ` Stop before the next needs at ${limit.next}.`} Lifestyle choices stay separate.</p>}
      </details>
    </div>
  );
}

export function IslandPurposePanel({ island, region }: { island: string; region: string }) {
  const { game, data, setIslandSetup } = useCompanion();
  const setup = data.islandSetups[island];
  const purpose = setup?.purpose;
  const output = purpose?.output;
  const limit = needLimit(purpose?.through);
  const excluded = setup?.importOnly || [];
  const [open, setOpen] = useState(false);
  const [draft, change] = useState<PurposeDraft>(blankPurpose);
  const plan = productionPlan(data, game, island);
  const first = plan?.staff.map(w => `${POP[w.tier].lbl} ${w.have} of ${w.need}`).join(" · ");
  return (
    <details className="purposePlan" onToggle={e => {
      setOpen(e.currentTarget.open);
      if (e.currentTarget.open) change({ good: output?.good || "", amount: String(output?.tpm ?? 1), through: purpose?.through || "" });
    }}>
      <summary>
        <strong>Island purpose</strong>
        <span>{[output && `${output.good} · ${fmt(output.tpm)} t/min`, first,
          limit && `Stop at ${POP[limit.tier].lbl} · ${limit.good}`,
          excluded.length > 0 && `Import only · ${excluded.join(", ")}`,
          plan?.warnings.length && "Check requirements"].filter(Boolean).join(" · ") || "Set output, growth and imports"}</span>
      </summary>
      {open && <section>
        <PurposeFields island={island} region={region} draft={draft} change={change} exclude={excluded} />
        <Button variant="outline" disabled={!validPurpose(draft)} onClick={() => setIslandSetup(island, { purpose: purposeFrom(draft) })}>Save purpose</Button>
        {purpose && <Button variant="ghost" onClick={() => {
          change(blankPurpose);
          setIslandSetup(island, { purpose: undefined });
        }}>Clear purpose</Button>}
        <h4>Import only</h4>
        <p>Keep demand and existing buildings. Request imports instead of building more here.</p>
        <Dropdown ariaLabel={`Only import on ${island}`} value="" placeholder="Choose a good"
          options={localOutputs(region).filter(g => !excluded.includes(g) && g !== output?.good && g !== draft.good)
            .map(g => ({ value: g, label: g }))}
          onChange={good => setIslandSetup(island, { importOnly: [...excluded, good] })} />
        {excluded.map(good => <Button key={good} variant="ghost"
          onClick={() => setIslandSetup(island, { importOnly: excluded.filter(g => g !== good) })}>
          Allow local production of {good}
        </Button>)}
      </section>}
    </details>
  );
}
