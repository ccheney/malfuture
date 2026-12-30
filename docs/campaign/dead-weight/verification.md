# Dead Weight · Implementation and verification

[Field guide](README.md) · [Battle tactics and spoilers](operations.md) · [Design treatment](../proposals/dead-weight/README.md) · [Recording ledger](audio.json)

The main menu opens the Command Desk. A new profile can choose any of the five commands. Each has nine operations and two possible final orders. There are 30 base battles, six fixed detachments, six battles where the means of production are at stake and three mobile operations. Nineteen battles have multiple enemy commands. The final battle of the Chitin campaign puts all five armies on one map.

## What ran

| Check | Observed result | What it establishes |
| --- | --- | --- |
| Repository | `bun run verify:all` passed | 3,397 tests in 374 files, 18 desktop release checks, 41 compiled WebGL2 shaders and zero duplicate blocks reported. Formatting, types, lint, production build and session checks passed. |
| Individual battles | 540 of 540 successful routes | 45 battles × 2 plans × 3 difficulties × 2 weather settings. Each won on the requested plan from a standalone start. |
| Checkpoint comparisons | 1,346 restores across the 540 routes | 672 with weather and 674 without. Each run with restores agreed with a separate continuous run on the outcome, tick and compared combat state. |
| Nine-chapter campaigns | 360 of 360 runs, 3,240 victories | Reloaded campaign profiles between operations. Tested both refits, skipping, mixed decisions and continuing along a replay. Counts include repeated paths under different settings. |
| Opening orders | Zero wins in 270 idle and 1,176 single-order trials | Tested the initial force against each distinct opening marker on all three difficulties with weather on and off. Each trial was bounded. Other shortcuts could exist. |
| Production build in Chrome | 90 of 90 Standard missions | Ten complete paths from the desk, 15 district visits with both sites, 15 refits from the desk, ten ending replays and ten launches of The Fifth Claim. |
| One Chrome profile | 45 wins and five alternate finales, ten recorded endings | Earned both outcomes at every socket. Reloaded the page, checked the count and opened each specific recording from the War Archive. |
| Front menu in Chrome | All 40 command and language pairs at 961 × 600 | Previewed each order, opened the matching command and returned focus to the same portrait. Also checked 1024 × 768, 1280 × 720, 1440 × 900, arrow navigation and backing out while loading. The site-wide mobile screen replaces the desktop UI at widths of 960 pixels or less. |
| Recovery in Chrome | Passed on Ironbloom 1B | Muted sound and music, saved after the first kill, reopened the game, lost the bunker, retried, won, then reloaded during the film. Chapter 2 was available. |
| Text and audio | Eight text catalogs matched by key, 269 MP3s decoded | Five instrumental scores, 253 English voice takes and 11 effects. File durations matched the ledger. No unresolved English field templates appeared in the route or opening trials. |
| Desktop | macOS arm64 release binary built, 24 Rust tests passed | Played 18 missions through the desktop web assets in Chrome, including the Ironbloom and Chitin B endings and archive launches. |
| macOS WebView | 50 victories, ten endings | In a separate instrumented Tauri build, read the saved record after each win and checked both final orders for each command. Opened both films for every command. The hidden private WebView used simulated foreground visibility and frame callbacks. |

The positive trials use scripted tactics and know the mission layout. They advance the real simulation and issue orders. The Chrome checks use visible controls for deployment, home visits, results and the archive, inject a test pilot inside each battle and advance the simulation in fixed steps. They skip films. Two recordings use the normal game clock and sound. **Punch In** uses the regular camera, selection, movement and attack controls. **Open the Sky** follows a Chitin B campaign through its five-army finale. The scripted pilot issues orders during the fight while the camera follows the pins. The recording includes the final transfer, ending and archive. A separate pause check staged a field order, opened and dismissed Orders, and released the hopper only on resume.

These checks establish winnable paths and catch regressions. First-time comprehension, enjoyment, difficulty for human players and native-language quality remain unmeasured. The instrumented WebView run is separate from the ordinary release build. The local Apple Silicon preview uses a separate application identifier, an ad hoc signature and no updater. Its bundle passed `codesign --verify --deep --strict`. Distribution signing, notarization, installed updates, Windows and Linux are outside these checks.

<details>
<summary>Show the restored ending archive · spoilers</summary>

![The War Archive with ten of ten opposing accounts after reloading](endings.jpg)

</details>

## Repeat the checks

