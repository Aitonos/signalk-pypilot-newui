/**
 * virtual-tack.ts — Rev377 (Carlos, 2026-10-01)
 *
 * Virtual two-phase tack that bypasses the pypilot core
 * "direction rewrite on short arc" bug in wind modes.
 *
 * Design validated 2026-10-01 (memory: virtual-tack-wind-mode-design):
 *
 *   Phase 1 — Switch pypilot to COMPASS, rotate the hull by the
 *             geometric delta we compute ourselves (fractionated into
 *             <=170deg steps so pypilot's internal short-arc selection
 *             never fights our intended direction). Stop phase 1 when
 *             the remaining rotation is within 20 degrees of H_target.
 *
 *   Phase 2 — Switch pypilot back to the original wind mode
 *             (wind | true wind) and command the final target angle
 *             (AWA_new or TWA_new). The last <=20 degrees are small
 *             enough that pypilot's own short-arc choice is trivially
 *             the correct one, so the upstream bug cannot bite.
 *
 * This file only contains the geometry primitives + the FSM shell.
 * Wiring into apTackPort/apTackStar comes in Rev378.
 */

import type { VtTurnRecord } from "./vt-true-turn";
import type { SoftStartRecord } from "./vt-soft-start";

export type WindMode = "wind" | "true wind";

export type TackDirection = "port" | "starboard";

export type VirtualTackPhase =
  | "idle"
  | "preparing"   // Rev387: setup / mode-change arming, before any rotation
  | "turning"     // Rev387 (was "phase1"): driving compass intermediates
  | "handover"   // Rev387: within 20deg of final target, switching back to wind
  | "settling"   // Rev387 (new): wind mode set, waiting for AWA/TWA error < tol
  | "completed"  // Rev387 (was "done"): maneuver finished successfully
  | "cancelling" // Rev387 (new): abort requested, rollback in flight
  | "cancelled"  // Rev387 (was part of "abort"): user cancelled, rollback done
  | "failed";    // Rev387 (was part of "abort"): error / timeout, rollback best-effort

export interface TackGeometry {
  /** The signed source angle at tack start, radians. Positive = starboard. */
  angleStartRad: number;
  /** The signed source angle target after the tack, radians. */
  angleNewRad: number;
  /** Compass delta needed to rotate the hull, radians. Signed. Wrapped to (-pi, +pi]. */
  deltaHRad: number;
  /** Absolute compass heading at tack start, radians (0..2pi). */
  hStartRad: number;
  /** Absolute compass heading we want at the end of phase 1, radians (0..2pi). */
  hTargetRad: number;
  /** Phase 1 intermediate compass targets, radians (0..2pi), in order. */
  intermediatesRad: number[];
  /** Rev394: "tack" if the rotation crosses the BOW (through head to wind);
   *  "jibe" if it crosses the STERN. Derived from direction vs natural
   *  rotation sign — not from |AWA| vs 90°, which is wrong in long-arc
   *  cases (TACK STBD from AWA=+146° goes +292° CW crossing the bow and
   *  that's still a tack, not a jibe). */
  maneuverKind: "tack" | "jibe";
}

