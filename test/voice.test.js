// Tests for ui/voice.js (voice memos): fake microphone, recorder, blob upload and notes.attach.
// Every clip is synthetic bytes. Open test/index.html in a browser (make browser-test).
import { test, assert } from '../../../ui/kit/testing.js';
import { render as mdRender } from '../ui/md.js';
import { createRecorder, renderPanel, enhanceAudio, extFor, fileName, isAudio, pickType, memoName, stamp, stemFor, clock, MSG, AUDIO_EXT, fixDuration } from '../ui/voice.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function deferred() { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; }
function track() { const t = { stopped: false, onended: null, stop() { t.stopped = true; } }; return t; }
const stream = (tracks) => ({ getTracks: () => tracks });

class FakeRec {
  static types = ['audio/webm;codecs=opus', 'audio/webm'];
  static bytes = 1000;
  static isTypeSupported(t) { return FakeRec.types.includes(t); }
  constructor(st, opts = {}) { this.stream = st; this.mimeType = opts.mimeType || 'audio/webm'; this.state = 'inactive'; FakeRec.last = this; }
  start(ms) { this.state = 'recording'; this.timeslice = ms; }
  stop() {
    if (this.state === 'inactive') throw new Error('inactive');
    this.state = 'inactive';
    setTimeout(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(FakeRec.bytes)], { type: this.mimeType }) }); this.onstop?.(); }, 0);
  }
}

function setup(over = {}) {
  let n = 0;
  const log = { gum: 0, urls: [], revoked: [], puts: [], calls: [], inserts: [], tracks: [], views: [] };
  const deps = {
    secure: true,
    async getUserMedia(c) { log.gum++; log.constraints = c; const tr = track(); log.tracks.push(tr); return stream([tr]); },
    MediaRecorder: FakeRec,
    createURL: () => { const u = 'blob:fake/' + (++n); log.urls.push(u); return u; },
    revokeURL: (u) => log.revoked.push(u),
    async putBlob(f) { log.puts.push(f); return { hash: 'sha256:' + 'a'.repeat(64), size: f.size }; },
    async call(a, args) { log.calls.push([a, args]); return { path: 'x', markdown: `[${args.name}](attachments/${encodeURI(args.name)})` }; },
    insert: (md, t) => { log.inserts.push([md, t.path]); return true; },
    setInterval: () => 1, clearInterval() {},
    onChange: (v) => log.views.push(v.phase),
    ...over,
  };
  return { rec: createRecorder(deps), log, deps };
}
const micOff = (log) => log.tracks.every((t) => t.stopped);
async function recorded(over) {
  const s = setup(over);
  assert.equal(await s.rec.record({ path: 'Trip.md' }), true);
  assert.equal(s.rec.view().phase, 'recording');
  s.rec.stop();
  await tick();
  return s;
}

