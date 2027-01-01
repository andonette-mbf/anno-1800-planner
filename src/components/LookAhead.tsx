import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useMemo, useState } from "react";
import { fmt } from "@/lib/data";
import { DATASETS, DEFAULT_BAND } from "@/lib/dataset";
import { unlockChain } from "@/lib/unlockChain";
import { currentWork, objectives } from "@/lib/objectives";
import { islandPaused } from "@/lib/islandSetup";
import { forecastTiers, lookAhead } from "@/lib/lookAhead";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const rate = (n: number) => n > 0 && n < 0.005 ? "<0.01" : fmt(n);
const total = (pop: Record<string, number> = {}) => Object.values(pop).reduce((a,b) => a + b, 0);

export function LookAhead({ island }: { island: string }) {
  const { data, game } = useCompanion();
  const [open, setOpen] = useState(false);
  const tiers = forecastTiers(data, game, island);
  if (!tiers.length) return null;
  const paused = islandPaused(data.islandSetups[island]);
  const next = objectives(data, game, island)[0];
  const work = !paused && currentWork(data, game, island);
  const first = work && (work.staff.length ? "Staff existing buildings" :
    work.gaps.length ? "Supply " + work.gaps[0].name :
    work.steps.length ? "Prepare " + work.steps[0][1].root :
    work.services.length ? "Check " + work.services[0] : undefined);
  return <Disclosure className="purposePlan" onToggle={e => setOpen(e.currentTarget.open)}>
    <DisclosureTitle><strong>Look ahead</strong><span>{paused ? "Paused" : first || next?.title || "Review supply"}</span></DisclosureTitle>
    {open && !paused && <Roadmap island={island} />}
    {open && paused && <p>Resume the island to see the next steps.</p>}
  </Disclosure>;
}

function Roadmap({ island }: { island: string }) {
  const { game, data, addIslandCheck, toggleIslandCheck, chainUnlock } = useCompanion();
  const [selected, select] = useState("");
  const options = objectives(data, game, island);
  const goal = options.find(o => o.id === selected) ?? options[0];
  const { gaps, staff, steps, services } = currentWork(data, game, island);
  const [custom, setCustom] = useState(false);
  const saved = data.islandSetups[island]?.capitalGoal;
  const chain = useMemo(() => unlockChain(data,game,island), [data,game,island]);
  const forecast = goal && lookAhead(data, game, island, goal.targets, 100, goal.band);
  return <section>
    <strong>What needs attention now</strong>
    {staff.map(w => <div key={w.tier}>Staff existing buildings · {w.need - w.have} more {w.lbl}</div>)}
    {gaps.length > 0 && <p>Short after trade · {gaps.map(r => r.name + " " + rate(-r.net) + " t/min").join(" · ")}</p>}
    {steps.length > 0 && <Disclosure open={steps.length <= 5}>
      <DisclosureTitle>Supply plan · {steps.length} steps</DisclosureTitle>
      {steps.map(([name,s]) => <div key={name}>{s.tpm ? name + " · " + rate(s.tpm) + " t/min" :
        s.count + " × " + name} · for {s.root}</div>)}
    </Disclosure>}
    {services.length > 0 && <Disclosure open={services.length <= 4}>
      <DisclosureTitle>Check unlocked buildings and services · {services.length}</DisclosureTitle>
      <p>Missing from the running inventory. Record what you’ve already built. Coverage still depends on placement.</p>
      <div className="portRow">{services.map(name => {
        const items = data.islandChecks[island] || [];
        const at = items.findIndex(c => c.t.toLowerCase() === name.toLowerCase());
        return items[at]?.off ? <span key={name}>{name} · paused</span> :
          <Button key={name} variant="outline" onClick={() => at < 0
            ? addIslandCheck(island,name) : toggleIslandCheck(island,at,true)}>Record {name}</Button>;
      })}</div>
    </Disclosure>}
    {!gaps.length && !staff.length && !steps.length && <p>No outstanding production shortages on the ledger.</p>}
    {goal ? <>
      <h4>{goal === options[0] ? "Next" : "Preview"} · {goal.title}</h4>
      <p>{goal.reason}</p>
      {goal.names[0] !== goal.title && <p>{goal.names.join(" · ")}</p>}
      {options.length > 1 && <div className="portRow">
        <Dropdown ariaLabel={`Preview unlock or supply on ${island}`} value={goal.id}
          options={options.map(o => ({ value: o.id, label: o.title }))} onChange={select} />
        {goal !== options[0] && <Button variant="ghost" onClick={() => select("")}>Back to next</Button>}
      </div>}
      {goal !== options[0] && <p>Previewing this step on its own. Other resident tiers stay as recorded.</p>}
      {chain && (chain.nodes.length > 0 || chain.warnings.length > 0) && goal === options[0] && <div className="my-3">
        {data.islandSetups[island]?.prepare === goal.id ?
          <p role="status">Added to Tasks. Steps appear as you finish the work they depend on.</p> : <>
          <Button variant="primary" disabled={!!chain.warnings.length} onClick={() => chainUnlock(island)}>
            Add steps to Tasks
          </Button>
          <Disclosure>
            <DisclosureTitle>Preview the {chain.nodes.length} tasks</DisclosureTitle>
            <p>Existing tasks are reused. Steps on other islands are included when they supply this island.</p>
            {chain.nodes.map(n => <div className="mb-2" key={n.k || n.t}>
              <b>{n.t}</b>
              {!!n.parents.size && <div>After {[...n.parents].map(p => p.t).join(" · ")}</div>}
            </div>)}
          </Disclosure>
          {chain.warnings.map(w => <p role="alert" key={w}>{w}</p>)}
        </>}
      </div>}
      {forecast && <Report forecast={forecast} band={goal.band} />}
    </> : <p>No further milestones in the current plan.</p>}
    <Disclosure onToggle={e => setCustom(e.currentTarget.open)}>
      <DisclosureTitle>Optional population scenario{saved ? " · saved" : ""}</DisclosureTitle>
      {custom && <Forecast island={island} />}
    </Disclosure>
  </section>;
}

