// Rev865 (Carlos 2026-12-07): close-hauled helpers for Smart Pilot.
// Design: docs/_diseno_salida_virada_2026-12-07.md,
// docs/_diseno_antirolada_cenida_2026-12-07.md, reviewed by Gemini
// (docs/_cruce_revision_salida_virada_antirolada_2026-12-07.md).
//
// 1. Tack exit by speed. A tack from 33 deg AWA to the mirror 33 deg stalls
//    the boat: at 3.5 kn the apparent wind is almost the true wind. The
//    tack ends at a wider angle (41 deg by default) and closes back to the
//    entry angle as the boat speed (log) comes back.
// 2. Anti-header. Very close-hauled, a sudden header can push the bow
//    through the wind and back the genoa. Below 40 deg AWA a fast falling
//    AWA makes the commanded angle jump outward (the "kick"); pypilot then
//    puts on the rudder through its own loop. First in shadow mode: it only
//    reports what it would have done.
// 3. Backed. If the bow has crossed and the boat has stopped there is no
//    automatic way out: loud alarm only. In active mode our own kick is
//    taken back; no mode change, never disengage.
//
// ONE controller, the only writer of the commanded angle for these
// features, so the tack-exit ramp and a kick never fight.
//
// Everything is computed per tack ("normalised"): sign = +1 when the
// commanded angle is >= 0 (wind from starboard), -1 otherwise; a normalised
// angle is angle * sign. 33 deg is +33 on both tacks, a header moves it
// toward 0 and a bow that crossed the wind makes it negative. Never abs():
// abs(-5) would hide a crossed bow. Bearing away = larger normalised angle.
//
// Pure logic: fed every tick (~5 Hz) with fresh-or-null readings, no I/O.

export type AntiHeaderMode = "off" | "shadow" | "active";
export type TackExitMode = "auto" | "manual";

export interface CloseHauledOptions {
  tackExitEnabled: boolean;
  /** Carlos 2026-12-08: "auto" = the wind triangle decides, never under
   *  tackExitAwaDeg; "manual" = exactly tackExitAwaDeg. */
  tackExitMode: TackExitMode;
  /** Apparent wind angle the tack ends at in manual; the minimum in auto. */
  tackExitAwaDeg: number;
  /** The ramp ends when the log is back at this % of the pre-tack speed. */
  tackExitRecoverPct: number;
  antiHeaderMode: AntiHeaderMode;
  /** Below this AWA the genoa is about to back (per boat; Tunatunes 25). */
  antiHeaderCriticalDeg: number;
  /** Largest kick (emergency); the smaller ones scale from it. */
  antiHeaderKickDeg: number;
}

export const CLOSE_HAULED_DEFAULTS: CloseHauledOptions = {
  tackExitEnabled: false,
  tackExitMode: "auto",
  // Carlos 2026-12-08: under 45 the boat stops after a tack ("37 ni de
  // coña"); 30 AWA close-hauled comes from momentum, not from what a slow
  // boat can point.
  tackExitAwaDeg: 45,
  tackExitRecoverPct: 85,
  antiHeaderMode: "shadow",
  antiHeaderCriticalDeg: 20,
  antiHeaderKickDeg: 20,
};

