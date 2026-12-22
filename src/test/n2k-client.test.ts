import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "events";

import { N2KPypilotClient } from "../n2k-client";

const PYPILOT = 100;

// The Signal K server as the client sees it: decoded N2K in, actisense out
class FakeServer extends EventEmitter {
  sent: Array<{ prio: number; pgn: number; dst: number; data: number[] }> = [];
  constructor() {
    super();
    this.on("nmea2000out", (msg: string) => {
      const f = msg.split(",");
      this.sent.push({ prio: Number(f[1]), pgn: Number(f[2]), dst: Number(f[4]), data: f.slice(6).map((h) => parseInt(h, 16)) });
    });
  }
  getPath(path: string) {
    if (path !== "/sources") return undefined;
    return { can0: { [String(PYPILOT)]: { n2k: { modelId: "pypilot", manufacturerInformation: "PyPilot Autopilot" } } } };
  }
  n2k(pgn: number, fields: Record<string, unknown>, src = PYPILOT) {
    this.emit("N2KAnalyzerOut", { pgn, src, dst: 255, fields });
  }
  // the 127237 commands sent, as {parameter: raw value}
  steering(): Array<Record<number, number>> {
    return this.sent.filter((m) => m.pgn === 126208 && m.data[1] === 0x05).map((m) => {
      const out: Record<number, number> = {};
      for (let i = 6; i < m.data.length;) {
        const index = m.data[i++];
        out[index] = m.data[i++];
        if (index === 11) out[index] += m.data[i++] << 8;
      }
      return out;
    });
  }
  // the text of the last PP: command sent
  lastText(): string {
    const cmd = [...this.sent].reverse().find((m) => m.pgn === 126208 && m.data[1] === 0x16);
    if (!cmd) return "";
    const lau = cmd.data.slice(7);  // after 01 pgn(3) f8 count index
    return Buffer.from(lau.slice(2, lau[0])).toString("ascii");
  }
  // pypilot answering the last PP: command
  answer(result: string) {
    const tag = /^PP#(\w+):/.exec(this.lastText())![1];
    this.n2k(126998, { installationDescription1: "", installationDescription2: `#${tag} ${result}` });
  }
  presses(): number[] {
    // channels switched ON in 127502
    const out: number[] = [];
    for (const m of this.sent.filter((s) => s.pgn === 127502)) {
      const bits = m.data.slice(1);
      for (let ch = 1; ch <= 28; ch++) {
        const i = ch - 1;
        if (((bits[i >> 2] >> ((i & 3) * 2)) & 3) === 1) out.push(ch);
      }
    }
    return out;
  }
}

function tick(client: N2KPypilotClient) {
  (client as any).lastSent = 0;  // past the rate limit
  (client as any).tick();
}

function cmd(server: FakeServer): string {
  return server.lastText().split(":").slice(1).join(":");
}

function connected(bank: number | null = 5, level = "full", wind = true, watch: string[] = []) {
  const server = new FakeServer();
  const client = new N2KPypilotClient({ app: server });
  const values: Record<string, unknown> = {};
  client.on("value", (n: string, v: unknown) => { values[n] = v; });
  let connects = 0;
  client.on("connect", () => connects++);
  client.start();
  (client as any).timer && clearInterval((client as any).timer);  // ticks by hand
  for (const n of watch) client.watch(n, 0.5);
  server.n2k(127237, { steeringMode: "Main Steering" });
  assert.equal(connects, 1);
  // pypilot's own N2K settings are read first
  const answers: Record<string, string> = {
    "n2k.control": JSON.stringify(level),
    "n2k.switch.bank": String(bank === null ? -1 : bank),
    "n2k.output.wind": String(wind),
  };
  for (const name of ["n2k.control", "n2k.switch.bank", "n2k.output.wind"]) {
    tick(client);
    assert.equal(cmd(server), name);
    server.answer(`${name}=${answers[name]}`);
  }
  server.sent = [];
  return { server, client, values };
}

