import { EventEmitter } from "events";
import * as fs from "fs";
import { PypilotCatalog, monoMs } from "./pypilot-client";
import { FULL_CAPABILITIES, LinkCapabilities, PilotLink } from "./pilot-link";

// pypilot over NMEA 2000, through Signal K's NMEA 2000 connection, with the
// control schema of pypilot's N2K bridge (pypilot PR #319, n2k.py and
// n2k_control.py):
//
//   A. 126208 commands to 127237 Heading/Track Control: engage, standby
//      and the heading to steer (pypilot n2k.control 'steer').
//   B. 127502 presses of pypilot's switch bank: modes while engaged,
//      +-1/+-10, tack and jog ('steer', with n2k.switch.bank set).
//   C. 'PP:' text commands in 126998 for everything else: reads
//      ('monitor') and writes ('full'), and the catalog, read in chunks
//      of pypilot's 'values'.
//
// Values pypilot broadcasts in their own PGNs come only from those
// broadcasts, never from 'PP:' reads:
//   127250 imu.heading_lowpass   127251 imu.headingrate_lowpass
//   127257 imu.pitch, imu.roll   127245 rudder.angle (n2k.output.rudder)
//   130306 wind.direction, wind.speed (apparent, n2k.output.wind)
//   127237 ap.enabled, and ap.heading_command outside wind modes
//   127501 ap.enabled, and ap.mode while engaged
// Everything else is read with tagged 'PP:' commands at each watch's
// period, a few at a time and rate limited. During a virtual tack only the
// tack's own values are read, so they stay fresh enough to steer by.

export interface N2KClientOpts {
  /** the Signal K server: an event emitter for N2K in and out, with getPath */
  app: any;
  /** pypilot's N2K address, found automatically if not set */
  address?: number | null;
  /** where to keep the catalog between runs, so a restart doesn't wait for it */
  catalogCachePath?: string;
  /** most 'PP:' requests a second (each is about 20 frames) */
  maxRequestsPerSecond?: number;
  /** while this returns names, only they are read (writes still go first) */
  focusKeys?: () => readonly string[] | null;
  log?: (level: "debug" | "info" | "warn" | "error", msg: string) => void;
}

const CH_STANDBY = 1;
const CH_MODES: Record<string, number> = { compass: 2, gps: 3, nav: 4, wind: 5, "true wind": 6 };
const CH_MINUS1 = 7, CH_PLUS1 = 8, CH_MINUS10 = 9, CH_PLUS10 = 10;
const CH_TACK = 11, CH_TACK_PORT = 12, CH_TACK_STARBOARD = 13;
const CH_JOG_PORT = 14, CH_JOG_STARBOARD = 15;

const STEERING_MAIN = 0, STEERING_HEADING = 4, STEERING_TRACK = 5;
const STEERING_NAMES: Record<string, number> = {
  "Main Steering": 0, "Non-Follow-Up Device": 1, "Follow-Up Device": 2,
  "Heading Control Standalone": 3, "Heading Control": 4, "Track Control": 5,
};

const RAD = 180 / Math.PI;
const MS_TO_KN = 1.943844;

const OFFLINE_MS = 5000;          // pypilot sends 127237 and 127501 at 1 Hz
const READ_TIMEOUT_MS = 2500;     // pypilot answers reads within 2 s
const WRITE_TIMEOUT_MS = 1500;    // and writes within 0.5 s
const MAX_IN_FLIGHT = 4;          // of pypilot's 16 for every tool on the bus
const SETTINGS_PERIOD_S = 30;     // pypilot's own N2K settings
const FOCUS_PERIOD_S = 0.2;
const LONG_VALUE_PERIOD_S = 10;   // profiles, ap.modes...: they change by hand
const CATALOG_RETRY_S = 30;
const MAX_PRESSES = 20;
const TICK_MS = 25;
const SETTINGS = ["n2k.control", "n2k.switch.bank", "n2k.output.wind"];
const CONTROL_LEVELS = ["off", "monitor", "steer", "full"];

