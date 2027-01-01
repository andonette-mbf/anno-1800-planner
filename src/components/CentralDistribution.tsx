import { Panel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { Chip } from "./ui/Chip";
import { centralHub, configuredHub, destination, optionalGoods, residentGoods, usePoolFor } from "@/lib/distribution";
import { shareableRate } from "@/lib/surplus";
import { fmt } from "@/lib/data";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { GoodIcon } from "./GoodIcon";

const rate = (n: number) => n > 1e-9 && n < 0.001 ? "<0.001" : fmt(n, 3);

export function DistributionSwitch() {
  const {data, setDistribution} = useCompanion();
  const selected = configuredHub(data);
  const hub = centralHub(data);
  const extras = selected ? data.islandSetups[selected].distribution!.extras : [];
  if (data.islands.length < 2) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <strong>Default hub</strong>
      <Dropdown ariaLabel="Central distribution island" value={selected ?? ""} placeholder="Choose hub…"
        onChange={name => setDistribution(name, extras)}
        options={data.islands.map(value => ({ value, label: value }))} />
      {selected && <Chip on={!!hub} onClick={() => setDistribution(selected,extras,!hub)}>
        Central distribution · {hub ? "On" : "Off"}
      </Chip>}
      <span className="muted">{hub ? "Choose goods and record shipments in Distribution." : "Turn on central distribution to plan shipments."}</span>
    </div>
  );
}

function HubDelivery({hub:main}: {hub:string}) {
  const {data,makeOn} = useCompanion();
  const [good,setGood] = useState("");
  const [to,setTo] = useState("");
  const goods = [...residentGoods,...optionalGoods.filter(g => destination(data,g))].sort();
  const hub = destination(data,good) ?? main;
  const linked = data.islandLinks.some(l => !l.make && l.good === good && l.from === hub && l.to === to);
  const replaces = data.islandTrade?.[to]?.includes(good) ||
    data.islandLinks.some(l => l.make && l.to === to && l.good === good);
  return <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-3">
    <b>From {hub}</b>
    <Dropdown ariaLabel="Goods from hub" placeholder="Choose cargo…" value={good} onChange={setGood}
      options={goods.map(value => ({value,label:value}))} />
    <Dropdown ariaLabel="Hub delivery destination" placeholder="Choose destination…" value={to} onChange={setTo}
      options={data.islands.filter(n => n !== hub).map(value => ({value,label:value}))} />
    <Button variant="outline" disabled={!goods.includes(good) || !data.islands.includes(to) || to===hub || linked}
      onClick={() => makeOn(good,hub,to)}>{linked ? "Shipment recorded" : replaces ? `Switch supplier to ${hub}` : "Record shipment"}</Button>
  </div>;
}

