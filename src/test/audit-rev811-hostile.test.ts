// Safety audit of Rev811 (GPT, 2026-11-28): reproductions of the CRITICAL
// findings against a HOSTILE pypilot double. Values carry their real age,
// echoes are late, and the cache keeps what the previous mode left behind.
// Every test here is expected to FAIL on Rev811 and pass once fixed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { AutopilotProvider } from "../autopilot-provider";

const D = Math.PI / 180;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Hostile double: nothing refreshes unless the test says so. `ageMs` per
 *  key says how long ago it arrived; mode echoes after `echoMs`. */
function hostile(init: Record<string, unknown>, ageMs: Record<string, number> = {}, skWind?: { value: number; ageMs: number | null }, noEcho: (name: string, value: unknown) => boolean = () => false) {
  const values: Record<string, unknown> = { "ap.modes": ["compass", "gps", "wind", "true wind"], ...init };
  const arrived: Record<string, number> = {};
  const now = Date.now();
  for (const k of Object.keys(values)) arrived[k] = now - (ageMs[k] ?? 0);
  const writes: Array<{ name: string; value: unknown }> = [];
  let seq = 0;
  const seqOf: Record<string, number> = {};
  let provider: AutopilotProvider | null = null;
  const client = {
    connected: true,
    healthy: true,
    set(name: string, value: unknown) {
      writes.push({ name, value });
      if (noEcho(name, value)) return true;   // delivered, never applied
      setTimeout(() => {
        values[name] = value; arrived[name] = Date.now(); seqOf[name] = ++seq;
        provider?.receiveValue(name, value);
      }, 60);
      return true;
    },
    getValues: () => values,
    getValueAgeMs: (k: string) => (k in arrived ? Date.now() - arrived[k] : null),
    receiptSeq: () => seq,
    receivedSince: (k: string, s0: number) => (seqOf[k] ?? 0) > s0,
    /** test hook: a fresh sensor reading arrives now */
    feed(k: string, v: unknown) { values[k] = v; arrived[k] = Date.now(); seqOf[k] = ++seq; },
  };
  const app = {
    getSelfPath(path: string) {
      if (skWind && (path === "environment.wind.angleApparent" || path === "environment.wind.angleTrueWater")) {
        const ts = skWind.ageMs == null ? undefined : new Date(Date.now() - skWind.ageMs).toISOString();
        return { value: skWind.value, timestamp: ts };
      }
      return undefined;
    },
  };
  return {
    client, app, writes, values,
    attach(p: AutopilotProvider) {
      provider = p;
      for (const [k, v] of Object.entries(values)) p.receiveValue(k, v);
    },
  };
}

const cmdWrites = (w: Array<{ name: string; value: unknown }>) =>
  w.filter((x) => x.name === "ap.heading_command").map((x) => Number(x.value));

