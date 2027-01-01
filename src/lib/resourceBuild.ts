import { datasetFor } from "./dataset";
import { chainDemand, effRate, optimPlan, targets, type CalcState } from "./engine";

interface Source {
  id: string;
  rate: number;
  lines: number;
}

// Use the same chain walk as the calculator, including shared intermediates,
// feed and fuel. A deposit without a producer cannot anchor a building plan.
export function resourceSources(input: CalcState): Source[] {
  if (input.mode !== "goods") return [];
  const st = { ...input, exactCycles: true };
  const D = datasetFor(st);
  const sources = new Map<string, Source>();
  for (const final of Object.keys(targets(st))) {
    for (const id of Object.keys(chainDemand(st, final, 1, {}))) {
      const rate = effRate(st, id);
      if (!rate || D.recipe(st, id).inputs.length) continue;
      const source = sources.get(id) ?? { id, rate, lines: 0 };
      source.lines++;
      sources.set(id, source);
    }
  }
  return [...sources.values()].sort((a, b) => b.rate - a.rate || b.lines - a.lines ||
    D.goods[a.id].name.localeCompare(D.goods[b.id].name));
}

export function resourceBuild(input: CalcState, source: Source, extra: string[] = []) {
  const st = { ...input, exactCycles: true };
  const D = datasetFor(st);
  const selected = Object.keys(targets(st));
  const consumers = Object.values(D.goods).flatMap(({ id, name, isFinal }) => {
    if (!isFinal && !st.rome && !selected.includes(id)) return [];
    const rate = effRate(st, id);
    if (rate <= 0) return [];
    const cost = chainDemand(st, id, rate, {})[source.id];
    return cost > 0 ? [{ id, name, rate, cost }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
  const lines = consumers.filter(c => selected.includes(c.id) || extra.includes(c.id));
  if (!lines.length) return null;

  // Give each line an equal number of full factories first. When even
  // one set won't fit, run one of each at the same reduced utilisation.
  const capacity = source.rate;
  const setCost = lines.reduce((sum, c) => sum + c.cost, 0);
  const sets = capacity / setCost;
  const full = Math.floor(sets + 1e-9);
  const mix = lines.map(c => ({ ...c, count: full || sets }));
  let left = full ? capacity - full * setCost : 0;
  // Spend the remainder on whole factories. Prefer the least represented
  // line, then the largest draw that fits. Never add a second source.
  while (left > 1e-9) {
    const next = mix.filter(c => c.cost <= left + 1e-9)
      .sort((a, b) => a.count - b.count || b.cost - a.cost)[0];
    if (!next) break;
    next.count++;
    left -= next.cost;
  }
  const sel = { ...st.sel };
  for (const c of mix) sel[c.id] = { mode: "fac", val: c.count };
  const plan = optimPlan({ ...st, sel }, false);
  if (!plan) return null;
  return { source, mix, sel, plan, spare: Math.max(0, left),
    unchanged: selected.filter(id => !mix.some(c => c.id === id)),
    choices: consumers.filter(c => !selected.includes(c.id) && !extra.includes(c.id)) };
}
