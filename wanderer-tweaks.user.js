// ==UserScript==
// @name         Wanderer Tweaks
// @namespace    wanderer-tweaks
// @version      1.0
// @description  Quality-of-life additions for the Wanderer wormhole mapper: signature sort by temp name, text labels for unsplashed holes, auto-select Home, and a one-click tree layout.
// @homepageURL  https://github.com/fubbleskag/wanderer-tweaks
// @supportURL   https://github.com/fubbleskag/wanderer-tweaks/issues
// @downloadURL  https://raw.githubusercontent.com/fubbleskag/wanderer-tweaks/main/wanderer-tweaks.user.js
// @updateURL    https://raw.githubusercontent.com/fubbleskag/wanderer-tweaks/main/wanderer-tweaks.user.js
// @match        https://wanderer.ltd/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_info
// @grant        unsafeWindow
// @inject-into  page
// @sandbox      raw
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  // The real page window (needed for synthetic mouse events)
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const VERSION = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '1.0';

  // =====================================================================
  //  Settings (saved in the userscript manager's storage, else localStorage)
  // =====================================================================
  const DEFAULTS = {
    sigSort: true,
    unsplashed: true,
    selectHome: true,
    treeLayout: true,
    treeVariant: 'normal', // 'normal' | 'compact'
  };
  const STORE_KEY = 'wanderer-tweaks-settings';

  function loadSettings() {
    let saved = null;
    try {
      if (typeof GM_getValue === 'function') saved = GM_getValue(STORE_KEY, null);
    } catch (e) { /* fall through */ }
    if (!saved) {
      try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { /* ignore */ }
    }
    return { ...DEFAULTS, ...(saved || {}) };
  }

  function saveSettings() {
    try {
      if (typeof GM_setValue === 'function') return GM_setValue(STORE_KEY, settings);
    } catch (e) { /* fall through */ }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  const settings = loadSettings();

  // =====================================================================
  //  Shared helpers
  // =====================================================================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const lc = (t) => (t || '').trim().toLowerCase();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const HOME_INNER = '[class*="_eve-system-status-home_"]';

  function addStyle(css) {
    const el = document.createElement('style');
    el.textContent = css;
    document.head.appendChild(el);
    return el;
  }

  function fire(target, type, x, y, buttons) {
    target.dispatchEvent(
      new W.MouseEvent(type, {
        bubbles: true, cancelable: true, view: W,
        clientX: x, clientY: y, button: 0, buttons,
      })
    );
  }

  function clickNode(nodeEl) {
    const r = nodeEl.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    fire(nodeEl, 'mousedown', x, y, 1);
    fire(nodeEl, 'mouseup', x, y, 0);
    fire(nodeEl, 'click', x, y, 0);
  }

  // A DOM element's React fiber (only reachable when running in the page context)
  function fiberOf(el) {
    const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  const findHomeNode = () =>
    document.querySelector(`.react-flow__node:has(${HOME_INNER})`);

  // =====================================================================
  //  Feature 1: sort signatures by temp name (Info column)
  // =====================================================================
  const sigSort = (() => {
    const ACTIVE = 'wd-ss-active';
    const TABLE_SEL = '[data-window-id="system_signatures_window"] table.p-datatable-table';

    // We never move React's <tr> nodes. While the sort is active, every row becomes a
    // CSS grid using the column widths measured from the normal table, plus a CSS `order`.
    addStyle(`
      table.${ACTIVE} { display: block; width: 100%; }
      table.${ACTIVE} > thead,
      table.${ACTIVE} > tbody { display: flex; flex-direction: column; width: 100%; }
      table.${ACTIVE} > thead > tr,
      table.${ACTIVE} > tbody > tr {
        display: grid;
        grid-template-columns: var(--wd-ss-cols);
        align-items: center;
        width: 100%;
        margin: 0 !important;
      }
      table.${ACTIVE} > * > tr > th,
      table.${ACTIVE} > * > tr > td {
        min-width: 0 !important;
        max-width: none !important;
        width: auto !important;
        box-sizing: border-box;
      }
    `);

    function rowKey(tr, infoI, idI, grpI) {
      const cells = tr.children;
      const info = cells[infoI];
      const temp = text(info && info.querySelector('span[class~="text-[12px]"]'));
      const group = text(cells[grpI]);
      return {
        tr,
        temp,
        // 0 = has temp name, 1 = wormhole without one, 2 = everything else
        tier: temp ? 0 : group === 'Wormhole' ? 1 : 2,
        info: text(info),
        id: text(cells[idI]),
      };
    }

    function compare(a, b, dir) {
      if (a.tier !== b.tier) return a.tier - b.tier; // unnamed always at the bottom
      const r =
        (a.tier === 0 ? collator.compare(a.temp, b.temp) : 0) ||
        collator.compare(a.info, b.info) ||
        collator.compare(a.id, b.id);
      return r * dir;
    }

    function deactivate(table) {
      if (!table.classList.contains(ACTIVE)) return;
      table.classList.remove(ACTIVE);
      table.style.removeProperty('--wd-ss-cols');
      table.querySelectorAll(':scope > tbody > tr').forEach((r) => r.style.removeProperty('order'));
    }

    function processTable(table) {
      const ths = [...table.querySelectorAll(':scope > thead > tr > th')];
      const titles = ths.map((th) => text(th.querySelector('.p-column-title')));
      const infoI = titles.indexOf('Info');
      const rows = [...table.querySelectorAll(':scope > tbody > tr')];
      if (infoI < 0) return deactivate(table);

      const sort = ths[infoI].getAttribute('aria-sort');
      if ((sort !== 'ascending' && sort !== 'descending') || rows.length < 2) {
        return deactivate(table);
      }

      if (!table.classList.contains(ACTIVE)) {
        const cols = ths
          .map((th, i) => (i === infoI ? 'minmax(0, 1fr)' : `${th.getBoundingClientRect().width}px`))
          .join(' ');
        table.style.setProperty('--wd-ss-cols', cols);
        table.classList.add(ACTIVE);
      }

      const dir = sort === 'ascending' ? 1 : -1;
      const idI = titles.indexOf('Id');
      const grpI = titles.indexOf('Group');
      rows
        .map((tr) => rowKey(tr, infoI, idI, grpI))
        .sort((a, b) => compare(a, b, dir))
        .forEach((k, i) => {
          if (k.tr.style.order !== String(i)) k.tr.style.order = String(i);
        });
    }

    return {
      tick: () => document.querySelectorAll(TABLE_SEL).forEach(processTable),
      stop: () => document.querySelectorAll(TABLE_SEL).forEach(deactivate),
    };
  })();

  // =====================================================================
  //  Feature 2: unsplashed wormholes as text labels
  // =====================================================================
  const unsplashed = (() => {
    const SEL = '[class*="_Unsplashed_"]';
    const WRAP_AT = 6; // boxes per row (Wanderer's own pills wrap at 4)
    // Class from the fill's CSS variable (var(--eve-wh-type-color-<class>)): [box label, tooltip name].
    // Classes not listed (c1–c6, c13) use the upper-cased class name for both.
    const CLASSES = {
      high: ['H', 'High-sec'], low: ['L', 'Low-sec'], null: ['N', 'Null-sec'],
      thera: ['T', 'Thera'], pochven: ['P', 'Pochven'], drifter: ['D', 'Drifter'], zarzakh: ['Z', 'Zarzakh'],
    };
    // Wanderer draws status markers as extra rects: mass on the left (x=0), time in the centre (x=4).
    // Source: Wanderer's UnsplashedSignatureColumn.tsx
    const MARKERS = {
      '#a153ac': ['time', 'end of life'],
      '#d8b4fe': ['time', 'under 4h left'],
      '#ffd700': ['mass', 'half mass'],
      '#af0000': ['mass', 'verge of collapse'],
    };
    // Status codes in a signature's custom_info (Wanderer's MassState / TimeStatus enums):
    // [text, colour]. Colours follow Wanderer's Signatures window.
    const MASS_STATUS = {
      1: ['Half mass', '#fdba74'],
      2: ['Verge of collapse', '#f87171'],
    };
    const TIME_STATUS = {
      1: ['End of life (under 1h)', '#f87171'],
      2: ['Under 4h left', '#e879f9'],
      3: ['Under 4.5h left', '#a5b4fc'],
      4: ['16h lifetime', '#a3a3a3'],
      5: ['24h lifetime', '#a3a3a3'],
      6: ['48h lifetime', '#a3a3a3'],
    };
    const CSS = `
      ${SEL} > svg { display: none !important; }
      .wd-uns {
        display: grid; grid-template-columns: repeat(var(--wd-cols, ${WRAP_AT}), max-content);
        gap: 3px 2px; position: relative; top: 2px;
      }
      [class*="_Unsplashed--right"] > .wd-uns { justify-content: end; }
      .wd-uns-item {
        position: relative; min-width: 16px; height: 12px; padding: 0 2px;
        border-radius: 2px; box-sizing: border-box;
        font-family: inherit; font-size: 9px; font-weight: 700; line-height: 12px;
        text-align: center; color: #111; cursor: default;
      }
      .wd-uns-item[data-mass]::before,
      .wd-uns-item[data-time]::after {
        content: ''; position: absolute; top: -2px;
        width: 5px; height: 5px; border-radius: 50%; box-shadow: 0 0 0 1px #111;
      }
      .wd-uns-item[data-mass]::before { left: -2px; background: var(--wd-mass); }
      .wd-uns-item[data-time]::after { right: -2px; background: var(--wd-time); }

      /* Tooltip, styled like Wanderer's own unsplashed-signature tooltip */
      #wdt-tip {
        position: fixed; z-index: 9999; pointer-events: none;
        transform: translate(-50%, -100%);
        display: flex; flex-direction: column; gap: 2px;
        padding: 4px 8px; border-radius: 6px;
        background: var(--surface-card, #1e1e2e); border: 1px solid var(--surface-border, #333);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
        color: #d4d4d4; font-size: 12px; line-height: 1.4; white-space: nowrap;
      }
      #wdt-tip.wdt-below { transform: translate(-50%, 0); }
      #wdt-tip .wdt-tip-id { color: #f8fafc; font-weight: 700; }
      #wdt-tip .wdt-tip-row { display: flex; align-items: center; gap: 6px; }
      #wdt-tip .wdt-tip-cls { font-weight: 700; }
      #wdt-tip .wdt-tip-dim { color: #a3a3a3; }
      #wdt-tip i { font-size: 11px; }
      #wdt-tip .wdt-tip-desc { color: #a3a3a3; max-width: 260px; white-space: normal; }
    `;
    let styleEl = null;
    let tip = null;      // the tooltip element, while shown
    let tipItem = null;  // the box it belongs to

    // [label, tooltip name]. A hard-coded fill (Wanderer's default, #833ca4) means the
    // destination class isn't known: no type set, or a multi-destination type like K162.
    function classFor(fill) {
      const m = /--eve-wh-type-color-([\w-]+)/.exec(fill || '');
      if (!m) return ['?', 'Class unknown'];
      const t = m[1].toLowerCase();
      return CLASSES[t] || [t.toUpperCase(), t.toUpperCase()];
    }

    // { kind: 'mass' | 'time', text } for a marker rect; unknown colours go by position
    function markerFor(rect) {
      const fill = (rect.getAttribute('fill') || '').toLowerCase();
      if (MARKERS[fill]) return { fill, kind: MARKERS[fill][0], text: MARKERS[fill][1] };
      const kind = rect.getAttribute('x') === '0' ? 'mass' : 'time';
      return { fill, kind, text: `unknown ${kind} status` };
    }

    function render(div) {
      const svg = div.querySelector(':scope > svg');
      let box = div.querySelector(':scope > .wd-uns');
      if (!svg) {
        if (box) box.remove();
        delete div.dataset.wdUnsSig;
        return;
      }
      const sig = svg.innerHTML;
      if (box && div.dataset.wdUnsSig === sig) return;
      div.dataset.wdUnsSig = sig;

      if (!box) {
        box = document.createElement('div');
        box.className = 'wd-uns';
        div.appendChild(box);
      }
      box.textContent = '';
      [...svg.querySelectorAll(':scope > g')].forEach((g, i) => {
        const rects = g.querySelectorAll('rect');
        if (!rects.length) return;
        const fill = rects[0].getAttribute('fill');
        const [label, name] = classFor(fill);
        const item = document.createElement('span');
        item.className = 'wd-uns-item';
        item.textContent = label;
        item.style.background = fill;
        item.dataset.i = i;          // pill i = signature i in Wanderer's component
        item.dataset.name = name;
        const markers = [...rects].slice(1).map(markerFor);
        for (const mk of markers) {
          item.dataset[mk.kind] = mk.fill;
          item.dataset[`${mk.kind}Text`] = mk.text;
          item.style.setProperty(`--wd-${mk.kind}`, mk.fill);
        }
        box.appendChild(item);
      });
      box.style.setProperty('--wd-cols', Math.max(1, Math.min(box.children.length, WRAP_AT)));
      if (tipItem && !tipItem.isConnected) hideTip();
    }

    // ---- tooltip ----

    // The signature behind a box, from the props of Wanderer's unsplashed component
    function signatureOf(item) {
      const svg = item.closest(SEL)?.querySelector(':scope > svg');
      for (let f = fiberOf(svg); f; f = f.return) {
        const p = f.memoizedProps;
        if (p && Array.isArray(p.signatures) && typeof f.type !== 'string') {
          return p.signatures[Number(item.dataset.i)] || null;
        }
      }
      return null;
    }

    function parseInfo(str) {
      try { return str ? JSON.parse(str) : {}; } catch (e) { return {}; }
    }

    function span(cls, txt, color) {
      const s = document.createElement('span');
      if (cls) s.className = cls;
      s.textContent = txt;
      if (color) s.style.color = color;
      return s;
    }

    function statusRow(icon, txt, color) {
      const row = document.createElement('div');
      row.className = 'wdt-tip-row';
      const i = document.createElement('i');
      i.className = `pi ${icon}`;
      i.style.color = color;
      row.append(i, span('', txt, color));
      return row;
    }

    function buildTip(item) {
      const el = document.createElement('div');
      el.id = 'wdt-tip';
      const sig = signatureOf(item);
      const fill = item.style.background;

      if (sig && sig.eve_id) el.appendChild(span('wdt-tip-id', sig.eve_id));

      // Temp name, class, wormhole type
      const row = document.createElement('div');
      row.className = 'wdt-tip-row';
      if (sig && sig.temporary_name) row.appendChild(span('', sig.temporary_name));
      row.appendChild(span('wdt-tip-cls', item.dataset.name, fill));
      if (sig && sig.type) row.appendChild(span('wdt-tip-dim', sig.type));
      el.appendChild(row);

      // Status: from the signature's data when we have it, else from the pill's markers
      if (sig) {
        const info = parseInfo(sig.custom_info);
        const mass = MASS_STATUS[info.mass_status];
        const time = TIME_STATUS[info.time_status];
        if (mass) el.appendChild(statusRow('pi-exclamation-triangle', ...mass));
        if (time) el.appendChild(statusRow('pi-clock', ...time));
        if (info.isCrit) el.appendChild(statusRow('pi-clock', 'Marked as crit', '#e879f9'));
        if (sig.description) el.appendChild(span('wdt-tip-desc', sig.description));
      } else {
        const up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
        if (item.dataset.massText) el.appendChild(statusRow('pi-exclamation-triangle', up(item.dataset.massText), item.dataset.mass));
        if (item.dataset.timeText) el.appendChild(statusRow('pi-clock', up(item.dataset.timeText), item.dataset.time));
      }
      return el;
    }

    function showTip(item) {
      if (tipItem === item) return;
      hideTip();
      tip = buildTip(item);
      tipItem = item;
      document.body.appendChild(tip);
      const r = item.getBoundingClientRect();
      tip.style.left = `${r.left + r.width / 2}px`;
      tip.style.top = `${r.top - 4}px`;
      if (tip.getBoundingClientRect().top < 0) {  // no room above: show below
        tip.classList.add('wdt-below');
        tip.style.top = `${r.bottom + 4}px`;
      }
    }

    function hideTip() {
      if (tip) tip.remove();
      tip = tipItem = null;
    }

    const itemOf = (node) => (node && node.closest ? node.closest('.wd-uns-item') : null);
    function onOver(e) {
      const item = itemOf(e.target);
      if (item) showTip(item);
    }
    function onOut(e) {
      if (tipItem && itemOf(e.target) === tipItem && itemOf(e.relatedTarget) !== tipItem) hideTip();
    }
    // Panning or zooming the map moves the box away from the tooltip
    const LISTENERS = [['mouseover', onOver], ['mouseout', onOut], ['mousedown', hideTip], ['wheel', hideTip]];

    return {
      tick() {
        if (!styleEl) {
          styleEl = addStyle(CSS);
          LISTENERS.forEach(([t, fn]) => document.addEventListener(t, fn, true));
        }
        document.querySelectorAll(SEL).forEach(render);
      },
      stop() {
        hideTip();
        LISTENERS.forEach(([t, fn]) => document.removeEventListener(t, fn, true));
        if (styleEl) { styleEl.remove(); styleEl = null; }
        document.querySelectorAll('.wd-uns').forEach((b) => b.remove());
        document.querySelectorAll(SEL).forEach((d) => delete d.dataset.wdUnsSig);
      },
    };
  })();

  // =====================================================================
  //  Feature 3: select the Home system when a map loads
  // =====================================================================
  const selectHome = (() => {
    const GIVE_UP_MS = 30000;
    const SETTLE_MS = 600;
    let lastPath = null;
    let cancel = null;

    function selectNode(node) {
      if (node.classList.contains('selected')) return;
      const r = node.getBoundingClientRect();
      const opts = {
        bubbles: true, cancelable: true, view: W, button: 0,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
      };
      node.dispatchEvent(new W.PointerEvent('pointerdown', opts));
      node.dispatchEvent(new W.MouseEvent('mousedown', opts));
      node.dispatchEvent(new W.PointerEvent('pointerup', opts));
      node.dispatchEvent(new W.MouseEvent('mouseup', opts));
      node.dispatchEvent(new W.MouseEvent('click', opts));
      // Fallback: React Flow nodes can also be selected with Enter while focused
      setTimeout(() => {
        if (node.classList.contains('selected') || !node.isConnected) return;
        node.focus();
        node.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      }, 300);
    }

    function waitForHome() {
      if (cancel) cancel();
      const started = Date.now();
      let timer = null;
      const obs = new MutationObserver(check);
      cancel = () => { obs.disconnect(); clearTimeout(timer); cancel = null; };
      obs.observe(document.body, { childList: true, subtree: true });
      check();

      function check() {
        if (Date.now() - started > GIVE_UP_MS) return cancel && cancel();
        if (timer || !findHomeNode()) return;
        timer = setTimeout(() => {
          const node = findHomeNode();
          if (cancel) cancel();
          if (node) selectNode(node);
        }, SETTLE_MS);
      }
    }

    // Runs on first load and when you switch maps without a full page reload
    setInterval(() => {
      if (location.pathname === lastPath) return;
      lastPath = location.pathname;
      if (settings.selectHome) waitForHome();
    }, 1000);

    return {
      stop: () => cancel && cancel(),
    };
  })();

  // =====================================================================
  //  Feature 4: tree layout
  // =====================================================================
  const tree = (() => {
    // Units are map units; a system card is ~130 wide and ~34 tall. Keep to multiples of 15.
    const LAYOUTS = {
      normal:  { name: 'Normal',  align: 'center', levelStep: 180, siblingStep: 75 },
      compact: { name: 'Compact', align: 'center', levelStep: 180, siblingStep: 60 },
    };
    const GRID = 15;           // Wanderer snaps positions to a 15-unit grid
    const MOVE_DELAY_MS = 120; // pause between moves, so the server keeps up
    const LEFT_OF_HOME = ['null']; // direct neighbours of Home of these classes go on its left

    const snap = (v) => Math.round(v / GRID) * GRID;
    let running = false;

    // ---- reading the map ----
    function readPos(nodeEl) {
      const m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(nodeEl.style.transform || '');
      return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : null;
    }

    function nodeEls() {
      const map = new Map();
      document.querySelectorAll('.react-flow__node[data-id]').forEach((el) => map.set(el.dataset.id, el));
      return map;
    }

    function edges() {
      const list = [];
      document.querySelectorAll('.react-flow__edge').forEach((el) => {
        const m =
          /Edge from (\S+) to (\S+)/.exec(el.getAttribute('aria-label') || '') ||
          /rf__edge-([^_]+)_(.+)$/.exec(el.dataset.testid || '');
        if (m) list.push([m[1], m[2]]);
      });
      return list;
    }

    // React Flow only puts "nopan" on nodes it lets you drag; locked systems lack it
    const isDraggable = (el) => el.classList.contains('nopan');

    // 'null' / 'low' / 'high' for k-space (from the security number), else the class label (c4, t …)
    function nodeClass(el) {
      const t = lc((el.querySelector('[class*="_classTitle_"]') || {}).textContent);
      if (/^-?\d/.test(t)) {
        const sec = parseFloat(t);
        return sec <= 0 ? 'null' : sec < 0.5 ? 'low' : 'high';
      }
      return t;
    }

    // ---- React internals: the map's own handlers and node data ----
    function flowProps() {
      for (let f = fiberOf(document.querySelector('.react-flow')); f; f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof f.type !== 'string' &&
            (typeof p.onNodeDragStop === 'function' || typeof p.onNodesChange === 'function')) {
          return p;
        }
      }
      return null;
    }

    function nodeObject(id, props) {
      if (props && Array.isArray(props.nodes)) {
        const n = props.nodes.find((x) => x.id === id);
        if (n) return n;
      }
      const el = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      for (let f = fiberOf(el); f; f = f.return) {
        const p = f.memoizedProps;
        if (p && p.id === id && 'data' in p && typeof f.type !== 'string') {
          return { id, type: p.type, data: p.data, position: readPos(el) };
        }
      }
      return { id, position: readPos(el) };
    }

    // Temp name from Wanderer's system data (data.temporary_name, confirmed); if the data
    // can't be reached, falls back to an all-digits card name
    function tempNameOf(id, props) {
      const t = (nodeObject(id, props).data || {}).temporary_name;
      if (typeof t === 'string') return t.trim();
      const el = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      const name = text(el && el.querySelector('[class*="_classSystemName_"]'));
      return /^\d+$/.test(name) ? name : '';
    }

    // ---- layout ----
    function computeLayout(layout, props) {
      const els = nodeEls();
      const homeEl = [...els.values()].find((el) => el.querySelector(HOME_INNER));
      if (!homeEl) throw new Error('No system with the Home status found on this map.');
      const homeId = homeEl.dataset.id;
      const homePos = readPos(homeEl);

      const adj = new Map();
      for (const [a, b] of edges()) {
        if (!els.has(a) || !els.has(b)) continue;
        if (!adj.has(a)) adj.set(a, []);
        if (!adj.has(b)) adj.set(b, []);
        adj.get(a).push(b);
        adj.get(b).push(a);
      }

      // Breadth-first from Home so each system hangs off its closest link to Home
      const children = new Map([[homeId, []]]);
      const seen = new Set([homeId]);
      const queue = [homeId];
      while (queue.length) {
        const id = queue.shift();
        for (const n of adj.get(id) || []) {
          if (seen.has(n)) continue;
          seen.add(n);
          children.get(id).push(n);
          children.set(n, []);
          queue.push(n);
        }
      }

      // Siblings: temp names first (1, 2, 11 …), then the rest in current top-to-bottom order
      const cur = new Map([...els].map(([id, el]) => [id, readPos(el)]));
      const temp = new Map([...els.keys()].map((id) => [id, tempNameOf(id, props)]));
      for (const kids of children.values()) {
        kids.sort((a, b) => {
          const ta = temp.get(a), tb = temp.get(b);
          if (ta && tb) {
            const c = collator.compare(ta, tb);
            if (c) return c;
          } else if (ta || tb) {
            return ta ? -1 : 1;
          }
          return cur.get(a).y - cur.get(b).y || cur.get(a).x - cur.get(b).x;
        });
      }

      // Chosen neighbours of Home (e.g. null-sec exits) go on the left
      const leftIds = children.get(homeId).filter((id) => LEFT_OF_HOME.includes(nodeClass(els.get(id))));
      children.set(homeId, children.get(homeId).filter((id) => !leftIds.includes(id)));

      const rows = new Map();
      const depth = new Map();
      let nextRow = 0;
      function place(id, d) {
        depth.set(id, d);
        const kids = children.get(id);
        if (!kids.length) return rows.set(id, nextRow++);
        kids.forEach((k) => place(k, d + 1));
        const first = rows.get(kids[0]);
        const last = rows.get(kids[kids.length - 1]);
        rows.set(id, layout.align === 'center' ? (first + last) / 2 : first);
      }

      // Right-hand tree, anchored on Home's current spot (Home is usually locked)
      place(homeId, 0);
      const homeRow = rows.get(homeId);
      const targets = new Map();
      for (const id of rows.keys()) {
        const level = depth.get(id) * layout.levelStep;
        const across = (rows.get(id) - homeRow) * layout.siblingStep;
        targets.set(id, { x: snap(homePos.x + level), y: snap(homePos.y + across) });
      }

      // Left-hand side: same shape, mirrored, centred on Home's row
      if (leftIds.length) {
        rows.clear();
        depth.clear();
        nextRow = 0;
        leftIds.forEach((id) => place(id, 1));
        const mid = (rows.get(leftIds[0]) + rows.get(leftIds[leftIds.length - 1])) / 2;
        for (const id of rows.keys()) {
          const level = depth.get(id) * layout.levelStep;
          const across = (rows.get(id) - mid) * layout.siblingStep;
          targets.set(id, { x: snap(homePos.x - level), y: snap(homePos.y + across) });
        }
      }

      const orphans = [...els.keys()].filter((id) => !seen.has(id)).length;
      return { els, homeId, targets, cur, orphans };
    }

    // ---- moving: call the map's own handlers so Wanderer saves each move like a manual drag ----
    async function moveNode(id, t) {
      const props = flowProps();
      const base = nodeObject(id, props);
      const pos = { x: t.x, y: t.y };
      const node = { ...base, position: { ...pos }, positionAbsolute: { ...pos }, dragging: false };
      if (props.onNodesChange) {
        props.onNodesChange([{ id, type: 'position', position: { ...pos }, positionAbsolute: { ...pos }, dragging: false }]);
      }
      if (props.onNodeDragStop) {
        props.onNodeDragStop(new W.MouseEvent('mouseup'), node, [node]);
      }
      await sleep(MOVE_DELAY_MS);
      const el = nodeEls().get(id);
      const now = el && readPos(el);
      return !!now && Math.abs(now.x - t.x) < 1 && Math.abs(now.y - t.y) < 1;
    }

    async function applyPositions(targets, els) {
      let moved = 0, locked = 0, failed = 0;
      for (const [id, t] of targets) {
        const el = els.get(id);
        if (!el || !el.isConnected) continue;
        const p = readPos(el);
        if (p && p.x === t.x && p.y === t.y) continue;
        if (!isDraggable(el)) { locked++; continue; }
        (await moveNode(id, t)) ? moved++ : failed++;
        // If the very first move doesn't stick, stop rather than half-wreck the map
        if (moved === 0 && failed === 1) break;
      }
      return { moved, locked, failed };
    }

    async function redraw(onBusy) {
      if (running) return;
      const layout = LAYOUTS[settings.treeVariant] || LAYOUTS.normal;
      const props = flowProps();
      if (!props) return alert("Couldn't reach the map's internals, so nothing was moved.");

      let plan;
      try { plan = computeLayout(layout, props); } catch (e) { return alert(e.message); }
      const anyToMove = [...plan.targets].some(([id, t]) => {
        const p = plan.cur.get(id);
        return !p || p.x !== t.x || p.y !== t.y;
      });
      if (!anyToMove) return;

      running = true;
      onBusy(true);
      try {
        const res = await applyPositions(plan.targets, plan.els);
        const homeEl = nodeEls().get(plan.homeId);
        if (homeEl) clickNode(homeEl);
        const notes = [];
        if (res.locked) notes.push(`${res.locked} locked system(s) were left where they are.`);
        if (plan.orphans) notes.push(`${plan.orphans} system(s) not connected to Home were left alone.`);
        if (res.failed) {
          notes.push(`${res.failed} system(s) didn't move.`);
          alert("The map didn't accept the move, so I stopped. Check the browser console for [Wanderer Tweaks] details.");
        }
        if (notes.length) console.info('[Wanderer Tweaks]', notes.join(' '));
      } finally {
        running = false;
        onBusy(false);
      }
    }

    return { redraw, isRunning: () => running, LAYOUTS };
  })();

  // =====================================================================
  //  Toolbar button, menu and settings panel
  // =====================================================================
  const ui = (() => {
    const BTN_ID = 'wdt-btn';
    const BTN_CLASS = 'btn bg-transparent text-gray-400 hover:text-white border-transparent hover:bg-transparent';
    // Wanderer shows either a top menu bar or (the default) a vertical bar docked on the right
    const MODES = {
      top:   { btnClass: `${BTN_CLASS} px-2`, icon: 'pi pi-sitemap text-lg', spin: 'pi pi-spin pi-spinner text-lg' },
      right: { btnClass: `${BTN_CLASS} py-2 h-auto min-h-auto`, icon: 'pi pi-sitemap', spin: 'pi pi-spin pi-spinner' },
    };

    addStyle(`
      #wdt-menu {
        position: fixed; z-index: 10000; min-width: 170px; padding: 4px;
        display: flex; flex-direction: column;
        background: rgba(23, 23, 23, 0.97); color: #e5e7eb;
        border: 1px solid rgba(107, 114, 128, 0.4); border-radius: 4px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5); font-size: 13px;
      }
      #wdt-menu button {
        display: flex; align-items: center; gap: 8px;
        text-align: left; padding: 6px 10px; border-radius: 3px;
        background: transparent; color: inherit; border: 0; cursor: pointer;
      }
      #wdt-menu button:hover { background: rgba(192, 132, 252, 0.2); }
      #wdt-menu .wdt-sub { margin-left: auto; color: #9ca3af; font-size: 11px; }

      #wdt-overlay {
        position: fixed; inset: 0; z-index: 10001;
        background: rgba(0, 0, 0, 0.55);
        display: flex; align-items: center; justify-content: center;
      }
      #wdt-panel {
        width: 460px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow: auto;
        background: #1c1c1c; color: #e5e7eb; border-radius: 6px;
        border: 1px solid rgba(107, 114, 128, 0.35);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6); font-size: 13px;
      }
      #wdt-panel header {
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 16px 10px; font-size: 16px; font-weight: 600;
      }
      #wdt-panel header button {
        background: none; border: 0; color: #9ca3af; font-size: 18px; cursor: pointer; line-height: 1;
      }
      #wdt-panel header button:hover { color: #fff; }
      #wdt-panel .wdt-info {
        padding: 0 16px 12px; color: #9ca3af; line-height: 1.45;
        border-bottom: 1px dotted rgba(107, 114, 128, 0.5);
      }
      #wdt-panel .wdt-info b { color: #d1d5db; font-weight: 600; }
      #wdt-panel section { padding: 12px 16px; border-bottom: 1px dotted rgba(107, 114, 128, 0.5); }
      #wdt-panel section:last-child { border-bottom: 0; }
      #wdt-panel .wdt-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      #wdt-panel .wdt-title { font-weight: 600; color: #e5e7eb; }
      #wdt-panel .wdt-desc { margin-top: 3px; color: #9ca3af; line-height: 1.4; }
      #wdt-panel input[type="checkbox"] { width: 16px; height: 16px; accent-color: #60a5fa; cursor: pointer; flex: none; }
      #wdt-panel .wdt-radios { display: flex; gap: 16px; margin-top: 8px; }
      #wdt-panel .wdt-radios label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
      #wdt-panel .wdt-radios input { accent-color: #60a5fa; cursor: pointer; }
      #wdt-panel .wdt-radios.wdt-off { opacity: 0.4; pointer-events: none; }
    `);

    // ---- toolbar button ----
    function setBusy(busy) {
      const btn = document.getElementById(BTN_ID);
      if (!btn) return;
      const mode = MODES[btn.dataset.mode] || MODES.top;
      btn.disabled = busy;
      btn.querySelector('i').className = busy ? mode.spin : mode.icon;
    }

    const visible = (el) => !!el && el.getClientRects().length > 0;

    // Where the button belongs right now: { mode, parent, before }
    function findSlot() {
      // Right bar. It has no usable class, so find it from its "Switch to menu" icon, which
      // only the right bar uses.
      const ancestorWith = (el, sel) => {
        while (el && el !== document.body && !el.querySelector(sel)) el = el.parentElement;
        return el && el !== document.body ? el : null;
      };
      const minimize = document.querySelector('.pi-window-minimize');
      const bar = minimize && ancestorWith(minimize, '.pi-search');
      if (bar && visible(bar)) {
        // Preferred: in the top group, just below the search button. Wanderer only shows
        // that group to users who can track characters.
        // The search button's outermost wrapper inside the column of buttons
        let item = bar.querySelector('.pi-search').closest('button');
        while (item && item.parentElement && !item.parentElement.querySelector('.pi-hashtag')) item = item.parentElement;
        if (item && item.parentElement && bar.contains(item.parentElement)) {
          return { mode: 'right', parent: item.parentElement, before: item.nextSibling };
        }
      }
      // Fallback: top of the bottom group, just above "Map user settings" (the cog)
      const group = minimize && ancestorWith(minimize, '.pi-cog');
      if (group && visible(group)) return { mode: 'right', parent: group, before: group.firstChild };
      // Top menu: just left of the search button
      const search = document.querySelector('nav .pi-search');
      const sb = search && search.closest('button');
      if (visible(sb)) return { mode: 'top', parent: sb.parentNode, before: sb };
      return null;
    }

    // Runs on every DOM change: adds the button, or moves it when the user switches
    // between the top menu and the right bar
    function ensureButton() {
      const slot = findSlot();
      if (!slot) return;
      let btn = document.getElementById(BTN_ID);
      if (btn && btn.dataset.mode === slot.mode && btn.parentNode === slot.parent) return;
      if (slot.before === btn) slot.before = btn.nextSibling;
      if (!btn) {
        btn = document.createElement('button');
        btn.id = BTN_ID;
        btn.type = 'button';
        btn.title = 'Wanderer Tweaks';
        btn.innerHTML = '<i></i>';
        btn.addEventListener('click', () => toggleMenu(btn));
      }
      closeMenu();
      btn.dataset.mode = slot.mode;
      btn.className = MODES[slot.mode].btnClass;
      slot.parent.insertBefore(btn, slot.before);
      setBusy(tree.isRunning());
    }

    // ---- menu ----
    function closeMenu() {
      const m = document.getElementById('wdt-menu');
      if (m) m.remove();
      document.removeEventListener('mousedown', outsideClick, true);
    }

    function outsideClick(e) {
      if (!e.target.closest(`#wdt-menu, #${BTN_ID}`)) closeMenu();
    }

    function menuItem(icon, label, sub, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<i class="${icon}"></i><span></span>${sub ? '<span class="wdt-sub"></span>' : ''}`;
      b.children[1].textContent = label;
      if (sub) b.children[2].textContent = sub;
      b.addEventListener('click', () => { closeMenu(); onClick(); });
      return b;
    }

    function toggleMenu(btn) {
      if (document.getElementById('wdt-menu')) return closeMenu();
      if (tree.isRunning()) return;
      const menu = document.createElement('div');
      menu.id = 'wdt-menu';
      const r = btn.getBoundingClientRect();
      if (btn.dataset.mode === 'right') {
        // Open to the left of the button: downwards from its top edge in the upper half
        // of the screen, upwards from its bottom edge in the lower half
        menu.style.right = `${window.innerWidth - r.left + 4}px`;
        if (r.top < window.innerHeight / 2) menu.style.top = `${r.top}px`;
        else menu.style.bottom = `${window.innerHeight - r.bottom}px`;
      } else {
        // Open below the button, right edges aligned
        menu.style.top = `${r.bottom + 4}px`;
        menu.style.right = `${window.innerWidth - r.right}px`;
      }
      if (settings.treeLayout) {
        const variant = (tree.LAYOUTS[settings.treeVariant] || tree.LAYOUTS.normal).name;
        menu.appendChild(menuItem('pi pi-sitemap', 'Redraw map', variant, () => tree.redraw(setBusy)));
      }
      menu.appendChild(menuItem('pi pi-cog', 'Settings', '', openSettings));
      document.body.appendChild(menu);
      document.addEventListener('mousedown', outsideClick, true);
    }

    // ---- settings panel ----
    const FEATURES = [
      {
        key: 'sigSort',
        title: 'Sort signatures by temp name',
        desc: 'When the Signatures "Info" column is sorted, rows are ordered by temp name (1, 2, 11 …). Unnamed holes and other sites follow.',
      },
      {
        key: 'unsplashed',
        title: 'Unsplashed holes as text',
        desc: 'Shows scanned-but-unjumped wormholes under each system as labelled boxes (C4, H, N …) instead of coloured pills.',
      },
      {
        key: 'selectHome',
        title: 'Select Home on load',
        desc: 'Selects the system with the Home status when a map first loads. Takes effect on the next page load.',
      },
      {
        key: 'treeLayout',
        title: 'Tree layout',
        desc: 'Adds "Redraw map" to this menu: arranges the chain as a left-to-right tree from Home, siblings ordered by temp name, null-sec exits on the left.',
        extra: 'variant',
      },
    ];

    function closeSettings() {
      const o = document.getElementById('wdt-overlay');
      if (o) o.remove();
      document.removeEventListener('keydown', escClose, true);
    }

    function escClose(e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeSettings(); }
    }

    function el(tag, props, children) {
      const n = document.createElement(tag);
      Object.assign(n, props || {});
      (children || []).forEach((c) => n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
      return n;
    }

    function openSettings() {
      closeSettings();
      const overlay = el('div', { id: 'wdt-overlay' });
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeSettings(); });

      const panel = el('div', { id: 'wdt-panel' });
      const close = el('button', { type: 'button', title: 'Close', textContent: '✕' });
      close.addEventListener('click', closeSettings);
      panel.appendChild(el('header', {}, [el('span', { textContent: 'Wanderer Tweaks' }), close]));

      const info = el('div', { className: 'wdt-info' });
      info.innerHTML =
        `<b>Version ${VERSION}</b><br>` +
        'Small quality-of-life additions for the Wanderer map. Each feature can be switched ' +
        'on or off below; changes apply straight away and are saved by your userscript ' +
        'manager, so they carry across page loads.';
      panel.appendChild(info);

      for (const f of FEATURES) {
        const cb = el('input', { type: 'checkbox', checked: !!settings[f.key] });
        const section = el('section', {}, [
          el('label', { className: 'wdt-row' }, [el('span', { className: 'wdt-title', textContent: f.title }), cb]),
          el('div', { className: 'wdt-desc', textContent: f.desc }),
        ]);

        let radios = null;
        if (f.extra === 'variant') {
          radios = el('div', { className: 'wdt-radios' });
          for (const [key, layout] of Object.entries(tree.LAYOUTS)) {
            const r = el('input', { type: 'radio', name: 'wdt-variant', value: key, checked: settings.treeVariant === key });
            r.addEventListener('change', () => {
              if (!r.checked) return;
              settings.treeVariant = key;
              saveSettings();
            });
            const hint = `${layout.siblingStep} row spacing`;
            radios.appendChild(el('label', { title: hint }, [r, layout.name]));
          }
          radios.classList.toggle('wdt-off', !settings[f.key]);
          section.appendChild(radios);
        }

        cb.addEventListener('change', () => {
          setFeature(f.key, cb.checked);
          if (radios) radios.classList.toggle('wdt-off', !cb.checked);
        });
        panel.appendChild(section);
      }

      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      document.addEventListener('keydown', escClose, true);
    }

    return { ensureButton, closeMenu };
  })();

  // =====================================================================
  //  Wiring
  // =====================================================================
  function setFeature(key, on) {
    settings[key] = on;
    saveSettings();
    if (!on) {
      if (key === 'sigSort') sigSort.stop();
      if (key === 'unsplashed') unsplashed.stop();
      if (key === 'selectHome') selectHome.stop();
    }
    schedule();
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ui.ensureButton();
      if (settings.sigSort) sigSort.tick();
      if (settings.unsplashed) unsplashed.tick();
    });
  }

  // Our own changes (style, classes, data-*) aren't in the attribute filter, so this can't loop.
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-sort', 'fill'],
  });
  schedule();
})();
