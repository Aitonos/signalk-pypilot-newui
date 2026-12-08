// Rev648 (Carlos 2026-11-06): pause / resume / discard the trip in progress.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { TripRecorder, TripSample } from "../trip-recorder";

const sample = (ts: number, lat: number): TripSample => ({
  ts, lat, lon: -8.8, sog: 2.5, cog: 0, heading: 0, tws: 6, twa: 0.8, aws: 7, awa: 0.6,
  heel: 0.1, rudder: null, depth: 10, servoCur: 1, servoVolt: 13, engaged: true, mode: "wind", state: "sailing",
});
const newRec = () => new TripRecorder({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "trip-")), flushIntervalMs: 3_600_000 } as any);

describe("trip controls (Rev648)", () => {
  it("while paused no sample, no distance and no time count; the jump on resume is not joined", () => {
    const r = newRec();
    r.start({ navStateAtStart: "sailing", gainsAtStart: null, revision: "test" });
    const id = r.currentTripId()!;
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) r.sample(sample(t0 + i * 1000, 42.27 + i * 0.0001));
    const before = r.summary(id) as any;
    assert.ok(r.pause(t0 + 30_000));
    assert.equal(r.isPaused(), true);
    assert.equal(r.pause(t0 + 31_000), false, "already paused");
    for (let i = 30; i < 60; i++) r.sample(sample(t0 + i * 1000, 42.30 + i * 0.0001));
    const during = r.summary(id) as any;
    assert.equal(during.sampleCount, 30);
    assert.equal(during.distanceNm, before.distanceNm);
    assert.ok(r.resume(t0 + 60_000));   // explicit times: on a fast CI runner pause and resume fell in the same ms
    r.sample(sample(t0 + 61_000, 42.40));          // 7 nm away: not joined
    const after = r.summary(id) as any;
    assert.equal(after.distanceNm, before.distanceNm);
    assert.ok(typeof after.pausedMs === "number");
    r.flushNow();
    const kinds = fs.readFileSync(r.jsonlPath(id), "utf8").trim().split("\n").map((l) => JSON.parse(l).type);
    assert.ok(kinds.includes("pause") && kinds.includes("resume"));
    r.discardCurrent();
  });

  it("discard throws the trip in progress away, files included", () => {
    const r = newRec();
    r.start({ navStateAtStart: "sailing", gainsAtStart: null, revision: "test" });
    const id = r.currentTripId()!;
    r.sample(sample(Date.now(), 42.27));
    r.flushNow();
    const file = r.jsonlPath(id);
    assert.ok(fs.existsSync(file));
    assert.ok(r.discardCurrent());
    assert.equal(r.isRecording(), false);
    assert.equal(fs.existsSync(file), false);
    assert.equal(r.discardCurrent(), false, "nothing left to discard");
  });
});

// Rev872 (Carlos 2026-12-08): anchored time is not "underway".
describe("trip recorder - anchored inside a trip (Rev872)", () => {
  it("anchored time goes to anchoredMs; no distance, no averages from it", () => {
    const r = newRec();
    r.start({ navStateAtStart: "sailing", gainsAtStart: null, revision: "test" });
    const id = r.currentTripId()!;
    const t0 = Date.now();
    for (let i = 0; i < 60; i++) r.sample(sample(t0 + i * 1000, 42.27 + i * 0.0001));
    const sailed = r.summary(id) as any;
    // 10 minutes at anchor, swinging (positions jitter, SOG 0)
    for (let i = 60; i < 660; i++) r.sample({ ...sample(t0 + i * 1000, 42.2759 + (i % 2) * 0.00005), sog: 0, state: "anchored" });
    const anchored = r.summary(id) as any;
    assert.equal(anchored.distanceNm, sailed.distanceNm, "swinging adds no distance");
    assert.equal(Math.round(anchored.sogAvgKn * 10), Math.round(sailed.sogAvgKn * 10), "SOG 0 at anchor not in the average");
    assert.ok(anchored.anchoredMs >= 599_000 && anchored.anchoredMs <= 601_000, `anchoredMs ${anchored.anchoredMs}`);
    r.discardCurrent();
  });
});

// Rev873 (Carlos 2026-12-08): the anchor position in the logbook.
describe("trip recorder - anchorings from AnchorWatch (Rev873)", () => {
  it("keeps when and where the anchor went down, a re-set, and the lift", () => {
    const r = newRec();
    r.start({ navStateAtStart: "sailing", gainsAtStart: null, revision: "test" });
    const id = r.currentTripId()!;
    const t0 = Date.now();
    for (let i = 0; i < 60; i++) r.sample(sample(t0 + i * 1000, 42.27 + i * 0.0001));
    const pos = { latitude: 42.2761, longitude: -8.7347 };
    r.anchorSeen("on", pos, t0 + 61_000);
    r.anchorSeen("on", pos, t0 + 62_000);                                  // same: nothing new
    r.anchorSeen(null, null, t0 + 63_000);                                 // path gone (restart): not a lift
    r.anchorSeen("on", { latitude: 42.2766, longitude: -8.7347 }, t0 + 64_000);   // ~55 m: re-set
    r.anchorSeen("off", null, t0 + 3_600_000);
    const sum = r.summary(id) as any;
    assert.equal(sum.anchors.length, 1);
    assert.equal(sum.anchors[0].dropTs, t0 + 61_000);
    assert.equal(sum.anchors[0].lat, 42.2766);
    assert.equal(sum.anchors[0].liftTs, t0 + 3_600_000);
    r.discardCurrent();
  });
});
