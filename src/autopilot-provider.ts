// Autopilot Provider adapter. When props.absorbProvider is on, this plugin
// registers itself with the SK server as an autopilot provider, in addition
// to its own steering.autopilot.pypilot.* paths. Purpose: eliminate the
// duplicate socket to pypilot_web that occurs when both this plugin and the
// official pypilot-autopilot-provider are enabled.
//
// Translation semantics of engage / setMode / setTarget / tack / dodge come
// from the official pypilot-autopilot-provider (Apache-2.0, Panaaj). We
// re-implemented them here on top of our own PypilotClient so we keep a
// single socket to pypilot_web. See NOTICE + CHANGELOG for attribution.

import { PilotLink } from "./pilot-link";
import { freshSk } from "./fresh";
import { decideReAnchor, decideEngageAnchor, FreshMeasurements } from "./mode-reanchor";
import {
  awaEmaStep,
  computeTackGeometry,
  needsLongJibeConfirm,
  isAtTarget,
  normalizeSignedPi,
  normalizeTwoPi,
  recomputeRemainingIntermediates,
  DEFAULT_PHASE_TOLERANCE_DEG,
  TackDirection,
  VirtualTackPhase,
  VirtualTackState,
  WindMode,
  makeInitialState as makeVirtualTackInitialState,
  adjustedFinalCompassRad,
  adjustedFinalWindRad,
  accumulateTackAdjust,
} from "./virtual-tack";
import { TrueWindMean, TrueTurnPlan, WindSample, VtTurnRecord, planTrueTurn, chooseTurn, turnRecord, trueFromApparent } from "./vt-true-turn";
import {
  SoftStartExit, SoftStartRecord, SOFT_START_CONFIRM_MS, SOFT_START_HEADING_MAX_AGE_MS,
  softStartCheck, softStartTargetRad, signedTurnDeg, softStartExit, commandMatches, emptySoftStartRecord,
} from "./vt-soft-start";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// Rev68: after a local target write we ignore pypilot echoes that do not
// match, for up to this many ms. 2 s covers the worst RTT + pypilot apply
// latency observed on Tunatunes (~500-800 ms). See receiveValue for why.
const TARGET_PENDING_MS = 2500;
// Rev280 (audit T02): tightened from 2° to 0.1°. Pypilot echoes
// `heading_command` verbatim; the previous 2° window was wide enough
// that a stale echo of the previous value (e.g. 100°) matched a fresh
// request of 101°, so the visor kept snapping the target back to the
// value the user had just replaced. 0.1° covers float32 → double
// rounding on the wire without accidentally consuming a stale echo.
const TARGET_ECHO_TOL_RAD = 0.1 * DEG_TO_RAD;
const LONG_JIBE_CONFIRM_AFTER_CANCEL_MS = 20_000;
// Rev809: a heading older than this is not used to plan or follow a manoeuvre.
const HEADING_FRESH_MS = 3_000;
/** Rev812: a wind angle that plans or settles a manoeuvre is at most this old. */
const WIND_FRESH_MS = 3_000;
/** Rev812: ap.heading counts as the compass only after compass mode has held this long. */
const MODE_SETTLED_MS = 1_500;
/** Rev812: a virtual tack fails after this long with no fresh heading. */
const HEADING_LOST_MS = 5_000;

// Rev272 (audit R07): bounded-cost normalisation. The previous while
// loop could spin forever on pathological inputs (e.g. |a-b| >= 1e15
// where 2π is below the mantissa's precision, so subtracting a full
// turn does not change the number). Every call boundary now also
// validates finiteness, but a defensive modular reduction here means
// even a value that slipped through returns in O(1).
function shortestArcRad(a: number, b: number): number {
  const d = a - b;
  if (!Number.isFinite(d)) return 0;
  const twoPi = 2 * Math.PI;
  // Map d to (-π, π] via a single modulo. JavaScript's % keeps the
  // sign of the dividend, so we shift by +π before reducing so the
  // result lands in [0, 2π), then shift back.
  let r = ((d + Math.PI) % twoPi + twoPi) % twoPi;
  return r - Math.PI;
}

export type ApState = "enabled" | "disabled" | "off-line" | "standby" | "auto";
/** Rev713: a second tack within this window is ignored (double-fired tap). */
export const TACK_REPEAT_GUARD_MS = 3000;

export interface ApAction {
  id: string;
  name: string;
  available: boolean;
}

export interface ApData {
  state: ApState;
  mode: string | null;
  target: number | null; // radians
  engaged: boolean;
  options: {
    states: Array<{ name: string; engaged: boolean }>;
    modes: string[];
    actions: ApAction[];
  };
}

export class AutopilotProvider {
  readonly deviceId = "pypilot-newui";
  readonly pilotIds = ["pypilot-newui"];

  data: ApData = {
    state: "off-line",
    mode: null,
    target: null,
    engaged: false,
    options: {
      states: [
        { name: "enabled", engaged: true },
        { name: "disabled", engaged: false },
      ],
      modes: [],
      actions: [
        { id: "tack", name: "Tack", available: false },
        { id: "courseCurrentPoint", name: "To Destination", available: false },
      ],
    },
  };

  private pypilotModes: string[] = [];
  private allowDodge = false;
  // Rev271 (audit R01+R04): monotonic counter bumped on every
  // engage/disengage intent. Retries that were queued under an older
  // generation abort silently instead of pushing a stale enable/disable
  // to pypilot after a newer one has already landed. Also cancels the
  // 500 ms NAV-mode setTimeout that setNavMode arms, so a disengage
  // during that window cannot be undone by the timer waking up.
  private engageGen = 0;
  // Rev713 (KIP test on Tunatunes 2026-11-16): KIP's switch sent every tap
  // twice, 120-130 ms apart, and each one tacked: 100 + 100 deg in compass.
  // Whatever the client, a second tack this soon after one is never meant.
  private _lastTackOrderMs = 0;
  // Rev279 (audit follow-up A / B): parallel counters for target and
  // mode writes. Bumped on every setTarget / setMode / adjustTarget
  // and consulted by the retry loop, so a stale write that was
  // waiting to retry aborts before overwriting a newer intent. R01
  // only protected ap.enabled; these close the same class of race
  // on the two other write paths.
  private targetGen = 0;
  private modeGen = 0;
  // Rev378 (Carlos, 2026-10-01): virtual-tack FSM state. Non-null while
  // a two-phase (compass → wind) tack is in progress or recently
  // completed. See src/virtual-tack.ts for geometry + types, and
  // _runVirtualTack below for the driver that advances it.
  private _virtualTack: VirtualTackState | null = null;
  private navPendingTimer: NodeJS.Timeout | null = null;
  // Rev272 (audit R06): adjustTarget reads data.target BEFORE awaiting
  // the write, so two concurrent +Δ calls could both start from the
  // same base and lose one increment. Chain them through a single
  // promise so the second call reads the base written by the first.
  private _adjustChain: Promise<unknown> = Promise.resolve();
  // Rev68: echo cancellation for local target writes. See setTarget /
  // adjustTarget / receiveValue.
  // Rev532 (Gemini audit #5): `prev` = the target before our write, so a
  // late echo of the OLD value is not mistaken for an external override.
  private pendingTarget: { value: number; until: number; prev?: number | null } | null = null;
  // Forensic Rev542: every target we wrote in the last TARGET_PENDING_MS.
  // Three quick +1 from KIP (40 -> 43) are three writes; pypilot's late
  // echoes 40, 41, 42 are all ours, not external changes.
  // The value each write replaced counts too (the 40 before the first +1).
  private _recentTargetWrites: { rad: number; ts: number }[] = [];
  // Forensic Rev543: pypilot's last reported heading_command, and a timer
  // that takes it when the echo window closes. pypilot's watch can merge
  // echoes and send only the last one: if that one looks like ours (a
  // remote putting back the value we replaced) it was dropped, and with
  // no further echo the visor showed 50 while pypilot steered 40.
  private _lastRawTargetDeg: number | null = null;
  private _targetReconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private _scheduleTargetReconcile(): void {
    if (this._targetReconcileTimer) clearTimeout(this._targetReconcileTimer);
    this._targetReconcileTimer = setTimeout(() => {
      this._targetReconcileTimer = null;
      if (this.pendingTarget && Date.now() < this.pendingTarget.until) { this._scheduleTargetReconcile(); return; }
      this.pendingTarget = null;
      const raw = this._lastRawTargetDeg;
      if (raw === null || typeof this.data.target !== "number") return;
      if (Math.abs(shortestArcRad(raw * DEG_TO_RAD, this.data.target)) <= TARGET_ECHO_TOL_RAD) return;
      // eslint-disable-next-line no-console
      console.log(`[apProvider] target reconciled to pypilot's last value: ${raw}`);
      const f = this.receiveValue("ap.heading_command", raw);
      if (f) this.notifyChanged(f);
    }, TARGET_PENDING_MS + 150);
    try { (this._targetReconcileTimer as any).unref?.(); } catch { /* silent */ }
  }
  /** Rev709: when the last target order was written (setTarget or
   *  adjustTarget); an engage right after it keeps that target. */
  private _lastTargetOrderTs = 0;
  private _noteTargetWrite(rad: number, prev: number | null): void {
    const now = Date.now();
    this._lastTargetOrderTs = now;
    const add = [{ rad, ts: now }];
    if (typeof prev === "number") add.push({ rad: prev, ts: now });
    this._recentTargetWrites = this._recentTargetWrites.filter((w) => now - w.ts < TARGET_PENDING_MS).concat(add).slice(-20);
  }
  // Rev70: same treatment for the engaged flag. Without it, a pypilot
  // ap.enabled=false echo can arrive between our POST /engage and the
  // real echo, flip data.engaged to false, push a SK delta, and the
  // JS button turns off; user re-taps and the AP ends up bouncing.
  private pendingEngaged: { value: boolean; until: number } | null = null;
  // Rev532 (GPT audit #5): last ap.enabled pypilot actually reported,
  // even while echoes are being dropped, so the engaged state can be
  // reconciled when the pending window ends (pypilot sends it only on
  // change: a real "off" swallowed as a stale echo would never come back).
  private _lastRawEngaged: boolean | null = null;
  private _engagedReconcileTimer: ReturnType<typeof setTimeout> | null = null;
  // Rev84: onDataChanged accepts an optional "fields" mask so the
  // consumer (pushAutopilotUpdate in index.ts) only publishes the SK
  // paths that actually changed. Without this, setState + setTarget
  // fired in parallel from JS could produce two deltas each carrying
  // both fields; whichever landed second would clobber the other with
  // its now-stale copy of the sibling field (the classic "DIA jumps
  // to 115° then back to 75°" race Carlos reported on Rev82).
  private onDataChanged?: (fields?: "engaged" | "target" | "all" | "virtualTack") => void;
  // Rev350 (Carlos, 2026-09-29): optional callback that receives
  // per-frontier observability events. Wired to ManeuverTraceLog
  // in index.ts when the trace is enabled. No-op when undefined so
  // the provider stays cheap in production runs with trace OFF.
  private onStageEvent?: (stage: string, event: Record<string, unknown>) => void;
  /** Rev508: ap.enabled went false with no order of ours (TinyPilot keys,
   *  physical remote, native UI). Not called for our recovery cycles. */
  onExternalDisengage?: () => void;
  /** Rev545: "next waypoint" (SK autopilot API courseNextPoint), wired by
   *  index.ts to the route follower. */
  onCourseNextPoint?: () => Promise<void>;
  /** Rev870 (sail of 2026-12-08): the close-hauled tack exit. A virtual tack
   *  runs in compass mode and settles on its final angle before it ends, so
   *  the exit has to be that final angle (signed, radians), or null. Given
   *  the measured start angle, the mode and the commanded angle. */
  vtExitAngleRad?: (startAngleRad: number, mode: WindMode, targetRad: number | null) => number | null;
  /** Rev874 (Carlos 2026-12-08, "se lo tomaba con mucha tranquilidad al
   *  pasar por proa"): on the last leg of a TACK the compass target runs this
   *  many degrees ahead of the bow, even past the final heading, so pypilot
   *  keeps the rudder on through the wind (with the final heading as target
   *  its rate damping eased the rudder right at head to wind). Past the final
   *  on the new tack means bearing away. 0 = off (pending validation). */
  vtLeadDeg = 0;
  /** Rev880 (P1, src/vt-true-turn.ts): the switch "tack turn by the true
   *  wind" (with AUTOWIND); the true wind of the 10 s before (pypilot's
   *  compass frame); one fresh wind sample now. Wired by index.ts. */
  vtTurnTrue?: () => boolean;
  vtTrueWind?: () => TrueWindMean | null;
  vtWindSample?: () => WindSample | null;
  /** Rev905 (src/vt-soft-start.ts): the switch "soft start of the tack"
   *  (with AUTOWIND). Wired by index.ts; off when not wired. */
  vtSoftStart?: () => boolean;
  /** Rev508: any engage / disengage order through this provider. */
  onAppEngageOrder?: () => void;

  constructor(
    private client: PilotLink,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private app: any,
    opts?: {
      allowDodge?: boolean;
      onDataChanged?: (fields?: "engaged" | "target" | "all" | "virtualTack") => void;
      onStageEvent?: (stage: string, event: Record<string, unknown>) => void;
    }
  ) {
    if (opts?.allowDodge) this.allowDodge = true;
    this.onDataChanged = opts?.onDataChanged;
    this.onStageEvent = opts?.onStageEvent;
  }

  private notifyChanged(fields?: "engaged" | "target" | "all" | "virtualTack"): void {
    try { this.onDataChanged?.(fields || "all"); } catch { /* silent */ }
  }

