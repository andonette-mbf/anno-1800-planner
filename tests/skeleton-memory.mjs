// An in-memory stand-in for the saves / islands / tasks tables, behind the same
// interface the Prisma backend implements (src/lib/skeleton.ts). `writes`
// counts rows touched, so a test can say "ticking one task is one row".
export function memoryTables() {
  const t = { saves: [], islands: [], tasks: [], links: [], writes: 0, applies: 0 };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const part = (name, c) => {
    const del = new Set(c.del);
    t[name] = t[name].filter((r) => !del.has(r.id));
    for (const r of c.set) t[name][t[name].findIndex((x) => x.id === r.id)] = clone(r);
    t[name].push(...clone(c.add));
    t.writes += c.add.length + c.set.length + c.del.length;
  };
  const backend = {
    async read() {
      return clone({ saves: t.saves, islands: t.islands, tasks: t.tasks, links: t.links });
    },
    async apply(c) {
      t.applies++;
      const gone = new Set(c.links.del.map((l) => l.taskId + ">" + l.blockerId));
      t.links = t.links.filter((l) => !gone.has(l.taskId + ">" + l.blockerId));
      part("tasks", { add: [], set: [], del: c.tasks.del });
      part("islands", { add: [], set: [], del: c.islands.del });
      part("saves", { add: c.saves.add, set: c.saves.set, del: [] });
      part("islands", { add: c.islands.add, set: c.islands.set, del: [] });
      part("tasks", { add: c.tasks.add, set: c.tasks.set, del: [] });
      part("saves", { add: [], set: [], del: c.saves.del });
      // What the database's foreign keys do.
      const saves = new Set(t.saves.map((s) => s.id));
      t.islands = t.islands.filter((i) => saves.has(i.saveId));
      const isles = new Set(t.islands.map((i) => i.id));
      t.tasks = t.tasks.filter((k) => saves.has(k.saveId)).map((k) => (k.islandId && !isles.has(k.islandId) ? { ...k, islandId: null } : k));
      t.links.push(...clone(c.links.add));
      const tasks = new Set(t.tasks.map((k) => k.id));
      t.links = t.links.filter((l) => tasks.has(l.taskId) && tasks.has(l.blockerId));
      t.writes += c.links.add.length + c.links.del.length;
    },
  };
  return { table: t, backend };
}
