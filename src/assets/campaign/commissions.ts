import type {
  CampaignCommandId,
  CampaignSheetId,
  CommissionCategory,
  CommissionDiscipline,
  CommissionItem,
  CommissionPriority,
  SheetAssetAudit,
} from './types.js';

const comm = (
  id: string,
  label: string,
  category: CommissionCategory,
  discipline: CommissionDiscipline,
  priority: CommissionPriority,
  sheets: readonly CampaignSheetId[],
  summary: string,
  onHandAnchors: readonly string[]
): CommissionItem => ({
  id,
  label,
  category,
  discipline,
  priority,
  sheets,
  reuseCount: sheets.length,
  summary,
  onHandAnchors,
});

const audit = (
  sheetId: CampaignSheetId,
  commandId: CampaignCommandId | 'shared',
  title: string,
  docPath: string,
  footprintTiles: readonly [number, number],
  onHandIds: readonly string[],
  onHandSummary: string,
  commissionIds: readonly string[],
  commissionSummary: string
): SheetAssetAudit => ({
  sheetId,
  commandId,
  title,
  docPath,
  footprintTiles,
  onHandIds,
  onHandSummary,
  commissionIds,
  commissionSummary,
});

export const COMMISSION_CATALOG: readonly CommissionItem[] = [
  comm(
    'comm-shared-chime-and-radio-audio',
    'Cross-Campaign Shared Chime, Whistle, Horn & Printer Audio Links',
    'audio_cue',
    'audio',
    'p0_shared_critical',
    [
      'ironbloom-03',
      'ironbloom-04',
      'ironbloom-06',
      'glassbone-04',
      'chitin-03',
      'chitin-06',
      'aurelia-03',
      'aurelia-04',
      'rustborn-03',
      'rustborn-04',
      'last-lift',
    ],
    'Shared sonic anchors spanning overlapping days: plank chord & underside echo, quarry/harbor underwater whistle pair, outgoing & reversing train announcements, impact printer through concrete, and the complete 3-note departure chime.',
    ['sacred_resonator', 'maglev_train', 'rail_waystation']
  ),
  comm(
    'comm-sunday-mobile-convoy-structures',
    'Sunday Mobile Convoy Buildings & Articulated School Rig',
    'vehicle_rig',
    'art_3d',
    'p0_shared_critical',
    [
      'aurelia-04',
      'rustborn-home',
      'rustborn-04',
      'rustborn-05',
      'rustborn-06',
      'rustborn-07',
      'rustborn-08',
      'rustborn-09',
      'last-lift',
    ],
    'Three traveling house/office silhouettes on wheels, welded axle swap pairs, working floor chart & rotating griddle kitchen, articulated school with nine tractor sockets, and inked traveling-office address.',
    ['mcv', 'towrig', 'alleyRepairYard', 'worksTireStop']
  ),
  comm(
    'comm-paper-receipt-and-stamp-kit',
    'Punched Tickets, Paper Eruptions, Receipts & Contact Strips',
    'decal_ui_prop',
    'art_2d_decal',
    'p0_shared_critical',
    [
      'ironbloom-home',
      'glassbone-home',
      'glassbone-09',
      'aurelia-04',
      'aurelia-06',
      'rustborn-04',
      'rustborn-07',
      'last-lift',
    ],
    'Adjustable punched-card strip, 3-scale paper eruptions & tag storms, permanently creased dead-letter corners, long printer paper spill, photo contact strip, five-column brass receipt, and circular ticket punch disk.',
    ['printWorkshop', 'courierExchange', 'worksParcelHive']
  ),
  comm(
    'comm-platform-crowds-and-seated-actors',
    'Non-Combat Platform Crowds, Window Callers & Gallery Actors',
    'crowd_actor',
    'art_3d',
    'p0_shared_critical',
    ['glassbone-home', 'glassbone-03', 'glassbone-05', 'chitin-04', 'chitin-06', 'aurelia-05', 'aurelia-09'],
    'Non-colliding civilian crowd assemblies: four apartment window respondents, dual bid-board mouths, six dissimilar breath-track actors, film audience voices, delta ward followers, five-arrival platform crowds, and sheltered pier crowds.',
    ['civilian', 'rail_waystation', 'alleyStarlightCinema']
  ),
  comm(
    'comm-working-shutters-and-windows',
    'Animated Office, Pharmacy, Portrait & Hand Shutters',
    'architectural_state',
    'vfx_anim',
    'p0_shared_critical',
    ['ironbloom-04', 'ironbloom-07', 'glassbone-home', 'glassbone-02', 'glassbone-09', 'aurelia-08'],
    'Toggleable street-level shutters and illuminated window frames covering union picket offices, three pharmacy windows, vote hand windows, cloakroom shutters, and Director mechanical portrait shutters.',
    ['latePharmacy', 'neonCapsuleHotel', 'worksParcelHive']
  ),
  comm(
    'comm-tidal-and-waterline-states',
    'Multi-Depth Tidal Waterline, Lock Basin & Mud Floor States',
    'architectural_state',
    'vfx_anim',
    'p0_shared_critical',
    ['ironbloom-06', 'glassbone-06', 'chitin-06', 'aurelia-01', 'aurelia-03'],
    'Three staged waterline levels, three lock-basin drain depths, three muddy delta floor states, submerged street-address decals, and moving clear-water patches exposing sunken carriage numbers.',
    ['acidSluiceGate', 'harborQuayWall', 'WATER', 'FORD']
  ),
  comm(
    'comm-weighbridge-scale-and-display',
    'Working Freight Weighbridges, Needles & Scale Displays',
    'hero_prop',
    'art_3d',
    'p0_shared_critical',
    ['ironbloom-06', 'ironbloom-09', 'rustborn-03', 'rustborn-04'],
    'Sympathetic quarry scale needles, bridge deck operating as a live freight scale, visible scrap scale tags, and a dual-FOV customs gate weight display.',
    ['highwayTollBooth', 'bridge_kiosk', 'cargoContainerYard']
  ),
  comm(
    'comm-long-mother-colossus-kit',
    'Long Mother Giant Living Body, Curled Foot & Reef Edge',
    'hero_prop',
    'art_3d',
    'p0_shared_critical',
    ['chitin-home', 'chitin-05', 'chitin-08', 'last-lift'],
    'Colossal organic terrain feature in three growth states with preserved curled foot, articulated edge foot covered in reef growth and chalk handprints, overhead darkening canopy, and breathing home wall.',
    ['rootBed', 'chitin_morph_cocoon', 'hive']
  ),
  comm(
    'comm-last-lift-freight-car-and-groups',
    'Pentad Freight Lift Car, Ten Passenger Groups & Live Lathe',
    'hero_prop',
    'art_3d',
    'p0_shared_critical',
    ['last-lift'],
    'Final-lift freight car with matching upper/lower street landings, ten bespoke passenger loading groups across the five approach roads, and an immediate working workshop lathe.',
    ['yard', 'core_socket_ring', 'singularity_core']
  ),
  comm(
    'comm-glassbone-optical-and-mirror-rig',
    'Glassbone Enamel Street Eyes, Shutters & Mirror Reflections',
    'fx_weather_overlay',
    'vfx_anim',
    'p1_faction_landmark',
    ['glassbone-home', 'glassbone-01', 'glassbone-02', 'glassbone-04', 'glassbone-05', 'glassbone-07', 'glassbone-08'],
    'Relay of tiny enamel street eyes, rotating-shutter yellow seal, independent window repeat of Pell, broken-circle projection & catcher, mirrored waiting-room insert, perforated locker reflection mask, local storm closure, and unfinished HIGH sign.',
    ['glassbone_mirror_prism', 'hologramProjectorPad', 'streetLamp']
  ),
  comm(
    'comm-ironbloom-foundry-machinery',
    'Foundry Hopper Chair, Casting Pits, Rolling Slab & Great Gate',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['ironbloom-home', 'ironbloom-02', 'ironbloom-05', 'ironbloom-09'],
    'Upside-down hopper chair on runners, twin heat-banded casting pits with flywheels, busted overhead crane pose, traversing rolling-mill slab & barriers, and giant flat-reverse customs gate with recessed hinged gun mounts.',
    ['worksBellowsHall', 'worksLadleYard', 'worksRollingMill', 'gantryCrane']
  ),
  comm(
    'comm-chitin-brood-creatures-and-tracks',
    'Chitin Measuring Animal, Sleeping Grazer Trains & Brood Relics',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['chitin-01', 'chitin-02', 'chitin-03', 'chitin-04', 'chitin-07', 'chitin-09'],
    'Inverted measuring animal with replaceable feet, moss & clay belly tracks, long sleeping Grazer trains, hooked white tooth & clinging legs, forty distinct hanging weights on one bar, food blisters, directional twig, multi-legged bud, tiny ceramic bridge, and 5-pipe pressure wheel.',
    ['harvester', 'droid', 'sporeFern', 'geothermalWellhead']
  ),
  comm(
    'comm-aurelia-executive-and-commons-props',
    'Aurelia Executive Furniture, Botanical Carts & Survey Optics',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['aurelia-home', 'aurelia-02', 'aurelia-04', 'aurelia-06', 'aurelia-07', 'aurelia-08'],
    'Carpet roll, hotel trolley, dual-profile lampshade, wheeled felt chair, leaf-unfolding hands, plant-packed cart, swaying printing balcony, powered survey-mirror shadow & wind cups, paper birds & glass-bulb parade drum, and hoisted nursery cradles.',
    ['spMarketPavilion', 'spSupertreeTower', 'spSundialTotem', 'worksWingHangar']
  ),
  comm(
    'comm-rustborn-roadside-and-garage-props',
    'Rustborn Traveling Horizon, Roadside Cutouts & Salvage Clutter',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['rustborn-home', 'rustborn-01', 'rustborn-02', 'rustborn-03', 'rustborn-09'],
    'Streaming sand foreground, cracked roadside animals, panoramic garage photo, detachable viewpoint & vending jars, chair swivel, dual-state enamel sign, folding cutouts, changing postcards, moving magnet load, mud pies, eight pigeons, and scratched asphalt line.',
    ['fuelCanopyBay', 'magnetCrane', 'scrapRecyclerYard', 'tyreStack']
  ),
  comm(
    'comm-shared-hat-and-hook-props',
    'Shared Duty Hats & Hook Mounts Across Commands',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['ironbloom-home', 'aurelia-01', 'rustborn-05'],
    'Paper and felt duty hats sized to mount cleanly on a press hook, harbor arrival pier, and seven sequential convoy windows.',
    ['worksCoalKiln', 'harborQuayWall']
  ),
  comm(
    'comm-aurelia-lectern-and-dock-bird',
    'Seaweed Lectern, Dock Bird & Eleven Dimmable Gold Roof Panes',
    'hero_prop',
    'art_3d',
    'p1_faction_landmark',
    ['aurelia-01', 'aurelia-09'],
    'Seaweed-draped harbor lectern on stilts, dock bird operating a public microphone, and eleven independently dimmable gilded pier roof panes.',
    ['automatedDockCrane', 'aegis_dome', 'skimmer']
  ),
  comm(
    'comm-ironbloom-shift-buses',
    'Paired Shift Bus Models (May & Brother) & Tin Delivery Lids',
    'vehicle_rig',
    'art_3d',
    'p1_faction_landmark',
    ['ironbloom-01'],
    'Paired municipal shift buses with a missing-wheel variant, camera-side clock cloth cap, and painted spoon icons on metal dinner-tin lids.',
    ['parkedCar', 'alleySoupKitchen', 'nano_kit']
  ),
  comm(
    'comm-ironbloom-union-props-and-fleet',
    'Union Picket Piano, Load Cart, Toy Train & Test Fleet Livery',
    'hero_prop',
    'art_3d',
    'p2_mission_beat',
    ['ironbloom-03', 'ironbloom-04', 'ironbloom-05', 'ironbloom-07', 'ironbloom-08'],
    'Suspended piano with pedal linkage, scar-mouthed load cart, miniature toy train district, checkered union work colors, voter-numbered hands, three battered march instruments, instructor livery, roll-away test fleet, and snapping hot chalk.',
    ['magnetCrane', 'holoMall', 'worksPaddockClub', 'worksPitLift']
  ),
  comm(
    'comm-glassbone-courier-props',
    'Hooded Bike, Rack Silhouettes, Faded Posters & Flooded Basket',
    'hero_prop',
    'art_3d',
    'p2_mission_beat',
    ['glassbone-03', 'glassbone-04', 'glassbone-06', 'glassbone-08', 'glassbone-09'],
    'Hooded Delta-Bike variant, four legible memory-rack silhouettes, brass gallery timer hand, sun-faded monster posters, photographer basket under ripples, 6-frame turning head, ceramic shoe accents, and gently swinging coatroom boots.',
    ['scout', 'worksMemorySpine', 'worksWaxPress', 'mooredCargoBarge']
  ),
  comm(
    'comm-chitin-home-and-spoon-props',
    'Chitin Spoons, Cork Postman, Fare Gate & Membrane Roads',
    'hero_prop',
    'art_3d',
    'p2_mission_beat',
    ['chitin-home', 'chitin-02', 'chitin-05', 'chitin-06'],
    'Reversible spoon cluster, cork postman prop, worn six-tooth musical fare gate with visual ground arc, cloth-like drying membrane roads, and survey marking arm.',
    ['sporeFern', 'worksCatchExchange', 'chitin_morph_cocoon']
  ),
  comm(
    'comm-faction-audio-foley-pack',
    'Campaign Bespoke Foley, Room Tone & Vocal Takes',
    'audio_cue',
    'audio',
    'p3_audio_polish',
    [
      'ironbloom-home',
      'ironbloom-01',
      'ironbloom-02',
      'ironbloom-05',
      'ironbloom-07',
      'ironbloom-08',
      'ironbloom-09',
      'glassbone-home',
      'glassbone-01',
      'glassbone-02',
      'glassbone-03',
      'glassbone-05',
      'glassbone-06',
      'glassbone-07',
      'glassbone-08',
      'glassbone-09',
      'chitin-home',
      'chitin-01',
      'chitin-04',
      'chitin-05',
      'chitin-07',
      'chitin-09',
      'aurelia-home',
      'aurelia-01',
      'aurelia-02',
      'aurelia-05',
      'aurelia-06',
      'aurelia-07',
      'aurelia-08',
      'aurelia-09',
      'rustborn-home',
      'rustborn-01',
      'rustborn-02',
      'rustborn-06',
      'rustborn-07',
      'rustborn-08',
      'rustborn-09',
      'last-lift',
    ],
    'Dedicated mission foley and voice direction: uncleaned kettle, steel-floor hammer, twin bus horns, cooling-steel tick, cut mill whistle, layered union march, dual-mic Venn radio, bus-brake gate slide, hot-press steam, 12s & heat-warped vinyl, bottle hum, single-breath auctioneer, biting ticket stamp, water door slam, loud train brushes, pool-drain choir, blurred brood hum, wet cave drip, swallowing heartbeat, draining piano, dawn fingernails on glass, dual-voice Director breath shift, belt-driven sign, gearbox knocks, rolling tin, and octave engine drop.',
    ['streetLamp', 'marketStall', 'radioKitchen']
  ),
];

