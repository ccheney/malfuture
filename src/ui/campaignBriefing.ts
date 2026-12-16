import {
  SURVEY_GRID_COLS,
  SURVEY_GRID_ROWS,
  type CampaignMissionDef,
  type SurveyGridCoord,
} from '../game/campaign/types.js';
import type { CampaignBriefingView, CampaignObjectiveView } from './campaignHud.js';
import { bindRovingGroup } from './frontKeyboard.js';
import { storyArt } from './campaignPictures.js';

interface Site {
  coord: SurveyGridCoord;
  name: string;
  orders: number[];
}

// Only plot the printed objectives. A radio report about a different district
// doesn't establish a location here, even when both maps have a square B1.
export function briefingSites(mission: CampaignMissionDef, objectives: readonly CampaignObjectiveView[]): Site[] {
  const sites = new Map<SurveyGridCoord, Site>();
  for (const objective of mission.objectives) {
    if (objective.priority === 'hidden') continue;
    // Suggested construction sites follow the Yard and actual placements.
    if (mission.index === 2 && objective.kind === 'build') continue;
    const index = objectives.findIndex((o) => o.id === objective.id);
    if (index < 0) continue;
    for (const coord of objective.targetCoords ?? []) {
      const name = mission.map.grid[coord];
      if (!name) continue;
      const site = sites.get(coord) ?? { coord, name, orders: [] as number[] };
      if (!site.orders.includes(index)) site.orders.push(index);
      sites.set(coord, site);
    }
  }
  return [...sites.values()];
}

type Page = 'mission' | 'map' | 'history';
const artwork = {
  'opening-film': 'of-01-red-bathing-cap',
  'broadcast-1-missing-note': 'b1-missing-note',
  'broadcast-2-after-four': 'b2-night-service',
  'broadcast-3-public-hearing': 'b3-public-hearing',
} as const;

