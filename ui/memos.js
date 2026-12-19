// Voice Notes tab: the list of recordings, a player with a scrubbable waveform, and the recording
// sheet with a big record button and a live waveform.
//
// The recorder itself (microphone, MediaRecorder, saving) stays in voice.js; this module only
// draws. Names and titles reach the DOM through textContent, never markup. The page has a
// style-src 'self' policy, so nothing here writes a style attribute: sizes go through CSSOM
// custom properties and the waveforms are drawn on canvas.
//
// No DOM work at import time, so test/memos.test.js drives the helpers and builders directly.

import { recordingNote, qualityText, QUALITY } from './voice.js';

/** Seconds the skip buttons move. */
export const SKIP = 15;

const two = (n) => String(n).padStart(2, '0');

/** 75.4 → "1:15", 3725 → "1:02:05"; a duration not known yet → "". */
export function dur(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '';
  const s = Math.floor(sec + 1e-6), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** The running clock while recording, to tenths: 7420 ms → "0:07.4". */
export function liveClock(ms) {
  const t = Math.max(0, Math.floor(ms / 100)), s = Math.floor(t / 10);
  return `${Math.floor(s / 60)}:${two(s % 60)}.${t % 10}`;
}

/** The date line of a recording: "Today", "Yesterday", a weekday within the week, then "Dec 3" or "Dec 3, 2025". */
export function relDay(ms, now = Date.now()) {
  const d = new Date(ms), n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}

/** The time of day a recording was made, "9:41 PM". */
export const timeOf = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "Morning walk.webm" → "Morning walk". */
export const titleOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(0, i) : name; };

/**
 * Reduces samples to n bars between 0 and 1: the loudest sample in each slice, scaled so the
 * loudest bar is 1, with a square root so quiet speech still shows. Silence stays a thin line.
 */
export function peaks(data, n) {
  const out = new Array(n).fill(0);
  if (!data || !data.length || n <= 0) return out;
  const step = data.length / n;
  let max = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
    for (let j = a; j < b && j < data.length; j++) { const v = Math.abs(data[j]); if (v > m) m = v; }
    out[i] = m;
    if (m > max) max = m;
  }
  if (max < 1e-4) return out.fill(0);
  return out.map((v) => Math.sqrt(v / max));
}

/** Fits bars to n slots: the loudest of each group when shrinking, the nearest when growing. */
export function resample(values, n) {
  if (!values.length || n <= 0) return new Array(Math.max(0, n)).fill(0);
  if (values.length === n) return values.slice();
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * values.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * values.length) / n));
    let m = 0;
    for (let j = a; j < b; j++) if (values[j] > m) m = values[j];
    out[i] = m;
  }
  return out;
}

/** How finely a recording is decoded; drawn bars are fitted from this to the width. */
export const RAW_BARS = 480;

/**
 * Files larger than this are not decoded for their waveform: decodeAudioData holds the whole take
 * as PCM (an hour of 48 kHz audio is about 700 MB), which can crash a phone's WebView. They get
 * the even line (or the bars the Android recorder kept) and still play and seek normally.
 */
export const DECODE_MAX = 24e6;

/**
 * Where a seek to sec lands: within [0, duration] when the length is known, else within what the
 * browser says is seekable, else only not before the start (the browser clamps the end itself).
 * A length not known yet must not pin every seek to 0 (the old ±15 s bug on fresh WebM clips).
 */
export function seekTarget(sec, duration, seekableEnd) {
  const t = Math.max(0, Number.isFinite(sec) ? sec : 0);
  if (Number.isFinite(duration) && duration > 0) return Math.min(duration, t);
  if (Number.isFinite(seekableEnd) && seekableEnd > 0) return Math.min(seekableEnd, t);
  return t;
}

/** Bars for a clip whose audio can't be decoded: a quiet, even line, so the scrubber still works. */
export const flatPeaks = (n) => new Array(n).fill(0.08);

