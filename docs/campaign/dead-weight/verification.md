# Campaign verification

The Command Desk opens tactical orders for a new deployment and takes you straight back into the field for a checkpoint. When the decisive hit lands, the game stops damage and the mission clock, starts saving and lets the destruction play out. If your forces can see the target but it’s outside the frame, the camera pans over at the current zoom and heading. Reduced motion skips the travel, and fog still hides anything your forces can’t see.

The result appears once the game knows whether the save succeeded and the last visible blast, collapse or aircraft impact has finished. Captures and escapes usually need only a short pause. The service record keeps both endings alongside mission times and district choices.

## Current campaign checks

Each battle report gives the military result first, then follows someone affected by the order. In **Return Fire**, turning the strike back on the flagship leaves the admiral calling the bunker he tried to destroy to ask for a tow. Winning mission 9 reveals **The Fracture**. All ten accounts trace the blast to the damaged Singularity Core and show who survived the commander's decision. The service record keeps only the endings earned in play.

| Coverage | What was checked |
| --- | --- |
| Five commands and 45 missions | All eight languages have objectives, orders, both plans and 53 accounts of the aftermath. The 90 plan reports have 16 additional versions for equipment saved or lost in A1, A8, C6 and R5. Older records without that information use the plan report. |
| Loadouts | Each of the 15 decisions offers two refits and standard deployment. Tests compare all 30 formations or upgrades against the live grants, check public map markers and cover cancellation, double input, delayed writes and save recovery. |
| Legends | Each faction’s Legend deploys in missions 4–9. The fourth briefing introduces the Legend. The browser selects them with **0** and activates a real ability. The first victory in mission 9 awards the Skirmish unlock. |
| Simulation and checkpoints | Both plans won on three difficulties with weather enabled and disabled, for 540 victories. Across 1,342 checkpoint restores, final states matched uninterrupted battles and all field messages resolved. |
| Openings | No wins from 270 idle trials or 1,176 single attack orders. Both Rustborn finale plans won on Standard with every whole-second delay from 0 to 25 seconds before the first order. |
| Tactics | Glassbone can pay for a rack with fresh Vitrix and fight for the next one or trap the trucks by cutting power to the lift. Chitin can flank the guns through the canal or spend one surviving loader and 30 Vitrix to grow a bridge and deploy a second pack. |
| Campaign history | 360 runs through saved profiles covered 3,240 mission victories, including alternate histories, optional refits and mixed plans. |
| Browser | Ten independent campaigns covered 90 victories and ten launches of The Fifth Claim. A shared profile finished 50 battles, reloaded and recovered the exact headline and account for all ten endings. |
| Reading the orders | 10,976 layout checks covered 45 desk selections, 45 briefings and 106 results in each of eight languages at seven viewport sizes. Another 4,800 checks covered all 15 loadout decisions at ten viewport sizes in the same eight languages. On narrow screens the briefing scrolls while the deployment button stays accessible. |
| Field radio | The browser fetched and decoded 48 English calls. Each passed a comparison against the unfiltered voice at matching pitch, including hostile transmissions, and caption timing stayed within 1 ms of playback. The ledger also lists five scores and eleven effects. |

### From the foundry to the blockade

The old [desk](pre-refit.jpg) could lead straight to a [skip warning](skip-refit.jpg). The [current desk](loadout-desk.jpg) brings the player to the [equipment comparison](loadout-compare.jpg). Inspecting the Strikers marks the yard at C4. The selected Blast Walls stay listed beside **Deploy**. Moving off the Strikers returns the [map to B3](loadout.jpg).

| Hot Metal loadout | What to look for after deployment |
| --- | --- |
| Cast a spare screen | [Six K-9 Strikers at the yard](loadout-strikers.jpg), including the two reinforcements |
| Fortify the west bed | Four K-9 Strikers and [three Blast Walls at B3](loadout-walls.jpg) |
| Standard deployment | Four K-9 Strikers with no extra walls |

Open **Orders** to check the saved choice. Back out, return to the desk and resume the checkpoint. The force should be unchanged. Restarting gives the same starting equipment once. A previous victory can also supply a tank, independently of the loadout.

For a manual check, play **Punch In** twice. Drop the hopper once, then keep the press intact. Both reports should tell you the bunker survived and explain why **Hot Metal** starts with different armor. On reaching **Return Fire**, compare the first victory with a replay using the other plan. Both accounts should remain in the service record, and only the first win should award a memento.

