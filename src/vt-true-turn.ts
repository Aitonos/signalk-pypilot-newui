/**
 * vt-true-turn.ts - Rev880 (P1, Carlos 2026-12-09)
 *
 * How far a virtual tack turns in compass mode.
 *
 * Until now it turned through twice the apparent wind angle (or the apparent
 * angle in plus the tack exit's). Upwind the apparent wind is well forward of
 * the true wind, so the turn fell short. On the 16 virtual tacks of
 * 2026-12-07/08 it commanded a median 73 deg when the boat needed 100 (twice
 * the true wind angle) and really turned 101. Back in wind mode, pypilot then
 * had to bear away a stalled boat: 1.9 kn at the slowest, 47 s back to 90 %.
 *
 * The turn by the true wind: destination = TWD +/- the true wind angle wanted
 * on the new tack.
 *  - True wind from the triangle with the boat speed ALONG THE BOW (the log,
 *    else GPS SOG). That is the wind over the water as near as we can get,
 *    which is what the sails, the vane and pypilot's wind mode work in. Over
 *    the ground (SOG along COG) it would carry all of the current.
 *  - TWD in pypilot's own compass frame, the frame the destination is written
 *    in, so variation and deviation cancel out. No COG needed.
 *  - Vector mean over the 10 s before the tack.
 *  - Angle wanted: the mirror of the true wind angle before. With the tack
 *    exit or the sailor's own final angle, the true angle of that apparent
 *    angle at half the speed (the same sum as the automatic exit).
 *  - Limits: a tack turns at least as far as before and at most 40 deg more.
 *    A gybe (shadow only) turns at most as far as before and at most 40 deg
 *    less.
 * Checked by GPT and Gemini on 2026-12-09.
 */

import { AUTO_EXIT_SPEED_FRACTION } from "./close-hauled";

/** One wind sample, every value fresh (3 s at most) when taken. */
export interface WindSample {
  ts: number;
  /** Bow heading in pypilot's compass frame, deg. */
  hdgDeg: number;
  /** Apparent wind angle, deg, + = from starboard. */
  awaDeg: number;
  awsKn: number;
  /** Boat speed: the log, else GPS SOG, kn. */
  vKn: number;
}

/** The true wind of the seconds before a tack. */
export interface TrueWindMean {
  /** Where the true wind comes from, pypilot's frame, 0-360 deg. */
  twdDeg: number;
  /** True wind angle, + = from starboard, deg. */
  twaDeg: number;
  twsKn: number;
  vKn: number;
  n: number;
  /** Seconds the samples span. */
  spanS: number;
}

export interface TrueTurnPlan {
  /** The compass turn by the apparent wind (as before), deg, + = bow to starboard. */
  appDeg: number;
  /** By the true wind, before the limits. */
  rawDeg: number;
  /** By the true wind, within the limits. */
  trueDeg: number;
  /** The limit that cut it, if any. */
  capped: "min" | "max" | null;
  /** True wind angle before (absolute) and the one wanted on the new tack. */
  twaInDeg: number;
  twaOutDeg: number;
  twsKn: number;
  vKn: number;
  n: number;
}

/** What a virtual tack keeps about its turn (tack history, Rev880). */
export interface VtTurnRecord {
  /** The turn it sailed. */
  mode: "apparent" | "true";
  /** Compass turn commanded, deg, + = bow to starboard. */
  cmdDeg: number;
  /** The turn by the apparent wind, and by the true wind (null without data). */
  appDeg: number;
  trueDeg: number | null;
  /** By the true wind before the limits, and the limit that cut it. */
  rawDeg: number | null;
  capped: "min" | "max" | null;
  twaInDeg: number | null;
  twaOutDeg: number | null;
  twsKn: number | null;
  vKn: number | null;
  n: number;
  /** Set to "true" but sailed by the apparent wind: why. */
  fallback?: "no-data" | "not-upwind";
  /** At the effective return to wind mode (mode echo + 400 ms). */
  entry?: { atS: number; awaDeg: number | null; twaDeg: number | null; vKn: number | null; remDeg: number | null } | null;
}

export const TRUE_TURN_WINDOW_MS = 10_000;
export const TRUE_TURN_MIN_SAMPLES = 8;
export const TRUE_TURN_MIN_SPAN_MS = 6_000;
export const TRUE_TURN_MAX_LAST_AGE_MS = 1_500;
/** Length of the mean of the true wind angles as unit vectors. Under this
 *  (a spread of about 18 deg) the boat was not on one steady course. */
