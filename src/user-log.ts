// user-log.ts - Rev857 (Carlos 2026-12-06): what each user does, with where
// the boat was. "Guardar historial de lo que hace cada usuario con sus
// posiciones GPS, hora, etc." Who = the PIN user AND the device (both, or it
// is a mess). Kept 90 days, one JSONL file per local day:
//   <dataDir>/user-log/user-YYYYMMDD.jsonl
// Never holds a PIN or a password: `detail` comes from a whitelist (see
// pickDetail).
import fs from "fs";
import path from "path";

export const USER_LOG_KEEP_DAYS = 90;

export interface UserLogEntry {
  ts: number;
  /** PIN alias; null = no PIN session (PIN off, or a screen without one). */
  user: string | null;
  level: string | null;
  deviceId: string | null;
  /** The device's name, or its label (system · browser) until it has one. */
  device: string | null;
  ip: string | null;
  action: string;
  detail?: Record<string, unknown>;
  /** HTTP status of the order (>= 400 = refused). */
  status: number;
  lat: number | null;
  lon: number | null;
  sog: number | null;      // m/s
  cog: number | null;      // rad
  heading: number | null;  // rad
  engaged: boolean | null;
  mode: string | null;
  target: number | null;   // rad (wind angle in wind modes)
}

/** The first 8 characters of a device id. The full id is the device's
 *  cookie, so it never goes to the log, a CSV or a GPX. */
export function shortId(id: string | null | undefined): string | null {
  return typeof id === "string" && id ? id.slice(0, 8) : null;
}

/** Body fields that may go to the log. Anything else (pin, newPin,
 *  currentPin, sshPassword, passwords...) never does. */
const DETAIL_KEYS = ["value", "direction", "enabled", "helm", "name", "action", "mode", "profile", "units", "deviceId", "alias", "level"];

export function pickDetail(body: unknown, params?: Record<string, unknown>): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (body && typeof body === "object") {
    for (const k of DETAIL_KEYS) {
      const v = (body as any)[k];
      if (v === undefined) continue;
      // A device id is its cookie: the log keeps only enough to tell them apart.
      if (k === "deviceId" && typeof v === "string") out[k] = shortId(v);
      else if (typeof v === "string") out[k] = v.slice(0, 80);
      else if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    }
  }
  if (params) for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v) out[k] = v.slice(0, 80);
  return Object.keys(out).length ? out : undefined;
}

/** Route -> a short action name for people. */
export function actionOf(method: string, route: string): string {
  const r = route.replace(/\?.*$/, "");
  const known: Record<string, string> = {
    "/ap/engage": "engage", "/ap/disengage": "disengage", "/ap/mode": "mode", "/ap/target": "target",
    "/ap/hold-compass": "hold-compass", "/virtual-tack/start": "tack-wind", "/virtual-tack/cancel": "tack-cancel",
    "/access/pin-unlock": "pin-unlock", "/access/pin-lock": "pin-lock", "/access/security-layer": "pin-layer",
    "/access/pin-set": "pin-add", "/access/pin-update": "pin-edit", "/access/pin-change-pwd": "pin-change",
    "/access/pin-delete": "pin-delete", "/access/sessions/revoke": "session-close",
    "/access/helm-approval": "helm-approval", "/access/devices": "device-edit",
  };
  if (known[r]) return known[r];
  if (/^\/ap\/tack\//.test(r)) return "tack";
  if (/^\/alarms\/(ack|mute)\//.test(r)) return "alarm-silence";
  if (r === "/raw") return "raw";
  return `${method.toUpperCase()} ${r}`;
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

export class UserLog {
  readonly dir: string;
  private keepDays: number;
  private lastPrune = 0;

  constructor(dataDir: string, keepDays = USER_LOG_KEEP_DAYS) {
    this.dir = path.join(dataDir, "user-log");
    this.keepDays = keepDays;
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch { /* silent */ }
  }

  fileOf(day: string): string { return path.join(this.dir, `user-${day}.jsonl`); }

  write(e: UserLogEntry): void {
    try {
      fs.appendFileSync(this.fileOf(dayKey(e.ts)), JSON.stringify(e) + "\n");
    } catch { /* the log never breaks an order */ }
    if (e.ts - this.lastPrune > 6 * 3600_000) this.prune(e.ts);
  }

  /** Days with a file, newest first (YYYYMMDD). */
  days(): string[] {
    try {
      return fs.readdirSync(this.dir).map((f) => /^user-(\d{8})\.jsonl$/.exec(f)?.[1]).filter((d): d is string => !!d).sort().reverse();
    } catch { return []; }
  }

  /** One day's entries, oldest first; optional filter by user ("" = no PIN). */
  read(day: string, user?: string | null): UserLogEntry[] {
    if (!/^\d{8}$/.test(day)) return [];
    let txt = "";
    try { txt = fs.readFileSync(this.fileOf(day), "utf8"); } catch { return []; }
    const out: UserLogEntry[] = [];
    for (const line of txt.split("\n")) {
      if (!line) continue;
      try {
        const e = JSON.parse(line) as UserLogEntry;
        if (user !== undefined && user !== null && (e.user ?? "") !== user) continue;
        out.push(e);
      } catch { /* a cut line */ }
    }
    return out;
  }

  prune(now = Date.now()): number {
    this.lastPrune = now;
    const oldest = dayKey(now - this.keepDays * 86400_000);
    let n = 0;
    for (const d of this.days()) {
      if (d < oldest) { try { fs.unlinkSync(this.fileOf(d)); n++; } catch { /* next */ } }
    }
    return n;
  }
}

const RAD2DEG = 180 / Math.PI;
const csvCell = (v: unknown): string => {
  const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: UserLogEntry[]): string {
  const head = ["time", "user", "level", "device", "ip", "action", "detail", "status", "lat", "lon", "sog_kn", "cog_deg", "heading_deg", "engaged", "mode", "target_deg"];
  const lines = [head.join(",")];
  for (const e of rows) {
    lines.push([
      new Date(e.ts).toISOString(), e.user ?? "", e.level ?? "", e.device ?? "", e.ip ?? "", e.action, e.detail ?? "", e.status,
      e.lat ?? "", e.lon ?? "",
      e.sog == null ? "" : (e.sog * 1.94384).toFixed(1),
      e.cog == null ? "" : ((e.cog * RAD2DEG + 360) % 360).toFixed(0),
      e.heading == null ? "" : ((e.heading * RAD2DEG + 360) % 360).toFixed(0),
      e.engaged == null ? "" : e.engaged, e.mode ?? "",
      e.target == null ? "" : (e.target * RAD2DEG).toFixed(0),
    ].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}

const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Waypoints at each order with a position (to see them on a chart). */
export function toGpx(rows: UserLogEntry[], name: string): string {
  const wpts = rows.filter((e) => typeof e.lat === "number" && typeof e.lon === "number").map((e) => {
    const who = `${e.user ?? "-"} · ${e.device ?? "?"}`;
    return `  <wpt lat="${e.lat}" lon="${e.lon}"><time>${new Date(e.ts).toISOString()}</time>` +
      `<name>${xml(`${e.action} (${who})`)}</name><desc>${xml(`${e.status >= 400 ? "refused " : ""}${e.detail ? JSON.stringify(e.detail) : ""}`)}</desc></wpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="PyPilot New-UI" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata><name>${xml(name)}</name></metadata>\n${wpts.join("\n")}\n</gpx>\n`;
}
