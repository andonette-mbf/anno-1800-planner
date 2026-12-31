"use client";

import React from "react";
import { fmt } from "@/lib/data";
import { datasetFor } from "@/lib/dataset";
import { buildingName, type CalcState } from "@/lib/engine";
import { resourceBuild, resourceSources } from "@/lib/resourceBuild";
import { Button } from "../ui/button";
import { Dropdown } from "../ui/Dropdown";
import { Segmented } from "../ui/Segmented";
import { GoodIcon } from "../GoodIcon";

export function useResourceBuild(st: CalcState) {
  const [enabled, setEnabled] = React.useState(false);
  const [pick, setPick] = React.useState("");
  const [extra, setExtra] = React.useState<string[]>([]);
  // A new selection or save should start with its own fastest source.
  const selection = JSON.stringify([st.game, st.mode, Object.keys(st.sel).sort()]);
  const [previous, setPrevious] = React.useState(selection);
  if (previous !== selection) {
    setPrevious(selection);
    choose("");
  }
  const sources = st.tab === "whole" ? resourceSources(st) : [];
  const source = sources.find(s => s.id === pick) ?? sources[0];
  const preview = enabled && source ? resourceBuild(st, source, extra) : null;
  function choose(id: string) {
    setPick(id);
    setExtra([]);
  }
  return { sources, preview, choose, setEnabled, setExtra, extra };
}

export function ResourceControls({ st, controls, apply }: {
  st: CalcState;
  controls: ReturnType<typeof useResourceBuild>;
  apply: (sel: CalcState["sel"]) => void;
}) {
  const { sources, preview, choose, setEnabled, setExtra, extra } = controls;
  if (!sources.length) return null;
  const D = datasetFor(st);
  const source = preview?.source;
  const name = source && D.goods[source.id].name;
  return <>
    <div className="calcFilter">
      <Segmented aria-label="Optimisation" value={preview ? "resource" : "targets"}
        options={[{ value: "targets", label: "Meet targets" }, { value: "resource", label: "Resource-led" }]}
        onPick={mode => { setEnabled(mode === "resource"); choose(""); }} />
      {source && <Dropdown ariaLabel="Resource building" value={source.id} onChange={choose}
        options={sources.map(s => ({ value: s.id,
          label: `1× ${buildingName(st, s.id)} · ${fmt(s.rate)} t/min` }))} />}
    </div>
    {preview && source && <>
      <div className="planAdvice" aria-live="polite">
        <strong>{name} · {fmt(source.rate - preview.spare)} of {fmt(source.rate)} t/min used</strong>
        <span>{preview.mix[0].count < 1
          ? "One building cannot supply every line at full speed. Each runs at the same reduced rate."
          : "Each line gets one factory first. Spare supply goes to additional whole factories."}</span>
        {preview.mix.map(c => <div key={c.id} className="flex flex-wrap items-center gap-2">
          <GoodIcon game={D.game} name={c.name} />
          <b>{c.count < 1 ? `1× at ${fmt(c.count * 100, 1)}%` : `${c.count}×`} {buildingName(st, c.id)}</b>
          <span>{fmt(c.count * c.cost)} t/min {name} → {fmt(c.count * c.rate)} t/min {c.name}</span>
          {extra.includes(c.id) && !st.sel[c.id]?.val && <Button variant="ghost"
            aria-label={`Remove ${c.name}`} onClick={() => setExtra(extra.filter(id => id !== c.id))}>×</Button>}
        </div>)}
        {preview.spare > 1e-8 && <span>{fmt(preview.spare)} t/min available for another line.</span>}
        {!!preview.unchanged.length && <span>Other targets stay unchanged — {preview.unchanged.map(id => D.goods[id].name).join(", ")}.</span>}
      </div>
      <div className="calcFilter">
        {!!preview.choices.length && <Dropdown ariaLabel="Share resource with" value="" hints
          placeholder={`Share ${name} with…`} onChange={id => setExtra([...extra, id])}
          options={preview.choices.map(c => ({ value: c.id, label: `${c.name} · ${fmt(c.cost)} t/min`,
            title: `Per ${buildingName(st, c.id)} at full speed` }))} />}
        <Button variant="outline" onClick={() => {
          apply(preview.sel);
          setEnabled(false);
          choose("");
        }}>Use as targets</Button>
      </div>
    </>}
  </>;
}
