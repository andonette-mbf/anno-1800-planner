import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useMemo, useState } from "react";
import { fmt } from "@/lib/data";
import { houseAddition, upgradeSource } from "@/lib/houseAddition";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

type Props = { island: string; tiers: { tid: string; lbl: string }[] };

export function AddHouses({ island, tiers }: Props) {
  const { data, game, saveId } = useCompanion();
  const [open, setOpen] = useState(false);
  const setup = data.islandSetups[island];
  const pop = data.islandPop[island] || {};
  if (!tiers.length || (game !== "anno1800" && game !== "anno117")) return null;
  const ordinary = tiers.filter(t => setup?.houses?.[t.tid]);
  const estimates = tiers.filter(t => pop[t.tid] && setup?.estimatedPop?.[t.tid] === pop[t.tid]);
  return <>
    <Disclosure className="purposePlan houseAddition" onToggle={e => setOpen(e.currentTarget.open)}>
      <DisclosureTitle><strong>Add houses</strong><span>{game === "anno1800" ? "Build or upgrade residences" : "Estimate residents as they move in"}</span></DisclosureTitle>
      {open && <AdditionForm key={JSON.stringify([game,saveId,island])} island={island} tiers={tiers} />}
    </Disclosure>
    {game === "anno1800" && !!ordinary.length && <p className="text-sm" role="status">
      Ordinary houses · {ordinary.map(t => t.lbl + " " + setup.houses![t.tid]).join(" · ")}
    </p>}
    {!!estimates.length && <p className="muted text-xs">Planned population · {estimates.map(t =>
      `${fmt(pop[t.tid],0)} ${t.lbl}`).join(" · ")}. {game === "anno1800" && "Estimated residents update as supplies change. House counts stay fixed."}</p>}
  </>;
}

function AdditionForm({ island, tiers }: Props) {
  const { data, game, addHouses } = useCompanion();
  const setup = data.islandSetups[island];
  const pop = data.islandPop[island] || {};
  const [selected, select] = useState("");
  const [amount, setAmount] = useState("");
  const [base, setBase] = useState("");
  const [average, setAverage] = useState("");
  const tier = tiers.find(t => t.tid === selected) || (game === "anno1800" ? tiers[0] : tiers.find(t => pop[t.tid])) || tiers[0];
  const id = tier.tid;
  const source = upgradeSource(data, game, island, id);
  const insufficient = source && +amount > source.available;
  const known = setup?.houses?.[id];
  const mixed = !!setup?.quarters?.[id];
  const starting = base !== "" ? +base : undefined;
  const override = average !== "" ? +average : undefined;
  const preview = useMemo(() => houseAddition(data,game,island,id,+amount,starting,override),
    [data,game,island,id,amount,starting,override]);
  const needsBase = mixed && !known && starting == null;
  const ready = preview && (preview.increase > 0 || (game === "anno1800" && preview.previous === 0)) && !needsBase;
  const apply = () => {
    if (!ready) return;
    addHouses(island,id,+amount,starting,override);
    setAmount(""); setBase(""); setAverage("");
    if (source) select("");
  };
  return <section>
    <div className="portRow">
      <Dropdown ariaLabel={`Residence tier on ${island}`} value={id}
        options={tiers.map(t => ({ value:t.tid,label:t.lbl }))}
        onChange={v => { select(v); setBase(""); setAverage(""); }} />
      <Label>{source ? "Houses to upgrade" : "New houses"}
        <Input className="w-24" type="number" min={1} step={1} placeholder="+10"
          aria-label={`New houses on ${island}`} value={amount} onChange={e => setAmount(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); apply(); } }} />
      </Label>
      {(mixed || !!pop[id]) && (!known || game === "anno117") && <Label>Existing houses
        <Input className="w-24" type="number" min={0} step={1}
          aria-label={`Existing houses on ${island}`} value={base} onChange={e=>setBase(e.target.value)}
          placeholder={known ? String(known) : preview?.inferred && !mixed ? "≈ " + preview.previous : "Total"} />
      </Label>}
      <Label>Residents per house
        <Input className="w-24" type="number" min={0} step="any" value={average}
          aria-label={`Average per house on ${island}`} onChange={e=>setAverage(e.target.value)}
          placeholder={preview ? "≈ " + fmt(preview.perHouse,2) : "Auto"} />
      </Label>
      <Button variant="primary" disabled={!ready} onClick={apply}>{source ? "Upgrade houses" : "Add houses"}</Button>
    </div>
    {source && <p aria-live="polite">
      {source.label} → {tier.lbl} · {source.available} ordinary houses available.
      {!!source.quarters && " Hacienda quarters stay separate."}
      {ready && <> {source.available} → {source.available - Number(amount)} houses · {source.residents} → {preview.state.islandPop[island][source.tier] || 0} {source.label}.</>}
    </p>}
    {insufficient && <p role="alert">Only {source.available} ordinary houses can be upgraded. Add or correct the {source.label} house count first.</p>}
    {mixed && <p>Enter ordinary houses only. Hacienda quarters stay separate.{needsBase && " Enter the existing ordinary house count, even if zero."}</p>}
    {amount && !preview && !insufficient && <p role="alert">Use whole house counts, with at least one new house. Leave the average blank or use a positive number.</p>}
    {ready && <p aria-live="polite">
      {source && tier.lbl + " · "}{preview.inferred ? "Estimated starting count · " : ""}{preview.previous} → {preview.total} houses · {fmt(preview.perHouse,2)} per new house.
      {" "}<strong>About +{preview.increase} {tier.lbl} · {preview.residents} total</strong>
    </p>}
    {preview && override === undefined && <>
      {!!preview.assumed.length && <p>Assumes access to {preview.assumed.join(", ")}.</p>}
      {!!preview.missing.length && <p>Limited or unrecorded supply · {preview.missing.join(", ")}.</p>}
      {!preview.increase && <p>Enter an average if you expect more residents than the recorded supply supports.</p>}
    </>}
    {preview?.carried && <p>Supply is unrecorded or insufficient. The estimate keeps the previous residents in the upgraded houses.</p>}
    <p>Leave the average blank to estimate occupancy. Edit house totals separately for corrections.</p>
  </section>;
}
