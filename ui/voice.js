// Voice memos: Record → Stop → review (listen, Discard) → Attach → play in the preview.
//
// The microphone is asked for only by record(), which the app calls from the Record button's
// click, never on load or in the background. Every way out (Stop, Discard, switching or closing
// the note, the page going hidden, a failure, teardown) stops every track and revokes every object
// URL. A clip belongs to the note it was recorded in (a target {path} the app keeps current when it
// renames that note); it is attached there and its link is only typed into that note, so a rename,
// delete or note switch mid-recording or mid-save never puts it in the wrong note. A failed save
// keeps the clip for another try or a download.
//
// The file goes through the existing blob upload and notes.attach, under its real MIME type and
// extension; the Markdown is the plain relative link notes.attach returns (no image syntax, no
// HTML). enhanceAudio() then gives local audio links in the preview a native player (controls, no
// autoplay, same-origin /file URLs only).
//
// In the Sol Android app (deps.native, from native-rec.js) the shell records instead: its
// microphone foreground service keeps the take going with the screen locked, in another app or
// with Notes closed, until Stop here or on its notification. leave() then never stops it; a page
// that loads while a take is running or waiting calls resume() to show it again with its real
// elapsed time. Stopping uploads the finished file once (streamed by the shell) for review, and
// saving hands that blob to the same notes.recording / notes.attach calls, then tells the shell to
// delete its copy. A take is never silently dropped: a cut-off or failed take comes back for
// review with what was captured and the reason.
//
// No imports and no DOM work at import time, so test/voice.test.js drives it with fakes.

/** File names that the preview plays and the attach flow treats as audio. */
export const AUDIO_EXT = /\.(webm|weba|ogg|oga|opus|m4a|aac|mp3|wav|flac)$/i;

// Container types Notes can store under a real extension, in the order the recorder is asked.
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4', 'audio/aac'];
const EXT = {
  'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/opus': '.opus', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a',
  'audio/aac': '.aac', 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav',
  'audio/wave': '.wav', 'audio/flac': '.flac', 'audio/x-flac': '.flac',
};

/** The file extension for an audio MIME type ("audio/webm;codecs=opus" → ".webm"), or "". */
export function extFor(mime) {
  return EXT[String(mime || '').split(';')[0].trim().toLowerCase()] || '';
}

/** A name for a file with no usable name (pasted, or from a picker that gives none), from its type. */
export function fileName(f) {
  const n = f?.name || '';
  if (/\.[a-z0-9]{1,8}$/i.test(n)) return n;
  const ext = extFor(f?.type) || (/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(f?.type || '') ? '.' + f.type.slice(6).replace('jpeg', 'jpg') : '');
  return (n || (extFor(f?.type) ? 'audio' : f?.type?.startsWith('image/') ? 'image' : 'file')) + ext;
}

/** Whether a picked or dropped file is audio (by type, or by name when the picker gives no type). */
export const isAudio = (f) => /^audio\//i.test(f?.type || '') || (!f?.type && AUDIO_EXT.test(f?.name || ''));

/** The first type the recorder can make that Notes can store; "" to let a recorder without
 * isTypeSupported pick (checked after recording); null when there is none. */
export function pickType(MR) {
  if (!MR) return null;
  if (typeof MR.isTypeSupported !== 'function') return '';
  return TYPES.find((t) => { try { return MR.isTypeSupported(t); } catch { return false; } }) ?? null;
}

export const MSG = {
  insecure: 'Recording needs a secure page (HTTPS or this device). You can still import an audio file.',
  nomedia: "This browser or app can't use the microphone. You can still import an audio file.",
  norecorder: "This browser can't record audio. You can still import an audio file.",
  codec: "This browser can't record in a format Notes can store (WebM, Ogg or MP4 audio). You can still import an audio file.",
  denied: 'Microphone access is blocked. Allow it in the browser or app settings to record, or import an audio file.',
  nomic: 'No microphone was found. You can still import an audio file.',
  // Capture could not start. NotReadableError says only that the device could not be read: another
  // app is one possible cause, a system block or a WebView missing an audio permission are others.
  capture: "Couldn't start the microphone. Another app may be using it, or the system blocked capture. Try again, or import an audio file.",
  recorder: "The recorder failed. Try again, or import an audio file.",
  empty: 'Nothing was recorded.',
  interrupted: 'Recording stopped early because the microphone went away. Listen before you attach it.',
  recorderStopped: 'The recorder stopped because of an error. What was captured is kept; listen before you attach it.',
  gone: 'The note this memo was recorded in was renamed or deleted elsewhere. Attach it here, save the file, or discard it.',
  nativeStopped: 'The recording stopped early. What was captured is kept; listen before you save it.',
  upload: "Couldn't read the recording from the phone's storage: ",
};