type Kind = "read" | "write" | "chunk";

interface Request {
  kind: Kind;
  command: string;
  name: string;
}

interface InFlight extends Request {
  tag: string;
  sent: number;
  timeout: number;
}

interface Watch {
  period: number;     // s; 0 for every change
  due: number;        // mono ms
  emitted: number;    // mono ms of the last 'value' event
}

// a decoded field by its canboat id, or its name in older servers
function field(evt: any, id: string, name: string): any {
  const f = evt.fields || {};
  return id in f ? f[id] : f[name];
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function hex(bytes: number[]): string {
  return bytes.map((b) => (b & 0xff).toString(16).padStart(2, "0")).join(",");
}

function isWind(mode: unknown): boolean {
  return typeof mode === "string" && mode.includes("wind");
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

export class N2KPypilotClient extends EventEmitter implements PilotLink {
  private opts: N2KClientOpts;
  private address: number | null;
  private lastHeard = 0;
  private online = false;
  private running = false;
  private allowWrites = true;
  private timer: NodeJS.Timeout | null = null;

  private catalog: PypilotCatalog = {};
  private lastValues: Record<string, unknown> = {};
  private lastValueMono: Record<string, number> = {};
  private lastValueSession: Record<string, number> = {};
  private lastValueSeq: Record<string, number> = {};
  private seq = 0;
  private session = 0;

  private watches = new Map<string, Watch>();
  // values carried by pypilot's broadcasts: name -> mono ms last received
  private fedAt: Record<string, number> = {};
  // focus reads: name -> mono ms last asked
  private focusAsked: Record<string, number> = {};
  private settingsDue = 0;
  private settingsQueue: string[] = [];
  // values too long for one 'PP:' answer, read in chunks and less often
  private longValues = new Set<string>();

  private writes: Request[] = [];
  private inFlight = new Map<string, InFlight>();
  private lastSent = 0;
  private tagCount = 0;

  // long values read in chunks: name -> what has arrived
  private chunks = new Map<string, { text: string; total: number }>();
  private catalogLoading = false;
  private catalogRetryAt = 0;

  private pendingTackDirection: string | null = null;
  private onN2K = (evt: any) => this.receive(evt);

  constructor(opts: N2KClientOpts) {
    super();
    this.opts = opts;
    this.address = typeof opts.address === "number" ? opts.address : null;
  }

  private log(level: "debug" | "info" | "warn" | "error", msg: string): void {
    (this.opts.log || (() => {}))(level, `[pypilot n2k] ${msg}`);
  }

  get connected(): boolean {
    return this.online;
  }

  get healthy(): boolean {
    return this.online && monoMs() - this.lastHeard <= OFFLINE_MS;
  }

  setAllowWrites(v: boolean): void {
    this.allowWrites = !!v;
  }

  getCatalog(): PypilotCatalog {
    return this.catalog;
  }

  getValues(): Record<string, unknown> {
    return this.lastValues;
  }

  getValueAgeMs(name: string): number | null {
    const t = this.lastValueMono[name];
    if (typeof t !== "number" || this.lastValueSession[name] !== this.session) return null;
    return Math.max(0, monoMs() - t);
  }

  getSensor(name: string, maxAgeMs: number): number | null {
    const v = num(this.lastValues[name]);
    const age = this.getValueAgeMs(name);
    return v !== null && age !== null && age <= maxAgeMs ? v : null;
  }

  getState(name: string): unknown {
    return this.lastValueSession[name] === this.session ? this.lastValues[name] : undefined;
  }

  receiptSeq(): number {
    return this.seq;
  }

  receivedSince(name: string, seq: number): boolean {
    const s = this.lastValueSeq[name];
    return typeof s === "number" && s > seq && this.lastValueSession[name] === this.session;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.opts.app.on("N2KAnalyzerOut", this.onN2K);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.log("info", "looking for pypilot on NMEA 2000");
  }

  stop(): void {
    this.pause();
    this.watches.clear();
    this.catalog = {};
    this.lastValues = {};
  }

  pause(): void {
    if (!this.running) return;
    this.running = false;
    this.opts.app.removeListener("N2KAnalyzerOut", this.onN2K);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.writes = [];
    this.inFlight.clear();
    if (this.online) this.goOffline("paused");
  }

  resume(): void {
    this.start();
  }

  watch(name: string, period: true | number | false = true): void {
    if (period === false) {
      this.watches.delete(name);
      return;
    }
    const p = period === true ? 0 : Math.max(0, period);
    const existing = this.watches.get(name);
    const now = monoMs();
    this.watches.set(name, {
      period: p,
      due: existing ? Math.min(existing.due, now + this.readPeriod(p) * 1000) : 0,
      emitted: existing ? existing.emitted : 0,
    });
  }

  // 'every change' still has to be polled for values pypilot doesn't broadcast
  private readPeriod(period: number, name?: string): number {
    return Math.max(name && this.longValues.has(name) ? LONG_VALUE_PERIOD_S : 0.5, period);
  }

  // ---- what pypilot lets us do -------------------------------------------

  private level(): string | null {
    const v = this.getState("n2k.control");
    return typeof v === "string" && CONTROL_LEVELS.includes(v) ? v : null;
  }

  private bank(): number | null {
    const v = num(this.getState("n2k.switch.bank"));
    return v !== null && v >= 0 ? Math.round(v) : null;
  }

  capabilities(): LinkCapabilities {
    const level = this.level();
    if (level === null) return FULL_CAPABILITIES;  // not read yet: let pypilot answer
    const steer = level === "steer" || level === "full";
    const full = level === "full";
    const bank = this.bank() !== null;
    const limits: string[] = [];
    if (!steer) {
      limits.push(`pypilot's n2k.control is '${level}': it can't be engaged or steered over NMEA 2000 (set it to 'steer' or 'full')`);
    } else if (!full) {
      limits.push("pypilot's n2k.control is 'steer': gains, profiles and other settings can't be changed over NMEA 2000 (set it to 'full')");
    }
    if (steer && !bank && !full) {
      limits.push("pypilot's n2k.switch.bank isn't set: no +-1/+-10, tack or mode changes while engaged");
    }
    if (this.getState("n2k.output.wind") === false) {
      limits.push("pypilot's n2k.output.wind is off: the wind is read slowly, so the close-hauled helper is limited");
    }
    return {
      engage: steer,
      standby: level !== "off",
      mode: full || (steer && bank),
      setTarget: full || (steer && !isWind(this.lastValues["ap.mode"])),
      nudge: full || (steer && bank),
      tack: full || (steer && bank),
      settings: full,
      limits,
    };
  }

  // ---- writes ------------------------------------------------------------

  set(name: string, value: unknown): boolean {
    if (!this.allowWrites) {
      this.log("warn", `set '${name}' skipped: writes disabled by plugin config`);
      return false;
    }
    if (!this.healthy || this.address === null) {
      this.log("warn", `set '${name}' skipped: pypilot not heard on NMEA 2000`);
      return false;
    }
    try {
      if (this.setPrimary(name, value)) return true;
      const level = this.level();
      if (level !== null && level !== "full") {
        this.log("warn", `set '${name}' skipped: pypilot's n2k.control is '${level}', and settings need 'full'`);
        return false;
      }
      this.writes.push({ kind: "write", name, command: `${name}=${JSON.stringify(value)}` });
      return true;
    } catch (e: any) {
      this.log("warn", `set '${name}' failed: ${e?.message || e}`);
      return false;
    }
  }

  // The primary controls, sent as standard PGNs. False if this write isn't
  // one, or pypilot wouldn't take it that way: it then goes as 'PP:'.
  private setPrimary(name: string, value: unknown): boolean {
    const level = this.level();
    const steer = level === null || level === "steer" || level === "full";
    const bank = this.bank();
    const mode = this.lastValues["ap.mode"];
    const enabled = this.lastValues["ap.enabled"] === true;
    if (name === "ap.enabled" && typeof value === "boolean") {
      if (!value) {
        // standby is honoured at every level but 'off'
        if (bank !== null && steer) this.press(CH_STANDBY);
        else this.command127237(STEERING_MAIN, null);
        return true;
      }
      if (!steer) return false;
      if (bank !== null && typeof mode === "string" && mode in CH_MODES) {
        this.press(CH_MODES[mode]);  // engage, in the current mode
      } else {
        // pypilot keeps its mode, except nav, which needs track control
        this.command127237(mode === "nav" ? STEERING_TRACK : STEERING_HEADING, null);
      }
      return true;
    }
    if (!steer) return false;
    if (name === "ap.mode" && typeof value === "string" && enabled && bank !== null && value in CH_MODES) {
      this.press(CH_MODES[value]);  // engaged: changes mode, keeping the course
      return true;
    }
    if (name === "ap.heading_command" && typeof value === "number" && !isWind(mode)) {
      // pypilot refuses headings in wind modes over 127237: they're wind angles
      this.command127237(null, value);
      return true;
    }
    if (name === "ap.tack.direction" && bank !== null && typeof value === "string") {
      this.pendingTackDirection = value;  // sent with the tack's begin
      return true;
    }
    if (name === "ap.tack.state" && value === "begin" && bank !== null) {
      const dir = this.pendingTackDirection;
      this.pendingTackDirection = null;
      this.press(dir === "port" ? CH_TACK_PORT : dir === "starboard" ? CH_TACK_STARBOARD : CH_TACK);
      return true;
    }
    if (name === "servo.command" && typeof value === "number" && bank !== null && !enabled) {
      // manual steering: jog pulses that end on pypilot's own timer
      if (value !== 0) this.press(value < 0 ? CH_JOG_STARBOARD : CH_JOG_PORT);
      return true;
    }
    return false;
  }

  adjustHeading(degrees: number): boolean {
    const level = this.level();
    if (this.bank() === null || (level !== null && level !== "steer" && level !== "full") ||
        !this.healthy || !this.allowWrites || !Number.isInteger(degrees)) {
      return false;
    }
    // +1 turns 1 degree to starboard, which lowers a wind angle
    const turn = isWind(this.lastValues["ap.mode"]) ? -degrees : degrees;
    const tens = Math.trunc(turn / 10);
    const ones = turn - tens * 10;
    if (Math.abs(tens) + Math.abs(ones) > MAX_PRESSES) return false;
    // relative presses add up in pypilot however quickly they arrive
    for (let i = 0; i < Math.abs(tens); i++) this.press(tens > 0 ? CH_PLUS10 : CH_MINUS10);
    for (let i = 0; i < Math.abs(ones); i++) this.press(ones > 0 ? CH_PLUS1 : CH_MINUS1);
    return true;
  }

  // ---- N2K out -------------------------------------------------------------

  private send(pgn: number, destination: number, data: number[]): void {
    // the server puts in its own source address and splits fast packets
    const msg = `${new Date().toISOString()},3,${pgn},0,${destination},${data.length},${hex(data)}`;
    this.opts.app.emit("nmea2000out", msg);
  }

  // 126208 Command group function writing fields of pgn: [index, value bytes]
  private command(pgn: number, params: Array<[number, number[]]>): void {
    if (this.address === null) throw new Error("pypilot not found on NMEA 2000");
    const data = [0x01, pgn & 0xff, (pgn >> 8) & 0xff, (pgn >> 16) & 0xff, 0xf8, params.length];
    for (const [index, value] of params) data.push(index, ...value);
    this.send(126208, this.address, data);
  }

  private command127237(steering: number | null, degrees: number | null): void {
    const params: Array<[number, number[]]> = [];
    if (steering !== null) params.push([5, [steering]]);
    if (degrees !== null) {
      const raw = Math.round(((((degrees % 360) + 360) % 360) / RAD) / 0.0001);
      params.push([11, [raw & 0xff, (raw >> 8) & 0xff]]);
    }
    this.command(127237, params);
  }

  // 127502: one channel ON then OFF, as a momentary key
  private press(channel: number): void {
    const bank = this.bank();
    if (bank === null) throw new Error("pypilot's n2k.switch.bank is not set");
    for (const state of [1, 0]) {
      const bits = new Array(7).fill(0xff);  // 'no change' on every other channel
      const i = channel - 1;
      bits[i >> 2] = (bits[i >> 2] & ~(3 << ((i & 3) * 2)) & 0xff) | (state << ((i & 3) * 2));
      this.send(127502, 255, [bank, ...bits]);
    }
  }

  private sendText(request: Request, now: number): void {
    const tag = `sk${this.tagCount++ % 10000}`;
    const text = Buffer.from(`PP#${tag}:${request.command}`, "ascii");
    this.command(126998, [[1, [text.length + 2, 1, ...text]]]);  // LAU string
    this.inFlight.set(tag, {
      ...request, tag, sent: now,
      timeout: now + (request.kind === "write" ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS),
    });
    this.lastSent = now;
  }

  // ---- scheduling ------------------------------------------------------------

  private goOffline(reason: string): void {
    this.online = false;
    this.session++;
    this.inFlight.clear();
    this.chunks.clear();
    this.catalogLoading = false;
    this.log("warn", reason);
    this.emit("disconnect", reason);
  }

  private tick(): void {
    const now = monoMs();
    if (this.online && now - this.lastHeard > OFFLINE_MS) {
      if (typeof this.opts.address !== "number") this.address = null;  // may come back elsewhere
      this.goOffline("pypilot not heard on NMEA 2000");
    }
    if (!this.online) return;
    for (const [tag, r] of this.inFlight) {
      if (now < r.timeout) continue;
      this.inFlight.delete(tag);
      // a lost answer: a chunk is simply asked again, from where it was
      this.log("debug", `no answer to PP:${r.command}`);
    }
    if (this.inFlight.size >= MAX_IN_FLIGHT) return;
    const gap = 1000 / (this.opts.maxRequestsPerSecond || 12);
    if (now - this.lastSent < gap) return;
    const next = this.nextRequest(now);
    if (!next) return;
    try {
      this.sendText(next, now);
    } catch (e: any) {
      this.log("warn", e?.message || String(e));
    }
  }

  private asking(name: string): boolean {
    for (const r of this.inFlight.values()) if (r.name === name) return true;
    return false;
  }

  // a broadcast carries it, recently enough for this period
  private fed(name: string, periodS: number, now: number): boolean {
    const t = this.fedAt[name];
    return typeof t === "number" && now - t < periodS * 1000 + 1000;
  }

  private nextRequest(now: number): Request | null {
    if (this.writes.length) return this.writes.shift() as Request;

    const focus = this.opts.focusKeys?.() || null;
    if (focus && focus.length) {
      // a virtual tack: only its values, the one asked longest ago first
      let best: string | null = null;
      let bestAsked = Infinity;
      for (const name of focus) {
        if (this.fed(name, FOCUS_PERIOD_S, now) || this.asking(name)) continue;
        const asked = this.focusAsked[name] || 0;
        if (now - asked >= FOCUS_PERIOD_S * 1000 && asked < bestAsked) {
          best = name;
          bestAsked = asked;
        }
      }
      if (best === null) return null;
      this.focusAsked[best] = now;
      return { kind: "read", name: best, command: best };
    }

    if (now >= this.settingsDue) {
      this.settingsDue = now + SETTINGS_PERIOD_S * 1000;
      this.settingsQueue = SETTINGS.slice();
    }
    const setting = this.settingsQueue.findIndex((n) => !this.asking(n));
    if (setting >= 0) {
      const name = this.settingsQueue.splice(setting, 1)[0];
      return { kind: "read", name, command: name };
    }

    // the watch due longest ago, skipping values pypilot's broadcasts carry
    let best: string | null = null;
    let bestDue = Infinity;
    for (const [name, w] of this.watches) {
      const period = this.readPeriod(w.period, name);
      if (this.fed(name, period, now)) {
        w.due = this.fedAt[name] + period * 1000;
        continue;
      }
      if (w.due <= now && w.due < bestDue && !this.asking(name)) {
        best = name;
        bestDue = w.due;
      }
    }
    if (best !== null) {
      const w = this.watches.get(best)!;
      w.due = now + this.readPeriod(w.period, best) * 1000;
      // a long value is read in chunks from the start
      if (this.longValues.has(best)) {
        if (!this.chunks.has(best)) this.chunks.set(best, { text: "", total: -1 });
        return { kind: "chunk", name: best, command: `${best}@0` };
      }
      return { kind: "read", name: best, command: best };
    }

    // long values, the catalog last
    for (const [name, c] of this.chunks) {
      if (name === "values" || this.asking(name)) continue;
      return { kind: "chunk", name, command: `${name}@${c.text.length}` };
    }
    if (this.catalogLoading && !this.asking("values") && now >= this.catalogRetryAt) {
      const c = this.chunks.get("values") || { text: "", total: -1 };
      this.chunks.set("values", c);
      return { kind: "chunk", name: "values", command: `values@${c.text.length}` };
    }
    return null;
  }

  // ---- N2K in --------------------------------------------------------------

  private isPyPilot(src: number): boolean {
    const sources = this.opts.app.getPath?.("/sources") || {};
    return Object.values(sources).some((provider: any) => {
      const n2k = provider && typeof provider === "object" && provider[String(src)]?.n2k;
      return !!n2k && [n2k.modelId, n2k.manufacturerInformation, n2k.productName].some(
        (s: unknown) => typeof s === "string" && /pypilot/i.test(s));
    });
  }

  private receive(evt: any): void {
    if (!evt || typeof evt.pgn !== "number") return;
    if (this.address === null) {
      // only pypilot sends these three; a compass also sends 127250
      if (![127237, 127501, 126998].includes(evt.pgn) || !this.isPyPilot(evt.src)) return;
      this.address = evt.src;
      this.log("info", `pypilot found at N2K address ${this.address}`);
    }
    if (evt.src !== this.address) return;
    const now = monoMs();
    // pypilot's bridge stops its status and sensor PGNs when pypilot goes
    // quiet, but still answers PP: commands, with ERR when pypilot doesn't:
    // that is the bridge alive, not pypilot
    const d2 = evt.pgn === 126998 ? field(evt, "installationDescription2", "Installation Description #2") : null;
    if (typeof d2 === "string" && /^#\w+ ERR/.test(d2)) {
      if (this.online) this.textResult(d2, now);
      return;
    }
    this.lastHeard = now;
    if (!this.online) {
      this.online = true;
      this.session++;
      this.settingsDue = 0;
      this.emit("connect");
      this.loadCatalog();
    }
    switch (evt.pgn) {
      case 127250: {
        const h = num(field(evt, "heading", "Heading"));
        if (h !== null) this.feed("imu.heading_lowpass", round((((h * RAD) % 360) + 360) % 360, 2), now);
        break;
      }
      case 127251: {
        const r = num(field(evt, "rate", "Rate"));
        if (r !== null) this.feed("imu.headingrate_lowpass", round(r * RAD, 3), now);
        break;
      }
      case 127257: {
        const p = num(field(evt, "pitch", "Pitch"));
        const r = num(field(evt, "roll", "Roll"));
        if (p !== null) this.feed("imu.pitch", round(p * RAD, 2), now);
        if (r !== null) this.feed("imu.roll", round(r * RAD, 2), now);
        break;
      }
      case 127245: {
        const pos = num(field(evt, "position", "Position"));
        // pypilot's rudder is +ve to port, N2K's to starboard
        if (pos !== null) this.feed("rudder.angle", round(-pos * RAD, 2), now);
        break;
      }
      case 130306: {
        const ref = field(evt, "reference", "Wind Reference");
        const a = num(field(evt, "windAngle", "Wind Angle"));
        const s = num(field(evt, "windSpeed", "Wind Speed"));
        if (ref !== "Apparent" && ref !== 2) break;
        if (a !== null) {
          const deg = ((((a * RAD) % 360) + 540) % 360) - 180;  // pypilot's -180..180
          this.feed("wind.direction", round(deg, 2), now);
        }
        if (s !== null) this.feed("wind.speed", round(s * MS_TO_KN, 2), now);
        break;
      }
      case 127501: {
        const bank = this.bank();
        if (bank === null || field(evt, "instance", "Instance") !== bank) break;
        const on = (ch: number) => field(evt, `indicator${ch}`, `Indicator${ch}`) === "On";
        const enabled = !on(CH_STANDBY);
        this.feed("ap.enabled", enabled, now);
        for (const mode in CH_MODES) {
          if (enabled && on(CH_MODES[mode])) this.feed("ap.mode", mode, now);  // only shown engaged
        }
        break;
      }
      case 127237: {
        let steering = field(evt, "steeringMode", "Steering Mode");
        if (typeof steering === "string") steering = STEERING_NAMES[steering];
        if (typeof steering === "number") this.feed("ap.enabled", steering !== STEERING_MAIN, now);
        // in wind modes this is the equivalent compass heading, not the wind angle
        const hts = num(field(evt, "headingToSteerCourse", "Heading-To-Steer (Course)"));
        const mode = this.lastValues["ap.mode"];
        if (hts !== null && typeof mode === "string" && !isWind(mode)) {
          this.feed("ap.heading_command", round(hts * RAD, 2), now);
        }
        break;
      }
      case 126998: {
        const d2 = field(evt, "installationDescription2", "Installation Description #2");
        if (typeof d2 === "string") this.textResult(d2, now);
        break;
      }
    }
  }

  private feed(name: string, value: unknown, now: number): void {
    this.fedAt[name] = now;
    this.value(name, value, now);
  }

  // Every receipt is stamped, changed or not: ages and echoes depend on it.
  // 'value' is emitted only for watched values, as pypilot_web sends only
  // those: on a change, and at the watch's period.
  private value(name: string, value: unknown, now: number): void {
    const previous = this.lastValues[name];
    const changed = JSON.stringify(previous) !== JSON.stringify(value);
    if (changed && name === "ap.mode" && isWind(value) && !isWind(previous)) {
      // 127237 carries a compass heading, not the new mode's wind angle:
      // read the heading command now rather than trust the last broadcast
      delete this.fedAt["ap.heading_command"];
      const w = this.watches.get("ap.heading_command");
      if (w) w.due = 0;
    }
    this.lastValues[name] = value;
    this.lastValueMono[name] = now;
    this.lastValueSession[name] = this.session;
    this.lastValueSeq[name] = ++this.seq;
    const w = this.watches.get(name);
    if (!w || (!changed && !(w.period > 0 && now - w.emitted >= w.period * 1000))) return;
    w.emitted = now;
    this.emit("value", name, value);
  }

  private textResult(d2: string, now: number): void {
    const m = /^#(\w+) /.exec(d2);
    const request = m ? this.inFlight.get(m[1]) : undefined;
    if (!m || !request) return;  // another tool's, or one we gave up on
    this.inFlight.delete(m[1]);
    this.emit("pong", now - request.sent);
    const result = d2.slice(m[0].length);
    if (result.startsWith("ERR")) {
      this.log("debug", `PP:${request.command}: ${result}`);
      if (request.kind === "chunk") this.chunkFailed(request.name, now);
      return;
    }
    const body = result.startsWith("OK ") ? result.slice(3) : result;
    const eq = body.indexOf("=");
    if (eq < 0) return;
    const header = body.slice(0, eq);
    const text = body.slice(eq + 1);
    if (request.kind === "chunk") {
      this.chunk(request.name, header, text, now);
      return;
    }
    if (header !== request.name) return;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      // truncated: read the whole of it in chunks, now and from now on
      this.longValues.add(request.name);
      if (!this.chunks.has(request.name)) this.chunks.set(request.name, { text: "", total: -1 });
      return;
    }
    this.value(request.name, value, now);
  }

  // pypilot refused it: the catalog is tried again later, anything else
  // at its next read
  private chunkFailed(name: string, now: number): void {
    this.chunks.delete(name);
    if (name === "values") this.catalogRetryAt = now + CATALOG_RETRY_S * 1000;
  }

  private chunk(name: string, header: string, text: string, now: number): void {
    const c = this.chunks.get(name);
    const m = /^(.+)@(\d+)\/(\d+)$/.exec(header);
    if (!c || !m || m[1] !== name) return;
    const offset = Number(m[2]);
    const total = Number(m[3]);
    if (offset !== c.text.length || (c.total >= 0 && total !== c.total)) {
      c.text = "";  // changed while reading: start again
      c.total = -1;
      return;
    }
    c.total = total;
    c.text += text;
    if (c.text.length < total) return;
    this.chunks.delete(name);
    let value: unknown;
    try {
      value = JSON.parse(c.text);
    } catch (e: any) {
      this.log("warn", `${name} parse failed: ${e?.message || e}`);
      if (name === "values") this.catalogRetryAt = now + CATALOG_RETRY_S * 1000;
      return;
    }
    if (name === "values") this.catalogRead(value as PypilotCatalog);
    else this.value(name, value, now);
  }

  // ---- catalog -------------------------------------------------------------

  private loadCatalog(): void {
    if (!Object.keys(this.catalog).length && this.opts.catalogCachePath) {
      try {
        const cached = JSON.parse(fs.readFileSync(this.opts.catalogCachePath, "utf8"));
        if (cached && typeof cached === "object") {
          this.catalog = cached;
          this.log("info", `catalog from cache: ${Object.keys(cached).length} vars`);
          this.emit("catalog", this.catalog, { isDelta: false, newKeys: Object.keys(cached) });
        }
      } catch { /* no cache yet */ }
    }
    this.chunks.delete("values");
    this.catalogLoading = true;
    this.catalogRetryAt = 0;
  }

  private catalogRead(fresh: PypilotCatalog): void {
    this.catalogLoading = false;
    if (!fresh || typeof fresh !== "object") return;
    const hadKeys = Object.keys(this.catalog).length > 0;
    const newKeys = Object.keys(fresh).filter((k) => !(k in this.catalog));
    const changed = JSON.stringify(fresh) !== JSON.stringify(this.catalog);
    this.catalog = fresh;
    this.log("info", `catalog read: ${Object.keys(fresh).length} vars`);
    if (this.opts.catalogCachePath) {
      try { fs.writeFileSync(this.opts.catalogCachePath, JSON.stringify(fresh)); } catch { /* best effort */ }
    }
    if (!hadKeys) this.emit("catalog", this.catalog, { isDelta: false, newKeys });
    else if (changed) this.emit("catalog", this.catalog, { isDelta: true, newKeys });
  }
}
