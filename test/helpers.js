// Loads the userscript into a fresh jsdom page, with stand-ins for the browser features
// jsdom lacks, and fixtures that copy Wanderer's markup.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'wanderer-tweaks.user.js'), 'utf8');
const STORE_KEY = 'wanderer-tweaks-settings';

// gm: functions to provide as userscript manager APIs, e.g. { GM_xmlhttpRequest }
// store: other stored values, as { key: value }
function load(html, { settings, rect, gm = {}, store = {} } = {}) {
  const dom = new JSDOM(`<!DOCTYPE html><body>${html}</body>`, {
    url: 'https://wanderer.ltd/',
    runScripts: 'outside-only',
  });
  const w = dom.window;
  const d = w.document;
  if (settings) w.localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, JSON.stringify(v));
  Object.assign(w, gm);

  // jsdom has no layout: treat attached elements as visible, give everything one rect
  w.Element.prototype.getClientRects = function () { return this.isConnected ? [{}] : []; };
  const r = rect || { left: 1000, top: 60, width: 40, height: 40 };
  w.Element.prototype.getBoundingClientRect = function () {
    return { ...r, right: r.left + r.width, bottom: r.top + r.height };
  };
  // Browser APIs jsdom doesn't have
  w.CSS = { escape: (s) => String(s) };
  w.PointerEvent = w.MouseEvent;
  const alerts = [];
  w.alert = (m) => alerts.push(m);
  const errors = [];
  w.addEventListener('error', (e) => errors.push(e.message));

  // Track the script's timers so close() can cancel them; otherwise they fire after the
  // page is closed and jsdom throws. (jsdom's own animation frames, from its
  // pretendToBeVisual option, have the same problem, so we supply our own.)
  const pending = [];
  for (const [set, clear] of [['setTimeout', 'clearTimeout'], ['setInterval', 'clearInterval']]) {
    const orig = w[set].bind(w);
    const cancel = w[clear].bind(w);
    w[set] = (...args) => { const id = orig(...args); pending.push(() => cancel(id)); return id; };
  }
  w.requestAnimationFrame = (cb) => w.setTimeout(() => cb(Date.now()), 16);
  w.cancelAnimationFrame = (id) => w.clearTimeout(id);

  w.eval(SCRIPT);
  return {
    w, d, alerts, errors,
    tick: (ms = 50) => new Promise((res) => setTimeout(res, ms)),
    saved: () => JSON.parse(w.localStorage.getItem(STORE_KEY) || '{}'),
    hover: (el) => el.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true })),
    leave: (el) => el.dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true, relatedTarget: d.body })),
    close: () => { pending.forEach((cancel) => cancel()); w.close(); },
  };
}

// Give an element a fake React fiber whose parent component has these props
function fakeFiber(el, props) {
  el['__reactFiber$test'] = { type: 'div', memoizedProps: {}, return: { type: function Component() {}, memoizedProps: props, return: null } };
}

// Give an element a chain of fake React fibers: its parent has the first props, that one's
// parent the next, and so on
function fiberChain(el, ...propsList) {
  let parent = null;
  for (const props of propsList.reverse()) parent = { type: function Component() {}, memoizedProps: props, return: parent };
  el['__reactFiber$test'] = { type: 'tr', memoizedProps: {}, return: parent };
}

// ---- fixtures ----

// A button inside Wanderer's tooltip wrapper
const tt = (icon) => `<div class="_WdTooltipWrapperRoot_10ksn_2"><div><button class="btn"><i class="${icon}"></i></button></div></div>`;

// Wanderer's right bar (RightBar.tsx). It has no class name of its own on the page.
const rightBar = (withTopGroup = true) => `<div class="w-full h-full flex flex-col">
  <div class="top">${withTopGroup ? `${tt('pi pi-user-plus')}<div class="col">${tt('pi pi-search')}${tt('pi pi-hashtag')}${tt('pi pi-book')}</div>` : ''}</div>
  <div class="bottom">${tt('pi pi-cog')}${tt('hero-cloud')}${tt('pi pi-window-minimize')}</div></div>`;

