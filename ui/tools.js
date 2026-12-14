// The formatting toolbar (bold, link, attach, voice memo) stays out of the reading area. The Aa
// button in the note's header opens it; Escape closes it and returns to the text. Shortcuts
// (Ctrl+B and friends) work either way.
export function mountTools({ button, bar }) {
  const set = (on) => {
    bar.hidden = !on;
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-expanded', String(on));
  };
  set(false);
  button.addEventListener('click', () => { set(bar.hidden); });
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    set(false);
    button.focus();
  });
  return { open: () => set(true), close: () => set(false), get isOpen() { return !bar.hidden; } };
}

/** The phone editor header (max-width 400px) shows only Back, the Sol switcher, Aa and More. */
export const NARROW_HEADER = '(max-width: 400px)';

/**
 * The entries of the editor's More menu: [{act, label, danger?}]. On the narrow header the actions
 * that left it (Preview/Edit, Pin, Record) come first; wider layouts keep them in the header.
 */
export function moreItems({ narrow, pinned, pane }) {
  const out = [];
  if (narrow) {
    out.push({ act: 'pane', label: pane === 'preview' ? 'Edit' : 'Preview' });
    out.push({ act: 'pin', label: pinned ? 'Unpin' : 'Pin' });
    out.push({ act: 'record', label: 'Record a voice memo' });
  }
  out.push({ act: 'rename', label: 'Rename' }, { act: 'move', label: 'Move to folder' }, { act: 'delete', label: 'Delete', danger: true });
  return out;
}
