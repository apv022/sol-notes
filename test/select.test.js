// Tests for ui/select.js: the pure selection rules and the binder, on a real DOM list with
// synthetic pointer, mouse and key events and a fake clock for the long press.
import { test, assert } from '../../../ui/kit/testing.js';
import { rangeOf, clickSelect, revalidate, inOrder, settle, bindSelect, LONG_MS } from '../ui/select.js';

const order = ['a', 'b', 'c', 'd', 'e'];

test('select: range, click, order and revalidation rules', () => {
  assert.deepEqual(rangeOf(order, 'd', 'b'), ['b', 'c', 'd']);
  assert.deepEqual(rangeOf(order, 'x', 'b'), ['b']);
  let r = clickSelect(new Set(), order, 'b', null, { toggle: true });
  assert.deepEqual([...r.sel], ['b']); assert.equal(r.anchor, 'b');
  r = clickSelect(r.sel, order, 'd', r.anchor, { toggle: true });
  assert.deepEqual([...r.sel], ['b', 'd']);
  r = clickSelect(r.sel, order, 'b', r.anchor, { toggle: true });
  assert.deepEqual([...r.sel], ['d'], 'toggling again removes');
  r = clickSelect(new Set(['a']), order, 'c', 'a', { range: true });
  assert.deepEqual([...r.sel].sort(), ['a', 'b', 'c']); assert.equal(r.anchor, 'a', 'range keeps the anchor');
  r = clickSelect(new Set(['e']), order, 'b', 'a', { range: true, toggle: true });
  assert.deepEqual([...r.sel].sort(), ['a', 'b', 'e'], 'Ctrl+Shift adds the range');
  assert.deepEqual(inOrder(new Set(['d', 'a']), order), ['a', 'd']);
  const keep = new Set(['a', 'z']);
  assert.deepEqual([...revalidate(keep, order)], ['a'], 'a note that left the list is dropped');
  const same = new Set(['a']);
  assert.ok(revalidate(same, order) === same, 'nothing changed, same set');
});

test('select: partial failures stay selected and are reported', () => {
  assert.equal(settle([{ path: 'a', error: null }], 'Deleted').message, '');
  assert.equal(settle([{ path: 'a', error: null }], 'Deleted').sel.size, 0);
  const r = settle([{ path: 'a', error: null }, { path: 'b', error: new Error('conflict') }, { path: 'c', error: new Error('x') }], 'Moved');
  assert.deepEqual([...r.sel], ['b', 'c']);
  assert.ok(r.message.startsWith('Moved 1 of 3; 2 notes failed (still selected): conflict'), r.message);
  const all = settle([{ path: 'a', error: new Error('nope') }], 'Deleted', 'delete');
  assert.equal(all.message, 'Could not delete it: nope');
  assert.deepEqual([...all.sel], ['a']);
});

