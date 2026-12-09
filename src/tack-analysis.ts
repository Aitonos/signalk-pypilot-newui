// Rev879 (Carlos 2026-12-09, after the Gandul race report: "un buen modelo
// de análisis de viradas", "gráficas en la misma APP"): what a tack cost,
// measured the way race analysis software does.
//
// - Axis: the true wind direction over the ground, averaged before the tack
//   and after it (their mean).
// - Distance to windward: the GPS position projected on that axis. A
//   current moves the boat the same way before, during and after the tack,
//   so it cancels in the loss. (SOG x cos(TWA from the bow heading) does
//   not: with 0.5 kn of cross current it is off +-9 % between tacks.)
// - Reference, by legs (an "instant tack"): until the bow crosses the wind,
//   the VMG made good before the tack; from then on, the VMG made good once
//   the boat is steady on the new tack (60-90 s after the end, else 90-120
//   s; steady = not speeding up, back at its apparent angle). With a cross
//   current the two tacks make different VMG over the ground (0.5 kn: 3.7
//   and 3.3 kn), so one mean for both would count ~5 m of false loss, of
//   one sign in one direction of tack and the other in the other. No
//   steady VMG after (next tack, still slow at 120 s): the one before, and
//   then the difference between the tacks stays in the loss (07-12: 2.7 kn
//   on starboard, 2.2 on port; a port tack measured against starboard's
//   VMG counts up to ~15 s too many). The report says which one it used.
// - Loss: from the START of the manoeuvre (the bow through the wind
//   included) to 60 s after its end, in metres and in equivalent seconds
//   (metres / VMG on the new tack: the time it arrives later at the mark).
// Downwind (a gybe) the same with the axis turned round.

export interface TackSample {
  ts: number;
  lat: number | null;
  lon: number | null;
  sogKn: number | null;
  /** Course over ground, true, degrees. */
  cogDeg: number | null;
  /** Heading, true, degrees. */
  hdgDeg: number | null;
  /** Apparent wind angle, degrees, + = from starboard. */
  awaDeg: number | null;
  awsKn: number | null;
  heelDeg: number | null;
  twsKn: number | null;
  /** Polar speed for the moment (Signal K performance.polarSpeed), kn. */
  polarKn?: number | null;
}

export const PRE_FROM_S = -30;          // before the start
export const PRE_TO_S = -5;
export const LOSS_TO_S = 60;            // after the end
export const POST_FROM_S = 60;          // after the end
export const POST_TO_S = 90;
/** Second chance for the reference after (the boat was not steady yet at
 *  60-90 s): 90-120 s. The tack is closed at the end of it. */
export const POST2_TO_S = 120;
export const CURVE_FROM_S = -20;        // from the start
export const CURVE_DT_S = 2;
export const EYE_DEG = 20;              // |AWA| under this = bow in the wind
export const RECOVER_FRAC = 0.9;
export const WIND_SHIFT_FLAG_DEG = 12;
export const STILL_ACCEL_FRAC = 1.07;   // after-window still speeding up
/** Steady on the new tack = back at the apparent angle it sailed before
 *  (within this), e.g. the tack exit (45 deg) has closed again. */
export const STEADY_AWA_DEG = 4;
export const MIN_REF_KN = 0.3;
export const MIN_WINDOW_COVER = 0.6;

const D2R = Math.PI / 180;
const MS_PER_KN = 0.514444;

export type TackFlag =
  | "no-wind"          // no true wind direction: nothing measured
  | "no-position"      // no GPS position: distance from speed x course
  | "wind-shift"       // the wind turned more than 12 deg during the tack
  | "not-steady"       // 60-90 s after, still speeding up or not back at
                       // its apparent angle (tack exit open): reference = before
  | "back-to-back"     // the next tack came before the after-window
  | "not-recovered";   // never back to 90 % of the speed before

export interface TackCurve {
  /** Seconds from the start of the first point, and between points. */
  from: number;
  dt: number;
  sog: (number | null)[];
  vmg: (number | null)[];
  awa: (number | null)[];
  heel: (number | null)[];
}

