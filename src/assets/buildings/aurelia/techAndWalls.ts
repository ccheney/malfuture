/**
 * Aurelia Directorate (`aurelia`) Tech, Monument & Wall Fortification structures (7 buildings):
 *   - `radar` (3x2): LEO Compliance Array
 *   - `tech` (4x3): Executive R&D Nexus
 *   - `relay_pylon` (1x1): Executive Grid Pylon
 *   - `wonder` (5x5, S1-S3): Sovereign Spire
 *   - `wall` (1x1, T1-T3): Aegis Perimeter Barrier
 *   - `wallgate` (1x1, T1-T3): Sovereign Access Gate
 *   - `wallturret` (1x1, T1-T3): Rail-Bastion Node
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/aurelia/06_economy_storage.png`
 *   - `docs/art-references/buildings/aurelia/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/aurelia/08_walls_and_defenses.png`
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addHoloRingAssembly,
  addRibbedArch,
  addWallConnectors,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addAureliaArmillaryRing,
  addAureliaButtress,
  addAureliaCoreOrb,
  addAureliaHardlightHalo,
  addAureliaHexPad,
  addAureliaPad,
  addAureliaSteps,
  type AureliaPalette,
} from './palette.js';

function buildRadar(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 2, P);

  // Stepped octagonal pearl-white & gold orbital telemetry pedestal (07_orbital_tech_wonder.png #2)
  body.addPrism(0, y0 + 0.36, 0, 8, 1.58, 1.82, 0.72, P.pearl);
  body.addPrism(0, y0 + 0.86, 0, 8, 1.18, 1.48, 0.42, P.pearlBright);
  body.addPrism(0, y0 + 1.12, 0, 8, 1.24, 1.24, 0.12, P.factionGold);
  // Front glowing executive entry portal & stepped ramp
  body.addBeveledBox(0, y0 + 0.46, 1.48, 0.96, 0.72, 0.42, 0.04, P.factionPanel);
  body.addBox(0, y0 + 0.48, 1.7, 0.48, 0.46, 0.06, P.solarisGlow);
  addAureliaSteps(body, -1.35, y0, 1.18, 0.78, 0.65, 0.48, 3, 'z', 1, P);
  addAureliaSteps(body, 1.35, y0, 1.18, 0.78, 0.65, 0.48, 3, 'z', 1, P);
  // Twin flanking auxiliary dish receivers on outer apron wings
  for (const sx of [-2.22, 2.22]) {
    body.addCylinder(sx, y0 + 0.45, -0.35, 0.14, 0.22, 0.88, 8, P.navy);
    body.addPrism(sx, y0 + 1.05, -0.25, 8, 0.48, 0.14, 0.2, { ...P.pearlBright, rot: [0.58, sx * -0.25, 0] });
    body.addCylinder(sx, y0 + 1.1, -0.22, 0.08, 0.08, 0.22, 6, { ...P.factionGold, rot: [0.58, sx * -0.25, 0] });
  }

  // azimuthBase: rotating golden turntable pedestal & forked gimbal yoke
  const azimuthBase = new MeshBuilder();
  azimuthBase.addPrism(0, 0.22, 0, 8, 0.86, 0.98, 0.44, P.navy);
  azimuthBase.addCylinder(0, 0.48, 0, 0.92, 0.92, 0.12, 10, P.factionGold);
  for (const sx of [-0.62, 0.62]) {
    azimuthBase.addBeveledBox(sx, 0.95, 0, 0.22, 0.96, 0.42, 0.04, P.pearlBright);
    azimuthBase.addBox(sx, 1.25, 0, 0.28, 0.22, 0.48, P.factionGold);
  }

  // dish: dramatic concentric golden gyroscopic telemetry rings tilted toward LEO (parent: azimuthBase)
  const dish = new MeshBuilder();
  addAureliaArmillaryRing(dish, 1.38, 14, 0.16, 0.56, 0, P);
  addAureliaArmillaryRing(dish, 0.96, 12, 0.12, 0.56, 0.35, P);
  addHoloRingAssembly(dish, 1.24, 12, 0.07, 0.08, P.solarisGlow, 0);
  // Central telemetry spike needle
  dish.addCylinder(0, 0.18, 0.22, 0.04, 0.12, 1.65, 6, { ...P.pearlBright, rot: [0.56, 0, 0] });

  // uplinkCore: pulsing cyan orbital uplink sphere suspended inside the gimbal (parent: azimuthBase)
  const uplinkCore = new MeshBuilder();
  addAureliaCoreOrb(uplinkCore, 0, 0, 0, 0.42, P, P.solarisGlow);

  return makeNativeModel(
    'radar',
    {
      body: makePart(body),
      azimuthBase: makePart(azimuthBase, [0, y0 + 1.18, 0]),
      dish: makePart(dish, [0, 1.48, 0], 'azimuthBase'),
      uplinkCore: makePart(uplinkCore, [0, 1.48, 0], 'azimuthBase'),
    },
    { w: 3, h: 2, faction: 'aurelia' }
  );
}

function buildTech(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 3, P);

  // Symmetrical cross-wing aerospace R&D campus (07_orbital_tech_wonder.png #3)
  // East-West grand curved lab wing
  body.addBeveledBox(0, y0 + 0.72, 0, 6.85, 1.32, 2.05, 0.14, P.pearlBright);
  body.addBox(0, y0 + 1.4, 0, 6.55, 0.1, 1.72, P.factionGold);
  addWindowBank(body, 0, y0 + 0.82, 1.04, 5.45, 0.32, 0.08, 8, P.navy, P.solarisGlow, 'x');
  addWindowBank(body, 0, y0 + 0.82, -1.04, 5.45, 0.32, 0.08, 8, P.navy, P.solarisGlow, 'x');
  // North-South vaulted main research hall wing
  body.addBeveledBox(0, y0 + 0.86, 0, 2.35, 1.58, 5.15, 0.16, P.pearl);
  addRibbedArch(body, 0, y0 + 0.15, 1.95, 2.55, 1.85, 0.24, P.factionGold, P.solarisGlow);
  addRibbedArch(body, 0, y0 + 0.15, -1.95, 2.55, 1.85, 0.24, P.factionGold, P.solarisGlow);
  body.addBeveledBox(0, y0 + 0.56, 2.55, 1.65, 0.96, 0.28, 0.06, P.factionPanel);
  // Central octagonal resonance atrium pedestal supporting the armillary rings
  body.addPrism(0, y0 + 1.95, 0, 8, 1.32, 1.62, 0.82, P.navy);
  body.addPrism(0, y0 + 2.42, 0, 8, 1.38, 1.38, 0.16, P.factionGold);
  body.addCylinder(0, y0 + 2.52, 0, 0.92, 0.98, 0.14, 10, P.solarisGlow);
  // 4 corner cleanroom telemetry pods & roof antennae
  for (const sx of [-2.85, 2.85]) {
    for (const sz of [-1.85, 1.85]) {
      body.addBeveledBox(sx, y0 + 0.48, sz, 1.15, 0.88, 0.92, 0.06, P.silverPearl);
      body.addBox(sx, y0 + 0.94, sz, 1.18, 0.08, 0.96, P.factionGold);
    }
  }

  // ring: outer golden executive armillary ring hovering over the central atrium
  const ring = new MeshBuilder();
  addAureliaArmillaryRing(ring, 1.48, 14, 0.16, 0.48, 0.25, P);
  addAureliaArmillaryRing(ring, 1.48, 14, 0.14, -0.48, -0.25, P);

  // innerRing: counter-rotating inner golden & cyan gyroscope ring
  const innerRing = new MeshBuilder();
  addAureliaArmillaryRing(innerRing, 1.04, 12, 0.12, 0.82, -0.35, P);
  addHoloRingAssembly(innerRing, 0.92, 10, 0.08, 0.1, P.solarisGlow, 0);

  // researchCore: radiant hovering Solaris cyan holo-sphere pulsing rapidly during research
  const researchCore = new MeshBuilder();
  addAureliaCoreOrb(researchCore, 0, 0, 0, 0.56, P, P.solarisGlow);

  return makeNativeModel(
    'tech',
    {
      body: makePart(body),
      ring: makePart(ring, [0, y0 + 3.65, 0]),
      innerRing: makePart(innerRing, [0, y0 + 3.65, 0]),
      researchCore: makePart(researchCore, [0, y0 + 3.65, 0]),
    },
    { w: 4, h: 3, faction: 'aurelia' }
  );
}

function buildRelayPylon(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 1, 1, P);

  // Sleek tapered pearl-white column clasped by 4 vertical gold buttress ribs (06_economy_storage.png #7)
  body.addPrism(0, y0 + 0.26, 0, 8, 0.62, 0.78, 0.52, P.navy);
  body.addPrism(0, y0 + 1.48, 0, 8, 0.34, 0.56, 2.05, P.pearlBright);
  body.addCylinder(0, y0 + 1.25, 0, 0.52, 0.54, 0.16, 8, P.factionGold);
  body.addCylinder(0, y0 + 2.38, 0, 0.44, 0.48, 0.18, 8, P.factionGold);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(body, Math.cos(a) * 0.42, y0, Math.sin(a) * 0.42, a, 2.25, 0.34, 0.18, P, false);
  }

  // tetherCore: glowing cyan vertical energy core rotating gently inside the ribs
  const tetherCore = new MeshBuilder();
  tetherCore.addPrism(0, 0, 0, 6, 0.24, 0.24, 1.45, P.solarisGlow);

  // ring: floating upper golden telemetry collar ring
  const ring = new MeshBuilder();
  addHoloRingAssembly(ring, 0.64, 10, 0.1, 0.12, P.factionGold, 0);

  // emitterTip: blazing Solaris cyan apex beacon sphere + orbital needle
  const emitterTip = new MeshBuilder();
  addAureliaCoreOrb(emitterTip, 0, 0, 0, 0.34, P, P.solarisGlow);
  emitterTip.addCylinder(0, 0.45, 0, 0.03, 0.08, 0.68, 6, P.pearlBright);

  return makeNativeModel(
    'relay_pylon',
    {
      body: makePart(body),
      tetherCore: makePart(tetherCore, [0, y0 + 1.48, 0]),
      ring: makePart(ring, [0, y0 + 2.72, 0]),
      emitterTip: makePart(emitterTip, [0, y0 + 3.18, 0]),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

function buildWonder(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 5, 5, P);

  // Stage 1 Base: Grand Sovereign Spire octagonal cathedral plinth with pointed gold arches, 4 stairs & 3 hex satellite pads (07_orbital_tech_wonder.png #5)
  body.addPrism(0, y0 + 0.55, 0, 8, 3.25, 3.75, 1.1, P.pearl);
  body.addPrism(0, y0 + 1.22, 0, 8, 2.95, 3.18, 0.28, P.factionGold);
  body.addPrism(0, y0 + 2.15, 0, 8, 2.35, 2.82, 1.65, P.pearlBright);
  // 4 grand staircases on cardinal faces
  addAureliaSteps(body, 0, y0, 3.72, 2.05, 1.45, 1.1, 5, 'z', 1, P);
  addAureliaSteps(body, 0, y0, -3.72, 2.05, 1.45, 1.1, 5, 'z', -1, P);
  addAureliaSteps(body, 3.72, y0, 0, 2.05, 1.45, 1.1, 5, 'x', 1, P);
  addAureliaSteps(body, -3.72, y0, 0, 2.05, 1.45, 1.1, 5, 'x', -1, P);
  // 4 elevated corner hex executive satellite emitter pads
  for (const [hx, hz] of [
    [-3.75, 3.75],
    [3.75, 3.75],
    [-3.75, -3.75],
    [3.75, -3.75],
  ] as const) {
    addAureliaHexPad(body, hx, y0, hz, 0.92, 0.46, P, true);
  }
  // 8 soaring lower golden gothic-aerospace lancet arch ribs around the plinth
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addAureliaButtress(body, Math.cos(a) * 2.55, y0 + 0.95, Math.sin(a) * 2.55, a, 2.45, 0.72, 0.42, P, true);
  }

  // onlyTier1: Stage 1 inaugural foundation cap & golden dome seal
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addPrism(0, y0 + 3.25, 0, 8, 1.48, 2.25, 0.62, P.factionPanel);
  onlyTier1.addPrism(0, y0 + 3.68, 0, 8, 0.92, 1.35, 0.35, P.factionGold);

  // tier2: Stage 2 rising fluted Sovereign Spire tower with tall cyan lancet windows & 4 outer spire needles
  const tier2 = new MeshBuilder();
  tier2.addPrism(0, y0 + 4.45, 0, 8, 1.55, 2.15, 3.15, P.pearlBright);
  tier2.addPrism(0, y0 + 6.18, 0, 8, 1.32, 1.58, 0.42, P.factionGold);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    tier2.addBox(ca * 1.72, y0 + 4.55, sa * 1.72, 0.24, 2.65, 0.42, {
      ...P.solarisGlow,
      rot: [0, -a, 0],
    });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ox = Math.cos(a) * 2.55;
    const oz = Math.sin(a) * 2.55;
    tier2.addPrism(ox, y0 + 3.95, oz, 6, 0.12, 0.48, 3.25, P.pearl);
    tier2.addPrism(ox, y0 + 5.75, oz, 6, 0.04, 0.22, 1.05, P.factionGold);
  }

  // tier3: Stage 3 Sovereign Spire summit — soaring twin gilded pinnacle blades framing the apex star!
  const tier3 = new MeshBuilder();
  tier3.addPrism(0, y0 + 7.15, 0, 8, 1.05, 1.38, 1.65, P.pearlBright);
  tier3.addCylinder(0, y0 + 8.05, 0, 0.85, 0.95, 0.28, 10, P.solarisGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Tall curved golden sovereign blade prongs rising past the apex orb
    tier3.addBeveledBox(ca * 1.12, y0 + 7.45, sa * 1.12, 0.34, 2.65, 0.48, 0.05, {
      ...P.factionGold,
      rot: [0, -a, 0],
    });
    tier3.addPrism(ca * 0.88, y0 + 9.65, sa * 0.88, 4, 0.06, 0.34, 2.25, {
      ...P.factionGold,
      rot: [0, -a, 0],
    });
  }

  // crownRing: radiant hovering segmented cyan-and-gold orbital sovereignty halo
  const crownRing = new MeshBuilder();
  addAureliaHardlightHalo(crownRing, 2.25, 16, 0.24, 0.24, 0, P, false);
  addHoloRingAssembly(crownRing, 1.72, 12, 0.14, 0.14, P.solarisGlow, 0.18);

  // apexCore: blazing Solaris cyan star-core suspended between the sovereign blades
  const apexCore = new MeshBuilder();
  addAureliaCoreOrb(apexCore, 0, 0, 0, 0.72, P, P.solarisGlow);

  return makeNativeModel(
    'wonder',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      crownRing: makePart(crownRing, [0, y0 + 8.95, 0]),
      apexCore: makePart(apexCore, [0, y0 + 8.95, 0]),
    },
    { w: 5, h: 5, faction: 'aurelia' }
  );
}

function buildWall(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 1, 1, P);

  // T1-T3 core ceramic-titanium barrier core (08_walls_and_defenses.png #1-#3)
  body.addBeveledBox(0, y0 + 0.56, 0, 1.12, 1.12, 1.12, 0.08, P.pearlBright);
  body.addBox(0, y0 + 0.54, 0, 1.18, 0.24, 1.18, P.navy);
  body.addBox(0, y0 + 0.54, 0, 1.2, 0.09, 1.2, P.solarisGlow);
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.52, 0.52]) {
      body.addBox(sx, y0 + 0.58, sz, 0.22, 1.16, 0.22, P.factionGold);
    }
  }

  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBeveledBox(0, y0 + 1.18, 0, 1.16, 0.14, 1.16, 0.03, P.factionGold);
  onlyTier1.addBox(0, y0 + 1.26, 0, 0.72, 0.06, 0.72, P.solarisGlow);

  // tier2: elevated orbital-navy arched arcade facade & golden crenellations
  const tier2 = new MeshBuilder();
  tier2.addBeveledBox(0, y0 + 1.46, 0, 1.18, 0.62, 1.18, 0.06, P.pearl);
  tier2.addBox(0, y0 + 1.44, 0, 1.22, 0.36, 1.22, P.navy);
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      tier2.addBox(sx, y0 + 1.92, sz, 0.32, 0.28, 0.32, P.factionGold);
    }
  }

  // tier3: Sovereign Aegis-Wall — sculpted gold sunburst emblem + glowing cyan Aegis ridge!
  const tier3 = new MeshBuilder();
  tier3.addBeveledBox(0, y0 + 2.08, 0, 1.08, 0.48, 1.08, 0.05, P.pearlBright);
  tier3.addCylinder(0, y0 + 2.08, 0.56, 0.28, 0.28, 0.12, 8, { ...P.factionGold, axis: 'z' });
  tier3.addCylinder(0, y0 + 2.08, -0.56, 0.28, 0.28, 0.12, 8, { ...P.factionGold, axis: 'z' });
  tier3.addBox(0, y0 + 2.38, 0, 1.14, 0.14, 0.22, P.solarisGlow);
  tier3.addBox(0, y0 + 2.38, 0, 0.22, 0.14, 1.14, P.solarisGlow);

  const conns = addWallConnectors(y0, 0.98, P.navy, P.factionGold, P.pearlBright, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'wall',
    {
      body: makePart(body),
      ...conns,
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

function buildWallGate(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 1, 1, P);

  // Illuminated convoy transit threshold + flanking pearl-and-gold arched gatehouse pylons (08_walls_and_defenses.png #4)
  body.addBox(0, y0 + 0.04, 0, 1.42, 0.06, 1.72, P.navy);
  for (const sx of [-0.46, 0.46]) {
    body.addBox(sx, y0 + 0.08, 0, 0.08, 0.04, 1.64, P.solarisGlow);
  }
  for (const sx of [-0.68, 0.68]) {
    body.addBeveledBox(sx, y0 + 0.92, 0, 0.38, 1.82, 0.9, 0.05, P.pearlBright);
    body.addBox(sx, y0 + 0.92, 0, 0.42, 1.62, 0.28, P.factionGold);
    body.addBox(sx, y0 + 0.92, 0.46, 0.12, 1.35, 0.06, P.solarisGlow);
  }
  // Overhead gilded bridge lintel arch
  body.addBeveledBox(0, y0 + 1.92, 0, 1.76, 0.34, 0.9, 0.05, P.factionGold);
  body.addBox(0, y0 + 1.94, 0.46, 0.34, 0.24, 0.08, P.solarisGlow);

  // Split sliding pearl-white & gold photonic gate doors (`gateDoorL`, `gateDoorR`)
  const gateDoorL = new MeshBuilder();
  gateDoorL.addBeveledBox(-0.26, y0 + 0.88, 0, 0.52, 1.56, 0.22, 0.03, P.pearl);
  gateDoorL.addBox(-0.08, y0 + 0.88, 0, 0.12, 1.44, 0.26, P.factionGold);
  gateDoorL.addBox(-0.26, y0 + 0.88, 0, 0.24, 0.46, 0.26, P.solarisGlow);

  const gateDoorR = new MeshBuilder();
  gateDoorR.addBeveledBox(0.26, y0 + 0.88, 0, 0.52, 1.56, 0.22, 0.03, P.pearl);
  gateDoorR.addBox(0.08, y0 + 0.88, 0, 0.12, 1.44, 0.26, P.factionGold);
  gateDoorR.addBox(0.26, y0 + 0.88, 0, 0.24, 0.46, 0.26, P.solarisGlow);

  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBox(0, y0 + 2.14, 0, 1.48, 0.1, 0.64, P.silverPearl);

  const tier2 = new MeshBuilder();
  for (const sx of [-0.68, 0, 0.68]) {
    tier2.addBeveledBox(sx, y0 + 2.26, 0, 0.36, 0.34, 0.72, 0.04, P.factionGold);
  }

  const tier3 = new MeshBuilder();
  addRibbedArch(tier3, 0, y0 + 2.08, 0, 1.62, 0.68, 0.14, P.factionGold, P.solarisGlow);

  const conns = addWallConnectors(y0, 0.98, P.navy, P.factionGold, P.pearlBright, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'wallgate',
    {
      body: makePart(body),
      ...conns,
      gateDoorL: makePart(gateDoorL),
      gateDoorR: makePart(gateDoorR),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

function buildWallTurret(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 1, 1, P);

  // Octagonal pearl-white & gold fortified bastion watch-tower (08_walls_and_defenses.png #5)
  body.addPrism(0, y0 + 0.78, 0, 8, 0.68, 0.78, 1.56, P.pearlBright);
  body.addPrism(0, y0 + 1.64, 0, 8, 0.78, 0.72, 0.22, P.factionGold);
  body.addPrism(0, y0 + 0.85, 0, 8, 0.76, 0.76, 0.24, P.navy);
  // 8 golden crenellated parapet teeth around the turret ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.72, y0 + 1.84, Math.sin(a) * 0.72, 0.22, 0.22, 0.22, {
      ...P.factionGold,
      rot: [0, -a, 0],
    });
  }

  // Rotating upper rail-bastion cupola (`turret`) & twin-rail precision pulse barrel (`barrel`)
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.24, -0.04, 6, 0.44, 0.54, 0.46, P.pearlBright);
  turret.addBeveledBox(0, 0.32, -0.18, 0.56, 0.32, 0.48, 0.05, P.factionPanel);
  turret.addBox(0, 0.48, -0.06, 0.42, 0.1, 0.46, P.factionGold);
  turret.addBox(0, 0.34, 0.32, 0.32, 0.12, 0.12, P.solarisGlow);

  const barrel = new MeshBuilder();
  for (const sx of [-0.14, 0.14]) {
    barrel.addBeveledBox(sx, 0, 0.45, 0.12, 0.14, 0.96, 0.02, P.navy);
    barrel.addBox(sx, 0.05, 0.48, 0.05, 0.05, 0.88, P.solarisGlow);
    barrel.addCylinder(sx, 0, 0.92, 0.08, 0.08, 0.1, 6, { ...P.factionGold, axis: 'z' });
  }

  const onlyTier1 = new MeshBuilder();
  onlyTier1.addCylinder(0, y0 + 1.76, 0, 0.62, 0.64, 0.08, 8, P.silverPearl);

  const tier2 = new MeshBuilder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(tier2, Math.cos(a) * 0.62, y0, Math.sin(a) * 0.62, a, 1.52, 0.32, 0.2, P, false);
  }

  const tier3 = new MeshBuilder();
  addHoloRingAssembly(tier3, 0.84, 8, 0.08, 0.1, P.solarisGlow, y0 + 1.88);

  const conns = addWallConnectors(y0, 0.98, P.navy, P.factionGold, P.pearlBright, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'wallturret',
    {
      body: makePart(body),
      ...conns,
      turret: makePart(turret, [0, y0 + 1.78, 0]),
      barrel: makePart(barrel, [0, 0.28, 0.26], 'turret'),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

export function buildAureliaTechAndWallBuildings(
  ctx: BuildingBuilderContext,
  P: AureliaPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    radar: buildRadar(ctx, P),
    tech: buildTech(ctx, P),
    relay_pylon: buildRelayPylon(ctx, P),
    wonder: buildWonder(ctx, P),
    wall: buildWall(ctx, P),
    wallgate: buildWallGate(ctx, P),
    wallturret: buildWallTurret(ctx, P),
  };
}
