import { datasetFor } from "@/lib/dataset";
import type { CalcState, Selection } from "@/lib/engine";
import { GoodIcon } from "../GoodIcon";
import { Button } from "../ui/button";
import { Dropdown } from "../ui/Dropdown";

// Population examples replace headcounts only. Keep the current production settings.
const POP_DEMOS: Record<string, { label: string; pop: Record<string, number> }[]> = {
  anno1800: [
    { label: "Farming village", pop: { farmers: 3000 } },
    { label: "Small Old World city", pop: { farmers: 2500, workers: 2000, artisans: 800 } },
  ],
  anno117: [
    { label: "Liberti village", pop: { liberti: 1500 } },
    { label: "Latium town", pop: { liberti: 1200, plebeians: 800 } },
    { label: "Albion town", pop: { waders: 1200, smiths: 800 } },
  ],
};

export function Examples({ st, load, compact = false }: {
  st: CalcState;
  load: (values: Partial<CalcState>) => void;
  compact?: boolean;
}) {
  const D = datasetFor(st);
  const plans = st.mode === "pop" ? (POP_DEMOS[D.game] || []).map(d => ({
    name: d.label,
    values: { pop: d.pop },
    details: Object.entries(d.pop).map(([id, count]) =>
      <span key={id}>{count} {D.tierLabels[id] || D.pop[id].lbl}</span>),
  })) : D.presets.map(p => {
    const sel: Record<string, Selection> = {};
    for (const [id, [mode, val]] of Object.entries(p.sel))
      sel[id] = { mode: mode as Selection["mode"], val };
    return {
      name: p.name.replace(/^\S+ /u, ""),
      values: { sel },
      details: Object.entries(sel).map(([id, v]) =>
        <span key={id}><GoodIcon game={D.game} name={D.goods[id].name} />
          {D.goods[id].name} {v.mode === "fac" ? "×" + v.val : v.val + " t/min"}</span>),
    };
  });
  if (!plans.length) return null;
  if (compact) return (
    <Dropdown ariaLabel="Load example" placeholder={Object.keys(st.mode === "pop" ? st.pop : st.sel).length ? "Replace with example…" : "Load example…"} value=""
      options={plans.map((p, i) => ({ label: p.name, value: String(i) }))}
      onChange={i => load(plans[Number(i)].values)} />
  );
  return (
    <div className="calcExamples" id="presets">
      {plans.map(p => (
        <Button key={p.name} variant="outline" className="pbtn" onClick={() => load(p.values)}>
          <strong>{p.name}</strong>
          <span className="exampleGoods">{p.details}</span>
          <span className="exampleArrow" aria-hidden>→</span>
        </Button>
      ))}
    </div>
  );
}
