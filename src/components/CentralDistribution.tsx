import { Chip } from "./ui/Chip";
import { centralHub, configuredHub, destination, optionalGoods, residentGoods } from "@/lib/distribution";
import { shareableRate } from "@/lib/surplus";
import { fmt } from "@/lib/data";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { GoodIcon } from "./GoodIcon";

const rate = (n: number) => n > 1e-9 && n < 0.001 ? "<0.001" : fmt(n, 3);

export function CentralDistribution({ ledgers, suggestions }: {
  ledgers: Record<string, LedgerRow[]>;
  suggestions: TradeSuggestion[];
}) {
  const { data, setDistribution, addIslandLink, removeIslandLink } = useCompanion();
  const hub = centralHub(data);
  const selected = configuredHub(data);
  const extras = selected ? data.islandSetups[selected].distribution!.extras : [];
  const included = (g: string) => !!destination(data,g);
  const feeders = suggestions.filter(s => hub && s.to === hub && included(s.good));
  const needs = data.islands.flatMap(to => (ledgers[to] ?? [])
    .filter(r => included(r.name) && r.net < -1e-9 && !r.traded)
    .map(r => ({ to, good: r.name, gap: -r.net, linked: r.imp?.some(i => i.from === hub) })));
  const held = hub ? (ledgers[hub] ?? []).filter(r => r.net > 1e-9 && included(r.name)).map(r => r.name) : [];
  const groups = [...new Set([...needs.map(n => n.good), ...feeders.map(f => f.good), ...held])].map(good => {
    const outgoing = needs.filter(n => n.good === good);
    const incoming = feeders.filter(f => f.good === good).sort((a,b) => b.tpm - a.tpm);
    const demand = outgoing.reduce((sum,n) => sum + n.gap,0);
    const spare = incoming.reduce((sum,f) => sum + f.tpm,0);
    const row = hub ? ledgers[hub]?.find(r => r.name === good) : undefined;
    const available = hub && row ? shareableRate(data, hub, row) : 0;
    return { good, outgoing, incoming, demand, spare, available, gap: Math.max(0,demand - spare - available) };
  }).sort((a,b) => b.gap - a.gap || b.demand - a.demand || a.good.localeCompare(b.good));
  const links = data.islandLinks.filter(l => !l.make && included(l.good) && (l.from === hub || l.to === hub));
  return <section className="shipPlanner grid gap-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <strong>Central distribution</strong>
      <Dropdown ariaLabel="Central distribution island" value={selected ?? ""} placeholder="Choose hub…"
        onChange={name => setDistribution(name, extras)}
        options={data.islands.map(value => ({ value, label: value }))} />
      {selected && <Chip on={!!hub} onClick={() => setDistribution(selected,extras,!hub)}>
        Central dist · {hub ? "On" : "Off"}
      </Chip>}
    </div>
    <p>Choosing a hub switches on central distribution for resident goods and goods marked import only. Link the routes you run in game.
      Changing the hub leaves recorded links and ships in place.</p>
    <details>
      <summary className="cursor-pointer font-medium">{residentGoods.size} resident goods · all regions and tiers, including locked needs</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        {[...residentGoods].map(g => <span key={g} className="inline-flex items-center gap-1">
          <GoodIcon name={g} game="anno1800" />{g}</span>)}
      </div>
    </details>
    {hub && <>
      <div className="flex flex-wrap items-center gap-2">
        <Dropdown ariaLabel="Add distribution good" placeholder="Add another good…" value=""
          onChange={g => g && setDistribution(hub, [...extras, g])}
          options={optionalGoods.filter(g => !extras.includes(g)).map(value => ({ value, label: value }))} />
        {extras.map(g => <Button key={g} variant="outline" aria-label={"Remove " + g + " from distribution"}
          onClick={() => setDistribution(hub, extras.filter(x => x !== g))}>{g} ×</Button>)}
      </div>
      <p>Link deliveries from {hub} even at zero supply. Only incoming rates and local surplus cover demand.
        Check stored cargo separately in the trip preview.</p>
      <strong>{needs.length} shortages · {feeders.length} available feeder routes</strong>
      {!groups.length && <p>No outstanding shortages or unlinked surplus for these goods.</p>}
      {groups.map(({good,outgoing,incoming,demand,spare,available,gap}) =>
        <details key={good} className="border-t border-neutral-300 pt-2">
          <summary className="cursor-pointer">
            <GoodIcon name={good} game="anno1800" /> <strong>{good}</strong> · {rate(demand)} needed
            {available > 0 && ` · ${rate(available)} available at ${hub}`}
            {" · "}{rate(spare)} from potential feeders{gap > 1e-9 && <b> · {rate(gap)} uncovered</b>} t/min
          </summary>
          {!outgoing.length && !incoming.length && <p>No outstanding demand. Spare output stays at {hub}.</p>}
          {outgoing.map(s => <div className="flex flex-wrap items-center justify-between gap-2 py-1" key={s.to}>
            <span>{s.to === hub ? hub + " · local demand" : hub + " → " + s.to} · short {rate(s.gap)} t/min</span>
            {s.to === hub ? null : s.linked ? <strong>Linked · check incoming supply and caps</strong> :
              <Button variant="outline" aria-label={`Link ${good} from ${hub} to ${s.to}`}
                onClick={() => addIslandLink(good,hub,s.to)}>From {hub}</Button>}
          </div>)}
          {incoming.map(s => <div className="flex flex-wrap items-center justify-between gap-2 py-1" key={s.from}>
            <span>{s.from} → {hub} · {rate(s.tpm)} t/min spare</span>
            <Button variant="outline" aria-label={`Link ${good} from ${s.from} to ${hub}`}
              onClick={() => addIslandLink(good,s.from,hub,data.islandSetups[s.from]?.stocks?.[good] ? s.tpm : undefined)}>Link feeder</Button>
          </div>)}
        </details>)}
      {!!links.length && <details>
        <summary className="cursor-pointer font-medium">Recorded links · {links.length}</summary>
        {links.map(l => <div key={JSON.stringify([l.good,l.from,l.to])} className="flex flex-wrap items-center gap-2 py-1">
          {l.good} · {l.from} → {l.to} · {rate(ledgers[l.to]?.find(r => r.name === l.good)?.imp?.find(i => i.from === l.from)?.tpm ?? 0)} t/min
          <Button variant="outline" onClick={() => removeIslandLink(l.good,l.from,l.to)}>Unlink</Button>
        </div>)}
      </details>}
    </>}
  </section>;
}
