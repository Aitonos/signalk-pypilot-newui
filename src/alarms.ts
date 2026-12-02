// Rev100: Alarm engine. Runs once per sampler tick (1 Hz), evaluates a
// small set of built-in rules against the latest Sample + KPI snapshot
// + Sensor Quality + Servo Health, and fires SK-canonical notifications
// under notifications.autopilot.<rule-id>. Ack / mute state is kept in
// memory only for Rev100; persistence lands with the disk snapshots.
//
// Design principles:
//   - Each rule is a pure evaluator that returns true if the condition
//     is met THIS tick. Sustain filtering (needs to be met for N s
//     before firing) is applied uniformly by the engine, not per-rule.
//   - Rules never share state - a rule that says "true" this tick can
//     later say "false" without any cleanup dance.
//   - Every fire increments a per-rule counter used to add jitter to
//     the emitted notification timestamp, so downstream SK clients
//     never collapse two consecutive alerts into one.

import type { SteerWatchSnapshot } from "./steer-watch";
import { Sample } from "./historian";
import { KPISnapshot } from "./kpis";
import { QualitySnapshot } from "./sensor-quality";
import { ServoHealthSnapshot } from "./servo-health";

export type Severity = "info" | "warn" | "alarm";
export type SkState = "normal" | "nominal" | "alert" | "warn" | "alarm" | "emergency";

const SEV_TO_SK: Record<Severity, SkState> = {
  info: "nominal",
  warn: "warn",
  alarm: "alarm",
};

export interface EvalContext {
  sample: Sample | null;
  kpis: KPISnapshot | null;
  quality: QualitySnapshot | null;
  servoHealth: ServoHealthSnapshot | null;
  connected: boolean;                 // pypilot_web socket state
  disconnectedSinceMs: number | null; // wall-clock ms of last disconnect
  // Rev710: last time pypilot answered with the AP engaged (null = never).
  lastEngagedMs?: number | null;
  nowMs: number;
  // Rev290 (E2/E3): per-install thresholds. When present, rules use
  // these instead of the module-level RULE_* defaults. Undefined
  // fields fall back to the defaults so partial overrides work.
  thresholds?: AlarmThresholds;
  // Rev311 (Carlos sea trial 2026-09-25): true mientras hay una
  // maniobra en curso — tack nativo de pypilot (`ap.tack.state != "none"`)
  // o pseudo-modo Aproado/Apopar en fase transit. Las reglas que
  // miden error de rumbo (heading-deviation, unable-to-steer,
  // cruise-drift) DEBEN silenciarse porque durante la maniobra el
  // error es enorme por diseño (el barco está girando).
  maneuverInProgress?: boolean;
  // Rev323 (Carlos, 2026-09-27): pseudo-modo visor-side activo
  // (Aproado / Empopado en fase transit/active). El visor lo posta a
  // `/maneuver-state` al arrancar y al cerrar cada maniobra. Se
  // necesita como flag INDEPENDIENTE de `ap.tack.state` porque el
  // sea trial 2026-09-27 confirmó que pypilot NO obedece los cambios
  // de target en modo wind — `ap.tack.state` sigue "none" mientras el
  // barco (a veces) está girando por otras vías, así que la única
  // señal fiable de "estoy en maniobra" viene del propio visor.
  maneuverPseudoActive?: boolean;
  // Rev508 (Carlos sea trial 2026-10-18): stuck-pilot watch snapshot
  // (src/steer-watch.ts). Feeds steer-stuck / steer-gave-up /
  // steer-dropped and the servo-fault branch of unable-to-steer.
  steer?: SteerWatchSnapshot;
  // Rev640 (Carlos 2026-11-06): pypilot (the TinyPilot) has a Signal K
  // access request waiting for approval.
  pypilotAccessPending?: boolean;
  // Rev748 (Carlos sea trial 2026-11-23): the target moved a lot a moment
  // ago (several +-10, +90, a new route leg) and the boat is still turning
  // towards it. The 1-minute RMS still carries the turn, so heading
  // deviation and drift wait (see CourseChangeWatch).
  courseChangeSettling?: boolean;
  // Rev748 (Carlos 2026-11-23: "cuando el viento cae de 3-4 nudos se vuelve
  // muy inestable"): wind the current wind mode steers by (AWS in wind,
  // TWS in true wind), 30 s mean in knots; and the compass switch made.
  lightWind?: { kn: number | null; thresholdKn: number; switchedAtMs?: number | null; switchedHdgDeg?: number | null };
}

/** Per-install threshold overrides. Any field left undefined keeps
 *  the corresponding RULE_* default. Kept intentionally small: only
 *  the numbers the sailor is likely to want boat-specific. */
export interface AlarmThresholds {
  lowVoltageV?: number;
  servoTempC?: number;
  servoMotorTempC?: number;
  // Rev299 (I1): attitude envelope thresholds in DEGREES so the sailor
  // does not have to think in radians.
  attitudeHeelDeg?: number;
  attitudePitchDeg?: number;
}

/** Canonical defaults, exposed for the /alarms/thresholds GET and for
 *  the visor to know the safe range. */
export const DEFAULT_MOTOR_TEMP_C = 70;

