// The provider's +-1/+-10 shortcut for links with relative commands
// (NMEA 2000 switch presses): whole degrees go as presses, anything else
// as an absolute heading command.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { AutopilotProvider } from "../autopilot-provider";

const D = Math.PI / 180;

function link(relative: boolean) {
  const values: Record<string, unknown> = {
    "ap.enabled": true, "ap.mode": "compass", "ap.heading_command": 100,
    "ap.modes": ["compass", "gps", "wind", "true wind"],
  };
  const presses: number[] = [];
  const writes: Array<{ name: string; value: unknown }> = [];
  let provider: AutopilotProvider | null = null;
  const client: any = {
    connected: true,
    healthy: true,
    getValues: () => values,
    getValueAgeMs: () => 0,
    receiptSeq: () => 0,
    receivedSince: () => true,
    set(name: string, value: unknown) {
      writes.push({ name, value });
      setTimeout(() => { values[name] = value; provider?.receiveValue(name, value); }, 10);
      return true;
    },
  };
  if (relative) client.adjustHeading = (deg: number) => { presses.push(deg); return true; };
  return {
    client, presses, writes,
    provider(): AutopilotProvider {
      provider = new AutopilotProvider(client, { getSelfPath: () => undefined });
      for (const [k, v] of Object.entries(values)) provider.receiveValue(k, v);
      return provider;
    },
  };
}

describe("provider / relative adjustments over a link that has them", () => {
  it("whole degrees are relative presses, with the target updated at once", async () => {
    const l = link(true);
    const p = l.provider();
    await (p.toProviderInterface() as any).adjustTarget(10 * D, "_default");
    assert.deepEqual(l.presses, [10]);
    assert.deepEqual(l.writes, []);
    assert.ok(Math.abs((p.data.target as number) - 110 * D) < 1e-9);
  });

  it("a fraction of a degree is an absolute heading command", async () => {
    const l = link(true);
    const p = l.provider();
    await (p.toProviderInterface() as any).adjustTarget(0.5 * D, "_default");
    assert.deepEqual(l.presses, []);
    assert.equal(l.writes.filter((w) => w.name === "ap.heading_command").length, 1);
  });

  it("a link without them writes the heading command, as before", async () => {
    const l = link(false);
    const p = l.provider();
    await (p.toProviderInterface() as any).adjustTarget(1 * D, "_default");
    assert.deepEqual(l.writes.map((w) => [w.name, w.value]), [["ap.heading_command", 101]]);
  });
});
