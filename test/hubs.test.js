const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

const JITA = 30000142, AMARR = 30002187;
const ABAGAWA = '30000147', AHBAZON = '30005196', GEKJ = '30000234', KINO = '30001372';
// Shortest gate jumps, as ESI answers them (null: "No route found", 404)
const GATE = {
  [ABAGAWA]: { [JITA]: 6, [AMARR]: 16 },
  [AHBAZON]: { [JITA]: 4, [AMARR]: 7 },
  [GEKJ]: { [JITA]: 19, [AMARR]: 28 },
  [KINO]: { [JITA]: null, [AMARR]: null },
};

// A fake GM_xmlhttpRequest answering like ESI's route endpoint; records the requests
function fakeEsi({ fail = false } = {}) {
  const calls = [];
  const xhr = (req) => {
    calls.push(req.url);
    const m = /\/latest\/route\/(\d+)\/(\d+)\/\?flag=shortest$/.exec(req.url);
    setTimeout(() => {
      if (fail) return req.onload({ status: 502, responseText: '' });
      const jumps = GATE[m[1]][m[2]];
      if (jumps == null) return req.onload({ status: 404, responseText: '{"error":"No route found"}' });
      // A route lists every system on it, both ends included
      req.onload({ status: 200, responseText: JSON.stringify(Array.from({ length: jumps + 1 }, (_, i) => i)) });
    }, 5);
  };
  return { xhr, calls };
}

const node = (id, title, home = false) => `<div class="react-flow__node" data-id="${id}">
  <div class="_RootCustomNode_x1">${home ? '<span class="_eve-system-status-home_x1"></span>' : ''}
    <span class="_classTitle_x1">${title}</span><span class="_classSystemName_x1">S${id}</span></div></div>`;
const link = (a, b) => `<div class="react-flow__edge" aria-label="Edge from ${a} to ${b}"></div>`;
// Your second screenshot: Home (C2) – C5 – Abagawa (HS), C5 – C1 – Ahbazon (LS);
// plus GEKJ-9, not linked to Home, and Pochven's Kino (no gate route)
const MAP = `<div class="react-flow">
  ${node('31000001', 'C2', true)}${node('31000002', 'C5')}${node('31000003', 'C1')}
  ${node(ABAGAWA, '0.6')}${node(AHBAZON, '0.4')}${node(GEKJ, '-0.4')}${node(KINO, 'P')}
  ${link('31000001', '31000002')}${link('31000002', ABAGAWA)}${link('31000002', '31000003')}${link('31000003', AHBAZON)}
  ${link('31000001', KINO)}
</div>`;

const boxes = (p, id) => {
  const b = p.d.querySelector(`.react-flow__node[data-id="${id}"] .wdt-hubs`);
  return b && [...b.children].map((c) => `${c.className.match(/wdt-hub-(jita|amarr)/)[1]} ${c.textContent}`);
};

test('k-space systems show total jumps from Home to Jita and Amarr', async () => {
  const esi = fakeEsi();
  const p = load(MAP, { gm: { GM_xmlhttpRequest: esi.xhr } });
  await p.tick(200);
  assert.deepEqual(boxes(p, ABAGAWA), ['jita 8', 'amarr 18'], '6 + 2 and 16 + 2');
  assert.deepEqual(boxes(p, AHBAZON), ['jita 7', 'amarr 10'], '4 + 3 and 7 + 3');
  assert.deepEqual(boxes(p, GEKJ), ['jita 19', 'amarr 28'], 'not linked to Home: gate jumps only');
  assert.equal(boxes(p, KINO), null, 'no gate route: no boxes');
  assert.equal(boxes(p, '31000002'), null, 'wormhole space: no boxes');
  const far = (id) => [...p.d.querySelectorAll(`.react-flow__node[data-id="${id}"] .wdt-hub`)].map((b) => b.classList.contains('wdt-hub-far'));
  assert.deepEqual(far(ABAGAWA), [false, true], 'more than 10 jumps: dimmed (8 / 18)');
  assert.deepEqual(far(AHBAZON), [false, false], '10 is not dimmed (7 / 10)');
  // Two requests per k-space system, to ESI's shortest route
  assert.equal(esi.calls.length, 8);
  assert.ok(esi.calls.includes(`https://esi.evetech.net/latest/route/${ABAGAWA}/${JITA}/?flag=shortest`));
  p.close();
});

test('tooltips explain the numbers', async () => {
  const p = load(MAP, { gm: { GM_xmlhttpRequest: fakeEsi().xhr } });
  await p.tick(200);
  const tip = (id, hub) => {
    p.hover(p.d.querySelector(`.react-flow__node[data-id="${id}"] .wdt-hub-${hub}`));
    return [...p.d.getElementById('wdt-tip').children].map((r) => r.textContent);
  };
  assert.deepEqual(tip(ABAGAWA, 'jita'), ['Jita: 8 jumps from Home', '6 by gate + 2 through the chain']);
  assert.deepEqual(tip(GEKJ, 'amarr'), ['Amarr: 28 jumps by gate', 'Not linked to Home on the map']);
  p.close();
});

test('routes are cached: no requests the next time', async () => {
  const first = load(MAP, { gm: { GM_xmlhttpRequest: fakeEsi().xhr } });
  await first.tick(200);
  const cached = JSON.parse(first.w.localStorage.getItem('wanderer-tweaks-routes'));
  first.close();
  assert.equal(cached[ABAGAWA].jita, 6);
  assert.equal(cached[KINO].jita, null, '"no route" is cached too');

  const esi = fakeEsi();
  const p = load(MAP, { gm: { GM_xmlhttpRequest: esi.xhr }, store: { 'wanderer-tweaks-routes': cached } });
  await p.tick(100);
  assert.deepEqual(esi.calls, []);
  assert.deepEqual(boxes(p, AHBAZON), ['jita 7', 'amarr 10']);
  p.close();
});

test('the chain part follows the map; failed lookups are not cached', async () => {
  const p = load(MAP, { gm: { GM_xmlhttpRequest: fakeEsi().xhr } });
  await p.tick(200);
  // Link GEKJ-9 straight to Home: 1 jump through the chain
  p.d.querySelector('.react-flow').insertAdjacentHTML('beforeend', link('31000001', GEKJ));
  await p.tick();
  assert.deepEqual(boxes(p, GEKJ), ['jita 20', 'amarr 29']);
  p.close();

  const failing = load(MAP, { gm: { GM_xmlhttpRequest: fakeEsi({ fail: true }).xhr } });
  await failing.tick(200);
  assert.equal(boxes(failing, ABAGAWA), null);
  assert.equal(failing.w.localStorage.getItem('wanderer-tweaks-routes'), null);
  failing.close();
});

test('off, or without GM_xmlhttpRequest: no boxes and no requests', async () => {
  const esi = fakeEsi();
  const off = load(MAP, { settings: { hubJumps: false }, gm: { GM_xmlhttpRequest: esi.xhr } });
  await off.tick(100);
  assert.equal(off.d.querySelectorAll('.wdt-hubs').length, 0);
  assert.deepEqual(esi.calls, []);
  off.close();
  const bare = load(MAP);
  await bare.tick(100);
  assert.equal(bare.d.querySelectorAll('.wdt-hubs').length, 0);
  bare.close();
});
