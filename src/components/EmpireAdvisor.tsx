import { useState } from "react";
import { POP } from "@/lib/data";
import { regionalPlans, regionTitle, type RegionalPlan, type IslandPlan } from "@/lib/empire";
import { GAME_CONTENT } from "@/lib/games";
import { responsibilities, type Responsibility } from "@/lib/islandSetup";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Item } from "./ui/item";
import { Segmented } from "./ui/Segmented";

const roles = Object.keys(responsibilities) as Responsibility[];
const capital = (plan: RegionalPlan) => plan.members.find(m => m.id === plan.capital)?.name ?? "Unassigned";

export function EmpireAdvisor() {
  const { data } = useCompanion();
  return <Item className="flex-col items-stretch gap-3" aria-label="Empire Advisor">
    <h3>Empire Advisor</h3>
    <p>Choose a development capital for each region. Islands keep their own stock, workforce and shipping times.</p>
    {regionalPlans(data).map(plan => <Region key={JSON.stringify(plan)} plan={plan} />)}
  </Item>;
}

function Region({ plan }: { plan: RegionalPlan }) {
  const { data, applyRegionalPlan } = useCompanion();
  const [editing, edit] = useState(false);
  const [draft, set] = useState(plan);
  const title = regionTitle(plan.group);
  const change = (id: string, patch: Partial<IslandPlan>) =>
    set({ ...draft, members: draft.members.map(m => m.id === id ? { ...m, ...patch } : m) });
  const changes: string[] = [];
  if (draft.capital !== plan.capital) changes.push(`Capital · ${capital(plan)} → ${capital(draft)}`);
  draft.members.forEach((m, i) => {
    const old = plan.members[i];
    if (old.paused && !m.paused) changes.push(m.name + " · Resume tasks");
    if (m.hold !== old.hold) changes.push(m.name + (m.hold ? " · Hold current housing" : " · Resume growth goals"));
    for (const r of roles) if (m.responsibilities.includes(r) !== old.responsibilities.includes(r))
      changes.push(m.name + (m.responsibilities.includes(r) ? " · Add " : " · Remove ") + responsibilities[r]);
  });
  return <section aria-label={title} className="w-full min-w-0 border-t border-neutral-300 pt-3 text-sm">
    <div className="overviewHeading">
      <div><strong>{title}</strong>
        <p>{plan.group ? "Capital · " + capital(plan) : "Set a region in Islands to choose a capital."}</p>
      </div>
      {!editing && <Button variant="outline" disabled={plan.members.some(m => !m.id)}
        aria-label={"Plan " + title} onClick={() => edit(true)}>Edit plan</Button>}
    </div>
    {editing && <p className="pt-3">Hold keeps existing homes by tier. Occupancy can change. Supply, jobs and projects stay active unless tasks are paused.
      Responsibilities describe your plans without changing buildings or routes.</p>}
    {draft.members.map((m, i) => {
      const setup = data.islandSetups[m.name];
      const housing = [setup?.houses, setup?.quarters].flatMap((counts, i) =>
        Object.entries(counts ?? {}).map(([tier, n]) => n + " " + (POP[tier]?.lbl ?? tier) + (i ? " · quarters" : "")));
      return <div key={m.id || m.name} className="mt-3 grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{m.name}</strong>
          {plan.group && <span className="muted">{GAME_CONTENT.anno1800.regionLabels[m.region]}</span>}
          {m.paused && <span>Tasks paused</span>}
          {!editing && <span>{[m.hold ? "Hold" : "Grow", ...m.responsibilities.map(r => responsibilities[r])].join(" · ")}</span>}
          {editing && plan.group && <Chip aria-label={"Capital " + m.name} on={draft.capital === m.id}
            onClick={() => set({ ...draft, capital: draft.capital === m.id ? "" : m.id })}>Regional capital</Chip>}
          {editing && <Segmented aria-label={"Population policy for " + m.name} value={m.hold ? "hold" : "grow"}
            options={[{ value: "grow", label: "Grow" }, { value: "hold", label: "Hold" }]}
            onPick={v => change(m.id, { hold: v === "hold" })} />}
        </div>
        {editing && plan.members[i].paused && <div className="flex flex-wrap items-center gap-2">
          <Chip on={!m.paused} onClick={() => change(m.id, { paused: !m.paused })}>Resume tasks</Chip>
          <p>{m.paused ? "Pause hides supply tasks even on Hold." : "Supply and project tasks will return."}</p>
        </div>}
        {m.hold && <p>{housing.length ? "Homes by tier · " + housing.join(" · ") : "Record homes in Residents to see the housing breakdown."}</p>}
        {editing && <div className="flex flex-wrap gap-1" role="group" aria-label={"Responsibilities for " + m.name}>
          {roles.map(r => {
            const on = m.responsibilities.includes(r);
            return <Chip key={r} on={on} onClick={() => change(m.id, { responsibilities: on ?
              m.responsibilities.filter(x => x !== r) : [...m.responsibilities, r] })}>{responsibilities[r]}</Chip>;
          })}
        </div>}
      </div>;
    })}
    {editing && <div className="mt-4 grid gap-2">
      {!!changes.length && <div role="status">
        <strong>Review changes</strong>
        <ul>{changes.map(c => <li key={c}>{c}</li>)}</ul>
        {draft.capital !== plan.capital && <p>Changing capital leaves population policies as selected above.</p>}
      </div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!changes.length} onClick={() => {
          applyRegionalPlan(plan, draft);
          edit(false);
        }}>{plan.capital && draft.capital && draft.capital !== plan.capital ? "Confirm handover" : "Apply plan"}</Button>
        <Button variant="outline" onClick={() => { set(plan); edit(false); }}>Cancel</Button>
      </div>
    </div>}
  </section>;
}
