import type { CheckItem, CompanionData } from "./store";

// Like fertilities, these travel with the island through saves, sync and backup.
// A check records the actual quantity, including zero. Never seed inventory.
export const AUDIT_SOCKET = "inventoryAudit";
export const auditKey = (name: string) => name.trim().toLowerCase();

// Keep the last check time independently of the ticks. A later inventory
// correction can invalidate the last tick without erasing the audit date.
export function readAudit([date, ...values]: string[] = []) {
  const last = date && Number.isFinite(Date.parse(date)) ? date : "";
  const marks = new Map<string, number>();
  for (const raw of values) {
    try {
      const [name, count] = JSON.parse(raw);
      if (typeof name === "string" && Number.isSafeInteger(count) && count >= 0)
        marks.set(auditKey(name), count);
    } catch { /* Ignore malformed backup entries. */ }
  }
  return { last, marks };
}

function writeAudit(last: string, marks: Map<string, number>) {
  return [last, ...Array.from(marks, pair => JSON.stringify(pair))];
}

export function verifyCount(data: CompanionData, island: string, name: string, count: number | null, date: string) {
  const sockets = data.islandItems[island] || {};
  const { last, marks } = readAudit(sockets[AUDIT_SOCKET]);
  const key = auditKey(name);
  if (count === null) marks.delete(key);
  else {
    if ((auditInventory(data.islandChecks[island] || []).get(key)?.count ?? 0) !== count) return data;
    marks.set(key, count);
  }
  const next = { ...sockets, [AUDIT_SOCKET]: writeAudit(count === null ? last : date, marks) };
  return { ...data, islandItems: { ...data.islandItems, [island]: next } };
}

export function auditInventory(lines: CheckItem[], options: string[] = []) {
  const rows = new Map<string, { name: string; count: number; paused: number; indices: number[] }>();
  function row(name: string) {
    const key = auditKey(name);
    if (!rows.has(key)) rows.set(key, { name, count: 0, paused: 0, indices: [] });
    return rows.get(key)!;
  }
  options.forEach(row);
  lines.forEach((line, i) => {
    const entry = row(line.t);
    if (!line.done) return;
    entry.indices.push(i);
    entry.count += line.n || 1;
    if (line.off) entry.paused += line.n || 1;
  });
  return rows;
}

// Invalidate at edit time, even for changes from other tabs. Returning to the
// previous number later mustn't bring back a check. Pause changes leave it valid.
export function refreshAudit(before: CompanionData, after: CompanionData) {
  if (before.islandChecks === after.islandChecks) return after;
  let items = after.islandItems;
  for (const [island, sockets] of Object.entries(items)) {
    if (!sockets[AUDIT_SOCKET] || before.islandChecks[island] === after.islandChecks[island]) continue;
    const rows = auditInventory(after.islandChecks[island] || []);
    const { last, marks } = readAudit(sockets[AUDIT_SOCKET]);
    const size = marks.size;
    for (const [key, count] of marks)
      if ((rows.get(key)?.count ?? 0) !== count) marks.delete(key);
    if (marks.size === size) continue;
    const next = { ...sockets, [AUDIT_SOCKET]: writeAudit(last, marks) };
    items = { ...items, [island]: next };
  }
  return items === after.islandItems ? after : { ...after, islandItems: items };
}
