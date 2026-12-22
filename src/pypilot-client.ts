import { EventEmitter } from "events";
import { io, Socket } from "socket.io-client";
import type { PilotLink } from "./pilot-link";

// Protocol note (confirmed from pypilot upstream `web/static/pypilot_control.js`,
// version bundled with TinyPilot images through 2026):
//
//   Client -> server (socket.io v2/v3/v4 - autodetected by the client):
//     socket.emit('pypilot', 'name=<json_value>')          // WRITE
//     socket.emit('pypilot', 'watch={"name":<period>}')    // SUBSCRIBE
//     socket.emit('ping')                                  // latency
//     socket.emit('language', '<lang>')                    // i18n (unused here)
//
//   Server -> client:
//     socket.on('pypilot_values',   json_string_of_catalog)
//         First delivery after connect carries the full catalog. Subsequent
//         deliveries (typically during boot while the calibration subsystem
//         is still loading) can arrive and carry ONLY the newly-appeared
//         keys - so consumers MUST merge, not replace. Confirmed by Sean
//         D'Epagnier in issue #2 of this repo.
//     socket.on('pypilot',          json_string_of_updates)   // updates dict
//     socket.on('pypilot_disconnect')                         // pypilot core gone
//     socket.on('pong')                                       // latency reply
//
// `watch` period value semantics:
//     true        -> deliver on every change
//     <number>    -> poll at N seconds
//     false       -> cancel

/** Rev812: monotonic milliseconds (immune to wall clock jumps). */
export function monoMs(): number { return Number(process.hrtime.bigint() / 1_000_000n); }

export type PypilotCatalog = Record<string, PypilotVarMeta>;

export interface PypilotVarMeta {
  type?: string;
  min?: number;
  max?: number;
  units?: string;
  choices?: string[];
  profiled?: boolean;
  AutopilotGain?: boolean;
  persistent?: boolean;
  [k: string]: unknown;
}

export interface PypilotClientOpts {
  host: string;
  port: number;
  reconnectDelayMs?: number;
  log?: (level: "debug" | "info" | "warn" | "error", msg: string) => void;
}

/**
 * Talks to pypilot_web on TinyPilot / classic pypilot install.
 * Emits:
 *   'connect'                                  socket.io session established
 *   'disconnect'      (reason)                 transport dropped
 *   'catalog'         (catalog, {isDelta})     merged catalog after each
 *                                              `pypilot_values` delivery;
 *                                              isDelta=false on first arrival,
 *                                              true on any subsequent delivery
 *                                              carrying only new keys
 *   'value'           (name, val)              each key parsed from a `pypilot` event
 *   'pypilot_offline'                          pypilot core reported gone
 *   'pong'            (latencyMs)              ping reply
 */
export class PypilotClient extends EventEmitter implements PilotLink {
  private socket: Socket | null = null;
  private opts: Required<PypilotClientOpts>;
  private catalog: PypilotCatalog = {};
  private lastValues: Record<string, unknown> = {};
  /** Rev695: when each value last arrived (ms). */
  private lastValueTs: Record<string, number> = {};
  // Rev812 (safety audit 2026-11-28): every value carries WHEN it arrived on
  // a monotonic clock (a wall clock jump cannot make it look fresh), in WHICH
  // connection session (a value from before a reconnect or a core restart is
  // not current state) and its receipt number (an echo must arrive AFTER the
  // order it confirms).
  private lastValueMono: Record<string, number> = {};
  private lastValueSession: Record<string, number> = {};
  private lastValueSeq: Record<string, number> = {};
  private session = 0;
  private seq = 0;
  private watches: Record<string, true | number> = {};
  private pingTimer: NodeJS.Timeout | null = null;
  private pingStartMs = 0;
  // Rev257 (Carlos): timestamp of last received pong. socket.connected
  // stays true for the ~5-10 s it takes socket.io's TCP heartbeat to
  // notice a dead peer, and any set() during that window writes into
  // the void yet succeeds. Track the last real pong and use it as a
  // stricter liveness check in set().
  private lastPongMs: number | null = null;
  private closed = false;
  // Rev271 (audit R03): pypilot_web can stay alive with the core dead
  // (`pypilot_disconnect` event). Track it as sticky state — only a
  // positive signal from the core clears it. A fresh pong from
  // pypilot_web alone does NOT confirm the core is back.
  private coreOffline = false;
  // Rev271 (audit R05): single gate honoured by set(). Provider,
  // action handlers and momentary switches all route their writes
  // through here, so this covers them all.
  private allowWrites = true;

