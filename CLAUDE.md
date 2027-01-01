# Wanderer Tweaks: development notes

A single userscript, `wanderer-tweaks.user.js`, for the Wanderer wormhole mapper (EVE Online). It has four toggleable features and a settings UI. `README.md` is written for end users (corp members); this file is for development.

There is no build step, and the script itself has no dependencies; it's installed straight from the raw GitHub URL. Automated tests live in `test/` (see Development workflow).

## Features

| Key | Settings label | Summary |
|---|---|---|
| `sigSort` | Sort info column by temp name | When the Signatures **Info** column is sorted, rows are ordered by temp name (natural order). Unnamed wormholes come next, then other sites. Unnamed rows stay at the bottom in both directions. |
| `sigTooltip` | Detailed signature tooltips | Hovering a Signatures row shows every detail, whichever columns are shown, in drawers like the System Info widget's, instead of Wanderer's one-line tooltip. Fixed width. |
| `unsplashed` | Show unsplashed holes as text | The coloured pills under systems become labelled boxes (`C4`, `H`, `N`, `?` …) in the same colour. |
| `selectHome` | Auto-select home on load | Selects the **Home**-status system when a map loads, or when switching maps. |
| `leaderWidget` | Praise Habibi | A window in Wanderer's widget layer showing a character portrait (proof of concept). Moves, resizes and snaps like Wanderer's own windows. |
| `autoCenter` | Center map on current system | When the followed (else main) character changes system, pans the map to centre that system, keeping the zoom. |
| — | Redraw map (always on) | The toolbar button lays the chain out left-to-right from Home. Siblings: named J-space by temp name, unnamed J-space by class, then high-, low-, null-sec. Neighbours of Home whose kind is ticked under "Pin to the left:" go on its left: `treeLeftNull` (default on), `treeLeftHigh`, `treeLeftLow`. Three variants: Loose (every end system has a row of its own, rows 75 apart), Normal (the same, 60 apart; the default) and Compact (rows 60 apart, tight packing: short branches tuck in beside long ones). There's no on/off switch: the button is always there (a saved `treeLayout` from older versions is ignored). |
| `boldSelected` | Highlight selected system | The selected system's card gets a 2px border instead of 1px, keeping Wanderer's colours. |
| `secHighlight` | Clearer high/low-sec highlight | With Wanderer's "Highlight Low/High-security systems" on, high- and low-sec cards get a left bar and soft gradient in their security colour instead of faction art. |
| `hubJumps` | Show jumps from Home (+ Jita / Amarr / Thera / Turnur checkboxes: `hubJita`, `hubAmarr`, `hubThera` on, `hubTurnur` off; Route dropdown `hubRoute`: `shortest` / `secure`) | K-space cards get a box per chosen hub: route from that system (ESI gate route for Jita/Amarr, EVE-Scout for Thera/Turnur) + wormhole jumps from Home on the map, like Tripwire's. |
| `edgeStyle` | Tripwire-style connections | Wormhole connections become one line: colour by mass (orange half, red verge), dashed under 4h, dotted under 1h. Gates and bridges unchanged. |

The UI has two parts:

**Redraw map button.** A toolbar button with the `pi-sitemap` icon. Clicking it runs the tree layout straight away; there's no menu. It's always shown, and has an instant tooltip "Redraw map (Normal)". Wanderer has two toolbar layouts, and the script follows whichever is visible, moving the button when the user switches:
- **Right bar** (the default; a vertical bar docked right): in the bottom group, between the "Map user settings" cog and the K-space highlight toggle (cloud icon). That group is shown to everyone, unlike the top group (track-character permission only).
- **Top menu**: just left of the search button.

**Settings tab.** A "Wanderer Tweaks" tab in Wanderer's "Map user settings" dialog, inserted above Server Settings. It has two groups, each under a small section header styled like Wanderer's "KILLS" header in the Notification tab:
- **Redraw map:** the button's options: a Spacing dropdown (Loose, Normal or Compact) and "Pin to the left:" small checkboxes for which kinds of system linked to Home go on its left. No on/off switch.
- **Other:** the remaining switches (short labels, no descriptions).

