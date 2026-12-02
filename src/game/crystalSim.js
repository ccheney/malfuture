/**
 * Dual-Layer Vitrix Crystal Simulation:
 * - Underground root veins (roots[6400], 0..1)
 * - Surface crystals (amount[6400], 0..100; variant[6400], 0=none, 1=viridian, 2=voltaic)
 * - Moisture acceleration (2.2x), 18s Seep Mother Node spore regrowth pulses
 * - Radiation DPS on unshielded units standing on dense crystal tiles
 * - Voltaic chain-reaction detonations
 * - GPU-ready rootTexData (RGBA8 80x80) and instanced Float32Array (8 floats/crystal)
 */

import { TILE_SIZE, MAP_SIZE, clamp, lerp } from '../engine/math.js';
import { CRYSTAL_CONFIG } from './config.js';
import { BIOME } from './mapGen.js';

export const CRYSTAL_NONE = 0;
export const CRYSTAL_VIRIDIAN = 1;
export const CRYSTAL_VOLTAIC = 2;

export const MAX_CRYSTAL_INSTANCES = 4096;
export const CRYSTAL_INSTANCE_STRIDE = 8; // wx, wy, wz, scale, yaw, phase, variant, objectId

const DIRS_8 = [
  [-1, 0, 1.0],
  [1, 0, 1.0],
  [0, -1, 1.0],
  [0, 1, 1.0],
  [-1, -1, 0.7],
  [1, -1, 0.7],
  [-1, 1, 0.7],
  [1, 1, 0.7],
];