export interface RuleDef {
  id: string;
  label: string;
  severity: Severity;
  defaultEnabled: boolean;
  /** Rev658: the revision that added the rule. A sailor's saved enable list
   *  from before it cannot have meant to switch it off (see resolveEnabled). */
  addedRev?: number;
  /** How many seconds the condition must hold before firing. */
  sustainSec: number;
  /** Human-readable description of what the rule watches. */
  description: string;
  /** Returns true when the condition is met on this tick. */
  evaluate(ctx: EvalContext): boolean;
  /** Builds a user-facing message. Called AFTER evaluate returned true. */
  message(ctx: EvalContext): string;
}

export interface RuleRuntimeState {
  ruleId: string;
  enabled: boolean;
  matched: boolean;
  matchedSinceMs: number | null;
  active: boolean;
  activeSinceMs: number | null;
  clearedAtMs: number | null;
  ackedAtMs: number | null;
  mutedUntilMs: number | null;
  message: string;
  severity: Severity;
  label: string;
}

export interface ActiveAlarm {
  ruleId: string;
  label: string;
  severity: Severity;
  message: string;
  activeSinceMs: number;
  ackedAtMs: number | null;
}

export interface AlarmSnapshot {
  computedTs: number;
  active: ActiveAlarm[];
  recent: (ActiveAlarm & { clearedAtMs: number })[];
}

// -------- Built-in rules --------
// Thresholds picked to be sensible defaults for a cruising sailboat.
// A future Rev exposes them via plugin schema.

export const RULE_HEADING_ERR_RAD = 20 * Math.PI / 180;   // 20 deg
export const RULE_UNABLE_ERR_RAD  = 30 * Math.PI / 180;   // 30 deg
export const RULE_UNABLE_DUTY_MIN = 0.7;                  // 70% duty
export const RULE_SERVO_OVERCURR_A = 5.0;
export const RULE_SERVO_TEMP_C     = 60;
export const RULE_LOW_VOLTAGE_V    = 11.0;
// Rev287 (E1): trim warnings fire BEFORE the corresponding fault
// so the sailor sees the drift toward the limit and can trim sails
// or ease pressure before the fault-severity rule kicks in.
export const RULE_SERVO_TRIM_FRAC   = 0.75;               // 75% of overcurrent
export const RULE_RUDDER_TRIM_RAD   = 40 * Math.PI / 180; // 40 deg absolute
// Rev292 (Carlos, navigating): the previous 1 s default was too eager
// in a marine environment where a 4G router routinely blips for a few
// seconds on the SIM. The severity was also cranked to "alarm" which
// forced the audio channel and made the pop-up unavoidable. New
// default: 15 s sustain (comfortable with the 8 s pong-aware healthy
// check → total ~23 s to fire) and "warn" severity so the visor banner
// shows but does not force sound. Sailors who want stricter behaviour
// can drop sustainSec via /supervisor/config.
export const RULE_PYPILOT_DISC_SEC = 15;
export const PYPILOT_DISC_ENGAGED_WINDOW_MS = 5 * 60_000;

/** Rev854 (Carlos sea trial 2026-12-02 17:36): in GPS and NAV modes pypilot
 *  steers by the GPS track (COG), so the compass heading sits a few degrees
 *  off its command with current, leeway or compass deviation while the boat
 *  follows the route exactly. Heading-error rules mean nothing there. */
export function steersByTrack(c: { sample?: { mode?: string | null; modeRef?: string | null } | null }): boolean {
  const m = String(c.sample?.modeRef ?? c.sample?.mode ?? "").toLowerCase();
  return m === "gps" || m === "nav";
}

