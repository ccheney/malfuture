# HUD redesign boards

Design source for the MALFUTURE HUD and front-end redesign: fifteen fixed 1440x900 boards. Ten cover the in-game HUD, its dialogs, and its component states; five cover the front end, from the main menu to match setup. The boards are reference material for the implementation issues. Nothing in `src/` or `styles/` loads them.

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
| `FrontMenu.dc.html` | Front end, main menu | Continue slot, the six game modes with a brief per mode (players, map pool, map strip, win and lose routes), Multiplayer entry, bottom bar with Guided Skirmish, Saves & Replays, Field Manual and settings |
| `FrontSetupSiege.dc.html` | Front end, solo match setup | Mode tab strip, mode header with win and lose routes, Battlefield column, Commanders roster with player count, faction brief, Rules and Mutators tabs, Deploy footer; drawn on Siege Protocol 4P co-op, every mode is clickable |
| `FrontSetupRoom.dc.html` | Front end, multiplayer room setup | The match setup inside a room: room bar (code, invite link, public or private, observer, fast link, manual invite, leave), six-commander roster with editable callsign and ready states, lobby comms with translation, Ready Up and Launch Match; drawn on Skirmish 6P Six-Sector Ring 3V3 |
| `FrontMapBrowser.dc.html` | Front end, map browser | Player-count and biome filters, map cards, selected map detail, Custom Seed generator |
| `FrontMultiplayer.dc.html` | Front end, multiplayer | Callsign, Quick Match by size, Host Private Room, Join by Code, Manual Link steps, open lobbies list with mode filter |

## Design rules

- Structures build on placement. Clicking a structure card enters placement mode, and construction starts when the footprint is placed. A structure card shows a placing state and then on-site construction progress; it has no ready state. Units and research queue inside the card with progress and a count.
- A card the player cannot afford shows the shortfall for each resource (VTX and Alloy), not only a disabled look.
- Production categories (Structures, Droids, Vehicles, Research) are a vertical rail to the left of the card column.
- The UI carries no instructional text. Controls explain themselves through shape, state, and hover.
- Text on a cyan fill is dark (`#06121a`).
- The settings icon is a cog.

## Front end

The five front-end boards replace the Skirmish Setup dialog (`#skirmish-dialog` in `index.html`). The game opens on a main menu that lists the six game modes. Choosing a mode opens a full-screen match setup whose tab strip switches between modes, so the roster, map, and rules each get a full column instead of sharing one dialog.

### Where the dialog controls go

| Skirmish Setup control | Front-end place |
| :--- | :--- |
| Game mode select | Main menu mode list; the tab strip on the match setup |
| Solo or multiplayer toggle | `MULTIPLAYER` on the main menu, or `HOST ONLINE` in a mode brief |
| Map category tabs and map cards | Battlefield column (previous, next, `CHANGE MAP`); `CHANGE MAP` opens the map browser |
| Custom Seed panel | Custom Seed card and generator in the map browser |
| Siege `Include Skirmish Maps` (`#lobby-siege-include-skirmish`) | Switch in the Battlefield column header, Siege Protocol only |
| Commander slots | Commanders column; all six rows show without scrolling |
| Player count and team presets | Selector in the Commanders header |
| Mode settings | `RULES` tab, with the rules text of the chosen option |
| Starting credits | `RULES` tab |
| Mutators | `MUTATORS` tab, defaults from `EXPANSION_MUTATOR_DEFAULTS` |
| Faction brief | Card under the roster in solo; tooltip on the faction picker in a room |
| Callsign | Editable on the host's own roster row in a room, and on the Multiplayer screen |
| Room code, invite, public or private, observer, fast link, manual invite, leave | Room bar on the room setup |
| Lobby chat | Lobby comms under the roster in a room |
| `Guided Skirmish` (`#btn-guided-skirmish`) | Main menu bottom bar, and beside `DEPLOY` on a solo Skirmish setup |
| `Resume Battle` (`#btn-resume-skirmish`) | The main menu `CONTINUE` slot while a match is running |
| Spawn legend (`#lobby-spawn-legend`) | Removed; each roster row's colour matches its spawn marker on the map preview |

### Decisions

- A mode's kind label says what the mode is. Skirmish reads `Base Conquest` in place of `Classic RTS` (`src/ui/lobbyModeBriefs.ts` and the default text in `index.html`), in line with `Co-op Wave Defense` or `Citadel Assault`.
- Monolith Siege and Nomadic Protocol take every catalog map from 2P to 6P, as the lobby's map tabs already allow, plus their own maps (owner decision). Two places in `src/ui/dialogs.ts` still narrow that range: `_selectGameMode` resets Monolith to 2P-4P and Nomadic from 3P to 4P on entry, and `_buildQuickMatchLobbyConfig` clamps Quick Match the same way.
- Monolith Citadel and Iron Bastion take 2, 3 or 4 players and Caravan Wastes 2, 4 or 6. On those maps the Commanders header shows a player-count selector in place of team presets.
- Tactical Gauntlet's accent is `#4d8dff`. It has no token in `styles/hud/tokens.css`.
- The open lobbies list shows and filters by mode. `OpenLobbyEntry` (`src/ui/dialogs.ts`) carries no mode today, so it needs one.

### Rules the boards take from the lobby

The lobby code owns these rules; the boards draw them and the implementation keeps them.

- Team presets (`_renderTeamPresets`): none at 2P, `FFA` and `2v1` at 3P, `FFA` and `2v2` at 4P, `FFA`, `3v3` and `2v2v2` at 6P.
- Monolith Siege presets split defenders and attackers: `1v1` at 2P, `1v2` and `2v1` at 3P, `1v3` and `2v2` at 4P, each with a swap. The boards draw one defender and no split selector; follow the lobby.
- Siege Protocol counts are `1P Solo` to `4P Co-op` solo and `2P Co-op` to `4P Co-op` online, capped by a skirmish map's own player count.
- Tactical Gauntlet is `Solo 1P` solo, with `2P Co-op` locked, and `2P Co-op` online (`#gauntlet-coop-group`).
- Mutators (`_syncMutatorVisibility`): Diplomacy and Sacred Resonators are hidden for Siege Protocol, Monolith Siege and Tactical Gauntlet; Relic Victory is hidden for Monolith Siege, Tactical Gauntlet and Endless Siege.
- Mode names, kinds, taglines, win and lose routes, and setting text come from `src/ui/lobbyModeBriefs.ts`. Board text is a snapshot of it.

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

The boards are drawn at one size, 1440x900. They do not specify behaviour at other viewport sizes. At 1280x720 the 6P room setup does not fit as drawn: lobby comms would move to a tab beside the roster, or the roster rows would shrink. The game viewport in each board is a placeholder; unit and structure renders are the game's own.