A footer reads "Wanderer Tweaks v1.0 by fubbleskag - GitHub" (the link). Settings are stored under `wanderer-tweaks-settings`: in GM storage, with `localStorage` as a fallback.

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
| Node position | inline `style.transform: translate(Xpx, Ypx)`; at y = 0 the browser writes just `translate(Xpx)` (read with `translateOf()`) |
| Home system | node containing `[class*="_eve-system-status-home_"]` |
| Draggable (not locked) | node has class `nopan` |
| Node name (temp name, or system name if none) | `[class*="_classSystemName_"]` |
| Class / security | `[class*="_classTitle_"]`: `C4`, `T`, or a number like `-0.1` |
| Edges | `.react-flow__edge` with `aria-label="Edge from A to B"` (fallback: `data-testid="rf__edge-A_B"`) |
| Unsplashed pills | `[class*="_Unsplashed_"] > svg > g > rect` (rect 1 = type colour, optional rect 2 = marker). `[class*="_Unsplashed--right"]` is right-aligned. |
| Signatures table | `[data-window-id="system_signatures_window"] table.p-datatable-table` |
| Sort state | `th[aria-sort]`; column title in `.p-column-title` |
| Temp name in a signature row | `span[class~="text-[12px]"]` inside the Info cell |
| A row's signature | the `<tr>`'s fiber, walking up: PrimeReact's row component has `props.rowData` (a `SystemSignature`) |
| Wanderer's signature tooltip | `body > [class*="_tooltip_"][class~="bg-stone-900/95"]` (WdTooltip portal; that background is only used by `SystemSignaturesContent.tsx`) |
| Right bar (default layout) | No usable class: `RightBarRoot` is an empty SCSS rule, so it never reaches the page. Anchor on `.pi-window-minimize` ("Switch to menu", only used in `RightBar.tsx`). Its nearest ancestor containing `.pi-cog` is the bottom group: cog, K-space toggle (`hero-cloud` / `hero-cloud-solid`), minimize, each in a tooltip wrapper. The button goes after the cog's outermost wrapper in that group. |
| Top menu anchor | `nav .pi-search` → its `button` |
| Security colour | The class title (`[class*="_classTitle_"]`) of a K-space system carries a global class `eve-security-color-NN` (`10`…`05` high, `04`…`01` low, `00` and `m-01`…`m-10` null); colours are `--eve-security-color-NN` |
| Faction art | With Wanderer's "Highlight Low/High-security systems" (`isShowKSpace`) on, empire cards get `_Amarria_`, `_Caldaria_`, `_Mataria_`, `_Gallente_` (or `_Pochven_`), chosen by region; the art is the card's `::after` |
| Widget layer | `[class*="_windowContainer_"]` (Wanderer's `WindowManager.tsx`: full-size, `position: relative`). Its windows are `> .drag-handle` children, absolutely positioned, stacked by inline `z-index` |
| Connection | `g.react-flow__edge` holding three paths (Wanderer's `SolarSystemEdge.tsx`): `[class*="_EdgePathBack_"]` (wider; time classes `_time1_` under 1h, `_time4_` under 4h), `[class*="_EdgePathFront_"]` (mass classes `_MassHalf_`, `_MassVerge_`, plus `_Frigate_`), `_ClickPath_` (invisible hit area; hover adds `_Hovered_` to the other two). Both visible paths also get `_Gate_`/`_Bridge_` by type and `_Tick_` with thick connections. End squares and badges (lock, `B`, ship size) are HTML in `.react-flow__edgelabel-renderer` |
| Settings dialog | `.p-dialog` whose `.p-dialog-title` is "Map user settings" (Wanderer's `MapSettings.tsx`) |
| Its tabs / panels | `.vertical-tabs-container ul.p-tabview-nav > li` (yellow tabs have `color-warn`) / `.p-tabview-panels` (PrimeReact renders only the active panel) |

### React internals (tree layout)

- Get a DOM element's fiber with the key that starts with `__reactFiber$`.
- Walking up `.return` from `.react-flow` reaches the component whose props include `onNodesChange` / `onNodeDragStop`.
- Node data comes from `props.nodes`, or by walking up from the node's own fiber.
- The temp name is `data.temporary_name` (confirmed 2026-12).
- **Temp name convention** (the corp's, as in Tripwire): only J-space gets number names, built from the chain: systems behind "1" are 11, 12, 13 …, behind "2" are 21, 22 …. K-space is never numbered. Gaps are normal (a 12 that expired leaves 11, 13, 14). If the node data can't be reached, the script uses the displayed name, but only when that is all digits.
- This **requires page-context injection**: `@inject-into page` (Violentmonkey) and `@sandbox raw` (Tampermonkey). Keep both.
- Wanderer's Content-Security-Policy `connect-src` only allows its own origin (plus analytics), so the page can't `fetch()` ESI. Outside requests go through `GM_xmlhttpRequest`, which needs `@grant GM_xmlhttpRequest` and a `@connect` per site (`esi.evetech.net`, `api.eve-scout.com`). Tampermonkey asks the user once per domain.

## How the features work

- **sigSort:** never moves React's `<tr>`s. While active, the table gets `wd-ss-active`, which switches rows to CSS grid. Column widths are measured just before activating and stored in `--wd-ss-cols`, with Info as `minmax(0,1fr)`. Each row gets a CSS `order`. Rows need `margin: 0 !important` (Tailwind `my-2`). Cells stretch to the row's height and centre their content with `align-content: center` (works on block boxes, keeps text-ellipsis): with `align-items: center` an empty cell (an untyped hole's Info, the blank icon/pencil headers) shrank to its padding, so its bottom border floated mid-row. Widths are only measured on activation.
- **sigTooltip:** registers `.p-datatable tbody > tr` with the shared tooltip; rows whose `rowData` isn't a signature (`eve_id` and `kind`) get none, so other tables are unaffected. Covers the link-signature dialog too (same component).
  - **Data:** the row's `rowData` has every field, whether its column is shown or not. Further up the same fibers: `SystemSignaturesContent`'s `settings` (props with `settings` and a `signatures` array; its `show_character_portrait`, Wanderer's "Show Character Portrait in Tooltip", decides whether the Added drawer's character has the portrait) and MapRootProvider's `value.data.wormholesData` (outermost; `[type].dest`, one entry = known class, ids as Wanderer's `WORMHOLES_ADDITIONAL_INFO`: `c4`, `hs`, `thera`, `sentinel` …). K162/C729 use `custom_info.destType` instead.
  - **Columns:** if a hidden-columns-only mode is wanted again, the table's rendered `th` titles (with client rects) tell what's shown: Wanderer leaves out switched-off columns, and drops Info under 380px and Group/Description under 260px. (There was such a mode, `sigTooltipMode`; it was dropped 2026-12 in favour of always showing everything.)
  - **Layout:** 320px wide whatever the content (long text wraps). First line as Wanderer's `SignatureView` (group icon, ID, group, site name for non-wormholes). Then drawers copying `InfoDrawer` (1px grey left border, 11px grey label), each only if known, in the order the user chose: Temp name, Description, Status, Type (+ class, mass, lifetime), Leads to (`linked_system`, class title in security or class colour), then Added (time + who added it, the Character column) beside Updated. Temp name, Status, Type and Leads to only for wormholes/no group (Wanderer's Info column layout). The box copies Wanderer's tooltip (`bg-stone-900/95`, `border-green-300/10`, `rounded-sm`).
  - **Times:** Wanderer sends UTC as `2026/12/31 12:34:56` (`Calendar.strftime("%Y/%m/%d %H:%M:%S")` in `map_signatures_event_handler.ex`; its `TimeLeft` adds the timezone offset back). Firefox's `Date.parse` rejects that, so `parseTime()` reads it with a regex and `Date.UTC`. Shown as the time in EVE time only (a running age was tried and dropped). Shown as the columns do (`d hh:mm:ss`, updated every second while open) plus the time in EVE time.
  - **Hiding Wanderer's:** `<html data-wdt-sig-tip>` is set once a row's `rowData` is found, and CSS hides their tooltip only then, so without page context Wanderer's stays.
  - It's `sticky`: a mousedown inside its own row doesn't hide it (selecting rows), as with Wanderer's.
  - **Wanderer's in-row tooltips** (time/mass icons, description icon, the type label's mass popup) are `WdTooltipWrapper`s: each `WdTooltip` listens for `mousemove` on `document` and checks `closest(targetSelector)`, and its portal has no class to tell it apart. So a bubble-phase `mousemove` listener on `<body>` stops propagation over signature rows (React's root is below `<body>`, so React still gets it), only while ours works (`READY`, switch on) and no button is down (window drags over the table). The pencil's cell (`td` holding `.pi-pencil`) is let through, keeping its "Double-click a row to edit signature" hint. The type label's `cursor-help` (question-mark cursor, part of its popup) is reset to `inherit` in rows while `READY`.
  - **Type drawer** also has the type's Total mass, Lifetime, Jump mass and Mass regen from `wormholesData[type]` (`total_mass`, `lifetime`, `max_mass_per_jump`, `mass_regen`), formatted like `WHClassView.tsx` (kg / 1000, `de-DE` grouping, `t`).
- **unsplashed:** hides the SVG with CSS and appends a separate `.wd-uns` box, rebuilt only when the SVG's `innerHTML` changes (cached in `data-wd-uns-sig`). What Wanderer draws comes from its `UnsplashedSignatureColumn.tsx` and `wormholeClassFillVars.ts`:
  - **First rect = class.** The fill is `var(--eve-wh-type-color-<class>)`: c1–c6, c13, high, low, null, thera, drifter, zarzakh. Abyss and penalty holes use the c6 colour. The labels are `C4`, `H`, `L`, `N`, `T`, `D`, `Z` and so on. The hard-coded `#833ca4` is Wanderer's default and means the class is unknown: no type set, or a multi-destination type (e.g. K162) with no destination picked. It's shown as `?`.
  - **Extra rects = status markers, up to two.** Mass markers sit at `x=0`: `#ffd700` half mass, `#af0000` verge of collapse. Time markers sit at `x=4`: `#a153ac` end of life (under 1h), `#d8b4fe` under 4h. The script shows mass as a dot at the top left and time as a dot at the top right. Markers are matched by colour; an unknown colour is classified by its `x`.
  - Boxes wrap after 6 per row (`WRAP_AT`; Wanderer's own pills wrap at 4). They're a CSS grid with `--wd-cols` = min(count, 6), so right-aligned boxes stay flush.
  - **Tooltip:** our own `#wdt-tip`, shown instantly on hover. It's styled like Wanderer's popup (`--surface-card`, `--surface-border`, PrimeIcons) because the hidden SVG can't show Wanderer's own.
    - Its content comes from the signature: hover-time lookup through the SVG's fiber to the component's `props.signatures`, where pill *i* = signature *i*. It shows `eve_id`, `temporary_name`, the class, `type`, mass and time status from `custom_info` (`mass_status`: 1 half, 2 verge; `time_status`: 1 = 1h, 2 = 4h, 3 = 4.5h, 4/5/6 = 16/24/48h; `isCrit`), and `description`.
    - Without the fiber, it falls back to the class and the marker colours.
    - It hides on mouseout, mousedown and wheel (map pan or zoom). User text is set with `textContent`, never `innerHTML`.
- **selectHome:** waits for the Home node, then about 600 ms for the map to settle. It dispatches pointer/mouse down/up/click, falling back to focus + Enter. Re-runs when `location.pathname` changes; gives up after 30 s.
- **autoCenter:** Wanderer's own "Following character" only *selects* the system the character jumps to (server pushes `select_system`); it never pans. Its client-side `centerSystem` event (search, routes, kill notifications) pans but also zooms to the max, and its event bus (`react-event-hook`) is an in-memory emitter the page can't reach. So:
  - **Current system:** from `MapRootProvider`'s context value, found by walking up the fibers from `.react-flow` for a `memoizedProps.value.data` with `characters` and `followingCharacterEveId`. Take the **outermost** match: the map's own `MapProvider` context has the same keys but its main/following stay `null`. Its `data` is mutated in place, so it's always current. The character is `followingCharacterEveId || mainCharacterEveId`; its system is `characters[].location.solar_system_id`. Without the fiber: the one node showing `_hasUserCharacters_` (Wanderer's `LocalCounter`), if there's exactly one.
  - **Trigger:** the first system seen (per map path) is only remembered; a change sets a pending target, centred once its node is on the map (gives up after 30 s; waits while a node is being dragged). Checked on every `schedule()` pass and once a second, since a jump into a system that isn't on the map doesn't change the page.
  - **Panning:** React Flow v11's zustand store (a context provider above `.react-flow__renderer`, `value.getState()` has `d3Zoom` / `d3Selection`), as React Flow's own `setCenter` does it: the current `ZoomTransform` is `d3Selection.node().__zoom`, and `now.translate(dx / k, dy / k)` gives the new one at the same zoom (a real `ZoomTransform`, which d3 needs later). Applied with `d3Zoom.transform(d3Selection.transition().duration(800), next)`; panning by hand interrupts it. The card's centre comes from `nodeInternals.get(id)` (`positionAbsolute`, `width`, `height`), else the node's transform and size.
  - **Saving the view:** React Flow's `onMoveEnd` only fires for pans with a `sourceEvent` (the user's), and Wanderer saves the view (`mapSettings.viewport`) only from it. `Map.tsx` calls `setViewport(defaultViewport)` on re-renders after that saved view changes, so after a pan in code the map jumped back as soon as any Wanderer setting changed (e.g. the Signatures window's Lazy delete). So 50 ms after the pan ends, `saveView()` calls the ReactFlow component's own `onMoveEnd(null, { x, y, zoom })` (found walking up from `.react-flow`) with the transform as it is then.
- **Redraw map (tree layout):**
  - Builds a breadth-first tree from Home.
  - Siblings (`siblingRank()`): named J-space by temp name (natural order); unnamed J-space by class (C1–C6, then Thera = 12, C13, drifters = 14, anything else last); then K-space: high-, low-, null-sec, with Pochven (`P`) and Zarzakh (`N`) counted as null-sec. Within a group, temp names come first (natural order), then current y, then x. The class comes from the `_classTitle_` text: the security number for K-space, Wanderer's short class name otherwise.
  - Home's neighbours whose kind is ticked in the settings (`leftOfHome()`: null-sec = security ≤ 0.0, low-sec < 0.5, high-sec ≥ 0.5) are mirrored to the left, centred on Home's row.
  - **Packing:** `pack()` / `packKids()` stack sibling subtrees using each one's contour (per depth, its top and bottom row). Each parent is centred on its first and last child. `LAYOUTS[…].tight` picks how:
    - **Loose** and **Normal** (`tight: false`): each subtree starts a row below everything stacked so far, so every leaf has a row of its own across the whole tree. (Until 2026-12 this was the only packing, as Normal with rows 75 apart and Compact with 60; those are now Loose and Normal.)
    - **Compact** (`tight: true`, a "tidy tree"): as close as they can go while keeping one row between systems at every depth where both have some. So a leaf sits one row from its sibling even if that sibling has children, and a short branch (e.g. Home → 2 → one system) tucks in right below a long one instead of below all of it.
    - **Branch gap** (both): two systems in one column that hang off different systems (cousins or further) get `branchGap` (30 map units) more between them than siblings, to set branches apart: in the contour comparison, depth 0 (the kids themselves, siblings) needs 1 row, every deeper depth 1 + `branchGap / siblingStep`. In Normal/Loose the block rule (below everything above) applies on top, so e.g. a leaf after a sibling's children gets no extra.
  - `x = home.x ± depth*180` and `y = home.y + row × siblingStep` (75 Loose, 60 Normal and Compact). Positions snap to the 15-unit grid (steps are multiples of 15, so snapping never brings two systems closer than a step), and Home stays where it is.
  - Moves call `props.onNodesChange([{type:'position',…}])` and `props.onNodeDragStop(evt, node, [node])`, 120 ms apart. Wanderer saves each one like a manual drag.
  - Each move is checked on the card's transform, for up to 2.5 s (`MOVE_CONFIRM_MS`): Wanderer sends the move to the server 500 ms after the drag stop, and until then an `update_systems` push for that system (`useMapUpdateSystems`, frequent on a busy map) puts it back where it was. A single check after 120 ms failed on the corp's map (2027-01). A move that never shows logs a `console.warn` with what it saw (system, from/to/now, whether the handlers and node were found). If the first move fails, it stops and alerts. Locked and unconnected systems are skipped.
  - Moving systems can change the selection (finishing a move selects the moved system), so it remembers **all** selected systems before moving and restores exactly that selection afterwards (Home if nothing was selected), 300 ms after the last move. `restoreSelection()` sends one batch of `{ type: 'select' }` changes for every node through `props.onNodesChange`, like Wanderer's own `useSelectSystems` (which sets `selected` via `rf.setNodes`), so React Flow fires `onSelectionChange` and Wanderer's panels follow. It must be a batch: Wanderer's `handleNodesChange` alters a lone deselect change. If the selection doesn't match afterwards, it falls back to clicking the first remembered system.
  - No confirmation and no undo; both were removed on purpose.

- **Settings tab:** adds our own `<li id="wdt-tab">` and `<div id="wdt-panel">` to the dialog's TabView, and never edits Wanderer's tab elements. Which tab is open is stored only on our `<li>` (`p-tabview-selected`). CSS `:has()` on `.vertical-tabs-container` then hides Wanderer's panel and un-highlights its selected tab. A capture click listener on the nav opens ours, and closes it when any other tab is clicked. React would overwrite classes we put on its own elements when it re-renders. The panel is rebuilt each time the tab opens, so it shows current values. Its markup copies Wanderer's own settings (`PrettySwitchbox` rows, the Notification tab's header, option grid and dropdown row) using Tailwind classes that exist in Wanderer's CSS, plus PrimeReact checkbox and dropdown markup, so the theme styles them. Wanderer's settings don't use radio buttons; use a dropdown instead. The dropdown's option list is our own `.p-dropdown-panel` on `<body>`; it closes on choosing, Escape or a click outside. Re-added on every DOM change while the dialog is open.
- **hubJumps:** for each node whose class is k-space (`high`/`low`/`null`, plus `p` Pochven and `n` Zarzakh) and whose `data-id` is a solar system ID, one box per hub ticked in the settings (`HUBS`):
  - **Route preference** (`hubRoute`, `ROUTES`): Shortest = ESI `flag=shortest` / EVE-Scout `preference=shortest-kspace`; Safest = ESI `flag=secure` / EVE-Scout `preference=safer`. Results are cached per preference, so switching doesn't re-request.
  - **Jita, Amarr (gate):** ESI `GET https://esi.evetech.net/latest/route/<system>/<hub>/?flag=shortest|secure` (the unversioned path 404s); jumps = list length − 1. A 404 means no gate route (Pochven, Thera) and is cached as `null`. Kept 90 days. ESI's `routes` rate-limit group allows 3600 per 15 minutes.
  - **Thera, Turnur (EVE-Scout):** `GET https://api.eve-scout.com/v2/public/routes?from=<name>&to=Thera|Turnur&preference=shortest-kspace|safer`, a community API (not ESI) that knows the current Thera/Turnur wormholes. It only takes **names** (IDs give an error), so names come from ESI `GET /latest/universe/systems/<id>/` and are kept for good. Answer: `[{ jumps, route: [{ system_name, … }] }]`; `jumps` includes the final wormhole jump into the hub, and `route[-2]` is the entry system (shown as "via"). **0 jumps means no route** (e.g. from Pochven). Kept 10 minutes (EVE-Scout itself caches 5); a 60 s interval calls `schedule()` so stale ones refresh on an idle map.
  - **Cache:** `wanderer-tweaks-jumps` in the same storage as the settings, `{ id: { name, hubs: { 'shortest.jita': { jumps, via, t } … } } }`, shared across maps. Lookups run two at a time; failures aren't cached and are retried after 5 minutes. (An older `wanderer-tweaks-routes` key from before Thera/Turnur is no longer read.)
  - **Chain part:** live breadth-first hops from Home over all map connections (`chainDepths()`), so moving Home or re-linking the chain doesn't need new lookups. Not linked to Home: the route only. This matches Tripwire, whose numbers were route length + chain depth.
  - **Display:** `.wdt-hubs` appended to the `.react-flow__node` wrapper (the card has `overflow: hidden`), absolute with `bottom: 100%; right: 4px`, so the boxes sit above the card's top-right corner. Wanderer's own tabs above the card (`_Bookmarks_`: shattered, kills, custom label, labels) start at its top-left. Rebuilt only when its `data-sig` changes. Colours: Jita `#38bdf8`, Amarr `#facc15`, Thera light grey, Turnur `#c084fc`. Totals over 10 get `wdt-hub-far` (70% opacity, as Tripwire). Tooltip: total, then the route part ("6 by gate" / "18 to Thera via Flost (EVE-Scout)") + chain, then "Shortest route" / "Safest route".
  - Without `GM_xmlhttpRequest` (Safari's Userscripts app in page mode) it does nothing.
- **secHighlight:** CSS only. On cards with a faction class (so only when Wanderer's setting is on) and a high- or low-sec colour class on their class title (`:has()`), it sets `--wdt-sec` to that band's `--eve-security-color-NN`, then overrides the card's `::after`: a `color-mix` gradient from the left (30% → transparent at 75%) instead of the art, and `box-shadow: inset 3px 0 0` as the bar. The card is `position: relative; z-index: 3; overflow: hidden`, so the `::after` (`z-index: -1`) sits above the card background and below the text. Pochven and null-sec are left alone.
- **edgeStyle:** CSS only. Wanderer's two lines (back = time, front = mass) become one: the front path is hidden, and the back path is coloured from the front path's mass classes via `:has()` on the `g`, and dashed from its own time classes (`9 6` under 4h; `0 7` with round caps, i.e. dots, under 1h). Colours are `--wdt-edge-normal/half/verge` on `:root`. Paths with `_Gate_` or `_Bridge_` are excluded. Mass now shows on frigate holes too (Wanderer colours them by size instead; the `S` badge still marks them). Our selectors (class + attributes) outrank Wanderer's, so themes don't affect it.
- **Widget (proof of concept, `pocWidget`):** a window in Wanderer's widget layer that copies its `Widget` markup (header bar, content area) and its WindowManager's corner handles, titled "Glorious Leader", showing a character portrait (512px from the EVE image server) that fills the content area with `object-fit: contain`, so it keeps its shape. Wanderer's widgets come from a fixed list in its code (`DEFAULT_WIDGETS`), so ours can't join its window manager; we handle it ourselves:
  - Dragging by the header and resizing from the corners, with a 128 × 128 minimum (Wanderer's own `MIN_WINDOW_SIZE` is 100), kept 10px inside the layer (Wanderer's `SNAP_GAP`).
  - Position and size saved as `settings.pocWidget`, and clamped when the browser window is resized.
  - Clicking it raises it to Wanderer's highest z-index + 1. Wanderer raises its own windows without knowing about ours, so after one of theirs is clicked, ours steps just below it.
  - Snaps to Wanderer's windows like they snap to each other (their `SNAP_THRESHOLD` 10): an edge within 10px of one of theirs lines up with it or sits 10px from it. Dragging moves the whole window by the nearest snap on each axis; resizing snaps only the dragged edges, never below the minimum. Their rects come from each window's inline `left`/`top`/`width`/`height`. Wanderer's windows don't snap to ours.
  - The `leaderWidget` switch (on by default) removes the window (`stop()`); turning it back on puts it back where it was, from `settings.pocWidget`.
  - jsdom's CSS parser drops `object-fit`, so its test reads our stylesheet's text.
- **Tooltip (shared):** one `#wdt-tip` element with a registry of `[selector, build]` pairs, used by the unsplashed boxes, signature rows and the Redraw button. It can sit above, below or to the left of its target. `build` returns `{ content, side, sticky }`; `place()` overwrites the tip's `className`, so style variants use a `data-wdt-kind` attribute on the content. The signature status tables (`MASS_STATUS`, `TIME_STATUS`) and `parseInfo` / `span` / `statusRow(s)` are shared helpers.

## Pitfalls (learned the hard way)

1. **Don't reorder or replace React-owned DOM.** Add sibling elements, or use CSS (`order`, `display:none`).
2. **Synthetic mouse drags don't work for moving nodes.** React Flow auto-pans near the edge of the view, which scrambled a test map. Call the React Flow handlers directly instead.
3. **Tailwind classes only work if Wanderer uses them too:** its stylesheet is built from its own code, so e.g. `grid-cols-3` exists but `grid-cols-4` doesn't. jsdom tests can't catch this; check in the browser, or use our own CSS.
4. Match hashed class names by prefix. Check the class exists in the page, not just in Wanderer's source: CSS-module classes whose rule is empty are dropped from the build, e.g. `RightBarRoot`.
5. **Don't let the observer see our own changes.** The shared MutationObserver only watches `childList`, `characterData` and the attributes `aria-sort` and `fill`. Our `style`/`class`/`data-*` changes don't retrigger it. Work is throttled to one pass per animation frame (`schedule()`).
6. A node card is about 130 × 34 map units. Unsplashed labels hang about 14–16 units below it. A vertical tree layout was tried and dropped.
7. When deleting code, check for dangling references. Removing `fire()` once broke `clickNode()`.
8. **Browsers normalise inline styles; jsdom doesn't.** React Flow sets `translate(1755px, 0px)`, but the browser reads it back as `translate(1755px)`. A regex that required both values made every system at y = 0 unreadable, and Redraw failed on it (2027-01). The tree test's fake map writes the browser's form.

## Development workflow

Test changes in the browser straight from the local file, without committing or pushing:

1. In Violentmonkey (the author uses it in Firefox), disable any copy installed from GitHub.
2. Open `file:///mnt/files/Documents/Projects/eve/wanderer-tweaks/wanderer-tweaks.user.js` in Firefox. On the install page, tick **Track local file before this window is closed**, then click **Install**.
3. Keep that tab open. Violentmonkey re-installs the script whenever the file changes. Reload the Wanderer tab to run the new version.
4. Test on a **test map on wanderer.ltd**, using the testing checklist below.

Notes:
- Turn off **Allow update** on the tracked copy, so an automatic update from `@updateURL` doesn't replace it with the pushed version.
- Settings are stored per script install, so they may reset when the script is re-installed.
- Chromium on this machine is a snap and can't read `/mnt`. For it, serve the folder (`python3 -m http.server`) and install from `http://localhost:8000/wanderer-tweaks.user.js`. That needs a re-install after each change.
- **Automated tests:** `cd test && npm install && npm test`. They use Node's built-in test runner and jsdom (the only dependency, in `test/package.json`). Each test loads the script into a jsdom page built from fixtures in `test/helpers.js`, which copy Wanderer's markup: the right bar, the top menu, the settings dialog, unsplashed pills, and a small React Flow map. Fake `__reactFiber$` objects stand in for React data. They cover the unsplashed labels and tooltip, the signature tooltips (a copy of the Signatures table), button placement, the settings tab, centring on the current system (with a fake React Flow store), and the tree layout end to end. Run them after every change, and add or extend a fixture whenever you rely on more of Wanderer's markup. Check new selectors against the live page too: a fixture only proves the script matches *our* copy of the markup.
  - jsdom quirks the helper works around: no layout (elements are treated as visible with one fixed rect), no `CSS.escape` or `PointerEvent`, and its `pretendToBeVisual` animation frames throw after a page closes. The helper supplies its own animation frames and cancels the script's timers on `close()`. Always call `close()` at the end of a test.
- **Demo map:** `demo/demo-map.json` is a map for development and demos, in the format of Wanderer's map import/export (server side `WandererApp.Map.Operations.Transfer`, `"version": 1`). That lives on the **maps list page** (`/maps`): a map card's cog (**Map settings**), then the **Import** or **Export** tab. Not the Import/Export tab in the map's own "Map user settings" dialog: that one is for interface settings and rejects a map file ("MapUserSettings parse error: Missing top-level field(s): widgets, …"). It's **maintained in Wanderer**: import it into a test map, change it there, export it and replace the file. `test/demo.test.js` checks it's consistent and that Redraw sorts it as expected; add any new system's class label to the table there.
  - Contents: 14 real systems around a C2 Home. From Home: null-sec (E545), the C5 "1" (N062), the C3 "2" (K162) and high-sec Abagawa (6 jumps from Jita). Behind 1 and 2 are 11, 13, 14 and 21, 23, plus unnamed J-space, low- and null-sec. The connections cover under 1h, under 4h, half, verge, S, M and XL, alone and combined. Home has signatures for the Info sort; 1, 2 and Abagawa have unsplashed holes. The layout is roughly what Wanderer produces on its own, so Redraw has some tidying to show.
  - Imported signatures can't be linked to systems, so every wormhole signature shows as a pill, Home's included.
  - Import into an **empty test map** on wanderer.ltd: import only adds (re-importing into an old map keeps whatever it had), and can't be undone. Choosing the file shows a preview with counts; nothing changes until you confirm. It needs edit (admin) rights on the map, so the cog only shows on maps you own or administer, and an active character on your account ("An active character is required to import a map.").
  - Turn on Wanderer's **Show unsplashed signatures** and **Highlight Low/High-security systems** to see everything.
  - J-space classes can be checked by region (A-R… = C1 … F-R… = C6, G-R00031 Thera, H-R00032 C13, K-R00033 drifters). Wormhole `type` codes and their destinations are in Wanderer's `priv/repo/data/wormholes.json` (`dest`).
- Wanderer's source code is public (`wanderer-industries/wanderer` on GitHub; the map UI is under `assets/js/hooks/Mapper/`). Check it to see what the page renders before guessing from the DOM.

## Releasing

- **Pre-release:** nobody has installed the script yet. Keep `@version` at **1.0** and don't bump it until the script is shared with the corp. After that, follow the rules below.
- Change the code, **bump `@version`**, push to `main`. Managers check `@updateURL` roughly daily, and raw GitHub URLs can be cached for a few minutes.
- **Never change `@name` or `@namespace`.** Managers use them to recognise the script.
- The `VERSION` fallback in the code (`'1.0'`) is only used when `GM_info` isn't available.

## Userscript manager notes

- Recommend **Tampermonkey** to users; tested and working in it (2026-12). Violentmonkey stable is MV2, which current Chrome no longer runs. The author uses Violentmonkey.
- Chrome needs **Allow User Scripts** turned on in the extension's details page.
- In Safari's "Userscripts" app, GM APIs aren't available in page mode, so settings fall back to per-site `localStorage`.

## Testing checklist (manual, after any change)

The demo map (`demo/demo-map.json`, see Development workflow) has something for every item below.

- **Signatures:** sort Info ascending and descending. Temp names should be in numeric order with unnamed at the bottom, columns aligned and no gaps between rows. Empty cells (an untyped hole's Info, the header above the icon and pencil columns) look the same as when unsorted. Sorting another column should bring back the normal table.
- **Signature tooltips:** hover rows in the Signatures window: one line plus drawers in this order: temp name, description, status, type and class with mass/lifetime, leads to, then added (EVE time and who, with the portrait only if Wanderer's "Show Character Portrait in Tooltip" is on) beside updated, the same width for every row; no second Wanderer tooltip, and none of Wanderer's small ones when hovering the icons or type label in a row (they come back with the feature off), and no question-mark cursor on the type label. The pencil still shows "Double-click a row to edit signature". Dragging a window across the table still works. Turning it off brings back Wanderer's tooltip.
- **Unsplashed:** labels show under systems; turning the feature off brings back the pills.
- **Home:** after a reload, Home is selected.
- **Center on current system:** with a tracked character on the map, jump: the map pans to the new system (after it's added, if it's new), keeping the zoom. A reload doesn't pan. With a Following character set, only that character's jumps count. Turning it off stops it.
- **Tree:** test Redraw (Loose, Normal and Compact) on a **test map on wanderer.ltd first**, never on the corp map. Check the null-sec exit is on the left (and high- or low-sec when ticked), siblings are in order (named J-space, unnamed J-space by class, then high-, low-, null-sec), and the previous selection (one or several systems) is selected again.
- **Button:** the Redraw button appears in the right bar (default) and in the top menu. Switch between them with Wanderer's "Switch to menu" button and check the button moves. Its tooltip appears instantly.
- **Hub jumps:** k-space cards show blue/yellow/grey boxes top-right (violet with Turnur ticked); the numbers are route + chain depth (hover to check). Unticking a hub removes its box. After a reload, no new ESI requests, and EVE-Scout only every 10 minutes (check the network tab). Pochven shows no boxes.
- **Security highlight:** with Wanderer's "Highlight Low/High-security systems" ticked, high-sec cards show a green/blue bar and tint, low-sec orange/red; Pochven keeps its art. Unticking Wanderer's setting removes both, as does turning ours off.
- **Connections:** with Tripwire-style connections on, a half-mass hole is orange, a verge hole red, under 4h dashed and under 1h dotted; gates keep Wanderer's look. Turning it off restores Wanderer's two-tone lines.
- **Selected system:** with Highlight selected system on, the selected card has a thicker border; turning it off restores Wanderer's 1px.
- **Settings:** open Map user settings, then the Wanderer Tweaks tab. Check Wanderer's previously selected tab is no longer highlighted, and clicking another tab switches back. Toggles apply immediately and survive a reload.
- **Console:** no uncaught errors. Messages are prefixed `[Wanderer Tweaks]`.

## Open items

- [ ] Optional: a CHANGELOG, and a GitHub Action that checks `@version` was bumped.
