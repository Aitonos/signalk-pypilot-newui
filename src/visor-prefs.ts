// Rev498 (Carlos 2026-10-17, "sonaban los avisos pero no se veían en la
// tablet"): visor preferences that change WHAT the sailor is warned
// about used to live in each browser's localStorage, so the tablet, the
// phone and the laptop could disagree (one in harbour mode, the other
// underway; a target silenced on one device still nagging on another;
// gust ghost on here, off there). They now live here, persisted next to
// the plugin data, and every visor reads / writes the same copy.
//
// Also owns the AIS "harbour auto" machine (Rev462/464): silence AIS
// alarms while WE are moored. It used to run in every visor from the
// SOG it had seen since page load, so two devices could be in different
// states; now it is evaluated once, here.

import * as fs from "fs";
import * as path from "path";

export type AisMode = "off" | "anchor" | "underway";
export const AIS_MODES: readonly AisMode[] = ["off", "anchor", "underway"];
/** Rev523: tap sounds the visor can synthesise. */
export const TAP_SOUNDS: readonly string[] = ["wood", "drop", "thud", "bell", "click"];
/** Rev917 (Carlos, as on KIP): layline close-hauled angle and the window
 *  of the wind-shift fan. Display only, never steers. */
export const LAYLINE_ANGLE_MIN = 25;
export const LAYLINE_ANGLE_MAX = 60;
export const LAYLINE_WINDOWS_S: readonly number[] = [5, 10, 15, 20, 30, 60];

export interface VisorPrefsData {
  aisMode: AisMode;
  aisVoice: boolean;
  aisHarborAuto: boolean;
  gustGhost: boolean;
  /** Rev522: short click on every tap (off by default). */
  tapSound: boolean;
  /** Rev523: which tap sound (see TAP_SOUNDS). */
  tapSoundType: string;
  /** Rev882 (issue #9): the voice for what the pilot is doing (manoeuvres,
   *  route, confirmations), and for alarms and failures. Off = alarms still
   *  beep; a failure that only spoke beeps instead. */
  voiceInfo: boolean;
  voiceAlarms: boolean;
  /** Rev886 (Carlos 2026-12-10): alarm rules that beep without the voice,
   *  one on/off per alarm in the Alarms card (with voiceAlarms still on). */
  alarmVoiceOff: string[];
  /** Rev917: laylines at the apparent wind +/- this many degrees. */
  laylineAngle: number;
  /** Rev917: seconds of apparent wind the red / green fan covers. */
  laylineWindowS: number;
  /** mmsi -> silenced-until epoch ms */
  aisAcks: Record<string, number>;
  /** false until the first visor uploads its legacy localStorage values */
  initialized: boolean;
  updatedAt: number;
}

export interface VisorPrefsSnapshot extends VisorPrefsData {
  harborActive: boolean;
  now: number;
}

export const DEFAULT_VISOR_PREFS: VisorPrefsData = {
  aisMode: "underway",
  aisVoice: true,
  aisHarborAuto: true,
  gustGhost: true,
  tapSound: false,
  tapSoundType: "thud",   // Rev524 (Carlos): soft thud by default
  voiceInfo: true,
  voiceAlarms: true,
  alarmVoiceOff: [],
  laylineAngle: 40,   // Rev917: KIP default
  laylineWindowS: 5,
  aisAcks: {},
  initialized: false,
  updatedAt: 0,
};

// Same thresholds the visor used (Rev462).
export const HARBOR_ENTER_SOG_MS = 0.30;   // < 0.6 kn
export const HARBOR_EXIT_SOG_MS = 0.60;    // > 1.2 kn
export const HARBOR_ENTER_HOLD_MS = 120_000;
export const HARBOR_EXIT_HOLD_MS = 30_000;
export const AIS_ACK_TTL_MS = 10 * 60 * 1000;
const MAX_ACK_TTL_MS = 24 * 60 * 60 * 1000;

export class VisorPrefs {
  private data: VisorPrefsData = { ...DEFAULT_VISOR_PREFS, alarmVoiceOff: [], aisAcks: {} };
  private harborActive = false;
  // Rev612: own ship inside a region marked as a harbour zone.
  private inHarbourZone = false;
  private slowSince: number | null = null;
  private fastSince: number | null = null;

  constructor(private readonly file: string | null) {
    this.load();
  }

