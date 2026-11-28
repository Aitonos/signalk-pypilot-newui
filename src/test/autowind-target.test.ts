import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { trueToApparentDeg, apparentToTrueDeg, decisionTwaDeg, AutowindDecider } from "../autowind";

const near = (a: number | null, b: number, tol = 0.5) => assert.ok(a != null && Math.abs(a - b) <= tol, `${a} vs ${b}`);

describe("AUTOWIND decides on the sailor's target (Rev811, sea trial 2026-11-28)", () => {
  it("true <-> apparent wind angle", () => {
    near(trueToApparentDeg(90, 10, 5), 63.4);          // atan2(10, 5)
    near(trueToApparentDeg(-45, 10, 5), -30.4);
    near(trueToApparentDeg(180, 10, 4), 180);
    for (const twa of [30, 60, 90, 120, 150, -40, -140]) near(apparentToTrueDeg(trueToApparentDeg(twa, 9, 4.5), 9, 4.5), twa, 0.01);
    assert.equal(apparentToTrueDeg(45, 0, 5), null, "no wind");
  });
  it("engaged: the target decides, not the measured angle", () => {
    // 16:51 case: true wind target 143 while a luff put the boat at TWA 90
    near(decisionTwaDeg({ engaged: true, mode: "true wind", targetDeg: 143, measuredTwaDeg: 90, twsKn: 8, boatKn: 4.5 }).twaDeg, 143);
    // apparent target 55 deg, 10 kn true, 5 kn boat -> about 80 true
    const d = decisionTwaDeg({ engaged: true, mode: "wind", targetDeg: 55, measuredTwaDeg: 130, twsKn: 10, boatKn: 5 });
    assert.equal(d.fromTarget, true);
    near(trueToApparentDeg(d.twaDeg as number, 10, 5), 55, 0.01);
    assert.ok((d.twaDeg as number) < 115);
  });
  it("pilot off, no target or no speeds: the measured angle", () => {
    assert.deepEqual(decisionTwaDeg({ engaged: false, mode: "true wind", targetDeg: 143, measuredTwaDeg: 90, twsKn: 8, boatKn: 4 }), { twaDeg: 90, fromTarget: false });
    assert.deepEqual(decisionTwaDeg({ engaged: true, mode: "wind", targetDeg: 55, measuredTwaDeg: 100, twsKn: null, boatKn: 4 }), { twaDeg: 100, fromTarget: false });
    assert.deepEqual(decisionTwaDeg({ engaged: true, mode: "true wind", targetDeg: null, measuredTwaDeg: 100, twsKn: 8, boatKn: 4 }), { twaDeg: 100, fromTarget: false });
  });
  it("a luff held 30 s does not flip the side; the sailor moving the target does", () => {
    const d = new AutowindDecider();
    let t = 0;
    const tick = (targetDeg: number, measured: number) => {
      t += 1000;
      const x = decisionTwaDeg({ engaged: true, mode: "true wind", targetDeg, measuredTwaDeg: measured, twsKn: 9, boatKn: 4.5 });
      return d.tick({ nowMs: t, twaDeg: x.twaDeg, mode: "true wind", engaged: true, twsKn: 9, blocked: false, thresholdDeg: 120 });
    };
    for (let i = 0; i < 30; i++) assert.equal(tick(143, 90), null, "luffed to 90 for 30 s: stays in true wind");
    let sw: string | null = null;
    for (let i = 0; i < 15 && !sw; i++) sw = tick(105, 105);
    assert.equal(sw, "wind", "target moved to 105 by the sailor: apparent after the sustain");
  });
});
