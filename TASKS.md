# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Phone layout verification

Hold publication until APV confirms Sol 0.3.37 on the Pixel. The compact
phone header and idle recorder recovered 112 CSS pixels for the clip list
in light and dark Chromium at 320, 412 and 456 px with synthetic insets.
On the phone, check status and gesture clearance, open a note, switch to
Voice Notes, change quality, record, stop, play and discard a test take.
No API or storage change. Include this revision in the next Notes pin.

## Cancel during microphone permission and waveform seeking

The synthetic shell reproduced a stale Recording screen after Cancel followed
by a late permission grant. The pending start now handles its own reply and
discards that take before another start. A second pointer could also jump or
end a waveform seek. Only the initiating pointer now controls it until release,
cancellation or lost capture. Existing ±15 second controls and the standalone
tab are already implemented. Local transcription is a separate feature.

Pin this app revision with the existing recorder interface. No SDK change.
On Android, cancel while permission is pending, allow, verify capture stops,
retry, stop and scrub with a second finger. Check denial and lock-screen
recovery separately. Physical capture and paired playback remain unverified.

## Voice Notes: Android background recording, skip and quality: phone check pending

Done in code (Dec 17), no physical phone run yet. In the Sol Android app, Record hands capture to
the shell's microphone foreground service (apv022/sol `NotesRecorder`, bridge `SolAndroid.rec*`,
ui/native-rec.js): the take keeps going with the screen locked, in other apps and with Notes
closed, until Stop in Notes or on the notification. It is written to the phone's no-backup
storage as it is captured (Ogg Opus 48 kHz mono on Android 10+, AAC ADTS on 8–9, synced every
5 s), never buffered in page memory. Reopening Notes calls `voice.resume()`: a running take comes
back with its real elapsed time, a finished or cut-off one comes back for review. Stop uploads the
file once into the blob store (streamed by the shell) for review; Save calls the same
`notes.recording` / `notes.attach`, then `recAccept` deletes the phone copy. A take cut off by a
force-stop, reboot, revoked microphone or crash is repaired to its last whole page and offered
with the reason; Android muting the microphone (a call) is recorded as gaps and named in review.
The mic is never restarted by itself (START_NOT_STICKY). Desktop and browsers keep MediaRecorder,
with a labeled keep-screen-awake fallback held only while recording (released on Stop, Discard,
error; never used with the Android recorder). Skip: seeks no longer pin to 0 while the length is
unknown (fresh WebM clips and undecoded files); the player probes Chromium WebM for its length,
takes known length and bars from the Android take, and never decodes files over 24 MB (a 60-min
take used to be decoded whole). Quality: exactly two targets, Standard 128 kbps (default) and
High 256 kbps, picked under the record button and stored per device for new takes; review shows
target and measured kbps. Existing takes are untouched.

Checks: `make check` pass; `make browser-test` 85/85 in headless Chromium (13 native recorder
tests with a fake shell, 3 skip/decode/sheet tests, the rest unchanged). Chromium MediaRecorder
measured 129 kbps at 128k and 256 kbps at 256k (10 s synthetic tone and noise). Synthetic Ogg
scans in Sol's Android tests: 20 min 19.4 MB / 38.6 MB, 60 min 58.1 MB / 115.8 MB at 128 / 256.

App-side recovery follow-up on ba151cb. Notes checks the live service again on return,
opens a pending standalone take on a fresh launch without a note route, and lets the user retry
Stop if the shell still reports capture after five seconds. Permission errors stay on the
recording sheet. With notifications disabled it directs the user back to Notes. Review names
gaps even on normal Stop and offers Save for recovered audio. A missing blob can be uploaded
again from the retained take. Returning to Voice Notes refreshes files, and reopening a large
file passes its byte size to the player's decode limit.

- make check (22 Go tests) and 91 Chromium checks. Synthetic bridge tests include 20 and 60
  minute state fixtures, not real elapsed capture. Chromium 156 via notes-dev and memsol at
  320/360 px with simulated Android state, denied then allowed microphone, missed Stop and
  force-stop recovery, paused +15 s and playing −15 s, Save, reload and replay. Two synthetic
  40 s Ogg files matched byte for byte (645565 and 1287886 bytes, 129 and 258 kbps including
  container overhead). Browser MediaRecorder with fake input also saved and replayed WebM at
  both settings. A local file added while away appeared on return. No physical notification,
  lock, service recovery or paired sync was exercised. Sol must pin the tested app revision
  and verify the notification and recovery on Android.