test('helpers: types, names, clock', () => {
  assert.equal(extFor('audio/webm;codecs=opus'), '.webm');
  assert.equal(extFor('audio/mp4'), '.m4a');
  assert.equal(extFor('audio/ogg; codecs=opus'), '.ogg');
  assert.equal(extFor('video/x-weird'), '');
  assert.equal(fileName(new Blob(['x'], { type: 'audio/ogg' })), 'audio.ogg');
  assert.equal(fileName(new File(['x'], 'clip.m4a', { type: 'audio/mp4' })), 'clip.m4a');
  assert.equal(fileName(new Blob(['x'], { type: 'image/png' })), 'image.png');
  assert.equal(fileName(new Blob(['x'])), 'file');
  assert.ok(isAudio(new File(['x'], 'a.webm')) && isAudio(new Blob(['x'], { type: 'audio/wav' })) && !isAudio(new Blob(['x'], { type: 'image/png' })));
  assert.equal(memoName(new Date(2026, 11, 13, 5, 30, 12), '.webm'), '2026-12-13 05-30.webm');
  assert.equal(stamp(new Date(2026, 11, 13, 20, 43)), '2026-12-13 20:43');
  assert.equal(stemFor('  Trip: day/1?  '), 'Trip- day-1'); assert.equal(stemFor(' . '), ''); assert.equal(stemFor('x'.repeat(300)).length, 100);
  assert.ok(!/[<>:"/\\|?*]/.test(memoName(new Date(), '.webm')));
  assert.equal(clock(75500), '1:15');
  assert.equal(pickType(FakeRec), 'audio/webm;codecs=opus');
  assert.equal(pickType({ isTypeSupported: () => false }), null);
  assert.equal(pickType(function NoCheck() {}), '');
  assert.ok(AUDIO_EXT.test('a/b.WEBM') && !AUDIO_EXT.test('a.png'));
});

test('the microphone is asked for only by Record', async () => {
  const { rec, log } = setup();
  rec.view(); rec.stop(); rec.leave(); rec.discard(); rec.dismiss(); rec.insertStored(); rec.cancelSave();
  assert.equal(await rec.save(), 'none');
  assert.equal(log.gum, 0);
  await rec.record({ path: 'Trip.md' });
  assert.equal(log.gum, 1);
  assert.deepEqual(log.constraints, { audio: true });
  assert.equal(FakeRec.last.timeslice, 1000);
  rec.discard();
});

test('record → stop → review → attach → link typed into its own note', async () => {
  const { rec, log } = await recorded();
  assert.ok(micOff(log), 'mic released on stop');
  const v = rec.view();
  assert.equal(v.phase, 'review');
  assert.ok(/^\d{4}-\d\d-\d\d \d\d-\d\d\.webm$/.test(v.name), v.name);
  assert.equal(v.url, log.urls[0]);
  assert.equal(rec.clip.blob.type, 'audio/webm;codecs=opus');
  assert.equal(await rec.save(), 'inserted');
  assert.equal(log.puts.length, 1);
  assert.equal(log.puts[0].name, v.name);
  assert.equal(log.puts[0].type, 'audio/webm;codecs=opus');
  assert.deepEqual(log.calls[0], ['notes.attach', { note: 'Trip.md', name: v.name, blob: 'sha256:' + 'a'.repeat(64) }]);
  assert.equal(log.inserts.length, 1);
  assert.ok(log.inserts[0][0].startsWith('[' + v.name) && !log.inserts[0][0].startsWith('!'), 'plain link, not image syntax');
  assert.equal(log.inserts[0][1], 'Trip.md');
  assert.deepEqual(log.revoked, log.urls, 'object URL revoked');
  assert.equal(rec.view().phase, 'idle');
});

test('denied, missing and busy microphones explain and offer import', async () => {
  for (const [name, msg] of [['NotAllowedError', MSG.denied], ['NotFoundError', MSG.nomic], ['NotReadableError', MSG.capture], ['TrackStartError', MSG.capture], ['AbortError', MSG.capture], ['SecurityError', MSG.denied], ['OverconstrainedError', MSG.nomic], ['NotSupportedError', MSG.nomedia]]) {
    const { rec } = setup({ getUserMedia: () => Promise.reject(Object.assign(new Error('no'), { name })) });
    assert.equal(await rec.record({ path: 'a.md' }), false);
    const v = rec.view();
    assert.equal(v.phase, 'error'); assert.equal(v.message, msg);
    const el = document.createElement('section');
    document.body.append(el);
    renderPanel(el, v, { current: true, title: 'a', canHere: true });
    assert.ok(el.querySelector('[data-v="import"]'), 'import offered');
    assert.ok(el.textContent.includes(msg));
    assert.deepEqual(v.diag, { name, step: 'getUserMedia' }, 'only the error name and step are kept');
    assert.ok(el.textContent.includes(`Details: ${name} while getUserMedia`));
    el.remove();
    rec.dismiss();
    assert.equal(rec.view().phase, 'idle');
  }
});

test('NotReadableError is not reported as another app holding the microphone', async () => {
  assert.ok(!/in use by another app/i.test(MSG.capture));
  assert.ok(/another app may be/i.test(MSG.capture), 'another app only as one possible cause');
  for (const m of Object.values(MSG)) assert.ok(!/is in use by another app/i.test(m), m);
});

test('a failed start releases the mic and a retry works, for each failure', async () => {
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'AbortError']) {
    let fail = true;
    const s = setup({ async getUserMedia() { if (fail) throw Object.assign(new Error('x'), { name }); const tr = track(); s.log.tracks.push(tr); return stream([tr]); } });
    assert.equal(await s.rec.record({ path: 'a.md' }), false);
    assert.equal(s.rec.view().phase, 'error');
    fail = false;
    assert.equal(await s.rec.record({ path: 'a.md' }), true, name + ': retry');
    assert.equal(s.rec.view().phase, 'recording');
    assert.equal(s.rec.view().diag, null);
    s.rec.stop(); await tick();
    assert.ok(micOff(s.log));
    s.rec.discard();
  }
});

