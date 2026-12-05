/**
 * Wave 6 Project NEON ATLAS City Infrastructure, Highway, Bridge/Tunnel,
 * Industrial, Waterfront & Eco-Cyber Prop Models for MALFUTURE: Neon Monolith.
 *
 * Exports:
 *   - buildWave6CityProps({ MeshBuilder, M, makePart, makeModel }) -> 36 prop models
 *   - WAVE6_CITY_PROP_STATS -> destructibility, footprint, explosive & passable stats
 *   - WAVE6_PASSABLE_PROP_TYPES -> Set of arch/grate/pad props units drive under or over
 *   - WAVE6_NON_SHADOW_PROPS -> Set of low/small/thin accessories excluded from shadow casting
 *   - WAVE6_COLORED_PROP_TYPES -> list of Wave 6 props supporting district color tinting
 *   - WAVE6_LIGHT_EMITTERS -> point light colors & radii for nearby neon illumination
 */

import type { MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import type { CityPropStat } from './cityPropsWave4.js';
import type { CityLightEmitter } from './cityPropsWave5.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from './models.js';

export interface Wave6CityPropStat extends CityPropStat {
  passable?: boolean;
}

export const WAVE6_PASSABLE_PROP_TYPES = new Set<string>([
  'highwayGantrySpan',
  'crosswalkSignalArch',
  'tunnelPortalArch',
  'tunnelRoofVentDeck',
  'sectorEdgeBlastPortal',
  'neonLanternArch',
  'supplyHelipad',
  'steamVentGrate',
  'hologramProjectorPad',
  'overgrownConservatoryArch',
]);

export const WAVE6_NON_SHADOW_PROPS = new Set<string>([
  'jerseyBarrierRun',
  'roadsideGuardrail',
  'steamVentGrate',
  'hologramProjectorPad',
  'floatingChannelBuoy',
  'vendingKioskRow',
  'checkpointBarricade',
  'supplyHelipad',
  'pipelineSegmentRun',
  'tunnelRoofVentDeck',
]);

export const WAVE6_CITY_PROP_STATS: Record<string, Wave6CityPropStat> = {
  // Highway & Transit (8)
  highwayGantrySpan: { hp: 210, radius: 1.85, footprint: 1, explosive: false, kind: 'urban', passable: true },
  highwayTollBooth: { hp: 140, radius: 1.35, footprint: 1, explosive: false, kind: 'urban' },
  jerseyBarrierRun: { hp: 120, radius: 0.95, footprint: 1, explosive: false, kind: 'urban' },
  highwaySoundWall: { hp: 195, radius: 1.35, footprint: 1, explosive: false, kind: 'urban' },
  cantileverSignMast: { hp: 130, radius: 1.15, footprint: 1, explosive: false, kind: 'urban' },
  roadsideGuardrail: { hp: 90, radius: 0.9, footprint: 1, explosive: false, kind: 'urban' },
  crosswalkSignalArch: { hp: 150, radius: 1.55, footprint: 1, explosive: false, kind: 'civic', passable: true },
  highwayLightPylon: { hp: 95, radius: 0.85, footprint: 1, explosive: false, kind: 'urban' },

  // Bridge & Tunnel (6)
  bridgeSuspensionPylon: { hp: 380, radius: 1.95, footprint: 1, explosive: false, kind: 'urban' },
  bridgeAbutmentWall: { hp: 320, radius: 1.7, footprint: 1, explosive: false, kind: 'urban' },
  bridgePierColumn: { hp: 340, radius: 1.4, footprint: 1, explosive: false, kind: 'urban' },
  tunnelPortalArch: { hp: 360, radius: 2.0, footprint: 1, explosive: false, kind: 'urban', passable: true },
  tunnelRoofVentDeck: { hp: 220, radius: 1.6, footprint: 1, explosive: false, kind: 'urban', passable: true },
  sectorEdgeBlastPortal: { hp: 420, radius: 2.2, footprint: 2, explosive: false, kind: 'urban', passable: true },

  // Industrial & Utility (6)
  utilityPowerPylon: { hp: 175, radius: 1.35, footprint: 1, explosive: false, kind: 'urban' },
  pipelineSegmentRun: { hp: 165, radius: 1.35, footprint: 1, explosive: false, kind: 'urban' },
  pipelineJunctionValve: { hp: 155, radius: 1.45, footprint: 1, explosive: true, kind: 'urban' },
  industrialFlareStack: { hp: 215, radius: 1.4, footprint: 1, explosive: false, kind: 'urban' },
  craneGantryRail: { hp: 260, radius: 1.85, footprint: 1, explosive: false, kind: 'urban' },
  storageTankCluster: { hp: 195, radius: 1.75, footprint: 1, explosive: true, kind: 'urban' },

  // Frontier Storytelling (6)
  convoyWreckTruck: { hp: 160, radius: 1.55, footprint: 1, explosive: false, kind: 'urban' },
  checkpointBarricade: { hp: 145, radius: 1.25, footprint: 1, explosive: false, kind: 'urban' },
  fuelCanopyBay: { hp: 170, radius: 1.7, footprint: 1, explosive: true, kind: 'urban' },
  vendingKioskRow: { hp: 110, radius: 1.2, footprint: 1, explosive: false, kind: 'civic' },
  concreteRetainingWall: { hp: 280, radius: 1.5, footprint: 1, explosive: false, kind: 'urban' },
  supplyHelipad: { hp: 240, radius: 1.8, footprint: 1, explosive: false, kind: 'civic', passable: true },

  // Waterfront & Coastal (5)
  harborQuayWall: { hp: 290, radius: 1.6, footprint: 1, explosive: false, kind: 'urban' },
  harborBeaconLighthouse: { hp: 270, radius: 1.55, footprint: 1, explosive: false, kind: 'civic' },
  mooredCargoBarge: { hp: 250, radius: 1.9, footprint: 1, explosive: false, kind: 'urban' },
  floatingChannelBuoy: { hp: 95, radius: 0.9, footprint: 1, explosive: false, kind: 'urban' },
  acidSluiceGate: { hp: 280, radius: 1.75, footprint: 1, explosive: false, kind: 'urban' },

  // Atmospheric & Eco-Cyber (5)
  neonLanternArch: { hp: 135, radius: 1.5, footprint: 1, explosive: false, kind: 'civic', passable: true },
  steamVentGrate: { hp: 140, radius: 1.15, footprint: 1, explosive: false, kind: 'urban', passable: true },
  hologramProjectorPad: { hp: 125, radius: 1.25, footprint: 1, explosive: false, kind: 'civic', passable: true },
  overgrownConservatoryArch: { hp: 155, radius: 1.65, footprint: 1, explosive: false, kind: 'nature', passable: true },
  cyberPineGrove: { hp: 120, radius: 1.4, footprint: 1, explosive: false, kind: 'nature' },
};

/**
 * All Wave 6 highway/bridge/street/utility/trees/clutter props are non-building props:
 * kept at 1.0x scale with no generic skyscraper cityGlowTex splat and no 4.7m building clearance.
 */
export const WAVE6_NON_BUILDING_PROP_TYPES = new Set<string>(Object.keys(WAVE6_CITY_PROP_STATS));

export const WAVE6_COLORED_PROP_TYPES: string[] = [
  'highwayGantrySpan',
  'highwayTollBooth',
  'highwaySoundWall',
  'cantileverSignMast',
  'crosswalkSignalArch',
  'highwayLightPylon',
  'bridgeSuspensionPylon',
  'tunnelPortalArch',
  'sectorEdgeBlastPortal',
  'craneGantryRail',
  'storageTankCluster',
  'fuelCanopyBay',
  'vendingKioskRow',
  'supplyHelipad',
  'harborBeaconLighthouse',
  'mooredCargoBarge',
  'acidSluiceGate',
  'neonLanternArch',
  'hologramProjectorPad',
  'overgrownConservatoryArch',
];

export const WAVE6_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  highwayGantrySpan: { r: 0.28, g: 0.92, b: 1.0, rad: 10.5, y: 2.6, intensity: 0.72 },
  highwayTollBooth: { r: 1.0, g: 0.72, b: 0.24, rad: 9.5, y: 1.8, intensity: 0.75 },
  cantileverSignMast: { r: 0.25, g: 0.9, b: 1.0, rad: 11.5, y: 2.8, intensity: 0.85 },
  crosswalkSignalArch: { r: 0.35, g: 1.0, b: 0.62, rad: 9.0, y: 2.4, intensity: 0.68 },
  highwayLightPylon: { r: 1.0, g: 0.8, b: 0.4, rad: 12.0, y: 3.1, intensity: 0.85 },
  bridgeSuspensionPylon: { r: 1.0, g: 0.34, b: 0.24, rad: 13.0, y: 4.5, intensity: 0.82 },
  tunnelPortalArch: { r: 1.0, g: 0.74, b: 0.26, rad: 11.0, y: 2.2, intensity: 0.78 },
  sectorEdgeBlastPortal: { r: 1.0, g: 0.36, b: 0.22, rad: 14.0, y: 3.6, intensity: 0.92 },
  pipelineJunctionValve: { r: 1.0, g: 0.42, b: 0.2, rad: 8.5, y: 1.6, intensity: 0.68 },
  industrialFlareStack: { r: 1.0, g: 0.48, b: 0.16, rad: 14.5, y: 4.4, intensity: 1.05 },
  fuelCanopyBay: { r: 1.0, g: 0.76, b: 0.28, rad: 11.0, y: 2.0, intensity: 0.84 },
  vendingKioskRow: { r: 0.32, g: 0.92, b: 1.0, rad: 9.0, y: 1.3, intensity: 0.78 },
  supplyHelipad: { r: 0.35, g: 0.98, b: 0.65, rad: 10.0, y: 0.8, intensity: 0.68 },
  harborBeaconLighthouse: { r: 0.38, g: 0.96, b: 1.0, rad: 15.0, y: 4.2, intensity: 1.05 },
  floatingChannelBuoy: { r: 0.32, g: 1.0, b: 0.58, rad: 8.5, y: 1.7, intensity: 0.75 },
  acidSluiceGate: { r: 0.42, g: 1.0, b: 0.52, rad: 10.5, y: 2.3, intensity: 0.72 },
  neonLanternArch: { r: 1.0, g: 0.56, b: 0.22, rad: 11.0, y: 2.3, intensity: 0.9 },
  hologramProjectorPad: { r: 0.25, g: 0.94, b: 1.0, rad: 10.5, y: 1.6, intensity: 0.88 },
  overgrownConservatoryArch: { r: 0.45, g: 1.0, b: 0.68, rad: 9.5, y: 2.2, intensity: 0.68 },
};

