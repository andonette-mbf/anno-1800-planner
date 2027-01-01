import { useCompanion } from "@/lib/store";
import { useEffect, useState } from "react";
import { islandTools, usePlannerMenus, type Jump } from "./PlannerMenu";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";

export function GoTo({pages,pick,manage}:{
  pages:[Jump["view"],string][];
  pick:(jump:Jump)=>void;
  manage:(page:"saves"|"backups")=>void;
}) {
  const {data}=useCompanion();
  const {menus,islands,anno}=usePlannerMenus();
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    function shortcut(e:KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="k" && !e.altKey) {
        e.preventDefault();
        setOpen(v=>!v);
      }
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="outline" title="Find a screen (Ctrl or ⌘ K)" aria-label="Go to">Go to ▾</Button></PopoverTrigger>
    <PopoverContent align="start" collisionPadding={10} className="w-[min(24rem,92vw)] p-0" onCloseAutoFocus={e=>e.preventDefault()}>
      <Command label="Planner shortcuts">
        <CommandInput placeholder="Find a screen, island, ship or cargo…" aria-label="Find a screen" />
        <CommandList className="max-h-[min(60vh,26rem)]">
          <CommandEmpty>No matches. Try an island or a good.</CommandEmpty>
          {pages.map(([view,title])=><CommandGroup key={view} heading={title}>
            {menus[view].flatMap(({items})=>items).filter(({target})=>
              typeof target==="string" || (!target.island && !target.collection)
            ).map(({name,target,hint})=><CommandItem key={name} value={title+" · "+name} keywords={[hint??""]}
              onSelect={()=>{
                setOpen(false);
                if(typeof target==="string") manage(target); else pick(target);
              }}>{name}</CommandItem>)}
          </CommandGroup>)}
          {!!data.ships.length && <CommandGroup heading="Ships">
            {data.ships.map(({name,type},idx)=><CommandItem key={idx} value={"Ship · "+name} keywords={[type??""]}
              onSelect={()=>{setOpen(false);pick({view:"ships",panel:"fleet",ship:{idx,name}});}}>Edit {name}</CommandItem>)}
          </CommandGroup>}
          {islands.map(name=><CommandGroup key={"island-"+name} heading={name}>
            <CommandItem value={name} onSelect={()=>{
              setOpen(false);
              pick({view:"islands",island:{name}});
            }}>View {name}</CommandItem>
            {islandTools(name,anno).map(tool=><CommandItem key={tool.name} value={name+" · "+tool.name}
              keywords={[tool.hint??""]} onSelect={()=>{
                setOpen(false);
                if(typeof tool.target!=="string") pick(tool.target);
              }}>{name+" · "+tool.name}</CommandItem>)}
          </CommandGroup>)}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
