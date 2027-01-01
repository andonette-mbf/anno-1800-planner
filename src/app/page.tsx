import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/AppShell";
import { AppProviders } from "@/lib/store";

export default function Home() {
  return (
    <AppProviders>
      <AppShell />
      <footer className="wrap py-4"><Button variant="ghost" asChild><Link href="/ports">Anno 1800 · Port map and journey times</Link></Button></footer>
    </AppProviders>
  );
}