Run from the repository root with dependencies installed. The focused suite exercises field behavior, recovery, the desk, cinematics, sound and localized content. The full repository check also covers unrelated modes, shaders, release rules and the production build.

```sh
bun run test tests/deadWeight*.test.ts
bun run verify:all
```

Use the short operation code plus an optional plan letter to investigate a single fight. A trace prints force locations, resources, warnings and legal orders during the battle.

```sh
bun tools/deadWeightCampaign.ts G4B --difficulty=hard --trace=5 --compare --audit-text
bun tools/deadWeightHistory.ts I --matrix --replay
bun tools/deadWeightOpenings.ts I1 --matrix
```

The complete simulation runs below use the deterministic seed selected for each operation in the game. A path such as `ABBAABABA` names a plan for each chapter. A replay starts with an A history and follows B through the alternate record. Run in Bash or Zsh.

```sh
for weather in normal clear
do
  options=(--matrix)
  if [ "$weather" = clear ]
  then
    options+=(--clear)
  fi
  bun tools/deadWeightCampaign.ts "${options[@]}" --both --compare --audit-text || exit 1
  bun tools/deadWeightOpenings.ts "${options[@]}" || exit 1
  bun tools/deadWeightHistory.ts "${options[@]}" || exit 1
  for variant in --replay --refit=A --refit=B --refit=skip --plans=ABBAABABA --plans=BAABBABAB
  do
    bun tools/deadWeightHistory.ts "${options[@]}" "$variant" || exit 1
  done
done
```

The [checkpoint runner](../../../tools/deadWeightTrial.ts) opens a fresh field on each accepted save. It checks the tick, checkpoint, revision, difficulty, pending order, report, alloy, wreck sequence, corrosion, terrain, impact depth, walk grid and build grid. The [result comparison](../../../tools/deadWeightCampaign.ts) checks victory, defeat, plan and tick along with unit identity, type, team, health, position and overshield, building identity, type, team, health and progress, and each side’s resources and defeat status. Interpolation and presentation events are outside that comparison.

The [opening test](../../../tools/deadWeightOpenings.ts) waits a second for deployment and either leaves the army alone for up to 240 more simulation seconds or sends one attack-move and watches for up to 127 more seconds. A win in either test fails the run. The unresolved column counts battles still running at the cutoff. A longer wait or a different order could produce a different outcome.

| Opening | Defeated | Unresolved | Won |
| --- | ---: | ---: | ---: |
| No orders | 111 | 159 | 0 |
| One attack-move | 300 | 876 | 0 |

### Browser and desktop

[Browser verification](../../../tools/verify-dead-weight.mjs) uses an isolated Chrome profile per path. The `--shared` run keeps all five armies in one profile and verifies both endings after a cold reload. Set `CHROME_BIN` if auto-discovery cannot find Chrome or Chromium. The first example starts a development server and exercises the muted recovery sequence. For production, build the client, serve it on a loopback address and run the last two commands in a second terminal using the printed port.

```sh
node tools/verify-dead-weight.mjs I --plan=B
bun run build
bun run preview --host 127.0.0.1 --port 5394
node tools/verify-dead-weight.mjs http://127.0.0.1:5394
node tools/verify-dead-weight.mjs http://127.0.0.1:5394 --shared
```

With the desktop prerequisites installed, use a separate checkout or stop the web preview before replacing its output. Both builds include the current campaign audio. Desktop and single-locale builds omit the previous campaign’s large picture cuts. The regular web build retains those pictures for older clients.

```sh
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml
bun run tauri:build --no-bundle
```

## How a battle reaches the player

