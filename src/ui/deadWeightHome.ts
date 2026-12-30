import { localVisit } from '../i18n/deadWeight.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';
import type { CampaignCommandProfileRecord } from '../game/campaign/profiles.js';
import type { CampaignHomeVisitId, SurveyGridCoord } from '../game/campaign/types.js';
import { visitForId, type WarHomeChoice, type WarEvidence } from '../game/campaign/deadWeight/preparations.js';
import type { CampaignLiveSimHandle } from './campaignSession.js';
import { disposeDom, listenerOptions } from './lifetime.js';
import { deskText as word } from './deadWeightDeskText.js';
import { action, node, num, refit, tag } from './deadWeightDeskParts.js';

interface WarHomeOptions {
  sim: CampaignLiveSimHandle;
  map: CampaignGameMap;
  profile: CampaignCommandProfileRecord;
  visitId: CampaignHomeVisitId;
  onLeave: (choice: WarHomeChoice | null) => void;
  focusLocation?: (x: number, z: number) => void;
}

export function mountWarHome(parent: HTMLElement, options: WarHomeOptions): { sync(): void; dispose(): void } {
  const { visitId, profile, sim, map } = options;
  const source = visitForId(visitId);
  if (!source) throw new Error('Unknown district.');
  const visit = localVisit(source);
  const scope = {};
  const root = node('aside', 'dwh');
  root.id = 'war-home';
  root.dataset.warCommand = visit.commandId;
  root.setAttribute('aria-label', visit.district);
  const panel = node('div', 'dwh-panel');
  panel.append(
    tag(word('operation') + ' ' + num(visit.chapter) + ' · ' + word('optional')),
    node('h2', 'dwh-title', visit.district)
  );
  const available = profile.homeVisitStates[visitId] === 'available';
  const line = node('div', 'dwh-evidence');
  line.setAttribute('aria-live', 'polite');
  line.hidden = true;
  let selected: SurveyGridCoord | undefined;
  const rows = new Map<SurveyGridCoord, HTMLButtonElement>();
  function show(spot: WarEvidence) {
    selected = spot.cell;
    const choice = visit.choices[spot.choice];
    line.replaceChildren(
      tag(spot.cell + ' · ' + spot.label),
      node('strong', 'dwd-choice-title', choice.title),
      node('p', 'dwd-copy', choice.effect)
    );
    line.hidden = false;
    for (const [cell, row] of rows) row.setAttribute('aria-pressed', String(cell === spot.cell));
  }
  const visited = (cell: SurveyGridCoord) => sim.campaignRuntime?.getFlag('dw:visited:' + cell) === true;
  const sights = node('div', 'dwh-sites');
  let target: SurveyGridCoord | undefined;
  const labelSites = () => {
    for (const spot of visit.evidence) {
      const button = rows.get(spot.cell)!;
      button.textContent =
        (visited(spot.cell) ? '✓ ' : target === spot.cell ? '› ' : '') + spot.cell + ' · ' + spot.label;
      button.dataset.visited = String(visited(spot.cell));
    }
  };
  for (const spot of visit.evidence) {
    const button = action(
      scope,
      '',
      () => {
        const p = map.campaign.cells[spot.cell].worldCenter;
        options.focusLocation?.(p.x, p.z);
        if (visited(spot.cell)) show(spot);
        else {
          const ids = (sim.units ?? []).filter((u) => u.team === 0 && !u.dead && u.hp > 0).map((u) => u.id);
          if (ids.length) sim.issueMove?.(ids, p.x, p.z);
          target = spot.cell;
          labelSites();
        }
      },
      'dwd-action'
    );
    button.dataset.warEvidence = spot.cell;
    rows.set(spot.cell, button);
    sights.append(button);
  }
  labelSites();
  let leaving = false;
  const leave = (choice: WarHomeChoice | null) => {
    if (leaving) return;
    leaving = true;
    options.onLeave(choice);
  };
  const back = action(
    scope,
    available ? word('decideLater') : word('backFromVisit'),
    () => leave(null),
    'dwd-action',
    'btn-war-home-back'
  );
  panel.append(sights, line, refit(scope, profile, visit, leave), back);
  root.append(panel);
  for (const evt of ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'contextmenu', 'click']) {
    root.addEventListener(evt, (e) => e.stopPropagation(), listenerOptions(scope));
  }
  parent.appendChild(root);
  const seen = new Set<SurveyGridCoord>();
  const sync = () => {
    for (const spot of visit.evidence) {
      if (seen.has(spot.cell) || !visited(spot.cell)) continue;
      seen.add(spot.cell);
      if (target === spot.cell) target = undefined;
      labelSites();
      if (selected !== spot.cell) show(spot);
    }
  };
  sync();
  return {
    sync,
    dispose() {
      disposeDom(scope);
      root.remove();
    },
  };
}