/** Recording quality targets: exactly these two, 128 kbps by default. */
export const QUALITY = [
  { id: 'standard', bps: 128000, label: 'Standard (128 kbps)' },
  { id: 'high', bps: 256000, label: 'High (256 kbps)' },
];
/** The bitrate for a stored quality id; anything else is the default. */
export const qualityBps = (id) => (QUALITY.find((q) => q.id === id) || QUALITY[0]).bps;
/** The average bitrate a file really has, in kbps (bytes * 8 / milliseconds), or 0 when unknown. */
export function measuredKbps(bytes, ms) {
  return bytes > 0 && ms > 0 ? Math.round((bytes * 8) / ms) : 0;
}

/** Why recording can't start here (a MSG key), or "" when it can. */
export function unsupported(env) {
  if (!env.secure) return 'insecure';
  if (typeof env.getUserMedia !== 'function') return 'nomedia';
  if (typeof env.MediaRecorder !== 'function') return 'norecorder';
  if (pickType(env.MediaRecorder) === null) return 'codec';
  return '';
}

/** What a getUserMedia failure means: {msg, kind}. kind: denied | nodevice | capture | unsupported | other. */
function micError(e) {
  switch (e?.name) {
    case 'NotAllowedError': case 'SecurityError': case 'PermissionDeniedError': return { kind: 'denied', msg: MSG.denied };
    case 'NotFoundError': case 'OverconstrainedError': case 'DevicesNotFoundError': return { kind: 'nodevice', msg: MSG.nomic };
    case 'NotReadableError': case 'AbortError': case 'TrackStartError': return { kind: 'capture', msg: MSG.capture };
    case 'NotSupportedError': return { kind: 'unsupported', msg: MSG.nomedia }; // e.g. Chromium with no way to show the permission prompt
    default: return { kind: 'other', msg: 'Could not start recording: ' + (e?.message || e?.name || String(e)) };
  }
}

