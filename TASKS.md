# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Physical beta 8 Notes sync smoke

APV confirmed Notes synced in both directions between phone and laptop on Dec 13. This does
not close the Android microphone bug or verify simultaneous peer edits.

## Beta 9: name new notes and recordings

- [ ] Let the user enter an optional title for a new note or voice recording without blocking
  quick capture. If it is blank or whitespace, use the item's local creation date and time.
  Keep the generated title stable through edits and sync, allow renaming later, and keep
  filenames safe and collision-free. Do not rename existing notes or recordings.
- [ ] Test custom titles, blank titles, two creations at the same time, and rename after sync.
  Apply the same convention to any future standalone recorder.

## Beta 9: simplify the phone header and select notes like Files

APV found the Notes editor's top ribbon crowded on the actual beta 8 phone, even though it
fits in narrow browser fixtures. Keep Back, the Sol switcher, and the main editing action
easy to reach. Put Pin and occasional actions in More; keep recording and preview reachable
without a row of always-visible controls. Leave the desktop layout alone unless testing finds
a specific problem.

- [ ] Add Files-style selection to the **note list**, not to text in the editor. Long-press a
  note to enter selection on mobile, then tap to toggle. Preserve normal tap-to-open and
  vertical scroll. Show a compact count, Done, and relevant bulk actions only while selected.
- [ ] On desktop support Ctrl/Cmd-click toggles, Shift-click range, keyboard focus, Escape to
  clear, and Enter to open the focused note in normal browsing. Keep normal editor shortcuts.
  Start with Move and Delete using the existing note actions; confirm destructive counts,
  report partial failures, and revalidate selection after filters or sync change the list.
- [ ] Verify on the real Android APK plus desktop keyboard. At 320 and 360 px, check one easy
  route to the Sol switcher, editing and preview still usable, no overflow, long-press without
  stealing a scroll, and Back first exits selection without losing an edit.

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

- [ ] **Beta 8 Android: misleading microphone-in-use error.** APV tapped Record in Notes
  after ending the Dot call and closing other apps; Notes still said the microphone was in
  use by another app. Android App info showed Microphone was allowed, and no active mic
  indicator appeared before the attempt. Other-app ownership is not established. The recorder currently maps
  NotReadableError, AbortError and TrackStartError to the same busy message. Reproduce on a
  physical Android device in the Sol APK after a fresh launch and after ending a call;
  distinguish OS mic access, WebView permission, capture startup and unreleased tracks.
  Capture only the error name and lifecycle in diagnostics, never record or log audio without
  consent. Verify record/stop/attach/play, a genuine mic conflict, and recovery afterward.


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
