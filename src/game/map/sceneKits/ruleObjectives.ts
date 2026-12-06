/**
 * Objective-hosting SceneKit framing rules (#51).
 * Every existing map objective anchor (tech landmarks, garrisons, chokes, relays,
 * caches, vaults, relics, stealth parks, waystations, and bridges) receives one
 * passable framing kit around a clear 5u (>= 3 tiles) capture radius without
 * duplicating the anchor as a PROP_SPECS prop.
 *
 * Strictly independent of src/engine, src/ui, and src/ai, with zero transcendental maths.
 */

import { PASSABLE_CITY_PROP_TYPES } from '../../../assets/passablePropTypes.js';
import type { KitRule, SceneKit, ZoneId } from './types.js';

const PASSABLE_HAZARD_PROPS = PASSABLE_CITY_PROP_TYPES;

const HALF_PI = 1.5707963267948966;
const ALL_ZONES: ZoneId[] = [
  'energy_belt',
  'industrial_fringe',
  'scrap_wastes',
  'crystal_blight',
  'waterfront',
  'border',
  'market_fringe',
  'open_flats',
];

function makeObjectiveRuleKit(cfg: {
  id: string;
  name: string;
  rule: KitRule;
  tier: 'hero' | 'major' | 'minor';
  nucleusProp: string;
  satellites: SceneKit['satellites'];
  lightColor: string;
  emitterKind?: 'hologram' | 'steam' | 'flare' | 'mist' | 'vent';
  emitterColor?: string;
  sound?: string;
  footprint?: [number, number];
  landmarkProp?: string;
}): SceneKit {
  return {
    ...(cfg.landmarkProp
      ? { landmark: { propType: cfg.landmarkProp, dx: 0, dz: 0, surface: 'land' as const, blocksPath: true } }
      : {}),
    id: cfg.id,
    name: cfg.name,
    zones: ALL_ZONES,
    tier: cfg.tier,
    rule: cfg.rule,
    site: {
      want: [['flat', 1]],
      veto: ['spawnZone'],
      spacing: 12,
      footprint: cfg.footprint ?? [7, 7],
    },
    access: 'none',
    nucleus: {
      propType: cfg.nucleusProp,
      dx: 3,
      dz: 0,
      surface: 'land',
      blocksPath: false,
    },
    satellites: cfg.satellites,
    ground: { padRadius: 0, padBiome: 'none', markings: 'none', stain: 'none' },
    lights: [{ dx: 0, dz: 0, color: cfg.lightColor, radius: 10, intensity: 0.85, dynamic: true }],
    emitters: cfg.emitterKind
      ? [
          {
            dx: 0,
            dz: 0,
            kind: cfg.emitterKind,
            intensity: 0.8,
            ...(cfg.emitterColor ? { color: cfg.emitterColor } : {}),
          },
        ]
      : [],
    signs: [],
    ...(cfg.sound ? { sound: cfg.sound } : {}),
    states: ['intact'],
    blocking: 'none',
    maxCount: 16,
  };
}

