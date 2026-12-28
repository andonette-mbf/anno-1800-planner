import { fmt } from "@/lib/data";
import { deliveries, lapEstimate, type TradeSample } from "@/lib/tradeHistory";

export function TradeReadings({ sample, manual }: { sample?: TradeSample; manual?: number }) {
  const lap = lapEstimate(sample);
  const rows = sample ? deliveries(sample) : [];
  return (
    <div className="my-1 text-sm">
      {lap ? (
        <div>
          <b>Estimated lap {fmt(lap.mean)} min</b>
          {lap.count > 1 ? ` · ${fmt(lap.min)}–${fmt(lap.max)} min over ${lap.count} intervals` : " · one interval"}
          {" at "}{lap.port}
          {lap.total > lap.count && ` · ${fmt(lap.baseline)} min over ${lap.total} intervals`}
        </div>
      ) : sample?.shared ? (
        <div>Combined deliveries only. The history cannot separate these ships.</div>
      ) : <div>Too few distinct visits to estimate a lap.</div>}
      {!!manual && <div>Using your manual time of {fmt(manual)} min for capacity.</div>}
      {rows.map(({ port, good, minutes, tons }) => (
        <div key={JSON.stringify([port, good])}>
          {port} · {good} · {tons} t
          {minutes ? <> in {fmt(minutes)} min · <b>{fmt(tons / minutes)} t/min delivered</b></> : " at one visit"}
        </div>
      ))}
    </div>
  );
}
