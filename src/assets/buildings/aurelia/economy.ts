/**
 * Aurelia Directorate (`aurelia`) Economy & Core Command structures (7 buildings):
 *   - `yard` (4x4, T1-T4): Branch Office -> Regional HQ -> Corporate Tower -> Sovereign Monolith
 *   - `power` (3x2): Helios Micro-Reactor
 *   - `refinery` (4x3, T1-T3): Auric Assay-Refinery -> Thermal Fractionator -> Catalytic Solaris Core
 *   - `silo` (2x3, T1-T2): Cryo-Crystal Vault
 *   - `extractor` (3x2, T1-T3): Cleanroom Induction Smelter -> Solaris Arc-Kiln -> Sovereign Ingot Foundry
 *   - `alloysilo` (3x2, T1-T2): Executive Bullion Vault
 *   - `geotap` (3x3): Geothermal Helios Siphon
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/aurelia/01_style_anchor.png`
 *   - `docs/art-references/buildings/aurelia/02_yard_t1_t4.png`
 *   - `docs/art-references/buildings/aurelia/03_refinery_t1_t3.png`
 *   - `docs/art-references/buildings/aurelia/04_extractor_t1_t3.png`
 *   - `docs/art-references/buildings/aurelia/06_economy_storage.png`
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addArticulatedArm,
  addDockRamp,
  addFlangedStack,
  addGantryFrame,
  addHoloRingAssembly,
  addPipeRun,
  addRibbedArch,
  addSlopedBunker,
  addUpgradeScaffold,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addAureliaButtress,
  addAureliaCoreOrb,
  addAureliaHardlightHalo,
  addAureliaHexPad,
  addAureliaPad,
  addAureliaSteps,
  type AureliaPalette,
} from './palette.js';

function buildYard(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 4, P);

  // T1-T4 shared base: manicured executive atrium plinth, stepped approaches, recessed ribbon windows
  body.addBeveledBox(0, y0 + 0.42, 0, 5.2, 0.84, 5.2, 0.14, P.pearl);
  body.addBeveledBox(0, y0 + 0.9, 0, 4.7, 0.18, 4.7, 0.06, P.factionGold);
  addWindowBank(body, 0, y0 + 0.56, 2.58, 3.2, 0.28, 0.08, 6, P.navy, P.solarisGlow, 'x');
  addWindowBank(body, 0, y0 + 0.56, -2.58, 3.2, 0.28, 0.08, 6, P.navy, P.solarisGlow, 'x');
  addWindowBank(body, 2.58, y0 + 0.56, 0, 0.08, 0.28, 3.2, 6, P.navy, P.solarisGlow, 'z');
  addWindowBank(body, -2.58, y0 + 0.56, 0, 0.08, 0.28, 3.2, 6, P.navy, P.solarisGlow, 'z');
  // Grand executive front ramp + side recessed faction panels
  addAureliaSteps(body, 0, y0, 3.12, 1.8, 1.15, 0.55, 4, 'z', 1, P);
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 2.15, y0 + 0.45, 2.25, 0.9, 0.72, 0.85, 0.08, P.factionPanel);
    body.addBox(sx * 2.15, y0 + 0.84, 2.25, 0.96, 0.1, 0.92, P.factionGold);
  }
  // Rear twin executive docking wings
  for (const sx of [-2.85, 2.85]) {
    body.addBeveledBox(sx, y0 + 0.34, -0.35, 1.35, 0.68, 3.6, 0.08, P.silverPearl);
    body.addBox(sx, y0 + 0.7, -0.35, 1.42, 0.08, 3.68, P.factionGold);
  }

  // onlyTier1: Branch Office sleek curved two-story pearl pavilion roof + roof comms mast
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBeveledBox(0, y0 + 1.32, -0.15, 3.6, 0.72, 3.3, 0.14, P.pearlBright);
  onlyTier1.addBeveledBox(0, y0 + 1.72, -0.15, 2.85, 0.18, 2.55, 0.06, P.factionPanel);
  addWindowBank(onlyTier1, 0, y0 + 1.38, 1.48, 2.4, 0.24, 0.08, 5, P.navy, P.solarisGlow, 'x');
  onlyTier1.addCylinder(-0.85, y0 + 2.25, -0.6, 0.05, 0.1, 1.05, 6, P.navy);
  onlyTier1.addCylinder(-0.85, y0 + 2.8, -0.6, 0.11, 0.11, 0.14, 8, P.solarisGlow);

  // tier2: Regional HQ — swept-wing cantilevered aerospace canopy & side hover-decks (02_yard_t1_t4.png #2)
  const tier2 = new MeshBuilder();
  tier2.addBeveledBox(0, y0 + 1.75, -0.15, 2.9, 1.65, 2.9, 0.12, P.pearlBright);
  tier2.addBox(0, y0 + 1.95, 1.28, 2.2, 0.42, 0.12, P.navy);
  tier2.addBox(0, y0 + 1.95, 1.33, 1.95, 0.24, 0.06, P.solarisGlow);
  // Dramatic swept aerodynamic executive wings extending along X
  for (const sx of [-1, 1]) {
    tier2.addBeveledBox(sx * 2.15, y0 + 2.38, -0.35, 2.45, 0.28, 1.55, 0.08, {
      ...P.pearlBright,
      rot: [0, sx * -0.26, sx * -0.06],
    });
    tier2.addBox(sx * 2.15, y0 + 2.24, 0.36, 2.38, 0.1, 0.16, {
      ...P.factionGold,
      rot: [0, sx * -0.26, sx * -0.06],
    });
    // Lower cantilevered shuttle decks
    tier2.addBeveledBox(sx * 2.75, y0 + 0.92, 1.45, 1.55, 0.2, 1.85, 0.06, P.silverPearl);
    tier2.addBox(sx * 2.75, y0 + 1.04, 1.45, 1.28, 0.04, 1.56, P.solarisSoft);
  }
  // Swept dorsal cockpit crest
  tier2.addBeveledBox(0, y0 + 2.86, 0.05, 1.35, 0.62, 2.75, 0.12, P.pearlBright);
  tier2.addBeveledBox(0, y0 + 3.04, 0.62, 0.86, 0.34, 1.25, 0.08, P.solarisGlow);

  // tier3: Corporate Tower — stepped pearl-and-gold monolithic spire + 4 corner gold buttress pylons
  const tier3 = new MeshBuilder();
  tier3.addPrism(0, y0 + 3.45, -0.1, 8, 1.35, 1.85, 2.55, P.pearlBright);
  tier3.addPrism(0, y0 + 4.88, -0.1, 8, 1.02, 1.36, 0.72, P.navy);
  tier3.addPrism(0, y0 + 5.26, -0.1, 8, 1.12, 1.18, 0.18, P.factionGold);
  addWindowBank(tier3, 0, y0 + 3.85, 1.48, 1.65, 0.52, 0.08, 4, P.navy, P.solarisGlow, 'x');
  addWindowBank(tier3, 0, y0 + 3.85, -1.68, 1.65, 0.52, 0.08, 4, P.navy, P.solarisGlow, 'x');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(tier3, Math.cos(a) * 1.95, y0 + 0.9, Math.sin(a) * 1.95 - 0.1, a, 3.15, 0.85, 0.52, P, true);
  }
  // Upper skybridge gantry struts
  for (const sx of [-1.75, 1.75]) {
    tier3.addBox(sx, y0 + 4.35, -0.1, 1.05, 0.12, 0.36, P.factionGold);
  }

  // tier4: Sovereign Monolith — 4 outer glowing cyan spire-obelisks + tall gold buttress ribs + apex beam column
  const tier4 = new MeshBuilder();
  tier4.addPrism(0, y0 + 6.05, -0.1, 8, 0.95, 1.18, 1.45, P.pearlBright);
  tier4.addPrism(0, y0 + 6.84, -0.1, 8, 1.1, 1.04, 0.22, P.factionGold);
  tier4.addCylinder(0, y0 + 7.52, -0.1, 0.42, 0.52, 1.35, 10, P.solarisGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ox = Math.cos(a) * 3.15;
    const oz = Math.sin(a) * 3.15;
    tier4.addPrism(ox, y0 + 1.55, oz, 6, 0.22, 0.46, 2.9, P.pearl);
    tier4.addPrism(ox, y0 + 2.65, oz, 6, 0.08, 0.28, 1.15, P.solarisGlow);
    // Elevated gold bridge tying outer spire into the monolith
    addPipeRun(
      tier4,
      [
        [ox * 0.88, y0 + 2.05, oz * 0.88],
        [Math.cos(a) * 1.45, y0 + 2.45, Math.sin(a) * 1.45 - 0.1],
      ],
      0.11,
      P.factionGold,
      P.navy
    );
    // Tall crowning sovereign gold ribs climbing the upper monolith
    addAureliaButtress(tier4, Math.cos(a) * 1.15, y0 + 4.2, Math.sin(a) * 1.15 - 0.1, a, 2.85, 0.58, 0.38, P, false);
  }

  // Articulated executive crane arm (pivots on rear-left terrace)
  const crane = new MeshBuilder();
  addArticulatedArm(crane, 0, 0, 0, 1.25, 1.05, 0.16, P.pearlBright, P.factionGold, P.solarisGlow);

  // Rooftop executive telemetry dish
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.22, 0, 0.12, 0.18, 0.44, 8, P.navy);
  radar.addPrism(0, 0.58, 0.08, 8, 0.52, 0.16, 0.22, { ...P.pearlBright, rot: [0.55, 0, 0] });
  radar.addCylinder(0, 0.62, 0.12, 0.08, 0.08, 0.24, 6, { ...P.factionGold, rot: [0.55, 0, 0] });

  // Hovering golden hardlight executive halo crown (animates gently at apex)
  const holo = new MeshBuilder();
  addAureliaHardlightHalo(holo, 1.28, 12, 0.22, 0.24, 0, P, true);

  // Pulsing cyan Solaris core beacon
  const beacon = new MeshBuilder();
  addAureliaCoreOrb(beacon, 0, 0, 0, 0.36, P, P.solarisGlow);

  // Perimeter orbital hardlight upgrade rig
  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 4, 4, y0, 5.2, P.factionGold, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'yard',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      tier4: makePart(tier4),
      crane: makePart(crane, [-2.55, y0 + 0.95, -1.75]),
      radar: makePart(radar, [1.55, y0 + 1.85, -1.45]),
      holo: makePart(holo, [0, y0 + 5.75, -0.1]),
      beacon: makePart(beacon, [0, y0 + 2.25, -0.1]),
      upgradeRig: makePart(upgradeRig),
    },
    { w: 4, h: 4, faction: 'aurelia' }
  );
}

function buildPower(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 2, P);

  // Central pearl-white Helios micro-fusion dome (06_economy_storage.png #1)
  body.addPrism(0, y0 + 0.34, 0, 10, 1.55, 1.75, 0.68, P.navy);
  body.addPrism(0, y0 + 0.92, 0, 10, 1.24, 1.52, 0.64, P.pearlBright);
  body.addPrism(0, y0 + 1.44, 0, 10, 0.86, 1.22, 0.48, P.pearl);
  // Gold equatorial collar + glowing cyan core well at apex
  body.addPrism(0, y0 + 1.72, 0, 10, 0.88, 0.92, 0.14, P.factionGold);
  body.addCylinder(0, y0 + 1.76, 0, 0.58, 0.62, 0.24, 10, P.solarisGlow);
  // 4 sculpted pearl-and-gold buttress ribs clasping the dome
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(body, Math.cos(a) * 1.22, y0, Math.sin(a) * 1.22, a, 1.45, 0.52, 0.34, P, true);
  }
  // Flanking hex auxiliary collector pads & rear capacitor manifolds
  addAureliaHexPad(body, -2.25, y0, 1.15, 0.52, 0.28, P, false);
  addAureliaHexPad(body, 2.25, y0, 1.15, 0.52, 0.28, P, false);
  for (const sx of [-1.75, 1.75]) {
    body.addBeveledBox(sx, y0 + 0.52, -1.25, 0.92, 0.86, 0.72, 0.06, P.factionPanel);
    body.addBox(sx, y0 + 0.98, -1.25, 0.96, 0.08, 0.76, P.factionGold);
    addPipeRun(
      body,
      [
        [sx, y0 + 0.42, -0.88],
        [sx * 0.72, y0 + 0.42, -0.45],
      ],
      0.08,
      P.silverPearl,
      P.factionGold
    );
  }

  // Twin angled gold-shrouded Helios fusion turbines (rotates around local Y)
  const buildTurbineWheel = () => {
    const mb = new MeshBuilder();
    addHoloRingAssembly(mb, 0.68, 10, 0.14, 0.26, P.factionGold, 0);
    mb.addCylinder(0, 0, 0, 0.24, 0.24, 0.32, 8, P.navy);
    mb.addCylinder(0, 0.08, 0, 0.16, 0.16, 0.18, 8, P.solarisGlow);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      mb.addBox(Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38, 0.44, 0.08, 0.14, {
        ...P.pearlBright,
        rot: [0.32, -a, 0],
      });
    }
    return mb;
  };
  // Static turbine shroud mounts on flanks
  for (const sx of [-1.85, 1.85]) {
    body.addBeveledBox(sx, y0 + 0.68, 0, 0.52, 1.25, 0.58, 0.06, P.navy);
    body.addCylinder(sx, y0 + 1.32, 0, 0.76, 0.76, 0.12, 10, P.factionGold);
  }
  const turbine = buildTurbineWheel();
  const turbine2 = buildTurbineWheel();

  // Articulated upper thermal aperture cap
  const heatVent = new MeshBuilder();
  addHoloRingAssembly(heatVent, 0.72, 8, 0.12, 0.14, P.pearlBright, 0);
  heatVent.addCylinder(0, 0.06, 0, 0.42, 0.46, 0.08, 8, P.solarisSoft);

  return makeNativeModel(
    'power',
    {
      body: makePart(body),
      turbine: makePart(turbine, [-1.85, y0 + 1.46, 0]),
      turbine2: makePart(turbine2, [1.85, y0 + 1.46, 0]),
      heatVent: makePart(heatVent, [0, y0 + 1.88, 0]),
    },
    {
      w: 3,
      h: 2,
      faction: 'aurelia',
      smokeAnchors: [
        [0, y0 + 2.05, 0],
        [-1.75, y0 + 1.15, -1.25],
      ],
    }
  );
}

function buildRefinery(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 3, P);

  // Main aerodynamic pearl-white assay arch hall (03_refinery_t1_t3.png)
  addSlopedBunker(body, 0, y0, -0.35, 4.2, 3.2, 2.05, 0.68, P.pearlBright, P.silverPearl, P.navy);
  addRibbedArch(body, 0, y0 + 0.15, -0.35, 4.4, 2.35, 0.28, P.pearl, P.solarisSoft);
  addRibbedArch(body, 0, y0 + 0.15, 0.75, 4.1, 2.1, 0.24, P.factionPanel, P.factionGold);
  // Recessed Vitrix crystal assay hopper at front (+Z) with translucent cyan scanner hood
  body.addBeveledBox(0, y0 + 0.42, 1.75, 2.2, 0.78, 1.55, 0.08, P.navy);
  body.addBox(0, y0 + 0.24, 1.75, 1.82, 0.36, 1.24, P.recess);
  body.addBeveledBox(0, y0 + 1.52, 1.55, 1.95, 0.18, 1.05, 0.06, { ...P.solarisGlow, rot: [0.24, 0, 0] });
  for (const sx of [-1.05, 1.05]) {
    body.addBeveledBox(sx, y0 + 0.92, 1.55, 0.28, 1.48, 1.35, 0.05, P.pearlBright);
    body.addBox(sx, y0 + 0.96, 2.22, 0.22, 1.25, 0.1, P.factionGold);
  }
  // Front & right docking ramps for hover harvesters
  addDockRamp(body, 0, y0, 2.52, 1.65, 0.62, P.silverPearl, P.factionGold, P.solarisGlow, '+z');
  addDockRamp(body, 2.75, y0, 0.75, 1.1, 1.55, P.silverPearl, P.factionGold, P.solarisGlow, '+x');
  // Left hex assay staging pad
  addAureliaHexPad(body, -2.95, y0, 1.65, 0.72, 0.28, P, false);

  // onlyTier1: compact roof telemetry mast & single condenser vent
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBeveledBox(0, y0 + 2.35, -0.45, 1.55, 0.42, 1.45, 0.08, P.pearl);
  onlyTier1.addBox(0, y0 + 2.58, -0.45, 1.15, 0.12, 1.05, P.factionGold);
  onlyTier1.addCylinder(0, y0 + 2.95, -0.45, 0.06, 0.1, 0.72, 6, P.navy);

  // tier2: Thermal Fractionator — twin tall rear cryo-fractionation towers + triple gold perimeter hover-bays!
  const tier2 = new MeshBuilder();
  for (const sx of [-2.25, 2.25]) {
    addFlangedStack(tier2, sx, y0, -1.65, 0.56, 0.66, 3.55, P.pearlBright, P.factionGold, P.solarisGlow);
    // Glowing cyan cryo sight-gauge strips on each column
    tier2.addBox(sx, y0 + 1.85, -1.04, 0.24, 1.85, 0.12, P.solarisGlow);
    addPipeRun(
      tier2,
      [
        [sx * 0.82, y0 + 2.45, -1.55],
        [sx * 0.58, y0 + 2.45, -0.65],
        [sx * 0.45, y0 + 1.95, -0.45],
      ],
      0.13,
      P.silverPearl,
      P.factionGold
    );
  }
  // Multi-edge gold-framed perimeter hover-dock bays on +X and -X flanks
  for (const dz of [-0.75, 0.55, 1.75]) {
    tier2.addBeveledBox(3.15, y0 + 0.16, dz, 1.2, 0.26, 0.92, 0.04, P.navy);
    tier2.addBox(3.15, y0 + 0.31, dz, 1.05, 0.06, 0.78, P.factionGold);
    tier2.addBox(3.55, y0 + 0.35, dz, 0.12, 0.05, 0.62, P.solarisGlow);
  }
  addDockRamp(tier2, -3.15, y0, -0.35, 1.15, 1.65, P.silverPearl, P.factionGold, P.solarisGlow, '-x');

  // tier3: Catalytic Solaris Core — 4 gold crown prongs + arched cryo-pipes + hovering golden catalytic ring!
  const tier3 = new MeshBuilder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(tier3, Math.cos(a) * 0.82, y0 + 2.05, Math.sin(a) * 0.82 - 0.35, a, 1.55, 0.48, 0.32, P, true);
  }
  addAureliaHardlightHalo(tier3, 1.55, 12, 0.24, 0.28, y0 + 4.45, P, true);
  addAureliaCoreOrb(tier3, 0, y0 + 4.45, -0.35, 0.52, P, P.solarisGlow);
  for (const sx of [-2.25, 2.25]) {
    addPipeRun(
      tier3,
      [
        [sx, y0 + 3.52, -1.65],
        [sx * 0.82, y0 + 4.35, -0.95],
        [sx * 0.62, y0 + 4.45, -0.35],
      ],
      0.12,
      P.solarisSoft,
      P.factionGold
    );
  }

  // hopperCargo: glowing green Vitrix crystal cluster rising from hopper floor
  const hopperCargo = new MeshBuilder();
  hopperCargo.addCrystalCluster(0, 0, 0, 7, 0.72, 1.05, { seed: 17 });

  // crusher: rotary laser-assay scanning ring spinning over the Vitrix hopper
  const crusher = new MeshBuilder();
  addHoloRingAssembly(crusher, 0.72, 8, 0.1, 0.12, P.factionGold, 0);
  crusher.addBox(0, 0, 0, 1.32, 0.08, 0.12, P.solarisGlow);

  // beacon: pulsing roof assay status orb
  const beacon = new MeshBuilder();
  addAureliaCoreOrb(beacon, 0, 0, 0, 0.28, P, P.solarisGlow);

  // upgradeRig: orbital hardlight scaffolding
  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 4, 3, y0, 4.4, P.factionGold, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'refinery',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      hopperCargo: makePart(hopperCargo, [0, y0 + 0.35, 1.75]),
      crusher: makePart(crusher, [0, y0 + 1.25, 1.75]),
      beacon: makePart(beacon, [0, y0 + 2.65, -0.35]),
      upgradeRig: makePart(upgradeRig),
    },
    {
      w: 4,
      h: 3,
      faction: 'aurelia',
      smokeAnchors: [
        [-2.25, y0 + 3.62, -1.65],
        [2.25, y0 + 3.62, -1.65],
      ],
    }
  );
}

function buildSilo(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 3, P);

  // Pearl-white & gold containment plinth + rear cryo-compressor block (06_economy_storage.png #2/#3)
  body.addBeveledBox(0, y0 + 0.35, 0, 3.25, 0.62, 5.15, 0.08, P.pearl);
  body.addBeveledBox(0, y0 + 0.86, -1.65, 2.95, 1.05, 1.55, 0.08, P.pearlBright);
  body.addBox(0, y0 + 1.42, -1.65, 2.75, 0.1, 1.38, P.factionGold);
  // Front armored bulkhead archway
  body.addBeveledBox(0, y0 + 0.82, 2.25, 2.85, 1.15, 0.58, 0.06, P.factionPanel);
  body.addBox(0, y0 + 0.65, 2.52, 1.05, 0.82, 0.1, P.navy);
  body.addBox(0, y0 + 1.44, 2.25, 1.25, 0.14, 0.66, P.factionGold);

  // onlyTier1: twin horizontal cryo-crystal cradle arches
  const onlyTier1 = new MeshBuilder();
  for (const sx of [-0.78, 0.78]) {
    for (const sz of [-0.45, 0.55, 1.45]) {
      onlyTier1.addBeveledBox(sx, y0 + 1.08, sz, 1.18, 0.96, 0.22, 0.04, P.silverPearl);
      onlyTier1.addBox(sx, y0 + 1.58, sz, 1.22, 0.08, 0.26, P.factionGold);
    }
  }

  // cargo: glowing Vitrix crystal reserve core scaling cleanly upward (`sy`)
  const cargo = new MeshBuilder();
  for (const sx of [-0.78, 0.78]) {
    cargo.addCylinder(sx, 0.95, 0.45, 0.46, 0.46, 1.9, 10, P.vitrixGlow);
  }

  // pressureValve: gilded top cryo-relief manifold pulsing when >=85% full
  const pressureValve = new MeshBuilder();
  pressureValve.addCylinder(0, 0.14, 0, 0.42, 0.5, 0.28, 8, P.factionGold);
  pressureValve.addCylinder(0, 0.3, 0, 0.26, 0.28, 0.12, 8, P.solarisGlow);

  // tier2: 4 towering vertical cryo-crystal containment cylinders bridged by an elevated golden superstructure!
  const tier2 = new MeshBuilder();
  const towerPos: Array<[number, number]> = [
    [-0.86, -0.75],
    [0.86, -0.75],
    [-0.86, 1.15],
    [0.86, 1.15],
  ];
  for (const [tx, tz] of towerPos) {
    tier2.addCylinder(tx, y0 + 1.75, tz, 0.56, 0.6, 2.45, 10, P.solarisSoft);
    tier2.addCylinder(tx, y0 + 0.68, tz, 0.66, 0.7, 0.26, 10, P.factionGold);
    tier2.addCylinder(tx, y0 + 1.78, tz, 0.64, 0.64, 0.18, 10, P.factionGold);
    tier2.addCylinder(tx, y0 + 2.92, tz, 0.66, 0.62, 0.26, 10, P.pearlBright);
    tier2.addCylinder(tx, y0 + 3.12, tz, 0.42, 0.52, 0.18, 10, P.factionGold);
  }
  // Golden overhead pressurized manifold crown linking all 4 vertical towers
  tier2.addBeveledBox(0, y0 + 3.32, 0.2, 2.35, 0.28, 2.45, 0.06, P.factionGold);
  tier2.addCylinder(0, y0 + 3.52, 0.2, 0.52, 0.58, 0.2, 10, P.solarisGlow);
  for (const sx of [-1.42, 1.42]) {
    tier2.addBeveledBox(sx, y0 + 1.95, 0.2, 0.28, 2.75, 0.36, 0.04, P.factionGold);
  }

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 2, 3, y0, 3.6, P.factionGold, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'silo',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      cargo: makePart(cargo, [0, y0 + 0.45, 0]),
      pressureValve: makePart(pressureValve, [0, y0 + 1.56, -1.65]),
      tier2: makePart(tier2),
      upgradeRig: makePart(upgradeRig),
    },
    { w: 2, h: 3, faction: 'aurelia' }
  );
}

function buildExtractor(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 2, P);

  // Twin ribbed pearl-white induction smelter shell (04_extractor_t1_t3.png)
  body.addBeveledBox(0, y0 + 0.78, -0.45, 4.15, 1.42, 2.05, 0.12, P.pearlBright);
  addRibbedArch(body, 0, y0 + 0.15, -0.95, 4.35, 1.65, 0.26, P.pearl, P.bullionGlow);
  addRibbedArch(body, 0, y0 + 0.15, 0.12, 4.35, 1.65, 0.26, P.factionPanel, P.factionGold);
  // Warm induction furnace throat opening toward front scrap hopper
  body.addBox(0, y0 + 0.56, 0.58, 1.48, 0.68, 0.18, P.navy);
  body.addBox(0, y0 + 0.54, 0.64, 1.18, 0.46, 0.1, P.bullionGlow);
  // Dark orbital-navy front scrap hopper bin
  body.addBeveledBox(0, y0 + 0.34, 1.28, 2.25, 0.62, 1.05, 0.06, P.navy);
  body.addBox(0, y0 + 0.24, 1.28, 1.92, 0.36, 0.78, P.recess);
  // Rear twin exhaust manifolds & side steps
  for (const sx of [-1.25, 1.25]) {
    addFlangedStack(body, sx, y0, -1.48, 0.22, 0.28, 1.85, P.navySlate, P.factionGold);
  }
  addAureliaSteps(body, -2.35, y0, 0.85, 0.72, 1.15, 0.45, 3, 'z', 1, P);

  // onlyTier1: cleanroom top induction hood + compact salvage claw arm
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBeveledBox(0, y0 + 1.62, -0.45, 2.45, 0.34, 1.45, 0.06, P.silverPearl);
  onlyTier1.addBox(0, y0 + 1.82, -0.45, 1.85, 0.08, 0.95, P.factionGold);
  addArticulatedArm(onlyTier1, 1.75, y0 + 0.65, 0.56, 0.65, 0.56, 0.12, P.pearl, P.factionGold, P.solarisGlow);

  // tier2: Solaris Arc-Kiln — circular cyan induction crucible + twin tall angled gold arc-lances + front gantry!
  const tier2 = new MeshBuilder();
  tier2.addCylinder(0, y0 + 1.82, -0.45, 1.18, 1.28, 0.48, 12, P.navy);
  tier2.addCylinder(0, y0 + 2.08, -0.45, 1.26, 1.26, 0.14, 12, P.factionGold);
  tier2.addCylinder(0, y0 + 2.12, -0.45, 0.88, 0.92, 0.12, 12, P.solarisGlow);
  // Twin tall angled gold-trimmed arc-lance electrodes converging above the crucible
  for (const sx of [-1, 1]) {
    tier2.addBeveledBox(sx * 1.65, y0 + 1.55, -0.45, 0.56, 2.25, 0.62, 0.06, P.pearlBright);
    tier2.addBeveledBox(sx * 1.65, y0 + 2.15, -0.45, 0.62, 1.25, 0.34, 0.04, P.factionGold);
    addPipeRun(
      tier2,
      [
        [sx * 1.52, y0 + 2.65, -0.45],
        [sx * 0.48, y0 + 3.18, -0.45],
      ],
      0.13,
      P.solarisGlow,
      P.factionGold
    );
  }
  // Overhead pearl-white gantry bridge over the front scrap hopper
  addGantryFrame(tier2, 0, y0, 1.25, 2.75, 0.95, 1.55, 0.16, P.pearlBright, P.factionGold);

  // tier3: Sovereign Ingot Foundry — hovering gold-and-pearl zero-slag induction dome + circular ingot carousel!
  const tier3 = new MeshBuilder();
  addAureliaHardlightHalo(tier3, 1.48, 12, 0.24, 0.26, y0 + 4.05, P, false);
  tier3.addPrism(0, y0 + 4.35, -0.45, 10, 0.52, 1.15, 0.62, P.pearlBright);
  tier3.addCylinder(0, y0 + 3.25, -0.45, 0.45, 0.62, 1.55, 10, P.solarisGlow);
  // Circular gilded ingot carousel deck & bullion pallet stack on right flank
  tier3.addCylinder(1.85, y0 + 0.32, 0.95, 0.78, 0.86, 0.32, 10, P.factionGold);
  tier3.addCylinder(1.85, y0 + 0.5, 0.95, 0.62, 0.66, 0.08, 10, P.solarisGlow);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tier3.addBox(1.85 + Math.cos(a) * 0.44, y0 + 0.58, 0.95 + Math.sin(a) * 0.44, 0.24, 0.12, 0.14, {
      ...P.pearlBright,
      rot: [0, -a, 0],
    });
  }

  // hopperCargo: rising salvage metal heap inside the front hopper
  const hopperCargo = new MeshBuilder();
  hopperCargo.addBeveledBox(-0.35, 0.26, 0.04, 0.72, 0.48, 0.55, 0.06, P.silverPearl);
  hopperCargo.addBeveledBox(0.32, 0.32, -0.04, 0.68, 0.58, 0.52, 0.06, P.goldDeep);
  hopperCargo.addBox(0, 0.48, 0, 0.55, 0.26, 0.42, P.factionGold);

  // kilnDrum: spinning central induction vortex coil
  const kilnDrum = new MeshBuilder();
  addHoloRingAssembly(kilnDrum, 0.72, 8, 0.12, 0.22, P.solarisGlow, 0);
  kilnDrum.addBox(0, 0, 0, 1.25, 0.12, 0.16, P.factionGold);

  // heatVent: rear thermal vent louver bar
  const heatVent = new MeshBuilder();
  heatVent.addBeveledBox(0, 0, 0, 1.85, 0.16, 0.34, 0.03, P.navySlate);
  heatVent.addBox(0, 0.04, -0.1, 1.55, 0.08, 0.1, P.bullionGlow);

  // beacon: pulsing foundry beacon orb
  const beacon = new MeshBuilder();
  addAureliaCoreOrb(beacon, 0, 0, 0, 0.22, P, P.solarisGlow);

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 3, 2, y0, 3.8, P.factionGold, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'extractor',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      hopperCargo: makePart(hopperCargo, [0, y0 + 0.28, 1.28]),
      kilnDrum: makePart(kilnDrum, [0, y0 + 1.95, -0.45]),
      heatVent: makePart(heatVent, [0, y0 + 1.52, -1.42]),
      beacon: makePart(beacon, [-2.15, y0 + 1.48, -1.25]),
      upgradeRig: makePart(upgradeRig),
    },
    {
      w: 3,
      h: 2,
      faction: 'aurelia',
      smokeAnchors: [
        [-1.25, y0 + 1.92, -1.48],
        [1.25, y0 + 1.92, -1.48],
      ],
    }
  );
}

function buildAlloySilo(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 2, P);

  // Open-top sloped pearl-white & gold corporate bullion vault (06_economy_storage.png #4/#5)
  const wallH = 1.15;
  // Front, rear, left, right fortified perimeter vault walls
  body.addBeveledBox(0, y0 + wallH * 0.5, -1.45, 4.95, wallH, 0.48, 0.06, P.pearl);
  body.addBeveledBox(0, y0 + wallH * 0.5, 1.45, 4.95, wallH, 0.48, 0.06, P.pearl);
  body.addBeveledBox(-2.32, y0 + wallH * 0.5, 0, 0.48, wallH, 2.85, 0.06, P.pearl);
  body.addBeveledBox(2.32, y0 + wallH * 0.5, 0, 0.48, wallH, 2.85, 0.06, P.pearl);
  // Vault recessed dark floor + reinforced front bullion portal with warm amber interior glow
  body.addBox(0, y0 + 0.1, 0, 4.2, 0.16, 2.45, P.navy);
  body.addBeveledBox(0, y0 + 0.58, 1.66, 1.42, 0.92, 0.24, 0.05, P.factionGold);
  body.addBox(0, y0 + 0.52, 1.72, 0.96, 0.72, 0.14, P.bullionGlow);
  // Corner pearl-and-gold bastion pilasters
  for (const sx of [-2.42, 2.42]) {
    for (const sz of [-1.52, 1.52]) {
      body.addBeveledBox(sx, y0 + 0.65, sz, 0.54, 1.32, 0.54, 0.05, P.factionPanel);
      body.addBox(sx, y0 + 1.34, sz, 0.58, 0.1, 0.58, P.factionGold);
    }
  }
  // Longitudinal crane tracks atop the front & rear walls
  for (const sz of [-1.45, 1.45]) {
    body.addBox(0, y0 + wallH + 0.08, sz, 4.75, 0.12, 0.22, P.navySlate);
  }

  // ingotCargo: gleaming stacked gold bullion pallets rising cleanly (`sy`) inside the open vault
  const ingotCargo = new MeshBuilder();
  const cols = [-1.35, -0.45, 0.45, 1.35];
  const rows = [-0.55, 0.55];
  for (const ix of cols) {
    for (const iz of rows) {
      ingotCargo.addBeveledBox(ix, 0.22, iz, 0.68, 0.36, 0.76, 0.04, P.gold);
      ingotCargo.addBeveledBox(ix, 0.56, iz, 0.58, 0.32, 0.66, 0.04, P.factionGold);
      ingotCargo.addBeveledBox(ix, 0.86, iz, 0.46, 0.24, 0.52, 0.03, P.hardlightGold);
    }
  }

  // stackerCrane: overhead pearl-and-gold rail gantry crane gliding along X at T2
  const stackerCrane = new MeshBuilder();
  stackerCrane.addBeveledBox(0, 0.56, 0, 0.38, 0.26, 3.05, 0.04, P.pearlBright);
  stackerCrane.addBox(0, 0.72, 0, 0.22, 0.1, 2.85, P.factionGold);
  for (const sz of [-1.42, 1.42]) {
    stackerCrane.addBox(0, 0.24, sz, 0.26, 0.52, 0.26, P.navy);
  }
  // Hoist trolley & magnetic grapple
  stackerCrane.addBeveledBox(0, 0.32, 0.12, 0.42, 0.28, 0.48, 0.04, P.factionGold);
  stackerCrane.addBox(0, 0.12, 0.12, 0.34, 0.12, 0.36, P.solarisGlow);

  // tier2: raised fortified executive-gold upper vault walls & heavy armored corner pylons
  const tier2 = new MeshBuilder();
  for (const sz of [-1.45, 1.45]) {
    tier2.addBeveledBox(0, y0 + 1.52, sz, 4.95, 0.62, 0.54, 0.06, P.factionGold);
  }
  for (const sx of [-2.32, 2.32]) {
    tier2.addBeveledBox(sx, y0 + 1.52, 0, 0.54, 0.62, 2.85, 0.06, P.factionGold);
  }
  for (const sx of [-2.45, 2.45]) {
    for (const sz of [-1.55, 1.55]) {
      tier2.addBeveledBox(sx, y0 + 1.65, sz, 0.68, 1.15, 0.68, 0.06, P.pearlBright);
      tier2.addBox(sx, y0 + 2.26, sz, 0.72, 0.14, 0.72, P.factionGold);
    }
  }

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 3, 2, y0, 2.8, P.factionGold, P.solarisGlow, 'orbital');

  return makeNativeModel(
    'alloysilo',
    {
      body: makePart(body),
      ingotCargo: makePart(ingotCargo, [0, y0 + 0.18, 0]),
      stackerCrane: makePart(stackerCrane, [0, y0 + wallH + 0.14, 0]),
      tier2: makePart(tier2),
      upgradeRig: makePart(upgradeRig),
    },
    { w: 3, h: 2, faction: 'aurelia' }
  );
}

function buildGeotap(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 3, P);

  // Stepped circular pearl-white & gold geothermal siphon well (06_economy_storage.png #6)
  body.addPrism(0, y0 + 0.28, 0, 12, 2.15, 2.45, 0.56, P.pearl);
  body.addPrism(0, y0 + 0.58, 0, 12, 1.85, 2.02, 0.16, P.factionGold);
  body.addCylinder(0, y0 + 0.52, 0, 1.48, 1.55, 0.26, 12, P.navy);
  body.addCylinder(0, y0 + 0.62, 0, 1.18, 1.24, 0.12, 12, P.solarisGlow);

  // 4 dramatic curved pearl-white & gold siphon arches converging on the upper crown ring
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addPipeRun(
      body,
      [
        [ca * 2.25, y0 + 0.35, sa * 2.25],
        [ca * 1.95, y0 + 1.85, sa * 1.95],
        [ca * 1.05, y0 + 2.95, sa * 1.05],
      ],
      0.24,
      P.pearlBright,
      P.factionGold
    );
    // Inner glowing cyan conduit backing each arch
    addPipeRun(
      body,
      [
        [ca * 1.85, y0 + 0.65, sa * 1.85],
        [ca * 1.58, y0 + 1.85, sa * 1.58],
        [ca * 0.92, y0 + 2.75, sa * 0.92],
      ],
      0.1,
      P.solarisSoft,
      P.navy
    );
  }
  // Upper golden containment halo ring
  addHoloRingAssembly(body, 1.02, 10, 0.22, 0.28, P.factionGold, y0 + 3.02);
  addHoloRingAssembly(body, 0.82, 10, 0.1, 0.16, P.solarisGlow, y0 + 3.02);

  // Twin side geothermal steam condenser chimneys + approach stairs
  for (const sx of [-2.28, 2.28]) {
    body.addPrism(sx, y0 + 0.38, 0, 6, 0.38, 0.5, 0.72, P.pearl);
    body.addCylinder(sx, y0 + 0.88, 0, 0.22, 0.26, 0.42, 8, P.navy);
    addPipeRun(
      body,
      [
        [sx * 0.88, y0 + 0.52, 0],
        [sx * 0.62, y0 + 0.52, 0],
      ],
      0.11,
      P.factionGold,
      P.navy
    );
  }
  addAureliaSteps(body, 0, y0, 2.38, 1.05, 0.82, 0.52, 3, 'z', 1, P);

  // boreHead: central rotating cyan-and-gold geothermal siphon vortex column
  const boreHead = new MeshBuilder();
  boreHead.addCylinder(0, 1.1, 0, 0.34, 0.52, 2.2, 8, P.solarisGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    boreHead.addBox(Math.cos(a) * 0.44, 0.85, Math.sin(a) * 0.44, 0.16, 1.45, 0.08, {
      ...P.factionGold,
      rot: [0, -a, 0.22],
    });
  }

  // pumpArm: articulated gold thermal regulator rocker arm
  const pumpArm = new MeshBuilder();
  pumpArm.addBeveledBox(0, 0, 0, 0.32, 0.26, 1.85, 0.04, P.factionGold);
  pumpArm.addCylinder(0, 0, 0.82, 0.24, 0.24, 0.36, 8, P.pearlBright);
  pumpArm.addCylinder(0, 0, -0.82, 0.24, 0.24, 0.36, 8, P.navy);

  // ventValve: twin pulsing steam condenser caps
  const ventValve = new MeshBuilder();
  for (const sx of [-2.28, 2.28]) {
    ventValve.addCylinder(sx, 0, 0, 0.26, 0.3, 0.14, 8, P.factionGold);
    ventValve.addCylinder(sx, 0.1, 0, 0.16, 0.18, 0.08, 8, P.solarisGlow);
  }

  return makeNativeModel(
    'geotap',
    {
      body: makePart(body),
      boreHead: makePart(boreHead, [0, y0 + 0.55, 0]),
      pumpArm: makePart(pumpArm, [0, y0 + 2.35, 0]),
      ventValve: makePart(ventValve, [0, y0 + 1.15, 0]),
    },
    {
      w: 3,
      h: 3,
      faction: 'aurelia',
      smokeAnchors: [
        [-2.28, y0 + 1.28, 0],
        [2.28, y0 + 1.28, 0],
      ],
    }
  );
}

export function buildAureliaEconomyBuildings(
  ctx: BuildingBuilderContext,
  P: AureliaPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    yard: buildYard(ctx, P),
    power: buildPower(ctx, P),
    refinery: buildRefinery(ctx, P),
    silo: buildSilo(ctx, P),
    extractor: buildExtractor(ctx, P),
    alloysilo: buildAlloySilo(ctx, P),
    geotap: buildGeotap(ctx, P),
  };
}
