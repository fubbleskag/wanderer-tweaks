const test = require('node:test');
const assert = require('node:assert/strict');
const { load, settingsDialog } = require('./helpers');

// Wanderer's widget layer (WindowManager.tsx) with one of its windows at z-index 3
const layer = () => '<div class="_windowContainer_k3j2a"><div class="drag-handle _window_k3j2a" style="z-index: 3; left: 10px; top: 300px; width: 300px; height: 200px"><div data-window-id="x">theirs</div></div></div>';

// jsdom has no layout, so give the layer a size. extra: more markup, e.g. a dialog
async function page(opts, extra = '') {
  const p = load(`<div id="host">${layer()}</div>${extra}`, opts);
  const sized = (c) => Object.defineProperties(c, { clientWidth: { value: 1000 }, clientHeight: { value: 600 } });
  sized(p.d.querySelector('[class*="_windowContainer_"]'));
  p.sized = sized;
  await p.tick();
  p.win = () => p.d.getElementById('wdt-widget');
  p.box = () => { const s = p.win().style; return [s.left, s.top, s.width, s.height].map(parseFloat); };
  p.mouse = (el, type, x, y) => el.dispatchEvent(new p.w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  p.drag = (el, dx, dy) => { p.mouse(el, 'mousedown', 100, 100); p.mouse(p.d, 'mousemove', 100 + dx, 100 + dy); p.mouse(p.d, 'mouseup', 100 + dx, 100 + dy); };
  return p;
}

test('appears in the widget layer, top centre, with its title and the portrait', async () => {
  const p = await page();
  assert.ok(p.win().parentElement.matches('[class*="_windowContainer_"]'));
  assert.deepEqual(p.box(), [420, 10, 160, 180]); // (1000 - 160) / 2
  assert.equal(p.win().querySelector('.wdt-w-header').textContent, 'Glorious Leader');
  const img = p.win().querySelector('img');
  assert.equal(img.src, 'https://images.evetech.net/characters/93787435/portrait?size=512');
  assert.equal(img.alt, 'Glorious Leader');
  assert.equal(p.win().querySelectorAll('.wdt-w-corner').length, 4);
  p.close();
});

test('drag by the header, kept inside the layer, and saved', async () => {
  const p = await page();
  const header = p.win().querySelector('.wdt-w-header');
  p.drag(header, 50, 30);
  assert.deepEqual(p.box(), [470, 40, 160, 180]);
  assert.deepEqual(p.saved().pocWidget, { x: 470, y: 40, w: 160, h: 180 });
  p.drag(header, 5000, -5000);
  assert.deepEqual(p.box(), [830, 10, 160, 180], 'stops 10px from the edges');
  p.close();
});

test('resize from the corners, never below 128px', async () => {
  const p = await page();
  const corner = (c) => p.win().querySelector(`.wdt-w-${c}`);
  p.drag(corner('br'), 40, 20);
  assert.deepEqual(p.box(), [420, 10, 200, 200]);
  p.drag(corner('tl'), 500, 500);
  assert.deepEqual(p.box(), [492, 82, 128, 128], 'minimum size; the opposite corner stays put');
  p.drag(corner('bl'), -50, 30);
  assert.deepEqual(p.box(), [442, 82, 178, 158]);
  assert.deepEqual(p.saved().pocWidget, { x: 442, y: 82, w: 178, h: 158 });
  p.close();
});

test("stacking with Wanderer's windows", async () => {
  const p = await page();
  const theirs = p.d.querySelector('.drag-handle');
  assert.equal(p.win().style.zIndex, '4', "starts in front of Wanderer's windows");
  // Clicking theirs: Wanderer gives it its highest z-index + 1 (= 4), so ours steps below it
  p.mouse(theirs, 'mousedown', 0, 0);
  theirs.style.zIndex = '4';
  await p.tick();
  assert.equal(p.win().style.zIndex, '3');
  // Clicking ours brings it back to the front
  p.mouse(p.win().querySelector('img'), 'mousedown', 0, 0);
  assert.equal(p.win().style.zIndex, '5');
  p.close();
});

test('uses the saved position, clamped to the layer', async () => {
  const p = await page({ settings: { pocWidget: { x: 50, y: 60, w: 200, h: 220 } } });
  assert.deepEqual(p.box(), [50, 60, 200, 220]);
  p.close();
  const off = await page({ settings: { pocWidget: { x: 5000, y: 5000, w: 200, h: 220 } } });
  assert.deepEqual(off.box(), [790, 370, 200, 220]);
  off.close();
});

test('moves into a new layer when Wanderer re-renders it', async () => {
  const p = await page();
  p.drag(p.win().querySelector('.wdt-w-header'), 50, 30);
  p.d.getElementById('host').innerHTML = layer();
  p.sized(p.d.querySelector('[class*="_windowContainer_"]'));
  await p.tick();
  assert.equal(p.d.querySelectorAll('#wdt-widget').length, 1);
  assert.ok(p.win().parentElement.matches('[class*="_windowContainer_"]'));
  assert.deepEqual(p.box(), [470, 40, 160, 180], 'keeps its place');
  p.close();
});

// Wanderer's window is at x 10–310, y 300–500; ours starts at x 420–580, y 10–190
test("dragging snaps to Wanderer's windows", async () => {
  const p = await page();
  const header = p.win().querySelector('.wdt-w-header');
  p.drag(header, -96, 0);
  assert.deepEqual(p.box(), [320, 10, 160, 180], 'left edge sits 10px right of theirs (324 → 320)');
  p.drag(header, -303, 0);
  assert.deepEqual(p.box(), [10, 10, 160, 180], 'left edges line up (17 → 10)');
  p.drag(header, 0, 105);
  assert.deepEqual(p.box(), [10, 110, 160, 180], 'bottom sits 10px above theirs (115 → 110)');
  p.drag(header, 200, 0);
  assert.deepEqual(p.box(), [210, 110, 160, 180], 'too far from any edge: no snap');
  p.close();
});

test("resizing snaps the dragged edges to Wanderer's windows", async () => {
  const p = await page({ settings: { pocWidget: { x: 10, y: 10, w: 200, h: 200 } } });
  const corner = (c) => p.win().querySelector(`.wdt-w-${c}`);
  p.drag(corner('br'), 106, 76);
  assert.deepEqual(p.box(), [10, 10, 300, 280], 'right lines up with theirs (316 → 310), bottom 10px above (286 → 290)');
  p.close();
});

test('fills its area with the portrait, keeping its shape', async () => {
  const p = await page();
  // (jsdom's CSS parser drops object-fit, so read our stylesheet's text)
  const css = [...p.d.querySelectorAll('style')].map((st) => st.textContent).join('\n');
  const rule = /#wdt-widget \.wdt-w-body img \{([^}]*)\}/.exec(css)[1];
  assert.match(rule, /width: 100%; height: 100%; object-fit: contain;/);
  p.close();
});

test('the setting removes and brings back the window, where it was', async () => {
  const off = await page({ settings: { leaderWidget: false } });
  assert.equal(off.win(), null, 'not shown when turned off');
  off.close();

  const p = await page({ settings: { pocWidget: { x: 50, y: 60, w: 200, h: 220 } } }, settingsDialog());
  p.d.querySelector('#wdt-tab a').click();
  const toggle = () => [...p.d.querySelectorAll('#wdt-panel label.grid')]
    .find((l) => /Praise Habibi/.test(l.textContent)).querySelector('input').click();
  toggle();
  await p.tick();
  assert.equal(p.saved().leaderWidget, false);
  assert.equal(p.win(), null, 'removed');
  toggle();
  await p.tick();
  assert.equal(p.saved().leaderWidget, true);
  assert.deepEqual(p.box(), [50, 60, 200, 220], 'back where it was');
  p.close();
});
