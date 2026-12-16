import { sideJobStory } from '../game/campaign/runtime/sideJobStories.js';
import type { CampaignRuntimeStateSnapshot } from '../game/campaign/runtime/types.js';
import type { CampaignMissionDef, CampaignSideJobSpec, SurveyGridCoord } from '../game/campaign/types.js';

export interface NamedPlace {
  readonly coord: SurveyGridCoord;
  readonly name: string;
  readonly alternative?: boolean;
}

export interface JobReport {
  readonly speaker: string | null;
  readonly line: string;
  readonly payoff: string | null;
  readonly scout?: SurveyGridCoord;
  readonly sites: readonly NamedPlace[];
}

// Only authored job sites and this run's decisions can appear in the report.
// The offer is never a receipt, including after a checkpoint retry.
export function jobReport(
  mission: CampaignMissionDef | null,
  spec: CampaignSideJobSpec,
  state: CampaignRuntimeStateSnapshot
): JobReport {
  const { status, rewardPaid } = state.sideJobs[spec.id];
  const story = sideJobStory(state.scenarioId, state.flags, state.difficulty);
  const completed = status === 'completed';
  const missed = !completed && (status === 'abandoned' || state.outcome === 'victory');
  const sites: NamedPlace[] = [];
  function add(coord: SurveyGridCoord, alternative = false) {
    const name = mission?.map.grid[coord];
    if (name) sites.push({ coord, name, alternative });
  }
  const delivery = spec.returnCoord && spec.returnCoord !== spec.acceptCoord;
  if (status !== 'active' || missed || !delivery) add(spec.acceptCoord);
  if (delivery && spec.returnCoord) {
    const rill = mission?.id === 'glassbone-02';
    const choice = rill && !missed && status === 'active' && !state.flags['gb02:key'];
    if (choice || (rill && completed && state.flags['gb02:key'])) add('D5');
    add(spec.returnCoord, choice);
  }
  const showPayoff = completed ? story?.rewardGrantedNow !== false : !missed && !rewardPaid;
  const scout = completed && story?.rewardGrantedNow ? story.grant.scout : undefined;
  const revealed = scout && mission?.map.grid[scout];
  return {
    speaker: completed || missed ? null : (story?.speaker ?? null),
    line: completed ? (story?.thanks ?? '') : missed ? (story?.missed ?? '') : (story?.request ?? spec.physicalRule),
    payoff: revealed ? 'Scouted · ' + revealed : showPayoff ? (story?.reward ?? spec.rewardSummary) : null,
    ...(revealed ? { scout } : {}),
    sites,
  };
}

export function namedPlaces(doc: Document, sites: readonly NamedPlace[], focus?: (coord: SurveyGridCoord) => void) {
  const trail = doc.createElement('div');
  trail.className = 'job-trail';
  for (const { coord, name, alternative } of sites) {
    if (trail.children.length) {
      const join = doc.createElement('span');
      join.textContent = alternative ? 'or' : 'to';
      trail.appendChild(join);
    }
    const pin = doc.createElement(focus ? 'button' : 'span');
    pin.className = 'job-place';
    pin.textContent = name;
    if (focus) {
      pin.setAttribute('type', 'button');
      pin.title = 'Show ' + name + ' on the map';
      pin.setAttribute('aria-label', pin.title);
      pin.addEventListener('click', () => focus(coord));
    }
    trail.appendChild(pin);
  }
  return trail;
}

export function jobDetails(doc: Document, report: JobReport, focus?: (coord: SurveyGridCoord) => void) {
  const content = doc.createElement('div');
  content.className = 'job-details';
  if (report.line) {
    const line = doc.createElement('p');
    line.className = 'job-line';
    if (report.speaker) {
      const speaker = doc.createElement('strong');
      speaker.textContent = report.speaker;
      const request = doc.createElement('span');
      request.textContent = ' “' + report.line + '”';
      line.append(speaker, request);
    } else line.textContent = report.line;
    content.appendChild(line);
  }
  if (report.sites.length) content.appendChild(namedPlaces(doc, report.sites, focus));
  if (report.payoff) {
    const scout = report.scout;
    const payoff = doc.createElement(scout && focus ? 'button' : 'strong');
    payoff.className = 'job-payoff';
    payoff.textContent = report.payoff;
    if (scout && focus) {
      payoff.setAttribute('type', 'button');
      payoff.title = 'Show scouted area on the map';
      payoff.addEventListener('click', () => focus(scout));
    }
    content.appendChild(payoff);
  }
  return content;
}
