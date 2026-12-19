// Tests for recording through the Sol Android app's own recorder (ui/native-rec.js and the native
// path of ui/voice.js): a fake shell stands in for window.SolAndroid and NotesRecorder, with
// synthetic takes. Real capture with the screen locked can only be checked on a phone.
import { test, assert } from '../../../ui/kit/testing.js';
import { createNative, START_ERR, CUT } from '../ui/native-rec.js';
import { createRecorder, renderPanel, QUALITY, qualityBps, measuredKbps, MSG, qualityText, recordingNote } from '../ui/voice.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const HASH = 'sha256:' + 'b'.repeat(64);

/**
 * A shell that behaves like SolWeb's bridge over NotesRecorder: one take at a time, events as
 * CustomEvents on win, the take outliving any page (and any recorder) until Stop or Discard.
 */
function fakeShell(opt = {}) {
  const win = new EventTarget();
  win.setTimeout = (f, ms) => setTimeout(f, Math.min(ms, 50));
  win.clearTimeout = (t) => clearTimeout(t);
  const log = { starts: [], stops: 0, discards: [], accepts: [], uploads: [], visible: [] };
  let take = null, clockMs = 0;
  const fire = (name, detail) => win.dispatchEvent(new CustomEvent(name, { detail }));
  const json = () => (take ? { ...take, elapsed: take.phase === 'recording' ? clockMs : take.duration } : { phase: 'idle', error: '' });
  const shell = {
    win, log,
    advance(ms) { clockMs += ms; },
    /** Ends the take as the notification's Stop (or Android) would, with no page listening needed. */
    finish(extra = {}) { if (!take) return; take = { ...take, phase: 'finished', duration: clockMs, bytes: Math.round((clockMs * take.bitrate) / 8000), ...extra }; if (!opt.suspended) fire('sol-recorder', json()); },
    get take() { return take; },
    bridge: {
      recAvailable: () => opt.available !== false,
      recStart(bitrate, ctx) {
        log.starts.push([bitrate, ctx]);
        if (take) return false;
        setTimeout(() => {
          if (opt.deny) { fire('sol-recorder', { phase: 'idle', error: 'denied' }); return; }
          clockMs = 0;
          take = { id: 'f'.repeat(32), phase: 'recording', ext: 'ogg', mime: 'audio/ogg', ctx, reason: '', error: '', bitrate, started: Date.now(), bytes: 0, duration: 0, interrupted: false, live: true, level: 0.4, gaps: [] };
          fire('sol-recorder', json());
        }, 1);
        return true;
      },
      recState: () => JSON.stringify(json()),
      recLevel: () => (take?.phase === 'recording' ? 0.4 : 0),
      recStop() { log.stops++; if (take?.phase !== 'recording') return false; setTimeout(() => shell.finish(), 1); return true; },
      recDiscard(id) { log.discards.push(id); if (!take || take.id !== id) return false; take = null; fire('sol-recorder', json()); return true; },
      recAccept(id) { log.accepts.push(id); if (!take || take.id !== id || take.phase !== 'finished') return false; take = null; fire('sol-recorder', json()); return true; },
      recBars: (id, n) => JSON.stringify(take && take.id === id ? Array.from({ length: n }, (_, i) => (i % 5) / 5) : []),
      recUpload(id, name) {
        log.uploads.push([id, name]);
        if (!take || take.id !== id || take.phase !== 'finished') return false;
        const fails = !!opt.uploadFails, size = take.bytes;
        setTimeout(() => fire('sol-recorder-upload', fails ? { id, error: 'disk full' } : { id, hash: HASH, size }), 1);
        if (opt.uploadFails && opt.uploadFails !== 'always') opt.uploadFails = false;
        return true;
      },
      recNotifications: () => true,
      recVisible: (on) => log.visible.push(on),
    },
  };
  return shell;
}

function recorder(shell, over = {}) {
  const calls = [], views = [];
  const native = createNative(shell.bridge, shell.win);
  const rec = createRecorder({
    secure: true, native,
    putBlob: async () => { throw new Error('the native path never uploads from the page'); },
    async call(a, args) { calls.push([a, args]); return { markdown: `[${args.name}](attachments/${encodeURI(args.name)})` }; },
    insert: () => true,
    setInterval: () => 1, clearInterval() {},
    setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 50)),
    onChange: (v) => views.push(v.phase),
    quality: () => 128000,
    startText: (c) => START_ERR[c] || START_ERR.start,
    nativeText: (st) => (st.interrupted ? CUT[st.reason] || CUT.unknown : st.error) + ' kept',
    ...over,
  });
  return { rec, calls, views, native };
}
const until = async (f, ms = 500) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timed out'); await tick(2); } };

