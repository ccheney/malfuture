import { REPAIR_CONFIG } from '../game/config.js';
import { wonderRepairDetails } from '../game/entityStats.js';
import { availableWonderSapper, hasWonderCrew, operationalSapper } from '../game/sim/structureRepair.js';
import { t } from '../i18n/format.js';

type RepairWorld = Parameters<typeof hasWonderCrew>[0];
type Structure = Parameters<typeof availableWonderSapper>[2] & { type: string; repairing?: boolean };

interface RepairControl {
  label: string;
  labels: string[];
  title: string;
  disabled: boolean;
  pressed: boolean | null;
}

export function repairModeLabel(): string {
  return t(
    'uiHud.mode.repair',
    { hp: Math.round(1 / REPAIR_CONFIG.manualAlloyPerHp), wonderHp: Math.round(1 / REPAIR_CONFIG.wonderAlloyPerHp) },
    'Repair · 1 Alloy / {hp} HP\nWonder · Sapper · 1 Alloy / {wonderHp} HP'
  );
}

/** The same wrench is a toggle for ordinary structures and a dispatch
 * order for Wonders. A mixed selection may perform both in one command. */
export function repairControl(
  sim: RepairWorld,
  playerTeam: number,
  selected: readonly Structure[],
  factionId: string
): RepairControl | null {
  let wonder: Structure | undefined;
  let normal = false;
  let repairing = false;
  for (const b of selected) {
    if (b.team !== playerTeam || b.hp <= 0 || (b.buildProgress ?? 1) < 1) continue;
    if (b.type === 'wonder') {
      if (b.hp < b.maxHp) wonder ??= b;
    } else if (b.hp < b.maxHp || b.repairing) {
      normal = true;
      repairing ||= Boolean(b.repairing);
    }
  }
  if (normal) {
    const repair = t('uiHud.cmd.repair', undefined, 'REPAIR');
    const inProgress = t('uiHud.cmd.repairing', undefined, 'REPAIRING');
    return {
      label: repairing && !wonder ? inProgress : repair,
      labels: [repair, inProgress],
      title: wonder
        ? repairModeLabel()
        : t(
            'uiHud.repair.manual',
            {
              rate: REPAIR_CONFIG.manualRate,
              hp: Math.round(1 / REPAIR_CONFIG.manualAlloyPerHp),
            },
            'Repair · {rate} HP/s · 1 Alloy per {hp} HP'
          ),
      disabled: false,
      pressed: wonder ? null : repairing,
    };
  }
  if (!wonder) return null;
  const available = availableWonderSapper(sim, playerTeam, wonder);
  const onSite = hasWonderCrew(sim, wonder);
  const enRoute =
    !onSite &&
    sim.units?.some(
      (u) =>
        u.team === playerTeam &&
        u.state === 'ENGINEER_ACTION' &&
        u.engineerTargetId === wonder.id &&
        operationalSapper(u)
    );
  const labels = {
    another: t('uiHud.repair.another', undefined, 'SEND ANOTHER SAPPER'),
    send: t('uiHud.repair.send', undefined, 'SEND SAPPER'),
    onSite: t('uiHud.repair.onSite', undefined, 'SAPPER ON SITE'),
    enRoute: t('uiHud.repair.enRoute', undefined, 'SAPPER EN ROUTE'),
    unavailable: t('uiHud.repair.unavailable', undefined, 'NO IDLE SAPPER'),
  };
  const label = available
    ? onSite || enRoute
      ? labels.another
      : labels.send
    : onSite
      ? labels.onSite
      : enRoute
        ? labels.enRoute
        : labels.unavailable;
  return {
    label,
    labels: Object.values(labels),
    title: wonderRepairDetails(factionId),
    disabled: !available,
    pressed: null,
  };
}
