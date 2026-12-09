const test = require('node:test');
const assert = require('node:assert/strict');
const { load, rightBar, topMenu } = require('./helpers');

// The order of the button's siblings, e.g. [search, BUTTON, hashtag, book]
function order(d) {
  const b = d.getElementById('wdt-btn');
  if (!b) return null;
  return [...b.parentNode.children].map((c) => (c === b ? 'BUTTON' : (c.querySelector('i')?.className || '?').replace(/pi pi-| text-lg/g, '')));
}

test('right bar: between the cog and the K-space toggle; follows layout switches', async () => {
  const p = load(`<div id="app">${rightBar()}</div>`);
  const app = p.d.getElementById('app');
  await p.tick();
  assert.deepEqual(order(p.d), ['cog', 'BUTTON', 'hero-cloud', 'window-minimize']);
  assert.equal(p.d.getElementById('wdt-btn').dataset.mode, 'right');
  assert.equal(p.d.querySelector('#wdt-btn i').className, 'pi pi-sitemap');

  app.innerHTML = topMenu();
  await p.tick();
  assert.deepEqual(order(p.d), ['BUTTON', 'search']);
  assert.equal(p.d.querySelector('#wdt-btn i').className, 'pi pi-sitemap text-lg');

  app.innerHTML = rightBar();
  await p.tick();
  assert.deepEqual(order(p.d), ['cog', 'BUTTON', 'hero-cloud', 'window-minimize']);
  assert.equal(p.d.querySelectorAll('#wdt-btn').length, 1);
  await p.tick();
  assert.deepEqual(order(p.d), ['cog', 'BUTTON', 'hero-cloud', 'window-minimize'], 'stays put');
  p.close();
});

test('right bar without the top group (no tracking permission): same place', async () => {
  const p = load(rightBar(false));
  await p.tick();
  assert.deepEqual(order(p.d), ['cog', 'BUTTON', 'hero-cloud', 'window-minimize']);
  p.close();
});

test('always shown, even with an old saved treeLayout: false', async () => {
  const p = load(topMenu(), { settings: { treeLayout: false } });
  await p.tick();
  assert.ok(p.d.getElementById('wdt-btn'));
  p.close();
});

test('tooltip, and click runs Redraw map', async () => {
  const p = load(rightBar());
  await p.tick();
  const btn = p.d.getElementById('wdt-btn');
  p.hover(btn);
  const tip = p.d.getElementById('wdt-tip');
  assert.equal(tip.textContent, 'Redraw map (Normal)');
  assert.equal(tip.className, 'wdt-tip-left');
  btn.click();
  // No React Flow on this page, so the redraw stops with its warning
  assert.deepEqual(p.alerts, ["Couldn't reach the map's internals, so nothing was moved."]);
  p.close();
});