describe("n2k-client / connection", () => {
  it("finds pypilot by its product information and reads its switch bank", () => {
    const { client, values } = connected(5, "full", true, ["ap.enabled"]);
    assert.equal(client.connected, true);
    assert.equal(values["ap.enabled"], false);
    assert.equal((client as any).bank(), 5);
    client.stop();
  });

  it("ignores other devices' 127237", () => {
    const server = new FakeServer();
    const client = new N2KPypilotClient({ app: server });
    client.start();
    clearInterval((client as any).timer);
    server.n2k(127237, { steeringMode: "Heading Control" }, 7);
    assert.equal(client.connected, false);
    client.stop();
  });
});

describe("n2k-client / primary controls as standard PGNs", () => {
  it("without a bank, engage and standby are 127237 commands", () => {
    const { server, client } = connected(null);
    client.set("ap.enabled", false);
    const cmd = server.sent.find((m) => m.pgn === 126208)!;
    assert.equal(cmd.dst, PYPILOT);
    assert.deepEqual(cmd.data.slice(0, 8), [0x01, 0x05, 0xf1, 0x01, 0xf8, 1, 5, 0]);  // steeringMode main
    client.stop();
  });

  it("a heading is 127237, but a wind angle is a PP: write", () => {
    const { server, client } = connected();
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator2: "On" });  // compass
    client.set("ap.heading_command", 90);
    const sent = server.sent.find((m) => m.pgn === 126208)!;
    const raw = Math.round((Math.PI / 2) / 0.0001);
    assert.deepEqual(sent.data.slice(5, 9), [1, 11, raw & 0xff, raw >> 8]);
    server.sent = [];
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator5: "On" });  // wind
    client.set("ap.heading_command", -40);
    tick(client);
    assert.equal(cmd(server), "ap.heading_command=-40");
    client.stop();
  });

  it("adjusts as relative presses, inverted for wind angles", () => {
    const { server, client } = connected();
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator2: "On" });
    assert.equal(client.adjustHeading(-12), true);
    assert.deepEqual(server.presses(), [9, 7, 7]);  // -10, -1, -1
    server.sent = [];
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator5: "On" });
    client.adjustHeading(1);  // raise the wind angle: turn to port
    assert.deepEqual(server.presses(), [7]);
    assert.equal(client.adjustHeading(0.5), false);  // not whole degrees
    client.stop();
  });

  it("tack is one press, in the direction set before it", () => {
    const { server, client } = connected();
    client.set("ap.tack.direction", "starboard");
    client.set("ap.tack.state", "begin");
    assert.deepEqual(server.presses(), [13]);
    client.stop();
  });

  it("other values are PP: writes", () => {
    const { server, client } = connected();
    client.set("ap.pilot.basic.P", 0.004);
    tick(client);
    assert.equal(cmd(server), "ap.pilot.basic.P=0.004");
    client.stop();
  });

  it("refuses writes when disabled or pypilot isn't heard", () => {
    const { client } = connected();
    client.setAllowWrites(false);
    assert.equal(client.set("ap.enabled", false), false);
    client.stop();
  });
});

describe("n2k-client / values", () => {
  it("reads watched values with PP:, and only reports changes", () => {
    const { server, client, values } = connected();
    let events = 0;
    client.on("value", (n: string) => { if (n === "servo.voltage") events++; });
    client.watch("servo.voltage", 1);
    tick(client);
    assert.equal(cmd(server), "servo.voltage");
    server.answer("servo.voltage=12.4");
    assert.equal(values["servo.voltage"], 12.4);
    (client as any).watches.get("servo.voltage").due = 0;
    tick(client);
    server.answer("servo.voltage=12.4");
    assert.equal(events, 1);
    client.stop();
  });

  it("doesn't poll values pypilot's broadcasts carry", () => {
    const { server, client } = connected(5, "full", true, ["ap.enabled"]);
    server.n2k(127501, { instance: 5, indicator1: "On" });
    tick(client);
    assert.notEqual(cmd(server), "ap.enabled");
    client.stop();
  });

  it("reads the heading command as soon as the mode becomes a wind mode", () => {
    const { server, client } = connected(5, "full", true, ["ap.heading_command"]);
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator2: "On" });  // compass
    server.n2k(127237, { steeringMode: "Heading Control", headingToSteerCourse: 1 });
    tick(client);
    assert.notEqual(cmd(server), "ap.heading_command");  // carried by 127237
    server.answer("x=1");
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator5: "On" });  // wind
    tick(client);
    assert.equal(cmd(server), "ap.heading_command");
    client.stop();
  });

  it("ignores answers to other devices' commands", () => {
    const { server, client, values } = connected();
    client.watch("servo.current", 1);
    tick(client);
    server.n2k(126998, { installationDescription2: "#other servo.current=9" });
    assert.equal(values["servo.current"], undefined);
    client.stop();
  });

  it("reads the catalog in chunks of pypilot's values", () => {
    const { server, client } = connected();
    const catalog = { "ap.mode": { type: "EnumProperty", choices: ["compass", "gps"] },
                      "servo.voltage": { type: "SensorValue", units: "V" } };
    const full = JSON.stringify(catalog);
    let emitted: any = null;
    client.on("catalog", (c: unknown, info: unknown) => { emitted = { c, info }; });
    (client as any).loadCatalog();
    let offset = 0;
    while (offset < full.length) {
      tick(client);
      assert.equal(cmd(server), `values@${offset}`);
      const chunk = full.slice(offset, offset + 40);
      server.answer(`values@${offset}/${full.length}=${chunk}`);
      offset += chunk.length;
    }
    assert.deepEqual(emitted.c, catalog);
    assert.equal(emitted.info.isDelta, false);
    client.stop();
  });
});