  // Called from PypilotClient 'value' event. Returns the field that
  // changed (so the caller can push a field-scoped delta and avoid
  // dragging siblings with stale values), or null if nothing changed.
  //
  // Rev352 (Carlos, 2026-09-30, trace analysis): previously returned
  // boolean and the caller line 729 defaulted to fields="all" — that
  // emitted state+engaged+target+mode+availableActions with whatever
  // apProvider.data held at that instant. When pypilot took seconds
  // to echo an engage (external tack from mando/nativo), any other
  // pypilot value arriving in the meantime triggered fields="all"
  // publishes with the stale engaged=false. The next echo produced
  // fields="all" with engaged=true, but subscription manager's
  // minPeriod:500 collapsed the pair and the visor saw only false.
  // Field-scoping the push kills the collision at source.
  receiveValue(name: string, value: unknown): "engaged" | "target" | "all" | null {
    let changed = false;
    let changedField: "engaged" | "target" | "all" | null = null;
    switch (name) {
      case "ap.heading_command":
        if (typeof value === "number") {
          this._lastRawTargetDeg = value;
          const rad = value * DEG_TO_RAD;
          // Rev68: echo cancellation. When JS pushes a nudge or engage the
          // provider assigns data.target OPTIMISTICALLY and marks pending.
          // Pypilot needs 200-800 ms to apply the set and echo the new
          // heading_command; meanwhile its 2 Hz watch tick may push the
          // OLD value on the wire. Without gating, that stale echo would
          // overwrite data.target and the diamond would jump back to the
          // previous target, then jump forward again when the real echo
          // finally landed. Bug reported by Carlos on Rev67 v2.0.4:
          // "aparece en mal sitio, nudge lo mueve pero se mueve solo
          // luego, hace rebotes".
          if (this.pendingTarget && Date.now() < this.pendingTarget.until) {
            const diff = Math.abs(shortestArcRad(rad, this.pendingTarget.value));
            if (diff <= TARGET_ECHO_TOL_RAD) {
              // Real echo landed - clear pending, keep our value (may be
              // slightly more precise than the echo). No change signal
              // needed since data.target already equals the pending value.
              this.onStageEvent?.("provider", {
                path: "ap.heading_command",
                decision: "echo_dropped_match",
                reason: "diff_within_tol",
                rawValue: value,
                normalizedValue: rad,
                pendingValue: this.pendingTarget.value,
                diffRad: diff,
              });
              this.pendingTarget = null;
              break;
            }
            // Rev532 (Gemini audit #5): pypilot's watch can still send the
            // value from BEFORE our write; keep waiting for the real echo
            // instead of reverting the target (bounce, lost second nudge).
            const prevT = this.pendingTarget.prev;
            const nowW = Date.now();
            const ownEcho = this._recentTargetWrites.some((w) => nowW - w.ts < TARGET_PENDING_MS
              && Math.abs(shortestArcRad(rad, w.rad)) <= TARGET_ECHO_TOL_RAD);
            if (ownEcho || (typeof prevT === "number" && Math.abs(shortestArcRad(rad, prevT)) <= TARGET_ECHO_TOL_RAD)) {
              this.onStageEvent?.("provider", {
                path: "ap.heading_command",
                decision: "echo_dropped_stale",
                reason: "old_value_in_pending_window",
                rawValue: value,
                normalizedValue: rad,
                pendingValue: this.pendingTarget.value,
              });
              break;
            }
            // Rev350 (Carlos, 2026-09-29, cross-check LLM audit): diff
            // GRANDE dentro de la ventana pending. Antes: descartábamos
            // el valor y no limpiábamos pending → si pypilot no volvía
            // a publicar tras el drop, data.target quedaba rancio hasta
            // que expiraba pending Y pypilot re-emitía. Confirmado por
            // GPT-Codex: "la ventana dura 2.5 s pero el valor descartado
            // puede perderse indefinidamente". Ver memoria
            // [[backend-echo-cancel-drops-external-override]].
            //
            // Ahora: interpretamos diff > TOL como OVERRIDE EXTERNO
            // genuino (mando físico / UI nativo cambió target mientras
            // nuestra escritura estaba pendiente). Aplicamos el valor,
            // liberamos el gate, notificamos cambio. El caso Rev68
            // original (echo con mismo valor) sigue funcionando: cae en
            // la rama `<= TOL` y limpia pending sin cambiar target.
            const pendingSnap = this.pendingTarget.value;
            this.pendingTarget = null;
            this.onStageEvent?.("provider", {
              path: "ap.heading_command",
              decision: "external_override_applied",
              reason: "diff_over_tol_in_pending_window",
              rawValue: value,
              normalizedValue: rad,
              pendingValue: pendingSnap,
              diffRad: diff,
            });
            if (rad !== this.data.target) { this.data.target = rad; changed = true; changedField = "target"; }
            break;
          }
          {
            const prev = this.data.target;
            if (rad !== prev) { this.data.target = rad; changed = true; changedField = "target"; }
            this.onStageEvent?.("provider", {
              path: "ap.heading_command",
              decision: changed ? "accepted_change" : "accepted_noop",
              reason: "no_pending_window",
              rawValue: value,
              normalizedValue: rad,
              prevValue: prev,
            });
          }
        } else if (value === false && this.data.target !== null) {
          const prev = this.data.target;
          this.data.target = null;
          this.pendingTarget = null;
          changed = true;
          changedField = "target";
          this.onStageEvent?.("provider", {
            path: "ap.heading_command",
            decision: "accepted_change",
            reason: "value_false_cleared_target",
            rawValue: value,
            prevValue: prev,
          });
        }
        break;
      case "ap.mode":
        if (typeof value === "string") {
          const prev = this.data.mode;
          if (value !== prev) {
            this.data.mode = value;
            if (this.data.options.modes.length === 0) {
              this.data.options.modes.push(value);
            }
            changed = true;
            // Rev352: mode change also affects recomputeActions (some
            // actions like courseCurrentPoint gate on mode). Push "all"
            // so state+engaged+target+mode+availableActions stay in
            // sync. This IS a genuine multi-field change, not a
            // spurious drag.
            changedField = "all";
          }
          this.onStageEvent?.("provider", {
            path: "ap.mode",
            decision: changed ? "accepted_change" : "accepted_noop",
            rawValue: value,
            prevValue: prev,
          });
        }
        break;
      case "ap.modes":
        if (Array.isArray(value)) {
          this.pypilotModes = value.map(String);
          this.data.options.modes = [...this.pypilotModes];
          // Rev280 (audit T16): the "courseCurrentPoint" action's
          // availability depends on pypilotModes.includes("nav"), so
          // a late-arriving ap.modes payload (typical: pypilot
          // publishes it once its config loader has finished, a few
          // seconds after the initial catalog) must trigger a fresh
          // recomputeActions and a delta push. Previously the action
          // stayed unavailable until the next engage/disengage.
          this.recomputeActions();
          changed = true;
          changedField = "all";
        }
        break;
      case "ap.enabled": {
        const eng = !!value;
        this._lastRawEngaged = eng;
        // Rev70: echo cancellation on the engaged flag. See notes on
        // pendingEngaged. Without this, when the JS button POSTs an
        // engage, pypilot's 2 Hz watch tick may push ap.enabled=false
        // (its OLD stored value) between our set and pypilot's real
        // apply. That stale echo would flip data.engaged back to false,
        // publish a SK delta, and the JS button would grey out
        // momentarily - Carlos re-taps and the whole AP bounces
        // engage-disengage-engage. Ignore echoes that don't match the
        // pending intent while the pending window is open.
        if (this.pendingEngaged && Date.now() < this.pendingEngaged.until) {
          const pendVal = this.pendingEngaged.value;
          if (eng === pendVal) {
            this.pendingEngaged = null;
            if (!eng) this._cancelVirtualTackOnDisengage("disengage echo");
            this.onStageEvent?.("provider", {
              path: "ap.enabled",
              decision: "echo_dropped_match",
              rawValue: value,
              normalizedValue: eng,
              pendingValue: pendVal,
            });
          } else {
            this.onStageEvent?.("provider", {
              path: "ap.enabled",
              decision: "echo_dropped_stale",
              rawValue: value,
              normalizedValue: eng,
              pendingValue: pendVal,
            });
          }
          break;
        }
        const st: ApState = eng ? "enabled" : "disabled";
        const prevState = this.data.state;
        const prevEngaged = this.data.engaged;
        if (this.data.state !== st || this.data.engaged !== eng) {
          this.data.state = st;
          this.data.engaged = eng;
          changed = true;
          changedField = "engaged";
          // Rev506: AP off from ANY source (pypilot itself, physical
          // remote, native UI, KIP switch, /raw) annuls the virtual tack.
          if (!eng) this._cancelVirtualTackOnDisengage("disengaged externally");
          // Rev508: steer-dropped alarm (skip our own recovery cycle).
          // Rev522: only a real engaged -> disengaged transition. The
          // first ap.enabled=false after a (re)connect is the initial
          // sync, not someone taking the AP off (fired on every SK
          // restart in port).
          if (!eng && prevEngaged === true && Date.now() >= this._recoveryCycleUntil) {
            try { this.onExternalDisengage?.(); } catch { /* observer only */ }
          }
        }
        this.onStageEvent?.("provider", {
          path: "ap.enabled",
          decision: changed ? "accepted_change" : "accepted_noop",
          rawValue: value,
          normalizedValue: eng,
          prevValue: prevEngaged,
          prevState,
        });
        break;
      }
    }
    if (changed) this.recomputeActions();
    return changedField;
  }

  // Rev711 (forum, Moeritsen 2026-11-16; tested on Tunatunes): losing the
  // link to pypilot_web does NOT disengage the TinyPilot - it keeps
  // steering on its own. Reporting engaged=false here showed "AP off" in
  // the visor, KIP and Signal K while the pilot was steering, and the visor
  // greyed the AP button so it could not be taken off. Keep the last known
  // engaged state; only the state says "off-line". pypilot's own ap.enabled
  // corrects it when the link is back.
  markOffline(): void {
    if (this.data.state !== "off-line") {
      this.data.state = "off-line";
      this.pendingEngaged = null;
      this.pendingTarget = null;
      this.recomputeActions();
    }
  }

  // ---- write path ----

  // Rev255 (Carlos): _setWithRetry tolerates a transient socket
  // hiccup - a socket.io reconnect can drop `.connected` for a few
  // hundred ms. Try the emit up to 3 times with 250 ms + 750 ms
  // backoff before giving up. Total worst-case latency added to a
  // successful order: ~1 s (only when the socket was actually flapping).
  // If all three attempts fail the socket really is offline; the
  // caller then throws so the visor learns the truth instead of
  // reporting a false success.
  private async _setWithRetry(
    name: string,
    value: unknown,
    isStale?: () => boolean,
  ): Promise<boolean> {
    if (this.client.set(name, value)) return true;
    if (isStale && isStale()) return false;
    await new Promise((r) => setTimeout(r, 250));
    if (isStale && isStale()) return false;
    if (this.client.set(name, value)) return true;
    if (isStale && isStale()) return false;
    await new Promise((r) => setTimeout(r, 750));
    if (isStale && isStale()) return false;
    return this.client.set(name, value);
  }

  // Rev271 (audit R01+R04): every engage/disengage intent bumps a
  // generation counter and cancels any pending NAV-mode timer. The
  // async _setWithRetry checks isStale() before each retry, so a
  // disengage that lands during a hanging engage retry (or vice versa)
  // prevents the older order from ever reaching pypilot.
  private _bumpEngageGen(): number {
    this.engageGen += 1;
    if (this.navPendingTimer) {
      clearTimeout(this.navPendingTimer);
      this.navPendingTimer = null;
    }
    return this.engageGen;
  }

  private async setState(state: string): Promise<boolean> {
    const st = this.data.options.states.find((s) => s.name === state);
    if (!st) throw new Error(`Invalid state: ${state}`);
    // Rev70: optimistic + echo-cancellation on ap.enabled. Same rationale
    // as setTarget: SK subscribers see the ordered engaged state in the
    // same tick as the write, and receiveValue() ignores stale pypilot
    // echoes while pending.
    const eng = st.engaged;
    const apSt: ApState = eng ? "enabled" : "disabled";
    // Rev506 (Carlos sea trial 2026-10-18): taking the AP off annuls a
    // running virtual tack ("si quito AP la virada queda anulada"). The
    // FSM used to keep driving after a disengage and then rejected the
    // sailor's own targets ("FSM is driving") until it finished.
    if (!eng) this._cancelVirtualTackOnDisengage("disengage order");
    try { this.onAppEngageOrder?.(); } catch { /* observer only */ }
    // Rev271 (audit R01+R04): bump generation and cancel any NAV
    // pending timer. If this call is superseded before we make it past
    // the retry backoff, the stale isStale() check aborts the retry
    // and we throw without mutating optimistic state.
    const gen = this._bumpEngageGen();
    // Rev351 (Carlos, 2026-09-29, sea-trial QA Rev350): optimist STATE
    // + pending window BEFORE the await. Antes: pendingEngaged sólo se
    // seteaba tras el ACK de pypilot. Durante ese await (~10 s en engage
    // observados por Carlos en localhost), el watch 2 Hz de pypilot
    // seguía emitiendo `ap.enabled=false` (stale) y el receiveValue lo
    // aplicaba como estado real → push SK engaged=false → visor
    // revertía la UI optimista. Disengage no lo sufría porque pypilot
    // aplica disable en < 500 ms y el echo real llegaba inmediato.
    //
    // Fix: setear pendingEngaged + data.state/engaged + notifyChanged
    // ANTES del _setWithRetry, con ventana extendida a 15 s para cubrir
    // el peor caso de latencia pypilot. Si el set falla, revertimos.
    const prevState = this.data.state;
    const prevEngaged = this.data.engaged;
    this.pendingEngaged = { value: eng, until: Date.now() + 15000 };
    this.data.state = apSt;
    this.data.engaged = eng;
    this.recomputeActions();
    // Rev84: publish ONLY the engaged/state/actions delta - do NOT
    // include target. If setTarget was called in parallel, its own
    // notifyChanged("target") will publish the new target value
    // independently. Publishing target here would carry the STALE
    // apProvider.data.target and clobber JS state.target if this
    // delta happens to land second.
    this.notifyChanged("engaged");
    // Rev254 (Carlos audit): reject the write on offline socket.
    // Rev255: retry with backoff to tolerate socket.io reconnects.
    // Rev351: on failure, revert the optimist so the UI reflects
    // reality (unless a newer bump has already overwritten us).
    if (!(await this._setWithRetry("ap.enabled", eng, () => this.engageGen !== gen))) {
      if (this.engageGen === gen) {
        this.pendingEngaged = null;
        this.data.state = prevState;
        this.data.engaged = prevEngaged;
        this.recomputeActions();
        this.notifyChanged("engaged");
      }
      if (this.engageGen !== gen) {
        throw new Error("engage/disengage superseded by newer order");
      }
      throw new Error("pypilot offline: engage/disengage not delivered");
    }
    // Rev271: last-check after the successful set - a newer bump could
    // have won the race between the emit and this line. If superseded,
    // the winning order has already published its own optimist; leave
    // state alone and let the winner's echo reconcile.
    if (this.engageGen !== gen) {
      throw new Error("engage/disengage superseded after write");
    }
    // Rev351: pypilot ACK-eó el set. Reduce la ventana pending al
    // valor normal (2.5 s) porque el eco real llegará en < 1 s típico.
    this.pendingEngaged = { value: eng, until: Date.now() + TARGET_PENDING_MS };
    this._scheduleEngagedReconcile();
    return eng;
  }

