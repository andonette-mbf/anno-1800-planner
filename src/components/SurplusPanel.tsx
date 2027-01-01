import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { Label } from "./ui/label";
import { useEffect, useRef, useState } from "react";
import { fmt, GOODS } from "@/lib/data";
import type { LedgerRow } from "@/lib/ledger";
import { balance, materials, policies, sales, type Stock } from "@/lib/stock";
import { allocateStock, stockFor, warning } from "@/lib/surplus";
import { buildingChoices, construction } from "@/lib/progression";
import { taskBuildSteps } from "@/lib/autotasks";
import { iconGoodName } from "./trackerShared";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { CircuitPlanner } from "./CircuitPlanner";
import { GoodIcon } from "./GoodIcon";

type Ledgers = Record<string, LedgerRow[]>;
const allGoods = [...new Set(Object.values(GOODS).map(g => g.name))].sort();
const tonnes = (n?: number) => n == null ? "Unknown" : fmt(n) + " t";
const perMinute = (n?: number) => n == null ? "Unknown" : fmt(n, 3) + " t/min";
const hints = {
  share: "Match resident and factory shortages before starting another production chain.",
  build: "Supply active projects even when consumption is zero. Keep materials for local builds first.",
  local: "Keep production local. Only sell what remains above the protected stock.",
  sell: "Check the harbour sale threshold. Keep local supplies and orders covered first.",
};

type Field = Exclude<keyof Stock, "policy" | "sales" | "observed">;
function Editor({ island, good, row, original, hasPlan, close }: {
  island: string; good: string; row?: LedgerRow; original?: Stock; hasPlan:boolean; close: () => void;
}) {
  const { data, setIslandSetup } = useCompanion();
  const [draft, set] = useState<Stock>(original ?? {});
  const [measured, measure] = useState(false);
  const b = balance(good, row, draft);
  const alert = warning(good, row, draft);
  const bad = Object.entries(draft).some(([k,v]) => typeof v === "number" && k !== "observed" &&
    (!Number.isFinite(v) || v < 0 || v > 1e9 || (k !== "lap" && k !== "harbour" && !Number.isInteger(v)) ||
     ((k === "priority" || k === "lap") && !v)));
  const over = draft.capacity != null && (draft.stock ?? 0) > draft.capacity;
  const field = (k: Field, label: string) => <Label className="flex min-w-0 flex-col gap-1 text-xs">
    {label}
    <Input type="number" step={k === "lap" || k === "harbour" ? "any" : 1} min={k === "priority" ? 1 : 0}
      placeholder="Unknown" className="w-full min-w-0" aria-label={label + " on " + island}
      value={draft[k] ?? ""} onChange={e => {
        if (k === "stock") measure(true);
        set({ ...draft, [k]: e.target.value === "" ? undefined : e.target.valueAsNumber });
      }} />
  </Label>;
  function save(remove = false) {
    const stocks = { ...data.islandSetups[island]?.stocks };
    if (remove) delete stocks[good];
    else stocks[good] = {
      ...draft, policy: b.policy,
      observed: draft.stock == null ? undefined : measured ? Date.now() : draft.observed,
      harbour: draft.sales === "both" || draft.sales === "harbour" ? draft.harbour : undefined,
      trader: draft.sales === "both" || draft.sales === "trader" ? draft.trader : undefined,
      lap: draft.sales === "both" || draft.sales === "trader" ? draft.lap : undefined,
    };
    setIslandSetup(island, { stocks });
    close();
  }
  return <div className="flex min-w-0 flex-col gap-3 rounded-md bg-muted p-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{island} · {good}</strong>
      <Dropdown ariaLabel={"Surplus policy on " + island} value={b.policy}
        options={Object.entries(policies).map(([value,label]) => ({ value, label }))}
        onChange={policy => set({ ...draft, policy: policy as Stock["policy"] })} />
    </div>
    <p>{hints[b.policy]}</p>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {field("stock", "In storage (t)")}
      {field("reserve", "Minimum stock (t)")}
      {field("committed", "Builds and pickups (t)")}
      {field("capacity", "Storage capacity (t)")}
      {field("target", "Preferred stock (t)")}
      {field("priority", "Delivery priority")}
    </div>
    <p>Enter 0 for no reserve or commitments. Include pending shipments in builds and pickups. Priority 1 goes first.
      Preferred stock guides deliveries. Only physical capacity stops unloading automatically.</p>
    <div className="flex flex-wrap items-center gap-2">
      <b>Additional sales</b>
      <Dropdown ariaLabel={"Sales on " + island} value={draft.sales ?? ""}
        options={[{ value: "", label: "Not checked" }, ...Object.entries(sales).map(([value,label]) => ({ value, label }))]}
        onChange={sales => set({ ...draft, sales: (sales || undefined) as Stock["sales"] })} />
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {(draft.sales === "both" || draft.sales === "harbour") && field("harbour", "Harbour sales (t/min)")}
      {(draft.sales === "both" || draft.sales === "trader") && <>
        {field("trader", "Trader load (t)")}
        {field("lap", "Round trip (min)")}
      </>}
    </div>
    <p>Use measured harbour sales. The next trader load is held back once. Exclude Docklands and routes already on the ledger.</p>
    {bad || over ? <p role="alert">{over ? "Stock exceeds storage capacity." :
      "Use whole, non-negative tonnes and positive priorities. Round trips must be greater than zero."}</p> :
      <div role="status">
        <strong>After sales · {perMinute(b.remaining)} · Known commitments and reserves · {tonnes(b.keep)} · Above reserve · {tonnes(b.available)}</strong>
        {alert && <p className="surplus-warn">{alert}</p>}
      </div>}
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" disabled={bad || over} onClick={() => save()}>Save stock plan</Button>
      <Button variant="outline" onClick={close}>Cancel</Button>
      {hasPlan && <Button variant="ghost" onClick={() => save(true)}>Clear {good} plan</Button>}
    </div>
  </div>;
}

