import { AppShell } from "@/components/AppShell";
import { AppProviders } from "@/lib/store";

export default function Home() {
  return (
    <AppProviders>
      <AppShell />
      <footer className="wrap py-4"><a href="/ports">Anno 1800 · Port map and journey times</a></footer>
    </AppProviders>
  );
}
