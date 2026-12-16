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
import type { CampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
import { sceneTrack, type BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import type { CampaignCommandProfileRecord } from '../game/campaign/profiles.js';
import type { StoryScene } from './campaignStory.js';
import { createCampaignStoryStage } from './campaignStoryStage.js';
import { CampaignPictures } from './campaignPictures.js';
import { storySoundTrack } from '../engine/campaign/storyBells.js';
import { CampaignSpeechClock } from './campaignSpeechClock.js';
import { CAMPAIGN_CATALOG } from '../game/campaign/catalog.js';
import {
  FRACTURE_SEQUENCE_STAGES,
  FractureStageController,
  LastLiftDeliveryController,
  type FractureHorizonState,
} from '../game/campaign/finale/index.js';
import { mountCampaignHomePanel } from './campaignHomePanel.js';
import type { LiveCampaignRadioDispatch } from '../game/campaign/narrative/liveRadioFeed.js';
import { resolveCampaignCellWorldCenter, type CampaignScenarioEngine } from '../game/campaign/runtime/index.js';
import { CAMPAIGN_ENDING_ID, type CampaignCommandId, type SurveyGridCoord } from '../game/campaign/types.js';
import { getFactionCallsign } from '../game/factionLore.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';

// Resolve the lift and epilogue separately from the saved option ID.
// Rustborn's school uses the first lift recording and the alternate epilogue.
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
    'rustborn-lift-kitchen',
  ].includes(choice);
  const suffix = {
    ironbloom: vennAlive ? '' : '-lost',
    glassbone: rillKeptVoice ? '' : '-silent',
    chitin: second ? '-nursery' : '',
    aurelia: second ? '-children' : '',
    rustborn: choice === 'rustborn-lift-school' ? '-school' : '',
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
  readonly isReplay?: boolean;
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
  const syncHomePanel =
    options.kind === 'home_visit'
      ? mountCampaignHomePanel(doc, root, options, (coord) => moveFriendlySquadToCoord(options.sim, options.map, coord))
      : undefined;

  // ---------------------------------------------------------------------------
  // 3. Day-12 Finale Ceremony (White-Line Hold -> 6-Stage Fracture -> Booth -> Epilogue -> Manifest)
  // ---------------------------------------------------------------------------
  let finaleModalOpen = false;
  let disposeStage: (() => void) | undefined;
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
      | 'landing'
      | 'freight_booth'
      | 'epilogue'
      | 'manifest'
      | 'done';

    let uiStage: FinaleUiStage = 'approaching';
    let dispatchTimerSec = 1.5;
    let nextDispatchIdx = 0;
    const otherDispatches = fractureCtrl.getOtherLegDispatches();
    // Keep the illustrated landing call in the same run as the fracture,
    // including picture lookahead across the last cut of the yard.
    let scenes: StoryScene[] = [
      'The Workshop',
      'The First Lift',
      'Across the Canal',
      'The Spare Ring',
      'The Third Note',
      'Vesper',
    ].map((title, index) => ({ id: 'yard-' + (index + 1), title, art: index < 2 ? 'yard' : 'fracture' }));
    scenes.push({ id: 'landing-' + options.commandId, title: 'The Landing', art: 'landing' });
    let sceneIndex = 0;
    let narration: BroadcastRecording | null = null;
    let speechClock = new CampaignSpeechClock();
    let elapsedMs = 0;
    let playSounds: ReturnType<typeof storySoundTrack>;
    let leadInMs = 0;
    let paused = false;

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

    // Only the passenger choice and the signed manifest need a dialog.
    const modalBackdrop = makeEl(doc, 'div', 'chud-modal-backdrop chud-finale-backdrop');
    const modalBox = makeEl(doc, 'section', 'chud-modal chud-finale-modal pl');
    modalBox.setAttribute('role', 'dialog');
    modalBox.setAttribute('aria-modal', 'true');
    modalBackdrop.appendChild(modalBox);

    const pictures = new CampaignPictures(doc);
    const warm = (readings: readonly StoryScene[]) =>
      pictures.preload(readings.map((scene) => ({ ...scene, commandId: options.commandId })));
    warm(scenes);
    const stage = createCampaignStoryStage(doc, pictures, Boolean(options.reducedMotion));
    disposeStage = () => {
      stage.unmount();
      pictures.clear();
    };
    const syncLine = () => {
      if (!narration) return;
      pictures.show(
        narration,
        elapsedMs,
        scenes[sceneIndex].art,
        scenes[sceneIndex + 1]?.id,
        scenes[sceneIndex + 2]?.id
      );
      stage.draw(narration, elapsedMs, speechClock);
    };
    const pauseButton = stage.pause;
    pauseButton.addEventListener('click', () => {
      paused = !paused;
      options.audio.setPaused(paused);
      pauseButton.textContent = paused ? 'RESUME' : 'PAUSE';
    });
    const beginReading = (track: BroadcastRecording) => {
      options.audio.playBroadcastBeat({ id: track.id, speechPath: track.path, audioCueIds: [] });
    };
    const playScene = (delayMs = 0) => {
      const { id, title } = scenes[sceneIndex];
      modalBackdrop.remove();
      stage.setTitle(title);
      if (paused) options.audio.setPaused(false);
      paused = false;
      pauseButton.textContent = 'PAUSE';
      leadInMs = delayMs;

      elapsedMs = 0;
      speechClock = new CampaignSpeechClock();
      narration = sceneTrack(id, options.commandId);
      pictures.tractors = liftCtrl?.getCommittedOutcome()?.localModifierDetails.schoolBellCount ?? 0;
      playSounds = storySoundTrack(options.audio, narration, 0, pictures.tractors);
      if (!leadInMs) beginReading(narration);
      syncLine();
      stage.mount(root);
    };
    stage.replay.addEventListener('click', () => {
      options.audio.stopBroadcast();
      playScene();
    });
    const finishScene = (keepPictures = false) => {
      if (paused) options.audio.setPaused(false);
      paused = false;
      if (narration) options.audio.stopBroadcast();
      narration = null;
      stage.unmount();
      if (!keepPictures) pictures.clear();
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
      const btnFinish = makeBtn(doc, 'bt pr chud-finale-btn-primary', 'RECORD MANIFEST & CONTINUE');
      btnFinish.addEventListener('click', () => {
        finaleModalOpen = false;
        modalBackdrop.remove();
        uiStage = 'done';
        options.engine.setFlag(`${CAMPAIGN_ENDING_ID}:docked`, true);
      });
      foot.appendChild(btnFinish);
      modalBox.setAttribute('aria-label', 'Last Freight Manifest');
      modalBox.replaceChildren(head, body, foot);
      root.appendChild(modalBackdrop);
      btnFinish.focus?.();
    };

    const renderFreightBoothModal = (): void => {
      if (!liftCtrl) return;
      const roadSpec = liftCtrl.getRoadLiftSpec();
      const groups = liftCtrl.getAvailableGroups();
      const choiceState = liftCtrl.getChoiceState();
      if (choiceState.reservedOptionId) {
        const { vennAlive, rillKeptVoice } = liftCtrl.getCarryover();
        warm(lastLiftScenes(options.commandId, choiceState.reservedOptionId, vennAlive, rillKeptVoice));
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
            liftCtrl.listenToGroup(grp.optionId);
            liftCtrl.reserveGroup(grp.optionId);
          }
          renderFreightBoothModal();
        });

        cActs.appendChild(btnHold);
        card.appendChild(cActs);
        grid.appendChild(card);
      }

      body.appendChild(grid);

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      const btnRingBell = makeBtn(doc, 'bt pr chud-finale-btn-primary', 'RING BRASS FREIGHT BELL');
      btnRingBell.disabled = !choiceState.reservedOptionId;
      btnRingBell.addEventListener('click', () => {
        if (uiStage !== 'freight_booth' || !liftCtrl || !choiceState.reservedOptionId) return;
        const chosen = choiceState.reservedOptionId;
        const res = liftCtrl.ringFreightBell({ optionId: chosen, explicitBellRing: true });
        if (!res.ok) return;
        finishScene(true);
        options.audio.playCue('bell:actuator');
        options.engine.setFlag('chosen_lift_option_id', chosen);
        options.engine.setFlag('lift:selected_option_id', chosen);
        liftCtrl.revealBrokenWorldInReflection();
        liftCtrl.proceedToEpilogue();
        const { vennAlive, rillKeptVoice } = liftCtrl.getCarryover();
        scenes = lastLiftScenes(options.commandId, chosen, vennAlive, rillKeptVoice);
        sceneIndex = 0;
        uiStage = 'epilogue';
        // Keep the attack of the brass bell clear of the first spoken word.
        playScene(550);
      });
      // The landing is a single recorded exchange between the two groups.
      const replay = makeBtn(doc, 'bt chud-replay-call', 'REPLAY CALL');
      replay.addEventListener('click', () => {
        uiStage = 'landing';
        playScene();
      });
      foot.append(replay, btnRingBell);

      modalBox.setAttribute('aria-label', 'Last Lift Freight Booth');
      modalBox.replaceChildren(head, body, foot);
      if (!modalBackdrop.parentNode) root.appendChild(modalBackdrop);
      const held = grid.querySelector<HTMLButtonElement>('.is-reserved .chud-booth-btn-hold');
      (held ?? grid.querySelector<HTMLButtonElement>('.chud-booth-btn-hold'))?.focus();
    };

    const enterLanding = (): void => {
      for (let guard = 0; guard < 120 && fractureCtrl.phase !== 'fractured_complete'; guard++) {
        fractureCtrl.advance(2500);
      }
      options.onHorizonStateChange?.('fractured');

      if (!liftCtrl) {
        liftCtrl = LastLiftDeliveryController.fromFractureStage(fractureCtrl, {
          profile: options.profile,
          reducedMotion: Boolean(options.reducedMotion),
        });
      }
      uiStage = 'landing';
      sceneIndex++;
      playScene();
    };

    const playFractureStage = (): void => {
      options.onHorizonStateChange?.(FRACTURE_SEQUENCE_STAGES[sceneIndex].horizonState);
      playScene();
    };

    // Manual Skip and the end of the recording take the same path. Neither
    // can choose a carload, ring the bell or commit the manifest.
    const advanceStory = (): void => {
      if (uiStage === 'fracture_sequence') {
        const current = FRACTURE_SEQUENCE_STAGES[sceneIndex];
        if (sceneIndex + 1 === FRACTURE_SEQUENCE_STAGES.length) return enterLanding();
        fractureCtrl.advance(current.durationMs);
        sceneIndex++;
        playFractureStage();
      } else if (uiStage === 'landing') {
        finishScene();
        uiStage = 'freight_booth';
        renderFreightBoothModal();
      } else if (uiStage === 'epilogue') {
        if (++sceneIndex < scenes.length) {
          if (sceneIndex > 2) liftCtrl?.advance(10_000);
          playScene();
        } else {
          uiStage = 'manifest';
          renderManifestModal();
        }
      }
    };
    stage.skip.addEventListener('click', () => {
      options.audio.stopBroadcast();
      advanceStory();
    });

    const beginExplicitFractureSequence = (): void => {
      if (uiStage !== 'white_line_hold' || !options.engine.getFlag('ending:at_white_line')) return;
      fractureCtrl.acceptGateCall({ actingTeam: 0 });
      fractureCtrl.issueExplicitDockOrder({ team: 0, explicitReturnOrder: true });
      options.engine.setFlag('ending:explicit_dock_ordered', true);
      uiStage = 'fracture_sequence';
      finaleModalOpen = true;
      approachCard.hidden = true;
      playFractureStage();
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
        let dtMs = dtSec * 1000;
        if (leadInMs > 0) {
          const used = Math.min(dtMs, leadInMs);
          leadInMs -= used;
          if (leadInMs > 0) return;
          dtMs -= used;
          beginReading(narration);
        }
        const duration = narration.durationMs + 900;
        elapsedMs += speechClock.advance(options.audio, elapsedMs, duration, dtMs);
        syncLine();
        playSounds(elapsedMs);
        if (elapsedMs >= duration) advanceStory();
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
      disposeStage?.();
      if (options.kind === 'ending') options.audio.stopBroadcast();
      if (typeof root.remove === 'function') root.remove();
      else root.parentNode?.removeChild?.(root);
    },
  };
}
