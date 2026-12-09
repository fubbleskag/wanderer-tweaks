const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeFiber, pill, timeMarker, massMarker, unsplashed } = require('./helpers');

const items = (d) => [...d.querySelectorAll('.wd-uns-item')].map((i) => ({
  label: i.textContent, mass: i.dataset.mass || null, time: i.dataset.time || null,
}));

test('labels and markers', async () => {
  const p = load(unsplashed([
    pill('#833ca4', massMarker('#ffd700')),
    pill('var(--eve-wh-type-color-c4)'),
    pill('var(--eve-wh-type-color-null)', timeMarker('#a153ac') + massMarker('#af0000')),
    pill('var(--eve-wh-type-color-drifter)', timeMarker('#d8b4fe')),
    pill('var(--eve-wh-type-color-c13)', massMarker('#123456')),
  ]));
  await p.tick();
  assert.deepEqual(items(p.d), [
    { label: '?', mass: '#ffd700', time: null },
    { label: 'C4', mass: null, time: null },
    { label: 'N', mass: '#af0000', time: '#a153ac' },
    { label: 'D', mass: null, time: '#d8b4fe' },
    { label: 'C13', mass: '#123456', time: null }, // unknown colour: classified by position
  ]);
  assert.ok(p.d.querySelector('svg').closest('[class*="_Unsplashed_"]').querySelector('.wd-uns'));
  p.close();
});

test('wraps after 6 per row', async () => {
  const many = load(unsplashed(Array(8).fill(pill('var(--eve-wh-type-color-c4)'))));
  const few = load(unsplashed(Array(3).fill(pill('var(--eve-wh-type-color-c4)'))));
  await many.tick();
  await few.tick();
  assert.equal(many.d.querySelector('.wd-uns').style.getPropertyValue('--wd-cols'), '6');
  assert.equal(few.d.querySelector('.wd-uns').style.getPropertyValue('--wd-cols'), '3');
  many.close();
  few.close();
});

test('tooltip shows signature data, safely', async () => {
  const p = load(
    unsplashed([pill('#833ca4', massMarker('#ffd700')), pill('var(--eve-wh-type-color-c4)', timeMarker('#a153ac'))]) +
    unsplashed([pill('var(--eve-wh-type-color-null)', massMarker('#af0000'))]),
  );
  // Only the first group gets React data; the second tests the fallback
  fakeFiber(p.d.querySelector('svg'), { signatures: [
    { eve_id: 'ABC-123', type: 'K162', temporary_name: '7', custom_info: '{"mass_status":1}', description: 'Probably <b>leads</b> to C4' },
    { eve_id: 'XYZ-987', type: 'H296', custom_info: '{"time_status":1,"isCrit":true}' },
  ] });
  await p.tick();
  const boxes = p.d.querySelectorAll('.wd-uns-item');
  const tip = () => p.d.getElementById('wdt-tip');

  assert.ok([...boxes].every((b) => !b.title), 'no slow browser tooltips');

  p.hover(boxes[0]);
  const t0 = tip().textContent;
  for (const s of ['ABC-123', '7', 'Class unknown', 'K162', 'Half mass', 'Probably <b>leads</b> to C4']) assert.ok(t0.includes(s), s);
  assert.equal(tip().querySelector('b'), null, 'description is text, not HTML');

  p.hover(boxes[1]);
  const t1 = tip().textContent;
  for (const s of ['XYZ-987', 'C4', 'H296', 'End of life (under 1h)', 'Marked as crit']) assert.ok(t1.includes(s), s);

  p.leave(boxes[1]);
  assert.equal(tip(), null);

  p.hover(boxes[2]); // no React data: class and markers only
  assert.ok(tip().textContent.includes('Null-sec') && tip().textContent.includes('Verge of collapse'));
  p.d.dispatchEvent(new p.w.WheelEvent('wheel', { bubbles: true }));
  assert.equal(tip(), null, 'hidden on map zoom');
  p.close();
});
