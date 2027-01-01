import { AppProviders } from "@/lib/store";
import Link from "next/link";
import { PortMap } from "@/components/PortMap";
import { PageHeader, PageStack } from "@/components/ui/PageLayout";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Anno 1800 · Port map and journey times" };

export default function PortsPage() {
  return (
    <div className="wrap">
      <main>
        <PageStack>
          <PageHeader title="Port map and journey times" actions={
            <Button asChild variant="outline"><Link href="/">← Anno 1800 planner</Link></Button>
          }/>
          <AppProviders><PortMap /></AppProviders>
        </PageStack>
      </main>
    </div>
  );
}
