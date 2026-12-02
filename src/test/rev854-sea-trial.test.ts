// Rev854 (Carlos sea trial 2026-12-02): in GPS and NAV modes pypilot steers
// by the GPS track, so a steady compass offset is not a heading error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { steersByTrack } from "../alarms";

test("GPS and NAV steer by the track; compass and wind modes do not", () => {
  assert.equal(steersByTrack({ sample: { mode: "nav" } }), true);
  assert.equal(steersByTrack({ sample: { mode: "gps" } }), true);
  assert.equal(steersByTrack({ sample: { mode: "compass" } }), false);
  assert.equal(steersByTrack({ sample: { mode: "wind" } }), false);
  assert.equal(steersByTrack({ sample: { mode: "true wind" } }), false);
  assert.equal(steersByTrack({ sample: null }), false);
});