  /** Rev532 (GPT audit #5): when the echo window closes, take what pypilot
   *  last said. A remote / pypilot "off" that landed inside the window was
   *  dropped as stale and would otherwise leave the visor showing AP ON. */
  private _scheduleEngagedReconcile(): void {
    if (this._engagedReconcileTimer) clearTimeout(this._engagedReconcileTimer);
    this._engagedReconcileTimer = setTimeout(() => {
      this._engagedReconcileTimer = null;
      if (this.pendingEngaged && Date.now() < this.pendingEngaged.until) return;
      this.pendingEngaged = null;
      const raw = this._lastRawEngaged;
      if (raw === null || raw === this.data.engaged) return;
      // eslint-disable-next-line no-console
      console.log(`[apProvider] engaged reconciled to pypilot's last value: ${raw}`);
      const f = this.receiveValue("ap.enabled", raw);
      if (f) this.notifyChanged(f);
    }, TARGET_PENDING_MS + 150);
    try { (this._engagedReconcileTimer as any).unref?.(); } catch { /* silent */ }
  }

  /** Rev633 (GPT re-audit 2026-11-06 R01): a mode switch that only stands
   *  while `stillWanted()` says so - checked before the write and before
   *  every retry. AUTOWIND uses it, so turning AUTOWIND off stops a retry
   *  that has not gone out yet. */
  async setModeIfWanted(mode: string, stillWanted: () => boolean): Promise<void> {
    return this.setMode(mode, false, stillWanted);
  }

  // Rev633 (GPT re-audit 2026-11-06 R07): `internal` marks the virtual
  // tack's own writes, per call. It used to be a shared flag held across
  // an await, and an outside call arriving during a retry inherited it.
  private async setMode(mode: string, internal = false, stillWanted?: () => boolean): Promise<void> {
    // Rev547 (2026-10-25 22:14-22:16): pypilot accepts ap.mode="nav" even
    // without a route (no APB); the route follower then found NAV with no
    // route, went to compass and said "route lost" - twice. NAV only when
    // pypilot offers it (= an active route is feeding APB).
    if (String(mode).toLowerCase() === "nav" && !this.pypilotModes.includes("nav")) {
      throw new Error("NAV needs an active route (activate one in Freeboard first)");
    }
    // Rev390: same guard as setTarget — reject external mode changes
    // while the FSM is driving. If the sailor really wants to abort
    // the maneuver, they tap TACK a second time or call /virtual-tack/
    // cancel, which flows through cancelVirtualTack and rolls back
    // cleanly.
    if (this._virtualTack && !internal) {
      const active = this._virtualTack.phase !== "idle"
        && this._virtualTack.phase !== "completed"
        && this._virtualTack.phase !== "cancelled"
        && this._virtualTack.phase !== "failed";
      if (active) {
        // eslint-disable-next-line no-console
        console.log(`[virtual-tack] rejected external setMode '${mode}' (FSM is driving)`);
        // Rev630 (GPT audit 2026-11-05 F02): a refusal, not a silent return -
        // AUTOWIND took the return for success and changed the profile.
        // Same wording as setTarget's refusal.
        throw new Error("mode change refused: virtual tack is driving the pilot");
      }
    }
    if (
      this.data.options.modes.length > 0 &&
      !this.data.options.modes.includes(mode)
    ) {
      throw new Error(`Invalid mode: ${mode}`);
    }
    // Rev292 (Carlos, navigating - bug C "piloto girando loco"):
    // snapshot the OLD mode so we can decide whether the transition
    // needs a heading_command re-anchor. Pypilot's ap.heading_command
    // lives in different spaces depending on the mode:
    //   compass/gps/nav   -> compass heading in degrees 0..360
    //   wind              -> AWA in degrees -180..+180
    //   true wind         -> TWA in degrees -180..+180
    // A stale value from the previous mode (say a 90° heading) becomes
    // a 90° AWA when we cross into wind mode, and pypilot promptly
    // tries to swing the boat toward it — the "piloto se vuelve loco"
    // symptom Carlos reported on Rev280 sea trial. The fix: right
    // after ap.mode changes, force heading_command to the CURRENT
    // measurement in the destination space, so the pilot has a
    // sane target and never chases a value that meant something else.
    const oldMode = String(this.data.mode || "").toLowerCase();
    const newMode = String(mode || "").toLowerCase();
    // Rev279 (audit follow-up B): bump modeGen so a stale mode retry
    // aborts before overwriting a newer setMode / setState intent.
    // Rev812 (GPT F2, Gemini #12, SAFETY): with the pilot engaged, a change
    // across the compass <-> wind boundary needs a FRESH measurement in the
    // new space - checked BEFORE the mode is written. None = refused, the
    // boat stays in the mode it is in.
    let anchorPlan: ReturnType<typeof decideReAnchor> | null = null;
    if (this.data.engaged && !internal) {
      anchorPlan = decideReAnchor(oldMode, newMode, this._freshMeasurements());
      // eslint-disable-next-line no-console
      console.log(`[apProvider.setMode] ${anchorPlan.reason}`);
      if (anchorPlan.refuse) throw new Error(anchorPlan.reason);
    }
    const seqBeforeMode = this._receiptSeq();
    const gen = ++this.modeGen;
    // Rev254 (Carlos audit): fail explicit when pypilot offline.
    // Rev255: retry with backoff.
    const unwanted = () => !!stillWanted && !stillWanted();
    if (unwanted()) throw new Error("mode change no longer wanted");
    if (!(await this._setWithRetry("ap.mode", mode, () => this.modeGen !== gen || unwanted()))) {
      if (unwanted()) throw new Error("mode change no longer wanted");
      if (this.modeGen !== gen) {
        throw new Error("mode change superseded by newer order");
      }
      throw new Error("pypilot offline: mode change not delivered");
    }
    if (this.modeGen !== gen) {
      throw new Error("mode change superseded after write");
    }
    // Rev292: re-anchor across the compass <-> wind boundary.
    // Rev812: only once pypilot has CONFIRMED the new mode (an echo received
    // after our write), from fresh data, verified - see _anchorAfterModeChange.
    if (anchorPlan && anchorPlan.shouldReAnchor) {
      void this._anchorAfterModeChange(mode, oldMode, newMode, seqBeforeMode);
    }
  }

  /** Rev812 (safety audit 2026-11-28): the measurements a mode change or an
   *  engage may anchor to - each one fresh, or null. */
  private _freshMeasurements(): FreshMeasurements {
    const values = (this.client as any).getValues?.() || {};
    const ageOf = (k: string): number | null => {
      try { const a = (this.client as any).getValueAgeMs?.(k); return typeof a === "number" ? a : null; } catch { return null; }
    };
    const apH = values["ap.heading"];
    const apAge = ageOf("ap.heading");
    const modeAge = ageOf("ap.mode");
    const apHeadingDeg = typeof apH === "number" && Number.isFinite(apH) && apAge != null && apAge <= HEADING_FRESH_MS
      && modeAge != null && modeAge >= MODE_SETTLED_MS && values["ap.mode"] === this.data.mode ? apH : null;
    const h = this._readHeadingRad();
    const wind = (path: string): number | null => {
      try { const v = freshSk(this.app?.getSelfPath?.(path), WIND_FRESH_MS); return v === null ? null : v * RAD_TO_DEG; } catch { return null; }
    };
    return {
      apHeadingDeg,
      compassDeg: h === null ? null : (((h * RAD_TO_DEG) % 360) + 360) % 360,
      awaDeg: wind("environment.wind.angleApparent"),
      twaDeg: wind("environment.wind.angleTrueWater"),
    };
  }

  /** Rev812: receipt counter of the client (null on a client without it). */
  private _receiptSeq(): number | null {
    try { const n = (this.client as any).receiptSeq?.(); return typeof n === "number" ? n : null; } catch { return null; }
  }

  /** Rev812 (GPT F16): wait until `key` equals `expected` AND that value
   *  arrived after `seq` (taken before the order) - a value already cached
   *  from before is not an echo. */
  private async _waitEcho(key: string, expected: unknown, seq: number | null, timeoutMs: number, abort?: () => boolean): Promise<boolean> {
    const t0 = Date.now();
    const since = (this.client as any).receivedSince;
    while (Date.now() - t0 < timeoutMs) {
      if (abort && abort()) return false;
      const v = (this.client as any).getValues?.() || {};
      if (v[key] === expected && (seq == null || typeof since !== "function" || since.call(this.client, key, seq))) return true;
      await new Promise<void>((r) => setTimeout(r, 50));
    }
    return false;
  }

  /** Rev292 / Rev532 / Rev812: after a compass <-> wind change with the pilot
   *  engaged, wait for pypilot's echo of the mode (none in 3 s = nothing is
   *  written), give it a few loops (it recomputes the command itself, often
   *  wrongly - Rev515), then write the anchor from FRESH data and check it
   *  once more. Any newer order (target, mode, disengage, virtual tack) ends it. */
  private async _anchorAfterModeChange(mode: string, oldMode: string, newMode: string, seq: number | null): Promise<void> {
    const tg = this.targetGen, mg = this.modeGen;
    const stale = () => this.targetGen !== tg || this.modeGen !== mg || !this.data.engaged || this.isVirtualTackActive();
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    try {
      if (!(await this._waitEcho("ap.mode", mode, seq, 3000, stale))) {
        // eslint-disable-next-line no-console
        console.log(`[apProvider.setMode] ${mode} not confirmed by pypilot in 3 s: no anchor written`);
        return;
      }
      await sleep(400);
      for (let attempt = 0; attempt < 2; attempt++) {
        if (stale()) return;
        const d = decideReAnchor(oldMode, newMode, this._freshMeasurements());
        if (!d.shouldReAnchor || d.valueDeg == null) {
          // eslint-disable-next-line no-console
          console.log(`[apProvider.setMode] anchor not written: ${d.reason}`);
          return;
        }
        const cmd = Number(((this.client as any).getValues?.() || {})["ap.heading_command"]);
        const off = Number.isFinite(cmd) ? Math.abs(((cmd - d.valueDeg) % 360 + 540) % 360 - 180) : 999;
        if (off <= 5) return;
        // eslint-disable-next-line no-console
        console.log(`[apProvider.setMode] anchor ${d.reason} (pypilot had ${Number.isFinite(cmd) ? cmd.toFixed(1) : "?"}deg)`);
        this.client.set("ap.heading_command", d.valueDeg);
        await sleep(1200);
      }
    } catch { /* best-effort */ }
  }

  /** Rev390: `internal` = a write of _runVirtualTack itself, so the
   *  external-write guard below can tell our FSM's writes from frontend
   *  writes (nudges, adjust target, legacy countdown) that would compete
   *  with the maneuver. Rev633: per call, see setMode. */
  /** Rev639 (GPT re-audit Rev638 C2): a target that only stands while
   *  `stillWanted()` says so - checked before the write and before every
   *  retry, like setModeIfWanted. */
  /** Rev645 (GPT re-audit Rev641 B1): `expectedGen` = the generation the
   *  caller saw when it took its intent. It is compared and the new
   *  generation reserved in one synchronous step, so the caller's own order
   *  is not mistaken for a newer one. Returns the order's generation. */
  async setTargetIfWanted(rad: number, stillWanted: () => boolean, expectedGen?: number): Promise<number> {
    return this.setTarget(rad, false, stillWanted, expectedGen);
  }

  /** Rev639 (C1): bumped by every target order that goes through here, so a
   *  caller can tell whether anyone ordered another target since its own. */
  targetGeneration(): number { return this.targetGen; }

  private async setTarget(rad: number, internal = false, stillWanted?: () => boolean, expectedGen?: number): Promise<number> {
    // Rev390 (Carlos, 2026-10-01, QA Rev389): reject external target
    // writes while a virtual tack is driving the pilot. Rev389 QA
    // caught a mid-maneuver `setTarget rad=0.9250 deg=53.00` that
    // competed with the FSM's own intermediate (`rad=0.4498 deg=25.77`)
    // and ultimately corrupted the maneuver. We now swallow any
    // target write that didn't originate from _runVirtualTack itself.
    if (this._virtualTack && !internal) {
      const active = this._virtualTack.phase !== "idle"
        && this._virtualTack.phase !== "completed"
        && this._virtualTack.phase !== "cancelled"
        && this._virtualTack.phase !== "failed";
      if (active) {
        // eslint-disable-next-line no-console
        console.log(`[virtual-tack] rejected external setTarget rad=${rad.toFixed(4)} (FSM is driving)`);
        return this.targetGen;
      }
    }
    // Rev272 (audit R07): reject at the boundary. Downstream callers
    // (pypilot, echo cancellation, shortestArcRad) all assume a finite
    // radian value in a sane range. An integration accidentally
    // handing us Infinity, NaN or an astronomically large radian
    // must fail loud instead of poisoning state.
    if (!Number.isFinite(rad) || Math.abs(rad) > 100) {
      throw new Error(`Invalid target rad: ${rad}`);
    }
    // Rev532 (Gemini audit #1/#6): send the target in the mode's own
    // range - compass family 0..360, wind family -180..180. A compass
    // tack from 120 to starboard went out as -140, and a -10 at 005 as -5
    // (the SK autopilot API also hands us compass targets as -pi..pi).
    // Self-audit Rev540: the virtual tack's own writes are already in the
    // right space (compass steps 0..2pi, final wind angle -pi..pi) and
    // data.mode can still be the old mode if pypilot's echo was late.
    if (!internal) rad = this._normTargetRad(rad);
    const deg = rad * RAD_TO_DEG;
    // Rev199 (Carlos): trace the values so we can tell whether SK
    // Autopilot API normalises rad to [-pi, pi] BEFORE it reaches us
    // (we ship unnormalised to force pypilot to honour the sailor's
    // side).
    // eslint-disable-next-line no-console
    console.log(`[apProvider.setTarget] rad=${rad.toFixed(4)} deg=${deg.toFixed(2)}`);
    // Rev279 (audit follow-up B): bump targetGen so a stale target
    // retry aborts before overwriting a newer setTarget. Without this
    // guard, target=1 rad → 2 rad → retry(1 rad) ended up leaving
    // 1 rad on pypilot.
    // Rev645 (B1): compare and reserve with nothing async in between.
    if (expectedGen !== undefined && this.targetGen !== expectedGen) throw new Error("target superseded by newer order");
    const gen = ++this.targetGen;
    // Rev532 (GPT audit #1): a mode change also makes the retry stale -
    // a compass 120 retried after the switch to wind would be AWA 120.
    const mg = this.modeGen;
    const unwanted = () => !!stillWanted && !stillWanted();
    if (unwanted()) throw new Error("target no longer wanted");
    const stale = () => this.targetGen !== gen || this.modeGen !== mg || unwanted();
    // Rev254 (Carlos audit): reject BEFORE mutating optimistic target.
    // Rev255: retry with backoff.
    if (!(await this._setWithRetry("ap.heading_command", deg, stale))) {
      if (stale()) {
        throw new Error("target superseded by newer order");
      }
      throw new Error("pypilot offline: target not delivered");
    }
    if (stale()) {
      throw new Error("target superseded after write");
    }
    const prevTarget = typeof this.data.target === "number" ? this.data.target : null;
    this.data.target = rad;
    this.pendingTarget = { value: rad, until: Date.now() + TARGET_PENDING_MS, prev: prevTarget };
    this._noteTargetWrite(rad, prevTarget);
    this._scheduleTargetReconcile();
    this.notifyChanged("target");
    return gen;
  }

