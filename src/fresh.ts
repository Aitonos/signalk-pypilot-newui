// Rev812 (safety audit 2026-11-28, GPT + Gemini): one rule for every Signal K
// value that decides something or moves the helm. A value counts only with a
// valid timestamp no older than `maxAgeMs` and not more than FUTURE_SKEW_MS in
// the future. A missing, unparsable or future timestamp is NOT fresh: before,
// several readers took "no timestamp" as "fresh" and a frozen node stayed
// usable forever.
export const FUTURE_SKEW_MS = 2000;

export function freshSk(node: unknown, maxAgeMs: number, nowMs = Date.now()): number | null {
  if (!node || typeof node !== "object") return null;
  const v = (node as any).value;
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const ts = Date.parse(String((node as any).timestamp ?? ""));
  if (!Number.isFinite(ts)) return null;
  const age = nowMs - ts;
  return age >= -FUTURE_SKEW_MS && age <= maxAgeMs ? v : null;
}