describe("n2k-client / pypilot's broadcasts", () => {
  const D = Math.PI / 180;

  it("decodes heading, rate of turn, attitude, rudder and apparent wind", () => {
    const { server, client } = connected();
    server.n2k(127250, { heading: 359.5 * D, reference: "Magnetic" });
    server.n2k(127251, { rate: -3 * D });
    server.n2k(127257, { yaw: 0, pitch: 2 * D, roll: -10 * D });
    server.n2k(127245, { instance: 0, position: 5 * D });   // N2K: +ve starboard
    server.n2k(130306, { windSpeed: 5, windAngle: 300 * D, reference: "Apparent" });
    const v = client.getValues();
    assert.equal(v["imu.heading_lowpass"], 359.5);
    assert.equal(v["imu.headingrate_lowpass"], -3);
    assert.equal(v["imu.pitch"], 2);
    assert.equal(v["imu.roll"], -10);
    assert.equal(v["rudder.angle"], -5);                    // pypilot: +ve port
    assert.equal(v["wind.direction"], -60);                 // pypilot: -180..180
    assert.equal(v["wind.speed"], 9.72);                    // knots
    assert.notEqual(client.getSensor("imu.heading_lowpass", 500), null);
    client.stop();
  });

  it("ignores the same PGNs from other devices, and true wind", () => {
    const { server, client } = connected();
    server.n2k(127250, { heading: 10 * D }, 7);
    server.n2k(130306, { windSpeed: 5, windAngle: 1, reference: "True (boat referenced)" });
    assert.equal(client.getValues()["imu.heading_lowpass"], undefined);
    assert.equal(client.getValues()["wind.direction"], undefined);
    client.stop();
  });

  it("never polls a watched value a broadcast carries", () => {
    const { server, client } = connected();
    client.watch("imu.heading_lowpass", 0.5);
    client.watch("servo.voltage", 1);
    server.n2k(127250, { heading: 10 * D });
    tick(client);
    assert.equal(cmd(server), "servo.voltage");
    client.stop();
  });

  it("stamps every receipt, so a repeated value is fresh and an echo is seen", () => {
    const { server, client, values } = connected(5, "full", true, ["ap.mode"]);
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator2: "On" });
    const seq = client.receiptSeq();
    (client as any).lastValueMono["ap.mode"] -= 10_000;
    (client as any).watches.get("ap.mode").emitted -= 10_000;
    assert.ok(client.getValueAgeMs("ap.mode")! >= 10_000);
    let events = 0;
    client.on("value", (n: string) => { if (n === "ap.mode") events++; });
    server.n2k(127501, { instance: 5, indicator1: "Off", indicator2: "On" });  // the same again
    assert.ok(client.getValueAgeMs("ap.mode")! < 1000);
    assert.equal(client.receivedSince("ap.mode", seq), true);
    assert.equal(values["ap.mode"], "compass");
    assert.equal(events, 1);   // watched at 0.5 s, and 10 s have passed
    client.stop();
  });

  it("reports only watched values, as pypilot_web does", () => {
    const { server, client, values } = connected();
    server.n2k(127257, { pitch: 0.1, roll: 0.1 });
    assert.equal(values["imu.pitch"], undefined);
    assert.notEqual(client.getValues()["imu.pitch"], undefined);
    client.stop();
  });

  it("PP: errors are the bridge answering, not pypilot: they don't keep it online", () => {
    const { server, client } = connected();
    client.watch("servo.voltage", 1);
    tick(client);
    (client as any).lastHeard -= 4000;
    server.answer("ERR unknown servo.voltage");
    assert.equal((client as any).inFlight.size, 0);   // the read is done with
    (client as any).lastHeard -= 2000;
    tick(client);
    assert.equal(client.connected, false);
    server.n2k(126998, { installationDescription2: "#sk1 ERR unknown x" });
    assert.equal(client.connected, false);
    client.stop();
  });

  it("a new session when pypilot goes quiet: older values aren't current", () => {
    const { server, client } = connected();
    server.n2k(127250, { heading: 10 * D });
    assert.equal(client.getState("imu.heading_lowpass"), 10);
    (client as any).lastHeard -= 60_000;
    tick(client);
    assert.equal(client.connected, false);
    assert.equal(client.getState("imu.heading_lowpass"), undefined);
    assert.equal(client.getValueAgeMs("imu.heading_lowpass"), null);
    server.n2k(127237, { steeringMode: "Main Steering" });
    assert.equal(client.connected, true);
    assert.equal(client.getSensor("imu.heading_lowpass", 10_000), null);
    client.stop();
  });
});

