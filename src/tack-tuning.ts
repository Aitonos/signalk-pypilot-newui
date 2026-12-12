// Rev876 (Carlos 2026-12-09): "un historial de cambios y mejoras de cada
// virada, para ver si mejoramos o perdemos performance con los cambios ...
// así siempre podemos hacer roll back y aprender no solo de los aciertos,
// sino de los errores".
//
// 1. Every tack in the tack history carries the settings it was sailed with
//    (snapshot + a short id), so tacks can be grouped by configuration.
// 2. A change log of those settings (when, what, from, to, who).
// 3. A comparison of configurations by wind band (count, windward metres,
//    lowest speed, recovery), and the snapshot to roll back to.

import * as fs from "fs";
import * as crypto from "crypto";
import type { TackLogEntry } from "./tack-log";

/**
 * Rev879: version of the code that sails a tack (virtual tack, exit, anti-
 * header). Raise it ONLY when that code changes. It used to be the plugin
 * revision, so every release opened a new group and none ever had enough
 * tacks to compare.
 */
export const TACK_ALGO_VERSION = "1";
/** Under this many tacks a group says "few data". */
export const FEW_TACKS = 5;

/** The settings that change how a tack is sailed. */
export const TACK_TUNING_FIELDS = [
  // AUTOWIND on = our helpers; off = pypilot as it ships (Rev876)
  "autowindEnabled",
  "tackExitEnabled", "tackExitMode", "tackExitAwaDeg", "tackExitRecoverPct",
  "tackLeadDeg", "antiHeaderMode", "antiHeaderCriticalDeg", "antiHeaderKickDeg",
  // Rev880 (P1): turn by the apparent or by the true wind
  "tackTurnWind",
  // Rev905: soft start of the tack (src/vt-soft-start.ts)
  "tackSoftStart",
] as const;
export type TackTuningField = typeof TACK_TUNING_FIELDS[number];

/** Fields added after the first snapshots, with the value that sails a tack
 *  as before they existed. A snapshot leaves them out at that value, so the
 *  configuration id does not change; a restore puts that value back. */
export const TACK_FIELD_BASELINE: Partial<Record<TackTuningField, unknown>> = {
  tackTurnWind: "apparent",
  tackSoftStart: false,
};

export interface TackConfig {
  /** Plugin revision (for the record). */
  rev: string;
  /** Rev879: TACK_ALGO_VERSION. Older snapshots have none. */
  algo?: string;
  /** pypilot profile in use (gains). */
  profile: string | null;
  settings: Partial<Record<TackTuningField, unknown>>;
}

/** Short stable id of a configuration (same settings = same id). The plugin
 *  revision only counts in snapshots from before the algorithm version. */
export function configId(c: TackConfig): string {
  const keys = Object.keys(c.settings).sort();
  const s = keys.map((k) => [k, (c.settings as any)[k]]);
  const canon = JSON.stringify(c.algo != null ? { algo: c.algo, profile: c.profile, s } : { rev: c.rev, profile: c.profile, s });
  return crypto.createHash("sha1").update(canon).digest("hex").slice(0, 8);
}

export function snapshot(props: Record<string, unknown>, rev: string, profile: string | null): TackConfig {
  const settings: Partial<Record<TackTuningField, unknown>> = {};
  for (const f of TACK_TUNING_FIELDS) {
    if (props[f] === undefined) continue;
    if (f in TACK_FIELD_BASELINE && props[f] === TACK_FIELD_BASELINE[f]) continue;
    settings[f] = props[f];
  }
  return { rev, algo: TACK_ALGO_VERSION, profile, settings };
}

export interface TuningChange {
  ts: number;
  field: string;      // a TACK_TUNING_FIELDS entry, "algorithm", "revision" (before Rev879) or "profile"
  from: unknown;
  to: unknown;
  who: string | null;
}

/** <dataDir>/tack-tuning-changes.jsonl, kept 2 years. */
export class TuningLog {
  constructor(private file: string) {}

  add(c: TuningChange): void {
    try { fs.appendFileSync(this.file, JSON.stringify(c) + "\n"); } catch { /* not critical */ }
  }

  list(sinceMs = 0): TuningChange[] {
    let txt = "";
    try { txt = fs.readFileSync(this.file, "utf8"); } catch { return []; }
    const out: TuningChange[] = [];
    for (const line of txt.split("\n")) {
      if (!line.trim()) continue;
      try { const c = JSON.parse(line); if (c && typeof c.ts === "number" && c.ts >= sinceMs) out.push(c); } catch { /* skip */ }
    }
    return out;
  }
}

