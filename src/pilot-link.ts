import { EventEmitter } from "events";
import type { PypilotCatalog } from "./pypilot-client";

/** What a connection to pypilot can do right now. The visor greys out the
 *  controls a connection can't carry, rather than let a press fail. */
export interface LinkCapabilities {
  /** engage */
  engage: boolean;
  /** disengage (standby) */
  standby: boolean;
  /** change mode */
  mode: boolean;
  /** set an absolute heading or wind angle in the current mode */
  setTarget: boolean;
  /** +-1 / +-10 adjustments */
  nudge: boolean;
  tack: boolean;
  /** gains, profiles, calibration and every other setting */
  settings: boolean;
  /** what is limited and why, for the sailor; empty when nothing is */
  limits: string[];
}

export const FULL_CAPABILITIES: LinkCapabilities = Object.freeze({
  engage: true, standby: true, mode: true, setTarget: true, nudge: true, tack: true, settings: true,
  limits: [] as string[],
}) as LinkCapabilities;

/**
 * A connection to pypilot: PypilotClient (pypilot_web's socket.io) or
 * N2KPypilotClient (NMEA 2000). Both emit the same events:
 *   'connect', 'disconnect' (reason), 'catalog' (catalog, {isDelta, newKeys}),
 *   'value' (name, value), 'pypilot_offline', 'pypilot_online',
 *   'pong' (latencyMs)
 *
 * A session starts at each connect and when pypilot comes back online;
 * values received in an earlier session are not current.
 */
export interface PilotLink extends EventEmitter {
  readonly connected: boolean;
  readonly healthy: boolean;
  setAllowWrites(v: boolean): void;
  getCatalog(): PypilotCatalog;
  getValues(): Record<string, unknown>;
  /** ms since `name` last arrived in this session, or null */
  getValueAgeMs(name: string): number | null;
  /** a finite number received in this session at most `maxAgeMs` ago, or null */
  getSensor(name: string, maxAgeMs: number): number | null;
  /** a state value (mode, enabled, profile...) received in this session, however old */
  getState(name: string): unknown;
  /** receipt counter: take it before an order, then receivedSince tells its echo */
  receiptSeq(): number;
  receivedSince(name: string, seq: number): boolean;
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;
  /** period in seconds; true or 0 for every change, false to cancel */
  watch(name: string, period?: true | number | false): void;
  /** write a value; false if it could not be sent */
  set(name: string, value: unknown): boolean;
  /**
   * Change the heading command by whole degrees with the link's own relative
   * commands, which add up however quickly they are sent (NMEA 2000 +1/+10
   * switch presses). False if the link has none for this change: write
   * ap.heading_command instead.
   */
  adjustHeading?(degrees: number): boolean;
  /** what the link can do now; everything when not implemented */
  capabilities?(): LinkCapabilities;
}

export function linkCapabilities(link: PilotLink | null | undefined): LinkCapabilities {
  return link?.capabilities ? link.capabilities() : FULL_CAPABILITIES;
}
