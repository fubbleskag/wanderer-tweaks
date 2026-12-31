const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fiberChain, sigTable, theirSigTip } = require('./helpers');

const COLUMNS = ['', 'Id', 'Group', 'Info', ''];

const WORMHOLE = {
  eve_id: 'ABC-123', kind: 'Cosmic Signature', group: 'Wormhole', name: 'Unstable Wormhole',
  type: 'H296', temporary_name: '12', custom_info: '{"mass_status":1,"time_status":1}',
  description: 'Rolled <b>once</b>\nwatch it',
  linked_system: { solar_system_name: 'Jita', class_title: '0.9', system_class: 7, security: '0.9', region_name: 'The Forge' },
  // As Wanderer sends them: UTC, strftime("%Y/%m/%d %H:%M:%S")
  inserted_at: '2026/12/31 10:00:00', updated_at: '2026/12/31 11:30:05',
  character_eve_id: '93787435', character_name: 'Habibi',
};
const K162 = { eve_id: 'KKK-162', kind: 'Cosmic Signature', group: 'Wormhole', type: 'K162', custom_info: '{"destType":"c3"}' };
const SITE = { eve_id: 'PQR-678', kind: 'Cosmic Signature', group: 'Gas Site', name: 'Sizeable Perimeter Reservoir' };

// A signatures table whose rows carry these signatures, as PrimeReact's rows do (rowData),
// under Wanderer's SystemSignaturesContent (settings) and MapRootProvider (wormholesData)
async function page(sigs, { settings, portrait = true, fibers = true } = {}) {
  const p = load(sigTable(COLUMNS, sigs.length) + theirSigTip(), { settings });
  if (fibers) {
    p.d.querySelectorAll('tbody > tr').forEach((tr, i) => fiberChain(tr,
      { rowData: sigs[i], index: i },
      { settings: { show_character_portrait: portrait }, signatures: sigs, systemId: '31000714' },
      { value: { data: { wormholesData: { H296: { dest: ['c5'], total_mass: 3300000000, max_mass_per_jump: 1980000000, lifetime: 24, mass_regen: 0 }, K162: { dest: ['c1', 'c2'] } } } } },
    ));
  }
  await p.tick();
  const rows = p.d.querySelectorAll('tbody > tr');
  const tip = () => p.d.getElementById('wdt-tip');
  const labels = () => [...tip().querySelectorAll('.wdt-drawer-label')].map((l) => l.textContent);
  return { ...p, rows, tip, labels };
}