test('recorder and format failures are told apart from microphone failures', async () => {
  class NoStart extends FakeRec { start() { throw Object.assign(new Error('x'), { name: 'InvalidStateError' }); } }
  let s = setup({ MediaRecorder: NoStart });
  assert.equal(await s.rec.record({ path: 'a.md' }), false);
  assert.equal(s.rec.view().message, MSG.recorder);
  assert.deepEqual(s.rec.view().diag, { name: 'InvalidStateError', step: 'recorder-start' });
  assert.ok(micOff(s.log));
  class BadFmt extends FakeRec { constructor() { super(); throw Object.assign(new Error('x'), { name: 'NotSupportedError' }); } }
  s = setup({ MediaRecorder: BadFmt });
  await s.rec.record({ path: 'a.md' });
  assert.equal(s.rec.view().message, MSG.codec);
  assert.deepEqual(s.rec.view().diag, { name: 'NotSupportedError', step: 'recorder-create' });
  // A recorder error mid-recording keeps what exists and says the recorder failed.
  s = setup();
  await s.rec.record({ path: 'a.md' });
  FakeRec.last.onerror({ error: { name: 'EncodingError' } });
  await tick();
  assert.equal(s.rec.view().phase, 'review');
  assert.equal(s.rec.view().message, MSG.recorderStopped);
  assert.deepEqual(s.rec.view().diag, { name: 'EncodingError', step: 'recorder' });
  assert.ok(micOff(s.log));
  s.rec.discard();
  // A recorder error before any data is an error, not "nothing was recorded".
  class Dead extends FakeRec { stop() { this.state = 'inactive'; setTimeout(() => this.onstop?.(), 0); } }
  s = setup({ MediaRecorder: Dead });
  await s.rec.record({ path: 'a.md' });
  FakeRec.last.onerror({});
  await tick();
  assert.equal(s.rec.view().phase, 'error'); assert.equal(s.rec.view().message, MSG.recorder);
  // The track ending is its own step.
  s = setup();
  await s.rec.record({ path: 'a.md' });
  s.log.tracks[0].onended();
  assert.deepEqual(s.rec.view().diag, { name: 'TrackEnded', step: 'track-ended' });
  await tick(); s.rec.discard();
});

test('every track is stopped on every way out, with several tracks', async () => {
  for (const exit of ['stop', 'discard', 'leave', 'destroy']) {
    const trs = [track(), track()];
    const s = setup({ async getUserMedia() { return stream(trs); } });
    await s.rec.record({ path: 'a.md' });
    s.rec[exit](); await tick();
    assert.ok(trs.every((t) => t.stopped), exit);
    s.rec.destroy();
  }
});