To check the Legend handoff, finish mission 3 on a fresh command. Verify that mission 4 introduces the Legend before deployment. Use **0** and try the suggested order, then resume a checkpoint taken during its cooldown. The original effect and cooldown should survive without a second Legend appearing. Confirm that the district visit has no deployment and mission 5 offers a new tactic. In standard Skirmish, check the same faction before and after the first mission 9 victory. Only the second game should open with the Legend at the Yard.

## Previous checks on the mission-only build

| Scope | Result | What the check establishes |
| --- | --- | --- |
| Repository | `bun run verify:all` passed | 3,429 tests in 379 files, 18 release checks, 41 compiled WebGL2 shaders, zero duplicate blocks and a browser session on the production build. |
| Maps | 45 operations and 15 districts | The specifications, including optional values, and every data field in the loaded maps matched the previous campaign. See [survey checks](../../../tests/deadWeightSurveys.test.ts). |
| Individual battles | 540 victories | Both plans on all three difficulties, with and without weather. Checkpoint restores agreed with uninterrupted runs on plan, simulation tick, units, buildings and resources. |
| Prior build comparison | 46,795 samples across 540 paired runs | Compared against `e59edc63` at each pilot decision and on completion. Ticks, plan, outcome, checkpoint times, resources, unit positions, health, targets and building progress matched. |
| Checkpoints | 1,346 reloads | 672 with weather and 674 without. |
| Nine-operation campaigns | 360 campaigns and 3,240 victories | Saved profiles between operations, first victories, replay branches, both refits, skipped refits and mixed plans. |
| Opening shortcuts | Zero wins | 270 idle trials and 1,176 single attack-move trials. The observation windows are bounded. |
| Production browser paths | 90 victories | All 45 missions under both plans. All checkpoint counts matched. A repeat of I1B finished eight ticks earlier. Both builds reproduced the same two finishes at the corresponding order times. All 40 paired input schedules matched. Also tested the 15 district visits and ten launches of The Fifth Claim. |
| Shared browser profile | 50 victories | Completed five campaigns, reversed the last decision in each, reloaded and checked all ten distinct results in the service record. |
| Recovery | Ironbloom 1B | Muted audio, saved after first contact, reloaded, lost the bunker, retried, won, then reloaded at the result. Mission 2 was available. |
| Offscreen destruction | Ironbloom 1A | With the camera pointed across the map, it reached the crawler during the blast. The battle tick stayed frozen. |
| Browser entry | First visit and return | A fresh profile offered its installer and browser play. A repeat visit opened Home with the installer still available. Campaign opened the Command Desk directly. |
| Menu and localization | Eight languages and five display sizes | 1,920 layout checks across the desk, orders, district and result screens. Text checks cover captions, plans, objectives, consequences and live reports. |
| Recordings | 60 field assets | FFmpeg decoded 44 English transmissions, five scores and eleven effects. All measured durations were within 1 ms of the ledger. Web and desktop copies matched byte for byte. |
| Faction processing | Five vocoders | Every field call produced a signal distinct from a dry recording at the same pitch. The browser checked captions against the adjusted duration, pause, mute, volume, slow loading, cancellation and hostile transmissions. Separate tests exercise guest voices, sound effects and the announcement queue. |
| Authoring | Standalone WebGL preview | The editor opened on a silent draft. Invalid input, custom shots, identical words from different speakers, shot stepping, timing and a round trip to archived performances were exercised. Unit tests cover 225 camera presets. |

The I1B recovery check includes a real reload, defeat and retry. The browser can advance between clicks. Starting the recovery pilot on tick 1 gave a victory at tick 555. Starting on tick 2 gave a victory at tick 547. Both behaviors occurred in both builds.

The scripted pilots know the layout. They issue orders and advance the actual simulation. These checks establish winnable routes and detect changes in behavior. Human playtests still matter for balance, clarity and the sound of a mix on different speakers.

![Service record after reloading ten final victories](victories.jpg)

## Repeat the checks

Run from the repository root after `bun install`. Close any existing local development server before starting the audio verifier, which opens its own temporary browser profile and server.

