import { SectionDisclosure, FieldGroup } from "./ui/PageLayout";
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
  const [contractsOpen, showContracts] = useState(false);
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
    return <Label className="flex items-center gap-2">
      <Checkbox checked={!!items[index]?.done} aria-label={`${label} on ${island}`}
        onCheckedChange={v => {
          if (index < 0) addIslandCheck(island, name);
          else toggleIslandCheck(island, index, v === true);
          if (name === harbour && v === true) showContracts(true);
        }} />
      {label}
    </Label>;
  };
  const good = (text: string) => goods.find(n => n.toLowerCase() === text.trim().toLowerCase());
  const giveName = good(give), takeName = good(take);
  const valid = giveName && takeName && giveName !== takeName &&
    Number(out) > 0 && Number(incoming) > 0 && Number.isFinite(+out) && Number.isFinite(+incoming);
  const strategy = open && contractsOpen && docklandsPlan(ledger, setup, Object.values(buildSteps(data, "anno1800")[island] || {}));
  const want = strategy && strategy.imports.find(i => i.good === takeName);
  const spare = strategy && strategy.exports.find(i => i.good === giveName);
  const price = valid && want && want.tons ? Math.ceil(want.tons * +out / +incoming) : 0;
  const live = dock && !!setup.minutes;
  const status = [
    connected ? `${nw ? "Station" : "Pier"} connected` : setup.planPier ? `${nw ? "Station" : "Pier"} planned` : "",
    dock ? (setup.full ? "Full Docklands" : "Docklands") : setup.planFull ? "Docklands planned" : "",
    deals.length ? `${live ? deals.filter(c => c.active).length : 0}/${deals.length} active` : "",
  ].filter(Boolean).join(" · ");
  // Keep the complete catalogue available after the relevant local goods.
  function choices(rows: {good:string; tpm:number; tons?:number}[], label:string) {
    const first = rows.filter(r=>goods.includes(r.good));
    return [
      ...first.map(r=>({value:r.good, hint:label + " · " + (r.tons ? r.tons+" t/visit" : fmt(r.tpm)+" t/min")})),
      ...goods.filter(g=>!first.some(r=>r.good===g))
    ];
  }
  return (
    <SectionDisclosure className="portPlan" title="Island role & infrastructure"
      summary={[setup.role && profiles[setup.role],status].filter(Boolean).join(" · ")}
      onToggle={e => setOpen(e.currentTarget.open)}>
      {open && <>
        <div className="grid gap-4 md:grid-cols-2">
          <FieldGroup title="Built here" hint="Recorded facilities affect this island’s supply and workforce.">
            {facility(commuteName(data.islandRegions[island]), `${link} built`)}
            {facility(harbour, "Docklands built")}
            {dock && <Label className="flex items-center gap-2"><Checkbox checked={!!setup.full} onCheckedChange={v => patch({ full: v === true })} />Fully developed</Label>}
          </FieldGroup>
          <FieldGroup title="Long-term plan" hint="Changing goals leaves existing buildings and residents in place.">
            <Dropdown ariaLabel={`Role of ${island}`} value={setup.role || ""}
              options={[{ value: "", label: "Custom" }, ...roles]}
              onChange={value => patch(value
                ? { role: value as Role, planPier: true, planFull: value !== "workforce" }
                : { role: undefined })} />
            <div className="flex flex-wrap gap-4">
              <Label className="flex items-center gap-2"><Checkbox checked={!!setup.planPier} onCheckedChange={v => patch({ planPier: v === true })} />{link}</Label>
              <Label className="flex items-center gap-2"><Checkbox checked={!!setup.planFull} onCheckedChange={v => patch({ planFull: v === true })} />Full Docklands</Label>
            </div>
            {setup.role === "industry" && hasResidents && <span className="surplus-warn">Residents still need supplies until you move them.</span>}
          </FieldGroup>
        </div>
          {connected && pool && <>
            <FieldGroup title={`Shared workforce · ${pool.members.join(", ")}`}
              hint="Enter local workers minus jobs before commuting. Leave unknown balances blank.">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {pool.totals.map(({ tier, net, entered }) => (
                <Label key={tier} className="grid min-w-0 gap-1">{tier}
                  <Input type="number" placeholder="±" aria-label={`${island} local ${tier} balance`}
                    key={setup.balances?.[tier] ?? "empty"} defaultValue={setup.balances?.[tier] ?? ""}
                    onBlur={e => {
                      const n = e.currentTarget.valueAsNumber;
                      patch({ balances: { ...setup.balances, [tier]: Number.isSafeInteger(n) ? n : undefined } });
                    }}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  <small>{entered === pool.members.length ? `Pool ${net > 0 ? "+" : ""}${net}` : `${entered}/${pool.members.length} recorded`}</small>
                </Label>
              ))}
            </div>
            </FieldGroup>
          </>}
        <SectionDisclosure title="Docklands contracts" className="border-t border-(color:--line)"
          open={contractsOpen} onToggle={e=>showContracts(e.currentTarget.open)}
          summary={!dock ? (deals.length ? "Harbour inactive" : "Plan ahead") :
            !setup.minutes ? "Set visit time" : `${setup.minutes} min per visit`}>
          {contractsOpen && strategy && <>
            <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
              <Label className="grid gap-1">Minutes per visit
                <Input type="number" min={0} step="any" aria-label={`Minutes per visit at ${island}`} value={setup.minutes ?? ""}
                  onChange={e => {
                    const minutes = e.currentTarget.valueAsNumber;
                    patch({ minutes: minutes > 0 && Number.isFinite(minutes) ? minutes : undefined });
                  }} />
              </Label>
              <Label className="grid gap-1">Progress
                <Input aria-label={`Docklands progress at ${island}`} placeholder="Next unlock or notes"
                  value={setup.progress || ""} onChange={e => patch({ progress: e.target.value })} />
              </Label>
            </div>
            {!live && <div className="text-muted-foreground">{!dock ? "Record Docklands as built" : "Enter minutes per visit"}{!dock && !setup.minutes && " and enter minutes per visit"} to activate contracts.</div>}
          {deals.map((deal, i) => {
            const row = ledger.find(r => r.name === deal.give);
            return (
              <div className="flex flex-wrap items-center gap-3 border-b border-(color:--line) pb-3" key={i}>
                <Label className="flex items-center gap-2"><Checkbox checked={deal.active} disabled={!live && !deal.active}
                  aria-label={`Activate ${deal.take} contract at ${island}`}
                  onCheckedChange={v => patch({ deals: deals.map((c, j) => i === j ? { ...c, active: v === true } : c) })} />
                  {deal.giveTons} t {deal.give} → {deal.takeTons} t {deal.take}
                </Label>
                <span className="ml-auto text-muted-foreground">{!deal.active ? "Planned" : !live ? "Paused" :
                  `−${fmt(deal.giveTons / setup.minutes!)} / +${fmt(deal.takeTons / setup.minutes!)} t/min`}</span>
                <Button variant="ghost" aria-label={`Remove ${deal.take} contract`}
                  onClick={() => patch({ deals: deals.filter((_, j) => j !== i) })}>✕</Button>
                {live && deal.active && row && row.net < -1e-9 &&
                  <small className="surplus-warn">Short of {deal.give}. Import assumes the full exchange.</small>}
              </div>
            );
          })}
            <FieldGroup title="New contract" hint="Choose goods and enter tonnes per visit. The lists show local surpluses and shortages first.">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] gap-2">
                  <Label className="grid min-w-0 gap-1">Export
                    <Suggest options={choices(strategy.exports,"Available")} placeholder="Choose good" aria-label="Export good" value={give}
                      onChange={e=>setGive(e.target.value)} onPick={g=>{setGive(g);setOut("");}} />
                  </Label>
                  <Label className="grid gap-1">Tonnes<Input type="number" aria-label="Tonnes exported" min={0} value={out} onChange={e=>setOut(e.target.value)} /></Label>
                  {spare && <small className="col-span-2">Available · {spare.tons ? spare.tons+" t/visit" : fmt(spare.tpm)+" t/min"}</small>}
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] gap-2">
                  <Label className="grid min-w-0 gap-1">Import
                    <Suggest options={choices(strategy.imports,"Shortage")} placeholder="Choose good" aria-label="Import good" value={take}
                      onChange={e=>setTake(e.target.value)} onPick={g=>{
                        setTake(g);
                        setIncoming(String(strategy.imports.find(r=>r.good===g)?.tons ?? ""));
                      }} />
                  </Label>
                  <Label className="grid gap-1">Tonnes<Input type="number" aria-label="Tonnes imported" min={0} value={incoming} onChange={e=>setIncoming(e.target.value)} /></Label>
                  {want && <small className="col-span-2">Shortage · {want.tons ? want.tons+" t/visit" : fmt(want.tpm)+" t/min"}</small>}
                </div>
              </div>
              {giveName && giveName===takeName && <span className="surplus-warn">Choose different goods to import and export.</span>}
            {price > 0 && want && <div className="flex flex-wrap items-center gap-2">Covering {want.good} needs {price} t of {giveName} per visit.
              {spare && spare.tons && spare.tons >= price
                ? (Number(out)!==price || Number(incoming)!==want.tons) && <Button variant="outline" onClick={() => { setOut(String(price)); setIncoming(String(want.tons)); }}>Size to shortage</Button>
                : <span className="surplus-warn"> Insufficient local surplus.</span>}</div>}
            <Button variant="outline" className="justify-self-start" disabled={!valid} onClick={() => {
              if (!valid || !giveName || !takeName) return;
              patch({ deals: [...deals, { give: giveName, giveTons: +out, take: takeName, takeTons: +incoming, active: false }] });
              setGive(""); setTake(""); setOut(""); setIncoming("");
            }}>Add contract</Button>
            </FieldGroup>
          </>}
        </SectionDisclosure>
      </>}
    </SectionDisclosure>
  );
}
