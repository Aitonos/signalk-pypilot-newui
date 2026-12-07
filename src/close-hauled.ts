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

export interface CloseHauledOptions {
  tackExitEnabled: boolean;
  /** Apparent wind angle the tack ends at (wind mode). */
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
  tackExitAwaDeg: 41,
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
export const RAMP_TIME_MS = 40_000;        // no log: close linearly in 40 s
export const RAMP_MAX_MS = 120_000;
export const WRITE_STEP_DEG = 0.5;
export const SAILOR_ECHO_MS = 1_500;       // our own write echoing back
export const SAILOR_TOL_DEG = 0.6;     // a +-1 from the sailor must count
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
  | { kind: "exit-cancel"; why: string }
  | { kind: "kick"; shadow: boolean; level: KickLevel; kickDeg: number; awaDeg: number; rateDegS: number; fromDeg: number; toDeg: number }
  | { kind: "kick-done"; deg: number }
  | { kind: "kick-cancel"; why: string }
  | { kind: "backed"; shadow: boolean; awaDeg: number; stwKn: number | null }
  | { kind: "vane-frozen" };

export type KickLevel = "predict" | "critical" | "emergency";

export interface CloseHauledOutput {
  /** Commanded angle to write (pypilot frame), or null. */
  writeDeg: number | null;
  events: CloseHauledEvent[];
}

type Phase = "idle" | "exit" | "kick" | "backed";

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

  // tack tracking
  private wasTackBusy = false;
  private tackStart: { inN: number; vRef: number | null; mode: string; oldSign: number } | null = null;
  /** Tack finished: waiting (max 3 s) for the command to show the new side. */
  private pendingExit: { inN: number; vRef: number | null; mode: string; newSign: number; until: number } | null = null;
  private graceUntil = 0;
  private graceMaxUntil = 0;
  private stwHist: { ts: number; v: number }[] = [];

  // our writes
  private lastWriteN: number | null = null;
  private lastWriteTs = 0;
  private sign = 1;

  // exit ramp
  private ramp: {
    inN: number; outN: number; curN: number; vRef: number | null;
    vMin: number; vPeak: number; startTs: number; byLog: boolean; timeFromN: number; timeStartTs: number;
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
    if (!this.o.tackExitEnabled && this.phase === "exit") { this.ramp = null; this.phase = "idle"; }
    if (this.o.antiHeaderMode !== "active" && this.phase === "kick") { this.kick = null; this.phase = this.ramp ? "exit" : "idle"; }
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
    this.pendingExit = null;
    this.lastWriteN = null;
    this.emaN = null;
    this.emaHist = [];
    this.awsHist = [];
    this.rawHist = [];
    this.lastAwaTs = null;
    this.inZone = false;
    this.condSince = null;
    this.condLevel = null;
    this.backedSince = null;
    this.backedFired = false;
    this.frozen = false;
    this.lastMode = null;
  }

