/**
 * Glassbone Collective — Production Bays & Orbital Launchpad (5 buildings, nativeScale).
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/glassbone/01_style_anchor.png` (`factory`)
 *   - `docs/art-references/buildings/glassbone/05_factory_and_bays.png` (`factory`, `droidbay`, `helipad`, `repairbay`)
 *   - `docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png` (`launchpad`)
 */

import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addArticulatedArm,
  addDockRamp,
  addHazardStripes,
  addHoloRingAssembly,
  addMicroDroneMesh,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import { addGlassboneBase, addGlassboneWorkCraft, addStealthFin, type GlassbonePalette } from './palette.js';

export function buildGlassboneProduction(
  ctx: BuildingBuilderContext,
  pal: GlassbonePalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // 1. factory (5x3) — Gull-Wing Hangar
  // Ref: docs/art-references/buildings/glassbone/05_factory_and_bays.png (top-left) & 01_style_anchor.png
  const factory = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 5, 3, pal);
    // Recessed cleanroom assembly bay deck + glowing cyan vehicle jig pad
    body.addBox(0, y0 + 0.05, 0.12, 4.45, 0.1, 4.35, pal.obsidianDeep);
    body.addBeveledBox(0, y0 + 0.12, 0.15, 2.05, 0.1, 2.35, 0.04, pal.stealthSlate);
    body.addBox(0, y0 + 0.18, 0.15, 1.72, 0.04, 2.02, pal.holoCyan);
    addDockRamp(body, 0, y0, 2.52, 2.65, 0.78, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');
    addHazardStripes(body, -1.85, y0 + 0.06, 2.35, 0.95, 0.04, 0.18, 5, 'x', pal.opticalGold, pal.obsidian);
    addHazardStripes(body, 1.85, y0 + 0.06, 2.35, 0.95, 0.04, 0.18, 5, 'x', pal.opticalGold, pal.obsidian);

    // Angled obsidian/ceramic structural hangar ribs framing the open cleanroom bay
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 2.28, y0 + 1.18, -0.1, 0.56, 2.25, 4.35, 0.07, {
        ...pal.chromeWhite,
        rot: [0, 0, -sx * 0.16],
      });
      body.addBox(sx * 2.54, y0 + 1.16, -0.1, 0.14, 1.65, 3.85, {
        ...pal.faction1,
        rot: [0, 0, -sx * 0.16],
      });
      // Stepped outer cleanroom radiator/power pods along ±X flanks
      for (let i = 0; i < 3; i++) {
        const pz = -1.25 + i * 1.12;
        body.addBeveledBox(sx * 3.45, y0 + 0.58, pz, 1.32, 1.08, 0.76, 0.06, pal.obsidian);
        body.addBeveledBox(sx * 3.48, y0 + 1.16, pz, 1.08, 0.16, 0.64, 0.04, pal.chromeWhite);
        body.addBox(sx * 3.88, y0 + 0.64, pz, 0.14, 0.64, 0.44, pal.holoCyan);
      }
      // Compact rear cryo-condenser exhausts (aligned to smokeAnchors)
      body.addPrism(sx * 3.55, y0 + 1.48, -1.88, 6, 0.18, 0.26, 0.88, pal.obsidian);
      body.addPrism(sx * 3.55, y0 + 1.94, -1.88, 6, 0.16, 0.16, 0.08, pal.holoCyan);
    }

    // Rear glowing cleanroom wall + central faceted dark spine
    body.addBox(0, y0 + 1.18, -2.28, 4.35, 2.15, 0.34, pal.obsidian);
    addWindowBank(body, 0, y0 + 1.15, -2.08, 3.15, 1.18, 0.12, 4, pal.stealthSlate, pal.holoIce, 'x');
    body.addBeveledBox(0, y0 + 2.42, -0.25, 3.85, 0.48, 3.95, 0.1, pal.obsidian);
    body.addBox(0, y0 + 2.44, 1.74, 3.25, 0.14, 0.1, pal.holoCyan);

    // Sweeping Gull-Wing cantilevered ceramic-white stealth wings + twin dorsal blades (sheet 05 iconic silhouette!)
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 2.82, y0 + 2.58, -0.35, 3.35, 0.26, 3.25, 0.08, {
        ...pal.chromeWhite,
        rot: [0.06, sx * 0.12, sx * 0.22],
      });
      body.addBox(sx * 2.95, y0 + 2.74, -0.25, 2.65, 0.08, 0.56, {
        ...pal.faction1,
        rot: [0.06, sx * 0.12, sx * 0.22],
      });
      body.addBox(sx * 1.18, y0 + 2.98, -0.55, 0.24, 0.72, 2.85, {
        ...pal.ceramicBright,
        rot: [0.08, 0, -sx * 0.14],
      });
    }

    // Overhead traversing laser-sinter gantry bridge (parent of weldArmL / weldArmR)
    const gantryBridge = new MeshBuilder();
    gantryBridge.addBeveledBox(0, 0, 0, 3.72, 0.22, 0.46, 0.04, pal.chromeWhite);
    gantryBridge.addBox(0, -0.14, 0, 3.18, 0.08, 0.22, pal.holoCyan);
    gantryBridge.addBox(0, 0.14, 0, 1.35, 0.14, 0.34, pal.faction1);

    const weldArmL = new MeshBuilder();
    addArticulatedArm(weldArmL, 0, 0, 0, 0.72, 0.68, 0.13, pal.chromeWhite, pal.obsidian, pal.holoIce);

    const weldArmR = new MeshBuilder();
    addArticulatedArm(weldArmR, 0, 0, 0, 0.72, 0.68, 0.13, pal.chromeWhite, pal.obsidian, pal.holoIce);

    // Mid-assembly Obsidian Wraith stealth hover-tank
    const workUnit = new MeshBuilder();
    addGlassboneWorkCraft(workUnit, pal, 'tank');

    // Sliding iris stealth bay shutters (slide outward along ±X in Stage 3)
    const makeBayDoor = (side: -1 | 1): CpuMesh => {
      const d = new MeshBuilder();
      d.addBeveledBox(0, 0, 0, 1.48, 1.72, 0.18, 0.04, pal.obsidian);
      d.addBox(side * 0.36, 0, 0.1, 0.56, 1.42, 0.06, pal.chromeWhite);
      d.addBox(-side * 0.68, 0, 0.1, 0.12, 1.56, 0.08, pal.holoCyan);
      return d.build();
    };
    const bayDoorL: ModelPart<CpuMesh> = {
      mesh: makeBayDoor(-1),
      pivot: [-0.76, y0 + 0.96, 1.98],
      parent: null,
    };
    const bayDoorR: ModelPart<CpuMesh> = {
      mesh: makeBayDoor(1),
      pivot: [0.76, y0 + 0.96, 1.98],
      parent: null,
    };

    const rolloutStrobe = new MeshBuilder();
    rolloutStrobe.addBeveledBox(0, 0, 0, 2.35, 0.16, 0.18, 0.03, pal.obsidian);
    rolloutStrobe.addBox(0, 0, 0.1, 1.95, 0.09, 0.08, pal.holoStrobe);

    return makeNativeModel(
      'factory',
      {
        body: makePart(body),
        gantryBridge: makePart(gantryBridge, [0, y0 + 2.04, -0.1]),
        weldArmL: makePart(weldArmL, [-1.42, -0.12, 0.05], 'gantryBridge'),
        weldArmR: makePart(weldArmR, [1.42, -0.12, 0.05], 'gantryBridge'),
        workUnit: makePart(workUnit, [0, y0 + 0.18, 0.15]),
        bayDoorL,
        bayDoorR,
        rolloutStrobe: makePart(rolloutStrobe, [0, y0 + 2.02, 2.08]),
      },
      {
        w: 5,
        h: 3,
        faction: 'glassbone',
        smokeAnchors: [
          [-3.55, y0 + 2.02, -1.88],
          [3.55, y0 + 2.02, -1.88],
        ],
      }
    );
  })();

  // 2. droidbay (3x4) — Delta-Frame Pavilion
  // Ref: docs/art-references/buildings/glassbone/05_factory_and_bays.png (top-right)
  const droidbay = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 4, pal);
    // Cleanroom floor & south rollout apron (+Z)
    body.addBox(0, y0 + 0.05, 0.25, 3.65, 0.1, 5.45, pal.obsidianDeep);
    body.addBox(0, y0 + 0.11, 0.65, 1.15, 0.04, 4.15, pal.holoCyan);
    addDockRamp(body, 0, y0, 3.36, 2.15, 0.82, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');

    // Swept F-117 triangular stealth delta pavilion hull
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 1.68, y0 + 1.05, -0.15, 0.44, 2.05, 4.65, 0.06, {
        ...pal.obsidian,
        rot: [0, 0, -sx * 0.24],
      });
      body.addBox(sx * 1.92, y0 + 0.96, -0.15, 0.12, 1.48, 4.15, {
        ...pal.holoCyan,
        rot: [0, 0, -sx * 0.24],
      });
      // Outer corner stealth telemetry masts matching sheet 05 top-right
      body.addPrism(sx * 2.38, y0 + 0.72, -2.65, 4, 0.16, 0.34, 1.44, pal.chromeWhite);
      body.addCylinder(sx * 2.38, y0 + 1.72, -2.65, 0.05, 0.08, 0.75, 6, pal.obsidian);
      body.addBox(sx * 2.38, y0 + 2.12, -2.65, 0.14, 0.14, 0.14, pal.holoBeacon);
    }
    // Swept delta stealth roof canopy + prominent white dorsal keel fin
    body.addPrism(0, y0 + 2.15, -0.22, 3, 1.45, 2.55, 0.54, {
      ...pal.obsidian,
      aspectX: 0.96,
      aspectZ: 1.24,
    });
    body.addPrism(0, y0 + 2.48, -0.22, 3, 1.05, 2.05, 0.16, {
      ...pal.chromeWhite,
      aspectX: 0.94,
      aspectZ: 1.2,
    });
    body.addBox(0, y0 + 2.98, -0.45, 0.22, 1.12, 2.95, pal.ceramicBright);
    body.addBox(0, y0 + 2.52, 1.48, 1.95, 0.14, 0.12, pal.holoCyan);
    // Rear cleanroom illumination wall
    body.addBox(0, y0 + 1.05, -2.45, 3.15, 1.92, 0.32, pal.obsidian);
    addWindowBank(body, 0, y0 + 1.12, -2.26, 2.25, 1.05, 0.1, 3, pal.stealthSlate, pal.holoIce, 'x');

    // Vertical hydraulic/magnetic frame lift platform
    const podLift = new MeshBuilder();
    podLift.addPrism(0, 0, 0, 6, 0.96, 1.06, 0.18, pal.stealthSlate);
    podLift.addPrism(0, 0.11, 0, 6, 0.78, 0.78, 0.04, pal.holoCyan);

    // Twin interior precision frame assembly arms
    const fabArmL = new MeshBuilder();
    addArticulatedArm(fabArmL, 0, 0, 0, 0.64, 0.56, 0.11, pal.chromeWhite, pal.obsidian, pal.holoCyan);

    const fabArmR = new MeshBuilder();
    addArticulatedArm(fabArmR, 0, 0, 0, 0.64, 0.56, 0.11, pal.chromeWhite, pal.obsidian, pal.holoCyan);

    // Mid-assembly Shard Skimmer / Vector stealth frame
    const workDroid = new MeshBuilder();
    addGlassboneWorkCraft(workDroid, pal, 'droid');

    // Vertical iris muster shutter across the front exit aperture
    const musterGate = new MeshBuilder();
    musterGate.addBeveledBox(0, 0, 0, 2.24, 1.38, 0.14, 0.03, pal.opticGlass);
    musterGate.addBox(0, 0.54, 0.08, 2.15, 0.14, 0.08, pal.chromeWhite);
    musterGate.addBox(0, 0, 0.08, 2.15, 0.08, 0.06, pal.holoCyan);
    musterGate.addBox(0, -0.54, 0.08, 2.15, 0.14, 0.08, pal.chromeWhite);

    return makeNativeModel(
      'droidbay',
      {
        body: makePart(body),
        podLift: makePart(podLift, [0, y0 + 0.18, 0.2]),
        fabArmL: makePart(fabArmL, [-1.18, y0 + 1.05, -0.35]),
        fabArmR: makePart(fabArmR, [1.18, y0 + 1.05, -0.35]),
        workDroid: makePart(workDroid, [0, y0 + 0.28, 0.25]),
        musterGate: makePart(musterGate, [0, y0 + 0.92, 2.24]),
      },
      { w: 3, h: 4, faction: 'glassbone' }
    );
  })();

  // 3. helipad (4x3) — Diamond Stealth-Pad
  // Ref: docs/art-references/buildings/glassbone/05_factory_and_bays.png (bottom-left)
  const helipad = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 3, pal);
    const deckY = y0 + 0.36;
    // Wide octagonal dark slate VTOL deck with recessed central lift well
    body.addPrism(0, y0 + 0.18, 0, 8, 2.68, 2.92, 0.36, pal.obsidian);
    body.addPrism(0, deckY + 0.06, 0, 8, 2.48, 2.58, 0.12, pal.stealthSlate);
    // Glowing cyan octagonal landing ring + recessed subterranean bay collar
    addHoloRingAssembly(body, 2.18, 8, 0.12, 0.06, pal.holoCyan, deckY + 0.14);
    addHoloRingAssembly(body, 1.38, 8, 0.16, 0.08, pal.opticalGold, deckY + 0.13);
    body.addPrism(0, deckY + 0.02, 0, 8, 1.18, 1.18, 0.12, pal.obsidianDeep);
    // Corner approach beacons & flight-deck avionics boxes
    for (const sx of [-3.15, 3.15]) {
      for (const sz of [-2.15, 2.15]) {
        body.addBeveledBox(sx, y0 + 0.26, sz, 0.56, 0.44, 0.56, 0.04, pal.obsidian);
        body.addBox(sx, y0 + 0.54, sz, 0.24, 0.14, 0.24, pal.holoStrobe);
      }
    }
    // Sleek cantilevered chrome/obsidian ATC blade on back-left corner
    addStealthFin(
      body,
      -2.95,
      y0 + 0.1,
      -1.78,
      0.46,
      2.28,
      0.96,
      -0.14,
      0.45,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    body.addBeveledBox(-2.78, y0 + 1.88, -1.62, 0.94, 0.44, 0.86, 0.05, pal.obsidian);
    addWindowBank(body, -2.78, y0 + 1.88, -1.18, 0.72, 0.18, 0.08, 3, pal.obsidianDeep, pal.holoCyan, 'x');

    // Rising central octagonal scissor-lift flight platform (parent of workAir)
    const liftDeck = new MeshBuilder();
    liftDeck.addPrism(0, 0, 0, 8, 1.24, 1.24, 0.16, pal.stealthSlate);
    liftDeck.addBox(-0.36, 0.1, 0, 0.14, 0.04, 0.96, pal.chromeWhite);
    liftDeck.addBox(0.36, 0.1, 0, 0.14, 0.04, 0.96, pal.chromeWhite);
    liftDeck.addBox(0, 0.1, 0, 0.72, 0.04, 0.14, pal.holoCyan);

    // Mirage Wing-VTOL stealth aircraft riding on liftDeck
    const workAir = new MeshBuilder();
    addGlassboneWorkCraft(workAir, pal, 'vtol');

    // Articulated refuel & photonic charging umbilical arms flanking the deck
    const umbilicalL = new MeshBuilder();
    addArticulatedArm(umbilicalL, 0, 0, 0, 0.96, 0.88, 0.14, pal.chromeWhite, pal.obsidian, pal.holoCyan);

    const umbilicalR = new MeshBuilder();
    addArticulatedArm(umbilicalR, 0, 0, 0, 0.96, 0.88, 0.14, pal.chromeWhite, pal.obsidian, pal.holoCyan);

    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.14, 0, 0.08, 0.12, 0.28, 6, pal.obsidian);
    radar.addBeveledBox(0, 0.36, 0, 1.12, 0.14, 0.14, 0.03, pal.chromeWhite);
    radar.addBox(0, 0.36, 0.08, 0.92, 0.06, 0.05, pal.holoCyan);

    return makeNativeModel(
      'helipad',
      {
        body: makePart(body),
        liftDeck: makePart(liftDeck, [0, deckY + 0.14, 0]),
        workAir: makePart(workAir, [0, 0.14, 0], 'liftDeck'),
        umbilicalL: makePart(umbilicalL, [-2.45, y0 + 0.56, 0.15]),
        umbilicalR: makePart(umbilicalR, [2.45, y0 + 0.56, 0.15]),
        radar: makePart(radar, [-2.78, y0 + 2.16, -1.62]),
      },
      { w: 4, h: 3, faction: 'glassbone' }
    );
  })();

  // 4. repairbay (4x3) — Magnetic Nano-Cradle
  // Ref: docs/art-references/buildings/glassbone/05_factory_and_bays.png (bottom-right)
  const repairbay = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 3, pal);
    // Open magnetic nano-repair cradle deck + glowing cyan energy field tracks
    body.addBox(0, y0 + 0.05, 0, 6.25, 0.1, 4.35, pal.obsidianDeep);
    for (const sx of [-1.45, 0, 1.45]) {
      body.addBox(sx, y0 + 0.11, 0, 0.22, 0.04, 3.65, pal.holoCyan);
    }
    addDockRamp(body, 0, y0, 2.48, 2.45, 0.78, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');

    // 4 massive cantilevered ceramic-white gantry pylons framing the open bay (sheet 05 bottom-right!)
    for (const sx of [-2.85, 2.85]) {
      for (const sz of [-1.72, 1.72]) {
        body.addBeveledBox(sx, y0 + 1.38, sz, 0.58, 2.68, 0.64, 0.06, {
          ...pal.chromeWhite,
          rot: [0, 0, sx > 0 ? 0.14 : -0.14],
        });
        body.addBox(sx * 0.9, y0 + 1.45, sz, 0.16, 2.12, 0.24, pal.obsidian);
        body.addBox(sx * 0.86, y0 + 2.45, sz, 0.24, 0.34, 0.24, pal.holoCyan);
      }
      // Longitudinal overhead magnetic rail beams
      body.addBeveledBox(sx * 0.88, y0 + 2.62, 0, 0.36, 0.28, 3.85, 0.04, pal.obsidian);
      body.addBox(sx * 0.82, y0 + 2.62, 0, 0.12, 0.14, 3.62, pal.holoCyan);
    }
    // Twin transverse overhead drone-carrier beams supporting droneSlot0..5
    for (const sz of [-0.62, 0.62]) {
      body.addBeveledBox(0, y0 + 2.62, sz, 5.35, 0.24, 0.28, 0.04, pal.chromeWhite);
      body.addBox(0, y0 + 2.52, sz, 4.85, 0.08, 0.12, pal.holoCyan);
    }
    // Lateral diagnostic console module
    body.addBeveledBox(0, y0 + 0.56, -2.18, 2.35, 0.96, 0.68, 0.05, pal.obsidian);
    addWindowBank(body, 0, y0 + 0.68, -1.82, 1.82, 0.36, 0.08, 4, pal.stealthSlate, pal.holoCyan, 'x');

    // 6 docked Glassbone nanite repair micro-drones in 2 neat rows of 3 along overhead carrier beams
    const droneCoords: Array<[number, number]> = [
      [-1.42, -0.62],
      [0, -0.62],
      [1.42, -0.62],
      [-1.42, 0.62],
      [0, 0.62],
      [1.42, 0.62],
    ];
    const droneParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < droneCoords.length; i++) {
      const [dx, dz] = droneCoords[i];
      const dm = new MeshBuilder();
      addMicroDroneMesh(dm, 0, 0, 0, 1.28, pal.obsidian, pal.chromeWhite, pal.holoCyan);
      droneParts[`droneSlot${i}`] = makePart(dm, [dx, y0 + 2.18, dz]);
    }

    // Active nanite drone fabricator head
    const fabPrinter = new MeshBuilder();
    fabPrinter.addBeveledBox(0, 0, 0, 0.84, 0.28, 0.64, 0.04, pal.chromeWhite);
    fabPrinter.addBox(0, -0.22, 0, 0.24, 0.28, 0.24, pal.faction1);
    fabPrinter.addCone(0, -0.44, 0, 0.22, 0.24, 6, pal.holoIce);

    const crane = new MeshBuilder();
    crane.addBeveledBox(0, 0.1, 0.55, 0.22, 0.16, 1.56, 0.04, pal.chromeWhite);
    crane.addBox(0, 0.04, 1.28, 0.38, 0.12, 0.28, pal.holoCyan);

    return makeNativeModel(
      'repairbay',
      {
        body: makePart(body),
        ...droneParts,
        fabPrinter: makePart(fabPrinter, [0, y0 + 1.88, -1.68]),
        crane: makePart(crane, [2.52, y0 + 2.78, -1.52]),
      },
      { w: 4, h: 3, faction: 'glassbone' }
    );
  })();

  // 5. launchpad (4x4) — Mass-Driver Launchpad
  // Ref: docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png (far-left)
  // Preserves exact LAUNCHPAD_STACK clearances: center (0, 0.56, 0) clear, catchCarriage pivotY === 1.42,
  // chopstickL/R parented to catchCarriage with pivotY === 0.
  const launchpad = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 4, pal);
    // Stepped octagonal obsidian launch plinth rising cleanly to LAUNCHPAD_STACK.mountY (0.56)
    const plinthH = LAUNCHPAD_STACK.mountY - y0;
    body.addPrism(0, y0 + plinthH * 0.5, 0, 8, 2.25, 2.85, plinthH, pal.obsidian);
    body.addCylinder(0, LAUNCHPAD_STACK.mountY - 0.04, 0, 1.38, 1.48, 0.08, 12, pal.obsidianDeep);
    addHoloRingAssembly(body, 1.56, 8, 0.12, 0.06, pal.holoCyan, LAUNCHPAD_STACK.mountY + 0.01);
    // Forward flame-deflector trench channel along +Z (sheet 07 far-left!)
    body.addBox(0, y0 + 0.1, 2.38, 1.28, 0.18, 2.55, pal.obsidianDeep);
    for (const sx of [-0.74, 0.74]) {
      body.addBeveledBox(sx, y0 + 0.28, 2.38, 0.24, 0.44, 2.65, 0.04, pal.stealthSlate);
      body.addBox(sx, y0 + 0.52, 2.38, 0.1, 0.05, 2.45, pal.opticalGold);
    }
    // Split-blade obsidian Mass-Driver electromagnetic tower mast at z = -2.42 (clear of rocket center!)
    for (const sx of [-0.46, 0.46]) {
      body.addPrism(sx, y0 + 3.85, -2.42, 4, 0.28, 0.56, 7.5, {
        ...pal.obsidian,
        aspectX: 0.76,
        aspectZ: 1.32,
      });
      body.addBox(sx * 1.42, y0 + 3.65, -2.42, 0.12, 6.8, 0.22, pal.chromeWhite);
    }
    // Vertical glowing cyan linear-accelerator rail channel between the split tower blades
    body.addBox(0, y0 + 3.72, -2.14, 0.24, 6.95, 0.16, pal.holoCyan);
    body.addBox(0, y0 + 3.72, -2.02, 0.1, 6.75, 0.08, pal.holoIce);
    // Upper tower electromagnetic holo-ring collar
    addHoloRingAssembly(body, 1.04, 12, 0.08, 0.08, pal.holoCyan, y0 + 6.45);
    // Twin angled lateral magnetic field-stabilizer fins
    for (const sx of [-2.85, 2.85]) {
      addStealthFin(
        body,
        sx,
        y0 + 0.1,
        -0.65,
        0.38,
        3.25,
        0.92,
        0.16,
        sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        pal.stealthSlate,
        pal.faction1,
        pal.holoCyan
      );
    }
    // Mission telemetry cleanroom bunker at back-left front apron
    body.addBeveledBox(-2.55, y0 + 0.58, 2.45, 2.15, 1.05, 1.28, 0.07, pal.chromeWhite);
    addWindowBank(body, -2.55, y0 + 0.74, 1.8, 1.65, 0.26, 0.08, 4, pal.obsidian, pal.holoCyan, 'x');

    // Mechazilla electromagnetic catch carriage (exact LAUNCHPAD_STACK.carriagePivotY!)
    const catchCarriage = new MeshBuilder();
    catchCarriage.addBeveledBox(0, 0, -0.1, 1.44, 0.52, 0.68, 0.05, pal.obsidian);
    catchCarriage.addBox(0, 0, 0.24, 1.32, 0.18, 0.16, pal.holoCyan);
    catchCarriage.addBox(0, 0.28, -0.06, 1.12, 0.08, 0.42, pal.opticalGold);

    const chopstickL = new MeshBuilder();
    chopstickL.addBeveledBox(0, 0, 1.12, 0.24, 0.32, 2.28, 0.04, pal.chromeWhite);
    chopstickL.addBox(0.1, 0, 1.14, 0.1, 0.14, 2.08, pal.holoCyan);

    const chopstickR = new MeshBuilder();
    chopstickR.addBeveledBox(0, 0, 1.12, 0.24, 0.32, 2.28, 0.04, pal.chromeWhite);
    chopstickR.addBox(-0.1, 0, 1.14, 0.1, 0.14, 2.08, pal.holoCyan);

    // Rising laser-welding assembly halo (visible during building_rocket)
    const weldRing = new MeshBuilder();
    addHoloRingAssembly(weldRing, 1.18, 12, 0.1, 0.12, pal.holoCyan, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      weldRing.addBox(Math.cos(a) * 1.12, 0.04, Math.sin(a) * 1.12, 0.22, 0.18, 0.22, pal.chromeWhite);
      weldRing.addBox(Math.cos(a) * 0.96, 0.04, Math.sin(a) * 0.96, 0.12, 0.1, 0.12, pal.holoIce);
    }

    // Starshield cleanroom payload loading crane mounted on east tower shoulder
    const payloadCrane = new MeshBuilder();
    payloadCrane.addCylinder(0, 0, 0, 0.22, 0.26, 0.44, 6, pal.obsidian);
    payloadCrane.addBeveledBox(-0.82, 0.26, 0.82, 0.22, 0.2, 2.25, 0.04, {
      ...pal.chromeWhite,
      rot: [0, -0.78, 0],
    });
    payloadCrane.addBox(-1.48, 0.12, 1.48, 0.42, 0.28, 0.42, pal.faction1);
    payloadCrane.addBox(-1.48, -0.06, 1.48, 0.26, 0.14, 0.26, pal.holoCyan);

    // Quick-disconnect cryo/telemetry umbilical arm
    const umbilicalArm = new MeshBuilder();
    umbilicalArm.addBeveledBox(0.32, 0, 0.72, 0.18, 0.16, 1.56, 0.03, pal.stealthSlate);
    umbilicalArm.addBox(0.38, 0.08, 1.46, 0.26, 0.18, 0.22, pal.holoCyan);

    return makeNativeModel(
      'launchpad',
      {
        body: makePart(body),
        catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
        chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
        chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        weldRing: makePart(weldRing, [0, y0 + 0.56, 0]),
        payloadCrane: makePart(payloadCrane, [1.55, y0 + 5.15, -2.18]),
        umbilicalArm: makePart(umbilicalArm, [-0.62, y0 + 3.45, -2.02]),
      },
      { w: 4, h: 4, faction: 'glassbone' }
    );
  })();

  return {
    factory,
    droidbay,
    helipad,
    repairbay,
    launchpad,
  };
}
