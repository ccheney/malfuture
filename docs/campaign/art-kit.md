# Vesper art kit and horizon guide

[The Last District](README.md) / [Operations](operations/README.md) / [Field guide](operations/field-guide.md)

This guide gives environment, prop, and vehicle artists a single shared scale, silhouette, weather-readability, horizon, and commission reference for Vesper before the Fracture. Typed source data lives in [`src/assets/campaign/`](../../src/assets/campaign/index.ts) and is validated against the live model library by [`tests/campaignArtKit.test.ts`](../../tests/campaignArtKit.test.ts).

## Shared scale and framing rules

All 45 mission sheets and 5 home yards sit inside the existing `192 x 192` tile grid (`TILE_SIZE = 2` world units, `384 x 384` world units total) rendered with crisp `#111318` Ligne-Claire ink outlines at `48 deg` camera pitch, `45 deg` yaw, and `34 deg` FOV ([`src/engine/camera.ts`](../../src/engine/camera.ts), [`src/assets/palette.ts`](../../src/assets/palette.ts)).

- **Walkway clearance**: keep at least `2` tiles (`4` world units) clear on the tightest public footpath so two combat droids (`0.36` world-unit collision radius) pass abreast.
- **Vehicle lane clearance**: keep at least `3` tiles (`6` world units) clear on vehicle roads, with a `6`-tile (`12` world-unit) turning apron at each convoy endpoint.
- **Production exit apron**: every structure that trains units or accepts harvesters/salvagers requires a `1`-tile unobstructed south exit apron matching its footprint width ([`tests/repoInvariants.test.ts`](../../tests/repoInvariants.test.ts)).
- **Camera-side foreground rule**: the default camera views from southwest looking northeast. At `48 deg` pitch, a foreground structure of height `H` occludes `H / tan(48 deg) = 0.90 x H` world units behind it along the SW-to-NE axis. Place skyline towers north or east of streets, or reserve an empty SW forecourt so couriers and delivery bays stay unobstructed.
- **Airlift reach**: troop dropship hops cover up to `48` world units (`24` tiles) between loading and landing pads ([`docs/campaign/operations/field-guide.md`](operations/field-guide.md)).

### Measured scale envelopes

All heights and widths below are measured directly from live meshes built by [`buildCpuModels()`](../../src/assets/models.ts).

| Class | Representative IDs | Width (wu) | Height (wu) | Footprint (tiles) | Layout rule |
| --- | --- | --- | --- | --- | --- |
| Ambient traffic & pedestrians | `civilian`, `groundCar`, `hoverCar` | `0.11-0.21` | `0.12-0.24` | none | Intentionally tiny so combat droids always dominate |
| Light droids & specialists | `droid`, `engineer` | `0.65-0.95` | `0.63-0.97` | none | Radius `0.36-0.38`; 2-tile walkway minimum |
| Scouts & skimmers | `scout`, `skimmer` | `0.90-1.40` | `0.60-1.17` | none | Radius `0.65`; clears awnings and gantry arches |
| Armor, harvesters & tow rigs | `tank`, `harvester`, `towrig` | `1.30-1.70` | `0.91-1.57` | none | Radius `0.82-0.92`; 3-tile lane and 6-tile apron |
| Readable street props | `streetLamp`, `marketStall`, `alleyWashCourt`, `alleySoupKitchen` | `0.34-2.20` | `0.24-2.15` | `1 x 1` | Stay below `2.2` wu so curbs never hide couriers |
| Faction structures & mid-rise | `yard`, `refinery`, `factory`, `neonCapsuleHotel`, `worksBellowsHall` | `2.70-9.70` | `2.56-8.45` | `3 x 2` to `5 x 3` | Reserve 1-tile south exit apron for active bays |
| Hero spires & wonders | `megaTower`, `skylineCitadel`, `wonder` | `1.90-9.70` | `8.20-13.00` | `5 x 5` | North/east backdrop only, or open SW forecourt |

## Day and rain readability at three camera heights

Every authored district must keep four gameplay anchors legible without HUD callouts across three camera heights (`low = 24`, `mid = 48`, `high = 88`) in both clear daylight (`timeOfDay = 0.31`) and active rain (`timeOfDay = 0.23`, wet reflections + falling rain streaks):

1. **District framing**: north/east urban blocks (`worksBellowsHall`, `neonCapsuleHotel`, `ramenArcade`, `alleyWashCourt`, `worksLadleYard`) anchor the street without southwest occlusion.
2. **Two crossing ground units**: contrasting silhouettes and team colors (vermilion Ironbloom `tank` and cobalt Glassbone `tank`) crossing perpendicular on open asphalt.
3. **Working delivery spot**: active Ironbloom `refinery` south apron, docked `harvester`, `supplyHelipad`, glowing `hologramProjectorPad`, and pulsing `alloy_pallet` cargo cache.
4. **Readable street prop**: low-height striped-awning corner cluster (`alleySoupKitchen`, `marketStall`, `vendingKioskRow`, `crosswalkSignalArch`, `streetLamp`).

Regenerate all six plates plus the skirmish baseline via `bun tools/capture-campaign-art-kit.mjs`.

### Low height (`height = 24`, close street inspection)

| Day (`low-day.png`) | Rain (`low-rain.png`) |
| --- | --- |
| ![Low camera height in daylight](../art-references/campaign/readability/low-day.png) | ![Low camera height in rain](../art-references/campaign/readability/low-rain.png) |

### Mid height (`height = 48`, default tactical play)

