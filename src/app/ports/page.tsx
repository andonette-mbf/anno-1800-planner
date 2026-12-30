import { PortMap } from "@/components/PortMap";
import { AppProviders } from "@/lib/store";

export const metadata = { title: "Anno 1800 · Port map and journey times" };

export default function PortsPage() {
  return <AppProviders>
    <main className="wrap" style={{ maxWidth: 980 }}>
      <a href="/">← Anno 1800 planner</a>
      <h1>Port map and journey times</h1>
      <PortMap />
    </main>
  </AppProviders>;
}
