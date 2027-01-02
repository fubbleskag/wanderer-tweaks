const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeFiber, topMenu } = require('./helpers');

// Home (C3) linked to two named C-holes and a null-, high- and low-sec system
const SYSTEMS = [ // [id, class title, temp name]
  ['1', 'C3', ''], ['2', 'C4', '2'], ['3', '-0.2', ''], ['4', '0.8', ''], ['5', '0.3', ''], ['6', 'C5', '1'],
];
const HOME = '1';

// A node's transform as the browser writes it back: a zero y is dropped, so
// translate(1755px, 0px) becomes translate(1755px)
const css = (x, y) => (y === 0 ? `translate(${x}px)` : `translate(${x}px, ${y}px)`);

// links: [from, to] pairs (default: Home to every other system)
// start: { id: [x, y] } starting positions (default: a diagonal)
function mapHtml(systems = SYSTEMS, links = systems.slice(1).map(([id]) => [HOME, id]), start = {}) {
  const nodes = systems.map(([id, cls], i) => `<div class="react-flow__node nopan" data-id="${id}" style="transform: ${css(...(start[id] || [i * 40, i * 30]))}">
    <div class="_RootCustomNode_x1">${id === HOME ? '<span class="_eve-system-status-home_x1"></span>' : ''}<span class="_classTitle_x1">${cls}</span><span class="_classSystemName_x1">S${id}</span></div></div>`).join('');
  const edges = links.map(([a, b]) => `<div class="react-flow__edge" aria-label="Edge from ${a} to ${b}"></div>`).join('');
  return `<div class="react-flow">${nodes}${edges}</div>${topMenu()}`;
}

// Redraw with these settings, with the systems in `selectedIds` selected first.
// `selectChanges: false` makes the map ignore "select" changes (to test the fallback).
// `move(id, position, setPos)` replaces how the map applies a position change (default:
// at once). `alerts: true` allows alerts (otherwise the test fails on one).
// Returns { pos: { classTitle: [x, y] }, byId: { id: [x, y] }, selected: [classTitle, ...],
// alerts, warnings, infos, waiting (the button is greyed out: others are moving systems) }
async function redraw(settings, selectedIds = [], {
  selectChanges = true, systems = SYSTEMS, links, start, move, alerts = false, wait = 1500,
} = {}) {
  const p = load(mapHtml(systems, links, start), { settings });
  const warnings = [], infos = [];
  p.w.console.warn = (...args) => warnings.push(args);
  p.w.console.info = (...args) => infos.push(args);
  const node = (id) => p.d.querySelector(`.react-flow__node[data-id="${id}"]`);
  const setPos = (id, { x, y }) => { node(id).style.transform = css(x, y); };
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
      if (c.type === 'position') (move || ((id, pos) => setPos(id, pos)))(c.id, c.position, setPos);
      if (c.type === 'select' && selectChanges) node(c.id).classList.toggle('selected', c.selected);
    }),
    onNodeDragStop: (e, n) => select(n.id),
  });
  await p.tick();
  p.d.getElementById('wdt-btn').click();
  await p.tick(wait); // 120 ms between moves, then a pause before re-selecting
  const pos = {};
  const byId = {};
  for (const [id, cls] of systems) {
    const m = /translate\((-?[\d.]+)px(?:, (-?[\d.]+)px)?\)/.exec(node(id).style.transform);
    pos[cls] = byId[id] = [Number(m[1]), Number(m[2] || 0)];
  }
  const cls = (id) => systems.find(([i]) => i === id)[1];
  const selected = allNodes().filter((n) => n.classList.contains('selected')).map((n) => cls(n.dataset.id));
  if (!alerts) assert.deepEqual(p.alerts, []);
  const shown = [...p.alerts];
  const waiting = p.d.getElementById('wdt-btn').getAttribute('aria-disabled') === 'true';
  p.close();
  return { pos, byId, selected, alerts: shown, warnings, infos, waiting };
}

test('default: null-sec pinned left; named holes first, in temp-name order', async () => {
  assert.deepEqual((await redraw({})).pos, {
    C3: [0, 0], // Home stays put
    C5: [180, -90], C4: [180, -30], '0.8': [180, 30], '0.3': [180, 90], // temp 1, temp 2, then unnamed
    '-0.2': [-180, 0],
  });
});