export const SHEET_ASSET_AUDITS: readonly SheetAssetAudit[] = [
  // Ironbloom (10 sheets)
  audit(
    'ironbloom-home',
    'ironbloom',
    'The time office',
    'docs/campaign/operations/ironbloom/home.md',
    [48, 44],
    ['worksCoalKiln', 'alleyWashCourt', 'cyberCrateCluster', 'parkedCar'],
    'Enamel kilns, alley wash court, crate clusters, parked traffic.',
    [
      'comm-ironbloom-foundry-machinery',
      'comm-paper-receipt-and-stamp-kit',
      'comm-shared-hat-and-hook-props',
      'comm-faction-audio-foley-pack',
    ],
    'Chair on runners, adjustable punched-card strip, 3-size paper eruption, paper/felt hats on shared hook, dry 3-instrument & uncleaned kettle audio.'
  ),
  audit(
    'ironbloom-01',
    'ironbloom',
    'Six minutes past',
    'docs/campaign/operations/ironbloom/01.md',
    [60, 55],
    ['worksBellowsHall', 'worksLadleYard', 'alleyWashCourt', 'alleySoupKitchen', 'parkedCar', 'nano_kit'],
    'Foundry bellows hall, ladle yard, alley wash court, soup kitchen, parked cars, rolling props, Nano-Repair Kit.',
    ['comm-ironbloom-shift-buses', 'comm-faction-audio-foley-pack'],
    'Paired shift bus model with bad-wheel variant, clock cloth cap, painted spoon tin lids, steel-floor hammer, and May/Brother horn signature.'
  ),
  audit(
    'ironbloom-02',
    'ironbloom',
    'Keeping heat',
    'docs/campaign/operations/ironbloom/02.md',
    [80, 65],
    ['triad_foundry', 'gantryCrane', 'refinery', 'viridian', 'scrapPile'],
    'Foundry lots, gantry crane, refinery, green Viridian crystals, scrap well.',
    ['comm-ironbloom-foundry-machinery', 'comm-faction-audio-foley-pack'],
    'Two matching heat-banded casting pits, flywheels, busted overhead crane pose, and cooling-steel rail shiver takes.'
  ),
  audit(
    'ironbloom-03',
    'ironbloom',
    'Time and a half',
    'docs/campaign/operations/ironbloom/03.md',
    [110, 90],
    ['automatedDockCrane', 'magnetCrane', 'scrapRecyclerYard', 'wreckagePile', 'wall'],
    'Rusted dock cranes, magnetic scrapyard, salvage wrecks, wall upgrades.',
    ['comm-ironbloom-union-props-and-fleet', 'comm-shared-chime-and-radio-audio'],
    'Suspended piano with enormous pedal linkage, plank chord shared with rustborn-03, and scar-mouthed load cart.'
  ),
  audit(
    'ironbloom-04',
    'ironbloom',
    'Picket',
    'docs/campaign/operations/ironbloom/04.md',
    [115, 120],
    ['maglev_train', 'rail_waystation', 'radar', 'garrison_strongpoint', 'holoMall', 'worksParcelHive'],
    'Maglev route, stations, radar, garrison strongpoint, elevated mall, parcel hive.',
    ['comm-working-shutters-and-windows', 'comm-ironbloom-union-props-and-fleet', 'comm-shared-chime-and-radio-audio'],
    'Office shutters, toy train in miniature district, thumbnail-rubbed paper, and outgoing train announcements echoed in glassbone-04.'
  ),
  audit(
    'ironbloom-05',
    'ironbloom',
    'The rolling mill',
    'docs/campaign/operations/ironbloom/05.md',
    [130, 140],
    ['iron_bastion', 'garrison_strongpoint', 'bridge_span_holo', 'worksRollingMill', 'modularClinicBlock'],
    'Iron Bastion relief, garrisons, Holo-Bridge, rolling mill, and clinic blocks.',
    ['comm-ironbloom-foundry-machinery', 'comm-ironbloom-union-props-and-fleet', 'comm-faction-audio-foley-pack'],
    'Traversing slab & barrier animation, checkered union livery, voter-numbered hands, and cutoff descending roller whistle.'
  ),
  audit(
    'ironbloom-06',
    'ironbloom',
    'The weight of a ship',
    'docs/campaign/operations/ironbloom/06.md',
    [145, 115],
    ['MARSH', 'FORD', 'geotap', 'towrig', 'gantryCrane', 'acidSluiceGate'],
    'Marsh, ford slowdown, geothermal tap, union recovery tow rigs, crane, quarantine props.',
    ['comm-tidal-and-waterline-states', 'comm-weighbridge-scale-and-display', 'comm-shared-chime-and-radio-audio'],
    'Three waterline states, paired hook/underwater whistle shared with chitin-06, barge impressions, scale needles, and little square.'
  ),
  audit(
    'ironbloom-07',
    'ironbloom',
    'A show of hands',
    'docs/campaign/operations/ironbloom/07.md',
    [155, 145],
    ['relay_pylon', 'turret', 'helipad', 'dropship', 'artillery', 'wall'],
    'Power influence, supporting turrets, flight deck, dropship, cannon, upgraded walls.',
    ['comm-working-shutters-and-windows', 'comm-ironbloom-union-props-and-fleet', 'comm-faction-audio-foley-pack'],
    'Hand windows, three battered instruments, and a hall-layered march with local stomp plus radio parts.'
  ),
  audit(
    'ironbloom-08',
    'ironbloom',
    'Walk the line',
    'docs/campaign/operations/ironbloom/08.md',
    [170, 110],
    ['worksPaddockClub', 'worksPitLift', 'sentry_mech', 'cryo_leak_tank', 'bridge_span_solid'],
    'Circuit district, paddock club, pit lift, sentry mechs, coolant slowdown, elevated bridges.',
    ['comm-ironbloom-union-props-and-fleet', 'comm-faction-audio-foley-pack'],
    'Instructor livery, roll-away test fleet, snapping hot chalk, and dual open-speaker vs cab takes of Venn.'
  ),
  audit(
    'ironbloom-09',
    'ironbloom',
    "A gate's work",
    'docs/campaign/operations/ironbloom/09.md',
    [135, 150],
    ['sectorEdgeBlastPortal', 'collapsible_gantry', 'bridge_span_solid', 'bridge_span_holo'],
    'Customs gate, gantry, warning paint, dual bridge states as blocking references.',
    ['comm-ironbloom-foundry-machinery', 'comm-weighbridge-scale-and-display', 'comm-faction-audio-foley-pack'],
    'Giant gate with walkable flat reverse, recessed hinged gun mounts, dual-FOV weight display, decades-apart greetings, and bus-brake gate slide.'
  ),

  // Glassbone (10 sheets)
  audit(
    'glassbone-home',
    'glassbone',
    'The dead-letter office',
    'docs/campaign/operations/glassbone/home.md',
    [40, 65],
    ['alleyWeaveMill', 'skybridgeTwin', 'alleyRecordStall', 'vertSignTower'],
    'Loom district, skybridge, record shop, vertical blade signs.',
    [
      'comm-paper-receipt-and-stamp-kit',
      'comm-platform-crowds-and-seated-actors',
      'comm-working-shutters-and-windows',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-faction-audio-foley-pack',
    ],
    'Permanently creased paper corners, 4 apartment window answers, projector, walking newspaper shadow, and wet-shirt hot-press room tone.'
  ),
  audit(
    'glassbone-01',
    'glassbone',
    'The long way round',
    'docs/campaign/operations/glassbone/01.md',
    [55, 75],
    ['neonCapsuleHotel', 'alleyRecordStall', 'ramenArcade', 'alleyWashCourt', 'scout'],
    'Capsule hotel, record stall, ramen arcade, wash court, optical cloak.',
    ['comm-glassbone-optical-and-mirror-rig', 'comm-faction-audio-foley-pack'],
    'Relay of tiny enamel street eyes, rotating-shutter yellow seal, and 12s club record plus heat-warped cousin.'
  ),
  audit(
    'glassbone-02',
    'glassbone',
    'Night pharmacy',
    'docs/campaign/operations/glassbone/02.md',
    [75, 90],
    ['glassbone_mirror_prism', 'droid', 'spLotusReedBed', 'alleyDyeHouse', 'cyberBazaarPavilion'],
    'Photonic links, water-capable droids, lotus pool, dye house, pavilion.',
    ['comm-glassbone-optical-and-mirror-rig', 'comm-working-shutters-and-windows', 'comm-faction-audio-foley-pack'],
    'Window repeat of Pell decoupled from units, three working pharmacy shutters, and Rill bottle tones with contact-mic hum.'
  ),
  audit(
    'glassbone-03',
    'glassbone',
    'A city in arrears',
    'docs/campaign/operations/glassbone/03.md',
    [120, 120],
    ['salvageNode', 'cryoStorageSpheres', 'worksMemorySpine', 'holoBillboard'],
    'Salvage Relays, refrigeration yard, server memory spine, neon exchange boards.',
    ['comm-glassbone-courier-props', 'comm-platform-crowds-and-seated-actors', 'comm-faction-audio-foley-pack'],
    'Hooded bike, two mouths at bid board, four legible rack silhouettes, brass gallery timer hand, and single-breath auctioneer.'
  ),
  audit(
    'glassbone-04',
    'glassbone',
    'Signed in passing',
    'docs/campaign/operations/glassbone/04.md',
    [125, 70],
    ['radar', 'maglev_train', 'stealth_biopark_tree', 'conveyorRun', 'worksWaxPress'],
    'Optical scan, full maglev loop, cover park, cargo conveyor, wax press.',
    ['comm-glassbone-optical-and-mirror-rig', 'comm-glassbone-courier-props', 'comm-shared-chime-and-radio-audio'],
    'Broken-circle projection, ticking catcher, Ironbloom horn mixed through metal lid, and sun-faded monster posters.'
  ),
  audit(
    'glassbone-05',
    'glassbone',
    'Side effects',
    'docs/campaign/operations/glassbone/05.md',
    [125, 130],
    ['habBlock', 'neonCapsuleHotel', 'street_transformer', 'aegis_dome', 'glassbone_mirror_prism'],
    'Cascade apartments, capsule hotel, urban transformer, dome, faction optics.',
    [
      'comm-platform-crowds-and-seated-actors',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-faction-audio-foley-pack',
    ],
    'Six dissimilar actors on one breath track, coin-to-stamp bite reveal, and illustrated mirrored waiting-room insert.'
  ),
  audit(
    'glassbone-06',
    'glassbone',
    'Where the streets are gone',
    'docs/campaign/operations/glassbone/06.md',
    [140, 125],
    ['sunken_harbor', 'automatedDockCrane', 'skyGardenTerrace', 'WATER', 'skimmer'],
    'Drowned port, collector cranes, roof gardens, tidal canals, skimmers.',
    ['comm-tidal-and-waterline-states', 'comm-glassbone-courier-props', 'comm-faction-audio-foley-pack'],
    'Submerged address decal set, 6-frame almost-turning head, photographer basket under ripples, and projected water door slam.'
  ),
  audit(
    'glassbone-07',
    'glassbone',
    'Damages',
    'docs/campaign/operations/glassbone/07.md',
    [155, 145],
    ['maglev_train', 'stealth_biopark_tree', 'alleyStarlightCinema', 'interceptor', 'logistics_drone'],
    'Maglev movement & derailment, stealth park, cinema, air/drone counterplay.',
    ['comm-glassbone-optical-and-mirror-rig', 'comm-faction-audio-foley-pack'],
    'Cutoff train horn revealing loud brushes and glass corrections ending on unfinished HIGH sign.'
  ),
  audit(
    'glassbone-08',
    'glassbone',
    'The address on the back',
    'docs/campaign/operations/glassbone/08.md',
    [85, 80],
    ['gauntlet_blackout', 'dropship', 'RAMP', 'CLIFF'],
    'Gauntlet fixed force, airlift, high ground, ion weather.',
    ['comm-glassbone-optical-and-mirror-rig', 'comm-glassbone-courier-props', 'comm-faction-audio-foley-pack'],
    'Local storm closure, perforated locker-reflection mask, ceramic shoe clicks, and pool-drain children choir cut after last light.'
  ),
  audit(
    'glassbone-09',
    'glassbone',
    'Hand to hand',
    'docs/campaign/operations/glassbone/09.md',
    [145, 95],
    ['glassbone_mirror_prism', 'skimmer', 'singularity_core', 'alleyWashCourt'],
    'Prism splitting, skimmers, carrier beacon, industrial clothing rows.',
    [
      'comm-paper-receipt-and-stamp-kit',
      'comm-glassbone-courier-props',
      'comm-working-shutters-and-windows',
      'comm-faction-audio-foley-pack',
    ],
    'Paper tag storm, gently swinging boots, three shutter mechanics, signed weight-transfer receipt, and three ordinary freight noises.'
  ),

  // Chitin (10 sheets)
  audit(
    'chitin-home',
    'chitin',
    'The place for little things',
    'docs/campaign/operations/chitin/home.md',
    [55, 55],
    ['sporeFern', 'marshFungus', 'rootBed', 'viridian'],
    'Coral growth, ground clutter, small spore bodies, root colors.',
    ['comm-long-mother-colossus-kit', 'comm-chitin-home-and-spoon-props', 'comm-faction-audio-foley-pack'],
    'Room darkening as overhead foot passes, two-height breathing wall, reversible spoon cluster, cork postman, and two-sided sugar tin.'
  ),
  audit(
    'chitin-01',
    'chitin',
    'The bitter patch',
    'docs/campaign/operations/chitin/01.md',
    [65, 65],
    ['caldera', 'geovent_plume', 'cyberPineGrove', 'sporeFern', 'droid'],
    'Terraced caldera, two seep vents, fir & mineral coral, pounce & regeneration.',
    ['comm-chitin-brood-creatures-and-tracks', 'comm-faction-audio-foley-pack'],
    'Inverted measuring animal with replaceable feet, moss imprints, dual footfalls, and height-blurring family chorus.'
  ),
  audit(
    'chitin-02',
    'chitin',
    'Supper',
    'docs/campaign/operations/chitin/02.md',
    [90, 85],
    ['rootBed', 'harvester', 'viridian', 'SEEP'],
    'Cultivated roots, germination, harvester pathing, crystal harvest.',
    ['comm-chitin-brood-creatures-and-tracks', 'comm-chitin-home-and-spoon-props'],
    'Sleeping trains built from Grazer segments, wet-clay belly prints, outgoing rings, and worn 6-tooth musical fare gate.'
  ),
  audit(
    'chitin-03',
    'chitin',
    'Milk teeth',
    'docs/campaign/operations/chitin/03.md',
    [115, 110],
    ['viridian', 'DIRT', 'scrapPile', 'salvager'],
    'Viridian, spent terrain, crystal regrowth outside shaved cuts, scrap harvesting.',
    ['comm-chitin-brood-creatures-and-tracks', 'comm-shared-chime-and-radio-audio'],
    'Little legs clinging to moving wing, reversing announcement shared with aurelia-03, hooked white tooth, and dry bite cut.'
  ),
  audit(
    'chitin-04',
    'chitin',
    'Forty hooks',
    'docs/campaign/operations/chitin/04.md',
    [115, 105],
    ['tunnelPortalArch', 'alleyStarlightCinema', 'cableSpool', 'engineer'],
    'Building capture, short tunnels, industrial fans, movie house, cable yard.',
    [
      'comm-chitin-brood-creatures-and-tracks',
      'comm-platform-crowds-and-seated-actors',
      'comm-faction-audio-foley-pack',
    ],
    'Forty visibly different hanging weights on one bar, air through fabric, nine-throat film audience, and close right-channel drip.'
  ),
  audit(
    'chitin-05',
    'chitin',
    'A body for the journey',
    'docs/campaign/operations/chitin/05.md',
    [125, 125],
    ['acidIslet', 'voltaic', 'chitin_morph_cocoon', 'harvester'],
    'Atoll, material harvest, Voltaic, doctrine effects, morph cocoon.',
    ['comm-long-mother-colossus-kit', 'comm-chitin-home-and-spoon-props', 'comm-faction-audio-foley-pack'],
    'Giant body terrain detail in 3 growth states with curled foot, drying cloth-like membrane roads, and score-swallowing heartbeat.'
  ),
  audit(
    'chitin-06',
    'chitin',
    'The weight of a ship',
    'docs/campaign/operations/chitin/06.md',
    [135, 115],
    ['slag_delta', 'worksCatchExchange', 'droidbay', 'sleeper'],
    'Braided delta, fish auction market, Incubator and Ambush-Cyst.',
    [
      'comm-shared-chime-and-radio-audio',
      'comm-tidal-and-waterline-states',
      'comm-platform-crowds-and-seated-actors',
      'comm-chitin-home-and-spoon-props',
    ],
    'Switchboard version of ironbloom-06 whistle pair, 3 muddy floor states, ward followers, marking arm, and vendor-by-vendor audio return.'
  ),
  audit(
    'chitin-07',
    'chitin',
    'A hole in the choir',
    'docs/campaign/operations/chitin/07.md',
    [145, 120],
    ['mcv', 'rootBed', 'dropship', 'MARSH', 'bushMoss'],
    'Matriarch expansion, rooted cultivation, troop airlift, fen, vines.',
    ['comm-chitin-brood-creatures-and-tracks', 'comm-faction-audio-foley-pack'],
    'Food blisters, dual-flow sap twig, multi-legged bud, and separated dual-channel family recordings.'
  ),
  audit(
    'chitin-08',
    'chitin',
    'What the mouth is for',
    'docs/campaign/operations/chitin/08.md',
    [175, 160],
    ['RAMP', 'tunnelPortalArch', 'chitin_morph_cocoon', 'tank'],
    'Climbing passes, collapsible portals, native Arachnid morph.',
    ['comm-long-mother-colossus-kit'],
    'Articulated edge foot with reef growth and chalk handprints at hundreds of heights while rest of creature occults the horizon.'
  ),
  audit(
    'chitin-09',
    'chitin',
    'The length of a breath',
    'docs/campaign/operations/chitin/09.md',
    [160, 75],
    ['viridian', 'rootBed', 'singularity_core', 'droid'],
    'Crystal harvesting, rooted cultivation, Vitrix healing, physical Core.',
    ['comm-chitin-brood-creatures-and-tracks', 'comm-faction-audio-foley-pack'],
    'Unison chorus mouth, tiny ceramic bridge, pressure wheel, five pipes, and direct diesel cut into rustborn-09.'
  ),

  // Aurelia (10 sheets)
  audit(
    'aurelia-home',
    'aurelia',
    'A desk with a view',
    'docs/campaign/operations/aurelia/home.md',
    [60, 45],
    ['tramHotel', 'estateSunDeck', 'flyingFishPier', 'RAMP', 'groundCar'],
    'Lobby & hotel scenery, pier, service ramp, civilian cars.',
    ['comm-aurelia-executive-and-commons-props', 'comm-faction-audio-foley-pack'],
    'Carpet roll, hotel trolley, dual-profile lampshade, wheeled felt chair, and badly tuned piano draining into a tray.'
  ),
  audit(
    'aurelia-01',
    'aurelia',
    'Welcome home',
    'docs/campaign/operations/aurelia/01.md',
    [75, 65],
    ['aurelia_aegis_pod', 'automatedDockCrane', 'acidSluiceGate', 'sunken_harbor'],
    'Personal shields, outlying harbor vehicles, dock crane, control sluice.',
    [
      'comm-aurelia-lectern-and-dock-bird',
      'comm-shared-hat-and-hook-props',
      'comm-tidal-and-waterline-states',
      'comm-faction-audio-foley-pack',
    ],
    'Seaweed-draped lectern, incoming hat, 3 lock-basin depths, and dock bird working a public microphone over underwater hymn.'
  ),
  audit(
    'aurelia-02',
    'aurelia',
    'Cost of living',
    'docs/campaign/operations/aurelia/02.md',
    [80, 85],
    ['helios_commons', 'spSolarCanopyArray', 'heliostatReceiverTower', 'spWindChimeTotem'],
    'Garden Ringline, copper thermal works, heliostats, wind chimes.',
    ['comm-aurelia-executive-and-commons-props', 'comm-faction-audio-foley-pack'],
    'Hands unfolding from leaves, plant-packed cart hiding wheels, Fen list, and dawn fingernails touching glass.'
  ),
  audit(
    'aurelia-03',
    'aurelia',
    'The second column',
    'docs/campaign/operations/aurelia/03.md',
    [120, 125],
    ['skimmer', 'salvager', 'storageTankCluster', 'vitrix_basin'],
    'Hover movement, shore-bound salvage crawler, reserve tanks as scenery.',
    ['comm-tidal-and-waterline-states', 'comm-shared-chime-and-radio-audio'],
    'Underwater carriage numbers, moving clear-water patch, reversing announcement shared with chitin-03, and back-of-paper transition.'
  ),
  audit(
    'aurelia-04',
    'aurelia',
    'High water mark',
    'docs/campaign/operations/aurelia/04.md',
    [125, 120],
    ['highwayTollBooth', 'highwayGantrySpan', 'cryoStorageSpheres', 'radar', 'WATER'],
    'Toll gantries, freight arms, refrigerated freight, LEO scan, road and sea.',
    [
      'comm-sunday-mobile-convoy-structures',
      'comm-aurelia-executive-and-commons-props',
      'comm-paper-receipt-and-stamp-kit',
      'comm-shared-chime-and-radio-audio',
    ],
    'Three offices on wheels, swaying printing balcony, shared paper spill, mountain-wrapped cheese, and accelerating impact printer.'
  ),
  audit(
    'aurelia-05',
    'aurelia',
    'Risk pool',
    'docs/campaign/operations/aurelia/05.md',
    [145, 135],
    ['maglev_car', 'rail_waystation', 'substation', 'aurelia_aegis_pod'],
    'Maglev cars, station stops, freight loop geometry, visor shields, Grid Substation.',
    ['comm-platform-crowds-and-seated-actors', 'comm-faction-audio-foley-pack'],
    'Five independent arrivals, non-colliding platform traveler crowds, baggage rack, and improvising station announcer.'
  ),
  audit(
    'aurelia-06',
    'aurelia',
    'An independent survey',
    'docs/campaign/operations/aurelia/06.md',
    [165, 150],
    ['launchpad', 'orbital_starship', 'terrace_mesa', 'geovent_plume', 'geotap'],
    'Full launch sequence, orbital sweeps, mesas, vents, and geothermal taps.',
    ['comm-paper-receipt-and-stamp-kit', 'comm-aurelia-executive-and-commons-props', 'comm-faction-audio-foley-pack'],
    'Paper contact strip, powered survey-mirror shadow separate from sunlight, wind cups, and child breath intake under launch callouts.'
  ),
  audit(
    'aurelia-07',
    'aurelia',
    'The draw',
    'docs/campaign/operations/aurelia/07.md',
    [150, 150],
    ['spSundialTotem', 'spSupertreeTower', 'spMarketPavilion', 'wonder_stage1', 'wonder_stage2', 'wonder_stage3'],
    'Sundial, Supertree, copper market, working Spire stages.',
    ['comm-aurelia-executive-and-commons-props', 'comm-faction-audio-foley-pack'],
    'Paper birds, row of glass bulbs, turning parade cars, and close ticking lottery drum with scraping folded paper.'
  ),
  audit(
    'aurelia-08',
    'aurelia',
    'Going concern',
    'docs/campaign/operations/aurelia/08.md',
    [145, 135],
    ['worksSkyHarbor', 'worksWingHangar', 'worksJumpPad', 'dropship', 'interceptor'],
    'Sky harbor, wing hangar, jump pads, airlift, Interceptors.',
    ['comm-aurelia-executive-and-commons-props', 'comm-working-shutters-and-windows', 'comm-faction-audio-foley-pack'],
    'Hoisted nursery cradles, mechanical portrait shutter, and Director phrase shifting between borrowed and native voices on a breath.'
  ),
  audit(
    'aurelia-09',
    'aurelia',
    'Eleven seconds of gold',
    'docs/campaign/operations/aurelia/09.md',
    [150, 115],
    ['aurelia_aegis_pod', 'aegis_dome', 'skimmer', 'gantryCrane'],
    'Personal and dome shields, water-capable Valkyries, harbor gantries.',
    ['comm-aurelia-lectern-and-dock-bird', 'comm-platform-crowds-and-seated-actors', 'comm-faction-audio-foley-pack'],
    'Eleven separately dimmable roof panes, battered lectern on stilts, bird one-word cue, and sheltered crowd field recording.'
  ),

  // Rustborn (10 sheets)
  audit(
    'rustborn-home',
    'rustborn',
    'The rolling garage',
    'docs/campaign/operations/rustborn/home.md',
    [65, 45],
    ['alleyRepairYard', 'frontierHaulTruck', 'worksTireStop', 'holoBillboard'],
    'Scrap garage, trailer props, tire stop, circuit marquees.',
    [
      'comm-rustborn-roadside-and-garage-props',
      'comm-sunday-mobile-convoy-structures',
      'comm-faction-audio-foley-pack',
    ],
    'Streaming sand foreground, cracked roadside animals, panoramic photo, welded wrong/right axle pair, and belt-driven rotating sign.'
  ),
  audit(
    'rustborn-01',
    'rustborn',
    'Cash on collection',
    'docs/campaign/operations/rustborn/01.md',
    [70, 60],
    ['towrig', 'unitWreck', 'FORD', 'fuelCanopyBay', 'rustbasin'],
    'Wreck recovery, automatic welding & tow, canyon ford, fuel canopy.',
    ['comm-rustborn-roadside-and-garage-props', 'comm-faction-audio-foley-pack'],
    'Detachable viewpoint, greasy carbon paper, vending shelves & jars, swivel chair, and twin persistent gearbox knocks.'
  ),
  audit(
    'rustborn-02',
    'rustborn',
    'Roadside attractions',
    'docs/campaign/operations/rustborn/02.md',
    [85, 85],
    ['deadTree', 'cableSpool', 'ruinedOverpass', 'salvageNode', 'wasteland'],
    'Dry orchard, cable and sign furniture, overpass, collector station.',
    ['comm-rustborn-roadside-and-garage-props', 'comm-faction-audio-foley-pack'],
    'Two versions of one enamel sign, folding cutouts, changing postcards, spring camera flash, and rolling tin on hot pavement.'
  ),
  audit(
    'rustborn-03',
    'rustborn',
    'Everything goes',
    'docs/campaign/operations/rustborn/03.md',
    [115, 100],
    ['towrig', 'salvager', 'extractor', 'RAMP', 'magnetCrane'],
    'Wreck recovery, auto-salvage, smelting research, river ramps, magnet yard.',
    [
      'comm-weighbridge-scale-and-display',
      'comm-rustborn-roadside-and-garage-props',
      'comm-shared-chime-and-radio-audio',
    ],
    'Visible scale tags, moving magnet load, mud pies, and underside echo of ironbloom-03 plank chord.'
  ),
  audit(
    'rustborn-04',
    'rustborn',
    'The free span',
    'docs/campaign/operations/rustborn/04.md',
    [145, 105],
    ['highwayTollBooth', 'cryoStorageSpheres', 'towrig', 'WATER', 'grand_causeway'],
    'Toll road, refrigerated yard, salvage hooks, water.',
    [
      'comm-weighbridge-scale-and-display',
      'comm-sunday-mobile-convoy-structures',
      'comm-paper-receipt-and-stamp-kit',
      'comm-shared-chime-and-radio-audio',
    ],
    'Bridge deck working freight scale, three house silhouettes, long paper roll, and concrete-muffled impact printer from aurelia-04.'
  ),
  audit(
    'rustborn-05',
    'rustborn',
    'The thing under the floor',
    'docs/campaign/operations/rustborn/05.md',
    [180, 100],
    ['mcv', 'factory', 'deadTree', 'RAMP', 'caravan_wastes'],
    'Packable production, Nomad Land-Trains, dry groves, ridge passes.',
    ['comm-sunday-mobile-convoy-structures', 'comm-shared-hat-and-hook-props'],
    'Working floor chart, hat visible through seven windows, and fingers walking the coastline inside a moving kitchen.'
  ),
  audit(
    'rustborn-06',
    'rustborn',
    'A house call',
    'docs/campaign/operations/rustborn/06.md',
    [160, 150],
    ['geovent_plume', 'harvester', 'siege', 'terrace_mesa'],
    'Rim vents, harvester roads, anchored siege.',
    ['comm-sunday-mobile-convoy-structures', 'comm-faction-audio-foley-pack'],
    'Pencil pressure lines matching June camera frame, very large rotating griddle, and delayed distant launch roar.'
  ),
  audit(
    'rustborn-07',
    'rustborn',
    'No fixed address',
    'docs/campaign/operations/rustborn/07.md',
    [160, 160],
    ['bridge_span_holo', 'dropship', 'mcv', 'relay_pylon'],
    'Holo-Bridges, airlift, expansion, power extenders.',
    ['comm-paper-receipt-and-stamp-kit', 'comm-sunday-mobile-convoy-structures', 'comm-faction-audio-foley-pack'],
    'Five-column brass receipt, sign-scrap type, inked address on traveling office, and satisfied bell chime as final wheel mounts.'
  ),
  audit(
    'rustborn-08',
    'rustborn',
    "School's out",
    'docs/campaign/operations/rustborn/08.md',
    [175, 145],
    ['leviathan', 'mcv', 'wall', 'highwayGantrySpan', 'highway_toll_checkpoint'],
    'War-Rig support, mobile factories, walls, highway scenes.',
    ['comm-sunday-mobile-convoy-structures', 'comm-faction-audio-foley-pack'],
    'Articulated school with nine separate tractor sockets and grown-up survivor class roll in the closing yard.'
  ),
  audit(
    'rustborn-09',
    'rustborn',
    'On the front seat',
    'docs/campaign/operations/rustborn/09.md',
    [165, 120],
    ['tyreStack', 'towrig', 'unitWreck', 'singularity_core', 'scout'],
    'Road clutter, harpoon, towing, wreck recovery, Core carry.',
    [
      'comm-sunday-mobile-convoy-structures',
      'comm-rustborn-roadside-and-garage-props',
      'comm-faction-audio-foley-pack',
    ],
    'Slow turn of school passing chair, octave engine drop on 31 kg Core load, eight pigeons, and pencil line scratched in asphalt.'
  ),

  // Shared Finale (1 sheet)
  audit(
    'last-lift',
    'shared',
    'The last lift',
    'docs/campaign/operations/last-lift.md',
    [55, 50],
    ['singularity_core', 'core_socket_ring', 'yard', 'alleyRepairYard', 'groundCar', 'pentad_concourse'],
    'Field Core carrier, Yard socket, workshops, traffic, orbital slab rim, fractured homeworld.',
    [
      'comm-last-lift-freight-car-and-groups',
      'comm-paper-receipt-and-stamp-kit',
      'comm-shared-chime-and-radio-audio',
      'comm-long-mother-colossus-kit',
      'comm-sunday-mobile-convoy-structures',
      'comm-faction-audio-foley-pack',
    ],
    'Lift car with matching pair of street landings, ten loading groups, working lathe, circular paper disk, complete 3-note chime on rim metal, and quiet radio breaths.'
  ),
];