/** Colours a canvas reads from its own CSS (custom properties set in app.css). */
function colors(canvas) {
  const cs = canvas.ownerDocument.defaultView.getComputedStyle(canvas);
  const v = (k, d) => cs.getPropertyValue(k).trim() || d;
  return { played: v('--wave-played', '#888'), rest: v('--wave-rest', '#ccc'), head: v('--wave-head', 'red') };
}

/** Sizes a canvas's buffer to its box at the device pixel ratio; returns {ctx, w, h} in CSS pixels. */
function fit(canvas) {
  const r = canvas.getBoundingClientRect(), dpr = canvas.ownerDocument.defaultView.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/** How many bars fit across a canvas of width w (3px bars, 2px gaps). */
export const barsFor = (w) => Math.max(8, Math.floor(w / 5));

/** Draws rounded bars centred on the midline; bars left of progress (0..1) are "played". */
export function drawBars(canvas, values, progress = 0) {
  const { ctx, w, h } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas), n = values.length, slot = w / n, bw = Math.max(1.5, Math.min(3, slot * 0.6));
  ctx.clearRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const bh = Math.max(2, values[i] * (h - 4));
    const x = i * slot + (slot - bw) / 2, y = (h - bh) / 2;
    ctx.fillStyle = (i + 0.5) / n <= progress ? c.played : c.rest;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, bw / 2); else ctx.rect(x, y, bw, bh);
    ctx.fill();
  }
}

/** Decodes an audio URL into bars and its true duration (WebM from Chromium carries none). */
export async function decodePeaks(url, n, AC = globalThis.AudioContext || globalThis.webkitAudioContext, fetchFn = globalThis.fetch) {
  if (!AC || !fetchFn) return null;
  let ctx;
  try {
    const buf = await (await fetchFn(url)).arrayBuffer();
    ctx = new AC();
    const audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p?.then) p.then(res, rej); });
    return { peaks: peaks(audio.getChannelData(0), n), duration: audio.duration };
  } catch { return null; } finally { try { ctx?.close?.(); } catch { /* closed */ } }
}

/**
 * Draws the microphone's level as bars scrolling in from the right while recording. It taps the
 * recorder's own stream (no second getUserMedia) and lets go of it in stop(); the recorder stops
 * the tracks. Returns {stop}.
 */
export function liveWave(canvas, stream, AC = globalThis.AudioContext || globalThis.webkitAudioContext, levelOf = null) {
  const win = canvas.ownerDocument.defaultView;
  let ctx = null, src = null, an = null, raf = 0, stopped = false, last = 0;
  const hist = [];
  try {
    if (AC && stream) {
      ctx = new AC();
      src = ctx.createMediaStreamSource(stream);
      an = ctx.createAnalyser(); an.fftSize = 1024;
      src.connect(an);
    }
  } catch { ctx = null; an = null; }
  const data = an ? new Float32Array(an.fftSize) : null;
  const frame = (t) => {
    if (stopped) return;
    raf = win.requestAnimationFrame(frame);
    if (t - last < 50) return; // 20 bars a second
    last = t;
    let level = 0;
    if (an) { an.getFloatTimeDomainData(data); let sum = 0; for (const v of data) sum += v * v; level = Math.min(1, Math.sqrt(sum / data.length) * 4); } else if (levelOf) level = Math.max(0, Math.min(1, Number(levelOf()) || 0)); // the Android recorder's level
    hist.push(Math.max(0.04, Math.sqrt(level)));
    const n = barsFor(canvas.getBoundingClientRect().width);
    while (hist.length > n) hist.shift();
    const vals = new Array(n - hist.length).fill(0).concat(hist);
    drawBars(canvas, vals, 1);
  };
  raf = win.requestAnimationFrame(frame);
  return {
    stop() {
      stopped = true;
      win.cancelAnimationFrame(raf);
      try { src?.disconnect(); } catch { /* gone */ }
      try { ctx?.close(); } catch { /* closed */ }
    },
    levels: () => hist.slice(),
  };
}

// ---------------------------------------------------------------- small DOM helpers

