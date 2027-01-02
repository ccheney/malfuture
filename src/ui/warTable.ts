import type { WarOperation } from '../game/campaign/deadWeight/book.js';
import type { CampaignMapSpec } from '../game/map/campaign/types.js';
import { legendAppearance } from '../game/campaign/runtime/legendAppearances.js';
import { LEGENDS } from '../game/legendRoster.js';
import {
  legendAura,
  warBriefing,
  warCast,
  warCommand,
  warLegendTactic,
  warMode,
  warTheater,
} from '../i18n/deadWeight.js';
import { reportText as say } from '../i18n/warReports.js';
import { node, num } from './deadWeightDeskParts.js';
import { deskText as word } from './deadWeightDeskText.js';
import { portrait } from './legendHud.js';
import { equipmentReport, type Loadout } from './warLoadout.js';
import { refitCells, refitCrest } from './warRefitArt.js';
import { warTableMap } from './warTableMap.js';

type TableState = 'refit' | 'orders' | 'briefing';
interface TableOptions {
  readonly kind: TableState;
  readonly equipped?: Loadout;
  readonly extra?: string;
  readonly previous?: string;
}

function section(label: string, content: string) {
  const block = node('section', 'dwf-previous');
  block.append(node('span', 'dw-label', label), node('div', '', content));
  return block;
}

function tactics(op: WarOperation) {
  const panel = node('div', 'dwf-tactics');
  panel.append(node('h2', 'dw-label', word('tactics')), node('p', 'dwf-flexible', word('switchTactics')));
  for (const id of ['A', 'B'] as const) {
    const line = node('div', 'dwf-plan');
    line.append(node('b', '', id), node('span', '', op.plans[id]));
    panel.append(line);
  }
  if (op.code === 'A9') {
    const load = node('div', 'dwf-load');
    for (const [order, place, what] of [
      ['A', 'A3', 'Flagship → Triad'],
      ['B', 'E2', 'Flagship → Trench'],
    ]) {
      const line = node('div', '');
      line.append(node('b', '', order + ' · ' + place), node('span', '', say(what)));
      load.append(line);
    }
    panel.append(load);
  }
  panel.append(node('p', 'dwf-cost', op.stakes));
  return panel;
}

function legend(op: WarOperation) {
  const guest = LEGENDS[op.commandId];
  const panel = node('section', 'dwf-previous dwf-legend');
  panel.innerHTML = portrait(op.commandId);
  panel.title = say(guest.trait);
  const copy = node('div', '');
  const name = node('span', 'dw-label', say('Starting Legend') + ' · ' + say(guest.name));
  name.append(node('kbd', '', '0'));
  copy.append(name, node('div', '', legendAura(op.commandId)), node('div', '', warLegendTactic(op)));
  panel.append(copy);
  return panel;
}

/** The desk can brief a pending operation before it creates a simulation.
 * Orders use the exact same public survey while the field is paused. */
export function warTable(op: WarOperation, ground: CampaignMapSpec, options: TableOptions) {
  const head = node('header', 'dw-table-head');
  const badge = node('div', 'dw-crest');
  badge.append(refitCrest(op.commandId));
  const identity = node('div', 'dw-identity');
  const title = node('h1', 'dwf-title', op.title);
  title.id = 'dwf-title';
  identity.append(
    node('span', 'dw-label', warCommand(op.commandId).name + '  /  ' + word('operation') + ' ' + num(op.index)),
    title
  );
  const location = node('div', 'dw-scene');
  location.append(node('strong', '', op.location), node('span', 'dw-label', op.battle + '  /  ' + warMode(op.mode)));
  head.append(badge, identity, location);

  const layout = node('div', 'dwf-layout');
  const text = node('div', 'dwf-brief');
  text.tabIndex = 0;
  text.setAttribute('aria-label', word('orders'));
  text.append(node('h2', 'dw-label', word('orders')), node('p', 'dwf-objective', op.objective));
  if (options.extra) text.append(node('div', 'dwf-extra', options.extra));
  if (op.index === 1) text.append(node('p', 'dwf-copy dwf-context', warTheater()));
  text.append(node('p', 'dwf-account', warBriefing(op)), node('p', 'dwf-copy', op.situation));
  if (legendAppearance(op.commandId, op.id)) text.append(legend(op));

  const plot = node('section', 'dwf-plot');
  const map = warTableMap(op, ground);
  const mapFrame = node('div', 'dw-map-frame');
  mapFrame.append(map.root);
  const chart = node('div', 'dw-chart');
  const caption = node('h2', 'dw-label', word('strategicMap'));
  caption.append(node('b', '', '▲ N'));
  chart.append(caption, mapFrame);
  plot.append(chart);
  const info = node('aside', 'dwf-info');
  const load = options.equipped;
  if (load) {
    info.append(equipmentReport(load));
    map.highlight(refitCells(load.visit, load.choice), true);
  }
  const right = options.kind === 'refit' ? text : info;
  if (right === info) {
    info.tabIndex = 0;
    info.setAttribute('aria-label', word('tactics'));
  }
  right.append(tactics(op));
  if (options.previous) text.append(section(word('previous'), options.previous));
  if (op.index === 1 || options.kind === 'orders') info.append(section(word('command'), warCast(op.commandId)));
  const opposition = node('div', 'dwf-enemies');
  opposition.append(
    node('span', 'dw-label', word('enemies')),
    node('strong', '', op.enemies.map((id) => warCommand(id).name).join(' / '))
  );
  plot.append(opposition);
  layout.append(text, plot, info);
  return { head, layout, text, plot, info, highlight: map.highlight };
}
