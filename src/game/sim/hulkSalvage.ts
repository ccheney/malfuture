import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import type { CrashedHulk, DisasterSimLike } from '../disasterSystem.js';
import type { SimScrapField } from '../simulation.js';

export const HULL_LOAD = 85;
export const SECTION_SCRAP = HULL_LOAD * 3;

interface HullField {
  id: number;
  x: number;
  z: number;
  amount?: number;
  hulkPieceId?: number;
}
interface HullRecord {
  id: number;
  hp?: number;
  maxHp?: number;
  scrapped?: boolean;
  salvaged?: boolean;
  pieces?: Array<{ towId?: number }>;
}
interface RecoverySite {
  scrapFields?: HullField[];
  disasters?: { crashedHulks?: HullRecord[]; markNetDirty?: () => void } | null;
}

// Preserve authored wreck poses. Cargo is cut at the nearest usable access
// tile, so a section lodged on a cliff or in water is still serviceable.
function accessPoint(sim: DisasterSimLike, x: number, z: number) {
  const tx = clamp(Math.floor(x / TILE_SIZE), 0, MAP_SIZE - 1),
    tz = clamp(Math.floor(z / TILE_SIZE), 0, MAP_SIZE - 1);
  const walk = sim.pathfinder?.isTileWalkable;
  if (!walk || walk.call(sim.pathfinder, tx, tz)) return { tx, tz, x, z };
  for (let r = 1; r < MAP_SIZE; r++) {
    let closest = null,
      best = Infinity;
    for (let i = -r; i <= r; i++)
      for (let edge = 0; edge < 4; edge++) {
        const a = tx + (edge < 2 ? i : edge === 2 ? -r : r),
          b = tz + (edge < 2 ? (edge === 0 ? -r : r) : i);
        if (a < 0 || b < 0 || a >= MAP_SIZE || b >= MAP_SIZE || !walk.call(sim.pathfinder, a, b)) continue;
        const px = (a + 0.5) * TILE_SIZE,
          pz = (b + 0.5) * TILE_SIZE;
        const score = (px - x) ** 2 + (pz - z) ** 2;
        if (score < best) {
          best = score;
          closest = { tx: a, tz: b, x: px, z: pz };
        }
      }
    if (closest) return closest;
  }
  return { tx, tz, x, z };
}
export function seedHullSalvage(sim: DisasterSimLike, h: CrashedHulk, nextId: () => number) {
  if (
    !sim.scrapFields ||
    !sim.scrapFieldById ||
    sim._nextScrapFieldId == null ||
    !h.pieces.length ||
    h.scrapped ||
    h.salvaged ||
    h.pieces.some((p) => p.towId != null)
  )
    return;
  h.maxHp = h.hp = h.pieces.length * SECTION_SCRAP;
  for (const p of h.pieces) {
    const point = accessPoint(sim, p.x, p.z);
    // The existing hulk handle remains a valid order for its central section.
    p.towId = p.part === 'crashed_hulk_mid' ? h.id : nextId();
    const field: SimScrapField = {
      id: sim._nextScrapFieldId++,
      ...point,
      y: sim.map?.getHeightAtWorld?.(point.x, point.z) ?? 0,
      amount: SECTION_SCRAP,
      maxAmount: SECTION_SCRAP,
      isStarter: false,
      isWreckagePile: true,
      hulkPieceId: p.towId,
    };
    sim.scrapFields.push(field);
    sim.scrapFieldById.set(field.id, field);
  }
}

export function hullField(sim: RecoverySite, id: number) {
  return sim.scrapFields?.find((sf) => sf.hulkPieceId === id && (sf.amount ?? 0) > 0);
}

/** Every caller draws from the same finite stock. */
export function debitHull(sim: RecoverySite, field: HullField, amount: number) {
  if (field.hulkPieceId == null) return;
  const h = sim.disasters?.crashedHulks?.find((h) => h.pieces?.some((p) => p.towId === field.hulkPieceId));
  if (!h) return;
  h.hp = Math.max(0, (h.hp ?? 0) - amount);
  if (h.hp <= 0) {
    h.scrapped = true;
    h.salvaged = true;
  }
  sim.disasters?.markNetDirty?.();
}
export function towPosition(unit: { x: number; z: number; yaw?: number }) {
  const yaw = unit.yaw ?? 0;
  return {
    x: clamp(unit.x - Math.sin(yaw) * 1.8, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    z: clamp(unit.z - Math.cos(yaw) * 1.8, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
  };
}
