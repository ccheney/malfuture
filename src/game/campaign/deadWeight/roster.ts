import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
  type CampaignChapterRosterPolicy,
} from '../chapterRoster.js';
import { buildChapterPlansForMission, type CampaignChapterPlans } from '../types.js';
import type { WarOperation } from './book.js';

type Grant = Partial<Pick<CampaignChapterPlans, 'buildings' | 'units' | 'research' | 'specialRules' | 'maxYardTier'>>;

/** Local additions belong to a battle, never to standing progression. Supplied
 * vehicles and captured sites do not automatically teach their production plans. */
const local: Readonly<Record<string, Grant>> = {
  I2: { buildings: ['turret', 'wall', 'wallgate'], units: ['rocket'] },
  G2: { units: ['rocket'] },
  G3: { buildings: ['turret'] },
  C2: { units: ['rocket'], buildings: ['wall'] },
  A2: { buildings: ['turret', 'wall'], units: ['rocket'] },
  R2: { maxYardTier: 2, buildings: ['factory'], units: ['scout'] },
  R4: { specialRules: ['rustborn_packable_barracks_garage_yard'] },
  I5: { units: ['flamer'] },
  I6: { buildings: ['artillery'] },
  G5: { buildings: ['turret', 'obelisk'] },
  A6: { buildings: ['aegis_dome', 'launchpad', 'helipad'], units: ['interceptor'] },
  A7: { buildings: ['wonder'] },
  C6: { units: ['siege'], specialRules: ['chitin_crusher_morphs_unlocked'] },
  C7: { units: ['siege'], specialRules: ['chitin_crusher_morphs_unlocked'] },
};

export function warPlans(op: WarOperation): CampaignChapterPlans {
  if (op.mode === 'Detachment') return buildChapterPlansForMission(op.commandId, 1);
  const base = buildChapterPlansForMission(op.commandId, op.index);
  const grant = local[op.code];
  const merge = (key: 'units' | 'buildings' | 'research' | 'specialRules') => [
    ...new Set([...(base[key] ?? []), ...(grant?.[key] ?? [])]),
  ];
  const specialRules = merge('specialRules');
  const units = merge('units');
  return {
    ...base,
    maxYardTier: grant?.maxYardTier ?? base.maxYardTier,
    buildings: merge('buildings'),
    // The only R8 rigs are its two story chassis. An ordinary Factory cannot
    // bypass the mine-door encounter or generate an unlimited supply of rams.
    units: op.code === 'R8' ? units.filter((id) => id !== 'leviathan') : units,
    research: merge('research'),
    ...(specialRules.length ? { specialRules } : {}),
  };
}

export function resolveWarRoster(op: WarOperation): CampaignChapterRosterPolicy {
  return createCampaignChapterRosterFromPlans(op.commandId, op.index, warPlans(op), {
    team: 0,
    detachmentOnly: op.mode === 'Detachment',
  });
}

/** Same entry point for a pristine deployment and for reattaching the guards
 * after restoring a checkpoint. The non-player armies keep their own policies. */
export function applyWarRoster(sim: object, op: WarOperation): CampaignChapterRosterPolicy {
  return attachCampaignChapterRoster(sim, resolveWarRoster(op));
}