// ---- constants (see the design docs for the reasoning) ----
export const ZONE_ENTER_DEG = 40;          // close-hauled below this AWA...
export const ZONE_EXIT_DEG = 45;           // ...until above this one
export const CLOSE_HAULED_MAX_ENTRY_DEG = 60; // a tack from wider is not upwind
export const TRUE_WIND_EXIT_PLUS_DEG = 4;  // true wind mode: entry TWA + 4
export const V_REF_WINDOW_MS = 30_000;
export const V_AVG_WINDOW_MS = 5_000;
export const V_DENOM_MIN_KN = 0.8;
export const RAMP_CLOSE_DEG_S = 1.0;
export const RAMP_REOPEN_DEG_S = 0.3;
export const RAMP_REOPEN_DROP_KN = 0.8;
// (Carlos 2026-12-08: never by time - "el tiempo no significa nada". Log,
// else GPS; with no speed at all the ramp holds.)
// Auto exit: keep the true wind angle this much wider than before the tack
// at half the speed (wind triangle); light air gives a wider exit.
export const AUTO_EXIT_TWA_PLUS_DEG = 5;
export const AUTO_EXIT_SPEED_FRACTION = 0.5;
export const AUTO_EXIT_MAX_DEG = 70;
export const RAMP_MAX_MS = 120_000;
export const WRITE_STEP_DEG = 0.5;
// Gemini code review: a time window after our writes hid the sailor's +-1
// while a ramp kept writing, and a late echo looked like the sailor. Now the
// command is compared with every angle we wrote in the last 3.5 s (and the
// one before our first write): anything else is the sailor.
export const OWN_WINDOW_MS = 3_500;
export const OWN_TOL_DEG = 0.35;
export const WRITE_MAX_N_DEG = 90;          // never written past a beam reach
export const TRUE_WIND_MAX_CMD_DEG = 75;    // true wind: upwind commands only
export const MIN_AWS_KN = 3;                // no wind, no header
export const GAP_FULL_RESET_MS = 3_000;     // gap 1-3 s: keep the filtered value
export const FAST_HOLD_MS = 5_000;          // a tack that barely slowed...
export const FAST_MIN_ELAPSED_MS = 8_000;   // ...closes after these
export const CRITICAL_CMD_MARGIN_DEG = 3;   // critical never above command - 3
// Sail of 2026-12-08 14:32: during the head-to-wind manoeuvre (commanded 0)
// for the sails, a kick of 20 deg. A command this close is deliberate: the
// protection stays out of it.
export const MIN_CMD_DEG = 17;              // EMERGENCY_DEG (14) + 3
export const POST_TACK_GRACE_MS = 4_000;
// GPT review: pypilot can call a tack done with the bow still in the wind
// (tack.threshold). After the 4 s the protection waits for the AWA to settle
// on the new tack (above critical + 3), 15 s at most.
export const POST_TACK_GRACE_MAX_MS = 15_000;
export const AWA_TAU_S = 0.6;
export const RATE_WINDOW_MS = 1_000;
export const PERSIST_MS = 400;
export const DATA_GAP_MS = 1_000;          // longer gap: forget derivatives
export const ROLL_VETO_DEG_S = 8;
export const BEARAWAY_VETO_DEG_S = 3;
export const EMERGENCY_DEG = 14;
export const RELATIVE_DROP_DEG = 10;
export const RELATIVE_RATE_DEG_S = -4;
export const PREDICT_S = 1.5;
export const LULL_AWS_DROP = 0.25;
export const LULL_WINDOW_MS = 3_000;
export const LULL_KICK_MAX_DEG = 10;
export const KICK_CUT_BEARAWAY_DEG_S = 4;
export const KICK_CUT_KEEP_DEG = 6;
export const KICK_RETURN_DEG_S = 1.5;
export const KICK_RETURN_MARGIN_DEG = 5;
export const KICK_MAX_MS = 30_000;
export const SHADOW_COOLDOWN_MS = 5_000;
export const BACKED_DEG = -8;
export const BACKED_HOLD_MS = 2_000;
export const BACKED_HOLD_NO_LOG_MS = 4_000;
export const BACKED_STW_KN = 2.5;
export const FROZEN_WINDOW_MS = 5_000;
// Gemini (2nd review): the vane gives whole degrees and is damped; in steady
// wind and flat water it can sit on 33 for 5 s and be fine. Frozen only if
// the boat moved meanwhile (turned > 2 deg or rolled) and the vane did not.
export const FROZEN_MIN_TURN_DEG = 2;
export const FROZEN_MIN_ROLL_RMS = 1.5;

export interface CloseHauledInput {
  nowMs: number;
  engaged: boolean;
  /** pypilot mode ("wind", "true wind", ...). */
  mode: string | null;
  /** pypilot's commanded angle (its own frame), null if unknown. */
  cmdDeg: number | null;
  /** Measured apparent wind angle in pypilot's frame, fresh or null. */
  awaDeg: number | null;
  /** Apparent wind speed (kn), fresh or null. */
  awsKn: number | null;
  /** Heading rate (deg/s, + = turning to starboard), fresh or null. */
  yawRateDegS: number | null;
  /** Roll rate (deg/s), fresh or null. */
  rollRateDegS: number | null;
  /** Speed through water (kn), fresh or null. Never SOG (current). */
  stwKn: number | null;
  /** A tack (native or virtual) is in progress. */
  tackBusy: boolean;
}

export type CloseHauledEvent =
  | { kind: "exit-start"; outDeg: number; inDeg: number; byLog: boolean }
  | { kind: "exit-done"; deg: number }
  | { kind: "exit-hold"; deg: number }
  | { kind: "exit-cancel"; why: string; cmdDeg?: number; ownDeg?: number | null }
  | { kind: "kick"; shadow: boolean; level: KickLevel; kickDeg: number; awaDeg: number; rateDegS: number; fromDeg: number; toDeg: number }
  | { kind: "kick-done"; deg: number }
  | { kind: "kick-cancel"; why: string; cmdDeg?: number; ownDeg?: number | null }
  | { kind: "backed"; shadow: boolean; awaDeg: number; stwKn: number | null }
  | { kind: "vane-frozen" };

export type KickLevel = "predict" | "critical" | "emergency";

export interface CloseHauledOutput {
  /** Commanded angle to write (pypilot frame), or null. */
  writeDeg: number | null;
  events: CloseHauledEvent[];
}

type Phase = "idle" | "exit" | "kick" | "backed";

