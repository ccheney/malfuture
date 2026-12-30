import { operationFor } from '../game/campaign/deadWeight/book.js';
import { CAMPAIGN_COMMAND_ORDER, makeMissionId, type CampaignCommandId } from '../game/campaign/types.js';
import { getLocalizedFactionName, getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { localOperation } from '../i18n/deadWeight.js';
import { campaignBackdrop } from './campaignGallery.js';
import { FACTION_BRIEF_META } from './frontCommanders.js';
import { portraitUrl } from './holoPortrait.js';
import type { CampaignCommandProfileRecord } from '../game/campaign/profiles.js';
import type { WarHomeChoice, WarVisit } from '../game/campaign/deadWeight/preparations.js';
import { listenerOptions } from './lifetime.js';
import { deskText as word } from './deadWeightDeskText.js';

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
export function action(
  scope: object,
  label: string,
  perform: () => void,
  className = 'dwd-action',
  id?: string
): HTMLButtonElement {
  const button = node('button', className, label);
  button.type = 'button';
  if (id) button.id = id;
  button.addEventListener('click', perform, listenerOptions(scope));
  return button;
}
export const tag = (text: string) => node('span', 'dwd-label', text);
export const num = (value: number) => String(value).padStart(2, '0');

export function navigate<T>(event: KeyboardEvent, items: readonly T[], active: T, select: (next: T) => void): void {
  const at = items.indexOf(active);
  const direction =
    event.key === 'ArrowDown' || event.key === 'ArrowRight'
      ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
        ? -1
        : 0;
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : direction
          ? (at + direction + items.length) % items.length
          : -1;
  if (next < 0) return;
  event.preventDefault();
  event.stopPropagation();
  select(items[next]);
}

/** The five first engagements, visible before opening a save or committing to a command. */
export function campaignPreview(
  initial: CampaignCommandId,
  select: (id: CampaignCommandId, source: HTMLButtonElement) => void
) {
  const root = node('div', 'dw-preview');
  const scene = node('div', 'dw-preview-scene');
  const where = node('span', 'dw-preview-place');
  const title = node('strong', 'dw-preview-title');
  const goal = node('span', 'dw-preview-goal');
  scene.append(where, title, goal);
  const rail = node('div', 'dw-preview-rail');
  rail.setAttribute('role', 'group');
  rail.setAttribute('aria-label', word('forces'));
  root.append(scene, rail);
  const entries = new Map<CampaignCommandId, HTMLButtonElement>();
  const show = (id: CampaignCommandId) => {
    if (root.dataset.preview === id) return;
    const op = localOperation(operationFor(makeMissionId(id, 1))!);
    root.dataset.preview = id;
    scene.style.backgroundImage = campaignBackdrop(id);
    where.textContent = word('operation') + ' 01 · ' + op.location;
    title.textContent = op.title;
    goal.textContent = op.objective;
    for (const [command, button] of entries) {
      button.dataset.previewing = String(id === command);
    }
  };
  for (const id of CAMPAIGN_COMMAND_ORDER) {
    const button = action(root, '', () => select(id, button), 'dw-preview-command');
    const name = getLocalizedFactionName(id);
    button.dataset.previewCommand = id;
    button.tabIndex = id === initial ? 0 : -1;
    button.setAttribute('aria-label', name + ' · ' + word('desk'));
    button.title = name;
    button.style.setProperty('--dw-side', FACTION_BRIEF_META[id].color);
    const face = node('img', 'dw-preview-face');
    face.src = portraitUrl(id);
    face.alt = '';
    face.draggable = false;
    button.append(face, node('span', 'dw-preview-name', getLocalizedFactionShort(id)));
    button.addEventListener('pointerenter', () => show(id), listenerOptions(button));
    button.addEventListener(
      'focus',
      () => {
        show(id);
        for (const [command, other] of entries) other.tabIndex = command === id ? 0 : -1;
      },
      listenerOptions(button)
    );
    button.addEventListener(
      'keydown',
      (event) => navigate(event, CAMPAIGN_COMMAND_ORDER, id, (next) => entries.get(next)?.focus()),
      listenerOptions(button)
    );
    entries.set(id, button);
    rail.append(button);
  }
  show(initial);
  return root;
}

/** Same commands both on the desk and in a 3D district. A commitment takes a
 * second press so a player can read the tradeoffs before fitting one. */
export function refit(
  scope: object,
  profile: CampaignCommandProfileRecord,
  visit: WarVisit,
  onChoice: (choice: WarHomeChoice) => void
): HTMLElement {
  const root = node('div', 'dwd-refit');
  const record = profile.homeVisitRecords[visit.id];
  const chosen = record.choiceId === 'A' || record.choiceId === 'B' ? visit.choices[record.choiceId] : undefined;
  if (record.state !== 'available') {
    root.append(
      tag(word('operation') + ' ' + num(visit.chapter) + ' · ' + (chosen ? word('chosen') : word('unaltered')))
    );
    if (chosen) root.append(node('strong', 'dwd-choice-title', chosen.title), node('span', 'dwd-copy', chosen.effect));
    return root;
  }
  const options = node('div', 'dwd-refit-options');
  const confirmation = node('div', 'dwd-refit-commit');
  const summary = node('div', 'dwd-refit-summary');
  let selected: WarHomeChoice = 'skip';
  let trigger: HTMLButtonElement;
  const confirm = action(scope, word('confirm'), () => onChoice(selected), 'dwd-action dwd-fill');
  confirm.dataset.warCommit = 'true';
  const cancel = action(scope, word('cancel'), () => {
    options.hidden = false;
    confirmation.hidden = true;
    trigger.focus();
  });
  confirmation.append(summary, cancel, confirm);
  confirmation.hidden = true;
  for (const key of ['A', 'B', 'skip'] as const) {
    const choice = key === 'skip' ? { title: word('skip'), effect: word('unaltered') } : visit.choices[key];
    const button = action(
      scope,
      '',
      () => {
        selected = key;
        trigger = button;
        summary.replaceChildren(
          node('strong', 'dwd-choice-title', choice.title),
          node('span', 'dwd-copy', choice.effect)
        );
        confirm.textContent = key === 'skip' ? word('skip') : word('confirm');
        options.hidden = true;
        confirmation.hidden = false;
        confirm.focus();
      },
      'dwd-choice'
    );
    button.dataset.warHome = key;
    button.append(node('strong', 'dwd-choice-title', choice.title), node('span', 'dwd-copy', choice.effect));
    options.append(button);
  }
  root.append(tag(word('operation') + ' ' + num(visit.chapter) + ' · ' + word('preparation')), options, confirmation);
  return root;
}
