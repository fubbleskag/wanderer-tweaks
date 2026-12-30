const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

// Three systems on the map; the card is 130 × 34
const POS = { 100: [0, 0], 200: [180, 0], 300: [360, 75] };
const ME = '9001', ALT = '9002';

// d3-zoom's ZoomTransform, as far as the script uses it
class Transform {
  constructor(k, x, y) { Object.assign(this, { k, x, y }); }
  translate(x, y) { return new Transform(this.k, this.x + this.k * x, this.y + this.k * y); }
}

function mapHtml() {
  const nodes = Object.entries(POS).map(([id, [x, y]]) =>
    `<div class="react-flow__node nopan" data-id="${id}" style="transform: translate(${x}px, ${y}px)"><div class="_RootCustomNode_x1"></div></div>`).join('');
  return `<div class="react-flow"><div class="react-flow__renderer"></div>${nodes}</div>`;
}

// A fiber chain: the element's host fiber, a component with these props (if any), then
// context providers with these values
function chain(el, values, props) {
  let f = null;
  for (const value of values.slice().reverse()) f = { type: { _context: {} }, memoizedProps: { value }, return: f };
  if (props) f = { type: function ReactFlow() {}, memoizedProps: props, return: f };
  el['__reactFiber$test'] = { type: 'div', memoizedProps: {}, return: f };
}

// Load the map with a fake React Flow store and Wanderer's two contexts.
// Returns the page, the root data (change locations in it), the pans made and the views
// handed to the map's onMoveEnd (which Wanderer saves).
async function setup({ settings, following = null, main = ME, characters, zoom = 2 } = {}) {
  const p = load(mapHtml(), { settings });
  const pans = [];
  const sel = {
    node: () => ({ __zoom: sel.now, clientWidth: 1000, clientHeight: 600 }),
    transition: () => ({ duration: (ms) => ({ ms }) }),
    now: new Transform(zoom, 0, 0),
  };
  const nodeInternals = new Map(Object.entries(POS).map(([id, [x, y]]) =>
    [id, { id, positionAbsolute: { x, y }, width: 130, height: 34 }]));
  const state = {
    width: 1000, height: 600, nodeInternals, d3Selection: sel,
    d3Zoom: { transform: (target, t) => { pans.push({ ms: target.ms, k: t.k, x: t.x, y: t.y }); sel.now = t; } },
  };
  chain(p.d.querySelector('.react-flow__renderer'), [{ getState: () => state }]);
  const root = {
    characters: characters || [{ eve_id: ME, location: { solar_system_id: 100 } }, { eve_id: ALT, location: { solar_system_id: 300 } }],
    mainCharacterEveId: main,
    followingCharacterEveId: following,
  };
  // Inner: the map's own context (never gets main/following); outer: MapRootProvider's
  const inner = { characters: [], mainCharacterEveId: null, followingCharacterEveId: null };
  const saved = [];
  chain(p.d.querySelector('.react-flow'), [{ data: inner }, { data: root }], {
    onMoveEnd: (event, view) => saved.push(view),
  });
  await p.tick();
  const move = (eveId, systemId) => { root.characters.find((c) => c.eve_id === eveId).location = { solar_system_id: systemId }; };
  return { p, root, pans, saved, move };
}

// The pan that puts a system's card centre in the middle of the 1000 × 600 view
const centred = (id, k = 2) => {
  const [x, y] = POS[id];
  return { ms: 800, k, x: 500 - (x + 65) * k, y: 300 - (y + 17) * k };
};

test('does not centre on load, centres when the main character jumps', async () => {
  const { p, pans, move } = await setup();
  await p.tick(1100);
  assert.deepEqual(pans, []);
  move(ME, 200);
  await p.tick(1100); // picked up by the 1 s check, even without a page change
  assert.deepEqual(pans, [centred('200')]);
  await p.tick(1100);
  assert.equal(pans.length, 1); // once per jump
  p.close();
});

test('hands the new view to the map once the pan is done, so Wanderer saves it', async () => {
  const { p, pans, saved, move } = await setup();
  move(ME, 300);
  await p.tick(1100); // the pan starts on the 1 s check
  assert.equal(pans.length, 1);
  await p.tick(900); // 800 ms pan
  const { x, y, k } = pans[0];
  // (copied: the page made the object, so its prototype isn't Node's)
  assert.deepEqual(saved.map((v) => ({ ...v })), [{ x, y, zoom: k }]);
  p.close();
});

test('follows the following character rather than the main', async () => {
  const { p, pans, move } = await setup({ following: ALT });
  move(ME, 200);
  await p.tick(1100);
  assert.deepEqual(pans, []);
  move(ALT, 100);
  await p.tick(1100);
  assert.deepEqual(pans, [centred('100')]);
  p.close();
});

test('keeps the zoom', async () => {
  const { p, pans, move } = await setup({ zoom: 0.5 });
  move(ME, 300);
  await p.tick(1100);
  assert.deepEqual(pans, [centred('300', 0.5)]);
  p.close();
});

test('waits for a new system to appear on the map', async () => {
  const { p, pans, move } = await setup();
  move(ME, 400);
  await p.tick(1100);
  assert.deepEqual(pans, []);
  POS[400] = [540, 150];
  try {
    p.d.querySelector('.react-flow').insertAdjacentHTML('beforeend',
      '<div class="react-flow__node nopan" data-id="400" style="transform: translate(540px, 150px)"></div>');
    await p.tick(); // no node data for it yet: uses the card's position
    assert.deepEqual(pans, [{ ...centred('400'), x: 500 - (540 + 130 / 2) * 2, y: 300 - (150 + 34 / 2) * 2 }]);
  } finally {
    delete POS[400];
  }
  p.close();
});

test('turned off: does nothing', async () => {
  const { p, pans, move } = await setup({ settings: { autoCenter: false } });
  move(ME, 200);
  await p.tick(1100);
  assert.deepEqual(pans, []);
  assert.deepEqual(p.errors, []);
  p.close();
});

test('without React data: uses the one system showing your characters', async () => {
  const p = load(mapHtml().replace('data-id="100" style="transform: translate(0px, 0px)"><div class="_RootCustomNode_x1">',
    'data-id="100" style="transform: translate(0px, 0px)"><div class="_RootCustomNode_x1"><div class="_localCounter_q1 _hasUserCharacters_q1">1</div>'));
  await p.tick();
  // No store either, so nothing can move, but it mustn't throw
  const old = p.d.querySelector('._hasUserCharacters_q1');
  p.d.querySelector('.react-flow__node[data-id="200"] ._RootCustomNode_x1').appendChild(old);
  await p.tick(1100);
  assert.deepEqual(p.errors, []);
  p.close();
});