  private load(): void {
    if (!this.file) return;
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.data = sanitize(raw, this.data);
    } catch { /* keep defaults */ }
  }

  private save(): void {
    if (!this.file) return;
    try {
      const tmp = this.file + ".tmp";
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch { /* best effort */ }
  }

  snapshot(now = Date.now()): VisorPrefsSnapshot {
    this.pruneAcks(now);
    return {
      ...this.data,
      aisAcks: { ...this.data.aisAcks },
      alarmVoiceOff: [...this.data.alarmVoiceOff],
      harborActive: this.data.aisHarborAuto && (this.harborActive || this.inHarbourZone),
      now,
    };
  }

  /** Partial update from a visor. Unknown / invalid fields are ignored. */
  update(patch: unknown, now = Date.now()): VisorPrefsSnapshot {
    const next = sanitize(patch, this.data);
    // aisAcks are only changed through ack()/unack(), never by a patch.
    next.aisAcks = this.data.aisAcks;
    next.initialized = true;
    next.updatedAt = now;
    if (!next.aisHarborAuto) this.resetHarbor();
    this.data = next;
    this.save();
    return this.snapshot(now);
  }

  ack(mmsi: string, ttlMs = AIS_ACK_TTL_MS, now = Date.now()): VisorPrefsSnapshot {
    const id = normMmsi(mmsi);
    if (id) {
      const ttl = Math.max(1000, Math.min(MAX_ACK_TTL_MS, Number(ttlMs) || AIS_ACK_TTL_MS));
      this.data.aisAcks[id] = now + ttl;
      this.data.updatedAt = now;
      this.save();
    }
    return this.snapshot(now);
  }

  /** mmsi = "all" clears every silenced target. */
  unack(mmsi: string, now = Date.now()): VisorPrefsSnapshot {
    if (mmsi === "all") this.data.aisAcks = {};
    else {
      const id = normMmsi(mmsi);
      if (id) delete this.data.aisAcks[id];
    }
    this.data.updatedAt = now;
    this.save();
    return this.snapshot(now);
  }

  /** Rev612: own ship inside a harbour zone or not. Returns true when it changed. */
  setInHarbourZone(inside: boolean): boolean {
    const before = this.inHarbourZone;
    this.inHarbourZone = !!inside;
    return before !== this.inHarbourZone;
  }

  /** Feed own SOG (m/s). Returns true when the harbour state flipped. */
  tickHarbor(sog: number | null, now = Date.now()): boolean {
    if (!this.data.aisHarborAuto) return false;
    if (sog == null || !isFinite(sog)) {
      // Rev538 (GPT review 4 #11): no reading = no evidence; the 2 min
      // must be continuous.
      this.slowSince = null;
      this.fastSince = null;
      return false;
    }
    const before = this.harborActive;
    if (!this.harborActive) {
      if (sog < HARBOR_ENTER_SOG_MS) {
        if (this.slowSince == null) this.slowSince = now;
        if (now - this.slowSince >= HARBOR_ENTER_HOLD_MS) {
          this.harborActive = true;
          this.fastSince = null;
        }
      } else {
        this.slowSince = null;
      }
    } else if (sog > HARBOR_EXIT_SOG_MS) {
      if (this.fastSince == null) this.fastSince = now;
      if (now - this.fastSince >= HARBOR_EXIT_HOLD_MS) {
        this.harborActive = false;
        this.slowSince = null;
      }
    } else {
      this.fastSince = null;
    }
    return before !== this.harborActive;
  }

  private resetHarbor(): void {
    this.harborActive = false;
    this.slowSince = null;
    this.fastSince = null;
  }

  private pruneAcks(now: number): void {
    let changed = false;
    for (const [k, exp] of Object.entries(this.data.aisAcks)) {
      if (!(exp > now)) { delete this.data.aisAcks[k]; changed = true; }
    }
    if (changed) this.save();
  }
}

function normMmsi(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return /^\d{6,10}$/.test(s) ? s : null;
}

function sanitize(raw: unknown, base: VisorPrefsData): VisorPrefsData {
  const out: VisorPrefsData = { ...base, alarmVoiceOff: [...(base.alarmVoiceOff || [])], aisAcks: { ...base.aisAcks } };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.aisMode === "string" && (AIS_MODES as readonly string[]).includes(r.aisMode)) {
    out.aisMode = r.aisMode as AisMode;
  }
  if (typeof r.aisVoice === "boolean") out.aisVoice = r.aisVoice;
  if (typeof r.aisHarborAuto === "boolean") out.aisHarborAuto = r.aisHarborAuto;
  if (typeof r.gustGhost === "boolean") out.gustGhost = r.gustGhost;
  if (typeof r.tapSound === "boolean") out.tapSound = r.tapSound;
  if (typeof r.tapSoundType === "string" && TAP_SOUNDS.includes(r.tapSoundType)) out.tapSoundType = r.tapSoundType;
  if (typeof r.voiceInfo === "boolean") out.voiceInfo = r.voiceInfo;
  if (typeof r.voiceAlarms === "boolean") out.voiceAlarms = r.voiceAlarms;
  if (Array.isArray(r.alarmVoiceOff)) {
    const ids = r.alarmVoiceOff.filter((v): v is string => typeof v === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(v));
    out.alarmVoiceOff = [...new Set(ids)].slice(0, 200);
  }
  if (typeof r.laylineAngle === "number" && Number.isInteger(r.laylineAngle)
      && r.laylineAngle >= LAYLINE_ANGLE_MIN && r.laylineAngle <= LAYLINE_ANGLE_MAX) out.laylineAngle = r.laylineAngle;
  if (typeof r.laylineWindowS === "number" && LAYLINE_WINDOWS_S.includes(r.laylineWindowS)) out.laylineWindowS = r.laylineWindowS;
  if (typeof r.initialized === "boolean") out.initialized = r.initialized;
  if (typeof r.updatedAt === "number" && isFinite(r.updatedAt)) out.updatedAt = r.updatedAt;
  if (r.aisAcks && typeof r.aisAcks === "object") {
    const acks: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.aisAcks as Record<string, unknown>)) {
      const id = normMmsi(k);
      if (id && typeof v === "number" && isFinite(v)) acks[id] = v;
    }
    out.aisAcks = acks;
  }
  return out;
}
