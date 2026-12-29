// Saved Settings next to the code's defaults: every saved value that
// differs (grader tiers by name, every other number or switch, nested ones
// included). Read-only: nothing here changes a setting.

export interface SettingDiff {
  path: string; // e.g. graders.psa.tiers.Value Bulk, sell_fee_pct, auto_prep.low_pct
  label: string;
  saved: unknown;
  default: unknown;
}

type Obj = Record<string, unknown>;

const SKIP = new Set(["updated_at", "updated_by"]);
const TIER_FIELDS = ["fee_cents", "max_value_cents", "turnaround_days", "monthly_cap", "min_cards"];

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isLeaf = (v: unknown) => typeof v === "number" || typeof v === "boolean";
const labelOf = (path: string) => path.replace(/_/g, " ").replace(/\./g, " › ");

function tierLabel(t: Obj): string {
  const fee = typeof t.fee_cents === "number" ? `$${(t.fee_cents / 100).toFixed(2)}` : "?";
  const cap = typeof t.max_value_cents === "number" && t.max_value_cents > 0 ? `, cap $${(t.max_value_cents / 100).toFixed(0)}` : "";
  return `${String(t.name)} (${fee}${cap})`;
}

function diffGraders(saved: unknown, defs: unknown, out: SettingDiff[]) {
  const s = isObj(saved) ? saved : {};
  const d = isObj(defs) ? defs : {};
  for (const key of [...new Set([...Object.keys(s), ...Object.keys(d)])].sort()) {
    const sg = isObj(s[key]) ? (s[key] as Obj) : undefined;
    const dg = isObj(d[key]) ? (d[key] as Obj) : undefined;
    const base = `graders.${key}`;
    if (!sg || !dg) {
      out.push({ path: base, label: `${key.toUpperCase()} grader`, saved: sg ? "saved only" : "—", default: dg ? "default only" : "—" });
      continue;
    }
    if (sg.ship_cents !== dg.ship_cents) {
      out.push({ path: `${base}.ship_cents`, label: `${key.toUpperCase()} shipping (cents)`, saved: sg.ship_cents, default: dg.ship_cents });
    }
    if ((sg.return_ship_cents ?? 0) !== (dg.return_ship_cents ?? 0)) {
      out.push({ path: `${base}.return_ship_cents`, label: `${key.toUpperCase()} return shipping (cents)`, saved: sg.return_ship_cents ?? 0, default: dg.return_ship_cents ?? 0 });
    }
    const tiers = (g: Obj) => (Array.isArray(g.tiers) ? (g.tiers as unknown[]).filter(isObj) : []);
    const st = new Map(tiers(sg).map((t) => [String(t.name), t]));
    const dt = new Map(tiers(dg).map((t) => [String(t.name), t]));
    for (const [name, t] of st) {
      const other = dt.get(name);
      if (!other) {
        out.push({ path: `${base}.tiers.${name}`, label: `${key.toUpperCase()} tier ${name}`, saved: `saved only: ${tierLabel(t)}`, default: "—" });
        continue;
      }
      for (const f of TIER_FIELDS) {
        if ((t[f] ?? 0) !== (other[f] ?? 0)) {
          out.push({ path: `${base}.tiers.${name}.${f}`, label: `${key.toUpperCase()} ${name} ${f.replace(/_/g, " ")}`, saved: t[f], default: other[f] });
        }
      }
    }
    for (const [name, t] of dt) {
      if (!st.has(name)) {
        out.push({ path: `${base}.tiers.${name}`, label: `${key.toUpperCase()} tier ${name}`, saved: "—", default: `default only: ${tierLabel(t)}` });
      }
    }
  }
}

function walk(saved: unknown, defs: unknown, prefix: string, out: SettingDiff[]) {
  const s = isObj(saved) ? saved : {};
  const d = isObj(defs) ? defs : {};
  for (const key of [...new Set([...Object.keys(s), ...Object.keys(d)])].sort()) {
    if (!prefix && SKIP.has(key)) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (!prefix && key === "graders") {
      diffGraders(s[key], d[key], out);
      continue;
    }
    const sv = s[key], dv = d[key];
    if (isObj(sv) || isObj(dv)) {
      walk(sv, dv, path, out);
    } else if ((isLeaf(sv) || isLeaf(dv)) && sv !== dv) {
      out.push({ path, label: labelOf(path), saved: sv, default: dv });
    }
  }
}

export function settingsDiff(saved: Obj, defaults: Obj): SettingDiff[] {
  const out: SettingDiff[] = [];
  walk(saved, defaults, "", out);
  return out;
}