| Day (`mid-day.png`) | Rain (`mid-rain.png`) |
| --- | --- |
| ![Mid camera height in daylight](../art-references/campaign/readability/mid-day.png) | ![Mid camera height in rain](../art-references/campaign/readability/mid-rain.png) |

### High height (`height = 88`, district overview)

| Day (`high-day.png`) | Rain (`high-rain.png`) |
| --- | --- |
| ![High camera height in daylight](../art-references/campaign/readability/high-day.png) | ![High camera height in rain](../art-references/campaign/readability/high-rain.png) |

## Five faction silhouette kits

Palette tokens are anchored to [`PALETTE.factions`](../../src/assets/palette.ts) and verified against the five native building/unit catalogs (`buildingsByFaction`, `unitsByFaction`) and [`docs/art-references/buildings/`](../art-references/buildings/ironbloom/01_style_anchor.png).

| Command | Primary / Secondary / Glow | Silhouette language & ground cue | Home district & reusable skins | Core relay carrier | Style anchor |
| --- | --- | --- | --- | --- | --- |
| **Ironbloom Syndicate** | `#e25236` / `#e8b339` / `#ff7a52` | Cast-iron blocks, chamfered furnaces, twin smokestacks, yellow gantry frames; molten-amber furnace glow against dark wet steel | Triad Foundry (`worksBellowsHall`, `worksLadleYard`, `worksRollingMill`, `worksCoalKiln`, `alleyWashCourt`, `alleySoupKitchen`) | `droid` (K-9 Striker) | [ironbloom anchor](../art-references/buildings/ironbloom/01_style_anchor.png) |
| **Glassbone Collective** | `#2b9bf0` / `#f5c438` / `#5ec4ff` | Faceted obsidian prisms, swept gull-wing canopies, razor glass fins, cyan photonic halos; high-contrast cobalt-cyan needles cutting rain streets | Blackout Megaplex (`alleyRecordStall`, `alleyDyeHouse`, `alleyStarlightCinema`, `worksMemorySpine`, `worksWaxPress`) | `engineer` (Prism Gyro-Node) | [glassbone anchor](../art-references/buildings/glassbone/01_style_anchor.png) |
| **Chitin Covenant** | `#c842ff` / `#9eff38` / `#e07bff` | Segmented purple-slate carapace, pale bone ribcages, pulsing bio-sacs, root beds; curved organic profiles breaking rectilinear city grids | Twin Seep Caldera (`worksCatchExchange`, `estateTideLab`, `worksTideCrane`, `rootBed`, `chitin_morph_cocoon`) | `droid` (Mantis Stalker) | [chitin anchor](../art-references/buildings/chitin/01_style_anchor.png) |
| **Aurelia Directorate** | `#dce8f5` / `#f2c144` / `#38e8ff` | Vaulted porcelain-white aerospace shells, gilded collars, stepped flight decks, cyan aegis cores; bright white-gold hovering profiles over puddles | Kite & Helios Commons (`worksSkyHarbor`, `worksWingHangar`, `worksJumpPad`, `estateGlassManor`, `estateSunDeck`) | `skimmer` (Valkyrie Skimmer) | [aurelia anchor](../art-references/buildings/aurelia/01_style_anchor.png) |
| **Rustborn Nomads** | `#d96326` / `#f2a92c` / `#ff8533` | Welded cargo containers, corrugated Quonset bays, exposed diesel manifolds, swinging tow derricks; asymmetric burnt-orange convoy silhouettes | Sunday Convoy (`alleyRepairYard`, `worksTireStop`, `worksPaddockClub`, `worksPitLift`, `wreckagePile`) | `scout` (Dune-Ripper Technical) | [rustborn anchor](../art-references/buildings/rustborn/01_style_anchor.png) |

## Reusable city kits and terrain inventory

All IDs below exist in [`buildCpuModels()`](../../src/assets/models.ts), [`createEnvironment()`](../../src/assets/environment/catalog.ts), [`DEFAULT_SCENE_KITS`](../../src/game/map/sceneKits/index.ts), [`BIOME`](../../src/game/map/constants.ts), and [`src/game/map/mapThemes.ts`](../../src/game/map/mapThemes.ts). The structured catalog lives in [`src/assets/campaign/inventory.ts`](../../src/assets/campaign/inventory.ts).

### On-hand city and prop kits

