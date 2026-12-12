// vt-soft-start.ts (Rev905): soft start of the virtual tack.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  softStartCheck, softStartTargetRad, signedTurnDeg, softStartExit, commandMatches,
  SOFT_START_DEG, SOFT_START_TRIGGER_DEG, SOFT_START_MAX_MS,
} from "../vt-soft-start";
import { TACK_TUNING_FIELDS, TACK_FIELD_BASELINE } from "../tack-tuning";

const D = Math.PI / 180;
const good = { twaDeg: 45, twsKn: 12, vKn: 5.5 };
const base = { enabled: true, kind: "tack" as const, steps: 1, wind: good, headingFresh: true };

describe("softStartCheck", () => {
  it("sails a tack from close-hauled with wind and speed", () => {
    assert.deepEqual(softStartCheck(base), { ok: true });
    assert.deepEqual(softStartCheck({ ...base, wind: { ...good, twaDeg: -45 } }), { ok: true });
  });
  it("says why it is skipped", () => {
    const skip = (o: Partial<typeof base>) => (softStartCheck({ ...base, ...o }) as any).skip;
    assert.equal(skip({ enabled: false }), "off");
    assert.equal(skip({ kind: "jibe" as any }), "not-tack");
    assert.equal(skip({ steps: 2 }), "not-tack");
    assert.equal(skip({ wind: null as any }), "no-wind");
    assert.equal(skip({ wind: { ...good, twsKn: NaN } }), "no-wind");
    assert.equal(skip({ wind: { ...good, twaDeg: 39 } }), "angle");
    assert.equal(skip({ wind: { ...good, twaDeg: 61 } }), "angle");
    assert.equal(skip({ wind: { ...good, twsKn: 7.9 } }), "light-wind");
    assert.equal(skip({ wind: { ...good, vKn: 3.9 } }), "slow");
    assert.equal(skip({ headingFresh: false }), "no-heading");
  });
  it("keeps the first target at least 15 deg off the true wind", () => {
    // the narrowest start accepted, minus the first jump
    assert.ok(40 - SOFT_START_DEG >= 15);
    assert.equal((softStartCheck({ ...base, wind: { ...good, twaDeg: 40 } }) as any).ok, true);
  });
});

describe("softStartTargetRad", () => {
  it("aims SOFT_START_DEG past the bow, the way the tack turns, across 0/360", () => {
    assert.ok(Math.abs(softStartTargetRad(100 * D, 1) / D - 125) < 1e-9);
    assert.ok(Math.abs(softStartTargetRad(100 * D, -1) / D - 75) < 1e-9);
    assert.ok(Math.abs(softStartTargetRad(350 * D, 1) / D - 15) < 1e-9);
    assert.ok(Math.abs(softStartTargetRad(10 * D, -1) / D - 345) < 1e-9);
  });
});

describe("signedTurnDeg", () => {
  it("measures the turn with its sign, across 0/360", () => {
    assert.ok(Math.abs(signedTurnDeg(355 * D, 5 * D, 1) - 10) < 1e-9);
    assert.ok(Math.abs(signedTurnDeg(5 * D, 355 * D, -1) - 10) < 1e-9);
    // a wave pushed the bow back: negative progress
    assert.ok(Math.abs(signedTurnDeg(100 * D, 97 * D, 1) + 3) < 1e-9);
  });
});

describe("softStartExit", () => {
  it("hands over at 10 deg turned, at 2.5 s, or with no fresh heading", () => {
    assert.equal(softStartExit({ turnedDeg: 3, elapsedMs: 1000 }), null);
    assert.equal(softStartExit({ turnedDeg: SOFT_START_TRIGGER_DEG, elapsedMs: 500 }), "angle");
    assert.equal(softStartExit({ turnedDeg: 2, elapsedMs: SOFT_START_MAX_MS }), "timeout");
    assert.equal(softStartExit({ turnedDeg: -4, elapsedMs: SOFT_START_MAX_MS + 1 }), "timeout");
    assert.equal(softStartExit({ turnedDeg: null, elapsedMs: 100 }), "stale");
  });
});

describe("commandMatches", () => {
  it("accepts pypilot's echo within 2 deg, across 0/360", () => {
    assert.equal(commandMatches(125.0, 125 * D), true);
    assert.equal(commandMatches(359.5, 1 * D), true);
    assert.equal(commandMatches(128, 125 * D), false);
    assert.equal(commandMatches(undefined, 125 * D), false);
  });
});

describe("tack configuration", () => {
  it("groups tacks with and without the soft start apart; old ones count as without", () => {
    assert.ok((TACK_TUNING_FIELDS as readonly string[]).includes("tackSoftStart"));
    assert.equal((TACK_FIELD_BASELINE as any).tackSoftStart, false);
  });
});