/**
 * Auto tack-exit angle (apparent, deg): from the apparent wind before the
 * tack (angle, speed) and the boat speed, the true wind; then the apparent
 * angle that gives a true wind angle AUTO_EXIT_TWA_PLUS_DEG wider at half the
 * speed. Never under floorDeg. Null without the data.
 */
export function autoExitAwaDeg(awaInDeg: number, awsKn: number | null, vKn: number | null, floorDeg: number): number | null {
  if (awsKn == null || vKn == null || !(awsKn > 0) || !(vKn >= 0)) return null;
  const a = Math.abs(awaInDeg) * Math.PI / 180;
  const x = awsKn * Math.cos(a) - vKn, y = awsKn * Math.sin(a);
  const tws = Math.hypot(x, y);
  if (!(tws > 0.5)) return null;
  const twa = Math.atan2(y, x) + AUTO_EXIT_TWA_PLUS_DEG * Math.PI / 180;
  const v2 = vKn * AUTO_EXIT_SPEED_FRACTION;
  const out = Math.atan2(tws * Math.sin(twa), tws * Math.cos(twa) + v2) * 180 / Math.PI;
  return clamp(Math.max(floorDeg, out), floorDeg, AUTO_EXIT_MAX_DEG);
}

function norm180(d: number): number {
  return ((d % 360) + 540) % 360 - 180;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

export class CloseHauled {
  private o: CloseHauledOptions;

  private phase: Phase = "idle";
  private lastTs: number | null = null;
  private wasEngagedWind = false;
  private lastMode: string | null = null;
  private lastSign: number | null = null;

  // tack tracking
  private wasTackBusy = false;
  private tackStart: { inN: number; vRef: number | null; mode: string; oldSign: number; restoreN: number | null; autoOut: number | null } | null = null;
  /** Tack finished: waiting (max 3 s) for the command to show the new side. */
  private pending: { inN: number; vRef: number | null; mode: string; newSign: number; until: number; restoreN: number | null; autoOut: number | null } | null = null;
  private graceUntil = 0;
  private graceMaxUntil = 0;
  private stwHist: { ts: number; v: number }[] = [];

  // our writes
  private lastWriteN: number | null = null;
  /** Angles we wrote (and the one before our first write) still possibly
   *  on their way back from pypilot: anything else is the sailor. */
  private own: { n: number; ts: number; pre: boolean }[] = [];
  private sign = 1;

  // exit ramp
  private ramp: {
    inN: number; outN: number; curN: number; vRef: number | null;
    vMin: number; vPeak: number; startTs: number; byLog: boolean; timeFromN: number; timeStartTs: number;
    fastSince: number | null;
  } | null = null;

  // anti-header signal
  private emaN: number | null = null;
  private emaHist: { ts: number; v: number }[] = [];
  private awsHist: { ts: number; v: number }[] = [];
  private lastAwaTs: number | null = null;
  private inZone = false;
  private condSince: number | null = null;
  private condLevel: KickLevel | null = null;
  private lastShadowTs = 0;
  private lastShadowLevel: KickLevel | null = null;
  private rawHist: { ts: number; v: number }[] = [];
  private motionHist: { ts: number; yaw: number; roll: number; dt: number }[] = [];
  private frozen = false;

  // kick
  private kick: { baseN: number; kickN: number; curN: number; level: KickLevel; startTs: number; cut: boolean; returning: boolean } | null = null;

  // backed
  private backedSince: number | null = null;
  private backedFired = false;

  constructor(opts: Partial<CloseHauledOptions> = {}) {
    this.o = { ...CLOSE_HAULED_DEFAULTS, ...opts };
  }

  update(patch: Partial<CloseHauledOptions>): void {
    this.o = { ...this.o, ...patch };
    // a ramp paused under a kick must not come back either
    if (!this.o.tackExitEnabled) {
      this.ramp = null;
      if (this.phase === "exit") this._toIdle();
    }
    if (this.o.antiHeaderMode !== "active" && this.phase === "kick") {
      this.kick = null;
      if (this.ramp) this.phase = "exit"; else this._toIdle();
    }
  }

  getOptions(): Readonly<CloseHauledOptions> { return this.o; }

  /** Public snapshot for the visor / diagnostics. */
  status(): { phase: Phase; inZone: boolean; frozen: boolean; awaN: number | null } {
    return { phase: this.phase, inZone: this.inZone, frozen: this.frozen, awaN: this.emaN };
  }

  reset(): void {
    this.phase = "idle";
    this.ramp = null;
    this.kick = null;
    this.tackStart = null;
    this.pending = null;
    this.lastWriteN = null;
    this.own = [];
    this._resetSignal(true);
    this.awsHist = [];
    this.inZone = false;
    this.backedSince = null;
    this.backedFired = false;
    this.lastMode = null;
    this.lastSign = null;
    this.graceUntil = 0;
    this.graceMaxUntil = 0;
  }

  tick(i: CloseHauledInput): CloseHauledOutput {
    const out: CloseHauledOutput = { writeDeg: null, events: [] };
    const now = i.nowMs;
    const dt = this.lastTs == null ? 0.2 : clamp((now - this.lastTs) / 1000, 0, 2);
    this.lastTs = now;

    if (i.stwKn != null) this.stwHist.push({ ts: now, v: i.stwKn });
    this.stwHist = this.stwHist.filter((s) => now - s.ts <= V_REF_WINDOW_MS);

    const mode = String(i.mode || "").toLowerCase();
    const windMode = mode === "wind" || mode === "true wind";
    // Sail of 2026-12-08: a virtual tack steers in compass mode for a while.
    // Leaving wind mode then must not forget the tack in progress (the exit
    // never started after a virtual tack).
    if (i.engaged && !windMode && (i.tackBusy || this.wasTackBusy) && this.tackStart) {
      this.wasTackBusy = i.tackBusy;
      if (!i.tackBusy) this.tackStart = null;   // ended outside wind mode
      this._resetSignal(true);
      return out;
    }
    if (!i.engaged || !windMode) {
      if (this.wasEngagedWind) this.reset();
      this.wasEngagedWind = false;
      this.wasTackBusy = i.tackBusy;
      return out;
    }
    this.wasEngagedWind = true;
    // wind <-> true wind: the commanded angle changes meaning. Stop.
    if (this.lastMode != null && mode !== this.lastMode) {
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "mode" });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "mode" });
      this.ramp = null; this.kick = null; this.pending = null;
      this._toIdle();
      this._resetSignal(true);
    }
    this.lastMode = mode;

    // ---- tacks ----
    if (i.tackBusy && !this.wasTackBusy) {
      // the sailor's angle (not a ramp or kick value), its side, the speed
      // before it (two tacks in a row keep the first reference)
      const busy = this.ramp != null || this.kick != null;
      const entry = this.ramp ? this.ramp.inN
        : this.kick ? this.kick.baseN
        : (i.cmdDeg != null ? Math.abs(norm180(i.cmdDeg)) : null);
      const oldSign = i.cmdDeg != null ? (norm180(i.cmdDeg) >= 0 ? 1 : -1) : this.sign;
      const mean = this._mean(this.stwHist, now, V_REF_WINDOW_MS);
      const vRef = this.ramp && this.ramp.vRef != null ? Math.max(this.ramp.vRef, mean ?? 0) : mean;
      const vNowStart = this._mean(this.stwHist, now, V_AVG_WINDOW_MS);
      const autoOut = entry != null ? autoExitAwaDeg(entry, i.awsKn, vNowStart, this.o.tackExitAwaDeg) : null;
      this.tackStart = entry != null ? { inN: entry, vRef, mode, oldSign, restoreN: busy ? entry : null, autoOut } : null;
      this.pending = null;
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "new tack" });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "tack" });
      this.ramp = null; this.kick = null;
      this._toIdle();
    }
    if (i.tackBusy) {
      this.wasTackBusy = true;
      this._resetSignal(true);
      return out;
    }
    const tackJustDone = this.wasTackBusy;
    this.wasTackBusy = false;

    if (i.cmdDeg == null) return out;
    const cmd = norm180(i.cmdDeg);

    if (tackJustDone) {
      this.graceUntil = now + POST_TACK_GRACE_MS;
      this.graceMaxUntil = now + POST_TACK_GRACE_MAX_MS;
      this._resetSignal(true);
      const ts = this.tackStart;
      this.tackStart = null;
      // SAFETY: the new side is the opposite of the old one, and nothing is
      // written until pypilot's command shows it ("tack done" can arrive
      // before the mirrored command). A command that never changes side =
      // the tack was aborted.
      if (ts && ts.mode === mode) {
        this.pending = { inN: ts.inN, vRef: ts.vRef, mode, newSign: -ts.oldSign, until: now + 3000, restoreN: ts.restoreN, autoOut: ts.autoOut };
      }
    }
    if (this.pending) {
      const pe = this.pending;
      if (mode !== pe.mode || now > pe.until) {
        // aborted tack: same side; do not keep the protection off for 15 s
        this.pending = null;
        this.graceMaxUntil = 0;
      } else if ((cmd >= 0 ? 1 : -1) === pe.newSign && Math.abs(cmd) > 1) {
        this.pending = null;
        this._setSign(pe.newSign);
        // the 4 s count from the command on the new side (Gemini 2nd review)
        this.graceUntil = Math.max(this.graceUntil, now + POST_TACK_GRACE_MS);
        const inN = pe.inN;
        const outN = mode !== "wind" ? inN + TRUE_WIND_EXIT_PLUS_DEG
          : this.o.tackExitMode === "manual" ? this.o.tackExitAwaDeg
          : Math.max(this.o.tackExitAwaDeg, pe.autoOut ?? this.o.tackExitAwaDeg);
        if (this.o.tackExitEnabled && inN < CLOSE_HAULED_MAX_ENTRY_DEG && outN > inN + 0.5) {
          const vNow = i.stwKn;   // the latest reading: the 5 s mean still holds pre-tack speed
          const byLog = pe.vRef != null && vNow != null;
          this.ramp = {
            inN, outN, curN: outN, vRef: pe.vRef, vMin: vNow ?? 0, vPeak: vNow ?? 0,
            startTs: now, byLog, timeFromN: outN, timeStartTs: now, fastSince: null,
          };
          this.phase = "exit";
          this._beginOwn(cmd * this.sign, now);
          this._write(out, outN, now, true);
          out.events.push({ kind: "exit-start", outDeg: outN, inDeg: inN, byLog });
          return out;
        }
        if (pe.restoreN != null && Math.abs(cmd * this.sign - pe.restoreN) > WRITE_STEP_DEG) {
          // tacked during a kick or a ramp: pypilot mirrored OUR angle; the
          // new tack gets the sailor's
          this._write(out, pe.restoreN, now, true);
          this.lastWriteN = null;
          return out;
        }
      } else {
        return out;   // still waiting for the new side
      }
    }

    // ---- side: ours while we drive, otherwise the command's ----
    if (!((this.phase === "exit" || this.phase === "kick") && this.lastWriteN != null)) {
      this._setSign(cmd >= 0 ? 1 : -1);
    }
    const cmdN = cmd * this.sign;

    // ---- the sailor took over? (a command that is none of ours) ----
    if ((this.phase === "exit" || this.phase === "kick") && this.lastWriteN != null && !this._isOwn(cmdN, now)) {
      // what was seen and what we had written, to tell a real order from a
      // false one in the logs
      const diag = { cmdDeg: Math.round(cmd * 10) / 10, ownDeg: this.lastWriteN };
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "sailor", ...diag });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "sailor", ...diag });
      this.ramp = null; this.kick = null;
      this._toIdle();
      this._setSign(cmd >= 0 ? 1 : -1);
    }

    // ---- wind signal ----
    const sig = this._signal(i, now, dt, out);
    // Only close-hauled / close reach commands are ours to watch: downwind
    // the vane swinging across the stern must never look like a header.
    const upwindCmd = cmdN >= MIN_CMD_DEG && cmdN < (mode === "wind" ? CLOSE_HAULED_MAX_ENTRY_DEG : TRUE_WIND_MAX_CMD_DEG);
    if (!upwindCmd && this.phase === "idle") { this.inZone = false; this.backedSince = null; }
    const windOk = i.awsKn == null || i.awsKn >= MIN_AWS_KN;
    const c = this._critical(cmdN, mode);
    const settled = now >= this.graceUntil
      && (this.graceMaxUntil === 0 || now >= this.graceMaxUntil || (sig != null && sig.emaN > c + 3));
    if (settled) this.graceMaxUntil = 0;
    const watch = this.o.antiHeaderMode !== "off" && sig != null && settled && !this.frozen && windOk
      && (upwindCmd || this.phase !== "idle");

    // ---- backed (crossed and stopped) ----
    if (watch && sig) {
      if (sig.emaN < BACKED_DEG) {
        if (this.backedSince == null) this.backedSince = now;
        const held = now - this.backedSince;
        const stopped = i.stwKn != null ? (i.stwKn < BACKED_STW_KN && held >= BACKED_HOLD_MS) : held >= BACKED_HOLD_NO_LOG_MS;
        if (stopped && !this.backedFired) {
          this.backedFired = true;
          const shadow = this.o.antiHeaderMode === "shadow";
          out.events.push({ kind: "backed", shadow, awaDeg: sig.emaN, stwKn: i.stwKn });
          if (!shadow) {
            // alarm only, no mode change (Carlos 07-12, as GPT proposed);
            // only our own kick is taken back
            if (this.kick) this._write(out, this.kick.baseN, now, true);
            this.ramp = null; this.kick = null;
            this.phase = "backed";
            this.lastWriteN = null; this.own = [];
          }
          return out;
        }
      } else {
        this.backedSince = null;
        if (sig.emaN > 0) {
          this.backedFired = false;
          if (this.phase === "backed") this._toIdle();
        }
      }
    }
    if (this.phase === "backed") return out;

    // ---- anti-header ----
    if (watch && sig) {
      const lvl = this._riskLevel(i, sig, cmdN, mode, c);
      if (lvl) {
        if (this.condLevel == null || this._rank(lvl) > this._rank(this.condLevel)) this.condLevel = lvl;
        if (this.condSince == null) this.condSince = now;
      } else { this.condSince = null; this.condLevel = null; }
      // an emergency skips the 0.4 s only on an established signal (not on
      // the first sample after a gap)
      const confirmed = this.condSince != null && (now - this.condSince >= PERSIST_MS || (lvl === "emergency" && sig.rateOk));
      if (confirmed && this.condLevel) {
        const level = this.condLevel;
        let kickDeg = this._kickFor(level);
        if (this._lull(now)) kickDeg = Math.min(kickDeg, LULL_KICK_MAX_DEG);
        if (this.o.antiHeaderMode === "shadow") {
          const higher = this.lastShadowLevel != null && this._rank(level) > this._rank(this.lastShadowLevel);
          if (now - this.lastShadowTs >= SHADOW_COOLDOWN_MS || higher) {
            this.lastShadowTs = now;
            this.lastShadowLevel = level;
            out.events.push({ kind: "kick", shadow: true, level, kickDeg, awaDeg: sig.emaN, rateDegS: sig.rateN, fromDeg: cmdN, toDeg: cmdN + kickDeg });
            this.condSince = null; this.condLevel = null;
          }
        } else {
          const k = this.kick;
          const baseN = k ? k.baseN : (this.phase === "exit" && this.ramp ? this.ramp.curN : cmdN);
          const toN = baseN + kickDeg;
          // new kick, a bigger one, or a new header while the last one was
          // coming back / had been cut: kick again from the sailor's angle
          const again = !k || toN > k.curN + WRITE_STEP_DEG;
          if (again) {
            if (!this.kick) this._beginOwn(cmdN, now);
            this.kick = { baseN, kickN: kickDeg, curN: toN, level, startTs: now, cut: false, returning: false };
            this.phase = "kick";
            this._write(out, toN, now, true);
            out.events.push({ kind: "kick", shadow: false, level, kickDeg, awaDeg: sig.emaN, rateDegS: sig.rateN, fromDeg: baseN, toDeg: toN });
            this.condSince = null; this.condLevel = null;
            return out;
          }
        }
      }
    }

    // ---- kick in progress: cut early, then return ----
    if (this.phase === "kick" && this.kick) {
      const k = this.kick;
      if (!sig) return out;   // no fresh wind: pypilot holds the kick; wait
      if (this.frozen) {
        k.returning = true;   // the vane is dead: nothing to protect from, go back
      } else {
        const bearAway = i.yawRateDegS != null ? -i.yawRateDegS * this.sign : null;
        if (!k.cut && bearAway != null && bearAway > KICK_CUT_BEARAWAY_DEG_S && sig.rateN >= 0) {
          k.cut = true;
          const cutTo = mode === "wind" ? Math.max(k.baseN + KICK_CUT_KEEP_DEG, sig.emaN + 3) : k.baseN + KICK_CUT_KEEP_DEG;
          if (cutTo < k.curN) { k.curN = cutTo; this._write(out, cutTo, now, true); }
        }
        const safe = sig.emaN > c + KICK_RETURN_MARGIN_DEG && sig.rateN >= 0;
        const risky = sig.emaN < c + 2 || sig.rateN < -1;
        if (safe || now - k.startTs > KICK_MAX_MS) k.returning = true;
        else if (k.returning && risky) k.returning = false;   // a new header: stop coming back
      }
      if (k.returning) {
        const next = Math.max(k.baseN, k.curN - KICK_RETURN_DEG_S * dt);
        k.curN = next;
        if (next <= k.baseN + 0.01) {
          this._write(out, k.baseN, now, true);
          out.events.push({ kind: "kick-done", deg: k.baseN });
          this.kick = null;
          if (this.ramp) { this.ramp.curN = k.baseN; this.phase = "exit"; }
          else this._toIdle();
        } else this._write(out, next, now);
      }
      return out;
    }

    // ---- tack exit ramp ----
    if (this.phase === "exit" && this.ramp) {
      const r = this.ramp;
      const v = this._mean(this.stwHist, now, V_AVG_WINDOW_MS);
      let target: number;
      if (v != null && r.vRef != null) {
        r.vMin = Math.min(r.vMin, v);
        r.vPeak = Math.max(r.vPeak, v);
        const goal = (this.o.tackExitRecoverPct / 100) * r.vRef;
        const denom = Math.max(V_DENOM_MIN_KN, goal - r.vMin);
        let frac = clamp((v - r.vMin) / denom, 0, 1);
        // a tack that barely slowed: back at speed for 5 s, 8 s after the tack
        if (v >= goal) { if (r.fastSince == null) r.fastSince = now; } else r.fastSince = null;
        if (r.fastSince != null && now - r.fastSince >= FAST_HOLD_MS && now - r.startTs >= FAST_MIN_ELAPSED_MS) frac = 1;
        target = r.outN - (r.outN - r.inN) * frac;
        if (target < r.curN) r.curN = Math.max(target, r.curN - RAMP_CLOSE_DEG_S * dt);
        else if (target > r.curN && r.vPeak - v > RAMP_REOPEN_DROP_KN) r.curN = Math.min(target, r.curN + RAMP_REOPEN_DEG_S * dt);
      }
      // no speed at all: hold where we are (never by time)
      if (r.curN <= r.inN + 0.05) {
        this._write(out, r.inN, now, true);
        out.events.push({ kind: "exit-done", deg: r.inN });
        this.ramp = null; this._toIdle();
      } else if (now - r.startTs > RAMP_MAX_MS) {
        out.events.push({ kind: "exit-hold", deg: Math.round(r.curN) });
        this.ramp = null; this._toIdle();
      } else {
        this._write(out, r.curN, now);
      }
    }
    return out;
  }

  // ---------- helpers ----------

  private _toIdle(): void {
    if (this.phase !== "backed") this.phase = "idle";
    this.lastWriteN = null;
    this.own = [];
  }

  /** A side change (tack, sailor) restarts everything measured per side. */
  private _setSign(s: number): void {
    if (this.lastSign != null && s !== this.lastSign) {
      this._resetSignal(true);
      this.backedSince = null;
      this.backedFired = false;
      this.inZone = false;
      if (this.phase === "backed") this.phase = "idle";
    }
    this.sign = s;
    this.lastSign = s;
  }

  /** Before our first write of a ramp or kick: pypilot's current command may
   *  still echo for a while after it. */
  private _beginOwn(preN: number, now: number): void {
    this.own = [{ n: preN, ts: now, pre: true }];
  }

  private _isOwn(cmdN: number, now: number): boolean {
    this.own = this.own.filter((o) => now - o.ts <= OWN_WINDOW_MS || o.n === this.lastWriteN);
    const hit = this.own.find((o) => Math.abs(cmdN - o.n) <= OWN_TOL_DEG);
    if (this.lastWriteN != null && Math.abs(cmdN - this.lastWriteN) <= OWN_TOL_DEG) {
      this.own = this.own.filter((o) => !o.pre);   // our write arrived: the old value is history
      return true;
    }
    return hit != null;
  }

  private _write(out: CloseHauledOutput, n: number, now: number, force = false): void {
    // never across the wind, never past a beam reach
    const nn = clamp(n, 0, WRITE_MAX_N_DEG);
    if (!force && this.lastWriteN != null && Math.abs(nn - this.lastWriteN) < WRITE_STEP_DEG) return;
    const rounded = Math.round(nn * 10) / 10;
    out.writeDeg = norm180(rounded * this.sign);
    this.lastWriteN = rounded;
    this.own.push({ n: rounded, ts: now, pre: false });
  }

  private _mean(h: { ts: number; v: number }[], now: number, windowMs: number): number | null {
    const xs = h.filter((s) => now - s.ts <= windowMs);
    if (xs.length === 0) return null;
    if (now - xs[0].ts < windowMs * 0.5 && windowMs > V_AVG_WINDOW_MS) return null;
    return xs.reduce((a, s) => a + s.v, 0) / xs.length;
  }

  /** full: forget the filtered value too (side change, tack, long gap). */
  private _resetSignal(full: boolean): void {
    if (full) {
      this.emaN = null;
      this.rawHist = [];
      this.motionHist = [];
      this.frozen = false;
    }
    this.emaHist = [];
    this.condSince = null;
    this.condLevel = null;
    this.lastAwaTs = null;
  }

  /** Critical angle for this command: never at or above what the sailor
   *  steers (a command of 24 with a critical of 25 kicked forever). */
  private _critical(cmdN: number, mode: string): number {
    const c = this.o.antiHeaderCriticalDeg;
    return mode === "wind" ? Math.max(EMERGENCY_DEG, Math.min(c, cmdN - CRITICAL_CMD_MARGIN_DEG)) : c;
  }

  /** Filtered normalised AWA and its rate; null when the vane is not fresh. */
  private _signal(i: CloseHauledInput, now: number, dt: number, out: CloseHauledOutput): { emaN: number; rateN: number; rateOk: boolean } | null {
    if (i.awsKn != null) {
      this.awsHist.push({ ts: now, v: i.awsKn });
      this.awsHist = this.awsHist.filter((s) => now - s.ts <= LULL_WINDOW_MS + 500);
    }
    if (i.awaDeg == null) return null;
    // a gap: forget the rate; a long one, the filtered value too
    if (this.lastAwaTs != null && now - this.lastAwaTs > DATA_GAP_MS) this._resetSignal(now - this.lastAwaTs > GAP_FULL_RESET_MS);
    this.lastAwaTs = now;
    let awaN = norm180(i.awaDeg) * this.sign;
    // circular: follow the filtered value the short way round (across the
    // stern a swing from +160 to -165 is 35 deg, not 325 through 0)
    if (this.emaN != null) awaN = this.emaN + norm180(awaN - this.emaN);

    // frozen vane: the same value for 5 s while the boat turned or rolled
    this.rawHist.push({ ts: now, v: awaN });
    this.rawHist = this.rawHist.filter((s) => now - s.ts <= FROZEN_WINDOW_MS);
    this.motionHist.push({ ts: now, yaw: i.yawRateDegS ?? 0, roll: i.rollRateDegS ?? 0, dt });
    this.motionHist = this.motionHist.filter((s) => now - s.ts <= FROZEN_WINDOW_MS);
    const covered = this.rawHist.length >= 10 && now - this.rawHist[0].ts >= FROZEN_WINDOW_MS - 500;
    const sameVal = covered && this.rawHist.every((s) => s.v === this.rawHist[0].v);
    const turned = Math.abs(this.motionHist.reduce((a, s) => a + s.yaw * s.dt, 0));
    const rollRms = Math.sqrt(this.motionHist.reduce((a, s) => a + s.roll * s.roll, 0) / Math.max(1, this.motionHist.length));
    const moved = turned > FROZEN_MIN_TURN_DEG || rollRms > FROZEN_MIN_ROLL_RMS;
    // with almost no wind a vane may just sit still
    const someWind = i.awsKn == null || i.awsKn >= MIN_AWS_KN;
    if (!this.frozen && sameVal && moved && this.inZone && someWind) {
      this.frozen = true;
      out.events.push({ kind: "vane-frozen" });
    } else if (this.frozen && covered && !sameVal) {
      this.frozen = false;   // only a vane that moves again is alive again
    }

    const a = 1 - Math.exp(-Math.max(dt, 0.01) / AWA_TAU_S);
    this.emaN = this.emaN == null ? awaN : this.emaN + a * (awaN - this.emaN);
    this.emaN = norm180(this.emaN);
    this.emaHist.push({ ts: now, v: this.emaN });
    this.emaHist = this.emaHist.filter((s) => now - s.ts <= RATE_WINDOW_MS + 300);
    const old = this.emaHist.find((s) => now - s.ts >= RATE_WINDOW_MS * 0.8);
    const rateOk = old != null;
    const rateN = old ? norm180(this.emaN - old.v) / ((now - old.ts) / 1000) : 0;
    // close-hauled zone with hysteresis (never entered from the other side)
    if (!this.inZone && this.emaN >= 0 && this.emaN < ZONE_ENTER_DEG) this.inZone = true;
    else if (this.inZone && this.emaN > ZONE_EXIT_DEG) this.inZone = false;
    return { emaN: this.emaN, rateN, rateOk };
  }

  private _riskLevel(i: CloseHauledInput, s: { emaN: number; rateN: number; rateOk: boolean }, cmdN: number, mode: string, c: number): KickLevel | null {
    if (!this.inZone) return null;
    if (s.emaN < BACKED_DEG) return null;          // already crossed: that is "backed"
    if (s.emaN < EMERGENCY_DEG) return "emergency";
    const bearAway = i.yawRateDegS != null ? -i.yawRateDegS * this.sign : 0;
    const rolling = i.rollRateDegS != null && Math.abs(i.rollRateDegS) > ROLL_VETO_DEG_S;
    // pypilot is already bearing away fast: a kick on top only overshoots
    if (bearAway > BEARAWAY_VETO_DEG_S) return null;
    if (s.emaN < c) return rolling ? null : "critical";
    if (!s.rateOk || rolling) return null;
    // only the part of the fall the wind is to blame for (a luff of the boat
    // itself lowers the AWA too, and pypilot is already steering it back)
    const luff = i.yawRateDegS != null ? i.yawRateDegS * this.sign : 0;
    const windRate = s.rateN + Math.max(0, luff);
    if (mode === "wind" && s.emaN < cmdN - RELATIVE_DROP_DEG && windRate < RELATIVE_RATE_DEG_S) return "predict";
    if (s.emaN + windRate * PREDICT_S < c) return "predict";
    return null;
  }

  private _rank(l: KickLevel): number { return l === "emergency" ? 3 : l === "critical" ? 2 : 1; }

  private _kickFor(l: KickLevel): number {
    const max = this.o.antiHeaderKickDeg;
    return l === "emergency" ? max : l === "critical" ? Math.round(max * 0.75) : Math.round(max * 0.5);
  }

  /** AWS fell more than 25 % in the last 3 s: a lull, not (only) a header. */
  private _lull(now: number): boolean {
    const h = this.awsHist.filter((s) => now - s.ts <= LULL_WINDOW_MS);
    if (h.length < 3) return false;
    const max = Math.max(...h.map((s) => s.v));
    const last = h[h.length - 1].v;
    return max > 0 && (max - last) / max > LULL_AWS_DROP;
  }
}
