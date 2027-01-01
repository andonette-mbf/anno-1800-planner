import { Label } from "./ui/label";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useMemo, useState } from "react";
import { siloLabel } from "./trackerShared";
import { fmt, POP } from "@/lib/data";
import { purposeHint, roleGoals, supplyIdeas } from "@/lib/advisor";
import { IslandRoles } from "./IslandRoles";
import { exportGoals, responsibilities, type Responsibility, type IslandPurpose } from "@/lib/islandSetup";
import { reachedNeedLimit } from "@/lib/progression";
import { needLimit } from "@/lib/needLimit";
import { localOutputs, needOptions, productionPlan } from "@/lib/productionPlan";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

type OutputDraft = { good: string; amount: string };
export type PurposeDraft = { roles: Responsibility[]; outputs: OutputDraft[]; through: string };
const blankOutput = { good: "", amount: "1" };
export const blankPurpose: PurposeDraft = { roles: [], outputs: [blankOutput], through: "" };
export const validPurpose = (d: PurposeDraft) =>
  d.outputs.every(o => !o.good || (Number.isFinite(+o.amount) && +o.amount > 0 && +o.amount <= 100000));
export function purposeFrom(d: PurposeDraft): IslandPurpose | undefined {
  const [output, ...additional] = d.outputs.filter(o => o.good).map(o => ({ good: o.good, tpm: +o.amount }));
  if (!output && !d.through) return;
  return {
    ...(output && { output }),
    ...(additional.length && { additional }),
    ...(d.through && { through: d.through }),
  };
}

export function PurposeFields({ island, region, draft, change, exclude = [] }: {
  island?: string; region: string; draft: PurposeDraft; change: (v: PurposeDraft) => void; exclude?: string[];
}) {
  const { data, game } = useCompanion();
  const selected = draft.outputs.map(o => o.good).filter(Boolean);
  const ideas = supplyIdeas(data, island ?? "", region, draft.roles, [...exclude, ...selected]);
  const goals = island ? roleGoals(data, island, draft.roles) : draft.roles.map(purposeHint);
  const hold = island && data.islandSetups[island]?.hold;
  const plan = useMemo(() => {
    if (!draft.outputs.some(o => o.good) || !validPurpose(draft)) return;
    let name = island ?? "New island";
    if (!island) while (data.islands.includes(name)) name += "…";
    return productionPlan({
      ...data, projectWorkforce:true, islands: island ? data.islands : [...data.islands, name],
      islandRegions: { ...data.islandRegions, [name]: region },
      islandSetups: { ...data.islandSetups, [name]: { ...data.islandSetups[name], purpose: purposeFrom(draft) } },
    }, game, name);
  }, [data, game, island, region, draft]);
  return (
    <div className="my-2 min-w-0 text-sm">
      <strong>What is this island for?</strong>
      <p>Choose as many purposes as you need. You can save them without setting a target.</p>
      <IslandRoles island={island || "new island"} selected={draft.roles} change={roles => change({ ...draft, roles })} />
      {!!draft.roles.length && <div className="my-3 rounded-md bg-muted p-3">
        <strong>Suggested goals</strong>
        {goals.map((goal, i) => <div key={draft.roles[i]}>{goal}</div>)}
        {ideas.slice(0, 3).map(({ target, title, why }) => <div key={target.good} className="mt-2">
          <b>{title}</b> · {why}
          <div><Button variant="outline" onClick={() => change({ ...draft, outputs: [
            ...draft.outputs.filter(o => o.good), { good: target.good, amount: String(target.tpm) },
          ] })}>Preview {target.good} · {fmt(target.tpm)} t/min</Button></div>
        </div>)}
        {!!ideas.length && <small>Preview checks buildings and jobs. Saving a target updates tasks. Routes stay unchanged.</small>}
      </div>}
      <Disclosure className="mt-3" open={!!selected.length || undefined}>
        <DisclosureTitle>Production targets (optional){selected.length > 0 && " · " + selected.join(", ")}</DisclosureTitle>
        {draft.outputs.map(({ good, amount }, i) => {
          const update = (patch: Partial<OutputDraft>) => change({ ...draft,
            outputs: draft.outputs.map((o, j) => i === j ? { ...o, ...patch } : o) });
          return <div className="portRow" key={i}>
            <Label>Produce for export
              <Dropdown className="w-48! max-w-full" ariaLabel={i ? "Production goal " + (i + 1) : "Production goal"} value={good}
                options={[{ value: "", label: "No export target" }, ...localOutputs(region)
                  .filter(g => !exclude.includes(g) && (g === good || !selected.includes(g))).map(g => ({ value: g, label: g }))]}
                onChange={good => update({ good })} />
            </Label>
            {good && <Label>Tonnes per minute
              <Input className="w-24" type="number" min="0.01" step="any" aria-label={i ? "Export tonnes per minute for " + good : "Export tonnes per minute"}
                value={amount} onChange={e => update({ amount: e.target.value })} />
            </Label>}
            {draft.outputs.length > 1 && <Button variant="ghost" aria-label={"Remove target " + (good || i + 1)}
              onClick={() => change({ ...draft, outputs: draft.outputs.filter((_, j) => j !== i) })}>Remove</Button>}
          </div>;
        })}
        {!!selected.length && selected.length === draft.outputs.length && <Button variant="outline"
          onClick={() => change({ ...draft, outputs: [...draft.outputs, blankOutput] })}>Add another good</Button>}
      </Disclosure>
      {!validPurpose(draft) && <p role="alert">Enter a positive rate up to 100,000 t/min.</p>}
      {plan && <div className="my-3">
        <div aria-live="polite">
          <strong>Estimated workforce</strong>
          {plan.staff.map(w => <div key={w.tier} className="my-1 tabular-nums">
            {POP[w.tier].lbl} · {w.need} needed · {w.have} here · {w.have >= w.need ? "Covered" :
              hold ? "Housing on Hold" : w.target > w.have ? `Add ${w.target - w.have}` : "Growth limited"}
          </div>)}
          <p>Includes supplies for future workers. Tasks use only recorded residents and homes. {hold ? "Check staffing without expanding housing." : "Growth stops when those jobs are filled."}</p>
          {plan.warnings.filter(w => !w.includes(" unlocks at ")).map(w => <p key={w} className="surplus-warn">{w}</p>)}
        </div>
        {plan.steps.length ? <Disclosure>
          <DisclosureTitle>Buildings and imports ({plan.steps.length})</DisclosureTitle>
          {plan.steps.map((s, i) => <div key={i}>{s.building ?
            `${s.count} × ${s.silo ? "Silo on " : ""}${s.building}${siloLabel(s.count, s.newSilos)}` : `Import ${s.good}`}</div>)}
        </Disclosure> : <p>No additional production buildings planned.</p>}
        {plan.warnings.some(w => w.includes(" unlocks at ")) && <Disclosure>
          <DisclosureTitle>Check building unlocks</DisclosureTitle>
          {plan.warnings.filter(w => w.includes(" unlocks at ")).map(w => <p key={w}>{w}</p>)}
        </Disclosure>}
      </div>}
      {!island && <GrowthStop region={region} through={draft.through}
        onChange={through => change({ ...draft, through })} />}
    </div>
  );
}

