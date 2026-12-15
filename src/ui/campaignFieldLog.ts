import { resolveCampaignVoiceLineUrl, type PlayCampaignRecording } from '../engine/campaign/liveAudioBridge.js';
import type { CampaignMissionDef, SurveyGridCoord } from '../game/campaign/types.js';
import type { CampaignBookTabId, CampaignCaptionItemView, CampaignHudViewModel } from './campaignHud.js';
import { briefingSites } from './campaignBriefing.js';
import { reserveButtonLabels } from './domUtils.js';

interface LogOptions {
  mission: CampaignMissionDef | null;
  panels: Record<CampaignBookTabId, HTMLElement>;
  focus?: (coord: SurveyGridCoord) => void;
  archive?: () => void;
  play?: PlayCampaignRecording;
}

// This reader receives only orders and dispatches already visible to this player.
// Never resolve a place by looking up a hidden objective or a live entity.
export function createCampaignFieldLog(doc: Document, { mission, panels, focus, archive, play }: LogOptions) {
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => {
    const el = doc.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  function fold(parent: HTMLElement, label: string) {
    const details = node('details', 'field-fold');
    const body = node('div', 'field-fold-body');
    details.append(node('summary', '', label), body);
    parent.appendChild(details);
    return { details, body };
  }
  function location(coord: SurveyGridCoord, label: string) {
    if (!focus) return node('span', 'field-place', label);
    const link = node('button', 'field-place', label + ' (' + coord + ')');
    link.type = 'button';
    link.title = 'Show ' + label + ' on the map';
    link.setAttribute('aria-label', link.title + ', sector ' + coord);
    link.addEventListener('click', () => focus(coord));
    return link;
  }
  const orders = node('div', 'field-now');
  const risks = node('div', 'field-risks');
  panels.orders.append(orders, risks);
  const route = fold(panels.orders, 'Mission steps');
  const extra = fold(panels.orders, 'Optional job');
  const abandon = node('button', 'bt dg chud-book-sj-abandon', 'Abandon side job');
  abandon.type = 'button';
  const broadcasts = fold(panels.orders, 'Earlier broadcasts');

  const reports = node('div', 'field-reports');
  panels.discoveries.appendChild(reports);
  if (archive) {
    const section = node('section', 'field-archive');
    const open = node('button', 'bt chud-book-archive', 'Civilian archive');
    open.type = 'button';
    open.addEventListener('click', archive);
    section.append(
      open,
      node(
        'p',
        '',
        'Letters, newspapers and recordings from Vesper. Your collection stays with this faction between missions.'
      )
    );
    panels.discoveries.appendChild(section);
  }
  const places = fold(panels.discoveries, 'Places from the briefing');
  const calls = node('div', 'field-calls');
  panels.log.appendChild(calls);
  let playing: string | null = null;
  let stop: (() => void) | null = null;
  const stopRadio = () => {
    stop?.();
    stop = null;
    playing = null;
  };
  const buttons = new Map<string, HTMLButtonElement>();
  function mark(id: string, active: boolean) {
    const button = buttons.get(id);
    if (!button) return;
    button.textContent = active ? 'Stop' : 'Play';
    button.setAttribute('aria-pressed', String(active));
  }
  function call(c: CampaignCaptionItemView) {
    const row = node('article', 'field-call');
    const head = node('div', 'field-call-head');
    head.append(node('strong', '', c.speaker || 'Field radio'), node('time', 'nm', c.timeText));
    const url = c.voiceCueId && resolveCampaignVoiceLineUrl(c.voiceCueId);
    if (url && play) {
      const button = node('button', 'bt field-play');
      button.type = 'button';
      reserveButtonLabels(button, 'Play', 'Stop', 'Muted');
      buttons.set(c.id, button);
      mark(c.id, playing === c.id);
      button.addEventListener('click', () => {
        const wasPlaying = playing === c.id;
        stopRadio();
        if (wasPlaying) return;
        playing = c.id;
        mark(c.id, true);
        const reset = () => {
          if (playing !== c.id) return;
          mark(c.id, false);
          playing = null;
          stop = null;
        };
        stop = play(url, reset);
        if (!stop) {
          reset();
          button.textContent = 'Muted';
          button.title = 'Voice playback unavailable. Check audio settings.';
        }
      });
      head.appendChild(button);
    } else head.appendChild(node('span', 'field-source', 'Text only'));
    row.append(head, node('p', '', c.verbatimText || c.soundDescription));
    if (!url && c.verbatimText && c.soundDescription && c.verbatimText !== c.soundDescription)
      row.appendChild(node('small', 'field-source', c.soundDescription));
    return row;
  }
  let callKey = '';
  function render(vm: CampaignHudViewModel, history: ReadonlyMap<string, CampaignCaptionItemView>) {
    const key = JSON.stringify([...history.values()]);
    if (key !== callKey) {
      callKey = key;
      buttons.clear();
      calls.replaceChildren(...[...history.values()].reverse().map(call));
      if (!history.size)
        calls.appendChild(node('p', 'field-empty', 'Your squad’s radio calls will appear here as they come in.'));
    }
    const objectives = vm.live.objectives.filter((o) => o.status !== 'superseded');
    const active = objectives.filter((o) => o.status === 'active' || o.status === 'failed');
    if (!active.length) active.push(...objectives.filter((o) => o.status === 'pending').slice(0, 1));
    const sites = mission ? briefingSites(mission, objectives) : [];
    orders.replaceChildren();
    for (const o of active) {
      const section = node('section', 'field-current');
      const label = node('div', 'field-heading', 'Current order');
      if (o.countText) label.appendChild(node('span', 'nm', o.countText));
      section.append(label, node('h3', '', o.title));
      const targets = sites.filter((s) => s.orders.includes(objectives.indexOf(o)));
      if (targets.length) {
        const row = node('div', 'field-places');
        row.appendChild(node('span', 'field-source', focus ? 'Map sectors' : 'Locations'));
        for (const s of targets) row.appendChild(location(s.coord, s.name));
        section.appendChild(row);
      }
      orders.appendChild(section);
    }
    if (!active.length) orders.appendChild(node('p', '', vm.briefing.order));
    const other = objectives.filter((o) => !active.includes(o));
    route.details.hidden = !other.length;
    route.body.replaceChildren(
      ...other.map((o) => {
        const step = node('p', 'field-step');
        step.append(
          node('strong', 'field-source', o.status === 'completed' ? 'Done' : 'Next'),
          node('span', '', o.title)
        );
        return step;
      })
    );
    const losses = missionRisks(vm.briefing);
    risks.hidden = !losses.length;
    risks.replaceChildren();
    if (losses.length) {
      risks.appendChild(
        node('strong', '', mission?.id === 'ironbloom-01' ? 'Protect the convoy' : 'Failure conditions')
      );
      for (const loss of losses) risks.appendChild(node('p', '', loss));
    }
    const sj = vm.live.sideJob;
    extra.details.hidden = !sj;
    abandon.hidden = !sj?.canAbandon;
    abandon.disabled = abandon.hidden;
    if (sj) {
      const summary = extra.details.querySelector('summary')!;
      summary.textContent =
        (sj.status === 'active'
          ? 'In progress'
          : sj.status === 'completed'
            ? 'Completed'
            : sj.status === 'abandoned'
              ? 'Abandoned'
              : 'Optional') +
        ' · ' +
        sj.title;
      const trail = node('div', 'field-places');
      for (const coord of [sj.coord, sj.returnCoord]) {
        if (!coord) continue;
        if (trail.children.length) trail.appendChild(node('span', 'field-source', 'to'));
        trail.appendChild(location(coord, mission?.map.grid[coord] ?? 'Sector ' + coord));
      }
      extra.body.replaceChildren(
        node('p', '', sj.physicalRule),
        trail,
        node('p', 'field-source', (sj.rewardPaid ? 'Received · ' : 'Reward · ') + sj.rewardSummary),
        abandon
      );
    }
    broadcasts.details.hidden = !vm.briefing.broadcastRecords.length;
    broadcasts.body.replaceChildren(
      ...vm.briefing.broadcastRecords.map((rec) => {
        const entry = node('section', 'field-summary');
        entry.append(node('h4', '', rec.title), node('p', '', rec.order), node('p', '', rec.stakes));
        for (const clue of rec.mandatoryClues) entry.appendChild(node('p', 'field-source', clue.text));
        if (rec.dispatchBoardNote) entry.appendChild(node('p', '', rec.dispatchBoardNote));
        return entry;
      })
    );
    const crew = vm.discoveries.filter((d) => d.kind === 'witnessed');
    reports.replaceChildren(
      ...crew
        .slice()
        .reverse()
        .map((d) => {
          const report = node('article', 'field-report');
          const by = d.witnessLabel && !/^(unit:|friendly_|\d+$)/.test(d.witnessLabel) ? d.witnessLabel : 'your squad';
          report.append(node('div', 'field-source', 'Reported by ' + by), node('h4', '', d.title));
          if (d.summary && d.summary !== d.title) report.appendChild(node('p', '', d.summary));
          if (d.coord && mission?.map.grid[d.coord]) report.appendChild(location(d.coord, mission.map.grid[d.coord]!));
          return report;
        })
    );
    if (!crew.length)
      reports.appendChild(
        node('p', 'field-empty', 'No field reports yet. Your units report what they find as they explore.')
      );
    const addresses = vm.briefing.knownAddresses.filter((a) => !a.claim);
    places.details.hidden = !addresses.length;
    places.body.replaceChildren(
      ...addresses.map((a) => {
        const site = node('div', 'field-address');
        const local = a.id.startsWith('obj-coord:') && a.coord;
        site.append(
          local ? location(local, a.label) : node('strong', '', a.label),
          node('span', 'field-source', a.district || a.source)
        );
        return site;
      })
    );
  }
  return { render, abandon, stopRadio };
}

function missionRisks(brief: CampaignHudViewModel['briefing']): string[] {
  const out = new Set<string>();
  for (const entry of brief.irreversibleLosses) {
    out.add(entry.detail ? entry.name + ' — ' + entry.detail : entry.name);
  }
  return [...out];
}
