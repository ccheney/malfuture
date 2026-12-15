import { t } from '../i18n/format.js';
import { UNITS } from '../game/config.js';
import { isSupportVehicle } from '../game/sim/supportOrders.js';
import { LOGISTICS } from '../game/sim/logisticsConfig.js';
import type { UnitState } from '../game/types.js';
import type { SimRepairDrone } from '../game/simulation.js';

export function acceptsStance(type: string): boolean {
  return isSupportVehicle(type) || Boolean(UNITS[type]?.weapon);
}

type Rig = Pick<UnitState, 'id' | 'empTimer' | 'logisticsSlots' | 'logisticsCooldown' | 'logisticsRebuild'>;
type Drone = Pick<SimRepairDrone, 'ownerUnitId' | 'slotIndex' | 'hp' | 'empTimer' | 'beamActive'>;
const glyphs = { docked: '■', flying: '▲', repairing: '✚', disabled: '×', rebuild: '◷' };
type BayState = keyof typeof glyphs;

function bayLabel(state: BayState, sec: number): string {
  switch (state) {
    case 'docked':
      return t('uiHud.support.docked', undefined, 'Docked');
    case 'flying':
      return t('uiHud.support.flying', undefined, 'In flight');
    case 'repairing':
      return t('uiHud.cmd.repairing', undefined, 'REPAIRING');
    case 'disabled':
      return t('uiHud.power.offline', undefined, 'OFFLINE');
    case 'rebuild':
      return t('uiHud.support.rebuild', { sec }, 'Rebuild · {sec}s');
  }
}

/** Docking preserves health. Only the first empty bay makes progress, and EMP pauses the clock. */
export function logisticsBays(rig: Rig, flight: readonly Drone[]) {
  let remaining = (rig.logisticsCooldown ?? 0) + LOGISTICS.rebuildSeconds - (rig.logisticsRebuild ?? 0);
  return Array.from({ length: LOGISTICS.droneCount }, (_, i) => {
    const drone = flight.find((d) => d.ownerUnitId === rig.id && d.slotIndex === i && d.hp > 0);
    const hp = Math.ceil(drone?.hp ?? rig.logisticsSlots?.[i] ?? LOGISTICS.droneHp);
    const sec = Math.ceil(remaining);
    const state: BayState = !hp
      ? 'rebuild'
      : (rig.empTimer ?? 0) > 0 || (drone?.empTimer ?? 0) > 0
        ? 'disabled'
        : drone?.beamActive
          ? 'repairing'
          : drone
            ? 'flying'
            : 'docked';
    if (!hp) remaining += LOGISTICS.rebuildSeconds;
    const title = t(
      'uiHud.support.bay',
      { slot: i + 1, state: bayLabel(state, sec), hp },
      'Bay {slot} · {state} · {hp} HP'
    );
    return { state, title, value: hp ? String(hp) : `${sec}s` };
  });
}

export class LogisticsBayStrip {
  readonly row = document.createElement('div');
  private readonly name = document.createElement('span');
  private readonly slots = Array.from({ length: LOGISTICS.droneCount }, () => document.createElement('span'));

  constructor() {
    this.row.hidden = true;
    this.row.className = 'logistics-bays';
    this.name.className = 'bar-label bar-label-drone';
    for (const item of this.slots) {
      item.className = 'logistics-bay nm';
      item.setAttribute('role', 'img');
    }
    this.row.append(this.name, ...this.slots);
  }

  sync(rig: Rig | null, flight: readonly Drone[], faction: string): void {
    if (this.row.hidden !== !rig) this.row.hidden = !rig;
    if (!rig) return;
    const name = t(`lore.${faction}.unit.logistics.drone`, undefined, t('uiHud.inspector.drones', undefined, 'DRONES'));
    if (this.name.textContent !== name) this.name.textContent = name;
    logisticsBays(rig, flight).forEach(({ state, title, value }, i) => {
      const item = this.slots[i];
      if (item.title === title) return;
      item.title = title;
      item.setAttribute('aria-label', title);
      item.dataset.state = state;
      item.textContent = `${glyphs[state]}  ${value}`;
    });
  }
}