export function createBriefingPages(
  doc: Document,
  modal: HTMLElement,
  orders: HTMLElement,
  mission: CampaignMissionDef
) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, copy = '') => {
    const node = doc.createElement(tag);
    node.className = cls;
    if (copy) node.textContent = copy;
    return node;
  };
  const button = (cls: string, label: string, action: () => void) => {
    const b = make('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', action);
    return b;
  };
  const nav = make('div', 'plan-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Mission briefing');
  const map = make('div', 'chud-modal-body plan-map');
  const history = make('div', 'chud-modal-body plan-history');
  const pages = { mission: orders, map, history };
  const tabs = new Map<Page, HTMLButtonElement>();
  const select = (active: Page) => {
    for (const [key, tab] of tabs) {
      tab.setAttribute('aria-selected', String(active === key));
      tab.tabIndex = active === key ? 0 : -1;
      pages[key].hidden = active !== key;
    }
    pages[active].scrollTop = 0;
  };
  for (const [key, label] of [
    ['mission', 'Mission'],
    ['map', 'Sector map'],
    ['history', 'Broadcasts'],
  ] as const) {
    const tab = button('plan-tab lb', label, () => select(key));
    tabs.set(key, tab);
    tab.id = 'plan-tab-' + key;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'plan-' + key);
    pages[key].id = 'plan-' + key;
    pages[key].setAttribute('role', 'tabpanel');
    pages[key].setAttribute('aria-labelledby', tab.id);
    nav.appendChild(tab);
  }
  bindRovingGroup(nav, {
    itemSelector: 'button',
    orientation: 'horizontal',
    activateOnMove: true,
    onActivate: (b) => b.click(),
  });
  modal.append(nav, orders, map, history);
  select('mission');
  let picked: SurveyGridCoord | undefined;

  function plot(sites: Site[], rows: HTMLUListElement) {
    const grid = make('div', 'plan-grid nm');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', mission.map.location + ' sector map');
    const pins = new Map<SurveyGridCoord, HTMLButtonElement>();
    const labels = new Map<SurveyGridCoord, HTMLButtonElement>();
    const list = make('div', 'plan-sites');
    list.appendChild(make('h3', 'lb', 'Mission locations'));
    function mark(coord: SurveyGridCoord) {
      picked = coord;
      for (const [code, pin] of pins) {
        pin.setAttribute('aria-pressed', String(code === coord));
        labels.get(code)?.setAttribute('aria-pressed', String(code === coord));
      }
    }
    grid.appendChild(make('span', 'plan-axis'));
    for (const col of SURVEY_GRID_COLS) grid.appendChild(make('span', 'plan-axis', col));
    for (const row of SURVEY_GRID_ROWS) {
      grid.appendChild(make('span', 'plan-axis', row));
      for (const col of SURVEY_GRID_COLS) {
        const coord: SurveyGridCoord = `${col}${row}`;
        const site = sites.find((s) => s.coord === coord);
        if (!site) {
          grid.appendChild(make('span', 'plan-cell'));
          continue;
        }
        const pin = button('plan-cell plan-pin nm', coord, () => {
          mark(coord);
          labels.get(coord)?.scrollIntoView?.({ block: 'nearest' });
        });
        pin.setAttribute('aria-label', coord + ' · ' + site.name);
        pins.set(coord, pin);
        grid.appendChild(pin);
      }
    }
    for (const site of sites) {
      const label = button('plan-site', '', () => mark(site.coord));
      label.append(
        make('span', 'plan-code nm', site.coord),
        make('strong', '', site.name),
        make(
          'span',
          'plan-ref',
          (site.orders.length === 1 ? 'Objective ' : 'Objectives ') + site.orders.map((i) => i + 1).join(', ')
        )
      );
      labels.set(site.coord, label);
      list.appendChild(label);
    }
    for (const [index, li] of [...rows.children].entries()) {
      const links = make('div', 'plan-links');
      for (const site of sites.filter((s) => s.orders.includes(index))) {
        const node = button('plan-link', site.name, () => {
          select('map');
          mark(site.coord);
          pins.get(site.coord)?.focus?.();
        });
        node.setAttribute('aria-label', site.name + ' on sector map, ' + site.coord);
        links.appendChild(node);
      }
      if (links.children.length) li.appendChild(links);
    }
    map.replaceChildren(grid, list);
    if (sites.length) mark(sites.find((site) => site.coord === picked)?.coord ?? sites[0].coord);
  }
  function archive(records: CampaignBriefingView['broadcastRecords']) {
    const choices = make('div', 'plan-episodes');
    const pane = make('article', 'plan-episode');
    let selected = records.length - 1;
    const draw = () => {
      const rec = records[selected];
      if (!rec) return;
      for (const [index, b] of [...choices.children].entries())
        b.setAttribute('aria-pressed', String(index === selected));
      const notes = make('ul', 'plan-notes');
      for (const clue of rec.mandatoryClues) notes.appendChild(make('li', '', clue.text));
      pane.replaceChildren(make('h3', '', rec.title), make('p', '', rec.stakes), notes);
    };
    records.forEach((rec, i) => {
      const b = button('plan-episode-btn', '', () => {
        selected = i;
        draw();
      });
      const image = make('img', '');
      image.alt = '';
      image.src = storyArt(artwork[rec.broadcastId]);
      b.append(image, make('span', '', rec.title));
      choices.appendChild(b);
    });
    draw();
    history.replaceChildren(choices, pane);
  }
  return {
    update(brief: CampaignBriefingView, rows: HTMLUListElement) {
      const sites = briefingSites(mission, brief.objectives);
      tabs.get('map')!.hidden = !sites.length;
      tabs.get('history')!.hidden = !brief.broadcastRecords.length;
      nav.hidden = !sites.length && !brief.broadcastRecords.length;
      plot(sites, rows);
      archive(brief.broadcastRecords);
      if ([...tabs.values()].some((b) => b.hidden && b.getAttribute('aria-selected') === 'true')) select('mission');
    },
    back() {
      if (!orders.hidden) return false;
      select('mission');
      tabs.get('mission')?.focus?.();
      return true;
    },
  };
}