  constructor(opts: PypilotClientOpts) {
    super();
    this.opts = {
      host: opts.host,
      port: opts.port,
      reconnectDelayMs: opts.reconnectDelayMs ?? 3000,
      log: opts.log ?? (() => {}),
    };
  }

  get connected(): boolean {
    return !!this.socket && this.socket.connected;
  }

  /**
   * Rev258 (Carlos): stricter than `connected`. Same guard set() uses.
   * `socket.connected` remains true for the ~5-10 s that TCP heartbeat
   * takes to notice a dead peer; during that window the peer is dead
   * for practical purposes but naive checks say "healthy". This
   * getter returns FALSE as soon as we have gone > 8 s without a pong.
   */
  get healthy(): boolean {
    if (!this.socket || !this.socket.connected) return false;
    // Rev271 (audit R03): pong from pypilot_web is not proof the core
    // is alive; the sticky coreOffline flag must clear first.
    if (this.coreOffline) return false;
    if (this.lastPongMs == null) return true;   // still in grace window
    // Rev277 (Carlos QA): tighter pong window (5 s, was 8 s) so a
    // dead pypilot socket flips false in half the previous time. Two
    // missed 2 s ping cycles are enough to raise the flag.
    return Date.now() - this.lastPongMs <= 5000;
  }

  // Rev271 (audit R05): honoured by set(). sendWatch (subscription
  // control) is not gated because subscriptions are read-only from
  // pypilot's perspective.
  setAllowWrites(v: boolean): void {
    this.allowWrites = !!v;
  }

  getCatalog(): PypilotCatalog {
    return this.catalog;
  }

  getValues(): Record<string, unknown> {
    return this.lastValues;
  }

  /** Rev695: ms since `name` last arrived, or null if never.
   *  Rev812: monotonic, never negative, and null for a value received in an
   *  earlier connection session (before a reconnect or a core restart). */
  getValueAgeMs(name: string): number | null {
    const t = this.lastValueMono[name];
    if (typeof t !== "number" || this.lastValueSession[name] !== this.session) return null;
    return Math.max(0, monoMs() - t);
  }

  /** Rev812: a sensor reading for a decision - a finite number received in
   *  this session at most `maxAgeMs` ago, else null. Never a boolean or a
   *  string coerced to a number. */
  getSensor(name: string, maxAgeMs: number): number | null {
    const v = this.lastValues[name];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    const age = this.getValueAgeMs(name);
    return age != null && age <= maxAgeMs ? v : null;
  }

  /** Rev812: current state (mode, enabled, command, profile...): pypilot only
   *  sends it when it changes, so a quiet value is valid however old - but
   *  only if it arrived in THIS session. Undefined otherwise. */
  getState(name: string): unknown {
    return this.lastValueSession[name] === this.session ? this.lastValues[name] : undefined;
  }

  /** Rev812: receipt counter. Take it before an order; `receivedSince` then
   *  tells an echo that arrived after the order from a value already cached. */
  receiptSeq(): number { return this.seq; }
  receivedSince(name: string, seq: number): boolean {
    const s = this.lastValueSeq[name];
    return typeof s === "number" && s > seq && this.lastValueSession[name] === this.session;
  }

