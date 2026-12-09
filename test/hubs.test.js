const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

const JITA = 30000142, AMARR = 30002187;
const ABAGAWA = '30000147', AHBAZON = '30005196', GEKJ = '30000234', KINO = '30001372';
const NAMES = { [ABAGAWA]: 'Abagawa', [AHBAZON]: 'Ahbazon', [GEKJ]: 'GEKJ-9', [KINO]: 'Kino' };
// Shortest gate jumps, as ESI answers them (null: "No route found", 404)
const GATE = {
  [ABAGAWA]: { [JITA]: 6, [AMARR]: 16 },
  [AHBAZON]: { [JITA]: 4, [AMARR]: 7 },
  [GEKJ]: { [JITA]: 19, [AMARR]: 28 },
  [KINO]: { [JITA]: null, [AMARR]: null },
};
// EVE-Scout routes: [jumps, the last system before the hub] (0 jumps: no route)
const SCOUT = {
  Abagawa: { Thera: [18, 'Flost'], Turnur: [20, 'Uisper'] },
  Ahbazon: { Thera: [9, 'Gelfiven'], Turnur: [14, 'Uisper'] },
  'GEKJ-9': { Thera: [12, 'Ostingele'], Turnur: [25, 'Uisper'] },
  Kino: { Thera: [0, null], Turnur: [0, null] },
};

// The safest routes, in the fake: this many jumps longer
const SAFER = 3;

// A fake GM_xmlhttpRequest answering like ESI and EVE-Scout; records the requests
function fakeApis({ fail = false } = {}) {
  const calls = [];
  const xhr = (req) => {
    calls.push(req.url);
    const reply = (status, body) => setTimeout(() => req.onload({ status, responseText: JSON.stringify(body) }), 5);
    if (fail) return reply(502, {});
    let m;
    if ((m = /esi\.evetech\.net\/latest\/route\/(\d+)\/(\d+)\/\?flag=(shortest|secure)$/.exec(req.url))) {
      const shortest = GATE[m[1]][m[2]];
      const jumps = shortest == null ? null : shortest + (m[3] === 'secure' ? SAFER : 0);
      if (jumps == null) return reply(404, { error: 'No route found' });
      // A route lists every system on it, both ends included
      return reply(200, Array.from({ length: jumps + 1 }, (_, i) => i));
    }
    if ((m = /esi\.evetech\.net\/latest\/universe\/systems\/(\d+)\/$/.exec(req.url))) {
      return reply(200, { system_id: Number(m[1]), name: NAMES[m[1]] });
    }
    if ((m = /api\.eve-scout\.com\/v2\/public\/routes\?from=([^&]+)&to=(\w+)&preference=(shortest-kspace|safer)$/.exec(req.url))) {
      const from = decodeURIComponent(m[1]);
      const [shortest, via] = SCOUT[from][m[2]];
      const jumps = shortest && shortest + (m[3] === 'safer' ? SAFER : 0);
      const route = jumps ? [{ system_name: from }, { system_name: via }, { system_name: m[2] }] : [];
      return reply(200, [{ from, to: m[2], jumps, route }]);
    }
    throw new Error(`unexpected request ${req.url}`);
  };
  return { xhr, calls };
}

const node = (id, title, home = false) => `<div class="react-flow__node" data-id="${id}">
  <div class="_RootCustomNode_x1">${home ? '<span class="_eve-system-status-home_x1"></span>' : ''}
    <span class="_classTitle_x1">${title}</span><span class="_classSystemName_x1">S${id}</span></div></div>`;
const link = (a, b) => `<div class="react-flow__edge" aria-label="Edge from ${a} to ${b}"></div>`;
// Home (C2) – C5 – Abagawa (HS), C5 – C1 – Ahbazon (LS);
// plus GEKJ-9, not linked to Home, and Pochven's Kino (no routes at all)
const MAP = `<div class="react-flow">
  ${node('31000001', 'C2', true)}${node('31000002', 'C5')}${node('31000003', 'C1')}
  ${node(ABAGAWA, '0.6')}${node(AHBAZON, '0.4')}${node(GEKJ, '-0.4')}${node(KINO, 'P')}
  ${link('31000001', '31000002')}${link('31000002', ABAGAWA)}${link('31000002', '31000003')}${link('31000003', AHBAZON)}
  ${link('31000001', KINO)}
</div>`;

const boxes = (p, id) => {
  const b = p.d.querySelector(`.react-flow__node[data-id="${id}"] .wdt-hubs`);
  return b && [...b.children].map((c) => `${c.className.match(/wdt-hub-(jita|amarr|thera|turnur)/)[1]} ${c.textContent}`);
};
const page = (opts = {}) => load(MAP, { ...opts, gm: { GM_xmlhttpRequest: (opts.apis || fakeApis()).xhr } });

test('k-space systems show total jumps from Home to Jita, Amarr and Thera', async () => {
  const apis = fakeApis();
  const p = page({ apis });
  await p.tick(300);
  assert.deepEqual(boxes(p, ABAGAWA), ['jita 8', 'amarr 18', 'thera 20'], '6 + 2, 16 + 2, 18 + 2');
  assert.deepEqual(boxes(p, AHBAZON), ['jita 7', 'amarr 10', 'thera 12'], '4 + 3, 7 + 3, 9 + 3');
  assert.deepEqual(boxes(p, GEKJ), ['jita 19', 'amarr 28', 'thera 12'], 'not linked to Home: routes only');
  assert.equal(boxes(p, KINO), null, 'no routes: no boxes');
  assert.ok(p.d.querySelector(`.react-flow__node[data-id="${ABAGAWA}"] > .wdt-hubs`), 'outside the card, on the node');
  assert.equal(boxes(p, '31000002'), null, 'wormhole space: no boxes');
  const far = (id) => [...p.d.querySelectorAll(`.react-flow__node[data-id="${id}"] .wdt-hub`)].map((b) => b.classList.contains('wdt-hub-far'));
  assert.deepEqual(far(AHBAZON), [false, false, true], 'more than 10 jumps: dimmed; 10 is not');
  // Turnur is off by default; EVE-Scout is asked by name
  assert.ok(!apis.calls.some((u) => u.includes('to=Turnur')));
  assert.ok(apis.calls.includes('https://api.eve-scout.com/v2/public/routes?from=GEKJ-9&to=Thera&preference=shortest-kspace'));
  assert.ok(apis.calls.includes(`https://esi.evetech.net/latest/route/${ABAGAWA}/${JITA}/?flag=shortest`));
  p.close();
});

