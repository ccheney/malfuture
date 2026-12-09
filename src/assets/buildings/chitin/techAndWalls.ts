/**
 * Chitin Covenant — Tech Spires, Relay, Apex Brood-Spire Wonder & Carapace Fortifications
 * (7 native full-footprint buildings).
 *
 * Authoritative Google Nano Banana 3 Art References:
 *   - `docs/art-references/buildings/chitin/06_economy_storage.png`     (`relay_pylon`)
 *   - `docs/art-references/buildings/chitin/07_orbital_tech_wonder.png` (`radar`, `tech`, `wonder` S1-S3)
 *   - `docs/art-references/buildings/chitin/08_walls_and_defenses.png`  (`wall` T1-T3, `wallgate` T1-T3, `wallturret` T1-T3)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import { addHoloRingAssembly, addWallConnectors, type BuildingBuilderContext } from '../primitives.js';
import {
  CHITIN_ACID_CRYSTALS,
  CHITIN_ORCHID_CRYSTALS,
  addCarapaceButtressLeg,
  addChitinPad,
  addCrystalCalyxCrown,
  addCurvedClaw,
  addOrchidBioSac,
  addSegmentedCarapaceShell,
  type ChitinPalette,
} from './palette.js';

export function buildChitinTechAndWallBuildings(
  ctx: BuildingBuilderContext,
  pal: ChitinPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // ---------------------------------------------------------------------------
  // 1. radar (3x2): Neural Cortex-Spire
  // Ref: docs/art-references/buildings/chitin/07_orbital_tech_wonder.png (top-left)
  // ---------------------------------------------------------------------------
  const radar = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 2, pal, true, 401);

    // Tall webbed calcified bio-bone stalk rising from 6 splayed root-claws
    body.addPrism(0, y0 + 0.56, 0, 7, 1.05, 1.56, 1.12, pal.carapace);
    body.addPrism(0, y0 + 1.82, 0, 7, 0.54, 0.88, 1.72, pal.bioBone);
    body.addCylinder(0, y0 + 1.78, 0, 0.34, 0.44, 1.85, 6, pal.orchidGlow);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCarapaceButtressLeg(body, Math.cos(a) * 0.92, y0, Math.sin(a) * 0.82, a, 1.12, 1.24, 0.24, pal, pal.faction1);
      body.addCone(Math.cos(a) * 0.72, y0 + 1.95, Math.sin(a) * 0.72, 0.12, 0.52, 5, {
        ...pal.bioBoneLight,
        rot: [-0.42, -a + Math.PI * 0.5, 0],
      });
    }
    body.addCrystalCluster(1.88, y0, -0.82, 3, 0.34, 0.76, { ...CHITIN_ORCHID_CRYSTALS, seed: 407, emissive: 1.44 });

    // Rotating flared bone-horn dish cradle (`azimuthBase`, parent of `dish`)
    const azimuthBase = new MeshBuilder();
    azimuthBase.addPrism(0, 0.16, 0, 8, 1.38, 0.58, 0.34, pal.bioBone);
    azimuthBase.addCylinder(0, 0.35, 0, 1.12, 1.12, 0.08, 8, pal.membrane);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        azimuthBase,
        Math.cos(a) * 1.24,
        0.22,
        Math.sin(a) * 1.24,
        a,
        0.92,
        0.26,
        0.18,
        pal.bioBoneLight,
        pal.orchidPulse
      );
    }

    // Pulsing lobed neural brain cortex with sensory tendrils (`dish`, parented to `azimuthBase`)
    const dish = new MeshBuilder();
    addOrchidBioSac(dish, 0, 0.48, 0, 0.68, 0.56, 0.76, pal, pal.membraneGlow, pal.chitinPlate);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tx = Math.cos(a) * 0.44;
      const tz = Math.sin(a) * 0.44;
      dish.addPipe(
        [
          [tx * 0.85, 0.62, tz * 0.85],
          [tx * 1.25, 1.08, tz * 1.25],
          [tx * 1.08, 1.48, tz * 1.08],
        ],
        0.045,
        5,
        pal.orchidGlow
      );
      dish.addBox(tx * 1.08, 1.52, tz * 1.08, 0.1, 0.1, 0.1, pal.acidCore);
    }

    // Floating telepathic resonance crystal above the cortex (`uplinkCore`)
    const uplinkCore = new MeshBuilder();
    uplinkCore.addPrism(0, 0.18, 0, 5, 0.24, 0.08, 0.36, { ...pal.acidGlow, capTop: false });
    uplinkCore.addPrism(0, 0.52, 0, 5, 0, 0.24, 0.34, { ...pal.orchidPulse, capBottom: false });

    return makeNativeModel(
      'radar',
      {
        body: makePart(body),
        azimuthBase: makePart(azimuthBase, [0, y0 + 2.66, 0]),
        dish: makePart(dish, [0, 0.28, 0], 'azimuthBase'),
        uplinkCore: makePart(uplinkCore, [0, y0 + 4.38, 0]),
      },
      { w: 3, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 2. tech (4x3): Synapse Cathedral
  // Ref: docs/art-references/buildings/chitin/07_orbital_tech_wonder.png (top-right)
  // ---------------------------------------------------------------------------
  const tech = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 3, pal, true, 421);

    // Twin arched segmented carapace nave wings with glowing orchid cathedral portals
    for (const sx of [-1, 1]) {
      addSegmentedCarapaceShell(body, sx * 1.78, y0 + 0.12, 0.12, 1.92, 3.05, 1.48, 5, pal, pal.faction1);
      body.addPrism(sx * 1.78, y0 + 0.65, 1.56, 6, 0.54, 0.66, 0.24, { ...pal.membraneGlow, axis: 'z' });
      // Flanking tall curved carapace horn spires
      addCurvedClaw(
        body,
        sx * 2.85,
        y0 + 0.2,
        -0.78,
        sx > 0 ? -0.2 : Math.PI + 0.2,
        2.35,
        -0.35,
        0.28,
        pal.carapace,
        pal.bioBoneLight
      );
    }

    // Central luminous orchid sanctuary plinth
    body.addPrism(0, y0 + 0.54, 0, 8, 1.55, 1.98, 1.08, pal.carapace);
    body.addCylinder(0, y0 + 1.12, 0, 1.24, 1.32, 0.14, 8, pal.orchidGlow);

    // 4 towering gothic-organic pointed bio-bone cathedral arches converging skyward around the core
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      addCurvedClaw(
        body,
        Math.cos(a) * 1.88,
        y0 + 0.65,
        Math.sin(a) * 1.65,
        a,
        3.95,
        -1.22,
        0.34,
        pal.bioBone,
        pal.bioBoneLight,
        pal.orchidGlow
      );
    }
    body.addCrystalCluster(2.75, y0, 1.35, 4, 0.4, 0.88, { ...CHITIN_ORCHID_CRYSTALS, seed: 429, emissive: 1.48 });

    // Levitating neural brain core (`researchCore`) + counter-rotating synapse rings (`ring`, `innerRing`)
    const researchCore = new MeshBuilder();
    addOrchidBioSac(researchCore, 0, 0, 0, 0.68, 0.72, 0.74, pal, pal.membranePulse, pal.acidGlow);
    researchCore.addCone(0, 0.85, 0, 0.22, 0.44, 5, pal.acidCore);

    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 1.36, 10, 0.1, 0.12, pal.orchidGlow, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ring.addCone(Math.cos(a) * 1.36, 0.16, Math.sin(a) * 1.36, 0.09, 0.3, 5, pal.acidGlow);
    }

    const innerRing = new MeshBuilder();
    addHoloRingAssembly(innerRing, 0.94, 8, 0.08, 0.1, pal.acidGlow, 0);

    return makeNativeModel(
      'tech',
      {
        body: makePart(body),
        researchCore: makePart(researchCore, [0, y0 + 2.65, 0]),
        ring: makePart(ring, [0, y0 + 2.65, 0]),
        innerRing: makePart(innerRing, [0, y0 + 2.65, 0]),
      },
      { w: 4, h: 3, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 3. relay_pylon (1x1): Mycelial Node-Spire
  // Ref: docs/art-references/buildings/chitin/06_economy_storage.png (bottom-right)
  // ---------------------------------------------------------------------------
  const relayPylon = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 1, 1, pal, false);

    // Spiraling twisted bio-bone & dark-violet carapace stalk with glowing orchid synapse slits
    body.addPrism(0, y0 + 0.34, 0, 6, 0.56, 0.76, 0.68, pal.carapace);
    for (let s = 0; s < 4; s++) {
      const sy = y0 + 0.78 + s * 0.38;
      const rBot = 0.54 - s * 0.06;
      const rTop = 0.46 - s * 0.06;
      body.addPrism(0, sy, 0, 6, rTop, rBot, 0.42, {
        ...(s % 2 === 0 ? pal.bioBone : pal.chitinPlate),
        angleOffset: s * 0.42,
      });
      body.addPrism(0, sy, 0, 6, rTop * 0.78, rBot * 0.78, 0.18, {
        ...pal.orchidGlow,
        angleOffset: s * 0.42 + 0.25,
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addCone(Math.cos(a) * 0.64, y0 + 0.56, Math.sin(a) * 0.64, 0.11, 0.56, 5, {
        ...pal.bioBoneLight,
        rot: [-0.36, -a + Math.PI * 0.5, 0],
      });
    }
    body.addCrystalCluster(-0.62, y0, 0.52, 2, 0.18, 0.42, { ...CHITIN_ACID_CRYSTALS, seed: 441, emissive: 1.38 });

    const tetherCore = new MeshBuilder();
    tetherCore.addPrism(0, 0, 0, 6, 0.28, 0.34, 0.42, pal.membranePulse);

    const emitterTip = new MeshBuilder();
    addCrystalCalyxCrown(emitterTip, 0, 0, 0, 0.36, 1.05, pal, pal.membraneGlow, pal.acidCore);

    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 0.56, 8, 0.06, 0.07, pal.orchidGlow, 0);

    return makeNativeModel(
      'relay_pylon',
      {
        body: makePart(body),
        tetherCore: makePart(tetherCore, [0, y0 + 2.05, 0]),
        emitterTip: makePart(emitterTip, [0, y0 + 2.38, 0]),
        ring: makePart(ring, [0, y0 + 2.48, 0]),
      },
      { w: 1, h: 1, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 4. wonder (5x5, S1-S3): Apex Brood-Spire
  // Ref: docs/art-references/buildings/chitin/07_orbital_tech_wonder.png (right)
  // ---------------------------------------------------------------------------
  const wonder = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 5, 5, pal, true, 461);

    // Monumental 8-sided tiered dark-violet armored ziggurat foundation with 8 buttress legs
    body.addPrism(0, y0 + 0.92, 0, 8, 3.05, 4.05, 1.84, pal.carapace);
    body.addPrism(0, y0 + 1.86, 0, 8, 2.68, 3.12, 0.46, pal.chitinPlate);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      addCarapaceButtressLeg(body, ca * 2.55, y0, sa * 2.55, a, 2.15, 2.25, 0.48, pal, pal.faction1);
      // Glowing orchid chamber pods set into lower terraces
      addOrchidBioSac(body, ca * 2.55, y0 + 1.55, sa * 2.55, 0.52, 0.62, 0.52, pal, pal.membraneGlow, pal.carapaceDeep);
    }

    // Stage 1 only: open developing mycelial spire core & bone growth horns
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 2.45, 0, 8, 1.65, 2.35, 0.92, pal.chitinPlate);
    onlyTier1.addCylinder(0, y0 + 2.95, 0, 1.25, 1.25, 0.14, 8, pal.acidPool);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        onlyTier1,
        Math.cos(a) * 1.95,
        y0 + 2.05,
        Math.sin(a) * 1.95,
        a,
        1.75,
        -0.35,
        0.3,
        pal.bioBone,
        pal.bioBoneLight
      );
    }

    // Stage 2+: Rising mid-citadel ziggurat spire bristling with bone fangs & glowing acid/orchid chambers
    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 3.15, 0, 8, 1.88, 2.75, 2.35, pal.carapace);
    tier2.addPrism(0, y0 + 4.32, 0, 8, 1.58, 1.96, 0.48, pal.chitinPlate);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      tier2.addCone(ca * 2.58, y0 + 3.05, sa * 2.58, 0.28, 1.48, 5, {
        ...pal.bioBoneLight,
        rot: [-0.36, -a + Math.PI * 0.5, 0],
      });
      tier2.addPrism(ca * 1.98, y0 + 3.55, sa * 1.98, 6, 0.24, 0.34, 0.62, i % 2 === 0 ? pal.acidGlow : pal.orchidGlow);
    }

    // Stage 3: Completed Apex Brood-Spire summit + towering calyx horns
    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 5.25, 0, 8, 1.02, 1.62, 1.72, pal.carapace);
    tier3.addPrism(0, y0 + 6.08, 0, 8, 0.84, 1.12, 0.46, pal.faction1);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        tier3,
        Math.cos(a) * 1.38,
        y0 + 5.15,
        Math.sin(a) * 1.38,
        a,
        2.55,
        -0.46,
        0.3,
        pal.bioBone,
        pal.bioBoneLight,
        pal.acidGlow
      );
    }

    // Rotating ethereal sovereign halo (`crownRing`) + blazing faceted crystal core (`apexCore`)
    const crownRing = new MeshBuilder();
    addHoloRingAssembly(crownRing, 1.95, 12, 0.14, 0.14, pal.membranePulse, 0);
    addHoloRingAssembly(crownRing, 1.58, 12, 0.08, 0.08, pal.acidGlow, 0.14);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      crownRing.addPrism(Math.cos(a) * 1.95, 0.12, Math.sin(a) * 1.95, 4, 0, 0.16, 0.42, pal.orchidPulse);
    }

    const apexCore = new MeshBuilder();
    addCrystalCalyxCrown(apexCore, 0, 0, 0, 0.92, 2.48, pal, pal.membraneGlow, pal.acidCore);

    return makeNativeModel(
      'wonder',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        crownRing: makePart(crownRing, [0, y0 + 7.25, 0]),
        apexCore: makePart(apexCore, [0, y0 + 6.18, 0]),
      },
      { w: 5, h: 5, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 5. wall (1x1, T1-T3): Carapace Rampart
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (top-left)
  // ---------------------------------------------------------------------------
  const wall = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 1, 1, pal, false);
    body.addPrism(0, y0 + 0.56, 0, 7, 0.62, 0.8, 1.12, pal.carapace);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(Math.cos(a) * 0.56, y0 + 0.54, Math.sin(a) * 0.56, 0.18, 0.94, 0.2, {
        ...pal.bioBone,
        rot: [0.22, -a + Math.PI * 0.5, 0],
      });
    }

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.24, 0, 7, 0.46, 0.62, 0.34, pal.chitinPlate);
    onlyTier1.addCone(0, y0 + 1.56, 0, 0.14, 0.42, 5, pal.bioBoneLight);

    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.38, 0, 7, 0.58, 0.68, 0.62, pal.chitinPlate);
    tier2.addPrism(0, y0 + 1.48, 0, 7, 0.62, 0.62, 0.14, pal.orchidGlow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      tier2.addCone(Math.cos(a) * 0.48, y0 + 1.88, Math.sin(a) * 0.48, 0.12, 0.52, 5, pal.bioBoneLight);
    }

    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 1.98, 0, 7, 0.52, 0.64, 0.68, pal.carapace);
    tier3.addPrism(0, y0 + 2.08, 0, 7, 0.58, 0.58, 0.14, pal.acidGlow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      tier3.addCone(Math.cos(a) * 0.44, y0 + 2.52, Math.sin(a) * 0.44, 0.14, 0.66, 5, {
        ...pal.bioBoneLight,
        rot: [-0.2, -a + Math.PI * 0.5, 0],
      });
    }

    const conns = addWallConnectors(y0, 1.14, pal.carapace, pal.chitinPlate, pal.bioBoneLight, pal.acidGlow, 'organic');
    return makeNativeModel(
      'wall',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        ...conns,
      },
      { w: 1, h: 1, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 6. wallgate (1x1, T1-T3): Carapace Maw-Gate (twin parting bone-toothed mandible doors!)
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (top-4th)
  // ---------------------------------------------------------------------------
  const wallgate = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 1, 1, pal, false);
    for (const sx of [-1, 1]) {
      body.addPrism(sx * 0.66, y0 + 0.78, 0, 7, 0.22, 0.27, 1.56, pal.carapace);
      body.addPrism(sx * 0.66, y0 + 1.12, 0, 6, 0.18, 0.24, 0.72, pal.chitinPlate);
      body.addCone(sx * 0.66, y0 + 1.78, 0, 0.14, 0.52, 5, { ...pal.bioBoneLight, rot: [0, 0, -sx * 0.22] });
    }
    body.addBox(0, y0 + 1.62, 0, 1.62, 0.28, 0.72, pal.carapace);

    const makeMandibleGate = (side: -1 | 1) => {
      const door = new MeshBuilder();
      door.addBeveledBox(0, 0, 0, 0.54, 1.32, 0.32, 0.05, pal.chitinPlate);
      door.addBox(side * 0.06, 0, 0.17, 0.36, 1.05, 0.06, pal.orchidGlow);
      for (const ty of [-0.38, 0, 0.38]) {
        door.addCone(-side * 0.34, ty, 0, 0.09, 0.28, 4, { ...pal.bioBoneLight, rot: [0, 0, side * Math.PI * 0.5] });
      }
      return door;
    };
    const gateDoorL = makeMandibleGate(-1);
    const gateDoorR = makeMandibleGate(1);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 1.78, 0, 1.32, 0.12, 0.38, pal.bioBone);

    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.84, 0, 1.68, 0.22, 0.82, 0.05, pal.bioBone);
    tier2.addBox(0, y0 + 1.98, 0, 1.24, 0.12, 0.32, pal.orchidGlow);

    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 2.18, 0, 6, 0.34, 0.56, 0.38, pal.carapace);
    tier3.addCone(0, y0 + 2.52, 0, 0.16, 0.48, 5, pal.acidGlow);

    const conns = addWallConnectors(y0, 1.12, pal.carapace, pal.chitinPlate, pal.bioBoneLight, pal.acidGlow, 'organic');
    return makeNativeModel(
      'wallgate',
      {
        body: makePart(body),
        gateDoorL: makePart(gateDoorL, [-0.28, y0 + 0.72, 0]),
        gateDoorR: makePart(gateDoorR, [0.28, y0 + 0.72, 0]),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        ...conns,
      },
      { w: 1, h: 1, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 7. wallturret (1x1, T1-T3): Spine Wall-Nest
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (top-right)
  // ---------------------------------------------------------------------------
  const wallturret = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 1, 1, pal, false);
    body.addPrism(0, y0 + 0.58, 0, 7, 0.68, 0.84, 1.16, pal.carapace);
    body.addPrism(0, y0 + 1.22, 0, 7, 0.56, 0.68, 0.28, pal.chitinPlate);
    body.addCylinder(0, y0 + 1.4, 0, 0.48, 0.54, 0.14, 8, pal.orchidGlow);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 0.92, 0, 7, 0.64, 0.74, 0.18, pal.bioBoneDark);

    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.26, 0, 7, 0.64, 0.76, 0.24, pal.bioBone);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      tier2.addCone(Math.cos(a) * 0.64, y0 + 1.48, Math.sin(a) * 0.64, 0.1, 0.34, 5, pal.bioBoneLight);
    }

    const tier3 = new MeshBuilder();
    tier3.addCylinder(0, y0 + 1.48, 0, 0.6, 0.62, 0.12, 8, pal.acidGlow);

    const turret = new MeshBuilder();
    turret.addPrism(0, 0.26, -0.04, 6, 0.42, 0.54, 0.46, { ...pal.carapace, aspectZ: 1.25 });
    turret.addPrism(0, 0.44, -0.1, 6, 0.28, 0.4, 0.24, pal.faction1);
    turret.addBox(0, 0.28, -0.34, 0.36, 0.22, 0.24, pal.orchidGlow);

    const barrel = new MeshBuilder();
    barrel.addPrism(0, 0, 0.38, 6, 0.1, 0.16, 0.82, { ...pal.chitinPlate, axis: 'z' });
    barrel.addBox(0, 0.04, 0.66, 0.12, 0.09, 0.34, pal.acidCore);
    for (const sx of [-0.12, 0.12]) {
      barrel.addCone(sx, -0.04, 0.72, 0.05, 0.24, 4, { ...pal.bioBoneLight, axis: 'z' });
    }

    const conns = addWallConnectors(y0, 1.12, pal.carapace, pal.chitinPlate, pal.bioBoneLight, pal.acidGlow, 'organic');
    return makeNativeModel(
      'wallturret',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        turret: makePart(turret, [0, y0 + 1.48, 0]),
        barrel: makePart(barrel, [0, 0.24, 0.28], 'turret'),
        ...conns,
      },
      { w: 1, h: 1, faction: 'chitin' }
    );
  })();

  return { radar, tech, relay_pylon: relayPylon, wonder, wall, wallgate, wallturret };
}
