# Wanderer Tweaks

A userscript that adds a few quality-of-life features to the [Wanderer](https://wanderer.ltd) wormhole mapper for EVE Online.

## Features

Each feature except Redraw map can be switched on or off in the script's settings. They're all on by default.

- **Sort info column by temp name.** When you sort the Signatures window by the **Info** column, rows are ordered by temp name in natural order (1, 2, 11 …). Unnamed wormholes come next, then other sites.
- **Show unsplashed holes as text.** The coloured pills under each system on the map become small labelled boxes, such as `C4`, `H` (high-sec), `L` (low-sec), `N` (null-sec), `T` (Thera), `D` (Drifter), `Z` (Zarzakh) or `?` (class not known yet). A dot in the top-left corner shows mass (gold: half mass, red: verge of collapse). A dot in the top-right shows time (light purple: under 4 hours left, dark purple: end of life). Hover over a box to see the signature ID, temp name, wormhole type, mass and time status, and any description.
- **Auto-select home on load.** When a map opens, the system with the **Home** status is selected automatically.
- **Highlight selected system.** The selected system on the map gets a 2px border, so it's easier to spot.
- **Clearer high/low-sec highlight.** When Wanderer's own *Highlight Low/High-security systems* setting is on, high- and low-sec systems get a bar down the left edge and a soft tint in the colour of their security number, instead of the faint faction picture.
- **Show jumps from Home.** Each k-space system gets small boxes above its top-right corner with the total jumps from Home to Jita (blue), Amarr (yellow), Thera (grey) and Turnur (violet), counting the wormhole jumps through your chain plus the route from that system. Pick which hubs to show in the settings (Turnur is off by default), and whether to count the **Shortest** or **Safest** route. Boxes for trips of more than 10 jumps are slightly dimmed. Hover over a box for the breakdown. Routes to Jita and Amarr are gate routes from CCP's public ESI and are remembered for good; routes to Thera and Turnur come from [EVE-Scout](https://www.eve-scout.com/), which tracks their current wormholes, and are refreshed every 10 minutes.
- **Tripwire-style connections.** Each wormhole connection is one line: orange at half mass, red when critical, dashed under 4 hours left, dotted under 1 hour. Gates and jump bridges look as before.
- **Redraw map.** A toolbar button that arranges the chain as a left-to-right tree starting from Home. Systems connected to the same system are ordered: named wormhole systems by temp name, then unnamed ones by class (C1 to C6), then high-sec, low-sec and null-sec. Exits from Home to null-sec go on Home's left by default; in the settings you can pin any of null-, high- and low-sec to the left. There are two spacing options: **Normal** and **Compact**.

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

### 3. Reload Wanderer

Open your Wanderer map, or reload it if it's already open. A **Redraw map button**, a small tree-diagram icon, now appears in Wanderer's toolbar:
- in the bar on the right of the screen (Wanderer's default), at the bottom, just below the settings cog
- or, if you've switched Wanderer to its top menu, next to the search button

The first time a map with k-space systems loads, your userscript manager may ask whether the script can connect to `esi.evetech.net` (CCP's public EVE API) and `api.eve-scout.com` (EVE-Scout). Allow both to see jump counts. The script only sends system IDs and names.

If your corp or alliance runs its own Wanderer site, follow the next section first. Otherwise nothing will appear.

## Using a self-hosted Wanderer

The script only runs on `https://wanderer.ltd` to begin with. If you use a self-hosted Wanderer (any other address), add that address in your userscript manager. Your manager keeps the address when the script updates, so you only need to do this once.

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

Click the **Redraw map button** (the tree-diagram icon) in Wanderer's toolbar. The current map is arranged as a tree, starting from Home.

- Your map needs a system with the **Home** status.
- Locked systems stay where they are.
- Systems that aren't connected to Home aren't moved.
- Moves are saved like normal drags, so everyone on the map sees the new layout.


### Settings

Open Wanderer's **Map user settings** (the cog icon) and choose the **Wanderer Tweaks** tab. There you can turn each feature on or off, choose Normal or Compact spacing for the tree, and choose which kinds of system linked to Home are pinned to its left. Changes apply immediately and are remembered.

## Updates

Tampermonkey checks for new versions automatically, roughly once a day. To update straight away, open the Tampermonkey dashboard and choose **Check for userscript updates**.

## Troubleshooting

- **No Redraw map button, or no Wanderer Tweaks tab in Map user settings:**
  - Check that the script is enabled in your userscript manager.
  - On a self-hosted Wanderer, check that you've added your site's address (see [Using a self-hosted Wanderer](#using-a-self-hosted-wanderer)).
  - On Chrome or Edge, check that **Allow User Scripts** is turned on (see step 1).
  - Reload the page.
- **"Couldn't reach the map's internals" when redrawing:** the script needs to run in the page itself. Check that you're on a recent version of Tampermonkey or Violentmonkey.
- **No jump boxes on k-space systems:** check that you allowed connections to `esi.evetech.net` and `api.eve-scout.com` (in Tampermonkey: the script's **Settings** tab, under **XHR Security**). Safari's Userscripts app can't make these requests, so the boxes don't appear there.
- **Anything else:** open the browser console (F12) and look for messages that start with `[Wanderer Tweaks]`. Please [open an issue](https://github.com/fubbleskag/wanderer-tweaks/issues) with what you see.

## License

[MIT](LICENSE)