| Kit ID | Source pool | Verified representative IDs | Primary campaign uses |
| --- | --- | --- | --- |
| `foundry-and-works-districts` | `scenery` (`districtSkins`) | `worksBellowsHall`, `worksLadleYard`, `worksRollingMill`, `worksCoalKiln`, `worksTideCrane`, `worksCatchExchange`, `worksPaddockClub`, `worksPitLift`, `worksTireStop`, `worksMemorySpine`, `worksWaxPress`, `worksSkyHarbor`, `worksParcelHive`, `worksWingHangar`, `worksJumpPad` | Industrial wards, fish markets, server districts, sky harbors |
| `alley-and-neighborhood-blocks` | `scenery` | `alleyWashCourt`, `alleySoupKitchen`, `alleyRecordStall`, `alleyDyeHouse`, `alleyStarlightCinema`, `alleyRepairYard`, `alleyTeaHouse`, `latePharmacy`, `signalBaths`, `courierExchange`, `printWorkshop`, `radioKitchen`, `clinicTerraces`, `tramHotel` | Street-level errands, clinics, cinemas, dead-letter offices |
| `civic-and-street-furniture` | `prop` | `neonCapsuleHotel`, `ramenArcade`, `marketStall`, `streetLamp`, `crosswalkSignalArch`, `neonLanternArch`, `vendingKioskRow`, `parkedCar`, `cyberCrateCluster`, `habBlock`, `modularClinicBlock`, `skybridgeTwin`, `holoMall`, `holoBillboard`, `vertSignTower`, `steamVentGrate`, `hologramProjectorPad` | Blackout streets, passable kerb accents, crosswalks |
| `industrial-harbor-and-scrap` | `prop` | `automatedDockCrane`, `gantryCrane`, `magnetCrane`, `cargoContainerYard`, `containerStack`, `harborQuayWall`, `mooredCargoBarge`, `harborBeaconLighthouse`, `acidSluiceGate`, `industrialComplex`, `refineryColumnCluster`, `scrapRecyclerYard`, `fuelCanopyBay`, `cryoStorageSpheres`, `mineHeadframe`, `quarryCrusher`, `storageTankCluster`, `tyreStack` | Docks, locks, breakers, quarries, coastal refineries |
| `transit-bridges-and-maglev` | `expansion` | `maglev_train`, `maglev_car`, `rail_waystation`, `bridge_span_holo`, `bridge_span_solid`, `bridge_kiosk`, `collapsible_gantry`, `substation`, `garrison_strongpoint`, `watch_post`, `overwatch_spire`, `skydrop_pad` | Night Service rail ring, Holo-Bridges, customs checkpoints |
| `delivery-and-core-anchors` | `expansion` | `singularity_core`, `core_socket_ring`, `sacred_resonator`, `supply_drop_pod`, `alloy_pallet`, `nano_kit`, `nano_gantry`, `vitrix_canister`, `corporate_vault`, `geo_reactor`, `sentry_mech` | Working delivery spots, Core handoff plates, Pentad Yard |
| `solarpunk-helios-commons` | `prop` | `spSupertreeTower`, `spSundialTotem`, `spMarketPavilion`, `spConservatoryDome`, `spTransitPavilion`, `spSkybridgeGallery`, `spLotusReedBed`, `spWindChimeTotem`, `spTimberFootbridge`, `spToolShareKiosk`, `spArtNouveauLamp`, `spBanyanGrove`, `spBlossomTree` | Helios Commons, garden wards, lotus pools |
| `hinterland-nature-and-marina` | `prop` | `rockCrag`, `boulderField`, `rockSpire`, `cyberPineGrove`, `treeCluster`, `deadTree`, `reedBed`, `marshFungus`, `sporeFern`, `bushMoss`, `geothermalWellhead`, `ashMothSwarm` | Calderas, dry orchards, deltas, intact rural slopes |
| `ambient-traffic-and-debris` | `ambient` | `civilian`, `groundCar`, `hoverCar`, `orbital_booster`, `orbital_starship`, `swarmKite` | Background street motion, Starshield launches, survey kites |
| `scene-kits-curated` | `sceneKit` | `monorail_transfer_overpass`, `highway_toll_checkpoint`, `waterfront_cargo_harbor`, `scrap_salvage_lot`, `transit_kiosk_plaza`, `refinery_flare_works`, `bio_conservatory_glade`, `sp_helios_conservatory`, `sp_artisan_market`, `rule_bridge`, `rule_relic`, `rule_waystation` | Pre-assembled street clusters and objective vignettes |

### Terrain biome materials (`BIOME`)

| Biome | ID | Day hex | Passable | Rain wetness cue | Campaign use |
| --- | --- | --- | --- | --- | --- |
| `DIRT` | `0` | `#9d6146` | Yes | Darkens to sienna mud holding tire tracks | Convoy roads, mine camps, foundry sand fans |
| `CONCRETE` | `1` | `#505964` | Yes | Slick specular joints; painted bay lines stay sharp | Starter yards, quays, Pentad foundation |
| `ASPHALT` | `2` | `#343c47` | Yes | Glossy puddle reflections bounce warm lamps | Primary roads and high-contrast unit crossings |
| `MARSH` | `3` | `#2d5444` | Yes | Low mist over reeds frames dry causeways | Slag Delta banks, Chitin nursery beds |
| `SEEP` | `4` | `#86db63` | No | Emissive chartreuse pierces rain haze | Twin Seep vents, live Viridian fault lines |
| `CLIFF` | `5` | `#6e483a` | No | Stepped strata ink lines mark closed edges | Quarry walls, sunken avenues, terrace risers |
| `WATER` | `6` | `#1a6f82` | No | Rain ripples and coastal steam over warm sea | Polar strait, flooded baths, harbor locks |
| `FORD` | `7` | `#3d9399` | Yes | Pebble highlights and foam wakes show crossings | Tidal flats, delta fords, canyon washes |
| `RAMP` | `8` | `#7a6c5e` | Yes | Chevron strips and wet grip grooves | Bridges, dock slopes, elevated highway ramps |

## Horizon references and skirmish preservation

Three distinct horizon states separate pre-Fracture Vesper, the Day 12 ascent, and post-Fracture skirmish. Formal palette, fog, allowed/forbidden element lists, and skirmish preservation checks live in [`src/assets/campaign/horizons.ts`](../../src/assets/campaign/horizons.ts).

**Skirmish preservation contract**: the existing orbital renderer ([`src/engine/render/worldRim.ts`](../../src/engine/render/worldRim.ts), [`src/engine/render/homeworld.ts`](../../src/engine/render/homeworld.ts), [`src/engine/render/orbitalIslands.ts`](../../src/engine/render/orbitalIslands.ts), [`src/engine/shaders/spaceSky.glsl`](../../src/engine/shaders/spaceSky.glsl), [`src/engine/shaders/worldRim.glsl`](../../src/engine/shaders/worldRim.glsl)) remains untouched and stays the default `'fractured'` horizon for all skirmish maps.