export function buildWave6CityProps({ MeshBuilder, M, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const addPlinth = (mb: MeshBuilderType, w: number, d: number, h = 0.16, mat: MaterialDef = M.concrete): number => {
    mb.addBox(0, h * 0.5, 0, w, h, d, mat);
    return h;
  };

  // ============================================================================
  // 1. HIGHWAY & TRANSIT (8)
  // ============================================================================

  // 1. highwayGantrySpan: Wide overhead steel highway truss arch with neon lane signboards (passable)
  const highwayGantrySpan = new MeshBuilder();
  for (const sx of [-1.72, 1.72]) {
    highwayGantrySpan.addBox(sx, 0.14, 0, 0.42, 0.28, 0.56, M.concrete);
    highwayGantrySpan.addBox(sx, 1.48, 0, 0.24, 2.48, 0.24, M.steel);
    highwayGantrySpan.addBox(sx, 2.55, 0, 0.3, 0.24, 0.36, M.cityTrim);
  }
  highwayGantrySpan.addBox(0, 2.52, -0.18, 3.72, 0.2, 0.14, M.cityTrim);
  highwayGantrySpan.addBox(0, 2.52, 0.18, 3.72, 0.2, 0.14, M.cityTrim);
  highwayGantrySpan.addBox(0, 2.72, 0, 3.68, 0.14, 0.44, M.steel);
  // Overhead directional neon signage panels
  for (const bx of [-0.88, 0.88]) {
    highwayGantrySpan.addBeveledBox(bx, 2.54, 0.28, 1.32, 0.62, 0.1, 0.03, M.cityHullMatte);
    highwayGantrySpan.addBox(bx, 2.56, 0.34, 1.12, 0.4, 0.04, M.cityNeonA);
    highwayGantrySpan.addBox(bx, 2.32, -0.28, 1.1, 0.16, 0.06, M.cityNeonB);
  }
  highwayGantrySpan.addBox(0, 2.9, 0, 0.24, 0.14, 0.24, M.amberGlow);

  // 2. highwayTollBooth: Compact toll plaza kiosk with angled canopy, gate arm & indicator lamp
  const highwayTollBooth = new MeshBuilder();
  const yTB = addPlinth(highwayTollBooth, 2.2, 1.85, 0.16, M.concrete);
  highwayTollBooth.addBeveledBox(-0.42, yTB + 0.58, 0, 0.92, 1.16, 1.18, 0.05, M.cityHull);
  highwayTollBooth.addBox(-0.42, yTB + 0.72, 0.6, 0.68, 0.36, 0.05, M.cyanGlow);
  highwayTollBooth.addBox(0.06, yTB + 0.72, 0, 0.05, 0.36, 0.76, M.cyanGlow);
  highwayTollBooth.addBeveledBox(0.18, yTB + 1.32, 0, 2.15, 0.14, 1.48, 0.04, M.cityTrim);
  highwayTollBooth.addBox(0.18, yTB + 1.4, 0.7, 1.95, 0.06, 0.06, M.cityNeonB);
  // Barrier gate pedestal & striped boom arm
  highwayTollBooth.addBox(0.65, yTB + 0.32, 0.35, 0.34, 0.64, 0.34, M.gunmetal);
  highwayTollBooth.addBox(0.65, yTB + 0.68, 0.35, 0.16, 0.12, 0.16, M.amberGlow);
  highwayTollBooth.addBox(0.65, yTB + 0.54, -0.38, 0.08, 0.1, 1.32, M.redNeon);

  // 3. jerseyBarrierRun: Low concrete/steel segmented highway median barriers with hazard reflectors
  const jerseyBarrierRun = new MeshBuilder();
  for (const bx of [-0.72, 0.72]) {
    jerseyBarrierRun.addBeveledBox(bx, 0.14, 0, 1.28, 0.28, 0.56, 0.04, M.concrete);
    jerseyBarrierRun.addBeveledBox(bx, 0.42, 0, 1.22, 0.34, 0.34, 0.05, M.pad);
    jerseyBarrierRun.addBox(bx, 0.54, 0.18, 0.36, 0.08, 0.04, M.amberGlow);
    jerseyBarrierRun.addBox(bx, 0.54, -0.18, 0.36, 0.08, 0.04, M.amberGlow);
  }
  jerseyBarrierRun.addBox(0, 0.32, 0, 0.18, 0.46, 0.28, M.steel);

  // 4. highwaySoundWall: Brutalist angled acoustic barrier wall with steel H-columns & trim
  const highwaySoundWall = new MeshBuilder();
  const ySW = addPlinth(highwaySoundWall, 2.6, 0.85, 0.16, M.concrete);
  for (const px of [-1.1, 0, 1.1]) {
    highwaySoundWall.addBox(px, ySW + 0.92, 0, 0.22, 1.84, 0.38, M.steel);
  }
  highwaySoundWall.addBeveledBox(-0.55, ySW + 0.82, 0, 0.98, 1.54, 0.24, 0.03, M.cityHullMatte);
  highwaySoundWall.addBeveledBox(0.55, ySW + 0.82, 0, 0.98, 1.54, 0.24, 0.03, M.cityHullMatte);
  highwaySoundWall.addBox(0, ySW + 1.66, 0.08, 2.45, 0.24, 0.26, { ...M.cityTrim, rot: [0.32, 0, 0] });
  highwaySoundWall.addBox(0, ySW + 1.25, 0.15, 2.1, 0.06, 0.04, M.cityNeonA);

  // 5. cantileverSignMast: Tall highway steel mast with cantilevered glowing directional billboard
  const cantileverSignMast = new MeshBuilder();
  cantileverSignMast.addBeveledBox(-0.95, 0.14, 0, 0.72, 0.28, 0.72, 0.04, M.concrete);
  cantileverSignMast.addCylinder(-0.95, 1.65, 0, 0.14, 0.2, 2.9, 8, M.steel);
  cantileverSignMast.addBox(-0.08, 2.86, 0, 1.85, 0.18, 0.2, M.cityTrim);
  cantileverSignMast.addBeveledBox(0.18, 2.48, 0.16, 1.58, 0.84, 0.14, 0.03, M.cityHull);
  cantileverSignMast.addBox(0.18, 2.48, 0.24, 1.38, 0.62, 0.04, M.cityNeonA);
  cantileverSignMast.addBox(0.18, 2.48, -0.08, 1.38, 0.62, 0.04, M.cityNeonB);

  // 6. roadsideGuardrail: Low W-beam steel highway guardrail with posts & amber delineators
  const roadsideGuardrail = new MeshBuilder();
  for (const px of [-1.05, -0.35, 0.35, 1.05]) {
    roadsideGuardrail.addBox(px, 0.24, 0, 0.1, 0.48, 0.1, M.steel);
    roadsideGuardrail.addBox(px, 0.5, 0, 0.12, 0.08, 0.12, M.amberGlow);
  }
  roadsideGuardrail.addBeveledBox(0, 0.36, 0.08, 2.48, 0.18, 0.08, 0.02, M.chalk);
  roadsideGuardrail.addBox(0, 0.36, -0.06, 2.38, 0.12, 0.06, M.gunmetal);

  // 7. crosswalkSignalArch: Urban transit crosswalk portal with suspended signal pods (passable)
  const crosswalkSignalArch = new MeshBuilder();
  for (const sx of [-1.55, 1.55]) {
    crosswalkSignalArch.addBox(sx, 0.12, 0, 0.34, 0.24, 0.42, M.concrete);
    crosswalkSignalArch.addCylinder(sx, 1.32, 0, 0.1, 0.13, 2.25, 8, M.cityTrim);
  }
  crosswalkSignalArch.addBeveledBox(0, 2.48, 0, 3.35, 0.18, 0.32, 0.04, M.cityHull);
  crosswalkSignalArch.addBox(0, 2.6, 0, 3.1, 0.06, 0.08, M.cityNeonA);
  for (const lx of [-0.72, 0.72]) {
    crosswalkSignalArch.addBox(lx, 2.24, 0, 0.36, 0.28, 0.22, M.gunmetal);
    crosswalkSignalArch.addBox(lx, 2.24, 0.12, 0.22, 0.14, 0.04, M.greenGlow);
    crosswalkSignalArch.addBox(lx, 2.24, -0.12, 0.22, 0.14, 0.04, M.amberGlow);
  }

  // 8. highwayLightPylon: Tall twin-arm cobra highway luminaire pole
  const highwayLightPylon = new MeshBuilder();
  highwayLightPylon.addPrism(0, 0.14, 0, 6, 0.28, 0.36, 0.28, M.concrete);
  highwayLightPylon.addCylinder(0, 1.78, 0, 0.09, 0.16, 3.05, 8, M.steel);
  for (const sx of [-1, 1]) {
    highwayLightPylon.addBox(sx * 0.42, 3.22, 0, 0.88, 0.1, 0.12, { ...M.cityTrim, rot: [0, 0, sx * 0.18] });
    highwayLightPylon.addBeveledBox(sx * 0.82, 3.26, 0, 0.44, 0.12, 0.24, 0.03, M.cityHull);
    highwayLightPylon.addBox(sx * 0.82, 3.18, 0, 0.32, 0.05, 0.16, M.amberGlow);
  }
  highwayLightPylon.addBox(0, 3.44, 0, 0.16, 0.14, 0.16, { ...M.cityNeonA, blinkMode: 2 });

  // ============================================================================
  // 2. BRIDGE & TUNNEL (6)
  // ============================================================================

  // 9. bridgeSuspensionPylon: Soaring cyber-suspension H-pylon with cross-struts & aviation beacons
  const bridgeSuspensionPylon = new MeshBuilder();
  const yBP = addPlinth(bridgeSuspensionPylon, 2.8, 1.6, 0.24, M.concrete);
  for (const sx of [-0.95, 0.95]) {
    bridgeSuspensionPylon.addBeveledBox(sx, yBP + 2.2, 0, 0.48, 4.4, 0.62, 0.06, M.cityHull);
    bridgeSuspensionPylon.addBox(sx, yBP + 4.48, 0, 0.56, 0.22, 0.72, M.cityTrim);
    bridgeSuspensionPylon.addBox(sx, yBP + 4.72, 0, 0.18, 0.26, 0.18, { ...M.redNeon, blinkMode: 1 });
    bridgeSuspensionPylon.addBox(sx, yBP + 2.4, 0.33, 0.12, 3.6, 0.05, M.cityNeonA);
  }
  bridgeSuspensionPylon.addBox(0, yBP + 2.25, 0, 1.56, 0.34, 0.42, M.steel);
  bridgeSuspensionPylon.addBox(0, yBP + 3.92, 0, 1.56, 0.38, 0.46, M.cityTrim);
  bridgeSuspensionPylon.addBox(0, yBP + 3.92, 0.25, 1.24, 0.14, 0.05, M.cityNeonB);

  // 10. bridgeAbutmentWall: Heavy battered reinforced concrete bridge embankment wingwall
  const bridgeAbutmentWall = new MeshBuilder();
  bridgeAbutmentWall.addBeveledBox(0, 0.45, 0, 2.8, 0.9, 1.5, 0.06, M.concrete);
  bridgeAbutmentWall.addBeveledBox(0, 1.18, -0.18, 2.5, 0.68, 1.02, 0.06, M.pad);
  for (const bx of [-0.95, 0, 0.95]) {
    bridgeAbutmentWall.addBox(bx, 0.78, 0.66, 0.26, 1.32, 0.32, { ...M.gunmetal, rot: [-0.22, 0, 0] });
  }
  bridgeAbutmentWall.addBox(0, 1.54, 0.18, 2.38, 0.12, 0.26, M.steel);
  bridgeAbutmentWall.addBox(0, 1.38, 0.34, 1.8, 0.08, 0.05, M.amberGlow);

  // 11. bridgePierColumn: Flared octagonal concrete bridge pier column with steel saddle cap
  const bridgePierColumn = new MeshBuilder();
  bridgePierColumn.addPrism(0, 0.22, 0, 8, 0.82, 0.98, 0.44, M.concrete);
  bridgePierColumn.addPrism(0, 1.38, 0, 8, 0.56, 0.74, 1.9, M.pad);
  bridgePierColumn.addBeveledBox(0, 2.52, 0, 2.35, 0.44, 0.92, 0.06, M.gunmetal);
  bridgePierColumn.addBox(-0.76, 2.82, 0, 0.42, 0.2, 0.68, M.steel);
  bridgePierColumn.addBox(0.76, 2.82, 0, 0.42, 0.2, 0.68, M.steel);
  bridgePierColumn.addBox(0, 2.52, 0.48, 1.65, 0.1, 0.05, M.amberGlow);

  // 12. tunnelPortalArch: Wide armored concrete highway tunnel portal arch (passable)
  const tunnelPortalArch = new MeshBuilder();
  for (const sx of [-1.72, 1.72]) {
    tunnelPortalArch.addBeveledBox(sx, 1.15, 0, 0.68, 2.3, 1.48, 0.07, M.concrete);
    tunnelPortalArch.addBox(sx, 1.1, 0.76, 0.34, 1.75, 0.06, M.steel);
    tunnelPortalArch.addBox(sx - Math.sign(sx) * 0.36, 1.05, 0.62, 0.06, 0.65, 0.14, M.amberGlow);
  }
  tunnelPortalArch.addBeveledBox(0, 2.46, 0, 4.18, 0.58, 1.54, 0.08, M.cityHullMatte);
  tunnelPortalArch.addBox(0, 2.8, 0, 3.85, 0.16, 1.32, M.cityTrim);
  tunnelPortalArch.addBox(0, 2.48, 0.79, 2.85, 0.18, 0.05, M.cityNeonB);
  tunnelPortalArch.addBox(0, 2.14, 0, 2.7, 0.06, 1.15, M.amberGlow);

  // 13. tunnelRoofVentDeck: Ground-flush industrial exhaust louver deck with recessed turbines (passable)
  const tunnelRoofVentDeck = new MeshBuilder();
  tunnelRoofVentDeck.addBeveledBox(0, 0.07, 0, 2.85, 0.14, 2.45, 0.03, M.concrete);
  tunnelRoofVentDeck.addBox(0, 0.14, 0, 2.45, 0.04, 2.05, M.steel);
  for (const gx of [-0.75, 0, 0.75]) {
    tunnelRoofVentDeck.addBox(gx, 0.16, 0, 0.55, 0.04, 1.75, M.recess);
    for (let s = -0.68; s <= 0.69; s += 0.34) {
      tunnelRoofVentDeck.addBox(gx, 0.18, s, 0.5, 0.03, 0.09, M.gunmetal);
    }
  }
  tunnelRoofVentDeck.addBox(-1.18, 0.17, 0.88, 0.14, 0.06, 0.14, M.amberGlow);
  tunnelRoofVentDeck.addBox(1.18, 0.17, -0.88, 0.14, 0.06, 0.14, M.amberGlow);

  // 14. sectorEdgeBlastPortal: Monumental fortified perimeter blast gatehouse (2x2 footprint)
  const sectorEdgeBlastPortal = new MeshBuilder();
  const yBP2 = addPlinth(sectorEdgeBlastPortal, 3.7, 2.5, 0.24, M.concrete);
  for (const sx of [-1.35, 1.35]) {
    sectorEdgeBlastPortal.addBeveledBox(sx, yBP2 + 1.45, 0, 0.92, 2.9, 1.82, 0.08, M.cityHull);
    sectorEdgeBlastPortal.addBox(sx, yBP2 + 1.35, 0.94, 0.58, 2.1, 0.14, M.gunmetal);
    sectorEdgeBlastPortal.addBox(sx, yBP2 + 2.45, 0.94, 0.54, 0.18, 0.08, M.redNeon);
  }
  sectorEdgeBlastPortal.addBeveledBox(0, yBP2 + 2.68, 0, 3.55, 0.68, 1.45, 0.08, M.cityTrim);
  sectorEdgeBlastPortal.addBox(0, yBP2 + 1.25, 0, 1.85, 2.25, 0.42, M.steel);
  sectorEdgeBlastPortal.addBox(0, yBP2 + 2.7, 0.75, 2.2, 0.2, 0.06, M.cityNeonA);
  sectorEdgeBlastPortal.addCylinder(-1.35, yBP2 + 3.2, 0, 0.08, 0.12, 0.65, 6, { ...M.amberGlow, blinkMode: 1 });
  sectorEdgeBlastPortal.addCylinder(1.35, yBP2 + 3.2, 0, 0.08, 0.12, 0.65, 6, { ...M.amberGlow, blinkMode: 1 });

  // ============================================================================
  // 3. INDUSTRIAL & UTILITY (6)
  // ============================================================================

  // 15. utilityPowerPylon: Tall steel lattice-style transmission pylon with cyan ceramic insulators
  const utilityPowerPylon = new MeshBuilder();
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.52, 0.52]) {
      utilityPowerPylon.addBox(sx, 0.12, sz, 0.34, 0.24, 0.34, M.concrete);
      utilityPowerPylon.addPipe(
        [
          [sx, 0.24, sz],
          [sx * 0.32, 3.65, sz * 0.32],
        ],
        0.075,
        5,
        M.steel
      );
    }
  }
  for (const [cy, cw] of [
    [1.2, 0.84],
    [2.3, 0.6],
    [3.4, 0.42],
  ]) {
    utilityPowerPylon.addBox(0, cy, 0, cw, 0.1, cw, M.gunmetal);
  }
  for (const [armY, armW] of [
    [2.65, 2.35],
    [3.35, 1.75],
  ]) {
    utilityPowerPylon.addBox(0, armY, 0, armW, 0.12, 0.18, M.steel);
    for (const side of [-1, 1]) {
      utilityPowerPylon.addCylinder(side * (armW * 0.46), armY - 0.18, 0, 0.08, 0.08, 0.28, 6, {
        ...M.cyanGlow,
        blinkMode: 2,
      });
    }
  }
  utilityPowerPylon.addCylinder(0, 3.88, 0, 0.04, 0.08, 0.55, 6, { ...M.amberGlow, blinkMode: 2 });

  // 16. pipelineSegmentRun: Twin heavy industrial fluid pipelines on steel saddle cradles
  const pipelineSegmentRun = new MeshBuilder();
  for (const sx of [-0.95, 0, 0.95]) {
    pipelineSegmentRun.addBox(sx, 0.12, 0, 0.28, 0.24, 1.38, M.concrete);
    pipelineSegmentRun.addBox(sx, 0.44, 0, 0.16, 0.48, 1.24, M.steel);
  }
  for (const pz of [-0.36, 0.36]) {
    pipelineSegmentRun.addCylinder(0, 0.68, pz, 0.22, 0.22, 2.75, 8, { axis: 'x', ...M.gunmetal });
    pipelineSegmentRun.addBox(0, 0.91, pz, 2.6, 0.04, 0.07, { ...M.cyanGlow, blinkMode: 5 });
    for (const fx of [-0.75, 0.75]) {
      pipelineSegmentRun.addCylinder(fx, 0.68, pz, 0.28, 0.28, 0.1, 8, { axis: 'x', ...M.copper });
    }
  }
  pipelineSegmentRun.addBox(0, 0.92, 0, 0.68, 0.08, 0.92, M.rust);

  // 17. pipelineJunctionValve (explosive): Pressurized manifold hub with red valve wheels & drums
  const pipelineJunctionValve = new MeshBuilder();
  const yJV = addPlinth(pipelineJunctionValve, 2.45, 2.25, 0.18, M.concrete);
  pipelineJunctionValve.addCylinder(-0.36, yJV + 0.62, 0, 0.46, 0.52, 1.24, 8, M.gunmetal);
  pipelineJunctionValve.addCylinder(-0.36, yJV + 1.32, 0, 0.28, 0.46, 0.24, 8, M.copper);
  pipelineJunctionValve.addCylinder(0.55, yJV + 0.46, -0.45, 0.28, 0.28, 0.92, 8, M.rust);
  pipelineJunctionValve.addCylinder(0.55, yJV + 0.46, 0.45, 0.28, 0.28, 0.92, 8, M.rust);
  pipelineJunctionValve.addPipe(
    [
      [-0.36, yJV + 0.85, 0],
      [0.55, yJV + 0.92, -0.45],
    ],
    0.09,
    6,
    M.steel
  );
  pipelineJunctionValve.addPipe(
    [
      [-0.36, yJV + 0.85, 0],
      [0.55, yJV + 0.92, 0.45],
    ],
    0.09,
    6,
    M.steel
  );
  pipelineJunctionValve.addCylinder(-0.36, yJV + 1.56, 0, 0.24, 0.24, 0.08, 8, { ...M.redNeon, blinkMode: 4 });
  pipelineJunctionValve.addBox(0.55, yJV + 1.04, 0, 0.18, 0.18, 0.18, { ...M.amberGlow, blinkMode: 4 });

  // 18. industrialFlareStack: Tapered refinery flare stack with collar platforms & roaring flame crown
  const industrialFlareStack = new MeshBuilder();
  const yFS = addPlinth(industrialFlareStack, 2.1, 2.1, 0.2, M.concrete);
  industrialFlareStack.addBeveledBox(0, yFS + 0.36, 0, 1.35, 0.72, 1.35, 0.06, M.gunmetal);
  industrialFlareStack.addCylinder(0, yFS + 2.25, 0, 0.18, 0.34, 3.25, 8, M.steel);
  for (const ry of [1.45, 2.55, 3.55]) {
    industrialFlareStack.addPrism(0, yFS + ry, 0, 8, 0.36, 0.36, 0.1, M.rust);
  }
  industrialFlareStack.addCylinder(0, yFS + 3.98, 0, 0.26, 0.18, 0.32, 8, M.copper);
  industrialFlareStack.addCone(0, yFS + 4.46, 0, 0.28, 0.72, 6, M.amberGlow);
  industrialFlareStack.addCone(0, yFS + 4.55, 0, 0.16, 0.56, 5, M.redNeon);

  // 19. craneGantryRail: Tall industrial rail-mounted gantry crane straddling a container pad
  const craneGantryRail = new MeshBuilder();
  const yCG = addPlinth(craneGantryRail, 3.0, 2.5, 0.16, M.concrete);
  for (const sx of [-1.15, 1.15]) {
    craneGantryRail.addBox(sx, yCG + 0.08, 0, 0.28, 0.16, 2.25, M.steel);
    for (const sz of [-0.78, 0.78]) {
      craneGantryRail.addBox(sx, yCG + 1.55, sz, 0.22, 2.85, 0.22, M.cityTrim);
    }
    craneGantryRail.addBox(sx, yCG + 2.95, 0, 0.28, 0.24, 1.92, M.cityHull);
  }
  craneGantryRail.addBeveledBox(0, yCG + 3.16, 0, 2.95, 0.3, 0.72, 0.05, M.cityHull);
  craneGantryRail.addBox(0.22, yCG + 2.94, 0, 0.68, 0.32, 0.62, M.amberGlow);
  craneGantryRail.addBox(0.22, yCG + 1.85, 0, 0.92, 0.42, 0.54, M.copper);
  craneGantryRail.addCylinder(0.22, yCG + 2.42, 0, 0.04, 0.04, 0.9, 5, M.steel);

  // 20. storageTankCluster (explosive): Triad of pressurized cylindrical chem-fuel storage tanks
  const storageTankCluster = new MeshBuilder();
  const yST = addPlinth(storageTankCluster, 2.85, 2.45, 0.18, M.concrete);
  const tankCoords: Array<[number, number, number]> = [
    [-0.72, -0.46, 1.38],
    [0.72, -0.46, 1.38],
    [0, 0.56, 1.62],
  ];
  for (const [tx, tz, th] of tankCoords) {
    storageTankCluster.addCylinder(tx, yST + th * 0.5, tz, 0.48, 0.5, th, 10, M.cityHull);
    storageTankCluster.addCylinder(tx, yST + th + 0.1, tz, 0.28, 0.48, 0.2, 10, M.cityTrim);
    storageTankCluster.addCylinder(tx, yST + th * 0.62, tz, 0.51, 0.51, 0.14, 10, M.redNeon);
  }
  storageTankCluster.addPipe(
    [
      [-0.72, yST + 1.15, -0.46],
      [0, yST + 1.15, 0.56],
      [0.72, yST + 1.15, -0.46],
    ],
    0.08,
    6,
    M.steel
  );
  storageTankCluster.addBox(0, yST + 1.85, 0.56, 0.2, 0.18, 0.2, M.amberGlow);

  // ============================================================================
  // 4. FRONTIER STORYTELLING (6)
  // ============================================================================

  // 21. convoyWreckTruck: Abandoned rusted armored convoy truck cab & cargo bed angled on road
  const convoyWreckTruck = new MeshBuilder();
  convoyWreckTruck.addBeveledBox(0, 0.14, 0, 1.6, 0.24, 2.75, 0.05, M.asphalt);
  convoyWreckTruck.addBeveledBox(0.05, 0.52, -0.32, 1.12, 0.62, 1.52, 0.05, { ...M.rust, rot: [0.06, 0.08, -0.09] });
  convoyWreckTruck.addBeveledBox(-0.04, 0.62, 0.74, 1.04, 0.72, 0.78, 0.06, { ...M.gunmetal, rot: [0.04, 0.12, 0.08] });
  convoyWreckTruck.addBox(-0.04, 0.68, 1.14, 0.82, 0.28, 0.05, { ...M.recess, rot: [0.04, 0.12, 0.08] });
  for (const sx of [-0.56, 0.56]) {
    for (const sz of [-0.82, -0.18, 0.72]) {
      convoyWreckTruck.addCylinder(sx, 0.24, sz, 0.22, 0.22, 0.16, 8, { axis: 'x', ...M.recess });
    }
  }
  convoyWreckTruck.addBox(0.28, 1.02, 0.72, 0.16, 0.12, 0.16, M.amberGlow);

  // 22. checkpointBarricade: Frontier concrete Jersey blocks, sandbag berm & folding gate pole
  const checkpointBarricade = new MeshBuilder();
  for (const bx of [-0.78, 0.78]) {
    checkpointBarricade.addBeveledBox(bx, 0.24, 0, 0.92, 0.48, 0.52, 0.05, M.concrete);
    checkpointBarricade.addBox(bx, 0.42, 0.28, 0.56, 0.12, 0.04, M.amberGlow);
  }
  checkpointBarricade.addBox(-0.98, 0.68, 0, 0.22, 0.92, 0.22, M.gunmetal);
  checkpointBarricade.addBox(0, 0.74, 0.08, 1.95, 0.09, 0.09, { ...M.redNeon, rot: [0, 0, 0.18] });
  checkpointBarricade.addBox(0.98, 0.72, 0, 0.14, 1.08, 0.14, M.steel);
  checkpointBarricade.addBox(0.98, 1.3, 0, 0.2, 0.18, 0.2, M.cyanGlow);

  // 23. fuelCanopyBay (explosive): Roadside cyber fuel station canopy with twin pumps & neon fascia
  const fuelCanopyBay = new MeshBuilder();
  const yFC = addPlinth(fuelCanopyBay, 2.75, 2.15, 0.16, M.concrete);
  for (const px of [-0.72, 0.72]) {
    fuelCanopyBay.addBeveledBox(px, yFC + 0.46, 0, 0.42, 0.92, 0.56, 0.04, M.cityTrim);
    fuelCanopyBay.addBox(px, yFC + 0.56, 0.3, 0.28, 0.24, 0.04, M.amberGlow);
    fuelCanopyBay.addBox(px, yFC + 1.15, 0, 0.16, 1.4, 0.16, M.steel);
  }
  fuelCanopyBay.addBeveledBox(0, yFC + 1.88, 0, 2.68, 0.32, 1.85, 0.05, M.cityHull);
  fuelCanopyBay.addBox(0, yFC + 1.88, 0.94, 2.42, 0.14, 0.05, M.cityNeonA);
  fuelCanopyBay.addBox(0, yFC + 1.88, -0.94, 2.42, 0.14, 0.05, M.cityNeonB);
  fuelCanopyBay.addCylinder(0, yFC + 0.36, -0.58, 0.24, 0.24, 0.72, 8, M.redNeon);

  // 24. vendingKioskRow: Trio of glowing street cyber-vending machines under compact awning
  const vendingKioskRow = new MeshBuilder();
  const yVK = addPlinth(vendingKioskRow, 2.35, 1.15, 0.12, M.concrete);
  const kioskMats = [M.cityNeonA, M.cityNeonB, M.greenGlow];
  for (let i = 0; i < 3; i++) {
    const vx = -0.68 + i * 0.68;
    vendingKioskRow.addBeveledBox(vx, yVK + 0.56, -0.06, 0.56, 1.12, 0.64, 0.04, M.cityHull);
    vendingKioskRow.addBox(vx, yVK + 0.64, 0.28, 0.42, 0.62, 0.04, kioskMats[i]);
    vendingKioskRow.addBox(vx, yVK + 0.22, 0.28, 0.38, 0.16, 0.06, M.recess);
  }
  vendingKioskRow.addBox(0, yVK + 1.24, 0.14, 2.25, 0.1, 0.88, { ...M.cityTrim, rot: [0.18, 0, 0] });

  // 25. concreteRetainingWall: Stepped heavy concrete terrace wall with angled buttress ribs
  const concreteRetainingWall = new MeshBuilder();
  concreteRetainingWall.addBeveledBox(0, 0.42, -0.18, 2.75, 0.84, 1.15, 0.05, M.concrete);
  concreteRetainingWall.addBeveledBox(0, 1.08, -0.34, 2.65, 0.56, 0.74, 0.05, M.pad);
  for (const rx of [-1.05, -0.35, 0.35, 1.05]) {
    concreteRetainingWall.addBox(rx, 0.62, 0.38, 0.22, 1.18, 0.36, { ...M.concrete, rot: [-0.25, 0, 0] });
  }
  concreteRetainingWall.addBox(0, 1.42, -0.34, 2.68, 0.12, 0.82, M.steel);

  // 26. supplyHelipad: Ground-flush octagonal supply landing pad with glowing H-markers (passable)
  const supplyHelipad = new MeshBuilder();
  supplyHelipad.addPrism(0, 0.06, 0, 8, 1.45, 1.58, 0.12, M.concrete);
  supplyHelipad.addPrism(0, 0.13, 0, 8, 1.24, 1.24, 0.03, M.asphalt);
  // Crisp glowing "H" landing glyph flush on deck
  supplyHelipad.addBox(-0.34, 0.155, 0, 0.14, 0.02, 0.96, M.cityNeonB);
  supplyHelipad.addBox(0.34, 0.155, 0, 0.14, 0.02, 0.96, M.cityNeonB);
  supplyHelipad.addBox(0, 0.155, 0, 0.64, 0.02, 0.14, M.cityNeonB);
  for (const [lx, lz] of [
    [-1.08, -1.08],
    [1.08, -1.08],
    [-1.08, 1.08],
    [1.08, 1.08],
  ]) {
    supplyHelipad.addBox(lx, 0.16, lz, 0.14, 0.06, 0.14, M.greenGlow);
  }

  // ============================================================================
  // 5. WATERFRONT & COASTAL (5)
  // ============================================================================

  // 27. harborQuayWall: Heavy dockside concrete seawall with mooring bollards & rubber fenders
  const harborQuayWall = new MeshBuilder();
  harborQuayWall.addBeveledBox(0, 0.56, 0, 2.85, 1.12, 1.55, 0.06, M.concrete);
  harborQuayWall.addBox(0, 1.16, 0, 2.85, 0.1, 1.62, M.pad);
  for (const bx of [-0.92, 0, 0.92]) {
    harborQuayWall.addBox(bx, 0.58, 0.8, 0.24, 0.84, 0.14, M.recess);
    harborQuayWall.addCylinder(bx, 1.32, 0.42, 0.12, 0.14, 0.28, 8, M.steel);
    harborQuayWall.addCylinder(bx, 1.48, 0.42, 0.16, 0.16, 0.06, 8, M.amberGlow);
  }

  // 28. harborBeaconLighthouse: Tapered coastal cyber-lighthouse with glowing lantern gallery
  const harborBeaconLighthouse = new MeshBuilder();
  harborBeaconLighthouse.addPrism(0, 0.22, 0, 8, 1.18, 1.38, 0.44, M.concrete);
  harborBeaconLighthouse.addPrism(0, 1.85, 0, 8, 0.52, 0.96, 2.85, M.cityHull);
  harborBeaconLighthouse.addPrism(0, 2.25, 0, 8, 0.72, 0.82, 0.28, M.redNeon);
  harborBeaconLighthouse.addPrism(0, 3.36, 0, 8, 0.74, 0.74, 0.16, M.cityTrim);
  harborBeaconLighthouse.addCylinder(0, 3.74, 0, 0.46, 0.48, 0.62, 8, M.cyanGlow);
  harborBeaconLighthouse.addCone(0, 4.28, 0, 0.64, 0.48, 8, M.cityTrim);
  harborBeaconLighthouse.addCylinder(0, 4.7, 0, 0.04, 0.08, 0.44, 6, { ...M.amberGlow, blinkMode: 1 });

  // 29. mooredCargoBarge: Flat-bottomed armored harbor barge hull with shipping containers & crane
  const mooredCargoBarge = new MeshBuilder();
  mooredCargoBarge.addBeveledBox(0, 0.28, 0, 1.95, 0.56, 3.35, 0.08, M.gunmetal);
  mooredCargoBarge.addBox(0, 0.6, 0, 1.72, 0.08, 2.95, M.steel);
  mooredCargoBarge.addBeveledBox(-0.34, 0.92, -0.35, 0.72, 0.56, 1.42, 0.03, M.cityHull);
  mooredCargoBarge.addBeveledBox(0.38, 0.92, -0.35, 0.68, 0.56, 1.42, 0.03, M.copper);
  mooredCargoBarge.addBeveledBox(0, 1.44, -0.35, 0.84, 0.48, 1.25, 0.03, M.cityTrim);
  // Stern wheelhouse & mast beacon
  mooredCargoBarge.addBeveledBox(0, 1.02, 1.05, 1.18, 0.76, 0.74, 0.04, M.cityHull);
  mooredCargoBarge.addBox(0, 1.12, 0.67, 0.92, 0.22, 0.05, M.cyanGlow);
  mooredCargoBarge.addBox(0, 1.54, 1.05, 0.14, 0.14, 0.14, M.amberGlow);

  // 30. floatingChannelBuoy: Anchored hexagonal float ring with lattice cage & flashing nav beacon
  const floatingChannelBuoy = new MeshBuilder();
  floatingChannelBuoy.addPrism(0, 0.14, 0, 6, 0.72, 0.84, 0.28, M.rust);
  floatingChannelBuoy.addPrism(0, 0.34, 0, 6, 0.54, 0.68, 0.16, M.amberGlow);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    floatingChannelBuoy.addPipe(
      [
        [Math.cos(a) * 0.42, 0.4, Math.sin(a) * 0.42],
        [Math.cos(a) * 0.14, 1.48, Math.sin(a) * 0.14],
      ],
      0.045,
      5,
      M.steel
    );
  }
  floatingChannelBuoy.addCylinder(0, 1.58, 0, 0.2, 0.24, 0.22, 6, M.gunmetal);
  floatingChannelBuoy.addCylinder(0, 1.8, 0, 0.14, 0.16, 0.24, 6, M.greenGlow);

  // 31. acidSluiceGate: Heavy canal flood/acid-sluice gate frame with vertical screw actuators
  const acidSluiceGate = new MeshBuilder();
  for (const sx of [-1.25, 1.25]) {
    acidSluiceGate.addBeveledBox(sx, 1.18, 0, 0.56, 2.36, 1.12, 0.06, M.concrete);
    acidSluiceGate.addCylinder(sx * 0.56, 1.95, 0, 0.07, 0.07, 1.85, 6, M.steel);
  }
  acidSluiceGate.addBeveledBox(0, 0.86, 0, 1.95, 1.42, 0.28, 0.04, M.gunmetal);
  acidSluiceGate.addBox(0, 1.18, 0.16, 1.65, 0.16, 0.05, M.greenGlow);
  acidSluiceGate.addBeveledBox(0, 2.48, 0, 2.95, 0.34, 0.88, 0.05, M.cityTrim);
  acidSluiceGate.addBox(0, 2.74, 0, 0.22, 0.18, 0.22, M.amberGlow);

  // ============================================================================
  // 6. ATMOSPHERIC & ECO-CYBER (5)
  // ============================================================================

  // 32. neonLanternArch: Cyber-torii neo-district gateway arch with hanging warm lanterns (passable)
  const neonLanternArch = new MeshBuilder();
  for (const sx of [-1.52, 1.52]) {
    neonLanternArch.addCylinder(sx, 0.16, 0, 0.24, 0.28, 0.32, 8, M.basalt);
    neonLanternArch.addCylinder(sx, 1.48, 0, 0.14, 0.18, 2.38, 8, M.redNeon);
  }
  neonLanternArch.addBeveledBox(0, 2.35, 0, 3.28, 0.18, 0.28, 0.03, M.cityTrim);
  neonLanternArch.addBeveledBox(0, 2.74, 0, 3.82, 0.24, 0.36, 0.05, M.cityHull);
  neonLanternArch.addBox(0, 2.88, 0, 3.92, 0.1, 0.42, M.cityNeonA);
  for (const lx of [-0.88, 0, 0.88]) {
    neonLanternArch.addCylinder(lx, 2.08, 0, 0.13, 0.13, 0.3, 6, M.amberGlow);
  }

  // 33. steamVentGrate: Ground-flush industrial street steam exhaust grille (passable)
  const steamVentGrate = new MeshBuilder();
  steamVentGrate.addBeveledBox(0, 0.05, 0, 1.72, 0.1, 1.72, 0.02, M.concrete);
  steamVentGrate.addBox(0, 0.11, 0, 1.38, 0.04, 1.38, M.recess);
  for (let i = -2; i <= 2; i++) {
    steamVentGrate.addBox(0, 0.13, i * 0.24, 1.28, 0.03, 0.09, M.steel);
  }
  steamVentGrate.addBox(-0.62, 0.13, 0.62, 0.12, 0.04, 0.12, M.cyanSoft);
  steamVentGrate.addBox(0.62, 0.13, -0.62, 0.12, 0.04, 0.12, M.cyanSoft);

  // 34. hologramProjectorPad: Flush circular projector disc + corner emitters + floating holo prism (passable)
  const hologramProjectorPad = new MeshBuilder();
  hologramProjectorPad.addPrism(0, 0.05, 0, 8, 1.15, 1.28, 0.1, M.cityTrim);
  hologramProjectorPad.addCylinder(0, 0.11, 0, 0.72, 0.78, 0.03, 12, M.cityNeonA);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    hologramProjectorPad.addBox(Math.cos(a) * 0.92, 0.14, Math.sin(a) * 0.92, 0.22, 0.12, 0.22, M.gunmetal);
  }
  // Translucent-style floating diamond shard high enough or compact enough not to obstruct
  hologramProjectorPad.addPrism(0, 0.62, 0, 4, 0.0, 0.28, 0.42, M.cyanGlow);
  hologramProjectorPad.addPrism(0, 0.34, 0, 4, 0.28, 0.0, 0.26, M.cyanSoft);

  // 35. overgrownConservatoryArch: Steel pergola archway draped in mossy foliage & grow lights (passable)
  const overgrownConservatoryArch = new MeshBuilder();
  for (const sx of [-1.58, 1.58]) {
    overgrownConservatoryArch.addBox(sx, 0.18, 0, 0.46, 0.36, 1.12, M.concrete);
    overgrownConservatoryArch.addBox(sx, 1.32, -0.35, 0.16, 2.05, 0.16, M.cityTrim);
    overgrownConservatoryArch.addBox(sx, 1.32, 0.35, 0.16, 2.05, 0.16, M.cityTrim);
  }
  overgrownConservatoryArch.addBeveledBox(0, 2.42, 0, 3.55, 0.2, 1.05, 0.05, M.cityHull);
  overgrownConservatoryArch.addBox(0, 2.28, 0, 2.95, 0.05, 0.36, M.greenGlow);
  for (const [fx, fy, fz, fr] of [
    [-1.18, 2.64, 0.24, 0.42],
    [-0.35, 2.68, -0.22, 0.48],
    [0.52, 2.66, 0.2, 0.44],
    [1.22, 2.62, -0.18, 0.38],
  ]) {
    overgrownConservatoryArch.addPrism(fx, fy, fz, 5, fr * 0.4, fr, fr * 0.85, { ...M.foliageSun, capBottom: false });
  }

  // 36. cyberPineGrove: Trio of faceted origami cyber-pine trees on mossy basalt mound + sensor nodes
  const cyberPineGrove = new MeshBuilder();
  cyberPineGrove.addPrism(0, 0.12, 0, 7, 1.12, 1.32, 0.24, M.mossDark);
  cyberPineGrove.addPrism(0.14, 0.26, -0.1, 6, 0.72, 0.94, 0.14, M.mossMid);
  const pines: Array<[number, number, number, MaterialDef]> = [
    [0, 0, 1.18, M.foliageMid],
    [-0.62, 0.46, 0.92, M.foliageDeep],
    [0.58, 0.38, 0.98, M.foliageOlive],
  ];
  for (const [px, pz, sc, leafMat] of pines) {
    cyberPineGrove.addCylinder(px, 0.65 * sc, pz, 0.08 * sc, 0.12 * sc, 0.95 * sc, 6, M.bark);
    cyberPineGrove.addCone(px, 1.25 * sc, pz, 0.56 * sc, 0.88 * sc, 5, leafMat);
    cyberPineGrove.addCone(px, 1.72 * sc, pz, 0.42 * sc, 0.78 * sc, 5, M.foliageSun);
    cyberPineGrove.addCone(px, 2.15 * sc, pz, 0.26 * sc, 0.62 * sc, 5, M.foliageSun);
  }
  cyberPineGrove.addBox(-0.42, 0.3, -0.52, 0.14, 0.24, 0.14, M.cyanSoft);

  return {
    highwayGantrySpan: wrap('highwayGantrySpan', highwayGantrySpan),
    highwayTollBooth: wrap('highwayTollBooth', highwayTollBooth),
    jerseyBarrierRun: wrap('jerseyBarrierRun', jerseyBarrierRun),
    highwaySoundWall: wrap('highwaySoundWall', highwaySoundWall),
    cantileverSignMast: wrap('cantileverSignMast', cantileverSignMast),
    roadsideGuardrail: wrap('roadsideGuardrail', roadsideGuardrail),
    crosswalkSignalArch: wrap('crosswalkSignalArch', crosswalkSignalArch),
    highwayLightPylon: wrap('highwayLightPylon', highwayLightPylon),
    bridgeSuspensionPylon: wrap('bridgeSuspensionPylon', bridgeSuspensionPylon),
    bridgeAbutmentWall: wrap('bridgeAbutmentWall', bridgeAbutmentWall),
    bridgePierColumn: wrap('bridgePierColumn', bridgePierColumn),
    tunnelPortalArch: wrap('tunnelPortalArch', tunnelPortalArch),
    tunnelRoofVentDeck: wrap('tunnelRoofVentDeck', tunnelRoofVentDeck),
    sectorEdgeBlastPortal: wrap('sectorEdgeBlastPortal', sectorEdgeBlastPortal),
    utilityPowerPylon: wrap('utilityPowerPylon', utilityPowerPylon),
    pipelineSegmentRun: wrap('pipelineSegmentRun', pipelineSegmentRun),
    pipelineJunctionValve: wrap('pipelineJunctionValve', pipelineJunctionValve),
    industrialFlareStack: wrap('industrialFlareStack', industrialFlareStack),
    craneGantryRail: wrap('craneGantryRail', craneGantryRail),
    storageTankCluster: wrap('storageTankCluster', storageTankCluster),
    convoyWreckTruck: wrap('convoyWreckTruck', convoyWreckTruck),
    checkpointBarricade: wrap('checkpointBarricade', checkpointBarricade),
    fuelCanopyBay: wrap('fuelCanopyBay', fuelCanopyBay),
    vendingKioskRow: wrap('vendingKioskRow', vendingKioskRow),
    concreteRetainingWall: wrap('concreteRetainingWall', concreteRetainingWall),
    supplyHelipad: wrap('supplyHelipad', supplyHelipad),
    harborQuayWall: wrap('harborQuayWall', harborQuayWall),
    harborBeaconLighthouse: wrap('harborBeaconLighthouse', harborBeaconLighthouse),
    mooredCargoBarge: wrap('mooredCargoBarge', mooredCargoBarge),
    floatingChannelBuoy: wrap('floatingChannelBuoy', floatingChannelBuoy),
    acidSluiceGate: wrap('acidSluiceGate', acidSluiceGate),
    neonLanternArch: wrap('neonLanternArch', neonLanternArch),
    steamVentGrate: wrap('steamVentGrate', steamVentGrate),
    hologramProjectorPad: wrap('hologramProjectorPad', hologramProjectorPad),
    overgrownConservatoryArch: wrap('overgrownConservatoryArch', overgrownConservatoryArch),
    cyberPineGrove: wrap('cyberPineGrove', cyberPineGrove),
  };
}
