const test = require('node:test');
const assert = require('node:assert/strict');
const { load, edge } = require('./helpers');

const MAP = `<svg class="react-flow__edges">
  ${edge('1', '2')}
  ${edge('1', '3', { back: ['time4'], front: ['MassHalf'] })}
  ${edge('1', '4', { back: ['time1'], front: ['MassVerge', 'Frigate'] })}
  ${edge('1', '5', { back: ['Tick', 'Hovered'], front: ['Tick', 'Hovered'] })}
  ${edge('1', '6', { back: ['Gate'], front: ['Gate'] })}
  ${edge('1', '7', { back: ['Bridge'], front: ['Bridge'] })}
</svg>`;

// Our rules (null if the feature's style isn't on the page)
function ourRules(p) {
  const sheet = [...p.d.styleSheets].find((s) => [...s.cssRules].some((r) => r.cssText.includes('--wdt-edge-normal')));
  return sheet ? [...sheet.cssRules].filter((r) => r.selectorText && r.selectorText !== ':root') : null;
}

test('one line per wormhole: colour by mass, dashes by time; gates and bridges untouched', async () => {
  const p = load(MAP);
  await p.tick();
  const rules = ourRules(p);
  const matching = (prop, value) => {
    const r = rules.find((x) => x.style.getPropertyValue(prop) === value);
    assert.ok(r, `a rule sets ${prop}: ${value}`);
    return [...p.d.querySelectorAll(r.selectorText)].map((el) => el.id);
  };
  assert.deepEqual(matching('stroke', 'var(--wdt-edge-normal)'), ['back_1_2', 'back_1_3', 'back_1_4', 'back_1_5']);
  assert.deepEqual(matching('stroke', 'var(--wdt-edge-half)'), ['back_1_3'], 'half mass');
  assert.deepEqual(matching('stroke', 'var(--wdt-edge-verge)'), ['back_1_4'], 'verge, even on a frigate hole');
  assert.deepEqual(matching('stroke-dasharray', '9 6'), ['back_1_3'], 'dashed under 4h');
  assert.deepEqual(matching('stroke-dasharray', '0 7'), ['back_1_4'], 'dotted under 1h');
  assert.deepEqual(matching('display', 'none'), ['front_1_2', 'front_1_3', 'front_1_4', 'front_1_5']);
  assert.deepEqual(matching('stroke-width', '5px'), ['back_1_5'], 'thick connections');
  assert.deepEqual(matching('filter', 'brightness(1.35)'), ['back_1_5'], 'hover');
  p.close();
});

test('switching it off restores Wanderer\'s look', async () => {
  const p = load(MAP, { settings: { edgeStyle: false } });
  await p.tick();
  assert.equal(ourRules(p), null);
  p.close();
});
