/**
 * Unified Map Interactable Discovery, Picking & Inspector Intel (mapObjects.ts)
 *
 * Allows players to click or hover any objective, capture spire,
 * guarded vault, singularity relic, supply cache, strongpoint, bridge, or
 * tactical terrain hazard on the map and read clear what-it-is / how-to-use /
 * reward details in the bottom-left inspector card.
 */

import { TILE_SIZE, MAP_SIZE, clamp, projectToScreen, type Mat4Like } from '../engine/math.js';
import { getTeamColor } from '../assets/palette.js';
import {
  BUILDINGS,
  CRYSTAL_CONFIG,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
  SALVAGE_INFLUENCE_RADIUS,
  STARFIRE_CONFIG,
  UNITS,
  getDefName,
} from './config.js';
import {
  CRYSTAL_NONE,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_STARFIRE,
  CRYSTAL_VOLTAIC,
  getCrystalMaxAmount,
  getCrystalUnitValue,
} from './crystalSim.js';
import { STARTER_SCRAP_ALLOY } from './mapGen.js';
import { isNewSceneRuleItem, CACHE_TYPES } from './expansionConfig.js';
import {
  getRememberedBridge,
  getRememberedCache,
  getRememberedChoke,
  getRememberedCrashedHulk,
  getRememberedCryoLeak,
  getRememberedGarrison,
  getRememberedGeoVent,
  getRememberedSacredSite,
  getRememberedSalvageNode,
  getRememberedScrapField,
  getRememberedTechLandmark,
  getRememberedTransformer,
  getRememberedVault,
  getRememberedWaystation,
} from './fogMemory.js';
import type {
  CoverField,
  MapObjectDescription,
  MapObjectKind,
  MapObjectStub,
  SceneSite,
  SimulationLike,
  WorldGraph,
} from './types.js';
import { getSceneKitById } from './map/sceneKits/index.js';
import { bridgeDisplayName } from './map/wayfindingSigns.js';

export type { MapObjectDescription, MapObjectKind, MapObjectStub };

interface MapGeoBridge {
  id?: number | string;
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  tz?: number;
  name?: string;
}

interface MapGeoTunnel {
  id?: number | string;
  x?: number;
  y?: number;
  z?: number;
  x1?: number;
  z1?: number;
  tx?: number;
  tz?: number;
  name?: string;
  kind?: string;
}

interface MapGeoEdgePortal {
  id?: number | string;
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  tz?: number;
  edge?: string;
  name?: string;
  label?: string;
}

interface MapGeoVignette {
  id?: number | string;
  x?: number;
  y?: number;
  z?: number;
  cx?: number;
  cz?: number;
  tx?: number;
  tz?: number;
  kind?: string;
  name?: string;
  label?: string;
  description?: string;
  aiLore?: string;
}

interface MapGeoData {
  bridges?: MapGeoBridge[];
  tunnels?: MapGeoTunnel[];
  edgePortals?: MapGeoEdgePortal[];
  vignettes?: MapGeoVignette[];
  sceneSites?: Array<SceneSite & { aiLore?: string }>;
  coverFields?: CoverField[];
  worldGraph?: {
    places?: Array<{ id: number; kind: string; tx: number; tz: number; name: string }>;
  };
  aiSiteLore?: Record<string, string>;
}

function resolveCryoLeakEntry(sim: SimulationLike, id: string | number, localTeam: number) {
  const leaks = sim.hazards?.cryoLeaks || [];
  const idx = Number(id) - 1;
  const cl = leaks.find((item) => item && item.id === id) || leaks[idx] || null;
  if (!cl) return null;
  const memCl = getRememberedCryoLeak(sim, cl, localTeam, false);
  return { cl, memCl, sealed: memCl.sealed };
}

export interface SceneKitLoreEntry {
  subtitle: string;
  lore: string;
  howToUse: string;
  ringBadge?: string;
}

