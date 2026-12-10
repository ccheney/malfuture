/**
 * Chitin Covenant — Tactical Bio-Defenses & Catalyst Hive-Cathedral Superweapon
 * (8 native full-footprint buildings).
 *
 * Authoritative Google Nano Banana 3 Art References:
 *   - `docs/art-references/buildings/chitin/07_orbital_tech_wonder.png` (`superweapon`)
 *   - `docs/art-references/buildings/chitin/08_walls_and_defenses.png`  (`turret`, `sam`, `hive`, `emptower`, `obelisk`, `aegis_dome`, `sleeper`)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import { addHoloRingAssembly, addPipeRun, type BuildingBuilderContext } from '../primitives.js';
import {
  CHITIN_ACID_CRYSTALS,
  addCarapaceButtressLeg,
  addChitinPad,
  addCurvedClaw,
  addDigestiveMaw,
  addOrchidBioSac,
  addVertebraRibArch,
  type ChitinPalette,
} from './palette.js';

export function buildChitinDefenseBuildings(
  ctx: BuildingBuilderContext,
  pal: ChitinPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // ---------------------------------------------------------------------------
  // 1. turret (2x2): Beetle Plasma-Nest
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-1st)
  // ---------------------------------------------------------------------------
  const turret = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, false);

    // 4-clawed armored root-pedestal cradling a pulsing acid-chartreuse plasma throat sac
    body.addPrism(0, y0 + 0.36, 0, 7, 1.02, 1.38, 0.72, pal.carapace);
    addOrchidBioSac(body, 0, y0 + 0.78, 0, 0.64, 0.52, 0.64, pal, pal.acidGlow, pal.chitinPlate);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      addCarapaceButtressLeg(body, Math.cos(a) * 0.92, y0, Math.sin(a) * 0.92, a, 0.88, 0.95, 0.26, pal, pal.faction1);
    }

    // Hunched segmented beetle-head plasma turret (`turret`, parent of `barrelL`, `barrelR`, `ammoDrum`)
    const head = new MeshBuilder();
    head.addPrism(0, 0.38, -0.1, 6, 0.62, 0.84, 0.68, { ...pal.carapace, aspectZ: 1.35 });
    head.addPrism(0, 0.68, -0.18, 6, 0.44, 0.66, 0.34, { ...pal.chitinPlate, aspectZ: 1.38 });
    head.addPrism(0, 0.86, -0.22, 5, 0.22, 0.38, 0.24, pal.faction1);
    for (const sx of [-1, 1]) {
      // Fierce curved beetle mandibles framing the barrels
      head.addBox(sx * 0.66, 0.34, 0.26, 0.18, 0.28, 0.88, { ...pal.bioBone, rot: [0, -sx * 0.22, 0] });
      head.addCone(sx * 0.56, 0.32, 0.82, 0.1, 0.42, 4, { ...pal.bioBoneLight, rot: [1.5, -sx * 0.38, 0] });
    }
    head.addBox(0, 0.42, 0.52, 0.52, 0.32, 0.16, pal.acidCore);

    const makeBioBarrel = (side: -1 | 1) => {
      const mb = new MeshBuilder();
      mb.addPrism(0, 0, 0.38, 6, 0.09, 0.16, 0.88, { ...pal.chitinPlate, axis: 'z' });
      mb.addBox(0, 0.05, 0.56, 0.08, 0.08, 0.58, pal.acidGlow);
      mb.addCone(side * 0.05, -0.04, 0.88, 0.08, 0.28, 5, { ...pal.bioBoneLight, axis: 'z' });
      return mb;
    };
    const barrelL = makeBioBarrel(-1);
    const barrelR = makeBioBarrel(1);

    const ammoDrum = new MeshBuilder();
    ammoDrum.addCylinder(0, 0, 0, 0.34, 0.34, 0.44, 7, { ...pal.membraneGlow, axis: 'z' });
    ammoDrum.addCylinder(0, 0, 0, 0.38, 0.38, 0.14, 7, { ...pal.bioBone, axis: 'z' });

    return makeNativeModel(
      'turret',
      {
        body: makePart(body),
        turret: makePart(head, [0, y0 + 1.12, 0]),
        barrelL: makePart(barrelL, [-0.34, 0.38, 0.46], 'turret'),
        barrelR: makePart(barrelR, [0.34, 0.38, 0.46], 'turret'),
        ammoDrum: makePart(ammoDrum, [0, 0.34, -0.78], 'turret'),
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 2. sam (2x2): Spore-Flak Nest
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-2nd)
  // ---------------------------------------------------------------------------
  const sam = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, false);

    // Rooted organic spore-bulb base with 6 gripping bio-bone spurs
    body.addPrism(0, y0 + 0.36, 0, 7, 1.08, 1.44, 0.72, pal.carapace);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        body,
        Math.cos(a) * 1.38,
        y0 + 0.08,
        Math.sin(a) * 1.38,
        a,
        0.88,
        -0.26,
        0.24,
        pal.chitinPlate,
        pal.bioBoneLight
      );
    }

    // Rotating armored carapace turret base (`turret`, parent of `launcherPod`)
    const turretPart = new MeshBuilder();
    turretPart.addPrism(0, 0.26, 0, 7, 0.86, 1.02, 0.52, pal.chitinPlate);
    turretPart.addBox(0, 0.36, -0.58, 0.54, 0.32, 0.36, pal.faction1);

    // Clustered 4-tube organic ribbed spore-pod sac launcher (`launcherPod`, parent of `missile0..3`)
    const launcherPod = new MeshBuilder();
    const tubeCoords: Array<[number, number]> = [
      [-0.36, 0.28],
      [0.36, 0.28],
      [-0.36, -0.24],
      [0.36, -0.24],
    ];
    for (const [tx, ty] of tubeCoords) {
      launcherPod.addPrism(tx, ty, 0.24, 6, 0.24, 0.32, 1.18, { ...pal.carapace, axis: 'z' });
      launcherPod.addPrism(tx, ty, 0.78, 6, 0.28, 0.25, 0.18, { ...pal.bioBone, axis: 'z' });
      launcherPod.addBox(tx, ty + 0.24, 0.24, 0.1, 0.08, 0.65, pal.orchidGlow);
    }

    const missileParts: Record<string, ReturnType<typeof makePart>> = {};
    for (let i = 0; i < 4; i++) {
      const [tx, ty] = tubeCoords[i];
      const mmb = new MeshBuilder();
      mmb.addPrism(0, 0, 0.14, 6, 0.13, 0.17, 0.44, { ...pal.acidGlow, axis: 'z' });
      mmb.addCone(0, 0, 0.46, 0.15, 0.3, 6, { ...pal.acidCore, axis: 'z' });
      missileParts[`missile${i}`] = makePart(mmb, [tx, ty, 0.78], 'launcherPod');
    }

    return makeNativeModel(
      'sam',
      {
        body: makePart(body),
        turret: makePart(turretPart, [0, y0 + 0.72, 0]),
        launcherPod: makePart(launcherPod, [0, 0.58, 0.05], 'turret'),
        ...missileParts,
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 3. hive (2x2): Brood-Mound Hive
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-3rd)
  // ---------------------------------------------------------------------------
  const hive = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, true, 501);

    // Terraced dark-violet & bio-bone honeycomb brood mound with recessed locust launch cells
    body.addPrism(0, y0 + 0.48, 0, 7, 1.48, 1.78, 0.96, pal.carapace);
    body.addPrism(0, y0 + 1.18, 0, 7, 1.08, 1.46, 0.56, pal.bioBoneDark);
    // 6 angled hexagonal honeycomb launch pores around the mound flank
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      body.addPrism(ca * 1.12, y0 + 0.88, sa * 1.12, 6, 0.28, 0.34, 0.48, {
        ...pal.chitinPlate,
        rot: [-0.52, -a + Math.PI * 0.5, 0],
      });
      body.addCylinder(ca * 1.24, y0 + 0.98, sa * 1.24, 0.18, 0.18, 0.1, 6, {
        ...(i % 2 === 0 ? pal.acidGlow : pal.orchidGlow),
        rot: [-0.52, -a + Math.PI * 0.5, 0],
      });
      // Lower brooding egg nodules
      body.addPrism(ca * 1.44, y0 + 0.34, sa * 1.44, 6, 0.2, 0.28, 0.36, pal.bioBone);
    }

    // Hinged dorsal brood-cell carapace hatch (`cellHatches`, flips open when launching sorties!)
    const cellHatches = new MeshBuilder();
    cellHatches.addPrism(0, 0.14, 0.58, 6, 0.66, 0.94, 0.32, pal.carapace);
    cellHatches.addPrism(0, 0.32, 0.58, 6, 0.42, 0.64, 0.18, pal.faction1);
    for (const sx of [-0.42, 0.42]) {
      cellHatches.addCone(sx, 0.36, 0.68, 0.11, 0.36, 5, pal.bioBoneLight);
    }

    // Spinning luminous chartreuse-and-orchid locust swarm reserve heart (`reserveCore`)
    const reserveCore = new MeshBuilder();
    addOrchidBioSac(reserveCore, 0, 0, 0, 0.62, 0.56, 0.62, pal, pal.acidGlow, pal.orchidGlow);

    // Pheromone lure spire (`beacon`)
    const beacon = new MeshBuilder();
    beacon.addCone(0, 0.26, 0, 0.18, 0.56, 6, pal.acidPulse);

    return makeNativeModel(
      'hive',
      {
        body: makePart(body),
        cellHatches: makePart(cellHatches, [0, y0 + 1.46, -0.58]),
        reserveCore: makePart(reserveCore, [0, y0 + 1.38, 0]),
        beacon: makePart(beacon, [0, y0 + 2.08, 0]),
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 4. emptower (2x2): Bio-Conduit Spire
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-4th)
  // ---------------------------------------------------------------------------
  const emptower = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, false);

    // Splayed 6-root armored carapace base supporting tall segmented calcified bone-vertebra column
    body.addPrism(0, y0 + 0.42, 0, 6, 0.88, 1.36, 0.84, pal.carapace);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCarapaceButtressLeg(body, Math.cos(a) * 0.82, y0, Math.sin(a) * 0.82, a, 0.88, 0.96, 0.22, pal, pal.faction1);
    }
    // Segmented spinal vertebra stalk rising high
    for (let v = 0; v < 5; v++) {
      const vy = y0 + 0.98 + v * 0.42;
      body.addPrism(0, vy, 0, 6, 0.34, 0.42, 0.34, v % 2 === 0 ? pal.bioBone : pal.chitinPlate);
      body.addCylinder(0, vy + 0.18, 0, 0.26, 0.26, 0.08, 6, pal.orchidGlow);
    }
    // Twin luminous synapse ganglia bulbs flanking the upper head + arching bio-nerve filaments
    for (const sx of [-1, 1]) {
      addOrchidBioSac(body, sx * 0.56, y0 + 3.18, 0, 0.42, 0.42, 0.42, pal, pal.acidGlow, pal.bioBone);
      addPipeRun(
        body,
        [
          [sx * 0.72, y0 + 0.62, 0],
          [sx * 0.88, y0 + 1.95, 0],
          [sx * 0.56, y0 + 2.86, 0],
        ],
        0.075,
        pal.bioBoneDark,
        pal.orchidGlow
      );
    }

    // Forked calcified bio-static crown antenna (`spire`)
    const spire = new MeshBuilder();
    spire.addCone(0, 0.65, 0, 0.18, 1.32, 5, pal.bioBoneLight);
    for (const sx of [-1, 1]) {
      spire.addCone(sx * 0.26, 0.42, 0, 0.1, 0.78, 4, { ...pal.bioBone, rot: [0, 0, -sx * 0.35] });
    }

    // Counter-rotating bio-static discharge rings (`chargeRing1`, `chargeRing2`) + focal core (`crystal`)
    const chargeRing1 = new MeshBuilder();
    addHoloRingAssembly(chargeRing1, 1.12, 8, 0.09, 0.1, pal.acidGlow, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      chargeRing1.addCone(Math.cos(a) * 1.12, 0.14, Math.sin(a) * 1.12, 0.08, 0.28, 4, pal.acidCore);
    }

    const chargeRing2 = new MeshBuilder();
    addHoloRingAssembly(chargeRing2, 0.82, 8, 0.08, 0.09, pal.orchidPulse, 0);

    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.22, 0, 6, 0.28, 0.12, 0.44, { ...pal.orchidGlow, capTop: false });
    crystal.addPrism(0, 0.62, 0, 6, 0, 0.28, 0.42, { ...pal.acidCore, capBottom: false });

    return makeNativeModel(
      'emptower',
      {
        body: makePart(body),
        spire: makePart(spire, [0, y0 + 3.45, 0]),
        chargeRing1: makePart(chargeRing1, [0, y0 + 2.55, 0]),
        chargeRing2: makePart(chargeRing2, [0, y0 + 3.18, 0]),
        crystal: makePart(crystal, [0, y0 + 3.48, 0]),
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 5. obelisk (2x2): Four-Fang Crystal Spire
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-5th)
  // ---------------------------------------------------------------------------
  const obelisk = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, true, 521);

    // Armored carapace root base + curved segmented scorpion-tail spire arching skyward
    body.addPrism(0, y0 + 0.44, 0, 6, 0.96, 1.44, 0.88, pal.carapace);
    const tailSegs: Array<[number, number, number, number, number]> = [
      [0, 1.05, -0.18, 0.72, -0.14],
      [0, 1.72, -0.42, 0.62, -0.22],
      [0, 2.38, -0.56, 0.52, -0.05],
      [0, 3.02, -0.42, 0.42, 0.36],
      [0, 3.56, -0.06, 0.32, 0.82],
    ];
    for (let i = 0; i < tailSegs.length; i++) {
      const [tx, ty, tz, r, pitch] = tailSegs[i];
      body.addPrism(tx, y0 + ty, tz, 6, r * 0.82, r, 0.68, {
        ...(i % 2 === 0 ? pal.carapace : pal.chitinPlate),
        rot: [pitch, 0, 0],
      });
      body.addCone(tx, y0 + ty, tz - r * 0.82, 0.14, 0.44, 4, {
        ...(i === 4 ? pal.faction1 : pal.bioBoneLight),
        rot: [pitch - 0.85, 0, 0],
      });
    }
    // Terminal curved venom stinger tip arching over the focal core
    body.addCone(0, y0 + 3.68, 0.54, 0.2, 0.82, 5, { ...pal.bioBoneLight, rot: [2.15, 0, 0] });

    // Blazing levitating focal Vitrix lance-core (`crystal`)
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.28, 0, 6, 0.36, 0.14, 0.56, { ...pal.orchidGlow, capTop: false });
    crystal.addPrism(0, 0.78, 0, 6, 0, 0.36, 0.52, { ...pal.acidCore, capBottom: false });

    // 4 curved calcified bio-bone focusing fangs (`focusPetal0..3`) flaring outward as charge builds!
    const petalParts: Record<string, ReturnType<typeof makePart>> = {};
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI * 0.5);
      const pmb = new MeshBuilder();
      addCurvedClaw(pmb, 0, 0, 0, a, 1.48, -0.28, 0.24, pal.chitinPlate, pal.bioBoneLight, pal.acidGlow);
      petalParts[`focusPetal${i}`] = makePart(pmb, [Math.cos(a) * 0.84, y0 + 1.85, 0.22 + Math.sin(a) * 0.84]);
    }

    return makeNativeModel(
      'obelisk',
      {
        body: makePart(body),
        crystal: makePart(crystal, [0, y0 + 2.38, 0.22]),
        ...petalParts,
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 5b. artillery (2x2): Bile-Lobber Cyst
  // Chitinous ribbed bulb mound, bio-luminescent pulsing pressure sacs, elevated
  // organic mortar siphon turret.
  // ---------------------------------------------------------------------------
  const artillery = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 2, pal, false);

    // Chitinous ribbed bulb mound anchored by 4 muscular carapace root-legs
    body.addPrism(0, y0 + 0.42, 0, 7, 1.24, 1.62, 0.84, pal.carapace);
    body.addPrism(0, y0 + 0.9, 0, 7, 1.02, 1.26, 0.24, pal.chitinPlate);
    body.addPrism(0, y0 + 1.04, 0, 7, 0.92, 1.02, 0.14, pal.bioBoneDark);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      addCarapaceButtressLeg(body, Math.cos(a) * 0.94, y0, Math.sin(a) * 0.94, a, 0.84, 0.98, 0.26, pal, pal.faction1);
    }
    // 4 cardinal bio-luminescent pulsing pressure sacs nestled around the ribbed bulb mound
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      addOrchidBioSac(
        body,
        Math.cos(a) * 1.22,
        y0 + 0.54,
        Math.sin(a) * 1.22,
        0.38,
        0.44,
        0.38,
        pal,
        i % 2 === 0 ? pal.acidGlow : pal.orchidGlow,
        pal.bioBone
      );
    }

    // Rotating organic mortar-siphon turret carapace (`turret`)
    const turretPart = new MeshBuilder();
    turretPart.addPrism(0, 0.34, -0.08, 7, 0.84, 1.04, 0.64, { ...pal.carapace, aspectZ: 1.24 });
    turretPart.addPrism(0, 0.72, -0.14, 6, 0.64, 0.84, 0.36, { ...pal.chitinPlate, aspectZ: 1.28 });
    // Twin curved calcified bio-bone mandibles cradling the elevated mortar siphon
    for (const sx of [-1, 1]) {
      turretPart.addBox(sx * 0.68, 0.62, 0.12, 0.22, 0.64, 0.94, { ...pal.carapace, rot: [0, -sx * 0.16, 0] });
      turretPart.addCone(sx * 0.64, 0.88, 0.68, 0.12, 0.56, 5, { ...pal.bioBoneLight, rot: [1.15, -sx * 0.25, 0] });
    }
    // Huge swollen dorsal bio-luminescent venom pressure bladder feeding the mortar
    addOrchidBioSac(turretPart, 0, 0.92, -0.68, 0.58, 0.54, 0.62, pal, pal.acidPulse, pal.bioBoneLight);
    turretPart.addPrism(0, 0.52, -0.96, 6, 0.32, 0.44, 0.36, pal.faction1);

    // Elevated ribbed organic bile-mortar siphon (`barrel`, parent = turret)
    const barrelRaw = new MeshBuilder();
    // Muscular segmented siphon throat & glowing acid peristaltic channel
    barrelRaw.addPrism(0, 0.04, -0.22, 7, 0.42, 0.48, 0.84, { ...pal.carapace, axis: 'z' });
    barrelRaw.addPrism(0, 0.06, 0.96, 7, 0.28, 0.42, 1.96, { ...pal.chitinPlate, axis: 'z' });
    // Segmented calcified bone rib collars along the siphon length
    for (const bz of [0.36, 0.94, 1.52]) {
      const r = 0.44 - bz * 0.06;
      barrelRaw.addPrism(0, 0.06, bz, 7, r, r, 0.16, { ...pal.bioBone, axis: 'z' });
    }
    // Glowing acid-chartreuse peristaltic bile vein along dorsal & side ridges
    barrelRaw.addBox(0, 0.36, 0.96, 0.18, 0.14, 1.78, pal.acidGlow);
    for (const sx of [-1, 1]) {
      barrelRaw.addBox(sx * 0.32, 0.08, 0.82, 0.1, 0.12, 1.48, pal.orchidGlow);
    }
    // Flared bone-toothed organic mortar nozzle glowing with pressurized acid core
    barrelRaw.addPrism(0, 0.06, 2.08, 7, 0.42, 0.28, 0.34, { ...pal.carapace, axis: 'z' });
    barrelRaw.addCylinder(0, 0.06, 2.26, 0.26, 0.26, 0.1, 7, { ...pal.acidCore, axis: 'z' });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      barrelRaw.addCone(Math.cos(a) * 0.34, 0.06 + Math.sin(a) * 0.34, 2.34, 0.08, 0.32, 4, {
        ...pal.bioBoneLight,
        axis: 'z',
      });
    }

    const barrel = new MeshBuilder();
    barrel.merge(barrelRaw, 0, 0, 0, -0.48, 0, 0);

    return makeNativeModel(
      'artillery',
      {
        body: makePart(body),
        turret: makePart(turretPart, [0, y0 + 0.98, 0]),
        barrel: makePart(barrel, [0, 0.88, 0.16], 'turret'),
      },
      { w: 2, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 6. aegis_dome (3x3): Spore-Canopy Membrane
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-6th)
  // ---------------------------------------------------------------------------
  const aegisDome = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 3, pal, true, 541);

    // Wide sanctuary ribcage dome of 5 overarching calcified bone rib-arches + armored carapace skirts
    body.addPrism(0, y0 + 0.36, 0, 8, 2.08, 2.52, 0.72, pal.carapace);
    body.addCylinder(0, y0 + 0.74, 0, 1.65, 1.72, 0.1, 8, pal.orchidGlow);
    for (const rz of [-1.45, -0.72, 0, 0.72, 1.45]) {
      addVertebraRibArch(body, 0, y0 + 0.22, rz, 4.15, 2.45, 0.22, pal, pal.membraneGlow);
    }
    // Front & rear dark carapace mandibles cradling the dome entry
    for (const sz of [-1, 1]) {
      body.addPrism(0, y0 + 0.78, sz * 1.72, 6, 0.74, 1.05, 0.96, pal.chitinPlate);
    }

    // Radiant pulsing multi-faceted bio-canopy shield heart (`shieldCore`)
    const shieldCore = new MeshBuilder();
    addOrchidBioSac(shieldCore, 0, 0, 0, 0.88, 0.92, 0.88, pal, pal.membranePulse, pal.acidGlow);
    addHoloRingAssembly(shieldCore, 1.12, 8, 0.08, 0.09, pal.acidCore, 0);

    // 4 curved carapace & bone canopy projector talons (`projectorPylon0..3`)
    const pylonParts: Record<string, ReturnType<typeof makePart>> = {};
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const pmb = new MeshBuilder();
      addCurvedClaw(pmb, 0, 0, 0, a, 2.05, -0.45, 0.32, pal.carapace, pal.bioBoneLight, pal.acidPulse);
      pmb.addCone(0, 2.15, 0, 0.16, 0.42, 5, pal.orchidPulse);
      pylonParts[`projectorPylon${i}`] = makePart(pmb, [Math.cos(a) * 2.18, y0 + 0.22, Math.sin(a) * 2.18]);
    }

    return makeNativeModel(
      'aegis_dome',
      {
        body: makePart(body),
        shieldCore: makePart(shieldCore, [0, y0 + 1.48, 0]),
        ...pylonParts,
      },
      { w: 3, h: 3, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 7. sleeper (1x1): Burrowed Ambush-Cyst (buried trapdoor + sprung toothed maw!)
  // Ref: docs/art-references/buildings/chitin/08_walls_and_defenses.png (bottom-right)
  // ---------------------------------------------------------------------------
  const sleeper = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 1, 1, pal, false);

    // Ultra-low flush subterranean pit rim so concealed mode hugs terrain seamlessly
    body.addPrism(0, y0 + 0.07, 0, 8, 0.72, 0.84, 0.14, pal.carapaceDeep);
    body.addCylinder(0, y0 + 0.14, 0, 0.58, 0.58, 0.05, 8, pal.mawRecess);

    // Camouflaged segmented carapace trapdoor lid (`camouflageLid`, hinged at rear -Z, flips open -1.18 rad!)
    const camouflageLid = new MeshBuilder();
    camouflageLid.addPrism(0, 0.09, 0.56, 7, 0.52, 0.72, 0.18, pal.carapace);
    camouflageLid.addBox(0, 0.17, 0.56, 0.48, 0.06, 0.68, pal.chitinPlate);
    for (const sx of [-0.32, 0.32]) {
      camouflageLid.addCone(sx, 0.14, 0.96, 0.07, 0.22, 4, { ...pal.bioBoneDark, axis: 'z' });
    }

    // Sprung gaping serrated bone-toothed ambush maw (`popTurret`, parent of `barrelL`, `barrelR`)
    const popTurret = new MeshBuilder();
    popTurret.addPrism(0, 0.26, -0.06, 6, 0.44, 0.56, 0.52, pal.carapace);
    popTurret.addPrism(0, 0.48, -0.1, 6, 0.34, 0.46, 0.28, pal.faction1);
    popTurret.addBox(0, 0.32, 0.26, 0.48, 0.32, 0.16, pal.acidCore);
    for (const sx of [-0.36, 0.36]) {
      popTurret.addCone(sx, 0.48, 0.28, 0.09, 0.32, 4, { ...pal.bioBoneLight, rot: [0.65, 0, sx * 0.25] });
      popTurret.addCone(sx, 0.16, 0.32, 0.09, 0.28, 4, { ...pal.bioBoneLight, rot: [1.1, 0, sx * 0.25] });
    }

    const makeAmbushFang = () => {
      const mb = new MeshBuilder();
      mb.addCone(0, 0, 0.28, 0.085, 0.5, 5, { ...pal.bioBoneLight, axis: 'z' });
      mb.addBox(0, 0.04, 0.26, 0.06, 0.06, 0.32, pal.acidGlow);
      return mb;
    };
    const barrelL = makeAmbushFang();
    const barrelR = makeAmbushFang();

    return makeNativeModel(
      'sleeper',
      {
        body: makePart(body),
        camouflageLid: makePart(camouflageLid, [0, y0 + 0.14, -0.56]),
        popTurret: makePart(popTurret, [0, y0 + 0.36, 0]),
        barrelL: makePart(barrelL, [-0.24, 0.34, 0.28], 'popTurret'),
        barrelR: makePart(barrelR, [0.24, 0.34, 0.28], 'popTurret'),
      },
      { w: 1, h: 1, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 8. superweapon (5x4): Catalyst Hive-Cathedral
  // Ref: docs/art-references/buildings/chitin/07_orbital_tech_wonder.png (bottom-center)
  // ---------------------------------------------------------------------------
  const superweapon = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 5, 4, pal, true, 561);

    // Colossal tiered dark-violet segmented armored carapace fortress base
    body.addPrism(0, y0 + 0.72, 0, 8, 3.05, 3.92, 1.44, { ...pal.carapace, aspectX: 1.15, aspectZ: 0.92 });
    body.addPrism(0, y0 + 1.56, 0, 8, 2.38, 3.08, 0.62, { ...pal.chitinPlate, aspectX: 1.12, aspectZ: 0.9 });
    // Glowing acid-chartreuse metabolic rib-slits encircling the cathedral belly
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      body.addBox(ca * 3.15, y0 + 1.18, sa * 2.58, 0.36, 0.44, 0.22, {
        ...pal.acidGlow,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    // 6 sweeping towering bio-bone rib buttress legs & violet nutrient conduits
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCarapaceButtressLeg(body, Math.cos(a) * 2.45, y0, Math.sin(a) * 1.98, a, 2.15, 2.45, 0.44, pal, pal.faction1);
    }
    addDigestiveMaw(body, 0, y0 + 1.72, 0, 1.85, pal, pal.acidPool, 10);

    // Massive 4-petal armored carapace flower-calyx base (`turret`, parent of `elevationCradle`)
    const swTurret = new MeshBuilder();
    swTurret.addPrism(0, 0.32, 0, 8, 1.85, 2.12, 0.64, pal.carapace);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      addCurvedClaw(
        swTurret,
        Math.cos(a) * 1.92,
        0.18,
        Math.sin(a) * 1.92,
        a,
        2.25,
        -0.42,
        0.48,
        pal.chitinPlate,
        pal.bioBoneLight,
        pal.acidGlow
      );
    }

    // Articulated orbital spore-mortar cradle (`elevationCradle`, parent of `recoilSled`)
    const elevationCradle = new MeshBuilder();
    elevationCradle.addPrism(0, 0.68, 0, 8, 1.38, 1.72, 1.36, pal.carapace);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      elevationCradle.addBeveledBox(Math.cos(a) * 1.38, 1.18, Math.sin(a) * 1.38, 0.48, 1.65, 0.72, 0.08, {
        ...pal.chitinPlate,
        rot: [-0.26, -a + Math.PI * 0.5, 0],
      });
      elevationCradle.addCone(Math.cos(a) * 1.52, 2.08, Math.sin(a) * 1.52, 0.22, 0.74, 5, {
        ...pal.bioBoneLight,
        rot: [-0.32, -a + Math.PI * 0.5, 0],
      });
    }

    // Seething blinding acid-chartreuse & orchid plasma spore-core (`recoilSled`, recoils on strike!)
    const recoilSled = new MeshBuilder();
    recoilSled.addPrism(0, 0.72, 0, 8, 1.05, 1.24, 1.18, pal.acidCore);
    recoilSled.addCrystalCluster(0, 1.15, 0, 6, 0.76, 1.68, {
      ...CHITIN_ACID_CRYSTALS,
      seed: 569,
      emissive: 1.72,
      tiltSpread: 0.34,
    });
    addHoloRingAssembly(recoilSled, 1.12, 8, 0.14, 0.16, pal.orchidPulse, 1.28);

    // Flaring dorsal carapace thermal venting gills (`heatVents`)
    const heatVents = new MeshBuilder();
    heatVents.addBeveledBox(0, 0.14, 0.42, 2.15, 0.24, 0.92, 0.06, pal.carapace);
    heatVents.addBox(0, 0.04, 0.42, 1.78, 0.12, 0.64, pal.acidPulse);

    // 4 massive sequential bio-capacitor spore sacs (`capBank0..3`)
    const capParts: Record<string, ReturnType<typeof makePart>> = {};
    const capCoords: Array<[number, number]> = [
      [-2.85, -1.95],
      [2.85, -1.95],
      [2.85, 1.95],
      [-2.85, 1.95],
    ];
    for (let i = 0; i < 4; i++) {
      const [cx, cz] = capCoords[i];
      const cmb = new MeshBuilder();
      addOrchidBioSac(
        cmb,
        0,
        0.78,
        0,
        0.78,
        0.92,
        0.78,
        pal,
        i % 2 === 0 ? pal.membranePulse : pal.acidGlow,
        pal.bioBone
      );
      cmb.addCone(0, 1.82, 0, 0.22, 0.56, 5, pal.acidCore);
      capParts[`capBank${i}`] = makePart(cmb, [cx, y0 + 0.18, cz]);
    }

    return makeNativeModel(
      'superweapon',
      {
        body: makePart(body),
        turret: makePart(swTurret, [0, y0 + 1.68, 0]),
        elevationCradle: makePart(elevationCradle, [0, 0.42, 0], 'turret'),
        recoilSled: makePart(recoilSled, [0, 0.35, 0], 'elevationCradle'),
        heatVents: makePart(heatVents, [0, y0 + 2.28, -1.92]),
        ...capParts,
      },
      { w: 5, h: 4, faction: 'chitin' }
    );
  })();

  return { turret, sam, hive, emptower, obelisk, artillery, aegis_dome: aegisDome, sleeper, superweapon };
}
