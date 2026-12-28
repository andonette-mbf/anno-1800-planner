import { CapitalSeeds } from "@/components/CapitalSeeds";

export const metadata = { title: "Anno 1800 · Compare map seeds" };

export default function SeedsPage() {
  return (
    <main className="wrap" style={{ maxWidth: 980 }}>
      <a href="/">← Anno 1800 planner</a>
      <CapitalSeeds />
    </main>
  );
}
