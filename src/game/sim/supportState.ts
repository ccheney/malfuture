import type { UnitState } from '../types.js';
import type { SimRepairDrone } from '../simulation.js';
import { readSupportOrder } from './supportOrders.js';

export type SupportState = Pick<
  UnitState,
  'logisticsSlots' | 'logisticsCooldown' | 'logisticsRebuild' | 'logisticsDry' | 'supportOrder' | 'recentHullDamage'
>;

/** Saves and delta baselines must not alias arrays that change every tick. */
export function copySupportState(u: SupportState): SupportState | undefined {
  if (!u.logisticsSlots && !u.supportOrder && !u.recentHullDamage?.length) return undefined;
  const state: SupportState = {};
  if (u.logisticsSlots) {
    state.logisticsSlots = u.logisticsSlots.slice();
    state.logisticsCooldown = u.logisticsCooldown ?? 0;
    state.logisticsRebuild = u.logisticsRebuild ?? 0;
    state.logisticsDry = u.logisticsDry ?? 0;
  }
  if (u.supportOrder) state.supportOrder = { ...u.supportOrder, escortIds: u.supportOrder.escortIds.slice() };
  if (u.recentHullDamage?.length) state.recentHullDamage = u.recentHullDamage.slice();
  return state;
}

export function applySupportState(u: UnitState, state?: SupportState): void {
  if (!state && !u.supportOrder && !u.recentHullDamage && !u.logisticsSlots) return;
  u.recentHullDamage = state?.recentHullDamage?.slice();
  u.supportOrder = readSupportOrder(state?.supportOrder);
  if (u.type === 'logistics') {
    if (state?.logisticsSlots) u.logisticsSlots = state.logisticsSlots.slice();
    u.logisticsCooldown = state?.logisticsCooldown ?? 0;
    u.logisticsRebuild = state?.logisticsRebuild ?? 0;
    u.logisticsDry = state?.logisticsDry ?? 0;
  }
}

export function copyDrone<T extends { recentHullDamage?: number[] }>(d: T): T {
  return { ...d, recentHullDamage: d.recentHullDamage?.slice() };
}

/** Optional tail on the existing flying repair drone row. */
export function droneStatus(d: SimRepairDrone) {
  return {
    ownerUnitId: d.ownerUnitId,
    slotIndex: d.slotIndex,
    lockTime: d.lockTime,
    approachTime: d.approachTime,
    approachDistance: d.approachDistance,
    targetId: d.targetId,
    targetKind: d.targetKind,
    empTimer: d.empTimer,
    radius: d.radius,
    speed: d.speed,
    hoverHeight: d.hoverHeight,
    healRate: d.healRate,
    orbitPhase: d.orbitPhase,
    recentHullDamage: d.recentHullDamage?.slice(),
  };
}

/** Binary packets omit undefined values. Clear lost locks even on an existing guest entity. */
export function applyDroneStatus(d: SimRepairDrone, raw: unknown): void {
  const status = raw as ReturnType<typeof droneStatus> | undefined;
  d.recentHullDamage = status?.recentHullDamage?.slice();
  d.empTimer = status?.empTimer ?? 0;
  if (!status && d.ownerUnitId == null) return;
  d.ownerUnitId = status?.ownerUnitId;
  d.slotIndex = status?.slotIndex;
  d.targetId = status?.targetId;
  d.targetKind = status?.targetKind;
  d.lockTime = status?.lockTime;
  d.approachTime = status?.approachTime;
  d.approachDistance = status?.approachDistance;
  d.radius = status?.radius ?? 0.45;
  d.speed = status?.speed;
  d.hoverHeight = status?.hoverHeight;
  d.healRate = status?.healRate;
  d.orbitPhase = status?.orbitPhase;
}