  start(): void {
    // Guard against double-start. Previously an accidental restart could
    // leave TWO sockets to pypilot_web spinning at the same time.
    if (this.socket) {
      this.opts.log("warn", "[pypilot] start() called but socket already exists - no-op");
      return;
    }
    this.closed = false;
    const url = `http://${this.opts.host}:${this.opts.port}`;
    this.opts.log("info", `[pypilot] connecting socket.io to ${url}`);
    this.socket = io(url, {
      // Rev450 (issue #3, @altarceyhun): pypilot 0.71 ships a stricter
      // Flask-SocketIO + Python-Engine.IO combo where the direct WS
      // handshake fails (polling + upgrade handshake works, bare WS
      // does not). pypilot <= 0.56 accepts both orders. Starting with
      // polling and letting socket.io upgrade to websocket after the
      // handshake is the vendor-recommended default and keeps 0.71 +
      // 0.56 both working.
      transports: ["polling", "websocket"],
      // Rev66 / 2.0.4: infinite reconnect attempts. The old 30-attempt
      // ceiling meant a long-ish outage (say a Pi reboot that takes 45 s +
      // a couple of socket.io backoff cycles) could exhaust the counter
      // and leave the socket "closed forever" - the only recovery was
      // toggling the plugin in SK Admin. With infinite retries plus the
      // 30 s cap on backoff delay, the client keeps trying at most every
      // 30 s until pypilot_web comes back on its own or the watchdog in
      // index.ts triggers a hard pause+resume.
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: this.opts.reconnectDelayMs,
      reconnectionDelayMax: 30000,
      timeout: 10000,
      autoConnect: true,
    });
    this.socket.on("connect", () => {
      this.session++;   // Rev812: values from the previous connection are not current
      this.opts.log("info", `[pypilot] socket.io connected id=${this.socket?.id}`);
      // Rev257: give the freshly-connected socket a grace window
      // before the pong-based liveness check can reject writes.
      this.lastPongMs = Date.now();
      this.emit("connect");
      // Rev277 (Carlos QA): fire an active ping immediately on the
      // freshly-established socket rather than waiting for the next
      // interval tick (~2 s). A live pypilot_web pongs back in
      // milliseconds; that pong lands as a value-carrying `pypilot`
      // event soon after (subscriptions re-armed below), which is the
      // fastest way to clear coreOffline. Shaves ~2-3 s off the "back
      // online" transition Carlos reported.
      try {
        this.pingStartMs = Date.now();
        this.socket?.emit("ping");
      } catch { /* defensive */ }
      // Re-apply watches after reconnect so subscriptions survive drops.
      for (const [name, period] of Object.entries(this.watches)) {
        this.sendWatch(name, period);
      }
      this.startPing();
    });
    this.socket.on("disconnect", (reason: string) => {
      this.opts.log("warn", `[pypilot] disconnected: ${reason}`);
      this.session++;   // Rev812
      this.stopPing();
      this.emit("disconnect", reason);
    });
    this.socket.on("connect_error", (err: Error) => {
      this.opts.log("warn", `[pypilot] connect_error: ${err.message}`);
    });
    this.socket.on("pypilot_values", (msg: unknown) => {
      try {
        const raw = typeof msg === "string" ? JSON.parse(msg) : msg;
        const incoming = raw as PypilotCatalog;
        // Rev271 (audit R03): catalog arrival is positive evidence the
        // core is talking. Clear the sticky offline flag.
        if (incoming && Object.keys(incoming).length > 0 && this.coreOffline) {
          this.coreOffline = false;
          this.opts.log("info", "[pypilot] core back online (catalog received)");
          this.emit("pypilot_online");
        }
        const hadKeys = Object.keys(this.catalog).length;
        // Rev63 / 2.0.0 (issue #2, Sean D'Epagnier): merge instead of
        // replace. Second and subsequent `pypilot_values` deliveries carry
        // only the newly-appeared keys, typically as pypilot's calibration
        // subsystem finishes loading a few seconds after core.
        const newKeys: string[] = [];
        for (const [k, v] of Object.entries(incoming)) {
          if (!(k in this.catalog)) newKeys.push(k);
          this.catalog[k] = v;
        }
        const isDelta = hadKeys > 0;
        this.opts.log(
          "info",
          `[pypilot] catalog ${isDelta ? "delta" : "initial"}: +${newKeys.length} new / ${Object.keys(this.catalog).length} total`
        );
        this.emit("catalog", this.catalog, { isDelta, newKeys });
      } catch (e: any) {
        this.opts.log("error", `[pypilot] catalog parse failed: ${e?.message || e}`);
      }
    });
    this.socket.on("pypilot", (msg: unknown) => {
      try {
        const dict = typeof msg === "string" ? JSON.parse(msg) : msg;
        if (!dict || typeof dict !== "object") return;
        // Rev271 (audit R03): live updates from the core are also
        // positive evidence it is online. Clear sticky offline.
        if (this.coreOffline && Object.keys(dict).length > 0) {
          this.coreOffline = false;
          this.opts.log("info", "[pypilot] core back online (values received)");
          this.emit("pypilot_online");
        }
        for (const [name, value] of Object.entries(dict)) {
          this.lastValues[name] = value;
          this.lastValueTs[name] = Date.now();
          this.lastValueMono[name] = monoMs();
          this.lastValueSession[name] = this.session;
          this.lastValueSeq[name] = ++this.seq;
          this.emit("value", name, value);
        }
      } catch (e: any) {
        this.opts.log("debug", `[pypilot] pypilot msg parse failed: ${e?.message || e}`);
      }
    });
    this.socket.on("pypilot_disconnect", () => {
      this.opts.log("warn", "[pypilot] pypilot core reported offline");
      // Rev271 (audit R03): sticky. Cleared only by catalog/values
      // arriving from the core — never by socket pings alone.
      this.coreOffline = true;
      this.session++;   // Rev812: what the core said before is not current state
      this.emit("pypilot_offline");
    });
    this.socket.on("pong", () => {
      const now = Date.now();
      const latency = now - this.pingStartMs;
      // Rev257: record the timestamp so set() can reject writes on a
      // socket where socket.connected still lies "true".
      this.lastPongMs = now;
      this.emit("pong", latency);
    });
  }

