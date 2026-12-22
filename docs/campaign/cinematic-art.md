# The Last District · Cinematic continuity

[Campaign](README.md) / [English script](the-last-district.md) / [World art kit](art-kit.md) / [Legend appearances](legends.md) · Full spoilers

## In-engine playback

Open the [screening room](../../tools/campaign/screening.html) on the local Vite server. Pick a scene and, where multiple narrators are available, a performance. Step through the cuts or scrub to a spoken line. Copy the address to share a particular shot. The opening plays through the three parts of the world prologue in sequence. The screening room shows all nine tractors on the Rustborn kitchen route. In the game, only the surviving tractors get a stroke.

The illustrated [storyboard](art/Review.html) is the reference library. The live player draws the scene on the game's WebGL canvas. The original plates remain available for the art team and as a fallback if the renderer cannot open the scene. Story cards and HUD art are independent of the animated sequences.

### Camera and performance

- [Recordings](../../src/game/campaign/broadcasts/sceneCuts.json) give the words and timing for each performance. [Cuts](../../src/game/campaign/broadcasts/pictureCuts.json) pair a cue index with a stable shot ID. The same shot can last a different number of seconds for each voice.
- [Direction](../../src/engine/render/story/direction.ts) selects a script. [Composition](../../src/engine/render/story/compose.ts) samples its camera, character poses, props and lighting at the current media time. A seek rebuilds the pose directly. Reduced motion holds a representative pose within each cut.
- [Locations](../../src/engine/render/story/locations.ts) load a fresh copy of the authored mission, visit or Yard. Establishing shots look at the existing district. Close scenes have a clear foreground for the cast. [The company](../../src/engine/render/story/roles.ts) resolves both regular game models and [new geometry](../../src/assets/campaign/story/). The simulation never sees these actors.
- [Playback](../../src/ui/campaignFilm.ts) borrows the game canvas and returns it to the field when the sequence closes. The first two casts can warm up during a mission. The [Pentad battle](../../src/ui/pentadOpening.ts) has its own handoff because the camera lands on the same map that the player will command.

### Reusing gameplay assets

Start with the [model library](../../src/assets/models.ts) and [cast lookup](../../src/engine/render/story/roles.ts). Use a whole model for ordinary action. For a gesture, a fourth segment in a model key such as `legend:chitin:first:tikClawL` selects an existing part. The scene supplies its joint transform. Reserve new geometry for subjects missing from the game, or add a close view to the same generator, as with the rain tree in [Kite](../../src/assets/campaign/story/kite.ts). Keep the tree, ropes, seat and child together through `kiteSwing` in both appearances.

- Use [launch](../../src/engine/render/story/launch.ts) for parked, empty and departing pads. The pad and both stages follow the gameplay poses at the age of the flight. Keep the same origin, scale and departure direction for the camera and craft.
- Use [water](../../src/engine/render/story/water.ts) for pools, channels and spills. The map water shader supplies the surface and foam. Floating props can follow the travelling crest using `storyCrestHeight`.
- Place [effects](../../src/engine/render/story/effects.ts) at the physical source. The narration clock drives the emitters so a rewind reconstructs the same frame. Story particles live separately from the suspended match.
- Use `planet` for a view of [Vesper](../../src/engine/render/homeworld.ts). The early world closes the sphere at the pole. After the Lift, the camera frames the Skirmish shell with its fault exposed.
- Keep a visible hand connected to its owner. A close-up can crop the upper arm beyond the frame. Check that it stays there throughout the camera move. For automated machinery, show the working linkage, as in the press that stamps the case.

### Reviewing a change

Run `bun run test tests/campaignEngineFilm.test.ts tests/campaignStoryMotion.test.ts tests/campaignStoryEffects.test.ts tests/campaignStoryWater.test.ts tests/campaignFilmCanvas.test.ts tests/campaignStoryBells.test.ts`. The tests sample every recording through each cut, check model references, motion and camera transforms, and check that the canvas returns to its original parent. Inspect the first, middle and last moments of a changed shot in the screening room. Watch for obstructions, sliding feet, hands missing their props and the precise onset of the sound effects.

