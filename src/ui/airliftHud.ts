import { projectToScreen, WORLD_SIZE, type Mat4Like, type ScreenProjection } from '../engine/math.js';
import { renderX, renderZ } from '../engine/render/motion.js';
import { getDefShort, UNITS } from '../game/config.js';
import { canBoardDropship, DROPSHIP_CAPACITY, DROPSHIP_RANGE } from '../game/sim/airliftRules.js';
import type { UnitState } from '../game/types.js';
import { t } from '../i18n/format.js';

const PICKUP_RADIUS = 12;

export interface LiftAction {
  id: string;
  label: string;
  title: string;
  disabled: boolean;
  accentCyan: boolean;
  keyHint: null;
  className: string;
  tone: string;
  onClick: () => void;
}

/** Called only for the owner's selection. The manifests never enter hostile or observer inspectors. */
export function airliftActions(
  ships: UnitState[],
  selected: UnitState[],
  units: UnitState[],
  targeting: boolean,
  setTargeting: (active: boolean) => void,
  dispatch: (command: 'loadDropship' | 'unloadDropship', payload: Record<string, unknown>) => void
): LiftAction[] {
  const actions: LiftAction[] = [];
  const action = (
    id: string,
    label: string,
    title: string,
    disabled: boolean,
    accentCyan: boolean,
    onClick: () => void
  ) =>
    actions.push({
      id,
      label,
      title,
      disabled,
      accentCyan,
      onClick,
      keyHint: null,
      tone: 'cyan',
      className: 'comic-btn cmd-btn faction-action-btn',
    });

  const ship = ships.find((s) => (s.passengerCount ?? 0) < DROPSHIP_CAPACITY && !s.liftCooldown && !s.dropTarget);
  if (ship) {
    const selectedSquad = selected.filter((u) => canBoardDropship(u, ship));
    const squad = selectedSquad.length
      ? selectedSquad
      : units.filter(
          (u) =>
            u.team === ship.team &&
            u.state === 'IDLE' &&
            Math.hypot(u.x - ship.x, u.z - ship.z) <= PICKUP_RADIUS &&
            canBoardDropship(u, ship)
        );
    const label = t('uiHud.airlift.board', undefined, 'BOARD');
    action(
      'airlift-board',
      label,
      selectedSquad.length
        ? label
        : t('uiHud.airlift.pickup', { range: PICKUP_RADIUS }, 'Nearest idle infantry within {range}u'),
      squad.length === 0,
      !ship.passengerCount,
      () => dispatch('loadDropship', { dropshipId: ship.id, unitIds: squad.map((u) => u.id) })
    );
  } else if (ships.every((s) => (s.liftCooldown ?? 0) > 0)) {
    const s = Math.ceil(Math.min(...ships.map((u) => u.liftCooldown ?? 0)));
    const label = t('uiHud.airlift.refuel', { s }, 'REFUEL {s}s');
    action('airlift-refuel', label, label, true, false, () => {});
  }

  const loaded = ships.filter((u) => u.passengerCount);
  if (loaded.length > 0) {
    const zone = t('uiHud.airlift.dropZone', undefined, 'DROP ZONE');
    action('airlift-zone', zone, zone, false, targeting, () => setTargeting(!targeting));
    const unload = t('uiHud.airlift.unload', undefined, 'UNLOAD');
    action('airlift-unload', unload, unload, false, false, () => {
      setTargeting(false);
      for (const u of loaded) dispatch('unloadDropship', { dropshipId: u.id, x: u.x, z: u.z });
    });
  }
  return actions;
}

export function passengerManifest(ship: UnitState, faction: string): string {
  if (!ship.passengers?.length) return '';
  const types = new Map<string, number>();
  for (const p of ship.passengers) types.set(p.type, (types.get(p.type) ?? 0) + 1);
  return Array.from(types, ([type, n]) => n + '× ' + getDefShort(UNITS[type], faction)).join(' · ');
}

/** Mark the pickup radius while empty and the fixed flight boundary while carrying passengers. */
export function drawAirliftRange(
  ctx: CanvasRenderingContext2D,
  ship: UnitState,
  viewProj: Mat4Like,
  w: number,
  h: number,
  heightAt: (x: number, z: number) => number,
  scratch: ScreenProjection,
  alpha = 1
): void {
  if (ship.liftCooldown) return;
  const cx = ship.liftOrigin?.x ?? renderX(ship, alpha);
  const cz = ship.liftOrigin?.z ?? renderZ(ship, alpha);
  const r = ship.liftOrigin ? DROPSHIP_RANGE : PICKUP_RADIUS;
  const steps = ship.liftOrigin ? 112 : 48;
  ctx.save();
  ctx.beginPath();
  let connected = false;
  for (let i = 0; i <= steps; i++) {
    const angle = i * ((2 * Math.PI) / steps);
    const x = cx + Math.cos(angle) * r;
    const z = cz + Math.sin(angle) * r;
    const p =
      x < 0 || z < 0 || x >= WORLD_SIZE || z >= WORLD_SIZE
        ? null
        : projectToScreen(x, heightAt(x, z) + 0.1, z, viewProj, w, h, scratch);
    if (!p?.visible) {
      connected = false;
      continue;
    }
    if (connected) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
    connected = true;
  }
  ctx.setLineDash([10, 6]);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(6,18,26,.8)';
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = ship.liftOrigin ? '#ffcf68' : '#2cf6ff';
  ctx.stroke();
  ctx.restore();
}
