const test = require('node:test');
const assert = require('node:assert/strict');
const { load, settingsDialog, topMenu } = require('./helpers');

const tabs = (d) => [...d.querySelectorAll('ul.p-tabview-nav > li')]
  .map((l) => (l.textContent || '(ink)') + (l.classList.contains('p-tabview-selected') ? '*' : ''));
const display = (p, sel) => p.w.getComputedStyle(p.d.querySelector(sel)).display;

async function openTab(opts) {
  const p = load(`${topMenu()}<div id="dlg">${settingsDialog()}</div>`, opts);
  await p.tick();
  p.d.querySelector('#wdt-tab a').click();
  return p;
}
const switchFor = (p, re) => [...p.d.querySelectorAll('#wdt-panel label.grid')].find((l) => re.test(l.textContent)).querySelector('input');

test('tab: placed above Server Settings; opens and closes', async () => {
  const p = load(`<div id="dlg">${settingsDialog()}</div>`);
  await p.tick();
  assert.deepEqual(tabs(p.d), ['Common*', 'Systems', 'Wanderer Tweaks', 'Server Settings', '(ink)']);
  assert.equal(display(p, '#wdt-panel'), 'none');
  assert.equal(display(p, '#common-panel'), 'block');

  p.d.querySelector('#wdt-tab a').click();
  assert.deepEqual(tabs(p.d), ['Common*', 'Systems', 'Wanderer Tweaks*', 'Server Settings', '(ink)']);
  assert.equal(display(p, '#wdt-panel'), 'block');
  assert.equal(display(p, '#common-panel'), 'none', "Wanderer's panel hidden");

  p.d.querySelectorAll('ul.p-tabview-nav > li')[1].querySelector('a').click(); // Systems
  assert.equal(p.d.getElementById('wdt-tab').classList.contains('p-tabview-selected'), false);
  assert.equal(display(p, '#wdt-panel'), 'none');

  const dlg = p.d.getElementById('dlg');
  dlg.innerHTML = '';
  await p.tick();
  dlg.innerHTML = settingsDialog();
  await p.tick();
  assert.equal(p.d.querySelectorAll('#wdt-tab').length, 1, 'one tab after reopening');
  assert.equal(p.d.querySelectorAll('#wdt-panel').length, 1, 'one panel after reopening');
  p.close();
});

test('panel layout', async () => {
  const p = await openTab();
  const parts = [...p.d.querySelector('#wdt-panel .wdt-set-list').children].map((c) => {
    if (c.classList.contains('wdt-set-head')) return `# ${c.textContent}`;
    if (c.classList.contains('wdt-set-foot')) return `footer: ${c.textContent}`;
    if (c.classList.contains('wdt-set-sub')) return 'redraw options';
    return c.textContent;
  });
  assert.deepEqual(parts, [
    '# Redraw map',
    'redraw options',
    '# Other',
    'Sort info column by temp name',
    'Detailed signature tooltips',
    'Show unsplashed holes as text',
    'Auto-select home on load',
    'Center map on current system',
    'Praise Habibi',
    'Highlight selected system',
    'Tripwire-style connections',
    'Clearer high/low-sec highlight',
    'Show jumps from Home',
    'JitaAmarrTheraTurnurRoute:Shortest', // its hub checkboxes and route dropdown
    'footer: Wanderer Tweaks v1.0 by fubbleskag - GitHub',
  ]);
  const sub = p.d.querySelector('.wdt-set-sub');
  assert.ok(sub.textContent.includes('Spacing:') && sub.textContent.includes('Pin to the left:'));
  assert.equal(p.d.querySelectorAll('#wdt-panel input[type=radio]').length, 0, 'no radios (Wanderer uses dropdowns)');
  p.close();
});

test('switches save and apply', async () => {
  const p = await openTab();
  const hasHighlightRule = () => [...p.d.querySelectorAll('style')].some((s) => s.textContent.includes('.react-flow__node.selected'));
  assert.ok(hasHighlightRule());

  switchFor(p, /Highlight selected/).click();
  await p.tick();
  assert.equal(p.saved().boldSelected, false);
  assert.equal(hasHighlightRule(), false);

  switchFor(p, /unsplashed/).click();
  assert.equal(p.saved().unsplashed, false);
  const cb = switchFor(p, /unsplashed/).parentNode;
  assert.equal(cb.classList.contains('p-highlight'), false, 'checkbox repainted');
  p.close();
});

test('spacing dropdown', async () => {
  const p = await openTab();
  const dd = p.d.querySelector('#wdt-panel .wdt-dd');
  const list = () => p.d.querySelector('.wdt-dd-panel');
  assert.equal(dd.querySelector('.p-dropdown-label').textContent, 'Normal');

  dd.click();
  assert.deepEqual([...list().querySelectorAll('li')].map((l) => l.textContent + (l.classList.contains('p-highlight') ? '*' : '')), ['Loose', 'Normal*', 'Compact']);
  list().querySelectorAll('li')[2].click();
  assert.equal(dd.querySelector('.p-dropdown-label').textContent, 'Compact');
  assert.equal(p.saved().treeVariant, 'compact');
  assert.equal(list(), null);

  dd.click();
  p.d.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(list(), null, 'Escape closes');
  dd.click();
  p.d.body.dispatchEvent(new p.w.MouseEvent('mousedown', { bubbles: true }));
  assert.equal(list(), null, 'click outside closes');
  dd.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.ok(list(), 'Enter opens');
  p.close();
});

test('pin to the left checkboxes', async () => {
  const p = await openTab();
  const box = (name) => [...p.d.querySelectorAll('.wdt-set-sub label')].find((l) => l.textContent === name).querySelector('input');
  assert.deepEqual(['Null-sec', 'High-sec', 'Low-sec'].map((n) => box(n).checked), [true, false, false]);
  box('Low-sec').click();
  assert.equal(p.saved().treeLeftLow, true);
  box('Null-sec').click();
  assert.equal(p.saved().treeLeftNull, false);
  p.close();
});