function tileHash(tx, tz, salt = 0) {
  let n = Math.imul(tx + 17, 374761393) + Math.imul(tz + 31, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function getMoistureFactor(m) {
  if (m <= 0.15) return 1.0;
  if (m >= 0.5) return CRYSTAL_CONFIG.moistureBoost;
  return lerp(1.0, CRYSTAL_CONFIG.moistureBoost, (m - 0.15) / 0.35);
}

export class CrystalSim {
  constructor(map, rng) {
    this.map = map;
    this.rng = rng;
    const N = MAP_SIZE * MAP_SIZE;

    this.roots = new Float32Array(N);
    this.amount = new Uint8Array(N);
    this.variant = new Uint8Array(N);
    this.amountFrac = new Float32Array(N);
    this.growthScale = new Float32Array(N);
    this.phase = new Float32Array(N);
    this.yaw = new Float32Array(N);
    this.rootVariant = new Uint8Array(N);

    this.spreadAccum = 0;
    this.seepTimer = 0;
    this.totalHarvested = 0;
    this.version = 0;
    this.corrosionAlertCooldown = 0;

    this.rootTexData = new Uint8Array(N * 4);
    this._instanceBuffer = new Float32Array(MAX_CRYSTAL_INSTANCES * CRYSTAL_INSTANCE_STRIDE);
    this.instanceCount = 0;
    this.instanceData = this._instanceBuffer.subarray(0, 0);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        this.phase[idx] = tileHash(tx, tz, 11);
        this.yaw[idx] = tileHash(tx, tz, 29) * Math.PI * 2;
      }
    }

    // Seed initial crystals and roots
    for (const c of map.initialCrystals) {
      if (!map.inBounds(c.tx, c.tz)) continue;
      const idx = c.tz * MAP_SIZE + c.tx;
      this.amount[idx] = clamp(Math.round(c.amount), 1, CRYSTAL_CONFIG.maxAmount);
      this.variant[idx] = c.variant || CRYSTAL_VIRIDIAN;
      this.rootVariant[idx] = this.variant[idx];
      this.roots[idx] = 0.85;
      this.growthScale[idx] = 1.0;
    }

    // Seed roots around seep nodes
    for (const node of map.seepNodes) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tx = node.tx + dx;
          const tz = node.tz + dz;
          if (!map.inBounds(tx, tz)) continue;
          const d = Math.hypot(dx, dz);
          if (d <= 3.2) {
            const idx = tz * MAP_SIZE + tx;
            const biome = map.biomes[idx];
            if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) continue;
            this.roots[idx] = Math.max(this.roots[idx], clamp(0.8 - d * 0.18, 0.2, 0.95));
            if (!this.rootVariant[idx]) this.rootVariant[idx] = node.variant;
          }
        }
      }
    }

    this.rebuildRenderData();
  }

  canTileGrowCrystal(tx, tz, buildingGrid = null) {
    if (!this.map.inBounds(tx, tz)) return false;
    const idx = tz * MAP_SIZE + tx;
    if (this.map.walkGrid[idx] !== 1) return false;
    const biome = this.map.biomes[idx];
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (buildingGrid && buildingGrid[idx]) return false;
    return true;
  }

  /**
   * Harvest up to `wantAmount` crystal units from tile (tx, tz).
   * Returns { harvested, variant, value }.
   */
  harvestTile(tx, tz, wantAmount) {
    if (!this.map.inBounds(tx, tz) || wantAmount <= 0) {
      return { harvested: 0, variant: CRYSTAL_NONE, value: 0 };
    }
    const idx = tz * MAP_SIZE + tx;
    const avail = this.amount[idx];
    if (avail <= 0 || this.variant[idx] === CRYSTAL_NONE) {
      return { harvested: 0, variant: CRYSTAL_NONE, value: 0 };
    }

    const v = this.variant[idx];
    const harvested = Math.min(avail, Math.floor(wantAmount));
    if (harvested <= 0) {
      return { harvested: 0, variant: v, value: 0 };
    }

    this.amount[idx] = avail - harvested;
    this.totalHarvested += harvested;

    if (this.amount[idx] <= 0) {
      this.amount[idx] = 0;
      this.amountFrac[idx] = 0;
      this.variant[idx] = CRYSTAL_NONE;
      this.growthScale[idx] = 0;
      // Leave residual underground root vein so seep pulses can regrow
      this.roots[idx] = Math.min(this.roots[idx], 0.3);
    }

    const unitValue = v === CRYSTAL_VOLTAIC ? CRYSTAL_CONFIG.voltaicValue : CRYSTAL_CONFIG.viridianValue;
    return {
      harvested,
      variant: v,
      value: harvested * unitValue,
    };
  }

  getTileValue(tx, tz) {
    if (!this.map.inBounds(tx, tz)) return 0;
    const idx = tz * MAP_SIZE + tx;
    if (this.amount[idx] <= 0) return 0;
    return this.variant[idx] === CRYSTAL_VOLTAIC
      ? CRYSTAL_CONFIG.voltaicValue
      : CRYSTAL_CONFIG.viridianValue;
  }

  getTotalCrystalAmount() {
    let total = 0;
    for (let i = 0; i < this.amount.length; i++) total += this.amount[i];
    return total;
  }

  rebuildRenderData() {
    const N = MAP_SIZE * MAP_SIZE;
    let count = 0;

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const biome = this.map.biomes[idx];
        let root = clamp(this.roots[idx], 0, 1);
        if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) {
          root = 0;
          this.roots[idx] = 0;
        }
        const amt = this.amount[idx];
        const rv = this.variant[idx] || this.rootVariant[idx] || CRYSTAL_VIRIDIAN;

        // Root texture RGBA matching TERRAIN_CEL_FS: R=Viridian, G=Voltaic, B=Moisture, A=255
        const texOff = idx * 4;
        const rootByte = clamp(Math.round(root * 255), 0, 255);
        this.rootTexData[texOff] = rv === CRYSTAL_VIRIDIAN ? rootByte : 0;
        this.rootTexData[texOff + 1] = rv === CRYSTAL_VOLTAIC ? rootByte : 0;
        this.rootTexData[texOff + 2] = clamp(Math.round((this.map.moisture[idx] || 0) * 255), 0, 255);
        this.rootTexData[texOff + 3] = 255;

        if (amt > 0 && this.variant[idx] !== CRYSTAL_NONE && count < MAX_CRYSTAL_INSTANCES) {
          const jitterX = (tileHash(tx, tz, 53) - 0.5) * 0.38;
          const jitterZ = (tileHash(tx, tz, 71) - 0.5) * 0.38;
          const wx = (tx + 0.5) * TILE_SIZE + jitterX;
          const wz = (tz + 0.5) * TILE_SIZE + jitterZ;
          const wy = this.map.getHeightAtWorld(wx, wz);

          // 4 visual growth stages mapped cleanly from amount 1..100
          const stageScale =
            amt < 25 ? 0.48 + (amt / 25) * 0.2 :
            amt < 50 ? 0.68 + ((amt - 25) / 25) * 0.2 :
            amt < 75 ? 0.88 + ((amt - 50) / 25) * 0.2 :
            1.08 + ((amt - 75) / 25) * 0.25;

          const ease = this.growthScale[idx] > 0 ? this.growthScale[idx] : 1.0;
          const scale = stageScale * ease;

          const out = count * CRYSTAL_INSTANCE_STRIDE;
          this._instanceBuffer[out] = wx;
          this._instanceBuffer[out + 1] = wy;
          this._instanceBuffer[out + 2] = wz;
          this._instanceBuffer[out + 3] = scale;
          this._instanceBuffer[out + 4] = this.yaw[idx];
          this._instanceBuffer[out + 5] = this.phase[idx];
          this._instanceBuffer[out + 6] = this.variant[idx];
          this._instanceBuffer[out + 7] = 2.0 + (idx % 250);
          count++;
        }
      }
    }

    this.instanceCount = count;
    this.instanceData = this._instanceBuffer.subarray(0, count * CRYSTAL_INSTANCE_STRIDE);
    this.version++;
  }
}