// Wanderer's top menu
const topMenu = () => '<nav><div class="navbtns"><button class="btn"><i class="pi pi-search text-lg"></i></button></div></nav>';

// The "Map user settings" dialog (MapSettings.tsx: PrimeReact Dialog with a vertical TabView)
const settingsDialog = () => {
  const li = (t, extra = '') => `<li class="p-unselectable-text ${extra}" role="presentation"><a class="p-tabview-nav-link" role="tab"><span class="p-tabview-title">${t}</span></a></li>`;
  return `<div class="p-dialog"><div class="p-dialog-header"><div class="p-dialog-title">Map user settings</div></div><div class="p-dialog-content">
    <div class="p-tabview p-component vertical-tabs-container"><div class="p-tabview-nav-container"><div class="p-tabview-nav-content"><ul class="p-tabview-nav">
    ${li('Common', 'p-tabview-selected p-highlight')}${li('Systems')}${li('Server Settings', 'color-warn')}<li class="p-tabview-ink-bar"></li>
    </ul></div></div><div class="p-tabview-panels"><div class="p-tabview-panel" id="common-panel">Common content</div></div></div></div></div>`;
};

// An unsplashed pill group, as UnsplashedSignatureColumn.tsx draws it
const pill = (fill, markers = '') => `<g><rect y="1" width="13" height="4" rx="2" fill="${fill}"></rect>${markers}</g>`;
const timeMarker = (c) => `<rect x="4" width="5" height="6" rx="1" fill="${c}"></rect>`;
const massMarker = (c) => `<rect x="0" width="5" height="6" rx="1" fill="${c}"></rect>`;
const unsplashed = (pills) => `<div class="_Unsplashed_abc12"><svg>${pills.join('')}</svg></div>`;

// The Signatures window's table (SystemSignaturesContent.tsx, a PrimeReact DataTable) with
// these column titles and one empty row per signature
const sigTable = (cols, count) => `<div data-window-id="system_signatures_window"><div class="p-datatable p-component">
  <table class="p-datatable-table" role="table"><thead class="p-datatable-thead"><tr>${cols.map((c) =>
    `<th><div class="p-column-header-content"><span class="p-column-title">${c}</span></div></th>`).join('')}</tr></thead>
  <tbody class="p-datatable-tbody">${'<tr role="row">'.concat(cols.map(() => '<td></td>').join(''), '</tr>').repeat(count)}</tbody></table></div></div>`;

// Wanderer's own signature tooltip, as WdTooltip puts it on <body>
const theirSigTip = () => '<div id="their-tip" class="_tooltip_3jf1a absolute px-2 py-1 bg-stone-900/95 text-slate-50">AB-123</div>';

// One connection as React Flow and Wanderer's SolarSystemEdge.tsx draw it: a back path
// (time and type classes), a front path (mass, frigate and type classes) and a click path.
// back/front: extra class names, e.g. edge('1', '2', { back: ['time1'], front: ['MassHalf'] })
const edge = (a, b, { back = [], front = [] } = {}) => {
  const cls = (names) => names.map((n) => ` _${n}_9xk2p`).join('');
  return `<g class="react-flow__edge react-flow__edge-floating" aria-label="Edge from ${a} to ${b}">
    <path id="back_${a}_${b}" class="_EdgePathBack_9xk2p${cls(back)}" d="M0,0"></path>
    <path id="front_${a}_${b}" class="_EdgePathFront_9xk2p${cls(front)}" d="M0,0"></path>
    <path id="${a}_${b}" class="_ClickPath_9xk2p" d="M0,0"></path></g>`;
};

module.exports = { load, fakeFiber, fiberChain, sigTable, theirSigTip, tt, rightBar, topMenu, settingsDialog, pill, timeMarker, massMarker, unsplashed, edge };
