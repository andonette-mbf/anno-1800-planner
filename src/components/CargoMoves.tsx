import { useState } from "react";
import { cargoBoard, cargoOrders, moveRoutes, moveSlot, type Position } from "@/lib/cargoMoves";
import type { LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Dropdown } from "./ui/Dropdown";

type Ledgers=Record<string,LedgerRow[]>;
export function CargoMoves({ledgers}:{ledgers:Ledgers}) {
  const {data}=useCompanion();
  const [open,show]=useState(false);
  const [choice,select]=useState("");
  const lanes=new Map(moveRoutes(data).map(s=>[JSON.stringify([s.from,s.to]),[s.from!,s.to!]]));
  const key=lanes.has(choice)?choice:[...lanes.keys()][0];
  if (!key) return null;
  const [from,to]=lanes.get(key)!;
  return <Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild><Button variant="outline">Move individual goods</Button></DialogTrigger>
    <DialogContent className="box-border max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
      <DialogTitle>Move individual goods</DialogTitle>
      <DialogDescription>Drag a good to a slot or click the good and then the slot. Drop onto another good to swap them. Reserves travel with the goods.</DialogDescription>
      {lanes.size===1 ? <strong>{from} → {to}</strong> :
        <Dropdown ariaLabel="Collection direction" value={key} onChange={select}
          options={[...lanes].map(([value,names])=>({value,label:names.join(" → ")}))}/>}
      {open && <Manifest key={JSON.stringify([key,data.ships,data.goodsPlans,data.islandSetups[from]?.keepLocal])}
        board={cargoBoard(data,ledgers,from,to)} close={()=>show(false)}/>}
    </DialogContent>
  </Dialog>;
}

function Manifest({board,close}:{board:ReturnType<typeof cargoBoard>;close:()=>void}) {
  const {data,queueFleet,setIslandSetup}=useCompanion();
  const [rows,setRows]=useState(board.rows);
  const [selected,pick]=useState<Position>();
  const [over,hover]=useState("");
  const {ships,from}=board;
  const plan=cargoOrders(board,rows);
  const local=data.islandSetups[from]?.keepLocal ?? [];
  const dirty=rows!==board.rows && !!(plan.error || plan.tasks?.length);
  function place(pos:Position) {
    if (selected) {setRows(moveSlot(rows,selected,pos));pick(undefined);}
    else if (rows[pos[0]][pos[1]]) pick(pos);
    hover("");
  }
  function tile(i:number,j:number) {
    const parcel=rows[i][j];
    const id=i+"-"+j;
    const tag=(!i ? "Unassigned" : ships[i-1].name+" slot "+(j+1));
    return <Button variant={parcel?"outline":"dashed"} key={id} disabled={parcel?.fixed}
      className={"min-h-14 w-full gap-2 text-left aria-pressed:ring-2 aria-pressed:ring-primary "+(over===id?"bg-accent ring-2 ring-primary ":"")+(parcel?"cursor-grab":"")}
      aria-label={tag+" · "+(parcel?.good ?? "Empty")} aria-pressed={selected?.join("-")===id}
      draggable={!!parcel && !parcel.fixed} onDragStart={e=>{
        pick([i,j]);e.dataTransfer.setData("text/plain",id);e.dataTransfer.effectAllowed="move";
      }} onDragEnd={()=>{pick(undefined);hover("");}}
      onDragOver={e=>{if(selected){e.preventDefault();hover(id);e.dataTransfer.dropEffect="move";}}}
      onDragLeave={()=>hover("")} onDrop={e=>{e.preventDefault();if(selected)place([i,j]);}}
      onClick={()=>place([i,j])}>
      {parcel ? <><span className="pointer-events-none"><GoodIcon name={parcel.good} size={26}/></span>
        <span className="pointer-events-none">{parcel.good}<small className="block">Keep {parcel.keep} t{parcel.fixed?" · Pinned":""}</small></span></> : "＋ Slot "+(j+1)}
    </Button>;
  }
  function policy(good:string,keep:boolean) {
    setIslandSetup(from,{keepLocal:keep?[...local,good]:local.filter(n=>n!==good)});
  }
  return <>
    <div>
      <strong>Available to collect</strong>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {rows[0].map((p,j)=>p && <div key={j} className="text-center">
          {tile(0,j)}
          {p.origin ? <small>Needs a ship</small> : !dirty && <Button variant="ghost" onClick={()=>policy(p.good,true)}>Keep local</Button>}
        </div>)}
      </div>
      {!dirty && local.map(g=><Button key={g} variant="ghost" onClick={()=>policy(g,false)}>Allow {g} pickups</Button>)}
    </div>
    <div className="grid gap-2">
      {ships.map((ship,i)=>{
        const first=rows[i+1].find(p=>p);
        return <div key={ship.name} className="grid items-center gap-2 border-t border-border pt-2 sm:grid-cols-[11rem_1fr]">
          <div className="text-sm"><b>{ship.name}</b>
            {ship.returnCargo && <div>{ship.returnCargo.join(" + ")} outbound · fixed</div>}
            <div>{ship.collection?.trader ?? first?.trader ?? "Idle · "+ship.type}</div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{rows[i+1].map((_,j)=>tile(i+1,j))}</div>
        </div>;
      })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span role="status">{plan.error || (plan.tasks?.length ? plan.tasks.length+" ship changes · tick off in Shipping Optimiser" : "Choose a good to move.")}</span>
      <Button variant="ghost" onClick={()=>{setRows(board.rows);pick(undefined);}}>Reset moves</Button>
      <Button variant="primary" disabled={!plan.tasks?.length} onClick={()=>{if(plan.tasks?.length){queueFleet(plan.tasks);close();}}}>Create checklist</Button>
    </div>
  </>;
}
