// Rev810 (Carlos sea trial 2026-11-28): choosing a profile must never
// create one. pypilot creates a profile when it is told to select a name it
// does not have, copying the gains in use. AUTOWIND's apparent-side name was
// saved twice-encoded ("CeÃ±ida", UTF-8 read as Latin-1) since 2026-11-23:
// every switch to apparent made or reused a phantom "CeÃ±ida" profile
// instead of the sailor's "Ceñida".

/** "CeÃ±ida" -> "Ceñida": undo UTF-8 bytes read as Latin-1. Returns the
 *  input when it is not that kind of damage. */
export function repairDoubleEncoded(name: string): string {
  if (!/[Â-ô][\u0080-¿]/.test(name)) return name;
  for (const ch of name) if (ch.charCodeAt(0) > 0xff) return name;
  const fixed = Buffer.from(name, "latin1").toString("utf8");
  return fixed.includes("�") ? name : fixed;
}

/** The exact name pypilot has for `name`, or null when it has none (then
 *  nothing must be written). Tries the name as given, then repaired. */
export function existingProfileName(name: unknown, profiles: unknown): string | null {
  if (typeof name !== "string" || !name || !Array.isArray(profiles)) return null;
  if (profiles.includes(name)) return name;
  const fixed = repairDoubleEncoded(name);
  if (fixed !== name && profiles.includes(fixed)) return fixed;
  // Some settings are stored trimmed while pypilot names can end in a
  // space: accept the one profile equal once trimmed, never a guess.
  const same = profiles.filter((p) => typeof p === "string" && p.trim() === fixed.trim());
  return same.length === 1 ? (same[0] as string) : null;
}
