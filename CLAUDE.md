# Wanderer Tweaks: development notes

A single userscript, `wanderer-tweaks.user.js`, for the Wanderer wormhole mapper (EVE Online). It has four toggleable features and a settings UI. `README.md` is written for end users (corp members); this file is for development.

There is no build step, no dependencies and no tests. The script is installed straight from the raw GitHub URL.

## Features

| Key | Feature | Summary |
|---|---|---|
| `sigSort` | Sort signatures by temp name | When the Signatures **Info** column is sorted, rows are ordered by temp name (natural order). Unnamed wormholes come next, then other sites. Unnamed rows stay at the bottom in both directions. |
| `unsplashed` | Unsplashed holes as text | The coloured pills under systems become labelled boxes (`C4`, `H`, `N`, `?` …) in the same colour. |
| `selectHome` | Select Home on load | Selects the **Home**-status system when a map loads, or when switching maps. |
| `treeLayout` | Tree layout | **Redraw map** lays the chain out left-to-right from Home. Siblings are ordered by temp name, and null-sec neighbours of Home go on its left. Two variants: Normal (row spacing 75) and Compact (60). |

The UI is a wrench button inserted before the toolbar's search button. Its menu has **Redraw map** (only while treeLayout is on) and **Settings**. Settings are stored under `wanderer-tweaks-settings`: in GM storage, with `localStorage` as a fallback.

`@match` lists only the public instance, `wanderer.ltd`, which is also used for testing. Self-hosted instances, including the corp's, are deliberately **not** in `@match`, so private domains stay out of this public repo. Users of those instances add a user match in their userscript manager instead (see the README). Don't add private domains to the script or the docs.

## The target app

- Phoenix LiveView on the server. The map is a React component in `#mapper` (`phx-hook="Mapper"`, `phx-update="ignore"`).
- The map uses **React Flow**. Windows and tables use **PrimeReact** (`p-datatable`, `p-dialog`).
- Map data arrives over the LiveView websocket, so the HTML has no map JSON. `data-phx-session` holds signed tokens, not data.
- **CSS-module class names are hashed**, and the hash changes between builds. Always match the stable prefix, e.g. `[class*="_RootCustomNode_"]`. React Flow's own classes (`react-flow__node`, `selected`, `nopan`) are not hashed.
- The official REST API needs a map API token. We don't have admin access, so everything works from the page.

### DOM hooks

| What | Selector / source |
|---|---|
| Map node | `.react-flow__node[data-id="<solar_system_id>"]` |
| Node position | inline `style.transform: translate(Xpx, Ypx)` |
| Home system | node containing `[class*="_eve-system-status-home_"]` |
| Draggable (not locked) | node has class `nopan` |
| Node name (temp name, or system name if none) | `[class*="_classSystemName_"]` |
| Line under the name | `[class*="_BottomRow_"] > div` |
| Class / security | `[class*="_classTitle_"]`: `C4`, `T`, or a number like `-0.1` |
| Edges | `.react-flow__edge` with `aria-label="Edge from A to B"` (fallback: `data-testid="rf__edge-A_B"`) |
| Unsplashed pills | `[class*="_Unsplashed_"] > svg > g > rect` (rect 1 = type colour, optional rect 2 = marker). `[class*="_Unsplashed--right"]` is right-aligned. |
| Signatures table | `[data-window-id="system_signatures_window"] table.p-datatable-table` |
| Sort state | `th[aria-sort]`; column title in `.p-column-title` |
| Temp name in a signature row | `span[class~="text-[12px]"]` inside the Info cell |
| Toolbar anchor | `nav .pi-search` → its `button` |

### React internals (tree layout)

- Get a DOM element's fiber with the key that starts with `__reactFiber$`.
- Walking up `.return` from `.react-flow` reaches the component whose props include `onNodesChange` / `onNodeDragStop`.
- Node data comes from `props.nodes`, or by walking up from the node's own fiber.
- The temp name is read from `data.temporary_name`, then `temporaryName`, then `system.temporary_name`. **This field name is unconfirmed.** If it isn't found, the script uses the displayed name, but only when that is all digits.
- This **requires page-context injection**: `@inject-into page` (Violentmonkey) and `@sandbox raw` (Tampermonkey). Keep both.

## How the features work