export interface CommissionAuditSummary {
  readonly totalSheets: number;
  readonly totalCommissionGroups: number;
  readonly sharedAcrossMultipleSheets: number;
  readonly byPriority: Readonly<Record<CommissionPriority, number>>;
  readonly byDiscipline: Readonly<Record<CommissionDiscipline, number>>;
}

export function getCommissionAuditSummary(): CommissionAuditSummary {
  const byPriority: Record<CommissionPriority, number> = {
    p0_shared_critical: 0,
    p1_faction_landmark: 0,
    p2_mission_beat: 0,
    p3_audio_polish: 0,
  };
  const byDiscipline: Record<CommissionDiscipline, number> = {
    art_3d: 0,
    art_2d_decal: 0,
    vfx_anim: 0,
    audio: 0,
  };
  let sharedAcrossMultipleSheets = 0;
  for (const item of COMMISSION_CATALOG) {
    byPriority[item.priority]++;
    byDiscipline[item.discipline]++;
    if (item.reuseCount > 1) sharedAcrossMultipleSheets++;
  }
  return {
    totalSheets: SHEET_ASSET_AUDITS.length,
    totalCommissionGroups: COMMISSION_CATALOG.length,
    sharedAcrossMultipleSheets,
    byPriority,
    byDiscipline,
  };
}