/** The changes between two settings snapshots (tack-related fields only). */
export function diffSettings(before: Record<string, unknown>, after: Record<string, unknown>): Array<{ field: TackTuningField; from: unknown; to: unknown }> {
  const out: Array<{ field: TackTuningField; from: unknown; to: unknown }> = [];
  for (const f of TACK_TUNING_FIELDS) {
    if (JSON.stringify(before[f]) !== JSON.stringify(after[f])) out.push({ field: f, from: before[f], to: after[f] });
  }
  return out;
}

export const WIND_BANDS = [
  { id: "<8", lo: 0, hi: 8 },
  { id: "8-12", lo: 8, hi: 12 },
  { id: "12-16", lo: 12, hi: 16 },
  { id: ">16", lo: 16, hi: Infinity },
] as const;

export interface BandStats {
  n: number;
  /** Under FEW_TACKS: not enough to draw a conclusion. */
  few: boolean;
  /** Equivalent seconds lost: median and the middle half (25-75 %). A
   *  difference between two groups inside that range is noise. */
  lostSec: number | null;
  lostP25: number | null;
  lostP75: number | null;
  minKn: number | null;
  recoverS: number | null;
  overshootDeg: number | null;
}

export interface ConfigStats {
  cfgId: string;
  config: TackConfig | null;
  firstTs: number;
  lastTs: number;
  bands: Record<string, BandStats>;
}

/** Linear-interpolated quantile of sorted numbers. */
function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const r1 = (v: number | null): number | null => (v == null ? null : Math.round(v * 10) / 10);

/** A tack the comparison can use: upwind, gone through, measured with the
 *  Rev879 analysis, no big wind shift and not cut short by the next one.
 *  Rev880: set to turn by the true wind (with AUTOWIND) but sailed by the
 *  apparent wind (no fresh data, or not a virtual tack) = not that
 *  configuration. */
export function comparable(e: TackLogEntry): boolean {
  if (e.kind !== "tack" || e.cancelled || !e.cfgId) return false;
  const a = e.analysis;
  if (!a || a.lostSec == null || !a.upwind) return false;
  const st = e.cfg?.settings;
  if (st?.autowindEnabled && st?.tackTurnWind === "true" && e.vt?.mode !== "true") return false;
  return !a.flags.some((f) => f === "wind-shift" || f === "back-to-back" || f === "no-wind");
}

/** Upwind tacks grouped by configuration and wind band, medians. */
export function compareConfigs(entries: TackLogEntry[]): ConfigStats[] {
  const by = new Map<string, { config: TackConfig | null; rows: TackLogEntry[] }>();
  for (const e of entries) {
    if (!comparable(e)) continue;
    const id = e.cfgId as string;
    const g = by.get(id) ?? { config: (e.cfg as TackConfig) ?? null, rows: [] };
    g.rows.push(e);
    by.set(id, g);
  }
  const out: ConfigStats[] = [];
  for (const [cfgId, g] of by) {
    const bands: ConfigStats["bands"] = {};
    for (const b of WIND_BANDS) {
      const rows = g.rows.filter((e) => typeof e.pre?.tws === "number" && e.pre.tws >= b.lo && e.pre.tws < b.hi);
      if (!rows.length) continue;
      const vals = (pick: (e: TackLogEntry) => number | null | undefined) =>
        rows.map(pick).filter((v): v is number => typeof v === "number" && Number.isFinite(v)).sort((x, y) => x - y);
      const lost = vals((e) => e.analysis?.lostSec);
      const med = (pick: (e: TackLogEntry) => number | null | undefined) => r1(quantile(vals(pick), 0.5));
      bands[b.id] = {
        n: rows.length,
        few: rows.length < FEW_TACKS,
        lostSec: r1(quantile(lost, 0.5)),
        lostP25: r1(quantile(lost, 0.25)),
        lostP75: r1(quantile(lost, 0.75)),
        minKn: med((e) => e.analysis?.minKn),
        recoverS: med((e) => e.analysis?.recoverS),
        overshootDeg: med((e) => e.analysis?.overshootDeg),
      };
    }
    out.push({ cfgId, config: g.config, firstTs: Math.min(...g.rows.map((e) => e.ts)), lastTs: Math.max(...g.rows.map((e) => e.ts)), bands });
  }
  return out.sort((a, b) => b.lastTs - a.lastTs);
}