## At the editing desk

Open the [review](art/Review.html) locally for the contact sheet, narration with timed cuts, character gallery, shared events and alternate endings. Use the [illustrated atlas](art/Bible/index.html) or [text edition](art/Bible/Character-Bible.md) to check the physical design. The [inventory](art/Bible/References.csv) pairs Midjourney job identifiers with previews and SHA-256 values for the source images.

The [shot ledger](visual-provenance.json) records the scene, first spoken cue, exclusive end cue, direction, references and selected variation. A cue number starts at zero. Each narrator supplies a separate clock. The game reads [cut order](../../src/game/campaign/broadcasts/pictureCuts.json) and [timing](../../src/game/campaign/broadcasts/sceneCuts.json) independently. A new take keeps its cue range unless the edit changes.

The IDs in the ledger identify design plates. A leading `@` selects a view of a game model, `%` a studio sheet, `#` an environment, and `~` the source of a corrective edit. A numbered style plate is one of the original approved illustrations. Use the [gallery ledger](../../assets/campaign/gallery/provenance.json) when updating menu images.

For the automated review, run `bun run test tests/campaignArt.test.ts tests/campaignContinuity.test.ts tests/campaignPictureRoutes.test.ts`. On a Mac, run `swift tools/campaign/check-similarity.swift /tmp/district-review` to generate a scored report and comparison sheets. Inspect flagged pairs against the adjacent lines and reachable story branch. The comparison can flag a familiar doorway or a repeated design even when a new shot is warranted.

## Vesper’s evacuation