function GrowthStop({ region, through, reached, onChange }: {
  region: string; through?: string; reached?: boolean; onChange: (value: string) => void;
}) {
  const limit = needLimit(through);
  const options = needOptions(region);
  if (!options.length) return null;
  return <div className="my-2 flex flex-wrap items-center gap-2 text-sm">
    <strong>Go up to</strong>
    <Dropdown ariaLabel="Go up to" value={through ?? ""} onChange={onChange}
      options={[{ value: "", label: "No limit" }, ...options]} />
    {limit && <span>{reached ? "Target reached · no new suggestions" :
      `New suggestions stop at ${limit.at} ${POP[limit.tier].lbl}`}</span>}
  </div>;
}

export function IslandPurposePanel({ island, region }: { island: string; region: string }) {
  const { game, data, setIslandSetup } = useCompanion();
  const setup = data.islandSetups[island];
  const purpose = setup?.purpose;
  const outputs = exportGoals(purpose);
  const roles = setup?.responsibilities ?? [];
  const excluded = setup?.importOnly || [];
  const [open, setOpen] = useState(false);
  const [draft, change] = useState<PurposeDraft>(blankPurpose);
  const plan = productionPlan(data, game, island);
  const first = plan?.staff.map(w => `${POP[w.tier].lbl} ${w.have} of ${w.need}`).join(" · ");
  return (
    <>
    <GrowthStop region={region} through={purpose?.through} reached={reachedNeedLimit(data, island)}
      onChange={through => {
        change(d => ({ ...d, through }));
        setIslandSetup(island, { purpose: { ...purpose, through: through || undefined } });
      }} />
    <Disclosure className="purposePlan islandPurpose" onToggle={e => {
      if (e.target !== e.currentTarget) return;
      setOpen(e.currentTarget.open);
      if (e.currentTarget.open) change({ roles, through: purpose?.through || "",
        outputs: outputs.length ? outputs.map(o => ({ good: o.good, amount: String(o.tpm) })) : [blankOutput] });
    }}>
      <DisclosureTitle>
        <strong>Advanced planning</strong>
        <span>{[...roles.map(r => responsibilities[r]), ...outputs.map(o => `${o.good} · ${fmt(o.tpm)} t/min`), first,
          excluded.length > 0 && `Import only · ${excluded.join(", ")}`,
          plan?.warnings.length && "Check requirements"].filter(Boolean).join(" · ") || ""}</span>
      </DisclosureTitle>
      {open && <section>
        <PurposeFields island={island} region={region} draft={draft} change={change} exclude={excluded} />
        <Button variant="outline" disabled={!validPurpose(draft)} onClick={() => setIslandSetup(island, { purpose: purposeFrom(draft), responsibilities: draft.roles })}>Save purpose</Button>
        {(outputs.length > 0 || roles.length > 0) && <Button variant="ghost" onClick={() => {
          change({ ...blankPurpose, through: purpose?.through || "" });
          setIslandSetup(island, { purpose: { through: purpose?.through }, responsibilities: undefined });
        }}>Clear purpose</Button>}
        <h4>Import only</h4>
        <p>Keep demand and existing buildings. Request imports instead of building more here.</p>
        <Dropdown ariaLabel={`Only import on ${island}`} value="" placeholder="Choose a good"
          options={localOutputs(region).filter(g => !excluded.includes(g) && !outputs.some(o => o.good === g) && !draft.outputs.some(o => o.good === g))
            .map(g => ({ value: g, label: g }))}
          onChange={good => setIslandSetup(island, { importOnly: [...excluded, good] })} />
        {excluded.map(good => <Button key={good} variant="ghost"
          onClick={() => setIslandSetup(island, { importOnly: excluded.filter(g => g !== good) })}>
          Allow local production of {good}
        </Button>)}
      </section>}
    </Disclosure>
    </>
  );
}
