// gnss-null-filter.ts (Rev906): a main GPS without a fix gives way to the backup.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { makeGnssNullFilter, providerOf } from "../gnss-null-filter";

const SELF = "vessels.urn:mrn:imo:mmsi:228023660";

function rmc(source: string, pos: any, sog: any, cog: any, context: string | undefined = SELF) {
  return {
    context,
    updates: [{
      $source: source,
      values: [
        { path: "navigation.position", value: pos },
        { path: "navigation.courseOverGroundTrue", value: cog },
        { path: "navigation.speedOverGround", value: sog },
        { path: "navigation.magneticVariation", value: null },
        { path: "navigation.datetime", value: "2026-12-12T17:00:00.000Z" },
      ],
    }],
  };
}

function run(main: string, delta: any) {
  const f = makeGnssNullFilter(() => main, () => SELF, () => 1000);
  let out: any = undefined;
  let calls = 0;
  f.handler(delta, (d) => { out = d; calls++; });
  return { f, out, calls };
}

const paths = (d: any) => d.updates[0].values.map((v: any) => v.path);
const POS = { latitude: 42.27, longitude: -8.73 };

describe("providerOf", () => {
  it("takes the provider id of a $source", () => {
    assert.equal(providerOf("maiana.GN"), "maiana");
    assert.equal(providerOf("pypilot"), "pypilot");
    assert.equal(providerOf(undefined), "");
  });
});

describe("gnss null filter", () => {
  it("is off with no main GPS: the delta passes untouched", () => {
    const d = rmc("maiana.GN", null, null, null);
    const { out, calls, f } = run("", d);
    assert.equal(calls, 1);
    assert.equal(out.updates[0].values.length, 5);
    assert.equal(f.stats().dropped, 0);
  });

  it("drops the main GPS's nulls and its time when there is no fix", () => {
    const { out, calls, f } = run("maiana", rmc("maiana.GN", null, null, null));
    assert.equal(calls, 1);
    assert.deepEqual(paths(out), ["navigation.magneticVariation"]);
    assert.equal(f.stats().dropped, 4);
    assert.equal(f.stats().lastDroppedTs, 1000);
    assert.deepEqual(f.stats().byKey, { position: 1, sog: 1, cog: 1, datetime: 1 });
    assert.equal(f.stats().fixLost, 1);
    assert.equal(f.stats().lastFixLostTs, 1000);
  });

  it("covers every talker of the provider", () => {
    const { out } = run("maiana", rmc("maiana.GP", null, null, null));
    assert.deepEqual(paths(out), ["navigation.magneticVariation"]);
  });

  it("with a fix nothing goes, not even a null COG (stopped boat, Rev909)", () => {
    const { out, f } = run("maiana", rmc("maiana.GN", POS, 0, null));
    assert.equal(out.updates[0].values.length, 5);
    assert.equal(f.stats().dropped, 0);
    assert.equal(f.stats().fixLost, 0);
    const all = run("maiana", rmc("maiana.GN", POS, 2.1, 1.5)).out;
    assert.equal(all.updates[0].values.length, 5);
  });

  it("remembers the fix state for updates without a position, counts each loss once", () => {
    let t = 1000;
    const f = makeGnssNullFilter(() => "maiana", () => SELF, () => t);
    const cogOnly = () => ({ context: SELF, updates: [{ $source: "maiana.GN", values: [{ path: "navigation.courseOverGroundTrue", value: null }] }] });
    let out: any;
    const next = (d: any) => { out = d; };
    f.handler(cogOnly(), next);                       // no position seen yet: passes
    assert.equal(out.updates[0].values.length, 1);
    f.handler(rmc("maiana.GN", null, null, null), next);   // fix lost
    t = 2000;
    f.handler(rmc("maiana.GN", null, null, null), next);   // still lost: not a new loss
    f.handler(cogOnly(), next);                       // no fix: dropped
    assert.equal(out.updates[0].values.length, 0);
    assert.equal(f.stats().fixLost, 1);
    assert.equal(f.stats().lastFixLostTs, 1000);
    f.handler(rmc("maiana.GN", POS, 0, null), next);  // fix back: everything passes
    assert.equal(out.updates[0].values.length, 5);
    f.handler(cogOnly(), next);
    assert.equal(out.updates[0].values.length, 1);
    t = 3000;
    f.handler(rmc("maiana.GN", null, null, null), next);   // second loss
    assert.equal(f.stats().fixLost, 2);
    assert.equal(f.stats().lastFixLostTs, 3000);
  });

  it("leaves other sources alone (the backup's nulls are its own business)", () => {
    const { out, f } = run("maiana", rmc("gnss.GN", null, null, null));
    assert.equal(out.updates[0].values.length, 5);
    assert.equal(f.stats().dropped, 0);
  });

  it("leaves other vessels alone and treats a missing context as self", () => {
    assert.equal(run("maiana", rmc("maiana.GN", null, null, null, "vessels.urn:mrn:imo:mmsi:224000000")).out.updates[0].values.length, 5);
    assert.deepEqual(paths(run("maiana", rmc("maiana.GN", null, null, null, undefined)).out), ["navigation.magneticVariation"]);
    assert.deepEqual(paths(run("maiana", rmc("maiana.GN", null, null, null, "vessels.self")).out), ["navigation.magneticVariation"]);
  });

  it("remembers the providers that publish our position", () => {
    const f = makeGnssNullFilter(() => "", () => SELF);
    const next = () => { /* */ };
    f.handler(rmc("maiana.GN", POS, 1, 1), next);
    f.handler(rmc("gnss.GN", POS, 1, 1), next);
    f.handler({ context: SELF, updates: [{ $source: "viento.WI", values: [{ path: "environment.wind.speedApparent", value: 3 }] }] }, next);
    assert.deepEqual(f.seenProviders(), ["gnss", "maiana"]);
  });

  it("never throws on odd deltas", () => {
    for (const d of [null, {}, { updates: null }, { context: SELF, updates: [null, { $source: "maiana.GN" }, { $source: "maiana.GN", values: [null] }] }]) {
      const { calls } = run("maiana", d);
      assert.equal(calls, 1);
    }
  });
});

