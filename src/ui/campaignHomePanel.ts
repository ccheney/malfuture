import { getHomeOutingSpec, getWalkableHomeSpec } from '../game/campaign/homes/index.js';
import type { SurveyGridCoord } from '../game/campaign/types.js';
import { getFactionCallsign } from '../game/factionLore.js';
import { favorBenefits } from './campaignFavors.js';
import { HOME_STORIES, homeChoiceSummary } from './campaignHomeStories.js';
import type { CampaignInteractivePanelsOptions } from './campaignInteractivePanels.js';
import { FACTION_BRIEF_META } from './frontCommanders.js';

type Page = 'errand' | 'voices' | 'decline';

/** One compact panel under the minimap. Only dispatching the crew issues a move.
 * A visit can be restored while the player is reviewing any provisional choice. */
export function mountCampaignHomePanel(
  doc: Document,
  root: HTMLElement,
  { scenarioId, commandId, engine, audio, isReplay, onEmitRadio }: CampaignInteractivePanelsOptions,
  sendCrew: (coord: SurveyGridCoord) => void
): (() => void) | undefined {
  const outing = getHomeOutingSpec(scenarioId);
  if (!outing || outing.commandId !== commandId) return;
  const { steps, visitIndex, detachment } = outing;
  const home = getWalkableHomeSpec(commandId);
  const story = HOME_STORIES[outing.visitId];
  const offers = outing.choices.map((choice) => ({ choice, benefits: favorBenefits(choice) }));
  const first = offers[0].benefits[0];
  const singleChapter = offers.every(({ benefits }) => benefits.length === 1 && benefits[0].chapter === first.chapter);
  const sameSupplies = singleChapter && offers.every(({ benefits }) => benefits[0].supplies === first.supplies);

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function button(cls: string, text: string, click: () => void): HTMLButtonElement {
    const btn = el('button', cls, text);
    btn.type = 'button';
    btn.addEventListener('click', click);
    return btn;
  }

  const panel = el('aside', 'chud-home-panel pl');
  panel.setAttribute('aria-label', home.title + ' — ' + outing.title);
  panel.style.setProperty('--chud-accent', FACTION_BRIEF_META[commandId].color);
  const head = el('header', 'chud-home-head');
  const name = el('span', 'chud-home-place', home.title);
  const status = el('span', 'chud-home-status nm');
  head.append(name, status);
  const content = el('div', 'chud-home-content');
  const foot = el('footer', 'chud-home-foot');
  panel.append(head, content, foot);
  root.appendChild(panel);

  let page: Page = 'errand';
  let lastState = '';
  let sentTo: SurveyGridCoord | undefined;

  function navigate(next: Page, focus?: HTMLElement) {
    page = next;
    lastState = '';
    sync();
    (focus ?? content.querySelector('h3'))?.focus();
  }

  function title(text: string) {
    const heading = el('h3', 'chud-home-title', text);
    heading.tabIndex = -1;
    return heading;
  }

  const talk = button('bt chud-home-talk', 'Local stories', () => navigate('voices'));
  const skip = button('bt chud-home-btn-skip', isReplay ? 'End replay' : 'Skip visit', () => navigate('decline'));
  const back = button('bt chud-home-back', 'Back to errand', () => navigate('errand', talk));

  const guide = button('bt pr chud-home-guide-btn', 'Send crew', () => {
    if (engine.getFlag('home:outing_ready')) return;
    const step = steps[engine.getFlag('home:step:0:done') ? 1 : 0];
    if (!step) return;
    sendCrew(step.coord);
    sentTo = step.coord;
    guide.textContent = 'Send crew again';
  });

  function depart(choiceId: string) {
    if (engine.getFlag('home:depart_requested') || engine.briefingPaused || engine.outcome !== 'running') return;
    const selected = offers.find(({ choice }) => choice.id === choiceId);
    if (choiceId !== '__declined__' && (!engine.getFlag('home:outing_ready') || !selected)) return;
    engine.setFlag('home:selected_choice_id', choiceId);
    engine.setFlag('home:depart_requested', true);
    if (selected) {
      onEmitRadio({
        id: 'home:' + scenarioId + ':choice:' + choiceId,
        speaker: getFactionCallsign(commandId),
        text: selected.choice.endingTranscript,
      });
    }
    audio.playCommandChime(commandId);
    sync();
  }

  const cancel = button('bt chud-home-cancel', 'Stay', () => navigate('errand', skip));
  const confirmSkip = button('bt chud-home-confirm-skip', isReplay ? 'End replay' : 'Leave without favor', () =>
    depart('__declined__')
  );
  const commit = button('bt pr chud-home-btn-depart', isReplay ? 'Finish replay' : 'Confirm & depart', () => {
    const id = engine.getFlag('home:selected_choice_id');
    if (typeof id === 'string' && id !== '__declined__') depart(id);
  });

  // Menus stay separate from the story or consequence they open. A choice is
  // provisional until confirmed. Browsing alternatives never emits their ending.
  const choiceButtons = offers.map(({ choice, benefits }) => {
    const row = button('chud-home-row chud-home-choice-card', '', () => {
      if (!engine.getFlag('home:outing_ready') || engine.getFlag('home:depart_requested')) return;
      engine.setFlag('home:selected_choice_id', choice.id);
      navigate('errand');
    });
    row.appendChild(el('strong', 'chud-home-choice-title', choice.label));
    if (!isReplay && !sameSupplies) {
      for (const benefit of benefits) {
        const label = singleChapter ? '' : 'Ch. ' + benefit.chapterNumber + ' · ';
        row.appendChild(el('span', 'chud-home-supplies', label + benefit.supplies));
      }
    }
    return row;
  });

  const change = button('bt chud-home-change', 'Change choice', () => {
    const prev = engine.getFlag('home:selected_choice_id');
    engine.setFlag('home:selected_choice_id', '');
    navigate('errand', choiceButtons[offers.findIndex(({ choice }) => choice.id === prev)]);
  });

  function localStory(id: string, speaker: string, coord: SurveyGridCoord, lines: readonly string[], role?: string) {
    const row = button('chud-home-row ' + (role ? 'chud-home-resident' : 'chud-home-vehicle'), '', () => {
      if (role) engine.setFlag('home:resident_talked:' + id, true);
      const heading = title(speaker);
      content.replaceChildren(
        heading,
        ...lines.map((line) => el('p', 'chud-home-quote', role ? '“' + line + '”' : line))
      );
      content.scrollTop = 0;
      heading.focus();
      const returnBtn = button('bt chud-home-stories', 'Local stories', () => navigate('voices', row));
      const visit = button('bt chud-home-visit', role ? 'Visit in person' : 'Send crew', () => {
        sendCrew(coord);
        sentTo = undefined;
        navigate('voices', row);
      });
      foot.replaceChildren(returnBtn, visit);
      onEmitRadio({
        id: 'home:' + scenarioId + (role ? ':res:' : ':veh:') + id,
        speaker,
        roleLabel: role,
        text: lines.join(' '),
        coord,
      });
    });
    row.appendChild(el('strong', 'chud-home-choice-title', speaker));
    if (role) row.appendChild(el('span', 'chud-home-role', role));
    return row;
  }

  const residents = home.residents.map((resident) => {
    const localLine = story.voices[resident.id];
    const lines = localLine ? [localLine] : resident.dialogueLines.map((line) => line.verbatimText);
    return localStory(resident.id, resident.name, resident.coord, lines, resident.role);
  });
  const street = el('details', 'chud-home-street');
  street.append(el('summary', '', 'Around the neighborhood'), el('p', '', home.publicLineByVisit[visitIndex]));
  for (const vehicle of home.parkedNeighborVehicles) {
    const sight = vehicle.observationText.split(';')[0] + '.';
    street.appendChild(localStory(vehicle.id, vehicle.displayName, vehicle.coord, [sight]));
  }
  const roster = el('details', 'chud-home-street');
  roster.appendChild(el('summary', '', 'Today’s crew'));
  for (const member of detachment) roster.appendChild(el('p', '', member.callsign + ' · ' + member.role));

  function sync() {
    const hidden =
      engine.outcome !== 'running' || engine.briefingPaused || Boolean(engine.getFlag('home:depart_requested'));
    if (panel.hidden !== hidden) panel.hidden = hidden;
    if (hidden) return;
    const ready = Boolean(engine.getFlag('home:outing_ready'));
    const index = engine.getFlag('home:step:0:done') ? 1 : 0;
    const selection = engine.getFlag('home:selected_choice_id');
    const state = page === 'errand' ? index + '/' + ready + '/' + selection : page;
    if (state === lastState) return;
    lastState = state;
    content.replaceChildren();
    content.scrollTop = 0;
    foot.replaceChildren();
    if (page === 'voices') {
      status.textContent = 'Optional';
      content.append(title('Local stories'), ...residents, street, roster);
      foot.appendChild(back);
      return;
    }
    const replay = isReplay ? 'Replay · ' : '';
    if (page === 'decline') {
      status.textContent = isReplay ? 'Replay' : 'Departure';
      content.append(
        title(isReplay ? 'End this replay?' : 'Leave without a favor?'),
        el(
          'p',
          '',
          isReplay
            ? 'Your original choice stays on record.'
            : 'The crew will leave now. This errand won’t bring any help in later chapters.'
        )
      );
      foot.append(cancel, confirmSkip);
      return;
    }
    const selected = ready && offers.find(({ choice }) => choice.id === selection);
    if (selected) {
      status.textContent = replay + 'Your choice';
      content.append(title(selected.choice.label), el('p', 'chud-home-summary', homeChoiceSummary(selected.choice)));
      if (isReplay) {
        content.appendChild(el('p', 'chud-home-replay', 'Your original choice stays on record. No new supplies.'));
      } else {
        for (const benefit of selected.benefits) {
          const block = el('section', 'chud-home-benefit');
          block.appendChild(el('h4', 'chud-home-target', benefit.chapter));
          if (benefit.supplies) block.appendChild(el('p', 'chud-home-supplies', benefit.supplies));
          const list = el('ul', '');
          for (const detail of benefit.details) list.appendChild(el('li', '', detail));
          block.appendChild(list);
          content.appendChild(block);
        }
      }
      foot.append(change, commit);
      return;
    }
    if (ready) {
      status.textContent = isReplay ? 'Replay' : 'Errand complete';
      content.appendChild(title(story.question));
      if (isReplay) {
        content.appendChild(el('p', 'chud-home-replay', 'Your original choice stays on record.'));
      } else if (singleChapter) {
        content.appendChild(el('p', 'chud-home-target', 'A favor for ' + first.chapter));
        if (sameSupplies && first.supplies) content.appendChild(el('p', 'chud-home-supplies', first.supplies));
      }
      content.append(...choiceButtons);
    } else {
      status.textContent = replay + 'Step ' + (index + 1) + ' / ' + steps.length;
      const [task, situation] = story.stops[index];
      guide.textContent = sentTo === steps[index].coord ? 'Send crew again' : 'Send crew';
      content.append(title(task), el('p', '', situation));
      if (!isReplay)
        content.appendChild(
          el(
            'p',
            'chud-home-target',
            singleChapter ? 'Earn a favor for ' + first.chapter : 'Earn a favor for later chapters'
          )
        );
      content.appendChild(guide);
    }
    foot.append(talk, skip);
  }
  sync();
  return sync;
}
