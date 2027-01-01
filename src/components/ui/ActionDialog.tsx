"use client";

import { useState } from "react";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog";
import { Input } from "./input";
import { Label } from "./label";
import { Dropdown } from "./Dropdown";

type Action = {
  title: string;
  action: string;
  field?: string;
  initial?: string;
  minutes?: boolean;
  regions?: {key:string;label:string}[];
  submit: (value:string, region:string) => void;
};

// Keep the action scoped to its editor. Navigating away cancels the draft.
export function useActionDialog() {
  const [request,ask] = useState<Action>();
  const dialog = request && <ActionForm {...request} close={()=>ask(undefined)}/>;
  return { ask, dialog };
}

function ActionForm({title,action,field,initial,minutes,regions,submit,close}:Action & {close:()=>void}) {
  const [value,setValue] = useState(initial ?? "");
  const [region,choose] = useState("");
  const valid = !field || (minutes ? Number.isFinite(Number(value)) && Number(value)>0 : !!value.trim());
  return <Dialog open onOpenChange={open=>{if (!open) close();}}>
    <DialogContent aria-describedby={undefined} className="box-border max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle className="m-0 pr-6 [overflow-wrap:anywhere]">{title}</DialogTitle></DialogHeader>
      <form className="grid min-w-0 gap-4" onSubmit={event=>{
        event.preventDefault();
        if (!valid) return;
        close();
        submit(value.trim(),region);
      }}>
        {field && <Label className="grid gap-2">{field}
          <Input type={minutes ? "number" : "text"} step={minutes ? "any" : undefined}
            value={value} onChange={e=>setValue(e.target.value)} onFocus={e=>e.target.select()}/>
        </Label>}
        {regions && <Dropdown ariaLabel="Island region" value={region} onChange={choose}
          options={[{value:"",label:"No region"},...regions.filter(r=>r.key!=="none").map(r=>({value:r.key,label:r.label}))]}/>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid}>{action}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