const SVG = 'http://www.w3.org/2000/svg';
/** The skip buttons' icon: a circular arrow with the seconds inside (drawn here, no image). */
function skipIcon(doc, forward) {
  const s = doc.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 32 32'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'skip-ico');
  const p = doc.createElementNS(SVG, 'path');
  // an open circle with an arrowhead at the top, mirrored for back
  p.setAttribute('d', forward ? 'M16 5a11 11 0 1 1-10.4 7.4M16 5l-4-3.5M16 5l-4 3.5' : 'M16 5a11 11 0 1 0 10.4 7.4M16 5l4-3.5M16 5l4 3.5');
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  const t = doc.createElementNS(SVG, 'text');
  t.setAttribute('x', '16'); t.setAttribute('y', '20.5'); t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'skip-num');
  t.textContent = String(SKIP);
  s.append(p, t);
  return s;
}
function el(doc, tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function icon(doc, name) { const i = doc.createElement('sol-icon'); i.setAttribute('name', name); return i; }
function iconBtn(doc, act, label, name, cls = '') {
  const b = el(doc, 'button', 'plain icon-btn ' + cls); b.type = 'button'; b.dataset.p = act; b.setAttribute('aria-label', label); b.title = label;
  b.append(typeof name === 'string' ? icon(doc, name) : name);
  return b;
}

// ---------------------------------------------------------------- the player

/**
 * A player for one recording or a fresh clip: waveform you can tap or drag to seek (a slider for
 * the keyboard and screen readers: arrows move 5 s, Page keys 15 s, Home/End), the elapsed and
 * remaining time, and back 15 / play / forward 15. opts:
 *   src, title, when (ms), size          what to play and its heading
 *   duration (s), peaks, size (bytes)    what is already known: a known length and bars skip the
 *                                        decode, and files over DECODE_MAX are never decoded
 *   heading: bool                        show the title and date line (desktop detail pane)
 *   actions: {rename, del, save}         extra buttons; rename/del get (player) when tapped
 *   Audio, AC, fetch                     injectable for tests
 * Returns {el, audio, play(), pause(), seek(sec), destroy(), get duration()}.
 */
export function createPlayer(doc, opts) {
  const Audio = opts.Audio || doc.defaultView.Audio;
  const root = el(doc, 'div', 'player');
  const audio = new Audio();
  audio.preload = 'metadata';
  let duration = Number.isFinite(opts.duration) && opts.duration > 0 ? opts.duration : NaN, raw = null, destroyed = false, dragPointer = null, raf = 0;

  if (opts.heading) {
    const head = el(doc, 'div', 'player-head');
    const h = el(doc, 'h2', 'player-title', opts.title || '');
    const sub = el(doc, 'p', 'player-sub muted', opts.when ? `${relDay(opts.when)} at ${timeOf(opts.when)}` : '');
    const text = el(doc, 'div', 'player-text'); text.append(h, sub);
    head.append(text);
    if (opts.actions?.save) {
      const a = el(doc, 'a', 'button plain icon-btn'); a.href = opts.src; a.download = opts.actions.save; a.setAttribute('aria-label', 'Save file'); a.title = 'Save file'; a.dataset.p = 'save';
      a.append(icon(doc, 'download'));
      head.append(a);
    }
    root.append(head);
  }

  const wave = el(doc, 'div', 'wave');
  wave.tabIndex = 0;
  wave.setAttribute('role', 'slider');
  wave.setAttribute('aria-label', 'Position in ' + (opts.title || 'recording'));
  wave.setAttribute('aria-valuemin', '0');
  const canvas = el(doc, 'canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const head = el(doc, 'span', 'wave-head');
  head.setAttribute('aria-hidden', 'true');
  wave.append(canvas, head);
  const times = el(doc, 'div', 'player-times');
  const tNow = el(doc, 'span', 'tnow', '0:00'), tLeft = el(doc, 'span', 'tleft', '');
  times.append(tNow, tLeft);

  const ctl = el(doc, 'div', 'player-controls');
  const playBtn = el(doc, 'button', 'play-btn'); playBtn.type = 'button'; playBtn.dataset.p = 'play';
  const playIco = icon(doc, 'play'); playBtn.append(playIco);
  const back = iconBtn(doc, 'back', `Back ${SKIP} seconds`, skipIcon(doc, false), 'skip');
  const fwd = iconBtn(doc, 'fwd', `Forward ${SKIP} seconds`, skipIcon(doc, true), 'skip');
  const left = el(doc, 'span', 'ctl-side'), right = el(doc, 'span', 'ctl-side');
  if (opts.actions?.rename) left.append(iconBtn(doc, 'rename', 'Rename', 'edit'));
  if (opts.actions?.del) right.append(iconBtn(doc, 'delete', 'Delete', 'trash', 'del'));
  ctl.append(left, back, playBtn, fwd, right);
  root.append(wave, times, ctl);

  let probing = false, probeBack = 0; // see the duration probe below
  const pos = () => (probing ? probeBack : Number.isFinite(audio.currentTime) ? audio.currentTime : 0);
  const known = () => Number.isFinite(duration) && duration > 0;
  function paint() {
    const p = known() ? Math.min(1, pos() / duration) : 0;
    wave.style.setProperty('--p', String(p));
    tNow.textContent = dur(pos()) || '0:00';
    tLeft.textContent = known() ? '\u2212' + dur(Math.max(0, duration - pos())) : '';
    wave.setAttribute('aria-valuemax', known() ? String(Math.round(duration)) : '0');
    wave.setAttribute('aria-valuenow', String(Math.round(pos())));
    wave.setAttribute('aria-valuetext', known() ? `${dur(pos())} of ${dur(duration)}` : dur(pos()) || '0:00');
    const w = canvas.getBoundingClientRect().width;
    if (raw && canvas.isConnected && w) drawBars(canvas, resample(raw, barsFor(w)), p);
  }
  function setPlaying(on) {
    root.classList.toggle('playing', on);
    playIco.setAttribute('name', on ? 'pause' : 'play');
    playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
    playBtn.setAttribute('aria-pressed', String(on));
  }
  setPlaying(false);
  const loop = () => { paint(); if (!audio.paused) raf = doc.defaultView.requestAnimationFrame(loop); };
  audio.addEventListener('play', () => { setPlaying(true); doc.defaultView.cancelAnimationFrame(raf); loop(); });
  audio.addEventListener('pause', () => { setPlaying(false); paint(); });
  audio.addEventListener('ended', () => { setPlaying(false); paint(); });
  audio.addEventListener('timeupdate', paint);
  // Chromium's WebM has no duration (Infinity) until played through: seeking far past the end once
  // makes the browser find it; then go back to where the person was (fixDuration in voice.js).
  audio.addEventListener('loadedmetadata', () => {
    if (!known() && Number.isFinite(audio.duration) && audio.duration > 0) { duration = audio.duration; paint(); return; }
    if (audio.duration === Infinity && !probing) { probeBack = pos(); probing = true; try { audio.currentTime = 1e7; } catch { probing = false; } }
  });
  audio.addEventListener('durationchange', () => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    if (!known()) duration = audio.duration;
    if (probing) { probing = false; try { audio.currentTime = probeBack; } catch { /* not seekable */ } }
    paint();
  });

  function seekableEnd() {
    try { const r = audio.seekable; return r && r.length ? r.end(r.length - 1) : NaN; } catch { return NaN; }
  }
  function seek(sec) {
    probing = false; // the person's seek wins over going back after the probe
    try { audio.currentTime = seekTarget(sec, duration, seekableEnd()); } catch { /* not seekable yet */ }
    paint();
  }
  function play() { const p = audio.play(); if (p?.catch) p.catch(() => setPlaying(false)); }
  function pause() { audio.pause(); }

  const fromX = (x) => { const r = wave.getBoundingClientRect(); return known() && r.width ? Math.max(0, Math.min(1, (x - r.left) / r.width)) * duration : 0; };
  wave.addEventListener('pointerdown', (e) => {
    if (!known() || dragPointer !== null || e.button !== 0) return;
    wave.setPointerCapture?.(e.pointerId);
    dragPointer = e.pointerId;
    seek(fromX(e.clientX)); e.preventDefault();
  });
  wave.addEventListener('pointermove', (e) => { if (dragPointer === e.pointerId) seek(fromX(e.clientX)); });
  const end = (e) => { if (dragPointer === e.pointerId) dragPointer = null; };
  wave.addEventListener('lostpointercapture', end);
  wave.addEventListener('pointerup', end); wave.addEventListener('pointercancel', end);
  wave.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -SKIP, PageUp: SKIP }[e.key];
    if (step) { seek(pos() + step); e.preventDefault(); } else if (e.key === 'Home') { seek(0); e.preventDefault(); } else if (e.key === 'End' && known()) { seek(duration); e.preventDefault(); } else if (e.key === ' ' || e.key === 'Enter') { (audio.paused ? play : pause)(); e.preventDefault(); }
  });
  ctl.addEventListener('click', (e) => {
    const act = e.target.closest('[data-p]')?.dataset.p;
    if (act === 'play') (audio.paused ? play : pause)();
    else if (act === 'back') seek(pos() - SKIP);
    else if (act === 'fwd') seek(pos() + SKIP);
    else if (act === 'rename') opts.actions.rename(api);
    else if (act === 'delete') opts.actions.del(api);
  });

  // Bars as soon as the box has a size; the decoded audio replaces the placeholder line.
  raw = Array.isArray(opts.peaks) && opts.peaks.length ? opts.peaks.slice() : flatPeaks(RAW_BARS);
  const ro = typeof doc.defaultView.ResizeObserver === 'function' ? new doc.defaultView.ResizeObserver(() => paint()) : null;
  ro?.observe(wave);
  if (opts.src) audio.src = opts.src;
  const decodeIt = opts.src && !(Array.isArray(opts.peaks) && opts.peaks.length && known()) && !(opts.size > DECODE_MAX);
  if (decodeIt) {
    (opts.decode || decodePeaks)(opts.src, RAW_BARS, opts.AC, opts.fetch).then((r) => {
      if (destroyed || !r) return;
      raw = r.peaks;
      if (Number.isFinite(r.duration) && r.duration > 0) duration = r.duration;
      opts.onDuration?.(duration);
      paint();
    });
  }
  doc.defaultView.requestAnimationFrame(paint);

  const api = {
    el: root, audio, play, pause, seek,
    get duration() { return duration; },
    get bars() { return raw; },
    destroy() { destroyed = true; ro?.disconnect(); doc.defaultView.cancelAnimationFrame(raf); audio.pause(); audio.removeAttribute('src'); try { audio.load(); } catch { /* jsdom */ } root.remove(); },
  };
  return api;
}