// Home → 1 → 11 → 111 (two children), 112, 113; Home → 2 → one unnamed C2
const DEEP = [
  ['1', 'C3', ''], ['2', 'C5', '1'], ['3', 'C4', '2'], ['4', 'C2', '11'], ['5', 'C1', '111'],
  ['6', 'C1', '112'], ['7', 'C1', '113'], ['8', 'C2', ''], ['9', 'C3', '1111'], ['10', 'C3', '1112'],
];
const DEEP_LINKS = [['1', '2'], ['1', '3'], ['2', '4'], ['4', '5'], ['4', '6'], ['4', '7'], ['3', '8'], ['5', '9'], ['5', '10']];

test('Normal: every end system has a row of its own', async () => {
  const { byId } = await redraw({}, [], { systems: DEEP, links: DEEP_LINKS });
  const ends = ['9', '10', '6', '7', '8'].map((id) => byId[id][1]);
  assert.deepEqual(ends.slice(1).map((y, i) => y - ends[i]), [60, 60, 60, 60], 'top to bottom, 60 apart');
});

test('Loose: a row of its own per end system, 75 apart', async () => {
  const { byId } = await redraw({ treeVariant: 'loose' }, [], { systems: DEEP, links: DEEP_LINKS });
  const ends = ['9', '10', '6', '7', '8'].map((id) => byId[id][1]);
  assert.deepEqual(ends.slice(1).map((y, i) => y - ends[i]), [75, 75, 75, 75], 'top to bottom, 75 apart');
});

test('systems in one column hanging off different systems get 30 more space than siblings', async () => {
  // Home → 1 → 11, 12; Home → 2 → 21. 11 and 12 are siblings; 12 and 21 are cousins.
  const systems = [['1', 'C3', ''], ['2', 'C5', '1'], ['3', 'C4', '2'], ['4', 'C1', '11'], ['5', 'C2', '12'], ['6', 'C6', '21']];
  const links = [['1', '2'], ['1', '3'], ['2', '4'], ['2', '5'], ['3', '6']];
  for (const [variant, step] of [['loose', 75], ['normal', 60], ['compact', 60]]) {
    const { byId } = await redraw({ treeVariant: variant }, [], { systems, links });
    const ys = ['4', '5', '6'].map((id) => byId[id][1]);
    assert.deepEqual([ys[1] - ys[0], ys[2] - ys[1]], [step, step + 30], variant);
  }
});

test('Compact: short branches tuck in beside long ones', async () => {
  const { byId } = await redraw({ treeVariant: 'compact' }, [], { systems: DEEP, links: DEEP_LINKS });
  // Rows (×60): 112 one row below 111, not below 1112; 113 a row below that. 2 and its C2
  // right below 1 and 11 rather than below 113, with the C2 half a row further (branchGap:
  // it and 11 hang off different systems)
  assert.deepEqual(byId, {
    1: [0, 0],
    2: [180, -45], 4: [360, -45], 5: [540, -105], 6: [540, -45], 7: [540, 15], 9: [720, -135], 10: [720, -75],
    3: [180, 45], 8: [360, 45],
  });
});

test('null- and high-sec pinned left, centred on Home', async () => {
  assert.deepEqual((await redraw({ treeLeftHigh: true })).pos, {
    C3: [0, 0],
    C5: [180, -60], C4: [180, 0], '0.3': [180, 60],
    '0.8': [-180, -30], '-0.2': [-180, 30], // high-sec above null-sec
  });
});