```sh
bun run test tests/deadWeight*.test.ts tests/legend*.test.ts tests/campaignLegendDeployment.test.ts tests/campaignShotList.test.ts tests/pentadOpening.test.ts
node tools/verify-field-voices.mjs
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

The [checkpoint runner](../../../tools/deadWeightTrial.ts) opens a fresh field on each accepted save. It checks the tick, checkpoint, revision, difficulty, pending order, report, alloy, wreck sequence, corrosion, terrain, impact depth, walk grid and build grid. The [result comparison](../../../tools/deadWeightCampaign.ts) checks the full Legend roster, including active effects, recovery and cooldowns. It also compares victory, defeat, plan, tick, unit and building state, resources and each side’s defeat status. Interpolation and presentation events are outside that comparison.

The [opening test](../../../tools/deadWeightOpenings.ts) waits a second for deployment and either leaves the army alone for up to 240 more simulation seconds or sends one attack-move and watches for up to 127 more seconds. A win in either test fails the run. The unresolved column counts battles still running at the cutoff. A longer wait or a different order could produce a different outcome.

| Opening | Defeated | Unresolved | Won |
| --- | ---: | ---: | ---: |
| No orders | 114 | 156 | 0 |
| One attack-move | 296 | 880 | 0 |

**Prize Law** is a useful check on who issues the orders. Once the player captures the workshop, the siege unit and two skimmers should wait for a target. With June present, the previous automatic assault could sink all three barges without a second order.

### Browser and desktop

Run `node tools/render-mode-projections.mjs` to rebuild the six Game Modes formations from the game’s models. The renderer uses a local development server and a temporary Chrome profile. The results live in `assets/lobby-bg/briefs/`. Run `bun run assets:versions` after changing the images.

Run `node tools/render-refit-projections.mjs` and then `bun run assets:versions` to refresh the 30 transparent campaign images. [Formation poses](../../../tools/refitShots.ts) use the game’s models. The [browser renderer](../../../tools/render-formations.mjs) fits each formation to a 640 × 320 image. The game loads the two images for the selected operation from `assets/campaign/refits/` and reuses them for the larger preview.

[Browser verification](../../../tools/verify-dead-weight.mjs) uses an isolated Chrome profile per path. It enters every refit through the main action, inspects both options, cancels and checks that the decision remains open. The A run confirms equipment in the district and the B run chooses it on the map. The `--shared` run takes standard forces and keeps all five campaigns in one profile. After a cold reload it compares the saved reports with what the player saw at victory, then starts a regular Skirmish with each faction to check that replaying the ending preserved its first memento. Set `CHROME_BIN` if needed.

The first example starts a development server and exercises the muted recovery sequence. For production, build the client, serve it on a loopback address and run the last two commands in a second terminal using the printed port.

```sh
node tools/verify-dead-weight.mjs I --plan=B
bun run build
bun run preview --host 127.0.0.1 --port 5394
node tools/verify-dead-weight.mjs http://127.0.0.1:5394
node tools/verify-dead-weight.mjs http://127.0.0.1:5394 --shared
```

With the desktop prerequisites installed, use a separate checkout or stop the web preview before replacing its output. Both builds include the current campaign audio. Web, desktop and single-language builds omit the historical films, voices, score and picture cuts. The [screening room](../../../tools/campaign/README.md) reads its reference media directly from the checkout.

```sh
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml
bun run tauri:build --no-bundle
```

## How a battle reaches the player

| Changing this part of the game | Start here | Keep in sync |
| --- | --- | --- |
| Orders and terrain | [Operation catalog](../../../src/game/campaign/deadWeight/book.ts), [dispatches](../../../src/game/campaign/deadWeight/dispatches.ts), [map loader](../../../src/game/map/campaign/warMap.ts) | Stable mission IDs, cells, teams, starting roster, map sites, legal actions and the translated briefing. |
| Live battle | [Scenario](../../../src/game/campaign/deadWeight/scenario.ts), [operation scripts](../../../src/game/sim/operations/war/index.ts), [battle helpers](../../../src/game/sim/operations/war/battle.ts) | Team 0 is the player. The remaining seats are enemies of one another. A mission resolves through simulation results. |
| Opposition | [Enemy commands](../../../src/game/sim/operations/warEnemy/index.ts), [sight](../../../src/game/sim/operations/warEnemy/intel.ts), [supply](../../../src/game/sim/operations/warEnemy/supply.ts) | The campaign issues its own orders instead of running the skirmish commander. Check sight per army, spending, reserves and what happens after the enemy loses its factory. |
| Battlefield controls | [Field report](../../../src/game/campaign/deadWeight/fieldOrders.ts), [HUD](../../../src/ui/warField.ts), [order handling](../../../src/game/sim/netCommands.ts), [payload checks](../../../src/net/netSync.ts) | The HUD reads the report. Only a current, available order can occupy the pending slot. Simulate the underlying event again after pause and on retry. Moving targets must disappear from live tracking under fog. |
| Singularity Core | [Custody](../../../src/game/sim/operations/war/pentad/custody.ts), [orders](../../../src/game/sim/operations/war/pentad/transfer.ts), [tests](../../../tests/deadWeightFinales.test.ts) | Keep one physical device. Test a drop, enemy recovery, a contested socket, interrupted power, cancellation and both final commitments. Campaign custody cannot be spent on production. |
| Field audio | [Recordings and deployment calls](../../../src/game/campaign/deadWeight/lines.ts), [mission triggers](../../../src/game/sim/operations/war/), [mixer](../../../src/engine/campaign/warSound.ts), [vocoder](../../../src/engine/audio/vocoder.ts) | Route each take by the transmitting faction, including hostile intercepts and mimicry. Radio follows playback time and captions survive mute. A restored checkpoint must stay silent until the next new event. |
| Returning to the desk | [Session](../../../src/ui/warSession.ts), [writes](../../../src/ui/warProgress.ts), [records](../../../src/game/campaign/deadWeight/records.ts), [migration](../../../src/game/campaign/profileMigrations.ts) | Verify the first win, replay, alternate carryover, legacy access and both final plans after a cold reload. Preserve progress if a write fails. |

### Save and replay boundaries

- The live field revision is `dead-weight-1`. The profile revision is `dead-weight/1`. Old mission IDs still identify the same chapter positions. The earlier campaign record and checkpoint are retained with the migrated profile. An old checkpoint cannot resume into different objectives.
- A migrated unlock gives access without awarding a victory. The next mission imports only results and plan choices from the selected command’s history plus the applicable home refit. A direct jump without a preceding record starts with ordinary forces.
- Saves and full snapshots carry campaign state. Guest projections exclude private enemy orders, the full terrain record and the global wreck sequence. The campaign remains single-player. See [terrain](../../../tests/deadWeightTerrain.test.ts), [wreck identity](../../../tests/deadWeightDebris.test.ts), [army state](../../../tests/deadWeightArmies.test.ts) and [storage recovery](../../../tests/deadWeightRecovery.test.ts).
- The match replay simulation version advances to `2.21.0`. Chitin no longer receives an invisible regeneration tick through pavement. This also affects skirmish. Recordings made under earlier rules can diverge. This compatibility warning is separate from replaying chapters in the service record.

## Radio and archival boundaries

The [recording ledger](audio.json) and [durations](../../../src/engine/campaign/warTakes.ts) cover 48 English transmissions. Five open fresh deployments in I1, I4, I5, I8 and C1. The other 43 depend on battlefield events. Check the tow in I2, the west spotter in I8, the live receiver in G9 and the swarm’s choice of target in R5. Run the alternate plan where the event never occurs and check for silence. Orders and victory reports carry the story even when a player misses a call.

Each recording has a new ID. Old checkpoint logs must never start a new performance for a retired ID. Combat alerts and sounds can still play when a radio condition fails. In C8 the lure is itself the alert, so its translation must match the caption.

Keep archived catalogs, translated transcripts, authored mission logic, voice performances and staging styles on the tool side of the build. A profile can still identify an old checkpoint or choice. The game never needs to mount a film to recognize that record. Use the [screening room](../../../tools/campaign/README.md) for new shots.

## Human playtest plan

Use a fresh profile and leave the guide closed for the first attempt. Alternate sound on and off across sessions. Record the first meaningful command, the first loss the player can explain, the point at which they change their plan and their own description of what carried forward. Keep observations separate from suggestions made after the attempt.

1. **Punch In → Hot Metal.** Ask what is threatening the bunker, what could interrupt it and why the next battle began with that force. Compare a collapsed hopper with a preserved press. A design target is four of five first-time players naming a threat and a useful response without help.
2. **The Black Car ↔ Two Trains Leave.** Ask which car carries the record, who can tell and when. Try a blackout before the observer sees the twin and another after it has seen it. Watch for a player choosing to capture the gun on the next attempt.
3. **The Weight of a Ship ↔ High Water.** Give the player the opposite bank of the river. Ask them to predict what a loader will do, then watch whether they change position or change targets when the flood comes.
4. **Steal the Factory.** Put the workshop under pressure. Watch for a player baiting one rival into another. After losing the trailer, check whether they can identify the engineer’s recovery option in time.
5. **Final Approach and Open the Sky.** Ask who has the Core, what is powering the socket and what each commitment will cost. Check the answer while the carrier is moving, after a death and during a transfer. Verify the answer remains legible with audio muted.

Investigate any loss a player cannot explain from visible events, any victory bought by a single unopposed move, and any replay where the only alternative the player can name is a larger army. Keep viable tactics that the scripted pilots missed.
