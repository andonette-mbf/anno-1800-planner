"use client";
import { Disclosure, DisclosureTitle } from "../ui/PageLayout";
import { Card } from "../ui/card";
import React, { useState } from "react";
import { fmt } from "@/lib/data";
import { bandLabels, datasetFor } from "@/lib/dataset";
import { CalcState, Selection, baseRate, buildingName, needActive } from "@/lib/engine";
import { GAME_CONTENT } from "@/lib/games";
import { GoodIcon } from "../GoodIcon";
import { RomeControls } from "./RomeControls";
import { Dropdown } from "../ui/Dropdown";
import { CatPill } from "./CatPill";
import { Examples } from "./Examples";
import { SavedPlans } from "./SavedPlans";
import { Suggest } from "../ui/Suggest";
import { Button } from "../ui/button";
import { Chip } from "../ui/Chip";
import { Segmented } from "../ui/Segmented";
import { Slider } from "../ui/slider";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

interface Props {
  st: CalcState;
  patch: (p: Partial<CalcState>) => void;
  gen: number;
  bumpGen: () => void;
  loadState: (st: CalcState) => void;
}

// In 1800 the region chips filter the good list. In 117 they pick the region the
// plan is BUILT in — which selects the producer, and therefore the rate and the
// chain — so the list is never filtered there, only reordered (home region
// first, cross-region imports last).
function finalGoodsList(st: CalcState) {
  const D = datasetFor(st);
  const all = Object.values(D.goods).filter((g) => st.rome || g.isFinal);
  if (D.regionIsPlanning) return all;
  return all.filter((g) => !st.regionFilter || g.region === st.regionFilter);
}

export function LeftPanel({ st, patch, gen, bumpGen, loadState }: Props) {
  const D = datasetFor(st);
  const selCount = Object.keys(st.sel).length;
  const residents = Object.values(st.pop).reduce((a, b) => a + (+b || 0), 0);
  const hasInputs = st.mode === "goods" ? selCount > 0 : residents > 0;
  return (
    <Card className="card stack calcInputs" id="calc-inputs" tabIndex={-1}>
      <div className="hd">
        <h2>Plan inputs</h2>
        <span className="muted" id="selCount">
          {st.mode === "pop" ? fmt(residents, 0) + (st.rome ? " houses" : " residents") : selCount + " selected"}
        </span>
      </div>
      <div className="bd">
        <Segmented
          aria-label="Plan by"
          id="modeTog"
          className="toggle"
          grow
          style={{ marginBottom: 12 }}
          value={st.mode === "pop" ? "pop" : "goods"}
          onPick={(mode) => st.mode !== mode && patch({ mode })}
          options={[
            { value: "goods", label: st.rome ? "Goods" : "Final goods" },
            { value: "pop", label: st.rome ? "Houses" : "Population" },
          ]}
        />
        {st.rome && <RomeControls st={st} patch={patch} />}
        {D.regionIsPlanning && <RegionChips st={st} patch={patch} />}
        <div className="calcReplace">
          <Examples st={st} compact load={values => { patch(values); bumpGen(); }} />
          <Button variant="outline" disabled={!hasInputs} onClick={() => {
            patch(st.mode === "goods" ? { sel: {} } : { pop: {} });
            bumpGen();
          }}>Clear</Button>
        </div>
        <div id="goodsPanel" className={st.mode === "pop" ? "hidden" : ""}>
          <GoodsPanel st={st} patch={patch} gen={gen} />
        </div>
        <div id="popPanel" className={st.mode === "pop" ? "" : "hidden"}>
          <PopPanel st={st} patch={patch} gen={gen} />
        </div>
        <Disclosure className="calcSettings">
          <DisclosureTitle>Production settings
            <span>{[st.prod + "% productivity", st.round ? "Rounded up" : "Exact",
              D.hasCoalChoice && (st.coalTime === 15 ? "Coal Mine" : "Charcoal Kiln"),
              D.hasElectricity && st.electricity && "Electricity", st.silo && "Silos"
            ].filter(Boolean).join(" · ")}</span>
          </DisclosureTitle>
          <Settings st={st} patch={patch} />
        </Disclosure>
        <SavedPlans st={st} loadState={loadState} />
      </div>
    </Card>
  );
}

