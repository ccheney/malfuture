import { mapGamepadStateToCampaignAction, type CampaignControllerAction } from './campaignMenuShared.js';
import { listenerOptions, ownCleanup } from './lifetime.js';

/** Native buttons need a synthesized keypress on some controllers.
 * Activate on keydown and consume the browser's follow-up click. */
export function activateWarButton(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const button = event.target as HTMLButtonElement | null;
  if (button?.tagName !== 'BUTTON' || button.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) button.click();
}

/** Wait for release when entering a new screen. A held confirm on the
 * previous screen must never deploy, spend a refit or erase a record. */
export function watchCampaignPad(scope: object, onAction: (input: CampaignControllerAction) => void) {
  if (typeof navigator === 'undefined' || !navigator.getGamepads || typeof requestAnimationFrame !== 'function') return;
  let held: CampaignControllerAction | null | undefined;
  let stopped = false;
  let frame: number;
  const poll = () => {
    if (stopped) return;
    let input: CampaignControllerAction | null = null;
    try {
      for (const device of navigator.getGamepads()) {
        input = mapGamepadStateToCampaignAction(device);
        if (input) break;
      }
    } catch {
      return;
    }
    if (input && held !== undefined && input !== held) onAction(input);
    held = input;
    if (!stopped) frame = requestAnimationFrame(poll);
  };
  // Sample immediately so a new press before the first frame still counts.
  poll();
  ownCleanup(scope, () => {
    stopped = true;
    cancelAnimationFrame(frame);
  });
}

export function fieldControls(scope: object, root: HTMLElement, back: () => void, blocked?: () => boolean) {
  // Clicking open terrain can move focus off the HUD entirely. Handle
  // Back before the game's window listener opens the global command menu.
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented || event.key !== 'Escape' || blocked?.()) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) back();
    },
    listenerOptions(scope)
  );
  watchCampaignPad(scope, (input) => {
    if (blocked?.() || document.querySelector('dialog[open]')) return;
    if (input === 'back') return back();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button:enabled')];
    if (!buttons.length) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (input === 'confirm' && i >= 0) return buttons[i].click();
    const dir = input === 'up' || input === 'left' || input === 'prev_command' ? -1 : 1;
    buttons[i < 0 ? 0 : (i + dir + buttons.length) % buttons.length].focus();
  });
}