test('the hub checkboxes choose the boxes', async () => {
  const p = page({ settings: { hubJita: false, hubTurnur: true } });
  await p.tick(300);
  assert.deepEqual(boxes(p, ABAGAWA), ['amarr 18', 'thera 20', 'turnur 22']);
  p.close();
});

test('tooltips explain the numbers', async () => {
  const p = page();
  await p.tick(300);
  const tip = (id, hub) => {
    p.hover(p.d.querySelector(`.react-flow__node[data-id="${id}"] .wdt-hub-${hub}`));
    return [...p.d.getElementById('wdt-tip').children].map((r) => r.textContent);
  };
  assert.deepEqual(tip(ABAGAWA, 'jita'), ['Jita: 8 jumps from Home', '6 by gate + 2 through the chain', 'Shortest route']);
  assert.deepEqual(tip(ABAGAWA, 'thera'), ['Thera: 20 jumps from Home', '18 to Thera via Flost (EVE-Scout) + 2 through the chain', 'Shortest route']);
  assert.deepEqual(tip(GEKJ, 'amarr'), ['Amarr: 28 jumps', '28 by gate', 'Not linked to Home on the map', 'Shortest route']);
  p.close();
});

test('cached: gate routes for good, Thera for 10 minutes, names for good', async () => {
  const first = page();
  await first.tick(300);
  const cached = JSON.parse(first.w.localStorage.getItem('wanderer-tweaks-jumps'));
  first.close();
  assert.equal(cached[ABAGAWA].hubs['shortest.jita'].jumps, 6);
  assert.equal(cached[ABAGAWA].name, 'Abagawa');
  assert.equal(cached[KINO].hubs['shortest.thera'].jumps, null, '"no route" is cached too');

  // Soon after: no requests
  const apis = fakeApis();
  const p = page({ apis, store: { 'wanderer-tweaks-jumps': cached } });
  await p.tick(100);
  assert.deepEqual(apis.calls, []);
  assert.deepEqual(boxes(p, AHBAZON), ['jita 7', 'amarr 10', 'thera 12']);
  p.close();

  // 11 minutes later: only Thera is asked again, by its cached name
  for (const e of Object.values(cached)) for (const h of Object.values(e.hubs)) h.t -= 11 * 60 * 1000;
  const later = fakeApis();
  const q = page({ apis: later, store: { 'wanderer-tweaks-jumps': cached } });
  await q.tick(300);
  assert.ok(later.calls.length > 0 && later.calls.every((u) => u.includes('api.eve-scout.com') && u.includes('to=Thera')));
  q.close();
});

test('the chain part follows the map; failed lookups are not cached', async () => {
  const p = page();
  await p.tick(300);
  // Link GEKJ-9 straight to Home: 1 jump through the chain
  p.d.querySelector('.react-flow').insertAdjacentHTML('beforeend', link('31000001', GEKJ));
  await p.tick();
  assert.deepEqual(boxes(p, GEKJ), ['jita 20', 'amarr 29', 'thera 13']);
  p.close();

  const failing = page({ apis: fakeApis({ fail: true }) });
  await failing.tick(300);
  assert.equal(boxes(failing, ABAGAWA), null);
  assert.equal(failing.w.localStorage.getItem('wanderer-tweaks-jumps'), null);
  failing.close();
});

test('off, or without GM_xmlhttpRequest: no boxes and no requests', async () => {
  const apis = fakeApis();
  const off = page({ apis, settings: { hubJumps: false } });
  await off.tick(100);
  assert.equal(off.d.querySelectorAll('.wdt-hubs').length, 0);
  assert.deepEqual(apis.calls, []);
  off.close();
  const bare = load(MAP);
  await bare.tick(100);
  assert.equal(bare.d.querySelectorAll('.wdt-hubs').length, 0);
  bare.close();
});

test('safest routes: their own lookups and cache', async () => {
  const apis = fakeApis();
  const p = page({ apis, settings: { hubRoute: 'secure' } });
  await p.tick(300);
  assert.deepEqual(boxes(p, ABAGAWA), ['jita 11', 'amarr 21', 'thera 23'], 'each 3 longer in the fake');
  assert.ok(apis.calls.includes(`https://esi.evetech.net/latest/route/${ABAGAWA}/${JITA}/?flag=secure`));
  assert.ok(apis.calls.includes('https://api.eve-scout.com/v2/public/routes?from=Abagawa&to=Thera&preference=safer'));
  p.hover(p.d.querySelector(`.react-flow__node[data-id="${ABAGAWA}"] .wdt-hub-jita`));
  assert.equal(p.d.getElementById('wdt-tip').lastChild.textContent, 'Safest route');
  const cached = JSON.parse(p.w.localStorage.getItem('wanderer-tweaks-jumps'));
  assert.equal(cached[ABAGAWA].hubs['secure.jita'].jumps, 9);
  assert.equal(cached[ABAGAWA].hubs['shortest.jita'], undefined);
  p.close();
});