export const TRUE_TURN_MIN_STEADY = 0.95;
export const TRUE_TURN_MIN_TWS_KN = 3;
export const TRUE_TURN_MAX_EXTRA_DEG = 40;
/** A true turn this far from the apparent one is bad data, not a tack. */
export const TRUE_TURN_MAX_DIFF_DEG = 90;
/** Only tacks from close-hauled sail the true turn (same span as the bow lead). */
export const TRUE_TURN_MIN_AWA_DEG = 15;
export const TRUE_TURN_MAX_AWA_DEG = 60;

const D = Math.PI / 180;
const norm360 = (d: number): number => ((d % 360) + 360) % 360;
const norm180 = (d: number): number => ((d % 360) + 540) % 360 - 180;

/** The true wind from the apparent wind and the boat speed along the bow.
 *  Null with bad data. */
export function trueFromApparent(awaDeg: number, awsKn: number, vKn: number): { twaDeg: number; twsKn: number } | null {
  if (!Number.isFinite(awaDeg) || !Number.isFinite(awsKn) || !Number.isFinite(vKn) || awsKn < 0 || vKn < 0) return null;
  const x = awsKn * Math.cos(awaDeg * D) - vKn;
  const y = awsKn * Math.sin(awaDeg * D);
  const tws = Math.hypot(x, y);
  if (!(tws > 0.1)) return null;
  return { twaDeg: Math.atan2(y, x) / D, twsKn: tws };
}

/** The true wind angle (absolute, deg) at which a boat at `vKn`, in a true
 *  wind of `twsKn`, sees the apparent angle `awaDeg`. Null if none. */
export function trueAngleOfApparent(awaDeg: number, twsKn: number, vKn: number): number | null {
  const a = Math.abs(awaDeg) * D;
  if (!Number.isFinite(a) || !(twsKn > 0) || !(vKn >= 0)) return null;
  // apparent speed A from |A (cos a, sin a) - (v, 0)| = tws
  const disc = twsKn * twsKn - vKn * vKn * Math.sin(a) ** 2;
  if (disc < 0) return null;
  const A = vKn * Math.cos(a) + Math.sqrt(disc);
  if (!(A > 0)) return null;
  return Math.atan2(A * Math.sin(a), A * Math.cos(a) - vKn) / D;
}

/** Mean true wind of the samples of the 10 s before `nowMs`. Null when they
 *  are too few, too old, from both tacks, or the course was not steady. */
export function meanTrueWind(samples: readonly WindSample[], nowMs: number): TrueWindMean | null {
  const from = nowMs - TRUE_TURN_WINDOW_MS;
  let wx = 0, wy = 0, ax = 0, ay = 0, tws = 0, v = 0, n = 0, pos = 0, neg = 0;
  let first = Infinity, last = -Infinity;
  for (const s of samples) {
    if (!(s.ts >= from && s.ts <= nowMs) || !Number.isFinite(s.hdgDeg)) continue;
    const tw = trueFromApparent(s.awaDeg, s.awsKn, s.vKn);
    if (!tw) continue;
    const twd = (s.hdgDeg + tw.twaDeg) * D;
    wx += tw.twsKn * Math.cos(twd);
    wy += tw.twsKn * Math.sin(twd);
    ax += Math.cos(tw.twaDeg * D);
    ay += Math.sin(tw.twaDeg * D);
    if (tw.twaDeg > 0) pos++;
    else if (tw.twaDeg < 0) neg++;
    tws += tw.twsKn;
    v += s.vKn;
    n++;
    if (s.ts < first) first = s.ts;
    if (s.ts > last) last = s.ts;
  }
  if (n < TRUE_TURN_MIN_SAMPLES || last - first < TRUE_TURN_MIN_SPAN_MS || nowMs - last > TRUE_TURN_MAX_LAST_AGE_MS) return null;
  if (pos > 0 && neg > 0) return null;
  if (Math.hypot(ax, ay) / n < TRUE_TURN_MIN_STEADY) return null;
  return {
    twdDeg: norm360(Math.atan2(wy, wx) / D),
    twaDeg: Math.atan2(ay, ax) / D,
    twsKn: tws / n,
    vKn: v / n,
    n,
    spanS: (last - first) / 1000,
  };
}

/** The compass turn by the true wind. `appDeg` is the turn by the apparent
 *  wind, with the sign the manoeuvre turns (+ = bow to starboard). Null when
 *  the data do not fit this manoeuvre: the apparent turn stands. */
