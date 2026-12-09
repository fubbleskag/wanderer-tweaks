const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { load, fakeFiber } = require('./helpers');

// demo/demo-map.json is maintained in Wanderer: edit the map there and export it
const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'demo-map.json'), 'utf8'));

// What each system's card shows as its class (the export doesn't carry it)
const CLASS_TITLES = {
  J163923: 'C2', 'GEKJ-9': '-0.4', J103812: 'C5', J222104: 'C3', Abagawa: '0.6', J105443: 'C1',
  Tama: '0.3', J000895: 'C13', J212612: 'C6', J121845: 'C4', 'MY-T2P': '-0.4', J140750: 'C2',
  J204815: 'C4', Ahbazon: '0.4',
};
const byName = (name) => doc.systems.find((s) => s.name === name);

test('demo map: a consistent export', () => {
  assert.equal(doc.version, 1);
  const ids = new Set(doc.systems.map((s) => s.solar_system_id));
  assert.equal(ids.size, doc.systems.length, 'no duplicate systems');
  for (const c of doc.connections) assert.ok(ids.has(c.source) && ids.has(c.target), `connection ${c.source}-${c.target}`);
  for (const s of doc.signatures) assert.ok(ids.has(s.solar_system_id), `signature ${s.eve_id}`);
  for (const s of doc.signatures) if (s.custom_info) JSON.parse(s.custom_info);
  for (const s of doc.systems) assert.ok(CLASS_TITLES[s.name], `class title for ${s.name} (add it above)`);
  assert.equal(doc.systems.filter((s) => s.status === 1).length, 1, 'one Home');
});

test('demo map: Redraw orders the chain as documented', async () => {
  const nodes = doc.systems.map((s) => `<div class="react-flow__node nopan" data-id="${s.solar_system_id}" style="transform: translate(${s.position.x}px, ${s.position.y}px)">
    <div class="_RootCustomNode_x1">${s.status === 1 ? '<span class="_eve-system-status-home_x1"></span>' : ''}<span class="_classTitle_x1">${CLASS_TITLES[s.name]}</span><span class="_classSystemName_x1">${s.temporary_name || s.name}</span></div></div>`).join('');
  const edges = doc.connections.map((c) => `<div class="react-flow__edge" aria-label="Edge from ${c.source} to ${c.target}"></div>`).join('');
  const p = load(`<div class="react-flow">${nodes}${edges}</div><nav><div><button class="btn"><i class="pi pi-search"></i></button></div></nav>`);
  const node = (id) => p.d.querySelector(`.react-flow__node[data-id="${id}"]`);
  fakeFiber(p.d.querySelector('.react-flow'), {
    nodes: doc.systems.map((s) => ({ id: String(s.solar_system_id), data: { temporary_name: s.temporary_name } })),
    onNodesChange: (changes) => changes.forEach((c) => {
      if (c.type === 'position') node(c.id).style.transform = `translate(${c.position.x}px, ${c.position.y}px)`;
    }),
    onNodeDragStop: () => {},
  });
  await p.tick();
  p.d.getElementById('wdt-btn').click();
  await p.tick(3000); // 120 ms per move
  assert.deepEqual(p.alerts, []);

  const at = (s) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(node(s.solar_system_id).style.transform).slice(1).map(Number);
  // The systems linked from one, top to bottom
  const children = (name) => {
    const id = byName(name).solar_system_id;
    return doc.connections.filter((c) => c.source === id).map((c) => doc.systems.find((s) => s.solar_system_id === c.target))
      .filter((s) => at(s)[0] > at(byName(name))[0]).sort((a, b) => at(a)[1] - at(b)[1]).map((s) => s.temporary_name || s.name);
  };
  assert.deepEqual(children('J163923'), ['1', '2', 'Abagawa'], 'Home: 1, 2, then high-sec');
  assert.equal(at(byName('GEKJ-9'))[0], at(byName('J163923'))[0] - 180, 'null-sec pinned left of Home');
  assert.deepEqual(children('J103812'), ['11', '13', '14', 'Tama'], '"1": named J-space, then low-sec');
  assert.deepEqual(children('J222104'), ['21', '23', 'J204815', 'MY-T2P'], '"2": named, unnamed J-space, then null-sec');
  p.close();
});