export interface TackAnalysis {
  v: 1;
  upwind: boolean;
  /** Where the wind came from before the tack (sign of the apparent angle). */
  preSide: "stbd" | "port" | null;
  axisDeg: number | null;
  /** True wind direction after minus before. Split by preSide over many
   *  tacks it shows the vane / upwash offset between tacks. */
  shiftDeg: number | null;
  vmgPreKn: number | null;
  vmgPostKn: number | null;
  /** VMG the new tack is measured against (kn), and where it comes from:
   *  "post" = measured steady after the tack, "pre" = taken from before. */
  refKn: number | null;
  refFrom: "post" | "pre" | null;
  /** Mean VMG from the start to the end of the loss window. */
  vmgKn: number | null;
  windowS: number | null;
  windwardM: number | null;
  lostM: number | null;
  lostSec: number | null;
  preSogKn: number | null;
  minKn: number | null;
  minAtS: number | null;
  recoverS: number | null;
  turnS: number;
  crossS: number | null;
  eyeS: number | null;
  /** Heading change, steady before to steady after, degrees. */
  headingTurnDeg: number | null;
  /** Furthest the bow went past the steady heading after, degrees. */
  overshootDeg: number | null;
  polarPrePct: number | null;
  polarPostPct: number | null;
  flags: TackFlag[];
  curve: TackCurve | null;
}

const r1 = (v: number | null): number | null => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function circMeanDeg(degs: Array<number | null>): number | null {
  let s = 0, c = 0, n = 0;
  for (const d of degs) {
    if (d == null || !Number.isFinite(d)) continue;
    s += Math.sin(d * D2R); c += Math.cos(d * D2R); n++;
  }
  if (!n || Math.hypot(s, c) < 1e-9) return null;
  return ((Math.atan2(s, c) / D2R) % 360 + 360) % 360;
}