const two = (n) => String(n).padStart(2, '0');
/** "2026-12-13 05-30.webm": the default name, the local time the clip was made (no characters a file name can't hold). */
export function memoName(date, ext) {
  return stamp(date, '-') + ext;
}
/** Local date and time to the minute: stamp(d) "2026-12-13 20:43" (a title), stamp(d, '-') "2026-12-13 20-43" (file names). */
export function stamp(date, colon = ':') {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}${colon}${two(date.getMinutes())}`;
}
/** A person's title for a clip as a file stem: no characters a file name can't hold, at most 100. "" when nothing is left. */
export function stemFor(title) {
  const t = String(title || '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '-').trim().replace(/^[ .-]+|[ .-]+$/g, '');
  return Array.from(t).slice(0, 100).join('').trim();
}
/** 75000 → "1:15". */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ':' + two(s % 60);
}
/** 3500000 → "3.3 MB". */
export function sizeText(n) {
  return n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
}

/**
 * The recorder. deps:
 *   secure, getUserMedia(constraints), MediaRecorder   the browser's (absent where unsupported)
 *   putBlob(file) → {hash}, call(action, args)        the Sol SDK
 *   insert(markdown, target) → boolean                types the link into the open note when it
 *                                                     is still target's note; false otherwise
 *   onChange(view)                                    redraw
 *   native                                            the Android shell's recorder (native-rec.js), or null
 *   quality() → bitrate                               the chosen target (128000 or 256000)
 *   startText(code), nativeText(state) → string       Android start errors and cut-off reasons, in words
 *   wakeLock() → sentinel                             screen wake lock, the fallback for browser capture
 *   createURL, revokeURL, Blob, File, now, setInterval, clearInterval   (defaults: the browser's)
 */
export function createRecorder(deps) {
  const d = {
    createURL: (b) => URL.createObjectURL(b), revokeURL: (u) => URL.revokeObjectURL(u),
    Blob: globalThis.Blob, File: globalThis.File, now: () => Date.now(),
    setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t),
    setTimeout: (f, ms) => setTimeout(f, ms), onChange() {}, ...deps,
  };
  let phase = 'idle', message = '', target = null, started = 0, elapsed = 0;
  let stream = null, rec = null, chunks = [], type = '', timer = 0, interrupted = false, recFailed = false;
  let diag = null; // {name, step}: the last failure's error name and lifecycle step; never audio, never the message text
  let clip = null; // {blob, type, ext, name, url, target, markdown?}
  let seq = 0; // bumps on every cancel, so a late permission answer or recorder event is ignored
  let saveSeq = 0;
  const nat = d.native || null;
  let notifications = true;
  let natId = ''; // the native take being recorded
  let natOff = null;
  // Until recStart settles, its reply belongs to recordNative even after Cancel.
  let startingNative = false;
  let wake = null; // screen wake lock sentinel (browser capture only)
  let bps = 0; // the target this take was asked for

  const view = () => ({
    phase, message, target: clip?.target || target,
    elapsed: phase === 'recording' ? d.now() - started : elapsed,
    name: clip ? nameOf(clip) : '', title: clip?.title || '', at: clip?.at || 0, imported: !!clip?.imported, diag, url: clip?.url || '', size: clip?.blob?.size || clip?.size || 0,
    canAttach: !!clip?.ext, orphan: message === MSG.gone,
    notifications, native: !!(natId || clip?.native), bitrate: clip?.bitrate || bps, kbps: clip ? measuredKbps(clip.blob?.size || clip.size || 0, clip.duration || 0) : 0,
    duration: clip?.duration || 0, peaks: clip?.peaks || null, wake: !!wake, gaps: clip?.gaps || [],
  });
  const nameOf = (c) => (c.imported ? c.name : (stemFor(c.title) || c.stamp) + c.ext);
  const emit = () => d.onChange(view());
  const set = (p, msg = '') => { phase = p; message = msg; emit(); };

  function release() {
    if (timer) { d.clearInterval(timer); timer = 0; }
    if (rec) { rec.ondataavailable = rec.onstop = rec.onerror = null; try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ } }
    rec = null;
    if (stream) for (const t of stream.getTracks()) { t.onended = null; try { t.stop(); } catch { /* gone */ } }
    stream = null;
    unwake();
  }
  // Keep-screen-awake is a fallback for browser capture only (a page's MediaRecorder stops when
  // the screen goes off); it is held only while recording and released on every way out.
  async function wakeUp() {
    if (!d.wakeLock || wake) return;
    try { const s = await d.wakeLock(); if (phase === 'recording' && !natId && !wake) { wake = s; emit(); } else s?.release?.(); } catch { /* not allowed: record anyway */ }
  }
  function unwake() { const s = wake; wake = null; try { s?.release?.(); } catch { /* gone */ } }
  function dropClip() {
    if (clip?.url && !clip.hash) d.revokeURL(clip.url); // a native clip's URL is the blob store's, not an object URL
    clip = null;
  }
  function failStart(msg) { release(); if (!target?.standalone) target = null; set('error', msg); return false; }

  /** Starts recording into target's note. Call only from the Record button's click. */
  async function record(t) {
    if (phase === 'asking' || phase === 'recording' || phase === 'stopping' || phase === 'saving' || clip) return false;
    if (nat) return startingNative ? false : recordNative(t);
    target = t; diag = null;
    const why = unsupported(d);
    if (why) return failStart(MSG[why]);
    const my = ++seq;
    bps = d.quality?.() || 0;
    type = pickType(d.MediaRecorder);
    interrupted = false; recFailed = false; elapsed = 0;
    set('asking');
    let st;
    try { st = await d.getUserMedia({ audio: true }); } catch (e) {
      if (my !== seq) return false;
      diag = { name: e?.name || 'Error', step: 'getUserMedia' };
      return failStart(micError(e).msg);
    }
    if (my !== seq) { for (const tr of st.getTracks()) tr.stop(); return false; } // cancelled while asking
    stream = st;
    const opt = { ...(type ? { mimeType: type } : {}), ...(bps ? { audioBitsPerSecond: bps } : {}) };
    try { rec = Object.keys(opt).length ? new d.MediaRecorder(st, opt) : new d.MediaRecorder(st); } catch (e) {
      diag = { name: e?.name || 'Error', step: 'recorder-create' };
      return failStart(e?.name === 'NotSupportedError' ? MSG.codec : MSG.recorder);
    }
    chunks = [];
    rec.ondataavailable = (e) => { if (my === seq && e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => { if (my === seq) done(); };
    rec.onerror = (e) => { if (my === seq) { interrupted = recFailed = true; diag = { name: e?.error?.name || e?.name || 'Error', step: 'recorder' }; stop(); } };
    for (const tr of st.getTracks()) tr.onended = () => { if (my === seq && phase === 'recording') { interrupted = true; diag = { name: 'TrackEnded', step: 'track-ended' }; stop(); } };
    try { rec.start(1000); } catch (e) {
      diag = { name: e?.name || 'Error', step: 'recorder-start' };
      return failStart(MSG.recorder);
    }
    started = d.now();
    timer = d.setInterval(emit, 500);
    set('recording');
    wakeUp();
    return true;
  }

  // ---- the Android shell's recorder

  function listen() {
    if (!natOff) natOff = nat.onChange((st) => natEvent(st));
  }
  /** Asks the shell to start a take for target t (Android may first show its permission prompt). */
  async function recordNative(t) {
    const my = ++seq;
    target = t; elapsed = 0; diag = null; bps = d.quality?.() || 128000;
    listen();
    startingNative = true;
    set('asking');
    let st;
    try { st = await nat.start(bps, JSON.stringify({ path: t?.path || '', standalone: !!t?.standalone })); } catch (e) {
      if (my !== seq) return false;
      const code = e?.code || 'start';
      diag = { name: code, step: 'android-start' };
      return failStart(d.startText?.(code) || MSG.recorder);
    } finally { startingNative = false; }
    if (my !== seq) { nat.discard(st.id); return false; } // cancelled while Android was asking
    live(st);
    return true;
  }
  function live(st) {
    natId = st.id;
    notifications = nat.notifications?.() !== false;
    started = d.now() - (st.elapsed || 0);
    bps = st.bitrate || bps;
    if (!timer) timer = d.setInterval(emit, 500);
    set('recording');
  }
  function natEvent(st) {
    if (!natId || st.id !== natId) {
      // A take started or finished elsewhere (the notification, another Notes page): show it.
      if (!startingNative && !natId && !clip && (phase === 'idle' || phase === 'error') && (st.phase === 'recording' || st.phase === 'finished')) resumeFrom(st);
      return;
    }
    if (st.phase === 'finished') natDone(st);
    else if (st.phase === 'idle' || st.phase === 'none') { natId = ''; if (timer) { d.clearInterval(timer); timer = 0; } target = null; set('idle'); }
  }
  function natDone(st) {
    if (timer) { d.clearInterval(timer); timer = 0; }
    const t = (natId && target) || parseCtx(st.ctx);
    diag = null;
    natId = ''; target = null;
    elapsed = st.duration || st.elapsed || 0;
    const ext = st.ext ? '.' + st.ext : '';
    if (!st.bytes) { if (t?.standalone) target = t; nat.discard(st.id); set(st.error ? 'error' : 'idle', st.error || MSG.empty); return; }
    clip = {
      native: st.id, type: st.mime || '', ext, at: st.started || d.now(), stamp: stamp(new Date(st.started || d.now()), '-'), title: '', name: '',
      url: '', size: st.bytes, duration: st.duration || 0, bitrate: st.bitrate || bps, target: t?.path || t?.standalone ? t : { standalone: true, path: 'voice-notes' },
      peaks: nat.bars(st.id, 120), hash: '', gaps: st.gaps || [],
    };
    const warning = st.interrupted || st.error || clip.gaps.some(([a, b]) => b > a);
    set('review', warning ? (d.nativeText?.(st) || MSG.nativeStopped) : '');
    fetchClip(clip);
  }
  /** Streams the finished file into the blob store once, so it can be heard before saving. */
  async function fetchClip(c) {
    if (c.hash) return;
    if (c.loading) return c.loading;
    c.loading = (async () => {
      try {
        const b = await nat.upload(c.native, nameOf(c));
        if (clip !== c) return;
        c.hash = b.hash; c.size = b.size; c.url = '/_sol/v1/blobs/' + b.hash;
        emit();
      } catch (e) {
        if (clip !== c) return;
        c.uploadError = e?.message || String(e);
        if (phase === 'review') set('error', MSG.upload + c.uploadError);
      } finally { c.loading = null; }
    })();
    return c.loading;
  }
  function parseCtx(s) {
    try { const o = JSON.parse(s || '{}'); return { path: String(o.path || ''), standalone: !!o.standalone }; } catch { return null; }
  }
  function resumeFrom(st) {
    if (st.phase === 'recording') { target = parseCtx(st.ctx); live(st); } else if (st.phase === 'finished') natDone(st);
  }
  /**
   * After a page load: shows a take the shell is still recording (with its real elapsed time) or
   * one that finished or was cut off while Notes was closed. True when there was one.
   */
  function resume() {
    if (!nat || clip || startingNative) return false;
    // A suspended WebView can miss Stop or an interruption while still showing a live take.
    if (natId) {
      const st = nat.state();
      if (st.id !== natId) return false;
      if (st.phase === 'finished') { natDone(st); return true; }
      if (st.phase === 'recording' && phase === 'recording') live(st);
      return false;
    }
    if (phase !== 'idle' && phase !== 'error') return false;
    listen();
    const st = nat.state();
    if (st.phase !== 'recording' && st.phase !== 'finished') return false;
    resumeFrom(st);
    return true;
  }

  /** Stops recording and keeps the clip for review. */
  function stop() {
    if (phase !== 'recording') return;
    if (natId) {
      const my = natId;
      if (timer) { d.clearInterval(timer); timer = 0; }
      elapsed = d.now() - started;
      set('stopping');
      if (!nat.stop()) { const st = nat.state(); if (st.id === my && st.phase === 'finished') natDone(st); else if (st.phase === 'recording') live(st); else natEvent({ id: my, phase: 'idle' }); return; }
      d.setTimeout(() => {
        if (natId !== my || phase !== 'stopping') return;
        const st = nat.state();
        if (st.id !== my) return;
        if (st.phase === 'finished') natDone(st);
        else if (st.phase === 'recording') live(st); // Stop did not take effect. Allow another tap.
      }, 5000);
      return;
    }
    elapsed = d.now() - started;
    if (timer) { d.clearInterval(timer); timer = 0; }
    unwake();
    set('stopping');
    const my = seq;
    let waiting = false;
    try { if (rec && rec.state !== 'inactive') { rec.stop(); waiting = true; } } catch { /* fall through */ }
    // The mic goes off now, not when the recorder gets round to its stop event.
    if (stream) for (const t of stream.getTracks()) { t.onended = null; try { t.stop(); } catch { /* gone */ } }
    if (!waiting) { done(); return; }
    d.setTimeout(() => { if (my === seq && phase === 'stopping') done(); }, 3000); // a recorder that never says stop
  }
  function done() {
    const mime = (chunks[0]?.type || rec?.mimeType || type || '').trim();
    const t = target;
    release();
    target = null;
    if (!chunks.length || !chunks.some((c) => c.size)) { if (t?.standalone) target = t; chunks = []; if (recFailed) set('error', MSG.recorder); else set('idle', MSG.empty); return; }
    const blob = new d.Blob(chunks, { type: mime });
    chunks = [];
    const ext = extFor(mime);
    clip = { blob, type: mime.split(';')[0], ext, at: d.now(), stamp: stamp(new Date(d.now()), '-'), title: '', name: '', url: d.createURL(blob), target: t, duration: elapsed, bitrate: bps };
    if (!ext) set('error', MSG.codec);
    else set('review', interrupted ? (recFailed ? MSG.recorderStopped : MSG.interrupted) : '');
  }

  /** Takes an audio file the person picked (import fallback) into review, for target's note. */
  function take(file, t) {
    if (phase === 'asking' || phase === 'recording' || phase === 'stopping' || phase === 'saving' || clip) return false;
    const name = fileName(file);
    const ext = (AUDIO_EXT.exec(name)?.[0] || extFor(file.type)).toLowerCase();
    clip = { blob: file, type: file.type || '', ext, name: ext && !name.toLowerCase().endsWith(ext) ? name + ext : name, url: d.createURL(file), target: t, imported: true };
    elapsed = 0;
    set('review');
    return true;
  }

  /**
   * Uploads the clip and attaches it to its own note, then types the link there if that note is
   * open. Resolves to "inserted", "stored" (attached, the note isn't open: insertStored() later),
   * "failed" (the clip is kept), or "busy"/"none" when there was nothing to do.
   */
  async function save() {
    if (phase === 'saving') return 'busy';
    if (!clip || !clip.ext || (phase !== 'review' && phase !== 'error')) return 'none';
    const c = clip, my = ++saveSeq;
    set('saving');
    try {
      const name = nameOf(c);
      let hash;
      if (c.native) {
        if (!c.hash) { c.uploadError = ''; await fetchClip(c); }
        if (!c.hash) throw new Error(MSG.upload + (c.uploadError || 'unknown error'));
        hash = c.hash;
      } else if (c.uploadedHash) {
        hash = c.uploadedHash;
      } else {
        const file = typeof d.File === 'function' ? new d.File([c.blob], name, { type: c.blob.type || c.type }) : c.blob;
        hash = (await d.putBlob(file)).hash;
        c.uploadedHash = hash; // A failed attach must not upload the same long recording again.
      }
      if (my !== saveSeq || clip !== c) return 'none';
      if (c.target.standalone) {
        // The previous request may have committed before its reply was lost.
        const args = { name, blob: hash };
        if (c.attemptedName === name) args.retry = true;
        c.attemptedName = name;
        await d.call('notes.recording', args);
        if (my !== saveSeq || clip !== c) return 'none';
        if (c.native) nat.accept(c.native); // saved: the phone's copy can go
        dropClip();
        set('idle');
        return 'saved';
      }
      const r = await d.call('notes.attach', { note: c.target.path, name, blob: hash });
      if (my !== saveSeq || clip !== c) return 'none';
      if (c.native) { nat.accept(c.native); c.native = ''; }
      c.markdown = r.markdown;
    } catch (e) {
      if (my !== saveSeq || clip !== c) return 'none';
      if (e?.code === 'not_found' && !/note/i.test(e?.message || '')) {
        if (c.native) { c.hash = ''; c.url = ''; }
        else c.uploadedHash = '';
      }
      set('error', e?.code === 'not_found' && /note/i.test(e?.message || '') ? MSG.gone : (c.target.standalone ? 'Could not save the recording: ' : 'Could not attach the memo: ') + (e?.message || e) + '. It is kept here; try again.');
      return 'failed';
    }
    return insertStored() ? 'inserted' : 'stored';
  }
  /** Types the attached clip's link into its note if that note is open now; true when it did. */
  function insertStored() {
    if (!clip?.markdown) return false;
    if (!d.insert(clip.markdown, clip.target)) { set('stored'); return false; }
    dropClip();
    set('idle');
    return true;
  }
  /** Gives up on a save in flight (a late answer is ignored); the clip stays for review. */
  function cancelSave() {
    if (phase !== 'saving') return;
    saveSeq++;
    set('review');
  }
  /** The optional title for a recorded clip; blank (or only characters a file name can't hold) means its date and time. */
  function setTitle(text) { if (clip && !clip.imported) clip.title = String(text || ''); }
  /** Moves a clip whose note went away to another note, by the person's choice. */
  function retarget(t) {
    if (!clip || phase === 'saving') return;
    clip.target = t;
    set(clip.markdown ? 'stored' : 'review');
  }

  /** Throws away whatever is in progress or waiting. A save in flight is cancelled first. */
  function discard() {
    seq++; saveSeq++;
    if (natId) nat.discard(natId);
    if (clip?.native) nat.discard(clip.native);
    natId = '';
    release();
    target = null; chunks = [];
    dropClip();
    set('idle');
  }
  /** The note was closed or switched, or the page hid: never keep the mic open for it. */
  // A native take keeps recording: the shell owns it until Stop (here or on its notification).
  function leave() {
    if (natId || (nat && phase === 'asking')) return;
    if (phase === 'asking') { seq++; release(); target = null; set('idle'); } else if (phase === 'recording') stop();
  }
  /** The app is going away: release everything. A native take keeps recording; a native clip stays on the phone. */
  function destroy() { seq++; saveSeq++; natOff?.(); natOff = null; release(); dropClip(); phase = 'idle'; }
  /** Clears a message that has no clip behind it (a start failure, "nothing recorded"). */
  function dismiss() { if (!clip && (phase === 'error' || phase === 'idle')) { target = null; set('idle'); } }

  // stream: the live microphone stream while recording (for a level meter), else null.
  // level(): the native take's input level 0..1 while recording (for a meter), else 0.
  return { record, stop, take, setTitle, save, insertStored, cancelSave, retarget, discard, leave, destroy, dismiss, resume, view, get clip() { return clip; }, get stream() { return phase === 'recording' ? stream : null; }, level: () => (natId && phase === 'recording' ? nat.level() : 0) };
}

// ---------------------------------------------------------------- the panel

/**
 * Draws the recorder panel into el from a view and ctx {current (the clip's note is open),
 * title (that note's title), canHere (a note is open to attach an orphan to)}. Rebuilt only when
 * what it shows changes, so focus and the review player survive the clock ticking; only the
 * clock updates in between. Buttons carry data-v (the app handles the clicks).
 */
export function renderPanel(el, v, ctx) {
  const doc = el.ownerDocument;
  const key = [v.phase, v.message, v.url, v.native, v.notifications, v.wake, ctx.current, ctx.title, ctx.canHere, v.diag?.name, v.diag?.step].join('\u0001');
  if (v.phase === 'idle' && !v.message) { el.hidden = true; el.replaceChildren(); delete el.dataset.key; return; }
  el.hidden = false;
  const clockEl = el.querySelector('[data-clock]');
  if (el.dataset.key === key) { if (clockEl) clockEl.textContent = clock(v.elapsed); return; }
  const had = el.contains(doc.activeElement) ? doc.activeElement.dataset.v : null;
  const changed = el.dataset.phase !== v.phase;
  el.dataset.key = key; el.dataset.phase = v.phase;
  const node = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (act, label, cls = '') => { const b = node('button', cls, label); b.type = 'button'; b.dataset.v = act; return b; };
  const msg = node('p', 'vm-msg');
  msg.setAttribute('role', 'status');
  const row = node('div', 'vm-row');
  const kids = [];
  const forNote = !ctx.current && ctx.title ? ` for “${ctx.title}”` : '';
  switch (v.phase) {
    case 'asking':
      msg.textContent = 'Waiting for microphone permission…';
      row.append(btn('discard', 'Cancel'));
      break;
    case 'recording':
    case 'stopping': {
      const live = node('span', 'vm-live');
      live.append(node('span', 'rec-dot'), node('span', '', 'Recording '), node('span', '', clock(v.elapsed)));
      live.lastChild.dataset.clock = '';
      msg.append(live);
      const stop = btn('stop', 'Stop', 'primary');
      stop.disabled = v.phase === 'stopping';
      row.append(stop, btn('discard', 'Discard', 'danger'));
      const note = recordingNote(v);
      if (note) kids.push(node('p', 'vm-sub muted', note));
      break;
    }
    case 'review':
    case 'error':
    case 'saving':
    case 'stored': {
      const has = !!(v.url || v.native);
      if (v.url) {
        const au = node('audio', 'vm-player');
        au.controls = true; au.preload = 'metadata'; fixDuration(au); au.src = v.url;
        au.setAttribute('aria-label', 'Listen to the memo before attaching it');
        kids.push(au);
      } else if (v.native && v.phase !== 'stored') kids.push(node('p', 'vm-sub muted', 'Getting the recording ready to play…'));
      const what = v.name ? `${v.name}${v.size ? ' · ' + sizeText(v.size) : ''}${forNote}` : '';
      const q = qualityText(v);
      if (q && v.phase !== 'stored') kids.push(node('p', 'vm-sub muted vm-quality', q));
      if (v.phase === 'saving') msg.textContent = `Attaching ${v.name}${forNote}…`;
      else if (v.phase === 'stored') msg.textContent = ctx.current ? `${v.name} is in the attachments; insert its link here.` : `${v.name} is saved in the attachments${forNote}. Open that note to insert its link.`;
      else msg.textContent = v.message || what;
      if (v.phase === 'error' && v.message && what) kids.push(node('p', 'vm-sub muted', what));
      if (v.diag && v.phase === 'error') kids.push(node('p', 'vm-sub muted vm-diag', `Details: ${v.diag.name} while ${v.diag.step}`));
      if (has && v.canAttach && !v.imported && (v.phase === 'review' || v.phase === 'error')) {
        const t = node('input', 'vm-title');
        t.type = 'text'; t.value = v.title; t.placeholder = v.at ? 'Title (optional): ' + stamp(new Date(v.at)) : 'Title (optional)';
        t.maxLength = 100; t.autocomplete = 'off'; t.dataset.vtitle = '';
        t.setAttribute('aria-label', 'Title for this memo (optional; blank uses the date and time)');
        kids.push(t);
      }
      if (v.phase === 'saving') row.append(btn('cancel', 'Cancel'));
      else if (v.phase === 'stored') {
        row.append(ctx.current ? btn('insert', 'Insert link', 'primary') : btn('open', 'Open note', 'primary'));
      } else if (has) {
        if (v.orphan) { if (ctx.canHere) row.append(btn('here', 'Attach here', 'primary')); } else if (!v.canAttach) { /* unknown format: download or discard only */ } else if (ctx.current) row.append(btn('attach', v.phase === 'error' ? 'Try again' : ctx.standalone ? 'Save recording' : 'Attach', 'primary'));
        else row.append(btn('open', 'Open note', 'primary'));
      }
      if (v.url && v.phase !== 'saving') {
        const a = node('a', 'button vm-save', 'Save file');
        a.href = v.url; a.download = v.name || 'voice memo';
        a.dataset.v = 'savefile';
        row.append(a);
      }
      if (v.phase !== 'saving') row.append(has ? btn('discard', v.phase === 'stored' ? 'Dismiss' : 'Discard', v.phase === 'stored' ? '' : 'danger') : btn('dismiss', 'Close'));
      if (!ctx.standalone && !has && v.phase === 'error') row.prepend(btn('import', 'Import audio file', 'primary'));
      break;
    }
    case 'idle': // a message with no clip ("Nothing was recorded")
      msg.textContent = v.message;
      row.append(btn('dismiss', 'Close'));
      break;
  }
  el.replaceChildren(msg, ...kids, row);
  const want = had && el.querySelector(`[data-v="${had}"]`);
  const active = doc.activeElement;
  if (want) want.focus();
  else if (changed && (!active || active === doc.body || active.dataset?.cmd === 'record')) row.querySelector('button:not([disabled])')?.focus();
}

/** What the recording panel says under the clock: how capture survives the screen going off. */
export function recordingNote(v) {
  if (v.native && v.notifications === false) return 'Notifications are off. Recording continues with the screen off. Return to Notes to stop it.';
  if (v.native) return 'Keeps recording with the screen off or in other apps. Stop here or from the notification.';
  if (v.wake) return 'Keeping the screen on: this browser stops recording when the screen turns off.';
  return '';
}
/** "Target 128 kbps · actual 131 kbps", or "" before there is a file. */
export function qualityText(v) {
  if (!v.bitrate || v.imported) return '';
  return `Target ${Math.round(v.bitrate / 1000)} kbps` + (v.kbps ? ` · actual ${v.kbps} kbps` : '');
}

// ---------------------------------------------------------------- playback in the preview

/**
 * Puts a native player after every link in root to a local audio attachment (href
 * "/file?path=…" ending in an audio extension): controls, preload metadata, no autoplay. Players
 * are kept in cache by URL and moved into the new preview on re-render, so a memo that is playing
 * keeps playing while the note is edited. Returns the cache.
 */
// Chromium's MediaRecorder writes WebM with no duration, so a player shows no length or seek bar
// until it has played through. Seeking far past the end once makes the browser find the real
// duration; then go back to the start.
export function fixDuration(au) {
  au.addEventListener('loadedmetadata', () => {
    if (au.duration !== Infinity) return;
    const back = () => {
      if (!Number.isFinite(au.duration)) return;
      au.removeEventListener('durationchange', back);
      au.currentTime = 0;
    };
    au.addEventListener('durationchange', back);
    au.currentTime = 1e7;
  }, { once: true });
  return au;
}

export function enhanceAudio(root, cache = new Map()) {
  const doc = root.ownerDocument, used = new Set();
  for (const a of root.querySelectorAll('a[href^="/file?path="]')) {
    const href = a.getAttribute('href');
    let p = '';
    try { p = new URLSearchParams(href.slice(5)).get('path') || ''; } catch { continue; }
    if (!AUDIO_EXT.test(p)) continue;
    let au = used.has(href) ? null : cache.get(href);
    if (!au) {
      au = doc.createElement('audio');
      au.className = 'memo'; au.controls = true; au.preload = 'metadata'; fixDuration(au); au.src = href;
      au.setAttribute('aria-label', 'Play ' + p.slice(p.lastIndexOf('/') + 1));
      if (!used.has(href)) cache.set(href, au);
    }
    used.add(href);
    a.after(au);
  }
  for (const [href, au] of cache) if (!used.has(href)) { au.pause?.(); cache.delete(href); }
  return cache;
}
