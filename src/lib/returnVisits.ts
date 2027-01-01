import { isCapital } from "./advisor";
import { fmt } from "./data";
import { islandPaused } from "./islandSetup";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import { localOutputs } from "./productionPlan";
import type { RouteBoard, RouteLeg } from "./routes";
import { balance } from "./stock";
import type { CompanionData } from "./store";

type Ledgers = Record<string,LedgerRow[]>;
const rate = (n:number) => n < 0.0005 ? "less than 0.001 t/min" : fmt(n,3)+" t/min";
const same = (a:string,b:string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const capacityIssue = (leg:RouteLeg) => leg.notes.some(n=>n.kind==="short" || n.kind==="overloaded");

export type Repair = { text:string; stock?:string; leg?:RouteLeg };

export function repairAdvice(data:CompanionData, island:string, row:LedgerRow, staffed:LedgerRow | undefined,
  board:RouteBoard, matches:TradeSuggestion[], build?:string, risk = false): Repair {
  const good = row.name;
  const need = -row.net;
  const sent = (row.exp ?? []).reduce((n,x)=>n+x.tpm,row.dockOut ?? 0);
  if (sent > 0) {
    const amount = Math.min(need,sent);
    return {stock:island,text:"Check who depends on your "+good+" exports before the next pickup. Keeping "+
      rate(amount)+" on "+island+(sent >= need ? " would cover local demand." :
        " would leave you "+rate(need-sent)+" short.")};
  }
  if (staffed && staffed.net > row.net + 1e-9) {
    return {text:staffed.net >= -1e-9 ?
      "Check staffing before building anything. With all the jobs filled, the existing supply would cover this." :
      "Check staffing first. Even with all the jobs filled, you’d still need another "+rate(-staffed.net)+"."};
  }
  const incoming = board.legs.find(l=>same(l.to,island) && l.goods.some(g=>same(g.good,good)));
  if (incoming) {
    if (!incoming.goods.find(g=>same(g.good,good))?.ships.length)
      return {leg:incoming,text:"You’ve linked "+incoming.from+" to "+island+", but no ship is carrying "+good+". Check the cargo list."};
    const ships = incoming.ships.filter(s=>s.goods.some(g=>same(g,good)));
    const lap = ships.length === 1 && !incoming.untimed.length ? ships[0].rt : undefined;
    if (lap && !capacityIssue(incoming)) {
      const extra = Math.ceil(need*lap - 1e-9);
      return {leg:incoming,text:"At "+fmt(lap)+" minutes per trip, "+island+" needs another "+extra+
        " t of "+good+" each visit. Check spare stock at "+incoming.from+" and space on "+ships[0].name+"."};
    }
    return {leg:incoming,text:"Check how much "+good+" arrives from "+incoming.from+
      " on the next trip. The current plan still leaves "+island+" short."};
  }
  const match = matches.find(m=>m.to===island && m.good===good && !islandPaused(data.islandSetups[m.from]));
  if (match) {
    const s = data.islandSetups[match.from]?.stocks?.[good];
    const b = balance(good,undefined,s);
    return {stock:match.from,text:match.from+" could supply "+rate(match.tpm)+". "+
      (b.available == null ? "Check stock, reserves and sales there before arranging a pickup." :
        "Leave "+b.keep+" t there. The last count left "+b.available+" t above that limit.")};
  }
  const region = data.islandRegions[island];
  const imported = data.islandSetups[island]?.importOnly?.includes(good) ||
    (region && !localOutputs(region).includes(good));
  if (row.cat === 2 && !risk) return {text:imported ?
    good+" is optional here. I’d wait until a ship heading to "+island+" has room for it." :
    "You can put off making "+good+" until you want the extra lifestyle benefits."};
  if (imported) return {text:"Look for a supplier who can deliver "+rate(need)+" to "+island+"."};
  if (build) return {text:build+" on "+island+". Once it’s running, check whether the warehouse is keeping up."};
  return {text:"Check that the buildings making "+good+" have their inputs and are running."};
}

export type ReturnVisit = {island:string; good:string; text:string; leg?:RouteLeg};

// Re-evaluate on the current snapshot. No saved reminders and no assumption
// that a planned delivery has arrived or that an old count is still current.
export function returnVisits(data:CompanionData, ledgers:Ledgers, board:RouteBoard) {
  const visits:ReturnVisit[] = [];
  const active = data.islands.filter(n=>!islandPaused(data.islandSetups[n]));
  for (const island of active) {
    for (const [good,stock] of Object.entries(data.islandSetups[island]?.stocks ?? {})) {
      const row = ledgers[island]?.find(r=>r.name===good);
      const b = balance(good,row,stock);
      const shipping = row?.exp?.some(e=>e.tpm>0) || row?.dockOut;
      if (!shipping && !b.sold && !(stock.sales && stock.sales !== "none")) continue;
      if (b.low) visits.push({island,good,text:"Hold the next pickup. The last count was "+stock.stock+
        " t and you need to keep "+b.keep+" t for reserves and commitments."});
      else if (!row && b.sold) visits.push({island,good,text:"Check your stock before the next sale. There’s no production recorded to compare with sales of "+rate(b.sold)+"."});
      else if (b.remaining != null && b.remaining < -1e-9 && (shipping || b.sold))
        visits.push({island,good,text:"Check the warehouse before the next pickup. At the current rate, stock could fall by "+
          rate(-b.remaining)+" after deliveries and sales."});
      else if (b.sold == null && stock.sales && stock.sales !== "none")
        visits.push({island,good,text:"Check how much you sell and how often. You need both figures to tell what’s safe to send."});
    }
  }
  for (const leg of board.legs) {
    const island = active.find(n=>same(n,leg.to));
    if (!island || !leg.ships.length || capacityIssue(leg)) continue; // Already in Supply priorities.
    for (const cargo of leg.goods) {
      if (!cargo.ships.length) continue;
      const good = cargo.good;
      const row = ledgers[island]?.find(r=>same(r.name,good));
      if (!row || row.traded) continue;
      const stock = data.islandSetups[island]?.stocks?.[row.name];
      const b = balance(row.name,row,stock ?? {sales:"none"});
      const imports = (row.imp ?? []).reduce((n,x)=>n+x.tpm,row.dockIn ?? 0);
      if (isCapital(data,island) && row.used > 0 && !row.exp?.length && !row.dockOut &&
          b.remaining != null && !b.low && b.remaining >= imports-1e-9 &&
          (!stock?.target || (stock.stock ?? 0) >= stock.target) &&
          leg.notes.some(n=>n.kind==="covered")) {
        visits.push({island,good,leg,text:island+" can now cover its own demand. Check stock over a full round trip before cutting back deliveries from "+leg.from+"."});
      } else if (row.res && row.net < -1e-9 && leg.untimed.length) {
        visits.push({island,good,leg,text:"Time a round trip from "+leg.from+" on "+leg.untimed.join(", ")+
          ". Check how much "+good+" actually arrives before adding another ship."});
      }
    }
  }
  return visits;
}
