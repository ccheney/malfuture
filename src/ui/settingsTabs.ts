import { bindRovingGroup } from './frontKeyboard.js';

/** All entry points share the same persisted controls and active tab. */
export function bindSettingsTabs(
  dialog: HTMLDialogElement,
  onChange: () => void,
  listeners?: AddEventListenerOptions
): void {
  const list = dialog.querySelector<HTMLElement>('#settings-tabs');
  if (!list) return;
  const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  for (const tab of tabs) {
    tab.addEventListener(
      'click',
      () => {
        if (tab.getAttribute('aria-selected') === 'true') return;
        onChange();
        for (const item of tabs) {
          const active = item === tab;
          item.setAttribute('aria-selected', String(active));
          item.tabIndex = active ? 0 : -1;
          const panel = dialog.ownerDocument.getElementById(item.getAttribute('aria-controls') || '');
          if (panel) panel.hidden = !active;
        }
      },
      listeners
    );
  }
  bindRovingGroup(list, { itemSelector: '[role="tab"]' }, listeners);
}
