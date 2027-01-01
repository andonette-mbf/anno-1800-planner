import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { itemGood, type LedgerRow } from "@/lib/ledger";
import { fmt, SILO_FEED } from "@/lib/data";
import { upgradeHousingPlan } from "@/lib/houseAddition";
import { Dropdown } from "./ui/Dropdown";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { IslandName } from "./IslandName";
import { buildingWorkforce, buildStaffing, localWorkforce, poolWorkforce } from "@/lib/workforce";
import { DATASETS } from "@/lib/dataset";
import { startSupply } from "@/lib/supplyStart";
import { taskKey } from "@/lib/taskKey";
import { Checkbox } from "./ui/checkbox";
import { BUILD_TASK_NOTE, SHIP_IN, taskBuilding, taskIsle, findTask, preparedSlice, settledLedgers, taskBuildSteps, type BuildWhy } from "@/lib/autotasks";
import { describeGoals, exportGoals, islandPaused } from "@/lib/islandSetup";
import { productionPlan, pooledConstruction, constructionRows, productionOrders } from "@/lib/productionPlan";
import { carries } from "@/lib/routes";
import { useCompanion, type CompanionData } from "@/lib/store";
import type { Game } from "@/lib/games";
import { shortRate } from "./trackerShared";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

const farmhouses = (n: number) => `${n} Farmer house${n === 1 ? "" : "s"}`;

function UpgradeHousing({ island, tier, shortage, close }: { tier: "workers" | "artisans"; island: string; shortage: number; close: () => void }) {
  const { data, game, addHouses } = useCompanion();
  const worker = tier === "workers";
  const from = worker ? "farmers" : "workers";
  const label = worker ? "Worker" : "Artisan";
  const source = worker ? "Farmer" : "Worker";
  const members = poolWorkforce(data, island, game)?.members ?? [island];
  const [selected, select] = useState("");
  const growing = members.filter(name => !data.islandSetups[name]?.hold);
  const candidates = growing.length ? growing : members;
  const home = members.includes(selected) ? selected : candidates.reduce((best, next) =>
    (data.islandSetups[next]?.houses?.[from] ?? 0) > (data.islandSetups[best]?.houses?.[from] ?? 0) ? next : best, candidates.includes(island) ? island : candidates[0]);
  const [amount, setAmount] = useState<string>();
  const plan = upgradeHousingPlan(data, home, tier, shortage, Number(amount));
  if (!plan) return <div>Check the island’s house counts to estimate upgrades.</div>;
  const n = Number(amount ?? plan.upgrades);
  const valid = Number.isSafeInteger(n) && n > 0 && n <= 1000000;
  const upgrade = () => {
    if (!valid || plan.before) return;
    addHouses(home, tier, n);
    close();
  };
  return <>
    {members.length > 1 && <Dropdown ariaLabel="Upgrade houses on" value={home}
      onChange={name => { select(name); setAmount(undefined); }}
      options={members.map(name => ({ value: name, label: name }))} />}
    {data.islandSetups[home]?.hold && <p role="status">{home} is on Hold. Check occupancy and idle buildings first.
      Upgrading homes here changes the housing mix.</p>}
    <strong>Add at least {plan.upgrades} {label} house{plan.upgrades === 1 ? "" : "s"}</strong>
    <div className="flex items-center gap-2">
      <Input type="number" min={1} max={1000000} step={1} className="w-16"
        aria-label={`${label} houses to add on ${home}`} value={amount ?? String(plan.upgrades)}
        onFocus={e => e.currentTarget.select()} onChange={e => setAmount(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) upgrade(); }
        }} />
      <Button variant="outline" disabled={!valid || !!plan.before} onClick={upgrade}>Upgrade {source} houses</Button>
    </div>
    {valid && plan.before > 0 && (worker ? <Button variant="outline" onClick={() => addHouses(home, "farmers", plan.before)}>
      First add {farmhouses(plan.before)}
    </Button> : <small>Upgrade {plan.before} more Farmer houses to Workers first.</small>)}
    {valid && plan.missing > 0 && <small>After upgrading, {plan.missing} {source}s short{plan.replacements > 0 && ` · add ${farmhouses(plan.replacements)}`}.</small>}
  </>;
}