export const SCENE_KIT_LORE: Readonly<Record<string, SceneKitLoreEntry>> = {
  // Tier 1 Vignettes (12)
  highway_toll_checkpoint: {
    subtitle: 'AUTOMATED EXPRESSWAY GATE',
    lore: 'Automated ledger gantries still scan every chassis rolling through this expressway checkpoint.',
    howToUse: 'Use the toll booths and Jersey barriers as flanking cover while denying fast highway sweeps.',
    ringBadge: 'HIGHWAY CHECKPOINT · TOLL SPAN',
  },
  convoy_wreckage: {
    subtitle: 'AMBUSHEE ARMOR CONVOY',
    lore: 'A corporate haulage column caught in crossfire—fused axles and live hazard flares still smolder.',
    howToUse: 'Stage infantry behind the wrecked haulers and watch the scorched road approach for flankers.',
    ringBadge: 'WRECK SITE · SMOULDERING HULLS',
  },
  orbital_refuel_stop: {
    subtitle: 'SYNTH-CELL SERVICE FORECOURT',
    lore: 'Automated Vitrix-fuel pumps and vending kiosks keep frontier scout columns rolling past midnight.',
    howToUse: 'Anchor patrol waypoints around the lit concrete forecourt to control the arterial intersection.',
    ringBadge: 'FORECOURT · REFUEL PAD',
  },
  geothermal_flare_station: {
    subtitle: 'CRUSTAL BLEED-OFF FLARE',
    lore: 'Deep-bore valves vent pressurized magma gas into a beacon flare visible across half the sector.',
    howToUse: 'Hold the high-ground approach; flare heat and pipeline runs frame natural ambush choke angles.',
    ringBadge: 'ENERGY NODE · HIGH FLARE',
  },
  monorail_transfer_overpass: {
    subtitle: 'ELEVATED TRANSIT CONCOURSE',
    lore: 'Commuter turnstiles sit frozen beneath the maglev girder, humming on residual grid capacitors.',
    howToUse: 'Control the plaza underpass to contest maglev rail sightlines and urban cross-traffic.',
    ringBadge: 'TRANSIT HUB · MAGLEV CORRIDOR',
  },
  waterfront_cargo_harbor: {
    subtitle: 'COASTAL FREIGHT QUAY',
    lore: 'Rust-streaked gantry cranes lean over moored barges where heavy Alloy crates once offloaded.',
    howToUse: 'Use the quay wall and container stacks to shield ranged squads guarding coastal crossings.',
    ringBadge: 'HARBOR QUAY · MARITIME FREIGHT',
  },
  tunnel_portal_deck: {
    subtitle: 'SUBTERRANEAN PORTAL APPROACH',
    lore: 'Exhaust turbines roar above armored blast doors bored straight through the cliff ridge.',
    howToUse: 'Fortify the portal apron—units funneling through the tunnel mouth are exposed to crossfire.',
    ringBadge: 'TUNNEL PORTAL · RIDGE CORRIDOR',
  },
  sector_edge_blast_portal: {
    subtitle: 'PERIMETER BULKHEAD GATEWAY',
    lore: 'Monolithic perimeter locks seal this highway spur against unlogged off-sector freight runs.',
    howToUse: 'Guard the perimeter bulkhead to intercept late-game flankers hugging the map border.',
    ringBadge: 'SECTOR GATE · PERIMETER SEAL',
  },
  bio_conservatory_glade: {
    subtitle: 'OVERGROWN RECLAMATION ARCH',
    lore: 'Bioluminescent canopy ferns reclaim cracked glasshouse ribs beside mist-cooled settling pools.',
    howToUse: 'Duck light squads through the mist-veiled trees to break line-of-sight on open approaches.',
    ringBadge: 'BIO-GLADE · MIST CANOPY',
  },
  logistics_helipad_depot: {
    subtitle: 'DRONE & ROTOR STAGING PAD',
    lore: 'Painted landing chevrons and fuel tanks mark a former rapid-response drone relay apron.',
    howToUse: 'Use the flat concrete apron as a forward rally staging ground for air and fast armor.',
    ringBadge: 'AIRLOG PAD · STAGING APRON',
  },
  acid_sluice_control: {
    subtitle: 'CAUSTIC WEIR & LOCKHOUSE',
    lore: 'Corroded sluice gates meter runoff into the canal while green warning beacons sweep the bank.',
    howToUse: 'Control the solid bank beside the weir; crossing units must respect the water/seep edge.',
    ringBadge: 'SLUICE WEIR · CAUSTIC BANK',
  },
  grid_power_substation: {
    subtitle: 'STEP-DOWN TRANSFORMER YARD',
    lore: 'High-voltage busbars step trunk-line wattage down for nearby arterial beacons and pumps.',
    howToUse: 'Scout along the power pylon lines leading out of this yard to trace hidden bases and sites.',
    ringBadge: 'GRID FEEDER · HIGH VOLTAGE',
  },

  // Hazard grounding kits (6): the scene kit that names the cause on a hazard board
  hazard_geo_wellhead: {
    subtitle: 'PRESSURE-CAPPED BORE HEAD',
    lore: 'A capped geothermal bore coughs scalding steam through cracked relief valves at irregular intervals.',
    howToUse: 'Time crossings between eruptions; units parked on the vent apron take burst damage.',
    ringBadge: 'GEO VENT · ERUPTION RISK',
  },
  hazard_cryo_rupture: {
    subtitle: 'SPLIT COOLANT MAIN',
    lore: 'A burst cryo conduit spills supercooled vapour across the road, frosting armour on contact.',
    howToUse: 'Route around the frost cloud or seal the leak before sending slow columns through.',
    ringBadge: 'CRYO LEAK · FROST CLOUD',
  },
  hazard_transformer_node: {
    subtitle: 'OVERLOADED FEEDER CABINET',
    lore: 'A street feeder node arcs between its busbars whenever the district grid surges.',
    howToUse: 'Keep infantry clear of the cabinet when the grid flickers; arcs jump to nearby units.',
    ringBadge: 'TRANSFORMER · ARC HAZARD',
  },
  hazard_stealth_edge: {
    subtitle: 'DENSE CANOPY FRINGE',
    lore: 'Unpruned bio-park growth closes over the paths, hiding anything that waits beneath the leaves.',
    howToUse: 'Scout the glade edge before advancing; units inside it are hidden from distant eyes.',
    ringBadge: 'STEALTH PARK · BLIND CANOPY',
  },
  hazard_choke_perimeter: {
    subtitle: 'LOAD-LIMIT WARNING GATE',
    lore: 'Strobe-lit warning gates mark a weakened span that can drop under heavy fire.',
    howToUse: 'Do not stall armour under the span; a collapse cuts the road and anything beneath it.',
    ringBadge: 'CHOKE · COLLAPSE RISK',
  },
  hazard_acid_outfall: {
    subtitle: 'CORRODED DISCHARGE WEIR',
    lore: 'Industrial runoff pours over a pitted weir, and the bank below it eats through tread rubber.',
    howToUse: 'Cross upstream of the outfall; lingering in the runoff wears down hull integrity.',
    ringBadge: 'ACID OUTFALL · CAUSTIC RUNOFF',
  },

  // Tier 2 Scatter & Infrastructure Kits (19, with the #81 start-view kiosk)
  solar_field: {
    subtitle: 'HELIO-CONCENTRATOR ARRAY',
    lore: 'Mirrored collector dishes track the hazy sky, feeding trickle charge into roadside batteries.',
    howToUse: 'Watch the open ridge sightlines around the array before committing fragile artillery.',
    ringBadge: 'SOLAR ARRAY · RIDGE POWER',
  },
  listening_post: {
    subtitle: 'PERIMETER SEARCHLIGHT TOWER',
    lore: 'Rotating radar dishes and sweeping floodlights once logged every unauthorized convoy in the sector.',
    howToUse: 'Use the high-ground watchtower silhouette as a visual landmark for border flank routes.',
    ringBadge: 'WATCHTOWER · TELEMETRY POST',
  },
  water_works: {
    subtitle: 'RECLAMATION PUMPING PLANT',
    lore: 'Pressurized settling tanks scrub industrial brine from river intakes day and night.',
    howToUse: 'Fight around the tank gantries for hard cover near river crossings and canal approaches.',
    ringBadge: 'PUMP WORKS · WATER INTAKE',
  },
  crate_depot: {
    subtitle: 'CONTAINER & PALLET STAGING',
    lore: 'Tarped cargo pallets and crane rails sit half-sorted after an emergency corporate evacuation.',
    howToUse: 'Thread light infantry between the crate rows to dodge direct tank cannon fire.',
    ringBadge: 'CARGO DEPOT · STAGING YARD',
  },
  billboard_forest: {
    subtitle: 'NEON AD-MONOLITH STRIP',
    lore: 'Stacked holo-screens broadcast syndicate promos over empty asphalt shoulders.',
    howToUse: 'Use the dense pylon strip as a visual waypoint along contested market-fringe roads.',
    ringBadge: 'NEON STRIP · COMMERCIAL SIGNAGE',
  },
  severed_overpass: {
    subtitle: 'COLLAPSED HIGHWAY VIADUCT',
    lore: 'Sheared rebar hangs over a blown bridge span where seismic charges cut the main expressway.',
    howToUse: 'Route heavy columns along intact bypass loops—this severed span is a permanent dead-end.',
    ringBadge: 'SEVERED SPAN · ROAD CLOSED',
  },
  highway_interchange: {
    subtitle: 'CLOVERLEAF EXPRESSWAY NODE',
    lore: 'Sweeping concrete ramps braid multiple arterial lanes into the sector’s primary trunk spine.',
    howToUse: 'Hold the interchange approaches to pivot rapidly between central districts and flanks.',
    ringBadge: 'INTERCHANGE · TRUNK JUNCTION',
  },
  pump_station: {
    subtitle: 'PIPELINE BOOSTER MANIFOLD',
    lore: 'Spherical pressure vessels hiss with steam along the buried industrial pipeline corridor.',
    howToUse: 'Follow the pipeline run outward to locate connected refinery and flare works.',
    ringBadge: 'BOOSTER NODE · PIPELINE RUN',
  },
  relay_checkpoint: {
    subtitle: 'FRONTIER BARRICADE GATE',
    lore: 'Armored gate arms and tank traps still choke the shoulder of this outer sector road.',
    howToUse: 'Use the concrete barrier wings to funnel approaching raiders into defensive fire.',
    ringBadge: 'SECURITY GATE · ROADBAR',
  },
  roadside_motor_pool: {
    subtitle: 'ABANDONED ROADSIDE LOT',
    lore: 'Gridlocked commuter chassis sit dusted with ash beneath flickering street lamps.',
    howToUse: 'Skirt the parked hulls for quick infantry cover along exposed arterial stretches.',
    ringBadge: 'MOTOR POOL · ROADSIDE LOT',
  },
  capacitor_bank: {
    subtitle: 'HIGH-LOAD STORAGE ANNEX',
    lore: 'Rows of industrial capacitor cells hum beneath cooling vents on the plateau edge.',
    howToUse: 'Anchor scouts near the annex to monitor power-line approaches across the uplands.',
    ringBadge: 'CAPACITOR BANK · GRID ANNEX',
  },
  scrap_salvage_lot: {
    subtitle: 'MAGNET BREAKER YARD',
    lore: 'A towering crane magnet hovers above crushed chassis heaps and rusted tire mounds.',
    howToUse: 'Use the scrap mounds as sightline blockers while maneuvering harvesters and raiders.',
    ringBadge: 'BREAKER LOT · SCRAP HEAPS',
  },
  neon_shanty_cluster: {
    subtitle: 'OUTSKIRTS MARKET SHANTY',
    lore: 'Corrugated stalls, string lights, and warm braziers shelter scavengers off the main grid.',
    howToUse: 'Navigate around the tight market huts—narrow gaps favor nimble droids over siege walkers.',
    ringBadge: 'SETTLEMENT · SHANTY BLOCK',
  },
  comm_array_outpost: {
    subtitle: 'LONG-RANGE UPLINK MAST',
    lore: 'Dish arrays sweep the horizon for orbital telemetry packets and distant convoy pings.',
    howToUse: 'Claim the surrounding ridge early to spot enemy staging movements across the flats.',
    ringBadge: 'UPLINK ARRAY · HIGH GROUND',
  },
  hydroponic_outpost: {
    subtitle: 'BIO-SYNTHETIC GROW TUNNELS',
    lore: 'Humid mist clings to UV-lit greenhouse arches harvesting clean biomass beside the water.',
    howToUse: 'Use the low-profile greenhouse rows for flanking cover near waterfront approaches.',
    ringBadge: 'HYDRO-DOME · GROW TUNNELS',
  },
  transit_kiosk_plaza: {
    subtitle: 'COMMUTER KIOSK ARCADE',
    lore: 'Vending rows and transit arches blink patiently for passengers who never returned.',
    howToUse: 'Stage rapid-response units at the plaza apron where urban avenues meet the outskirts.',
    ringBadge: 'TRANSIT PLAZA · ARCADE BLOCK',
  },
  marsh_monitoring_rig: {
    subtitle: 'HYDRO-SENSOR MONITORING RIG',
    lore: 'Acid-resistant probes sample groundwater toxicity beneath rotating telemetry dishes.',
    howToUse: 'Watch the marsh banks carefully—soft ground around the rig slows sloppy flanks.',
    ringBadge: 'SENSOR RIG · MARSH BANK',
  },
  frontier_sign_gantry: {
    subtitle: 'WAYFINDING EXPRESSWAY ARCH',
    lore: 'Cantilevered route plates call out mileage to districts, portals, and orbital terminals.',
    howToUse: 'Read the overhead route gantry to orient fast pushes down connected trunk highways.',
    ringBadge: 'WAYFINDING ARCH · ROUTE SIGN',
  },
  skyline_sign_kiosk: {
    subtitle: 'ROADSIDE NEON KIOSK',
    lore: 'A lantern arch and a flickering holo pad sell the same district skyline to anyone who drives past.',
    howToUse: 'The kiosk is open ground; units walk straight through the arch and the pad.',
    ringBadge: 'NEON KIOSK · LANTERN ARCH',
  },

  // Tier 3 Wave 7 Places (14)
  refinery_flare_works: {
    subtitle: 'CRACKING TOWER & FLARE STACK',
    lore: 'Fractionation columns and a roaring flare stack dominate the skyline for miles around.',
    howToUse: 'Use the industrial tower shadow as a landmark; pipeline feeders link directly to tank farms.',
    ringBadge: 'HERO REFINERY · FLARE BEACON',
  },
  tank_farm_depot: {
    subtitle: 'SPHERICAL CRYO & FUEL FARM',
    lore: 'Pressurized spheres and expansion loops store volatile coolant along the industrial trunk.',
    howToUse: 'Manifold piping creates tight lanes—avoid trapping slow armor columns inside the yard.',
    ringBadge: 'TANK FARM · PRESSURIZED YARD',
  },
  substation_switchyard: {
    subtitle: 'TRUNK HIGH-VOLTAGE SWITCHYARD',
    lore: 'Insulator stacks and battery banks balance mega-watt loads across the outer grid.',
    howToUse: 'Follow the utility pylons radiating from this switchyard to map neighboring industrial sites.',
    ringBadge: 'SWITCHYARD · TRUNK POWER',
  },
  container_freight_yard: {
    subtitle: 'INTERMODAL GANTRY TERMINAL',
    lore: 'Floodlit rail-mounted cranes straddle stacked shipping containers on oil-stained concrete.',
    howToUse: 'Container canyons block direct fire—ideal for ambushing overextended scout columns.',
    ringBadge: 'FREIGHT YARD · GANTRY CRANE',
  },
  scrapyard_breaker: {
    subtitle: 'HEAVY MAGNET SALVAGE YARD',
    lore: 'Swinging crane magnets sort crushed war-rig hulls beside smoldering cutting torches.',
    howToUse: 'Flank around the crushed-car stacks to surprise enemy harvesters working nearby fields.',
    ringBadge: 'BREAKER YARD · SALVAGE CRANE',
  },
  shanty_settlement: {
    subtitle: 'FRONTIER MARKET & SHRINE',
    lore: 'Lantern-lit stalls, water collectors, and a neon shrine gate anchor a resilient outland camp.',
    howToUse: 'The shrine gate stays passable while the surrounding huts screen infantry flank routes.',
    ringBadge: 'SETTLEMENT · FRONTIER CAMP',
  },
  greenhouse_farm: {
    subtitle: 'CULTIVATION GREENHOUSE COMPOUND',
    lore: 'Emerald grow-lamps glow through misted polymer tunnels fed by rainwater collectors.',
    howToUse: 'Use the long greenhouse lanes to mask light vehicle movement near riverbanks.',
    ringBadge: 'BIO-FARM · GREENHOUSE TUNNELS',
  },
  quarry_crusher_pit: {
    subtitle: 'BASALT CRUSHER & HEADFRAME',
    lore: 'Ore conveyors and a mine headframe chew stone beside swirling open-pit dust devils.',
    howToUse: 'Cliff-edge elevation gives defenders strong sightlines over the quarry approach road.',
    ringBadge: 'QUARRY PIT · CONVEYOR WORKS',
  },
  megastructure_remnant: {
    subtitle: 'ANCIENT ARCOLOGY RIB REMNANT',
    lore: 'Cyclopean concrete ribs and collapsed skybridge slabs jut from pre-fracture ruins.',
    howToUse: 'The giant central rib arch is passable—use the shattered wings for cover during skirmishes.',
    ringBadge: 'HERO RUIN · MEGASTRUCTURE RIB',
  },
  crashed_ship: {
    subtitle: 'FALLEN ORBITAL FREIGHTER HULK',
    lore: 'Three torn sections of a de-orbited hauler lie scorched into the dirt, venting hot steam.',
    howToUse: 'The hull creates a massive LOS wall—circle either bow or stern to catch defenders off-guard.',
    ringBadge: 'HERO WRECK · ORBITAL HULK',
  },
  border_wall_checkpoint: {
    subtitle: 'FORTIFIED PERIMETER WALL',
    lore: 'Armored blast walls, tank traps, and a sweeping searchlight tower guard the sector edge.',
    howToUse: 'Control the gate gap to bottle up edge-hugging raids before they reach your economy.',
    ringBadge: 'BORDER WALL · SEARCHLIGHT POST',
  },
  landfill_flare_pit: {
    subtitle: 'METHANE VENT & SLAG MOUND',
    lore: 'Ash moths and scavenger drones circle methane flare stacks rising from compacted refuse.',
    howToUse: 'Skirt the slag mounds—smoke haze and clutter make this pit easy to overlook on probes.',
    ringBadge: 'WASTE PIT · METHANE FLARE',
  },
  wind_turbine_ridge: {
    subtitle: 'TURBINE & HELIOSTAT RIDGE',
    lore: 'Spinning turbine rotors and a solar receiver spire crown the ridge with blinking red beacons.',
    howToUse: 'This elevated power landmark signals open high ground—great for long-range artillery setups.',
    ringBadge: 'WIND RIDGE · RECEIVER SPIRE',
  },
  sign_boneyard_lot: {
    subtitle: 'SALVAGED SIGNAGE BONEYARD',
    lore: 'Shattered neon frames and unlit billboards lean in rusted heaps beside dead pylons.',
    howToUse: 'Use the boneyard silhouettes for navigation along desolate scrap-waste approaches.',
    ringBadge: 'BONEYARD · DEAD SIGNAGE',
  },
  // --- Solarpunk Scene Kits (Helios Commons) ---
  sp_helios_conservatory: {
    subtitle: 'HERO BIOPHILIC CONSERVATORY PLAZA',
    lore: 'A monumental photovoltaic Supertree and stained-glass geodesic atrium anchor the central Sunwell island.',
    howToUse: 'Control the conservatory plaza to dominate inner canal bridges and late-game crystal harvests.',
    ringBadge: 'HERO LANDMARK · HELIOS CONSERVATORY',
  },
  sp_vertical_forest_ward: {
    subtitle: 'CLT VERTICAL FOREST RESIDENCES',
    lore: 'Staggered timber-and-travertine towers lift living tree terraces high above sunlit pedestrian lanes.',
    howToUse: 'Use the tall garden towers as line-of-sight anchors when defending mid-ring approaches.',
    ringBadge: 'GARDEN WARD · VERTICAL FOREST',
  },
  sp_civic_pavilion_plaza: {
    subtitle: 'ART NOUVEAU CIVIC HALL & FOUNTAIN',
    lore: 'Sweeping brass arches, a limestone sundial, and a bubbling travertine basin mark this community plaza.',
    howToUse: 'Rally mobile squads around the open fountain courtyard before pushing down adjacent promenades.',
    ringBadge: 'CIVIC PLAZA · SUNDIAL HALL',
  },
  sp_waterwheel_aqueduct: {
    subtitle: 'CANAL WATERWHEEL & AQUEDUCT HUB',
    lore: 'An undershot cedar waterwheel turns steadily beneath carved limestone arches feeding the canal network.',
    howToUse: 'Scout the reed-lined waterwheel bank for flanking infantry crossing nearby pebble fords.',
    ringBadge: 'HYDRO HUB · WATERWHEEL MILL',
  },
  sp_transit_garden_hub: {
    subtitle: 'GARDEN RINGLINE ECO-TRANSIT HUB',
    lore: 'Curved verdigris-iron canopies and ceramic mosaic arches welcome solar cargo trikes along the boulevard.',
    howToUse: 'Watch the transit hub crossroads—armies pivoting between lanes frequently pass this landmark.',
    ringBadge: 'TRANSIT HUB · GARDEN RINGLINE',
  },
  sp_skybridge_terrace: {
    subtitle: 'TWIN-TOWER VINE SKYBRIDGE',
    lore: 'Elevated glass galleries draped in climbing ivy link twin sandstone towers above terraced herb beds.',
    howToUse: 'Position ranged units behind the terraced planters while armor maneuvers past the twin towers.',
    ringBadge: 'TERRACE · SKYBRIDGE GALLERY',
  },
  sp_aquaponics_garden: {
    subtitle: 'HELICAL AQUAPONICS VERTICAL FARM',
    lore: 'Turquoise irrigation spirals descend through glass crop trays paired with a copper rainwater cistern.',
    howToUse: 'Use the spiral farm as a mid-ring waypoint between expansion crystal pockets and main lanes.',
    ringBadge: 'FOOD-TECH · AQUAPONICS SPIRAL',
  },
  sp_solar_orchard: {
    subtitle: 'TRACKING SOLAR SUNFLOWER GROVE',
    lore: 'Hexagonal photovoltaic petals tilt toward the morning sun beside blossom trees and shaded canopies.',
    howToUse: 'The passable solar pergolas let fast raiders cut cleanly across the orchard during flanks.',
    ringBadge: 'SOLAR GROVE · TRACKING ARRAY',
  },
  sp_wind_ridge: {
    subtitle: 'HELIX WIND-TURBINE POWER RIDGE',
    lore: 'Quiet vertical-axis brass turbines spin atop sandstone outcrops above terraced earthen thermal batteries.',
    howToUse: 'Occupy the elevated wind ridge to spot incoming outer-ring raids along the basin perimeter.',
    ringBadge: 'WIND RIDGE · HELIX TURBINE',
  },
  sp_artisan_market: {
    subtitle: 'ARTISAN COMMONS MARKET · INFANTRY COVER',
    lore: 'Curved bamboo shade roofs shelter timber stalls, terracotta amphorae, and a cooperative notice board.',
    howToUse: 'Garrison infantry under the market canopies to gain cover protection during mid-ring firefights.',
    ringBadge: 'COVER FIELD · ARTISAN MARKET',
  },
  sp_seed_sanctuary: {
    subtitle: 'CEDAR & LIMESTONE SEED LIBRARY',
    lore: 'Columnar cypresses and kinetic brass wind chimes surround a vaulted community seed sanctuary.',
    howToUse: 'Stage quiet flanking detachments behind the cypress grove before striking rival expansions.',
    ringBadge: 'SANCTUARY · SEED LIBRARY',
  },
  sp_bamboo_coop: {
    subtitle: 'BAMBOO MAKER CO-OP · INFANTRY COVER',
    lore: 'Arched laminated-bamboo trusses, emerald stalks, and a tool-share kiosk form a sheltered craft yard.',
    howToUse: 'Hold the bamboo workshop perimeter with infantry squads to anchor nearby crystal expansions.',
    ringBadge: 'COVER FIELD · BAMBOO CO-OP',
  },
  sp_lotus_bioswale: {
    subtitle: 'STEPPED LOTUS BIOSWALE WETLAND',
    lore: 'Mossy golden limestone crags and lotus-filled reed shelves filter clear turquoise canal runoff.',
    howToUse: 'Track enemy crossings near the timber footbridge where wetland creeks meet the ring road.',
    ringBadge: 'BIOSWALE · LOTUS WEIR',
  },
  sp_pergola_promenade: {
    subtitle: 'VINE-DRAPED PROMENADE GATEWAY',
    lore: 'A mosaic civic arch and flowering timber pergola frame the sunlit avenue leading from the garden ward.',
    howToUse: 'Every pergola and lamp along the promenade is passable—form up armies right through the arch.',
    ringBadge: 'PROMENADE · MOSAIC ARCH',
  },
  sp_edge_gateway_portal: {
    subtitle: 'VALLEY GARDEN ENTRANCE PORTAL',
    lore: 'A grand limestone and solar-glass gateway welcomes outer-valley routes across the terraced rim.',
    howToUse: 'Units pass freely beneath the valley portal arch when sweeping along the outer connector ring.',
    ringBadge: 'VALLEY GATE · GARDEN PORTAL',
  },
  sp_hazard_geo_wellhead: {
    subtitle: 'SOLAR-THERMAL CISTERN VENT',
    lore: 'A copper-roofed cistern regulates deep thermal steam beneath the garden basin with bollard markers.',
    howToUse: 'Keep lightly armored units clear of periodic thermal discharges around the marked cistern.',
    ringBadge: 'THERMAL VENT · SOLAR CISTERN',
  },
  sp_hazard_cryo_rupture: {
    subtitle: 'AQUEDUCT SLUICE COOLANT RUN',
    lore: 'Carved limestone sluice channels vent chilled alpine meltwater across the stone apron.',
    howToUse: 'Watch the bollard perimeter—chilled mist slows columns crossing directly over the sluice.',
    ringBadge: 'COOLANT SLUICE · AQUEDUCT RUN',
  },
  sp_hazard_transformer_node: {
    subtitle: 'MICRO-GRID THERMAL BATTERY POD',
    lore: 'Brass-capped earthen battery columns discharge excess solar-grid charge near the road shoulder.',
    howToUse: 'Avoid bunching shield-reliant squads next to the glowing battery columns during surges.',
    ringBadge: 'GRID NODE · BATTERY POD',
  },
  sp_hazard_stealth_edge: {
    subtitle: 'BOTANICAL TRELLIS CANOPY GLADE',
    lore: 'Dense flowering trellises cast deep dappled shade concealing squads beneath the hanging vines.',
    howToUse: 'Scout the shaded pergola glade carefully—ambush squads can hide beneath the thick canopy.',
    ringBadge: 'SHADE GLADE · VINE TRELLIS',
  },
  sp_hazard_choke_perimeter: {
    subtitle: 'SOLAR BOLLARD CROSSING GATE',
    lore: 'Low copper-and-stone solar bollards mark a narrow structural crossing along the terraced boulevard.',
    howToUse: 'Control the bollard approach to funnel advancing armor through a predictable firing lane.',
    ringBadge: 'CROSSING GATE · SOLAR BOLLARDS',
  },
  sp_hazard_crystal_weir: {
    subtitle: 'STONE-RIMMED CRYSTAL GARDEN WEIR',
    lore: 'A stepped limestone filtration weir borders a living Vitrix crystal bloom fed by clean runoff.',
    howToUse: 'Send harvesters along the clear meadow side of the weir to mine the crystal bloom efficiently.',
    ringBadge: 'CRYSTAL WEIR · GARDEN TERRACE',
  },
};