export const DEFAULT_RULES: RuleDef[] = [
  {
    id: "heading-deviation",
    label: "Heading deviation",
    severity: "warn",
    defaultEnabled: true,
    // Rev323 (Carlos, 2026-09-27): sustain subido de 15 s a 30 s. Con
    // 15 s cualquier ola grande / racha corta metía la RMS 20 s por
    // encima del umbral y disparaba la alarma; 30 s filtra el ruido
    // legítimo de un mar entrecortado sin perder la señal de un AP
    // realmente descolgado.
    sustainSec: 30,
    description: `RMS heading error exceeds ${(RULE_HEADING_ERR_RAD * 180 / Math.PI) | 0}° (compass) / 35° (wind) with the AP engaged.`,
    evaluate: (c) => {
      if (!c.kpis || !c.sample || !c.sample.engaged) return false;
      // Rev311: durante una maniobra nativa del pypilot silenciamos.
      if (c.maneuverInProgress) return false;
      // Rev323 (Carlos, 2026-09-27): pseudo-modo visor-side (Aproado /
      // Empopado) también silencia — el visor está pilotando la
      // maniobra por su cuenta y el "error" que reporta pypilot es
      // el gap intencionado durante el swing.
      if (c.maneuverPseudoActive) return false;
      if (steersByTrack(c)) return false;   // Rev854
      // Rev748: a big target change is still being steered to.
      if (c.courseChangeSettling) return false;
      // Rev323 mode-aware threshold. En wind / true-wind el heading
      // command es un AWA/TWA target, que oscila naturalmente ±20-30°
      // en olas y ráfagas mientras el AP sí está corrigiendo. Subir
      // el umbral en esos modos elimina el disparo por doquier que
      // Carlos reportó 2026-09-27.
      const mode = (c.sample.mode || "").toLowerCase();
      const isWind = mode.includes("wind");
      const threshold = isWind ? (35 * Math.PI / 180) : RULE_HEADING_ERR_RAD;
      const r = c.kpis.window1m.rmsErrorRad;
      return typeof r === "number" && r > threshold;
    },
    message: (c) => {
      const r = c.kpis?.window1m.rmsErrorRad ?? 0;
      return `AP heading error ${(r * 180 / Math.PI).toFixed(1)}° sustained`;
    },
  },
  {
    // Rev160 (Carlos): cruise-drift catches the slow bleed the RMS
    // rule cannot see - a boat that consistently sits 6-8° off the
    // target because of an unbalanced sail plan or current. Uses
    // meanErrorRad instead of RMS. Threshold 5° | 120 s so trimming
    // manoeuvres (short excursions) don't trip it.
    id: "cruise-drift",
    label: "Sustained heading drift",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 120,
    description: "Signed mean heading error > 5° for over 2 min - possible sail imbalance, current, or misaligned target.",
    evaluate: (c) => {
      if (!c.kpis || !c.sample || !c.sample.engaged) return false;
      if (c.maneuverInProgress) return false; // Rev311: silencio en maniobra
      if (c.maneuverPseudoActive) return false; // Rev323: idem pseudo-modo
      if (steersByTrack(c)) return false;   // Rev854
      if (c.courseChangeSettling) return false;  // Rev748
      const mean = c.kpis.window1m.meanErrorRad;
      return typeof mean === "number" && Math.abs(mean) > (5 * Math.PI / 180);
    },
    message: (c) => {
      const m = (c.kpis?.window1m.meanErrorRad ?? 0) * 180 / Math.PI;
      const side = m > 0 ? "starboard" : "port";
      return `Boat drifting ${Math.abs(m).toFixed(1)}° to ${side} of target`;
    },
  },
  {
    id: "unable-to-steer",
    label: "Unable to steer",
    severity: "alarm",
    defaultEnabled: true,
    sustainSec: 20,
    description: `Sustained high error AND servo running at ${(RULE_UNABLE_DUTY_MIN * 100) | 0}%+ duty (or stopped by an overcurrent fault) - the AP is losing authority.`,
    evaluate: (c) => {
      if (!c.kpis || !c.sample || !c.sample.engaged) return false;
      if (c.maneuverInProgress) return false; // Rev311: silencio en maniobra
      if (c.maneuverPseudoActive) return false; // Rev323: idem pseudo-modo
      const r = c.kpis.window1m.rmsErrorRad;
      const d = c.kpis.window1m.servoDutyPct;
      if (typeof r !== "number" || !Number.isFinite(r) || r <= RULE_UNABLE_ERR_RAD) return false;   // Rev536 #4
      // Rev508: servoDuty never arrives from Carlos's TinyPilot, so the
      // rule could not fire on 2026-10-18. A directional overcurrent
      // fault (false end stop) with the same error is the same verdict.
      if (c.steer?.dirFault) return true;
      return typeof d === "number" && d > RULE_UNABLE_DUTY_MIN;
    },
    message: (c) => {
      const r = c.kpis?.window1m.rmsErrorRad ?? 0;
      const d = c.kpis?.window1m.servoDutyPct;
      if (c.steer?.dirFault && !(typeof d === "number" && d > RULE_UNABLE_DUTY_MIN)) {
        return `AP losing authority: ${(r * 180 / Math.PI).toFixed(0)}° error, servo stopped by overcurrent`;
      }
      return `AP losing authority: ${(r * 180 / Math.PI).toFixed(0)}° error, servo ${((d ?? 0) * 100).toFixed(0)}% duty`;
    },
  },
  // Rev508 (Carlos sea trial 2026-10-18): the pilot stopped steering.
  // Opt-in like every alarm (BASIC vs Performance rule); enabled on the
  // Tunatunes from Setup > Alarms. Sustain lives in steer-watch.
  {
    id: "steer-stuck",
    label: "Pilot stuck",
    severity: "alarm",
    defaultEnabled: false,
    sustainSec: 0,
    description: "AP engaged, heading error > 25° and growing, servo not pushing (overcurrent false end stop or 0 A) for 4 s. With recovery enabled the plugin cycles AP off/on.",
    evaluate: (c) => !!c.steer?.stuck && !c.steer.gaveUp,
    message: () => "Pilot stuck: servo not pushing, error growing",
  },
  {
    id: "steer-gave-up",
    label: "Pilot cannot recover",
    severity: "alarm",
    defaultEnabled: false,
    sustainSec: 0,
    description: "Three recovery cycles in one minute did not get the servo pushing again. Steer by hand.",
    evaluate: (c) => !!c.steer?.gaveUp,
    message: () => "Pilot cannot recover: steer by hand",
  },
  {
    id: "steer-dropped",
    label: "AP disengaged from outside the app",
    severity: "alarm",
    defaultEnabled: false,
    sustainSec: 0,
    description: "ap.enabled went off with no order from this app (TinyPilot keys, remote, native UI) while underway. Clears on re-engage or after 60 s.",
    evaluate: (c) => !!c.steer?.droppedActive,
    message: () => "AP disengaged from outside the app (remote / TinyPilot)",
  },
  {
    id: "servo-overcurrent",
    label: "Servo overcurrent",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 2,
    description: `Servo current spike above ${RULE_SERVO_OVERCURR_A} A.`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.servoCurrent !== "number") return false;
      return c.sample.servoCurrent > RULE_SERVO_OVERCURR_A;
    },
    message: (c) => `Servo overcurrent ${(c.sample?.servoCurrent ?? 0).toFixed(1)} A`,
  },
  {
    // Rev287 (E1): pre-fault trim warning. Fires when the servo has
    // been drawing >75% of the overcurrent limit sustained a few
    // seconds. Info severity - it precedes the fault-severity rule
    // above by design so the sailor has time to react.
    id: "servo-current-trim",
    label: "Servo current approaching limit",
    severity: "info",
    defaultEnabled: true,
    sustainSec: 5,
    description: `Servo drawing over ${(RULE_SERVO_TRIM_FRAC * 100).toFixed(0)}% of the overcurrent limit — ease pressure or trim sails.`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.servoCurrent !== "number") return false;
      const thr = RULE_SERVO_OVERCURR_A * RULE_SERVO_TRIM_FRAC;
      const a = c.sample.servoCurrent;
      // Don't double-fire with the fault-severity rule; back off when
      // already in the overcurrent band.
      if (a > RULE_SERVO_OVERCURR_A) return false;
      return a > thr;
    },
    message: (c) => `Servo current ${(c.sample?.servoCurrent ?? 0).toFixed(1)} A (limit ${RULE_SERVO_OVERCURR_A.toFixed(1)} A)`,
  },
  {
    // Rev287 (E1): rudder pre-fault trim warning. Fires when the rudder
    // has been sustainedly close to its stop, which usually precedes a
    // servo out-of-range fault. Info severity.
    id: "rudder-range-trim",
    label: "Rudder near limit",
    severity: "info",
    defaultEnabled: true,
    sustainSec: 3,
    description: `Rudder deflection above ${(RULE_RUDDER_TRIM_RAD * 180 / Math.PI).toFixed(0)}° — servo is near its end of travel.`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.rudder !== "number") return false;
      return Math.abs(c.sample.rudder) > RULE_RUDDER_TRIM_RAD;
    },
    message: (c) => {
      const r = (c.sample?.rudder ?? 0) * 180 / Math.PI;
      const side = r >= 0 ? "stbd" : "port";
      return `Rudder ${Math.abs(r).toFixed(0)}° ${side} (limit ${(RULE_RUDDER_TRIM_RAD * 180 / Math.PI).toFixed(0)}°)`;
    },
  },
  {
    id: "servo-temp-high",
    label: "Servo temperature high",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 10,
    description: `Servo controller temperature above the configured threshold (default ${RULE_SERVO_TEMP_C} °C).`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.servoTemp !== "number") return false;
      const thr = c.thresholds?.servoTempC ?? RULE_SERVO_TEMP_C;
      return c.sample.servoTemp > thr;
    },
    message: (c) => {
      const thr = c.thresholds?.servoTempC ?? RULE_SERVO_TEMP_C;
      return `Servo temp ${(c.sample?.servoTemp ?? 0).toFixed(0)} °C (limit ${thr} °C)`;
    },
  },
  {
    // Rev156 (Carlos): coil temperature complements servo-temp-high,
    // which watches the controller. In practice the coil heats first
    // under prolonged full-power operation. Threshold 70 C conservative
    // (most pypilot motors alarm at 80-85).
    id: "servo-motor-temp",
    label: "Servo motor temperature high",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 15,
    description: `Motor coil temperature above the configured threshold (default ${DEFAULT_MOTOR_TEMP_C} °C).`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.servoMotorTemp !== "number") return false;
      const thr = c.thresholds?.servoMotorTempC ?? DEFAULT_MOTOR_TEMP_C;
      return c.sample.servoMotorTemp > thr;
    },
    message: (c) => {
      const thr = c.thresholds?.servoMotorTempC ?? DEFAULT_MOTOR_TEMP_C;
      return `Servo motor temp ${(c.sample?.servoMotorTemp ?? 0).toFixed(0)} °C (limit ${thr} °C)`;
    },
  },
  {
    // Rev156 (Carlos): ServoHealth already grades the drive as
    // learning/good/elevated/high on the deviation ratio (recent avg
    // vs learned baseline). Surface "high" as a notification so
    // downstream SK clients show the same red banner the visor card
    // does. Only fires once the baseline is actually learned
    // (deviation != null).
    id: "servo-load-high",
    label: "Autopilot load high",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 60,
    description: "Servo current is running >65% above the learned baseline. Check for extra drag, hard rudder, clutch slip, or heavy weather.",
    evaluate: (c) => {
      const sh = c.servoHealth;
      if (!sh || sh.status !== "high" || sh.deviationRatio == null) return false;
      return sh.deviationRatio > 1.65;
    },
    message: (c) => {
      const r = c.servoHealth?.deviationRatio ?? 0;
      return `AP load ${(r * 100).toFixed(0)}% of baseline (drag / heavy weather?)`;
    },
  },
  {
    id: "low-voltage",
    label: "Low battery voltage",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 10,
    description: `Servo battery voltage below the configured threshold (default ${RULE_LOW_VOLTAGE_V} V).`,
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.servoVoltage !== "number") return false;
      const thr = c.thresholds?.lowVoltageV ?? RULE_LOW_VOLTAGE_V;
      return c.sample.servoVoltage < thr;
    },
    message: (c) => {
      const thr = c.thresholds?.lowVoltageV ?? RULE_LOW_VOLTAGE_V;
      return `Low voltage ${(c.sample?.servoVoltage ?? 0).toFixed(1)} V (limit ${thr} V)`;
    },
  },
  {
    id: "sensor-lost",
    label: "Sensor lost",
    severity: "warn",
    defaultEnabled: true,
    sustainSec: 5,
    description: "One or more critical SK paths have gone stale beyond their lost threshold.",
    evaluate: (c) => {
      if (!c.quality) return false;
      // Rev256 (Carlos): if pypilot itself is disconnected, EVERY
      // pypilot-fed sensor will read as "lost" too. Suppress this
      // alarm while pypilot is down - the dedicated pypilot-disconnected
      // alarm already tells the sailor the real cause and cascade
      // noise only hides it.
      if (!c.connected) return false;
      return c.quality.items.some((it) => it.level === "lost");
    },
    message: (c) => {
      const lost = (c.quality?.items || []).filter((i) => i.level === "lost").map((i) => i.label);
      return lost.length > 0 ? `Sensor lost: ${lost.join(", ")}` : "Sensor lost";
    },
  },
  {
    id: "pypilot-disconnected",
    label: "pypilot disconnected",
    // Rev292 (Carlos, navigating): dropped from "alarm" to "warn". A
    // pypilot socket that stops sending pings does NOT put the boat in
    // immediate danger — the sailor can still steer manually while the
    // sailors's phone / router / SIM recovers. Reserve "alarm" (audio
    // channel) for rules that actually mean "act now" (unable-to-steer,
    // servo-overcurrent).
    severity: "warn",
    defaultEnabled: true,
    // sustainSec is now dynamic: threshold override wins; falls back
    // to the module default (15 s in Rev292+). We keep the field here
    // for the description; the actual sustain used is stateful because
    // AlarmEngine reads it once at register time — see the sustain
    // override handled by evalWithSustainOverride below.
    sustainSec: RULE_PYPILOT_DISC_SEC,
    description: `pypilot_web socket has been down for the configured window (default ${RULE_PYPILOT_DISC_SEC} s).`,
    // Rev710 (forum, Moeritsen 2026-11-16): only when the pilot was engaged
    // at the loss or in the PYPILOT_DISC_ENGAGED_WINDOW_MS before it. With
    // the TinyPilot switched off or idle the warning was constant noise; the
    // connection state is still shown in the visor.
    evaluate: (c) => {
      if (c.connected) return false;
      if (c.lastEngagedMs == null) return false;
      const lostAt = c.disconnectedSinceMs ?? c.nowMs;
      return lostAt - c.lastEngagedMs <= PYPILOT_DISC_ENGAGED_WINDOW_MS;
    },
    // Rev710: English like the other rules (it reaches Signal K / KIP as is);
    // the visor turns "N s" into words in its own language for the voice.
    message: (c) => {
      if (c.disconnectedSinceMs == null) return "pypilot disconnected";
      const totalSec = Math.max(0, Math.floor((c.nowMs - c.disconnectedSinceMs) / 1000));   // Rev536: clock step back
      return `pypilot disconnected for ${totalSec} s`;
    },
  },
  // Rev640 (Carlos 2026-11-06): pypilot drops its Signal K token when a
  // Signal K restart answers its handshake with 503, and asks for access
  // again; until someone approves it in the Signal K admin, pypilot gets
  // nothing from Signal K. Nobody noticed for 40 min on 2026-11-06.
  {
    id: "pypilot-sk-access",
    label: "pypilot asks for Signal K access",
    severity: "warn",
    defaultEnabled: true,
    addedRev: 640,
    sustainSec: 30,
    description: "pypilot (the TinyPilot) has a Signal K access request waiting for approval.",
    evaluate: (c) => c.pypilotAccessPending === true,
    message: () => "pypilot is asking for access to Signal K: approve it in Security, Access Requests",
  },
  // Rev299 (I1): attitude safety envelope. These rules watch what the
  // sailor cares about — is the boat pinned on its side, is the bow
  // buried — not just what the servo is doing. Both are opt-in
  // (defaultEnabled=false) because a heavy-weather passage will trip
  // them and we do not want a fresh install screaming across a
  // deliberate rail-in-the-water broach. Thresholds live in
  // AlarmThresholds so the sailor can tune per-boat.
  {
    id: "attitude-heel-extreme",
    label: "Extreme heel",
    severity: "warn",
    defaultEnabled: false,
    sustainSec: 5,
    description: "Heel angle sustained above the configured threshold (default 45°). A safety envelope: it does not replace the sailor's judgement and does not disengage the pilot.",
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.heel !== "number") return false;
      const thrDeg = c.thresholds?.attitudeHeelDeg ?? RULE_ATTITUDE_HEEL_DEG;
      return Math.abs(c.sample.heel) * 180 / Math.PI > thrDeg;
    },
    message: (c) => {
      const heelDeg = Math.abs((c.sample?.heel ?? 0) * 180 / Math.PI);
      const thrDeg = c.thresholds?.attitudeHeelDeg ?? RULE_ATTITUDE_HEEL_DEG;
      return `Heel ${heelDeg.toFixed(0)}° (threshold ${thrDeg}°)`;
    },
  },
  {
    id: "attitude-pitch-extreme",
    label: "Extreme pitch",
    severity: "warn",
    defaultEnabled: false,
    sustainSec: 3,
    description: "Pitch sustained above the configured threshold. Usually means burying the bow or stuffing into a wave.",
    evaluate: (c) => {
      if (!c.sample || typeof c.sample.pitch !== "number") return false;
      const thrDeg = c.thresholds?.attitudePitchDeg ?? RULE_ATTITUDE_PITCH_DEG;
      return Math.abs(c.sample.pitch) * 180 / Math.PI > thrDeg;
    },
    message: (c) => {
      const pitchDeg = Math.abs((c.sample?.pitch ?? 0) * 180 / Math.PI);
      const thrDeg = c.thresholds?.attitudePitchDeg ?? RULE_ATTITUDE_PITCH_DEG;
      return `Pitch ${pitchDeg.toFixed(0)}° (threshold ${thrDeg}°)`;
    },
  },
  {
    // Rev748 (Carlos sea trial 2026-11-23): in 1-4 kn of wind the wind
    // direction means nothing, the pilot chases it, saturates the rudder and
    // ends across the wind. Off by default like every alarm; with
    // "switch to compass" chosen the plugin also takes the boat to compass
    // mode on the current heading (index.ts) and the alarm says so.
    id: "light-wind",
    label: "Wind too light for wind mode",
    severity: "warn",
    defaultEnabled: false,
    addedRev: 748,
    sustainSec: 10,
    description: "Wind mode engaged with the wind it steers by (apparent or true) under the threshold for 30 s. It can also switch to compass mode on the current heading.",
    evaluate: (c) => {
      const lw = c.lightWind;
      if (!lw) return false;
      if (lw.switchedAtMs != null && c.nowMs - lw.switchedAtMs < LIGHT_WIND_SWITCH_NOTICE_MS) return true;
      if (!c.sample || !c.sample.engaged) return false;
      // Rev792: the spin-off goes by the mode's certain reference.
      if (!(c.sample.modeRef !== undefined ? (c.sample.modeRef || "") : (c.sample.mode || "")).toLowerCase().includes("wind")) return false;
      if (c.maneuverInProgress || c.maneuverPseudoActive) return false;
      return typeof lw.kn === "number" && Number.isFinite(lw.kn) && lw.kn < lw.thresholdKn;
    },
    message: (c) => {
      const lw = c.lightWind;
      const kn = (lw?.kn ?? 0).toFixed(1);
      if (lw?.switchedAtMs != null && c.nowMs - lw.switchedAtMs < LIGHT_WIND_SWITCH_NOTICE_MS) {
        return `Wind ${kn} kn: switched to compass at ${Math.round(lw.switchedHdgDeg ?? 0)}°`;
      }
      return `Wind ${kn} kn: too light for wind mode, steer by compass`;
    },
  },
];

