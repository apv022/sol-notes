// Selecting notes in the list (not text in the editor), after the pattern in sol-files/ui/select.js:
// the pure rules (range, click, revalidation, partial failures) and one binder that turns pointer
// and key events on a container of [data-item][data-path] rows into a new selection. Selection is
// local UI state: the binder never calls actions; the app hands it callbacks.
//
// Touch: a long press on a row enters selection (the press does not scroll or open anything),
// then a tap toggles. Desktop: Ctrl/Cmd-click toggles, Shift-click selects a range, Space toggles
// the focused row, Ctrl/Cmd+A selects every visible note; a plain click or Enter opens a note as
// usual (a plain click also clears a desktop selection). No imports, no DOM work at import time.

/** The paths from a to b in display order, both included (a alone when either is unknown). */
export function rangeOf(order, a, b) {
  const i = order.indexOf(a), j = order.indexOf(b);
  if (i < 0 || j < 0) return j >= 0 ? [b] : i >= 0 ? [a] : [];
  return order.slice(Math.min(i, j), Math.max(i, j) + 1);
}

/**
 * The selection after a click on path: toggle (Ctrl/Cmd, or a tap in touch selection) flips one
 * row; range (Shift) selects anchor..path, adding to the selection when toggle is held too. The
 * anchor moves on toggle clicks, not on range clicks.
 */
export function clickSelect(sel, order, path, anchor, { toggle = false, range = false } = {}) {
  if (range) {
    const base = toggle ? new Set(sel) : new Set();
    const from = anchor && order.includes(anchor) ? anchor : path;
    for (const p of rangeOf(order, from, path)) base.add(p);
    return { sel: base, anchor: from };
  }
  const next = new Set(sel);
  if (toggle) { if (next.has(path)) next.delete(path); else next.add(path); } else { next.clear(); next.add(path); }
  return { sel: next, anchor: path };
}

/** The selection kept after the list changed (a filter, a search, a sync): only paths still listed. */
export function revalidate(sel, order) {
  const have = new Set(order);
  const next = new Set();
  for (const p of sel) if (have.has(p)) next.add(p);
  return next.size === sel.size ? sel : next;
}

/** The selected paths in display order. */
export const inOrder = (sel, order) => order.filter((p) => sel.has(p));

/**
 * After an action on several notes: the ones that failed stay selected and the message says how
 * many worked and why the others did not. results is [{path, error}] (error null when it worked).
 */
export function settle(results, verb, doVerb = verb.toLowerCase()) {
  const failed = results.filter((r) => r.error);
  const ok = results.length - failed.length;
  if (!failed.length) return { sel: new Set(), failed: 0, message: '' };
  const why = failed[0].error?.message || String(failed[0].error);
  const n = (k) => k + ' note' + (k === 1 ? '' : 's');
  const message = ok
    ? `${verb} ${ok} of ${results.length}; ${n(failed.length)} failed (still selected): ${why}`
    : `Could not ${doVerb} ${failed.length === 1 ? 'it' : n(failed.length)}: ${why}`;
  return { sel: new Set(failed.map((r) => r.path)), failed: failed.length, message };
}

export const LONG_MS = 450;
const MOVE_SLOP = 10; // px a finger may drift before it is a scroll, not a press

/**
 * Binds selection to root. opts:
 *  - rows(): the row elements in display order ([data-item][data-path])
 *  - state(): {sel: Set, touch: boolean (touch selection is on), current: path|null (the open note)}
 *  - change(sel, {touch}): show a new selection (empty ends it)
 *  - clear(): end any selection (a plain click on a row that then opens)
 *  - setTimeout/clearTimeout: injectable for tests
 * Returns {anchor, destroy()}. Listeners go on root once, so redrawing rows never doubles them.
 */
export function bindSelect(root, opts) {
  const T = opts.setTimeout || ((f, ms) => setTimeout(f, ms)), C = opts.clearTimeout || ((t) => clearTimeout(t));
  const ctl = { anchor: null };
  const order = () => opts.rows().map((el) => el.dataset.path);
  const rowOf = (t) => t?.closest?.('[data-item][data-path]');
  let press = null, swallow = false, lastType = 'mouse';

  const pick = (row, { toggle, range }) => {
    const st = opts.state();
    const anchor = ctl.anchor || st.current || null;
    const r = clickSelect(st.sel, order(), row.dataset.path, anchor, { toggle, range });
    ctl.anchor = r.anchor;
    opts.change(r.sel, { touch: st.touch });
  };

  const down = (ev) => {
    swallow = false;
    lastType = ev.pointerType || 'mouse';
    cancel();
    if (lastType === 'mouse' || ev.isPrimary === false) return;
    const row = rowOf(ev.target);
    if (!row) return;
    press = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, t: 0 };
    press.t = T(() => {
      press = null;
      swallow = true; // the click that ends this press is not a tap
      const st = opts.state();
      ctl.anchor = row.dataset.path;
      const sel = new Set(st.sel);
      sel.add(row.dataset.path);
      opts.change(sel, { touch: true });
    }, opts.longMs ?? LONG_MS);
  };
  const cancel = () => { if (press) { C(press.t); press = null; } };
  const move = (ev) => { if (press && (ev.pointerId === press.id) && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > MOVE_SLOP) cancel(); };

  const click = (ev) => {
    const row = rowOf(ev.target);
    if (!row) return;
    if (swallow) { swallow = false; ev.preventDefault(); ev.stopPropagation(); return; }
    const st = opts.state();
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod || ev.shiftKey || st.touch) {
      ev.preventDefault(); ev.stopPropagation();
      pick(row, { toggle: mod || (st.touch && !ev.shiftKey), range: ev.shiftKey });
      return;
    }
    if (st.sel.size) opts.clear(); // a plain click opens the note, as in normal browsing
  };

  const key = (ev) => {
    if (ev.defaultPrevented || ev.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || ev.target.isContentEditable) return;
    const row = rowOf(ev.target);
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 'a' && (row || ev.target === root)) {
      ev.preventDefault(); ev.stopPropagation();
      opts.change(new Set(order()), { touch: opts.state().touch });
      return;
    }
    if (row && ev.key === ' ' && !mod) {
      ev.preventDefault(); ev.stopPropagation(); // the kit's list would open the row on Space
      pick(row, { toggle: !ev.shiftKey, range: ev.shiftKey });
    }
  };

  // Android WebView shows a context menu on a long press; the press is ours.
  const ctx = (ev) => { if (lastType !== 'mouse' && rowOf(ev.target)) ev.preventDefault(); };

  root.addEventListener('pointerdown', down);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', cancel);
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('scroll', cancel, true);
  root.addEventListener('contextmenu', ctx);
  root.addEventListener('click', click, true);
  root.addEventListener('keydown', key, true);
  ctl.destroy = () => {
    cancel();
    root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move);
    root.removeEventListener('pointerup', cancel); root.removeEventListener('pointercancel', cancel);
    root.removeEventListener('scroll', cancel, true); root.removeEventListener('contextmenu', ctx);
    root.removeEventListener('click', click, true); root.removeEventListener('keydown', key, true);
  };
  return ctl;
}