export function createCrystalSim(map, rng) {
  return new CrystalSim(map, rng);
}

/**
 * Triggers Voltaic chain-reaction explosion starting at (tx, tz).
 * Also seeds a Viridian sprout on heavy blast if called on a Viridian tile.
 * Returns count of detonated Voltaic tiles.
 */
export function detonateCrystal(tx, tz, power = 1.0, sim) {
  if (!sim || !sim.crystalSim || !sim.map) return 0;
  const cs = sim.crystalSim;
  const map = sim.map;
  if (!map.inBounds(tx, tz)) return 0;

  const startIdx = tz * MAP_SIZE + tx;
  if (cs.amount[startIdx] <= 0) return 0;

  // Heavy blast on Viridian crystal seeds 1 small nearby sprout
  if (cs.variant[startIdx] === CRYSTAL_VIRIDIAN) {
    if (power >= 1.2) {
      const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid : null;
      for (const [dx, dz] of DIRS_8) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (!cs.canTileGrowCrystal(nx, nz, buildingGrid)) continue;
        const nIdx = nz * MAP_SIZE + nx;
        if (cs.amount[nIdx] === 0) {
          cs.roots[nIdx] = Math.max(cs.roots[nIdx], 0.55);
          cs.amount[nIdx] = 10;
          cs.variant[nIdx] = CRYSTAL_VIRIDIAN;
          cs.rootVariant[nIdx] = CRYSTAL_VIRIDIAN;
          cs.growthScale[nIdx] = 0.15;
          break;
        }
      }
      cs.rebuildRenderData();
    }
    return 0;
  }

  if (cs.variant[startIdx] !== CRYSTAL_VOLTAIC) return 0;

  const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid : null;
  const queue = [[tx, tz]];
  const visited = new Set([startIdx]);
  let detonatedCount = 0;
  const maxChain = 64;

  while (queue.length > 0 && detonatedCount < maxChain) {
    const [cx, cz] = queue.shift();
    const idx = cz * MAP_SIZE + cx;
    const amt = cs.amount[idx];
    if (amt <= 0 || cs.variant[idx] !== CRYSTAL_VOLTAIC) continue;

    cs.amount[idx] = 0;
    cs.amountFrac[idx] = 0;
    cs.variant[idx] = CRYSTAL_NONE;
    cs.growthScale[idx] = 0;
    cs.roots[idx] = 0.25;
    detonatedCount++;

    const { x: wx, z: wz } = map.tileToWorld(cx, cz);
    const wy = map.getHeightAtWorld(wx, wz);
    const radius = CRYSTAL_CONFIG.voltaicBlastRadius;
    const blastDamage = CRYSTAL_CONFIG.voltaicBlastDamage * power * clamp(0.65 + amt / 200, 0.7, 1.2);

    // AoE damage to units
    if (sim.units) {
      for (let i = sim.units.length - 1; i >= 0; i--) {
        const u = sim.units[i];
        if (!u || u.hp <= 0) continue;
        const dist = Math.hypot(u.x - wx, u.z - wz);
        if (dist <= radius + (u.radius || 0.5)) {
          const falloff = 1.0 - 0.45 * clamp(dist / radius, 0, 1);
          const dmg = blastDamage * falloff;
          if (typeof sim.damageUnit === 'function') {
            sim.damageUnit(u, dmg, null, { isCrystalBlast: true });
          } else {
            u.hp = Math.max(0, u.hp - dmg);
          }
        }
      }
    }

    // AoE damage to buildings
    if (sim.buildings) {
      for (let i = sim.buildings.length - 1; i >= 0; i--) {
        const b = sim.buildings[i];
        if (!b || b.hp <= 0) continue;
        const dist = Math.hypot(b.x - wx, b.z - wz);
        if (dist <= radius + 1.5) {
          const falloff = 1.0 - 0.5 * clamp(dist / (radius + 1.5), 0, 1);
          const dmg = blastDamage * falloff * 0.75;
          if (typeof sim.damageBuilding === 'function') {
            sim.damageBuilding(b, dmg, null);
          } else {
            b.hp = Math.max(0, b.hp - dmg);
          }
        }
      }
    }

    // Visual & lighting FX
    if (detonatedCount === 1 && typeof sim.pushAudioEvent === 'function') {
      sim.pushAudioEvent('voltaic_burst', { x: wx, z: wz, radius });
    }
    if (sim.effects) {
      sim.effects.push({
        type: 'voltaic_burst',
        x: wx,
        y: wy + 0.4,
        z: wz,
        radius,
        life: 0.65,
        maxLife: 0.65,
      });
      sim.effects.push({
        type: 'spore',
        x: wx,
        y: wy + 0.6,
        z: wz,
        variant: CRYSTAL_VOLTAIC,
        life: 1.1,
        maxLife: 1.1,
      });
    }
    if (sim.lights) {
      sim.lights.push({
        x: wx,
        y: wy + 1.8,
        z: wz,
        r: 0.25,
        g: 0.96,
        b: 1.0,
        intensity: 3.5,
        radius: 10.0,
        life: 0.14,
        maxLife: 0.14,
      });
    }

    // Chain to adjacent Voltaic tiles and scatter roots
    let seededOne = false;
    for (const [dx, dz] of DIRS_8) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!map.inBounds(nx, nz)) continue;
      const nIdx = nz * MAP_SIZE + nx;
      if (cs.variant[nIdx] === CRYSTAL_VOLTAIC && cs.amount[nIdx] > 0 && !visited.has(nIdx)) {
        visited.add(nIdx);
        queue.push([nx, nz]);
      } else if (!seededOne && cs.amount[nIdx] === 0 && !visited.has(nIdx) && cs.canTileGrowCrystal(nx, nz, buildingGrid)) {
        cs.roots[nIdx] = Math.max(cs.roots[nIdx], 0.5);
        cs.amount[nIdx] = 8;
        cs.variant[nIdx] = CRYSTAL_VIRIDIAN;
        cs.rootVariant[nIdx] = CRYSTAL_VIRIDIAN;
        cs.growthScale[nIdx] = 0.15;
        seededOne = true;
      }
    }
  }

  cs.rebuildRenderData();
  return detonatedCount;
}

