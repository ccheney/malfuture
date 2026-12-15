/**
 * Interactive Campaign Live Panels (`src/ui/campaignInteractivePanels.ts`):
 *  1. Chapter / District Arrival Plate Banner (`.chud-arrival-banner`)
 *  2. Walkable Home Visit Interactive Drawer (`.chud-home-panel`) — all 15 visits,
 *     compound idle views, resident conversations, neighbor vehicle observations,
 *     2-step outing tracking, reversible 2–3 favor choice selector, and departure commit.
 *  3. Day-12 Finale Ceremony (`FractureStageController` + `LastLiftDeliveryController`):
 *     witnessed 04:10–04:55 dispatches, indefinite white-line hold & explicit return order,
 *     6-stage Fracture sequence (with Stage-5 3-note chime & live horizon transition),
 *     two-group Freight Control Booth (listen on radio, reversible berth hold, brass bell),
 *     3-part Epilogue, and physical `CampaignFreightManifestCard`.
 */

import { reserveButtonLabels } from './domUtils.js';
import { FRACTURE_STAGE5_CHIME_PROOF_ID, type CampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
import { sceneTrack, type BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import type { CampaignCommandProfileRecord } from '../game/campaign/profiles.js';
import type { StoryScene } from './campaignStory.js';
import { CampaignPictures } from './campaignPictures.js';
import { CampaignSpeechClock } from './campaignSpeechClock.js';
import { CAMPAIGN_CATALOG } from '../game/campaign/catalog.js';
import {
  FRACTURE_SEQUENCE_STAGES,
  FractureStageController,
  LastLiftDeliveryController,
  type FractureHorizonState,
} from '../game/campaign/finale/index.js';
import { getHomeOutingSpec, getWalkableHomeSpec } from '../game/campaign/homes/index.js';
import type { LiveCampaignRadioDispatch } from '../game/campaign/narrative/liveRadioFeed.js';
import { resolveCampaignCellWorldCenter, type CampaignScenarioEngine } from '../game/campaign/runtime/index.js';
import {
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type SurveyGridCoord,
} from '../game/campaign/types.js';
import { getFactionCallsign } from '../game/factionLore.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';

// The two groups don't have a universal order (the school comes first
// for Rustborn). Select by the saved option ID, including on historical runs.
export function lastLiftScenes(
  command: CampaignCommandId,
  choice: string,
  vennAlive: boolean,
  rillKeptVoice: boolean
): StoryScene[] {
  const second = [
    'ironbloom-lift-shop',
    'glassbone-lift-charts',
    'chitin-lift-nursery',
    'aurelia-lift-children',
    'rustborn-lift-school',
  ].includes(choice);
  const suffix = {
    ironbloom: vennAlive ? '' : '-lost',
    glassbone: rillKeptVoice ? '' : '-silent',
    chitin: second ? '-nursery' : '',
    aurelia: second ? '-children' : '',
    rustborn: second ? '-school' : '',
  }[command];
  const title = {
    ironbloom: 'The Strip Inside the Hull',
    glassbone: 'The Piano Lesson',
    chitin: 'For You',
    aurelia: 'A Room with a View',
    rustborn: 'The Front Door',
  }[command];
  return [
    { id: 'lift-' + command + '-' + Number(second), title: 'The Last Lift', art: command },
    { id: 'view', title: 'The View from the Landing', art: 'landing' },
    { id: 'after-pool', title: 'Eleven Months Later', art: 'yard' },
    { id: 'after-hospital', title: 'The First Dispute', art: 'glassbone' },
    { id: 'after-' + command + suffix, title, art: command },
  ];
}

export interface InteractiveSimLike {
  readonly units?: ReadonlyArray<{
    readonly id: number;
    readonly team: number;
    readonly hp: number;
    readonly dead?: boolean;
  }>;
  readonly issueMove?: (unitIds: number | number[], wx: number, wz: number) => void;
}

export interface CampaignInteractivePanelsOptions {
  readonly kind: 'mission' | 'home_visit' | 'ending';
  readonly commandId: CampaignCommandId;
  readonly scenarioId: string;
  readonly chapterLabel: string;
  readonly titleLabel: string;
  readonly locationLabel: string;
  readonly engine: CampaignScenarioEngine;
  readonly map: CampaignGameMap;
  readonly sim: InteractiveSimLike;
  readonly audio: CampaignLiveAudioPlayer;
  readonly profile?: CampaignCommandProfileRecord;
  readonly parentEl?: HTMLElement | null;
  readonly reducedMotion?: boolean;
  readonly onEmitRadio: (dispatch: LiveCampaignRadioDispatch) => void;
  readonly onHorizonStateChange?: (state: FractureHorizonState) => void;
  readonly onOpenArchive?: () => void;
}

export interface CampaignInteractivePanelsController {
  readonly root: HTMLElement;
  showArrivalBanner(): void;
  tick(dtSec: number): void;
  isModalBlockingInput(): boolean;
  dispose(): void;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls = '',
  labelText?: string
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (cls.length > 0) el.className = cls;
  if (labelText !== undefined) el.textContent = labelText;
  return el;
}

function makeBtn(doc: Document, cls: string, labelText: string): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  if (cls.length > 0) button.className = cls;
  button.textContent = labelText;
  return button;
}

function moveFriendlySquadToCoord(sim: InteractiveSimLike, map: CampaignGameMap, coord: SurveyGridCoord): void {
  if (!sim.issueMove || !sim.units) return;
  const pos = resolveCampaignCellWorldCenter(map, coord);
  if (!pos) return;
  const ids = sim.units.filter((u) => u && !u.dead && u.hp > 0 && u.team === 0).map((u) => u.id);
  if (ids.length > 0) {
    sim.issueMove(ids, pos.x, pos.z);
  }
}

export function createCampaignInteractivePanels(
  options: CampaignInteractivePanelsOptions
): CampaignInteractivePanelsController {
  const doc = options.parentEl?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    return {
      root: {} as HTMLElement,
      showArrivalBanner: () => {},
      tick: () => {},
      isModalBlockingInput: () => false,
      dispose: () => {},
    };
  }

  const mountTarget = options.parentEl ?? doc.getElementById('app') ?? doc.body;
  const prev = doc.getElementById('campaign-interactive-panels');
  if (prev) {
    if (typeof prev.remove === 'function') prev.remove();
    else prev.parentNode?.removeChild?.(prev);
  }

  const root = makeEl(doc, 'div', 'chud-interactive-root');
  root.id = 'campaign-interactive-panels';
  if (options.reducedMotion) {
    root.dataset.reducedMotion = 'true';
  }

  // ---------------------------------------------------------------------------
  // 1. Cinematic Chapter / District Arrival Plate
  // ---------------------------------------------------------------------------
  const arrivalBanner = makeEl(doc, 'div', 'chud-arrival-banner pl');
  arrivalBanner.hidden = true;
  const arrivalEyebrow = makeEl(doc, 'div', 'chud-arrival-eyebrow nm', options.chapterLabel);
  const arrivalTitle = makeEl(doc, 'div', 'chud-arrival-title', options.titleLabel);
  const arrivalLoc = makeEl(doc, 'div', 'chud-arrival-loc', options.locationLabel);
  arrivalBanner.append(arrivalEyebrow, arrivalTitle, arrivalLoc);
  root.appendChild(arrivalBanner);

  let arrivalTimerSec = 0;

  const showArrivalBanner = (): void => {
    arrivalBanner.hidden = false;
    arrivalBanner.classList.remove('is-fading');
    arrivalTimerSec = options.reducedMotion ? 3.2 : 4.4;
  };

  // ---------------------------------------------------------------------------
  // 2. Walkable Home Visit Interactive Drawer (All 15 Home Visits)
  // ---------------------------------------------------------------------------
  let homePanel: HTMLElement | null = null;
  let syncHomePanel: (() => void) | null = null;

  if (options.kind === 'home_visit' && /-visit-[123]$/.test(options.scenarioId)) {
    const visitId = options.scenarioId as CampaignHomeVisitId;
    const homeSpec = getWalkableHomeSpec(options.commandId);
    const outing = getHomeOutingSpec(visitId);
    if (outing) {
      homePanel = makeEl(doc, 'aside', 'chud-home-panel pl');
      homePanel.setAttribute('aria-label', `${homeSpec.title} — ${outing.title}`);

      const head = makeEl(doc, 'header', 'chud-home-head');
      const headCol = makeEl(doc, 'div', 'chud-home-head-col');
      headCol.append(
        makeEl(doc, 'div', 'lb chud-sec-lb', `${homeSpec.title.toUpperCase()} · VISIT ${outing.visitIndex}`),
        makeEl(doc, 'h3', 'chud-home-title', outing.title)
      );
      head.appendChild(headCol);
      homePanel.appendChild(head);

      // Quote / inspection readout box
      const quoteBox = makeEl(doc, 'div', 'chud-home-quote');
      quoteBox.textContent = homeSpec.publicLineByVisit[outing.visitIndex] ?? outing.sceneryShift;
      homePanel.appendChild(quoteBox);

      // Compound Views, Residents & Parked Neighbor Vehicles
      const compoundSec = makeEl(doc, 'details', 'chud-residents');
      compoundSec.appendChild(makeEl(doc, 'summary', 'lb chud-sec-lb', 'RESIDENTS & NEIGHBORS'));
      const chipRow = makeEl(doc, 'div', 'chud-home-chips');

      const btnPublicLine = makeBtn(doc, 'bt chud-home-chip', 'PUBLIC LINE');
      btnPublicLine.addEventListener('click', () => {
        const line = homeSpec.publicLineByVisit[outing.visitIndex];
        quoteBox.textContent = `Public line: ${line}`;
        options.onEmitRadio({
          id: `home:${visitId}:public-line`,
          speaker: 'Public Line',
          text: line,
        });
      });
      chipRow.appendChild(btnPublicLine);

      const btnRosterBoard = makeBtn(doc, 'bt chud-home-chip', 'ROSTER BOARD');
      btnRosterBoard.addEventListener('click', () => {
        quoteBox.textContent = `${homeSpec.title} board: ${outing.sceneryShift}`;
        const z = homeSpec.zones.find((zn) => zn.kind === 'roster_board');
        if (z) moveFriendlySquadToCoord(options.sim, options.map, z.coord);
      });
      chipRow.appendChild(btnRosterBoard);

      for (const res of homeSpec.residents) {
        const btnRes = makeBtn(doc, 'bt chud-home-chip', `${res.name} [${res.coord}]`);
        btnRes.addEventListener('click', () => {
          moveFriendlySquadToCoord(options.sim, options.map, res.coord);
          options.engine.setFlag(`home:resident_talked:${res.id}`, true);
          const line = res.dialogueLines[0]?.verbatimText ?? `${res.name} greets the shift.`;
          quoteBox.textContent = `${res.name}: "${line}"`;
          options.onEmitRadio({
            id: `home:${visitId}:res:${res.id}`,
            speaker: res.name,
            roleLabel: res.role,
            text: line,
            coord: res.coord,
          });
        });
        chipRow.appendChild(btnRes);
      }

      for (const veh of homeSpec.parkedNeighborVehicles.slice(0, 2)) {
        const btnVeh = makeBtn(doc, 'bt chud-home-chip', `${veh.displayName} [${veh.coord}]`);
        btnVeh.addEventListener('click', () => {
          moveFriendlySquadToCoord(options.sim, options.map, veh.coord);
          quoteBox.textContent = `${veh.displayName}: ${veh.observationText}`;
          options.onEmitRadio({
            id: `home:${visitId}:veh:${veh.id}`,
            speaker: 'Yard Observation',
            text: `${veh.displayName} — ${veh.observationText}`,
            coord: veh.coord,
          });
        });
        chipRow.appendChild(btnVeh);
      }

      compoundSec.appendChild(chipRow);
      homePanel.appendChild(compoundSec);

      // Outing Steps
      const stepsSec = makeEl(doc, 'div', 'chud-home-sec');
      const stepsHead = makeEl(doc, 'div', 'chud-home-steps-head');
      stepsHead.appendChild(makeEl(doc, 'div', 'lb chud-sec-lb', 'ERRAND'));
      const btnGuideNext = makeBtn(doc, 'bt chud-home-guide-btn', 'SEND CREW');
      stepsHead.appendChild(btnGuideNext);
      stepsSec.appendChild(stepsHead);

      const stepsList = makeEl(doc, 'ul', 'chud-list chud-home-steps');
      stepsSec.appendChild(stepsList);
      homePanel.appendChild(stepsSec);

      // Reversible Returning-Favor Choices
      const choicesSec = makeEl(doc, 'div', 'chud-home-sec');
      choicesSec.appendChild(makeEl(doc, 'div', 'lb chud-sec-lb', 'CHOOSE A FAVOR'));
      const choicesGrid = makeEl(doc, 'div', 'chud-home-choices');
      choicesSec.appendChild(choicesGrid);
      homePanel.appendChild(choicesSec);

      // Footer Departure Actions
      const foot = makeEl(doc, 'footer', 'chud-home-foot');
      const btnDeclineLeave = makeBtn(doc, 'bt chud-home-btn-skip', 'SKIP VISIT');
      const btnCommitDepart = makeBtn(doc, 'bt pr chud-home-btn-depart', 'DEPART');
      foot.append(btnDeclineLeave, btnCommitDepart);
      homePanel.appendChild(foot);

      btnGuideNext.addEventListener('click', () => {
        const fl = options.engine.getState().flags;
        if (!fl['home:step:0:done'] && outing.steps[0]) {
          moveFriendlySquadToCoord(options.sim, options.map, outing.steps[0].coord);
        } else if (!fl['home:step:1:done'] && outing.steps[1]) {
          moveFriendlySquadToCoord(options.sim, options.map, outing.steps[1].coord);
        } else {
          const depCoord = (fl['home:departure_coord'] as SurveyGridCoord | undefined) ?? 'C1';
          moveFriendlySquadToCoord(options.sim, options.map, depCoord);
        }
      });

      btnDeclineLeave.addEventListener('click', () => {
        options.engine.setFlag('home:selected_choice_id', '__declined__');
        options.engine.setFlag('home:depart_requested', true);
        options.audio.playCommandChime(options.commandId);
      });

      btnCommitDepart.addEventListener('click', () => {
        const fl = options.engine.getState().flags;
        if (!fl['home:outing_ready']) return;
        const curChoice = typeof fl['home:selected_choice_id'] === 'string' ? fl['home:selected_choice_id'] : '';
        if (!curChoice || curChoice === '__declined__') {
          if (outing.choices[0]) {
            options.engine.setFlag('home:selected_choice_id', outing.choices[0].id);
          }
        }
        options.engine.setFlag('home:depart_requested', true);
        options.audio.playCommandChime(options.commandId);
      });

      let lastSig = '';
      syncHomePanel = () => {
        if (!homePanel) return;
        const st = options.engine.getState();
        homePanel.hidden = st.outcome !== 'running' || options.engine.briefingPaused;
        if (homePanel.hidden) return;

        const s0 = Boolean(st.flags['home:step:0:done']);
        const s1 = Boolean(st.flags['home:step:1:done']);
        const sel = typeof st.flags['home:selected_choice_id'] === 'string' ? st.flags['home:selected_choice_id'] : '';
        const ready = Boolean(st.flags['home:outing_ready']);
        const sig = `${s0}:${s1}:${sel}:${ready}`;
        if (sig === lastSig) return;
        lastSig = sig;

        stepsSec.hidden = ready;
        choicesSec.hidden = !ready;
        btnCommitDepart.hidden = !ready;
        btnCommitDepart.disabled = !ready;
        stepsList.replaceChildren(
          ...outing.steps.map((step, idx) => {
            const done = idx === 0 ? s0 : s1;
            const li = makeEl(doc, 'li', `chud-obj-row${done ? ' is-completed' : ''}`);
            const badge = makeEl(
              doc,
              'span',
              `chud-badge ${done ? 'chud-tone-ok' : 'chud-tone-info'}`,
              done ? '✓ DONE' : `◆ STEP ${idx + 1}`
            );
            const lbl = makeEl(doc, 'span', 'chud-obj-title', step.label);
            const crd = makeEl(doc, 'span', 'chud-coord nm', step.coord);
            li.append(badge, lbl, crd);
            li.hidden = done || (idx === 1 && !s0);
            return li;
          })
        );

        choicesGrid.replaceChildren(
          ...outing.choices.map((ch) => {
            const active = sel === ch.id || (!sel && s0 && s1 && ch.id === outing.choices[0]?.id);
            const card = makeEl(
              doc,
              'button',
              `chud-home-choice-card${active ? ' is-selected' : ''}`
            ) as HTMLButtonElement;
            card.type = 'button';
            card.setAttribute('aria-pressed', String(active));

            const top = makeEl(doc, 'div', 'chud-home-choice-top');
            top.append(
              makeEl(doc, 'strong', 'chud-home-choice-title', ch.label),
              makeEl(
                doc,
                'span',
                `chud-badge ${active ? 'chud-tone-cyan' : 'chud-tone-neutral'}`,
                active ? '◆ SELECTED' : '◇'
              )
            );
            const sum = makeEl(doc, 'div', 'chud-home-choice-sum', ch.summary);
            card.append(top, sum);
            card.addEventListener('click', () => {
              if (!options.engine.getState().flags['home:outing_ready']) return;
              options.engine.setFlag('home:selected_choice_id', ch.id);
              quoteBox.textContent = ch.endingTranscript;
              options.onEmitRadio({
                id: `home:${visitId}:choice:${ch.id}`,
                speaker: getFactionCallsign(options.commandId),
                text: ch.endingTranscript,
              });
              lastSig = '';
              syncHomePanel?.();
              choicesGrid.querySelector<HTMLButtonElement>('.is-selected')?.focus?.();
            });
            return card;
          })
        );
      };

      root.appendChild(homePanel);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Day-12 Finale Ceremony (White-Line Hold -> 6-Stage Fracture -> Booth -> Epilogue -> Manifest)
  // ---------------------------------------------------------------------------
  let finaleModalOpen = false;
  let clearPictures: (() => void) | undefined;
  let tickFinale: ((dtSec: number) => void) | null = null;

  if (options.kind === 'ending') {
    options.engine.setFlag('ending:interactive_booth_active', true);

    const fractureCtrl = new FractureStageController({
      playerCommandId: options.commandId,
      reducedMotion: Boolean(options.reducedMotion),
    });
    let liftCtrl: LastLiftDeliveryController | null = null;

    type FinaleUiStage =
      | 'approaching'
      | 'white_line_hold'
      | 'fracture_sequence'
      | 'freight_booth'
      | 'epilogue'
      | 'manifest'
      | 'done';

    let uiStage: FinaleUiStage = 'approaching';
    let dispatchTimerSec = 1.5;
    let nextDispatchIdx = 0;
    const otherDispatches = fractureCtrl.getOtherLegDispatches();
    let activeFractureIdx = 0;
    let narration: BroadcastRecording | null = null;
    let speechClock = new CampaignSpeechClock();
    let elapsedMs = 0;
    let subtitles = true;
    let playedThirdNote = false;
    let epilogueIdx = 0;
    let endingScenes: StoryScene[] = [];
    let knockPlayed = false;
    let paused = false;
    let lastHeard: string | undefined;

    // Compact live white-line / approach bar
    const approachCard = makeEl(doc, 'aside', 'chud-finale-bar pl');
    approachCard.hidden = true;
    const approachHead = makeEl(doc, 'div', 'chud-finale-bar-head');
    const approachTitle = makeEl(doc, 'strong', 'chud-finale-bar-title', 'PENTAD JOINT YARD · DAY 12');
    const approachBadge = makeEl(doc, 'span', 'chud-badge chud-tone-info', '◆ APPROACH C3');
    approachHead.append(approachTitle, approachBadge);
    const approachCopy = makeEl(
      doc,
      'p',
      'chud-finale-bar-copy',
      `Bring the Singularity Core carrier to the painted White Line [C3] on ${CAMPAIGN_CATALOG.ending.roadChoices[options.commandId].roadName}.`
    );
    const approachActions = makeEl(doc, 'div', 'chud-finale-bar-actions');
    const btnGuideWhiteLine = makeBtn(doc, 'bt chud-finale-btn-guide', 'ADVANCE TO WHITE LINE [C3]');
    const btnExplicitDock = makeBtn(doc, 'bt pr chud-finale-btn-dock', 'RETURN THE CORE');
    btnExplicitDock.hidden = true;
    approachActions.append(btnGuideWhiteLine, btnExplicitDock);
    approachCard.append(approachHead, approachCopy, approachActions);
    root.appendChild(approachCard);

    // Full-ceremony modal backdrop (Fracture -> Freight Control Booth -> Epilogue -> Manifest)
    const modalBackdrop = makeEl(doc, 'div', 'chud-modal-backdrop chud-finale-backdrop');
    modalBackdrop.hidden = true;
    const modalBox = makeEl(doc, 'section', 'chud-modal chud-finale-modal pl');
    modalBox.setAttribute('role', 'dialog');
    modalBox.setAttribute('aria-modal', 'true');
    const pictures = new CampaignPictures(doc);
    pictures.preload([{ id: 'yard-1', art: 'yard' }]);
    clearPictures = () => pictures.clear();
    modalBackdrop.append(pictures.layer, modalBox);
    root.appendChild(modalBackdrop);

    const sceneLine = makeEl(doc, 'p', 'chud-finale-dialogue');
    const subtitleButton = makeBtn(doc, 'bt chud-finale-subtitles', 'SUBTITLES');
    let baseArt: string | undefined;
    const syncLine = () => {
      if (narration && baseArt) {
        const fracture = uiStage === 'fracture_sequence';
        pictures.show(
          narration,
          elapsedMs,
          baseArt,
          fracture ? 'yard-' + (activeFractureIdx + 2) : endingScenes[epilogueIdx + 1]?.id,
          fracture ? 'yard-' + (activeFractureIdx + 3) : endingScenes[epilogueIdx + 2]?.id
        );
      }
      subtitleButton.setAttribute('aria-pressed', String(subtitles));
      const cue = narration?.cues.find((c) => elapsedMs >= c.startMs && elapsedMs < c.endMs);
      const text = cue ? (cue.speaker ? cue.speaker + ' · ' : '') + cue.text : '';
      if (sceneLine.textContent !== text) sceneLine.textContent = text;
      sceneLine.hidden = !subtitles || !text;
    };
    subtitleButton.addEventListener('click', () => {
      subtitles = !subtitles;
      syncLine();
    });
    const pauseButton = makeBtn(doc, 'bt', 'PAUSE');
    reserveButtonLabels(pauseButton, 'PAUSE', 'RESUME');
    pauseButton.addEventListener('click', () => {
      paused = !paused;
      options.audio.setPaused(paused);
      pauseButton.textContent = paused ? 'RESUME' : 'PAUSE';
    });
    const playScene = (id: string, art?: string) => {
      if (paused) options.audio.setPaused(false);
      paused = false;
      pauseButton.textContent = 'PAUSE';
      baseArt = art;
      if (art) modalBackdrop.classList.add('is-story');
      knockPlayed = false;

      elapsedMs = 0;
      speechClock = new CampaignSpeechClock();
      narration = sceneTrack(id, options.commandId);
      options.audio.playBroadcastBeat({ id, speechPath: narration.path, audioCueIds: [] });
      syncLine();
    };
    const finishScene = (keepPictures = false) => {
      if (paused) options.audio.setPaused(false);
      paused = false;
      if (narration) options.audio.stopBroadcast();
      narration = null;
      modalBackdrop.classList.remove('is-story');
      if (!keepPictures) pictures.clear();
    };
    const soundThirdNote = () => {
      if (playedThirdNote) return;
      playedThirdNote = true;
      options.audio.playFractureThreeNoteChime(FRACTURE_STAGE5_CHIME_PROOF_ID);
      options.audio.playCue('comm:score:fracture-containment-coda');
    };

    btnGuideWhiteLine.addEventListener('click', () => {
      const whiteCoord =
        (options.engine.getState().flags['ending:white_line_coord'] as SurveyGridCoord | undefined) ?? 'C3';
      moveFriendlySquadToCoord(options.sim, options.map, whiteCoord);
    });

    const renderManifestModal = (): void => {
      finishScene();
      if (!liftCtrl) return;
      const card = liftCtrl.getFreightManifestCard();
      const outcome = liftCtrl.getCommittedOutcome();

      const head = makeEl(doc, 'header', 'chud-modal-head');
      const tCol = makeEl(doc, 'div', 'chud-modal-title-col');
      tCol.append(
        makeEl(doc, 'div', 'lb chud-sec-lb', 'PENTAD DRY INSPECTION SHOP · LAST FREIGHT MANIFEST'),
        makeEl(doc, 'h2', 'chud-modal-title', outcome?.broughtUpTitle ?? card?.optionLabel ?? 'LAST LIFT RECORDED')
      );
      head.append(tCol, makeEl(doc, 'span', 'chud-badge chud-tone-cyan', '✓ MANIFEST STAMPED'));

      const body = makeEl(doc, 'div', 'chud-modal-body chud-manifest-sheet');
      const addRow = (k: string, v: string) => {
        const r = makeEl(doc, 'div', 'chud-manifest-row');
        r.append(makeEl(doc, 'span', 'chud-manifest-k nm', k), makeEl(doc, 'strong', 'chud-manifest-v', v));
        body.appendChild(r);
      };
      addRow('COMMAND CALLSIGN', card?.callsign ?? getFactionCallsign(options.commandId));
      addRow('APPROACH ROAD', `${card?.roadName ?? ''} [${liftCtrl.getRoadLiftSpec().gridCoord}]`);
      addRow('BOARDED CARLOAD', outcome?.broughtUpTitle ?? card?.optionLabel ?? '');
      addRow('HELD BELOW', outcome?.leftBehindTitle ?? '');
      addRow('SEALED CASE', '31 kg original punched disk → Pentad dry inspection shop');
      if (outcome?.arrivalOutcome) {
        body.appendChild(makeEl(doc, 'p', 'chud-finale-narration', outcome.arrivalOutcome));
      }

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      if (options.onOpenArchive) {
        const btnArch = makeBtn(doc, 'bt', 'STREET ARCHIVE');
        btnArch.addEventListener('click', () => options.onOpenArchive?.());
        foot.appendChild(btnArch);
      }
      const btnFinish = makeBtn(doc, 'bt pr chud-finale-btn-primary', 'RECORD MANIFEST & FINISH');
      btnFinish.addEventListener('click', () => {
        finaleModalOpen = false;
        modalBackdrop.hidden = true;
        uiStage = 'done';
        options.engine.setFlag(`${CAMPAIGN_ENDING_ID}:docked`, true);
      });
      foot.appendChild(btnFinish);
      modalBox.replaceChildren(head, body, foot);
    };

    const renderEpilogueModal = (): void => {
      if (!liftCtrl) return;
      const scene = endingScenes[epilogueIdx];
      playScene(scene.id, scene.art);
      const head = makeEl(doc, 'header', 'chud-modal-head');
      head.appendChild(makeEl(doc, 'h2', 'chud-modal-title', scene.title));
      const body = makeEl(doc, 'div', 'chud-modal-body chud-finale-stage-body');
      const subtitlesSlot = makeEl(doc, 'div', 'chud-finale-slot');
      subtitlesSlot.appendChild(sceneLine);
      body.appendChild(subtitlesSlot);
      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      foot.append(pauseButton, subtitleButton);
      const btnNext = makeBtn(
        doc,
        'bt pr chud-finale-btn-primary',
        epilogueIdx + 1 < endingScenes.length ? 'CONTINUE' : 'VIEW FREIGHT MANIFEST'
      );
      reserveButtonLabels(btnNext, 'CONTINUE', 'VIEW FREIGHT MANIFEST');
      btnNext.addEventListener('click', advanceEnding);
      foot.appendChild(btnNext);
      modalBox.replaceChildren(head, body, foot);
    };

    function advanceEnding() {
      if (++epilogueIdx < endingScenes.length) {
        if (epilogueIdx > 2) liftCtrl?.advance(10_000);
        renderEpilogueModal();
      } else {
        uiStage = 'manifest';
        renderManifestModal();
      }
    }

    const renderFreightBoothModal = (): void => {
      if (!liftCtrl) return;
      finaleModalOpen = true;
      modalBackdrop.hidden = false;
      const roadSpec = liftCtrl.getRoadLiftSpec();
      const groups = liftCtrl.getAvailableGroups();
      const choiceState = liftCtrl.getChoiceState();
      if (choiceState.reservedOptionId) {
        const { vennAlive, rillKeptVoice } = liftCtrl.getCarryover();
        pictures.preload(lastLiftScenes(options.commandId, choiceState.reservedOptionId, vennAlive, rillKeptVoice));
      }

      const head = makeEl(doc, 'header', 'chud-modal-head');
      const tCol = makeEl(doc, 'div', 'chud-modal-title-col');
      tCol.append(
        makeEl(
          doc,
          'div',
          'lb chud-sec-lb',
          `LAST LIFT FREIGHT BOOTH · ${roadSpec.roadName.toUpperCase()} [${roadSpec.gridCoord}]`
        ),
        makeEl(doc, 'h2', 'chud-modal-title', 'CHOOSE ONE PASSENGER CARLOAD')
      );
      head.append(
        tCol,
        makeEl(
          doc,
          'span',
          `chud-badge ${choiceState.reservedOptionId ? 'chud-tone-cyan' : 'chud-tone-info'}`,
          choiceState.reservedOptionId ? '◆ BERTH HELD' : '◇ AWAITING CARD'
        )
      );

      const body = makeEl(doc, 'div', 'chud-modal-body');
      body.appendChild(makeEl(doc, 'p', 'chud-finale-framing', roadSpec.clerkFraming));

      const radioBox = makeEl(doc, 'div', 'chud-booth-radio');
      const activeHeard = groups.find((g) => g.optionId === (lastHeard ?? choiceState.reservedOptionId)) ?? groups[0];
      radioBox.textContent = activeHeard.callTurns.map((t) => t.speakerName + ' · ' + t.line).join('  ');

      const grid = makeEl(doc, 'div', 'chud-booth-grid');
      for (const grp of groups) {
        const isHeld = choiceState.reservedOptionId === grp.optionId;
        const isHeard = choiceState.heardOptionIds.includes(grp.optionId);
        const card = makeEl(doc, 'article', `chud-booth-card${isHeld ? ' is-reserved' : ''}`);
        const cTop = makeEl(doc, 'div', 'chud-booth-card-head');
        cTop.append(
          makeEl(doc, 'h3', 'chud-booth-group-title', grp.groupTitle),
          makeEl(
            doc,
            'span',
            `chud-badge ${isHeld ? 'chud-tone-cyan' : isHeard ? 'chud-tone-ok' : 'chud-tone-neutral'}`,
            isHeld ? '◆ CARD IN BOOTH' : isHeard ? '✓ HEARD' : '○ WAITING'
          )
        );
        card.appendChild(cTop);
        card.appendChild(makeEl(doc, 'p', 'chud-booth-desc', grp.passengersDescription));
        card.appendChild(makeEl(doc, 'div', 'chud-booth-meta', `Boards Lift: ${grp.whatComesUp}`));
        card.appendChild(makeEl(doc, 'div', 'chud-booth-meta is-muted', `Remains Below: ${grp.whoStaysBehind}`));

        const cActs = makeEl(doc, 'div', 'chud-booth-card-actions');
        const btnListen = makeBtn(doc, 'bt', 'LISTEN ON RADIO');
        btnListen.addEventListener('click', () => {
          liftCtrl?.listenToGroup(grp.optionId);
          lastHeard = grp.optionId;
          options.audio.stopBroadcast();
          playScene('landing-' + options.commandId);
          renderFreightBoothModal();
        });

        const btnHold = makeBtn(
          doc,
          isHeld ? 'bt chud-booth-btn-hold' : 'bt pr chud-booth-btn-hold',
          isHeld ? 'RETURN CARD' : 'PLACE CARD IN BOOTH'
        );
        reserveButtonLabels(btnHold, 'RETURN CARD', 'PLACE CARD IN BOOTH');
        btnHold.addEventListener('click', () => {
          if (!liftCtrl) return;
          if (isHeld) {
            liftCtrl.releaseReservation('changed_mind');
          } else {
            lastHeard = grp.optionId;
            liftCtrl.listenToGroup(grp.optionId);
            liftCtrl.reserveGroup(grp.optionId);
          }
          renderFreightBoothModal();
        });

        cActs.append(btnListen, btnHold);
        card.appendChild(cActs);
        grid.appendChild(card);
      }

      body.append(grid, radioBox);
      const landingSlot = makeEl(doc, 'div', 'chud-finale-slot');
      landingSlot.appendChild(sceneLine);
      body.appendChild(landingSlot);

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      const btnRingBell = makeBtn(doc, 'bt pr chud-finale-btn-primary', 'RING BRASS FREIGHT BELL');
      btnRingBell.disabled = !choiceState.reservedOptionId;
      btnRingBell.addEventListener('click', () => {
        if (!liftCtrl || !choiceState.reservedOptionId) return;
        const chosen = choiceState.reservedOptionId;
        const res = liftCtrl.ringFreightBell({ optionId: chosen, explicitBellRing: true });
        if (!res.ok) return;
        finishScene(true);
        options.audio.playCue('comm:sfx:last-lift-lathe-brass-bell');
        options.engine.setFlag('chosen_lift_option_id', chosen);
        options.engine.setFlag('lift:selected_option_id', chosen);
        liftCtrl.revealBrokenWorldInReflection();
        liftCtrl.proceedToEpilogue();
        const { vennAlive, rillKeptVoice } = liftCtrl.getCarryover();
        endingScenes = lastLiftScenes(options.commandId, chosen, vennAlive, rillKeptVoice);
        epilogueIdx = 0;
        uiStage = 'epilogue';
        renderEpilogueModal();
      });
      foot.append(subtitleButton, btnRingBell);

      modalBox.replaceChildren(head, body, foot);
    };

    const enterFreightBooth = (): void => {
      for (let guard = 0; guard < 120 && fractureCtrl.phase !== 'fractured_complete'; guard++) {
        fractureCtrl.advance(2500);
      }
      options.onHorizonStateChange?.('fractured');
      finishScene();
      soundThirdNote();

      if (!liftCtrl) {
        liftCtrl = LastLiftDeliveryController.fromFractureStage(fractureCtrl, {
          profile: options.profile,
          reducedMotion: Boolean(options.reducedMotion),
        });
      }
      uiStage = 'freight_booth';
      playScene('landing-' + options.commandId);
      renderFreightBoothModal();
    };

    let renderFractureStageModal: () => void = () => {};

    const stepNextFractureStage = (): void => {
      if (FRACTURE_SEQUENCE_STAGES[activeFractureIdx]?.soundsThirdNote) soundThirdNote();
      if (activeFractureIdx + 1 < FRACTURE_SEQUENCE_STAGES.length) {
        fractureCtrl.advance(FRACTURE_SEQUENCE_STAGES[activeFractureIdx].durationMs);
        activeFractureIdx++;
        renderFractureStageModal();
      } else {
        enterFreightBooth();
      }
    };

    renderFractureStageModal = (): void => {
      const stg = FRACTURE_SEQUENCE_STAGES[activeFractureIdx] ?? FRACTURE_SEQUENCE_STAGES[0];
      finaleModalOpen = true;
      modalBackdrop.hidden = false;
      approachCard.hidden = true;

      options.onHorizonStateChange?.(stg.horizonState);
      playScene('yard-' + (activeFractureIdx + 1), activeFractureIdx < 2 ? 'yard' : 'fracture');
      const titles = [
        'The Workshop',
        'The First Lift',
        'Across the Canal',
        'The Spare Ring',
        'The Third Note',
        'Vesper',
      ];
      const head = makeEl(doc, 'header', 'chud-modal-head');
      head.appendChild(makeEl(doc, 'h2', 'chud-modal-title', titles[activeFractureIdx]));
      const body = makeEl(doc, 'div', 'chud-finale-slot');
      body.appendChild(sceneLine);
      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      foot.append(pauseButton, subtitleButton);
      const btnSkipToBooth = makeBtn(doc, 'bt', 'SKIP');
      const btnNextStage = makeBtn(
        doc,
        'bt pr chud-finale-btn-primary',
        activeFractureIdx + 1 < FRACTURE_SEQUENCE_STAGES.length ? 'CONTINUE' : 'OPEN FREIGHT BOOTH'
      );
      btnSkipToBooth.addEventListener('click', () => enterFreightBooth());
      reserveButtonLabels(btnNextStage, 'CONTINUE', 'OPEN FREIGHT BOOTH');
      btnNextStage.addEventListener('click', () => stepNextFractureStage());
      foot.append(btnSkipToBooth, btnNextStage);

      modalBox.replaceChildren(head, body, foot);
    };

    const beginExplicitFractureSequence = (): void => {
      if (uiStage !== 'white_line_hold' || !options.engine.getFlag('ending:at_white_line')) return;
      fractureCtrl.acceptGateCall({ actingTeam: 0 });
      fractureCtrl.issueExplicitDockOrder({ team: 0, explicitReturnOrder: true });
      options.engine.setFlag('ending:explicit_dock_ordered', true);
      uiStage = 'fracture_sequence';
      activeFractureIdx = 0;
      renderFractureStageModal();
    };

    btnExplicitDock.addEventListener('click', () => beginExplicitFractureSequence());

    tickFinale = (dtSec: number): void => {
      const st = options.engine.getState();
      if (options.engine.briefingPaused || st.outcome !== 'running' || uiStage === 'done') {
        approachCard.hidden = true;
        return;
      }

      if (uiStage === 'approaching' || uiStage === 'white_line_hold') {
        approachCard.hidden = false;
        // Stream witnessed 04:10..04:55 public-circuit dispatches from the other 4 commands
        if (nextDispatchIdx < otherDispatches.length) {
          dispatchTimerSec -= dtSec;
          if (dispatchTimerSec <= 0) {
            const d = otherDispatches[nextDispatchIdx++];
            dispatchTimerSec = 5.2;
            options.onEmitRadio({
              id: `d12:dispatch:${d.id}`,
              speaker: `${d.speakerName} (${d.localTime})`,
              text: d.dispatchText,
            });
          }
        }

        const atWhite = Boolean(st.flags['ending:at_white_line']);
        if (atWhite && uiStage === 'approaching') {
          uiStage = 'white_line_hold';
          fractureCtrl.acceptGateCall({ actingTeam: 0 });
          approachBadge.className = 'chud-badge chud-tone-cyan';
          approachBadge.textContent = '◆ WHITE LINE HOLD';
          approachCopy.textContent =
            'The carrier is on the paint. Thirty-one kilos, with the case. The yard is waiting for your word.';
          btnGuideWhiteLine.hidden = true;
          btnExplicitDock.hidden = false;
          options.audio.playVoiceLine('voice:nine-driver:white-line-fare');
          options.onEmitRadio({
            id: 'd12:white-line:0502',
            speaker: 'Yard Clerk (05:02)',
            text: 'Thirty-one kilos, with the case. Waiting for your word.',
            coord: 'C3',
          });
        }

        if (st.flags['ending:explicit_dock_ordered'] === true) {
          beginExplicitFractureSequence();
        }
        return;
      }

      if (narration && !paused) {
        const duration = narration.durationMs + 900;
        elapsedMs += speechClock.advance(options.audio, elapsedMs, duration, dtSec * 1000);
        syncLine();
        if (narration.chimeAtMs && elapsedMs >= narration.chimeAtMs && !playedThirdNote) soundThirdNote();
        if (narration.knockAtMs && elapsedMs >= narration.knockAtMs && !knockPlayed) {
          knockPlayed = true;
          options.audio.playCue('sfx:campaign/rustborn_closing_knock');
        }
        if (elapsedMs >= duration && !options.reducedMotion) {
          if (uiStage === 'fracture_sequence') stepNextFractureStage();
          else if (uiStage === 'epilogue') advanceEnding();
        }
      }
    };
  }

  mountTarget.appendChild(root);

  const tick = (dtSec: number): void => {
    if (arrivalTimerSec > 0) {
      arrivalTimerSec -= dtSec;
      if (arrivalTimerSec <= 0.7 && !arrivalBanner.classList.contains('is-fading')) {
        arrivalBanner.classList.add('is-fading');
      }
      if (arrivalTimerSec <= 0) {
        arrivalBanner.hidden = true;
      }
    }
    syncHomePanel?.();
    tickFinale?.(dtSec);
  };

  return {
    root,
    showArrivalBanner,
    tick,
    isModalBlockingInput: () => finaleModalOpen,
    dispose: () => {
      clearPictures?.();
      if (options.kind === 'ending') options.audio.stopBroadcast();
      if (typeof root.remove === 'function') root.remove();
      else root.parentNode?.removeChild?.(root);
    },
  };
}
