import { allocateStock, stockFor, warning } from "./surplus";
import { defaultPolicy, materials, saleRate } from "./stock";
import { populationGoal } from "./progression";
import { fmt, GOODS, POP } from "./data";
import { planningRegion } from "./empire";
import { regionFertility } from "./fertility";
import { GAME_CONTENT } from "./games";
import { exportGoals, islandPaused, type ExportGoal, type Responsibility } from "./islandSetup";
import type { LedgerRow } from "./ledger";
import type { RouteVisit } from "./supplyAlerts";
import type { RouteBoard } from "./routes";
import { madeFor, settledLedgers, skipped } from "./settlement";
import type { CompanionData } from "./store";
import { localWorkforce, poolWorkforce } from "./workforce";

type Ledgers = Record<string, LedgerRow[]>;
type Goal = { title: string; why: string; target?: ExportGoal };
export type IslandVisit = { name: string; panel?: "purpose" | "resources" | "ledger" | "stock" | "residents" | "inventory" };
export type Advice = Goal & { island: string; priority: number; ships?: boolean; leg?: RouteVisit; stockGood?: string; panel?: IslandVisit["panel"] };
const rate = (n: number) => n < 0.005 ? "<0.01" : fmt(n);
const short = (r: LedgerRow) => !r.traded && r.net < -1e-9;
const purposes: Record<Responsibility, string> = {
  residential: "Keep homes supplied before upgrading",
  agriculture: "Match crops to local fertilities",
  production: "Supply goods other islands need",
  industry: "Secure inputs and staff for factories",
  workforce: "Cover jobs across the commuter network",
  trade: "Protect local needs before selling surplus",
  hub: "Check incoming and outgoing routes together",
  construction: "Reserve materials for building projects",
};
export const purposeHint = (role: Responsibility) => purposes[role];

export function isCapital(d: CompanionData, island: string) {
  const group = planningRegion(d.islandRegions[island]);
  return !!group && d.islandSetups[island]?.capitalFor === group;
}

// A preview only. Price a total local output, including exports already
// committed. External purchases are replacement options, never shortages.
export function supplyIdeas(d: CompanionData, island: string, region: string, roles: Responsibility[],
  selected: string[], ledgers = settledLedgers(d, "anno1800")) {
  if (!roles.some(r => r === "production" || r === "industry" || r === "agriculture")) return [];
  const setup = d.islandSetups[island];
  const exclude = new Set([...selected, ...(setup?.importOnly || []), ...(d.islandTrade[island] || []),
    ...madeFor(d, island), ...skipped(d, island)]);
  // A target elsewhere is a plan, not a delivery. Leave the live shortage
  // visible, but don't offer to commission the same chain a second time.
  for (const other of d.islands) {
    if (other === island) continue;
    for (const goal of exportGoals(d.islandSetups[other]?.purpose)) exclude.add(goal.good);
  }
  const crops = regionFertility("anno1800", region)?.fert ?? [];
  const known = d.islandItems[island]?.fert ?? [];
  const full = settledLedgers(d, "anno1800", true);
  const products = Object.values(GOODS).filter(g => g.region === GAME_CONTENT.anno1800.regionNum[region]);
  const ideas: (Goal & { target: ExportGoal; replacement: boolean })[] = [];
  for (const product of products) {
    const good = product.name;
    // Everyday goods stay local. Materials need a project and stock counts.
    if (exclude.has(good) || (stockFor(d, island, good)?.policy ?? defaultPolicy(good)) !== "share") continue;
    const inputs = new Set<string>();
    function visit(id: string) {
      const item = GOODS[id];
      if (!item || inputs.has(item.name)) return;
      inputs.add(item.name);
      item.inputs.forEach(i => visit(i.good));
    }
    visit(product.id);
    const required = crops.filter(c => inputs.has(c));
    if (roles.includes("agriculture") && !roles.includes("industry") && !roles.includes("production") && !required.length) continue;
    if (required.some(c => !known.includes(c))) continue;
    const needs = d.islands.flatMap(name => {
      if (name === island) return [];
      const row = ledgers[name]?.find(r => r.name === good);
      if (!row || row.net >= -1e-9) return [];
      // A labour shortage can make a working local chain look like an
      // import opportunity. Only propose the residual gap at full staffing.
      const staffed = full[name]?.find(r => r.name === good);
      const gap = Math.min(-row.net, -(staffed ?? row).net);
      if (gap < 0.005 || (!row.res && row.fix && !d.islandSetups[name]?.importOnly?.includes(good))) return [];
      return [{ name, gap, external: !!row.traded }];
    });
    if (!needs.length) continue;
    const replacement = needs.every(n => n.external);
    const destinations = needs.filter(n => n.external === replacement);
    const gap = destinations.reduce((sum, n) => sum + n.gap, 0);
    const here = ledgers[island]?.find(r => r.name === good);
    const sent = here?.exp?.reduce((sum, x) => sum + x.tpm, 0) ?? 0;
    const committed = sent + (here?.dockOut ?? 0);
    const stock = setup?.stocks?.[good];
    if (stock && (saleRate(stock) == null || warning(good, here, stock))) continue;
    const target = { good, tpm: Math.ceil((gap + committed) * 100 - 1e-9) / 100 };
    const names = destinations.map(n => n.name).join(", ");
    const context = required.length ? required.join(", ") + " recorded. " : "";
    ideas.push({ target, replacement, title: replacement ? "Compare local production of " + good : "Supply " + good,
      why: context + names + (replacement ? " · marked for external supply · demand " : " · short by ") + rate(gap) + " t/min." +
        (committed ? " Keep another " + rate(committed) + " t/min for existing exports." : "") });
    exclude.add(good);
  }
  return ideas.sort((a,b) => Number(a.replacement) - Number(b.replacement));
}