function sanitizeCosmeticLore(raw: unknown, maxLen = 220): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…` : cleaned;
}

/**
 * Resolve bespoke authored lore for a SceneKit ID, with optional state/zone flavor fallback.
 */
export function getSceneKitLore(kitId: string | undefined, state?: string, zone?: string): SceneKitLoreEntry {
  const base = kitId ? SCENE_KIT_LORE[kitId] : undefined;
  const kitDef = kitId ? getSceneKitById(kitId) : undefined;
  const stateNote =
    state === 'abandoned'
      ? ' Power grids lie dark and unmaintained.'
      : state === 'ruined'
        ? ' Structural frames show heavy fracture damage.'
        : state === 'overgrown'
          ? ' Wild bio-flora has crept across the aprons.'
          : state === 'crystal'
            ? ' Vitrix crystal veins have mineralized the perimeter.'
            : '';

  if (base) {
    return {
      subtitle: base.subtitle,
      lore: stateNote ? `${base.lore}${stateNote}` : base.lore,
      howToUse: base.howToUse,
      ringBadge: base.ringBadge,
    };
  }

  const label = kitDef?.name || (kitId ? kitId.replace(/_/g, ' ') : 'Sector Installation');
  const zoneLabel = zone ? zone.replace(/_/g, ' ') : 'outer sector';
  return {
    subtitle: `${label.toUpperCase()} · ${zoneLabel.toUpperCase()}`,
    lore: `${label} anchors this ${zoneLabel} corridor with hardened industrial framing.${stateNote}`,
    howToUse: 'Use the surrounding site props for line-of-sight breaks, staging cover, and route navigation.',
    ringBadge: 'SECTOR INSTALLATION · LANDMARK',
  };
}

interface LandmarkMetaEntry {
  title: string;
  badges: string[];
  howToUse: string;
  benefit: string;
}

interface CacheMetaEntry {
  label: string;
  benefit: string;
}

export interface MapObjectRef {
  kind: MapObjectKind | string;
  id: number | string;
}

export interface WorldPickPos {
  wx: number;
  wz: number;
}

const LANDMARK_META: Record<string, LandmarkMetaEntry> = {
  overwatch_spire: {
    title: 'OVERWATCH SENSOR SPIRE',
    badges: ['24-TILE RADAR', 'EXPOSES STEALTH'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Permanently reveals a 24-tile radar zone and exposes nearby Stealth Parks & Sleeper pods.',
  },
  nano_gantry: {
    title: 'NANO-REPAIR GANTRY',
    badges: ['+2.5 HP/s REPAIR'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Restores +2.5 HP/s to damaged units and completed buildings across the map after combat.',
  },
  skydrop_pad: {
    title: 'ORBITAL SKYDROP PAD',
    badges: ['90s DROP-POD', 'REINFORCEMENTS'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Unlocks orbital reinforcement Skydrop pods (90s cooldown).',
  },
  geo_reactor: {
    title: 'GEOTHERMAL REACTOR',
    badges: ['+90 POWER'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Grants +90 Power while controlled.',
  },
  substation: {
    title: 'GRID SUBSTATION',
    badges: ['+60 POWER', 'GRID LINK'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Grants +60 global Power grid capacity while controlled.',
  },
  watch_post: {
    title: 'FRONTIER WATCH POST',
    badges: ['10-TILE RADAR', 'SCOUT POST'],
    howToUse: 'Move combat units near the landmark for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Reveals a permanent 10-tile radar radius around the watch post.',
  },
};

const CACHE_LABEL_META: Record<string, CacheMetaEntry> = {
  alloy_pallet: { label: 'Alloy Salvage', benefit: CACHE_TYPES.alloy_pallet.desc },
  vitrix_canister: { label: 'Vitrix Canister', benefit: CACHE_TYPES.vitrix_canister.desc },
  nano_kit: { label: 'Nano-Repair Kit', benefit: 'Instantly repairs nearby friendly units & nearby structures.' },
  combat_chip: { label: 'Combat Telemetry Chip', benefit: 'Promotes the collecting squad or boosts combat XP.' },
  recon_burst: { label: 'Orbital Recon Burst', benefit: 'Pulses temporary satellite vision across nearby Fog of War.' },
  droid_squad: { label: 'Stasis Droid Pod', benefit: 'Unlocks free reinforcement Droids at the drop site.' },
};

function cacheReward(kind: string, amount: number | null | undefined, fallback: string): string {
  if (Number.isFinite(amount)) {
    if (kind === 'alloy_pallet') return '+' + amount + ' Alloy';
    if (kind === 'vitrix_canister') return '+' + amount + ' VTX';
  }
  return CACHE_TYPES[kind as keyof typeof CACHE_TYPES]?.desc ?? fallback;
}

// The site's own tile must be known. A nearby explored verge alone must
// never give away a hidden hazard, cache or entrance.
function isExploredOrVisible(sim: SimulationLike, team: number, x: number, z: number): boolean {
  const tx = clamp(Math.floor(x / TILE_SIZE), 0, MAP_SIZE - 1);
  const tz = clamp(Math.floor(z / TILE_SIZE), 0, MAP_SIZE - 1);
  return isTileExploredStrict(sim, team, tx, tz);
}

type TeamFogView = NonNullable<SimulationLike['fog']> & {
  grid?: ArrayLike<number>;
  isVisible?: (tx: number, tz: number) => boolean;
  isWorldVisible?: (wx: number, wz: number) => boolean;
};

function resolveTeamFog(sim: SimulationLike | null | undefined, localTeam: number): TeamFogView | null {
  if (localTeam < 0 || !sim) return null;
  const fog = sim.getTeamFog?.(localTeam) ?? sim.fog;
  return (fog as TeamFogView | null) ?? null;
}

function isWorldVisible(sim: SimulationLike | null | undefined, localTeam: number, wx: number, wz: number): boolean {
  const fogLike = resolveTeamFog(sim, localTeam);
  if (!fogLike) return true;
  if (typeof fogLike.isWorldVisible === 'function') return fogLike.isWorldVisible(wx, wz);
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
  if (typeof fogLike.isVisible === 'function') return fogLike.isVisible(tx, tz);
  if (fogLike.grid) return (fogLike.grid[tz * MAP_SIZE + tx] ?? 0) >= 2;
  return false;
}

function isTileExploredStrict(
  sim: SimulationLike | null | undefined,
  localTeam: number,
  tx: number,
  tz: number
): boolean {
  const fogLike = resolveTeamFog(sim, localTeam);
  if (!fogLike) return true;
  if (typeof fogLike.isExplored === 'function') return fogLike.isExplored(tx, tz);
  if (fogLike.grid) return (fogLike.grid[tz * MAP_SIZE + tx] ?? 0) >= 1;
  if (typeof fogLike.isWorldExplored === 'function') {
    return fogLike.isWorldExplored((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE);
  }
  return false;
}

function getTeamLabel(
  sim: SimulationLike | null | undefined,
  team: number | null | undefined,
  localTeam: number,
  isObserver = false
): string {
  if (team === undefined || team === null || team < 0) return 'NEUTRAL';
  if (isObserver || localTeam < 0) {
    const teamInfo = sim?.teams?.[team] as { name?: string } | undefined;
    const callsign = typeof teamInfo?.name === 'string' ? teamInfo.name.trim() : '';
    return (callsign || `P${team + 1}`).toUpperCase();
  }
  if (team === localTeam) return 'YOUR CONTROL';
  if (typeof sim?.isAllyTeam === 'function' && sim.isAllyTeam(localTeam, team)) {
    return `ALLY P${team + 1}`;
  }
  return `HOSTILE P${team + 1}`;
}

function getTeamAccent(
  sim: SimulationLike | null | undefined,
  team: number | null | undefined,
  localTeam: number,
  neutralHex = '#f5c438',
  isObserver = false
): string {
  if (team === undefined || team === null || team < 0) return neutralHex;
  if (isObserver || localTeam < 0) {
    const teamColor = (sim?.teams?.[team] as { color?: { hex?: string } } | undefined)?.color?.hex;
    return teamColor || getTeamColor(team).hex;
  }
  if (team === localTeam) return '#8bff54';
  if (typeof sim?.isAllyTeam === 'function' && sim.isAllyTeam(localTeam, team)) return '#2cf6ff';
  return '#ff4757';
}

function groundY(sim: SimulationLike | null | undefined, x: number, z: number, fallbackY = 0): number {
  const gy = sim?.map?.getHeightAtWorld?.(x, z);
  return Number.isFinite(gy) ? (gy as number) : Number.isFinite(fallbackY) ? fallbackY : 0;
}

const _inspectableMapObjCache = new WeakMap<SimulationLike, { key: string; items: MapObjectStub[] }>();

/**
 * Returns lightweight selectable map-object stubs currently visible/explored for `localTeam`.
 */
export function getInspectableMapObjects(sim: SimulationLike | null | undefined, localTeam = 0): MapObjectStub[] {
  if (!sim) return [];
  const simTick = typeof sim.tick === 'number' ? sim.tick : -1;
  const fogObj = resolveTeamFog(sim, localTeam);
  const fogVer = (fogObj as { version?: number } | null | undefined)?.version ?? -1;
  if (simTick > 0) {
    const cacheKey = `${localTeam}:${simTick}:${fogVer}:${sim.caches?.caches?.length ?? 0}:${sim.relics?.relics?.length ?? 0}:${sim.mutators?.sceneRules === false ? 0 : 1}:${sim.map?.coverFields?.length ?? 0}`;
    const cached = _inspectableMapObjCache.get(sim);
    if (cached && cached.key === cacheKey) {
      return cached.items;
    }
  }
  const items: MapObjectStub[] = [];

  // 1. Salvage relays
  const nodes = sim.salvageNodes || [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n) continue;
    if (!isExploredOrVisible(sim, localTeam, n.x, n.z)) continue;
    items.push({
      kind: 'salvage_relay',
      id: n.id,
      x: n.x,
      y: groundY(sim, n.x, n.z, n.y),
      z: n.z,
      hitRadiusPx: 30,
      worldRadius: 7.5,
      priority: 8,
    });
  }

  // 2. Sacred Resonators
  const sacred = sim.worldMechanics?.sacredSites || [];
  for (let i = 0; i < sacred.length; i++) {
    const s = sacred[i];
    if (!s) continue;
    if (!isExploredOrVisible(sim, localTeam, s.x, s.z)) continue;
    items.push({
      kind: 'sacred_site',
      id: s.id,
      x: s.x,
      y: groundY(sim, s.x, s.z, s.y),
      z: s.z,
      hitRadiusPx: 32,
      worldRadius: 6.5,
      priority: 9,
    });
  }

  // 3. Tech Landmarks
  const hideNewSceneRules = sim.mutators?.sceneRules === false;
  const landmarks = sim.worldMechanics?.techLandmarks || [];
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (!lm || (hideNewSceneRules && isNewSceneRuleItem('techLandmark', lm))) continue;
    if (!isExploredOrVisible(sim, localTeam, lm.x, lm.z)) continue;
    items.push({
      kind: 'tech_landmark',
      id: lm.id,
      x: lm.x,
      y: groundY(sim, lm.x, lm.z, lm.y),
      z: lm.z,
      hitRadiusPx: 30,
      worldRadius: 6.0,
      priority: 8,
    });
  }

  // 4. Pre-Fracture Vaults
  const vaults = sim.caches?.vaults || [];
  for (let i = 0; i < vaults.length; i++) {
    const v = vaults[i];
    if (!v) continue;
    if (!isExploredOrVisible(sim, localTeam, v.x, v.z)) continue;
    const memV = getRememberedVault(sim, v, localTeam, false);
    if (memV.cracked || memV.opened) continue;
    items.push({
      kind: 'vault',
      id: v.id,
      x: v.x,
      y: groundY(sim, v.x, v.z, v.y),
      z: v.z,
      hitRadiusPx: 30,
      worldRadius: 6.5,
      priority: 9,
    });
  }

  // 5. Vault Security Guardians (live vision only)
  const guards = sim.caches?.neutralEntities || [];
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    if (!g || g.hp <= 0) continue;
    if (!isWorldVisible(sim, localTeam, g.x, g.z)) continue;
    items.push({
      kind: 'neutral_guard',
      id: g.id,
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      hitRadiusPx: 26,
      worldRadius: 4.0,
      priority: 10,
    });
  }

  // 6. Singularity Relics (white/holo ground pickups)
  const relics = sim.relics?.relics || [];
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (!r || r.socketBuildingId != null || r.carrierId != null) continue;
    if (!r.exposed && !isExploredOrVisible(sim, localTeam, r.x, r.z)) continue;
    items.push({
      kind: 'relic',
      id: r.id,
      x: r.x,
      y: groundY(sim, r.x, r.z, r.y),
      z: r.z,
      hitRadiusPx: 28,
      worldRadius: 4.5,
      priority: 11,
    });
  }

  // 7. Supply Caches & Orbital Drop-Pods
  const caches = sim.caches?.caches || [];
  for (let i = 0; i < caches.length; i++) {
    const c = caches[i];
    if (!c) continue;
    if (!isExploredOrVisible(sim, localTeam, c.x, c.z)) continue;
    const memC = getRememberedCache(sim, c, localTeam, false);
    if (memC.collected) continue;
    items.push({
      kind: 'cache',
      id: c.id,
      x: c.x,
      y: groundY(sim, c.x, c.z, c.y),
      z: c.z,
      hitRadiusPx: 26,
      worldRadius: 4.2,
      priority: 10,
    });
  }

  // 8. Fortified Strongpoint Garrisons
  const garrisons = sim.worldMechanics?.garrisons || [];
  for (let i = 0; i < garrisons.length; i++) {
    const g = garrisons[i];
    if (!g || (hideNewSceneRules && isNewSceneRuleItem('garrison', g))) continue;
    if (!isExploredOrVisible(sim, localTeam, g.x, g.z)) continue;
    const memG = getRememberedGarrison(sim, g, localTeam, false);
    if (memG.destroyed) continue;
    items.push({
      kind: 'garrison',
      id: g.id,
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 7,
    });
  }

  // 9. Destructible / Holo Bridges & Highway Spans
  const seenBridgeKeys = new Set<string>();
  const bridges = sim.worldMechanics?.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (!br) continue;
    seenBridgeKeys.add(`${Math.round(br.x)}:${Math.round(br.z)}`);
    if (!isExploredOrVisible(sim, localTeam, br.x, br.z)) continue;
    items.push({
      kind: 'bridge',
      id: br.id,
      x: br.x,
      y: groundY(sim, br.x, br.z, br.y),
      z: br.z,
      hitRadiusPx: 32,
      worldRadius: 7.5,
      priority: 5,
    });
  }
  const mapGeo = (sim.map || {}) as MapGeoData;
  const mapBridges = Array.isArray(mapGeo.bridges) ? mapGeo.bridges : [];
  for (let i = 0; i < mapBridges.length; i++) {
    const br = mapBridges[i];
    if (!br) continue;
    const bx = typeof br.x === 'number' ? br.x : ((br.tx ?? 0) + 0.5) * TILE_SIZE;
    const bz = typeof br.z === 'number' ? br.z : ((br.tz ?? 0) + 0.5) * TILE_SIZE;
    if (seenBridgeKeys.has(`${Math.round(bx)}:${Math.round(bz)}`)) continue;
    if (!isExploredOrVisible(sim, localTeam, bx, bz)) continue;
    items.push({
      kind: 'bridge',
      id: br.id ?? 1000 + i,
      x: bx,
      y: groundY(sim, bx, bz, br.y),
      z: bz,
      hitRadiusPx: 32,
      worldRadius: 7.5,
      priority: 5,
    });
  }

  // 10. Geothermal Vents
  const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    if (!gv) continue;
    const gx = gv.x ?? (gv.tx + 0.5) * TILE_SIZE;
    const gz = gv.z ?? (gv.tz + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, gx, gz)) continue;
    items.push({
      kind: 'geovent',
      id: gv.id ?? i + 1,
      x: gx,
      y: groundY(sim, gx, gz, gv.y),
      z: gz,
      hitRadiusPx: 28,
      worldRadius: gv.radius || 5.0,
      priority: 6,
    });
  }

  // 11. Street Transformers (destructible EMP nodes)
  const transformers = sim.hazards?.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const tr = transformers[i];
    if (!tr || !isExploredOrVisible(sim, localTeam, tr.x, tr.z)) continue;
    const memTr = getRememberedTransformer(sim, tr, localTeam, false);
    if (memTr.destroyed) continue;
    items.push({
      kind: 'transformer',
      id: tr.id,
      x: tr.x,
      y: groundY(sim, tr.x, tr.z, tr.y),
      z: tr.z,
      hitRadiusPx: 26,
      worldRadius: 3.8,
      priority: 7,
    });
  }

  // 12. Orbital Derelict Hulks
  const hulks = sim.disasters?.crashedHulks || [];
  for (let i = 0; i < hulks.length; i++) {
    const h = hulks[i];
    if (!h) continue;
    const mem = getRememberedCrashedHulk(sim, h, localTeam, false);
    if (mem.scrapped || mem.salvaged || mem.hp <= 0) continue;
    if (!isExploredOrVisible(sim, localTeam, mem.x, mem.z)) continue;
    items.push({
      kind: 'crashed_hulk',
      id: h.id,
      x: mem.x,
      y: groundY(sim, mem.x, mem.z, h.y ?? h.wy),
      z: mem.z,
      hitRadiusPx: 30,
      worldRadius: 5.5,
      priority: 8,
    });
  }

  // 13. Stealth Bio-Parks (area cover zones)
  const parks = sim.hazards?.stealthParks || [];
  for (let i = 0; i < parks.length; i++) {
    const pk = parks[i];
    if (!pk) continue;
    if (!isExploredOrVisible(sim, localTeam, pk.x, pk.z)) continue;
    items.push({
      kind: 'stealth_park',
      id: pk.id ?? i + 1,
      x: pk.x,
      y: groundY(sim, pk.x, pk.z, pk.y),
      z: pk.z,
      hitRadiusPx: 26,
      worldRadius: pk.radius || 8.5,
      priority: 3,
    });
  }

  // 13b. Infantry Cover Fields (#112 / #177)
  const coverFields = !hideNewSceneRules && Array.isArray(sim.map?.coverFields) ? sim.map.coverFields : [];
  for (let i = 0; i < coverFields.length; i++) {
    const cf = coverFields[i];
    if (!cf) continue;
    if (!isExploredOrVisible(sim, localTeam, cf.x, cf.z)) continue;
    items.push({
      kind: 'cover_field',
      id: cf.id,
      x: cf.x,
      y: groundY(sim, cf.x, cf.z),
      z: cf.z,
      hitRadiusPx: 30,
      worldRadius: cf.radius || 6.5,
      priority: 3,
    });
  }

  // 14. Cryo-Coolant Leaks (hazard pools) & Cryo Relief Pump Stations
  const cryo = sim.hazards?.cryoLeaks || [];
  for (let i = 0; i < cryo.length; i++) {
    const cl = cryo[i];
    if (!cl) continue;
    if (isExploredOrVisible(sim, localTeam, cl.x, cl.z)) {
      items.push({
        kind: 'cryo_leak',
        id: cl.id ?? i + 1,
        x: cl.x,
        y: groundY(sim, cl.x, cl.z, cl.y),
        z: cl.z,
        hitRadiusPx: 24,
        worldRadius: cl.radius || 6.5,
        priority: 2,
      });
    }
    if (!hideNewSceneRules) {
      const px = cl.pumpX ?? cl.x;
      const pz = cl.pumpZ ?? cl.z;
      if (isExploredOrVisible(sim, localTeam, px, pz)) {
        items.push({
          kind: 'cryo_pump_station',
          id: cl.id ?? i + 1,
          x: px,
          y: groundY(sim, px, pz, cl.y),
          z: pz,
          hitRadiusPx: 28,
          worldRadius: 4.5,
          priority: 7,
        });
      }
    }
  }

  // The source vent is separate from nearby harvestable shards.
  for (const [i, vent] of (sim.map?.seepNodes ?? []).entries()) {
    const x = vent.x ?? (vent.tx + 0.5) * TILE_SIZE,
      z = vent.z ?? (vent.tz + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, x, z)) continue;
    items.push({
      kind: 'seep',
      id: vent.id ?? i,
      x,
      y: groundY(sim, x, z),
      z,
      hitRadiusPx: 21,
      worldRadius: 1.6,
      priority: 4,
    });
  }

  // 15. Finite Scrap Fields & Wreckage Piles
  const scrapFields = sim.scrapFields || [];
  for (let i = 0; i < scrapFields.length; i++) {
    const sf = scrapFields[i];
    if (!sf || !isExploredOrVisible(sim, localTeam, sf.x, sf.z)) continue;
    const memSf = getRememberedScrapField(sim, sf, localTeam, false);
    if (memSf.depleted || memSf.amount <= 0) continue;
    items.push({
      kind: 'scrap_field',
      id: sf.id,
      x: sf.x,
      y: groundY(sim, sf.x, sf.z, sf.y),
      z: sf.z,
      hitRadiusPx: 28,
      worldRadius: 4.5,
      priority: 8,
    });
  }

  // 16. Sub-Arterial Tunnels (defer to collapsibleChokes when present)
  const chokes = sim.worldMechanics?.collapsibleChokes || [];
  const tunnels = hideNewSceneRules ? [] : Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels : [];
  for (let i = 0; i < tunnels.length; i++) {
    const tn = tunnels[i];
    if (!tn) continue;
    const tx = typeof tn.x === 'number' ? tn.x : typeof tn.x1 === 'number' ? tn.x1 : ((tn.tx ?? 0) + 0.5) * TILE_SIZE;
    const tz = typeof tn.z === 'number' ? tn.z : typeof tn.z1 === 'number' ? tn.z1 : ((tn.tz ?? 0) + 0.5) * TILE_SIZE;
    if (chokes.some((ch) => ch && ch.kind === 'tunnel' && Math.hypot(ch.x - tx, ch.z - tz) <= 6.0)) continue;
    if (!isExploredOrVisible(sim, localTeam, tx, tz)) continue;
    items.push({
      kind: 'tunnel',
      id: tn.id ?? 2000 + i,
      x: tx,
      y: groundY(sim, tx, tz, tn.y),
      z: tz,
      hitRadiusPx: 28,
      worldRadius: 6.0,
      priority: 6,
    });
  }

  // 17. Sector Edge Blast Portals
  const edgePortals = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals : [];
  for (let i = 0; i < edgePortals.length; i++) {
    const ep = edgePortals[i];
    if (!ep) continue;
    const ex = typeof ep.x === 'number' ? ep.x : ((ep.tx ?? 0) + 0.5) * TILE_SIZE;
    const ez = typeof ep.z === 'number' ? ep.z : ((ep.tz ?? 0) + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, ex, ez)) continue;
    items.push({
      kind: 'edge_portal',
      id: ep.id ?? 3000 + i,
      x: ex,
      y: groundY(sim, ex, ez, ep.y),
      z: ez,
      hitRadiusPx: 28,
      worldRadius: 6.5,
      priority: 6,
    });
  }

  // 18. Maglev Waystations & Collapsible Gantry Chokes
  const waystations = sim.worldMechanics?.maglev?.waystations || [];
  for (let i = 0; i < waystations.length; i++) {
    const ws = waystations[i];
    if (!ws) continue;
    if (!isExploredOrVisible(sim, localTeam, ws.x, ws.z)) continue;
    items.push({
      kind: 'waystation',
      id: ws.id ?? i + 1,
      x: ws.x,
      y: groundY(sim, ws.x, ws.z, ws.y),
      z: ws.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 6,
    });
  }

  for (let i = 0; i < chokes.length; i++) {
    const ch = chokes[i];
    if (!ch || (hideNewSceneRules && isNewSceneRuleItem('choke', ch))) continue;
    if (!isExploredOrVisible(sim, localTeam, ch.x, ch.z)) continue;
    const memCh = getRememberedChoke(sim, ch, localTeam, false);
    if (memCh.state === 'cleared') continue;
    items.push({
      kind: 'choke',
      id: ch.id ?? i + 1,
      x: ch.x,
      y: groundY(sim, ch.x, ch.z, ch.y),
      z: ch.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 8,
    });
  }

  // 19. Urban Diorama Vignettes & Sector Landmarks (decorative only; lowest picking priority)
  const vignettes = Array.isArray(mapGeo.vignettes) ? mapGeo.vignettes : [];
  const vignettePositions: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < vignettes.length; i++) {
    const vg = vignettes[i];
    if (!vg || (typeof vg.kind === 'string' && vg.kind.startsWith('rule_'))) continue;
    const vx = typeof vg.x === 'number' ? vg.x : typeof vg.cx === 'number' ? vg.cx : ((vg.tx ?? 0) + 0.5) * TILE_SIZE;
    const vz = typeof vg.z === 'number' ? vg.z : typeof vg.cz === 'number' ? vg.cz : ((vg.tz ?? 0) + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, vx, vz)) continue;
    vignettePositions.push({ x: vx, z: vz });
    items.push({
      kind: 'vignette',
      id: vg.id ?? 4000 + i,
      x: vx,
      y: groundY(sim, vx, vz, vg.y),
      z: vz,
      hitRadiusPx: 26,
      worldRadius: 5.5,
      // Below every objective (lowest is 2), so a click at an objective never opens a scene card (#51).
      priority: 1,
    });
  }

  const sceneSites = Array.isArray(mapGeo.sceneSites) ? mapGeo.sceneSites : [];
  for (let i = 0; i < sceneSites.length; i++) {
    const site = sceneSites[i];
    if (!site || site.rule || site.hazardKind || site.kitId.startsWith('rule_') || site.kitId.startsWith('hazard_')) {
      continue;
    }
    if (vignettePositions.some((p) => Math.hypot(p.x - site.x, p.z - site.z) <= 2.5)) continue;
    if (!isExploredOrVisible(sim, localTeam, site.x, site.z)) continue;
    items.push({
      kind: 'vignette',
      id: site.id,
      x: site.x,
      y: groundY(sim, site.x, site.z),
      z: site.z,
      hitRadiusPx: 26,
      worldRadius: 5.5,
      priority: 1,
    });
  }

  if (simTick > 0) {
    const cacheKey = `${localTeam}:${simTick}:${fogVer}:${sim.caches?.caches?.length ?? 0}:${sim.relics?.relics?.length ?? 0}:${sim.mutators?.sceneRules === false ? 0 : 1}:${sim.map?.coverFields?.length ?? 0}`;
    _inspectableMapObjCache.set(sim, { key: cacheKey, items });
  }
  return items;
}

interface CrystalSimView {
  amount?: ArrayLike<number>;
  variant?: ArrayLike<number>;
  getTileCrystalWorldPos?: (tx: number, tz: number) => { x: number; y: number; z: number };
}

function getCrystalSimView(sim: SimulationLike | null | undefined): CrystalSimView | null {
  const cs = (sim as { crystalSim?: CrystalSimView | null } | null | undefined)?.crystalSim;
  return cs && cs.amount && cs.variant ? cs : null;
}

function getCrystalTileWorldPos(sim: SimulationLike, tx: number, tz: number): { x: number; y: number; z: number } {
  const cs = getCrystalSimView(sim);
  if (cs && typeof cs.getTileCrystalWorldPos === 'function') {
    return cs.getTileCrystalWorldPos(tx, tz);
  }
  const wx = (tx + 0.5) * TILE_SIZE;
  const wz = (tz + 0.5) * TILE_SIZE;
  return { x: wx, y: groundY(sim, wx, wz), z: wz };
}

// Pick the vertical silhouette as well as the footing. The cursor may be
// on a spire several tiles "behind" its ground position at close zoom.
export const PICK_HEIGHT: Partial<Record<MapObjectKind, number>> = {
  salvage_relay: 3.2,
  sacred_site: 5.2,
  tech_landmark: 6.4,
  garrison: 2.8,
  transformer: 2.5,
  stealth_park: 4.8,
  waystation: 3.1,
  relic: 2.6,
  edge_portal: 3.8,
  cryo_leak: 0.8,
  vitrix_crystal: 1.2,
  cover_field: 1.1,
  scrap_field: 4.3,
  seep: 3.2,
};

function pickDistance(
  kind: MapObjectKind,
  x: number,
  y: number,
  z: number,
  radius: number,
  px: number,
  priority: number,
  sx: number,
  sy: number,
  viewProj: Mat4Like | null | undefined,
  w: number,
  h: number,
  worldPos: WorldPickPos | null
): number {
  const dx = (worldPos?.wx ?? Infinity) - x,
    dz = (worldPos?.wz ?? Infinity) - z;
  const distance2 = dx * dx + dz * dz;
  const area = kind === 'cover_field' || kind === 'stealth_park' || kind === 'cryo_leak';
  const reach = area || kind === 'bridge' || kind === 'vignette' ? radius : Math.min(radius, 3.3);
  let distance = distance2 <= reach * reach ? Math.sqrt(distance2) : Infinity;
  if (viewProj && w > 0 && h > 0) {
    // Only project nearby candidates. Screen radius is a small fallback
    // for narrow silhouettes at strategic zoom, not their influence area.
    if (distance2 < 400 || !worldPos) {
      const base = projectToScreen(x, y, z, viewProj, w, h);
      if (base?.visible) {
        const top = projectToScreen(x, y + (PICK_HEIGHT[kind] ?? 2), z, viewProj, w, h);
        const vx = (top?.x ?? base.x) - base.x,
          vy = (top?.y ?? base.y) - base.y;
        const ux = sx - base.x,
          uy = sy - base.y;
        const t = clamp((ux * vx + uy * vy) / Math.max(0.001, vx * vx + vy * vy), 0, 1);
        const gap = Math.hypot(ux - vx * t, uy - vy * t);
        const scale = Math.max(
          1,
          (Math.hypot(viewProj[0], viewProj[8]) * w * 0.5) /
            (viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15])
        );
        if (gap <= clamp(scale * 1.28, 9, px)) distance = Math.min(distance, gap / scale + 0.34 * t);
      }
    }
  }
  // A direct hit always wins over a nearby halo, even for hazards.
  // Priority only breaks very close ties, including decorative scenery.
  return distance - priority * 0.023 + (kind === 'vignette' ? 0.48 : 0);
}

function pickCrystalNearScreen(
  sim: SimulationLike | null | undefined,
  localTeam: number,
  sx: number,
  sy: number,
  viewProj: Mat4Like | null | undefined,
  w: number,
  h: number,
  worldPos: WorldPickPos | null
): { stub: MapObjectStub; score: number } | null {
  const cs = getCrystalSimView(sim);
  if (!sim || !cs || !cs.amount || !cs.variant) return null;
  if (!worldPos || !Number.isFinite(worldPos.wx) || !Number.isFinite(worldPos.wz)) return null;

  const baseTx = clamp(Math.floor(worldPos.wx / TILE_SIZE), 0, MAP_SIZE - 1);
  const baseTz = clamp(Math.floor(worldPos.wz / TILE_SIZE), 0, MAP_SIZE - 1);
  const priority = 2;
  const worldRadius = 1.65;
  const hitRadiusPx = 22;

  let best: MapObjectStub | null = null;
  let bestScore = Infinity;

  for (let dz = -1; dz <= 1; dz++) {
    const tz = baseTz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const tx = baseTx + dx;
      if (tx < 0 || tx >= MAP_SIZE) continue;
      const idx = tz * MAP_SIZE + tx;
      if ((cs.amount[idx] ?? 0) <= 0 || (cs.variant[idx] ?? CRYSTAL_NONE) === CRYSTAL_NONE) continue;
      if (!isTileExploredStrict(sim, localTeam, tx, tz)) continue;

      const pos = getCrystalTileWorldPos(sim, tx, tz);
      const score = pickDistance(
        'vitrix_crystal',
        pos.x,
        pos.y,
        pos.z,
        worldRadius,
        hitRadiusPx,
        priority,
        sx,
        sy,
        viewProj,
        w,
        h,
        worldPos
      );
      if (score < bestScore) {
        bestScore = score;
        best = {
          kind: 'vitrix_crystal',
          id: idx,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          hitRadiusPx,
          worldRadius,
          priority,
        };
      }
    }
  }

  return best ? { stub: best, score: bestScore } : null;
}

/**
 * Picks the best inspectable map object under screen coordinates (sx, sy) or worldPos.
 */
export function pickMapObjectAtScreen(
  sim: SimulationLike | null | undefined,
  localTeam: number,
  sx: number,
  sy: number,
  viewProj: Mat4Like | null | undefined,
  w: number,
  h: number,
  worldPos: WorldPickPos | null = null
): MapObjectStub | null {
  const candidates = getInspectableMapObjects(sim, localTeam);

  let best: MapObjectStub | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const score = pickDistance(
      c.kind,
      c.x,
      c.y,
      c.z,
      c.worldRadius,
      c.hitRadiusPx,
      c.priority,
      sx,
      sy,
      viewProj,
      w,
      h,
      worldPos
    );
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  const crystalPick = pickCrystalNearScreen(sim, localTeam, sx, sy, viewProj, w, h, worldPos);
  if (crystalPick && crystalPick.score < bestScore) {
    best = crystalPick.stub;
  }

  return best;
}

/**
 * Resolves full player-facing inspector details for a `{ kind, id }` map object reference.
 */
export function describeMapObject(
  sim: SimulationLike | null | undefined,
  ref: MapObjectRef | null | undefined,
  localTeam = 0,
  opts: { observer?: boolean } = {}
): MapObjectDescription | null {
  if (!sim || !ref || !ref.kind) return null;
  const { kind, id } = ref;
  const isObserver = Boolean(opts.observer) || localTeam < 0;
  // Unit and building names in the how-to text are the viewer's own faction names (#125).
  const viewerFaction = (sim.teams?.[localTeam] as { faction?: string } | undefined)?.faction || 'ironbloom';
  const kitName = (def: { id?: string; name?: string } | undefined): string => getDefName(def, viewerFaction);

  if (kind === 'salvage_relay') {
    const n = (sim.salvageNodes || []).find((item) => item && item.id === id);
    if (!n) return null;
    const mem = getRememberedSalvageNode(sim, n, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam, isObserver);
    const accent = getTeamAccent(sim, owner, localTeam, '#f5c438', isObserver);
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    const ringLabel = owner < 0 ? 'CAPTURE POINT' : `CLAIMED · ${ownerLabel}`;
    return {
      owner,
      ownerLabel,
      captureProgress: mem.captureProgress,
      kind,
      id: n.id,
      title: 'SALVAGE RELAY',
      subtitle: owner < 0 ? 'CONTESTABLE OBJECTIVE · NEUTRAL' : `OBJECTIVE · ${ownerLabel}`,
      ringBadge: ringLabel,
      accentColor: accent,
      emblemKey: 'salvage_relay',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'ACTIVE INCOME' : `${Math.round(prog * 100)}%`,
      barClass: owner >= 0 ? 'hp-fill' : 'cargo-fill',
      badges: [
        ringLabel,
        `+${SALVAGE_RELAY_RATE} ALLOY/s · +${SALVAGE_RELAY_RAW_SCRAP_RATE} SCRAP/s`,
        `+${SALVAGE_RELAY_VTX_RATE} VTX/s · +${SALVAGE_RELAY_RAW_VTX_RATE} RAW VTX/s`,
        `+${SALVAGE_INFLUENCE_RADIUS}T BUILD ZONE`,
      ],
      howToUse: 'Hold the depot uncontested with a unit for 3.5s.',
      benefit: isObserver
        ? `Pays +${SALVAGE_RELAY_RATE} Alloy/s + ${SALVAGE_RELAY_RAW_SCRAP_RATE} Scrap/s and +${SALVAGE_RELAY_VTX_RATE} VTX/s + ${SALVAGE_RELAY_RAW_VTX_RATE} Raw VTX/s while projecting a build zone around the relay for its owner.`
        : `Pays +${SALVAGE_RELAY_RATE} Alloy/s + ${SALVAGE_RELAY_RAW_SCRAP_RATE} Scrap/s and +${SALVAGE_RELAY_VTX_RATE} VTX/s + ${SALVAGE_RELAY_RAW_VTX_RATE} Raw VTX/s while projecting a friendly build zone around the relay.`,
      x: n.x,
      y: groundY(sim, n.x, n.z, n.y),
      z: n.z,
      worldRadius: 7.5,
    };
  }

  if (kind === 'sacred_site') {
    const s = (sim.worldMechanics?.sacredSites || []).find((item) => item && item.id === id);
    if (!s) return null;
    const mem = getRememberedSacredSite(sim, s, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam, isObserver);
    const accent = getTeamAccent(sim, owner, localTeam, '#ffd447', isObserver);
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    return {
      owner,
      ownerLabel,
      captureProgress: mem.captureProgress,
      kind,
      id: s.id,
      title: 'SACRED RESONATOR',
      subtitle: owner < 0 ? 'KING-OF-THE-HILL SPIRE · NEUTRAL' : `RESONATOR HELD · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'SACRED OBJECTIVE' : `HELD · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'sacred_site',
      barLabel: owner >= 0 ? 'HELD' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'CONNECTED' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill voltaic',
      badges: ['4s CAPTURE'],
      howToUse: isObserver
        ? 'Station combat units near the resonator for 4s to capture. Hold all 3 Resonators on the map simultaneously.'
        : 'Station friendly combat units near the resonator for 4s to capture. Hold all 3 Resonators on the map simultaneously.',
      benefit:
        sim.mutators?.sacredVictory === false || sim.gameMode === 'siege_protocol' || sim.gameMode === 'monolith_siege'
          ? 'Sacred victory is disabled in this match.'
          : 'Holding all 3 Sacred Resonators starts a 6-minute victory countdown for the controlling alliance.',
      x: s.x,
      y: groundY(sim, s.x, s.z, s.y),
      z: s.z,
      worldRadius: 6.5,
    };
  }

  if (kind === 'tech_landmark') {
    const lm = (sim.worldMechanics?.techLandmarks || []).find((item) => item && item.id === id);
    if (!lm || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('techLandmark', lm))) return null;
    const meta = LANDMARK_META[lm.type] || {
      title: 'PRE-FRACTURE TECH LANDMARK',
      badges: ['TECH FACILITY'],
      howToUse: 'Move combat units or a Sapper Droid to the landmark to claim.',
      benefit: 'Grants strategic map bonuses while controlled.',
    };
    const mem = getRememberedTechLandmark(sim, lm, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam, isObserver);
    const accent = getTeamAccent(sim, owner, localTeam, '#2cf6ff', isObserver);
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    return {
      owner,
      ownerLabel,
      captureProgress: mem.captureProgress,
      kind,
      id: lm.id,
      title: meta.title,
      subtitle: owner < 0 ? 'TECH LANDMARK · CLAIMABLE' : `LANDMARK · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'CAPTURE POINT' : `ONLINE · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'tech_landmark',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'ACTIVE' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill',
      badges: ['TECH FACILITY', ...meta.badges],
      howToUse: meta.howToUse,
      benefit: meta.benefit,
      x: lm.x,
      y: groundY(sim, lm.x, lm.z, lm.y),
      z: lm.z,
      worldRadius: 6.0,
    };
  }

  if (kind === 'vault') {
    const v = (sim.caches?.vaults || []).find((item) => item && item.id === id);
    if (!v) return null;
    const memV = getRememberedVault(sim, v, localTeam, false);
    if (memV.cracked || memV.opened) return null;
    const vaultVis = isWorldVisible(sim, localTeam, v.x, v.z);
    const aliveGuards = vaultVis
      ? (sim.caches?.neutralEntities || []).filter((e) => e && e.vaultId === v.id && (e.hp ?? 0) > 0).length
      : -1;
    const locked = !memV.unlocked && (aliveGuards < 0 || aliveGuards > 0);
    const accent = locked ? '#ff4757' : '#8bff54';
    return {
      kind,
      id: v.id,
      title: 'PRE-FRACTURE VAULT',
      subtitle: locked
        ? aliveGuards >= 0
          ? `LOCKED TREASURY · ${aliveGuards} GUARDIAN(S) ALIVE`
          : 'LOCKED TREASURY · GUARDED'
        : 'UNLOCKED TREASURY · READY TO LOOT',
      ringBadge: locked ? 'GUARDED VAULT' : 'UNLOCKED',
      accentColor: accent,
      emblemKey: 'vault',
      barLabel: locked ? 'GUARDS' : 'VAULT',
      barRatio: locked ? 0 : 1,
      barText: locked ? (aliveGuards >= 0 ? `${aliveGuards} ACTIVE` : 'GUARDED') : 'UNLOCKED',
      barClass: locked ? 'hp-fill crit' : 'hp-fill',
      badges: [locked ? 'LOCKED' : 'OPEN PICKUP', 'JACKPOT REWARD'],
      howToUse: locked
        ? 'Destroy every Rogue Turret and Sentry Mech guarding this Vault, then drive any ground unit to the vault.'
        : 'All guards are eliminated! Move any friendly ground unit into the open vault to claim its stockpile.',
      benefit: 'The vault holds a resource stockpile, combat upgrade or reinforcement prize.',
      x: v.x,
      y: groundY(sim, v.x, v.z, v.y),
      z: v.z,
      worldRadius: 6.5,
    };
  }

  if (kind === 'neutral_guard') {
    const g = (sim.caches?.neutralEntities || []).find((item) => item && item.id === id);
    if (!g || g.hp <= 0 || !isWorldVisible(sim, localTeam, g.x, g.z)) return null;
    const isMech = g.type === 'sentry_mech';
    const ratio = clamp(g.hp / Math.max(1, g.maxHp || 380), 0, 1);
    return {
      kind,
      id: g.id,
      title: isMech ? 'PRE-FRACTURE SENTRY MECH' : 'ROGUE SECURITY TURRET',
      subtitle: 'HOSTILE NEUTRAL GUARDIAN · TARGETABLE',
      ringBadge: 'VAULT GUARD',
      accentColor: '#ff4757',
      emblemKey: 'neutral_guard',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(g.hp)} / ${Math.ceil(g.maxHp || 380)}`,
      barClass: 'hp-fill crit',
      badges: ['HOSTILE NEUTRAL', 'ALLOY SALVAGE'],
      howToUse: 'Select a squad (3+ combat units or tanks recommended) and right-click this guardian to destroy it.',
      benefit: 'Drops Alloy salvage on destruction and helps unlock the nearby Pre-Fracture Vault.',
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      worldRadius: 4.0,
    };
  }

  if (kind === 'relic') {
    const r = (sim.relics?.relics || []).find((item) => item && item.id === id);
    if (!r || r.socketBuildingId != null || r.carrierId != null) return null;
    return {
      kind,
      id: r.id,
      title: 'SINGULARITY CORE',
      subtitle: 'PRE-FRACTURE RELIC · COLLECTIBLE OBJECTIVE',
      ringBadge: 'VAULT RELIC',
      accentColor: '#2cf6ff',
      emblemKey: 'relic',
      barLabel: 'CORE',
      barRatio: 1,
      barText: 'UNCLAIMED ON GROUND',
      barClass: 'cargo-fill voltaic',
      badges: ['GLOBAL REVEAL ON PICKUP', '-35% CARRIER SPD', 'VAULT TIERS 1-3'],
      howToUse: 'Right-click with a ground combat unit and escort it to your Yard or Tech Lab.',
      benefit:
        'The first Core grants +20% Vitrix and Alloy yield and +15% unit production speed. Each additional tier unlocks more bonuses.',
      x: r.x,
      y: groundY(sim, r.x, r.z, r.y),
      z: r.z,
      worldRadius: 4.5,
    };
  }

  if (kind === 'cache') {
    const c = (sim.caches?.caches || []).find((item) => item && item.id === id);
    if (!c) return null;
    const memC = getRememberedCache(sim, c, localTeam, false);
    if (memC.collected) return null;
    const isChaos = Boolean(c.kind === 'voltaic_decoy' || c.isChaos || c.chaotic);
    const meta = CACHE_LABEL_META[c.kind] || {
      label: 'Orbital Supply Drop',
      benefit: 'Grants instant Vitrix, Alloy, repairs, or unit reinforcements.',
    };
    return {
      kind,
      id: c.id,
      title: isChaos ? 'VOLATILE DROP-POD' : `SUPPLY CACHE · ${meta.label.toUpperCase()}`,
      subtitle: 'COLLECTIBLE SUPPLY CRATE',
      ringBadge: 'SUPPLY DROP',
      accentColor: '#a8ff4a',
      emblemKey: 'cache',
      barLabel: 'CRATE',
      barRatio: 1,
      barText: 'READY TO COLLECT',
      barClass: 'hp-fill',
      badges: [c.isDropPod || c.isPod ? 'ORBITAL POD' : 'FIELD CACHE', isChaos ? 'HIGH VOLATILITY' : 'SAFE PICKUP'],
      howToUse: 'Move a unit to the cache to collect it.',
      benefit: cacheReward(c.kind, c.amount, meta.benefit),
      x: c.x,
      y: groundY(sim, c.x, c.z, c.y),
      z: c.z,
      worldRadius: 4.2,
    };
  }

  if (kind === 'garrison') {
    const g = (sim.worldMechanics?.garrisons || []).find((item) => item && item.id === id);
    if (!g || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('garrison', g))) return null;
    const memG = getRememberedGarrison(sim, g, localTeam, false);
    if (memG.destroyed) return null;
    const occCount = memG.occupantsCount;
    const isRuin = g.type === 'fortified_ruin';
    const isPrecinct = g.type === 'precinct_bunker';
    const cap = g.maxOccupants || g.capacity || (isRuin ? 3 : 4);

    const rangeBonus = isRuin ? '+1.5 RANGE' : '+2.5 RANGE';
    const ownerLabel = occCount > 0 ? getTeamLabel(sim, memG.owner, localTeam, isObserver) : 'EMPTY BUNKER';
    const maxHp = Math.max(1, g.maxHp || 1200);
    const curHp = memG.hp ?? maxHp;
    const ratio = clamp(curHp / maxHp, 0, 1);
    const title = isRuin ? 'FORTIFIED RUIN' : isPrecinct ? 'PRECINCT WATCHHOUSE' : 'FORTIFIED STRONGPOINT';
    return {
      kind,
      id: g.id,
      title,
      subtitle: `GARRISONABLE STRUCTURE · ${ownerLabel} (${occCount}/${cap})`,
      ringBadge: 'INFANTRY GARRISON',
      canEject: !isObserver && occCount > 0 && memG.owner === localTeam,
      capacity: String(occCount) + '/' + cap,
      owner: memG.owner,
      ownerLabel,
      accentColor: getTeamAccent(sim, occCount > 0 ? memG.owner : -1, localTeam, '#f5b93b', isObserver),
      emblemKey: 'garrison',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(curHp)} / ${Math.ceil(maxHp)} · ${occCount}/${cap} INSIDE`,
      barClass: 'hp-fill',
      badges: [`${cap} INFANTRY GARRISON`, `CAPACITY ${occCount}/${cap}`, rangeBonus],
      howToUse: isRuin
        ? 'Select Enforcer or Rocket Droids (up to 3) and right-click the Fortified Ruin to garrison inside (select to eject).'
        : 'Select Enforcer or Rocket Droids (up to 4) and right-click the Strongpoint to garrison inside (select to eject).',
      benefit: 'Garrisoned infantry fire from cover with ' + rangeBonus.toLowerCase() + '.',
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      worldRadius: 5.5,
    };
  }

  if (kind === 'bridge') {
    const br = (sim.worldMechanics?.bridges || []).find((item) => item && item.id === id);
    if (!br) {
      const mapGeo = (sim.map || {}) as MapGeoData;
      const mapBridges = Array.isArray(mapGeo.bridges) ? mapGeo.bridges : [];
      const fallbackIdx = typeof id === 'number' && id >= 1000 ? id - 1000 : -1;
      const mbr =
        mapBridges.find((item) => item && item.id === id) ||
        (fallbackIdx >= 0 ? mapBridges[fallbackIdx] : undefined) ||
        null;
      if (!mbr) return null;
      const bx = typeof mbr.x === 'number' ? mbr.x : ((mbr.tx ?? 0) + 0.5) * TILE_SIZE;
      const bz = typeof mbr.z === 'number' ? mbr.z : ((mbr.tz ?? 0) + 0.5) * TILE_SIZE;
      return {
        kind,
        id,
        title: String(
          bridgeDisplayName(sim.map?.worldGraph as WorldGraph | undefined, mbr.id ?? id) || mbr.name || 'HIGHWAY BRIDGE'
        ).toUpperCase(),
        subtitle: 'ELEVATED TRANSIT CROSSING · INTACT',
        ringBadge: 'CYAN TRANSIT SPAN',
        accentColor: '#2cf6ff',
        emblemKey: 'bridge',
        barLabel: 'INTEGRITY',
        barRatio: 1,
        barText: 'PASSABLE SPAN',
        barClass: 'hp-fill',
        badges: ['HIGHWAY CORRIDOR', 'GROUND PASSABLE'],
        howToUse: 'Move armor and infantry columns across the highway span to bypass river/chasm terrain.',
        benefit: 'Provides high-speed armored transit across sector chokepoints.',
        x: bx,
        y: groundY(sim, bx, bz, mbr.y),
        z: bz,
        worldRadius: 7.5,
      };
    }
    const memBr = getRememberedBridge(sim, br, localTeam, false);
    const holo = memBr.state === 'holo' || (memBr.state !== 'destroyed' && Boolean(br.holoActive));
    const intact = !holo && memBr.state !== 'destroyed';
    const holoSecs = memBr.holoTimer ?? br.holoTimer ?? 0;
    const ratio = intact ? clamp(memBr.hp / Math.max(1, br.maxHp || 900), 0, 1) : holo ? clamp(holoSecs / 45, 0, 1) : 0;
    const crossingLabel =
      br.kind === 'viaduct' ? 'ELEVATED VIADUCT' : br.kind === 'causeway' ? 'CAUSEWAY SPAN' : 'HIGHWAY BRIDGE';
    // The crossing's display name is the one its plate and the map tools show (#99).
    const crossingName = bridgeDisplayName(sim.map?.worldGraph as WorldGraph | undefined, br.id);
    const stateText = holo
      ? 'HOLO-BRIDGE ACTIVE'
      : intact
        ? 'DESTRUCTIBLE CROSSING · INTACT'
        : 'COLLAPSED SPAN · IMPASSABLE';
    return {
      kind,
      id: br.id,
      title: crossingName ? crossingName.toUpperCase() : crossingLabel,
      subtitle: crossingName ? `${crossingLabel} · ${stateText}` : stateText,
      ringBadge: intact ? 'CROSSING · DESTRUCTIBLE' : holo ? 'CYAN HOLO-SPAN' : 'DESTROYED · HACKABLE',
      accentColor: holo ? '#2cf6ff' : intact ? '#f5c438' : '#ff4757',
      emblemKey: 'bridge',
      barLabel: intact ? 'SPAN HP' : holo ? 'HOLO' : 'WRECKED',
      barRatio: ratio,
      barText: intact
        ? `${Math.ceil(memBr.hp)} / ${Math.ceil(br.maxHp || 900)}`
        : holo
          ? `${Math.ceil(holoSecs)}s LEFT`
          : 'SEND SAPPER TO REBUILD',
      barClass: intact ? 'hp-fill' : holo ? 'cargo-fill voltaic' : 'hp-fill crit',
      badges: [
        'DESTROY / HACK CROSSING',
        '45s HOLO-SPAN',
        intact ? 'GROUND PASSABLE' : holo ? 'HOLO PASSABLE' : 'BLOCKED',
      ],
      howToUse: intact
        ? 'Cross freely with ground armies, or Force-Attack/destroy the crossing to strand enemy columns (Sappers hack kiosks for a 45s Holo-Span).'
        : 'Send a Sapper Droid to the bridgehead kiosk to hack and project a temporary 45s cyan Holo-Bridge.',
      benefit:
        'Destroyable crossing spanning rivers, bays, and chasms; Sappers can hack destroyed crossings into temporary 45s Holo-Bridges.',
      x: br.x,
      y: groundY(sim, br.x, br.z, br.y),
      z: br.z,
      worldRadius: 7.5,
    };
  }

  if (kind === 'geovent') {
    const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
    const idx = Number(id) - 1;
    const gv = geoVents.find((item) => item && item.id === id) || geoVents[idx] || null;
    if (!gv) return null;
    const gx = gv.x ?? (gv.tx + 0.5) * TILE_SIZE;
    const gz = gv.z ?? (gv.tz + 0.5) * TILE_SIZE;
    const memGv = getRememberedGeoVent(sim, gv, localTeam, false);
    const tapped = memGv.suppressed;
    const gvVis = isWorldVisible(sim, localTeam, gx, gz);
    const cycle = Math.max(1, gv.eruptionInterval ?? 45);
    const timer = gvVis ? (Number.isFinite(gv.eruptionTimer) ? gv.eruptionTimer : (gv.timer ?? 0)) : 0;
    return {
      kind,
      id: gv.id ?? id,
      title: 'GEOTHERMAL STEAM VENT',
      condition: tapped ? 'tapped' : gvVis && gv.activeBlastTimer > 0 ? 'venting' : 'idle',
      secondsLeft: !tapped && gvVis ? Math.max(0, Math.ceil(timer)) : undefined,
      subtitle: tapped ? 'HARNESSED BY GEO-TAP TURBINE' : 'ACTIVE PLASMA HAZARD · BUILDABLE VENT',
      ringBadge: tapped ? 'TAPPED · +240 POWER' : 'THERMAL HAZARD',
      accentColor: tapped ? '#8bff54' : '#ff8b3d',
      emblemKey: 'geovent',
      barLabel: tapped ? 'TURBINE' : 'ERUPTION',
      barRatio: tapped ? 1 : gvVis ? clamp(1 - timer / cycle, 0, 1) : 0,
      barText: tapped ? 'SUPPRESSED (+240 PWR)' : gvVis ? `${Math.max(0, Math.ceil(timer))}s` : 'ACTIVE VENT',
      barClass: tapped ? 'hp-fill' : 'cargo-fill',
      badges: ['+240 POWER W/ GEO-TAP', cycle + 's CYCLE'],
      howToUse: 'A Geo-Tap Turbine suppresses eruptions and adds +240 Power.',
      benefit: 'Eruptions deal up to 110 damage at the vent.',
      x: gx,
      y: groundY(sim, gx, gz, gv.y),
      z: gz,
      worldRadius: gv.radius || 5.0,
    };
  }

  if ((kind as string) === 'cover_field') {
    if (sim.mutators?.sceneRules === false) return null;
    const coverFields = Array.isArray(sim.map?.coverFields) ? sim.map.coverFields : [];
    const cf = coverFields.find((item) => item && (item.id === id || String(item.id) === String(id))) || null;
    if (!cf) return null;
    const sceneSites = (sim.map as { sceneSites?: SceneSite[] } | undefined)?.sceneSites;
    const site = Array.isArray(sceneSites) ? sceneSites.find((s) => s && s.id === cf.siteId) || null : null;
    const rad = Math.round((cf.radius || 6.5) * 10) / 10;
    const drPct = Math.round((1 - (cf.damageMult ?? 0.78)) * 100);
    return {
      kind: 'cover_field',
      id: cf.id,
      cover: cf,
      title: site?.name ? `${String(site.name).toUpperCase()} · COVER FIELD` : 'INFANTRY COVER FIELD',
      subtitle: `TACTICAL INFANTRY COVER · -${drPct}% INCOMING DMG (${rad}u)`,
      ringBadge: `INFANTRY COVER · -${drPct}% INFANTRY DMG`,
      accentColor: '#3ef7ff',
      emblemKey: 'stealth_park',
      barLabel: 'INFANTRY DR',
      barRatio: clamp(1 - (cf.damageMult ?? 0.78), 0, 1),
      barText: `-${drPct}% DMG · ${rad}u RADIUS`,
      barClass: 'cargo-fill voltaic',
      badges: ['INFANTRY ONLY', `-${drPct}% DAMAGE`, `${rad}u RADIUS`, 'NO WALL STACK'],
      howToUse: `Move ground infantry inside the ${rad}u cover field before engaging. Vehicles and aircraft gain no cover here.`,
      benefit: `Reduces incoming non-radiation damage to infantry by ${drPct}% (including splash, support powers, and hazards; does not stack with wall cover).`,
      x: cf.x,
      y: groundY(sim, cf.x, cf.z),
      z: cf.z,
      worldRadius: cf.radius || 6.5,
    };
  }

  if (kind === 'stealth_park') {
    const parks = sim.hazards?.stealthParks || [];
    const idx = Number(id) - 1;
    const pk = parks.find((item) => item && item.id === id) || parks[idx] || null;
    if (!pk) return null;
    return {
      kind,
      id: pk.id ?? id,
      title: 'STEALTH BIO-PARK',
      subtitle: 'TACTICAL CONCEALMENT CANOPY',
      ringBadge: 'GREEN CANOPY · STEALTH COVER',
      accentColor: '#45e585',
      emblemKey: 'stealth_park',
      barLabel: null,
      barRatio: null,
      barText: '',
      barClass: '',
      badges: ['GROUND STEALTH', 'AMBUSH COVER'],
      howToUse:
        'Park ground units inside the bio-park canopy to ambush passing columns (revealed if firing or radar-scanned).',
      benefit: 'Conceals ground units from enemy vision outside 4.5u close detection range.',
      x: pk.x,
      y: groundY(sim, pk.x, pk.z, pk.y),
      z: pk.z,
      worldRadius: pk.radius || 8.5,
    };
  }

  if (kind === 'cryo_leak') {
    const entry = resolveCryoLeakEntry(sim, id, localTeam);
    if (!entry) return null;
    const { cl, sealed } = entry;
    const clVis = isWorldVisible(sim, localTeam, cl.x, cl.z);
    const steam = !sealed && clVis && (cl.steamTimer || 0) > 0;
    return {
      kind,
      id: cl.id ?? id,
      condition: sealed ? 'sealed' : steam ? 'steam' : 'idle',
      title: sealed ? 'SEALED CRYO-COOLANT LEAK' : steam ? 'BOILING CRYO STEAM CLOUD' : 'CRYO-COOLANT SPILL',
      subtitle: sealed
        ? 'LEAK CONTAINED · HAZARD NEUTRALIZED'
        : steam
          ? `BLINDING STEAM · ${Math.ceil(cl.steamTimer)}s`
          : 'SUB-ZERO TERRAIN HAZARD',
      ringBadge: sealed
        ? 'SEALED BY ENGINEER · SAFE PASSAGE'
        : steam
          ? 'STEAM SCREEN · CONCEALMENT'
          : 'CYAN SPILL · -40% HEAVY SPD',
      accentColor: sealed ? '#8bff54' : '#54d9ff',
      emblemKey: 'cryo_leak',
      barLabel: steam ? 'STEAM' : null,
      barRatio: steam ? clamp(cl.steamTimer / 10, 0, 1) : null,
      barText: steam ? `${Math.ceil(cl.steamTimer)}s` : '',
      barClass: 'cargo-fill voltaic',
      badges:
        sim.mutators?.sceneRules === false
          ? ['-40% HEAVY VEHICLE SPD', 'FLAME BOILS STEAM']
          : sealed
            ? ['SEALED BY ENGINEER', 'HAZARD CLEARED']
            : ['ENGINEER SEALS CRYO LEAK', '-40% HEAVY VEHICLE SPD', 'FLAME BOILS STEAM'],
      howToUse:
        sim.mutators?.sceneRules === false
          ? 'Lure enemy Tanks/Siege Striders into the spill, or shoot it with Thermite Crawlers to flash-boil a blinding steam screen.'
          : sealed
            ? 'An Engineer has sealed the adjacent pump house, clearing the cryo hazard.'
            : 'Send an Engineer within 4.2u of the adjacent Cryo Relief Pump House to seal the leak, or shoot it with Thermite Crawlers for steam.',
      benefit:
        'Slows heavy tracked armor by 40%, and thermal hits create a 10s vision-blocking steam cloud unless sealed by an Engineer.',
      x: cl.x,
      y: groundY(sim, cl.x, cl.z, cl.y),
      z: cl.z,
      worldRadius: cl.radius || 6.5,
    };
  }

  if ((kind as string) === 'cryo_pump_station') {
    if (sim.mutators?.sceneRules === false) return null;
    const entry = resolveCryoLeakEntry(sim, id, localTeam);
    if (!entry) return null;
    const { cl, memCl, sealed } = entry;
    const px = cl.pumpX ?? cl.x;
    const pz = cl.pumpZ ?? cl.z;
    return {
      kind: 'cryo_pump_station',
      id: cl.id ?? id,
      title: 'CRYO RELIEF PUMP HOUSE',
      condition: sealed ? 'sealed' : 'idle',
      subtitle: sealed ? 'VALVE SEALED · CRYO LEAK CONTAINED' : 'SEALABLE HAZARD VALVE · ACTIVE LEAK',
      ringBadge: sealed ? 'SEALED BY ENGINEER' : 'ENGINEER SEALS CRYO LEAK',
      accentColor: sealed ? '#8bff54' : '#54d9ff',
      emblemKey: 'cryo_leak',
      barLabel: 'VALVE',
      barRatio: sealed ? 1 : clamp(memCl.sealProgress || 0, 0, 1),
      barText: sealed ? 'SEALED' : 'ENGINEER TO SEAL',
      barClass: sealed ? 'hp-fill' : 'cargo-fill voltaic',
      badges: [sealed ? 'SEALED BY ENGINEER' : 'ENGINEER SEALS CRYO LEAK', '4.2u CONTACT', '-40% HEAVY SPD'],
      howToUse: sealed
        ? 'The Cryo Relief Pump House valve has been sealed by an Engineer, clearing the nearby coolant spill.'
        : 'Move any Engineer within 4.2u of this pump house to permanently seal the adjacent Cryo-Coolant Leak.',
      benefit:
        'Sealing the pump house clears the -40% heavy vehicle slowdown pool and stops thermal steam-screen hazards.',
      x: px,
      y: groundY(sim, px, pz, cl.y),
      z: pz,
      worldRadius: 4.5,
    };
  }

  if (kind === 'transformer') {
    const tr = (sim.hazards?.streetTransformers || []).find((item) => item && item.id === id);
    if (!tr) return null;
    const memTr = getRememberedTransformer(sim, tr, localTeam, false);
    if (memTr.destroyed) return null;
    const maxHp = tr.maxHp || 250;
    const curHp = memTr.hp ?? maxHp;
    const ratio = clamp(curHp / maxHp, 0, 1);
    return {
      kind,
      id: tr.id,
      title: 'SUB-GRID STREET TRANSFORMER',
      subtitle: 'DESTRUCTIBLE VOLATILE EMP NODE',
      ringBadge: 'ELECTRIC NODE · SHOOT TO DETONATE',
      accentColor: '#3ef7ff',
      emblemKey: 'transformer',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(curHp)} / ${maxHp}`,
      barClass: 'cargo-fill voltaic',
      badges: ['9u EMP BLAST', '4.5s STUN + 35 DMG'],
      howToUse: 'Wait for enemy vehicles or drones to pass near this transformer, then destroy it with weapons fire.',
      benefit: 'Detonates a 9u EMP chain-arc that stuns mechanized units for 4.5s and deals up to 35 overload damage.',
      x: tr.x,
      y: groundY(sim, tr.x, tr.z, tr.y),
      z: tr.z,
      worldRadius: 3.8,
    };
  }

  if (kind === 'crashed_hulk') {
    const h = (sim.disasters?.crashedHulks || []).find((item) => item && item.id === id);
    if (!h) return null;
    const mem = getRememberedCrashedHulk(sim, h, localTeam, false);
    if (mem.scrapped || mem.salvaged || mem.hp <= 0) return null;
    return {
      kind,
      id: h.id,
      title: 'ORBITAL DERELICT HULK',
      subtitle: 'SALVAGEABLE CRASH WRECKAGE',
      ringBadge: 'STARFIRE SITE · TOWABLE HULK',
      accentColor: '#ffb74a',
      emblemKey: 'crashed_hulk',
      barLabel: 'SALVAGE',
      barRatio: 1,
      barText: 'TOW TO REFINERY',
      barClass: 'cargo-fill',
      badges: ['TOW-RIG TARGET', 'BLUEPRINT +10% DMG'],
      howToUse: `Select a ${kitName(UNITS.towrig)} and right-click this derelict to haul it back to your ${kitName(BUILDINGS.refinery)}, and harvest nearby Starfire crystals.`,
      benefit: 'Delivering the hulk awards a huge Alloy jackpot and a 60s +10% Blueprint weapon damage boost.',
      x: mem.x,
      y: groundY(sim, mem.x, mem.z, h.y ?? h.wy),
      z: mem.z,
      worldRadius: 5.5,
    };
  }

  if (kind === 'seep') {
    const source = sim.map?.seepNodes?.find((v, i) => (v.id ?? i) === id);
    if (!source) return null;
    const x = source.x ?? (source.tx + 0.5) * TILE_SIZE,
      z = source.z ?? (source.tz + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, x, z)) return null;
    const known = isWorldVisible(sim, localTeam, x, z);
    const finite = source.variant === CRYSTAL_VIRIDIAN;
    const stock = known && Number.isFinite(source.reserve) ? Math.max(0, Math.round(source.reserve!)) : null;
    const max = source.maxReserve ?? 0;
    return {
      kind,
      id,
      title: 'VITRIX SEEP',
      subtitle: 'CRYSTAL SOURCE',
      ringBadge: finite ? 'FINITE FIELD' : 'VOLTAIC SOURCE',
      accentColor: finite ? '#8ccc7d' : '#71c3d8',
      emblemKey: finite ? 'vitrix_viridian' : 'vitrix_voltaic',
      barLabel: 'RESERVE',
      barRatio: stock != null && max > 0 ? clamp(stock / max, 0, 1) : null,
      barText: !known ? 'OUT OF SIGHT' : stock == null ? '—' : max > 0 ? stock + ' / ' + max : String(stock),
      barClass: 'cargo-fill',
      badges: [],
      howToUse: 'Harvest the crystals beside the vent.',
      benefit: finite ? 'Viridian crystals do not regrow.' : 'This reserve feeds nearby crystal growth.',
      x,
      y: groundY(sim, x, z),
      z,
      worldRadius: 1.6,
    };
  }

  if (kind === 'vitrix_crystal') {
    const cs = getCrystalSimView(sim);
    const idx = typeof id === 'number' && Number.isInteger(id) ? id : -1;
    if (!cs || !cs.amount || !cs.variant || idx < 0 || idx >= MAP_SIZE * MAP_SIZE) return null;
    const tx = idx % MAP_SIZE;
    const tz = (idx - tx) / MAP_SIZE;
    if (localTeam >= 0 && !isTileExploredStrict(sim, localTeam, tx, tz)) return null;
    const amt = Math.round(cs.amount[idx] ?? 0);
    const variant = cs.variant[idx] ?? CRYSTAL_NONE;
    if (amt <= 0 || variant === CRYSTAL_NONE) return null;

    const pos = getCrystalTileWorldPos(sim, tx, tz);
    const visible = localTeam < 0 || isWorldVisible(sim, localTeam, pos.x, pos.z);
    const maxAmt = getCrystalMaxAmount(variant);
    const unitValue = getCrystalUnitValue(variant);
    const totalVtx = Math.round(amt * unitValue);

    const isStarfire = variant === CRYSTAL_STARFIRE;
    const isVoltaic = variant === CRYSTAL_VOLTAIC;
    const title = isStarfire ? 'STARFIRE VITRIX' : isVoltaic ? 'VOLTAIC VITRIX' : 'VIRIDIAN VITRIX';
    const accentColor = isStarfire ? '#ffe066' : isVoltaic ? '#3ef7ff' : '#58ff7a';
    const emblemKey = isStarfire ? 'vitrix_starfire' : isVoltaic ? 'vitrix_voltaic' : 'vitrix_viridian';
    const radDps = isStarfire
      ? STARFIRE_CONFIG.radDps
      : isVoltaic
        ? CRYSTAL_CONFIG.voltaicRadDps
        : CRYSTAL_CONFIG.viridianRadDps;
    const ringBadge = isStarfire
      ? 'STARFIRE DEPOSIT · ULTRA-YIELD'
      : isVoltaic
        ? 'VOLTAIC DEPOSIT · VOLATILE'
        : 'VIRIDIAN DEPOSIT · HARVESTER TARGET';
    const variantTag = isStarfire ? 'ULTRA-YIELD' : isVoltaic ? 'CHAIN DETONATES' : 'STANDARD ORE';

    const hoverLabel = visible
      ? `${title} · ${amt}/${maxAmt} (${totalVtx.toLocaleString()} VTX)`
      : `${title} · ${unitValue} VTX/UNIT · SHROUDED`;

    return {
      kind,
      id: idx,
      title,
      hoverLabel,
      subtitle: visible
        ? `${amt} / ${maxAmt} UNITS · ${totalVtx.toLocaleString()} VTX LEFT`
        : 'EXPLORED DEPOSIT · OUT OF SIGHT',
      ringBadge,
      accentColor,
      emblemKey,
      barLabel: 'VITRIX',
      barRatio: visible ? clamp(amt / maxAmt, 0, 1) : null,
      barText: visible ? `${amt} / ${maxAmt} (${totalVtx.toLocaleString()} VTX)` : 'OUT OF SIGHT',
      barClass: 'cargo-fill',
      badges: [`${unitValue} VTX/UNIT`, `${radDps} RAD DPS`, variantTag],
      howToUse: `Right-click with a ${kitName(UNITS.harvester)} to assign it to this Vitrix field until depleted.`,
      benefit: `Yields ${unitValue} Vitrix per unit (up to ${(maxAmt * unitValue).toLocaleString()} VTX per full tile) at your ${kitName(BUILDINGS.refinery)}.`,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      worldRadius: 1.65,
    };
  }

  if (kind === 'scrap_field') {
    const sf = (sim.scrapFields || []).find((item) => item && item.id === id);
    if (!sf) return null;
    const memSf = getRememberedScrapField(sim, sf, localTeam, false);
    if (memSf.depleted || memSf.amount <= 0) return null;
    const maxAmt = Math.max(1, sf.maxAmount || memSf.amount || STARTER_SCRAP_ALLOY);
    const ratio = clamp(memSf.amount / maxAmt, 0, 1);
    const title = sf.isWreckagePile
      ? 'BATTLEFIELD WRECKAGE'
      : sf.isStarter
        ? 'STARTER SCRAP DEPOSIT'
        : 'CONTESTED SALVAGE YARD';
    return {
      kind,
      id: sf.id,
      title,
      subtitle: `${Math.round(memSf.amount)} / ${Math.round(maxAmt)} SCRAP REMAINING`,
      capacity: String(Math.round(memSf.amount)) + ' / ' + Math.round(maxAmt),
      ringBadge: 'SALVAGER TARGET',
      accentColor: '#f5a623',
      emblemKey: 'salvage_relay',
      barLabel: 'SCRAP',
      barRatio: ratio,
      barText: `${Math.round(memSf.amount)} / ${Math.round(maxAmt)} SCRAP`,
      barClass: 'cargo-fill',
      badges: [
        sf.isWreckagePile ? 'WRECK SALVAGE' : sf.isStarter ? 'BASE DEPOSIT' : 'CONTESTED YARD',
        'FINITE SCRAP',
        '4.0 SCRAP/s',
      ],
      howToUse: `Build a ${kitName(BUILDINGS.extractor)} (spawns 1 free ${kitName(UNITS.salvager)}) or train more at the ${kitName(BUILDINGS.factory)} and right-click this scrap field.`,
      benefit: `Each ${kitName(UNITS.salvager)} hauls up to 32 Scrap per trip back to your nearest ${kitName(BUILDINGS.extractor)} for Alloy smelting (or ${kitName(BUILDINGS.yard)} fallback).`,
      x: sf.x,
      y: groundY(sim, sf.x, sf.z, sf.y),
      z: sf.z,
      worldRadius: 4.5,
    };
  }

  const kindStr = kind as string;
  const mapGeo = (sim.map || {}) as MapGeoData;

  if (kindStr === 'tunnel') {
    const tunnels = Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels : [];
    const idx = typeof id === 'number' && id >= 2000 ? id - 2000 : -1;
    const tn = tunnels.find((item) => item && item.id === id) || (idx >= 0 ? tunnels[idx] : undefined) || null;
    if (!tn) return null;
    const tx = typeof tn.x === 'number' ? tn.x : typeof tn.x1 === 'number' ? tn.x1 : ((tn.tx ?? 0) + 0.5) * TILE_SIZE;
    const tz = typeof tn.z === 'number' ? tn.z : typeof tn.z1 === 'number' ? tn.z1 : ((tn.tz ?? 0) + 0.5) * TILE_SIZE;
    return {
      kind: 'tunnel',
      id,
      title: String(tn.name || 'SUB-ARTERIAL TUNNEL PORTAL').toUpperCase(),
      subtitle: 'UNDERGROUND TRANSIT CORRIDOR · REINFORCED',
      ringBadge: 'TUNNEL APPROACH',
      accentColor: '#f5b93b',
      emblemKey: 'bridge',
      barLabel: 'CORRIDOR',
      barRatio: 1,
      barText: 'PORTAL ACTIVE',
      barClass: 'cargo-fill',
      badges: ['SUBTERRANEAN LANE', 'FLANK ROUTE'],
      howToUse: 'Use tunnel portal approaches as fortified staging lanes or ambush chokepoints near districts.',
      benefit: 'Marks a reinforced sub-surface highway portal linking contested city quadrants.',
      x: tx,
      y: groundY(sim, tx, tz, tn.y),
      z: tz,
      worldRadius: 6.0,
    };
  }

  if (kindStr === 'edge_portal') {
    const portals = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals : [];
    const idx = typeof id === 'number' && id >= 3000 ? id - 3000 : -1;
    const ep = portals.find((item) => item && item.id === id) || (idx >= 0 ? portals[idx] : undefined) || null;
    if (!ep) return null;
    const ex = typeof ep.x === 'number' ? ep.x : ((ep.tx ?? 0) + 0.5) * TILE_SIZE;
    const ez = typeof ep.z === 'number' ? ep.z : ((ep.tz ?? 0) + 0.5) * TILE_SIZE;
    const edgeTag = ep.edge ? `${String(ep.edge).toUpperCase()} PERIMETER` : 'SECTOR PERIMETER';
    return {
      kind: 'edge_portal',
      id,
      title: String(ep.label || ep.name || 'Sector Edge Blast Portal'),
      subtitle: `${edgeTag} · BULKHEAD GATEWAY`,
      ringBadge: 'PERIMETER ACCESS',
      accentColor: '#c842ff',
      emblemKey: 'garrison',
      barLabel: 'SEAL',
      barRatio: 1,
      barText: 'PERIMETER LOCKED',
      barClass: 'cargo-fill',
      badges: ['BLAST GATEWAY', edgeTag],
      howToUse:
        'Anchor perimeter defense turrets and radar pylons around edge blast portals to guard flank approaches.',
      benefit: 'Heavy armored bulkhead gateway marking a strategic sector boundary entry corridor.',
      x: ex,
      y: groundY(sim, ex, ez, ep.y),
      z: ez,
      worldRadius: 6.5,
    };
  }

  if (kindStr === 'waystation') {
    const waystations = sim.worldMechanics?.maglev?.waystations || [];
    const ws =
      waystations.find((item, idx) => item && (item.id === id || (typeof item.id !== 'number' && idx + 1 === id))) ||
      null;
    if (!ws) return null;
    const memWs = getRememberedWaystation(sim, ws, localTeam, false);
    const owner = memWs.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam, isObserver);
    const prog = owner >= 0 ? 1 : Math.max(0, Math.min(1, memWs.captureProgress));
    const accent = getTeamAccent(sim, owner, localTeam, '#ffd166', isObserver);
    return {
      owner,
      ownerLabel,
      captureProgress: memWs.captureProgress,
      kind: 'waystation',
      id: ws.id ?? id,
      title: 'MAGLEV WAYSTATION',
      subtitle: owner < 0 ? 'FREIGHT PLATFORM · CAPTURABLE' : `FREIGHT PLATFORM · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'MAGLEV NETWORK · TRANSFER' : `CONTROLLED · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'tech_landmark',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'DOCK ACTIVE' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill',
      badges: ['MAGLEV TRANSFER'],
      howToUse: 'Hold the platform with armed ground units for 3s to claim freight.',
      benefit: 'Each freight delivery grants +65 Alloy and +180 VTX.',
      x: ws.x,
      y: groundY(sim, ws.x, ws.z, ws.y),
      z: ws.z,
      worldRadius: 5.5,
    };
  }

  if (kindStr === 'choke') {
    const chokes = sim.worldMechanics?.collapsibleChokes || [];
    const ch =
      chokes.find((item, idx) => item && (item.id === id || (typeof item.id !== 'number' && idx + 1 === id))) || null;
    if (!ch || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('choke', ch))) return null;
    const memCh = getRememberedChoke(sim, ch, localTeam, false);
    if (memCh.state === 'cleared') return null;
    const isTunnel = ch.kind === 'tunnel';
    const collapsed = memCh.state === 'collapsed';
    const curHp = collapsed ? (memCh.debrisHp ?? ch.debrisMaxHp ?? 350) : memCh.hp;
    const maxHp = collapsed ? (ch.debrisMaxHp ?? 350) : (ch.maxHp ?? 240);
    const ratio = maxHp > 0 ? Math.max(0, Math.min(1, curHp / maxHp)) : 1;
    const clearSecs = Math.round(ch.clearTime ?? 45);
    return {
      kind: 'choke',
      id: ch.id ?? id,
      title: isTunnel ? 'COLLAPSIBLE TUNNEL' : 'AVENUE GANTRY CHOKE',
      subtitle: collapsed
        ? isTunnel
          ? 'COLLAPSED TUNNEL RUBBLE · IMPASSABLE'
          : 'COLLAPSED BARRICADE · IMPASSABLE'
        : isTunnel
          ? 'COLLAPSIBLE CLIFF TUNNEL PORTAL'
          : 'DESTRUCTIBLE OVERPASS GANTRY',
      ringBadge: collapsed ? 'RUBBLE SEAL' : isTunnel ? 'COLLAPSIBLE PORTAL' : 'TACTICAL CHOKE',
      accentColor: collapsed ? '#ff4757' : '#ffaa33',
      emblemKey: 'bridge',
      barLabel: collapsed ? 'DEBRIS HP' : isTunnel ? 'PORTAL HP' : 'GANTRY HP',
      barRatio: ratio,
      barText: `${Math.round(curHp)}/${Math.round(maxHp)}`,
      barClass: 'hp-fill',
      badges: [isTunnel ? 'COLLAPSIBLE PORTAL' : 'CHOKEPOINT', `${clearSecs}s CLEAR`, collapsed ? 'BLOCKED' : 'OPEN'],
      howToUse: collapsed
        ? `Focus fire on the rubble heap or wait ${clearSecs}s for auto-clearance to reopen the corridor.`
        : isTunnel
          ? `Force-attack or destroy the tunnel portal brace to collapse it into a ${clearSecs}s rubble blockade.`
          : `Destroy the overhead gantry span to seal off the avenue with a ${clearSecs}s rubble barricade.`,
      benefit: `Lets defenders dynamically seal key highway or cliff-tunnel chokepoints for ${clearSecs}s during pushes.`,
      x: ch.x,
      y: groundY(sim, ch.x, ch.z, ch.y),
      z: ch.z,
      worldRadius: 5.0,
    };
  }

  if (kindStr === 'vignette') {
    const vignettes = Array.isArray(mapGeo.vignettes) ? mapGeo.vignettes : [];
    const sceneSites = Array.isArray(mapGeo.sceneSites) ? mapGeo.sceneSites : [];
    const idx = typeof id === 'number' && id >= 4000 ? id - 4000 : -1;
    const vg = vignettes.find((item) => item && item.id === id) || (idx >= 0 ? vignettes[idx] : undefined) || null;
    const directSite = sceneSites.find((s) => s && s.id === id) || null;
    if (!vg && !directSite) return null;

    const vx =
      directSite?.x ??
      (typeof vg?.x === 'number' ? vg.x : typeof vg?.cx === 'number' ? vg.cx : ((vg?.tx ?? 0) + 0.5) * TILE_SIZE);
    const vz =
      directSite?.z ??
      (typeof vg?.z === 'number' ? vg.z : typeof vg?.cz === 'number' ? vg.cz : ((vg?.tz ?? 0) + 0.5) * TILE_SIZE);

    let site = directSite;
    if (!site && sceneSites.length > 0) {
      let bestDist = 5.0;
      for (let i = 0; i < sceneSites.length; i++) {
        const cand = sceneSites[i];
        if (!cand) continue;
        const d = Math.hypot(cand.x - vx, cand.z - vz);
        const sameKit = vg?.kind && cand.kitId === vg.kind;
        const effectiveDist = sameKit ? d : d + 0.5;
        if (d <= 5.0 && effectiveDist < bestDist) {
          bestDist = effectiveDist;
          site = cand;
        }
      }
    }

    const kitId = site?.kitId || vg?.kind;
    const kitDef = kitId ? getSceneKitById(kitId) : undefined;

    let graphPlaceName: string | undefined;
    const graphPlaces = mapGeo.worldGraph?.places;
    if (Array.isArray(graphPlaces)) {
      if (site?.placeId != null) {
        graphPlaceName = graphPlaces.find((p) => p && p.id === site!.placeId)?.name;
      }
      if (!graphPlaceName) {
        const vtx = vx / TILE_SIZE;
        const vtz = vz / TILE_SIZE;
        let bestPlaceDist = 4.0;
        for (let i = 0; i < graphPlaces.length; i++) {
          const p = graphPlaces[i];
          if (!p || !p.name) continue;
          const d = Math.hypot(p.tx - vtx, p.tz - vtz);
          if (d <= bestPlaceDist) {
            bestPlaceDist = d;
            graphPlaceName = p.name;
          }
        }
      }
    }

    const canonicalName = String(
      site?.name || graphPlaceName || vg?.label || vg?.name || kitDef?.name || kitId || 'Sector Installation'
    ).trim();
    const kitLore = getSceneKitLore(kitId, site?.state, site?.zone);

    const simRecord = sim as unknown as { aiSiteLore?: Record<string, string> };
    const aiOverride = sanitizeCosmeticLore(
      site?.aiLore ??
        vg?.aiLore ??
        (site?.id ? (mapGeo.aiSiteLore?.[site.id] ?? simRecord.aiSiteLore?.[site.id]) : undefined) ??
        mapGeo.aiSiteLore?.[canonicalName] ??
        simRecord.aiSiteLore?.[canonicalName]
    );
    const loreText = aiOverride || kitLore.lore;

    const kitLabel = String(kitDef?.name || (kitId ? kitId.replace(/_/g, ' ') : 'SECTOR SITE')).toUpperCase();
    const zoneLabel = site?.zone ? site.zone.replace(/_/g, ' ').toUpperCase() : '';
    const stateLabel = site?.state ? site.state.toUpperCase() : 'ACTIVE';
    const subPrefix = vg?.description ? String(vg.description).toUpperCase() : kitLore.subtitle;

    const sceneRulesOn = sim.mutators?.sceneRules !== false;
    const coverFields = Array.isArray(mapGeo.coverFields) ? mapGeo.coverFields : [];
    const matchedCover =
      coverFields.find(
        (cf) =>
          cf && ((site?.id != null && cf.siteId === site.id) || Math.hypot(cf.x - vx, cf.z - vz) <= (cf.radius || 6.5))
      ) || null;
    // Only a generated field counts: a host kit whose field was dropped for fairness shows no cover
    const coverRadius = matchedCover?.radius ?? 0;
    const coverDamageMult = matchedCover?.damageMult ?? 1;
    const coverExplored =
      coverRadius > 0 && isExploredOrVisible(sim, localTeam, matchedCover?.x ?? vx, matchedCover?.z ?? vz);
    const hasVisibleCoverRule = sceneRulesOn && coverExplored && coverRadius > 0 && coverDamageMult < 1;
    const coverDrPct = hasVisibleCoverRule ? Math.round((1 - coverDamageMult) * 100) : 0;
    const coverBadge = hasVisibleCoverRule ? [`INFANTRY COVER (-${coverDrPct}% DMG)`] : [];
    const coverRuleLine = hasVisibleCoverRule
      ? ` Cover Field: Ground infantry within ${Math.round(coverRadius * 10) / 10}u take -${coverDrPct}% damage from every source except radiation, including splash, support powers and hazards; it does not stack with wall cover (the stronger applies) and gives vehicles and aircraft nothing.`
      : '';

    return {
      kind: 'vignette',
      id,
      title: canonicalName,
      cover: hasVisibleCoverRule ? (matchedCover ?? undefined) : undefined,
      subtitle: zoneLabel ? `${subPrefix} · ${zoneLabel}` : subPrefix,
      ringBadge: kitLore.ringBadge || 'SECTOR INSTALLATION · LANDMARK',
      accentColor: site?.state === 'abandoned' ? '#8c9ab0' : site?.state === 'ruined' ? '#ff8a33' : '#3ce8ff',
      emblemKey: 'tech_landmark',
      barLabel: 'SITE',
      barRatio: 1,
      barText: stateLabel,
      barClass: site?.state === 'abandoned' || site?.state === 'ruined' ? 'cargo-fill' : 'hp-fill',
      badges: [kitLabel, ...(zoneLabel ? [zoneLabel] : []), stateLabel, ...coverBadge],
      howToUse: hasVisibleCoverRule ? coverRuleLine.trim() : 'Local scenery with no capture or pickup.',
      benefit: loreText,
      x: vx,
      y: groundY(sim, vx, vz, vg?.y),
      z: vz,
      worldRadius: 5.5,
    };
  }

  return null;
}