Relay and retry follow-up on f9b6f29. A short blob ending at clean EOF previously became a
truncated recording. Notes now verifies its SHA-256 before rename. The recorder marks repeated
same-name saves of the current take with the optional notes.recording retry flag. They reuse a
matching file after a lost reply, while independent saves keep their numbered names.

- make check, 24 Go tests and 71 Chromium checks excluding the Android fixture suite.
  In Chromium with two paired memsol people and separate Notes roots, a 20-minute synthetic
  mono Ogg (256 kbps target, 38,613,206 bytes) entered through voice.js take/save. The test
  dropped the first successful reply, released the blob, retried and reuploaded once. The peer
  could not fetch while the host was offline. After reconnect the test relayed the shared
  blob with notes.recording, disconnected and released the host blob again, reopened the peer
  and played from 10:00 with +15 s. One matching file per root. This exercises SDK blob
  sharing and local retention. The Files transport and physical Android lifecycle remain open.
- [ ] Sol review should record the exact Notes pin, APK and desktop builds, Android version and
  hardware. With a synthetic source, disconnect the paired laptop before Save, reconnect for
  Files sync, compare file count, byte length and SHA-256 on both ends, then take the phone
  offline and relaunch the laptop to seek and replay. Expect one complete recording, no
  duplicate or partial file. Repeat after interrupted capture using the checks below.

- [ ] On a Pixel with the new APK: Record, lock for 20 min, Stop from the notification with
  Notes in the background, reopen, play beginning/middle/end, ±15 s while paused and playing and
  near both ends, seek, Save, check it syncs to the laptop. Repeat for 60 min at High; note file
  size, measured kbps on the review line, and any audio gaps.
- [ ] Mid-take: switch apps and come back (clock continues), close Notes and reopen (same take),
  take a phone call (gap named in review), revoke the microphone in Settings (take offered with
  the reason), force-stop Sol (take recovered on next open, not restarted), Discard from Notes.
- [ ] Notifications denied on Android 13+: recording still works, only the notification is
  hidden. Repeated Start/Stop taps start one take.

## Physical beta 8 Notes sync smoke

APV confirmed Notes synced in both directions between phone and laptop on Dec 13. This does
not close the Android microphone bug or verify simultaneous peer edits.

## Beta 9: phone header and list selection: APK check pending

Done in code (browser-tested, plus a scripted run of the real app against notes-dev in headless
Firefox; no device): phone header at 400 px and narrower is Back, Sol switcher, Aa, More
(Preview/Edit, Pin, Record live in More); list selection after sol-files: long press (450 ms)
enters, tap toggles, compact bar (count, Move, Delete, Done), Ctrl/Cmd-click, Shift-click,
Space, Ctrl/Cmd+A, Escape; plain click or Enter opens and ends the selection; delete confirms the
count; partial failures stay selected; selection is revalidated on every list redraw (filter,
search, sync); Back (history entry pushed on long press) leaves selection first.

- [ ] On the real APK plus a desktop keyboard: at 320 and 360 px, long press does not steal a
  vertical scroll (scroll a long list starting on a row), no text-selection handles or system
  context menu appear on a long press, Back leaves selection first without losing an unsaved
  edit, the Sol switcher is one tap, Preview/Edit under More works. Known: opening a note with
  Enter while in touch selection leaves one extra history entry (one harmless extra Back).

## Beta 8: phone editor launcher

The editor header uses the shared Sol switcher when the sidebar is hidden; on narrow screens
the Edit/Preview control moves to a second row instead of shrinking touch controls. New
320 and 360 px assertions passed in Chromium (38/38) and Firefox. Firefox still reports the
same CSP warning as the clean baseline; this change does not relax the policy. Native
Android Back and launch remain unverified. Not pushed or pinned.

## Notes · quiet UI: phone check pending

Done 2026-12-13 (desktop browser simulation only, headless Chromium; no emulator, no device):
the list is plain (flat rows, hairlines, soft fill for the open note, folder line only inside a
folder); the folder/tag chips sit behind "Filter" (a filter that is active shows "Clear filter");
the formatting toolbar (bold ... attach, Record) sits behind the "Aa" button in the note header and
Escape returns focus to it; Ctrl+B/I/K/E, Ctrl+Shift+L and Ctrl+Alt+1-3 work with it closed. Header fits
at 320px (back is icon-only under 400px). Voice flow unchanged: Aa → Record → Stop → Attach → player.
Playbook checklist.html walked: flat surfaces, accent only for the open Aa state, focus and the
primary New note action; no glass, no pill-on-everything, no decorative outlines.

