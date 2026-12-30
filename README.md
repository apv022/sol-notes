# Notes

Markdown notes that are plain `.md` files in `<SOL_FILES>/Notes/`. Files syncs them between
devices and merges or conflicts concurrent edits; Notes never syncs anything itself. Spec context:
[design/apps/FILES.md](https://github.com/apv022/sol/blob/main/design/apps/FILES.md). Manifest: [app.json](app.json).

Write a checklist in **Notes** and link a second note with `[[Places]]`. The desktop preview shows the link and the list together. On a phone, switch between Edit and Preview.

<p align="center">
<a href="docs/tour/sol-notes-dark.webp"><img src="docs/tour/sol-notes-dark.webp" alt="Lisbon plan in Markdown beside its preview" width="75%"></a>
<a href="docs/tour/sol-phone-notes-dark.webp"><img src="docs/tour/sol-phone-notes-dark.webp" alt="Editing the trip checklist on a narrow screen" width="21%"></a>
</p>

*Bundled with [Sol 0.3.42](https://github.com/apv022/sol/releases/tag/v0.3.42). Desktop and phone-width browser views use synthetic data and a local build with loopback app connections.*

## Module integration

- Entry point: `notes.New(api, notes.Config{...})`, then `Run(ctx)` or `Start(ctx)` + `Handler()`.
  `SOL_FILES` is the synced folder, `SOL_APP_DATA` holds only the pin list.
- The index (titles, tags, links, full-text with prefix match) lives in memory and is rebuilt from
  the files at startup; inotify (Linux) or a 10 s scan keeps it fresh.
- Links are by name: `[[Name]]` matches a file name, then a `# Title`, case-insensitively;
  `[[Folder/Name]]` matches a path. `notes.move` rewrites links to a renamed note (option
  `rewrite_links`, default on; code is never touched). Moving a folder does not rewrite path links.
- "New note" makes `Untitled.md`; leaving the note renames it after its first `# heading`
  (`notes.tidy_names`, which only ever renames `Untitled*` files, so a name you chose is kept).
- The UI hears about changes from `GET /changes`, a server-sent event stream of the index
  revision (pushed on every change, never polled).
- Images and files go to `attachments/` next to the note (`notes.attach`, up to 3 MiB; the UI shrinks big photos).
- Voice memos (`ui/voice.js`): Record asks for the microphone only on that tap; Stop, listen, then
  Attach (or Discard). The clip goes up as a blob and through `notes.attach` under its real type
  (`.webm`, `.ogg` or `.m4a`) as a plain relative link, and the preview plays local audio links
  with native controls. Where recording isn't possible, an audio file can be imported instead.
- In the Sol Android app, recording is done by the app itself (`ui/native-rec.js`, the shell's
  microphone foreground service): it keeps going with the screen off, in other apps or with Notes
  closed, until Stop in Notes or on the notification, and Notes picks the take up again when it
  reopens. Two quality targets: 128 kbps (default) and 256 kbps.
- Voice Notes tab (`ui/memos.js`): recordings in `voice-notes/`, newest first, with name, day and
  length; a big round Record button with a live waveform while recording; a player with a
  waveform you can tap or drag to seek, back/forward 15 s, Rename and Delete (`notes.delete_recording`).
  Phones open the player in the row, wide screens in the main pane.
- Pins are per device (in app data), so they do not touch the files.
- The Markdown renderer (`ui/md.js`) escapes all raw HTML; entities like `&copy;` are shown as typed.

## Try the UI without a daemon

```sh
go run ./cmd/notes-dev      # http://127.0.0.1:8788/, seeded temp folder (printed)
```

Edit a file in the printed folder with any editor and the open note updates (or shows a banner if
you have unsaved changes).

## Tests

```sh
go test -race ./     # Go tests
make browser-test
```
Extracted from [Sol](https://github.com/apv022/sol/tree/22f7656/apps/notes). Run make check and make browser-test here. Sol selects the bundled revision in its go.mod.