// Rev748: light wind. Default threshold and how long the "switched to
// compass" notice stays up.
export const LIGHT_WIND_DEFAULT_KN = 4;
export const LIGHT_WIND_SWITCH_NOTICE_MS = 120_000;

/** Rev748 (Carlos sea trial 2026-11-23, 16:27 and 17:34): heading deviation
 *  fired with the boat 1° off, after +70/+20 of target and after a route
 *  leg change, because the 1-minute RMS still held the turn. This watch
 *  notices a target step and says "settling" while the boat closes the
 *  error at a believable rate (1°/s, 10° slack), for the time the turn
 *  plus the RMS minute needs. A boat that does not turn gets no grace. */
export const COURSE_STEP_RAD = 10 * Math.PI / 180;
export class CourseChangeWatch {
  private prevCmd: number | null = null;
  private prevMode: string | null = null;
  private stepAtMs: number | null = null;
  private err0Deg = 0;
  /** Feed once per tick; returns true while a target change is settling. */
  update(nowMs: number, cmdRad: number | null, mode: string | null, errRad: number | null, engaged: boolean): boolean {
    const m = (mode || "").toLowerCase();
    if (!engaged || cmdRad == null || !Number.isFinite(cmdRad)) {
      this.prevCmd = null; this.prevMode = m; this.stepAtMs = null;
      return false;
    }
    const errDeg = errRad != null && Number.isFinite(errRad) ? Math.abs(errRad) * 180 / Math.PI : null;
    if (this.prevCmd != null) {
      let d = cmdRad - this.prevCmd;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) >= COURSE_STEP_RAD || m !== this.prevMode) {
        this.stepAtMs = nowMs;
        this.err0Deg = errDeg ?? Math.abs(d) * 180 / Math.PI;
      }
    }
    this.prevCmd = cmdRad; this.prevMode = m;
    if (this.stepAtMs == null) return false;
    const el = (nowMs - this.stepAtMs) / 1000;
    const graceSec = Math.min(240, 60 + this.err0Deg / 2);
    if (el > graceSec) { this.stepAtMs = null; return false; }
    if (errDeg == null) return true;
    return errDeg <= Math.max(20, this.err0Deg - el + 10);
  }
}