// ---------------------------------------------------------------- the list

/**
 * Draws the recordings into list: one row each with the title, date and length; the row whose
 * name is open gets aria-expanded and a slot for the player (phones put it there). items:
 * [{name, size, mtime}] newest first; lengths: Map name → seconds. Rows are buttons with
 * data-memo; the app handles the clicks.
 */
export function renderList(list, items, { open, lengths = new Map(), now = Date.now() } = {}) {
  const doc = list.ownerDocument;
  const rows = items.map((it) => {
    const row = el(doc, 'div', 'memo');
    row.setAttribute('role', 'listitem');
    row.dataset.name = it.name;
    const b = el(doc, 'button', 'memo-head');
    b.type = 'button'; b.dataset.memo = it.name;
    b.setAttribute('aria-expanded', String(it.name === open));
    const title = el(doc, 'span', 'memo-title', titleOf(it.name));
    const meta = el(doc, 'span', 'memo-meta');
    meta.append(el(doc, 'span', 'memo-date', it.mtime ? relDay(it.mtime, now) : ''), el(doc, 'span', 'memo-dur', dur(lengths.get(it.name))));
    b.append(title, meta);
    row.append(b);
    if (it.name === open) { row.classList.add('open'); row.append(el(doc, 'div', 'memo-slot')); }
    return row;
  });
  if (!items.length) {
    const e = el(doc, 'div', 'memo-empty');
    e.append(el(doc, 'p', 'memo-empty-title', 'No recordings yet'), el(doc, 'p', 'muted', 'Tap the red button to record. Recordings are saved in Notes/voice-notes.'));
    list.replaceChildren(e);
    list.removeAttribute('role');
    return;
  }
  list.setAttribute('role', 'list');
  list.replaceChildren(...rows);
}

