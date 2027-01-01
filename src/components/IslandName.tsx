import { Button } from "./ui/button";

export function IslandName({ name, review }: { name: string; review?: (island: string) => void }) {
  if (!review) return <>{name}</>;
  return <Button type="button" className="underline underline-offset-4 hover:text-foreground"
    aria-label={`View island ${name}`} onClick={() => review(name)}>{name}</Button>;
}
