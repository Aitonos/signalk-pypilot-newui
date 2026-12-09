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

/** The settings that change how a tack is sailed. */
export const TACK_TUNING_FIELDS = [
  // AUTOWIND on = our helpers; off = pypilot as it ships (Rev876)
  "autowindEnabled",
  "tackExitEnabled", "tackExitMode", "tackExitAwaDeg", "tackExitRecoverPct",
  "tackLeadDeg", "antiHeaderMode", "antiHeaderCriticalDeg", "antiHeaderKickDeg",
] as const;
export type TackTuningField = typeof TACK_TUNING_FIELDS[number];

export interface TackConfig {
  /** Plugin revision (algorithm version). */
  rev: string;
  /** pypilot profile in use (gains). */
  profile: string | null;
  settings: Partial<Record<TackTuningField, unknown>>;
}

/** Short stable id of a configuration (same settings = same id). */
export function configId(c: TackConfig): string {
  const keys = Object.keys(c.settings).sort();
  const canon = JSON.stringify({ rev: c.rev, profile: c.profile, s: keys.map((k) => [k, (c.settings as any)[k]]) });
  return crypto.createHash("sha1").update(canon).digest("hex").slice(0, 8);
}

export function snapshot(props: Record<string, unknown>, rev: string, profile: string | null): TackConfig {
  const settings: Partial<Record<TackTuningField, unknown>> = {};
  for (const f of TACK_TUNING_FIELDS) if (props[f] !== undefined) settings[f] = props[f];
  return { rev, profile, settings };
}

export interface TuningChange {
  ts: number;
  field: string;      // a TACK_TUNING_FIELDS entry, "revision" or "profile"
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

export interface ConfigStats {
  cfgId: string;
  config: TackConfig | null;
  firstTs: number;
  lastTs: number;
  bands: Record<string, { n: number; vmgKn: number | null; windwardM: number | null; minKn: number | null; recoverySec: number | null; retention: number | null }>;
}

const mean = (xs: number[]): number | null => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null);

/**
 * Upwind tacks that went through, grouped by configuration and wind band.
 * Gybes and cancelled tacks are left out (not comparable).
 */
export function compareConfigs(entries: TackLogEntry[]): ConfigStats[] {
  const by = new Map<string, { config: TackConfig | null; rows: TackLogEntry[] }>();
  for (const e of entries) {
    if (e.kind !== "tack" || e.cancelled) continue;
    const id = (e as any).cfgId as string | undefined;
    if (!id) continue;
    const g = by.get(id) ?? { config: ((e as any).cfg as TackConfig) ?? null, rows: [] };
    g.rows.push(e);
    by.set(id, g);
  }
  const out: ConfigStats[] = [];
  for (const [cfgId, g] of by) {
    const bands: ConfigStats["bands"] = {};
    for (const b of WIND_BANDS) {
      const rows = g.rows.filter((e) => typeof e.pre?.tws === "number" && e.pre.tws >= b.lo && e.pre.tws < b.hi);
      if (!rows.length) continue;
      const nums = (k: keyof TackLogEntry) => rows.map((e) => e[k]).filter((v): v is number => typeof v === "number");
      bands[b.id] = {
        n: rows.length,
        vmgKn: mean(nums("vmgKn")),
        windwardM: mean(nums("windwardM")),
        minKn: mean(nums("minKn")),
        recoverySec: mean(nums("recoverySec")),
        retention: mean(nums("retention")),
      };
    }
    out.push({ cfgId, config: g.config, firstTs: Math.min(...g.rows.map((e) => e.ts)), lastTs: Math.max(...g.rows.map((e) => e.ts)), bands });
  }
  return out.sort((a, b) => b.lastTs - a.lastTs);
}
