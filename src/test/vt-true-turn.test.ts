// vt-true-turn.ts (Rev880, P1): the virtual tack's compass turn by the true wind.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  trueFromApparent, trueAngleOfApparent, meanTrueWind, planTrueTurn, chooseTurn, turnRecord,
  WindSample, TrueWindMean, TRUE_TURN_MAX_EXTRA_DEG,
} from "../vt-true-turn";
import { autoExitAwaDeg } from "../close-hauled";
import { computeTackGeometry, DEG, RAD2DEG } from "../virtual-tack";

const D = Math.PI / 180;
const near = (a: number | null | undefined, b: number, tol: number, what = "") => {
  assert.ok(a != null && Math.abs(a - b) <= tol, `${what} ${a} not within ${tol} of ${b}`);
};

/** The apparent wind a boat at vKn sees, sailing TWA twa (signed) in tws. */
function apparent(twaDeg: number, twsKn: number, vKn: number): { awa: number; aws: number } {
  const x = twsKn * Math.cos(twaDeg * D) + vKn;
  const y = twsKn * Math.sin(twaDeg * D);
  return { awa: Math.atan2(y, x) / D, aws: Math.hypot(x, y) };
}

/** 10 s of samples at 2 Hz on heading `hdg` (pypilot frame) with the wind from `twd`. */
function samples(o: { now: number; hdg: number; twd: number; tws: number; v: number; n?: number; dtMs?: number; yaw?: (i: number) => number }): WindSample[] {
  const n = o.n ?? 20, dt = o.dtMs ?? 500;
  const out: WindSample[] = [];
  for (let i = 0; i < n; i++) {
    const hdg = o.hdg + (o.yaw ? o.yaw(i) : 0);
    const twa = ((o.twd - hdg) % 360 + 540) % 360 - 180;
    const a = apparent(twa, o.tws, o.v);
    out.push({ ts: o.now - (n - 1 - i) * dt, hdgDeg: hdg, awaDeg: a.awa, awsKn: a.aws, vKn: o.v });
  }
  return out;
}

// The tacks of 2026-12-07/08: about 9 kn of true wind, 4.3 kn of boat speed,
// 50 deg of true wind angle = 34.4 deg apparent. The old turn: 68.7 deg.
const NOW = 1_765_000_000_000;
const CASE = { tws: 9, v: 4.3, twa: 50 };
const APP = apparent(CASE.twa, CASE.tws, CASE.v);

describe("vt-true-turn / the wind triangle", () => {
  it("apparent to true and back", () => {
    near(APP.awa, 34.4, 0.1, "awa");
    const tw = trueFromApparent(APP.awa, APP.aws, CASE.v)!;
    near(tw.twaDeg, 50, 1e-6, "twa");
    near(tw.twsKn, 9, 1e-6, "tws");
    const port = trueFromApparent(-APP.awa, APP.aws, CASE.v)!;
    near(port.twaDeg, -50, 1e-6, "port twa");
  });

  it("the true angle of an apparent angle at a given speed (inverse)", () => {
    for (const [twa, tws, v] of [[50, 9, 2.15], [42, 14, 5], [120, 12, 6], [35, 6, 0]]) {
      const a = apparent(twa, tws, v);
      near(trueAngleOfApparent(a.awa, tws, v), twa, 1e-6, `twa ${twa}`);
    }
    assert.equal(trueAngleOfApparent(40, 0, 3), null);
  });

  it("the auto exit angle is the true angle before + 5 at half speed", () => {
    const out = autoExitAwaDeg(APP.awa, APP.aws, CASE.v, 30)!;
    near(trueAngleOfApparent(out, CASE.tws, CASE.v / 2), 55, 1e-6, "twa of the exit");
  });
});

