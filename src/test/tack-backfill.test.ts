// tack-backfill.ts (Rev881): the visor's old tacks, measured afterwards from
// the trip recording. A synthetic recording (SI units, 1 Hz, as the trip
// recorder writes it) with one tack in it.
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import { tripRow, tackSpan, measureFromTrip, backfillFromTrips, readTripRows, TripRow } from "../tack-backfill";
import { signedDeltaDeg } from "../tack-analysis";
import { TackLog, TackLogEntry } from "../tack-log";

const D2R = Math.PI / 180;
const MS = 0.514444;                          // kn to m/s
const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);   // the tack starts here

/** Wind from 0 deg at 10 kn, close-hauled 45 deg on starboard at 5 kn, a 10 s
 *  tack from t = 0 down to 2 kn, back to 5 kn 30 s after it. `back` = the bow
 *  goes 30 deg up and comes back: the tack did not go through. */
function trip(o: { back?: boolean; fromS?: number; toS?: number } = {}): Array<Record<string, unknown>> {
  const tws = 10, V = 5, vMin = 2, turnS = 10, recS = 30;
  const h0 = 315, h1 = o.back ? 315 : 45;
  const hdgAt = (t: number): number => {
    if (t < 0) return h0;
    if (t <= turnS) return o.back ? h0 + 30 * Math.sin(Math.PI * t / turnS) : h0 + 90 * t / turnS;
    return h1;
  };
  const spdAt = (t: number): number =>
    t < 0 ? V : t <= turnS ? V - (V - vMin) * t / turnS : t <= turnS + recS ? vMin + (V - vMin) * (t - turnS) / recS : V;
  const fromS = o.fromS ?? -120, toS = o.toS ?? 200;
  const out: Array<Record<string, unknown>> = [{ type: "header", v: 1, startTs: T0 + fromS * 1000 }];
  let x = 0, y = 0;
  for (let t = fromS; t <= toS; t++) {
    const h = ((hdgAt(t) % 360) + 360) % 360, v = spdAt(t);
    const bx = v * Math.sin(h * D2R), by = v * Math.cos(h * D2R);
    const ax = -bx, ay = -tws - by;                                   // the air as the boat feels it
    const from = ((Math.atan2(-ax, -ay) / D2R) % 360 + 360) % 360;
    out.push({
      type: "sample", ts: T0 + t * 1000,
      lat: 42.28 + y / 110_574, lon: -8.73 + x / (111_320 * Math.cos(42.28 * D2R)),
      sog: v * MS, cog: h * D2R, heading: h * D2R,
      tws: tws * MS, twa: null, aws: Math.hypot(ax, ay) * MS, awa: signedDeltaDeg(h, from) * D2R,
      heel: 15 * D2R, rudder: 0, depth: 20, engaged: true, mode: "wind", state: "engaged",
    });
    x += bx * MS; y += by * MS;
  }
  return out;
}
const rowsOf = (lines: Array<Record<string, unknown>>): TripRow[] =>
  lines.map(tripRow).filter((r): r is TripRow => r != null);

/** An entry as the visor's old log left it (speeds in m/s, no analysis). */
const visor = (over: Partial<TackLogEntry> = {}): TackLogEntry => ({
  ts: T0 + 10_000, kind: "tack",
  pre: { tws: 10, awa: 31, sog: 2.6 }, post: { tws: 10, awa: 31, sog: 1.5 },
  retention: 58, recoverySec: 30, executionMs: 10_000, from: "visor", ...over,
});

