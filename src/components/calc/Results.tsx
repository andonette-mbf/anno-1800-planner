"use client";
import { Empty } from "../ui/empty";
import { TableRow, TableCell, Table, TableHeader, TableHead, TableBody } from "../ui/table";
import { Disclosure, DisclosureTitle } from "../ui/PageLayout";
import { Card } from "../ui/card";
import React from "react";
import { fmt } from "@/lib/data";
import { datasetFor } from "@/lib/dataset";
import {
  BuildingRow,
  CalcState,
  buildingName,
  buildingRows,
  dispTier,
  displaySort,
  effRate,
  optimPlan,
  perfectRatio,
  targets,
  wholePlan,
} from "@/lib/engine";
import { GAME_CONTENT } from "@/lib/games";
import { Button } from "../ui/button";
import { Chip } from "../ui/Chip";
import { Input } from "../ui/input";
import { ResourceControls, useResourceBuild } from "./ResourceBuild";
import { Examples } from "./Examples";
import { GoodIcon } from "../GoodIcon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { CatPill, FinalPill } from "./CatPill";

interface Props {
  st: CalcState;
  bumpGen: () => void;
  patch: (p: Partial<CalcState>) => void;
}

const TABS: { key: CalcState["tab"]; label: string; hint: string }[] = [
  { key: "whole", label: "Optimal build", hint: "Cover the targets with whole buildings, then use spare capacity." },
  { key: "buildings", label: "Buildings", hint: "Compare required output, building counts and surplus capacity." },
  { key: "ratio", label: "Perfect ratio", hint: "Find a repeatable production chain that runs at full capacity." },
  { key: "shared", label: "Shared resources", hint: "See which inputs serve several production lines." },
  { key: "tree", label: "Chain tree", hint: "Trace each product back to its raw materials." },
];

