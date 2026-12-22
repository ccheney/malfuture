/**
 * Pure validator for MALFUTURE: The Last District campaign audio cue sheet (#328).
 * Browser-safe (zero Node built-in imports); pass `fileExists` in tests/CLI to verify
 * every packaged and auditioned audio file resolves on disk.
 */
import {
  BROADCAST_SCENE_IDS,
  CAMPAIGN_COMMANDS,
  CATEGORY_LOUDNESS_BUDGETS,
  CONCURRENCY_GROUP_CEILINGS,
  SHARED_ENDING_SCENE_ID,
  TRANSFER_SCENE_IDS,
  TRANSITION_SCENE_IDS,
  type AudioValidationIssue,
  type AudioValidationReport,
  type CampaignAudioCue,
  type CampaignAudioScene,
  type CampaignCommandId,
} from './audioTypes.js';
import { CAMPAIGN_AUDIO_CUES, CAMPAIGN_AUDIO_SCENES } from './audioCueSheet.js';

export interface ValidateCampaignAudioOptions {
  readonly cues?: readonly CampaignAudioCue[];
  readonly scenes?: readonly CampaignAudioScene[];
  readonly fileExists?: (repoRelativePath: string) => boolean;
}

export function buildRequiredCampaignSceneIds(): string[] {
  const required: string[] = [
    ...BROADCAST_SCENE_IDS,
    ...TRANSFER_SCENE_IDS,
    ...TRANSITION_SCENE_IDS,
    SHARED_ENDING_SCENE_ID,
  ];
  for (const cmd of CAMPAIGN_COMMANDS) {
    required.push(`${cmd}-home`, `${cmd}-closing`);
    for (let v = 1; v <= 3; v++) required.push(`${cmd}-visit-${v}`);
    for (let m = 1; m <= 9; m++) required.push(`${cmd}-${String(m).padStart(2, '0')}`);
  }
  return required;
}

export function isThreeNoteFractureCue(cue: CampaignAudioCue): boolean {
  return cue.category === 'chime' && (cue.chime?.noteCount === 3 || cue.chime?.unlockGate === 'fracture_only');
}

