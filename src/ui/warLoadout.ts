import type { CampaignCommandProfileRecord } from '../game/campaign/profiles.js';
import type { WarHomeChoice, WarVisit } from '../game/campaign/deadWeight/preparations.js';
import type { SurveyGridCoord } from '../game/campaign/types.js';
import { action, node } from './deadWeightDeskParts.js';
import { deskText as word } from './deadWeightDeskText.js';
import { listenerOptions } from './lifetime.js';
import { refitArt, refitCells } from './warRefitArt.js';

export interface Loadout {
  readonly visit: WarVisit;
  readonly choice: WarHomeChoice;
}

export function equipped(profile: CampaignCommandProfileRecord, visit?: WarVisit): Loadout | undefined {
  if (!visit) return;
  const record = profile.homeVisitRecords[visit.id];
  if (record.state === 'declined') return { visit, choice: 'skip' };
  const choice = record.choiceId;
  if (record.state === 'completed' && (choice === 'A' || choice === 'B')) return { visit, choice };
}

function equipment(visit: WarVisit, key: WarHomeChoice) {
  return key === 'skip' ? { title: word('unaltered'), effect: word('standardEffect') } : visit.choices[key];
}

export function equipmentReport({ visit, choice }: Loadout) {
  const report = node('div', 'dw-kit');
  report.dataset.warEquipped = choice;
  const item = equipment(visit, choice);
  const art = node('div', 'dw-art');
  art.append(refitArt(visit, choice, 'card'));
  const copy = node('div', 'dw-kit-copy');
  copy.append(
    node('span', 'dw-label', word('chosen')),
    node('strong', 'dwd-choice-title', item.title),
    node('span', 'dwd-copy', item.effect)
  );
  report.append(art, copy);
  return report;
}

interface LoadoutOptions {
  readonly scope: object;
  readonly visit: WarVisit;
  readonly deploy?: string;
  readonly onCommit: (key: WarHomeChoice) => void;
  readonly onInspect?: (cells: readonly SurveyGridCoord[], selected: boolean) => void;
}

/** A draft belongs to this one screen. Browsing equipment never writes a profile. */
export function chooseLoadout({ scope, visit, deploy, onCommit, onInspect }: LoadoutOptions) {
  const root = node('section', 'dwd-refit');
  const title = node('h2', 'dw-loadout-title', word('prepare'));
  const options = node('div', 'dwd-refit-options');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', word('loadout'));
  const preview = node('div', 'dw-showcase');
  const summary = node('div', 'dw-selection');
  summary.setAttribute('role', 'status');
  summary.append(node('span', 'dw-label', word('noSelection')));
  let selected: WarHomeChoice | undefined;
  let inspected: WarHomeChoice | undefined;
  let locked = false;
  const rows = new Map<WarHomeChoice, HTMLButtonElement>();
  const confirm = action(
    scope,
    deploy ?? word('confirm'),
    () => {
      if (locked || !selected) return;
      locked = true;
      confirm.disabled = true;
      confirm.textContent = word('savePending');
      for (const b of rows.values()) b.disabled = true;
      onCommit(selected);
    },
    'dwf-btn dwf-deploy chud-btn-deploy'
  );
  confirm.dataset.warCommit = 'true';
  confirm.disabled = true;

  // Until a selection exists, retain the last preview so moving across
  // the gap between buttons never resizes the tactical map.
  function inspect(key = selected ?? inspected, force = false) {
    if (locked || (!force && inspected === key)) return;
    inspected = key;
    for (const [id, row] of rows) row.classList.toggle('is-preview', id === key && key !== selected);
    if (!key) {
      preview.hidden = true;
      delete root.dataset.warPreview;
      onInspect?.([], false);
      return;
    }
    const item = equipment(visit, key);
    root.dataset.warPreview = key;
    const cells = refitCells(visit, key);
    const art = node('div', 'dw-art');
    art.append(refitArt(visit, key, 'showcase'));
    const label = node('span', 'dw-label', key === selected ? '✓ ' + word('selected') : word('preview'));
    if (cells.length) label.append(node('b', 'dw-at', cells.join(' / ')));
    const legend = node('div', 'dw-showcase-copy');
    legend.append(label, node('strong', 'dwd-choice-title', item.title));
    preview.replaceChildren(art, legend);
    preview.hidden = false;
    onInspect?.(cells, key === selected);
  }
  preview.hidden = true;
  for (const key of ['A', 'B', 'skip'] as const) {
    const item = equipment(visit, key);
    const button = action(
      scope,
      '',
      () => {
        if (locked) return;
        button.focus({ preventScroll: true });
        selected = key;
        root.dataset.warSelected = key;
        for (const [id, row] of rows) row.setAttribute('aria-pressed', String(id === key));
        summary.replaceChildren(
          node('span', 'dw-label', '✓ ' + word('selected')),
          node('strong', 'dwd-choice-title', item.title)
        );
        inspect(key, true);
        confirm.disabled = false;
        if (!deploy) confirm.textContent = key === 'skip' ? word('unaltered') : word('confirm');
      },
      'dwd-choice'
    );
    button.dataset.warHome = key;
    button.setAttribute('aria-pressed', 'false');
    const art = node('span', 'dw-art');
    art.append(refitArt(visit, key, 'card'));
    const copy = node('span', 'dw-choice-copy');
    copy.append(node('strong', 'dwd-choice-title', item.title), node('span', 'dwd-copy', item.effect));
    const marker = node('span', 'dw-check', '✓');
    marker.setAttribute('aria-hidden', 'true');
    button.append(art, copy, marker);
    button.addEventListener('pointerenter', () => inspect(key), listenerOptions(scope));
    button.addEventListener('pointerleave', () => inspect(), listenerOptions(scope));
    button.addEventListener('focus', () => inspect(key), listenerOptions(scope));
    button.addEventListener('blur', () => inspect(), listenerOptions(scope));
    button.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'ArrowRight' && selected) {
          e.preventDefault();
          e.stopPropagation();
          confirm.focus();
          return;
        }
        const delta =
          e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0;
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        const stack = Array.from(rows.values());
        stack[(stack.indexOf(button) + delta + stack.length) % stack.length].focus();
      },
      listenerOptions(scope)
    );
    rows.set(key, button);
    options.append(button);
  }
  root.append(title, options);
  function focus(key: WarHomeChoice = 'A') {
    rows.get(key)?.focus({ preventScroll: true });
    inspect(key);
  }
  return { root, preview, summary, confirm, inspect, focus };
}
