// The Sol Android app's own recorder, as voice.js sees it.
//
// In the Android app, Notes records with the shell's microphone foreground service
// (NotesRecorder in apv022/sol) instead of the WebView's MediaRecorder: the take is written to the
// phone's storage as it is captured and keeps going with the screen locked, in another app, or
// with Notes closed, until Stop (here or on the notification). The page only asks the shell
// (window.SolAndroid.rec*), which answers on the Notes page alone, and listens to its
// "sol-recorder" events. A finished take is streamed by the shell into the Notes app's blob store
// (no copy in page memory); Notes then saves it the usual way and tells the shell to delete its
// copy.
//
// createNative(bridge, win) returns null when the shell has no recorder (a browser, desktop, an
// older app), so voice.js falls back to MediaRecorder. No DOM work at import time.

/** The shell's start errors in Notes' words (keys are NotesRecorder/SolWeb codes). */
export const START_ERR = {
  denied: 'Microphone access is blocked. Allow it for Sol in Android settings to record.',
  permission: 'Microphone access is blocked. Allow it for Sol in Android settings to record.',
  busy: 'A recording is already waiting. Save or discard it first.',
  capture: "Couldn't start the microphone. Another app may be using it. Try again.",
  storage: 'The phone is almost out of storage, so recording could not start.',
  start: "Couldn't start recording. Open Notes and tap Record again.",
};

/** Why a take was cut off, in Notes' words (reason codes from RecFiles.reason). */
export const CUT = {
  reboot: 'The phone restarted during the recording.',
  'force-stop': 'Sol was force-stopped during the recording.',
  permission: 'Microphone access was turned off during the recording.',
  'low-memory': 'Android closed Sol to free memory during the recording.',
  crash: 'Sol stopped unexpectedly during the recording.',
  killed: 'Android closed Sol during the recording.',
  error: 'The microphone stopped with an error.',
  unknown: 'The recording was cut off.',
};

function parse(s) { try { return JSON.parse(s); } catch { return null; } }

export function createNative(bridge, win = globalThis) {
  if (!bridge || typeof bridge.recStart !== 'function' || typeof bridge.recAvailable !== 'function') return null;
  try { if (!bridge.recAvailable()) return null; } catch { return null; }
  const subs = new Set(), uploads = new Map();
  win.addEventListener?.('sol-recorder', (e) => { const st = e.detail; if (st) for (const f of subs) f(st); });
  win.addEventListener?.('sol-recorder-upload', (e) => {
    const r = e.detail, w = r && uploads.get(r.id);
    if (!w) return;
    uploads.delete(r.id);
    if (r.hash) w.resolve({ hash: r.hash, size: r.size }); else w.reject(new Error(r.error || 'Upload failed.'));
  });
  const api = {
    /** The current state: {phase: idle|starting|recording|finished, id, elapsed, ...}. */
    state: () => parse(bridge.recState()) || { phase: 'idle' },
    /** Calls f(state) on every change; returns the unsubscribe function. */
    onChange(f) { subs.add(f); return () => subs.delete(f); },
    /**
     * Starts a take. Resolves to the recording state; rejects with {code} (a START_ERR key) when
     * the shell refused or Android said no. timeoutMs bounds a shell that never answers.
     */
    start(bitrate, ctx, timeoutMs = 60000) {
      return new Promise((resolve, reject) => {
        let timer = 0;
        const done = (f, v) => { off(); win.clearTimeout?.(timer); f(v); };
        const off = api.onChange((st) => {
          if (st.phase === 'recording') done(resolve, st);
          else if (st.phase === 'idle' && st.error) done(reject, { code: st.error });
        });
        let ok = false;
        try { ok = bridge.recStart(bitrate, ctx); } catch { ok = false; }
        if (!ok) { done(reject, { code: 'start' }); return; }
        timer = win.setTimeout?.(() => {
          const st = api.state();
          if (st.phase === 'recording') done(resolve, st); else done(reject, { code: 'start' });
        }, timeoutMs);
      });
    },
    stop: () => { try { return !!bridge.recStop(); } catch { return false; } },
    discard: (id) => { try { return !!bridge.recDiscard(id); } catch { return false; } },
    accept: (id) => { try { return !!bridge.recAccept(id); } catch { return false; } },
    level: () => { try { return Number(bridge.recLevel?.()) || 0; } catch { return 0; } },
    bars(id, n) { const v = parse(bridge.recBars(id, n)); return Array.isArray(v) && v.length ? v : null; },
    notifications: () => { try { return bridge.recNotifications?.() !== false; } catch { return true; } },
    visible: (on) => { try { bridge.recVisible?.(!!on); } catch { /* older shell */ } },
    /** Streams finished take id into the blob store; resolves to {hash, size}. */
    upload(id, name, timeoutMs = 600000) {
      if (uploads.has(id)) return uploads.get(id).p;
      let resolve, reject;
      const p = new Promise((a, b) => { resolve = a; reject = b; });
      const w = { p, resolve, reject };
      uploads.set(id, w);
      let ok = false;
      try { ok = bridge.recUpload(id, name); } catch { ok = false; }
      if (!ok) { uploads.delete(id); reject(new Error('The recording could not be read from the phone. Try again.')); return p; }
      win.setTimeout?.(() => { if (uploads.get(id) === w) { uploads.delete(id); reject(new Error('The upload took too long. Try again.')); } }, timeoutMs);
      return p;
    },
  };
  return api;
}
