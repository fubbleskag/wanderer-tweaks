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
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      esi.evetech.net
// @connect      api.eve-scout.com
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
    sigTooltip: true,
    unsplashed: true,
    selectHome: true,
    autoCenter: true,
    leaderWidget: true,
    treeVariant: 'normal', // 'loose' | 'normal' | 'compact'
    // Which kinds of system linked directly to Home go on its left in the tree
    treeLeftNull: true,
    treeLeftHigh: false,
    treeLeftLow: false,
    boldSelected: true,
    edgeStyle: true,
    secHighlight: true,
    hubJumps: true,
    // Which hubs it shows
    hubJita: true,
    hubAmarr: true,
    hubThera: true,
    hubTurnur: false,
    hubRoute: 'shortest', // 'shortest' | 'secure'
  };
  const STORE_KEY = 'wanderer-tweaks-settings';

  // Stored values: in the userscript manager's storage, else localStorage
  function storeGet(key) {
    let saved = null;
    try {
      if (typeof GM_getValue === 'function') saved = GM_getValue(key, null);
    } catch (e) { /* fall through */ }
    if (!saved) {
      try { saved = JSON.parse(localStorage.getItem(key)); } catch (e) { /* ignore */ }
    }
    return saved;
  }

  function storeSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') return GM_setValue(key, value);
    } catch (e) { /* fall through */ }
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  const settings = { ...DEFAULTS, ...(storeGet(STORE_KEY) || {}) };
  const saveSettings = () => storeSet(STORE_KEY, settings);

  // =====================================================================
  //  Shared helpers
  // =====================================================================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  // A map node's position, from React Flow's inline transform. The browser drops a zero
  // second value when it writes the style back: translate(1755px, 0px) reads as
  // translate(1755px), so y is optional.
  function parseTranslate(css) {
    const m = /translate\(\s*(-?[\d.]+)px\s*(?:,\s*(-?[\d.]+)px\s*)?\)/.exec(css || '');
    return m ? { x: parseFloat(m[1]), y: m[2] === undefined ? 0 : parseFloat(m[2]) } : null;
  }
  const translateOf = (el) => parseTranslate(el && el.style.transform);
  const lc = (t) => (t || '').trim().toLowerCase();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const HOME_INNER = '[class*="_eve-system-status-home_"]';

  function addStyle(css) {
    const el = document.createElement('style');
    el.textContent = css;
    document.head.appendChild(el);
    return el;
  }

  // Select a map system the way a click does. A plain click selects only this system, so
  // with force it's clicked even if already selected (to drop any other selection).
  function selectNode(node, { force = false } = {}) {
    if (!force && node.classList.contains('selected')) return;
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

  // A DOM element's React fiber (only reachable when running in the page context)
  function fiberOf(el) {
    const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  const findHomeNode = () =>
    document.querySelector(`.react-flow__node:has(${HOME_INNER})`);

  // Map connections as [sourceId, targetId]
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

  // 'null' / 'low' / 'high' for k-space (from the security number), else the class label (c4, t …)
  function nodeClass(el) {
    const t = lc((el.querySelector('[class*="_classTitle_"]') || {}).textContent);
    if (/^-?\d/.test(t)) {
      const sec = parseFloat(t);
      return sec <= 0 ? 'null' : sec < 0.5 ? 'low' : 'high';
    }
    return t;
  }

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

  // A signature's custom_info (a JSON string)
  function parseInfo(str) {
    try { return str ? JSON.parse(str) : {}; } catch (e) { return {}; }
  }

  // Tooltip pieces. Text is always set with textContent, never as HTML.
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

  // Mass and time status rows for a signature's custom_info
  function statusRows(info) {
    const rows = [];
    const mass = MASS_STATUS[info.mass_status];
    const time = TIME_STATUS[info.time_status];
    if (mass) rows.push(statusRow('pi-exclamation-triangle', ...mass));
    if (time) rows.push(statusRow('pi-clock', ...time));
    if (info.isCrit) rows.push(statusRow('pi-clock', 'Marked as crit', '#e879f9'));
    return rows;
  }

  // =====================================================================
  //  Tooltip (shared): styled like Wanderer's own tooltips, shown instantly on hover
  // =====================================================================
  const tooltip = (() => {
    addStyle(`
      #wdt-tip {
        position: fixed; z-index: 9999; pointer-events: none;
        display: flex; flex-direction: column; gap: 2px;
        padding: 4px 8px; border-radius: 6px;
        background: var(--surface-card, #1e1e2e); border: 1px solid var(--surface-border, #333);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
        color: #d4d4d4; font-size: 12px; line-height: 1.4; white-space: nowrap;
      }
      #wdt-tip.wdt-tip-top { transform: translate(-50%, -100%); }
      #wdt-tip.wdt-tip-bottom { transform: translate(-50%, 0); }
      #wdt-tip.wdt-tip-left { transform: translate(-100%, -50%); }
      #wdt-tip .wdt-tip-id { color: #f8fafc; font-weight: 700; }
      #wdt-tip .wdt-tip-row { display: flex; align-items: center; gap: 6px; }
      #wdt-tip .wdt-tip-cls { font-weight: 700; }
      #wdt-tip .wdt-tip-dim { color: #a3a3a3; }
      #wdt-tip i { font-size: 11px; }
      #wdt-tip .wdt-tip-desc { color: #a3a3a3; max-width: 260px; white-space: normal; }
    `);
    const targets = []; // [selector, build(el) => { content, side, sticky } | null]
    let tip = null;     // the tooltip element, while shown
    let owner = null;   // the element it belongs to
    let sticky = false; // stays open when its element is clicked

    function place(r, side) {
      tip.className = `wdt-tip-${side}`;
      if (side === 'left') {
        tip.style.left = `${r.left - 6}px`;
        tip.style.top = `${r.top + r.height / 2}px`;
      } else {
        tip.style.left = `${r.left + r.width / 2}px`;
        tip.style.top = side === 'top' ? `${r.top - 4}px` : `${r.bottom + 4}px`;
      }
    }

    function show(el, content, side, keep) {
      hide();
      tip = content;
      tip.id = 'wdt-tip';
      owner = el;
      sticky = !!keep;
      document.body.appendChild(tip);
      const r = el.getBoundingClientRect();
      place(r, side);
      if (side === 'top' && tip.getBoundingClientRect().top < 0) place(r, 'bottom'); // no room above
    }

    function hide() {
      if (tip) tip.remove();
      tip = owner = null;
      sticky = false;
    }

    function match(node) {
      for (const [sel, build] of targets) {
        const el = node && node.closest ? node.closest(sel) : null;
        if (el) return { el, build };
      }
      return null;
    }

    document.addEventListener('mouseover', (e) => {
      const m = match(e.target);
      if (!m || m.el === owner) return;
      const t = m.build(m.el);
      if (t) show(m.el, t.content, t.side, t.sticky);
    }, true);
    document.addEventListener('mouseout', (e) => {
      if (!owner) return;
      const from = match(e.target), to = match(e.relatedTarget);
      if (from && from.el === owner && (!to || to.el !== owner)) hide();
    }, true);
    // Clicking, panning or zooming the map moves things away from the tooltip. A sticky
    // one (a table row's) stays when its own element is clicked.
    document.addEventListener('mousedown', (e) => {
      if (!(sticky && owner && owner.contains(e.target))) hide();
    }, true);
    document.addEventListener('wheel', hide, true);

    // A simple one-line tooltip
    function textContent(str) {
      const d = document.createElement('div');
      d.textContent = str;
      return d;
    }

    return {
      register: (selector, build) => targets.push([selector, build]),
      hide,
      owner: () => owner,
      text: textContent,
    };
  })();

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
        align-items: stretch;
        width: 100%;
        margin: 0 !important;
      }
      table.${ACTIVE} > * > tr > th,
      table.${ACTIVE} > * > tr > td {
        min-width: 0 !important;
        max-width: none !important;
        width: auto !important;
        box-sizing: border-box;
        /* Cells fill the row's height (so an empty one's border and background line up with
           the rest) and centre their content; align-content works on block boxes */
        align-content: center;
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
  //  Feature: signature tooltips with every detail, laid out like the System Info widget
  // =====================================================================
  const sigTip = (() => {
    const ROW = '.p-datatable tbody > tr';
    // Wanderer's own signature tooltip (SystemSignaturesContent.tsx): a WdTooltip on <body>,
    // the only one with this background class
    const THEIRS = 'body > [class*="_tooltip_"][class~="bg-stone-900/95"]';
    // On <html> once rows' React data has been reached, so theirs is only hidden when ours works
    const READY = 'data-wdt-sig-tip';
    addStyle(`
      html[${READY}] ${THEIRS} { display: none !important; }
      /* The type label's help cursor (WHClassView: cursor-help) belonged to its popup, which is off */
      html[${READY}] ${ROW} .cursor-help { cursor: inherit !important; }
      /* Wanderer's signature tooltip: px-2 py-1, rounded-sm, border-green-300/10, bg-stone-900/95 */
      #wdt-tip[data-wdt-kind="sig"] {
        /* one width whatever the content; long text wraps */
        width: 320px; box-sizing: border-box; white-space: normal; overflow-wrap: anywhere;
        gap: 8px; padding: 4px 8px; border-radius: 2px; box-shadow: none;
        background: rgba(28, 25, 23, 0.95); border-color: rgba(134, 239, 172, 0.1); color: #f8fafc;
      }
      #wdt-tip .wdt-sig-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; padding: 0 8px; }
      #wdt-tip .wdt-sig-who { display: flex; align-items: center; gap: 4px; }
      #wdt-tip .wdt-sig-pic { width: 20px; height: 20px; border-radius: 2px; border: 1px solid #44403c; }
      #wdt-tip .wdt-sig-body { display: flex; flex-direction: column; gap: 4px; }
      #wdt-tip .wdt-sig-pair { display: flex; gap: 12px; }
      #wdt-tip .wdt-sig-pair > * { flex: 1; }
      #wdt-tip[data-wdt-kind="sig"] .wdt-tip-row { flex-wrap: wrap; row-gap: 0; }
      /* Wanderer's InfoDrawer, as in the System Info widget */
      #wdt-tip .wdt-drawer { border-left: 1px solid rgb(115, 120, 128); padding-left: 4px; font-size: 12px; line-height: 16px; }
      #wdt-tip .wdt-drawer-label { color: #a3a3a3; font-size: 11px; line-height: 12px; margin-bottom: 1px; }
      #wdt-tip .wdt-sig-desc { display: block; white-space: pre-line; }
      #wdt-tip .wdt-sig-wh { display: grid; grid-template-columns: 1fr 1fr; column-gap: 12px; }
      #wdt-tip .wdt-sig-wh .wdt-tip-dim { margin-right: 4px; }
    `);

    // Group icons (Wanderer's GROUPS): [file, size]
    const ICONS = {
      'Gas Site': ['/icons/brackets/harvestableCloud.png', 14],
      'Relic Site': ['/icons/brackets/relic_Site_16.png', 14],
      'Data Site': ['/icons/brackets/data_Site_16.png', 14],
      'Ore Site': ['/icons/brackets/ore_Site_16.png', 14],
      'Combat Site': ['/icons/brackets/combatSite_16.png', 14],
      Wormhole: ['/icons/brackets/wormhole.png', 14],
      'Cosmic Signature': ['/icons/x_close14.png', 9],
    };
    // Where a wormhole type leads (ids from Wanderer's WORMHOLES_ADDITIONAL_INFO, and the
    // destination types picked for a K162 or C729): [name, colour]
    const WH = (c) => `var(--eve-wh-type-color-${c})`;
    const DEST = {
      c1: ['C1', WH('c1')], c2: ['C2', WH('c2')], c3: ['C3', WH('c3')],
      c4: ['C4', WH('c4')], c5: ['C5', WH('c5')], c6: ['C6', WH('c6')], c13: ['C13', WH('c13')],
      hs: ['High-sec', WH('high')], ls: ['Low-sec', WH('low')], ns: ['Null-sec', WH('null')],
      thera: ['Thera', WH('thera')], pochven: ['Pochven', WH('null')], zarzakh: ['Zarzakh', WH('thera')],
      sentinel: ['Sentinel MZ', WH('drifter')], barbican: ['Liberated Barbican', WH('drifter')],
      vidette: ['Sanctified Vidette', WH('drifter')], conflux: ['Conflux Eyrie', WH('drifter')],
      redoubt: ['Azdaja Redoubt', WH('drifter')],
      a1: ['A1', WH('c6')], a2: ['A2', WH('c6')], a3: ['A3', WH('c6')], a4: ['A4', WH('c6')], a5: ['A5', WH('c6')],
      c1_c2_c3: ['C1/C2/C3', ''], c4_c5: ['C4/C5', ''],
    };
    // A solar system's class colour by its system_class (Wanderer's WORMHOLE_CLASS_STYLES)
    const SYSTEM_CLASS = {
      1: WH('c1'), 2: WH('c2'), 3: WH('c3'), 4: WH('c4'), 5: WH('c5'), 6: WH('c6'),
      12: WH('thera'), 13: WH('c13'), 14: WH('drifter'), 15: WH('drifter'), 16: WH('drifter'),
      17: WH('drifter'), 18: WH('drifter'), 25: WH('null'), 10100: WH('thera'),
    };

    // The signature behind a row: PrimeReact's row component has it as rowData
    function rowData(tr) {
      for (let f = fiberOf(tr); f; f = f.return) {
        const r = f.memoizedProps && f.memoizedProps.rowData;
        if (r) return typeof r === 'object' && 'eve_id' in r && 'kind' in r ? r : null;
      }
      return null;
    }

    // Walking up from the row: Wanderer's Signatures settings (SystemSignaturesContent's props)
    // and its wormhole types (MapRootProvider's context, the outermost match)
    function context(tr) {
      let sigSettings = null, wormholes = null;
      for (let f = fiberOf(tr); f; f = f.return) {
        const p = f.memoizedProps;
        if (!p) continue;
        if (!sigSettings && p.settings && Array.isArray(p.signatures)) sigSettings = p.settings;
        const d = p.value && p.value.data;
        if (d && d.wormholesData && typeof d.wormholesData === 'object') wormholes = d.wormholesData;
      }
      return {
        // Wanderer's "Show Character Portrait in Tooltip"
        portrait: !!(sigSettings && sigSettings.show_character_portrait),
        wormholes: wormholes || {},
      };
    }

    function div(cls, children) {
      const d = document.createElement('div');
      if (cls) d.className = cls;
      d.append(...children);
      return d;
    }

    function drawer(label, ...children) {
      return div('wdt-drawer', [div('wdt-drawer-label', [label]), div('', children)]);
    }

    // Wanderer sends times in UTC as "2026/12/31 12:34:56" (its signatures event handler's
    // strftime); ISO strings are read too
    function parseTime(str) {
      const s = String(str).trim();
      const m = /^(\d{4})[/-](\d\d)[/-](\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?$/.exec(s);
      if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
      const t = Date.parse(s);
      return Number.isNaN(t) ? null : t;
    }

    // A time in EVE time ("2026-12-31 21:55 EVE"), or null if it can't be read
    function eveTime(str) {
      const t = str ? parseTime(str) : null;
      return t == null ? null : `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} EVE`;
    }

    function who(sig, portrait) {
      const parts = [];
      if (portrait && sig.character_eve_id) {
        const img = document.createElement('img');
        img.className = 'wdt-sig-pic';
        img.src = `https://images.evetech.net/characters/${encodeURIComponent(sig.character_eve_id)}/portrait?size=64`;
        img.alt = '';
        parts.push(img);
      }
      parts.push(span('', sig.character_name || 'Unknown character'));
      return div('wdt-sig-who', parts);
    }

    // Icon, ID and group (plus the site name), as in Wanderer's own tooltip
    function head(sig) {
      const isWH = sig.group === 'Wormhole';
      const group = isWH ? 'Wormhole' : sig.group || 'Cosmic Signature';
      const parts = [];
      const icon = sig.group && ICONS[sig.group];
      if (icon) {
        const img = document.createElement('img');
        img.src = icon[0];
        img.alt = '';
        img.style.width = img.style.height = `${icon[1]}px`;
        parts.push(img);
      }
      parts.push(span('', sig.eve_id), span('', group));
      if (!isWH && sig.name) parts.push(span('', sig.name));
      return div('wdt-sig-head', parts);
    }

    // The Info column of a wormhole: temp name, type and class, status, where it leads
    // Type and the class it leads to, with the type's mass and lifetime
    function typeDrawer(sig, info, wormholes) {
      const wh = wormholes[sig.type] || {};
      const dest = wh.dest;
      const cls = (Array.isArray(dest) && dest.length === 1 && DEST[dest[0]]) || DEST[info.destType];
      const row = div('wdt-tip-row', [span('', sig.type)]);
      if (cls) row.appendChild(span('wdt-tip-cls', cls[0], cls[1]));
      return drawer('Type', row, ...whFacts(wh));
    }

    // The system the hole is linked to on the map
    function leadsToDrawer(s) {
      const c = Number(s.system_class);
      const row = div('wdt-tip-row', []);
      if (s.class_title) row.appendChild(span('wdt-tip-cls', s.class_title, securityColour(s) || SYSTEM_CLASS[c]));
      row.appendChild(span('', s.solar_system_name));
      if (c >= 7 && c <= 9 && s.region_name) row.appendChild(span('wdt-tip-dim', s.region_name));
      return drawer('Leads to', row);
    }

    // A wormhole type's mass and lifetime, as in the popup on Wanderer's type label
    // (WHClassView.tsx: tonnes with German digit grouping, e.g. "500.000 t")
    function whFacts(wh) {
      const t = (kg) => `${(kg / 1000).toLocaleString('de-DE')} t`;
      const facts = [
        ['Total mass', wh.total_mass, t],
        ['Lifetime', wh.lifetime, (h) => `${h}h`],
        ['Jump mass', wh.max_mass_per_jump, t],
        ['Mass regen', wh.mass_regen, t],
      ].filter(([, v]) => v != null && v !== '');
      if (!facts.length) return [];
      return [div('wdt-sig-wh', facts.map(([label, v, fmt]) => div('', [span('wdt-tip-dim', label), span('', fmt(v))])))];
    }

    // K-space: the security colour (--eve-security-color-NN, NN 10 … 00, m-01 … m-10)
    function securityColour(s) {
      const c = Number(s.system_class);
      const sec = parseFloat(s.security);
      if (!(c >= 7 && c <= 9) || Number.isNaN(sec)) return '';
      const v = Math.max(-10, Math.min(10, Math.round(sec * 10)));
      return `var(--eve-security-color-${v < 0 ? 'm-' : ''}${String(Math.abs(v)).padStart(2, '0')})`;
    }

    function build(tr) {
      if (!settings.sigTooltip) return null;
      const sig = rowData(tr);
      if (!sig) return null;

      const ctx = context(tr);
      // Wanderer's Info column shows temp name, status, type and link for wormholes and
      // signatures with no group; for sites it holds the name, which the first line has already
      const isWH = !sig.group || sig.group === 'Wormhole';
      const info = parseInfo(sig.custom_info);
      const status = isWH ? statusRows(info) : [];
      const linked = isWH && sig.linked_system && sig.linked_system.solar_system_name ? sig.linked_system : null;

      // In this order, each only if known
      const drawers = [];
      if (isWH && sig.temporary_name) drawers.push(drawer('Temp name', span('', sig.temporary_name)));
      if (sig.description) drawers.push(drawer('Description', span('wdt-sig-desc', sig.description)));
      if (status.length) drawers.push(drawer('Status', ...status));
      if (isWH && sig.type) drawers.push(typeDrawer(sig, info, ctx.wormholes));
      if (linked) drawers.push(leadsToDrawer(linked));
      // Added, with who added it (the Character column), beside Updated
      const added = eveTime(sig.inserted_at), updated = eveTime(sig.updated_at);
      const hasWho = sig.character_name || sig.character_eve_id;
      const times = [];
      if (added || hasWho) {
        times.push(drawer('Added', ...[added && span('', added), hasWho && who(sig, ctx.portrait)].filter(Boolean)));
      }
      if (updated) times.push(drawer('Updated', span('', updated)));
      if (times.length) drawers.push(div('wdt-sig-pair', times));

      const el = document.createElement('div');
      el.dataset.wdtKind = 'sig';
      el.appendChild(head(sig));
      if (drawers.length) el.appendChild(div('wdt-sig-body', drawers));
      return { content: el, side: 'top', sticky: true };
    }

    tooltip.register(ROW, build);

    // Wanderer's small tooltips inside a row (time and mass icons, description icon, the
    // wormhole type's popup) are WdTooltips that listen for mousemove on the document and
    // check whether the pointer is over their element. Ours has all of that, so while it
    // works, mousemoves over signature rows stop at <body>: React (on its root, further
    // down) still gets them. Not while a button is down, so dragging windows over the table
    // is unaffected, and not in the pencil's cell, whose "Double-click a row to edit
    // signature" hint isn't in ours.
    document.body.addEventListener('mousemove', (e) => {
      if (!settings.sigTooltip || e.buttons || !document.documentElement.hasAttribute(READY)) return;
      const tr = e.target && e.target.closest ? e.target.closest(ROW) : null;
      if (!tr || !rowData(tr)) return;
      const td = e.target.closest('td');
      if (td && td.querySelector('.pi-pencil')) return;
      e.stopPropagation();
    });

    return {
      tick() {
        const root = document.documentElement;
        if (!root.hasAttribute(READY)) {
          const tr = document.querySelector(ROW);
          if (tr && rowData(tr)) root.setAttribute(READY, '');
        }
        const owner = tooltip.owner();
        if (owner && !owner.isConnected && owner.matches(ROW)) tooltip.hide(); // row re-rendered
      },
      stop() {
        document.documentElement.removeAttribute(READY);
        const owner = tooltip.owner();
        if (owner && owner.matches(ROW)) tooltip.hide();
      },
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
    `;
    let styleEl = null;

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
      if (tooltip.owner() && !tooltip.owner().isConnected) tooltip.hide();
    }

    // ---- tooltip content ----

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

    function buildTip(item) {
      const el = document.createElement('div');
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
        el.append(...statusRows(parseInfo(sig.custom_info)));
        if (sig.description) el.appendChild(span('wdt-tip-desc', sig.description));
      } else {
        const up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
        if (item.dataset.massText) el.appendChild(statusRow('pi-exclamation-triangle', up(item.dataset.massText), item.dataset.mass));
        if (item.dataset.timeText) el.appendChild(statusRow('pi-clock', up(item.dataset.timeText), item.dataset.time));
      }
      return el;
    }

    tooltip.register('.wd-uns-item', (item) => ({ content: buildTip(item), side: 'top' }));

    return {
      tick() {
        if (!styleEl) styleEl = addStyle(CSS);
        document.querySelectorAll(SEL).forEach(render);
      },
      stop() {
        tooltip.hide();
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
  //  Feature: centre the map on the current system when it changes
  // =====================================================================
  const autoCenter = (() => {
    const PAN_MS = 800;      // length of the pan
    const WAIT_MS = 30000;   // how long to wait for a new system to appear on the map
    let last = null;         // the system the character was last seen in
    let lastPath = null;
    let pending = null;      // { id, since }: a system to centre once it's on the map

    // Wanderer's map data (MapRootProvider's context: characters with their location, the
    // main and the following character). The map's own context has the same keys but never
    // gets main/following, so take the outermost match.
    function mapData() {
      let found = null;
      for (let f = fiberOf(document.querySelector('.react-flow')); f; f = f.return) {
        const v = f.memoizedProps && f.memoizedProps.value;
        const d = v && v.data;
        if (d && Array.isArray(d.characters) && 'followingCharacterEveId' in d) found = d;
      }
      return found;
    }

    // The system of the character Wanderer follows (else the main character). Without the
    // React data: the one system showing your own characters, if there is just one.
    function currentSystem() {
      const d = mapData();
      const who = d && (d.followingCharacterEveId || d.mainCharacterEveId);
      if (who) {
        const c = d.characters.find((x) => String(x.eve_id) === String(who));
        const id = c && c.location && c.location.solar_system_id;
        return id ? String(id) : null;
      }
      const mine = document.querySelectorAll('.react-flow__node:has([class*="_hasUserCharacters_"])');
      return mine.length === 1 ? mine[0].dataset.id : null;
    }

    // React Flow's store (zustand), from a context provider above the map's panes
    function flowStore() {
      const start = document.querySelector('.react-flow__renderer, .react-flow__node');
      for (let f = fiberOf(start); f; f = f.return) {
        const v = f.memoizedProps && f.memoizedProps.value;
        if (v && typeof v.getState === 'function') {
          const s = v.getState();
          if (s && s.d3Zoom && s.d3Selection) return s;
        }
      }
      return null;
    }

    // Pan (keeping the zoom) so the system's card is in the middle of the map, like React
    // Flow's setCenter. Returns false if it can't yet.
    function center(id) {
      const el = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if (!el || document.querySelector('.react-flow__node.dragging')) return false;
      const s = flowStore();
      const now = s && s.d3Selection.node() && s.d3Selection.node().__zoom;
      if (!now) return false;
      const n = s.nodeInternals && s.nodeInternals.get(id);
      let pos = n && (n.positionAbsolute || n.position);
      if (!pos) pos = translateOf(el);
      if (!pos) return false;
      const w = (n && n.width) || el.offsetWidth || 130;
      const h = (n && n.height) || el.offsetHeight || 34;
      const viewW = s.width || s.d3Selection.node().clientWidth;
      const viewH = s.height || s.d3Selection.node().clientHeight;
      const k = now.k;
      const dx = viewW / 2 - (pos.x + w / 2) * k - now.x;
      const dy = viewH / 2 - (pos.y + h / 2) * k - now.y;
      // translate() is in map units and keeps the transform a real d3 ZoomTransform
      const next = now.translate(dx / k, dy / k);
      const target = typeof s.d3Selection.transition === 'function'
        ? s.d3Selection.transition().duration(PAN_MS) : s.d3Selection;
      s.d3Zoom.transform(target, next);
      // React Flow only reports the end of a pan made by the user, and Wanderer saves the
      // view only then: on its next settings change it would jump back to the saved view.
      // So report it ourselves once the pan is done, with wherever the map is by then.
      setTimeout(() => saveView(s), PAN_MS + 50);
      return true;
    }

    // Hand the current view to the map's onMoveEnd, as React Flow does after a drag or zoom
    function saveView(s) {
      const t = s.d3Selection.node() && s.d3Selection.node().__zoom;
      if (!t) return;
      for (let f = fiberOf(document.querySelector('.react-flow')); f; f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof f.type !== 'string' && typeof p.onMoveEnd === 'function') {
          p.onMoveEnd(null, { x: t.x, y: t.y, zoom: t.k });
          return;
        }
      }
    }

    function tick() {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        last = null;
        pending = null;
      }
      const cur = currentSystem();
      // The first system seen is only remembered: centre on changes, not on load
      if (cur && cur !== last) {
        if (last) pending = { id: cur, since: Date.now() };
        last = cur;
      }
      if (!pending) return;
      if (Date.now() - pending.since > WAIT_MS) pending = null;
      else if (center(pending.id)) pending = null;
    }

    // A jump doesn't always change the page (e.g. into a system not on the map yet)
    setInterval(() => { if (settings.autoCenter) tick(); }, 1000);

    return {
      tick,
      stop: () => { last = null; pending = null; },
    };
  })();

  // =====================================================================
  //  Feature 4: tree layout
  // =====================================================================
  const tree = (() => {
    // Units are map units; a system card is ~130 wide and ~34 tall. Keep to multiples of 15.
    const LAYOUTS = {
      // tight: pack branches by depth (see computeLayout), else every end system has a row.
      // branchGap: extra space between systems in one column that hang off different systems.
      // Listed in the settings in this order, widest first.
      loose:   { name: 'Loose',   levelStep: 180, siblingStep: 75, branchGap: 30, tight: false },
      normal:  { name: 'Normal',  levelStep: 180, siblingStep: 60, branchGap: 30, tight: false },
      compact: { name: 'Compact', levelStep: 180, siblingStep: 60, branchGap: 30, tight: true },
    };
    const GRID = 15;           // Wanderer snaps positions to a 15-unit grid
    const MOVE_DELAY_MS = 120; // pause between moves, so the server keeps up
    const MOVE_CONFIRM_MS = 2500; // how long a move may take to show before it counts as failed
    const RESELECT_DELAY_MS = 300; // after the last move, before re-selecting
    // Direct neighbours of Home of these classes go on its left (chosen in the settings)
    const leftOfHome = () => [
      settings.treeLeftNull && 'null', settings.treeLeftHigh && 'high', settings.treeLeftLow && 'low',
    ].filter(Boolean);

    const snap = (v) => Math.round(v / GRID) * GRID;
    let running = false;

    // ---- others moving systems ----
    // Two users redrawing at once would fight over the same systems, and there's nothing
    // shared to lock with (a marker on the map would show to everyone). But each browser
    // sees the others' moves as they're saved: while systems move and it isn't this user
    // (no mouse button or key pressed here lately, no Redraw of our own running), Redraw
    // waits until they've been still for OTHERS_QUIET_MS.
    const OTHERS_QUIET_MS = 4000; // a move can take 2.5 s to show on a busy map, so a bit more
    // After this user's own drag, key press or Redraw, moves still count as theirs for a
    // while: Wanderer saves 500 ms after the drop, and until then the server can put the
    // system back briefly, then forward again
    const LOCAL_GRACE_MS = 3000;
    let pressed = false, localUntil = 0, othersUntil = 0, othersTimer = null;
    const local = () => { localUntil = Date.now() + LOCAL_GRACE_MS; };
    document.addEventListener('mousedown', () => { pressed = true; local(); }, true);
    document.addEventListener('mouseup', () => { pressed = false; local(); }, true);
    // A mouseup outside the window never arrives
    document.addEventListener('mousemove', (e) => { if (pressed && !e.buttons) { pressed = false; local(); } }, true);
    document.addEventListener('keydown', local, true); // React Flow moves selected systems with the arrow keys

    function othersMoved() {
      othersUntil = Date.now() + OTHERS_QUIET_MS;
      clearTimeout(othersTimer);
      othersTimer = setTimeout(schedule, OTHERS_QUIET_MS + 50); // the button comes back
      schedule();
    }
    const othersMoving = () => Date.now() < othersUntil;

    // Only the transform counts: React Flow also changes a node's z-index, visibility etc.
    new MutationObserver((records) => {
      if (running || pressed || Date.now() < localUntil) return;
      for (const r of records) {
        const el = r.target;
        if (!el.classList.contains('react-flow__node') || el.classList.contains('dragging')) continue;
        const was = parseTranslate(r.oldValue), now = translateOf(el);
        if (was && now && (Math.abs(was.x - now.x) >= 1 || Math.abs(was.y - now.y) >= 1)) return othersMoved();
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true });

    // ---- reading the map ----
    const readPos = translateOf;

    function nodeEls() {
      const map = new Map();
      document.querySelectorAll('.react-flow__node[data-id]').forEach((el) => map.set(el.dataset.id, el));
      return map;
    }

    // React Flow only puts "nopan" on nodes it lets you drag; locked systems lack it
    const isDraggable = (el) => el.classList.contains('nopan');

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

    // Where a system goes among its siblings: [group, order within the group].
    // cls is nodeClass(): 'high' / 'low' / 'null' for K-space, otherwise Wanderer's class label
    // in lower case ('c1'…'c6', 't' Thera, 'c13', 'd' drifter, 'p' Pochven, 'n' Zarzakh …)
    const KSPACE = { high: 0, low: 1, null: 2, p: 2, n: 2 };
    const JCLASS = { t: 12, d: 14 }; // after C1–C6, around C13 (Wanderer's class ids)
    function siblingRank(cls, temp) {
      if (cls in KSPACE) return [2, KSPACE[cls]];
      if (temp) return [0, 0];
      const m = /^c(\d+)$/.exec(cls);
      return [1, m ? Number(m[1]) : JCLASS[cls] || 99];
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

      // Siblings: named J-space by temp name (1, 2, 11 …), then unnamed J-space by class,
      // then K-space: high-, low-, then null-sec. Ties keep their current top-to-bottom order.
      const cur = new Map([...els].map(([id, el]) => [id, readPos(el)]));
      const temp = new Map([...els.keys()].map((id) => [id, tempNameOf(id, props)]));
      const rank = new Map([...els].map(([id, el]) => [id, siblingRank(nodeClass(el), temp.get(id))]));
      for (const kids of children.values()) {
        kids.sort((a, b) => {
          const ra = rank.get(a), rb = rank.get(b);
          if (ra[0] !== rb[0]) return ra[0] - rb[0];
          if (ra[1] !== rb[1]) return ra[1] - rb[1];
          // Same group: temp names first, in natural order (named K-space, mostly)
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

      // Chosen neighbours of Home (by default null-sec exits) go on the left
      const leftClasses = leftOfHome();
      const leftIds = children.get(homeId).filter((id) => leftClasses.includes(nodeClass(els.get(id))));
      children.set(homeId, children.get(homeId).filter((id) => !leftIds.includes(id)));

      // Rows. Each parent is centred on its first and last child; rows are relative to the
      // parent. Sibling subtrees are stacked one after another:
      // - Normal: each starts a row below everything above it, so every end system has a
      //   row of its own across the whole tree.
      // - Compact (tight): as close as they can go while keeping one row between systems at
      //   every depth where both have some (a "tidy tree"), so a short branch tucks in beside
      //   a long one instead of below all of it.
      // Either way, two systems in one column that hang off different systems (cousins, or
      // further apart) get branchGap more between them than siblings do, to set branches apart.
      const rel = new Map();
      const branchGap = (layout.branchGap || 0) / layout.siblingStep; // in rows
      // Stacks these subtrees; sets their rows relative to the parent (centred on them) and
      // returns the contour of all of them: per depth below the parent, [top, bottom] row
      function packKids(kids) {
        const acc = [];
        const at = [];
        kids.forEach((k, i) => {
          const c = pack(k);
          let shift = 0;
          if (i) {
            // Column by column: the kids themselves are siblings; deeper down, this subtree's
            // systems and the ones above hang off different systems
            shift = -Infinity;
            for (let d = 0; d < Math.min(acc.length, c.length); d++) {
              shift = Math.max(shift, acc[d][1] - c[d][0] + 1 + (d ? branchGap : 0));
            }
            // Normal: and below everything above it
            if (!layout.tight) {
              shift = Math.max(shift, Math.max(...acc.map(([, hi]) => hi)) - Math.min(...c.map(([lo]) => lo)) + 1);
            }
          }
          at.push(shift);
          c.forEach(([lo, hi], d) => {
            acc[d] = acc[d] ? [Math.min(acc[d][0], lo + shift), Math.max(acc[d][1], hi + shift)] : [lo + shift, hi + shift];
          });
        });
        const mid = (at[0] + at[at.length - 1]) / 2;
        kids.forEach((k, i) => rel.set(k, at[i] - mid));
        return acc.map(([lo, hi]) => [lo - mid, hi - mid]);
      }
      // A system's subtree; returns its contour, with the system itself at row 0
      function pack(id) {
        const kids = children.get(id);
        return kids.length ? [[0, 0], ...packKids(kids)] : [[0, 0]];
      }
      // Absolute positions, from Home's spot: side is +1 (right) or -1 (left)
      const targets = new Map();
      function place(id, d, row, side) {
        targets.set(id, {
          x: snap(homePos.x + side * d * layout.levelStep),
          y: snap(homePos.y + row * layout.siblingStep),
        });
        for (const k of children.get(id)) place(k, d + 1, row + rel.get(k), side);
      }

      // Right-hand tree, anchored on Home's current spot (Home is usually locked)
      pack(homeId);
      place(homeId, 0, 0, 1);

      // Left-hand side: same shape, mirrored, centred on Home's row
      if (leftIds.length) {
        packKids(leftIds);
        leftIds.forEach((id) => place(id, 1, rel.get(id), -1));
      }

      const orphans = [...els.keys()].filter((id) => !seen.has(id)).length;
      return { els, homeId, targets, cur, orphans };
    }

    // ---- moving: call the map's own handlers so Wanderer saves each move like a manual drag ----
    // 'ok', 'failed', or 'other': it ended up somewhere else, so someone else moved it
    async function moveNode(id, t) {
      const before = readPos(nodeEls().get(id));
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
      // Usually in place by the first check. But a busy map can take longer to re-render,
      // and Wanderer sends the move to the server 500 ms after the drag stop: until it's
      // saved, an update pushed by the server for that system puts it back where it was
      // (it comes back once saved). So keep looking for a while before giving up.
      const deadline = Date.now() + MOVE_CONFIRM_MS;
      await sleep(MOVE_DELAY_MS);
      for (;;) {
        const el = nodeEls().get(id);
        const now = el && readPos(el);
        const at = (p) => now && p && Math.abs(now.x - p.x) < 1 && Math.abs(now.y - p.y) < 1;
        if (at(t)) return 'ok';
        if (Date.now() >= deadline) {
          if (now && before && !at(before)) {
            console.info('[Wanderer Tweaks] Someone else moved a system while redrawing, so I stopped:', {
              id, name: text(el.querySelector('[class*="_classSystemName_"]')), from: before, to: pos, now,
            });
            return 'other';
          }
          console.warn('[Wanderer Tweaks] A system didn\'t move:', {
            id, name: el && text(el.querySelector('[class*="_classSystemName_"]')),
            transform: el && el.style.transform, from: base.position, to: pos, now, inDom: !!el,
            onNodesChange: !!props.onNodesChange, onNodeDragStop: !!props.onNodeDragStop,
            inNodes: Array.isArray(props.nodes) && props.nodes.some((x) => x.id === id),
          });
          return 'failed';
        }
        await sleep(100);
      }
    }

    // Make exactly these systems the selection, as Wanderer does when its server selects
    // systems: one batch of "select" changes through React Flow's onNodesChange, so React
    // Flow reports the new selection as usual. (Wanderer alters a lone deselect change, but
    // passes batches through unchanged.) Falls back to clicking the first one.
    async function restoreSelection(ids) {
      const want = new Set(ids);
      const all = [...nodeEls().keys()];
      const props = flowProps();
      if (props && props.onNodesChange && all.length > 1) {
        props.onNodesChange(all.map((id) => ({ id, type: 'select', selected: want.has(id) })));
        await sleep(100);
      }
      const now = [...document.querySelectorAll('.react-flow__node.selected[data-id]')].map((n) => n.dataset.id);
      const ok = now.length === want.size && now.every((id) => want.has(id));
      if (!ok) {
        const first = nodeEls().get(ids[0]);
        if (first) selectNode(first, { force: true });
      }
    }

    async function applyPositions(targets, els) {
      let moved = 0, locked = 0, failed = 0, others = false;
      for (const [id, t] of targets) {
        const el = els.get(id);
        if (!el || !el.isConnected) continue;
        const p = readPos(el);
        if (p && p.x === t.x && p.y === t.y) continue;
        if (!isDraggable(el)) { locked++; continue; }
        const res = await moveNode(id, t);
        // Someone else is rearranging the map: stop rather than fight them
        if (res === 'other') { others = true; othersMoved(); break; }
        res === 'ok' ? moved++ : failed++;
        // If the very first move doesn't stick, stop rather than half-wreck the map
        if (moved === 0 && failed === 1) break;
      }
      return { moved, locked, failed, others };
    }

    async function redraw(onBusy) {
      if (running || othersMoving()) return;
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

      // Moving systems can change the selection, so remember every selected system and
      // select them again afterwards (Home if nothing was selected)
      const selected = [...document.querySelectorAll('.react-flow__node.selected[data-id]')].map((n) => n.dataset.id);
      const reselectIds = selected.length ? selected : [plan.homeId];

      running = true;
      onBusy(true);
      try {
        const res = await applyPositions(plan.targets, plan.els);
        await sleep(RESELECT_DELAY_MS);
        await restoreSelection(reselectIds.filter((id) => nodeEls().has(id)));
        const notes = [];
        if (res.locked) notes.push(`${res.locked} locked system(s) were left where they are.`);
        if (plan.orphans) notes.push(`${plan.orphans} system(s) not connected to Home were left alone.`);
        if (res.failed) {
          notes.push(`${res.failed} system(s) didn't move.`);
          alert(res.moved
            ? `${res.failed} system(s) didn't move. Check the browser console for [Wanderer Tweaks] details.`
            : "The map didn't accept the move, so I stopped. Check the browser console for [Wanderer Tweaks] details.");
        }
        if (notes.length) console.info('[Wanderer Tweaks]', notes.join(' '));
      } finally {
        local(); // the server's echoes of our own moves can still arrive
        running = false;
        onBusy(false);
      }
    }

    return { redraw, isRunning: () => running, othersMoving, LAYOUTS };
  })();

  // =====================================================================
  //  Feature 5: bolder border on the selected system
  // =====================================================================
  const boldSelected = (() => {
    // React Flow marks the selected node's wrapper with "selected"; the card inside has a
    // 1px border in Wanderer's colours, so only its width changes
    const CSS = '.react-flow__node.selected [class*="_RootCustomNode_"] { border-width: 2px !important; }';
    let styleEl = null;
    return {
      tick() { if (!styleEl) styleEl = addStyle(CSS); },
      stop() { if (styleEl) { styleEl.remove(); styleEl = null; } },
    };
  })();

  // =====================================================================
  //  Feature 6: Tripwire-style connections
  // =====================================================================
  const edgeStyle = (() => {
    // Wanderer draws each connection as two paths on the same curve (SolarSystemEdge.tsx):
    // the back one (wider) shows time left, the front one shows mass. Both sit in React Flow's
    // <g class="react-flow__edge">, with the state as (hashed) classes. We draw one line
    // instead: the back path, coloured by mass and dashed by time, with the front one hidden.
    // Gates and jump bridges keep Wanderer's look.
    const NOT_GATE = ':not([class*="_Gate_"]):not([class*="_Bridge_"])';
    const BACK = `.react-flow__edge > [class*="_EdgePathBack_"]${NOT_GATE}`;
    const FRONT = `[class*="_EdgePathFront_"]${NOT_GATE}`;
    const withFront = (state) => `.react-flow__edge:has(> ${FRONT}[class*="_${state}_"]) > [class*="_EdgePathBack_"]${NOT_GATE}`;
    const CSS = `
      :root {
        --wdt-edge-normal: #80a5c5;
        --wdt-edge-half: #ff9f1a;
        --wdt-edge-verge: #e53935;
      }
      ${BACK} {
        stroke: var(--wdt-edge-normal); stroke-width: 3px;
        stroke-dasharray: none; stroke-linecap: butt;
      }
      ${BACK}[class*="_Tick_"] { stroke-width: 5px; }
      .react-flow__edge > ${FRONT} { display: none; }
      /* Mass: colour (also on frigate holes, which Wanderer colours by size instead) */
      ${withFront('MassHalf')} { stroke: var(--wdt-edge-half); }
      ${withFront('MassVerge')} { stroke: var(--wdt-edge-verge); }
      /* Time: dashed under 4h, dotted under 1h */
      ${BACK}[class*="_time4_"] { stroke-dasharray: 9 6; }
      ${BACK}[class*="_time1_"] { stroke-dasharray: 0 7; stroke-linecap: round; }
      ${BACK}[class*="_Hovered_"] { filter: brightness(1.35); }
    `;
    let styleEl = null;
    return {
      tick() { if (!styleEl) styleEl = addStyle(CSS); },
      stop() { if (styleEl) { styleEl.remove(); styleEl = null; } },
    };
  })();

  // =====================================================================
  //  Feature 7: high-/low-sec highlight by security
  // =====================================================================
  const secHighlight = (() => {
    // With Wanderer's "Highlight Low/High-security systems" ticked, cards in empire regions
    // get a faction class (_Amarria_ …) whose ::after shows faction art. On those cards
    // (only high- and low-sec), we swap the art for a soft gradient and a bar down the left
    // edge, in the colour Wanderer gives the security number: its class title carries a
    // global class eve-security-color-05 … -10 (high-sec) or -01 … -04 (low-sec), and the
    // matching --eve-security-color-NN variable. Pochven keeps its art.
    const CARD = '[class*="_RootCustomNode_"]:is([class*="_Amarria_"], [class*="_Caldaria_"], [class*="_Mataria_"], [class*="_Gallente_"])';
    const BANDS = ['10', '09', '08', '07', '06', '05', '04', '03', '02', '01'];
    const withSec = (nn) => `${CARD}:has([class*="_classTitle_"].eve-security-color-${nn})`;
    const CSS = BANDS.map((nn) => `${withSec(nn)} { --wdt-sec: var(--eve-security-color-${nn}); }`).join('\n') + `
      ${CARD}:has([class*="_classTitle_"]:is(${BANDS.map((nn) => `.eve-security-color-${nn}`).join(', ')}))::after {
        background-image: linear-gradient(90deg, color-mix(in srgb, var(--wdt-sec) 30%, transparent), transparent 75%) !important;
        background-position: 0 0 !important;
        background-size: auto !important;
        opacity: 1 !important;
        box-shadow: inset 3px 0 0 var(--wdt-sec);
      }
    `;
    let styleEl = null;
    return {
      tick() { if (!styleEl) styleEl = addStyle(CSS); },
      stop() { if (styleEl) { styleEl.remove(); styleEl = null; } },
    };
  })();

  // =====================================================================
  //  Feature 8: jumps from Home to Jita, Amarr, Thera and Turnur on k-space systems
  // =====================================================================
  const hubJumps = (() => {
    // Each k-space card gets a small box per chosen hub, like Tripwire's: the total jumps from
    // Home = the route from that system to the hub + the wormhole jumps from Home to it on the
    // map. Routes to Jita and Amarr are gate routes from ESI, which don't change, so they're
    // kept for good (re-checked after 90 days). Routes to Thera and Turnur come from EVE-Scout,
    // which tracks their current wormholes; they change, so they're kept for 10 minutes. The
    // chain part is worked out live from the map's connections.
    // Wanderer's Content-Security-Policy blocks fetch() to other sites, so this needs the
    // userscript manager's GM_xmlhttpRequest (and @connect for both sites).
    const HUBS = [
      { key: 'jita', setting: 'hubJita', name: 'Jita', esiId: 30000142 },
      { key: 'amarr', setting: 'hubAmarr', name: 'Amarr', esiId: 30002187 },
      { key: 'thera', setting: 'hubThera', name: 'Thera' },
      { key: 'turnur', setting: 'hubTurnur', name: 'Turnur' },
    ];
    const CACHE_KEY = 'wanderer-tweaks-jumps';
    const GATE_MAX_AGE = 90 * 24 * 3600 * 1000;
    const SCOUT_MAX_AGE = 10 * 60 * 1000;
    const RETRY_MS = 5 * 60 * 1000; // after a failed lookup
    const PARALLEL = 2;
    const FAR = 10; // boxes for longer trips are dimmed
    const KSPACE = new Set(['high', 'low', 'null', 'p', 'n']); // with Pochven and Zarzakh
    // Route preference: what each service calls it
    const ROUTES = {
      shortest: { name: 'Shortest', esi: 'shortest', scout: 'shortest-kspace' },
      secure: { name: 'Safest', esi: 'secure', scout: 'safer' },
    };
    const route = () => (ROUTES[settings.hubRoute] ? settings.hubRoute : 'shortest');
    const canRequest = () => typeof GM_xmlhttpRequest === 'function';

    addStyle(`
      /* Above the card's top-right corner; Wanderer's own tabs up there (kills, labels …)
         start at its top-left */
      .wdt-hubs {
        position: absolute; bottom: 100%; right: 4px; margin-bottom: 2px; z-index: 1;
        display: flex; gap: 2px;
      }
      .wdt-hub {
        min-width: 13px; padding: 0 2px; border: 1px solid; border-radius: 2px;
        background: rgba(0, 0, 0, 0.45); font-size: 9px; line-height: 10px;
        font-weight: 700; text-align: center;
      }
      .wdt-hub-jita { color: #38bdf8; border-color: #38bdf8; }
      .wdt-hub-amarr { color: #facc15; border-color: #facc15; }
      .wdt-hub-thera { color: #e5e5e5; border-color: #a3a3a3; }
      .wdt-hub-turnur { color: #c084fc; border-color: #c084fc; }
      .wdt-hub-far { opacity: 0.7; } /* more than FAR jumps, as Tripwire dimmed them */
    `);

    // { [solarSystemId]: { name, hubs: { '<route>.<hub>': { jumps: n | null, via, t } } } },
    // e.g. hubs['shortest.jita']; jumps null = no route (Pochven, Thera …)
    const cache = storeGet(CACHE_KEY) || {};
    const entry = (id) => cache[id] || (cache[id] = { hubs: {} });
    const known = (id, h, r = route()) => cache[id] && cache[id].hubs[`${r}.${h.key}`];
    const fresh = (id, h) => {
      const v = known(id, h);
      return v && Date.now() - v.t < (h.esiId ? GATE_MAX_AGE : SCOUT_MAX_AGE);
    };

    // ---- lookups, a couple at a time ----
    function get(url) {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url,
          timeout: 15000,
          onload: (r) => {
            let body = null;
            try { body = JSON.parse(r.responseText); } catch (e) { /* not JSON */ }
            resolve({ status: r.status, body });
          },
          onerror: () => reject(new Error('request failed')),
          ontimeout: () => reject(new Error('request timed out')),
        });
      });
    }

    // EVE-Scout wants system names; ESI has them (kept for good)
    async function systemName(id) {
      if (cache[id] && cache[id].name) return cache[id].name;
      const r = await get(`https://esi.evetech.net/latest/universe/systems/${id}/`);
      if (r.status !== 200 || !r.body || !r.body.name) throw new Error(`ESI answered ${r.status}`);
      entry(id).name = r.body.name;
      return r.body.name;
    }

    async function lookup(id, h, pref) {
      if (h.esiId) {
        // Gate route; the list holds every system on it, both ends included
        const r = await get(`https://esi.evetech.net/latest/route/${id}/${h.esiId}/?flag=${ROUTES[pref].esi}`);
        if (r.status === 404) return { jumps: null };
        if (r.status !== 200 || !Array.isArray(r.body)) throw new Error(`ESI answered ${r.status}`);
        return { jumps: r.body.length - 1 };
      }
      const name = await systemName(id);
      const r = await get(`https://api.eve-scout.com/v2/public/routes?from=${encodeURIComponent(name)}&to=${h.name}&preference=${ROUTES[pref].scout}`);
      const route = r.status === 200 && Array.isArray(r.body) ? r.body[0] : null;
      if (!route || typeof route.jumps !== 'number') throw new Error(`EVE-Scout answered ${r.status}`);
      // EVE-Scout answers 0 jumps when there's no route (e.g. from Pochven)
      if (!route.jumps && name !== h.name) return { jumps: null };
      const path = route.route || [];
      return { jumps: route.jumps, via: path.length > 1 ? path[path.length - 2].system_name : '' };
    }

    const queue = [];
    const queued = new Set();
    const failedAt = new Map();
    let active = 0;

    function enqueue(id, h) {
      const pref = route();
      const job = `${id}:${pref}.${h.key}`;
      if (queued.has(job) || Date.now() - (failedAt.get(job) || 0) < RETRY_MS) return;
      queued.add(job);
      queue.push([id, h, pref, job]);
      pump();
    }

    function pump() {
      while (active < PARALLEL && queue.length) {
        const [id, h, pref, job] = queue.shift();
        active++;
        lookup(id, h, pref)
          .then((v) => {
            entry(id).hubs[`${pref}.${h.key}`] = { ...v, t: Date.now() };
            storeSet(CACHE_KEY, cache);
            schedule();
          })
          .catch((e) => {
            failedAt.set(job, Date.now());
            console.warn(`[Wanderer Tweaks] Route lookup to ${h.name} failed for system`, id, e.message);
          })
          .finally(() => {
            active--;
            queued.delete(job);
            pump();
          });
      }
    }

    // Thera and Turnur routes go stale while the map sits still, so check now and then
    setInterval(() => { if (settings.hubJumps) schedule(); }, 60 * 1000);

    // ---- the chain part: wormhole jumps from Home to each system ----
    function chainDepths() {
      const home = findHomeNode();
      if (!home) return new Map();
      const adj = new Map();
      for (const [a, b] of edges()) {
        if (!adj.has(a)) adj.set(a, []);
        if (!adj.has(b)) adj.set(b, []);
        adj.get(a).push(b);
        adj.get(b).push(a);
      }
      const depth = new Map([[home.dataset.id, 0]]);
      const queueIds = [home.dataset.id];
      while (queueIds.length) {
        const id = queueIds.shift();
        for (const n of adj.get(id) || []) {
          if (depth.has(n)) continue;
          depth.set(n, depth.get(id) + 1);
          queueIds.push(n);
        }
      }
      return depth;
    }

    // ---- the boxes ----
    function tick() {
      if (!canRequest()) return;
      const hubs = HUBS.filter((h) => settings[h.setting]);
      const depths = chainDepths();
      for (const node of document.querySelectorAll('.react-flow__node[data-id]')) {
        const id = node.dataset.id;
        if (!node.querySelector('[class*="_RootCustomNode_"]')) continue;
        // On the node's wrapper, as the card clips what's outside it
        let box = node.querySelector(':scope > .wdt-hubs');
        const isKSpace = /^\d+$/.test(id) && KSPACE.has(nodeClass(node));
        if (isKSpace) hubs.forEach((h) => { if (!fresh(id, h)) enqueue(id, h); });
        const shown = isKSpace ? hubs.filter((h) => known(id, h)) : [];
        if (shown.every((h) => known(id, h).jumps == null)) {
          if (box) box.remove();
          continue;
        }
        const chain = depths.get(id); // undefined: not linked to Home
        const sig = JSON.stringify([route(), shown.map((h) => [h.key, known(id, h).jumps, known(id, h).via]), chain]);
        if (box && box.dataset.sig === sig) continue;
        if (!box) {
          box = document.createElement('div');
          box.className = 'wdt-hubs';
          node.appendChild(box);
        }
        box.dataset.sig = sig;
        box.replaceChildren(...shown.map((h) => {
          const { jumps, via } = known(id, h);
          const total = jumps == null ? null : jumps + (chain || 0);
          const item = document.createElement('span');
          item.className = `wdt-hub wdt-hub-${h.key}${total > FAR ? ' wdt-hub-far' : ''}`;
          item.textContent = total == null ? '–' : String(total);
          Object.assign(item.dataset, {
            hub: h.name,
            jumps: jumps == null ? '' : String(jumps),
            via: via || '',
            source: h.esiId ? 'gate' : 'scout',
            route: ROUTES[route()].name,
            chain: chain == null ? '' : String(chain),
          });
          return item;
        }));
      }
    }

    tooltip.register('.wdt-hub', (item) => {
      const { hub, jumps, via, source, chain, route: routeName } = item.dataset;
      const lines = [];
      if (jumps === '') {
        lines.push([`No route to ${hub}`, 'wdt-tip-id']);
        if (source === 'scout') lines.push(['None of its current wormholes lead here (EVE-Scout)', 'wdt-tip-dim']);
      } else {
        const part = source === 'gate' ? `${jumps} by gate` : `${jumps} to ${hub}${via ? ` via ${via}` : ''} (EVE-Scout)`;
        if (chain === '') {
          lines.push([`${hub}: ${jumps} jumps`, 'wdt-tip-id'], [part, 'wdt-tip-dim'], ['Not linked to Home on the map', 'wdt-tip-dim']);
        } else {
          lines.push([`${hub}: ${Number(jumps) + Number(chain)} jumps from Home`, 'wdt-tip-id'], [`${part} + ${chain} through the chain`, 'wdt-tip-dim']);
        }
        lines.push([`${routeName} route`, 'wdt-tip-dim']);
      }
      const content = document.createElement('div');
      for (const [t, cls] of lines) {
        const row = document.createElement('div');
        row.className = cls;
        row.textContent = t;
        content.appendChild(row);
      }
      return { content, side: 'top' };
    });

    return {
      tick,
      HUBS,
      ROUTES,
      stop() { document.querySelectorAll('.wdt-hubs').forEach((b) => b.remove()); },
    };
  })();

  // =====================================================================
  //  Widget (proof of concept): a window that moves and resizes like Wanderer's widgets
  // =====================================================================
  const pocWidget = (() => {
    const ID = 'wdt-widget';
    const MIN = 128;  // smallest width/height (Wanderer's own windows: MIN_WINDOW_SIZE, 100)
    const GAP = 10;   // kept clear of the container's edges, as Wanderer's SNAP_GAP
    const SNAP = 10;  // how close an edge must come to snap, as Wanderer's SNAP_THRESHOLD
    const PORTRAIT = 'https://images.evetech.net/characters/93787435/portrait?size=512';
    // Wanderer's widgets sit in its WindowManager's container (a full-size layer over the map)
    const CONTAINER = '[class*="_windowContainer_"]';
    const THEIR_WINDOW = `${CONTAINER} > .drag-handle`;

    addStyle(`
      #${ID} { position: absolute; user-select: none; pointer-events: initial; }
      #${ID} .wdt-w-header { height: 28px; min-height: 28px; max-height: 28px; }
      #${ID} .wdt-w-body { display: flex; align-items: center; justify-content: center; min-height: 0; overflow: hidden; }
      /* Fills the area, keeping the portrait's shape */
      #${ID} .wdt-w-body img { width: 100%; height: 100%; object-fit: contain; }
      /* Corner resize handles, as Wanderer's WindowManager draws them */
      #${ID} .wdt-w-corner { position: absolute; width: 15px; height: 15px; }
      #${ID} .wdt-w-corner::after {
        content: ''; position: relative; display: block; width: 5px; height: 5px; pointer-events: none;
      }
      #${ID} .wdt-w-tl { top: -7.5px; left: -7.5px; cursor: nwse-resize; }
      #${ID} .wdt-w-tr { top: -7.5px; right: -7.5px; cursor: nesw-resize; }
      #${ID} .wdt-w-bl { bottom: -7.5px; left: -7.5px; cursor: nesw-resize; }
      #${ID} .wdt-w-br { bottom: -7.5px; right: -7.5px; cursor: nwse-resize; }
      #${ID} .wdt-w-tl::after { top: 7.5px; left: 7.5px; border-left: 1px solid var(--window-corner); border-top: 1px solid var(--window-corner); }
      #${ID} .wdt-w-tr::after { top: 7.5px; right: -2.5px; border-right: 1px solid var(--window-corner); border-top: 1px solid var(--window-corner); }
      #${ID} .wdt-w-bl::after { top: 2.5px; left: 7.5px; border-left: 1px solid var(--window-corner); border-bottom: 1px solid var(--window-corner); }
      #${ID} .wdt-w-br::after { top: 2.5px; right: -2.5px; border-right: 1px solid var(--window-corner); border-bottom: 1px solid var(--window-corner); }
    `);

    let win = null; // our window element, kept across re-renders

    // Position and size, saved in the settings: { x, y, w, h }
    const rect = () => ({ x: 0, y: 0, w: 160, h: 180, ...(settings.pocWidget || {}) });

    // Keep the window inside the container, at least MIN in size
    function clampRect(r, container) {
      const cw = container.clientWidth, ch = container.clientHeight;
      const w = Math.max(MIN, Math.min(r.w, cw - 2 * GAP));
      const h = Math.max(MIN, Math.min(r.h, ch - 2 * GAP));
      return {
        w, h,
        x: Math.max(GAP, Math.min(r.x, cw - w - GAP)),
        y: Math.max(GAP, Math.min(r.y, ch - h - GAP)),
      };
    }

    // Where the window is now
    const current = () => ({
      x: parseFloat(win.style.left) || 0, y: parseFloat(win.style.top) || 0,
      w: parseFloat(win.style.width) || MIN, h: parseFloat(win.style.height) || MIN,
    });

    function apply(r) {
      Object.assign(win.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    }

    function save(r) {
      settings.pocWidget = r;
      saveSettings();
    }

    const theirZ = () => [...document.querySelectorAll(THEIR_WINDOW)].map((w) => Number(w.style.zIndex) || 0);

    // Clicking ours brings it in front of Wanderer's windows
    function bringToFront() {
      win.style.zIndex = String(Math.max(0, ...theirZ()) + 1);
    }

    // Wanderer brings a clicked window to the front by giving it its own highest z-index + 1,
    // which doesn't know about ours; so after one of theirs is clicked, step ours just below it
    function onTheirMouseDown(e) {
      const theirs = e.target.closest && e.target.closest(THEIR_WINDOW);
      if (!theirs || !win) return;
      requestAnimationFrame(() => {
        const z = Number(theirs.style.zIndex) || 0;
        if (Number(win.style.zIndex) >= z) win.style.zIndex = String(Math.max(0, z - 1));
      });
    }
    document.addEventListener('mousedown', onTheirMouseDown, true);

    // Drag (header) or resize (corner): follow the mouse until it's released
    function track(e, move) {
      e.preventDefault();
      e.stopPropagation();
      const container = win.parentElement;
      const start = { mx: e.clientX, my: e.clientY, ...current() };
      let now = current();
      const onMove = (ev) => {
        now = clampRect(move(start, ev.clientX - start.mx, ev.clientY - start.my), container);
        apply(now);
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('mouseup', onUp, true);
        save(now);
      };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('mouseup', onUp, true);
    }

    // Snapping to Wanderer's windows, as they snap to each other: an edge that comes within
    // SNAP of one of theirs either lines up with it or sits GAP away from it
    const theirRects = () => [...document.querySelectorAll(THEIR_WINDOW)].map((w) => ({
      x: parseFloat(w.style.left) || 0, y: parseFloat(w.style.top) || 0,
      w: parseFloat(w.style.width) || 0, h: parseFloat(w.style.height) || 0,
    }));
    const TARGETS = {
      left: (o) => [o.x, o.x + o.w + GAP],
      right: (o) => [o.x + o.w, o.x - GAP],
      top: (o) => [o.y, o.y + o.h + GAP],
      bottom: (o) => [o.y + o.h, o.y - GAP],
    };
    // How far the given edge should move to snap (null: nothing close enough)
    function pull(edge, value, rects) {
      let best = null;
      for (const t of rects.flatMap(TARGETS[edge])) {
        const d = t - value;
        if (Math.abs(d) < SNAP && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
      return best;
    }
    const nearer = (a, b) => (a === null ? b : b === null || Math.abs(a) <= Math.abs(b) ? a : b);

    // Dragging: move the whole window by the nearest snap on each axis
    function snapMove(r) {
      const rects = theirRects();
      const dx = nearer(pull('left', r.x, rects), pull('right', r.x + r.w, rects));
      const dy = nearer(pull('top', r.y, rects), pull('bottom', r.y + r.h, rects));
      return { ...r, x: r.x + (dx || 0), y: r.y + (dy || 0) };
    }

    // Resizing: snap only the edges being dragged, keeping the minimum size
    function snapEdges(r, edges) {
      const rects = theirRects();
      const out = { ...r };
      for (const edge of edges) {
        const right = out.x + out.w, bottom = out.y + out.h;
        const d = pull(edge, { left: out.x, right, top: out.y, bottom }[edge], rects);
        if (d === null) continue;
        if (edge === 'left' && out.w - d >= MIN) { out.x += d; out.w -= d; }
        if (edge === 'right' && out.w + d >= MIN) out.w += d;
        if (edge === 'top' && out.h - d >= MIN) { out.y += d; out.h -= d; }
        if (edge === 'bottom' && out.h + d >= MIN) out.h += d;
      }
      return out;
    }

    const DRAG = (s, dx, dy) => snapMove({ ...s, x: s.x + dx, y: s.y + dy });
    // For each corner: how the rect changes as the mouse moves by (dx, dy)
    const RESIZE = {
      tl: (s, dx, dy) => { const w = Math.max(MIN, s.w - dx), h = Math.max(MIN, s.h - dy); return snapEdges({ x: s.x + s.w - w, y: s.y + s.h - h, w, h }, ['left', 'top']); },
      tr: (s, dx, dy) => { const h = Math.max(MIN, s.h - dy); return snapEdges({ x: s.x, y: s.y + s.h - h, w: Math.max(MIN, s.w + dx), h }, ['right', 'top']); },
      bl: (s, dx, dy) => { const w = Math.max(MIN, s.w - dx); return snapEdges({ x: s.x + s.w - w, y: s.y, w, h: Math.max(MIN, s.h + dy) }, ['left', 'bottom']); },
      br: (s, dx, dy) => snapEdges({ x: s.x, y: s.y, w: Math.max(MIN, s.w + dx), h: Math.max(MIN, s.h + dy) }, ['right', 'bottom']),
    };

    function build() {
      const el = (tag, cls, props) => Object.assign(document.createElement(tag), { className: cls }, props || {});
      win = el('div', '', { id: ID });
      // Markup copied from Wanderer's Widget component
      const root = el('div', 'flex flex-col w-full h-full rounded text-gray-200 shadow-lg border border-gray-500 border-opacity-30 bg-opacity-80 bg-neutral-900');
      const header = el('div', 'wdt-w-header h-7 text-sm flex w-full bg-gray-400 bg-opacity-5 px-2 py-1 border-b border-gray-500 border-opacity-30 cursor-move select-none');
      const title = el('div', 'flex justify-between items-center w-full');
      title.append(el('span', '', { textContent: 'Glorious Leader' }));
      header.appendChild(title);
      const body = el('div', 'wdt-w-body bg-opacity-5');
      body.style.flexGrow = '1';
      body.appendChild(el('img', '', { src: PORTRAIT, alt: 'Glorious Leader', draggable: false }));
      root.append(header, body);
      win.appendChild(root);

      header.addEventListener('mousedown', (e) => { bringToFront(); track(e, DRAG); });
      for (const corner of Object.keys(RESIZE)) {
        const handle = el('div', `wdt-w-corner wdt-w-${corner}`);
        handle.addEventListener('mousedown', (e) => { bringToFront(); track(e, RESIZE[corner]); });
        win.appendChild(handle);
      }
      win.addEventListener('mousedown', bringToFront);
    }

    // Runs on every DOM change: puts the window in Wanderer's widget layer
    function ensure() {
      const container = document.querySelector(CONTAINER);
      if (!container || !container.clientWidth) return;
      if (!win) build();
      if (win.parentElement !== container) {
        container.appendChild(win);
        // First time: top centre
        let r = rect();
        if (!settings.pocWidget) r = { ...r, x: (container.clientWidth - r.w) / 2, y: GAP };
        apply(clampRect(r, container));
        bringToFront();
      }
    }

    // Keep it on-screen when the browser window is resized
    window.addEventListener('resize', () => {
      if (win && win.parentElement) apply(clampRect(current(), win.parentElement));
    });

    return {
      ensure,
      stop: () => { if (win) win.remove(); },
    };
  })();

  // =====================================================================
  //  Toolbar button: redraws the map (shown while Tree layout is on)
  // =====================================================================
  const ui = (() => {
    const BTN_ID = 'wdt-btn';
    const BTN_CLASS = 'btn bg-transparent text-gray-400 hover:text-white border-transparent hover:bg-transparent';
    // Wanderer shows either a top menu bar or (the default) a vertical bar docked on the right
    const MODES = {
      top:   { btnClass: `${BTN_CLASS} px-2`, icon: 'pi pi-sitemap text-lg', spin: 'pi pi-spin pi-spinner text-lg' },
      right: { btnClass: `${BTN_CLASS} py-2 h-auto min-h-auto`, icon: 'pi pi-sitemap', spin: 'pi pi-spin pi-spinner' },
    };

    function setBusy(busy) {
      const btn = document.getElementById(BTN_ID);
      if (!btn) return;
      const mode = MODES[btn.dataset.mode] || MODES.top;
      btn.disabled = busy;
      btn.querySelector('i').className = busy ? mode.spin : mode.icon;
      syncWaiting(btn);
    }

    // While someone else is moving systems (see tree): greyed out, but still hoverable for
    // its tooltip, which a disabled button isn't in every browser
    addStyle(`#${BTN_ID}[aria-disabled="true"] { opacity: 0.35; cursor: not-allowed; }`);
    function syncWaiting(btn) {
      const wait = !tree.isRunning() && tree.othersMoving();
      if ((btn.getAttribute('aria-disabled') === 'true') === wait) return;
      if (wait) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
      if (tooltip.owner() === btn) tooltip.hide(); // its text just changed
    }

    const visible = (el) => !!el && el.getClientRects().length > 0;

    // Where the button belongs right now: { mode, parent, before }
    function findSlot() {
      // Right bar: in its bottom group, between "Map user settings" (the cog) and the K-space
      // highlight toggle. The bar has no usable class, so find the group from its "Switch to
      // menu" icon, which only the right bar uses: its nearest ancestor that holds the cog.
      const minimize = document.querySelector('.pi-window-minimize');
      let group = minimize;
      while (group && group !== document.body && !group.querySelector('.pi-cog')) group = group.parentElement;
      if (group && group !== document.body && visible(group)) {
        // The cog button's outermost wrapper in the group; the button goes after it
        let item = group.querySelector('.pi-cog');
        while (item.parentElement !== group) item = item.parentElement;
        return { mode: 'right', parent: group, before: item.nextSibling };
      }
      // Top menu: just left of the search button
      const search = document.querySelector('nav .pi-search');
      const sb = search && search.closest('button');
      if (visible(sb)) return { mode: 'top', parent: sb.parentNode, before: sb };
      return null;
    }

    function redraw() {
      tooltip.hide();
      if (!tree.isRunning() && !tree.othersMoving()) tree.redraw(setBusy);
    }

    // Runs on every DOM change: adds the button, and moves it when the user switches between
    // the top menu and the right bar
    function ensureButton() {
      let btn = document.getElementById(BTN_ID);
      const slot = findSlot();
      if (!slot) return;
      if (btn) syncWaiting(btn);
      if (btn && btn.dataset.mode === slot.mode && btn.parentNode === slot.parent) return;
      if (slot.before === btn) slot.before = btn.nextSibling;
      if (!btn) {
        btn = document.createElement('button');
        btn.id = BTN_ID;
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Redraw map');
        btn.innerHTML = '<i></i>';
        btn.addEventListener('click', redraw);
      }
      btn.dataset.mode = slot.mode;
      btn.className = MODES[slot.mode].btnClass;
      slot.parent.insertBefore(btn, slot.before);
      setBusy(tree.isRunning());
      syncWaiting(btn);
    }

    tooltip.register(`#${BTN_ID}`, (btn) => {
      if (btn.disabled) return null;
      const side = btn.dataset.mode === 'right' ? 'left' : 'bottom';
      if (btn.getAttribute('aria-disabled') === 'true') {
        return { content: tooltip.text('Someone else is moving systems: Redraw waits until they stop'), side };
      }
      const variant = (tree.LAYOUTS[settings.treeVariant] || tree.LAYOUTS.normal).name;
      return { content: tooltip.text(`Redraw map (${variant})`), side };
    });

    return { ensureButton };
  })();

  // =====================================================================
  //  Settings: a "Wanderer Tweaks" tab in Wanderer's "Map user settings" dialog
  // =====================================================================
  const settingsTab = (() => {
    const TAB_ID = 'wdt-tab';
    const PANEL_ID = 'wdt-panel';
    const HOMEPAGE = 'https://github.com/fubbleskag/wanderer-tweaks';
    // The dialog is React-owned. We only add our own <li> and panel; which tab is open is
    // kept on our <li> alone (p-tabview-selected), and CSS :has() hides Wanderer's panel
    // and un-highlights its selected tab while ours is open.
    const OPEN = `.vertical-tabs-container:has(#${TAB_ID}.p-tabview-selected)`;
    const THEIR_TAB = `${OPEN} .p-tabview-nav li.p-tabview-selected:not(#${TAB_ID})`;
    addStyle(`
      /* scrollbar-gutter keeps room for the scrollbar, so it never covers the checkboxes */
      #${PANEL_ID} { display: none; overflow: auto; max-height: 100%; scrollbar-gutter: stable; padding-right: 14px; }
      ${OPEN} #${PANEL_ID} { display: block; }
      ${OPEN} .p-tabview-panels > :not(#${PANEL_ID}) { display: none !important; }
      ${THEIR_TAB} { background-color: var(--surface-card); border-right-color: var(--surface-hover); }
      ${THEIR_TAB}:hover { background-color: var(--surface-hover); border-right-color: var(--surface-100); }
      ${THEIR_TAB}.color-warn { background-color: rgba(202, 138, 4, 0.05); border-right-color: rgba(202, 138, 4, 0.2); }
      ${THEIR_TAB} .p-tabview-nav-link { color: var(--gray-400); font-weight: 400; }

      #${PANEL_ID} .wdt-set-list { display: flex; flex-direction: column; gap: 6px; padding-bottom: 4px; }
      #${PANEL_ID} .wdt-set-head { margin-bottom: 2px; }
      #${PANEL_ID} .wdt-set-head:not(:first-child) { margin-top: 12px; }
      #${PANEL_ID} .wdt-set-foot {
        margin-top: 14px; padding-top: 8px; border-top: 1px solid var(--surface-border);
        color: var(--gray-400); font-size: 11px;
      }
      #${PANEL_ID} .wdt-set-foot a { color: var(--primary-color); }
      #${PANEL_ID} .wdt-set-sub { display: flex; flex-direction: column; gap: 8px; }
      #${PANEL_ID} .wdt-set-sub .p-dropdown { min-width: 9rem; }
      #${PANEL_ID} .wdt-set-subopts { display: flex; flex-direction: column; gap: 8px; padding-left: 12px; margin-bottom: 2px; }
      #${PANEL_ID} .wdt-set-subopts .p-dropdown { min-width: 9rem; }
      #${PANEL_ID} .wdt-set-hubs { display: flex; flex-wrap: wrap; gap: 8px 16px; }

      /* PrimeReact checkbox markup, sized like Wanderer's (WdCheckbox size "m") */
      .wdt-cb { position: relative; display: inline-flex; width: 16px; height: 16px; }
      .wdt-cb .p-checkbox-input {
        appearance: none; position: absolute; inset: 0; width: 100%; height: 100%;
        margin: 0; padding: 0; opacity: 0; z-index: 1; cursor: pointer;
      }
      .wdt-cb .p-checkbox-box { width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; }
      .wdt-cb .p-checkbox-icon { width: 10px; height: 10px; }
      /* size "xs", as in Wanderer's option grids (e.g. Notification > Scopes) */
      .wdt-cb.wdt-cb-xs, .wdt-cb.wdt-cb-xs .p-checkbox-box { width: 14px; height: 14px; }
      .wdt-cb.wdt-cb-xs .p-checkbox-icon { width: 9px; height: 9px; }

      /* PrimeReact dropdown markup; the option list is our own element on <body> */
      .wdt-dd { cursor: pointer; }
      .wdt-dd .p-dropdown-trigger svg { width: 14px; height: 14px; }
      .wdt-dd-panel { position: fixed; z-index: 100000; }
    `);
    const CHECK_SVG =
      '<svg class="p-icon p-checkbox-icon" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
      '<path d="M2.5 7.5l3 3 6-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    // Settings tab switches under "Other", in display order. (The Redraw map button is always
    // there; its group only holds its options.)
    const OTHER_FEATURES = [
      { key: 'sigSort', title: 'Sort info column by temp name' },
      { key: 'sigTooltip', title: 'Detailed signature tooltips' },
      { key: 'unsplashed', title: 'Show unsplashed holes as text' },
      { key: 'selectHome', title: 'Auto-select home on load' },
      { key: 'autoCenter', title: 'Center map on current system' },
      { key: 'leaderWidget', title: 'Praise Habibi' },
      { key: 'boldSelected', title: 'Highlight selected system' },
      { key: 'edgeStyle', title: 'Tripwire-style connections' },
      { key: 'secHighlight', title: 'Clearer high/low-sec highlight' },
      { key: 'hubJumps', title: 'Show jumps from Home', sub: () => hubOptions() },
    ];
    const LEFT_OPTIONS = [
      ['treeLeftNull', 'Null-sec'],
      ['treeLeftHigh', 'High-sec'],
      ['treeLeftLow', 'Low-sec'],
    ];

    function el(tag, props, children) {
      const n = document.createElement(tag);
      Object.assign(n, props || {});
      (children || []).forEach((c) => n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
      return n;
    }

    // A checkbox using PrimeReact's markup, so Wanderer's theme styles it
    function checkbox(checked, onChange, small) {
      const input = el('input', { type: 'checkbox', className: 'p-checkbox-input', checked });
      const box = el('div', { className: 'p-checkbox-box' });
      const root = el('div', { className: `p-checkbox p-component wdt-cb${small ? ' wdt-cb-xs' : ''}` }, [input, box]);
      const paint = () => {
        root.classList.toggle('p-highlight', input.checked);
        box.classList.toggle('p-highlight', input.checked);
        box.innerHTML = input.checked ? CHECK_SVG : '';
      };
      input.addEventListener('change', () => { paint(); onChange(input.checked); });
      paint();
      return el('div', { className: 'flex items-center' }, [root]);
    }

    // A row laid out like Wanderer's own settings (its PrettySwitchbox)
    function switchRow(label, checked, onChange) {
      return el('label', { className: 'grid grid-cols-[auto_1fr_auto] items-center' }, [
        el('span', { className: 'text-[var(--gray-200)] text-[13px] select-none', textContent: label }),
        el('div', { className: 'border-b-2 border-dotted border-[#3f3f3f] h-px mx-3' }),
        checkbox(checked, onChange),
      ]);
    }

    // A small labelled checkbox, as in Wanderer's option grids (WdCheckbox size "xs")
    function smallCheckbox(label, checked, onChange) {
      return el('label', { className: 'flex items-center' }, [
        checkbox(checked, onChange, true),
        el('span', { className: 'select-none ml-1 text-xs text-stone-400', textContent: label }),
      ]);
    }

    // A dropdown using PrimeReact's markup, so Wanderer's theme styles it.
    // options: [[value, label]]
    const CHEVRON_SVG =
      '<svg class="p-icon p-dropdown-trigger-icon" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
      '<path d="M2.5 5l4.5 4.5L11.5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    let openList = null; // { panel, close }

    function dropdown(options, value, onChange) {
      const label = el('span', { className: 'p-dropdown-label p-inputtext' });
      const trigger = el('div', { className: 'p-dropdown-trigger' });
      trigger.innerHTML = CHEVRON_SVG;
      const root = el('div', { className: 'p-dropdown p-component p-inputwrapper p-inputwrapper-filled text-sm wdt-dd', tabIndex: 0 }, [label, trigger]);
      root.setAttribute('role', 'combobox');
      const show = () => { label.textContent = (options.find(([v]) => v === value) || options[0])[1]; };
      show();

      function close() {
        if (!openList) return;
        openList.panel.remove();
        document.removeEventListener('mousedown', outside, true);
        document.removeEventListener('keydown', onKey, true);
        root.classList.remove('p-focus', 'p-dropdown-open');
        openList = null;
      }
      function outside(e) {
        if (!openList.panel.contains(e.target) && !root.contains(e.target)) close();
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
      }
      function open() {
        if (openList) { const same = openList.root === root; openList.close(); if (same) return; }
        const items = el('ul', { className: 'p-dropdown-items' });
        items.setAttribute('role', 'listbox');
        for (const [v, text] of options) {
          const li = el('li', { className: `p-dropdown-item${v === value ? ' p-highlight' : ''}`, textContent: text });
          li.setAttribute('role', 'option');
          li.setAttribute('aria-selected', String(v === value));
          li.addEventListener('click', () => {
            value = v;
            show();
            close();
            onChange(v);
          });
          items.appendChild(li);
        }
        const panel = el('div', { className: 'p-dropdown-panel p-component wdt-dd-panel' }, [
          el('div', { className: 'p-dropdown-items-wrapper' }, [items]),
        ]);
        const r = root.getBoundingClientRect();
        panel.style.left = `${r.left}px`;
        panel.style.top = `${r.bottom + 2}px`;
        panel.style.minWidth = `${r.width}px`;
        document.body.appendChild(panel);
        root.classList.add('p-focus', 'p-dropdown-open');
        openList = { panel, close, root };
        document.addEventListener('mousedown', outside, true);
        document.addEventListener('keydown', onKey, true);
      }
      root.addEventListener('click', open);
      root.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
      return root;
    }

    // A label, dotted line and control, as in Wanderer's dropdown settings
    function controlRow(label, control) {
      return el('div', { className: 'grid grid-cols-[auto_1fr_auto] items-center' }, [
        el('label', { className: 'select-none text-xs text-stone-300', textContent: label }),
        el('div', { className: 'mx-3 h-px border-b-2 border-dotted border-[#3f3f3f]' }),
        control,
      ]);
    }

    // Section header, as in Wanderer's Notification tab ("KILLS")
    function sectionHead(label) {
      return el('div', { className: 'flex items-center gap-3 wdt-set-head' }, [
        el('span', { className: 'text-[0.7rem] uppercase tracking-wider text-stone-500', textContent: label }),
        el('div', { className: 'h-px flex-1 bg-stone-700/70' }),
      ]);
    }

    // Show jumps from Home: a checkbox per hub, and the kind of route
    function hubOptions() {
      const update = () => { saveSettings(); schedule(); };
      // Own CSS for the row: Wanderer's stylesheet has only the Tailwind classes it uses
      // itself, and grid-cols-4 isn't one of them
      const hubs = el('div', { className: 'wdt-set-hubs' },
        hubJumps.HUBS.map((h) => smallCheckbox(h.name, !!settings[h.setting], (on) => {
          settings[h.setting] = on;
          update();
        })));
      const routes = dropdown(
        Object.entries(hubJumps.ROUTES).map(([key, r]) => [key, r.name]),
        settings.hubRoute,
        (key) => { settings.hubRoute = key; update(); },
      );
      return [hubs, controlRow('Route:', routes)];
    }

    function buildPanel() {
      if (openList) openList.close();
      const panel = el('div', { id: PANEL_ID, className: 'p-tabview-panel' });
      panel.setAttribute('role', 'tabpanel');
      const list = el('div', { className: 'wdt-set-list' });

      // ---- Redraw map: options for the toolbar button ----
      list.appendChild(sectionHead('Redraw map'));
      const spacing = dropdown(
        Object.entries(tree.LAYOUTS).map(([key, layout]) => [key, layout.name]),
        settings.treeVariant,
        (key) => { settings.treeVariant = key; saveSettings(); },
      );
      const grid = el('div', { className: 'grid grid-cols-3 gap-x-4 gap-y-2' },
        LEFT_OPTIONS.map(([key, name]) => smallCheckbox(name, !!settings[key], (on) => {
          settings[key] = on;
          saveSettings();
        })));
      list.appendChild(el('div', { className: 'wdt-set-sub' }, [
        controlRow('Spacing:', spacing),
        el('div', { className: 'flex flex-col gap-2' }, [
          el('span', { className: 'text-xs text-stone-300', textContent: 'Pin to the left:' }),
          grid,
        ]),
      ]));

      // ---- Other ----
      list.appendChild(sectionHead('Other'));
      for (const f of OTHER_FEATURES) {
        list.appendChild(switchRow(f.title, !!settings[f.key], (on) => setFeature(f.key, on)));
        // Its options, underneath
        if (f.sub) list.appendChild(el('div', { className: 'wdt-set-subopts' }, f.sub()));
      }

      // ---- Footer: version and link ----
      const link = el('a', { href: HOMEPAGE, target: '_blank', rel: 'noopener', textContent: 'GitHub' });
      list.appendChild(el('div', { className: 'wdt-set-foot' }, [`Wanderer Tweaks v${VERSION} by fubbleskag - `, link]));

      panel.appendChild(list);
      return panel;
    }

    function setOpen(tabView, open) {
      const li = tabView.querySelector(`#${TAB_ID}`);
      if (!li) return;
      if (open) {
        // Rebuild so it shows the current values
        const old = tabView.querySelector(`#${PANEL_ID}`);
        if (old) old.replaceWith(buildPanel());
      }
      li.classList.toggle('p-tabview-selected', open);
      li.classList.toggle('p-highlight', open);
      li.firstChild.setAttribute('aria-selected', String(open));
    }

    function onNavClick(e) {
      const li = e.target.closest('li');
      const tabView = li && li.closest('.vertical-tabs-container');
      if (!tabView) return;
      if (li.id === TAB_ID) e.preventDefault();
      setOpen(tabView, li.id === TAB_ID);
    }

    function findTabView() {
      for (const t of document.querySelectorAll('.p-dialog .p-dialog-title')) {
        if (text(t) !== 'Map user settings') continue;
        const tv = t.closest('.p-dialog').querySelector('.vertical-tabs-container');
        if (tv) return tv;
      }
      return null;
    }

    // Runs on every DOM change: adds the tab whenever the dialog is open
    function ensure() {
      const tabView = findTabView();
      if (!tabView) return;
      const nav = tabView.querySelector('ul.p-tabview-nav');
      const panels = tabView.querySelector('.p-tabview-panels');
      if (!nav || !panels) return;
      if (!nav.querySelector(`#${TAB_ID}`)) {
        const link = el('a', { className: 'p-tabview-nav-link', href: '#' }, [
          el('span', { className: 'p-tabview-title', textContent: 'Wanderer Tweaks' }),
        ]);
        link.setAttribute('role', 'tab');
        link.setAttribute('aria-selected', 'false');
        const li = el('li', { id: TAB_ID, className: 'p-unselectable-text' }, [link]);
        li.setAttribute('role', 'presentation');
        // Just above Server Settings (the first yellow tab), else at the end
        const before = nav.querySelector(':scope > li.color-warn') || nav.querySelector(':scope > .p-tabview-ink-bar');
        nav.insertBefore(li, before);
        nav.addEventListener('click', onNavClick, true);
      }
      if (!panels.querySelector(`:scope > #${PANEL_ID}`)) panels.appendChild(buildPanel());
    }

    return { ensure };
  })();

  // =====================================================================
  //  Wiring
  // =====================================================================
  function setFeature(key, on) {
    settings[key] = on;
    saveSettings();
    if (!on) {
      if (key === 'sigSort') sigSort.stop();
      if (key === 'sigTooltip') sigTip.stop();
      if (key === 'unsplashed') unsplashed.stop();
      if (key === 'selectHome') selectHome.stop();
      if (key === 'autoCenter') autoCenter.stop();
      if (key === 'leaderWidget') pocWidget.stop();
      if (key === 'boldSelected') boldSelected.stop();
      if (key === 'edgeStyle') edgeStyle.stop();
      if (key === 'secHighlight') secHighlight.stop();
      if (key === 'hubJumps') hubJumps.stop();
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
      settingsTab.ensure();
      if (settings.leaderWidget) pocWidget.ensure();
      if (settings.sigSort) sigSort.tick();
      if (settings.sigTooltip) sigTip.tick();
      if (settings.unsplashed) unsplashed.tick();
      if (settings.autoCenter) autoCenter.tick();
      if (settings.boldSelected) boldSelected.tick();
      if (settings.edgeStyle) edgeStyle.tick();
      if (settings.secHighlight) secHighlight.tick();
      if (settings.hubJumps) hubJumps.tick();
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