function HousingGap({ island, tier, shortage, detail, text }: {
  island: string; tier: string; shortage: number; detail: string; text: string;
}) {
  const { game, data, setIslandOff } = useCompanion();
  const [open, setOpen] = useState(false);
  if (game !== "anno1800" || (tier !== "workers" && tier !== "artisans"))
    return <small className="text-xs font-semibold" title={detail}>{text}</small>;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button type="button" className="text-xs font-semibold underline underline-offset-4" title={detail}>
        {text} · Houses ▾
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label={tier === "workers" ? "Worker housing plan" : "Artisan housing plan"} collisionPadding={10}
      className="flex w-80 max-w-[calc(100vw-20px)] flex-col gap-3 text-sm tabular-nums">
      <small>{detail}</small>
      {open && (poolWorkforce(data, island, game)?.members ?? [island]).map(name =>
        data.islandChecks[name]?.map((line, i) => {
          if (!line.done || line.off || line.t !== "Sailing Shipyard") return null;
          const job = buildingWorkforce(line.t, data.islandRegions[name], game);
          if (job?.tier !== tier) return null;
          const jobs = job.n * (line.n || 1);
          return <div key={JSON.stringify([name,i])}>
            <small>{name} · {jobs} Workers counted for shipbuilding. Resume in Inventory when building ships.</small>
            <Button variant="outline" onClick={() => { setIslandOff(name, i, true); setOpen(false); }}>
              Mark {line.n && line.n > 1 ? "all shipyards" : "shipyard"} idle
            </Button>
          </div>;
        }))}
      <UpgradeHousing island={island} tier={tier} shortage={shortage} close={() => setOpen(false)} />
    </PopoverContent>
  </Popover>;
}

export function BuildStaffing({ island, name, n, compact }: { island: string; name: string; n: number; compact?: boolean }) {
  const { data, game } = useCompanion();
  const w = buildStaffing(data, island, name, n, game);
  if (compact && !w?.extra) return null;
  // Depot has no jobs in any region (wiki rev 26491). Other missing
  // workforce figures may simply be unknown.
  if (!w && game === "anno1800" && name === "Depot") return <small className="text-xs muted">No workforce required</small>;
  if (!w) return null;
  const detail = `${w.have} ${w.label} ${w.shared ? "across commuter islands" : "on " + island} · ${w.employed} existing jobs + ${w.jobs} new`;
  if (w.extra) return <HousingGap island={island} tier={w.tier} shortage={w.extra} detail={detail}
    text={compact ? `${w.extra} ${w.label} short if built` : `Need ${w.extra} more ${w.label}`} />;
  return <small className="text-xs muted" title={detail}>{w.jobs} {w.label} covered</small>;
}

// Read the same full-staffing scenario as buildSteps, including future homes.
const cache = new WeakMap<CompanionData, Partial<Record<Game, ReturnType<typeof preparedSlice>>>>();
function taskScenario(data: CompanionData, game: Game) {
  let games = cache.get(data);
  if (!games) cache.set(data, games = {});
  return games[game] ??= preparedSlice(data, game);
}

// A wait is derived from current production. Never park a saved task
// permanently just because a settlement or population gate is pending.
export function productionWaits(data:CompanionData, game:Game, steps:ReturnType<typeof taskBuildSteps>) {
  const waits = new Map<number,{good:string; island:string; reason:string}>();
  if (game !== "anno1800") return waits;
  data.quests.forEach((q,i)=>{
    if (q.done || q.w || q.note!==BUILD_TASK_NOTE) return;
    const key = taskBuilding(q.t);
    if (!key?.startsWith(SHIP_IN)) return;
    const island = taskIsle(data,q);
    const step = island && steps[island]?.[key];
    if (!island || !step || !step.tpm) return;
    const p = importProgress(data,game,island,step);
    if (p?.wait) waits.set(i,{good:step.good,island,reason:p.wait});
  });
  return waits;
}

