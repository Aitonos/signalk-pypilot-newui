# Changelog

## Unreleased — Connect to pypilot over NMEA 2000

- **pypilot over NMEA 2000.** Setup → Connection to pypilot chooses
  `pypilot_web` (network), as before, or NMEA 2000 through Signal K's own
  NMEA 2000 connection, with pypilot's NMEA 2000 bridge
  ([pypilot PR #319](https://github.com/pypilot/pypilot/pull/319)). Engage,
  standby and the heading to steer are standard 127237 commands; modes, ±1/±10,
  tack and jog are presses of pypilot's switch bank; heading, rate of turn,
  attitude, rudder and wind come from pypilot's broadcasts; everything else is
  read and written with `PP:` text commands. See the README, "Connecting over
  NMEA 2000".
- The visor greys out what pypilot's NMEA 2000 settings don't allow, and lists
  the limits in Setup.
- Over NMEA 2000, pypilot's address is only for the SSH tools and the gain
  watchdog, and may be left empty. Without it there is no gain watchdog, and
  the visor says so.
- Standby over NMEA 2000 is sent at once, ahead of anything waiting, even when
  pypilot isn't heard. Other orders go in the order they were given, and those
  waiting when the connection is lost are never sent later.
- Nothing is sent to a configured address that isn't pypilot, and pypilot's
  switch bank isn't pressed if another device uses the same instance.

## 3.28.0 — 2026-12-18 — A tribute to KIP

KIP has always led the way in bringing new sailors to Signal K, and its look
has won over everyone who has seen it. This release makes the visor follow
KIP's dark theme on purpose, so both feel like one instrument. Rev913-932 on
top of 3.27.1. Display changes only: nothing new is written to the pilot.

- **The KIP look.** The visor follows KIP's dark theme: a grey page with black
  widgets and no outline, the Roboto typeface, and KIP's wind colours (orange
  for apparent, yellow for true) on the arrows, the target diamond and the
  charts. The rose has a hairline ring, a tick every 10°, strong zone arcs
  from 20° to 60°, and letters and numbers with a thin black outline so they
  read on any background. Windows and buttons take the same look, with wider
  gaps between buttons and bigger 1 / 10 labels.
- **Laylines with the wind-shift fan.** Optional, in Visor settings → Arrows
  on the rose: dashed lines at the apparent wind ± your close-hauled angle,
  and a red / green fan showing how far the wind has shifted over the last
  seconds. The angle (25-60°, 40° by default) and the window (5 to 60 s, 5 s
  by default) can be set. Display only: they never steer.
- **The AP button wears a red ring while the pilot is off**, and turns solid
  red while it steers, so it is easy to find.
- **The Autopilot check says why there is no Signal K autopilot.** On a
  Signal K server older than 2.13.0 it now says the server is too old and
  needs updating, instead of a bare failure (#11).
- **In the one-at-a-time layout** the "pypilot not reachable" box no longer
  covers the AP button.
- **Freeboard in the bottom strip** no longer jumps about in the Raspberry
  Pi's Firefox.
- **Open visors reload by themselves after an update** that only changes the
  visor, never in the middle of a tack. The start-up check closes on its own
  once Signal K approves the access, and the Firefox tip on the Pi only shows
  when its fix is missing.
- **Visor settings** are numbered, with every block under a sub-heading.
- **The Info tab's quick instructions** explain the AP ring and the laylines.
- **Credit to KIP** in the README: why the visor follows its look.

## 3.27.1 — 2026-12-15 — Taking the pilot off when pypilot stops answering

Rev911-912 on top of 3.27.0.

- **The AP button takes the pilot off even when pypilot looks down.** When
  pypilot_web stops answering, the visor greys out the controls but keeps the
  AP button to disengage. The plugin then refused that order too, so the
  button did nothing. Now the disengage is sent as long as the connection to
  pypilot_web is still open; every other order is still refused. With the
  connection closed nothing is sent, so no order is kept to be delivered
  later. The visor shows the pilot off once pypilot confirms it.
- **No offer to restore a pilot you took off.** After pypilot dropped with the
  AP on, the visor offered to restore the course when it came back, even if
  you had disengaged by hand in the meantime. Disengaging now drops that
  offer.

## 3.27.0 — 2026-12-15 — A main GPS without a fix gives way, soft start of the tack, settings that stay

Rev902-910 on top of 3.26.0. The soft start writes to the pilot in a new way
during a tack; it is off by default and not yet tried at sea.

- **A main GPS without a fix gives way to the backup.** A GPS that loses its
  fix keeps talking: it sends position, speed and course empty, so Signal K
  never moves to the backup GPS set in Source Priorities. In Setup → Main GPS,
  choose your main GPS and its empty values are set aside while it has no
  fix, so the backup takes over; an empty course at rest is not counted. A
  table shows where position, speed, course and time come from right now
  (main or backup), with the Signal K path, the connection and how many empty
  values were set aside. Off by default. The underlying Signal K behaviour is
  reported in SignalK/signalk-server#3457.
- **Soft start of the tack** (Smart Pilot, AUTO WIND, off by default). The
  pilot first steers 25° past the bow, then the final course once the bow has
  turned 10° or after 2.5 s, so the boat keeps more speed through the tack.
  Only from close-hauled (TWA 40-60°), with 8 kn of true wind or more, the
  boat at 4 kn or more and a fresh compass; otherwise the tack runs as
  before. The final course is confirmed against pypilot's echo and written
  again once; if pypilot still doesn't take it, the tack is reported as
  failed. The tack history marks the tacks that used it, so they can be
  compared with the ones that didn't. Based on published measurements of 165
  tacks on a 10 m cruising yacht.
- **Settings that stay.** Turning a published path on or off saved only part
  of the plugin's options, so the SSH password, the alarms and the visor's
  settings were lost at the next restart. It now saves them all. Thanks to
  @JohnCHarrington (#10).
- **Absorb provider reminder.** Turning on "Absorb official provider" asks to
  disable `pypilot-autopilot-provider` only when Signal K really has another
  autopilot provider (#11).
- **Rose lock fixes.** With the rose locked, the tide and logbook buttons open,
  and double tap to the chart, the swipe and the buttons work; only size steps
  and selectors are locked.
- **Chart frames.** The close and maximize buttons of the Freeboard and
  AnchorWatch frames no longer sit on the fullscreen button or Freeboard's
  toolbar; our close button is red.

## 3.26.0 — 2026-12-11 — Lock the rose, alarm voice on phones, a steadier live link

Rev894-901 on top of 3.25.0. Nothing in this release writes to the pilot in a
new way.

- **Lock the rose.** Hold the boat, then "Lock the rose": taps on the rose do
  nothing (corners, heading box, tide and log buttons, double tap to the
  chart, swipe), so a stray finger changes nothing. The box at the bottom
  keeps changing value, the AIS warning box and the chart or AnchorWatch frame
  opened over the rose keep working, and the boat menu unlocks it. Kept per
  screen: a cockpit tablet can be locked while a phone is not.
- **Alarm voice and beeps on a phone.** A phone browser only lets a page sound
  after a touch, and alarms sound on their own, so on a phone they stayed
  silent. The first touch of the screen after the visor opens now turns the
  voice and the beeps on; they also come back when the visor returns to the
  front. An alarm before that first touch still cannot sound: the browser
  does not allow it.
- **The live link no longer waits a minute because of an old Freeboard
  login.** Once Signal K stops accepting the login Freeboard saved (after an
  OpenPlotter update, for example), Freeboard kept retrying with it and the
  browser then delayed every live link to the server, this visor's included.
  The visor now clears that refused login once, and Freeboard connects
  without it.
- While the live link reopens, the banner says just that, with the seconds:
  "Live link reopening... (N s)". A screen whose link stayed down over 15 s
  leaves a short report in the plugin's log for troubleshooting; it is not
  logged as an order and needs no PIN.
- **PIN changed in AnchorWatch Pro:** the user's session here now closes at
  once, even when the change lands within the same instant as the last read.
- The Language card in Setup shows the language the visor really uses (it
  said "English" on a visor following a Spanish browser).
- Setup: "Data for other apps" is now "Data published to Signal K".

## 3.25.0 — 2026-12-11 — Smart Pilot you can read, voice per alarm, tacks to share

Rev884-893 on top of 3.24.0.

- **Smart Pilot rewritten to be read.** Five numbered chapters (auto profile
  by wind strength, tacks, anti-header when close-hauled, next waypoint on a
  route, safety). Every function is laid out the same way, in its own box:
  its name, one sentence on what it does, its settings underneath (hidden
  while it is off), "How it works" folded away, and what it is doing now in
  words. Every text is a plain sentence, in English, Spanish, German and
  French. The profile lists follow the language and fill in as soon as
  pypilot's profiles arrive.
- **The synthetic tack in AUTO WIND always turns by the true wind.** The
  apparent wind sits further forward than the true wind close-hauled, so
  twice the apparent angle turned short (by a median of 30° in our tacks).
  The option is gone: the turn is worked out from the true wind of the 10 s
  before the tack, never smaller than by the apparent wind nor more than 40°
  larger, and by the apparent wind only when there is no recent true wind.
- **Voice on or off for each alarm**, in the Alarms card. The alarm still
  beeps. The same "Voice alarms" switch now sits in the Alarms card as well
  as in the visor settings, and both stay in step on every screen.
- **Share a tack** from its report, the same way as a logbook trip: a report
  card as an image, or plain text.
- **Reconnecting after Signal K restarts** (for example after an update): the
  visor waits for the server to answer before it reopens the live link.
  Before, every refused attempt made Firefox hold the link back for up to a
  minute after the server was up. When the link is slow to open, the banner
  says why.
- A screen that loses its own live link says so ("this screen has no live
  data") instead of "autopilot not reachable", and no longer flickers.
- Every select in Setup and the visor settings has the visor's dark look.

## 3.24.0 — 2026-12-10 — Tacks measured like a race analysis, close-hauled helpers, voice switches

Rev863-883 on top of 3.23.1. Everything that steers in a new way is off or in
test mode by default.

- **Tack report.** Each tack is measured on the GPS track from the moment the
  manoeuvre starts: the seconds and metres it cost against the VMG before and
  after it, the lowest speed, the time to get back up to speed, the bow
  through the wind and the wind shift, with a chart and a rating (good /
  normal / low performance). Speed from the log, or from the GPS when there is
  none.
- **Tack history kept by the plugin**, the same on every screen. Each tack
  keeps the settings it was sailed with: a log of every change, the settings
  compared by wind band, a button to go back to any of them, and an Excel
  export. Every row opens its report. Tacks from the visor's old log (whose
  speeds were m/s shown as knots) are measured afterwards from the trip
  recordings when there is one; the median and the best count only tacks
  measured cleanly.
- **Close-hauled helpers, AUTO WIND only** (Smart Pilot). Tack exit: after a
  tack the pilot sails a few degrees freer and closes back to the close-hauled
  angle as the speed comes back; the exit angle worked out from the wind
  triangle or a fixed one (off by default). Anti-header: a header that would leave the boat head to wind gets
  a short bear-away (test mode by default: it only reports). Alarms when the
  wind is on the other side of the bow and when the wind vane looks frozen.
  Plain wind and true wind stay pypilot as it ships.
- **Synthetic tack in AUTO WIND**: the compass turn of a tack in apparent wind
  can be worked out from the true wind (option, apparent wind by default),
  and the turn can keep going through the bow (option, off by default). A
  5 Hz trace of every synthetic tack is kept for review.
- **Voice switches** (#9): Visor settings → Screen and sound → Voice, for
  every screen at once and kept across updates: manoeuvres and updates, and
  alarms and failures. Alarms still beep, and a failure that only spoke beeps
  instead when its voice is off.
- **±1 / ±10 from pypilot's remote or keys in NAV** now steer in compass, as
  the visor's do, instead of being undone by the route a second later.
- **Logbook and trip map** show where the boat was anchored (from AnchorWatch
  Pro), and the time at anchor is kept apart.
- The Spanish voice says Pypilot and TinyPilot as they are said.
- Safety: a helper's wind angle is only sent in the mode it was decided in (a
  queued one could have gone out after a switch to compass as a heading).

## 3.23.1 — 2026-12-07 — A tenth of the network traffic

Rev861-862 on top of 3.23.0. After a day on the water where the boat's
router choked, we measured what each visor asks the server: about 100
requests a minute per screen. Now about 12.

- **One request every 5 s** (`/visor/tick`) instead of six: the network
  check, the plugin status, the alarm state and the shared visor settings
  come in one answer. The alarm state still comes every 5 s, with the
  screen off too, so nothing that sounds changes.
- **AUTOWIND is no longer polled**: it already arrives over Signal K's
  WebSocket.
- **Alarm rules** are asked again only when one changes, on any screen, and
  every 5 minutes.
- **The Setup cards' status** (log capture, manoeuvre trace, session
  recorder, watch inspector, Smart pilot) is asked only while Setup is on
  screen. Their timers were never stopped, so a visor that had once been in
  Setup kept asking all day.
- **With the page hidden** (screen off, another tab) the pypilot values
  refresh pauses.
- Measured on the boat with the same screens open: from about 220 to about
  20 requests a minute.

## 3.23.0 — 2026-12-06 — Who controls the pilot: user and device control, a history of every order

Rev856-860 on top of 3.22.0.

- **Safety fix: every order from the visor now goes through the boat PIN.**
  Engaging already did, but taking the pilot off, changing mode, changing
  course and tacking went through the Signal K Autopilot API, which only
  checks the device's Signal K write access. A screen keeps that access
  after its PIN session is closed, deleted or expired, so it could still
  change mode, course and tack. These orders now use the plugin's own
  routes, behind the PIN like engage. KIP and Freeboard-SK are unchanged
  (Signal K security approves them).
- **Two switches for the master** in Technical › Users. *User control
  (PIN)*: controlling the pilot needs a boat PIN. *Device control* (needs
  the first one on): only the devices the master authorises can control
  the pilot; any other device is a view-only screen, with everything that
  acts on the pilot greyed out and Tune and Setup locked. Silencing alarms
  and AIS still works on every screen. With the master PIN the pilot can be
  controlled from any device. Off by default, for crewed boats, charter or
  children aboard; suggested by Moeritsen on the OpenMarine forum.
- **Each device has its own identity**: the master gives it a name
  ("Helm tablet"), and the MAC address is shown as a hint when it is on the
  boat's Wi-Fi. The authorisation belongs to the device, so it stays when
  someone locks and unlocks the PIN, or another person uses the same tablet.
- **History of every order** (Users, master only): time, user, device,
  where the boat was, heading, speed and the pilot's state, refused orders
  included. Filter by day and user, download as CSV or as GPX to see the
  orders on a chart. Kept 90 days. It never holds a PIN, a password or a
  device's full id. Orders from KIP or Freeboard-SK show as "Signal K app".
- **Logbook: who controlled the pilot.** Every sample records the user
  and device that last gave the pilot an order, and the trip summary shows
  the share of pilot-on time for each. With PIN control on, past
  trips are for the master only; anybody else sees the trip in progress.
  Deleting, renaming or discarding a trip is also the master's, and
  renaming a trip now needs a PIN (it did not).
- **The visor reloads itself after every update**, with a fresh address so
  a phone cannot serve the cached page, and never in the middle of a tack.
- **Wind tack after a cancel**: the visor assumed the pilot went back to
  its wind mode, but pypilot stays in compass when somebody else touched
  the pilot meanwhile; the visor now shows the mode the pilot really has. A
  tack the pilot refuses for a reason that waiting will not fix is no longer
  retried ten times: the visor says why straight away.
- **Info no longer links to pypilot's own web page**: it steers with no PIN
  at all. The link stays in Technical, which is for admin users.

## 3.22.0 — 2026-12-02 — A Helm user only steers; long compass turns on the side asked for

Rev848-855 on top of 3.21.0.

- **User levels Master, Admin and Helm.** A Helm user only steers: Tune,
  Diagnostics & advice and Smart pilot are for Admin users and the master,
  greyed with a padlock in the visor and refused by the server as well.
  A Helm user can still pick a profile from the mode window, set up the
  alarms and silence them.
- **The welcome after the PIN says the level**: "As a Helm user, you can:"
  with steer, technical area and create and change users, each ticked or
  crossed.
- **Long compass turns go the way you asked** (sea trial on 2 December): a
  tack of 100° plus +10 taps up to 180° sent the final course in one go, and
  pypilot, taking the short way, turned the boat to the other side. From
  150° on, the visor now walks the boat round in steps on the side asked for
  and only sends the final course once it is clearly on that side. Checked
  in a simulation with the visor's own code: 120 turns from 150° to 260°,
  both sides, with compass noise, none the wrong way.
- **No false "off the set course" in NAV and GPS**: there pypilot steers by
  the GPS track, so the compass sits a few degrees off with current or
  leeway while the boat follows the route exactly. The heading-error alarms
  stay quiet in those modes.
- **Sensor helpers** (leeway, fail-safe boat speed) move from Smart pilot
  to the Technical card Tack, servo and wind.

## 3.21.0 — 2026-12-02 — User levels, alarms in plain words

Rev834-847 on top of 3.20.0.

- **Two levels of boat user:** each user is *steer only* or *admin*
  (steer and the Technical group). The master picks it from a list when
  adding the user and can change it later; users are always managed by the
  master.
- **A welcome after the PIN:** "Welcome, Ana", with what the PIN opens
  ticked or crossed (steer, technical area), drawn like the start-up check.
- **Adding a user:** the button sits under the connected screens; the PIN
  window names the user; a name or PIN already taken says whose it is and
  asks again instead of only showing an error.
- **One user per screen:** a PIN typed on a screen that already holds a
  session replaces it; the old one no longer stays listed as connected.
- **The PIN window always comes back:** two PIN windows at once (AP and
  the Signal K approval) left the first one pending, and AP stopped asking
  for the PIN until the page was reloaded.
- **A PIN on a screen Signal K has not approved yet** approves it too, and
  the plugin's "PIN required" no longer makes the visor drop its Signal K
  token and ask for access again.
- **Alarms in plain words:** every alarm message rewritten in English,
  Spanish, German and French ("The boat is sailing 7° off to port of the
  set course"). Two alarms that came out in English in every language
  (servo current near its limit, rudder nearly hard over) are translated,
  and so are the side and the sensor names.
- **The voice says numbers as words:** whole degrees, the decimal comma
  where the language uses it, and units in words ("twelve point six
  volts"), instead of reading the digits one by one. In Spanish, AIS is
  said as a word.
- **An ACK on any visor closes the alarm on every visor**, not only on
  the one where it was pressed.
- **Tack buttons stay as they are** during a tack started from pypilot's
  own web page or its remote: no more orange buttons with a big cross.
- **Default profile of a mode** (long press on the mode): the list opens
  inside the mode window, in sight on phones and in landscape, and the tap
  a phone sends on release can no longer pick a profile by itself.
- **Tune on a phone:** the gain name and its slider each get their own
  line when they do not fit; the Pilot and Profile boxes have the same
  width.
- The dialogs' default Cancel and Yes follow the visor language.

## 3.20.0 — 2026-12-01 — The boat's PIN, safer manoeuvres

Rev809-833 on top of 3.19.0.

- **Safer manoeuvres** (sea trial on 28 November, then a safety review):
  - tacks, gybes and the NAV / route exits plan only from a fresh heading
    (under 3 s old). A heading frozen for hours once sent a port gybe from
    61° true wind towards 217°;
  - every value that decides or moves the helm is checked for age, and a
    missing or old value is refused, never guessed: engage, mode changes
    (the new mode is anchored on the heading measured now), target
    changes, tacks and the head-to-wind / downwind manoeuvres;
  - choosing a profile never creates one: AUTO WIND, the wind-band
    profile, the gust profile and the Tune list only select a profile
    pypilot already has;
  - **AUTO WIND** with the pilot engaged picks its side from your target,
    as a true wind angle, not from where the bow happens to point.
- **The boat's PIN, shared with AnchorWatch Pro:** one PIN list for the
  boat, used by both plugins: a master PIN and guest PINs (optional expiry
  and notes). Each app keeps its own switch and its own sessions. Five
  wrong PINs block entry for five minutes; the master's PIN is never
  stored in plain text nor shown.
- **Only authorised people steer:** with *PIN control* on, every order to
  the pilot and every change needs a boat PIN, taking the pilot off too.
  Silencing an alarm never needs one. The Technical group needs the master
  PIN. KIP, Freeboard-SK and other apps can steer then only with Signal K
  security on and their device approved with write access.
- **A new screen approves itself with the PIN:** the first time a tablet
  opens the visor it offers *Enter the boat PIN* (read/write in Signal K)
  or *Carry on as a guest* (read-only), so nobody has to go to the Signal
  K admin. The admin route is still there, folded away.
- **Users card** (Setup → Technical): who is connected now, with a button
  to close a guest's session, then the registered users.
- **Setup tidied up:** the cards are numbered and in a logical order,
  every status box is the same height, and a ▼ strip shows there are more
  cards below. The Chart tab and the tack, servo and wind sliders moved to
  Technical cards; Tune keeps the pilot, the profile and the gains.
- **Phones:** the long press on AP (on the controls and on the rose) opens
  the mode and profile window again. The phone's own long press cancelled
  it, and the tap it sends on release closed the window straight away.
- The four Info buttons share one size.

## 3.19.0 — 2026-11-28 — Clearer backups you can stop, orders to pypilot's own device

Rev779-808 on top of 3.18.2.

- **Backups you can follow and stop** (from Michael's feedback on the
  OpenMarine forum, and tests on board):
  - the "backup in progress" banner no longer covers the backup window's
    progress bar;
  - the folder step shows each disk as a bar: used, what the card copy
    takes (about 1.2 GB) and what stays free. "90 GB" was easy to read as
    the size of the copy;
  - you can close the backup window: the copy carries on and the Backups
    page shows it with a bar, the MB copied and the time left. The Start
    button reads "Backup in progress · 35 % — show" and reopens it; it no
    longer tries to start a second copy and fail;
  - **Stop the backup**, in the window or on the page, with one plain
    yes/no question: the card copy is dropped and pypilot comes back in
    about a minute.
- **pypilot always comes back after a card copy:** stopping a copy in its
  first seconds, while pypilot was being stopped, could leave pypilot down
  until the 30-minute safety net. Every way out now restarts it, and if
  pypilot is not back 90 s after a copy, Signal K restarts it as well.
- **Orders go to pypilot's own device:** with several autopilot providers
  in Signal K, every order now goes to this plugin's `pypilot-newui`
  device first, and to the default device only if that one is missing.
- **Groundwork for a second package:** the same code can now run as a
  visor for other autopilots through the Signal K Autopilot API (not
  published yet). In PyPilot New-UI none of it is active.

## 3.18.2 — 2026-11-25 — Screenshots renewed, one block at a time fixes

Rev776-778 on top of 3.18.1.

- **All screenshots renewed** for the README and the App Store, in English
  and with the current visor: rose and controls, one block at a time, a
  profile for each mode, the mode window, calibration with the live
  reading, the logbook with its real tacks and gybes, tide, Tune, profile
  manager, visor settings, Freeboard-SK and AnchorWatch Pro in the rose.
- **One block at a time:** with the bottom panel as a chart or Freeboard,
  the controls now fill the whole height (the panel kept its portrait
  height and left a gap), and the dots have their own strip under the
  block instead of sitting on the chart.
- **Visor settings:** the Layout text explained an older behaviour of the
  rose's AP button; it now says what it does (short press engages, long
  press opens the mode and profile window).

## 3.18.1 — 2026-11-25 — Ready for pypilot's next version, new screenshots

Rev774-775 on top of 3.18.0.

- **Ready for pypilot's next version** (announced by Sean on the forum):
  each pypilot pilot will remember its last mode, so applying a mode's
  profile could move the boat to another mode. After applying it the
  plugin checks the mode, puts the chosen one back once if pypilot changed
  it (the pilot then remembers it), and warns instead of insisting if it
  still does not stay. With pypilot 0.71 nothing changes.
- **One block at a time:** the controls now fill the whole height (in
  portrait the button rows kept their own height and left gaps), and a long
  mode name such as "APPARENT WIND" fits inside the rose's AP button.
- **New screenshots** in the README and the App Store: one block at a time
  (rose and controls), a profile for each mode, calibration with the live
  reading, and the rose.

## 3.18.0 — 2026-11-25 — One block at a time, a profile for each mode, real tacks

Rev756-773 on top of 3.17.0, from the forum (Kalle, Michael) and the boat.

- **Layout: one block at a time** (visor settings > Screen and sound >
  Layout, per device). The rose or the controls take the whole Control tab;
  swipe or tap the dots at the bottom to change. On the rose, a button
  centred on the boat shows AP (red when engaged) and the mode.
  **Automatic** (the default) uses this layout in a small, squarish window,
  such as a screen shared with a chart app, and shows both otherwise. On
  the controls a swipe starts outside the buttons, so it can never press AP.
- **AP button: short and long press**, on the controls and on the rose. A
  short press engages or disengages the autopilot when the finger is
  lifted; a long press opens the mode and profile window instead.
- **A profile for each mode.** In the mode window, a long press on a mode
  (compass, GPS, wind, true wind, NAV) picks its default profile, shown
  under the mode's name. Choosing a mode applies the profile last picked by
  hand in that mode during this outing, or else its default; a new outing
  starts again from the defaults. The mode button shows three lines: the
  mode, "DEF" (the mode's default) or "AUTO" (picked by the plugin: Smart
  Pilot by wind, AUTO WIND), and the profile. Not for AUTO WIND, head to
  wind or downwind (they set their own) nor while Smart Pilot's auto
  profile by wind is on. Mode changes from the remote, KIP or Freeboard
  leave the profile alone.
- **Number size per corner.** Each tap on a corner makes its number 4 px
  bigger, three steps, then back to the original; the heading box at the
  top of the rose works the same way. Saved per corner and per orientation
  on each device. The combined Wind corner keeps its tap for apparent /
  true (on phones that tap acted twice and seemed to do nothing; fixed).
- **Logbook: only real tacks and gybes count.** A small course change, or
  the wind vane swinging in light air, was counted as a tack (the map's
  markers even used a 2.8° threshold: 84 "tacks" on a calm day with none).
  Now a tack or gybe counts only when the true wind changes side and stays
  there for 45 s, the boat turns 50° or more (mean heading before and
  after) and it is moving at over 1 kn. Wind ahead of the beam before the
  turn makes it a tack, abaft a gybe; they are counted apart. The count,
  the map markers and the live trip use this one rule, and older trips are
  counted again the first time they are opened.
- **Calibration buttons say what happened.** Level (boat is flat) showed
  nothing, so it looked dead. Now it says "Levelling…", the bar follows
  pypilot's countdown and it ends with "Levelled ✔"; if it could not be
  sent it says why (no Signal K write access for this screen, pypilot not
  connected, writes switched off). The rudder buttons and fields do the
  same. Calibration also shows the heel, pitch and heading read now.

## 3.17.0 — 2026-11-23 — Backup assistant, light-wind alarm, clearer chart

Rev734-754 on top of 3.16.3 (whose virtual-tack safety fix is included).

### From the 23/11 sea trial and the forum (Rev748-754)

- **Wind too light for wind mode** (new alarm, off by default). In 1-4 kn
  of wind the wind direction means nothing: the pilot chases it, saturates
  the rudder and can end up across the wind. With the AP in a wind mode and
  the wind it steers by (apparent or true) under the threshold for 30 s,
  it warns. In its row of Setup > Alarms you choose the threshold (2-6 kn,
  4 by default) and **Warn only** or **Switch to compass**. Switch to
  compass keeps the current compass heading and says so ("switched to
  compass at 123°"). It never goes back to wind mode on its own.
- **No more false heading-deviation alarms after a big course change.**
  After several ±10, a +90 or a new route leg, the 1-minute error still
  held the turn, and the alarm went off with the boat already on course.
  While the boat closes the gap at a normal rate it waits; a boat that does
  not turn still raises it.
- **Panel chart:**
  - tap "-10m" to choose 2 min, 10 min, 30 min or **2 h**;
  - the legend shows the value now and, in brackets, the average over the
    window (it showed only the average, which lags minutes behind a change
    of wind);
  - fine lines at each unit between the scale numbers, to read a value by
    eye, with a short mark at the scale; each number sits on its own,
    longer mark; the curves stop short of the scale; a speed scale spans at
    least 1 kn, so its numbers never repeat.
- **A fifth selector in the visor settings:** what the box under the rose
  shows (bottom centre), next to the four corners.
- **Frozen values in the chart and its averages.** A Signal K path that
  stopped publishing (an old true wind speed, for example) kept its last
  value for ever. Values older than 15 s now count as missing.
- **Bigger numbers** (Carlos, and Kalle on the OpenMarine forum): the rose
  corners, the heading and its error, and the multifunction panel are 3 px
  larger. The corners take their size from the rose itself, so they look
  the same in portrait and landscape; the second line is always 80 % of
  the first, the unit after a number about half its size and the degree
  sign small and raised. The rose keeps its size.
- **Depth no longer jumps between below keel and below transducer** (Kalle).
  Below keel is used, then below transducer, then below surface, a lower
  one only while the higher one is missing. A corner can also show one of
  them in particular (DBK, DBT, DBS), once it has arrived.
- **Clearer English** in the backup and update assistant.
- **Update your TinyPilot:** it first says it is checking the newest
  version, and the address it checks; if that page does not answer it asks
  for the new address. With the newest version already prepared it says so,
  also for images prepared before this version. Its title is now "Update
  your TinyPilot".

### Important: TinyPilot SD images made before this version

- **Do not rely on a TinyPilot SD card image made with an earlier
  version.** The card was read while pypilot kept writing to it every few
  minutes, so the image can come out damaged inside. One made on 2026-11-09
  did: its file system does not open cleanly.
- **What to do:** make a new one with this version, which stops pypilot
  during the copy. Keep the old one only until the new one is made.
- **Settings copies are fine.** The daily `.json` files read the files one
  by one, so their profiles and calibration are valid. Some missed a file
  (see Fixed below), so make a fresh one too.

### Added
- **Reviewed with GPT and Gemini** (Rev745):
  - **Passwords and keys:** a backup asks whether to keep them (wifi,
    TinyPilot password, SSH keys). The automatic daily copy follows the last
    choice and, by default, carries none; the wifi key is blanked.
  - **Signal K administrator:** downloading backups or images, preparing an
    image, stopping pypilot for a card copy, restoring and deleting all need
    one when Signal K's security is on, whatever the plugin's own PIN says.
  - **Before stopping pypilot,** the card copy checks on the server that
    writes are allowed, nothing else heavy is running and the boat is not
    moving. The copy only starts once runit confirms pypilot is down.
  - **The safety net** that restarts pypilot is ended with the copy, so it
    can no longer wake up in the middle of a later one.
  - **The "backup in progress" notice** is cleared only when pypilot
    answers again and new IMU headings arrive. If they do not within 3
    minutes, a clear "the autopilot did not come back" warning takes its
    place.
  - **Cancelling a preparation** also stops between steps.
  - **On start,** half-done files from an interrupted preparation are
    deleted.
  - **debugfs errors** are caught even when it exits 0.
  - **The Signal K packages** are only added when their dependencies are in
    the image.
  - **The accelerometer calibration** is never left locked on the new card.
  - **A check file** must match the size of its image.
  - **The update** lets you pick the version from the list on the image
    page; the newest is recommended. It is marked **EXPERIMENTAL: handle it
    with care**.
  - **Its question** is now: same TinyPilot, without having changed the
    motor or moved the IMU?
- **Safer and clearer** (Rev744):
  - **Deletions:** every deletion in the visor (backups, black box, display
    presets, sessions) highlights and focuses "No".
  - **Preparing a new card:**
    - "Keep going in the background" and "Cancel the preparation" are
      under the bar, and the X asks the same;
    - cancelling really stops it, the download included, and deletes what
      was half done.
  - **Using a prepared image:** it says whether that image is still made
    from the newest one on the image page, or that a newer one is out.
  - **Image page moved:** when the page with the official images does not
    answer, the assistant asks whether the address has changed, checks the
    new one and keeps it.
  - **Small fixes:**
    - the card images list showed nothing;
    - notes are in italics in the windows too;
    - Back on the download window.
- **Backup in progress, said once for the whole boat** (Rev742). While
  the card copy stops pypilot on purpose:
  - one visual notification goes out on Signal K, with no sound: "Backup in
    progress: the autopilot is not available right now. It comes back as
    soon as the backup ends";
  - the visor shows it in information colours instead of the red "not
    reachable" box;
  - the alarm engine holds still.

  It expires by itself, so a copy that hangs never hides a real problem for
  long. signalk-mareas-ihm (Rev929) holds its IMU-stale warning while it
  lasts.
- **Every backup says its state, and can carry a note** (Rev743):
  - card images: checked, damaged or not checked, with Check now;
  - update images: checked when prepared;
  - settings copies: complete, incomplete (no wifi) or visor settings only.

  "Note" saves a text next to the backup file, so it travels with it. A
  backup of the installation offers a note when it ends.
- **No card copy yet?** The list recommends making one now and keeping it
  off the Raspberry Pi as well, with the button to do it.
- **Restore** shows the same groups and words as the list: name, date,
  state and note. A damaged backup cannot be picked. A clear confirmation
  says what will come back.
- **Picking up a prepared image** names it in full and asks "Use this
  image" or "Prepare a new one".
- **Back is always bottom-left** and the action always bottom-right.
- **Managing backups** (Rev741):
  - **Back** in every window, except while it works.
  - **Still on the old card?** When the TinyPilot comes back on the old
    card, it asks whether the card was changed, and offers to wait again or
    write the card again.
  - **Available backups** are in three groups: card images, system update
    images and settings copies (the settings copies scroll inside their
    box). Each one can be deleted, and an older card image has **Check
    now**.
  - **Backup folder:** click it to choose another folder; it becomes the
    default.
- **One Backup button** (Rev739):
  - **Make a backup** then offers your whole installation as it is now, or
    an update to a newer TinyPilot. It asks where to save it: the backup
    folder, another folder or a USB stick.
  - **Restore an earlier backup** asks where it is, lists the available
    ones and restores either:
    - a settings copy, through pypilot;
    - a whole card, by writing it to a card, like an update.
  - Below the button: the backup folder, and the available backups folded.
  - Every window has a quiet way out.
  - The update picks up where it was left: a preparation still running, or
    a card already prepared.
  - It says when the TinyPilot is still on the old card.
  - It warns at the start to do it in port, and that the autopilot keeps
    working while the new card is prepared.
- **Backups, made simple** (Rev738). Setup > Backups has two big buttons.
  Each one opens windows one after another, like setting up a phone: one
  question or one button each, no buttons while it works, and nothing
  technical on screen (the checks run inside and show only ✔).
  - **Back up my installation as it is now:** one button saves the
    settings and copies and checks the card.
  - **Back up and update the TinyPilot system:**
    1. your settings are saved;
    2. one question: is it for this same TinyPilot?
    3. the new card is prepared;
    4. download;
    5. four short "Done" steps to write and swap the card, then it waits by
       itself for the TinyPilot to come back with the new version;
    6. four yes/no checks in port.

    Any "no" tells you to put the old card back. The prepared image is
    deleted at the end, or after 7 days.
  - Saved copies, card images and restore are folded under "Saved copies".
- **Two clear choices in Setup > Settings backup** (Rev737):
  - **Back up my installation as it is now** saves the settings and an
    image of the TinyPilot's card.
  - **Back up and update the TinyPilot system** opens the image assistant
    below.
- **Card images are checked when they are made** (compressed file and the
  file system inside). The list marks each one checked or DAMAGED.
- **Clearer names.** Card images and prepared images are now called
  `tinypilot-v<pypilot version>-<boat>-<date>-<time>-backup.img.gz`, so
  they never mix with the official images.
- **New TinyPilot image, already set up** (Setup > Settings backup). An
  assistant that moves the TinyPilot to a newer image without losing
  anything, and without touching its card:
  1. a fresh settings copy;
  2. the new image from pypilot.org, or one on a USB stick;
  3. what to bring over;
  4. this Raspberry Pi prepares the image;
  5. you write it to a SECOND card with Raspberry Pi Imager;
  6. change the card;
  7. checks in port.

  Rev737 made it five steps with one button each:
  1. the copy;
  2. **Prepare my image**, a single button that downloads the image,
     checks it, reads it, puts the settings in and checks the result again
     (e2fsck inside, gzip -t, SHA-256 read back and compared);
  3. download;
  4. write and change the card;
  5. checks in port.

  The only question asked is about the IMU. The file-by-file details are
  folded away.

  It brings over your wifi, profiles, remote and screen, motor and rudder,
  NMEA and wind, and optionally the IMU calibration. It also keeps the
  TinyPilot's password and SSH keys, and adds the Signal K packages some
  images miss.

  Each file is checked in the copy and in the new image, and merged only when
  its format matches. Anything else is skipped and the list says why.
  Whatever the image carried from the boat it was made on is reset to
  pypilot's defaults, never kept. The old card stays as the way back. Based
  on Jean-Marc Douroux's manual procedure (Navitop).
- **The TinyPilot's SSH host key is remembered.** A change is shown, and
  you can accept it after a new card.

### Changed
- **Wider settings copy:**
  - it now also keeps the boat wifi (`networking.txt`), the display driver,
    the TinyPilot's password hash and its SSH host keys;
  - it is read without a terminal, so nothing typed can end up in the copy.
- **TinyPilot SD image:** made with pypilot, its remote and its screen
  stopped for those minutes. Everything starts again at the end, also if the
  connection drops.

### Fixed
- **Settings copy lost a file.** A file without a final newline (such as
  `gpsd_baud_hint`) made the next file in the copy disappear.

## 3.16.3 — 2026-11-23 — Safety: virtual tack from wind mode

Rev746-747 on top of 3.16.2, from a sea trial.

### Fixed
- **A virtual tack started from a wind mode could turn the boat the wrong
  way.** The tack took its starting heading from pypilot's `ap.heading`, but
  in wind modes pypilot reports the wind angle there, not the boat's heading.
  A starboard tack at about 45° apparent wind could send the bow to port.
  This affected every version since 3.7.0. The tack now reads the compass
  heading first (`imu.heading_lowpass`, then `imu.heading`), and uses
  `ap.heading` only in compass mode.
- The same fix applies to the ±1° / ±10° buttons from NAV mode and to the
  safe exit from a route (in NAV, `ap.heading` is the course over ground).
- New regression test that replays the sea-trial case in the simulator.

## 3.16.2 — 2026-11-21 — TinyPilot 0.71: Fix it now

Rev731-733 on top of 3.16.1, from the OpenMarine forum (Michael's find).

### Added
- **TinyPilot 0.71 hint.** The July 2026 TinyPilot image (pypilot 0.71)
  lacks two Python packages pypilot needs for Signal K, so pypilot never asks
  for access. When the Autopilot check sees pypilot 0.71 and no access
  request, it says so and links a step-by-step fix in the README (Michael's
  fix from the OpenMarine forum). It goes away with the next image.
- **Fix it now** next to that hint (Rev732). Over the saved SSH session it
  loads the packages the image already has on the SD card but never loads,
  adds them to `onboot.lst` so they load at every boot, checks that Python
  imports them and restarts pypilot. No internet needed. It asks first,
  like the restart buttons, since pypilot restarts. Without the SSH password
  saved yet, it takes you to the SSH fields (Rev733).
- Links in the Autopilot check hints can be clicked.

## 3.16.1 — 2026-11-18 — Capture diagnostic, Signal K access explained, NAV in KIP

Rev727-730 on top of 3.16.0, from the OpenMarine forum (posts #17 and #18).

### Added
- **Capture diagnostic**, in Setup > Autopilot check and next to Feedback in
  Info. It builds one JSON with what is needed to find a problem:
  - versions;
  - the autopilot check;
  - pypilot's access to Signal K (its devices and pending requests, the
    TinyPilot address and what it resolves to);
  - which sources send the heading and attitude;
  - the settings and the last decisions of the access approval and the
    heading fallback.

  It is shown for review, then copied, downloaded or taken to a new GitHub
  issue. Removed from it: position, vessel name and MMSI, passwords, PIN and
  tokens; public addresses are masked. Local network addresses stay, since
  they show why pypilot's access fails.
- A NAV switch in the KIP mode group (`electrical.switches.pypilot.mode.nav`).
  Engaging with a route active already goes to NAV, but no mode lit up in KIP
  while in NAV. Without an active route the switch is refused with "NAV needs
  an active route".
- The pypilot version next to the plugin version in Info.

### Changed
- When pypilot's heading or attitude does not reach Signal K, the autopilot
  check now says what is actually wrong, from what the server holds, instead
  of a generic "pypilot needs read/write access":
  - pypilot asked from another address than the TinyPilot's (both shown);
  - its device is read only (being fixed);
  - it has not asked for access;
  - automatic approval is off;
  - the plugin cannot manage Signal K's security;
  - or it has read/write and still does not send it (capture a diagnostic).
- pypilot's device is set to read/write within a minute (it was ten).
  Signal K re-reads a connection's permission every minute, so pypilot then
  writes without being restarted.

### Fixed
- A browser whose access was removed in Signal K, or reloaded while its
  request was pending, no longer stays without access in silence. Signal K
  refuses a new request while one with the same browser id is pending; the
  viewer gave up without a word. It now asks again under a new id, which it
  can follow until approved.

## 3.16.0 — 2026-11-16 — Heel bar on the chart, numeric KIP switches, no double tacks

Rev713-726 on top of 3.15.8.

### Added
- With the chart in the multifunction panel, a heel bar runs along the
  bottom of the chart (from the left time label to the "NOW" label, under
  the 0 line), live with every heel reading: it grows from the centre, red
  to port and green to starboard (+-30 deg), the heel in heavy white digits
  right after its end, from the bottom edge up to the 0 line.

### Changed
- The automatic full screen on the first tap is now for phones and tablets
  only. On a computer with mouse and keyboard the visor goes full screen
  only with the ⛶ button (or F11). Leaving full screen in any way (Esc, F11,
  the button) turns the automatic full screen off in that browser until the
  button is used again; going to the background (home screen, other tab)
  does not.
- All KIP switches under `electrical.switches.pypilot.*` (AP, course changes,
  tacks, modes, profiles) are numeric `1` / `0` again, as they were for KIP
  originally. In KIP's Switch Panel a numeric control sends each tap once; a
  boolean control sent taps twice or not at all. Pick them with the numeric
  path type. PUT still takes `1` / `0` and `true` / `false`.

### Fixed
- The knots band of the chart no longer drops to -10 when the VMG
  jitters a few hundredths below zero at rest; it starts at 0 unless the VMG
  is really negative (more than half a knot).
- A tack sent twice no longer turns the boat twice. KIP's Switch Panel sent
  each tap twice, 120-130 ms apart, and in compass mode each one tacked
  (100° + 100°). A second tack within 3 s of the previous one is refused,
  from any app, and logged. The KIP switches (`electrical.switches.pypilot.*`)
  also ignore the same tap repeated within 250 ms.

## 3.15.8 — 2026-11-16 — Disengage always possible, AP state kept when the link drops

Rev710-712 on top of 3.15.7, from feedback on the OpenMarine forum.

### Fixed
- The spoken "pypilot disconnected for …" uses round steps (5 s under half a
  minute, 30 s up to 5 minutes, whole minutes after), not "1 minute and 13
  seconds".
- Losing the link to pypilot no longer shows the autopilot as disengaged.
  The TinyPilot keeps steering on its own, but the visor, KIP and Signal K
  showed "AP off", and the visor greyed the AP button so it could not be
  taken off. The last known state is kept (state "off-line"), and while
  the link is down the AP button stays usable to disengage only. It never
  engages, the other controls stay greyed, and nothing is queued for when
  the link comes back.
- Disengaging from the visor is always sent. While the visor thought pypilot
  or the Signal K connection was down, it sent no order at all, disengage
  included, and only flashed the button red. If the disengage does not get
  through, the visor now says so aloud and on screen: use the pilot's own
  button or remote, or cut its power.
- Tacking from the visor with pypilot not answering showed nothing (the
  message it called did not exist); it now says the order was not sent.
- Warnings written in Spanish on the server ("pypilot disconnected",
  "pypilot asks for Signal K access", extreme heel, extreme pitch) are now in
  English, as they reach Signal K and KIP as they are, and the visor
  translates them (EN/ES/DE/FR), with the disconnection time in words.
- `electrical.switches.pypilot.ap.state` is always `true` / `false`. It was
  `1` / `0` right after an engage or disengage and boolean otherwise, so KIP
  listed it as numeric or boolean depending on the moment. A PUT still takes
  `1` / `0`.

### Changed
- "pypilot disconnected" only warns if the pilot was engaged when the
  connection dropped or in the 5 minutes before. With the TinyPilot switched
  off it was constant noise.

### Docs
- README: the real names of the KIP switches (`nudge.plus10/plus1/minus1/minus10`),
  how to use them in KIP's Switch Panel, and `actions.tackInt` (1 port,
  2 starboard, 0 cancel) is not for an on/off toggle.

## 3.15.7 — 2026-11-13 — Engage from Freeboard / KIP locks the current heading

Rev709 on top of 3.15.6.

### Fixed
- Engaging through the Signal K autopilot API (Freeboard, KIP) with 'absorb
  provider' on now locks the current heading first (the wind angle in wind
  modes), as pypilot's own web page does. pypilot keeps its old heading
  command while in standby, so after hand-steering onto a new course the
  pilot turned back to the course it held before the last disengage. A
  target sent just before the engage is kept. The visor's AP button already
  did this.

### Added
- Signal K log lines for every step of an engage through the autopilot API
  (NAV or current mode, anchored heading, result). The failure of the
  delayed NAV engage used to be silent.
- README: how absorb mode differs from pypilot-autopilot-provider (manual
  steering from KIP needs `allowDirectServo`; engage locks the heading).

## 3.15.6 — 2026-11-12 — Other setups: pypilot under systemd or on the Signal K machine

Rev707-708 on top of 3.15.5.

Setups other than a TinyPilot with its own provider.

### Fixed
- "RESTART pypilot" and the pypilot_web restart now work when pypilot runs
  under systemd (OpenPlotter, Raspberry Pi OS). Before, they used the
  TinyPilot's runit commands, which do not exist there, and still reported
  "restarted". Now only running services are restarted, and the visor says
  so when nothing was restarted.
- With pypilot on the Signal K machine itself, "reboot Pi" and the SD card
  copy are no longer offered: they would act on the Signal K server. The SSH
  hint and the default user (pi instead of tc) follow.
- Autopilot Check:
  - no GPS is a caveat in compass or wind mode, not "do not engage"; it stays
    critical in gps and nav mode;
  - a compass that only publishes true heading counts as heading;
  - warns when pypilot-autopilot-provider is also active next to 'absorb
    provider', or when another autopilot is Signal K's default (KIP and other
    apps would steer that one).

## 3.15.5 — 2026-11-12 — Autopilot Check sees an external provider

Rev706 on top of 3.15.4.

### Fixed
- Autopilot Check: "No autopilot registered" when another plugin, usually
  pypilot-autopilot-provider, holds the Signal K autopilot and 'absorb
  provider' is off. The check now reads the autopilots registered on the
  server and passes with the external provider's name (#7).

## 3.15.4 — 2026-11-11 — Visor settings reorganised, "too many connections" notice

Rev701-705 on top of 3.15.3.

### Changed
- Visor settings: clearer section names - Rose corners, Arrows on the rose,
  Multifunction panel, Collision alarm (AIS), Screen and sound (was "Sounds
  and charts"), Saved displays. In Screen and sound, the screen cards come
  first (start-up screen, tab bar, chart in the background) and the tap
  sound last.
- Inside Multifunction panel, the bar is "Bar (heel or rudder)" (was
  "Bottom bar (indicator)").
- Info tab instructions (EN / ES) describe the visor settings by their
  sections and where each long-press goes (corner or panel: visor settings;
  boat: boat menu). They still described the old 4-card selector.
- README title is "PyPilot New-UI" (no more "for Signal K"), and the rose
  feature lists the visor settings sections.
- README screenshot of the visor settings shows the new sections.

### Added
- **"Too many connections" notice**: Signal K turns new WebSockets away
  (HTTP 429) once one device holds too many (30 by default - every tab and
  app on that device counts). The browser only sees a socket that never
  opens, and the banner said "intermittent network" while everything else
  worked. After three refused opens in a row with the HTTP ping answering,
  the banner says Signal K is refusing the live connection and suggests
  closing tabs or apps on that device. The banner now wraps instead of
  cutting long text.

### Fixed
- Heading fallback: when it steps back on a path nobody else publishes
  (rate of turn), it clears the value instead of leaving its last one
  frozen in Signal K. Tested on board by cutting pypilot off Signal K: on
  after 30 s, caveat in the check, off 3 s after pypilot reconnected, rate
  of turn null.

## 3.15.3 — 2026-11-11 — Heading fallback, more cases (#6)

Rev698-700 on top of 3.15.2.

### Changed
- **Heading fallback decided path by path**: heading, attitude and rate of
  turn each published only while no other source writes that path, so a
  boat with its own attitude sensor does not get a second one. Rate of turn
  only together with the heading: pypilot itself never sends it (its
  signalk.py does not watch imu.headingrate_lowpass), so nothing new is
  added while pypilot writes to Signal K.
- Once another source has been seen on a path, the fallback waits 30 s (not
  10 s) before coming back on: a slow or patchy source no longer makes it
  flap. At most 20 on/off log lines an hour.
- "pypilot has a heading" also counts imu.heading_lowpass, for a pypilot
  without ap.heading.

### Added
- Switch in Setup > pypilot connection: "Publish pypilot's heading when it
  does not" (on by default, admin PIN). /status shows
  headingFallbackEnabled and headingFallbackPaths.
- The Autopilot Check (and the start-up check) shows a caveat when the
  heading or attitude comes from the fallback: pypilot itself still cannot
  write to Signal K, so its other data does not arrive. Link to Security >
  Devices.

## 3.15.2 — 2026-11-11 — Heading when pypilot cannot write to Signal K (#6)

Rev694-697 on top of 3.15.1.

### Added
- **Heading fallback** (GitHub #6): when nobody writes the heading to
  Signal K for 10 s but pypilot has one (pypilot without read/write access,
  not finding the server, or with its Signal K output off), the plugin
  publishes navigation.headingMagnetic, navigation.attitude and
  navigation.rateOfTurn itself from pypilot's IMU - same data and units as
  pypilot's own output. It steps back as soon as another source writes the
  heading. /status shows headingFallback.

### Fixed
- Heading missing when pypilot runs on the Signal K machine itself (GitHub
  #6): pypilot's Signal K access request comes from 127.0.0.1 / ::1 or the
  machine's own address, not from the address set in Setup, so it was never
  approved automatically and Signal K got no heading or attitude. When the
  configured pypilot address is this machine, those addresses count too
  (still only devices that identify as pypilot).
- Autopilot check: when pypilot has a heading but Signal K does not, Heading
  and IMU attitude now say so - "pypilot has it, but Signal K is not
  receiving it" - and point to pypilot's Signal K access, instead of "No
  data / run the IMU calibration". pypilot's own heading is watched every
  10 s for this.
- The plugin icon was blank in the Signal K admin Webapps page and, without
  internet, in the App Store: `signalk.appIcon` is relative to the served
  folder (public/), so it is now `./icon-256.png` (was `./public/...`,
  which the server asked for as /signalk-pypilot-newui/public/icon-256.png -> 404).

## 3.15.1 — 2026-11-11 — New logo, forum link

Rev692-693 on top of 3.15.0. No change in behaviour.

### Changed
- New logo: rounded square with an outline (App Store icon, the visor's
  browser and home-screen icon, start-up screen, README header); corners
  transparent so it sits cleanly on dark backgrounds.
- README links to the PyPilot New-UI thread on the OpenMarine forum.

## 3.15.0 — 2026-11-11 — Prepared heading, larger and clearer text

Rev684-691 on top of 3.14.0 (forum feedback).

### Added
- **Prepared heading**: with the autopilot off, in compass or GPS mode, the
  +-1 / +-10 buttons add up from the heading at the first tap (at 290°,
  three times -10 = 260°). The target diamond blinks red, see-through, and
  TGT shows "260° -30"; pressing AP engages straight to that heading.
  The 12 o'clock box shows the difference (-30°) blinking red until AP.
  Cleared on engage, on a mode change or after 60 s without a tap.

### Changed
- Tune: every text white instead of grey (disabled controls stay greyed)
  and larger - gain names 16 px, explanations 14 px (were 11 px grey).
- Chart, Race, Setup, Info and the visor settings window (Control
  unchanged): every text about 2 px larger, text boxes 15 px. Secondary
  text keeps its grey so titles still stand out from their readings; only
  Tune is all white.
- Tab bar text 14 px in both orientations (was 13 / 12 px); 13 px on
  phones and 12 px below 380 px so the six tabs fit, and the strip under
  the full-screen button is kept free (INFO was partly under it).

### Fixed
- Setup, Technical: the PIN buttons, the "Ask for the PIN" switch and its
  note were squeezed into the group title row.

## 3.14.0 — 2026-11-10 — Start-up check, PIN for Tune and profiles, settings in the visor, new name and logo

Rev675-683 on top of 3.13.0.

### Added
- **Start-up screen**: the logo, then the autopilot check and a sensor
  quality summary, each in its green / amber / red box, over the visor
  (11 s, double tap closes, once per browser session on each screen).
  "All OK. Fair winds!" when everything is well. Anything wrong says what
  happens, what to do and has a button to the Setup card that fixes it;
  the screen then stays until closed. A screen Signal K has not approved
  yet says so (with a button to the Signal K admin) instead of "ready".
  Can be switched off per device (Settings, Sound and chart).
- **Admin PIN also for Tune and the profile manager**: unlocking Tune or a
  Tune group, changing the pilot type, and new / rename / import / delete /
  reorder profiles ask the PIN right there, once per screen session (the
  same one as the Technical group). Enforced by the server too. Choosing a
  profile, Doctor, Smart Pilot and the downwind automatic gains stay free.
- **"Ask for the PIN" switch** in Setup: off keeps the PIN but locks
  nothing, for a boat with only trusted crew. Switching it off asks the PIN.
- A locked action you reach some other way asks the PIN on the spot instead
  of sending you to Setup.

### Fixed
- Spoken alarms and messages are said in the visor's language with a voice
  of that language; before, the device's default voice read them all.
- Texts that stayed in English (or Spanish) whatever the visor language:
  the autopilot check (names, readings and what to do), sensor names, the
  Signal K access window, login errors, the "pypilot working" notice, race
  buttons and several error messages. Now in EN / ES / DE / FR.
- Changing the language in one tab relabels the other open tabs too, so a
  screen no longer mixes two languages.
- A visor left open across a plugin update reloads itself (autopilot off
  only, once per revision) so it never runs old code against the new
  plugin.
- The guided tour no longer gives up on a new screen whose Signal K
  approval takes more than 2 minutes.

### Changed
- **Plugin settings live in the visor.** The Signal K admin form now shows
  only the server-side switches: allow writes, allow direct servo, forget
  the admin PIN. The connection to pypilot, SSH, log capture, session
  recorder, pypilot's automatic Signal K access and everything else are set
  in the visor's Setup. Three options that only existed in the admin form
  moved there: approve pypilot's access automatically (Technical →
  pypilot connection), log capture interval (next to its switch) and the
  session recorder on/off (its own panel). Nothing configured before is
  lost: the values stay in the plugin's configuration.
- Renamed "PyPilot New-UI + SK Paths" to **PyPilot New-UI** in the Signal K
  admin and App Store.
- New PyPilot New-UI logo: App Store icon, the visor's browser and
  home-screen icon, README header.
- New App Store screenshots (rose, embedded chartplotter, tide, tune, trip
  detail, tack history) and two more: profile manager and visor settings.
- README brought up to date with 3.12-3.13: 49 functions, a new
  "Looking after the installation" section (admin PIN and Setup groups,
  pypilot advanced settings, daily backup and restore, TinyPilot SD image,
  TinyPilot clock, pypilot's Signal K access), Doctor profile naming, NAV
  waypoint rule, trip and black-box controls, read/write access and the
  Signal K-admin-only SSH console, new HTTP endpoints.

## 3.13.0 — 2026-11-09 — Restore profiles, TinyPilot SD image, NAV waypoint rule

Rev668-674 on top of 3.12.4.

### Added
- **Restore from a settings backup**: "Restore" next to each copy brings
  back the gains of every profile listed in it, through pypilot itself
  (select the profile, write its values), with the autopilot off; the
  profile active before is selected again. Profiles deleted before the copy
  (pypilot keeps their sections: 51 of 63 on the test boat) are not brought
  back, profiles you have now are not deleted, and installation settings -
  IMU / compass calibration above all - are never restored by the plugin.
- **TinyPilot SD card image**: an exact image of the card's partitions
  (dd over SSH at the lowest priority, after sync; 1094 MiB in 11 min,
  ~690 MB gzipped on the test boat), written back to a card of 2 GB or more
  with Raspberry Pi Imager. Destination: the default folder, a USB stick
  under /media, a disk or share under /mnt, or a folder picked in a folder
  browser limited to those places. Free-space and progress bars; refused
  without enough space or with the autopilot engaged; the newest 3 kept.
- **NAV waypoint rule** (Smart Pilot, Routes): a waypoint counts as reached
  in the plotter's arrival circle or abeam (default, as before), or only
  abeam - no corner cut.

### Fixed
- Long dialogs (the restore list) scroll inside the dialog; title and
  buttons stay on screen.

## 3.12.4 — 2026-11-09 — No admin token, TinyPilot clock

Rev663-667 on top of 3.12.3.

### Changed
- The visor no longer needs a Signal K **admin** token. Every plugin route
  declares its access level (Signal K 2.31+): reads readonly, writes
  readwrite (the technical ones still behind the plugin's admin PIN), and
  only the free-form SSH command stays Signal K admin. On Signal K 2.31+
  the visor asks for read/write access; on older servers it still asks for
  admin, as they keep every plugin route admin-only.
- The visor saves its own settings (connection, SSH, nudge steps, absorb
  provider, essentials-only) through the plugin, which merges only those
  keys into the full configuration.

### Fixed
- The "Publish only essentials" switch saved a configuration rebuilt from
  about ten fields and wiped every other option (SSH password, alarms,
  logbook, AUTOWIND...). It now saves only that option.
- The free-form SSH command explains that it needs a Signal K admin login
  instead of showing a JSON parse error.

### Added
- TinyPilot clock: the TinyPilot has no clock of its own and ran about two
  years behind after every reboot. When pypilot (re)connects the plugin sets
  it from the Signal K server over SSH: once per TinyPilot boot, only when
  more than 5 minutes off, never with the autopilot engaged (a clock jump
  upsets the IMU filter).
- The newest settings backup is also kept inside `~/.signalk` (the plugin's
  data folder), so whole-server backups (signalk-backup, the Signal K
  admin's own backup) carry `pypilot.conf` with every profile.

## 3.12.3 — 2026-11-09 — Connect without a connection

Rev661-662 on top of 3.12.2.

### Fixed
- "Apply & reconnect" (Setup, Connection) and the "absorb provider" switch
  were greyed out while the plugin had no connection to pypilot - the
  safety lock for steering controls also caught them, exactly when a
  first-time setup needs them. They only save the plugin's own connection
  settings and now work with no connection.

### Added
- Visor settings, Sound and chart: "Tab bar always visible". In Control the
  tab bar no longer hides itself after 5 s. Saved per device.

## 3.12.2 — 2026-11-08 — pypilot keeps its Signal K access

Rev658-660 on top of 3.12.1.

### Fixed
- pypilot asks Signal K for access again after every Signal K restart, with
  a new device id and without naming a permission, so the Signal K admin
  offers "read only". Approved like that, pypilot reads wind and GPS but
  Signal K silently drops its heading, heel and pitch. The plugin now
  approves a request from the device "pypilot" coming from the TinyPilot
  address it is configured with, at once and read/write, and keeps only the
  newest pypilot device (read/write), removing the old ones. Nothing else is
  approved. Option "Approve pypilot's Signal K access automatically", on by
  default.
- An alarm added in a new version stayed off for anyone who had saved their
  list of enabled alarms before (the "pypilot asks for Signal K access"
  alarm never fired). New alarms now keep their default.

## 3.12.1 — 2026-11-07 — LAN scan on every network

Rev656-657 on top of 3.12.0.

### Fixed
- The LAN scan looked only at the subnet of the first network interface of
  the Signal K computer. On AvNav that is often its own Wi-Fi hotspot, so a
  TinyPilot on the boat network was never found. It now scans every IPv4
  interface (up to 4 subnets; containers, VPNs and link-local skipped).

### Added
- When the scan finds nothing it says which subnets and ports it tried, how
  to enter the address by hand (port 80 on TinyPilot, 8000 on a classic
  pypilot install), and offers "Report issue": a GitHub issue already filled
  in with the plugin version, subnets and ports.

### Changed
- Tests: trip pause/resume uses explicit times (it failed on fast CI runners).

## 3.12.0 — 2026-11-07 — AUTOWIND that acts, admin PIN, settings backup

Rev630 to Rev655 on top of 3.11.1. Self-audit in
`docs/_autoauditoria_pre_3.12.0_2026-11-07.md`.

### Fixed
- AUTOWIND did nothing in the 2026-11-05 sea trial: a manoeuvre flag left
  behind by a closed screen blocked it. The flag is now per manoeuvre, ends
  with it, and is cleared when pypilot is no longer doing it.
- AUTOWIND decides only on fresh wind data, retries a refused switch, starts
  on the wind angle the boat has now, and never rewrites a target the
  sailor changed. The mode button says why it is waiting.
- Aproado / Empopado across devices: every screen shows the one running and
  can end it; taking the AP off ends it; the mode button names it.
- Empopado's temporary gains are restored on the profile they belong to and
  never over a value the sailor set since.
- Choosing NAV with a big turn changes nothing until the sailor says yes.
- COG at rest no longer shows as "missing" in Sensor Quality.
- The config export no longer contains the TinyPilot's SSH password.

### Added
- Admin PIN (own, 4-8 digits) for the new Technical group of Setup (black
  box, calibration, connection, advanced settings, paths, emergency,
  backup). Checked by the server; 12 h unlock per screen; nothing locked
  until a PIN is set; reset from the plugin config in the Signal K admin.
- Setup in three groups: Sailing, Settings, Technical.
- Daily settings backup in `~/Backups-pypilot-newui/` on the Signal K
  Raspberry Pi (plugin, pypilot and every profile from the TinyPilot's
  pypilot.conf), last 30 kept, with a monthly reminder to download one.
- "pypilot advanced settings" card: everything pypilot's own web client
  shows, grouped, read only for the groups opened, changes behind "Allow
  changes".
- Logbook: pause / resume, stop, restart or delete the trip in progress.
- Black box: "Reviewed" per incident and "Mark all reviewed".
- Doctor asks the new profile's name ("<profile> - Doc 001") and can rename it.
- Alarm when pypilot's Signal K access request waits for approval (pypilot
  drops its token if Signal K answers 503 while restarting).

### Changed
- Captured TinyPilot logs: past days compressed, 30 days, 300 MB at most
  (692 MB → 8 MB on the test boat).
- Network and offline banners close with one tap.
- Texts say "your Raspberry Pi" instead of "the Pi 5".

## 3.11.1 — 2026-11-02 — Language review, App Store fixes

Rev629 on top of 3.11.0. Self-audit in
`docs/_autoauditoria_pre_3.11.1_2026-11-02.md`.

### Fixed
- Four tack messages ("Tack failed", "Pypilot not responding: tack
  cancelled") showed their raw key on screen; now defined in every language.
- German and French: "Save in active profile" showed a literal `{pilot}`.
- French strings from the first versions rewritten with accents and the
  same "vous" as the rest; older German strings with proper umlauts;
  about 60 Spanish words given their accents and questions their opening
  "¿".
- App Store: recommends `@signalk/collision-alerts` (the old package name
  showed as "Not installed").

### Changed
- Chart history saved every 30 min instead of 10 (plus on stop), to spare
  the SD card.
- Every release now gets GitHub release notes from this changelog, which is
  what the App Store's Changelog tab shows.

### Added
- Test that fails the build when a text is missing in a language, a key is
  duplicated, `{placeholders}` differ or the visor uses an undefined key.

## 3.11.0 — 2026-11-02 — Guided tour, complete German and French

Rolls up Rev620 → Rev628 on top of 3.10.0. Self-audit in
`docs/_autoauditoria_pre_3.11.0_2026-11-02.md`; tour design in
`docs/_tour_guiado_guion_2026-11-01.md`.

### Added
- **Guided tour** on first open (21 steps, spotlight + bubble): rose,
  corner data, mode and profile, nudge and tack buttons, multifunction
  panel (chart and Freeboard views really opened), Freeboard in the rose,
  AnchorWatch Pro tide and anchor windows, logbook, top menu, Tune, Setup,
  companion plugins and Info. Taps are shown in two parts: where and how
  many, then Next performs them. It never touches the pilot. When a
  companion plugin is missing the step shows a real screenshot (tap to
  enlarge) and an Install button. Replay from Info or the boat menu; seen
  once per device.
- **Info**: "Star us on GitHub" and Feedback buttons.

### Changed
- **German and French complete**: 908 texts that were still in English
  (settings, Doctor, alarms, sessions, logbook, AIS, manoeuvres, tour…)
  are now translated; every EN key exists in DE and FR.
- Info title without "+ SK Paths".

## 3.10.0 — 2026-11-01 — Harbour zones, anchor swing circle, tidier settings

Rolls up Rev602 → Rev619 on top of 3.9.0. Self-audit in
`docs/_autoauditoria_pre_3.10.0_2026-11-01.md`; settings layout in
`docs/_ajustes_pantalla_estructura_2026-11-01.md`.

### Added
- **Harbour zones.** Mark Signal K regions (drawn in Freeboard-SK with
  Draw Region) as harbour or mooring field from the visor settings. The
  mark is stored in the region itself (`feature.properties.zoneType`,
  proposed as a standard in SignalK/signalk-server#3271) so other apps can
  use it. Inside a harbour zone the AIS alarm switches to Harbour mode at
  once, for every device, instead of after 2 min stopped.
- **At anchor, the swing circle.** A slow or "stopped" AIS target inside
  our swing circle now gets through (a neighbour dragging toward us often
  keeps reporting 0 kn). Uses the standard anchor position and radius;
  stays quiet when signalk-mareas-ihm is already watching the anchor.
- **Chart history survives restarts.** The last 30 min are saved when the
  plugin stops (and every 10 min) and restored at start.

### Changed
- **Visor settings** (long press on a corner, or "Visor settings" in the
  boat menu) in folding sections: Corner data, Data on the visor,
  Multifunction panel, Collision alarm (AIS), Sounds and charts, Display
  presets. Selectors and buttons follow the app's style; on phones the
  corner pickers go one per row.
- `@signalk/collision-alerts`: new package name in texts, App Store link
  and README; both plugin ids (0.6.0 and 0.6.1+) are recognised and its
  settings button opens the installed one.
- Multifunction panel: tab-bar toggle at the bottom centre; heel / rudder
  pointer triangles centred on the line and the number box.
- Charts: tooltip age in whole minutes and each value in its series colour.
- Rose: white A / T letters (T lower), true-wind gust marker drawn with the
  true arrow shape, coloured "/" in AWA/AWS and TWA/TWS.
- Tab bar closes by itself 5 s after every show in Control, and at start.

### Fixed
- Gain watchdog: a connection closed by pypilot before answering counts as
  a failed attempt at once instead of waiting 5 s.

## 3.9.0 — 2026-10-31 — Control bottom bar: chart and Freeboard views

Rolls up Rev584 → Rev601 on top of 3.8.2. Details and QA in
`docs/_design_control_strip_chart_2026-10-31.md`; self-audit in
`docs/_autoauditoria_pre_3.9.0_2026-10-31.md`.

### Added
- **Bottom bar with three views** on the Control tab: heel / rudder bar,
  a live chart, and Freeboard-SK at chart size (the warm preloaded frame
  laid over the bar, no reload; × leaves that view). Double tap cycles
  through the views chosen in the corner-config popup; long press on the
  bar opens those settings.
- **Chart view**: series SOG, STW, polar max speed, VMG, AWS, TWS, AWA,
  TWA; window 2 / 10 / 30 min; default SOG, polar, AWS, TWS. All speeds
  share one knots band from 0 with grid and scale (polar dashed), angles
  another. One-line legend with the **average over the window** (circular
  mean for angles; "--" = no data, the polar speed is only published while
  sailing). A finger on the chart shows the values of that moment, and
  sliding on it never flips the tab. Same renderer and data as the Chart
  tab, which gains Polar, STW, VMG, AWS and TWA.
- The plugin history records `performance.polarSpeed`,
  `navigation.speedThroughWater` and `performance.velocityMadeGood`.

### Changed
- **Control layout heights**, animated when switching views:
  - portrait: chart / Freeboard 24.6 % of the screen; with the heel bar
    (7.6 %, 12 % in full screen) the button rows keep 72 % of their size
    and the rose takes all the rest; in full screen the spare height goes
    to the buttons;
  - landscape: chart / Freeboard ~40 % of the control column (50 % in
    full screen), heel bar ~20 %, the buttons take the rest; the bar sits
    one gap from the buttons.
- Heel / rudder bar: no arrow buttons (tabs change by swipe); number,
  ticks and labels scale with the bar; pointer drawn as a thick glowing
  line from the top and bottom edges to the number.
- Slimmer tab bar in portrait (44 -> 32 px). With the tab bar hidden, or in
  full screen, the notch / status strip at the top is used too.
- Mode picker in landscape: mode on the left, profile on the right, no
  scrolling (the profile list opens downwards). The profile button shows
  the whole name instead of cutting it at two lines.

### Fixed
- Chart text drawn letter-spaced in Firefox (inherited from the bar).

## 3.8.2 — 2026-10-31 — Safety fixes from two external audits and a self-audit

Rolls up Rev575 → Rev583 on top of 3.8.1. Patch: fixes only. Details in
`docs/_audit_gpt_3.8.1_verificada_2026-10-31.md` and
`docs/_autoauditoria_pre_3.8.2_2026-10-31.md`.

### Fixed
- **Angles could freeze Signal K**: normalising an angle looped forever on
  an invalid or huge value (in the plugin and in the visor). Now constant
  time; invalid values count as "no data".
- **Gust "boost D" restore**: D is restored only on the profile that was
  boosted (if you switched profile it waits until that profile is active
  again), reported only when pypilot shows the value, retried every 5 s if
  refused, never cancelled by a missing value, and kept on disk so a
  Signal K restart mid-gust still restores it. The "temporary heavy
  profile" switch-back works the same way.
- **Route following**: APB sentences and waypoint advances now require
  `allowWrites`, like every other write.
- **Doctor**: resetting it while applying no longer crashes; no new
  diagnostic while a gain is being applied; a profile or gain changed and
  changed back during a session is detected.
- **Gain watchdog**: keeps retrying when the link to pypilot drops; never
  overrides a profile you picked yourself; each trial has its own id so an
  old restore cannot disarm a newer trial; restarted if it dies during a
  trial; respects `allowWrites` at start.
- **Navigation database / shadow mode**: a window needs most of its
  samples (no long gaps); windows are compared only with similar boat
  speed, angle to the wind and wind present in both; no proposals that
  change nothing.
- **Sensor quality**: a value without timestamp that stops changing shows
  as UNKNOWN instead of "good" forever.
- **SSH consoles**: command output capped at 256 KB while it runs.

## 3.8.1 — 2026-10-31 — Audit fixes

Rolls up Rev573 → Rev574 on top of 3.8.0. Patch: fixes only, from an
audit of 3.8.0 (`docs/_audit_3.8.0_2026-10-31.md`).

### Fixed
- **Gains always up to date**: the plugin only asked pypilot for the gains
  while the Tune tab was on screen and used stale values the rest of the
  time. With the "boost D" gust strategy this could write 1.2 × the
  previous profile's D into the active profile and then "restore" that old
  D, leaving the active profile's D changed. The Doctor, session changes,
  the navigation database and shadow mode also saw old gains. Gains are
  now watched all the time (pypilot only sends them when they change).
- **Shadow mode / navigation database**: a ±10 or the first turn after
  engaging no longer counts as a sustained offset or an oscillation (the
  heading error of each window uses steady seconds only; windows made
  mostly of corrections are flagged); comparisons only between windows in
  a row; gusts flagged whatever the gust strategy; the last window of an
  outing now reaches the session Summary.
- **Watchdog dock test** ends by itself after 2 minutes if nobody finishes
  it.
- **README**: what the gain watchdog covers when Signal K crashes (the
  plugin restores the profile when it starts again) versus freezes
  (watchdog, 15 s).

## 3.8.0 — 2026-10-30 — Session summaries, profile history, shadow-mode tuning

Rolls up Rev564 → Rev572 on top of 3.7.3. Minor: new features, no
breaking changes. First steps towards automatic tuning; **nothing in this
release changes gains on its own**.

### Added
- **Session Summary**: in the recorded-sessions list, Summary shows the
  heading error, servo work, wind, speed and time per mode, and every
  profile or gain change during the session with who made it (you,
  Doctor, auto profile, gust, another app) and why. Sessions recorded
  before this release have no summary.
- **Profile history**: the profile manager shows under each profile its
  version, when it was made, which profile it was copied from and how
  (Tune, New, Doctor, import). A rename keeps the history. Names that only
  differ in spaces or capitals are flagged and count as taken when you
  create a new one.
- **Navigation database**: one row per 90 s with the pilot engaged
  (conditions, setup, heading error, servo work, what each pypilot term
  contributed), kept on the Pi (`nav-db`, capped at 20 MB). Follows the
  "record sessions" option.
- **Shadow mode**: each 90 s window is judged - which single gain step an
  automatic tuner would try and why, and whether a fair before / after
  comparison would be possible. Shown in the session Summary. Nothing is
  applied.
- **Gain watchdog**: a small separate process shipped with the plugin
  that switches pypilot back to the original profile if the plugin or
  Signal K stops during a gain trial. Only runs during a trial; with
  automatic tuning off (the case in this release) it never starts.
  Tested on the boat by freezing Signal K: profile restored after 15 s.

### Fixed
- **Doctor**: servo activity is computed only over samples that report
  current (missing data made the servo look idle and could hide the
  "servo at its limit" block); no suggestion from a session that mixed
  modes, profiles or gains; applying refuses when the profile or the gain
  changed since the diagnostic, runs one at a time, and only reports
  "applied" once pypilot confirms the value.
- **Downwind roll hint**: a boat steadily heeled is no longer read as
  rolling.
- **Correction measurements**: small heading changes can now count as
  settled, and an overshoot is caught even when the boat jumps past the
  target between two readings.
- **Recorded-sessions list**: opens instantly; it used to read every
  session file in full and blocked Signal K for about a second each time
  (measured on the boat with 50 sessions).

## 3.7.3 — 2026-10-30 — Reconnects on a weak link

Rolls up Rev561 → Rev563 on top of 3.7.2. Patch: fixes only, found on a
flaky 4G link between laptop and boat.

### Fixed
- **Network banner**: it no longer shows "Network OK" while no data is
  arriving. A reconnect used to count as fresh data, and the health
  ping had no timeout, so a dead link was never reported and the
  banner flickered between warning and OK.
- **Reconnect after a failure**: the visor no longer aborts a connection
  that is still opening. Firefox delays new WebSockets to a server after
  a failure, and each early abort counted as one more failure, so after
  a laptop sleep the visor could stay disconnected while plain requests
  worked.
- **Signal K approval asked again**: the visor no longer discards its
  permanent device token when it cannot reach the server at start-up.
  A network error was taken as a revoked token, so opening the visor on
  a weak link asked for a new approval. Only an explicit "unauthorized"
  from Signal K does now; otherwise it keeps the token and checks again.

### Docs
- README: AUTO WIND listed among the manoeuvres pypilot doesn't have.

## 3.7.2 — 2026-10-28 — Faithful wind arrows, reconnect after sleep

Rolls up Rev558 → Rev560 on top of 3.7.1. Patch: fixes only.

### Fixed
- **Wind arrows on the rose**: the apparent-wind (A) arrow lagged the
  true-wind (T) arrow by seconds - it went through a render smoothing
  filter while T was drawn raw, and 3.7.1 also dropped wind to 1 Hz so
  A moved in jerks. Both arrows are now drawn with the raw sensor value,
  and apparent wind, true wind and heading arrive at 2 Hz, so with the
  boat stopped A and T move together.
- **Hidden-tab stream (3.7.1)**: a frozen background tab could deliver
  the old socket's close after returning, marking pypilot offline and
  opening a second stream. Only the current socket counts now.
- **Reconnect after the laptop sleeps**: the browser could keep a dead
  connection "open" for minutes, or hang while connecting, and the
  visor never reconnected. A watchdog reopens the stream after 15 s of
  silence, a 10 s hung connect, or at once when the machine wakes up.

## 3.7.1 — 2026-10-28 — Less data to the visor, logbook fixes, registry score

Rolls up Rev553 → Rev557 on top of 3.7.0. Patch: no new features, no
breaking changes.

### Changed
- **About two thirds less data from the Pi to each open visor** (measured
  moored: 693 → 237 KB/min, ~41 → ~14 MB/h per tab; see
  `docs/_audit_data_flow_2026-10-27.md`). Matters on a 4G link.
  - The plugin's diagnostic paths (session stats, servo health, roll FF,
    tack catch-up, leeway) are published only when they change, plus a
    30 s heartbeat. Before, 34 paths went out every second unchanged, to
    every Signal K client.
  - The visor's dashboard subscription now runs at 1 Hz (wind, depth and
    attitude were arriving at 2 Hz). Pilot commands and state keep
    their instant subscription.
  - A visor tab hidden for 2 minutes closes its stream and reopens it on
    return - never while the pilot is engaged, so voice alarms keep
    working while steering. Also frees one of Signal K's 30 WebSockets
    per client IP: above that limit Signal K refuses new ones (HTTP 429)
    and the visor showed "Intermittent network" while Freeboard would
    not load.
- **Logbook**: "anchored" alone no longer opens a trip - an anchor watch
  set in the marina recorded a 21 h "trip" at the dock. A trip opens
  when the boat gets under way and closes back in port; trips under
  0.1 nm are discarded.

### Fixed
- App Store screenshots: listed as plain paths; the Signal K App Store
  and plugin registry ignored the previous `{src, title}` entries, so
  none of the 8 showed.
- Plugin registry "test suite failing": the suite passes, but it takes
  ~80 s and the registry stopped it at 60 s. The repo now declares the
  Signal K `plugin-ci` workflow, which also tests the plugin on Linux,
  macOS and Windows with Node 22 and 24.

## 3.7.0 — 2026-10-26 — Route following (NAV), black box, external review fixes

Rolls up Rev521 → Rev551 on top of 3.6.0. Minor bump: new NAV route
following and black box. No breaking changes. The steering fixes come
from a full code review by two external LLMs plus four self-audits; not
yet tested at sea (see `docs/QA_Rev526-540.md`, rollback tag
`pre-audit-rev530`).

### Added
- **Follow Freeboard routes with pypilot's NAV mode, no extra plugins**:
  the plugin reads the active route from Signal K's Course API, computes
  leg bearing, cross-track error and arrival itself and sends an APB
  sentence every second on Signal K's NMEA output, which pypilot already
  reads - NAV then appears in pypilot. Cross-track error capped both
  ways (pypilot caps it only on one side). Waypoints advance on their
  own (arrival circle or perpendicular passed) with a spoken message:
  "Waypoint X reached. Next, Y. New course N degrees. D miles." At the
  destination, or if the route or the GPS position is lost for 5 s, the
  pilot goes to compass on the current heading and says so (also with
  the AP disengaged, where pypilot would otherwise pick GPS). Engage
  from Freeboard / KIP with a route goes straight to NAV; in the visor
  NAV is chosen in the mode list ("NAV (ROUTE)"), with a confirmation
  when it would turn more than 60°. ±1 / ±10 in NAV take over in
  compass with the new heading; tacking in NAV is refused. "Next
  waypoint" in the mode list and through the Autopilot API. Mode button
  shows "NAV · waypoint · nm". Status on `steering.autopilot.route`.
- **Black box** - chart with every recorded field (one band each, touch
  cursor with all values), View / Download of each incident, Setup tile
  amber until the incident has been opened, and a **note** per incident
  dictated with the phone keyboard (Mark asks for it right away; a
  second Mark in the same incident adds to it).
- **Black box** (Setup card): keeps the last minute of autopilot data
  and saves one minute before and one after when something happens - AP
  taken off from outside the app, stuck pilot or recovery cycle, servo
  overcurrent fault, a tack slower than usual (40 s, gybe 75 s) or that
  failed, an alarm with the AP engaged - or when you press Mark (also a
  long-press on the helm button of the rose). Each incident shows heading
  error, apparent wind and servo current with the fault marked, its
  events, and can be downloaded. The newest 50 are kept.
- **Saved displays**: name the rose layout (corners, arrows, overlays,
  bottom bar) and keep it on this device or on the server for every
  device; apply it in one tap from the rose configuration window.
- **Tap sound** (rose configuration, off by default): a short, bright
  sound on every button tap so you know it registered in wind and noise.
  Five lower sounds to choose from (wood, drop, soft thud, low bell, low
  click) with a test button; soft thud by default.

### Changed
- Rose ring, ticks and the heading / wind box frames in grey (#8e9bab);
  degree labels and card / corner titles in white.
- Gust strategy **"freeze target" removed**: it rewrote the target every
  second for 12 s, undoing the sailor's nudges, tacks and mode changes.
  Saved configs with it behave as "warn".
- App Store: recommended companion plugins, PNG app icon, reorganised
  README and screenshots.
- An ACK on an alarm banner also closes it.
- **More contrast for sunlight**: white text, brighter secondary text,
  borders and separators.
- **AUTO WIND** also switches with the AP disengaged (engaging lands in
  the right mode), but only with at least 3 kn of true wind - in port
  the true wind angle is noise.
- English label of the downwind pseudo-mode: **DEAD DOWNWIND** (was
  "head downwind").

### Fixed
- **Pilot core** (external review): targets kept in the mode's own
  range; a target retry is dropped on a mode change; mode change then
  target in sequence, waiting for pypilot's echo (reverts if refused);
  late echoes of a burst of nudges no longer pull the target back, and
  the target is reconciled to pypilot's last command; handover to a wind
  mode waits and verifies; API tacks go through the virtual tack, API
  nudges re-aim a running tack, KIP cancel stops it; a small overshoot is
  arrival, not a 360.
- **Alarms**: a muted alarm still clears; ACK, mute and severity are
  republished; "AP dropped" uses STW without GPS; unable-to-steer
  ignores missing RMS; the black box opens an alarm incident only when
  the alarm fires.
- **Doctor**: clamps to pypilot's gain range, waits for its forked
  profile, one change per session, apply-all locks only after success.
- **Recording / storage**: trip ids validated before building paths;
  atomic writes (display presets, black-box incidents); recorders keep
  lines on a failed write; the active session cannot be deleted; KPI
  integration on real time steps; restore never sends orders.
- Head-to-wind / downwind: the manoeuvre flag expires (180 s), a failed
  mode change ends it, cancelled manoeuvres write nothing.
- App dialogs above popups (the black-box Delete confirm was hidden).
- Tack buttons: the arrow is centred when there is no number under it
  (wind modes).
- **Screen kept on over plain http** (tablet at http://<ip>:3000): the
  Wake Lock API only exists on https / localhost; a tiny silent looping
  video now keeps the screen on there, and the lock is re-taken after
  the browser releases it.
- **"AP disengaged from outside the app" fired in port** on every
  Signal K restart (the first ap.enabled=false is the initial sync) and
  with no GPS (unknown speed counted as underway).

## 3.6.0 — 2026-10-19 — AUTO WIND and a logbook button on the rose

Rolls up Rev517 → Rev520 on top of 3.5.0. Minor bump: new AUTO WIND
pseudo-mode. No breaking changes; AUTO WIND is off until chosen.

### Added
- **AUTO WIND pseudo-mode**: apparent wind below 120° TWA, true wind
  above (hysteresis ±5°, 10 s sustained, at most one switch per 30 s;
  never during a tack, head-to-wind, head-downwind or with the AP off).
  Each side has its own pypilot profile, chosen in the mode window, so
  the true-wind side can be the more reactive one. Runs in the backend
  (works with the visor closed); picking any other mode, or compass from
  the remote, turns it off. Mode button shows "AUTO · REAL / APPARENT".
  Without GPS pypilot offers no true wind: the entry is shown greyed out
  ("needs GPS for true wind"), and pypilot's own drop to compass on a
  GPS loss does not turn AUTO WIND off.
  Listed right below compass / GPS in the mode window.
- **Logbook button**: while a trip is being recorded it opens that trip;
  in port it opens the logbook list.
- **Logbook button on the rose**: a helm icon on the left, mirroring the
  tide button on the right, opens the Logbook full screen; its x goes
  back to the rose.

## 3.5.0 — 2026-10-19 — Fixes from two sea trials, logbook while sailing

Rolls up Rev509 → Rev516 on top of 3.4.0. Minor bump: live logbook,
heading in the compass tack summary, trace pruning. No breaking changes.

Rev515 comes from the sail of 2026-10-19: it reverts two changes that
made things worse (Rev510 compass-until-6°, Rev512 head-to-wind in
compass) and fixes what the sail showed. Audit:
`docs/_audit_sail_2026-10-19.md`.

### Changed
- **Maneuver traces keep the newest 60 files** (pruned when a new trace
  opens). 201 files / 888 MB had piled up on the Tunatunes.
- **Stuck pilot recovery only on a real false end stop**: it now needs
  pypilot's directional overcurrent fault. 0 A is not evidence (the
  TinyPilot reads 0 A while driving, `DRIVER_TIMEOUT`), it never acts
  during pypilot's own tack or for 20 s after, and a target change of
  more than 10° restarts its clock. On 2026-10-19 it cycled the AP three
  times by mistake, twice in the middle of a tack from the remote.
- **Gybe confirmation only right after a cancel**: the long-way gybe
  question (> 180°) now appears only within 20 s of cancelling a tack -
  the 2026-10-18 accident - not on deliberate gybes. Yes / No buttons
  are translated.

### Added
- **Logbook while sailing**: the trip being recorded appears in the
  logbook with an "IN PROGRESS" badge, live statistics (distance, time,
  speeds, wind, tacks, energy...) and the track on the chart up to now.
- **Tack summary in compass mode** shows the mean heading before / after
  instead of the apparent wind angle.
- **Confirmation before a gybe the long way** (see above).

### Fixed
- **Cancelling a virtual tack left a "ghost" target**: pypilot processes
  the mode change in its own loop and overwrote our "stay here" target
  with one recomputed from the compass error (2026-10-19: 56° -> 3.9°,
  bow into the wind). The cancel now waits for the mode change, writes
  the target, checks it and rewrites it if pypilot moved it.
- **Remote tack HUD turning the wrong way**: pypilot overwrites
  `ap.tack.direction` with the wind side ~0.5 s after the remote starts a
  tack; the HUD now keeps the direction it had at the start. It also stays
  open until the boat is within 10° of the new target (max 15 s), not only
  until pypilot's 50 % threshold.
- **Tack countdown**: shows the distance from the wind arrow to the target
  diamond along the turn (what the rose shows), no "ajustando" text.
- **Two screens showing different modes after a tack**: the mode now
  comes from the backend (plain mode label, no "TACKING ->" prefix).
- **Previous manoeuvre's summary popping up during the next one**.
- **Settings tab**: dragging a slider no longer darkens the whole tab
  (only the other rows), and the darkening clears if the touch is
  interrupted. A value the sailor writes stays on screen until the
  backend confirms it (or reports a different one).
- **`ap.tack.direction` noise in standby**: published as `none` once
  while the AP is off (pypilot flips it ~40 times a minute there).
- **Gust ghost arrow almost never visible**: the fade started in the
  same frame the ghost was created, so the browser skipped it.

### Reverted
- Rev510 "virtual tack holds compass until 6° of the final heading": the
  apparent wind at the final heading is not the mirror, so wind mode then
  swung back 40-50° (S-turn); handover is at 20° again.
- Rev512 "head to wind holds in compass": head to wind is always in
  apparent wind, as before.

## 3.4.0 — 2026-10-18 — The sailor always wins, and the pilot gets unstuck

Rolls up Rev506 → Rev508 on top of 3.3.0, from the strong-wind sea
trial of 2026-10-18 (26 kn TWS, 48° heel). Minor bump: new opt-in
recovery and alarms. No breaking changes; everything new is off until
enabled.

### Added
- **Stuck pilot recovery** (Smart Pilot card, opt-in). With no rudder
  sensor, pypilot treats an overcurrent as the end of rudder travel and
  stops driving that way. If the AP is engaged, the heading error is
  over 25° and growing and the servo is not pushing for 4 s, the plugin
  turns the AP off and on (0.7 s, same mode and target), which clears
  that fault in pypilot. At most 3 tries per minute. An order from the
  sailor during the cycle wins, and a running virtual tack is kept.
- **New alarms** (opt-in, Setup > Alarms): `steer-stuck`,
  `steer-gave-up` ("steer by hand") and `steer-dropped` (AP disengaged
  from the remote or the TinyPilot keys while underway).
- **+-1 / +-10 during a virtual tack** move the tack's final heading
  instead of being rejected.
- `servo.flags` is watched and saved in every session sample.

### Fixed
- **Taking the AP off now cancels a virtual tack**, whatever the source
  (visor, KIP, remote, TinyPilot). Before, the tack kept running and
  rejected the sailor's own headings until it finished. After a cancel
  the boat holds its current wind angle.
- Repeated taps on the tack button within 1.5 s no longer chain
  start / cancel / start (wind modes).
- `unable-to-steer` can fire again: it required servo duty, which the
  TinyPilot never reports. It now also fires on a large error while the
  servo is stopped by an overcurrent fault.
- Settings tab: unlocking a group no longer asks about the profile; the
  question appears only for PROFILE settings. Open or unlocked groups
  are no longer folded, relocked and reset to old values by the 10 s
  background refresh.

## 3.3.0 — 2026-10-19 — Light on the Pi, AIS on the ring, settings shared by every device

Rolls up Rev483 → Rev505 on top of 3.2.0. Minor bump: new shared
visor settings in the backend, Raspberry Pi performance work, AIS rose
fixes from port and sea QA in Moaña, tide popup polish. No breaking
changes; the first visor that connects uploads its old per-device
settings, so nothing is lost.

### Added

- **Settings shared by every device.** AIS mode (harbour / at anchor /
  sailing), AIS voice, harbour auto-silencer, gust ghost and the list
  of silenced AIS targets now live in the plugin (`/visor-prefs`), not
  in each browser. Silencing a target on the tablet silences it on the
  phone and the laptop too; the harbour auto-silencer is decided once,
  from the boat's SOG, instead of separately by each screen. (Rev498,
  Rev499)
- **Light mode on the Raspberry Pi's own screen.** The visor detects
  the Pi's browser and drops animations, blur and glow, and only
  touches the page when a value really changes (291 → ~9 DOM writes
  per second). Pi GPU with the visor open: Chromium 15 % → 3 %.
  (Rev490 → Rev492)
- **Firefox on the Pi: one-tap fix.** Firefox's GPU renderer overloads
  the Pi's graphics chip (GPU ~90 %, 64 % of video frames dropped). The
  Info tab explains it and an **Apply now** button writes
  `gfx.webrender.software` into that Firefox's profiles; a one-time
  notice points there. Also in the README (Troubleshooting).
  (Rev500 → Rev502)
- **Interactive tide curve** in the tide popup: hover / drag cursor
  with time, height and trend, big trend arrow, collision-free labels;
  tide button always shown, with an install prompt and App Store link
  when AnchorWatch Pro is missing. (Rev483 → Rev489)
- **Info tab: companion plugins** with live installed / missing status
  and App Store links. (Rev485)

### Fixed — AIS

- **Targets sit on the compass ring** at their real bearing, with a
  distance label, instead of being parked on top of our own hull in a
  marina (the log distance scale put every target under 50 m there).
  (Rev494)
- **Moored boats no longer "move".** Class B boats report 0.3-1.6 kn of
  GPS noise when tied up; a target counts as stopped when its AIS nav
  status says moored / anchored / aground, or when two minutes of its
  positions stay inside 30 m. No course line, no "moving" alarms.
  (Rev503)
- **"Closing" speed in the infobox** was distance / TCPA (a moored boat
  at 48 m showed 37 kn); now the real range rate. (Rev495)
- **Autopilot alarm banner always visible.** It was drawn below the
  maximised chart, popups, the regatta HUD and the network banners:
  the alarm beeped and spoke but could not be seen. (Rev497)

### Fixed — other

- **Recorded sessions / session tags / received advice dialogs could
  trap you.** The only way out was the Close button at the end of the
  content; with many sessions (224 on the test boat) it was pushed
  off-screen. Now an X is always visible, the list scrolls inside the
  dialog with title and Close fixed, and tapping outside or Escape
  closes it. (Rev504)
- **Recorded sessions capped at the newest 50** (one is recorded per
  engage; 224 had piled up). On top of the existing 200 MB budget.
  (Rev505)

### Docs / package

- README rewritten against the code: license (AGPL-3.0-or-later), the
  free-form SSH console described honestly, 14 alarm rules, polar
  plugins named, Head-to-wind **and** Downwind pseudo-modes, every
  integration (AnchorWatch Pro, chartplotter, AIS, polars) in the intro,
  no invented plugins or path counts.
- New App Store / README screenshots (8): rose with AIS, embedded chart,
  AnchorWatch Pro inside the rose, tide popup, head to wind / downwind
  modes, tune, logbook trip, tack history. JPEG under 500 KB each; test
  files no longer shipped (package 3.4 MB → 1.4 MB).

## 3.2.0 — 2026-10-15 — AIS rose rebuilt on real positions, tide popup, chart kept warm

Rolls up Rev470 → Rev482 on top of 3.1.4. Minor bump: new UI (tide
button + popup, "Chart in the background" card, anchor-watch visor
embedded in the rose) plus a set of AIS rose fixes found in port QA in
Moaña. No breaking changes.

### Fixed — AIS targets on the rose (root cause)

- **The target position/SOG/COG cache never filled.** The REST calls
  used `encodeURIComponent` on the vessel URN
  (`urn%3Amrn%3Aimo%3Ammsi%3A…`) and Signal K answers 404 to that; the
  raw URN answers 200. With an empty cache the hull fell back to
  `cpaPositions.target` — the target's FUTURE position at CPA — so a
  boat coming from 7 o'clock was drawn at 11 o'clock and "0 m" away.
  The fallback is removed: no current position → no hull on the rose
  (the infobox still shows the alarm). Cache refresh 30 s → 5 s.
  (Rev474)
- **Hull and projected track were drawn 180° off.** The sprite has its
  bow at +x, so a direction needs `rotate(angle − 90)`; Rev457 used
  `+ 90`. (Rev470)
- **Moored boats.** A stopped target's COG is GPS noise: the hull is
  oriented by `headingTrue` when available, by COG only when moving
  (≥ 0.5 kn), otherwise it points at us; the dashed track is drawn only
  for moving targets and always along COG. The "stationary" filter
  (now 0.5 kn) is re-evaluated when the REST cache lands, not only on
  the alarm delta. (Rev470, Rev471)
- **Targets drawn on top of our own hull.** Radial position is now a
  log scale (50 m → 2 NM) over the free ring between our hull outline
  and the compass ring, with a distance label ("40 m", "0.4 NM") under
  each target. (Rev472)
- **Target name in the infobox** comes from the Signal K vessel `name`
  first, then from the alarm text; "MMSI 123456789" is no longer shown
  as a name. (Rev481)
- **AIS card:** the Harbour / At anchor / Sailing selector showed raw
  i18n keys; all texts rewritten in plain language (EN/ES). (Rev473)
- **Unstyled flash on reload:** critical inline CSS in `<head>` and
  `style.css?v=RevNNN` cache-busting from `deploy.ps1`. (Rev476)

### Added

- **Tide button** above the bottom-right corner tile of the rose (shown
  only when `signalk-mareas-ihm` is installed). Opens a popup with the
  station, current height, rising/falling, coefficient, next HW/LW and
  a −6 h → +12 h tide curve. "Open full Tides" opens the
  signalk-mareas-ihm anchor-watch visor inside the rose, same chrome as
  Freeboard (maximize / close). Data from `/signalk-mareas-ihm/api/extremes`
  and `environment.tide.*`, fetched only when the popup opens.
  (Rev478 → Rev480, Rev482)
- **Freeboard-SK kept loaded in the background** so a double-tap on the
  rose opens it instantly with AIS names already in place. Own card
  "Chart in the background" with a per-device switch and a "?" that
  explains when to turn it off (lag / battery). (Rev475 → Rev477)

## 3.1.4 — 2026-10-14 — iOS "Add to Home Screen" PWA basics (issue #5)

Rev469. Patch bump: no code changes, just the HTML shell. Thanks to
[@eric-fitzsimon](https://github.com/eric-fitzsimon) for the detailed
report in [#5](https://github.com/Aitonos/signalk-pypilot-newui/issues/5):
on iOS, adding the webapp to the home screen worked the first launch,
then subsequent launches loaded the page but Tune gain sliders stayed
empty and Chart did not populate.

### Added — PWA meta tags in the shell

```html
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="PyPilot" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="theme-color" content="#0a1220" />
<link rel="apple-touch-icon" href="icon.svg" />
```

Previously the shell had none of these, so iOS treated the home-screen
bookmark as a half-baked WebView bookmark with a storage context
distinct from Safari and no explicit standalone contract.

### Fixed — stale `app.js` cached indefinitely by iOS WebView

Added `Cache-Control: no-cache, no-store, must-revalidate` + legacy
`Pragma` / `Expires` HTTP-equiv metas to the shell. iOS Safari (both
browser and standalone WebView) was caching the first successful load
of `app.js` and ignoring the `?v=RevNNN` query bump that `deploy.ps1`
writes on every deploy. Result: user's bookmark served a stale JS
bundle for days, mismatching the backend API and leaving features
unpopulated. These metas force the WebView to re-fetch the shell on
every launch; the actual `app.js?v=RevNNN` request then matches the
current backend.

See `docs/_audit_ios_pwa_issue_5.md` for the full forensics.

### Known limitations

- `apple-touch-icon` points to `icon.svg`. iOS prefers PNG for the
  home-screen icon; with SVG only, iOS may use a page-screenshot
  fallback. A proper PNG set is TODO for a future release.
- No Service Worker. Rev-A path only — if the Cache-Control metas do
  not fully fix the issue on Eric's device, Rev-B/C/D will add a
  `visibilitychange` reconnect handler, a standalone-mode banner with
  "Reset app data" button, and eventually a proper SW. Not shipped
  yet because they are not confirmed necessary.

## 3.1.3 — 2026-10-14 — Safety: offline-aware write gating + batched trace + AIS polish

Rolls up Rev464 → Rev468 (5 revs) on top of 3.1.2. Patch bump: no
breaking changes; set of safety-oriented fixes triggered by the
2026-10-12 sea trial where the sailor "pasó miedo" when the 4G link
dropped repeatedly and the visor's controls were still clickable while
pypilot_web was silent.

### Added

- **Auto-OFF harbor-mode toggle in the AIS overlay card** (Rev464).
  The 2-min SOG≈0 auto-silencer can now be flipped off from the
  overlay-card without opening the plugin config, so sailors can keep
  testing AIS behaviour while moored.
- **AIS MMSI normalisation — root-cause fix for "no sale en posición
  relativa"** (Rev463). `signalk-collision-alerts` publishes the full
  URN as the path tail (`notifications.navigation.closestApproach.urn:mrn:imo:mmsi:XXXXX`);
  our extractor used to return the URN verbatim, which was then
  concatenated again when fetching the target's REST position → double
  URN → 404. The hull fell back to `cpaPositions.target` (future CPA
  position) instead of the real current position. Fixed by extracting
  only the trailing numeric MMSI (`/(\d{6,})$/`). Hulls now paint at
  the real bearing with the real COG, and the dashed track line
  reflects reality.
- **Pypilot-offline bloqueante banner + write gate across the board**
  (Rev465). When the plugin backend reports pypilot core offline, a
  centred red banner blinks over everything and every write-side
  control is simultaneously:
  1. Visually dimmed + `pointer-events: none` (CSS).
  2. Gated in JS: `pluginRaw()`, `apEngage()`, `apDisengage()`,
     `apSetMode()`, `apSetTargetRad()`, `apTack()` all return
     `{ok:false, blocked:true}` before firing any HTTP write.
  No stale commands can be queued while the pilot is unreachable.
  See `docs/_audit_sea_trial_2026-10-12_network.md`.
- **Batched maneuver-trace** (Rev468). New backend endpoint
  `POST /plugins/signalk-pypilot-newui/maneuver-trace/events` accepts
  `{events: [...]}`. The visor now queues events locally and flushes
  every 2 s (or on 50-event cap, visibilitychange hidden, beforeunload)
  instead of one POST per event. Active navigation went from
  ~5-10 POST/s to ~0.5 POST/s on `maneuver-trace`; the sailor's 4G
  link survives a lot longer under load.

### Fixed

- **WS close → pypilot marked offline immediately** (Rev466). The
  visor's SK WebSocket drop used to leave `pypilotHealthy` stale
  until the next `/status` poll — the controls stayed enabled during
  the gap. The `ws.addEventListener('close')` now flips the state and
  activates the banner within milliseconds. `_pypilotWriteBlocked()`
  also checks `ws.readyState !== OPEN` so a write cannot slip through
  on a dead socket.
- **Setup-tab slider values no longer "tardan"** (Rev460). The
  callback that applied the plugin's `/values` response to the Tune
  sliders was missing after Rev459; sliders stayed on `---` until the
  next render cycle. Now the response updates the slider in place.
- **Freeboard-SK embed stays mounted** (Rev461). Closing the embed
  no longer blanks the `<iframe src>`; reopens are instant without a
  full chart + tile reload.
- **Background refresh of plugin values every 10 s** (Rev461). The
  initial boot loop stopped as soon as one AutopilotGain landed, so
  the rest of the catalog filled in only when Setup was opened. A
  low-rate background tick now keeps the cache warm, so Setup opens
  pre-populated regardless of how long the sailor stayed on Control.

### Changed

- **README — chart provider recommendation** now puts
  [`signalk-charts-provider-simple`](https://github.com/dirkwa/signalk-charts-provider-simple)
  (by @dirkwa, same maintainer as `signalk-collision-alerts`) as the
  **recommended** pairing for the embedded Freeboard-SK, with
  `@signalk/charts-plugin` kept as an alternative. Pointed by Carlos
  as the simpler path for sailors new to Signal K charts.

### Upstream coordination

- `hkapanen/ais-forwarder#14` — added impact comment: 11+ days without
  MarineTraffic / VesselFinder presence on Tunatunes while the plugin
  stays disabled to prevent the uncaughtException cascade. Posted a
  concrete minimal fix (`socket.on('error', ...)` + send callback) and
  offered a PR.
- `dirkwa/signalk-collision-alerts#17` — closed by maintainer with a
  fix. Opened `#24` with proposal to suppress alerts when either
  vessel is effectively stationary (SOG-aware threat check).

## 3.1.2 — 2026-10-10 — Compatibility with pypilot 0.71 (issue #3)

Patch: swap socket.io transport order from
`["websocket", "polling"]` to `["polling", "websocket"]` so the
plugin keeps working with the stricter Flask-SocketIO +
Python-Engine.IO combo shipped with pypilot 0.71. Thanks to
[@altarceyhun](https://github.com/altarceyhun) for the detailed
reproduction + verified workaround in
[#3](https://github.com/Aitonos/signalk-pypilot-newui/issues/3).

### Fixed

- **pypilot 0.71 — bare WebSocket handshake fails** (Rev450,
  issue #3). pypilot <= 0.56 accepts a direct WebSocket upgrade;
  pypilot 0.71 rejects it and only lets the client in via the
  canonical polling handshake with a later WS upgrade. Swapping the
  transport order to polling-first keeps both pypilot versions
  working without any behavioural change for the user (socket.io
  still upgrades to WebSocket after the handshake when the server
  allows it).

## 3.1.1 — 2026-10-10 — Refreshed screenshots

Patch: swaps in four up-to-date screenshots (captured on sea trial
2026-10-10, Rev449) so the SK App Store listing shows the 3.1.0
feature set — Control rose with heading-precision gauge + AIS hull
top-view, Freeboard-SK chartplotter embedded in the rose, Logbook
trip detail with OpenSeaMap trace + SOG/AWS chart, and the refreshed
Tune sliders. No code changes.

## 3.1.0 — 2026-10-10 — Fullscreen auto, configurable bottom chip, heading precision, AIS polish

Rolls up Rev439 → Rev449 (11 revs) on top of 3.0.0. Minor bump: a
family of UX refinements + a couple of safety-oriented fixes;
backward-compatible with 3.0.0 plugin config and SK paths. The theme
of the release is **"glance information at a distance"** — the sailor
mounts the tablet across the cockpit and reads the visor as a true
instrument, so chip sizes, legibility, precision indicators, and
fullscreen-by-default all got tightened in this bump.

### Added

- **Fullscreen + Screen Wake Lock auto-on by default** (Rev446/Rev448).
  On the very first user tap, the visor requests browser fullscreen
  on `<html>` and takes a `navigator.wakeLock("screen")` so the
  display never dims nor locks — same UX as YouTube's player. A
  floating ⛶ button top-right toggles both and persists the sailor's
  choice (`localStorage[pypilot-newui.fullscreenAuto]`), so later
  reloads honour "I opted out".
- **Configurable bottom chip on the rose — up to 4 datapoints
  cycled** (Rev439 → Rev445). Short-tap on the chip under the compass
  cycles through the user-picked set (default: SOG → Depth → %Polar);
  long-press opens a modal where the sailor picks up to 4 datapoints
  from the same catalog as the four configurable corners (base paths +
  performance extras + any custom SK path registered in a corner).
  Persisted in `localStorage[pypilot-newui.roseBottomChipPaths]`.
  Replaces the old "always AWS/TWS mirror" behaviour.
- **Heading-precision gauge under the compass readout** (Rev443/Rev444).
  Second line inside the `#rose-hdg-chip` shows how far off the pilot
  still is from its own target — the sailor's "glance accuracy
  reading", not the target value itself. Signed `target - current`:
  negative = pilot must correct to port (babor), positive = to
  starboard (estribor). Colour: `|err|<3°` green, `<10°` orange, else
  red. In compass / gps / nav uses heading − target; in wind / aproado
  uses AWA − target; in true wind / empopado uses TWA − target.
  Shows `--` when the AP is OFF (`state.engaged === false`) so a
  stale `state.target` can never mislead the sailor.
- **Safe-exit to compass after APROADO / EMPOPADO** (Rev440). When
  the user finishes an aproado or empopado without opting in to full
  `restoreAll`, the visor now auto-switches the pilot back to COMPASS
  with the current heading as target. Rationale: leaving the pilot in
  WIND / TRUE WIND after the manoeuvre is less stable for "hold what
  I have now" than COMPASS. Carlos sea-trial 2026-10-10. Falls back
  to no-op if the heading sensor is absent.
- **AIS target as a tinted top-view hull sprite** (Rev442 → Rev443,
  Rev447 → Rev449). Replaces the plain red triangle with the
  `boat-cenital.svg` sprite (same asset as the own-vessel sprite in
  the rose centre), tinted via SVG `feColorMatrix` filters per state:
  red (alarm, blinking, 150 % scale) · orange (warn, fixed, 100 %) ·
  blue-grey (acked, no blink, 100 %). Bow always points toward the
  self vessel (rotation now `rotate(relDeg + 90)` to match the
  horizontal asset). Alarm sprite blinks; acked stays fully visible
  but muted. Paints as the LAST element inside the rose SVG so it
  stays on top of wind arrows, sectors and HUDs.
- **Only the 3 most urgent AIS targets painted** (Rev441). When more
  than 3 collision alarms are active, only the 3 lowest-TCPA ones
  render on the rose. The infobox navigator still walks ALL alarms so
  the sailor can scroll through the hidden ones.
- **Tap on an AIS target opens its data popup** (Rev441). Click
  delegation on `#ais-alarm-layer`: tapping a hull sets
  `_aisInfoboxIdx` to that MMSI and forces the popup open — works for
  both pending and silenced targets. Auto-resets to the newest threat
  after 20 s if no further interaction.
- **ACK keeps the AIS target arrow on the rose** (Rev441 → Rev442).
  ACK no longer deletes the MMSI from `state.aisAlarms`; the hull
  stays visible (silenced style) until the plugin declares the
  threat gone. Button toggles ACK ↔ ACKED (ES: SILENCIAR ↔
  SILENCIADO), with `disabled` + `.is-acked` styling when the MMSI is
  already acknowledged.
- **X close button on the AIS infobox** (Rev442). When the sailor
  opened the popup by tapping a hull, the X dismisses it and clears
  the user-pick flag so new threats can take over.
- **Long "Viento Aparente" / "Viento Real" labels in the mode-selector
  modal** (Rev441). The modal shows the long names so wind modes are
  explicit on first open; the bbar button keeps the short labels
  (APARENTE / REAL) to fit the narrow chip.
- **Landscape tabbar made compact** (Rev446). `.tab-btn` padding
  `12→4 px`, font-size `14→12 px` inside
  `@media (orientation: landscape)`. Saves ~20 vertical pixels for
  tablets mounted horizontally.

### Changed

- **Heading chip grows UPWARD** (Rev444). The chip rect height
  expands toward `-y` (bottom edge still at `-84`), so the new
  precision line never covers the target diamond that sits just
  below the top of the compass ring.
- **AWS / TWS sub-line font-size bumped three steps** (Rev443 →
  Rev445). From `clamp(11, 2vw, 16px)` to `clamp(20, 3.8vw, 32px)`
  so the kn number sits halfway between the dim corner label and
  the big angle value when read from the helm.
- **AIS voice is a short safety nudge, not a report** (Rev441,
  Rev449). The voice line used to spell CPA / TCPA / MMSI, which TTS
  mangled on long numbers. Now it just says *"Alarma AIS, target en
  rumbo de colisión"* / *"AIS alarm, target on collision course"*;
  the data stays visible in the infobox. ES says "AIS" as a word
  (Rev449 — was "A I S" letter-by-letter).

### Fixed

- **AIS target bearing was 180° off in some geometries** (Rev448 —
  found during 2026-10-10 sea trial). `renderAisAlarms` checked
  `state.position.latitude` but `state.position` carries short keys
  `{lat, lon}` — the test always failed and the code fell back to
  `cpaPositions.self` (= *projected* self position at CPA future
  time). Bearing was then computed between two **future** positions,
  which can be nowhere near the current geometry. The adapter now
  converts `{lat, lon}` → `{latitude, longitude}` once at render
  time, so the hull always paints at the real bearing to the target
  as-of-now.
- **Signal K server token kept being asked "every once in a while"**
  (Rev446). `handleAuthWrite` wiped the permanent device token on
  the FIRST `401` and kicked off an access-request modal — a single
  transient 401 (SK restart in flight, proxy hiccup, DNS blip) was
  enough to invalidate a perfectly good token. Now requires THREE
  consecutive 401 writes before wiping; one successful write resets
  the counter.
- **Precision gauge sign convention** (Rev444). First pass used
  `heading − target`; Carlos's convention is "the correction the
  pilot still has to apply" → `target − heading`. Negative therefore
  means *pilot must go to port* and positive *pilot must go to
  starboard*.

## 3.0.0 — 2026-10-10 — AIS collision overlay + Freeboard-SK embedded

Rolls up Rev431 through Rev438 (8 revs). The headline feature of 3.0.0
is an AIS collision overlay on the compass rose and a Freeboard-SK
chart embedded in the rose box on double-tap. Pypilot-newui is a pure
CONSUMER of the external
[`signalk-collision-alerts`](https://github.com/dirkwa/signalk-collision-alerts)
plugin (by @dirkwa, the maintainer of @signalk/app-dock and
server-admin-ui) and of the Signal K v2 Notifications API — no
CPA/TCPA engine lives here. The decision rationale is captured in the
new memory `feedback_signalk_ecosystem_first.md`: Signal K is a
cooperative ecosystem; reinventing a well-maintained plugin is
anti-pattern. See `docs/_feature_ais_overlay.md` for the full
operator guide + install.

Carlos classified this bump as **major (3.0.0)** at the start of the
sprint: it adds a new optional external-plugin dependency, changes
double-tap-on-rose behaviour (was no-op; now opens Freeboard) and
introduces a user-facing concept — AIS alarms with ACK — that was
not present in the 2.x line.

### Added

- **AIS collision overlay (Rev431 → Rev438)**. Subscribes to
  `notifications.navigation.closestApproach.<mmsi>` emitted by
  `signalk-collision-alerts`. For each active `warn` / `alarm`:
  - **Red / orange triangle** painted on the compass circle at the
    bearing from the self vessel to the target *as of now* (not the
    CPA future projection — Rev436 fetches the target's current
    position + SOG via `/signalk/v1/api/vessels/<ctx>/...` on each
    delta with a 30 s cache).
  - **Infobox** on top of the self boat with level badge
    (`ALARM` / `WARN`), target name (or "objetivo" when the target
    has no name yet — MMSI never shown or spoken), CPA · TCPA,
    closing speed, ACK button, and when > 1 target is active a
    `N/M` navigator with `‹` / `›`.
  - **Voice**: short Spanish sentence built from the raw data, not
    the plugin's English string (which TTS garbled into "ce-pe-a cero
    coma cero cuatro ene eme"). Example: *"Alarma A I S, PIRATA DE
    ONS, a 47 metros, ya"*.
  - **ACK** button sends `POST /signalk/v2/api/notifications/<id>/acknowledge`
    (so Freeboard + every SK consumer sees it) AND silences the MMSI
    locally for 10 min — survives the plugin re-publishing the same
    threat with a fresh UUID.
  - **"Silenciadas…" modal** (Rev438) lists every locally-silenced
    MMSI with remaining minutes + per-row *Reactivar* + bulk *Reactivar
    todas*.
  - **Stationary filter** (Rev436): targets whose cached SOG < 0.15 kn
    are dropped from the UI even if the plugin keeps emitting the
    alarm. Mandatory in a Ría with dozens of moored vessels.
  - **Overlay-card in Setup → ROSE OVERLAYS**: master on/off, voice
    sub-toggle, link to the plugin's config page, access to the
    silenced modal.
- **Freeboard-SK embedded in the rose box** (Rev432 → Rev433). Double-
  tap `#wind-rose` opens `/@signalk/freeboard-sk/` as an iframe
  positioned inside the compass square so the side panels (mode,
  nudges, AP) stay visible. Chrome row has ⤢ Maximize (full
  viewport) / ⤡ Restore / × Close. Iframe `src` cleared on close so
  Freeboard releases its websocket.

### Changed

- No breaking API changes to the pypilot-newui plugin itself —
  everything existing in 2.12.0 still works identically. The 3.0.0
  bump reflects the new user-facing concepts (AIS alarms, Freeboard
  entry point) and the optional external-plugin dependency.

### Fixed

Bugs found and fixed during the AIS sprint, each informed by Carlos's
QA notes and the real SK bus on Tunatunes:
- **ACK button did not close the infobox** (Rev436). Was keyed by
  notification UUID (Rev434); plugin cycles the id while the threat
  persists → infobox resurrected on the next delta. Now keyed by
  MMSI with a 10-minute TTL.
- **Triangle 180° off** (Rev436). Rev431 pointed at
  `data.cpaPositions.target` which is the *projected* position at the
  CPA future instant — hence "me avisa babor cuando el target me
  viene por aleta estribor". Now uses the current self + target
  positions fetched from the SK REST API.
- **Multiple alarms, including moored vessels** (Rev436). Added the
  stationary SOG < 0.15 kn drop filter so a Ría with 30 moored boats
  doesn't fire false alarms through the plugin's own thresholds.
- **TTS garble on Freeboard open** (Rev436). Removed the
  `_alSpeak("abriendo carta")` that the English TTS read as "ICE
  open chat".
- **Overlay-card nested checkbox hidden under the master** (Rev437).
  CSS `.overlay-card input[type=checkbox]` matched every checkbox and
  stacked them at top-right. Scoped to direct child so the AIS
  card's "Voice alert" sub-toggle renders in-flow.

### Known limitations / upstream work

- **Upstream `signalk-collision-alerts` issue #17** —
  https://github.com/dirkwa/signalk-collision-alerts/issues/17 — the
  admin UI does not render the `Alert sensitivity` / `Level`
  dropdowns because the plugin's typebox schema emits `anyOf+const`
  instead of `enum`. We filed the issue with a fix proposal; the
  workaround is to hand-edit the plugin JSON config or patch the
  built `config.js` locally. See `docs/_feature_ais_overlay.md`.
- **Needs sea-trial QA** on real moving traffic with mixed `warn` /
  `alarm` targets. Default sensible config documented
  (preset: `harbour`, `maxRange`: 3 NM) for a Ría-style navigation
  env; switch to `coastal` / `offshore` as needed.

---

## 2.12.0 — 2026-10-08 — Virtual-tack audit cycle + Profile UX overhaul + safety aproado/empopado

Rolls up Rev410 through Rev430 (21 revs). Driven by two sea trials
(2026-10-03 and 2026-10-04) that exposed critical virtual-tack bugs
and a batch of UX problems around profiles and the mode selector.
Six audit MDs accompany the fixes (`docs/_audit_commit[2-6]_pre_rev*.md`
+ `docs/_sea_trial_2026-10-04.md`) following the "audit before fix"
rule that paid for itself after three failed attempts at the drag/drop
bug.

### Added

- **Virtual-tack audit cycle (Commits 2–6 of the Rev407 plan)**.
  - *Commit 2 (Rev410)* — Mando trace enrichment (`ap.tack.state` and
    `ap.tack.direction` deltas now log heading + AWA + mode + vtPhase),
    VT `remainingDeg` on the mirror HUD (shows "N°" while turning,
    "settling" during the handover phase), explicit "VT fallida: X"
    toast when the backend publishes a terminal `failed` snapshot.
  - *Commit 3 (Rev411)* — Writes propagate pypilot refusal through
    `PUT /raw`, the SignalK v2 PUT handler and the `/ap/*` fallbacks
    (503 instead of a false 200), and `dodge()` throws so KIP sees
    the failure.
  - *Commit 5 (Rev412)* — Empopado hot-gains that **actually apply**
    (silent no-op since Rev320: the code read `catalog[path].value`
    which never existed). Reads from `state.pypilotValues[path]`
    now. New `data-hot={on|off|failed}` badge inside the active HUD
    makes the PID state visible.
  - *Commit 6 (Rev413)* — Yellow (warn) toast when settling times out
    but the compass rotation finished: "Virada completada, viento sin
    converger". Target is still applied; sailor sees it did not fully
    confirm.
  - *Commit 4 (Rev414)* — AWA settling EMA with τ ≈ 2 s applied to the
    noisy raw apparent-wind sample. Fixes the "settling-timeout" seen
    on light-wind sea trials. 4 unit tests cover seed / convergence /
    ±π wrap-around / α = 0 identity.
- **Virtual-tack final-angle override** (Rev416, fix #12). Backend
  accepts optional `finalAngleRad` on `/virtual-tack/start`; the visor
  forwards whatever is set in `localStorage.pypilotnewui.tackFinalAngleDeg`.
  Sailor can trim the destination AWA ±170° without having to nudge
  after the tack. Backend validates (`|rad| ≤ π`) and falls back to
  the AWA mirror on any invalid value.
- **EMA staleness guard** (Rev415). The settling loop now reads
  `p.timestamp` from the SK path; samples older than
  `STALE_SAMPLE_MS = 3000` are ignored, the dwell counter resets, and
  the EMA state is cleared so a frozen value (e.g. after a WiFi
  dropout) cannot sneak into the "ok" window.
- **Nudge target trace** (Rev415, fix #1 instrumentation).
  `apSetTargetRad` logs the current target / heading / AWA / TWA /
  mode / engaged BEFORE each PUT and the status / ok AFTER, so a
  stale-UI vs. real-refusal diagnosis is trivial on the next sea trial.
- **Mode selector custom modal** (Rev425 → Rev430, fix #13 iterated).
  Replaces the native `<select>` with a centered modal built lazily
  under `<body>` (`.mode-select-modal-backdrop`). Contents:
  - "MODO" label + list; the active mode highlighted in accent blue.
  - "PERFIL" label + autowrapping button (1–2 lines so long names
    like "Ceñida fondo medio viento" fit).
  - Nested list opens **upward** (position: absolute; bottom: 100%)
    so expanding profiles does not force the modal to scroll.
  - Idempotent repaint — SK deltas never flash the open modal.
- **Doctor suggestions sorted + numbered** (Rev417, fix #8). Visor
  pre-sorts by the same priority map the backend `applyAll` uses
  (`bias < authority < oscillation < noise`), stamps a 1-based
  ordinal prefix ("1.", "2.", "3.") on each card and gives the first
  pending suggestion a `.top-priority` accent border so the sailor
  can see which card the "Apply top priority" button will target.
- **Unlock prompt** (Rev421, fix #7). Flipping a group's unlock
  checkbox opens a 3-choice modal ("Editar en perfil actual" /
  "Cambiar a 'basic' primero" / "Cancelar") so the sailor explicitly
  chooses the edit scope before touching sliders. Modal body answers
  the second half of Carlos's question: "Los cambios se aplican en el
  acto, no hace falta cerrar la pantalla."

### Changed

- **Safety: aproado/empopado restoreAll default = false** (Rev415,
  fix #11). Carlos: "hay que anular el restituir rumbo cuando salimos
  de aproado o empopado porque es peligroso". Pre-Rev415 the finish
  path unconditionally restored mode + target + disengage; now it
  leaves the pilot where it is unless the caller opts in. The
  "lost stern" auto-cancel in empopado passes `restoreAll:false` too.
- **Fork modal wording** (Rev418, fix #6). The "Keep in '{pilot}'"
  button was filling `{pilot}` with `state.pilot` (always "basic"),
  misleading when the active profile was called something else. Now
  reads "Guardar en el perfil activo" + an info line showing the
  actual profile + pilot pair. Cancel label clarified to
  "Cancelar (deshacer último cambio)".
- **VT mirror watchdog raised 60 s → 120 s** (Rev410, fix U.2) so it
  does not race the backend's own `PYPILOT_STUCK_MS = 60 s`.
- **Pypilot-silent watchdog gated on VT state** (Rev410, fix U.1).
  During a VT the backend owns the authoritative stuck detection;
  the legacy 40 s time-since-delta heuristic only fires on native
  tack paths (no VT active) to avoid false "virada cancelada" toasts.
- **Fork modal strings fully translated** (Rev419, fix #6 follow-up).
  Modal title, body and name label were English fallbacks because
  `data-i18n` is not walked on dynamic `innerHTML`; now set
  explicitly from `t()` after creation.

### Fixed

- **Profile Manager drag/drop ping-pong flicker** (Rev420 after Rev418
  and Rev419 attempts). The live-reorder approach was intrinsically
  unstable — after each `insertBefore` the next `pointermove`
  re-triggered a swap. Rewritten with the deferred-commit pattern:
  only `translateY` the dragged item during the gesture, mark the
  nearest drop-target with a visual line, commit one `insertBefore`
  at the end. Also moved listeners to `window` + pointerId filter
  (was on the handle, failed silently on tablet browsers) and gave
  `.pm-item.dragging { touch-action: none }` so the gesture is not
  interpreted as a scroll. Flash animation `.just-moved` on commit
  confirms the move landed.
- **Tack stats HUD "dejaron de salir" + z-index + X not clickable**
  (Rev416, fix #10). The HUD was only wired to the native pypilot
  tack path (`_tackCountdownTick` arrived); VT (wind mode) never
  triggered it. Terminal `virtualTack` snapshots now call
  `_tackStatsOnTackCompleted` (completed) or
  `_tackStatsOnTackCancelled` (cancelled/failed). Corner tiles had
  `z-index:3` and the SVG wind-rose had no stacking context, so the
  HUD painted behind corners; added a `stats-hud-up` class on
  `.dash-rose` that raises `.rose-wrap` to `z-index:5` while the HUD
  is open and drops corners to `z-index:1` with
  `pointer-events:none`. Close × hit area widened to 34 × 34 so
  off-centre taps still land.
- **Mode modal "se carga dos veces"** (Rev428). `refreshPypilotValues`
  called `_rebuildModeSelect()` twice back-to-back (once when
  `profiles` landed, once when `profile` landed) and each call
  wiped-and-repopulated the modal's sub-select, producing a visible
  double flash. Consolidated into a single `needsModeRebuild` flag
  + made `_rebuildModePopupProfiles` idempotent (diffs the current
  option list and skips the repaint when it matches).
- **Mode popup viewport cropping** (Rev426 before the Rev427 full
  redesign). Pre-Rev427 the anchored popup overflowed the viewport
  bottom on 80 %-zoom laptops and phone portrait; added
  viewport-aware placement + internal scroll before deciding to
  switch to a centered modal anyway.
- **Doctor "Apply top priority" button targets the right card**
  (Rev417 side-effect of #8). The visor now mirrors the backend's
  priority sort so the highlighted card is always the one the button
  will apply.

### Known limitations / pending real-water verification

- Rev410 U.2 / U.3 — 120 s watchdog + "VT fallida" toast on backend
  `outcomeReason` need a real pypilot-dead moment to confirm.
- Rev411 J.1 / J.2 / J-1.5 — 503 propagation on `PUT /raw`, SK v2 PUT
  handler and `dodge()` need pypilot genuinely offline to exercise.
- Rev412 — "aggressive PID" on empopado now ACTUALLY writes gains to
  pypilot (dormant since Rev320). Validate in water that the new
  P × 1.5 / D × 1.7 / servo-slew × 1.3 does not cause oscillation.
- Rev414 — AWA EMA τ = 2 s needs confirmation in light wind that the
  dampened sample reaches the ±10° / 2 s dwell to produce
  `completed:ok` instead of `settling-timeout`.
- Rev416 — final-angle override is exposed via `localStorage` only; a
  slider UI will come in a later rev.
- Observation #2 from the 2026-10-04 sea trial (pilot behaves as if
  tracking true wind in `wind` mode) is still open and awaits the
  next sea trial's nav-session data with the Rev415 instrumentation
  to confirm it as a real bug vs. a PID-tuning symptom.
- Observation #9 — AIS collision overlay on the rose — is planned for
  the next **major (3.0.0)** bump; the design is drafted in
  `docs/_audit_feature9_ais_overlay.md` but not implemented yet.

---

## 2.11.0 — 2026-09-30 — Sea-trial Sprint K fixes + severity override + portrait layout

Rolls up Rev324 through Rev376. Between 2.10.0 (Rev323) and 2.11.0 the
plugin went through a second sea trial (2026-09-28, 27 min on Tunatunes)
that surfaced 13 bugs. The ones not requiring open water are fixed in
this release; the remainder (aproado/empopado true-wind, mando-físico
HUD mirror) are implemented and awaiting sea-trial QA.

### Added

- **Per-rule alarm severity override** (Rev342 backend + Rev374 frontend).
  Each rule in Setup > Alarms now has an inline `🔴 Alarma / 🟡 Aviso /
  🔵 Info` dropdown. Changes are persisted via `props.alarmSeverityOverrides`
  so they survive restarts. The shipped default is marked with `★` so the
  sailor can see which option is the factory setting before changing it.
  Endpoint: `POST /alarms/severity/:id {severity}`.
- **Mute countdown mm:ss** (Rev375). The muted-rule status pill now shows
  real-time `MM:SS` (updated every second) instead of coarse `N minutes`.
- **Maneuver HUD mirror for external tacks** (Rev348 → Rev355). When a
  tack is triggered from the pypilot native UI or physical remote, the
  visor opens the overlay, animates the orange buttons, and emits the
  post-tack stats panel — the same experience as a visor-initiated tack.
- **Tack cancellation stats** (Rev355). Cancelling mid-tack shows the HUD
  immediately with `pre` + "CANCELADO" and no post window.
- **Pypilot-silence watchdog** (Rev367). If pypilot stops sending `ap.tack.state`
  deltas for more than 60 s during a maneuver, the visor closes the mirror
  overlay itself so the UI doesn't hang indefinitely on a lost connection.
- **Observability instrumentation** (Rev346). `maneuver-trace` now logs
  stage events (`wallTs + monoTs`) for frontier debugging, plus `mtLog`
  calls in `pluginRaw` and the `ap.tack.state/direction` handleDelta
  branch tag the event source as `external` vs visor-local.
- **Heap diagnostics** sidecar (preserved from Rev885-equivalent work):
  internal structure sizes under `/api/diagnostic.heapAudit` for
  long-term RSS tracking.

### Changed

- **Tack stats post window shortened** 60 s → 15 s (Rev371). Was 30 s
  wait + 30 s measurement; now 5 s wait + 10 s measurement. 10 samples at
  1 Hz still yield a stable TWS/AWA/SOG average.
- **Rate-of-turn fallback more conservative** (Rev345). Minimum completion
  threshold raised to `max(20°, total × 0.4)` so brief rotations don't
  trigger a premature "tack completed" verdict.
- **Portrait tablet layout** (Rev370). `font-size` media queries at
  900 / 1200 / 1600 / 2000 px heights cascade through `em` units to
  scale both the rose and the surrounding buttons on tall tablets.
  Confirmed working on Opera Mobile (where `zoom` had no effect).
- **Button labels in wind mode** (Rev343). `±100°` becomes `VIRAR ← / →`
  when the pilot is in `wind` or `truewind`, matching the actual
  semantics.
- **Cancel labels during active maneuver** (Rev343). The orange buttons
  show `CANCELAR VIRADA` or `CANCELAR TRASLUCHADA` instead of their
  normal text so the sailor knows what tapping them will do.

### Fixed

- **Diamond target stuck on external tacks** (Rev347). The
  `_countdownPlannedTargetRad` variable now only masks `state.target`
  when the countdown overlay is actually visible; stale values from
  previously aborted visor tacks are cleared belt-and-suspenders.
- **Severity dropdown reverted to default on every poll** (Rev375,
  `alarms.ts` `describe()`). Was returning `rule.severity` (the factory
  default) instead of `s.severity` (the runtime value with override
  applied). Fixed to return `s.severity`.
- **Visor countdown mask over authoritative state** (Rev347 lesson,
  documented pattern). Any JS variable that fronts an authoritative
  bus value must be gated by a visible UI signal, not by a cleanup
  that may not fire on every abort path.

### Known limitations

- Aproado / empopado true-wind flow (`apSetMode("wind")` with
  `await state.mode = "wind"` before `apSetTargetRad`) is implemented
  but awaits sea-trial QA.
- Physical-remote tack → HUD mirror hook (bug #7 from the 2026-09-28
  trial) is implemented via `observeTackTransition` + `external` flag
  but awaits sea-trial validation.
- The pypilot-core direction rewrite for short-arc wind tacks is
  upstream (not our plugin) and remains open; a GitHub issue is drafted
  but not yet posted to Sean D'Epagnier.

---

## 2.10.0 — 2026-09-27 — Sea-trial wind-mode fixes + maneuver forensics

Rolls up Rev309 through Rev323. Between 2.9.0 (Rev280) and 2.10.0 the
plugin absorbed a sea trial (2026-09-25) that surfaced several critical
gaps in the wind-mode workflow, plus a new forensics module so future
sea trials can be audited offline.

### Added

- **Maneuver Trace Log** (Rev322, opt-in). Every user-driven action from
  the visor — aproado / empopado pick, tack tap, mode change, target PUT,
  engage / disengage — is recorded together with pypilot state right
  before the command AND 300 ms after. Pair pre/post makes it trivial
  to answer "did the pilot actually obey?". Files land as JSONL under
  `<plugin data dir>/maneuver-trace/`. New endpoints:
  `GET|POST /maneuver-trace/{status,start,stop,event}` +
  `GET /maneuver-trace/tail?n=N`. Setup card "Maneuver trace
  (sea-trial forensics)" toggles it on the fly, off by default.
- **Empopado pseudo-mode** (Rev313 → Rev320) — mirror of Aproado for the
  other extreme: bring the boat to TWA ≈ 180° so the mainsail flogs the
  least while striking sail. Full HUD (choosing → transit → active),
  hot gains at latch (P × 1.5, D × 1.7, servo slew × 1.3), audible
  warning when `|TWA| < 160°` sustained 1 s ("empopado inestable"),
  auto-cancel when `|TWA| < 140°` sustained 2.5 s. Restore in order
  hot gains → profile → mode → target → engaged on SALIR / cancel.
- **Attitude safety alarms** (Rev299 / I1) — `attitude-heel-extreme` and
  `attitude-pitch-extreme` rules with configurable thresholds
  (`alarmAttitudeHeelDeg`, `alarmAttitudePitchDeg`), off by default so
  a fresh install never disarms on the dock.
- **Roll feed-forward** (Rev282+) and **Post-tack catch-up** (Rev299)
  publish diagnostic paths under
  `steering.autopilot.pypilot.tuning.rollFf.*` and `.tackCatchup.*`.
  Both are currently `appliedToAp: false` — computed and observable
  but not yet fed to the pilot; a later release flips the switch after
  sea trial validation.
- **Leeway estimator** (Rev298 / H4) publishing
  `steering.autopilot.pypilot.derived.leewayRad` from the classical
  `drift_deg = adj * heel_deg / bsp_kn²` formula. Opt-in via
  `leewayAdjustment > 0`, kept off the canonical `performance.leeway`
  path so it never overwrites `signalk-derived-data`.
- **Failsafe boat speed** (Rev299 / H2) — when both BSP and SOG go
  missing, the plugin injects a configurable knots value so downstream
  wind / leeway calculations keep producing plausible numbers.
- **Profile default persistence fix** (Rev310) — opening the visor from
  a second device no longer silently overwrites the pypilot profile with
  `default`; the select is now primed from the HTTP snapshot before the
  WebSocket delta arrives.

### Fixed (critical — from the 2026-09-25 sea trial)

- **Tack in wind mode** (Rev309) — pressing VIRAR to a specific side now
  reliably rotates the bow to that side, even when the "short arc" would
  go the other way. Root cause: `planned = -refRad` in the countdown
  path was ignoring the sign; now `_tackCountdownToExecuting` delegates
  to `ap.tack.direction` + `ap.tack.state=begin` so pypilot honours the
  band the sailor chose.
- **Aproado without countdown** (Rev311) — pressing POR PROA / POR POPA
  starts the maneuver on the same tap (previously 5 s delay). Sustain
  3 s for the "achieved" latch avoids false positives on brief AWA
  oscillations.
- **Alarm silence during maneuvers** (Rev311 → Rev312 → Rev323) — the
  `heading-deviation`, `cruise-drift` and `unable-to-steer` rules now
  respect both pypilot's own `ap.tack.state != "none"` AND a visor-side
  pseudo-mode flag posted to `POST /maneuver-state` when Aproado /
  Empopado are running. Independent flag needed because pypilot does
  not always update `ap.tack.state` when the sailor uses one of the
  pseudo-modes.
- **Heading-deviation false positives in wind mode** (Rev323) —
  threshold raised to 35° and sustain to 30 s when the pilot mode is
  `wind` / `true wind`. In waves and gusts the AWA target legitimately
  oscillates ±20-30° while the AP is still correcting; the 20°/15 s
  default of compass mode was disarming the alarm several times per
  hour on Tunatunes.
- **Tack countdown stability close-out** (Rev312) — if the tack overshoots
  the plan but the boat is clearly settled (rate-of-turn < 3°/s for 2 s),
  the overlay closes on its own instead of counting up to the 120 s
  timeout.

### Changed

- **Alarms OFF by default** (Rev317) — a fresh install no longer arms
  every rule; the sailor opts in via Setup → Alarms. Pre-Rev299 installs
  keep legacy behaviour (undefined = all-on) so nothing changes silently
  under an existing boat.
- **Terminology cleanup** (Rev321) — all references to third-party
  autopilot brands / dashboards in code, comments, docs, UI hints and
  package metadata have been rewritten as neutral descriptions of the
  mechanism ("downstream Signal K clients", "wind-response damping
  bands", "classical heel-over-speed² formula"). No behavioural change.
- **Tablet vertical crop hardening** (Rev314) — `100vh` → `100dvh` in
  every fullscreen modal, `-webkit-overflow-scrolling: touch`, safe-area
  padding. Fixes bottom-of-card clipping on Android tablets in portrait.

### Removed

- `docs/PROMPT_FOR_LLM_maneuver_catalog.md` — obsolete Rev209 audit
  prompt, superseded by the current tack design.

## 2.9.0 — 2026-09-23 — Relicensed to AGPL-3.0-or-later

### License change (see NOTICE for details)

Starting with this release the plugin is distributed under the
**GNU Affero General Public License 3.0 or later** instead of Apache
2.0. The move is intended to keep downstream forks open under the
same license — including forks offered as a network service — while
still allowing personal and commercial USE without any fee, permission
or contract.

What this means in practice:

- **Personal or commercial use is unchanged.** A cruiser, charter
  fleet, sailing school or workshop can install and use the plugin
  without paying anything or asking anyone.
- **Fork for your own use or to contribute back — same as before.**
  Anyone can clone the repo, modify the code, test it on their boat,
  or open a pull request. The AGPL only kicks in the moment you
  *distribute* your modified version (as a package or as a network
  service).
- **Distributing a modified version obliges you to publish the source
  code under AGPL-3.0-or-later too.** Closing a fork behind a
  commercial product without releasing the source is no longer
  permitted.

Previous releases (up to 2.8.0) remain available under the Apache 2.0
terms that were granted at the time — those rights are perpetual for
those specific versions.

### Also in this release

- Ship the `LICENSE` file that was declared in `package.json` but
  missing from the tarball in all prior releases. The file now
  carries the full AGPL-3.0 text (previously an implicit Apache-2.0
  reference in `NOTICE`).
- `NOTICE` updated with licensing history + reaffirmation that
  Panaaj's Apache-2.0 code fragment (autopilot-provider adapter)
  is compatible with an AGPL-3.0 combined work.

## 2.8.0 — 2026-09-23 — Sea-trial critical fixes + intelligence layer

### Fixed (critical, from real sea trial)

- **pypilot-disconnected alarm no longer panics on a 1 s hiccup.**
  The banner used to fire after just 1 second of socket silence at
  "alarm" severity (audio channel forced). In a marine environment
  where a 4G router routinely blips for a few seconds on the SIM,
  this generated constant false positives with unavoidable sound.
  New default: **15 s sustain, "warn" severity** (silent banner). The
  window is now runtime-configurable via
  `POST /supervisor/config` field `alarmPypilotDiscSec` (range
  3..300 s). Applies to `notifications.autopilot.pypilot-disconnected`.

- **Wind-mode nudge buttons now steer the bow to the labelled side,
  independent of AWA sign.** Before, `modeSign = -Math.sign(AWA)`
  meant a `+10` on port-side ceñida (AWA=-45°) inverted the sign and
  moved the target the wrong way, so the bow swung to the opposite
  side of the button label. Fixed to `modeSign = -1` always in wind
  mode; the four cases (AWA±45 × button±10) now all match the
  physical expectation of "swing the bow to the labelled side".

- **Mode change compass↔wind no longer strands `heading_command` in
  the previous space.** pypilot's `ap.heading_command` lives in
  different value spaces per mode (compass=heading, wind=AWA,
  true wind=TWA). Before, changing modes left the target number
  unchanged, so a `heading_command=90°` in compass became a 90° AWA
  target in wind mode and the pilot swung hard to reach it. The
  provider now **re-anchors** `heading_command` to the current
  measurement in the destination space (`wind.direction` /
  `wind.true_direction` / `ap.heading`) right after the mode delta
  is confirmed. Same-space transitions (compass↔gps↔nav,
  wind↔true wind) skip the re-anchor. Decision extracted to
  `src/mode-reanchor.ts` with 24 unit tests.

- **Profile selection cannot be overwritten to "default" when opening
  the visor on a fresh device.** The `<select id="profile-select">`
  starts with the DOM-default first option ("default") until the
  authoritative delta lands. A stray change event fired during that
  gap could write "default" to pypilot, overriding the sailor's
  active profile. The visor now refuses to send profile changes
  until it has received at least one authoritative `profile` delta
  from the backend, and skips identity writes.

- **Gust temp-heavy strategy respects manual profile changes.** If
  the sailor picks a different profile during the 30 s temp-heavy
  window, the automatic restore no longer overwrites that choice.
  It fires an advisory notification instead.

- **Runaway pilot defence.** `adjustTarget` clamp tightened from
  573° to 90°. A single adjustTarget above 90° is either a caller
  bug or a corrupt payload; refused at the boundary before it
  becomes an untraceable pypilot sweep. Nudges (max 100° per press)
  and tacks (go through `setTarget` absolute) are unaffected.

### New — Doctor rule set

- **Rule 5: step-response episode analysis.** When ≥3 correction
  episodes closed during the Doctor session's window, high average
  overshoot suggests raising D (+15% or +25% if overshoot > 35%),
  and repeated timeouts flag "AP cannot reach the target — hardware
  authority".
- **Rule 6: downwind roll advisory.** With Roll FF disabled and a
  heel RMS > 5° on downwind engaged samples, Doctor suggests
  activating the Roll feed-forward slider.

### New — Tuning & profiles

- **Three-slider tuning panel (backend).** New endpoints
  `GET/POST /tuning/knobs` map Aggressivity + Understeer/Oversteer +
  Balance-Heading/Rate onto raw P/I/D/DD via `src/tuning-knobs.ts`.
  Identity at (50, 0, 0); all factors clamped to [0.3×, 3.0×]
  baseline. 26 unit tests.
- **Profile metadata.** `GET /profiles/metadata` + `PUT/DELETE
  /profiles/metadata/:name` for tagging each pypilot profile with a
  condition (light/medium/heavy/motor/custom) and free-text notes.
  Persisted via `savePluginOptions`.
- **Profile advisor.** Watches the 1 min KPI window and notifies
  when the boat has been tracking sustainedly badly ("consider a
  more aggressive profile") or over-tightly with high servo duty
  ("consider a less aggressive profile"). Never applies anything;
  emits a `notifications.autopilot.pypilot.profileAdvisor` visual
  banner with 5 min cooldown.
- **Profile change audit log.** New endpoint
  `GET /profile-change-log` shows the last 50 profile transitions
  with attributed source (user / auto-profile / gust-heavy /
  gust-heavy-restore / doctor / external). Answers "who changed my
  profile?" for surprise switches.

### New — Correction episodes + config backup

- **Correction episode metrics.** `src/episodes.ts` detects each
  target-step correction and records step-response metrics
  (rise time, overshoot %, settling time, steady-state error).
  Exposed at `GET /episodes` with a good/acceptable/poor quality
  band. Feeds Rule 5 of the Doctor.
- **Config backup / restore.** `GET /config/export` downloads a
  JSON bundle of plugin options + persistent pypilot settings
  (P/I/D/DD, tack params, servo max_current, etc.). `POST
  /config/import` accepts a bundle and applies it, filtering runtime
  telemetry keys defensively.

### New — Physical control terms

- **Roll feed-forward (off by default).** `src/roll-ff.ts` filters
  the dynamic component of `navigation.attitude.roll` and computes a
  small pre-emptive shift of the commanded heading, gated to
  |TWA|>90°. Currently PUBLISHED at
  `steering.autopilot.pypilot.tuning.rollFf.*` for observation; not
  applied to the pilot yet — a later Rev flips that switch after sea
  trial validates the term. Slider lives at `POST
  /supervisor/config` field `rollFfGain` (0..2).
- **Gust heel-confirmation gate.** The Rev167 gust supervisor now
  cross-checks the AWS jump against a >2° heel change during the
  same 5 s window. A sensor spike that did not physically load the
  boat is suppressed. Falls open when heel data is absent.

### New — Alarms & telemetry

- **Persistent servo error log.** JSONL under the plugin dataDir
  records every servo-* alarm transition with a 30 s peak summary
  of pre-fault telemetry (max A, max °C, min V, max heading error).
  Exposed at `GET /servo-error-log`.
- **Pre-fault trim warnings.** New "info"-severity rules
  `servo-current-trim` (>75% of overcurrent limit) and
  `rudder-range-trim` (>40° absolute) fire *before* the fault-severity
  rules to give the sailor time to trim.
- **Configurable alarm thresholds.** `alarmLowVoltageV` (8..14 V),
  `alarmServoTempC` (40..85 °C), `alarmServoMotorTempC` (40..90 °C)
  now exposed via `/supervisor/config` and threaded through the
  alarm rules per install.

### New — NAV mode observability

- **APB source preview.** `GET /nav/apb-preview` shows the current
  active-waypoint bearing computed both ways — direct `bearingTrue`
  and plotter-provided `steerTo` — plus their divergence. Read-only
  for now; a later Rev may switch to plugin-side NAV mode after sea
  trial validates the preference.

### Under the hood

- 8 new source modules with 177 unit tests (up from 5). All
  additive — no existing endpoint or SK path changed contract.
- Rev sequence 281..297 on branch `feat/blind-batch-sep16`.

## 2.7.5 — 2026-09-15 — Hotfix on 2.7.4 (visor did not load)

**Deprecates 2.7.4.** The restore verdict fix that landed in 2.7.4
declared `const wantMode` twice in the same block scope
(`SyntaxError: redeclaration of const wantMode`) which prevented
`app.js` from loading. This release removes the duplicate and keeps
everything else in 2.7.4 unchanged. If you installed 2.7.4, please
update to 2.7.5.

## 2.7.4 — 2026-09-15 — Async control tightening + uppercase accents

Closes three findings from the external Rev277 review and finishes
the Spanish accent pass across UPPERCASE headers and badges.

### Async control

- **NAV activation can no longer survive a disengage.** `setNavMode`
  now snapshots the engage generation BEFORE `getCourse()` and
  `setMode("nav")`, and bails silently if a disengage arrives during
  either await. A superseded NAV attempt no longer arms the 500 ms
  timer that could have turned a cancelled request into a fresh
  engage. `engage()` also filters "superseded" errors so its own
  fallback into `setState("enabled")` cannot resurrect the cancelled
  intent.
- **Stale target and mode retries can no longer overwrite newer
  ones.** `setTarget` / `setMode` / `adjustTarget` now each bump a
  dedicated generation counter and pass an `isStale()` callback into
  `_setWithRetry`. If a first `setTarget(1 rad)` was still in retry
  when a second `setTarget(2 rad)` succeeded, the first no longer
  wakes up and pushes 1 rad. Same class of guard R01 already applied
  to `ap.enabled`; now it covers all three write paths.
- **Restore verdict actually verifies mode and target.** The 10 s
  poll used to only check `pypilotHealthy` and `engaged`; that let a
  pypilot ignoring the mode / target orders still be announced as
  "restored". Now the verdict also compares `state.mode` against
  the snapshot and `state.target` against it (with a 3° tolerance
  for pypilot's own rounding on the wire) before speaking success.
  A mismatch fires the failure banner with a specific reason
  ("mode did not switch" / "target did not match").

### i18n

- Second Spanish accent pass covering UPPERCASE tokens the previous
  pass missed: `ESTADÍSTICAS`, `HISTÓRICO`, `SESIÓN`, `CONEXIÓN`,
  `CONFIGURACIÓN`, `CATÁLOGO`, `GRÁFICA`, `MÁS RÁPIDA`, `TIMÓN`,
  `ÁNGULO`, `MÁXIMA`, and so on.

## 2.7.3 — 2026-09-14 — Spanish accents restored

The Spanish translation now carries the accents it always should have
had. About 140 previously plain-ASCII words in the ES dictionary and
a handful of hard-coded strings in the Info modal placeholders now
render as `Configuración`, `Conexión`, `Timón`, `Ángulo`, `Sesión`,
`Grabador de sesiones de navegación`, `Versión pypilot` and so on.
No functional change.

## 2.7.2 — 2026-09-14 — Registry score bump

No code change vs 2.7.1. Adds a smoke test suite (Node built-in test
runner, no extra devDependencies) so `npm test` passes for the Signal K
Plugin Registry, and clears a `high` `npm audit` finding in a
transitive dependency. Together these lift the plugin's registry
score by ~45 points.

## 2.7.1 — 2026-09-14

Sea-trial release. Big reliability upgrade after intensive on-water
testing on Tunatunes.

### New features

- **Trip Recorder** — every outing is auto-recorded via
  `navigation.state`. Setup → Trips shows 17 KPIs, an OpenSeaMap
  trace coloured by SOG with markers on peak gust, peak SOG, min
  voltage and every detected tack, and lets you share the outing as
  a portrait PNG report card or as WhatsApp text.
- **Reconnect Restore banner** — when the link with pypilot dies
  while the AP is engaged, the visor takes a snapshot of your target
  and mode. If the link is back between 20 s and 5 min later, a
  Yes / No banner offers to re-engage the same target. Success is
  announced only after pypilot actually confirms.
- **Watchdog with core-alive detection** — the visor now
  distinguishes a live `pypilot_web` with a dead pypilot core. AP
  controls grey out, the "pypilot disconnected for N seconds" voice
  alert fires, and the green "pypilot operational" toast greets you
  when the core is really back.
- **Faster offline / online detection** — dead-pypilot detection
  improved from ~10-14 s to ~5-6 s; reconnect detection improved
  from ~4-8 s to ~1-3 s.
- **Persistent Tack history** — every tack stored on the device
  with pre / post TWS, AWA, SOG and recovery time to 95% of pre-tack
  speed. Filter by day range with best retention and fastest
  recovery highlighted.
- **Gust marker overlay** — leaves a ghost `A` arrow at the peak
  wind speed for 10 s.
- **Bottom bar rudder-or-heel switch** — the big-number bar on the
  Control tab can show rudder angle or boat heel.
- **Concentric Target + Wind arrows** — three arrow pieces on the
  rose interlock into a droplet when target ≡ AWA ≡ TWA; open into
  V-notches with a colour tick when they drift. (Feature previously
  called "Gota Chain", renamed for clarity.)
- **Full instructions inside the Info modal** — new section that
  walks through every tab and gesture, in English and Spanish.
- **Global `allowWrites` gate** — the plugin's HTTP routes, the
  Autopilot API v2 provider and the KIP action / switch handlers
  all honour the same toggle. A read-only install is really
  read-only from every angle.

### Critical bug fixes

- **Silent success on offline writes** — writes to a dead pypilot
  socket used to silently report success, so the visor could claim
  the AP was engaged while the boat drifted. Writes now confirm
  end-to-end before the UI accepts them.
- **Phantom AP re-enable after reconnect** — a stale engage retry
  could re-enable the AP after you had explicitly disengaged. Fixed
  with a generation counter that cancels superseded orders.
- **False "healthy" with a dead pypilot core** — a live
  `pypilot_web` pong used to keep the "healthy" flag on even when
  pypilot itself was dead. A sticky core-offline flag now blocks
  writes and greys the UI until real evidence from the core arrives.
- **Restore banner announced "restored" before pypilot confirmed**
  — the visor used to speak success on the HTTP 200 alone, seconds
  before spotting that pypilot never actually engaged.
- **Spanish leaking into English mode** — several dynamic strings
  (Trip card, Tack log, menus, WhatsApp caption) rendered in Spanish
  regardless of the active language.

Many small bugs also fixed across the visor, autopilot provider and
Signal K integration.

## 2.7.0 — 2026-09-14 — Superseded by 2.7.1

Same feature set and code as 2.7.1. Release notes were rewritten in
2.7.1 in user-facing language.

## 2.6.0 — 2026-09-10 — Trip Report first cut

First cut of the Trip Recorder (auto-record via `navigation.state`,
17-KPI grid, OpenSeaMap trace, PNG report card, WhatsApp share).
Gust marker and gust strategy tuning. Reload-race fix so gain and
calibration sliders always reflect real pypilot values.

## 2.5.2 — 2026-09-10 — Session-recorder containment

Contains a rebound bug that opened one JSONL file per engage
flicker: 8 s engaged-debounce, short-session discard on close, plus
bounce diagnostics exposed on `/session-recorder/status`.

## 2.5.1 — 2026-09-09 — README bilingual

Bilingual README update. No code change.

## 2.5.0 — 2026-09-09 — Race helpers

Tack countdown, post-tack stats, persistent tack log, Smart Pilot
"auto-brain" (auto profile by wind + gust strategy + auto-disengage
on lost authority). Info modal safety notice.

## 2.4.1 — 2026-09-08 — TWS alt paths, watch focus cut, popup polish

Support for alternative TWS paths, watch-focus reduction on the
Pi Zero W, redesigned rose colour palette, popup header + close
button consistency.

## 2.4.0 — 2026-09-07 — Dynamic watches, session recorder, log capture, plain-language gain help

Dynamic watch focus (per Sean D'Epagnier's advice), navigation
session recorder + shared-advice loop, Pi Zero log capture over
SSH, plain-language help on every gain slider, alarm engine and
Doctor now speak the user's language.

## 2.3.0 — 2026-08-31 — Chart hover, Tune fork, Setup chips

Chart hover-freeze, per-slider ↺ restore, first-change profile-fork
prompt, live status chips on every Setup tile, Doctor Hide / Discard
buttons that stay visible.

## 2.2.1 — 2026-08-24 — Screenshots on the NPM page

Docs-only: embed screenshots in the README so they render on the NPM
website.

## 2.2.0 — 2026-08-24 — Intelligence layer over pypilot

The release that turned the plugin from a UI into a **layer of
intelligence over pypilot**: Head-to-wind ("Aproado") pseudo-mode,
telemetry historian + Chart tab, Sensor Quality, Servo Health, Alarm
engine, Pre-departure Autopilot Check, Pypilot Doctor with profile
fork, Setup as a launcher grid, interactive SSH console, full
RangeSetting sliders in Calibration, first swap of Target + Wind
arrow shapes, full i18n audit across EN / ES / DE / FR.

## 2.1.0 — 2026-08-10 — Race + Info + config export

Race timer tab, Info tab with quick-start, config export / import
via Web Share, minor UI polish.

## 2.0.4 — 2026-07-30 — Infinite reconnect

Socket reconnection attempts uncapped so long outages recover
without a plugin restart.

## 2.0.3 — 2026-07-28 — Access request flow

Signal K access-request flow reworked so admins approve the visor
once and it just works.

## 2.0.2 — 2026-07-25 — Wind corner display

Preference for AWA / TWA corner display; auto-follows AP mode when
unset.

## 2.0.1 — 2026-07-23 — Rose colours

Rose colour palette refined. Minor visual fixes.

## 2.0.0 — 2026-07-20 — Signal K path rewrite (breaking)

**Breaking release addressing feedback from Sean D'Epagnier**. Every
pypilot key now maps 1:1 to `steering.autopilot.pypilot.<key>`
verbatim — no more hand-picked renames or unit conversions.
Setup → Emergency ships the restart triad (`restart pypilot_web` /
`RESTART pypilot` / `reboot Pi`), each guarded by a helm-manned
confirmation modal. Debug console with SSH-based preset diagnostics.

## 1.0.0 — 2026-06-12 — Initial release

First public release. Touch webapp, compass rose, Tune tab with
gain sliders, Setup with LAN scan and manual host, initial Signal K
path publisher.
