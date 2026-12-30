import { isAutoTask, taskIsle } from "./autotasks";
import type { SaveIsland } from "./a7s";
import type { CheckItem, CompanionData } from "./store";
import { auditKey } from "./islandAudit";

export type IslandMatch = { source: SaveIsland; target: string };
const alias = "a7sSource";

export function matchIslands(d: CompanionData, rows: SaveIsland[]): IslandMatch[] {
  return rows.map(source => {
    // Physical identity wins even if two islands exchanged display names.
    // A moved trading post is still on the same template. Never use nearest
    // coordinates, or an area ID from another seed, to guess a match.
    const port = source.port;
    const same = port?.seed == null ? [] : d.islands.filter(n => {
      const prior = d.islandSetups[n]?.port;
      if (!prior || prior.seed !== port.seed || prior.region !== source.region) return false;
      const a = prior.island, b = port.island;
      if (a && b) return a.file === b.file && a.x === b.x && a.y === b.y;
      return prior.area === source.areaId;
    });
    const target = same.length === 1 ? same[0] :
      d.islands.find(n => auditKey(n) === auditKey(source.name)) ??
      d.islands.find(n => d.islandItems[n]?.[alias]?.[0] === source.name && d.islandRegions[n] === source.region) ??
      source.name;
    return { source, target };
  });
}

export function importedTasks(d: CompanionData, matches: IslandMatch[]) {
  const names = new Set(matches.map((m) => m.target));
  return d.quests.filter((q) => isAutoTask(q) && names.has(taskIsle(d, q) ?? ""));
}

// Reconcile totals rather than appending. Retain configured rows (including
// split paused/running rows), clamping coverage if the building count fell.
function inventory(lines: CheckItem[], source: SaveIsland, known: Set<string>) {
  const remaining = new Map(
    Object.entries(source.counts).map(([name, n]) => [auditKey(name), { name, n, s: source.silos[name] }]),
  );
  const out: CheckItem[] = [];
  // Use a pending checklist entry when the game confirms it. Never append
  // a second active line just because a later save has a larger count.
  const built = new Set(lines.filter((c) => c.done).map((c) => auditKey(c.t)));
  const pending = new Set<string>();
  for (const line of lines) {
    const key = auditKey(line.t);
    const want = remaining.get(key);
    if (!line.done && want && !built.has(key) && !pending.has(key)) {
      pending.add(key);
      continue;
    }
    if (!line.done || (!want && !known.has(key))) {
      out.push(line);
      continue;
    }
    if (!want?.n) continue;
    const n = Math.min(line.n || 1, want.n);
    want.n -= n;
    const row = { ...line, n };
    if (want.s !== undefined) {
      row.s = Math.min(n, want.s);
      want.s -= row.s;
      if (!row.s) delete row.s;
    } else if (row.s) row.s = Math.min(n, row.s);
    if (row.e) row.e = Math.min(n, row.e);
    if (row.productivity)
      row.productivity = { ...row.productivity, covered: Math.min(n, row.productivity.covered) };
    out.push(row);
  }
  for (const { name, n, s } of remaining.values())
    if (n) {
      const row = out.find((c) => c.done && !c.off && auditKey(c.t) === auditKey(name));
      if (row) {
        row.n = (row.n || 1) + n;
        if (s) row.s = (row.s || 0) + s;
      } else out.push({ t: name, done: true, n, ...(s ? { s } : {}) });
    }
  return out;
}

export function mergeIslands(d: CompanionData, matches: IslandMatch[], known: Set<string>) {
  const result = {
    ...d,
    islands: [...d.islands],
    islandChecks: { ...d.islandChecks },
    islandPop: { ...d.islandPop },
    islandItems: { ...d.islandItems },
    islandSetups: { ...d.islandSetups },
    islandRegions: { ...d.islandRegions },
  };
  for (const { source, target } of matches) {
    if (!result.islands.includes(target)) result.islands.push(target);
    result.islandRegions[target] = source.region;
    result.islandPop[target] = { ...source.pop };
    result.islandChecks[target] = inventory(d.islandChecks[target] || [], source, known);
    const setup = d.islandSetups[target];
    result.islandSetups[target] = { ...setup, estimatedPop: undefined, growth: { ...setup?.growth, told: true } };
    if (source.port) result.islandSetups[target].port = source.port;
    else delete result.islandSetups[target].port;
    result.islandItems[target] = { ...d.islandItems[target], [alias]: [source.name] };
  }
  return result;
}