test('nothing pinned: everything on the right; rows 60 apart in Compact too', async () => {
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

test('a move the server briefly puts back still counts, once it comes back', async () => {
  // Like an update pushed by the server before the move was saved: the first system to
  // move goes back at once, and only reaches its spot 600 ms later
  let first = true;
  const move = (id, pos, setPos) => {
    if (!first) return setPos(id, pos);
    first = false;
    setTimeout(() => setPos(id, pos), 600);
  };
  const { pos, alerts, warnings } = await redraw({}, [], { move, alerts: true, wait: 2500 });
  assert.deepEqual(alerts, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(pos['-0.2'], [-180, 0]);
  assert.deepEqual(pos['0.3'], [180, 90], 'and the rest moved too');
});

test("a first move that never shows stops the redraw, and says what it saw", async () => {
  const { pos, alerts, warnings } = await redraw({}, [], { move: () => {}, alerts: true, wait: 3500 });
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /didn't accept the move, so I stopped/);
  assert.equal(warnings.length, 1);
  const [msg, info] = warnings[0];
  assert.match(msg, /didn't move/);
  assert.equal(info.name, 'S6'); // the first to move: temp name 1
  assert.deepEqual([info.to.x, info.to.y], [180, -90]);
  assert.equal(info.inDom, true);
  assert.deepEqual(pos['0.3'], [160, 120], 'nothing else was moved');
});

test('a system at y = 0 (transform without a y) is read, and left alone if in place', async () => {
  // Null-sec already where Redraw puts it, at y = 0 level with Home: translate(-180px)
  let moved = [];
  const move = (id, pos, setPos) => { moved.push(id); setPos(id, pos); };
  const p = await redraw({}, [], { move });
  assert.deepEqual(p.pos['-0.2'], [-180, 0]);
  moved = [];
  // Second run: everything's in place, so nothing moves and nothing fails
  await redraw({}, [], { move, start: p.byId });
  assert.deepEqual(moved, []);
});

// ---- others moving systems ----

// A map whose handlers count the position changes they get. Without Auto-select Home,
// whose click on Home counts as this user's input for a while.
async function openMap() {
  const p = load(mapHtml(), { settings: { selectHome: false } });
  const node = (id) => p.d.querySelector(`.react-flow__node[data-id="${id}"]`);
  const setPos = (id, x, y) => { node(id).style.transform = css(x, y); };
  const moves = [];
  fakeFiber(p.d.querySelector('.react-flow'), {
    nodes: SYSTEMS.map(([id, , temp]) => ({ id, data: { temporary_name: temp || null } })),
    onNodesChange: (changes) => changes.forEach((c) => {
      if (c.type === 'position') { moves.push(c.id); setPos(c.id, c.position.x, c.position.y); }
    }),
    onNodeDragStop: () => {},
  });
  await p.tick();
  const btn = p.d.getElementById('wdt-btn');
  return { p, node, setPos, moves, btn, waiting: () => btn.getAttribute('aria-disabled') === 'true' };
}

test('while someone else moves systems, Redraw waits until they stop', async () => {
  const { p, setPos, moves, btn, waiting } = await openMap();
  assert.equal(waiting(), false);
  setPos('2', 500, 500); // a move pushed by the server, with no local input
  await p.tick();
  assert.equal(waiting(), true, 'greyed out');
  p.hover(btn);
  assert.equal(p.d.getElementById('wdt-tip').textContent, 'Someone else is moving systems: Redraw waits until they stop');
  btn.click();
  await p.tick(300);
  assert.deepEqual(moves, [], 'a click does nothing');
  assert.deepEqual(p.alerts, []);

  await p.tick(2000);
  setPos('3', 600, 600); // still moving: the wait starts over
  await p.tick(2500);
  assert.equal(waiting(), true, 'still waiting 2.5 s after the last move');
  await p.tick(1700);
  assert.equal(waiting(), false, 'back 4 s after the last move');
  btn.click();
  await p.tick(1500);
  assert.ok(moves.length > 0, 'and Redraw works again');
  assert.equal(waiting(), false, "its own moves don't count");
  assert.deepEqual(p.alerts, []);
  p.close();
});

test("this user's own drags and key presses don't count", async () => {
  const { p, node, setPos, waiting } = await openMap();
  const ev = (type, el = node('2')) => el.dispatchEvent(new p.w.MouseEvent(type, { bubbles: true }));
  ev('mousedown');
  setPos('2', 500, 500);
  ev('mouseup');
  setPos('2', 510, 510); // the server's echo after the drop
  await p.tick();
  assert.equal(waiting(), false, 'drag');
  await p.tick(3100);
  p.d.body.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  setPos('2', 510, 495);
  await p.tick();
  assert.equal(waiting(), false, 'arrow key');
  // A style change that isn't a move (React Flow raises a selected node's z-index)
  await p.tick(3100);
  node('4').style.zIndex = '1000';
  await p.tick();
  assert.equal(waiting(), false, 'z-index');
  p.close();
});

test('a system someone else moves mid-redraw stops it, without an alert', async () => {
  // The first system to move ends up somewhere else, as if another user dragged it there
  let first = true;
  const move = (id, pos, setPos) => {
    if (!first) return setPos(id, pos);
    first = false;
    setPos(id, { x: 900, y: 900 });
  };
  const { pos, alerts, warnings, infos, waiting } = await redraw({}, [], { move, alerts: true, wait: 3500 });
  assert.deepEqual(alerts, []);
  assert.deepEqual(warnings, []);
  assert.equal(infos.length, 1);
  assert.match(infos[0][0], /Someone else moved a system/);
  assert.deepEqual(pos['C5'], [900, 900]);
  assert.deepEqual(pos['0.3'], [160, 120], 'nothing else was moved');
  assert.equal(waiting, true, 'and Redraw waits for them');
});
