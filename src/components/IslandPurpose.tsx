import { useState } from "react";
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

export function PurposeFields({ region, draft, change, exclude = [] }: {
  region: string; draft: PurposeDraft; change: (v: PurposeDraft) => void; exclude?: string[];
}) {
  const limit = needLimit(draft.through);
  return (
    <div className="my-2 text-sm">
      <div className="portRow">
        <label>Produce for export
          <Dropdown ariaLabel="Production goal" value={draft.good}
            options={[{ value: "", label: "No export target" }, ...localOutputs(region)
              .filter(g => !exclude.includes(g)).map(g => ({ value: g, label: g }))]}
            onChange={good => change({ ...draft, good })} />
        </label>
        {draft.good && <label>Tonnes per minute
          <Input className="w-24" type="number" min="0.01" step="any" aria-label="Export tonnes per minute"
            value={draft.amount} onChange={e => change({ ...draft, amount: e.target.value })} />
        </label>}
        <label>Grow only through
          <Dropdown ariaLabel="Last resident need" value={draft.through}
            options={[{ value: "", label: draft.good ? "Workforce needed" : "No limit" }, ...needOptions(region)]}
            onChange={through => change({ ...draft, through })} />
        </label>
      </div>
      {!validPurpose(draft) && <p role="alert">Enter a positive rate up to 100,000 t/min.</p>}
      {draft.good && <p>Allow for local use first. Plan housing for production and the workers’ own supplies.</p>}
      {limit && <p>Include needs available at {limit.at} {POP[limit.tier].lbl}, including {limit.good}.
        {Number.isFinite(limit.next) && ` Stop before the next needs at ${limit.next}.`} Lifestyle choices stay separate.</p>}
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
  const first = plan?.staff.map(w => `${POP[w.tier].lbl} ${w.have} / ${w.need}`).join(" · ");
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
        <PurposeFields region={region} draft={draft} change={change} exclude={excluded} />
        <Button variant="outline" disabled={!validPurpose(draft)} onClick={() => setIslandSetup(island, { purpose: purposeFrom(draft) })}>Save purpose</Button>
        {purpose && <Button variant="ghost" onClick={() => {
          change(blankPurpose);
          setIslandSetup(island, { purpose: undefined });
        }}>Clear purpose</Button>}
        {plan && <>
          <p>{plan.steps.length ? "Still needed · " + plan.steps.map(s => s.building ?
            `${s.count} × ${s.silo ? "Silo on " : ""}${s.building}` : `Import ${s.good}`).join(" · ") : "No additional production buildings planned."}</p>
          {plan.staff.map(w => <div key={w.tier}>{POP[w.tier].lbl} · {w.have} here · {w.need} needed · {Math.max(0, w.need - w.have)} short</div>)}
          {plan.warnings.map(w => <p className="surplus-warn" key={w}>{w}</p>)}
        </>}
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
