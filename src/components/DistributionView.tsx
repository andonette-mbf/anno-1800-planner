"use client";
import { screenTitles } from "./screenTitles";

import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "./ui/table";
import { prefersLocal } from "@/lib/localSupply";
import { usePlannerMenus, type Screen, type Target } from "./PlannerMenu";
import { Fa, faChevronRight, faClockRotateLeft, faPlus, faTriangleExclamation } from "@/lib/fa";
import { Panel, ScreenPanel, Disclosure, DisclosureTitle, PageColumns, PageHeader, PageSection, PageStack } from "./ui/PageLayout";
import { ItemButton, ItemGroup } from "./ui/item";
import { pendingJourneys } from "./JourneyPrompt";
import { Button } from "./ui/button";
import { ProductionOrders } from "./ProductionOrders";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { centralHub, destination, distributes, exportSpare, usePoolFor } from "@/lib/distribution";
import { pooledConstruction } from "@/lib/productionPlan";
import { localSurplus, shareableRate } from "@/lib/surplus";
import { useCompanion } from "@/lib/store";
import { CentralDistribution, DistributionSwitch } from "./CentralDistribution";
import { HubAssignments } from "./HubAssignments";
import { DistributionStrategy } from "./DistributionStrategy";
import type { RouteBoard } from "@/lib/routes";
import { TraderStops } from "./TraderStops";
import { RecordedShipments } from "./RecordedShipments";
import type { RouteVisit } from "@/lib/supplyAlerts";
import { QuickShipment } from "./QuickShipment";
import { GoodIcon } from "./GoodIcon";
import type { Ledgers, TradeIdea } from "./trackerShared";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Segmented } from "./ui/Segmented";

const rate = (value: number) => value > 0 && value < 0.001 ? "<0.001" : fmt(value,3);
type Filter = "all" | "spare" | "short" | "custom";