describe("vt-true-turn / mean of the 10 s before", () => {
  it("TWD and TWA from steady samples", () => {
    const m = meanTrueWind(samples({ now: NOW, hdg: 0, twd: 50, ...CASE }), NOW)!;
    near(m.twdDeg, 50, 1e-6, "twd");
    near(m.twaDeg, 50, 1e-6, "twa");
    near(m.twsKn, 9, 1e-6, "tws");
    assert.equal(m.n, 20);
  });

  it("yawing on waves: the mean holds", () => {
    const m = meanTrueWind(samples({ now: NOW, hdg: 0, twd: 50, ...CASE, yaw: (i) => 6 * Math.sin(i) }), NOW)!;
    near(m.twdDeg, 50, 0.5, "twd");
  });

  it("refused: too few, too old, both tacks, not steady", () => {
    assert.equal(meanTrueWind(samples({ now: NOW, hdg: 0, twd: 50, ...CASE, n: 6 }), NOW), null, "6 samples");
    assert.equal(meanTrueWind(samples({ now: NOW - 2000, hdg: 0, twd: 50, ...CASE }), NOW), null, "last 2 s old");
    assert.equal(meanTrueWind(samples({ now: NOW, hdg: 0, twd: 50, ...CASE, n: 10, dtMs: 500 }), NOW), null, "4.5 s span");
    const mixed = samples({ now: NOW, hdg: 0, twd: 50, ...CASE });
    for (let i = 0; i < 4; i++) mixed[i] = { ...mixed[i], awaDeg: -mixed[i].awaDeg };   // still on the old tack
    assert.equal(meanTrueWind(mixed, NOW), null, "both tacks");
    assert.equal(meanTrueWind(samples({ now: NOW, hdg: 0, twd: 90, tws: 9, v: 4, yaw: (i) => (i % 2 ? 35 : -35) }), NOW), null, "zig-zag course");
  });
});

const mean = (twd: number, twa: number, over: Partial<TrueWindMean> = {}): TrueWindMean => ({ twdDeg: twd, twaDeg: twa, twsKn: 9, vKn: 4.3, n: 20, spanS: 9.5, ...over });

describe("vt-true-turn / the turn", () => {
  it("the tacks of 07/08-12: 100 deg instead of 69", () => {
    const appDeg = 2 * APP.awa;
    const p = planTrueTurn({ kind: "tack", appDeg, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: null, mean: mean(50, 50) })!;
    near(p.trueDeg, 100, 1e-6, "true turn");
    assert.equal(p.capped, null);
    near(p.twaOutDeg, 50, 1e-9, "mirror");
  });

  it("port tack: the same, the other way", () => {
    const p = planTrueTurn({ kind: "tack", appDeg: -2 * APP.awa, hStartDeg: 0, awaStartDeg: -APP.awa, outAwaDeg: null, mean: mean(310, -50) })!;
    near(p.trueDeg, -100, 1e-6, "true turn");
  });

  it("pypilot's frame is any frame: an offset in all headings changes nothing", () => {
    const m = meanTrueWind(samples({ now: NOW, hdg: 17, twd: 67, ...CASE }), NOW)!;
    const p = planTrueTurn({ kind: "tack", appDeg: 2 * APP.awa, hStartDeg: 17, awaStartDeg: APP.awa, outAwaDeg: null, mean: m })!;
    near(p.trueDeg, 100, 1e-6, "true turn");
  });

  it("the bow 5 deg up at the press: the destination stays put", () => {
    const p = planTrueTurn({ kind: "tack", appDeg: 2 * APP.awa, hStartDeg: 5, awaStartDeg: APP.awa, outAwaDeg: null, mean: mean(50, 50) })!;
    near(p.trueDeg, 95, 1e-6, "true turn");
  });

  it("with the tack exit: the true angle of the exit at half speed", () => {
    const out = autoExitAwaDeg(APP.awa, APP.aws, CASE.v, 30)!;
    const p = planTrueTurn({ kind: "tack", appDeg: APP.awa + out, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: out, mean: mean(50, 50) })!;
    near(p.twaOutDeg, 55, 1e-6, "twa wanted");
    near(p.trueDeg, 105, 1e-6, "true turn");
  });

  it("limits: never less than before, at most 40 more", () => {
    const appDeg = 2 * APP.awa;
    const wide = planTrueTurn({ kind: "tack", appDeg, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: null, mean: mean(70, 70) })!;
    assert.equal(wide.capped, "max");
    near(wide.trueDeg, appDeg + TRUE_TURN_MAX_EXTRA_DEG, 1e-9, "max");
    near(wide.rawDeg, 140, 1e-6, "raw");
    const narrow = planTrueTurn({ kind: "tack", appDeg, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: null, mean: mean(30, 30) })!;
    assert.equal(narrow.capped, "min");
    near(narrow.trueDeg, appDeg, 1e-9, "min");
  });

  it("bad data: no plan, the apparent turn stands", () => {
    const base = { kind: "tack" as const, appDeg: 2 * APP.awa, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: null };
    assert.equal(planTrueTurn({ ...base, mean: mean(50, 50, { twsKn: 2 }) }), null, "under 3 kn");
    assert.equal(planTrueTurn({ ...base, mean: mean(-50, -50) }), null, "mean from the other tack");
    assert.equal(planTrueTurn({ ...base, mean: mean(130, 130) }), null, "90+ deg off the apparent turn");
  });

  it("gybe (shadow): turns less than before, at most 40 less", () => {
    const a = apparent(150, 12, 5);
    const g = computeTackGeometry({ angleStartRad: a.awa * DEG, hStartRad: 0, direction: "port" });
    assert.equal(g.maneuverKind, "jibe");
    const appDeg = g.deltaHRad * RAD2DEG;
    near(appDeg, -96.1, 0.1, "apparent gybe turn");
    const p = planTrueTurn({ kind: "jibe", appDeg, hStartDeg: 0, awaStartDeg: a.awa, outAwaDeg: null, mean: mean(150, 150, { twsKn: 12, vKn: 5 }) })!;
    near(p.trueDeg, -60, 1e-6, "true gybe turn");
    assert.equal(p.capped, null);
  });
});