test('native: no shell, an older shell, or a shell without a recorder means the browser records', () => {
  assert.equal(createNative(undefined), null);
  assert.equal(createNative({}), null);
  assert.equal(createNative(fakeShell({ available: false }).bridge, new EventTarget()), null);
  assert.ok(createNative(fakeShell().bridge, new EventTarget()));
});

test('native: Record starts the shell take at the chosen quality; hiding, closing or switching never stops it', async () => {
  const sh = fakeShell();
  const { rec } = recorder(sh, { quality: () => 256000 });
  assert.equal(await rec.record({ standalone: true, path: 'voice-notes' }), true);
  assert.deepEqual(sh.log.starts, [[256000, JSON.stringify({ path: 'voice-notes', standalone: true })]]);
  const v = rec.view();
  assert.equal(v.phase, 'recording');
  assert.ok(v.native && v.bitrate === 256000);
  assert.equal(rec.stream, null, 'no page microphone stream');
  assert.equal(rec.level(), 0.4, 'the meter reads the shell level');
  rec.leave(); rec.leave(); // page hidden, pagehide, note switched
  assert.equal(sh.log.stops, 0, 'the take keeps going');
  assert.equal(rec.view().phase, 'recording');
  assert.equal(await rec.record({ standalone: true, path: 'voice-notes' }), false, 'a second Start is ignored');
  assert.equal(sh.log.starts.length, 1);
  rec.discard();
  assert.deepEqual(sh.log.discards, ['f'.repeat(32)]);
  assert.equal(sh.take, null);
});

test('native: reopening Notes reconnects to the same take with its elapsed time', async () => {
  const sh = fakeShell();
  const first = recorder(sh);
  await first.rec.record({ path: 'Songs/Idea.md' });
  first.rec.destroy(); // Notes closed: the page goes away, the take does not
  sh.advance(20 * 60 * 1000);
  const again = recorder(sh);
  assert.equal(again.rec.resume(), true);
  const v = again.rec.view();
  assert.equal(v.phase, 'recording');
  assert.ok(Math.abs(v.elapsed - 20 * 60 * 1000) < 1000, 'elapsed restored: ' + v.elapsed);
  assert.equal(v.target.path, 'Songs/Idea.md', 'still for its own note');
  assert.equal(again.rec.resume(), false, 'only once');
  again.rec.discard();
});

test('native: Stop from the notification while Notes is closed, then reopen, listen and save once', async () => {
  const sh = fakeShell();
  const first = recorder(sh);
  await first.rec.record({ standalone: true, path: 'voice-notes' });
  first.rec.destroy();
  sh.advance(60 * 60 * 1000);
  sh.bridge.recStop(); // the notification's Stop
  await tick();
  assert.equal(sh.take.phase, 'finished');
  const { rec, calls } = recorder(sh);
  assert.equal(rec.resume(), true);
  let v = rec.view();
  assert.equal(v.phase, 'review');
  assert.equal(v.duration, 3600000);
  assert.ok(v.peaks.length > 0, 'bars from the level trace, no decode');
  await until(() => rec.view().url);
  v = rec.view();
  assert.equal(v.url, '/_sol/v1/blobs/' + HASH, 'plays from the blob store');
  assert.equal(v.kbps, measuredKbps(v.size, v.duration));
  assert.equal(v.kbps, 128);
  rec.setTitle('Night idea');
  assert.equal(await rec.save(), 'saved');
  assert.deepEqual(calls, [['notes.recording', { name: 'Night idea.ogg', blob: HASH }]]);
  assert.equal(sh.log.uploads.length, 1, 'uploaded once');
  assert.deepEqual(sh.log.accepts, ['f'.repeat(32)], 'the phone copy is removed only after saving');
  assert.equal(rec.view().phase, 'idle');
  assert.equal(sh.take, null);
});