describe("n2k-client / PP: reads", () => {
  it("keeps several tagged reads in flight, and takes answers in any order", () => {
    const { server, client } = connected();
    for (const n of ["servo.voltage", "servo.current", "ap.pilot"]) client.watch(n, 1);
    const texts: string[] = [];
    for (let i = 0; i < 3; i++) { tick(client); texts.push(server.lastText()); }
    assert.equal(new Set(texts.map((t) => t.split(":")[0])).size, 3);   // three tags
    const answer = (t: string, r: string) =>
      server.n2k(126998, { installationDescription2: `#${/^PP#(\w+):/.exec(t)![1]} ${r}` });
    answer(texts[2], "ap.pilot=\"basic\"");
    answer(texts[0], "servo.voltage=12.1");
    assert.equal(client.getValues()["ap.pilot"], "basic");
    assert.equal(client.getValues()["servo.voltage"], 12.1);
    assert.equal((client as any).inFlight.size, 1);
    client.stop();
  });

  it("no more than four in flight", () => {
    const { server, client } = connected();
    for (const n of ["a", "b", "c", "d", "e", "f"]) client.watch(n, 1);
    for (let i = 0; i < 6; i++) tick(client);
    assert.equal((client as any).inFlight.size, 4);
    void server;
    client.stop();
  });

  it("reads a truncated value in chunks, and in chunks from then on", () => {
    const { server, client } = connected();
    const profiles = ["default", "light air", "heavy weather", "downwind", "motoring"];
    const full = JSON.stringify(profiles);
    client.watch("profiles", 1);
    tick(client);
    assert.equal(cmd(server), "profiles");
    server.answer(`profiles=${full.slice(0, 40)}...`);
    let offset = 0;
    while (offset < full.length) {
      tick(client);
      assert.equal(cmd(server), `profiles@${offset}`);
      const chunk = full.slice(offset, offset + 30);
      server.answer(`profiles@${offset}/${full.length}=${chunk}`);
      offset += chunk.length;
    }
    assert.deepEqual(client.getValues()["profiles"], profiles);
    assert.equal((client as any).readPeriod(1, "profiles"), 10);   // and less often
    client.stop();
  });

  it("asks a lost catalog chunk again, from where it was", () => {
    const { server, client } = connected();
    tick(client);
    assert.equal(cmd(server), "values@0");
    server.answer('values@0/20={"ap.mode":{"type":');
    tick(client);
    assert.equal(cmd(server), "values@19");
    for (const r of (client as any).inFlight.values()) r.timeout = 0;   // its answer is lost
    tick(client);
    tick(client);
    assert.equal(cmd(server), "values@19");
    client.stop();
  });

  it("tries the catalog again 30 s after pypilot refuses it", () => {
    const { server, client } = connected();
    tick(client);
    server.answer("ERR busy");
    const before = server.sent.length;
    tick(client);
    assert.equal(server.sent.length, before);   // not straight away
    (client as any).catalogRetryAt = 0;
    tick(client);
    assert.equal(cmd(server), "values@0");
    client.stop();
  });

  it("during a virtual tack, reads only the tack's values; writes still go first", () => {
    const server = new FakeServer();
    let focus: string[] | null = null;
    const client = new N2KPypilotClient({ app: server, focusKeys: () => focus });
    client.start();
    clearInterval((client as any).timer);
    server.n2k(127237, { steeringMode: "Heading Control" });
    for (let i = 0; i < 3; i++) { tick(client); server.answer("x=1"); }   // settings
    client.watch("servo.voltage", 1);
    focus = ["imu.heading", "imu.headingrate"];
    tick(client);
    assert.equal(cmd(server), "imu.heading");
    tick(client);
    assert.equal(cmd(server), "imu.headingrate");
    tick(client);   // both asked within 0.2 s: nothing else is read
    assert.equal(cmd(server), "imu.headingrate");
    client.set("servo.faults", 0);
    tick(client);
    assert.equal(cmd(server), "servo.faults=0");
    focus = null;
    tick(client);
    assert.equal(cmd(server), "servo.voltage");
    client.stop();
  });
});

