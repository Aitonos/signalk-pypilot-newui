/**
 * Rev905: soft start of the virtual tack.
 *
 * Masuyama et al. (1993, 165 tacks of a 10.6 m cruiser) found that the best
 * tacks start with a little helm, then a lot, then a little again. Sending
 * the final heading in one write does the opposite with pypilot: the
 * feed-forward kick of a 100 deg jump is the largest at the very start.
 *
 * With the soft start, the first compass target is only SOFT_START_DEG past
 * the bow. The final heading follows once the bow has turned
 * SOFT_START_TRIGGER_DEG (15 deg of error still left, so pypilot is not yet
 * easing the helm towards the first target) or after SOFT_START_MAX_MS,
 * whichever comes first. With the gains on board, the derivative term starts
 * taking helm off as soon as the first kick fades, so waiting longer only
 * slows the boat.
 *
 * Only for a tack from close-hauled with enough wind and speed. Otherwise
 * the tack is sailed exactly as before. Reviewed by GPT and Gemini on
 * 2026-12-12; one extra write over Wi-Fi, never a ramp.
 */

export const SOFT_START_DEG = 25;
export const SOFT_START_TRIGGER_DEG = 10;
export const SOFT_START_MAX_MS = 2500;
export const SOFT_START_MIN_TWA_DEG = 40;
export const SOFT_START_MAX_TWA_DEG = 60;
export const SOFT_START_MIN_TWS_KN = 8;
export const SOFT_START_MIN_SPEED_KN = 4;
/** Heading age allowed for the progress check (10 deg/s = 5 deg in 0.5 s). */
export const SOFT_START_HEADING_MAX_AGE_MS = 500;
/** How long pypilot has to echo the final heading before one rewrite. */
export const SOFT_START_CONFIRM_MS = 1500;

/** Why the soft start was not used on a tack. */
export type SoftStartSkip =
  | "off"          // switch off (or AUTOWIND off)
  | "not-tack"     // a gybe, or a turn split in several steps
  | "no-wind"      // no steady, fresh true wind
  | "angle"        // not between 40 and 60 deg of true wind
  | "light-wind"   // under 8 kn of true wind
  | "slow"         // under 4 kn of boat speed
  | "no-heading";  // no heading from pypilot under 0.5 s old

/** Why the soft start handed over to the final heading. */
export type SoftStartExit = "angle" | "timeout" | "stale" | "adjust";

export interface SoftStartRecord {
  /** Sailed with the soft start. */
  on: boolean;
  skip: SoftStartSkip | null;
  twaDeg: number | null;
  twsKn: number | null;
  vKn: number | null;
  exit: SoftStartExit | null;
  /** From the first write to the second. */
  ms: number | null;
  /** Bow turn at the second write, deg (+ = the way the tack turns). */
  turnedDeg: number | null;
  /** Turn rate (deg/s, + = the way the tack turns) at the second write and
   *  one second after it. */
  rateBeforeDps: number | null;
  rateAfterDps: number | null;
  /** pypilot echoed the final heading (null = not checked). */
  confirmed: boolean | null;
}

export interface SoftStartWind {
  twaDeg: number;
  twsKn: number;
  vKn: number;
}

/** Whether this tack is sailed with the soft start, and why not. */
export function softStartCheck(o: {
  enabled: boolean;
  kind: "tack" | "jibe";
  steps: number;
  wind: SoftStartWind | null;
  headingFresh: boolean;
}): { ok: true } | { ok: false; skip: SoftStartSkip } {
  if (!o.enabled) return { ok: false, skip: "off" };
  if (o.kind !== "tack" || o.steps !== 1) return { ok: false, skip: "not-tack" };
  const w = o.wind;
  if (!w || ![w.twaDeg, w.twsKn, w.vKn].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return { ok: false, skip: "no-wind" };
  }
  const twa = Math.abs(w.twaDeg);
  if (twa < SOFT_START_MIN_TWA_DEG || twa > SOFT_START_MAX_TWA_DEG) return { ok: false, skip: "angle" };
  if (w.twsKn < SOFT_START_MIN_TWS_KN) return { ok: false, skip: "light-wind" };
  if (w.vKn < SOFT_START_MIN_SPEED_KN) return { ok: false, skip: "slow" };
  if (!o.headingFresh) return { ok: false, skip: "no-heading" };
  return { ok: true };
}

const TWO_PI = Math.PI * 2;
const R2D = 180 / Math.PI;
const D2R = Math.PI / 180;

/** First compass target: SOFT_START_DEG past the bow, the way the tack turns. */
export function softStartTargetRad(hStartRad: number, turnSign: number): number {
  const v = (hStartRad + (turnSign >= 0 ? 1 : -1) * SOFT_START_DEG * D2R) % TWO_PI;
  return v < 0 ? v + TWO_PI : v;
}

/** Bow turn since the start, deg, + = the way the tack turns (across 0/360). */
export function signedTurnDeg(hStartRad: number, hNowRad: number, turnSign: number): number {
  let d = (hNowRad - hStartRad) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return (turnSign >= 0 ? 1 : -1) * d * R2D;
}

/** When to send the final heading: null = keep waiting. */
export function softStartExit(o: { turnedDeg: number | null; elapsedMs: number }): SoftStartExit | null {
  if (o.turnedDeg === null || !Number.isFinite(o.turnedDeg)) return "stale";
  if (o.turnedDeg >= SOFT_START_TRIGGER_DEG) return "angle";
  if (o.elapsedMs >= SOFT_START_MAX_MS) return "timeout";
  return null;
}

/** pypilot's commanded heading (deg) matches what we wrote (rad), within 2 deg. */
export function commandMatches(cmdDeg: unknown, wantRad: number): boolean {
  const c = Number(cmdDeg);
  if (!Number.isFinite(c)) return false;
  return Math.abs(((c - wantRad * R2D) % 360 + 540) % 360 - 180) <= 2;
}

export function emptySoftStartRecord(): SoftStartRecord {
  return {
    on: false, skip: null, twaDeg: null, twsKn: null, vKn: null, exit: null,
    ms: null, turnedDeg: null, rateBeforeDps: null, rateAfterDps: null, confirmed: null,
  };
}