  /** Rev532: compass / gps / nav targets in [0, 2pi), wind / true wind in (-pi, pi]. */
  private _normTargetRad(rad: number): number {
    const m = String(this.data.mode || "").toLowerCase();
    return m.includes("wind") ? normalizeSignedPi(rad) : normalizeTwoPi(rad);
  }

  private async adjustTarget(rad: number): Promise<void> {
    // Rev272 (audit R07): reject non-finite deltas at the boundary.
    // Rev292 (Carlos, navigating - bug C "piloto girando loco"):
    // tighten the ceiling. `adjustTarget` is called from user nudges
    // (max nudgeBig = 100°, so ~1.75 rad in extreme configurations)
    // and never for tacks (those go through this.tack() → setTarget
    // absolute). A single adjustTarget above 90° is either a bug in
    // the caller or a corrupt payload — refuse it before it reaches
    // pypilot, where it becomes an untraceable heading sweep.
    if (!Number.isFinite(rad) || Math.abs(rad) > Math.PI / 2) {
      throw new Error(`Invalid adjust rad: ${rad} (max ±π/2 = ±90°)`);
    }
    // Rev272 (audit R06): serialise on the shared chain. base must be
    // read AFTER any pending adjust has committed data.target,
    // otherwise two concurrent +Δ calls both start from the same
    // stale base and collapse into one increment. The chain never
    // rejects (errors are surfaced through the returned promise), so
    // one caller's throw does not poison the next caller's turn.
    const run = async (): Promise<void> => {
      // Rev532 (GPT audit #2): +-1 / +-10 from KIP, the SK autopilot API or
      // a PUT action during a virtual tack move its destination (same as
      // the visor), instead of writing a target that fights the FSM.
      if (this.isVirtualTackActive()) {
        if (this.adjustVirtualTack(rad)) return;
        throw new Error("target adjust refused: virtual tack is driving the pilot");
      }
      // Rev545 (Carlos 2026-10-23, decision #5): in NAV pypilot steers from
      // the route (APB) and would overwrite any target. A +-1/+-10 means
      // "I take over": compass, current heading + the nudge.
      if (this.data.engaged && String(this.data.mode || "").toLowerCase() === "nav") {
        // Rev746: the compass heading (in NAV pypilot's ap.heading is the
        // track, a few degrees off with current or leeway).
        // Rev812 (GPT F7, SAFETY): one transaction - fresh heading, compass
        // confirmed by pypilot, target verified - that stops as soon as the
        // sailor gives another order. No fresh heading = refused, the pilot
        // stays in NAV (it used to switch to compass and say nothing).
        await this.holdCompass(rad, "nav nudge");
        return;
      }
      if (this.data.engaged) {
        // Rev812 (GPT F6, SAFETY): no known target = no relative nudge. Base 0
        // turned a +1 into "steer course 1".
        if (typeof this.data.target !== "number" || !Number.isFinite(this.data.target)) {
          throw new Error("target adjust refused: the current target is unknown");
        }
        const base = this.data.target;
        const newRad = this._normTargetRad(base + rad);   // Rev532 (Gemini #6)
        // Rev279 (audit follow-up B): adjustTarget also bumps targetGen
        // so an in-flight absolute setTarget cannot silently overwrite
        // the adjusted value from a retry (and vice versa).
        const gen = ++this.targetGen;
        const mg = this.modeGen;   // Rev532 (GPT audit #1)
        const stale = () => this.targetGen !== gen || this.modeGen !== mg;
        // Over NMEA 2000, whole degrees go as +-1/+-10 presses: relative, so
        // they add up in pypilot however quickly the sailor taps.
        const deltaDeg = Math.round(rad * RAD_TO_DEG * 1000) / 1000;
        if (Number.isInteger(deltaDeg) && !stale() && this.client.adjustHeading?.(deltaDeg)) {
          this.data.target = newRad;
          this.pendingTarget = { value: newRad, until: Date.now() + TARGET_PENDING_MS, prev: base };
          this._noteTargetWrite(newRad, base);
          this._scheduleTargetReconcile();
          this.notifyChanged("target");
          return;
        }
        // Rev254 (Carlos audit): same reject-before-optimistic guard.
        // Rev255: retry with backoff.
        if (!(await this._setWithRetry("ap.heading_command", newRad * RAD_TO_DEG, stale))) {
          if (stale()) {
            throw new Error("target adjust superseded by newer order");
          }
          throw new Error("pypilot offline: target adjust not delivered");
        }
        if (stale()) {
          throw new Error("target adjust superseded after write");
        }
        this.data.target = newRad;
        this.pendingTarget = { value: newRad, until: Date.now() + TARGET_PENDING_MS, prev: base };
        this._noteTargetWrite(newRad, base);
        this._scheduleTargetReconcile();
        // Rev84: publish ONLY the target delta.
        this.notifyChanged("target");
      } else if (this.allowDodge) {
        await this.dodge(rad);
      } else {
        throw new Error("Adjust while disengaged requires allowDirectServo");
      }
    };
    const next = this._adjustChain.then(run, run);
    // Swallow rejection on the chain slot so the next queued caller
    // still runs. The returned promise (`next`) still rejects for
    // this caller as expected.
    this._adjustChain = next.catch(() => undefined);
    return next;
  }

  /** Rev387: public idempotent start entry-point for the new
   *  POST /virtual-tack/start endpoint. Rejects a start when another
   *  virtual tack is already active (not terminal). If called with the
   *  same requestId as the active tack, returns its id without starting
   *  a new one — makes the frontend safe to retry the request. */
  async startVirtualTack(opts: {
    direction: TackDirection;
    requestId?: string | null;
    /** Rev416 (Carlos sea trial 2026-10-04, obs #12): optional override
     *  of the FINAL wind angle. If present (and finite + in (-π, π]),
     *  the FSM aims the AP at this angle instead of the AWA mirror.
     *  Use case: trim closer-hauled or bear-away a few degrees in the
     *  new tack without having to nudge afterwards. */
    finalAngleRadOverride?: number | null;
    /** Rev511: required for a gybe the long way (> 180 deg). */
    confirmLongJibe?: boolean;
  }): Promise<{ id: string; alreadyRunning: boolean; windMode: WindMode }> {
    const current = this._virtualTack;
    if (current) {
      const terminal = ["completed", "cancelled", "failed"];
      if (!terminal.includes(current.phase)) {
        if (opts.requestId && current.requestId === opts.requestId) {
          return { id: current.id, alreadyRunning: true, windMode: current.windMode as WindMode };
        }
        throw new Error(`virtual-tack already active (phase=${current.phase}, id=${current.id})`);
      }
    }
    const modeStr = String(this.data.mode || "").toLowerCase();
    if (modeStr !== "wind" && modeStr !== "true wind") {
      throw new Error(`virtual-tack only valid in wind modes (current=${modeStr})`);
    }
    if (!this.data.engaged) throw new Error("virtual-tack requires engaged autopilot");
    // Rev407 (Carlos sea trial 2026-10-03, audit E+M): validate all
    // preconditions BEFORE the fire-and-forget runner. Previously, missing
    // heading made _runVirtualTack throw AFTER startVirtualTack had
    // returned {id:"", alreadyRunning:false, windMode}; the HTTP route
    // responded 200 and the sailor saw no virtual-tack, no error, nothing
    // in the UI. Carlos sea trial showed this as "pypilot silent" cases.
    const headingRad = this._readHeadingRad();
    if (headingRad === null) {
      throw new Error("virtual-tack: heading not available (SK bus + pypilot cache both empty)");
    }
    const windMode = modeStr as WindMode;
    // Rev409 (Carlos QA Rev408 sea trial 2026-10-03 19:30): the "angle
    // we mirror" has to be the CURRENT AWA from the sensor, NOT
    // this.data.target. The sailor saw the diamond go to aleta babor
    // casi popa (~-135°) when they expected través port (-90°).
    //
    // Root cause: Rev408 cancel leaves data.target = AWA at the moment
    // of cancel. If the boat kept rotating a bit between cancel and the
    // next tap, data.target is stale by that same amount, and the FSM
    // mirrors the STALE angle. computeTackGeometry (angleNewRad =
    // -angleStartSigned) is correct — the input was wrong.
    //
    // The visor's _tackStartFresh already uses state.windAngle (sensor
    // direct). Mirroring that same source backend-side keeps them in
    // sync and matches the physical "swap bordos" expectation.
    const awaPath = windMode === "wind"
      ? "environment.wind.angleApparent"
      : "environment.wind.angleTrueWater";
    // Rev812 (GPT F3, Gemini #3, SAFETY): only a FRESH measured wind angle
    // (valid timestamp, <= 3 s). The fallback to data.target is gone: the
    // target is what the sailor asked, not where the wind is, and can even
    // be on the other side. No fresh wind = no manoeuvre.
    let awaRad: number | null = null;
    try { awaRad = freshSk(this.app?.getSelfPath?.(awaPath), WIND_FRESH_MS); } catch { /* noop */ }
    if (awaRad === null) {
      throw new Error(`virtual-tack: no fresh wind angle (${awaPath}) - manoeuvre refused`);
    }
    // Rev416 fix #12: pass the sailor's optional final-angle override
    // through to the FSM. computeTackGeometry inside _runVirtualTack
    // discards invalid values (non-finite, |rad|>π) so the fallback is
    // always the AWA mirror.
    const validAngle = (v: unknown): number | null =>
      typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= Math.PI ? v : null;
    // The sailor's own final angle wins; otherwise the tack exit's, if on.
    const finalAngleOverride = validAngle(opts.finalAngleRadOverride) ?? (() => {
      try { return validAngle(this.vtExitAngleRad?.(awaRad as number, windMode, this.data.target)); }
      catch { return null; }
    })();
    // Rev511: same geometry the FSM will compute; refuse a long-way gybe
    // unless the sailor confirmed it. Rev515 (Carlos 2026-10-19: 7 asks
    // in a sail of deliberate gybes): only right after a cancel, which is
    // the 2026-10-18 18:11:44 accident (second tap 3 s after cancelling).
    if (!opts.confirmLongJibe && Date.now() - this._lastVtCancelTs < LONG_JIBE_CONFIRM_AFTER_CANCEL_MS) {
      const g = computeTackGeometry({
        angleStartRad: awaRad,
        hStartRad: headingRad,
        direction: opts.direction,
        angleNewRadOverride: finalAngleOverride ?? undefined,
      });
      if (needsLongJibeConfirm(g)) {
        const err: any = new Error(
          `virtual-tack: gybe the long way (${(g.deltaHRad * RAD_TO_DEG).toFixed(0)} deg) needs confirmation`,
        );
        err.code = "confirm_long_jibe";
        err.deltaDeg = g.deltaHRad * RAD_TO_DEG;
        throw err;
      }
    }
    // Rev880 (P1): the true wind of the 10 s before, for the turn by the true
    // wind (sailed only with the switch on; otherwise kept as a shadow).
    let trueWind: TrueWindMean | null = null;
    if (windMode === "wind") {
      try { trueWind = this.vtTrueWind?.() ?? null; } catch { trueWind = null; }
    }
    let wantTrue = false;
    try { wantTrue = !!this.vtTurnTrue?.(); } catch { wantTrue = false; }
    this._runVirtualTack(opts.direction, windMode, headingRad, awaRad, finalAngleOverride, { trueWind, wantTrue }).catch((e: any) => {
      // eslint-disable-next-line no-console
      console.log(`[startVirtualTack] driver threw: ${e?.message || e}`);
    });
    // Attach the requestId to the just-created VT state (the FSM has
    // populated this._virtualTack synchronously before the first await).
    if (this._virtualTack && opts.requestId) {
      this._virtualTack.requestId = opts.requestId;
    }
    const id = this._virtualTack?.id ?? "";
    return { id, alreadyRunning: false, windMode };
  }

  /** Rev407 (audit B): unified heading reader. Cascades SK bus (true/mag)
   *  → pypilot client cache (ap.heading / imu.heading). Returns radians or
   *  null if ALL sources are empty. Used by BOTH startVirtualTack (as a
   *  precondition) and the _runVirtualTack loop (so the loop sees the same
   *  heading source the planner saw). */
  /** Rev746: public for the route follower's safe exit. */
  readHeadingRad(): number | null { return this._readHeadingRad(); }

