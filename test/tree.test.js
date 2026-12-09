const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeFiber, topMenu } = require('./helpers');

// Home (C3) linked to two named C-holes and a null-, high- and low-sec system
const SYSTEMS = [ // [id, class title, temp name]
  ['1', 'C3', ''], ['2', 'C4', '2'], ['3', '-0.2', ''], ['4', '0.8', ''], ['5', '0.3', ''], ['6', 'C5', '1'],
];
const HOME = '1';

function mapHtml() {
  const nodes = SYSTEMS.map(([id, cls], i) => `<div class="react-flow__node nopan" data-id="${id}" style="transform: translate(${i * 40}px, ${i * 30}px)">
    <div class="_RootCustomNode_x1">${id === HOME ? '<span class="_eve-system-status-home_x1"></span>' : ''}<span class="_classTitle_x1">${cls}</span><span class="_classSystemName_x1">S${id}</span></div></div>`).join('');
  const edges = SYSTEMS.slice(1).map(([id]) => `<div class="react-flow__edge" aria-label="Edge from ${HOME} to ${id}"></div>`).join('');
  return `<div class="react-flow">${nodes}${edges}</div>${topMenu()}`;
}

// Redraw with these settings, with the systems in `selectedIds` selected first.
// `selectChanges: false` makes the map ignore "select" changes (to test the fallback).
// Returns { pos: { classTitle: [x, y] }, selected: [classTitle, ...] }
async function redraw(settings, selectedIds = [], { selectChanges = true } = {}) {
  const p = load(mapHtml(), { settings });
  const node = (id) => p.d.querySelector(`.react-flow__node[data-id="${id}"]`);
  const allNodes = () => [...p.d.querySelectorAll('.react-flow__node')];
  // Like React Flow, a click selects only that system
  const select = (id) => allNodes().forEach((n) => n.classList.toggle('selected', n.dataset.id === id));
  allNodes().forEach((n) => n.addEventListener('click', () => select(n.dataset.id)));
  allNodes().forEach((n) => n.classList.toggle('selected', selectedIds.includes(n.dataset.id)));
  // Wanderer's React Flow handlers: a position change moves the node, a select change
  // sets its selection, and (like a real drag) finishing a move selects the moved system
  fakeFiber(p.d.querySelector('.react-flow'), {
    nodes: SYSTEMS.map(([id, , temp]) => ({ id, data: { temporary_name: temp || null } })),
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
  for (const [id, cls] of SYSTEMS) {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(node(id).style.transform);
    pos[cls] = [Number(m[1]), Number(m[2])];
  }
  const cls = (id) => SYSTEMS.find(([i]) => i === id)[1];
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
    '-0.2': [-180, -30], '0.8': [-180, 45],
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
