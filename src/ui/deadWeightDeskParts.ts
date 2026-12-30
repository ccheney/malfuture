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
