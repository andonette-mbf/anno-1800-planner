import { useState } from "react";
import { fmt } from "@/lib/data";
import { buildSteps } from "@/lib/autotasks";
import { docklandsPlan, commuteName, commuterPool, commutes, harbour, pier, profiles, running, type Role } from "@/lib/islandSetup";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Suggest } from "./ui/Suggest";

export function IslandSetupPanel({ island, goods, ledger }: {
  island: string;
  goods: string[];
  ledger: LedgerRow[];
}) {
  const { data, setIslandSetup, toggleIslandCheck, addIslandCheck } = useCompanion();
  const [open, setOpen] = useState(false);
  const [give, setGive] = useState("");
  const [take, setTake] = useState("");
  const [out, setOut] = useState("");
  const [incoming, setIncoming] = useState("");
  const setup = data.islandSetups?.[island] || {};
  const patch = (values: Parameters<typeof setIslandSetup>[1]) => setIslandSetup(island, values);
  const items = data.islandChecks[island] || [];
  const dock = running(items, harbour);
  const connected = commutes(items);
  // Build 212: the New World commutes by a station on an Airship Platform.
  const nw = data.islandRegions[island] === "nw";
  const link = nw ? "Commuter station" : "Commuter pier";
  const deals = setup.deals || [];
  const roles = Object.entries(profiles).map(([value, label]) => ({ value, label }));
  const pool = open ? commuterPool(data, data.islandRegions[island]) : null;
  const hasResidents = Object.values(data.islandPop[island] || {}).some(v => v > 0);
  const facility = (name: string, label: string) => {
    const index = items.findIndex(c => c.t.trim().toLowerCase() === name.toLowerCase());
    return <Label>
      <Checkbox checked={!!items[index]?.done} aria-label={`${label} on ${island}`}
        onCheckedChange={v => index < 0 ? addIslandCheck(island, name) : toggleIslandCheck(island, index, v === true)} />
      {label}
    </Label>;
  };
  const good = (text: string) => goods.find(n => n.toLowerCase() === text.trim().toLowerCase());
  const giveName = good(give), takeName = good(take);
  const valid = giveName && takeName && giveName !== takeName &&
    Number(out) > 0 && Number(incoming) > 0 && Number.isFinite(+out) && Number.isFinite(+incoming);
  const strategy = open && docklandsPlan(ledger, setup, Object.values(buildSteps(data, "anno1800")[island] || {}));
  const want = strategy && strategy.imports.find(i => i.good === takeName);
  const spare = strategy && strategy.exports.find(i => i.good === giveName);
  const price = valid && want && want.tons ? Math.ceil(want.tons * +out / +incoming) : 0;
  const live = dock && !!setup.minutes;
  const status = [
    connected ? `${nw ? "Station" : "Pier"} connected` : setup.planPier ? `${nw ? "Station" : "Pier"} planned` : "",
    dock ? (setup.full ? "Full Docklands" : "Docklands") : setup.planFull ? "Docklands planned" : "",
    deals.length ? `${live ? deals.filter(c => c.active).length : 0}/${deals.length} active` : "",
  ].filter(Boolean).join(" · ");
  return (
    <details className="portPlan" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <strong>{setup.role ? profiles[setup.role] : "Island role & infrastructure"}</strong>
        <span>{status}</span>
      </summary>
      {open && <>
        <section>
          <div className="portRow">
            <strong>Long-term plan</strong>
            <Dropdown ariaLabel={`Role of ${island}`} value={setup.role || ""}
              options={[{ value: "", label: "Custom" }, ...roles]}
              onChange={value => patch(value
                ? { role: value as Role, planPier: true, planFull: value !== "workforce" }
                : { role: undefined })} />
            <Label><Checkbox checked={!!setup.planPier} onCheckedChange={v => patch({ planPier: v === true })} />{link}</Label>
            <Label><Checkbox checked={!!setup.planFull} onCheckedChange={v => patch({ planFull: v === true })} />Full Docklands</Label>
          </div>
          <p>Goals only. Housing and production follow your actual residents and buildings.</p>
          {setup.role === "industry" && hasResidents && <p className="surplus-warn">Residents are still recorded here. Their needs count until you move them.</p>}
        </section>
        <section>
          <div className="portRow"><strong>Built here</strong>
            {facility(commuteName(data.islandRegions[island]), `${link} built`)}
            {facility(harbour, "Docklands built")}
            {dock && <Label><Checkbox checked={!!setup.full} onCheckedChange={v => patch({ full: v === true })} />Fully developed</Label>}
          </div>
          {connected && pool && <>
            <p>Connected in this region · {pool.members.join(", ")}</p>
            <p>Enter this island’s workforce surplus or deficit (available minus jobs) before commuting. Leave unknown values blank.</p>
            <div className="portBalances">
              {pool.totals.map(({ tier, net, entered }) => (
                <label key={tier}>{tier}
                  <Input type="number" placeholder="±" aria-label={`${island} local ${tier} balance`}
                    key={setup.balances?.[tier] ?? "empty"} defaultValue={setup.balances?.[tier] ?? ""}
                    onBlur={e => {
                      const n = e.currentTarget.valueAsNumber;
                      patch({ balances: { ...setup.balances, [tier]: Number.isSafeInteger(n) ? n : undefined } });
                    }}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  <small>{entered === pool.members.length ? `Pool ${net > 0 ? "+" : ""}${net}` : `${entered}/${pool.members.length} recorded`}</small>
                </label>
              ))}
            </div>
          </>}
        </section>
        <section>
          <div className="portRow"><strong>Docklands · {island}</strong>
            <label>Minutes per visit <Input className="visitTime" type="number" min={0} step="any"
              aria-label={`Minutes per visit at ${island}`} value={setup.minutes ?? ""}
              onChange={e => {
                const minutes = e.currentTarget.valueAsNumber;
                patch({ minutes: minutes > 0 && Number.isFinite(minutes) ? minutes : undefined });
              }} /></label>
          </div>
          <Input aria-label={`Docklands progress at ${island}`} placeholder="Progress or next unlock…"
            value={setup.progress || ""} onChange={e => patch({ progress: e.target.value })} />
          <p>Enter tonnes exchanged per visit from your game. Only active contracts at this harbour affect the ledger.</p>
          {deals.map((deal, i) => {
            const row = ledger.find(r => r.name === deal.give);
            return (
              <div className="portDeal" key={i}>
                <Label><Checkbox checked={deal.active} disabled={!live && !deal.active}
                  aria-label={`Activate ${deal.take} contract at ${island}`}
                  onCheckedChange={v => patch({ deals: deals.map((c, j) => i === j ? { ...c, active: v === true } : c) })} />
                  {deal.giveTons} t {deal.give} → {deal.takeTons} t {deal.take}
                </Label>
                <span>{!deal.active ? "Planned" : !live ? "Paused" :
                  `−${fmt(deal.giveTons / setup.minutes!)} / +${fmt(deal.takeTons / setup.minutes!)} t/min`}</span>
                <Button variant="ghost" aria-label={`Remove ${deal.take} contract`}
                  onClick={() => patch({ deals: deals.filter((_, j) => j !== i) })}>✕</Button>
                {live && deal.active && row && row.net < -1e-9 &&
                  <small className="surplus-warn">Short of {deal.give}. Import assumes the full exchange.</small>}
              </div>
            );
          })}
          {strategy && strategy.imports.length > 0 && <>
            <strong>Docklands strategy</strong>
            <p>Cover resident needs and import-only goods first. Check unlocks and exchange rates in game.
              {!setup.minutes && " Enter minutes per visit to size each exchange."}</p>
            <div className="portRow">Import
              {strategy.imports.map(i => <Button key={i.good} variant="outline" onClick={() => {
                setTake(i.good); setIncoming(String(i.tons ?? "")); setOut("");
              }}>{i.good} · {i.tons ? i.tons + " t/visit" : fmt(i.tpm) + " t/min"}</Button>)}
            </div>
            <div className="portRow">Available to export
              {strategy.exports.map(i => <Button key={i.good} variant="outline" onClick={() => {
                setGive(i.good); setOut("");
              }}>{i.good} · up to {i.tons ? i.tons + " t/visit" : fmt(i.tpm) + " t/min"}</Button>)}
              {!strategy.exports.length && <span>No spare local output. Increase production or supply by ship.</span>}
            </div>
            {price > 0 && want && <p>At this ratio, covering {want.good} needs {price} t of {giveName} per visit.
              {spare && spare.tons && spare.tons >= price
                ? <Button variant="ghost" onClick={() => { setOut(String(price)); setIncoming(String(want.tons)); }}>Size to shortage</Button>
                : <span className="surplus-warn"> Insufficient local surplus.</span>}</p>}
          </>}
          <div className="portForm">
            <Suggest options={goods} placeholder="Export good" aria-label="Export good" value={give} onChange={e => setGive(e.target.value)} />
            <Input type="number" placeholder="t" aria-label="Tonnes exported" min={0} value={out} onChange={e => setOut(e.target.value)} />
            <Suggest options={goods} placeholder="Import good" aria-label="Import good" value={take} onChange={e => setTake(e.target.value)} />
            <Input type="number" placeholder="t" aria-label="Tonnes imported" min={0} value={incoming} onChange={e => setIncoming(e.target.value)} />
            <Button variant="outline" disabled={!valid} onClick={() => {
              if (!valid || !giveName || !takeName) return;
              patch({ deals: [...deals, { give: giveName, giveTons: +out, take: takeName, takeTons: +incoming, active: false }] });
              setGive(""); setTake(""); setOut(""); setIncoming("");
            }}>Add contract</Button>
          </div>
          {!live && deals.length > 0 && <p>Tick Docklands built and enter minutes per visit to activate contracts.</p>}
        </section>
      </>}
    </details>
  );
}