### 1. Intact horizon (`intact`) - Days 1 to 12 pre-Fracture

- **Must show**: continuous warm tea-colored polar sea (`#4b635b`), distant ring-cities marked by factory steam plumes, freight rail spans, survey kites, bright distant polar ice cap (`#ebf1ef`), and ordinary coastal daylight or rain cloud decks (`#9cc6b4` haze).
- **Must hide**: stars, deep-space nebula, orbital abyss drop, sheared rock slab rim, detached orbital islands, fractured homeworld mesh, and polar lava fissures.

![Intact Vesper horizon reference](../art-references/campaign/horizons/intact-vesper.png)

### 2. Rising horizon (`rising`) - Day 12 Fracture ascent (`last-lift.md`)

- **Must show**: sheared curb edges with exposed green-white Vitrix roots, staggered approach slabs bridged by single-trip freight lift frames, parting cloud banks, ropes of tea-colored seawater rising and freezing into ice mist, emerging white-gold quarry fissures far below, and upper-zenith cobalt deepening where the first pinprick stars appear behind the end of the line.
- **Must hide**: pre-Fracture unbroken horizon, settled deep-space backdrop beneath the street, and skirmish relic-victory HUD.

![Rising district horizon reference](../art-references/campaign/horizons/rising-district.png)

### 3. Fractured horizon (`fractured`) - Post-Fracture epilogue and skirmish

- **Must show**: sheared stratified bedrock slab edge with exposed maintenance galleries, highway sign pointing into open space, detached orbital city/garden islets, deep-space starfield and teal-violet nebula, and the broken planet Vesper hanging below with three glowing polar wounds.
- **Preserves skirmish**: matches the live untouched WebGL2 skirmish view side-by-side below.

| Concept reference (`fractured-vesper.png`) | Untouched live skirmish baseline (`skirmish-baseline.png`) |
| --- | --- |
| ![Fractured Vesper concept horizon](../art-references/campaign/horizons/fractured-vesper.png) | ![Live WebGL2 skirmish orbital baseline](../art-references/campaign/horizons/skirmish-baseline.png) |

## Commission audit across all 51 sheets

Every **On hand** and **Commission** note across all 50 faction mission/home sheets plus [`last-lift.md`](operations/last-lift.md) is audited in [`src/assets/campaign/commissions.ts`](../../src/assets/campaign/commissions.ts). The audit groups missing assets into **21 commission packages** (19 reused across multiple sheets, 2 single-sheet showcase packages):

- `p0_shared_critical`: **9** cross-campaign packages (unblock overlapping days and the shared finale)
- `p1_faction_landmark`: **8** faction-defining visual kits
- `p2_mission_beat`: **3** bespoke mission-prop packs
- `p3_audio_polish`: **1** consolidated foley and voice-direction pack

### Prioritized commission packages

