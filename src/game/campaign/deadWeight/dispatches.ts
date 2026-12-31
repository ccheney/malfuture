// Mission orders and tactical options. The battle scripts determine which plan succeeds.
export const commands = {
  ironbloom: {
    name: 'Ironbloom Syndicate',
    title: 'Strike Pay',
    role: 'Garrison commander',
  },
  glassbone: {
    name: 'Glassbone Collective',
    title: 'The Voice on the Order',
    role: 'District commander',
  },
  chitin: {
    name: 'Chitin Covenant',
    title: 'Everything Above Us',
    role: 'Brood commander',
  },
  aurelia: {
    name: 'Aurelia Directorate',
    title: 'The Price of Water',
    role: 'Landing commander',
  },
  rustborn: {
    name: 'Rustborn Nomads',
    title: 'Salvage Rights',
    role: 'Convoy commander',
  },
} as const;

export const chapters = [
  {
    id: 'ironbloom-01',
    code: 'I1',
    commandId: 'ironbloom',
    index: 1,
    title: 'Punch In',
    location: 'Triad Foundry',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Counterattack',
    objective: 'Destroy both targeting crawlers before Aurelia lands a second ship.',
    situation:
      'A tank in the beam will slow them down long enough to get a shot off. Once you knock out either crawler, two rocket teams can move in at C4.',
    plans: {
      A: 'Drop the hopper on the escorts to block their fire, even if it means burying the die press.',
      B: 'Draw the escorts around the boiler so the press can turn out an extra tank for the next battle.',
    },
    stakes: 'You’ll need at least one gun in action until both crawlers are down, and the bunker has to hold.',
    sectors: [
      {
        cell: 'B1',
        label: 'Gate 47',
      },
      {
        cell: 'C3',
        label: 'Hopper',
      },
      {
        cell: 'E2',
        label: 'Crawler',
      },
      {
        cell: 'D4',
        label: 'Pit',
      },
    ],
  },
  {
    id: 'ironbloom-02',
    code: 'I2',
    commandId: 'ironbloom',
    index: 2,
    title: 'Hot Metal',
    location: 'Number Two Works',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Breakout',
    objective: 'Keep at least one casting bed running while you destroy the Rustborn garage and both road guns.',
    situation:
      'Every hull they haul back to the garage ends up in the blockade. Watch the power plant after the first pour, because that’s where the next rig will strike.',
    plans: {
      A: 'Concentrate your guns behind one bed and break out with the first tank, or hit the garage before the first pour.',
      B: 'Reopen both spans to double production if you can spare the guns to cover two roads.',
    },
    stakes:
      'You can get a stolen hull back by shooting the rig that’s towing it, but there’s no replacing a lost casting bed.',
    sectors: [
      {
        cell: 'C4',
        label: 'Yard',
      },
      {
        cell: 'B3',
        label: 'West bed',
      },
      {
        cell: 'D3',
        label: 'East bed',
      },
      {
        cell: 'C1',
        label: 'Blockade',
      },
    ],
  },
  {
    id: 'ironbloom-03',
    code: 'I3',
    commandId: 'ironbloom',
    index: 3,
    title: 'Paid in Full',
    location: 'Acid Bridgehead',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Interdiction',
    objective: 'Destroy the shears before the Rustborn melt down the last of our three dies.',
    situation:
      'That big magnet can drag a live tank into the shears as easily as a wreck. Watch your rear whenever a tow rig hooks up, because a gun truck will try to get behind you.',
    plans: {
      A: 'Cut the cart bridge to split the convoy at the cost of your shortest route across.',
      B: 'Send heavy armor straight across the bridge while your scouts go after the magnet.',
    },
    stakes: 'Even on the hook, a die can still be saved until it goes through the shears.',
    sectors: [
      {
        cell: 'B1',
        label: 'Yard',
      },
      {
        cell: 'B3',
        label: 'Cart bridge',
      },
      {
        cell: 'C3',
        label: 'Magnet',
      },
      {
        cell: 'B5',
        label: 'Shears',
      },
    ],
  },
  {
    id: 'ironbloom-04',
    code: 'I4',
    commandId: 'ironbloom',
    index: 4,
    title: 'The Black Car',
    location: 'Maglev Ringline',
    enemies: ['glassbone'],
    mode: 'Turnaround',
    battle: 'Armored train',
    objective: 'Silence the train’s gun and recover the firing record from the black car.',
    situation:
      'Look for the rail that bends under the weight of the loaded car. As soon as you knock out the gun, Glassbone will send Gyro-Nodes to erase the record.',
    plans: {
      A: 'Trap the train on the spur and take the car intact for a clean copy and a working gun.',
      B: 'Blow the viaduct and hold off the erasure crew while a field reader copies the record from the wreck.',
    },
    stakes:
      'You can weather another barrage if the train gets past you, but once the crew wipes the record, it’s gone.',
    sectors: [
      {
        cell: 'C5',
        label: 'Works',
      },
      {
        cell: 'A2',
        label: 'Viaduct',
      },
      {
        cell: 'B3',
        label: 'Reader',
      },
      {
        cell: 'E5',
        label: 'Spur',
      },
    ],
  },
  {
    id: 'ironbloom-05',
    code: 'I5',
    commandId: 'ironbloom',
    index: 5,
    title: 'Four Bridges',
    location: 'Iron Bastion',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Siege',
    objective: 'Take the mill guns and turn them on Aurelia’s beachhead.',
    situation:
      'The bridge swings up under the weight of a tank, so send hover units across the pool if you need cover on the far bank.',
    plans: {
      A: 'Take the powerhouse by the stairs so May’s crew can cut power to a spotter in mission 8.',
      B: 'Blow the counterweight to make a permanent tank crossing, crushing the shelter underneath.',
    },
    stakes: 'If the mill goes down, you can rebuild the battery on the roof as long as its foundation holds.',
    sectors: [
      {
        cell: 'A3',
        label: 'Yard',
      },
      {
        cell: 'D1',
        label: 'Powerhouse',
      },
      {
        cell: 'D3',
        label: 'Mill',
      },
      {
        cell: 'E5',
        label: 'Beachhead',
      },
    ],
  },
  {
    id: 'ironbloom-06',
    code: 'I6',
    commandId: 'ironbloom',
    index: 6,
    title: 'The Weight of a Ship',
    location: 'Slag Delta',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Counterbattery',
    objective: 'Hold North Scale while you cut off both loaders and kill the Hive-Titan.',
    situation:
      'Each belt feeds Viridian to one side of the swarm, healing everything it reaches. When the first wave pulls back, look behind your guns for fresh burrows.',
    plans: {
      A: 'Fire on the loaders from both survey terraces so their wrecks choke off the supply of crystal.',
      B: 'Use a Spider to seize a loader and run its belt backward, tearing out the roots that block a firing lane in mission 7.',
    },
    stakes: 'If you lose the guns, move armor onto the scale before the brood takes it.',
    sectors: [
      {
        cell: 'C2',
        label: 'North Scale',
      },
      {
        cell: 'B3',
        label: 'Loader',
      },
      {
        cell: 'D3',
        label: 'Loader',
      },
      {
        cell: 'C4',
        label: 'Spillway',
      },
    ],
  },
  {
    id: 'ironbloom-07',
    code: 'I7',
    commandId: 'ironbloom',
    index: 7,
    title: 'Second Shift',
    location: 'Triad Foundry',
    enemies: ['aurelia', 'chitin'],
    mode: 'Build',
    battle: 'Air war',
    objective: 'Keep at least one kiln running until you bring down Aurelia’s command barge.',
    situation:
      'The brood will tear into whoever holds the casting floor. Let Aurelia’s infantry get there first and you’ll have a clear shot at the barge.',
    plans: {
      A: 'Keep your fighters over the kilns and burn the exits once the brood cuts off the landing party.',
      B: 'Send a column to take the heliport so your interceptors can get behind the barge before it turns.',
    },
    stakes: 'As long as we hold one kiln, we can keep the foundry out of Chitin’s hands.',
    sectors: [
      {
        cell: 'C5',
        label: 'Citadel',
      },
      {
        cell: 'D4',
        label: 'Kiln',
      },
      {
        cell: 'E3',
        label: 'Heliport',
      },
      {
        cell: 'A1',
        label: 'Gate 47',
      },
    ],
  },
  {
    id: 'ironbloom-08',
    code: 'I8',
    commandId: 'ironbloom',
    index: 8,
    title: 'Captured Guns',
    location: 'The west approach',
    enemies: ['glassbone', 'aurelia'],
    mode: 'Build',
    battle: 'Breach',
    objective: 'Silence all three guns and breach the west wall.',
    situation:
      'The spotters are directing fire at A3. To get Venn out, knock out two of their trucks and secure the cab at C2.',
    plans: {
      A: 'Get Venn out of the cab so he can bring his reserve battery to Pentad in mission 9.',
      B: 'Fire through the cab into the magazine to open a second route into Pentad at the cost of Venn’s life.',
    },
    stakes:
      'Captured guns count as silenced, so keep your breach engines and repair yard covered until you’re through the wall.',
    sectors: [
      {
        cell: 'A3',
        label: 'Citadel',
      },
      {
        cell: 'B3',
        label: 'Gun',
      },
      {
        cell: 'C3',
        label: 'Gun',
      },
      {
        cell: 'E3',
        label: 'Gun',
      },
    ],
  },
  {
    id: 'ironbloom-09',
    code: 'I9',
    commandId: 'ironbloom',
    index: 9,
    title: 'Return Fire',
    location: 'The west gate of Pentad',
    enemies: ['aurelia', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core from the west vault and stop Aurelia from firing on Triad.',
    situation:
      'Orris can start lining up the shot the moment we open the vault, so cut power to the firing circuit to buy time.',
    plans: {
      A: 'Seize the range controls at E5 to turn the strike back on the flagship.',
      B: 'Cut the hinges at B2 and D2 to bring down the arsenal at D4.',
    },
    stakes: 'Either side can recover a dropped Core, but once the flagship fires on the foundry, it’s over.',
    sectors: [
      {
        cell: 'C1',
        label: 'Vault',
      },
      {
        cell: 'B2',
        label: 'Hinge',
      },
      {
        cell: 'D2',
        label: 'Hinge',
      },
      {
        cell: 'E5',
        label: 'Controls',
      },
    ],
  },
  {
    id: 'glassbone-01',
    code: 'G1',
    commandId: 'glassbone',
    index: 1,
    title: 'False Clearance',
    location: 'Blackout Megaplex',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Silence the Ironbloom guns shelling the hospital from A1 and D2.',
    situation:
      'Their scout is racing for the switch that calls down a barrage on the stairs at E3. Get there first and you’ll have a shortcut to the guns.',
    plans: {
      A: 'Draw the turrets around with a bike while both skimmers slip up the back stairs.',
      B: 'Knock out the power kiosk and use the muzzle flashes to find the guns in the dark.',
    },
    stakes: 'You can still get around the stairs if they collapse, as long as you keep one armed vehicle in the fight.',
    sectors: [
      {
        cell: 'C5',
        label: 'Dispatch',
      },
      {
        cell: 'A2',
        label: 'Kiosk',
      },
      {
        cell: 'E3',
        label: 'Stair',
      },
      {
        cell: 'A1',
        label: 'Guns',
      },
    ],
  },
  {
    id: 'glassbone-02',
    code: 'G2',
    commandId: 'glassbone',
    index: 2,
    title: 'Night Surgery',
    location: 'The hospital steps',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Containment',
    objective: 'Cut both roots feeding the swarm before it reaches the vault at C3.',
    situation:
      'Wounded Stalkers fall back to the roots to heal. While your harvesters strip the crystal near the amplifiers, keep a gun on the lane they’ve just left open.',
    plans: {
      A: 'Strip the seam with Siphon-Barges so your gunners can see the feeder under the roots.',
      B: 'Lure the pack onto the dry steps and go after its feeding organs while they’re exposed.',
    },
    stakes: 'Every amplifier you lose costs you a turret on the way to the vault.',
    sectors: [
      {
        cell: 'C5',
        label: 'Arcology',
      },
      {
        cell: 'A3',
        label: 'Seam',
      },
      {
        cell: 'D2',
        label: 'Seam',
      },
      {
        cell: 'C3',
        label: 'Vault',
      },
    ],
  },
  {
    id: 'glassbone-03',
    code: 'G3',
    commandId: 'glassbone',
    index: 3,
    title: 'The Highest Bidder',
    location: 'Quadrant Megaplex',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Economic raid',
    objective: 'Secure two of the three racks before the Rustborn melt them down.',
    situation:
      'The opening bid is 1,350 Vitrix. If you buy a rack, expect the Rustborn to spend your money on a tank at C3.',
    plans: {
      A: 'Mine enough Vitrix to buy the first rack and draw the convoy into range of your beams.',
      B: 'Split the escort at the freight lift so you can take the trucks before the auction ends.',
    },
    stakes: 'You can pull a rack out of a wreck, but once the Rustborn melt down two of them, the trail goes cold.',
    sectors: [
      {
        cell: 'A5',
        label: 'Arcology',
      },
      {
        cell: 'C3',
        label: 'Auction',
      },
      {
        cell: 'C1',
        label: 'Lift',
      },
      {
        cell: 'E1',
        label: 'Smelter',
      },
    ],
  },
  {
    id: 'glassbone-04',
    code: 'G4',
    commandId: 'glassbone',
    index: 4,
    title: 'Two Trains Leave',
    location: 'Maglev Ringline',
    enemies: ['ironbloom'],
    mode: 'Turnaround',
    battle: 'Deception',
    objective: 'Get the black car past Ironbloom’s batteries with the firing record intact.',
    situation:
      'The rails sag under a loaded car, so the decoy won’t fool the spotters for long. As soon as the guns open up, watch for Spiders heading for the switches.',
    plans: {
      A: 'Run the empty train past the batteries first so you can switch the black car onto the west spur while they reload.',
      B: 'Take a battery with a Gyro-Node to sweep the platforms and save a shot for mission 5.',
    },
    stakes:
      'If you lose the engine, uncouple the black car and use the other train to pull it clear before a shell hits the record.',
    sectors: [
      {
        cell: 'A1',
        label: 'Gun line',
      },
      {
        cell: 'B4',
        label: 'West spur',
      },
      {
        cell: 'C4',
        label: 'Switch',
      },
      {
        cell: 'E3',
        label: 'North bend',
      },
    ],
  },
  {
    id: 'glassbone-05',
    code: 'G5',
    commandId: 'glassbone',
    index: 5,
    title: 'The Wrong Voice',
    location: 'Neon Undercity',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Infiltration',
    objective: 'Recover the original call and destroy the duplication works.',
    situation:
      'The guards follow the strongest signal, so a broadcast from the repeater at B2 will draw them away from the works at E2.',
    plans: {
      A: 'Set up a crossfire at Dispatch and let the guards walk into your prism beams on their way to the relay.',
      B: 'Send a false alarm from the repeater to cover your hover tanks as they cross the dye pits.',
    },
    stakes:
      'If you bring the building down first, pull the master reel from the wreckage before the cleanup crew burns it.',
    sectors: [
      {
        cell: 'C3',
        label: 'Dispatch',
      },
      {
        cell: 'B2',
        label: 'Repeater',
      },
      {
        cell: 'D4',
        label: 'Pits',
      },
      {
        cell: 'E2',
        label: 'Works',
      },
    ],
  },
  {
    id: 'glassbone-06',
    code: 'G6',
    commandId: 'glassbone',
    index: 6,
    title: 'A Street Under Water',
    location: 'Sunken Harbor',
    enemies: ['chitin', 'aurelia'],
    mode: 'Build',
    battle: 'Sea raid',
    objective: 'Sink both sonar platforms before Chitin tears out the hospital’s foundations.',
    situation:
      'Watch the tide as you close in on each platform. The moment you shut off the signal, the pack will turn on the nearest working machinery.',
    plans: {
      A: 'Clear the rooftops with Refraction Darts so your crews can shoot the platforms from the water.',
      B: 'Keep one signal running until its pack reaches the Aurelia pier, then cut it loose on the landing crews.',
    },
    stakes: 'You can still kill a pack under the hospital if you reach it before the foundations give way.',
    sectors: [
      {
        cell: 'A5',
        label: 'Arcology',
      },
      {
        cell: 'B2',
        label: 'Sonar',
      },
      {
        cell: 'D2',
        label: 'Sonar',
      },
      {
        cell: 'E3',
        label: 'Pier',
      },
    ],
  },
  {
    id: 'glassbone-07',
    code: 'G7',
    commandId: 'glassbone',
    index: 7,
    title: 'Open Channel',
    location: 'Blackout Megaplex',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Signal warfare',
    objective: 'Choose a recording and keep the transmitter on the air for 14 seconds.',
    situation:
      'Rustborn crews are stripping the mast at A1 and the turntable at C3 for copper. Post armed guards at both sites to keep the rigs back.',
    plans: {
      A: 'Destroy both rigs and broadcast the original call to put the Index receiver in Ironbloom’s sights for mission 9.',
      B: 'Destroy both amplifiers and send the forgery to draw the first volley of mission 9 to the courthouse.',
    },
    stakes: 'If you lose the mast, rebuild it on the turntable while there’s still enough copper left to transmit.',
    sectors: [
      {
        cell: 'B5',
        label: 'Citadel',
      },
      {
        cell: 'A1',
        label: 'Mast',
      },
      {
        cell: 'C3',
        label: 'Turntable',
      },
      {
        cell: 'E5',
        label: 'Rigs',
      },
    ],
  },
  {
    id: 'glassbone-08',
    code: 'G8',
    commandId: 'glassbone',
    index: 8,
    title: 'The Targeting Archive',
    location: 'The public baths',
    enemies: ['aurelia', 'chitin'],
    mode: 'Detachment',
    battle: 'Sabotage',
    objective: 'Destroy the targeting archive and escape with the codes through the mirror at B3 or the drain at E3.',
    situation: 'Breaking the valve at D2 opens the drain at E3, but the flood will cut you off from the mirror at B3.',
    plans: {
      A: 'Draw fire with echoes while Pell recalls the demolition team through the mirror ahead of the purge.',
      B: 'Flood the steam gallery to strand the brood while you escort the carrier down the drain.',
    },
    stakes:
      'If the carrier goes down, send someone on foot for the codes. Even if the mirror falls, you can still get out through the drain.',
    sectors: [
      {
        cell: 'B3',
        label: 'Mirror',
      },
      {
        cell: 'C3',
        label: 'Archive',
      },
      {
        cell: 'D2',
        label: 'Valve',
      },
      {
        cell: 'E3',
        label: 'Drain',
      },
    ],
  },
  {
    id: 'glassbone-09',
    code: 'G9',
    commandId: 'glassbone',
    index: 9,
    title: 'Dead Air',
    location: 'The quarry changing rooms',
    enemies: ['ironbloom', 'aurelia'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core socket and stop the strike on the hospital.',
    situation:
      'Each control room you take silences one of Ironbloom’s rail guns. Meanwhile, watch for the Auditor on the return line at E5.',
    plans: {
      A: 'Keep the receiver at C1 running long enough to turn the strike on Ironbloom’s rail gun.',
      B: 'Capture both control rooms at B3 and D3 so you can disconnect the receiver at C1 for good.',
    },
    stakes:
      'Cut power to the return line to stall the Auditor, but keep an eye on Ironbloom’s guns until the hospital is safe.',
    sectors: [
      {
        cell: 'A1',
        label: 'Yard',
      },
      {
        cell: 'C1',
        label: 'Receiver',
      },
      {
        cell: 'B3',
        label: 'Control',
      },
      {
        cell: 'D3',
        label: 'Control',
      },
    ],
  },
  {
    id: 'chitin-01',
    code: 'C1',
    commandId: 'chitin',
    index: 1,
    title: 'The Drill Came Back',
    location: 'Twin Seep Caldera',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Hunt',
    objective: 'Wipe out the drill crews and bring down the lift they used to reach the hatchery.',
    situation:
      'Ironbloom drags damaged tanks onto bare rock, where your hunters can’t mend. Every pass of the cutter leaves less crystal for them to feed on.',
    plans: {
      A: 'Keep the wounded moving between the two seams while fresh hunters close in on the cutters from both sides.',
      B: 'Follow the drill to the lift and swarm it when its teeth catch in the chain.',
    },
    stakes: 'Healing costs Alloy. When your reserve runs out, the pack will have to hunt by ambush.',
    sectors: [
      {
        cell: 'C1',
        label: 'Mouths',
      },
      {
        cell: 'A3',
        label: 'Seam',
      },
      {
        cell: 'E3',
        label: 'Seam',
      },
      {
        cell: 'C5',
        label: 'Lift',
      },
    ],
  },
  {
    id: 'chitin-02',
    code: 'C2',
    commandId: 'chitin',
    index: 2,
    title: 'Live Bait',
    location: 'The calving beds',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Ambush',
    objective: 'Destroy the well rig so you can grow a feeding shaft in its bore.',
    situation:
      'Every load the tow crews deliver to the white pump buys the Rustborn another layer of armor for the rig.',
    plans: {
      A: 'Tear the trailers open at the bend and grow a new brood in the spilled crystal.',
      B: 'Let the truck carrying Tik’s clutch through so the young can eat their way out of the pump.',
    },
    stakes: 'One living bed is enough to grow the shaft, but if the pump boils both beds dry, the brood will starve.',
    sectors: [
      {
        cell: 'C2',
        label: 'Nexus',
      },
      {
        cell: 'B4',
        label: 'Bend',
      },
      {
        cell: 'E3',
        label: 'Bed',
      },
      {
        cell: 'E1',
        label: 'Pump',
      },
    ],
  },
  {
    id: 'chitin-03',
    code: 'C3',
    commandId: 'chitin',
    index: 3,
    title: 'Cut the Brake Lines',
    location: 'Vitrix Basin',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Interdiction',
    objective: 'Rupture all three brake reservoirs before they reach full charge.',
    situation:
      'Shielded harvesters are draining the basin. Watch your fire around a leaking reservoir, because one spark in the Voltaic crystal can kill an entire pack.',
    plans: {
      A: 'Send Locust Skimmers in from the unguarded rear to burst the reservoirs one after another.',
      B: 'Use Crushers to pen the returning harvesters against a leaking tank until the pressure backs up.',
    },
    stakes: 'Every load you steal buys the brood a little more time before the sterilizers fire.',
    sectors: [
      {
        cell: 'B5',
        label: 'Nexus',
      },
      {
        cell: 'B1',
        label: 'Tanks ×2',
      },
      {
        cell: 'D1',
        label: 'Tank',
      },
      {
        cell: 'C1',
        label: 'Refinery',
      },
    ],
  },
  {
    id: 'chitin-04',
    code: 'C4',
    commandId: 'chitin',
    index: 4,
    title: 'Ventilation',
    location: 'Neon Undercity',
    enemies: ['glassbone'],
    mode: 'Turnaround',
    battle: 'Infiltration',
    objective: 'Break into the ventilation system and wipe out the Glassbone command post.',
    situation:
      'Spread the pack out so a single beam can’t cut through it. If you can turn a fan around, your young can nest in the lobby behind the gun line.',
    plans: {
      A: 'Send Weaver Mites to reverse the west fan so the next clutch hatches under the guns.',
      B: 'Force the east intake with armored hunters in single file, then swarm up the back stairs.',
    },
    stakes:
      'The freight ramp stays open if you lose the fan, but without a nest you can’t replace the last of your hunters.',
    sectors: [
      {
        cell: 'A5',
        label: 'Vein',
      },
      {
        cell: 'A2',
        label: 'Fan',
      },
      {
        cell: 'E2',
        label: 'Intake',
      },
      {
        cell: 'E5',
        label: 'Command',
      },
    ],
  },
  {
    id: 'chitin-05',
    code: 'C5',
    commandId: 'chitin',
    index: 5,
    title: 'Eat the Armor',
    location: 'The salt gardens',
    enemies: ['aurelia', 'rustborn'],
    mode: 'Build',
    battle: 'Evolution',
    objective: 'Consume the shielding works and destroy the walker or the rig carrying its cannon.',
    situation:
      'The gun follows the largest group it can see. Keep the pack away from molting Stalkers, because they can’t scatter when it fires.',
    plans: {
      A: 'Spread Stalkers out to draw fire while Bile Ravagers grow under cover and eat through the armor.',
      B: 'Feed on the tow crews to replenish your Alloy, then lure the cannon into firing on the Voltaic bed.',
    },
    stakes: 'Once the Rustborn get the gun loose, you have until their tow rig crosses the south ford to destroy it.',
    sectors: [
      {
        cell: 'C3',
        label: 'Heart',
      },
      {
        cell: 'B3',
        label: 'Voltaic',
      },
      {
        cell: 'E2',
        label: 'Works',
      },
      {
        cell: 'E5',
        label: 'Ford',
      },
    ],
  },
  {
    id: 'chitin-06',
    code: 'C6',
    commandId: 'chitin',
    index: 6,
    title: 'High Water',
    location: 'Slag Delta, south instrument',
    enemies: ['ironbloom'],
    mode: 'Build',
    battle: 'Siege reversal',
    objective: 'Destroy North Scale before the last deep nest floods.',
    situation:
      'Watch for Ironbloom crews on the loaders. If they take one, they can reverse the belt and pull the crystal right out from under your hunters.',
    plans: {
      A: 'Send the brood through the old canal to come up underneath the gun crews.',
      B: 'Give up a loader and grow a living bridge across the channel for a frontal assault.',
    },
    stakes:
      'Even if you lose both feeds and the Titan, the brood can still break the scale before the water reaches the last nest.',
    sectors: [
      {
        cell: 'B5',
        label: 'Nest',
      },
      {
        cell: 'B3',
        label: 'Feed',
      },
      {
        cell: 'E1',
        label: 'Canal',
      },
      {
        cell: 'C2',
        label: 'Scale',
      },
    ],
  },
  {
    id: 'chitin-07',
    code: 'C7',
    commandId: 'chitin',
    index: 7,
    title: 'Two Stomachs',
    location: 'The filter run',
    enemies: ['glassbone', 'aurelia'],
    mode: 'Build',
    battle: 'Split front',
    objective: 'Breach both banks and destroy the pumps.',
    situation:
      'Send Tik to the bank that’s losing ground. Her Living District can keep the pack there alive while the other side tears into a pump.',
    plans: {
      A: 'Hold B2 and D2 clear for four seconds with two ground units at each breach.',
      B: 'Break a pump and spend 85 Alloy to flood the pipe with reinforcements. One survivor can open a breach at a wrecked pump.',
    },
    stakes:
      'A Matriarch or a brood coming through the flooded pipe can replace a lost nest. If both lines die out, the hunt ends.',
    sectors: [
      {
        cell: 'A4',
        label: 'Nest',
      },
      {
        cell: 'E4',
        label: 'Nest',
      },
      {
        cell: 'B1',
        label: 'Pump',
      },
      {
        cell: 'D1',
        label: 'Pump',
      },
    ],
  },
  {
    id: 'chitin-08',
    code: 'C8',
    commandId: 'chitin',
    index: 8,
    title: 'The Deep Entrance',
    location: 'Twin Seep, the deep entrance',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Encirclement',
    objective: 'Destroy both bore engines before either can escape.',
    situation: 'Use Tik’s recall at a breach to bring the drills and their tow crews within range of your mortars.',
    plans: {
      A: 'Open up with Spore-Mortars as soon as the first drill arrives, or wait for a chance to catch both in the blast.',
      B: 'Hunt the engines with Maw-Titans while the market stalls force them close together.',
    },
    stakes: 'Even a captured drill has to die, because one working engine at the exit can seal the passage.',
    sectors: [
      {
        cell: 'C5',
        label: 'Hive',
      },
      {
        cell: 'A1',
        label: 'Ramp',
      },
      {
        cell: 'E1',
        label: 'Ramp',
      },
      {
        cell: 'C2',
        label: 'Market',
      },
    ],
  },
  {
    id: 'chitin-09',
    code: 'C9',
    commandId: 'chitin',
    index: 9,
    title: 'Open the Sky',
    location: 'Under Pentad',
    enemies: ['aurelia', 'ironbloom', 'glassbone', 'rustborn'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core and infest the flagship or rupture the vein beneath all four armies.',
    situation:
      'Disable the pylon at D2 to drop the shields around the clamps. If you attack the heat sinks instead, fresh roots will grow through the wreckage.',
    plans: {
      A: 'Infest the clamps at E3 or have a Mite anchor the wreck if they break.',
      B: 'Destroy the heat sinks at B3 and D3 to reach the deep tap at C4.',
    },
    stakes:
      'Strike while the armies are firing on each other, before any one of them can finish a purge at the throat of the colony.',
    sectors: [
      {
        cell: 'A4',
        label: 'Hive',
      },
      {
        cell: 'C3',
        label: 'Socket',
      },
      {
        cell: 'E3',
        label: 'Clamps',
      },
      {
        cell: 'C4',
        label: 'Vein',
      },
    ],
  },
  {
    id: 'aurelia-01',
    code: 'A1',
    commandId: 'aurelia',
    index: 1,
    title: 'A Perfect Landing',
    location: 'Sunken Harbor',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Beach assault',
    objective: 'Silence the shore guns so Second Company can get ashore at Berth Six.',
    situation:
      'Send a scout to the ramp at B4 to draw the guards away from the guns at C1 and D1 while you cover the launch at B5.',
    plans: {
      A: 'Feint at the near ramp so your Outrider Coupes can take the guns from behind.',
      B: 'Run skimmers across open water between salvos for a chance to save the pier gun for mission 2.',
    },
    stakes:
      'You can get ashore without the pier, but if you lose the launch before the guns fall, Second Company goes down with it.',
    sectors: [
      {
        cell: 'B5',
        label: 'Launch',
      },
      {
        cell: 'B4',
        label: 'Ramp',
      },
      {
        cell: 'D2',
        label: 'Berth',
      },
      {
        cell: 'C1',
        label: 'Guns',
      },
    ],
  },
  {
    id: 'aurelia-02',
    code: 'A2',
    commandId: 'aurelia',
    index: 2,
    title: 'Brownout',
    location: 'Helios Commons',
    enemies: ['glassbone'],
    mode: 'Build',
    battle: 'Power defense',
    objective: 'Destroy the Glassbone factory with at least one collector online.',
    situation:
      'Expect a raid on one flank while Glassbone drains the other. We’ve got enough power to hold them off with the guns or turn out a strike force at the factory.',
    plans: {
      A: 'Shut down factory production to protect the collectors while your remaining Enforcers lead a counterattack.',
      B: 'Cut power to the outer guns so you can build a strike force and hit the raiders while they draw from an empty line.',
    },
    stakes:
      'You can restart a collector as long as the housing survives. Lose both housings and we can’t bring the fleet in.',
    sectors: [
      {
        cell: 'C4',
        label: 'Yard',
      },
      {
        cell: 'B2',
        label: 'West',
      },
      {
        cell: 'D2',
        label: 'East',
      },
      {
        cell: 'E1',
        label: 'Factory',
      },
    ],
  },
  {
    id: 'aurelia-03',
    code: 'A3',
    commandId: 'aurelia',
    index: 3,
    title: 'Scorched Earth',
    location: 'Vitrix Basin',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Extraction',
    objective: 'Charge the brake cells to fire the sterilizers before Chitin destroys the reservoirs.',
    situation:
      'Every pass your harvesters make exposes more roots for the burn crews. Out on the shelf, digging too deep can leave your flank sitting on volatile crystal.',
    plans: {
      A: 'Mine the center so your Centurions can sweep the brood off the exposed roots.',
      B: 'Harvest the richer outer shelf and wait for your crews to pull back before you fire on the leaking tanks.',
    },
    stakes:
      'A charged spare lets you bypass a cracked cell, but you need at least one reservoir intact to hold pressure.',
    sectors: [
      {
        cell: 'C2',
        label: 'Base',
      },
      {
        cell: 'C1',
        label: 'Bank',
      },
      {
        cell: 'E3',
        label: 'Shelf',
      },
      {
        cell: 'C3',
        label: 'Gate',
      },
    ],
  },
  {
    id: 'aurelia-04',
    code: 'A4',
    commandId: 'aurelia',
    index: 4,
    title: 'Prize Law',
    location: 'The harbor exchange',
    enemies: ['rustborn'],
    mode: 'Turnaround',
    battle: 'Capture',
    objective: 'Take the workshop or salvage its lathe, then sink all three barges.',
    situation:
      'The yard opens for boarding when the convoy stops for service. If you can’t wait that long, break the bridge motor at D4 to force a stop.',
    plans: {
      A: 'Keep an Auditor within 14 m of the open yard for four seconds to capture the shop intact.',
      B: 'Destroy the yard and guard the lathe with armed ground troops for six seconds so an Auditor can rebuild at the wreck.',
    },
    stakes:
      'Keep an Auditor alive until you have the workshop or the lathe. Without either, there’s no way to make the parts.',
    sectors: [
      {
        cell: 'B2',
        label: 'Dock',
      },
      {
        cell: 'D4',
        label: 'Motor',
      },
      {
        cell: 'C4',
        label: 'Span',
      },
      {
        cell: 'A3',
        label: 'Flotilla',
      },
    ],
  },
  {
    id: 'aurelia-05',
    code: 'A5',
    commandId: 'aurelia',
    index: 5,
    title: 'Rolling Blackout',
    location: 'Pentad Ringline',
    enemies: ['ironbloom', 'glassbone'],
    mode: 'Build',
    battle: 'Mobile defense',
    objective: 'Break the blockade so the train carrying the new couplers can reach Pentad.',
    situation:
      'Cover the platform as the cannon rolls past. While Glassbone slips in behind the train, Ironbloom will try to advance under cover of the walls.',
    plans: {
      A: 'Run the cannon around the relief loop to bank an extra shot at the cost of leaving one platform exposed.',
      B: 'Close the loop and send shielded hover tanks through the gap your first shot opens.',
    },
    stakes:
      'The depot can repair a disabled cannon, but if you lose it outright your tanks will have to finish the job.',
    sectors: [
      {
        cell: 'C4',
        label: 'District',
      },
      {
        cell: 'D2',
        label: 'Loop',
      },
      {
        cell: 'E1',
        label: 'Depot',
      },
      {
        cell: 'C1',
        label: 'Blockade',
      },
    ],
  },
  {
    id: 'aurelia-06',
    code: 'A6',
    commandId: 'aurelia',
    index: 6,
    title: 'Catch and Release',
    location: 'Terrace Mesa',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Orbital duel',
    objective: 'Locate and destroy both Thunderhead batteries on the ridge.',
    situation:
      'The Rustborn can see the booster’s exhaust all the way to the pad. Catch it there and you’ll draw a salvo, but you can use it for a second pass.',
    plans: {
      A: 'Catch the booster under an Aegis Projector so you can mark the whole ridge for counterfire.',
      B: 'Drop the booster on the empty shelf and raid the exposed guns while they reload.',
    },
    stakes:
      'You can pay for a new booster if you miss the catch. Until you’ve got a spotter in orbit, keep a crew ready to rebuild the port.',
    sectors: [
      {
        cell: 'C5',
        label: 'Yard',
      },
      {
        cell: 'C4',
        label: 'Port',
      },
      {
        cell: 'C1',
        label: 'Ridge',
      },
      {
        cell: 'A3',
        label: 'Battery',
      },
    ],
  },
  {
    id: 'aurelia-07',
    code: 'A7',
    commandId: 'aurelia',
    index: 7,
    title: 'Hostile Takeover',
    location: 'Helios Commons',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Build',
    battle: 'Wonder race',
    objective: 'Finish the Sovereign Spire and break the siege of Helios.',
    situation:
      'Ironbloom’s spotters call fire on the tallest powered structure they can see. Every stage you add to the Spire also gives Chitin another buried power line to chew through.',
    plans: {
      A: 'Run a second line to the Spire and power up a taller mast to draw fire.',
      B: 'Build on the dial so you can hit the supply column with the first stage and starve the guns of ammunition.',
    },
    stakes:
      'The beam will come back as soon as you restore power. If the Spire falls, you can still rebuild it while you hold the charge hall.',
    sectors: [
      {
        cell: 'C5',
        label: 'Citadel',
      },
      {
        cell: 'C3',
        label: 'Dial',
      },
      {
        cell: 'D2',
        label: 'Hall',
      },
      {
        cell: 'A2',
        label: 'Guns',
      },
    ],
  },
  {
    id: 'aurelia-08',
    code: 'A8',
    commandId: 'aurelia',
    index: 8,
    title: 'Bailout',
    location: 'Descent Yards',
    enemies: ['rustborn', 'glassbone'],
    mode: 'Turnaround',
    battle: 'Airborne raid',
    objective: 'Recover the flight recorder and either loop the false clearance or destroy the antenna.',
    situation:
      'Hold the office at C1 for six seconds to take the recorder. To keep the reserve engines for mission 9, destroy the cutter at E5 and secure the engines.',
    plans: {
      A: 'Land at the office and open the outer pad, then loop the broadcast to draw the defenders away.',
      B: 'Storm the engine yard first and work your way back to destroy the antenna.',
    },
    stakes:
      'If the office falls, stop the shunter and grab the recorder before either crew can get it out of the yard.',
    sectors: [
      {
        cell: 'A2',
        label: 'Pad',
      },
      {
        cell: 'C1',
        label: 'Office',
      },
      {
        cell: 'E5',
        label: 'Motors',
      },
      {
        cell: 'C5',
        label: 'Shunter',
      },
    ],
  },
  {
    id: 'aurelia-09',
    code: 'A9',
    commandId: 'aurelia',
    index: 9,
    title: 'Final Approach',
    location: 'The public pier',
    enemies: ['ironbloom', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Secure the Singularity Core and get the transports down before you decide the fate of the flagship.',
    situation:
      'Send the transports to C2 to put reinforcements ashore. If the flagship goes down early, take the emergency clamp at the same ramp.',
    plans: {
      A: 'Hold the range house at A3 to bring the flagship down intact at Triad’s expense.',
      B: 'Break both couplers at E2 and release the flagship into the trench to spare the foundry.',
    },
    stakes: 'Cut power to a shore gun to break its lock before you lose both transport groups.',
    sectors: [
      {
        cell: 'D5',
        label: 'Citadel',
      },
      {
        cell: 'A5',
        label: 'Guns',
      },
      {
        cell: 'D3',
        label: 'Socket',
      },
      {
        cell: 'E1',
        label: 'Fleet',
      },
    ],
  },
  {
    id: 'rustborn-01',
    code: 'R1',
    commandId: 'rustborn',
    index: 1,
    title: 'Finders Keepers',
    location: 'Rustbasin Gulch',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Take the siege gun before Aurelia gets it around the last bend.',
    situation:
      'That gun outranges everything we’ve got, but the driver has to swing the whole truck around to aim. Make him do it on the hairpin.',
    plans: {
      A: 'Keep the barrel trained on a Technical while you harpoon the truck at the rear to block the road.',
      B: 'Drop the east bridge under the escort and use the shop’s last parts to rebuild the gun from the wreck.',
    },
    stakes: 'If we lose the rig, clear a path for the garage winch while the gun’s still in the gulch.',
    sectors: [
      {
        cell: 'A4',
        label: 'Garage',
      },
      {
        cell: 'D3',
        label: 'Blind turn',
      },
      {
        cell: 'D2',
        label: 'Bridge',
      },
      {
        cell: 'D4',
        label: 'Gun',
      },
    ],
  },
  {
    id: 'rustborn-02',
    code: 'R2',
    commandId: 'rustborn',
    index: 2,
    title: 'Double or Nothing',
    location: 'Nomad Badlands',
    enemies: ['glassbone'],
    mode: 'Build',
    battle: 'Salvage race',
    objective: 'Destroy both reclaimers and smelt 300 Alloy from the wreckage.',
    situation:
      'The field smelter pays extra for every wreck you chain to the rig. If the cable snaps, you’ll have to pick up the loose scrap again.',
    plans: {
      A: 'Bring each load back under the yard guns, even if it gives Glassbone time to strip another field.',
      B: 'Chain the middle wrecks to the outer ones so you can afford an armored Technical to hunt the raiders early.',
    },
    stakes:
      'Spend the Alloy as soon as it comes off the line if you like. More convoys are coming, so keep the smelter and at least one yard running.',
    sectors: [
      {
        cell: 'B4',
        label: 'Yard',
      },
      {
        cell: 'B2',
        label: 'Wrecks',
      },
      {
        cell: 'D2',
        label: 'Wrecks',
      },
      {
        cell: 'E3',
        label: 'Wrecks',
      },
    ],
  },
  {
    id: 'rustborn-03',
    code: 'R3',
    commandId: 'rustborn',
    index: 3,
    title: 'Repossession',
    location: 'Acid Bridgehead',
    enemies: ['ironbloom'],
    mode: 'Build',
    battle: 'Industrial raid',
    objective: 'Keep the shears running long enough to melt down all three dies.',
    situation:
      'Each die you melt puts another gun on the line against the Anvils. Mind the magnet when you switch it on, because it’ll drag our wrecks into the road too.',
    plans: {
      A: 'Cover the tow crew with diesel tanks while they steal the bridge out from under Ironbloom.',
      B: 'Pull the column into the magnet so you can cut off the rear guard and feed it to the shears.',
    },
    stakes:
      'If a die goes over the side, dredge it out at the south loop. There’s a spare set of shears if we lose the first one.',
    sectors: [
      {
        cell: 'B5',
        label: 'Yard',
      },
      {
        cell: 'B1',
        label: 'Bridge',
      },
      {
        cell: 'C2',
        label: 'Magnet',
      },
      {
        cell: 'B3',
        label: 'Shears',
      },
    ],
  },
  {
    id: 'rustborn-04',
    code: 'R4',
    commandId: 'rustborn',
    index: 4,
    title: 'Cut Me Loose',
    location: 'Harbor Exchange',
    enemies: ['aurelia'],
    mode: 'Mobile',
    battle: 'Naval breakout',
    objective: 'Break the cordon and sink the boarding ship before it gets away with the workshop.',
    situation:
      'Aurelia’s hovercraft can slip under a raised span, but you’ll need the deck down to get a clear shot at the ship.',
    plans: {
      A: 'Strip a workshop and open it up as bait so you can hit the boarding party while the carrier is docked.',
      B: 'Breach the intake to drain the shallows and give the guns on the bluff a shot at the stranded ship.',
    },
    stakes:
      'If they board the shop, take it back before the carrier clears the harbor. Keep a yard in reserve in case we need a replacement.',
    sectors: [
      {
        cell: 'A4',
        label: 'Works',
      },
      {
        cell: 'C3',
        label: 'Span',
      },
      {
        cell: 'C2',
        label: 'Intake',
      },
      {
        cell: 'E1',
        label: 'Ship',
      },
    ],
  },
  {
    id: 'rustborn-05',
    code: 'R5',
    commandId: 'rustborn',
    index: 5,
    title: 'Steal the Factory',
    location: 'Caravan Wastes',
    enemies: ['chitin', 'glassbone'],
    mode: 'Mobile',
    battle: 'Base migration',
    objective: 'Shut down the clamp works and break the blockade to the east.',
    situation:
      'Run the plant hot enough and the swarm will turn away from our trucks to go after the factory on the ridge.',
    plans: {
      A: 'Pack up early and take the long way through the sand to keep the workshop ahead of the brood.',
      B: 'Use the plant to draw Chitin through the wall, then steal a replacement workshop on the ridge.',
    },
    stakes: 'Even if you lose the column, you can still build a tank at the oasis while the shop stands.',
    sectors: [
      {
        cell: 'A3',
        label: 'District',
      },
      {
        cell: 'C2',
        label: 'Saddle',
      },
      {
        cell: 'E2',
        label: 'Oasis',
      },
      {
        cell: 'E5',
        label: 'Works',
      },
    ],
  },
  {
    id: 'rustborn-06',
    code: 'R6',
    commandId: 'rustborn',
    index: 6,
    title: 'Shoot the Catch',
    location: 'Terrace Mesa',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Counterbattery',
    objective: 'Destroy the orbital port and take its booster cradle.',
    situation:
      'Wait for the returning booster to give away the catch terrace. Fire too soon and the dome will stop the barrage, but stay in place too long and the next pass will mark your guns.',
    plans: {
      A: 'Split the Thunderheads so one crew draws the shield west while the other hits the catch from the high square.',
      B: 'Send Technicals up the blind side to cut the spotters’ power and fire through the gap.',
    },
    stakes:
      'Even a wrecked cradle can be salvaged if you keep enough firepower or a working factory to finish the assault.',
    sectors: [
      {
        cell: 'E3',
        label: 'Yard',
      },
      {
        cell: 'C1',
        label: 'Ridge',
      },
      {
        cell: 'D2',
        label: 'Flank',
      },
      {
        cell: 'C4',
        label: 'Port',
      },
    ],
  },
  {
    id: 'rustborn-07',
    code: 'R7',
    commandId: 'rustborn',
    index: 7,
    title: 'Five Bridges Too Many',
    location: 'Fivefold Estuary',
    enemies: ['glassbone', 'ironbloom'],
    mode: 'Build',
    battle: 'Demolition',
    objective: 'Take out both supply depots before either army can tow the cradle out of the estuary.',
    situation:
      'Ironbloom’s tanks need a bridge to cross the channels. Glassbone can skim right over the water, but our rigs can turn a fallen span into guns to cover the banks.',
    plans: {
      A: 'Drop the high bridge behind Ironbloom so Glassbone has to fight through the stranded tanks.',
      B: 'Leave the bridges open while you raid the yards by air, then hit the returning columns from both banks.',
    },
    stakes:
      'Cutting a column off won’t stop it firing. Capture or wreck its depot and get the cradle back before the tow crosses the line.',
    sectors: [
      {
        cell: 'A5',
        label: 'Citadel',
      },
      {
        cell: 'C2',
        label: 'High bridge',
      },
      {
        cell: 'E2',
        label: 'Depot',
      },
      {
        cell: 'D4',
        label: 'Span',
      },
    ],
  },
  {
    id: 'rustborn-08',
    code: 'R8',
    commandId: 'rustborn',
    index: 8,
    title: 'Build a Monster',
    location: 'The uphill lane',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Turnaround',
    battle: 'Wreck recovery',
    objective: 'Get the ram rolling again and drive it through the mine door.',
    situation:
      'Take out Ironbloom’s salvage crawlers first so Coil has time to get an escort running while the crew works on the rig.',
    plans: {
      A: 'Hold C3 for 14 seconds with two ground units on the wreck and a Tow-Rig within 25 m of the chassis.',
      B: 'Strip two Brawlers at the workshop and spend 190 Alloy to fit the ram to a spare chassis.',
    },
    stakes: 'If you lose the rig, bring a tractor to recover the ram before the brood tears it apart.',
    sectors: [
      {
        cell: 'B4',
        label: 'Shop',
      },
      {
        cell: 'C3',
        label: 'Wreck',
      },
      {
        cell: 'E4',
        label: 'Crawlers',
      },
      {
        cell: 'E1',
        label: 'Door',
      },
    ],
  },
  {
    id: 'rustborn-09',
    code: 'R9',
    commandId: 'rustborn',
    index: 9,
    title: 'Grand Theft Orbit',
    location: 'The mine road',
    enemies: ['aurelia', 'chitin'],
    mode: 'Mobile',
    battle: 'Final assault',
    objective: 'Secure the Singularity Core and tow the cradle up to the landing collar.',
    situation: 'Start the tow at C3 and keep Aurelia’s recovery crews off the load all the way to C1.',
    plans: {
      A: 'Break the moorings at A1 and B1 and bring a War-Rig to C1 to haul the foundry free.',
      B: 'Destroy the toll anchors at B2, D2 and C4 to lay the cradle across the chasm.',
    },
    stakes:
      'If a cable snaps, look for the cradle in the passing bay downhill. We can hook it up again unless Aurelia takes it back or the brood eats it.',
    sectors: [
      {
        cell: 'E4',
        label: 'Yard',
      },
      {
        cell: 'C3',
        label: 'Cradle',
      },
      {
        cell: 'C1',
        label: 'Socket',
      },
      {
        cell: 'A1',
        label: 'Moorings',
      },
    ],
  },
] as const;