test('native: Stop in Notes finishes into review; a recording note gets notes.attach', async () => {
  const sh = fakeShell();
  const { rec, calls } = recorder(sh);
  await rec.record({ path: 'Trip.md' });
  sh.advance(5000);
  rec.stop();
  assert.equal(rec.view().phase, 'stopping');
  await until(() => rec.view().phase === 'review');
  await until(() => rec.view().url);
  assert.equal(await rec.save(), 'inserted');
  assert.equal(calls[0][0], 'notes.attach');
  assert.equal(calls[0][1].note, 'Trip.md');
  assert.equal(calls[0][1].blob, HASH);
  assert.deepEqual(sh.log.accepts, ['f'.repeat(32)]);
});

test('native: saving before playback is ready waits for the one upload', async () => {
  const sh = fakeShell();
  const { rec, calls } = recorder(sh);
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(3000);
  rec.stop();
  await until(() => rec.view().phase === 'review');
  const r = await rec.save();
  assert.equal(r, 'saved');
  assert.equal(sh.log.uploads.length, 1);
  assert.equal(calls.length, 1);
});

test('native: a failed upload keeps the take on the phone and Try again saves it', async () => {
  const sh = fakeShell({ uploadFails: true });
  const { rec, calls } = recorder(sh);
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(3000);
  rec.stop();
  await until(() => rec.view().phase === 'error');
  assert.ok(rec.view().message.startsWith(MSG.upload) && /disk full/.test(rec.view().message));
  assert.equal(sh.log.accepts.length, 0);
  assert.ok(sh.take, 'still on the phone');
  assert.equal(await rec.save(), 'saved');
  assert.equal(calls.length, 1);
  assert.equal(sh.log.uploads.length, 2);
});

test('native: notes.recording failing keeps the take; nothing is removed from the phone', async () => {
  const sh = fakeShell();
  let fail = true;
  const { rec } = recorder(sh, { async call() { if (fail) { fail = false; throw new Error('offline'); } return {}; } });
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(3000); rec.stop();
  await until(() => rec.view().url);
  assert.equal(await rec.save(), 'failed');
  assert.ok(/Could not save the recording: offline/.test(rec.view().message));
  assert.equal(sh.log.accepts.length, 0);
  assert.equal(await rec.save(), 'saved', 'Try again reuses the uploaded blob');
  assert.equal(sh.log.uploads.length, 1);
});

test('native: permission denied explains and leaves no take; Android start errors map to words', async () => {
  const sh = fakeShell({ deny: true });
  const { rec } = recorder(sh);
  assert.equal(await rec.record({ standalone: true, path: 'voice-notes' }), false);
  const v = rec.view();
  assert.equal(v.phase, 'error');
  assert.equal(v.message, START_ERR.denied);
  assert.equal(v.diag.step, 'android-start');
  assert.equal(sh.take, null);
  for (const k of ['denied', 'permission', 'busy', 'capture', 'storage', 'start']) assert.ok(START_ERR[k], k);
});

test('native: a take cut off by a force-stop comes back for review with the reason, never dropped', async () => {
  const sh = fakeShell();
  const first = recorder(sh);
  await first.rec.record({ standalone: true, path: 'voice-notes' });
  first.rec.destroy();
  sh.advance(12 * 60 * 1000);
  sh.finish({ interrupted: true, reason: 'force-stop', gaps: [[60000, 64000]] }); // what reconcile() reports
  const { rec } = recorder(sh);
  assert.ok(rec.resume());
  const v = rec.view();
  assert.equal(v.phase, 'review');
  assert.ok(v.message.startsWith(CUT['force-stop']));
  assert.deepEqual(v.gaps, [[60000, 64000]]);
  assert.ok(v.native && v.canAttach, 'can still be saved');
  await until(() => rec.view().url);
  assert.equal(await rec.save(), 'saved');
});

test('native: an empty take says so and is cleaned up', async () => {
  const sh = fakeShell();
  const { rec } = recorder(sh);
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.finish({ bytes: 0, error: 'Nothing was recorded.' });
  await tick();
  assert.equal(rec.view().phase, 'error');
  assert.ok(rec.view().target.standalone);
  assert.ok(sh.log.discards.length === 1 && sh.take === null);
});

test('native: a take started from another Notes page shows up here', async () => {
  const sh = fakeShell();
  const a = recorder(sh), b = recorder(sh);
  b.rec.resume();
  await a.rec.record({ standalone: true, path: 'voice-notes' });
  assert.equal(b.rec.view().phase, 'recording');
  sh.advance(1000);
  a.rec.stop();
  await until(() => b.rec.view().phase === 'review');
  a.rec.destroy();
  b.rec.discard();
});

