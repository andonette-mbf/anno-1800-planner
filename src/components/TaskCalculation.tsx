import { IslandName } from "./IslandName";
import { buildStaffing, islandWorkforce, poolWorkforce } from "@/lib/workforce";
import { DATASETS } from "@/lib/dataset";
import { preparedSlice, settledLedgers, type BuildWhy } from "@/lib/autotasks";
import { productionPlan } from "@/lib/productionPlan";
import { useCompanion, type CompanionData } from "@/lib/store";
import type { Game } from "@/lib/games";
import { shortRate } from "./trackerShared";
import { Button } from "./ui/button";

export function BuildStaffing({ island, name, n }: { island: string; name: string; n: number }) {
  const { data, game } = useCompanion();
  const w = buildStaffing(data, island, name, n, game);
  // Depot has no jobs in any region (wiki rev 26491). Other missing
  // workforce figures may simply be unknown.
  if (!w && game === "anno1800" && name === "Depot") return <small className="text-xs muted">No workforce required</small>;
  if (!w) return null;
  const detail = `${w.have} ${w.label} ${w.shared ? "across commuter islands" : "on " + island} · ${w.employed} existing jobs + ${w.jobs} new`;
  return <small className={w.extra ? "text-xs font-semibold" : "text-xs muted"} title={detail}>
    {w.extra ? `Need ${w.extra} more ${w.label}` : `${w.jobs} ${w.label} covered`}
  </small>;
}

// Read the same full-staffing scenario as buildSteps, including future homes.
const cache = new WeakMap<CompanionData, Partial<Record<Game, ReturnType<typeof preparedSlice>>>>();
function taskScenario(data: CompanionData, game: Game) {
  let games = cache.get(data);
  if (!games) cache.set(data, games = {});
  return games[game] ??= preparedSlice(data, game);
}

export function taskBalance(data: CompanionData, game: Game, island: string, root: string) {
  const scenario = taskScenario(data, game);
  const plan = productionPlan(scenario, game, island);
  return (plan?.rows ?? settledLedgers(scenario, game, true)[island])?.find(r => r.name === root);
}

const rate = (v: number) => v > 0 && v < 0.001 ? "<0.001" : String(+v.toFixed(3));

export function TaskCalculation({ island, step, review }: {
  island: string; step: BuildWhy; review?: (island: string) => void;
}) {
  const { data, game } = useCompanion();
  const row = taskBalance(data, game, island, step.root);
  if (!row || row.net >= -1e-9) return null;
  const goal = data.islandSetups[island]?.purpose?.output;
  const imports = (row.imp || []).reduce((n, x) => n + x.tpm, row.dockIn || 0);
  const exports = (row.exp || []).reduce((n, x) => n + x.tpm, row.dockOut || 0);
  const reserve = goal?.good === row.name ? Math.max(0, goal.tpm - exports) : 0;
  const local = Math.max(0, row.produced - imports);
  const industry = row.used - (row.res || 0) - exports;
  const live = settledLedgers(data, game)[island]?.find(r => r.name === row.name);
  return (
    <details className="my-2 text-sm">
      <summary className="cursor-pointer font-medium">Why {row.name}?</summary>
      <div className="mt-2 space-y-1 tabular-nums">
        {goal && <div>Includes staffing for {goal.tpm} t/min of {goal.good}.</div>}
        {taskScenario(data, game) !== data && <div>Includes planned growth.</div>}
        {row.consumers?.map(({ tier, count, tpm }) => {
          const now = data.islandPop[island]?.[tier] || 0;
          return <div key={tier}>{count} {DATASETS[game].pop[tier].lbl}
            {now !== count && ` (${now} recorded, demand based on housing or planned growth)`} · {rate(tpm)} t/min</div>;
        })}
        {industry > 1e-9 && <div>Production inputs · {rate(industry)} t/min</div>}
        {row.exp?.map((x,i) => <div key={i}>To {x.to} · {rate(x.tpm)} t/min</div>)}
        {!!row.dockOut && <div>Docklands · {rate(row.dockOut)} t/min</div>}
        {reserve > 0 && <div>Additional exports · {rate(reserve)} t/min</div>}
        <div>Local capacity at full staffing · {rate(local)} t/min</div>
        <div>Imports · {rate(imports)} t/min{goal?.good === row.name && imports > 0 && " (excluded from local export production)"}</div>
        <div className="font-medium">{rate(row.used + reserve)} needed − {rate(local + (goal?.good === row.name ? 0 : imports))} supplied = {rate(-row.net)} t/min short</div>
        {Math.abs((live?.net ?? 0) - row.net) > 0.00001 &&
          <div>Current shortage · {live && live.net < -1e-9 ? shortRate(live) : 0} t/min</div>}
        {review && <Button variant="outline" onClick={() => review(island)}>Check {island}’s counts and supply</Button>}
      </div>
    </details>
  );
}

// A cleared queue can still have staffing gaps, e.g. after a manual cap.
export function StaffingCheck({ filter, review }: {
  filter?: string | null; review?: (island: string) => void;
}) {
  const { data, game } = useCompanion();
  const seen = new Set<string>();
  const gaps = [];
  let tracked = false;
  for (const island of data.islands) {
    if ((filter && filter !== island) || seen.has(island)) continue;
    const pool = poolWorkforce(data, island, game);
    const members = pool?.members ?? [island];
    members.forEach(m => seen.add(m));
    const rows = pool?.rows ?? islandWorkforce(data.islandChecks[island] || [], data.islandPop[island] || {}, data.islandRegions[island], game);
    if (!rows.length) continue;
    tracked = true;
    const missing = rows.filter(w => w.need > w.have);
    if (missing.length) gaps.push(
      <div key={island}>
        {members.map((name, i) => <span key={name}>{i > 0 && " + "}<IslandName name={name} review={review} /></span>)} · {missing.map(w => `${w.need - w.have} ${w.lbl} short`).join(" · ")}
        {review && <Button variant="ghost" onClick={() => review(island)}>Review staffing</Button>}
      </div>
    );
  }
  if (!tracked) return null;
  return <div className="mt-2 text-sm">{gaps.length ? <><strong>Check workforce counts</strong>{gaps}</> :
    "All recorded jobs are staffed at standard workforce rates."}</div>;
}