describe("n2k-client / what pypilot allows", () => {
  it("everything at 'full' with a switch bank", () => {
    const { client } = connected(5, "full");
    const c = client.capabilities();
    assert.deepEqual([c.engage, c.standby, c.mode, c.setTarget, c.nudge, c.tack, c.settings], [true, true, true, true, true, true, true]);
    assert.deepEqual(c.limits, []);
    client.stop();
  });

  it("'steer' without a bank: no settings, no nudge or tack, no wind angle", () => {
    const { server, client } = connected(null, "steer");
    server.n2k(127237, { steeringMode: "Heading Control" });
    (client as any).lastValues["ap.mode"] = "wind";
    const c = client.capabilities();
    assert.deepEqual([c.engage, c.standby, c.mode, c.setTarget, c.nudge, c.tack, c.settings], [true, true, false, false, false, false, false]);
    assert.equal(c.limits.length, 2);
    assert.equal(client.set("ap.pilot.basic.P", 0.004), false);   // a setting needs 'full'
    client.stop();
  });

  it("'monitor' still honours standby, as a 127237 command", () => {
    const { server, client } = connected(5, "monitor");
    assert.equal(client.capabilities().engage, false);
    assert.equal(client.set("ap.enabled", false), true);
    assert.deepEqual(server.presses(), []);
    assert.equal(server.sent.find((m) => m.pgn === 126208)!.data[7], 0);   // steeringMode main
    assert.equal(client.set("ap.enabled", true), false);
    client.stop();
  });

  it("says when pypilot's wind output is off", () => {
    const { client } = connected(5, "full", false);
    assert.match(client.capabilities().limits.join(" "), /n2k\.output\.wind/);
    client.stop();
  });
});

const rad = (deg: number) => Math.round((deg * Math.PI / 180) / 0.0001);
const MAIN = 0, HEADING = 4, TRACK = 5;

function engagedIn(server: FakeServer, channel: number) {
  server.n2k(127501, { instance: 5, indicator1: "Off", [`indicator${channel}`]: "On" });
}

// pypilot reporting a value, as the answer to a read
function reports(server: FakeServer, client: N2KPypilotClient, name: string, value: unknown) {
  (client as any).value(name, value, (client as any).lastHeard);
  void server;
}

function goQuiet(client: N2KPypilotClient) {
  (client as any).lastHeard -= 60_000;
  tick(client);
  assert.equal(client.connected, false);
}

