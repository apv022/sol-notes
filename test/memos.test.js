// Tests for ui/memos.js (the Voice Notes tab): helpers, the list, the player and the record sheet.
// Fake audio element and decoder; every clip is synthetic. Open test/index.html in a browser.
import { test, assert } from '../../../ui/kit/testing.js';
import { dur, liveClock, relDay, titleOf, peaks, resample, flatPeaks, barsFor, renderList, createPlayer, mountSheet, SKIP, RAW_BARS, seekTarget, DECODE_MAX } from '../ui/memos.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

class FakeAudio extends EventTarget {
  constructor() { super(); this.paused = true; this.currentTime = 0; this.duration = NaN; this.preload = ''; this.src = ''; }
  play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
  pause() { if (!this.paused) { this.paused = true; this.dispatchEvent(new Event('pause')); } }
  removeAttribute() { this.src = ''; }
  load() {}
}
const fakeDecode = (seconds) => async () => ({ peaks: flatPeaks(RAW_BARS).map((_, i) => (i % 7) / 7), duration: seconds });
function host(width = 360) {
  const d = document.createElement('div');
  d.className = 'test-host';
  d.style.setProperty('width', width + 'px');
  document.body.append(d);
  return d;
}

test('memos helpers: lengths, clock, dates, titles', () => {
  assert.equal(dur(75.4), '1:15');
  assert.equal(dur(3725), '1:02:05');
  assert.equal(dur(0), '0:00');
  assert.equal(dur(NaN), '');
  assert.equal(dur(Infinity), '');
  assert.equal(liveClock(7420), '0:07.4');
  assert.equal(liveClock(61000), '1:01.0');
  const now = new Date(2026, 11, 14, 21, 0).getTime();
  assert.equal(relDay(new Date(2026, 11, 14, 8, 0).getTime(), now), 'Today');
  assert.equal(relDay(new Date(2026, 11, 13, 23, 0).getTime(), now), 'Yesterday');
  assert.equal(relDay(new Date(2026, 11, 10, 9, 0).getTime(), now), 'Thursday');
  assert.equal(relDay(new Date(2026, 11, 2, 9, 0).getTime(), now), 'Dec 2');
  assert.equal(relDay(new Date(2025, 10, 3, 9, 0).getTime(), now), 'Nov 3, 2025');
  assert.equal(titleOf('Morning walk.webm'), 'Morning walk');
  assert.equal(titleOf('2026-12-13 20-43.ogg'), '2026-12-13 20-43');
  assert.equal(barsFor(500), 100);
});

test('memos: peaks and resample keep the shape, silence stays flat', () => {
  const data = new Float32Array(1000);
  for (let i = 500; i < 600; i++) data[i] = 0.5;
  const p = peaks(data, 10);
  assert.equal(p.length, 10);
  assert.equal(p[5], 1, 'loudest slice is 1');
  assert.equal(p[0], 0, 'silent slice is 0');
  assert.deepEqual(peaks(new Float32Array(100), 4), [0, 0, 0, 0]);
  assert.deepEqual(resample([0, 1, 0.5, 0.2], 2), [1, 0.5]);
  assert.equal(resample([0.3], 5).length, 5);
  assert.deepEqual(resample([0.2, 0.4], 4), [0.2, 0.2, 0.4, 0.4]);
});

test('memos list: rows with title, day and length; the open row has a slot; names stay text', () => {
  const list = host();
  const now = new Date(2026, 11, 14, 21, 0).getTime();
  const items = [
    { name: 'Walk <img src=x onerror=alert(1)>.webm', size: 10, mtime: new Date(2026, 11, 14, 9, 0).getTime() },
    { name: 'Lecture.ogg', size: 10, mtime: new Date(2026, 11, 2, 9, 0).getTime() },
  ];
  renderList(list, items, { open: 'Lecture.ogg', lengths: new Map([['Lecture.ogg', 187]]), now });
  const rows = list.querySelectorAll('.memo');
  assert.equal(rows.length, 2);
  assert.equal(list.querySelector('img'), null, 'a name never becomes markup');
  assert.equal(rows[0].querySelector('.memo-title').textContent, 'Walk <img src=x onerror=alert(1)>');
  assert.equal(rows[0].querySelector('.memo-date').textContent, 'Today');
  assert.equal(rows[0].querySelector('.memo-dur').textContent, '', 'length not known yet');
  assert.equal(rows[1].querySelector('.memo-dur').textContent, '3:07');
  assert.equal(rows[1].querySelector('[data-memo]').getAttribute('aria-expanded'), 'true');
  assert.ok(rows[1].querySelector('.memo-slot') && !rows[0].querySelector('.memo-slot'), 'only the open row has a player slot');
  renderList(list, [], {});
  assert.ok(/No recordings yet/.test(list.textContent), 'empty state');
  list.remove();
});