export function Results({ st, patch, bumpGen }: Props) {
  const D = datasetFor(st);
  const R = buildingRows(st);
  const controls = useResourceBuild(st);
  const preview = controls.preview;
  const ids = Object.keys(preview?.plan.dem ?? R.demand);
  const finals = ids.filter(id => D.goods[id].isFinal).length;
  const regions = new Set(ids.map(id => D.regionLabel(st, id))).size;
  const optimal = st.tab === "whole" ? preview?.plan ?? optimPlan(st) : null;
  const ratio = st.tab === "ratio" ? perfectRatio(st) : null;
  const totalStat = st.tab === "whole"
    ? fmt(optimal?.total ?? wholePlan(st, R.demand).total, 0)
    : fmt(R.totalBuildings, st.round ? 0 : 1);
  const selected = preview ? preview.mix.length + preview.unchanged.length : Object.keys(targets(st)).length;
  const hasInputs = st.mode === "pop" ? Object.values(st.pop).some(n => n > 0) : !!Object.keys(st.sel).length;
  const summary = [
    [optimal && optimal.total > optimal.baseTotal ? "Buildings incl. extras" : ratio ? "Target buildings" : "Buildings", totalStat],
    [st.mode === "pop" ? "Consumed goods" : "Production lines", selected],
    ["Distinct goods", ids.length, finals + " final"],
    ["Regions", regions],
  ];
  return (
    <section id="calc-results" className="calcResults" tabIndex={-1} aria-label="Calculation results">
      {!ids.length ? (
        <Card className="card calcStart">
          <h2>{hasInputs ? "No production needed yet" : "Start a production plan"}</h2>
          {hasInputs ? <p>{st.mode === "pop"
            ? st.rome ? "These houses have no active demand at the current settings." : "These residents have no active demand at the current settings."
            : "Enter a target above zero for at least one good."} An example will replace your inputs.</p> :
          <p>{st.mode === "pop"
            ? st.rome ? "Enter houses by tier to calculate demand." : "Enter residents by tier to calculate demand. Try a sample population to see how needs change."
            : "Choose goods and set targets in factories or tons per minute. You can also start with an example."}</p>}
          <Examples st={st} load={values => {
            patch(values);
            bumpGen();
            requestAnimationFrame(() => {
              const results = document.getElementById("calc-results");
              results?.focus({ preventScroll: true });
              if (window.matchMedia("(max-width:960px)").matches)
                results?.scrollIntoView({ block: "start" });
            });
          }} />
        </Card>
      ) : (
        <Card className="card">
          <div className="summary" id="summary">
            {summary.map(([label, value, extra]) => (
              <div className="stat" key={label}>
                <div className="k">{label}</div>
                <div className="v num">{value} {extra && <small>{extra}</small>}</div>
              </div>
            ))}
          </div>
          <Tabs value={st.tab} onValueChange={tab => patch({ tab: tab as CalcState["tab"] })}>
            <TabsList aria-label="Result views" className="tabs" id="tabs">
              {TABS.map(t => <TabsTrigger key={t.key} value={t.key} title={t.hint}
                className={`tab ${st.tab === t.key ? "on" : ""}`}>{t.label}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={st.tab} className="bd">
              {st.tab === "buildings" ? <BuildingsPane st={st} R={R} /> :
                st.tab === "shared" ? <SharedPane st={st} R={R} /> :
                st.tab === "whole" ? <>
                  <ResourceControls st={st} controls={controls} apply={sel => { patch({ sel }); bumpGen(); }} />
                  <OptimalPane st={st} p={optimal} />
                </> :
                st.tab === "ratio" ? <RatioPane st={st} p={ratio} /> : <TreePane st={st} />}
            </TabsContent>
          </Tabs>
        </Card>
      )}
      <Footer st={st} />
    </section>
  );
}

function Footer({ st }: { st: CalcState }) {
  return (
    <div className="footer">
      <Disclosure>
        <DisclosureTitle>Calculation notes and sources</DisclosureTitle>
        Rates use tons per minute at the selected productivity. Building counts depend on production times and recipe inputs.
        <br />
        {GAME_CONTENT[datasetFor(st).game].credits}
      </Disclosure>
      <span style={{ opacity: 0.55 }}>build 401 · Editable shipping plans</span>
    </div>
  );
}

/** Group label for a good: region, then the tier it is consumed at. */
function groupLabel(st: CalcState, id: string, suffix = ""): string {
  const D = datasetFor(st);
  const g = D.goods[id];
  const tier = dispTier(st, id);
  return g.isFinal
    ? `${D.regionLabel(st, id)} · ${tier ? D.tierLabels[tier] || tier : "—"}${suffix}`
    : `${D.regionLabel(st, id)} · intermediate / raw`;
}

function GroupRows({
  st,
  ids,
  colSpan,
  row,
}: {
  st: CalcState;
  ids: string[];
  colSpan: number;
  row: (id: string) => React.ReactNode;
}) {
  let lastGroup = "";
  const out: React.ReactNode[] = [];
  for (const id of ids) {
    const grp = groupLabel(st, id);
    if (grp !== lastGroup) {
      out.push(
        <TableRow className="grp" key={`grp:${grp}`}>
          <TableCell colSpan={colSpan}>{grp}</TableCell>
        </TableRow>
      );
      lastGroup = grp;
    }
    out.push(row(id));
  }
  return <>{out}</>;
}

function Bld({ st, id, extra }: { st: CalcState; id: string; extra?: React.ReactNode }) {
  const D = datasetFor(st);
  const g = D.goods[id];
  return (
    <div className="bld">
      <span className="dot" style={{ background: D.regionColor(st, id) }} />
      <div>
        <b>{buildingName(st, id)}</b>{" "}
        <span className="muted">
          → <GoodIcon name={g.name} game={D.game} />
          {g.name}
        </span>{" "}
        {extra}
      </div>
    </div>
  );
}

function BuildingsPane({ st, R }: { st: CalcState; R: ReturnType<typeof buildingRows> }) {
  const D = datasetFor(st);
  const [query, setQuery] = React.useState("");
  const [surplus, setSurplus] = React.useState(false);
  const term = query.trim().toLowerCase();
  const rows = R.rows.filter(r => (!surplus || r.sur > 1e-6) &&
    [D.goods[r.id].name, buildingName(st, r.id), D.regionLabel(st, r.id)]
      .some(v => v.toLowerCase().includes(term)))
    .sort((a, b) => displaySort(st, a.id, b.id));
  let lastGroup = "";
  const trs: React.ReactNode[] = [];
  for (const r of rows) {
    const g = D.goods[r.id];
    const grp = groupLabel(st, r.id, " need");
    if (grp !== lastGroup) {
      trs.push(
        <TableRow className="grp" key={`g:${grp}`}>
          <TableCell colSpan={6}>{grp}</TableCell>
        </TableRow>
      );
      lastGroup = grp;
    }
    const surCls = r.sur < 1e-6 ? "" : r.sur / (r.cap || 1) < 0.001 ? "surplus-ok" : "surplus-warn";
    const sharedBy = Object.keys(R.contrib[r.id] || {}).length;
    trs.push(
      <TableRow key={r.id}>
        <TableCell>
          <Bld
            st={st}
            id={r.id}
            extra={
              <>
                <FinalPill st={st} id={r.id} isFinal={g.isFinal} />{" "}
                {sharedBy > 1 && <span className="pill">shared ×{sharedBy}</span>}
              </>
            }
          />
        </TableCell>
        {r.gathered ? (
          <>
            <TableCell className="num muted" title="Gathered from an island deposit — nothing to build">
              gather
            </TableCell>
            <TableCell className="num muted">—</TableCell>
            <TableCell className="num">{fmt(r.dem)}</TableCell>
            <TableCell className="num muted">—</TableCell>
            <TableCell className="num">—</TableCell>
          </>
        ) : (
          <>
            <TableCell className="num round big">×{st.round ? r.cnt : fmt(r.exact)}</TableCell>
            <TableCell className="num muted">{fmt(r.er)}</TableCell>
            <TableCell className="num">{fmt(r.dem)}</TableCell>
            <TableCell className="num muted">{fmt(r.exact)}</TableCell>
            <TableCell className={`num ${surCls}`}>{r.sur > 1e-6 ? `+${fmt(r.sur)}` : "—"}</TableCell>
          </>
        )}
      </TableRow>
    );
  }
  const anyGathered = rows.some((r) => r.gathered);
  return (
    <>
      <div className="calcFilter">
        <Input type="search" aria-label="Filter buildings" title="Search by building, good or region" placeholder="Filter buildings…"
          value={query} onChange={e => setQuery(e.target.value)} />
        <Chip on={surplus} onClick={() => setSurplus(!surplus)}>Surplus only</Chip>
        {(surplus || term) && <Button variant="ghost" onClick={() => {
          setQuery(""); setSurplus(false);
        }}>Clear filters</Button>}
      </div>
      {(surplus || term) && <p className="note" role="status">Showing {rows.length} of {R.rows.length} rows. Totals cover the full plan.</p>}
      <Table className="buildTable">
        <TableHeader>
          <TableRow>
            <TableHead>Building → good</TableHead>
            <TableHead>Build</TableHead>
            <TableHead>Rate t/min</TableHead>
            <TableHead>Need t/min</TableHead>
            <TableHead>Exact</TableHead>
            <TableHead>Spare t/min</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{trs}</TableBody>
      </Table>
      <div className="legend">
        {Object.entries(D.regions).map(([k, label]) => (
          <span key={k}>
            <span className="dot" style={{ background: D.regionTint(Number(k)) }} />
            {label}
          </span>
        ))}
        {Object.entries(D.catLabels).map(([k, [label, cls, hint]]) => (
          <span key={k}>
            <span className={`pill ${cls}`}>{label}</span> {hint}
          </span>
        ))}
        <span>no pill = production good</span>{" "}
        {anyGathered && <span>gather = from an island deposit, not a building</span>}{" "}
        <span className="surplus-warn">Surplus = spare capacity from rounding up</span>
      </div>
    </>
  );
}

function SharedPane({ st, R }: { st: CalcState; R: ReturnType<typeof buildingRows> }) {
  const D = datasetFor(st);
  const shared = R.rows
    .filter((r) => !r.gathered)
    .map((r) => r.id)
    .filter((id) => Object.keys(R.contrib[id] || {}).length > 1)
    .sort(
      (a, b) =>
        Object.keys(R.contrib[b]).length - Object.keys(R.contrib[a]).length ||
        D.regionRank(st, a) - D.regionRank(st, b)
    );
  if (!shared.length)
    return (
      <Empty className="empty">
        No shared resources yet.
        <br />
        <span className="muted">{GAME_CONTENT[D.game].sharedExample}</span>
      </Empty>
    );
  return (
    <>
      <p className="note">
        These inputs serve multiple production lines. Pooling demand can save buildings when you round up.
      </p>
      {shared.map((id) => {
        const g = D.goods[id];
        const o = R.byId[id];
        const consumers = Object.entries(R.contrib[id]).sort((a, b) => b[1] - a[1]);
        const sharedBuild = st.round ? Math.ceil(o.exact - 1e-9) : o.exact;
        let separately = 0;
        for (const [, tpm] of consumers) {
          const c = tpm / o.er;
          separately += st.round ? Math.ceil(c - 1e-9) : c;
        }
        const saves = separately - sharedBuild;
        return (
          <div className="shareCard" key={id}>
            <h3>
              <span
                className="dot"
                style={{ background: D.regionColor(st, id), display: "inline-block" }}
              />{" "}
              {buildingName(st, id)} → <GoodIcon name={g.name} game={D.game} />
              {g.name} <span className="muted">· {fmt(o.er)}/min each</span>
            </h3>
            <div className="flow">
              <span className="tag">
                Total need <b>{fmt(o.dem)}</b> t/min
              </span>
              <span className="tag">
                Shared build <b>{sharedBuild}</b>
              </span>
              <span className="tag">
                If built separately <b>{separately}</b>
              </span>
              {saves > 0 ? (
                <span className="tag save">
                  ↓ saves {fmt(saves)} building{saves > 1 ? "s" : ""}
                </span>
              ) : (
                <span className="tag">no rounding loss</span>
              )}
            </div>
            <div className="flow">
              {consumers.map(([cid, tpm]) => (
                <span className="tag" key={cid}>
                  {D.goods[cid].name}: <b>{fmt(tpm)}</b> t/min
                </span>
              ))}
            </div>
            <SurplusHint st={st} id={id} row={o} />
          </div>
        );
      })}
    </>
  );
}

function SurplusHint({ st, id, row }: { st: CalcState; id: string; row: BuildingRow }) {
  const D = datasetFor(st);
  const spare = (st.round ? Math.ceil(row.exact - 1e-9) : row.exact) * row.er - row.dem;
  if (spare <= 1e-6) return <div className="note">Perfectly balanced — no spare capacity.</div>;
  // Which buildings could eat the spare — resolved through the plan's own
  // recipes, since in 117 a good's inputs depend on the region you build in.
  const feeds = Object.values(D.goods)
    .filter((g) => D.recipe(st, g.id).inputs.some((i) => i.good === id))
    .filter((g) => effRate(st, g.id) > 0)
    .slice(0, 4)
    .map((g) => `${fmt(spare / effRate(st, g.id))}× ${buildingName(st, g.id)}`);
  return (
    <div className="note">
      Spare <b className="surplus-warn">+{fmt(spare)}</b> t/min from rounding up — enough to also
      feed about {feeds.join(", ") || "—"} elsewhere.
    </div>
  );
}

function OptimalPane({ st, p }: { st: CalcState; p: ReturnType<typeof optimPlan> }) {
  const D = datasetFor(st);
  if (!p) return null;
  const ids = Object.keys(p.counts).sort((a, b) => displaySort(st, a, b));
  const adds = Object.entries(p.added)
    .map(([f, c]) => `+${c}× ${D.goods[f].name}`)
    .join(", ");
  const bu = Math.round(100 * p.baseUtil);
  const au = Math.round(100 * p.util);
  return (
    <>
      <div className="planAdvice">
        <strong>{p.baseTotal} buildings required</strong>
        <span>{bu}% utilisation · Shared inputs are pooled and rounded up once.</span>
        {adds && <>
          <strong>{p.total} with optional extras</strong>
          <span>{au}% utilisation · {adds}. These use spare capacity without extra input buildings.
            The table includes these optional buildings.</span>
        </>}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Building → good</TableHead>
            <TableHead>Build</TableHead>
            <TableHead>Used</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <GroupRows
            st={st}
            ids={ids}
            colSpan={3}
            row={(id) => {
              const u = p.dem[id] / (p.cap[id] || 1);
              const uc = u > 0.999 ? "surplus-ok" : u > 0.85 ? "" : "surplus-warn";
              const ad = p.added[id] || 0;
              return (
                <TableRow key={id}>
                  <TableCell>
                    <Bld st={st} id={id} extra={<CatPill st={st} id={id} />} />
                  </TableCell>
                  <TableCell className="num round big">
                    ×{p.counts[id]}
                    {ad ? <small className="optionalCount">{p.baseCounts[id]} required + {ad} optional</small> : null}
                  </TableCell>
                  <TableCell className={`num ${uc}`}>{Math.round(100 * u)}%</TableCell>
                </TableRow>
              );
            }}
          />
        </TableBody>
      </Table>
    </>
  );
}

function RatioPane({ st, p }: { st: CalcState; p: ReturnType<typeof perfectRatio> }) {
  const D = datasetFor(st);
  if (!p)
    return (
      <Empty className="empty">
        No compact zero-waste ratio exists for this selection at these settings.
        <br />
        <span className="muted">
          Chains with awkward rates (silo feed, odd productivity %) may never divide evenly — the
          Optimal build tab still gives the cheapest plan.
        </span>
      </Empty>
    );
  const rows = [...p.rows].sort((a, b) => displaySort(st, a.id, b.id));
  const T = targets(st);
  let mult = 0;
  p.finals.forEach((f, j) => {
    const cover = T[f] / (p.counts[j] * effRate(st, f));
    if (cover > mult) mult = cover;
  });
  return (
    <>
      <div className="planAdvice">
        <strong>{p.total} buildings per blueprint · 100% utilisation</strong>
        <span>{p.finals.map((f, j) => `${p.counts[j]}× ${D.goods[f].name}`).join(" + ")}</span>
        <span>The smallest full-capacity ratio is independent of your target quantities.
          {mult > 0 && <> Your targets need about <b>{fmt(mult, 2)}×</b> this blueprint.</>}</span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Building → good</TableHead>
            <TableHead>Ratio</TableHead>
            <TableHead>Makes t/min</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <GroupRows
            st={st}
            ids={rows.map((r) => r.id)}
            colSpan={3}
            row={(id) => {
              const r = rows.find((x) => x.id === id)!;
              return (
                <TableRow key={id}>
                  <TableCell>
                    <Bld st={st} id={id} extra={<CatPill st={st} id={id} />} />
                  </TableCell>
                  <TableCell className="num round big">×{r.c}</TableCell>
                  <TableCell className="num muted">{fmt(r.c * effRate(st, id))}</TableCell>
                </TableRow>
              );
            }}
          />
        </TableBody>
      </Table>
    </>
  );
}

function TreePane({ st }: { st: CalcState }) {
  const T = targets(st);
  const ids = Object.keys(T);
  if (!ids.length) return null;
  return (
    <div className="tree">
      <p className="note">Each chain shows its own inputs. See Buildings for the combined totals.</p>
      <ul>
        {ids.map((id) => (
          <TreeNode key={id} st={st} id={id} tpm={T[id]} />
        ))}
      </ul>
    </div>
  );
}

function TreeNode({ st, id, tpm }: { st: CalcState; id: string; tpm: number }) {
  const D = datasetFor(st);
  const g = D.goods[id];
  const r = D.recipe(st, id);
  const er = effRate(st, id);
  const exact = er > 0 ? tpm / er : 0;
  const cnt = st.round ? Math.ceil(exact - 1e-9) : exact;
  const kids: [string, number][] = r.inputs.map((i) => [i.good, tpm * i.qty]);
  // The two per-building edges, shown as children like any other input.
  if (er > 0) {
    if (st.silo && r.siloFeed) kids.push([r.siloFeed, (tpm * D.siloFeedRate) / er]);
    if (r.fuel && D.fuelGood) kids.push([D.fuelGood, (tpm * (r.fuelRate ?? D.fuelPerMin)) / er]);
  }
  return (
    <li>
      <span className="row">
        <span className="cnt">{r.gathered ? "gather" : `${fmt(cnt, st.round ? 0 : 1)}×`}</span>{" "}
        <b>{buildingName(st, id)}</b>{" "}
        <span className="muted">
          → <GoodIcon name={g.name} game={D.game} />
          {g.name} · {fmt(tpm)} t/min
        </span>
      </span>
      {kids.length > 0 && (
        <ul>
          {kids.map(([kid, ktpm], i) => (
            <TreeNode key={`${kid}:${i}`} st={st} id={kid} tpm={ktpm} />
          ))}
        </ul>
      )}
    </li>
  );
}