test('the default name is the local date and time; a title is optional; same-minute clips stay distinct', async () => {
  const now = new Date(2026, 11, 13, 20, 43, 5).getTime();
  const a = await recorded({ now: () => now });
  assert.equal(a.rec.view().name, '2026-12-13 20-43.webm');
  a.rec.setTitle('   '); assert.equal(a.rec.view().name, '2026-12-13 20-43.webm', 'blank title keeps the date');
  const el = document.createElement('section');
  renderPanel(el, a.rec.view(), { current: true, title: 'a', canHere: true });
  const inp = el.querySelector('[data-vtitle]');
  assert.ok(inp && inp.placeholder.includes('2026-12-13 20:43'), 'optional title field');
  a.rec.setTitle('Standup: notes');
  assert.equal(a.rec.view().name, 'Standup- notes.webm');
  assert.equal(await a.rec.save(), 'inserted');
  assert.equal(a.log.calls[0][1].name, 'Standup- notes.webm');
  assert.equal(a.log.puts[0].name, 'Standup- notes.webm');
  // Quick capture: no title typed, the clip saves under the stamp, and a second one a few seconds later gets the same
  // stem (notes.attach adds -2 to a different clip; see TestAttachSameMinute).
  const b = await recorded({ now: () => now + 20000 });
  const c = await recorded({ now: () => now + 30000 });
  assert.equal(b.rec.view().name, c.rec.view().name);
  assert.equal(await b.rec.save(), 'inserted');
  assert.equal(b.log.calls[0][1].name, '2026-12-13 20-43.webm');
  c.rec.discard();
});

test('unsupported pages never ask for the mic', async () => {
  const cases = [
    [{ secure: false }, MSG.insecure],
    [{ getUserMedia: undefined }, MSG.nomedia],
    [{ MediaRecorder: undefined }, MSG.norecorder],
    [{ MediaRecorder: class { static isTypeSupported() { return false; } } }, MSG.codec],
  ];
  for (const [over, msg] of cases) {
    let asked = 0;
    const { rec } = setup({ getUserMedia: () => { asked++; return Promise.reject(new Error('x')); }, ...over });
    assert.equal(await rec.record({ path: 'a.md' }), false);
    assert.equal(rec.view().message, msg);
    assert.equal(asked, 0, msg);
  }
});

test('a recorder in an unknown format keeps the clip for download, never attaches it', async () => {
  class Odd extends FakeRec { constructor(st) { super(st, { mimeType: 'video/x-odd' }); } }
  Object.defineProperty(Odd, 'isTypeSupported', { value: undefined });
  const { rec, log } = await recorded({ MediaRecorder: Odd });
  const v = rec.view();
  assert.equal(v.phase, 'error'); assert.equal(v.message, MSG.codec); assert.equal(v.canAttach, false);
  assert.equal(await rec.save(), 'none');
  assert.equal(log.puts.length, 0);
  const el = document.createElement('section');
  renderPanel(el, v, { current: true, title: 'Trip', canHere: true });
  assert.ok(!el.querySelector('[data-v="attach"]'));
  assert.ok(el.querySelector('a[data-v="savefile"][download]'));
  rec.discard();
  assert.deepEqual(log.revoked, log.urls);
});

test('cancelling while the permission prompt is up releases the late stream', async () => {
  const ask = deferred();
  const tr = track();
  const { rec } = setup({ getUserMedia: () => ask.p });
  const started = rec.record({ path: 'a.md' });
  assert.equal(rec.view().phase, 'asking');
  rec.discard();
  ask.resolve(stream([tr]));
  assert.equal(await started, false);
  assert.ok(tr.stopped, 'late stream stopped');
  assert.equal(rec.view().phase, 'idle');
});

test('switching notes while asking cancels; while recording keeps the clip in its note', async () => {
  const ask = deferred();
  const tr = track();
  const a = setup({ getUserMedia: () => ask.p });
  const p = a.rec.record({ path: 'a.md' });
  a.rec.leave();
  ask.resolve(stream([tr]));
  await p;
  assert.ok(tr.stopped); assert.equal(a.rec.view().phase, 'idle');

  const { rec, log } = setup();
  await rec.record({ path: 'Trip.md' });
  rec.leave(); // the person opened another note
  assert.ok(micOff(log), 'mic off at once');
  await tick();
  const v = rec.view();
  assert.equal(v.phase, 'review');
  assert.equal(v.target.path, 'Trip.md');
  const el = document.createElement('section');
  renderPanel(el, v, { current: false, title: 'Trip', canHere: true });
  assert.ok(!el.querySelector('[data-v="attach"]'), 'no Attach while another note is open');
  assert.ok(el.querySelector('[data-v="open"]'));
  assert.ok(el.textContent.includes('“Trip”'));
  rec.discard();
});