/** Cached geometry + runtime state for one virtual tack cycle. */
export interface VirtualTackState {
  /** Rev387: stable per-maneuver UUID so the visor can anchor its HUD
   *  and reject stale snapshots. */
  id: string;
  phase: VirtualTackPhase;
  windMode: WindMode | null;
  direction: TackDirection | null;
  geometry: TackGeometry | null;
  /** Index into geometry.intermediatesRad currently being driven. */
  stepIndex: number;
  startedAtMs: number;
  /** For rollback — mode + angle at tack start, so Abort can restore. */
  originalMode: WindMode | null;
  originalAngleRad: number | null;
  /** Last observed state.mode (for mode-change watchdog). */
  lastSeenModeChangeTargetAtMs: number;
  /** For phase 1 stuck detection. */
  phase1StepStartedAtMs: number;
  /** Rev387: last transition reason for the UI (timeout, user, error). */
  outcomeReason: string | null;
  /** Rev387: user-provided requestId for idempotent start. */
  requestId: string | null;
  /** Rev410 (Carlos, 2026-10-04, fix T.1-A): shortest-arc distance in
   *  degrees from current heading to the FINAL compass target of the
   *  rotation. Updated by `_runVirtualTack` after each intermediate step
   *  is reached. `null` while no reliable heading is available or before
   *  the FSM has driven the first step. The mirror HUD on the visor
   *  reads this instead of showing bare elapsed seconds. */
  remainingDeg: number | null;
  /** Rev506 (Carlos sea trial 2026-10-18): sailor nudges (±1/±10) during
   *  the manoeuvre move its FINAL destination instead of being rejected.
   *  Accumulated bow-relative correction in radians, positive = bow to
   *  starboard. `adjustVersion` bumps on every change so the running
   *  driver can re-aim. */
  adjustRad: number;
  adjustVersion: number;
  /** Rev880 (P1): the turn by the apparent and by the true wind, the one
   *  sailed, and the wind at the return to wind mode. Apparent wind mode
   *  only; null otherwise. */
  turn: VtTurnRecord | null;
  /** Rev905: soft start of a tack from close-hauled (src/vt-soft-start.ts):
   *  sailed or why not, and how it handed over. Null before the decision. */
  softStart: SoftStartRecord | null;
}

export const TWO_PI = Math.PI * 2;
export const DEG = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

/** Default thresholds — Carlos validated 2026-10-01. */
export const DEFAULT_PHASE_TOLERANCE_DEG = 20;
export const DEFAULT_PHASE1_SWITCH_DEG = 20;
export const DEFAULT_MAX_STEP_DEG = 170;
export const DEFAULT_MODE_SWITCH_SETTLE_MS = 150;
export const DEFAULT_MODE_SWITCH_TIMEOUT_MS = 500;
// Rev384 (Carlos, 2026-10-01): 60s was too long during harbour QA
// (moored boat never rotates → always timed out at 60s, cluttered the
// test cycle). 20s is enough for real sea trial steps (a close-hauled
// tack settles in 10-15s) while giving a fast abort in harbour.
export const DEFAULT_PHASE1_STEP_TIMEOUT_MS = 20_000;

/**
 * Normalize radians to [0, 2pi).
 * Works for arbitrarily negative or large inputs.
 */