test('memos player: play/pause, skip both ways within the clip, keyboard on the waveform', async () => {
  const box = host();
  const p = createPlayer(document, { src: 'blob:fake/1', title: 'Walk', Audio: FakeAudio, decode: fakeDecode(40), actions: {} });
  box.append(p.el);
  await tick(); await frame();
  assert.equal(p.duration, 40, 'duration from the decoded audio');
  const play = p.el.querySelector('[data-p="play"]');
  assert.equal(play.getAttribute('aria-label'), 'Play');
  play.click();
  assert.equal(p.audio.paused, false);
  assert.equal(play.getAttribute('aria-label'), 'Pause');
  play.click();
  assert.equal(p.audio.paused, true);
  p.el.querySelector('[data-p="fwd"]').click();
  assert.equal(p.audio.currentTime, SKIP);
  p.el.querySelector('[data-p="fwd"]').click(); p.el.querySelector('[data-p="fwd"]').click();
  assert.equal(p.audio.currentTime, 40, 'forward stops at the end');
  p.el.querySelector('[data-p="back"]').click();
  assert.equal(p.audio.currentTime, 40 - SKIP);
  const wave = p.el.querySelector('.wave');
  assert.equal(wave.getAttribute('role'), 'slider');
  wave.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  assert.equal(p.audio.currentTime, 0);
  wave.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(p.audio.currentTime, 5);
  wave.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  wave.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.equal(p.audio.currentTime, 0, 'back stops at the start');
  assert.equal(wave.getAttribute('aria-valuemax'), '40');
  assert.ok(/0:00 of 0:40/.test(wave.getAttribute('aria-valuetext')));
  assert.ok(p.el.querySelector('.tleft').textContent.endsWith('0:40'));
  p.destroy();
  assert.ok(!p.el.isConnected && p.audio.paused);
  box.remove();
});

test('memos player: tapping the waveform seeks there; rename and delete call back', async () => {
  const box = host(400);
  let renamed = 0, deleted = 0;
  const p = createPlayer(document, { src: 'blob:fake/2', title: 'Walk', Audio: FakeAudio, decode: fakeDecode(100), actions: { rename: () => renamed++, del: () => deleted++ } });
  box.append(p.el);
  await tick(); await frame();
  const wave = p.el.querySelector('.wave'), r = wave.getBoundingClientRect();
  // Synthetic events have no active hardware pointer for Firefox to capture.
  let captured;
  wave.setPointerCapture = id => { captured = id; };
  wave.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 4, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
  wave.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.right, pointerId: 2 }));
  wave.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right, pointerId: 2 }));
  wave.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
  assert.ok(Math.abs(p.audio.currentTime - 25) < 1.5, 'ignore another finger');
  wave.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left, pointerId: 1 }));
  assert.equal(p.audio.currentTime, 0);
  wave.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
  wave.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right, pointerId: 1 }));
  assert.equal(p.audio.currentTime, 0);
  assert.equal(captured, 1);

  p.el.querySelector('[data-p="rename"]').click();
  p.el.querySelector('[data-p="delete"]').click();
  assert.equal(renamed, 1); assert.equal(deleted, 1);
  p.destroy();
  box.remove();
});