// The stored "ship in" wording is the task key. Once a link exists,
// describe the remaining gap without asking for the same shipment again.
export function importProgress(data: CompanionData, game: Game, island: string, step: BuildWhy) {
  if (game!=="anno1800" || !step.tpm) return;
  const good = step.good;
  const row = taskBalance(data,game,island,good);
  const incoming = row?.imp ?? [];
  if (!incoming.some(r=>r.tpm>1e-9)) {
    const start = startSupply(data,settledLedgers(data,game),island,good);
    if (start?.wait && good==="Rum" && data.islandRegions[island]==="ow") return {title:"Buy Rum",good,starting:true,site:undefined,
      status:"", timing:"",next:start.wait,wait:undefined};
    if (start?.site) {
      const current = settledLedgers(data,game,true)[island]?.filter(r=>r.inputs?.includes(good)).map(r=>r.name) ?? [];
      const uses = [...new Set([...current,...(step.forGoods ?? []),step.root])].filter(n=>n && n!==good);
      const purpose = uses.length ? new Intl.ListFormat("en").format(uses) : good;
      return {...start, good, starting:true, wait:undefined, status:"", timing:"",
        next:`for ${island} · ${purpose}`};
    }
    if (start) return {...start, good, starting:true, status:"", timing:"",
      next:`No production recorded for ${good}`};
    if (!incoming.length) return;
  }
  const sent = incoming.reduce((sum,r)=>sum+r.tpm,0);
  const target = sent+step.tpm;
  const amount = (x:number)=> x>0 && x<0.0001 ? "<0.0001" : fmt(x,4);
  const orders = productionOrders(taskScenario(data,game),game)?.deliveries
    .filter(o=>o.to===island && o.good===good && o.extra>1e-9) ?? [];
  const builds = orders.map(o=>Object.entries(taskBuildSteps(data,game)[o.from] ?? {})
    .find(([name,s])=>s.good===good && s.count>0 && !/^(Ship in |Silo on )/.test(name)));
  const actions = orders.map((o,i)=>{
    const build = builds[i];
    if (!build) return `Increase ${good} output on ${o.from}`;
    const [name, { count }] = build;
    const article = /^[aeiou]/i.test(name) ? "an" : "a";
    const label = count === 1 ? `Build ${article} ${name}` : `Build ${count} × ${name}`;
    return orders.length === 1 ? label : label + " on " + o.from;
  });
  const capped = incoming.filter(r=>data.islandLinks.some(l=>l.to===island && l.from===r.from &&
    l.good===good && l.tpm!=null && r.tpm>=l.tpm-1e-9));
  if (!actions.length && !capped.length) {
    for (const {from} of incoming) {
      const live = settledLedgers(data,game)[from]?.find(r=>r.name===good);
      const full = settledLedgers(data,game,true)[from]?.find(r=>r.name===good);
      if (!live || !full || full.produced <= live.produced+1e-9) continue;
      const producer = data.islandChecks[from]?.find(c=>{
        const id = c.done && !c.off && itemGood(c.t,game);
        return id && DATASETS[game].goods[id]?.name===good && buildStaffing(data,from,c.t,0,game)?.extra;
      });
      const staff = producer && buildStaffing(data,from,producer.t,0,game);
      if (staff?.extra) return {starting:false, wait:undefined, site:undefined, good,
        title:`Add ${staff.extra} ${staff.label} on ${from}`,
        next:`For ${good} → ${island}`, status:`${staff.have} ${staff.label} · ${staff.employed} jobs on ${from}`, timing:""};
    }
  }
  const ships = data.ships.filter(s=>incoming.some(r=>carries(s,r.from,island,good)));
  const timing = !row?.res ? "" : !ships.length ? "Assign a ship in Fleet to check capacity." :
    ships.some(s=>!s.rt) ? "Record a round trip after two drops to check capacity." :
    "Check the timed load in Journey times and route checks.";
  const next = actions.length ? actions.join(" · ") : capped.length ?
    "Check the shipment limit from "+capped.map(r=>r.from).join(", ") :
    "Check spare supply at "+incoming.map(r=>r.from).join(", ");
  const order = orders.length === 1 ? orders[0] : undefined;
  const site = order?.sites?.length && builds[0] ? { ...order, building:builds[0][0], step:builds[0][1] } : undefined;
  return {starting:false, wait:undefined, title:site ? next : `${good} running low`, site, good,
    status:`Route saved · Planned ${amount(sent)} of ${amount(target)} t/min · ${amount(step.tpm)} short`, next, timing};
}

