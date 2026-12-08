// close-hauled.ts (Rev865): tack exit by speed, anti-header, backed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CloseHauled, CloseHauledInput, CloseHauledOutput, CloseHauledOptions, autoExitAwaDeg } from "../close-hauled";

const DT = 200;

interface Sim {
  ch: CloseHauled;
  t: number;
  cmd: number;            // pypilot's commanded angle (echoes our writes)
  base: Partial<CloseHauledInput>;
  log: CloseHauledOutput[];
}

function sim(opts: Partial<CloseHauledOptions>, cmd: number, base: Partial<CloseHauledInput> = {}): Sim {
  // the older tests were written for a fixed 41 deg exit
  return { ch: new CloseHauled({ tackExitMode: "manual", tackExitAwaDeg: 41, ...opts }), t: 1_000_000, cmd, base: { engaged: true, mode: "wind", awaDeg: cmd, awsKn: 20, yawRateDegS: 0, rollRateDegS: 0, stwKn: 7, tackBusy: false, ...base }, log: [] };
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

  it("no speed at all: the exit holds, never closes by time", () => {
    const s = sim({ tackExitEnabled: true }, 33, { stwKn: null });
    run(s, 31_000);
    tack(s, null as any);
    run(s, 60_000, () => ({ stwKn: null, awaDeg: s.cmd }));
    assert.equal(s.cmd, -41, "still at the exit angle");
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

  it("a tack that barely slowed: the exit closes quickly (8 s + 5 s at speed)", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 6.9, 0, 6.9);
    run(s, 25_000, { stwKn: 6.9, awaDeg: s.cmd });
    assert.equal(s.cmd, -33);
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

  it("a frozen vane (same value while the boat rolls) is reported and suspends it", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000, (e) => ({ awaDeg: 33 + Math.sin(e / 300) }));
    const outs = run(s, 6000, (e) => ({ awaDeg: 33, rollRateDegS: 2.5 * Math.sin(e / 400) }));   // stuck at 33 while rolling
    assert.equal(s.ch.status().frozen, true);
    assert.ok(events(outs).some((e) => e.kind === "vane-frozen"));
    const later = run(s, 5000, (e) => ({ awaDeg: 10, rollRateDegS: 2.5 * Math.sin(e / 400) }));
    assert.equal(s.ch.status().frozen, false, "a vane that moves again is alive");
    void later;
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

// Gemini code review of Rev868 (2026-12-07): each finding reproduced here
// first, then fixed (Rev869).
describe("code review Rev868", () => {
  it("C2 SAFETY: downwind in wind mode, AWA swinging across the stern never writes (no gybe order)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 165, { awaDeg: 160 });
    run(s, 5000);
    const outs = run(s, 3000, (e) => ({ awaDeg: e < 1500 ? -165 : 170 }));
    assert.equal(writes(outs).length, 0, `wrote ${writes(outs)}`);
    assert.ok(!events(outs).some((e) => e.kind === "kick" || e.kind === "backed"));
  });

  it("C1 SAFETY: a second header while the kick is coming back stops the return and kicks again", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);                    // first kick
    run(s, 4000, { awaDeg: 36 });          // safe again: returning
    const mid = s.cmd;
    assert.ok(mid > 33 && mid < 50, `returning, at ${mid}`);
    const outs = run(s, 3000, (e) => ({ awaDeg: 36 - e / 1000 * 10 }));   // second, fast header
    const w = writes(outs);
    assert.ok(w.some((x) => x > mid), `bore away again (writes ${w})`);
    assert.ok(Math.min(...w.slice(-3)) >= mid - 1, "did not keep closing toward the wind");
  });

  it("B2: the sailor's +-1 during a moving ramp cancels it (not overwritten)", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 4000, (e) => ({ stwKn: 3.5 + e / 4000 * 1.5, awaDeg: s.cmd }));   // ramp moving
    const sailor = s.cmd - 1;              // port tack: -1 = one more degree open
    s.cmd = sailor;
    const outs = run(s, 3000, (e) => ({ stwKn: 5 + e / 3000, awaDeg: s.cmd }));
    assert.ok(events(outs).some((e) => e.kind === "exit-cancel"));
    assert.equal(writes(outs).length, 0, "nothing written over the sailor");
    assert.equal(s.cmd, sailor);
  });

  it("B2: our own write echoing late (Wi-Fi 2 s) is not taken for the sailor", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    // kick, but pypilot's command keeps showing 33 for 2 s (echo delayed)
    let awa = 33;
    const sent: { t: number; deg: number }[] = [];
    const outs: CloseHauledOutput[] = [];
    for (let e = 0; e < 8000; e += DT) {
      s.t += DT; awa = Math.max(15, awa - 6 * DT / 1000);
      const out = s.ch.tick({ ...(s.base as CloseHauledInput), cmdDeg: s.cmd, awaDeg: awa, nowMs: s.t });
      outs.push(out);
      if (out.writeDeg != null) sent.push({ t: s.t, deg: out.writeDeg });
      const arrived = sent.filter((x) => s.t - x.t >= 2000);   // pypilot shows it 2 s later
      if (arrived.length) s.cmd = arrived[arrived.length - 1].deg;
    }
    assert.ok(sent.length > 0, "kicked");
    assert.ok(!events(outs).some((e) => e.kind === "kick-cancel"), "no false sailor cancel");
  });

  it("B3: backed, then the sailor sails off on the other tack: protection works again", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);
    run(s, 4000, { awaDeg: -15, stwKn: 1.5 });       // backed
    s.cmd = -35;                                      // sailor: port tack
    run(s, 6000, { awaDeg: -35, stwKn: 5 });
    assert.notEqual(s.ch.status().phase, "backed");
    const outs = header(s, 6, 3000);                  // header on port
    assert.ok(events(outs).some((e) => e.kind === "kick"), "protected on the new tack");
    for (const w of writes(outs)) assert.ok(w < -35, `bear away on port: ${w}`);
  });

  it("B4: vane frozen during a kick: reported, the kick is undone, it stays frozen when the boat calms", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000, (e) => ({ awaDeg: 33 + Math.sin(e / 300) }));
    const outs = run(s, 7000, (e) => ({ awaDeg: 24, rollRateDegS: 2.5 * Math.sin(e / 400) }));
    assert.ok(events(outs).some((e) => e.kind === "vane-frozen"), "vane-frozen reported");
    run(s, 15_000, { awaDeg: 24, rollRateDegS: 0, yawRateDegS: 0 });   // boat calm, vane still dead
    assert.equal(s.ch.status().frozen, true, "still frozen");
    assert.equal(s.cmd, 33, "kick undone");
  });

  it("short native tack (3 s): the exit still starts (pre-tack speed not counted as 'already fast')", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    run(s, 3000, { tackBusy: true, stwKn: 6.8 });
    s.cmd = -33;
    const outs = run(s, 400, { stwKn: 6.2, awaDeg: -33 });
    assert.ok(events(outs).some((e) => e.kind === "exit-start"));
  });

  it("a clean tack that never slows still closes (no 120 s stuck open)", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    run(s, 3000, { tackBusy: true, stwKn: 6.8 });
    s.cmd = -33;
    run(s, 30_000, { stwKn: 6.5, awaDeg: -38 });
    assert.equal(s.cmd, -33);
  });

  it("two tacks in a row keep the original reference speed", () => {
    const s = sim({ tackExitEnabled: true }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 15_000, { stwKn: 4.2, awaDeg: -40 });   // still slow, tack again
    tack(s, 3.5);
    run(s, 20_000, { stwKn: 4.8, awaDeg: 40 });    // 4.8 is not 85 % of 7
    assert.ok(s.cmd > 34, `did not close on a slow boat: ${s.cmd}`);
  });

  it("tack during a kick (exit off): the new tack gets the sailor's angle, not the kick's", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);
    const k = s.cmd;
    assert.ok(k > 40);
    run(s, 4000, { tackBusy: true });
    s.cmd = -k;                                     // pypilot mirrors the kicked angle
    run(s, 1000, { awaDeg: -40 });
    assert.equal(s.cmd, -33);
  });

  it("aborted tack: the protection is not left off for 15 s", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25, tackExitEnabled: true }, 33);
    run(s, 31_000);
    run(s, 4000, { tackBusy: true, stwKn: 4 });
    run(s, 4000, { tackBusy: false, awaDeg: 27, stwKn: 4 });   // never changed side
    const outs = header(s, 6, 3000);
    assert.ok(events(outs).some((e) => e.kind === "kick"), "protected");
  });

  it("switched on already at the critical angle: no endless kicks", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 24, { awaDeg: 24 });
    const outs = run(s, 60_000, (e) => ({ awaDeg: 24 + Math.sin(e / 700) }));
    assert.equal(events(outs).filter((e) => e.kind === "kick").length, 0);
  });

  it("shadow: an escalation within the cooldown is still reported", () => {
    const s = sim({ antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    const outs = run(s, 4000, (e) => ({ awaDeg: e < 1500 ? 33 - e / 1000 * 6 : 10 }));
    const ks = events(outs).filter((e) => e.kind === "kick") as any[];
    assert.ok(ks.some((k) => k.level === "emergency"), `levels ${ks.map((k) => k.level)}`);
  });

  it("right after a data gap, one low sample is not an emergency", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    run(s, 2000, { awaDeg: null });
    const outs = run(s, 200, { awaDeg: 12 });
    assert.equal(writes(outs).length, 0);
  });

  it("no kicks with almost no wind (AWS < 3 kn)", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33, { awsKn: 2 });
    run(s, 5000);
    const outs = header(s, 6, 3000, { awsKn: 2 });
    assert.equal(writes(outs).length, 0);
  });

  it("lull cap really caps an emergency kick at 10", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25, antiHeaderKickDeg: 20 }, 33);
    run(s, 5000);
    // the lull first (AWS 20 -> 14 in 1.5 s, AWA steady), then the AWA dives
    run(s, 1500, (e) => ({ awaDeg: 33, awsKn: 20 - e / 1500 * 6 }));
    const outs = run(s, 1500, { awaDeg: 10, awsKn: 14 });
    const ks = events(outs).filter((e) => e.kind === "kick" && !(e as any).shadow) as any[];
    assert.ok(ks.length > 0);
    assert.ok(ks.every((k) => k.kickDeg <= 10), `kicks ${ks.map((k) => k.kickDeg)}`);
    assert.ok(s.cmd <= 43.1, `cmd ${s.cmd}`);
  });

  it("early cut: once the boat bears away fast and the AWA stopped falling, the kick is trimmed", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);
    const kicked = s.cmd;
    // starboard tack: bearing away = turning to port = negative yaw rate
    const outs = run(s, 600, { awaDeg: 24, yawRateDegS: -6 });
    const w = writes(outs);
    assert.ok(w.length > 0 && w[0] < kicked, `trimmed from ${kicked} to ${w[0]}`);
    assert.ok(w[0] >= 33 + 6, "keeps at least 6 deg of the kick");
  });

  it("a kick during the exit ramp pauses it, then the ramp resumes and finishes", () => {
    const s = sim({ tackExitEnabled: true, antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 6000, { stwKn: 3.6, awaDeg: -40 });
    const outs1 = header(s, 8, 3000);
    assert.ok(events(outs1).some((e) => e.kind === "kick"));
    const outs2 = run(s, 60_000, (e) => ({ stwKn: Math.min(6.5, 3.6 + e / 20_000 * 3), awaDeg: -38 }));
    const ev = events(outs2);
    assert.ok(ev.some((e) => e.kind === "kick-done"), "kick done");
    assert.ok(ev.some((e) => e.kind === "exit-done"), "ramp finished");
    assert.equal(s.cmd, -33);
  });

  it("update(): switching the exit off while a kick paused the ramp does not resume it", () => {
    const s = sim({ tackExitEnabled: true, antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 31_000);
    tack(s, 3.5);
    run(s, 5000, { stwKn: 3.6, awaDeg: -40 });
    header(s, 8, 3000);                     // kick over the ramp
    s.ch.update({ tackExitEnabled: false });
    const outs = run(s, 40_000, { stwKn: 3.6, awaDeg: -40 });
    assert.ok(!events(outs).some((e) => e.kind === "exit-done" || e.kind === "exit-hold"));
  });
});

