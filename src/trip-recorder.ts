// Rev178 (Carlos): trip recorder.
//
// A "trip" is the interval during which `navigation.state` (published by
// signalk-autostate or any compatible plugin) is anything except
// "moored". Transition FROM moored -> underway/sailing opens a trip,
// transition BACK TO moored closes it and emits a summary. Rev553:
// "anchored" alone does not open one, and a trip under 0.1 nm is dropped.
//
// Output layout under <dataDir>/trips/
//   - trip-<yyyymmdd>-<hhmmss>-<epochSuffix>.jsonl   raw per-second samples
//   - trip-<...>.summary.json                        computed KPIs
//
// The JSONL is the source of truth. The summary is derived and can be
// re-computed offline from the JSONL if the summary logic evolves.
//
// Trip samples carry a superset of what the session recorder writes,
// because a trip is not gated on AP engagement - it covers motor legs,
// tender rides and sailing all in one file.

import { ManoeuvreDetector, detectManoeuvres, Manoeuvre } from "./manoeuvres";
import * as fs from "fs";
import * as path from "path";

/** Rev553: a "trip" that moved less than this is a dock test (anchor
 *  watch dropped in the marina, autostate noise), not an outing. */
export const TRIP_MIN_DISTANCE_NM = 0.1;

/** Rev772: summaries with this mark count tacks and gybes by ./manoeuvres. */
export const MANOEUVRES_REV = 772;

export interface TripSample {
  ts: number;
  lat: number | null;
  lon: number | null;
  sog: number | null;       // m/s
  cog: number | null;       // rad
  heading: number | null;   // rad
  tws: number | null;       // m/s
  twa: number | null;       // rad, signed
  aws: number | null;       // m/s
  awa: number | null;       // rad, signed
  heel: number | null;      // rad
  rudder: number | null;    // rad
  depth: number | null;     // m below transducer
  servoCur: number | null;  // A
  servoVolt: number | null; // V
  engaged: boolean;
  mode: string | null;
  state: string | null;     // navigation.state at this tick
  /** Rev857: who had the helm ("user · device") while the pilot was on. */
  helm?: string | null;
}

export interface TripHeader {
  navStateAtStart: string;
  gainsAtStart: Record<string, number> | null;
  revision: string;
}

export interface TripSummary {
  id: string;
  startTs: number;
  endTs: number;
  durationMs: number;
  distanceNm: number;

  // Wind
  twsAvgKn: number | null;
  twsMaxKn: number | null;
  awsAvgKn: number | null;
  awsMaxKn: number | null;
  twaAvgDeg: number | null;

  // Boat motion
  sogAvgKn: number | null;
  sogMaxKn: number | null;
  heelAvgDeg: number | null;
  heelMaxDeg: number | null;

  // Points of sail (only counted while sailing, |AWA| makes sense)
  pctUpwind: number | null;   // |AWA| < 65
  pctReach:  number | null;   // 65..110
  pctDownwind: number | null; // > 110

  // Maneuvers. Rev772: tacks and gybes by ./manoeuvres (the wind changes
  // side AND the boat turns 50 deg or more, under way); `manoeuvres` lists
  // them for the map; `manoeuvresRev` marks summaries already counted so.
  tacks: number;
  gybes?: number;
  manoeuvres?: Manoeuvre[];
  manoeuvresRev?: number;

  // Battery health
  voltAvgV: number | null;
  voltMinV: number | null;
  voltSagsBelow115: number;   // discrete events < 11.5 V
  // Rev330 (Carlos, 2026-09-28): amp-hours consumed by the pilot
  // during the trip — integration of servoCurrent over time. Null
  // when the trip carried no servo current samples.
  energyAh: number | null;

  // Highlights (offsets into the jsonl by ts)
  peakWindTs: number | null;
  peakWindKn: number | null;
  peakSogTs: number | null;
  peakSogKn: number | null;
  minVoltTs: number | null;
  minVoltV: number | null;

  // AP context
  pctEngaged: number;
  modeShare: Record<string, number>;
  /** Rev857: share of the pilot-on time by who had the helm ("user · device"). */
  helmShare?: Record<string, number>;

  // Meta
  navStateAtStart: string;
  revision: string;
  sampleCount: number;
  /** Rev648: time the trip spent paused (not in durationMs). */
  pausedMs?: number;
  /** Rev872: time anchored or moored inside the trip (not in durationMs). */
  anchoredMs?: number;
  /** Rev873: each anchoring: when, where the anchor is, when lifted. */
  anchors?: { dropTs: number; lat: number; lon: number; liftTs: number | null }[];
}