// Complete the producer task. Ticking the import itself means buying
// from a trader, which would bypass the factory and its ingredients.
type SupplySite = NonNullable<NonNullable<ReturnType<typeof importProgress>>["site"]>;

export function RecordSupplyBuild({site}: {site: SupplySite}) {
  return <SupplyCounter key={JSON.stringify([site.from, site.building, site.step.count])} site={site} />;
}

function SupplyCounter({site}: {site: SupplySite}) {
  const { data, toggleQuest, recordBuilt } = useCompanion();
  const { from, building, step } = site;
  const [count, setCount] = useState(step.count);
  const label = `Record ${count} × ${building} built on ${from}`;
  function record() {
    const at = findTask(data.quests,from,building,taskKey("build",data.islandSetups[from]?.id,building));
    if (at >= 0 && data.quests[at].note === BUILD_TASK_NOTE) {
      toggleQuest(at,true,count);
    } else {
      const line = data.islandChecks[from]?.find(c=>c.t.trim().toLowerCase()===building.toLowerCase());
      recordBuilt(from,building,(line?.done ? line.n || 1 : 0)+count,Math.min(count,step.newSilos ?? 0));
    }
    setCount(step.count);
  }
  return <>
    <Checkbox className="recordTask" checked={false} aria-label={label} title={label} onCheckedChange={record} />
    {building !== "Hacienda" && (
      <span className="qbuilt inline-flex items-center gap-1 whitespace-nowrap" title={label}>
        <Button variant="step" aria-label={`One fewer ${building} built`} disabled={count <= 1}
          onClick={() => setCount(n => n - 1)}>−</Button>
        <span>{count}</span>
        <Button variant="step" aria-label={`One more ${building} built`}
          onClick={() => setCount(n => n + 1)}>+</Button>
      </span>
    )}
    <span className="order-last empty:hidden"><BuildStaffing compact island={from} name={building} n={count} /></span>
  </>;
}

export function BuildLocation({ island, progress }: {
  island: string; progress: NonNullable<ReturnType<typeof importProgress>>;
}) {
  const { data, setIslandSetup } = useCompanion();
  const { site, good, next } = progress;
  if (!site?.sites) return <small>{next}</small>;
  const saved = data.islandSetups[island]?.buildOn;
  return <>
    <span>on</span>
    <Dropdown className="w-auto! text-sm!" ariaLabel={`Choose where to build for ${island} · ${good}`}
      value={site.from} hints
      options={[...site.sites.map(({name,reason},i)=>({value:name,label:name,
        title:(i===0 ? "Recommended · " : "")+reason})),
        ...(saved?.[good] ? [{value:"",label:"Use recommendation"}] : [])]}
      onChange={name=>{
        const buildOn = {...saved};
        if (name) buildOn[good]=name;
        else delete buildOn[good];
        setIslandSetup(island,{buildOn});
      }} />
    <small>{progress.starting ? next : `${good} running low on ${island}`}</small>
  </>;
}

export function taskBalance(data: CompanionData, game: Game, island: string, root: string) {
  const scenario = taskScenario(data, game);
  const plan = productionPlan(scenario, game, island);
  return (plan?.rows ?? constructionRows(scenario,game,island,settledLedgers(scenario,game,true)[island] ?? [])).find(r => r.name === root);
}