function Forecast({ island }: { island: string }) {
  const { data, game, setIslandSetup } = useCompanion();
  const saved = data.islandSetups[island]?.capitalGoal;
  const [draft, setDraft] = useState<Record<string,number>>(saved || {});
  const [percent, setPercent] = useState(100);
  const liveBand = data.popCfg?.band ?? DEFAULT_BAND;
  const savedBand = data.islandSetups[island]?.capitalBand ?? liveBand;
  const [band, setBand] = useState(savedBand);
  const tiers = forecastTiers(data, game, island);
  const now = data.islandPop[island] || {};
  const invalid = tiers.some(t => draft[t.id] != null &&
    (!Number.isSafeInteger(draft[t.id]) || draft[t.id] < 0 || draft[t.id] > Math.min(t.max,10000000)));
  const targets = Object.fromEntries(tiers.filter(t => draft[t.id] > 0).map(t => [t.id, draft[t.id]]));
  const forecast = useMemo(() => invalid ? undefined : lookAhead(data, game, island,
    draft, percent, band),
    [data, game, island, draft, percent, band, invalid]);
  const changed = band !== savedBand || JSON.stringify(saved || {}) !== JSON.stringify(targets);
  const ds = DATASETS[game];
  const growth = forecast?.housing.reduce((sum,h) => sum + h.target - h.now, 0) || 0;
  return <section>
    <strong>Capital targets</strong>
    <p>Enter the population you want in each tier. Blank or lower targets keep today’s numbers. Saving a forecast leaves residents, buildings and tasks unchanged.</p>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {tiers.map(t => <Label key={t.id}>{t.label} · {fmt(now[t.id] || 0,0)} now
        {Number.isFinite(t.max) && ` · limit ${t.max}`}
        <Input type="number" min={0} max={Math.min(10000000,t.max)} step={1} className="min-w-0 w-full"
          aria-label={`Target ${t.label} on ${island}`} placeholder="Keep current" value={draft[t.id] ?? ""}
          onChange={e => {
            const copy = { ...draft };
            if (e.target.value) copy[t.id] = e.target.valueAsNumber;
            else delete copy[t.id];
            setDraft(copy);
          }} />
      </Label>)}
    </div>
    {game === "anno117" && <div className="portRow mt-2">
      Supply through
      <Dropdown ariaLabel={`Forecast supply on ${island}`} value={String(band)}
        options={Object.entries(ds.catLabels).map(([value, labels]) => ({ value, label: labels[0] }))}
        onChange={value => setBand(Number(value))} />
      <span>Live supply · {ds.catLabels[liveBand][0]}</span>
    </div>}
    {invalid && <p role="alert">Use whole numbers within the island limit, up to 10 million per tier.</p>}
    <div className="portRow mt-2">
      <Button variant="primary" disabled={!changed || invalid || !Object.keys(targets).length}
        onClick={() => setIslandSetup(island, { capitalGoal: targets, capitalBand: game === "anno117" ? band : undefined })}>Save capital targets</Button>
      {saved && changed && <Button variant="outline" onClick={() => { setDraft(saved); setBand(savedBand); }}>Restore saved targets</Button>}
      {saved && <Button variant="ghost" onClick={() => {
        setIslandSetup(island, { capitalGoal: undefined }); setDraft({}); setPercent(100); setBand(liveBand);
      }}>Clear targets</Button>}
    </div>
    {saved && !changed && <p role="status">Capital targets saved for {island}.</p>}
    {forecast && <>

      <div className="portRow mt-3">
        <strong>{fmt(total(now),0)} → {fmt(total(now)+growth,0)} residents</strong>
        <Dropdown ariaLabel={`Growth stage on ${island}`} value={String(percent)}
          options={[10,25,50,75,100].map(n => ({ value: String(n), label: n === 100 ? "Full target" : n + "% of remaining growth" }))}
          onChange={v => setPercent(Number(v))} />
      </div>
      <Report forecast={forecast} band={band} />
    </>}
    {!forecast && !invalid && Object.keys(targets).length > 0 && <p>No further growth required for these targets.</p>}
  </section>;
}