describe("audit Rev811 (GPT) - critical findings, hostile pypilot", () => {
  it("F2: wind -> compass never writes the old wind angle as a compass course", async () => {
    // Engaged in wind at AWA 45; real compass heading ~200. ap.heading (10 s
    // watch) still holds the wind-mode value 45, received 4 s ago.
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "ap.heading": 45 },
      { "ap.heading": 4000 },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    // No fresh compass either: the change itself must be refused.
    await assert.rejects(() => (p.toProviderInterface() as any).setMode("compass", "_default"), /no fresh/);
    await sleep(2500);
    assert.ok(!cmdWrites(sim.writes).some((v) => Math.abs(v - 45) < 1),
      `wrote the wind angle 45 as a compass course: ${JSON.stringify(cmdWrites(sim.writes))}`);
  });

  it("F1: engage from the API with no measurement of the mode does not enable", async () => {
    // Standby in compass, nothing received about the heading.
    const sim = hostile({ "ap.enabled": false, "ap.mode": "compass", "ap.heading_command": 120 });
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await (p.toProviderInterface() as any).engage("_default"); } catch { /* refusal is fine */ }
    await sleep(300);
    assert.ok(!sim.writes.some((w) => w.name === "ap.enabled" && w.value === true),
      `enabled with no anchor: ${JSON.stringify(sim.writes)}`);
  });

  it("F1b: engage does not anchor to an ap.heading one minute old", async () => {
    const sim = hostile(
      { "ap.enabled": false, "ap.mode": "compass", "ap.heading_command": 120, "ap.heading": 300 },
      { "ap.heading": 60_000 },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await (p.toProviderInterface() as any).engage("_default"); } catch { /* refusal is fine */ }
    await sleep(300);
    assert.ok(!cmdWrites(sim.writes).includes(300), `anchored to a 60 s old heading: ${JSON.stringify(sim.writes)}`);
  });

  it("F3: a virtual tack does not plan from a Signal K wind angle one hour old", async () => {
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "imu.heading_lowpass": 315 },
      {},
      { value: 45 * D, ageMs: 3_600_000 },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    await assert.rejects(() => p.startVirtualTack({ direction: "starboard" }), /wind/i);
    p.cancelVirtualTack?.("test end");
  });

  it("F3b: with no wind angle a virtual tack refuses, it does not mirror the target", async () => {
    const sim = hostile({ "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "imu.heading_lowpass": 315 });
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    await assert.rejects(() => p.startVirtualTack({ direction: "starboard" }), /wind/i);
    p.cancelVirtualTack?.("test end");
  });

  it("F3c: a Signal K wind angle with no timestamp is not fresh", async () => {
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "imu.heading_lowpass": 315 },
      {},
      { value: 45 * D, ageMs: null },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    await assert.rejects(() => p.startVirtualTack({ direction: "starboard" }), /wind/i);
    p.cancelVirtualTack?.("test end");
  });

  it("F6: +1 with the target unknown is refused, never 'course 1'", async () => {
    const sim = hostile({ "ap.enabled": true, "ap.mode": "compass" });
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await (p.toProviderInterface() as any).adjustTarget(1 * D, "_default"); } catch { /* refusal is fine */ }
    await sleep(200);
    assert.deepEqual(cmdWrites(sim.writes), [], `wrote from base 0: ${JSON.stringify(sim.writes)}`);
  });

  it("F19: a compass tack with no valid tack angle is refused, never a default 100", async () => {
    const sim = hostile({ "ap.enabled": true, "ap.mode": "compass", "ap.heading_command": 10, "imu.heading_lowpass": 10 });
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await (p.toProviderInterface() as any).tack("port", "_default"); } catch { /* refusal is fine */ }
    await sleep(200);
    assert.ok(!cmdWrites(sim.writes).some((v) => Math.abs(((v - 270) % 360 + 360) % 360) < 1),
      `tacked by a made-up 100 deg: ${JSON.stringify(sim.writes)}`);
  });

  it("G1/G2 (Gemini): no compass step is written while pypilot has not confirmed compass", async () => {
    // pypilot takes the write but stays in wind (never echoes compass).
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "imu.heading_lowpass": 315 },
      {},
      { value: 45 * D, ageMs: 0 },
      (n, v) => n === "ap.mode" && v === "compass",
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await p.startVirtualTack({ direction: "starboard" }); } catch { /* refusal is fine */ }
    await sleep(2500);
    const afterCompass = sim.writes.slice(sim.writes.findIndex((w) => w.name === "ap.mode" && w.value === "compass") + 1);
    assert.deepEqual(cmdWrites(afterCompass), [], `compass course written in wind mode: ${JSON.stringify(afterCompass)}`);
    p.cancelVirtualTack?.("test end");
  });

  it("G4 (Gemini): a virtual tack ends (fails) when the heading stops being fresh, it does not hang", async () => {
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "imu.heading_lowpass": 315 },
      {},
      { value: 45 * D, ageMs: 0 },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    try { await p.startVirtualTack({ direction: "starboard" }); } catch { /* refusal is fine */ }
    // nothing refreshes imu.heading_lowpass: after 3 s it is stale
    await sleep(12_000);
    assert.equal(p.isVirtualTackActive(), false, `still ${p.getVirtualTackState()?.phase} with no heading for 12 s`);
    p.cancelVirtualTack?.("test end");
  });

  it("F2b: wind -> compass with a fresh compass anchors to the compass, after pypilot confirms", async () => {
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "wind", "ap.heading_command": 45, "ap.heading": 45, "imu.heading_lowpass": 200 },
      { "ap.heading": 4000 },
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    const keep = setInterval(() => sim.client.feed("imu.heading_lowpass", 200), 500);
    try {
      await (p.toProviderInterface() as any).setMode("compass", "_default");
      await sleep(2500);
      const cmds = cmdWrites(sim.writes);
      assert.ok(!cmds.some((v) => Math.abs(v - 45) < 1), `wrote 45: ${JSON.stringify(cmds)}`);
      assert.ok(cmds.some((v) => Math.abs(v - 200) < 1), `no anchor to the compass 200: ${JSON.stringify(cmds)}`);
    } finally { clearInterval(keep); }
  });

  it("F7/#13: hold compass writes no target while pypilot has not confirmed compass", async () => {
    const sim = hostile(
      { "ap.enabled": true, "ap.mode": "nav", "ap.heading_command": 90, "imu.heading_lowpass": 100 },
      {}, undefined,
      (n, v) => n === "ap.mode" && v === "compass",
    );
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    await assert.rejects(() => p.holdCompass(0, "test"), /did not confirm/);
    assert.deepEqual(cmdWrites(sim.writes), []);
  });

  it("F7: a sailor's target during the hold-compass verification is not overwritten", async () => {
    const sim = hostile({ "ap.enabled": true, "ap.mode": "nav", "ap.heading_command": 90, "imu.heading_lowpass": 100 });
    const p = new AutopilotProvider(sim.client as any, sim.app);
    sim.attach(p);
    const keep = setInterval(() => sim.client.feed("imu.heading_lowpass", 100), 500);
    // pypilot "keeps" its own command after the mode change: forces a rewrite attempt
    try {
      const run = p.holdCompass(10 * D, "test");
      await sleep(700);   // echo + 400 ms, first target written
      await (p.toProviderInterface() as any).setTarget(250 * D, "_default");   // the sailor
      await run.catch(() => { /* superseded is fine */ });
      await sleep(1500);
      const cmds = cmdWrites(sim.writes);
      assert.ok(Math.abs(cmds[cmds.length - 1] - 250) < 0.01, `the sailor's 250 must stand: ${JSON.stringify(cmds)}`);
    } finally { clearInterval(keep); }
  });
});
