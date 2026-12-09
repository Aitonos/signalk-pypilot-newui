// tack-analysis.ts (Rev879): what a tack cost, on the GPS track, against
// the VMG before and after it. Synthetic tacks sailed in the water, with and
// without current, checked against the loss computed in the water frame.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analyzeTack, tackRating, trueWindFromDeg, circMeanDeg, signedDeltaDeg, TackSample } from "../tack-analysis";

const D2R = Math.PI / 180;
const KN = 0.514444;

interface Sim {
  /** Current over the ground, kn, [east, north]. */
  cur?: [number, number];
  tws?: number;
  /** True wind angle on both tacks (water), degrees. */
  twa?: number;
  v?: number;
  turnS?: number;
  vMin?: number;
  recoverS?: number;
  /** Degrees past the new heading right after the turn (back in 6 s). */
  overshoot?: number;
  noPos?: boolean;
  noWind?: boolean;
  /** Wind (water) turns this much from 30 s after the end. */
  shiftAfter?: number;
  /** Sails 8 deg wider (the tack exit) until this many s after the end. */
  wideUntil?: number;
  gybe?: boolean;
}

/** A tack sailed through the water: wind from 0 deg, starboard tack to port
 *  tack. The turn runs from t = 0 to t = turnS (s). 1 Hz samples. */
function sim(o: Sim = {}) {
  const tws = o.tws ?? 10, twa = o.twa ?? (o.gybe ? 150 : 45), V = o.v ?? 5, turnS = o.turnS ?? 10;
  const vMin = o.vMin ?? 2, recS = o.recoverS ?? 30;
  const [cx, cy] = o.cur ?? [0, 0];
  const t0 = Date.UTC(2026, 11, 9, 12, 0, 0);
  const lat0 = 42.28, lon0 = -8.73;
  const h0 = 360 - twa;
  const dir = o.gybe ? -1 : 1;
  const turnDeg = o.gybe ? 2 * (180 - twa) : 2 * twa;
  const h1 = (h0 + dir * turnDeg + 360) % 360;
  const hdgAt = (t: number): number => {
    if (t < 0) return h0;
    if (t <= turnS) return ((h0 + dir * turnDeg * (t / turnS)) % 360 + 360) % 360;
    const ov = o.overshoot ?? 0;
    const k = t - turnS;
    const past = k <= 3 ? ov * (k / 3) : k <= 9 ? ov * (1 - (k - 3) / 6) : 0;
    const wide = o.wideUntil != null && k <= o.wideUntil ? 8 : 0;
    return ((h1 + dir * (past + wide)) % 360 + 360) % 360;
  };
  const spdAt = (t: number): number =>
    t < 0 ? V : t <= turnS ? V - (V - vMin) * (t / turnS) : t <= turnS + recS ? vMin + (V - vMin) * ((t - turnS) / recS) : V;
  const windFromAt = (t: number): number => (o.shiftAfter && t > turnS + 30 ? o.shiftAfter : 0);
  let x = 0, y = 0;
  const rows: TackSample[] = [];
  let madeWater = 0;   // along the water wind, metres, from t = 0 to turnS + 60
  for (let t = -45; t <= turnS + 130; t++) {
    const h = hdgAt(t), v = spdAt(t), wf = windFromAt(t);
    const bx = v * Math.sin(h * D2R), by = v * Math.cos(h * D2R);
    const airX = -tws * Math.sin(wf * D2R), airY = -tws * Math.cos(wf * D2R);   // air moving away from wf
    const ax = airX - bx, ay = airY - by;                                        // apparent air motion
    const from = ((Math.atan2(-ax, -ay) / D2R) % 360 + 360) % 360;
    const gx = bx + cx, gy = by + cy;
    rows.push({
      ts: t0 + t * 1000,
      lat: o.noPos ? null : lat0 + y / 110_574,
      lon: o.noPos ? null : lon0 + x / (111_320 * Math.cos(lat0 * D2R)),
      sogKn: Math.hypot(gx, gy),
      cogDeg: ((Math.atan2(gx, gy) / D2R) % 360 + 360) % 360,
      hdgDeg: h,
      awaDeg: o.noWind ? null : signedDeltaDeg(h, from),
      awsKn: o.noWind ? null : Math.hypot(ax, ay),
      heelDeg: 15,
      twsKn: tws,
      polarKn: 6,
    });
    if (t >= 0 && t < turnS + 60) madeWater += (o.gybe ? -by : by) * KN;
    x += gx * KN; y += gy * KN;
  }
  const ref = V * Math.abs(Math.cos(twa * D2R));
  const expectLostSec = ((turnS + 60) * ref * KN - madeWater) / (ref * KN);
  return { rows, startTs: t0, endTs: t0 + turnS * 1000, expectLostSec, ref };
}

