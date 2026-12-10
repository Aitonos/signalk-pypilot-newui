/**
 * tack-backfill.ts - Rev881 (Carlos 2026-12-10: "no me sale nada si pulso")
 *
 * The tacks in the history before Rev872 came from the visor's old local
 * log: no analysis, so no report, and their speeds were m/s shown as knots.
 * Where the trip recorder was running (1 Hz: position, SOG, COG, heading,
 * wind, heel), measure them now with the same analysis as a live tack
 * (src/tack-analysis.ts) and the same before/after windows as the live
 * recording (_tackFinalize in index.ts).
 *
 * Only tacks with a saved start (the visor saved it from Rev224 on) and a
 * recording that covers them. Runs once, in the background, a while after
 * the plugin starts; the rest stay as they were.
 */

import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { analyzeTack, tackRating, TackSample } from "./tack-analysis";
import type { TackLogEntry, TackSnapshot } from "./tack-log";

/** Bump to measure again what an older version could not. */
export const BACKFILL_VERSION = 1;

const KN = 1.943844;
const D = 180 / Math.PI;
// as the live recording (index.ts)
const PRE_MS = 10_000;
const POST_FROM_MS = 5_000;
const POST_TO_MS = 15_000;
const RECOVER_FROM_MS = 2_000;
const RECOVER_TO_MS = 60_000;
/** Samples kept around a tack: the analysis looks 30 s before and 120 s after. */
const WIN_BEFORE_MS = 45_000;
const WIN_AFTER_MS = 130_000;
/** The recording must reach this far each side. */
const NEED_BEFORE_MS = 30_000;
const NEED_AFTER_MS = 90_000;
/** A saved start longer than this before the end is not a tack. */
const MAX_EXEC_MS = 180_000;
/** The next tack starting before end + this = the two overlap. */
const NEXT_CUT_MS = 120_000;

export type TripRow = TackSample & { spd: number | null };

export interface TripRange { file: string; t0: number; t1: number }

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const r1 = (v: number | null): number | null => (v == null ? null : Math.round(v * 10) / 10);

/** One line of a trip recording as an analysis row (SI units to kn and deg). */
export function tripRow(r: any): TripRow | null {
  if (!r || r.type !== "sample" || typeof r.ts !== "number") return null;
  const deg360 = (v: number | null) => (v == null ? null : ((v * D) % 360 + 360) % 360);
  const sog = num(r.sog), awa = num(r.awa), aws = num(r.aws), heel = num(r.heel), tws = num(r.tws);
  return {
    ts: r.ts,
    lat: num(r.lat),
    lon: num(r.lon),
    sogKn: sog == null ? null : sog * KN,
    cogDeg: deg360(num(r.cog)),
    hdgDeg: deg360(num(r.heading)),
    awaDeg: awa == null ? null : awa * D,
    awsKn: aws == null ? null : aws * KN,
    heelDeg: heel == null ? null : heel * D,
    twsKn: tws == null ? null : tws * KN,
    polarKn: null,
    spd: sog == null ? null : sog * KN,
  };
}

