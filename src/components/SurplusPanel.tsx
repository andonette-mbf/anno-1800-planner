import { useEffect, useRef, useState } from "react";
import { fmt, GOODS } from "@/lib/data";
import type { LedgerRow } from "@/lib/ledger";
import { balance, materials, policies, sales, type Stock } from "@/lib/stock";
import { allocateStock, stockFor, warning } from "@/lib/surplus";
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
function Editor({ island, good, row, original, close }: {
  island: string; good: string; row?: LedgerRow; original?: Stock; close: () => void;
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
  const field = (k: Field, label: string) => <label className="grid gap-1 text-xs">
    {label}
    <Input type="number" step={k === "lap" || k === "harbour" ? "any" : 1} min={k === "priority" ? 1 : 0}
      placeholder="Unknown" className="w-full min-w-0" aria-label={label + " on " + island}
      value={draft[k] ?? ""} onChange={e => {
        if (k === "stock") measure(true);
        set({ ...draft, [k]: e.target.value === "" ? undefined : e.target.valueAsNumber });
      }} />
  </label>;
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
  return <div className="grid gap-3 rounded-md bg-muted p-3">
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
      {original && <Button variant="ghost" onClick={() => save(true)}>Clear {good} plan</Button>}
    </div>
  </div>;
}

export function SurplusPanel({ ledgers, initial, island, firstIsland }: { firstIsland?: string; ledgers: Ledgers; initial?: string; island?: string }) {
  const { data } = useCompanion();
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
  const pick = (value: string) => { select(value); edit(""); };
  return <details ref={panel} className="w-full min-w-0 text-sm" open={open} onToggle={e => {
    if (e.target === e.currentTarget) toggle(e.currentTarget.open);
  }}>
    <summary className="cursor-pointer py-2"><strong>Surplus management</strong> · {new Set(spare).size} goods with spare output · {tracked.length} stock plans</summary>
    {open && <div className="grid min-w-0 gap-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <GoodIcon name={good} game="anno1800" size={26} />
        <Dropdown ariaLabel="Manage surplus good" value={good} onChange={pick}
          options={[{ group: "Tracked and spare", options: goods.map(value => ({value, label:value})) },
            { group: "Other goods", options: allGoods.filter(g => !goods.includes(g)).map(value => ({ value, label:value })) }]} />
        <span className="muted">Recorded stock stays fixed until you update it.</span>
      </div>
      {names.map(name => {
        const s = stockFor(data, name, good);
        const row = ledgers[name]?.find(r => r.name === good);
        const b = balance(good, row, s);
        const alert = s && warning(good, row, s);
        const missing = [s?.stock == null && "stock", s?.reserve == null && "reserve",
          s?.committed == null && "commitments", b.sold == null && "sales"].filter(Boolean);
        return <div key={name} className="grid gap-2 border-t border-neutral-300 pt-3">
          <div className="overviewHeading">
            <strong>{name} · {policies[b.policy]}</strong>
            <Button variant="outline" aria-label={"Edit " + good + " on " + name} onClick={() => edit(name)}>
              {s ? "Edit stock plan" : "Record stock"}</Button>
          </div>
          <div className="grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
            <div>After trade<br/><b>{row ? perMinute(b.net) : "No production recorded"}</b></div>
            <div>After sales<br/><b>{row ? perMinute(b.remaining) : "—"}</b></div>
            <div>In storage<br/><b>{tonnes(s?.stock)}</b></div>
            <div>Above reserve<br/><b>{tonnes(b.available)}</b></div>
          </div>
          {s && <p>Known commitments and reserves · {tonnes(b.keep)} · Free space · {tonnes(b.free)}
            {s.target != null && " · Target " + tonnes(s.target)}{s.priority && " · Priority " + s.priority}
            {s.observed && " · Counted " + new Date(s.observed).toLocaleString()}</p>}
          {alert && <strong className="surplus-warn">{alert}</strong>}
          {!alert && missing.length > 0 && <p>Check {missing.join(", ")} before releasing stock.</p>}
          {!alert && b.available != null && b.available > 0 && b.policy === "sell" &&
            <p>Check harbour sales above {tonnes(b.keep)}. Confirm storage before selling.</p>}
          {editing === name && <Editor key={JSON.stringify([name,good,s])} island={name} good={good} row={row} original={s} close={() => edit("")} />}
        </div>;
      })}
      <div className="rounded-md bg-muted p-3">
        <strong>Delivery preview · {good}</strong>
        {offers.map(o => <div key={JSON.stringify([o.from,o.to])} className="mt-2">
          <b>{o.from} → {o.to} · {o.tons == null ? "Check before loading" : "Up to " + tonnes(o.tons)}</b>
          <p>{o.reason} · {o.room == null ? "Check destination stock and capacity first." :
            tonnes(o.room) + " to fill, " + tonnes(o.free) + " physical space."}
            {o.tons == null && " Pass on only what remains after earlier stops."}</p>
        </div>)}
        {!offers.length && <p>No new delivery suggested. Check protected stock, local policies and destination needs.
          A construction site can receive materials without steady demand.</p>}
        {!!offers.length && <p>One stock count, before cargo limits. Keep any remainder at source. Update counts after a delivery. This preview creates no routes.</p>}
      </div>
      {!island && <details>
        <summary className="cursor-pointer py-2"><b>Compare routes and hubs · {good}</b></summary>
        <CircuitPlanner key={good} ledgers={ledgers} initial={good} />
      </details>}
    </div>}
  </details>;
}
