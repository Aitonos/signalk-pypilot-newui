// close-hauled.ts (Rev865): tack exit by speed, anti-header, backed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CloseHauled, CloseHauledInput, CloseHauledOutput, CloseHauledOptions } from "../close-hauled";

const DT = 200;

interface Sim {
  ch: CloseHauled;
  t: number;
  cmd: number;            // pypilot's commanded angle (echoes our writes)
  base: Partial<CloseHauledInput>;
  log: CloseHauledOutput[];
}

function sim(opts: Partial<CloseHauledOptions>, cmd: number, base: Partial<CloseHauledInput> = {}): Sim {
  return { ch: new CloseHauled(opts), t: 1_000_000, cmd, base: { engaged: true, mode: "wind", awaDeg: cmd, awsKn: 20, yawRateDegS: 0, rollRateDegS: 0, stwKn: 7, tackBusy: false, ...base }, log: [] };
}

/** Run `ms` of ticks with input overrides (a function of elapsed ms allowed). */
function run(s: Sim, ms: number, over: Partial<CloseHauledInput> | ((e: number) => Partial<CloseHauledInput>) = {}): CloseHauledOutput[] {
  const outs: CloseHauledOutput[] = [];
  for (let e = 0; e < ms; e += DT) {
    s.t += DT;
    const o = typeof over === "function" ? over(e) : over;
    const out = s.ch.tick({ ...(s.base as CloseHauledInput), cmdDeg: s.cmd, ...o, nowMs: s.t });
    if (out.writeDeg != null) s.cmd = out.writeDeg;   // pypilot takes it
    outs.push(out);
    s.log.push(out);
  }
  return outs;
}

const events = (outs: CloseHauledOutput[]) => outs.flatMap((o) => o.events);
const writes = (outs: CloseHauledOutput[]) => outs.map((o) => o.writeDeg).filter((w): w is number => w != null);

/** A tack from `fromCmd` to its mirror: busy for 6 s, pypilot mirrors the
 *  command `mirrorDelayMs` after "done". */
function tack(s: Sim, speedAfter: number, mirrorDelayMs = 0, during = 4): CloseHauledOutput[] {
  const from = s.cmd;
  const outs = run(s, 6000, { tackBusy: true, stwKn: during });
  // done; pypilot's command may still be the old one for a moment
  outs.push(...run(s, mirrorDelayMs, { tackBusy: false, stwKn: speedAfter, awaDeg: -from }));
  s.cmd = -from;
  outs.push(...run(s, DT, { stwKn: speedAfter, awaDeg: -from }));
  return outs;
}

describe("tack exit", () => {
  it("starboard -> port: ends at -41, then closes to -33 as the log comes back", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);                       // 30 s at 7 kn before the tack
    const t = tack(s, 3.5);
    const ev = events(t);
    assert.ok(ev.some((e) => e.kind === "exit-start"), "exit started");
    assert.equal(s.cmd, -41);
    // speed comes back from 3.5 to 6.3 (90 %) over 30 s
    const outs = run(s, 40_000, (e) => ({ stwKn: Math.min(6.3, 3.5 + e / 30_000 * 2.8), awaDeg: s.cmd }));
    const w = writes(outs);
    assert.ok(w.every((x) => x <= -33 && x >= -41), "always on the new (port) side, between -41 and -33");
    assert.ok(events(outs).some((e) => e.kind === "exit-done"));
    assert.equal(s.cmd, -33);
  });

  it("port -> starboard mirrors exactly (+41 then +33)", () => {
    const s = sim({ tackExitEnabled: true }, -33);
    run(s, 31_000);
    tack(s, 3.5);
    assert.equal(s.cmd, 41);
    run(s, 40_000, (e) => ({ stwKn: Math.min(6.3, 3.5 + e / 30_000 * 2.8), awaDeg: s.cmd }));
    assert.equal(s.cmd, 33);
  });

  it("SAFETY: 'tack done' before pypilot mirrors the command never writes on the old side", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    const t = tack(s, 3.5, 1000);         // command still +33 for 1 s after done
    for (const w of writes(t)) assert.ok(w < 0, `wrote ${w} on the old side`);
    assert.equal(s.cmd, -41);
  });

  it("an aborted tack (command never changes side) starts no exit", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    run(s, 6000, { tackBusy: true });
    const outs = run(s, 5000, { tackBusy: false });   // still +33
    assert.equal(writes(outs).length, 0);
    assert.ok(!events(outs).some((e) => e.kind === "exit-start"));
  });

  it("no log before the tack: closes by time (40 s), never by SOG", () => {
    const s = sim({ tackExitEnabled: true }, 33, { stwKn: null });
    run(s, 31_000);
    const t = tack(s, null as any);
    const st = events(t).find((e) => e.kind === "exit-start") as any;
    assert.equal(st.byLog, false);
    run(s, 20_000, () => ({ stwKn: null, awaDeg: s.cmd }));
    assert.ok(s.cmd < -36 && s.cmd > -38.5, `half way by time, got ${s.cmd}`);
    run(s, 25_000, () => ({ stwKn: null, awaDeg: s.cmd }));
    assert.equal(s.cmd, -33);
  });

  it("a wave spike of the log then a slow-down reopens a little (leaky ratchet)", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 8000, { stwKn: 5.5, awaDeg: -41 });   // spike: closes
    const closed = s.cmd;
    run(s, 10_000, { stwKn: 3.6, awaDeg: -38 });  // slams into waves
    assert.ok(s.cmd < closed, `reopened from ${closed} to ${s.cmd}`);
    assert.ok(Math.abs(s.cmd - closed) <= 0.3 * 10 + 0.6, "slowly");
  });

  it("no ramp when the boat barely slowed", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    const t = tack(s, 6.9, 0, 6.9);
    assert.ok(!events(t).some((e) => e.kind === "exit-start"));
  });

  it("the sailor's +-1 cancels the ramp", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 3000, { stwKn: 3.6, awaDeg: -41 });
    s.cmd = s.cmd - 1;                    // sailor: one more degree
    const outs = run(s, 3000, { stwKn: 6.5, awaDeg: s.cmd });
    assert.ok(events(outs).some((e) => e.kind === "exit-cancel"));
    assert.equal(writes(outs).length, 0);
  });

  it("true wind mode: entry TWA + 4, not the AWA rule", () => {
    const s = sim({ tackExitEnabled: true }, 45, { mode: "true wind", awaDeg: 33 });
    run(s, 31_000);
    tack(s, 3.5);
    assert.equal(s.cmd, -49);
  });

  it("a mode change (AUTOWIND) mid-ramp cancels it", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    const outs = run(s, 2000, { mode: "true wind", stwKn: 5, awaDeg: -40 });
    assert.ok(events(outs).some((e) => e.kind === "exit-cancel" && (e as any).why === "mode"));
    assert.equal(writes(outs).length, 0);
  });

  it("off by default", () => {
    const s = sim({}, 33);
    run(s, 31_000);
    const t = tack(s, 3.5);
    assert.equal(writes(t).length, 0);
  });

  it("a tack from a reach (> 60 deg) is not upwind: no exit", () => {
    const s = sim({ tackExitEnabled: true }, 70);
    run(s, 31_000);
    const t = tack(s, 3.5);
    assert.ok(!events(t).some((e) => e.kind === "exit-start"));
  });
});

