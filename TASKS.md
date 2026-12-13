# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Notes · voice memos: checks still pending

The first flow is in (ui/voice.js, ui/app.js, serve.go audio types, test/voice.test.js,
TestAttachAudio): Record → Stop → review (listen, Discard, Save file) → Attach → play in the
preview, with audio import as the fallback. What is not yet verified:

- **make browser-test: not run.** The cloud machine it was built on has no Firefox (browsertest:
  `no browser found`). The same suites ran under jsdom with a scratch runner instead: PASS 32
  (md 9, voice 22, plus the top-level check). Run `make browser-test` on a machine with Firefox.
- **Android hardware recording: pending.** Sol v0.2.0-beta.6's Android app declares no
  RECORD_AUDIO and its WebChromeClient has no onPermissionRequest, so in the phone app Record
  shows the blocked-microphone message and audio import (file chooser) is the way in. Codex owns
  that: request RECORD_AUDIO from the Record tap's permission request and grant
  RESOURCE_AUDIO_CAPTURE only to the Notes origin. Then on a phone: record 10 s, switch notes
  mid-recording (mic indicator goes off, clip waits for its note), attach, reopen after sync on
  another device and play; deny the permission once and check the message and import.
- Desktop browsers: record/stop/attach/play by hand in Firefox and Chromium (notes-dev).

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