// Rev299 (I1): defaults for the attitude envelope.
export const RULE_ATTITUDE_HEEL_DEG = 45;
export const RULE_ATTITUDE_PITCH_DEG = 25;

export interface AlarmEngineOptions {
  /** Retain N most-recent resolved alarms in the /alarms/state history. */
  historySize?: number;
}

export class AlarmEngine {
  private readonly rules = new Map<string, RuleDef>();
  private readonly state = new Map<string, RuleRuntimeState>();
  private readonly history: (ActiveAlarm & { clearedAtMs: number })[] = [];
  private readonly historySize: number;
  // Rev534 (GPT review 2 #7): ack changes the published notification
  // (drops "sound"); the next tick must publish it even if nothing else
  // changed.
  private readonly pendingPublish = new Set<string>();

  constructor(rules: RuleDef[] = DEFAULT_RULES, opts: AlarmEngineOptions = {}) {
    this.historySize = Math.max(10, opts.historySize ?? 50);
    for (const r of rules) {
      this.rules.set(r.id, r);
      this.state.set(r.id, {
        ruleId: r.id,
        enabled: r.defaultEnabled,
        matched: false,
        matchedSinceMs: null,
        active: false,
        activeSinceMs: null,
        clearedAtMs: null,
        ackedAtMs: null,
        mutedUntilMs: null,
        message: "",
        severity: r.severity,
        label: r.label,
      });
    }
  }