// One reason to visit each island. No edits, no inference about warehouse
// contents, and no second estimate of route capacity or commuter staffing.
export function empireAdvice(d: CompanionData, ledgers: Ledgers, routes: RouteBoard) {
  const candidates: Advice[] = [];
  const seenPools = new Set<string>();
  for (const island of d.islands) {
    const setup = d.islandSetups[island];
    if (islandPaused(setup)) continue;
    const region = d.islandRegions[island];
    const roles = setup?.responsibilities ?? [];
    const rows = ledgers[island] ?? [];
    const pool = poolWorkforce(d, island, "anno1800");
    const jobs = pool?.rows ?? localWorkforce(d, island, "anno1800");
    const gap = jobs.filter(w => w.need > w.have).sort((a,b) => b.need-b.have-(a.need-a.have))[0];
    const deficit = rows.filter(short).sort((a,b) => Number(!!b.res)-Number(!!a.res) ||
      (a.cat ?? 4)-(b.cat ?? 4) || a.net-b.net)[0];
    if (deficit) {
      const exports = deficit.exp?.length || deficit.dockOut;
      candidates.push({ island, priority: deficit.res ? 0 : 3, panel: "ledger",
        title: exports ? "Review exports of " + deficit.name : "Restore " + deficit.name + " supply",
        why: rate(-deficit.net) + " t/min short after trade. " + (exports ? "Protect local use before the next pickup." :
          gap ? "Check staffing first · " + (gap.need-gap.have) + " " + gap.lbl + " short." : "Check the supply chain and existing deliveries.") });
    }
    if (gap && !seenPools.has(island)) {
      pool?.members.forEach(n => seenPools.add(n));
      candidates.push({ island, priority: 2, title: "Check staffing · " + (gap.need-gap.have) + " " + gap.lbl + " short",
        why: gap.have + " available for " + gap.need + " jobs" + (pool ? " across " + pool.members.join(", ") : "") +
          ". Check occupancy and idle buildings" + (setup?.hold ? " while holding housing steady." : " before expanding.") });
    }
    for (const [good, stock] of Object.entries(setup?.stocks ?? {})) {
      const why = warning(good, rows.find(r => r.name === good), stock);
      if (why) candidates.push({ island, priority: 1, stockGood: good, title: "Protect " + good + " reserves", why });
    }
    const goals = exportGoals(setup?.purpose);
    for (const { good, tpm } of goals) {
      const row = rows.find(r => r.name === good);
      const imports = row?.imp?.reduce((sum, x) => sum + x.tpm, 0) ?? 0;
      const sent = row?.exp?.reduce((sum, x) => sum + x.tpm, 0) ?? 0;
      const spare = Math.max(0, (row?.net ?? 0) - (saleRate(setup?.stocks?.[good] ?? {}) ?? 0) - imports - (row?.dockIn ?? 0) + sent + (row?.dockOut ?? 0));
      if (spare + 1e-9 < tpm) candidates.push({ island, priority: 4, panel: "purpose", title: "Review the " + good + " export goal",
        why: fmt(spare) + " of " + fmt(tpm) + " t/min available from local production. Check inputs and staffing." });
    }
    const recorded = d.islandItems[island]?.fert ?? [];
    const unrecorded = roles.includes("agriculture")
      ? !regionFertility("anno1800", region)?.fert.some(crop => recorded.includes(crop))
      : !recorded.length;
    if (region && unrecorded && (roles.includes("agriculture") || (!setup?.hold && !roles.length && !goals.length &&
        !Object.values(d.islandPop[island] ?? {}).some(Boolean) && !d.islandChecks[island]?.some(c => c.done)))) {
      candidates.push({ island, priority: 5, panel: "resources", title: "Record fertilities and deposits",
        why: recorded.length ? "Deposits are recorded. Check which crops can grow here." :
          "No resources recorded yet. Check the island before choosing crops or committing workers." });
    }
    const idea = supplyIdeas(d, island, region, roles, goals.map(g => g.good), ledgers)[0];
    if (idea && !setup?.hold) candidates.push({ ...idea, island, panel: "purpose", priority: 6 });
    if (roles.includes("trade")) {
      const clothes = rows.find(r => r.name === "Work Clothes" && r.net > 1e-9 && !r.traded && !r.imp?.length && !r.dockIn);
      if (clothes && !setup?.stocks?.[clothes.name] && !goals.some(g => g.good === clothes.name))
        candidates.push({ island, priority: 7, stockGood: clothes.name, title: "Check harbour sales of Work Clothes",
          why: rate(clothes.net) + " t/min spare before unrecorded sales. Check stock over a full trip and sell only above the local reserve." });
    }
    if (roles.includes("construction") || isCapital(d, island)) {
      for (const good of materials) {
        const offer = allocateStock(d, ledgers, good).find(o => o.to === island && !islandPaused(d.islandSetups[o.from]));
        if (!offer) continue;
        candidates.push({ island, priority: 5, stockGood: good,
          title: offer.tons == null ? "Check construction stock and free storage" : "Send up to " + offer.tons + " t of " + good,
          why: offer.from + " → " + island + " · " + offer.reason + ". " + (offer.tons == null ?
            "Verify " + good + " stock, reserves, sales and earlier deliveries first." : "Confirm the recorded counts and available cargo space before departure.") });
        break;
      }
    }
    if (roles.includes("hub") || roles.includes("trade")) {
      const run = routes.legs.find(l => (l.from === island || l.to === island) && l.untimed.length);
      if (run) candidates.push({ island, priority: 5, ships: true, leg:run, title: "Time the " + run.from + " → " + run.to + " run",
        why: "Include port delays for " + run.untimed.join(", ") + " to check delivery capacity." });
    }
  }
  for (const leg of routes.legs) {
    const issue = leg.notes.find(n => ["short", "overloaded", "no-ship", "empty"].includes(n.kind));
    if (!issue || !d.islands.includes(leg.to) || islandPaused(d.islandSetups[leg.to])) continue;
    candidates.push({ island: leg.to, ships: true, leg, priority: 1, title: "Check " + leg.from + " → " + leg.to, why: issue.text });
  }
  const seen = new Set<string>();
  return candidates.sort((a,b) => a.priority-b.priority || Number(isCapital(d,b.island))-Number(isCapital(d,a.island)))
    .filter(a => !seen.has(a.island) && seen.add(a.island));
}