[Boarding](art/Review.html#shot/w-boarding) · [The crowded Nine](art/Review.html#shot/w-evacuation) · [Liftoff](art/Review.html#shot/w-launch) · [Last flight](art/Review.html#shot/p-ship) · [Departure chime](art/Review.html#shot/w-then) · [The empty berth](art/Review.html#shot/w-empty-dock)

The docks are a coastal spaceport. Passengers cross a lit bridge to a single stainless-steel starship. Use the [boarding plate and flight study](art/Bible/index.html#neutral) to check the rounded nose, small forward flaps, swept tail fins and curved bands of cabin lights. Compare the queue to the hatch and the trains below. The design aims for roughly five times the old ship’s apparent size. Towers and people give the scale in each view.

At 20.244 seconds, the narrator says people were still leaving Vesper. Show the people boarding. At 23.906 seconds the Nine comes back into view. Keep the yellow hood inside the tram when the man offers the chair at 29.036 seconds. Leave the family’s eventual destination open. The launch through the glass leads into a wave in the pool.

Years pass before the last flight. Show the rocket shrinking into the sky above a different child in a red coat. She turns and waves to May in the next shot. In the first broadcast the old film shows the departure towers before the flood. The hearing recalls the empty boarding arms after the final launch.

The spoken words “sailing days” and “sailed away” remain in the original performances. For future art, specify an orbital transport with an elevated passenger bridge and separate the departure from working harbor traffic. Keep these other vehicles distinct.

| Command | What to check |
| --- | --- |
| Ironbloom | The [slag barge](art/Review.html#shot/acid-channel) works the acid canal. The [Striker](art/Review.html#shot/striker-bell) carries the Bell on four mechanical legs. |
| Glassbone | [Pell](art/Review.html#shot/search-horizon) remembers the departures while looking over the flooded city. The [hospital crossing](art/Review.html#shot/z-ferry-lesson) is a local transfer. |
| Chitin | [Nim’s hands](art/Review.html#shot/c-palms) belong to a human memory. The [welding spider](art/Review.html#shot/c-wave) across the water is Tack. |
| Aurelia | The [salute](art/Review.html#shot/a-salute) and [release](art/Review.html#shot/a-half) show the airborne fleet. The separate orbital lift moves a whole district. |
| Rustborn | The [kitchen and school](art/Review.html#shot/r-terraces) travel on wheels. A [gold skimmer](art/Review.html#shot/r-transfer) meets the convoy at the water. |

The ledger records each style plate under `styleReference`. The boarding and flight studies share the platform palette. The original pilot remains in the atlas for comparison. Use the revised upper quay when reviewing the released film.

## One city, five viewpoints

A worker used to be a gate. A kitchen raised the mechanic who comes to fix her. Give each mind a legible place in the world. A light turns toward a caller, a knee takes weight, a hand hesitates before the stamp. Keep the housings functional. Leave windscreens transparent and grilles mechanical. Reserve living jointed shells for the Covenant.

Use fine dark contours, two clear steps of cel shadow, directional local light and quieter distant planes. Show wear where a surface meets a hand, tire, tool or tide. A 16∶9 image needs a clear action and a quiet lower fifth for subtitles. Keep type, subtitles and UI out of the art. Check any essential die mark or number by hand.

| Command | Read at street distance | Keep on a close return |
| --- | --- | --- |
| Ironbloom | Vermilion enamel, hot brass, soot, horizontal rails. Frame from the casting floor. | Forty-Seven **is** the Forge-Marshal. Gate, walking chassis, then both sides of the same gate. Orange hard hat, two amber bars, three shoulder slashes, brass 47 and heavy boots. Venn’s cream mask, green chest and open hand link lesson to blockade. |
| Glassbone | Cobalt glass, cyan slivers, wet slate. Use a reflected route beside the actual one. | The Tactician walks with a gold left brace. Pell hovers with a pearl head, violet slit, three fins a side and a rectangular case. A borrowed limp can interrupt her glide. Real Saint Orra’s has clear revolving doors. Green doors mark a false memory or its source on the pool certificate. |
| Chitin | Plum plates, citron eyes, translucent nests. Look up from living ground or through one creature’s senses. | Tik fits a harness hood. Six walking legs, two luminous feelers, her own small body through the molts. The heavy violet Oracle is distinct from Long Mother, whose late body has a long jade curl and gold fan. Keep the rootless meeting private. |
| Aurelia | Ivory, navy, reflected gold, a cyan edge. Start with long axes and measured distances. | **Orris and June share one gold face, one head on one pivot.** Front view places warm Orris on the viewer’s left and cool June on the right of the seam. One turns and both see. June’s mobile ivory shell has a broken halo and slatted shoulders. Use one June per moment. The Director has a navy coat, black oval and Gale’s throat mic. |
| Rustborn | Salt dust, teal patchwork, ochre, checked red curtains. Frame through parts that move. | Sunday is the kitchen and mayor. Keep the low mesh door, awning, warm counter and pencil survey under the floor. Scrapjack has red shoulders and a bent aerial. Coil has raised goggles, cyan display, apron and hip rollers. Keep the cost of the replacement axle hidden until the locker. |

The [palette](../../src/assets/palette.ts) identifies commands. Local light may change a surface without repainting a visitor in the host’s colors. For comparisons use [Legend geometry](../../src/assets/campaign/legends.ts), [worker joints](../../src/assets/campaign/machinePeople.ts), [shift buses](../../src/assets/campaign/shiftBuses.ts), [route boards](../../src/assets/campaign/destinationBoard.ts) and [bikes](../../src/assets/campaign/couriers.ts). Match supports, silhouette and light placement. Game pieces exaggerate scale for readability. On screen Tack weighs a lunch box and a Striker is dog-sized.

## What changes on the cut

- **Time.** The boy in yellow runs beside the Nine before the flood. The girl who waves to May wears red. May later takes her children to school. The tram spends 83 years under water. Present-day Vesper has no living humans. Keep human appearances in the past, recordings, remembered senses or drawings. Nim’s red cap stays on the tram mirror after the boy finds it. The white fleck in the sunrise comes from the chip in her goggles.
- **Service.** May’s paired amber clusters ask from the route board. Brother answers in teal a beat later. Keep his wheel off on the blocks, then show the replacement hub. Sunday can blink on the menu board until the board comes off. Two courier bikes share **one** cold case. The remaining lights move with the medicine.
- **Branches.** Only a rescued Venn joins the final queue. Preserve Rill’s amber seal through his bottle warning. His release determines song or tapping. The school is empty on both the runaway and the passing bend. It fills at the mine. Count surviving tractors before ringing bells. Keep Coil’s axle in the locker once revealed. Tack has four walking legs until the bearing fails, then one and two tools. Tik’s extra legs belong only in her drawing. Track the five freight choices independently. A radio voice can cross a gap the speaker cannot.
- **Legend play.** The Great Gate in Ironbloom 09, Return to Sender in Glassbone 08, Living District in Chitin 07, the Photograph in Aurelia 09 and Good as New in Rustborn 08 work on a first campaign. Their signatures leave the Bell with its carrier. Keep Skirmish Awakening markers and unearned [mementos](../../src/game/legendRoster.ts) out of story art. June’s six-second field effect and the eleven seconds of gold over the pier are separate events.

## What two witnesses must agree on

Use the [cast and witness register](../../src/game/campaign/narrative/cast.ts) for custody and the [calendar](notes.md) for local exceptions. A witness may be on the radio. Keep the framing specific to what that witness can see.

| Day | Hold across the reverse angle |
| --- | --- |
| 1 | Soma opens the sea gate. June photographs the retreat at 05:17. The Nine’s driver keeps the punched original. Five parties take rubbings. The little bell mark links the ticket, mold and Sunday’s pan. |
| 3–4 | Bast gets out of the weigh office. The structure and ledger may differ. The white clutch was already lost before the reserve harvest. Count intact beds locally. |
| 5 | The train keeps moving. Pell gives Tack the hospital receipt and receives the 31 kg slip through the west gap. At the harbor the Auditor gets the printer and the town gets across. A wet roll can disclose the one-coin price early. |
| 8 | Match the second whistle. Tack waves on the northern block. Tik draws the blue square from the southern camera. At Terrace Mesa two survey passes catch the **same** kitchen. Match the screen door, lunch and borrowed pencil from both sides. |
| 12 | Follow the [relay](fracture.md#day-twelve--one-object-five-commands). At 04:10 the Gyro-Node lifts the case. The Stalker takes it at 04:19, the Technical at 04:31, the Skimmer at 04:46 and the Striker at 04:55. Each transfer goes through a plate. At 05:02 stop on the white line until the player orders docking. |

One Bell weighs **31 kg with its case**. Keep the empty spare bearing distinct from the blue center in its cradle. The spare runs true once before it breaks. Save the clean three-note chime for the Fracture and the star-filled drop at the end of a familiar street for the landing. The later station under the pool tests the gap around a suspended yolk. Only after the break can there be many new Cores.

## Review a sequence

1. Read the active line with its neighbors and branch condition. Log the source, exact selected image, subject, prop owner, entrance, exit and final cue. A reference sheet can show multiple views of one subject. A shot shows the required number of bodies.
2. Compare against the same approved design on each return. Check scale, left and right, surfaces, limbs, occupants, reflections and wear. Never let a fresh variation become the next master by accident.
3. Give each new beat its own image. Compare contact sheets and source IDs across every playable route. Reject repeated frames, crops or flips of previous frames, near-identical takes and unselected siblings. For a shared event change the witness, action or consequence while preserving the facts above.
4. Run each choice both ways. Check the join before and after it, including replay and resume. Reject a surviving character, revealed price, load, wound, memento or skyline from the wrong outcome. Test at actual subtitle size, once muted for visual clarity and once with dialogue for timing.