/**
 * Updates crystal root spread, sprouting, seep pulses, growth easing,
 * radiation damage on unshielded units, and render data buffers.
 */
export function updateCrystalSim(sim, dt) {
  if (!sim || !sim.crystalSim || !sim.map || dt <= 0) return;
  const cs = sim.crystalSim;
  const map = sim.map;
  const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid : null;
  const N = MAP_SIZE * MAP_SIZE;

  // 1. Update elastic growth animation for newly sprouted crystals (0.1 -> 1.0 over 1.2s)
  for (let i = 0; i < N; i++) {
    if (cs.amount[i] > 0 && cs.growthScale[i] < 1.0) {
      cs.growthScale[i] = Math.min(1.0, cs.growthScale[i] + dt / 1.2);
    }
  }

  // 2. Underground root spread & crystal maturation
  const baseSpreadRate = 0.14 / (CRYSTAL_CONFIG.spreadInterval * 0.625); // ~0.14 root/sec baseline
  const baseMaturationRate = 0.9; // amount/sec

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const amt = cs.amount[idx];
      if (amt <= 0) continue;

      const v = cs.variant[idx];
      const variantMult = v === CRYSTAL_VOLTAIC ? 0.65 : 1.0;
      const selfMoistMult = getMoistureFactor(map.moisture[idx]);

      // Grow existing surface crystal up to maxAmount
      if (amt < CRYSTAL_CONFIG.maxAmount) {
        cs.amountFrac[idx] += baseMaturationRate * selfMoistMult * variantMult * dt;
        if (cs.amountFrac[idx] >= 1.0) {
          const add = Math.floor(cs.amountFrac[idx]);
          cs.amountFrac[idx] -= add;
          cs.amount[idx] = Math.min(CRYSTAL_CONFIG.maxAmount, amt + add);
        }
      }

      // Maintain own root saturation
      if (cs.roots[idx] < 1.0) {
        cs.roots[idx] = Math.min(1.0, cs.roots[idx] + 0.2 * dt);
      }

      // Spread roots into neighboring tiles (proportional to density)
      const densityFactor = 0.45 + 0.55 * (amt / CRYSTAL_CONFIG.maxAmount);
      const emitStrength = baseSpreadRate * variantMult * densityFactor * dt;

      for (let d = 0; d < DIRS_8.length; d++) {
        const [dx, dz, weight] = DIRS_8[d];
        const nx = tx + dx;
        const nz = tz + dz;
        if (!map.inBounds(nx, nz)) continue;
        const nIdx = nz * MAP_SIZE + nx;
        if (!cs.canTileGrowCrystal(nx, nz, buildingGrid)) continue;

        const nMoistMult = getMoistureFactor(map.moisture[nIdx]);
        const deltaRoot = emitStrength * weight * nMoistMult;
        if (cs.roots[nIdx] < 1.0) {
          cs.roots[nIdx] = Math.min(1.0, cs.roots[nIdx] + deltaRoot);
          if (!cs.rootVariant[nIdx]) cs.rootVariant[nIdx] = v;
        }

        // Sprout new surface crystal once root > 0.45
        if (cs.amount[nIdx] === 0 && cs.roots[nIdx] > 0.45) {
          cs.amount[nIdx] = 8;
          cs.variant[nIdx] = cs.rootVariant[nIdx] || v;
          cs.growthScale[nIdx] = 0.1;
        }
      }
    }
  }

  // 3. Seep Mother Node periodic spore regrowth pulse (every 18s)
  cs.seepTimer += dt;
  if (cs.seepTimer >= CRYSTAL_CONFIG.seepPulseInterval) {
    cs.seepTimer -= CRYSTAL_CONFIG.seepPulseInterval;
    for (const node of map.seepNodes) {
      if (sim.effects) {
        const { x: wx, z: wz } = map.tileToWorld(node.tx, node.tz);
        sim.effects.push({
          type: 'spore_pulse',
          x: wx,
          y: map.getHeightAtWorld(wx, wz) + 0.4,
          z: wz,
          variant: node.variant,
          radius: 7.0,
          life: 1.4,
          maxLife: 1.4,
        });
      }

      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tx = node.tx + dx;
          const tz = node.tz + dz;
          if (!map.inBounds(tx, tz)) continue;
          const dist = Math.hypot(dx, dz);
          if (dist > 3.2) continue;

          const idx = tz * MAP_SIZE + tx;
          const biome = map.biomes[idx];
          if (biome !== BIOME.CONCRETE && biome !== BIOME.ASPHALT) {
            cs.roots[idx] = Math.min(1.0, cs.roots[idx] + 0.42);
            cs.rootVariant[idx] = node.variant;
          }

          if (dist <= 2.6 && cs.canTileGrowCrystal(tx, tz, buildingGrid)) {
            if (cs.amount[idx] === 0) {
              cs.amount[idx] = 18;
              cs.variant[idx] = node.variant;
              cs.growthScale[idx] = 0.1;
            } else {
              cs.amount[idx] = Math.min(CRYSTAL_CONFIG.maxAmount, cs.amount[idx] + 18);
            }
          }
        }
      }
    }
  }

  // 4. Radiation hazard DPS on unshielded units standing on dense crystal tiles
  applyEnvironmentalHazards(sim, dt);

  // 5. Rebuild GPU-ready root texture & instanced crystal array
  cs.rebuildRenderData();
}