  /** Rev812 (safety audit 2026-11-28: GPT F7/F12, Gemini #13): compass mode
   *  on the current heading (+ `deltaRad`), as one transaction:
   *   1. a fresh compass heading, or refuse (nothing is written);
   *   2. compass written and CONFIRMED by pypilot (echo after our write);
   *   3. a few pypilot loops (it recomputes the command itself on a mode
   *      change, Rev515), then the target, checked and rewritten once.
   *  Any order from the sailor meanwhile (target, mode, disengage) ends it:
   *  every write carries the generation taken at the start. Throws with the
   *  reason when it could not complete. */
  async holdCompass(deltaRad = 0, why = "hold compass"): Promise<void> {
    const hRad = this._readHeadingRad();
    if (hRad === null) throw new Error(`${why}: no fresh heading - refused`);
    const want = hRad + deltaRad;
    const seq = this._receiptSeq();
    await this.setMode("compass", true);
    const mg = this.modeGen;
    const gone = () => this.modeGen !== mg || !this.data.engaged;
    if (!(await this._waitEcho("ap.mode", "compass", seq, 3000, gone))) {
      throw new Error(gone() ? `${why}: superseded` : `${why}: pypilot did not confirm compass mode in 3 s`);
    }
    await new Promise<void>((r) => setTimeout(r, 400));
    if (gone()) throw new Error(`${why}: superseded`);
    const still = () => !gone();
    let gen = await this.setTarget(want, false, still);
    for (let attempt = 0; attempt < 2; attempt++) {
      await new Promise<void>((r) => setTimeout(r, 1200));
      if (gone() || this.targetGen !== gen) return;   // the sailor took over: theirs stands
      const cmd = Number(((this.client as any).getValues?.() || {})["ap.heading_command"]);
      if (Number.isFinite(cmd) && Math.abs(((cmd - want * RAD_TO_DEG) % 360 + 540) % 360 - 180) <= 2) return;
      gen = await this.setTarget(want, false, still, gen);
    }
  }
  private _readHeadingRad(): number | null {
    // Rev532 (Gemini audit #7): the virtual tack writes these headings
    // back to pypilot as compass targets, so read them in pypilot's own
    // frame first. navigation.headingTrue adds the variation (and may be
    // another compass): with 15 deg of variation the first step was
    // 15 deg off.
    // Rev746 (Carlos sea trial 2026-11-23, SAFETY): pypilot's ap.heading is
    // the heading OF THE CURRENT MODE - in wind / true wind mode it is the
    // wind angle, not the boat's heading. Read first (Rev532) it made a
    // starboard tack from wind mode start from AWA 45 deg instead of the
    // real 149 deg heading, and send 113 deg: the bow swung to PORT. The
    // compass (imu.heading, same frame as compass mode) comes first now;
    // ap.heading only when pypilot is in compass mode.
    // Rev809 (Carlos sea trial 2026-11-28 16:51, SAFETY): every source must
    // be FRESH. imu.heading_lowpass is only streamed while the IMU fallback
    // is on; otherwise the cache keeps its last value for hours. All four
    // virtual tacks of the sail started from the same frozen 290 deg; at
    // 16:51 the real heading was 61, a port gybe was sent to 217 and pypilot
    // took the short arc: the bow went to STARBOARD under spinnaker.
    // No fresh heading = no manoeuvre (the callers refuse or hold).
    const values = (this.client as any).getValues?.() || {};
    const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
    const ageOf = (k: string): number | null => {
      try { const a = (this.client as any).getValueAgeMs?.(k); return typeof a === "number" ? a : null; } catch { return null; }
    };
    const freshPp = (k: string): boolean => fin(values[k]) && (ageOf(k) ?? Infinity) <= HEADING_FRESH_MS;
    // Rev812 (GPT audit F10): ap.heading is the compass only once compass mode
    // has been in place for a while - a sample sent around the mode change
    // can still be the wind angle of the mode before.
    const modeAge = ageOf("ap.mode");
    if (values["ap.mode"] === "compass" && modeAge != null && modeAge >= MODE_SETTLED_MS && freshPp("ap.heading")) {
      return values["ap.heading"] * DEG_TO_RAD;
    }
    if (freshPp("imu.heading_lowpass")) return values["imu.heading_lowpass"] * DEG_TO_RAD;
    if (freshPp("imu.heading")) return values["imu.heading"] * DEG_TO_RAD;
    // Signal K: pypilot publishes its own compass here (same frame).
    for (const path of ["navigation.headingMagnetic", "navigation.headingTrue"]) {
      try {
        const v = freshSk(this.app?.getSelfPath?.(path), HEADING_FRESH_MS);   // Rev812
        if (v !== null) return v;
      } catch { /* noop */ }
    }
    return null;
  }

  private async tack(direction: "port" | "starboard"): Promise<void> {
    // Rev192 (Carlos): synthetic tack. In sea trial on Tunatunes (2026-09-10)
    // pypilot 0.x on the Pi Zero received `ap.tack.state=begin` and looped
    // it straight back to "none" without ever rotating heading_command.
    // Instead of relying on pypilot's own tack primitive we rotate the
    // target ourselves.
    //
    // Rev378 (Carlos, 2026-10-01): WIND / TRUE WIND path now uses a
    // two-phase virtual tack (compass → wind) via `_runVirtualTack` to
    // defuse the pypilot core "direction rewrite on short arc" bug in
    // the downwind quadrants. Compass / GPS / nav modes keep the simple
    // target-shift behaviour because pypilot's short-arc choice already
    // matches the requested direction when the rotation is < 180°.
    if (!this.data.engaged || this.data.target == null) return;
    const nowMs = Date.now();
    if (nowMs - this._lastTackOrderMs < TACK_REPEAT_GUARD_MS) {
      // eslint-disable-next-line no-console
      console.log(`[apProvider.tack] ${direction} ignored: another tack was ordered ${nowMs - this._lastTackOrderMs} ms ago`);
      throw new Error("tack ignored: another tack was ordered less than 3 s ago");
    }
    this._lastTackOrderMs = nowMs;
    const modeStr = String(this.data.mode || "").toLowerCase();
    // Rev545: in NAV the route decides the heading; a tack there would be
    // overwritten by the next APB. Leave NAV first.
    if (modeStr === "nav") throw new Error("tack not available in NAV mode - switch to compass first");
    const isWind = modeStr === "wind" || modeStr === "true wind";
    if (isWind) {
      // Rev532 (GPT audit #4): KIP / SK autopilot API / PUT actions / the
      // /raw intercept go through the same entry as the visor, so they get
      // the same checks: one tack at a time (a second press no longer
      // restarts the manoeuvre mid-turn) and the long-gybe confirmation
      // right after a cancel (refused here: there is no dialog to confirm).
      await this.startVirtualTack({ direction });
      return;
    }
    const values = (this.client as any).getValues?.() || {};
    const rawAngle = values["ap.tack.angle"];
    // Rev812 (GPT F19, SAFETY): no made-up 100 deg, and the boat must really
    // be on its course - the turn is added to the target, so with the hull
    // far from it the result can land on the other side.
    if (!(typeof rawAngle === "number" && rawAngle >= 30 && rawAngle <= 170)) {
      throw new Error("tack refused: pypilot's tack angle is unknown");
    }
    const tackAngleDeg = rawAngle;
    const hNow = this._readHeadingRad();
    if (hNow === null) throw new Error("tack refused: no fresh heading");
    const offCourseDeg = Math.abs(((((hNow - this.data.target) * RAD_TO_DEG) % 360) + 540) % 360 - 180);
    if (String(this.data.mode || "").toLowerCase() === "compass" && offCourseDeg > 30) {
      throw new Error(`tack refused: the boat is ${offCourseDeg.toFixed(0)} deg off its course`);
    }
    const sign = direction === "port" ? -1 : 1;
    // Rev532 (Gemini audit #1): setTarget puts it in 0..360 for compass.
    const newRad = this.data.target + sign * tackAngleDeg * DEG_TO_RAD;
    // eslint-disable-next-line no-console
    console.log(`[apProvider.tack] dir=${direction} mode=${modeStr} angle=${tackAngleDeg} tgt ${this.data.target.toFixed(3)} -> ${newRad.toFixed(3)} rad`);
    await this.setTarget(newRad);
  }

  /**
   * Rev378: public read-only snapshot of the current virtual-tack cycle.
   * Returns `null` when there is no virtual tack in progress or recently
   * completed. The index.ts HTTP endpoint consumes this for the
   * frontend's mode-selector masking (see Rev379).
   */
  getVirtualTackState(): Readonly<VirtualTackState> | null {
    return this._virtualTack;
  }

