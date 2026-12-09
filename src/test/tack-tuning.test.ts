// tack-tuning.ts + xlsx-lite.ts (Rev876): settings per tack, change log,
// comparison by configuration, and the spreadsheet export.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";

import { snapshot, configId, diffSettings, compareConfigs, comparable, TuningLog, TACK_ALGO_VERSION } from "../tack-tuning";
import { buildXlsx, crc32 } from "../xlsx-lite";
import type { TackLogEntry } from "../tack-log";

// Rev879: a tack measured with the analysis; `lost` = equivalent seconds lost
const tack = (ts: number, tws: number, lost: number, cfgProps: Record<string, unknown>, over: Partial<TackLogEntry> = {}, flags: string[] = []): TackLogEntry => {
  const cfg = snapshot(cfgProps, "Rev879", "ceñida");
  return {
    ts, kind: "tack", pre: { tws, awa: 33, sog: 5 }, post: { tws, awa: 41, sog: 4 },
    retention: 80, recoverySec: 20, executionMs: 9000, minKn: 2.5,
    cfg: cfg as any, cfgId: configId(cfg),
    analysis: { upwind: true, lostSec: lost, lostM: lost * 2, minKn: 2 + lost / 100, recoverS: 30 + lost, overshootDeg: 3, flags } as any,
    ...over,
  };
};

describe("tack tuning", () => {
  it("same settings = same id; any change = another id", () => {
    const a = snapshot({ tackExitAwaDeg: 45, tackExitMode: "auto", other: 1 }, "Rev876", "x");
    const b = snapshot({ tackExitMode: "auto", tackExitAwaDeg: 45 }, "Rev876", "x");
    assert.equal(configId(a), configId(b), "order and unrelated props do not matter");
    assert.notEqual(configId(a), configId(snapshot({ tackExitAwaDeg: 47, tackExitMode: "auto" }, "Rev876", "x")));
    assert.equal(configId(a), configId(snapshot({ tackExitAwaDeg: 45, tackExitMode: "auto" }, "Rev999", "x")), "a plugin release alone is not a new config (Rev879)");
    assert.notEqual(configId(a), configId({ ...a, algo: TACK_ALGO_VERSION + "x" }), "a new tack algorithm is");
    const old = { rev: "Rev876", profile: "x", settings: { tackExitAwaDeg: 45 } };
    assert.notEqual(configId(old), configId({ ...old, rev: "Rev877" }), "snapshots from before Rev879 keep their ids");
  });

  it("diff lists only the tack settings that changed", () => {
    const d = diffSettings({ tackExitAwaDeg: 45, tackLeadDeg: 0, foo: 1 }, { tackExitAwaDeg: 47, tackLeadDeg: 0, foo: 2 });
    assert.deepEqual(d, [{ field: "tackExitAwaDeg", from: 45, to: 47 }]);
  });

  it("compares configurations by wind band with medians, leaving out what is not comparable", () => {
    const t0 = Date.now() - 86_400_000;
    const A = { tackExitAwaDeg: 45 }, B = { tackExitAwaDeg: 47 };
    const entries = [
      tack(t0, 10, 20, A), tack(t0 + 1, 11, 22, A), tack(t0 + 2, 10, 24, A), tack(t0 + 3, 10, 26, A), tack(t0 + 4, 10, 200, A),
      tack(t0 + 10, 10, 14, B), tack(t0 + 11, 10, 18, B),
      tack(t0 + 12, 10, 999, B, { cancelled: true }), tack(t0 + 13, 10, 999, B, { kind: "jibe" }),
      tack(t0 + 14, 10, 999, B, {}, ["wind-shift"]), tack(t0 + 15, 10, 999, B, {}, ["back-to-back"]),
      tack(t0 + 16, 10, 999, B, { analysis: undefined }),
      tack(t0 + 6, 18, 40, A),
    ];
    const c = compareConfigs(entries);
    const a = c.find((x) => x.config?.settings.tackExitAwaDeg === 45)!;
    const b = c.find((x) => x.config?.settings.tackExitAwaDeg === 47)!;
    assert.equal(a.bands["8-12"].n, 5);
    assert.equal(a.bands["8-12"].few, false);
    assert.equal(a.bands["8-12"].lostSec, 24, "median: one very bad tack does not drag it");
    assert.equal(a.bands["8-12"].lostP25, 22);
    assert.equal(a.bands["8-12"].lostP75, 26);
    assert.equal(a.bands[">16"].n, 1);
    assert.equal(b.bands["8-12"].n, 2, "cancelled, gybe, wind shift, back-to-back and unmeasured left out");
    assert.equal(b.bands["8-12"].few, true);
    assert.equal(b.bands["8-12"].lostSec, 16);
  });

  it("only tacks measured with the analysis are comparable", () => {
    const e = tack(1, 10, 20, {});
    assert.equal(comparable(e), true);
    assert.equal(comparable({ ...e, analysis: { ...e.analysis!, lostSec: null } }), false);
    assert.equal(comparable({ ...e, analysis: { ...e.analysis!, upwind: false } }), false);
    assert.equal(comparable({ ...e, cfgId: undefined }), false);
  });

  it("the change log keeps what was written", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tune-")), "c.jsonl");
    const log = new TuningLog(f);
    log.add({ ts: 1, field: "tackExitAwaDeg", from: 41, to: 45, who: "Carlos · Tablet" });
    log.add({ ts: 2, field: "revision", from: "Rev875", to: "Rev876", who: "plugin update" });
    const l = new TuningLog(f).list();
    assert.equal(l.length, 2);
    assert.equal(l[0].to, 45);
  });
});