  /** Tick the engine. Returns the list of rule ids whose state changed
   *  this tick (fired, cleared, or message updated) so the caller can
   *  publish only the deltas as SK notifications. */
  tick(ctx: EvalContext): string[] {
    const changed: string[] = [...this.pendingPublish];
    this.pendingPublish.clear();
    for (const [id, rule] of this.rules) {
      const s = this.state.get(id)!;
      if (!s.enabled) {
        if (s.active) {
          this.resolve(s, ctx.nowMs);
          changed.push(id);
        }
        continue;
      }
      if (s.mutedUntilMs != null && ctx.nowMs < s.mutedUntilMs) {
        // Rev536 (Gemini review 3 #2): muted = no new fire, but an active
        // alarm whose condition is gone must still clear.
        if (s.active) {
          let still = false;
          try { still = rule.evaluate(ctx); } catch { /* silent */ }
          if (!still) { this.resolve(s, ctx.nowMs); changed.push(id); }
        }
        continue;
      }
      let matched = false;
      try { matched = rule.evaluate(ctx); } catch { /* silent */ }
      if (matched) {
        if (s.matchedSinceMs == null) s.matchedSinceMs = ctx.nowMs;
        s.matched = true;
        const held = ctx.nowMs - (s.matchedSinceMs ?? ctx.nowMs);
        if (!s.active && held >= rule.sustainSec * 1000) {
          this.fire(s, rule, ctx);
          changed.push(id);
        } else if (s.active) {
          // Refresh message so callers see the latest values.
          const newMsg = safeMessage(rule, ctx);
          if (newMsg !== s.message) {
            s.message = newMsg;
            changed.push(id);
          }
        }
      } else {
        s.matched = false;
        s.matchedSinceMs = null;
        if (s.active) {
          this.resolve(s, ctx.nowMs);
          changed.push(id);
        }
      }
    }
    return [...new Set(changed)];
  }