describe("tack analysis", () => {
  it("true wind over the ground from the apparent wind, heading and SOG/COG", () => {
    // close-hauled at 45 deg true, 5 kn, 10 kn of wind from the north
    const { rows } = sim();
    assert.ok(Math.abs(signedDeltaDeg(0, trueWindFromDeg(rows[0])!)) < 0.5);
    assert.equal(circMeanDeg([350, 10]), 0);
    assert.equal(circMeanDeg([]), null);
  });

  it("measures the loss of a clean tack, from the start of the manoeuvre", () => {
    const s = sim();
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.equal(a.upwind, true);
    assert.equal(a.preSide, "stbd");
    assert.ok(Math.abs(a.axisDeg! - 0) < 0.5 || Math.abs(a.axisDeg! - 360) < 0.5, `axis ${a.axisDeg}`);
    assert.ok(Math.abs(a.vmgPreKn! - s.ref) < 0.1 && Math.abs(a.vmgPostKn! - s.ref) < 0.1);
    assert.equal(a.refFrom, "post");
    assert.ok(Math.abs(a.lostSec! - s.expectLostSec) <= 1.5, `lost ${a.lostSec} s, expected ${s.expectLostSec.toFixed(1)}`);
    assert.ok(a.lostM! > 0);
    assert.equal(a.minKn, 2);
    assert.equal(a.minAtS, 10);
    assert.ok(a.crossS === 5 || a.crossS === 6, `the bow crosses the wind halfway through the turn (${a.crossS})`);
    assert.ok(a.recoverS! >= 35 && a.recoverS! <= 38, `back at 90 % at ${a.recoverS} s`);
    assert.ok(Math.abs(a.headingTurnDeg! - 90) <= 1);
    assert.ok(a.overshootDeg! <= 1);
    assert.equal(a.polarPrePct, 83);
    assert.deepEqual(a.flags, []);
    assert.equal(a.curve!.from, -20);
    assert.equal(a.curve!.sog[0], 5);
    assert.equal(a.curve!.sog.length, Math.floor((20 + 10 + 90) / 2) + 1);
    assert.equal(tackRating(a.lostSec, 10), "good", "a quick clean tack");
  });

  it("a cross current barely moves the loss (reference by legs)", () => {
    const calm = analyzeTack(sim().rows, sim().startTs, sim().endTs);
    for (const cur of [[0.5, 0], [-0.5, 0]] as Array<[number, number]>) {
      const s = sim({ cur });
      const a = analyzeTack(s.rows, s.startTs, s.endTs);
      assert.ok(Math.abs(a.lostSec! - calm.lostSec!) <= Math.max(2, 0.1 * calm.lostSec!), `current ${cur}: ${a.lostSec} s vs ${calm.lostSec} s`);
      assert.ok(Math.abs(a.vmgPreKn! - a.vmgPostKn!) > 0.2, "the two tacks make different VMG over the ground");
    }
  });

  it("a current along the wind leaves the metres lost as they were", () => {
    const calm = analyzeTack(sim().rows, sim().startTs, sim().endTs);
    const s = sim({ cur: [0, -0.5] });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(Math.abs(a.lostM! - calm.lostM!) <= 2, `${a.lostM} m vs ${calm.lostM} m`);
    assert.ok(a.lostSec! > calm.lostSec!, "against the current the same metres cost more time at the mark");
  });

  it("still sailing wide 60-90 s after (tack exit open): the reference waits until 90-120 s", () => {
    const s = sim({ wideUntil: 95 });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.equal(a.refFrom, "post");
    assert.ok(!a.flags.includes("not-steady"), JSON.stringify(a.flags));
    assert.ok(Math.abs(a.refKn! - s.ref) < 0.15, `ref ${a.refKn}`);
  });

  it("not steady by 120 s: measured against the VMG before, flagged", () => {
    const s = sim({ wideUntil: 125 });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(a.flags.includes("not-steady"), JSON.stringify(a.flags));
    assert.equal(a.refFrom, "pre");
  });

  it("the next tack before 90 s: closed there, reference from before", () => {
    const s = sim();
    const a = analyzeTack(s.rows, s.startTs, s.endTs, s.endTs + 30_000);
    assert.ok(a.flags.includes("back-to-back"));
    assert.equal(a.refFrom, "pre");
    assert.ok(a.windowS! <= 40);
    assert.ok(a.lostSec != null && a.lostSec > 0);
  });

  it("no GPS position: distance from speed and course, flagged", () => {
    const calm = analyzeTack(sim().rows, sim().startTs, sim().endTs);
    const s = sim({ noPos: true });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(a.flags.includes("no-position"));
    assert.ok(Math.abs(a.lostSec! - calm.lostSec!) <= 2, `${a.lostSec} vs ${calm.lostSec}`);
  });

  it("no wind data: speeds only, no loss", () => {
    const s = sim({ noWind: true });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(a.flags.includes("no-wind"));
    assert.equal(a.lostSec, null);
    assert.equal(a.minKn, 2);
    assert.equal(a.curve, null);
  });

  it("a big wind shift is flagged", () => {
    const s = sim({ shiftAfter: 15 });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(a.flags.includes("wind-shift"), JSON.stringify(a.flags));
  });

  it("measures the overshoot past the new heading", () => {
    const s = sim({ overshoot: 10 });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.ok(Math.abs(a.overshootDeg! - 10) <= 1, `overshoot ${a.overshootDeg}`);
  });

  it("a gybe is measured downwind", () => {
    const s = sim({ gybe: true, v: 6 });
    const a = analyzeTack(s.rows, s.startTs, s.endTs);
    assert.equal(a.upwind, false);
    assert.ok(Math.abs(a.lostSec! - s.expectLostSec) <= 1.5, `lost ${a.lostSec} s, expected ${s.expectLostSec.toFixed(1)}`);
  });

  it("score by equivalent seconds and wind", () => {
    assert.equal(tackRating(null, 10), null);
    assert.equal(tackRating(12, 10), "good");
    assert.equal(tackRating(19, 10), "normal", "the median of the virtual tacks that turned 30 deg short");
    assert.equal(tackRating(30, 10), "low");
    assert.equal(tackRating(15, 6), "good", "light air: longer is normal");
    assert.equal(tackRating(12, 15), "normal", "strong wind: shorter is expected");
  });
});