test('a microphone that goes away mid-recording keeps what was recorded', async () => {
  const { rec, log } = setup();
  await rec.record({ path: 'a.md' });
  log.tracks[0].onended();
  await tick();
  assert.equal(rec.view().phase, 'review');
  assert.equal(rec.view().message, MSG.interrupted);
  assert.ok(micOff(log));
  rec.discard();
});

test('the mic is released on every way out', async () => {
  const exits = {
    stop: (r) => r.stop(), discard: (r) => r.discard(), leave: (r) => r.leave(), destroy: (r) => r.destroy(),
  };
  for (const [name, exit] of Object.entries(exits)) {
    const { rec, log } = setup();
    await rec.record({ path: 'a.md' });
    exit(rec);
    await tick();
    assert.ok(micOff(log), name);
    rec.destroy();
    assert.deepEqual(log.revoked.sort(), log.urls.sort(), name + ': object URLs revoked');
  }
  class Broken extends FakeRec { start() { throw new Error('boom'); } }
  const b = setup({ MediaRecorder: Broken });
  assert.equal(await b.rec.record({ path: 'a.md' }), false);
  assert.ok(micOff(b.log), 'start failure');
  assert.equal(b.rec.view().phase, 'error');
  class NoCtor extends FakeRec { constructor() { super(); throw new Error('codec'); } }
  const c = setup({ MediaRecorder: NoCtor });
  assert.equal(await c.rec.record({ path: 'a.md' }), false);
  assert.ok(micOff(c.log), 'constructor failure');
  // A recorder that never fires stop still finishes, so the clip isn't stuck.
  class Mute extends FakeRec { stop() { this.state = 'inactive'; } }
  let later;
  const m = setup({ MediaRecorder: Mute, setTimeout: (f) => { later = f; } });
  await m.rec.record({ path: 'a.md' });
  m.rec.stop();
  assert.ok(micOff(m.log));
  later();
  assert.equal(m.rec.view().phase, 'idle'); // nothing was recorded
  assert.equal(m.rec.view().message, MSG.empty);
});

test('Record while a clip waits for review starts nothing', async () => {
  const { rec, log } = await recorded();
  assert.equal(await rec.record({ path: 'Trip.md' }), false);
  assert.equal(log.gum, 1);
  rec.discard();
});

test('duplicate saves upload once', async () => {
  const up = deferred();
  const { rec, log } = await recorded({ putBlob: (f) => { log.puts.push(f); return up.p; } });
  const first = rec.save();
  assert.equal(await rec.save(), 'busy');
  assert.equal(rec.view().phase, 'saving');
  up.resolve({ hash: 'sha256:' + 'b'.repeat(64) });
  assert.equal(await first, 'inserted');
  assert.equal(log.puts.length, 1);
  assert.equal(log.calls.length, 1);
  assert.equal(await rec.save(), 'none');
});

test('a failed upload keeps the clip; trying again attaches it', async () => {
  let fails = 1;
  const s = await recorded({ putBlob: async (f) => { if (fails-- > 0) throw new Error('connection reset'); return { hash: 'sha256:' + 'c'.repeat(64) }; } });
  assert.equal(await s.rec.save(), 'failed');
  const v = s.rec.view();
  assert.equal(v.phase, 'error');
  assert.ok(v.message.includes('connection reset'));
  assert.ok(s.rec.clip && v.url && !s.log.revoked.length, 'clip and its player kept');
  const el = document.createElement('section');
  renderPanel(el, v, { current: true, title: 'Trip', canHere: true });
  assert.equal(el.querySelector('[data-v="attach"]').textContent, 'Try again');
  assert.ok(el.querySelector('a[data-v="savefile"]'));
  assert.equal(await s.rec.save(), 'inserted');
  assert.equal(s.log.calls.length, 1);
});

