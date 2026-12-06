// boat-pin.ts: the boat's PIN layer shared by mareas-ihm and pypilot-newui.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import { BoatPin, boatPinsFile, hashPin, PIN_MAX_FAILS } from "../boat-pin";

type Route = (req: any, res: any) => unknown;

function makePlugin(file: string, cookieName: string, opts: { skWrite?: () => boolean; legacy?: (p: string) => boolean } = {}) {
  let savedSessions: any = null;
  let layer = false;
  const bp = new BoatPin({
    pinsFile: file, cookieName, cookiePath: "/x",
    loadSessions: () => savedSessions, saveSessions: (d) => { savedSessions = d; },
    loadLayer: () => layer, saveLayer: (v) => { layer = v; },
    skWriteAllowed: opts.skWrite || (() => true),
    permissionKeys: ["editAnchorages"],
    legacyPinMatches: opts.legacy,
  });
  const routes: Record<string, Route> = {};
  bp.registerRoutes({ get: (p, h) => { routes[`GET ${p}`] = h; }, post: (p, h) => { routes[`POST ${p}`] = h; } }, "/access");
  let cookie = "";
  const call = async (method: string, p: string, body: any = {}, withCookie: string | null = null) => {
    const out: any = { status: 200, json: null, cookie: null as string | null };
    const res = {
      set() { /* headers */ },
      setHeader(n: string, v: string) { if (n === "Set-Cookie") out.cookie = v; },
      status(s: number) { out.status = s; return res; },
      json(j: any) { out.json = j; return res; },
    };
    const req = { body, headers: { cookie: withCookie ?? cookie, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120" }, socket: { remoteAddress: "10.0.0.5" } };
    await routes[`${method} /access${p}`](req, res);
    if (out.cookie) {
      const m = new RegExp(`${cookieName}=([a-f0-9]*)`).exec(out.cookie);
      cookie = m && m[1] ? `${cookieName}=${m[1]}` : "";
    }
    return out;
  };
  return { bp, call, getCookie: () => cookie, setCookie: (c: string) => { cookie = c; }, sessions: () => savedSessions };
}

function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "boatpin-"));
  return boatPinsFile(path.join(dir, "plugin-config-data", "signalk-pypilot-newui"));
}

describe("boat-pin - the mareas model", () => {
  it("the shared file sits next to the plugins' data folders", () => {
    const f = boatPinsFile("/srv/boat/.signalk/plugin-config-data/signalk-pypilot-newui");
    assert.equal(f.replace(/\\/g, "/").endsWith("/srv/boat/.signalk/plugin-config-data/boat-pins.json"), true);
  });

  it("first PIN = master with auto-unlock; guests only by the master", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    let r = await a.call("POST", "/pin-set", { pin: "1234", alias: "Carlos" });
    assert.equal(r.json.isMaster, true);
    assert.ok(a.getCookie(), "master is unlocked right away");
    const masterCookie = a.getCookie();
    assert.match(r.cookie, /Max-Age=31536000/, "the cookie lives as long as the master's session (1 year), not 30 min");
    r = await a.call("POST", "/pin-set", { pin: "5678", alias: "Lucia", expiresMs: Date.now() + 86400_000 });
    assert.equal(r.json.ok, true);
    // A guest cannot add PINs.
    const g = await a.call("POST", "/pin-unlock", { pin: "5678" }, "");
    assert.equal(g.json.isMaster, false);
    const guestCookie = a.getCookie();
    const r2 = await a.call("POST", "/pin-set", { pin: "9999", alias: "X" }, guestCookie);
    assert.equal(r2.status, 403);
    // Guests never see PINs; the master does.
    const asGuest = await a.call("GET", "/pins", {}, guestCookie);
    assert.equal(asGuest.json.some((p: any) => "pin" in p), false);
    // The master sees guests' PINs, never the master's, and the master's is
    // not kept in plain text on disk.
    const asMaster = (await a.call("GET", "/pins", {}, masterCookie)).json;
    assert.equal(asMaster.find((p: any) => p.isMaster).pin, undefined, "the master's PIN is never sent");
    assert.equal(asMaster.find((p: any) => p.alias === "Lucia").pin, "5678");
    const raw = JSON.parse(fs.readFileSync(a.bp["o"].pinsFile, "utf-8"));
    assert.equal(raw.pins[0].pin, undefined, "no master PIN on disk");
    assert.equal(raw.pins.find((p: any) => p.alias === "Lucia").pin, "5678");
  });

  it("the layer needs a master to switch on, and the master to switch off", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    let r = await a.call("POST", "/security-layer", { enabled: true });
    assert.equal(r.json.error, "NO_MASTER");
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const master = a.getCookie();
    await a.call("POST", "/pin-set", { pin: "5678", alias: "G" });
    r = await a.call("POST", "/security-layer", { enabled: true });
    assert.equal(r.json.enabled, true);
    await a.call("POST", "/pin-unlock", { pin: "5678" }, "");
    const guest = a.getCookie();
    r = await a.call("POST", "/security-layer", { enabled: false }, guest);
    assert.equal(r.status, 403, "a guest cannot switch the layer off");
    r = await a.call("POST", "/security-layer", { enabled: false }, master);
    assert.equal(r.json.enabled, false);
  });
});