const rate = (v: number) => v > 0 && v < 0.001 ? "<0.001" : String(+v.toFixed(3));

// Use the same full-staffing balances as the build order. Explain the
// difference between spare grain today and the capacity a new mill reserves.
export function grainPurpose(data: CompanionData, game: Game, island: string, step: BuildWhy) {
  if (game !== "anno1800") return;
  if (step.grainUses?.length) {
    const net = taskBalance(data, game, island, "Grain")?.net ?? 0;
    const planned = step.grainUses.filter(u => u.planned);
    // Name only new consumers if the island already covers existing demand.
    const uses = net >= 0 && planned.length ? planned : step.grainUses;
    const names = [...new Set(uses.map(u => u.silo ? u.building + " silo" : u.building))];
    const target = names.length === 1 && uses.length === 1 && uses[0].count === 1 && !uses[0].silo
      ? (uses[0].planned ? "the new " : "the ") + names[0]
      : new Intl.ListFormat("en").format(names);
    return `For ${target}`;
  }
}

export function taskPurpose(data: CompanionData, game: Game, island: string, step: BuildWhy, blockedRoot?: string) {
  const grain = grainPurpose(data, game, island, step);
  if (grain) return grain;
  if (blockedRoot) return `${step.good} for ${blockedRoot}`;
  const list = new Intl.ListFormat("en");
  const tier = (id: string) => DATASETS[game].pop[id]?.lbl;
  if (step.shared) return `${step.good} for ${tier(step.shared.tier)} and ${step.root}`;
  if (step.root !== step.good) {
    const destinations = productionOrders(taskScenario(data,game),game)?.deliveries
      .filter(o=>o.from===island && o.good===step.root && o.extra>0).map(o=>o.to);
    return destinations?.length ? `${step.good} for ${step.root} → ${list.format(destinations)}`
      : `${step.good} for ${step.root}`;
  }
  const row = taskBalance(data, game, island, step.good);
  const orders = productionOrders(taskScenario(data,game),game)?.deliveries.filter(o =>
    o.from===island && o.good===step.good && o.extra>0);
  if (orders?.length) return `${step.good} for ${list.format(orders.map(o=>o.to))}`;
  const buyers = row?.consumers?.map(c => tier(c.tier)).filter(Boolean) ?? [];
  if (buyers.length) return `${step.good} for ${buyers.length > 3 ? "residents" : list.format(buyers)}`;
  if (row?.exp?.length) return `${step.good} for ${list.format(row.exp.map(e => e.to))}`;
  if (step.forGoods?.length) return `${step.good} for ${list.format(step.forGoods)}`;
  if (row && row.used > 0) {
    const outputs = settledLedgers(data, game, true)[island]?.filter(r => r.inputs?.includes(step.good)).map(r => r.name);
    if (outputs?.length) return `${step.good} for ${list.format(outputs)}`;
  }
  return `For ${step.good}`;
}

export function flourDetails(data: CompanionData, game: Game, island: string, step: BuildWhy) {
  if (game !== "anno1800") return;
  if (step.good !== "Flour" || step.shared || step.tpm) return;
  const flour = taskBalance(data, game, island, "Flour");
  if (!flour || flour.net >= 0 || !flour.res || !flour.produced || flour.imp?.length || flour.dockIn) return;
  const bread = taskBalance(data, game, island, "Bread");
  const factory = flour.used - flour.res;
  const bakery = bread?.inputs?.includes("Flour") && Math.abs(bread.produced - factory) < 1e-9;
  return flourReason(flour, bakery ? "Baking bread" : "Other production", factory);
}

function flourReason(flour: LedgerRow, activity: string, factory: number) {
  const residents = flour.consumers?.length === 1 && flour.consumers[0].tier === "farmers" ? "Farmers" : "Residents";
  const lifestyle = flour.cat === 2 ? " for lifestyle needs" : "";
  const other = factory > 0 ? `${activity} uses ${fmt(factory)}. ` : "";
  return `You make ${fmt(flour.produced)} t/min of flour. ${other}${residents} want ${fmt(flour.res!)}${lifestyle}, leaving you ${shortRate(flour)} t/min short.`;
}

