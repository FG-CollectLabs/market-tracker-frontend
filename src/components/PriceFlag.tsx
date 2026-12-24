import type { MarketValue } from "../lib/api";
import { priceFlag } from "../lib/dataChecks";

// "suspect" or "estimate" next to a graded price that's left out of EV.
export default function PriceFlag({ mv }: { mv?: MarketValue | null }) {
  const f = priceFlag(mv);
  if (!f) return null;
  return (
    <span title={f.title} className={`ml-1 inline-block rounded border px-1 py-0.5 text-[10px] leading-none ${f.className}`}>
      {f.label}
    </span>
  );
}
