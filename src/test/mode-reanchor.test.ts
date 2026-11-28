// Rev295 / Rev812: target to write after a mode change and before an engage.
// Rev812 (safety audit 2026-11-28): decisions take only fresh measurements;
// none for the destination space = refuse.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { decideReAnchor, decideEngageAnchor, FreshMeasurements } from "../mode-reanchor";

const none: FreshMeasurements = { apHeadingDeg: null, compassDeg: null, awaDeg: null, twaDeg: null };
const all: FreshMeasurements = { apHeadingDeg: 33, compassDeg: 200, awaDeg: 45, twaDeg: -120 };

describe("decideReAnchor - same target space: nothing to do", () => {
  for (const [a, b] of [["compass", "gps"], ["compass", "nav"], ["gps", "nav"], ["wind", "true wind"], ["true wind", "wind"], ["compass", "compass"]]) {
    it(`${a} -> ${b}`, () => {
      const d = decideReAnchor(a, b, none);
      assert.equal(d.shouldReAnchor, false);
      assert.equal(d.refuse, false);
    });
  }
});

describe("decideReAnchor - across the boundary", () => {
  it("compass -> wind anchors to the fresh apparent wind angle", () => {
    const d = decideReAnchor("compass", "wind", all);
    assert.equal(d.shouldReAnchor, true);
    assert.equal(d.valueDeg, 45);
    assert.equal(d.source, "awaDeg");
  });
  it("gps -> true wind anchors to the fresh true wind angle", () => {
    const d = decideReAnchor("gps", "true wind", all);
    assert.equal(d.valueDeg, -120);
    assert.equal(d.source, "twaDeg");
  });
  it("wind -> compass anchors to the fresh compass, NEVER to ap.heading (the wind angle)", () => {
    const d = decideReAnchor("wind", "compass", all);
    assert.equal(d.valueDeg, 200);
    assert.equal(d.source, "compassDeg");
  });
  it("wind -> nav: pypilot steers the route, no anchor, not refused", () => {
    const d = decideReAnchor("wind", "nav", none);
    assert.equal(d.shouldReAnchor, false);
    assert.equal(d.refuse, false);
  });
  it("wind -> gps: no fresh GPS track source, refused", () => {
    assert.equal(decideReAnchor("wind", "gps", all).refuse, true);
  });
});

describe("decideReAnchor - no fresh measurement: refuse", () => {
  it("compass -> wind with no fresh AWA", () => {
    const d = decideReAnchor("compass", "wind", { ...all, awaDeg: null });
    assert.equal(d.refuse, true);
    assert.equal(d.shouldReAnchor, false);
  });
  it("wind -> compass with no fresh compass (ap.heading does not count)", () => {
    const d = decideReAnchor("wind", "compass", { ...all, compassDeg: null });
    assert.equal(d.refuse, true);
  });
  it("NaN / Infinity are missing", () => {
    assert.equal(decideReAnchor("compass", "wind", { ...all, awaDeg: NaN }).refuse, true);
    assert.equal(decideReAnchor("wind", "compass", { ...all, compassDeg: Infinity }).refuse, true);
  });
  it("0 is a valid anchor", () => {
    const d = decideReAnchor("compass", "wind", { ...none, awaDeg: 0 });
    assert.equal(d.shouldReAnchor, true);
    assert.equal(d.valueDeg, 0);
  });
  it("upper case and spaces in mode names", () => {
    assert.equal(decideReAnchor("  COMPASS ", "Wind", all).valueDeg, 45);
  });
});

describe("decideEngageAnchor", () => {
  it("compass: fresh ap.heading first", () => {
    assert.equal(decideEngageAnchor("compass", all).valueDeg, 33);
  });
  it("compass without ap.heading: the fresh compass", () => {
    assert.equal(decideEngageAnchor("compass", { ...all, apHeadingDeg: null }).valueDeg, 200);
  });
  it("wind without ap.heading: the fresh AWA; true wind: the fresh TWA", () => {
    assert.equal(decideEngageAnchor("wind", { ...all, apHeadingDeg: null }).valueDeg, 45);
    assert.equal(decideEngageAnchor("true wind", { ...all, apHeadingDeg: null }).valueDeg, -120);
  });
  it("gps without ap.heading: refused (the compass is not the GPS track)", () => {
    assert.equal(decideEngageAnchor("gps", { ...all, apHeadingDeg: null }).refuse, true);
  });
  it("nothing fresh: refused", () => {
    const d = decideEngageAnchor("compass", none);
    assert.equal(d.refuse, true);
    assert.equal(d.shouldReAnchor, false);
  });
  it("nav: never anchors, never refuses", () => {
    const d = decideEngageAnchor("nav", none);
    assert.equal(d.shouldReAnchor, false);
    assert.equal(d.refuse, false);
  });
});
