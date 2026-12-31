import type { LedgerRow } from "./ledger";

// Settled ledgers include arrivals in production and departures in use.
// Undo both sides, including Docklands, without changing the trade ledger.
export function beforeShipping(row:LedgerRow) {
  const incoming=(row.imp ?? []).reduce((n,i)=>n+i.tpm,row.dockIn ?? 0);
  const outgoing=(row.exp ?? []).reduce((n,e)=>n+e.tpm,row.dockOut ?? 0);
  const made=Math.max(0,row.produced-incoming);
  const used=Math.max(0,row.used-outgoing);
  return {made,used,incoming,outgoing,spare:made-used};
}
