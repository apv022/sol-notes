// The quiet layout: real index.html and app.css in a 320px frame (no app.js, no data).
import { test, assert } from '../../../ui/kit/testing.js';
import { mountTools, moreItems, NARROW_HEADER } from '../ui/tools.js';

async function frame(width = 320) {
  let src = await (await fetch('../ui/index.html')).text();
  src = src.replace('/kit/tokens.css', new URL('../../../ui/kit/tokens.css', location.href).href)
    .replace('/kit/kit.css', new URL('../../../ui/kit/kit.css', location.href).href)
    .replace('/app.css', new URL('../ui/app.css', location.href).href)
    .replace(/<script[^]*?<\/script>/, '');
  const kit = new URL('../../../ui/kit/kit.js', location.href).href;
  src += `<script type="module">import { setNav } from '${kit}'; setNav({home: 'https://home.example.invalid/', apps: []});</script>`;
  const f = document.createElement('iframe');
  Object.assign(f.style, { width: width + 'px', height: '700px', border: '0', position: 'absolute', left: '0', top: '0', opacity: '0', pointerEvents: 'none' });
  document.body.append(f);
  await new Promise((r) => { f.onload = r; f.srcdoc = src; });
  const d = f.contentDocument;
  d.getElementById('ed').hidden = false; d.getElementById('empty').hidden = true;
  d.getElementById('app').dataset.view = 'edit';
  return { f, d, done: () => f.remove() };
}
const shown = (d, id) => { const e = d.getElementById(id); return !e.hidden && d.defaultView.getComputedStyle(e).display !== 'none'; };

test('quiet notes: no formatting toolbar, filters or voice panel until asked for', async () => {
  const { d, done } = await frame();
  assert.ok(!shown(d, 'toolbar'), 'formatting toolbar hidden by default');
  assert.ok(!shown(d, 'filters'), 'folder and tag chips hidden by default');
  assert.ok(!shown(d, 'vm'), 'voice panel hidden by default');
  assert.ok(d.getElementById('fmt').getAttribute('aria-pressed') === 'false', 'Aa starts unpressed');
  done();
});