describe("n2k-client / orders and disconnects", () => {
  it("orders waiting when pypilot goes quiet are never sent", () => {
    const { server, client } = connected();
    client.set("ap.pilot.basic.P", 0.004);
    client.set("ap.enabled", true);   // waits for the write
    goQuiet(client);
    server.sent = [];
    server.n2k(127237, { steeringMode: "Main Steering" });
    assert.equal(client.connected, true);
    for (let i = 0; i < 4; i++) {
      tick(client);
      assert.doesNotMatch(cmd(server), /=/);
      server.answer("x=1");
    }
    assert.deepEqual(server.steering(), []);
    client.stop();
  });

  it("standby is sent to pypilot's last address when it isn't heard; nothing else is", () => {
    const { server, client } = connected();
    (client as any).lastHeard -= 6000;   // before the tick notices
    assert.equal(client.healthy, false);
    assert.equal(client.set("ap.enabled", true), false);
    assert.equal(client.set("ap.enabled", false), true);
    tick(client);   // and after
    assert.equal(client.connected, false);
    assert.equal(client.set("ap.heading_command", 90), false);
    assert.equal(client.set("ap.enabled", false), true);
    assert.deepEqual(server.steering(), [{ 5: MAIN }, { 5: MAIN }]);
    assert.ok(server.sent.every((m) => m.dst === PYPILOT));
    client.stop();
    assert.equal(client.set("ap.enabled", false), false);   // stopped
  });

  it("standby isn't sent before pypilot has been found, or with writes disabled", () => {
    const server = new FakeServer();
    const client = new N2KPypilotClient({ app: server });
    client.start();
    assert.equal(client.set("ap.enabled", false), false);
    client.stop();
    const c = connected();
    c.client.setAllowWrites(false);
    assert.equal(c.client.set("ap.enabled", false), false);
    assert.deepEqual([...server.sent, ...c.server.sent], []);
    c.client.stop();
  });

  it("standby goes ahead of the queue, and drops the steering orders in it", () => {
    const { server, client } = connected();
    client.set("ap.pilot.basic.P", 0.004);
    client.set("ap.enabled", true);
    client.set("servo.period", 0.5);
    client.set("ap.enabled", false);
    assert.deepEqual(server.steering(), [{ 5: MAIN }]);
    const written: string[] = [];
    for (let i = 0; i < 2; i++) { tick(client); written.push(cmd(server)); server.answer(`OK ${cmd(server)}`); }
    assert.deepEqual(written, ["ap.pilot.basic.P=0.004", "servo.period=0.5"]);
    assert.deepEqual(server.steering(), [{ 5: MAIN }]);   // never engaged
    client.stop();
  });

  it("a PGN command waits for the PP: writes before it to be answered", () => {
    const { server, client } = connected();
    client.set("profile", "default");
    client.set("ap.heading_command", 90);
    assert.deepEqual(server.steering(), []);
    tick(client);
    assert.equal(cmd(server), 'profile="default"');
    tick(client);
    assert.deepEqual(server.steering(), []);
    const tag = /^PP#(\w+):/.exec([...server.sent].reverse().map((m) => m.pgn === 126208 && m.data[1] === 0x16
      ? Buffer.from(m.data.slice(9)).toString("ascii") : "").find((t) => t.includes("profile="))!)![1];
    server.n2k(126998, { installationDescription2: `#${tag} OK profile="default"` });
    assert.deepEqual(server.steering(), [{ 11: rad(90) }]);
    client.stop();
  });

  it("an engage after a mode change waits until pypilot has settled in the mode", () => {
    const { server, client } = connected();
    client.set("ap.mode", "gps");   // in standby: a PP: write
    client.set("ap.enabled", true);
    tick(client);
    assert.equal(cmd(server), 'ap.mode="gps"');
    server.answer('OK ap.mode="gps"');
    assert.deepEqual(server.steering(), []);
    (client as any).holdOrdersUntil = 0;   // 0.5 s later
    tick(client);
    assert.deepEqual(server.steering(), [{ 5: HEADING }]);
    client.stop();
  });

  it("a mode change pypilot refuses, or doesn't answer, drops the orders meant for the new mode", () => {
    for (const lost of [false, true]) {
      const { server, client } = connected();
      client.set("ap.mode", "wind");
      client.set("ap.heading_command", -40);
      client.set("ap.enabled", true);
      tick(client);
      assert.equal(cmd(server), 'ap.mode="wind"');
      if (lost) for (const x of (client as any).inFlight.values()) x.timeout = 0;
      else server.answer('OK ap.mode="compass"');
      for (let i = 0; i < 3; i++) { tick(client); assert.doesNotMatch(cmd(server), /heading_command=|enabled=/); }
      assert.deepEqual(server.steering(), []);
      client.stop();
    }
  });

  it("steering goes at priority 3, everything else at 6", () => {
    const { server, client } = connected();
    engagedIn(server, 2);
    client.set("ap.heading_command", 90);
    client.adjustHeading(1);
    assert.deepEqual(server.sent.map((m) => m.prio), [3, 3, 3]);
    server.sent = [];
    client.watch("servo.voltage", 1);
    tick(client);
    client.set("ap.pilot.basic.P", 0.004);
    tick(client);
    client.set("ap.tack.state", "none");
    tick(client);
    assert.equal(cmd(server), 'ap.tack.state="none"');
    assert.deepEqual(server.sent.map((m) => m.prio), [6, 6, 3]);
    client.stop();
  });
});

