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
| `Menu.dc.html` | Dialog, command menu | Pause menu that opens from `MENU`, with a two-step surrender control that replaces `GIVE UP` in the top bar |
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

## Deviations from the boards

These changes follow owner review of the live game and replace what the boards show.

- **One alert stack, bottom-left.** The boards put the under-attack alert and LOW POWER at the top centre (`Main.dc.html`, `HudBase.dc.html`) and toasts in a column on the right. The game has one stack instead, `#alert-stack`, the first child of `#bottom-left-stack`: it sits 8 px above the inspector card when one is open and on the 12 px bottom edge when not. It is 316 px wide, so it ends left of the tactical dock and of holo-comms at 1024 px and up. Chips stack upward, the newest lowest; LOW POWER is pinned at the base and replaces its own periodic reminder chip. Pause, placement and cursor-mode banners stay at the top centre. In observer mode the minimap holds that corner, so the stack moves to the top, left of the caster dock.
- **Alert chips merge.** Alerts of one family within 32 world units (16 tiles) of a chip on screen refresh that chip and count it (`×N`) instead of adding one. Base, unit and harvester attacks and enemy detected are one family. A combat chip lives 8 s after its last ping or hit; other chips keep their own time. Other placed alerts merge only with the same text there, and notices with no place merge by their text. At most four chips show, three in windows 850 px tall or less. The rules live in `src/ui/alertStack.ts` and are presentation only: sim pings, voice cues and the `B` jump to the latest alert are unchanged. Clicking a chip that has a place moves the camera there and keeps the chip; clicking any other chip dismisses it. The `JUMP TO ALERT` button shows only as a fallback, for a non-attack alert when no chip has shown for 10 s.
- **The inspector card has no fixed height and never scrolls.** It grows upward to fit its stats, chips and description; chips and tags wrap inside the card. The relic vault chip reads `Relic Vault T3 · 3 Cores` and lists its bonuses in its tooltip. At 1420 px and narrower the map-object card is 420 px wide like the others, so it ends left of the tactical dock. The left intel column ends above the card at any card height.

## Limits

The boards are drawn at one size, 1440x900. They do not specify behaviour at other viewport sizes. The game viewport in each board is a placeholder; unit and structure renders are the game's own.