  /** Rev342 (Carlos, 2026-09-28): override the severity of one rule
   *  at runtime. The RuleDef default is preserved so subsequent boots
   *  without an override recover the shipped severity. Returns true
   *  on success, false if the rule id or severity is unknown. */
  setRuleSeverity(ruleId: string, severity: Severity): boolean {
    const rule = this.rules.get(ruleId);
    const s = this.state.get(ruleId);
    if (!rule || !s) return false;
    if (severity !== "info" && severity !== "warn" && severity !== "alarm") return false;
    s.severity = severity;
    if (s.active) this.pendingPublish.add(ruleId);   // Rev535 (GPT review 3 #9)
    return true;
  }

  /** Rev292: change the sustain window of one rule at runtime, e.g.
   *  when the sailor updates alarmPypilotDiscSec in /supervisor/config.
   *  Returns true on success, false if the rule id is unknown. Values
   *  outside a sane band are clamped, never rejected. */
  setRuleSustain(ruleId: string, sec: number): boolean {
    const rule = this.rules.get(ruleId);
    if (!rule) return false;
    const clamped = Math.max(1, Math.min(600, Math.floor(sec)));
    // Mutate the RuleDef in place. The RuleDef object was captured by
    // reference in this.rules.set(), so subsequent ticks pick up the
    // new value on their next evaluate.
    (rule as any).sustainSec = clamped;
    return true;
  }

  private fire(s: RuleRuntimeState, rule: RuleDef, ctx: EvalContext): void {
    s.active = true;
    s.activeSinceMs = ctx.nowMs;
    s.clearedAtMs = null;
    s.ackedAtMs = null;
    s.message = safeMessage(rule, ctx);
  }
  private resolve(s: RuleRuntimeState, nowMs: number): void {
    if (s.active && s.activeSinceMs != null) {
      const entry: ActiveAlarm & { clearedAtMs: number } = {
        ruleId: s.ruleId,
        label: s.label,
        severity: s.severity,
        message: s.message,
        activeSinceMs: s.activeSinceMs,
        ackedAtMs: s.ackedAtMs,
        clearedAtMs: nowMs,
      };
      this.history.unshift(entry);
      if (this.history.length > this.historySize) this.history.length = this.historySize;
    }
    s.active = false;
    s.activeSinceMs = null;
    s.clearedAtMs = nowMs;
    s.matched = false;
    s.matchedSinceMs = null;
    s.ackedAtMs = null;
  }

  ack(ruleId: string, nowMs: number = Date.now()): boolean {
    const s = this.state.get(ruleId);
    if (!s || !s.active) return false;
    s.ackedAtMs = nowMs;
    this.pendingPublish.add(ruleId);
    return true;
  }