// Sail of 2026-12-08 (Rev870).
describe("sail of 2026-12-08", () => {
  it("virtual tack (compass in the middle, ends at the exit angle): the exit ramp runs", () => {
    const s = sim({ tackExitEnabled: true }, -39);
    run(s, 31_000, { awaDeg: -39 });
    run(s, 1000, { tackBusy: true, awaDeg: -39 });                     // preparing, wind
    run(s, 10_000, { tackBusy: true, mode: "compass", awaDeg: -10 }); // turning in compass
    s.cmd = 41;                                                        // the VT's final angle = exit
    run(s, 14_000, { tackBusy: true, awaDeg: 41, stwKn: 3 });          // settling, wind
    const outs = run(s, 1000, { awaDeg: 41, stwKn: 3 });               // VT done
    assert.ok(events(outs).some((e) => e.kind === "exit-start"), "exit started after a virtual tack");
    run(s, 60_000, (e) => ({ stwKn: Math.min(6.5, 3 + e / 20_000 * 3.5), awaDeg: s.cmd }));
    assert.equal(s.cmd, 39);
  });

  it("head to wind on purpose (commanded 0, sails up or down): no kicks, no reports", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 20 }, 0, { awaDeg: 5 });
    const outs = run(s, 60_000, (e) => ({ awaDeg: 6 * Math.sin(e / 900) }));
    assert.equal(writes(outs).length, 0);
    assert.ok(!events(outs).some((e) => e.kind === "kick" || e.kind === "backed"));
  });

  it("a vane sitting still with almost no wind is not 'frozen'", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33, { awsKn: 1.5 });
    run(s, 5000, (e) => ({ awaDeg: 33 + Math.sin(e / 300) }));
    const outs = run(s, 7000, (e) => ({ awaDeg: 33, rollRateDegS: 2.5 * Math.sin(e / 400) }));
    assert.ok(!events(outs).some((e) => e.kind === "vane-frozen"));
  });

  it("a cancel for the sailor tells what it saw and what we had written", () => {
    const s = sim({ antiHeaderMode: "active", antiHeaderCriticalDeg: 25 }, 33);
    run(s, 5000);
    header(s, 6, 3000);
    const ours = s.cmd;
    s.cmd = 30;
    const outs = run(s, 400, { awaDeg: 30 });
    const c = events(outs).find((e) => e.kind === "kick-cancel") as any;
    assert.equal(c.why, "sailor");
    assert.equal(c.cmdDeg, 30);
    assert.equal(c.ownDeg, ours);
  });
});