/** The region chips: a filter in 1800, the plan's build region in 117. */
export function RegionChips({
  st,
  patch,
}: {
  st: CalcState;
  patch: (p: Partial<CalcState>) => void;
}) {
  const D = datasetFor(st);
  const entries = Object.entries(D.regions).map(([k, v]) => [Number(k), v] as [number, string]);
  const chips: [number, string][] = D.regionIsPlanning ? entries : [[0, "All"], ...entries];
  return (
    <>
      {D.regionIsPlanning && (
        <div className="note" style={{ margin: "0 0 6px" }}>
          <b>Build region</b> · Changes recipes and production rates.
        </div>
      )}
      <div className="chips" id="regionChips">
        {chips.map(([r, label]) => (
          <Chip key={r} on={st.regionFilter === r} onClick={() => patch({ regionFilter: r })}>
            {label}
          </Chip>
        ))}
      </div>
    </>
  );
}

function GoodsPanel({
  st,
  patch,
  gen,
}: {
  st: CalcState;
  patch: (p: Partial<CalcState>) => void;
  gen: number;
}) {
  const D = datasetFor(st);
  const [query, setQuery] = useState("");
  const tierName = (t: string | null) => (t ? D.tierLabels[t] || t : "—");
  const q = query.toLowerCase().trim();
  let options = finalGoodsList(st).filter((g) => !st.sel[g.id]);
  if (q)
    options = options.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        buildingName(st, g.id).toLowerCase().includes(q) ||
        tierName(g.tier).toLowerCase().includes(q)
    );
  options.sort(
    (a, b) =>
      D.regionRank(st, a.id) - D.regionRank(st, b.id) ||
      (D.tierOrder[a.tier ?? ""] ?? 99) - (D.tierOrder[b.tier ?? ""] ?? 99) ||
      a.name.localeCompare(b.name)
  );

  const selIds = Object.keys(st.sel).sort(
    (a, b) =>
      D.regionRank(st, a) - D.regionRank(st, b) ||
      (D.tierOrder[D.goods[a].tier ?? ""] ?? 99) - (D.tierOrder[D.goods[b].tier ?? ""] ?? 99)
  );

  return (
    <>
      {!D.regionIsPlanning && <>
        <div className="calcLabel">Filter goods by region</div>
        <RegionChips st={st} patch={patch} />
      </>}
      <div className="searchrow">
        <Suggest
          id="search"
          aria-label="Add a good"
          placeholder="Find goods, buildings or tiers"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // The list is the choice here, and it is filtered above — by good,
          // by building and by tier, which a plain text match can't do.
          strict
          filter={false}
          empty="No matches"
          onPick={(id) => {
            patch({ sel: { ...st.sel, [id]: { mode: D.goods[id].building ? "fac" : "tpm", val: 1 } } });
            setQuery("");
          }}
          options={options.map((g) => ({
            value: g.id,
            node: (
              <span className="flex w-full items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <b className="font-semibold">
                    <GoodIcon name={g.name} game={D.game} />
                    {g.name} <CatPill st={st} id={g.id} />
                  </b>
                  <span className="text-xs text-muted-foreground">
                    {buildingName(st, g.id)} · {fmt(baseRate(st, g.id))}/min
                  </span>
                </span>
                <small className="shrink-0 text-muted-foreground">
                  {D.regionLabel(st, g.id)} · {tierName(g.tier)}
                </small>
              </span>
            ),
          }))}
        />
      </div>
      <div className="selected" id="selected">
        {selIds.map((id) => <SelRow key={`${id}:${gen}`} st={st} id={id} patch={patch} />)}
      </div>
    </>
  );
}

function SelRow({
  st,
  id,
  patch,
}: {
  st: CalcState;
  id: string;
  patch: (p: Partial<CalcState>) => void;
}) {
  const D = datasetFor(st);
  const g = D.goods[id];
  const s = st.sel[id];
  return (
    <div className="sel">
      <span className="dot" style={{ background: D.regionColor(st, id) }} />
      <div className="nm">
        <b title={g.name}>
          <GoodIcon name={g.name} game={D.game} />
          {g.name}
        </b>
        <span>
          {buildingName(st, id)} · {D.regionLabel(st, id)}
        </span>
      </div>
      <Input
        type="number"
        min={0}
        step={0.5}
        aria-label={`Target for ${g.name}`}
        defaultValue={s.val}
        className="valIn"
        onChange={(e) => {
          const val = Math.max(0, parseFloat(e.target.value) || 0);
          patch({ sel: { ...st.sel, [id]: { ...s, val } } });
        }}
      />
      <Dropdown
        className="unit"
        ariaLabel={`Unit for ${g.name}`}
        value={s.mode}
        onChange={(v) =>
          patch({ sel: { ...st.sel, [id]: { ...s, mode: v as Selection["mode"] } } })
        }
        options={[
          ...(g.building ? [{ value: "fac", label: "factories" }] : []),
          { value: "tpm", label: "t/min" },
        ]}
      />
      <Button
        variant="ghost"
        className="x px-1.5 text-[18px] text-muted-foreground hover:text-foreground"
        aria-label={`Remove ${g.name}`}
        title="Remove good"
        onClick={() => {
          const sel = { ...st.sel };
          delete sel[id];
          patch({ sel });
        }}
      >
        ×
      </Button>
    </div>
  );
}

