// Rev906 (Carlos 2026-12-12: "Maiana a veces da NULL y SK no lo identifica
// como sin datos, así que no hace el cambio"): Signal K's source priority
// (deltaPriority.js, isPreferredValue) ranks sources by who spoke last and
// never looks at the value, and the NMEA 0183 RMC parser ignores the "V"
// (no fix) status: a GPS without a fix keeps sending position, SOG and COG as
// null, stays "alive" and the backup GPS never takes over.
//
// This delta input handler runs before Signal K's cache and priority filter.
// For the main GPS chosen by the user (a provider id such as "maiana", every
// talker of it), it drops null values of the navigation paths below, so the
// main GPS goes quiet on them and the backup takes over after its timeout.
// When the position itself is null (RMC without a fix), the receiver's time
// in that same update is dropped too.

export const GNSS_NULL_PATHS = new Set([
  "navigation.position",
  "navigation.speedOverGround",
  "navigation.courseOverGroundTrue",
]);

const KEY_OF_PATH: Record<string, string> = {
  "navigation.position": "position",
  "navigation.speedOverGround": "sog",
  "navigation.courseOverGroundTrue": "cog",
  "navigation.datetime": "datetime",
};

export interface GnssNullStats {
  dropped: number;
  lastDroppedTs: number | null;
  /** Rev908: per value - position, sog, cog, datetime. */
  byKey: Record<string, number>;
}

/** Provider id of a $source: "maiana.GN" -> "maiana". */
export function providerOf(source: unknown): string {
  if (typeof source !== "string") return "";
  const i = source.indexOf(".");
  return i < 0 ? source : source.slice(0, i);
}

function isSelf(context: unknown, selfContext: string): boolean {
  return context === undefined || context === null || context === "vessels.self" || context === selfContext;
}

export interface GnssNullFilter {
  handler: (delta: any, next: (d: any) => void) => void;
  stats: () => GnssNullStats;
  /** Providers seen publishing our own navigation.position, sorted. */
  seenProviders: () => string[];
}

/**
 * @param mainProvider returns the chosen provider id ("" = off)
 * @param selfContext  the server's self context (vessels.urn:...)
 */
export function makeGnssNullFilter(
  mainProvider: () => string,
  selfContext: () => string,
  now: () => number = Date.now,
): GnssNullFilter {
  const st: GnssNullStats = { dropped: 0, lastDroppedTs: null, byKey: { position: 0, sog: 0, cog: 0, datetime: 0 } };
  const seen = new Set<string>();

  const handler = (delta: any, next: (d: any) => void): void => {
    if (!delta || !Array.isArray(delta.updates) || !isSelf(delta.context, selfContext())) {
      next(delta);
      return;
    }
    const main = mainProvider();
    for (const u of delta.updates) {
      if (!u || !Array.isArray(u.values) || u.values.length === 0) continue;
      const prov = providerOf(u.$source);
      if (prov && seen.size < 50 && u.values.some((v: any) => v && v.path === "navigation.position")) seen.add(prov);
      if (!main || prov !== main) continue;
      const noFix = u.values.some((v: any) => v && v.path === "navigation.position" && v.value === null);
      const keep = u.values.filter((v: any) => {
        if (!v) return true;
        const drop = (v.value === null && GNSS_NULL_PATHS.has(v.path)) || (noFix && v.path === "navigation.datetime");
        if (drop) { const k = KEY_OF_PATH[v.path]; if (k) st.byKey[k] = (st.byKey[k] || 0) + 1; }
        return !drop;
      });
      if (keep.length !== u.values.length) {
        st.dropped += u.values.length - keep.length;
        st.lastDroppedTs = now();
        u.values = keep;
      }
    }
    next(delta);
  };

  return {
    handler,
    stats: () => ({ ...st, byKey: { ...st.byKey } }),
    seenProviders: () => [...seen].sort(),
  };
}

// Rev907 (Carlos 2026-12-13: "sería bueno que identifique ahí de dónde está
// recibiendo los datos"): where each GPS value comes from right now - the
// source Signal K prefers for the path, its age, and whether it is the main
// GPS or a backup.
export const GNSS_NOW_PATHS: Array<[string, string]> = [
  ["position", "navigation.position"],
  ["sog", "navigation.speedOverGround"],
  ["cog", "navigation.courseOverGroundTrue"],
  ["datetime", "navigation.datetime"],
];

export interface GnssNowItem {
  /** Rev908: the Signal K path and the connection (provider id). */
  path: string;
  connection: string | null;
  source: string | null;
  ageMs: number | null;
  /** "main" (the chosen main GPS), "backup" (another source), "none" (no value). */
  role: "main" | "backup" | "none";
}

export function gnssNow(
  getSelfPath: (path: string) => any,
  mainProvider: string,
  now: number,
): Record<string, GnssNowItem> {
  const out: Record<string, GnssNowItem> = {};
  for (const [key, path] of GNSS_NOW_PATHS) {
    let node: any = null;
    try { node = getSelfPath(path); } catch { node = null; }
    const source = node && typeof node.$source === "string" ? node.$source : null;
    const ts = node && typeof node.timestamp === "string" ? Date.parse(node.timestamp) : NaN;
    const ageMs = Number.isFinite(ts) ? Math.max(0, now - ts) : null;
    const hasValue = !!node && node.value !== null && node.value !== undefined;
    const role: GnssNowItem["role"] = !source || !hasValue ? "none"
      : (mainProvider && providerOf(source) === mainProvider ? "main" : "backup");
    out[key] = { path, connection: source ? providerOf(source) : null, source, ageMs, role };
  }
  return out;
}
