import type { CompanionData, QuestItem, ShipItem } from "./store";
import type { shippingPlan } from "./shipping";

type Run = ReturnType<typeof shippingPlan>["plans"][number];
export interface FleetOrder {
  before?: ShipItem; // absent until a new ship is acquired
  purchaseTitle?: string; // original task for undoing a purchase
  after: ShipItem;
}
export type FleetTask = FleetOrder & { title: string; note: string };

const key = (name: string) => name.trim().toLowerCase();
const snapshot = (ship?: ShipItem) => JSON.stringify(ship, (_, v) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);

export function fleetTasks(plans: Run[], ships: ShipItem[], label: (type: string) => string) {
  const tasks: FleetTask[] = [];
  const named = new Map(ships.map(s => [key(s.name), s]));
  const loads = plans.flatMap(p => p.loads);
  const used = new Set(loads.filter(l => l.kind !== "extra").map(l => key(l.name)));
  const manifest = (cargo: Run["loads"][number]["cargo"]) =>
    cargo.map(c => c.good + " " + c.tons + " t (" + c.slots + (c.slots === 1 ? " slot)" : " slots)")).join(", ");
  const route = (s: ShipItem) => [s.from, ...(s.via ?? []), s.to].join(" → ");
  for (const run of plans) {
    // A paired two-port manifest cannot encode a multi-stop delivery.
    // Keep the whole run together, including any proposed releases.
    if (run.ships.some(s=>ships[s.idx]?.collection?.pickups || ships[s.idx]?.via?.length)) continue;
    if (!run.loads.length || run.needsEstimate || run.unknown.length || run.unsized.length) continue;
    for (const l of run.loads) {
      for (let i = 0; i < l.count; i++) {
        const build = l.kind === "extra";
        const name = build ? label(l.type) : l.name;
        const before = named.get(key(name));
        if (!build && !before) continue;
        // Store a return-only load in its actual sailing direction.
        const reverse = !l.cargo.length;
        const cargo = reverse ? l.returnCargo : l.cargo;
        const back = reverse ? [] : l.returnCargo;
        const after: ShipItem = { ...(before ?? { name, type: l.type }), doing: "Trade route",
          from: reverse ? run.to : run.from, to: reverse ? run.from : run.to,
          cargo: cargo.map(c => c.good) };
        if (before?.from!==after.from || before?.to!==after.to || back.length || run.via?.length ||
            JSON.stringify(before?.cargo)!==JSON.stringify(after.cargo)) delete after.collection;
        if (back.length) after.returnCargo = back.map(c => c.good);
        else delete after.returnCargo;
        if (!reverse && run.via?.length && cargo.length === 1) after.via = run.via;
        else delete after.via;
        if (before?.from !== after.from || before?.to !== after.to ||
            JSON.stringify(before?.via) !== JSON.stringify(after.via)) {
          delete after.rt;
          delete after.laps;
        }
        // A preview time is never a measured lap. Imported itineraries can
        // include NPC calls that cannot be reconstructed from a paired run.
        if (before?.a7sRoute || before?.observed) continue;
        const title = (build ? "Build or buy and assign " : l.fromRun ? "Move " : "Assign ") + name + " · " + route(after);
        const sale = run.trader && cargo.filter(c => !run.protectedGoods.includes(c.good) &&
          !run.returns.some(g => key(g.good) === key(c.good))).map(c => c.good);
        const note = [
          l.fromRun && "Leave " + l.fromRun,
          "Load at " + after.from + " · " + manifest(cargo),
          "Unload at " + [...(after.via ?? []), after.to].join(" then "),
          back.length && "Return to " + after.from + " with " + manifest(back),
          sale?.length && "Sell leftover " + sale.join(", ") + " at " + run.trader?.name,
          "Tick after setting up in game.",
        ].filter(Boolean).join(" · ");
        tasks.push({ before, after, title, note });
      }
    }
    for (const name of run.released) {
      const before = named.get(key(name));
      if (!before || used.has(key(name)) || before.a7sRoute || before.observed || before.via?.length) continue;
      const after = { ...before, doing: "Idle" };
      delete after.collection;
      delete after.from; delete after.to; delete after.cargo; delete after.returnCargo;
      delete after.laps; delete after.rt;
      tasks.push({ before, after, title: "Release " + name + " from " + route(before),
        note: "Once replacement ships are running, stop this route in game and leave the ship idle." });
    }
  }
  return tasks;
}

