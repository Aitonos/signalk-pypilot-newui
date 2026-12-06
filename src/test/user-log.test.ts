// user-log.ts (Rev857): what each user does, kept 90 days.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import { UserLog, UserLogEntry, pickDetail, actionOf, toCsv, toGpx, USER_LOG_KEEP_DAYS } from "../user-log";

const entry = (over: Partial<UserLogEntry> = {}): UserLogEntry => ({
  ts: Date.now(), user: "Lucia", level: "full", deviceId: "a".repeat(32), device: "Tablet caña", ip: "192.168.1.20",
  action: "engage", status: 200, lat: 42.27, lon: -8.73, sog: 2.5, cog: 1, heading: 1.1, engaged: true, mode: "compass", target: 1.2,
  ...over,
});

describe("user-log", () => {
  it("never keeps a PIN or a password, only whitelisted fields", () => {
    const d = pickDetail({ pin: "1234", newPin: "5678", currentPin: "1111", sshPassword: "x", password: "y", value: "wind", direction: "port" }, { id: "abc" });
    assert.deepEqual(d, { value: "wind", direction: "port", id: "abc" });
    assert.equal(pickDetail({ pin: "1234" }), undefined);
    assert.equal(JSON.stringify(pickDetail({ alias: "Lucia", pin: "9876" })).includes("9876"), false);
    assert.deepEqual(pickDetail({ deviceId: "0123456789abcdef0123456789abcdef", helm: true }), { deviceId: "01234567", helm: true }, "a device id is cut to 8");
  });

  it("names the orders for people", () => {
    assert.equal(actionOf("post", "/ap/engage"), "engage");
    assert.equal(actionOf("put", "/ap/mode"), "mode");
    assert.equal(actionOf("post", "/ap/tack/:direction"), "tack");
    assert.equal(actionOf("post", "/virtual-tack/start"), "tack-wind");
    assert.equal(actionOf("post", "/alarms/ack/:id"), "alarm-silence");
    assert.equal(actionOf("post", "/access/pin-unlock"), "pin-unlock");
    assert.equal(actionOf("delete", "/trip-recorder/trip/:id"), "DELETE /trip-recorder/trip/:id");
  });

  it("one file per day, read back by day and user, pruned after 90 days", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "userlog-"));
    const log = new UserLog(dir);
    const now = Date.now();
    log.write(entry({ ts: now }));
    log.write(entry({ ts: now + 1000, user: null, level: null, action: "pin-unlock", status: 403 }));
    log.write(entry({ ts: now + 2000, user: "Signal K app", device: "Signal K API" }));
    const day = log.days()[0];
    assert.equal(log.read(day).length, 3);
    assert.equal(log.read(day, "Lucia").length, 1);
    assert.equal(log.read(day, "").length, 1, "\"\" = the entries without a PIN");
    // An old day goes away.
    const old = new Date(now - (USER_LOG_KEEP_DAYS + 2) * 86400_000);
    const p = (n: number) => String(n).padStart(2, "0");
    const oldDay = `${old.getFullYear()}${p(old.getMonth() + 1)}${p(old.getDate())}`;
    fs.writeFileSync(log.fileOf(oldDay), JSON.stringify(entry({ ts: old.getTime() })) + "\n");
    assert.equal(log.days().includes(oldDay), true);
    assert.equal(log.prune(now), 1);
    assert.equal(log.days().includes(oldDay), false);
    assert.equal(log.days().includes(day), true);
  });

  it("CSV and GPX for the chart", () => {
    const rows = [entry(), entry({ lat: null, lon: null, action: "pin-lock" })];
    const csv = toCsv(rows);
    assert.match(csv.split("\n")[0], /^time,user,level,device,ip,action/);
    assert.equal(csv.trim().split("\n").length, 3);
    assert.match(csv, /Tablet caña/);
    const gpx = toGpx(rows, "day");
    assert.equal((gpx.match(/<wpt /g) || []).length, 1, "only the entries with a position");
    assert.match(gpx, /engage \(Lucia · Tablet caña\)/);
  });
});