export function normalizeTwoPi(rad: number): number {
  const r = rad % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

/**
 * Normalize radians to the signed (-pi, +pi] range.
 * Used for direction-aware deltas.
 */
export function normalizeSignedPi(rad: number): number {
  let r = ((rad + Math.PI) % TWO_PI) - Math.PI;
  // (-PI, +PI]: nudge -PI up to +PI so the result includes +PI, excludes -PI.
  if (r <= -Math.PI) r += TWO_PI;
  return r;
}

/**
 * Signed shortest-arc delta from `fromRad` to `toRad`, in (-pi, +pi].
 * Positive = clockwise (starboard).
 */
export function signedAngleDelta(fromRad: number, toRad: number): number {
  return normalizeSignedPi(toRad - fromRad);
}

/**
 * Core geometry primitive — returns everything the FSM needs to drive
 * phase 1 and phase 2.
 *
 * Convention (Signal K standard):
 *   - heading compass: 0 = north, increases clockwise.
 *   - angle (AWA or TWA) signed: positive = wind from STARBOARD.
 *   - A tack flips the sign of the wind-angle: angleNew = -angleStart.
 *   - Compass rotation needed: deltaH = angleStart - angleNew = 2 * angleStart.
 *     Positive deltaH = clockwise rotation (starboard tack from port tack).
 *
 * The explicit `direction` argument lets the caller force a side even
 * when the sign of `angleStartRad` is ambiguous near head-to-wind or
 * dead-downwind — in those cases we pick the magnitude from a conservative
 * fallback and the sign from `direction`.
 */
export function computeTackGeometry(opts: {
  angleStartRad: number;
  hStartRad: number;
  direction: TackDirection;
  maxStepDeg?: number;
  /** Rev416 (Carlos sea trial 2026-10-04, obs #12): if provided, use
   *  this value as the FINAL wind angle instead of the mirror
   *  `-angleStart`. Sailor can trim the destination (closer-hauled or
   *  bear away a few degrees) without having to nudge after the tack.
   *  Must stay in (-π, π]; otherwise the override is ignored. The
   *  compass delta is derived from the override, so maneuverKind
   *  classification stays consistent. */
  angleNewRadOverride?: number;
  /** Rev880 (P1): the compass turn by the true wind (src/vt-true-turn.ts)
   *  instead of the one from the wind angles. Used only when it turns the
   *  same way and is under a full circle; the final wind angle (handed to
   *  wind mode at the end) does not change. */
  deltaHRadOverride?: number;
}): TackGeometry {
  const maxStepRad = (opts.maxStepDeg ?? DEFAULT_MAX_STEP_DEG) * DEG;
  const dirSign = opts.direction === "starboard" ? +1 : -1;
  const hasOverride =
    typeof opts.angleNewRadOverride === "number"
    && Number.isFinite(opts.angleNewRadOverride)
    && Math.abs(opts.angleNewRadOverride) <= Math.PI;

  // Rev383 (Carlos, 2026-10-01): `direction` is the DIRECTION THE BOW
  // SWINGS TO, not the final amura. port = CCW rotation (delta_H < 0),
  // starboard = CW rotation (delta_H > 0). The compass delta magnitude
  // depends on whether the requested rotation side matches the natural
  // tack (cross the wind by the short arc) or forces a jibe (cross the
  // stern by the long arc).
  const angleStartSigned = normalizeSignedPi(opts.angleStartRad);
  const absStart = Math.abs(angleStartSigned);

  let angleNewRad: number;
  let deltaHRad: number;

  if (absStart < 15 * DEG) {
    // Near head-to-wind (in irons). The natural delta is tiny and its
    // sign is noisy; let the requested direction dictate the rotation,
    // and swing out to a defined 30deg amura on the OPPOSITE side so
    // the sailor exits irons cleanly.
    deltaHRad = dirSign * 30 * DEG;
    angleNewRad = angleStartSigned - deltaHRad;
  } else {
    // Normal case: a tack flips the sign of the wind angle so
    // angleNew = -angleStart, and the natural compass rotation is
    // naturalDelta = angleStart - angleNew = 2 * angleStart.
    angleNewRad = hasOverride
      ? normalizeSignedPi(opts.angleNewRadOverride as number)
      : -angleStartSigned;
    const naturalDelta = angleStartSigned - angleNewRad;
    if (Math.sign(naturalDelta) === dirSign) {
      // Natural tack rotation matches the requested side (short arc,
      // crosses the wind through the bow).
      deltaHRad = naturalDelta;
    } else {
      // Requested side is opposite the natural rotation → sailor wants
      // the LONG WAY around (crosses the stern = jibe). Both routes
      // reach the same final heading; this one just points the bow
      // where the button said it should go.
      deltaHRad = naturalDelta - Math.sign(naturalDelta) * TWO_PI;
    }
  }
  // Defensive cap: anything beyond a full circle is a degenerate input.
  if (deltaHRad > TWO_PI) deltaHRad -= TWO_PI;
  if (deltaHRad < -TWO_PI) deltaHRad += TWO_PI;
  const ov = opts.deltaHRadOverride;
  if (typeof ov === "number" && Number.isFinite(ov) && ov !== 0 && Math.abs(ov) < TWO_PI
      && Math.sign(ov) === Math.sign(deltaHRad)) {
    deltaHRad = ov;
  }

  const hStartRad = normalizeTwoPi(opts.hStartRad);
  const hTargetRad = normalizeTwoPi(hStartRad + deltaHRad);

  // Rev395 (Carlos, 2026-10-02, Round-3 GPT-Codex): the Rev394 classifier
  // confused "short arc" with "crosses bow". For |AWA_0| > 90° with the
  // direction that matches the natural rotation sign, the AWA sweep spans
  // more than 180° and crosses BOTH stern and bow — the classifier picked
  // the wrong one. Concrete case (QA 2026-10-01 T2): AWA_0=-174°, dir=port
  // → delta_H natural = -348° (long sweep CCW), AWA barre -174°→0°→+174°,
  // cruza PROA en θ=-174° → virada, NO trasluchada.
  //
  // Correct test: for the symmetric mirror maneuver, the direction we
  // requested determines whether the AWA sweep passes through 0 (bow) or
  // ±180 (stern) first. That is simply sign(AWA_0) === dirSign.
  //
  // Validated cases (unit tests below):
  //   AWA=-174°, port  → tack   (long arc CCW, crosses bow)
  //   AWA=-174°, stbd  → jibe   (short arc CW,  crosses stern)
  //   AWA=+120°, stbd  → tack   (long arc CW,  crosses bow)
  //   AWA=+120°, port  → jibe   (short arc CCW, crosses stern)
  //   AWA= +30°, stbd  → tack   (close-hauled, classic)
  //   AWA= +30°, port  → jibe   (long way round via stern)
  let maneuverKind: "tack" | "jibe";
  if (absStart < 15 * DEG) {
    // Near head-to-wind: we're exiting irons by rotating out on the
    // requested side. Always a tack regardless of sign noise.
    maneuverKind = "tack";
  } else {
    const sgnAWA = angleStartSigned === 0 ? dirSign : Math.sign(angleStartSigned);
    const crossesBow = sgnAWA === dirSign;
    maneuverKind = crossesBow ? "tack" : "jibe";
  }

  // Fractionate the rotation so no single step exceeds maxStepRad.
  // Pypilot in compass mode picks the SHORT arc automatically, so a
  // single-shot target with |delta| > 180deg would spin the hull the
  // wrong way; by capping steps at <=170deg we guarantee that pypilot's
  // short-arc choice ALWAYS matches our intended direction.
  const intermediatesRad = fractionateRotation({
    hStartRad,
    deltaHRad,
    maxStepRad,
  });

  return {
    angleStartRad: angleStartSigned,
    angleNewRad,
    deltaHRad,
    hStartRad,
    hTargetRad,
    intermediatesRad,
    maneuverKind,
  };
}

/**
 * Split a signed compass rotation into N consecutive intermediate
 * absolute heading targets, each one at most `maxStepRad` away from
 * the previous. The final element always equals the overall target.
 *
 * Guaranteed:
 *   - All intermediates are in [0, 2pi).
 *   - The intermediate chain monotonically advances by `sign(deltaH)` in
 *     unwrapped terms, so pypilot's short-arc choice in compass mode
 *     agrees with the sign at every step.
 *   - For |deltaH| <= maxStep the result is a single element.
 */
export function fractionateRotation(opts: {
  hStartRad: number;
  deltaHRad: number;
  maxStepRad: number;
}): number[] {
  const { hStartRad, deltaHRad, maxStepRad } = opts;
  if (maxStepRad <= 0) {
    throw new Error("fractionateRotation: maxStepRad must be > 0");
  }
  const out: number[] = [];
  const absDelta = Math.abs(deltaHRad);
  if (absDelta < 1e-6) return out;

  const sign = deltaHRad >= 0 ? +1 : -1;
  const n = Math.ceil(absDelta / maxStepRad);
  for (let i = 1; i <= n; i++) {
    const stepMag = Math.min(i * maxStepRad, absDelta);
    const h = normalizeTwoPi(hStartRad + sign * stepMag);
    out.push(h);
  }
  return out;
}

/**
 * Initial state for a fresh virtual tack cycle. The FSM owner (the
 * autopilot provider in Rev378) seeds this and then advances it from
 * its periodic tick.
 */
export function makeInitialState(): VirtualTackState {
  return {
    id: "",
    phase: "idle",
    windMode: null,
    direction: null,
    geometry: null,
    stepIndex: 0,
    startedAtMs: 0,
    originalMode: null,
    originalAngleRad: null,
    lastSeenModeChangeTargetAtMs: 0,
    phase1StepStartedAtMs: 0,
    outcomeReason: null,
    requestId: null,
    remainingDeg: null,
    adjustRad: 0,
    adjustVersion: 0,
    turn: null,
    softStart: null,
  };
}

/** Rev506: largest total nudge accepted during one manoeuvre. */
export const MAX_TACK_ADJUST_RAD = 60 * DEG;

/** Rev511 (Carlos sea trial 2026-10-18 18:11:44): a second tap on the
 *  same button after a cancelled tack, with the wind now on the other
 *  bow, asked for a 278 deg gybe from close-hauled in 25 kn. A gybe the
 *  long way (rotation > 180 deg, only possible from |AWA| < 90) needs an
 *  explicit confirmation. Normal gybes from a run/broad reach and long
 *  tacks from downwind are unaffected. */
export function needsLongJibeConfirm(g: Pick<TackGeometry, "maneuverKind" | "deltaHRad">): boolean {
  return g.maneuverKind === "jibe" && Math.abs(g.deltaHRad) > Math.PI;
}

/** Rev506: final compass heading of the rotation phase after the
 *  sailor's nudges. Bow to starboard = heading increases. */
export function adjustedFinalCompassRad(g: TackGeometry, adjustRad: number): number {
  return normalizeTwoPi(g.hTargetRad + adjustRad);
}

/** Rev506: final wind-angle target after the sailor's nudges. Turning the
 *  bow +d to starboard lowers the (SK-signed) wind angle by d, same rule
 *  the visor uses for wind-mode nudges (modeSign = -1). */
export function adjustedFinalWindRad(g: TackGeometry, adjustRad: number): number {
  return normalizeSignedPi(g.angleNewRad - adjustRad);
}

/** Rev506: accumulate one nudge, clamped to ±MAX_TACK_ADJUST_RAD. */
export function accumulateTackAdjust(currentRad: number, deltaRad: number): number {
  const next = currentRad + deltaRad;
  return Math.max(-MAX_TACK_ADJUST_RAD, Math.min(MAX_TACK_ADJUST_RAD, next));
}

/**
 * Rev407 (Carlos sea trial 2026-10-03, audit H): after each step
 * reached, recompute the remaining intermediates from the REAL heading
 * (not from the pre-computed plan). This solves the bug where a 20° step
 * tolerance combined with a 170° step size left the next planned target
 * at up to 190° of real heading — pypilot would then pick the SHORT arc
 * (170°) in the WRONG direction. We rebuild the remaining chain from
 * `hNow` to `finalCompassTargetRad`, respecting the originally requested
 * rotation sign (so we don't quietly swap to the long way round when the
 * sailor asked for port).
 *
 * All inputs in radians. Returns an array of absolute compass headings
 * in [0, 2π). Empty array when no further steps are needed (|arc| < 1e-6).
 */
/**
 * Rev414 (Carlos sea trial 2026-10-03, audit Commit 4): EMA step for
 * the AWA sampled during settling. Takes the previous EMA state and
 * a fresh sample, returns the new EMA. `null` previous means "first
 * sample — seed the EMA directly".
 *
 * `normalizeSignedPi` on the delta is mandatory: without it the EMA
 * diverges when the sample crosses ±π (apparent wind can wrap when
 * the boat points head-to-wind). The result is wrapped back into
 * (-π, +π] for consistency.
 *
 * Rev415 (Carlos sea trial 2026-10-04, obs #3): extracted to a pure
 * function so settling behaviour is unit-testable; the AWA settling
 * loop in autopilot-provider.ts now calls this helper.
 */
export function awaEmaStep(prevEmaRad: number | null, sampleRad: number, alpha: number): number {
  if (prevEmaRad === null) return normalizeSignedPi(sampleRad);
  const delta = normalizeSignedPi(sampleRad - prevEmaRad);
  return normalizeSignedPi(prevEmaRad + alpha * delta);
}

/** Rev532: past the final by up to this much = arrived (no 360). */
export const OVERSHOOT_ARRIVED_DEG = 30;

export function recomputeRemainingIntermediates(opts: {
  hNowRad: number;
  finalCompassTargetRad: number;
  originalDeltaSign: number;
  maxStepRad?: number;
  /** Rev532: only the final step is left. A wrong-sign arc is then an
   *  overshoot; earlier in the plan it is a requested long way round. */
  lastLeg?: boolean;
}): number[] {
  const { hNowRad, finalCompassTargetRad, originalDeltaSign } = opts;
  const maxStepRad = opts.maxStepRad ?? DEFAULT_MAX_STEP_DEG * DEG;
  // Signed shortest arc from hNow to finalCompassTargetRad in (-π, π].
  let signedArc = normalizeSignedPi(finalCompassTargetRad - hNowRad);
  // If the short arc has the wrong sign (barco se pasó o va al revés),
  // force the LONG way round in the originally requested direction.
  // Rev532 (Gemini audit #4): except for a small overshoot (the hull
  // swung a little past the final, or the sailor's -10 moved the final
  // behind the bow): that is "arrived", not a full extra circle.
  if (originalDeltaSign !== 0 && Math.sign(signedArc) !== originalDeltaSign && signedArc !== 0) {
    if (opts.lastLeg && Math.abs(signedArc) <= OVERSHOOT_ARRIVED_DEG * DEG) return [];
    signedArc = signedArc > 0 ? signedArc - TWO_PI : signedArc + TWO_PI;
  }
  if (Math.abs(signedArc) < 1e-6) return [];
  const stepsNeeded = Math.ceil(Math.abs(signedArc) / maxStepRad);
  const perStep = signedArc / stepsNeeded;
  const out: number[] = [];
  for (let i = 1; i <= stepsNeeded; i++) {
    out.push(normalizeTwoPi(hNowRad + perStep * i));
  }
  return out;
}

/**
 * Convenience: did the hull reach the current phase-1 intermediate
 * within `toleranceDeg`? Compared on the signed shortest arc so
 * wrap-around at 0/360 is handled.
 */
export function isAtTarget(opts: {
  hNowRad: number;
  hTargetRad: number;
  toleranceDeg?: number;
}): boolean {
  const tol = (opts.toleranceDeg ?? DEFAULT_PHASE_TOLERANCE_DEG) * DEG;
  return Math.abs(signedAngleDelta(opts.hNowRad, opts.hTargetRad)) <= tol;
}

/**
 * Convenience: has the current wind-source angle converged on the
 * tack target angle within `toleranceDeg`? Used in phase 2 to decide
 * when the overall maneuver is done.
 */
export function isWindConverged(opts: {
  angleNowRad: number;
  angleTargetRad: number;
  toleranceDeg?: number;
}): boolean {
  const tol = (opts.toleranceDeg ?? DEFAULT_PHASE_TOLERANCE_DEG) * DEG;
  return (
    Math.abs(signedAngleDelta(opts.angleNowRad, opts.angleTargetRad)) <= tol
  );
}

/** Rev857 (QA 2026-12-05 23:49:37): how /virtual-tack/start answers a
 *  refusal. 409 only when a tack is still closing (the visor retries that
 *  for 5 s); anything waiting will not fix (pilot in compass or off, no
 *  fresh wind or heading) is 422, so the visor says why at once instead
 *  of retrying ten times. */
export function vtStartRefusal(message: string): { status: 409 | 422; code: "busy" | "not_wind_mode" | "refused" } {
  if (/already active|superseded/.test(message)) return { status: 409, code: "busy" };
  if (/only valid in wind modes/.test(message)) return { status: 422, code: "not_wind_mode" };
  return { status: 422, code: "refused" };
}