- make check: 20 Go tests pass. make browser-test (SOL_BROWSER = headless Chromium wrapper
  dropping the Firefox flags): PASS 36 (33 before + 3 in test/quiet.test.js: nothing but the list
  until asked for, Aa/Escape, no overflow at 320px).
- Manual phone checks still to do: Aa and Filter taps on the APK, soft keyboard with the toolbar
  open (toolbar stays above the keyboard?), Back button closes the editor (not the toolbar),
  record/attach after the toolbar was closed, 200% zoom.

## Beta 8: native Notes voice memos on desktop and Android

- [ ] **Beta 8 Android microphone error (code done, APK check pending).** Notes no longer maps
  NotReadableError/AbortError/TrackStartError to "in use by another app": it says it could not
  start the microphone (another app only as one possible cause) and shows `Details: <ErrorName>
  while <step>` (steps: getUserMedia, recorder-create, recorder-start, recorder, track-ended; no
  audio, no message text). Permission, no-device, capture, format and recorder failures each have
  their own message; every path stops all tracks; a retry after any failure works (browser tests
  with stubbed getUserMedia). Sol is adding MODIFY_AUDIO_SETTINGS to the manifest, which should
  be the real cause. On the APK after that manifest: fresh launch, Record, expect recording; on
  an old build expect the new wording and `NotReadableError while getUserMedia`; then genuine
  conflict (start a call, Record) and recover after ending it.

- [ ] In the bundled Sol Notes on both desktop and Android, open a note and record with its own microphone control: Record → Stop → review → Attach → play. No external recorder or manual import on the happy path. Verify desktop in the actual Sol shell, not just a standalone browser demo.
- [ ] Test microphone deny/allow, discard, and switching notes mid-recording. Capture starts only on Record, stops on exit and never attaches to the wrong note. Record on the laptop and play on the paired phone, then record on the phone and play on the laptop after sync. Use synthetic audio and record exact builds and devices tested.

## Notes · voice memos: Android check still pending

The first flow is in (ui/voice.js, ui/app.js, serve.go audio types, test/voice.test.js,
TestAttachAudio): Record → Stop → review (listen, Discard, Save file) → Attach → play in the
preview, with audio import as the fallback.

Checked on 2026-12-13 (cloud machine; Firefox can't be downloaded there, so browsertest ran with
`SOL_BROWSER` pointed at a small wrapper that drops the Firefox-only flags):

- make check: gofmt, vet (linux, darwin), go test -race: 20 Go tests pass, 0 fail.
- make browser-test: PASS 33 (md 9, voice 23, plus the top-level check) in headless Chromium
  158, in QtWebEngine (Blink) and in WebKitGTK. A deliberately failing assertion made each run
  fail, so the suites really ran in the engine.
- The real app (notes-dev) in headless Chromium with its fake microphone: the mic is untouched
  until Record; record 1.6 s → Stop → review player → Attach inserts the link on its own line
  after the caret's line with the text intact; the file is served as audio/webm inline; the
  preview player plays it with the right length, also after switching notes and back; no mic
  track is left live; switching notes mid-recording releases the mic and attaches nothing; a
  getUserMedia that can't ask for permission shows the can't-use-microphone message with import.
- Fixed by that run: Chromium's recordings carry no duration, so players showed no length or
  seek bar (fixDuration finds it once); NotSupportedError now gets a plain message.
- Still to do: run `make browser-test` once in real Firefox, and record/attach/play by hand in
  desktop Firefox.
- **Android hardware recording: pending.** Sol v0.2.0-beta.6's Android app declares no
  RECORD_AUDIO and its WebChromeClient has no onPermissionRequest, so in the phone app Record
  shows the blocked-microphone message and audio import (file chooser) is the way in. Codex owns
  that: request RECORD_AUDIO from the Record tap's permission request and grant
  RESOURCE_AUDIO_CAPTURE only to the Notes origin. Then on a phone: record 10 s, switch notes
  mid-recording (mic indicator goes off, clip waits for its note), attach, reopen after sync on
  another device and play; deny the permission once and check the message and import.

Known limits: a note moved to another folder while its memo uploads keeps the file in the old
folder's attachments (the link would then point there); a recorder that reports a format Notes
can't name keeps the clip for Save file only.

