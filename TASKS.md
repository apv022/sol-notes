# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Notes · record and play voice memos

Repo apv022/sol-notes. Own ui/, test/ and only if necessary attachment handlers and their Go tests. Review ui/app.js attach(), ui/md.js, actions.go actAttach, serve.go and notes.attach in app.json. No cloud speech APIs, model downloads or shell changes.

First deliver record → review → attach → play. Use an explicit Record button and request microphone access only from that gesture. Detect secure context, MediaRecorder, supported MIME types and getUserMedia. Show elapsed time and unambiguous Stop and Discard controls. Stop every media track and revoke object URLs on cancellation, failure and teardown. Never record on load or in the background. If permission is denied, recording is unavailable or the Android host lacks microphone support, show a useful explanation and keep audio file import usable.

Use existing blob upload and notes.attach. Preserve real MIME and extension. Never force audio into image syntax. Use a portable relative Markdown link and safe local playback with native controls, no autoplay, external fetches or arbitrary embedded HTML. Keep edits and cursor position. If the note changes, is deleted or renamed while recording or saving, avoid attaching to the wrong note. Disallow duplicate saves. Show a recoverable failure. Test large files over the inline limit, duplicate names, incomplete uploads, denied mic, unsupported codecs, keyboard, interrupted recording and reopening after sync. Use synthetic clips only.

Keep transcription a separate follow-up. Return a short interface proposal for local, opt-in streaming transcription with provisional text, editable final text and audio retained if transcription fails. APV wants on-device recognition. Codex owns Android permission handling, provider selection and model distribution. Never bundle a speech model in this task.
