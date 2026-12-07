// nav-remote-nudge.ts (Rev863): a remote +-1/+-10 in NAV, told from the route.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { NavRemoteNudge, nudgeStepOf, NUDGE_SETTLE_MS, NUDGE_BACK_WINDOW_MS } from "../nav-remote-nudge";

/** A detector already settled in NAV on `deg`, and the time it is at. */
function settled(deg: number): { d: NavRemoteNudge; t: number } {
  const d = new NavRemoteNudge();
  d.observe(deg, true, 0);
  const t = NUDGE_SETTLE_MS + 100;
  d.observe(deg, true, t);
  return { d, t };
}

describe("nudgeStepOf", () => {
  it("matches 1 and 10 with their sign, a few tenths off", () => {
    assert.equal(nudgeStepOf(1), 1);
    assert.equal(nudgeStepOf(-0.7), -1);
    assert.equal(nudgeStepOf(10.3), 10);
    assert.equal(nudgeStepOf(-9.6), -10);
  });
  it("ignores anything else", () => {
    for (const x of [0, 0.2, 2, 5, 11, -3, 45]) assert.equal(nudgeStepOf(x), null, String(x));
  });
});

describe("NavRemoteNudge", () => {
  it("a +10 that the route puts back is a nudge of +10", () => {
    const { d, t } = settled(120);
    assert.equal(d.observe(130, true, t + 300), null);
    assert.equal(d.observe(120.2, true, t + 900), 10);
  });

  it("a -1 across north", () => {
    const { d, t } = settled(0.4);
    assert.equal(d.observe(359.4, true, t + 200), null);
    assert.equal(d.observe(0.5, true, t + 800), -1);
  });

  it("two presses before the route comes back add up", () => {
    const { d, t } = settled(200);
    assert.equal(d.observe(210, true, t + 100), null);
    assert.equal(d.observe(220, true, t + 400), null);
    assert.equal(d.observe(200.1, true, t + 1000), 20);
  });

  it("a route change of 10 that stays is not a press", () => {
    const { d, t } = settled(90);
    assert.equal(d.observe(100, true, t + 500), null);   // new leg 10 deg off
    assert.equal(d.observe(100.1, true, t + 1500), null);
    assert.equal(d.observe(100.2, true, t + 2500), null);
    assert.equal(d.observe(100.3, true, t + NUDGE_BACK_WINDOW_MS + 1000), null);
  });

  it("slow route drift is never a press", () => {
    const { d, t } = settled(50);
    let deg = 50, now = t;
    for (let i = 0; i < 60; i++) {
      deg += 0.3; now += 1000;
      assert.equal(d.observe(deg, true, now), null);
    }
  });

  it("a jump that comes back too late is not a press", () => {
    const { d, t } = settled(70);
    d.observe(80, true, t + 100);
    assert.equal(d.observe(70, true, t + 100 + NUDGE_BACK_WINDOW_MS + 100), null);
  });

  it("nothing in the first seconds of NAV (the route sets its heading)", () => {
    const d = new NavRemoteNudge();
    d.observe(10, true, 0);
    assert.equal(d.observe(20, true, 500), null);
    assert.equal(d.observe(10, true, 1000), null);
  });

  it("leaving NAV forgets the press", () => {
    const { d, t } = settled(300);
    d.observe(310, true, t + 100);
    d.observe(310, false, t + 200);           // compass now
    // back in NAV: settles again first
    assert.equal(d.observe(300, true, t + 300), null);
    assert.equal(d.observe(310, true, t + 600), null);
    assert.equal(d.observe(300, true, t + 900), null);
  });

  it("ignores values that are not numbers", () => {
    const { d, t } = settled(10);
    assert.equal(d.observe(false, true, t + 100), null);
    assert.equal(d.observe(Number.NaN, true, t + 200), null);
  });
});