  mute(ruleId: string, durationMs: number, nowMs: number = Date.now()): boolean {
    const s = this.state.get(ruleId);
    if (!s) return false;
    s.mutedUntilMs = nowMs + Math.max(1000, durationMs);
    // Rev535 (GPT review 3 #8): muting an alarm that is sounding silences
    // it now (same as an ack: banner stays, "sound" goes).
    if (s.active) {
      if (s.ackedAtMs == null) s.ackedAtMs = nowMs;
      this.pendingPublish.add(ruleId);
    }
    return true;
  }

  setEnabled(ruleId: string, enabled: boolean): boolean {
    const s = this.state.get(ruleId);
    if (!s) return false;
    s.enabled = enabled;
    return true;
  }

  ruleState(ruleId: string): RuleRuntimeState | null {
    return this.state.get(ruleId) ?? null;
  }

  snapshot(nowMs: number = Date.now()): AlarmSnapshot {
    const active: ActiveAlarm[] = [];
    for (const s of this.state.values()) {
      if (s.active && s.activeSinceMs != null) {
        active.push({
          ruleId: s.ruleId,
          label: s.label,
          severity: s.severity,
          message: s.message,
          activeSinceMs: s.activeSinceMs,
          ackedAtMs: s.ackedAtMs,
        });
      }
    }
    return {
      computedTs: nowMs,
      active,
      recent: this.history.slice(),
    };
  }

  /** Describe every rule for the future config UI: label, severity,
   *  enabled, mute status, description. Cheap - just iterates the map. */
  /** Rev658: id, default and the revision that added each rule. */
  ruleDefaults(): { id: string; defaultEnabled: boolean; addedRev?: number }[] {
    return [...this.rules.values()].map((r) => ({ id: r.id, defaultEnabled: r.defaultEnabled, addedRev: r.addedRev }));
  }

  describe(): {
    id: string; label: string; severity: Severity; defaultSeverity: Severity;
    enabled: boolean; description: string; sustainSec: number;
    active: boolean; mutedUntilMs: number | null;
  }[] {
    const out: ReturnType<AlarmEngine["describe"]> = [];
    for (const [id, rule] of this.rules) {
      const s = this.state.get(id)!;
      out.push({
        id,
        label: rule.label,
        // Rev375 (Carlos, 2026-09-30): was `rule.severity` (default),
        // which made the frontend severity dropdown revert to default
        // on every _alFetch poll. `s.severity` reflects setRuleSeverity
        // overrides applied at boot from props.alarmSeverityOverrides
        // and by runtime POSTs to /alarms/severity/:id.
        severity: s.severity,
        // Rev376 (Carlos, 2026-09-30): expose the shipped default so
        // the frontend dropdown can mark it (★) — sailor asked to see
        // which option is "the default" before changing it.
        defaultSeverity: rule.severity,
        enabled: s.enabled,
        description: rule.description,
        sustainSec: rule.sustainSec,
        active: s.active,
        mutedUntilMs: s.mutedUntilMs,
      });
    }
    return out;
  }

  /** Convert Severity to the SK notification state string. */
  static skState(sev: Severity): SkState {
    return SEV_TO_SK[sev];
  }
}

function safeMessage(rule: RuleDef, ctx: EvalContext): string {
  try { return rule.message(ctx); } catch { return rule.label; }
}

/** Rev658 (Carlos 2026-11-08: no heading, pypilot's access request pending
 *  and no alarm): the saved list of enabled alarms switched OFF every rule
 *  added after it was saved, even those on by default. A rule the sailor
 *  never saw keeps its default:
 *  - `known` = the rule ids that existed when the list was saved;
 *  - an old list without `known` is taken as written before Rev640, so a
 *    rule with addedRev >= 640 keeps its default. */
export const ALARMS_KNOWN_LEGACY_BEFORE_REV = 640;
export function resolveEnabled(
  rules: { id: string; defaultEnabled: boolean; addedRev?: number }[],
  enabled: string[] | undefined,
  known: string[] | undefined,
): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const on = enabled ? new Set(enabled) : null;
  const seen = known ? new Set(known) : null;
  for (const r of rules) {
    if (!on) { out.set(r.id, r.defaultEnabled); continue; }
    const sawIt = seen ? seen.has(r.id) : !(typeof r.addedRev === "number" && r.addedRev >= ALARMS_KNOWN_LEGACY_BEFORE_REV);
    out.set(r.id, sawIt ? on.has(r.id) : r.defaultEnabled);
  }
  return out;
}

/** Rev795: the rules Autopilot Enhanced Visor runs. They read only Signal K
 *  data and the pilot's standard Autopilot API state - never pypilot's
 *  servo, rudder, voltage, sensors, connection or "steer" watch, which
 *  the spin-off does not have (pypilot-disconnected would otherwise read
 *  "not connected" forever). Heading deviation, cruise drift and light
 *  wind only work with a mode whose reference is certain (see
 *  genericModeRef in kpis.ts). */
export const GENERIC_RULE_IDS: readonly string[] = [
  "heading-deviation",
  "cruise-drift",
  "attitude-heel-extreme",
  "attitude-pitch-extreme",
  "light-wind",
];
export const GENERIC_RULES: RuleDef[] = DEFAULT_RULES.filter((r) => GENERIC_RULE_IDS.includes(r.id));
