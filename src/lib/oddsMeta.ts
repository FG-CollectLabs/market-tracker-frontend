// "read 2 min ago · engine v0.7.6 · measured Dec 23, 14:05": when the tracker
// last read a copy's pre-grade, the centering engine behind it and when its
// outlines were measured or corrected (collectibles-hq#76, R8). Empty parts
// are left out; "" when there's nothing to say.

export function agoText(iso: string, now: number): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function oddsMetaText(o: { read_at?: string; engine_version?: string; measured_at?: string } | null | undefined, now = Date.now()): string {
  if (!o) return "";
  const parts: string[] = [];
  if (o.read_at && !Number.isNaN(Date.parse(o.read_at))) parts.push(`read ${agoText(o.read_at, now)}`);
  if (o.engine_version) parts.push(`engine ${o.engine_version}`);
  if (o.measured_at && !Number.isNaN(Date.parse(o.measured_at))) {
    parts.push(`measured ${new Date(o.measured_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`);
  }
  return parts.join(" · ");
}
