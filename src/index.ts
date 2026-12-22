import { PypilotClient, PypilotCatalog } from "./pypilot-client";
import { PilotLink, linkCapabilities } from "./pilot-link";
import { N2KPypilotClient } from "./n2k-client";
import { inAnyPolygon, zonePolygons, type LatLon as ZoneLatLon, type Polygon } from "./harbour-zones";
import {
  ESSENTIAL_PYPILOT_KEYS,
  RESERVED_PYPILOT_KEYS,
  extractCatalogDerivedPublishes,
  Mapping,
  mappingFor,
  skPathToPypilotName,
} from "./publisher";
import { scanLanReport } from "./scanner";
import { AutopilotProvider } from "./autopilot-provider";
import { freshSk } from "./fresh";
import { isLocalPypilotHost, defaultSshUser, pypilotRestartCommand, tinypilot071FixCommand } from "./pypilot-host";
import { Historian, Sample, SamplePath } from "./historian";
import { KPIComputer, KPISnapshot, errorRad, genericModeRef } from "./kpis";
import { SensorQualityMonitor, DEFAULT_QUALITY_WATCH } from "./sensor-quality";
import { VisorPrefs } from "./visor-prefs";
import { DisplayPresets } from "./display-presets";
import { BlackBox, BlackBoxSample } from "./black-box";
import { pruneLogDir } from "./log-retention";
import { NavRemoteNudge } from "./nav-remote-nudge";
import { TackLog, TackLogEntry, withoutCurve } from "./tack-log";
import { analyzeTack, tackRating, TackSample, POST2_TO_S as TACK_CLOSE_S, PRE_FROM_S as TACK_PRE_FROM_S } from "./tack-analysis";
import { TuningLog, TackConfig, snapshot as tackSnapshot, configId as tackConfigId, diffSettings, compareConfigs, TACK_TUNING_FIELDS, TACK_FIELD_BASELINE, TACK_ALGO_VERSION } from "./tack-tuning";
import { buildXlsx } from "./xlsx-lite";
import { CloseHauled, CLOSE_HAULED_DEFAULTS, AntiHeaderMode, CloseHauledEvent, TackExitMode, autoExitAwaDeg } from "./close-hauled";
import { legState, buildApb, wpLabel, isLatLon, M_PER_NM, LatLon } from "./route-nav";
import { adjustedFinalWindRad, vtStartRefusal } from "./virtual-tack";
import { meanTrueWind, WindSample, VtTurnRecord } from "./vt-true-turn";
import type { SoftStartRecord } from "./vt-soft-start";
import { makeGnssNullFilter, gnssNow } from "./gnss-null-filter";
import { backfillFromTrips, BACKFILL_VERSION as TACK_BACKFILL_VERSION } from "./tack-backfill";
import { applyFirefoxFix, firefoxFixStatus } from "./firefox-fix";
import { ServoHealthMonitor, ServoHealthSnapshot } from "./servo-health";
import { AlarmEngine, resolveEnabled, CourseChangeWatch, LIGHT_WIND_DEFAULT_KN, GENERIC_RULES } from "./alarms";
import { runPrechecks } from "./prechecks";
import { DoctorEngine } from "./doctor";
import { EpisodeDetector } from "./episodes";
import {
  captureBundle,
  validateBundle,
  applyBundleToPypilot,
  ConfigBundle,
} from "./config-backup";
import { RollFeedForward } from "./roll-ff";
import { LeewayEstimator } from "./leeway";
import { ChangeFilter, PathValue } from "./change-filter";
import { FailsafeBspResolver, BspSource } from "./failsafe-bsp";
import { TackCatchup, TackDirection } from "./tack-catchup";
import { ServoErrorLog } from "./servo-error-log";
import {
  computeGains,
  roundGains,
  validateKnobs,
  validateBaseline,
  NEUTRAL_KNOBS,
  type TuningKnobs,
  type GainSet,
} from "./tuning-knobs";
import { ProfileAdvisor, type AdvisoryEvent } from "./profile-advisor";
import { ProfileChangeLog, type ProfileChangeSource } from "./profile-change-log";
import { GainChangeLog, GAIN_PATH_RE } from "./gain-change-log";
import { SUPERVISOR_ADMIN_FIELD_RE } from "./constants";
import { NavDb } from "./nav-db";
import { wrapPi } from "./angles";
import { processGustRestores, type GustRestore, type HeavyRestore } from "./gust-restore";
import { GainGuard } from "./gain-guard";
import { ShadowTuner } from "./shadow-tuner";
import { isCompleteEpisode } from "./episodes";
import { loadLineage, recordCreation, renameIfPending, lookAlikes, type ProfileLineage, type LineageOrigin } from "./profile-lineage";
import {
  loadMetadata,
  upsert as pmUpsert,
  remove as pmRemove,
  validateUpsert as pmValidateUpsert,
  CONDITIONS as PROFILE_CONDITIONS,
  type ProfileMetadata,
} from "./profile-metadata";
import {
  computeApbTarget,
  apbDivergence,
  isApbSource,
  type ApbSource,
  type CourseData,
} from "./nav-bearing";
import { SessionRecorder, SessionSample, SessionTags } from "./session-recorder";
import { SteerWatch } from "./steer-watch";
import { AutowindDecider, WindSubMode, AUTOWIND_DEFAULT_THRESHOLD_DEG, AUTOWIND_MIN_TWS_KN, freshNumber, decisionTwaDeg } from "./autowind";
import { ManeuverGate } from "./maneuver-gate";
import { AdminPin } from "./admin-pin";
import { BoatPin, boatPinsFile, clientIp, shortDevice } from "./boat-pin";
import { UserLog, UserLogEntry, pickDetail, actionOf, toCsv, toGpx, shortId } from "./user-log";
import { backupImageName, SD_PROBE_COMMAND, SD_BACK_COMMAND, sdImageMiB, sdReadConsistentCommand, isSdImageName, sdImagesToDrop, sdDestinations, isAllowedFolder, folderRoots } from "./tinypilot-sd";
import { parsePypilotConf, planRestore, CatalogEntry } from "./settings-restore";
import { CLOCK_PROBE_COMMAND, parseClockProbe, decideClockSync, setClockCommand } from "./tinypilot-clock";
import { accessScopedRouter, visorOptionsPatch } from "./route-access";
import { existingProfileName, repairDoubleEncoded } from "./profile-names";
import { IMU_FALLBACK_KEYS, IMU_FALLBACK_PATHS, otherSourceFresh, imuFallbackValues, newFallbackPathState, stepFallbackPath } from "./imu-fallback";
import { withLocalAliases, requestsToApprove, pypilotDevicePlan, PendingRequest, DeviceEntry } from "./pypilot-sk-access";
import { accessReport, AccessReport, DiagRing, maskHost, sanitizeConfig } from "./diagnostic";
import { HostKeyMemory } from "./tinypilot-hostkey";
import { analyzeImage, planBuild, buildImage, ImageInfo, BuildPlan, toolsMissing as imgToolsMissing, freeBytes as imgFreeBytes, run as imgRun, verifyCompressed, validateImageFile, sha256File as imgSha256, killCurrent as imgKillCurrent } from "./tinypilot-image";
import { DEFAULT_GROUPS, Groups } from "./tinypilot-migrate";
import { blankWifiKeys } from "./settings-backup";
import { backupDir, listBackups, writeBackup, writeLatestCopy, LATEST_COPY_NAME, isBackupName, tinypilotCopyCommand, parseTinypilotFiles, dayName, BACKUP_KEEP } from "./settings-backup";
import { TripRecorder, TripSample } from "./trip-recorder";
import {
  ManeuverTraceLog,
  type ManeuverContext,
  type ManeuverEventKind,
} from "./maneuver-trace";

// Rev counter bumped on every build so the user can distinguish deploys
// from the webapp header (feedback_revision_bump_each_build).
const PLUGIN_REVISION = "Rev948";

// Rev59: read package.json once at load time so /status can report the
// npm package version alongside the internal Rev counter.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PLUGIN_PKG_VERSION: string = (() => {
  try { return require("../package.json").version || ""; }
  catch { return ""; }
})();

// Rev930 (Carlos 2026-12-16, "ya no se hace autorefresh"): the visor
// reloads itself when the revision it is told differs from its own. A
// front-only deploy changes public/ but not the running server, so
// PLUGIN_REVISION stayed old and open visors never reloaded. The page's
// own revision is read from public/index.html on disk (the ?v= tag of
// app.js), again only when the file changes.
let _frontRevCache: { mtimeMs: number; rev: string } | null = null;
function frontRevision(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require("fs"), path = require("path");
    const file = path.join(__dirname, "..", "public", "index.html");
    const mtimeMs = fs.statSync(file).mtimeMs;
    if (_frontRevCache && _frontRevCache.mtimeMs === mtimeMs) return _frontRevCache.rev;
    const m = String(fs.readFileSync(file, "utf8")).match(/app\.js\?v=(Rev\d+)/);
    _frontRevCache = { mtimeMs, rev: m ? m[1] : PLUGIN_REVISION };
    return _frontRevCache.rev;
  } catch { return PLUGIN_REVISION; }
}

// Rev779 (Carlos 2026-11-25): one source, two packages. The plugin id is
// the package name, so "signalk-autopilot-enhanced-visor" (the spin-off for
// any autopilot, docs/_plan_visor_otros_pilotos_2026-11-25.md) runs the same
// code under its own id; PRODUCT says which one this is.
const PLUGIN_ID: string = (() => {
  try { const n = require("../package.json").name; if (typeof n === "string" && n) return n; } catch { /* default */ }
  return "signalk-pypilot-newui";
})();
const GENERIC_PACKAGE = "signalk-autopilot-enhanced-visor";
const PRODUCT: "pypilot" | "generic" = PLUGIN_ID === GENERIC_PACKAGE ? "generic" : "pypilot";
const SOURCE_LABEL = "pypilot-newui";

// Default watch periods per rate class. NEVER `true` (event-driven) - on
// the Tunatunes Pi Zero W hosting pypilot_web, event-driven watches from
// two or three concurrent clients (pypilot-autopilot-provider + upstream
// UI + ours) saturated the process and cascaded to a hung SK server.
// Reference: memory/project_tinypilot_pi_zero_limit.md
// Rev140 (Carlos): after Sean D'Epagnier flagged that our watch policy
// pressures pypilot_web too hard, we redesigned watches around a small
// permanently-active "core" set + a dynamic "focus" set that the UI
// bumps only while a relevant tab is open. Rates were also relaxed to
// the 1-2 Hz band Sean suggested for the streaming path.
const WATCH_HIGH: number = 0.5;   // 2 Hz - only the couple of state paths that drive the AP indicator
/** Rev280 / Rev812: pypilot keys that move the rudder directly. */
const DIRECT_SERVO_RE = /^servo\.(command|position|raw|rawcommand|raw_command|velocity|torque|watts|amps|voltage_command|controller_command|pwm|duty)$/i;
const WATCH_MED: number = 1;      // 1 Hz - core telemetry watched permanently (voltage, current, engaged)
const CLOSE_HAULED_WATCH_S: number = 0.2;   // Rev865: 5 Hz, wind modes only
const CLOSE_HAULED_KEYS = ["wind.direction", "wind.speed", "imu.headingrate", "imu.rollrate"];
// Rev875 (GPT + Gemini review of Rev874): what pypilot does through a
// virtual tack, to tell its own rate damping from the boat stalling.
// Over NMEA 2000, what a virtual tack steers by, read ahead of everything else.
const VT_FOCUS_KEYS = ["imu.heading", "imu.headingrate", "ap.heading_command", "ap.tack.state"];
const VT_TRACE_KEYS = ["imu.heading", "imu.headingrate", "ap.heading_command", "ap.heading_error", "servo.command", "servo.current", "wind.direction", "wind.speed"];
const VT_TRACE_GAIN_RE = /^ap\.pilot\.[^.]+\.(P|PR|D|DD|FF)gain$/;
const WATCH_LOW: number = 10;     // 0.1 Hz - resting rate for RangeSettings the user opted-in but is not looking at
// Rev579 (GPT audit B05): most SSH output kept per command.
const SSH_OUT_MAX = 256 * 1024;
const WATCH_FOCUS_MAX_TTL_S: number = 300;   // cap the requested TTL so a leaked focus dies within 5 min
const WATCH_FOCUS_MIN_PERIOD_S: number = 0.5; // client cannot ask faster than 2 Hz
const WATCH_FOCUS_MAX_KEYS: number = 80;      // per-request key cap
// Rev280 (audit T21): global cap across all requests. Ten calls of
// 80 fresh keys used to add up to 800 focus entries and pin
// pypilot_web on the Pi Zero W. Sean D'Epagnier's advice was to
// keep the total subscription count comfortably under 40; a 200-key
// budget covers the whole visor (gains, calibration sliders, the
// tack countdown paths) with headroom.
const WATCH_FOCUS_MAX_GLOBAL_KEYS: number = 200;

interface PluginProps {
  host: string;
  port: number;
  /** pypilot_web over the network, or NMEA 2000 through Signal K's own
   *  NMEA 2000 connection (pypilot's N2K bridge). With NMEA 2000, host is
   *  only for the SSH tools and the gain watchdog. */
  connection?: "pypilot_web" | "nmea2000";
  /** pypilot's N2K address; null finds it by its product information */
  n2kAddress?: number | null;
  /** most PP: requests a second to pypilot over NMEA 2000 */
  n2kRequestsPerSecond?: number;
  reconnectDelayMs?: number;
  allowWrites?: boolean;
  allowDirectServo?: boolean;
  publishUnmapped?: boolean;
  nudgeSmall?: number;   // small step in degrees for the -1/+1 buttons
  nudgeBig?: number;     // big step in degrees for the -10/+10 buttons
  absorbProvider?: boolean; // register as SK Autopilot Provider (replaces the official one)
  enabledPaths?: Record<string, boolean>;  // pypilot name -> publish yes/no
  // Rev23: publish policy. When true, publishValue only emits essentials
  // + paths the user explicitly enabled in enabledPaths. When false, the
  // old behavior: publish everything except paths explicitly disabled.
  // Auto-detected on first boot: fresh installs -> true, upgrades from
  // configs that already have enabledPaths populated -> false (do NOT
  // silently shrink what a user already had set up).
  publishOnlyEssentials?: boolean;
  // Rev55: SSH credentials used by /restart-pypilot to reboot the
  // pypilot process on the TinyPilot. Password-based auth (no key
  // setup needed). Stored plain in the config file.
  sshUser?: string;
  sshPassword?: string;
  // Rev138 (Carlos): opt-in log capture from the TinyPilot Pi Zero.
  // piCore keeps /var/log on tmpfs, so any hang or crash wipes the
  // logs after a hard reset. When enabled we SSH into the Pi every
  // logCaptureIntervalSec seconds, pull the tail of the pypilot logs
  // and append the new lines to a persistent file on the Pi 5 side.
  logCaptureEnabled?: boolean;
  logCaptureIntervalSec?: number;
  // Rev143 (Carlos): navigation session recorder. Enabled by default -
  // the JSONL files stay local on the Pi 5 until the user downloads
  // them, and the recorder only opens a session while the AP is
  // actually engaged, so a moored boat produces nothing.
  sessionRecorderEnabled?: boolean;
  // Rev324 (Carlos, 2026-09-28): per-path "ignored sensor" list for
  // the Setup â†’ Sensor Quality panel. Kept in backend so a tablet and
  // a phone talking to the same SK server share the same set of
  // acknowledged-missing sensors. Empty by default.
  sensorsIgnored?: string[];
  // Rev328 (Carlos, 2026-09-28): master enable for the trip recorder
  // ("BitÃ¡cora" / "Logbook"). ON by default so existing installs keep
  // recording. When OFF, the plugin skips every tripRecorder.start() /
  // sample() call â€” the historian and other subsystems keep running.
  tripRecorderEnabled?: boolean;
  /** Rev653: tick in the Signal K admin to forget the admin PIN. */
  adminPinReset?: boolean;
  /** Rev659: approve pypilot's Signal K access (read/write) by itself. */
  pypilotAutoApprove?: boolean;
  /** Rev698: publish pypilot's heading / attitude / rate of turn when nobody else does (default on). */
  headingFallback?: boolean;
  // Rev322 (Carlos, 2026-09-27): maneuver trace log. Records every
  // user-driven maneuver event posted by the visor (aproado_pick,
  // empopado_pick, tack_tap, mode_change, target_put, engage,
  // disengage, nudge) with pypilot state right before + a snapshot
  // 300 ms later, so we can see whether the AP actually obeyed the
  // command. Off by default â€” only enable during sea trial forensics.
  maneuverTraceEnabled?: boolean;
  // Rev164 (Carlos): auto-select a pypilot profile per wind band.
  // Off by default (opt-in). Bins hard-coded to <8 kn / 8-16 / >16 kn
  // for now - the wind numbers below reflect typical wind-response
  // damping bands and are safe on most cruising boats. Requires engaged
  // navigation and a valid tws source; will not touch the profile at
  // the dock.
  autoProfileEnabled?: boolean;
  autoProfileLight?: string;    // profile name for TWS < 8 kn
  autoProfileMedium?: string;   // profile name for TWS 8-16 kn
  autoProfileHeavy?: string;    // profile name for TWS > 16 kn
  // Rev282: roll feed-forward. Off by default. When > 0 the plugin
  // computes a small pre-emptive shift of the commanded heading based
  // on the dynamic component of the boat's roll. Only active downwind
  // (|TWA| > rollFfTwaGateDeg). Output is currently PUBLISHED only,
  // not applied to the AP - a later Rev flips the switch after sea
  // trial.
  rollFfGain?: number;
  rollFfTauSec?: number;
  rollFfTwaGateDeg?: number;
  // Rev298 (H4): leeway estimator. When leewayAdjustment > 0 the
  // plugin publishes `performance.leeway` derived from the classical
  // heel-over-speedÂ² formula drift_deg = adj * heel_deg / bsp_kn^2. Opt-in;
  // when disabled we do NOT overwrite whatever signalk-derived-data
  // (or any other plugin) is already emitting on that path.
  leewayAdjustment?: number;
  // Rev299 (H2): failsafe boat speed in knots. When BSP and SOG are
  // both missing (speedo unplugged AND GPS fix lost), the plugin
  // pretends BSP is this many knots so downstream calculations
  // (leeway, KPIs, any future wind-compensation) keep producing
  // plausible numbers instead of going null. 0 = disabled.
  failSafeBspKn?: number;
  // Rev299 (I2): post-tack catch-up offset. Peak in degrees applied
  // immediately after a tack completes, decayed exponentially with
  // tackCatchupTauSec. 0 = disabled (nothing published). PUBLISHES
  // only; not applied to the pilot yet, same gating pattern as
  // Roll FF pending sea trial validation.
  tackCatchupDeg?: number;
  tackCatchupTauSec?: number;
  // Rev286 (B2): profile advisor. Watches window1m KPIs and emits a
  // notification when the sailor should consider a profile change.
  // Never applies anything. On by default; can be silenced from the
  // Smart Pilot card.
  profileAdvisorEnabled?: boolean;
  profileAdvisorRmsHighDeg?: number;
  profileAdvisorRmsLowDeg?: number;
  profileAdvisorSustainSec?: number;
  // Rev289 (B5): per-profile tags {condition, notes}. Persistent map,
  // keyed by pypilot profile name. Visor renders it as chips; future
  // auto-profile-by-condition may read from it.
  profileMetadata?: ProfileMetadata;
  /** Rev569: per-profile history (created, parent, version). */
  profileLineage?: ProfileLineage;
  // Rev290 (E2/E3): per-install alarm thresholds. Overrides the
  // module-level RULE_* defaults in alarms.ts. Undefined fields fall
  // back to the defaults.
  alarmLowVoltageV?: number;
  alarmServoTempC?: number;
  alarmServoMotorTempC?: number;
  // Rev299 (I1): attitude safety envelope thresholds. Overrides the
  // module-level RULE_ATTITUDE_* defaults.
  alarmAttitudeHeelDeg?: number;
  alarmAttitudePitchDeg?: number;
  // Rev299 (2026-09-24): per-rule enable list for the AlarmEngine.
  // Semantics:
  //   - undefined  â†’ legacy: every rule keeps its defaultEnabled=true
  //                  (Tunatunes and other pre-Rev299 installs).
  //   - []         â†’ fresh install: NO rule fires. This is the schema
  //                  default so a new user in OpenPlotter never sees
  //                  a random alarm without opting in.
  //   - [ids...]   â†’ only the listed rule ids are active. All others
  //                  are silently skipped by the engine.
  // Rule ids match the `id` fields in DEFAULT_RULES (alarms.ts) â€”
  // "heading-deviation", "unable-to-steer", "servo-overcurrent", etc.
  alarmsEnabled?: string[];
  /** Rev658: rule ids that existed when alarmsEnabled was last saved. */
  alarmsKnown?: string[];
  // Rev342 (Carlos, 2026-09-28): per-rule severity override. Absent
  // keys keep the RuleDef's default severity. Applied on plugin start.
  alarmSeverityOverrides?: Record<string, "info" | "warn" | "alarm">;
  // Rev292 (Carlos, navigating): sustain window before the pypilot-
  // disconnected banner fires. Was hardcoded at 1 s (too eager in a
  // marine SIM/4G environment). Default 15 s; sailors on a stable LAN
  // can shorten it, sailors on lossy 4G can extend it.
  alarmPypilotDiscSec?: number;
  // Rev766 (Carlos): the default profile of each pypilot mode.
  modeProfiles?: Record<string, string>;
  // Rev748: light wind in a wind mode - threshold (kn) and what to do.
  lightWindKn?: number;
  lightWindAction?: "warn" | "compass";
  // Rev291 (F1): NAV mode target source preference. "auto" (default)
  // uses steerTo when the plotter provides it, bearingTrue otherwise.
  // Currently READ-ONLY: the plugin exposes the computed target under
  // /nav/apb-preview but does NOT push it to pypilot yet â€” pypilot's
  // own nav mode still runs the show. A future Rev may switch to
  // plugin-side NAV once we can validate at sea.
  apbSource?: "auto" | "steerTo" | "bearing";
  /** Rev669 (Carlos 2026-11-09): when NAV counts a waypoint as reached -
   *  inside the arrival circle or past its perpendicular (first of the two),
   *  or only past the perpendicular (abeam of the point: no corner cut). */
  navAdvanceOn?: "circle-or-perpendicular" | "perpendicular";
  // Rev865 (Carlos 2026-12-07): close-hauled helpers (src/close-hauled.ts).
  tackExitEnabled?: boolean;
  tackExitMode?: "auto" | "manual";
  /** Rev874: virtual tack lead through the bow, degrees (0 = off). */
  tackLeadDeg?: number;
  /** Rev905: soft start of a virtual tack from close-hauled (src/vt-soft-start.ts). */
  tackSoftStart?: boolean;
  /** Rev906: main GPS provider ("maiana"); its null position/SOG/COG are
   *  dropped so the backup GPS takes over (src/gnss-null-filter.ts). "" = off. */
  gnssMainProvider?: string;
  /** Rev880 (P1): how far a virtual tack turns in compass mode. Since
   *  Rev890 always by the true wind (src/vt-true-turn.ts), with the apparent
   *  wind only as the automatic fallback; kept so tack configs stay comparable. */
  tackTurnWind?: "apparent" | "true";
  tackExitAwaDeg?: number;
  tackExitRecoverPct?: number;
  antiHeaderMode?: "off" | "shadow" | "active";
  antiHeaderCriticalDeg?: number;
  antiHeaderKickDeg?: number;
  // Rev167 (Carlos): gust *strategy*, not just a warning. Was Rev165
  // gustDetectorEnabled; now the user picks what to do when a gust
  // lands:
  //   "off"          - do nothing
  //   "warn"         - fire an advisory notification (Rev165 behaviour)
  //   ("freeze-target" removed in Rev531: in wind modes pypilot never
  //    moves the target by itself, so re-writing it every second only
  //    undid the sailor's own changes, tacks and mode changes - see
  //    docs/_audit_full_code_2026-10-20.md C1. Old configs read as "warn".)
  //   "boost-D"      - temporarily raise D by +20% for GUST_BOOST_SEC
  //                    to damp the rudder response.
  //   "temp-heavy"   - swap to the "heavy" profile of autoProfile*
  //                    for GUST_HEAVY_SEC, then restore.
  gustStrategy?: "off" | "warn" | "boost-D" | "temp-heavy";
  // Rev166: auto-disengage safety. When RMS > 30 deg sustained 10 s AND
  // duty > 0.90, cut the AP. Opt-in - defaults OFF until validated at sea.
  autoDisengageOnLostAuthority?: boolean;
  // Rev508 (Carlos sea trial 2026-10-18): stuck-pilot recovery cycle
  // (AP off -> on clears pypilot's false end stop). Opt-in.
  steerRecoveryEnabled?: boolean;
  // Rev518 (Carlos 2026-10-19): pseudo-mode AUTOWIND - apparent below
  // the threshold, true wind above, one profile for each side.
  autowindEnabled?: boolean;
  autowindProfileApparent?: string;
  autowindProfileTrue?: string;
  autowindThresholdDeg?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
// Rev766: modes that can carry a default profile (pypilot's own modes; the
// visor's pseudo-modes manage their own profile).
const MODE_PROFILE_MODES = ["compass", "gps", "wind", "true wind", "nav"];
function _cleanModeProfiles(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const m of MODE_PROFILE_MODES) {
    const v = (raw as any)[m];
    if (typeof v === "string" && v.trim()) out[m] = v.trim().slice(0, 80);
  }
  return out;
}

module.exports = function (app: any) {
  let client: PilotLink | null = null;
  let apProvider: AutopilotProvider | null = null;
  // Rev924 (GitHub #11): last error from registerAutopilotProvider, for the Autopilot check.
  let _apRegisterError: string | null = null;
  let props: PluginProps = { host: "", port: 80 };
  let lastCatalog: PypilotCatalog = {};
  let lastPingLatencyMs: number | null = null;
  let publishedSkPaths: Set<string> = new Set();
  let metaSent: Set<string> = new Set();
  let putHandlersRegistered: Set<string> = new Set();
  let lastConnectAt: number | null = null;
  let lastDisconnectReason: string | null = null;
  let deltaSentCount = 0;
  // Rev93: telemetry historian for the Chart tab + Rev95 KPIs.
  let historian: Historian | null = null;
  // Rev748 (Carlos: a 2 h chart): one sample every 10 s for 2 h, memory
  // only, so the 1 Hz historian (saved to disk) stays its size.
  let historianLong: Historian | null = null;
  let _histLongTs = 0;
  const HIST_LONG_PERIOD_MS = 10_000;
  // Rev95: KPI computer + its SK-paths publisher interval.
  let kpis: KPIComputer | null = null;
  let kpiPublishTimer: NodeJS.Timeout | null = null;
  let kpiMetaSent = false;
  // Rev554: diagnostic paths (KPIs, servo health, roll FF, tack
  // catch-up, leeway) go out only when changed, plus a 30 s heartbeat.
  const diagFilter = new ChangeFilter();
  // Rev97: Sensor Quality monitor. Reads freshness / Hz / jitter per
  // watched SK path from the same sampler tick as the historian.
  let sensorQuality: SensorQualityMonitor | null = null;
  // Rev906: a main GPS without a fix gives way to the backup GPS.
  const gnssNull = makeGnssNullFilter(() => props?.gnssMainProvider || "", () => app.selfContext || "vessels.self");
  let gnssNullUnregister: (() => void) | null = null;
  // Rev99: Servo Health monitor. Learns a baseline current from the
  // first ~5-10 min of engaged navigation and grades subsequent draws.
  let servoHealth: ServoHealthMonitor | null = null;
  let servoHealthMetaSent = false;
  // Rev158: periodic snapshot of the baseline learn state.
  let servoHealthPersistTimer: NodeJS.Timeout | null = null;
  // Rev498: shared visor prefs (AIS mode / voice / harbour auto / gust
  // ghost / AIS silenced MMSIs) — backend is the single source of truth
  // so every device agrees. Created lazily: the router can be hit
  // before start(). The 1 Hz timer feeds own SOG to the harbour machine.
  let visorPrefs: VisorPrefs | null = null;
  let visorPrefsTimer: NodeJS.Timeout | null = null;
  // Rev618: historian on disk across restarts.
  let historianSaveTimer: NodeJS.Timeout | null = null;
  const historianFile = (): string => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require("path");
    return p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "historian.json");
  };
  const saveHistorian = (): void => {
    if (!historian) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require("fs");
      const file = historianFile();
      // 5 decimals is plenty for radians, m/s, A and V; keeps the file small.
      const json = JSON.stringify(historian.dump(), (_k, v) =>
        (typeof v === "number" && !Number.isInteger(v)) ? Math.round(v * 1e5) / 1e5 : v);
      fs.writeFileSync(file + ".tmp", json);
      fs.renameSync(file + ".tmp", file);
    } catch (e: any) { app.debug?.(`[historian] save failed: ${e?.message || e}`); }
  };
  // Rev612: harbour zones (regions with zoneType "harbour"), re-read every minute.
  let harbourZonesTimer: NodeJS.Timeout | null = null;
  let harbourPolygons: Polygon[] = [];
  let harbourZonesGen = 0;
  const getVisorPrefs = (): VisorPrefs => {
    if (!visorPrefs) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const p = require("path");
      visorPrefs = new VisorPrefs(p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "visor-prefs.json"));
    }
    return visorPrefs;
  };
  // Rev522: named rose display presets (lazy, same data dir).
  // Rev876: the change log of the tack settings (src/tack-tuning.ts).
  let tuningLogStore: TuningLog | null = null;
  function _tuningLog(): TuningLog {
    if (!tuningLogStore) {
      const p = require("path");
      tuningLogStore = new TuningLog(p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "tack-tuning-changes.jsonl"));
    }
    return tuningLogStore;
  }
  // Rev872: the tack history, kept by the plugin (src/tack-log.ts).
  let tackLogStore: TackLog | null = null;
  function _tackLog(): TackLog {
    if (!tackLogStore) {
      const p = require("path");
      tackLogStore = new TackLog(p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "tack-log.jsonl"));
    }
    return tackLogStore;
  }
  let displayPresets: DisplayPresets | null = null;
  const getDisplayPresets = (): DisplayPresets => {
    if (!displayPresets) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const p = require("path");
      displayPresets = new DisplayPresets(p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "display-presets.json"));
    }
    return displayPresets;
  };
  // Rev164 (Carlos): supervisor state that watches TWS averaged over the
  // last 60 s and switches the pypilot profile when the wind band has
  // been stable for BAND_STABLE_MS. Kept off the historian tick to
  // avoid entangling the KPI loop.
  const AUTO_PROFILE_BAND_STABLE_MS = 90 * 1000;
  const AUTO_PROFILE_WIND_AVG_MS    = 60 * 1000;
  const AUTO_PROFILE_TWS_MED_KN     = 8;    // < 8 kn = light
  const AUTO_PROFILE_TWS_HEAVY_KN   = 16;   // > 16 kn = heavy
  type AutoProfileBand = "light" | "medium" | "heavy" | null;
  let _autoProfileCurrentBand: AutoProfileBand = null;
  let _autoProfilePendingBand: AutoProfileBand = null;
  let _autoProfilePendingSince: number | null = null;
  let _autoProfileLastSwitchTs: number | null = null;
  let _autoProfileLastReason: string | null = null;
  // Rev167: gust supervisor. Rolling ring of AWS samples with timestamps.
  const GUST_WINDOW_MS    = 5000;     // look-back for rate-of-change
  const GUST_MIN_JUMP_KN  = 5;        // AWS jump >= 5 kn = "gust"
  // Rev283: second signal to confirm a real gust vs a sensor spike.
  // If heel data is available on both the min-AWS and max-AWS ends of
  // the window, require the heel to have changed at least this many
  // degrees during the same interval. Without heel data the check
  // fails open (legacy Rev167 behaviour).
  const GUST_HEEL_CONFIRM_DEG = 2;
  const GUST_COOLDOWN_MS  = 60_000;   // do not re-alert / re-strategy for 60 s
  const GUST_BOOST_SEC    = 20;       // damp D for 20 s after detection
  const GUST_HEAVY_SEC    = 30;       // temp heavy profile for 30 s
  const _gustAwsBuffer: Array<{ ts: number; ktts: number; heelRad: number | null }> = [];
  let _gustLastAlertTs = 0;
  // Rev283: last suppressed-by-heel event for observability.
  let _gustLastSuppressedTs: number | null = null;
  let _gustLastSuppressReason: string | null = null;
  // "boost-D" bookkeeping: original D per pilot so we can restore.
  let _gustBoostUntilMs: number | null = null;
  let _gustBoostRestoreGain: { pilot: string; key: "D"; value: number; boosted?: number; profile?: string | null } | null = null;
  // Rev577 (GPT audit A01/A02): D restorations after a boost-D gust,
  // done only on the profile that was boosted and only reported once
  // pypilot shows the restored value. Kept while that profile is not
  // active (it is restored when it comes back) and retried every 5 s if a
  // write is refused.
  let _gustPendingRestores: GustRestore[] = [];
  // Same for the temp-heavy profile switch-back.
  let _gustHeavyPending: HeavyRestore | null = null;
  // "temp-heavy" bookkeeping: original profile so we can restore.
  let _gustHeavyUntilMs: number | null = null;
  let _gustHeavyRestoreProfile: string | null = null;
  // Rev166: authority-lost auto-disengage. Track how long we have been
  // in the "cannot steer" condition so the disengage fires exactly at
  // 10 s of sustained loss, not on a single spike.
  const AUTHORITY_LOST_SUSTAIN_MS   = 10_000;
  const AUTHORITY_LOST_RMS_DEG      = 30;
  const AUTHORITY_LOST_DUTY_MIN     = 0.90;
  const AUTHORITY_LOST_COOLDOWN_MS  = 60_000;   // after auto-disengage, block re-arm 60 s
  let _authorityLostSinceMs: number | null = null;
  let _authorityLastAutoDisengageTs: number | null = null;
  // Rev508: stuck-pilot watch + recovery cycle bookkeeping.
  let steerWatch = new SteerWatch();
  let _steerRecoveryInFlight = false;
  let _steerRecoveryTotal = 0;
  let _steerRecoveryLastTs: number | null = null;
  let _steerRecoveryLastResult: string | null = null;
  // Rev518: AUTOWIND state.
  let autowind = new AutowindDecider();
  let _autowindLastSwitchTs: number | null = null;
  let _autowindLastReason: string | null = null;
  let _autowindOffFamilySince: number | null = null;
  // Rev630 (AUTOWIND audit 2026-11-05).
  let _autowindOp = 0;                              // bumped by every apply and by "off"
  let _autowindInFlight = 0;                        // mode switches waiting on pypilot
  let _autowindBlockedReason: string | null = null;
  let _autowindLastError: string | null = null;
  // Rev633 (GPT re-audit 2026-11-06): mode switch confirmed by pypilot's
  // echo within this time; a profile it did not take is retried.
  const AUTOWIND_CONFIRM_MS = 3000;
  const AUTOWIND_PROFILE_RETRY_MS = 10_000;
  const AUTOWIND_PROFILE_TRIES = 5;
  let _autowindProfilePending: { sub: WindSubMode; op: number; was: string; tries: number; nextMs: number } | null = null;
  // Rev176 (Carlos): debounce the raw `engaged` flag so a rebound
  // caused by a competing client (pypilot_web on another device, a KIP
  // widget cycling, socket races) does not open+close a JSONL every 5 s.
  // Only accept a new stable state once it has held for ENGAGED_DEBOUNCE_MS.
  // Also count how many rebounds we filter so the status endpoint can
  // surface it - handy for spotting a rogue client from the diagnostics
  // page.
  const ENGAGED_DEBOUNCE_MS = 8_000;
  let _engagedRaw: boolean | null = null;      // last raw value we saw
  let _engagedRawSince: number = 0;             // when that raw flipped
  let _engagedStable: boolean = false;           // debounced value (what session recorder sees)
  let _engagedBouncesFiltered: number = 0;      // running counter
  let _engagedLastFilteredMs: number = 0;
  let _engagedLastFilteredDetails: string | null = null;
  // Rev100: Alarm engine + pypilot disconnect timestamp used by the
  // pypilot-disconnected rule.
  let alarms: AlarmEngine | null = null;
  // Rev742 (Carlos 2026-11-22): a planned stop of pypilot (the card copy
  // stops it on purpose) is not a failure. While it lasts: ONE visual
  // notification for the whole boat ("backup in progress, back soon"), the
  // visor shows it instead of the red "not reachable" box, and the alarm
  // engine holds still. It expires by itself (untilMs), so a copy that
  // hangs never hides a real problem for long. signalk-mareas-ihm reads the
  // same path and holds its IMU-stale warning.
  let _maintenance: { reason: string; sinceMs: number; untilMs: number } | null = null;
  let _lastImuTs = 0;   // Rev745: last new IMU heading from pypilot
  const MAINT_PATH = "notifications.autopilot.maintenance";
  const _maintActive = (): boolean => !!(_maintenance && Date.now() < _maintenance.untilMs);
  const _publishMaint = (on: boolean): void => {
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [{
          path: MAINT_PATH,
          value: on
            ? { state: "alert", method: ["visual"], message: "Backup in progress: the autopilot is not available right now. It comes back as soon as the backup ends." }
            : { state: "normal", method: [], message: "Autopilot back" },
        }] }],
      });
    } catch { /* silent */ }
  };
  const _setMaintenance = (reason: string, maxMs: number): void => {
    _maintenance = { reason, sinceMs: Date.now(), untilMs: Date.now() + maxMs };
    _publishMaint(true);
  };
  const _clearMaintenance = (): void => {
    if (!_maintenance) return;
    _maintenance = null;
    _publishMaint(false);
  };
  /** Rev745 (GPT): the notice goes only when pypilot answers again AND new
   *  IMU headings arrive - never by time alone. If that does not happen in
   *  3 minutes, a clear "autopilot not verified" warning replaces it and the
   *  alarms count again. */
  const _endMaintenanceWhenBack = (sinceMs: number): void => {
    const t0 = Date.now();
    const tick = () => {
      if (!_maintenance) return;
      if (client?.healthy && _lastImuTs > sinceMs) { _clearMaintenance(); return; }
      if (Date.now() - t0 > 180_000) {
        _maintenance = null;
        try {
          app.handleMessage(PLUGIN_ID, { context: "vessels." + app.selfId, updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [{
            path: MAINT_PATH, value: { state: "warn", method: ["visual", "sound"], message: "The autopilot did not come back after the backup: check it before using it." },
          }] }] });
        } catch { /* silent */ }
        return;
      }
      setTimeout(tick, 2000);
    };
    setTimeout(tick, 2000);
  };
  let disconnectedSinceMs: number | null = null;
  let lastEngagedMs: number | null = null;   // Rev710: pypilot-disconnected only if engaged
  // Rev103: Doctor engine (holds one active diagnostic session at a time).
  let doctor: DoctorEngine | null = null;
  // Rev281: correction episode detector. Watches headingCmd for step
  // changes and reports classic step-response metrics (rise / overshoot
  // / settling / SSE) per correction. Consumed by the Chart tab as a
  // quality-band gauge and by the Doctor as ground truth for tuning
  // advice.
  let episodes: EpisodeDetector | null = null;
  // Rev282: roll feed-forward computer. Idle unless props.rollFfGain > 0.
  // Currently PUBLISHES its output only, does not apply it to the AP.
  let rollFf: RollFeedForward | null = null;
  let _lastRollFfDeltaRad = 0;
  // Rev298 (H4): leeway estimator. Idle unless props.leewayAdjustment > 0.
  // Publishes `performance.leeway` on each historian tick.
  let leewayEst: LeewayEstimator | null = null;
  let _lastLeewayRad: number | null = null;
  // Rev299 (H2): failsafe BSP resolver. Feeds a plausible boat speed
  // into leeway and any future speed-dependent derivation when both
  // BSP and SOG are missing. `_lastBspSource` is exposed via
  // /api/diagnostic so operators know when they are looking at a
  // failsafe-derived value.
  let bspResolver: FailsafeBspResolver | null = null;
  let _lastBspSource: BspSource = "none";
  // Rev299 (I2): tack catch-up. `_tackStatePrev` and `_tackDirection`
  // let observeTackTransition tell "just finished a tack" from any
  // other state change of ap.tack.state.
  let tackCatchup: TackCatchup | null = null;
  let _lastTackCatchupRad = 0;
  let _tackStatePrev: string | null = null;
  let _tackDirection: TackDirection | null = null;
  // Rev283: persistent servo error log. Writes JSONL to dataDir on
  // every offâ†’on transition of a servo-* alarm rule and remembers the
  // 30 s pre-fault window from the historian.
  let servoErrorLog: ServoErrorLog | null = null;
  // Rev286 (B2): profile advisor + last-published state for the SK
  // notification path. Idempotent publish: only sends a delta when
  // the state changes to avoid flooding subscribers.
  let profileAdvisor: ProfileAdvisor | null = null;
  let _profileAdvisorLastPubKind: string | null = null; // "normal" | AdvisoryKind
  let _profileAdvisorMetaSent = false;
  // Rev296 (Carlos, navigating - bug D): audit trail of every profile
  // change with source attribution. Every plugin-initiated set() marks
  // a planned write; the pypilot 'profile' delta hook correlates and
  // credits the source, or records "external" for changes we did not
  // initiate.
  const profileChangeLog = new ProfileChangeLog();
  // Rev568: same for gains, so each recorded session lists who changed
  // which gain and why.
  const gainChangeLog = new GainChangeLog();
  // Rev577 (GPT audit B04): profile switches seen, for the Doctor's
  // "did the setup change during the session" check.
  let _profileChangeCount = 0;
  let _lastProfileChangeTs: number | null = null;

  // Rev569: profile history. pypilot reports the new name in `profiles`
  // and the switch in `profile` in either order, so a creation is
  // resolved LINEAGE_SETTLE_MS later from the profile change log: the
  // switch TO the new name says which profile it was copied from and who
  // asked for it.
  const LINEAGE_SETTLE_MS = 2500;
  function _lineageSave(): void {
    try { app.savePluginOptions?.(props, () => { /* silent */ }); } catch { /* silent */ }
  }
  function _lineageCreated(name: string): void {
    const store: ProfileLineage = props.profileLineage ?? {};
    if (store[name]) return;
    const now = Date.now();
    const sw = profileChangeLog.entries().slice().reverse()
      .find((e) => e.to === name && now - e.ts <= LINEAGE_SETTLE_MS + 10_000);
    let origin: LineageOrigin = "external";
    if (sw) {
      if (sw.source === "doctor") origin = "doctor";
      else if (sw.source === "user") {
        const m = /^origin:(new|tune|import|rename)$/.exec(sw.reason || "");
        origin = m ? (m[1] === "rename" ? "user" : m[1] as LineageOrigin) : "user";
      }
    }
    recordCreation(store, name, sw?.from ?? null, origin, sw?.ts ?? now);
    props.profileLineage = store;
    _lineageSave();
  }
  function _lineageRemoved(name: string): void {
    const store: ProfileLineage = props.profileLineage ?? {};
    renameIfPending(store, name, Date.now());
    props.profileLineage = store;
    _lineageSave();
  }
  // Rev143 (Carlos): navigation session recorder. Persists engaged
  // sessions labelled by conditions to disk so I (Claude) can analyse
  // them offline and inject boat-specific tuning heuristics in a
  // future Rev. See src/session-recorder.ts.
  let sessionRecorder: SessionRecorder | null = null;
  // Rev570: navigation database, one row per 90 s engaged window.
  let navDb: NavDb | null = null;
  // Rev571: gain watchdog guard (auto-Doctor phase 4). Idle until a
  // gain trial begins; starts the separate watchdog process only then.
  let gainGuard: GainGuard | null = null;
  /** Why there's no gain guard, for the visor; null when there is one. */
  let gainGuardOff: string | null = null;
  // Rev572: shadow mode (auto-Doctor phase 5).
  let shadowTuner: ShadowTuner | null = null;
  // Rev578 (GPT audit B01): end a gain trial only once pypilot shows the
  // original profile again. If it does not within 5 s, stop renewing the
  // lease instead, so the watchdog takes over and restores it.
  // Rev580 (GPT re-audit R03): `onlyIfActive` = automatic end: switch
  // back only if that (test) profile is still active, otherwise the
  // sailor chose and the trial just closes. An explicit end by the user
  // switches back regardless. `id` = which trial.
  async function _gainTrialFinish(restore: string, reason: string, opts: { id?: string; onlyIfActive?: string } = {}): Promise<boolean> {
    if (!gainGuard || !client) return false;
    if (opts.onlyIfActive != null && client.getValues()["profile"] !== opts.onlyIfActive) {
      gainGuard.end(opts.id);
      return true;
    }
    try { profileChangeLog.markPlannedWrite(restore, "user", reason); } catch { /* silent */ }
    const sent = client.set("profile", restore);
    const t0 = Date.now();
    while (sent && Date.now() - t0 < 5000) {
      if (client.getValues()["profile"] === restore) { gainGuard.end(opts.id); return true; }
      await new Promise((r) => setTimeout(r, 100));
    }
    gainGuard.stop();
    return false;
  }
  // Rev574: nav-db steadiness and gust inputs.
  let _navDbEngagedSince: number | null = null;
  let _lastGustDetectTs: number | null = null;
  // Rev178 (Carlos): trip recorder. Fires on autostate transitions
  // (moored <-> underway/sailing/anchored...) instead of on AP engage,
  // so it also covers motor legs and tender rides. Independent of the
  // session recorder.
  let tripRecorder: TripRecorder | null = null;
  // Rev727: the last decisions of the access approval and the heading
  // fallback, for the diagnostic report (and the server log as before).
  const diagRing = new DiagRing(300);
  const _diagLog = (tag: string, msg: string): void => {
    diagRing.add(tag, msg);
    // eslint-disable-next-line no-console
    console.log(`[${tag}] ${msg}`);
  };
  // Rev659: pypilot Signal K access - see pypilot-sk-access.ts.
  let pypilotAccessTimer: NodeJS.Timeout | null = null;
  // Rev665: set by registerWithRouter (it owns the SSH helper), called when
  // pypilot (re)connects - see tinypilot-clock.ts.
  let _onPypilotConnect: (() => void) | null = null;
  let pypilotTidyTimer: NodeJS.Timeout | null = null;
  let _tinypilotIps: { host: string; ips: string[]; ts: number } = { host: "", ips: [], ts: 0 };
  const _skSecurity = (): { strategy: any; getCfg: (a: any) => any; saveCfg: (a: any, d: any, cb: (e: any) => void) => void } | null => {
    const strategy = (app as any).securityStrategy;
    if (!strategy || typeof strategy.setAccessRequestStatus !== "function" || typeof strategy.getAccessRequestsResponse !== "function") return null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require("path");
      const main = require.main ? path.dirname(require.main.filename) : "";
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const sec = require(path.join(main, "..", "dist", "security.js"));
      if (typeof sec.getSecurityConfig !== "function" || typeof sec.saveSecurityConfig !== "function") return null;
      return { strategy, getCfg: (a: any) => sec.getSecurityConfig(a), saveCfg: (a: any, d: any, cb: (e: any) => void) => sec.saveSecurityConfig(a, d, cb) };
    } catch { return null; }
  };
  const _refreshTinypilotIps = (): void => {
    const host = String(props.host || "").trim();
    if (!host) { _tinypilotIps = { host: "", ips: [], ts: Date.now() }; return; }
    // Rev695 (GitHub #6): pypilot on this same machine asks from the
    // loopback or one of our own addresses.
    const ownAddrs = (): string[] => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const nets = require("os").networkInterfaces() as Record<string, { address: string }[] | undefined>;
        return Object.values(nets).flatMap((l) => (l || []).map((n) => n.address));
      } catch { return []; }
    };
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) { _tinypilotIps = { host, ips: withLocalAliases([host], ownAddrs()), ts: Date.now() }; return; }
    if (_tinypilotIps.host === host && Date.now() - _tinypilotIps.ts < 60_000) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("dns").lookup(host, { all: true, family: 4 }, (err: any, addrs: { address: string }[]) => {
      _tinypilotIps = { host, ips: err ? [] : withLocalAliases(addrs.map((x) => x.address), ownAddrs()), ts: Date.now() };
    });
  };
  // Rev707: pypilot on this Signal K machine (OpenPlotter) instead of a
  // TinyPilot - no "reboot Pi" or SD image of the server from here.
  const _pypilotIsLocal = (): boolean => {
    _refreshTinypilotIps();
    const host = String(props.host || "").trim();
    return isLocalPypilotHost(host, _tinypilotIps.host === host ? _tinypilotIps.ips : []);
  };
  const _sshUser = (): string => props.sshUser || defaultSshUser(_pypilotIsLocal());
  /** How the plugin reaches pypilot, for status lines. */
  const _linkLabel = (): string =>
    props.connection === "nmea2000" ? "pypilot on NMEA 2000" : `${props.host}:${props.port}`;
  /** Why the SSH tools can't reach pypilot's machine, or null. Over NMEA 2000
   *  pypilot's address is only needed for them, so it may well be empty. */
  const _sshUnavailable = (): string | null => {
    if (!props.host) return "pypilot's address isn't set: the SSH tools need it (Setup > Connection)";
    if (!props.sshPassword) return "SSH password not set";
    return null;
  };
  // Rev734: remember the TinyPilot's SSH host key (records, never blocks).
  const _hostKeys = new HostKeyMemory(require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "tinypilot-hostkey.json"));
  const _hostVerifier = (h: string) => (key: Buffer): boolean => {
    try { if (h && h === props.host && _hostKeys.observe(key) === "changed") app.debug(`[ssh] the TinyPilot's host key changed (${props.host})`); } catch { /* never blocks */ }
    return true;
  };
  /** Keep the newest pypilot device read/write and remove the rest. */
  const _tidyPypilotDevices = (): void => {
    const sec = _skSecurity();
    if (!sec || props.pypilotAutoApprove === false) return;
    try {
      const cfg = sec.getCfg(app);
      const plan = pypilotDevicePlan(((cfg && cfg.devices) || []) as DeviceEntry[]);
      if (!plan.keep || (!plan.makeReadWrite && !plan.remove.length)) return;
      if (plan.makeReadWrite) sec.strategy.updateDevice(cfg, plan.keep, { permissions: "readwrite" }, () => { /* in place */ });
      for (const id of plan.remove) sec.strategy.deleteDevice(cfg, id, () => { /* in place */ });
      sec.saveCfg(app, cfg, (e) => {
        if (e) _diagLog("pypilot-access", `could not save the device tidy-up: ${e?.message || e}`);
        else _diagLog("pypilot-access", `kept ${plan.keep}${plan.makeReadWrite ? " (now read/write)" : ""}, removed ${plan.remove.length} old pypilot device(s)`);
      });
    } catch (e: any) {
      _diagLog("pypilot-access", `tidy-up not possible: ${e?.message || e}`);
    }
  };
  /** Approve pending pypilot requests from the TinyPilot, read/write. */
  const _approvePypilotAccess = (): void => {
    if (props.pypilotAutoApprove === false) return;
    const sec = _skSecurity();
    if (!sec) return;
    _refreshTinypilotIps();
    let pending: PendingRequest[] = [];
    try { pending = (sec.strategy.getAccessRequestsResponse() || []) as PendingRequest[]; } catch { return; }
    for (const r of requestsToApprove(pending, _tinypilotIps.ips)) {
      const id = String(r.accessIdentifier);
      try {
        sec.strategy.setAccessRequestStatus(sec.getCfg(app), id, "approved", { permissions: "readwrite" }, (err: any, cfg: any) => {
          if (err || !cfg) {
            _diagLog("pypilot-access", `could not approve ${id}: ${err?.message || err}`);
            return;
          }
          sec.saveCfg(app, cfg, (e) => {
            _diagLog("pypilot-access", e ? `approved ${id} but could not save: ${e?.message || e}` : `approved ${id} (read/write, from ${r.ip})`);
            if (!e) setTimeout(_tidyPypilotDevices, 2000);
          });
        });
      } catch (e: any) {
        _diagLog("pypilot-access", `approve failed: ${e?.message || e}`);
      }
    }
  };
  /** Rev727: why pypilot can or cannot write to Signal K (report + check). */
  const _pypilotAccessReport = (): AccessReport => {
    const strategy = (app as any).securityStrategy;
    const securityOn = !!strategy && !(typeof strategy.isDummy === "function" && strategy.isDummy());
    const sec = _skSecurity();
    _refreshTinypilotIps();
    let devices: DeviceEntry[] = [];
    let pending: PendingRequest[] = [];
    if (sec) {
      try { devices = ((sec.getCfg(app) || {}).devices || []) as DeviceEntry[]; } catch { /* none */ }
      try { pending = (sec.strategy.getAccessRequestsResponse() || []) as PendingRequest[]; } catch { /* none */ }
    }
    const uid = client?.getValues()?.["signalk.uid"];
    return accessReport({
      securityOn,
      canControl: !!sec,
      autoApprove: props.pypilotAutoApprove !== false,
      pypilotUid: typeof uid === "string" && uid !== "pypilot" ? uid : null,
      devices,
      pending,
      hostIps: _tinypilotIps.ips,
    });
  };
  // Rev653 (Carlos 2026-11-07): admin PIN of the Technical Setup group.
  let adminPin: AdminPin | null = null;
  const _adminPinOf = (): AdminPin => {
    if (!adminPin) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      adminPin = new AdminPin(require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "admin-pin.json"));
    }
    return adminPin;
  };
  /** Rev813 (Carlos 2026-11-30): the boat's PIN layer, the same system as
   *  signalk-mareas-ihm (boat-pin.ts, identical in both repos) and the same
   *  PIN list (<signalk>/plugin-config-data/boat-pins.json). What is ours:
   *  whether this plugin asks for the PIN, and its sessions (cookie
   *  pnu_pin_session), kept in pin-local.json. The old admin PIN becomes the
   *  master the first time it is typed, and the layer starts as it was. */
  let boatPin: BoatPin | null = null;
  let boatPinReady: Promise<void> = Promise.resolve();
  const _pinLocalFile = (): string => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "pin-local.json");
  const _pinLocalRead = (): any => { try { return JSON.parse(require("fs").readFileSync(_pinLocalFile(), "utf8")) || {}; } catch { return {}; } };
  const _pinLocalWrite = (patch: Record<string, unknown>): void => {
    try {
      const fs = require("fs");
      const cur = _pinLocalRead();
      const tmp = `${_pinLocalFile()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ ...cur, ...patch }), { mode: 0o600 });
      fs.renameSync(tmp, _pinLocalFile());
    } catch { /* non-fatal */ }
  };
  const _skWriteAllowed = (req: any): boolean => {
    const strategy = (app as any).securityStrategy;
    const securityOn = !!strategy && !(typeof strategy.isDummy === "function" && strategy.isDummy());
    if (!securityOn) return true;
    const perm = req?.skPrincipal?.permissions;
    return req?.skIsAuthenticated === true && (perm === "admin" || perm === "readwrite");
  };
  const _boatPinOf = (): BoatPin => {
    if (!boatPin) {
      boatPin = new BoatPin({
        pinsFile: boatPinsFile(app.getDataDirPath ? app.getDataDirPath() : "."),
        cookieName: "pnu_pin_session",
        cookiePath: `/plugins/${PLUGIN_ID}`,
        loadSessions: () => _pinLocalRead().sessions ?? null,
        saveSessions: (d) => _pinLocalWrite({ sessions: d }),
        loadLayer: () => {
          const l = _pinLocalRead();
          return typeof l.layer === "boolean" ? l.layer : _adminPinOf().isOn();
        },
        saveLayer: (on) => _pinLocalWrite({ layer: on }),
        skWriteAllowed: _skWriteAllowed,
        legacyPinMatches: (pin) => _adminPinOf().isSet() && _adminPinOf().matchesPin(pin),
        deviceIdOf: (req) => _deviceIdOf(req),   // Rev857
        log: (m) => app.debug?.(m),
      });
      boatPinReady = boatPin.init();
    }
    return boatPin;
  };
  /** Rev814 (Carlos 2026-11-30: "debemos limitar el gobierno a usuarios
   *  autorizados, no es solo enseñar o no partes"): with this plugin's PIN
   *  on, every order to the pilot needs a PIN session (master or guest) -
   *  disengaging too (Carlos's choice: the pilot's own remote and the
   *  TinyPilot's button are always there). The plugin's own automation
   *  (AUTOWIND, route follower, emergency disengage) is not behind it. */
  const _skSecurityOn = (): boolean => {
    const strategy = (app as any).securityStrategy;
    return !!strategy && !(typeof strategy.isDummy === "function" && strategy.isDummy());
  };
  /** Rev856 (Michael, OpenMarine #36; Carlos 2026-12-05: "solo activable por
   *  Master", for crewed boats, charter, children): only the screens the
   *  master approves may steer; any other screen with a PIN only watches.
   *  Off by default. In force only while the PIN layer is on. */
  let _helmApproval: boolean | null = null;
  const _helmApprovalSet = (): boolean => {
    if (_helmApproval === null) _helmApproval = _pinLocalRead().helmApproval === true;
    return _helmApproval;
  };
  const _helmApprovalActive = (): boolean => _helmApprovalSet() && _boatPinOf().layerEnabled();

  // ---- Rev857 (Carlos 2026-12-06: "tanto controles por PIN para usuarios
  // como por dispositivo; si no, es un jaleo"): each device has its own id
  // (cookie pnu_device, 10 years), a name the master gives it, and the
  // "may steer" mark. The approval belongs to the device, so it survives
  // PIN lock / unlock and a different person on the same tablet. The MAC is
  // only a hint for naming (boat Wi-Fi only; phones randomise it; never an
  // identity). Kept in devices.json next to the plugin's data.
  interface DeviceRec { name: string | null; label: string; ip: string; mac: string | null; firstMs: number; lastMs: number; helm: boolean }
  const DEVICE_COOKIE = "pnu_device";
  let _devices: Record<string, DeviceRec> | null = null;
  let _devicesSavedTs = 0;
  const _devicesFile = (): string => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "devices.json");
  /** Rev857 (deploy 2026-12-06 00:22): a device seen for under a minute,
   *  never named nor approved, is forgotten an hour later - the extra ids a
   *  first page load makes with parallel requests, and scripts without
   *  cookies. Returns how many went. */
  const _devicesPrune = (devs: Record<string, DeviceRec>, now = Date.now()): number => {
    let n = 0;
    for (const [id, d] of Object.entries(devs)) {
      if (!d.name && !d.helm && d.lastMs - d.firstMs < 60_000 && now - d.lastMs > 3600_000) { delete devs[id]; n++; }
    }
    return n;
  };
  const _devicesLoad = (): Record<string, DeviceRec> => {
    if (!_devices) {
      try { _devices = JSON.parse(require("fs").readFileSync(_devicesFile(), "utf8")) || {}; } catch { _devices = {}; }
      _devicesPrune(_devices!);
    }
    return _devices!;
  };
  const _devicesSave = (): void => {
    try {
      const fs = require("fs");
      const tmp = `${_devicesFile()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(_devicesLoad(), null, 1), { mode: 0o600 });
      fs.renameSync(tmp, _devicesFile());
      _devicesSavedTs = Date.now();
    } catch { /* non-fatal */ }
  };
  /** The MAC of a boat-network address, from the kernel's ARP table. */
  const _macOf = (ip: string): string | null => {
    try {
      for (const line of String(require("fs").readFileSync("/proc/net/arp", "utf8")).split("\n").slice(1)) {
        const c = line.trim().split(/\s+/);
        if (c[0] === ip && /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(c[3] || "") && c[3] !== "00:00:00:00:00:00") return c[3].toLowerCase();
      }
    } catch { /* not Linux, or no table */ }
    return null;
  };
  const _deviceIdOf = (req: any): string | null => {
    if (req?._pnuDeviceId) return req._pnuDeviceId;
    const m = /(?:^|;\s*)pnu_device=([a-f0-9]{32})/.exec(String(req?.headers?.cookie || ""));
    return m ? m[1] : null;
  };
  const _addSetCookie = (res: any, c: string): void => {
    try {
      if (typeof res.append === "function") { res.append("Set-Cookie", c); return; }
      const prev = typeof res.getHeader === "function" ? res.getHeader("Set-Cookie") : undefined;
      res.setHeader?.("Set-Cookie", prev ? ([] as string[]).concat(prev as any, c) : c);
    } catch { /* headers already sent */ }
  };
  /** Notes when and from where the request's device was last seen. With
   *  `create`, a browser without one gets an id (and its cookie): only real
   *  orders create devices, never reads - a monitoring script polling
   *  /status without cookies made one per call (deploy 2026-12-06).
   *  Returns the id. */
  const _deviceTouch = (req: any, res: any, create = false): string | null => {
    let id = _deviceIdOf(req);
    if (id && !_devicesLoad()[id] && !create) return id;   // a cookie we forgot: not back from a read
    if (!id && res && create) {
      id = require("crypto").randomBytes(16).toString("hex") as string;
      req._pnuDeviceId = id;
      _addSetCookie(res, `${DEVICE_COOKIE}=${id}; Path=/plugins/${PLUGIN_ID}; HttpOnly; Max-Age=${10 * 365 * 86400}; SameSite=Lax`);
    }
    if (!id) return null;
    const devs = _devicesLoad();
    const now = Date.now();
    const ip = clientIp(req);
    const label = shortDevice(String(req?.headers?.["user-agent"] || ""));
    let d = devs[id];
    let changed = false;
    if (!d) { d = devs[id] = { name: null, label, ip, mac: null, firstMs: now, lastMs: now, helm: false }; changed = true; _devicesPrune(devs, now); }
    if (d.ip !== ip) { d.ip = ip; changed = true; }
    if (d.label !== label && label !== "?") { d.label = label; changed = true; }
    if (changed || now - d.lastMs > 60_000) {
      const mac = _macOf(ip);
      if (mac && mac !== d.mac) { d.mac = mac; changed = true; }
    }
    d.lastMs = now;
    if (changed || now - _devicesSavedTs > 10 * 60_000) _devicesSave();
    return id;
  };
  const _deviceName = (id: string | null, req?: any): string => {
    const d = id ? _devicesLoad()[id] : undefined;
    return d ? (d.name || d.label) : shortDevice(String(req?.headers?.["user-agent"] || ""));
  };
  /** Rev857: with "only approved screens" on, this request's device may steer
   *  (the master's own screens always do). */
  const _screenMaySteer = (req: any): boolean => {
    if (!_helmApprovalActive()) return true;
    const s = _boatPinOf().session(req);
    if (!s.valid) return false;
    if (s.isMaster) return true;
    const id = _deviceIdOf(req);
    return !!(id && _devicesLoad()[id]?.helm === true);
  };
  const _helmAllowed = (req: any, res: any): boolean => {
    if (!_boatPinOf().allowsUse(req)) {
      // Rev840: marked so the visor never takes it for a revoked Signal K token.
      try { res.set("X-PIN-Required", "1"); } catch { /* */ }
      res.status(401).json({ error: "PIN required", pinRequired: true });
      return false;
    }
    if (_screenMaySteer(req)) return true;
    res.status(403).json({ error: "this screen is not approved to steer", helmApprovalRequired: true });
    return false;
  };

  /** Rev862: moves when an alarm rule changes (enable, mute, severity);
   *  the visor asks the rules again only then (and every 5 min). */
  let _alarmRulesRev = 0;
  // ---- Rev857: what each user does (user-log.ts) and who had the helm.
  let _userLog: UserLog | null = null;
  const _userLogOf = (): UserLog => {
    if (!_userLog) _userLog = new UserLog(app.getDataDirPath ? app.getDataDirPath() : ".");
    return _userLog;
  };
  /** "Who was steering": the last user + device whose order to the pilot got
   *  through. The logbook writes it on each sample while the pilot is on. */
  let _helmBy: { label: string; ts: number } | null = null;
  const STEER_ACTIONS = new Set(["engage", "mode", "target", "tack", "tack-wind", "hold-compass", "disengage"]);
  const _numPath = (p: string): number | null => {
    try { const v = app.getSelfPath ? app.getSelfPath(p) : null; return typeof v === "number" && isFinite(v) ? v : null; } catch { return null; }
  };
  const _userLogWrite = (who: { user: string | null; level: string | null; deviceId: string | null; device: string | null; ip: string | null },
    action: string, detail: Record<string, unknown> | undefined, status: number): void => {
    const d = apProvider?.data as any;
    const target = typeof d?.target === "number" ? d.target : null;
    const entry: UserLogEntry = {
      ts: Date.now(), ...who, deviceId: shortId(who.deviceId), action, ...(detail ? { detail } : {}), status,
      lat: _numPath("navigation.position.value.latitude"), lon: _numPath("navigation.position.value.longitude"),
      sog: _numPath("navigation.speedOverGround.value"), cog: _numPath("navigation.courseOverGroundTrue.value"),
      heading: _numPath("navigation.headingMagnetic.value") ?? _numPath("navigation.headingTrue.value"),
      engaged: d ? !!d.engaged : null, mode: d?.mode != null ? String(d.mode) : null, target,
    };
    _userLogOf().write(entry);
    const steers = STEER_ACTIONS.has(action) || (action === "raw" && typeof detail?.name === "string" && String(detail.name).startsWith("ap."));
    if (status < 400 && steers) _helmBy = { label: `${who.user ?? "-"} · ${who.device ?? "?"}`, ts: entry.ts };
  };
  /** Wraps a write route: notes the device, then logs the order with who
   *  sent it and how it ended (refusals too). */
  // Rev901 (self-audit before 3.26.0): the visor's live-link report (Rev894)
  // is telemetry, not an order: it went into the order history (23 lines on
  // 2026-12-11) and created devices.
  const LOG_SKIP_RE = /^\/(maneuver-trace\/events?|watch\/(focus|release)|visor\/ws-diag)$/;
  const _userLogMiddleware = (route: string, method: string) => (req: any, res: any, next: () => void): void => {
    // The visor's own telemetry (sent on page load) never creates a device.
    const devId = _deviceTouch(req, res, !LOG_SKIP_RE.test(route));
    if (LOG_SKIP_RE.test(route)) { next(); return; }
    // Who, as the order arrives (a PIN typed or closed now changes it after).
    const s = _boatPinOf().session(req);
    const who = { user: s.valid ? s.alias ?? null : null, level: s.valid ? s.level ?? null : null,
      deviceId: devId, device: _deviceName(devId, req), ip: clientIp(req) };
    const action = actionOf(method, route);
    const detail = pickDetail(req.body, req.params);
    let status = 200;
    let done = false;
    const finish = (body?: any): void => {
      if (done) return;
      done = true;
      // A PIN typed now: the new user is the one in the answer.
      if (action === "pin-unlock" && body && body.ok && body.alias) { who.user = body.alias; who.level = body.level ?? null; }
      _userLogWrite(who, action, detail, Number(res.statusCode) >= 400 ? Number(res.statusCode) : status);
    };
    const origStatus = res.status?.bind(res);
    if (origStatus) res.status = (n: number) => { status = n; return origStatus(n); };
    const origJson = res.json?.bind(res);
    if (origJson) res.json = (b: any) => { finish(b); return origJson(b); };
    if (typeof res.on === "function") res.on("finish", () => finish());
    next();
  };
  /** Apps outside the visor (KIP, Freeboard: Signal K Autopilot API and
   *  PUT) carry no PIN session. With the PIN on they may steer only if
   *  Signal K's own security is on - then Signal K has already checked that
   *  the device is approved with write access. Null = allowed. */
  const _remoteHelmRefusal = (): string | null =>
    _boatPinOf().layerEnabled() && !_skSecurityOn()
      ? "the autopilot PIN is on: other apps can steer only with Signal K security on and the device approved with write access"
      : null;
  /** Rev814: every PUT handler of this plugin steers pypilot - the same rule. */
  const _registerPut = (context: string, skPath: string, cb: (...a: any[]) => any, source?: string): void => {
    app.registerPutHandler(context, skPath, (...a: any[]) => {
      const why = _remoteHelmRefusal();
      if (why) return { state: "COMPLETED", statusCode: 403, message: why };
      return cb(...a);
    }, source);
  };
  const VISOR_DEVICE_DESCRIPTION = "PyPilot New-UI visor";
  /** Rev817: see the route registration in start(). */
  const _deviceAccess = (req: any, res: any): void => {
    try {
      try { res.set("Cache-Control", "no-store"); } catch { /* */ }
      if (!_skSecurityOn()) { res.json({ ok: true, skipped: "SK_SECURITY_OFF" }); return; }
      const sec = _skSecurity();
      if (!sec) { res.status(501).json({ ok: false, error: "NO_SK_SECURITY_API" }); return; }
      const clientId = String(req.body?.clientId || "").trim();
      if (!/^[A-Za-z0-9._:-]{4,200}$/.test(clientId)) { res.status(400).json({ ok: false, error: "BAD_CLIENT" }); return; }
      const typed = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
      let perms: "readonly" | "readwrite" = "readonly";
      let cookie: string | null = null;
      let who: { alias: string; isMaster: boolean } | null = null;
      if (typed) {
        const r = _boatPinOf().checkPin(typed);
        if (!r.ok) {
          res.status(r.error === "PIN_LOCKED" ? 429 : 403).json({ ok: false, error: r.error, ...(r.lockedUntil ? { lockedUntil: r.lockedUntil } : {}) });
          return;
        }
        perms = "readwrite";
        cookie = _boatPinOf().openSessionCookie(r.pin, req).cookie;
        who = { alias: r.pin.alias, isMaster: r.pin.isMaster };
      }
      const done = (permissions: string, extra: Record<string, unknown> = {}) => {
        if (cookie) res.setHeader("Set-Cookie", cookie);
        res.json({ ok: true, permissions, ...(who ? { alias: who.alias, isMaster: who.isMaster } : {}), ...extra });
      };
      const cfg = sec.getCfg(app);
      let pending: any[] = [];
      try { pending = sec.strategy.getAccessRequestsResponse() || []; } catch { /* none */ }
      const req0 = pending.find((r: any) => String(r.accessIdentifier) === clientId);
      if (req0) {
        // Rev824: Signal K keeps a request's text in accessDescription (Rev817
        // read .description, so every request looked foreign: NOT_OUR_VISOR).
        if (String(req0.accessDescription ?? req0.description ?? "") !== VISOR_DEVICE_DESCRIPTION) { res.status(403).json({ ok: false, error: "NOT_OUR_VISOR" }); return; }
        sec.strategy.setAccessRequestStatus(cfg, clientId, "approved", { permissions: perms }, (err: any, cfgOut: any) => {
          if (err || !cfgOut) { res.status(500).json({ ok: false, error: "APPROVE_FAILED", message: String(err?.message || err || "") }); return; }
          sec.saveCfg(app, cfgOut, (e: any) => {
            if (e) { res.status(500).json({ ok: false, error: "SAVE_FAILED" }); return; }
            _diagLog("visor-access", `approved visor ${clientId} ${perms}${who ? ` (PIN of ${who.alias})` : " (guest, view only)"}`);
            done(perms);
          });
        });
        return;
      }
      const dev = ((cfg && cfg.devices) || []).find((d: any) => d && d.clientId === clientId);
      if (dev) {
        if (String(dev.description || "") !== VISOR_DEVICE_DESCRIPTION) { res.status(403).json({ ok: false, error: "NOT_OUR_VISOR" }); return; }
        if (perms === "readwrite" && dev.permissions !== "readwrite" && dev.permissions !== "admin") {
          sec.strategy.updateDevice(cfg, clientId, { permissions: "readwrite" }, () => { /* in place */ });
          sec.saveCfg(app, cfg, (e: any) => {
            if (e) { res.status(500).json({ ok: false, error: "SAVE_FAILED" }); return; }
            _diagLog("visor-access", `visor ${clientId} now read/write (PIN of ${who?.alias})`);
            done("readwrite", { upgraded: true });
          });
          return;
        }
        done(String(dev.permissions || perms), { already: true });
        return;
      }
      res.status(404).json({ ok: false, error: "NO_REQUEST" });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: "DEVICE_ACCESS_ERROR", message: String(e?.message || e) });
    }
  };
  /** Rev653 / Rev813: false (and the 403 already sent) when the Technical
   *  group is locked: with this plugin's PIN layer on, only the MASTER's
   *  session (cookie) opens it. Steering: _helmAllowed (Rev814). */
  const requireAdmin = (req: any, res: any): boolean => {
    if (_boatPinOf().allowsAdmin(req)) return true;   // Rev838: master or an admin PIN
    res.status(403).json({ error: "admin PIN required", adminRequired: true });
    return false;
  };
  /** Rev745 (GPT + Gemini F1): backups and images can hold the wifi key,
   *  the TinyPilot's password hash and its SSH host keys. Serving them, and
   *  stopping pypilot, needs a Signal K administrator - whatever the plugin's
   *  own PIN says. Signal K identifies the session by its cookie, so a plain
   *  download link works for a logged-in admin. With Signal K's security off,
   *  nothing is checked (like the rest of the server). */
  const requireSkAdmin = (req: any, res: any): boolean => {
    if (!requireAdmin(req, res)) return false;
    const strategy = (app as any).securityStrategy;
    const securityOn = !!strategy && !(typeof strategy.isDummy === "function" && strategy.isDummy());
    if (!securityOn || req.skPrincipal?.permissions === "admin") return true;
    res.status(403).json({ error: "Signal K administrator login required", skAdminRequired: true });
    return false;
  };
  // Rev648 (Carlos 2026-11-06): after the sailor stops or deletes the trip
  // in progress, no new one opens by itself until the boat is moored or
  // anchored again (navigation.state still says "sailing").
  let tripManualHold = false;
  // Rev525: autopilot black box (1 min before + 1 min after an incident).
  let blackBox: BlackBox | null = null;
  let _bbPrevDirFault = false;
  let _bbPrevStuck = false;
  let _bbNativeTackSince: number | null = null;
  let _bbNativeTackFlagged = false;
  let _bbVtSlowFlaggedId: string | null = null;
  let _bbVtEndHandledId: string | null = null;
  // Rev322 (Carlos, 2026-09-27): maneuver trace log. Off by default.
  let maneuverTrace: ManeuverTraceLog | null = null;
  // Rev323 (Carlos, 2026-09-27): pseudo-modo visor-side. El visor lo
  // posta a `/maneuver-state` al arrancar / cerrar Aproado o Empopado.
  // Se usa para silenciar heading-deviation / cruise-drift / unable-
  // to-steer durante la maniobra, INDEPENDIENTE de `ap.tack.state` â€”
  // en modo wind pypilot NO obedece y ap.tack.state se queda en "none"
  // aunque el visor estÃ© pilotando la maniobra por otras vÃ­as.
  // Rev534 (GPT review 2 #1): the visor renews it every 20 s; a closed or
  // disconnected browser must not silence the heading alarms (and block
  // AUTO WIND) for ever.
  // Self-audit Rev540: 180 s - with the screen off Chrome runs the 20 s
  // renewal only about once a minute, and 60 s let it lapse mid-manoeuvre.
  // Rev630: one entry per manoeuvre id, see src/maneuver-gate.ts.
  const maneuverGate = new ManeuverGate();
  const _pseudoActive = (): boolean => maneuverGate.active(Date.now());
  // Rev634: every visor shows the running manoeuvre (path
  // steering.autopilot.maneuver: "aproado" | "empopado" | "manoeuvre" | null).
  let _maneuverKindSent: string | null | undefined;
  const _publishManeuverKind = (): void => {
    const now = Date.now();
    const k = maneuverGate.kind(now);
    // Rev641: the ids too, so a hand-over from another screen ends exactly
    // those (GPT re-audit of Rev640 #3/#4).
    const ids = maneuverGate.ids(now);
    const sig = `${k}|${ids.join(",")}`;
    if (sig === _maneuverKindSent) return;
    _maneuverKindSent = sig;
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [
          { path: "steering.autopilot.maneuver", value: k },
          { path: "steering.autopilot.maneuverIds", value: ids },
        ] }],
      });
    } catch { /* silent */ }
  };
  let lastNavState: string | null = null;
  let sessionSampleTimer: NodeJS.Timeout | null = null;
  let lastEngagedState = false;
  // Rev138 (Carlos): Pi Zero log capture runtime state.
  let logCaptureTimer: NodeJS.Timeout | null = null;
  let logRetentionTimer: NodeJS.Timeout | null = null;   // Rev647
  // Rev696 (GitHub #6): heading / attitude fallback (see imu-fallback.ts).
  // Rev698: one state per path; imuFallbackActive = any of them on.
  let imuFallbackActive = false;
  let imuFallbackTimer: NodeJS.Timeout | null = null;
  const imuFallbackPaths = new Map(IMU_FALLBACK_PATHS.map((p) => [p, newFallbackPathState()]));
  const imuFallbackOn = new Set<string>();
  let imuFallbackLastPub = 0;
  let imuFallbackLogHour = 0;
  let imuFallbackLogCount = 0;
  const _imuFallbackReset = (): void => {
    for (const p of IMU_FALLBACK_PATHS) imuFallbackPaths.set(p, newFallbackPathState());
    imuFallbackOn.clear(); imuFallbackActive = false;
  };
  // At most 20 on/off lines an hour - a patchy source must not fill the log.
  const _imuFallbackLog = (msg: string): void => {
    const h = Math.floor(Date.now() / 3600_000);
    if (h !== imuFallbackLogHour) { imuFallbackLogHour = h; imuFallbackLogCount = 0; }
    imuFallbackLogCount += 1;
    if (imuFallbackLogCount <= 20) _diagLog("imu-fallback", msg);
    // eslint-disable-next-line no-console
    else if (imuFallbackLogCount === 21) console.log("[imu-fallback] more changes this hour, not logged");
  };
  // Rev698: pypilot has a heading - ap.heading or, for a pypilot without
  // it, the IMU's own heading (watched while the fallback is on).
  const _pypilotHasHeading = (): boolean => {
    if (!client || !client.connected) return false;
    const vals = client.getValues();
    return ["ap.heading", "imu.heading_lowpass"].some((k) => {
      const age = (client as any).getValueAgeMs?.(k);
      return typeof age === "number" && age < 60_000 && Number.isFinite(Number(vals[k]));
    });
  };
  let logRetentionFirst: NodeJS.Timeout | null = null;
  let logCaptureLastRunTs: number | null = null;
  let logCaptureLastError: string | null = null;
  let logCaptureLastAppendedBytes = 0;
  let logCaptureTailBuffer: string[] = [];
  const LOG_CAPTURE_TAIL_MAX = 400;   // lines of preview kept in RAM
  // per-source last-seen line hash for dedupe across polls.
  const logCaptureLastLineHash: Record<string, string> = {};
  // Rev176 (Carlos): persist the per-source last-line hash to disk so a
  // plugin restart does NOT re-inject the entire tail of every pypilot
  // log into the aggregated file. Before Rev176 every start() reset
  // this map, so the first poll after a `-Restart` deploy always saw
  // "no known lastHash" and appended the whole tail again - the same
  // block ended up in the file 32+ times, matching what showed up in
  // pizero-20260908.log ("32 events per burst window").
  const _lcStatePath = (): string => {
    const dataDir = (app.getDataDirPath ? app.getDataDirPath() : ".");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require("path");
    return p.join(dataDir, "pizero-log-state.json");
  };
  const _lcLoadState = (): void => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require("fs");
      const raw = fs.readFileSync(_lcStatePath(), "utf8");
      const j = JSON.parse(raw);
      if (j && typeof j === "object") {
        for (const k of Object.keys(j)) {
          if (typeof j[k] === "string") logCaptureLastLineHash[k] = j[k];
        }
      }
    } catch { /* first run / no state yet */ }
  };
  const _lcSaveState = (): void => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require("fs");
      fs.writeFileSync(_lcStatePath(), JSON.stringify(logCaptureLastLineHash));
    } catch { /* silent */ }
  };

  const plugin = {
    id: PLUGIN_ID,
    name: PRODUCT === "generic" ? "Autopilot Enhanced Visor" : "PyPilot New-UI",
    description:
      "Modern touch-first control panel for pypilot autopilot plus every pypilot value as a first-class Signal K path (KIP-ready). Complements the official pypilot-autopilot-provider.",
    revision: PLUGIN_REVISION,

    // Rev676 (Carlos 2026-11-09: "es lioso"): the Signal K admin shows only
    // what belongs to whoever runs the server - the two write permissions and
    // the way back in when the admin PIN is forgotten. Everything else is set
    // in the visor (Setup). The other options are still stored in this
    // plugin's configuration (the admin form keeps keys it does not show), so
    // nothing configured before is lost.
    schema: () => ({
      type: "object",
      description: "Everything else - connection to pypilot, SSH, alarms, logbook, backups, paths... - is set in the visor: open PyPilot New-UI, tab Setup.",
      properties: {
        allowWrites: {
          type: "boolean",
          title: "Allow writes to pypilot",
          description: "Master switch: commands (engage, mode, target, gains), the route follower and every setting write. Off = the visor and Signal K clients can only read.",
          default: true,
        },
        allowDirectServo: {
          type: "boolean",
          title: "Allow direct servo command",
          description: "Exposes pypilot's servo.command (moving the rudder directly, bypassing pypilot). Off unless you know you need it.",
          default: false,
        },
        adminPinReset: {
          type: "boolean",
          title: "Forget the boat's PINs",
          description: "Tick and save if the master PIN was forgotten. The boat's PIN list (shared with AnchorWatch Pro, if installed) is moved aside to boat-pins.json.bak and this plugin stops asking for a PIN; create a new master PIN from Setup. The box clears itself.",
          default: false,
        },
      },
    }),

    start: (options: PluginProps) => {
      props = normalizeProps(options);
      // Rev659: pypilot's Signal K access, approved read/write by itself.
      if (pypilotAccessTimer) clearInterval(pypilotAccessTimer);
      if (pypilotTidyTimer) clearInterval(pypilotTidyTimer);
      // Rev780: only PyPilot New-UI looks after pypilot's access.
      if (PRODUCT === "pypilot") {
      pypilotAccessTimer = setInterval(_approvePypilotAccess, 5000);
      // Rev727: every minute - Signal K re-reads a connection's permission
      // every 60 s, so pypilot writes within two minutes, no restart.
      pypilotTidyTimer = setInterval(_tidyPypilotDevices, 60_000);
      setTimeout(_tidyPypilotDevices, 20_000).unref?.();
      }
      if (props.adminPinReset) {
        // Rev813: the boat's PIN list is shared with signalk-mareas-ihm; it is
        // moved aside to boat-pins.json.bak, the old admin PIN is forgotten
        // and this plugin stops asking for a PIN.
        _adminPinOf().clear();
        _boatPinOf().forgetAll();
        _pinLocalWrite({ layer: false, sessions: {} });
        props.adminPinReset = false;
        try { (app as any).savePluginOptions?.({ ...props, adminPinReset: false }, () => { /* silent */ }); } catch { /* silent */ }
        app.setPluginStatus("Boat PINs forgotten (saved to boat-pins.json.bak) - create a new master PIN from Setup");
      }
      void _boatPinOf();
      // Rev906: before Signal K's source priority (registerDeltaInputHandler
      // runs ahead of it). Always registered so the providers that publish
      // the position are known; it changes nothing while the option is off.
      if (gnssNullUnregister) { try { gnssNullUnregister(); } catch { /* silent */ } gnssNullUnregister = null; }
      if (typeof (app as any).registerDeltaInputHandler === "function") {
        try { gnssNullUnregister = (app as any).registerDeltaInputHandler(gnssNull.handler); } catch (e: any) { app.debug?.(`[gnss-null] ${e?.message || e}`); }
      }
      // Rev817 (Carlos 2026-11-30: "¿no se aprobaba solo?"): the visor's first
      // check offers "enter the boat PIN" or "carry on as a guest (view
      // only)". A boat PIN approves THIS visor in Signal K read/write and
      // opens its PIN session; without a PIN it is approved read-only. Only
      // requests of our own visor ("PyPilot New-UI visor") are touched. The
      // route lives outside /plugins because the device has no Signal K
      // token yet; it is registered once and always calls this start's
      // handler.
      (global as any).__pnuDeviceAccess = (req: any, res: any) => _deviceAccess(req, res);
      if (!(global as any).__pnuDeviceAccessRoute && typeof (app as any).post === "function") {
        (global as any).__pnuDeviceAccessRoute = true;
        (app as any).post(`/${PLUGIN_ID}/api/device-access`, (req: any, res: any) => {
          const h = (global as any).__pnuDeviceAccess;
          if (typeof h === "function") h(req, res); else res.status(503).json({ ok: false, error: "plugin stopped" });
        });
      }
      // Rev647 (Carlos 2026-11-06): retention of the captured logs - past
      // days gzipped, 30 days, 300 MB. Runs even with the capture off (the
      // files are there anyway); first pass 2 min after start, then 6-hourly.
      const _lcRetention = () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const dir = require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "pizero-logs");
        pruneLogDir(dir).then((r) => {
          // eslint-disable-next-line no-console
          if (r.gzipped.length || r.deleted.length) console.log(`[log-capture] retention: gzipped ${r.gzipped.length}, deleted ${r.deleted.length}, now ${(r.totalBytes / 1048576).toFixed(0)} MB`);
        }).catch(() => { /* next pass */ });
      };
      if (logRetentionTimer) clearInterval(logRetentionTimer);
      if (logRetentionFirst) clearTimeout(logRetentionFirst);
      logRetentionFirst = setTimeout(_lcRetention, 120_000);
      // Rev696 (GitHub #6): every 5 s - does anybody else write the heading
      // to Signal K? If nobody does and pypilot has one, publish it
      // ourselves; step back as soon as another source does.
      // Rev698: decided path by path (heading, attitude, rate of turn), with
      // a longer wait to come back on, and a switch in the visor Setup.
      if (imuFallbackTimer) clearInterval(imuFallbackTimer);
      // Rev780: the heading fallback comes from pypilot's IMU.
      if (PRODUCT === "pypilot") imuFallbackTimer = setInterval(() => {
        try {
          const now = Date.now();
          const has = _pypilotHasHeading();
          const enabled = props.headingFallback !== false;
          let changed = false;
          for (const p of IMU_FALLBACK_PATHS) {
            const st = imuFallbackPaths.get(p)!;
            const other = otherSourceFresh(app.getSelfPath ? app.getSelfPath(p) : null, SOURCE_LABEL, now, 5000);
            // pypilot never sends rate of turn itself (its signalk.py does not
            // watch imu.headingrate_lowpass): only alongside our own heading,
            // so nothing new is added while pypilot writes to Signal K.
            const headingOn = imuFallbackPaths.get("navigation.headingMagnetic")!.active;
            const hasFor = p === "navigation.rateOfTurn" ? has && headingOn : has;
            const step = stepFallbackPath(st, other, hasFor, enabled);
            if (!step) continue;
            changed = true;
            if (step === "on") { imuFallbackOn.add(p); _imuFallbackLog(`on ${p} - pypilot has it but nobody writes it to Signal K (pypilot without read/write access?); publishing it from the plugin`); }
            else {
              imuFallbackOn.delete(p);
              _imuFallbackLog(`off ${p} - ${!enabled ? "switched off in Setup" : other ? "another source writes it" : has ? "the heading is back from pypilot" : "pypilot has no heading"}`);
              // Rev703: Signal K keeps the last value; with nobody else on
              // this path ours would stay frozen (rate of turn, which pypilot
              // never sends). Clear it, as pypilot does for missing data.
              if (!other) {
                try {
                  app.handleMessage(PLUGIN_ID, {
                    context: "vessels." + app.selfId,
                    updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [{ path: p, value: null }] }],
                  });
                } catch { /* silent */ }
              }
            }
          }
          if (changed) {
            imuFallbackActive = imuFallbackOn.size > 0;
            if (client) try { _applyWatches(client, lastCatalog); } catch { /* silent */ }
          }
        } catch { /* next tick */ }
      }, 5000);
      logRetentionTimer = setInterval(_lcRetention, 6 * 3600_000);
      // Rev780 (docs/_plan_visor_otros_pilotos_2026-11-25.md): the spin-off
      // for any autopilot ("generic") never talks to pypilot - no client, no
      // Autopilot provider of its own; it steers through the Signal K
      // Autopilot API (the visor) and keeps everything below (history,
      // logbook, data alarms, AIS...). PyPilot New-UI runs this block as
      // before, including the early return without a TinyPilot address.
      if (PRODUCT === "pypilot") {
      const viaN2K = props.connection === "nmea2000";
      if (!viaN2K && !props.host) {
        app.setPluginStatus(
          "Not configured - open the PyPilot New-UI webapp, tab Setup, and set the TinyPilot address (or Scan)."
        );
        return;
      }
      app.setPluginStatus(viaN2K
        ? `${PLUGIN_REVISION} - looking for pypilot on NMEA 2000`
        : `${PLUGIN_REVISION} - connecting to pypilot_web at ${props.host}:${props.port}`
      );

      const linkLog = (level: string, msg: string) => {
        if (level === "error") app.error(msg);
        else app.debug(msg);
      };
      client = viaN2K
        ? new N2KPypilotClient({
          app,
          address: props.n2kAddress,
          catalogCachePath: require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "n2k-catalog.json"),
          maxRequestsPerSecond: props.n2kRequestsPerSecond,
          // during a virtual tack, only what it steers by
          focusKeys: () => (_vtTraceOn() ? VT_FOCUS_KEYS : null),
          log: linkLog,
        })
        : new PypilotClient({
          host: props.host,
          port: props.port,
          reconnectDelayMs: props.reconnectDelayMs,
          log: linkLog,
        });
      // Rev271 (audit R05): propagate the allowWrites gate to the
      // single write path in PypilotClient.set(). Every route to a
      // pypilot write â€” provider interface, PUT handlers on action
      // paths, momentary switches â€” goes through set(), so this
      // check covers them all.
      client.setAllowWrites(props.allowWrites !== false);

      client.on("connect", () => {
        // Rev665: the TinyPilot is back (maybe after a reboot): give it the
        // time once it has settled.
        setTimeout(() => { try { _onPypilotConnect?.(); } catch { /* silent */ } }, 15_000);
        lastConnectAt = Date.now();
        lastDisconnectReason = null;
        disconnectedSinceMs = null;   // Rev100: clear alarm timer.
        app.setPluginStatus(
          `${PLUGIN_REVISION} - connected to ${_linkLabel()}${apProvider ? " (AutopilotProvider active)" : ""}`
        );
      });

      client.on("disconnect", (reason: string) => {
        lastDisconnectReason = reason;
        if (disconnectedSinceMs == null) disconnectedSinceMs = Date.now();  // Rev100
        if (apProvider) apProvider.markOffline();
        pushAutopilotUpdate();
        app.setPluginStatus(
          `${PLUGIN_REVISION} - reconnecting (last: ${reason})`
        );
      });

      client.on("pong", (latency: number) => {
        lastPingLatencyMs = latency;
      });

      // Rev271 (audit R03): pypilot_web can stay alive while the core
      // died; propagate the sticky offline flag so alarms + status +
      // AP provider all know. The PypilotClient itself refuses set()
      // while coreOffline is true, but this makes the UI reflect it
      // and gives downstream SK clients an accurate autopilot state.
      client.on("pypilot_offline", () => {
        app.error("[pypilot-newui] pypilot core reported offline");
        if (apProvider) apProvider.markOffline();
        pushAutopilotUpdate();
        app.setPluginStatus(
          `${PLUGIN_REVISION} - pypilot core offline (web socket still up)`
        );
      });
      client.on("pypilot_online", () => {
        app.debug("[pypilot-newui] pypilot core back online");
        pushAutopilotUpdate();
        app.setPluginStatus(
          `${PLUGIN_REVISION} - connected to ${_linkLabel()}${apProvider ? " (AutopilotProvider active)" : ""}`
        );
      });

      client.on("catalog", (catalog: PypilotCatalog, info?: { isDelta: boolean; newKeys: string[] }) => {
        const isDelta = !!info?.isDelta;
        lastCatalog = catalog;
        // Rev63 / 2.0.0 (issue #2): only reset the meta-sent tracker on the
        // INITIAL catalog. A delta catalog carries only newly-appeared keys
        // (typically calibration finishing to load a few seconds after
        // core), and we do NOT want to re-emit meta for the paths we
        // already published - it would flood the SK bus with duplicate
        // meta blobs. `metaSent` naturally excludes the new keys because
        // they were never added to it, so those will emit meta on first
        // publish as expected.
        if (!isDelta) metaSent = new Set();
        const catalogKeys = Object.keys(catalog);
        const gainKeys = catalogKeys.filter(
          (k) => k.startsWith("ap.pilot.") && (catalog[k] as any).AutopilotGain
        );
        const apKeys = catalogKeys.filter((k) => k.startsWith("ap.pilot."));
        app.setPluginStatus(
          `${PLUGIN_REVISION} - connected, catalog ${catalogKeys.length} vars (ap.pilots.*=${apKeys.length}, AutopilotGain=${gainKeys.length})${isDelta ? " [+" + info!.newKeys.length + " new]" : ""}`
        );
        setupWatches(client!, catalog);
        registerPutHandlers(catalog);
        publishCatalogDerived(catalog);
      });

      client.on("value", (name: string, value: unknown) => {
        if (name === "imu.heading" || name === "imu.heading_lowpass") _lastImuTs = Date.now();   // Rev745
        // Rev696: heading fallback - one delta per new heading, at most 5 Hz.
        if (imuFallbackActive && name === "imu.heading_lowpass" && Date.now() - imuFallbackLastPub >= 200) {
          imuFallbackLastPub = Date.now();
          const vals = imuFallbackValues(client ? client.getValues() : {}, imuFallbackOn,
            (k) => { const a = (client as any)?.getValueAgeMs?.(k); return typeof a === "number" && a <= 1500; });   // Rev812
          if (vals.length) {
            try {
              app.handleMessage(PLUGIN_ID, {
                context: "vessels." + app.selfId,
                updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: vals }],
              });
            } catch { /* silent */ }
          }
        }
        // Rev513: ap.tack.direction is meaningless in standby and pypilot
        // flips it none <-> port/starboard ~40 times a minute there.
        if (name === "ap.tack.direction") _publishTackDirection(value);
        else publishValue(name, value);
        if (apProvider) {
          // Rev352: receiveValue now returns the field that changed
          // (engaged | target | all | null) so we push field-scoped
          // deltas instead of dragging every other value along. That
          // stops the "engaged=false push a few ms before the real
          // engaged=true" race that subscription-manager's minPeriod
          // collapsed into a lost delta (trace analysis 2026-09-30).
          const changedField = apProvider.receiveValue(name, value);
          if (changedField) pushAutopilotUpdate(changedField);
        }
        if (name === "ap.heading_command" || name === "ap.mode" || name === "ap.enabled") {
          try { _navNudgeObserve(name, value); } catch { /* silent */ }
        }
        if (name === "ap.enabled") {
          // Rev513: re-sync the direction on engage / disengage (after the
          // provider has taken the new engaged state).
          try { _publishTackDirection((client as any)?.getValues?.()["ap.tack.direction"]); } catch { /* silent */ }
        }
        // Rev299 (I2): watch ap.tack.state for the tacking â†’ none
        // transition, which is the moment the sailor needs the
        // catch-up nudge. `ap.tack.direction` is watched separately
        // so we already know which side we tacked onto by the time
        // the state event lands.
        try { observeTackTransition(name, value); } catch { /* silent */ }
        // Rev38: forward profile / profiles updates to the dynamic profile
        // switch registrar so KIP's radio group stays in sync.
        try {
          const hook = (app as any)._pypilotNewuiProfileHook as
            ((n: string, v: unknown) => void) | undefined;
          if (hook) hook(name, value);
        } catch { /* silent */ }
        // Rev568: a gain that moved on its own goes into the session.
        // Unclaimed ones wait 3 s in case a profile switch explains them;
        // pypilot reports values many times a second, so draining here
        // is enough.
        try {
          const now = Date.now();
          const gc = gainChangeLog.observe(name, value, now);
          const out = gainChangeLog.drain(now);
          if (gc) out.push(gc);
          if (sessionRecorder) {
            for (const c of out) {
              sessionRecorder.recordChange({ ts: c.ts, kind: "gain", key: c.key, from: c.from, to: c.to, source: c.source, reason: c.reason });
            }
          }
        } catch { /* silent */ }
      });

      // Rev24: register KIP-friendly action PUT handlers regardless of
      // absorbProvider. These give KIP simple bool/number/string paths to
      // PUT from custom buttons (+10, AP toggle, tack).
      registerActionHandlers();
      // Rev27: force one autopilot-update push after start so canonical
      // steering.autopilot.{state,mode,target,engaged} appear immediately
      // even if pypilot has not sent an ap.enabled/mode update yet.
      setTimeout(() => pushAutopilotUpdate(), 4000);

      // Optional: absorb the official pypilot-autopilot-provider by registering
      // ourselves as the SK Autopilot Provider. Reduces the second socket to
      // pypilot_web that the Pi Zero cannot afford.
      _apRegisterError = null;
      if (props.absorbProvider && typeof app.registerAutopilotProvider === "function") {
        try {
          apProvider = new AutopilotProvider(client, app, {
            allowDodge: !!props.allowDirectServo,
            // Rev68: setTarget/adjustTarget assign optimistically and need
            // to push a canonical steering.autopilot.target delta right
            // then so the visor JS and any downstream SK client snap
            // without waiting for the pypilot echo round-trip.
            // Rev84: forward the field mask ("engaged" / "target" /
            // "all") so pushAutopilotUpdate filters the emitted delta
            // paths accordingly.
            onDataChanged: (fields) => pushAutopilotUpdate(fields),
            // Rev350 (Carlos, 2026-09-29): frontier observability. The
            // provider emits {stage:"provider", ...} events at every
            // decision point in receiveValue (accepted / echo-dropped /
            // override-applied). Forwarded to maneuver-trace when the
            // sailor has trace ON. Cheap when OFF (early-return).
            onStageEvent: (stage, ev) => {
              try { maneuverTrace?.logStageEvent(stage, ev); } catch { /* silent */ }
            },
          });
          // Rev508: steer-dropped alarm inputs. An app order (visor, KIP,
          // SK PUT) clears it; an AP off from outside the app (TinyPilot
          // keys, remote, native UI) while underway raises it.
          apProvider.onAppEngageOrder = () => { steerWatch.noteAppOrder(); };
          // Rev545: SK autopilot API "courseNextPoint" -> route follower.
          // Rev865: close-hauled helpers (5 Hz tick; idle outside wind modes).
          try { _closeHauledStart(); } catch { /* silent */ }
          // Rev870 (sail of 2026-12-08): a virtual tack ends at the tack exit
          // angle (it steers in compass and settles before it hands back).
          apProvider.vtLeadDeg = props.autowindEnabled ? (props.tackLeadDeg ?? 0) : 0;   // Rev874/876
          // Rev880 (P1) / Rev890: the turn is always by the true wind (AUTOWIND only)
          apProvider.vtTurnTrue = () => !!props.autowindEnabled;
          apProvider.vtSoftStart = () => !!props.autowindEnabled && props.tackSoftStart === true;   // Rev905
          apProvider.vtTrueWind = () => meanTrueWind(_vtWind, Date.now());
          apProvider.vtWindSample = () => _vtWindSampleNow(Date.now());
          apProvider.vtExitAngleRad = (startRad, mode, targetRad) => {
            if (!props.autowindEnabled || !props.tackExitEnabled) return null;   // Rev876: AUTOWIND only
            const D = 180 / Math.PI;
            const inDeg = Math.abs((typeof targetRad === "number" ? targetRad : startRad) * D);
            if (!(inDeg >= 17 && inDeg < 60)) return null;   // not close-hauled
            const setDeg = props.tackExitAwaDeg ?? CLOSE_HAULED_DEFAULTS.tackExitAwaDeg;
            let outDeg = inDeg + 4;   // true wind
            if (mode === "wind") {
              outDeg = setDeg;
              if ((props.tackExitMode ?? CLOSE_HAULED_DEFAULTS.tackExitMode) === "auto") {
                // Carlos 2026-12-08: the triangle decides, never under the set value
                let aws: number | null = null;
                try { const v = freshNumber(app.getSelfPath ? app.getSelfPath("environment.wind.speedApparent") : null, Date.now(), 3000); aws = v == null ? null : v * 1.943844; } catch { aws = null; }
                const auto = autoExitAwaDeg(inDeg, aws, _closeHauledSpeed().kn, setDeg);
                if (auto != null) outDeg = auto;
              }
            }
            if (outDeg <= inDeg + 0.5) return null;
            const newSign = startRad >= 0 ? -1 : 1;
            return newSign * outDeg / D;
          };
          apProvider.onCourseNextPoint = async () => {
            const ok = await _routeAdvance(await app.getCourse(), "manual");
            if (!ok) throw new Error("no next waypoint");
          };
          apProvider.onExternalDisengage = () => {
            // Our own authority-lost cut writes straight to pypilot.
            if (_authorityLastAutoDisengageTs && Date.now() - _authorityLastAutoDisengageTs < 5000) return;
            // Rev536 (Gemini review 3 #3): no GPS -> use the log (STW), so
            // the "AP disengaged" alarm still works underway without SOG.
            const sog = (() => {
              for (const p of ["navigation.speedOverGround.value", "navigation.speedThroughWater.value"]) {
                try {
                  const v = app.getSelfPath(p);
                  if (typeof v === "number" && isFinite(v)) return v;
                } catch { /* next */ }
              }
              return null;
            })();
            steerWatch.noteExternalDisengage(Date.now(), sog);
            _bbTrigger("dropped", `AP disengaged from outside the app (SOG ${sog == null ? "?" : (sog * 1.94384).toFixed(1)} kn)`);
            app.debug?.(`[steer-watch] AP disengaged from outside the app (sog=${sog})`);
          };
          // Rev814: orders from the Signal K Autopilot API (KIP, Freeboard)
          // follow _remoteHelmRefusal; reads stay free.
          const ifaceSk: Record<string, any> = { ...apProvider.toProviderInterface() };
          for (const m of ["setState", "setMode", "setTarget", "adjustTarget", "engage", "disengage", "courseCurrentPoint", "courseNextPoint", "tack", "gybe", "dodge"]) {
            const fn = ifaceSk[m];
            if (typeof fn !== "function") continue;
            ifaceSk[m] = async (...a: any[]) => {
              const why = _remoteHelmRefusal();
              // Rev857: in the user log as "Signal K app" (that API does not
              // say who): KIP, Freeboard and the like.
              const skWho = { user: "Signal K app", level: null, deviceId: null, device: "Signal K API", ip: null };
              const skAction = m === "setState" ? `state:${String(a[0])}` : m === "engage" || m === "disengage" ? m
                : m === "setMode" ? "mode" : m === "setTarget" ? "target" : m === "tack" ? "tack" : m;
              const skDetail = typeof a[0] === "string" || typeof a[0] === "number" ? { value: a[0] } : undefined;
              if (why) { _userLogWrite(skWho, skAction, skDetail, 403); throw new Error(why); }
              try {
                const r = await fn(...a);
                _userLogWrite(skWho, skAction, skDetail, 200);
                return r;
              } catch (e) { _userLogWrite(skWho, skAction, skDetail, 500); throw e; }
            };
          }
          app.registerAutopilotProvider(ifaceSk, apProvider.pilotIds);
          // Watches for ap.enabled/mode/heading_command/modes are registered
          // in setupWatches() after the catalog arrives. Registering them here
          // (pre-connect) raced with the socket.io connect + pypilot_values
          // burst and the subscriptions were silently dropped by pypilot_web:
          // Rev32 diagnosis on Tunatunes showed apProvider.data stuck at the
          // "off-line" default for the whole session because ap.enabled never
          // arrived. ap.tack.* worked because setupWatches registers it
          // post-catalog when the socket is fully settled.
          app.setPluginStatus(
            `${PLUGIN_REVISION} - AutopilotProvider registered. IMPORTANT: disable the 'pypilot-autopilot-provider' plugin to avoid conflict.`
          );
        } catch (e: any) {
          app.error(`[absorb] registerAutopilotProvider failed: ${e?.message || e}`);
          _apRegisterError = String(e?.message || e);
          apProvider = null;
        }
      } else if (props.absorbProvider) {
        app.setPluginStatus(
          `${PLUGIN_REVISION} - Signal K server too old: the Autopilot API needs Signal K 2.13.0 or later, so the AP button cannot steer.`
        );
      }

      client.start();
      } else {
        app.setPluginStatus(`${PLUGIN_REVISION} - Autopilot Enhanced Visor: steering through the Signal K Autopilot API`);
      }

      // Rev93: telemetry historian. RAM-only ring buffer at 1 Hz - the
      // Chart tab pulls slices via /history, the KPI computer reads from
      // it too. Kept modest on purpose so Pi 4 hosts have headroom;
      // disk persistence is opt-in in a later batch.
      historian = new Historian({ capacitySamples: 1800, samplePeriodMs: 1000 });
      historianLong = new Historian({ capacitySamples: 720, samplePeriodMs: HIST_LONG_PERIOD_MS });
      _histLongTs = 0;
      // Rev618 (Carlos): the last 30 min survive a restart (new revision,
      // Signal K restart) - saved when the plugin stops and every 10 min,
      // put back here before sampling resumes.
      try {
        const fs = require("fs");
        if (fs.existsSync(historianFile())) {
          const n = historian.restore(JSON.parse(fs.readFileSync(historianFile(), "utf8")));
          app.debug?.(`[historian] restored ${n} samples from disk`);
        }
      } catch (e: any) { app.debug?.(`[historian] restore skipped: ${e?.message || e}`); }
      if (historianSaveTimer) { try { clearInterval(historianSaveTimer); } catch {} }
      // Every 30 min besides on stop: ~500 KB per write, kept rare for the SD card.
      historianSaveTimer = setInterval(() => saveHistorian(), 30 * 60_000);
      if (typeof (historianSaveTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
        (historianSaveTimer as NodeJS.Timeout & { unref: () => void }).unref();
      }
      // Rev95: KPI computer feeds off every sample and publishes a
      // compact digest every second as SK paths (see publishKpiPaths).
      kpis = new KPIComputer(historian, { sampleTickMs: 1000 });
      // Rev97: Sensor Quality monitor rides the same 1 Hz tick. On each
      // tick we hand it the FULL SK entry (with timestamp + source) for
      // each watched path so it can grade freshness / Hz / jitter.
      sensorQuality = new SensorQualityMonitor(DEFAULT_QUALITY_WATCH, { windowMs: 30_000 });
      // Rev99: Servo Health monitor learns baseline + grades deviation
      // from each servo-on engaged sample. Also O(1).
      // Rev158 (Carlos): load persisted baseline if present so the
      // ~10 min of learning survives plugin restarts. Snapshot is
      // written every 5 min while running (see servoHealthPersistTimer
      // below) and on plugin.stop().
      servoHealth = new ServoHealthMonitor();
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        const file = p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "servo-baseline.json");
        if (fs.existsSync(file)) {
          const raw = JSON.parse(fs.readFileSync(file, "utf8"));
          servoHealth.loadPersisted(raw);
          app.debug?.(`[servo-health] baseline restored (${raw.baselineA?.toFixed?.(3)} A saved ${raw.savedAt ? new Date(raw.savedAt).toISOString() : "?"})`);
        }
      } catch (e: any) {
        app.debug?.(`[servo-health] baseline load skipped: ${e?.message || e}`);
      }
      if (servoHealthPersistTimer) { try { clearInterval(servoHealthPersistTimer); } catch {} }
      if (visorPrefsTimer) { try { clearInterval(visorPrefsTimer); } catch {} }
      visorPrefsTimer = setInterval(() => {
        try {
          const node = app.getSelfPath ? app.getSelfPath("navigation.speedOverGround") : null;
          const v = node && typeof node === "object" ? (node as any).value : node;
          let flipped = getVisorPrefs().tickHarbor(typeof v === "number" ? v : null);
          // Rev612: inside a harbour zone counts as harbour at once.
          const posNode = app.getSelfPath ? app.getSelfPath("navigation.position") : null;
          const pos = posNode && typeof posNode === "object" ? ((posNode as any).value ?? posNode) : null;
          if (getVisorPrefs().setInHarbourZone(inAnyPolygon(pos as ZoneLatLon | null, harbourPolygons))) flipped = true;
          if (flipped) app.debug?.(`[visor-prefs] harbour auto ${getVisorPrefs().snapshot().harborActive ? "ON" : "OFF"}`);
        } catch { /* silent */ }
      }, 1000);
      if (typeof (visorPrefsTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
        (visorPrefsTimer as NodeJS.Timeout & { unref: () => void }).unref();
      }
      if (harbourZonesTimer) { try { clearInterval(harbourZonesTimer); } catch {} }
      const refreshHarbourZones = async () => {
        const gen = harbourZonesGen;
        try {
          const res = await (app as any).resourcesApi?.listResources?.("regions", {});
          if (gen !== harbourZonesGen) return;   // plugin stopped meanwhile
          harbourPolygons = zonePolygons(res, ["harbour"]);
        } catch {
          // No regions provider: no zones (logged nowhere, it is normal).
          if (gen === harbourZonesGen) harbourPolygons = [];
        }
      };
      void refreshHarbourZones();
      harbourZonesTimer = setInterval(() => { void refreshHarbourZones(); }, 60_000);
      if (typeof (harbourZonesTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
        (harbourZonesTimer as NodeJS.Timeout & { unref: () => void }).unref();
      }
      servoHealthPersistTimer = setInterval(() => {
        try {
          if (!servoHealth) return;
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const fs = require("fs");
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const p = require("path");
          const file = p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "servo-baseline.json");
          fs.writeFileSync(file, JSON.stringify(servoHealth.toPersistable()));
        } catch { /* silent */ }
      }, 5 * 60 * 1000);
      if (typeof (servoHealthPersistTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
        (servoHealthPersistTimer as NodeJS.Timeout & { unref: () => void }).unref();
      }
      // Rev100: Alarm engine. Evaluates 7 built-in rules against every
      // tick + snapshot from the KPI computer + Sensor Quality + Servo
      // Health. Rules that fire publish canonical SK notifications and
      // land in /alarms/state for the visor banner.
      // Rev795: the spin-off runs only the rules that work with any pilot.
      alarms = PRODUCT === "generic" ? new AlarmEngine(GENERIC_RULES) : new AlarmEngine();
      steerWatch = new SteerWatch();
      autowind = new AutowindDecider();
      setTimeout(() => { try { _autowindPublish(); } catch { /* silent */ } }, 5000);
      // Rev292 (Carlos, navigating): apply the user's chosen pypilot-
      // disconnect sustain window on start-up, in case pluginOptions
      // already carries a value.
      try { alarms.setRuleSustain("pypilot-disconnected", props.alarmPypilotDiscSec ?? 15); }
      catch { /* silent */ }
      // Rev299: apply the per-rule enable list. undefined = legacy
      // behaviour (every rule stays on its defaultEnabled). Array
      // (including empty) = user-selected: only the listed ids fire.
      try { applyAlarmsEnabled(props.alarmsEnabled); } catch { /* silent */ }
      // Rev342 (Carlos, 2026-09-28): apply per-rule severity overrides
      // saved from the visor. Missing keys keep the RuleDef default.
      try {
        const overrides = props.alarmSeverityOverrides || {};
        for (const [ruleId, sev] of Object.entries(overrides)) {
          if (sev === "info" || sev === "warn" || sev === "alarm") {
            alarms.setRuleSeverity(ruleId, sev);
          }
        }
      } catch { /* silent */ }
      // Rev281: episode detector idles until the sampler feeds it.
      episodes = new EpisodeDetector();
      // Rev103: Pypilot Doctor engine. Starts an idle instance;
      // sessions are triggered on demand via /doctor/start.
      // Rev284: Doctor now consumes step-response episodes on top of
      // raw heading statistics.
      // Rev288: Doctor also reads the current Roll FF setting so
      // Rule 6 can flag downwind roll when the FF slider is at 0.
      // Rev780: the Doctor tunes pypilot's gains - PyPilot New-UI only.
      doctor = PRODUCT === "pypilot" && client ? new DoctorEngine(historian, client, episodes, () => ({
        rollFfGain: props.rollFfGain ?? 0,
      })) : null;
      // Rev296 (bug D): Doctor fork writes go through the change log.
      doctor?.setProfileWriteHook((name, reason) => {
        try { profileChangeLog.markPlannedWrite(name, "doctor", reason); }
        catch { /* silent */ }
      });
      doctor?.setConfigGenerationAccessor(() => gainChangeLog.changeCount + _profileChangeCount);
      // Rev568: and its gain writes, with the finding behind them.
      doctor?.setGainWriteHook((path, value, reason) => {
        try { gainChangeLog.markPlannedWrite(path, value, "doctor", reason); }
        catch { /* silent */ }
      });
      // Rev282: roll feed-forward, off unless the user turned it on.
      rollFf = new RollFeedForward({
        gain: props.rollFfGain ?? 0,
        tauSec: props.rollFfTauSec ?? 3,
        twaGateDeg: props.rollFfTwaGateDeg ?? 90,
      });
      // Rev298 (H4): leeway estimator, off unless leewayAdjustment > 0.
      leewayEst = new LeewayEstimator({
        adj: props.leewayAdjustment ?? 0,
      });
      // Rev299 (H2): failsafe BSP resolver. Always instantiated so
      // leeway/etc. can call resolve() unconditionally; failSafeBspKn
      // = 0 keeps it inert until the sailor opts in.
      bspResolver = new FailsafeBspResolver({
        failSafeBspKn: props.failSafeBspKn ?? 0,
      });
      // Rev299 (I2): tack catch-up. tackCatchupDeg=0 keeps it inert.
      tackCatchup = new TackCatchup({
        offsetDeg: props.tackCatchupDeg ?? 0,
        tauSec: props.tackCatchupTauSec ?? 6,
      });
      // Rev283: servo error log. Shares dataDir with the session and
      // trip recorders. On startup loads recent history from disk so
      // the visor has continuity across a Pi restart.
      servoErrorLog = new ServoErrorLog({
        dataDir: (app.getDataDirPath ? app.getDataDirPath() : "."),
        log: (level: string, msg: string) => { try { (app as any).debug?.(`${level} ${msg}`); } catch {} },
        getRecentSamples: (windowMs) => (historian ? historian.slice(windowMs) as Sample[] : []),
      });
      // Rev286 (B2): profile advisor. Off unless props.profileAdvisorEnabled.
      profileAdvisor = new ProfileAdvisor({
        rmsHighDeg: props.profileAdvisorRmsHighDeg ?? 10,
        rmsLowDeg:  props.profileAdvisorRmsLowDeg  ?? 1,
        sustainSec: props.profileAdvisorSustainSec ?? 60,
      });
      // Rev143: session recorder wired into the historian tick so we
      // share the same 1 Hz cadence and the same collectSample() call.
      sessionRecorder = new SessionRecorder({
        dataDir: (app.getDataDirPath ? app.getDataDirPath() : "."),
        log: (level: string, msg: string) => { try { (app as any).debug?.(`${level} ${msg}`); } catch {} },
      });
      // The watchdog restores the profile over pypilot's TCP port, without
      // the plugin or Signal K (which it guards against). Over NMEA 2000 it
      // needs pypilot's address for that, or there is no guard.
      gainGuardOff = props.connection === "nmea2000" && !props.host
        ? "Over NMEA 2000 the gain watchdog needs pypilot's address to restore the profile without Signal K: set it in Setup > Connection"
        : null;
      gainGuard = gainGuardOff ? null : new GainGuard({
        dir: require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "gain-watchdog"),
        host: props.host || "localhost",
        log: (level, msg) => { try { (level === "info" ? (app as any).debug : app.error)?.(msg); } catch {} },
      });
      try { gainGuard?.recoverOnStart(!!props.allowWrites); } catch { /* silent */ }
      _gustLoad();
      shadowTuner = new ShadowTuner({
        range: (pilot, gain) => {
          const meta = client ? (client.getCatalog() as any)[`ap.pilot.${pilot}.${gain}`] : null;
          return meta && typeof meta.min === "number" && typeof meta.max === "number" ? { min: meta.min, max: meta.max } : null;
        },
      });
      navDb = new NavDb({
        dataDir: (app.getDataDirPath ? app.getDataDirPath() : "."),
        rev: PLUGIN_REVISION,
        // Rev572: shadow mode decides on every closed window what it
        // would try; nothing is written to pypilot.
        decorate: (row) => {
          if (!shadowTuner) return;
          const d = shadowTuner.decide(row);
          row.shadow = d;
          if (sessionRecorder) {
            sessionRecorder.recordShadow({
              t0: row.t0, valid: row.valid, comparablePrev: d.comparablePrev, abaFeasible: d.abaFeasible,
              action: d.action, blocked: d.blocked,
            });
          }
        },
        episodes: () => (episodes ? episodes.snapshot() : []).map((e) => ({
          startedTs: e.startedTs, endedTs: e.endedTs, overshoot: e.overshoot, riseSec: e.riseSec, complete: isCompleteEpisode(e),
        })),
        log: (level, msg) => { try { (app as any).debug?.(`${level} ${msg}`); } catch {} },
      });
      // Rev525: black box, own subfolder.
      blackBox = new BlackBox(app.getDataDirPath ? app.getDataDirPath() : ".",
        (m: string) => { try { (app as any).debug?.(m); } catch { /* silent */ } });
      // Rev178 (Carlos): trip recorder. Same data dir, own subfolder.
      tripManualHold = false;   // Rev648
      tripRecorder = new TripRecorder({
        dataDir: (app.getDataDirPath ? app.getDataDirPath() : "."),
        log: (level: string, msg: string) => { try { (app as any).debug?.(`${level} ${msg}`); } catch {} },
      });
      // Rev322 (Carlos, 2026-09-27): maneuver trace log. Instance is
      // always created so the ring buffer + /tail work; disk writes
      // only start when props.maneuverTraceEnabled is true (or the
      // sailor toggles start from the visor at runtime).
      maneuverTrace = new ManeuverTraceLog({
        dataDir: (app.getDataDirPath ? app.getDataDirPath() : "."),
        log: (level: "info" | "warn" | "error", msg: string) => {
          try { (app as any).debug?.(`${level} ${msg}`); } catch {}
        },
      });
      if (props.maneuverTraceEnabled) maneuverTrace.start();
      historian.start(() => {
        const s = collectSample();
        // Update session counters BEFORE the sample lands in the buffer -
        // KPIComputer.onSample is O(1) so this stays cheap on Pi 4.
        if (kpis) { try { kpis.onSample(s); } catch { /* silent */ } }
        if (servoHealth) { try { servoHealth.onSample(s); } catch { /* silent */ } }
        if (episodes) { try { episodes.onSample(s); } catch { /* silent */ } }
        // Rev282: roll feed-forward tick. Output goes to _lastRollFfDeltaRad
        // and is published under steering.autopilot.pypilot.tuning.rollFf.*
        // by the KPI publisher interval. NOT applied to the AP yet.
        if (rollFf) {
          try {
            _lastRollFfDeltaRad = rollFf.compute({
              ts: s.ts,
              heel: s.heel,
              twa: s.twa,
              engaged: s.engaged,
            });
          } catch { _lastRollFfDeltaRad = 0; }
        }
        // Rev298 (H4) + Rev299 (H2): leeway estimator tick. Goes
        // through the FailsafeBspResolver so that if the speedo AND
        // SOG both drop, the failsafe kicks in and leeway keeps
        // publishing instead of going null. `_lastBspSource` is used
        // by /api/diagnostic to reveal when leeway is leaning on the
        // failsafe.
        if (leewayEst && bspResolver) {
          try {
            const bspRawMs = (app.getSelfPath
              ? app.getSelfPath("navigation.speedThroughWater.value")
              : null) as number | null;
            const resolved = bspResolver.resolve(bspRawMs, s.sog);
            _lastBspSource = resolved.source;
            _lastLeewayRad = leewayEst.compute(s.heel, resolved.valueMs);
            if (_lastLeewayRad != null) publishLeewayDelta(_lastLeewayRad, s.ts);
          } catch { _lastLeewayRad = null; }
        }
        // Rev299 (I2): tack catch-up tick. Advances the exponential
        // decay set by observeTackTransition. Published as diagnostic
        // path only; NOT applied to the pilot yet.
        if (tackCatchup) {
          try { _lastTackCatchupRad = tackCatchup.compute(s.ts); }
          catch { _lastTackCatchupRad = 0; }
        }
        // Rev97: also feed the quality monitor. Reading each watched
        // path costs one getSelfPath() call, cheap on Pi 4.
        if (sensorQuality) { try { feedSensorQuality(); } catch { /* silent */ } }
        // Rev143: session recorder gets a copy of this tick's sample
        // when the AP is engaged. Engage/disengage transitions open
        // and close a JSONL file.
        if (props.sessionRecorderEnabled) { try { _sessionTick(s); } catch { /* silent */ } }
        // Rev178 (Carlos): trip recorder tick, driven by navigation.state
        // instead of engage. Cheap even when idle.
        try { _tripTick(s); } catch { /* silent */ }
        // Rev164/165/166: supervisor layer. Each helper is cheap and
        // returns immediately when its feature is disabled.
        try { _supervisorTick(s); } catch (e: any) { app.debug?.(`[supervisor] tick: ${e?.message || e}`); }
        // Rev508: stuck-pilot watch (feeds the steer-* alarms below).
        try { _steerWatchTick(s); } catch (e: any) { app.debug?.(`[steer-watch] tick: ${e?.message || e}`); }
        // Rev525: black box feed + automatic triggers.
        try { _blackBoxTick(s); } catch (e: any) { app.debug?.(`[black-box] tick: ${e?.message || e}`); }
        // Rev634: a manoeuvre that expired (visor gone) is shown as ended.
        // Rev638: and one pypilot is no longer doing (visor reloaded).
        try {
          if (apProvider) {
            for (const id of maneuverGate.reconcile(Date.now(), String(apProvider.data.mode || ""), !!apProvider.data.engaged)) {
              // eslint-disable-next-line no-console
              console.log(`[maneuver] ${id} ended: pypilot left its mode or the AP is off`);
            }
          }
          _publishManeuverKind();
        } catch { /* silent */ }
        // Rev518: AUTOWIND (apparent <-> true wind by TWA).
        try { _autowindTick(); } catch (e: any) { app.debug?.(`[autowind] tick: ${e?.message || e}`); }
        // Rev545: route follower (APB for pypilot's NAV mode).
        try { void _routeTick(); } catch (e: any) { app.debug?.(`[route] tick: ${e?.message || e}`); }
        // Rev100: run the alarm engine last so it has every input up to
        // date. Changed rules trigger SK notification deltas.
        try { evaluateAndPublishAlarms(s); } catch { /* silent */ }
        // Rev286 (B2): profile advisor. Watches window1m and emits an
        // advisory notification when tracking has been sustainedly bad
        // or over-tight. Never applies anything.
        try { tickProfileAdvisor(s.ts); } catch { /* silent */ }
        // Rev748: the 2 h chart's sample, every 10 s.
        if (historianLong && s.ts - _histLongTs >= HIST_LONG_PERIOD_MS - 500) { historianLong.push(s); _histLongTs = s.ts; }
        return s;
      });
      kpiPublishTimer = setInterval(() => {
        try { publishKpiPaths(); } catch { /* silent */ }
        try { publishServoHealthPaths(); } catch { /* silent */ }
        try { publishRollFfPaths(); } catch { /* silent */ }
        try { publishTackCatchupPaths(); } catch { /* silent */ }
      }, 1000);
      if (typeof (kpiPublishTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
        (kpiPublishTimer as NodeJS.Timeout & { unref: () => void }).unref();
      }
    },

    stop: () => {
      if (gnssNullUnregister) { try { gnssNullUnregister(); } catch { /* silent */ } gnssNullUnregister = null; }   // Rev906
      if (client) {
        try { client.stop(); } catch { /* defensive */ }
        client = null;
      }
      // Rev93: stop the historian sampler so its setInterval does not
      // outlive the plugin (Disable+Enable in the SK admin would leak
      // it just like the watchdog timer used to).
      if (historianSaveTimer) { try { clearInterval(historianSaveTimer); } catch {} historianSaveTimer = null; }
      if (historian) {
        saveHistorian();   // Rev618: keep the last 30 min for the next start
        try { historian.stop(); } catch { /* defensive */ }
        historian = null;
        historianLong = null;
      }
      // Rev95: stop the KPI publisher and drop the computer.
      if (kpiPublishTimer) {
        try { clearInterval(kpiPublishTimer); } catch { /* defensive */ }
        kpiPublishTimer = null;
      }
      kpis = null;
      kpiMetaSent = false;
      diagFilter.reset();
      rollFfMetaSent = false;
      leewayMetaSent = false;
      tackCatchupMetaSent = false;
      // Rev97: drop the sensor quality monitor (its ring buffers go with it).
      sensorQuality = null;
      // Rev99: drop the servo health monitor (its EWMA baseline resets
      // on plugin restart - persistence lands with the disk snapshots).
      // Rev158: flush the baseline one last time before dropping the
      // monitor so a graceful stop persists whatever was learned this
      // uptime, even if the 5 min timer had not fired yet.
      if (servoHealth) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const fs = require("fs");
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const p = require("path");
          const file = p.join(app.getDataDirPath ? app.getDataDirPath() : ".", "servo-baseline.json");
          fs.writeFileSync(file, JSON.stringify(servoHealth.toPersistable()));
        } catch { /* silent */ }
      }
      if (servoHealthPersistTimer) {
        try { clearInterval(servoHealthPersistTimer); } catch {}
        servoHealthPersistTimer = null;
      }
      if (harbourZonesTimer) {
        try { clearInterval(harbourZonesTimer); } catch {}
        harbourZonesTimer = null;
      }
      harbourZonesGen++;
      harbourPolygons = [];
      if (visorPrefsTimer) {
        try { clearInterval(visorPrefsTimer); } catch {}
        visorPrefsTimer = null;
      }
      servoHealth = null;
      servoHealthMetaSent = false;
      // Rev100: drop the alarm engine. Active alarms will be re-fired
      // when the plugin restarts if the underlying condition persists.
      alarms = null;
      disconnectedSinceMs = null;
      // Rev138: stop the Pi Zero log capture timer so it does not
      // outlive the plugin. State (last hash / tail buffer) is
      // module-scope so it survives a start/stop cycle within the
      // same node process - intentional, so a restart does not lose
      // dedupe.
      if (logCaptureTimer) {
        try { clearInterval(logCaptureTimer); } catch {}
        logCaptureTimer = null;
      }
      if (logRetentionTimer) { clearInterval(logRetentionTimer); logRetentionTimer = null; }   // Rev647
      if (imuFallbackTimer) { clearInterval(imuFallbackTimer); imuFallbackTimer = null; }   // Rev696
      _imuFallbackReset();
      if (pypilotAccessTimer) { clearInterval(pypilotAccessTimer); pypilotAccessTimer = null; }   // Rev659
      if (pypilotTidyTimer) { clearInterval(pypilotTidyTimer); pypilotTidyTimer = null; }
      if (logRetentionFirst) { clearTimeout(logRetentionFirst); logRetentionFirst = null; }
      // Rev140: stop the watch sweep timer and drop focus state so a
      // subsequent enable does not resurrect stale subscriptions.
      _stopWatchSweep();
      _closeHauledStop();   // Rev865
      _focusWatches.clear();
      _lastAppliedWatches = {};
      // Rev143: close any in-flight session before dropping the
      // recorder so we do not leave a JSONL half-written.
      if (sessionRecorder) {
        try { sessionRecorder.stop(); } catch {}
        sessionRecorder = null;
      }
      if (navDb) {
        try { navDb.flush(); } catch { /* silent */ }
        navDb = null;
      }
      // Stop renewing; a trial still running is undone by the watchdog.
      if (gainGuard) { try { gainGuard.stop(); } catch { /* silent */ } gainGuard = null; }
      // Rev178 (Carlos): close any open trip on plugin stop so the
      // summary lands on disk before the process exits.
      if (tripRecorder) {
        try { tripRecorder.stop(); } catch {}
        tripRecorder = null;
      }
      // Rev525: write an incident still collecting its post window.
      if (blackBox) { try { blackBox.flush(); } catch { /* silent */ } blackBox = null; }
      // Rev322 (Carlos, 2026-09-27): flush the trace file + kill any
      // pending post-capture timers on plugin stop.
      if (maneuverTrace) {
        try { maneuverTrace.stop(); } catch {}
        maneuverTrace = null;
      }
      if (sessionSampleTimer) {
        try { clearInterval(sessionSampleTimer); } catch {}
        sessionSampleTimer = null;
      }
      lastEngagedState = false;
      // Rev103: cancel any in-flight diagnostic session and drop the doctor.
      if (doctor) { try { doctor.cancel(); } catch { /* silent */ } }
      doctor = null;
      // Rev281: drop the episode detector so its history is not stale
      // across a Disable+Enable cycle.
      episodes = null;
      // Rev282: drop the roll feed-forward computer.
      rollFf = null;
      _lastRollFfDeltaRad = 0;
      leewayEst = null;
      _lastLeewayRad = null;
      bspResolver = null;
      _lastBspSource = "none";
      tackCatchup = null;
      _lastTackCatchupRad = 0;
      _tackStatePrev = null;
      _tackDirection = null;
      // Rev283: drop the servo error log (persisted state stays on disk).
      servoErrorLog = null;
      // Rev286: drop advisor + reset dedup markers so a re-enable
      // sends fresh SK notification state.
      profileAdvisor = null;
      _profileAdvisorLastPubKind = null;
      _profileAdvisorMetaSent = false;
      // Clear the action-paths keep-alive interval registered on the app.
      const ka = (app as any)._pypilotNewuiKeepAlive;
      if (ka) { try { clearInterval(ka); } catch { /* defensive */ } (app as any)._pypilotNewuiKeepAlive = null; }
      // Rev66 / 2.0.4: clear the reconnection watchdog interval, otherwise
      // a Disable+Enable cycle in SK Admin would leave the previous
      // watchdog running against a null `client` forever.
      const wd = (app as any)._pypilotNewuiWatchdogTimer;
      if (wd) { try { clearInterval(wd); } catch { /* defensive */ } (app as any)._pypilotNewuiWatchdogTimer = null; }
      // The SK autopilot API does not expose an unregister; on plugin stop
      // the server drops our provider when it garbage-collects the plugin.
      apProvider = null;
      lastCatalog = {};
      publishedSkPaths = new Set();
      metaSent = new Set();
      putHandlersRegistered = new Set();
      deltaSentCount = 0;
      lastConnectAt = null;
      lastDisconnectReason = null;
      app.setPluginStatus(`${PLUGIN_REVISION} - stopped`);
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerWithRouter: (router: any) => {
      // Rev664 (Carlos 2026-11-09): the visor no longer needs an ADMIN token.
      // Since Signal K 2.31 a plugin route is admin-only unless declared with
      // router.access(); every route here is declared: reads "readonly",
      // writes "readwrite" - the technical ones are still behind our own
      // admin PIN (requireAdmin). Only the free-form SSH shell stays
      // Signal K admin. On an older server router.access does not exist and
      // the routes keep that server's behaviour (admin-only there).
      router = accessScopedRouter(router);
      // Rev814: every route that steers pypilot needs a PIN session while
      // the PIN is on (_helmAllowed).
      // Rev820 (Carlos 2026-11-30: "el PIN debe bloquear todo"): every write,
      // not only steering. A screen without a PIN only looks. The exceptions
      // change nothing on the boat: silencing an alarm (whoever is on watch
      // must not have to look for a PIN), marking an incident seen, the
      // visor's watch subscriptions and its manoeuvre log.
      {
        const base = router;
        // Rev822: /access/* is the PIN itself (unlock, lock, list...): each
        // route there checks its own rights - behind this guard nobody could
        // enter a PIN (Rev820 bug).
        // Rev901: the live-link report too (a screen without a PIN lost it).
        const PIN_FREE_RE = /^\/(access\/|watch\/(focus|release)$|alarms\/(ack|mute)\/|visor-prefs\/ais-(ack|unack)$|maneuver-trace\/events?$|black-box\/seen|visor\/ws-diag$)/;
        // Rev853 (Carlos): Diagnostics & advice (Doctor, session recorder),
        // the tuning knobs and the profile notes are for admin users: a helm
        // user only steers.
        const ADMIN_ROUTE_RE = /^\/(doctor\/|session-recorder\/|tuning\/knobs$|profiles\/metadata\/)/;
        const guard = (req: any, res: any, next: () => void) => { if (_helmAllowed(req, res)) next(); };
        const adminGuard = (req: any, res: any, next: () => void) => { if (_helmAllowed(req, res) && requireAdmin(req, res)) next(); };
        const guarded: any = Object.create(base);
        // Rev857: PATCH too (renaming a trip went through without a PIN), and
        // every write is logged with its user and device (user-log.ts).
        for (const m of ["post", "put", "delete", "patch"]) {
          guarded[m] = (path: unknown, ...handlers: unknown[]) => {
            if (typeof path !== "string") return base[m](path, ...handlers);
            const log = _userLogMiddleware(path, m);
            return PIN_FREE_RE.test(path) ? base[m](path, log, ...handlers)
              : ADMIN_ROUTE_RE.test(path) ? base[m](path, log, adminGuard, ...handlers)
              : base[m](path, log, guard, ...handlers);
          };
        }
        router = guarded;
      }
      // Rev66 / 2.0.4: shared "hard reconnect" helper - pauses the socket
      // and re-opens it after a short beat. Used by /restart-pypilot,
      // /debug-cmd (restart.web / reboot.pi presets) and the watchdog.
      const doReconnect = () => {
        try { client?.pause(); setTimeout(() => client?.resume(), 800); } catch {}
      };

      // Rev664: the visor's own settings, saved by the plugin (the Signal K
      // config endpoint is admin-only and cannot be opened up). Merges only
      // these keys into the full options - the visor used to write a partial
      // configuration that wiped everything else (SSH password, alarms...).
      // Connection and paths keys are technical: admin PIN. A connection
      // change restarts the plugin, as a save from the Signal K admin does.
      router.post("/options", (req: any, res: any) => {
        const body = (req.body && typeof req.body === "object") ? req.body : {};
        const plan = visorOptionsPatch(body);
        if (!plan.ok) { res.status(400).json({ error: plan.error }); return; }
        if (plan.technical && !requireAdmin(req, res)) return;
        const merged: any = { ...props, ...plan.patch };
        const save = (app as any).savePluginOptions;
        if (typeof save !== "function") { res.status(501).json({ error: "savePluginOptions not available" }); return; }
        save.call(app, merged, (err: any) => {
          if (err) { res.status(500).json({ error: String(err?.message || err) }); return; }
          Object.assign(props, plan.patch);
          res.json({ ok: true, saved: Object.keys(plan.patch), restart: plan.restart });
          // Rev676: a new log-capture interval applies now if it is running.
          if ("logCaptureIntervalSec" in plan.patch && logCaptureTimer) { try { _lcStop(); _lcStart(); } catch { /* silent */ } }
          if (plan.restart) {
            setTimeout(() => {
              try { plugin.stop(); } catch { /* silent */ }
              try { plugin.start(merged); } catch (e: any) { app.error?.(`[options] restart failed: ${e?.message || e}`); }
            }, 300);
          }
        });
      });

      router.get("/status", (_req: any, res: any) => {
        _deviceTouch(_req, res);   // Rev857: "last seen" of a known device (reads never create one)
        res.json({
          revision: PLUGIN_REVISION,
          frontRevision: frontRevision(),   // Rev930: what open visors compare against
          version: PLUGIN_PKG_VERSION,
          product: PRODUCT,   // Rev779: "pypilot" or "generic" (Autopilot Enhanced Visor)
          pypilotVersion: (() => { const v = client?.getValues()?.["ap.version"]; return v == null ? null : String(v); })(),   // Rev727
          host: props.host,
          port: props.port,
          connection: props.connection ?? "pypilot_web",
          n2kAddress: props.n2kAddress ?? null,
          n2kRequestsPerSecond: props.n2kRequestsPerSecond ?? 12,
          // what the connection can carry now, and what is limited and why
          link: linkCapabilities(client),
          // pypilot's own setting: sends its corrected wind in 130306
          n2kOutputWind: props.connection === "nmea2000" ? (client?.getState("n2k.output.wind") ?? null) : null,
          gainGuardOff,
          connected: client?.connected ?? false,
          // Rev260 (Carlos): stricter pong-aware liveness. The visor
          // uses this to grey out engage/nudge/tack BEFORE the sailor
          // can fire a write that would end up rejected with a 500.
          healthy: client?.healthy ?? false,
          maintenance: _maintActive() ? { reason: _maintenance!.reason, sinceMs: _maintenance!.sinceMs } : null,   // Rev742
          lastConnectAt,
          lastDisconnectReason,
          catalogSize: Object.keys(lastCatalog).length,
          publishedPaths: [...publishedSkPaths],
          putHandlersRegistered: [...putHandlersRegistered],
          deltaSentCount,
          lastPingLatencyMs,
          allowWrites: props.allowWrites ?? true,
          allowDirectServo: props.allowDirectServo ?? false,
          nudgeSmall: props.nudgeSmall ?? 1,
          nudgeBig: props.nudgeBig ?? 10,
          absorbProvider: !!apProvider,
          apData: apProvider ? apProvider.data : null,
          enabledPaths: props.enabledPaths || {},
          publishOnlyEssentials: !!props.publishOnlyEssentials,
          sshUser: _sshUser(),
          pypilotLocal: _pypilotIsLocal(),   // Rev707
          sshPasswordSet: !!(props.sshPassword && props.sshPassword.length),
          // Rev676: options moved from the Signal K admin to the visor.
          pypilotAutoApprove: props.pypilotAutoApprove !== false,
          headingFallback: imuFallbackActive,   // Rev696
          headingFallbackPaths: [...imuFallbackOn],   // Rev698
          headingFallbackEnabled: props.headingFallback !== false,
          sessionRecorderEnabled: !!props.sessionRecorderEnabled,
          logCaptureIntervalSec: Math.max(30, Number(props.logCaptureIntervalSec) || 60),
          // Rev93: historian buffer state (count / capacity / oldest+newest ts).
          // Cheap: no sample data returned, just the header. See /history for
          // the actual samples.
          historian: historian ? historian.status() : null,
          // Rev95: KPI snapshot header (computedTs + session start). Full
          // snapshot lives under /stats to avoid bloating /status calls
          // that downstream SK clients poll frequently.
          kpisComputedTs: kpis ? kpis.snapshot().computedTs : null,
        });
      });

      // Rev862 (audit 2026-12-06: each visor asked /status twice, the alarm
      // state, the visor prefs and more, every 5 s - ~100 requests a minute
      // per screen). One answer every 5 s with what the visor polls: the
      // three /status fields its poll reads, the alarm state (what sounds),
      // the shared visor prefs (small: settings + silenced AIS) and a
      // counter that moves when an alarm rule changes, so the rules are
      // asked again only then.
      router.get("/visor/tick", (req: any, res: any) => {
        _deviceTouch(req, res);
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        res.json({
          status: {
            revision: PLUGIN_REVISION,
            frontRevision: frontRevision(),   // Rev930
            healthy: client?.healthy ?? false,
            maintenance: _maintActive() ? { reason: _maintenance!.reason, sinceMs: _maintenance!.sinceMs } : null,
          },
          alarms: alarms ? alarms.snapshot() : null,
          prefs: getVisorPrefs().snapshot(),
          rulesRev: _alarmRulesRev,
        });
      });

      router.get("/paths", (_req: any, res: any) => {
        const items: any[] = [];
        for (const [name, meta] of Object.entries(lastCatalog)) {
          if (RESERVED_PYPILOT_KEYS.has(name)) continue;
          const mapping = mappingFor(name, meta);
          items.push({
            pypilotName: name,
            skPath: mapping.skPath,
            units: mapping.units,
            displayName: mapping.displayName,
            catalog: meta,
            essential: ESSENTIAL_PYPILOT_KEYS.has(name),
            get: `/signalk/v1/api/vessels/self/${mapping.skPath.replace(/\./g, "/")}`,
            put: mapping.putKind === "plain"
              ? `PUT /plugins/${PLUGIN_ID}/raw  {"name":"${name}","value":<value>}`
              : null,
          });
        }
        res.json({
          count: items.length,
          items,
          enabledPaths: props.enabledPaths || {},
          essentials: [...ESSENTIAL_PYPILOT_KEYS],
          publishOnlyEssentials: !!props.publishOnlyEssentials,
        });
      });

      router.get("/catalog", (_req: any, res: any) => {
        res.json(lastCatalog);
      });

      // Rev281 (D3): config backup + restore.
      //   GET  /config/export           - download a JSON bundle of plugin
      //                                   options + persistent pypilot
      //                                   settings. Runtime telemetry is
      //                                   filtered out.
      //   POST /config/import           - accept a bundle previously
      //                                   downloaded from /config/export
      //                                   (or a copy from another boat)
      //                                   and apply it. Returns an audit
      //                                   list with per-key status. The
      //                                   plugin restart to pick up the
      //                                   new pluginOptions is triggered
      //                                   asynchronously - the client
      //                                   should reconnect after ~2 s.
      // Rev813: the boat's PIN layer (boat-pin.ts): the same API as
      // signalk-mareas-ihm's /api/access, here under /access.
      _boatPinOf().registerRoutes(router, "/access");
      // Rev856: "only approved screens steer" (see _helmAllowed). Under
      // /access/, so the guard leaves it alone; the master is checked here.
      router.get("/access/helm-approval", (req: any, res: any) => {
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        _deviceTouch(req, res);
        // approved: this screen may steer now (what the visor greys by).
        res.json({ enabled: _helmApprovalSet(), active: _helmApprovalActive(), approved: _screenMaySteer(req) });
      });
      // Rev857: the boat's devices (master only): name, MAC hint, may steer.
      const _masterOnly = (req: any, res: any): boolean => {
        if (_boatPinOf().allowsMaster(req)) return true;
        res.status(403).json({ ok: false, error: "MASTER_REQUIRED", masterRequired: true });
        return false;
      };
      router.get("/access/devices", (req: any, res: any) => {
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        const me = _deviceTouch(req, res);
        if (!_masterOnly(req, res)) return;
        if (_devicesPrune(_devicesLoad()) > 0) _devicesSave();   // leftovers of a moment go when the list opens
        const out = Object.entries(_devicesLoad()).map(([id, d]) => ({ id, ...d, isMe: id === me }));
        out.sort((a, b) => b.lastMs - a.lastMs);
        res.json(out);
      });
      router.post("/access/devices", (req: any, res: any) => {
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        if (!_skWriteAllowed(req)) { res.status(403).json({ ok: false, error: "SK_LOGIN_REQUIRED" }); return; }
        if (!_masterOnly(req, res)) return;
        const id = String(req.body?.deviceId || "");
        const d = _devicesLoad()[id];
        if (!/^[a-f0-9]{32}$/.test(id) || !d) { res.status(404).json({ ok: false, error: "NO_DEVICE" }); return; }
        if (req.body?.forget === true) { delete _devicesLoad()[id]; _devicesSave(); res.json({ ok: true, forgotten: true }); return; }
        if (typeof req.body?.name === "string") d.name = req.body.name.trim().slice(0, 40) || null;
        if (typeof req.body?.helm === "boolean") d.helm = req.body.helm;
        _devicesSave();
        res.json({ ok: true, device: { id, ...d } });
      });
      // Rev857: what each user did (master only). Days with a file, and one
      // day's entries newest first (optional user filter, "" = no PIN).
      router.get("/access/user-log", (req: any, res: any) => {
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        if (!_masterOnly(req, res)) return;
        const log = _userLogOf();
        const days = log.days();
        const day = /^\d{8}$/.test(String(req.query?.day || "")) ? String(req.query.day) : (days[0] || "");
        const user = typeof req.query?.user === "string" ? req.query.user : undefined;
        const rows = day ? log.read(day, user) : [];
        res.json({ days, day, total: rows.length, entries: rows.slice(-500).reverse() });
      });
      router.get("/access/user-log/download", (req: any, res: any) => {
        if (!_masterOnly(req, res)) return;
        const day = String(req.query?.day || "");
        if (!/^\d{8}$/.test(day)) { res.status(400).json({ error: "day=YYYYMMDD" }); return; }
        const user = typeof req.query?.user === "string" && req.query.user !== "*" ? req.query.user : undefined;
        const rows = _userLogOf().read(day, user);
        const gpx = String(req.query?.format || "") === "gpx";
        const base = `user-log-${day}${user !== undefined ? `-${user.replace(/[^A-Za-z0-9_-]/g, "") || "nopin"}` : ""}`;
        res.setHeader("Content-Disposition", `attachment; filename="${base}.${gpx ? "gpx" : "csv"}"`);
        res.type(gpx ? "application/gpx+xml" : "text/csv").send(gpx ? toGpx(rows, base) : toCsv(rows));
      });
      router.post("/access/helm-approval", (req: any, res: any) => {
        try { res.set("Cache-Control", "no-store"); } catch { /* */ }
        if (!_skWriteAllowed(req)) { res.status(403).json({ ok: false, error: "SK_LOGIN_REQUIRED" }); return; }
        const s = _boatPinOf().session(req);
        if (!s.valid || !s.isMaster) { res.status(403).json({ ok: false, error: "MASTER_REQUIRED" }); return; }
        const on = req.body?.enabled === true || req.body?.enabled === "true";
        _helmApproval = on;
        _pinLocalWrite({ helmApproval: on });
        _diagLog("visor-access", `only approved screens steer: ${on ? "on" : "off"} (by ${s.alias})`);
        res.json({ ok: true, enabled: on, active: _helmApprovalActive() });
      });
      router.get("/config/export", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (!client) { res.status(503).json({ error: "pypilot client not connected" }); return; }
        try {
          const bundle = captureBundle({
            revision: PLUGIN_REVISION,
            props: props as unknown as Record<string, unknown>,
            catalog: client.getCatalog() as unknown as Record<string, { persistent?: boolean; info?: { persistent?: boolean } }>,
            values: client.getValues(),
          });
          const stamp = new Date(bundle.capturedTs).toISOString().replace(/[:.]/g, "-");
          res.setHeader("Content-Disposition",
            `attachment; filename="pypilot-newui-config-${stamp}.json"`);
          res.setHeader("Content-Type", "application/json");
          res.send(JSON.stringify(bundle, null, 2));
        } catch (e: any) {
          res.status(500).json({ error: String(e?.message || e) });
        }
      });
      router.post("/config/import", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        // Rev534 (GPT review 2 #4): importing writes to pypilot and to the
        // plugin options; it needs writes enabled.
        if (!props.allowWrites) { res.status(403).json({ error: "allowWrites disabled" }); return; }
        if (!client) { res.status(503).json({ error: "pypilot client not connected" }); return; }
        const bundle = req.body as ConfigBundle;
        const err = validateBundle(bundle);
        if (err) { res.status(400).json({ error: err }); return; }
        try {
          // Rev538 (GPT review 4 #2): the gains in a backup belong to its
          // profile. Select it FIRST and wait for pypilot to confirm,
          // whatever the key order in the JSON; otherwise the gains land
          // on the profile that happened to be active.
          const wantProfile = bundle.pypilotSettings?.["profile"];
          if (typeof wantProfile === "string" && wantProfile && client.getValues()["profile"] !== wantProfile) {
            try { profileChangeLog.markPlannedWrite(wantProfile, "user", "config import"); } catch { /* silent */ }
            if (!client.set("profile", wantProfile)) { res.status(409).json({ error: `could not select profile '${wantProfile}' - nothing restored` }); return; }
            const t0 = Date.now();
            while (Date.now() - t0 < 3000 && client.getValues()["profile"] !== wantProfile) await new Promise((r) => setTimeout(r, 100));
            if (client.getValues()["profile"] !== wantProfile) { res.status(409).json({ error: `pypilot did not switch to profile '${wantProfile}' - nothing restored` }); return; }
          }
          const audit = applyBundleToPypilot(
            bundle,
            client.getCatalog() as unknown as Record<string, unknown>,
            (k, v) => client!.set(k, v),
            { skipKeys: ["profile"] },
          );
          // Persist plugin-side options too if available.
          let pluginOptionsSaved = false;
          const anyApp = app as any;
          if (bundle.pluginOptions && typeof anyApp.savePluginOptions === "function") {
            try {
              // Rev534: a backup never changes the write permission itself.
              const merged = { ...props, ...bundle.pluginOptions, allowWrites: props.allowWrites };
              anyApp.savePluginOptions(merged, (_e: any) => { /* silent */ });
              pluginOptionsSaved = true;
            } catch { /* silent */ }
          }
          res.json({
            ok: true,
            capturedTs: bundle.capturedTs,
            revision: bundle.revision,
            pluginOptionsSaved,
            audit,
          });
        } catch (e: any) {
          res.status(500).json({ error: String(e?.message || e) });
        }
      });

      // Rev93: telemetry history slice for the Chart tab. Query params:
      //   window=30s | 2m | 10m | 90000    (default 30s, capped at 60m)
      //   paths=headingCmd,rudder,...      (default: all)
      // Response: { count, windowMs, historian:{...status}, samples:[...] }.
      // The samples array is oldest-first and each row includes `ts` plus
      // the requested fields (or all Sample fields if paths is omitted).
      // Rev766 (Carlos): profile linked to each mode. `defaults` is the
      // sailor's choice (saved); `last` is the profile last picked by hand
      // in each mode since Signal K started (this outing), which wins.
      router.get("/mode-profiles", (_req: any, res: any) => {
        res.json({ defaults: props.modeProfiles || {}, last: _modeProfileLast, modes: MODE_PROFILE_MODES, autoProfile: !!props.autoProfileEnabled });
      });
      router.post("/mode-profiles", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const mode = String(req.body?.mode || "");
        if (!MODE_PROFILE_MODES.includes(mode)) return res.status(400).json({ error: "unknown mode" });
        const prof = req.body?.profile;
        const map = { ...(props.modeProfiles || {}) };
        if (typeof prof === "string" && prof.trim()) map[mode] = prof.trim().slice(0, 80);
        else delete map[mode];
        props.modeProfiles = map;
        delete _modeProfileLast[mode];   // a new default starts clean
        try { app.savePluginOptions?.(props, () => { /* noop */ }); } catch { /* silent */ }
        res.json({ defaults: map, last: _modeProfileLast });
      });
      router.post("/mode-profiles/last", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const mode = String(req.body?.mode || "");
        const prof = req.body?.profile;
        if (!MODE_PROFILE_MODES.includes(mode) || typeof prof !== "string" || !prof.trim()) return res.status(400).json({ error: "mode and profile required" });
        _modeProfileLast[mode] = prof.trim().slice(0, 80);
        res.json({ ok: true, last: _modeProfileLast });
      });

      router.get("/history", (req: any, res: any) => {
        if (!historian) {
          res.status(503).json({ error: "historian not initialised" });
          return;
        }
        const windowMs = parseWindowMs(req.query?.window);
        const paths = parseSamplePaths(req.query?.paths);
        // Rev748: past 30 min the 10 s history (2 h).
        const src = windowMs > 30 * 60_000 && historianLong ? historianLong : historian;
        const samples = src.slice(windowMs, paths);
        res.json({
          windowMs,
          count: samples.length,
          paths: paths ?? null,
          historian: historian.status(),
          samples,
        });
      });

      // Rev95: KPI snapshot for the Trip Stats card. Cheap - O(window) at
      // ~60 samples so it can be called on every visor refresh without
      // load. Session numbers accumulate since plugin start / last reset.
      router.get("/stats", (_req: any, res: any) => {
        if (!kpis) {
          res.status(503).json({ error: "kpis not initialised" });
          return;
        }
        res.json(kpis.snapshot());
      });

      // Rev97: Sensor Quality snapshot for the panel in Setup. Cheap -
      // O(watched paths) with ring buffers of at most 60 entries each,
      // so a poll every 3 s from the visor is fine on Pi 4.
      router.get("/quality", (_req: any, res: any) => {
        if (!sensorQuality) {
          res.status(503).json({ error: "sensor quality not initialised" });
          return;
        }
        // Rev324 (Carlos, 2026-09-28): include the shared "ignored"
        // list so the visor renders the same acknowledgments on every
        // device without touching localStorage.
        const snap = sensorQuality.snapshot();
        const ignored = Array.isArray(props.sensorsIgnored) ? props.sensorsIgnored : [];
        res.json({ ...snap, ignored });
      });
      // Rev326 (Carlos, 2026-09-28): OSM tile proxy. Both OpenStreetMap
      // volunteer servers (403 "App not following tile policy") and
      // CartoDB Voyager (watermark "API KEY REQUIRED" since late 2026)
      // reject embedded webapps served over Signal K. Routing tiles
      // through this backend lets us send the User-Agent that OSM's
      // policy requires (self-identifying app string) and centralises
      // caching. Zero external dependencies â€” Node 18+ has fetch built
      // in, browser handles per-tile caching via Cache-Control.
      router.get("/tiles/:z/:x/:y.png", async (req: any, res: any) => {
        const z = parseInt(req.params.z, 10);
        const x = parseInt(req.params.x, 10);
        const y = parseInt(req.params.y, 10);
        if (!Number.isFinite(z) || !Number.isFinite(x) || !Number.isFinite(y)
            || z < 0 || z > 19 || x < 0 || y < 0) {
          res.status(400).json({ error: "bad tile coords" });
          return;
        }
        const url = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
        try {
          const upstream = await fetch(url, {
            headers: {
              "User-Agent": `signalk-pypilot-newui/${PLUGIN_PKG_VERSION || "dev"} (https://github.com/Aitonos/signalk-pypilot-newui)`,
              "Accept": "image/png,image/*;q=0.8",
            },
          });
          if (!upstream.ok) {
            res.status(upstream.status).end();
            return;
          }
          const buf = Buffer.from(await upstream.arrayBuffer());
          res.setHeader("Content-Type", "image/png");
          // Cache 24 h in the browser â€” OSM tiles are effectively
          // immutable within a day; a hard reload still fetches fresh.
          res.setHeader("Cache-Control", "public, max-age=86400, immutable");
          res.send(buf);
        } catch (e: any) {
          res.status(502).json({ error: String(e?.message || e) });
        }
      });

      // Rev324 (Carlos, 2026-09-28): mark/unmark a sensor as ignored
      // in the shared backend list. Body: {path: "...", ignored: bool}.
      router.post("/quality/ignored", (req: any, res: any) => {
        const body = req.body || {};
        const p = typeof body.path === "string" ? body.path.trim() : "";
        const ig = !!body.ignored;
        if (!p) return res.status(400).json({ error: "path required" });
        const current = new Set(Array.isArray(props.sensorsIgnored) ? props.sensorsIgnored : []);
        if (ig) current.add(p); else current.delete(p);
        props.sensorsIgnored = [...current].slice(0, 100);
        try {
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch (e: any) {
          return res.status(500).json({ error: String(e?.message || e) });
        }
        res.json({ ok: true, ignored: props.sensorsIgnored });
      });

      // Rev281: step-response metrics per correction episode. Cheap
      // (returns a fixed-capacity ring buffer, currently up to 20).
      router.get("/episodes", (_req: any, res: any) => {
        if (!episodes) { res.status(503).json({ error: "episodes not initialised" }); return; }
        try {
          const { rateEpisode } = require("./episodes");
          const history = episodes.snapshot().map((ep: any) => ({
            ...ep,
            rating: rateEpisode(ep),
          }));
          res.json({ current: episodes.current(), history });
        } catch (e: any) {
          res.status(500).json({ error: String(e?.message || e) });
        }
      });

      // Rev99: Servo Health snapshot. Same idea - O(1) read of the
      // monitor's precomputed state.
      router.get("/servo-health", (_req: any, res: any) => {
        if (!servoHealth) {
          res.status(503).json({ error: "servo health not initialised" });
          return;
        }
        res.json(servoHealth.snapshot());
      });

      // Rev498: shared visor prefs.
      //   GET  /visor-prefs            - snapshot (+ harborActive, now)
      //   PUT  /visor-prefs            - partial update {aisMode, aisVoice, aisHarborAuto, gustGhost, tapSound, tapSoundType, voiceInfo, voiceAlarms, laylineAngle, laylineWindowS}
      //   POST /visor-prefs/ais-ack    - {mmsi, ttlMs?} silence one target on every device
      //   POST /visor-prefs/ais-unack  - {mmsi} or {mmsi:"all"}
      // Rev525: black box.
      //   GET    /black-box/list           - incidents (newest first)
      //   GET    /black-box/incident/:id   - full incident
      //   POST   /black-box/mark           - {note} sailor's "Mark" button
      //   DELETE /black-box/incident/:id
      router.get("/black-box/list", (_req: any, res: any) => {
        res.json({ recording: !!blackBox?.isRecording(), incidents: blackBox ? blackBox.list() : [] });
      });
      router.get("/black-box/incident/:id", (req: any, res: any) => {
        const inc = blackBox?.get(String(req.params?.id || ""));
        if (!inc) { res.status(404).json({ error: "not found" }); return; }
        // Rev527: ?download=1 saves it as a file (review with an AI, send it).
        if (req.query?.download) res.setHeader("Content-Disposition", `attachment; filename="black-box-${inc.id}.json"`);
        res.json(inc);
      });
      router.post("/black-box/mark", (req: any, res: any) => {
        if (!blackBox) { res.status(503).json({ error: "black box not running" }); return; }
        const note = typeof req.body?.note === "string" ? req.body.note : "";
        const id = blackBox.trigger("mark", note ? `marked: ${note}` : "marked by the sailor");
        res.json({ ok: !!id, id });
      });
      // Rev545: next waypoint of the active route (visor button).
      router.post("/route/next", async (_req: any, res: any) => {
        if (!props.allowWrites) { res.status(403).json({ error: "allowWrites disabled" }); return; }
        try {
          const ok = await _routeAdvance(await app.getCourse(), "manual");
          res.json({ ok });
        } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      // Rev544: the sailor's note (dictated with the phone keyboard).
      router.post("/black-box/note/:id", (req: any, res: any) => {
        const note = typeof req.body?.note === "string" ? req.body.note : "";
        res.json({ ok: !!blackBox?.setNote(String(req.params?.id || ""), note, req.body?.append === true) });
      });
      // Rev528: opened in the visor -> no longer "new" (shared by every device).
      router.post("/black-box/seen/:id", (req: any, res: any) => {
        res.json({ ok: !!blackBox?.markSeen(String(req.params?.id || "")) });
      });
      // Rev646 (Carlos): "Marcar todas como revisadas".
      router.post("/black-box/seen-all", (_req: any, res: any) => {
        res.json({ ok: !!blackBox, marked: blackBox ? blackBox.markAllSeen() : 0 });
      });
      router.delete("/black-box/incident/:id", (req: any, res: any) => {
        if (!props.allowWrites) { res.status(403).json({ error: "allowWrites disabled" }); return; }
        res.json({ ok: !!blackBox?.remove(String(req.params?.id || "")) });
      });
      // Rev522: named rose display presets shared by every device.
      //   GET    /display-presets         - list
      //   PUT    /display-presets         - {name, data} create / overwrite
      //   DELETE /display-presets/:name
      router.get("/display-presets", (_req: any, res: any) => {
        res.json({ presets: getDisplayPresets().list() });
      });
      router.put("/display-presets", (req: any, res: any) => {
        const saved = getDisplayPresets().save(req.body?.name, req.body?.data);
        if (!saved) { res.status(400).json({ error: "invalid name or too many presets" }); return; }
        res.json({ ok: true, preset: saved, presets: getDisplayPresets().list() });
      });
      router.delete("/display-presets/:name", (req: any, res: any) => {
        const ok = getDisplayPresets().remove(decodeURIComponent(String(req.params?.name || "")));
        res.json({ ok, presets: getDisplayPresets().list() });
      });
      router.get("/visor-prefs", (_req: any, res: any) => {
        res.json(getVisorPrefs().snapshot());
      });
      router.put("/visor-prefs", (req: any, res: any) => {
        res.json(getVisorPrefs().update(req.body || {}));
      });
      router.post("/visor-prefs/ais-ack", (req: any, res: any) => {
        const mmsi = String(req.body?.mmsi || "");
        if (!/^\d{6,10}$/.test(mmsi)) { res.status(400).json({ error: "mmsi required" }); return; }
        res.json(getVisorPrefs().ack(mmsi, req.body?.ttlMs));
      });
      // Rev894: a screen whose live stream stayed down over 15 s reports its
      // attempts here, so a browser holding the stream back shows in the log.
      const wsDiags: any[] = [];
      router.post("/visor/ws-diag", (req: any, res: any) => {
        const b = req.body || {};
        const rec = {
          at: new Date().toISOString(),
          ip: String(req.ip || ""),
          gapMs: Number(b.gapMs) || 0,
          fbPreload: b.fbPreload,
          pingMs: b.pingMs,
          ua: String(b.ua || "").slice(0, 160),
          ev: Array.isArray(b.ev) ? b.ev.slice(-30) : [],
        };
        wsDiags.push(rec);
        if (wsDiags.length > 20) wsDiags.shift();
        console.log(`[pypilot-newui] visor live link was down ${Math.round(rec.gapMs / 1000)} s: ${JSON.stringify(rec).slice(0, 1800)}`);
        res.status(204).end();
      });
      router.get("/visor/ws-diag", (_req: any, res: any) => { res.json(wsDiags); });
      router.post("/visor-prefs/ais-unack", (req: any, res: any) => {
        const mmsi = String(req.body?.mmsi || "");
        if (!mmsi) { res.status(400).json({ error: "mmsi required" }); return; }
        res.json(getVisorPrefs().unack(mmsi));
      });

      // Rev501: Firefox on the Pi's own screen - software WebRender.
      //   GET  /firefox-fix  - profiles of THIS host's Firefox + applied flag
      //   POST /firefox-fix  - write the pref into every profile's user.js
      // Only meaningful when Firefox runs on the Signal K host itself
      // (the Pi's own screen), same OS user. Firefox must be restarted.
      router.get("/firefox-fix", (_req: any, res: any) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const profiles = firefoxFixStatus(require("os").homedir());
        res.json({ profiles, applied: profiles.length > 0 && profiles.every((x) => x.applied) });
      });
      router.post("/firefox-fix", (_req: any, res: any) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const profiles = applyFirefoxFix(require("os").homedir());
        app.debug?.(`[firefox-fix] applied to ${profiles.filter((x) => x.applied).length}/${profiles.length} profile(s)`);
        res.json({ profiles, applied: profiles.length > 0 && profiles.every((x) => x.applied) });
      });

      // Rev100: alarm engine endpoints.
      //   GET  /alarms/state    - active alarms + short resolved history
      //   GET  /alarms/rules    - metadata of every rule for the config UI
      //   POST /alarms/ack/:id  - acknowledge one active alarm (silences sound)
      //   POST /alarms/mute/:id - mute the RULE for N minutes (query ?min=15)
      //   POST /alarms/enable/:id  ?on=1|0
      router.get("/alarms/state", (_req: any, res: any) => {
        if (!alarms) { res.status(503).json({ error: "alarms not initialised" }); return; }
        res.json(alarms.snapshot());
      });
      router.get("/alarms/rules", (_req: any, res: any) => {
        if (!alarms) { res.status(503).json({ error: "alarms not initialised" }); return; }
        res.json({ rules: alarms.describe(), lightWind: { kn: props.lightWindKn ?? LIGHT_WIND_DEFAULT_KN, action: props.lightWindAction ?? "warn" } });
      });
      router.post("/alarms/ack/:id", (req: any, res: any) => {
        if (!alarms) { res.status(503).json({ error: "alarms not initialised" }); return; }
        const ok = alarms.ack(String(req.params?.id || ""));
        res.json({ ok, snapshot: alarms.snapshot() });
      });
      router.post("/alarms/mute/:id", (req: any, res: any) => {
        if (!alarms) { res.status(503).json({ error: "alarms not initialised" }); return; }
        const mins = Number(req.query?.min);
        const durMs = isFinite(mins) && mins > 0 ? mins * 60_000 : 15 * 60_000;
        const ok = alarms.mute(String(req.params?.id || ""), durMs);
        if (ok) _alarmRulesRev++;   // Rev862
        res.json({ ok, durationMs: durMs });
      });
      router.post("/alarms/enable/:id", (req: any, res: any) => {
        if (!alarms) { res.status(503).json({ error: "alarms not initialised" }); return; }
        const on = String(req.query?.on ?? "1") !== "0";
        const ok = alarms.setEnabled(String(req.params?.id || ""), on);
        if (ok) _alarmRulesRev++;   // Rev862
        res.json({ ok, enabled: on });
      });
      // Rev342 (Carlos, 2026-09-28): change the severity of one rule
      // and persist the override. Body: {severity: "info"|"warn"|"alarm"}.
      router.post("/alarms/severity/:id", (req: any, res: any) => {
        if (!alarms) return res.status(503).json({ error: "alarms not initialised" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const id = String(req.params?.id || "");
        const sev = String(req.body?.severity || "");
        if (sev !== "info" && sev !== "warn" && sev !== "alarm") {
          return res.status(400).json({ error: "severity must be info | warn | alarm" });
        }
        const ok = alarms.setRuleSeverity(id, sev);
        if (!ok) return res.status(404).json({ error: "unknown rule id" });
        _alarmRulesRev++;   // Rev862
        // Persist the override so it survives a plugin restart.
        try {
          const map = { ...(props.alarmSeverityOverrides || {}) };
          map[id] = sev;
          props.alarmSeverityOverrides = map;
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch (e: any) {
          return res.status(500).json({ error: String(e?.message || e) });
        }
        res.json({ ok: true, id, severity: sev });
      });

      // Rev103: Pypilot Doctor endpoints.
      //   POST /doctor/start ?duration=180  - start a diagnostic session
      //   POST /doctor/cancel               - cancel the current session
      //   GET  /doctor/status               - state + progress + result
      //   POST /doctor/apply/:id            - apply one suggestion
      //   POST /doctor/apply-all            - apply every suggestion
      //   POST /doctor/reset                - clear result, back to idle
      router.post("/doctor/start", (req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        const q = Number(req.query?.duration);
        const dur = isFinite(q) && q > 0 ? q : 180;
        const r = doctor.start(dur);
        res.json({ ...r, status: doctor.status() });
      });
      router.post("/doctor/cancel", (_req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        const r = doctor.cancel();
        res.json({ ...r, status: doctor.status() });
      });
      router.get("/doctor/status", (_req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        res.json(doctor.status());
      });
      router.post("/doctor/apply/:id", async (req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        // Rev645: optional { profileName } for the new profile of the first apply.
        const pn = typeof req.body?.profileName === "string" ? req.body.profileName : undefined;
        const r = await doctor.applySuggestion(String(req.params?.id || ""), pn);
        res.json({ ...r, status: doctor.status() });
      });
      router.post("/doctor/renamed", (req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        const ok = doctor.noteProfileRenamed(String(req.body?.from || ""), String(req.body?.to || ""));
        res.json({ ok, status: doctor.status() });
      });
      router.post("/doctor/apply-all", async (req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        const pn = typeof req.body?.profileName === "string" ? req.body.profileName : undefined;
        const r = await doctor.applyAll(pn);
        res.json({ ...r, status: doctor.status() });
      });
      // Rev121: dismiss one suggestion (user explicitly ignores it).
      router.post("/doctor/dismiss/:id", (req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        const r = doctor.dismissSuggestion(String(req.params?.id || ""));
        res.json({ ...r, status: doctor.status() });
      });
      router.post("/doctor/reset", (_req: any, res: any) => {
        if (!doctor) { res.status(503).json({ error: "doctor not initialised" }); return; }
        doctor.reset();
        res.json({ ok: true, status: doctor.status() });
      });

      // Rev102: Pre-departure autopilot check. Pure aggregation over
      // data already collected by the historian / sensor quality /
      // servo health modules, so no separate sampling budget.
      // Rev706 (#7): with absorbProvider off, another plugin (usually
      // pypilot-autopilot-provider) may hold the SK autopilot. The server
      // keeps the list behind GET /signalk/v2/api/vessels/self/autopilots;
      // app.autopilotApi is internal, so read it defensively.
      const _skAutopilotDevices = (): Record<string, { provider?: string; isDefault?: boolean }> | null => {
        try {
          const devs = app.autopilotApi?.getDevices?.();
          return devs && typeof devs === "object" ? devs : null;
        } catch { return null; }
      };
      const _externalAutopilotLabel = (): string | null => {
        try {
          const devs = _skAutopilotDevices();
          if (!devs) return null;
          const ids = Object.keys(devs).filter((k) => devs[k]?.provider !== PLUGIN_ID);
          if (!ids.length) return null;
          const id = ids.find((k) => devs[k]?.isDefault) || ids[0];
          const prov = devs[id]?.provider;
          return prov && prov !== id ? `${id} (${prov})` : id;
        } catch { return null; }
      };
      const _precheckInputs = () => ({
          connected: !!(client && client.connected),
          disconnectedSinceMs,
          hasAutopilotProvider: !!apProvider,
          autopilotId: apProvider ? "pypilot-newui" : _externalAutopilotLabel(),
          // Rev924 (GitHub #11): say why there is no autopilot, not only that.
          apRegisterProblem: (apProvider ? null
            : typeof (app as any).registerAutopilotProvider !== "function" ? "skTooOld"
            : _apRegisterError ? "failed" : null) as "skTooOld" | "failed" | null,
          apRegisterError: _apRegisterError,
          skVersion: (() => { const v = (app as any).config?.version; return typeof v === "string" ? v : null; })(),
          sample: null,   // prechecks only need aggregate signals
          quality: sensorQuality ? sensorQuality.snapshot() : null,
          servoHealth: servoHealth ? servoHealth.snapshot() : null,
          pypilotHeadingFresh: _pypilotHasHeading(),
          fallbackPaths: [...imuFallbackOn],   // Rev698
          pypilotAccess: (() => { try { return _pypilotAccessReport(); } catch { return null; } })(),   // Rev727
          pypilotVersion: (() => { const v = client?.getValues()?.["ap.version"]; return v == null ? null : String(v); })(),   // Rev731
          // Rev707: other boats - no GPS in compass mode, true heading only,
          // a second autopilot provider.
          apMode: (() => { const m = client?.getValues()?.["ap.mode"]; return typeof m === "string" ? m : null; })(),
          headingTrueAgeMs: (() => {
            try {
              const h = (app as any).getSelfPath?.("navigation.headingTrue");
              const ts = h && typeof h.value === "number" ? Date.parse(h.timestamp) : NaN;
              return isFinite(ts) ? Math.max(0, Date.now() - ts) : null;
            } catch { return null; }
          })(),
          autopilotDevices: _skAutopilotDevices(),
      });
      router.get("/prechecks", (_req: any, res: any) => {
        res.json(runPrechecks(_precheckInputs()));
      });

      // Rev727 (Carlos 2026-11-18, OpenMarine #18): "Capture diagnostic", as
      // in mareas-ihm. One JSON a user can attach to an issue or a forum
      // post: versions, the Autopilot Check, pypilot's Signal K access, who
      // writes the heading, the settings and the last decisions. Nothing
      // personal: no position, no vessel identity, no secrets, public
      // addresses masked (see diagnostic.ts).
      router.get("/diagnostic", (_req: any, res: any) => {
        res.set("Cache-Control", "no-store");
        const now = Date.now();
        const vals = client?.getValues() || {};
        let signalkVersion: string | null = null;
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const path = require("path");
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          signalkVersion = require(path.join(path.dirname(require.main?.filename || ""), "..", "package.json")).version ?? null;
        } catch { /* unknown */ }
        const sources = (p: string) => {
          try {
            const node = (app as any).getSelfPath?.(p);
            if (!node) return null;
            const list: { source: string; ageMs: number | null }[] = [];
            const add = (src: string, ts: string | undefined) => {
              const t = ts ? Date.parse(ts) : NaN;
              list.push({ source: src, ageMs: isFinite(t) ? Math.max(0, now - t) : null });
            };
            if (node.values && typeof node.values === "object") {
              for (const [src, v] of Object.entries(node.values as Record<string, { timestamp?: string }>)) add(src, v?.timestamp);
            } else if (node.$source) add(String(node.$source), node.timestamp);
            return list;
          } catch { return null; }
        };
        let check: unknown = null;
        try { check = runPrechecks(_precheckInputs()); } catch (e: any) { check = { error: String(e?.message || e) }; }
        let access: unknown = null;
        try { access = _pypilotAccessReport(); } catch (e: any) { access = { error: String(e?.message || e) }; }
        res.json({
          capturedAt: new Date(now).toISOString(),
          _note: "Sensitive data removed: no position, no vessel name or MMSI, passwords, PIN and tokens shown as XXXX, public addresses masked. Local network addresses are kept: they are needed to see why pypilot's access fails.",
          plugin: { version: PLUGIN_PKG_VERSION, revision: PLUGIN_REVISION },
          server: {
            signalkVersion,
            node: process.version,
            platform: `${process.platform} ${process.arch}`,
            uptimeS: Math.round(process.uptime()),
          },
          pypilot: {
            host: maskHost(props.host),
            port: props.port,
            local: _pypilotIsLocal(),
            connected: !!client?.connected,
            healthy: client?.healthy ?? false,
            lastConnectAt,
            lastDisconnectReason,
            version: vals["ap.version"] ?? null,
            signalkUid: vals["signalk.uid"] ?? null,
            signalkPeriod: vals["signalk.period"] ?? null,
            mode: vals["ap.mode"] ?? null,
            modes: vals["ap.modes"] ?? null,
            engaged: vals["ap.enabled"] ?? null,
            catalogSize: Object.keys(lastCatalog).length,
          },
          autopilotCheck: check,
          pypilotAccess: access,
          pypilotVersion: (() => { const v = client?.getValues()?.["ap.version"]; return v == null ? null : String(v); })(),   // Rev731
          heading: {
            fallbackEnabled: props.headingFallback !== false,
            fallbackOn: [...imuFallbackOn],
            pypilotHasHeading: _pypilotHasHeading(),
            sources: Object.fromEntries(
              ["navigation.headingMagnetic", "navigation.headingTrue", "navigation.attitude", "navigation.rateOfTurn"]
                .map((p) => [p, sources(p)])),
          },
          signalkAutopilots: _skAutopilotDevices(),
          settings: sanitizeConfig(props),
          log: diagRing.list(),
        });
      });

      // Rev95: reset the session counters. Buffer is untouched so the
      // Chart keeps showing the last 30 min - only the aggregate cards
      // zero out. Idempotent, no body required.
      router.post("/session/reset", (_req: any, res: any) => {
        if (!kpis) {
          res.status(503).json({ error: "kpis not initialised" });
          return;
        }
        kpis.reset();
        // Force one publish so subscribers see the zeroed counters
        // immediately instead of waiting up to 1 s for the next tick.
        try { publishKpiPaths(); } catch { /* silent */ }
        res.json({ ok: true, resetAt: Date.now(), snapshot: kpis.snapshot() });
      });

      // Rev21: expose the current pypilot value cache so the webapp can
      // populate slider positions (gains, calibration inputs, configuration
      // RangeSetting sliders) with the actual values on tab open.
      router.get("/values", (_req: any, res: any) => {
        res.json(client ? client.getValues() : {});
      });

      // Rev21/22: hot-apply enabledPaths (per-path publish toggle) WITHOUT a
      // plugin restart. Uses savePluginOptions to persist. Rev22: verifies
      // the call worked and reports persistence status back to the webapp
      // so a failure is visible in the UI (Carlos: "no se guardan").
      router.post("/publish", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const ep = req.body?.enabledPaths;
        if (!ep || typeof ep !== "object") return res.status(400).json({ error: "enabledPaths object required" });
        props.enabledPaths = ep;
        // Every option, as the other saves do: a list of keys here dropped
        // everything not on it (SSH password, alarms, connection...).
        const settings = { ...props, enabledPaths: ep };
        const hasSave = typeof (app as any).savePluginOptions === "function";
        if (!hasSave) {
          app.error("[publish] app.savePluginOptions is not available; changes are in-memory only");
          return res.json({ ok: true, count: Object.keys(ep).length, persisted: false, warning: "savePluginOptions API missing" });
        }
        try {
          (app as any).savePluginOptions(settings, (err: any) => {
            if (err) {
              app.error(`[publish] savePluginOptions callback error: ${err?.message || err}`);
              return res.json({ ok: true, count: Object.keys(ep).length, persisted: false, warning: String(err?.message || err) });
            }
            app.debug(`[publish] persisted ${Object.keys(ep).length} toggles`);
            res.json({ ok: true, count: Object.keys(ep).length, persisted: true });
          });
        } catch (e: any) {
          app.error(`[publish] savePluginOptions threw: ${e?.message || e}`);
          res.json({ ok: true, count: Object.keys(ep).length, persisted: false, warning: String(e?.message || e) });
        }
      });

      router.get("/scan", async (req: any, res: any) => {
        try {
          const subnet = typeof req.query.subnet === "string" ? req.query.subnet : undefined;
          // Rev656: which subnets and ports were tried, for the "nothing
          // found" message and its prefilled issue report.
          const r = await scanLanReport({ subnet });
          res.json({ subnet: subnet ?? "auto", hits: r.hits, subnets: r.subnets, ports: r.ports, revision: PLUGIN_REVISION, version: PLUGIN_PKG_VERSION });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || String(e) });
        }
      });

      router.put("/raw", (req: any, res: any) => {
        if (!props.allowWrites) {
          return res.status(403).json({ error: "allowWrites is disabled" });
        }
        if (!client || !client.connected) {
          return res.status(503).json({ error: "pypilot not connected" });
        }
        const name = req.body?.name;
        let value = req.body?.value;   // Rev812: a profile name is replaced by pypilot's own
        if (typeof name !== "string") {
          return res.status(400).json({ error: "missing 'name' string" });
        }
        // Rev653: installation settings (the amber ones of the advanced card)
        // need the Technical group unlocked; gains and controls do not.
        if (/^(nmea\.|n2k\.|signalk\.|gps\.filtered\.|imu\.(accel|compass)\.calibration$|servo\.use_eeprom$|servo\.calibration$)/.test(name) && !requireAdmin(req, res)) return;
        // Rev678 (Carlos 2026-11-10): Tune settings too - gains, the pilot
        // type and the RangeSettings of the Tune groups (tack, servo, wind
        // offsets). The visor's own automatic gain changes while sailing
        // downwind say so and pass: a locked screen must not stop them.
        // Rev680: and the profile manager - new, rename, import (a profile
        // write with an origin), delete and reorder (the profiles list).
        // Choosing a profile stays free.
        const tuneKey = GAIN_PATH_RE.test(name) || name === "ap.pilot"
          || (lastCatalog as any)?.[name]?.type === "RangeSetting"
          || name === "profiles" || (name === "profile" && typeof req.body?.origin === "string");
        if (tuneKey && req.body?.auto !== "empopado" && !requireAdmin(req, res)) return;
        // Rev280 (audit T22): previously only `servo.command` was
        // guarded, so a PUT with name="servo.position" or any other
        // direct-servo pypilot key slipped through and moved the rudder
        // without the sailor having enabled allowDirectServo. Any
        // `servo.*` key that pypilot itself treats as a direct
        // steering command must go behind that flag; the gains under
        // `ap.pilot.*.servo.*` are unaffected because they do not
        // share this prefix.
        if (!props.allowDirectServo && DIRECT_SERVO_RE.test(name)) {
          return res.status(403).json({ error: `${name} requires allowDirectServo` });
        }
        // Rev296 (bug D): mark profile writes coming through /raw as
        // "user" so the change log credits them correctly. Any other
        // key falls through unmodified.
        // Rev810: choosing (no origin) a profile pypilot does not have would
        // create it with the gains in use - refused; making one says its origin.
        // Rev812 (GPT F13, SAFETY): the check resolved a repaired name but the
        // ORIGINAL text was sent, so a twice-encoded name passed and pypilot
        // made the phantom profile anyway. Now pypilot's exact name is sent,
        // and with no profile list from this connection nothing is chosen.
        if (name === "profile" && typeof value === "string" && typeof req.body?.origin !== "string") {
          const canon = _canonicalProfile(value);
          if (!canon) {
            res.status(409).json({ error: `profile '${value}' does not exist in pypilot (or its profile list is not known yet)` });
            return;
          }
          value = canon;
        }
        if (name === "profile" && typeof value === "string") {
          // Rev569: the visor says how a NEW profile is being made (Tune
          // fork, New, rename, import) so its history can show it.
          const origin = typeof req.body?.origin === "string" && /^(new|tune|rename|import)$/.test(req.body.origin)
            ? req.body.origin : null;
          try { profileChangeLog.markPlannedWrite(value, "user", origin ? `origin:${origin}` : "PUT /raw"); }
          catch { /* silent */ }
        }
        // Rev568: gain edits from the visor (Tune tab) are the user's.
        if (GAIN_PATH_RE.test(name) && typeof value === "number") {
          try { gainChangeLog.markPlannedWrite(name, value, "user", "Tune"); }
          catch { /* silent */ }
        }
        // Rev381 (Carlos, 2026-10-01): intercept tack-begin via /raw.
        // The frontend tackHandler issues two raw writes:
        //   PUT /raw { name: "ap.tack.direction", value: "port|starboard" }
        //   PUT /raw { name: "ap.tack.state",     value: "begin" }
        // Rev378-380 put the virtual-tack FSM behind the POST /ap/tack/:dir
        // endpoint, but the frontend never calls it â€” the raw path bypassed
        // our provider.tack() entirely (seen in trace-20261001-161853 QA
        // 2026-10-01 16:49: ap.tack.state=begin forwarded to pypilot
        // unchanged, mode stayed "wind" throughout, no virtual-tack).
        // Fix: when a "begin" lands in wind modes and the apProvider is
        // active, re-route it through the FSM and DO NOT forward the raw
        // write to pypilot (otherwise pypilot runs its own buggy wind
        // tack in parallel). The direction write that typically precedes
        // "begin" by a few ms is harmless â€” pypilot stores it but our
        // FSM derives direction from its own argument.
        // Rev382 (Carlos, 2026-10-01): memorise the direction the
        // frontend sends in the ap.tack.direction raw write so the
        // state=begin that follows ~100ms later uses the FRESH value.
        // Rev381 QA on Tunatunes read ap.tack.direction from the
        // pypilot values cache which still carried the previous tack's
        // "starboard" when the user had just pressed "port" â€” the
        // intercept launched the wrong direction (16:58:42 journal).
        if (name === "ap.tack.direction" && (value === "port" || value === "starboard")) {
          (app as any)._pypilotNewuiLastTackDirection = {
            value,
            setAt: Date.now(),
          };
        }
        // Rev534: a raw "none" (cancel) also ends a running virtual tack.
        if (name === "ap.tack.state" && value === "none" && apProvider && apProvider.isVirtualTackActive()) {
          apProvider.cancelVirtualTack("raw tack cancel");
        }
        if (
          name === "ap.tack.state" &&
          value === "begin" &&
          apProvider
        ) {
          const modeStr = String((apProvider as any).data?.mode || "").toLowerCase();
          if (modeStr === "wind" || modeStr === "true wind") {
            const cached = (app as any)._pypilotNewuiLastTackDirection;
            const freshEnough = cached && (Date.now() - cached.setAt) < 1000;
            const dirCache = freshEnough ? cached.value : null;
            // Rev812 (GPT F5, SAFETY): the side is never made up. Only the
            // side written in the last second, or pypilot's echo of it from the
            // last 2 s; otherwise the tack is refused (it defaulted to starboard).
            const dirRaw = (client as any).getValues?.()["ap.tack.direction"];
            const dirAge = (client as any).getValueAgeMs?.("ap.tack.direction");
            const dirEcho = (dirRaw === "port" || dirRaw === "starboard") && typeof dirAge === "number" && dirAge <= 2000 ? dirRaw : null;
            const dir = dirCache || dirEcho;
            if (!dir) {
              return res.status(409).json({ error: "tack refused: no current tack side (send ap.tack.direction first)" });
            }
            // eslint-disable-next-line no-console
            console.log(`[/raw tack intercept] mode=${modeStr} dir=${dir} (cache=${dirCache ?? "n/a"} cache=${dirRaw ?? "n/a"}) â†’ virtual-tack`);
            (apProvider as any)
              .toProviderInterface()
              .tack(dir, (apProvider as any).deviceId)
              .catch((e: any) => {
                // eslint-disable-next-line no-console
                console.log(`[/raw tack intercept] virtual-tack failed: ${e?.message || e}`);
              });
            return res.json({ ok: true, name, value, virtualTack: true });
          }
        }
        // Rev411 (fix J-1, Carlos 2026-10-04): propagate pypilot client
        // refusal. `client.set` returns false when the socket is offline,
        // pypilot core reported offline, last pong is stale (zombie
        // socket) or writes are disabled by config. Reporting 200 OK in
        // those cases told the visor the write landed when it did not.
        if (!client.set(name, value)) {
          return res.status(503).json({
            ok: false,
            error: "pypilot write refused",
            name,
            value,
          });
        }
        res.json({ ok: true, name, value });
      });

      // Emergency valves for when pypilot_web on the Pi Zero starts to
      // choke: pause disconnects our socket without unregistering the
      // plugin, resume opens a fresh one. State/catalog are kept in place.
      // Autopilot control endpoints - proxied through our plugin so writes
      // require the SAME auth as GET /status (which the SK admin session
      // already has). Avoids the extra permission wall that
      // /signalk/v2/api/vessels/self/autopilots/*/* enforces.
      const requireProvider = (res: any) => {
        if (!apProvider) {
          res.status(409).json({ error: "absorbProvider is not enabled - either enable it in Setup, or POST to /raw with e.g. name='ap.enabled'." });
          return false;
        }
        return true;
      };
      // Rev411 (fix J-2, Carlos 2026-10-04): the no-apProvider fallbacks
      // below used to ignore `client.set` boolean. If pypilot was offline
      // the endpoint returned 200 OK even though no byte reached the
      // servo. Each fallback now propagates refusal as 503.
      // Rev812 (Gemini #28, SAFETY): the visor's "leave the manoeuvre on
      // compass" - done here from a FRESH heading, with compass confirmed by
      // pypilot (the visor used its own heading, which has no age).
      router.post("/ap/hold-compass", async (_req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        if (!apProvider) return res.status(503).json({ error: "no autopilot provider" });
        if (!apProvider.data.engaged) return res.json({ ok: true, skipped: "autopilot off" });
        try {
          await apProvider.holdCompass(0, "manoeuvre exit");
          res.json({ ok: true });
        } catch (e: any) { res.status(409).json({ error: e?.message || String(e) }); }
      });
      router.post("/ap/engage", async (_req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        try {
          if (apProvider && String(_req.query?.current || "") === "1") {
            // Rev548: visor AP button - engage in the current mode.
            await apProvider.engageCurrentMode();
          } else if (apProvider) {
            await (apProvider.toProviderInterface() as any).engage(apProvider.deviceId);
          } else if (client?.connected) {
            if (!client.set("ap.enabled", true)) {
              return res.status(503).json({ ok: false, error: "pypilot write refused" });
            }
          } else {
            return res.status(503).json({ error: "not connected" });
          }
          res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
      });
      router.post("/ap/disengage", async (_req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        try {
          if (apProvider) {
            await (apProvider.toProviderInterface() as any).disengage(apProvider.deviceId);
          } else if (client?.connected) {
            if (!client.set("ap.enabled", false)) {
              return res.status(503).json({ ok: false, error: "pypilot write refused" });
            }
          } else {
            return res.status(503).json({ error: "not connected" });
          }
          res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
      });
      router.put("/ap/mode", async (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        const value = req.body?.value;
        if (typeof value !== "string") return res.status(400).json({ error: "value must be a string" });
        try {
          if (apProvider) {
            await (apProvider.toProviderInterface() as any).setMode(value, apProvider.deviceId);
          } else if (client?.connected) {
            if (!client.set("ap.mode", value)) {
              return res.status(503).json({ ok: false, error: "pypilot write refused" });
            }
          } else {
            return res.status(503).json({ error: "not connected" });
          }
          res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
      });
      router.put("/ap/target", async (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        const rad = req.body?.value;
        if (typeof rad !== "number") return res.status(400).json({ error: "value must be a number (radians)" });
        try {
          if (apProvider) {
            await (apProvider.toProviderInterface() as any).setTarget(rad, apProvider.deviceId);
          } else if (client?.connected) {
            if (!client.set("ap.heading_command", rad * 180 / Math.PI)) {
              return res.status(503).json({ ok: false, error: "pypilot write refused" });
            }
          } else {
            return res.status(503).json({ error: "not connected" });
          }
          res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
      });
      router.post("/ap/tack/:direction", async (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        const dir = req.params.direction;
        if (dir !== "port" && dir !== "starboard") return res.status(400).json({ error: "direction must be port or starboard" });
        try {
          if (apProvider) {
            await (apProvider.toProviderInterface() as any).tack(dir, apProvider.deviceId);
          } else if (client?.connected) {
            client.set("ap.tack.direction", dir);
            client.set("ap.tack.state", "begin");
          } else {
            return res.status(503).json({ error: "not connected" });
          }
          res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
      });

      // Rev378 (Carlos, 2026-10-01): virtual-tack observability + cancel.
      // The frontend polls /virtual-tack/status at 2 Hz during a tack
      // in wind modes so it can mask the mode selector while the
      // backend momentarily switches to compass (phase 1). Cancel is
      // called when the sailor taps the orange tack button a second
      // time; the driver rolls back on its next await.
      router.get("/virtual-tack/status", (_req: any, res: any) => {
        if (!apProvider) return res.json({ active: false });
        const vt = (apProvider as any).getVirtualTackState?.();
        if (!vt) return res.json({ active: false });
        // Rev384 (Carlos, 2026-10-01): expose intermediate target +
        // current heading so the sailor can see "where the FSM is
        // trying to steer" vs "where the hull actually is" in real
        // time during a tack. Useful in harbour QA to confirm the
        // intermediate math; useful in sea trial to spot when the
        // boat is lagging.
        const RAD2DEG = 180 / Math.PI;
        const g = vt.geometry;
        const stepRad = g?.intermediatesRad?.[vt.stepIndex];
        const stepDeg = typeof stepRad === "number" ? stepRad * RAD2DEG : null;
        let hNowDeg: number | null = null;
        try {
          const h = (app as any).getSelfPath?.("navigation.headingTrue");
          const v = h?.value;
          if (typeof v === "number") hNowDeg = v * RAD2DEG;
        } catch { /* noop */ }
        res.json({
          // Rev534 (GPT review 2 #8): the real terminal phases.
          active: !["idle", "completed", "cancelled", "failed", "done", "abort"].includes(String(vt.phase)),
          phase: vt.phase,
          direction: vt.direction,
          windMode: vt.windMode,
          stepIndex: vt.stepIndex,
          totalSteps: g?.intermediatesRad?.length ?? 0,
          startedAtMs: vt.startedAtMs,
          elapsedMs: vt.startedAtMs ? Date.now() - vt.startedAtMs : 0,
          angleStartDeg: g ? g.angleStartRad * RAD2DEG : null,
          angleNewDeg: g ? g.angleNewRad * RAD2DEG : null,
          deltaHDeg: g ? g.deltaHRad * RAD2DEG : null,
          hStartDeg: g ? g.hStartRad * RAD2DEG : null,
          hTargetDeg: g ? g.hTargetRad * RAD2DEG : null,
          intermediateDeg: stepDeg,
          headingNowDeg: hNowDeg,
          remainingDeg: (stepDeg !== null && hNowDeg !== null)
            ? Math.abs(((stepDeg - hNowDeg + 540) % 360) - 180)
            : null,
        });
      });
      router.post("/virtual-tack/cancel", (_req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        if (!apProvider) return res.status(503).json({ error: "no ap provider" });
        (apProvider as any).cancelVirtualTack?.();
        res.json({ ok: true });
      });
      // Rev506 (Carlos sea trial 2026-10-18): +-1/+-10 during a virtual
      // tack move its final destination. Body: { deltaDeg } bow-relative,
      // positive = bow to starboard. 409 when no tack is running so the
      // visor falls back to a normal nudge.
      router.post("/virtual-tack/adjust", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        if (!apProvider) return res.status(503).json({ error: "no ap provider" });
        const d = Number(req.body?.deltaDeg);
        if (!Number.isFinite(d) || Math.abs(d) > 30) return res.status(400).json({ error: "deltaDeg must be a number in [-30, 30]" });
        const ok = apProvider.adjustVirtualTack(d * Math.PI / 180);
        if (!ok) return res.status(409).json({ error: "no virtual tack running" });
        res.json({ ok: true });
      });
      // Rev387 (Carlos, 2026-10-01): idempotent start endpoint.
      // Body: { direction: "port"|"starboard", requestId?: string }.
      // The visor Rev388 will use this instead of the two-PUT /raw
      // sequence (ap.tack.direction + ap.tack.state=begin) to eliminate
      // the inter-request race and the maneuver trace confusion.
      router.post("/virtual-tack/start", async (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites is disabled" });
        if (!apProvider) return res.status(503).json({ error: "no ap provider" });
        const dir = req.body?.direction;
        if (dir !== "port" && dir !== "starboard") {
          return res.status(400).json({ error: "direction must be 'port' or 'starboard'" });
        }
        const requestId = typeof req.body?.requestId === "string" ? req.body.requestId : null;
        // Rev416 (Carlos sea trial 2026-10-04, obs #12): accept an
        // optional `finalAngleRad` so the visor can trim the destination
        // AWA (closer-hauled or bear-away) at tack-time. Values outside
        // (-Ï€, Ï€] or non-finite are discarded by startVirtualTack.
        const rawFinalAngle = req.body?.finalAngleRad;
        const finalAngleRadOverride =
          typeof rawFinalAngle === "number" && Number.isFinite(rawFinalAngle)
            ? rawFinalAngle : null;
        try {
          const r = await (apProvider as any).startVirtualTack({
            direction: dir,
            requestId,
            finalAngleRadOverride,
            confirmLongJibe: req.body?.confirmLongJibe === true,
          });
          res.json(r);
        } catch (e: any) {
          // Rev511: 428 (not 409, which the visor retries) so the visor
          // asks the sailor before a long-way gybe.
          if (e?.code === "confirm_long_jibe") {
            return res.status(428).json({ error: e.message, code: e.code, deltaDeg: e.deltaDeg });
          }
          // Rev857 (QA 2026-12-05 23:49:37): 409 only for "a tack is still
          // closing" - the visor retries that for 5 s. Anything else (pilot
          // in compass, off, no fresh wind or heading) will not change by
          // waiting: 422, no retries, and the visor says why.
          const msg = e?.message || String(e);
          const refusal = vtStartRefusal(msg);
          res.status(refusal.status).json({ error: msg, code: refusal.code });
        }
      });

      router.post("/pause", (_req: any, res: any) => {
        try {
          // Rev280 (audit T24): mark the intent so the reconnect
          // watchdog does not immediately undo a deliberate pause.
          // Cleared by /resume and by a plugin restart.
          (app as any)._pypilotNewuiPausedByUser = true;
          client?.pause();
          app.setPluginStatus(`${PLUGIN_REVISION} - paused (manual)`);
          res.json({ ok: true, state: "paused" });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || String(e) });
        }
      });
      router.post("/resume", (_req: any, res: any) => {
        try {
          (app as any)._pypilotNewuiPausedByUser = false;
          client?.resume();
          res.json({ ok: true, state: "resuming" });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || String(e) });
        }
      });

      // Rev55: restart pypilot on the TinyPilot via SSH password auth.
      // Credentials come from plugin config (sshUser + sshPassword). Uses
      // the ssh2 npm package - no reliance on external ssh/sshpass binaries.
      // Falls back to local socket reconnect if credentials are missing
      // or the SSH connection fails.
      router.post("/restart-pypilot", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const host = props.host;
        const sshUser = _sshUser();
        const sshPassword = props.sshPassword || "";
        // Rev66: runit on the TinyPilot. Rev707: systemd on OpenPlotter /
        // Raspberry Pi OS, where `sv` does not exist and every step used to
        // fail behind `|| true` while the visor said "restarted".
        const restartCmd = pypilotRestartCommand("all");
        // `doReconnect` is defined at the router scope (Rev66) and reused by
        // /restart-pypilot, /debug-cmd and the watchdog.
        if (!sshPassword || !host) {
          doReconnect();
          return res.status(202).json({
            ok: false,
            method: "reconnect-only",
            hint: !host
              ? "pypilot's address isn't set, so it can't be restarted over SSH (Setup > Connection). Meanwhile the connection was restarted."
              : "SSH password not set. Open Plugin Config in SK Admin (or the Setup tab) and fill 'SSH password'. Meanwhile the local socket was reconnected.",
          });
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { Client } = require("ssh2");
          const conn = new Client();
          const runOnce = () => new Promise<{ ok: boolean; out: string; code?: number }>((resolve) => {
            let settled = false;
            const finish = (r: { ok: boolean; out: string; code?: number }) => {
              if (settled) return;
              settled = true;
              try { conn.end(); } catch {}
              resolve(r);
            };
            conn.on("ready", () => {
              conn.exec(restartCmd, { pty: true }, (err: any, stream: any) => {
                if (err) { finish({ ok: false, out: err.message }); return; }
                let out = "";
                let truncated = false;
                stream.on("close", (code: number) => finish({ ok: code === 0, out, code }));
                // Rev579 (GPT audit B05): cap what is kept while the command
                // runs; a chatty command no longer grows memory unbounded.
                const keep = (data: Buffer) => {
                  if (out.length < SSH_OUT_MAX) out += data.toString().slice(0, SSH_OUT_MAX - out.length);
                  else if (!truncated) { truncated = true; out += "\n[output truncated]"; }
                };
                stream.on("data", keep);
                stream.stderr.on("data", keep);
                // If sudo prompts for a password on stdin (NOPASSWD not
                // configured), feed the SSH password again. Works on many
                // TinyCore setups where the same password is used for both.
                setTimeout(() => { try { stream.write(sshPassword + "\n"); } catch {} }, 300);
              });
            });
            conn.on("error", (err: any) => finish({ ok: false, out: `ssh: ${err?.message || err}` }));
            conn.on("timeout", () => finish({ ok: false, out: "ssh timeout" }));
            try {
              conn.connect({
                host, port: 22, username: sshUser, password: sshPassword,
                readyTimeout: 8000,
                tryKeyboard: true,
                hostVerifier: _hostVerifier(host),
              });
              conn.on("keyboard-interactive", (_n: any, _i: any, _l: any, _p: any, finish2: any) => {
                finish2([sshPassword]);
              });
            } catch (e: any) { finish({ ok: false, out: e?.message || String(e) }); }
          });
          const r = await runOnce();
          if (r.ok) {
            setTimeout(doReconnect, 3000);
            return res.json({ ok: true, method: "ssh", detail: r.out.slice(0, 400) });
          }
          doReconnect();
          return res.status(202).json({
            ok: false,
            method: "reconnect-only",
            hint: `SSH to ${sshUser}@${host} failed (check password + user). Local socket was reconnected.`,
            detail: r.out.slice(0, 400),
          });
        } catch (e: any) {
          doReconnect();
          return res.status(500).json({ error: e?.message || String(e) });
        }
      });

      // Rev63 / 2.0.0: Debug console. A whitelist of preset commands
      // executed over the same ssh2 session as /restart-pypilot. The
      // whitelist is CLOSED - the endpoint refuses any command not in
      // DEBUG_PRESETS below, so a leaked JWT cannot be used to run
      // arbitrary shell on the TinyPilot. Requires allowWrites.
      const DEBUG_PRESETS: Record<string, string> = {
        "logs.pypilot":      "journalctl -u pypilot -n 200 --no-pager 2>&1 || (test -f /var/log/pypilot.log && tail -n 200 /var/log/pypilot.log) || echo 'no journal / no logfile'",
        "logs.pypilot_web":  "journalctl -u pypilot_web -n 200 --no-pager 2>&1 || echo 'no pypilot_web unit'",
        "logs.follow":       "(journalctl -u pypilot --since '30 seconds ago' --no-pager 2>/dev/null || (test -f /var/log/pypilot.log && tail -n 30 /var/log/pypilot.log) || echo 'no journal / no logfile - follow disabled')",
        "dmesg.tail":        "dmesg 2>&1 | tail -100",
        "top.snapshot":      "top -bn1 2>&1 | head -20",
        "uptime":            "uptime && cat /proc/loadavg",
        "df":                "df -h 2>&1",
        // Rev66 / 2.0.4: `pypilot --version` starts the full pypilot
        // process and never exits cleanly on TinyCore + pypilot 2021 -
        // every click of this preset left a python zombie holding I2C
        // and TCP resources. Wrap with `timeout 3` so the exec is killed
        // after 3 s, then fall back to reading the packaged version
        // file. Also `python3 -c 'import pypilot; print(pypilot.__version__)'`
        // as belt-and-braces.
        "pypilot.version":   "timeout 3 python3 -c 'import pypilot; print(getattr(pypilot, \"__version__\", \"n/a\"))' 2>/dev/null || (test -d /tmp/tcloop/pypilot && ls -1 /tmp/tcloop/pypilot/usr/local/lib/python3.8/site-packages/pypilot*/version* 2>/dev/null | head -1 | xargs -I{} cat {} 2>/dev/null) || (test -f /tmp/tcloop/pypilot/usr/local/lib/python3.8/site-packages/pypilot/dist_data/version.py && cat /tmp/tcloop/pypilot/usr/local/lib/python3.8/site-packages/pypilot/dist_data/version.py) || (find /usr/local/lib/python3.8/site-packages -maxdepth 2 -name 'pypilot*.dist-info' 2>/dev/null | head -1) || echo 'unknown'",
        // Rev66 / 2.0.4: piCore uses runit, not systemd. `sudo sv
        // restart /etc/sv/pypilot_web` is the correct clean-restart
        // primitive - it TERMs the child, waits, then supervise brings
        // it back up. Scoped to the web unit so the AP core keeps
        // steering. Kept as an advanced preset in the Debug console
        // (the Emergency triad simplified to 2 levels: RESTART pypilot
        // + reboot Pi).
        "restart.web":       pypilotRestartCommand("web"),   // Rev707: runit or systemd
        "reboot.pi":         "sudo reboot",
        // Rev732: load the Python packages the TinyPilot 0.71 image has on
        // the SD card but never loads (pypilot cannot reach Signal K).
        "fix.tinypilot071":  tinypilot071FixCommand(),
        // Rev113 / Rev114 (Carlos feedback on piCore + BusyBox): all
        // extras now have BusyBox-safe fallbacks. TinyCore ships busybox
        // free/ifconfig/iw and lacks ip/iwconfig/vcgencmd/journalctl.
        "free":              "free 2>&1",
        "ps.pypilot":        "ps -ef 2>&1 | grep -E 'pypilot|python' | grep -v grep",
        "ip":                "(ip -brief a 2>/dev/null || ifconfig 2>&1) && echo && (ip route 2>/dev/null || route -n 2>&1)",
        "iwconfig":          "(iwconfig 2>/dev/null || iw dev 2>/dev/null || echo 'no wireless tools on this host')",
        "temp":              "(vcgencmd measure_temp 2>/dev/null || (test -r /sys/class/thermal/thermal_zone0/temp && awk '{printf \"CPU %.1f C\\n\", $1/1000}' /sys/class/thermal/thermal_zone0/temp) || echo 'no thermal sensor')",
        "who":               "who 2>&1 && echo && (last -H 2>/dev/null | head -6 || echo 'last not available')",
      };
      // Rev113: extracted SSH helper - runs one shell command via the
      // saved SSH credentials, with a 30 s hard timeout, and returns
      // { ok, stdout, code, elapsedMs }. Used by both /debug-cmd (with
      // whitelisted presets) and /ssh-exec (with the user's own
      // command from the interactive console).
      // Rev734: raw = no pty and no password typed in (for commands whose
      // output is kept, like the backup: sudo -n needs no password, and a pty
      // could echo it into the output).
      async function _runSsh(cmd: string, timeoutMs: number = 30000, opts: { raw?: boolean } = {}):
        Promise<{ ok: boolean; stdout: string; code?: number; elapsedMs: number; error?: string }>
      {
        const sshUser = _sshUser();
        const sshPassword = props.sshPassword || "";
        const sshMissing = _sshUnavailable();
        if (sshMissing) {
          return { ok: false, stdout: "", elapsedMs: 0, error: sshMissing };
        }
        const t0 = Date.now();
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { Client } = require("ssh2");
          const conn = new Client();
          const result = await new Promise<{ ok: boolean; stdout: string; code?: number }>((resolve) => {
            let settled = false;
            const finish = (r: { ok: boolean; stdout: string; code?: number }) => {
              if (settled) return;
              settled = true;
              try { conn.end(); } catch {}
              resolve(r);
            };
            const killTimer = setTimeout(() => finish({ ok: false, stdout: `timeout ${timeoutMs}ms` }), timeoutMs);
            conn.on("ready", () => {
              conn.exec(cmd, opts.raw ? {} : { pty: true }, (err: any, stream: any) => {
                if (err) { clearTimeout(killTimer); finish({ ok: false, stdout: err.message }); return; }
                let out = "";
                let truncated = false;
                stream.on("close", (code: number) => { clearTimeout(killTimer); finish({ ok: code === 0, stdout: out, code }); });
                // Rev579 (GPT audit B05): cap what is kept while the command
                // runs; a chatty command no longer grows memory unbounded.
                const keep = (data: Buffer) => {
                  if (out.length < SSH_OUT_MAX) out += data.toString().slice(0, SSH_OUT_MAX - out.length);
                  else if (!truncated) { truncated = true; out += "\n[output truncated]"; }
                };
                stream.on("data", keep);
                stream.stderr.on("data", keep);
                if (!opts.raw) setTimeout(() => { try { stream.write(sshPassword + "\n"); } catch {} }, 300);
              });
            });
            conn.on("error", (err: any) => { clearTimeout(killTimer); finish({ ok: false, stdout: `ssh: ${err?.message || err}` }); });
            conn.on("timeout", () => { clearTimeout(killTimer); finish({ ok: false, stdout: "ssh timeout" }); });
            try {
              conn.connect({
                host: props.host, port: 22,
                username: sshUser, password: sshPassword,
                readyTimeout: 8000, tryKeyboard: true,
                hostVerifier: _hostVerifier(props.host),
              });
              conn.on("keyboard-interactive", (_n: any, _i: any, _l: any, _p: any, finish2: any) => {
                finish2([sshPassword]);
              });
            } catch (e: any) { clearTimeout(killTimer); finish({ ok: false, stdout: e?.message || String(e) }); }
          });
          return { ...result, elapsedMs: Date.now() - t0 };
        } catch (e: any) {
          return { ok: false, stdout: e?.message || String(e), elapsedMs: Date.now() - t0, error: "ssh_setup_failed" };
        }
      }

      // ============================================================
      // Rev138 (Carlos): Pi Zero log capture
      // ============================================================
      // piCore keeps /var/log entirely in tmpfs, so the moment we hard
      // reset the Pi Zero we lose every log line from the previous
      // session. This module polls the TinyPilot via SSH, tails the
      // pypilot / pypilot_web / pypilot_hat logs, dedupes the lines
      // it already saved, and appends the new ones to a daily file
      // in this plugin's data directory (persistent on the Pi 5).
      const LOG_CAPTURE_SOURCES = [
        "/var/log/pypilot/current",
        "/var/log/pypilot_web/current",
        "/var/log/pypilot_hat/current",
      ];
      function _lcHash(s: string): string {
        // FNV-1a 32-bit - short and stable, no crypto needed.
        let h = 0x811c9dc5;
        for (let i = 0; i < s.length; i += 1) {
          h ^= s.charCodeAt(i);
          h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return h.toString(16);
      }
      function _lcTodayPath(): string {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const path = require("path");
        const dir = path.join(app.getDataDirPath ? app.getDataDirPath() : ".", "pizero-logs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        try { fs.mkdirSync(dir, { recursive: true }); } catch {}
        const d = new Date();
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return path.join(dir, `pizero-${yyyy}${mm}${dd}.log`);
      }
      async function _lcTick(): Promise<void> {
        try {
          if (!props.host || !(props.sshPassword && props.sshPassword.length)) {
            logCaptureLastError = "SSH not configured";
            return;
          }
          const marker = "===LC:SRC===";
          const cmd = LOG_CAPTURE_SOURCES.map(
            (p) => `echo "${marker}${p}"; tail -n 500 ${p} 2>/dev/null || echo "(missing)"`
          ).join("; ");
          const r = await _runSsh(cmd, 15000);
          if (!r.ok) {
            logCaptureLastError = `ssh failed: ${r.stdout.slice(0, 200)}`;
            return;
          }
          const chunks: Record<string, string[]> = {};
          let currentSrc = "";
          for (const raw of r.stdout.split("\n")) {
            const line = raw.replace(/\r$/, "");
            if (line.startsWith(marker)) {
              currentSrc = line.substring(marker.length).trim();
              chunks[currentSrc] = [];
              continue;
            }
            if (currentSrc) chunks[currentSrc].push(line);
          }
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const fs = require("fs");
          let appended = 0;
          const outFile = _lcTodayPath();
          const newLines: string[] = [];
          for (const src of Object.keys(chunks)) {
            const lines = chunks[src].filter((l) => l && l !== "(missing)");
            if (lines.length === 0) continue;
            const lastHash = logCaptureLastLineHash[src];
            let startIdx = 0;
            if (lastHash) {
              // Find lastHash in the freshly tailed chunk; anything
              // after it is new. If not found, log rotated or was
              // truncated -> take everything.
              for (let i = lines.length - 1; i >= 0; i -= 1) {
                if (_lcHash(lines[i]) === lastHash) { startIdx = i + 1; break; }
                if (i === 0) startIdx = 0;
              }
            }
            const fresh = lines.slice(startIdx);
            if (fresh.length === 0) continue;
            // Rev149 (Carlos): tag each line with the parent directory
            // instead of the file basename. All three logs are named
            // "current" (svlogd convention) so the previous prefix
            // showed [current] for everything - useless when reviewing
            // the aggregated file. Now: [pypilot], [pypilot_web],
            // [pypilot_hat].
            const parts = src.split("/");
            const tag = parts.length >= 2 ? parts[parts.length - 2] : (parts[0] || "log");
            for (const l of fresh) newLines.push(`[${tag}] ${l}`);
            logCaptureLastLineHash[src] = _lcHash(lines[lines.length - 1]);
          }
          if (newLines.length > 0) {
            const payload = newLines.join("\n") + "\n";
            fs.appendFileSync(outFile, payload);
            appended = Buffer.byteLength(payload, "utf8");
            logCaptureTailBuffer.push(...newLines);
            if (logCaptureTailBuffer.length > LOG_CAPTURE_TAIL_MAX) {
              logCaptureTailBuffer = logCaptureTailBuffer.slice(-LOG_CAPTURE_TAIL_MAX);
            }
          }
          logCaptureLastRunTs = Date.now();
          logCaptureLastAppendedBytes = appended;
          logCaptureLastError = null;
          // Rev176 (Carlos): persist the per-source lastHash map every
          // successful poll so a plugin restart resumes from the same
          // cursor instead of re-injecting the entire tail.
          _lcSaveState();
        } catch (e: any) {
          logCaptureLastError = e?.message || String(e);
        }
      }
      function _lcStart(): void {
        if (logCaptureTimer) return;
        // Rev176 (Carlos): restore the persisted dedupe cursors first so
        // the first tick after a restart already knows where the last
        // run left off.
        _lcLoadState();
        const intervalSec = Math.max(30, Number(props.logCaptureIntervalSec) || 60);
        // Fire once immediately (best-effort) then on a cadence.
        _lcTick().catch(() => {});
        logCaptureTimer = setInterval(() => { _lcTick().catch(() => {}); }, intervalSec * 1000);
        app.debug?.(`[log-capture] started (interval ${intervalSec}s)`);
      }
      function _lcStop(): void {
        if (!logCaptureTimer) return;
        clearInterval(logCaptureTimer);
        logCaptureTimer = null;
        app.debug?.("[log-capture] stopped");
      }
      // Auto-start on plugin boot if config says so.
      if (props.logCaptureEnabled) _lcStart();


      // ============================================================
      // Rev651 (Carlos 2026-11-07): daily settings backup, in a folder the
      // sailor can see: ~/Backups-pypilot-newui on the Signal K Raspberry
      // (server clock, server disk). See settings-backup.ts for contents.
      //   GET  /backup/status          - folder, copies, last one, due flags
      //   POST /backup/now             - make today's copy now
      //   GET  /backup/download/:name  - one copy ("latest" = newest)
      // ============================================================
      let _bkLastError: string | null = null;
      let _bkLastTinypilot: string | null = null;
      let _bkBusy = false;
      const _bkStatePath = () => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "backup-state.json");
      const _bkState = (): { lastDownloadTs?: number } => { try { return JSON.parse(require("fs").readFileSync(_bkStatePath(), "utf8")) || {}; } catch { return {}; } };
      const _bkReadData = (rel: string): unknown => {
        try {
          const txt = require("fs").readFileSync(require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", rel), "utf8");
          try { return JSON.parse(txt); } catch { return txt; }
        } catch { return null; }
      };
      // Rev745 (Carlos): keep the passwords and keys (wifi, TinyPilot, SSH) in
      // the backup or not - asked when a backup is made, remembered for the
      // automatic daily copy (default: not kept).
      const _bkSecretsFile = () => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "backup-secrets.json");
      const _bkKeepSecrets = (): boolean => { try { return JSON.parse(require("fs").readFileSync(_bkSecretsFile(), "utf8"))?.keep === true; } catch { return false; } };
      const _bkSetKeepSecrets = (keep: boolean): void => { try { require("fs").writeFileSync(_bkSecretsFile(), JSON.stringify({ keep })); } catch { /* silent */ } };
      async function _bkRun(): Promise<{ ok: boolean; name?: string; error?: string }> {
        if (_bkBusy) return { ok: false, error: "a backup is already being made" };
        _bkBusy = true;
        try {
          let config: unknown = null;
          if (client) {
            config = captureBundle({
              revision: PLUGIN_REVISION,
              props: props as unknown as Record<string, unknown>,
              catalog: client.getCatalog() as unknown as Record<string, { persistent?: boolean; info?: { persistent?: boolean } }>,
              values: client.getValues(),
            });
          }
          // pypilot's own files hold every profile's gains; best effort.
          let tinypilot: { files: Record<string, string>; error?: string } = { files: {} };
          if (!_sshUnavailable()) {
            const keep = _bkKeepSecrets();
            const r = await _runSsh(tinypilotCopyCommand(keep), 30000, { raw: true });
            tinypilot = r.ok || r.stdout.includes("===PNU:FILE===")
              ? { files: parseTinypilotFiles(r.stdout) }
              : { files: {}, error: (r.error || r.stdout || "ssh failed").slice(0, 200) };
            if (!keep && tinypilot.files["networking.txt"]) tinypilot.files["networking.txt"] = blankWifiKeys(tinypilot.files["networking.txt"]);
            (tinypilot as any).secrets = keep;
          } else tinypilot.error = "SSH not configured: only the active profile is in this copy";
          _bkLastTinypilot = tinypilot.error || null;
          const content = {
            kind: "pypilot-newui-backup",
            version: 1,
            createdTs: Date.now(),
            revision: PLUGIN_REVISION,
            config,
            plugin: {
              visorPrefs: _bkReadData("visor-prefs.json"),
              displayPresets: _bkReadData("display-presets.json"),
              servoBaseline: _bkReadData("servo-baseline.json"),
              gainWatchdogLease: _bkReadData("gain-watchdog/lease.json"),
            },
            tinypilot,
          };
          const info = writeBackup(backupDir(), new Date(), content);
          // Rev663 (Carlos 2026-11-09): ~/Backups-pypilot-newui is outside
          // ~/.signalk, so whole-server backup tools (signalk-backup, the
          // Signal K admin's own backup) never saw it - and it is the only
          // place with pypilot.conf (every profile's gains). The latest copy
          // also goes into the plugin's data dir, which they do include.
          try { writeLatestCopy(app.getDataDirPath ? app.getDataDirPath() : ".", content); }
          catch (e: any) {
            // eslint-disable-next-line no-console
            console.log(`[backup] latest copy in the data dir failed: ${e?.message || e}`);
          }
          _bkLastError = null;
          // eslint-disable-next-line no-console
          console.log(`[backup] ${info.name} written (${Math.round(info.size / 1024)} KB)${tinypilot.error ? " - " + tinypilot.error : ""}`);
          return { ok: true, name: info.name };
        } catch (e: any) {
          _bkLastError = String(e?.message || e);
          return { ok: false, error: _bkLastError };
        } finally { _bkBusy = false; }
      }
      // Today's copy is made the first time the hourly check finds it
      // missing, so a Pi that is off at night still gets one per day.
      const _bkCheck = () => {
        const fs2 = require("fs");
        const p2 = require("path");
        const todayMissing = !fs2.existsSync(p2.join(backupDir(), dayName(new Date())));
        // Rev663: also when the copy inside ~/.signalk is missing (first start).
        const latestMissing = !fs2.existsSync(p2.join(app.getDataDirPath ? app.getDataDirPath() : ".", LATEST_COPY_NAME));
        if (todayMissing || latestMissing) _bkRun().catch(() => { /* next hour */ });
      };
      setTimeout(_bkCheck, 60_000).unref?.();
      setInterval(_bkCheck, 3600_000).unref?.();
      router.get("/backup/status", (_req: any, res: any) => {
        const list = listBackups(backupDir());
        const st = _bkState();
        const now = new Date();
        const last = list[0] || null;
        const lastDl = typeof st.lastDownloadTs === "number" ? new Date(st.lastDownloadTs) : null;
        // Rev742: each copy says whether it is complete (TinyPilot files and
        // the wifi) and carries its note.
        const copies = list.map((c: any) => {
          const f = require("path").join(backupDir(), c.name);
          let complete: "full" | "nowifi" | "nossh" = "nossh";
          try {
            const files = JSON.parse(require("fs").readFileSync(f, "utf8"))?.tinypilot?.files || {};
            complete = files["pypilot.conf"] ? (files["networking.txt"] ? "full" : "nowifi") : "nossh";
          } catch { /* unreadable: nossh */ }
          return { ...c, complete, note: _noteOf(f) };
        });
        res.json({
          dir: backupDir(),
          keep: BACKUP_KEEP,
          count: list.length,
          copies,
          last,
          ageHours: last ? (Date.now() - last.ts) / 3600_000 : null,
          stale: !last || Date.now() - last.ts > 2 * 86400_000,
          lastDownloadTs: st.lastDownloadTs ?? null,
          // Once a month: due when nothing was downloaded this calendar month.
          downloadDue: !lastDl || lastDl.getFullYear() !== now.getFullYear() || lastDl.getMonth() !== now.getMonth(),
          busy: _bkBusy,
          lastError: _bkLastError,
          tinypilotNote: _bkLastTinypilot,
        });
      });
      router.post("/backup/now", async (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;   // Rev653
        if (typeof req.body?.secrets === "boolean") _bkSetKeepSecrets(req.body.secrets);   // Rev745
        res.json(await _bkRun());
      });
      // ---- Rev668 (Carlos 2026-11-09): restore pypilot from a copy ----
      //   GET  /backup/restore/preview/:name  - what the copy would restore
      //   POST /backup/restore {name, installation} - start (admin PIN,
      //        writes allowed, pypilot connected, autopilot OFF)
      //   GET  /backup/restore/status         - progress / result
      // Goes through pypilot profile by profile (settings-restore.ts); the
      // profile active before is selected again at the end.
      type RestoreJob = { running: boolean; name: string; total: number; done: number; current: string | null;
        errors: string[]; startedTs: number; finishedTs: number | null; aborted: string | null; installationApplied: number };
      let _restoreJob: RestoreJob | null = null;
      const _readBackupFile = (name: string): any | null => {
        let n = name;
        if (n === "latest") n = listBackups(backupDir())[0]?.name || "";
        if (!isBackupName(n)) return null;
        try { return JSON.parse(require("fs").readFileSync(require("path").join(backupDir(), n), "utf8")); } catch { return null; }
      };
      const _restorePlanFor = (name: string, installation: boolean) => {
        const b = _readBackupFile(name);
        const confText = b?.tinypilot?.files?.["pypilot.conf"];
        if (typeof confText !== "string" || !client) return null;
        return planRestore(parsePypilotConf(confText), client.getCatalog() as unknown as Record<string, CatalogEntry>, installation);
      };
      // Rev812 (GPT F8/F21): a card copy stops pypilot for up to 40 min. It
      // needs positive, CURRENT evidence that the boat is moored and the
      // pilot off: a fresh SOG under 0.5 m/s (~1 kn, as Rev745) and a pilot state from this
      // connection (an unknown speed or state is refused, not assumed).
      let _sdReserved = false;
      const _sdNotSafeWhy = (): string | null => {
        const sog = freshSk(app.getSelfPath("navigation.speedOverGround"), 10_000);
        if (sog === null) return "no current boat speed: cannot confirm the boat is moored";
        if (sog >= 0.5) return `the boat is moving (${(sog * 1.94384).toFixed(1)} kn): make the copy moored`;
        const en = client && typeof (client as any).getState === "function" ? (client as any).getState("ap.enabled") : undefined;
        if (en === undefined && !apProvider) return "the autopilot state is not known yet";
        if (_apEngagedNow()) return "the autopilot is engaged - disengage it first";
        return null;
      };
      const _apEngagedNow = (): boolean => {
        const pv = client ? client.getValues() as Record<string, unknown> : {};
        return apProvider ? !!apProvider.data.engaged : (pv["ap.enabled"] === true || pv["ap.enabled"] === 1);
      };
      router.get("/backup/restore/preview/:name", (req: any, res: any) => {
        if (!client) { res.status(503).json({ error: "pypilot not connected" }); return; }
        const plan = _restorePlanFor(String(req.params?.name || ""), false);
        if (!plan) { res.status(404).json({ error: "no pypilot.conf in that copy" }); return; }
        const existing = (client.getValues() as any)["profiles"];
        res.json({
          profiles: plan.profiles.map((p) => ({ name: p.name, keys: Object.keys(p.values).length, exists: Array.isArray(existing) && existing.includes(p.name) })),
          installationKeys: Object.keys(plan.installation),
          skipped: plan.skipped,
          staleProfiles: plan.staleProfiles,
          activeProfile: (client.getValues() as any)["profile"] ?? null,
          engaged: _apEngagedNow(),
        });
      });
      router.get("/backup/restore/status", (_req: any, res: any) => {
        res.json(_restoreJob || { running: false });
      });
      router.post("/backup/restore", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        if (!props.allowWrites) { res.status(403).json({ error: "allowWrites disabled" }); return; }
        if (!client || !client.connected) { res.status(503).json({ error: "pypilot not connected" }); return; }
        if (_restoreJob?.running) { res.status(409).json({ error: "a restore is already running" }); return; }
        if (_sdJob?.running || _imgJob?.running) { res.status(409).json({ error: "another backup job is running" }); return; }   // Rev745
        if (_apEngagedNow()) { res.status(409).json({ error: "the autopilot is engaged - disengage it first" }); return; }
        const name = String(req.body?.name || "");
        // Rev671 (Carlos 2026-11-09): only our part - profiles. Installation
        // settings (IMU / compass calibration above all) are never restored by
        // the plugin; the TinyPilot SD image is the backup for those.
        const plan = _restorePlanFor(name, false);
        if (!plan) { res.status(404).json({ error: "no pypilot.conf in that copy" }); return; }
        const job: RestoreJob = { running: true, name, total: plan.profiles.length, done: 0, current: null, errors: [], startedTs: Date.now(), finishedTs: null, aborted: null, installationApplied: 0 };
        _restoreJob = job;
        res.status(202).json({ ok: true, total: job.total });
        const c = client;
        const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const select = async (profile: string): Promise<boolean> => {
          try { profileChangeLog.markPlannedWrite(profile, "user", `restore from ${name}`); } catch { /* silent */ }
          if (!c.set("profile", profile)) return false;
          const t0 = Date.now();
          while (Date.now() - t0 < 5000) {
            if ((c.getValues() as any)["profile"] === profile) return true;
            await sleep(100);
          }
          return false;
        };
        (async () => {
          const original = (c.getValues() as any)["profile"];
          try {
            for (const p of plan.profiles) {
              if (_apEngagedNow()) { job.aborted = "autopilot engaged during the restore"; break; }
              if (!c.connected) { job.aborted = "pypilot disconnected"; break; }
              job.current = p.name;
              if (!(await select(p.name))) { job.errors.push(`${p.name}: could not select it`); continue; }
              await sleep(300);
              for (const [k, v] of Object.entries(p.values)) {
                if (!c.set(k, v)) job.errors.push(`${p.name}: ${k} refused`);
                await sleep(20);
              }
              await sleep(500);
              job.done++;
            }
            if (!job.aborted && Object.keys(plan.installation).length) {
              for (const [k, v] of Object.entries(plan.installation)) {
                if (_apEngagedNow()) { job.aborted = "autopilot engaged during the restore"; break; }
                if (c.set(k, v)) job.installationApplied++; else job.errors.push(`${k} refused`);
                await sleep(20);
              }
            }
          } catch (e: any) {
            job.errors.push(String(e?.message || e));
          } finally {
            if (typeof original === "string" && original) {
              if (!(await select(original))) job.errors.push(`could not go back to profile ${original}`);
            }
            job.current = null;
            job.running = false;
            job.finishedTs = Date.now();
            // eslint-disable-next-line no-console
            console.log(`[restore] ${name}: ${job.done}/${job.total} profiles, ${job.installationApplied} installation settings, ${job.errors.length} errors${job.aborted ? ", stopped: " + job.aborted : ""}`);
          }
        })();
      });
      // ---- Rev671 (Carlos 2026-11-09): image of the TinyPilot's SD card ----
      //   POST /tinypilot/sd-backup          - start (admin PIN, autopilot OFF)
      //   GET  /tinypilot/sd-backup/status   - progress, images on disk
      //   GET  /tinypilot/sd-download/:name  - one image
      // The card is read with dd over SSH (no pty: binary) and gzipped here,
      // into ~/Backups-pypilot-newui; the newest SD_KEEP are kept. It loads
      // the Pi Zero for a few minutes: refused with the autopilot engaged,
      // stopped if it gets engaged meanwhile.
      type SdJob = { running: boolean; file: string | null; dest: string; bytes: number; totalBytes: number; startedTs: number; finishedTs: number | null; error: string | null; consistent?: boolean; checking?: boolean; check?: { ok: boolean; detail: string }; cancelled?: boolean };
      let _sdJob: SdJob | null = null;
      // Rev672 (Carlos 2026-11-09): the image can go to a USB stick, disk or
      // network share mounted under /media or /mnt, chosen from this list
      // with each one's free space; never to a typed path.
      // Rev673: folders the sailor picked in the visor's folder browser (the
      // last 5), so their images are listed and downloadable.
      const _sdFoldersFile = () => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "sd-folders.json");
      const _sdCustomFolders = (): string[] => {
        try { const a = JSON.parse(require("fs").readFileSync(_sdFoldersFile(), "utf8")); return Array.isArray(a) ? a.filter((x: unknown) => typeof x === "string") : []; } catch { return []; }
      };
      const _sdRememberFolder = (p: string) => {
        const list = [p, ..._sdCustomFolders().filter((x) => x !== p)].slice(0, 5);
        try { require("fs").writeFileSync(_sdFoldersFile(), JSON.stringify(list)); } catch { /* silent */ }
      };
      /** Real path of a folder the visor sent, when allowed and existing. */
      const _sdCheckFolder = (raw: string): string | null => {
        try {
          const rp = require("fs").realpathSync(String(raw || ""));
          if (!isAllowedFolder(rp, require("os").homedir())) return null;
          if (!require("fs").statSync(rp).isDirectory()) return null;
          return rp;
        } catch { return null; }
      };
      const _sdDests = () => {
        const fs2 = require("fs");
        let mounts = "";
        try { mounts = fs2.readFileSync("/proc/mounts", "utf8"); } catch { /* not linux */ }
        const base = sdDestinations(mounts, backupDir(), require("os").homedir());
        for (const f of _sdCustomFolders()) {
          const rp = _sdCheckFolder(f);
          if (rp && !base.some((d) => d.dir === rp)) base.push({ id: `folder:${rp}`, label: rp, dir: rp, mount: rp });
        }
        return base.map((d) => {
          let freeBytes: number | null = null, totalBytes: number | null = null;
          try { const st = fs2.statfsSync(d.mount); freeBytes = st.bavail * st.bsize; totalBytes = st.blocks * st.bsize; } catch { /* unknown */ }
          return { ...d, freeBytes, totalBytes };
        });
      };
      // Rev742 (Carlos): a note next to each backup (<file>.note.txt), so it
      // travels with the file when it is copied to a USB stick.
      const _noteOf = (file: string): string | null => { try { const t = require("fs").readFileSync(file + ".note.txt", "utf8").trim(); return t || null; } catch { return null; } };
      // Rev737: boat name and pypilot version for the backup file names.
      const _boatName = (): string => { try { const nv: any = app.getSelfPath("name"); return String(nv?.value ?? nv ?? ""); } catch { return ""; } };
      const _pypilotVer = (): string | null => { const v = client?.getValues()?.["ap.version"]; return v == null ? null : String(v); };
      // Rev737: each card image may carry its check result next to it.
      const _sdCheckOf = (file: string): { ok: boolean; detail: string; ts: number } | null => {
        try { return JSON.parse(require("fs").readFileSync(file + ".check.json", "utf8")); } catch { return null; }
      };
      const _sdImagesIn = (dir: string) => {
        const fs2 = require("fs");
        let names: string[] = [];
        try { names = fs2.readdirSync(dir); } catch { return []; }
        return names.filter(isSdImageName).sort().reverse().map((n: string) => {
          let size = 0, ts = 0;
          try { const st = fs2.statSync(require("path").join(dir, n)); size = st.size; ts = st.mtimeMs; } catch { /* gone */ }
          return { name: n, size, ts, check: _sdCheckOf(require("path").join(dir, n)), note: _noteOf(require("path").join(dir, n)) };
        }).sort((a: any, b: any) => b.ts - a.ts);
      };
      // Rev802: stopWhy() returns why the copy must stop now (autopilot
      // engaged, or the sailor pressed Stop), or null to keep going.
      const _sshStreamToGzip = (cmd: string, file: string, onBytes: (n: number) => void, stopWhy: () => string | null): Promise<{ ok: boolean; bytes: number; error?: string; stderr?: string }> => {
        return new Promise((resolve) => {
          const fs2 = require("fs");
          const zlib = require("zlib");
          const { Transform } = require("stream");
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { Client } = require("ssh2");
          const conn = new Client();
          let bytes = 0;
          let errText = "";   // Rev734: small stderr capture (PNU_RO=1/0)
          let settled = false;
          let idle: NodeJS.Timeout | null = null;
          let watch: NodeJS.Timeout | null = null;
          const tmp = `${file}.tmp`;
          const finish = (r: { ok: boolean; bytes: number; error?: string; stderr?: string }) => {
            if (settled) return;
            settled = true;
            r.stderr = errText;
            if (idle) clearTimeout(idle);
            if (watch) clearInterval(watch);
            try { conn.end(); } catch { /* silent */ }
            if (!r.ok) { try { fs2.unlinkSync(tmp); } catch { /* none */ } }
            resolve(r);
          };
          const kick = () => { if (idle) clearTimeout(idle); idle = setTimeout(() => finish({ ok: false, bytes, error: "no data for 60 s" }), 60_000); };
          conn.on("ready", () => {
            conn.exec(cmd, (err: any, stream: any) => {
              if (err) { finish({ ok: false, bytes: 0, error: err.message }); return; }
              let exitCode: number | null = null;
              stream.on("exit", (code: number) => { exitCode = code; });
              stream.stderr.on("data", (d: Buffer) => { if (errText.length < 2000) errText += d.toString(); });
              const counter = new Transform({
                transform(chunk: Buffer, _enc: string, cb: (e: any, d?: Buffer) => void) { bytes += chunk.length; onBytes(bytes); kick(); cb(null, chunk); },
              });
              const out = fs2.createWriteStream(tmp);
              watch = setInterval(() => {
                const why = stopWhy();
                // Closing the session kills dd; the trap on the TinyPilot
                // remounts the card and starts pypilot again.
                if (why) { try { stream.close(); } catch { /* silent */ } finish({ ok: false, bytes, error: why }); }
              }, 2000);
              kick();
              stream.pipe(counter).pipe(zlib.createGzip({ level: 1 })).pipe(out);
              out.on("finish", () => {
                if (settled) return;
                if (exitCode !== null && exitCode !== 0) { finish({ ok: false, bytes, error: `dd exited with ${exitCode}` }); return; }
                try { fs2.renameSync(tmp, file); } catch (e: any) { finish({ ok: false, bytes, error: String(e?.message || e) }); return; }
                finish({ ok: true, bytes });
              });
              out.on("error", (e: any) => finish({ ok: false, bytes, error: String(e?.message || e) }));
            });
          });
          conn.on("error", (e: any) => finish({ ok: false, bytes, error: e?.message || String(e) }));
          try {
            conn.connect({ host: props.host, port: 22, username: _sshUser(), password: props.sshPassword, readyTimeout: 8000, hostVerifier: _hostVerifier(props.host) });
          } catch (e: any) { finish({ ok: false, bytes: 0, error: e?.message || String(e) }); }
        });
      };
      router.post("/tinypilot/sd-backup", async (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        if (_sshUnavailable()) { res.status(409).json({ error: `SSH to the TinyPilot is not configured: ${_sshUnavailable()}` }); return; }
        if (_pypilotIsLocal()) { res.status(409).json({ error: "pypilot runs on this Signal K machine: there is no TinyPilot card to copy" }); return; }   // Rev707
        if (_sdJob?.running || _sdReserved) { res.status(409).json({ error: "a copy is already running" }); return; }
        // Rev745 (GPT + Gemini F4/F5/F8): one heavy job at a time, writes
        // allowed, and the boat stopped (or no speed known) - checked here,
        // right before pypilot is stopped.
        if (_imgJob?.running || _restoreJob?.running) { res.status(409).json({ error: "another backup job is running" }); return; }
        if (props.allowWrites === false) { res.status(403).json({ error: "allowWrites disabled" }); return; }
        {
          const why = _sdNotSafeWhy();
          if (why) { res.status(409).json({ error: why }); return; }
        }
        // Rev673: a folder picked in the folder browser, checked again here.
        if (typeof req.body?.folder === "string") {
          const rp = _sdCheckFolder(req.body.folder);
          if (!rp) { res.status(400).json({ error: "that folder is not allowed (home, /media or /mnt only) or does not exist" }); return; }
          try { require("fs").accessSync(rp, require("fs").constants.W_OK); } catch { res.status(400).json({ error: `cannot write in ${rp}` }); return; }
          _sdRememberFolder(rp);
          req.body.dest = `folder:${rp}`;
        }
        const dest = _sdDests().find((d) => d.id === String(req.body?.dest || "default"));
        if (!dest) { res.status(400).json({ error: "unknown destination" }); return; }
        // Rev812 (GPT F21): reserved before the first await, so two requests
        // cannot both pass the checks; released on every early return.
        _sdReserved = true;
        let probe: any;
        try { probe = await _runSsh(SD_PROBE_COMMAND, 15000); }
        finally { _sdReserved = false; }
        const mib = sdImageMiB(probe.stdout);
        if (!mib) { res.status(502).json({ error: "could not read the card's partitions" }); return; }
        // Rev812 (GPT F8): checked again right before pypilot is stopped -
        // the probe takes up to 15 s.
        {
          const why = _sdNotSafeWhy();
          if (why) { res.status(409).json({ error: why }); return; }
          if (_sdJob?.running) { res.status(409).json({ error: "a copy is already running" }); return; }
        }
        // The compressed image is smaller, but how much depends on the card:
        // ask for the full raw size free.
        if (dest.freeBytes != null && dest.freeBytes < mib * 1024 * 1024) {
          res.status(409).json({ error: `not enough space in ${dest.label}: ${Math.round(dest.freeBytes / 1048576)} MB free, ${mib} MB needed` });
          return;
        }
        try { require("fs").mkdirSync(dest.dir, { recursive: true }); } catch (e: any) { res.status(500).json({ error: `cannot write in ${dest.dir}: ${e?.message || e}` }); return; }
        const file = require("path").join(dest.dir, backupImageName(new Date(), _pypilotVer(), _boatName()));
        const job: SdJob = { running: true, file: require("path").basename(file), dest: dest.id, bytes: 0, totalBytes: mib * 1024 * 1024, startedTs: Date.now(), finishedTs: null, error: null };
        _sdJob = job;
        res.status(202).json({ ok: true, totalBytes: job.totalBytes });
        _setMaintenance("backup", 40 * 60_000);   // Rev742: pypilot stops for the copy
        const r = await _sshStreamToGzip(sdReadConsistentCommand(mib), file, (n) => { job.bytes = n; },
          () => job.cancelled ? "cancelled" : (_apEngagedNow() ? "autopilot engaged - copy stopped" : null));
        job.consistent = /PNU_RO=1/.test(r.stderr || "");
        // Rev745: the notice goes when pypilot is verified back (not by time).
        if (/PNU_SVUP=1/.test(r.stderr || "")) job.error = "pypilot did not stop: nothing was copied";
        _endMaintenanceWhenBack(Date.now());
        if (!r.ok) job.error = r.error || "failed";
        else if (r.bytes < job.totalBytes) job.error = `short read: ${r.bytes} of ${job.totalBytes} bytes`;
        if (!job.error) {
          for (const old of sdImagesToDrop(_sdImagesIn(dest.dir).map((x: { name: string }) => x.name))) {
            for (const f of [old, old + ".check.json"]) { try { require("fs").unlinkSync(require("path").join(dest.dir, f)); } catch { /* gone */ } }
          }
          // Rev737 (Carlos 2026-11-22): check the copy itself (compressed file
          // and the file system inside), so a damaged one is known today.
          job.checking = true;
          try {
            const v = await validateImageFile(file, require("path").join(backupDir(), "tinypilot-images", "work"));   // on disk, never /tmp (may be RAM)
            job.check = v;
            require("fs").writeFileSync(file + ".check.json", JSON.stringify({ ...v, ts: Date.now() }));
          } catch (e: any) { job.check = { ok: false, detail: String(e?.message || e) }; }
          job.checking = false;
        }
        job.running = false;
        job.finishedTs = Date.now();
        // Rev806: belt and braces - if pypilot is not back 90 s after the
        // copy ends (stopped, failed or done), put it back from here too.
        setTimeout(async () => {
          if (client?.healthy || _sdJob?.running) return;
          const b = await _runSsh(SD_BACK_COMMAND, 20000).catch(() => null);
          // eslint-disable-next-line no-console
          console.log(`[sd-backup] pypilot not back 90 s after the copy: put back from Signal K (${b ? "sent" : "SSH failed"})`);
        }, 90_000);
        // eslint-disable-next-line no-console
        console.log(`[sd-backup] ${job.file}: ${job.error ? "FAILED " + job.error : (job.check ? (job.check.ok ? "ok, checked" : "DAMAGED " + job.check.detail) : "ok")}${job.consistent ? " (pypilot stopped, card read-only)" : " (pypilot stopped, card stayed read-write)"} (${Math.round(r.bytes / 1048576)} MiB read in ${Math.round((job.finishedTs - job.startedTs) / 1000)} s)`);
      });
      // Rev802 (Carlos 2026-11-27): Stop while the card is being read. The
      // copy is dropped and pypilot comes back (trap on the TinyPilot).
      // Once it is only checking the file here, pypilot is already back:
      // nothing to stop.
      router.post("/tinypilot/sd-backup/cancel", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const job = _sdJob;
        if (!job || !job.running) { res.status(409).json({ error: "no copy is running" }); return; }
        if (job.checking) { res.status(409).json({ error: "the copy is already made and being checked" }); return; }
        job.cancelled = true;
        res.json({ ok: true });
      });
      // Rev673: folder browser for the SD image destination.
      //   GET /tinypilot/folders           - the roots (home, /media, /mnt)
      //   GET /tinypilot/folders?path=...  - its subfolders, free space, writable
      router.get("/tinypilot/folders", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        const fs2 = require("fs");
        const path2 = require("path");
        const home = require("os").homedir();
        const space = (p: string) => { try { const st = fs2.statfsSync(p); return { freeBytes: st.bavail * st.bsize, totalBytes: st.blocks * st.bsize }; } catch { return { freeBytes: null, totalBytes: null }; } };
        const raw = typeof req.query?.path === "string" ? req.query.path : "";
        if (!raw) {
          res.json({ path: null, parent: null, writable: false, dirs: folderRoots(home).filter((r) => { try { return fs2.statSync(r).isDirectory(); } catch { return false; } }) });
          return;
        }
        const rp = _sdCheckFolder(raw);
        if (!rp) { res.status(400).json({ error: "not allowed" }); return; }
        let dirs: string[] = [];
        try {
          dirs = fs2.readdirSync(rp, { withFileTypes: true })
            .filter((e: any) => !e.name.startsWith(".") && (e.isDirectory() || (e.isSymbolicLink() && _sdCheckFolder(path2.join(rp, e.name)))))
            .map((e: any) => path2.join(rp, e.name)).sort();
        } catch { /* unreadable */ }
        let writable = true;
        try { fs2.accessSync(rp, fs2.constants.W_OK); } catch { writable = false; }
        const up = path2.dirname(rp);
        res.json({ path: rp, parent: up !== rp && isAllowedFolder(up, home) ? up : "", writable, dirs, ...space(rp) });
      });
      router.get("/tinypilot/sd-backup/status", (_req: any, res: any) => {
        const dests = _sdDests();
        const pref = _bkPreferredDir();
        const prefDest = (pref && dests.find((d: any) => d.dir === pref)) || dests[0];
        // Rev741: the preferred folder first, so the windows pre-select it.
        const ordered = prefDest ? [prefDest, ...dests.filter((d: any) => d !== prefDest)] : dests;
        res.json({
          job: _sdJob,
          destinations: ordered,
          preferred: prefDest ? { id: prefDest.id, dir: prefDest.dir } : null,
          images: dests.flatMap((d) => _sdImagesIn(d.dir).map((im: any) => ({ ...im, dest: d.id, destLabel: d.label, checking: _sdChecking.has(require("path").join(d.dir, im.name)) }))),
          updates: _imgOutputs(),
        });
      });
      // ============================================================
      // Rev741 (Carlos 2026-11-22, QA of the backups card): manage backups.
      //   DELETE /backup/file/:name                  - a settings copy
      //   DELETE /tinypilot/sd-file/:name?dest=      - a card image (+ its check)
      //   POST   /tinypilot/sd-check {name, dest}    - check an older card image now
      //   POST   /tinypilot/backup-folder {folder}   - the backup folder (preferred)
      // ============================================================
      const _bkFolderFile = () => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "backup-folder.json");
      const _bkPreferredDir = (): string | null => {
        try { const d = JSON.parse(require("fs").readFileSync(_bkFolderFile(), "utf8"))?.dir; return typeof d === "string" && _sdCheckFolder(d) ? _sdCheckFolder(d) : null; } catch { return null; }
      };
      const _sdChecking = new Set<string>();
      router.delete("/backup/file/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const name = String(req.params?.name || "");
        if (!isBackupName(name)) { res.status(404).json({ error: "not found" }); return; }
        try { require("fs").unlinkSync(require("path").join(backupDir(), name)); } catch { res.status(404).json({ error: "not found" }); return; }
        try { require("fs").unlinkSync(require("path").join(backupDir(), name + ".note.txt")); } catch { /* none */ }
        res.json({ ok: true });
      });
      router.delete("/tinypilot/sd-file/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const name = String(req.params?.name || "");
        const dest = _sdDests().find((d: any) => d.id === String(req.query?.dest || "default"));
        if (!isSdImageName(name) || !dest) { res.status(404).json({ error: "not found" }); return; }
        if (_sdJob?.running && _sdJob.file === name) { res.status(409).json({ error: "that copy is being made" }); return; }
        for (const f of [name, name + ".check.json", name + ".note.txt"]) { try { require("fs").unlinkSync(require("path").join(dest.dir, f)); } catch { /* gone */ } }
        res.json({ ok: true });
      });
      router.post("/tinypilot/sd-check", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        const name = String(req.body?.name || "");
        const dest = _sdDests().find((d: any) => d.id === String(req.body?.dest || "default"));
        if (!isSdImageName(name) || !dest) { res.status(404).json({ error: "not found" }); return; }
        const file = require("path").join(dest.dir, name);
        if (!require("fs").existsSync(file)) { res.status(404).json({ error: "not found" }); return; }
        if (_sdChecking.has(file)) { res.status(409).json({ error: "already being checked" }); return; }
        _sdChecking.add(file);
        res.status(202).json({ ok: true });
        try {
          const v = await validateImageFile(file, require("path").join(backupDir(), "tinypilot-images", "work"));
          require("fs").writeFileSync(file + ".check.json", JSON.stringify({ ...v, ts: Date.now() }));
          // eslint-disable-next-line no-console
          console.log(`[sd-check] ${name}: ${v.ok ? "ok" : "DAMAGED " + v.detail}`);
        } catch (e: any) {
          try { require("fs").writeFileSync(file + ".check.json", JSON.stringify({ ok: false, detail: String(e?.message || e), ts: Date.now() })); } catch { /* silent */ }
        } finally { _sdChecking.delete(file); }
      });
      // Rev742: POST /backup/note {kind: "card"|"update"|"settings", name, dest?, text}
      router.post("/backup/note", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        const kind = String(req.body?.kind || ""), name = String(req.body?.name || "");
        const text = String(req.body?.text ?? "").slice(0, 1000);
        let file: string | null = null;
        if (kind === "settings" && isBackupName(name)) file = require("path").join(backupDir(), name);
        else if (kind === "update" && IMG_OUT.test(name)) file = require("path").join(_imgBase(), name);
        else if (kind === "card" && isSdImageName(name)) {
          const dest = _sdDests().find((d: any) => d.id === String(req.body?.dest || "default"));
          if (dest) file = require("path").join(dest.dir, name);
        }
        if (!file || !require("fs").existsSync(file)) { res.status(404).json({ error: "not found" }); return; }
        try {
          if (text.trim()) require("fs").writeFileSync(file + ".note.txt", `${text.trim()}\n`);
          else { try { require("fs").unlinkSync(file + ".note.txt"); } catch { /* none */ } }
        } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); return; }
        res.json({ ok: true });
      });
      router.post("/tinypilot/backup-folder", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        const rp = _sdCheckFolder(String(req.body?.folder || ""));
        if (!rp) { res.status(400).json({ error: "that folder is not allowed (home, /media or /mnt only) or does not exist" }); return; }
        try { require("fs").accessSync(rp, require("fs").constants.W_OK); } catch { res.status(400).json({ error: `cannot write in ${rp}` }); return; }
        _sdRememberFolder(rp);
        try { require("fs").writeFileSync(_bkFolderFile(), JSON.stringify({ dir: rp })); } catch { /* silent */ }
        res.json({ ok: true, dir: rp });
      });
      router.get("/tinypilot/sd-download/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const name = String(req.params?.name || "");
        if (!isSdImageName(name)) { res.status(404).json({ error: "not found" }); return; }
        const dest = _sdDests().find((d) => d.id === String(req.query?.dest || "default"));
        if (!dest) { res.status(404).json({ error: "not found" }); return; }
        const file = require("path").join(dest.dir, name);
        if (!require("fs").existsSync(file)) { res.status(404).json({ error: "not found" }); return; }
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        res.type("application/gzip").sendFile(file);
      });
      router.get("/backup/download/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;   // Rev653
        let name = String(req.params?.name || "");
        if (name === "latest") name = listBackups(backupDir())[0]?.name || "";
        if (!isBackupName(name)) { res.status(404).json({ error: "not found" }); return; }
        const file = require("path").join(backupDir(), name);
        if (!require("fs").existsSync(file)) { res.status(404).json({ error: "not found" }); return; }
        try { require("fs").writeFileSync(_bkStatePath(), JSON.stringify({ ..._bkState(), lastDownloadTs: Date.now() })); } catch { /* silent */ }
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        res.type("application/json").sendFile(file);
      });

      // ============================================================
      // Rev735 (Carlos 2026-11-22): "New TinyPilot image" assistant.
      // Builds, on this Raspberry Pi, a new TinyPilot image with the boat's
      // settings inside, for a SECOND card (tinypilot-image.ts,
      // tinypilot-migrate.ts). The TinyPilot and its card are never touched.
      //   GET  /tinypilot/image/status          - job, tools, copy, sources, results
      //   POST /tinypilot/image/fetch {url}     - download from pypilot.org only
      //   POST /tinypilot/image/analyze {src}   - unpack and read the new image
      //   POST /tinypilot/image/plan {groups}   - what would change (nothing written)
      //   POST /tinypilot/image/build {groups}  - make the image for the new card
      //   GET  /tinypilot/image/file/:name      - download it (+ .sha256)
      //   DELETE /tinypilot/image/file/:name    - delete it (it holds the wifi key)
      //   POST /tinypilot/hostkey/accept        - accept the TinyPilot's new SSH key
      // ============================================================
      type ImgJob = { kind: "fetch" | "analyze" | "build" | "prepare"; running: boolean; step: string; detail: string | null; bytes: number; totalBytes: number; startedTs: number; finishedTs: number | null; error: string | null };
      let _imgJob: ImgJob | null = null;
      let _imgInfo: ImageInfo | null = null;
      // Rev745 (GPT + Gemini F3): what a restart may have left half done (it
      // can hold secrets), and a planned-stop notice that never ended.
      try {
        const fs2 = require("fs"), path2 = require("path");
        const work = path2.join(backupDir(), "tinypilot-images", "work");
        for (const n of (fs2.existsSync(work) ? fs2.readdirSync(work) : [])) {
          if (n === "new.img" || n.endsWith(".part") || n.startsWith("check-")) { try { fs2.unlinkSync(path2.join(work, n)); } catch { /* gone */ } }
        }
        try { fs2.rmSync(path2.join(work, "tmp"), { recursive: true, force: true }); } catch { /* none */ }
        const base = path2.join(backupDir(), "tinypilot-images");
        for (const n of (fs2.existsSync(base) ? fs2.readdirSync(base) : [])) if (n.endsWith(".part")) { try { fs2.unlinkSync(path2.join(base, n)); } catch { /* gone */ } }
      } catch { /* best effort */ }
      _publishMaint(false);
      let _imgLastPlan: ReturnType<typeof _imgPlanSummaryT> | null = null;
      let _imgListing: { ts: number; images: { name: string; url: string; date: string }[]; error: string | null } | null = null;
      const _imgBase = () => require("path").join(backupDir(), "tinypilot-images");
      const _imgWork = () => require("path").join(_imgBase(), "work");
      // Rev736: only official or own images as the NEW image - never the
      // plugin's own copies of the current card (tinypilot-sd-*) nor the
      // images this assistant made.
      const IMG_OUT = /^tinypilot-v[\w.]+-[a-z0-9-]+-\d{4}-\d{2}-\d{2}-\d{4}-backup\.img\.gz$/;   // same as the card copies (tinypilot-sd.ts)
      const IMG_SRC = /^tinypilot[\w.-]*\.img(\.xz|\.gz)?$/i;
      const _imgIsSource = (n: string) => IMG_SRC.test(n) && !/^tinypilot-sd-/i.test(n) && !IMG_OUT.test(n) && !/^tinypilot-boat-/i.test(n);
      const _imgNeedBytes = 3 * 1024 * 1024 * 1024;
      const _imgCopy = (): { files: Record<string, string>; name: string | null; createdTs: number | null } => {
        const b = _readBackupFile("latest");
        return { files: (b?.tinypilot?.files ?? {}) as Record<string, string>, name: listBackups(backupDir())[0]?.name ?? null, createdTs: b?.createdTs ?? null };
      };
      const _imgSources = (): { name: string; path: string; size: number; ts: number }[] => {
        const fs2 = require("fs"), path2 = require("path");
        const dirs = [_imgWork(), require("os").homedir(), ..._sdDests().map((d: any) => d.dir)];
        const seen = new Set<string>();
        const out: { name: string; path: string; size: number; ts: number }[] = [];
        for (const d of dirs) {
          let names: string[] = [];
          try { names = fs2.readdirSync(d); } catch { continue; }
          for (const n of names) {
            if (!_imgIsSource(n) || n === "new.img") continue;
            const p = path2.join(d, n);
            if (seen.has(p)) continue;
            seen.add(p);
            try { const st = fs2.statSync(p); if (st.isFile()) out.push({ name: n, path: p, size: st.size, ts: st.mtimeMs }); } catch { /* gone */ }
          }
        }
        return out.sort((a, b) => b.ts - a.ts);
      };
      const _imgOutputs = () => {
        const fs2 = require("fs"), path2 = require("path");
        let names: string[] = [];
        try { names = fs2.readdirSync(_imgBase()).filter((n: string) => IMG_OUT.test(n)); } catch { /* none */ }
        return names.map((n) => {
          const p = path2.join(_imgBase(), n);
          let size = 0, ts = 0, sha: string | null = null;
          try { const st = fs2.statSync(p); size = st.size; ts = st.mtimeMs; } catch { /* gone */ }
          try { sha = fs2.readFileSync(p + ".sha256", "utf8").split(/\s+/)[0] || null; } catch { /* none */ }
          let check: any = null;
          try { check = JSON.parse(fs2.readFileSync(p + ".check.json", "utf8")); if (check && typeof check.size === "number" && check.size !== size) check = null; } catch { /* older ones: checked when built if the .sha256 is there */ if (sha) check = { ok: true, detail: "checked when prepared" }; }
          return { name: n, size, ts, sha256: sha, check, source: check?.source ?? null, note: _noteOf(p) };
        }).sort((a, b) => b.ts - a.ts);
      };
      // Rev744 (Carlos): the page with the official images may move; when it
      // fails the assistant asks for the new address and it is kept here.
      const IMG_SOURCE_DEFAULT = "https://pypilot.org/images/";
      const _imgSourceFile = () => require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "image-source.json");
      const _imgSource = (): string => {
        try { const u = JSON.parse(require("fs").readFileSync(_imgSourceFile(), "utf8"))?.url; if (typeof u === "string" && /^https?:\/\//.test(u)) return u; } catch { /* default */ }
        return IMG_SOURCE_DEFAULT;
      };
      const _imgListPypilotOrg = async (force = false) => {
        if (!force && _imgListing && !_imgListing.error && Date.now() - _imgListing.ts < 3600_000) return _imgListing;
        const base = _imgSource();
        try {
          const r = await fetch(base, { signal: AbortSignal.timeout(15_000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const html = await r.text();
          // any link to tinypilot_YYYY_MM_DD.img.xz, absolute or relative to the page
          const seen = new Map<string, { name: string; date: string; url: string }>();
          for (const m of html.matchAll(/href="([^"]*?(tinypilot_(\d{4})_(\d{2})_(\d{2})\.img\.xz))"/g)) {
            let url = "";
            try { url = new URL(m[1], base).toString(); } catch { continue; }
            if (!seen.has(m[2])) seen.set(m[2], { name: m[2], date: `${m[3]}-${m[4]}-${m[5]}`, url });
          }
          const images = [...seen.values()].sort((a, b) => b.date.localeCompare(a.date));
          _imgListing = { ts: Date.now(), images, error: images.length ? null : "no TinyPilot images on that page" };
        } catch (e: any) { _imgListing = { ts: Date.now(), images: [], error: String(e?.message || e) }; }
        return _imgListing;
      };
      const _imgBusy = (res: any): boolean => {
        if (_imgJob?.running) { res.status(409).json({ error: "the assistant is already working" }); return true; }
        if (_sdJob?.running) { res.status(409).json({ error: "an SD card copy is running" }); return true; }
        if (_restoreJob?.running) { res.status(409).json({ error: "a restore is running" }); return true; }   // Rev745
        return false;
      };
      const _imgFree = (res: any): boolean => {
        try { require("fs").mkdirSync(_imgWork(), { recursive: true }); } catch { /* checked below */ }
        const free = imgFreeBytes(_imgBase());
        if (free != null && free < _imgNeedBytes) { res.status(409).json({ error: `not enough space on this Raspberry Pi: ${Math.round(free / 1048576)} MB free, 3 GB needed` }); return false; }
        return true;
      };
      const _imgGroups = (g: any): Groups => {
        const out = { ...DEFAULT_GROUPS };
        if (g && typeof g === "object") for (const k of Object.keys(out) as (keyof Groups)[]) if (typeof g[k] === "boolean") out[k] = g[k];
        return out;
      };
      function _imgPlanSummaryT(plan: BuildPlan) { return _imgPlanSummary(plan); }
      const _imgPlanSummary = (plan: BuildPlan) => ({
        rows: plan.rows,
        conf: plan.conf,
        onbootAdded: plan.onbootAdded,
        // never the secrets themselves: only what is carried
        login: Object.keys(plan.mydata).map((k) => (k === "etc/shadow" ? "password" : k.replace(/^.*\//, ""))),
      });

      router.get("/tinypilot/image/status", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        // Rev738: a prepared image holds the wifi key and the password hash;
        // the assistant deletes it at the end, and anything older than 7
        // days goes here.
        for (const o of _imgOutputs()) {
          if (Date.now() - o.ts > 7 * 86400_000) for (const f of [o.name, o.name + ".sha256"]) { try { require("fs").unlinkSync(require("path").join(_imgBase(), f)); } catch { /* gone */ } }
        }
        const copy = _imgCopy();
        const listing = req.query?.listing === "1" ? await _imgListPypilotOrg() : _imgListing;
        res.json({
          job: _imgJob,
          toolsMissing: imgToolsMissing(),
          freeBytes: imgFreeBytes(require("fs").existsSync(_imgBase()) ? _imgBase() : backupDir()),
          copy: {
            name: copy.name, createdTs: copy.createdTs,
            has: Object.fromEntries(["pypilot.conf", "networking.txt", "hat.conf", "sys/shadow-tc", "sys/ssh_host_ed25519_key"].map((f) => [f, !!copy.files[f]])),
          },
          analyzed: _imgInfo ? { src: require("path").basename(_imgInfo.src), pypilotVersion: _imgInfo.pypilotVersion, files: Object.fromEntries(Object.entries(_imgInfo.files).map(([k, v]) => [k, v != null])), mydata: _imgInfo.mydata.present } : null,
          sources: _imgSources().map((s) => ({ name: s.name, size: s.size, ts: s.ts, path: s.path })),
          pypilotOrg: listing,
          outputs: _imgOutputs(),
          lastPlan: _imgLastPlan,
          pypilotVersionNow: _pypilotVer(),
          imageSource: _imgSource(),
          connected: !!client?.connected,
          hostKey: _hostKeys.get(),
          groups: DEFAULT_GROUPS,
        });
      });
      router.post("/tinypilot/image/fetch", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (_imgBusy(res) || !_imgFree(res)) return;
        const url = String(req.body?.url || "");
        const m = /\/(tinypilot_[\w.-]+\.img\.xz)$/.exec(url);
        let sameSite = false;
        try { sameSite = new URL(url).origin === new URL(_imgSource()).origin; } catch { /* no */ }
        if (!m || !sameSite) { res.status(400).json({ error: `only images from ${_imgSource()}` }); return; }
        const file = require("path").join(_imgWork(), m[1]);
        const job: ImgJob = { kind: "fetch", running: true, step: "download", detail: m[1], bytes: 0, totalBytes: 0, startedTs: Date.now(), finishedTs: null, error: null };
        _imgJob = job;
        res.status(202).json({ ok: true });
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(3_600_000) });
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
          job.totalBytes = Number(r.headers.get("content-length") || 0);
          const out = require("fs").createWriteStream(file + ".part");
          const reader = (r.body as any).getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            job.bytes += value.length;
            if (!out.write(Buffer.from(value))) await new Promise((ok) => out.once("drain", ok));
          }
          await new Promise((ok) => out.end(ok));
          if (job.totalBytes && job.bytes !== job.totalBytes) throw new Error(`short download: ${job.bytes} of ${job.totalBytes} bytes`);
          job.step = "verify";
          const t = await imgRun("xz", ["-t", file + ".part"], { timeoutMs: 1_800_000 });
          if (t.code !== 0) throw new Error(`the download is damaged (xz -t): ${t.stderr.slice(0, 200)}`);
          require("fs").renameSync(file + ".part", file);
        } catch (e: any) {
          job.error = String(e?.message || e);
          try { require("fs").unlinkSync(file + ".part"); } catch { /* none */ }
        }
        job.running = false; job.finishedTs = Date.now();
        // eslint-disable-next-line no-console
        console.log(`[image] download ${m[1]}: ${job.error || "ok"} (${Math.round(job.bytes / 1048576)} MB)`);
      });
      router.post("/tinypilot/image/analyze", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (_imgBusy(res) || !_imgFree(res)) return;
        const src = _imgSources().find((s) => s.path === String(req.body?.src || ""));
        if (!src) { res.status(404).json({ error: "that image file is not in the list" }); return; }
        const job: ImgJob = { kind: "analyze", running: true, step: "unpack", detail: src.name, bytes: 0, totalBytes: 0, startedTs: Date.now(), finishedTs: null, error: null };
        _imgJob = job;
        _imgInfo = null;
        res.status(202).json({ ok: true });
        try {
          _imgInfo = await analyzeImage(src.path, _imgWork(), (step, detail) => { job.step = step; job.detail = detail ?? null; });
        } catch (e: any) { job.error = String(e?.message || e); }
        job.running = false; job.finishedTs = Date.now();
        // eslint-disable-next-line no-console
        console.log(`[image] analyse ${src.name}: ${job.error || `ok, pypilot ${_imgInfo?.pypilotVersion ?? "?"}`}`);
      });
      router.post("/tinypilot/image/plan", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (!_imgInfo) { res.status(409).json({ error: "read a new image first" }); return; }
        const copy = _imgCopy();
        if (!copy.files["pypilot.conf"]) { res.status(409).json({ error: "the latest copy has no TinyPilot files: make a copy with SSH configured" }); return; }
        res.json(_imgPlanSummary(planBuild(_imgInfo, copy.files, _imgGroups(req.body?.groups))));
      });
      router.post("/tinypilot/image/build", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (_imgBusy(res)) return;
        if (!_imgInfo || !require("fs").existsSync(_imgInfo.raw)) { res.status(409).json({ error: "read a new image first" }); return; }
        const copy = _imgCopy();
        if (!copy.files["pypilot.conf"]) { res.status(409).json({ error: "the latest copy has no TinyPilot files: make a copy with SSH configured" }); return; }
        const info = _imgInfo;
        const plan = planBuild(info, copy.files, _imgGroups(req.body?.groups));
        const name = backupImageName(new Date(), info.pypilotVersion, _boatName());   // Rev736/737
        const job: ImgJob = { kind: "build", running: true, step: "write", detail: name, bytes: 0, totalBytes: 0, startedTs: Date.now(), finishedTs: null, error: null };
        _imgJob = job;
        res.status(202).json({ ok: true, name });
        try {
          await buildImage(info, plan, require("path").join(_imgBase(), name), (step) => { job.step = step; });
          _imgInfo = null;   // the unpacked copy is consumed
        } catch (e: any) { job.error = String(e?.message || e); }
        job.running = false; job.finishedTs = Date.now();
        // eslint-disable-next-line no-console
        console.log(`[image] build ${name}: ${job.error || "ok"}`);
      });
      // Rev737 (Carlos 2026-11-22): ONE button does it all, checking every
      // step: newest image from pypilot.org (or the one chosen in Details),
      // download, verify (xz -t: pypilot.org publishes no checksum, the
      // file's own CRC catches a broken download), read, merge, build
      // (e2fsck inside), then revalidate the result (gzip -t, SHA-256
      // computed again from the saved file and compared).
      const _imgDownload = async (url: string, file: string, job: ImgJob): Promise<void> => {
        job.step = "download"; job.bytes = 0; job.totalBytes = 0;
        _imgAbort = new AbortController();
        const r = await fetch(url, { signal: AbortSignal.any([_imgAbort.signal, AbortSignal.timeout(3_600_000)]) });
        if (!r.ok || !r.body) throw new Error(`download: HTTP ${r.status}`);
        job.totalBytes = Number(r.headers.get("content-length") || 0);
        const out = require("fs").createWriteStream(file + ".part");
        const reader = (r.body as any).getReader();
        for (;;) {
          let chunk: any;
          try { chunk = await reader.read(); } catch (e: any) { out.destroy(); try { require("fs").unlinkSync(file + ".part"); } catch { /* none */ } throw e; }
          const { done, value } = chunk;
          if (done) break;
          job.bytes += value.length;
          if (!out.write(Buffer.from(value))) await new Promise((ok) => out.once("drain", ok));
        }
        await new Promise((ok) => out.end(ok));
        if (job.totalBytes && job.bytes !== job.totalBytes) { try { require("fs").unlinkSync(file + ".part"); } catch { /* none */ } throw new Error(`download incomplete: ${job.bytes} of ${job.totalBytes} bytes`); }
        require("fs").renameSync(file + ".part", file);
      };
      router.post("/tinypilot/image/prepare", async (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        if (_imgBusy(res) || !_imgFree(res)) return;
        const copy = _imgCopy();
        if (!copy.files["pypilot.conf"]) { res.status(409).json({ error: "make the settings copy first (step 1)" }); return; }
        const groups = _imgGroups(req.body?.groups);
        if (typeof req.body?.imu === "boolean") groups.imu = req.body.imu;
        // the image: one chosen in Details, else the newest from pypilot.org
        let srcPath: string | null = null, url: string | null = null, srcName = "";
        if (typeof req.body?.url === "string" && req.body.url) {
          // Rev745 (Carlos): an image chosen from the page's list
          const l = await _imgListPypilotOrg();
          const pick = l.images.find((i) => i.url === req.body.url);
          if (!pick) { res.status(404).json({ error: "that image is not on the image page" }); return; }
          srcName = pick.name;
          const local = _imgSources().find((x) => x.name === pick.name);
          if (local) srcPath = local.path; else url = pick.url;
        } else if (typeof req.body?.src === "string" && req.body.src) {
          const s = _imgSources().find((x) => x.path === req.body.src);
          if (!s) { res.status(404).json({ error: "that image file is not in the list" }); return; }
          srcPath = s.path; srcName = s.name;
        } else {
          const l = await _imgListPypilotOrg();
          const newest = l.images[0];
          if (!newest) { res.status(502).json({ error: "image page unreachable", source: _imgSource(), detail: l.error }); return; }
          srcName = newest.name;
          const local = _imgSources().find((x) => x.name === newest.name);
          if (local) srcPath = local.path; else url = newest.url;
        }
        const job: ImgJob = { kind: "prepare", running: true, step: url ? "download" : "verify", detail: srcName, bytes: 0, totalBytes: 0, startedTs: Date.now(), finishedTs: null, error: null };
        (job as any).result = null;
        _imgJob = job;
        _imgLastPlan = null;
        res.status(202).json({ ok: true, image: srcName });
        try {
          if (url) {
            const dl: string = require("path").join(_imgWork(), srcName);
            srcPath = dl;
            await _imgDownload(url, dl, job);
          }
          const stopIfCancelled = () => { if ((job as any).cancel) throw new Error("cancelled"); };
          stopIfCancelled();
          job.step = "verify"; job.bytes = 0; job.totalBytes = 0;
          const v = await verifyCompressed(srcPath!);
          stopIfCancelled();
          if (!v.ok) { if (url) { try { require("fs").unlinkSync(srcPath!); } catch { /* none */ } } throw new Error(`the image file is damaged (${v.detail})${url ? ": downloaded again next time" : ""}`); }
          const info = await analyzeImage(srcPath!, _imgWork(), (step, detail) => { stopIfCancelled(); job.step = step; job.detail = detail ?? null; });
          stopIfCancelled();
          const plan = planBuild(info, copy.files, groups);
          _imgLastPlan = _imgPlanSummary(plan);
          const name = backupImageName(new Date(), info.pypilotVersion, _boatName());
          const out = require("path").join(_imgBase(), name);
          const r = await buildImage(info, plan, out, (step) => { stopIfCancelled(); job.step = step; });
          stopIfCancelled();
          job.step = "revalidate";
          const c = await verifyCompressed(out);
          if (!c.ok) throw new Error(`the prepared image did not pass ${c.detail}`);
          const again = await imgSha256(out);
          if (again !== r.sha256) throw new Error("the prepared image's SHA-256 changed when read again: the disk of this Raspberry Pi may be failing");
          (job as any).result = { name, sha256: r.sha256, bytes: r.bytes, pypilotVersion: info.pypilotVersion };
          try { require("fs").writeFileSync(out + ".check.json", JSON.stringify({ ok: true, detail: "e2fsck + gzip -t + SHA-256 read back", source: srcName, size: r.bytes, sha256: r.sha256, ts: Date.now() })); } catch { /* silent */ }
        } catch (e: any) { job.error = (job as any).cancel ? "cancelled" : String(e?.message || e); }
        _imgAbort = null;
        if (job.error) {
          // nothing half done is left behind (secrets included)
          const fs2 = require("fs"), path2 = require("path");
          for (const f of [path2.join(_imgWork(), "new.img"), path2.join(_imgWork(), srcName + ".part")]) { try { fs2.unlinkSync(f); } catch { /* none */ } }
          try { fs2.rmSync(path2.join(_imgWork(), "tmp"), { recursive: true, force: true }); } catch { /* none */ }
          try { for (const n of fs2.readdirSync(_imgBase())) if (n.endsWith(".part")) fs2.unlinkSync(path2.join(_imgBase(), n)); } catch { /* none */ }
        }
        _imgInfo = null;
        job.running = false; job.finishedTs = Date.now();
        // eslint-disable-next-line no-console
        console.log(`[image] prepare ${srcName}: ${job.error || "ok, " + ((job as any).result?.name || "")}`);
      });
      // Rev744: POST /tinypilot/image/source {url} - the new address of the
      // official images, checked (it must list TinyPilot images) and kept.
      router.post("/tinypilot/image/source", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        let url = String(req.body?.url || "").trim();
        if (!/^https?:\/\//.test(url)) { res.status(400).json({ error: "the address must start with https://" }); return; }
        if (!url.endsWith("/") && !/\.html?$/.test(url)) url += "/";
        const prev = _imgSource();
        try { require("fs").writeFileSync(_imgSourceFile(), JSON.stringify({ url })); } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); return; }
        const l = await _imgListPypilotOrg(true);
        if (l.error) {
          try { require("fs").writeFileSync(_imgSourceFile(), JSON.stringify({ url: prev })); } catch { /* silent */ }
          await _imgListPypilotOrg(true);
          res.status(400).json({ error: `no TinyPilot images found at ${url} (${l.error})` });
          return;
        }
        res.json({ ok: true, url, newest: l.images[0] });
      });
      // Rev744: POST /tinypilot/image/cancel - really stop a preparation: the
      // download and the running step, and delete what was half done.
      let _imgAbort: AbortController | null = null;
      router.post("/tinypilot/image/cancel", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        if (!_imgJob?.running) { res.json({ ok: true, running: false }); return; }
        (_imgJob as any).cancel = true;
        try { _imgAbort?.abort(); } catch { /* gone */ }
        imgKillCurrent();
        res.json({ ok: true });
      });
      router.get("/tinypilot/image/file/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const raw = String(req.params?.name || "");
        const sha = raw.endsWith(".sha256");
        const name = sha ? raw.slice(0, -7) : raw;
        if (!IMG_OUT.test(name)) { res.status(404).json({ error: "not found" }); return; }
        const file = require("path").join(_imgBase(), raw);
        if (!require("fs").existsSync(file)) { res.status(404).json({ error: "not found" }); return; }
        res.setHeader("Content-Disposition", `attachment; filename="${raw}"`);
        res.type(sha ? "text/plain" : "application/gzip").sendFile(file);
      });
      router.delete("/tinypilot/image/file/:name", (req: any, res: any) => {
        if (!requireSkAdmin(req, res)) return;
        const name = String(req.params?.name || "");
        if (!IMG_OUT.test(name)) { res.status(404).json({ error: "not found" }); return; }
        for (const f of [name, name + ".sha256", name + ".check.json", name + ".note.txt"]) { try { require("fs").unlinkSync(require("path").join(_imgBase(), f)); } catch { /* gone */ } }
        res.json({ ok: true });
      });
      router.post("/tinypilot/hostkey/accept", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        _hostKeys.accept();
        res.json({ ok: true, hostKey: _hostKeys.get() });
      });

      // ============================================================
      // Rev665 (Carlos 2026-11-09): TinyPilot clock watchdog - after a
      // reboot it runs ~2 years behind; it gets the Signal K server's time,
      // once per boot, only with the autopilot off (tinypilot-clock.ts).
      // ============================================================
      let _clockSyncedBootId: string | null = null;
      let _clockBusy = false;
      const _clockSync = async (): Promise<void> => {
        if (_clockBusy || !props.sshPassword || !client || !client.connected) return;
        _clockBusy = true;
        try {
          const r = await _runSsh(CLOCK_PROBE_COMMAND, 10000);
          const probe = parseClockProbe(r.stdout);
          if (!probe) return;
          const pv = client.getValues() as Record<string, unknown>;
          const engaged = apProvider ? !!apProvider.data.engaged : (pv["ap.enabled"] === true || pv["ap.enabled"] === 1);
          const d = decideClockSync({ probe, serverEpochS: Date.now() / 1000, syncedBootId: _clockSyncedBootId, engaged });
          if (d.action === "skip") {
            if (d.reason === "close-enough") _clockSyncedBootId = probe.bootId;
            if (d.reason === "engaged") {
              // eslint-disable-next-line no-console
              console.log(`[tinypilot-clock] ${Math.round(d.offsetS / 86400)} days off, waiting: autopilot engaged`);
            }
            return;
          }
          const was = new Date(probe.epochS * 1000).toISOString();
          await _runSsh(setClockCommand(new Date()), 10000);
          const check = parseClockProbe((await _runSsh(CLOCK_PROBE_COMMAND, 10000)).stdout);
          if (check && Math.abs(Date.now() / 1000 - check.epochS) <= 5) {
            _clockSyncedBootId = check.bootId;
            // eslint-disable-next-line no-console
            console.log(`[tinypilot-clock] set from ${was} to ${new Date(check.epochS * 1000).toISOString()} (was ${d.offsetS} s off)`);
          } else {
            // eslint-disable-next-line no-console
            console.log(`[tinypilot-clock] could not set the clock (it still reads ${check ? new Date(check.epochS * 1000).toISOString() : "?"})`);
          }
        } catch (e: any) {
          // eslint-disable-next-line no-console
          console.log(`[tinypilot-clock] ${e?.message || e}`);
        } finally { _clockBusy = false; }
      };
      _onPypilotConnect = () => { _clockSync().catch(() => { /* next check */ }); };
      // Fallback: a missed connect, or it had to wait for the pilot to be off.
      setTimeout(() => { _clockSync().catch(() => {}); }, 30_000).unref?.();
      setInterval(() => { _clockSync().catch(() => {}); }, 15 * 60_000).unref?.();

      // Rev164-166: supervisor status. Visor uses this to render the
      // "smart pilot" card so the skipper can see WHY the plugin
      // acted (or did not act).
      router.get("/supervisor/status", (_req: any, res: any) => {
        res.json({
          autoProfile: {
            enabled: !!props.autoProfileEnabled,
            currentBand: _autoProfileCurrentBand,
            pendingBand: _autoProfilePendingBand,
            pendingForSec: _autoProfilePendingSince ? Math.floor((Date.now() - _autoProfilePendingSince) / 1000) : null,
            stableThresholdSec: Math.floor(AUTO_PROFILE_BAND_STABLE_MS / 1000),
            lastSwitchTs: _autoProfileLastSwitchTs,
            lastReason: _autoProfileLastReason,
            profiles: {
              light: props.autoProfileLight || "",
              medium: props.autoProfileMedium || "",
              heavy: props.autoProfileHeavy || "",
            },
            twsThresholdsKn: { light: AUTO_PROFILE_TWS_MED_KN, heavy: AUTO_PROFILE_TWS_HEAVY_KN },
          },
          // Rev167: legacy field kept for compat with any KIP widget
          // that read it under the old name. Prefer the "gust" block
          // below for the full strategy state.
          gustDetector: {
            enabled: (props.gustStrategy ?? "off") !== "off",
            windowSec: Math.floor(GUST_WINDOW_MS / 1000),
            minJumpKn: GUST_MIN_JUMP_KN,
            lastAlertTs: _gustLastAlertTs || null,
          },
          autoDisengage: {
            enabled: !!props.autoDisengageOnLostAuthority,
            rmsThresholdDeg: AUTHORITY_LOST_RMS_DEG,
            dutyThreshold: AUTHORITY_LOST_DUTY_MIN,
            sustainSec: Math.floor(AUTHORITY_LOST_SUSTAIN_MS / 1000),
            currentlyLostSinceSec: _authorityLostSinceMs ? Math.floor((Date.now() - _authorityLostSinceMs) / 1000) : null,
            lastAutoDisengageTs: _authorityLastAutoDisengageTs,
          },
          // Rev508: stuck-pilot watch + recovery.
          steerRecovery: {
            enabled: !!props.steerRecoveryEnabled,
            ...steerWatch.snapshot(),
            totalCycles: _steerRecoveryTotal,
            lastCycleTs: _steerRecoveryLastTs,
            lastResult: _steerRecoveryLastResult,
          },
          // Rev167: gust strategy runtime state.
          gust: {
            strategy: props.gustStrategy ?? "off",
            lastAlertTs: _gustLastAlertTs || null,
            // Rev283: observability of the heel-confirm gate.
            lastSuppressedTs: _gustLastSuppressedTs,
            lastSuppressReason: _gustLastSuppressReason,
            heelConfirmDeg: GUST_HEEL_CONFIRM_DEG,
            boostActive: _gustBoostUntilMs != null,
            boostRemainingSec: _gustBoostUntilMs ? Math.max(0, Math.floor((_gustBoostUntilMs - Date.now()) / 1000)) : null,
            heavyActive: _gustHeavyUntilMs != null,
            heavyRemainingSec: _gustHeavyUntilMs ? Math.max(0, Math.floor((_gustHeavyUntilMs - Date.now()) / 1000)) : null,
          },
        });
      });

      // Rev167: config read + write for the Smart Pilot card. All the
      // toggles live in the visor, not in the SK Admin schema. Writes
      // go through app.savePluginOptions so they survive restart.
      // Rev518: AUTOWIND config + state.
      router.get("/autowind", (_req: any, res: any) => {
        res.json(_autowindState());
      });
      router.post("/autowind", async (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const b = req.body || {};
        let changed = false;
        if (typeof b.profileApparent === "string") { props.autowindProfileApparent = b.profileApparent.trim(); changed = true; }
        if (typeof b.profileTrue === "string") { props.autowindProfileTrue = b.profileTrue.trim(); changed = true; }
        if (typeof b.thresholdDeg === "number") {
          props.autowindThresholdDeg = clampNumber(b.thresholdDeg, 90, 150, AUTOWIND_DEFAULT_THRESHOLD_DEG);
          changed = true;
        }
        if (changed) { try { app.savePluginOptions?.(props, () => { /* noop */ }); } catch { /* silent */ } }
        if (typeof b.enabled === "boolean") {
          const was = !!props.autowindEnabled;
          // Rev633 (GPT re-audit 2026-11-06 R06): switching on goes through
          // the same tack / manoeuvre guard as the 1 Hz tick. Refused, it
          // stays off and says why.
          if (b.enabled && !was) {
            const busy = _autowindBusyReason();
            if (busy) {
              _autowindPublish();
              return res.status(409).json({ ..._autowindState(), refused: busy });
            }
          }
          _autowindSetEnabled(b.enabled, b.enabled ? "selected" : "another mode selected");
          if (b.enabled && !was) {
            // Pick the side now, no waiting. Without fresh true wind data
            // (or below the wind floor) the start is apparent wind, on
            // purpose: pypilot steers it from the vane alone.
            const twa = _autowindTwaDeg();
            const tws = _autowindTwsKn();
            const usable = twa != null && tws != null && tws >= AUTOWIND_MIN_TWS_KN;
            const sub = usable ? autowind.initial(twa, props.autowindThresholdDeg) : "wind";
            const modeBefore = apProvider ? String(apProvider.data.mode || "").toLowerCase() : "";
            // Rev641: the target intent at switch-on; any later order wins.
            const targetGenAtStart = apProvider ? apProvider.targetGeneration() : -1;
            await _autowindApply(sub, usable ? "AUTOWIND on" : "AUTOWIND on (no usable true wind: apparent)", true);
            // Rev635/636 (Carlos QA 2026-11-06 16:42 and 16:58): AUTOWIND
            // starts on the wind angle the boat has NOW. Without this the
            // target was whatever was there - an Empopado's TWA 180 ended from
            // another visor, an Aproado's AWA 0 - and on a mode change pypilot
            // keeps the heading ERROR it had (61 deg off stayed 61 deg off),
            // it does not re-centre on the wind.
            if (apProvider && apProvider.data.engaged && props.autowindEnabled) {
              await _autowindHoldCurrentAngle(sub, modeBefore !== sub, targetGenAtStart);
            }
          }
        }
        // New profile for the side that is active right now: apply it.
        if (props.autowindEnabled && changed && apProvider) {
          const mode = String(apProvider.data.mode || "").toLowerCase();
          if (mode === "wind" || mode === "true wind") _autowindApplyProfile(mode as WindSubMode, "profile chosen");
        }
        _autowindPublish();
        res.json(_autowindState());
      });
      // Rev876: compare the configurations the tacks were sailed with, the
      // change log, roll back to one, and everything as an .xlsx.
      router.get("/tack-tuning", (_req: any, res: any) => {
        try { res.json({ configs: compareConfigs(_tackLog().list()), changes: _tuningLog().list() }); }
        catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      router.post("/tack-tuning/restore", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;
        const id = String(req.body?.cfgId || "");
        const hit = _tackLog().list().slice().reverse().find((e: any) => e.cfgId === id && e.cfg);
        if (!hit) return res.status(404).json({ error: "configuration not found" });
        const cfg = (hit as any).cfg as TackConfig;
        const before: Record<string, unknown> = {};
        for (const f of TACK_TUNING_FIELDS) before[f] = (props as any)[f];
        for (const f of TACK_TUNING_FIELDS) {
          if (f in cfg.settings) (props as any)[f] = (cfg.settings as any)[f];
          else if (f in TACK_FIELD_BASELINE) (props as any)[f] = (TACK_FIELD_BASELINE as any)[f];   // Rev880: left out = as before it existed
        }
        props.tackTurnWind = "true";   // Rev890: a rollback never brings the apparent-wind turn back
        try { app.savePluginOptions?.(props, () => { /* noop */ }); } catch { /* silent */ }
        try { if (closeHauled) closeHauled.update(_closeHauledOpts()); } catch { /* silent */ }
        if (apProvider) apProvider.vtLeadDeg = props.autowindEnabled ? (props.tackLeadDeg ?? 0) : 0;
        const sx = _boatPinOf().session(req);
        const who = `${sx.valid ? (sx.alias ?? "?") : "?"} · rollback ${id}`;
        for (const c of diffSettings(before, props as any)) _tuningLog().add({ ts: Date.now(), field: c.field, from: c.from ?? null, to: c.to ?? null, who });
        const algo = cfg.algo ?? null;
        res.json({ ok: true, cfgId: id, settings: cfg.settings, note: algo !== TACK_ALGO_VERSION ? `sailed with tack algorithm ${algo ?? "(before Rev879, " + cfg.rev + ")"}; the plugin's is ${TACK_ALGO_VERSION}` : null });
      });
      router.get("/tack-log/export.xlsx", (_req: any, res: any) => {
        try {
          const entries = _tackLog().list();
          const iso = (ms: number | null | undefined) => (typeof ms === "number" ? new Date(ms).toISOString().replace("T", " ").slice(0, 19) : null);
          // Rev879: the analysis columns (empty for tacks recorded before it)
          const head = ["Date (UTC)", "Kind", "Cancelled", "Rating", "Lost (s)", "Lost (m)", "Reference VMG (kn)", "From",
            "Wind before (kn)", "AWA before", "Speed before (kn)", "AWA after", "Speed after (kn)",
            "Lowest speed (kn)", "Lowest at (s)", "Back at 90 % (s)", "Bow in the wind (s)", "Turn (s)", "Heading change", "Overshoot",
            "VMG before (kn)", "VMG after (kn)", "VMG through it (kn)", "Wind shift", "Side before", "Polar before %", "Polar after %", "Flags",
            // Rev880 (P1): the virtual tack's compass turn
            "Turn by", "Turn commanded", "Turn by apparent", "Turn by true", "True turn before limits", "Limit hit", "TWA before", "TWA wanted", "Turn note",
            "Back in wind mode at (s)", "AWA then", "TWA then", "Turn left then",
            "Retention %", "Recovery 95 % from end (s)", "Entry angle", "Exit angle",
            "Speed from", "Config id", "Tack algorithm", "Plugin", "Profile", ...TACK_TUNING_FIELDS];
          const rows = entries.map((e: any) => {
            const a = e.analysis || {};
            const vt = e.vt || {};
            const ve = vt.entry || {};
            return [
              iso(e.ts), e.kind, e.cancelled ? "yes" : "", e.rating ?? null, a.lostSec ?? null, a.lostM ?? null, a.refKn ?? null, a.refFrom ?? null,
              e.pre?.tws, e.pre?.awa, e.pre?.sog, e.post?.awa, e.post?.sog,
              a.minKn ?? e.minKn ?? null, a.minAtS ?? null, a.recoverS ?? null, a.eyeS ?? null,
              typeof e.executionMs === "number" ? Math.round(e.executionMs / 100) / 10 : null, a.headingTurnDeg ?? null, a.overshootDeg ?? null,
              a.vmgPreKn ?? null, a.vmgPostKn ?? null, a.vmgKn ?? null, a.shiftDeg ?? null, a.preSide ?? null, a.polarPrePct ?? null, a.polarPostPct ?? null,
              Array.isArray(a.flags) ? a.flags.join(" ") : null,
              vt.mode ?? null, vt.cmdDeg ?? null, vt.appDeg ?? null, vt.trueDeg ?? null, vt.rawDeg ?? null, vt.capped ?? null, vt.twaInDeg ?? null, vt.twaOutDeg ?? null, vt.fallback ?? null,
              ve.atS ?? null, ve.awaDeg ?? null, ve.twaDeg ?? null, ve.remDeg ?? null,
              e.retention, e.recoverySec, e.entryDeg, e.exitDeg, e.speedSource, e.cfgId, e.cfg?.algo ?? null, e.cfg?.rev, e.cfg?.profile,
              ...TACK_TUNING_FIELDS.map((f) => { const v = e.cfg?.settings?.[f]; return v === undefined ? null : typeof v === "object" ? JSON.stringify(v) : v; }),
            ];
          });
          const ch = _tuningLog().list().map((c) => [iso(c.ts), c.field, c.from == null ? null : String(c.from), c.to == null ? null : String(c.to), c.who]);
          const cmp: unknown[][] = [["Config id", "Tack algorithm", "Profile", "Wind band (kn)", "Tacks", "Few data", "Lost (s), median", "Lost 25 %", "Lost 75 %",
            "Lowest speed (kn)", "Back at 90 % (s)", "Overshoot", "First", "Last", "Settings"]];
          for (const c of compareConfigs(entries)) {
            for (const [band, st] of Object.entries(c.bands)) {
              cmp.push([c.cfgId, c.config?.algo ?? null, c.config?.profile ?? null, band, st.n, st.few ? "yes" : "", st.lostSec, st.lostP25, st.lostP75,
                st.minKn, st.recoverS, st.overshootDeg, iso(c.firstTs), iso(c.lastTs), JSON.stringify(c.config?.settings ?? {})]);
            }
          }
          const buf = buildXlsx([
            { name: "Tacks", rows: [head, ...rows] },
            { name: "Compare", rows: cmp as any },
            { name: "Changes", rows: [["Date (UTC)", "Setting", "From", "To", "Who"], ...ch] },
          ]);
          res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
          res.setHeader("Content-Disposition", `attachment; filename="tack-history-${new Date().toISOString().slice(0, 10)}.xlsx"`);
          res.send(buf);
        } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      // Rev872: the tack history, kept by the plugin for every screen.
      router.get("/tack-log", (req: any, res: any) => {
        const days = Number(req.query?.days);
        const since = Number.isFinite(days) && days > 0 ? Date.now() - days * 86_400_000 : 0;
        try { res.json({ entries: _tackLog().list(since).map(withoutCurve) }); }
        catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      // Rev879: one tack in full (with its curve), for its report on the visor.
      router.get("/tack-log/entry", (req: any, res: any) => {
        const ts = Number(req.query?.ts);
        if (!Number.isFinite(ts)) return res.status(400).json({ error: "ts" });
        try {
          const e = _tackLog().get(ts);
          if (!e) return res.status(404).json({ error: "not found" });
          res.json({ entry: e });
        } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      // A screen's old local log, sent once; duplicates are skipped.
      router.post("/tack-log/import", (req: any, res: any) => {
        const list = Array.isArray(req.body?.entries) ? req.body.entries.slice(0, 1000) : [];
        try { res.json({ added: _tackLog().import(list) }); }
        catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      router.delete("/tack-log", (_req: any, res: any) => {
        try { _tackLog().clear(); res.json({ ok: true }); }
        catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
      });
      // Rev907: where each GPS value comes from right now (Setup > Main GPS).
      router.get("/gnss/now", (_req: any, res: any) => {
        const main = props.gnssMainProvider || "";
        res.json({
          main,
          now: gnssNow((p: string) => (app.getSelfPath ? app.getSelfPath(p) : null), main, Date.now()),
          stats: gnssNull.stats(),
        });
      });
      router.get("/supervisor/config", (_req: any, res: any) => {
        res.json({
          autoProfileEnabled: !!props.autoProfileEnabled,
          autoProfileLight:  props.autoProfileLight  || "",
          autoProfileMedium: props.autoProfileMedium || "",
          autoProfileHeavy:  props.autoProfileHeavy  || "",
          gustStrategy: props.gustStrategy ?? "off",
          autoDisengageOnLostAuthority: !!props.autoDisengageOnLostAuthority,
          steerRecoveryEnabled: !!props.steerRecoveryEnabled,
          rollFfGain: props.rollFfGain ?? 0,
          rollFfTauSec: props.rollFfTauSec ?? 3,
          rollFfTwaGateDeg: props.rollFfTwaGateDeg ?? 90,
          leewayAdjustment: props.leewayAdjustment ?? 0,
          failSafeBspKn: props.failSafeBspKn ?? 0,
          // Rev906: main GPS whose empty values give way to the backup
          gnssMainProvider: props.gnssMainProvider || "",
          gnssProviders: gnssNull.seenProviders(),
          gnssNullStats: gnssNull.stats(),
          bspSource: _lastBspSource,
          tackCatchupDeg: props.tackCatchupDeg ?? 0,
          tackCatchupTauSec: props.tackCatchupTauSec ?? 6,
          tackCatchupActive: tackCatchup ? tackCatchup.isActive() : false,
          // Rev299: null = legacy (every rule on defaultEnabled), otherwise
          // the exact user selection. `describe()` lets the visor render
          // the toggle list without an extra request.
          alarmsEnabled: props.alarmsEnabled ?? null,
          alarmSeverityOverrides: props.alarmSeverityOverrides ?? {},
          alarmsAvailable: alarms ? alarms.describe() : [],
          profileAdvisorEnabled: props.profileAdvisorEnabled !== false,
          profileAdvisorRmsHighDeg: props.profileAdvisorRmsHighDeg ?? 10,
          profileAdvisorRmsLowDeg: props.profileAdvisorRmsLowDeg ?? 1,
          profileAdvisorSustainSec: props.profileAdvisorSustainSec ?? 60,
          alarmLowVoltageV: props.alarmLowVoltageV ?? 11.0,
          alarmServoTempC: props.alarmServoTempC ?? 60,
          alarmServoMotorTempC: props.alarmServoMotorTempC ?? 70,
          alarmPypilotDiscSec: props.alarmPypilotDiscSec ?? 15,
          lightWindKn: props.lightWindKn ?? LIGHT_WIND_DEFAULT_KN,
          lightWindAction: props.lightWindAction ?? "warn",
          apbSource: props.apbSource ?? "auto",
          navAdvanceOn: props.navAdvanceOn ?? "circle-or-perpendicular",
          tackExitEnabled: !!props.tackExitEnabled,
          tackExitMode: props.tackExitMode ?? CLOSE_HAULED_DEFAULTS.tackExitMode,
          tackLeadDeg: props.tackLeadDeg ?? 0,
          tackSoftStart: props.tackSoftStart === true,   // Rev905
          tackTurnWind: props.tackTurnWind === "true" ? "true" : "apparent",   // Rev880
          tackExitAwaDeg: props.tackExitAwaDeg ?? CLOSE_HAULED_DEFAULTS.tackExitAwaDeg,
          tackExitRecoverPct: props.tackExitRecoverPct ?? CLOSE_HAULED_DEFAULTS.tackExitRecoverPct,
          antiHeaderMode: props.antiHeaderMode ?? CLOSE_HAULED_DEFAULTS.antiHeaderMode,
          antiHeaderCriticalDeg: props.antiHeaderCriticalDeg ?? CLOSE_HAULED_DEFAULTS.antiHeaderCriticalDeg,
          antiHeaderKickDeg: props.antiHeaderKickDeg ?? CLOSE_HAULED_DEFAULTS.antiHeaderKickDeg,
          closeHauled: closeHauled ? closeHauled.status() : null,
        });
      });
      router.post("/supervisor/config", (req: any, res: any) => {
        const _tuneBefore: Record<string, unknown> = {};
        for (const f of TACK_TUNING_FIELDS) _tuneBefore[f] = (props as any)[f];
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const b = req.body || {};
        // Rev853 (Carlos): the Smart pilot settings (and the sensor helpers,
        // tack catch-up, NAV) are for admin users; the alarm settings sent
        // here stay open to any PIN.
        if (Object.keys(b).some((k) => SUPERVISOR_ADMIN_FIELD_RE.test(k)) && !requireAdmin(req, res)) return;
        const patch: Partial<PluginProps> = {};
        if (typeof b.autoProfileEnabled === "boolean") patch.autoProfileEnabled = b.autoProfileEnabled;
        if (typeof b.autoProfileLight  === "string") patch.autoProfileLight  = b.autoProfileLight.trim();
        if (typeof b.autoProfileMedium === "string") patch.autoProfileMedium = b.autoProfileMedium.trim();
        if (typeof b.autoProfileHeavy  === "string") patch.autoProfileHeavy  = b.autoProfileHeavy.trim();
        if (b.gustStrategy === "freeze-target") patch.gustStrategy = "warn";   // Rev531
        else if (["off","warn","boost-D","temp-heavy"].includes(b.gustStrategy)) {
          patch.gustStrategy = b.gustStrategy;
        }
        if (typeof b.autoDisengageOnLostAuthority === "boolean") {
          patch.autoDisengageOnLostAuthority = b.autoDisengageOnLostAuthority;
        }
        if (typeof b.steerRecoveryEnabled === "boolean") {
          patch.steerRecoveryEnabled = b.steerRecoveryEnabled;
        }
        // Rev282: Roll FF live-tunable knobs. Clamped in normalizeProps
        // on plugin restart; also clamped here to keep an out-of-range
        // POST from taking hold.
        if (typeof b.rollFfGain === "number") {
          patch.rollFfGain = clampNumber(b.rollFfGain, 0, 2, 0);
        }
        if (typeof b.rollFfTauSec === "number") {
          patch.rollFfTauSec = clampNumber(b.rollFfTauSec, 0.5, 30, 3);
        }
        if (typeof b.rollFfTwaGateDeg === "number") {
          patch.rollFfTwaGateDeg = clampNumber(b.rollFfTwaGateDeg, 30, 179, 90);
        }
        // Rev298 (H4): leeway adjustment. Clamped 0..30; 0 = disabled.
        if (typeof b.leewayAdjustment === "number") {
          patch.leewayAdjustment = clampNumber(b.leewayAdjustment, 0, 30, 0);
        }
        // Rev299 (H2): failsafe boat speed. Clamped 0..15 kn; 0 = disabled.
        if (typeof b.failSafeBspKn === "number") {
          patch.failSafeBspKn = clampNumber(b.failSafeBspKn, 0, 15, 0);
        }
        // Rev906: a provider id (letters, digits, - _ space), "" = off.
        if (typeof b.gnssMainProvider === "string") {
          const v = b.gnssMainProvider.trim();
          if (v === "" || /^[\w \-]{1,64}$/.test(v)) patch.gnssMainProvider = v;
        }
        // Rev299 (I2): tack catch-up knobs.
        if (typeof b.tackCatchupDeg === "number") {
          patch.tackCatchupDeg = clampNumber(b.tackCatchupDeg, 0, 15, 0);
        }
        if (typeof b.tackCatchupTauSec === "number") {
          patch.tackCatchupTauSec = clampNumber(b.tackCatchupTauSec, 1, 15, 6);
        }
        // Rev299: per-rule alarm enable list. Explicit array (including
        // empty) is what the visor sends; null resets to legacy defaults.
        let alarmsEnabledTouched = false;
        if (Array.isArray(b.alarmsEnabled)) {
          patch.alarmsEnabled = b.alarmsEnabled.filter((s: unknown): s is string => typeof s === "string");
          // Rev658: the rules this list was written against.
          patch.alarmsKnown = alarms ? alarms.ruleDefaults().map((r) => r.id) : undefined;
          alarmsEnabledTouched = true;
        } else if (b.alarmsEnabled === null) {
          patch.alarmsEnabled = undefined;
          patch.alarmsKnown = undefined;
          alarmsEnabledTouched = true;
        }
        // Rev286 (B2) knobs.
        if (typeof b.profileAdvisorEnabled === "boolean") {
          patch.profileAdvisorEnabled = b.profileAdvisorEnabled;
        }
        if (typeof b.profileAdvisorRmsHighDeg === "number") {
          patch.profileAdvisorRmsHighDeg = clampNumber(b.profileAdvisorRmsHighDeg, 3, 45, 10);
        }
        if (typeof b.profileAdvisorRmsLowDeg === "number") {
          patch.profileAdvisorRmsLowDeg = clampNumber(b.profileAdvisorRmsLowDeg, 0.1, 5, 1);
        }
        if (typeof b.profileAdvisorSustainSec === "number") {
          patch.profileAdvisorSustainSec = clampNumber(b.profileAdvisorSustainSec, 15, 600, 60);
        }
        // Rev290 (E2/E3) knobs.
        if (typeof b.alarmLowVoltageV === "number") {
          patch.alarmLowVoltageV = clampNumber(b.alarmLowVoltageV, 8, 14, 11.0);
        }
        if (typeof b.alarmServoTempC === "number") {
          patch.alarmServoTempC = clampNumber(b.alarmServoTempC, 40, 85, 60);
        }
        if (typeof b.alarmServoMotorTempC === "number") {
          patch.alarmServoMotorTempC = clampNumber(b.alarmServoMotorTempC, 40, 90, 70);
        }
        if (typeof b.alarmPypilotDiscSec === "number") {
          patch.alarmPypilotDiscSec = clampNumber(b.alarmPypilotDiscSec, 3, 300, 15);
        }
        // Rev748: light wind.
        if (typeof b.lightWindKn === "number") {
          patch.lightWindKn = clampNumber(b.lightWindKn, 1, 10, LIGHT_WIND_DEFAULT_KN);
        }
        if (b.lightWindAction === "warn" || b.lightWindAction === "compass") {
          patch.lightWindAction = b.lightWindAction;
        }
        // Rev291 (F1): APB source preference (read-only side, no
        // pypilot write yet).
        if (isApbSource(b.apbSource)) {
          patch.apbSource = b.apbSource;
        }
        // Rev669: NAV waypoint advance rule.
        if (b.navAdvanceOn === "perpendicular" || b.navAdvanceOn === "circle-or-perpendicular") {
          patch.navAdvanceOn = b.navAdvanceOn;
        }
        // Rev865: close-hauled helpers.
        if (typeof b.tackExitEnabled === "boolean") patch.tackExitEnabled = b.tackExitEnabled;
        if (b.tackExitMode === "auto" || b.tackExitMode === "manual") patch.tackExitMode = b.tackExitMode;
        if ([0, 30, 45, 60].includes(Number(b.tackLeadDeg))) patch.tackLeadDeg = Number(b.tackLeadDeg);
        if (typeof b.tackSoftStart === "boolean") patch.tackSoftStart = b.tackSoftStart;   // Rev905
        // Carlos 2026-12-08: any value the sailor wants
        if (typeof b.tackExitAwaDeg === "number") patch.tackExitAwaDeg = clampNumber(b.tackExitAwaDeg, 30, 70, CLOSE_HAULED_DEFAULTS.tackExitAwaDeg);
        if (typeof b.tackExitRecoverPct === "number") patch.tackExitRecoverPct = clampNumber(b.tackExitRecoverPct, 75, 95, CLOSE_HAULED_DEFAULTS.tackExitRecoverPct);
        if (b.antiHeaderMode === "off" || b.antiHeaderMode === "shadow" || b.antiHeaderMode === "active") patch.antiHeaderMode = b.antiHeaderMode;
        if (typeof b.antiHeaderCriticalDeg === "number") patch.antiHeaderCriticalDeg = clampNumber(b.antiHeaderCriticalDeg, 15, 30, CLOSE_HAULED_DEFAULTS.antiHeaderCriticalDeg);
        if (typeof b.antiHeaderKickDeg === "number") patch.antiHeaderKickDeg = clampNumber(b.antiHeaderKickDeg, 10, 30, CLOSE_HAULED_DEFAULTS.antiHeaderKickDeg);
        Object.assign(props, patch);
        // Rev876: what changed in the tack settings, and who changed it
        try {
          const changes = diffSettings(_tuneBefore, props as any);
          if (changes.length) {
            const sx = _boatPinOf().session(req);
            const who = `${sx.valid ? (sx.alias ?? "?") : "?"} · ${_deviceName(_deviceTouch(req, res, false), req) ?? "?"}`;
            for (const c of changes) _tuningLog().add({ ts: Date.now(), field: c.field, from: c.from ?? null, to: c.to ?? null, who });
          }
        } catch { /* not critical */ }
        if (closeHauled) {
          try { closeHauled.update(_closeHauledOpts()); } catch { /* silent */ }
        }
        if (apProvider) apProvider.vtLeadDeg = props.autowindEnabled ? (props.tackLeadDeg ?? 0) : 0;   // Rev874/876
        // Rev292 (bug A): hot-apply the pypilot-disconnect sustain
        // window so the sailor sees the change without a plugin restart.
        if (typeof patch.alarmPypilotDiscSec === "number" && alarms) {
          try { alarms.setRuleSustain("pypilot-disconnected", patch.alarmPypilotDiscSec); }
          catch { /* silent */ }
        }
        // Rev282: hot-apply Roll FF options so the sailor sees the
        // effect on the sample tick without a plugin restart.
        if (rollFf && (patch.rollFfGain !== undefined || patch.rollFfTauSec !== undefined || patch.rollFfTwaGateDeg !== undefined)) {
          try {
            rollFf.update({
              gain: props.rollFfGain ?? 0,
              tauSec: props.rollFfTauSec ?? 3,
              twaGateDeg: props.rollFfTwaGateDeg ?? 90,
            });
          } catch { /* silent */ }
        }
        // Rev298 (H4): hot-apply leeway adjustment.
        if (leewayEst && patch.leewayAdjustment !== undefined) {
          try { leewayEst.update({ adj: props.leewayAdjustment ?? 0 }); }
          catch { /* silent */ }
        }
        // Rev299 (H2): hot-apply failsafe BSP.
        if (bspResolver && patch.failSafeBspKn !== undefined) {
          try { bspResolver.update({ failSafeBspKn: props.failSafeBspKn ?? 0 }); }
          catch { /* silent */ }
        }
        // Rev299 (I2): hot-apply tack catch-up.
        if (tackCatchup && (patch.tackCatchupDeg !== undefined || patch.tackCatchupTauSec !== undefined)) {
          try {
            tackCatchup.update({
              offsetDeg: props.tackCatchupDeg ?? 0,
              tauSec: props.tackCatchupTauSec ?? 6,
            });
          } catch { /* silent */ }
        }
        // Rev299: hot-apply per-rule alarm enable list. `alarmsEnabledTouched`
        // covers the null-to-legacy reset case where `patch.alarmsEnabled`
        // is intentionally undefined.
        if (alarms && alarmsEnabledTouched) {
          try { applyAlarmsEnabled(props.alarmsEnabled); } catch { /* silent */ }
        }
        // Rev286 (B2): hot-apply advisor thresholds; also reset its
        // sustain timers if the sailor disabled the feature outright,
        // so a later re-enable starts clean.
        if (profileAdvisor && (
          patch.profileAdvisorRmsHighDeg !== undefined ||
          patch.profileAdvisorRmsLowDeg !== undefined ||
          patch.profileAdvisorSustainSec !== undefined ||
          patch.profileAdvisorEnabled !== undefined
        )) {
          try {
            profileAdvisor.update({
              rmsHighDeg: props.profileAdvisorRmsHighDeg ?? 10,
              rmsLowDeg:  props.profileAdvisorRmsLowDeg  ?? 1,
              sustainSec: props.profileAdvisorSustainSec ?? 60,
            });
            if (patch.profileAdvisorEnabled === false) {
              profileAdvisor.reset();
              publishProfileAdvisorNormal();
            }
          } catch { /* silent */ }
        }
        try {
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch (e: any) {
          return res.status(500).json({ error: e?.message || String(e) });
        }
        res.json({ ok: true, applied: patch });
      });

      // Rev291 (F1): APB target preview. Reads the current SK course
      // data via app.getCourse and returns what the AP *would* steer to
      // if the plugin drove NAV directly. Diagnostic only â€” pypilot's
      // own nav mode is still the one commanding the pilot.
      router.get("/nav/apb-preview", async (_req: any, res: any) => {
        try {
          const cdata = (app.getCourse ? await app.getCourse() : null) as CourseData | null;
          const pref: ApbSource = (props.apbSource as ApbSource) || "auto";
          const target = computeApbTarget(cdata, pref);
          const divergence = apbDivergence(cdata);
          const targetDeg = target.targetRad != null
            ? (target.targetRad * 180 / Math.PI + 360) % 360
            : null;
          res.json({
            preference: pref,
            hasWaypoint: !!cdata?.nextPoint,
            target: {
              rad: target.targetRad,
              deg: targetDeg,
              source: target.source,
              fallback: target.fallback,
            },
            xteM: target.xteM,
            distanceM: target.distanceM,
            divergence: {
              bothPresent: divergence.bothPresent,
              rad: divergence.divergenceRad,
              deg: divergence.divergenceRad != null ? divergence.divergenceRad * 180 / Math.PI : null,
            },
            appliedToAp: false,
            note: "This value is computed and displayed but NOT written to pypilot. The pilot's own nav mode remains the authoritative source.",
          });
        } catch (e: any) {
          res.status(500).json({ error: String(e?.message || e) });
        }
      });

      // Rev296 (Carlos, navigating - bug D): audit trail of profile
      // switches. Answers "who cargÃ³ default?" â€” shows the last N
      // changes with source attribution (user / auto-profile /
      // gust-heavy / doctor / external / etc).
      router.get("/profile-change-log", (_req: any, res: any) => {
        res.json({
          current: profileChangeLog.current(),
          summary: profileChangeLog.summary(),
          entries: profileChangeLog.entries(),
        });
      });

      // Rev569: per-profile history and look-alike names for the manager.
      router.get("/profiles/lineage", (_req: any, res: any) => {
        const names: string[] = Array.isArray((client?.getValues() as any)?.["profiles"])
          ? ((client!.getValues() as any)["profiles"] as unknown[]).map(String) : [];
        res.json({ lineage: props.profileLineage ?? {}, lookAlikes: lookAlikes(names) });
      });

      // Rev289 (B5): profile metadata store.
      //   GET    /profiles/metadata          - full map + activePilot + availablePilots + CONDITIONS
      //   PUT    /profiles/metadata/:name    - upsert one entry {condition?, notes?}
      //   DELETE /profiles/metadata/:name    - remove one entry
      router.get("/profiles/metadata", (_req: any, res: any) => {
        const store = props.profileMetadata ?? {};
        let activePilot: string | null = null;
        const pilots = new Set<string>();
        if (client) {
          const values = client.getValues();
          activePilot = typeof values["ap.pilot"] === "string" ? String(values["ap.pilot"]) : null;
          for (const k of Object.keys(client.getCatalog())) {
            const m = /^ap\.pilots\.([^.]+)\./.exec(k);
            if (m) pilots.add(m[1]);
          }
        }
        res.json({
          activePilot,
          availablePilots: Array.from(pilots).sort(),
          metadata: store,
          conditions: PROFILE_CONDITIONS,
        });
      });
      router.put("/profiles/metadata/:name", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const name = String(req.params?.name || "").trim();
        if (!name) return res.status(400).json({ error: "profile name required in path" });
        const err = pmValidateUpsert(req.body);
        if (err) return res.status(400).json({ error: err });
        const store: ProfileMetadata = props.profileMetadata ?? {};
        const entry = pmUpsert(store, name, req.body || {}, Date.now());
        props.profileMetadata = store;
        try {
          app.savePluginOptions?.(props, () => { /* silent */ });
        } catch (e: any) {
          return res.status(500).json({ error: String(e?.message || e) });
        }
        res.json({ ok: true, name, entry });
      });
      router.delete("/profiles/metadata/:name", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const name = String(req.params?.name || "").trim();
        if (!name) return res.status(400).json({ error: "profile name required in path" });
        const store: ProfileMetadata = props.profileMetadata ?? {};
        const existed = pmRemove(store, name);
        props.profileMetadata = store;
        try {
          app.savePluginOptions?.(props, () => { /* silent */ });
        } catch (e: any) {
          return res.status(500).json({ error: String(e?.message || e) });
        }
        res.json({ ok: true, name, existed });
      });

      // Rev286 (B2): profile advisor state for the Smart Pilot card.
      router.get("/advisor/status", (_req: any, res: any) => {
        if (!profileAdvisor) { res.status(503).json({ error: "not initialised" }); return; }
        const st = profileAdvisor.status();
        res.json({
          enabled: !!props.profileAdvisorEnabled,
          ...st,
        });
      });

      // Rev283: persistent servo error log (C1).
      //   GET  /servo-error-log         - list every recorded fault (newest last)
      //                                   plus a peak summary of the 30 s
      //                                   pre-fault telemetry window.
      //   POST /servo-error-log/clear   - wipe RAM + delete the JSONL file.
      //                                   Requires allowWrites.
      router.get("/servo-error-log", (_req: any, res: any) => {
        if (!servoErrorLog) { res.status(503).json({ error: "not initialised" }); return; }
        res.json({ entries: servoErrorLog.entries() });
      });
      router.post("/servo-error-log/clear", (_req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (!servoErrorLog) return res.status(503).json({ error: "not initialised" });
        servoErrorLog.clear();
        res.json({ ok: true });
      });

      // Rev285 (A1): high-level tuning knobs. Three sliders that map
      // onto pypilot's raw P/I/D/DD via the pure module tuning-knobs.ts.
      //
      //   GET  /tuning/knobs           - describe the currently-active
      //                                  pilot: its id, its available
      //                                  gains from the catalog, and
      //                                  the neutral knob positions.
      //                                  Frontend uses this to prime the
      //                                  panel.
      //   POST /tuning/knobs           - compute (and optionally apply)
      //                                  gains for a given knob triple.
      //                                  Body: {
      //                                    pilotId?: string,
      //                                    baseline: { P,I,D,DD },
      //                                    knobs:    { aggressivity, understeerOversteer, balanceHeadingRate },
      //                                    apply?: boolean (default false)
      //                                  }
      //                                  Response: { computed, applied,
      //                                              applyErrors: string[] }.
      router.get("/tuning/knobs", (_req: any, res: any) => {
        if (!client) { res.status(503).json({ error: "pypilot client not connected" }); return; }
        const values = client.getValues();
        const activePilot = typeof values["ap.pilot"] === "string" ? String(values["ap.pilot"]) : "basic";
        const current: GainSet = {
          P:  numberOr0(values[`ap.pilot.${activePilot}.P`]),
          I:  numberOr0(values[`ap.pilot.${activePilot}.I`]),
          D:  numberOr0(values[`ap.pilot.${activePilot}.D`]),
          DD: numberOr0(values[`ap.pilot.${activePilot}.DD`]),
        };
        // Enumerate available pilots from the catalog (any key
        // ap.pilots.<name> matches). Keeps ordering stable.
        const pilots = new Set<string>();
        for (const k of Object.keys(client.getCatalog())) {
          const m = /^ap\.pilots\.([^.]+)\./.exec(k);
          if (m) pilots.add(m[1]);
        }
        res.json({
          activePilot,
          availablePilots: Array.from(pilots).sort(),
          currentGains: current,
          neutralKnobs: NEUTRAL_KNOBS,
        });
      });
      router.post("/tuning/knobs", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (!client) return res.status(503).json({ error: "pypilot client not connected" });
        const body = req.body || {};
        const knobsErr = validateKnobs(body.knobs);
        if (knobsErr) return res.status(400).json({ error: knobsErr });
        const baseErr = validateBaseline(body.baseline);
        if (baseErr) return res.status(400).json({ error: baseErr });
        const values = client.getValues();
        const activePilot = typeof values["ap.pilot"] === "string" ? String(values["ap.pilot"]) : "basic";
        const pilotId = typeof body.pilotId === "string" && body.pilotId.length > 0
          ? String(body.pilotId) : activePilot;
        const baseline = body.baseline as GainSet;
        const knobs = body.knobs as TuningKnobs;
        const apply = body.apply === true;
        const computed = roundGains(computeGains(baseline, knobs));
        // Guard: refuse to apply if the pilotId is not one we know from
        // the catalog. Otherwise a typo could set values under a bogus
        // path that pypilot silently ignores or, worse, creates.
        const catalog = client.getCatalog();
        const pilotKnown = Object.keys(catalog).some(k => k.startsWith(`ap.pilots.${pilotId}.`));
        if (apply && !pilotKnown) {
          return res.status(400).json({ error: `pilotId '${pilotId}' not present in pypilot catalog`, computed });
        }
        let applied = false;
        const applyErrors: string[] = [];
        if (apply) {
          for (const gainKey of ["P", "I", "D", "DD"] as const) {
            const target = `ap.pilot.${pilotId}.${gainKey}`;
            const value = computed[gainKey];
            try { client.set(target, value); }
            catch (e: any) { applyErrors.push(`${target}: ${e?.message || e}`); }
          }
          applied = applyErrors.length === 0;
        }
        res.json({
          pilotId,
          baseline,
          knobs,
          computed,
          applied,
          applyErrors,
        });
      });

      // Rev282: Roll FF diagnostic snapshot for the visor.
      router.get("/roll-ff/status", (_req: any, res: any) => {
        if (!rollFf) { res.status(503).json({ error: "not initialised" }); return; }
        const st = rollFf.getState();
        const o = rollFf.getOptions();
        res.json({
          gain: o.gain,
          tauSec: o.tauSec,
          twaGateDeg: o.twaGateDeg,
          maxDeltaRad: o.maxDeltaRad,
          rollHpRad: st.rollHpRad,
          hasSample: st.hasSample,
          lastDeltaRad: _lastRollFfDeltaRad,
          appliedToAp: false,
          note: "Delta is computed and published under steering.autopilot.pypilot.tuning.rollFf.* but NOT applied to the pilot yet. Sea trial gates the enable switch.",
        });
      });

      router.get("/log-capture/status", (_req: any, res: any) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        const file = _lcTodayPath();
        let fileSize = 0;
        try { fileSize = fs.statSync(file).size; } catch {}
        res.json({
          enabled: !!logCaptureTimer,
          configured: !!(props.host && props.sshPassword),
          intervalSec: Math.max(30, Number(props.logCaptureIntervalSec) || 60),
          lastRunTs: logCaptureLastRunTs,
          lastAppendedBytes: logCaptureLastAppendedBytes,
          lastError: logCaptureLastError,
          todayFile: file,
          todayFileSize: fileSize,
          bufferedLines: logCaptureTailBuffer.length,
        });
      });
      router.post("/log-capture/start", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (_sshUnavailable()) return res.status(400).json({ error: _sshUnavailable() });
        _lcStart();
        // Persist opt-in so it survives restarts.
        try {
          props.logCaptureEnabled = true;
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch {}
        res.json({ ok: true, enabled: true });
      });
      router.post("/log-capture/stop", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        _lcStop();
        try {
          props.logCaptureEnabled = false;
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch {}
        res.json({ ok: true, enabled: false });
      });
      router.get("/log-capture/tail", (req: any, res: any) => {
        const n = Math.max(1, Math.min(LOG_CAPTURE_TAIL_MAX, Number(req.query?.lines) || 200));
        const lines = logCaptureTailBuffer.slice(-n);
        res.type("text/plain").send(lines.join("\n"));
      });
      router.get("/log-capture/download", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const path = require("path");
        const file = _lcTodayPath();
        if (!fs.existsSync(file)) {
          res.type("text/plain").send("(no data yet)");
          return;
        }
        res.setHeader("Content-Disposition", `attachment; filename="${path.basename(file)}"`);
        res.type("text/plain").sendFile(file);
      });

      // ============================================================
      // Rev143 (Carlos): navigation session recorder endpoints
      // ============================================================
      // Session state (running / tags / sample count) + read of the
      // archived JSONL files. Downloads go straight to the user; the
      // idea is they email/WhatsApp them to the maintainer, who runs
      // an offline AI analysis and hands back an "advice" JSON that
      // the visor then displays under a "Consejos recibidos" panel.
      router.get("/session-recorder/status", (_req: any, res: any) => {
        res.json({
          enabled: !!props.sessionRecorderEnabled,
          recording: sessionRecorder ? sessionRecorder.isRecording() : false,
          sessionId: sessionRecorder ? sessionRecorder.currentSessionId() : null,
          startTs: sessionRecorder ? sessionRecorder.currentStartTs() : null,
          samples: sessionRecorder ? sessionRecorder.currentSampleCount() : 0,
          tags: sessionRecorder ? sessionRecorder.currentTags() : {},
          // Rev176 (Carlos): expose the debounce counters so the
          // diagnostics page can flag a rogue engage/disengage source.
          bouncesFiltered: _engagedBouncesFiltered,
          lastBounceMs: _engagedLastFilteredMs || null,
          lastBounceDetails: _engagedLastFilteredDetails,
        });
      });

      // ==== Rev322 (Carlos, 2026-09-27): Maneuver Trace Log ====
      // Sailor toggles it from the visor Setup card during sea trial.
      // The visor POSTs one event per user action; we snapshot pypilot
      // state right then AND again 300 ms later so a forensic pass can
      // see whether the AP obeyed. Ring buffer + JSONL to disk.
      router.get("/maneuver-trace/status", (_req: any, res: any) => {
        if (!maneuverTrace) { res.status(503).json({ error: "not initialised" }); return; }
        res.json(maneuverTrace.status());
      });
      router.post("/maneuver-trace/start", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!maneuverTrace) return res.status(503).json({ error: "not initialised" });
        maneuverTrace.start();
        // Persist opt-in so the trace survives a plugin restart during
        // the sea trial (writing options triggers a plugin reload, so
        // do it after start() to avoid the current instance vanishing
        // mid-request).
        try {
          props.maneuverTraceEnabled = true;
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch {}
        res.json({ ok: true, ...maneuverTrace.status() });
      });
      router.post("/maneuver-trace/stop", (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!maneuverTrace) return res.status(503).json({ error: "not initialised" });
        maneuverTrace.stop();
        try {
          props.maneuverTraceEnabled = false;
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch {}
        res.json({ ok: true, ...maneuverTrace.status() });
      });
      router.get("/maneuver-trace/tail", (req: any, res: any) => {
        if (!maneuverTrace) return res.status(503).json({ error: "not initialised" });
        const n = Math.max(1, Math.min(500, Number(req.query?.n) || 100));
        res.json({ entries: maneuverTrace.tail(n) });
      });
      // Rev323 (Carlos, 2026-09-27): visor-side pseudo-modo gate for
      // heading-deviation / cruise-drift / unable-to-steer. Visor
      // POSTs {active:true} on aproadoExecute / empopadoExecute and
      // {active:false} on their teardowns. Independent of trace log.
      router.get("/maneuver-state", (_req: any, res: any) => {
        res.json({ pseudoActive: _pseudoActive() });
      });
      router.post("/maneuver-state", (req: any, res: any) => {
        const body = req.body || {};
        let ended = false;
        if (body.active === false && Array.isArray(body.ids)) maneuverGate.endIds(body.ids, Date.now());
        else ended = maneuverGate.update(body.active, body.id, Date.now()) === "ended";
        _publishManeuverKind();
        res.json({ ok: true, pseudoActive: _pseudoActive(), ended });
      });
      const validKinds: ManeuverEventKind[] = [
        "aproado_start", "aproado_pick", "aproado_teardown",
        "empopado_start", "empopado_pick", "empopado_teardown",
        "tack_tap", "tack_cancel",
        "mode_change", "target_put", "engage", "disengage", "nudge", "other",
      ];
      router.post("/maneuver-trace/event", (req: any, res: any) => {
        if (!maneuverTrace) return res.status(503).json({ error: "not initialised" });
        const body = req.body || {};
        const kind = String(body.kind || "").trim() as ManeuverEventKind;
        if (!validKinds.includes(kind)) {
          return res.status(400).json({ error: "unknown kind", kind });
        }
        const payload = (body.payload && typeof body.payload === "object") ? body.payload : {};
        const visorRev = typeof body.visorRev === "string" ? body.visorRev : undefined;
        const pre = _captureManeuverContext();
        const entry = maneuverTrace.record(
          { kind, payload, visorRev },
          pre,
          () => _captureManeuverContext(),
        );
        res.json({ ok: true, ts: entry.ts, kind: entry.kind });
      });
      // Rev468 (Carlos safety audit 2026-10-12): batch endpoint. The
      // single-event endpoint above was generating hundreds of POSTs
      // per minute during active navigation, saturating the sailor's
      // flaky 4G link. This endpoint accepts {events: [{kind, payload,
      // visorRev}, ...]} and records them in order. Malformed events
      // are skipped silently (never block the batch). The visor side
      // (public/app.js _mtLog + _mtFlush) encola localmente y envÃ­a
      // cada 2 s en vez de uno a uno â€” ~20x menos HTTP overhead en
      // navegaciÃ³n con muchos deltas.
      router.post("/maneuver-trace/events", (req: any, res: any) => {
        if (!maneuverTrace) return res.status(503).json({ error: "not initialised" });
        const body = req.body || {};
        const events = Array.isArray(body.events) ? body.events : null;
        if (!events) return res.status(400).json({ error: "events must be an array" });
        let count = 0, skipped = 0;
        for (const ev of events) {
          const kind = String(ev && ev.kind || "").trim() as ManeuverEventKind;
          if (!validKinds.includes(kind)) { skipped++; continue; }
          const payload = (ev.payload && typeof ev.payload === "object") ? ev.payload : {};
          const visorRev = typeof ev.visorRev === "string" ? ev.visorRev : undefined;
          const pre = _captureManeuverContext();
          maneuverTrace.record(
            { kind, payload, visorRev },
            pre,
            () => _captureManeuverContext(),
          );
          count++;
        }
        res.json({ ok: true, count, skipped });
      });
      // Rev176 (Carlos): manual purge endpoint - lets the user clear
      // legacy short-session noise on demand from Setup.
      router.post("/session-recorder/purge-short", (_req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const r = sessionRecorder.pruneShortSessions();
        res.json({ ok: true, ...r });
      });
      router.post("/session-recorder/tags", (req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        if (!sessionRecorder.isRecording()) return res.status(400).json({ error: "no active session" });
        const patch: SessionTags = req.body?.tags && typeof req.body.tags === "object" ? req.body.tags : {};
        sessionRecorder.updateTags(patch);
        res.json({ ok: true, tags: sessionRecorder.currentTags() });
      });
      router.get("/session-recorder/list", (_req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const rows = sessionRecorder.list();
        const summaries = rows.map((r) => ({
          id: r.id,
          startTs: r.startTs,
          endTs: r.endTs,
          durationSec: r.endTs && r.startTs ? Math.round((r.endTs - r.startTs) / 1000) : null,
          samples: r.sampleCount,
          tags: r.tags,
          pilot: r.pilot,
          profile: r.profile,
          hasAdvice: _sessionHasAdvice(r.id),
          // Rev568: numbers only; the change list comes from /summary.
          summary: r.summary ?? null,
        }));
        res.json({ sessions: summaries });
      });
      // Rev571: gain watchdog status, and the dock test of it:
      //   POST /gain-guard/dock-test {testProfile}  switch to testProfile
      //        under a lease (AP must be OFF); freeze Signal K and the
      //        watchdog must switch back to the profile active before.
      //   POST /gain-guard/end                      end it normally.
      router.get("/gain-guard/status", (_req: any, res: any) => {
        if (gainGuardOff) return res.json({ off: true, reason: gainGuardOff });
        if (!gainGuard) return res.status(503).json({ error: "gain guard not initialised" });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs"); const pth = require("path");
        let logTail: string[] = [];
        try {
          const f = pth.join(app.getDataDirPath ? app.getDataDirPath() : ".", "gain-watchdog", "watchdog.log");
          logTail = String(fs.readFileSync(f, "utf8")).trim().split("\n").slice(-20);
        } catch { /* no log yet */ }
        res.json({ ...gainGuard.status(), logTail });
      });
      router.post("/gain-guard/dock-test", (req: any, res: any) => {
        if (gainGuardOff) return res.status(409).json({ error: gainGuardOff });
        if (!gainGuard || !client) return res.status(503).json({ error: "not ready" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const pv = client.getValues() as any;
        if (pv["ap.enabled"] === true || pv["ap.enabled"] === 1) return res.status(409).json({ error: "disengage the autopilot first" });
        const test = String(req.body?.testProfile || "");
        const from = typeof pv["profile"] === "string" ? pv["profile"] : null;
        const list: string[] = Array.isArray(pv["profiles"]) ? pv["profiles"].map(String) : [];
        if (!from || !test || test === from || !list.includes(test)) {
          return res.status(400).json({ error: "testProfile must be an existing profile other than the active one", active: from });
        }
        // Rev578 (GPT audit B02): only switch once the protection is armed.
        void (async () => {
          try {
            const armed = await gainGuard!.begin({ restoreProfile: from, testProfile: test, reason: "dock test" });
            if (!armed.ok) return res.status(500).json({ error: `watchdog not armed: ${armed.error}` });
            const trialId = armed.id!;
            try { profileChangeLog.markPlannedWrite(test, "user", "watchdog dock test"); } catch { /* silent */ }
            // Rev583 (self-audit): a refused switch is not a running test.
            if (!client || !client.set("profile", test)) {
              gainGuard!.end(trialId);
              return res.status(502).json({ error: "pypilot did not accept the profile switch; test not started" });
            }
            // Rev574 (audit #H): a test nobody finishes ends by itself.
            // Rev580 (GPT re-audit R03): only this trial, and only switching
            // back if the test profile is still active (a profile the sailor
            // picked meanwhile wins, as in the watchdog).
            setTimeout(() => {
              const l = gainGuard?.status().lease;
              if (!l || !l.active || l.id !== trialId) return;
              void _gainTrialFinish(from, "watchdog dock test timeout", { id: trialId, onlyIfActive: test });
            }, 120_000);
            res.json({ ok: true, restoreProfile: from, testProfile: test });
          } catch (e: any) {
            if (!res.headersSent) res.status(500).json({ error: String(e?.message || e) });
          }
        })();
      });
      router.post("/gain-guard/end", (_req: any, res: any) => {
        if (!gainGuard || !client) return res.status(503).json({ error: "not ready" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const l = gainGuard.status().lease;
        if (!l || !l.active) { gainGuard.end(); return res.json({ ok: true, restored: null }); }
        void _gainTrialFinish(l.restoreProfile, "watchdog test end", { id: l.id }).then((ok) => res.json({
          ok, restored: ok ? l.restoreProfile : null,
          ...(ok ? {} : { note: "not confirmed: renewals stopped, the watchdog restores it" }),
        }));
      });

      // Rev570: navigation database status and monthly files.
      router.get("/nav-db/status", (_req: any, res: any) => {
        if (!navDb) return res.status(503).json({ error: "nav-db not initialised" });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs"); const pth = require("path");
        const st = navDb.stats();
        const files = navDb.files().map((f) => {
          let size = 0;
          try { size = fs.statSync(pth.join(st.dir, f)).size; } catch { /* silent */ }
          return { file: f, size };
        });
        res.json({ rowsThisRun: st.rowsThisRun, lastRow: st.lastRow, files });
      });
      router.get("/nav-db/download/:file", (req: any, res: any) => {
        if (!navDb) return res.status(503).json({ error: "nav-db not initialised" });
        const f = String(req.params.file || "");
        if (!/^windows-\d{6}\.jsonl$/.test(f)) return res.status(400).json({ error: "bad file" });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const pth = require("path");
        res.setHeader("Content-Disposition", `attachment; filename="${f}"`);
        res.type("application/x-ndjson").sendFile(pth.join(navDb.stats().dir, f), (err: any) => {
          if (err && !res.headersSent) res.status(404).json({ error: "not found" });
        });
      });
      // Rev568: one session's summary and its profile / gain changes.
      router.get("/session-recorder/session/:id/summary", (req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        const row = sessionRecorder.list().find((r) => r.id === id);
        if (!row) return res.status(404).json({ error: "not found" });
        res.json({
          id: row.id, startTs: row.startTs, endTs: row.endTs, samples: row.sampleCount,
          tags: row.tags, pilot: row.pilot, profile: row.profile, gainsAtStart: row.gainsAtStart,
          summary: row.summary ?? null, changes: row.changes ?? [], shadow: row.shadow ?? null,
        });
      });
      router.get("/session-recorder/download/:id", (req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        if (!id) return res.status(400).json({ error: "bad id" });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        const file = sessionRecorder.fileFor(id);
        if (!fs.existsSync(file)) return res.status(404).json({ error: "not found" });
        res.setHeader("Content-Disposition", `attachment; filename="session-${id}.jsonl"`);
        res.type("application/x-ndjson").sendFile(file);
      });
      router.delete("/session-recorder/session/:id", (req: any, res: any) => {
        if (!sessionRecorder) return res.status(503).json({ error: "recorder not initialised" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        const ok = sessionRecorder.deleteSession(id);
        // Also drop advice tied to this session if present.
        try { _sessionDeleteAdvice(id); } catch { /* silent */ }
        res.json({ ok });
      });

      // ============================================================
      // Rev178 (Carlos): trip recorder endpoints
      // ============================================================
      router.get("/trip-recorder/status", (_req: any, res: any) => {
        res.json({
          // Rev328: expose the master enable so the visor toggle stays
          // in sync across devices.
          enabled: props.tripRecorderEnabled !== false,
          recording: tripRecorder ? tripRecorder.isRecording() : false,
          tripId: tripRecorder ? tripRecorder.currentTripId() : null,
          startTs: tripRecorder ? tripRecorder.currentStartTs() : null,
          samples: tripRecorder ? tripRecorder.currentSampleCount() : 0,
          paused: tripRecorder ? tripRecorder.isPaused() : false,   // Rev648
          hold: tripManualHold,
          navState: lastNavState,
        });
      });
      // Rev328 (Carlos, 2026-09-28): master enable/disable from the
      // visor. Persists via savePluginOptions so it survives restarts.
      router.post("/trip-recorder/enable", (req: any, res: any) => {
        const body = req.body || {};
        if (typeof body.enabled !== "boolean") {
          return res.status(400).json({ error: "enabled (boolean) required" });
        }
        props.tripRecorderEnabled = body.enabled;
        try {
          app.savePluginOptions?.(props, () => { /* noop */ });
        } catch (e: any) {
          return res.status(500).json({ error: String(e?.message || e) });
        }
        res.json({ ok: true, enabled: props.tripRecorderEnabled });
      });
      // Rev857 (Carlos 2026-12-06: "el invitado no debiera poder ver la
      // bitácora, solo el viaje en curso"): with the PIN on, past trips are
      // the master's; anybody else sees only the trip being recorded.
      const _tripOpenTo = (req: any, id: string): boolean =>
        _boatPinOf().allowsMaster(req) || (!!tripRecorder && id === tripRecorder.currentTripId());
      router.get("/trip-recorder/list", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        // Return list + attach summary for each so the visor can render
        // the card grid with one call.
        const liveId = tripRecorder.currentTripId();
        const rows = tripRecorder.list().filter((r) => _tripOpenTo(req, r.id)).map((r) => ({
          ...r,
          summary: tripRecorder!.summary(r.id),
          // Rev516: the trip being recorded right now.
          live: r.id === liveId,
        }));
        res.json({ trips: rows, pastHidden: !_boatPinOf().allowsMaster(req) });
      });
      router.get("/trip-recorder/summary/:id", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        if (!_tripOpenTo(req, id)) return res.status(403).json({ error: "master PIN required", masterRequired: true });
        const sum = tripRecorder.summary(id);
        if (!sum) return res.status(404).json({ error: "not found" });
        // Rev327 (Carlos, 2026-09-28): attach the friendly name if the
        // sailor set one via /trip-recorder/trip/:id/name.
        res.json({ ...sum, name: tripRecorder.getName(id) });
      });
      // Rev327 (Carlos, 2026-09-28): rename a trip. Sidecar file
      // trip-<id>.name.txt keeps the friendly name out of the JSONL
      // so summaries never get regenerated on a rename.
      router.patch("/trip-recorder/trip/:id/name", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (!_masterOnly(req, res)) return;   // Rev857
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        const body = req.body || {};
        const name = typeof body.name === "string" ? body.name : "";
        const r = tripRecorder.renameTrip(id, name);
        if (!r.ok) return res.status(500).json({ error: r.error || "rename failed" });
        res.json({ ok: true, id, name: r.name });
      });
      router.get("/trip-recorder/download/:id", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        if (!_tripOpenTo(req, id)) return res.status(403).json({ error: "master PIN required", masterRequired: true });   // Rev857
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require("fs");
        // Rev516: trip in progress -> write the pending samples first.
        if (id === tripRecorder.currentTripId()) tripRecorder.flushNow();
        const file = tripRecorder.jsonlPath(id);
        if (!fs.existsSync(file)) return res.status(404).json({ error: "not found" });
        res.setHeader("Content-Disposition", `attachment; filename="trip-${id}.jsonl"`);
        res.type("application/x-ndjson").sendFile(file);
      });
      // Rev648 (Carlos 2026-11-06): the sailor drives the trip in progress.
      //   stop    - close it now, with its summary
      //   pause / resume
      //   discard - throw it away (needs allowWrites, like delete)
      //   restart - throw it away and start a new one now
      //   start   - start one now (after a manual stop, or moored)
      router.post("/trip-recorder/control", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        if (props.tripRecorderEnabled === false) return res.status(409).json({ error: "logbook disabled" });
        const action = String(req.body?.action || "");
        if ((action === "discard" || action === "restart") && !props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        // Rev857: throwing a trip away is the master's (stop / pause / start are anybody's).
        if ((action === "discard" || action === "restart") && !_masterOnly(req, res)) return;
        const stateRaw = app.getSelfPath ? app.getSelfPath("navigation.state.value") : null;
        const navState = typeof stateRaw === "string" ? stateRaw : "moored";
        let ok = false;
        let summary: unknown = null;
        if (action === "stop") {
          ok = tripRecorder.isRecording();
          if (ok) { summary = tripRecorder.stop(); tripManualHold = true; }
        } else if (action === "pause") ok = tripRecorder.pause();
        else if (action === "resume") ok = tripRecorder.resume();
        else if (action === "discard") {
          ok = tripRecorder.discardCurrent();
          if (ok) tripManualHold = true;
        } else if (action === "restart" || action === "start") {
          if (action === "restart") tripRecorder.discardCurrent();
          if (!tripRecorder.isRecording()) { _tripOpen(navState); tripManualHold = false; }
          ok = tripRecorder.isRecording();
        } else return res.status(400).json({ error: "unknown action" });
        res.json({ ok, action, summary, discardedShort: action === "stop" && ok && summary == null });
      });
      router.delete("/trip-recorder/trip/:id", (req: any, res: any) => {
        if (!tripRecorder) return res.status(503).json({ error: "recorder not initialised" });
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (!_masterOnly(req, res)) return;   // Rev857
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        const ok = tripRecorder.deleteTrip(id);
        res.json({ ok });
      });
      // Advice files land here from an off-boat analysis. The visor
      // fetches them under /session-recorder/advice to render the
      // "Consejos recibidos" list.
      function _sessionAdviceDir(): string {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        const dir = p.join((app.getDataDirPath ? app.getDataDirPath() : "."), "session-advice");
        try { fs2.mkdirSync(dir, { recursive: true }); } catch {}
        return dir;
      }
      function _sessionHasAdvice(id: string): boolean {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        try { return fs2.existsSync(p.join(_sessionAdviceDir(), `advice-${id}.json`)); } catch { return false; }
      }
      function _sessionDeleteAdvice(id: string): void {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        try { fs2.unlinkSync(p.join(_sessionAdviceDir(), `advice-${id}.json`)); } catch {}
      }
      router.get("/session-recorder/advice", (_req: any, res: any) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        const dir = _sessionAdviceDir();
        const out: any[] = [];
        try {
          const files = fs2.readdirSync(dir).filter((f: string) => f.startsWith("advice-") && f.endsWith(".json"));
          for (const f of files) {
            try {
              const raw = fs2.readFileSync(p.join(dir, f), "utf8");
              const j = JSON.parse(raw);
              j.__file = f;
              out.push(j);
            } catch { /* skip corrupt */ }
          }
        } catch { /* empty dir */ }
        out.sort((a, b) => (b.analyzedAt || 0) - (a.analyzedAt || 0));
        res.json({ advice: out });
      });
      router.post("/session-recorder/advice", (req: any, res: any) => {
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const body = req.body || {};
        const sessionId = String(body.sessionId || "").replace(/[^A-Za-z0-9\-]/g, "");
        if (!sessionId) return res.status(400).json({ error: "sessionId required" });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        try {
          const payload = { ...body, sessionId, analyzedAt: body.analyzedAt || Date.now() };
          fs2.writeFileSync(p.join(_sessionAdviceDir(), `advice-${sessionId}.json`), JSON.stringify(payload, null, 2));
          res.json({ ok: true });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || String(e) });
        }
      });
      router.post("/session-recorder/advice/:id/helpful", (req: any, res: any) => {
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9\-]/g, "");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs2 = require("fs");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const p = require("path");
        try {
          const file = p.join(_sessionAdviceDir(), `advice-${id}.json`);
          const j = JSON.parse(fs2.readFileSync(file, "utf8"));
          j.userFeedback = req.body?.feedback || "helpful";
          j.feedbackTs = Date.now();
          fs2.writeFileSync(file, JSON.stringify(j, null, 2));
          res.json({ ok: true });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || String(e) });
        }
      });

      // ============================================================
      // Rev140 (Carlos, following Sean D'Epagnier): dynamic watch focus
      // ============================================================
      // The visor calls /watch/focus when a tab that shows detailed
      // values opens (Tune -> pilot gains, Setup > Calibration ->
      // RangeSettings). The plugin bumps the requested keys to the
      // asked period for at most ttlSec seconds; when the tab
      // closes the sweep timer (5 s cadence) drops them back to their
      // resting rate. Cap keys per request and honour a min period so
      // a runaway client cannot pin pypilot_web.
      router.post("/watch/focus", (req: any, res: any) => {
        const body = req.body || {};
        const keysReq = Array.isArray(body.keys) ? body.keys : [];
        // Rev251 (audit fix 10): scope each focus by owner id so a
        // second visor cannot inadvertently retract our subscriptions.
        // Missing owner => "default" (older visors); still isolated
        // from any owner that DID identify itself.
        const owner = typeof body.owner === "string" && body.owner.length > 0
          ? body.owner.slice(0, 128)
          : "default";
        const period = Math.max(
          WATCH_FOCUS_MIN_PERIOD_S,
          Number(body.periodSec) > 0 ? Number(body.periodSec) : 1
        );
        const ttl = Math.min(
          WATCH_FOCUS_MAX_TTL_S,
          Math.max(5, Number(body.ttlSec) > 0 ? Number(body.ttlSec) : 60)
        );
        const keys: string[] = keysReq
          .filter((k: any) => typeof k === "string" && k.length > 0)
          .slice(0, WATCH_FOCUS_MAX_KEYS);
        // Rev280 (audit T21): purge expired entries BEFORE enforcing
        // the global budget so a wave of expiring old requests does
        // not starve fresh legitimate ones.
        const nowMs = Date.now();
        for (const [k, owners] of _focusWatches.entries()) {
          for (const [ownerId, entry] of owners.entries()) {
            if (entry.expireTs <= nowMs) owners.delete(ownerId);
          }
          if (owners.size === 0) _focusWatches.delete(k);
        }
        // Reject the request if it would push the total over the
        // budget. Existing keys we already track are free (updating
        // period/ttl); only genuinely new keys count.
        const trulyNew = keys.filter((k) => !_focusWatches.has(k));
        if (_focusWatches.size + trulyNew.length > WATCH_FOCUS_MAX_GLOBAL_KEYS) {
          return res.status(429).json({
            error: "focus budget exhausted",
            used: _focusWatches.size,
            requested: trulyNew.length,
            cap: WATCH_FOCUS_MAX_GLOBAL_KEYS,
          });
        }
        const expireTs = nowMs + ttl * 1000;
        for (const k of keys) {
          // Rev141: reserved keys can also be focused (see _applyWatches
          // comment). Reserved means "do not republish", not "do not
          // subscribe".
          let ownersForKey = _focusWatches.get(k);
          if (!ownersForKey) {
            ownersForKey = new Map();
            _focusWatches.set(k, ownersForKey);
          }
          ownersForKey.set(owner, { period, expireTs });
        }
        if (client) {
          try { _applyWatches(client, lastCatalog); } catch { /* silent */ }
        }
        res.json({ ok: true, focused: keys.length, periodSec: period, ttlSec: ttl, owner });
      });
      router.post("/watch/release", (req: any, res: any) => {
        const body = req.body || {};
        const owner = typeof body.owner === "string" && body.owner.length > 0
          ? body.owner.slice(0, 128)
          : "default";
        const keys: string[] = Array.isArray(body.keys) ? body.keys : [];
        // Rev251 (audit fix 10): a release only affects THIS owner's
        // entries. Empty keys => release everything WE requested (not
        // everyone's). Other owners' subscriptions stay intact.
        const targetKeys = keys.length === 0
          ? Array.from(_focusWatches.keys())
          : keys;
        for (const k of targetKeys) {
          const ownersForKey = _focusWatches.get(k);
          if (!ownersForKey) continue;
          ownersForKey.delete(owner);
          if (ownersForKey.size === 0) _focusWatches.delete(k);
        }
        if (client) {
          try { _applyWatches(client, lastCatalog); } catch { /* silent */ }
        }
        res.json({ ok: true, remaining: _focusWatches.size, owner });
      });
      router.get("/watch/status", (_req: any, res: any) => {
        const now = Date.now();
        const focus: Array<{ key: string; periodSec: number; expiresInSec: number; owners: number }> = [];
        for (const [key, owners] of _focusWatches.entries()) {
          let minPeriod = Infinity;
          let maxExpire = 0;
          for (const e of owners.values()) {
            if (e.period < minPeriod) minPeriod = e.period;
            if (e.expireTs > maxExpire) maxExpire = e.expireTs;
          }
          if (owners.size > 0) {
            focus.push({
              key,
              periodSec: minPeriod,
              expiresInSec: Math.max(0, Math.floor((maxExpire - now) / 1000)),
              owners: owners.size,
            });
          }
        }
        res.json({
          totalWatched: Object.keys(_lastAppliedWatches).length,
          focusCount: focus.length,
          focus,
          appliedByPeriod: Object.entries(_lastAppliedWatches).reduce((acc: Record<string, number>, [, p]) => {
            const label = `${p}s`;
            acc[label] = (acc[label] || 0) + 1;
            return acc;
          }, {}),
        });
      });

      // Rev140: quick reboot of the pypilot_web process on the Pi
      // Zero. piCore uses runit, so `sv restart pypilot_web` is the
      // right primitive. Useful when the socket buffer looks jammed
      // and a full hard reset would be overkill. Guarded by
      // allowWrites + a saved SSH password, same as /debug-cmd.
      router.post("/pypilot-web-restart", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        if (!props.sshPassword) return res.status(400).json({ error: "sshPassword not set" });
        const r = await _runSsh(pypilotRestartCommand("web"), 15000);   // Rev707
        return res.json({
          ok: r.ok,
          elapsedMs: r.elapsedMs,
          stdout: r.stdout.slice(0, 4000),
        });
      });

      // Rev113: free-form SSH exec. Runs any shell command as the saved
      // SSH user on the TinyPilot. Requires allowWrites (same guard as
      // /debug-cmd) plus SK admin auth (SK server enforces). No
      // whitelist: the user chose to enable writes and stored SSH creds,
      // this is the deliberate escape hatch for the Remote Control
      // Console when a preset does not cover the diagnostic they need.
      router.post("/ssh-exec", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const cmd = String(req.body?.cmd || "").trim();
        if (!cmd) return res.status(400).json({ error: "cmd required in body" });
        if (cmd.length > 2000) return res.status(400).json({ error: "cmd too long (max 2000 chars)" });
        const r = await _runSsh(cmd, 30000);
        return res.json({
          ok: r.ok,
          cmd,
          elapsedMs: r.elapsedMs,
          code: r.code,
          stdout: r.stdout.slice(0, 32000),
          error: r.error,
        });
      });

      router.post("/debug-cmd", async (req: any, res: any) => {
        if (!requireAdmin(req, res)) return;   // Rev653
        if (!props.allowWrites) return res.status(403).json({ error: "allowWrites disabled" });
        const preset = (req.body && req.body.preset) || "";
        const cmd = DEBUG_PRESETS[preset];
        // Rev707: with pypilot on this machine, "reboot Pi" is the Signal K
        // server itself (plotter, AIS, everything).
        if (preset === "reboot.pi" && _pypilotIsLocal()) {
          return res.status(409).json({ error: "pypilot runs on this Signal K machine: reboot it from the system, not from here" });
        }
        if (!cmd) {
          return res.status(400).json({
            error: "unknown preset",
            available: Object.keys(DEBUG_PRESETS),
          });
        }
        const sshUser = _sshUser();
        const sshPassword = props.sshPassword || "";
        if (!sshPassword || !props.host) {
          return res.status(202).json({
            ok: false,
            preset,
            hint: !props.host
              ? "pypilot's address isn't set: the SSH tools need it (Setup > Connection)."
              : "SSH password not set - open Setup > Emergency and save it.",
          });
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { Client } = require("ssh2");
          const conn = new Client();
          const t0 = Date.now();
          const result = await new Promise<{ ok: boolean; stdout: string; code?: number }>((resolve) => {
            let settled = false;
            const finish = (r: { ok: boolean; stdout: string; code?: number }) => {
              if (settled) return;
              settled = true;
              try { conn.end(); } catch {}
              resolve(r);
            };
            conn.on("ready", () => {
              conn.exec(cmd, { pty: true }, (err: any, stream: any) => {
                if (err) { finish({ ok: false, stdout: err.message }); return; }
                let out = "";
                let truncated = false;
                stream.on("close", (code: number) => finish({ ok: code === 0, stdout: out, code }));
                // Rev579 (GPT audit B05): cap what is kept while the command
                // runs; a chatty command no longer grows memory unbounded.
                const keep = (data: Buffer) => {
                  if (out.length < SSH_OUT_MAX) out += data.toString().slice(0, SSH_OUT_MAX - out.length);
                  else if (!truncated) { truncated = true; out += "\n[output truncated]"; }
                };
                stream.on("data", keep);
                stream.stderr.on("data", keep);
                setTimeout(() => { try { stream.write(sshPassword + "\n"); } catch {} }, 300);
              });
            });
            conn.on("error", (err: any) => finish({ ok: false, stdout: `ssh: ${err?.message || err}` }));
            conn.on("timeout", () => finish({ ok: false, stdout: "ssh timeout" }));
            try {
              conn.connect({
                host: props.host, port: 22,
                username: sshUser, password: sshPassword,
                readyTimeout: 8000, tryKeyboard: true,
                hostVerifier: _hostVerifier(props.host),
              });
              conn.on("keyboard-interactive", (_n: any, _i: any, _l: any, _p: any, finish2: any) => {
                finish2([sshPassword]);
              });
            } catch (e: any) { finish({ ok: false, stdout: e?.message || String(e) }); }
          });
          // Rev66 / 2.0.4: schedule a hard reconnect after presets that
          // disrupt pypilot_web. Level 1 (restart.web) is quick - 4 s is
          // enough for the socket to notice + wait for pypilot_web to be
          // back up. Level 3 (reboot.pi) needs to survive a ~40 s cold
          // reboot; the watchdog below picks up anything longer than that.
          if (preset === "restart.web") setTimeout(doReconnect, 4000);
          if (preset === "reboot.pi")   setTimeout(doReconnect, 60000);
          if (preset === "fix.tinypilot071" && result.ok) setTimeout(doReconnect, 15000);   // Rev732
          // For reboot.pi the ssh session drops as the box goes down, so we
          // report success even on a non-zero exit if we at least connected.
          return res.json({
            ok: preset === "reboot.pi" ? true : result.ok,
            preset,
            elapsedMs: Date.now() - t0,
            code: result.code,
            stdout: result.stdout.slice(0, 32000),
          });
        } catch (e: any) {
          return res.status(500).json({ error: e?.message || String(e), preset });
        }
      });

      // Rev66 / 2.0.4 / Rev255: reconnection watchdog. Rev255 (Carlos):
      // Carlos hit a case where cycling pypilot power left the socket
      // in a "closed forever" state despite the socket.io infinite
      // reconnect setting, and the visor could not engage for 90 s.
      // Threshold lowered from 90 s to 20 s and tick from 60 s to 15 s,
      // so a cycle-pypilot round-trip clears in under half a minute
      // instead of a minute and a half. Anti-loop stays at 3 forced
      // reconnects per 15-min window - Pi Zero is still fragile.
      let _wdogDisconnectSince: number | null = null;
      let _wdogForcedAttempts: number[] = [];   // timestamps of forced reconnects
      const _wdogTimer = setInterval(() => {
        try {
          // Rev280 (audit T24): honour a manual /pause. Without this
          // guard the 20 s reconnect watchdog immediately undid a
          // deliberate pause, so the user could not actually silence
          // the plugin's socket to pypilot_web.
          if ((app as any)._pypilotNewuiPausedByUser) {
            _wdogDisconnectSince = null;
            return;
          }
          if (client?.connected) {
            _wdogDisconnectSince = null;
            return;
          }
          if (_wdogDisconnectSince == null) {
            _wdogDisconnectSince = Date.now();
            return;
          }
          const downMs = Date.now() - _wdogDisconnectSince;
          if (downMs < 20_000) return;
          // Prune attempts older than 15 min.
          const cutoff = Date.now() - 15 * 60_000;
          _wdogForcedAttempts = _wdogForcedAttempts.filter((t) => t > cutoff);
          if (_wdogForcedAttempts.length >= 3) return;
          _wdogForcedAttempts.push(Date.now());
          _wdogDisconnectSince = Date.now();   // reset the timer for the next check
          app.debug(`[watchdog] socket down ${(downMs/1000)|0}s - forcing pause+resume (attempt ${_wdogForcedAttempts.length}/3 in 15 min)`);
          doReconnect();
        } catch { /* silent */ }
      }, 15_000);
      // Store on `app` so plugin.stop() can clear it (defensive - the
      // registerWithRouter closure does not have a stop hook here).
      (app as any)._pypilotNewuiWatchdogTimer = _wdogTimer;
    },
  };

  // ---- helpers ----

  function normalizeProps(options: Partial<PluginProps>): PluginProps {
    // Rev23 migration: infer publishOnlyEssentials for legacy configs so we
    // do not silently stop publishing paths a user already had turned on.
    // Rule: field explicitly set -> respect it. Field missing AND
    // enabledPaths already populated -> user is on a legacy setup, default
    // to false (keep publishing everything except the ones they disabled).
    // Field missing AND enabledPaths empty -> fresh install, default to true.
    let poe: boolean;
    if (typeof options.publishOnlyEssentials === "boolean") {
      poe = options.publishOnlyEssentials;
    } else if (options.enabledPaths && typeof options.enabledPaths === "object" && Object.keys(options.enabledPaths).length > 0) {
      poe = false;
    } else {
      poe = true;
    }
    return {
      host: (options.host || "").trim(),
      port: typeof options.port === "number" ? options.port : 80,
      reconnectDelayMs:
        typeof options.reconnectDelayMs === "number"
          ? options.reconnectDelayMs
          : 3000,
      allowWrites: options.allowWrites !== false,
      allowDirectServo: options.allowDirectServo === true,
      publishUnmapped: options.publishUnmapped === true,
      nudgeSmall: typeof options.nudgeSmall === "number" ? options.nudgeSmall : 1,
      nudgeBig: typeof options.nudgeBig === "number" ? options.nudgeBig : 10,
      absorbProvider: options.absorbProvider === true,
      enabledPaths: (options.enabledPaths && typeof options.enabledPaths === "object")
        ? options.enabledPaths
        : {},
      publishOnlyEssentials: poe,
      sshUser: typeof options.sshUser === "string" && options.sshUser.trim()
        ? options.sshUser.trim() : "",   // Rev707: empty = tc on a TinyPilot, pi on this machine
      sshPassword: typeof options.sshPassword === "string" ? options.sshPassword : "",
      logCaptureEnabled: options.logCaptureEnabled === true,
      logCaptureIntervalSec: typeof options.logCaptureIntervalSec === "number"
        ? Math.max(30, options.logCaptureIntervalSec) : 60,
      sessionRecorderEnabled: options.sessionRecorderEnabled !== false,
      maneuverTraceEnabled: options.maneuverTraceEnabled === true,
      sensorsIgnored: Array.isArray(options.sensorsIgnored)
        ? options.sensorsIgnored
            .filter((p: unknown) => typeof p === "string" && (p as string).length > 0)
            .slice(0, 100)
        : [],
      tripRecorderEnabled: options.tripRecorderEnabled !== false,
      adminPinReset: options.adminPinReset === true,
      pypilotAutoApprove: options.pypilotAutoApprove !== false,
      headingFallback: options.headingFallback !== false,
      autoProfileEnabled: options.autoProfileEnabled === true,
      autoProfileLight:   typeof options.autoProfileLight  === "string" ? options.autoProfileLight.trim()  : "",
      autoProfileMedium:  typeof options.autoProfileMedium === "string" ? options.autoProfileMedium.trim() : "",
      autoProfileHeavy:   typeof options.autoProfileHeavy  === "string" ? options.autoProfileHeavy.trim()  : "",
      // Rev177 (Carlos): default flipped from "warn" to "off". Real
      // sea trial showed that "warn" alone was fine but the moment the
      // sailor bumped up to "freeze-target" / "boost-D" / "temp-heavy",
      // the pilot could get "pillado" (freeze without restore) when
      // gust exit conditions were ambiguous. Until we harden the
      // watchdog + restore path, the safe default is disabled. The
      // opt-in strategy stays wired for the user to choose from
      // Smart Pilot card.
      // Rev531: "freeze-target" removed; a saved one becomes "warn".
      gustStrategy: (options.gustStrategy as string) === "freeze-target" ? "warn"
        : (["off","warn","boost-D","temp-heavy"] as const).includes(options.gustStrategy as any) ? options.gustStrategy : "off",
      autoDisengageOnLostAuthority: options.autoDisengageOnLostAuthority === true,
      steerRecoveryEnabled: options.steerRecoveryEnabled === true,
      autowindEnabled: options.autowindEnabled === true,
      // Rev810: names saved twice-encoded ("CeÃ±ida") are repaired on load.
      autowindProfileApparent: typeof options.autowindProfileApparent === "string" ? repairDoubleEncoded(options.autowindProfileApparent) : "",
      autowindProfileTrue: typeof options.autowindProfileTrue === "string" ? repairDoubleEncoded(options.autowindProfileTrue) : "",
      autowindThresholdDeg: clampNumber(options.autowindThresholdDeg, 90, 150, AUTOWIND_DEFAULT_THRESHOLD_DEG),
      rollFfGain: clampNumber(options.rollFfGain, 0, 2, 0),
      rollFfTauSec: clampNumber(options.rollFfTauSec, 0.5, 30, 3),
      rollFfTwaGateDeg: clampNumber(options.rollFfTwaGateDeg, 30, 179, 90),
      // Rev298 (H4): leeway adjustment. Practical range 9..12 for a
      // keelboat. 0 = disabled (nothing published). Upper cap 30 keeps
      // a stray fat-finger config from producing a 40Â° leeway.
      leewayAdjustment: clampNumber(options.leewayAdjustment, 0, 30, 0),
      // Rev299 (H2): failsafe boat speed in knots. Clamped 0..15;
      // 0 = disabled. Practical range 3..8 kn for a cruising keelboat.
      failSafeBspKn: clampNumber(options.failSafeBspKn, 0, 15, 0),
      gnssMainProvider: typeof options.gnssMainProvider === "string" ? options.gnssMainProvider.trim().slice(0, 64) : "",   // Rev906
      // Rev299 (I2): tack catch-up. Peak 0..15Â° (0 disables); tau
      // 1..15 s. Defaults keep the module inert; sailor opts in
      // after sea trial validation.
      tackCatchupDeg: clampNumber(options.tackCatchupDeg, 0, 15, 0),
      tackCatchupTauSec: clampNumber(options.tackCatchupTauSec, 1, 15, 6),
      profileAdvisorEnabled: options.profileAdvisorEnabled !== false,
      profileAdvisorRmsHighDeg: clampNumber(options.profileAdvisorRmsHighDeg, 3, 45, 10),
      profileAdvisorRmsLowDeg: clampNumber(options.profileAdvisorRmsLowDeg, 0.1, 5, 1),
      profileAdvisorSustainSec: clampNumber(options.profileAdvisorSustainSec, 15, 600, 60),
      // Rev289 (B5): sanitise the persisted metadata against the current
      // schema â€” a plugin downgrade could otherwise leave stray rows
      // with unknown conditions.
      profileMetadata: loadMetadata(options.profileMetadata),
      profileLineage: loadLineage(options.profileLineage),
      // Rev290 (E2/E3): threshold overrides, clamped to sane ranges.
      alarmLowVoltageV: clampNumber(options.alarmLowVoltageV, 8, 14, 11.0),
      alarmServoTempC: clampNumber(options.alarmServoTempC, 40, 85, 60),
      alarmServoMotorTempC: clampNumber(options.alarmServoMotorTempC, 40, 90, 70),
      alarmPypilotDiscSec: clampNumber(options.alarmPypilotDiscSec, 3, 300, 15),
      lightWindKn: clampNumber(options.lightWindKn, 1, 10, LIGHT_WIND_DEFAULT_KN),
      modeProfiles: _cleanModeProfiles(options.modeProfiles),
      lightWindAction: options.lightWindAction === "compass" ? "compass" : "warn",
      // Rev299 (I1): attitude envelope thresholds. Ranges kept wide
      // enough for coastal cruisers (25Â°) and racers who purposely
      // put the rail under (60Â°). Defaults are conservative.
      alarmAttitudeHeelDeg: clampNumber(options.alarmAttitudeHeelDeg, 15, 70, 45),
      alarmAttitudePitchDeg: clampNumber(options.alarmAttitudePitchDeg, 10, 45, 25),
      // Rev299: per-rule enable list. Preserve undefined so legacy
      // installs keep their default-on behaviour; only sanitise when
      // the user (or the schema default of []) provided an actual array.
      alarmSeverityOverrides: (options.alarmSeverityOverrides && typeof options.alarmSeverityOverrides === "object")
        ? Object.fromEntries(
            Object.entries(options.alarmSeverityOverrides).filter(
              ([, v]) => v === "info" || v === "warn" || v === "alarm"
            )
          )
        : {},
      alarmsEnabled: Array.isArray(options.alarmsEnabled)
        ? options.alarmsEnabled.filter((s: unknown): s is string => typeof s === "string")
        : undefined,
      alarmsKnown: Array.isArray(options.alarmsKnown)
        ? options.alarmsKnown.filter((s: unknown): s is string => typeof s === "string")
        : undefined,
      apbSource: (["auto","steerTo","bearing"] as const).includes(options.apbSource as any)
        ? options.apbSource : "auto",
      navAdvanceOn: options.navAdvanceOn === "perpendicular" ? "perpendicular" : "circle-or-perpendicular",
      // Rev865: close-hauled helpers.
      tackExitEnabled: options.tackExitEnabled === true,
      tackExitMode: options.tackExitMode === "manual" ? "manual" : "auto",
      tackLeadDeg: [0, 30, 45, 60].includes(Number(options.tackLeadDeg)) ? Number(options.tackLeadDeg) : 0,
      tackSoftStart: options.tackSoftStart === true,   // Rev905
      tackTurnWind: "true",   // Rev890: no longer a setting, always the true wind
      tackExitAwaDeg: clampNumber(options.tackExitAwaDeg, 30, 70, CLOSE_HAULED_DEFAULTS.tackExitAwaDeg),
      tackExitRecoverPct: clampNumber(options.tackExitRecoverPct, 75, 95, CLOSE_HAULED_DEFAULTS.tackExitRecoverPct),
      antiHeaderMode: (["off", "shadow", "active"] as const).includes(options.antiHeaderMode as any)
        ? options.antiHeaderMode : CLOSE_HAULED_DEFAULTS.antiHeaderMode,
      antiHeaderCriticalDeg: clampNumber(options.antiHeaderCriticalDeg, 15, 30, CLOSE_HAULED_DEFAULTS.antiHeaderCriticalDeg),
      antiHeaderKickDeg: clampNumber(options.antiHeaderKickDeg, 10, 30, CLOSE_HAULED_DEFAULTS.antiHeaderKickDeg),
      connection: options.connection === "nmea2000" ? "nmea2000" : "pypilot_web",
      n2kAddress: typeof options.n2kAddress === "number" && Number.isInteger(options.n2kAddress) &&
        options.n2kAddress >= 0 && options.n2kAddress <= 252 ? options.n2kAddress : null,
      n2kRequestsPerSecond: clampNumber(options.n2kRequestsPerSecond, 1, 50, 12),
    };
  }

  function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
    if (typeof v !== "number" || !isFinite(v)) return fallback;
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  function numberOr0(v: unknown): number {
    return typeof v === "number" && isFinite(v) ? v : 0;
  }

  function pushAutopilotUpdate(fields: "engaged" | "target" | "all" | "virtualTack" = "all"): void {
    if (!apProvider) return;
    // Rev387 (Carlos, 2026-10-01, GPT/Gemini consult): REVERTED Rev386
    // masking. Both LLMs flagged it as a bus pollution bug â€” other SK
    // clients (KIP, derived-data, etc.) subscribe to steering.autopilot.*
    // and need the TRUTH about mode/target, not a convenient visor-side
    // lie. Masking belongs in the VISOR's presentation layer, consuming
    // the dedicated `steering.autopilot.virtualTack` path we now publish
    // alongside the canonical deltas. Rev388 frontend will do the
    // display-side override.
    // Rev394: 'virtualTack' is a VT-only notification â€” skip the
    // autopilotUpdate call and the canonical delta block below, only
    // emit the virtualTack path itself (which may now carry `null`
    // telling the visor to drop its shield).
    if (fields !== "virtualTack") {
      try {
        if (typeof app.autopilotUpdate === "function") {
          const apUpdate: any = {};
          if (fields === "all" || fields === "engaged") {
            apUpdate.state = apProvider.data.state;
            apUpdate.engaged = apProvider.data.engaged;
            apUpdate.actions = apProvider.data.options.actions;
          }
          if (fields === "all" || fields === "target") {
            apUpdate.target = apProvider.data.target;
          }
          if (fields === "all") {
            apUpdate.mode = apProvider.data.mode;
          }
          app.autopilotUpdate(apProvider.deviceId, apUpdate);
        }
      } catch (e: any) {
        app.debug(`[absorb] autopilotUpdate failed: ${e?.message || e}`);
      }
    }
    // Rev84: canonical SK deltas now filtered by the same field mask.
    // setTarget publishes ONLY steering.autopilot.target, setState
    // publishes ONLY state/engaged/availableActions. This kills the
    // race where a parallel /engage + /target pair produced two deltas
    // each carrying both fields; whichever landed second would clobber
    // the sibling with a stale copy (the "DIA jumps to 115Â° then back
    // to 75Â°" Carlos reported on Rev82). "all" is still used by the
    // 30-s keep-alive and startup push.
    const values: any[] = [];
    if (fields === "all" || fields === "engaged") {
      values.push(
        { path: "steering.autopilot.state",   value: apProvider.data.state },
        { path: "steering.autopilot.engaged", value: apProvider.data.engaged },
        { path: "steering.autopilot.availableActions",
          value: apProvider.data.options.actions.filter((a) => a.available).map((a) => a.id) },
      );
    }
    if (fields === "all" || fields === "target") {
      values.push({ path: "steering.autopilot.target",  value: apProvider.data.target });
    }
    if (fields === "all") {
      values.push({ path: "steering.autopilot.mode",    value: apProvider.data.mode });
    }
    // Rev387 (Carlos, 2026-10-01): publish virtual-tack status as a
    // structured object on its own SK path. The visor subscribes to
    // this and uses it to mask the mode selector + rose rendering
    // without touching the canonical steering.autopilot.{mode,target}
    // values that KIP and other clients rely on.
    try {
      const vt = (apProvider as any).getVirtualTackState?.();
      // Rev394: explicit null delta on cleanup so the visor's shield
      // can drop. 'virtualTack' is the dedicated field used by the
      // cleanup timer; it must publish something even when vt is null.
      if (fields === "virtualTack" && !vt) {
        values.push({ path: "steering.autopilot.virtualTack", value: null });
      } else if (vt && vt.phase !== "idle") {
        const g = vt.geometry;
        const RAD2DEG = 180 / Math.PI;
        let hNowRad: number | null = null;
        try {
          const h = (app as any).getSelfPath?.("navigation.headingTrue");
          const v = h?.value;
          if (typeof v === "number") hNowRad = v;
        } catch { /* noop */ }
        const stepRad = g?.intermediatesRad?.[vt.stepIndex];
        // Rev410 (fix T.1-A, Carlos 2026-10-04): prefer the authoritative
        // `remainingDeg` written by _runVirtualTack (distance to the FINAL
        // compass target, computed against the REAL heading after each
        // step reached â€” accounts for Rev407 recompute). Fallback to the
        // old per-step stale calculation only when the FSM has not written
        // one yet (very first snapshot, pre-publishState race).
        const remainingDeg = (typeof (vt as any).remainingDeg === "number")
          ? (vt as any).remainingDeg
          : (typeof stepRad === "number" && hNowRad !== null)
            ? Math.abs(((stepRad - hNowRad) * RAD2DEG + 540) % 360 - 180)
            : null;
        const activePhases = ["preparing","turning","handover","settling","cancelling","phase1","phase2","calc"];
        const terminalPhases = ["completed","cancelled","failed","done","abort"];
        values.push({
          path: "steering.autopilot.virtualTack",
          value: {
            id: vt.id ?? null,
            phase: vt.phase,
            active: activePhases.includes(vt.phase),
            terminal: terminalPhases.includes(vt.phase),
            cancellable: activePhases.includes(vt.phase) && vt.phase !== "cancelling",
            direction: vt.direction,
            windMode: vt.windMode,
            // Rev394: backend-computed kind so visor doesn't misdetect
            // from |AWA| vs 90Â°. "tack" = rotation crosses bow; "jibe"
            // = crosses stern.
            maneuverKind: g?.maneuverKind ?? null,
            // Rev506: includes the sailor's +-1/+-10 made during the tack.
            finalWindTargetRad: (g && typeof g.angleNewRad === "number")
              ? adjustedFinalWindRad(g, typeof (vt as any).adjustRad === "number" ? (vt as any).adjustRad : 0)
              : null,
            adjustDeg: typeof (vt as any).adjustRad === "number" ? (vt as any).adjustRad * 180 / Math.PI : 0,
            // Rev396 (Carlos, 2026-10-02, Round-4 Codex+Gemini): publish
            // the pre-tack wind angle so the visor does NOT have to snapshot
            // state.target at snapshot-arrival time. The visor's local
            // _targetBeforeVt capture races against the canonical target
            // delta's shield in chained maneuvers (Round-4 investigation);
            // reading originalWindTargetRad from the snapshot is immune to
            // that race.
            originalWindTargetRad: typeof vt.originalAngleRad === "number"
              ? vt.originalAngleRad
              : null,
            elapsedMs: vt.startedAtMs ? Date.now() - vt.startedAtMs : 0,
            stepIndex: vt.stepIndex,
            totalSteps: g?.intermediatesRad?.length ?? 0,
            remainingDeg,
            // Rev510: whole compass rotation of this tack, sailor's +-1/+-10
            // included, so every visor can show "X deg of Y".
            totalDeg: (g && typeof g.deltaHRad === "number")
              ? Math.abs(g.deltaHRad * RAD2DEG + (typeof (vt as any).adjustRad === "number" ? (vt as any).adjustRad * RAD2DEG : 0))
              : null,
            outcomeReason: vt.outcomeReason ?? null,
          },
        });
      }
    } catch { /* silent */ }
    if (values.length === 0) return;
    // Rev350: stage=publish for the CANONICAL pilot deltas (state,
    // engaged, target, mode). Complements the wildcard publisher log
    // in publishValue().
    try {
      maneuverTrace?.logStageEvent("publish", {
        source: "canonical",
        fields,
        values: values.map((v: any) => ({ path: v.path, value: v.value })),
      });
    } catch { /* silent */ }
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: new Date().toISOString(),
          values,
        }],
      });
    } catch (e: any) {
      app.debug(`[absorb] canonical delta emit failed: ${e?.message || e}`);
    }
    // Rev34: mirror the active mode into the mode.* radio switch group
    // so KIP's Simple Switch widgets reflect pypilot's current mode.
    // Only when publishing the "all" or a mode-carrying update.
    if (fields === "all") {
      try {
        const emit = (app as any)._pypilotNewuiEmitModeSwitches as
          ((activePy: string | null) => void) | undefined;
        if (emit) emit(apProvider.data.mode);
      } catch { /* silent */ }
    }
  }

  // Rev93: sampler invoked once per second by the historian. Pulls the
  // latest known value for each telemetry path from three sources:
  //   - client.getValues()      -> live pypilot telemetry (servo, imu,
  //                                ap.heading_command, ap.mode/enabled)
  //   - apProvider.data         -> canonical engaged/mode/target when
  //                                the plugin absorbs the SK provider
  //   - app.getSelfPath(...)    -> external SK paths (wind, sog, heel)
  //                                published by other plugins.
  // Missing values are `null` - the historian tolerates them.
  // Rev143: per-tick handler that mirrors the historian sample into
  // the session recorder while the AP is engaged. Engage/disengage
  // transitions open/close a JSONL file. Off-boat analysis reads the
  // file to produce a "corpus navegante" - future Revs will inject
  // heuristics learned from this corpus back into the Doctor.
  // Rev178 (Carlos): trip recorder tick. Reads navigation.state and
  // opens/closes trips on moored <-> !moored transitions. Cheap: one
  // getSelfPath call per tick, one JSONL line while a trip is open.
  function _tripTick(s: Sample): void {
    if (!tripRecorder) return;
    // Rev328 (Carlos, 2026-09-28): master switch. When the sailor
    // disables the logbook from Setup we neither open new trips nor
    // record samples into an open one â€” but we DO close any trip that
    // was already recording so its summary lands cleanly on disk.
    if (props.tripRecorderEnabled === false) {
      if (tripRecorder.isRecording()) {
        try { tripRecorder.stop(); } catch { /* silent */ }
      }
      return;
    }
    const stateRaw = app.getSelfPath ? app.getSelfPath("navigation.state.value") : null;
    const navState = typeof stateRaw === "string" ? stateRaw : "moored";
    // Transitions.
    // Rev280 (audit T10): also open a trip when the plugin boots
    // with the vessel already off "moored". Previously the "start"
    // path only fired on a moored â†’ sailing transition, so restarting
    // Signal K mid-outing missed the entire session and stored zero
    // trips. Treat lastNavState==null (boot) the same as coming from
    // "moored" for the purpose of opening a new trip.
    // Rev553 (Carlos 2026-10-26): "anchored" does not open a trip - the
    // anchor watch dropped in the marina recorded 21 h at the dock on
    // 23/10. A trip opens when the boat actually gets under way (also
    // anchored -> sailing); anchoring during an open trip stays in it.
    if (navState === "moored" || navState === "anchored") tripManualHold = false;   // Rev648
    if (navState !== "moored" && navState !== "anchored" && !tripRecorder.isRecording() && !tripManualHold) {
      _tripOpen(navState);
    } else if (navState === "moored" && lastNavState !== null && lastNavState !== "moored") {
      // Closing. Compute + write summary.
      try { tripRecorder.stop(); } catch { /* silent */ }
    }
    lastNavState = navState;
    _tripSample(s, navState);
  }
  // Rev648: opening a trip, shared by the automatic path and the sailor's
  // "start now" / "restart".
  function _tripOpen(navState: string): void {
    if (!tripRecorder) return;
    {
      // Opening. Snapshot the current pypilot gains so the trip header
      // records how the pilot was tuned when the boat left the dock.
      const pv = (client && client.connected) ? client.getValues() : {};
      const pilotName = typeof pv["ap.pilot"] === "string" ? (pv["ap.pilot"] as string) : null;
      const gains: Record<string, number> = {};
      if (pilotName) {
        for (const k of Object.keys(pv)) {
          if (k.startsWith(`ap.pilot.${pilotName}.`) && typeof pv[k] === "number") {
            const short = k.split(".").slice(3).join(".");
            gains[short] = pv[k] as number;
          }
        }
      }
      // Rev772 (Carlos): a new outing forgets the profiles picked by hand per
      // mode, so each mode starts again from its default profile.
      for (const k of Object.keys(_modeProfileLast)) delete _modeProfileLast[k];
      tripRecorder.start({
        navStateAtStart: navState,
        gainsAtStart: Object.keys(gains).length > 0 ? gains : null,
        revision: PLUGIN_REVISION,
      });
    }
  }
  function _tripSample(s: Sample, navState: string): void {
    if (!tripRecorder) return;
    if (tripRecorder.isRecording() && !tripRecorder.isPaused()) {
      const lat = app.getSelfPath ? app.getSelfPath("navigation.position.value.latitude") : null;
      const lon = app.getSelfPath ? app.getSelfPath("navigation.position.value.longitude") : null;
      const heel = app.getSelfPath ? app.getSelfPath("navigation.attitude.value.roll") : null;
      const depth = app.getSelfPath ? app.getSelfPath("environment.depth.belowTransducer.value") : null;
      const twa = app.getSelfPath ? app.getSelfPath("environment.wind.angleTrueWater.value") : null;
      const sample: TripSample = {
        ts: s.ts,
        lat: typeof lat === "number" ? lat : null,
        lon: typeof lon === "number" ? lon : null,
        sog: typeof s.sog === "number" ? s.sog : null,
        cog: null,
        heading: typeof s.headingActual === "number" ? s.headingActual : null,
        tws: typeof s.tws === "number" ? s.tws : null,
        twa: typeof twa === "number" ? twa : null,
        aws: typeof s.aws === "number" ? s.aws : null,
        awa: typeof s.awa === "number" ? s.awa : null,
        heel: typeof heel === "number" ? heel : (typeof s.heel === "number" ? s.heel : null),
        rudder: typeof s.rudder === "number" ? s.rudder : null,
        depth: typeof depth === "number" ? depth : null,
        servoCur: typeof s.servoCurrent === "number" ? s.servoCurrent : null,
        servoVolt: typeof s.servoVoltage === "number" ? s.servoVoltage : null,
        engaged: !!s.engaged,
        mode: s.mode,
        state: navState,
        // Rev857: who had the helm (user · device) while the pilot steered.
        helm: s.engaged ? (_helmBy?.label ?? null) : null,
      };
      tripRecorder.sample(sample);
      // Rev873: anchorings, from AnchorWatch (navigation.anchor.*)
      try {
        const st = app.getSelfPath ? app.getSelfPath("navigation.anchor.state") : null;
        const ps = app.getSelfPath ? app.getSelfPath("navigation.anchor.position") : null;
        tripRecorder.anchorSeen(st && typeof st === "object" ? st.value : st, ps && typeof ps === "object" && "value" in ps ? ps.value : ps, sample.ts);
      } catch { /* silent */ }
    }
  }

  function _sessionTick(s: Sample): void {
    if (!sessionRecorder) return;
    const now = Date.now();
    const engagedRawNow = !!s.engaged;
    // Rev176 debounce: only propagate a change once the new raw state
    // has held for ENGAGED_DEBOUNCE_MS. Everything else is a bounce and
    // gets logged so we can spot rogue clients later.
    if (_engagedRaw === null) {
      _engagedRaw = engagedRawNow;
      _engagedRawSince = now;
      _engagedStable = engagedRawNow;
    } else if (engagedRawNow !== _engagedRaw) {
      // Raw value flipped. If the previous run was < DEBOUNCE, we call
      // it a bounce and record it, then track the new raw value.
      const heldMs = now - _engagedRawSince;
      if (heldMs < ENGAGED_DEBOUNCE_MS) {
        _engagedBouncesFiltered += 1;
        _engagedLastFilteredMs = now;
        _engagedLastFilteredDetails = `engaged ${_engagedRaw ? "true" : "false"}->${engagedRawNow ? "true" : "false"} held only ${heldMs}ms`;
        try { app.debug?.(`[bounce] ${_engagedLastFilteredDetails}`); } catch { /* silent */ }
      }
      _engagedRaw = engagedRawNow;
      _engagedRawSince = now;
    } else {
      // Same raw value as last tick. If it has held long enough AND
      // differs from the current stable state, promote it.
      if (engagedRawNow !== _engagedStable && (now - _engagedRawSince) >= ENGAGED_DEBOUNCE_MS) {
        _engagedStable = engagedRawNow;
      }
    }
    const engagedNow = _engagedStable;
    // Rev570: feed the navigation database every tick (a disengage
    // closes its window). Records only; never writes to pypilot.
    // Rev574 (audit 3.8.0 #F): before the session handling, so the last
    // window closes while the session is still open.
    if (engagedNow && _navDbEngagedSince == null) _navDbEngagedSince = s.ts;
    if (!engagedNow) _navDbEngagedSince = null;
    if (navDb) {
      try {
        const pv = (client && client.connected) ? client.getValues() : {};
        const pilot = typeof pv["ap.pilot"] === "string" ? pv["ap.pilot"] as string : null;
        const gains: Record<string, number> = {};
        const terms: Record<string, number> = {};
        if (pilot) {
          for (const k of ["P", "I", "D", "DD", "PR", "FF"]) {
            const g = pv[`ap.pilot.${pilot}.${k}`];
            if (typeof g === "number") gains[k] = g;
            const c = pv[`ap.pilot.${pilot}.${k}gain`];
            if (typeof c === "number") terms[k] = c;
          }
        }
        const twa = (app.getSelfPath ? app.getSelfPath("environment.wind.angleTrueWater.value") : null);
        const twaRad = typeof twa === "number" ? twa : null;
        navDb.onSample({
          ts: s.ts, engaged: engagedNow, mode: s.mode, pilot,
          profile: typeof pv["profile"] === "string" ? pv["profile"] as string : null,
          gains, terms,
          hdgErr: _modeAwareErrRad(s, twaRad),
          hdgRate: typeof pv["imu.headingrate"] === "number" ? pv["imu.headingrate"] as number : null,
          servoCur: s.servoCurrent,
          servoFlags: typeof pv["servo.flags"] === "string" ? pv["servo.flags"] as string : null,
          tws: s.tws, twa: twaRad, aws: s.aws, awa: s.awa, sog: s.sog, heel: s.heel, pitch: s.pitch,
          tackState: typeof pv["ap.tack.state"] === "string" ? pv["ap.tack.state"] as string : null,
          gustActive: _gustBoostUntilMs != null || _gustHeavyUntilMs != null
            || (_lastGustDetectTs != null && s.ts - _lastGustDetectTs < 30_000),
          // Rev574 (audit 3.8.0 #B/#D): steady = no correction to a new
          // target in progress and 30 s past engaging.
          steady: engagedNow && !(episodes && episodes.current())
            && _navDbEngagedSince != null && s.ts - _navDbEngagedSince >= 30_000,
        });
      } catch { /* silent */ }
    }
    if (engagedNow && !lastEngagedState) {
      // Engaging: start a new session with the pilot / profile / gains
      // snapshot the visor is currently using.
      const pv = (client && client.connected) ? client.getValues() : {};
      const pilotName = typeof pv["ap.pilot"] === "string" ? (pv["ap.pilot"] as string) : null;
      const profileName = typeof pv["profile"] === "string" ? (pv["profile"] as string) : null;
      const gains: Record<string, number> = {};
      if (pilotName) {
        for (const k of Object.keys(pv)) {
          if (k.startsWith(`ap.pilot.${pilotName}.`) && typeof pv[k] === "number") {
            const short = k.split(".").slice(3).join(".");
            gains[short] = pv[k] as number;
          }
        }
      }
      sessionRecorder.start({
        pilot: pilotName,
        profile: profileName,
        gainsAtStart: Object.keys(gains).length > 0 ? gains : null,
        revision: PLUGIN_REVISION,
      });
    } else if (!engagedNow && lastEngagedState) {
      // Disengaging: close the session so the JSONL is a finished
      // artifact ready to share.
      sessionRecorder.stop();
    }
    lastEngagedState = engagedNow;
    if (engagedNow && sessionRecorder.isRecording()) {
      const pv = (client && client.connected) ? client.getValues() : {};
      // Rev146: TWA comes from angleTrueWater in most SK setups
      // (derived-data emits that, not the legacy angleTrue).
      const twaRad = (typeof (app.getSelfPath ? app.getSelfPath("environment.wind.angleTrueWater.value") : null) === "number")
        ? app.getSelfPath("environment.wind.angleTrueWater.value") as number
        : null;
      // Rev176 (Carlos): hdgErr now depends on the AP mode. Pre-Rev176
      // we always stored `headingCmd - headingActual`, which is correct
      // only in compass/gps/nav modes where the target and the actual
      // are both boat headings. In `wind` mode `heading_command` is the
      // apparent-wind-angle setpoint and must be compared with AWA. In
      // `true wind` mode it's the true-wind-angle setpoint compared
      // with TWA. Storing the wrong error made every wind-mode session
      // look catastrophic on the offline analyser.
      const hdgErr = _modeAwareErrRad(s, twaRad);
      const sample: SessionSample = {
        ts: s.ts,
        hdgCmd: s.headingCmd,
        hdgAct: s.headingActual,
        hdgErr,
        hdgRate: typeof pv["imu.headingrate"] === "number" ? pv["imu.headingrate"] as number : null,
        hdgRateRate: null,
        servoCmd: typeof pv["servo.command"] === "number" ? pv["servo.command"] as number : null,
        servoCur: s.servoCurrent,
        servoDuty: null,
        servoVolt: s.servoVoltage,
        servoFlags: typeof pv["servo.flags"] === "string" ? pv["servo.flags"] as string : null,
        engaged: engagedNow,
        mode: s.mode,
        tws: s.tws,
        twa: twaRad,
        aws: s.aws,
        awa: s.awa,
        sog: s.sog,
        cog: null,
        heel: s.heel,
        pitch: s.pitch,
      };
      sessionRecorder.sample(sample);
    }
  }
  function _readTwaRad(): number | null {
    try {
      // Rev534: angleTrueGround as the sampler does when Water is missing.
      for (const p of ["environment.wind.angleTrueWater.value", "environment.wind.angleTrueGround.value"]) {
        const v = app.getSelfPath ? app.getSelfPath(p) : null;
        if (typeof v === "number" && isFinite(v)) return v;
      }
      return null;
    } catch { return null; }
  }
  // Rev176 (Carlos): hdgErr depends on the AP mode. In compass/gps/nav
  // the target and the actual are both boat headings; in `wind` mode
  // heading_command is the AWA setpoint compared with AWA; in `true
  // wind` mode the TWA setpoint compared with TWA. Rev508: shared by the
  // session recorder and steer-watch.
  function _modeAwareErrRad(s: Sample, twaRad: number | null): number | null {
    if (typeof s.headingCmd !== "number") return null;
    const modeStr = String(s.mode || "").toLowerCase();
    if (modeStr.includes("true") && modeStr.includes("wind")) {
      return typeof twaRad === "number" ? _wrapPi(s.headingCmd - twaRad) : null;
    }
    if (modeStr.includes("wind")) {
      return typeof s.awa === "number" ? _wrapPi(s.headingCmd - s.awa) : null;
    }
    return typeof s.headingActual === "number" ? _wrapPi(s.headingCmd - s.headingActual) : null;
  }
  // Rev508 (Carlos sea trial 2026-10-18): stuck pilot -> recovery cycle.
  // See src/steer-watch.ts and docs/_audit_sea_trial_2026-10-18.md s.9.
  function _steerWatchTick(s: Sample): void {
    const pv = (client && client.connected) ? client.getValues() : {};
    const errRad = _modeAwareErrRad(s, _readTwaRad());
    const action = steerWatch.tick({
      nowMs: Date.now(),
      engaged: !!s.engaged,
      errDeg: errRad == null ? null : errRad * 180 / Math.PI,
      servoCurrentA: s.servoCurrent,
      servoFlags: typeof pv["servo.flags"] === "string" ? pv["servo.flags"] as string : null,
      nativeTack: !!(_tackStatePrev && _tackStatePrev !== "none"),
      cmdDeg: typeof pv["ap.heading_command"] === "number" ? pv["ap.heading_command"] as number : null,
      recoveryEnabled: !!props.steerRecoveryEnabled && !!props.allowWrites && !!apProvider,
    });
    if (action !== "cycle" || !apProvider || _steerRecoveryInFlight) return;
    _steerRecoveryInFlight = true;
    _steerRecoveryTotal += 1;
    _steerRecoveryLastTs = Date.now();
    const errTxt = errRad == null ? "?" : (errRad * 180 / Math.PI).toFixed(0);
    app.debug?.(`[steer-watch] pilot stuck (err=${errTxt}deg, servo=${s.servoCurrent}A, flags=${pv["servo.flags"]}) -> recovery cycle #${_steerRecoveryTotal}`);
    // eslint-disable-next-line no-console
    console.log(`[steer-watch] recovery cycle #${_steerRecoveryTotal}: err=${errTxt}deg servo=${s.servoCurrent}A flags=${pv["servo.flags"]}`);
    _bbTrigger("recovery", `recovery cycle #${_steerRecoveryTotal}: err=${errTxt}deg servo=${s.servoCurrent}A flags=${pv["servo.flags"]}`);
    apProvider.recoveryCycle()
      .then((r) => {
        _steerRecoveryLastResult = r;
        // eslint-disable-next-line no-console
        console.log(`[steer-watch] recovery cycle #${_steerRecoveryTotal} -> ${r}`);
      })
      .catch((e: any) => { _steerRecoveryLastResult = `error: ${e?.message || e}`; })
      .finally(() => { _steerRecoveryInFlight = false; });
  }
  // Rev534 (GPT review 2 #2): "cancel tack" from KIP / a switch / /raw
  // stops our virtual tack too, not only pypilot's native one.
  function _cancelAnyTack(why: string): void {
    try { if (apProvider && apProvider.isVirtualTackActive()) apProvider.cancelVirtualTack(why); } catch { /* silent */ }
    try { client?.set("ap.tack.state", "none"); } catch { /* silent */ }
  }
  // ───────────── Rev545 (Carlos 2026-10-23): route follower ─────────────
  // Freeboard sets the route in the Signal K Course API; we compute the leg
  // and send an APB every second on Signal K's NMEA 0183 output, which the
  // TinyPilot already reads (nmea.client = <pi>:10110). pypilot then offers
  // NAV and steers it itself. Design: docs/_design_route_following_2026-10-23.md.
  // Carlos' decisions: auto-advance with a clear voice message; end of route
  // and data loss -> compass on the current heading; >60 deg confirm in the
  // visor; +-1/+-10 in NAV -> compass (autopilot-provider).
  const ROUTE_POS_STALE_MS = 5000;
  const ROUTE_LOST_EXIT_MS = 5000;
  let _routeInFlight = false;
  let _routeAdvancedFor: string | null = null;
  let _routeFinishedFor: string | null = null;
  let _routeLostSince: number | null = null;
  let _routeEventSeq = 0;
  let _routeEvent: Record<string, unknown> | null = null;
  let _routeLastPub = "";
  // Rev546 (bug seen 2026-10-23 13:21): Signal K updates activeRoute.pointIndex
  // a moment BEFORE nextPoint.position. Right after an advance we saw "point 2
  // of 2" with point 1's position (distance 0) -> false "destination" -> APB
  // stopped and NAV vanished. Now: after an advance, no arrival check until
  // nextPoint really moves; the announcement waits for the new leg; and a
  // destination counts only if the boat was once outside its arrival circle.
  let _routeReachedPos: LatLon | null = null;
  let _routeReachedTs = 0;
  let _routePendingAnnounce: Record<string, unknown> | null = null;
  let _routeArmedFor: string | null = null;
  function _routePublish(status: Record<string, unknown>): void {
    const value = { ...status, event: _routeEvent };
    const key = JSON.stringify(value);
    if (key === _routeLastPub) return;
    _routeLastPub = key;
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(),
          values: [{ path: "steering.autopilot.route", value }] }],
      });
    } catch { /* silent */ }
  }
  function _routeAnnounce(kind: string, extra: Record<string, unknown>): void {
    _routeEvent = { id: ++_routeEventSeq, ts: Date.now(), kind, ...extra };
    // eslint-disable-next-line no-console
    console.log(`[route] ${kind} ${JSON.stringify(extra)}`);
  }
  function _routeInNav(): boolean {
    return !!apProvider && !!apProvider.data.engaged && String(apProvider.data.mode || "").toLowerCase() === "nav";
  }
  function _routeModeIsNav(): boolean {
    return !!apProvider && String(apProvider.data.mode || "").toLowerCase() === "nav";
  }
  /** Leave NAV for compass on the CURRENT heading (pypilot's own ap.heading). */
  async function _routeSafeExit(): Promise<boolean> {
    if (!apProvider || !client || !_routeInNav()) return false;
    const iface = apProvider.toProviderInterface() as any;
    try {
      // Rev746: the compass heading, read before the mode change (in NAV
      // pypilot's ap.heading is the track, not the compass).
      // Rev812 (GPT F12, Gemini #13): one checked transaction; with no fresh
      // heading it fails (it returned true and left compass with no target).
      void iface;
      await apProvider.holdCompass(0, "route safe exit");
      return true;
    } catch (e: any) {
      app.debug?.(`[route] safe exit: ${e?.message || e}`);
      _emitEmergencyNotification("route-exit-failed", `Route lost and the pilot could not hold a compass course (${e?.message || e}). Take the helm.`);
      return false;
    }
  }
  function _routePos(): LatLon | null {
    try {
      const p = app.getSelfPath ? app.getSelfPath("navigation.position") : null;
      const v = p?.value;
      const ts = typeof p?.timestamp === "string" ? Date.parse(p.timestamp) : NaN;
      if (!isLatLon(v)) return null;
      // Rev812 (GPT F11): no valid timestamp, or one in the future, is not a position.
      if (!Number.isFinite(ts) || Date.now() - ts > ROUTE_POS_STALE_MS || ts - Date.now() > 2000) return null;
      return { latitude: v.latitude, longitude: v.longitude };
    } catch { return null; }
  }
  /** Next waypoint of the active route (manual "next WP" or arrival). */
  async function _routeAdvance(course: any, why: "arrival" | "manual"): Promise<boolean> {
    const ar = course?.activeRoute;
    if (!ar || typeof ar.href !== "string") return false;
    const idx = Number(ar.pointIndex), total = Number(ar.pointTotal);
    if (!Number.isFinite(idx) || !Number.isFinite(total) || idx >= total - 1) return false;
    const reached = wpLabel(course?.nextPoint?.name, idx);
    const reachedPos = isLatLon(course?.nextPoint?.position) ? course.nextPoint.position : null;
    await (app as any).activateRoute({ href: ar.href, pointIndex: idx + 1, reverse: !!ar.reverse });
    _routeReachedPos = reachedPos;
    _routeReachedTs = Date.now();
    // Announced by _routeTick once nextPoint has really moved (new leg).
    // Never outside that point (e.g. Freeboard's temporary route starts AT the
    // boat): do not say "waypoint reached", only the new leg.
    const silentReach = why === "arrival" && _routeArmedFor !== `${ar.href}#${idx}`;
    _routePendingAnnounce = { why, reached, index: idx + 1, total, silentReach };
    return true;
  }
  async function _routeTick(): Promise<void> {
    if (_routeInFlight || !app.getCourse) return;
    _routeInFlight = true;
    try {
      let course: any = null;
      try { course = await app.getCourse(); } catch { course = null; }
      const next = course?.nextPoint?.position;
      const pos = _routePos();
      const ar = course?.activeRoute || null;
      const idx = ar && Number.isFinite(Number(ar.pointIndex)) ? Number(ar.pointIndex) : null;
      const key = ar ? `${ar.href}#${idx}` : (isLatLon(next) ? `pt:${next.latitude.toFixed(5)},${next.longitude.toFixed(5)}` : "");
      if (!isLatLon(next)) { _routeFinishedFor = null; _routeAdvancedFor = null; _routeArmedFor = null; _routeReachedPos = null; _routePendingAnnounce = null; }   // route cleared: a re-activation starts fresh
      if (!isLatLon(next) || !pos) {
        // No route / no position. In NAV: compass on the current heading.
        // Rev549 (2026-10-26 17:12): also with the AP OFF - otherwise pypilot
        // drops NAV 8 s after the last APB and picks GPS by itself. We act
        // at 5 s, before it.
        if (_routeModeIsNav()) {
          if (_routeLostSince == null) _routeLostSince = Date.now();
          else if (Date.now() - _routeLostSince > ROUTE_LOST_EXIT_MS) {
            _routeLostSince = null;
            if (_routeInNav()) {
              if (await _routeSafeExit()) _routeAnnounce("nav-lost", { reason: !isLatLon(next) ? "no-route" : "no-position" });
            } else {
              try { await (apProvider!.toProviderInterface() as any).setMode("compass", apProvider!.deviceId); } catch { /* silent */ }
            }
          }
        } else _routeLostSince = null;
        _routePublish({ active: false });
        return;
      }
      _routeLostSince = null;
      // Course not caught up after an advance yet (same position as the point
      // just reached): wait, at most 10 s.
      if (_routeReachedPos && Date.now() - _routeReachedTs < 10_000
          && Math.abs(_routeReachedPos.latitude - next.latitude) < 1e-7
          && Math.abs(_routeReachedPos.longitude - next.longitude) < 1e-7) {
        return;
      }
      _routeReachedPos = null;
      const prev = isLatLon(course?.previousPoint?.position) ? course.previousPoint.position : null;
      const leg = legState(prev, next, pos, Number(course?.arrivalCircle) || 0);
      if (_routePendingAnnounce) {
        _routeAnnounce("wp-reached", {
          ..._routePendingAnnounce,
          next: wpLabel(course?.nextPoint?.name, idx),
          bearingDeg: Math.round(leg.legBearingRad * 180 / Math.PI) % 360,
          distanceNm: Math.round(leg.distanceM / M_PER_NM * 10) / 10,
        });
        _routePendingAnnounce = null;
      }
      // Rev669: reached = in the circle or past the perpendicular, or (option)
      // only past the perpendicular - abeam of the point, no corner cut.
      const reached = props.navAdvanceOn === "perpendicular" ? leg.perpendicularPassed : (leg.arrived || leg.perpendicularPassed);
      // Armed once the boat has been outside this destination's circle.
      if (!reached) _routeArmedFor = key;
      const name = wpLabel(course?.nextPoint?.name, idx);
      const finished = _routeFinishedFor === key;
      // Rev576 (GPT audit A09): APB is a steering command for pypilot and
      // advancing a waypoint changes the course, so both need allowWrites
      // like every other write; without it the route is only shown.
      const act = !!props.allowWrites;
      // APB 1 Hz (pypilot takes <= 2/s); none once this destination is done.
      if (act && !finished) {
        try { app.emit("nmea0183out", buildApb(leg, idx != null ? `WP${idx + 1}` : "WP")); } catch { /* silent */ }
      }
      // Arrival: inside the circle or past the perpendicular (see navAdvanceOn).
      if (act && reached && !finished) {
        const more = ar && idx != null && idx < Number(ar.pointTotal) - 1;
        if (more) {
          if (_routeAdvancedFor !== key) {
            _routeAdvancedFor = key;
            try { await _routeAdvance(course, "arrival"); } catch (e: any) { app.debug?.(`[route] advance: ${e?.message || e}`); _routeAdvancedFor = null; }
          }
        } else if (_routeArmedFor === key) {
          // A real arrival (the boat was outside the circle before).
          _routeFinishedFor = key;
          const exited = await _routeSafeExit();
          // Rev550 (audit): AP off but mode NAV -> compass too; the APB stops
          // here and pypilot would pick GPS by itself 8 s later (as Rev549).
          if (!exited && _routeModeIsNav()) {
            try { await (apProvider!.toProviderInterface() as any).setMode("compass", apProvider!.deviceId); } catch { /* silent */ }
          }
          _routeAnnounce("destination", { reached: name, compass: exited });
        }
      }
      _routePublish({
        active: !finished,
        name,
        index: idx,
        total: ar ? Number(ar.pointTotal) : null,
        routeName: ar ? (ar.name || null) : null,
        distanceM: Math.round(leg.distanceM),
        xteM: Math.round(leg.xteM),
        legBearingDeg: Math.round(leg.legBearingRad * 1800 / Math.PI) / 10,
        bearingToWpDeg: Math.round(leg.bearingToWpRad * 1800 / Math.PI) / 10,
        canAdvance: !!(ar && idx != null && idx < Number(ar.pointTotal) - 1),
        finished,
      });
    } finally {
      _routeInFlight = false;
    }
  }
  // Rev863 (Carlos, sail of 2026-12-06): +-1 / +-10 from the remote (or the
  // TinyPilot keys) in NAV. The route puts its heading back within a second,
  // so the press used to do nothing. Now it does what the visor's +-1/+-10 do
  // in NAV: compass on the current heading plus the nudge. See
  // src/nav-remote-nudge.ts for how a press is told from a route change.
  const navRemoteNudge = new NavRemoteNudge();
  let _navNudgeBusy = false;
  function _navNudgeObserve(name: string, value: unknown): void {
    const inNav = _routeInNav() && !!props.allowWrites;
    if (name !== "ap.heading_command") { if (!inNav) navRemoteNudge.reset(); return; }
    const delta = navRemoteNudge.observe(value, inNav, Date.now());
    if (delta == null || _navNudgeBusy || !apProvider) return;
    if (apProvider.isVirtualTackActive()) return;
    _navNudgeBusy = true;
    const who = { user: "Remote control", level: null, deviceId: null, device: "pypilot remote or keys", ip: null };
    // eslint-disable-next-line no-console
    console.log(`[route] remote nudge ${delta > 0 ? "+" : ""}${delta} in NAV -> compass`);
    apProvider.holdCompass(delta * Math.PI / 180, "remote nudge in nav")
      .then(() => {
        _routeAnnounce("nav-paused", { reason: "remote", deltaDeg: delta });
        _userLogWrite(who, "remote-nudge-nav", { value: delta }, 200);
      })
      .catch((e: any) => {
        app.debug?.(`[route] remote nudge: ${e?.message || e}`);
        _userLogWrite(who, "remote-nudge-nav", { value: delta }, 500);
      })
      .finally(() => { _navNudgeBusy = false; });
  }
  // Rev865 (Carlos 2026-12-07): close-hauled helpers - tack exit by speed,
  // anti-header (shadow by default), backed alarm. One controller, the only
  // writer of the commanded angle for these features. 5 Hz while engaged
  // in a wind mode, nothing otherwise. See src/close-hauled.ts.
  let closeHauled: CloseHauled | null = null;
  let _closeHauledTimer: ReturnType<typeof setInterval> | null = null;
  let _closeHauledWatching = false;
  let _closeHauledSeq = 0;
  let _closeHauledInFlight = false;
  let _closeHauledQueued: { deg: number; mode: string } | null = null;   // latest write waiting for the one in flight
  // Rev876 (Carlos 2026-12-09): the close-hauled helpers only in AUTOWIND;
  // plain wind and true wind stay pypilot as it ships ("así siempre se puede
  // usar el modelo standard").
  const _smartWind = (): boolean => !!props.autowindEnabled;
  function _closeHauledOpts() {
    return {
      tackExitEnabled: _smartWind() && !!props.tackExitEnabled,
      tackExitMode: (props.tackExitMode ?? CLOSE_HAULED_DEFAULTS.tackExitMode) as TackExitMode,
      tackExitAwaDeg: props.tackExitAwaDeg ?? CLOSE_HAULED_DEFAULTS.tackExitAwaDeg,
      tackExitRecoverPct: props.tackExitRecoverPct ?? CLOSE_HAULED_DEFAULTS.tackExitRecoverPct,
      antiHeaderMode: (_smartWind() ? (props.antiHeaderMode ?? CLOSE_HAULED_DEFAULTS.antiHeaderMode) : "off") as AntiHeaderMode,
      antiHeaderCriticalDeg: props.antiHeaderCriticalDeg ?? CLOSE_HAULED_DEFAULTS.antiHeaderCriticalDeg,
      antiHeaderKickDeg: props.antiHeaderKickDeg ?? CLOSE_HAULED_DEFAULTS.antiHeaderKickDeg,
    };
  }
  function _closeHauledWanted(): boolean {
    return _smartWind() && (!!props.tackExitEnabled || (props.antiHeaderMode ?? CLOSE_HAULED_DEFAULTS.antiHeaderMode) !== "off");
  }
  let _smartWindSeen: boolean | null = null;
  function _closeHauledWatchOn(): boolean {
    if (!_closeHauledWanted() || !apProvider || !apProvider.data.engaged) return false;
    const m = String(apProvider.data.mode || "").toLowerCase();
    return m === "wind" || m === "true wind";
  }
  /** Boat speed for the close-hauled helpers and the tack log (Carlos
   *  2026-12-08): the log if there is one, else GPS. On Tunatunes the "log"
   *  is signalk-path-mapper copying the GPS SOG, which is the same thing. */
  function _closeHauledSpeed(): { kn: number | null; source: "log" | "gps" | null } {
    const now = Date.now();
    try {
      const stw = freshNumber(app.getSelfPath ? app.getSelfPath("navigation.speedThroughWater") : null, now, 3000);
      const sog = freshNumber(app.getSelfPath ? app.getSelfPath("navigation.speedOverGround") : null, now, 3000);
      // a "log" that is the GPS speed copied (path-mapper) is GPS
      if (stw != null) return { kn: stw * 1.943844, source: sog != null && Math.abs(stw - sog) < 0.03 ? "gps" : "log" };
      if (sog != null) return { kn: sog * 1.943844, source: "gps" };
    } catch { /* below */ }
    return { kn: null, source: null };
  }
  function _closeHauledPublish(ev: CloseHauledEvent): void {
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(),
          values: [{ path: "steering.autopilot.pypilot.closeHauled", value: { event: { id: ++_closeHauledSeq, ts: Date.now(), ...ev } } }] }],
      });
    } catch { /* silent */ }
  }
  function _closeHauledEvent(ev: CloseHauledEvent): void {
    // the 60 s report says whether the exit really ran on this tack
    if (ev.kind === "exit-start" && _tackRep) { _tackRep.exitOn = true; _tackRep.exitDeg = Math.round(ev.outDeg); }
    // eslint-disable-next-line no-console
    console.log(`[close-hauled] ${JSON.stringify(ev)}`);
    _closeHauledPublish(ev);
    const who = { user: "Smart Pilot", level: null, deviceId: null, device: "close-hauled", ip: null };
    const detail = (ev as any).toDeg != null ? { value: (ev as any).toDeg } : (ev as any).outDeg != null ? { value: (ev as any).outDeg } : (ev as any).deg != null ? { value: (ev as any).deg } : undefined;
    try { _userLogWrite(who, `close-hauled:${ev.kind}${(ev as any).shadow ? ":shadow" : ""}`, detail, 200); } catch { /* silent */ }
    if (ev.kind === "backed") {
      // GPT review: the vane sees the bow cross, not whether the genoa backed.
      _emitEmergencyNotification("close-hauled-backed", ev.shadow
        ? "Wind on the other side. Take the helm."
        : "Wind on the other side. Take the helm.");
    }
  }
  // Rev865 (GPT review) / Rev872 (Carlos 2026-12-08, "todo en el BACKEND"):
  // every tack and gybe is recorded here, with or without a screen open.
  // Rev879 (Carlos 2026-12-09, the Gandul race report): what the tack cost
  // is measured from the START of the manoeuvre on the GPS track, against
  // the VMG before and after it (src/tack-analysis.ts). The entry is closed
  // 120 s after the end (the steady VMG after it may only come at 90-120 s),
  // or when the next tack starts. It goes to the tack
  // history (src/tack-log.ts); upwind tacks also get the report on the visor.
  const TACK_PRE_MS = 10_000;
  const TACK_POST_FROM_MS = 5_000;
  const TACK_POST_TO_MS = 15_000;
  const TACK_SAMPLES_KEEP_MS = 300_000;
  type _TackSampleRow = TackSample & { spd: number | null };
  let _tackSamples: _TackSampleRow[] = [];
  let _tackSampleLast = 0;
  let _tackRepWasBusy = false;
  let _tackRepEntry: { startTs: number; absDeg: number | null; sign: number | null; pre: { tws: number | null; awa: number | null; sog: number | null }; preSamples: _TackSampleRow[]; cfg: TackConfig; vtId: string | null } | null = null;
  let _tackRep: {
    t0: number; startTs: number;
    entryDeg: number | null; sign: number | null; pre: { tws: number | null; awa: number | null; sog: number | null };
    preSamples: _TackSampleRow[];
    exitOn: boolean; exitDeg: number | null; source: "log" | "gps" | null;
    cfg: TackConfig;
    vt: VtTurnRecord | null;
    soft: SoftStartRecord | null;
  } | null = null;
  // Rev880 (P1): 2 Hz wind samples in pypilot's compass frame, for the
  // virtual tack's turn by the true wind (src/vt-true-turn.ts).
  const VT_WIND_KEEP_MS = 15_000;
  const _vtWind: WindSample[] = [];
  let _vtWindLast = 0;
  /** One wind sample: every value 3 s old at most, the heading the one the
   *  virtual tack steers by. Null if anything is missing. */
  function _vtWindSampleNow(now: number): WindSample | null {
    if (!apProvider) return null;
    const h = apProvider.readHeadingRad();
    if (h == null) return null;
    const fresh = (path: string): number | null => {
      try { return freshNumber(app.getSelfPath ? app.getSelfPath(path) : null, now, 3000); } catch { return null; }
    };
    const awa = fresh("environment.wind.angleApparent");
    const aws = fresh("environment.wind.speedApparent");
    const v = _closeHauledSpeed().kn;
    if (awa == null || aws == null || v == null) return null;
    const D = 180 / Math.PI;
    return { ts: now, hdgDeg: ((h * D) % 360 + 360) % 360, awaDeg: awa * D, awsKn: aws * 1.943844, vKn: v };
  }
  function _vtWindTick(now: number): void {
    if (now - _vtWindLast < 450) return;
    _vtWindLast = now;
    const s = _vtWindSampleNow(now);
    if (s) _vtWind.push(s);
    while (_vtWind.length && now - _vtWind[0].ts > VT_WIND_KEEP_MS) _vtWind.shift();
  }
  function _tackAvg(from: number, to: number) {
    let tws = 0, twsN = 0, awa = 0, awaN = 0, awaS = 0, spd = 0, spdN = 0;
    for (const s of _tackSamples) {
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
  const _r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  /** One sample for the tack analysis: every value 3 s old at most. */
  function _tackSampleNow(now: number, stwKn: number | null): _TackSampleRow {
    const D = 180 / Math.PI;
    const KN = 1.943844;
    const fresh = (path: string, maxMs = 3000): number | null => {
      try { return freshNumber(app.getSelfPath ? app.getSelfPath(path) : null, now, maxMs); } catch { return null; }
    };
    let lat: number | null = null, lon: number | null = null;
    try {
      const p = app.getSelfPath ? app.getSelfPath("navigation.position") : null;
      const ts = Date.parse(String(p?.timestamp ?? ""));
      if (isLatLon(p?.value) && Number.isFinite(ts) && Math.abs(now - ts) <= 3000) { lat = p.value.latitude; lon = p.value.longitude; }
    } catch { /* none */ }
    // true heading: like the COG; else the compass plus the variation
    let hdg = fresh("navigation.headingTrue");
    if (hdg == null) {
      const mag = fresh("navigation.headingMagnetic");
      if (mag != null) {
        let vari = 0;
        try { const v = app.getSelfPath ? app.getSelfPath("navigation.magneticVariation") : null; if (typeof v?.value === "number" && Number.isFinite(v.value)) vari = v.value; } catch { /* 0 */ }
        hdg = mag + vari;
      }
    }
    let heel: number | null = null;
    try {
      const n: any = app.getSelfPath ? app.getSelfPath("navigation.attitude") : null;
      const ts = Date.parse(String(n?.timestamp ?? ""));
      if (Number.isFinite(ts) && Math.abs(now - ts) <= 3000 && typeof n?.value?.roll === "number" && Number.isFinite(n.value.roll)) heel = n.value.roll * D;
    } catch { /* none */ }
    const sog = fresh("navigation.speedOverGround");
    const cog = fresh("navigation.courseOverGroundTrue");
    const awa = fresh("environment.wind.angleApparent");
    const aws = fresh("environment.wind.speedApparent");
    const tws = fresh("environment.wind.speedTrue");
    const polar = fresh("performance.polarSpeed", 5000);
    const deg = (r: number | null) => (r == null ? null : ((r * D) % 360 + 360) % 360);
    return {
      ts: now, lat, lon,
      sogKn: sog == null ? null : sog * KN,
      cogDeg: deg(cog),
      hdgDeg: deg(hdg),
      awaDeg: awa == null ? null : awa * D,
      awsKn: aws == null ? null : aws * KN,
      heelDeg: heel,
      twsKn: tws == null ? null : tws * KN,
      polarKn: polar == null ? null : polar * KN,
      spd: stwKn,
    };
  }
  /** Close the tack: analyse it, keep it, and send the report. `nextStartTs`
   *  = the next tack started before the 120 s were up. */
  function _tackFinalize(r: NonNullable<typeof _tackRep>, now: number, nextStartTs: number | null): void {
    _tackRep = null;
    const oldest = _tackSamples.length ? _tackSamples[0].ts : Infinity;
    const all = [...r.preSamples.filter((s) => s.ts < oldest), ..._tackSamples];
    const post = _tackAvg(r.t0 + TACK_POST_FROM_MS, r.t0 + TACK_POST_TO_MS);
    const endAvg = _tackAvg(now - 5000, now);
    // the AWA still on the side it started = the boat did not go through
    const cancelled = r.sign != null && post.side != null && post.side === r.sign;
    const upwind = r.pre.awa != null && r.pre.awa < 90;
    // back at 95 % of the speed before, counted from the end (as before Rev879)
    let recoverySec: number | null = null;
    if (r.pre.sog != null && r.pre.sog >= 0.5) {
      const hit = _tackSamples.find((s) => s.ts >= r.t0 + 2000 && s.ts <= r.t0 + 60_000 && (nextStartTs == null || s.ts < nextStartTs) && s.spd != null && s.spd >= 0.95 * (r.pre.sog as number));
      if (hit) recoverySec = Math.round((hit.ts - r.t0) / 100) / 10;
    }
    let analysis: ReturnType<typeof analyzeTack> | null = null;
    try { analysis = analyzeTack(all, r.startTs, r.t0, nextStartTs); } catch (e: any) { app.debug?.(`[tack-analysis] ${e?.message || e}`); }
    const rated = upwind && !cancelled && analysis ? tackRating(analysis.lostSec, r.pre.tws) : null;
    const entry: TackLogEntry = {
      ts: r.t0,
      kind: upwind ? "tack" : "jibe",
      pre: r.pre,
      post: { tws: _r1(post.tws), awa: _r1(post.awa), sog: _r1(post.sog) },
      retention: r.pre.sog != null && r.pre.sog > 0 && post.sog != null ? Math.round(post.sog / r.pre.sog * 1000) / 10 : null,
      recoverySec,
      executionMs: r.t0 - r.startTs,
      ...(cancelled ? { cancelled: true } : {}),
      speedSource: r.source,
      // Rev879: from the analysis (start of the manoeuvre to 60 s after it)
      windwardM: analysis?.windwardM ?? null,
      vmgKn: analysis?.vmgKn ?? null,
      vmgPreKn: analysis?.vmgPreKn ?? null,
      minKn: analysis?.minKn ?? null,
      entryDeg: r.entryDeg != null ? Math.round(r.entryDeg) : null,
      exitDeg: r.exitOn ? r.exitDeg : null,
      from: "plugin",
      cfg: r.cfg,
      cfgId: tackConfigId(r.cfg),
      ...(analysis ? { analysis } : {}),
      rating: rated,
      ...(r.vt ? { vt: r.vt } : {}),   // Rev880 (P1)
      ...(r.soft ? { soft: r.soft } : {}),   // Rev905
    };
    try { _tackLog().add(entry); } catch (e: any) { app.debug?.(`[tack-log] ${e?.message || e}`); }
    // the visor's report: upwind tacks that went through and were measured
    if (!upwind || cancelled || !analysis || analysis.lostSec == null) return;
    const rep = {
      kind: "tack-report", ts: entry.ts, lostSec: analysis.lostSec, lostM: analysis.lostM, rating: rated,
      refKn: analysis.refKn, vmgPreKn: analysis.vmgPreKn, vmgPostKn: analysis.vmgPostKn, minKn: analysis.minKn,
      recoverS: analysis.recoverS, flags: analysis.flags,
      // what visors from before Rev879 read
      windwardM: entry.windwardM, vmgKn: entry.vmgKn, endKn: _r1(endAvg.sog), source: r.source, entryDeg: entry.entryDeg, exitDeg: entry.exitDeg,
    };
    // eslint-disable-next-line no-console
    console.log(`[close-hauled] ${JSON.stringify(rep)}`);
    _closeHauledPublish(rep as any);
    try { _userLogWrite({ user: "Smart Pilot", level: null, deviceId: null, device: "close-hauled", ip: null }, "close-hauled:tack-report", { value: analysis.lostSec }, 200); } catch { /* silent */ }
  }
  function _tackReportTick(now: number, busy: boolean, windMode: boolean, cmd: number | null, stwKn: number | null): void {
    // 1 Hz samples of the last 5 minutes
    if (now - _tackSampleLast >= 1000) {
      _tackSampleLast = now;
      _tackSamples.push(_tackSampleNow(now, stwKn));
      while (_tackSamples.length && now - _tackSamples[0].ts > TACK_SAMPLES_KEEP_MS) _tackSamples.shift();
    }
    if (busy && !_tackRepWasBusy) {
      // the tack before is closed here: cut short by this one
      if (_tackRep) _tackFinalize(_tackRep, now, now);
      const pre = _tackAvg(now - TACK_PRE_MS, now);
      const cmdAbs = cmd != null ? Math.abs(((cmd % 360) + 540) % 360 - 180) : null;
      _tackRepEntry = {
        startTs: now,
        absDeg: windMode ? cmdAbs : null,
        sign: pre.side,
        pre: { tws: _r1(pre.tws), awa: _r1(pre.awa), sog: _r1(pre.sog) },
        // what the analysis needs from before the start, if the manoeuvre is long
        preSamples: _tackSamples.filter((s) => s.ts >= now + TACK_PRE_FROM_S * 1000 - 5000),
        // Rev876: the settings this tack is sailed with
        cfg: tackSnapshot(props as any, PLUGIN_REVISION, (() => { try { const v = client?.getValues()["profile"]; return typeof v === "string" ? v : null; } catch { return null; } })()),
        // Rev880: the virtual tack this is, to pick up its turn at the end
        vtId: (() => { try { return apProvider?.getVirtualTackState()?.id || null; } catch { return null; } })(),
      };
    }
    if (!busy && _tackRepWasBusy && _tackRepEntry) {
      const e = _tackRepEntry;
      let vt: VtTurnRecord | null = null;
      let soft: SoftStartRecord | null = null;
      try {
        const vs = apProvider?.getVirtualTackState();
        if (vs && e.vtId && vs.id === e.vtId && vs.turn) vt = { ...vs.turn, entry: vs.turn.entry ? { ...vs.turn.entry } : null };
        if (vs && e.vtId && vs.id === e.vtId && vs.softStart) soft = { ...vs.softStart };   // Rev905
      } catch { vt = null; soft = null; }
      _tackRep = {
        t0: now, startTs: e.startTs,
        entryDeg: e.absDeg, sign: e.sign, pre: e.pre, preSamples: e.preSamples,
        exitOn: false, exitDeg: null, source: _closeHauledSpeed().source,
        // Rev905: a tack the soft start skipped (light wind, not from
        // close-hauled...) was sailed without it: it goes with those.
        cfg: e.cfg && (e.cfg.settings as any).tackSoftStart === true && !(soft && soft.on)
          ? { ...e.cfg, settings: (() => { const st: any = { ...e.cfg.settings }; delete st.tackSoftStart; return st; })() }
          : e.cfg,
        vt,
        soft,
      };
      _tackRepEntry = null;
    }
    _tackRepWasBusy = busy;
    if (!_tackRep || busy) return;
    if (now - _tackRep.t0 >= TACK_CLOSE_S * 1000) _tackFinalize(_tackRep, now, null);
  }
  function _closeHauledTick(): void {
    if (!closeHauled || !client || !apProvider) return;
    const now = Date.now();
    // Rev876: AUTOWIND switched on or off: the helpers follow at once
    const smart = _smartWind();
    if (smart !== _smartWindSeen) {
      _smartWindSeen = smart;
      try { closeHauled.update(_closeHauledOpts()); } catch { /* silent */ }
      apProvider.vtLeadDeg = smart ? (props.tackLeadDeg ?? 0) : 0;
    }
    const engaged = !!apProvider.data.engaged;
    const mode = apProvider.data.mode ? String(apProvider.data.mode) : null;
    const cmdRaw = (client as any).getState ? (client as any).getState("ap.heading_command") : client.getValues()["ap.heading_command"];
    const tackState = (client as any).getState ? (client as any).getState("ap.tack.state") : client.getValues()["ap.tack.state"];
    const tackBusy = (typeof tackState === "string" && tackState !== "none") || apProvider.isVirtualTackActive();
    const sensor = (k: string, ms: number): number | null => {
      try { return (client as any).getSensor ? (client as any).getSensor(k, ms) : null; } catch { return null; }
    };
    const out = closeHauled.tick({
      nowMs: now,
      engaged,
      mode,
      cmdDeg: typeof cmdRaw === "number" && Number.isFinite(cmdRaw) ? cmdRaw : null,
      awaDeg: sensor("wind.direction", 1000),
      awsKn: sensor("wind.speed", 1000),
      yawRateDegS: sensor("imu.headingrate", 1000),
      rollRateDegS: sensor("imu.rollrate", 1000),
      stwKn: _closeHauledSpeed().kn,
      tackBusy,
    });
    // the report first: an exit that starts on the tick the tack ends
    // must find its report already open
    try {
      const m = String(mode || "").toLowerCase();
      _tackReportTick(now, tackBusy, engaged && (m === "wind" || m === "true wind"), typeof cmdRaw === "number" ? cmdRaw : null, _closeHauledSpeed().kn);
    } catch { /* silent */ }
    try { _vtWindTick(now); } catch { /* silent */ }
    for (const ev of out.events) _closeHauledEvent(ev);
    if (out.writeDeg != null && props.allowWrites && mode) {
      _closeHauledSend(out.writeDeg, mode);
    }
    try { _vtTraceTick(now); } catch { /* silent */ }
    // the 5 Hz watches follow the mode (the 5 s sweep would be late)
    const want = _closeHauledWatchOn() || _vtTraceOn();
    if (want !== _closeHauledWatching) {
      _closeHauledWatching = want;
      try { _applyWatches(client, lastCatalog); } catch { /* silent */ }
    }
  }
  /** One write at a time; a newer one waits and goes as soon as the one in
   *  flight is done (dropping it would leave pypilot on an older angle and
   *  the controller would take that for an order of the sailor). */
  /** Rev883 (self-audit before 3.24.0): a wind angle is only sent in the
   *  mode it was decided in. A write queued behind a slow one could go out
   *  after a switch to compass, and 40 deg to the wind would become a
   *  heading of 040. */
  function _closeHauledSend(deg: number, mode: string): void {
    if (_closeHauledInFlight) { _closeHauledQueued = { deg, mode }; return; }
    if (!apProvider) return;
    _closeHauledInFlight = true;
    const sameMode = () => !!apProvider && !!apProvider.data.engaged && String(apProvider.data.mode || "") === mode;
    apProvider.setTargetIfWanted(deg * Math.PI / 180, sameMode)
      .catch((e: any) => app.debug?.(`[close-hauled] write: ${e?.message || e}`))
      .finally(() => {
        _closeHauledInFlight = false;
        const q = _closeHauledQueued;
        _closeHauledQueued = null;
        if (q != null && closeHauled) _closeHauledSend(q.deg, q.mode);
      });
  }
  // Rev875: virtual tack turn trace (5 Hz, one file per tack, last 50 kept).
  let _vtTrace: { t0: number; rows: Record<string, unknown>[] } | null = null;
  function _vtTraceOn(): boolean {
    try { return !!apProvider && apProvider.isVirtualTackActive(); } catch { return false; }
  }
  function _vtTraceTick(now: number): void {
    const on = _vtTraceOn();
    if (on && !_vtTrace) _vtTrace = { t0: now, rows: [] };
    if (on && _vtTrace && client) {
      const v = client.getValues() as Record<string, unknown>;
      const row: Record<string, unknown> = { t: now - _vtTrace.t0 };
      for (const k of VT_TRACE_KEYS) row[k] = v[k] ?? null;
      for (const k of Object.keys(v)) if (VT_TRACE_GAIN_RE.test(k)) row[k] = v[k];
      row.mode = apProvider?.data.mode ?? null;
      row.phase = (apProvider as any)?._virtualTack?.phase ?? null;
      row.speedKn = _closeHauledSpeed().kn;
      if (_vtTrace.rows.length < 1500) _vtTrace.rows.push(row);
    }
    if (!on && _vtTrace) {
      const tr = _vtTrace;
      _vtTrace = null;
      try {
        const fsx = require("fs"); const px = require("path");
        const dir = px.join(app.getDataDirPath ? app.getDataDirPath() : ".", "vt-trace");
        fsx.mkdirSync(dir, { recursive: true });
        const name = `vt-${new Date(tr.t0).toISOString().replace(/[:.]/g, "-")}.jsonl`;
        fsx.writeFileSync(px.join(dir, name), tr.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
        const files = fsx.readdirSync(dir).filter((f: string) => f.startsWith("vt-")).sort();
        for (const f of files.slice(0, Math.max(0, files.length - 50))) { try { fsx.unlinkSync(px.join(dir, f)); } catch { /* silent */ } }
        // eslint-disable-next-line no-console
        console.log(`[vt-trace] ${name} ${tr.rows.length} rows`);
      } catch (e: any) { app.debug?.(`[vt-trace] ${e?.message || e}`); }
    }
  }
  function _closeHauledStart(): void {
    if (_closeHauledTimer) return;
    // Rev876: a new version of the tack code is a change of algorithm: log
    // it once. Rev879: TACK_ALGO_VERSION, not every plugin release.
    try {
      const fsx = require("fs"); const px = require("path");
      const f = px.join(app.getDataDirPath ? app.getDataDirPath() : ".", "tack-tuning-algo.txt");
      let last: string | null = null;
      try { last = String(fsx.readFileSync(f, "utf8")).trim() || null; } catch { last = null; }
      if (last !== TACK_ALGO_VERSION) {
        _tuningLog().add({ ts: Date.now(), field: "algorithm", from: last, to: TACK_ALGO_VERSION, who: `plugin update (${PLUGIN_REVISION})` });
        fsx.writeFileSync(f, TACK_ALGO_VERSION);
      }
    } catch { /* not critical */ }
    closeHauled = new CloseHauled(_closeHauledOpts());
    _closeHauledTimer = setInterval(() => { try { _closeHauledTick(); } catch (e: any) { app.debug?.(`[close-hauled] ${e?.message || e}`); } }, 200);
    // Rev881: the old tacks of the visor's log, measured from the trip
    // recordings - once, two minutes after the start, in the background.
    if (!_tackBackfillTimer) {
      _tackBackfillTimer = setTimeout(() => {
        _tackBackfillTimer = null;
        _tackBackfill().catch((e: any) => app.debug?.(`[tack-backfill] ${e?.message || e}`));
      }, 120_000);
    }
  }
  function _closeHauledStop(): void {
    if (_closeHauledTimer) { clearInterval(_closeHauledTimer); _closeHauledTimer = null; }
    if (_tackBackfillTimer) { clearTimeout(_tackBackfillTimer); _tackBackfillTimer = null; }
    closeHauled = null;
    _closeHauledWatching = false;
  }
  let _tackBackfillTimer: ReturnType<typeof setTimeout> | null = null;
  async function _tackBackfill(): Promise<void> {
    const fsx = require("fs"); const px = require("path");
    const dir = app.getDataDirPath ? app.getDataDirPath() : ".";
    const marker = px.join(dir, "tack-backfill.json");
    try { const m = JSON.parse(fsx.readFileSync(marker, "utf8")); if (m && m.v >= TACK_BACKFILL_VERSION) return; } catch { /* not done yet */ }
    const log = _tackLog();
    const { changes, tried, skipped } = await backfillFromTrips(log.list(), px.join(dir, "trips"));
    const n = log.patch(changes);
    fsx.writeFileSync(marker, JSON.stringify({ v: TACK_BACKFILL_VERSION, ts: Date.now(), tried, measured: n, skipped }));
    // eslint-disable-next-line no-console
    console.log(`[tack-backfill] ${n} of ${tried} old tacks measured from the trip recordings (${skipped} with no recording or no start)`);
  }
  // Rev525 (Carlos 2026-10-20): black box. See src/black-box.ts.
  function _bbTrigger(kind: string, detail: string): void {
    try { blackBox?.trigger(kind, detail); } catch { /* silent */ }
  }
  function _blackBoxTick(s: Sample): void {
    if (!blackBox) return;
    const pv = (client && client.connected) ? client.getValues() : {};
    const D = 180 / Math.PI;
    const n = (v: unknown, k = 1) => (typeof v === "number" && isFinite(v) ? v * k : null);
    const errRad = _modeAwareErrRad(s, _readTwaRad());
    const flags = typeof pv["servo.flags"] === "string" ? pv["servo.flags"] as string : null;
    const vt = apProvider ? (apProvider as any).getVirtualTackState?.() : null;
    const tackState = typeof pv["ap.tack.state"] === "string" ? pv["ap.tack.state"] as string : null;
    const sample: BlackBoxSample = {
      ts: s.ts,
      mode: s.mode,
      engaged: !!s.engaged,
      hdgDeg: n(s.headingActual, D),
      cmdDeg: n(s.headingCmd, D),
      errDeg: n(errRad, D),
      awaDeg: n(s.awa, D),
      twaDeg: n(_readTwaRad(), D),
      twsKn: n(s.tws, 1.94384),
      sogKn: n(s.sog, 1.94384),
      heelDeg: n(s.heel, D),
      servoA: s.servoCurrent,
      servoV: s.servoVoltage,
      flags,
      tackState,
      vtPhase: vt && vt.phase ? String(vt.phase) : null,
    };
    blackBox.push(sample);
    const now = s.ts;
    // Directional overcurrent fault appearing with the AP engaged.
    const dirFault = !!flags && /PORT_OVERCURRENT_FAULT|STARBOARD_OVERCURRENT_FAULT/.test(flags);
    if (dirFault && !_bbPrevDirFault && s.engaged) _bbTrigger("overcurrent", `servo fault: ${flags}`);
    _bbPrevDirFault = dirFault;
    // Stuck pilot (steer-watch verdict).
    const stuck = !!steerWatch.snapshot().stuck;
    if (stuck && !_bbPrevStuck) _bbTrigger("stuck", `pilot stuck (err ${sample.errDeg == null ? "?" : sample.errDeg.toFixed(0)} deg, servo ${s.servoCurrent} A)`);
    _bbPrevStuck = stuck;
    // pypilot's own tack lasting more than 30 s.
    if (tackState && tackState !== "none") {
      if (_bbNativeTackSince == null) { _bbNativeTackSince = now; _bbNativeTackFlagged = false; }
      else if (!_bbNativeTackFlagged && now - _bbNativeTackSince > 30_000) {
        _bbNativeTackFlagged = true;
        _bbTrigger("slow-tack", `pypilot tack still '${tackState}' after 30 s`);
      }
    } else { _bbNativeTackSince = null; }
    // Virtual tack: longer than usual (tack 40 s, gybe 75 s: the 2026-10-19
    // gybes took ~60 s with the boom pause), or ended failed / not converged.
    if (vt && vt.id) {
      const active = !["idle", "completed", "cancelled", "failed"].includes(String(vt.phase));
      const limitMs = vt.geometry && vt.geometry.maneuverKind === "jibe" ? 75_000 : 40_000;
      if (active && vt.startedAtMs && now - vt.startedAtMs > limitMs && _bbVtSlowFlaggedId !== vt.id) {
        _bbVtSlowFlaggedId = vt.id;
        _bbTrigger("slow-tack", `virtual ${vt.geometry?.maneuverKind || "tack"} still '${vt.phase}' after ${limitMs / 1000} s`);
      }
      if (!active && _bbVtEndHandledId !== vt.id) {
        _bbVtEndHandledId = vt.id;
        const reason = String(vt.outcomeReason || "");
        if (vt.phase === "failed" || /not converge/i.test(reason)) {
          _bbTrigger("tack-failed", `virtual tack ${vt.phase}: ${reason || "no reason"}`);
        }
      }
    }
  }
  // Rev518 (Carlos 2026-10-19): AUTOWIND. See src/autowind.ts.
  function _autowindState(): Record<string, unknown> {
    const mode = apProvider ? String(apProvider.data.mode || "") : "";
    return {
      enabled: !!props.autowindEnabled,
      subMode: mode === "wind" || mode === "true wind" ? mode : null,
      profileApparent: props.autowindProfileApparent || "",
      profileTrue: props.autowindProfileTrue || "",
      thresholdDeg: props.autowindThresholdDeg ?? AUTOWIND_DEFAULT_THRESHOLD_DEG,
      lastSwitchTs: _autowindLastSwitchTs,
      lastReason: _autowindLastReason,
      // Rev630 (sea trial 2026-11-05): why AUTOWIND cannot switch right now
      // ("virtual-tack" | "pypilot-tack" | "manoeuvre" | "no-wind-data" |
      // "wind-too-light" | null), and the last switch that failed.
      blockedReason: props.autowindEnabled ? _autowindBlockedReason : null,
      lastError: _autowindLastError,
    };
  }
  function _autowindPublish(): void {
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [
          { path: "steering.autopilot.autowind", value: _autowindState() },
        ] }],
      });
    } catch { /* silent */ }
  }
  function _autowindProfileFor(sub: WindSubMode): string {
    return (sub === "true wind" ? props.autowindProfileTrue : props.autowindProfileApparent) || "";
  }
  /** false = pypilot did not take the profile write. */
  function _autowindApplyProfile(sub: WindSubMode, reason: string): boolean {
    const configured = _autowindProfileFor(sub);
    if (!configured) return true;
    // Rev810: only a profile pypilot has - never create one by selecting it.
    const want = existingProfileName(configured, client?.getValues()["profiles"]);
    if (!want) { _autowindFail(`profile '${configured}' does not exist in pypilot: profile left as it is`); return false; }
    if (client && client.getValues()["profile"] === want) return true;
    let sent = false;
    try {
      if (client && client.connected) {
        profileChangeLog.markPlannedWrite(want, "autowind", reason);
        sent = client.set("profile", want) !== false;
      }
    } catch { /* silent */ }
    // Rev630 (GPT audit 2026-11-05 F03): a refused write is a failure.
    if (!sent) _autowindFail(`profile ${want} not sent to pypilot`);
    return sent;
  }
  function _autowindFail(msg: string): void {
    _autowindLastError = msg;
    // eslint-disable-next-line no-console
    console.log(`[autowind] failed: ${msg}`);
    _autowindPublish();
  }
  // Rev630 (GPT audit 2026-11-05 F02/F03): `fromTick` = an automatic switch
  // (its outcome feeds the decider's gap / retry). An operation number:
  // turning AUTOWIND off, or a newer apply, makes an apply still waiting on
  // pypilot stop there - no profile, no "switched" afterwards.
  // Rev640: a Signal K access request from the device "pypilot" not yet
  // approved. Signal K publishes each request under
  // notifications.security.accessRequest.<permission>.<clientId> and sets
  // it back to "normal" once approved or denied.
  function _pypilotAccessPending(): boolean {
    try {
      const tree = app.getSelfPath ? app.getSelfPath("notifications.security.accessRequest") : null;
      let pending = false;
      // Rev641 (GPT re-audit of Rev640): the request's own key first (Signal
      // K files it under the client id, "pypilot-<n>"), the text as a
      // fallback.
      const walk = (o: any, key: string, depth: number): void => {
        if (!o || typeof o !== "object" || depth > 4 || pending) return;
        const v = o.value;
        if (v && typeof v === "object" && typeof v.state === "string") {
          const fromPypilot = /^pypilot-/i.test(key) || /"pypilot"/i.test(String(v.message || ""));
          if (v.state !== "normal" && fromPypilot) pending = true;
          return;
        }
        for (const k of Object.keys(o)) walk(o[k], k, depth + 1);
      };
      walk(tree, "", 0);
      return pending;
    } catch { return false; }
  }
  // Rev636: target = the current wind angle in the mode AUTOWIND starts in.
  // Rev639 (GPT re-audit of Rev638, C1-C3): writes stop once AUTOWIND is off
  // or overridden; the check reads what pypilot REPORTS.
  // Rev641 (GPT re-audit of Rev640 #1/#2): the intent is taken when AUTOWIND
  // is switched on (`targetGenAtStart`): any target order after that, even
  // during the mode wait, wins and nothing is written. One write only - when
  // pypilot then reports another value we cannot tell a sailor's order from
  // pypilot's own, so it is left as it is and said (lastError), never
  // rewritten. A missing report is "not confirmed", never 0.
  async function _autowindHoldCurrentAngle(sub: WindSubMode, modeChanged: boolean, targetGenAtStart: number): Promise<void> {
    if (!apProvider || !client) return;
    const op = _autowindOp;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // Rev645 (GPT re-audit Rev641 B1): `stillOn` carries no generation check -
    // the provider compares targetGenAtStart and reserves our own generation in
    // one step, then judges staleness against that generation.
    const stillOn = () => op === _autowindOp && !!props.autowindEnabled && !!apProvider && !!apProvider.data.engaged
      && String(apProvider.data.mode || "").toLowerCase() === sub;
    const wanted = () => stillOn() && !!apProvider && apProvider.targetGeneration() === targetGenAtStart;
    const reportedDeg = (): number | null => {
      const v = client ? client.getValues()["ap.heading_command"] : undefined;
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };
    if (modeChanged) await sleep(400);
    if (!wanted()) return;
    // SK angles are radians; TWA from the same fresh sources AUTOWIND decides on.
    const nowRad = sub === "true wind"
      ? _autowindFresh(["environment.wind.angleTrueWater", "environment.wind.angleTrueGround"])
      : _autowindFresh(["environment.wind.angleApparent"]);
    if (nowRad == null) { _autowindFail("no fresh wind angle to hold: target left as it was"); return; }
    const wantDeg = nowRad * 180 / Math.PI;
    let ourGen: number;
    try { ourGen = await apProvider.setTargetIfWanted(nowRad, stillOn, targetGenAtStart); }
    catch (e: any) { if (op === _autowindOp && props.autowindEnabled) _autowindFail(`hold the current wind angle: ${e?.message || e}`); return; }
    // eslint-disable-next-line no-console
    console.log(`[autowind] target = current ${sub === "true wind" ? "TWA" : "AWA"} ${wantDeg.toFixed(0)} deg`);
    await sleep(1200);
    if (op !== _autowindOp || !props.autowindEnabled) return;
    if (apProvider.targetGeneration() !== ourGen) return;      // a newer target order: it wins
    const now = reportedDeg();
    if (now != null && Math.abs(((now - wantDeg) % 360 + 540) % 360 - 180) < 2) return;   // confirmed
    _autowindFail(now == null
      ? `target ${wantDeg.toFixed(0)} deg not confirmed by pypilot`
      : `target ${wantDeg.toFixed(0)} deg not kept: pypilot reports ${now.toFixed(0)} deg - left as it is`);
  }
  // Rev633: why AUTOWIND must not switch now (tack or visor manoeuvre), or null.
  function _autowindBusyReason(): string | null {
    if (!apProvider) return null;
    if (apProvider.isVirtualTackActive()) return "virtual-tack";
    if (_tackStatePrev && _tackStatePrev !== "none") return "pypilot-tack";
    if (_pseudoActive()) return "manoeuvre";
    return null;
  }
  async function _autowindApply(sub: WindSubMode, reason: string, fromTick = false): Promise<void> {
    if (!apProvider) return;
    const op = ++_autowindOp;
    _autowindProfilePending = null;
    _autowindLastReason = reason;
    const current = () => op === _autowindOp && !!props.autowindEnabled;
    const cur = String(apProvider.data.mode || "").toLowerCase();
    if (cur !== sub) {
      // wind <-> true wind share the angle space: pypilot keeps the
      // heading itself on the mode change, nothing else is written.
      // Rev633 (GPT re-audit 2026-11-06 R01/R02): no retry goes out once
      // AUTOWIND is off or overridden, and success = pypilot's own echo of
      // the mode, not the write being accepted.
      _autowindInFlight++;
      try {
        await apProvider.setModeIfWanted(sub, current);
        const t0 = Date.now();
        while (String(apProvider.data.mode || "").toLowerCase() !== sub) {
          if (!current()) break;
          if (Date.now() - t0 > AUTOWIND_CONFIRM_MS) throw new Error(`not confirmed by pypilot in ${AUTOWIND_CONFIRM_MS / 1000} s`);
          await new Promise<void>((r) => setTimeout(r, 100));
        }
      } catch (e: any) {
        _autowindInFlight--;
        if (!current()) return;
        if (fromTick) autowind.noteFailure(Date.now());
        _autowindFail(`mode ${sub}: ${e?.message || e}`);
        return;
      }
      _autowindInFlight--;
      if (!current()) {
        // eslint-disable-next-line no-console
        console.log(`[autowind] ${sub} landed after AUTOWIND was turned off or overridden: profile left as is`);
        return;
      }
      _autowindLastSwitchTs = Date.now();
      autowind.noteSwitch(_autowindLastSwitchTs);
    }
    _autowindLastError = null;
    if (!_autowindApplyProfile(sub, reason)) {
      // Rev633 (GPT R09 / Gemini 3.1): the mode is right but pypilot did not
      // take the profile - retry it from the tick, a few times.
      const was = client ? String(client.getValues()["profile"] ?? "") : "";
      _autowindProfilePending = { sub, op, was, tries: 1, nextMs: Date.now() + AUTOWIND_PROFILE_RETRY_MS };
    }
    // eslint-disable-next-line no-console
    console.log(`[autowind] ${reason} -> ${sub}${_autowindProfileFor(sub) ? ` / profile ${_autowindProfileFor(sub)}` : ""}`);
    _autowindPublish();
  }
  function _autowindSetEnabled(on: boolean, why: string): void {
    if (!!props.autowindEnabled === on) return;
    props.autowindEnabled = on;
    if (!on) { _autowindOp++; _autowindBlockedReason = null; _autowindProfilePending = null; }
    try { app.savePluginOptions?.(props, () => { /* noop */ }); } catch { /* silent */ }
    // eslint-disable-next-line no-console
    console.log(`[autowind] ${on ? "on" : "off"} (${why})`);
    _autowindLastReason = why;
    _autowindPublish();
  }
  // Rev632 (AUTOWIND audit 2026-11-05, GPT F06): AUTOWIND only decides on
  // wind data younger than AUTOWIND_MAX_DATA_AGE_MS. A path that stopped
  // (sensor off, plugin that publishes only now and then, like
  // polar-performance's speedTrue) is skipped for the next one; none fresh
  // = "no-wind-data". The sampler / alarms keep using _readTwaRad as is.
  function _autowindFresh(paths: string[]): number | null {
    const now = Date.now();
    for (const p of paths) {
      try {
        const v = freshNumber(app.getSelfPath ? app.getSelfPath(p) : null, now);
        if (v != null) return v;
      } catch { /* next path */ }
    }
    return null;
  }
  function _autowindTwaDeg(): number | null {
    // Rev534: angleTrueGround as the sampler does when Water is missing.
    const r = _autowindFresh(["environment.wind.angleTrueWater", "environment.wind.angleTrueGround"]);
    return r == null ? null : r * 180 / Math.PI;
  }
  function _autowindTwsKn(): number | null {
    // Rev534 (GPT review 2 #6): same sources as the sampler.
    const v = _autowindFresh(["environment.wind.speedTrue", "environment.wind.speedOverGround"]);
    return v == null ? null : v * 1.94384;
  }
  function _autowindSetBlocked(reason: string | null): void {
    if (reason === _autowindBlockedReason) return;
    _autowindBlockedReason = reason;
    // eslint-disable-next-line no-console
    console.log(`[autowind] ${reason ? `blocked: ${reason}` : "unblocked"}`);
    _autowindPublish();
  }
  let _awTwsEma: number | null = null;    // Rev811: smoothed true wind speed (kn)
  let _awBoatEma: number | null = null;   // Rev811: smoothed boat speed (kn)
  function _autowindTick(): void {
    if (!props.autowindEnabled || !apProvider) return;
    const mode = String(apProvider.data.mode || "").toLowerCase();
    const busy = _autowindBusyReason();
    const vtActive = busy === "virtual-tack";
    const pypilotTack = busy === "pypilot-tack";
    const blocked = busy != null;
    const twaNow = _autowindTwaDeg();
    const twsNow = _autowindTwsKn();
    _autowindSetBlocked(
      busy ? busy
      : twaNow == null || twsNow == null ? "no-wind-data"
      : twsNow < AUTOWIND_MIN_TWS_KN ? "wind-too-light"
      : null);
    // Sailor (remote, TinyPilot, KIP) moved to compass/gps: AUTOWIND
    // ends, like picking another mode in the visor. 5 s so a transient
    // write race never switches it off.
    // pypilot drops to compass on its own when it loses GPS / true wind
    // (and returns when it is back): that is not the sailor leaving.
    // Rev630 (Gemini audit 2026-11-05): only a tack, which passes through
    // compass, suspends this check - a visor manoeuvre flag no longer does.
    const trueWindAvailable = ((apProvider as any).pypilotModes || []).includes("true wind");
    if (!vtActive && !pypilotTack && trueWindAvailable && mode !== "wind" && mode !== "true wind" && mode !== "") {
      if (_autowindOffFamilySince == null) _autowindOffFamilySince = Date.now();
      else if (Date.now() - _autowindOffFamilySince > 5000) {
        _autowindOffFamilySince = null;
        _autowindSetEnabled(false, `mode changed to ${mode}`);
      }
      return;
    }
    _autowindOffFamilySince = null;
    if (_autowindInFlight > 0) return;   // a switch is still waiting on pypilot
    // Rev633: a profile pypilot did not take, retried while the side holds.
    const pend = _autowindProfilePending;
    if (pend && Date.now() >= pend.nextMs) {
      const nowProfile = client ? String(client.getValues()["profile"] ?? "") : "";
      // The sailor picked another profile meanwhile: theirs wins.
      const sailorChose = nowProfile !== pend.was && nowProfile !== _autowindProfileFor(pend.sub);
      if (pend.op !== _autowindOp || mode !== pend.sub || blocked || sailorChose) _autowindProfilePending = null;
      else if (_autowindApplyProfile(pend.sub, "profile retry")) { _autowindProfilePending = null; _autowindLastError = null; _autowindPublish(); }
      else if (pend.tries >= AUTOWIND_PROFILE_TRIES) { _autowindProfilePending = null; _autowindFail(`profile ${_autowindProfileFor(pend.sub)} not taken after ${pend.tries} tries: set it by hand`); }
      else { pend.tries++; pend.nextMs = Date.now() + AUTOWIND_PROFILE_RETRY_MS; }
    }
    // Rev811 (Carlos 2026-11-28): engaged, the side follows the sailor's
    // TARGET as a true wind angle; the measured TWA only when the pilot is
    // off or the data is missing. True wind and boat speed smoothed (~15 s)
    // for the apparent -> true conversion.
    const boatNow = _autowindFresh(["navigation.speedThroughWater", "navigation.speedOverGround"]);
    const ema = (prev: number | null, v: number | null) => v == null ? prev : prev == null ? v : prev + (v - prev) / 15;
    _awTwsEma = ema(_awTwsEma, twsNow);
    _awBoatEma = ema(_awBoatEma, boatNow == null ? null : boatNow * 1.94384);
    const tgtRad = apProvider.data.target;
    const tgtDeg = typeof tgtRad === "number" && Number.isFinite(tgtRad) ? ((((tgtRad * 180 / Math.PI) % 360) + 540) % 360) - 180 : null;
    const basis = decisionTwaDeg({ engaged: !!apProvider.data.engaged, mode, targetDeg: tgtDeg, measuredTwaDeg: twaNow, twsKn: _awTwsEma, boatKn: _awBoatEma });
    const want = autowind.tick({
      nowMs: Date.now(),
      twaDeg: basis.twaDeg,
      mode,
      engaged: !!apProvider.data.engaged,
      blocked,
      twsKn: twsNow,
      thresholdDeg: props.autowindThresholdDeg,
    });
    if (want) {
      void _autowindApply(want, basis.fromTarget
        ? `target TWA ${Math.abs(basis.twaDeg as number).toFixed(0)} deg`
        : `TWA ${twaNow == null ? "?" : Math.abs(twaNow).toFixed(0)} deg`, true);
    }
  }
  // Rev164/165/166: supervisor layer. Runs on every historian tick.
  // Three independent responsibilities:
  //   - Auto-profile switch by wind band (only while engaged, opt-in).
  //   - Gust detector (advisory notification, no pilot command).
  //   - Authority-lost auto-disengage (safety-off, opt-in).
  // Every branch is defensive: if a required input is missing the tick
  // returns without doing anything.
  function _supervisorTick(s: Sample): void {
    const now = Date.now();
    // ------------------ Rev167: gust supervisor ------------------
    // Release any strategy whose timer has expired BEFORE evaluating a
    // new gust. Guarantees restore-first even if a follow-on gust
    // lands during the window.
    _releaseGustStrategiesIfExpired(now);
    const strat = props.gustStrategy ?? "off";
    if (strat !== "off") {
      const awsKn = typeof s.aws === "number" ? s.aws * 1.94384 : null;
      if (awsKn != null) {
        _gustAwsBuffer.push({
          ts: s.ts,
          ktts: awsKn,
          heelRad: typeof s.heel === "number" ? s.heel : null,
        });
        const cutoff = s.ts - GUST_WINDOW_MS;
        while (_gustAwsBuffer.length > 0 && _gustAwsBuffer[0].ts < cutoff) _gustAwsBuffer.shift();
        if (_gustAwsBuffer.length >= 3 && now - _gustLastAlertTs > GUST_COOLDOWN_MS) {
          let minKn = Infinity, maxKn = -Infinity;
          let minEntry = _gustAwsBuffer[0], maxEntry = _gustAwsBuffer[0];
          for (const e of _gustAwsBuffer) {
            if (e.ktts < minKn) { minKn = e.ktts; minEntry = e; }
            if (e.ktts > maxKn) { maxKn = e.ktts; maxEntry = e; }
          }
          const jump = maxKn - minKn;
          if (jump >= GUST_MIN_JUMP_KN && maxKn === awsKn) {
            // Rev283: heel confirmation. When both endpoints of the AWS
            // window have heel data, require the heel to have changed
            // >= GUST_HEEL_CONFIRM_DEG. This filters sensor spikes that
            // did not physically load the boat. Fails open if either
            // heel sample is missing (legacy behaviour).
            let heelConfirmed = true;
            let heelDeltaDeg: number | null = null;
            if (minEntry.heelRad != null && maxEntry.heelRad != null) {
              heelDeltaDeg = Math.abs(maxEntry.heelRad - minEntry.heelRad) * 180 / Math.PI;
              heelConfirmed = heelDeltaDeg >= GUST_HEEL_CONFIRM_DEG;
            }
            if (heelConfirmed) {
              _gustLastAlertTs = now;
              _applyGustStrategy(strat, minKn, maxKn, s, now);
            } else {
              _gustLastSuppressedTs = now;
              _gustLastSuppressReason = `heel delta ${heelDeltaDeg?.toFixed(1)}deg < ${GUST_HEEL_CONFIRM_DEG}deg (AWS jump ${jump.toFixed(1)}kn looks like a sensor spike)`;
            }
          }
        }
      }
    }
    // ------------------ Rev166: authority-lost auto-disengage ------------------
    if (props.autoDisengageOnLostAuthority && kpis && apProvider) {
      const engaged = !!apProvider.data.engaged;
      const rmsRad = kpis.snapshot().window1m.rmsErrorRad;
      const duty = kpis.snapshot().window1m.servoDutyPct;
      if (engaged && typeof rmsRad === "number" && typeof duty === "number"
          && rmsRad * 180 / Math.PI > AUTHORITY_LOST_RMS_DEG
          && duty > AUTHORITY_LOST_DUTY_MIN
          && (!_authorityLastAutoDisengageTs || now - _authorityLastAutoDisengageTs > AUTHORITY_LOST_COOLDOWN_MS)) {
        if (_authorityLostSinceMs == null) _authorityLostSinceMs = now;
        else if (now - _authorityLostSinceMs > AUTHORITY_LOST_SUSTAIN_MS) {
          // Fire once, then latch the cooldown so a bouncing metric
          // does not cause a disengage/re-engage loop.
          _authorityLastAutoDisengageTs = now;
          _authorityLostSinceMs = null;
          // Rev812 (Gemini #14): through the provider, so a running virtual
          // tack / mode anchor is cancelled and its generations move on;
          // straight to pypilot only if that fails.
          if (apProvider) {
            (apProvider.toProviderInterface() as any).disengage(apProvider.deviceId)
              .catch(() => { try { client?.set("ap.enabled", false); } catch { /* silent */ } });
          } else {
            try { client?.set("ap.enabled", false); } catch { /* silent */ }
          }
          _emitEmergencyNotification("authority-lost",
            `AP AUTO-DISENGAGED: heading control lost (RMS ${(rmsRad * 180 / Math.PI).toFixed(0)}deg, duty ${(duty * 100).toFixed(0)}%). Take the helm.`);
        }
      } else {
        _authorityLostSinceMs = null;
      }
    }
    // ------------------ Rev164: auto-profile by wind band ------------------
    if (props.autoProfileEnabled && !props.autowindEnabled && apProvider && client && historian) {
      const engaged = !!apProvider.data.engaged;
      if (!engaged) {
        _autoProfilePendingBand = null;
        _autoProfilePendingSince = null;
        return;
      }
      // Average TWS over the last 60 s from the historian ring.
      const samples = historian.slice(AUTO_PROFILE_WIND_AVG_MS, ["tws"]);
      let sum = 0, n = 0;
      for (const sm of samples) {
        if (typeof sm.tws === "number" && isFinite(sm.tws)) { sum += sm.tws; n += 1; }
      }
      if (n < 10) return;
      const avgKn = (sum / n) * 1.94384;
      const targetBand: AutoProfileBand =
        avgKn < AUTO_PROFILE_TWS_MED_KN   ? "light"
        : avgKn > AUTO_PROFILE_TWS_HEAVY_KN ? "heavy"
        : "medium";
      if (targetBand === _autoProfileCurrentBand) {
        _autoProfilePendingBand = null;
        _autoProfilePendingSince = null;
        return;
      }
      if (_autoProfilePendingBand !== targetBand) {
        _autoProfilePendingBand = targetBand;
        _autoProfilePendingSince = now;
        return;
      }
      if (_autoProfilePendingSince != null && now - _autoProfilePendingSince > AUTO_PROFILE_BAND_STABLE_MS) {
        const targetProfile =
          targetBand === "light"  ? (props.autoProfileLight  || "")
          : targetBand === "heavy" ? (props.autoProfileHeavy || "")
          : (props.autoProfileMedium || "");
        if (!targetProfile) { _autoProfilePendingSince = null; return; }
        // Rev810: only a profile pypilot has - never create one by selecting it.
        if (!existingProfileName(targetProfile, client.getValues()["profiles"])) { _autoProfilePendingSince = null; return; }
        const currentProfile = client.getValues()["profile"];
        if (currentProfile !== targetProfile) {
          _autoProfileLastReason = `TWS avg ${avgKn.toFixed(1)} kn â†’ band ${targetBand} â†’ profile ${targetProfile}`;
          try {
            const exact = existingProfileName(targetProfile, client.getValues()["profiles"]) as string;
            profileChangeLog.markPlannedWrite(exact, "auto-profile", _autoProfileLastReason);
            client.set("profile", exact);
          } catch { /* silent */ }
          _autoProfileLastSwitchTs = now;
          _emitAdvisoryNotification("auto-profile-switch", _autoProfileLastReason);
        }
        _autoProfileCurrentBand = targetBand;
        _autoProfilePendingBand = null;
        _autoProfilePendingSince = null;
      }
    }
  }
  // Rev167: gust strategy dispatcher. Called once per detected gust.
  function _applyGustStrategy(strat: string, minKn: number, maxKn: number, s: Sample, now: number): void {
    _lastGustDetectTs = now;   // Rev574 (audit #E): nav-db marks the window whatever the strategy
    const summary = `AWS ${minKn.toFixed(0)}->${maxKn.toFixed(0)} kn in ${(GUST_WINDOW_MS / 1000).toFixed(0)} s`;
    if (strat === "warn") {
      _emitAdvisoryNotification("gust-detected", `Gust detected: ${summary}`);
      return;
    }
    if (!apProvider || !client) return;
    const engaged = !!apProvider.data.engaged;
    if (!engaged) {
      // Nothing to do - no target to pin, no gain to boost. Fall
      // back to a warning so the skipper still sees the gust.
      _emitAdvisoryNotification("gust-detected", `Gust (AP off): ${summary}`);
      return;
    }
    if (strat === "boost-D") {
      const pilot = typeof client.getValues()["ap.pilot"] === "string" ? client.getValues()["ap.pilot"] as string : null;
      if (!pilot) return;
      const key = `ap.pilot.${pilot}.D`;
      const currentD = client.getValues()[key];
      if (typeof currentD !== "number" || currentD <= 0) return;
      const profile = typeof client.getValues()["profile"] === "string" ? client.getValues()["profile"] as string : null;
      // Rev577: a boost already running or a restore still pending on this
      // profile would stack (1.2 x 1.2) and restore to the boosted value.
      if (_gustBoostUntilMs != null || _gustPendingRestores.some((r) => r.path === key && r.profile === profile)) return;
      const boostedD = currentD * 1.20;
      // Rev581 (R05): the obligation is on disk before the boost goes out.
      _gustBoostRestoreGain = { pilot, key: "D", value: currentD, boosted: boostedD, profile };
      _gustSave();
      let sent = false;
      try {
        gainChangeLog.markPlannedWrite(key, boostedD, "gust-boost", `Gust ${summary}: D +20 % for ${GUST_BOOST_SEC} s`);
        sent = client.set(key, boostedD);
      } catch { /* silent */ }
      if (!sent) {
        _gustBoostRestoreGain = null;
        _gustSave();
        _emitAdvisoryNotification("gust-boost-d", `Gust ${summary}: D boost not sent (pypilot unavailable)`);
        return;
      }
      _gustBoostUntilMs = now + GUST_BOOST_SEC * 1000;
      _emitAdvisoryNotification("gust-boost-d",
        `Gust ${summary}: D boosted ${currentD.toFixed(4)} -> ${boostedD.toFixed(4)} for ${GUST_BOOST_SEC} s`);
      return;
    }
    if (strat === "temp-heavy") {
      // Rev810: only a profile pypilot has - never create one by selecting it.
      const heavy = existingProfileName(props.autoProfileHeavy || "", client.getValues()["profiles"]) || "";
      if (!heavy) {
        // Configuration incomplete - warn instead of silently doing
        // nothing so the skipper knows the strategy needs setup.
        _emitAdvisoryNotification("gust-detected", `Gust ${summary} (temp-heavy needs Heavy profile filled in)`);
        return;
      }
      const currentProfile = typeof client.getValues()["profile"] === "string"
        ? client.getValues()["profile"] as string : null;
      if (currentProfile === heavy) return;   // already there
      if (_gustHeavyUntilMs != null || _gustHeavyPending) return;   // Rev577: one at a time
      const gustReason = `Gust ${summary}: profile ${currentProfile ?? "?"} -> ${heavy} for ${GUST_HEAVY_SEC} s`;
      _gustHeavyUntilMs = now + GUST_HEAVY_SEC * 1000;
      _gustHeavyRestoreProfile = currentProfile;
      _gustSave();   // Rev581 (R05): on disk before switching
      let sent = false;
      try {
        profileChangeLog.markPlannedWrite(heavy, "gust-heavy", gustReason);
        sent = client.set("profile", heavy);
      } catch { /* silent */ }
      if (!sent) {
        _gustHeavyUntilMs = null;
        _gustHeavyRestoreProfile = null;
        _gustSave();
        _emitAdvisoryNotification("gust-heavy-profile", `Gust ${summary}: heavy profile not sent (pypilot unavailable)`);
        return;
      }
      _emitAdvisoryNotification("gust-heavy-profile", gustReason);
      return;
    }
    // Unknown strategy - do nothing.
    void s;
  }
  // Rev167: release any expired gust strategy so the pilot returns to
  // its normal behaviour without needing a wind lull. Called at the
  // top of _supervisorTick before evaluating a new gust.
  function _releaseGustStrategiesIfExpired(now: number): void {
    if (_gustBoostUntilMs != null && now >= _gustBoostUntilMs) {
      const r = _gustBoostRestoreGain;
      _gustBoostUntilMs = null;
      _gustBoostRestoreGain = null;
      if (r && typeof r.boosted === "number") {
        _gustPendingRestores.push({
          pilot: r.pilot, profile: r.profile ?? null, path: `ap.pilot.${r.pilot}.${r.key}`,
          value: r.value, boosted: r.boosted, lastSendTs: 0, awayNotified: false,
        });
        if (_gustPendingRestores.length > 10) _gustPendingRestores.splice(0, _gustPendingRestores.length - 10);
      }
      _gustSave();   // Rev581: the boost becomes a pending restore on disk
    }
    if (_gustHeavyUntilMs != null && now >= _gustHeavyUntilMs) {
      const restore = _gustHeavyRestoreProfile;
      _gustHeavyUntilMs = null;
      _gustHeavyRestoreProfile = null;
      if (restore != null) _gustHeavyPending = { restore, heavy: props.autoProfileHeavy || "", lastSendTs: 0 };
      _gustSave();
    }
    _processGustRestores(now);
  }

  // Rev577 (GPT audit A01/A02): the restore state machine lives in
  // ./gust-restore (pure, tested).
  function _processGustRestores(now: number): void {
    if (!client) return;
    const c = client;
    const before = JSON.stringify([_gustPendingRestores, _gustHeavyPending]);
    // Rev812 (GPT F14): profile and profile list only from this connection.
    const gv: Record<string, unknown> = { ...c.getValues() };
    if (typeof (c as any).getState === "function") { gv["profile"] = (c as any).getState("profile"); gv["profiles"] = (c as any).getState("profiles"); }
    const out = processGustRestores(_gustPendingRestores, _gustHeavyPending, gv, now, {
      set: (path, value) => c.set(path, value),
      markGain: (path, value) => gainChangeLog.markPlannedWrite(path, value, "gust-boost-restore", "gust window expired"),
      markProfile: (name) => profileChangeLog.markPlannedWrite(name, "gust-heavy-restore", "gust window expired"),
      notify: (id, msg) => _emitAdvisoryNotification(id, msg),
      debug: (msg) => app.debug?.(msg),
    }, _lastProfileChangeTs == null ? Infinity : now - _lastProfileChangeTs);
    _gustPendingRestores = out.pending;
    _gustHeavyPending = out.heavy;
    if (JSON.stringify([_gustPendingRestores, _gustHeavyPending]) !== before) _gustSave();
  }

  // Rev581 (GPT re-audit R05): what must be undone after a gust is kept
  // on disk, written BEFORE the boost is sent, so a Signal K restart in
  // the middle of a gust still restores D (or the profile) afterwards.
  function _gustFile(): string {
    return require("path").join(app.getDataDirPath ? app.getDataDirPath() : ".", "gust-restore.json");
  }
  function _gustSave(): void {
    try {
      const fs = require("fs");
      const data = {
        boost: _gustBoostRestoreGain, heavyRestoreProfile: _gustHeavyRestoreProfile,
        heavyProfile: _gustHeavyUntilMs != null ? (props.autoProfileHeavy || "") : null,
        pending: _gustPendingRestores, heavyPending: _gustHeavyPending,
      };
      const f = _gustFile();
      fs.writeFileSync(`${f}.tmp`, JSON.stringify(data));
      fs.renameSync(`${f}.tmp`, f);
    } catch (e: any) { app.debug?.(`[gust] could not save restore state: ${e?.message || e}`); }
  }
  /** At start: whatever was boosted or switched before the restart is now
   *  owed back (its window is over). */
  function _gustLoad(): void {
    try {
      const d = JSON.parse(require("fs").readFileSync(_gustFile(), "utf8"));
      const pend: GustRestore[] = Array.isArray(d.pending) ? d.pending : [];
      const b = d.boost;
      if (b && typeof b.value === "number" && typeof b.boosted === "number" && typeof b.pilot === "string") {
        pend.push({ pilot: b.pilot, profile: b.profile ?? null, path: `ap.pilot.${b.pilot}.${b.key || "D"}`, value: b.value, boosted: b.boosted, lastSendTs: 0, awayNotified: false });
      }
      _gustPendingRestores = pend.slice(-10);
      if (d.heavyPending && typeof d.heavyPending.restore === "string") _gustHeavyPending = { ...d.heavyPending, lastSendTs: 0 };
      else if (typeof d.heavyRestoreProfile === "string" && typeof d.heavyProfile === "string") {
        _gustHeavyPending = { restore: d.heavyRestoreProfile, heavy: d.heavyProfile, lastSendTs: 0 };
      }
      if (_gustPendingRestores.length || _gustHeavyPending) {
        app.debug?.(`[gust] ${_gustPendingRestores.length} D restore(s)${_gustHeavyPending ? " + profile restore" : ""} carried over from before the restart`);
      }
      _gustSave();
    } catch { /* no file: nothing owed */ }
  }

  function _emitAdvisoryNotification(id: string, message: string): void {
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [{
          path: `notifications.autopilot.${id}`,
          value: { state: "nominal", method: ["visual"], message },
        }]}],
      });
    } catch (e: any) { app.debug?.(`[notify:${id}] ${e?.message || e}`); }
  }
  function _emitEmergencyNotification(id: string, message: string): void {
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(), values: [{
          path: `notifications.autopilot.${id}`,
          value: { state: "emergency", method: ["visual", "sound"], message },
        }]}],
      });
    } catch (e: any) { app.debug?.(`[notify:${id}] ${e?.message || e}`); }
  }

  // Rev575 (GPT audit A07): constant-time wrap (./angles); the while
  // loops never ended on Infinity or a huge value.
  function _wrapPi(a: number): number { return wrapPi(a); }

  function collectSample(): Sample {
    const pv = (client && client.connected) ? client.getValues() : {};
    // Rev748 (Carlos 2026-11-23: chart averages that did not add up): a path
    // that stopped publishing kept its last value here for ever, so the
    // chart, its averages and the KPIs repeated a frozen number (a speedTrue
    // left over, a TWS equal to an old AWS). Older than 15 s = no value; a
    // node without a timestamp keeps the old behaviour.
    const nowMs = Date.now();
    const skNum = (path: string): number | null => {
      try {
        const node = app.getSelfPath(path);
        const v = node && typeof node === "object" ? (node as any).value : undefined;
        if (typeof v !== "number" || isNaN(v)) return null;
        // Rev812 (GPT F18): a missing or unparsable timestamp is not fresh.
        return freshSk(node, 15_000, nowMs);
      } catch { return null; }
    };
    // Rev94: navigation.attitude arrives as a composite object
    // { pitch, roll, yaw } under a single .value, not as three separate
    // scalar paths. Read the object and pluck the subfield we want.
    const skAttitudeField = (field: "pitch" | "roll" | "yaw"): number | null => {
      try {
        // Rev812 (GPT F18): the attitude's own timestamp, 15 s at most.
        const node: any = app.getSelfPath("navigation.attitude");
        const att = node?.value;
        const ts = Date.parse(String(node?.timestamp ?? ""));
        if (!Number.isFinite(ts) || nowMs - ts > 15_000 || nowMs - ts < -2000) return null;
        if (att && typeof att === "object" && typeof att[field] === "number" && !isNaN(att[field])) {
          return att[field];
        }
      } catch { /* silent */ }
      return null;
    };
    // pypilot serves ap.heading_command in DEGREES (see line 551 setter
    // dividing by 180/PI on the way out). Convert to rad to match the
    // rest of the Sample fields.
    const cmdDeg = pv["ap.heading_command"];
    // Rev783: the target is read from the default device in the return below.
    // Rev780: the spin-off's target comes in radians from the Autopilot API.
    const headingCmdRad = PRODUCT === "generic" ? null : typeof cmdDeg === "number" ? cmdDeg * Math.PI / 180 : null;
    // Servo current + temp arrive as plain numbers from pypilot.
    const servoA = typeof pv["servo.current"] === "number" ? (pv["servo.current"] as number) : null;
    const servoT = typeof pv["servo.controller_temp"] === "number" ? (pv["servo.controller_temp"] as number) : null;
    // Rev156 (Carlos): motor coil temperature so servo-motor-temp
    // alarm has fresh data.
    const servoMT = typeof pv["servo.motor_temp"] === "number" ? (pv["servo.motor_temp"] as number) : null;
    // Rev99: pypilot exposes battery voltage as servo.voltage (V).
    const servoV = typeof pv["servo.voltage"] === "number" ? (pv["servo.voltage"] as number) : null;
    // Engaged / mode: prefer the AP provider when active, fall back to
    // raw pypilot values so the historian keeps working with
    // absorbProvider = false.
    // Rev780: the spin-off reads the pilot from the standard Signal K
    // Autopilot API paths (steering.autopilot.*, any provider).
    // Rev783 (GPT review): only the DEFAULT device's values (Signal K keeps
    // one per $source under `values`), never pypilot's, and "unknown" when
    // the pilot does not say whether it is engaged.
    const skAp = (leaf: string): unknown => {
      try {
        const def = (app.getSelfPath("steering.autopilot.defaultPilot") as any)?.value;
        if (typeof def !== "string" || !def || /pypilot/i.test(def)) return undefined;
        const n: any = app.getSelfPath(`steering.autopilot.${leaf}`);
        if (!n || typeof n !== "object") return undefined;
        if (n.values && typeof n.values === "object" && n.values[def]) return n.values[def].value;
        return n.$source === def ? n.value : undefined;
      } catch { return undefined; }
    };
    const skEngaged = PRODUCT === "generic" ? skAp("engaged") : undefined;
    const engagedKnown = PRODUCT === "generic" ? typeof skEngaged === "boolean" : true;
    const engaged = PRODUCT === "generic"
      ? (skEngaged === true)
      : apProvider
      ? !!apProvider.data.engaged
      : (pv["ap.enabled"] === true || pv["ap.enabled"] === 1);
    const mode = PRODUCT === "generic"
      ? (typeof skAp("mode") === "string" ? skAp("mode") as string : null)
      : apProvider
      ? (apProvider.data.mode || null)
      : (typeof pv["ap.mode"] === "string" ? pv["ap.mode"] as string : null);
    return {
      ts: Date.now(),
      headingCmd:    PRODUCT === "generic" ? (() => { const v = skAp("target"); return typeof v === "number" && isFinite(v) ? v : null; })() : headingCmdRad,
      headingActual: skNum("navigation.headingMagnetic"),
      rudder:        skNum("steering.rudderAngle"),
      servoCurrent:  servoA,
      servoTemp:     servoT,
      servoMotorTemp: servoMT,
      servoVoltage:  servoV,
      awa:           skNum("environment.wind.angleApparent"),
      aws:           skNum("environment.wind.speedApparent"),
      // Rev280 (audit T04): TWA used by the KPI error computation in
      // true-wind mode. Fall back to angleTrueWater / angleTrueGround
      // if the canonical `angleTrue` is not published.
      twa:           skNum("environment.wind.angleTrue")
                     ?? skNum("environment.wind.angleTrueWater")
                     ?? skNum("environment.wind.angleTrueGround"),
      // Rev146 (Carlos): signalk-derived-data does not emit
      // environment.wind.speedTrue - it publishes speedOverGround
      // instead. Try the canonical path first (some setups still
      // populate it via NMEA MWD) and fall back to the derived one.
      tws:           skNum("environment.wind.speedTrue") ?? skNum("environment.wind.speedOverGround"),
      sog:           skNum("navigation.speedOverGround"),
      polarSpeed:    skNum("performance.polarSpeed"),
      stw:           skNum("navigation.speedThroughWater"),
      vmg:           skNum("performance.velocityMadeGood"),
      heel:          skAttitudeField("roll"),
      pitch:         skAttitudeField("pitch"),
      engaged,
      ...(engagedKnown ? {} : { engagedKnown: false }),
      // Rev792: the spin-off's mode reference (see historian.ts).
      ...(PRODUCT === "generic" ? { modeRef: genericModeRef(mode) } : {}),
      mode,
    };
  }

  // Rev322 (Carlos, 2026-09-27): snapshot pypilot + SK state for the
  // maneuver trace log. Cheaper than collectSample() â€” no historian
  // aggregations, no derivations. Read once, fill the flat object,
  // return. Called on every trace event pre + 300 ms later.
  function _captureManeuverContext(): ManeuverContext {
    const pv = (client && client.connected) ? client.getValues() : {};
    const skNum = (p: string): number | null => {
      try {
        const v = app.getSelfPath(p + ".value");
        return typeof v === "number" && !isNaN(v) ? v : null;
      } catch { return null; }
    };
    const cmdDeg = pv["ap.heading_command"];
    const headingCmdRad = typeof cmdDeg === "number" ? cmdDeg * Math.PI / 180 : null;
    const engaged = apProvider
      ? !!apProvider.data.engaged
      : (pv["ap.enabled"] === true || pv["ap.enabled"] === 1
          ? true
          : (pv["ap.enabled"] === false || pv["ap.enabled"] === 0 ? false : null));
    const mode = apProvider
      ? (apProvider.data.mode || null)
      : (typeof pv["ap.mode"] === "string" ? pv["ap.mode"] as string : null);
    const target = apProvider && apProvider.data.target != null
      ? apProvider.data.target
      : headingCmdRad;
    const tackState = typeof pv["ap.tack.state"] === "string"
      ? pv["ap.tack.state"] as string : null;
    const tackDirection = typeof pv["ap.tack.direction"] === "string"
      ? pv["ap.tack.direction"] as string : null;
    return {
      ts: Date.now(),
      mode,
      target,
      heading: skNum("navigation.headingMagnetic"),
      awa: skNum("environment.wind.angleApparent"),
      twa: skNum("environment.wind.angleTrue")
        ?? skNum("environment.wind.angleTrueWater")
        ?? skNum("environment.wind.angleTrueGround"),
      engaged,
      tackState,
      tackDirection,
      servoCur: typeof pv["servo.current"] === "number" ? (pv["servo.current"] as number) : null,
    };
  }

  // Rev100: evaluate the alarm engine on this tick and publish SK
  // notifications for any rule whose state changed. Notifications
  // follow the canonical SK format under notifications.autopilot.<id>
  // with state / method / message so any downstream SK client honours
  // them out of the box.
  // Rev299: apply the per-rule enable list to the AlarmEngine.
  // undefined = legacy â†’ every rule keeps its defaultEnabled (=true
  // for pre-Rev299 installs, so Tunatunes carries on unchanged).
  // Array = user-selected â†’ only listed ids are enabled, everything
  // else is silenced. Empty array = fresh install = ALL silent.
  // Rev299 (I2): watch pypilot values that describe the tack state
  // machine so we can trigger the catch-up module on completion.
  // Pypilot exposes:
  //   - ap.tack.state:     "none" | "begin" | "waiting" | "tacking"
  //   - ap.tack.direction: "port" | "starboard"
  // A tack is "just complete" when state transitions FROM "tacking"
  // (or "waiting") TO "none" while the pilot is still engaged. That
  // is the moment the sails need a few seconds to re-fill.
  function observeTackTransition(name: string, value: unknown): void {
    if (!tackCatchup) return;
    if (name === "ap.tack.direction" && typeof value === "string") {
      // Pypilot spells starboard out; we keep our internal "stbd".
      _tackDirection = value === "starboard" ? "stbd"
                     : value === "port" ? "port"
                     : _tackDirection;
      return;
    }
    if (name !== "ap.tack.state" || typeof value !== "string") return;
    const prev = _tackStatePrev;
    _tackStatePrev = value;
    if (prev == null) return; // seed only, do not fire on the first read
    const wasTacking = prev === "tacking" || prev === "waiting";
    const nowIdle = value === "none";
    if (wasTacking && nowIdle && _tackDirection != null) {
      tackCatchup.onTackComplete(_tackDirection, Date.now());
    }
  }

  function applyAlarmsEnabled(list: string[] | undefined): void {
    if (!alarms) return;
    if (list === undefined) return; // legacy: leave defaults alone
    // Rev658: rules added after the list was saved keep their default.
    for (const [id, on] of resolveEnabled(alarms.ruleDefaults(), list, props.alarmsKnown)) alarms.setEnabled(id, on);
  }

  // Rev748: target-change grace for heading deviation, and light wind.
  const _courseWatch = new CourseChangeWatch();
  let _lightWindSwitch: { atMs: number; hdgDeg: number } | null = null;
  let _lightWindBusy = false;
  /** 30 s mean of the wind the current wind mode steers by (kn), null
   *  outside wind modes or with under 10 readings. */
  function _lightWindKn(mode: string | null): number | null {
    const m = (mode || "").toLowerCase();
    if (!historian || !m.includes("wind")) return null;
    const key = m.includes("true") ? "tws" : "aws";
    let n = 0, sum = 0;
    for (const s of historian.slice(30_000, [key])) {
      const v = (s as any)[key];
      if (typeof v === "number" && Number.isFinite(v)) { n += 1; sum += v; }
    }
    return n >= 10 ? (sum / n) * 1.943844 : null;
  }
  /** Rev748: light wind with "switch to compass" chosen - compass mode on
   *  the compass heading (read before the mode change, as the route safe
   *  exit does). AUTOWIND is switched off, as picking compass by hand does. */
  async function _lightWindToCompass(): Promise<void> {
    if (_lightWindBusy || !apProvider || !props.allowWrites) return;
    if (apProvider.isVirtualTackActive()) return;
    _lightWindBusy = true;
    try {
      const hRad = apProvider.readHeadingRad();
      if (hRad === null) return;
      if (props.autowindEnabled) _autowindSetEnabled(false, "light wind: compass");
      // Rev812 (Gemini #13): the same checked compass transaction.
      await apProvider.holdCompass(0, "light wind");
      const deg = ((hRad * 180 / Math.PI) % 360 + 360) % 360;
      _lightWindSwitch = { atMs: Date.now(), hdgDeg: deg };
      // eslint-disable-next-line no-console
      console.log(`[light-wind] switched to compass at ${deg.toFixed(0)} deg`);
      _bbTrigger("alarm", `light-wind: switched to compass at ${deg.toFixed(0)} deg`);
    } catch (e: any) {
      app.debug?.(`[light-wind] compass switch: ${e?.message || e}`);
    } finally { _lightWindBusy = false; }
  }

  // Rev766: profile last chosen by hand in each mode, this outing only.
  const _modeProfileLast: Record<string, string> = {};

  function evaluateAndPublishAlarms(sample: Sample): void {
    if (!alarms) return;
    // Rev742: pypilot is stopped on purpose (card copy): nothing to alarm about.
    if (_maintActive()) return;
    // Rev258 (Carlos): use `client.healthy` (pong-aware) instead of
    // `client.connected` so alarms see the peer as down as soon as
    // pings stop returning, not 5-10 s later when TCP heartbeat gives
    // up. Also seed `disconnectedSinceMs` from that stricter check so
    // pypilot-disconnected sustain does not wait for the socket-io
    // disconnect event.
    const isHealthy = !!(client && client.healthy);
    if (isHealthy && sample && sample.engaged) lastEngagedMs = Date.now();
    if (!isHealthy && disconnectedSinceMs == null) {
      disconnectedSinceMs = Date.now();
    } else if (isHealthy && disconnectedSinceMs != null) {
      disconnectedSinceMs = null;
    }
    const ctx = {
      pypilotAccessPending: _pypilotAccessPending(),
      sample,
      kpis: kpis ? kpis.snapshot() : null,
      quality: sensorQuality ? sensorQuality.snapshot() : null,
      servoHealth: servoHealth ? servoHealth.snapshot() : null,
      connected: isHealthy,
      disconnectedSinceMs,
      lastEngagedMs,
      nowMs: Date.now(),
      // Rev290 (E2/E3): pass per-install threshold overrides so the
      // rules read from props instead of the module-level RULE_*
      // constants. Fields left undefined fall back to defaults.
      thresholds: {
        lowVoltageV:     props.alarmLowVoltageV,
        servoTempC:      props.alarmServoTempC,
        servoMotorTempC: props.alarmServoMotorTempC,
        attitudeHeelDeg: props.alarmAttitudeHeelDeg,
        attitudePitchDeg: props.alarmAttitudePitchDeg,
      },
      // Rev311 (Carlos sea trial 2026-09-25): flag para las reglas
      // de heading-error / drift / unable-to-steer. Durante una
      // virada nativa de pypilot (ap.tack.state != "none") el error
      // instantÃ¡neo es enorme por diseÃ±o; silenciamos esas alarmas.
      // `_tackStatePrev` lo mantiene observeTackTransition() al dÃ­a en
      // el mismo callback de client.on("value"), asÃ­ que siempre
      // refleja el Ãºltimo valor conocido de pypilot.
      maneuverInProgress: !!(_tackStatePrev && _tackStatePrev !== "none"),
      // Rev323 (Carlos, 2026-09-27): flag pseudo-modo del visor.
      maneuverPseudoActive: _pseudoActive(),
      // Rev508: stuck pilot / recovery / external disengage.
      steer: steerWatch.snapshot(),
      // Rev748.
      courseChangeSettling: _courseWatch.update(Date.now(), sample.headingCmd, sample.mode, errorRad(sample), !!sample.engaged),
      lightWind: {
        kn: _lightWindKn(sample.mode),
        thresholdKn: props.lightWindKn ?? LIGHT_WIND_DEFAULT_KN,
        switchedAtMs: _lightWindSwitch?.atMs ?? null,
        switchedHdgDeg: _lightWindSwitch?.hdgDeg ?? null,
      },
    };
    const changed = alarms.tick(ctx);
    // Rev748: the light-wind alarm just fired in a wind mode and the sailor
    // chose "switch to compass".
    if (changed.includes("light-wind") && props.lightWindAction === "compass") {
      const st = alarms.ruleState("light-wind");
      const inWind = (sample.mode || "").toLowerCase().includes("wind");
      if (st && st.active && st.activeSinceMs === ctx.nowMs && inWind && sample.engaged) void _lightWindToCompass();
    }
    // Rev525: every alarm that becomes active opens a black-box incident.
    // Only with the AP engaged: alarms in port would fill it.
    if (sample.engaged) {
      for (const id of changed) {
        const st = alarms.ruleState(id);
        // Self-audit Rev541: only the moment it FIRES. `changed` also carries
        // message refreshes (every second for "pypilot disconnected since
        // N s", which kept one incident open for ever) and ack / mute /
        // severity republishes.
        if (st && st.active && st.activeSinceMs === ctx.nowMs) _bbTrigger("alarm", `${id}: ${st.message || st.label}`);
      }
    }
    // Rev283: feed the servo error log AFTER the tick so its snapshot
    // reflects the just-evaluated state. Runs unconditionally (cheap)
    // - the log itself decides whether the transition is worth
    // recording.
    if (servoErrorLog) {
      try { servoErrorLog.observeAlarms(alarms.snapshot()); } catch { /* silent */ }
    }
    if (changed.length === 0) return;
    const nowIso = new Date().toISOString();
    const values: { path: string; value: unknown }[] = [];
    for (const id of changed) {
      const s = alarms.ruleState(id);
      if (!s) continue;
      const path = `notifications.autopilot.${id}`;
      if (s.active) {
        const skState = AlarmEngine.skState(s.severity);
        // Ack silences the sound method but keeps the visual banner.
        const method = s.ackedAtMs != null ? ["visual"] : ["visual", "sound"];
        values.push({
          path,
          value: { state: skState, method, message: s.message },
        });
      } else {
        values.push({
          path,
          value: { state: "normal", method: [], message: s.message || "" },
        });
      }
    }
    if (values.length === 0) return;
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, values }],
      });
    } catch (e: any) {
      app.debug(`[alarms] publish failed: ${e?.message || e}`);
    }
  }

  // Rev99: publish the servo health snapshot as SK paths under
  // steering.autopilot.pypilot.servo.health.*. Meta emitted once on
  // first publish. Emitted on the same 1 Hz cadence as the KPI paths so
  // downstream SK widgets update in sync.
  const SERVO_HEALTH_META: Record<string, { units?: string; description: string }> = {
    "steering.autopilot.pypilot.servo.health.status":         {              description: "Servo health verdict: idle / learning / good / elevated / high." },
    "steering.autopilot.pypilot.servo.health.baselineA":      { units: "A",  description: "Learned baseline servo current (mean of the first ~5-10 min of active navigation)." },
    "steering.autopilot.pypilot.servo.health.recentAvgA":     { units: "A",  description: "Rolling 30 s average of servo current while active." },
    "steering.autopilot.pypilot.servo.health.deviationRatio": { units: "ratio", description: "recentAvgA / baselineA. >=1.20 elevated, >=1.65 high (possible hard rudder, drag, clutch)." },
    "steering.autopilot.pypilot.servo.health.peakA":          { units: "A",  description: "Peak servo current in the last 30 s." },
    "steering.autopilot.pypilot.servo.health.learnedFrac":    { units: "ratio", description: "Baseline learn progress 0..1 (samples so far / target)." },
  };
  function publishServoHealthPaths(): void {
    if (!servoHealth) return;
    const snap: ServoHealthSnapshot = servoHealth.snapshot();
    const values = [
      { path: "steering.autopilot.pypilot.servo.health.status",         value: snap.status },
      { path: "steering.autopilot.pypilot.servo.health.baselineA",      value: snap.baselineA },
      { path: "steering.autopilot.pypilot.servo.health.recentAvgA",     value: snap.recentAvgA },
      { path: "steering.autopilot.pypilot.servo.health.deviationRatio", value: snap.deviationRatio },
      { path: "steering.autopilot.pypilot.servo.health.peakA",          value: snap.peakA },
      { path: "steering.autopilot.pypilot.servo.health.learnedFrac",    value: snap.samplesTargetForLearn > 0 ? snap.samplesLearned / snap.samplesTargetForLearn : null },
    ];
    const nowIso = new Date().toISOString();
    try {
      if (!servoHealthMetaSent) {
        const metaList = Object.entries(SERVO_HEALTH_META).map(([path, m]) => ({ path, value: m }));
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, meta: metaList }],
        });
        servoHealthMetaSent = true;
      }
      publishDiagValues(values, nowIso);
    } catch (e: any) {
      app.debug(`[servo-health] publish failed: ${e?.message || e}`);
    }
  }

  // Rev97: feed every watched path into the SensorQualityMonitor. Uses
  // app.getSelfPath(path) WITHOUT the ".value" suffix so we get the
  // full SK entry (value + timestamp + source) - the monitor needs the
  // timestamp to dedupe repeated observations of the same underlying
  // sample and to grade jitter honestly.
  function feedSensorQuality(): void {
    if (!sensorQuality) return;
    const now = Date.now();
    // Rev148 (Carlos): feed the primary path AND every alternative the
    // threshold advertises so the monitor can pick the freshest source
    // for that metric (TWS, TWA, ...) instead of failing on the
    // canonical path that most SK setups don't publish.
    for (const [path, thr] of Object.entries(DEFAULT_QUALITY_WATCH)) {
      try {
        const entry = app.getSelfPath(path);
        if (entry) sensorQuality.observe(path, entry, now);
      } catch { /* silent - a missing path stays "missing" naturally */ }
      if (thr.alternatives) {
        for (const alt of thr.alternatives) {
          try {
            const entry = app.getSelfPath(alt);
            if (entry) sensorQuality.observe(alt, entry, now);
          } catch { /* silent */ }
        }
      }
    }
  }

  // Rev95: publish the current KPI snapshot as Signal K paths under
  // steering.autopilot.pypilot.stats.*. Called once per second by the
  // kpiPublishTimer while the plugin is running - any downstream SK
  // client can bind a widget to any of these paths and see the same
  // aggregates the Trip Stats card in the webapp will render.
  //
  // Meta is sent once on the FIRST publish (units + description) so the
  // SK bus never sees duplicates on subsequent ticks.
  const KPI_META: Record<string, { units?: string; description: string }> = {
    "steering.autopilot.pypilot.stats.session.startedTs":       { units: "ms",  description: "Session start timestamp (Unix ms)." },
    "steering.autopilot.pypilot.stats.session.engagedSec":      { units: "s",   description: "Seconds the AP has been engaged this session." },
    "steering.autopilot.pypilot.stats.session.distanceNm":      { units: "nm",  description: "Distance travelled while engaged (nautical miles)." },
    "steering.autopilot.pypilot.stats.session.tacks":           {               description: "Tacks detected this session (AWA sign flip through the bow)." },
    "steering.autopilot.pypilot.stats.session.gybes":           {               description: "Gybes detected this session (AWA sign flip through the stern)." },
    "steering.autopilot.pypilot.stats.session.servoRuntimeSec": { units: "s",   description: "Seconds the servo drew more than the 'on' current threshold." },
    "steering.autopilot.pypilot.stats.session.energyAh":        { units: "Ah",  description: "Amp-hours consumed by the servo this session." },
    "steering.autopilot.pypilot.stats.session.maxServoA":       { units: "A",   description: "Peak servo current seen this session." },
    "steering.autopilot.pypilot.stats.error.meanRad":           { units: "rad", description: "Signed mean heading error over the last 60 s (engaged samples only)." },
    "steering.autopilot.pypilot.stats.error.rmsRad":            { units: "rad", description: "RMS heading error over the last 60 s (engaged samples only)." },
    "steering.autopilot.pypilot.stats.error.p95Rad":            { units: "rad", description: "95th percentile of |error| over the last 60 s (engaged samples only)." },
    "steering.autopilot.pypilot.stats.servo.dutyPct":           { units: "ratio", description: "Fraction of last-60-s samples with servo drawing above threshold (0..1)." },
    // Rev157 (Carlos): derived KPI - energy per distance. Useful as an
    // efficiency indicator on multi-hour passages. Null until session
    // has some distance under its belt (avoids divide-by-zero and
    // spurious huge values on first sample).
    "steering.autopilot.pypilot.stats.session.consumptionAhPerNm": { units: "Ah/nm", description: "Session amp-hour consumption divided by distance travelled (null until distance > 0.1 nm)." },
  };
  function publishKpiPaths(): void {
    if (!kpis) return;
    const snap: KPISnapshot = kpis.snapshot();
    const values: { path: string; value: unknown }[] = [
      { path: "steering.autopilot.pypilot.stats.session.startedTs",       value: snap.session.startedTs },
      { path: "steering.autopilot.pypilot.stats.session.engagedSec",      value: snap.session.engagedSec },
      { path: "steering.autopilot.pypilot.stats.session.distanceNm",      value: snap.session.distanceNm },
      { path: "steering.autopilot.pypilot.stats.session.tacks",           value: snap.session.tacks },
      { path: "steering.autopilot.pypilot.stats.session.gybes",           value: snap.session.gybes },
      { path: "steering.autopilot.pypilot.stats.session.servoRuntimeSec", value: snap.session.servoRuntimeSec },
      { path: "steering.autopilot.pypilot.stats.session.energyAh",        value: snap.session.energyAh },
      { path: "steering.autopilot.pypilot.stats.session.maxServoA",       value: snap.session.maxServoA },
      { path: "steering.autopilot.pypilot.stats.error.meanRad",           value: snap.window1m.meanErrorRad },
      { path: "steering.autopilot.pypilot.stats.error.rmsRad",            value: snap.window1m.rmsErrorRad },
      { path: "steering.autopilot.pypilot.stats.error.p95Rad",            value: snap.window1m.p95ErrorRad },
      { path: "steering.autopilot.pypilot.stats.servo.dutyPct",           value: snap.window1m.servoDutyPct },
      // Rev157: derived KPI. Cheap: two fields we already publish.
      {
        path: "steering.autopilot.pypilot.stats.session.consumptionAhPerNm",
        value: snap.session.distanceNm > 0.1 ? snap.session.energyAh / snap.session.distanceNm : null,
      },
    ];
    const nowIso = new Date().toISOString();
    try {
      if (!kpiMetaSent) {
        const metaList = Object.entries(KPI_META).map(([path, m]) => ({ path, value: m }));
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: nowIso,
            meta: metaList,
          }],
        });
        kpiMetaSent = true;
      }
      publishDiagValues(values, nowIso);
    } catch (e: any) {
      app.debug(`[kpis] publish failed: ${e?.message || e}`);
    }
  }

  // Rev554: send through diagFilter - only changed values (or due
  // heartbeats) reach the SK bus; nothing at all when none changed.
  function publishDiagValues(values: PathValue[], nowIso: string): void {
    const changed = diagFilter.filter(values, Date.now());
    if (changed.length === 0) return;
    app.handleMessage(PLUGIN_ID, {
      context: "vessels." + app.selfId,
      updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, values: changed }],
    });
  }

  // Rev286 (B2): drive the profile advisor from the sampler tick.
  // Publishes a SK notification only on state transitions to avoid
  // flooding â€” the same idempotency the AlarmEngine uses.
  function tickProfileAdvisor(nowMs: number): void {
    if (!profileAdvisor || !kpis || !props.profileAdvisorEnabled) return;
    const snap = kpis.snapshot();
    const ev: AdvisoryEvent | null = profileAdvisor.onTick(nowMs, {
      rmsErrorRad:   snap.window1m.rmsErrorRad,
      servoDutyPct:  snap.window1m.servoDutyPct,
      engagedSamples: snap.window1m.engagedSamples,
    });
    if (ev) {
      publishProfileAdvisorNotification(ev);
    } else {
      // No new event â€” but if we previously published an advisory and
      // the cooldown has expired, revert the notification to normal so
      // downstream SK clients stop showing the banner.
      const st = profileAdvisor.status(nowMs);
      if (_profileAdvisorLastPubKind && _profileAdvisorLastPubKind !== "normal" && st.cooldownRemainingMs === 0) {
        publishProfileAdvisorNormal();
      }
    }
  }

  function publishProfileAdvisorNotification(ev: AdvisoryEvent): void {
    if (_profileAdvisorLastPubKind === ev.kind) return;
    _profileAdvisorLastPubKind = ev.kind;
    const nowIso = new Date().toISOString();
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: nowIso,
          values: [{
            path: "notifications.autopilot.pypilot.profileAdvisor",
            value: {
              state: "alert",
              method: ["visual"],
              message: ev.message,
              messageKey: ev.messageKey,
              messageArgs: ev.messageArgs,
              metric: ev.metric,
              kind: ev.kind,
            },
          }],
        }],
      });
    } catch (e: any) {
      app.debug?.(`[advisor] publish failed: ${e?.message || e}`);
    }
  }

  function publishProfileAdvisorNormal(): void {
    if (_profileAdvisorLastPubKind === "normal") return;
    _profileAdvisorLastPubKind = "normal";
    const nowIso = new Date().toISOString();
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: nowIso,
          values: [{
            path: "notifications.autopilot.pypilot.profileAdvisor",
            value: { state: "normal", method: [], message: "" },
          }],
        }],
      });
    } catch { /* silent */ }
    _profileAdvisorMetaSent = _profileAdvisorMetaSent; // keep flag warm
  }

  // Rev282: publish Roll FF diagnostic paths so KIP / freeboard widgets
  // can watch the term without polling the /roll-ff/status endpoint.
  // gain=0 (off) still publishes as 0 so the path is discoverable.
  let rollFfMetaSent = false;
  function publishRollFfPaths(): void {
    if (!rollFf) return;
    const st = rollFf.getState();
    const o = rollFf.getOptions();
    const values = [
      { path: "steering.autopilot.pypilot.tuning.rollFf.gain",         value: o.gain },
      { path: "steering.autopilot.pypilot.tuning.rollFf.tauSec",       value: o.tauSec },
      { path: "steering.autopilot.pypilot.tuning.rollFf.twaGateDeg",   value: o.twaGateDeg },
      { path: "steering.autopilot.pypilot.tuning.rollFf.rollHpRad",    value: st.rollHpRad },
      { path: "steering.autopilot.pypilot.tuning.rollFf.deltaRad",     value: _lastRollFfDeltaRad },
      { path: "steering.autopilot.pypilot.tuning.rollFf.appliedToAp",  value: false },
    ];
    const nowIso = new Date().toISOString();
    try {
      if (!rollFfMetaSent) {
        const meta = [
          { path: "steering.autopilot.pypilot.tuning.rollFf.gain",       value: { description: "Roll FF gain (unitless, output = -gain*rollHp). 0 = off." } },
          { path: "steering.autopilot.pypilot.tuning.rollFf.rollHpRad",  value: { units: "rad", description: "High-pass filtered roll (dynamic component only)." } },
          { path: "steering.autopilot.pypilot.tuning.rollFf.deltaRad",   value: { units: "rad", description: "Feed-forward heading delta this tick. Computed even when disabled â€” but only non-zero when gain>0, AP engaged, and |TWA| above the gate." } },
          { path: "steering.autopilot.pypilot.tuning.rollFf.appliedToAp",value: { description: "False until a later Rev flips the enable switch after sea trial." } },
        ];
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, meta }],
        });
        rollFfMetaSent = true;
      }
      publishDiagValues(values, nowIso);
    } catch (e: any) {
      app.debug(`[roll-ff] publish failed: ${e?.message || e}`);
    }
  }

  // Rev298 (H4) â†’ Rev300: publish the leeway estimate on our own
  // namespace instead of the canonical `performance.leeway`. Two
  // reasons: (1) signalk-derived-data already publishes on that
  // canonical path with a different formula and the sailor was
  // seeing a stale 0 from that source instead of our estimate;
  // (2) our value is a plugin-specific derivation, so keeping it
  // under `steering.autopilot.pypilot.derived.*` makes provenance
  // obvious in KIP / Data Browser.
  let leewayMetaSent = false;
  const LEEWAY_PATH = "steering.autopilot.pypilot.derived.leewayRad";
  function publishLeewayDelta(leewayRad: number, tsMs: number): void {
    const nowIso = new Date(tsMs).toISOString();
    try {
      if (!leewayMetaSent) {
        const meta = [
          { path: LEEWAY_PATH, value: {
            units: "rad",
            description: "Estimated leeway (side-slip) angle from the plugin's own estimator. Formula: drift_deg = adj * heel_deg / bsp_kn^2 with adj set by the sailor (Setup â†’ Smart Pilot â†’ Sensor helpers). Positive = drifting to port. Published only when leewayAdjustment > 0. Kept off the canonical performance.leeway path so it does not overwrite signalk-derived-data.",
          }},
        ];
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, meta }],
        });
        leewayMetaSent = true;
      }
      publishDiagValues([{ path: LEEWAY_PATH, value: leewayRad }], nowIso);
    } catch (e: any) {
      app.debug?.(`[leeway] publish failed: ${e?.message || e}`);
    }
  }

  // Rev299 (I2): publish the current tack catch-up delta as a
  // diagnostic path so downstream SK clients can watch the decay.
  // NOT applied to the pilot yet â€” the sea trial gates that switch.
  let tackCatchupMetaSent = false;
  function publishTackCatchupPaths(): void {
    if (!tackCatchup) return;
    const o = tackCatchup.getOptions();
    const values = [
      { path: "steering.autopilot.pypilot.tuning.tackCatchup.offsetDeg", value: o.offsetDeg },
      { path: "steering.autopilot.pypilot.tuning.tackCatchup.tauSec",    value: o.tauSec },
      { path: "steering.autopilot.pypilot.tuning.tackCatchup.deltaRad",  value: _lastTackCatchupRad },
      { path: "steering.autopilot.pypilot.tuning.tackCatchup.active",    value: tackCatchup.isActive() },
      { path: "steering.autopilot.pypilot.tuning.tackCatchup.appliedToAp", value: false },
    ];
    const nowIso = new Date().toISOString();
    try {
      if (!tackCatchupMetaSent) {
        const meta = [
          { path: "steering.autopilot.pypilot.tuning.tackCatchup.offsetDeg", value: { units: "deg", description: "Peak catch-up offset applied at tack completion. 0 = module inert." } },
          { path: "steering.autopilot.pypilot.tuning.tackCatchup.tauSec",    value: { units: "s",   description: "Exponential decay time constant of the catch-up offset." } },
          { path: "steering.autopilot.pypilot.tuning.tackCatchup.deltaRad",  value: { units: "rad", description: "Current catch-up delta this tick. Signed: >0 = bear off to stbd, <0 = bear off to port." } },
          { path: "steering.autopilot.pypilot.tuning.tackCatchup.active",    value: { description: "True while a decay is in progress." } },
          { path: "steering.autopilot.pypilot.tuning.tackCatchup.appliedToAp", value: { description: "False until a later Rev flips the enable switch after sea trial." } },
        ];
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{ $source: SOURCE_LABEL, timestamp: nowIso, meta }],
        });
        tackCatchupMetaSent = true;
      }
      publishDiagValues(values, nowIso);
    } catch (e: any) {
      app.debug?.(`[tack-catchup] publish failed: ${e?.message || e}`);
    }
  }

  // Rev93: parse `?window=30s` / `?window=2m` / `?window=10m` (or plain
  // `?window=90000` ms) into a millisecond value. Anything unparseable
  // falls back to 30 s so a malformed query never returns everything.
  function parseWindowMs(raw: unknown): number {
    if (typeof raw === "number" && isFinite(raw) && raw > 0) return raw;
    if (typeof raw !== "string") return 30_000;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return 30_000;
    const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|min|h)?$/.exec(trimmed);
    if (!m) return 30_000;
    const n = parseFloat(m[1]);
    if (!isFinite(n) || n <= 0) return 30_000;
    const unit = (m[2] || "s").toLowerCase();
    const mul = unit === "ms" ? 1 : (unit === "m" || unit === "min") ? 60_000 : unit === "h" ? 3_600_000 : 1000;
    // Cap to the historian capacity so a huge window does not blow up
    // the JSON payload; historian.slice will trim naturally too.
    return Math.min(n * mul, 120 * 60_000);   // Rev748: 2 h (the 10 s history)
  }

  // Rev93: parse `?paths=headingCmd,rudder,servoCurrent` into a typed
  // list. Unknown names are silently dropped so a client asking for a
  // path that does not exist just gets an empty column, no 400.
  const VALID_SAMPLE_PATHS: ReadonlySet<SamplePath> = new Set<SamplePath>([
    "headingCmd", "headingActual", "rudder", "servoCurrent", "servoTemp",
    "servoVoltage", "awa", "aws", "twa", "tws", "sog", "polarSpeed", "stw", "vmg", "heel", "engaged", "mode",
  ]);
  function parseSamplePaths(raw: unknown): SamplePath[] | undefined {
    if (typeof raw !== "string" || !raw.trim()) return undefined;
    const wanted = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const out: SamplePath[] = [];
    for (const w of wanted) {
      if (VALID_SAMPLE_PATHS.has(w as SamplePath)) out.push(w as SamplePath);
    }
    return out.length > 0 ? out : undefined;
  }

  // Rev140 (Carlos): watch policy revamp per Sean D'Epagnier's advice.
  // Instead of subscribing every RangeSetting in the catalog at 1 Hz
  // (which put ~170 permanent watches on pypilot_web), we now keep a
  // MINIMAL permanent set + accept "focus" requests from the visor.
  // The visor bumps a small set of keys to 1-2 Hz only while a tab
  // that shows them is open, and lets the TTL expire when the tab
  // is left. Everything else stays either unwatched or at WATCH_LOW.
  // Rev251 (audit fix 10): each focus entry is now scoped by the
  // requesting client's owner id. Previously the map was flat and
  // /watch/release without keys wiped every visor's subscriptions
  // (tab switch on device A could deafen device B). Structure:
  //   Map<pypilot key, Map<owner id, { period, expireTs }>>
  // At apply time the smallest period across owners wins.
  const _focusWatches = new Map<string, Map<string, { period: number; expireTs: number }>>();
  let _lastAppliedWatches: Record<string, number> = {};
  function _corePeriodFor(name: string, catalog: PypilotCatalog): number | null {
    // Highest-priority state paths - drive the AP status indicator
    // and the SK autopilot API bridge.
    if (name === "ap.enabled") return WATCH_HIGH;
    if (name === "ap.mode") return WATCH_HIGH;
    // Rev863: every change, not every 0.5 s - a remote press in NAV lasts
    // less than a second before the route's APB puts the heading back
    // (nav-remote-nudge). In NAV that is ~1 change a second; in the other
    // modes it only changes when someone gives an order.
    if (name === "ap.heading_command") return 0;
    if (name === "servo.engaged") return WATCH_HIGH;
    // Rev695: pypilot's own heading, slowly - lets the autopilot check tell
    // "the IMU is silent" from "pypilot cannot write to Signal K" (#6).
    // Rev812 (safety audit 2026-11-28): 1 Hz - the engage anchors to it when
    // it is under 3 s old (pypilot's own web client does the same).
    if (name === "ap.heading") return WATCH_MED;
    // Rev727: pypilot's version and its Signal K client id, for Info and the
    // diagnostic report (they change only when pypilot is updated or asks
    // Signal K for access again).
    if (name === "ap.version" || name === "signalk.uid") return WATCH_LOW;
    // Rev809 (sea trial 2026-11-28, SAFETY): the compass is always watched
    // (1 Hz), so tacks, gybes and the NAV / route exits plan from a fresh
    // heading. It used to arrive only while the IMU fallback was on and
    // the cache kept a heading hours old.
    if (name === "imu.heading_lowpass") return imuFallbackActive ? WATCH_HIGH : WATCH_MED;
    // Rev696: the IMU readings the heading fallback publishes, only while on.
    if (imuFallbackActive && IMU_FALLBACK_KEYS.includes(name)) return WATCH_HIGH;
    // Rev191 (Carlos): tack.* paths MUST be watched core. Without a
    // subscribe pypilot never emits them, so the visor never sees the
    // "port|starboard|none" state machine after POST /tack/{dir}. The
    // countdown then hangs at "0 deg" because state.target and heading
    // are still identical - pypilot did (or did not) execute but we
    // have no way to tell. tack.state/direction at 1 Hz is enough for
    // renderTackButton to react; tack.delay/angle are near-static so
    // WATCH_LOW is plenty (visor reads them once via _tackFetchDelaySec).
    if (name === "ap.tack.state" || name === "ap.tack.direction") return WATCH_HIGH;
    if (name === "ap.tack.delay" || name === "ap.tack.angle") return WATCH_LOW;
    // Mid-priority telemetry watched permanently so alarms/servo-health
    // KPIs never see a gap - kept at 1 Hz so the load is modest.
    if (
      name === "servo.voltage" || name === "servo.current" ||
      name === "servo.controller_temp" || name === "servo.motor_temp" ||
      name === "servo.amp_hours"
    ) return WATCH_MED;
    if (name === "imu.warning" || name === "imu.error") return WATCH_MED;
    // Rev570: navigation database - yaw rate and what each pypilot term
    // adds to the servo command, sampled once a second (pypilot computes
    // them at the IMU rate anyway; 1 Hz costs the TinyPilot nothing
    // measurable, see docs/_audit_pypilot_gains_0.56_2026-10-30.md).
    // Rev865: close-hauled helpers need the vane and the IMU rates at 5 Hz,
    // but only while engaged in a wind mode (else the usual rates).
    if (_closeHauledWatchOn() && CLOSE_HAULED_KEYS.includes(name)) return CLOSE_HAULED_WATCH_S;
    // Rev875: during a virtual tack, the turn trace at 5 Hz.
    if (_vtTraceOn() && (VT_TRACE_KEYS.includes(name) || VT_TRACE_GAIN_RE.test(name))) return CLOSE_HAULED_WATCH_S;
    if (name === "imu.headingrate") return WATCH_MED;
    // Rev573 (audit 3.8.0 #A): the gains themselves, always. They were
    // only watched while the visor's Tune tab was on screen, so the
    // plugin kept stale values the rest of the time: the boost-D gust
    // strategy then wrote 1.2 x the PREVIOUS profile's D into the active
    // profile (and "restored" that stale D afterwards); the Doctor,
    // session changes, nav-db and shadow mode saw old gains. pypilot only
    // sends a gain when it changes, so this costs nothing.
    if (/^ap\.pilot\.[^.]+\.(P|I|D|DD|PR|FF)$/.test(name)) return WATCH_MED;
    if (/^ap\.pilot\.[^.]+\.(P|I|D|DD|PR|FF)gain$/.test(name)) return WATCH_MED;
    // Rev508: false end stop evidence for steer-watch + session log.
    if (name === "servo.flags") return WATCH_MED;
    if (name === "servo.faults") return WATCH_LOW;
    // Rev155 (Carlos): pypilot exposes its own hardware ceilings as
    // RangeSettings (servo.max_current, .max_motor_temp,
    // .max_controller_temp). Watching them at 10 s gives the Doctor +
    // Alarms free access to "hardware limit" comparisons without
    // asking the user to type them into the plugin config. Almost
    // static so 0.1 Hz is plenty.
    if (
      name === "servo.max_current" ||
      name === "servo.max_motor_temp" ||
      name === "servo.max_controller_temp"
    ) return WATCH_LOW;
    // Rarely-changing metadata used by the visor's Info tab.
    if (name === "ap.pilot" || name === "profile" || name === "profiles" || name === "ap.modes") return WATCH_MED;
    // Everything the user has opted-in to publish (enabledPaths) but
    // is not currently focusing goes at the resting rate - 10 s is
    // enough to reflect a slow-moving telemetry change in downstream
    // SK clients without pinning pypilot_web.
    const en = props.enabledPaths || {};
    if (en[name] === true) return WATCH_LOW;
    // Anything else stays unwatched by default.
    void catalog;
    return null;
  }
  function _applyWatches(c: PilotLink, catalog: PypilotCatalog): void {
    const now = Date.now();
    const desired: Record<string, number> = {};
    // Rev251 (audit fix 10): sweep expired entries PER OWNER, and drop
    // a key entirely once every owner's entry has expired.
    for (const [name, owners] of _focusWatches.entries()) {
      for (const [ownerId, entry] of owners.entries()) {
        if (entry.expireTs <= now) owners.delete(ownerId);
      }
      if (owners.size === 0) _focusWatches.delete(name);
    }
    // Core paths applied to every catalog member. Rev141 fix: do NOT
    // skip RESERVED_PYPILOT_KEYS here - those are reserved from
    // PUBLISH (to avoid clashing with pypilot-autopilot-provider) but
    // we absolutely need to subscribe to them internally so the mode
    // selector, engage toggle and target heading stay in sync.
    for (const name of Object.keys(catalog)) {
      const p = _corePeriodFor(name, catalog);
      if (p != null) desired[name] = p;
    }
    // Focus wins over core (finer period, i.e. smaller number). With
    // multiple owners on the same key, pick the smallest requested
    // period so the strictest client is honoured.
    for (const [name, owners] of _focusWatches.entries()) {
      let minPeriod = Infinity;
      for (const e of owners.values()) {
        if (e.period < minPeriod) minPeriod = e.period;
      }
      if (!Number.isFinite(minPeriod)) continue;
      const cur = desired[name];
      if (cur == null || minPeriod < cur) desired[name] = minPeriod;
    }
    // Reconcile against last applied set: watch new/changed, unwatch dropped.
    for (const [name, period] of Object.entries(desired)) {
      if (_lastAppliedWatches[name] !== period) c.watch(name, period);
    }
    for (const name of Object.keys(_lastAppliedWatches)) {
      if (!(name in desired)) c.watch(name, false);
    }
    _lastAppliedWatches = desired;
  }
  // Timer that reruns _applyWatches so expiring focuses actually
  // relax the subscription. Runs every 5 s while the plugin is up.
  let watchSweepTimer: NodeJS.Timeout | null = null;
  function _startWatchSweep(c: PilotLink): void {
    if (watchSweepTimer) return;
    watchSweepTimer = setInterval(() => {
      try { _applyWatches(c, lastCatalog); } catch { /* silent */ }
    }, 5000);
  }
  function _stopWatchSweep(): void {
    if (watchSweepTimer) {
      try { clearInterval(watchSweepTimer); } catch {}
      watchSweepTimer = null;
    }
  }

  function setupWatches(c: PilotLink, catalog: PypilotCatalog): void {
    _lastAppliedWatches = {};
    _applyWatches(c, catalog);
    _startWatchSweep(c);
  }

  // Rev513 (audit 2026-10-19): pypilot tacking.py sets ap.tack.direction
  // to 'none' on every loop while the AP is off, and its wind log sets
  // it back to port/starboard every 0.25 s when the wind holds on one
  // side. 2026-10-18: 7551 of 7587 changes were in standby (~40/min);
  // overnight at the berth 99.9 % of the maneuver-trace lines. In standby
  // we publish 'none' once; engaged, the real value as before.
  let _tackDirPublished: unknown = undefined;
  function _publishTackDirection(raw: unknown): void {
    const pv = (client && client.connected) ? client.getValues() : {};
    const engaged = apProvider
      ? !!apProvider.data.engaged
      : (pv["ap.enabled"] === true || pv["ap.enabled"] === 1);
    const v = engaged ? raw : "none";
    if (v === undefined || v === _tackDirPublished) return;
    _tackDirPublished = v;
    publishValue("ap.tack.direction", v);
  }
  function publishValue(name: string, value: unknown): void {
    if (RESERVED_PYPILOT_KEYS.has(name)) return;
    // Rev23 policy:
    //  - Essential paths (ESSENTIAL_PYPILOT_KEYS) ALWAYS publish.
    //  - Non-essentials: if publishOnlyEssentials, require enabledPaths[name] === true.
    //  - Otherwise (legacy mode): publish unless explicitly false.
    if (!ESSENTIAL_PYPILOT_KEYS.has(name)) {
      const en = props.enabledPaths || {};
      if (props.publishOnlyEssentials) {
        if (en[name] !== true) return;
      } else {
        if (Object.prototype.hasOwnProperty.call(en, name) && en[name] === false) return;
      }
    }
    // Rev63 / 2.0.0: every pypilot key derives to steering.autopilot.pypilot.<key>
    // verbatim (Sean D'Epagnier's suggestion in #1). No conversions, no rename,
    // no hardcoded table - Signal K + downstream consumers handle units.
    const mapping = mappingFor(name, lastCatalog[name]);
    const skValue = value;
    const updateEntry: any = {
      $source: SOURCE_LABEL,
      timestamp: new Date().toISOString(),
      values: [{ path: mapping.skPath, value: skValue }],
    };
    // Attach meta INLINE on the first publish of each path. Sending it in a
    // separate delta with empty `values` upsets some third-party plugins
    // (signalk-pushover-plugin@0.0.6 crashes with 'update.values is not
    // iterable' when it iterates a values-empty update).
    if (!metaSent.has(mapping.skPath)) {
      const metaObj = buildMetaObj(mapping, lastCatalog[name]);
      if (metaObj) {
        updateEntry.meta = [{ path: mapping.skPath, value: metaObj }];
      }
      metaSent.add(mapping.skPath);
    }
    // Rev350 (Carlos, 2026-09-29): stage=publish frontier log for the
    // pilot-critical paths so we can measure how long between the
    // provider accepting a value and SK propagating the delta out.
    // Skips high-frequency non-critical values (servo current, imu, ...)
    // to keep the trace signal-to-noise high.
    if (_STAGE_PUBLISH_LOG_PATHS.has(name)) {
      try {
        maneuverTrace?.logStageEvent("publish", {
          pypilotName: name,
          skPath: mapping.skPath,
          value: skValue,
        });
      } catch { /* silent */ }
    }
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [updateEntry],
      });
      publishedSkPaths.add(mapping.skPath);
      deltaSentCount++;
    } catch (e: any) {
      app.debug(`[publish] handleMessage failed for ${mapping.skPath}: ${e?.message || e}`);
    }
  }
  // Rev350: pypilot names whose publish is worth tracing.
  const _STAGE_PUBLISH_LOG_PATHS: Set<string> = new Set([
    "ap.tack.state",
    "ap.tack.direction",
    "ap.heading_command",
    "ap.mode",
    "ap.enabled",
    "servo.engaged",
  ]);

  function publishCatalogDerived(catalog: PypilotCatalog): void {
    const items = extractCatalogDerivedPublishes(catalog);
    for (const it of items) {
      try {
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values: [{ path: it.skPath, value: it.value }],
            ...(it.displayName ? { meta: [{ path: it.skPath, value: { displayName: it.displayName } }] } : {}),
          }],
        });
        publishedSkPaths.add(it.skPath);
      } catch (e: any) {
        app.debug(`[publish] catalog-derived failed for ${it.skPath}: ${e?.message || e}`);
      }
    }
  }

  function buildMetaObj(mapping: Mapping, catalogEntry: unknown): any | null {
    const metaObj: any = {};
    if (mapping.units) metaObj.units = mapping.units;
    if (mapping.displayName) metaObj.displayName = mapping.displayName;
    if (mapping.description) metaObj.description = mapping.description;
    if (catalogEntry && typeof (catalogEntry as any).min === "number") {
      // Reserved for future zone metadata.
    }
    return Object.keys(metaObj).length ? metaObj : null;
  }

  /** Rev812: pypilot's exact profile name for `value` (exact, a twice-encoded
   *  name repaired, or the one equal once trimmed), only from a profile list
   *  received in this connection. Null = do not select anything. */
  function _canonicalProfile(value: unknown): string | null {
    if (!client) return null;
    const profs = typeof (client as any).getState === "function" ? (client as any).getState("profiles") : client.getValues()["profiles"];
    return existingProfileName(value, profs);
  }

  function registerPutHandlers(catalog: PypilotCatalog): void {
    if (!props.allowWrites) return;
    const registerOne = (skPath: string) => {
      if (putHandlersRegistered.has(skPath)) return;
      const cb = (
        _context: string,
        _path: string,
        value: unknown,
        _callback?: unknown
      ) => {
        if (!client || !client.connected) {
          return { state: "COMPLETED", statusCode: 503, message: "pypilot not connected" };
        }
        const name = skPathToPypilotName(skPath, catalog);
        if (!name) {
          return { state: "COMPLETED", statusCode: 404, message: "unknown path" };
        }
        // Rev812 (Gemini #11, SAFETY): this per-key Signal K PUT went straight
        // to pypilot - no allowDirectServo, no virtual-tack interception, no
        // profile check, no provider generations. The controls now go through
        // the same rules as the rest of the plugin.
        if (!props.allowDirectServo && DIRECT_SERVO_RE.test(name)) {
          return { state: "COMPLETED", statusCode: 403, message: `${name} requires allowDirectServo` };
        }
        if (/^ap\.tack\./.test(name)) {
          return { state: "COMPLETED", statusCode: 409, message: "tacks go through the autopilot API or the tack actions" };
        }
        if (name === "profile") {
          const canon = _canonicalProfile(value);
          if (!canon) return { state: "COMPLETED", statusCode: 409, message: "unknown profile (or profile list not known yet)" };
          try { profileChangeLog.markPlannedWrite(canon, "user", "Signal K PUT"); } catch { /* silent */ }
          return client.set("profile", canon)
            ? { state: "COMPLETED", statusCode: 200 }
            : { state: "COMPLETED", statusCode: 503, message: "pypilot write refused" };
        }
        if (apProvider && (name === "ap.enabled" || name === "ap.mode" || name === "ap.heading_command")) {
          const iface = apProvider.toProviderInterface() as any;
          const done = (code: number, message?: string) => {
            if (typeof _callback === "function") (_callback as any)({ state: "COMPLETED", statusCode: code, ...(message ? { message } : {}) });
          };
          let op: Promise<unknown>;
          if (name === "ap.enabled") op = (value === true || value === 1 || value === "true") ? apProvider.engageCurrentMode() : iface.disengage(apProvider.deviceId);
          else if (name === "ap.mode") op = iface.setMode(String(value), apProvider.deviceId);
          else {
            const deg = Number(value);
            if (!Number.isFinite(deg)) return { state: "COMPLETED", statusCode: 400, message: "value must be degrees" };
            op = iface.setTarget(deg * Math.PI / 180, apProvider.deviceId);
          }
          op.then(() => done(200), (e: any) => done(409, String(e?.message || e)));
          return { state: "PENDING" };
        }
        // Rev63 / 2.0.0: values are surfaced verbatim, so PUT writes verbatim
        // too. No reverse conversion needed - what the consumer sends is what
        // pypilot receives.
        // Rev411 (fix J-1, Carlos 2026-10-04): propagate pypilot client
        // refusal. The pre-check at the top of this handler covers
        // `!client.connected`, but `client.set` can still refuse on
        // zombie socket (no pong > 5s), coreOffline flag or
        // writes-disabled config â€” all of which pre-Rev411 landed as
        // "COMPLETED 200" to KIP/SK clients.
        if (!client.set(name, value)) {
          return { state: "COMPLETED", statusCode: 503, message: "pypilot write refused" };
        }
        return { state: "COMPLETED", statusCode: 200 };
      };
      try {
        _registerPut("vessels.self", skPath, cb, SOURCE_LABEL);
        putHandlersRegistered.add(skPath);
      } catch (e: any) {
        app.debug(`[put] register failed for ${skPath}: ${e?.message || e}`);
      }
    };

    // Register a PUT handler for every catalog key we consider writeable.
    // With verbatim mapping (Rev63) this collapses to a single loop.
    for (const [name, meta] of Object.entries(catalog)) {
      if (RESERVED_PYPILOT_KEYS.has(name)) continue;
      const mapping = mappingFor(name, meta);
      if (mapping.putKind !== "plain") continue;
      registerOne(mapping.skPath);
    }
  }

  // Rev24: dedicated ACTION paths for KIP-friendly PUT buttons.
  // KIP has widgets that PUT a fixed value on click - perfect for +10/+1/AP/Tack buttons.
  // These paths always exist regardless of publishOnlyEssentials.
  function registerActionHandlers(): void {
    const ACTIONS_PREFIX = "steering.autopilot.pypilot.actions";
    const okLog = (path: string, v: unknown) => {
      app.error(`[pypilot-newui ACTION] PUT ${path} value=${JSON.stringify(v)}`);
      return { state: "COMPLETED", statusCode: 200 };
    };
    const ok = { state: "COMPLETED", statusCode: 200 };
    const bad = (msg: string) => ({ state: "COMPLETED", statusCode: 400, message: msg });
    const noConn = () => ({ state: "COMPLETED", statusCode: 503, message: "not connected" });
    // Rev271 (audit R05): writes gate. The single PypilotClient.set()
    // check already refuses the emit, but returning 403 here gives
    // downstream SK clients a legible reason instead of a silent
    // no-op.
    const writesOff = () => ({ state: "COMPLETED", statusCode: 403, message: "allowWrites disabled" });

    // Rev29: downstream SK clients (and OpenPlotter switches) send booleans as 1/0 int or "on"/"off"
    // string, not true/false. Ewelink plugin accepts all of them. We do the same.
    const coerceBool = (v: unknown): boolean | null => {
      if (v === true || v === 1 || v === "1" || v === "on" || v === "true") return true;
      if (v === false || v === 0 || v === "0" || v === "off" || v === "false") return false;
      return null;
    };
    const coerceNum = (v: unknown): number | null => {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "string") {
        const n = parseFloat(v);
        return Number.isFinite(n) ? n : null;
      }
      return null;
    };

    // Rev534 (GPT review 2 #3): engage / disengage from a PUT. Signal K
    // async PUT: PENDING now, the real result through the callback.
    const _engagePut = (b: boolean, path: string, cb?: (r: any) => void, after?: () => void) => {
      const iface = apProvider!.toProviderInterface() as any;
      const p: Promise<unknown> = b ? iface.engage(apProvider!.deviceId) : iface.disengage(apProvider!.deviceId);
      app.error(`[pypilot-newui ACTION] PUT ${path} value=${JSON.stringify(b)}`);
      p.then(
        () => { try { after?.(); } catch { /* silent */ } cb?.({ state: "COMPLETED", statusCode: 200 }); },
        (e: any) => {
          try { after?.(); } catch { /* silent */ }
          app.error(`[pypilot-newui ACTION] ${path} ${b ? "engage" : "disengage"} failed: ${e?.message || e}`);
          cb?.({ state: "COMPLETED", statusCode: 502, message: `${b ? "engage" : "disengage"} failed: ${e?.message || e}` });
        },
      );
      return cb ? { state: "PENDING" } : { state: "COMPLETED", statusCode: 200 };
    };

    // ENGAGE - bool. true=engage, false=disengage.
    try {
      _registerPut("vessels.self", `${ACTIONS_PREFIX}.engage`, (_c: string, _p: string, value: unknown, cb?: (r: any) => void) => {
        if (!props.allowWrites) return writesOff();
        const b = coerceBool(value);
        if (b === null) return bad("value must be boolean-like (true/false/1/0/on/off)");
        if (!client?.connected) return noConn();
        if (apProvider) {
          // Rev534 (GPT review 2 #3): answer with what really happened.
          return _engagePut(b, `${ACTIONS_PREFIX}.engage`, cb);
        } else {
          client.set("ap.enabled", b);
        }
        return okLog(`${ACTIONS_PREFIX}.engage`, b);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(`${ACTIONS_PREFIX}.engage`);
    } catch (e: any) { app.debug(`[actions] engage register failed: ${e?.message || e}`); }

    // NUDGE - number, degrees. Adds this delta to the current target.
    try {
      _registerPut("vessels.self", `${ACTIONS_PREFIX}.nudge`, (_c: string, _p: string, value: unknown) => {
        if (!props.allowWrites) return writesOff();
        const delta = coerceNum(value);
        if (delta === null) return bad("value must be a number in degrees");
        if (!client?.connected) return noConn();
        if (apProvider) {
          const rad = delta * Math.PI / 180;
          const iface = apProvider.toProviderInterface() as any;
          iface.adjustTarget(rad, apProvider.deviceId).catch(() => {});
        } else {
          // Fallback: read current heading_command, add delta, write back.
          // Rev812 (GPT F6): only from a command of this connection, never 0.
          const cur = client.getState ? client.getState("ap.heading_command") : client.getValues()["ap.heading_command"];
          if (typeof cur !== "number" || !Number.isFinite(cur)) return { state: "COMPLETED", statusCode: 409, message: "current target unknown" };
          client.set("ap.heading_command", cur + delta);
        }
        return okLog(`${ACTIONS_PREFIX}.nudge`, delta);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(`${ACTIONS_PREFIX}.nudge`);
    } catch (e: any) { app.debug(`[actions] nudge register failed: ${e?.message || e}`); }

    // TACK - string "port" | "starboard" | "cancel".
    try {
      _registerPut("vessels.self", `${ACTIONS_PREFIX}.tack`, (_c: string, _p: string, value: unknown) => {
        if (!props.allowWrites) return writesOff();
        if (typeof value !== "string") return bad("value must be a string");
        if (!client?.connected) return noConn();
        if (value === "cancel") {
          _cancelAnyTack("KIP tack cancel");
          return okLog(`${ACTIONS_PREFIX}.tack`, "cancel");
        }
        if (value !== "port" && value !== "starboard") return bad("value must be port, starboard or cancel");
        if (apProvider) {
          const iface = apProvider.toProviderInterface() as any;
          iface.tack(value, apProvider.deviceId).catch(() => {});
        } else {
          client.set("ap.tack.direction", value);
          client.set("ap.tack.state", "begin");
        }
        return okLog(`${ACTIONS_PREFIX}.tack`, value);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(`${ACTIONS_PREFIX}.tack`);
    } catch (e: any) { app.debug(`[actions] tack register failed: ${e?.message || e}`); }

    // Emit INITIAL VALID VALUES for each action path. KIP filters paths with
    // value:null in its picker because it cannot infer the type. Meta also
    // includes an explicit `type` string so KIP knows without guessing.
    try {
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: new Date().toISOString(),
          values: [
            { path: `${ACTIONS_PREFIX}.engage`, value: false },
            { path: `${ACTIONS_PREFIX}.nudge`,  value: 0 },
            { path: `${ACTIONS_PREFIX}.tack`,   value: "none" },
          ],
          meta: [
            { path: `${ACTIONS_PREFIX}.engage`, value: {
                supportsPut: true, type: "boolean", units: "bool",
                displayName: "AP engage (bool)",
                description: "PUT true to engage the autopilot, false to disengage",
              } },
            { path: `${ACTIONS_PREFIX}.nudge`,  value: {
                supportsPut: true, type: "number", units: "deg",
                displayName: "Nudge target (deg)",
                description: "PUT a number in degrees (+10, +1, -1, -10) to shift the AP target",
              } },
            { path: `${ACTIONS_PREFIX}.tack`,   value: {
                supportsPut: true, type: "string", units: "enum",
                enum: ["port", "starboard", "cancel", "none"],
                displayName: "Tack action (string)",
                description: "PUT 'port', 'starboard' or 'cancel' to start or cancel a tack",
              } },
          ],
        }],
      });
    } catch (e: any) { app.debug(`[actions] initial delta failed: ${e?.message || e}`); }

    // Rev30: NUMERIC aliases for engage and tack so KIP's "Numeric Put"
    // widget (which only lists paths of type number in its picker) can
    // drive them from a single widget family. Semantics:
    //   engageInt: PUT 1 to engage, 0 to disengage
    //   tackInt:   PUT 1 to tack port, 2 to tack starboard, 0 to cancel
    try {
      _registerPut("vessels.self", `${ACTIONS_PREFIX}.engageInt`, (_c: string, _p: string, value: unknown) => {
        if (!props.allowWrites) return writesOff();
        const n = coerceNum(value);
        if (n === null) return bad("value must be 1 (engage) or 0 (disengage)");
        const b = n >= 1;
        if (!client?.connected) return noConn();
        if (apProvider) {
          const iface = apProvider.toProviderInterface() as any;
          if (b) iface.engage(apProvider.deviceId).catch(() => {});
          else iface.disengage(apProvider.deviceId).catch(() => {});
        } else {
          client.set("ap.enabled", b);
        }
        return okLog(`${ACTIONS_PREFIX}.engageInt`, n);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(`${ACTIONS_PREFIX}.engageInt`);
    } catch (e: any) { app.debug(`[actions] engageInt failed: ${e?.message || e}`); }

    try {
      _registerPut("vessels.self", `${ACTIONS_PREFIX}.tackInt`, (_c: string, _p: string, value: unknown) => {
        if (!props.allowWrites) return writesOff();
        const n = coerceNum(value);
        if (n === null) return bad("value must be 1 (port) / 2 (starboard) / 0 (cancel)");
        if (!client?.connected) return noConn();
        if (n === 0) {
          _cancelAnyTack("KIP tackInt cancel");
          return okLog(`${ACTIONS_PREFIX}.tackInt`, "cancel");
        }
        const dir = n === 1 ? "port" : n === 2 ? "starboard" : null;
        if (!dir) return bad("value must be 1 / 2 / 0");
        if (apProvider) {
          const iface = apProvider.toProviderInterface() as any;
          iface.tack(dir, apProvider.deviceId).catch(() => {});
        } else {
          client.set("ap.tack.direction", dir);
          client.set("ap.tack.state", "begin");
        }
        return okLog(`${ACTIONS_PREFIX}.tackInt`, dir);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(`${ACTIONS_PREFIX}.tackInt`);
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: new Date().toISOString(),
          values: [
            { path: `${ACTIONS_PREFIX}.engageInt`, value: 0 },
            { path: `${ACTIONS_PREFIX}.tackInt`,   value: 0 },
          ],
          meta: [
            { path: `${ACTIONS_PREFIX}.engageInt`, value: {
              supportsPut: true, type: "number", units: "bool",
              displayName: "AP engage (int)",
              description: "PUT 1 to engage, 0 to disengage. Numeric alias for KIP's Numeric Put widget.",
            } },
            { path: `${ACTIONS_PREFIX}.tackInt`, value: {
              supportsPut: true, type: "number", units: "enum",
              displayName: "Tack (int)",
              description: "PUT 1 to tack to port, 2 to starboard, 0 to cancel. Numeric alias for KIP's Numeric Put widget.",
            } },
          ],
        }],
      });
    } catch (e: any) { app.debug(`[actions] tackInt failed: ${e?.message || e}`); }

    // Rev26: alias the AP engage bool under electrical.switches.* so KIP's
    // "Simple Switch" widget (which filters paths by that prefix) finds it.
    // The alias points to the SAME action - the PUT handler here proxies to
    // .actions.engage. Kip lists this instantly under any switch selector.
    const SW_ENGAGE = "electrical.switches.pypilot.ap.state";
    try {
      _registerPut("vessels.self", SW_ENGAGE, (_c: string, _p: string, value: unknown, cb?: (r: any) => void) => {
        if (!props.allowWrites) return writesOff();
        const b = coerceBool(value);
        if (b === null) return bad("value must be boolean-like");
        if (!client?.connected) return noConn();
        if (apProvider) {
          // Rev534 (GPT review 2 #3): the switch mirrors the CONFIRMED
          // state, not the requested one.
          return _engagePut(b, SW_ENGAGE, cb, () => {
            try {
              app.handleMessage(PLUGIN_ID, {
                context: "vessels." + app.selfId,
                updates: [{ $source: SOURCE_LABEL, timestamp: new Date().toISOString(),
                  values: [{ path: SW_ENGAGE, value: apProvider?.data.engaged ? 1 : 0 }] }],
              });
            } catch { /* silent */ }
          });
        } else {
          client.set("ap.enabled", b);
        }
        // Mirror the new state into the switch value so KIP's toggle reflects it.
        try {
          app.handleMessage(PLUGIN_ID, {
            context: "vessels." + app.selfId,
            updates: [{
              $source: SOURCE_LABEL,
              timestamp: new Date().toISOString(),
              values: [{ path: SW_ENGAGE, value: b ? 1 : 0 }],
            }],
          });
        } catch { /* silent */ }
        return okLog(SW_ENGAGE, b);
      }, SOURCE_LABEL);
      putHandlersRegistered.add(SW_ENGAGE);
      // Rev714 (Carlos, KIP tests 2026-11-16): ALL electrical.switches.pypilot.*
      // are numeric 1/0, like Rev29 had them. In KIP's Switch Panel a numeric
      // control sends each tap once (engageInt worked every time); the
      // boolean one sent each tap twice or not at all. PUT accepts 1/0 and
      // true/false. (Rev710 had made them boolean.)
      app.handleMessage(PLUGIN_ID, {
        context: "vessels." + app.selfId,
        updates: [{
          $source: SOURCE_LABEL,
          timestamp: new Date().toISOString(),
          values: [{ path: SW_ENGAGE, value: 0 }],
          meta: [{ path: SW_ENGAGE, value: {
            supportsPut: true, type: "number", units: "bool",
            displayName: "AP engage switch",
            description: "AP engage switch. PUT 1 to engage the autopilot, 0 to disengage (true/false, 'on'/'off' also accepted).",
          } }],
        }],
      });
    } catch (e: any) { app.debug(`[actions] switch alias register failed: ${e?.message || e}`); }

    // Rev33: momentary boolean switches under electrical.switches.pypilot.* .
    // KIP has no "Numeric Put" widget - its Simple Switch only writes booleans.
    // So each concrete action (+10, +1, -1, -10, tack port/star/cancel) needs
    // its own boolean path. PUT true triggers the action, then we emit false
    // ~200 ms later so the KIP toggle springs back and can be pressed again.
    const SW_NUDGE_PREFIX = "electrical.switches.pypilot.nudge";
    const SW_TACK_PREFIX  = "electrical.switches.pypilot.tack";
    const momentaryPaths: string[] = [];

    // Rev713 (KIP test on Tunatunes 2026-11-16): KIP's Switch Panel sent each
    // tap twice, 120-130 ms apart. A second true on the same switch within
    // MOMENTARY_REPEAT_GUARD_MS is that echo, not a second tap. Only here: the
    // visor and the Signal K API send each order once (three quick +1 from
    // them are three real taps, Rev542).
    const MOMENTARY_REPEAT_GUARD_MS = 250;
    const momentaryLastTrueMs = new Map<string, number>();
    const registerMomentaryBool = (skPath: string, displayName: string, action: () => void) => {
      try {
        _registerPut("vessels.self", skPath, (_c: string, _p: string, value: unknown) => {
          if (!props.allowWrites) return writesOff();
          const b = coerceBool(value);
          if (b === null) return bad("value must be boolean-like");
          if (!client?.connected) return noConn();
          if (b) {
            const nowMs = Date.now();
            const lastMs = momentaryLastTrueMs.get(skPath) ?? 0;
            momentaryLastTrueMs.set(skPath, nowMs);
            if (nowMs - lastMs < MOMENTARY_REPEAT_GUARD_MS) {
              app.debug(`[actions] ${skPath} repeated after ${nowMs - lastMs} ms: ignored (double-sent tap)`);
              return okLog(skPath, "repeat ignored");
            }
            try { action(); } catch (e: any) { app.error(`[actions] ${skPath} action failed: ${e?.message || e}`); }
            // Auto-reset to false so the KIP switch returns to OFF and can be
            // pressed again. 200 ms is enough for the round-trip to be visible.
            setTimeout(() => {
              try {
                app.handleMessage(PLUGIN_ID, {
                  context: "vessels." + app.selfId,
                  updates: [{
                    $source: SOURCE_LABEL,
                    timestamp: new Date().toISOString(),
                    values: [{ path: skPath, value: 0 }],
                  }],
                });
              } catch { /* silent */ }
            }, 200);
          }
          return okLog(skPath, b);
        }, SOURCE_LABEL);
        putHandlersRegistered.add(skPath);
        momentaryPaths.push(skPath);
        // Initial value + meta so KIP's picker sees the path immediately.
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values: [{ path: skPath, value: 0 }],
            meta: [{ path: skPath, value: {
              supportsPut: true, type: "number", units: "bool",
              displayName,
              description: `Momentary switch. PUT 1 to trigger; resets to 0 in 200 ms so the KIP control can be pressed again.`,
            } }],
          }],
        });
      } catch (e: any) { app.debug(`[actions] momentary ${skPath} register failed: ${e?.message || e}`); }
    };

    // Nudge helper: applies delta degrees to ap.heading_command using the same
    // logic as the numeric .actions.nudge handler above.
    const doNudge = (delta: number) => {
      if (!client) return;
      if (apProvider) {
        const rad = delta * Math.PI / 180;
        const iface = apProvider.toProviderInterface() as any;
        iface.adjustTarget(rad, apProvider.deviceId).catch(() => {});
      } else {
        // Rev812 (GPT F6): only from a command of this connection, never 0.
        const cur = client.getState ? client.getState("ap.heading_command") : client.getValues()["ap.heading_command"];
        if (typeof cur === "number" && Number.isFinite(cur)) client.set("ap.heading_command", cur + delta);
      }
    };
    registerMomentaryBool(`${SW_NUDGE_PREFIX}.plus10`,  "Nudge +10", () => doNudge(+10));
    registerMomentaryBool(`${SW_NUDGE_PREFIX}.plus1`,   "Nudge +1",  () => doNudge(+1));
    registerMomentaryBool(`${SW_NUDGE_PREFIX}.minus1`,  "Nudge -1",  () => doNudge(-1));
    registerMomentaryBool(`${SW_NUDGE_PREFIX}.minus10`, "Nudge -10", () => doNudge(-10));

    // Tack helper: same two-write sequence as .actions.tack above.
    const doTack = (direction: "port" | "starboard") => {
      if (!client) return;
      if (apProvider) {
        const iface = apProvider.toProviderInterface() as any;
        iface.tack(direction, apProvider.deviceId).catch(() => {});
      } else {
        client.set("ap.tack.direction", direction);
        client.set("ap.tack.state", "begin");
      }
    };
    const doTackCancel = () => {
      if (!client) return;
      _cancelAnyTack("switch tack cancel");
    };
    registerMomentaryBool(`${SW_TACK_PREFIX}.port`,      "Tack Port",      () => doTack("port"));
    registerMomentaryBool(`${SW_TACK_PREFIX}.starboard`, "Tack Starboard", () => doTack("starboard"));
    registerMomentaryBool(`${SW_TACK_PREFIX}.cancel`,    "Tack Cancel",    () => doTackCancel());

    // Rev34: mode switches under electrical.switches.pypilot.mode.* .
    // Unlike nudge/tack these are NOT momentary - they behave as a radio
    // group so KIP shows which mode is currently active. Only one is true
    // at a time; PUTting true on one sets pypilot's ap.mode and the others
    // flip to false when the mode confirmation comes back from pypilot.
    const SW_MODE_PREFIX = "electrical.switches.pypilot.mode";
    // Each entry maps the URL-safe SK path key to the pypilot mode string.
    // "true wind" has a space, so its path is trueWind (camelCase).
    const SW_MODE_MAP: Array<{ key: string; py: string; label: string }> = [
      { key: "compass",  py: "compass",    label: "Mode Compass"    },
      { key: "gps",      py: "gps",        label: "Mode GPS"        },
      { key: "wind",     py: "wind",       label: "Mode Wind"       },
      { key: "trueWind", py: "true wind",  label: "Mode True Wind"  },
      // Rev727 (OpenMarine #18): engaging with a route already goes to NAV;
      // without this switch KIP showed no mode lit while in NAV.
      { key: "nav",      py: "nav",        label: "Mode NAV"        },
    ];
    const swModePathOf = (key: string) => `${SW_MODE_PREFIX}.${key}`;
    // emitModeSwitches broadcasts the current mode state as a radio group.
    // Called from pushAutopilotUpdate() and the keep-alive so KIP always
    // reflects the truth on the wire.
    const emitModeSwitches = (activePy: string | null) => {
      try {
        const values = SW_MODE_MAP.map((m) => ({
          path: swModePathOf(m.key),
          value: activePy === m.py ? 1 : 0,
        }));
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values,
          }],
        });
      } catch { /* silent */ }
    };
    (app as any)._pypilotNewuiEmitModeSwitches = emitModeSwitches;
    for (const m of SW_MODE_MAP) {
      const skPath = swModePathOf(m.key);
      try {
        _registerPut("vessels.self", skPath, (_c: string, _p: string, value: unknown) => {
          if (!props.allowWrites) return writesOff();
          const b = coerceBool(value);
          if (b === null) return bad("value must be boolean-like");
          if (!client?.connected) return noConn();
          // PUT false on a radio switch is a no-op: modes cannot be
          // "turned off" individually, only replaced by picking another.
          if (!b) return okLog(skPath, false);
          // pypilot offers NAV only while a route feeds it (APB).
          if (m.py === "nav") {
            const offered = client.getValues()?.["ap.modes"];
            if (Array.isArray(offered) && !offered.includes("nav")) {
              return { state: "COMPLETED", statusCode: 409, message: "NAV needs an active route" };
            }
          }
          if (apProvider) {
            const iface = apProvider.toProviderInterface() as any;
            iface.setMode(m.py, apProvider.deviceId).catch(() => {});
          } else {
            client.set("ap.mode", m.py);
          }
          // Optimistically flip the radio group now so the KIP UI feels
          // instant. When pypilot confirms via receiveValue('ap.mode',...),
          // pushAutopilotUpdate() re-emits the true state a fraction later.
          emitModeSwitches(m.py);
          return okLog(skPath, m.py);
        }, SOURCE_LABEL);
        putHandlersRegistered.add(skPath);
        // Initial value: false unless pypilot has already told us the mode.
        const currentPy = apProvider?.data?.mode ?? null;
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values: [{ path: skPath, value: currentPy === m.py ? 1 : 0 }],
            meta: [{ path: skPath, value: {
              supportsPut: true, type: "number", units: "bool",
              displayName: m.label,
              description: `PUT 1 to switch pypilot to ${m.py} mode. Radio group: only one mode.* switch is 1 at any time. PUT 0 is ignored.`,
            } }],
          }],
        });
      } catch (e: any) { app.debug(`[actions] mode switch ${skPath} register failed: ${e?.message || e}`); }
    }

    // Rev38: dynamic profile switches under electrical.switches.pypilot.profile.* .
    // Profiles are user-defined and change at runtime (add/remove/rename),
    // so we cannot enumerate them at boot. Instead we hook into the value
    // stream: when 'profiles' arrives (list of names), we register one
    // boolean radio switch per profile; when 'profile' arrives (active
    // name), we broadcast which switch is currently true. Only one is true.
    const SW_PROFILE_PREFIX = "electrical.switches.pypilot.profile";
    const profileSwitchKey = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "_") || "unnamed";
    const profileSwitchPath = (s: string) => `${SW_PROFILE_PREFIX}.${profileSwitchKey(s)}`;
    let profilesList: string[] = [];
    let profilesListSeen = false;
    let activeProfile: string | null = null;
    const registeredProfileSwitches: Set<string> = new Set();
    const emitProfileSwitches = () => {
      if (!profilesList.length) return;
      try {
        const values = profilesList.map((p) => ({
          path: profileSwitchPath(p),
          value: activeProfile != null && p === activeProfile ? 1 : 0,
        }));
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values,
          }],
        });
      } catch { /* silent */ }
    };
    const ensureProfileSwitchHandler = (profileName: string) => {
      const skPath = profileSwitchPath(profileName);
      if (registeredProfileSwitches.has(skPath) || putHandlersRegistered.has(skPath)) return;
      try {
        _registerPut("vessels.self", skPath, (_c: string, _p: string, value: unknown) => {
          if (!props.allowWrites) return writesOff();
          const b = coerceBool(value);
          if (b === null) return bad("value must be boolean-like");
          if (!client?.connected) return noConn();
          // PUT false on a radio switch is a no-op: profiles cannot be
          // "turned off" individually, only replaced by picking another.
          if (!b) return okLog(skPath, false);
          if (!profilesList.includes(profileName)) {
            return bad(`profile "${profileName}" no longer exists`);
          }
          try { profileChangeLog.markPlannedWrite(profileName, "user", "SK PUT handler (radio switch)"); }
          catch { /* silent */ }
          client.set("profile", profileName);
          // Optimistic radio flip; the confirmation delta will re-emit
          // authoritatively when pypilot echoes the new 'profile' value.
          activeProfile = profileName;
          emitProfileSwitches();
          return okLog(skPath, profileName);
        }, SOURCE_LABEL);
        putHandlersRegistered.add(skPath);
        registeredProfileSwitches.add(skPath);
        // Initial value + meta so KIP's picker sees the path immediately.
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values: [{ path: skPath, value: activeProfile === profileName ? 1 : 0 }],
            meta: [{ path: skPath, value: {
              supportsPut: true, type: "number", units: "bool",
              displayName: `Profile: ${profileName}`,
              description: `PUT 1 to activate pypilot profile "${profileName}". Radio group: only one profile.* switch is 1 at a time. PUT 0 is ignored.`,
            } }],
          }],
        });
      } catch (e: any) { app.debug(`[actions] profile switch ${skPath} register failed: ${e?.message || e}`); }
    };
    // Hook invoked from client.on('value') above. Handles both 'profiles'
    // (array of names) and 'profile' (currently active name) updates.
    (app as any)._pypilotNewuiProfileHook = (name: string, value: unknown) => {
      if (name === "profiles" && Array.isArray(value)) {
        const next = value.map(String);
        // Rev569: profiles added / removed since the last list feed the
        // per-profile history. Skipped for the first list after start.
        if (profilesListSeen) {
          const added = next.filter((p) => !profilesList.includes(p));
          const removed = profilesList.filter((p) => !next.includes(p));
          for (const p of added) setTimeout(() => _lineageCreated(p), LINEAGE_SETTLE_MS);
          for (const p of removed) setTimeout(() => _lineageRemoved(p), LINEAGE_SETTLE_MS + 1500);
        }
        profilesListSeen = true;
        profilesList = next;
        for (const p of next) ensureProfileSwitchHandler(p);
        emitProfileSwitches();
      } else if (name === "profile" && typeof value === "string") {
        // Rev296 (bug D): log the change with attribution.
        try {
          const entry = profileChangeLog.observeDelta(value);
          // Rev568: into the session too; the gains that follow a profile
          // switch belong to it, not to separate changes.
          if (entry) {
            _profileChangeCount += 1;
            _lastProfileChangeTs = entry.ts;
            gainChangeLog.noteProfileChange(entry.ts);
            if (sessionRecorder) {
              sessionRecorder.recordChange({ ts: entry.ts, kind: "profile", key: "profile", from: entry.from, to: entry.to, source: entry.source, reason: entry.reason });
            }
          }
        } catch { /* silent */ }
        activeProfile = value;
        // If pypilot revealed a profile name we did not yet know about,
        // register it lazily so KIP still sees the switch immediately.
        if (!profilesList.includes(value)) {
          profilesList = [...profilesList, value];
          ensureProfileSwitchHandler(value);
        }
        emitProfileSwitches();
      }
    };
    // Helper for the keep-alive so it can re-emit the profile switches.
    (app as any)._pypilotNewuiEmitProfileSwitches = emitProfileSwitches;

    // Keep them alive: some KIP versions expire paths that stop receiving
    // updates. Republish the current values every 30 s so they never drop
    // out of the model. Rev27: ALSO republish the canonical Autopilot API
    // paths (state/mode/target/engaged/availableActions) so those show up
    // in the SK tree even when pypilot has not emitted an ap.enabled/mode
    // change since restart.
    const keepAlive = setInterval(() => {
      try {
        const engaged = apProvider?.data?.engaged ?? false;
        const values: any[] = [
          { path: `${ACTIONS_PREFIX}.engage`, value: engaged },
          { path: `${ACTIONS_PREFIX}.nudge`,  value: 0 },
          { path: `${ACTIONS_PREFIX}.tack`,   value: apProvider?.data ? ((apProvider.data.options.actions.find((a) => a.id === "tack")?.available) ? "ready" : "none") : "none" },
          { path: SW_ENGAGE,                  value: engaged ? 1 : 0 },
        ];
        // Rev33: keep the momentary boolean switches alive at value=false so
        // KIP does not drop them from its picker after a period of idleness.
        for (const p of momentaryPaths) values.push({ path: p, value: 0 });
        // Rev34: keep the mode radio switches alive with the current mode
        // reflected so KIP does not expire them and always shows the truth.
        const currentModePy = apProvider?.data?.mode ?? null;
        for (const m of SW_MODE_MAP) {
          values.push({ path: swModePathOf(m.key), value: currentModePy === m.py ? 1 : 0 });
        }
        // Rev38: keep the profile radio switches alive too.
        try {
          const emitP = (app as any)._pypilotNewuiEmitProfileSwitches as
            (() => void) | undefined;
          if (emitP) emitP();
        } catch { /* silent */ }
        // Rev352 (Carlos, 2026-09-30, trace analysis): removed the
        // steering.autopilot.* canonical paths from this 30-s keep-
        // alive. Reason: subscription manager already keeps them
        // resident for subscribers; re-emitting the CURRENT
        // apProvider.data value periodically produced double-pushes
        // that raced with the real change delta and got collapsed by
        // minPeriod:500 on the visor's subscription â€” the sailor saw
        // engaged=false held for ~10 s after an external engage.
        // The KIP-specific momentary + mode radio + engage switch
        // values still ship (KIP UI needs them refreshed to stay in
        // its picker).
        app.handleMessage(PLUGIN_ID, {
          context: "vessels." + app.selfId,
          updates: [{
            $source: SOURCE_LABEL,
            timestamp: new Date().toISOString(),
            values,
          }],
        });
      } catch { /* silent */ }
    }, 30_000);
    // Track it so plugin.stop() cleans up (we do not currently, but a leak
    // here would leave the interval running past a plugin restart).
    (app as any)._pypilotNewuiKeepAlive = keepAlive;
  }

  return plugin;
};
