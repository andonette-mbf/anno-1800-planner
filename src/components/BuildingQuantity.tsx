import { Label } from "./ui/label";
import { Input } from "./ui/input";

export function validQuantity(value: string) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

export function BuildingQuantity({ island, value, change, submit }: {
  island: string;
  value: string;
  change: (value: string) => void;
  submit: () => void;
}) {
  return <Label className="inline-flex shrink-0 items-center gap-1 text-sm">
    Qty
    <Input type="number" min={1} step={1} inputMode="numeric" className="w-18! flex-none! px-2"
      aria-label={`Building quantity on ${island}`} aria-invalid={!validQuantity(value)}
      value={value} onFocus={e => e.currentTarget.select()}
      onChange={e => change(e.target.value)}
      onKeyDown={e => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (validQuantity(value)) submit();
        }
      }} />
  </Label>;
}
