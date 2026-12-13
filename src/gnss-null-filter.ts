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
//
// Rev909 (Carlos 2026-12-13: "¿por qué dice sin datos si es el gnss?", "el
// contador ¿no preocupará a la gente?"): nulls are dropped only while the main
// GPS has no fix, i.e. its last position was null. With a fix, a null COG just
// means the boat is stopped (no GPS has a course at rest): it passes, so the
// main GPS keeps the path and nothing is counted. The stats count fix losses.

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
  /** Rev909: times the main GPS went from a fix to no fix, and the last one. */
  fixLost: number;
  lastFixLostTs: number | null;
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
  const st: GnssNullStats = {
    dropped: 0, lastDroppedTs: null, byKey: { position: 0, sog: 0, cog: 0, datetime: 0 },
    fixLost: 0, lastFixLostTs: null,
  };
  const seen = new Set<string>();
  // Rev909: fix state of the main GPS, from its last position (null = no fix).
  let stateFor = "";
  let noFixState = false;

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
      if (stateFor !== main) { stateFor = main; noFixState = false; }
      const pos = u.values.find((v: any) => v && v.path === "navigation.position");
      if (pos) {
        const nf = pos.value === null;
        if (nf && !noFixState) { st.fixLost++; st.lastFixLostTs = now(); }
        noFixState = nf;
      }
      if (!noFixState) continue;
      const keep = u.values.filter((v: any) => {
        if (!v) return true;
        const drop = (v.value === null && GNSS_NULL_PATHS.has(v.path)) || v.path === "navigation.datetime";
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
  /** "main" (the chosen main GPS), "backup" (another source), "none" (no source). */
  role: "main" | "backup" | "none";
  /** Rev909: the source is there but its value is empty (COG at rest). */
  empty: boolean;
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
    const role: GnssNowItem["role"] = !source ? "none"
      : (mainProvider && providerOf(source) === mainProvider ? "main" : "backup");
    out[key] = { path, connection: source ? providerOf(source) : null, source, ageMs, role, empty: !hasValue };
  }
  return out;
}
