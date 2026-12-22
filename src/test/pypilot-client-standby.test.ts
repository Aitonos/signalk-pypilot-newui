// Rev911: what PypilotClient.set() sends when pypilot looks down.
//
// The visor keeps the AP button for "disengage only" when pypilot is not
// healthy (Rev711). Without a recent pong, set() refused every write, so
// that disengage never left the plugin. Standby is now sent while the
// socket is open; every other write is still refused. With the socket
// closed nothing is sent: socket.io would hold the emit and deliver it on
// reconnect, maybe after the pilot was engaged again from its remote.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PypilotClient } from "../pypilot-client";

function clientWith(socket: { connected: boolean }, state: { lastPongMs?: number | null; coreOffline?: boolean } = {}) {
  const c = new PypilotClient({ host: "localhost", port: 80 });
  const sent: string[] = [];
  (c as any).socket = { ...socket, emit: (_ev: string, payload: string) => { sent.push(payload); } };
  if ("lastPongMs" in state) (c as any).lastPongMs = state.lastPongMs;
  if (state.coreOffline) (c as any).coreOffline = true;
  return { c, sent };
}

describe("pypilot-client / standby when pypilot looks down (Rev911)", () => {
  it("no pong for 20 s, socket open: standby goes out, nothing else does", () => {
    const { c, sent } = clientWith({ connected: true }, { lastPongMs: Date.now() - 20_000 });
    assert.equal(c.healthy, false);
    assert.equal(c.set("ap.enabled", false), true);
    assert.equal(c.set("ap.enabled", true), false);
    assert.equal(c.set("ap.heading_command", 120), false);
    assert.equal(c.set("ap.mode", "compass"), false);
    assert.deepEqual(sent, ["ap.enabled=false"]);
  });

  it("socket closed: nothing is sent, not even standby (no emit held for a reconnect)", () => {
    const { c, sent } = clientWith({ connected: false }, { lastPongMs: Date.now() - 20_000 });
    assert.equal(c.set("ap.enabled", false), false);
    assert.deepEqual(sent, []);
  });

  it("pypilot core reported offline: refused, as before", () => {
    const { c, sent } = clientWith({ connected: true }, { lastPongMs: Date.now(), coreOffline: true });
    assert.equal(c.set("ap.enabled", false), false);
    assert.deepEqual(sent, []);
  });

  it("writes disabled in the plugin: refused, as before", () => {
    const { c, sent } = clientWith({ connected: true }, { lastPongMs: Date.now() - 20_000 });
    c.setAllowWrites(false);
    assert.equal(c.set("ap.enabled", false), false);
    assert.deepEqual(sent, []);
  });

  it("healthy link: every write goes out, as before", () => {
    const { c, sent } = clientWith({ connected: true }, { lastPongMs: Date.now() });
    assert.equal(c.set("ap.enabled", true), true);
    assert.equal(c.set("ap.heading_command", 120), true);
    assert.deepEqual(sent, ["ap.enabled=true", "ap.heading_command=120"]);
  });
});