test('all details, like System Info', async () => {
  const p = await page([WORMHOLE]);
  assert.equal(p.w.getComputedStyle(p.d.getElementById('their-tip')).display, 'none', "Wanderer's hidden");
  p.hover(p.rows[0]);
  assert.equal(p.tip().dataset.wdtKind, 'sig');
  assert.deepEqual(p.labels(), ['Temp name', 'Description', 'Status', 'Type', 'Leads to', 'Added', 'Updated']);
  const drawerText = (label) => [...p.tip().querySelectorAll('.wdt-drawer')]
    .find((d) => d.firstChild.textContent === label).lastChild.textContent;
  const head = p.tip().querySelector('.wdt-sig-head').textContent;
  assert.ok(head.includes('ABC-123') && head.includes('Wormhole'));
  const t = p.tip().textContent;
  const type = drawerText('Type');
  for (const s of ['Total mass3.300.000 t', 'Jump mass1.980.000 t', 'Lifetime24h', 'Mass regen0 t']) assert.ok(type.includes(s), s);
  for (const s of ['12', 'H296', 'C5', 'Half mass', 'End of life', 'Jita', 'The Forge', 'Rolled <b>once</b>', 'Habibi']) assert.ok(t.includes(s), s);
  assert.equal(p.tip().querySelector('b'), null, 'description is text, not HTML');
  assert.equal(drawerText('Added'), '2026-12-31 10:00 EVEHabibi', 'times read as UTC; who added it, under Added');
  assert.equal(drawerText('Updated'), '2026-12-31 11:30 EVE');
  assert.doesNotMatch(t, /\d+ \d\d:\d\d:\d\d/, 'no running age');
  const css = [...p.d.querySelectorAll('style')].map((e) => e.textContent).join('');
  assert.match(css, /#wdt-tip\[data-wdt-kind="sig"\] \{[^}]*width: 320px/, 'one width for every signature');
  assert.ok(p.tip().querySelector('img.wdt-sig-pic').src.includes('/characters/93787435/'), 'portrait');
  p.leave(p.rows[0]);
  assert.equal(p.tip(), null);
  p.close();
});

test("Wanderer's Show Character Portrait in Tooltip off: name only", async () => {
  const p = await page([WORMHOLE], { portrait: false });
  p.hover(p.rows[0]);
  assert.ok(p.labels().includes('Added') && p.tip().textContent.includes('Habibi'));
  assert.equal(p.tip().querySelector('img.wdt-sig-pic'), null);
  p.close();
});

test('sites and destination types', async () => {
  const p = await page([SITE, K162]);
  p.hover(p.rows[0]);
  assert.ok(p.tip().querySelector('.wdt-sig-head').textContent.includes('Sizeable Perimeter Reservoir'));
  assert.deepEqual(p.labels(), [], "a site's Info is its name, already on the first line");
  p.hover(p.rows[1]);
  assert.deepEqual(p.labels(), ['Type']);
  assert.ok(p.tip().textContent.includes('K162') && p.tip().textContent.includes('C3'), 'picked destination type');
  p.close();
});

test('stays on a click in its row; off switch', async () => {
  const p = await page([WORMHOLE, SITE]);
  p.hover(p.rows[0]);
  p.rows[0].firstChild.dispatchEvent(new p.w.MouseEvent('mousedown', { bubbles: true }));
  assert.ok(p.tip(), 'clicking the row keeps it');
  p.d.body.dispatchEvent(new p.w.MouseEvent('mousedown', { bubbles: true }));
  assert.equal(p.tip(), null, 'clicking elsewhere hides it');
  p.close();

  const off = await page([WORMHOLE], { settings: { sigTooltip: false } });
  off.hover(off.rows[0]);
  assert.equal(off.tip(), null);
  assert.notEqual(off.w.getComputedStyle(off.d.getElementById('their-tip')).display, 'none', "Wanderer's stays");
  off.close();
});

test("without React data, Wanderer's tooltip stays", async () => {
  const p = await page([WORMHOLE], { fibers: false });
  p.hover(p.rows[0]);
  assert.equal(p.tip(), null);
  assert.notEqual(p.w.getComputedStyle(p.d.getElementById('their-tip')).display, 'none');
  p.close();
});

test("Wanderer's tooltips inside rows are kept away while ours works", async () => {
  const p = await page([WORMHOLE]);
  const seen = [];
  p.d.addEventListener('mousemove', (e) => seen.push(e.target.id || e.target.tagName));
  const move = (el, init = {}) => el.dispatchEvent(new p.w.MouseEvent('mousemove', { bubbles: true, ...init }));
  const cell = p.rows[0].firstChild;
  cell.id = 'cell';
  let reactSaw = 0;
  p.d.querySelector('.p-datatable').addEventListener('mousemove', () => reactSaw++); // React's root is further down

  move(cell);
  assert.deepEqual(seen, [], 'stopped before the document');
  assert.equal(reactSaw, 1, 'the page itself still gets it');
  move(cell, { buttons: 1 });
  move(p.d.getElementById('their-tip'));
  // The pencil's cell keeps Wanderer's "Double-click a row to edit signature" hint
  const pencil = p.rows[0].lastChild;
  pencil.innerHTML = '<div class="_WdTooltipWrapperRoot_10ksn_2"><div class="wdTooltipAutoTrigger-ab12c"><span id="pencil" class="pi pi-pencil"></span></div></div>';
  move(p.d.getElementById('pencil'));
  assert.deepEqual(seen, ['cell', 'their-tip', 'pencil'], 'passed on while dragging, outside rows, and over the pencil');
  // The type label's help cursor goes with its popup
  const css = [...p.d.querySelectorAll('style')].map((e) => e.textContent).join('');
  assert.ok(css.includes('tbody > tr .cursor-help { cursor: inherit !important; }'));
  p.close();

  const off = await page([WORMHOLE], { settings: { sigTooltip: false } });
  const seenOff = [];
  off.d.addEventListener('mousemove', () => seenOff.push(1));
  off.rows[0].firstChild.dispatchEvent(new off.w.MouseEvent('mousemove', { bubbles: true }));
  assert.equal(seenOff.length, 1, 'switched off: left alone');
  off.close();
});