import { gnssNow } from "../gnss-null-filter";

describe("gnssNow (Rev907)", () => {
  const NOW = Date.parse("2026-12-13T15:00:10.000Z");
  const tree: Record<string, any> = {
    "navigation.position": { value: { latitude: 42, longitude: -8 }, $source: "gnss.GN", timestamp: "2026-12-13T15:00:09.000Z" },
    "navigation.speedOverGround": { value: 2, $source: "maiana.GP", timestamp: "2026-12-13T15:00:10.000Z" },
    "navigation.courseOverGroundTrue": { value: null, $source: "maiana.GN", timestamp: "2026-12-13T15:00:10.000Z" },
  };
  it("says which source feeds each value and whether it is the main GPS", () => {
    const r = gnssNow((p) => tree[p], "maiana", NOW);
    assert.deepEqual(r.position, { path: "navigation.position", connection: "gnss", source: "gnss.GN", ageMs: 1000, role: "backup", empty: false });
    assert.deepEqual(r.sog, { path: "navigation.speedOverGround", connection: "maiana", source: "maiana.GP", ageMs: 0, role: "main", empty: false });
    assert.equal(r.cog.role, "main");          // Rev909: the source still counts
    assert.equal(r.cog.empty, true);           // but its value is empty (stopped)
    assert.deepEqual(r.datetime, { path: "navigation.datetime", connection: null, source: null, ageMs: null, role: "none", empty: true });
  });
  it("with no main GPS chosen, every source is just a source (backup)", () => {
    assert.equal(gnssNow((p) => tree[p], "", NOW).sog.role, "backup");
  });
  it("survives a throwing getSelfPath", () => {
    assert.equal(gnssNow(() => { throw new Error("x"); }, "maiana", NOW).position.role, "none");
  });
});
