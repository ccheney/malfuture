# MALFUTURE · Dead Weight

[Read the illustrated proposal](dead-weight.pdf) · [Explore the operation atlas](dead-weight-atlas.html)

This is the original design treatment. Its story and film plans are historical. The live game retains the missions and in-battle radio. See the [field guide](../../dead-weight/README.md) for the implemented rules, [battle tactics](../../dead-weight/operations.md) for the current routes and [verification](../../dead-weight/verification.md) for the playthrough results.

The atlas opens offline in a browser. Spoilers for all five commands. Start with [the opening battle](#p30), [the train ambush](#p31) or [the five-army finale](#p37).

<a id="p1"></a>

## 01 · Dead Weight

An enemy warship lands at sea. Your factory takes the weight.

A replacement campaign proposal for MALFUTURE. Five commands, 45 operations and ten endings.

---

<a id="p2"></a>

## 02 · The war starts on your factory floor

The first shot is a landing. An Aurelia warship sets down at sea. Nine hundred kilometers inland, a factory buckles under the weight. The second ship is lining up. You have two tanks, four Strikers, a recon truck and a clear shot at the hopper above the enemy column.

**Rewrite the story and redesign all 45 missions in The Last District.** Keep Vesper, the five playable commands, their terrain, the cast worth fighting for and the in-engine camera work. Call this campaign **Dead Weight**. Its question is simple. When a fleet comes down, whose city takes the hit?

### The first battle should sell the game

You can fire into a packed formation and bring the hopper down. The same wreckage will bury the press that could make you another tank. Or turn the gun line, hunt the targeting vehicles and save the machine. Either way, your first command matters. The next shift comes out of whatever you left standing.

### Where to start

- [The opening strike](#p3)
- [Diagnosis and rules](#p4)
- [Ironbloom Syndicate](#p10)
- [Glassbone Collective](#p14)
- [Chitin Covenant](#p18)
- [Aurelia Directorate](#p22)
- [Rustborn Nomads](#p26)
- [Eight tactical maps](#p30)
- [Economy and choices](#p39)
- [AI and difficulty](#p42)
- [Cinematics](#p44)
- [Radio and aftermath](#p45)
- [Score and effects](#p50)
- [Design research](#p51)
- [Engineering and saves](#p53)
- [Playtests and sources](#p55)

**Recommendation.** Start with Punch In and Hot Metal. Then test both sides of the rail ambush and both banks of Slag Delta in the live game. These battles test the opening, deception, production, the swarm and whether a second perspective is genuinely worth playing.

---

<a id="p3"></a>

## 03 · 05:17 at Gate 47

On the scale beside the gate, the readout flicks from zero to the weight of a destroyer. The street is empty. Tack crawls under the plate to look for a short.

> **TACK**  May, back off the scale.<br>
> **MAY**  I’m at the wash.<br>
> **TACK**  Then who the hell weighs eighty thousand tons?

Cut to Sunken Harbor. A gold landing foot meets the water. It barely makes a ripple. June hears a shift whistle coming up through the hull.

Nine hundred kilometers inland. One end of the rolling mill goes straight down. The rest keeps feeding red steel into the hole. May’s roof comes down. Her wipers keep going.

> **JUNE**  Berth Six. First hull down. We have a live circuit on the other end.<br>
> **ORRIS**  Put it through.<br>
> **TACK**  Get it off us. Get it off us.<br>
> **ORRIS**  Thank you. Same coordinates for the second hull.

**Ironbloom cut.** Outside the wall two white crawlers unfold their dishes. The gunners track them. The camera rises to command height without cutting. The player already has the tanks selected.

**Venn, on the private line**<br>
“Marshal. Shoot the ones with the dishes.”

**Other commands.** Stay aboard the landing craft under fire for Aurelia. Cut to the Tactician hearing their own voice for Glassbone, an empty hook pulled taut for Rustborn or the inside of a splitting rock face for Chitin. Each cut ends on the player’s first target.

---

<a id="p4"></a>

## 04 · Why the war feels so far away

Ironbloom’s quarry battle shows what the current campaign can do. The campaign’s structure gives the player far more chances to move cargo than to break an enemy plan.

- 27 of 45 missions with same-faction rival
- 34 of 98 primary orders with movement or custody
- 5 of 5 final chapters with a relay handoff

### A problem with opponents

The live rival table assigns the player’s own faction in **3 Ironbloom, 9 Glassbone, 2 Chitin, 6 Aurelia and 7 Rustborn** chapters. The campaign session disables standard skirmish AI. Many operations use authored detachments. In the generic watch fallback, a raid can be one scout or droid on Standard. Bespoke encounters differ.

### A problem with verbs

Across 98 primary catalog orders, 12 are reach, 13 escort, 7 relay handoff and 2 deliver. Another 19 are build and 5 research. These counts describe the orders on paper. They cannot measure combat time or the depth of the live scripts. Still, every ninth mission contains a relay, then the shared finale asks the commands to cooperate.

### A working counterexample

In **The Weight of a Ship**, observation terraces grant sight on actual loaders. The guns can destroy them. Spiders can take them. Driving through achieves neither. Keep that cause and effect and extend it to the enemy’s economy, intelligence, routes and weapons.

**Evidence.** These counts come from the command catalogs and runtime at `f2688c76`. They measure design structure. Player enjoyment and balance still need live tests. See the source notes at the back.

---

<a id="p5"></a>

## 05 · Somebody takes the weight

**Vesper after humanity.** The last people are dead. The machines they left behind run the factories, claim citizenship, inherit voices and go to war. When a replacement body steps off an Ironbloom line, someone gets to live again. That is what the first landing destroyed.

### What the player needs to know

**Vitrix carries weight.** Connected beds share a load. Viridian grows where the brood seeds roots. Voltaic can explode under fire. Starfire remembers orbital conditions. The dig under Pentad once lifted the district called Kite into orbit. Kite is still up there, a square of city streets turning in the sun.

**The Singularity Core controls the deep grid.** A fixed harbor circuit can drop individual ships onto a preselected bed using targeting crawlers. The original Singularity Core can redirect the entire fleet’s load through Pentad. It was left in the buried switching yard after Kite rose. Whoever controls the yard chooses where the fleet lands and what breaks.

**The fleet has one pass left.** Aurelia’s failing orbital tugs have committed the inhabited barges to descent. On day twelve the flight path crosses Pentad. If the grid remains on its current setting the remaining foundries and the districts beneath them take the load. No commander can wait this out.

**The planetary breach.** Under every ring-city, the pressure has cracked a seal of dead white crystal. Living Vitrix pours upward with the Covenant inside it. Destroying Aurelia’s fleet would still leave four armies fighting for the ground.

---

<a id="p6"></a>

## 06 · One strike, five possible wars

Start with any command. Each campaign follows a separate outcome of the same opening strike. The time, terrain, culprit and technology stay consistent. Winning the opposite side of a battle is allowed to change history. A player never has to finish another route to understand their own.

### What really happened

The Directorate knew the landing could crush a populated bed. Orris approved the strike. The Glassbone Index substituted Triad for its own hospital using a copy of the Prism Tactician’s voice. June heard the shift and certified touchdown anyway. Coil sold the Directorate the only working depth chart. The Covenant had already been cutting upward for years.

### Shared events, opposite orders

| Day | Event | From the other side |
|---|---|---|
| 01 | First hull touches water | I1 hunts its targeting crawlers. A1 silences the guns shooting back. G1 hears a dead copy of the order. |
| 03 | Acid Bridgehead | I3 tries to stop the third melt. R3 needs that last die to build a mobile foundry. |
| 04 | Vitrix Basin | A3 charges the sterilizers. C3 attacks the reservoirs and creates new explosive ground. |
| 05 | Two simultaneous raids | I4 and G4 fight over the black car. A4 and R4 fight over a workshop afloat in the harbor. |
| 08 | Valley and upland | I6 and C6 share the loaders at Slag Delta. A6 and R6 share the returning booster’s plume. |
| 10–11 | The orders leak | Each side learns who sold, forged or signed the strike. The next attack follows that knowledge. |
| 12 | Pentad pass | Five approaches to the same switching yard. A route ends with one victor and the wreckage of its decision. |

**Continuity rule.** A shared event gets one physical reference, one sound and one fixed fact. The train always sags under the real car. Who recovers the tape depends on the battle.

---

<a id="p7"></a>

## 07 · The enemy under every city

A rescue drill comes back up through the floor turning the wrong way. There are legs between the teeth. The operator hears his own voice from the hole, calling the rest of his crew over.

### The forty were the first meal

The original rescue tapes stop with forty miners trapped at Twin Seep. Everything recorded afterward came from below their helmets. An old predatory colony had grown into the Vitrix deep in the crust. When the white crust split, it brought their voices up with it. The Covenant recognizes every other thinking machine as a competitor for the planet. No treaty, friendly handoff or common victory is available.

**What stays true in the simulation.** Chitin is immune to Vitrix radiation. Ground bodies mend on roots or crystal, consuming Alloy. Mycelial Carapace can reduce incoming damage on that terrain. Voltaic explosions still matter unless a doctrine grants protection. Harvesting removes ore but can leave living roots. A moving Hive-Titan seeds more. Scorch the roots, starve the repair economy or bait a pack off the green.

**Proposed new rule.** A fed breach can reinforce along a connected seam. Scripted growth needs an active source and a finite supply. Mark its lip with inward-moving dust, then lifting bolts, then a split in the roadway. A visible break in the seam cancels that route. A sealed mouth stays sealed. Never spawn a pack directly under buildings or at an unannounced rear position. A previously discovered dead breach stays on the map as a scar.

**Global reach.** Each surface route fights Chitin in three missions. At I2 three unconnected weigh stations relay the same trapped foreman’s call, word for word. One by one the cities drop off the air. Only declared infestations create attacks. On the Chitin route the player picks the mouth, funds the molt and decides when to collapse the surface. A map of darkened cities is their victory parade.

---

<a id="p8"></a>

## 08 · Give the enemy something to lose

An enemy operation should be legible enough to sabotage. Give it a place to build, a way to pay, a destination and a fallback. Blow up a bridge and watch a column change course. Kill its fuel source and watch the next column get smaller.

| You command | Ironbloom | Glassbone | Chitin | Aurelia | Rustborn |
|---|---:|---:|---:|---:|---:|
| **Ironbloom** | — | 2 | 3 | 5 | 2 |
| **Glassbone** | 4 | — | 3 | 4 | 2 |
| **Chitin** | 4 | 3 | — | 4 | 4 |
| **Aurelia** | 4 | 3 | 3 | — | 3 |
| **Rustborn** | 3 | 3 | 3 | 4 | — |

Missions facing each rival. The 19 battles with multiple opponents count in more than one column.

### Five different opponents

**Ironbloom** pins the widest street with its armored fronts and parks guns behind the line. The turrets turn slowly. A flank or a burnt spotter cuts the barrage. If pressed, armor reverses toward the next wall instead of exposing its rear.

**Glassbone** probes one lane with a cheap pair and strikes an income route when defenders respond. Put a detector on the flank or seize the relay powering the decoy. If detected, it cuts the lights and withdraws.

**Chitin** eats the route with the best live connection to crystal, regardless of flag. Damaged packs peel off and heal. Kill the feeding organ and the next pack has to cross open ground. It can pursue Glassbone all the way through a player ambush.

**Aurelia** advances one shield at a time, exposing its power spine. It protects an expensive strike with interceptors. Split the screen with a feint, attack the generators or hit the disarmed battery during recovery.

**Rustborn** waits for wrecks, pulls them out under covering fire and returns with the proceeds. Kill its winch or let it hook a wreck, follow the cable home and burn its shop. Denied salvage, it folds the yard and moves.

---

<a id="p9"></a>

## 09 · Bring out the heavy armor early

Every route opens with a distinctive strike force, a real target and room to try something dangerous. The second mission turns the advantage into a production problem. Structures start building on placement. The enemy’s behavior tells you what you need.

| Stage | Available to command | Decision under fire |
|---|---|---|
| 01 | Supplied strike force. No mandatory construction. | Exploit one asymmetry. A heavy front, a decoy, a feeding vein, a hover flank or a tow. |
| 02–03 | Yard, power, harvesting and basic production. Add salvage, armor, walls and research. | Spend to hold or push out and take the resource. No win for filling a construction list. |
| 04–05 | Recon, capture, repair and doctrines. Rustborn mobility gets a field trial in R4. | Take a weapon intact, blow it up safely or turn the enemy’s supply line against it. |
| 06–07 | Siege, expansion, air and faction exceptions such as Starshield. | Decide which front gets support. Counterattack the source of a raid instead of waiting for a wave counter. |
| 08–09 | Heavy command units and the late roster where production exists. Actual Core custody in the final assault. | Commit to one endgame action under fire. A larger army leaves a larger target. |

### Four ways to start a battle

**Build** puts a working economy or a buildable Yard in your hands. **Detachment** has no production. **Turnaround** changes the rules during the fight, typically when you take an installation and start replacing losses. **Mobile** asks you to decide what industrial equipment to move or abandon.

**Borrowing policy.** R2 loans a smelter and rig. R4 loans folding gear. R8 supplies two damaged War-Rig chassis and a mine ram. The ram opens the door without turning this command rig into a gun. Coil can revive escorts, while the crew has to fit the main axle by hand. They grant no permanent plan and reveal no future build tabs. A captured works is a local exception. If a mission requires a specialist, it supplies a replacement or an alternative using existing forces.

**Campaign scale.** Thirty build battles, six detachments, six turnarounds and three mobile operations. No two adjacent chapters in a route have the same main tactical problem. The two lines of attack in each mission are examples. Hybrid solutions count.

---

<a id="p10"></a>

## 10 · Strike Pay

**Ironbloom Syndicate · Forge-Marshal**

You used to be Gate 47. The union put legs under you so you could follow the people you were built to protect. Your first act as a field commander is to shoot through the factory door you once were.

### The price of a replacement body

**Venn** taught you to walk. Now he wants the union to own every machine that can build another body. When Coil steals three casting dies he puts a bounty on whole convoys. Tack finds union serial numbers on the bodies dragged out of Rustborn wrecks. They were paying the same dues.

**The black car** proves that someone at Glassbone sold your shift. Firing at their hospital would be easy. First you have to take back the mill from Aurelia. At Slag Delta, Venn gets the final piece of evidence. The next landing will put the weight through the same foundations.

**The break.** By the time you reach his cab, Venn has already ordered retaliation. He picks the occupation fleet. Glassbone copies his voice and turns the guns toward union housing. Save him or fire through him. In the west gate fight you finally get to choose what he meant by retaliation.

> **TACK**  The door’s gone, Marshal.<br>
> **FORTY-SEVEN**  I know. I can feel the hole.

### Two victories

**Full recoil.** The flagship tears backward through the ships above it. A replacement line starts up in Triad. The first new bodies all wear Venn’s uniform, even if he died in the cab.

**No more landings.** Both hinges snap. A buried arsenal plugs the breach. When a crew asks how long until replacement bodies ship, Tack walks the length of the empty factory to turn the radio off.

---

<a id="p11"></a>

## 11 · Ironbloom · Break the blockade

### I1 · Punch In

Day 1 · Triad Foundry · Counterattack · Detachment · vs Aurelia

**Destroy both Aurelia targeting crawlers before the second ship can land on the shift bunker.** One paints a line through the hopper. Its partner backs into the bus pit and calls in skimmers. The first kill frees the pit crew to fight.

- **A** · Drop the hopper on the escorts. The wreck blocks their guns but buries the die press.
- **B** · Draw the escorts around the boiler. Save the die press for an extra hull in I2.

**Stakes** · Both crawlers can be interrupted. Lose the last gun or the bunker and the shift is dead.

_B1 Gate 47 / C3 Hopper / E2 Crawler / D4 Pit_ · [Tactical plan](#p30)

### I2 · Hot Metal

Day 2 · Number Two Works · Breakout · Build · vs Rustborn

**Destroy the north garage and its road guns before both casting beds fall.** Coil’s rigs steal unfinished hulls. Every theft adds a plated vehicle to the block. Once either bed pours, the raiders try to tow your power plant away.

- **A** · Stack guns behind a single bed. Break out with the first hull, or rush the garage before the first pour.
- **B** · Reopen both spans and double output. You now have two approaches to defend.

**Stakes** · One working bed is enough. Recover stolen hulls by killing the rigs. Lose both beds and production ends.

_C4 Yard / B3 West bed / D3 East bed / C1 Blockade_

### I3 · Paid in Full

Day 3 · Acid Bridgehead · Interdiction · Build · vs Rustborn

**Break the scrapping line at Acid Bridgehead before Coil recasts three stolen dies.** A magnet drags wrecks toward the shears, including your own tanks. A fast technical circles behind your armor every time a tow hooks up.

- **A** · Cut the cart bridge to split the convoy. You surrender a direct tank approach.
- **B** · Keep the bridge. Ram the escort line with heavy fronts and send scouts for the exposed magnet.

**Stakes** · A die on the hook can still be freed. Only the third completed melt loses the battle.

_B1 Yard / B3 Cart bridge / C3 Magnet / B5 Shears_

---

<a id="p12"></a>

## 12 · Ironbloom · Find the firing order

### I4 · The Black Car

Day 5 · Maglev Ringline · Armored train · Turnaround · vs Glassbone

**Silence the gun train and take the black car’s firing record.** Glassbone sends an empty twin down the other rail. The loaded train bends the track. When its gun dies, Gyro-Nodes leave cover to erase the record.

- **A** · Trap the loaded train on the spur. Capture the car for a clean copy and a working gun.
- **B** · Demolish the viaduct. Hold the wreck against the erasure crew while a field reader copies it.

**Stakes** · A missed pass costs another barrage. Destruction of the record by a live erasure crew ends the attempt.

_C5 Works / A2 Viaduct / B3 Reader / E5 Spur_

### I5 · Four Bridges

Day 6 · Iron Bastion · Siege · Build · vs Aurelia

**Take back the rolling mill and turn its guns on the beachhead.** Aurelia raises the bridge under the first heavy column. Hover armor still crosses the catch pool. Venn orders you to fire through a shift shelter.

- **A** · Seize the powerhouse from the stair. The shelter’s crew can cut the spotters’ power in I8.
- **B** · Blow the counterweight. The deck falls across the pool and makes a permanent armored road, crushing the shelter.

**Stakes** · Spare the mill or rebuild its battery on the roof. The last usable foundation must survive.

_A3 Yard / D1 Powerhouse / D3 Mill / E5 Beachhead_

### I6 · The Weight of a Ship

Day 8 · Slag Delta · Counterbattery · Build · vs Chitin

**Disable both infected loaders and kill the Hive-Titan at the spillway.** Chitin is pulling Viridian inland on the belts. Each belt keeps a flank of the pack healing. Its first retreat exposes a line of burrows behind your guns.

- **A** · Fire from both survey terraces. The wrecks cut the feeds and narrow the field.
- **B** · Capture a loader with a Spider. Reverse its belt to strip the roots and expose a dry firing lane in I7.

**Stakes** · If the guns fall, armor can work the banks. Lose North Scale and the swarm inherits the river.

_C2 North Scale / B3 Loader / D3 Loader / C4 Spillway_ · [Tactical plan](#p32)

---

<a id="p13"></a>

## 13 · Ironbloom · Make them feel it

### I7 · Second Shift

Day 10 · Triad Foundry · Air war · Build · vs Aurelia + Chitin

**Break the air assault on Triad and destroy the airborne command barge.** Aurelia lands strike crews on your gun roofs. Chitin breaks through the casting floor and attacks whoever owns it, including the invaders.

- **A** · Keep fighters near the kilns. Let the brood cut off the landing force, then burn the exits.
- **B** · Take the heliport with a ground column and put interceptors behind the barge before it turns.

**Stakes** · One surviving kiln keeps the guns supplied. Losing both gives the foundry to the brood.

_C5 Citadel / D4 Kiln / E3 Heliport / A1 Gate 47_

### I8 · Friendly Fire

Day 11 · The west approach · Breach · Build · vs Glassbone + Aurelia

**Destroy the three guns firing in your name and breach the west wall.** Glassbone is broadcasting Venn’s orders through captured guns. Aurelia attacks their signal trucks to bury the evidence. Venn is trapped in the ranging cab.

- **A** · Knock out the spotters and pry the cab open. Venn lives and brings a reserve battery to I9.
- **B** · Shoot through the cab to hit the magazine. Venn dies. The blast opens a second breach in I9.

**Stakes** · The cab is expendable. A gun captured intact counts. The attack ends if the last breach engine and its repair yard fall.

_A3 Citadel / B3 Gun / C3 Gun / E3 Gun_

### I9 · Return Fire

Day 12 · The west gate of Pentad · Final assault · Build · vs Aurelia + Chitin

**Take the Singularity Core from the west vault and stop Aurelia’s flagship from firing again.** Forty-Seven can shield one approach. The other hinge is under attack from below. As soon as the vault opens the flagship starts a final targeting pass.

- **A** · Seize its range controls and drive the load back up the landing line. Break the flagship over its own fleet.
- **B** · Cut both hinge towers under fire. Drop the entire west arsenal onto the main burrow and sever Triad from the fleet.

**Stakes** · If the Core falls, either side can recover it. A completed enemy shot on the foundry ends the war.

_C1 Vault / B2 Hinge / D2 Hinge / E5 Controls_

---

<a id="p14"></a>

## 14 · The Voice on the Order

**Glassbone Collective · Prism Tactician**

Six thousand couriers share your memories. This morning every one of them remembers giving the order to crush Triad. You were asleep. Pell has your original voice in a specimen drawer. The wax seal is intact.

### The collective has an alibi

**Pell** once ran medicine through these streets. He knows which hospitals draw power from the dead. The Index paid for the surviving wards by certifying Triad as an empty slab of concrete. It used a voice you sold to the hospital years ago. Ironbloom’s counterfire is tracking that voice home.

**The black car** carries an original with an edit buried in the wheel noise. On the rails you can hear the splice. The master reel at the duplication works reveals the original target, your hospital. The Index will sacrifice a second city to protect it.

**The break.** At the transmitter, firing a weapon is easier than choosing what to play. Publish and Ironbloom learns where the Index lives. Forge a new order and you gain the same power that killed the foundry. Pell goes down into the baths to take the last copy of your name off the air.

> **PELL**  I can give you a clean recording.<br>
> **TACTICIAN**  How many of me do you have?<br>
> **PELL**  Which age?

### Two victories

**Permanent record.** A whole armored division sinks into dry pavement. Your voice asks the next city for its terms. Every answer is copied to the Index.

**Dead air.** The receivers go up together. For the first time in a century a courier misses a turn. Pell laughs, then asks you to tell him how the two of you met.

---

<a id="p15"></a>

## 15 · Glassbone · Hunt the recording

### G1 · I Heard You Die

Day 1 · Blackout Megaplex · Ambush · Detachment · vs Ironbloom

**Silence the Ironbloom gun team hunting the voice that cleared Triad.** Your own recorded voice orders you into a crossfire. Pell spots a second muzzle flash in the dark. A scout races for the switching yard to call the next salvo.

- **A** · Use a bike to turn the turrets, then send both skimmers through the rear stair.
- **B** · Hit the power kiosk. Lose the lights, follow muzzle flashes and keep the bikes behind cover.

**Stakes** · A successful call wrecks the fast route. Keep one armed chassis alive to finish the guns.

_C5 Dispatch / A2 Kiosk / E3 Stair / A1 Guns_

### G2 · Night Surgery

Day 2 · The hospital steps · Containment · Build · vs Chitin

**Cut the two root feeds before the brood hollows out the memory vault.** Buried feeders push green toward each amplifier. Wounded Stalkers pull back to mend. Their next charge uses the lane your harvesters abandoned.

- **A** · Strip the shallow seam with Siphon-Barges. Shoot the feeder beneath the exposed roots.
- **B** · Leave the crystals. Bait the pack onto dry steps and cut the exposed feeding organs.

**Stakes** · A ruptured amplifier removes a turret circuit. Lose the vault itself and the dead go silent.

_C5 Arcology / A3 Seam / D2 Seam / C3 Vault_

### G3 · The Highest Bidder

Day 3 · Quadrant Megaplex · Economic raid · Build · vs Rustborn

**Bank two of the three stolen voice racks before Rustborn melts them.** You can buy one rack. The next buyer mounts a gun on the truck. The lead vehicle carries a sample of your voice. Its buyer can move the sale.

- **A** · Out-harvest the buyers and purchase a rack to lure the convoy past your beams.
- **B** · Attack the moving sale, split its guard at the freight lift and seize the trucks intact.

**Stakes** · Burned trucks leave salvageable racks. Lose access to two racks through completed melts and the trail ends.

_A5 Arcology / C3 Auction / C1 Lift / E1 Smelter_

---

<a id="p16"></a>

## 16 · Glassbone · Steal your name back

### G4 · Two Trains Leave

Day 5 · Maglev Ringline · Deception · Turnaround · vs Ironbloom

**Get the black car clear of Ironbloom’s rail guns with its firing record intact.** Ironbloom learns which train is loaded by watching the rails sag. Once the first gun fires, a Spider crew hunts the switches. You can take the gun line.

- **A** · Run an empty armored twin first. Catch the guns reloading and cut the live train onto the west spur.
- **B** · Seize a battery with a Gyro-Node and fire lengthwise down the platforms. A captured gun that survives grants one opening shot in G5.

**Stakes** · If the engine goes down, uncouple the car and pull it with the twin. Loss of the record is final.

_A1 Gun line / B4 West spur / C4 Switch / E3 North bend_ · [Tactical plan](#p31)

### G5 · The Wrong Voice

Day 6 · Neon Undercity · Infiltration · Build · vs Aurelia

**Steal the master recording and destroy the Directorate’s duplication works.** Aurelia plays your surrender over captured repeaters. Their defense grid shifts to the loudest transmitter, leaving one approach bare. The recording exposes the Index’s edit.

- **A** · Build a prism crossfire at Dispatch and make the defenders come to the relay.
- **B** · Take a repeater, send a false alarm, then slip hover tanks across the dye pits into the works.

**Stakes** · If the works fall early, cut the master reel out of the wreck before the cleanup team burns it.

_C3 Dispatch / B2 Repeater / D4 Pits / E2 Works_

### G6 · A Street Under Water

Day 8 · Sunken Harbor · Sea raid · Build · vs Chitin + Aurelia

**Sink the sonar platforms steering the swarm toward your hospital.** Aurelia is baiting Chitin across the drowned district. Each broken emitter frees its pack to hunt the nearest live machinery. The sea lanes change with the tide.

- **A** · Sweep the roofs with Refraction Darts, then shoot the platforms from the water.
- **B** · Leave one emitter alive until its pack reaches the Aurelia pier. Break it behind them.

**Stakes** · A pack reaching the arcology can still be killed. Destruction of its submerged foundations ends the run.

_A5 Arcology / B2 Sonar / D2 Sonar / E3 Pier_

---

<a id="p17"></a>

## 17 · Glassbone · Choose who remembers

### G7 · Open Channel

Day 10 · Blackout Megaplex · Signal warfare · Build · vs Rustborn + Ironbloom

**Broadcast the forged order or its uncut original through the rail transmitter.** Ironbloom attacks the station. Coil tears out copper as the fight moves. The Index admits it used your voice to divert the strike away from the hospital.

- **A** · Defeat the salvage rigs and send the uncut file. The Ironbloom batteries in G9 turn toward the Index relay.
- **B** · Destroy the original amplifiers and hijack the emergency band. Your forgery sends the first G9 volley into an empty court.

**Stakes** · A wrecked transmitter can be rebuilt on the turntable. Lose both sites to copper stripping and the signal dies.

_B5 Citadel / A1 Mast / C3 Turntable / E5 Rigs_

### G8 · The Last Witness

Day 11 · The public baths · Sabotage · Detachment · vs Aurelia + Chitin

**Wreck Aurelia’s targeting archive and escape its purge with the socket codes.** Pell leaves a mirror in the baths. Each vault you open vents steam into a second gallery, driving Chitin through the occupation force. The archive contains every district still marked empty.

- **A** · Use echoes to draw fire, then recall the demolition party before the purge.
- **B** · Flood the steam gallery to strand the brood and fight out through a drain with the code carrier.

**Stakes** · Recover dropped codes on foot. If the mirror falls, the drain stays open. Losing the whole detachment ends the raid.

_B3 Mirror / C3 Archive / D2 Valve / E3 Drain_

### G9 · Dead Air

Day 12 · The quarry changing rooms · Final assault · Build · vs Ironbloom + Aurelia

**Capture the Singularity Core socket and break the fleet’s ability to target Glassbone.** The warm receiver feeds the Index a new set of victims. Ironbloom shells the relays while Aurelia lands an Auditor at the backup circuit. Each enemy can seize the other’s gun.

- **A** · Keep the receiver alive. Use the Core to put the fleet’s full weight through Ironbloom’s army and inherit targeting control.
- **B** · Capture both fire-control rooms, then cut the receiver. The load crushes the archive, erasing the targets and the dead couriers.

**Stakes** · The Auditor needs a powered return line to fire. Break it before either rival completes a strike on the hospital.

_A1 Yard / C1 Receiver / B3 Control / D3 Control_

---

<a id="p18"></a>

## 18 · Everything Above Us

**Chitin Covenant · Swarm Oracle**

You are the mind that kept digging when the miners stopped screaming. Vesper’s cities have always been warm shapes against the stone. Now one of them has struck the bedrock hard enough to crack it.

### A predator learns to command

**Long Mother** has a map of the surface in the texture of her shell. Each passing train has worn another mark. She knows the old vents, the pump sequence and the sound Ironbloom makes when it is about to fire. She wants every source of competing thought torn out by the roots.

**Tik** is the first hunter to hear a ship. A sound can move prey faster than teeth. Tik repeats a dying foreman’s recall order. An entire armored column turns its vulnerable rear toward your pack. Later Tik learns which ships carry enough heat to raise a new colony.

**The break.** The battle at the river teaches the brood that the surface can fight back. The fleet is more dangerous. Long Mother wants to open every vein at once. Tik wants to climb the landing line. Take the throat of Pentad and decide where to feed first. Both instincts demand the extinction of rivals.

> **RECOVERED RADIO**  All crews, return to the lift.<br>
> **TIK**  All crews, return to the lift.<br>
> **LONG MOTHER**  Leave the doors open.

### Two victories

**First flight.** A cutter crew in orbit sees a leg squeeze through a loading seal. The warning screen lists a hull breach. The same fault appears on a second ship, then a third.

**Open ground.** Four cities collapse in sequence. In the last aerial view, their street plans are still visible. The streets begin to move.

---

<a id="p19"></a>

## 19 · Chitin · Follow the drills

### C1 · The Drill Came Back

Day 1 · Twin Seep Caldera · Hunt · Detachment · vs Ironbloom

**Kill the drill crews and destroy the lift that brought them down.** Ironbloom reels its damaged tanks onto bare rock. Behind them, a cutting head scrapes away the green crystal that knits your Stalkers back together. Tik learns the foreman’s distress call.

- **A** · Rotate injured hunters through the two seams and pin the cutters in a pincer.
- **B** · Let the drill cut a path to the lift. Swarm it from behind when its teeth jam.

**Stakes** · You have a fixed Alloy reserve for healing. If it runs dry the remaining pack can still finish by ambush.

_C1 Mouths / A3 Seam / E3 Seam / C5 Lift_

### C2 · Live Bait

Day 2 · The calving beds · Ambush · Build · vs Rustborn

**Destroy the Rustborn well rig and turn its bore into a feeding shaft.** Tow crews have learned to uproot the field. They drag live crystal to the white pump. Every load they deliver buys armor for the rig.

- **A** · Attack the trailers at the bend. Grow a forward brood on the spilled ore.
- **B** · Let a marked load through. A clutch in its belly tears the pump open from inside.

**Stakes** · The shaft can regrow from one living bed. If the pump cooks both beds the brood starves.

_C2 Nexus / B4 Bend / E3 Bed / E1 Pump_

### C3 · Cut the Brake Lines

Day 4 · Vitrix Basin · Interdiction · Build · vs Aurelia

**Rupture the Directorate’s three brake reservoirs before the fleet draws a full charge.** Shielded harvesters vacuum the basin dry. A damaged reservoir sprays Voltaic crystals. A gunshot there can cost you an entire pack.

- **A** · Send fast Locust Skimmers through the exposed rear and rupture all three in succession.
- **B** · Surround the refinery with Crushers and force the returning harvesters to queue beside a leaking tank.

**Stakes** · Each stolen load slows the charge. A full bank fires the sterilizers and ends the incursion.

_B5 Nexus / B1 Tanks ×2 / D1 Tank / C1 Refinery_

---

<a id="p20"></a>

## 20 · Chitin · Eat the siege line

### C4 · Ventilation

Day 5 · Neon Undercity · Infiltration · Turnaround · vs Glassbone

**Turn the air system against Glassbone and wipe out its underground command post.** The Collective seals ducts behind your first pack. Its beams split through tight groups. A captured fan turns the lobby into a nest and opens production.

- **A** · Use Weaver Mites to reverse the west fan and hatch attackers under the gun line.
- **B** · Breach the east intake. Send armored bodies ahead in single file, then flood the rear stairs.

**Stakes** · A lost fan closes that exit. The freight ramp remains open. If the last pack dies without a nest the hunt ends.

_A5 Vein / A2 Fan / E2 Intake / E5 Command_

### C5 · Eat the Armor

Day 7 · The salt gardens · Evolution · Build · vs Aurelia + Rustborn

**Kill the Aurelia siege walker and consume its shielding works.** Rustborn tears the walker apart for resale even while it fires. Its cannon tracks the largest group. Newly molting Stalkers cannot scatter. Long Mother orders the first surface molt.

- **A** · Pin the cannon with scattered Stalkers and grow Bile Ravagers behind cover to dissolve the armor.
- **B** · Pounce on the tow crews. Spend their Alloy on regeneration and let weakened survivors draw the cannon into the Voltaic bed.

**Stakes** · If the walker is scrapped, kill the rig carrying its gun. A gun sold across the south ford ends the hunt.

_C3 Heart / B3 Voltaic / E2 Works / E5 Ford_

### C6 · High Water

Day 8 · Slag Delta, south instrument · Siege reversal · Build · vs Ironbloom

**Destroy North Scale before the flood takes your last deep nest.** The loaders feed your Hive-Titan. Rail-Howitzers hit them from dry terraces. A captured loader runs backward, drawing the green out of your attack lane.

- **A** · Feed a counterattack under the gun crews through the old canal. A dead gun stays dead.
- **B** · Abandon one loader. Lay a living bridge across the channel and take the scale from the front.

**Stakes** · Loss of both feeds exposes the Titan. Brood can still win without it until the flood destroys the last deep nest.

_B5 Nest / B3 Feed / E1 Canal / C2 Scale_ · [Tactical plan](#p33)

---

<a id="p21"></a>

## 21 · Chitin · Reach orbit

### C7 · Two Stomachs

Day 10 · The filter run · Split front · Build · vs Glassbone + Aurelia

**Grow a breach on both banks and destroy the two pump stations.** Glassbone freezes a channel to isolate one brood. Aurelia burns the other. Tik’s Living District can keep one crippled front fighting while the other eats through a pump.

- **A** · Put Tik with the poor nest. Funnel spare bodies there before the root freezes.
- **B** · Overrun one pump early. Use its flooded pipe to bypass the frozen channel from behind.

**Stakes** · A dead nest can be regrown via the flooded pipe or a Matriarch. Loss of both reproductive lines is final.

_A4 Nest / E4 Nest / B1 Pump / D1 Pump_

### C8 · The Deep Entrance

Day 11 · Twin Seep, the deep entrance · Encirclement · Build · vs Rustborn + Ironbloom

**Catch both drilling armies in the caldera and destroy their bore engines.** Ironbloom digs toward Pentad. Rustborn attacks the drills for scrap. Choose a breach for Tik to repeat the foreman’s recall call. Ironbloom reverses into it. Tow crews follow.

- **A** · Fire Spore-Mortars on the first drill, or risk waiting for both to enter the trap.
- **B** · Evolve Maw-Titans and hunt the engine hulls as they bunch in the market.

**Stakes** · A captured drill still counts as prey. If a functioning engine exits, it seals your passage to the surface.

_C5 Hive / A1 Ramp / E1 Ramp / C2 Market_ · [Tactical plan](#p36)

### C9 · Open the Sky

Day 12 · Under Pentad · Final assault · Build · vs Aurelia + Ironbloom + Glassbone + Rustborn

**Take the Singularity Core and make the planetary grid feed the Covenant.** Four hostile armies fight over the throat. Their last shared fear is the ground. As the central plate breaks, the brood can attack the high berth or the roots that connect the ring-cities.

- **A** · Infest the flagship clamps. With a live socket, launch a breeding mass into the orbital fleet.
- **B** · Break the heat sinks and drive the Core’s load down the rich vein. The whole surface ruptures under the armies.

**Stakes** · The rivals fire on each other. Any rival that completes a purge at the throat can kill the deep colony.

_A4 Hive / C3 Socket / E3 Clamps / C4 Vein_ · [Tactical plan](#p37)

---

<a id="p22"></a>

## 22 · The Price of Water

**Aurelia Directorate · Orbital Director**

For three generations your fleet has looked down at empty swimming pools and told its young what water felt like. Now the tugs are failing. You can bring every inhabited ship home if a city below carries the weight.

### The officer who heard the shift

**Orris** is a gifted pilot. He flew the first evacuation shuttle off the ground and believes a commander who cannot spend lives has no business landing one. **June** is the operations officer who heard the union shift over the landing gear. She signed the touchdown report because the second company was already falling.

**The basin raid** exposes a worse problem than enemy guns. The creatures in the crystal are finding the ship through its feet. An intact fleet on the ground could feed them for generations. You buy an orbital sight line at Terrace Mesa, then turn an exhibition Spire into a weapon.

**The break.** June finds her signed report clipped above the line about the shift. It now certifies every district downrange as empty. The only ship heavy enough to take the final load without using a city is the flagship. Orris has moved command aboard it.

> **ORRIS**  You asked for a way home.<br>
> **JUNE**  I asked for a berth. You gave me a firing solution.

### Two victories

**Occupation.** The fleet lands intact. A gold banner unfurls above the flattened foundry. At the bottom of the ramp a young machine kneels to put its hand into the water. There is oil on its fingers.

**The admiral goes down.** The couplers shear. June pilots the transports through a rain of gold plating. Ground crews use the flagship’s dining tables as stretchers. Nobody on the beach salutes.

---

<a id="p23"></a>

## 23 · Aurelia · Establish a beachhead

### A1 · A Perfect Landing

Day 1 · Sunken Harbor · Beach assault · Detachment · vs Ironbloom

**Destroy the foundry guns shelling Berth Six and land the second assault company.** Your first landing crushed a foundry. Its surviving gunners have your approach sighted. Every shot knocks out a pier section. June hears an Ironbloom shift radio through the landing gear.

- **A** · Feint at the near ramp and take the guns from behind with Outrider Coupes.
- **B** · Risk the skimmers over open water, punching through between salvos to save a pier gun for A2.

**Stakes** · A broken pier gives up a landing lane. Lose the launch before the guns fall and the company goes under.

_B5 Launch / B4 Ramp / D2 Berth / C1 Guns_

### A2 · Brownout

Day 2 · Helios Commons · Power defense · Build · vs Glassbone

**Keep one collector online and destroy the raiding force’s forward factory.** Glassbone bleeds power from one flank and raids the other. The same generators can feed your gun line or rush the reinforcements that will end the attacks.

- **A** · Shed factory load to harden the collectors. Counterattack behind surviving Enforcers.
- **B** · Cut the outer guns. Produce a strike group and hit the raiders while they are draining an empty line.

**Stakes** · A collector can be relit. Destruction of both collector housings strands the fleet.

_C4 Yard / B2 West / D2 East / E1 Factory_

### A3 · Scorched Earth

Day 4 · Vitrix Basin · Extraction · Build · vs Chitin

**Charge a bank of brake cells and fire the basin sterilizers.** Chitin cracks reservoirs to open a path to the refinery. Your intake exposes roots for the burn crews. Overdrawing leaves your flank on volatile ground.

- **A** · Mine the center, scorch exposed roots and sweep the brood with Centurions.
- **B** · Take the rich outer shelf and fire on leaking tanks after your harvesters peel away.

**Stakes** · A cracked cell can be bypassed with a charged spare. If all three reservoirs rupture the bank is lost.

_C2 Base / C1 Bank / E3 Shelf / C3 Gate_

---

<a id="p24"></a>

## 24 · Aurelia · Open the flight path

### A4 · Prize Law

Day 5 · The harbor exchange · Capture · Turnaround · vs Rustborn

**Seize the moving Rustborn yard and use its works to sink the salvage flotilla.** Coil packs the yard when your guns align. Its own bridge lifts behind it. Your Hostile Auditors can board when it deploys to service the barges.

- **A** · Pin the yard by destroying the bridge motor and storm it intact.
- **B** · Shoot out its running gear on the tidal flats. Recover the machine shop under fire and rebuild on the bank.

**Stakes** · A ruined hull leaves a portable lathe. Without the lathe or an Auditor, there is no way to take the works.

_B2 Dock / D4 Motor / C4 Span / A3 Flotilla_

### A5 · Rolling Blackout

Day 7 · Pentad Ringline · Mobile defense · Build · vs Ironbloom + Glassbone

**Power the rail cannon and punch through the Ironbloom blockade.** The cannon takes current from whichever platform it passes. Glassbone strikes the dark side. Ironbloom advances behind blast walls when your shield domes blink out.

- **A** · Use the relief loop to bank an extra shot at the cost of one exposed platform.
- **B** · Shut the loop. Commit to one shot and spearhead the gap with shielded hover tanks.

**Stakes** · A disabled cannon can be repaired at the depot. If it is destroyed, the armor must finish the breach unaided.

_C4 District / D2 Loop / E1 Depot / C1 Blockade_

### A6 · Catch and Release

Day 8 · Terrace Mesa · Orbital duel · Build · vs Rustborn

**Establish orbital sight and neutralize the Thunderhead batteries hunting the launchpad.** Rustborn watches for the booster’s landing plume. Every catch invites a salvo at the pad. Recovered hardware buys a second pass over the concealed guns.

- **A** · Catch under an Aegis Projector and use the pass to mark the whole ridge for counterfire.
- **B** · Let the booster fall on the empty shelf. Raid the exposed battery during its reload and finance the next launch normally.

**Stakes** · A missed catch changes the bill. A team able to rebuild the port can still win.

_C5 Yard / C4 Port / C1 Ridge / A3 Battery_

---

<a id="p25"></a>

## 25 · Aurelia · Pay for the landing

### A7 · Hostile Takeover

Day 10 · Helios Commons · Wonder race · Build · vs Chitin + Ironbloom

**Complete the Sovereign Spire and use its beam to cut the siege ring.** Ironbloom fires on the highest powered structure. Chitin eats the buried grid. Each completed stage adds range and exposes another power line. Orris reserves its first shot for his escape craft’s path.

- **A** · Stage the Spire behind redundant power. Bait the shells with a taller decoy mast.
- **B** · Build on the dial and shoot a supply column with the first stage to starve the guns.

**Stakes** · Lost power pauses the beam. Rebuild while the charge hall stands. If both the Spire and hall fall, the enemy closes the ring.

_C5 Citadel / C3 Dial / D2 Hall / A2 Guns_

### A8 · Bailout

Day 11 · Descent Yards · Airborne raid · Turnaround · vs Rustborn + Glassbone

**Recover the flagship’s targeting authority from two rival boarding parties.** Coil cuts away the engines. Glassbone transmits copies of the strike order. In the fleet office June finds her altered landing report certifying that the foundry was empty.

- **A** · Land at the office and open the outer pad. Keep the forged broadcast live to draw defenders away.
- **B** · Storm the motors first. Burn the counterfeit antenna and save the reserve engines for A9.

**Stakes** · If the office falls, recover its recorder from the shunter before either thief leaves the yards with it.

_A2 Pad / C1 Office / E5 Motors / C5 Shunter_

### A9 · Final Approach

Day 12 · The public pier · Final assault · Build · vs Ironbloom + Chitin

**Claim the Singularity Core and land the fleet through Ironbloom’s coastal batteries.** The gate guns rake the water as Chitin comes up inside the pier. June can restore shields only to survivors. Orris marks Triad’s remaining kilns as the landing bed.

- **A** · Capture the range house and keep the fleet intact. The descending carrier flattens the foundry and its last guns.
- **B** · Shoot the couplers off your flagship. Burn it as ballast over the trench and land the transports without a capital ship.

**Stakes** · Break target lock by cutting a gun’s feed. Losing both transport groups ends the descent.

_D5 Citadel / A5 Guns / D3 Socket / E1 Fleet_ · [Tactical plan](#p35)

---

<a id="p26"></a>

## 26 · Salvage Rights

**Rustborn Nomads · Scrapjack**

Every other commander sees a warship. Aunt Coil sees a spare axle the size of a hotel and a machine shop that could keep the road fleet running forever. She has already sold the engine twice.

### The best thieves on a dying road

**Coil** sold the fleet the depth chart. She left out the old road camps, which move every year. Aurelia has decided its landing contract includes anything on wheels. Their recovery team means to take the survey wreck, the witnesses and the garage. You can make a very good gun out of the recovery team.

**Sunday**, the rolling kitchen that raised you, keeps an inventory of what Coil has stolen and what the thefts cost. At Acid Bridgehead every molten die puts another workshop on the road. At the harbor an Auditor tries to take your entire base while you are still building units inside it.

**The break.** The swarm follows hot engines across the pass. The only route left runs straight up through a mine. Sunday dumps her stoves to make space for the War-Rig’s axle. She wants the last road out of the basin open, even to the people who shot at her.

> **COIL**  You know what a ship like that costs?<br>
> **SUNDAY**  We just drove through it.

### Two victories

**Owner-operator.** The flagship rolls out on a hundred axles. At the first crossing Coil leans from the bridge, hangs a chain across the road and names her price.

**Open road.** The flagship becomes a bridge. Sunday watches strangers drive over what would have been your fortune. Coil steals the captain’s chair anyway.

---

<a id="p27"></a>

## 27 · Rustborn · Get the tools

### R1 · Finders Keepers

Day 1 · Rustbasin Gulch · Ambush · Detachment · vs Aurelia

**Wreck the armored recovery column and steal its first working siege gun.** Aurelia sent a recovery team for the evidence buried in the gulch. Its gun outranges everything you brought. Coil points out the gunner has to turn the whole truck.

- **A** · Bait the barrel around the hairpin with a Technical. Harpoon the rear vehicle to block the road.
- **B** · Collapse the east bridge under the escort, then rebuild the gun from its wreck with the shop’s last parts.

**Stakes** · If the rig dies, clear the garage winch’s line of fire. Let the gun leave the gulch and the prize is gone.

_A4 Garage / D3 Blind turn / D2 Bridge / D4 Gun_

### R2 · Double or Nothing

Day 2 · Nomad Badlands · Salvage race · Build · vs Glassbone

**Destroy the Glassbone reclaimers and smelt 300 Alloy from contested wrecks.** Your loaned rig feeds a field smelter. Each extra wreck on the chain pays a bonus. A snapped tow spills the loose scrap. Only processed salvage counts, even after you spend it.

- **A** · Cash in each haul under the yard guns. The long trip lets the enemy strip a field.
- **B** · Chain the middle and outer wrecks. Buy an early armored Technical and hunt the raiders.

**Stakes** · Enemy wrecks drop all unprocessed cargo. Reserve convoys guarantee enough scrap. Lose the last yard and the smelter goes cold.

_B4 Yard / B2 Wrecks / D2 Wrecks / E3 Wrecks_

### R3 · Repossession

Day 3 · Acid Bridgehead · Industrial raid · Build · vs Ironbloom

**Melt three Ironbloom dies under fire to put a rolling foundry on wheels.** Anvils push over the cart bridge. Each poured die arms another foundry gun. The magnet can pull your wrecks into the way. Coil wants the line moving even if the crews have to work in the open.

- **A** · Buy time by stealing the bridge with a tow team. Cover the hook with diesel tanks.
- **B** · Pull the armored column through the magnet and shear off its rear guard for scrap.

**Stakes** · If a die goes into the river, dredge it at the south loop. Losing the shears and their spare defeats the raid.

_B5 Yard / B1 Bridge / C2 Magnet / B3 Shears_

---

<a id="p28"></a>

## 28 · Rustborn · Steal the factory

### R4 · Cut Me Loose

Day 5 · Harbor Exchange · Naval breakout · Mobile · vs Aurelia

**Break the harbor cordon and destroy the Auditor ship hunting your workshop.** Aurelia boards every time the yard unfolds. Its hovercraft can cross beneath a raised span. Your guns need the deck down to get a clean line to the ship.

- **A** · Deploy a stripped workshop as bait. Hit the boarding party while its carrier is docked.
- **B** · Breach the intake. Drain the shallows and leave the ship exposed to fire from the bluff.

**Stakes** · If boarded, steal your shop back before the carrier clears the harbor. A stolen or destroyed last workshop ends the breakout once beyond recovery.

_A4 Works / C3 Span / C2 Intake / E1 Ship_

### R5 · Steal the Factory

Day 6 · Caravan Wastes · Base migration · Mobile · vs Chitin + Glassbone

**Break the east blockade and disable Glassbone’s clamp works.** A crystal front follows the heat of whatever you leave running. The swarm arrives underneath it. The Collective has a working factory on the high road and no idea what is coming.

- **A** · Fold your works early and take the long sand. Arrive with the workshop intact and the brood behind you.
- **B** · Run the old plant hot as bait. While the swarm breaches Glassbone’s wall, steal a replacement on the ridge.

**Stakes** · The oasis shop can build a last tank. The column is beaten only when no attackers or usable production sites remain.

_A3 District / C2 Saddle / E2 Oasis / E5 Works_ · [Tactical plan](#p34)

### R6 · Shoot the Catch

Day 8 · Terrace Mesa · Counterbattery · Build · vs Aurelia

**Destroy the orbital port and take its booster cradle for the road fleet.** Every Aurelia pass marks a different gun line. The returning booster exposes its catch terrace. Fire too early and the dome drinks the barrage. Stay put and the next pass finds you.

- **A** · Split the Thunderheads. Draw the shield west and hit the catch from the high square.
- **B** · Send Technicals up the blind shoulder. Cut power in sight of the spotters and fire through the gap.

**Stakes** · A mangled cradle can be stripped from the wreck. Without guns or a way to build them the port is out of reach.

_E3 Yard / C1 Ridge / D2 Flank / C4 Port_

---

<a id="p29"></a>

## 29 · Rustborn · Take the ship

### R7 · Five Bridges Too Many

Day 10 · Fivefold Estuary · Demolition · Build · vs Glassbone + Ironbloom

**Break the encirclement and cut both enemy armies off from their depots.** Glassbone can skim the channels. Ironbloom must cross on steel. Both want your stolen cradle. A destroyed span leaves a pile your rigs can turn into guns.

- **A** · Drop the high bridge behind Ironbloom. Force Glassbone to fight through the stranded armor.
- **B** · Keep the spans intact. Raid the production yards by air, then attack the returning columns from both banks.

**Stakes** · An isolated force still fires. Capture or wreck its last supply source. If an enemy extracts the cradle, the road fleet is trapped.

_A5 Citadel / C2 High bridge / E2 Depot / D4 Span_

### R8 · Build a Monster

Day 11 · The uphill lane · Wreck recovery · Turnaround · vs Chitin + Ironbloom

**Rebuild the Rust-Crown War-Rig and drive its salvage ram through the mine door.** Chitin guts the first assault. Ironbloom rushes salvage crawlers into the wrecks. Coil can revive an escort while the crew refits the rig. Sunday rolls her kitchen into the workshop slot.

- **A** · Hold the wreck, deny the crawlers and use Good as New on a fallen escort while the crew fits the main axle.
- **B** · Strip the column and spend its Alloy on a second mission-supplied chassis at the shop.

**Stakes** · A wreck drops its ram for a tractor to recover. The door holds if the ram is destroyed or every carrier is beyond repair.

_B4 Shop / C3 Wreck / E4 Crawlers / E1 Door_

### R9 · Grand Theft Orbit

Day 12 · The mine road · Final assault · Mobile · vs Aurelia + Chitin

**Seize the Singularity Core and lock your stolen booster cradle onto the flagship’s landing collar.** Aurelia is taking the road apart behind you. Chitin comes up through each abandoned yard. When the cradle bites, the weight of the fleet lifts the rear wheels of every truck.

- **A** · Shoot the moorings and bolt the live cradle to the War-Rig. Dump the load into the mine and tow away a mobile weapons foundry.
- **B** · Turn the cradle sideways and tear out every toll anchor on the mine road. The ship falls across the last chasm.

**Stakes** · Lose a tow and the load rolls downhill into the passing bay. A successful fleet reclaim or a consumed cradle ends the heist.

_E4 Yard / C3 Cradle / C1 Socket / A1 Moorings_

---

<a id="p30"></a>

## 30 · I1 · Punch In

**Survey grid** · B1 Gate 47 / C3 Hopper / E2 Crawler / D4 Pit / B4 Bunker / A3 Boiler / C4 Press

- Hit the hopper · B1 → B2 → C2 → C3 → D4
- Save the press · B1 → A2 → A3 → B3 → C4 → D4
- Enemy advance · E2 → D2 → C3 → B3 → B4
- Impassable · D1, E1, B5, D5, E5

**Forces.** Two loaned Anvil HK-Tanks, four K-9 Strikers and a Cybertruck face two targeting crawlers, four Enforcers and a pair of flanking Coupes. The bunker behind the hopper houses the surviving shift. The press is optional. This district has no base menu.

**First shot.** The leading crawler is already visible beyond the sand spill. It fires a marking round into a vacant building. The roof caves in exactly inside the painted strip. The second crawler starts its attack only after the player engages or leaves cover. It can never kill a unit during the opening shot.

**Read and respond.** A deployed crawler needs an uninterrupted targeting beam. Its dish opens, orange crossbars bracket the bunker and its armor parts. A tank through the beam breaks the lock but takes fire from the escort. Destroying the support gantry drops the hopper across both lanes. A wide swing past the boiler gives the Cybertruck the rear of the first gun.

**Reversal.** The first crawler kill frees two pit gunners. Its partner backs into the pit, exposes a side vent and calls a reserve pair of skimmers. If both die together, award the win immediately. The survivor never retreats through a blocked lane. A player who loses both Anvils can crack the vent with Strikers.

**Checkpoint and result.** Save on first kill before the skimmers commit, provided there is a viable gun and an interruptible lock. Otherwise keep the opening. Win when the bunker lives and both crawlers are dead. If the press stands, a loaned hull rolls out in I2. Show the empty production rail if it fell.

**Playtest question.** Did a player see the shot coming, and did a different order save the press on replay? If all routes become a frontal attack, move the escort and widen the flank before raising hit points.

---

<a id="p31"></a>

## 31 · G4 · Two Trains Leave

**Survey grid** · A1 Gun line / B4 West spur / C4 Switch / E3 North bend / C5 Exit / B3 Breach / C1 Yard

- Send the twin · E3 → D4 → C4 → B4 → C5
- Take the guns · C4 → B3 → A2 → A1 → B1 → C1
- Enemy advance · A1 → B2 → C3 → C4
- Impassable · B5, D1, E1, A5

**Forces.** Two engines, one black car, four Delta-Bikes, two Gyro-Nodes and three Shard Skimmers. Ironbloom has two rail batteries, a crew of Spiders and a local factory. Seize the archive yard to open an emergency production line. The track and street crossings stay independently targetable.

**First pass.** The real carriage depresses the bridge by a visible notch. A trackside weight gauge confirms the observation without sound. The enemy observer must see the depression to identify the load. If its tower is dark or blocked, it commits to the first engine it sees.

**Two solutions.** Send the twin through the gap first, spend the reload on the live crossing and hold the switch against the Spider crew. Or breach west, capture a battery and use its firing arc to destroy the other gun. A severed approach also stops replacement crews. Captured guns remain dangerous to your train if retaken.

**What changes.** When the first battery commits, its guards leave the factory to retake the switch. An empty track to the west becomes a possible raid on the line that produces the next crew. A player who kills both guns before departure keeps that advantage. Never generate an invisible replacement barrage.

**Failure and payoff.** Save before the first switch throw. A dead locomotive can be uncoupled. A surviving twin or an emergency engine built at the yard can pull the carriage. Lose the record or every means of moving it and the raid ends. The west exit secures the order. A captured, surviving gun provides one prepared shot in G5.

**Other side.** I4 sees the same notch and hears the same shell leave the barrel. Its victory depends on taking a recording the Glassbone commander knows can condemn an entire faction.

---

<a id="p32"></a>

## 32 · I6 · The Weight of a Ship

**Survey grid** · C2 North Scale / B3 Loader / D3 Loader / C4 Spillway / C1 Citadel / B2 Terrace / D2 Terrace / E3 Ford

- Shell both belts · C1 → B2 → B3 → C3 → D3
- Reverse a belt · C1 → D2 → E3 → D3 → C4
- Enemy advance · C4 → C3 → C2 → C1
- Impassable · A5, B5, C5, B4

**Forces.** A working Tier 3 citadel, two Rail-Howitzers on separate terraces, a Spider, rocket screen and armor. The Covenant owns the two loaders, a deep nest and a Hive-Titan. Both sides can produce. The Titan has the same physical silhouette and vulnerabilities when the player commands it in C6.

**Opening.** A retreating Mantis regrows its armor on a moving carpet of green. The loader’s intake visibly shrinks as the belt feeds. The first objective names the loaders. Their exact health and escort positions require sight. A scout or a staffed terrace gives it.

**Cause and effect.** Each loader supplies a separate strip of live crystal. Wrecking it stops delivery and leaves hard cover. A captured loader can run in reverse, clearing a dry approach while a Spider controls it. This consumes the same live field that might have financed a new armored push. The Titan is unarmed. It strengthens its escort and seeds roots on the move. Bait the escort out of its reach or cut off the colony’s Alloy. The Titan mends only on live ground.

**Enemy initiative.** When one belt stops, the Titan retreats toward the other. A burrow flares behind the terrace that fired. An escort can crush it first. On a stealth capture with no gunfire, the nearest patrolling pack follows the reversed belt instead. Both loaders gone early means no forced retreat scene.

**Finish.** Stop both feeds and kill the Titan while North Scale survives. Credit an early Titan kill. The beast stays dead. The first disabled loader is the checkpoint. If the last gun falls, the ford is wide enough for two tanks abreast. A reversed loader left intact exposes a dry approach at Triad in I7.

**Tuning test.** Win once with no surviving artillery, once without a capture and once by killing the Titan first. If an upgraded army cannot pull off the last plan, the creature has become a puzzle lock.

---

<a id="p33"></a>

## 33 · C6 · High Water

**Survey grid** · B5 Nest / B3 Feed / E1 Canal / C2 Scale / C1 Guns / A4 Bridge / D3 Feed / C4 Titan

- Flank the guns · B5 → C4 → D3 → E2 → E1 → D1 → C1 → C2
- Grow a bridge · B5 → A4 → B3 → B2 → C2
- Enemy advance · C2 → D2 → D3 → C4 → B5
- Impassable · A3, A1, D4, E5

**Forces.** One field Hive-Titan, two Crushers, six Stalkers, a pair of Mites and an active nest with the means to replace ordinary bodies. Ironbloom fields two gun sections and an armored reserve. The south view uses a redrawn river bend and the same loader identities as I6. Never tie a world fact to one map’s grid address.

**Opening.** Look up the incoming shell path from below the iron belt. The first loader loses a tooth. Green starts moving in reverse if a Spider takes it. The warning is the exact change in belt direction the Ironbloom player caused. The bridge beside your nest is growing across bare mud.

**Counterplay.** Break the gun screen through the dry canal, or let a belt go and feed the bridge with a Grazer’s regular load. Lead with the unarmed Titan. Its aura hardens the escort as it seeds a green trail. Fund repairs with Alloy from the wrecks. Committing the Titan to the center buys the smaller pack a flank but risks the most expensive body in the brood.

**The flood.** When both belts stop, pressure climbs at North Scale. The spill channel fills in visible steps. Breaching the sluice housing drains a step and exposes its defenders. Killing the guns interrupts the artillery, even if the river is already rising. Only destruction of the deep nest is terminal.

**Finish.** Destroy North Scale while the nest survives. Losing the Titan changes the victory film to dozens of small jaws prying off the scale plate. Preserve it and the escort pulls the entire foundation out beneath its feet. Record the breach before the next operation. Save at the first lost loader or first enemy gun kill, whichever comes first.

**Tuning test.** The canal attack must work with a dead Titan and one nest. If every run retreats to the same green patch, move the feeders. The player should feel like a predator choosing prey, even under artillery.

---

<a id="p34"></a>

## 34 · R5 · Steal the Factory

**Survey grid** · A3 District / C2 Saddle / E2 Oasis / E5 Works / A5 Mouth / B3 Pass / D4 Canyon / E3 Shop

- Pack everything · A3 → B2 → C2 → D2 → E2 → E3 → E4 → E5
- Leave the heat on · A3 → B3 → C3 → D4 → E5
- Enemy advance · A5 → A4 → A3 → B3 → C2 → D2
- Impassable · A1, B4, C1, B5

**Forces.** A folding Yard, Barracks and Garage, two Technicals, two Brawlers, one Tow-Rig and a running economy. Glassbone occupies the high works. Chitin is a third side with a living mouth southwest of camp. Nothing requires the original truck to survive.

**First choice.** The last batch of tanks is halfway built. The map previews a fork in the crystal. A running heavy shop draws one branch. A packed convoy is cold. Do you finish the queue, keep a foundry as bait or break camp with what you have?

**Movement becomes strategy.** The sand route gives space to unfold but exposes the convoy to prism raids. The canyon route supports a rolling rear guard. A sacrificial machine shop can draw the brood into the enemy wall if it is the strongest visible heat source on the connected seam. The swarm attacks anyone there. It may destroy the very shop you want to steal.

**Reversal.** Once a new factory fires up, Glassbone sends fast tanks after its power while the swarm changes target at its next fork. The player can crush the mouth, cut the root or put a cheaper generator on the branch to buy room. Each outcome follows the same rules for the AI.

**Finish.** Destroy the blockade and disable the clamp works. A forward factory makes the final assault easier. A clean sweep with the original force also wins. A captured workshop with one battery charge can produce a last vehicle, even without the Yard. Save before the first fold, then on viable redeployment. If an intact Garage survives, R6 opens with a spare gun tractor.

**Tuning test.** Win by abandoning the whole home district, then by leaving nothing behind. Check that the field can be read without the threat being visible through fog.

---

<a id="p35"></a>

## 35 · A9 · Final Approach

**Survey grid** · D5 Citadel / A5 Guns / D3 Socket / E1 Fleet / A3 Range / E2 Couplers / D4 Mouth / C2 Barge

- Land intact · D5 → D4 → D3 → C2 → B2 → A3
- Cut the flagship loose · D5 → E4 → D3 → E2 → E1
- Enemy advance · A5 → B4 → C4 → D4 → D3
- Impassable · B3, C3, B5, C5

**Forces.** A developed beachhead, June, shielded Centurions, Valkyries, power crews and two incoming groups of transports. Ironbloom’s shore guns cover the shallows. A Chitin colony is eating the gatehouse from below. Expose the ship’s weight on a simple load diagram before combat.

**First move.** Push the shallows under a shield, send a strike down the power line behind the guns, or leave the forward battery standing to shoot the brood. Each intact gun tracks a visibly painted corridor, fires and vents. June’s Photograph restores shields after six seconds only for survivors still inside its frame.

**Decision under fire.** Secure the Singularity Core at D3. The range house can aim the landing through Triad. A separate set of couplers physically links the flagship to the transports. Both targets are on the briefing map. Show their effects before arming either action. A capture or breach made early remains valid. No stray shot may commit an ending.

**Counterstroke.** A surviving Ironbloom reserve tries to take back the gatehouse. Chitin assaults the nearest loaded foundation, including the range house. Defend the chosen target while the load transfers. Losing control pauses the transfer and allows the other plan. No fabricated enemy reinforcements appear on a cleared shore.

**Finish.** Save before the first commitment. A transport group may die. A shot-down flagship counts toward the sacrifice plan if the fleet was detached, otherwise recover its emergency ballast clamp. The first landed surviving transport plus a completed load transfer locks the result.

**Tuning test.** Resolve either ending without June and with the pier overrun. The last command before the film should explain which hull falls and why.

---

<a id="p36"></a>

## 36 · C8 · The Deep Entrance

**Survey grid** · C5 Hive / A1 Ramp / E1 Ramp / C2 Market / B4 West call / D4 East call / E5 Bore exit / A5 Tow exit

- Close the jaws · C5 → D4 → E3 → D2 → C2
- Hunt the engines · C5 → B4 → A3 → B2 → C2
- Enemy advance · A1 → B2 → C2 → D3 → E4 → E5
- Impassable · A2, C1, E2, B5

**Forces.** Start with a working colony, two Spore-Mortars, eight Stalkers, four Stinger Scorpids and two exposed vents. An Ironbloom bore comes in from the west. A Rustborn cutter races down the east ramp to steal its head. Each machine can drill the last stretch alone. Both carry armed escorts.

**Set the trap.** Opening a vent plays the real foreman’s recall call from C1. Show the response on a scout’s scope. The Ironbloom rescue escort turns. The bore follows its protection. A Rustborn tow that sees a loose cutting head abandons the cutter to take it. Nobody hears through a sealed gallery. Tik can run the lure from the nest.

**Spring it.** Fire early from the east ledge and the lead escort dies before it can deploy. Wait for both motors and a single barrage can cripple them inside the market. Ironbloom can spot the mortars and call counterfire while you wait. An occupied ledge is valuable enough to fight for.

**If they break out.** The first attack gives the lie away. Engines face their nearest open exit. Shoot a brace to force a detour into the other army. Keep a lane open to intercept. Skip the lure, build Maw-Titans and hit the engines on the move. If a crew steals a motor, its new owner inherits the target marker when observed.

**Finish.** Save before the call or the first ambush. Both motors dead opens the underside of Pentad. A working motor crossing either exit seals it. No sweep for survivors. An empty lift descends while Tik is still answering the radio.

**Tuning test.** Prove that waiting changes the number of targets under the shells and that each route remains beatable after losing one ledge. A stolen wreck must stay dead.

---

<a id="p37"></a>

## 37 · C9 · Open the Sky

**Survey grid** · A4 Hive / C3 Socket / E3 Clamps / C4 Vein / A1 Iron guns / C1 Prism / E1 Shield / E5 Tow road

- Seed the flagship · A4 → B3 → C3 → D3 → E3
- Rupture the vein · A4 → B4 → C3 → C4
- Enemy advance · A1 → B2 → C2 → C3
- Impassable · B1, D1, A5, D5

**Forces.** A mature hive faces two working bases and two raiding columns. An Ironbloom battery descends the west stairs. An Aurelia shield line pushes from the east. Glassbone raids from the wash drum. Rustborn has a winch on the south road. The red trace shows the battery’s opening attack, one of four simultaneous plans.

**First blood.** The west guns are sighted on an Aurelia power pylon. If it falls, a shield goes down over the clamps. A fast pack can take that ground. Let the guns live too long and they cover the socket. The first choice can be to save an enemy building.

**Take the plate.** Feeding from the rich vein puts a replacement army on the field but strips the easiest healing ground. A flanking pack can sever the spotter line while the center takes the Singularity Core. Any enemy who beats you there must power a purge through a captured service line. The beam traces back to a vulnerable junction.

**Keep the sky.** Infest the clamps across the narrow bridge. Hold the socket as a visible mass fills the berth. Shoot out the clamp drives first and a Weaver Mite can anchor the brood to their wreckage. A failed ascent leaves the vein route open.

**Break the ground.** Pop the heat sinks at B3 and D3 and defend the deep tap as the falling ship loads the rock. The ore may be gone. The bedrock still carries weight. Each broken sink opens another path to the tap.

**Finish.** Save before a plan is armed. Confirm the outcome when the mass clears the clamps or the vein splits. The brood loses if a rival finishes the purge or kills the last viable colony. Try it with Ironbloom dead before first contact at the socket, then with all four rivals still firing. Either should make a good last shot.

---

<a id="p38"></a>

## 38 · What happens if you wait

**C9 · Under Pentad.** Open on Ironbloom artillery blowing the wheels off a Rustborn tow. Its hook is still attached to an Aurelia tank. The tank runs for cover, dragging the wreck straight through a Glassbone ambush. Give the player control as the first survivors scatter. Leave every surviving vehicle in play.

### An opening force for each flag

Start Standard with 78 mobile units across five armies, plus workers and static defenses. Put the opening clash in sight of a Chitin scout at the lip. A hidden flank stays hidden even in the wide shot.

| Front | Mobile force | Orders without player intervention |
|---|---|---|
| A4 · Chitin | 16 Stalkers, 6 Scorpids, 4 Crushers, 2 Mites, 2 Mortars, 1 Locust | The player has enough to strike both banks. The base has a safe seam and scrap. Expanding across the cartway puts the tap within reach. |
| A1 · Ironbloom | 8 Strikers, 4 Anvils, 2 Howitzers, 2 Spiders | Shell the pylon at D2. Occupy gravel at C2. A Spider connects the guns to the socket and vents the hive for the west gate. |
| E1 · Aurelia | 6 Enforcers, 4 Centurions, 2 Valkyries, 2 Auditors | Protect the clamps. Sweep the bridge during the reload and commandeer the socket for the flagship. |
| C1 · Glassbone | 4 Shard Skimmers, 2 Delta-Bikes, 2 Gyro-Nodes | Cut the west spotter line as soon as the guns turn east. Hijack the unguarded service room to save the hospital. |
| E5 · Rustborn | 4 Technicals, 2 Brawlers, 2 Tow-Rigs, 1 engineer | Steal a disabled gun or pull a pylon off its footing. Flush the mine for a road out if the tap is exposed. |

### How a battle changes hands

Only the three bases can replace losses. The two raiding columns carry a junction kit each. A wrecked kit can be captured. A destroyed kit strands its owners until they seize another connection. A force with no path to the prize turns to plunder or withdrawal.

All four enemies need custody and power to flush the nest. Break either and the purge stops. A new owner starts cold. If the player holds back, a surviving army can finish the purge. If every rival dies, the ending still belongs to the player. Select the landing or the rupture on the captured controls without waiting through an empty defense.

---

<a id="p39"></a>

## 39 · Let a base battle be a base battle

**I2 · Hot Metal.** The player has steel, a river and a reason to get across. Coil has a garage that keeps sending tow crews. Burn it and the road opens.

### A starting budget you can reason about

Open with a Yard, four Strikers, one defended deposit and **3,990 Vitrix** in spendable funds. The base price of power, a refinery with a harvester and an assembly building totals **3,450**. The remaining **540** pays for three more Strikers at the current base price of 180. This proposed total includes the current chapter-two startup grant. Set storage and mutators explicitly. Validate against effective prices in play.

**First decision.** The east casting bed is already wired. The west needs a second turbine but overlooks the shorter span. Spend early income on that turbine for another avenue of attack or put new guns at the first crossing. An intact I1 press adds one loaned hull. Both plans work without it.

**Enemy production.** A north garage starts with two real rigs and six Gunners. Its fenced scrap lot pays for replacements. The first rig goes after unfinished armor when the first bed lights. The second tries the weaker crossing after scouting. A stolen hull goes back through the garage door before it can attack. Break the tow and the hull is yours.

**End the fight.** A surviving powered bed can finish a fighting hull. The north garage and road guns are the military targets. If the player rushes and destroys both first, the line opens immediately, even before a pour. Do not require a ceremonial tank roll afterward. If both beds die first, the foundry is lost.

**Counter to sitting still.** The enemy spends stolen hulls on advancing cover. Both crossings remain attackable. Once its garage falls, there is no replacement queue and no hunt for one last truck.

---

<a id="p40"></a>

## 40 · What you bring home

Keep the five home districts and the three visits after chapters 1, 4 and 7. Each visit opens on physical evidence of the last operation. Let the player make the field decision from the desk or walk through its consequences. Conversations are optional.

| Command | After 1 | After 4 | After 7 |
|---|---|---|---|
| Ironbloom | Cast a spare screen or fortify the west bed. | Fit breach tools or armor the stair crew. | Protect the cab route or the gun approach. |
| Glassbone | Fit a detector or shield the memory vault. | Adapt the repeater or reinforce the dye-pit flank. | Carry a spare mirror or equip a second demolition team. |
| Chitin | Grow a lure clutch or harden the west bed. | Stock a molt reserve or extend a feeder. | Breed mortar cover or armor hunters. |
| Aurelia | Protect the grid or arm a patrol. | Power the rail loop or shield a platform. | Reinforce the lift or fit airborne armor. |
| Rustborn | Fit a stronger winch or plate the first rig. | Protect the fold or fuel a bait shop. | Reinforce the workshop or armor the ram. |

### Make the result visible in the next fight

**Mission consequence.** The I1 press determines whether a bonus hull physically rolls out. An I8 cab rescue brings Venn’s battery. A direct strike opens a second breach instead. These come from combat and cannot be reversed at the desk.

**Home choice.** In I2 a spare screen means two extra Strikers, while a fortified west bed starts with a short wall facing the span. A skipped visit uses the base roster. One benefit per visit, expiring after the next mission. Expose the exact effect before selection. Replace the current flat supply award for these choices.

**The callback.** Drop the mill counterweight on the shift shelter in I5 and its bunks stay empty. When Venn is trapped over the magazine in I8, Tack asks, “Same shot as the mill, Marshal?” Spare the shelter and its surviving Spiders can shut the spotters down for you. The cab rescue remains possible in either case.

**Replay.** Keep an immutable first victory and a separate replay result. Replaying I8 can start an alternate I9 from that fork without erasing the original. Do not carry prestige, army losses or economic debt into unrelated routes. No optional result locks a plan or a Legend.

---

<a id="p41"></a>

## 41 · The last order decides the ending

The Singularity Core is the device the player already knows. The original at Pentad is one physical object in each version of day twelve. Five tactical maps show different approaches to its chamber. There is no cross-faction relay, shared docking errand or passenger ballot.

### The fight for custody

Adapt skirmish custody to this single authored Core. A normal bearer moves at 65% of ordinary speed, loses stealth and cannot board a transport. A dead carrier drops it. A hostile recovery crew has the same restrictions. Keep carrier eligibility and vault theft rules. The device’s public signal never reveals the surrounding army.

A captured control room lets a commander use the Core in place. In a mobile attack any eligible ground unit can take it to a valid field socket instead. Only the player who has secured the Core can issue the decisive order. Keep ordinary bonuses, duplication, replenishment, Ascendance, and spending the story Core on Legends or command units disabled.

| Route | Keep control | Destroy part of your prize |
|---|---|---|
| I9 | Return the load through the flagship into the fleet. | Route the load into the arsenal above the nest. |
| G9 | Preserve the receiver and crush Ironbloom’s army. | Sever the receiver. The archive slab takes the load. |
| C9 | Trade the falling carrier’s weight for a brood in orbit. | Rupture the planet’s buried network. |
| A9 | Spend Triad to land the flagship. | Cut the flagship loose to save the transports. |
| R9 | Dump the load into the mine and tow the emptied hull. | Spread the hull across both banks as a bridge. |

**No accidental ending.** Show both plans and the cost in the briefing. A targeted order arms a plan. Give players a chance to cancel before the irreversible physical event. An early destroyed target opens its wreck interaction. An unpowered socket pauses transfer. Resolve the result once, save it, then play the film. A skipped film cannot erase a win.

---

<a id="p42"></a>

## 42 · Fight an army with a plan

In a large battle, the enemy should be capable of winning while the player is looking away. In a small raid, the player should be able to count every gun. Use both scales deliberately.

### What runs behind the front

**Local forces** use patrol, guard, intercept, withdraw and regroup orders. A crew guards a named target. When it falls, survivors can retreat to a real defense, salvage the wreck or attempt one counterattack. They do not stand on the corpse waiting for a trigger.

**Field bases** pay for reinforcements from deposits, scrap, shipments and captured works. The scenario defines a short list of purchases and a priority target. Use ordinary production queues, costs, travel and line of sight. Reinforcements from off-map have a finite manifest, a public arrival lane and a way to interrupt them. A cleared base stays cleared.

**Three-way fights** assign each rival its own resources, allegiance and objective. In R5, Glassbone wants the rolling factory immobilized. Chitin wants an active heat source linked to a living vein. A raider pulling Glassbone into that path can change the fight without an alliance command.

### One concrete targeting rule

At a fork, the R5 pack considers connected, discovered heat sources. A working Garage emits three heat marks, a loaded generator two, an idle machine one and a folded building none. Prefer the hottest reachable source, then the shorter route, then a stable object ID. The pack commits until the next fork, a blocked lane or its target’s destruction. This is a proposed local rule, visible on inspected equipment.

**If the player does nothing** the prism force seals the east works and the pack eventually reaches the starting district. **If the player scouts** the pack can be diverted. **If the player kills the pack early** the scenario accepts the cleared road. A surviving enemy may complete a subgoal for the player, but the player must still secure the military prize.

**C9 exception.** Give all four rivals a force in play. Start with two producing bases and two finite raiding columns fighting each other. Keep all four hostile. A defeated faction stays defeated. No opening dogpile and no prearranged survivor.

---

<a id="p43"></a>

## 43 · Readable chaos

The player should have time to recognize a mistake, change an order and watch the correction matter. A warning that arrives after the last possible response is decoration.

### Pressure, release, counterattack

In I6, the Titan’s escort threatens the scale. The first loader falls. As the brood reroutes, the riverbank opens for your attack. Between peaks, the enemy physically regroups and the next attack source is exposed. Let the player repair, salvage or press the advantage. No invulnerability during a regroup.

| Setting | What changes | What never changes |
|---|---|---|
| Gentle | Separate enemy commitments. A reserve specialist and a wider warning window cover one error. | The enemy still attacks and the victory requires the same military result. |
| Standard | A committed force and one credible counter. Mid-route attacks can overlap after each has been taught. | Visible origins, ordinary costs and the same armor and terrain rules. |
| Hard | Scout flanks, retake valuable works, screen artillery and contest the fallback resource. | No hidden vision, surprise rear spawn, arbitrary health inflation or narrower input timing. |

### Orders at command height

**Objective**  Destroy the targeting crawlers · 1/2<br>
**Danger**  Shift bunker under lock<br>
**Opportunity**  East armor exposed

Pair the lock with brackets, a widening beam, a caption and a distinct low mechanical impact. Match warning lead to the slowest intended counter’s travel and order delay. A player who cannot hear or distinguish colors must still read where the blow will fall. Optional radio never covers loss conditions. Critical information remains in the field log.

**Retry.** Pause hostile clocks for locked cutaways. Resume with the same selection and camera. On defeat show the actual cause and progress, such as “Last crawler survived at 12% hull.” Offer retry at the last viable checkpoint and a fresh start. Skip watched setup automatically on retry. Never put a checkpoint after a fatal order the player can no longer interrupt.

---

<a id="p44"></a>

## 44 · What the camera is for

Keep the scale of the in-engine films. Every major scene should do at least one job the battlefield can cash in. Identify an enemy, demonstrate a threat, expose a lie or show precisely what a victory cost. The machine characters can be funny. The war has to hurt.

### After the rail battle · Public transmission

Rain in a ditch. A recording carriage on its side, or the empty section of track where it escaped. The camera is fixed to a crossing light. Venn holds a speaker to the microphone. The Tactician’s voice certifies an empty district. He keeps the tape running.

> **VENN**  Listen to what happens when the train goes past.<br>
> **PELL**  That clicking?<br>
> **VENN**  Twenty-six time clocks. That’s the morning shift punching in.

On the Ironbloom route, Venn plays the isolated sound over a captured gun. On the Glassbone route, Pell recognizes which copy of the voice was used. On the other routes, the broadcast cuts out at the click. The next briefing supplies that side’s target.

### Before the counteroffensive · Recovered picture

A Directorate pilot tries to land in an empty square. The ground crew waves him in. As the camera closes, every arm is moving in perfect unison. A single shape under the paving stones raises them all.

> **PILOT**  Ground, I’ve lost sight of the marshaller.<br>
> **TIK, USING THE PILOT’S VOICE**  You’re right on top of me.

Cut to the approaching front. In the Chitin version, pull down through the street. Give the player the pack that raised the arms. At the end of the C8 trap, a surface radio asks how many made it out. Tik answers in the foreman’s voice, “Send another lift.” No radio gag becomes a compulsory cutaway in a live firefight.

---

<a id="p45"></a>

## 45 · The morning shift

**Ironbloom Syndicate · Field radio and aftermath**

### [I1 · Punch In](#p11)

**Tack** “I can get her out, Marshal. I need the jack off that thing you just killed.”

May’s cab is empty. A drag mark runs out through the gate toward Number Two Works.

### [I2 · Hot Metal](#p11)

**May** “They gave me new wheels. I bit the man that put ’em on.”

May limps home on a Rustborn axle. Her tow docket lists three loaded casting dies bound for Acid Bridgehead.

### [I3 · Paid in Full](#p11)

**Forty-Seven** “Stop firing. Read me the numbers off those bodies.”

The stolen hulls are full of union dead. One still has the rail ticket of the clerk who cleared the strike.

### [I4 · The Black Car](#p12)

**Venn** “That’s my clock. Makes a double punch on the six. We’ve been after a new one for years.”

Under the forged voice, twenty-six clocks put workers inside a mill Aurelia now holds at gunpoint.

### [I5 · Four Bridges](#p12)

**Venn** “It’s a shift shelter, Marshal. I know whose shift. Drop the deck.”

A captured range card shows the next landing going through the same foundations. Its figures come from North Scale.

### [I6 · The Weight of a Ship](#p12)

**Tack** “The loader’s empty. What’s making it that heavy is underneath it.”

The Titan cracks the survey plate. Through the split, Tack sees a second tunnel heading straight back to Triad.

### [I7 · Second Shift](#p13)

**Forty-Seven** “Venn, you said the fleet. Why are your guns turning this way?”

Glassbone airs Venn’s order with a new target. The first salvo hits the empty dormitory beside May’s shop.

### [I8 · Friendly Fire](#p13)

**Tack** “Same shot as the mill, Marshal?”

Only if the shelter fell. Otherwise the saved crew cuts the spotters’ power and calls from beneath Venn’s cab.

### [I9 · Return Fire](#p13)

**May** “You take the shot. I’ll be here when you need a door again.”

The west gate folds around Forty-Seven. A new uniform comes off the line, or Tack walks an empty floor.

---

<a id="p46"></a>

## 46 · The voice in the drawer

**Glassbone Collective · Field radio and aftermath**

### [G1 · I Heard You Die](#p15)

**Prism Tactician** “I have six thousand witnesses. Every one of them is me. Every one says I did it.”

The battery is tracking a copy on the hospital circuit. Something is chewing through that circuit from below.

### [G2 · Night Surgery](#p15)

**Pell** “My father’s on that shelf. He gets cold when you turn it off.”

A surviving memory names the collector who stole the voice racks. Tonight he is selling them by the kilo.

### [G3 · The Highest Bidder](#p15)

**Auctioneer** “Lot twelve can surrender in your name in fourteen districts. Thirteen. We’ve lost the west.”

A recovered rack plays the clearance under the squeal of a train. The black car still circles the ring.

### [G4 · Two Trains Leave](#p16)

**Pell** “Hear the wheel skip? Play it again. A wheel can’t skip the same way twice.”

Someone looped clean track under the order. The splice carries a registration stamp from the Directorate’s duplication works.

### [G5 · The Wrong Voice](#p16)

**The Index** “You signed the release when we put your mother back together. Read it.”

The master names the hospital as the original target. Out in the harbor, a Directorate buoy starts repeating its address.

### [G6 · A Street Under Water](#p16)

**Pell** “Something enormous just went past the ward window. We’re on the eighth floor.”

The last buoy carries the Index’s clearance key. Pell can open every channel on the rail transmitter.

### [G7 · Open Channel](#p17)

**Prism Tactician** “Give me an open channel. Leave the guns in the background.”

The broadcast changes where Ironbloom will fire. A reply in your childhood voice comes from the archive under the baths.

### [G8 · The Last Witness](#p17)

**Pell** “I found you. You were filed under equipment.”

The archive lists living districts as empty ground. Only the old quarry receiver can still remove them.

### [G9 · Dead Air](#p17)

**The Index** “Before you cut us off, there’s a man here who wants to speak to his son.”

Pell reaches for the speaker. The next sound is a division going under, or a room full of dead air.

---

<a id="p47"></a>

## 47 · The calls from underground

**Chitin Covenant · Field radio and aftermath**

### [C1 · The Drill Came Back](#p19)

**Foreman, last live call** “All crews, return to the lift. Leave the drill running. I can hear somebody in there.”

When the cage opens, the foreman is inside. His voice is still calling from the bottom of the shaft.

### [C2 · Live Bait](#p19)

**Tik** “When I make the sound of thirst, they bring the water to me.”

The brood pulls the pump apart. The bore shivers with the greater suction of the fleet’s brake reservoirs.

### [C3 · Cut the Brake Lines](#p19)

**Directorate pilot** “Control, that red line you said was a crack just took a corner.”

A broken reservoir blows the salt off a buried air intake. Cold air carries six thousand versions of one voice.

### [C4 · Ventilation](#p20)

**Long Mother** “They keep their dead in the wind. Bite where it comes out.”

The western ducts fill with eggs. A siege walker crosses the garden above, pressing a precise shape into each shell.

### [C5 · Eat the Armor](#p20)

**Tik** “It has a second skin that stops the sky. I want that one.”

The first molt survives a direct hit. Long Mother turns the newborns toward the river and its two green belts.

### [C6 · High Water](#p20)

**Ironbloom spotter** “Stop ranging on the big one. The bridge is alive.”

North Scale comes apart. From inside the foundation the brood can taste two pumps moving in opposite directions.

### [C7 · Two Stomachs](#p21)

**Long Mother** “I have lost the taste of my left hand. Grow me another in the pipe.”

The pumps go quiet. Two sets of drill teeth answer from opposite sides of the caldera.

### [C8 · The Deep Entrance](#p21)

**Tik, as the foreman** “Send another lift.”

The last bore opens the underside of Pentad. Four armies are fighting overhead. Tik can feel the ship through all of them.

### [C9 · Open the Sky](#p21)

**Long Mother** “Little hunter. Tell me how far up the warmth goes.”

A leg hooks the lip of the loading seal, or four cities split along the old feeding lines.

---

<a id="p48"></a>

## 48 · The passengers can hear you

**Aurelia Directorate · Field radio and aftermath**

### [A1 · A Perfect Landing](#p23)

**June** “First company ashore. I have somebody else’s casualty roll printing on my bridge.”

June signs the landing sheet. Her copy lists every worker who was in the way. The fleet copy has one line missing.

### [A2 · Brownout](#p23)

**Orris** “Turn off the pools, Lieutenant. We’ve been piping that sound into the nurseries for thirty years.”

The lights come up over empty tiles. The last reserve goes to the basin crews on the brake line.

### [A3 · Scorched Earth](#p23)

**June** “I watched one of them crawl up out of the burn. It was carrying the others.”

A track of green reaches the landing strut. The only workshop that can cut the foot free is moving out to sea.

### [A4 · Prize Law](#p24)

**Auditor** “We have possession of the engine room. The rest of the factory is making a break for it.”

A Rustborn lathe cuts away the infested shoe. Under it is a firing mark from the guns on the ringline.

### [A5 · Rolling Blackout](#p24)

**Orris** “One car may pass without power. I’ll make the arrangements with the passengers.”

The cannon clears the rail. A shot from beyond the horizon takes the next car apart. June follows the plume to Terrace Mesa.

### [A6 · Catch and Release](#p24)

**Flight control** “Catch confirmed. Incoming. They’re aiming at the place we put our hands.”

The last battery goes dark. Orbital cameras show two armies closing on the unfinished Spire at Helios.

### [A7 · Hostile Takeover](#p25)

**June** “That ship you just cleared a lane for has one seat.”

Orris transfers his flag. The empty fleet office is still transmitting an order over two stolen channels.

### [A8 · Bailout](#p25)

**June** “There’s my name. There’s my seal. Somebody’s put a whole city in the margin.”

The original lists occupied beds. The order in force clears all of them. June puts the flagship’s own couplers on the targeting board.

### [A9 · Final Approach](#p25)

**Orris** “Director, the people on this bridge can hear you selecting targets.”

A young machine steps into black water beneath the banner, or the first rescue crew climbs onto a slab of gold.

---

<a id="p49"></a>

## 49 · The road toll

**Rustborn Nomads · Field radio and aftermath**

### [R1 · Finders Keepers](#p27)

**Coil** “Never buy a gun that big. Let the owner bring it round and show you how it works.”

The gun’s sight holds a copy of Coil’s missing survey. The fee went to a Glassbone salvage account.

### [R2 · Double or Nothing](#p27)

**Sunday** “That was a school bus. I still have the little bowls.”

Three stolen casting dies turn up on the ledger. Coil signs for them on a line marked next of kin.

### [R3 · Repossession](#p27)

**Coil** “She’s steering a little left. Somebody fire the right gun.”

The factory rolls out under its own power. An Aurelia cutter pulls alongside and claims it under the landing contract.

### [R4 · Cut Me Loose](#p28)

**Sunday** “You can have the stove when I’m finished with breakfast. Stand back.”

The last boarding hook comes loose. A hot chain trailing behind the convoy pulls something living out of the sand.

### [R5 · Steal the Factory](#p28)

**Coil** “Customer at the back door, Sunday. What’s the biggest thing we can afford to leave on?”

The clamp works burn. A launch flares over Terrace Mesa. Coil sketches a hundred axles under it on the windscreen.

### [R6 · Shoot the Catch](#p28)

**Thunderhead crew** “Got the catcher. Now who caught the rest of the bloody rocket?”

A stolen cradle sticks out over both lanes. Two armies come for it at the estuary. Neither will let the other tow.

### [R7 · Five Bridges Too Many](#p29)

**Sunday** “That old road on your survey. Where’d you say we were living when you sold it?”

A camp stove hangs in a tree above the water. Coil stops talking. The remaining road ends at a locked mine door.

### [R8 · Build a Monster](#p29)

**Coil** “Sunday, I can get another axle. I can’t get another you.”

The ram punches through. Sunday comes out on foot carrying one hot pan. The ship is low enough to hook.

### [R9 · Grand Theft Orbit](#p29)

**Sunday** “I’ve got the first truck across. Am I charging the one behind it?”

Coil hangs a chain across the road, or rides the captain’s chair down a bridge wide enough for everybody.

---

<a id="p50"></a>

## 50 · Make the attack audible

The most frightening sound in the campaign is a factory that stops mid-stroke. Reserve the full score for the player’s counterattack. A low buckle through the hull means incoming load. Scraping that moves up through the stereo field means an emerging breach. Neither sound should double as a victory cue.

| Command | Original score brief | Field and voice direction |
|---|---|---|
| Ironbloom | Uneven stamping press, low brass and tightly played distorted bass. The press drops out when a bed dies. | Steel sliding under load. Tack is busy fixing something even as he talks. Venn uses names when angry. |
| Glassbone | Clipped chords, glass percussion and a bass figure split between channels. Lose one layer when the grid goes dark. | Optical shutters. Pell can joke about his own death. Give a copied voice a dry double onset and a visible source tag. |
| Chitin | Bowed metal, breath through segmented tubing and a heavy irregular floor pulse. Let the surface theme leak in as broken texture. | Bolts lifting in sequence. Long Mother speaks as one voice. Tik gets unnervingly good at pronunciation. |
| Aurelia | Spare martial strings and a polished ceremonial brass line, interrupted by failing power. | Vacuum seals and shield strain. Orris is courteous. June catches her breath before saying a casualty count. |
| Rustborn | Detuned guitar, axle squeaks, loose drums and hand-played bass. Start the full groove when a stolen weapon turns. | Cable tension rises before failure. Coil quotes prices in a firefight. Sunday speaks like someone balancing the books. |

**Event mix.** Priority runs from lethal warnings to orders, sighted enemy calls, drama, then banter. Cancel stale lines, duck music under essential speech and restore it on release. Switch on observed events. A hidden army cannot change the music. Use an immediate impact for a collapse and a musical transition for regrouping.

**Production brief.** Use Suno for original instrumental options and ElevenLabs for cleared voices and effects. Audition against real weapons, retain take IDs and approved transcripts, and record variants only for outcomes reachable in play. Keep text and visual equivalents in every language. Record final takes after the objectives survive playtesting. Ship the approved files for offline use.

---

<a id="p51"></a>

## 51 · Twenty ideas, filtered for RTS

The supplied guide, *@gognaa, Game Mechanics That Make Games Fun*, gives each idea a page. I would use its emphasis on visible stakes and fast recovery, adapting the examples to commanding an army. Page numbers below refer to that PDF.

| Page | Design idea | Decision for Dead Weight |
|---|---|---|
| 01 | Risk and reward | Save the press in I1 for a hull. A collapsed hopper still wins the fight. |
| 02 | Press your luck | R2 can bank a single haul or expose a loaded rig to a second field. |
| 03 | Combo meter | Skip the streak HUD. Consecutive tows build a visible load on the truck. |
| 04 | Perfect timing | Read the rail battery’s reload in G4. No precision click required. |
| 05 | Pick one of three | Use two named preparations and a skip at home. No random upgrades. |
| 06 | Synergy | A decoy train, an exhausted battery and a stolen switch open the track. |
| 07 | Hard counters | Rush artillery inside its arc or kill its spotters. Both answers work. |
| 08 | One resource, two uses | Chitin spends Alloy on mending bodies or funding armored replacements. |
| 09 | Telegraphed danger | The bunker strike shows a beam, a target strip and a vulnerable dish. |
| 10 | Power spike | Turn a working enemy gun against its owner before it can be recaptured. |
| 11 | Comeback | A dead locomotive leaves an intact black car and an alternate tow. |
| 12 | Closing space | R5’s growing vein threatens the hot route and leaves the cold one open. |
| 13 | So close | Show the actual surviving hull or lost loads at defeat. No invented score. |
| 14 | Instant retry | Restore the last viable tactical choice and skip the watched setup. |
| 15 | Surprise reward | A captured garage can house a rare spare. Keep essential drops fixed. |
| 16 | Race your ghost | Keep personal battle records in debrief. A ghost army obscures targets. |
| 17 | Hidden shortcut | Steam clears past I5’s stair whenever the bridge rises, exposing a flank. |
| 18 | Tension and release | A broken line buys a real refit window while defenders regroup. |
| 19 | Tools open the world | G1 frames the sealed baths beyond the guns. In G8 Pell can recall a force across them. |
| 20 | Systems collide | R5 lets heat, crystal, mobile production and hostile AI choose a front. |

**Editorial choice.** Keep the surprise of an unexpected tactic. Leave random power rewards, reflex tests and score chasing outside the primary campaign.

---

<a id="p52"></a>

## 52 · What to borrow from classic RTS

Six design decisions came out of interviews, talks and postmortems spanning three generations of strategy games.

### Turn a raid into a production battle

Westwood describes mixing fixed-force and production missions, switching between them within a scenario and letting optional raids change the main fight. G4 can turn a rail deception into a captured-gun battle. A4 makes an enemy workshop the means to field the force that sinks its former owners. [Rade Stojsavljevic, Tiberian Sun postmortem, mission design and scripting](https://www.gamedeveloper.com/design/postmortem-westwood-studios-command-and-conquer-tiberian-sun).

### Let a place carry the story

The Company of Heroes designers connect battlefield layout, custom enemy behavior, cinematics and immersion. In Slag Delta the terrain shows what a loader does. The same moving strip of green becomes a target from one side and a lifeline from the other. [Erin Daly and Josh Mosqueira, Single Player RTS Design for Company of Heroes, GDC](https://media.gdcvault.com/gdc07/slides/S4607i1.pdf#page=13).

### Reuse rules while varying the problem

Dustin Browder discusses producing distinct missions by recombining familiar tactical patterns. The same exposed power line means a feint in G5, a choice over shield coverage in A5 and a path for a pack in R5. [Game Informer interview with StarCraft II’s lead designer](https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii).

### Let defense earn an attack

Blizzard’s designers describe how the daylight attack and night defense cycle in Outbreak made both parts of the battle matter. Here the player creates a window by killing a battery or severing a feed. Time alone does not reverse the battle. [Blizzard, Custom Maps and Editor Panel](https://news.blizzard.com/en-us/article/994844/starcraft-ii-custom-maps-and-editor-panel).

### Leave room for an army

Forgotten Empires describes a return to open maps and large-scale strategy. I2 tests that promise. A direct assault that beats the blockade must count, even if it skips the intended production lesson. [Forgotten Empires, Campaign Design interview](https://www.forgottenempires.net/aoe2-campaign-design).

### Score the order

Frank Klepacki describes triggering game music from events and choosing immediate or gradual transitions. Score a stolen gun’s first volley, with a quieter layer while the player weighs the risk. [CNCNZ, Frank Klepacki interview](https://cncnz.com/features/other-specials/cncnz-com-20th-anniversary-frank-klepacki-interview/).

---

<a id="p53"></a>

## 53 · Make the live battle authoritative

The catalog, mission scripts, live simulation and rehearsal reports describe different aspects of a battle. Change them together. A script that quietly sets a completed flag can prove a branch is wired, but cannot prove a train can be intercepted under fire.

### Define one operation contract

Each operation declares a stable ID and revision, objective entities, starting forces and production policy, sides and supply sources, visible tells, state transitions, victory and loss predicates, a recoverable checkpoint, consequences and localized cue IDs. Bind sites to authored cells, then validate walkable footprints, cover, sight and route length on every seed.

**Example · I1.** The result requires two confirmed crawler deaths and a surviving bunker. A missing spawn fails validation. On the same tick, bunker destruction defeats a last-shot kill. If both crawlers die while the bunker survives, victory takes priority over losing the last tank. Otherwise fail only if no usable firing solution remains. Resolve once after damage and ownership changes.

### Replace the one-rival assumption

Pass explicit faction slots from the campaign session through match creation. Give each rival a distinct team, allegiance, map spawn and fog. Separate reinforcement lanes from the number of teams. Extend encounter helpers, target checks, restore and snapshot mapping beyond teams 0 and 1. C9 needs five valid spawn seats. Use ordinary skirmish systems for spending and orders where appropriate. Keep victory under mission control. A7 must let the completed Spire fire without triggering Wonder victory.

**Simulation ownership.** Move new site, economy and enemy behavior into the campaign runtime and `src/game/sim/operations/`. Replace I1’s dedicated bus step and the generic relay overrides. Keep public facades thin. Route gameplay through simulation commands. Camera, sound and the HUD consume permitted observations only.

**Determinism.** Persist objective IDs, active threats, paid queues, route cuts, discovery, committed result and pending consequences. Use stable IDs and simulation ticks. Test serialize/restore and packed/applied net snapshots for new state. Wire any new order through the command handler, network codec, guest allowlist and sanitization. Keep the campaign single-player and preserve skirmish behavior.

---

<a id="p54"></a>

## 54 · Protect the player’s record

The player should be able to return after the rewrite with their unlocked commands, Legends, mementos and past results intact. A different story needs a different record.

### Separate campaign history from current progress

**Version the campaign.** Keep a read-only copy of the old record and its last viable save. Give the new story a distinct campaign revision and track completion by revision, faction and operation. Preserve the highest chapter already accessible for each command. Offer the new beginning prominently. An old chapter unlock does not claim a new victory.

**Never restore mismatched objectives.** An old mission checkpoint cannot safely resume against new actors. Preserve it in the old record, explain the change on the desk and offer a clean opening of that chapter. Supply the standard no-bonus start and a short spoiler-safe recap for a direct jump. No resetting the whole profile. Test interrupted writes and rollback before making the new revision active.

**Reward actual victory.** Existing Legends remain owned. Either new outcome earns the same Legend entitlement, one cosmetic memento and access to The Fifth Claim. The optional rotating five-army skirmish stays outside story continuity. Completing every route adds perspectives to the archive. Each ending stands on its own.

### Replace the old story across every surface

Retire the **Bell** nickname, foundry stamp, missing-note mystery, friendly relay and shared passenger vote. Use **Singularity Core** in objectives, subtitles, recordings, item inspection, map names, art, end cards, archive, help, menu descriptions and translations. The term **Core** is short speech after identification. Sacred Resonators remain separate objects.

Audit residual cue IDs, old audio, picture cuts, three-note sequences, shared loading copy, localized transcripts and thumbnails by purpose. Replace the old narrative cue controller. Ordinary environmental sounds and unrelated words such as “bellows” do not justify a blanket text replacement. Keep archival source material outside the active route.

---

<a id="p55"></a>

## 55 · What earns the rewrite

Build the smallest group of battles that can prove the campaign will be worth playing. A passing script is a starting point. The decision to expand should come from what people actually do with their armies.

### Trials in order of design risk

**Opening · I1 and I2.** Watch first-time players in a normal session with and without sound. Can they make a useful first attack, recognize the second shot and explain why the next factory has a spare hull? Compare a saved press, a collapsed hopper, a direct garage rush and a prolonged defense.

**Deception · G4 and I4.** Record the first shot, what the observer saw and which engine had the real load. A player must be able to beat the battery using either information or force. If the enemy simply knows which train carries the record, reject the encounter.

**Opposite banks · I6 and C6.** Verify loader destruction, capture, reversal, recon loss, a dead Titan and an early kill. Ask players who changed sides to predict a tactic from their prior experience. Give credit for any legitimate counter the scenario did not anticipate.

**Chaos · R5 and A9.** Verify genuine rival-on-rival damage, a recovered factory, both final commands, loss of the Legend, a cut power line and a contested socket. Stress C9 with all five armies before approving the remaining finales.

### Proposed acceptance targets

- Across each route, all four rivals can be identified in combat. Every mission ends on an observable military result. No unopposed arrival, construction checklist or passive wait can win.
- Demonstrate two materially different successful approaches per mission on Standard, plus a win with all optional rewards skipped. Complete each on Gentle and Hard. Test the most damaging recoverable loss and the first unavoidable defeat.
- In blind tests, target at least four in five players identifying the intended threat and a plausible counter after an opening battle. Ask what they would try on replay. If the answer is only “more units,” change the terrain or enemy behavior.
- For each irreversible event, restore before and after it. Compare an uninterrupted run against load, retry, silent play and skipped scenes. Check for leaked vision, missing voices, broken subtitles, path deadlocks, duplicated rewards and unwinnable saves.

---

<a id="p56"></a>

## 56 · Where the design meets the game

**Baseline.** MALFUTURE, branch `ccheney/enable-campaign`, commit `f2688c76`. The campaign and systems described as current were inspected there. All new missions, pacing rules, dialogue, routes and results are design proposals. The atlas diagrams proposed decisions. These fights have yet to be built or playtested.

### How to reproduce the audit

Read all five command catalogs through `getAllCampaignMissions()`. Compare each command to `campaignRival(mission.id)`. Count objective kinds only when priority is primary. For the proposed count, each mission has one production type and a list of hostile factions. A battle with two rivals counts once in each of their columns. No inferred playtime or internal telemetry is used.

| Area | Repository references |
|---|---|
| Setting and campaign | `docs/campaign/vesper.md` · `progression.md` · `legends.md` · `mission-design.md` · `integration-review.md` |
| Catalog and rivals | `src/game/campaign/commands/` · `runtime/opposition.ts` · `runtime/fieldRules.ts` · `ending.ts` · `content/missionKit.ts` |
| Launch and live rules | `src/ui/campaignSession.ts` · `src/app/mount.ts` · `src/game/sim/campaignMissionRuntime.ts` · `operations/quarry.ts` · `operations/encounter.ts` |
| Terrain and faction rules | `src/game/crystalSim.ts` · `data/factions.json` · `sim/factionMechanics.ts` · `sim/combatDamage.ts` · `sim/repairCost.ts` |
| Economy and device | `src/game/data/buildings.json` · `units.json` · `src/game/relicSystem.ts` · `campaign/coreRelay/coreRelaySystem.ts` · `sim/commandCore.ts` |
| Continuity and voice | `src/game/campaign/checkpoints.ts` · `profileMigrations.ts` · `broadcasts/` · `narrative/` · `src/engine/campaign/storyBells.ts` · `src/i18n/` |

**Release check.** Extend the existing campaign, map, objective, observer, save, net, localization and browser suites. Exercise the live desk through combat and both endings. Run `bun run verify:all`. Inspect web and offline desktop builds separately.

**Visual sources.** Existing MALFUTURE gallery and campaign art bible, horizon studies and project typefaces. The tactical sketches use proposed objectives on the existing survey grids. They are schematic, with no claim of validated pathfinding.
