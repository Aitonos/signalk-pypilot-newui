// Rev863 (Carlos, sail of 2026-12-06): a +-1 / +-10 from the 433 MHz remote
// (or the TinyPilot keys, or pypilot's own web) while pypilot follows a route.
//
// pypilot's remote writes ap.heading_command = last + offset. In NAV every APB
// puts the route's heading back when it differs by more than 0.1 deg
// (sensors.py, apb.apply_command), so less than a second later the press is
// gone and the remote "does not answer". Our visor already turns a +-1/+-10 in
// NAV into compass on the current heading plus the nudge (autopilot-provider,
// Rev545); this does the same for a press that did not come through us.
//
// Signature of a press: heading_command jumps by +-1 or +-10 from the route's
// value and, within a couple of seconds, comes back to it (the next APB). A
// change made by the route itself (a new leg, the cross-track term) does not
// jump by exactly 1 or 10 and does not come back. Requiring the way back keeps
// a route change from ever being taken for a press.

export const NUDGE_STEPS_DEG = [1, 10];
export const NUDGE_TOL_DEG = 0.5;        // the remote adds to a value that may be a few tenths old
export const NUDGE_BACK_TOL_DEG = 0.6;   // the route's value moves a little meanwhile
export const NUDGE_BACK_WINDOW_MS = 2500; // APB at 1 Hz; pypilot accepts it at most at 2 Hz
export const NUDGE_SETTLE_MS = 3000;      // after entering NAV the route sets its first heading

function angDiff(a: number, b: number): number {
  return ((a - b) % 360 + 540) % 360 - 180;
}

/** The step (signed, 1 or 10) a jump of `d` degrees matches, or null. */
export function nudgeStepOf(d: number): number | null {
  for (const s of NUDGE_STEPS_DEG) {
    if (Math.abs(Math.abs(d) - s) <= NUDGE_TOL_DEG) return d > 0 ? s : -s;
  }
  return null;
}

export class NavRemoteNudge {
  private base: number | null = null;        // the route's heading_command (deg)
  private pending: { delta: number; fromDeg: number; lastDeg: number; ts: number } | null = null;
  private navSince: number | null = null;

  /** Forget everything (left NAV, disengaged, pypilot reconnected). */
  reset(): void {
    this.base = null;
    this.pending = null;
    this.navSince = null;
  }

  /**
   * Feed every heading_command pypilot reports. `inNav` = engaged and in NAV.
   * Returns the nudge in degrees (positive = starboard) once a press has been
   * confirmed by the route putting its heading back; otherwise null.
   */
  observe(cmdDeg: unknown, inNav: boolean, now: number): number | null {
    if (!inNav || typeof cmdDeg !== "number" || !Number.isFinite(cmdDeg)) {
      if (!inNav) this.reset();
      return null;
    }
    if (this.navSince == null) this.navSince = now;
    if (now - this.navSince < NUDGE_SETTLE_MS || this.base == null) {
      this.base = cmdDeg;
      this.pending = null;
      return null;
    }
    if (this.pending) {
      const p = this.pending;
      if (now - p.ts > NUDGE_BACK_WINDOW_MS) {
        this.pending = null;          // never came back: not a press against the route
      } else if (Math.abs(angDiff(cmdDeg, p.fromDeg)) <= NUDGE_BACK_TOL_DEG) {
        this.pending = null;
        this.base = cmdDeg;
        return p.delta;               // pressed, and the route undid it
      } else {
        const again = nudgeStepOf(angDiff(cmdDeg, p.lastDeg));
        if (again != null) {          // a second press before the route came back
          p.delta += again;
          p.lastDeg = cmdDeg;
          p.ts = now;
          return null;
        }
        this.pending = null;          // something else moved it
      }
      this.base = cmdDeg;
      return null;
    }
    const step = nudgeStepOf(angDiff(cmdDeg, this.base));
    if (step != null) {
      this.pending = { delta: step, fromDeg: this.base, lastDeg: cmdDeg, ts: now };
      return null;
    }
    this.base = cmdDeg;
    return null;
  }
}