| Changing this part of the game | Start here | Keep in sync |
| --- | --- | --- |
| Orders and terrain | [Operation catalog](../../../src/game/campaign/deadWeight/book.ts), [dispatches](../../../src/game/campaign/deadWeight/dispatches.ts), [map loader](../../../src/game/map/campaign/warMap.ts) | Stable mission IDs, cells, teams, starting roster, map sites, legal actions and the translated briefing. |
| Live battle | [Scenario](../../../src/game/campaign/deadWeight/scenario.ts), [operation scripts](../../../src/game/sim/operations/war/index.ts), [battle helpers](../../../src/game/sim/operations/war/battle.ts) | Team 0 is the player. The remaining seats are enemies of one another. A mission resolves through simulation results. Camera cuts and button presses cannot award victory. |
| Opposition | [Enemy commands](../../../src/game/sim/operations/warEnemy/index.ts), [sight](../../../src/game/sim/operations/warEnemy/intel.ts), [supply](../../../src/game/sim/operations/warEnemy/supply.ts) | The campaign issues its own orders instead of running the skirmish commander. Check sight per army, spending, reserves and what happens after the enemy loses its factory. |
| Battlefield controls | [Field report](../../../src/game/campaign/deadWeight/fieldOrders.ts), [HUD](../../../src/ui/warField.ts), [order handling](../../../src/game/sim/netCommands.ts), [payload checks](../../../src/net/netSync.ts) | The HUD reads the report. Only a current, available order can occupy the pending slot. Simulate the underlying event again after pause and on retry. Moving targets must disappear from live tracking under fog. |
| Singularity Core | [Custody](../../../src/game/sim/operations/war/pentad/custody.ts), [orders](../../../src/game/sim/operations/war/pentad/transfer.ts), [tests](../../../tests/deadWeightFinales.test.ts) | Keep one physical device. Test a drop, enemy recovery, a contested socket, interrupted power, cancellation and both final commitments. Campaign custody cannot be spent on production. |
| Film and sound | [Film scripts](../../../src/game/campaign/deadWeight/filmReels.ts), [scene geometry](../../../src/engine/render/story/war/index.ts), [playback](../../../src/ui/deadWeightFilms.ts), [mix](../../../src/engine/campaign/warMix.ts) | Keep cue IDs, spoken copy, take durations, captions, outcome variants, skip behavior and reduced motion together. Check that a heard radio line does not play twice. |
| Returning to the desk | [Session](../../../src/ui/warSession.ts), [writes](../../../src/ui/warProgress.ts), [records](../../../src/game/campaign/deadWeight/records.ts), [migration](../../../src/game/campaign/profileMigrations.ts) | Verify the first win, replay, alternate carryover, legacy access and both endings after a cold reload. Preserve progress if a write fails. |

### Save and replay boundaries

- The live field revision is `dead-weight-1`. The profile revision is `dead-weight/1`. Old mission IDs still identify the same chapter positions. The earlier campaign record and checkpoint are retained with the migrated profile. An old checkpoint cannot resume into different objectives.
- A migrated unlock gives access without awarding a victory. The next mission imports only results and plan choices from the selected command’s history plus the applicable home refit. A direct jump without a preceding record starts with ordinary forces.
- Saves and full snapshots carry campaign state. Guest projections exclude private enemy orders, the full terrain record and the global wreck sequence. The campaign remains single-player. See [terrain](../../../tests/deadWeightTerrain.test.ts), [wreck identity](../../../tests/deadWeightDebris.test.ts), [army state](../../../tests/deadWeightArmies.test.ts) and [storage recovery](../../../tests/deadWeightRecovery.test.ts).
- The match replay simulation version advances to `2.21.0`. Chitin no longer receives an invisible regeneration tick through pavement. This also affects skirmish. Recordings made under earlier rules can diverge. This compatibility warning is separate from replaying chapters in the War Archive.

## Human playtest plan

Use a fresh profile and leave the guide closed for the first attempt. Alternate sound on and off across sessions. Record the first meaningful command, the first loss the player can explain, the point at which they change their plan and their own description of what carried forward. Keep observations separate from suggestions made after the attempt.

1. **Punch In → Hot Metal.** Ask what is threatening the bunker, what could interrupt it and why the next battle began with that force. Compare a collapsed hopper with a preserved press. A design target is four of five first-time players naming a threat and a useful response without help.
2. **The Black Car ↔ Two Trains Leave.** Ask which car carries the record, who can tell and when. Try a blackout before the observer sees the twin and another after it has seen it. Watch for a player choosing to capture the gun on the next attempt.
3. **The Weight of a Ship ↔ High Water.** Give the player the opposite bank of the river. Ask them to predict what a loader will do, then watch whether they change position or change targets when the flood comes.
4. **Steal the Factory.** Put the workshop under pressure. Watch for a player baiting one rival into another. After losing the trailer, check whether they can identify the engineer’s recovery option in time.
5. **Final Approach and Open the Sky.** Ask who has the Core, what is powering the socket and what each commitment will cost. Check the answer while the carrier is moving, after a death and during a transfer. Verify the answer remains legible with audio muted.

Investigate any loss a player cannot explain from visible events, any victory bought by a single unopposed move, and any replay where the only alternative the player can name is a larger army. Keep viable tactics that the scripted pilots missed.
