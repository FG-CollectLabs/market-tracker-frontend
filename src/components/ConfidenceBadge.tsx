import type { Confidence } from "../lib/api";
import { confidenceBadge } from "../lib/dataChecks";

// High / Medium / Low with the reasons on hover. Nothing when the API sent none.
export default function ConfidenceBadge({ c }: { c?: Confidence | null }) {
  const b = confidenceBadge(c);
  if (!b) return null;
  return (
    <span title={b.title} className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${b.className}`}>
      {b.text}
    </span>
  );
}
