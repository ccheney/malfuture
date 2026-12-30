# MALFUTURE · Dead Weight

Aurelia has found a way to land its fleet. A ship touches water at Sunken Harbor. Nine hundred kilometers inland, a factory takes the impact. The scale at Gate 47 still reads eighty thousand tons.

Select **Campaign** to open the Command Desk. To compare the five openings first, point to **Campaign** and move across the portraits. Choose a portrait to go straight to that army’s desk. All five commands are available on a new profile.

![Chitin’s first battle at Twin Seep Caldera on the campaign menu](menu.jpg)

To play from a checkout, run `bun install` and `bun run dev`, then open the local URL printed by Vite.

## Choose the war you want to fight

Each campaign tells a different version of the same twelve days on Vesper. A faction can die in one history and win another. The other four remain enemies, even when their fire helps you.

| Command | What you want | A battle worth replaying |
| --- | --- | --- |
| Ironbloom Syndicate | Save the shift and find out who put the mill under the fleet. | In **The Black Car**, use the weighbridge to find the recording or fight for the wreck. |
| Glassbone Collective | Hunt the people who used your voice to authorize the strike. | In **Two Trains Leave**, blind the observer, send a decoy under the rail guns, then get the real car through. |
| Chitin Covenant | Carry a brood into orbit or drag the ring-cities underground. | In **High Water**, use the same river that Ironbloom can turn against you in **The Weight of a Ship**. |
| Aurelia Directorate | Bring the ships down before their tugs fail. Decide who pays for it. | In **Hostile Takeover**, finish a Sovereign Spire under attack and use its beam against the rival works. |
| Rustborn Nomads | Steal the ship and the tools to move it. | In **Steal the Factory**, fold the workshop, leave a hotter machine in the swarm’s path, then set the garage down and put it to work. |

## Your first two battles

![The five commands and the decision at Gate 47](desk.jpg)

1. Choose **Ironbloom** and **Punch In**. The first beam destroys the vacant scale. The next ship is aimed at the shift bunker. The briefing and **Orders** both pause the battle.
2. Use **F** with the default bindings to select the force. The location buttons in the field report center the camera. Right-click the crawler itself to focus fire. If the escort pins you down, move a gun close to C3 and drop the hopper. To save the press, use the boiler flank at A3 and keep the gantry standing.
3. When the first crawler dies, the pit crew joins you. Watch where the other crawler runs. An Anvil across the beam buys time. The bunker has to survive the last shot.
4. After the report, visit the Time Office or choose a refit at the desk. The spare screen adds two Strikers. Fortifying the west bed gives cover. Skipping still gives you a full starting force.
5. In **Hot Metal**, a surviving press supplies an extra hull. With either opening you have 3,990 Vitrix. A turbine, refinery and assembly building leave 540. Cut a tow before the hull reaches the garage or it comes back shooting. Destroy the garage and both road guns to break out.

![The first targeting shot in the foundry](foundry.jpg)

## How to read a battle

- **A and B** describe tactics. The battlefield records what actually happened. Saving the press, reversing a loader and keeping a decoy alive can all change later fights.
- **Space** pauses combat with the default bindings. A field action marked **Queued for resume** takes effect on the next simulation step. You can still move the camera and give unit orders. Closing **Orders** preserves a tactical pause.
- **Orders** holds the situation, plans, public survey, previous result and recent transmissions. Map labels mark surveyed positions. A mobile contact updates while visible. Check the current view before firing.
- **Detachment** starts with a fixed force. **Build** has a working economy. In **Turnaround** you fight for the means to produce. **Mobile** operations make the location of the works part of the fight.
- **Gentle**, **Standard** and **Hard** change pressure, response windows and reserves. A loss report shows the cause. Choose **Retry checkpoint** to return to the last saved position or **Restart mission** for a fresh battle.
- Each ninth chapter has one physical **Singularity Core**. Kill the carrier to force a drop, fight for a socket and interrupt enemy power. Check the cost before confirming the last order. A committed ending is recorded before its film plays.

![Four rival armies open fire above the Chitin colony at Pentad](pentad.jpg)

## What stays with you

Each command saves separately. After operations 1, 4 and 7 you can visit home, choose equipment at the desk or skip. Each refit belongs to the next operation. A replay cannot replace your first victory. **Continue from replay** carries that alternate result forward. The War Archive holds earned endings, recordings and district visits.

Either ending earns the command’s Legend and a memento. **The Fifth Claim** opens a separate five-army skirmish. Its outcome leaves the campaign record alone.

The previous campaign, *The Last District*, remains in the archive for returning players. Chapter access, difficulty and earned Legends carry forward. Earlier checkpoints stay in the original record because their actors and objectives changed. Start the new opening or use an unlocked chapter with standard forces. If storage is unavailable or a newer save needs protection, the desk warns when progress can only be held for this session.

## Further reading

- [The forty-five battles](operations.md) gives two tactics for every mission, with spoilers for battle outcomes and all ten endings.
- [Operation atlas](../proposals/dead-weight/dead-weight-atlas.html) and [illustrated treatment](../proposals/dead-weight/dead-weight.pdf) include spoilers and the original design targets. In-game orders reflect the current rules.
- [Implementation and verification](verification.md) explains battle scripts, migration, browser tests and balance checks.
- [Recording ledger](audio.json) identifies the local voice and effect takes and links to the selected and alternate Suno recordings. English voices have localized captions. Campaign text is available in English, German, Spanish, Japanese, Korean, Russian, Ukrainian and Simplified Chinese.
