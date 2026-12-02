// Rev853 (Carlos 2026-12-02): a helm user only steers. Smart pilot settings,
// sensor helpers, tack catch-up and NAV need an admin user; the alarm
// settings sent to the same route stay open to any boat PIN.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SUPERVISOR_ADMIN_FIELD_RE } from "../constants";

const admin = ["apbSource", "autoDisengageOnLostAuthority", "autoProfileEnabled", "autoProfileHeavy",
  "failSafeBspKn", "gustStrategy", "leewayAdjustment", "navAdvanceOn", "profileAdvisorEnabled",
  "rollFfGain", "steerRecoveryEnabled", "tackCatchupDeg", "tackCatchupTauSec"];
const open = ["alarmsEnabled", "alarmLowVoltageV", "alarmPypilotDiscSec", "alarmServoTempC",
  "alarmServoMotorTempC", "lightWindKn", "lightWindAction"];

test("supervisor config: Smart pilot fields need an admin user", () => {
  for (const k of admin) assert.ok(SUPERVISOR_ADMIN_FIELD_RE.test(k), k);
});
test("supervisor config: alarm fields stay open to a helm user", () => {
  for (const k of open) assert.ok(!SUPERVISOR_ADMIN_FIELD_RE.test(k), k);
});