- **sigSort:** never moves React's `<tr>`s. While active, the table gets `wd-ss-active`, which switches rows to CSS grid. Column widths are measured just before activating and stored in `--wd-ss-cols`, with Info as `minmax(0,1fr)`. Each row gets a CSS `order`. Rows need `margin: 0 !important` (Tailwind `my-2`). Widths are only measured on activation.
- **unsplashed:** hides the SVG with CSS and appends a separate `.wd-uns` box. The label comes from `var(--eve-wh-type-color-*)`; a hard-coded hex fill (seen `#833ca4`) shows as `?`. The second rect (seen `#d8b4fe`, `#a153ac`) becomes a corner dot, **meaning unknown**. The box is only rebuilt when the SVG's `innerHTML` changes (cached in `data-wd-uns-sig`).
- **selectHome:** waits for the Home node, then about 600 ms for the map to settle. It dispatches pointer/mouse down/up/click, falling back to focus + Enter. Re-runs when `location.pathname` changes; gives up after 30 s.
- **treeLayout:**
  - Builds a breadth-first tree from Home.
  - Siblings: temp names first (natural order), then the rest by current y, then x.
  - Home's neighbours whose class is in `LEFT_OF_HOME` (`['null']`, security ≤ 0.0) are mirrored to the left.
  - Each parent is centred on its children. `x = home.x ± depth*180` and `y` comes from the row × siblingStep. Positions snap to the 15-unit grid, and Home stays where it is.
  - Moves call `props.onNodesChange([{type:'position',…}])` and `props.onNodeDragStop(evt, node, [node])`, 120 ms apart. Wanderer saves each one like a manual drag.
  - If the first move doesn't stick, it stops and alerts. Locked and unconnected systems are skipped.
  - Re-selects Home afterwards.
  - No confirmation and no undo; both were removed on purpose.

## Pitfalls (learned the hard way)

1. **Don't reorder or replace React-owned DOM.** Add sibling elements, or use CSS (`order`, `display:none`).
2. **Synthetic mouse drags don't work for moving nodes.** React Flow auto-pans near the edge of the view, which scrambled a test map. Call the React Flow handlers directly instead.
3. Match hashed class names by prefix.
4. **Don't let the observer see our own changes.** The shared MutationObserver only watches `childList`, `characterData` and the attributes `aria-sort` and `fill`. Our `style`/`class`/`data-*` changes don't retrigger it. Work is throttled to one pass per animation frame (`schedule()`).
5. A node card is about 130 × 34 map units. Unsplashed labels hang about 14–16 units below it. A vertical tree layout was tried and dropped.
6. When deleting code, check for dangling references. Removing `fire()` once broke `clickNode()`.

## Releasing

- **Pre-release:** nobody has installed the script yet. Keep `@version` at **1.0** and don't bump it until the script is shared with the corp. After that, follow the rules below.
- Change the code, **bump `@version`**, push to `main`. Managers check `@updateURL` roughly daily, and raw GitHub URLs can be cached for a few minutes.
- **Never change `@name` or `@namespace`.** Managers use them to recognise the script.
- The `VERSION` fallback in the code (`'1.0'`) is only used when `GM_info` isn't available.

## Userscript manager notes

- Recommend **Tampermonkey** to users. Violentmonkey stable is MV2, which current Chrome no longer runs. The author uses Violentmonkey.
- Chrome needs **Allow User Scripts** turned on in the extension's details page.
- In Safari's "Userscripts" app, GM APIs aren't available in page mode, so settings fall back to per-site `localStorage`.

## Testing checklist (manual, after any change)

- **Signatures:** sort Info ascending and descending. Temp names should be in numeric order with unnamed at the bottom, columns aligned and no gaps between rows. Sorting another column should bring back the normal table.
- **Unsplashed:** labels show under systems; turning the feature off brings back the pills.
- **Home:** after a reload, Home is selected.
- **Tree:** test Redraw (Normal and Compact) on a **test map on wanderer.ltd first**, never on the corp map. Check the null-sec exit is on the left, siblings are in temp-name order, and Home is re-selected.
- **Settings:** toggles apply immediately and survive a reload.
- **Console:** no uncaught errors. Messages are prefixed `[Wanderer Tweaks]`.

## Open items

- [ ] Test in Tampermonkey on Chrome: button, settings, Redraw (an alert about internals means page injection failed), settings persistence, Home on load.
- [ ] Confirm the temp-name field: log `nodeObject(id).data` once.
- [ ] Find out what the unsplashed marker colours (`#d8b4fe`, `#a153ac`) and the `#833ca4` fill mean, and label them properly.
- [ ] The settings panel text says settings are "saved with the script in Violentmonkey". Make it manager-neutral.
- [ ] Optional: a CHANGELOG, and a GitHub Action that checks `@version` was bumped.