export function grainSupply(step: BuildWhy) {
  if (!step.grainUses?.length) return "";
  const groups = [false, true].map(() => new Map<string, { count: number; tpm: number }>());
  for (const { building, count, tpm, silo, planned } of step.grainUses) {
    const group = groups[planned ? 1 : 0];
    const name = silo ? building + " silo" : building;
    const prev = group.get(name);
    group.set(name, { count: (prev?.count || 0) + count, tpm: (prev?.tpm || 0) + tpm });
  }
  const total = step.grainUses.reduce((sum, use) => sum + use.tpm, 0);
  const breakdown = groups.map((group, i) => {
    if (!group.size) return "";
    const uses = [...group].sort((a, b) => b[1].tpm - a[1].tpm)
      .map(([name, use]) => (use.count > 1 ? use.count + " × " : "") + name + " (" + rate(use.tpm) + " t/min)");
    return (i ? "Planned" : "Built") + " · " + uses.join(" · ");
  }).filter(Boolean).join(" | ");
  return `Grain use ${rate(total)} t/min · ${breakdown}`;
}

export function sharedSupply(step: BuildWhy, game: Game) {
  const split = step.shared;
  if (!split) return;
  const label = DATASETS[game].pop[split.tier].lbl;
  return `${split.homes} for ${label} · ${step.count - split.homes} for ${step.root}`;
}

export function TaskCalculation({ island, step, review }: {
  island: string; step: BuildWhy; review?: (island: string) => void;
}) {
  const { data, game } = useCompanion();
  const row = taskBalance(data, game, island, step.root);
  if (!row || row.net >= -1e-9) return null;
  const pooled = pooledConstruction(taskScenario(data,game),game)?.get(island)?.get(row.name) ?? 0;
  const feedLine = step.newSilos && step.feed
    ? <div>Silo feed · {rate(step.newSilos * SILO_FEED)} t/min of {step.feed}</div> : null;
  if (step.shared) {
    const { tier, residentUse, plannedUse, rate: output } = step.shared;
    return <Disclosure className="my-2 text-sm">
      <DisclosureTitle className="cursor-pointer font-medium">Why {step.count}?</DisclosureTitle>
      <div>{DATASETS[game].pop[tier].lbl} · {rate(residentUse)} t/min of {step.good}</div>
      <div>{step.root} production · {rate(plannedUse)} t/min of {step.good}</div>
      <strong>{rate(residentUse + plannedUse)} t/min needed ÷ {rate(output)} per building → {step.count} buildings</strong>
      {feedLine}
    </Disclosure>;
  }
  const purpose = data.islandSetups[island]?.purpose;
  const goal = exportGoals(purpose).find(o => o.good === row.name);
  const imports = (row.imp || []).reduce((n, x) => n + x.tpm, row.dockIn || 0);
  const exports = (row.exp || []).reduce((n, x) => n + x.tpm, row.dockOut || 0);
  const reserve = goal?.good === row.name ? Math.max(0, goal.tpm - exports) : 0;
  const local = Math.max(0, row.produced - imports);
  const orders = productionOrders(taskScenario(data,game),game);
  const reserved = orders?.exports.get(island)?.get(row.name) ?? 0;
  const industry = row.used - (row.res || 0) - exports - reserved;
  const live = settledLedgers(data, game)[island]?.find(r => r.name === row.name);
  return (
    <Disclosure className="my-2 text-sm">
      <DisclosureTitle className="cursor-pointer font-medium">Why {row.name}?</DisclosureTitle>
      <div className="mt-2 space-y-1 tabular-nums">
        {feedLine}
        {purpose?.output && <div>Includes staffing for {describeGoals(purpose)}.</div>}
        {taskScenario(data, game).islandPop[island] !== data.islandPop[island] && <div>Includes planned growth.</div>}
        {row.consumers?.map(({ tier, count, tpm }) => {
          const now = data.islandPop[island]?.[tier] || 0;
          return <div key={tier}>{count} {DATASETS[game].pop[tier].lbl}
            {now !== count && ` (${now} recorded, demand based on housing or planned growth)`} · {rate(tpm)} t/min</div>;
        })}
        {industry > 1e-9 && <div>Production inputs · {rate(industry)} t/min</div>}
        {row.exp?.map((x,i) => <div key={i}>To {x.to} · {rate(x.tpm)} t/min</div>)}
        {reserved > 0 && <div>Reserved for distribution · {rate(reserved)} t/min
          {orders?.deliveries.filter(x => x.from===island && x.good===row.name).map(x =>
            <div key={x.to}>For {x.to} · {rate(x.tpm)} t/min{x.extra>0 && ` · ${rate(x.extra)} extra needed`}</div>)}
        </div>}
        {!!row.dockOut && <div>Docklands · {rate(row.dockOut)} t/min</div>}
        {reserve > 0 && <div>Additional exports · {rate(reserve)} t/min</div>}
        <div>Local capacity at full staffing · {rate(local)} t/min</div>
        <div>Imports · {rate(imports)} t/min{goal?.good === row.name && imports > 0 && " (excluded from local export production)"}</div>
        <div className="font-medium">{rate(row.used + reserve)} needed − {rate(local + (goal?.good === row.name ? 0 : imports))} supplied = {rate(-row.net)} t/min short</div>
        {pooled > 0 && <div>Planned from central distribution · {rate(pooled)} t/min · {rate(Math.max(0,-row.net-pooled))} t/min left to cover</div>}
        {Math.abs((live?.net ?? 0) - row.net) > 0.00001 &&
          <div>Current shortage · {live && live.net < -1e-9 ? shortRate(live) : 0} t/min</div>}
        {review && <Button variant="outline" onClick={() => review(island)}>Check {island}’s counts and supply</Button>}
      </div>
    </Disclosure>
  );
}

