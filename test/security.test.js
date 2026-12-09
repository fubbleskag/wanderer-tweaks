const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

// System cards as Wanderer draws them, with "Highlight Low/High-security systems" ticked:
// empire cards get a faction class; the class title carries the security colour class
const card = (id, region, title, sec) => `<div class="react-flow__node" data-id="${id}">
  <div class="_RootCustomNode_x1${region ? ` _${region}_x1` : ''}">
    <div class="_classTitle_x1 ${sec}">${title}</div><div class="_classSystemName_x1">S${id}</div></div></div>`;
const MAP = [
  card('1', 'Caldaria', '0.6', 'eve-security-color-06'), // high-sec
  card('2', 'Amarria', '0.4', 'eve-security-color-04'), // low-sec
  card('3', '', '0.6', 'eve-security-color-06'), // Wanderer's highlight off: no faction class
  card('4', 'Pochven', '-1.0', 'eve-security-color-m-10'), // keeps Wanderer's art
  card('5', '', '-0.4', 'eve-security-color-m-04'), // null-sec
  card('6', '', 'C3', 'eve-wh-class-color-c3'), // wormhole space
].join('');

const rulesOf = (p) => [...p.d.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.cssText.includes('--wdt-sec'));
const ids = (p, sel) => [...p.d.querySelectorAll(sel)].map((el) => el.closest('.react-flow__node').dataset.id);

test('high- and low-sec cards in Wanderer\'s highlight get the security colour', async () => {
  const p = load(MAP);
  await p.tick();
  const rules = rulesOf(p);
  // The colour per band: card 1 takes the 0.6 colour, card 2 the 0.4 colour
  const colourRule = (nn) => rules.find((r) => r.style.getPropertyValue('--wdt-sec').trim() === `var(--eve-security-color-${nn})`);
  assert.deepEqual(ids(p, colourRule('06').selectorText), ['1']);
  assert.deepEqual(ids(p, colourRule('04').selectorText), ['2']);
  // The gradient and bar replace the art (on ::after) only on those two
  const art = rules.find((r) => r.selectorText.endsWith('::after'));
  assert.match(art.style.getPropertyValue('background-image'), /linear-gradient/);
  assert.match(art.style.getPropertyValue('box-shadow'), /inset 3px 0 0 var\(--wdt-sec\)/);
  assert.deepEqual(ids(p, art.selectorText.replace(/::after$/, '')), ['1', '2']);
  p.close();
});

test('switching it off brings back Wanderer\'s art', async () => {
  const p = load(MAP, { settings: { secHighlight: false } });
  await p.tick();
  assert.equal(rulesOf(p).length, 0);
  p.close();
});