  /** Rev378: the two-phase virtual tack driver. Runs the FSM declared
   *  in src/virtual-tack.ts against this.setMode / this.setTarget.
   *
   *  Rev407 (Carlos sea trial 2026-10-03): heavy refactor after sea trial
   *  showed all wind-mode virads timing out at 20 s even while the boat
   *  was rotating. Changes:
   *   - Precond validation moved to startVirtualTack; this function
   *     receives heading + target as parameters, already validated.
   *   - No fixed rotation timeout: Carlos's call ("no quiero timeout
   *     para las viradas"). We only abort on pypilot-stuck watchdog
   *     (no heading change in 60 s = pypilot has died or is not
   *     obeying) or on sailor cancel.
   *   - Session lock (vtId) on every await: cleanup of a previous VT
   *     cannot wipe the running one.
   *   - setPhase refuses to overwrite "cancelling": prevents the known
   *     race where cancelVirtualTack sets "cancelling" while the loop
   *     is between awaits.
   *   - Intermediates recomputed from REAL heading after each step
   *     reached: avoids the "20° tolerance + 170° step → next target at
   *     190° → short arc goes the wrong way" bug (audit H).
   *   - On cancel/failed: do NOT restore the wind target. Switch to
   *     compass mode and set target to CURRENT heading, so pypilot
   *     holds the boat where it is. Sailor chooses what to do next. */
  private async _runVirtualTack(
    direction: TackDirection,
    windMode: WindMode,
    headingRadParam: number,
    originalAngleRadParam: number,
    finalAngleRadOverride: number | null = null,
    turnOpts: { trueWind: TrueWindMean | null; wantTrue: boolean } | null = null,
  ): Promise<void> {
    const headingRad = headingRadParam;
    const originalAngleRad = originalAngleRadParam;
    const hStartRad = headingRad;

    const appGeometry = computeTackGeometry({
      angleStartRad: originalAngleRad,
      hStartRad,
      direction,
      // Rev416 fix #12: forward the optional AWA destination override.
      // Validated at the endpoint boundary (startVirtualTack).
      angleNewRadOverride: finalAngleRadOverride ?? undefined,
    });
    // Rev880 (P1, src/vt-true-turn.ts): in apparent wind mode the turn by the
    // true wind is always worked out and kept; it is SAILED only for a tack
    // from close-hauled with the switch on and fresh data. Only the compass
    // turn changes: the final wind angle handed to wind mode stays the same.
    let turn: VtTurnRecord | null = null;
    let geometry = appGeometry;
    if (windMode === "wind") {
      const appDeg = appGeometry.deltaHRad * RAD_TO_DEG;
      const awaStartDeg = originalAngleRad * RAD_TO_DEG;
      let plan: TrueTurnPlan | null = null;
      try {
        plan = turnOpts?.trueWind ? planTrueTurn({
          kind: appGeometry.maneuverKind,
          appDeg,
          hStartDeg: hStartRad * RAD_TO_DEG,
          awaStartDeg,
          outAwaDeg: finalAngleRadOverride != null ? Math.abs(finalAngleRadOverride) * RAD_TO_DEG : null,
          mean: turnOpts.trueWind,
        }) : null;
      } catch { plan = null; }
      const pick = chooseTurn({ wantTrue: !!turnOpts?.wantTrue, kind: appGeometry.maneuverKind, awaStartDeg, plan });
      let sailedTrue = false;
      if (pick.useTrue && plan) {
        const g = computeTackGeometry({
          angleStartRad: originalAngleRad,
          hStartRad,
          direction,
          angleNewRadOverride: finalAngleRadOverride ?? undefined,
          deltaHRadOverride: plan.trueDeg * DEG_TO_RAD,
        });
        sailedTrue = Math.abs(g.deltaHRad - plan.trueDeg * DEG_TO_RAD) < 1e-9 && g.maneuverKind === appGeometry.maneuverKind;
        if (sailedTrue) geometry = g;
      }
      turn = turnRecord({
        useTrue: sailedTrue,
        fallback: pick.useTrue && !sailedTrue ? "no-data" : pick.fallback,
        cmdDeg: geometry.deltaHRad * RAD_TO_DEG,
        appDeg,
        plan,
      });
    }

    const now = Date.now();
    const vtId = `vt-${now}-${Math.random().toString(36).slice(2, 8)}`;
    this._virtualTack = {
      ...makeVirtualTackInitialState(),
      id: vtId,
      phase: "preparing",
      windMode,
      direction,
      geometry,
      startedAtMs: now,
      originalMode: windMode,
      originalAngleRad,
      turn,
    };
    this.notifyChanged("all");

    // Rev407 (audit F): setPhase refuses to overwrite "cancelling".
    // The classic race was: loop waits on an await, cancelVirtualTack
    // sets phase="cancelling" from outside, the await resolves, the
    // loop advances to setPhase("settling") and clobbers the cancel.
    const setPhase = (p: VirtualTackPhase, reason?: string) => {
      if (!this._virtualTack || this._virtualTack.id !== vtId) return;
      if (this._virtualTack.phase === "cancelling" && p !== "cancelled" && p !== "failed") {
        return;
      }
      this._virtualTack.phase = p;
      if (reason) this._virtualTack.outcomeReason = reason;
      this.notifyChanged("all");
    };

    // Rev407 (audit G): session-lock check used after every await. If
    // the global this._virtualTack has changed id or been nulled (e.g.
    // by the 5 s cleanup of a previous run, or because another start
    // took over), the current runner must stop silently without
    // touching the new state.
    const sessionAlive = (): boolean =>
      !!this._virtualTack && this._virtualTack.id === vtId;
    const checkCancelled = (): void => {
      if (!sessionAlive()) {
        throw new Error("virtual-tack session superseded");
      }
      if (this._virtualTack!.phase === "cancelling" ||
          this._virtualTack!.phase === "cancelled") {
        throw new Error("virtual-tack cancelled by external cancel");
      }
    };

    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

    // Rev387/Rev407: event-driven wait for pypilot echo. Honours
    // session lock (vtId) and cancellation phase so a cancel between
    // echoes aborts quickly without waiting for the timeout.
    const waitForPypilotEcho = async (
      key: string,
      expected: unknown,
      timeoutMs: number,
    ): Promise<boolean> => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        const v = (this.client as any).getValues?.() || {};
        if (v[key] === expected) return true;
        await sleep(50);
        checkCancelled();
      }
      return false;
    };

    // Rev407 constants (replace the old DEFAULT_PHASE1_STEP_TIMEOUT_MS):
    // PYPILOT_STUCK_MS = how long we tolerate heading NOT changing at
    // all before concluding pypilot has died or is not obeying.
    // Carlos: "no quiero timeout para las viradas" — this is a safety
    // watchdog, not a maneuver clock. 60 s is deliberately generous:
    // even a very light wind + low SOG virada still shows some heading
    // drift. If pypilot really is stuck the sailor would notice much
    // sooner and cancel manually.
    const PYPILOT_STUCK_MS = 60_000;
    const STUCK_HEADING_TOL_DEG = 0.5;

    try {
      // ─── Phase turning: compass + fractionated rotation ───
      // eslint-disable-next-line no-console
      console.log(
        `[virtual-tack ${vtId}] turning dir=${direction} fromMode=${windMode} ` +
          `angle=${(originalAngleRad * RAD_TO_DEG).toFixed(1)}deg ` +
          `delta=${(geometry.deltaHRad * RAD_TO_DEG).toFixed(1)}deg ` +
          `steps=${geometry.intermediatesRad.length}` +
          (turn ? ` turn=${turn.mode} app=${turn.appDeg} true=${turn.trueDeg ?? "-"}` +
            `${turn.capped ? ` capped=${turn.capped}` : ""}${turn.fallback ? ` fallback=${turn.fallback}` : ""}` : ""),
      );
      // Rev812 (Gemini #1/#2, SAFETY): a compass step written while pypilot
      // is still in wind mode is read as a WIND ANGLE (compass 45 = AWA 45).
      // No echo of compass received after our write = the tack fails here,
      // before any step. 3 s covers a slow 4G / EMI link.
      const seqCompass = this._receiptSeq();
      await this.setMode("compass", true);
      checkCancelled();
      const compassReady = await this._waitEcho("ap.mode", "compass", seqCompass, 3000);
      checkCancelled();
      if (!compassReady) {
        throw new Error("virtual-tack: pypilot did not confirm compass mode in 3 s - no step written");
      }
      checkCancelled();
      setPhase("turning");

      // Rev407 (audit H): intermediates are mutable now. After each
      // step reached we recompute the REMAINING intermediates from the
      // current (observed) heading, so the step N+1 target can never
      // land at a distance > 180° of real heading (which would make
      // pypilot pick the short arc in the WRONG direction).
      let remainingIntermediates = geometry.intermediatesRad.slice();
      let stepCounter = 0;
      // Rev506: final targets follow the sailor's nudges (adjustRad).
      const curAdjust = (): number =>
        (this._virtualTack && this._virtualTack.id === vtId) ? this._virtualTack.adjustRad : 0;
      const curAdjustVersion = (): number =>
        (this._virtualTack && this._virtualTack.id === vtId) ? this._virtualTack.adjustVersion : 0;
      const finalCompass = (): number => adjustedFinalCompassRad(geometry, curAdjust());
      const finalWind = (): number => adjustedFinalWindRad(geometry, curAdjust());
      let seenAdjustVersion = curAdjustVersion();
      // Rev506: publish remaining degrees on every tick (not only per
      // step) so the countdown shows what is LEFT to turn.
      const publishRemaining = (hRad: number | null) => {
        if (hRad === null || !this._virtualTack || this._virtualTack.id !== vtId) return;
        const rem = Math.abs(shortestArcRad(finalCompass(), hRad) * RAD_TO_DEG);
        const prev = this._virtualTack.remainingDeg;
        if (prev === null || Math.abs(prev - rem) >= 1) {
          this._virtualTack.remainingDeg = rem;
          try { this.notifyChanged("virtualTack"); } catch { /* noop */ }
        }
      };

      // Rev410 (fix T.1-A, Carlos 2026-10-04): publish an initial
      // `remainingDeg` so the visor's mirror HUD shows a meaningful
      // number from the first snapshot, not just elapsed seconds.
      // Granularity thereafter is "once per intermediate step reached"
      // (option A, confirmed by Carlos — no 500 ms tick).
      publishRemaining(this._readHeadingRad());

      // ─── Rev905: soft start (src/vt-soft-start.ts) ───
      // A tack from close-hauled first aims SOFT_START_DEG past the bow
      // (a small feed-forward kick), then the final heading once the bow
      // has turned 10 deg or after 2.5 s. One extra write; skipped (and the
      // reason kept) whenever a condition is missing.
      let softRec: SoftStartRecord | null = null;
      let softConfirmPending = false;
      let softSecondWriteTs = 0;
      const softSign = Math.sign(geometry.deltaHRad) || 1;
      const softRate = (): number | null => {
        const v = (this.client as any).getSensor ? (this.client as any).getSensor("imu.headingrate", 1000) : null;
        return typeof v === "number" && Number.isFinite(v) ? Math.round(softSign * v * 10) / 10 : null;
      };
      {
        const hdgFresh = (): number | null => {
          const v = (this.client as any).getSensor ? (this.client as any).getSensor("imu.heading", SOFT_START_HEADING_MAX_AGE_MS) : null;
          return typeof v === "number" && Number.isFinite(v) ? v * DEG_TO_RAD : null;
        };
        let enabled = false;
        try { enabled = !!this.vtSoftStart?.(); } catch { enabled = false; }
        let wind: TrueWindMean | null = null;
        if (enabled) { try { wind = this.vtTrueWind?.() ?? null; } catch { wind = null; } }
        const h0 = hdgFresh();
        const r1 = (v: number) => Math.round(v * 10) / 10;
        softRec = {
          ...emptySoftStartRecord(),
          twaDeg: wind ? r1(wind.twaDeg) : null,
          twsKn: wind ? r1(wind.twsKn) : null,
          vKn: wind ? r1(wind.vKn) : null,
        };
        if (this._virtualTack && this._virtualTack.id === vtId) this._virtualTack.softStart = softRec;
        const check = softStartCheck({
          enabled,
          kind: geometry.maneuverKind,
          steps: remainingIntermediates.length,
          wind,
          headingFresh: h0 !== null,
        });
        if (!check.ok) {
          softRec.skip = check.skip;
          if (check.skip !== "off") {
            // eslint-disable-next-line no-console
            console.log(`[virtual-tack ${vtId}] soft start skipped: ${check.skip}`);
          }
        } else if (h0 !== null) {
          softRec.on = true;
          const firstRad = softStartTargetRad(h0, softSign);
          // every write checks the tack is still ours, running and engaged
          const softWanted = (): boolean => sessionAlive() && !!this.data.engaged
            && this._virtualTack!.phase === "turning";
          const t0 = Date.now();
          const seenAdj = curAdjustVersion();
          // eslint-disable-next-line no-console
          console.log(`[virtual-tack ${vtId}] soft start: first target ${(firstRad * RAD_TO_DEG).toFixed(1)}deg (bow ${(h0 * RAD_TO_DEG).toFixed(1)}deg)`);
          try { await this.setTarget(firstRad, true, softWanted); } catch (e) { checkCancelled(); throw e; }
          checkCancelled();
          let exit: SoftStartExit | null = null;
          let turned: number | null = 0;
          while (exit === null) {
            await sleep(100);
            checkCancelled();
            if (curAdjustVersion() !== seenAdj) { exit = "adjust"; break; }
            const h = hdgFresh();
            turned = h === null ? null : signedTurnDeg(h0, h, softSign);
            if (h !== null) publishRemaining(h);
            exit = softStartExit({ turnedDeg: turned, elapsedMs: Date.now() - t0 });
          }
          softRec.exit = exit;
          softRec.ms = Date.now() - t0;
          softRec.turnedDeg = turned === null ? null : r1(turned);
          softRec.rateBeforeDps = softRate();
          softConfirmPending = true;
          // eslint-disable-next-line no-console
          console.log(`[virtual-tack ${vtId}] soft start: final heading now (${exit}, ${softRec.ms} ms, turned ${softRec.turnedDeg ?? "-"}deg)`);
          if (exit === "adjust") {
            // the sailor nudged the destination: aim the final at the new one
            const hNow = this._readHeadingRad();
            if (hNow !== null) {
              remainingIntermediates = recomputeRemainingIntermediates({
                hNowRad: hNow,
                finalCompassTargetRad: finalCompass(),
                originalDeltaSign: Math.sign(geometry.deltaHRad),
                lastLeg: true,
              });
            } else {
              remainingIntermediates[remainingIntermediates.length - 1] = finalCompass();
            }
            seenAdjustVersion = curAdjustVersion();
          }
        }
      }

      while (remainingIntermediates.length > 0) {
        checkCancelled();
        this._virtualTack!.stepIndex = stepCounter;
        this._virtualTack!.phase1StepStartedAtMs = Date.now();
        const stepTargetRad = remainingIntermediates[0];
        await this.setTarget(stepTargetRad, true);
        checkCancelled();
        // Rev905: after the soft start, pypilot has to echo the final heading
        // (1.5 s, one rewrite). Not echoed = the boat would stay pointing
        // near the wind: the tack fails, which warns the crew by voice.
        if (softConfirmPending) {
          softConfirmPending = false;
          softSecondWriteTs = Date.now();
          const echoed = async (): Promise<boolean> => {
            const t0 = Date.now();
            while (Date.now() - t0 < SOFT_START_CONFIRM_MS) {
              if (commandMatches(((this.client as any).getValues?.() || {})["ap.heading_command"], stepTargetRad)) return true;
              await sleep(100);
              checkCancelled();
            }
            return false;
          };
          let ok = await echoed();
          if (!ok) {
            // eslint-disable-next-line no-console
            console.log(`[virtual-tack ${vtId}] soft start: final heading not echoed, rewriting`);
            await this.setTarget(stepTargetRad, true);
            checkCancelled();
            ok = await echoed();
          }
          if (softRec) softRec.confirmed = ok;
          if (!ok) throw new Error("virtual-tack: pypilot did not confirm the final heading after the soft start");
        }
        // Rev874/Rev875: lead target on the last leg of a tack (see
        // vtLeadDeg), reworked after the GPT + Gemini review:
        //  - remaining turn WITH SIGN in the turn's direction; reached or
        //    passed = out to the handover (with abs() a boat that swung past
        //    the window during a Wi-Fi gap was pushed on: final + 70, a spiral);
        //  - the target never more than VT_LEAD_MAX_OVER_DEG past the final
        //    (5 when the tack exit already opened it), whatever happens;
        //  - ratchet: it only moves on in the turn's direction (a wave that
        //    pushed the bow back no longer took rudder off);
        //  - only with a heading under 0.5 s old (30 deg stale at 10 deg/s);
        //  - no net 10 deg of progress in 12 s (in irons) = back to the final;
        //  - only for a tack from close-hauled (|start angle| <= 60).
        const VT_LEAD_MAX_OVER_DEG = finalAngleRadOverride != null ? 5 : 12;
        const leadOn = this.vtLeadDeg > 0 && geometry.maneuverKind === "tack"
          && remainingIntermediates.length === 1 && Math.abs(originalAngleRadParam) <= 60 * DEG_TO_RAD;
        const hStep = this._readHeadingRad();
        const turnSign = (hStep !== null ? Math.sign(shortestArcRad(stepTargetRad, hStep)) : 0) || Math.sign(geometry.deltaHRad) || 1;
        let leadWrittenRad: number | null = null;
        let leadDisabled = false;
        let leadSince: { ts: number; rem: number } | null = null;
        const freshHeadingRad = (): number | null => {
          const v = (this.client as any).getSensor ? (this.client as any).getSensor("imu.heading", 500) : null;
          return typeof v === "number" ? v * DEG_TO_RAD : null;
        };

        // Poll heading until we reach the intermediate within tolerance,
        // OR pypilot has not moved the hull in PYPILOT_STUCK_MS → abort.
        // Rev407: no fixed maneuver timeout. The sailor cancels manually
        // if they want to abort for any other reason.
        let lastHeadingRad: number | null = null;
        let lastHeadingChangeTs = Date.now();
        let lastFreshHeadingTs = Date.now();
        let retarget = false;
        while (true) {
          const hNow = this._readHeadingRad();
          publishRemaining(hNow);
          if (softRec && softRec.on && softRec.rateAfterDps === null && softSecondWriteTs && Date.now() - softSecondWriteTs >= 1000) {
            softRec.rateAfterDps = softRate();   // Rev905: the turn 1 s after the final heading
          }
          // Rev812 (Gemini #4, SAFETY): with no fresh heading the loop had no
          // way out (the stuck check needs a heading). Lost for 5 s = fail.
          if (hNow !== null) lastFreshHeadingTs = Date.now();
          else if (Date.now() - lastFreshHeadingTs > HEADING_LOST_MS) {
            throw new Error(`virtual-tack: no fresh heading for ${HEADING_LOST_MS / 1000}s`);
          }
          // Rev506: sailor nudged the destination -> re-aim from here.
          if (curAdjustVersion() !== seenAdjustVersion) {
            seenAdjustVersion = curAdjustVersion();
            retarget = true;
            break;
          }
          if (hNow !== null) {
            // remaining turn, signed: > 0 still to go, <= 0 reached or passed
            const signedRemDeg = turnSign * shortestArcRad(stepTargetRad, hNow) * RAD_TO_DEG;
            if (
              isAtTarget({
                hNowRad: hNow,
                hTargetRad: stepTargetRad,
                toleranceDeg: DEFAULT_PHASE_TOLERANCE_DEG,
              })
              || (leadOn && signedRemDeg <= DEFAULT_PHASE_TOLERANCE_DEG)
            ) {
              break;
            }
            if (leadOn && !leadDisabled && signedRemDeg < this.vtLeadDeg) {
              const hFresh = freshHeadingRad();
              if (leadSince === null) leadSince = { ts: Date.now(), rem: signedRemDeg };
              if (Date.now() - leadSince.ts > 12_000 && leadSince.rem - signedRemDeg < 10) {
                // in irons: more rudder will not turn a stopped boat
                leadDisabled = true;
                leadWrittenRad = null;
                try { await this.setTarget(stepTargetRad, true); } catch { /* the loop goes on */ }
                checkCancelled();
                // eslint-disable-next-line no-console
                console.log(`[virtual-tack ${vtId}] lead off: no progress through the bow`);
              } else if (hFresh !== null) {
                const remFresh = turnSign * shortestArcRad(stepTargetRad, hFresh) * RAD_TO_DEG;
                const aheadDeg = Math.min(this.vtLeadDeg, remFresh + VT_LEAD_MAX_OVER_DEG);
                const leadRad = normalizeTwoPi(hFresh + turnSign * aheadDeg * DEG_TO_RAD);
                const advance = leadWrittenRad === null ? Infinity : turnSign * shortestArcRad(leadRad, leadWrittenRad) * RAD_TO_DEG;
                if (aheadDeg > 0 && advance >= 3) {
                  leadWrittenRad = leadRad;
                  try { await this.setTarget(leadRad, true); } catch { /* the loop goes on */ }
                  checkCancelled();
                }
              }
            }
            if (lastHeadingRad === null) {
              lastHeadingRad = hNow;
              lastHeadingChangeTs = Date.now();
            } else {
              const diffDeg = Math.abs(
                normalizeTwoPi(hNow - lastHeadingRad + Math.PI) * RAD_TO_DEG - 180,
              );
              if (diffDeg > STUCK_HEADING_TOL_DEG) {
                lastHeadingRad = hNow;
                lastHeadingChangeTs = Date.now();
              } else if (Date.now() - lastHeadingChangeTs > PYPILOT_STUCK_MS) {
                throw new Error(
                  `virtual-tack: pypilot stuck (no heading change in ${PYPILOT_STUCK_MS / 1000}s)`,
                );
              }
            }
          }
          if (hNow === null && leadOn && leadWrittenRad !== null) {
            // no heading: back to the plain final target, never a lead blind
            leadWrittenRad = null;
            try { await this.setTarget(stepTargetRad, true); } catch { /* the loop goes on */ }
            checkCancelled();
          }
          await sleep(500);
          checkCancelled();
        }

        if (retarget) {
          const hNow = this._readHeadingRad();
          if (hNow !== null) {
            remainingIntermediates = recomputeRemainingIntermediates({
              hNowRad: hNow,
              finalCompassTargetRad: finalCompass(),
              originalDeltaSign: Math.sign(geometry.deltaHRad),
              lastLeg: remainingIntermediates.length <= 1,   // Rev532
            });
          } else {
            // No heading: keep the plan but aim the last step at the new final.
            remainingIntermediates[remainingIntermediates.length - 1] = finalCompass();
          }
          // eslint-disable-next-line no-console
          console.log(`[virtual-tack ${vtId}] re-aimed by sailor: adjust=${(curAdjust() * RAD_TO_DEG).toFixed(0)}deg, steps=${remainingIntermediates.length}`);
          continue;  // write the new first step; nothing was "reached"
        }
        // Step reached. Pop it and recompute the rest from REAL heading.
        remainingIntermediates.shift();
        stepCounter++;
        // Rev410 (fix T.1-A): refresh `remainingDeg` from the current
        // heading. One update per step reached is the agreed granularity.
        publishRemaining(this._readHeadingRad());
        if (remainingIntermediates.length > 0) {
          const hNow = this._readHeadingRad();
          if (hNow !== null) {
            remainingIntermediates = recomputeRemainingIntermediates({
              hNowRad: hNow,
              finalCompassTargetRad: finalCompass(),
              originalDeltaSign: Math.sign(geometry.deltaHRad),
              lastLeg: remainingIntermediates.length <= 1,   // Rev532
            });
          }
        }
      }

      // ─── Phase handover → settling: back to wind mode, final target ───
      checkCancelled();
      setPhase("handover");
      // Rev812 (Gemini #2): the final WIND target only once pypilot is in the
      // wind mode (echo after our write); otherwise it would be read as a
      // compass course. No echo = fail (the recovery retries the mode and
      // writes only after a confirmed echo).
      const seqWind = this._receiptSeq();
      await this.setMode(windMode, true);
      checkCancelled();
      const windReady = await this._waitEcho("ap.mode", windMode, seqWind, 3000);
      checkCancelled();
      if (!windReady) {
        throw new Error(`virtual-tack: pypilot did not confirm ${windMode} mode in 3 s`);
      }
      checkCancelled();
      // Rev532 (GPT audit #3): same race as the cancel (Rev515) - pypilot
      // "keeps the heading" on the mode change in its own loop and can
      // overwrite a target written right after the echo. Wait a few
      // pypilot loops, write, check, rewrite once.
      await sleep(400);
      checkCancelled();
      // Rev880 (P1): the wind at the effective return to wind mode (echo +
      // 400 ms), and how much of the compass turn was left: shows how much
      // the vane lags and where wind mode really takes over.
      if (this._virtualTack && this._virtualTack.id === vtId && this._virtualTack.turn) {
        try {
          const s = this.vtWindSample?.() ?? null;
          const tw = s ? trueFromApparent(s.awaDeg, s.awsKn, s.vKn) : null;
          const h = this._readHeadingRad();
          const r1 = (v: number) => Math.round(v * 10) / 10;
          this._virtualTack.turn.entry = {
            atS: r1((Date.now() - now) / 1000),
            awaDeg: s ? r1(s.awaDeg) : null,
            twaDeg: tw ? r1(tw.twaDeg) : null,
            vKn: s ? r1(s.vKn) : null,
            // + = still to turn, - = already past the final compass heading
            remDeg: h !== null ? r1((Math.sign(geometry.deltaHRad) || 1) * shortestArcRad(finalCompass(), h) * RAD_TO_DEG) : null,
          };
        } catch { /* the record only */ }
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        await this.setTarget(finalWind(), true);
        checkCancelled();
        await sleep(1200);
        checkCancelled();
        const cmdDeg = Number(((this.client as any).getValues?.() || {})["ap.heading_command"]);
        if (!Number.isFinite(cmdDeg)) break;
        const diff = Math.abs(((cmdDeg - finalWind() * RAD_TO_DEG) % 360 + 540) % 360 - 180);
        if (diff <= 2) break;
        // eslint-disable-next-line no-console
        console.log(`[virtual-tack ${vtId}] handover: pypilot moved the target to ${cmdDeg.toFixed(1)}deg, rewriting ${(finalWind() * RAD_TO_DEG).toFixed(1)}deg`);
      }
      seenAdjustVersion = curAdjustVersion();

      // Rev387: settling phase. Watches the wind angle error until
      // it stays under tolerance for a short dwell.
      // Rev407: no artificial "declaring completed anyway" fallback.
      // If settling can't confirm within 30 s, we mark it as settling-
      // timeout (NOT ok). The sailor sees it and decides.
      setPhase("settling");
      const settleStart = Date.now();
      const SETTLE_TOLERANCE_DEG = 10;
      const SETTLE_DWELL_MS = 2000;
      const SETTLE_TIMEOUT_MS = 30000;
      // Rev414 (fix V.1): EMA τ≈2s on AWA to ignore raw sensor noise.
      // Rev415 (Carlos sea trial 2026-10-04, obs #3): add a staleness
      // guard. SK publishes a `timestamp` with every value — when the
      // wifi link to the sensor drops and comes back, SK still returns
      // the LAST value (frozen) until the next real update. Pre-Rev415
      // the EMA kept dampening the stale value into the final target
      // and could falsely declare settled while the sensor was dead.
      // Now: if the sample timestamp is older than STALE_SAMPLE_MS,
      // skip the EMA update, drop the dwell counter and keep waiting.
      const EMA_ALPHA = 0.13;
      const STALE_SAMPLE_MS = 3000;
      let awaEmaRad: number | null = null;
      let settledOk = false;
      let dwellStart: number | null = null;
      let settleSamples = 0;
      let lastSettleSampleTs: string | null = null;
      while (true) {
        checkCancelled();
        const skPath = windMode === "wind" ? "environment.wind.angleApparent" : "environment.wind.angleTrueWater";
        // Rev812 (GPT F20, Gemini #9): a sample counts only with a valid,
        // recent timestamp, and only once - the same frozen node repeated
        // every 500 ms is one observation, not a settled tack.
        let windNowRad: number | null = null;
        let sampleTs: string | null = null;
        try {
          const p = this.app?.getSelfPath?.(skPath);
          windNowRad = freshSk(p, STALE_SAMPLE_MS);
          sampleTs = windNowRad !== null ? String(p?.timestamp) : null;
        } catch { /* noop */ }
        const isRepeat = sampleTs !== null && sampleTs === lastSettleSampleTs;
        if (isRepeat) windNowRad = null;
        if (sampleTs !== null) lastSettleSampleTs = sampleTs;
        // Rev506: a nudge during settling re-aims the wind target.
        if (curAdjustVersion() !== seenAdjustVersion) {
          seenAdjustVersion = curAdjustVersion();
          await this.setTarget(finalWind(), true);
          checkCancelled();
          dwellStart = null;
        }
        const sampleFresh = windNowRad !== null;
        if (sampleFresh) {
          awaEmaRad = awaEmaStep(awaEmaRad, windNowRad!, EMA_ALPHA);
          const errDeg = Math.abs(
            ((((awaEmaRad - finalWind()) * RAD_TO_DEG) + 540) % 360) - 180,
          );
          if (errDeg < SETTLE_TOLERANCE_DEG) {
            settleSamples++;
            if (dwellStart === null) { dwellStart = Date.now(); settleSamples = 1; }
            else if (Date.now() - dwellStart > SETTLE_DWELL_MS && settleSamples >= 3) {
              settledOk = true;
              break;
            }
          } else {
            dwellStart = null;
          }
        } else if (!isRepeat) {
          // Sample frozen — drop the dwell so the "ok" can only come
          // from a sustained window of FRESH data. Reset the EMA so the
          // frozen value does not keep weighing in once wind comes back.
          dwellStart = null;
          awaEmaRad = null;
        }
        if (Date.now() - settleStart > SETTLE_TIMEOUT_MS) {
          // eslint-disable-next-line no-console
          console.log(`[virtual-tack ${vtId}] settling did not converge in ${SETTLE_TIMEOUT_MS/1000}s`);
          break;
        }
        await sleep(300);
      }

      setPhase("completed", settledOk ? "ok" : "settling-timeout");
      // eslint-disable-next-line no-console
      console.log(`[virtual-tack ${vtId}] completed in ${((Date.now() - now) / 1000).toFixed(1)}s (settled=${settledOk})`);
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.log(`[virtual-tack ${vtId}] ${err?.message || err}`);
      const msg = String(err?.message || err || "");
      const isUserCancel = /cancelled by external cancel/.test(msg);
      const isSuperseded = /session superseded/.test(msg);
      // Rev407 (audit D): on cancel / failure / stuck / supersede, do
      // NOT restore the original wind target. Carlos sea trial 2026-
      // 10-03 showed pypilot picks the SHORT arc from the current
      // heading back to the original AWA, often going the wrong way or
      // making a full 360°. Instead switch to compass mode and set the
      // target to the CURRENT heading, so pypilot holds the boat where
      // it is. The sailor chooses what to do next.
      // Session-superseded cases skip the restore entirely (another VT
      // owns the state now).
      if (isSuperseded) {
        setPhase(isUserCancel ? "cancelled" : "failed", msg);
        throw err;
      }
      // Only emit cancelling if we actually own the session.
      if (sessionAlive()) {
        setPhase("cancelling", msg);
      }
      // Rev408 (Carlos QA Rev407 sea trial 2026-10-03): "stay on this
      // course" means stay in the SAME wind mode with the CURRENT wind
      // angle as target. Rev407 Commit 1 switched to compass+heading,
      // which technically freezes the heading but broke the next TACK
      // ("virtual-tack only valid in wind modes") because the AP was
      // left in compass. In practice the sailor tacks several times in
      // a row — "quedarse en el rumbo" has to leave the pilot in a
      // state where another TACK works without manual mode change.
      //
      // In wind mode, target = current AWA keeps the boat at the AWA
      // it has right now. If wind is stable, heading stays. If wind
      // rotates, the AP follows the wind — same behaviour as any
      // normal wind-mode leg, which is what the sailor expects.
      // Rev812 (GPT F9): the recovery writes only while nobody else gave an
      // order (target / mode generation unchanged since our own last write,
      // pilot still engaged), with a wind angle that is fresh and only after
      // pypilot confirmed the wind mode.
      const seqRecover = this._receiptSeq();
      let ownTg = this.targetGen, ownMg = this.modeGen;
      const sailorTookOver = () => this.targetGen !== ownTg || this.modeGen !== ownMg || !this.data.engaged;
      let recoverModeOk = false;
      try {
        // Make sure we are in the wind mode we started with. If we
        // were caught mid-step still in compass, bring the AP back.
        if (this.data.engaged) {
          try { await this.setMode(windMode, true); ownMg = this.modeGen; } catch { /* best-effort */ }
          recoverModeOk = await this._waitEcho("ap.mode", windMode, seqRecover, 3000, sailorTookOver);
        }
      } catch { /* swallow */ }
      try {
        const skPath = windMode === "wind"
          ? "environment.wind.angleApparent"
          : "environment.wind.angleTrueWater";
        let awaRad: number | null = null;
        try { awaRad = freshSk(this.app?.getSelfPath?.(skPath), WIND_FRESH_MS); } catch { /* noop */ }   // Rev812 (GPT F9)
        if (awaRad !== null && recoverModeOk && !sailorTookOver()) {
          // Rev515 (sail 2026-10-19 19:08:24, 19:15:44, 19:17:10): pypilot
          // processes the mode change in its own loop and "keeps the
          // heading" by recomputing heading_command from the compass error
          // - AFTER our target had landed, so it overwrote it (56 -> 3.9,
          // -57 -> 4.8: bow into the wind, "target fantasma"). Wait for
          // the mode echo plus a few pypilot loops, write, check, rewrite.
          await sleep(400);
          for (let attempt = 0; attempt < 2; attempt++) {
            if (sailorTookOver()) break;
            try { await this.setTarget(awaRad, true); } catch { /* best-effort */ }
            ownTg = this.targetGen;
            await sleep(1200);
            if (sailorTookOver()) break;
            const cmdDeg = Number(((this.client as any).getValues?.() || {})["ap.heading_command"]);
            if (!Number.isFinite(cmdDeg)) break;
            const diff = Math.abs(((cmdDeg - awaRad * RAD_TO_DEG) % 360 + 540) % 360 - 180);
            if (diff <= 2) break;
            // eslint-disable-next-line no-console
            console.log(`[virtual-tack ${vtId}] cancel: pypilot moved the target to ${cmdDeg.toFixed(1)}deg, rewriting ${(awaRad * RAD_TO_DEG).toFixed(1)}deg`);
          }
        }
      } catch { /* swallow */ }
      if (sessionAlive()) {
        setPhase(isUserCancel ? "cancelled" : "failed", msg);
      }
      throw err;
    } finally {
      // Rev393 (Carlos, 2026-10-01, GPT-Codex round 2): capture the id
      // at this moment and only clear if it still matches when the
      // timer fires. Rev392's 5s linger was the main source of the
      // "second jump" — the final notifyChanged('all') republished a
      // canonical delta the visor was no longer protected from. Keep
      // the linger (overlay sees terminal snapshot for a short while)
      // but NEVER re-publish on cleanup; just drop _virtualTack silently
      // and the visor's dedupe guard (Rev393 frontend) ignores anything
      // else.
      const settledId = this._virtualTack?.id;
      setTimeout(() => {
        if (
          this._virtualTack &&
          this._virtualTack.id === settledId &&
          ["completed", "cancelled", "failed"].includes(this._virtualTack.phase)
        ) {
          this._virtualTack = null;
          // Rev394: emit an EXPLICIT virtualTack=null delta so the visor
          // knows it can lower its shield. We publish ONLY the virtualTack
          // path (fields='virtualTack') — not 'all' — so canonical
          // mode/target do NOT get republished (that was the Rev392
          // 'second jump' trigger). The visor's shield check is now
          // `state.virtualTack != null`; it drops when this null delta
          // arrives, and the next canonical delta is accepted normally.
          try { this.notifyChanged("virtualTack"); } catch { /* noop */ }
        }
      }, 5000);
    }
  }

  /** Rev378: external cancel entry-point. Called from the HTTP route
   *  when the sailor taps the tack button a second time (frontend
   *  Rev379). Sets phase to "abort" so the running driver bails and
   *  rolls back on its next await. */
  cancelVirtualTack(reason = "user cancelled"): void {
    if (!this._virtualTack) return;
    const terminal = ["completed", "cancelled", "failed"];
    if (terminal.includes(this._virtualTack.phase)) return;
    // eslint-disable-next-line no-console
    console.log(`[virtual-tack] external cancel at phase=${this._virtualTack.phase} (${reason})`);
    this._lastVtCancelTs = Date.now();
    this._virtualTack.phase = "cancelling";
    this._virtualTack.outcomeReason = reason;
    this.notifyChanged("all");
  }

  /** Rev506 (Carlos sea trial 2026-10-18): +-1/+-10 during a virtual tack
   *  move its final destination. deltaRad is bow-relative, positive = bow
   *  to starboard (same sign as the visor's nudge buttons). Returns false
   *  when no tack is running so the caller can fall back to a normal nudge. */
  adjustVirtualTack(deltaRad: number): boolean {
    if (!Number.isFinite(deltaRad) || !this.isVirtualTackActive()) return false;
    const vt = this._virtualTack!;
    if (vt.phase === "cancelling") return false;
    vt.adjustRad = accumulateTackAdjust(vt.adjustRad, deltaRad);
    vt.adjustVersion += 1;
    // eslint-disable-next-line no-console
    console.log(`[virtual-tack ${vt.id}] sailor adjust ${(deltaRad * RAD_TO_DEG).toFixed(0)}deg -> total ${(vt.adjustRad * RAD_TO_DEG).toFixed(0)}deg`);
    this.notifyChanged("virtualTack");
    return true;
  }

  /** Rev515: wait until pypilot reports key === expected (no cancel check;
   *  used by the cancel path itself). */
  private async _waitValue(key: string, expected: unknown, timeoutMs: number): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const v = (this.client as any).getValues?.() || {};
      if (v[key] === expected) return true;
      await new Promise<void>((r) => setTimeout(r, 50));
    }
    return false;
  }

  /** Rev506: true while a virtual tack is running (not terminal). */
  isVirtualTackActive(): boolean {
    const vt = this._virtualTack;
    return !!vt && !["idle", "completed", "cancelled", "failed"].includes(vt.phase);
  }

  /** Rev506: recovery cycles (steer-recovery) toggle the AP off/on on
   *  purpose; that must NOT annul the tack the cycle is trying to save. */
  private _recoveryCycleUntil = 0;
  /** Rev515: last cancel of a running virtual tack (any source). */
  private _lastVtCancelTs = 0;

  /** Rev508 (steer recovery): AP off -> gapMs -> AP on, same mode and
   *  target (pypilot keeps both). Changing ap.enabled clears pypilot's
   *  directional overcurrent fault (servo.py), the false end stop that
   *  left the servo at 0 A on 2026-10-18. A running virtual tack is NOT
   *  annulled by the cycle. If any other engage/disengage order arrives
   *  meanwhile, the cycle aborts and does not re-engage. */
  async recoveryCycle(gapMs = 700): Promise<"done" | "skipped" | "aborted"> {
    if (!this.data.engaged || !this.client.connected) return "skipped";
    this._recoveryCycleUntil = Date.now() + gapMs + 3000;
    try {
      await this.setState("disabled");
    } catch {
      this._recoveryCycleUntil = 0;
      return "aborted";
    }
    const gen = this.engageGen;
    await new Promise<void>((r) => setTimeout(r, gapMs));
    if (this.engageGen !== gen) {
      // The sailor gave an order during the gap: theirs wins. If it was a
      // disengage, the tack must be annulled as usual.
      this._recoveryCycleUntil = 0;
      if (!this.data.engaged) this._cancelVirtualTackOnDisengage("disengage during recovery");
      return "aborted";
    }
    try {
      await this.setState("enabled");
    } catch {
      this._recoveryCycleUntil = 0;
      this._cancelVirtualTackOnDisengage("recovery re-engage failed");
      return "aborted";
    }
    return "done";
  }

  private _cancelVirtualTackOnDisengage(reason: string): void {
    if (Date.now() < this._recoveryCycleUntil) return;
    if (!this.isVirtualTackActive()) return;
    this.cancelVirtualTack(reason);
  }

  private async engage(): Promise<void> {
    // Rev279 (audit follow-up A): the catch used to fall through to
    // setState("enabled") on ANY setNavMode failure, including a
    // "superseded by newer order" thrown when a disengage arrived
    // during setMode's retry. That turned the cancellation into a
    // fresh engage. setNavMode now returns silently on supersede
    // (does not throw), but we still filter defensively so a
    // superseded throw from lower layers cannot re-arm engage either.
    // Rev709: every step is logged. A Freeboard engage sometimes needed
    // several taps; these lines say what each tap did.
    console.log(`[apProvider.engage] API engage: engaged=${this.data.engaged} mode=${this.data.mode}`);
    try {
      await this.setNavMode();
    } catch (e: any) {
      if (/superseded/.test(String(e?.message))) return;
      console.log(`[apProvider.engage] no NAV (${e?.message || e}): engaging in ${this.data.mode}`);
      await this._anchorBeforeEngage();
      await this.setState("enabled");
      console.log(`[apProvider.engage] enabled in ${this.data.mode}`);
    }
  }

  /** Rev709: pypilot's engage contract is heading_command first, then
   *  enabled; the core keeps the old command in standby. Without this an
   *  engage from Freeboard / KIP after hand-steering onto a new course
   *  turned the boat back to the old one. Only on the API path: the visor
   *  sends its own target (captured or prepared with the +-1/+-10 taps), and
   *  a target written in the last 2.5 s (an app that sends the target and
   *  then engages) is respected. */
  private async _anchorBeforeEngage(): Promise<void> {
    if (this.data.engaged) return;
    if (Date.now() - this._lastTargetOrderTs < TARGET_PENDING_MS) {
      console.log("[apProvider.engage] anchor skipped: a target was just set");
      return;
    }
    // Rev812 (GPT F1, SAFETY): anchor from FRESH data only, and no anchor =
    // no engage. Before, an engage with nothing measured enabled the pilot on
    // whatever command pypilot kept (the course before the last disengage),
    // and ap.heading (watched every 10 s) could be minutes old.
    const d = decideEngageAnchor(String(this.data.mode || ""), this._freshMeasurements());
    console.log(`[apProvider.engage] ${d.reason}`);
    if (d.refuse) throw new Error(d.reason);
    if (!d.shouldReAnchor || d.valueDeg == null) return;
    // A failed anchor throws: the engage does not go on without it.
    await this.setTarget(d.valueDeg / RAD_TO_DEG);
  }

  /** Rev548 (Carlos 2026-10-25): the visor's AP button engages in the CURRENT
   *  mode. engage() (Signal K API: Freeboard, KIP) goes to NAV when a route
   *  is active; from the visor NAV is picked in the mode list, with the
   *  >60 deg confirmation. */
  async engageCurrentMode(): Promise<void> {
    // Rev812 (Gemini #29): the visor engage anchors here too, from fresh
    // data (a target the visor sent just before - a prepared heading - is
    // respected by the TARGET_PENDING_MS window).
    await this._anchorBeforeEngage();
    await this.setState("enabled");
  }

  private async disengage(): Promise<void> {
    await this.setState("disabled");
  }

  private async setNavMode(): Promise<void> {
    // Rev279 (audit follow-up A): capture engageGen BEFORE the first
    // await. On Rev278 the snapshot was taken after
    // `await this.setMode("nav")`, so a disengage that landed during
    // the mode retry ended up sharing the SAME generation as the
    // arming step — the 500 ms timer then happily fired an engage the
    // user had explicitly cancelled. Now: any bump between here and
    // the timer means we bail silently. engage()'s catch is not
    // supposed to re-fire that either, so we return normally instead
    // of throwing (throwing would trigger engage()'s fallback into a
    // direct setState("enabled"), reintroducing the same bug).
    const gen = this.engageGen;
    const isStale = () => this.engageGen !== gen;
    const cdata = await this.app.getCourse?.();
    if (isStale()) return;
    if (
      cdata?.nextPoint &&
      this.getAvailableActionIds().includes("courseCurrentPoint")
    ) {
      try {
        await this.setMode("nav");
      } catch (e: any) {
        // setMode threw because it was superseded — bail without
        // arming the delayed engage.
        if (/superseded/.test(String(e?.message))) return;
        throw e;
      }
      if (isStale()) return;
      if (this.navPendingTimer) clearTimeout(this.navPendingTimer);
      console.log(`[apProvider.engage] NAV: mode set, enabling in 500 ms (engaged=${this.data.engaged})`);
      this.navPendingTimer = setTimeout(() => {
        this.navPendingTimer = null;
        if (isStale()) { console.log("[apProvider.engage] NAV enable skipped: newer order"); return; } // superseded, do nothing
        // Rev709: this failure used to be silent.
        this.setState("enabled").then(
          () => console.log("[apProvider.engage] NAV enabled"),
          (e: any) => console.log(`[apProvider.engage] NAV enable failed: ${e?.message || e}`),
        );
      }, 500);
    } else {
      throw new Error("Nav mode is not available");
    }
  }

  private async dodge(rad: number): Promise<void> {
    if (!this.allowDodge) {
      throw new Error("Dodge requires allowDirectServo=true in plugin config");
    }
    // Simple dodge: emit a servo.command pulse. Upstream watchdogs it every
    // 200 ms for a couple of ticks; we only emit once and let pypilot's own
    // servo watchdog return the rudder to neutral (6 s upstream default).
    const sign = rad > 0 ? 1 : -1;
    // Rev411 (fix J-1.5, Carlos 2026-10-04): dodge is safety-critical
    // (evasive maneuver). If pypilot is offline the SK API must learn
    // about it instead of returning "COMPLETED" to a KIP tap that
    // never reached the servo. Propagates up to the provider API
    // caller as a rejected promise.
    if (!this.client.set("servo.command", -sign)) {
      throw new Error("pypilot offline: dodge not delivered");
    }
  }

  private recomputeActions(): void {
    for (const a of this.data.options.actions) {
      if (a.id === "tack") {
        a.available = this.data.engaged;
      } else if (a.id === "courseCurrentPoint") {
        // Rev548: available whenever pypilot offers NAV (an active route).
        // It used to require the AP already engaged, so Freeboard's engage
        // with a route needed two presses (1st: engage in the old mode,
        // 2nd: switch to NAV).
        a.available = this.pypilotModes.includes("nav");
      }
    }
  }

  private getAvailableActionIds(): string[] {
    return this.data.options.actions
      .filter((a) => a.available)
      .map((a) => a.id);
  }

  // Object literal expected by app.registerAutopilotProvider(...).
  toProviderInterface(): Record<string, unknown> {
    const self = this;
    return {
      getData: async (_id: string) => self.data,
      getState: async (_id: string) => self.data.state,
      setState: async (state: string, _id: string) => {
        await self.setState(state);
      },
      getMode: async (_id: string) => self.data.mode,
      setMode: async (mode: string, _id: string) => self.setMode(mode),
      getTarget: async (_id: string) => self.data.target,
      setTarget: async (value: number, _id: string) => self.setTarget(value),
      adjustTarget: async (value: number, _id: string) =>
        self.adjustTarget(value),
      engage: async (_id: string) => self.engage(),
      disengage: async (_id: string) => self.disengage(),
      courseCurrentPoint: async (_id: string) => self.setNavMode(),
      courseNextPoint: async (_id: string) => {
        if (!self.onCourseNextPoint) throw new Error("No route follower");
        await self.onCourseNextPoint();
      },
      tack: async (direction: "port" | "starboard", _id: string) =>
        self.tack(direction),
      gybe: async (_direction: string, _id: string) => {
        throw new Error("Not implemented");
      },
      dodge: async (value: number, _id: string) => {
        if (value) await self.dodge(value);
        else throw new Error("Not implemented");
      },
    };
  }
}