test('quiet notes: Aa opens the toolbar, Escape closes it and returns to Aa', async () => {
  const { d, done } = await frame();
  const bar = d.getElementById('toolbar'), btn = d.getElementById('fmt');
  const t = mountTools({ button: btn, bar });
  btn.click();
  assert.ok(shown(d, 'toolbar') && btn.getAttribute('aria-pressed') === 'true' && t.isOpen, 'open after Aa');
  bar.querySelector('button').focus();
  bar.querySelector('button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(!shown(d, 'toolbar') && !t.isOpen, 'closed after Escape');
  assert.ok(d.activeElement === btn, 'focus returns to Aa');
  btn.click(); btn.click();
  assert.ok(!shown(d, 'toolbar'), 'Aa toggles');
  done();
});

test('quiet notes: no horizontal overflow at 320px, toolbar open or not', async () => {
  const { d, done } = await frame(320);
  const w = () => d.documentElement.scrollWidth;
  assert.ok(w() <= 320, 'closed: ' + w());
  d.getElementById('toolbar').hidden = false;
  assert.ok(w() <= 320, 'toolbar open: ' + w());
  d.getElementById('app').dataset.view = 'list';
  assert.ok(w() <= 320, 'list: ' + w());
  done();
});

for (const width of [320, 360]) {
  test(`Notes at ${width}px: one Sol switcher in the active view`, async () => {
    const { d, done } = await frame(width);
    const visible = () => [...d.querySelectorAll('sol-nav button')].filter(b => b.getClientRects().length);
    assert.equal(visible().length, 1, 'editor has one switcher');
    assert.ok(d.querySelector('.ed-head').contains(visible()[0]), 'switcher is in the editor header');
    assert.ok(d.querySelector('.ed-head').scrollWidth <= d.querySelector('.ed-head').clientWidth, 'editor header fits');
    d.querySelector('#app').dataset.view = 'list';
    assert.equal(visible().length, 1, 'list has one switcher');
    assert.ok(d.querySelector('.side-head').contains(visible()[0]), 'switcher is in the list header');
    done();
  });
}

for (const width of [320, 360, 400]) {
  test(`phone header at ${width}px: Back, switcher, Aa and More only, no overflow`, async () => {
    const { d, done } = await frame(width);
    const on = (sel) => [...d.querySelectorAll(sel)].filter((b) => b.getClientRects().length);
    const head = d.querySelector('.ed-head');
    const ids = on('.ed-head > *').map((e) => e.id || e.tagName.toLowerCase());
    assert.deepEqual(ids, ['sol-nav', 'back', 'fmt', 'more'], 'visible header controls: ' + ids);
    assert.ok(!shown(d, 'pin') && !shown(d, 'seg'), 'Pin and Edit/Preview are under More');
    assert.ok(head.scrollWidth <= head.clientWidth, 'header fits');
    assert.ok(d.documentElement.scrollWidth <= width, 'page has no horizontal overflow');
    for (const e of on('.ed-head > *')) {
      const r = e.getBoundingClientRect();
      assert.ok(r.left >= 0 && r.right <= width, (e.id || e.tagName) + ' inside the viewport');
      if (e.tagName === 'BUTTON') assert.ok(r.width >= 32 && r.height >= 32, (e.id || 'button') + ' keeps a touch-sized target: ' + r.width + 'x' + r.height);
    }
    done();
  });
}

test('desktop and tablet widths keep the full header', async () => {
  for (const width of [401, 600]) {
    const { d, done } = await frame(width);
    assert.ok(shown(d, 'pin') && shown(d, 'seg') && shown(d, 'fmt') && shown(d, 'more'), width + 'px keeps Pin and Edit/Preview in the header');
    assert.ok(d.querySelector('.ed-head').scrollWidth <= d.querySelector('.ed-head').clientWidth, width + 'px fits');
    done();
  }
});

test('More menu: narrow layouts add Preview/Edit, Pin and Record; wide ones do not', () => {
  const acts = (o) => moreItems(o).map((i) => i.act).join(',');
  assert.equal(acts({ narrow: true, pinned: false, pane: 'edit' }), 'pane,pin,record,rename,move,delete');
  assert.equal(acts({ narrow: false, pinned: false, pane: 'edit' }), 'rename,move,delete');
  assert.equal(moreItems({ narrow: true, pinned: true, pane: 'preview' }).slice(0, 2).map((i) => i.label).join(','), 'Edit,Unpin');
  assert.equal(NARROW_HEADER, '(max-width: 400px)');
  assert.ok(moreItems({ narrow: false }).at(-1).danger);
});

for (const width of [320, 360]) {
  test(`selection bar at ${width}px: count, Move, Delete and Done fit, rows show their state`, async () => {
    const { d, done } = await frame(width);
    d.getElementById('app').dataset.view = 'list';
    const list = d.getElementById('list');
    list.innerHTML = ['One', 'Two'].map((t, i) => `<div data-item class="note${i ? ' sel' : ''}" data-path="${t}.md"><div class="line"><span class="pick"></span><span class="row-title">${t} with a long title that has to be cut off at the edge</span></div></div>`).join('');
    d.getElementById('app').setAttribute('data-selecting', '');
    const bar = d.getElementById('selbar');
    bar.hidden = false;
    d.getElementById('selcount').textContent = '12 selected';
    assert.ok(shown(d, 'selbar'));
    assert.ok(bar.scrollWidth <= bar.clientWidth, 'bar fits');
    for (const b of bar.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      assert.ok(r.left >= 0 && r.right <= width && r.height >= 32, b.dataset.sel + ' inside and touch-sized');
    }
    assert.ok(d.documentElement.scrollWidth <= width, 'no horizontal overflow');
    assert.ok(d.defaultView.getComputedStyle(list.querySelector('.pick')).display !== 'none', 'checkmark circle shown while selecting');
    d.getElementById('app').removeAttribute('data-selecting');
    assert.equal(d.defaultView.getComputedStyle(list.querySelector('.pick')).display, 'none', 'and hidden otherwise');
    done();
  });
}