function Report({ forecast, band }: { forecast: NonNullable<ReturnType<typeof lookAhead>>; band: number }) {
  const { game } = useCompanion();
  const ds = DATASETS[game];
  return <>
      <p>{game === "anno117"
        ? `Assumes full supply through the ${ds.catLabels[band][0]} band, excluding wonders.`
        : "Estimates use regular residences with available basic needs supplied. Existing quarters count separately. Lifestyle bonuses and skyscraper capacity are excluded."}</p>
      {forecast.housing.map(h => <div key={h.id}>
        <b>{h.label}</b> · {fmt(h.now,0)} → {fmt(h.target,0)} · {h.per
          ? `${fmt(h.count,0)} houses at ${h.per} per house` : "Check housing capacity"}
        {h.recorded && h.count > h.recorded ? ` (+${fmt(h.count-h.recorded,0)})` : ""}
        {!!h.services.length && <div>Check access to {h.services.join(", ")}</div>}
      </div>)}
      <h4>Additional production and imports</h4>
      <p>Beyond today’s build list, after trade. Existing buildings are priced at full staffing.</p>
      {forecast.changes.length === 0 && <p>No additional builds or imports suggested at this stage.</p>}
      {forecast.changes.map(c => <Disclosure key={c.name} open={c.additions.length <= 8} className="mb-2">
        <DisclosureTitle><b>{c.name}</b> · {fmt(c.additions.reduce((n,a) => n + (a.imported ? 0 : a.extra),0),0)} builds · {c.additions.filter(a => a.imported).length} imports</DisclosureTitle>
        {c.additions.map(a => <div key={a.building}>{a.imported
          ? `${a.building} · +${rate(a.extra)} t/min` : `+${fmt(a.extra,0)} × ${a.building}`}</div>)}
      </Disclosure>)}
      {!!forecast.shipments.length && <Disclosure open={forecast.shipments.length <= 5}>
        <DisclosureTitle>Extra deliveries on existing links · {forecast.shipments.length}</DisclosureTitle>
        {forecast.shipments.map(r => <div key={JSON.stringify([r.from,r.good])}>{r.good} from {r.from} · +{rate(r.extra)} t/min</div>)}
        <p>Check ship capacity against these planned deliveries.</p>
      </Disclosure>}
      {!!forecast.labour.length && <>
        <h4>Workforce for additional buildings</h4>
        {forecast.labour.map(w => <div key={JSON.stringify([w.members,w.tier])}>
          {w.members.join(" + ")} · {fmt(w.jobs,0)} {ds.pop[w.tier].lbl}
          {w.jobs > w.available && <b> · {fmt(w.jobs-Math.max(0,w.available),0)} extra workers needed</b>}
        </div>)}
        <p>Uses spare workforce after current jobs. Allow separately for buildings already on your list and any new workers’ own needs.</p>
      </>}
      {!!forecast.demand.length && <Disclosure>
        <DisclosureTitle>Resident demand · {forecast.demand.length} goods</DisclosureTitle>
        <p>Extra consumption and total shortfall before adding the suggested buildings.</p>
        {forecast.demand.map(r => <div key={r.good}>{r.good} · +{rate(r.extra)} t/min · {r.traded ? "Bought in" :
          r.short > 1e-9 ? rate(r.short) + " t/min short" : "Covered"}</div>)}
      </Disclosure>}
  </>;
}