test('native: the panel offers Save and Discard while playback loads, and says how capture survives', async () => {
  const sh = fakeShell();
  const { rec } = recorder(sh);
  await rec.record({ path: 'Trip.md' });
  const el = document.createElement('div');
  document.body.append(el);
  renderPanel(el, rec.view(), { current: true, title: 'Trip' });
  assert.ok(/screen off/.test(el.textContent), 'recording note');
  sh.advance(2000); rec.stop();
  await until(() => rec.view().phase === 'review');
  renderPanel(el, rec.view(), { current: true, title: 'Trip' });
  assert.ok(el.querySelector('[data-v="attach"]') && el.querySelector('[data-v="discard"]'));
  assert.ok(/ready to play/.test(el.textContent));
  await until(() => rec.view().url);
  renderPanel(el, rec.view(), { current: true, title: 'Trip' });
  assert.ok(el.querySelector('audio') && /Target 128 kbps · actual 128 kbps/.test(el.textContent));
  rec.discard();
  el.remove();
});

test('quality: exactly two targets, 128 kbps by default and 256 kbps max', () => {
  assert.equal(QUALITY.length, 2);
  assert.deepEqual(QUALITY.map((q) => q.bps), [128000, 256000]);
  assert.equal(qualityBps('high'), 256000);
  assert.equal(qualityBps(''), 128000);
  assert.equal(qualityBps('ultra'), 128000);
  assert.equal(measuredKbps(19.4e6, 20 * 60 * 1000), 129);
  assert.equal(measuredKbps(0, 1000), 0);
  assert.equal(qualityText({ bitrate: 256000, kbps: 257 }), 'Target 256 kbps · actual 257 kbps');
  assert.equal(qualityText({ bitrate: 128000, imported: true }), '');
  assert.equal(recordingNote({ native: false, wake: false }), '');
});

// The browser path: the page's MediaRecorder is asked for the bitrate, and the labeled screen
// wake lock fallback is held only while recording.
class Rec {
  static isTypeSupported(t) { return t === 'audio/webm;codecs=opus'; }
  constructor(st, opts) { this.opts = opts; this.state = 'inactive'; Rec.last = this; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(32000)], { type: 'audio/webm' }) }); this.onstop?.(); }, 0); }
}
function browser(over = {}) {
  const locks = [];
  const tr = { stop() {} };
  const rec = createRecorder({
    secure: true, MediaRecorder: Rec, getUserMedia: async () => ({ getTracks: () => [tr] }),
    putBlob: async (f) => ({ hash: HASH, size: f.size }), call: async () => ({}), insert: () => true,
    createURL: () => 'blob:x', revokeURL() {}, setInterval: () => 1, clearInterval() {},
    quality: () => 256000,
    wakeLock: async () => { const l = { released: false, release() { l.released = true; } }; locks.push(l); return l; },
    ...over,
  });
  return { rec, locks };
}