describe("xlsx export", () => {
  /** Reads a stored (uncompressed) zip: name -> content. */
  const unzip = (buf: Buffer): Record<string, string> => {
    const out: Record<string, string> = {};
    let i = 0;
    while (buf.readUInt32LE(i) === 0x04034b50) {
      const crc = buf.readUInt32LE(i + 14);
      const size = buf.readUInt32LE(i + 18);
      const nlen = buf.readUInt16LE(i + 26);
      const elen = buf.readUInt16LE(i + 28);
      const name = buf.subarray(i + 30, i + 30 + nlen).toString("utf8");
      const data = buf.subarray(i + 30 + nlen + elen, i + 30 + nlen + elen + size);
      assert.equal(crc32(Buffer.from(data)), crc, `crc of ${name}`);
      out[name] = data.toString("utf8");
      i += 30 + nlen + elen + size;
    }
    assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50, "end of central directory");
    return out;
  };

  it("is a valid package with one sheet per table, numbers as numbers, text escaped", () => {
    const buf = buildXlsx([
      { name: "Tacks", rows: [["Date", "Speed", "Who"], ["2026-12-09 12:00:00", 4.5, "Carlos <tablet> & co"]] },
      { name: "Changes", rows: [["a"], [null]] },
    ]);
    const files = unzip(buf);
    assert.ok(files["[Content_Types].xml"].includes("sheet2.xml"));
    assert.ok(files["xl/workbook.xml"].includes('name="Tacks"') && files["xl/workbook.xml"].includes('name="Changes"'));
    const s1 = files["xl/worksheets/sheet1.xml"];
    assert.ok(s1.includes('<c r="B2"><v>4.5</v></c>'), "number cell");
    assert.ok(s1.includes("Carlos &lt;tablet&gt; &amp; co"), "escaped text");
    void zlib;
  });

  it("crc32 matches the standard value", () => {
    assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  });
});

describe("tack-tuning / turn by the true wind (Rev880)", () => {
  const base = { autowindEnabled: true, tackExitEnabled: true, tackLeadDeg: 0 };
  it("the apparent turn keeps the id of before; the true one is a new configuration", () => {
    const before = configId(snapshot(base, "Rev879", "p"));
    assert.equal(configId(snapshot({ ...base, tackTurnWind: "apparent" }, "Rev880", "p")), before);
    assert.notEqual(configId(snapshot({ ...base, tackTurnWind: "true" }, "Rev880", "p")), before);
  });

  it("set to the true wind but sailed by the apparent one: out of the comparison", () => {
    const fell = tack(Date.UTC(2026, 11, 10, 12), 9, 15, { ...base, tackTurnWind: "true" }, { vt: { mode: "apparent", fallback: "no-data" } as any });
    const sailed = tack(Date.UTC(2026, 11, 10, 12, 5), 9, 15, { ...base, tackTurnWind: "true" }, { vt: { mode: "true" } as any });
    const noVt = tack(Date.UTC(2026, 11, 10, 12, 10), 9, 15, { ...base, tackTurnWind: "true" });
    assert.equal(comparable(fell), false);
    assert.equal(comparable(sailed), true);
    assert.equal(comparable(noVt), false);
    // the apparent configuration does not need the record
    assert.equal(comparable(tack(Date.UTC(2026, 11, 10, 12, 15), 9, 15, base)), true);
    // AUTOWIND off: pypilot as it ships, the switch does nothing
    assert.equal(comparable(tack(Date.UTC(2026, 11, 10, 12, 20), 9, 15, { ...base, autowindEnabled: false, tackTurnWind: "true" })), true);
  });
});
