// A measured lap belongs to a ship on one run. Idle ships use the run's
// estimate, so their slots are interchangeable there, even across hull types.
export interface Carrier {
  name: string;
  type: string;
  holds: number;
  cost?: number;
  origin?: number;
  poolIndex?: number;
}

export interface FleetRun {
  rates: number[]; // outbound then inbound, in loading priority order
  split: number; // first inbound good, or rates.length for dedicated slots
  assigned: (Carrier & { minutes: number })[];
  estimate?: number;
}

const EPS = 1e-9;
export const cargoSlots = (rate: number, minutes: number, tons: number) =>
  Math.max(0, Math.ceil(rate * minutes / tons - EPS));

interface Score {
  extra: number;
  cost: number;
  count: number;
  holds: number;
}
const compare = (a: Score, b: Score) =>
  a.extra - b.extra || a.cost - b.cost || a.count - b.count || a.holds - b.holds;

interface Packing extends Score {
  rates: number[];
  picks: { ship: FleetRun["assigned"][number]; slots: number[] }[];
}

// Bounded frontiers keep large saves responsive. The caller reports pruning
// so the preview never implies that an approximate answer is proven optimal.
export function optimizeFleet(runs: FleetRun[], idle: Carrier[], tons: number, extraSize: number, priceEnabled=true) {
  let limited = false;
  const priced = priceEnabled && idle.every(s => s.cost != null) &&
    runs.every(r => r.assigned.every(s => s.cost != null));
  const cost = (s: Carrier) => priced ? s.cost! : 0;
  const zero = { extra: 0, cost: 0, count: 0, holds: 0 };
  function trim<T>(items: T[], limit: number, order: (a:T,b:T) => number) {
    if (items.length <= limit) return items;
    limited = true;
    return items.sort(order).slice(0, limit);
  }

  const choices = runs.map(({ rates, split, assigned, estimate }) => {
    function needed(left: number[]) {
      // Without an estimate only measured ships may serve this run. Prefer
      // maximum delivered rate if none of the subsets can finish the job.
      if (!estimate) return left.reduce((sum, rate) => sum + rate, 0);
      let out = 0, back = 0;
      left.forEach((rate, i) => {
        const slots = cargoSlots(rate, estimate, tons);
        if (i < split) out += slots;
        else back += slots;
      });
      return Math.max(out, back);
    }
    const byRemaining = (a: Packing, b: Packing) =>
      needed(a.rates) - needed(b.rates) || compare(a,b);
    let states: Packing[] = [{ ...zero, rates, picks: [] }];
    const ships = [...assigned].sort((a,b) => a.minutes - b.minutes);
    for (const ship of ships) {
      // With equal speeds the order of goods cannot change total slots.
      // Otherwise try different cargo splits, e.g. reserve a fast slot for
      // a bulky good and let the slower ship carry a small urgent shipment.
      const mixed = ship.minutes !== ships[ships.length - 1].minutes ||
        (estimate != null && ship.minutes !== estimate);
      let taking = states.filter(s => s.rates.some(rate => rate > EPS)).map(s => ({
        ...s, cost: s.cost + cost(ship), count: s.count + 1, holds: s.holds + ship.holds,
        slots: rates.map(() => 0),
      }));
      for (const [start, end] of [[0, split], [split, rates.length]]) {
        if (start === end) continue;
        for (let slot = 0; slot < ship.holds; slot++) {
          const next = new Map<string, typeof taking[number]>();
          function add(state: typeof taking[number]) {
            const key = state.rates.join();
            const old = next.get(key);
            if (!old || compare(state, old) < 0) next.set(key, state);
          }
          for (const state of taking) {
            let placed = false;
            for (let i = start; i < end; i++) {
              if (state.rates[i] <= EPS) continue;
              const left = state.rates.slice(), slots = state.slots.slice();
              slots[i]++;
              left[i] = Math.max(0, left[i] - tons / ship.minutes);
              if (left[i] < EPS) left[i] = 0;
              add({ ...state, rates: left, slots });
              placed = true;
              if (!mixed) break;
            }
            if (!placed) add(state);
          }
          taking = trim([...next.values()], 256, (a, b) => byRemaining(a, b));
        }
      }
      const best = new Map(states.map(s => [s.rates.join(), s]));
      for (const { slots, ...state } of taking) {
        const key = state.rates.join();
        const old = best.get(key);
        if (!old || compare(state, old) < 0)
          best.set(key, { ...state, picks: [...state.picks, { ship, slots }] });
      }
      states = trim([...best.values()], 512, byRemaining);
    }
    // Untimed runs cannot compete for idle hulls. Keep their partial
    // delivery rate out of the integer score used across timed routes.
    if (!estimate) {
      const best = states.sort(byRemaining)[0];
      return { max: 0, finish: () => best };
    }
    const max = needed(rates);
    const options = states.map(s => ({ ...s, need: needed(s.rates) }));
    const cache = new Map<number, Packing>();
    function finish(slots: number) {
      const cached = cache.get(slots);
      if (cached) return cached;
      let best: Packing | undefined;
      for (const option of options) {
        const extra = Math.ceil(Math.max(0, option.need - slots) / extraSize);
        const candidate = { ...option, extra };
        if (!best || compare(candidate, best) < 0) best = candidate;
      }
      cache.set(slots, best!);
      return best!;
    }
    return { max, finish };
  });

  // Process each physical idle ship once. Two allocations leaving identical
  // slot coverage per route have the same future choices, so retain only
  // the lower scoring one. Reprice the assigned subset as coverage changes.
  const active = choices.flatMap(({ max }, i) => max ? [i] : []);
  const coverage = active.map(() => 0);
  const initial = choices.reduce((s, c) => {
    const p = c.finish(0);
    return { extra: s.extra + p.extra, cost: s.cost + p.cost,
      count: s.count + p.count, holds: s.holds + p.holds };
  }, zero);
  const start = { ...initial, coverage, moves: [] as { route: number; ship: Carrier }[] };
  type State = typeof start;
  const order = (a: State, b: State) => compare(a,b) || a.moves.length - b.moves.length;
  let frontier = [start];
  // Identical slot targets without local ships have interchangeable
  // costs. Trying the same move once per equivalent target is enough.
  const limit = Math.max(8, Math.min(4096, Math.floor(60000 / Math.max(1, active.length * idle.length))));
  const transfers = idle.some(s => s.origin != null);
  for (const ship of idle) {
    const next = new Map(frontier.map(s => [s.coverage.join(), s]));
    for (const state of frontier) {
      const seen = new Set<number>();
      active.forEach((route, i) => {
        const { max, finish } = choices[route];
        const before = state.coverage[i];
        if (before >= max || ship.origin === route) return;
        if (!transfers && !runs[route].assigned.length) {
          const remaining = max - before;
          if (seen.has(remaining)) return;
          seen.add(remaining);
        }
        const coverage = state.coverage.slice();
        coverage[i] = Math.min(max, before + ship.holds);
        const a = finish(before), b = finish(coverage[i]);
        const candidate = {
          coverage, moves: [...state.moves, { route, ship }],
          extra: state.extra + b.extra - a.extra,
          cost: state.cost + cost(ship) + b.cost - a.cost,
          count: state.count + 1 + b.count - a.count,
          holds: state.holds + ship.holds + b.holds - a.holds,
        };
        const key = coverage.join();
        const old = next.get(key);
        if (!old || order(candidate, old) < 0) next.set(key, candidate);
      });
    }
    frontier = trim([...next.values()], limit, order);
  }
  const best = frontier.sort(order)[0];
  const reserved = new Map(active.map((route, i) => [route, best.coverage[i]]));
  return {
    limited, priced, extra: best.extra,
    assignments: choices.map((choice, i) => {
      const plan = choice.finish(reserved.get(i) ?? 0);
      return {
        complete: choice.max ? plan.extra === 0 : plan.rates.every(rate => rate <= EPS),
        assigned: plan.picks,
        idle: best.moves.filter(m => m.route === i).map(m => m.ship),
      };
    }),
  };
}

