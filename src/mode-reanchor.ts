// Rev295 (bug C "piloto girando loco"): pure decisions for the target to
// write after a mode change and before an engage. The provider owns the
// writes; this module only decides.
//
// pypilot stores `ap.heading_command` in a different space per mode:
//   compass / gps / nav  -> heading in degrees 0..360
//   wind                 -> AWA -180..+180
//   true wind            -> TWA -180..+180
// A target crossing the compass <-> wind boundary is numerically intact but
// means something else, so the provider re-anchors it to a measurement in
// the destination space.
//
// Rev812 (safety audit 2026-11-28, GPT F1/F2 + Gemini #12): the decisions
// take only FRESH measurements, already checked by the caller. Before, they
// read the raw cache: ap.heading (watched every 10 s, and the wind angle in
// wind mode) became a compass course on wind -> compass, and wind.direction /
// wind.true_direction were never subscribed at all. With no fresh measurement
// for the destination space the answer is now `refuse`: the provider does
// not change mode / does not engage, instead of leaving pypilot a target that
// means something else.

export interface FreshMeasurements {
  /** pypilot's ap.heading, fresh AND in the frame of the current mode (the
   *  mode has been stable for a while). Null otherwise. */
  apHeadingDeg: number | null;
  /** Compass heading in pypilot's frame (IMU / magnetic), fresh. */
  compassDeg: number | null;
  /** Apparent wind angle, signed degrees, fresh. */
  awaDeg: number | null;
  /** True wind angle, signed degrees, fresh. */
  twaDeg: number | null;
}

export interface ReAnchorDecision {
  /** True if the caller should write ap.heading_command with `valueDeg`. */
  shouldReAnchor: boolean;
  /** Value to write, in degrees. Null when nothing is written. */
  valueDeg: number | null;
  /** Rev812: no fresh measurement for the destination space - the caller
   *  must refuse the mode change / the engage. */
  refuse: boolean;
  /** Which measurement the anchor came from, for diagnostics. */
  source: keyof FreshMeasurements | null;
  reason: string;
}

const norm = (m: string): string => String(m || "").trim().toLowerCase();
const IS_WIND = (m: string): boolean => norm(m).includes("wind");
const IS_TRUE_WIND = (m: string): boolean => {
  const s = norm(m);
  return s.includes("true") && s.includes("wind");
};
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

function windSource(mode: string): keyof FreshMeasurements {
  return IS_TRUE_WIND(mode) ? "twaDeg" : "awaDeg";
}

/** Target to write after `oldMode` -> `newMode` with the pilot engaged. */
export function decideReAnchor(oldMode: string, newMode: string, m: FreshMeasurements): ReAnchorDecision {
  const oldWind = IS_WIND(oldMode);
  const newWind = IS_WIND(newMode);
  if (oldWind === newWind) {
    return { shouldReAnchor: false, valueDeg: null, refuse: false, source: null,
      reason: `same target space (${oldWind ? "wind" : "compass"}) - no anchor needed` };
  }
  if (norm(newMode) === "nav") {
    return { shouldReAnchor: false, valueDeg: null, refuse: false, source: null, reason: "nav: pypilot steers the route" };
  }
  let source: keyof FreshMeasurements | null;
  if (newWind) source = windSource(newMode);
  else if (norm(newMode) === "compass") source = "compassDeg";
  else source = null;   // gps: no fresh GPS track source here
  const v = source ? m[source] : null;
  if (!fin(v)) {
    return { shouldReAnchor: false, valueDeg: null, refuse: true, source,
      reason: `${norm(oldMode)} -> ${norm(newMode)}: no fresh ${source ?? "measurement"} - mode change refused` };
  }
  return { shouldReAnchor: true, valueDeg: v, refuse: false, source,
    reason: `${norm(oldMode)} -> ${norm(newMode)}: anchor to ${source}=${v.toFixed(1)}deg` };
}

/** Rev709: engaging is `ap.heading_command = heading`, then `ap.enabled =
 *  true` (pypilot's own web client). The core keeps the old command in
 *  standby, so engaging without it turns the boat back to the old course.
 *  ap.heading (fresh, mode settled) is in the current mode's space already;
 *  otherwise the compass in compass mode, the wind angle in the wind modes.
 *  NAV is left alone. Rev812: nothing fresh = refuse to engage. */
export function decideEngageAnchor(mode: string, m: FreshMeasurements): ReAnchorDecision {
  const md = norm(mode);
  if (md === "nav") {
    return { shouldReAnchor: false, valueDeg: null, refuse: false, source: null, reason: "nav: pypilot steers the route" };
  }
  const sources: Array<keyof FreshMeasurements> = ["apHeadingDeg"];
  if (IS_WIND(md)) sources.push(windSource(md));
  else if (md === "compass") sources.push("compassDeg");
  for (const k of sources) {
    const v = m[k];
    if (fin(v)) {
      return { shouldReAnchor: true, valueDeg: v, refuse: false, source: k,
        reason: `engage in ${md}: anchor to ${k}=${v.toFixed(1)}deg` };
    }
  }
  return { shouldReAnchor: false, valueDeg: null, refuse: true, source: null,
    reason: `engage in ${md}: no fresh measurement (${sources.join(", ")}) - engage refused` };
}
