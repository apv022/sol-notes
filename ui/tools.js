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
