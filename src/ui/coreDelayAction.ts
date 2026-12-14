import {
  CORE_DELAY_SECONDS,
  MAX_CORE_SACRIFICES,
  coreDelayOffer,
  type DelayKind,
  type CoreDelayPayload,
} from '../game/coreDelay.js';
import { t } from '../i18n/format.js';
import type { ExpansionHudCallbacks } from './expansionHud.js';

interface Control {
  row: HTMLElement;
  button: HTMLButtonElement;
  cost: HTMLElement;
  budget: HTMLElement;
  payload: CoreDelayPayload | null;
}

/** All countdowns share the same match allowance and input guard. */
export class CoreDelayActions {
  private readonly controls = new Map<DelayKind, Control>();
  private readonly callbacks: ExpansionHudCallbacks;
  private world: object | null = null;
  private team = -1;
  private lockedUntil = 0;

  constructor(callbacks: ExpansionHudCallbacks) {
    this.callbacks = callbacks;
  }

  mount(kind: DelayKind, host: HTMLElement | null): void {
    if (!host || this.controls.has(kind)) return;
    host.querySelector('.core-delay-action')?.remove();
    const row = document.createElement('div');
    row.className = 'core-delay-action';
    row.hidden = true;
    const button = document.createElement('button');
    button.id = `core-delay-${kind}`;
    button.type = 'button';
    button.className = 'core-delay-button';
    button.disabled = true;
    const cost = document.createElement('span');
    cost.id = `${button.id}-cost`;
    const time = document.createElement('span');
    time.id = `${button.id}-duration`;
    time.className = 'core-delay-time';
    time.textContent = t('uiHud.ascendance.delayTime', { seconds: CORE_DELAY_SECONDS }, '+{seconds}s');
    const budget = document.createElement('span');
    budget.id = `${button.id}-remaining`;
    budget.className = 'core-delay-remaining';
    const objective = kind === 'siege_clock' ? 'monolith-clock-progress' : `ascendance-${kind}-title`;
    button.setAttribute('aria-labelledby', `${objective} ${cost.id} ${time.id}`);
    button.setAttribute('aria-describedby', budget.id);
    button.append(cost, time);
    row.append(button, budget);
    const control: Control = { row, button, cost, budget, payload: null };
    this.controls.set(kind, control);
    // The siege clock itself jumps the camera. Keep this action separate.
    for (const event of ['pointerdown', 'click', 'dblclick']) row.addEventListener(event, (e) => e.stopPropagation());
    button.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
    });
    button.addEventListener('click', (e) => {
      if (
        e.detail > 1 ||
        button.disabled ||
        row.hidden ||
        !this.world ||
        !control.payload ||
        performance.now() < this.lockedUntil
      )
        return;
      // Never transfer a click to a newly claimed objective or a different
      // Core if the clock or vault changed since the last rendered frame.
      const next = coreDelayOffer(this.world, this.team, kind)?.payload;
      if (
        !next ||
        next.coreId !== control.payload.coreId ||
        next.targetTeam !== control.payload.targetTeam ||
        next.buildingId !== control.payload.buildingId
      )
        return;
      if (!this.callbacks.onDispatchCommand?.('sacrificeCore', { ...next })) return;
      this.lockedUntil = performance.now() + 800;
      for (const action of this.controls.values()) action.button.disabled = true;
      this.callbacks.onUiClick?.();
    });
    host.appendChild(row);
  }

  sync(kind: DelayKind, sim: object, team: number, visible: boolean): void {
    const control = this.controls.get(kind);
    if (!control) return;
    if (this.world !== sim || this.team !== team) {
      this.world = sim;
      this.team = team;
      this.lockedUntil = 0;
    }
    const offer = visible && this.callbacks.onDispatchCommand ? coreDelayOffer(sim, team, kind) : null;
    const { row, button, cost, budget } = control;
    control.payload = offer?.payload ?? null;
    const hidden = !offer;
    if (row.hidden !== hidden) row.hidden = hidden;
    const disabled = !control.payload || performance.now() < this.lockedUntil;
    if (button.disabled !== disabled) button.disabled = disabled;
    if (!offer) return;
    const label =
      !offer.banked && offer.remaining > 0
        ? t('uiHud.ascendance.needCore', undefined, 'Need 1 Core')
        : t('uiHud.ascendance.sacrificeCore', undefined, 'Sacrifice 1 Core');
    const left = t(
      'uiHud.ascendance.delaysLeft',
      { count: offer.remaining, max: MAX_CORE_SACRIFICES },
      '{count}/{max} left'
    );
    if (cost.textContent !== label) cost.textContent = label;
    if (budget.textContent !== left) budget.textContent = left;
  }
}
