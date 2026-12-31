# MALFUTURE · Campaign field guide

From the main menu, open **Campaign** to go straight to the Command Desk. Choose any of the five factions, then select **Start campaign**. On the orders screen, check the objective and terrain. Press **Deploy** to take control. A checkpoint resumes in the field. The mission clock stops on victory or defeat. If the final target is out of frame but visible to your forces, the camera moves to it. The result appears after the blast and falling wreckage.

![The main menu with Campaign selected](menu.jpg)

To play from a checkout, run `bun install` and `bun run dev`, then open the local URL printed by Vite.

## Pick an opening

Aurelia’s troopship lands at Sunken Harbor. Nine hundred kilometers inland, the impact hits Ironbloom’s foundry. The fleet used the Singularity Core at Pentad to move the shock. Each command faces a different part of the same war.

Ironbloom fights to keep the foundry standing. Glassbone hunts down the enemy who copied your voice to clear the landing. Chitin feeds on the crystal exposed underground and hunts all four surface armies. Admiral Orris gives you command of Aurelia’s landing forces. As Rustborn, you have six buses to get out of the fleet’s sights.

| Command | A tactic to try |
| --- | --- |
| Ironbloom Syndicate | Block a targeting beam with armor while your other guns flank the escorts. |
| Glassbone Collective | In **Two Trains Leave**, blind the observer and run a decoy under the rail guns. |
| Chitin Covenant | Use the flood in **High Water** to cut off enemy armor. |
| Aurelia Directorate | In **Hostile Takeover**, finish a Sovereign Spire under fire and turn its beam on the rival works. |
| Rustborn Nomads | In **Steal the Factory**, fold the workshop and use a hotter machine to bait the swarm. |

## Your first two battles

![The Command Desk with Ironbloom selected](desk.jpg)

1. Choose **Ironbloom** and **Punch In**. The first beam destroys the vacant scale. The next ship is aimed at the shift bunker. Both the initial orders and the **Orders** panel pause the battle.
2. Use **F** with the default bindings to select the force. The location buttons in the field report center the camera. Right-click the crawler itself to focus fire. If the escort pins you down, move a gun close to C3 and drop the hopper. To save the press, use the boiler flank at A3 and keep the gantry standing.
3. When the first crawler dies, the pit crew joins you. Watch where the other crawler runs. An Anvil across the beam buys time. The bunker has to survive the last shot.
4. After the report, visit the Time Office or choose a refit at the desk. The spare screen adds two Strikers. Fortifying the west bed gives cover. Skipping still gives you a full starting force.
5. In **Hot Metal**, a surviving press supplies an extra hull. With either opening you have 3,990 Vitrix. A turbine, refinery and assembly building leave 540. Cut a tow before the hull reaches the garage or it comes back shooting. Destroy the garage and both road guns to break out.

![The first targeting shot in the foundry](foundry.jpg)

## How to read a battle

In **Hot Metal**, Sergeant Tack calls for help when an enemy rig hooks a tank. If you keep the rigs away, you’ll never hear that call. Every transmission uses the sender’s faction filter. As Chitin, listen to the Ironbloom foreman in the mine, then to Tik impersonating a trapped crew when you use Recall in the eighth operation. Captions identify the speaker even with voices muted.

- **A and B** describe tactics. The battlefield records what actually happened. Saving the press, reversing a loader and keeping a decoy alive can all change later fights.
- **Space** pauses combat with the default bindings. A field action marked **Queued for resume** takes effect on the next simulation step. You can still move the camera and give unit orders. Closing **Orders** preserves a tactical pause.
- **Orders** holds the situation, plans, public survey, previous result and recent transmissions. Map labels mark surveyed positions. A mobile contact updates while visible. Check the current view before firing.
- **Detachment** starts with a fixed force. **Build** has a working economy. In **Turnaround** you fight for the means to produce. **Mobile** operations make the location of the works part of the fight.
- **Gentle**, **Standard** and **Hard** change pressure, response windows and reserves. A loss report shows the cause. Choose **Retry checkpoint** to return to the last saved position or **Restart mission** for a fresh battle.
- Each ninth chapter has one physical **Singularity Core**. Kill the carrier to force a drop, fight for a socket and interrupt enemy power. Check the cost before confirming the last order. The victory card shows which plan succeeded. A warning appears if the game could only save the result for this session.

![Four rival armies open fire above the Chitin colony at Pentad](pentad.jpg)

## What stays with you

![Result card for a victory with the press destroyed](victory.jpg)

Each command saves separately. After operations 1, 4 and 7 you can visit home, choose equipment at the desk or skip. Each refit belongs to the next operation. A replay cannot replace your first victory. **Continue from replay** carries that alternate result forward. Open **Service record** to review operation times, victories and district choices.

Either final victory earns the command’s Legend and a memento. Open **The Fifth Claim** at the desk to fight the other four factions in a separate five-army skirmish. Each army fights for itself. The full skirmish tech tree is available through normal construction and research. The result leaves the campaign record alone.

Returning from an older campaign preserves chapter access, difficulty and earned Legends. Checkpoints from retired missions stay in the old record. Start at the beginning or choose an unlocked chapter with standard forces. If storage is unavailable or a newer save needs protection, the desk warns when progress can only be held for this session.

## Further reading

- [The forty-five battles](operations.md) lists both plans for each operation.
- [Implementation and verification](verification.md) covers the simulation, saves, playback and tests.
- [Recording ledger](audio.json) lists the five scores, eleven effects and 48 radio calls. The English recordings have captions in English, German, Spanish, Japanese, Korean, Russian, Ukrainian and Simplified Chinese.