| Priority | Package ID | Discipline | Sheets | Reuse | Scope summary |
| --- | --- | --- | --- | --- | --- |
| `p0_shared_critical` | `comm-shared-chime-and-radio-audio` | `audio` | `ironbloom-03`, `ironbloom-04`, `ironbloom-06`, `glassbone-04`, `chitin-03`, `chitin-06`, `aurelia-03`, `aurelia-04`, `rustborn-03`, `rustborn-04`, `last-lift` | 11 | Shared plank chord, paired quarry/harbor whistles, train announcements, impact printer, and 3-note departure chime |
| `p0_shared_critical` | `comm-sunday-mobile-convoy-structures` | `art_3d` | `aurelia-04`, `rustborn-home`, `rustborn-04..09`, `last-lift` | 9 | Rolling offices/houses, welded axles, working kitchen floor chart & griddle, articulated school with 9 tractor sockets |
| `p0_shared_critical` | `comm-paper-receipt-and-stamp-kit` | `art_2d_decal` | `ironbloom-home`, `glassbone-home`, `glassbone-09`, `aurelia-04`, `aurelia-06`, `rustborn-04`, `rustborn-07`, `last-lift` | 8 | Punched card strips, 3-size paper eruptions, creased corners, long paper spill, contact strip, brass receipt, paper disk |
| `p0_shared_critical` | `comm-platform-crowds-and-seated-actors` | `art_3d` | `glassbone-home`, `glassbone-03`, `glassbone-05`, `chitin-04`, `chitin-06`, `aurelia-05`, `aurelia-09` | 7 | Non-colliding platform crowds, apartment window callers, gallery bidders, six breath-track actors, ward followers, pier shelter crowd |
| `p0_shared_critical` | `comm-working-shutters-and-windows` | `vfx_anim` | `ironbloom-04`, `ironbloom-07`, `glassbone-home`, `glassbone-02`, `glassbone-09`, `aurelia-08` | 6 | Animated office, pharmacy, vote-hand, cloakroom, and mechanical portrait shutters |
| `p0_shared_critical` | `comm-tidal-and-waterline-states` | `vfx_anim` | `ironbloom-06`, `glassbone-06`, `chitin-06`, `aurelia-01`, `aurelia-03` | 5 | Three waterline states, three lock-basin depths, three muddy delta floors, submerged street decals, clear-water patch |
| `p0_shared_critical` | `comm-weighbridge-scale-and-display` | `art_3d` | `ironbloom-06`, `ironbloom-09`, `rustborn-03`, `rustborn-04` | 4 | Quarry scale needles, bridge-deck freight scale, scrap scale tags, dual-FOV customs gate weight display |
| `p0_shared_critical` | `comm-long-mother-colossus-kit` | `art_3d` | `chitin-home`, `chitin-05`, `chitin-08`, `last-lift` | 4 | Three-state giant body terrain feature with curled foot, reef-crusted edge foot with chalk handprints, overhead darkening canopy, breathing wall |
| `p0_shared_critical` | `comm-last-lift-freight-car-and-groups` | `art_3d` | `last-lift` | 1 | Freight lift car with matching upper/lower landings, ten passenger loading groups, immediate working lathe |
| `p1_faction_landmark` | `comm-glassbone-optical-and-mirror-rig` | `vfx_anim` | `glassbone-home`, `glassbone-01`, `glassbone-02`, `glassbone-04`, `glassbone-05`, `glassbone-07`, `glassbone-08` | 7 | Enamel street eyes, rotating yellow seal, decoupled Pell window repeat, broken-circle projector, mirrored waiting room, perforated locker mask, `HIGH` sign |
| `p1_faction_landmark` | `comm-chitin-brood-creatures-and-tracks` | `art_3d` | `chitin-01`, `chitin-02`, `chitin-03`, `chitin-04`, `chitin-07`, `chitin-09` | 6 | Inverted measuring animal, moss/clay tracks, sleeping Grazer train, hooked white tooth, forty hanging weights, food blisters, directional twig, multi-legged bud, ceramic bridge, 5-pipe wheel |
| `p1_faction_landmark` | `comm-aurelia-executive-and-commons-props` | `art_3d` | `aurelia-home`, `aurelia-02`, `aurelia-04`, `aurelia-06`, `aurelia-07`, `aurelia-08` | 6 | Carpet roll, hotel trolley, dual-profile lampshade, wheeled felt chair, leaf hands, plant cart, printing balcony, survey-mirror shadow, paper birds & bulb drum, hoisted nursery cradles |
| `p1_faction_landmark` | `comm-rustborn-roadside-and-garage-props` | `art_3d` | `rustborn-home`, `rustborn-01`, `rustborn-02`, `rustborn-03`, `rustborn-09` | 5 | Streaming sand foreground, roadside animals, garage panorama, detachable viewpoint, vending jars, swivel chair, dual enamel sign, folding cutouts, postcards, moving magnet load, mud pies, eight pigeons, scratched line |
| `p1_faction_landmark` | `comm-ironbloom-foundry-machinery` | `art_3d` | `ironbloom-home`, `ironbloom-02`, `ironbloom-05`, `ironbloom-09` | 4 | Hopper chair on runners, twin heat-banded casting pits & flywheels, busted crane pose, traversing rolling slab, flat-reverse customs gate with hinged gun mounts |
| `p1_faction_landmark` | `comm-shared-hat-and-hook-props` | `art_3d` | `ironbloom-home`, `aurelia-01`, `rustborn-05` | 3 | Felt and paper duty hats fitting shared press hook, harbor arrival pier, and convoy windows |
| `p1_faction_landmark` | `comm-aurelia-lectern-and-dock-bird` | `art_3d` | `aurelia-01`, `aurelia-09` | 2 | Seaweed-draped lectern on stilts, dock bird on microphone, eleven separately dimmable gilded roof panes |
| `p1_faction_landmark` | `comm-ironbloom-shift-buses` | `art_3d` | `ironbloom-01` | 1 | Paired shift buses (May & Brother) with missing-wheel variant, clock cloth cap, painted dinner-tin lids |
| `p2_mission_beat` | `comm-ironbloom-union-props-and-fleet` | `art_3d` | `ironbloom-03`, `ironbloom-04`, `ironbloom-05`, `ironbloom-07`, `ironbloom-08` | 5 | Suspended piano & pedal linkage, scar-mouthed cart, toy train district, union livery, inked voter hands, battered march instruments, instructor fleet & snapping chalk |
| `p2_mission_beat` | `comm-glassbone-courier-props` | `art_3d` | `glassbone-03`, `glassbone-04`, `glassbone-06`, `glassbone-08`, `glassbone-09` | 5 | Hooded bike, four memory-rack silhouettes, brass gallery timer hand, sun-faded monster posters, rippled basket, 6-frame turning head, ceramic shoes, swinging boots |
| `p2_mission_beat` | `comm-chitin-home-and-spoon-props` | `art_3d` | `chitin-home`, `chitin-02`, `chitin-05`, `chitin-06` | 4 | Reversible spoon cluster, cork postman, worn 6-tooth musical fare gate, drying membrane road surfaces, survey marking arm |
| `p3_audio_polish` | `comm-faction-audio-foley-pack` | `audio` | 38 sheets across all 5 commands + `last-lift` | 38 | Dedicated foley, room tone, mechanical rhythms, and voice takes paired with visual beats (full sheet list in `src/assets/campaign/commissions.ts`) |

### Per-sheet coverage index (all 51 sheets)

Every row links directly to its source sheet and mirrors the verified `onHandIds` and `commissionIds` arrays in [`src/assets/campaign/commissions.ts`](../../src/assets/campaign/commissions.ts).