// On charted runs idle slots are no longer interchangeable. Reuse the cargo
// packing search with the actual speed of each eligible ship. If two local
// optima use the same hull, one of them must relinquish it. Branch on which
// one, keeping a feasible incumbent even if the search budget is exhausted.
export function optimizeTimedFleet(runs: (FleetRun & {
  minutesFor?: (type:string)=>number|undefined
})[], idle:Carrier[], tons:number, extraSize:number) {
  if (!idle.length || !runs.some(r=>r.minutesFor)) return optimizeFleet(runs,idle,tons,extraSize);
  const priced=idle.every(s=>s.cost!=null) && runs.every(r=>r.assigned.every(s=>s.cost!=null));
  let limited=false;
  const cache=runs.map(()=>new Map<string,ReturnType<typeof pack>>());
  function pack(i:number, excluded:Set<number>) {
    const run=runs[i];
    const assigned=run.assigned.slice();
    const indices=new Map<Carrier,number>();
    idle.forEach((ship,j)=>{
      if (excluded.has(j) || ship.origin===i || !run.rates.length) return;
      const minutes=run.minutesFor ? run.minutesFor(ship.type) : run.estimate;
      if (!minutes) return;
      const candidate={...ship,poolIndex:j,minutes,cost:priced?ship.cost:0};
      indices.set(candidate,j);
      assigned.push(candidate);
    });
    const result=optimizeFleet([{...run,assigned}],[],tons,extraSize,priced);
    limited ||= result.limited;
    const plan=result.assignments[0];
    const used=plan.assigned.flatMap(p=>indices.has(p.ship)?[indices.get(p.ship)!]:[]);
    const score=plan.assigned.reduce((s,{ship})=>({...s,count:s.count+1,
      cost:s.cost+(priced?ship.cost??0:0),holds:s.holds+ship.holds}),
      {extra:result.extra,cost:0,count:0,holds:0});
    return {plan,used,score};
  }
  function solve(i:number,excluded:Set<number>) {
    const key=[...excluded].sort((a,b)=>a-b).join();
    if (!cache[i].has(key)) cache[i].set(key,pack(i,excluded));
    return cache[i].get(key)!;
  }
  function score(rows:ReturnType<typeof pack>[]) {
    return rows.reduce((s,r)=>({missing:s.missing+Number(!r.plan.complete && !r.score.extra),
      extra:s.extra+r.score.extra,count:s.count+r.score.count,cost:s.cost+r.score.cost,holds:s.holds+r.score.holds}),
      {missing:0,extra:0,count:0,cost:0,holds:0});
  }
  const taken=new Set<number>();
  let best=runs.map((_,i)=>{
    const row=solve(i,taken);
    row.used.forEach(j=>taken.add(j));
    return row;
  });
  let incumbent=score(best);
  let budget=Math.max(24,Math.min(512,Math.floor(2048/idle.length)));
  const stack=[runs.map(()=>new Set<number>())];
  while(stack.length && budget-->0) {
    const exclusions=stack.pop()!;
    const rows=exclusions.map((set,i)=>solve(i,set));
    const owners=new Map<number,number>();
    let conflict=false;
    outer:for (const [i,row] of rows.entries()) for (const j of row.used) {
      const other=owners.get(j);
      if (other!=null) {
        for(const k of [i,other]) {
          const next=exclusions.slice();
          next[k]=new Set(next[k]).add(j);
          stack.push(next);
        }
        conflict=true;
        break outer;
      }
      owners.set(j,i);
    }
    if (conflict) continue;
    const total=score(rows);
    if ((total.missing-incumbent.missing || compare(total,incumbent))<0) {
      best=rows;
      incumbent=total;
    }
  }
  return {limited:limited||!!stack.length,priced,extra:incumbent.extra,assignments:best.map(r=>r.plan)};
}
