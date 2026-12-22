# PyPilot New-UI

![PyPilot New-UI logo](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/logo-160.png)

**A modern, touch-first autopilot screen for [pypilot](https://github.com/pypilot/pypilot) and TinyPilot — that also tunes your pilot for you.**

`signalk-pypilot-newui` enhances Sean D'Epagnier's open-source autopilot with **51 new functions**: a tablet- and phone-friendly visor, a built-in tuning assistant, smart wind-aware profiles, a 19-rule alarm engine, trip logging, a backup and update assistant for the TinyPilot, and first-class **Signal K integration** so any Signal K client can drive and monitor the autopilot out of the box.

Spend more time sailing and less time guessing which slider to move.

Questions, ideas and sailing reports: **[PyPilot New-UI thread on the OpenMarine forum](https://forum.openmarine.net/showthread.php?tid=7074)**.

![Control - compass rose with the apparent wind arrow, the laylines and their wind-shift fan, and the controls](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/01-control-rose.jpg)

---

## Why PyPilot New-UI

- **Tunes itself** — *Pypilot Doctor* records a real session, explains in plain language what is off (bias, oscillation, weak authority, noise) and proposes P / I / D changes you accept with one tap. Your original profile stays one tap away.
- **Adapts to the wind** — *Smart Pilot* picks the Light / Medium / Heavy profile for the wind you're in and reacts to gusts on its own.
- **Safer at sea** — pre-departure READY / CAVEATS / DO-NOT-ENGAGE check, 19 alarm rules, auto-disengage on lost authority, stuck-pilot recovery and a reconnect-restore banner.
- **Your whole boat on one screen** — chartplotter, AIS collision targets, tides, anchor watch and polar performance, right inside the compass rose.
- **Follows your Freeboard routes** — pypilot's NAV mode with no extra plugins: auto-advance with a spoken message, compass on the current heading at the destination or on data loss.
- **Manoeuvres pypilot doesn't have** — *AUTO WIND* (apparent wind upwind, true wind downwind, switched for you), *Head to wind* to hoist sail, *Downwind* to strike it, synthetic tack with countdown.
- **Logs every outing** — automatic trip recorder with 17 KPIs, coloured track, tack history and a shareable report card.
- **Plays well with Signal K** — Autopilot API v2 provider, the full pypilot catalog as Signal K paths, KIP-ready switches and canonical notifications.
- **Light on the Raspberry Pi** — on the Pi's own screen it drops animations, blur and glow so the GPU stays free for other apps.
- **Multi-language** — EN / ES / DE / FR, auto-detected.

---

## Screenshots

| One block at a time · rose | One block at a time · controls |
|---|---|
| ![Half of a shared screen: the rose alone, with the AP and mode button on the boat](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/15-layout-one-rose.jpg) | ![The controls alone, using the whole height; swipe or the dots to go back to the rose](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/16-layout-one-controls.jpg) |

| Users card · master's view | Welcome after the PIN |
|---|---|
| ![Users card: who is connected now, Add a user, and each user with its level (master, admin, helm)](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/18-users.jpg) | ![Welcome by name after the PIN: steer ticked, technical area crossed for a steer-only user](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/19-pin-welcome.jpg) |

| A profile for each mode | Calibration · live reading |
|---|---|
| ![Mode window: the profile linked to each mode under its name, DEF on the default](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/14-mode-profiles.jpg) | ![Calibration: heel, pitch and heading read now, Level and rudder buttons](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/17-calibration.jpg) |

| Bottom bar · live chart | Bottom bar · Freeboard-SK |
|---|---|
| ![Control tab with the bottom bar as a chart: SOG, polar max speed, AWS and TWS on one knots scale](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/09-control-strip-chart.jpg) | ![Control tab with Freeboard-SK in the bottom bar under the controls](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/10-control-strip-freeboard.jpg) |

| Chartplotter embedded | AnchorWatch Pro inside the rose |
|---|---|
| ![Freeboard-SK embedded in the rose box](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/02-chartplotter-embedded.jpg) | ![Anchor-watch visor of AnchorWatch Pro inside the rose](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/03-anchorwatch-in-rose.jpg) |

![Tide popup with the tide curve and the next low water](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/04-tide-popup.jpg)

| Tune · gain sliders | Logbook · trip detail |
|---|---|
| ![Tune tab - PID gain sliders](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/06-tune-sliders.jpg) | ![Logbook trip detail - track and SOG vs AWS chart](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/07-logbook-trip-detail.jpg) |

![Tack history - per-tack speed retention and recovery](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/08-tack-history.jpg)

| | |
|---|---|
| ![Profile manager - history of each profile and look-alike names flagged](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/12-profile-manager.jpg) | ![Visor settings in six sections - here Arrows on the rose: apparent and true wind, course over ground, current, laylines with their angle and window, gust marker](https://raw.githubusercontent.com/Aitonos/signalk-pypilot-newui/main/public/screenshots/13-visor-settings.jpg) |

---

## Quick start

You need **Signal K server 2.13.0 or later**: the AP button steers through Signal K's Autopilot API, which arrived in that release. The Autopilot check says so if the server is older.

1. Signal K Server → **App Store** → search **PyPilot New-UI** → install.
2. Server → **Plugin Config** → **PyPilot New-UI** → enable it. The Signal K admin only shows the server-side switches (allow writes, allow direct servo, forget the boat's PINs); everything else is set in the visor.
3. Open **`http://localhost:3000/signalk-pypilot-newui/`** (replace `localhost` with your Signal K server address on a tablet or phone). Each device asks Signal K for access once: approve it in the Signal K admin (**Security → Access Requests**). On Signal K 2.31+ it asks for **read/write**, not admin. Approve it from another device if you can — a browser where you log in to the Signal K admin keeps that admin session. Once the boat has PINs, the screen can approve itself: *Enter the boat PIN* gives it read/write, *Carry on as a guest* read-only.
4. In the visor, **Setup → Technical → pypilot connection**: enter the `pypilot_web` host (IP or hostname) and port — `80` on TinyPilot, `8000` on a classic pypilot install — and **Apply & reconnect**. Don't know the IP? **Scan LAN** finds `pypilot_web` hosts on ports 80 / 8000 of every network the server is on; if it finds nothing it says what it searched and offers a prefilled GitHub issue.

pypilot itself also needs Signal K access to publish heading and attitude. The plugin approves pypilot's request on its own, **read/write**, but only when it comes from the TinyPilot address configured above (switch: Setup → Technical → pypilot connection).

On first open a **guided tour** walks you through the rose, the controls, the multifunction panel and the companion plugins in a few minutes, without touching the pilot. Replay it any time from the **Info** tab or the boat menu.

That's it — the autopilot visor works with just pypilot. Add the [companion plugins](#unlock-more-with-companion-plugins) to light up charts, AIS, tides and polars.

---

## Unlock more with companion plugins

PyPilot New-UI is a well-behaved citizen of the Signal K ecosystem: it builds on mature plugins and standard APIs instead of reinventing them. All install from the Signal K App Store and are picked up automatically — no configuration inside PyPilot New-UI.

| Plugin | Status | What it unlocks |
|---|---|---|
| [pypilot](https://github.com/pypilot/pypilot) / TinyPilot (`pypilot_web`) | **Required** | The autopilot itself. |
| [`signalk-mareas-ihm`](https://www.npmjs.com/package/signalk-mareas-ihm) — **AnchorWatch Pro: Smart Anchoring, AIS & Tides** | **Recommended** | **Tide button on the rose** (tide curve, current height, rising / falling, next HW / LW, coefficient) and the **anchor-watch visor inside the rose**. Also fills AIS vessel names into Signal K from its persistent AIS database, so targets show names instead of raw MMSIs right after a server restart. |
| [`@signalk/freeboard-sk`](https://www.npmjs.com/package/@signalk/freeboard-sk) | **Recommended** | **Integrated chartplotter**: double-tap the rose and the chart opens inside it with every AIS target, your route and all overlays — the autopilot buttons stay reachable. |
| A chart provider: [`signalk-charts-provider-simple`](https://github.com/dirkwa/signalk-charts-provider-simple) or [`@signalk/charts-plugin`](https://www.npmjs.com/package/@signalk/charts-plugin) | **Required for the chartplotter** | Serves the chart tiles Freeboard-SK draws. See the note below the table. |
| [`@signalk/collision-alerts`](https://www.npmjs.com/package/@signalk/collision-alerts) | **Recommended** | **AIS collision targets on the rose** — real bearing, distance label, course line, infobox with vessel name and ACK. |
| [`signalk-polar-performance-plugin`](https://www.npmjs.com/package/signalk-polar-performance-plugin) + [`signalk-polar-management`](https://www.npmjs.com/package/signalk-polar-management) | Optional | **Polar performance on the corner tiles**: polar speed, % of polar, target speed, beat / gybe angle and VMG from your boat's polar table. |
| [`pypilot-autopilot-provider`](https://www.npmjs.com/package/pypilot-autopilot-provider) | Optional | Shares the pypilot connection with other Signal K autopilot clients. [How the two coexist](#working-alongside-pypilot-autopilot-provider). |

#### Details per plugin

- **AnchorWatch Pro** (`signalk-mareas-ihm`) — the tide button sits just above the bottom-right corner tile. From the tide popup, one tap opens the anchor-watch visor full-screen inside the rose, like the chart. Without the plugin, the button explains what it does and links straight to its App Store page.
- **Freeboard-SK** — opens embedded in the rose box; side panels stay visible and usable. Drop from the autopilot view to the full chart in one tap without leaving the session. It's kept loaded in the background so it opens instantly (a per-device switch in the *Chart in the background* card enables lazy loading on weak tablets).
- **@signalk/collision-alerts** by @dirkwa (formerly `signalk-collision-alerts`, now maintained under the Signal K organisation) — provides the CPA/TCPA engine. PyPilot New-UI subscribes to `notifications.navigation.closestApproach.*` and draws each target oriented by its heading / course, with a projected track when moving. ACK goes through the Signal K v2 Notifications API, so an ACK here is also seen by Freeboard-SK and every other client. [Feature notes](https://github.com/Aitonos/signalk-pypilot-newui/blob/main/docs/_feature_ais_overlay.md).
- **Polar plugins** — `signalk-polar-management` (Aswin Bouwmeester) stores your polar table (import ORC / CSV / text) and selects the active polar; `signalk-polar-performance-plugin` (hanstool) turns it into live `performance.*` values, each one opt-in on the corner selectors.


> **Chartplotter needs a chart provider.** Freeboard-SK is only a renderer — without a provider the embedded map stays empty.
> - [`signalk-charts-provider-simple`](https://github.com/dirkwa/signalk-charts-provider-simple) by @dirkwa — serves local chart tilesets. **Recommended** for the embedded plotter.
> - [`@signalk/charts-plugin`](https://www.npmjs.com/package/@signalk/charts-plugin) — the official provider; local **MBTiles** / **TMS** from `~/.signalk/charts/`, plus online WMS, WMTS and tilejson sources.
>
> Install one, add your chart sources, and the chartplotter lights up automatically.

---

## All features — 51 new functions on top of pypilot

### Smart autopilot (15)

1. **Pypilot Doctor** — records an engaged AP session, detects bias / oscillation / low authority / noise, and proposes P/I/D adjustments with plain-language rationale. The first apply copies the current profile into a new one whose name you choose (offered: `<profile> - Doc 001`, `002`…), so the original stays one tap away; **Rename** on the result changes it later.
2. **Smart Pilot — auto profile by wind** — switches between Light / Medium / Heavy profiles by averaged TWS. **AUTO WIND pseudo-mode**: apparent wind below 120° TWA, true wind above (with hysteresis), one profile per side so the true-wind side can be more reactive. With the pilot engaged the side follows your target, as a true wind angle, not where the bow happens to point. Needs GPS (pypilot only offers true wind with it).
3. **Smart Pilot — gust strategy** — boost D +20% for 20 s, switch to Heavy for 30 s, or just warn.
   - **Close-hauled helpers (AUTO WIND only)** — *tack exit*: after a tack the pilot sails a few degrees freer and closes back to the close-hauled angle as the speed comes back (off by default); *anti-header*: a header that would leave the boat head to wind gets a short bear-away (test mode by default: it only reports what it would have done); an alarm when the wind is on the other side of the bow (backed) and when the wind vane looks frozen. Plain wind and true wind stay pypilot as it ships.
4. **Head-to-wind and Downwind pseudo-modes** — two sail-handling manoeuvres not in pypilot, each with a *by bow* / *by stern* swing; on exit, previous mode, target, engage state and profile are restored.
   - **Head to wind (hoist sail)** — bow into the wind and held there (done when the wind stays within 10° of the bow for 3 s). Above 10 kn TWS it recommends swinging by the bow, since gybing is risky.
   - **Dead downwind (strike sail)** — wind dead astern so the sail comes down without flogging (done when |TWA| > 175° for 3 s). While holding, a sharper PID (P ×1.5, D ×1.7, rudder slew ×1.3) guards against an accidental gybe; voice warning if |TWA| < 160°, auto-cancel below 140° for 2.5 s.
5. **Synthetic tack** and **tack countdown UI** with planned final target and single-tap cancel. In AUTO WIND, the compass turn of a tack in apparent wind is worked out from the true wind of the 10 s before the tack (never smaller than by the apparent wind nor more than 40° larger; by the apparent wind only when there is no recent true wind). **Soft start** (Smart Pilot, off by default): from close-hauled the pilot first steers 25° past the bow, then the final course once the bow has turned 10°, so the boat keeps more speed.
6. **Pre-departure Autopilot Check** — a single READY / CAVEATS / DO-NOT-ENGAGE verdict across every sensor, servo, voltage and link signal.
7. **Alarm engine — 19 rules** — heading deviation (quiet while the boat turns to a new course), cruise drift (both quiet in GPS and NAV, where pypilot steers by the GPS track), unable-to-steer, pilot stuck, pilot cannot recover, AP disengaged from the remote / TinyPilot, servo overcurrent, servo current near trip, rudder near end stop, servo controller temperature, motor temperature, high AP load, low voltage, sensor lost, pypilot disconnected, pypilot asking for Signal K access, extreme heel, extreme pitch, and **wind too light for wind mode** (threshold 2-6 kn; warn only, or switch to compass on the current heading) — all published as canonical `notifications.autopilot.*`. The messages are short, plain sentences in English, Spanish, German and French; the voice says numbers and units in words ("fourteen degrees", "twelve point six volts"). An ACK on any visor silences the alarm and closes it on every visor; it shows again if the alarm fires anew. The voice can be turned off in the visor settings (Screen and sound), for every screen at once: for manoeuvres and updates, for alarms and failures, or both; and for each alarm on its own in the Alarms card. Alarms still beep, and a failure that only spoke beeps instead. On a phone, the voice and beeps start after the first touch of the screen once the visor is open (a browser rule).
8. **Auto-disengage on lost authority** — RMS heading error > 30° with servo duty > 90% sustained 10 s. **Stuck pilot recovery** (opt-in): without a rudder sensor, pypilot treats overcurrent as end of rudder travel; when it reports that fault and the error keeps growing, the plugin cycles the AP (same mode and target) to clear it, max 3 times per minute, never during pypilot's own tack.
9. **Sensor Quality** — freshness, update rate, jitter and source per AP-critical Signal K path, with per-row Ignore / Restore.
10. **Servo Health** — learns a baseline for typical servo duty at sea and flags recent, peak, temperature or voltage deviations.
11. **Watchdog with core-alive detection** — tells a live `pypilot_web` from a dead pypilot core, so writes never vanish while the visor claims success.
12. **Reconnect Restore banner** — snapshots target and mode on outage and offers to re-engage the same target when pypilot is back.
13. **Route following (NAV) from Freeboard, no extra plugins** — reads the active route from Signal K's Course API, computes leg bearing, cross-track error and arrival itself and feeds pypilot an APB sentence every second over Signal K's NMEA output (the one the TinyPilot already reads), so pypilot offers NAV. Cross-track error capped both ways, and the boat steers back to the leg's line rather than straight at the waypoint. Waypoints advance on their own with a spoken message, in the plotter's arrival circle or abeam of the point, or (option in Smart Pilot → Routes) only abeam — no corner cut; keep the plotter's own auto-advance off; at the destination or if the route / GPS is lost for 5 s the pilot goes to compass on the current heading. Engage from Freeboard / KIP goes straight to NAV; the visor asks before a turn over 60°; ±1 / ±10, from the visor or from pypilot's remote and keys, take over in compass.
14. **Black box** — keeps the last minute of autopilot data and saves one minute before and after an incident (AP taken off from outside, stuck pilot, overcurrent, slow or failed tack, alarm) or a Mark press. Chart with every field and a touch cursor, View / Download as JSON, a note per incident dictated with the phone keyboard, and **Reviewed** / **Mark all reviewed** to clear new incidents without opening each.
15. **Shadow-mode tuning (preview)** — every 90 s with the pilot engaged the plugin stores a navigation-database row (conditions, setup, heading error, servo work, what each pypilot term contributed) and works out which single gain step an automatic tuner would try and why (oscillation, overshoot, nervous servo, sustained offset, slow response), and whether a fair before / after comparison would be possible. Nothing is applied: the verdicts show in each session's Summary. The gain watchdog (see Safety) is in place for the later automatic stage.

### Touch visor (14)

16. **Compass rose** in KIP's dark look: a tick every 10°, Roboto, zone arcs from 20° to 60° and 4 corner tiles. Optional **laylines**: dashed lines at the apparent wind ± your close-hauled angle (40° by default, 25–60°) and a red / green fan showing how far the wind has shifted over the last seconds (5 s by default) — display only, they never steer. Long-press a corner for the visor settings: rose corners, arrows on the rose, multifunction panel, collision alarm (AIS), screen and sound (start-up screen, tab bar, chart in the background, tap sound, voice) and saved displays. Tap a corner (or the heading box) to make its number bigger, three steps, saved per orientation on each device. **Layout**: rose and controls together, or one at a time with a swipe between them; Automatic picks one at a time in a small, squarish window, such as a screen shared with a chart app. Long-press AP (or the AP button on the rose) for the mode and profile window. **Lock the rose** from the boat menu (hold the boat) so a stray tap changes nothing; the box at the bottom keeps changing value, and the boat menu unlocks it. Kept per screen.
17. **Concentric Target + Wind arrows** — target diamond tinted by mode (red compass, orange apparent, yellow true), orange `A` and yellow `T` arrows, in KIP's wind colours. They interlock into a droplet when aligned and open into V-notches with a colour tick when they drift.
18. **Gust marker overlay** — a notable gust or wind shift leaves a ghost `A` / `T` at the angle it hit, with its speed, fading over 15 s. Per-device on / off with a test button.
19. **COG line + Current vector** overlays.
20. **Custom Signal K path** bindable to any corner tile.
21. **Polar performance on corner tiles** *(with the polar plugins)*.
22. **Multifunction panel with three views** — heel / rudder bar, a live chart or Freeboard-SK at chart size. Double tap cycles through the views you choose, long press opens the settings. The chart groups series by kind (all speeds on one knots scale from 0: SOG, STW, polar max speed, VMG, AWS, TWS; angles AWA / TWA), the legend shows each value now and, in brackets, its average over the window (2 / 10 / 30 min or 2 h, chosen by tapping the time label), fine lines at each unit help read it by eye, and a finger on the chart reads the values of that moment; with the chart, a small heel bar along its bottom keeps the heel in sight (red to port, green to starboard, the degrees beside it). The bar takes the free height of the screen.
23. **Integrated chartplotter** *(with Freeboard-SK)* — double-tap the rose.
24. **AIS collision targets on the rose** *(with @signalk/collision-alerts)* — Harbour / At anchor / Sailing modes. At anchor, a boat inside your swing circle always warns, even if it reports 0 kn. **Harbour zones**: draw your usual harbours in Freeboard-SK and mark them in the visor settings; inside one the alarm goes quiet by itself.
25. **Tide at a glance** *(with AnchorWatch Pro)* — interactive tide curve and anchor-watch visor in the rose. A helm button on the other side opens the logbook (the live trip while sailing).
26. **Race timer T1/T2** with beeps, screen flash and spoken countdown, persistent across tabs.
27. **Swipe navigation** between tabs with vertical-axis lock, so scrolling never flips a tab by accident.
28. **Multi-language** EN / ES / DE / FR, auto-detected from the browser, every screen translated. A first-run **guided tour** (replay from Info) shows the essentials.
29. **Profile history** — the profile manager shows under each profile its version, when it was made, which profile it was copied from and how (Tune, New, Doctor, import); a rename keeps the history, and look-alike names (extra spaces, capitals) are flagged. Each mode can carry a default profile (long press on the mode); choosing the mode applies it, or the one last picked by hand in that mode during the outing.

### Logbook & performance data (6)

30. **Trip Recorder** — auto-records every outing via `navigation.state` (opens when under way, closes back in port; dock tests under 0.1 nm are discarded). 17 KPIs (distance, duration, SOG / TWS / AWS averages and peaks, heel, tacks, points-of-sail split, min voltage, AP-engaged %), OpenSeaMap track coloured by SOG with markers on peak gust, peak SOG, min voltage and every tack. Share as a portrait PNG report card or plain text. The trip in progress can be opened live while sailing, and **paused / resumed** (time and distance stop), **stopped**, **restarted** or **deleted**. Each trip records who controlled the pilot (user and device) while it was engaged, with the share for each. With PIN control on, past trips are for the master only; anybody else sees the trip in progress.
31. **Chart** (Setup → Technical) — 9 live Trip Stats cards, history with 30 s / 2 min / 10 min windows and hover-freeze, plus a Servo Health card.
32. **Tack history and report** — kept by the plugin for every screen. Each tack is measured on the GPS track like a race analysis: the seconds and metres it cost against the VMG before and after it, the lowest speed, the time to get back up to speed, the bow through the wind, the wind shift, with a chart and a rating (good / normal / low performance). Each tack keeps the settings it was sailed with, so the settings can be compared by wind band, rolled back, and exported to Excel. Tacks from the visor's old log are measured afterwards from the trip recordings when there is one. A tack is shared from its report like a logbook trip: a report card as an image, or plain text.
33. **Post-tack HUD stats** — before / after values and SOG-loss verdict.
34. **Navigation session recorder** — every engaged AP session stored as JSONL with tags (wind, sea state, propulsion, point of sail, crew), shareable for advice. Each session keeps a **Summary** (heading error, servo work, wind, speed, time per mode) and every profile or gain change with who made it (you, Doctor, auto profile, gust, another app) and why.
35. **Signal K path catalog viewer** with copy-to-clipboard for downstream widgets.

### Signal K integration (8)

36. **Full pypilot catalog as Signal K paths** under `steering.autopilot.pypilot.*`, opt-in per path so you never flood the bus.
37. **Autopilot API v2 provider** (absorbable) — any Signal K autopilot client talks to this plugin as the canonical autopilot.
38. **Simple Switch action paths** — engage, nudge, tack, mode selector, profile selector.
39. **8 momentary switches** — nudge ±10 / ±1, tack port / starboard / cancel, engage — as KIP numeric paths (`1` / `0`).
40. **Radio switches** — mode (compass, GPS, wind, true wind, NAV) and profile groups as KIP radio switch sets.
41. **Publish-only-essentials toggle** — keeps the bus light on modest servers.
42. **Config export / import** — Web Share API or plain `.json`. Never includes the TinyPilot's SSH password.
43. **Live status endpoint** — connection state, core-alive flag and catalog counters for external monitoring.

### Looking after the installation (6)

44. **Boat PIN and users** — one PIN list for the boat, shared with AnchorWatch Pro (`signalk-mareas-ihm`): a master PIN and user PINs, each user either **Helm** (steers only) or **Admin** (steers, and also Tune, Diagnostics & advice, Smart pilot and the Technical group), with an optional expiry and notes. With *PIN control* on, every order to the pilot and every change needs a boat PIN — taking the pilot off too; silencing an alarm never does — and Tune, Diagnostics & advice, Smart pilot and the Technical group need the master's or an admin PIN: greyed in the visor for a Helm user and refused by the server too. A Helm user can still pick a profile from the mode window, set up the alarms and silence them. After the PIN, a welcome by name says the level and what it opens (steer, technical area, create and change users). One user per screen: a PIN typed on a screen that already holds a session replaces it. The **Users** card (master only) has two switches: *User control (PIN)* and *Device control* (needs the first one on: only the devices the master authorises can control the pilot; any other device is a view-only screen, with every control that acts on the pilot greyed out; silencing alarms and AIS still works; with the master PIN the pilot can be controlled from any device). It shows who is connected now, with the person and the device, and closes a user's session; adds a user (name, PIN and level picked from a list; a name or PIN already taken says whose and asks again); lists the registered users; lists the **devices**, each with a name the master gives it (the MAC address is a hint on the boat's Wi-Fi) and whether its control is authorised; and keeps a **history** of every order: time, user, device, the boat's position, heading, speed and the pilot's state, refusals included, 90 days, as CSV or GPX. It never holds a PIN, a password or a device's full id. The master's PIN is never stored in plain text nor shown. Other apps (KIP, Freeboard-SK) can steer with PIN control on only if Signal K security is on and their device is approved with write access. Setup comes in three groups — Sailing, Settings, Technical — with numbered cards; the tack, servo and wind sliders, the sensor helpers (leeway, fail-safe boat speed) and the Chart live in Technical. A forgotten master PIN: *Forget the boat's PINs* in the plugin config (Signal K admin) clears the list for both apps.
45. **pypilot advanced settings** — everything pypilot's own web client shows, grouped, in this style. Values are read only for the groups you open; changes need *Allow changes*, and installation settings ask first. The calibration buttons say what happened (levelling, done, or why it could not be sent) and show the heel, pitch and heading read now.
46. **Daily settings backup + restore** — every day a readable copy of all settings (plugin, pypilot, the TinyPilot's `pypilot.conf` with every profile, visor preferences) in `~/Backups-pypilot-newui/` (last 30, monthly reminder to download one; the newest also inside `~/.signalk` so whole-server backups such as signalk-backup carry it). **Restore** brings back the gains of every profile in a copy through pypilot itself, with the autopilot off; installation settings (IMU calibration above all) are never restored by the plugin.
47. **Backup assistant** — one *Start* button in Setup → Backups, a few plain steps:
    - **Make a backup** — the settings plus an exact image of the TinyPilot's card (about 1.1 GB, ~700 MB compressed). pypilot is stopped during the copy so the image is consistent, and started again at the end, also if the connection drops; a "backup in progress" banner shows meanwhile. The folder step shows each disk as a bar (used, what the copy takes, free). You can close the window: the copy carries on and the Backups page shows it with a bar, the MB copied and the time left. **Stop the backup** (in the window or on the page) drops the card copy and pypilot comes back in about a minute; if it is not back within 90 s, Signal K restarts it too. You choose whether passwords and keys go in the backup. Only with the autopilot off and the boat moored.
    - **Restore** an earlier backup — the settings, or a whole card (written to a new card with Raspberry Pi Imager).
    - **Update your TinyPilot** *(experimental)* — prepares a new card image with the newest TinyPilot version from pypilot.org and your settings (calibration, motor, profiles, boat wifi, remote), checked before it is offered. You write it to a new card and swap it in; the card in the TinyPilot is never written, so the old one is the way back.
    - Every backup has a state (checked, damaged), an optional note and a delete button that defaults to No.
48. **TinyPilot clock** — the TinyPilot has no clock and runs years behind after each reboot; when pypilot connects, the plugin sets it from the Signal K server, once per boot and never with the autopilot engaged (a clock jump upsets the IMU filter).
49. **pypilot's Signal K access** — pypilot asks for access again after every Signal K restart and, approved as read-only, Signal K silently drops its heading. The plugin approves it read/write (only from pypilot's address - the TinyPilot, or this machine when pypilot runs on the Signal K server), keeps a single pypilot device, and alarms if a request is still waiting. If pypilot still cannot write to Signal K, the plugin publishes the heading, attitude and rate of turn itself from pypilot's IMU - each one only while no other source does, and the rate of turn (which pypilot itself never sends) only together with the heading - so the visor never loses its heading. The Autopilot Check then shows a caveat with the link to fix pypilot's access, and a switch in Setup turns this off. With source priorities set in Signal K for these paths, Signal K takes the plugin's values after its unknown-source timeout (10 s by default) of silence from the listed sources. Captured TinyPilot logs are compressed and capped (30 days, 300 MB).
50. **Start-up check** — when the visor opens: the logo, then the autopilot check and sensor quality in green / amber / red boxes ("All OK. Fair winds!"). Anything wrong — including a screen Signal K has not approved yet — says what happens, what to do and has a button to where it is fixed. Once per session, double tap closes, can be switched off per device.
51. **Prepared heading** — with the autopilot off, in compass or GPS mode, the ±1 / ±10 buttons add up from the heading at the first tap, as on pypilot's own web page: at 290°, three taps of −10 show 260° — the target diamond and the 12 o'clock difference blink red until you press AP, which engages straight to it. Cleared on engage, on a mode change or after 60 s without a tap.
52. **Main GPS without a fix gives way** — a GPS that loses its fix keeps sending empty position, speed and course, so Signal K never moves to the backup GPS. Choose the main GPS in Setup → Main GPS and its empty values are set aside while it has no fix, so the backup takes over; a table shows where each value comes from right now. Off by default.

**Plus — remote recovery without SSH:** one-tap *Restart pypilot* and *Reboot Pi* buttons, and a whitelisted debug console. [Details](#remote-restart-reboot-and-consoles).

See [`CHANGELOG.md`](./CHANGELOG.md) for the release-by-release history.

---

## Safety

- This plugin is an **aid** to navigation and steering. It does not replace the skipper's vigilance, correct manoeuvring, direct observation of the surroundings, or official charts and notices. Verify in safe waters before relying on the autopilot for demanding manoeuvres.
- `allowDirectServo` defaults to **off** — pypilot's direct `servo.command` back-door for manual steering is not exposed until you enable it.
- `allowWrites` gates every write to pypilot (including the route follower's APB sentences and the gain watchdog).
- On Signal K 2.31+ every plugin route declares its access level: reads need a read-only session, writes a read/write one, and only the free-form SSH console needs a Signal K **admin** session. The technical actions (restarts, SSH presets, paths, config import / export, backups, SD image, installation settings) are also behind the boat's master or an admin PIN while PIN control is on, and every other change behind any boat PIN.
- All PUT handlers validate ranges from the pypilot catalog before sending.
- On plugin stop the socket closes cleanly; the visor auto-reconnects on Signal K restart.
- **Gain watchdog (separate process).** Before the plugin tries a gain change on its own, it starts a small watchdog process that ships with the plugin (`dist/gain-watchdog.js`, plain Node, no extra install). It runs outside Signal K, so if Signal K freezes during the trial it switches pypilot back to the profile you had within 15 s, over pypilot's own port. If Signal K crashes or is restarted, systemd stops the watchdog too; the plugin then restores the profile itself as soon as it starts again. It only ever writes `profile`, only while the trial profile is still active (a profile you picked yourself meanwhile is left alone), never creates a missing one, respects `allowWrites`, keeps retrying if the link to pypilot drops, logs what it does to `gain-watchdog/watchdog.log` in the plugin's data folder, and exits after 10 idle minutes. With automatic tuning off it never runs.

---

## Advanced setup

### Working alongside `pypilot-autopilot-provider`

We build on the excellent [`pypilot-autopilot-provider`](https://www.npmjs.com/package/pypilot-autopilot-provider) by Panaaj, which gives Signal K the standard **Autopilot API v2** (`/signalk/v2/api/vessels/self/autopilots/*`) and opens its own socket.io connection to `pypilot_web`.

This plugin adds the rest of the pypilot catalog (gains, servo telemetry, calibration, warnings, profiles, tack detail…) and the touch webapp, and can optionally register the Autopilot API v2 itself via **absorbProvider**, so a single socket hits `pypilot_web` instead of two — handy when pypilot runs on a Pi Zero W.

Signal K allows only one provider per pilot ID, so if you enable absorb mode, disable Panaaj's plugin.

| Panaaj `pypilot-autopilot-provider` | New-UI absorb | Result |
|---|---|---|
| Enabled | Off (default) | Both run side by side. Panaaj owns the AP v2 API; this plugin adds the extra paths + UI. **2 sockets.** |
| Disabled | **On** | Only this plugin: same AP v2 API + all the extras. **1 socket.** Ideal on Pi Zero W. |
| Enabled | On | Both register the same AP ID — leave one off. |
| Disabled | Off | No other Signal K client sees the AP. Only useful if you use this plugin's webapp exclusively. |

Absorb mode lives in **Setup → Autopilot Provider (one-socket mode)**.

Two differences to know when you switch from Panaaj's plugin to absorb mode:

- **Manual steering from KIP with the autopilot off.** Panaaj's plugin turns the ±1 / ±10 buttons and dodge into direct rudder commands while the pilot is in standby. Here that needs `allowDirectServo` on (off by default, see above); without it, those buttons return an error while the pilot is off.
- **Engage from KIP or Freeboard** locks the current heading (or wind angle in wind modes) before engaging, like pypilot's own web page, so the pilot never goes back to the course it held before the last disengage. A target sent just before the engage is kept.

### Remote restart, reboot and consoles

When the autopilot process on the TinyPilot gets wedged, no manual SSH session is needed. Save the TinyPilot's SSH user + password once in **Setup → Technical → Emergency** and you get two big buttons, each behind a confirmation that asks whether someone is at the helm:

1. **RESTART pypilot** (~10-15 s) — `sv restart` of pypilot core + web (runit under piCore). The AP drops the heading briefly and re-engages when back.
2. **Reboot Pi** (~35-60 s) — full `sudo reboot`. No autopilot for almost a minute; last resort.

**Debug console** — a closed whitelist of preset commands over the same SSH session: `restart pypilot_web` (web server only, steering unaffected), `logs pypilot`, `logs pypilot_web`, `dmesg`, `top`, `uptime`, `df`, `pypilot --version`. Scrollable output, a *Follow logs* toggle (polls `journalctl --since '30 s ago'` every 3 s), and Copy / Share buttons for GitHub issues. The endpoint refuses anything outside the whitelist.

**Remote Control Console** — a free-form SSH shell on the TinyPilot. It runs **any** command, so it needs a **Signal K admin** session in that browser (log in to the Signal K admin there) and, with a PIN set, the plugin's admin PIN. The preset buttons above work without the admin session.

> Signal K stores plugin configs — including the SSH password — in plain text under `~/.signalk/plugin-config-data/`. Use credentials valid only for that isolated TinyPilot.

### Connecting over NMEA 2000

Instead of `pypilot_web`, the plugin can reach pypilot over NMEA 2000, through Signal K's own NMEA 2000 connection. It needs pypilot's NMEA 2000 bridge, which is not in a pypilot release yet: see [pypilot PR #319](https://github.com/pypilot/pypilot/pull/319). Choose **NMEA 2000** in **Setup → Connection to pypilot**; pypilot is found by its product information. If you give an address, nothing is sent to it until its product information says it's pypilot.

- **Steering as standard PGNs.** Engage, standby and the heading to steer are 126208 commands to 127237. An engage keeps the mode pypilot is in, and carries a heading set just before it. Modes while engaged, ±1/±10, tack and jog are presses of pypilot's switch bank (127502). Adjustments are relative presses, so they add up however quickly they're tapped.
- **Orders stay in order.** A command waits for pypilot to answer the settings written before it. Standby doesn't wait: it goes at once, drops the steering orders still waiting, and is tried even when pypilot isn't heard. Orders waiting when the connection is lost are never sent later.
- **Live values from pypilot's broadcasts.** Heading (127250), rate of turn (127251), pitch and roll (127257), rudder (127245) and apparent wind (130306) come from pypilot's own broadcasts, only from pypilot's address, at about 10 Hz. Engaged state and mode come from 127237 and the 127501 switch-bank indicators.
- **Everything else as `PP:` text commands** in 126998: the values the visor watches that pypilot doesn't broadcast, gains and settings, and the catalog. Reads are tagged, a few at a time and rate limited (12 a second by default, about 15% of a 250 kbit/s bus). During a virtual tack only what the tack steers by is read. The catalog is cached in the plugin's data folder, so after the first connection it's there at once.

**Requirements**

- A Signal K NMEA 2000 connection that can transmit: SocketCAN (`canbus-canboatjs`), an Actisense NGT-1, or a Yacht Devices gateway in RAW mode.
- In pypilot:
  - `n2k.control`: `full` for everything. With `steer`, there's no pypilot tack (it couldn't be cancelled) and gains, profiles and settings can't be changed; with `monitor`, only standby works.
  - `n2k.switch.bank` set to an instance no other switching device on the bus uses. Switch presses are broadcast, so if another device reports the same instance (127501) the plugin doesn't press it, and says so in Setup. Without a bank there's no ±1/±10 or mode change while engaged, unless `n2k.control` is `full`.
  - `n2k.output.wind` on, so the close-hauled helper gets pypilot's own wind (with its offset applied) fast enough. The visor offers to turn it on.
  - `n2k.output.autopilot` on (the default). The plugin knows pypilot is running from its broadcasts, which the bridge stops when pypilot goes quiet.

The visor greys out what pypilot's settings don't allow and lists the limits in **Setup → Connection to pypilot**.

**pypilot's address** is optional over NMEA 2000. It's only used by the SSH tools (restart, logs, backups of the TinyPilot) and by the gain watchdog, which restores the profile after an interrupted gain trial over pypilot's TCP port, without Signal K. Without an address there's no gain watchdog, and the visor says so.

Some safety checks need very fresh values (a raw compass heading under 0.5 s old for the soft start of a virtual tack, for example). Values pypilot doesn't broadcast are read with `PP:`, so these checks fail more often than over `pypilot_web`. They then do what they always do without a fresh value: skip the step or refuse, and say why.

---

## Troubleshooting

**The visor shows the heading, but the AP button says there is no Signal K autopilot.**
Look at the **Autopilot check** (Setup, or the start-up screen). If it says Signal K is too old, update Signal K server to 2.13.0 or later (Admin UI, **Appstore**): the Autopilot API the AP button uses arrived in that release. If it says registering failed, turn PyPilot New-UI off and on in **Plugin Config** and look for `[absorb]` in the Signal K log.

**Firefox on a Raspberry Pi is slow (Pi 5 tested) — visor, chart and videos stutter, the whole desktop feels sluggish.**
Firefox's GPU renderer (WebRender on the Pi's V3D chip) costs far more there than software rendering: with the visor open, the GPU sat at ~90% and a 1080p video dropped 64% of its frames; with software rendering the GPU falls to ~3% at the same CPU load. Fix it once:

1. Open `about:config` and accept the warning.
2. Set `gfx.webrender.software` to `true`.
3. Restart Firefox.

Chromium doesn't need this. The visor detects Firefox on the Pi's own screen and shows these steps in its **Info** tab with an **Apply now** button that writes the setting into that Firefox's profiles (`user.js`) for you — then close and reopen Firefox.

### TinyPilot 0.71: pypilot does not connect to Signal K

The TinyPilot image of July 2026 (pypilot 0.71) lacks two Python packages pypilot needs to talk to Signal K, so pypilot never asks Signal K for access. The plugin's **Autopilot check** says so. pypilot's author will fix it in the next image; until then, this is the fix Michael posted on the [OpenMarine forum](https://forum.openmarine.net/showthread.php?tid=7074). **Easiest: the Fix it now button.** The Autopilot check shows **Fix it now** next to this warning. It needs the TinyPilot's SSH user and password (default `tc` / `tc`); if they are not saved yet, the button takes you to them in **Setup → Technical → Emergency**. It loads the packages, which are already on the SD card, keeps them for every boot and restarts pypilot (about 15 s without autopilot, so do it with nobody steering on it). No internet needed.

**By hand,** if the button cannot do it. It takes about ten minutes. You need a computer on the same network and a wifi with internet on the boat.

1. **Give the TinyPilot internet.** Open its web page at `http://<tinypilot address>/wifi` (`http://192.168.14.1/wifi` when you are on its `pypilot` wifi). Choose **Master+Managed**, type your boat's wifi name and password, and save. The TinyPilot keeps its own `pypilot` wifi and also joins yours.
2. **Log in to the TinyPilot** from the computer: `ssh tc@<tinypilot address>`. The default password is `tc`.
3. **Install the two packages:** `pip3 install --user requests websocket-client`. If it answers `pip3: not found`, run `tce-load -i python3.11-pip` first and try again.
4. **Save the change:** `filetool.sh -b`. The TinyPilot forgets everything at power-off unless it is saved.
5. **Restart it:** `sudo reboot`.
6. Within a minute pypilot asks Signal K for access, the plugin approves it, and the Autopilot check turns green.
7. If you don't want the TinyPilot on your wifi, set `/wifi` back to **Master**.

When the new image is out, you don't need any of this.

---

## Reference for integrators

### Signal K paths

The **pypilot catalog** is published under `steering.autopilot.pypilot.*` (opt-in per path; the count depends on your pypilot version and what you enable), for example:

- Gains per pilot (`P`, `I`, `D`, `DD`, `PR`, `FF`).
- Servo telemetry (voltage, current, controller / motor temperatures, flags, amp-hours, clutch engaged, controller error).
- Rudder calibration (offset, scale, non-linearity, range, calibration state).
- IMU heading offset, errors, warnings.
- Active pilot, active profile, available pilots / profiles / modes.
- Tack state, tack direction, tack timeout.
- Runtime, version.

Route following publishes `steering.autopilot.route` (active, waypoint name, index / total, distance, XTE, leg bearing, bearing to waypoint, last event).

### KIP-ready switches

Under `electrical.switches.pypilot.*`, all numeric (`1` / `0`), with `supportsPut`:

- `ap.state` — engage / disengage (on/off toggle).
- `nudge.{plus10,plus1,minus1,minus10}` — momentary: course +10° / +1° / −1° / −10°, resets to `0` by itself.
- `tack.{port,starboard,cancel}` — momentary.
- `mode.{compass,gps,wind,trueWind,nav}` — radio (mutually exclusive). `nav` is refused without an active route; engaging with one goes to NAV by itself.
- `profile.<name>` — radio, dynamic per pilot profile.

A PUT also accepts `true` / `false`. A second tack within 3 s of the previous one is refused, and a switch ignores the same tap repeated within 250 ms.

**KIP:** in a Switch Panel, pick these paths with the **numeric** path type (tested: KIP sends each tap once; with boolean controls it sent taps twice or not at all). `steering.autopilot.pypilot.actions.engageInt` (`1` engage, `0` disengage) works too. KIP must be logged in with a read/write user, and **Allow writes** must be on in the plugin settings. KIP's Autopilot widget does not support this plugin.

`steering.autopilot.pypilot.actions.tackInt` is numeric too (`1` port, `2` starboard, `0` cancel); an on/off toggle only sends `1` and `0`, so starboard needs a control that sends `2`.

### HTTP endpoints

Main plugin endpoints:

The plugin exposes more (trips, AIS, watch, supervisor, recorders…) — see `src/index.ts` for the full router.

| Method | Path | Purpose |
|---|---|---|
| `GET`  | `/plugins/signalk-pypilot-newui/status`        | Connection + last-seen catalog summary + Rev + version + historian header + KPI computedTs |
| `GET`  | `/plugins/signalk-pypilot-newui/scan`          | Scan LAN for `pypilot_web` hosts |
| `GET`  | `/plugins/signalk-pypilot-newui/paths`         | Live list of published SK paths with GET / PUT URLs and units |
| `GET`  | `/plugins/signalk-pypilot-newui/catalog`       | Raw pypilot catalog (all values + metadata) |
| `GET`  | `/plugins/signalk-pypilot-newui/values`        | Current pypilot value cache |
| `PUT`  | `/plugins/signalk-pypilot-newui/raw`           | Send raw `name=value` to pypilot (protected by `allowWrites`) |
| `GET`  | `/plugins/signalk-pypilot-newui/history`       | Historian slice. Query `?window=30s\|2m\|10m` and `?paths=headingCmd,rudder,...`. RAM ring buffer at 1 Hz. |
| `GET`  | `/plugins/signalk-pypilot-newui/stats`         | KPI snapshot: session (engaged time, distance, energy, tacks, gybes, max servo A) + window1m (mean / RMS / p95 heading error, servo duty). |
| `POST` | `/plugins/signalk-pypilot-newui/session/reset` | Reset the KPI session counters. History buffer is kept. |
| `GET`  | `/plugins/signalk-pypilot-newui/quality`       | Sensor Quality snapshot: age / observed Hz / jitter / source / status per watched SK path. |
| `GET`  | `/plugins/signalk-pypilot-newui/servo-health`  | Servo Health snapshot: learned baseline current, deviation ratio, peak A, samples in the learn window. |
| `GET`  | `/plugins/signalk-pypilot-newui/alarms/state`  | Active alarms + short resolved history. |
| `GET`  | `/plugins/signalk-pypilot-newui/alarms/rules`  | Rule metadata (id / label / severity / enabled / muted / active). |
| `POST` | `/plugins/signalk-pypilot-newui/alarms/ack/:id`     | Acknowledge one active alarm: silences it and closes its banner on every visor until it fires again. |
| `POST` | `/plugins/signalk-pypilot-newui/alarms/mute/:id`    | Mute the RULE for N minutes (query `?min=15`). |
| `POST` | `/plugins/signalk-pypilot-newui/alarms/enable/:id`  | Enable / disable a rule (query `?on=1\|0`). |
| `POST` | `/plugins/signalk-pypilot-newui/alarms/severity/:id` | Override the severity of one rule. Body: `{ "severity": "info\|warn\|alarm" }`. Persists via `props.alarmSeverityOverrides` so it survives restart. |
| `GET`  | `/plugins/signalk-pypilot-newui/prechecks`     | Pre-departure autopilot check verdict: `ready` / `ready-with-caveats` / `do-not-engage` + per-item detail. |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/start`  | Start a diagnostic session (query `?duration=180`). Requires AP engaged. |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/cancel` | Cancel the current session. |
| `GET`  | `/plugins/signalk-pypilot-newui/doctor/status` | Session state + progress + result (when completed). |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/apply/:id`   | Apply one gain suggestion. The FIRST apply of the session copies the profile into a new one; body `{ "profileName": "..." }` names it (default `<profile> - Doc NNN`). |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/apply-all`   | Apply every non-dismissed suggestion (all land in the same forked profile). |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/dismiss/:id` | Mark a suggestion as dismissed (user rejects it). |
| `POST` | `/plugins/signalk-pypilot-newui/doctor/reset`  | Clear result, back to idle. |
| `POST` | `/plugins/signalk-pypilot-newui/route/next` | Advance the active route to the next waypoint (requires `allowWrites`). |
| `GET`  | `/plugins/signalk-pypilot-newui/black-box/list` | Saved black-box incidents (summary, seen flag, note). |
| `GET`  | `/plugins/signalk-pypilot-newui/black-box/incident/:id` | One incident as JSON (samples, events, note). |
| `POST` | `/plugins/signalk-pypilot-newui/black-box/mark` | Mark now: open an incident (1 min before + 1 min after). |
| `POST` | `/plugins/signalk-pypilot-newui/black-box/note/:id` | Set the incident note. Body: `{ "note": "...", "append": false }`. |
| `POST` | `/plugins/signalk-pypilot-newui/restart-pypilot` | SSH `sv restart` of pypilot core+web on the TinyPilot. |
| `POST` | `/plugins/signalk-pypilot-newui/debug-cmd`     | Run one of a closed whitelist of preset diagnostic / restart commands over SSH. Body: `{ "preset": "<name>" }`. |
| `POST` | `/plugins/signalk-pypilot-newui/ssh-exec`      | **Free-form** SSH command (Remote Control Console). Body: `{ "cmd": "<any shell>" }`. Signal K admin session only. |
| `POST` | `/plugins/signalk-pypilot-newui/options`       | Save the visor's own settings (connection, SSH, nudge steps, absorb provider, essentials-only); only those keys are merged. |
| `GET`  | `/plugins/signalk-pypilot-newui/visor/tick`    | What the visor polls every 5 s, in one answer: `status` (revision, healthy, maintenance), `alarms` (as `/alarms/state`), `prefs` (as `/visor-prefs`) and `rulesRev`, a counter that moves when an alarm rule changes. |
| `GET`  | `/plugins/signalk-pypilot-newui/access`        | Boat PIN state for this screen (PIN control on, unlocked, master or guest). `POST /access/pin-unlock {pin}`, `/access/pin-lock`, `/access/security-layer {enabled}`; master only: `GET /access/pins`, `GET /access/sessions`, `POST /access/sessions/revoke`, `/access/pin-set`, `/access/pin-update`, `/access/pin-delete`, `GET/POST /access/helm-approval {enabled}` (device control), `GET /access/devices`, `POST /access/devices {deviceId, name?, helm?, forget?}`, `GET /access/user-log?day=YYYYMMDD&user=` and `/access/user-log/download?day=&format=csv\|gpx`. The PIN session and the device id are HttpOnly cookies. |
| `POST` | `/signalk-pypilot-newui/api/device-access`     | Approve this visor's pending Signal K access request. Body `{ "clientId": "...", "pin": "1234" }` (read/write) or without `pin` (read-only). Only requests from *PyPilot New-UI visor*. |
| `GET`  | `/plugins/signalk-pypilot-newui/backup/status` | Settings backups in `~/Backups-pypilot-newui`. `POST /backup/now`, `GET /backup/download/:name\|latest`. |
| `GET`  | `/plugins/signalk-pypilot-newui/backup/restore/preview/:name` | What a copy would restore. `POST /backup/restore {name}`, `GET /backup/restore/status`. Profiles only, autopilot off. |
| `POST` | `/plugins/signalk-pypilot-newui/tinypilot/sd-backup` | Image the TinyPilot's SD card. Body `{ "dest": "<id>" }` or `{ "folder": "<path>" }`. `GET .../sd-backup/status`, `POST .../sd-backup/cancel` (stop the copy running), `GET /tinypilot/sd-download/:name?dest=`, `GET /tinypilot/folders?path=`. |
| `POST` | `/plugins/signalk-pypilot-newui/trip-recorder/control` | Trip in progress: body `{ "action": "pause\|resume\|stop\|restart\|discard" }`. |
| `POST` | `/plugins/signalk-pypilot-newui/black-box/seen-all` | Mark every incident reviewed. |
| `POST` | `/plugins/signalk-pypilot-newui/pause`         | Disconnect local socket (for scripts). |
| `POST` | `/plugins/signalk-pypilot-newui/resume`        | Reconnect local socket (for scripts). |


---

## Support & feedback

Questions, ideas and experiences from other boats: the [PyPilot New-UI thread on the OpenMarine forum](https://forum.openmarine.net/showthread.php?tid=7074).

Found a bug? Press **Capture diagnostic** (Setup → Autopilot check, or Info next to Feedback), review the report, download it and attach it to an issue on [GitHub](https://github.com/Aitonos/signalk-pypilot-newui/issues) or to your forum post, with what you expected and what happened. The report holds versions, the autopilot check, pypilot's Signal K access, who sends the heading, the settings and the last events; position, vessel name and MMSI, passwords, PIN and tokens are removed and public addresses masked (local network addresses stay).

## Development

```
git clone https://github.com/Aitonos/signalk-pypilot-newui
cd signalk-pypilot-newui
npm install
npm run build
npm test
```

To try it on a Signal K server, link the folder into `~/.signalk/node_modules/signalk-pypilot-newui` and restart Signal K.

## Acknowledgements

- **Sean D'Epagnier** — creator of [pypilot](https://github.com/pypilot/pypilot), the open-source autopilot that makes this plugin possible.
- **Jean-Marc** at [Navitop](https://www.navitop.fr/) — for the TinyPilot hardware and marine integrations, and for making pypilot accessible to European sailors.
- **Panaaj** — for [`pypilot-autopilot-provider`](https://www.npmjs.com/package/pypilot-autopilot-provider), the reference AP v2 provider this plugin builds on.
- **@dirkwa** — for [`@signalk/collision-alerts`](https://www.npmjs.com/package/@signalk/collision-alerts), the CPA/TCPA engine behind the AIS overlay.
- **[KIP](https://github.com/mxtommy/Kip)** and its team — KIP has always led the way in bringing new sailors to Signal K: for many it is the first Signal K app they open, and its look has won over everyone who has seen it. We firmly believe in supporting the original KIP project as the visual and functional reference for Signal K apps, so this visor follows KIP's dark theme on purpose: the grey page with black widgets, the wind rose's thin ring, ticks and laylines with the wind-shift fan, the orange / yellow apparent and true wind, port and starboard colours and the Roboto typeface. We sail with KIP every day, PyPilot New-UI runs inside KIP's windows and we take part in the KIP beta, so both should feel like one instrument.
- The [Signal K](https://signalk.org/) community and OpenPlotter for the open ecosystem this plugin runs on.

### Hall of fame

Sailors whose testing changed the plugin:

- **Michael (Moeritsen)**, [OpenMarine forum](https://forum.openmarine.net/showthread.php?tid=7074): tested on several Raspberry Pi systems with three TinyPilots, with and without IMU and wind sensor. He found that the autopilot could not be disengaged from the viewer while the link to pypilot was down, which led to 3.15.8 (disengage always possible, autopilot state kept when the link drops). He also reported warnings left in Spanish, constant connection warnings with the pilot switched off and how KIP has to be set up, and earlier asked for the course-change click counter and a more readable Tune screen (3.15.0).

## License

AGPL-3.0-or-later, Aitonos. See `LICENSE` and `NOTICE` for third-party attributions.