test('a failed notes.attach keeps the clip too', async () => {
  let fails = 1;
  const s = await recorded({ call: async (a, args) => { if (fails-- > 0) throw Object.assign(new Error('disk full'), { code: 'internal' }); return { markdown: '[x.webm](attachments/x.webm)' }; } });
  assert.equal(await s.rec.save(), 'failed');
  assert.equal(s.rec.view().orphan, false);
  assert.equal(await s.rec.save(), 'inserted');
  assert.equal(s.log.puts.length, 1, 'retry reuses the uploaded recording');
});

test('retry uploads again if the stored recording disappeared', async () => {
  let fails = 1;
  const s = await recorded({ call: async () => {
    if (fails-- > 0) throw Object.assign(new Error('blob missing'), { code: 'not_found' });
    return { markdown: '[x.webm](attachments/x.webm)' };
  } });
  assert.equal(await s.rec.save(), 'failed');
  assert.equal(await s.rec.save(), 'inserted');
  assert.equal(s.log.puts.length, 2);
});

test('a big clip goes up as a blob, never inline', async () => {
  FakeRec.bytes = (3 << 20) + 12345;
  try {
    const { rec, log } = await recorded();
    assert.ok(rec.view().size > 3 << 20);
    assert.equal(await rec.save(), 'inserted');
    assert.equal(log.puts[0].size, (3 << 20) + 12345);
    assert.ok(log.calls[0][1].blob && !('data' in log.calls[0][1]));
  } finally { FakeRec.bytes = 1000; }
});

test('switching notes while saving: attached to its note, link typed only there', async () => {
  const up = deferred();
  let open = 'Trip.md';
  const s = await recorded({
    putBlob: () => up.p,
    insert: (md, t) => { if (t.path !== open) return false; s.log.inserts.push([md, t.path]); return true; },
  });
  const saving = s.rec.save();
  open = 'Other.md'; // the person switched notes mid-save
  up.resolve({ hash: 'sha256:' + 'd'.repeat(64) });
  assert.equal(await saving, 'stored');
  assert.equal(s.log.calls[0][1].note, 'Trip.md');
  assert.equal(s.log.inserts.length, 0, 'nothing typed into the other note');
  const v = s.rec.view();
  assert.equal(v.phase, 'stored');
  const el = document.createElement('section');
  renderPanel(el, v, { current: false, title: 'Trip', canHere: true });
  assert.ok(el.querySelector('[data-v="open"]') && !el.querySelector('[data-v="insert"]'));
  assert.equal(s.rec.insertStored(), false);
  open = 'Trip.md';
  renderPanel(el, v, { current: true, title: 'Trip', canHere: true });
  assert.ok(el.querySelector('[data-v="insert"]'));
  assert.equal(s.rec.insertStored(), true);
  assert.deepEqual(s.log.inserts.map((x) => x[1]), ['Trip.md']);
  assert.equal(s.rec.view().phase, 'idle');
});

test('a note renamed here is followed; renamed or deleted elsewhere is refused, then re-aimed by choice', async () => {
  const target = { path: 'Untitled.md' };
  const s = setup({ call: async (a, args) => { s.log.calls.push(args.note); if (args.note !== 'Trip.md' && args.note !== 'Other.md') throw Object.assign(new Error('no such note'), { code: 'not_found' }); return { markdown: '[m.webm](attachments/m.webm)' }; } });
  await s.rec.record(target);
  target.path = 'Trip.md'; // the app renamed the note mid-recording (it updates the target)
  s.rec.stop(); await tick();
  assert.equal(await s.rec.save(), 'inserted');
  assert.deepEqual(s.log.calls, ['Trip.md']);

  const t2 = { path: 'Gone.md' };
  await s.rec.record(t2);
  s.rec.stop(); await tick();
  assert.equal(await s.rec.save(), 'failed');
  const v = s.rec.view();
  assert.equal(v.message, MSG.gone); assert.equal(v.orphan, true);
  const el = document.createElement('section');
  renderPanel(el, v, { current: false, title: 'Gone', canHere: true });
  assert.ok(el.querySelector('[data-v="here"]') && !el.querySelector('[data-v="attach"]'));
  s.rec.retarget({ path: 'Other.md' });
  assert.equal(await s.rec.save(), 'inserted');
  assert.equal(s.log.calls.at(-1), 'Other.md');
});

