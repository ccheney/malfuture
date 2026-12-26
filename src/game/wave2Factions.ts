/**
 * Wave 2 Factions, Buildings, Units, Branching Doctrines & Global Directives for MALFUTURE.
 * Defines:
 *   - New factions: `aurelia` (Aurelia Directorate) & `rustborn` (Rustborn Nomads)
 *   - 5 Wave 2 buildings: `geotap`, `sleeper`, `relay_pylon`, `aegis_dome`, `wonder`
 *   - 3 Wave 2 units: `towrig`, `skimmer`, `leviathan`
 *   - 10 branching mid-match doctrines (2 contrasting choices for all 5 factions)
 *   - 3 tactical directives / edicts: `martial_overdrive`, `silent_grid`, `scorched_earth`
 */

import factionData from './data/factions.json';
import unitData from './data/units.json';
import buildingData from './data/buildings.json';
import { readRoster } from './data/balance.js';
import { hexToRgb } from '../assets/palette.js';
import type { BuildingDef, FactionDef, FactionId, UnitDef } from './types.js';

export const WAVE2_FACTION_ORDER: FactionId[] = ['aurelia', 'rustborn'];

export const WAVE2_FACTION_PALETTES = {
  aurelia: {
    name: 'Aurelia Directorate',
    primaryHex: '#dce8f5',
    secondaryHex: '#f2c144',
    accentHex: '#1a2d4a',
    glowHex: '#38e8ff',
    primary: hexToRgb('#dce8f5'),
    secondary: hexToRgb('#f2c144'),
    accent: hexToRgb('#1a2d4a'),
    glow: hexToRgb('#38e8ff'),
  },
  rustborn: {
    name: 'Rustborn Nomads',
    primaryHex: '#d96326',
    secondaryHex: '#f2a92c',
    accentHex: '#3a241b',
    glowHex: '#ff8533',
    primary: hexToRgb('#d96326'),
    secondary: hexToRgb('#f2a92c'),
    accent: hexToRgb('#3a241b'),
    glow: hexToRgb('#ff8533'),
  },
};

export const WAVE2_FACTIONS: Record<'aurelia' | 'rustborn', FactionDef> = {
  aurelia: factionData.definitions.aurelia,
  rustborn: factionData.definitions.rustborn,
};

// Preserve the original expansion-only exports for callers that use the unadjusted footprints and sight.
// The effective roster, including the adjusted Wave 2 values, lives in the JSON tables loaded by config.
export const WAVE2_BUILDING_ORDER = ['geotap', 'sleeper', 'relay_pylon', 'aegis_dome', 'wonder'];
export const WAVE2_BUILDINGS = readRoster<BuildingDef>(
  {
    geotap: { ...buildingData.geotap, w: 2, h: 2, sight: 9 },
    sleeper: { ...buildingData.sleeper, sight: 11 },
    relay_pylon: { ...buildingData.relay_pylon, sight: 12 },
    aegis_dome: { ...buildingData.aegis_dome, w: 2, h: 2, sight: 12 },
    wonder: { ...buildingData.wonder, w: 3, h: 3, sight: 16 },
  },
  factionData.definitions
);
export const WAVE2_UNIT_ORDER = ['towrig', 'skimmer', 'leviathan'];
export const LEVIATHAN_AURA_RADIUS = unitData.leviathan.commandAuraRadius;
export const WAVE2_UNITS = readRoster<UnitDef>(
  {
    towrig: { ...unitData.towrig, sight: 10 },
    skimmer: { ...unitData.skimmer, sight: 12 },
    leviathan: { ...unitData.leviathan, sight: 14 },
  },
  factionData.definitions
);
