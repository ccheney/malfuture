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

import { FRACTURE_STAGE5_CHIME_PROOF_ID, type CampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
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

      const ruleEl = makeEl(doc, 'p', 'chud-home-rule', outing.physicalRule);
      homePanel.appendChild(ruleEl);

      // Quote / inspection readout box
      const quoteBox = makeEl(doc, 'div', 'chud-home-quote');
      quoteBox.textContent = homeSpec.publicLineByVisit[outing.visitIndex] ?? outing.sceneryShift;
      homePanel.appendChild(quoteBox);

      // Compound Views, Residents & Parked Neighbor Vehicles
      const compoundSec = makeEl(doc, 'div', 'chud-home-sec');
      compoundSec.appendChild(makeEl(doc, 'div', 'lb chud-sec-lb', 'COMPOUND & RESIDENTS'));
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
      stepsHead.appendChild(makeEl(doc, 'div', 'lb chud-sec-lb', 'OUTING ERRAND'));
      const btnGuideNext = makeBtn(doc, 'bt chud-home-guide-btn', 'SEND DETACHMENT');
      stepsHead.appendChild(btnGuideNext);
      stepsSec.appendChild(stepsHead);

      const stepsList = makeEl(doc, 'ul', 'chud-list chud-home-steps');
      stepsSec.appendChild(stepsList);
      homePanel.appendChild(stepsSec);

      // Reversible Returning-Favor Choices
      const choicesSec = makeEl(doc, 'div', 'chud-home-sec');
      choicesSec.appendChild(makeEl(doc, 'div', 'lb chud-sec-lb', 'RETURNING FAVOR CHOICE (REVERSIBLE)'));
      const choicesGrid = makeEl(doc, 'div', 'chud-home-choices');
      choicesSec.appendChild(choicesGrid);
      homePanel.appendChild(choicesSec);

      // Footer Departure Actions
      const foot = makeEl(doc, 'footer', 'chud-home-foot');
      const btnDeclineLeave = makeBtn(doc, 'bt chud-home-btn-skip', 'ARCHIVE FOR LATER');
      const btnCommitDepart = makeBtn(doc, 'bt pr chud-home-btn-depart', 'COMMIT & DEPART');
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
        const curChoice = typeof fl['home:selected_choice_id'] === 'string' ? fl['home:selected_choice_id'] : '';
        if (!curChoice || curChoice === '__declined__') {
          if (outing.choices[0]) {
            options.engine.setFlag('home:selected_choice_id', outing.choices[0].id);
          }
        }
        options.engine.setFlag('home:step:0:done', true);
        options.engine.setFlag('home:step:1:done', true);
        options.engine.setFlag('home:outing_ready', true);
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
        const sig = `${s0}:${s1}:${sel}`;
        if (sig === lastSig) return;
        lastSig = sig;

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
            li.style.cursor = 'pointer';
            li.addEventListener('click', () => moveFriendlySquadToCoord(options.sim, options.map, step.coord));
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
            const cat = ch.effects[0]?.category?.replace(/_/g, ' ').toUpperCase() ?? 'FAVOR';
            const top = makeEl(doc, 'div', 'chud-home-choice-top');
            top.append(
              makeEl(doc, 'strong', 'chud-home-choice-title', ch.label),
              makeEl(
                doc,
                'span',
                `chud-badge ${active ? 'chud-tone-cyan' : 'chud-tone-neutral'}`,
                active ? '◆ SELECTED' : cat
              )
            );
            const sum = makeEl(doc, 'div', 'chud-home-choice-sum', ch.summary);
            card.append(top, sum);
            card.addEventListener('click', () => {
              options.engine.setFlag('home:selected_choice_id', ch.id);
              quoteBox.textContent = ch.endingTranscript;
              options.onEmitRadio({
                id: `home:${visitId}:choice:${ch.id}`,
                speaker: getFactionCallsign(options.commandId),
                text: ch.endingTranscript,
              });
              lastSig = '';
              syncHomePanel?.();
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
    let fractureStageTimerSec = 0;
    let epilogueIdx = 0;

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
    const btnExplicitDock = makeBtn(doc, 'bt pr chud-finale-btn-dock', 'ISSUE EXPLICIT DOCK ORDER');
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
    modalBackdrop.appendChild(modalBox);
    root.appendChild(modalBackdrop);

    btnGuideWhiteLine.addEventListener('click', () => {
      const whiteCoord =
        (options.engine.getState().flags['ending:white_line_coord'] as SurveyGridCoord | undefined) ?? 'C3';
      moveFriendlySquadToCoord(options.sim, options.map, whiteCoord);
    });

    const renderManifestModal = (): void => {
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
      const stages = liftCtrl.getEpilogueStages();
      if (!stages) {
        uiStage = 'manifest';
        renderManifestModal();
        return;
      }
      const stg = stages[epilogueIdx] ?? stages[0];
      if (stg.id === 'personal_closing' && options.commandId === 'rustborn') {
        options.audio.playCue('sfx:campaign/rustborn_closing_knock');
      }

      const head = makeEl(doc, 'header', 'chud-modal-head');
      const tCol = makeEl(doc, 'div', 'chud-modal-title-col');
      tCol.append(
        makeEl(
          doc,
          'div',
          'lb chud-sec-lb',
          `EPILOGUE ${epilogueIdx + 1} OF 3 · ${stg.timeHorizonLabel.toUpperCase()}`
        ),
        makeEl(doc, 'h2', 'chud-modal-title', stg.title)
      );
      head.append(tCol, makeEl(doc, 'span', 'chud-badge chud-tone-info', `◆ ${stg.timeHorizonLabel.toUpperCase()}`));

      const body = makeEl(doc, 'div', 'chud-modal-body chud-finale-stage-body');
      body.appendChild(makeEl(doc, 'p', 'chud-finale-narration', stg.narration));
      body.appendChild(makeEl(doc, 'div', 'chud-finale-tell', stg.visibleTell));

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      const btnNext = makeBtn(
        doc,
        'bt pr chud-finale-btn-primary',
        epilogueIdx + 1 < stages.length ? 'CONTINUE EPILOGUE' : 'VIEW FREIGHT MANIFEST'
      );
      btnNext.addEventListener('click', () => {
        if (epilogueIdx + 1 < stages.length) {
          epilogueIdx++;
          liftCtrl?.advance(10_000);
          renderEpilogueModal();
        } else {
          uiStage = 'manifest';
          renderManifestModal();
        }
      });
      foot.appendChild(btnNext);
      modalBox.replaceChildren(head, body, foot);
    };

    const renderFreightBoothModal = (): void => {
      if (!liftCtrl) return;
      finaleModalOpen = true;
      modalBackdrop.hidden = false;
      const roadSpec = liftCtrl.getRoadLiftSpec();
      const groups = liftCtrl.getAvailableGroups();
      const choiceState = liftCtrl.getChoiceState();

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
      const activeHeard = groups.find((g) => g.optionId === choiceState.reservedOptionId) ?? groups[0];
      radioBox.textContent = activeHeard.callTurns.map((t) => `${t.speakerName}: "${t.line}"`).join('  ');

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
          options.audio.playVoiceLine('voice:sunday:last-lift-making-room');
          radioBox.textContent = grp.callTurns.map((t) => `${t.speakerName}: "${t.line}"`).join('  ');
          renderFreightBoothModal();
        });

        const btnHold = makeBtn(
          doc,
          isHeld ? 'bt chud-booth-btn-hold' : 'bt pr chud-booth-btn-hold',
          isHeld ? 'RETURN CARD' : 'PLACE CARD IN BOOTH'
        );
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

        cActs.append(btnListen, btnHold);
        card.appendChild(cActs);
        grid.appendChild(card);
      }

      body.append(grid, radioBox);

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      const btnRingBell = makeBtn(doc, 'bt pr chud-finale-btn-primary', 'RING BRASS FREIGHT BELL');
      btnRingBell.disabled = !choiceState.reservedOptionId;
      btnRingBell.addEventListener('click', () => {
        if (!liftCtrl || !choiceState.reservedOptionId) return;
        const chosen = choiceState.reservedOptionId;
        const res = liftCtrl.ringFreightBell({ optionId: chosen, explicitBellRing: true });
        if (!res.ok) return;
        options.audio.playCue('comm:sfx:last-lift-lathe-brass-bell');
        options.engine.setFlag('chosen_lift_option_id', chosen);
        options.engine.setFlag('lift:selected_option_id', chosen);
        liftCtrl.revealBrokenWorldInReflection();
        liftCtrl.proceedToEpilogue();
        epilogueIdx = 0;
        uiStage = 'epilogue';
        renderEpilogueModal();
      });
      foot.appendChild(btnRingBell);

      modalBox.replaceChildren(head, body, foot);
    };

    const enterFreightBooth = (): void => {
      for (let guard = 0; guard < 120 && fractureCtrl.phase !== 'fractured_complete'; guard++) {
        fractureCtrl.advance(2500);
      }
      options.onHorizonStateChange?.('fractured');
      options.audio.playFractureThreeNoteChime(FRACTURE_STAGE5_CHIME_PROOF_ID);
      options.audio.playCue('comm:score:fracture-containment-coda');

      if (!liftCtrl) {
        liftCtrl = LastLiftDeliveryController.fromFractureStage(fractureCtrl, {
          reducedMotion: Boolean(options.reducedMotion),
        });
      }
      uiStage = 'freight_booth';
      renderFreightBoothModal();
    };

    let renderFractureStageModal: () => void = () => {};

    const stepNextFractureStage = (): void => {
      if (activeFractureIdx + 1 < FRACTURE_SEQUENCE_STAGES.length) {
        activeFractureIdx++;
        fractureStageTimerSec = options.reducedMotion ? 999 : 3.4;
        fractureCtrl.advance(3500);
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
      if (stg.soundsThirdNote) {
        options.audio.playFractureThreeNoteChime(FRACTURE_STAGE5_CHIME_PROOF_ID);
        options.audio.playCue('comm:score:fracture-containment-coda');
      }

      const head = makeEl(doc, 'header', 'chud-modal-head');
      const tCol = makeEl(doc, 'div', 'chud-modal-title-col');
      tCol.append(
        makeEl(
          doc,
          'div',
          'lb chud-sec-lb',
          `THE FRACTURE · STAGE ${activeFractureIdx + 1} OF ${FRACTURE_SEQUENCE_STAGES.length}`
        ),
        makeEl(doc, 'h2', 'chud-modal-title', stg.title)
      );
      const hBadge = makeEl(
        doc,
        'span',
        `chud-badge ${stg.soundsThirdNote ? 'chud-tone-cyan' : 'chud-tone-warn'}`,
        stg.soundsThirdNote ? '◆ THREE-NOTE CHIME' : `▲ HORIZON: ${stg.horizonState.toUpperCase()}`
      );
      head.append(tCol, hBadge);

      const body = makeEl(doc, 'div', 'chud-modal-body chud-finale-stage-body');
      body.appendChild(makeEl(doc, 'p', 'chud-finale-narration', stg.narration));
      if (stg.turns.length > 0) {
        const turnsBox = makeEl(doc, 'div', 'chud-finale-turns');
        for (const turn of stg.turns) {
          const row = makeEl(doc, 'div', 'chud-finale-turn');
          row.append(
            makeEl(doc, 'strong', 'chud-finale-speaker', `${turn.speakerName}: `),
            makeEl(doc, 'span', 'chud-finale-line', `"${turn.line}"`)
          );
          turnsBox.appendChild(row);
        }
        body.appendChild(turnsBox);
      }
      body.appendChild(makeEl(doc, 'div', 'chud-finale-tell', stg.visibleTell));

      const foot = makeEl(doc, 'footer', 'chud-modal-foot');
      const btnSkipToBooth = makeBtn(doc, 'bt', 'PROCEED TO FREIGHT BOOTH');
      const btnNextStage = makeBtn(
        doc,
        'bt pr chud-finale-btn-primary',
        activeFractureIdx + 1 < FRACTURE_SEQUENCE_STAGES.length ? 'NEXT STAGE' : 'OPEN FREIGHT BOOTH'
      );
      btnSkipToBooth.addEventListener('click', () => enterFreightBooth());
      btnNextStage.addEventListener('click', () => stepNextFractureStage());
      foot.append(btnSkipToBooth, btnNextStage);

      modalBox.replaceChildren(head, body, foot);
    };

    const beginExplicitFractureSequence = (): void => {
      if (uiStage !== 'approaching' && uiStage !== 'white_line_hold') return;
      fractureCtrl.acceptGateCall({ actingTeam: 0 });
      fractureCtrl.issueExplicitDockOrder({ team: 0, explicitReturnOrder: true });
      options.engine.setFlag('ending:explicit_dock_ordered', true);
      uiStage = 'fracture_sequence';
      activeFractureIdx = 0;
      fractureStageTimerSec = options.reducedMotion ? 999 : 3.4;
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
            'Carrier halted at the painted White Line [C3] (31 kg, with case). Issue the explicit return order when ready.';
          btnGuideWhiteLine.hidden = true;
          btnExplicitDock.hidden = false;
          options.audio.playVoiceLine('voice:nine-driver:white-line-fare');
          options.onEmitRadio({
            id: 'd12:white-line:0502',
            speaker: 'Yard Clerk (05:02)',
            text: ' Thirty-one kilos, with the case. Standing at the white paint — awaiting explicit return order.',
            coord: 'C3',
          });
        }

        if (st.flags['ending:explicit_dock_ordered'] === true) {
          beginExplicitFractureSequence();
        }
        return;
      }

      if (uiStage === 'fracture_sequence' && !options.reducedMotion) {
        fractureStageTimerSec -= dtSec;
        if (fractureStageTimerSec <= 0) {
          stepNextFractureStage();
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
      if (typeof root.remove === 'function') root.remove();
      else root.parentNode?.removeChild?.(root);
    },
  };
}