| Sheet ID | Source | Size (tiles) | Verified on-hand anchors | Commission packages |
| --- | --- | --- | --- | --- |
| `ironbloom-home` | [home.md](operations/ironbloom/home.md) | `48 x 44` | `worksCoalKiln`, `alleyWashCourt`, `cyberCrateCluster`, `parkedCar` | `comm-ironbloom-foundry-machinery`, `comm-paper-receipt-and-stamp-kit`, `comm-shared-hat-and-hook-props`, `comm-faction-audio-foley-pack` |
| `ironbloom-01` | [01.md](operations/ironbloom/01.md) | `60 x 55` | `worksBellowsHall`, `worksLadleYard`, `alleyWashCourt`, `alleySoupKitchen`, `parkedCar`, `nano_kit` | `comm-ironbloom-shift-buses`, `comm-faction-audio-foley-pack` |
| `ironbloom-02` | [02.md](operations/ironbloom/02.md) | `80 x 65` | `triad_foundry`, `gantryCrane`, `refinery`, `viridian`, `scrapPile` | `comm-ironbloom-foundry-machinery`, `comm-faction-audio-foley-pack` |
| `ironbloom-03` | [03.md](operations/ironbloom/03.md) | `110 x 90` | `automatedDockCrane`, `magnetCrane`, `scrapRecyclerYard`, `wreckagePile`, `wall` | `comm-ironbloom-union-props-and-fleet`, `comm-shared-chime-and-radio-audio` |
| `ironbloom-04` | [04.md](operations/ironbloom/04.md) | `115 x 120` | `maglev_train`, `rail_waystation`, `radar`, `garrison_strongpoint`, `holoMall`, `worksParcelHive` | `comm-working-shutters-and-windows`, `comm-ironbloom-union-props-and-fleet`, `comm-shared-chime-and-radio-audio` |
| `ironbloom-05` | [05.md](operations/ironbloom/05.md) | `130 x 140` | `iron_bastion`, `garrison_strongpoint`, `bridge_span_holo`, `worksRollingMill`, `modularClinicBlock` | `comm-ironbloom-foundry-machinery`, `comm-ironbloom-union-props-and-fleet`, `comm-faction-audio-foley-pack` |
| `ironbloom-06` | [06.md](operations/ironbloom/06.md) | `145 x 115` | `MARSH`, `FORD`, `geotap`, `towrig`, `gantryCrane`, `acidSluiceGate` | `comm-tidal-and-waterline-states`, `comm-weighbridge-scale-and-display`, `comm-shared-chime-and-radio-audio` |
| `ironbloom-07` | [07.md](operations/ironbloom/07.md) | `155 x 145` | `relay_pylon`, `turret`, `helipad`, `dropship`, `artillery`, `wall` | `comm-working-shutters-and-windows`, `comm-ironbloom-union-props-and-fleet`, `comm-faction-audio-foley-pack` |
| `ironbloom-08` | [08.md](operations/ironbloom/08.md) | `170 x 110` | `worksPaddockClub`, `worksPitLift`, `sentry_mech`, `cryo_leak_tank`, `bridge_span_solid` | `comm-ironbloom-union-props-and-fleet`, `comm-faction-audio-foley-pack` |
| `ironbloom-09` | [09.md](operations/ironbloom/09.md) | `135 x 150` | `sectorEdgeBlastPortal`, `collapsible_gantry`, `bridge_span_solid`, `bridge_span_holo` | `comm-ironbloom-foundry-machinery`, `comm-weighbridge-scale-and-display`, `comm-faction-audio-foley-pack` |
| `glassbone-home` | [home.md](operations/glassbone/home.md) | `40 x 65` | `alleyWeaveMill`, `skybridgeTwin`, `alleyRecordStall`, `vertSignTower` | `comm-paper-receipt-and-stamp-kit`, `comm-platform-crowds-and-seated-actors`, `comm-working-shutters-and-windows`, `comm-glassbone-optical-and-mirror-rig`, `comm-faction-audio-foley-pack` |
| `glassbone-01` | [01.md](operations/glassbone/01.md) | `55 x 75` | `neonCapsuleHotel`, `alleyRecordStall`, `ramenArcade`, `alleyWashCourt`, `scout` | `comm-glassbone-optical-and-mirror-rig`, `comm-faction-audio-foley-pack` |
| `glassbone-02` | [02.md](operations/glassbone/02.md) | `75 x 90` | `glassbone_mirror_prism`, `droid`, `spLotusReedBed`, `alleyDyeHouse`, `cyberBazaarPavilion` | `comm-glassbone-optical-and-mirror-rig`, `comm-working-shutters-and-windows`, `comm-faction-audio-foley-pack` |
| `glassbone-03` | [03.md](operations/glassbone/03.md) | `120 x 120` | `salvageNode`, `cryoStorageSpheres`, `worksMemorySpine`, `holoBillboard` | `comm-glassbone-courier-props`, `comm-platform-crowds-and-seated-actors`, `comm-faction-audio-foley-pack` |
| `glassbone-04` | [04.md](operations/glassbone/04.md) | `125 x 70` | `radar`, `maglev_train`, `stealth_biopark_tree`, `conveyorRun`, `worksWaxPress` | `comm-glassbone-optical-and-mirror-rig`, `comm-glassbone-courier-props`, `comm-shared-chime-and-radio-audio` |
| `glassbone-05` | [05.md](operations/glassbone/05.md) | `125 x 130` | `habBlock`, `neonCapsuleHotel`, `street_transformer`, `aegis_dome`, `glassbone_mirror_prism` | `comm-platform-crowds-and-seated-actors`, `comm-glassbone-optical-and-mirror-rig`, `comm-faction-audio-foley-pack` |
| `glassbone-06` | [06.md](operations/glassbone/06.md) | `140 x 125` | `sunken_harbor`, `automatedDockCrane`, `skyGardenTerrace`, `WATER`, `skimmer` | `comm-tidal-and-waterline-states`, `comm-glassbone-courier-props`, `comm-faction-audio-foley-pack` |
| `glassbone-07` | [07.md](operations/glassbone/07.md) | `155 x 145` | `maglev_train`, `stealth_biopark_tree`, `alleyStarlightCinema`, `interceptor`, `logistics_drone` | `comm-glassbone-optical-and-mirror-rig`, `comm-faction-audio-foley-pack` |
| `glassbone-08` | [08.md](operations/glassbone/08.md) | `85 x 80` | `gauntlet_blackout`, `dropship`, `RAMP`, `CLIFF` | `comm-glassbone-optical-and-mirror-rig`, `comm-glassbone-courier-props`, `comm-faction-audio-foley-pack` |
| `glassbone-09` | [09.md](operations/glassbone/09.md) | `145 x 95` | `glassbone_mirror_prism`, `skimmer`, `singularity_core`, `alleyWashCourt` | `comm-paper-receipt-and-stamp-kit`, `comm-glassbone-courier-props`, `comm-working-shutters-and-windows`, `comm-faction-audio-foley-pack` |
| `chitin-home` | [home.md](operations/chitin/home.md) | `55 x 55` | `sporeFern`, `marshFungus`, `rootBed`, `viridian` | `comm-long-mother-colossus-kit`, `comm-chitin-home-and-spoon-props`, `comm-faction-audio-foley-pack` |
| `chitin-01` | [01.md](operations/chitin/01.md) | `65 x 65` | `caldera`, `geovent_plume`, `cyberPineGrove`, `sporeFern`, `droid` | `comm-chitin-brood-creatures-and-tracks`, `comm-faction-audio-foley-pack` |
| `chitin-02` | [02.md](operations/chitin/02.md) | `90 x 85` | `rootBed`, `harvester`, `viridian`, `SEEP` | `comm-chitin-brood-creatures-and-tracks`, `comm-chitin-home-and-spoon-props` |
| `chitin-03` | [03.md](operations/chitin/03.md) | `115 x 110` | `viridian`, `DIRT`, `scrapPile`, `salvager` | `comm-chitin-brood-creatures-and-tracks`, `comm-shared-chime-and-radio-audio` |
| `chitin-04` | [04.md](operations/chitin/04.md) | `115 x 105` | `tunnelPortalArch`, `alleyStarlightCinema`, `cableSpool`, `engineer` | `comm-chitin-brood-creatures-and-tracks`, `comm-platform-crowds-and-seated-actors`, `comm-faction-audio-foley-pack` |
| `chitin-05` | [05.md](operations/chitin/05.md) | `125 x 125` | `acidIslet`, `voltaic`, `chitin_morph_cocoon`, `harvester` | `comm-long-mother-colossus-kit`, `comm-chitin-home-and-spoon-props`, `comm-faction-audio-foley-pack` |
| `chitin-06` | [06.md](operations/chitin/06.md) | `135 x 115` | `slag_delta`, `worksCatchExchange`, `droidbay`, `sleeper` | `comm-shared-chime-and-radio-audio`, `comm-tidal-and-waterline-states`, `comm-platform-crowds-and-seated-actors`, `comm-chitin-home-and-spoon-props` |
| `chitin-07` | [07.md](operations/chitin/07.md) | `145 x 120` | `mcv`, `rootBed`, `dropship`, `MARSH`, `bushMoss` | `comm-chitin-brood-creatures-and-tracks`, `comm-faction-audio-foley-pack` |
| `chitin-08` | [08.md](operations/chitin/08.md) | `175 x 160` | `RAMP`, `tunnelPortalArch`, `chitin_morph_cocoon`, `tank` | `comm-long-mother-colossus-kit` |
| `chitin-09` | [09.md](operations/chitin/09.md) | `160 x 75` | `viridian`, `rootBed`, `singularity_core`, `droid` | `comm-chitin-brood-creatures-and-tracks`, `comm-faction-audio-foley-pack` |
| `aurelia-home` | [home.md](operations/aurelia/home.md) | `60 x 45` | `tramHotel`, `estateSunDeck`, `flyingFishPier`, `RAMP`, `groundCar` | `comm-aurelia-executive-and-commons-props`, `comm-faction-audio-foley-pack` |
| `aurelia-01` | [01.md](operations/aurelia/01.md) | `75 x 65` | `aurelia_aegis_pod`, `automatedDockCrane`, `acidSluiceGate`, `sunken_harbor` | `comm-aurelia-lectern-and-dock-bird`, `comm-shared-hat-and-hook-props`, `comm-tidal-and-waterline-states`, `comm-faction-audio-foley-pack` |
| `aurelia-02` | [02.md](operations/aurelia/02.md) | `80 x 85` | `helios_commons`, `spSolarCanopyArray`, `heliostatReceiverTower`, `spWindChimeTotem` | `comm-aurelia-executive-and-commons-props`, `comm-faction-audio-foley-pack` |
| `aurelia-03` | [03.md](operations/aurelia/03.md) | `120 x 125` | `skimmer`, `salvager`, `storageTankCluster`, `vitrix_basin` | `comm-tidal-and-waterline-states`, `comm-shared-chime-and-radio-audio` |
| `aurelia-04` | [04.md](operations/aurelia/04.md) | `125 x 120` | `highwayTollBooth`, `highwayGantrySpan`, `cryoStorageSpheres`, `radar`, `WATER` | `comm-sunday-mobile-convoy-structures`, `comm-aurelia-executive-and-commons-props`, `comm-paper-receipt-and-stamp-kit`, `comm-shared-chime-and-radio-audio` |
| `aurelia-05` | [05.md](operations/aurelia/05.md) | `145 x 135` | `maglev_car`, `rail_waystation`, `substation`, `aurelia_aegis_pod` | `comm-platform-crowds-and-seated-actors`, `comm-faction-audio-foley-pack` |
| `aurelia-06` | [06.md](operations/aurelia/06.md) | `165 x 150` | `launchpad`, `orbital_starship`, `terrace_mesa`, `geovent_plume`, `geotap` | `comm-paper-receipt-and-stamp-kit`, `comm-aurelia-executive-and-commons-props`, `comm-faction-audio-foley-pack` |
| `aurelia-07` | [07.md](operations/aurelia/07.md) | `150 x 150` | `spSundialTotem`, `spSupertreeTower`, `spMarketPavilion`, `wonder_stage1`, `wonder_stage2`, `wonder_stage3` | `comm-aurelia-executive-and-commons-props`, `comm-faction-audio-foley-pack` |
| `aurelia-08` | [08.md](operations/aurelia/08.md) | `145 x 135` | `worksSkyHarbor`, `worksWingHangar`, `worksJumpPad`, `dropship`, `interceptor` | `comm-aurelia-executive-and-commons-props`, `comm-working-shutters-and-windows`, `comm-faction-audio-foley-pack` |
| `aurelia-09` | [09.md](operations/aurelia/09.md) | `150 x 115` | `aurelia_aegis_pod`, `aegis_dome`, `skimmer`, `gantryCrane` | `comm-aurelia-lectern-and-dock-bird`, `comm-platform-crowds-and-seated-actors`, `comm-faction-audio-foley-pack` |
| `rustborn-home` | [home.md](operations/rustborn/home.md) | `65 x 45` | `alleyRepairYard`, `frontierHaulTruck`, `worksTireStop`, `holoBillboard` | `comm-rustborn-roadside-and-garage-props`, `comm-sunday-mobile-convoy-structures`, `comm-faction-audio-foley-pack` |
| `rustborn-01` | [01.md](operations/rustborn/01.md) | `70 x 60` | `towrig`, `unitWreck`, `FORD`, `fuelCanopyBay`, `rustbasin` | `comm-rustborn-roadside-and-garage-props`, `comm-faction-audio-foley-pack` |
| `rustborn-02` | [02.md](operations/rustborn/02.md) | `85 x 85` | `deadTree`, `cableSpool`, `ruinedOverpass`, `salvageNode`, `wasteland` | `comm-rustborn-roadside-and-garage-props`, `comm-faction-audio-foley-pack` |
| `rustborn-03` | [03.md](operations/rustborn/03.md) | `115 x 100` | `towrig`, `salvager`, `extractor`, `RAMP`, `magnetCrane` | `comm-weighbridge-scale-and-display`, `comm-rustborn-roadside-and-garage-props`, `comm-shared-chime-and-radio-audio` |
| `rustborn-04` | [04.md](operations/rustborn/04.md) | `145 x 105` | `highwayTollBooth`, `cryoStorageSpheres`, `towrig`, `WATER`, `grand_causeway` | `comm-weighbridge-scale-and-display`, `comm-sunday-mobile-convoy-structures`, `comm-paper-receipt-and-stamp-kit`, `comm-shared-chime-and-radio-audio` |
| `rustborn-05` | [05.md](operations/rustborn/05.md) | `180 x 100` | `mcv`, `factory`, `deadTree`, `RAMP`, `caravan_wastes` | `comm-sunday-mobile-convoy-structures`, `comm-shared-hat-and-hook-props` |
| `rustborn-06` | [06.md](operations/rustborn/06.md) | `160 x 150` | `geovent_plume`, `harvester`, `siege`, `terrace_mesa` | `comm-sunday-mobile-convoy-structures`, `comm-faction-audio-foley-pack` |
| `rustborn-07` | [07.md](operations/rustborn/07.md) | `160 x 160` | `bridge_span_holo`, `dropship`, `mcv`, `relay_pylon` | `comm-paper-receipt-and-stamp-kit`, `comm-sunday-mobile-convoy-structures`, `comm-faction-audio-foley-pack` |
| `rustborn-08` | [08.md](operations/rustborn/08.md) | `175 x 145` | `leviathan`, `mcv`, `wall`, `highwayGantrySpan`, `highway_toll_checkpoint` | `comm-sunday-mobile-convoy-structures`, `comm-faction-audio-foley-pack` |
| `rustborn-09` | [09.md](operations/rustborn/09.md) | `165 x 120` | `tyreStack`, `towrig`, `unitWreck`, `singularity_core`, `scout` | `comm-sunday-mobile-convoy-structures`, `comm-rustborn-roadside-and-garage-props`, `comm-faction-audio-foley-pack` |
| `last-lift` | [last-lift.md](operations/last-lift.md) | `55 x 50` | `singularity_core`, `core_socket_ring`, `yard`, `alleyRepairYard`, `groundCar`, `pentad_concourse` | `comm-last-lift-freight-car-and-groups`, `comm-paper-receipt-and-stamp-kit`, `comm-shared-chime-and-radio-audio`, `comm-long-mother-colossus-kit`, `comm-sunday-mobile-convoy-structures`, `comm-faction-audio-foley-pack` |