describe("boat-pin - fixes over the original", () => {
  it("a user is steer-only or admin: admin opens Technical, never the users; the level changes live", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const master = a.getCookie();
    let r = await a.call("POST", "/pin-set", { pin: "2222", alias: "Ana", level: "admin" }, master);
    assert.equal(r.json.level, "admin");
    r = await a.call("POST", "/pin-set", { pin: "3333", alias: "Bea" }, master);
    assert.equal(r.json.level, "full", "no level = steer only");
    await a.call("POST", "/security-layer", { enabled: true }, master);
    await a.call("POST", "/pin-unlock", { pin: "2222" }, "");
    const ana = { headers: { cookie: a.getCookie() } };
    await a.call("POST", "/pin-unlock", { pin: "3333" }, "");
    const bea = { headers: { cookie: a.getCookie() } };
    assert.equal(a.bp.allowsAdmin(ana), true);
    assert.equal(a.bp.allowsMaster(ana), false, "admin is not the master");
    assert.equal(a.bp.allowsAdmin(bea), false);
    assert.equal(a.bp.allowsUse(bea), true);
    // An admin cannot manage users.
    assert.equal((await a.call("POST", "/pin-set", { pin: "4444", alias: "X" }, ana.headers.cookie)).status, 403);
    // The master makes Bea admin: her open session follows at once.
    r = await a.call("POST", "/pin-update", { alias: "Bea", level: "admin" }, master);
    assert.equal(r.json.level, "admin");
    assert.equal(a.bp.allowsAdmin(bea), true);
    // The level survives a reload of the shared file.
    assert.equal(a.bp.loadPins().find((p) => p.alias === "Bea")!.level, "admin");
    assert.equal(a.bp.loadPins()[0].level, "master");
  });
  it("one user per screen: a second PIN on the same screen replaces the first session", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const master = a.getCookie();
    await a.call("POST", "/pin-set", { pin: "5678", alias: "Lucia" }, master);
    await a.call("POST", "/security-layer", { enabled: true }, master);
    // A screen opens as Lucia, then the master types his PIN on it.
    await a.call("POST", "/pin-unlock", { pin: "5678" }, "");
    const lucia = a.getCookie();
    await a.call("POST", "/pin-unlock", { pin: "1234" }, lucia);
    assert.equal(a.bp.allowsUse({ headers: { cookie: lucia } }), false, "Lucia's session on that screen is gone");
    const list = (await a.call("GET", "/sessions", {}, a.getCookie())).json;
    assert.equal(list.filter((x: any) => x.alias === "Lucia").length, 0);
  });
  it("the master sees a guest's session and closes it; the guest cannot close anyone's", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const master = a.getCookie();
    await a.call("POST", "/pin-set", { pin: "5678", alias: "Lucia" });
    await a.call("POST", "/pin-unlock", { pin: "5678" }, "");
    const guest = a.getCookie();
    const guestReq = { headers: { cookie: guest } };
    assert.equal(a.bp.session(guestReq).valid, true);
    let list = (await a.call("GET", "/sessions", {}, master)).json;
    const lucia = list.find((s: any) => s.alias === "Lucia");
    const mine = list.find((s: any) => s.isMe);
    assert.ok(lucia && mine && mine.isMaster);
    // A guest cannot list or close sessions.
    assert.equal((await a.call("GET", "/sessions", {}, guest)).status, 403);
    assert.equal((await a.call("POST", "/sessions/revoke", { tokenShort: mine.tokenShort }, guest)).status, 403);
    // A master session is never closed this way.
    assert.equal((await a.call("POST", "/sessions/revoke", { tokenShort: mine.tokenShort }, master)).json.removed, 0);
    const r = await a.call("POST", "/sessions/revoke", { tokenShort: lucia.tokenShort }, master);
    assert.equal(r.json.removed, 1);
    assert.equal(a.bp.session(guestReq).valid, false, "Lucia's screen is locked again");
    list = (await a.call("GET", "/sessions", {}, master)).json;
    assert.equal(list.some((s: any) => s.alias === "Lucia"), false);
    assert.ok(a.sessions(), "the change is saved to disk");
  });
  it("5 wrong PINs block unlocking for 5 minutes, even with the right PIN", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    for (let i = 0; i < PIN_MAX_FAILS; i++) await a.call("POST", "/pin-unlock", { pin: "0000" }, "");
    const r = await a.call("POST", "/pin-unlock", { pin: "1234" }, "");
    assert.equal(r.status, 429);
    assert.equal(r.json.error, "PIN_LOCKED");
  });

  it("with Signal K security on and no write access, nothing changes", async () => {
    const a = makePlugin(tmpFile(), "a_pin", { skWrite: () => false });
    await a.bp.init();
    for (const p of ["/pin-set", "/pin-unlock", "/pin-update", "/pin-change-pwd", "/pin-delete", "/sessions/revoke", "/security-layer"]) {
      const r = await a.call("POST", p, { pin: "1234", alias: "M", newPin: "4321", tokenShort: "abcdef12", enabled: true });
      assert.equal(r.json.error, "SK_LOGIN_REQUIRED", p);
    }
  });
});