export function planTrueTurn(o: {
  kind: "tack" | "jibe";
  appDeg: number;
  /** Bow heading at the start, pypilot's frame (the frame of `mean`). */
  hStartDeg: number;
  /** The apparent angle the manoeuvre starts from, signed. */
  awaStartDeg: number;
  /** The final apparent angle when it is not the mirror (tack exit, the
   *  sailor's own), absolute; else null. */
  outAwaDeg: number | null;
  mean: TrueWindMean;
}): TrueTurnPlan | null {
  const { mean } = o;
  if (!Number.isFinite(o.appDeg) || o.appDeg === 0 || !Number.isFinite(o.hStartDeg)) return null;
  if (!(mean.twsKn >= TRUE_TURN_MIN_TWS_KN)) return null;
  const side = Math.sign(o.awaStartDeg);
  if (side === 0 || Math.sign(mean.twaDeg) !== side) return null;   // the mean is from the other tack
  const twaIn = Math.abs(mean.twaDeg);
  const twaOut = o.outAwaDeg == null ? twaIn : trueAngleOfApparent(o.outAwaDeg, mean.twsKn, mean.vKn * AUTO_EXIT_SPEED_FRACTION);
  if (twaOut == null || !(twaOut > 0 && twaOut < 180)) return null;
  // On the new tack the wind is on the other side: heading = TWD - TWA_new = TWD + side * twaOut.
  const dir = Math.sign(o.appDeg);
  let raw = norm180(mean.twdDeg + side * twaOut - o.hStartDeg);
  if (raw !== 0 && Math.sign(raw) !== dir) raw += dir * 360;   // the way the manoeuvre turns
  const app = Math.abs(o.appDeg);
  const mag = Math.abs(raw);
  if (Math.abs(mag - app) > TRUE_TURN_MAX_DIFF_DEG) return null;
  const lo = o.kind === "tack" ? app : Math.max(0, app - TRUE_TURN_MAX_EXTRA_DEG);
  const hi = o.kind === "tack" ? app + TRUE_TURN_MAX_EXTRA_DEG : app;
  const capped = mag < lo ? "min" : mag > hi ? "max" : null;
  return {
    appDeg: o.appDeg,
    rawDeg: raw,
    trueDeg: dir * Math.min(hi, Math.max(lo, mag)),
    capped,
    twaInDeg: twaIn,
    twaOutDeg: twaOut,
    twsKn: mean.twsKn,
    vKn: mean.vKn,
    n: mean.n,
  };
}

/** Whether to sail the true turn. Only a tack from close-hauled, with the
 *  switch on "true" and a plan; anything else keeps the apparent turn (and
 *  the plan is only kept, as a shadow). */
export function chooseTurn(o: { wantTrue: boolean; kind: "tack" | "jibe"; awaStartDeg: number; plan: TrueTurnPlan | null }): { useTrue: boolean; fallback: VtTurnRecord["fallback"] | null } {
  if (!o.wantTrue) return { useTrue: false, fallback: null };
  const a = Math.abs(o.awaStartDeg);
  if (o.kind !== "tack" || !(a >= TRUE_TURN_MIN_AWA_DEG && a <= TRUE_TURN_MAX_AWA_DEG)) return { useTrue: false, fallback: "not-upwind" };
  if (!o.plan) return { useTrue: false, fallback: "no-data" };
  return { useTrue: true, fallback: null };
}

const r1 = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/** The record for the tack history (rounded to 0.1). */
export function turnRecord(o: { useTrue: boolean; fallback: VtTurnRecord["fallback"] | null; cmdDeg: number; appDeg: number; plan: TrueTurnPlan | null }): VtTurnRecord {
  const p = o.plan;
  return {
    mode: o.useTrue ? "true" : "apparent",
    cmdDeg: r1(o.cmdDeg) ?? 0,
    appDeg: r1(o.appDeg) ?? 0,
    trueDeg: r1(p?.trueDeg),
    rawDeg: r1(p?.rawDeg),
    capped: p ? p.capped : null,
    twaInDeg: r1(p?.twaInDeg),
    twaOutDeg: r1(p?.twaOutDeg),
    twsKn: r1(p?.twsKn),
    vKn: r1(p?.vKn),
    n: p ? p.n : 0,
    ...(o.fallback ? { fallback: o.fallback } : {}),
    entry: null,
  };
}
