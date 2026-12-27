// M14 stage 2b — two small handles a task carries so nothing has to recognise
// it by its wording or by where it sits in the list. No imports on purpose
// (autotasks, progression, the store and the tests all read this).
//
// 1. `k` — the key of a task the APP wrote: what kind it is, which island it
//    is for (by the island's permanent id) and, for a build or an unlock,
//    which building. "build 2× Bakery" can be reworded, recounted or moved in
//    the list and the app still finds it.
// 2. `p` — the task's place in the list as a sortable string. The array is
//    still the order the app works in; `orderKeys` gives each task a key that
//    sorts the same way, changing as FEW keys as it can — tick one task and
//    one key moves, where a numbered position renumbered every row after it.

export type TaskKind = "build" | "unlock" | "grow" | "leave";

/** The key for one of the app's own tasks, or undefined while the island has
 *  no id yet (it gets one within a moment; the task is keyed then). */
export function taskKey(kind: TaskKind, islandId: string | undefined, name = ""): string | undefined {
  return islandId ? `${kind}|${islandId}|${name.trim().toLowerCase()}` : undefined;
}
export const TASK_KEY = /^(build|unlock|grow|leave)\|i[a-z0-9]{6,24}\|[^|]*$/;
/** A key's parts, or null for no key. */
export function keyParts(k: string | undefined): { kind: TaskKind; islandId: string; name: string } | null {
  if (!k || !TASK_KEY.test(k)) return null;
  const [kind, islandId, name] = k.split("|");
  return { kind: kind as TaskKind, islandId, name };
}

/** A key on its way into a COPIED save (duplicate, import): the copy's
 *  islands get new ids, so for that moment the key names its island by NAME.
 *  Never stored for long — `keyTasks` swaps in the new id at once. */
export const byName = (kind: TaskKind, island: string, name: string) => `${kind}|=${island}|${name}`;
export function nameParts(k: string | undefined): { kind: TaskKind; island: string; name: string } | null {
  const m = /^(build|unlock|grow|leave)\|=(.*)\|([^|]*)$/.exec(k || "");
  return m ? { kind: m[1] as TaskKind, island: m[2], name: m[3] } : null;
}

/** `q` with its key set — and `id` still the LAST field, as a loaded task has
 *  it, so the save reads the same whichever way the key arrived. */
export function withKey<T extends { k?: string; id?: string }>(q: T, k: string | undefined): T {
  if (!k || q.k === k) return q;
  const { id, ...rest } = q;
  return { ...rest, k, ...(id ? { id } : {}) } as T;
}

// ── order keys ─────────────────────────────────────────────────────────────
// Lower-case letters and digits only, compared as plain text: "0" < "9" < "a"
// < "z", which every database collation agrees with. A fresh list is numbered
// in four characters with a stride between neighbours and wide gaps where the
// open, waiting and done blocks meet — that is where tasks are added.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const WIDTH = 4;
const TOP = 36 ** WIDTH;
const STRIDE = 36 * 36;
const MAX_LEN = 12;
export const ORDER_KEY = /^[0-9a-z]{1,12}$/;

const pad = (n: number) => n.toString(36).padStart(WIDTH, "0");
/** The key's first four characters as a number ("" = 0). */
const head = (k: string) => parseInt(k.slice(0, WIDTH).padEnd(WIDTH, "0"), 36);

/** A key strictly between `a` and `b` (`a` "" = no lower bound, `b` null = no
 *  upper bound). Needs a < b. */
function mid(a: string, b: string | null): string {
  let out = "";
  for (let i = 0; i < 64; i++) {
    const x = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const y = b !== null && i < b.length ? DIGITS.indexOf(b[i]) : 36;
    if (y - x > 1) return out + DIGITS[(x + y) >> 1];
    out += DIGITS[x];
    if (y - x === 1) b = null;
  }
  return out + "i";
}

/** `m` keys, in order, strictly between `lo` and `hi`. Added after `lo` at a
 *  stride when there is room (new tasks keep joining the same end), before
 *  `hi` when the run starts the list, and by halving the gap otherwise. */