export const RULE_OBJECTIVE_KITS: readonly SceneKit[] = [
  // Tech Landmarks (4)
  makeObjectiveRuleKit({
    id: 'rule_overwatch_spire',
    name: 'Overwatch Listening Post',
    rule: { host: 'techLandmark', type: 'overwatch_spire' },
    tier: 'hero',
    nucleusProp: 'hologramProjectorPad',
    satellites: [
      { propType: 'hologramProjectorPad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#3efffd',
    emitterKind: 'hologram',
    emitterColor: '#3efffd',
    sound: 'amb_radar_sweep',
  }),
  makeObjectiveRuleKit({
    id: 'rule_nano_gantry',
    name: 'Nano-Gantry Salvage Yard',
    rule: { host: 'techLandmark', type: 'nano_gantry' },
    tier: 'hero',
    nucleusProp: 'supplyHelipad',
    satellites: [
      { propType: 'steamVentGrate', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#66ffa8',
    emitterKind: 'steam',
    emitterColor: '#66ffa8',
    sound: 'amb_gantry_weld',
  }),
  makeObjectiveRuleKit({
    id: 'rule_skydrop_pad',
    name: 'Sky-Drop Helipad Depot',
    rule: { host: 'techLandmark', type: 'skydrop_pad' },
    tier: 'hero',
    nucleusProp: 'supplyHelipad',
    satellites: [
      { propType: 'supplyHelipad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ffca4d',
    emitterKind: 'hologram',
    emitterColor: '#ffca4d',
    sound: 'amb_helipad_beacon',
  }),
  makeObjectiveRuleKit({
    id: 'rule_geo_reactor',
    name: 'Geothermal Flare Station',
    rule: { host: 'techLandmark', type: 'geo_reactor' },
    tier: 'hero',
    nucleusProp: 'steamVentGrate',
    satellites: [
      { propType: 'tunnelRoofVentDeck', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'steamVentGrate', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ff7034',
    emitterKind: 'flare',
    emitterColor: '#ff7034',
    sound: 'amb_geo_flare',
  }),
  makeObjectiveRuleKit({
    id: 'rule_substation',
    name: 'Grid Power Substation',
    rule: { host: 'techLandmark', type: 'substation' },
    tier: 'major',
    nucleusProp: 'droneChargingPad',
    landmarkProp: 'substationYard',
    satellites: [
      { propType: 'cableSpool', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'chevronPostRow', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'droneChargingPad', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#44cdff',
    emitterKind: 'hologram',
    emitterColor: '#44cdff',
    sound: 'amb_substation_hum',
  }),
  makeObjectiveRuleKit({
    id: 'rule_watch_post',
    name: 'Frontier Watch Post',
    rule: { host: 'techLandmark', type: 'watch_post' },
    tier: 'major',
    nucleusProp: 'chevronPostRow',
    satellites: [
      { propType: 'crosswalkSignalArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'droneChargingPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'cableSpool', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#3efffd',
    emitterKind: 'hologram',
    emitterColor: '#3efffd',
    sound: 'amb_radar_sweep',
  }),

  // Garrisons (2)
  makeObjectiveRuleKit({
    id: 'rule_garrison_strongpoint',
    name: 'Strongpoint Toll Gatehouse',
    rule: { host: 'garrison', type: 'garrison_strongpoint' },
    tier: 'major',
    nucleusProp: 'tunnelPortalArch',
    satellites: [
      { propType: 'crosswalkSignalArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ff8f3a',
    emitterKind: 'hologram',
    emitterColor: '#ff8f3a',
    sound: 'amb_toll_gate',
  }),
  makeObjectiveRuleKit({
    id: 'rule_precinct_bunker',
    name: 'Precinct Border Checkpoint',
    rule: { host: 'garrison', type: 'precinct_bunker' },
    tier: 'major',
    nucleusProp: 'crosswalkSignalArch',
    satellites: [
      { propType: 'neonLanternArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#48ceff',
    emitterKind: 'hologram',
    emitterColor: '#48ceff',
    sound: 'amb_precinct_hum',
  }),
  makeObjectiveRuleKit({
    id: 'rule_fortified_ruin',
    name: 'Fortified Ruin Alcove',
    rule: { host: 'garrison', type: 'fortified_ruin' },
    tier: 'minor',
    nucleusProp: 'megastructureRib',
    satellites: [
      { propType: 'fallenDeckSlab', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#f5b93b',
    emitterKind: 'mist',
    emitterColor: '#f5b93b',
    sound: 'amb_ruin_creak',
  }),

  // Collapsible Chokes (2)
  makeObjectiveRuleKit({
    id: 'rule_collapsible_gantry',
    name: 'Overpass Gantry Choke',
    rule: { host: 'choke', type: 'collapsible_gantry' },
    tier: 'major',
    nucleusProp: 'highwayGantrySpan',
    satellites: [
      {
        propType: 'crosswalkSignalArch',
        dx: -3,
        dz: 0,
        dyaw: HALF_PI,
        surface: 'land',
        blocksPath: false,
        optional: true,
      },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ffc233',
    emitterKind: 'flare',
    emitterColor: '#ffc233',
  }),
  makeObjectiveRuleKit({
    id: 'rule_holo_arch',
    name: 'Megaplex Holo-Arch Choke',
    rule: { host: 'choke', type: 'holo_arch' },
    tier: 'major',
    nucleusProp: 'neonLanternArch',
    satellites: [
      { propType: 'hologramProjectorPad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'crosswalkSignalArch', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#3cfffc',
    emitterKind: 'hologram',
    emitterColor: '#3cfffc',
  }),

  // Salvage Relay, Cache, Vault, Relic
  makeObjectiveRuleKit({
    id: 'rule_salvage_relay',
    name: 'Scrapyard Salvage Relay',
    rule: { host: 'relay' },
    tier: 'major',
    nucleusProp: 'steamVentGrate',
    satellites: [
      { propType: 'supplyHelipad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ffc844',
    emitterKind: 'flare',
    emitterColor: '#ffc844',
    sound: 'amb_scrapyard_crane',
  }),
  makeObjectiveRuleKit({
    id: 'rule_cache',
    name: 'Supply Cache Depot',
    rule: { host: 'cache' },
    tier: 'minor',
    nucleusProp: 'supplyHelipad',
    satellites: [
      { propType: 'hologramProjectorPad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'steamVentGrate', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#a8ff4a',
    emitterKind: 'hologram',
    emitterColor: '#a8ff4a',
  }),
  makeObjectiveRuleKit({
    id: 'rule_vault',
    name: 'Sealed Vault Crate Yard',
    rule: { host: 'vault' },
    tier: 'major',
    nucleusProp: 'sectorEdgeBlastPortal',
    satellites: [
      { propType: 'supplyHelipad', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ff5268',
    emitterKind: 'hologram',
    emitterColor: '#ff5268',
  }),
  makeObjectiveRuleKit({
    id: 'rule_relic',
    name: 'Singularity Core Remnant',
    rule: { host: 'relic' },
    tier: 'hero',
    nucleusProp: 'hologramProjectorPad',
    satellites: [
      { propType: 'overgrownConservatoryArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'neonLanternArch', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: -3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#9b6bff',
    emitterKind: 'hologram',
    emitterColor: '#9b6bff',
    sound: 'amb_relic_hum',
  }),

  // Stealth Park, Waystation, Bridge
  makeObjectiveRuleKit({
    id: 'rule_stealth_park',
    name: 'Conservatory Canopy Glade',
    rule: { host: 'stealthPark' },
    tier: 'minor',
    nucleusProp: 'overgrownConservatoryArch',
    satellites: [
      { propType: 'overgrownConservatoryArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#44f5a8',
    emitterKind: 'mist',
    emitterColor: '#44f5a8',
    sound: 'amb_conservatory_hum',
  }),
  makeObjectiveRuleKit({
    id: 'rule_waystation',
    name: 'Monorail Transfer Platform',
    rule: { host: 'waystation' },
    tier: 'major',
    nucleusProp: 'crosswalkSignalArch',
    satellites: [
      { propType: 'neonLanternArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#48ceff',
    emitterKind: 'hologram',
    emitterColor: '#48ceff',
    sound: 'amb_monorail_hum',
  }),
  makeObjectiveRuleKit({
    id: 'rule_bridge',
    name: 'Bridgehead Control Crossing',
    rule: { host: 'bridge' },
    tier: 'major',
    nucleusProp: 'highwayGantrySpan',
    satellites: [
      { propType: 'crosswalkSignalArch', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'hologramProjectorPad', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#ffd166',
    emitterKind: 'hologram',
    emitterColor: '#ffd166',
  }),
  makeObjectiveRuleKit({
    id: 'rule_cryo_pump_station',
    name: 'Cryo Relief Pump House',
    rule: { host: 'hazardSource', hazard: 'cryo_leak' },
    tier: 'minor',
    nucleusProp: 'droneChargingPad',
    landmarkProp: 'pumpHouse',
    satellites: [
      { propType: 'steamVentGrate', dx: -3, dz: 0, surface: 'land', blocksPath: false, optional: true },
      { propType: 'chevronPostRow', dx: 0, dz: 3, surface: 'land', blocksPath: false, optional: true },
    ],
    lightColor: '#aaf4ff',
    emitterKind: 'steam',
    emitterColor: '#aaf4ff',
    sound: 'amb_cryo_pump',
  }),
];

function makeHazardGroundingKit(
  id: string,
  name: string,
  nucleusProp: string,
  fenceProp: string,
  needs: Array<'pipeline' | 'power'>,
  emitterKind: 'vent' | 'hologram' | 'mist',
  warningHue?: string
): SceneKit {
  return {
    id,
    name,
    tier: 'minor',
    zones: ALL_ZONES,
    access: 'none',
    needs,
    feeds: [],
    site: {
      want: [['flat', 1]],
      veto: ['spawnZone'],
      spacing: 8,
      footprint: [5, 5],
    },
    ground: { padRadius: 0, padBiome: 'none', markings: 'none', stain: 'none' },
    nucleus: {
      propType: nucleusProp,
      dx: 0,
      dz: 0,
      surface: 'land',
      blocksPath: !PASSABLE_HAZARD_PROPS.has(nucleusProp),
    },
    satellites: [
      {
        propType: fenceProp,
        dx: 3,
        dz: 0,
        surface: 'land',
        blocksPath: !PASSABLE_HAZARD_PROPS.has(fenceProp),
        optional: true,
      },
    ],
    lights: warningHue ? [{ dx: 0, dz: 0, color: warningHue, radius: 7.5, intensity: 0.7 }] : [],
    emitters: [{ dx: 0, dz: 0, kind: emitterKind, intensity: 0.82, ...(warningHue ? { color: warningHue } : {}) }],
    signs: [],
    states: ['intact'],
    blocking: 'none',
    maxCount: 0,
  };
}

export const HAZARD_GROUNDING_KITS: readonly SceneKit[] = [
  makeHazardGroundingKit(
    'hazard_geo_wellhead',
    'Geothermal Wellhead',
    'geothermalWellhead',
    'jerseyBarrierRun',
    ['pipeline'],
    'vent',
    '#ff9914'
  ),
  makeHazardGroundingKit(
    'hazard_cryo_rupture',
    'Ruptured Cryo Conduit',
    'pipelineJunctionValve',
    'checkpointBarricade',
    ['pipeline'],
    'mist',
    '#aaf4ff'
  ),
  makeHazardGroundingKit(
    'hazard_transformer_node',
    'Substation Feeder Node',
    'plasmaSubstation',
    'checkpointBarricade',
    ['power'],
    'hologram',
    '#b34dff'
  ),
  makeHazardGroundingKit(
    'hazard_stealth_edge',
    'Overgrown Bio-Park Glade',
    'overgrownConservatoryArch',
    'jerseyBarrierRun',
    [],
    'mist'
  ),
  makeHazardGroundingKit(
    'hazard_choke_perimeter',
    'Choke Warning Gate',
    'jerseyBarrierRun',
    'jerseyBarrierRun',
    [],
    'hologram'
  ),
  makeHazardGroundingKit(
    'hazard_acid_outfall',
    'Acid Outfall Weir',
    'outfallWeir',
    'concreteRetainingWall',
    [],
    'mist',
    '#66ff33'
  ),
];