describe("tack backfill from the trip recordings", () => {
  it("reads a recorder line in knots and degrees", () => {
    const r = tripRow({ type: "sample", ts: 1, lat: 42, lon: -8, sog: 2.572222, cog: -Math.PI / 2, heading: 1.5 * Math.PI, awa: -0.5, aws: 5.14444, tws: 5.14444, heel: 0.1 })!;
    assert.ok(Math.abs(r.sogKn! - 5) < 0.01 && Math.abs(r.spd! - 5) < 0.01);
    assert.ok(Math.abs(r.cogDeg! - 270) < 1e-6 && Math.abs(r.hdgDeg! - 270) < 1e-6);
    assert.ok(Math.abs(r.awaDeg! + 28.648) < 0.01);
    assert.ok(Math.abs(r.twsKn! - 10) < 0.01);
    assert.equal(tripRow({ type: "header", ts: 1 }), null);
    assert.equal(tripRow({ type: "sample", ts: 1, sog: null })!.sogKn, null);
  });

  it("takes the start from the saved execution time, or none", () => {
    assert.deepEqual(tackSpan(visor()), { start: T0, end: T0 + 10_000 });
    assert.equal(tackSpan(visor({ executionMs: null })), null);
    assert.equal(tackSpan(visor({ executionMs: 0 })), null);
    assert.equal(tackSpan(visor({ executionMs: 181_000 })), null);
  });

  it("measures a tack as the live recording would, in knots", () => {
    const c = measureFromTrip(visor(), rowsOf(trip()), null)!;
    assert.ok(c, "measured");
    assert.equal(c.measuredFrom, "trip");
    assert.equal(c.speedSource, "gps");
    assert.equal(c.kind, "tack");
    assert.equal(c.cancelled, undefined);
    assert.equal(c.pre!.sog, 5);                                  // not the old m/s
    assert.ok(c.pre!.awa! > 25 && c.pre!.awa! < 40, `awa ${c.pre!.awa}`);
    assert.equal(c.retention, 60);                                // 3 kn 5-15 s after it
    assert.equal(c.recoverySec, 28);                              // 95 % of 5 kn
    assert.ok(c.analysis && c.analysis.upwind && c.analysis.preSide === "stbd");
    assert.ok(typeof c.analysis!.lostSec === "number" && c.analysis!.lostSec > 0, `lost ${c.analysis!.lostSec}`);
    assert.ok(c.rating === "good" || c.rating === "normal" || c.rating === "low");
  });

  it("a tack that did not go through is cancelled and not rated", () => {
    const c = measureFromTrip(visor(), rowsOf(trip({ back: true })), null)!;
    assert.equal(c.cancelled, true);
    assert.equal(c.rating, null);
  });

  it("nothing when the recording does not reach before the start", () => {
    assert.equal(measureFromTrip(visor(), rowsOf(trip({ fromS: 1 })), null), null);
    assert.equal(measureFromTrip(visor({ executionMs: null }), rowsOf(trip()), null), null);
  });

  describe("on disk", () => {
    let dir = "";
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "tackfill-"));
      fs.mkdirSync(path.join(dir, "trips"));
      fs.writeFileSync(path.join(dir, "trips", "trip-20261208-125800-abcde.jsonl"), trip().map((l) => JSON.stringify(l)).join("\n") + "\n");
    });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it("reads only the lines inside the windows", async () => {
      const rows = await readTripRows(path.join(dir, "trips", "trip-20261208-125800-abcde.jsonl"), [[T0, T0 + 5000]]);
      assert.equal(rows.length, 6);
      assert.equal(rows[0].ts, T0);
    });

    it("measures the old visor tacks a recording covers, and the log keeps them", async () => {
      const file = path.join(dir, "tack-log.jsonl");
      const log = new TackLog(file);
      const covered = visor();
      const noStart = visor({ ts: T0 + 150_000, executionMs: null });
      const pastTheEnd = visor({ ts: T0 + 190_000 });
      const plugin = visor({ ts: T0 + 60_000, from: "plugin" });
      for (const e of [covered, plugin, noStart, pastTheEnd]) log.add(e);
      const { changes, tried, skipped } = await backfillFromTrips(log.list(), path.join(dir, "trips"));
      assert.equal(tried, 3);
      assert.equal(skipped, 2);
      assert.deepEqual([...changes.keys()], [covered.ts]);
      assert.equal(log.patch(changes), 1);
      const again = new TackLog(file);
      const e = again.get(covered.ts)!;
      assert.equal(e.measuredFrom, "trip");
      assert.equal(e.from, "visor");
      assert.equal(e.executionMs, 10_000);
      assert.equal(e.pre.sog, 5);
      assert.ok(e.analysis);
      assert.deepEqual(again.get(noStart.ts), noStart);
      assert.equal(again.get(plugin.ts)!.measuredFrom, undefined);
    });
  });
});
