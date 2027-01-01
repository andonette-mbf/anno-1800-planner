import { Disclosure, DisclosureTitle } from "../ui/PageLayout";
import { useState } from "react";
import type { CalcState } from "@/lib/engine";
import { datasetFor } from "@/lib/dataset";
import {
  targetNames,
  DLC,
  enabled,
  gatesFor,
  packName,
  rome,
  specialists,
  specialistFor,
  type RomePlan,
} from "@/lib/rome";
import { Chip } from "../ui/Chip";
import { Dropdown } from "../ui/Dropdown";
import { Suggest } from "../ui/Suggest";
import { Button } from "../ui/button";

export function RomeControls({ st, patch }: { st: CalcState; patch: (p: Partial<CalcState>) => void }) {
  const [query, setQuery] = useState("");
  const plan = st.rome!;
  const { packs, gates = [], branch = "normal" } = plan;
  const item = specialistFor(plan);
  const change = (p: Partial<RomePlan>) => patch({ rome: { ...plan, ...p } });
  const allowed = specialists.filter(([, i]) => enabled(packs, i.p));
  const toggle = (bit: number) => {
    const packs = plan.packs ^ bit;
    const next: RomePlan = { ...plan, packs, gates: gates.filter((g) => gatesFor(packs).has(g)) };
    if (!specialistFor(next)) {
      delete next.specialist;
      delete next.branch;
    }
    if (!(packs & 4)) delete next.season;
    if (!(packs & 5)) delete next.mine;
    const d = datasetFor({ game: "anno117", rome: next });
    patch({
      rome: next,
      regionFilter: d.regions[st.regionFilter] ? st.regionFilter : 1,
      sel: Object.fromEntries(Object.entries(st.sel).filter(([id]) => d.goods[id])),
      pop: Object.fromEntries(Object.entries(st.pop).filter(([id]) => d.pop[id])),
    });
  };
  const modes = [
    ...new Set(
      item?.runs
        .filter(([p]) => enabled(packs, p))
        .map((r) => r[1])
        .concat(item.cons.map((c) => c[0])) ?? [],
    ),
  ];
  const runs = item?.runs.filter(([m, b]) => enabled(packs, m) && branch === b) ?? [];

  return (
    <div className="grid min-w-0 gap-2 mb-3 text-sm">
      <strong>Base game · optional expansions</strong>
      <div className="chips">
        {DLC.map(([bit, label]) => (
          <Chip key={bit} on={!!(packs & bit)} onClick={() => toggle(bit)}>
            {label}
          </Chip>
        ))}
      </div>
      {!!packs && (
        <small className="muted">Turning off a pack removes its exclusive targets from this plan.</small>
      )}
      {st.mode === "pop" && (
        <>
          <div className="chips">
            {["Low", "Medium", "High", "Very high"].map((lbl, i) => (
              <Chip key={lbl} on={st.cons === 100 + 25 * i} onClick={() => patch({ cons: 100 + 25 * i })}>
                {lbl} · {100 + 25 * i}%
              </Chip>
            ))}
          </div>
          <Disclosure>
            <DisclosureTitle>Conditional needs · {gates.length} enabled</DisclosureTitle>
            <p className="muted">Select effects active on these houses. The supply filter still applies.</p>
            <div className="chips">
              {Array.from(gatesFor(packs), ([id, label]) => (
                <Chip
                  key={id}
                  on={gates.includes(id)}
                  onClick={() =>
                    change({ gates: gates.includes(id) ? gates.filter((g) => g !== id) : [...gates, id] })
                  }
                >
                  {label}
                </Chip>
              ))}
            </div>
          </Disclosure>
        </>
      )}
      <div className="chips">
        {!!(packs & 5) && (
          <Chip on={!!plan.mine} onClick={() => change({ mine: !plan.mine })}>
            Prefer Coal Mine
          </Chip>
        )}
        <Chip on={!!plan.water} onClick={() => change({ water: !plan.water })}>
          Aqueducts · +50%
        </Chip>
      </div>
      {!!(packs & 4) && (
        <Dropdown
          ariaLabel="Egyptian season"
          value={plan.season ?? "plain"}
          onChange={(v) => change({ season: v as RomePlan["season"] })}
          options={[
            { value: "plain", label: "Egypt · baseline" },
            { value: "opening", label: "First cycle · ×1.125" },
            { value: "steady", label: "Recurring average · ×1.3" },
            { value: "harvest", label: "Harvest · ×2" },
            { value: "flood", label: "Flood · ×0.25" },
          ]}
        />
      )}
      <strong>Specialists · {allowed.length}</strong>
      <Suggest
        aria-label="Find a Rome specialist"
        placeholder="Search name, building or effect"
        strict
        filter={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        options={allowed
          .filter(([, i]) =>
            [
              i.n,
              i.r,
              packName(i.p),
              i.ship ? "ship" : "villa",
              ...i.effects.flatMap(([, scope, t, fx]) => [scope, targetNames(t, packs), fx]),
            ]
              .join(" ")
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
          )
          .map(([id, i]) => ({
            value: id,
            node: (
              <span className="flex flex-col">
                <b>{i.n}</b>
                <small>
                  {packName(i.p)} · {i.ship ? "Ship" : "Land"} · {i.r}
                </small>
              </span>
            ),
          }))}
        onPick={(id) => {
          setQuery("");
          change({ specialist: id, branch: "normal" });
        }}
      />
      {item && (
        <div className="grid min-w-0 gap-2 rounded-md border p-2">
          <strong>{item.n}</strong>
          <small>
            {packName(item.p)} · {item.r} · {item.ship ? "Ship" : "Land"}
          </small>
          {item.effects.map(([mode, scope, tgt, fx], i) => (
            <div key={i} className="text-xs">
              <b>
                {mode.split("/").join(" · ")} · {scope}
              </b>
              <div className="max-h-24 overflow-auto">{targetNames(tgt, packs)}</div>
              <div>{fx}</div>
            </div>
          ))}
          {item.hint && <small>Boost hint · {item.hint}</small>}
          {modes.length > 0 && (
            <div className="chips">
              {[...new Set(["normal", ...modes])].map((m) => (
                <Chip key={m} on={branch === m} onClick={() => change({ branch: m })}>
                  {m.split("/").pop()}
                </Chip>
              ))}
            </div>
          )}
          {runs.length > 0 && (
            <Disclosure>
              <DisclosureTitle>Production at 100% · {runs.length} recipes</DisclosureTitle>
              {runs.map(([, , id, rate, , , bonus]) => {
                const f = rome.factories[id];
                return (
                  <div key={id} className="text-xs">
                    {f.b} ({datasetFor(st).regions[f.r]}) · {Number(rate.toFixed(5))} {rome.goods[f.g]}/min
                    {Object.entries(bonus).map(([g, v]) => (
                      <span key={g}>
                        {" "}
                        · +{Number(v.toFixed(5))} {rome.goods[g]}/min
                      </span>
                    ))}
                  </div>
                );
              })}
            </Disclosure>
          )}
          <small role="status">
            {runs.length
              ? "Applies to matching producers in this plan. Returned inputs are netted. Other bonus goods are shown only."
              : item.cons.length
                ? "Applies to every eligible house in this plan."
                : "Reference only. No production or consumption changes applied."}
          </small>
          <Button variant="outline" onClick={() => change({ specialist: undefined, branch: undefined })}>
            Remove specialist
          </Button>
        </div>
      )}
      {(item || plan.water || (plan.season && plan.season !== "plain")) && (
        <small className="muted">
          One verified effect per building. Specialist rates take priority, followed by seasons, aqueducts and
          farm modules.
        </small>
      )}
    </div>
  );
}