  stop(): void {
    this.closed = true;
    this.stopPing();
    if (this.socket) {
      try {
        // Kill the reconnection manager first, otherwise disconnect()
        // schedules another attempt.
        (this.socket as any).io?.reconnection?.(false);
        this.socket.removeAllListeners();
        this.socket.disconnect();
      } catch { /* defensive */ }
      this.socket = null;
    }
    this.watches = {};
    this.catalog = {};
    this.lastValues = {};
  }

  /**
   * Pause: keep watches remembered but disconnect the socket so we stop
   * hammering pypilot_web. resume() opens a new socket and re-applies them.
   */
  pause(): void {
    if (!this.socket) return;
    try {
      (this.socket as any).io?.reconnection?.(false);
      this.socket.removeAllListeners();
      this.socket.disconnect();
    } catch { /* defensive */ }
    this.socket = null;
    this.stopPing();
    this.closed = true;
  }

  resume(): void {
    if (this.socket) return;
    this.closed = false;
    this.start();
  }

  /**
   * Subscribe to a pypilot variable. period=true delivers on every change,
   * a number polls at N seconds, false cancels the subscription.
   */
  watch(name: string, period: true | number | false = true): void {
    if (period === false) {
      if (!(name in this.watches)) return;
      delete this.watches[name];
      this.sendWatch(name, false);
      return;
    }
    this.watches[name] = period;
    if (this.connected) this.sendWatch(name, period);
  }