describe("n2k-client / engage", () => {
  it("is 127237 even with a bank, so pypilot keeps a mode changed on its keypad", () => {
    const { server, client } = connected();
    engagedIn(server, 3);                      // last seen engaged in gps
    server.n2k(127501, { instance: 5, indicator1: "On" });
    client.set("ap.enabled", true);
    assert.deepEqual(server.presses(), []);
    assert.deepEqual(server.steering(), [{ 5: HEADING }]);   // whatever mode it's in now
    client.stop();
  });

  it("in nav is track control, but only if the mode was reported recently", () => {
    const { server, client } = connected();
    reports(server, client, "ap.mode", "nav");
    client.set("ap.enabled", true);
    (client as any).lastValueMono["ap.mode"] -= 10_000;
    client.set("ap.enabled", true);
    assert.deepEqual(server.steering(), [{ 5: TRACK }, { 5: HEADING }]);
    client.stop();
  });

  it("carries a heading set just before it, once, in compass and gps modes", () => {
    const { server, client } = connected();
    reports(server, client, "ap.mode", "compass");
    client.set("ap.heading_command", 90);
    client.set("ap.enabled", true);
    client.set("ap.enabled", true);
    assert.deepEqual(server.steering(), [{ 11: rad(90) }, { 5: HEADING, 11: rad(90) }, { 5: HEADING }]);
    client.stop();
  });

  it("doesn't carry an old heading, or one from another mode or before a standby", () => {
    const { server, client } = connected();
    const engage = () => { server.sent = []; client.set("ap.enabled", true); return server.steering(); };
    reports(server, client, "ap.mode", "compass");
    client.set("ap.heading_command", 90);
    (client as any).prepared.at -= 10_000;
    assert.deepEqual(engage(), [{ 5: HEADING }]);
    client.set("ap.heading_command", 90);
    reports(server, client, "ap.mode", "gps");
    assert.deepEqual(engage(), [{ 5: HEADING }]);
    client.set("ap.heading_command", 90);
    client.set("ap.enabled", false);
    assert.deepEqual(engage(), [{ 5: HEADING }]);
    client.stop();
  });

  it("with a wind angle set just before it is a PP: write, which keeps the angle", () => {
    const { server, client } = connected();
    reports(server, client, "ap.mode", "wind");
    client.set("ap.heading_command", -40);
    client.set("ap.enabled", true);
    tick(client);
    assert.equal(cmd(server), "ap.heading_command=-40");
    tick(client);
    assert.equal(cmd(server), "ap.enabled=true");
    assert.deepEqual(server.steering(), []);
    client.stop();
  });
});