// Carlos 2026-12-08: auto exit never under his 45; light air opens more.
describe("auto exit angle", () => {
  it("wind triangle: 45 floor in medium and strong wind, wider in light air", () => {
    assert.equal(Math.round(autoExitAwaDeg(30, 25.4, 6.5, 45)!), 45);   // 20 kn
    assert.equal(Math.round(autoExitAwaDeg(33, 18.3, 5.5, 45)!), 45);   // 14 kn
    assert.equal(Math.round(autoExitAwaDeg(36, 10.9, 4.0, 45)!), 47);   // 8 kn
    assert.ok(Math.abs(autoExitAwaDeg(40, 8.2, 3.5, 45)! - 53.5) <= 1);  // 6 kn
    assert.equal(autoExitAwaDeg(33, null, 5, 45), null);
  });

  it("auto mode uses it at the tack, manual uses the set value", () => {
    const a = sim({ tackExitEnabled: true, tackExitMode: "auto", tackExitAwaDeg: 45 }, 40, { awsKn: 8.2, stwKn: 3.5, awaDeg: 40 });
    run(a, 31_000);
    tack(a, 1.8);
    assert.ok(a.cmd < -50 && a.cmd > -56, `auto exit ${a.cmd}`);
    const m = sim({ tackExitEnabled: true, tackExitMode: "manual", tackExitAwaDeg: 45 }, 40, { awsKn: 8.2, stwKn: 3.5, awaDeg: 40 });
    run(m, 31_000);
    tack(m, 1.8);
    assert.equal(m.cmd, -45);
  });
});