export function CentralDistribution({ ledgers, suggestions, manual = true }: {
  manual?: boolean;
  ledgers: Record<string, LedgerRow[]>;
  suggestions: TradeSuggestion[];
}) {
  const { data, setDistribution, addIslandLink, removeIslandLink, makeOn } = useCompanion();
  const hub = centralHub(data);
  const extras = hub ? data.islandSetups[hub].distribution!.extras : [];
  const selective = !!hub && !!data.islandSetups[hub].distribution?.selective;
  const included = (g: string) => !!destination(data,g);
  const feeders = suggestions.filter(s => s.to === destination(data,s.good));
  const needs = data.islands.flatMap(to => (ledgers[to] ?? [])
    .filter(r => usePoolFor(data,to,r.name) && r.net < -1e-9 && !r.traded)
    .map(r => ({ to, good: r.name, gap: -r.net, linked: r.imp?.some(i => i.from === destination(data,r.name)) })));
  const held = data.islands.flatMap(n=>(ledgers[n] ?? []).filter(r=>r.net>1e-9 && destination(data,r.name)===n).map(r=>r.name));
  const groups = [...new Set([...needs.map(n => n.good), ...feeders.map(f => f.good), ...held])].map(good => {
    const hub = destination(data,good)!;
    const outgoing = needs.filter(n => n.good === good);
    const incoming = feeders.filter(f => f.good === good).sort((a,b) => b.tpm - a.tpm);
    const demand = outgoing.reduce((sum,n) => sum + n.gap,0);
    const spare = incoming.reduce((sum,f) => sum + f.tpm,0);
    const row = hub ? ledgers[hub]?.find(r => r.name === good) : undefined;
    const available = hub && row ? shareableRate(data, hub, row) : 0;
    return { good, hub, outgoing, incoming, demand, spare, available, gap: Math.max(0,demand - spare - available) };
  }).sort((a,b) => b.gap - a.gap || b.demand - a.demand || a.good.localeCompare(b.good));
  const links = data.islandLinks.filter(l => !l.make && included(l.good) && (l.from === destination(data,l.good) || l.to === destination(data,l.good)));
  return <Panel className="shipPlanner grid gap-3 text-sm">
    <p>Open a good to see which islands can send it and which need it. Record the shipments you run in the game.
      If you already entered the cargo in Trade &amp; Ships, it counts here too.</p>
    <Disclosure>
      <DisclosureTitle className="cursor-pointer font-medium">{residentGoods.size} resident goods · all regions and tiers, including locked needs</DisclosureTitle>
      <div className="mt-2 flex flex-wrap gap-2">
        {[...residentGoods].map(g => <span key={g} className="inline-flex items-center gap-1">
          <GoodIcon name={g} game="anno1800" />{g}</span>)}
      </div>
    </Disclosure>
    {hub && <>
      <div className="flex flex-wrap items-center gap-2">
        <Chip on={!selective} onClick={() => setDistribution(hub,extras,true,!selective)}>All surplus</Chip>
        {selective ? <>
        <span>Resident goods, import-only goods and selected extras</span>
        <Dropdown ariaLabel="Add distribution good" placeholder="Add another good…" value=""
          onChange={g => g && setDistribution(hub, [...extras, g])}
          options={optionalGoods.filter(g => !extras.includes(g)).map(value => ({ value, label: value }))} />
        {extras.map(g => <Button key={g} variant="outline" aria-label={"Remove " + g + " from distribution"}
          onClick={() => setDistribution(hub, extras.filter(x => x !== g))}>{g} ×</Button>)}
        </> : <span>Includes raw materials and construction goods</span>}
      </div>
      {manual && <HubDelivery key={hub} hub={hub} />}
      {data.islandLinks.filter(l => l.make && l.from === destination(data,l.good)).map(l =>
        <div key={JSON.stringify([l.good,l.to])} className="flex flex-wrap items-center gap-2">
          <span>{l.good} for {l.to} currently requires production at {l.from}.</span>
          <Button variant="outline" aria-label={`Transfer ${l.good} through ${l.from} to ${l.to}`}
            onClick={() => makeOn(l.good,l.from,l.to)}>Switch to transfer</Button>
        </div>)}
      <p>You can record a shipment from a hub before it has any goods to send. It covers shortages only when goods are available.</p>
      <strong>{needs.length} shortages · {feeders.length} suggested feeder shipments</strong>
      {!groups.length && <p>No shortages or spare goods to ship.</p>}
      {groups.map(({good,hub,outgoing,incoming,demand,spare,available,gap}) =>
        <Disclosure key={good} className="border-t border-neutral-300 pt-2">
          <DisclosureTitle className="cursor-pointer">
            <GoodIcon name={good} game="anno1800" /> <strong>{good} · {hub}</strong>{demand > 0 && ` · ${rate(demand)} t/min needed`}
            {available > 0 && ` · ${rate(available)} t/min available at ${hub}`}
            {spare > 0 && ` · ${rate(spare)} t/min other islands can send to ${hub}`}
            {gap > 1e-9 && <b> · {rate(gap)} t/min still needed</b>}
          </DisclosureTitle>
          {!outgoing.length && !incoming.length && <p>No outstanding demand. Spare output stays at {hub}.</p>}
          {outgoing.map(s => <div className="flex flex-wrap items-center justify-between gap-2 py-1" key={s.to}>
            <span>{s.to === hub ? hub + " · local demand" : hub + " → " + s.to} · short {rate(s.gap)} t/min</span>
            {s.to === hub ? null : s.linked ? <strong>Shipment recorded · check supply and route limits</strong> :
              <Button variant="outline" aria-label={`Record shipment of ${good} from ${hub} to ${s.to}`}
                onClick={() => addIslandLink(good,hub,s.to)}>Record shipment to {s.to}</Button>}
          </div>)}
          {incoming.map(s => <div className="flex flex-wrap items-center justify-between gap-2 py-1" key={s.from}>
            <span>{s.from} → {hub} · {rate(s.tpm)} t/min spare</span>
            <Button variant="outline" aria-label={`Record shipment of ${good} from ${s.from} to ${hub}`}
              onClick={() => addIslandLink(good,s.from,hub,data.islandSetups[s.from]?.stocks?.[good] ? s.tpm : undefined)}>Record shipment to {hub}</Button>
          </div>)}
        </Disclosure>)}
      {!!links.length && <Disclosure>
        <DisclosureTitle className="cursor-pointer font-medium">Recorded shipments · {links.length}</DisclosureTitle>
        {links.map(l => <div key={JSON.stringify([l.good,l.from,l.to])} className="flex flex-wrap items-center gap-2 py-1">
          {l.good} · {l.from} → {l.to} · {rate(ledgers[l.to]?.find(r => r.name === l.good)?.imp?.find(i => i.from === l.from)?.tpm ?? 0)} t/min
          <Button variant="outline" onClick={() => removeIslandLink(l.good,l.from,l.to)}>Remove shipment</Button>
        </div>)}
      </Disclosure>}
    </>}
  </Panel>;
}