test('cancelling a slow save keeps the clip and ignores the late answer', async () => {
  const up = deferred();
  const s = await recorded({ putBlob: () => up.p });
  const saving = s.rec.save();
  s.rec.cancelSave();
  assert.equal(s.rec.view().phase, 'review');
  up.resolve({ hash: 'sha256:' + 'e'.repeat(64) });
  assert.equal(await saving, 'none');
  assert.equal(s.log.calls.length, 0);
  assert.equal(s.log.inserts.length, 0);
  assert.ok(s.rec.clip);
  s.rec.discard();
});

test('import: a picked audio file is reviewed and attached under its own type', async () => {
  const s = setup({ secure: false, MediaRecorder: undefined }); // a host that can't record at all
  const f = new File([new Uint8Array(4000)], 'Lecture clip.m4a', { type: 'audio/mp4' });
  assert.equal(s.rec.take(f, { path: 'Class.md' }), true);
  const v = s.rec.view();
  assert.equal(v.phase, 'review'); assert.equal(v.name, 'Lecture clip.m4a');
  assert.equal(await s.rec.save(), 'inserted');
  assert.equal(s.log.puts[0].type, 'audio/mp4');
  assert.equal(s.log.calls[0][1].name, 'Lecture clip.m4a');
  assert.equal(s.log.gum, 0);
  const nameless = new Blob([new Uint8Array(10)], { type: 'audio/ogg' });
  s.rec.take(nameless, { path: 'Class.md' });
  assert.equal(s.rec.view().name, 'audio.ogg');
  s.rec.discard();
});

test('panel: real buttons, focus on Stop, clock ticks without rebuilding', async () => {
  const el = document.createElement('section');
  document.body.append(el);
  try {
    document.activeElement?.blur?.();
    let now = 0;
    const { rec } = setup({ now: () => now });
    const ctx = { current: true, title: 'Trip', canHere: true };
    await rec.record({ path: 'Trip.md' });
    renderPanel(el, rec.view(), ctx);
    const stop = el.querySelector('[data-v="stop"]');
    assert.ok(stop && stop.type === 'button' && stop.textContent === 'Stop');
    assert.equal(document.activeElement, stop, 'Stop has focus');
    for (const b of el.querySelectorAll('button')) assert.ok(b.textContent.trim(), 'every button is labelled');
    now = 7400;
    renderPanel(el, rec.view(), ctx);
    assert.equal(el.querySelector('[data-v="stop"]'), stop, 'same element');
    assert.equal(document.activeElement, stop, 'focus kept');
    assert.ok(el.querySelector('[data-clock]').textContent === '0:07');
    rec.stop(); await tick();
    renderPanel(el, rec.view(), ctx);
    const au = el.querySelector('audio');
    assert.ok(au.controls && !au.autoplay && au.preload === 'metadata');
    assert.equal(document.activeElement, el.querySelector('[data-v="attach"]'), 'Attach has focus after Stop');
    rec.discard();
    renderPanel(el, rec.view(), ctx);
    assert.ok(el.hidden);
  } finally { el.remove(); }
});

test('panel: no inline styles, no HTML from names', () => {
  const el = document.createElement('section');
  renderPanel(el, { phase: 'review', message: '', target: { path: 'a.md' }, elapsed: 0, name: '<img src=x onerror=alert(1)>.webm', url: 'blob:fake/1', size: 5000, canAttach: true, orphan: false }, { current: false, title: '<b>t</b>', canHere: true });
  assert.ok(!el.querySelector('img, b, [style]'));
  assert.ok(el.textContent.includes('<img src=x onerror=alert(1)>.webm'));
});

// The app's href mapping (ui/app.js mdOpts): relative attachment links become /file?path=…
const href = (url) => (/^[a-z]+:/i.test(url) ? url : '/file?path=' + encodeURIComponent('Projects/' + decodeURIComponent(url)));