export function SurplusPanel({ ledgers, initial, island, firstIsland }: { firstIsland?: string; ledgers: Ledgers; initial?: string; island?: string }) {
  const { data, addQuest } = useCompanion();
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (initial) panel.current?.scrollIntoView({ block: "start" });
  }, [initial]);
  const [open, toggle] = useState(!!initial);
  const [choice, select] = useState(initial ?? "");
  const [editing, edit] = useState("");
  const names = island ? [island] : firstIsland && data.islands.includes(firstIsland) ?
    [firstIsland,...data.islands.filter(n=>n!==firstIsland)] : data.islands;
  const tracked = names.flatMap(n => Object.keys(data.islandSetups[n]?.stocks ?? {}));
  const spare = names.flatMap(n => (ledgers[n] ?? []).filter(r => r.net > 1e-9).map(r => r.name));
  const goods = [...new Set([...tracked, ...materials.filter(g => spare.includes(g)), ...spare.sort()])];
  const good = choice || goods[0] || "Timber";
  const offers = open ? allocateStock(data, ledgers, good).filter(o => !island || o.from === island || o.to === island) : [];
  const maker = open && island && materials.includes(good)
    ? [...construction].find(b => iconGoodName(b,"anno1800") === good) : undefined;
  const plan = island && maker && !taskBuildSteps(data,"anno1800")[island]?.[maker]
    ? buildingChoices(data,"anno1800",island).find(c => c.name === maker) : undefined;
  const pick = (value: string) => { select(value); edit(""); };
  return <Disclosure ref={panel} className="stockPanel w-full min-w-0 text-sm" open={open} onToggle={e => {
    if (e.target === e.currentTarget) toggle(e.currentTarget.open);
  }}>
    <DisclosureTitle className="cursor-pointer py-2"><strong>Spare goods</strong> · {new Set(spare).size} goods with spare output · {tracked.length} stock plans</DisclosureTitle>
    {open && <div className="flex min-w-0 flex-col gap-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Good</strong>
        <GoodIcon name={good} game="anno1800" size={26} />
        <Dropdown className="w-auto! max-w-full" ariaLabel="Manage surplus good" value={good} onChange={pick}
          options={[{ group: "Tracked and spare", options: goods.map(value => ({value, label:value})) },
            { group: "Other goods", options: allGoods.filter(g => !goods.includes(g)).map(value => ({ value, label:value })) }]} />
        {materials.filter(g=>g!==good).map(g=><Button key={g} variant="outline" aria-label={"Show "+g+" stock"} onClick={()=>pick(g)}>
          <GoodIcon name={g} game="anno1800" size={18}/>{g}
        </Button>)}
      </div>
      {names.map(name => {
        const recorded = data.islandSetups[name]?.stocks?.[good];
        const s = stockFor(data, name, good);
        const row = ledgers[name]?.find(r => r.name === good);
        const b = balance(good, row, s);
        const alert = s && warning(good, row, s);
        const missing = [s?.stock == null && "stock", s?.reserve == null && "reserve",
          s?.committed == null && "commitments", b.sold == null && "sales"].filter(Boolean);
        return <div key={name} className="flex min-w-0 flex-col gap-2 border-t border-neutral-300 pt-3">
          <div className="overviewHeading">
            <strong>{name} · {b.policy === "share" ? "Share spare goods with other islands" : policies[b.policy]}</strong>
            <div className="flex flex-wrap items-center gap-2">
            {plan && <Button variant="outline" onClick={()=>addQuest(plan.t,plan.note)}>Plan {good} production</Button>}
            {maker && island && data.quests.some(q=>!q.done && q.t===island+": Build "+maker) &&
              <span role="status">{maker} is in Tasks</span>}
            <Button variant="primary" aria-label={"Edit " + good + " on " + name} onClick={() => edit(name)}>
              {recorded ? "Edit stock plan" : "Record stock"}</Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
            <div>After trade<br/><b>{row ? perMinute(b.net) : "No production recorded"}</b></div>
            <div>After sales<br/><b>{row ? perMinute(b.remaining) : "—"}</b></div>
            <div>In storage<br/><b>{tonnes(s?.stock)}</b></div>
            <div>Above reserve<br/><b>{tonnes(b.available)}</b></div>
          </div>
          {recorded && <p>Known commitments and reserves · {tonnes(b.keep)} · Free space · {tonnes(b.free)}
            {recorded.target != null && " · Target " + tonnes(recorded.target)}{recorded.priority && " · Priority " + recorded.priority}
            {recorded.observed && " · Counted " + new Date(recorded.observed).toLocaleString()}</p>}
          {alert && <strong className="surplus-warn">{alert}</strong>}
          {!alert && missing.length > 0 && editing !== name && <p>{recorded ?
            "Check "+missing.join(", ")+" before loading." :
            "Use Record stock to enter the tonnes in your warehouse. Update this count after deliveries."}</p>}
          {!alert && b.available != null && b.available > 0 && b.policy === "sell" &&
            <p>Check harbour sales above {tonnes(b.keep)}. Confirm storage before selling.</p>}
          {editing === name && <Editor key={JSON.stringify([name,good,s])} island={name} good={good} row={row} original={s} hasPlan={!!recorded} close={() => edit("")} />}
        </div>;
      })}
      <div className="rounded-md bg-muted p-3">
        <strong>Delivery preview · {good}</strong>
        {offers.map(o => <div key={JSON.stringify([o.from,o.to])} className="mt-2">
          <b>{o.from} → {o.to} · {o.tons == null ? "Check before loading" : "Up to " + tonnes(o.tons)}</b>
          <p>{o.reason} · {o.room == null ? "Check destination stock and capacity first." :
            tonnes(o.room) + " to fill, " + tonnes(o.free) + " physical space."}</p>
        </div>)}
        {!offers.length && <p>No new delivery suggested. Check protected stock, local policies and destination needs.
          A construction site can receive materials without steady demand.</p>}
        {!!offers.length && <p>This estimate excludes ship capacity. Record the shipment in Distribution.</p>}
      </div>
      {!island && <Disclosure>
        <DisclosureTitle className="cursor-pointer py-2"><b>Compare routes and hubs · {good}</b></DisclosureTitle>
        <CircuitPlanner key={good} ledgers={ledgers} initial={good} />
      </Disclosure>}
    </div>}
  </Disclosure>;
}
