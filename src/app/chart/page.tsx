import Link from "next/link";
import { AppProviders } from "@/lib/store";
import { SeedChart } from "@/components/SeedChart";
import { Button } from "@/components/ui/button";

export default function ChartPage() {
  return <main className="wrap">
    <Button asChild variant="outline"><Link href="/">← Planner</Link></Button>
    <AppProviders><SeedChart/></AppProviders>
  </main>;
}