test('memos skip: ±15 s works before the length is known (fresh WebM clip) and after saving', async () => {
  assert.equal(seekTarget(15, NaN, NaN), 15, 'unknown length no longer pins seeks to 0');
  assert.equal(seekTarget(-3, NaN, NaN), 0);
  assert.equal(seekTarget(50, 40, NaN), 40);
  assert.equal(seekTarget(50, NaN, 30), 30, 'seekable range bounds it when that is all there is');
  assert.equal(seekTarget(NaN, 40, NaN), 0);
  // Before saving: a Chromium WebM blob reports Infinity and its decode fails (or is still running).
  const box = host();
  let probe = 0;
  class WebmAudio extends FakeAudio {
    constructor() { super(); this.duration = Infinity; }
    set currentTime(v) { if (v === 1e7) probe++; this._t = v; }
    get currentTime() { return this._t || 0; }
  }
  const p = createPlayer(document, { src: 'blob:fake/9', title: 'Fresh', Audio: WebmAudio, decode: async () => null });
  box.append(p.el);
  p.audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(probe, 1, 'probes for the real length');
  p.el.querySelector('[data-p="fwd"]').click();
  assert.equal(p.audio.currentTime, SKIP, 'forward 15 before the length is found');
  p.el.querySelector('[data-p="fwd"]').click();
  p.el.querySelector('[data-p="back"]').click();
  assert.equal(p.audio.currentTime, SKIP);
  p.audio.duration = 95; p.audio.dispatchEvent(new Event('durationchange'));
  assert.equal(p.duration, 95);
  p.el.querySelector('[data-p="fwd"]').click();
  assert.equal(p.audio.currentTime, 2 * SKIP);
  p.destroy();
  // After saving: the file from /file?path= with a known length.
  const q = createPlayer(document, { src: '/file?path=voice-notes%2Fa.ogg', title: 'Saved', Audio: FakeAudio, decode: fakeDecode(3600), actions: {} });
  box.append(q.el);
  await tick();
  q.seek(1800);
  q.el.querySelector('[data-p="fwd"]').click();
  assert.equal(q.audio.currentTime, 1800 + SKIP);
  q.el.querySelector('[data-p="back"]').click(); q.el.querySelector('[data-p="back"]').click();
  assert.equal(q.audio.currentTime, 1800 - SKIP);
  q.seek(3599); q.el.querySelector('[data-p="fwd"]').click();
  assert.equal(q.audio.currentTime, 3600, 'stops at the end');
  q.destroy();
  box.remove();
});

test('memos player: long takes are not decoded; known length and bars skip the decode', async () => {
  let decoded = 0;
  const decode = async () => { decoded++; return { peaks: flatPeaks(RAW_BARS), duration: 10 }; };
  const big = createPlayer(document, { src: 'x', Audio: FakeAudio, decode, size: DECODE_MAX + 1 });
  const known = createPlayer(document, { src: 'y', Audio: FakeAudio, decode, duration: 3600, peaks: [0.1, 0.5, 1] });
  await tick();
  assert.equal(decoded, 0);
  assert.equal(known.duration, 3600);
  assert.deepEqual(known.bars, [0.1, 0.5, 1]);
  const small = createPlayer(document, { src: 'z', Audio: FakeAudio, decode, size: 1000 });
  await tick();
  assert.equal(decoded, 1);
  big.destroy(); known.destroy(); small.destroy();
});

test('memos sheet: a native take keeps Save and Discard while playback loads; quality picker at rest', async () => {
  const root = host();
  root.className = 'sheet';
  const draw = mountSheet(root, { stream: () => null, level: () => 0.5, quality: () => 'high', Audio: FakeAudio, decode: fakeDecode(3), now: () => 100000 });
  draw({ phase: 'idle', message: '' });
  const sel = root.querySelector('[data-vquality]');
  assert.deepEqual([...sel.options].map((o) => o.value), ['standard', 'high']);
  assert.equal(sel.value, 'high');
  draw({ phase: 'recording', message: '', elapsed: 1000, native: true });
  assert.ok(/screen off/.test(root.textContent));
  draw({ phase: 'review', message: '', url: '', native: true, name: 'a.ogg', canAttach: true, bitrate: 128000, duration: 60000, size: 960000, kbps: 128, peaks: [0.2, 0.4] });
  assert.ok(root.querySelector('[data-v="attach"]') && root.querySelector('[data-v="discard"]') && !root.querySelector('[data-v="savefile"]'));
  assert.ok(/ready to play/.test(root.textContent) && /actual 128 kbps/.test(root.textContent));
  draw({ phase: 'review', message: '', url: '/_sol/v1/blobs/sha256:' + 'b'.repeat(64), native: true, name: 'a.ogg', canAttach: true, bitrate: 128000, duration: 60000, size: 960000, kbps: 128, peaks: [0.2, 0.4] });
  assert.ok(root.querySelector('.player') && root.querySelector('[data-v="savefile"]'));
  draw({ phase: 'idle', message: '' });
  root.remove();
});

