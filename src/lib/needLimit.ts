import { GOODS, POP } from "./data";

// Needs that unlock together share a stopping point. A need with no gate
// is available as soon as that tier moves in.
export function needLimit(id?: string) {
  const [tier, good] = (id || "").split("/");
  const need = POP[tier]?.n?.[good];
  if (!Array.isArray(need) || need[1] === 2 || !GOODS[good]) return;
  const at = need[3] || 1;
  const next = Math.min(...Object.values(POP[tier].n)
    .filter(n => n[1] !== 2 && n[2] === tier && (n[3] || 1) > at).map(n => n[3]!));
  return { tier, at, good: GOODS[good].name, next };
}