function PopulationRegion({ initial, children }: { initial: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial);
  return <Disclosure className="popRegion" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    {children}
  </Disclosure>;
}

function PopPanel({
  st,
  patch,
  gen,
}: {
  st: CalcState;
  patch: (p: Partial<CalcState>) => void;
  gen: number;
}) {
  const D = datasetFor(st);
  const groups: Record<number, string[]> = {};
  for (const tid in D.pop) (groups[D.pop[tid].region] = groups[D.pop[tid].region] || []).push(tid);
  const regionIds = Object.keys(D.regions)
    .map(Number)
    .sort((a, b) => a - b);
  const totalRes = Object.values(st.pop).reduce((a, b) => a + (+b || 0), 0);


  return (
    <>
      <div className="note" style={{ margin: "0 0 4px" }}>
        Enter how many <b>{st.rome ? "houses" : "residents"}</b> you have at each tier.{" "}
        {D.regionIsPlanning ? (
          <>
            Every tier also needs goods its own region can&apos;t make — those show up as{" "}
            <b>imports</b> in the results, and you ship them in.
          </>
        ) : (
          <>
            Needs unlock at their in-game population thresholds, so early counts only demand the
            goods they&apos;d really consume.{" "}
            <span className="muted">
              Postal service and a few late-DLC luxury goods aren&apos;t modelled.
            </span>
          </>
        )}
      </div>
      {/* Which needs control a game gets is its dataset's model, not its
          region behaviour — a third model would add a third case here. */}
      {D.needsModel === "bands" ? (
        <BandPicker st={st} patch={patch} />
      ) : (
        <LifestyleToggle st={st} patch={patch} />
      )}
      <div className="setrow" style={{ margin: "6px 0 0" }}>
        <span>
          Consumption rate <span className="muted">(item buffs lower it)</span>
        </span>
        <output id="consOut">{st.cons}%</output>
      </div>
      <Slider
        id="consRange"
        aria-label="Consumption rate"
        min={50}
        max={st.rome ? 175 : 150}
        step={1}
        value={[st.cons]}
        onValueChange={([cons]) => patch({ cons })}
      />
      {regionIds.map((r) =>
        groups[r] ? (
          <PopulationRegion key={`${r}:${gen}`}
            initial={r === regionIds[0] || groups[r].some(t => !!st.pop[t])}>
            <DisclosureTitle>{D.regions[r]}
              <span>{fmt(groups[r].reduce((sum, id) => sum + (st.pop[id] || 0), 0), 0)} {st.rome ? "houses" : "residents"}</span>
            </DisclosureTitle>
            {groups[r].map((tid) => {
              const t = D.pop[tid];
              const v = st.pop[tid] || 0;
              const act = Object.values(t.n).filter((d) => needActive(st, d, tid)).length;
              const tot = Object.keys(t.n).length;
              return (
                <div className="sel" key={tid}>
                  <span className="dot" style={{ background: D.regionTint(r) }} />
                  <div className="nm">
                    <b title={t.lbl}>{t.lbl}</b>
                    <span>
                      {v ? `${act} of ${tot} needs active` : `${tot} needs`}
                      {t.housed ? ` · house ${t.housed}` : ""}
                    </span>
                  </div>
                  <Input
                    key={`${tid}:${gen}`}
                    type="number"
                    min={0}
                    step={st.rome ? 1 : 10}
                    aria-label={`${t.lbl} ${st.rome ? "houses" : "residents"}`}
                    defaultValue={v || ""}
                    placeholder="0"
                    className="popIn valIn"
                    onChange={(e) => {
                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                      const pop = { ...st.pop };
                      if (val) pop[tid] = val;
                      else delete pop[tid];
                      patch({ pop });
                    }}
                  />
                </div>
              );
            })}
          </PopulationRegion>
        ) : null
      )}
      <div
        className="setrow"
        style={{ marginTop: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}
      >
        <span>Total {st.rome ? "houses" : "residents"}</span>
        <output id="popTot">{fmt(totalRes, 0)}</output>
      </div>
    </>
  );
}

/** 1800: lifestyle needs are an optional extra on top of needs + wants. */
function LifestyleToggle({
  st,
  patch,
}: {
  st: CalcState;
  patch: (p: Partial<CalcState>) => void;
}) {
  return (
    <div className="setrow" style={{ margin: "8px 0 2px" }}>
      <span>
        Lifestyle needs <span className="muted">(optional · bonus residents)</span>
      </span>{" "}
      <Segmented
        id="lifeTog"
        className="toggle"
        value={st.lifestyle ? "on" : "off"}
        onPick={(v) => patch({ lifestyle: v === "on" })}
        options={[
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ]}
      />
    </div>
  );
}

/** 117: needs carry no unlock thresholds, only one of four supply bands. This
 *  is how far up the player is actually supplying them. */
function BandPicker({ st, patch }: { st: CalcState; patch: (p: Partial<CalcState>) => void }) {
  const band = st.band ?? 2;
  const labels = bandLabels(datasetFor(st));
  return (
    <>
      <div className="setrow" style={{ margin: "8px 0 2px" }}>
        <span>
          Consume up to <span className="muted">(supply weights, not unlock levels)</span>
        </span>
      </div>
      <div className="chips" style={{ marginBottom: 4 }}>
        {labels.map((label, i) => (
          <Chip
            key={label}
            on={band === i}
            title={
              i === 0
                ? "Only goods with supply weight 1"
                : `Everything up to and including ${label}`
            }
            onClick={() => patch({ band: i })}
          >
            {i === 0 ? label : `+ ${label}`}
          </Chip>
        ))}
      </div>
    </>
  );
}

function Settings({ st, patch }: { st: CalcState; patch: (p: Partial<CalcState>) => void }) {
  const D = datasetFor(st);
  const hasCoalChoice = D.hasCoalChoice;
  const hasElectricity = D.hasElectricity;
  return (
    <div className="settings">
      <div className="setrow">
        <Label id="prodLbl">Productivity (items / trade union)</Label>
        <output id="prodOut">{st.prod}%</output>
      </div>
      <Slider
        id="prod"
        aria-labelledby="prodLbl"
        min={50}
        max={500}
        step={5}
        value={[st.prod]}
        onValueChange={([prod]) => patch({ prod })}
      />
      {hasCoalChoice && (
        <div className="setrow">
          <span className="coalSource">Coal source</span>{" "}
          <Segmented
            id="coalTog"
            className="toggle"
            value={st.coalTime === 15 ? "15" : "30"}
            onPick={(v) => patch({ coalTime: v === "15" ? 15 : 30 })}
            options={[
              { value: "30", label: "Charcoal Kiln · 2/min" },
              { value: "15", label: "Coal Mine · 4/min" },
            ]}
          />
        </div>
      )}
      {hasElectricity && (
        <div className="setrow">
          <span>
            Electricity <span className="muted">(Old World ×2)</span>
          </span>{" "}
          <Segmented
            id="elecTog"
            className="toggle"
            value={st.electricity ? "on" : "off"}
            onPick={(v) => patch({ electricity: v === "on" })}
            options={[
              { value: "off", label: "Off" },
              { value: "on", label: "On ⚡" },
            ]}
          />
        </div>
      )}
      <div className="setrow">
        <span>
          {st.rome ? "Farm modules" : "Silos"} <span className="muted">{GAME_CONTENT[D.game].siloHint}</span>
        </span>{" "}
        <Segmented
          id="siloTog"
          className="toggle"
          value={st.silo ? "on" : "off"}
          onPick={(v) => patch({ silo: v === "on" })}
          options={[
            { value: "off", label: "Off" },
            { value: "on", label: "On 🌾" },
          ]}
        />
      </div>
      <div className="setrow">
        <span>Round buildings up</span>{" "}
        <Segmented
          id="roundTog"
          className="toggle"
          value={st.round ? "on" : "off"}
          onPick={(v) => patch({ round: v === "on" })}
          options={[
            { value: "on", label: "On" },
            { value: "off", label: "Off (exact)" },
          ]}
        />
      </div>
      {D.fuelGood && (
        <div className="note">
          🔥 Fuel is counted automatically: a fuelled building normally burns{" "}
          {fmt(D.fuelPerMin)} t/min of {D.goods[D.fuelGood]?.name ?? D.fuelGood} while it runs, so
          it scales with the building count rather than with output.
        </div>
      )}
    </div>
  );
}