## Voice Notes look like a voice memo app: phone check pending

Done 2026-12-15 (headless Chromium on the cloud machine, fake microphone; no device): the Voice
Notes tab is a list of recordings (name, Today/Yesterday/weekday/date, length) with one big round
red Record button docked at the bottom. Recording opens a sheet with the clock to tenths, a live
waveform from the recorder's own stream (no second getUserMedia) and a square Stop; after Stop the
clip can be played, named, saved or discarded. The player decodes the file for a waveform
scrubber (tap, drag, arrows/Page/Home/End) and its true length (fixes WebM with no duration),
with back/forward 15 s, Rename (dialog, not prompt()) and Delete (confirm, new
notes.delete_recording, destructive, approval agents). notes.recordings also returns items with
size and mtime, newest first; files is unchanged. Phones expand the open row; wide screens show it
large in the main pane. In-note memos (Aa > Record) are unchanged.

- [ ] On the APK at 320 and 360 px: Record > Stop > Save, the live waveform moves, the player
  scrubs by drag without scrolling the list, Delete asks first, dark mode.

## v0.3.0 sweep · dedicated Voice Notes tab

- [x] Add a **Voice Notes** tab next to **Notes**. Put a one-tap Record action on the tab; no note to open and no Aa menu. Keep inline audio attachments as a separate workflow.
- [x] Store recordings as user-owned files in the synced Notes folder under `voice-notes/`. Each recording is a standalone entry with playback and optional naming (creation date and time when blank; rename later). Target MP3 output; if the recorder produces another codec, encode locally or keep the actual format and matching extension. Never make the user create a Markdown note to save a recording.
- [ ] Offer optional on-device Whisper-style transcription for saved recordings, building on the local transcription task below. No audio goes to a cloud speech API. Unavailable, failed, or canceled transcription must not block recording, saving, or playback.
- [ ] Verify one-tap record, playback after relaunch, and sync/playback on a paired device, including a physical Android device. Keep the existing Android microphone issue open until verified there.

## Notes · local transcription (follow-up, not started)

APV wants on-device recognition only: no cloud speech APIs, no model bundled in this repo. Codex
owns Android permission handling, provider selection and model distribution. Proposed interface,
for review before any code:

- Opt-in per device (a setting, off by default); the Record panel shows "Transcribe" only when a
  local provider reports ready.
- Provider (supplied by Sol, not Notes): `start({lang}) → session`, `session.push(pcmChunk)`,
  events `partial {text}` (provisional) and `final {text, from, to}`, `session.end()`,
  `session.cancel()`. Notes feeds it the same stream it records; no network.
- UI: provisional text shown greyed under the clock while recording; after Stop, the final text
  is editable in the review panel and inserted under the audio link as a quote block on Attach.
- Failure or cancel never touches the audio: the clip is attached as now and the text is dropped
  (or kept as typed). The audio stays the source of truth.

## v0.3.0 verification on 6042dca plus standalone recording

Voice Notes uses the existing microphone diagnostics and saves individual files in voice-notes/ with their actual audio extension. Blank titles use the local recording time. Rename keeps the extension. No Markdown or cloud service is required. make check passed, including TestStandaloneRecording, and 58 isolated browser tests passed with synthetic audio. Physical mic capture, paired playback after relaunch and optional local transcription remain open. No cloud fallback.

Sol v0.3.0 db3a095 includes 1fa64ca. Local browser suite passed. Bundled updates dispatch from main to Sol. Workflow lint passed. Hosted dispatch awaits SOL_DISPATCH_TOKEN. No separate app tag.

## Signed Latest bundle checks

Owner pushes to main that touch imported Go sources, module metadata, app.json or ui/ must pass make check before notifying Sol. Manual runs only test the app. Local make check and actionlint passed. Add SOL_DISPATCH_TOKEN to this repo’s protected bundle-dispatch environment secrets (main branch only) for live bundle-changed dispatch (apv022 identity, Contents write on apv022/sol only). Verify the next product push updates Sol’s pin.
- Firefox release check: synthetic waveform taps now record the pointer-capture request
  without asking Firefox to capture a nonexistent hardware pointer. All 85 browser
  tests and make check passed. Only the test fixture changed.

- Browser voice memo retry: reuse the uploaded blob after an attachment failure; if the blob is missing, upload it again. make check and 86 Firefox checks passed; physical Pixel recording remains open.