/** Close-hauled at 33, then the AWA falls at `rate` deg/s for `ms`. */
function header(s: Sim, rate: number, ms: number, extra: Partial<CloseHauledInput> = {}): CloseHauledOutput[] {
  let awa = Math.abs(s.cmd);
  const sign = s.cmd >= 0 ? 1 : -1;
  return run(s, ms, () => { awa -= rate * DT / 1000; return { awaDeg: sign * awa, ...extra }; });
}

describe("anti-header", () => {
  it("shadow (default): reports the kick, never writes", () => {
    const s = sim({ antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = header(s, 6, 3000);
    const k = events(outs).find((e) => e.kind === "kick") as any;
    assert.ok(k && k.shadow, "shadow kick reported");
    assert.equal(writes(outs).length, 0);
  });

  it("active, starboard: bears away (command grows, +33 -> more)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = header(s, 6, 3000);
    const w = writes(outs);
    assert.ok(w.length > 0 && w[0] > 33, `kick ${w[0]}`);
  });

  it("SAFETY active, port: bears away to MORE negative, never toward 0", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, -33);
    run(s, 5000);
    const outs = header(s, 6, 3000);
    const w = writes(outs);
    assert.ok(w.length > 0, "kicked");
    for (const x of w) assert.ok(x < -33, `wrote ${x}: must be < -33 (bear away on port)`);
  });

  it("kick sizes scale: critical 3/4 (15), emergency full (20)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25, antiHeaderKickDeg: 20 }, 33);
    run(s, 5000);
    // slow drift: the prediction kicks first (10); still falling under the
    // critical angle, it steps up to 15
    const outs = header(s, 1.5, 9000);
    const ks = events(outs).filter((e) => e.kind === "kick") as any[];
    assert.equal(ks[0].level, "predict");
    assert.equal(ks[0].kickDeg, 10);
    const up = ks.find((k) => k.level === "critical");
    assert.ok(up, "stepped up");
    assert.equal(up.kickDeg, 15);
    assert.equal(up.toDeg, 33 + 15, "from the original angle, not on top of the first kick");
    const s2 = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25, antiHeaderKickDeg: 20 }, 33);
    run(s2, 5000);
    const o2 = run(s2, 2000, { awaDeg: 10 });   // sudden: the filter crosses 25, then 14
    const k2 = events(o2).find((e) => e.kind === "kick" && (e as any).level === "emergency") as any;
    assert.equal(k2.level, "emergency");
    assert.equal(k2.kickDeg, 20);
  });

  it("a fast header is caught by the prediction before the critical angle", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 20 }, 33);
    run(s, 5000);
    let awa = 33;
    const outs = run(s, 3000, () => { awa -= 10 * DT / 1000; return { awaDeg: awa }; });
    const k = events(outs).find((e) => e.kind === "kick") as any;
    assert.ok(k, "kicked");
    assert.ok(k.awaDeg > 20, `caught at filtered ${k.awaDeg.toFixed(1)}, before 20`);
  });

  it("a wave (fast roll) does not kick on the predictive rule", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = header(s, 6, 1400, { rollRateDegS: 12 });
    assert.equal(writes(outs).length, 0);
  });

  it("pypilot already bearing away fast: no kick on top", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    // starboard tack: bearing away = turning to port = negative yaw rate
    const outs = header(s, 6, 1400, { yawRateDegS: -5 });
    assert.equal(writes(outs).length, 0);
  });

  it("a lull (AWS -30 %) caps the kick at 10", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25, antiHeaderKickDeg: 20 }, 33);
    run(s, 5000);
    let aws = 20;
    let awa = 33;
    const outs = run(s, 3000, () => { awa -= 3 * DT / 1000 * 2; aws = Math.max(12, aws - 0.6); return { awaDeg: awa, awsKn: aws }; });
    const k = events(outs).find((e) => e.kind === "kick" && !(e as any).shadow) as any;
    assert.ok(k, "kicked");
    assert.ok(k.kickDeg <= 10, `kick ${k.kickDeg}`);
  });

  it("after the kick it comes back to the angle it had", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);
    assert.ok(s.cmd > 33);
    const outs = run(s, 40_000, { awaDeg: 36 });   // wind settled, AWA fine
    assert.ok(events(outs).some((e) => e.kind === "kick-done"));
    assert.equal(s.cmd, 33);
  });

  it("not in the 4 s after a tack", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 31_000);
    tack(s, 6.9);
    const outs = run(s, 3000, { awaDeg: -18 });   // still turning through
    assert.ok(!events(outs).some((e) => e.kind === "kick"));
  });

  it("after a tack, waits for the AWA to settle on the new tack (bow still in the wind)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 31_000);
    tack(s, 3, 0, 3);
    const hanging = run(s, 8000, { awaDeg: -10, stwKn: 3 });   // 8 s still near the wind
    assert.ok(!events(hanging).some((e) => e.kind === "kick" || e.kind === "backed"));
    run(s, 3000, { awaDeg: -32, stwKn: 4 });                  // settles
    const outs = header(s, 6, 3000);
    assert.ok(events(outs).some((e) => e.kind === "kick"), "protection back on");
  });

  it("off above 45 deg (not close-hauled)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 60);
    run(s, 5000);
    const outs = run(s, 3000, (e) => ({ awaDeg: 60 - e / 1000 * 4 }));
    assert.equal(writes(outs).length, 0);
  });

  it("steady wind, flat water: a vane sitting on 33 for 6 s is NOT frozen", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000, (e) => ({ awaDeg: 33 + Math.round(Math.sin(e / 300)) }));
    run(s, 6000, { awaDeg: 33, yawRateDegS: 0.1, rollRateDegS: 0.3 });
    assert.equal(s.ch.status().frozen, false);
  });

  it("a frozen vane (same value while the boat turns and rolls) suspends it", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000, (e) => ({ awaDeg: 33 + Math.sin(e / 300) }));
    run(s, 6000, (e) => ({ awaDeg: 24, yawRateDegS: 0.1, rollRateDegS: 2.5 * Math.sin(e / 400) }));   // frozen at 24 (< critical), the boat rolls
    const st = s.ch.status();
    assert.equal(st.frozen, true);
    const n = writes(s.log.slice(-10)).length;
    assert.equal(n, 0);
  });

  it("a data gap clears the rate (no false prediction after the gap)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000, { awaDeg: 38 });
    run(s, 2000, { awaDeg: null });
    const outs = run(s, 600, { awaDeg: 30 });  // jump after the gap, above critical
    assert.equal(writes(outs).length, 0);
  });
});

describe("backed", () => {
  it("crossed and stopped: alarm only, no mode change, our kick taken back", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);                     // kicked: command above 33
    assert.ok(s.cmd > 33);
    const outs = run(s, 4000, { awaDeg: -15, stwKn: 1.5 });
    const b = events(outs).find((e) => e.kind === "backed") as any;
    assert.ok(b && !b.shadow);
    assert.equal(s.cmd, 33, "back to the sailor's angle");
    const later = run(s, 5000, { awaDeg: -20, stwKn: 0.5 });
    assert.equal(writes(later).length, 0, "and nothing more while backed");
  });

  it("shadow: alarm only, no compass", () => {
    const s = sim({ antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = run(s, 4000, { awaDeg: -15, stwKn: 1.5 });
    assert.ok(events(outs).some((e) => e.kind === "backed"));
    assert.equal(writes(outs).length, 0);
  });

  it("a vane flick across 0 for under 2 s with speed is not backed", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = run(s, 1000, { awaDeg: -12, stwKn: 6.5 });
    assert.ok(!events(outs).some((e) => e.kind === "backed"));
  });
});