describe("n2k-client / other devices", () => {
  it("never presses a switch bank another device reports", () => {
    const { server, client } = connected(5, "steer");
    engagedIn(server, 2);
    server.n2k(127501, { instance: 4, indicator1: "On" }, 7);   // another bank: no matter
    assert.equal(client.capabilities().nudge, true);
    server.n2k(127501, { instance: 5, indicator1: "On" }, 7);
    const c = client.capabilities();
    assert.deepEqual([c.engage, c.standby, c.mode, c.setTarget, c.nudge], [true, true, false, true, false]);
    assert.match(c.limits.join(" "), /address 7\) uses switch bank 5/);
    assert.equal(client.adjustHeading(1), false);
    assert.equal(client.set("ap.mode", "gps"), false);
    client.set("ap.heading_command", 90);
    client.set("ap.enabled", false);
    assert.equal(server.sent.filter((m) => m.pgn === 127502).length, 0);
    assert.equal(client.getValues()["ap.enabled"], true);   // the other device's switches aren't pypilot's
    client.stop();
  });

  it("sees the other device even before pypilot is found, and uses PP: at 'full'", () => {
    const server = new FakeServer();
    const client = new N2KPypilotClient({ app: server });
    client.start();
    clearInterval((client as any).timer);
    server.n2k(127501, { instance: 5, indicator1: "On" }, 7);
    server.n2k(127237, { steeringMode: "Heading Control" });
    for (const a of ['n2k.control="full"', "n2k.switch.bank=5", "n2k.output.wind=true"]) { tick(client); server.answer(a); }
    assert.equal(client.capabilities().mode, true);
    client.set("ap.mode", "gps");
    tick(client);
    assert.equal(cmd(server), 'ap.mode="gps"');
    assert.deepEqual(server.presses(), []);
    client.stop();
  });

  it("a press waiting when the other device appears isn't sent", () => {
    const { server, client } = connected();
    engagedIn(server, 2);
    client.set("profile", "default");
    client.adjustHeading(1);
    server.n2k(127501, { instance: 5, indicator1: "On" }, 7);
    tick(client);
    server.answer('OK profile="default"');
    assert.deepEqual(server.presses(), []);
    client.stop();
  });

  it("pypilot moving to another address isn't another device", () => {
    const { server, client } = connected();
    engagedIn(server, 2);
    goQuiet(client);
    const sources = server.getPath("/sources") as any;
    server.getPath = () => ({ can0: { "42": sources.can0[String(PYPILOT)] } }) as any;
    server.n2k(127501, { instance: 5, indicator1: "On" }, 42);
    for (const a of ['n2k.control="full"', "n2k.switch.bank=5", "n2k.output.wind=true"]) {
      tick(client);
      const tag = /^PP#(\w+):/.exec(server.lastText())![1];
      server.n2k(126998, { installationDescription2: `#${tag} ${a}` }, 42);
    }
    assert.deepEqual(client.capabilities().limits, []);
    client.stop();
  });

  it("sends nothing to a configured address that isn't pypilot, but asks what it is", () => {
    const server = new FakeServer();
    const client = new N2KPypilotClient({ app: server, address: 7 });
    client.start();
    clearInterval((client as any).timer);
    client.watch("servo.voltage", 1);
    for (let i = 0; i < 3; i++) { server.n2k(127237, { steeringMode: "Heading Control" }, 7); tick(client); }
    assert.equal(client.connected, false);
    assert.equal(client.set("ap.enabled", false), false);
    assert.equal(client.set("ap.enabled", true), false);
    assert.deepEqual(server.sent, [{ prio: 6, pgn: 59904, dst: 7, data: [0x14, 0xf0, 0x01] }]);
    const c = client.capabilities();
    assert.equal(c.engage, false);
    assert.match(c.limits[0], /address 7/);
    // its product information arrives, and it's pypilot after all
    server.getPath = () => ({ can0: { "7": { n2k: { modelId: "pypilot" } } } }) as any;
    server.n2k(127237, { steeringMode: "Heading Control" }, 7);
    assert.equal(client.connected, true);
    assert.equal(client.set("ap.enabled", false), true);
    client.stop();
  });
});

describe("n2k-client / pypilot's tack", () => {
  it("needs 'full': 'steer' could start one but not cancel it", () => {
    const { server, client } = connected(5, "steer");
    engagedIn(server, 5);
    assert.equal(client.capabilities().tack, false);
    assert.equal(client.set("ap.tack.direction", "port"), false);
    assert.equal(client.set("ap.tack.state", "begin"), false);
    assert.deepEqual(server.presses(), []);
    client.stop();
  });

  it("is cancelled by a PP: write at 'full'", () => {
    const { server, client } = connected();
    engagedIn(server, 5);
    client.set("ap.tack.state", "begin");
    assert.deepEqual(server.presses(), [11]);
    assert.equal(client.set("ap.tack.state", "none"), true);
    tick(client);
    assert.equal(cmd(server), 'ap.tack.state="none"');
    client.stop();
  });
});