export function validateCampaignAudioSheet(options: ValidateCampaignAudioOptions = {}): AudioValidationReport {
  const cues = options.cues ?? CAMPAIGN_AUDIO_CUES;
  const scenes = options.scenes ?? CAMPAIGN_AUDIO_SCENES;
  const fileExists = options.fileExists;
  const issues: AudioValidationIssue[] = [];

  const push = (code: AudioValidationIssue['code'], subject: string, message: string): void => {
    issues.push({ code, subject, message });
  };

  const cueMap = new Map<string, CampaignAudioCue>();
  for (const cue of cues) {
    if (cueMap.has(cue.cueId)) {
      push('DUPLICATE_CUE_ID', cue.cueId, `Duplicate cueId "${cue.cueId}".`);
      continue;
    }
    cueMap.set(cue.cueId, cue);

    if (!cue.sourceId.trim()) {
      push('MISSING_PROVENANCE_ID', cue.cueId, 'Cue must record a non-empty provenance sourceId.');
    }
    if (cue.captionFallback.trim().length < 12) {
      push('EMPTY_CAPTION', cue.cueId, 'Cue must provide a descriptive plain captionFallback for silent play.');
    }

    const budget = CATEGORY_LOUDNESS_BUDGETS[cue.category];
    if (cue.targetLufs < budget.minLufs || cue.targetLufs > budget.maxLufs) {
      push(
        'LOUDNESS_OUT_OF_BUDGET',
        cue.cueId,
        `targetLufs ${cue.targetLufs} outside ${cue.category} budget [${budget.minLufs}, ${budget.maxLufs}].`
      );
    }
    if (cue.truePeakMaxDbfs > budget.truePeakCeilingDbfs) {
      push(
        'LOUDNESS_OUT_OF_BUDGET',
        cue.cueId,
        `truePeakMaxDbfs ${cue.truePeakMaxDbfs} exceeds ${budget.truePeakCeilingDbfs} dBFS ceiling.`
      );
    }

    const maxGroup = CONCURRENCY_GROUP_CEILINGS[cue.concurrencyGroup];
    if (cue.maxConcurrent < 1 || cue.maxConcurrent > maxGroup || cue.minIntervalSec < 0) {
      push(
        'CONCURRENCY_OVER_CEILING',
        cue.cueId,
        `Concurrency ${cue.maxConcurrent} (minInterval=${cue.minIntervalSec}s) invalid for ${cue.concurrencyGroup} (max ${maxGroup}).`
      );
    }

    if (cue.spatialVisibility === 'shroud_diffuse' && (cue.category === 'voice' || cue.category === 'chime')) {
      push(
        'SPATIAL_SIGHT_VIOLATION',
        cue.cueId,
        'Unexplored shroud_diffuse layer must never carry identifiable voices or chimes.'
      );
    }

    const requiresLocalFile = cue.source === 'existing' || cue.commissionIssue === '#328';
    if (requiresLocalFile) {
      if (!cue.packagedPath) {
        push('MISSING_PACKAGED_FILE', cue.cueId, 'Existing or #328 audition cue must specify packagedPath.');
      } else if (fileExists && !fileExists(cue.packagedPath)) {
        push('MISSING_PACKAGED_FILE', cue.cueId, `Packaged file does not exist on disk: ${cue.packagedPath}`);
      }
    }
  }

  const sceneMap = new Map<string, CampaignAudioScene>();
  const referencedCues = new Set<string>();
  for (const sc of scenes) {
    if (sceneMap.has(sc.sceneId)) {
      push('DUPLICATE_SCENE_ID', sc.sceneId, `Duplicate sceneId "${sc.sceneId}".`);
      continue;
    }
    sceneMap.set(sc.sceneId, sc);

    if (sc.allowThreeNoteChime && sc.sceneId !== SHARED_ENDING_SCENE_ID) {
      push('THREE_NOTE_CHIME_LEAK', sc.sceneId, `Only "${SHARED_ENDING_SCENE_ID}" may set allowThreeNoteChime=true.`);
    }

    let hasThreeNote = false;
    for (const cid of sc.cueIds) {
      const cue = cueMap.get(cid);
      if (!cue) {
        push('UNKNOWN_SCENE_CUE', `${sc.sceneId} -> ${cid}`, `Scene references undefined cue "${cid}".`);
        continue;
      }
      referencedCues.add(cid);
      if (isThreeNoteFractureCue(cue)) {
        hasThreeNote = true;
        if (sc.sceneId !== SHARED_ENDING_SCENE_ID || !sc.allowThreeNoteChime) {
          push(
            'THREE_NOTE_CHIME_LEAK',
            `${sc.sceneId} -> ${cid}`,
            'Three-note departure chime is strictly forbidden before the Fracture.'
          );
        }
      }
    }
    if (sc.sceneId === SHARED_ENDING_SCENE_ID && !hasThreeNote) {
      push('THREE_NOTE_CHIME_LEAK', sc.sceneId, 'Fracture ending scene must include the gated three-note chime.');
    }
  }

  for (const cue of cues) {
    if (!referencedCues.has(cue.cueId)) {
      push('UNREFERENCED_CUE', cue.cueId, `Cue "${cue.cueId}" is not spotted in any campaign scene.`);
    }
  }

  for (const requiredId of buildRequiredCampaignSceneIds()) {
    if (!sceneMap.has(requiredId)) {
      push('MISSING_REQUIRED_SCENE', requiredId, `Missing required campaign scene "${requiredId}".`);
    }
  }

  const seenTwoNotePerspectives = new Set<CampaignCommandId>();
  let fractureThreeNoteCount = 0;
  for (const cue of cues) {
    if (cue.category !== 'chime' || !cue.chime) continue;
    const { noteCount, unlockGate, perspective, pitchesHz } = cue.chime;
    if (pitchesHz.length !== noteCount) {
      push(
        'MISSING_FACTION_CHIME',
        cue.cueId,
        `Chime pitchesHz length (${pitchesHz.length}) != noteCount (${noteCount}).`
      );
    }
    if (noteCount === 2 && unlockGate === 'campaign_open' && perspective !== 'open_air_fracture') {
      seenTwoNotePerspectives.add(perspective);
    } else if (noteCount === 3 && unlockGate === 'fracture_only' && perspective === 'open_air_fracture') {
      fractureThreeNoteCount++;
    } else {
      push(
        'THREE_NOTE_CHIME_LEAK',
        cue.cueId,
        `Invalid chime gate/note combination: noteCount=${noteCount}, gate=${unlockGate}, perspective=${perspective}.`
      );
    }
  }

  for (const cmd of CAMPAIGN_COMMANDS) {
    if (!seenTwoNotePerspectives.has(cmd)) {
      push('MISSING_FACTION_CHIME', cmd, `Missing audited two-note departure chime perspective for command "${cmd}".`);
    }
  }
  if (fractureThreeNoteCount !== 1) {
    push(
      'MISSING_FACTION_CHIME',
      'chime:3note:fracture',
      `Expected exactly 1 Fracture-only three-note chime, found ${fractureThreeNoteCount}.`
    );
  }

  const existingCues = cues.filter((c) => c.source === 'existing').length;
  const auditionCues = cues.filter((c) => c.commissionIssue === '#328').length;
  const commissionCues = cues.filter((c) => c.commissionIssue !== null && c.commissionIssue !== '#328').length;

  return {
    ok: issues.length === 0,
    issues,
    stats: {
      totalCues: cues.length,
      existingCues,
      auditionCues,
      commissionCues,
      totalScenes: scenes.length,
    },
  };
}