describe("boat-pin - the device behind each session (Rev857)", () => {
  it("a session keeps the plugin's device id and /sessions shows it; without deviceIdOf it is null", async () => {
    const file = tmpFile();
    let dev = "dev-tablet-1";
    const withDev = new BoatPin({
      pinsFile: file, cookieName: "d_pin", cookiePath: "/x",
      loadSessions: () => null, saveSessions: () => { /* */ }, loadLayer: () => false, saveLayer: () => { /* */ },
      skWriteAllowed: () => true, deviceIdOf: () => dev,
    });
    await withDev.init();
    const routes: Record<string, (req: any, res: any) => unknown> = {};
    withDev.registerRoutes({ get: (p, h) => { routes[`GET ${p}`] = h; }, post: (p, h) => { routes[`POST ${p}`] = h; } }, "/access");
    let cookie = "";
    const call = async (m: string, p: string, body: any = {}, c?: string) => {
      const out: any = { status: 200, json: null };
      const res: any = { set() { /* */ }, setHeader(n: string, v: string) { if (n === "Set-Cookie") { const x = /d_pin=([a-f0-9]*)/.exec(v); cookie = x && x[1] ? `d_pin=${x[1]}` : ""; } },
        status(s: number) { out.status = s; return res; }, json(j: any) { out.json = j; return res; } };
      await routes[`${m} /access${p}`]({ body, headers: { cookie: c ?? cookie, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120" }, socket: { remoteAddress: "10.0.0.5" } }, res);
      return out;
    };
    await call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const master = cookie;
    await call("POST", "/pin-set", { pin: "5678", alias: "Lucia" }, master);
    dev = "dev-tablet-2";
    await call("POST", "/pin-unlock", { pin: "5678" }, "");
    const list = (await call("GET", "/sessions", {}, master)).json;
    assert.equal(list.find((s: any) => s.alias === "M").deviceId, "dev-tablet-1");
    assert.equal(list.find((s: any) => s.alias === "Lucia").deviceId, "dev-tablet-2");
    // AnchorWatch passes no deviceIdOf: nothing changes there.
    const a = makePlugin(file, "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-unlock", { pin: "1234" }, "");
    const l2 = (await a.call("GET", "/sessions", {}, a.getCookie())).json;
    assert.equal(l2[0].deviceId, null);
  });
});

describe("boat-pin - one PIN list, two independent plugins", () => {
  it("a PIN made in one plugin unlocks the other; the layer and sessions stay per plugin", async () => {
    const file = tmpFile();
    const mareas = makePlugin(file, "ihm_pin_session");
    const pypilot = makePlugin(file, "pnu_pin_session");
    await mareas.bp.init(); await pypilot.bp.init();
    await mareas.call("POST", "/pin-set", { pin: "1234", alias: "Carlos" });
    await mareas.call("POST", "/security-layer", { enabled: true });
    assert.equal(pypilot.bp.layerEnabled(), false, "the layer switch is per plugin");
    const r = await pypilot.call("POST", "/pin-unlock", { pin: "1234" });
    assert.equal(r.json.isMaster, true);
    assert.equal(pypilot.bp.allowsMaster({ headers: { cookie: pypilot.getCookie() } }), true);
    // mareas' cookie means nothing to pypilot.
    assert.equal(pypilot.bp.session({ headers: { cookie: mareas.getCookie() } }).valid, false);
  });

  it("deleting or changing a guest's PIN in one plugin closes its session in the other", async () => {
    const file = tmpFile();
    const mareas = makePlugin(file, "ihm_pin_session");
    const pypilot = makePlugin(file, "pnu_pin_session");
    await mareas.bp.init(); await pypilot.bp.init();
    await mareas.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    await mareas.call("POST", "/pin-set", { pin: "5678", alias: "G" });
    await mareas.call("POST", "/pin-set", { pin: "4444", alias: "H" });
    await pypilot.call("POST", "/pin-unlock", { pin: "5678" });
    const gCookie = pypilot.getCookie();
    assert.equal(pypilot.bp.session({ headers: { cookie: gCookie } }).valid, true);
    await mareas.call("POST", "/pin-change-pwd", { alias: "G", newPin: "8765" });
    assert.equal(pypilot.bp.session({ headers: { cookie: gCookie } }).valid, false, "changed PIN = session closed");
    await pypilot.call("POST", "/pin-unlock", { pin: "4444" });
    const hCookie = pypilot.getCookie();
    await mareas.call("POST", "/pin-delete", { alias: "H" });
    assert.equal(pypilot.bp.session({ headers: { cookie: hCookie } }).valid, false, "deleted PIN = session closed");
  });

  it("migration: an existing mareas list goes to the shared file only if it is empty; old hashes still unlock", async () => {
    const file = tmpFile();
    const p = makePlugin(file, "pnu_pin_session");
    await p.bp.init();
    const old = [{ alias: "Maestro", hash: hashPin("2468"), pin: "2468", createdMs: 1, isMaster: true, level: "master", notes: "", expiresMs: null }];
    assert.equal(p.bp.importIfEmpty(old as any), true);
    assert.equal(p.bp.importIfEmpty([{ ...old[0], alias: "Other" }] as any), false, "never overwrites");
    const r = await p.call("POST", "/pin-unlock", { pin: "2468" });
    assert.equal(r.json.isMaster, true);
  });

  it("pypilot's old admin PIN becomes the master on its first unlock when the list is empty", async () => {
    const file = tmpFile();
    const p = makePlugin(file, "pnu_pin_session", { legacy: (pin) => pin === "13579" });
    await p.bp.init();
    let r = await p.call("POST", "/pin-unlock", { pin: "11111" });
    assert.equal(r.json.error, "NO_PIN_SET");
    r = await p.call("POST", "/pin-unlock", { pin: "13579" });
    assert.equal(r.json.isMaster, true);
    assert.equal(p.bp.loadPins().length, 1);
  });

  it("sessions survive a restart (persisted per plugin)", async () => {
    const file = tmpFile();
    const p = makePlugin(file, "pnu_pin_session");
    await p.bp.init();
    await p.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    const dump = p.sessions();
    const p2 = new BoatPin({
      pinsFile: file, cookieName: "pnu_pin_session", cookiePath: "/x",
      loadSessions: () => dump, saveSessions: () => { /* */ }, loadLayer: () => true, saveLayer: () => { /* */ },
      skWriteAllowed: () => true,
    });
    await p2.init();
    assert.equal(p2.session({ headers: { cookie: p.getCookie() } }).isMaster, true);
  });

  it("a layer left on with an emptied list never locks anybody out", async () => {
    const a = makePlugin(tmpFile(), "a_pin");
    await a.bp.init();
    await a.call("POST", "/pin-set", { pin: "1234", alias: "M" });
    await a.call("POST", "/security-layer", { enabled: true });
    assert.equal(a.bp.allowsMaster({ headers: {} }), false);
    a.bp.forgetAll();
    assert.equal(a.bp.layerEnabled(), false);
    assert.equal(a.bp.allowsMaster({ headers: {} }), true);
  });
});