// Explanations for a draft purpose. These are deliberately read-only, even
// when a player is previewing a different role for an existing island.
export function roleGoals(d: CompanionData, name: string, roles: Responsibility[]) {
  const rows = settledLedgers(d, "anno1800")[name] ?? [];
  const region = d.islandRegions[name];
  const jobs = poolWorkforce(d, name, "anno1800")?.rows ??
    localWorkforce(d, name, "anno1800");
  const crops = regionFertility("anno1800", region)?.fert ?? [];
  const recorded = (d.islandItems[name]?.fert ?? []).filter(c => crops.includes(c));
  const setup = d.islandSetups[name];
  const goods = (items: LedgerRow[]) => items.map(r => r.name).join(", ");
  return roles.map(role => {
    switch (role) {
      case "residential": {
        const needs = rows.filter(r => r.res && short(r));
        if (needs.length) return "Restore resident supplies first · " + goods(needs);
        if (setup?.hold) return "Maintain existing homes and check occupancy";
        const next = populationGoal(d, name)?.upcoming[0];
        if (next && !setup?.purpose?.output) return "Work towards " + next.at + " " + POP[next.tier].lbl + " for " + next.names.join(", ");
        break;
      }
      case "workforce":
      case "industry":
        if (jobs.length) return (role === "industry" ? "Staff running buildings" : "Cover current jobs") +
          " · " + jobs.map(w => w.lbl + " " + w.have + " of " + w.need).join(", ");
        break;
      case "agriculture":
        return recorded.length ? "Check demand for local crops · " + recorded.join(", ") : "Record fertilities before choosing crops";
      case "trade": {
        const exporting = rows.filter(r => r.exp?.length || r.dockOut);
        if (exporting.length) return "Check local reserves before selling · " + goods(exporting);
        break;
      }
      case "hub": {
        const inbound = goods(rows.filter(r => r.imp?.length));
        const outbound = goods(rows.filter(r => r.exp?.length));
        if (inbound || outbound) return "Check transfers · Inbound " + (inbound || "none recorded") + " · Outbound " + (outbound || "none recorded");
        break;
      }
      case "construction":
        return "Check stock before building · Timber, Bricks, Steel Beams and Windows";
    }
    return purposeHint(role);
  });
}