test('playback: local audio links get a native player after reopening or sync', () => {
  const root = document.createElement('article');
  const src = '# Trip\n\n[Voice memo 2026-12-13 05-30-12.webm](attachments/Voice%20memo%202026-12-13%2005-30-12.webm)\n\n![pic](attachments/p.png) [remote](https://e.com/a.webm) [doc](attachments/a.pdf)\n';
  root.innerHTML = mdRender(src, { href });
  let cache = enhanceAudio(root);
  const players = root.querySelectorAll('audio');
  assert.equal(players.length, 1, 'only the local audio link');
  const au = players[0];
  assert.ok(au.controls && !au.autoplay && au.preload === 'metadata');
  assert.equal(au.getAttribute('src'), '/file?path=' + encodeURIComponent('Projects/attachments/Voice memo 2026-12-13 05-30-12.webm'));
  assert.equal(au.previousElementSibling.tagName, 'A');
  // Re-rendering (typing) reuses the same player, so one that is playing keeps playing.
  root.innerHTML = mdRender(src + '\nmore\n', { href });
  cache = enhanceAudio(root, cache);
  assert.equal(root.querySelector('audio'), au);
  // The link is gone: so is its player.
  root.innerHTML = mdRender('# Trip\n', { href });
  cache = enhanceAudio(root, cache);
  assert.equal(cache.size, 0);
  assert.equal(root.querySelectorAll('audio').length, 0);
});

test('playback: a recording with no stored duration gets its length found once', () => {
  const on = {};
  const au = { duration: NaN, currentTime: 0, addEventListener(t, f) { (on[t] ||= []).push(f); }, removeEventListener(t, f) { on[t] = (on[t] || []).filter((g) => g !== f); } };
  const fire = (t) => [...(on[t] || [])].forEach((f) => f());
  fixDuration(au);
  au.duration = Infinity; fire('loadedmetadata');
  assert.equal(au.currentTime, 1e7, 'seeks past the end to find the length');
  fire('durationchange');
  assert.equal(au.currentTime, 1e7, 'waits while the length is still unknown');
  au.duration = 3.2; fire('durationchange');
  assert.equal(au.currentTime, 0, 'back to the start once the length is known');
  assert.equal((on.durationchange || []).length, 0, 'stops listening');
  const ok = { duration: 2, currentTime: 0, addEventListener(t, f) { if (t === 'loadedmetadata') f(); }, removeEventListener() {} };
  fixDuration(ok);
  assert.equal(ok.currentTime, 0, 'files with a length are left alone');
});

test('standalone Record uses a dated synced audio file without inserting Markdown', async () => {
  const {rec,log} = setup();
  assert.ok(await rec.record({standalone:true,path:'voice-notes'}));
  rec.stop();
  await tick();
  const name = rec.view().name;
  assert.ok(name.endsWith('.webm'));
  assert.equal(await rec.save(), 'saved');
  assert.deepEqual(log.calls[0], ['notes.recording',{name,blob:'sha256:'+'a'.repeat(64)}]);
  assert.equal(rec.view().phase, 'idle');
  assert.ok(micOff(log));
});

test('standalone retry after lost reply and expiry reuploads once with the same name', async () => {
  const attempts = [];
  const { rec, log } = setup({ call: async (action, args) => {
    assert.equal(action, 'notes.recording');
    attempts.push(args);
    if (attempts.length === 1) throw new Error('connection lost');
    if (attempts.length === 2) throw Object.assign(new Error('no such blob'), { code: 'not_found' });
  } });
  await rec.record({ standalone: true, path: 'voice-notes' });
  rec.stop();
  await tick();
  rec.setTitle('Long');
  assert.equal(await rec.save(), 'failed');
  assert.equal(await rec.save(), 'failed');
  assert.equal(log.puts.length, 1);
  assert.equal(await rec.save(), 'saved');
  assert.equal(log.puts.length, 2);
  const first = { name: 'Long.webm', blob: 'sha256:' + 'a'.repeat(64) };
  assert.deepEqual(attempts, [first, { ...first, retry: true }, { ...first, retry: true }]);
});
