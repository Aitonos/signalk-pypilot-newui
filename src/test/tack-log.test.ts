// tack-log.ts (Rev872): the tack history kept by the plugin.
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import { TackLog, TackLogEntry, cleanEntry, TACK_LOG_MAX } from "../tack-log";

const entry = (ts: number, over: Partial<TackLogEntry> = {}): TackLogEntry => ({
  ts, kind: "tack",
  pre: { tws: 14, awa: 33, sog: 5.5 }, post: { tws: 14, awa: 41, sog: 4.2 },
  retention: 76, recoverySec: 22, executionMs: 9000, from: "plugin", ...over,
});

describe("TackLog", () => {
  let dir = "";
  let file = "";
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "tacklog-")); file = path.join(dir, "tack-log.jsonl"); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it("keeps what it is given across a restart", () => {
    const now = Date.now();
    new TackLog(file).add(entry(now - 1000));
    new TackLog(file).add(entry(now));
    const again = new TackLog(file).list();
    assert.equal(again.length, 2);
    assert.equal(again[1].ts, now);
  });

  it("lists from a date", () => {
    const now = Date.now();
    const log = new TackLog(file);
    log.add(entry(now - 3 * 86_400_000));
    log.add(entry(now - 1000));
    assert.equal(log.list(now - 86_400_000).length, 1);
  });

  it("imports a screen's old log once: same manoeuvre (within 3 s) not twice", () => {
    const now = Date.now();
    const log = new TackLog(file);
    log.add(entry(now - 60_000));
    const added = log.import([entry(now - 61_500), entry(now - 30_000), { ts: "x" }, null]);
    assert.equal(added, 1);
    assert.equal(new TackLog(file).list().length, 2);
  });

  it("refuses entries that are not tacks", () => {
    assert.equal(cleanEntry({ ts: Date.now() }), null);                 // no pre
    assert.equal(cleanEntry({ ts: 5, pre: {} }), null);                  // 1970
    assert.equal(cleanEntry({ ts: Date.now() + 5 * 86_400_000, pre: {} }), null);
    const ok = cleanEntry({ ts: Date.now(), pre: { sog: 5, tws: "x" }, kind: "jibe", junk: 1 });
    assert.ok(ok);
    assert.equal(ok!.kind, "jibe");
    assert.equal(ok!.pre.tws, null);
    assert.equal((ok as any).junk, undefined);
  });

  it("clears", () => {
    const log = new TackLog(file);
    log.add(entry(Date.now()));
    log.clear();
    assert.equal(new TackLog(file).list().length, 0);
  });

  it("keeps at most TACK_LOG_MAX entries", () => {
    const log = new TackLog(file);
    const now = Date.now();
    const many = Array.from({ length: TACK_LOG_MAX + 5 }, (_, i) => entry(now - (TACK_LOG_MAX + 5 - i) * 60_000));
    log.import(many);
    assert.equal(new TackLog(file).list().length, TACK_LOG_MAX);
  });
});
