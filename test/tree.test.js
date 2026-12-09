const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeFiber, topMenu } = require('./helpers');

// Home (C3) linked to two named C-holes and a null-, high- and low-sec system
const SYSTEMS = [ // [id, class title, temp name]
  ['1', 'C3', ''], ['2', 'C4', '2'], ['3', '-0.2', ''], ['4', '0.8', ''], ['5', '0.3', ''], ['6', 'C5', '1'],
];
const HOME = '1';

function mapHtml(systems = SYSTEMS) {
  const nodes = systems.map(([id, cls], i) => `<div class="react-flow__node nopan" data-id="${id}" style="transform: translate(${i * 40}px, ${i * 30}px)">
    <div class="_RootCustomNode_x1">${id === HOME ? '<span class="_eve-system-status-home_x1"></span>' : ''}<span class="_classTitle_x1">${cls}</span><span class="_classSystemName_x1">S${id}</span></div></div>`).join('');
  const edges = systems.slice(1).map(([id]) => `<div class="react-flow__edge" aria-label="Edge from ${HOME} to ${id}"></div>`).join('');
  return `<div class="react-flow">${nodes}${edges}</div>${topMenu()}`;
}

// Redraw with these settings, with the systems in `selectedIds` selected first.
// `selectChanges: false` makes the map ignore "select" changes (to test the fallback).
// Returns { pos: { classTitle: [x, y] }, selected: [classTitle, ...] }
async function redraw(settings, selectedIds = [], { selectChanges = true, systems = SYSTEMS } = {}) {
  const p = load(mapHtml(systems), { settings });
  const node = (id) => p.d.querySelector(`.react-flow__node[data-id="${id}"]`);
  const allNodes = () => [...p.d.querySelectorAll('.react-flow__node')];
  // Like React Flow, a click selects only that system
  const select = (id) => allNodes().forEach((n) => n.classList.toggle('selected', n.dataset.id === id));
  allNodes().forEach((n) => n.addEventListener('click', () => select(n.dataset.id)));
  allNodes().forEach((n) => n.classList.toggle('selected', selectedIds.includes(n.dataset.id)));
  // Wanderer's React Flow handlers: a position change moves the node, a select change
  // sets its selection, and (like a real drag) finishing a move selects the moved system
  fakeFiber(p.d.querySelector('.react-flow'), {
    nodes: systems.map(([id, , temp]) => ({ id, data: { temporary_name: temp || null } })),
    onNodesChange: (changes) => changes.forEach((c) => {
      if (c.type === 'position') node(c.id).style.transform = `translate(${c.position.x}px, ${c.position.y}px)`;
      if (c.type === 'select' && selectChanges) node(c.id).classList.toggle('selected', c.selected);
    }),
    onNodeDragStop: (e, n) => select(n.id),
  });
  await p.tick();
  p.d.getElementById('wdt-btn').click();
  await p.tick(1500); // 120 ms between moves, then a pause before re-selecting
  const pos = {};
  for (const [id, cls] of systems) {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(node(id).style.transform);
    pos[cls] = [Number(m[1]), Number(m[2])];
  }
  const cls = (id) => systems.find(([i]) => i === id)[1];
  const selected = allNodes().filter((n) => n.classList.contains('selected')).map((n) => cls(n.dataset.id));
  assert.deepEqual(p.alerts, []);
  p.close();
  return { pos, selected };
}

test('default: null-sec pinned left; named holes first, in temp-name order', async () => {
  assert.deepEqual((await redraw({})).pos, {
    C3: [0, 0], // Home stays put
    C5: [180, -105], C4: [180, -30], '0.8': [180, 45], '0.3': [180, 120], // temp 1, temp 2, then unnamed
    '-0.2': [-180, 0],
  });
});

test('null- and high-sec pinned left, centred on Home', async () => {
  assert.deepEqual((await redraw({ treeLeftHigh: true })).pos, {
    C3: [0, 0],
    C5: [180, -75], C4: [180, 0], '0.3': [180, 75],
    '0.8': [-180, -30], '-0.2': [-180, 45], // high-sec above null-sec
  });
});

test('nothing pinned: everything on the right; Compact spacing', async () => {
  const { pos } = await redraw({ treeLeftNull: false, treeVariant: 'compact' });
  assert.ok(Object.entries(pos).every(([cls, [x]]) => cls === 'C3' || x === 180));
  const ys = Object.values(pos).filter(([x]) => x === 180).map(([, y]) => y).sort((a, b) => a - b);
  assert.deepEqual(ys.slice(1).map((y, i) => y - ys[i]), [60, 60, 60, 60], 'rows 60 apart');
});

test('the selection is restored afterwards', async () => {
  assert.deepEqual((await redraw({}, ['2'])).selected, ['C4']);
  assert.deepEqual((await redraw({}, ['1'])).selected, ['C3'], 'Home, when it was selected');
  assert.deepEqual((await redraw({}, ['2', '4', '5'])).selected, ['C4', '0.8', '0.3'], 'several systems');
});

test('Home is selected afterwards when nothing was selected', async () => {
  assert.deepEqual((await redraw({}, [])).selected, ['C3']);
});

test('if the map ignores select changes, falls back to clicking the first', async () => {
  assert.deepEqual((await redraw({}, ['2', '4'], { selectChanges: false })).selected, ['C4']);
});

test('sibling order: named J-space, unnamed J-space by class, then high-, low-, null-sec', async () => {
  const systems = [ // listed (and placed top to bottom) in a scrambled order
    ['1', 'C3', ''], ['2', '0.3', ''], ['3', 'C5', ''], ['4', '0.9', ''], ['5', 'C2', ''], ['6', 'C4', '2'],
    ['7', '-0.4', ''], ['8', 'T', ''], ['9', 'C6', '1'], ['10', 'P', ''], ['11', '0.5', '3'], ['12', 'C13', ''],
  ];
  const { pos } = await redraw({ treeLeftNull: false }, [], { systems });
  const order = Object.entries(pos).filter(([, [x]]) => x === 180).sort((a, b) => a[1][1] - b[1][1]).map(([c]) => c);
  assert.deepEqual(order, [
    'C6', 'C4', // named, by temp name (1, 2)
    'C2', 'C5', 'T', 'C13', // unnamed, by class (Thera is class 12)
    '0.5', '0.9', // high-sec (a temp-named one first)
    '0.3', // low-sec
    '-0.4', 'P', // null-sec, Pochven with it, in current order
  ]);
});