describe("vt-true-turn / which turn is sailed", () => {
  const plan = planTrueTurn({ kind: "tack", appDeg: 2 * APP.awa, hStartDeg: 0, awaStartDeg: APP.awa, outAwaDeg: null, mean: mean(50, 50) });
  it("only a tack from close-hauled, with the switch on and a plan", () => {
    assert.deepEqual(chooseTurn({ wantTrue: false, kind: "tack", awaStartDeg: 34, plan }), { useTrue: false, fallback: null });
    assert.deepEqual(chooseTurn({ wantTrue: true, kind: "tack", awaStartDeg: 34, plan }), { useTrue: true, fallback: null });
    assert.deepEqual(chooseTurn({ wantTrue: true, kind: "tack", awaStartDeg: 34, plan: null }), { useTrue: false, fallback: "no-data" });
    assert.deepEqual(chooseTurn({ wantTrue: true, kind: "jibe", awaStartDeg: 140, plan }), { useTrue: false, fallback: "not-upwind" });
    assert.deepEqual(chooseTurn({ wantTrue: true, kind: "tack", awaStartDeg: 75, plan }), { useTrue: false, fallback: "not-upwind" });
    assert.deepEqual(chooseTurn({ wantTrue: true, kind: "tack", awaStartDeg: -10, plan }), { useTrue: false, fallback: "not-upwind" });
  });

  it("the record keeps both turns, rounded", () => {
    const r = turnRecord({ useTrue: true, fallback: null, cmdDeg: plan!.trueDeg, appDeg: plan!.appDeg, plan });
    assert.equal(r.mode, "true");
    assert.equal(r.cmdDeg, 100);
    assert.equal(r.appDeg, 68.7);
    assert.equal(r.trueDeg, 100);
    assert.equal(r.capped, null);
    assert.equal(r.twaInDeg, 50);
    assert.equal(r.n, 20);
    assert.equal(r.fallback, undefined);
    const none = turnRecord({ useTrue: false, fallback: "no-data", cmdDeg: 68.73, appDeg: 68.73, plan: null });
    assert.deepEqual([none.mode, none.cmdDeg, none.trueDeg, none.fallback], ["apparent", 68.7, null, "no-data"]);
  });
});

describe("virtual-tack / compass turn override (Rev880)", () => {
  it("the true turn replaces the compass turn; the final wind angle stays", () => {
    const base = { angleStartRad: APP.awa * DEG, hStartRad: 10 * DEG, direction: "starboard" as const };
    const app = computeTackGeometry(base);
    const g = computeTackGeometry({ ...base, deltaHRadOverride: 100 * DEG });
    near(g.deltaHRad * RAD2DEG, 100, 1e-9, "delta");
    near(g.hTargetRad * RAD2DEG, 110, 1e-9, "target");
    assert.equal(g.angleNewRad, app.angleNewRad);
    assert.equal(g.maneuverKind, "tack");
    assert.equal(g.intermediatesRad.length, 1);
  });

  it("an override turning the other way is ignored", () => {
    const base = { angleStartRad: APP.awa * DEG, hStartRad: 0, direction: "starboard" as const };
    const app = computeTackGeometry(base);
    const g = computeTackGeometry({ ...base, deltaHRadOverride: -100 * DEG });
    assert.equal(g.deltaHRad, app.deltaHRad);
  });
});
