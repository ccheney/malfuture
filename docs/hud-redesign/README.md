# HUD redesign boards

Design source for the MALFUTURE in-game HUD redesign: ten fixed 1440x900 boards covering the HUD, its dialogs, and its component states. The boards are reference material for the implementation issues. Nothing in `src/` or `styles/` loads them.

## Viewing the boards

The boards render in the Claude Design canvas at https://claude.ai/artifact/K9igjMwANPqfUTStWFLt1t, which only the canvas owner can open.

Opened from this folder they do not render. Each `.dc.html` file depends on the canvas runtime (`./support.js`), and its images are `/_blob/...` URLs that resolve only inside the artifact. Read the files here as markup and CSS: every board carries the full control kit in its `<helmet><style>` block, and its sample state in the `renderVals()` method at the end of the file.

`canvas.json` is the canvas index: board order, positions, and titles.

## Boards

| File | Board | Covers |
| :--- | :--- | :--- |
| `Main.dc.html` | HUD, live combat | Resource ribbon, command sidebar with production rail and build cards, card hover card, group selection inspector, squad and command dock, commander powers, core vault panel, holo-comms, under-attack alert |
| `HudBase.dc.html` | HUD, base building | Placement mode, on-site construction progress, low power, structure inspector, debug telemetry, toasts |
| `Settings.dc.html` | Dialog, system settings | Dialog chrome, sliders, toggles, selects, segmented controls, footer actions |
| `TechTree.dc.html` | Dialog, tech tree | Five-column node graph with dependency edges, node states, filter bar, node inspector |
| `Manual.dc.html` | Dialog, field manual | Filterable controls and hotkeys, resource reference, counter reference |
| `Saves.dc.html` | Dialog, saves and replays | Save slots, replay export and import, playback speed, replay archive |
| `Debrief.dc.html` | Dialog, endgame debrief | Result header, six match stats, tactical grade, debrief text with strengths and improvements |
| `Menu.dc.html` | Dialog, command menu | Pause menu with a two-step surrender control (a proposal: today `MENU` opens skirmish setup and `GIVE UP` sits in the top bar) |
| `States.dc.html` | States sheet | Build card states, commander power states, selection buffs and health, resource module states, mode banners, replay transport and point-of-view dropdown, toast tones, tooltips and hover cards |
| `Popovers.dc.html` | Components | Jukebox, resource exchange, and diplomacy popovers; the control kit |

## Design rules

- Structures build on placement. Clicking a structure card enters placement mode, and construction starts when the footprint is placed. A structure card shows a placing state and then on-site construction progress; it has no ready state. Units and research queue inside the card with progress and a count.
- A card the player cannot afford shows the shortfall for each resource (VTX and Alloy), not only a disabled look.
- Production categories (Structures, Droids, Vehicles, Research) are a vertical rail to the left of the card column.
- The UI carries no instructional text. Controls explain themselves through shape, state, and hover.
- Text on a cyan fill is dark (`#06121a`).
- The settings icon is a cog.

## Tokens

| Role | Board value | `styles/hud/tokens.css` |
| :--- | :--- | :--- |
| Cyan | `#2cf6ff` | `--voltaic`, same value |
| Amber | `#f5b93b` | `--amber`, same value |
| Lime | `#9eff38` | `--acid-lime`, same value |
| Vermilion | `#ff5a45` | `--vermilion` is `#e84c3d` |
| Orchid | `#d47bff` | `--orchid` is `#c842ff` |
| Text | `#e3ebf5` | `--chalk` is `#dce4ee` |
| Muted text | `#9db0c6` | `--muted-txt` is `#899bb0` |

The boards set display type in Chakra Petch, UI type in Barlow, and numerals in JetBrains Mono, loaded from Google Fonts. The game ships no third-party runtime assets, so an implementation self-hosts these fonts or keeps the system stacks in `tokens.css`.

Plates use chamfered corners (`clip-path`) and hairline keylines. Every board includes a `prefers-reduced-motion` block that stops its animations.

## Limits

The boards are drawn at one size, 1440x900. They do not specify behaviour at other viewport sizes. The game viewport in each board is a placeholder; unit and structure renders are the game's own.