// ---------------------------------------------------------------- the recording sheet

/**
 * The bottom of the Voice Notes tab, drawn from the recorder's view (voice.js): at rest one big
 * round record button; while recording a sheet with the clock, a live waveform and a stop
 * button; after Stop the clip to listen to with an optional title, Save and Discard. Buttons
 * carry data-v like the in-note panel (the app handles them); the record button is data-v
 * "record". deps: {stream() → MediaStream|null, level() → 0..1 (the Android recorder's),
 * quality() → the chosen QUALITY id (shows the picker), AC, Audio, decode, now}. Returns redraw(v).
 */
export function mountSheet(root, deps = {}) {
  const doc = root.ownerDocument;
  let key = '', wave = null, player = null;
  const now = deps.now || (() => Date.now());
  const btn = (act, label, cls = '') => { const b = el(doc, 'button', cls, label); b.type = 'button'; b.dataset.v = act; return b; };
  const recBtn = (stop) => {
    const b = el(doc, 'button', 'rec-btn' + (stop ? ' stop' : ''));
    b.type = 'button'; b.dataset.v = stop ? 'stop' : 'record';
    b.setAttribute('aria-label', stop ? 'Stop recording' : 'Record');
    b.append(el(doc, 'span', 'rec-core'));
    return b;
  };
  // The recording quality for new takes (exactly two targets); data-vquality, the app stores it.
  const qualityPicker = (cur) => {
    const l = el(doc, 'label', 'rec-quality');
    const sel = el(doc, 'select'); sel.dataset.vquality = '';
    for (const q of QUALITY) { const o = el(doc, 'option', '', q.label); o.value = q.id; o.selected = q.id === cur; sel.append(o); }
    l.append(el(doc, 'span', 'muted', 'Quality'), sel);
    return l;
  };
  function teardown() { wave?.stop(); wave = null; player?.destroy(); player = null; }

  return function draw(v) {
    const k = [v.phase, v.message, v.url, v.native, v.notifications, v.wake, v.diag?.name, v.diag?.step].join('\u0001');
    const clockEl = root.querySelector('[data-clock]');
    if (k === key) { if (clockEl) clockEl.textContent = liveClock(v.elapsed); return; }
    const had = root.contains(doc.activeElement) ? doc.activeElement.dataset.v || (doc.activeElement.matches?.('[data-vtitle]') ? 'title' : '') : '';
    key = k;
    teardown();
    root.dataset.phase = v.phase;
    const kids = [];
    const open = !(v.phase === 'idle' && !v.message);
    root.classList.toggle('open', open);
    switch (v.phase) {
      case 'asking': {
        kids.push(el(doc, 'p', 'sheet-title', 'New Recording'), el(doc, 'p', 'sheet-msg muted', 'Waiting for microphone permission…'));
        const row = el(doc, 'div', 'sheet-row'); row.append(btn('discard', 'Cancel', 'ghost'));
        kids.push(row);
        break;
      }
      case 'recording':
      case 'stopping': {
        const at = now() - v.elapsed;
        kids.push(el(doc, 'p', 'sheet-title', 'New Recording'), el(doc, 'p', 'sheet-sub muted', `${relDay(at, now())} at ${timeOf(at)}`));
        const c = el(doc, 'canvas', 'live-wave'); c.setAttribute('aria-hidden', 'true');
        const clock = el(doc, 'p', 'sheet-clock', liveClock(v.elapsed)); clock.dataset.clock = '';
        clock.setAttribute('role', 'timer');
        kids.push(c, clock);
        const note = recordingNote(v);
        if (note) kids.push(el(doc, 'p', 'sheet-msg muted rec-note', note));
        const row = el(doc, 'div', 'sheet-row rec-row');
        const discard = btn('discard', 'Discard', 'plain discard');
        const stop = recBtn(true); stop.disabled = v.phase === 'stopping';
        row.append(discard, stop, el(doc, 'span', 'spacer'));
        kids.push(row);
        root.replaceChildren(...kids);
        const s = deps.stream?.();
        if (v.phase === 'recording') wave = liveWave(c, s, deps.AC, v.native ? deps.level : null);
        break;
      }
      case 'review':
      case 'error':
      case 'saving': {
        const has = !!(v.url || v.native);
        kids.push(el(doc, 'p', 'sheet-title', v.phase === 'saving' ? 'Saving…' : v.phase === 'error' && !has ? 'Can’t record' : 'New Recording'));
        if (v.message) { const m = el(doc, 'p', 'sheet-msg', v.message); m.setAttribute('role', 'status'); kids.push(m); }
        if (v.diag && v.phase === 'error') kids.push(el(doc, 'p', 'sheet-msg muted vm-diag', `Details: ${v.diag.name} while ${v.diag.step}`));
        if (has && v.canAttach && !v.imported && v.phase !== 'saving') {
          const t = el(doc, 'input', 'sheet-name');
          t.type = 'text'; t.value = v.title; t.maxLength = 100; t.autocomplete = 'off'; t.dataset.vtitle = '';
          t.placeholder = v.at ? (deps.stampOf ? deps.stampOf(v.at) : '') : 'Title';
          t.setAttribute('aria-label', 'Name (optional; blank uses the date and time)');
          kids.push(t);
        }
        if (v.url) {
          player = createPlayer(doc, { src: v.url, title: 'the new recording', Audio: deps.Audio, AC: deps.AC, decode: deps.decode, duration: v.duration ? v.duration / 1000 : NaN, peaks: v.peaks, size: v.size });
          kids.push(player.el);
        } else if (v.native && v.phase !== 'saving') kids.push(el(doc, 'p', 'sheet-msg muted', 'Getting the recording ready to play…'));
        const q = qualityText(v);
        if (q && has) kids.push(el(doc, 'p', 'sheet-sub muted sheet-quality', q));
        const row = el(doc, 'div', 'sheet-row');
        if (v.phase === 'saving') row.append(btn('cancel', 'Cancel', 'ghost'));
        else {
          row.append(btn(has ? 'discard' : 'dismiss', has ? 'Discard' : 'Close', has ? 'plain discard' : 'ghost'));
          if (v.url) {
            const a = el(doc, 'a', 'button ghost vm-save', 'Save file'); a.href = v.url; a.download = v.name || 'voice note'; a.dataset.v = 'savefile';
            row.append(a);
          }
          if (has && v.canAttach) row.append(btn('attach', v.phase === 'error' ? 'Try again' : 'Save', 'primary'));
        }
        kids.push(row);
        break;
      }
      case 'idle':
      default:
        if (v.message) { const m = el(doc, 'p', 'sheet-msg', v.message); m.setAttribute('role', 'status'); const row = el(doc, 'div', 'sheet-row'); row.append(btn('dismiss', 'OK', 'ghost')); kids.push(m, row); }
        break;
    }
    if (v.phase !== 'recording' && v.phase !== 'stopping') {
      if (v.phase === 'idle' || (v.phase === 'error' && !v.url && !v.native)) { const dock = el(doc, 'div', 'dock'); dock.append(recBtn(false)); if (deps.quality) dock.append(qualityPicker(deps.quality())); kids.push(dock); }
      root.replaceChildren(...kids);
    }
    const want = had && (had === 'title' ? root.querySelector('[data-vtitle]') : root.querySelector(`[data-v="${had}"]`));
    if (want) want.focus();
    else if (had || doc.activeElement === doc.body) {
      const first = v.phase === 'recording' ? root.querySelector('[data-v="stop"]') : v.phase === 'review' ? root.querySelector('[data-vtitle]') || root.querySelector('[data-v="attach"]') : null;
      if (first && had) first.focus();
    }
  };
}