interface Options {
  dataDir: string;
  log?: (level: string, msg: string) => void;
  flushIntervalMs?: number;
}

const RAD2DEG = 180 / Math.PI;
const MS_TO_KN = 1.94384;

export class TripRecorder {
  private dir: string;
  private log: (level: string, msg: string) => void;
  private flushMs: number;
  private currentFile: string | null = null;
  private currentSummaryFile: string | null = null;
  private currentId: string | null = null;
  private header: TripHeader | null = null;
  private startTs: number | null = null;
  private buffer: string[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private sampleCount = 0;
  // Rev648 (Carlos 2026-11-06): pause / resume. While paused no sample is
  // kept and neither time nor distance counts.
  private pausedSince: number | null = null;
  private pausedMs = 0;

  // Rolling stats accumulated live so stop() is cheap.
  private twsSum = 0; private twsN = 0; private twsMax: number | null = null;
  private awsSum = 0; private awsN = 0; private awsMax: number | null = null;
  private twaSum = 0; private twaN = 0;
  private sogSum = 0; private sogN = 0; private sogMax: number | null = null;
  private heelSumAbs = 0; private heelN = 0; private heelMaxAbs: number | null = null;
  private upwindN = 0; private reachN = 0; private downwindN = 0; private polN = 0;
  private man = new ManoeuvreDetector();   // Rev772
  private voltSum = 0; private voltN = 0; private voltMin: number | null = null;
  private voltInSag = false; private voltSags = 0;
  // Rev330: integración de Ah desde servoCurrent (Amps) × dt (h).
  private energyAhSum = 0; private lastAmpTs: number | null = null;
  private engagedTicks = 0; private allTicks = 0;
  /** Rev872: time anchored or moored inside the trip, and the last sample. */
  private anchoredMs = 0;
  /** Rev873: anchorings inside the trip (from AnchorWatch). */
  private anchors: { dropTs: number; lat: number; lon: number; liftTs: number | null }[] = [];
  private lastSampleTs: number | null = null;
  private modeShareTicks: Record<string, number> = {};
  private helmTicks: Record<string, number> = {};
  private lastLat: number | null = null; private lastLon: number | null = null;
  private lastPosTs = 0;
  private distanceMeters = 0;
  private peakWindTs: number | null = null; private peakWindKn: number | null = null;
  private peakSogTs: number | null = null; private peakSogKn: number | null = null;
  private minVoltTs: number | null = null; private minVoltTracked: number | null = null;

  constructor(opts: Options) {
    this.dir = path.join(opts.dataDir, "trips");
    this.flushMs = opts.flushIntervalMs ?? 30000;
    this.log = opts.log ?? (() => {});
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch { /* silent */ }
  }

  isRecording(): boolean { return this.currentFile != null; }
  currentTripId(): string | null { return this.currentId; }
  currentStartTs(): number | null { return this.startTs; }
  currentSampleCount(): number { return this.sampleCount; }
  isPaused(): boolean { return this.pausedSince != null; }

  /**
   * Rev873 (Carlos 2026-12-08: "marca posición del ancla en la bitácora, eso
   * lo tienes de mareas"): AnchorWatch publishes navigation.anchor.state and
   * .position. Each anchoring inside the trip is kept: when, where the anchor
   * is, when it was lifted. A re-set anchor (moved more than 30 m) updates it.
   */
  anchorSeen(state: unknown, pos: unknown, now = Date.now()): void {
    if (!this.currentFile) return;
    const on = state === "on";
    const p = pos && typeof pos === "object" ? pos as { latitude?: unknown; longitude?: unknown } : null;
    const lat = p && typeof p.latitude === "number" && Number.isFinite(p.latitude) ? p.latitude : null;
    const lon = p && typeof p.longitude === "number" && Number.isFinite(p.longitude) ? p.longitude : null;
    const open = this.anchors.length && this.anchors[this.anchors.length - 1].liftTs == null ? this.anchors[this.anchors.length - 1] : null;
    if (on && lat != null && lon != null) {
      if (!open) {
        this.anchors.push({ dropTs: now, lat, lon, liftTs: null });
        this.buffer.push(JSON.stringify({ type: "anchor", action: "drop", ts: now, lat, lon }));
      } else if (_haversineMeters(open.lat, open.lon, lat, lon) > 30) {
        open.lat = lat; open.lon = lon;
        this.buffer.push(JSON.stringify({ type: "anchor", action: "move", ts: now, lat, lon }));
      }
    } else if (open && state === "off") {   // a path that vanishes (restart) is not a lift
      open.liftTs = now;
      this.buffer.push(JSON.stringify({ type: "anchor", action: "lift", ts: now }));
    }
  }

  /** Rev648: pause the trip in progress. */
  pause(now = Date.now()): boolean {
    if (!this.currentFile || this.pausedSince != null) return false;
    this.pausedSince = now;
    this.buffer.push(JSON.stringify({ type: "pause", ts: now }));
    this.flush();
    this.log("info", `[trip] paused ${this.currentId}`);
    return true;
  }
  /** Rev648: resume. The leg sailed while paused is not joined to the track. */
  resume(now = Date.now()): boolean {
    if (!this.currentFile || this.pausedSince == null) return false;
    this.pausedMs += Math.max(0, now - this.pausedSince);
    this.pausedSince = null;
    this.lastLat = null; this.lastLon = null; this.lastAmpTs = null;
    this.buffer.push(JSON.stringify({ type: "resume", ts: now }));
    this.flush();
    this.log("info", `[trip] resumed ${this.currentId}`);
    return true;
  }
  /** Rev648: throw the trip in progress away (its files deleted). */
  discardCurrent(): boolean {
    if (!this.currentFile) return false;
    if (this.flushTimer) { clearInterval(this.flushTimer); this.flushTimer = null; }
    const id = this.currentId;
    const file = this.currentFile;
    const sumFile = this.currentSummaryFile;
    this.buffer = [];
    try { fs.unlinkSync(file); } catch { /* silent */ }
    try { if (sumFile) fs.unlinkSync(sumFile); } catch { /* silent */ }
    if (id) { try { fs.unlinkSync(this._namePath(id)); } catch { /* absent */ } }
    this.log("info", `[trip] discarded by the sailor ${id}`);
    this._resetActive();
    return true;
  }
  private _pausedTotal(now: number): number {
    return this.pausedMs + (this.pausedSince != null ? Math.max(0, now - this.pausedSince) : 0);
  }

  start(header: TripHeader): void {
    if (this.currentFile) return;
    const now = new Date();
    const yy = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mi = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    const suffix = String(Date.now() % 100000).padStart(5, "0");
    this.currentId = `${yy}${mo}${dd}-${hh}${mi}${ss}-${suffix}`;
    this.currentFile = path.join(this.dir, `trip-${this.currentId}.jsonl`);
    this.currentSummaryFile = path.join(this.dir, `trip-${this.currentId}.summary.json`);
    this.startTs = Date.now();
    this.header = header;
    this.sampleCount = 0;
    this._resetStats();
    const headerLine = JSON.stringify({
      type: "header",
      tripId: this.currentId,
      startTs: this.startTs,
      navStateAtStart: header.navStateAtStart,
      gainsAtStart: header.gainsAtStart,
      revision: header.revision,
    });
    this.buffer.push(headerLine);
    this.flush();
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = setInterval(() => this.flush(), this.flushMs);
    if (typeof (this.flushTimer as NodeJS.Timeout & { unref?: () => void }).unref === "function") {
      (this.flushTimer as NodeJS.Timeout & { unref: () => void }).unref();
    }
    this.log("info", `[trip] started ${this.currentId} nav=${header.navStateAtStart}`);
  }

  sample(s: TripSample): void {
    if (!this.currentFile || this.pausedSince != null) return;
    this.buffer.push(JSON.stringify({ type: "sample", ...s }));
    this.sampleCount += 1;
    // Rev872 (Carlos 2026-12-08: "el cuaderno no entiende cuando estamos
    // fondeados"): while autostate says anchored or moored the sample stays
    // in the file, but the time goes to anchoredMs and nothing else counts -
    // no averages, no distance (swinging), no tacks (the swing looks like
    // them). The position still moves on so the next leg starts from here.
    const stopped = s.state === "anchored" || s.state === "moored";
    if (this.lastSampleTs != null) {
      const dt = s.ts - this.lastSampleTs;
      if (stopped && dt > 0 && dt < 10_000) this.anchoredMs += dt;
    }
    this.lastSampleTs = s.ts;
    if (stopped) {
      if (typeof s.lat === "number" && typeof s.lon === "number") { this.lastLat = s.lat; this.lastLon = s.lon; this.lastPosTs = s.ts; }
      this.lastAmpTs = null;
      if (this.buffer.length > 2000) this.buffer = this.buffer.slice(-2000);
      return;
    }
    this.allTicks += 1;
    // Live-accumulate KPIs so stop() is O(1).
    if (typeof s.tws === "number") {
      const kn = s.tws * MS_TO_KN;
      this.twsSum += kn; this.twsN += 1;
      if (this.twsMax == null || kn > this.twsMax) { this.twsMax = kn; this.peakWindTs = s.ts; this.peakWindKn = kn; }
    }
    if (typeof s.aws === "number") {
      const kn = s.aws * MS_TO_KN;
      this.awsSum += kn; this.awsN += 1;
      if (this.awsMax == null || kn > this.awsMax) this.awsMax = kn;
    }
    if (typeof s.twa === "number") {
      this.twaSum += Math.abs(s.twa * RAD2DEG); this.twaN += 1;
    }
    if (typeof s.sog === "number") {
      const kn = s.sog * MS_TO_KN;
      this.sogSum += kn; this.sogN += 1;
      if (this.sogMax == null || kn > this.sogMax) { this.sogMax = kn; this.peakSogTs = s.ts; this.peakSogKn = kn; }
    }
    if (typeof s.heel === "number") {
      const deg = Math.abs(s.heel * RAD2DEG);
      this.heelSumAbs += deg; this.heelN += 1;
      if (this.heelMaxAbs == null || deg > this.heelMaxAbs) this.heelMaxAbs = deg;
    }
    if (typeof s.awa === "number") {
      const abs = Math.abs(s.awa * RAD2DEG);
      if (abs < 65) this.upwindN += 1;
      else if (abs < 110) this.reachN += 1;
      else this.downwindN += 1;
      this.polN += 1;
    }
    this.man.feed(s);   // Rev772: tacks and gybes
    if (typeof s.servoVolt === "number") {
      this.voltSum += s.servoVolt; this.voltN += 1;
      if (this.voltMin == null || s.servoVolt < this.voltMin) { this.voltMin = s.servoVolt; this.minVoltTs = s.ts; this.minVoltTracked = s.servoVolt; }
      // Sag counter: enter < 11.5, exit >= 11.5.
      if (s.servoVolt < 11.5 && !this.voltInSag) { this.voltInSag = true; this.voltSags += 1; }
      if (s.servoVolt >= 11.5 && this.voltInSag) { this.voltInSag = false; }
    }
    // Rev330 (Carlos, 2026-09-28): integrar consumo del piloto.
    // servoCurrent en Amps; dt entre samples típicamente ~1 s. Cap
    // el dt a 10 s para que un hueco largo en el JSONL no infle el
    // total como si hubiera habido corriente sostenida durante ese
    // gap. Solo integramos con dos samples consecutivos válidos.
    if (typeof s.servoCur === "number" && this.lastAmpTs != null) {
      const dtMs = s.ts - this.lastAmpTs;
      if (dtMs > 0 && dtMs < 10_000) {
        this.energyAhSum += s.servoCur * (dtMs / 3_600_000);
      }
    }
    if (typeof s.servoCur === "number") this.lastAmpTs = s.ts;
    if (s.engaged) this.engagedTicks += 1;
    if (s.mode) this.modeShareTicks[s.mode] = (this.modeShareTicks[s.mode] ?? 0) + 1;
    if (s.engaged && s.helm) this.helmTicks[s.helm] = (this.helmTicks[s.helm] ?? 0) + 1;
    // Distance: integrate great-circle between consecutive positions.
    if (typeof s.lat === "number" && typeof s.lon === "number") {
      if (this.lastLat != null && this.lastLon != null) {
        const dm = _haversineMeters(this.lastLat, this.lastLon, s.lat, s.lon);
        if (dm < 100) this.distanceMeters += dm; // skip GPS jumps > 100 m/s
      }
      this.lastLat = s.lat; this.lastLon = s.lon; this.lastPosTs = s.ts;
    }
    // Cap buffer size.
    if (this.buffer.length > 2000) this.buffer = this.buffer.slice(-2000);
  }

  stop(): TripSummary | null {
    if (!this.currentFile || this.startTs == null) return null;
    const endTs = Date.now();
    if (this.pausedSince != null) this.resume(endTs);
    const durMs = endTs - this.startTs - this._pausedTotal(endTs);
    // Guard: too short (< 60 s) or too few samples (< 60) - discard.
    // A short outing that autostate flagged for a moment is not a trip.
    // Rev553: same for one that never left the dock (< 0.1 nm).
    if (this.sampleCount < 60 || durMs < 60_000 || this.distanceMeters / 1852 < TRIP_MIN_DISTANCE_NM) {
      if (this.flushTimer) { clearInterval(this.flushTimer); this.flushTimer = null; }
      const file = this.currentFile;
      const sumFile = this.currentSummaryFile;
      this.buffer = [];
      try { fs.unlinkSync(file); } catch { /* silent */ }
      try { if (sumFile) fs.unlinkSync(sumFile); } catch { /* silent */ }
      this.log("info", `[trip] discarded ${this.currentId} (${this.sampleCount} samples in ${(durMs / 1000).toFixed(1)}s, ${(this.distanceMeters / 1852).toFixed(2)} nm)`);
      this._resetActive();
      return null;
    }
    // Terminal event line.
    this.buffer.push(JSON.stringify({
      type: "end",
      endTs,
      sampleCount: this.sampleCount,
    }));
    this.flush();
    if (this.flushTimer) { clearInterval(this.flushTimer); this.flushTimer = null; }
    const summary = this._buildSummary(endTs);
    try {
      if (this.currentSummaryFile) fs.writeFileSync(this.currentSummaryFile, JSON.stringify(summary, null, 2));
    } catch (e: any) {
      this.log("error", `trip summary write failed: ${e?.message || e}`);
    }
    this.log("info", `[trip] closed ${this.currentId} (${this.sampleCount} samples, ${summary.distanceNm.toFixed(1)} nm, ${this.man.counts().tacks} tacks, ${this.man.counts().gybes} gybes)`);
    this._resetActive();
    return summary;
  }

  // Rev516: shared by stop() and liveSummary().
  private _buildSummary(endTs: number): TripSummary {
    // Rev872: durationMs is the time underway; anchoredMs the rest.
    const durMs = Math.max(0, endTs - (this.startTs as number) - this._pausedTotal(endTs) - this.anchoredMs);
    return {
      id: this.currentId!,
      startTs: this.startTs as number,
      endTs,
      durationMs: durMs,
      ...(this.anchoredMs > 0 ? { anchoredMs: this.anchoredMs } : {}),
      distanceNm: this.distanceMeters / 1852,

      twsAvgKn: this.twsN > 0 ? this.twsSum / this.twsN : null,
      twsMaxKn: this.twsMax,
      awsAvgKn: this.awsN > 0 ? this.awsSum / this.awsN : null,
      awsMaxKn: this.awsMax,
      twaAvgDeg: this.twaN > 0 ? this.twaSum / this.twaN : null,

      sogAvgKn: this.sogN > 0 ? this.sogSum / this.sogN : null,
      sogMaxKn: this.sogMax,
      heelAvgDeg: this.heelN > 0 ? this.heelSumAbs / this.heelN : null,
      heelMaxDeg: this.heelMaxAbs,

      pctUpwind:   this.polN > 0 ? (this.upwindN   / this.polN) * 100 : null,
      pctReach:    this.polN > 0 ? (this.reachN    / this.polN) * 100 : null,
      pctDownwind: this.polN > 0 ? (this.downwindN / this.polN) * 100 : null,

      tacks: this.man.counts().tacks,
      gybes: this.man.counts().gybes,
      manoeuvres: this.man.events.slice(),
      ...(this.anchors.length ? { anchors: this.anchors.map((a) => ({ ...a })) } : {}),
      manoeuvresRev: MANOEUVRES_REV,

      voltAvgV: this.voltN > 0 ? this.voltSum / this.voltN : null,
      voltMinV: this.voltMin,
      voltSagsBelow115: this.voltSags,
      // Rev330 (Carlos, 2026-09-28): Ah consumidos durante el viaje.
      energyAh: this.energyAhSum > 0 ? this.energyAhSum : null,

      peakWindTs: this.peakWindTs,
      peakWindKn: this.peakWindKn,
      peakSogTs: this.peakSogTs,
      peakSogKn: this.peakSogKn,
      minVoltTs: this.minVoltTs,
      minVoltV: this.minVoltTracked,

      pctEngaged: this.allTicks > 0 ? (this.engagedTicks / this.allTicks) * 100 : 0,
      modeShare: Object.fromEntries(Object.entries(this.modeShareTicks).map(([k, v]) => [k, this.allTicks > 0 ? (v / this.allTicks) * 100 : 0])),
      ...(Object.keys(this.helmTicks).length ? { helmShare: Object.fromEntries(Object.entries(this.helmTicks).map(([k, v]) => [k, this.engagedTicks > 0 ? (v / this.engagedTicks) * 100 : 0])) } : {}),

      navStateAtStart: this.header?.navStateAtStart ?? "?",
      revision: this.header?.revision ?? "?",
      sampleCount: this.sampleCount,
      ...(this._pausedTotal(endTs) > 0 ? { pausedMs: this._pausedTotal(endTs) } : {}),
    };
  }

  /** Rev516 (Carlos 2026-10-19: "que lo que se está grabando de bitácora
   *  se pueda consultar mientras está navegando"): summary of the trip in
   *  progress from the same running stats stop() uses. */
  liveSummary(): (TripSummary & { live: true }) | null {
    if (!this.currentFile || this.startTs == null || !this.currentId) return null;
    return { ...this._buildSummary(Date.now()), live: true };
  }

  /** Rev516: write the pending samples so a download of the trip in
   *  progress carries the track up to now (buffer flushes every 30 s). */
  flushNow(): void { this.flush(); }

  private flush(): void {
    if (!this.currentFile || this.buffer.length === 0) return;
    const lines = this.buffer;
    this.buffer = [];
    try { fs.appendFileSync(this.currentFile, lines.join("\n") + "\n"); } catch (e: any) {
      // Rev538 (GPT review 4 #5): keep them for the next flush (bounded).
      this.buffer = lines.concat(this.buffer).slice(-5000);
      this.log("error", `trip flush failed: ${e?.message || e}`);
    }
  }

  private _resetActive(): void {
    this.currentFile = null;
    this.currentSummaryFile = null;
    this.currentId = null;
    this.header = null;
    this.startTs = null;
    this.sampleCount = 0;
    this.buffer = [];
    this.pausedSince = null;
    this.pausedMs = 0;
    this._resetStats();
  }

  private _resetStats(): void {
    this.twsSum = 0; this.twsN = 0; this.twsMax = null;
    this.awsSum = 0; this.awsN = 0; this.awsMax = null;
    this.twaSum = 0; this.twaN = 0;
    this.sogSum = 0; this.sogN = 0; this.sogMax = null;
    this.heelSumAbs = 0; this.heelN = 0; this.heelMaxAbs = null;
    this.upwindN = 0; this.reachN = 0; this.downwindN = 0; this.polN = 0;
    this.man = new ManoeuvreDetector();
    this.voltSum = 0; this.voltN = 0; this.voltMin = null;
    this.voltInSag = false; this.voltSags = 0;
    this.energyAhSum = 0; this.lastAmpTs = null;
    this.engagedTicks = 0; this.allTicks = 0;
    this.anchoredMs = 0; this.lastSampleTs = null;
    this.anchors = [];
    this.modeShareTicks = {};
    this.helmTicks = {};
    this.lastLat = null; this.lastLon = null; this.lastPosTs = 0;
    this.distanceMeters = 0;
    this.peakWindTs = null; this.peakWindKn = null;
    this.peakSogTs = null; this.peakSogKn = null;
    this.minVoltTs = null; this.minVoltTracked = null;
  }

  // -- listing / retrieval helpers --

  list(): { id: string; sizeBytes: number; hasSummary: boolean; name: string | null }[] {
    const out: { id: string; sizeBytes: number; hasSummary: boolean; name: string | null }[] = [];
    let names: string[] = [];
    try { names = fs.readdirSync(this.dir).filter((f) => f.startsWith("trip-") && f.endsWith(".jsonl")); } catch { return out; }
    for (const name of names) {
      const id = name.replace(/^trip-|\.jsonl$/g, "");
      const full = path.join(this.dir, name);
      try {
        const st = fs.statSync(full);
        const sumPath = path.join(this.dir, `trip-${id}.summary.json`);
        const hasSummary = fs.existsSync(sumPath);
        out.push({ id, sizeBytes: st.size, hasSummary, name: this.getName(id) });
      } catch { /* skip */ }
    }
    // Newest first.
    out.sort((a, b) => (a.id < b.id ? 1 : -1));
    return out;
  }

  // Rev327 (Carlos, 2026-09-28): user-friendly trip names. Persisted
  // as a sidecar `trip-<id>.name.txt` so the JSONL / summary stay
  // untouched — a rename is a single tiny write and a delete just
  // unlinks the sidecar alongside the other trip files.
  // Rev537 (Gemini review 4 #3): ids come from the URL; only the shape
  // this recorder creates (YYYYMMDD-HHMMSS-NNNNN) may become a path.
  private static validId(id: string): boolean { return /^[0-9]{8}-[0-9]{6}-[0-9]{5}$/.test(String(id)); }
  private _namePath(id: string): string {
    return path.join(this.dir, `trip-${id}.name.txt`);
  }
  getName(id: string): string | null {
    if (!TripRecorder.validId(id)) return null;
    try {
      const raw = fs.readFileSync(this._namePath(id), "utf8").trim();
      return raw.length > 0 ? raw : null;
    } catch { return null; }
  }
  renameTrip(id: string, rawName: string): { ok: boolean; name: string | null; error?: string } {
    // Sanitise: strip control chars, collapse whitespace, cap at 60.
    // Empty string clears the sidecar so we fall back to the date.
    const clean = String(rawName || "")
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1F\x7F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!TripRecorder.validId(id)) return { ok: false, name: null, error: "invalid trip id" };
    const namePath = this._namePath(id);
    try {
      if (clean.length === 0) {
        try { fs.unlinkSync(namePath); } catch { /* already absent */ }
        return { ok: true, name: null };
      }
      fs.writeFileSync(namePath, clean, "utf8");
      return { ok: true, name: clean };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false, name: null, error: msg };
    }
  }

  summary(id: string): TripSummary | null {
    if (this.currentId && id === this.currentId) return this.liveSummary();
    if (!TripRecorder.validId(id)) return null;
    const sumPath = path.join(this.dir, `trip-${id}.summary.json`);
    let sum: TripSummary | null = null;
    try { sum = JSON.parse(fs.readFileSync(sumPath, "utf8")) as TripSummary; } catch { return null; }
    // Rev772: trips counted with the old rule get their tacks and gybes
    // counted again from their samples, once, and saved.
    if (sum && sum.manoeuvresRev !== MANOEUVRES_REV) {
      try {
        const rows = fs.readFileSync(this.jsonlPath(id), "utf8").split("\n");
        const samples: any[] = [];
        for (const l of rows) { if (!l) continue; try { const r = JSON.parse(l); if (r && r.type === "sample") samples.push(r); } catch { /* skip */ } }
        const ev = detectManoeuvres(samples);
        sum.tacks = ev.filter((e) => e.kind === "tack").length;
        sum.gybes = ev.filter((e) => e.kind === "gybe").length;
        sum.manoeuvres = ev;
        sum.manoeuvresRev = MANOEUVRES_REV;
        const tmp = sumPath + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(sum, null, 2));
        fs.renameSync(tmp, sumPath);
      } catch { /* keep the old numbers */ }
    }
    return sum;
  }

  jsonlPath(id: string): string {
    // An invalid id maps to a name that never exists (callers 404 on it).
    return path.join(this.dir, TripRecorder.validId(id) ? `trip-${id}.jsonl` : "trip-invalid.jsonl");
  }

  deleteTrip(id: string): boolean {
    // Rev280 (audit T17): refuse to delete a trip that is currently
    // recording. Before, unlinking the active JSONL file left the
    // recorder with `currentId` still pointing at it; the next
    // sample recreated the file WITHOUT a header line, so the trip
    // was corrupted (no navStateAtStart, no gains, no revision).
    // Callers must first stop() the active trip if they really want
    // to remove it.
    if (this.currentId === id) return false;
    if (!TripRecorder.validId(id)) return false;
    try { fs.unlinkSync(path.join(this.dir, `trip-${id}.jsonl`)); } catch { /* file may be missing */ }
    try { fs.unlinkSync(path.join(this.dir, `trip-${id}.summary.json`)); } catch { /* silent */ }
    // Rev327: also drop the sidecar name if the sailor named the trip.
    try { fs.unlinkSync(this._namePath(id)); } catch { /* absent */ }
    return true;
  }

  directory(): string { return this.dir; }
}

function _haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