// Recheck the individual hull on both completion and undo. Never restore
// an old fleet array over later purchases, renames, equipment or route edits.
export function recordOrder(d: CompanionData, order: FleetOrder, done: boolean): CompanionData | null {
  const expected = done ? order.before : order.after;
  const target = done ? order.after : order.before;
  const index = d.ships.findIndex(s => key(s.name) === key(order.after.name));
  if (snapshot(d.ships[index]) !== snapshot(expected)) return null;
  if (target && [target.from, target.to, ...(target.via ?? []),...(target.collection?.pickups?.map(p=>p.from) ?? [])].some(n =>
    n && !d.islands.some(island => key(island) === key(n)))) return null;
  const ships = d.ships.slice();
  if (index < 0 && target) ships.push(target);
  else if (target) ships[index] = target;
  else ships.splice(index, 1);
  return { ...d, ships };
}

// Buying a hull and sailing its route are two independent in-game acts.
// The idle ship becomes the baseline for undoing the assignment.
export function logPurchase(d: CompanionData, id: string, bought: boolean): CompanionData {
  const q = d.quests.find(task => task.id === id);
  const order = q?.fleet;
  if (!q || q.done || !order || !order.after.type) return d;
  const { name, type } = order.after;
  const idle: ShipItem = { name, type, doing: "Idle", bought: true };
  if (bought ? !!order.before : !order.purchaseTitle || snapshot(order.before) !== snapshot(idle)) return d;
  const next = recordOrder(d, { after: idle }, bought);
  if (!next) return d;
  const after = { ...order.after };
  if (bought) after.bought = true;
  else delete after.bought;
  const fleet = { batch: order.batch, after, ...(bought && { before: idle, purchaseTitle: q.t }) };
  const t = bought
    ? "Assign " + name + " (bought) · " + [after.from, ...(after.via ?? []), after.to].join(" → ")
    : order.purchaseTitle!;
  return { ...next, quests: d.quests.map(task => task === q ? { ...q, t, fleet } : task) };
}

export function undoFleet(d: CompanionData, batch: string): CompanionData | null {
  let next = d;
  for (const q of d.quests) {
    if (!q.done || q.fleet?.batch !== batch) continue;
    const reverted = recordOrder(next, q.fleet, false);
    if (!reverted) return null;
    next = reverted;
  }
  return next;
}

export function fleetBatch(quests: QuestItem[]) {
  const orders = quests.filter(q => q.fleet);
  const current = orders.find(q => !q.done) ?? orders[orders.length - 1];
  return orders.filter(q => q.fleet!.batch === current?.fleet?.batch);
}

// Change a pending instruction without touching the ship, replacing the
// other orders, or losing a purchase/undo baseline.
export function reviseOrder(d:CompanionData, original:QuestItem, task:FleetTask) {
  const current=d.quests.find(q=>q.id===original.id);
  if (!current?.fleet || current.done || !original.id ||
      JSON.stringify(current.fleet)!==JSON.stringify(original.fleet) ||
      !recordOrder(d,current.fleet,true) || !recordOrder(d,task,true) ||
      (current.fleet.purchaseTitle && task.after.name!==current.fleet.after.name) ||
      d.quests.some(q=>q!==current && q.fleet && key(q.fleet.after.name)===key(task.after.name))) return d;
  const fleet={...current.fleet,before:task.before,after:task.after};
  return {...d,quests:d.quests.map(q=>q===current ? {...q,fleet,t:task.title,note:task.note} : q)};
}
