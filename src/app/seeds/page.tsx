import Link from "next/link";
import { CapitalSeeds } from "@/components/CapitalSeeds";
import { PageHeader, PageStack } from "@/components/ui/PageLayout";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Anno 1800 · Compare map seeds" };

export default function SeedsPage() {
  return (
    <div className="wrap">
      <main>
        <PageStack>
          <PageHeader title="Compare map seeds" actions={
            <Button asChild variant="outline"><Link href="/">← Anno 1800 planner</Link></Button>
          }/>
          <CapitalSeeds />
        </PageStack>
      </main>
    </div>
  );
}