function fixture(over = {}) {
  const root = document.createElement('div');
  root.innerHTML = order.map((p) => `<div data-item data-path="${p}" tabindex="-1">${p}</div>`).join('');
  document.body.append(root);
  const st = { sel: new Set(), touch: false, current: null, cleared: 0, timers: [] };
  const ctl = bindSelect(root, {
    rows: () => [...root.querySelectorAll('[data-item]')],
    state: () => ({ sel: st.sel, touch: st.touch, current: st.current }),
    change(sel, { touch }) { st.sel = sel; st.touch = touch && sel.size > 0; },
    clear() { st.cleared++; st.sel = new Set(); st.touch = false; },
    setTimeout: (f, ms) => { st.timers.push({ f, ms }); return st.timers.length; },
    clearTimeout: (id) => { st.timers[id - 1] = null; },
    ...over,
  });
  const row = (p) => root.querySelector(`[data-path="${p}"]`);
  const opened = [];
  root.addEventListener('click', (e) => { const r = e.target.closest('[data-item]'); if (r && !e.defaultPrevented) opened.push(r.dataset.path); });
  return { root, st, ctl, row, opened, done() { ctl.destroy(); root.remove(); } };
}
const ptr = (type, el, x = 10, y = 10, kind = 'touch') => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: kind, pointerId: 1, isPrimary: true, clientX: x, clientY: y }));
const click = (el, init = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
const keydown = (el, key, init = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const fire = (st) => { const t = st.timers.filter(Boolean).pop(); t.f(); };

test('select (touch): long press enters selection, then taps toggle, and nothing opens', () => {
  const f = fixture();
  ptr('pointerdown', f.row('b'));
  assert.equal(f.st.timers.at(-1).ms, LONG_MS);
  assert.equal(f.st.sel.size, 0, 'nothing before the press is long enough');
  fire(f.st);
  assert.deepEqual([...f.st.sel], ['b']); assert.ok(f.st.touch);
  ptr('pointerup', f.row('b')); click(f.row('b'));
  assert.deepEqual(f.opened, [], 'the click that ends the press does not open or toggle');
  assert.deepEqual([...f.st.sel], ['b']);
  ptr('pointerdown', f.row('d')); ptr('pointerup', f.row('d')); click(f.row('d'));
  assert.deepEqual([...f.st.sel].sort(), ['b', 'd'], 'a tap toggles');
  ptr('pointerdown', f.row('b')); ptr('pointerup', f.row('b')); click(f.row('b'));
  assert.deepEqual([...f.st.sel], ['d']);
  assert.deepEqual(f.opened, []);
  f.done();
});

test('select (touch): a tap opens as normal, and a scroll never starts selection', () => {
  const f = fixture();
  ptr('pointerdown', f.row('a')); ptr('pointerup', f.row('a')); click(f.row('a'));
  assert.deepEqual(f.opened, ['a'], 'plain tap still opens');
  assert.equal(f.st.sel.size, 0);
  ptr('pointerdown', f.row('a'), 10, 10);
  ptr('pointermove', f.row('a'), 10, 40); // the finger moved: a scroll
  assert.equal(f.st.timers.at(-1), null, 'press timer cancelled by movement');
  ptr('pointerdown', f.row('c')); ptr('pointercancel', f.row('c'));
  assert.equal(f.st.timers.at(-1), null, 'cancelled by pointercancel (the browser took the scroll)');
  ptr('pointerdown', f.row('c')); ptr('pointerup', f.row('c'));
  assert.equal(f.st.timers.at(-1), null, 'released early');
  ptr('pointerdown', f.row('a'), 10, 10, 'mouse');
  assert.equal(f.st.timers.length, 4, 'a mouse press never starts a timer');
  f.done();
});

test('select (touch): the long-press context menu is suppressed on touch only', () => {
  const f = fixture();
  ptr('pointerdown', f.row('a'));
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  f.row('a').dispatchEvent(e);
  assert.ok(e.defaultPrevented);
  ptr('pointerdown', f.row('a'), 1, 1, 'mouse');
  const m = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  f.row('a').dispatchEvent(m);
  assert.ok(!m.defaultPrevented, 'right click keeps its menu');
  f.done();
});

test('select (desktop): Ctrl/Cmd toggles, Shift ranges, a plain click opens and clears', () => {
  const f = fixture();
  click(f.row('b'), { ctrlKey: true });
  click(f.row('d'), { metaKey: true });
  assert.deepEqual([...f.st.sel].sort(), ['b', 'd']);
  assert.deepEqual(f.opened, [], 'modifier clicks never open');
  click(f.row('e'), { shiftKey: true }); // from the anchor (d)
  assert.deepEqual([...f.st.sel].sort(), ['d', 'e']);
  click(f.row('a'), { shiftKey: true });
  assert.deepEqual([...f.st.sel].sort(), ['a', 'b', 'c', 'd'], 'range from the anchor, replacing');
  click(f.row('c'));
  assert.equal(f.st.cleared, 1, 'a plain click ends the selection');
  assert.deepEqual(f.opened, ['c'], 'and opens the note');
  // Shift with nothing selected starts from the open note.
  f.st.current = 'b';
  f.ctl.anchor = null;
  click(f.row('d'), { shiftKey: true });
  assert.deepEqual([...f.st.sel].sort(), ['b', 'c', 'd']);
  f.done();
});

test('select (keyboard): Space toggles the focused row, Shift+Space ranges, Ctrl+A selects all, typing is left alone', () => {
  const f = fixture();
  keydown(f.row('b'), ' ');
  assert.deepEqual([...f.st.sel], ['b']);
  keydown(f.row('d'), ' ', { shiftKey: true });
  assert.deepEqual([...f.st.sel].sort(), ['b', 'c', 'd']);
  keydown(f.row('a'), 'a', { ctrlKey: true });
  assert.equal(f.st.sel.size, 5);
  const ta = document.createElement('textarea');
  f.root.append(ta);
  const before = new Set(f.st.sel);
  const ev = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
  ta.dispatchEvent(ev);
  assert.ok(!ev.defaultPrevented && f.st.sel.size === before.size, 'Ctrl+A in a field is the field\'s');
  // Enter is not ours: it reaches the kit list, which opens the focused row.
  const en = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  f.row('c').dispatchEvent(en);
  assert.ok(!en.defaultPrevented);
  f.done();
});
