import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "./card";

// Shadcnblocks Admin Kit 2.5.0, developers/overview and recent-activity.
// AppShell supplies the outer p-4 sm:p-6 once, including on nested screens.
export function PageStack({className,...props}:ComponentProps<"div">) {
  return <div data-slot="page-stack" className={cn("flex min-w-0 flex-col gap-5",className)} {...props}/>;
}

export function PageTitle(props:ComponentProps<"h2">) {
  return <h2 {...props} data-slot="page-title" className={cn("text-2xl font-bold",props.className)}/>;
}

export function PageHeader({title,description,actions}:{
  title:ReactNode; description?:ReactNode; actions?:ReactNode;
}) {
  return <header data-slot="page-header" className="flex flex-wrap items-center justify-between gap-2">
    <div className="min-w-0">
      <PageTitle>{title}</PageTitle>
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
  </header>;
}

export function PageColumns({children,aside}:{children:ReactNode;aside:ReactNode}) {
  return <div className="flex flex-col gap-4 lg:flex-row lg:gap-8">
    <div className="flex min-w-0 flex-col gap-4 lg:basis-2/3">{children}</div>
    <aside className="flex min-w-0 flex-col gap-5 lg:flex-1">{aside}</aside>
  </div>;
}

export function PageSection({title,action,children}:{
  title:ReactNode; action?:ReactNode; children:ReactNode;
}) {
  return <Card className="flex min-w-0 flex-col gap-4 rounded-none border-none bg-transparent shadow-none">
    <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-0">
      <CardTitle role="heading" aria-level={3} className="text-xl font-semibold">{title}</CardTitle>
      {action}
    </CardHeader>
    <CardContent className="p-0">{children}</CardContent>
  </Card>;
}

// Keep native disclosure state for deep links, browser find and lazy panels.
export function Disclosure({className,...props}:ComponentProps<"details">) {
  return <details data-slot="disclosure" className={cn("min-w-0 text-sm",className)} {...props}/>;
}
export function DisclosureTitle({className,...props}:ComponentProps<"summary">) {
  return <summary data-slot="disclosure-title" className={cn("cursor-pointer py-2 font-medium",className)} {...props}/>;
}

const panelLayout = "card min-w-0 p-4 sm:p-6";

export function DisclosurePanel({className,...props}:ComponentProps<"details">) {
  return <Disclosure className={cn(panelLayout,className)} {...props}/>;
}

export function Panel({className,...props}:ComponentProps<typeof Card>) {
  return <Card data-slot="panel" className={cn(panelLayout,className)} {...props}/>;
}

// A menu destination always displays its content. Only embedded copies fold.
export function ScreenPanel({page,summary,children,id,onToggle,open,className}:{
  page:boolean; summary:ReactNode;
} & ComponentProps<"details">) {
  if (page) return <Panel id={id} className="text-sm">{children}</Panel>;
  return <DisclosurePanel id={id} className={className} open={open} onToggle={onToggle}>
    <DisclosureTitle>{summary}</DisclosureTitle>
    {children}
  </DisclosurePanel>;
}

// A compact section inside an existing panel. Titles stay stable as the
// summary changes, and the native disclosure supports keyboard navigation.
export function SectionDisclosure({title,summary,children,...props}:Omit<ComponentProps<"details">,"title"> & {
  title:ReactNode; summary?:ReactNode;
}) {
  return <Disclosure {...props}>
    <DisclosureTitle className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <strong className="text-base text-foreground">{title}</strong>
      {summary && <span className="text-muted-foreground">{summary}</span>}
    </DisclosureTitle>
    <div className="grid min-w-0 gap-4 py-3">{children}</div>
  </Disclosure>;
}

export function FieldGroup({title,hint,children}:{title:ReactNode;hint?:ReactNode;children:ReactNode}) {
  return <section className="grid min-w-0 content-start gap-3">
    <div>
      <strong className="text-sm">{title}</strong>
      {hint && <div className="text-sm text-muted-foreground">{hint}</div>}
    </div>
    {children}
  </section>;
}