// A cleared queue can still have staffing gaps, e.g. after a manual cap.
export function StaffingCheck({ filter, review, compact }: {
  compact?: boolean;
  filter?: string | null; review?: (island: string) => void;
}) {
  const { data, game } = useCompanion();
  const seen = new Set<string>();
  const gaps = [];
  let tracked = false;
  for (const island of data.islands) {
    // Match the queue: a paused island is visible only when explicitly
    // selected. Active neighbours still use the whole commuter pool.
    if (seen.has(island) || (filter ? filter !== island : islandPaused(data.islandSetups?.[island]))) continue;
    const pool = poolWorkforce(data, island, game);
    const members = pool?.members ?? [island];
    members.forEach(m => seen.add(m));
    const rows = pool?.rows ?? localWorkforce(data, island, game);
    if (!rows.length) continue;
    tracked = true;
    const missing = rows.filter(w => w.need > w.have);
    if (missing.length) gaps.push(
      <div key={island}>
        {members.map((name, i) => <span key={name}>{i > 0 && " + "}<IslandName name={name} review={review} /></span>)} · {missing.map(w => <span key={w.tier} className="mr-2">
          <HousingGap island={island} tier={w.tier} shortage={w.need - w.have}
            text={`${w.need - w.have} ${w.lbl} short`} detail={`${w.need} jobs · ${w.have} ${w.lbl} available`} />
        </span>)}
        {review && <Button variant="ghost" onClick={() => review(island)}>Review staffing</Button>}
      </div>
    );
  }
  if (compact) return gaps.length ? <div className="text-sm">{gaps}</div> : null;
  if (!tracked) return null;
  return <div className="mt-2 text-sm">{gaps.length ? <><strong>Check workforce counts</strong>{gaps}</> :
    "All recorded jobs are staffed at standard workforce rates."}</div>;
}
