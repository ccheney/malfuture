/**
 * Glassbone Collective — Tactical Defenses & Orbital Prism-Array Superweapon (8 buildings, nativeScale).
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/glassbone/01_style_anchor.png`
 *   - `docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png` (`superweapon`)
 *   - `docs/art-references/buildings/glassbone/08_walls_and_defenses.png` (`turret`, `sam`, `hive`, `emptower`, `obelisk`, `aegis_dome`, `sleeper`)
 *
 * Silhouettes follow sheet 08 & 07 while strictly unified to Glassbone's carbon-obsidian,
 * stealth-slate, ceramic chrome-white, optical-gold, and holo-cyan F-117 stealth grammar.
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import { addHoloRingAssembly, addRibbedArch, type BuildingBuilderContext } from '../primitives.js';
import {
  addFacetedButtressRing,
  addGlassboneBase,
  addLevCrystal,
  addStealthFin,
  type GlassbonePalette,
} from './palette.js';

export function buildGlassboneDefenses(
  ctx: BuildingBuilderContext,
  pal: GlassbonePalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // 1. turret (2x2) — Delta Rail-Sentry
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom-left)
  const turret = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);
    // Faceted hexagonal stealth armored bunker plinth
    body.addPrism(0, y0 + 0.44, 0, 6, 1.15, 1.56, 0.88, pal.obsidian);
    body.addPrism(0, y0 + 0.94, 0, 6, 0.92, 1.12, 0.16, pal.chromeWhite);
    body.addCylinder(0, y0 + 1.06, 0, 0.76, 0.84, 0.1, 10, pal.holoCyan);
    addFacetedButtressRing(body, 4, 1.38, y0 + 0.08, 0.96, 0.28, 0.48, 0.34, pal.stealthSlate, pal.faction1);

    // Swept F-117 delta stealth armored turret head (parent of barrelL, barrelR, ammoDrum)
    const head = new MeshBuilder();
    head.addPrism(0, 0.34, -0.06, 3, 0.56, 1.04, 0.62, { ...pal.obsidian, aspectX: 1.08, aspectZ: 1.35 });
    head.addBeveledBox(0, 0.56, -0.14, 0.78, 0.18, 1.08, 0.04, pal.chromeWhite);
    head.addBox(0, 0.52, 0.46, 0.34, 0.1, 0.1, pal.holoCyan);
    for (const sx of [-0.64, 0.64]) {
      head.addBeveledBox(sx, 0.32, -0.1, 0.18, 0.36, 0.96, 0.03, pal.faction1);
    }

    const makeRailBarrel = (side: -1 | 1): ModelPart<CpuMesh> => {
      const b = new MeshBuilder();
      b.addBeveledBox(0, 0.05, 0.72, 0.12, 0.12, 1.48, 0.02, pal.chromeWhite);
      b.addBeveledBox(0, -0.05, 0.72, 0.12, 0.08, 1.48, 0.02, pal.obsidian);
      b.addBox(0, 0, 0.76, 0.07, 0.06, 1.38, pal.holoCyan);
      return { mesh: b.build(), pivot: [side * 0.24, 0.36, 0.38], parent: 'turret' };
    };

    // Rotating rear hexagonal photonic capacitor ammo drum
    const ammoDrum = new MeshBuilder();
    ammoDrum.addCylinder(0, 0, 0, 0.26, 0.26, 0.48, 6, { ...pal.stealthSlate, axis: 'z' });
    ammoDrum.addCylinder(0, 0, 0, 0.16, 0.16, 0.52, 6, { ...pal.opticalGold, axis: 'z' });
    ammoDrum.addCylinder(0, 0, 0.12, 0.28, 0.28, 0.08, 6, { ...pal.holoCyan, axis: 'z' });

    return makeNativeModel(
      'turret',
      {
        body: makePart(body),
        turret: makePart(head, [0, y0 + 1.06, 0]),
        barrelL: makeRailBarrel(-1),
        barrelR: makeRailBarrel(1),
        ammoDrum: makePart(ammoDrum, [0, 0.36, -0.74], 'turret'),
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 2. sam (2x2) — Prism Vector-SAM
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom row, 2nd)
  const sam = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);
    body.addPrism(0, y0 + 0.42, 0, 6, 1.12, 1.54, 0.84, pal.obsidian);
    body.addPrism(0, y0 + 0.9, 0, 6, 0.84, 1.02, 0.16, pal.chromeWhite);
    addFacetedButtressRing(body, 4, 1.34, y0 + 0.1, 1.12, 0.28, 0.46, 0.3, pal.chromeWhite, pal.faction1, pal.holoCyan);

    // Azimuth yoke base (parent of launcherPod)
    const yoke = new MeshBuilder();
    yoke.addPrism(0, 0.24, -0.06, 6, 0.54, 0.72, 0.48, pal.obsidian);
    for (const sx of [-0.52, 0.52]) {
      yoke.addBeveledBox(sx, 0.44, -0.06, 0.18, 0.58, 0.54, 0.03, pal.stealthSlate);
    }
    // Central optical-lock tracking crest
    yoke.addBeveledBox(0, 0.64, -0.22, 0.32, 0.38, 0.34, 0.03, pal.chromeWhite);
    yoke.addBox(0, 0.68, -0.02, 0.22, 0.16, 0.08, pal.holoCyan);

    // Lotus-shrouded quad interceptor launcher pod (parented to turret; pitches upward!)
    const launcherPod = new MeshBuilder();
    launcherPod.addBeveledBox(0, 0, 0, 1.24, 0.82, 1.34, 0.06, pal.obsidian);
    launcherPod.addBox(0, 0.44, -0.04, 1.02, 0.1, 1.18, pal.chromeWhite);
    for (const sx of [-0.66, 0.66]) {
      launcherPod.addBox(sx, 0, -0.04, 0.12, 0.64, 1.16, pal.faction1);
    }
    launcherPod.addBox(0, 0, 0.68, 1.04, 0.62, 0.06, pal.recess);

    // 4 visible optical-lock interceptor missiles (hide sequentially while reloading!)
    const missileOffsets: Array<[number, number]> = [
      [-0.28, 0.16],
      [0.28, 0.16],
      [-0.28, -0.16],
      [0.28, -0.16],
    ];
    const missileParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < missileOffsets.length; i++) {
      const [mx, my] = missileOffsets[i];
      const mm = new MeshBuilder();
      mm.addCylinder(0, 0, 0.12, 0.09, 0.1, 0.88, 6, { ...pal.chromeWhite, axis: 'z' });
      mm.addCone(0, 0, 0.68, 0.09, 0.26, 6, { ...pal.holoIce, axis: 'z' });
      mm.addBox(0, 0, -0.22, 0.26, 0.04, 0.2, pal.faction1);
      mm.addBox(0, 0, -0.22, 0.04, 0.26, 0.2, pal.faction1);
      missileParts[`missile${i}`] = makePart(mm, [mx, my, 0.26], 'launcherPod');
    }

    return makeNativeModel(
      'sam',
      {
        body: makePart(body),
        turret: makePart(yoke, [0, y0 + 0.96, 0]),
        launcherPod: makePart(launcherPod, [0, 0.56, 0.06], 'turret'),
        ...missileParts,
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 3. hive (2x2) — VLS Honeycomb Deck
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom row, 3rd)
  const hive = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);
    // Stepped hexagonal obsidian VLS launch bastion
    body.addPrism(0, y0 + 0.44, 0, 6, 1.38, 1.72, 0.88, pal.obsidian);
    body.addPrism(0, y0 + 0.94, 0, 6, 1.18, 1.34, 0.14, pal.chromeWhite);
    addHoloRingAssembly(body, 1.24, 6, 0.08, 0.06, pal.holoCyan, y0 + 1.04);
    // 6 flush vertical honeycomb VLS micro-drone cells
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      body.addPrism(Math.cos(a) * 0.72, y0 + 1.06, Math.sin(a) * 0.72, 6, 0.2, 0.24, 0.16, pal.stealthSlate);
      body.addPrism(Math.cos(a) * 0.72, y0 + 1.15, Math.sin(a) * 0.72, 6, 0.14, 0.14, 0.05, pal.holoCyan);
    }
    // 4 sweeping outer obsidian/chrome containment ribs cradling the levitating drone matrix
    addFacetedButtressRing(
      body,
      4,
      1.36,
      y0 + 0.86,
      1.95,
      0.22,
      0.44,
      0.16,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );

    // Hinged stealth VLS launch bay shutter flipping open on sortie fire
    const cellHatches = new MeshBuilder();
    cellHatches.addBeveledBox(0, 0.06, 0.78, 1.54, 0.12, 1.54, 0.04, pal.obsidian);
    cellHatches.addBox(0, 0.14, 0.78, 1.18, 0.06, 1.18, pal.faction1);
    cellHatches.addBox(0, 0.16, 0.78, 0.72, 0.04, 0.12, pal.holoCyan);

    // Floating honeycomb micro-drone reserve matrix core
    const reserveCore = new MeshBuilder();
    reserveCore.addPrism(0, 0, 0, 6, 0.48, 0.48, 0.82, pal.obsidian);
    addHoloRingAssembly(reserveCore, 0.56, 6, 0.06, 0.08, pal.holoCyan, -0.22);
    addHoloRingAssembly(reserveCore, 0.56, 6, 0.06, 0.08, pal.holoIce, 0.22);
    addLevCrystal(reserveCore, 0, 0, 0, 0.28, 1.15, 6, pal.holoCyan, pal.holoIce);

    const beacon = new MeshBuilder();
    addLevCrystal(beacon, 0, 0.22, 0, 0.16, 0.44, 4, pal.holoCyan, pal.holoBeacon);

    return makeNativeModel(
      'hive',
      {
        body: makePart(body),
        cellHatches: makePart(cellHatches, [0, y0 + 1.04, -0.78]),
        reserveCore: makePart(reserveCore, [0, y0 + 1.76, 0]),
        beacon: makePart(beacon, [0, y0 + 2.74, 0]),
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 4. emptower (2x2) — Obsidian Halo-Pylon
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom row, 4th)
  const emptower = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);
    body.addPrism(0, y0 + 0.4, 0, 8, 1.24, 1.62, 0.8, pal.obsidian);
    addFacetedButtressRing(body, 4, 1.32, y0 + 0.14, 1.24, 0.26, 0.52, 0.28, pal.chromeWhite, pal.faction1);
    // Twin tall split-fork obsidian & ceramic arc prongs framing central phase-null canyon
    for (const sx of [-0.62, 0.62]) {
      body.addBeveledBox(sx, y0 + 1.98, 0, 0.26, 2.95, 0.62, 0.05, {
        ...pal.obsidian,
        rot: [0, 0, sx > 0 ? 0.09 : -0.09],
      });
      body.addBox(sx * 1.18, y0 + 1.92, 0, 0.12, 2.55, 0.34, {
        ...pal.chromeWhite,
        rot: [0, 0, sx > 0 ? 0.09 : -0.09],
      });
      body.addBox(sx * 0.78, y0 + 2.08, 0, 0.08, 2.25, 0.16, {
        ...pal.holoCyan,
        rot: [0, 0, sx > 0 ? 0.09 : -0.09],
      });
    }

    // Spinning central phase-null emitter needle
    const spire = new MeshBuilder();
    spire.addCylinder(0, 0, 0, 0.14, 0.24, 2.45, 6, pal.holoCyan);
    spire.addCylinder(0, 0.12, 0, 0.08, 0.1, 2.75, 6, pal.holoIce);

    // Counter-rotating concentric EMP charge halos
    const chargeRing1 = new MeshBuilder();
    addHoloRingAssembly(chargeRing1, 1.06, 12, 0.09, 0.1, pal.holoCyan, 0);

    const chargeRing2 = new MeshBuilder();
    addHoloRingAssembly(chargeRing2, 0.74, 10, 0.08, 0.09, pal.goldGlow, 0);
    addHoloRingAssembly(chargeRing2, 0.54, 8, 0.06, 0.07, pal.holoIce, 0.26);

    const crystal = new MeshBuilder();
    addLevCrystal(crystal, 0, 0.34, 0, 0.28, 0.82, 6, pal.holoCyan, pal.holoIce);

    return makeNativeModel(
      'emptower',
      {
        body: makePart(body),
        spire: makePart(spire, [0, y0 + 2.02, 0]),
        chargeRing1: makePart(chargeRing1, [0, y0 + 2.45, 0]),
        chargeRing2: makePart(chargeRing2, [0, y0 + 3.05, 0]),
        crystal: makePart(crystal, [0, y0 + 3.48, 0]),
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 5. obelisk (2x2) — Split-Prism Spire
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom row, 5th)
  const obelisk = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);
    body.addPrism(0, y0 + 0.42, 0, 6, 1.28, 1.66, 0.84, pal.obsidian);
    addFacetedButtressRing(body, 4, 1.38, y0 + 0.12, 1.32, 0.3, 0.54, 0.32, pal.chromeWhite, pal.opticalGold);
    // Iconic tall split-prong obsidian monolith prism blades (sheet 08 obelisk!)
    for (const sx of [-0.46, 0.46]) {
      body.addPrism(sx, y0 + 2.08, 0, 4, 0.18, 0.54, 3.28, {
        ...pal.obsidian,
        aspectX: 0.74,
        aspectZ: 1.36,
      });
      body.addBox(sx * 1.38, y0 + 1.88, 0, 0.1, 2.65, 0.22, pal.chromeWhite);
      body.addBox(sx * 0.62, y0 + 2.15, 0, 0.08, 2.55, 0.18, pal.holoCyan);
    }
    body.addBox(0, y0 + 1.88, 0, 0.12, 2.72, 0.12, pal.holoIce);

    // Levitating high-energy Split-Prism focal crystal
    const crystal = new MeshBuilder();
    addLevCrystal(crystal, 0, 0.36, 0, 0.34, 1.06, 6, pal.holoCyan, pal.holoIce);

    // 4 articulated ceramic/cyan focus petals that flare open during charge-up
    const petalParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI * 0.5);
      const pm = new MeshBuilder();
      pm.addBeveledBox(0, 0.58, 0, 0.22, 1.18, 0.14, 0.03, pal.chromeWhite);
      pm.addBox(0, 0.62, -0.08, 0.12, 0.94, 0.05, pal.holoCyan);
      petalParts[`focusPetal${i}`] = makePart(pm, [Math.cos(a) * 0.84, y0 + 2.18, Math.sin(a) * 0.84]);
    }

    return makeNativeModel(
      'obelisk',
      {
        body: makePart(body),
        crystal: makePart(crystal, [0, y0 + 3.12, 0]),
        ...petalParts,
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 5b. artillery (2x2) — Refractor Mortar-Spire
  // Faceted obsidian/crystal gimbal pedestal, floating resonant prism rings, elevated crystalline plasma-mortar barrel.
  const artillery = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 2, pal);

    // Faceted obsidian & ceramic gimbal pedestal with cyan condenser ring
    body.addPrism(0, y0 + 0.42, 0, 6, 1.24, 1.62, 0.84, pal.obsidian);
    body.addPrism(0, y0 + 0.92, 0, 6, 0.96, 1.18, 0.18, pal.chromeWhite);
    body.addCylinder(0, y0 + 1.06, 0, 0.82, 0.9, 0.12, 10, pal.holoCyan);
    addHoloRingAssembly(body, 1.08, 6, 0.08, 0.08, pal.opticalGold, y0 + 0.98);
    // 4 swept stealth anchor fins anchoring the pedestal to the pad corners
    addFacetedButtressRing(
      body,
      4,
      1.36,
      y0 + 0.08,
      1.18,
      0.28,
      0.52,
      0.34,
      pal.stealthSlate,
      pal.faction1,
      pal.holoCyan
    );

    // Floating resonant holo-cyan & optical-gold prism ring hovering around the gimbal waist
    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 1.28, 8, 0.08, 0.1, pal.holoCyan, 0);
    addHoloRingAssembly(ring, 1.12, 6, 0.06, 0.07, pal.opticalGold, 0.16);

    // Rotating stealth F-117 faceted gimbal yoke (`turret`)
    const yoke = new MeshBuilder();
    yoke.addPrism(0, 0.22, 0, 6, 0.72, 0.86, 0.44, pal.obsidian);
    // Swept angular obsidian & ceramic trunnion cheek fins
    for (const sx of [-0.58, 0.58]) {
      yoke.addBeveledBox(sx, 0.68, -0.06, 0.22, 0.96, 1.04, 0.04, pal.obsidian);
      yoke.addBox(sx * 1.14, 0.68, -0.08, 0.1, 0.76, 0.72, pal.chromeWhite);
      yoke.addBox(sx * 0.82, 0.78, 0.24, 0.08, 0.44, 0.18, pal.holoCyan);
    }
    // Rear photonic counterweight prism crest + optical ballistic sensor
    yoke.addBeveledBox(0, 0.54, -0.68, 0.86, 0.52, 0.56, 0.05, pal.stealthSlate);
    yoke.addBox(0, 0.84, -0.64, 0.52, 0.12, 0.42, pal.faction1);
    addLevCrystal(yoke, 0, 1.22, -0.46, 0.16, 0.48, 6, pal.holoCyan, pal.holoIce);

    // Elevated crystalline plasma-mortar barrel (`barrel`, parent = turret)
    const barrelRaw = new MeshBuilder();
    // Faceted photonic breech chamber
    barrelRaw.addBeveledBox(0, 0.04, -0.26, 0.58, 0.54, 0.96, 0.06, pal.obsidian);
    barrelRaw.addBox(0, 0.08, -0.76, 0.34, 0.28, 0.1, pal.holoIce);
    // Split twin ceramic accelerator rails cradling a blazing central plasma-mortar core
    for (const sx of [-0.22, 0.22]) {
      barrelRaw.addBeveledBox(sx, 0.04, 1.18, 0.16, 0.28, 2.38, 0.03, pal.chromeWhite);
      barrelRaw.addBox(sx * 1.38, 0.04, 1.08, 0.06, 0.18, 2.12, pal.obsidian);
    }
    barrelRaw.addCylinder(0, 0.04, 1.14, 0.14, 0.18, 2.34, 8, { ...pal.holoCyan, axis: 'z' });
    barrelRaw.addCylinder(0, 0.04, 1.22, 0.08, 0.1, 2.48, 6, { ...pal.holoIce, axis: 'z' });
    // 3 concentric hexagonal optical-gold resonant focusing collars along the mortar barrel
    for (const bz of [0.58, 1.32, 2.04]) {
      barrelRaw.addPrism(0, 0.04, bz, 6, 0.36 - bz * 0.04, 0.36 - bz * 0.04, 0.14, { ...pal.opticalGold, axis: 'z' });
    }
    // Flared crystalline split-prism mortar muzzle
    barrelRaw.addBeveledBox(0, 0.26, 2.34, 0.28, 0.12, 0.42, 0.02, pal.obsidian);
    barrelRaw.addBeveledBox(0, -0.18, 2.34, 0.28, 0.12, 0.42, 0.02, pal.obsidian);
    barrelRaw.addCylinder(0, 0.04, 2.52, 0.15, 0.15, 0.1, 6, { ...pal.holoIce, axis: 'z' });

    const barrel = new MeshBuilder();
    barrel.merge(barrelRaw, 0, 0, 0, -0.46, 0, 0);

    return makeNativeModel(
      'artillery',
      {
        body: makePart(body),
        ring: makePart(ring, [0, y0 + 1.24, 0]),
        turret: makePart(yoke, [0, y0 + 1.06, 0]),
        barrel: makePart(barrel, [0, 0.88, 0.12], 'turret'),
      },
      { w: 2, h: 2, faction: 'glassbone' }
    );
  })();

  // 6. aegis_dome (3x3) — Prism Lattice-Dome
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom row, 6th)
  const aegis_dome = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 3, pal);
    // Broad octagonal obsidian shield-field generator foundation
    body.addPrism(0, y0 + 0.38, 0, 8, 2.08, 2.56, 0.76, pal.obsidian);
    body.addPrism(0, y0 + 0.84, 0, 8, 1.65, 1.92, 0.18, pal.stealthSlate);
    addHoloRingAssembly(body, 1.72, 8, 0.1, 0.08, pal.holoCyan, y0 + 0.96);
    // Intersecting vaulted ceramic lattice dome ribs framing the refractive barrier core
    addRibbedArch(body, 0, y0 + 0.88, 0, 3.35, 2.65, 0.22, pal.chromeWhite, pal.holoCyan);
    const zArch = new MeshBuilder();
    addRibbedArch(zArch, 0, 0, 0, 3.35, 2.65, 0.22, pal.chromeWhite, pal.holoCyan);
    body.merge(zArch, 0, y0 + 0.88, 0, 0, Math.PI * 0.5, 0);
    // Crown keystone halo uniting the lattice arches
    addHoloRingAssembly(body, 0.68, 8, 0.09, 0.1, pal.opticalGold, y0 + 3.52);

    // Levitating refractive shield barrier core orb/diamond
    const shieldCore = new MeshBuilder();
    addLevCrystal(shieldCore, 0, 0, 0, 0.58, 1.32, 8, pal.holoCyan, pal.holoIce);
    addHoloRingAssembly(shieldCore, 0.82, 10, 0.07, 0.08, pal.holoIce, 0);

    // 4 corner telescoping field projector pylons (projectorPylon0..3)
    const pylonParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const pm = new MeshBuilder();
      pm.addPrism(0, 0.58, 0, 4, 0.2, 0.36, 1.16, pal.obsidian);
      pm.addBox(0, 0.64, 0, 0.16, 0.96, 0.34, pal.chromeWhite);
      addLevCrystal(pm, 0, 1.44, 0, 0.18, 0.48, 6, pal.holoCyan, pal.holoIce);
      pylonParts[`projectorPylon${i}`] = makePart(pm, [Math.cos(a) * 2.02, y0 + 0.42, Math.sin(a) * 2.02]);
    }

    return makeNativeModel(
      'aegis_dome',
      {
        body: makePart(body),
        shieldCore: makePart(shieldCore, [0, y0 + 2.25, 0]),
        ...pylonParts,
      },
      { w: 3, h: 3, faction: 'glassbone' }
    );
  })();

  // 7. sleeper (1x1) — Cloaked Shard-Cache
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (bottom-right)
  const sleeper = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 1, 1, pal, false);
    // Low flush subterranean stealth cache rim + recessed dark interior pit
    body.addBeveledBox(0, y0 + 0.05, 0, 1.56, 0.1, 1.56, 0.03, pal.obsidian);
    body.addBox(0, y0 + 0.04, 0, 1.18, 0.06, 1.18, pal.obsidianDeep);
    body.addBox(0, y0 + 0.11, 0.72, 1.32, 0.03, 0.06, pal.opticalGold);
    body.addBox(0, y0 + 0.11, -0.72, 1.32, 0.03, 0.06, pal.opticalGold);

    // Flush square stealth hatch lid hinged along rear (-Z) edge (flips up/back when sprung!)
    const camouflageLid = new MeshBuilder();
    camouflageLid.addBeveledBox(0, 0.06, 0.68, 1.38, 0.12, 1.38, 0.03, pal.stealthSlate);
    camouflageLid.addBox(0, 0.13, 0.68, 0.96, 0.03, 0.96, pal.obsidian);
    camouflageLid.addBox(0, 0.145, 0.68, 0.56, 0.02, 0.08, pal.holoDim);
    camouflageLid.addBox(0, 0.145, 0.68, 0.08, 0.02, 0.56, pal.holoDim);

    // Pop-up stealth ambush shard turret (hidden when concealed; rises & tracks when sprung!)
    const popTurret = new MeshBuilder();
    popTurret.addPrism(0, 0.18, 0, 6, 0.34, 0.44, 0.36, pal.obsidian);
    popTurret.addPrism(0, 0.44, -0.04, 3, 0.28, 0.48, 0.34, { ...pal.chromeWhite, aspectX: 1.0, aspectZ: 1.25 });
    popTurret.addBox(0, 0.48, 0.24, 0.22, 0.09, 0.08, pal.holoCyan);

    const makePopBarrel = (side: -1 | 1): ModelPart<CpuMesh> => {
      const b = new MeshBuilder();
      b.addBox(0, 0, 0.38, 0.08, 0.09, 0.76, pal.obsidian);
      b.addBox(0, 0.04, 0.42, 0.04, 0.04, 0.68, pal.holoIce);
      return { mesh: b.build(), pivot: [side * 0.18, 0.42, 0.18], parent: 'popTurret' };
    };

    return makeNativeModel(
      'sleeper',
      {
        body: makePart(body),
        camouflageLid: makePart(camouflageLid, [0, y0 + 0.08, -0.68]),
        popTurret: makePart(popTurret, [0, y0 + 0.24, 0]),
        barrelL: makePopBarrel(-1),
        barrelR: makePopBarrel(1),
      },
      { w: 1, h: 1, faction: 'glassbone' }
    );
  })();

  // 8. superweapon (5x4) — Orbital Prism-Array
  // Ref: docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png (bottom-center)
  const superweapon = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 5, 4, pal);
    // Monumental stepped octagonal carbon-obsidian bastion + glowing photonic lens well
    body.addPrism(0, y0 + 0.48, 0, 8, 2.75, 3.45, 0.96, pal.obsidian);
    body.addPrism(0, y0 + 1.06, 0, 8, 2.15, 2.52, 0.24, pal.stealthSlate);
    body.addCylinder(0, y0 + 1.24, 0, 1.48, 1.62, 0.16, 12, pal.holoCyan);
    addHoloRingAssembly(body, 1.78, 12, 0.12, 0.1, pal.opticalGold, y0 + 1.28);
    // 4 massive sweeping inward-curved ceramic-white orbital accelerator fins (sheet 07 bottom-center!)
    addFacetedButtressRing(
      body,
      4,
      2.65,
      y0 + 0.42,
      3.95,
      0.52,
      1.18,
      0.26,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    // Flanking photonic power converter wings filling the 5x4 rectangular apron cleanly
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 3.65, y0 + 0.62, 0, 1.56, 1.12, 3.45, 0.08, pal.obsidian);
      body.addBeveledBox(sx * 3.65, y0 + 1.24, 0, 1.24, 0.18, 2.95, 0.05, pal.chromeWhite);
      body.addBox(sx * 4.44, y0 + 0.66, 0, 0.1, 0.48, 2.25, pal.holoCyan);
    }

    // Rotating orbital gimbal base (parent of elevationCradle)
    const swTurret = new MeshBuilder();
    swTurret.addPrism(0, 0.24, 0, 8, 1.28, 1.46, 0.48, pal.obsidian);
    for (const sx of [-0.94, 0.94]) {
      swTurret.addBeveledBox(sx, 0.72, -0.1, 0.34, 1.08, 1.18, 0.05, pal.chromeWhite);
      swTurret.addBox(sx * 1.12, 0.72, -0.1, 0.12, 0.78, 0.68, pal.faction1);
    }

    // Pitching orbital prism accelerator cradle (parent of recoilSled; -rx pitches UP toward orbit!)
    const elevationCradle = new MeshBuilder();
    elevationCradle.addBeveledBox(0, 0, 0.15, 1.48, 0.68, 2.25, 0.07, pal.obsidian);
    for (const sx of [-0.58, 0.58]) {
      elevationCradle.addBeveledBox(sx, 0.12, 1.38, 0.26, 0.44, 2.45, 0.04, pal.chromeWhite);
      elevationCradle.addBox(sx * 0.76, 0.12, 1.42, 0.1, 0.24, 2.25, pal.holoCyan);
    }
    addHoloRingAssembly(elevationCradle, 0.78, 10, 0.08, 0.09, pal.goldGlow, 0.46);

    // Recoiling central prism focal lens & accelerator rails (parented to elevationCradle)
    const recoilSled = new MeshBuilder();
    recoilSled.addBeveledBox(0, 0, 0.72, 0.48, 0.32, 2.55, 0.04, pal.stealthSlate);
    recoilSled.addCylinder(0, 0, 0.92, 0.2, 0.26, 2.65, 8, { ...pal.holoCyan, axis: 'z' });
    addLevCrystal(recoilSled, 0, 0.38, 1.85, 0.38, 1.12, 6, pal.holoCyan, pal.holoIce);

    // Post-fire dorsal cryo-cooling louver bank
    const heatVents = new MeshBuilder();
    for (const sx of [-1.28, -0.44, 0.44, 1.28]) {
      heatVents.addBeveledBox(sx, 0.08, 0, 0.68, 0.14, 0.86, 0.03, pal.chromeWhite);
      heatVents.addBox(sx, 0.02, 0, 0.52, 0.06, 0.66, pal.holoCyan);
    }

    // 4 outer sequential photonic capacitor crystal banks (capBank0..3 scale with 25/50/75/100% charge!)
    const capCoords: Array<[number, number]> = [
      [-3.52, -2.25],
      [3.52, -2.25],
      [-3.52, 2.25],
      [3.52, 2.25],
    ];
    const capParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < capCoords.length; i++) {
      const [cx, cz] = capCoords[i];
      const cm = new MeshBuilder();
      cm.addPrism(0, 0.52, 0, 6, 0.44, 0.58, 1.04, pal.obsidian);
      cm.addPrism(0, 1.32, 0, 6, 0.32, 0.4, 0.72, pal.holoCyan);
      cm.addPrism(0, 1.82, 0, 6, 0.04, 0.32, 0.36, pal.holoIce);
      addStealthFin(cm, 0, 0.15, 0.44, 0.16, 1.28, 0.28, 0.18, 0, pal.chromeWhite, pal.opticalGold);
      capParts[`capBank${i}`] = makePart(cm, [cx, y0 + 0.14, cz]);
    }

    return makeNativeModel(
      'superweapon',
      {
        body: makePart(body),
        turret: makePart(swTurret, [0, y0 + 1.26, 0]),
        elevationCradle: makePart(elevationCradle, [0, 0.78, 0], 'turret'),
        recoilSled: makePart(recoilSled, [0, 0.12, 0.32], 'elevationCradle'),
        heatVents: makePart(heatVents, [0, y0 + 1.36, -2.18]),
        ...capParts,
      },
      { w: 5, h: 4, faction: 'glassbone' }
    );
  })();

  return {
    turret,
    sam,
    hive,
    emptower,
    obelisk,
    artillery,
    aegis_dome,
    sleeper,
    superweapon,
  };
}
