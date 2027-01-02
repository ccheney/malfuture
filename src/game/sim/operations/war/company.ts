import { operationCode } from '../../../campaign/deadWeight/history.js';
import { warPlans } from '../../../campaign/deadWeight/roster.js';
import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import { FACILITY_TIERS, VETERANCY } from '../../../config.js';
import type { AirPassenger } from '../../../types.js';
import type { SimUnitState } from '../../../simulation.js';
import { reinforceFacility } from '../../economy.js';
import { type Battle, live } from './battle.js';

type Crew = Pick<AirPassenger, 'type' | 'vetRank' | 'vetXp' | 'kills'>;
const MAX_ESCORTS = 4;
const escorts = ['tank', 'droid', 'rocket', 'scout', 'flamer', 'skimmer', 'siege', 'railgun', 'interceptor', 'gunship'];

function escortTypes(op: WarOperation) {
  // Keep the authored headcount on the infiltration, convoy and small-squad routes.
  if (op.mode !== 'Build' || op.index < 3 || op.code === 'G5') return [];
  const plans = warPlans(op);
  return escorts.filter((type) => plans.units.includes(type));
}

// The same rules select survivors at victory and validate a saved roster on
// arrival. Match roles first so replacements never displace returning veterans.
function assignCrews(op: WarOperation, opening: readonly string[], candidates: Crew[]) {
  const types = [...opening];
  const crews = new Map<number, Crew>();
  const allowed = escortTypes(op);
  for (const crew of candidates) {
    let slot = types.findIndex((type, j) => type === crew.type && !crews.has(j));
    if (slot < 0) {
      if (types.length >= opening.length + MAX_ESCORTS || !allowed.includes(crew.type)) continue;
      slot = types.push(crew.type) - 1;
    }
    crews.set(slot, crew);
  }
  return { types, crews };
}

// Crew records are outcomes of this particular victory. Keep them separate from
// named story assets and never copy actors, positions or orders between maps.
export function recordCompany(b: Battle, next: WarOperation, opening: string[]) {
  const named = new Set(b.sites.filter((site) => site.kind === 'unit').map((site) => site.id));
  const survivors: Crew[] = [];
  const enlist = (u: AirPassenger | SimUnitState) => {
    if (u.team === 0 && u.hp > 0 && !named.has(u.id) && !b.flag('hull:' + u.id) && !b.sim.legends.special(u.id))
      survivors.push({ type: u.type, vetRank: u.vetRank, vetXp: u.vetXp ?? 0, kills: u.kills });
  };
  for (const u of b.units) {
    if (!live(u) || u.team !== 0 || u.isBroodling) continue;
    enlist(u);
    u.passengers?.forEach(enlist);
  }
  survivors.sort((a, b) => b.vetRank - a.vetRank || b.vetXp - a.vetXp || b.kills - a.kills);
  const { crews } = assignCrews(next, opening, survivors);
  let count = 0;
  for (const u of crews.values()) {
    b.result('crew' + count++, JSON.stringify([u.type, u.vetRank, u.vetXp, u.kills]));
  }
  b.result('returning', count);
  for (const type of ['yard', 'refinery', 'extractor']) {
    const tier = Math.max(
      1,
      ...b.buildings
        .filter((v) => v.team === 0 && v.type === type && v.hp > 0 && v.buildProgress >= 1)
        .map((v) => v.yardTier ?? 1)
    );
    if (tier > 1) b.result(type + 'Tier', tier);
  }
}

function decodeCrew(value: unknown): Crew | undefined {
  if (typeof value !== 'string') return;
  try {
    const [type, vetRank, vetXp, kills] = JSON.parse(value);
    if (
      typeof type === 'string' &&
      Number.isInteger(vetRank) &&
      VETERANCY[vetRank] &&
      Number.isFinite(vetXp) &&
      vetXp >= 0 &&
      Number.isSafeInteger(kills) &&
      kills >= 0
    )
      return { type, vetRank, vetXp, kills };
  } catch {
    // Missing or damaged records leave a replacement in the opening roster.
  }
}

export function returningCompany(b: Battle, opening: string[]) {
  const prev = operationCode(b.op.commandId, b.op.index - 1);
  const count = b.past(prev, 'returning');
  const candidates: Crew[] = [];
  if (typeof count === 'number') {
    for (let i = 0; i < Math.min(count, opening.length + MAX_ESCORTS); i++) {
      const crew = decodeCrew(b.past(prev, 'crew' + i));
      if (crew) candidates.push(crew);
    }
  }
  return assignCrews(b.op, opening, candidates);
}

export function refitCompany(b: Battle, units: SimUnitState[], crews: Map<number, Crew>) {
  for (const [slot, crew] of crews) {
    const unit = units[slot];
    if (!unit || unit.type !== crew.type) continue;
    unit.vetRank = crew.vetRank;
    unit.vetXp = crew.vetXp;
    unit.kills = crew.kills;
    b.sim._recalcUnitStats(unit);
    unit.hp = unit._prevHp = unit.maxHp;
  }
}

// Workshop upgrades travel as plans, including across squad-only missions.
export function refitWorks(b: Battle) {
  const cap = warPlans(b.op).maxYardTier;
  for (const v of b.buildings) {
    if (v.team !== 0 || (v.type !== 'yard' && v.type !== 'refinery' && v.type !== 'extractor')) continue;
    let tier = v.yardTier || 1;
    for (let i = 1; i < b.op.index; i++) {
      const saved = b.past(operationCode(b.op.commandId, i), v.type + 'Tier');
      if (typeof saved === 'number' && Number.isInteger(saved))
        tier = Math.max(tier, Math.min(saved, v.type === 'yard' ? cap : 3));
    }
    if (tier <= (v.yardTier || 1)) continue;
    v.yardTier = tier;
    if (v.type === 'yard') b.sim._applyYardTierStats(v, tier, { healDelta: true });
    else reinforceFacility(b.sim, v, FACILITY_TIERS[v.type][tier].hpBonus);
  }
}
