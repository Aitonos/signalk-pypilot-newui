// Rev872 (Carlos 2026-12-08: "FALLO GRAVE DE ESTRUCTURA; todo en el
// BACKEND"): the tack history lived in each screen's localStorage, so it was
// missing on any other screen, and empty when no visor was in front at the
// end of the tack. The plugin now records every tack and gybe itself.
//
// One JSON line per manoeuvre in <dataDir>/tack-log.jsonl, kept 365 days and
// at most TACK_LOG_MAX entries. Same entry shape the visor's modal used, plus
// what the backend knows (windward metres, lowest speed, the exit).

import * as fs from "fs";
import type { TackAnalysis } from "./tack-analysis";
import type { VtTurnRecord } from "./vt-true-turn";
import type { SoftStartRecord } from "./vt-soft-start";

export const TACK_LOG_MAX = 2000;
export const TACK_LOG_KEEP_DAYS = 365;

export interface TackSnapshot { tws: number | null; awa: number | null; sog: number | null }

export interface TackLogEntry {
  /** End of the manoeuvre (ms). */
  ts: number;
  kind: "tack" | "jibe";
  /** Averages before it started and 5-15 s after it ended (kn, deg). */
  pre: TackSnapshot;
  post: TackSnapshot | null;
  /** post speed / pre speed, %. */
  retention: number | null;
  /** Seconds after the end until the speed was back at 95 % of pre. */
  recoverySec: number | null;
  executionMs: number | null;
  cancelled?: boolean;
  /** Where the speeds come from: the log, or GPS when there is none. */
  speedSource?: "log" | "gps" | null;
  /** Metres made to windward in the 60 s after it ended, and the lowest speed. */
  windwardM?: number | null;
  /** Rev877: VMG (kn) in the 60 s after it, and before it. */
  vmgKn?: number | null;
  vmgPreKn?: number | null;
  minKn?: number | null;
  /** Commanded angle before it, and the tack exit angle if the exit ran. */
  entryDeg?: number | null;
  exitDeg?: number | null;
  /** "plugin" (recorded here) or "visor" (imported from a screen's old log). */
  from?: "plugin" | "visor";
  /** Rev876: the settings the tack was sailed with (src/tack-tuning.ts). */
  cfg?: { rev: string; algo?: string; profile: string | null; settings: Record<string, unknown> };
  cfgId?: string;
  /** Rev879: what it cost, from the start of the manoeuvre, measured on the
   *  GPS track (src/tack-analysis.ts), and its score. */
  analysis?: TackAnalysis;
  rating?: "good" | "normal" | "low" | null;
  /** Rev880 (P1): virtual tack in apparent wind mode - the compass turn by
   *  the apparent and by the true wind, the one sailed, and the wind at the
   *  return to wind mode (src/vt-true-turn.ts). */
  vt?: VtTurnRecord;
  /** Rev905: soft start of the tack - sailed or why not, how it handed over
   *  (src/vt-soft-start.ts). */
  soft?: SoftStartRecord;
  /** Rev881: an old tack from the visor's log, measured afterwards from the
   *  trip recording (src/tack-backfill.ts). Its pre/post come from it too. */
  measuredFrom?: "trip";
}

/** The entry without the per-second curve (lists stay small). */
export function withoutCurve(e: TackLogEntry): TackLogEntry {
  if (!e.analysis || !e.analysis.curve) return e;
  return { ...e, analysis: { ...e.analysis, curve: null } };
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function snap(v: unknown): TackSnapshot | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { tws: num(o.tws), awa: num(o.awa), sog: num(o.sog) };
}

/** A safe copy of an entry from outside (the visor's import), or null. */
export function cleanEntry(raw: unknown): TackLogEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const ts = num(o.ts);
  if (ts == null || ts < Date.UTC(2020, 0, 1) || ts > Date.now() + 86_400_000) return null;
  const pre = snap(o.pre);
  if (!pre) return null;
  return {
    ts,
    kind: o.kind === "jibe" ? "jibe" : "tack",
    pre,
    post: snap(o.post),
    retention: num(o.retention),
    recoverySec: num(o.recoverySec),
    executionMs: num(o.executionMs),
    ...(o.cancelled === true ? { cancelled: true } : {}),
    from: "visor",
  };
}

export class TackLog {
  private entries: TackLogEntry[] = [];
  private loaded = false;

  constructor(private file: string) {}

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const txt = fs.readFileSync(this.file, "utf8");
      for (const line of txt.split("\n")) {
        if (!line.trim()) continue;
        try { const e = JSON.parse(line); if (e && typeof e.ts === "number") this.entries.push(e); } catch { /* skip a bad line */ }
      }
      this.entries.sort((a, b) => a.ts - b.ts);
    } catch { /* no file yet */ }
  }

  private prune(now: number): boolean {
    const before = this.entries.length;
    const cutoff = now - TACK_LOG_KEEP_DAYS * 86_400_000;
    this.entries = this.entries.filter((e) => e.ts >= cutoff);
    if (this.entries.length > TACK_LOG_MAX) this.entries = this.entries.slice(-TACK_LOG_MAX);
    return this.entries.length !== before;
  }

  private rewrite(): void {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, this.entries.map((e) => JSON.stringify(e)).join("\n") + (this.entries.length ? "\n" : ""));
    fs.renameSync(tmp, this.file);
  }

  add(e: TackLogEntry, now = Date.now()): void {
    this.load();
    this.entries.push(e);
    if (this.prune(now)) this.rewrite();
    else fs.appendFileSync(this.file, JSON.stringify(e) + "\n");
  }

  /** Entries since `sinceMs` (0 = all), newest last. */
  list(sinceMs = 0): TackLogEntry[] {
    this.load();
    return this.entries.filter((e) => e.ts >= sinceMs);
  }

  /** The entry recorded at `ts` (ms), or null. */
  get(ts: number): TackLogEntry | null {
    this.load();
    return this.entries.find((e) => e.ts === ts) ?? null;
  }

  /** Rev881: change some entries (by their ts) and rewrite the file once.
   *  Returns how many changed. */
  patch(changes: Map<number, Partial<TackLogEntry>>): number {
    this.load();
    let n = 0;
    this.entries = this.entries.map((e) => {
      const c = changes.get(e.ts);
      if (!c) return e;
      n++;
      return { ...e, ...c, ts: e.ts };
    });
    if (n) this.rewrite();
    return n;
  }

  /** The visor's old local log, sent once: entries within 3 s of one we
   *  already have are the same manoeuvre. Returns how many were added. */
  import(raw: unknown[], now = Date.now()): number {
    this.load();
    let added = 0;
    for (const r of raw) {
      const e = cleanEntry(r);
      if (!e) continue;
      if (this.entries.some((x) => Math.abs(x.ts - e.ts) <= 3000)) continue;
      this.entries.push(e);
      added++;
    }
    if (added) {
      this.entries.sort((a, b) => a.ts - b.ts);
      this.prune(now);
      this.rewrite();
    }
    return added;
  }

  clear(): void {
    this.load();
    this.entries = [];
    this.rewrite();
  }
}