  tick(i: CloseHauledInput): CloseHauledOutput {
    const out: CloseHauledOutput = { writeDeg: null, events: [] };
    const now = i.nowMs;
    const dt = this.lastTs == null ? 0.2 : clamp((now - this.lastTs) / 1000, 0, 2);
    this.lastTs = now;

    // speed history (for v_ref), kept whatever the mode
    if (i.stwKn != null) {
      this.stwHist.push({ ts: now, v: i.stwKn });
    }
    this.stwHist = this.stwHist.filter((s) => now - s.ts <= V_REF_WINDOW_MS);

    const mode = String(i.mode || "").toLowerCase();
    const windMode = mode === "wind" || mode === "true wind";
    if (!i.engaged || !windMode) {
      if (this.wasEngagedWind) this.reset();
      this.wasEngagedWind = false;
      this.wasTackBusy = i.tackBusy;
      return out;
    }
    this.wasEngagedWind = true;
    // wind <-> true wind (AUTOWIND): the commanded angle changes meaning
    // (apparent vs true). Whatever was running stops; the signal restarts.
    if (this.lastMode != null && mode !== this.lastMode) {
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "mode" });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "mode" });
      this.ramp = null; this.kick = null; this.pendingExit = null;
      if (this.phase !== "backed") this.phase = "idle";
      this.lastWriteN = null;
      this._resetSignal();
    }
    this.lastMode = mode;

    // ---- tacks ----
    if (i.tackBusy && !this.wasTackBusy) {
      // tack starting: remember the entry angle (the sailor's, not a ramp or
      // kick value), its side and the speed before it
      const entry = this.phase === "exit" && this.ramp ? this.ramp.inN
        : this.phase === "kick" && this.kick ? this.kick.baseN
        : (i.cmdDeg != null ? Math.abs(norm180(i.cmdDeg)) : null);
      const oldSign = i.cmdDeg != null ? (norm180(i.cmdDeg) >= 0 ? 1 : -1) : this.sign;
      const vRef = this._mean(this.stwHist, now, V_REF_WINDOW_MS);
      this.tackStart = entry != null ? { inN: entry, vRef, mode, oldSign } : null;
      this.pendingExit = null;
      // a tack cancels whatever we were doing
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "new tack" });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "tack" });
      this.ramp = null; this.kick = null; this.phase = "idle";
    }
    if (i.tackBusy) {
      this.wasTackBusy = true;
      this._resetSignal();
      return out;
    }
    const tackJustDone = this.wasTackBusy;
    this.wasTackBusy = false;

    if (i.cmdDeg == null) return out;
    const cmd = norm180(i.cmdDeg);
    // our own writes keep the sign; otherwise follow the command
    if (!(this.phase !== "idle" && this.lastWriteN != null)) this.sign = cmd >= 0 ? 1 : -1;
    const cmdN = cmd * this.sign;

    if (tackJustDone) {
      this.graceUntil = now + POST_TACK_GRACE_MS;
      this.graceMaxUntil = now + POST_TACK_GRACE_MAX_MS;
      this._resetSignal();
      const ts = this.tackStart;
      this.tackStart = null;
      if (this.o.tackExitEnabled && ts && ts.inN < CLOSE_HAULED_MAX_ENTRY_DEG && ts.mode === mode) {
        // SAFETY: the new side is the opposite of the old one, and the exit
        // only starts once pypilot's command shows it. "Tack done" can arrive
        // before the mirrored command: taking the side from the old command
        // would send the exit angle on the OLD side, back through the wind.
        // A command that never changes side = the tack was aborted.
        this.pendingExit = { inN: ts.inN, vRef: ts.vRef, mode, newSign: -ts.oldSign, until: now + 3000 };
      }
    }
    if (this.pendingExit) {
      const pe = this.pendingExit;
      if (mode !== pe.mode || now > pe.until) { this.pendingExit = null; }
      else if ((cmd >= 0 ? 1 : -1) === pe.newSign && Math.abs(cmd) > 1) {
        this.pendingExit = null;
        this.sign = pe.newSign;
        // Gemini (2nd review): the 4 s count from the command on the new
        // side, not from "tack done" (a 2.5 s Wi-Fi delay would eat them).
        this.graceUntil = Math.max(this.graceUntil, now + POST_TACK_GRACE_MS);
        const inN = pe.inN;
        const ts = pe;
        const outN = mode === "wind" ? this.o.tackExitAwaDeg : inN + TRUE_WIND_EXIT_PLUS_DEG;
        const vNow = this._mean(this.stwHist, now, V_AVG_WINDOW_MS);
        const recover = this.o.tackExitRecoverPct / 100;
        const alreadyFast = ts.vRef != null && vNow != null && vNow >= recover * ts.vRef;
        if (outN > inN + 0.5 && !alreadyFast) {
          const byLog = ts.vRef != null && vNow != null;
          this.ramp = {
            inN, outN, curN: outN, vRef: ts.vRef, vMin: vNow ?? 0, vPeak: vNow ?? 0,
            startTs: now, byLog, timeFromN: outN, timeStartTs: now,
          };
          this.phase = "exit";
          this._write(out, outN, now);
          out.events.push({ kind: "exit-start", outDeg: outN, inDeg: inN, byLog });
          return out;
        }
      } else {
        return out;   // still waiting for the new side: nothing else meanwhile
      }
    }

    // ---- the sailor took over? (a command we did not write) ----
    if (this.phase !== "idle" && this.phase !== "backed" && this.lastWriteN != null
        && now - this.lastWriteTs > SAILOR_ECHO_MS && Math.abs(cmdN - this.lastWriteN) > SAILOR_TOL_DEG) {
      if (this.phase === "exit") out.events.push({ kind: "exit-cancel", why: "sailor" });
      if (this.phase === "kick") out.events.push({ kind: "kick-cancel", why: "sailor" });
      this.ramp = null; this.kick = null; this.phase = "idle"; this.lastWriteN = null;
      this.sign = cmd >= 0 ? 1 : -1;
    }

    // ---- wind signal ----
    const sig = this._signal(i, now, dt);
    // after a tack: protection off until the AWA has settled on the new tack
    const settled = now >= this.graceUntil
      && (now >= this.graceMaxUntil || (sig != null && sig.emaN > this.o.antiHeaderCriticalDeg + 3) || this.graceMaxUntil === 0);
    if (settled) this.graceMaxUntil = 0;

    // ---- backed (crossed and stopped) ----
    if (this.o.antiHeaderMode !== "off" && sig && settled) {
      if (sig.emaN < BACKED_DEG) {
        if (this.backedSince == null) this.backedSince = now;
        const held = now - this.backedSince;
        const stopped = i.stwKn != null ? (i.stwKn < BACKED_STW_KN && held >= BACKED_HOLD_MS) : held >= BACKED_HOLD_NO_LOG_MS;
        if (stopped && !this.backedFired) {
          this.backedFired = true;
          const shadow = this.o.antiHeaderMode === "shadow";
          out.events.push({ kind: "backed", shadow, awaDeg: sig.emaN, stwKn: i.stwKn });
          if (!shadow) {
            // Carlos 07-12, as GPT proposed: no automatic manoeuvre and no
            // mode change (compass with no steerage piles on rudder). Only
            // our own temporary kick is taken back: the pilot is left with
            // the sailor's angle, in the sailor's mode.
            if (this.kick) this._write(out, this.kick.baseN, now, true);
            this.ramp = null; this.kick = null; this.phase = "backed";
          }
          return out;
        }
      } else {
        this.backedSince = null;
        if (sig.emaN > 0) {
          this.backedFired = false;
          if (this.phase === "backed") this.phase = "idle";   // wind back on our side
        }
      }
    }
    if (this.phase === "backed") return out;

    // ---- anti-header ----
    if (this.o.antiHeaderMode !== "off" && sig && !this.frozen && settled) {
      const lvl = this._riskLevel(i, sig, cmdN, mode);
      if (lvl) {
        if (this.condLevel == null || this._rank(lvl) > this._rank(this.condLevel)) this.condLevel = lvl;
        if (this.condSince == null) this.condSince = now;
      } else { this.condSince = null; this.condLevel = null; }
      const confirmed = this.condSince != null && (now - this.condSince >= PERSIST_MS || lvl === "emergency");
      if (confirmed && this.condLevel) {
        const level = this.condLevel;
        let kickDeg = this._kickFor(level);
        if (this._lull(now)) kickDeg = Math.min(kickDeg, LULL_KICK_MAX_DEG);
        if (this.o.antiHeaderMode === "shadow") {
          if (now - this.lastShadowTs >= SHADOW_COOLDOWN_MS) {
            this.lastShadowTs = now;
            out.events.push({ kind: "kick", shadow: true, level, kickDeg, awaDeg: sig.emaN, rateDegS: sig.rateN, fromDeg: cmdN, toDeg: cmdN + kickDeg });
          }
        } else if (this.phase !== "kick" || (this.kick && kickDeg > this.kick.kickN && !this.kick.cut)) {
          const baseN = this.phase === "kick" && this.kick ? this.kick.baseN : (this.phase === "exit" && this.ramp ? this.ramp.curN : cmdN);
          const toN = baseN + kickDeg;
          this.kick = { baseN, kickN: kickDeg, curN: toN, level, startTs: now, cut: false, returning: false };
          this.phase = "kick";
          this._write(out, toN, now);
          out.events.push({ kind: "kick", shadow: false, level, kickDeg, awaDeg: sig.emaN, rateDegS: sig.rateN, fromDeg: baseN, toDeg: toN });
          this.condSince = null; this.condLevel = null;
          return out;
        }
      }
    }

    // ---- kick in progress: cut early, then return ----
    if (this.phase === "kick" && this.kick) {
      const k = this.kick;
      if (!sig) return out;   // no fresh wind: pypilot holds the kick; wait
      const bearAway = i.yawRateDegS != null ? -i.yawRateDegS * this.sign : null;
      if (!k.cut && bearAway != null && bearAway > KICK_CUT_BEARAWAY_DEG_S && sig.rateN >= 0) {
        k.cut = true;
        const cutTo = mode === "wind" ? Math.max(k.baseN + KICK_CUT_KEEP_DEG, sig.emaN + 3) : k.baseN + KICK_CUT_KEEP_DEG;
        if (cutTo < k.curN) { k.curN = cutTo; this._write(out, cutTo, now); }
      }
      const safe = sig.emaN > this.o.antiHeaderCriticalDeg + KICK_RETURN_MARGIN_DEG && sig.rateN >= 0;
      if (safe || now - k.startTs > KICK_MAX_MS) k.returning = true;
      if (k.returning) {
        const next = Math.max(k.baseN, k.curN - KICK_RETURN_DEG_S * dt);
        k.curN = next;
        if (next <= k.baseN + 0.01) {
          this._write(out, k.baseN, now, true);
          out.events.push({ kind: "kick-done", deg: k.baseN });
          this.kick = null;
          if (this.ramp) {
            // resume the exit ramp from where we are now
            this.ramp.curN = k.baseN;
            this.phase = "exit";
          } else this.phase = "idle";
        } else this._write(out, next, now);
      }
      return out;
    }

    // ---- tack exit ramp ----
    if (this.phase === "exit" && this.ramp) {
      const r = this.ramp;
      const v = this._mean(this.stwHist, now, V_AVG_WINDOW_MS);
      if (r.byLog && v == null) {
        // log lost mid-ramp: close by time from here
        r.byLog = false; r.timeFromN = r.curN; r.timeStartTs = now;
      }
      let target: number;
      if (r.byLog && v != null && r.vRef != null) {
        r.vMin = Math.min(r.vMin, v);
        r.vPeak = Math.max(r.vPeak, v);
        const denom = Math.max(V_DENOM_MIN_KN, (this.o.tackExitRecoverPct / 100) * r.vRef - r.vMin);
        const frac = clamp((v - r.vMin) / denom, 0, 1);
        target = r.outN - (r.outN - r.inN) * frac;
        if (target < r.curN) r.curN = Math.max(target, r.curN - RAMP_CLOSE_DEG_S * dt);
        else if (target > r.curN && r.vPeak - v > RAMP_REOPEN_DROP_KN) r.curN = Math.min(target, r.curN + RAMP_REOPEN_DEG_S * dt);
      } else {
        const frac = clamp((now - r.timeStartTs) / RAMP_TIME_MS, 0, 1);
        target = r.timeFromN - (r.timeFromN - r.inN) * frac;
        if (target < r.curN) r.curN = Math.max(target, r.curN - RAMP_CLOSE_DEG_S * dt);
      }
      if (r.curN <= r.inN + 0.05) {
        this._write(out, r.inN, now, true);
        out.events.push({ kind: "exit-done", deg: r.inN });
        this.ramp = null; this.phase = "idle";
      } else if (now - r.startTs > RAMP_MAX_MS) {
        out.events.push({ kind: "exit-hold", deg: Math.round(r.curN) });
        this.ramp = null; this.phase = "idle";
      } else {
        this._write(out, r.curN, now);
      }
    }
    return out;
  }

  // ---------- helpers ----------

  private _write(out: CloseHauledOutput, n: number, now: number, force = false): void {
    if (!force && this.lastWriteN != null && Math.abs(n - this.lastWriteN) < WRITE_STEP_DEG) return;
    const rounded = Math.round(n * 10) / 10;
    out.writeDeg = norm180(rounded * this.sign);
    this.lastWriteN = rounded;
    this.lastWriteTs = now;
  }

  private _mean(h: { ts: number; v: number }[], now: number, windowMs: number): number | null {
    const xs = h.filter((s) => now - s.ts <= windowMs);
    if (xs.length === 0) return null;
    // a mean over a window the data does not cover is not that mean
    if (now - xs[0].ts < windowMs * 0.5 && windowMs > V_AVG_WINDOW_MS) return null;
    return xs.reduce((a, s) => a + s.v, 0) / xs.length;
  }

  private _resetSignal(): void {
    this.emaN = null;
    this.emaHist = [];
    this.condSince = null;
    this.condLevel = null;
    this.lastAwaTs = null;
  }

  /** Filtered normalised AWA and its rate; null when the vane is not fresh. */
  private _signal(i: CloseHauledInput, now: number, dt: number): { emaN: number; rateN: number; rateOk: boolean } | null {
    if (i.awsKn != null) {
      this.awsHist.push({ ts: now, v: i.awsKn });
      this.awsHist = this.awsHist.filter((s) => now - s.ts <= LULL_WINDOW_MS + 500);
    }
    if (i.awaDeg == null) {
      return null;
    }
    // a gap: forget derivatives (old samples would make a false rate)
    if (this.lastAwaTs != null && now - this.lastAwaTs > DATA_GAP_MS) this._resetSignal();
    this.lastAwaTs = now;
    const awaN = norm180(i.awaDeg) * this.sign;
    // frozen vane: fresh frames, same value for 5 s while close-hauled
    this.rawHist.push({ ts: now, v: awaN });
    this.rawHist = this.rawHist.filter((s) => now - s.ts <= FROZEN_WINDOW_MS);
    this.motionHist.push({ ts: now, yaw: i.yawRateDegS ?? 0, roll: i.rollRateDegS ?? 0, dt });
    this.motionHist = this.motionHist.filter((s) => now - s.ts <= FROZEN_WINDOW_MS);
    const covered = this.rawHist.length >= 10 && now - this.rawHist[0].ts >= FROZEN_WINDOW_MS - 500;
    const turned = Math.abs(this.motionHist.reduce((a, s) => a + s.yaw * s.dt, 0));
    const rollRms = Math.sqrt(this.motionHist.reduce((a, s) => a + s.roll * s.roll, 0) / Math.max(1, this.motionHist.length));
    const moved = turned > FROZEN_MIN_TURN_DEG || rollRms > FROZEN_MIN_ROLL_RMS;
    const allSame = covered && moved && this.rawHist.every((s) => s.v === this.rawHist[0].v);
    if (allSame && this.inZone && !this.frozen) this.frozen = true;
    else if (!allSame && this.frozen) this.frozen = false;

    const a = 1 - Math.exp(-Math.max(dt, 0.01) / AWA_TAU_S);
    this.emaN = this.emaN == null ? awaN : this.emaN + a * (awaN - this.emaN);
    this.emaHist.push({ ts: now, v: this.emaN });
    this.emaHist = this.emaHist.filter((s) => now - s.ts <= RATE_WINDOW_MS + 300);
    const old = this.emaHist.find((s) => now - s.ts >= RATE_WINDOW_MS * 0.8);
    const rateOk = old != null;
    const rateN = old ? (this.emaN - old.v) / ((now - old.ts) / 1000) : 0;
    // close-hauled zone with hysteresis
    if (!this.inZone && this.emaN < ZONE_ENTER_DEG) this.inZone = true;
    else if (this.inZone && this.emaN > ZONE_EXIT_DEG) this.inZone = false;
    return { emaN: this.emaN, rateN, rateOk };
  }

  private _riskLevel(i: CloseHauledInput, s: { emaN: number; rateN: number; rateOk: boolean }, cmdN: number, mode: string): KickLevel | null {
    if (!this.inZone) return null;
    if (s.emaN < BACKED_DEG) return null;          // already crossed: that is "backed"
    const c = this.o.antiHeaderCriticalDeg;
    if (s.emaN < EMERGENCY_DEG) return "emergency";
    const bearAway = i.yawRateDegS != null ? -i.yawRateDegS * this.sign : 0;
    const rolling = i.rollRateDegS != null && Math.abs(i.rollRateDegS) > ROLL_VETO_DEG_S;
    // pypilot is already bearing away fast: a kick on top only overshoots
    if (bearAway > BEARAWAY_VETO_DEG_S) return null;
    if (s.emaN < c) return rolling ? null : "critical";
    if (!s.rateOk || rolling) return null;
    // Only the part of the fall the wind is to blame for: if the boat itself
    // luffed (a wave pushed the bow up) the AWA falls by the same amount, and
    // pypilot is already steering it back (Gemini review #7).
    const luff = i.yawRateDegS != null ? i.yawRateDegS * this.sign : 0;
    const windRate = s.rateN + Math.max(0, luff);
    if (mode === "wind" && s.emaN < cmdN - RELATIVE_DROP_DEG && windRate < RELATIVE_RATE_DEG_S) return "predict";
    // Will cross the critical angle within 1.5 s: a small kick now beats a
    // big one later (the filter already costs ~0.6 s).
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