test('browser: the recorder is asked for the chosen bitrate and the clip reports its measured kbps', async () => {
  const { rec } = browser();
  await rec.record({ standalone: true, path: 'voice-notes' });
  assert.deepEqual(Rec.last.opts, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
  rec.stop();
  await tick();
  const v = rec.view();
  assert.equal(v.bitrate, 256000);
  assert.ok(v.kbps >= 0);
  rec.discard();
});

test('browser: keep-screen-awake is held only during capture and released on Stop, Discard and error', async () => {
  let b = browser();
  await b.rec.record({ standalone: true, path: 'voice-notes' });
  await tick();
  assert.equal(b.locks.length, 1);
  assert.ok(b.rec.view().wake && /Keeping the screen on/.test(recordingNote(b.rec.view())), 'labeled');
  b.rec.stop();
  assert.ok(b.locks[0].released, 'released on Stop');
  b.rec.discard();

  b = browser();
  await b.rec.record({ standalone: true, path: 'voice-notes' });
  await tick();
  b.rec.discard();
  assert.ok(b.locks[0].released, 'released on Discard');

  b = browser();
  await b.rec.record({ standalone: true, path: 'voice-notes' });
  await tick();
  Rec.last.onerror({ error: { name: 'UnknownError' } });
  assert.ok(b.locks[0].released, 'released on error');
  await tick();
  b.rec.discard();

  // The Android recorder never takes the wake lock: it is not the background fix.
  const sh = fakeShell();
  let asked = 0;
  const n = recorder(sh, { wakeLock: async () => { asked++; return { release() {} }; } });
  await n.rec.record({ standalone: true, path: 'voice-notes' });
  await tick();
  assert.equal(asked, 0);
  n.rec.discard();
});

test('native: foreground recovers a missed notification Stop once at both bitrates', async () => {
  for (const [bps, ms, bytes] of [[128000, 1200000, 19200000], [256000, 3600000, 115200000]]) {
    const opt = {}, sh = fakeShell(opt);
    const { rec } = recorder(sh, { quality: () => bps });
    await rec.record({ standalone: true, path: 'voice-notes' });
    rec.leave();
    sh.advance(ms);
    opt.suspended = true;
    sh.finish();
    assert.equal(rec.view().phase, 'recording');
    assert.ok(rec.resume());
    assert.equal(rec.resume(), false);
    await until(() => rec.view().url);
    assert.equal(rec.view().duration, ms);
    assert.equal(rec.view().size, bytes);
    assert.equal(rec.view().kbps, bps / 1000);
    assert.equal(await rec.save(), 'saved');
    assert.equal(sh.log.uploads.length, 1);
    assert.equal(sh.log.accepts.length, 1);
  }
});

test('native: denial stays on Voice Notes and retry explains how to stop without notifications', async () => {
  const opt = { deny: true }, sh = fakeShell(opt);
  sh.bridge.recNotifications = () => false;
  const { rec } = recorder(sh);
  const t = { standalone: true, path: 'voice-notes' };
  assert.equal(await rec.record(t), false);
  assert.ok(rec.view().target.standalone);
  assert.equal(rec.view().message, START_ERR.denied);
  opt.deny = false;
  assert.ok(await rec.record(t));
  assert.ok(recordingNote(rec.view()).includes('Return to Notes'));
  sh.bridge.recNotifications = () => true;
  rec.resume();
  assert.ok(recordingNote(rec.view()).includes('from the notification'));
  rec.discard();
});

test('native: a normal Stop still reports microphone gaps', async () => {
  const sh = fakeShell();
  const { rec } = recorder(sh, { nativeText: st => 'quiet for ' + (st.gaps[0][1] - st.gaps[0][0]) });
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(9000);
  sh.finish({ gaps: [[2000, 6000]] });
  await until(() => rec.view().url);
  assert.equal(rec.view().message, 'quiet for 4000');
  assert.equal(await rec.save(), 'saved');
});

test('native: retry reuses a good upload but replaces a missing blob before accepting', async () => {
  const sh = fakeShell();
  let count = 0;
  const { rec } = recorder(sh, { call: async () => {
    if (++count === 1) throw new Error('offline');
    if (count === 2) throw Object.assign(new Error('no such blob'), { code: 'not_found' });
  } });
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(6000);
  sh.finish();
  assert.equal(await rec.save(), 'failed');
  assert.ok(rec.view().url);
  assert.equal(await rec.save(), 'failed');
  assert.equal(rec.view().url, '');
  assert.equal(sh.log.uploads.length, 1);
  assert.equal(sh.log.accepts.length, 0);
  assert.equal(await rec.save(), 'saved');
  assert.equal(sh.log.uploads.length, 2);
  assert.equal(sh.log.accepts.length, 1);
});

test('native: an acknowledged Stop that leaves the microphone live allows retry', async () => {
  const sh = fakeShell();
  const stop = sh.bridge.recStop;
  sh.bridge.recStop = () => true;
  const { rec } = recorder(sh);
  await rec.record({ standalone: true, path: 'voice-notes' });
  sh.advance(3000);
  rec.stop();
  assert.equal(rec.view().phase, 'stopping');
  await until(() => rec.view().phase === 'recording');
  sh.bridge.recStop = stop;
  rec.stop();
  await until(() => rec.view().url);
  assert.equal(sh.log.starts.length, 1);
  assert.equal(await rec.save(), 'saved');
});

test('native: discarding during the permission prompt cannot revive the cancelled take', async () => {
  const shell = fakeShell();
  const { rec } = recorder(shell);
  const pending = rec.record({ standalone: true, path: 'voice-notes' });
  rec.discard();
  assert.equal(await pending, false);
  assert.equal(shell.take, null);
  assert.equal(rec.view().phase, 'idle');
  assert.ok(await rec.record({ standalone: true, path: 'voice-notes' }));
  rec.discard();
});
