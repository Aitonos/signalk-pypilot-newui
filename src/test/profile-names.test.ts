import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { repairDoubleEncoded, existingProfileName } from "../profile-names";

// Rev810 (sea trial 2026-11-28): the AUTOWIND config held "CeÃ±ida"; pypilot
// had "Ceñida" and created a phantom profile on every switch.
const LIST = ["Ceñida fondo medio viento", "Ceñida fondo medio viento ", "CEÑIDA TWS 10 SIN OLA", "Popa TWS 10 SIN OLA", "Mar plana, viento flojo "];

describe("profile names (Rev810)", () => {
  it("repairs UTF-8 read as Latin-1, leaves good names alone", () => {
    assert.equal(repairDoubleEncoded("CeÃ±ida fondo medio viento"), "Ceñida fondo medio viento");
    assert.equal(repairDoubleEncoded("CEÃ\u0091IDA TWS 10 SIN OLA"), "CEÑIDA TWS 10 SIN OLA");
    assert.equal(repairDoubleEncoded("Ceñida fondo medio viento"), "Ceñida fondo medio viento");
    assert.equal(repairDoubleEncoded("Popa TWS 10 SIN OLA"), "Popa TWS 10 SIN OLA");
    assert.equal(repairDoubleEncoded("Ångström 中文"), "Ångström 中文");
  });
  it("gives the exact name pypilot has, repaired if needed, or null", () => {
    assert.equal(existingProfileName("Popa TWS 10 SIN OLA", LIST), "Popa TWS 10 SIN OLA");
    assert.equal(existingProfileName("CeÃ±ida fondo medio viento", LIST), "Ceñida fondo medio viento");
    // a trailing space is another profile: never merged
    assert.equal(existingProfileName("Ceñida fondo medio viento ", LIST), "Ceñida fondo medio viento ");
    // stored trimmed, pypilot has it with a trailing space: the one match
    assert.equal(existingProfileName("Mar plana, viento flojo", LIST), "Mar plana, viento flojo ");
    // two profiles equal once trimmed and neither exact: no guess
    assert.equal(existingProfileName(" Ceñida fondo medio viento", LIST), null);
    assert.equal(existingProfileName("Deleted profile", LIST), null);
    assert.equal(existingProfileName("", LIST), null);
    assert.equal(existingProfileName("Popa TWS 10 SIN OLA", null), null, "no list = do not write");
  });
});