export function DistributionView({ screen, selectDestination, ledgers, full, suggestions, working, board, review }: {
  screen?:Screen | ""; selectDestination?:(target:Target)=>void;
  review?: (leg:RouteVisit)=>void;
  ledgers: Ledgers; full: Ledgers; suggestions: TradeIdea[]; working: string; board: RouteBoard;
}) {
  const { data, setIslandSetup } = useCompanion();
  const hub = centralHub(data);
  const [choice, select] = useState(working);
  const [query, search] = useState("");
  const [filter, show] = useState<Filter>("all");
  const island = data.islands.includes(choice) ? choice : data.islands.find(n => n !== hub) ?? data.islands[0];
  const setup = data.islandSetups[island];
  const planned = pooledConstruction(data,"anno1800")?.get(island);
  const staffed = new Map((full[island] ?? []).map(r => [r.name,r]));
  const choices = (ledgers[island] ?? []).filter(row =>
    hub && distributes(data,hub,row.name) && !row.traded &&
    (localSurplus(row) > 1e-9 || row.net < -1e-9)
  ).sort((a,b) => a.name.localeCompare(b.name));
  const matches = choices.filter(({name:g,net}) => {
    if (!g.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (filter === "spare") return net > 0;
    if (filter === "short") return net < 0;
    if (filter === "custom") return net < 0 ? setup?.noPool?.includes(g) :
      setup?.keepLocal?.includes(g) || setup?.stocks?.[g]?.policy;
    return true;
  });
  function change(good: string, key: "keepLocal" | "noPool", on: boolean) {
    const previous = setup?.[key] ?? [];
    const stock = setup?.stocks?.[good];
    const share = key === "keepLocal" && on && stock?.policy && stock.policy !== "share";
    setIslandSetup(island, {
      [key]: on ? previous.filter(g => g !== good) : [...previous, good],
      ...(share && { stocks: { ...setup.stocks, [good]: { ...stock, policy: "share" } } }),
    });
  }
  const showPanel = (id:Screen) => screen===undefined || screen===id;
  if (screen==="" && selectDestination && data.islands.length>1)
    return <DistributionHome select={selectDestination} board={board} hub={hub}
      waiting={pendingJourneys(board,ledgers).length}/>;
  return <PageStack className="overview">
    {screen && selectDestination ? <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="ghost" onClick={()=>selectDestination({view:"distribution"})}>← Distribution overview</Button>
      {screen==="send" && <Button variant="outline" onClick={()=>selectDestination({view:"distribution",anchor:"recorded"})}>Recorded shipments</Button>}
      {(["recorded","traders"].includes(screen) || screen==="deliveries" && hub) &&
        <Button variant="primary" onClick={()=>selectDestination({view:"distribution",anchor:"send"})}>Record a shipment</Button>}
    </div>
    <PageHeader title={screenTitles[screen]} description={screen==="hubs" && hub ? "Default hub · "+hub : undefined}/>
    </> : <PageHeader title="Distribution"/>}
    {data.islands.length < 2 ? <p>Add at least two islands to record a shipment. {selectDestination && <Button variant="outline" onClick={()=>selectDestination({view:"islands",addIsland:true})}>Add an island</Button>}</p> : <>
      {showPanel("hubs") && <ScreenPanel page={!!screen} id="goto-hubs"
        summary={<>Hubs by region and goods{hub && " · Default "+hub}</>}>
        <div className="mt-3"><DistributionSwitch /></div>
        {hub && <HubAssignments hub={hub}/>}
      </ScreenPanel>}
      {showPanel("recorded") && <RecordedShipments page={!!screen} ledgers={ledgers} board={board} review={review} />}
      {showPanel("send") && <Panel id="goto-send" className="grid gap-4">
        {!screen && <h3>Record a shipment</h3>}
        <p>Use this for a route you run in game. Saving it updates your fleet and both islands’ goods.</p>
        <QuickShipment review={review} key={JSON.stringify([island,hub])} from={island} hub={hub} ledgers={ledgers} selectFrom={select} />
      </Panel>}
      {showPanel("traders") && <TraderStops page={!!screen} board={board} ledgers={ledgers} suggestions={suggestions}/>}
      {showPanel("orders") && (hub ? <ProductionOrders page={!!screen}/> : screen && <p>Choose a distribution hub to plan production for other islands.</p>)}
      {showPanel("strategy") && <DistributionStrategy page={!!screen} board={board} ledgers={ledgers} suggestions={suggestions}/>}
      {showPanel("deliveries") && <ScreenPanel page={!!screen} id="goto-deliveries"
        summary={<>Delivery suggestions</>}>
        {!hub ? <p>Choose a hub to plan deliveries between islands.</p> : <>
          {screen && <Label className="mt-3 flex items-center gap-2">Departure island
            <Dropdown ariaLabel="Departure island" value={island} onChange={select}
              options={data.islands.map(value=>({value,label:value}))} />
          </Label>}
          <h3>Suggestions for {island}</h3>
          <p>Change the departure island above to see another island. These checkboxes only control suggestions. Use Record a shipment to assign cargo.</p>
          <Disclosure className="my-2">
            <DisclosureTitle className="cursor-pointer">Filter island goods</DisclosureTitle>
            <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="search" aria-label="Search island goods" placeholder="Find a good…" className="min-w-32 flex-1"
              value={query} onChange={e => search(e.target.value)} />
            <Segmented value={filter} onPick={show} aria-label="Filter island goods" options={[
              {value:"all",label:"All"},{value:"spare",label:"Exports"},{value:"short",label:"Imports"},{value:"custom",label:"Custom"}
            ]} />
            </div>
          </Disclosure>
          <div className="my-3 max-h-[55vh] overflow-auto rounded-md border border-border">
            <Table className="w-full text-left text-sm tabular-nums [&_th]:static! [&_td]:whitespace-normal! [&_th]:text-center! [&_td]:text-center! [&_td:first-child]:text-left! [&_th:first-child]:text-left!" aria-label={island+" goods"}>
              <TableHeader className="sticky top-0 z-10 bg-background">
                <TableRow><TableHead className="p-2">Good · {matches.length}</TableHead>
                  <TableHead className="p-2">Allow suggestions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {matches.map(row => {
                  const g = row.name;
                  const exporting = row.net > 0;
                  const port = destination(data,g);
                  const spare = localSurplus(row);
                  const available = shareableRate(data,island,row);
                  const pooled = exporting ? 0 : planned?.get(g) ?? 0;
                  const gap = Math.max(0,-(staffed.get(g)?.net ?? 0) - pooled);
                  const shared = exportSpare(data,island,g);
                  const policy = setup?.stocks?.[g]?.policy;
                  return <TableRow key={g} className="border-t border-border">
                    <TableCell className="p-2">
                      <div className="flex items-center gap-2"><GoodIcon name={g} game="anno1800" size={22} /><b>{g}</b></div>
                      <div className="text-xs text-muted-foreground">
                        {exporting ? `+${rate(spare)} spare` : `${rate(-row.net)} short`} t/min
                        {exporting && shared && available < spare-1e-9 && ` · ${rate(available)} available after stock rules`}
                        {!!row?.exp?.length && " · Ships to "+row.exp.map(x=>x.to).join(", ")}
                        {!!row?.imp?.length && " · From "+row.imp.map(x=>x.from).join(", ")}
                      </div>
                      {!exporting && prefersLocal(data,island,row) && <small>Plan locally · Choose Import only in Island purpose to request deliveries.</small>}
                      {pooled > 0 && <div className="text-xs font-medium">Plan to ship {rate(pooled)} t/min{gap > 1e-9 && ` · ${rate(gap)} still needed`}</div>}
                      {exporting && policy && policy !== "share" && <small>Enabling export replaces the current stock policy.</small>}
                    </TableCell>
                    <TableCell className="p-2">
                      <Label className="inline-flex cursor-pointer items-center gap-2">
                        <Checkbox checked={exporting ? shared : usePoolFor(data,island,g)}
                          aria-label={exporting ? `Export surplus ${g} from ${island}` : `Allow deliveries of ${g} to ${island}`}
                          onCheckedChange={on => change(g,exporting ? "keepLocal" : "noPool",on === true)} />
                        {port===island ? (exporting ? "Supply other islands" : "Accept incoming surplus") :
                          exporting ? `Allow exports to ${port}` : `Allow deliveries from ${port}`}
                      </Label>
                    </TableCell>
                  </TableRow>;
                })}
                {!matches.length && <TableRow><TableCell colSpan={2} className="p-3">{choices.length ? "No goods match this filter." :
                  `${island} has no local surplus or uncovered shortages for these goods.`}</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
          <p>Rates reflect current staffing. Construction plans assume full staffing and include inputs for proposed buildings.</p>
          <h3>Shipments without a ship</h3>
          <CentralDistribution key={hub} ledgers={ledgers} suggestions={suggestions} manual={false} />
        </>}
      </ScreenPanel>}
      {selectDestination && !hub && (screen==="deliveries" || screen==="orders") &&
        <div><Button variant="outline" onClick={()=>selectDestination({view:"distribution",anchor:"hubs"})}>Choose a hub</Button></div>}
    </>}
  </PageStack>;
}

function DistributionHome({select,board,hub,waiting}:{
  select:(target:Target)=>void; board:RouteBoard; hub?:string|null; waiting:number;
}) {
  const {menus,islands}=usePlannerMenus();
  const tools = menus.distribution.flatMap(group=>group.items).filter(({target})=>
    typeof target!=="string" && target.anchor && target.anchor!=="send" && target.anchor!=="recorded");
  const routes = board.legs.map(leg=>({leg,issue:leg.notes.find(n=>!n.idea)}))
    .sort((a,b)=>Number(!!b.issue)-Number(!!a.issue));
  const preview = routes.slice(0,5);
  const open = (anchor:string)=>select({view:"distribution",anchor});
  return <PageStack>
    <PageHeader title="Distribution"
      description={<>{hub ? "Default hub · "+hub : "No default hub"} · {islands.length} islands</>}
      actions={<Button variant="primary" onClick={()=>open("send")}><Fa icon={faPlus} className="mr-2"/>Record a shipment</Button>}/>
    <PageColumns aside={<>
      <PageSection title="Shipments">
        <ItemGroup>
          <ItemButton size="sm" onClick={()=>open("recorded")}>
            <span className="text-base">Recorded shipments</span><Fa icon={faChevronRight}/>
          </ItemButton>
          <ItemButton size="sm" onClick={()=>select({view:"ships",anchor:"journeys",panel:"routes"})}>
            <span className="flex flex-1 flex-col gap-1">
              <span className="text-base">Journey times</span>
              {waiting>0 && <span className="text-muted-foreground"><Fa icon={faClockRotateLeft} className="mr-2"/>
                {waiting} {waiting===1?"route needs":"routes need"} a round trip time</span>}
            </span>
            <Fa icon={faChevronRight}/>
          </ItemButton>
        </ItemGroup>
      </PageSection>
      <PageSection title="Supply planning">
        <ItemGroup>
          {tools.map(({name,target})=><ItemButton key={name} size="sm" onClick={()=>select(target)}>
            <span className="text-base">{name}</span><Fa icon={faChevronRight}/>
          </ItemButton>)}
        </ItemGroup>
      </PageSection>
    </>}>
      <PageSection title="Trade routes"
        action={<Button variant="ghost" onClick={()=>select({view:"ships",panel:"routes"})}>
          {routes.length>preview.length ? `View all ${routes.length} routes` : "Route details"}<Fa className="ml-2" icon={faChevronRight}/>
        </Button>}>
        <ItemGroup>
          {preview.map(({leg:{from,to,goods,ships},issue})=>{
            const carriers = new Set([...ships.map(s=>s.name),...goods.flatMap(g=>g.ships)]);
            return <ItemButton size="sm" key={JSON.stringify([from,to])} onClick={()=>select({view:"ships",route:{from,to}})}>
                <span className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
                  <strong className="text-base">{from} → {to}</strong>
                  <span className="text-muted-foreground">{[...carriers].join(", ") || "Unassigned"}</span>
                </span>
                <span className="flex max-w-1/2 items-center gap-2">
                  {issue && <span className="text-destructive" title={issue.text}><Fa icon={faTriangleExclamation}/><span className="sr-only">{issue.text}</span></span>}
                  {goods.length>0 && <span className="flex min-w-0 items-center gap-2" title={goods.map(g=>g.good).join(", ")}>
                    <GoodIcon name={goods[0].good} size={24}/><span className="truncate">{goods[0].good}</span>
                    {goods.length>1 && <span>+{goods.length-1}</span>}
                  </span>}
                  <Fa icon={faChevronRight}/>
                </span>
            </ItemButton>;
          })}
          {!routes.length && <p className="text-muted-foreground">Record a shipment to see its route, ship and cargo here.</p>}
        </ItemGroup>
      </PageSection>
    </PageColumns>
  </PageStack>;
}