function fill(lo: string, hi: string | null, m: number): string[] {
  if (m <= 0) return [];
  const a = head(lo);
  const b = hi === null ? TOP : head(hi);
  if (lo && a + STRIDE * (m + 1) <= b) return Array.from({ length: m }, (_, i) => pad(a + STRIDE * (i + 1)));
  if (!lo && hi !== null && b - STRIDE * (m + 1) >= 0 && b - STRIDE * m > 0)
    return Array.from({ length: m }, (_, i) => pad(b - STRIDE * (m - i)));
  const h = m >> 1;
  const k = mid(lo, hi);
  return [...fill(lo, k, h), k, ...fill(k, hi, m - h - 1)];
}

type Ordered = { done?: boolean; w?: boolean; p?: string };
const block = (q: Ordered) => (q.done ? 2 : q.w ? 1 : 0);
const rising = (keys: (string | undefined)[]) =>
  keys.every((k, i) => !!k && ORDER_KEY.test(k) && (i === 0 || keys[i - 1]! < k));

/** Number a whole list afresh. */
function renumber<T extends Ordered>(quests: T[]): string[] {
  const n = quests.length;
  const stride = n * STRIDE <= TOP / 2 ? STRIDE : Math.max(1, Math.floor(TOP / 2 / n));
  let turns = 0;
  for (let i = 1; i < n; i++) if (block(quests[i]) !== block(quests[i - 1])) turns++;
  const gap = Math.floor((TOP - n * stride) / (turns + 2));
  let at = gap;
  return quests.map((q, i) => {
    if (i && block(q) !== block(quests[i - 1])) at += gap;
    const k = pad(at);
    at += stride;
    return k;
  });
}

/** The tasks, each with an order key that sorts the way the array does.
 *  Pure, and the SAME array when every key is already in place. Keys that are
 *  already in order are kept (the longest run of them), so one task moving is
 *  one key changing. `before` is the list as it was before the edit: when two
 *  tasks have swapped places either could keep its key, and the one the edit
 *  did not touch (the same object as before) is the one that does — so the
 *  task you ticked is the only one written. `id` stays the last field. */
export function orderKeys<T extends Ordered & { id?: string }>(quests: T[], before?: T[]): T[] {
  const have = quests.map((q) => q.p);
  if (rising(have)) return quests;
  const untouched = before ? new Set(before) : null;
  // Longest strictly rising run of usable keys — those stay.
  const n = quests.length;
  const tails: number[] = [];
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const k = have[i];
    if (!k || !ORDER_KEY.test(k) || (untouched && !untouched.has(quests[i]))) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (have[tails[m]]! < k) lo = m + 1;
      else hi = m;
    }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  // A touched task keeps its key too wherever it still fits its neighbours.
  if (untouched) {
    const after = new Array<string | null>(n).fill(null);
    for (let i = n - 1, hi: string | null = null; i >= 0; i--) {
      after[i] = hi;
      if (keep.has(i)) hi = have[i]!;
    }
    let lo = "";
    for (let i = 0; i < n; i++) {
      const k = have[i];
      if (!keep.has(i) && k && ORDER_KEY.test(k) && lo < k && (after[i] === null || k < after[i]!)) keep.add(i);
      if (keep.has(i)) lo = have[i]!;
    }
  }
  let next = have.slice() as string[];
  let from = 0;
  let lo = "";
  for (let i = 0; keep.size && i <= n; i++) {
    if (i < n && !keep.has(i)) continue;
    const made = fill(lo, i < n ? have[i]! : null, i - from);
    for (let j = 0; j < made.length; j++) next[from + j] = made[j];
    if (i < n) lo = have[i]!;
    from = i + 1;
  }
  // No room left between two neighbours, or keys grown long: start afresh.
  if (!rising(next) || next.some((k) => k.length > MAX_LEN)) next = renumber(quests);
  return quests.map((q, i) => {
    if (q.p === next[i]) return q;
    const { id, ...rest } = q;
    return { ...rest, p: next[i], ...(id ? { id } : {}) } as T;
  });
}
