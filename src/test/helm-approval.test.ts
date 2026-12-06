// Rev856-857 (Michael, OpenMarine #36; Carlos 2026-12-06): "only approved
// devices steer", end to end through the plugin's own router guard
// (_helmAllowed), and the user log written by the same guard. start() is not
// called (it opens a socket to pypilot); registerWithRouter builds the routes.
// Each order's last handler (the one that would talk to pypilot) is never
// run: the test only records whether the guard let the order reach it.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pluginFactory: (app: unknown) => any = require("../index");

type Handler = (req: any, res: any, next: () => void) => unknown;

function makeHarness() {
  const dataDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "helmap-")), "plugin-config-data", "signalk-pypilot-newui");
  fs.mkdirSync(dataDir, { recursive: true });
  const app = {
    debug: () => {}, error: () => {}, setPluginStatus: () => {}, setPluginError: () => {},
    selfId: "test-vessel", getPath: () => undefined, handleMessage: () => {},
    getSelfPath: (p: string) => (p === "navigation.position.value.latitude" ? 42.25 : p === "navigation.position.value.longitude" ? -8.7 : undefined),
    registerPutHandler: () => {}, registerActionHandler: () => {}, registerAutopilotProvider: () => {},
    subscriptionmanager: { subscribe: () => {} },
    streambundle: { getSelfBus: () => ({ onValue: () => () => {}, subscribe: () => ({ unsubscribe: () => {} }) }) },
    savePluginOptions: (_o: unknown, cb: () => void) => cb(),
    readPluginOptions: () => ({ configuration: {} }),
    getDataDirPath: () => dataDir,
  };
  const plugin = pluginFactory(app);
  const routes: Record<string, Handler[]> = {};
  const router: any = {};
  for (const m of ["get", "post", "put", "delete", "patch"]) {
    router[m] = (p: unknown, ...hs: Handler[]) => { if (typeof p === "string") routes[`${m.toUpperCase()} ${p}`] = hs; };
  }
  router.use = () => {};
  plugin.registerWithRouter(router);

  let pin = "";
  /** A screen = its device cookie. `dev` null = a browser seen for the first time. */
  const call = async (method: string, p: string, body: any = {}, pinCookie: string | null = null, dev: string | null = "a".repeat(32)) => {
    const hs = routes[`${method} ${p}`];
    assert.ok(hs, `route ${method} ${p} exists`);
    const out: any = { status: 200, json: null, reached: false, setCookies: [] as string[] };
    const finishers: Array<() => void> = [];
    const res: any = {
      on(ev: string, fn: () => void) { if (ev === "finish") finishers.push(fn); return res; },
      set() { return res; },
      setHeader(n: string, v: string | string[]) {
        if (n !== "Set-Cookie") return;
        for (const c of ([] as string[]).concat(v)) {
          out.setCookies.push(c);
          const m = /pnu_pin_session=([a-f0-9]*)/.exec(c);
          if (m) pin = m[1] ? `pnu_pin_session=${m[1]}` : "";
        }
      },
      status(s: number) { out.status = s; return res; }, json(j: any) { out.json = j; return res; },
    };
    const cookie = [pinCookie ?? pin, dev ? `pnu_device=${dev}` : ""].filter(Boolean).join("; ");
    const req = { body, query: {}, params: {}, headers: { cookie, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120" }, socket: { remoteAddress: "10.0.0.5" } };
    const runFinal = !p.startsWith("/ap/");
    let i = 0;
    const next = async (): Promise<void> => {
      const h = hs[i++];
      if (!h) return;
      if (i === hs.length && !runFinal) { out.reached = true; return; }
      await h(req, res, () => { void next(); });
    };
    await next();
    for (const f of finishers) f();   // as Express does when the answer is sent
    return out;
  };
  // registerWithRouter starts the pypilot watchdog; stop it so node can exit.
  const close = () => { try { clearInterval((app as any)._pypilotNewuiWatchdogTimer); } catch { /* none */ } };
  return { call, getPin: () => pin, close, dataDir };
}

const TABLET = "b".repeat(32);
const PHONE = "c".repeat(32);

describe("only approved devices steer (Rev856-857)", () => {
  it("off by default; on: a guest's device only watches until the master approves the DEVICE", async (t) => {
    const h = makeHarness();
    t.after(h.close);
    await new Promise((r) => setImmediate(r));   // BoatPin.init
    await h.call("POST", "/access/pin-set", { pin: "1234", alias: "M" });
    const master = h.getPin();
    await h.call("POST", "/access/pin-set", { pin: "5678", alias: "G" }, master);
    await h.call("POST", "/access/security-layer", { enabled: true }, master);
    await h.call("POST", "/access/pin-unlock", { pin: "5678" }, "", TABLET);
    const guest = h.getPin();

    // Off by default: any PIN steers.
    assert.equal((await h.call("PUT", "/ap/mode", { value: "compass" }, guest, TABLET)).reached, true);
    assert.equal((await h.call("GET", "/access/helm-approval", {}, guest, TABLET)).json.enabled, false);

    // Only the master switches it on.
    assert.equal((await h.call("POST", "/access/helm-approval", { enabled: true }, guest, TABLET)).status, 403);
    assert.equal((await h.call("POST", "/access/helm-approval", { enabled: true }, master)).json.active, true);

    // The guest's tablet only watches: every order refused, nothing reaches pypilot.
    for (const [m, p] of [["PUT", "/ap/mode"], ["PUT", "/ap/target"], ["POST", "/ap/tack/:direction"], ["POST", "/ap/engage"], ["POST", "/ap/disengage"]]) {
      const r = await h.call(m, p, { value: 1 }, guest, TABLET);
      assert.equal(r.reached, false, `${m} ${p} must not reach the pilot`);
      assert.equal(r.status, 403, `${m} ${p}`);
      assert.equal(r.json.helmApprovalRequired, true, `${m} ${p}`);
    }
    assert.equal((await h.call("GET", "/access/helm-approval", {}, guest, TABLET)).json.approved, false);
    // The master steers from any device.
    assert.equal((await h.call("POST", "/ap/disengage", {}, master, PHONE)).reached, true);
    // A screen with no PIN at all is still asked for one (401), as before.
    const none = await h.call("POST", "/ap/engage", {}, "", PHONE);
    assert.equal(none.status, 401);
    assert.equal(none.json.pinRequired, true);

    // A guest cannot see or name devices.
    assert.equal((await h.call("GET", "/access/devices", {}, guest, TABLET)).status, 403);
    // The master names and approves the TABLET (a device, not a session).
    const devs = (await h.call("GET", "/access/devices", {}, master)).json;
    assert.ok(devs.find((d: any) => d.id === TABLET), "the tablet is in the device list");
    let r = await h.call("POST", "/access/devices", { deviceId: TABLET, name: "Tablet caña", helm: true }, master);
    assert.equal(r.json.device.name, "Tablet caña");
    assert.equal((await h.call("POST", "/ap/tack/:direction", {}, guest, TABLET)).reached, true);

    // The approval belongs to the device: it survives closing and reopening the PIN.
    await h.call("POST", "/access/pin-lock", {}, guest, TABLET);
    await h.call("POST", "/access/pin-unlock", { pin: "5678" }, "", TABLET);
    assert.equal((await h.call("PUT", "/ap/target", { value: 1 }, h.getPin(), TABLET)).reached, true);
    // ...and the same PIN on another device is not approved.
    await h.call("POST", "/access/pin-unlock", { pin: "5678" }, "", PHONE);
    assert.equal((await h.call("PUT", "/ap/target", { value: 1 }, h.getPin(), PHONE)).reached, false);
    // The master takes it back.
    r = await h.call("POST", "/access/devices", { deviceId: TABLET, helm: false }, master);
    assert.equal(r.json.device.helm, false);
    await h.call("POST", "/access/pin-unlock", { pin: "5678" }, "", TABLET);
    assert.equal((await h.call("PUT", "/ap/target", { value: 1 }, h.getPin(), TABLET)).reached, false);

    // With the PIN layer off the switch does nothing.
    await h.call("POST", "/access/security-layer", { enabled: false }, master);
    assert.equal((await h.call("PUT", "/ap/mode", { value: "compass" }, "", TABLET)).reached, true);
    assert.equal((await h.call("GET", "/access/helm-approval", {}, "", TABLET)).json.active, false);
  });

  it("a new browser gets a device cookie; the user log keeps user + device + position, never a PIN", async (t) => {
    const h = makeHarness();
    t.after(h.close);
    await new Promise((r) => setImmediate(r));
    // A read never creates a device (a script polling /status without
    // cookies made one per call); a real order does.
    for (let i = 0; i < 3; i++) assert.equal((await h.call("GET", "/status", {}, "", null)).setCookies.length, 0, "no device from a read");
    assert.equal(fs.existsSync(path.join(h.dataDir, "devices.json")), false);
    const first = await h.call("POST", "/access/pin-lock", {}, "", null);
    assert.ok(first.setCookies.some((c: string) => /^pnu_device=[a-f0-9]{32}; Path=\/plugins\/signalk-pypilot-newui; HttpOnly/.test(c)), "device cookie set");
    assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(h.dataDir, "devices.json"), "utf8"))).length, 1);
    await h.call("POST", "/access/pin-set", { pin: "1234", alias: "M" }, "", TABLET);
    const master = h.getPin();
    await h.call("POST", "/access/devices", { deviceId: TABLET, name: "Tablet caña" }, master, TABLET);
    await h.call("POST", "/access/pin-set", { pin: "5678", alias: "G" }, master, TABLET);
    await h.call("POST", "/access/security-layer", { enabled: true }, master, TABLET);
    await h.call("POST", "/access/pin-unlock", { pin: "0000" }, "", PHONE);   // wrong PIN
    await h.call("PUT", "/ap/mode", { value: "wind" }, "", PHONE);            // no PIN: 401
    await h.call("PUT", "/ap/mode", { value: "wind" }, master, TABLET);       // master: reaches the pilot

    const files = fs.readdirSync(path.join(h.dataDir, "user-log"));
    assert.equal(files.length, 1);
    const raw = fs.readFileSync(path.join(h.dataDir, "user-log", files[0]), "utf8");
    assert.equal(/1234|5678|0000/.test(raw.replace(/"ts":\d+/g, "")), false, "no PIN in the log");
    const rows = raw.trim().split("\n").map((l) => JSON.parse(l));
    const wrong = rows.find((e: any) => e.action === "pin-unlock");
    assert.equal(wrong.status, 403);
    assert.equal(wrong.user, null);
    const refused = rows.find((e: any) => e.action === "mode" && e.status === 401);
    assert.ok(refused, "a refused order is logged");
    const ok = rows.filter((e: any) => e.action === "mode" && e.user === "M");
    assert.equal(ok.length, 1);
    assert.equal(ok[0].device, "Tablet caña");
    assert.equal(ok[0].deviceId, TABLET.slice(0, 8), "the log never holds the full device id (it is the cookie)");
    assert.equal(raw.includes(TABLET), false, "nor anywhere else in the file");
    assert.equal(ok[0].lat, 42.25);
    assert.deepEqual(ok[0].detail, { value: "wind" });
    // The master reads it; a guest does not.
    assert.equal((await h.call("GET", "/access/user-log", {}, master, TABLET)).json.total, rows.length);
    await h.call("POST", "/access/pin-unlock", { pin: "5678" }, "", PHONE);
    assert.equal((await h.call("GET", "/access/user-log", {}, h.getPin(), PHONE)).status, 403);
  });
});
