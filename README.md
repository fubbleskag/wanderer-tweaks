# Wanderer Tweaks

A userscript that adds a few quality-of-life features to the [Wanderer](https://wanderer.ltd) wormhole mapper for EVE Online.

## Features

- **Redraw map.** A toolbar button that tidies your chain into a left-to-right tree starting from Home.
- **Show jumps from Home.** K-space systems show how many jumps it is from Home to Jita, Amarr, Thera and Turnur.
- **Show unsplashed holes as text.** The coloured pills under each system become labelled boxes, such as `C4` or `H`.
- **Tripwire-style connections.** Each wormhole connection is one line, coloured by mass and dashed when time is running out.
- **Sort info column by temp name.** Sorting the Signatures window by **Info** puts temp names in order (1, 2, 11 …).
- **Detailed signature tooltips.** Hovering over a signature shows all its details, even those in columns you've hidden.
- **Auto-select home on load.** The **Home** system is selected when a map opens.
- **Center map on current system.** When you jump, the map pans to the system you're now in.
- **Praise Habibi.** A Glorious Leader window among Wanderer's own, showing their portrait.
- **Highlight selected system.** The selected system gets a thicker border, so it's easier to spot.
- **Clearer high/low-sec highlight.** High- and low-sec systems get a coloured bar and tint instead of the faint faction picture.

Each feature is described in more detail under [Using it](#using-it). All of them except Redraw map can be switched on or off in the settings.

## Installing

### 1. Install a userscript manager

We recommend **[Tampermonkey](https://www.tampermonkey.net/)**. It works in Chrome, Edge, Firefox, Opera and Safari.

> **Chrome and Edge:** Tampermonkey needs one extra permission before userscripts will run.
> 1. Go to `chrome://extensions` (or `edge://extensions`).
> 2. Click **Details** on Tampermonkey.
> 3. Turn on **Allow User Scripts**. On older browser versions, turn on **Developer mode** at the top right instead.

Violentmonkey also works, but the stable Violentmonkey release no longer runs in current versions of Chrome.

### 2. Install the script

Click this link: **[wanderer-tweaks.user.js](https://raw.githubusercontent.com/fubbleskag/wanderer-tweaks/main/wanderer-tweaks.user.js)**

Your userscript manager will open an install page. Click **Install**.

### 3. Self-hosted Wanderer only: add your site's address

The script only runs on `https://wanderer.ltd` to begin with. If your corp or alliance runs its own Wanderer site (any other address), follow [Using a self-hosted Wanderer](#using-a-self-hosted-wanderer) now. Otherwise the script won't run on your site.

### 4. Reload Wanderer

Open your Wanderer map, or reload it if it's already open. A **Redraw map button**, a small tree-diagram icon, now appears in Wanderer's toolbar:
- in the bar on the right of the screen (Wanderer's default), at the bottom, just below the settings cog
- or, if you've switched Wanderer to its top menu, next to the search button

The first time a map with k-space systems loads, your userscript manager may ask whether the script can connect to `esi.evetech.net` (CCP's public EVE API) and `api.eve-scout.com` (EVE-Scout). Allow both to see jump counts. The script only sends system IDs and names.

## Using a self-hosted Wanderer

If you use a self-hosted Wanderer, add its address in your userscript manager. Your manager keeps the address when the script updates, so you only need to do this once.

The steps below use `https://wanderer.example.com/*` as an example. Replace `wanderer.example.com` with your site's address, and keep the `/*` at the end so the script runs on every page of the site.

### Tampermonkey

1. Click the Tampermonkey icon in your browser toolbar and choose **Dashboard**.
2. Click **Wanderer Tweaks** in the list of scripts.
3. Open the **Settings** tab (next to **Editor**).
4. Under **Includes/Excludes**, find **User matches** and click **Add…**.
5. Enter `https://wanderer.example.com/*` and click **OK**.
6. Leave **Original matches** ticked.
7. Click **Save**.
8. Reload your Wanderer page.

### Violentmonkey

1. Click the Violentmonkey icon in your browser toolbar and open the **Dashboard**.
2. Click the **edit** icon (`</>`) on **Wanderer Tweaks**.
3. Open the **Settings** tab.
4. In the **@match** box, add `https://wanderer.example.com/*` on its own line.
5. Leave **Keep original** ticked.
6. Click **Save**, then reload your Wanderer page.

### Other userscript managers

The script needs a manager that can run userscripts **in the page itself**. Without that, Redraw map can't reach the map. Look in the script's settings for an option called something like "user matches", "custom includes" or "@match", and add your site's address there.

If your manager has no such option, you can add a line like this to the script's header instead:

```
// @match        https://wanderer.example.com/*
```

The next update will replace the edited script and remove that line, so you'd have to add it again after each update.

Greasemonkey (Firefox) isn't supported, because it can't run scripts in the page.

## Using it

### Redraw map

Click the **Redraw map button** (the tree-diagram icon) in Wanderer's toolbar. The current map is laid out as a tree from left to right, starting from Home.

<table>
  <tr>
    <th>Before</th>
    <th>After</th>
  </tr>
  <tr>
    <td><img src="docs/images/redraw-before.png" alt="A chain of wormhole systems placed loosely around Home"></td>
    <td><img src="docs/images/redraw-after.png" alt="The same chain after Redraw: a tidy tree from Home, with the null-sec exit on its left"></td>
  </tr>
</table>

- Systems connected to the same system are ordered: named wormhole systems by temp name, then unnamed ones by class (C1 to C6, then Thera, C13 and Drifter systems), then high-sec, low-sec and null-sec.
- Exits from Home to null-sec go on Home's left. In the settings you can choose which of null-, high- and low-sec go on the left.
- Your map needs a system with the **Home** status.
- Locked systems stay where they are, and systems that aren't connected to Home aren't moved.
- Whatever was selected before is selected again afterwards.
- While someone else is moving systems on the map (by hand or with their own Redraw), the button is greyed out. It comes back a few seconds after they stop. If someone starts moving systems while your Redraw is running, yours stops and leaves those systems to them.

> **There's no undo and no confirmation.** Moves are saved like normal drags, so everyone on the map sees the new layout straight away. If you can't move systems by hand on a map, Redraw can't move them either.

### Show jumps from Home

Each k-space system gets small boxes above its top-right corner, one per hub: Jita (blue), Amarr (yellow), Thera (grey) and Turnur (violet, off by default).

![Jump boxes above a high-sec system, with the tooltip for Jita: 7 jumps from Home, 6 by gate plus 1 through the chain](docs/images/hub-jumps.png)

- The number is the jumps from Home to this system through your chain, plus the route from this system to the hub. For a system that isn't linked to Home, it's just the route.
- In the settings, pick which hubs to show and whether to count the **Shortest** or **Safest** route.
- Boxes for trips of more than 10 jumps are slightly dimmed.
- Hover over a box to see how the total is made up.
- Routes to Jita and Amarr are gate routes from CCP's public ESI, and are remembered so they aren't looked up again. Routes to Thera and Turnur come from [EVE-Scout](https://www.eve-scout.com/), which tracks their current wormholes, and are refreshed every 10 minutes.

### Show unsplashed holes as text

Turn on Wanderer's own **Show unsplashed signatures** setting first, otherwise there's nothing to show. The coloured pills under each system on the map then become small labelled boxes.

![Labelled boxes under a system, with the tooltip for an unsplashed K162 whose class isn't known yet](docs/images/unsplashed.png)

- **Label:** the class the hole leads to, such as `C4`, `H` (high-sec), `L` (low-sec), `N` (null-sec), `T` (Thera), `D` (Drifter), `Z` (Zarzakh) or `?` (not known yet).
- **Top-left dot:** mass. Gold means half mass, red means verge of collapse.
- **Top-right dot:** time. Light purple means under 4 hours left, dark purple means end of life.
- Hover over a box to see the signature ID, temp name, wormhole type, mass and time status, and any description.

### Tripwire-style connections

Wanderer draws each wormhole connection as two lines, one for mass and one for time. With this feature, it's one line instead:

![Four connections: dotted for under 1 hour, orange for half mass, a plain line, and red dashed for verge of collapse with under 4 hours left](docs/images/connections.png)

- orange at half mass, red at verge of collapse
- dashed under 4 hours left, dotted under 1 hour

Gates and jump bridges look as before.

### Sort info column by temp name

When you sort the Signatures window by the **Info** column, rows are ordered by temp name in natural order (1, 2, 11 …). Unnamed wormholes come next, then other sites. Unnamed rows stay at the bottom whichever way you sort.

### Detailed signature tooltips

Hover over a row in the Signatures window to see everything about that signature, laid out like Wanderer's System Info window. It shows every detail, whichever columns the window is showing. In order, whenever they're known:

- **Temp name** (wormholes)
- **Description**
- **Status:** mass and time (wormholes)
- **Type:** the wormhole type and the class it leads to, with the type's total mass, jump mass, lifetime and mass regeneration
- **Leads to:** the system it's linked to on the map
- **Added**, with who scanned it, and **Updated**, in EVE time. The scanner's portrait is shown if Wanderer's own **Show Character Portrait in Tooltip** setting is on.

### Auto-select home on load

When a map opens, or you switch to another map, the system with the **Home** status is selected automatically.

### Center map on current system

When your character jumps, the map pans so the system you're now in is in the middle. The zoom stays as it is. It follows the character you chose under **Following character** in Wanderer's Track & Follow settings, or your main character if you follow no one. Your character has to be tracked on the map.

It doesn't move the map when the page loads, only when your character changes system. If the new system isn't on the map yet, it waits up to 30 seconds for it to be added.

### Praise Habibi

A **Glorious Leader** window showing their portrait. It sits among Wanderer's own windows over the map and works like them: drag it by its title bar, resize it from its corners (down to 128 × 128), and it snaps to Wanderer's windows. It remembers where you put it.

### Highlight selected system

The selected system on the map gets a 2px border instead of 1px, in Wanderer's usual colours.

### Clearer high/low-sec highlight

When Wanderer's own **Highlight Low/High-security systems** setting is on, high- and low-sec systems get a bar down the left edge and a soft tint in the colour of their security status, instead of the faint faction picture. Null-sec and Pochven look as before.

### Settings

Open Wanderer's **Map user settings** (the cog icon) and choose the **Wanderer Tweaks** tab. Changes apply immediately and are remembered.

- **Redraw map:** choose **Normal** spacing (every system at the end of a branch gets a row of its own), **Loose** (the same, with more room between rows) or **Compact** (short branches tuck in beside long ones, leaving fewer gaps), and which kinds of system linked to Home are pinned to its left.
- **Other:** turn each feature on or off, and for Show jumps from Home, pick the hubs and the route.

Every feature starts switched on. Turnur, and pinning high- and low-sec to the left, start switched off.

## Updates

Your userscript manager checks for new versions automatically, roughly once a day. To update straight away:
- **Tampermonkey:** open the dashboard and choose **Check for userscript updates**.
- **Violentmonkey:** open the dashboard and click **Check for updates**.

## Troubleshooting

- **No Redraw map button, or no Wanderer Tweaks tab in Map user settings:**
  - Check that the script is enabled in your userscript manager.
  - On a self-hosted Wanderer, check that you've added your site's address (see [Using a self-hosted Wanderer](#using-a-self-hosted-wanderer)).
  - On Chrome or Edge, check that **Allow User Scripts** is turned on (see step 1).
  - Reload the page.
- **"Couldn't reach the map's internals" when redrawing:** the script needs to run in the page itself. Check that you're on a recent version of Tampermonkey or Violentmonkey.
- **No boxes under systems with unsplashed holes:** check that Wanderer's **Show unsplashed signatures** setting is on.
- **No jump boxes on k-space systems:** check that you allowed connections to `esi.evetech.net` and `api.eve-scout.com` (in Tampermonkey: the script's **Settings** tab, under **XHR Security**). Safari's Userscripts app can't make these requests, so the boxes don't appear there.
- **Anything else:** open the browser console (F12) and look for messages that start with `[Wanderer Tweaks]`. Please [open an issue](https://github.com/fubbleskag/wanderer-tweaks/issues) with what you see.

## License

[MIT](LICENSE)