/** First and last time of each trip recording (4 KB read at each end). */
export function tripRanges(dir: string): TripRange[] {
  const out: TripRange[] = [];
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => /^trip-.*\.jsonl$/.test(f)); } catch { return out; }
  for (const f of files) {
    const p = path.join(dir, f);
    let fd: number | null = null;
    try {
      fd = fs.openSync(p, "r");
      const size = fs.fstatSync(fd).size;
      const n = Math.min(4096, size);
      const head = Buffer.alloc(n), tail = Buffer.alloc(n);
      fs.readSync(fd, head, 0, n, 0);
      fs.readSync(fd, tail, 0, n, Math.max(0, size - n));
      const tsOf = (line: string): number | null => { try { const o = JSON.parse(line); return o && o.type === "sample" ? num(o.ts) : null; } catch { return null; } };
      const first = head.toString("utf8").split("\n").map(tsOf).find((v) => v != null) ?? null;
      const lines = tail.toString("utf8").split("\n");
      let last: number | null = null;
      for (let i = lines.length - 1; i >= 0 && last == null; i--) last = tsOf(lines[i]);
      if (first != null && last != null && last > first) out.push({ file: p, t0: first, t1: last });
    } catch { /* skip this file */ } finally {
      if (fd != null) try { fs.closeSync(fd); } catch { /* silent */ }
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

/** The samples of a recording inside the windows (time order). Only those
 *  lines are parsed. */
export async function readTripRows(file: string, windows: Array<[number, number]>): Promise<TripRow[]> {
  const rows: TripRow[] = [];
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    const m = /"ts":(\d+)/.exec(line.slice(0, 64));
    if (!m) continue;
    const ts = Number(m[1]);
    if (!windows.some(([a, b]) => ts >= a && ts <= b)) continue;
    let o: unknown;
    try { o = JSON.parse(line); } catch { continue; }
    const r = tripRow(o);
    if (r) rows.push(r);
  }
  return rows.sort((a, b) => a.ts - b.ts);
}

function avg(rows: TripRow[], from: number, to: number) {
  let tws = 0, twsN = 0, awa = 0, awaS = 0, awaN = 0, spd = 0, spdN = 0;
  for (const s of rows) {
    if (s.ts < from || s.ts > to) continue;
    if (s.twsKn != null) { tws += s.twsKn; twsN++; }
    if (s.awaDeg != null) { awa += Math.abs(s.awaDeg); awaS += s.awaDeg; awaN++; }
    if (s.spd != null) { spd += s.spd; spdN++; }
  }
  return {
    tws: twsN ? tws / twsN : null,
    awa: awaN ? awa / awaN : null,
    side: awaN ? (awaS >= 0 ? 1 : -1) : null,
    sog: spdN ? spd / spdN : null,
  };
}

/** Where a tack starts and ends, if the entry says it. */
export function tackSpan(e: TackLogEntry): { start: number; end: number } | null {
  const ex = num(e.executionMs);
  if (ex == null || !(ex > 0) || ex > MAX_EXEC_MS) return null;
  return { start: e.ts - ex, end: e.ts };
}

/** What the live recording would have saved for this tack, from the trip
 *  samples. Null if the samples do not cover it. */
export function measureFromTrip(e: TackLogEntry, rows: TripRow[], nextStartTs: number | null): Partial<TackLogEntry> | null {
  const span = tackSpan(e);
  if (!span) return null;
  const { start, end } = span;
  const pre = avg(rows, start - PRE_MS, start);
  const post = avg(rows, end + POST_FROM_MS, end + POST_TO_MS);
  if (pre.sog == null || pre.awa == null) return null;
  const analysis = analyzeTack(rows, start, end, nextStartTs);
  // the apparent wind still on the side it started = the boat did not go through
  const cancelled = e.cancelled === true || (pre.side != null && post.side != null && post.side === pre.side);
  const upwind = pre.awa < 90;
  let recoverySec: number | null = null;
  if (pre.sog >= 0.5) {
    const hit = rows.find((s) => s.ts >= end + RECOVER_FROM_MS && s.ts <= end + RECOVER_TO_MS
      && (nextStartTs == null || s.ts < nextStartTs) && s.spd != null && s.spd >= 0.95 * (pre.sog as number));
    if (hit) recoverySec = Math.round((hit.ts - end) / 100) / 10;
  }
  const snap = (a: ReturnType<typeof avg>): TackSnapshot => ({ tws: r1(a.tws), awa: r1(a.awa), sog: r1(a.sog) });
  return {
    // as the live recording: the old visor log called everything a tack
    kind: upwind ? "tack" : "jibe",
    pre: snap(pre),
    post: snap(post),
    retention: pre.sog > 0 && post.sog != null ? Math.round(post.sog / pre.sog * 1000) / 10 : null,
    recoverySec,
    ...(cancelled ? { cancelled: true } : {}),
    speedSource: "gps",
    windwardM: analysis.windwardM ?? null,
    vmgKn: analysis.vmgKn ?? null,
    vmgPreKn: analysis.vmgPreKn ?? null,
    minKn: analysis.minKn ?? null,
    analysis,
    rating: upwind && !cancelled ? tackRating(analysis.lostSec, r1(pre.tws)) : null,
    measuredFrom: "trip",
  };
}

/** Measure every unmeasured tack of `entries` (time order) that a recording
 *  covers. Returns the changes by entry time. Yields between recordings. */
export async function backfillFromTrips(entries: TackLogEntry[], tripsDir: string): Promise<{ changes: Map<number, Partial<TackLogEntry>>; tried: number; skipped: number }> {
  const changes = new Map<number, Partial<TackLogEntry>>();
  const sorted = entries.slice().sort((a, b) => a.ts - b.ts);
  const ranges = tripRanges(tripsDir);
  const byFile = new Map<string, Array<{ e: TackLogEntry; next: number | null }>>();
  let tried = 0, skipped = 0;
  sorted.forEach((e, i) => {
    // only the visor's old ones: the plugin measures its own as they happen
    if (e.analysis || e.from !== "visor") return;
    tried++;
    const span = tackSpan(e);
    const r = span ? ranges.find((x) => x.t0 <= span.start - NEED_BEFORE_MS && x.t1 >= span.end + NEED_AFTER_MS) : null;
    if (!span || !r) { skipped++; return; }
    let next: number | null = null;
    const n = sorted[i + 1];
    if (n) {
      const ns = tackSpan(n)?.start ?? n.ts;
      if (ns > span.end && ns < span.end + NEXT_CUT_MS) next = ns;
    }
    const list = byFile.get(r.file) ?? [];
    list.push({ e, next });
    byFile.set(r.file, list);
  });
  for (const [file, list] of byFile) {
    let rows: TripRow[] = [];
    try {
      rows = await readTripRows(file, list.map(({ e }) => { const s = tackSpan(e)!; return [s.start - WIN_BEFORE_MS, s.end + WIN_AFTER_MS] as [number, number]; }));
    } catch { skipped += list.length; continue; }
    for (const { e, next } of list) {
      try {
        const c = measureFromTrip(e, rows, next);
        if (c) changes.set(e.ts, c); else skipped++;
      } catch { skipped++; }
    }
    await new Promise<void>((res) => setImmediate(res));
  }
  return { changes, tried, skipped };
}