/**
 * Applies Vitrix radiation / corrosion damage to unshielded units standing on dense crystals,
 * emitting a throttled 'CORROSION!' warning for friendly units.
 */
export function applyEnvironmentalHazards(sim, dt) {
  if (!sim || !sim.crystalSim || !sim.map || !sim.units || dt <= 0) return;
  const cs = sim.crystalSim;
  const map = sim.map;
  cs.corrosionAlertCooldown = Math.max(0, (cs.corrosionAlertCooldown || 0) - dt);

  for (let i = sim.units.length - 1; i >= 0; i--) {
    const u = sim.units[i];
    if (!u || u.hp <= 0) continue;
    const wasTakingRad = Boolean(u.takingRad);
    u.takingRad = false;
    if (u.radResist >= 1.0) continue;

    const { tx, tz } = map.worldToTile(u.x, u.z);
    const idx = tz * MAP_SIZE + tx;
    const amt = cs.amount[idx];
    if (amt >= 20 && cs.variant[idx] !== CRYSTAL_NONE) {
      const baseDps = cs.variant[idx] === CRYSTAL_VOLTAIC
        ? CRYSTAL_CONFIG.voltaicRadDps
        : CRYSTAL_CONFIG.viridianRadDps;
      const dps = baseDps * (1.0 - (u.radResist || 0));
      if (dps > 0) {
        u.takingRad = true;
        if (u.team === 0 && cs.corrosionAlertCooldown <= 0) {
          cs.corrosionAlertCooldown = 4.0;
          if (sim.popups) {
            sim.popups.push({
              text: 'CORROSION!',
              x: u.x,
              y: (u.y ?? map.getHeightAtWorld(u.x, u.z)) + 2.2,
              z: u.z,
              team: 0,
              color: '#a8ff4a',
              life: 1.4,
              maxLife: 1.4,
            });
          }
          if (typeof sim.pushAlert === 'function') {
            sim.pushAlert('corrosion', 'CORROSION! Unit taking Vitrix radiation!', u.x, u.z, 0);
          }
        }
        if (typeof sim.damageUnit === 'function') {
          sim.damageUnit(u, dps * dt, null, { isRadiation: true });
        } else {
          u.hp = Math.max(0, u.hp - dps * dt);
        }
      }
    }
  }
}