/** Signed b - a, degrees, in (-180, 180]. */
export function signedDeltaDeg(a: number, b: number): number {
  let d = ((b - a) % 360 + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

/** Where the true wind blows FROM (degrees true, over the ground), or null.
 *  The apparent wind is measured from the bow; the boat moves along its
 *  course over ground (its heading when there is no course). */
export function trueWindFromDeg(s: TackSample): number | null {
  if (s.awaDeg == null || s.awsKn == null || s.hdgDeg == null || s.sogKn == null) return null;
  const towards = (s.hdgDeg + s.awaDeg + 180) * D2R;      // apparent air motion
  const ax = s.awsKn * Math.sin(towards), ay = s.awsKn * Math.cos(towards);
  const dir = (s.cogDeg ?? s.hdgDeg) * D2R;
  const tx = ax + s.sogKn * Math.sin(dir), ty = ay + s.sogKn * Math.cos(dir);
  if (Math.hypot(tx, ty) < 0.5) return null;
  return ((Math.atan2(tx, ty) / D2R + 180) % 360 + 360) % 360;
}

function xy(lat0: number, lon0: number, lat: number, lon: number): { x: number; y: number } {
  return { x: (lon - lon0) * Math.cos(lat0 * D2R) * 111_320, y: (lat - lat0) * 110_574 };
}

/** Score of a tack from its equivalent seconds lost, by wind (kn).
 *  Calibrated on Tunatunes' 15 virtual tacks of 07/08-12 (GPS track, 7-11 kn,
 *  the ones that turned 30 deg short): 9-41 s, median 19. Those should read
 *  "normal" or "low"; a tack that hands over on the new tack and recovers
 *  in ~25 s should come out around 10-12 s. To be revised with the tacks
 *  after the true-wind turn (P1). */
export function tackRating(lostSec: number | null, twsKn: number | null): "good" | "normal" | "low" | null {
  if (lostSec == null) return null;
  const [good, normal] = twsKn != null && twsKn < 8 ? [15, 28] : twsKn != null && twsKn >= 14 ? [10, 18] : [12, 22];
  return lostSec <= good ? "good" : lostSec <= normal ? "normal" : "low";
}

/**
 * @param samples  about 1 Hz, oldest first, from 30 s before the start
 * @param startTs  the manoeuvre began (tack ordered / virtual tack started)
 * @param endTs    the manoeuvre ended (pypilot / the virtual tack done)
 * @param nextStartTs the next manoeuvre began, if it did before +90 s
 */
export function analyzeTack(samples: TackSample[], startTs: number, endTs: number, nextStartTs: number | null = null): TackAnalysis {
  const flags: TackFlag[] = [];
  const stop = nextStartTs != null ? nextStartTs : Infinity;
  const inWin = (s: TackSample, from: number, to: number) => s.ts >= from && s.ts <= to && s.ts < stop;
  const pre = samples.filter((s) => inWin(s, startTs + PRE_FROM_S * 1000, startTs + PRE_TO_S * 1000));
  let post = samples.filter((s) => inWin(s, endTs + POST_FROM_S * 1000, endTs + POST_TO_S * 1000));
  if (nextStartTs != null && nextStartTs < endTs + POST_TO_S * 1000) flags.push("back-to-back");
  const lossEnd = Math.min(endTs + LOSS_TO_S * 1000, stop);
  const turnS = Math.round((endTs - startTs) / 100) / 10;

  const twdPre = circMeanDeg(pre.map(trueWindFromDeg));
  const twdPost = circMeanDeg(post.map(trueWindFromDeg));
  const axisFrom = twdPre != null && twdPost != null ? circMeanDeg([twdPre, twdPost]) : (twdPre ?? twdPost);
  const shiftDeg = twdPre != null && twdPost != null ? signedDeltaDeg(twdPre, twdPost) : null;
  if (shiftDeg != null && Math.abs(shiftDeg) > WIND_SHIFT_FLAG_DEG) flags.push("wind-shift");

  // upwind or downwind: the angle to the wind before the tack
  const preTwa = pre.map((s) => (axisFrom != null && s.hdgDeg != null ? Math.abs(signedDeltaDeg(axisFrom, s.hdgDeg)) : null))
    .filter((v): v is number => v != null);
  const upwind = preTwa.length ? (mean(preTwa) as number) < 90 : true;
  // the direction progress is measured in: towards the wind, or away from it
  const goal = axisFrom == null ? null : (upwind ? axisFrom : (axisFrom + 180) % 360);

  const preSog = mean(pre.map((s) => s.sogKn).filter((v): v is number => v != null));
  const preAwa = mean(pre.map((s) => s.awaDeg).filter((v): v is number => v != null));
  const preSide = preAwa == null || preAwa === 0 ? null : preAwa > 0 ? "stbd" as const : "port" as const;
  const base = {
    v: 1 as const, upwind, preSide, axisDeg: r1(axisFrom), shiftDeg: r1(shiftDeg), turnS, preSogKn: r1(preSog),
  };

  // the turn, steady heading to steady heading, and how far past it the bow went
  const hPre = circMeanDeg(pre.map((s) => s.hdgDeg));
  const hPost = circMeanDeg(post.map((s) => s.hdgDeg));
  let headingTurnDeg: number | null = null, overshootDeg: number | null = null;
  if (hPre != null && hPost != null) {
    const turn = signedDeltaDeg(hPre, hPost);
    headingTurnDeg = Math.round(Math.abs(turn));
    const dir = Math.sign(turn) || 1;
    let past = 0;
    for (const s of samples) {
      if (s.ts < startTs || s.ts > endTs + LOSS_TO_S * 1000 || s.ts >= stop || s.hdgDeg == null) continue;
      past = Math.max(past, dir * signedDeltaDeg(hPost, s.hdgDeg));
    }
    overshootDeg = Math.round(past);
  }

  // speeds, eye, recovery: they need no wind direction
  const during = samples.filter((s) => s.ts >= startTs && s.ts <= lossEnd);
  let minKn: number | null = null, minTs: number | null = null;
  for (const s of during) if (s.sogKn != null && (minKn == null || s.sogKn < minKn)) { minKn = s.sogKn; minTs = s.ts; }
  let recoverS: number | null = null;
  if (preSog != null && minTs != null) {
    const hit = samples.find((s) => s.ts > minTs! && s.ts < stop && s.ts <= endTs + POST_TO_S * 1000 && s.sogKn != null && s.sogKn >= RECOVER_FRAC * preSog);
    if (hit) recoverS = Math.round((hit.ts - startTs) / 1000);
    else flags.push("not-recovered");
  }
  let eye = 0, crossTs: number | null = null, lastSide = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.ts < startTs || s.ts > endTs + 30_000 || s.awaDeg == null) continue;
    const next = samples[i + 1];
    const dt = next ? Math.min(2, Math.max(0, (next.ts - s.ts) / 1000)) : 1;
    if (Math.abs(s.awaDeg) < EYE_DEG) eye += dt;
    const side = s.awaDeg > 0 ? 1 : s.awaDeg < 0 ? -1 : 0;
    if (crossTs == null && lastSide !== 0 && side !== 0 && side !== lastSide) crossTs = s.ts;
    if (side !== 0) lastSide = side;
  }
  const polarPct = (rows: TackSample[]) => {
    const xs = rows.filter((s) => s.sogKn != null && s.polarKn != null && s.polarKn > 0.5).map((s) => (s.sogKn as number) / (s.polarKn as number) * 100);
    return xs.length ? Math.round(mean(xs) as number) : null;
  };
  const tail = {
    minKn: r1(minKn), minAtS: minTs != null ? Math.round((minTs - startTs) / 1000) : null, recoverS,
    crossS: crossTs != null ? Math.round((crossTs - startTs) / 1000) : null, eyeS: Math.round(eye),
    headingTurnDeg, overshootDeg,
    polarPrePct: polarPct(pre), polarPostPct: polarPct(post),
  };

  if (goal == null) {
    flags.push("no-wind");
    return { ...base, vmgPreKn: null, vmgPostKn: null, refKn: null, refFrom: null, vmgKn: null, windowS: null, windwardM: null, lostM: null, lostSec: null, ...tail, flags, curve: null };
  }
  const ux = Math.sin(goal * D2R), uy = Math.cos(goal * D2R);
  const withPos = samples.filter((s) => s.lat != null && s.lon != null);
  const p0 = withPos[0];
  const along = (s: TackSample): number => {
    const p = xy(p0.lat as number, p0.lon as number, s.lat as number, s.lon as number);
    return p.x * ux + p.y * uy;
  };
  const hasPos = withPos.length >= 2;
  if (!hasPos) flags.push("no-position");
  // distance towards the goal between two moments: positions, else speed x course
  const progress = (from: number, to: number): { m: number; s: number; t0: number; t1: number } | null => {
    if (hasPos) {
      const rows = withPos.filter((s) => s.ts >= from && s.ts <= to && s.ts < stop);
      if (rows.length < 2) return null;
      const a = rows[0], b = rows[rows.length - 1];
      return { m: along(b) - along(a), s: (b.ts - a.ts) / 1000, t0: a.ts, t1: b.ts };
    }
    const rows = samples.filter((s) => s.ts >= from && s.ts <= to && s.ts < stop);
    if (rows.length < 2) return null;
    let m = 0;
    for (let i = 1; i < rows.length; i++) {
      const s = rows[i - 1];
      const dir = s.cogDeg ?? s.hdgDeg;
      if (s.sogKn == null || dir == null) continue;
      m += s.sogKn * MS_PER_KN * Math.cos((dir - goal) * D2R) * ((rows[i].ts - s.ts) / 1000);
    }
    return { m, s: (rows[rows.length - 1].ts - rows[0].ts) / 1000, t0: rows[0].ts, t1: rows[rows.length - 1].ts };
  };
  const vmgOf = (from: number, to: number): number | null => {
    const p = progress(from, to);
    if (!p || p.s < MIN_WINDOW_COVER * (to - from) / 1000) return null;
    return p.m / p.s / MS_PER_KN;
  };
  const vmgPre = vmgOf(startTs + PRE_FROM_S * 1000, startTs + PRE_TO_S * 1000);
  let vmgPost = vmgOf(endTs + POST_FROM_S * 1000, endTs + POST_TO_S * 1000);
  // the after-window is a reference only once the boat sails the new tack
  // as it sailed the old one: not speeding up any more, and back at the
  // same apparent angle. Real tacks of 07-12 (Rev879 calibration): 60-90 s
  // after a slow virtual tack the exit was still open or the boat still
  // slow, and that VMG as reference gave losses of 3 s, or -35 s.
  const awaPre = mean(pre.filter((s) => s.awaDeg != null).map((s) => Math.abs(s.awaDeg as number)));
  const steady = (rows: TackSample[], from: number, to: number): boolean => {
    const mid = (from + to) / 2;
    const a = mean(rows.filter((s) => s.ts < mid && s.sogKn != null).map((s) => s.sogKn as number));
    const b = mean(rows.filter((s) => s.ts >= mid && s.sogKn != null).map((s) => s.sogKn as number));
    const awaPost = mean(rows.filter((s) => s.awaDeg != null).map((s) => Math.abs(s.awaDeg as number)));
    const accel = a != null && b != null && a > 0.3 && b > a * STILL_ACCEL_FRAC;
    const offAngle = awaPre != null && awaPost != null && Math.abs(awaPost - awaPre) > STEADY_AWA_DEG;
    return !accel && !offAngle;
  };
  if (vmgPost != null && !steady(post, endTs + POST_FROM_S * 1000, endTs + POST_TO_S * 1000)) {
    // a second chance, 90-120 s after
    const f2 = endTs + POST_TO_S * 1000, t2 = endTs + POST2_TO_S * 1000;
    const post2 = samples.filter((s) => inWin(s, f2, t2));
    const v2 = vmgOf(f2, t2);
    if (v2 != null && (nextStartTs == null || nextStartTs >= t2) && steady(post2, f2, t2)) { vmgPost = v2; post = post2; }
    else flags.push("not-steady");
  }
  let refKn: number | null = null, refFrom: "post" | "pre" | null = null;
  if (vmgPost != null && !flags.includes("not-steady") && !flags.includes("back-to-back")) { refKn = vmgPost; refFrom = "post"; }
  else if (vmgPre != null) { refKn = vmgPre; refFrom = "pre"; }

  // what an instant tack would have made: the old tack's VMG until the bow
  // crossed the wind, the new tack's after it
  const made = progress(startTs, lossEnd);
  const windowS = made ? made.s : null;
  let lostM: number | null = null, lostSec: number | null = null;
  if (made && vmgPre != null && refKn != null && refKn > MIN_REF_KN) {
    const sw = Math.min(Math.max(tail.crossS != null ? startTs + tail.crossS * 1000 : (startTs + endTs) / 2, made.t0), made.t1);
    const ideal = (vmgPre * (sw - made.t0) + refKn * (made.t1 - sw)) / 1000 * MS_PER_KN;
    lostM = ideal - made.m;
    lostSec = lostM / (refKn * MS_PER_KN);
  }

  // the curve, every 2 s
  let curve: TackCurve | null = null;
  const cEnd = Math.min(endTs + POST_TO_S * 1000, stop);
  if (samples.length) {
    const c: TackCurve = { from: CURVE_FROM_S, dt: CURVE_DT_S, sog: [], vmg: [], awa: [], heel: [] };
    for (let t = startTs + CURVE_FROM_S * 1000; t <= cEnd; t += CURVE_DT_S * 1000) {
      let best: TackSample | null = null, bd = Infinity;
      for (const s of samples) { const d = Math.abs(s.ts - t); if (d < bd) { bd = d; best = s; } }
      const ok = best && bd <= 1500;
      const s = ok ? best as TackSample : null;
      const dir = s ? (s.cogDeg ?? s.hdgDeg) : null;
      c.sog.push(s ? r1(s.sogKn) : null);
      c.vmg.push(s && s.sogKn != null && dir != null ? r1(s.sogKn * Math.cos((dir - goal) * D2R)) : null);
      c.awa.push(s && s.awaDeg != null ? Math.round(Math.abs(s.awaDeg)) : null);
      c.heel.push(s && s.heelDeg != null ? r1(Math.abs(s.heelDeg)) : null);
    }
    curve = c;
  }

  return {
    ...base,
    vmgPreKn: r1(vmgPre), vmgPostKn: r1(vmgPost), refKn: r1(refKn), refFrom,
    vmgKn: made && made.s > 0 ? r1(made.m / made.s / MS_PER_KN) : null,
    windowS: windowS != null ? Math.round(windowS) : null,
    windwardM: made ? Math.round(made.m) : null,
    lostM: lostM != null ? Math.round(lostM) : null,
    lostSec: lostSec != null ? Math.round(lostSec) : null,
    ...tail, flags, curve,
  };
}