  /**
   * Write a value. Value is JSON-stringified per pypilot protocol.
   * The pypilot server accepts scalars, arrays, and dicts.
   *
   * Rev254 (Carlos audit): returns TRUE only if the socket is
   * actually connected at emit time. Callers used to swallow the
   * missing-socket case silently which let the visor report a
   * successful order that never left the browser side. False means
   * "not delivered - do not update optimistic state, do not report
   * success to the sailor".
   */
  set(name: string, value: unknown): boolean {
    // Rev271 (audit R05): single gate for the whole plugin.
    if (!this.allowWrites) {
      this.opts.log("warn", `[pypilot] set '${name}' skipped: writes disabled by plugin config`);
      return false;
    }
    // Rev271 (audit R03): pypilot core reported offline and hasn't
    // confirmed it is back. Refuse writes — a socket pong from
    // pypilot_web means nothing while the core is dead.
    if (this.coreOffline) {
      this.opts.log("warn", `[pypilot] set '${name}' skipped: pypilot core offline`);
      return false;
    }
    if (!this.socket || !this.socket.connected) {
      this.opts.log("warn", `[pypilot] set '${name}' skipped: socket offline`);
      return false;
    }
    // Rev257 (Carlos): socket.io keeps `.connected === true` for
    // ~5-10 s after the peer dies (until TCP heartbeat expires). The
    // last pong is a stricter liveness signal - if none arrived in
    // over 8 s (roughly two ping cycles) the socket is a zombie and
    // this emit would land in the void, so reject the write BEFORE
    // the provider updates its optimistic state and tells the visor
    // "engaged". Fresh sockets get 8 s of grace (see connect handler).
    // Rev277 (Carlos QA): match the tighter 5 s pong window used by
    // the healthy getter — the plugin config already grants the fresh
    // socket a lastPongMs=now on connect, so the 5 s only bites when
    // the peer has actually stopped ponging.
    // Rev911: taking the pilot off is still sent without a recent pong. The
    // visor offers "disengage only" exactly when pypilot looks down (Rev711),
    // and this check refused it every time. The socket is open, so the emit
    // goes out now or is lost with the socket - never held for a later
    // reconnect (that is why a closed socket still refuses, above). The
    // provider only believes it once pypilot echoes it.
    const standby = name === "ap.enabled" && value === false;
    if (!standby && this.lastPongMs != null && Date.now() - this.lastPongMs > 5000) {
      this.opts.log("warn", `[pypilot] set '${name}' skipped: no pong for ${Math.floor((Date.now() - this.lastPongMs)/1000)}s`);
      return false;
    }
    if (standby && this.lastPongMs != null && Date.now() - this.lastPongMs > 5000) {
      this.opts.log("warn", `[pypilot] standby sent without a pong for ${Math.floor((Date.now() - this.lastPongMs)/1000)}s (best effort)`);
    }
    try {
      const payload = `${name}=${JSON.stringify(value)}`;
      this.socket.emit("pypilot", payload);
      return true;
    } catch (e: any) {
      this.opts.log("warn", `[pypilot] set failed for ${name}: ${e?.message || e}`);
      return false;
    }
  }

  private sendWatch(name: string, period: true | number | false): void {
    if (!this.socket) return;
    try {
      const dict: Record<string, true | number | false> = {};
      dict[name] = period;
      this.socket.emit("pypilot", `watch=${JSON.stringify(dict)}`);
    } catch (e: any) {
      this.opts.log("warn", `[pypilot] watch send failed: ${e?.message || e}`);
    }
  }

  private startPing(): void {
    this.stopPing();
    // Rev277 (Carlos QA): tighter ping cadence (2 s, was 5 s) so a
    // dead pypilot socket is caught by the 5 s pong window after two
    // consecutive missed cycles. Half a dozen extra pings per minute
    // is negligible on the Pi Zero W (roughly 60 bytes each) and
    // shaves ~5 s off the "offline" detection latency.
    this.pingTimer = setInterval(() => {
      if (!this.socket || !this.socket.connected) return;
      this.pingStartMs = Date.now();
      try {
        this.socket.emit("ping");
      } catch { /* defensive */ }
    }, 2000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