test('memos sheet: record button at rest, stop and clock while recording, name and Save after', async () => {
  const root = host();
  root.className = 'sheet';
  const draw = mountSheet(root, { stream: () => null, Audio: FakeAudio, decode: fakeDecode(3), stampOf: () => '2026-12-14 21:07', now: () => 100000 });
  draw({ phase: 'idle', message: '' });
  assert.ok(root.querySelector('[data-v="record"]'), 'record button');
  assert.ok(!root.classList.contains('open'));
  draw({ phase: 'asking', message: '' });
  assert.ok(root.querySelector('[data-v="discard"]') && !root.querySelector('[data-v="record"]'));
  draw({ phase: 'recording', message: '', elapsed: 7420 });
  assert.ok(root.classList.contains('open'));
  assert.equal(root.querySelector('[data-clock]').textContent, '0:07.4');
  assert.ok(root.querySelector('[data-v="stop"]') && root.querySelector('[data-v="discard"]') && root.querySelector('canvas.live-wave'));
  const stop = root.querySelector('[data-v="stop"]');
  draw({ phase: 'recording', message: '', elapsed: 9100 });
  assert.equal(root.querySelector('[data-v="stop"]'), stop, 'the clock ticks without a rebuild');
  assert.equal(root.querySelector('[data-clock]').textContent, '0:09.1');
  draw({ phase: 'stopping', message: '', elapsed: 9100 });
  assert.ok(root.querySelector('[data-v="stop"]').disabled);
  draw({ phase: 'review', message: '', url: 'blob:fake/3', name: '2026-12-14 21-07.webm', title: '', at: 1, canAttach: true, imported: false });
  const name = root.querySelector('[data-vtitle]');
  assert.ok(name && name.placeholder === '2026-12-14 21:07', 'name field shows the default name');
  assert.ok(root.querySelector('[data-v="attach"]').textContent === 'Save' && root.querySelector('[data-v="discard"]') && root.querySelector('[data-v="savefile"]'));
  assert.ok(root.querySelector('.player [data-p="play"]'), 'listen before saving');
  draw({ phase: 'saving', message: '', url: 'blob:fake/3', name: 'x.webm', canAttach: true });
  assert.ok(root.querySelector('[data-v="cancel"]') && !root.querySelector('[data-v="attach"]'));
  draw({ phase: 'error', message: 'Microphone access is blocked.', diag: { name: 'NotAllowedError', step: 'getUserMedia' } });
  assert.ok(/blocked/.test(root.textContent) && /NotAllowedError while getUserMedia/.test(root.textContent));
  assert.ok(root.querySelector('[data-v="record"]') && root.querySelector('[data-v="dismiss"]'), 'can close or try again');
  draw({ phase: 'idle', message: '' });
  assert.ok(!root.querySelector('audio') && !root.querySelector('.player'), 'the review player is gone');
  root.remove();
});

for (const width of [320, 390]) {
  test(`Voice Notes at ${width}px: list, open player and recording sheet fit`, async () => {
    let src = await (await fetch('../ui/index.html')).text();
    src = src.replace('/kit/tokens.css', new URL('../../../ui/kit/tokens.css', location.href).href)
      .replace('/kit/kit.css', new URL('../../../ui/kit/kit.css', location.href).href)
      .replace('/app.css', new URL('../ui/app.css', location.href).href)
      .replace(/<script[^]*?<\/script>/, '');
    const f = document.createElement('iframe');
    f.setAttribute('class', 'test-frame');
    f.width = String(width); f.height = '700';
    document.body.append(f);
    await new Promise((r) => { f.onload = r; f.srcdoc = src; });
    const d = f.contentDocument;
    d.getElementById('side').classList.add('show-voice');
    d.getElementById('recordings').hidden = false;
    const items = [1, 2, 3].map((i) => ({ name: `A fairly long recording name number ${i} that wraps.webm`, size: 1, mtime: Date.now() - i * 864e5 }));
    renderList(d.getElementById('clips'), items, { open: items[0].name, lengths: new Map([[items[0].name, 3725]]) });
    const p = createPlayer(d, { src: 'blob:x', title: 't', Audio: FakeAudio, decode: fakeDecode(3725), actions: { rename() {}, del() {} } });
    d.querySelector('.memo-slot').append(p.el);
    const draw = mountSheet(d.getElementById('clip-review'), { stream: () => null, now: () => Date.now() });
    draw({ phase: 'idle', message: '' });
    await tick(20);
    const w = () => d.documentElement.scrollWidth;
    assert.ok(w() <= width, 'list with player: ' + w());
    const rec = d.querySelector('.rec-btn').getBoundingClientRect();
    assert.ok(rec.width >= 44 && rec.height >= 44, 'record button is a big touch target');
    for (const b of d.querySelectorAll('.player-controls button')) assert.ok(b.getBoundingClientRect().width >= 40, 'control ' + b.dataset.p + ' ' + b.getBoundingClientRect().width);
    draw({ phase: 'recording', message: '', elapsed: 1000 });
    await tick(20);
    assert.ok(w() <= width, 'recording: ' + w());
    draw({ phase: 'idle', message: '' });
    p.destroy();
    f.remove();
  });
}
