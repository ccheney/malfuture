# MALFUTURE · Campaign HUD and deployment

You own the campaign interface redesign. Start after the Legend changes are in place. Read `AGENTS.md`, play the current flow, then implement and playtest the redesign in the game. Deliver working UI.

## Start with a player who only presses the obvious button

Play Ironbloom’s **Punch In** and advance to **Hot Metal**. Look at the [Command Desk after mission 1](pre-refit.jpg). The gold **Start Mission** button draws your eye away from three small choices in the right column. Press it and a [Standard deployment warning](skip-refit.jpg) offers **Cancel** or **Skip refit · Start mission**. Neither lets you compare the refits. Fix the path that led there.

Following the primary action should bring the commander to a tactical display of the yard they’re about to defend. All three deployment options should be visible together.

- **Cast a spare screen** brings two extra K-9 Strikers to the yard.
- **Fortify the west bed** puts three Blast Walls facing the span at B3.
- **Standard deployment** keeps the existing force unchanged.

Make the tradeoff clear before they commit. For example, preview the Strikers in the roster, then highlight the western approach when they inspect the walls. Use actual mission data and only locations the briefing can reveal. Once they make a choice, show exactly what’s going into battle and give them one unmistakable **Deploy** action. They can still change their mind until they commit.

## Make every decision part of the game

- Guide players from orders through any outstanding decision to deployment every time. All five factions offer refits before missions 2, 5 and 8. Put all 15 decisions on the main path. Show both refits and an explicit standard option. Never preselect a skip, hide a choice behind hover or interrupt deployment with a routine skip warning.
- Keep the path short. If there’s no pending decision, go right to orders with any committed equipment visible. Keep the district visit available. Allow inspection and return without spending the choice. Honor decisions already made at the desk or in the district. Resume a checkpoint directly in the saved fight.
- Distinguish **equipment for this operation** from **battle plans A and B**. A refit changes the starting force. The commander can switch tactics during battle. Never ask them to choose an ending up front.
- Redesign the Command Desk, district, briefing, in-battle Orders, victory, defeat and confirmations as connected parts of the same tactical display. Keep the map or battlefield in view where it helps. Use the [combat HUD](legend-field.jpg) as your visual reference. Carry its typography, faction insignia, unit art, map markers, focus states and sound cues into deployment. Replace stacked web dialogs and form styling. A new border around the same pop-up won’t solve the problem. Give each screen one clear next action. Reserve explicit warnings for real risks such as overwriting a checkpoint or resetting a command.
- Make focus, preview and selection visually distinct without relying on color alone. Support mouse, keyboard and controller. Back and Escape must be safe. Respect mute, volume, reduced motion and pause state. Keep copy concise and localize it in all eight languages.

## Protect the game

Trace `renderDistrict`, `deploy` and `openLayer` in `src/ui/deadWeightDesk.ts`, then follow `deadWeightDeskModel.ts`, `deadWeightDeskParts.ts`, `deadWeightHome.ts`, `warSession.ts`, `warProgress.ts` and `warField.ts`. Check `src/game/campaign/deadWeight/{preparations,records}.ts` and `src/game/sim/operations/warPreparation.ts`. Commit the choice once before `warCarryover` reads it. Handle slow saves, failures and double presses. Keep HUD styles in `styles/hud/` and use existing save and input systems.

Preserve all 45 missions, combat rules, difficulty, radio, faction voices, fog of war, replay branches and saved outcomes. Keep the mission-four Legend introduction, tactics through mission nine, 0 shortcut, Skirmish unlock and first memento. Let the camera pan and final explosion finish before showing results.

## Prove it works

Start with a fresh profile. Record the Ironbloom 01 → 02 handoff before and after. A first-time player should be able to tell what each choice adds, what they selected and how to change it without reading a tooltip. Follow only the primary action until the choice appears. Verify all three deployments against the units and defenses actually on the map. Test every faction’s refits, both entry paths, cancellation, reload, resume, restart, replay, victory and defeat. Check a small laptop, a larger display and a language with longer labels.

Extend the campaign tests and `tools/verify-dead-weight.mjs` to catch silent skips, premature saves and duplicate grants. Run `bun run verify:all`. Report the changed files, test results and remaining limitations. Include screenshots of the choice, its map preview and the deployed result.
