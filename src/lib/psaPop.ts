// PSA populations for owned slabs (collectibles-hq#136): the four settings fg-collect-core's daily
// job reads from the tracker. The backend validates the same ranges (cap 0-100, days 1-365).

export interface PSAPopRules {
  enabled: boolean; // PSA population API enabled
  daily_cap: number; // PSA calls a UTC day, slab intake's included; 0 stops the job
  stale_days: number; // a set's newest PSA population older than this: upload it
  fresh_days: number; // a card's PSA population newer than this needs no read
}

export const PSA_POP_DEFAULTS: PSAPopRules = { enabled: false, daily_cap: 40, stale_days: 14, fresh_days: 7 };

const clamp = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : dflt;
  return Math.min(hi, Math.max(lo, n));
};

/** The block with every value inside its range; the defaults when it's absent. */
export function clampPSAPop(p: Partial<PSAPopRules> | undefined | null): PSAPopRules {
  const d = PSA_POP_DEFAULTS;
  if (!p) return { ...d };
  return {
    enabled: typeof p.enabled === "boolean" ? p.enabled : d.enabled,
    daily_cap: clamp(p.daily_cap, 0, 100, d.daily_cap),
    stale_days: clamp(p.stale_days, 1, 365, d.stale_days),
    fresh_days: clamp(p.fresh_days, 1, 365, d.fresh_days),
  };
}
