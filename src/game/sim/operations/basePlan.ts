import { TILE_SIZE } from '../../../engine/math.js';
import { resolveBuildingDef } from '../../config.js';
import { FACTION_MECHANICS_CONSTANTS as rules } from '../factionMechanics.js';
import type { Field } from './types.js';

type Kind = 'power' | 'refinery' | 'droidbay';
type Plot = { tx: number; tz: number; w: number; h: number };
const order: Kind[] = ['power', 'refinery', 'droidbay'];
const cx = (p: Plot) => p.tx + p.w * 0.5;
const cz = (p: Plot) => p.tz + p.h * 0.5;
const distance = (a: Plot, b: Plot) => Math.hypot(cx(a) - cx(b), cz(a) - cz(b));
function fitsTogether(a: Plot, b: Plot) {
  // Reserve a free tile between structures for exits and service traffic.
  return a.tx + a.w < b.tx || b.tx + b.w < a.tx || a.tz + a.h < b.tz || b.tz + b.h < a.tz;
}
function gap(a: Plot, b: Plot) {
  return Math.hypot(
    Math.max(0, b.tx - a.tx - a.w, a.tx - b.tx - b.w),
    Math.max(0, b.tz - a.tz - a.h, a.tz - b.tz - b.h)
  );
}

// Derive positions from the real Yard and any placements the player has
// already made. A suggested tile must pass the same placement test as a click.
export function updateBasePlan(sim: Field) {
  const e = sim.campaignRuntime!;
  const owned = sim.buildings.filter((b) => b.team === 0 && b.hp > 0);
  const yard = owned.find((b) => b.type === 'yard');
  if (!yard) return;
  const faction = e.definition.commandId;
  const built = (type: Kind) => owned.find((b) => b.type === type);
  const missing = order.filter((k) => !built(k));
  const next = missing[0];
  const stamp = owned.map((b) => b.id).join(',');
  const cached = e.getFlag('construction:stamp') === stamp;
  if (cached && sim.tick % 20 !== 0) return;
  if (
    cached &&
    next &&
    e.getFlag('construction:type') === next &&
    sim.getPlacementFailureReason(
      0,
      next,
      Number(e.getFlag('construction:tx')),
      Number(e.getFlag('construction:tz'))
    ) === null
  )
    return;
  e.setFlag('construction:stamp', stamp);
  e.setFlag('construction:type', '');
  if (!next) return;

  const fog = sim.getTeamFog(0);
  const lots = new Map<Kind, Plot[]>();
  function candidates(kind: Kind) {
    const cached = lots.get(kind);
    if (cached) return cached;
    const def = resolveBuildingDef(kind, faction)!;
    const list: Plot[] = [];
    for (let tz = yard!.tz - 15; tz <= yard!.tz + 15; tz++)
      for (let tx = yard!.tx - 15; tx <= yard!.tx + 15; tx++) {
        const site = { tx, tz, w: def.w, h: def.h };
        if (
          distance(site, yard!) > 14 ||
          !fog.isExplored(tx, tz) ||
          !fog.isExplored(tx + def.w - 1, tz + def.h - 1) ||
          sim.getPlacementFailureReason(0, kind, tx, tz) !== null
        )
          continue;
        list.push(site);
      }
    list.sort((a, b) => distance(a, yard!) - distance(b, yard!));
    lots.set(kind, list);
    return list;
  }
  const power = built('power'),
    bay = built('droidbay');
  const bays = bay ? [bay] : candidates('droidbay');
  const findsBay = (p: Plot, exclude?: Plot) =>
    bays.some(
      (b) =>
        fitsTogether(b, p) && (!exclude || fitsTogether(b, exclude)) && gap(b, p) <= rules.ironbloom.furnaceMaxTileGap
    );
  const iron = faction === 'ironbloom';
  const deposits = sim.map.initialCrystals.filter((c) => fog.isExplored(c.tx, c.tz));
  const nearest = deposits.reduce<{ tx: number; tz: number } | undefined>((best, c) => {
    const cost = (p: { tx: number; tz: number }) => (p.tx - yard.tx) ** 2 + (p.tz - yard.tz) ** 2;
    return !best || cost(c) < cost(best) ? c : best;
  }, undefined);
  let best: Plot | undefined,
    score = Infinity;
  for (const site of candidates(next)) {
    let cost = distance(site, yard);
    if (next === 'power') {
      if (iron && !findsBay(site)) cost += 100;
      if (faction === 'glassbone' && distance(site, yard) > rules.glassbone.photonicLinkMaxTiles) cost += 100;
      if (nearest) cost -= 0.2 * Math.hypot(cx(site) - nearest.tx, cz(site) - nearest.tz);
    }
    if (next === 'refinery') {
      if (nearest) cost += Math.hypot(cx(site) - nearest.tx, cz(site) - nearest.tz) * 1.6;
      if (iron && power && !bay && !findsBay(power, site)) cost += 100;
    }
    if (next === 'droidbay' && power) {
      const range = gap(site, power);
      cost += range * 1.75;
      if (iron && range > rules.ironbloom.furnaceMaxTileGap) cost += 100;
    }
    if (cost < score) {
      score = cost;
      best = site;
    }
  }
  if (!best) return;
  e.setFlag('construction:tx', best.tx);
  e.setFlag('construction:tz', best.tz);
  e.setFlag('construction:x', cx(best) * TILE_SIZE);
  e.setFlag('construction:z', cz(best) * TILE_SIZE);
  e.setFlag('construction:type', next);
}
