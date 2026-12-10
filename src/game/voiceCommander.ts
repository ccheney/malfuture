/**
 * On-Device Voice Commander for MALFUTURE (Issue #14).
 * - Wraps Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with
 *   `processLocally = true` (when supported) and `SpeechRecognitionPhrase`
 *   command biasing so zero audio/transcripts leave the player's machine.
 * - Exposes a pure, deterministic `parseVoiceCommand(transcript)` helper for
 *   tactical RTS command parsing (selection, camera, build, train, powers, system).
 * - Handles unavailable APIs, missing local language packs, and permission
 *   denials gracefully with zero thrown errors.
 */

import { FACTION_LORE, PLAYABLE_FACTIONS, type LoreEntry } from './factionLore.js';

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};

type AliasRow = readonly [string, string, string];

const BUILDING_ALIASES: readonly AliasRow[] = [
  ['wall turret', 'wallturret', 'Wall Turret'],
  ['wall gate', 'wallgate', 'Wall Gate'],
  ['alloy silo', 'alloysilo', 'Alloy Silo'],
  ['alloy vault', 'alloysilo', 'Alloy Silo'],
  ['alloy smelter', 'extractor', 'Alloy Smelter'],
  ['vitrix refinery', 'refinery', 'Vitrix Refinery'],
  ['crystal silo', 'silo', 'Crystal Silo'],
  ['turbine plant', 'power', 'Turbine Plant'],
  ['power plant', 'power', 'Turbine Plant'],
  ['droid bay', 'droidbay', 'Droid Bay'],
  ['war factory', 'factory', 'War Factory'],
  ['vehicle factory', 'factory', 'War Factory'],
  ['armor bay', 'factory', 'War Factory'],
  ['radar array', 'radar', 'Radar Array'],
  ['emp tower', 'emptower', 'EMP Tower'],
  ['emp dome', 'emptower', 'EMP Tower'],
  ['sam site', 'sam', 'SAM Site'],
  ['anti air', 'sam', 'SAM Site'],
  ['repair bay', 'repairbay', 'Repair Bay'],
  ['repair pad', 'repairbay', 'Repair Bay'],
  ['tech center', 'tech', 'Tech Center'],
  ['tech lab', 'tech', 'Tech Center'],
  ['research lab', 'tech', 'Tech Center'],
  ['drone hive', 'hive', 'Drone Hive'],
  ['prism tower', 'obelisk', 'Prism Obelisk'],
  ['laser tower', 'obelisk', 'Prism Obelisk'],
  ['gun turret', 'turret', 'Gun Turret'],
  ['defense turret', 'turret', 'Gun Turret'],
  ['super weapon', 'superweapon', 'Catalyst Superweapon'],
  ['superweapon', 'superweapon', 'Catalyst Superweapon'],
  ['orbital cannon', 'superweapon', 'Catalyst Superweapon'],
  ['turret', 'turret', 'Gun Turret'],
  ['turbine', 'power', 'Turbine Plant'],
  ['power', 'power', 'Turbine Plant'],
  ['generator', 'power', 'Turbine Plant'],
  ['refinery', 'refinery', 'Vitrix Refinery'],
  ['extractor', 'extractor', 'Alloy Smelter'],
  ['smelter', 'extractor', 'Alloy Smelter'],
  ['silo', 'silo', 'Crystal Silo'],
  ['barracks', 'droidbay', 'Droid Bay'],
  ['droidbay', 'droidbay', 'Droid Bay'],
  ['factory', 'factory', 'War Factory'],
  ['radar', 'radar', 'Radar Array'],
  ['sam', 'sam', 'SAM Site'],
  ['tech', 'tech', 'Tech Center'],
  ['helipad', 'helipad', 'Helipad'],
  ['airfield', 'helipad', 'Helipad'],
  ['heliport', 'helipad', 'Helipad'],
  ['hive', 'hive', 'Drone Hive'],
  ['obelisk', 'obelisk', 'Prism Obelisk'],
  ['wall', 'wall', 'Fortified Wall'],
  ['barrier', 'wall', 'Fortified Wall'],
  ['gate', 'wallgate', 'Wall Gate'],
];

// Artillery emplacement aliases kept out of GENERIC_ALIAS_PHRASES so faction lore shorts
// (such as Glassbone's `HOWITZER` for siege or faction artillery shorts) are never shadowed.
const ARTILLERY_BUILDING_ALIASES: readonly AliasRow[] = [
  ['artillery bastion', 'artillery', 'Artillery Bastion'],
  ['counter battery', 'artillery', 'Artillery Bastion'],
];

// Single-word artillery aliases require an explicit build verb so bare/train "artillery"
// and "howitzer" continue routing to the Siege unit & faction lore aliases.
const BUILD_ONLY_BUILDING_ALIASES: readonly AliasRow[] = [
  ['howitzer', 'artillery', 'Artillery Bastion'],
  ['artillery', 'artillery', 'Artillery Bastion'],
];

const UNIT_ALIASES: readonly AliasRow[] = [
  ['salvage crawler', 'salvager', 'Salvage Crawler'],
  ['flame tank', 'flamer', 'Flame Tank'],
  ['siege tank', 'siege', 'Siege Artillery'],
  ['battle tank', 'tank', 'Battle Tank'],
  ['heavy tank', 'tank', 'Battle Tank'],
  ['rocket trooper', 'rocket', 'Rocket Trooper'],
  ['missile trooper', 'rocket', 'Rocket Trooper'],
  ['anti tank', 'rocket', 'Rocket Trooper'],
  ['recon buggy', 'scout', 'Recon Buggy'],
  ['emp walker', 'empwalker', 'EMP Walker'],
  ['rail gun', 'railgun', 'Railgun Tank'],
  ['rail tank', 'railgun', 'Railgun Tank'],
  ['mobile construction vehicle', 'mcv', 'MCV'],
  ['salvager', 'salvager', 'Salvage Crawler'],
  ['crawler', 'salvager', 'Salvage Crawler'],
  ['harvester', 'harvester', 'Bulk Harvester'],
  ['collector', 'harvester', 'Bulk Harvester'],
  ['miner', 'harvester', 'Bulk Harvester'],
  ['flamer', 'flamer', 'Flame Tank'],
  ['pyro', 'flamer', 'Flame Tank'],
  ['siege', 'siege', 'Siege Artillery'],
  ['artillery', 'siege', 'Siege Artillery'],
  ['mortar', 'siege', 'Siege Artillery'],
  ['tank', 'tank', 'Battle Tank'],
  ['armor', 'tank', 'Battle Tank'],
  ['rocket', 'rocket', 'Rocket Trooper'],
  ['engineer', 'engineer', 'Field Engineer'],
  ['sapper', 'engineer', 'Field Engineer'],
  ['purge', 'purge', 'Purge Hazmat'],
  ['hazmat', 'purge', 'Purge Hazmat'],
  ['droid', 'droid', 'Combat Droid'],
  ['trooper', 'droid', 'Combat Droid'],
  ['infantry', 'droid', 'Combat Droid'],
  ['soldier', 'droid', 'Combat Droid'],
  ['scout', 'scout', 'Recon Buggy'],
  ['buggy', 'scout', 'Recon Buggy'],
  ['gunship', 'gunship', 'Gunship VTOL'],
  ['helicopter', 'gunship', 'Gunship VTOL'],
  ['chopper', 'gunship', 'Gunship VTOL'],
  ['vtol', 'gunship', 'Gunship VTOL'],
  ['swarmer', 'swarmer', 'Swarmer Drone'],
  ['drones', 'swarmer', 'Swarmer Drone'],
  ['drone', 'swarmer', 'Swarmer Drone'],
  ['walker', 'empwalker', 'EMP Walker'],
  ['mech', 'empwalker', 'EMP Walker'],
  ['railgun', 'railgun', 'Railgun Tank'],
  ['mcv', 'mcv', 'MCV'],
];

const POWER_ALIASES: readonly AliasRow[] = [
  ['catalyst strike', 'catalyst_strike', 'Catalyst Strike'],
  ['orbital strike', 'catalyst_strike', 'Catalyst Strike'],
  ['orbital beam', 'catalyst_strike', 'Catalyst Strike'],
  ['fire superweapon', 'catalyst_strike', 'Catalyst Strike'],
  ['catalyst', 'catalyst_strike', 'Catalyst Strike'],
  ['emp shockwave', 'emp_shockwave', 'EMP Shockwave'],
  ['emp pulse', 'emp_shockwave', 'EMP Shockwave'],
  ['emp blast', 'emp_shockwave', 'EMP Shockwave'],
  ['fire emp', 'emp_shockwave', 'EMP Shockwave'],
  ['shockwave', 'emp_shockwave', 'EMP Shockwave'],
  ['recon sweep', 'recon_sweep', 'Orbital Sat-Scan'],
  ['sat scan', 'recon_sweep', 'Orbital Sat-Scan'],
  ['radar scan', 'recon_sweep', 'Orbital Sat-Scan'],
  ['recon', 'recon_sweep', 'Orbital Sat-Scan'],
  ['scan', 'recon_sweep', 'Orbital Sat-Scan'],
];

export const SPEECH_BIASING_PHRASES = Object.freeze([
  { phrase: 'select all army', boost: 5.0 },
  { phrase: 'select all units', boost: 4.5 },
  { phrase: 'find idle harvester', boost: 5.0 },
  { phrase: 'idle combat units', boost: 4.0 },
  { phrase: 'jump to base', boost: 5.0 },
  { phrase: 'jump to alert', boost: 5.0 },
  { phrase: 'attack move', boost: 6.0 },
  { phrase: 'retreat', boost: 5.0 },
  { phrase: 'fall back', boost: 4.0 },
  { phrase: 'stop', boost: 4.5 },
  { phrase: 'upgrade yard', boost: 5.5 },
  { phrase: 'pack yard', boost: 4.5 },
  { phrase: 'deploy mcv', boost: 4.5 },
  { phrase: 'build power', boost: 5.0 },
  { phrase: 'build refinery', boost: 5.0 },
  { phrase: 'build factory', boost: 5.0 },
  { phrase: 'build turret', boost: 5.0 },
  { phrase: 'build artillery', boost: 4.5 },
  { phrase: 'build tech', boost: 5.0 },
  { phrase: 'build radar', boost: 4.5 },
  { phrase: 'build smelter', boost: 4.5 },
  { phrase: 'train tank', boost: 5.0 },
  { phrase: 'train droid', boost: 5.0 },
  { phrase: 'train harvester', boost: 5.0 },
  { phrase: 'train salvager', boost: 5.0 },
  { phrase: 'train gunship', boost: 4.5 },
  { phrase: 'train railgun', boost: 4.5 },
  { phrase: 'recon sweep', boost: 5.5 },
  { phrase: 'emp pulse', boost: 5.5 },
  { phrase: 'orbital strike', boost: 6.0 },
  { phrase: 'catalyst strike', boost: 5.5 },
  { phrase: 'pause game', boost: 4.5 },
  { phrase: 'resume game', boost: 4.5 },
]);

function normalizeAliasPhrase(raw: string): string {
  return raw
    .toLowerCase()
    .replaceAll(/[-_/]+/g, ' ')
    .replaceAll(/[^a-z0-9\s]/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * Faction lore aliases (#125). Each faction's full names, the last two words of
 * names with three or more words, and the card shorts map to the base id.
 * A lore alias only matches when the transcript carries a verb of its own
 * category (build / train / fire), so ordinary speech without a verb parses
 * exactly as the generic tables do. A phrase that two ids of one category
 * share, or that a generic alias of any category contains (`catalyst`,
 * `orbital`), is left out, so the generic phrases keep their meaning.
 */
const GENERIC_ALIAS_PHRASES: readonly string[] = [...BUILDING_ALIASES, ...UNIT_ALIASES, ...POWER_ALIASES].map(
  (row) => row[0]
);

function isInsideGenericAlias(phrase: string): boolean {
  const re = new RegExp(`\\b${phrase.replaceAll(/\s+/g, '\\s+')}\\b`);
  return GENERIC_ALIAS_PHRASES.some((generic) => re.test(generic));
}

function buildLoreAliasList(category: 'buildings' | 'units' | 'powers'): readonly AliasRow[] {
  const targets = new Map<string, { id: string; label: string } | 'shared'>();
  const add = (phrase: string, id: string, label: string) => {
    const clean = normalizeAliasPhrase(phrase);
    if (clean.length < 3 || isInsideGenericAlias(clean)) return;
    const cur = targets.get(clean);
    if (!cur) targets.set(clean, { id, label });
    else if (cur !== 'shared' && cur.id !== id) targets.set(clean, 'shared');
  };
  for (const fid of PLAYABLE_FACTIONS) {
    const table: Readonly<Record<string, LoreEntry>> = FACTION_LORE[fid][category];
    for (const [id, entry] of Object.entries(table)) {
      const words = normalizeAliasPhrase(entry.name).split(' ');
      add(entry.name, id, entry.name);
      if (words.length >= 3) add(words.slice(-2).join(' '), id, entry.name);
      add(entry.short, id, entry.name);
    }
  }
  const rows: AliasRow[] = [];
  for (const [phrase, target] of targets) {
    if (target !== 'shared') rows.push([phrase, target.id, target.label]);
  }
  // Longest phrase first, so "flak box turret wall" wins over "turret wall".
  rows.sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1));
  return Object.freeze(rows);
}

const LORE_BUILDING_ALIASES = buildLoreAliasList('buildings');
const LORE_UNIT_ALIASES = buildLoreAliasList('units');
const LORE_POWER_ALIASES = buildLoreAliasList('powers');

const POWER_VERB_RE = /\b(fire|launch|use|activate|cast|trigger|unleash|call\s+in)\b/;
const BUILD_VERB_RE = /\b(build|construct|place|erect)\b/;
const TRAIN_VERB_RE = /\b(train|produce|queue|recruit|make|spawn|deploy)\b/;

function phraseRegExp(phrase: string): RegExp {
  return new RegExp(`\\b${phrase.replaceAll(/\s+/g, '\\s+')}\\b`);
}

/**
 * First lore alias in the transcript whose category verb is spoken outside the
 * alias itself, so a name such as "Nomad Land-Train" does not supply its own
 * "train" ("attack the land train" stays no command).
 */
function findLoreMatch(
  text: string,
  loreTable: readonly AliasRow[],
  verbRe: RegExp
): { id: string; label: string; matchedPhrase: string } | null {
  for (const [phrase, id, label] of loreTable) {
    const re = phraseRegExp(phrase);
    if (re.test(text) && verbRe.test(text.replace(re, ' '))) {
      return { id, label, matchedPhrase: phrase };
    }
  }
  return null;
}

export type VoiceCommandCategory = 'selection' | 'camera' | 'build' | 'train' | 'tactical' | 'power' | 'system';

export interface VoiceCommandResult {
  action: string;
  category: VoiceCommandCategory;
  params: Record<string, unknown>;
  confidence: number;
  matchedText: string;
  canonicalLabel: string;
}

export interface SpeechBiasingPhrase {
  phrase: string;
  boost?: number;
}

export interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

export interface SpeechRecognitionAlternativeLike {
  transcript?: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultEventLike {
  resultIndex?: number;
  results?: ArrayLike<SpeechRecognitionResultLike | undefined>;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  processLocally?: boolean;
  phrases?: Array<{ phrase: string; boost?: number }>;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onstart?: ((ev: unknown) => void) | null;
  onend?: ((ev: unknown) => void) | null;
  onerror?: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult?: ((ev: SpeechRecognitionResultEventLike) => void) | null;
}

export interface SpeechRecognitionCtorLike {
  new (): SpeechRecognitionInstanceLike;
  available?: (opts: { processLocally?: boolean; langs?: string[] }) => Promise<string>;
  install?: (opts: { langs?: string[]; processLocally?: boolean }) => Promise<boolean>;
  prototype?: Record<string, unknown>;
}

export interface VoiceCommanderAudioLike {
  setInputDucking?: (active: boolean) => void;
}

export interface VoiceCommanderOptions {
  enabled?: boolean;
  lang?: string;
  processLocally?: boolean;
  phrases?: SpeechBiasingPhrase[];
  audio?: VoiceCommanderAudioLike | null;
  onPushToTalk?: ((active: boolean) => void) | null;
  onCommand?: (cmd: VoiceCommandResult, meta: { transcript: string; confidence: number }) => boolean | void;
  onUnrecognized?: (transcript: string) => void;
  onInterim?: (transcript: string) => void;
  onStatusChange?: (state: VoiceCommanderState) => void;
  onError?: (errInfo: { code: string; message: string }) => void;
  SpeechRecognitionCtor?: SpeechRecognitionCtorLike | null;
}

export interface VoiceCommanderState {
  supported: boolean;
  localSupported: boolean;
  localActive: boolean;
  enabled: boolean;
  listening: boolean;
  pttPressed: boolean;
  status: string;
  availability: string;
  lang: string;
  lastTranscript: string;
  lastError: { code: string; message: string } | null;
}

function getErrNameAndMsg(err: unknown): { name: string; message: string } {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    return {
      name: typeof rec.name === 'string' ? rec.name : '',
      message: typeof rec.message === 'string' ? rec.message : String(err),
    };
  }
  return { name: '', message: String(err) };
}

function normalizeTranscript(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replaceAll(/[-_/]+/g, ' ')
    .replaceAll(/[^a-z0-9\s]/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replace(/^(?:hey\s+|ok\s+|okay\s+|please\s+|commander\s+|computer\s+|system\s+)+/, '')
    .trim();
}

function parseSmallNumber(text: string): number | null {
  const digitMatch = text.match(/\b([1-9])\b/);
  if (digitMatch) return Number(digitMatch[1]);
  for (const [word, val] of Object.entries(NUMBER_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(text)) {
      return val;
    }
  }
  return null;
}

function findAliasMatch(
  text: string,
  aliasTable: readonly AliasRow[]
): { id: string; label: string; matchedPhrase: string } | null {
  for (const [phrase, id, label] of aliasTable) {
    const escaped = phrase.replaceAll(/\s+/g, '\\s+');
    if (new RegExp(`\\b${escaped}\\b`).test(text)) {
      return { id, label, matchedPhrase: phrase };
    }
  }
  return null;
}

/**
 * Pure, deterministic RTS voice transcript parser.
 * Maps spoken tactical commands into structured action descriptors.
 */
export function parseVoiceCommand(transcript: string): VoiceCommandResult | null {
  const norm = normalizeTranscript(transcript);
  if (!norm) return null;

  // 1. Yard / construction meta actions
  if (/\b(upgrade|tier\s*up)\b.*\b(yard|hq|base|command)\b|\bupgrade\s+yard\b/.test(norm)) {
    return {
      action: 'upgradeYard',
      category: 'build',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: 'Upgrade Construction Yard',
    };
  }
  if (/\b(cancel|abort)\b.*\b(build|building|construction|queue)\b/.test(norm)) {
    return {
      action: 'cancelBuild',
      category: 'build',
      params: {},
      confidence: 0.92,
      matchedText: norm,
      canonicalLabel: 'Cancel Construction',
    };
  }
  if (/\b(pack\s+yard|pack\s+construction\s+yard|deploy\s+mcv|deploy\s+yard|unpack\s+mcv)\b/.test(norm)) {
    return {
      action: 'packOrDeploy',
      category: 'tactical',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: 'Pack / Deploy Yard',
    };
  }

  // 2. Selection & camera presets
  if (
    /\b(select\s+all\s+army|select\s+all\s+units|all\s+combat\s+units|select\s+army|all\s+troops|all\s+units)\b/.test(
      norm
    )
  ) {
    return {
      action: 'selectAllArmy',
      category: 'selection',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: 'Select All Army',
    };
  }
  if (/\b(idle\s+harvester|find\s+harvester|idle\s+worker|idle\s+salvager|select\s+harvester)\b/.test(norm)) {
    return {
      action: 'findIdleHarvester',
      category: 'selection',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: 'Find Idle Harvester',
    };
  }
  if (/\b(idle\s+combat|idle\s+units|idle\s+troops|find\s+idle\s+units)\b/.test(norm)) {
    return {
      action: 'findIdleCombat',
      category: 'selection',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: 'Find Idle Combat Units',
    };
  }
  if (/\b(?:select\s+)?(?:group|squad)\b/.test(norm)) {
    const group = parseSmallNumber(norm);
    if (group !== null && group >= 1 && group <= 9) {
      return {
        action: 'selectGroup',
        category: 'selection',
        params: { group },
        confidence: 0.93,
        matchedText: norm,
        canonicalLabel: `Select Group ${group}`,
      };
    }
  }
  if (/\b(jump|go|snap|center|camera|focus)\b.*\b(base|home|hq|yard)\b|\b(go\s+home|to\s+base)\b/.test(norm)) {
    return {
      action: 'cameraHome',
      category: 'camera',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: 'Camera: Home Yard',
    };
  }
  if (/\b(jump|go|snap|camera|zoom|focus)\b.*\b(alert|battle|attack|danger)\b|\blast\s+alert\b/.test(norm)) {
    return {
      action: 'cameraAlert',
      category: 'camera',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: 'Camera: Jump to Alert',
    };
  }
  if (/\b(?:camera|bookmark|sector)\b/.test(norm)) {
    const slot = parseSmallNumber(norm);
    if (slot !== null && slot >= 1 && slot <= 4) {
      return {
        action: 'cameraBookmark',
        category: 'camera',
        params: { slot },
        confidence: 0.91,
        matchedText: norm,
        canonicalLabel: `Camera Bookmark ${slot}`,
      };
    }
  }

  // 3. Tactical unit orders
  if (/\b(attack\s+move|assault\s+move|a\s+move|engage\s+move)\b/.test(norm)) {
    return {
      action: 'attackMove',
      category: 'tactical',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: 'Attack Move Mode',
    };
  }
  if (/\b(retreat|fall\s+back|pull\s+back|withdraw|return\s+to\s+base)\b/.test(norm)) {
    return {
      action: 'retreat',
      category: 'tactical',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: 'Retreat to Base',
    };
  }
  if (
    /^(?:stop|halt|hold\s+position|hold\s+fire|cancel\s+order)$/.test(norm) ||
    /\b(units\s+stop|all\s+stop|hold\s+position)\b/.test(norm)
  ) {
    return {
      action: 'stop',
      category: 'tactical',
      params: {},
      confidence: 0.93,
      matchedText: norm,
      canonicalLabel: 'Stop Units',
    };
  }

  // 4. Commander Powers (check before build so "fire superweapon" / "orbital strike" routes to power)
  const isExplicitBuildVerb = /\b(build|construct|place|make|erect|deploy)\b/.test(norm);
  if (!isExplicitBuildVerb) {
    const powerMatch = findLoreMatch(norm, LORE_POWER_ALIASES, POWER_VERB_RE) || findAliasMatch(norm, POWER_ALIASES);
    if (powerMatch) {
      return {
        action: 'power',
        category: 'power',
        params: { powerType: powerMatch.id },
        confidence: 0.95,
        matchedText: norm,
        canonicalLabel: `Power: ${powerMatch.label}`,
      };
    }
    if (/\bsuperweapon\b/.test(norm) && /\b(fire|launch|use|activate|strike|drop)\b/.test(norm)) {
      return {
        action: 'power',
        category: 'power',
        params: { powerType: 'catalyst_strike' },
        confidence: 0.94,
        matchedText: norm,
        canonicalLabel: 'Power: Catalyst Strike',
      };
    }
  }

  // 5. Build structures
  // Words like "make", "deploy", and "queue" match TRAIN_VERB_RE; allow them to fall through
  // to building matching when no unit matches, while strict train verbs ("train", "recruit") stay unit-only.
  const buildVerb = BUILD_VERB_RE.test(norm);
  const trainVerb = TRAIN_VERB_RE.test(norm);
  const sharedProdVerb = /\b(make|deploy|queue)\b/.test(norm);
  const uMatch =
    (trainVerb ? findLoreMatch(norm, LORE_UNIT_ALIASES, TRAIN_VERB_RE) : null) || findAliasMatch(norm, UNIT_ALIASES);

  if (buildVerb || !trainVerb || (sharedProdVerb && !uMatch)) {
    const artilleryMatch = findAliasMatch(norm, ARTILLERY_BUILDING_ALIASES);
    const bMatch =
      (buildVerb || sharedProdVerb
        ? findLoreMatch(norm, LORE_BUILDING_ALIASES, /\b(build|construct|place|erect|make|deploy|queue)\b/)
        : null) ||
      artilleryMatch ||
      findAliasMatch(norm, BUILDING_ALIASES) ||
      (buildVerb ? findAliasMatch(norm, BUILD_ONLY_BUILDING_ALIASES) : null);
    if (bMatch && (buildVerb || !uMatch || Boolean(artilleryMatch))) {
      return {
        action: 'build',
        category: 'build',
        params: { buildingType: bMatch.id },
        confidence: buildVerb ? 0.95 : 0.84,
        matchedText: norm,
        canonicalLabel: `Build ${bMatch.label}`,
      };
    }
  }

  // 6. Train units
  if (trainVerb || !buildVerb) {
    if (uMatch) {
      // Count from the words around the name, so "K-9 Striker" or "Six-Cell Hive-Truck" is not read as a count.
      const countText = norm.replace(phraseRegExp(uMatch.matchedPhrase), ' ');
      const parsedCount = parseSmallNumber(countText);
      const count = parsedCount !== null ? Math.min(5, Math.max(1, parsedCount)) : 1;
      return {
        action: 'train',
        category: 'train',
        params: { unitType: uMatch.id, count },
        confidence: trainVerb ? 0.95 : 0.84,
        matchedText: norm,
        canonicalLabel: count > 1 ? `Train ${count}× ${uMatch.label}` : `Train ${uMatch.label}`,
      };
    }
  }

  // 7. System / game flow
  if (/\b(pause|pause\s+game|freeze\s+game)\b/.test(norm)) {
    return {
      action: 'pause',
      category: 'system',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: 'Pause Match',
    };
  }
  if (/\b(resume|unpause|resume\s+game|continue\s+game)\b/.test(norm)) {
    return {
      action: 'resume',
      category: 'system',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: 'Resume Match',
    };
  }
  if (/\b(mute|unmute|toggle\s+mute|silence\s+audio)\b/.test(norm)) {
    return {
      action: 'toggleMute',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: 'Toggle Audio Mute',
    };
  }
  if (/\b(next\s+track|skip\s+track|next\s+song)\b/.test(norm)) {
    return {
      action: 'nextTrack',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: 'Next Music Track',
    };
  }
  if (/\b(toggle\s+music|music\s+off|music\s+on)\b/.test(norm)) {
    return {
      action: 'toggleMusic',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: 'Toggle Music',
    };
  }

  return null;
}

function getSpeechRecognitionCtor(
  scope: { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | null | undefined = globalThis as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  }
): SpeechRecognitionCtorLike | null {
  if (!scope) return null;
  return (scope.SpeechRecognition || scope.webkitSpeechRecognition || null) as SpeechRecognitionCtorLike | null;
}

export class VoiceCommander {
  enabled: boolean;
  lang: string;
  preferLocal: boolean;
  phrases: readonly SpeechBiasingPhrase[];
  audio: VoiceCommanderAudioLike | null;
  onPushToTalk: ((active: boolean) => void) | null;
  onCommand: ((cmd: VoiceCommandResult, meta: { transcript: string; confidence: number }) => boolean | void) | null;
  onUnrecognized: ((transcript: string) => void) | null;
  onInterim: ((transcript: string) => void) | null;
  onStatusChange: ((state: VoiceCommanderState) => void) | null;
  onError: ((errInfo: { code: string; message: string }) => void) | null;
  _SpeechRecognitionCtor: SpeechRecognitionCtorLike | null;
  _recognition: SpeechRecognitionInstanceLike | null;
  _listening: boolean;
  _pttPressed: boolean;
  _inputDucked: boolean;
  _localActive: boolean;
  _availability: string;
  _status: string;
  _lastTranscript: string;
  _lastError: { code: string; message: string } | null;
  _destroyed: boolean;

  constructor(options: VoiceCommanderOptions = {}) {
    this.enabled = Boolean(options.enabled ?? false);
    this.lang = typeof options.lang === 'string' && options.lang ? options.lang : 'en-US';
    this.preferLocal = options.processLocally !== false;
    this.phrases = Array.isArray(options.phrases) ? options.phrases : SPEECH_BIASING_PHRASES;
    this.audio = options.audio || null;
    this.onPushToTalk = typeof options.onPushToTalk === 'function' ? options.onPushToTalk : null;

    this.onCommand = typeof options.onCommand === 'function' ? options.onCommand : null;
    this.onUnrecognized = typeof options.onUnrecognized === 'function' ? options.onUnrecognized : null;
    this.onInterim = typeof options.onInterim === 'function' ? options.onInterim : null;
    this.onStatusChange = typeof options.onStatusChange === 'function' ? options.onStatusChange : null;
    this.onError = typeof options.onError === 'function' ? options.onError : null;

    this._SpeechRecognitionCtor = options.SpeechRecognitionCtor || null;
    this._recognition = null;
    this._listening = false;
    this._pttPressed = false;
    this._inputDucked = false;
    this._localActive = false;
    this._availability = 'unknown'; // 'unknown' | 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'legacy'
    this._status = this.isSupported() ? 'idle' : 'unsupported';
    this._lastTranscript = '';
    this._lastError = null;
    this._destroyed = false;
  }

  static isSupported(
    scope: { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | null | undefined = globalThis as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    }
  ): boolean {
    return Boolean(getSpeechRecognitionCtor(scope));
  }

  static supportsLocalProcessing(
    scope: { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | null | undefined = globalThis as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    }
  ): boolean {
    const Ctor = getSpeechRecognitionCtor(scope);
    return Boolean(Ctor && (typeof Ctor.available === 'function' || 'processLocally' in (Ctor.prototype || {})));
  }

  _getCtor(): SpeechRecognitionCtorLike | null {
    return this._SpeechRecognitionCtor || getSpeechRecognitionCtor(globalThis);
  }

  isSupported(): boolean {
    return Boolean(this._getCtor());
  }

  async checkAvailability(lang = this.lang): Promise<{
    supported: boolean;
    localAvailable: boolean;
    status: string;
    error: string | null;
  }> {
    const Ctor = this._getCtor();
    if (!Ctor) {
      this._availability = 'unavailable';
      this._status = 'unsupported';
      this._emitStatus();
      return { supported: false, localAvailable: false, status: 'unavailable', error: null };
    }

    if (typeof Ctor.available !== 'function') {
      this._availability = 'legacy';
      this._emitStatus();
      return { supported: true, localAvailable: false, status: 'legacy', error: null };
    }

    try {
      const status = await Ctor.available({ processLocally: this.preferLocal, langs: [lang] });
      this._availability = typeof status === 'string' ? status : 'unavailable';
      this._emitStatus();
      return {
        supported: true,
        localAvailable: this._availability === 'available',
        status: this._availability,
        error: null,
      };
    } catch (err) {
      const info = getErrNameAndMsg(err);
      this._availability = 'unavailable';
      this._lastError = { code: info.name || 'availability-error', message: info.message };
      this._emitStatus();
      return { supported: true, localAvailable: false, status: 'unavailable', error: this._lastError.message };
    }
  }

  async installLanguagePack(lang = this.lang): Promise<{ ok: boolean; status: string; error: string | null }> {
    const Ctor = this._getCtor();
    if (!Ctor || typeof Ctor.install !== 'function') {
      return { ok: false, status: 'unsupported', error: 'Voice pack install is not available in this browser' };
    }

    try {
      this._availability = 'downloading';
      this._emitStatus();
      const installed = await Ctor.install({ langs: [lang], processLocally: true });
      const ok = Boolean(installed);
      this._availability = ok ? 'available' : 'unavailable';
      this._emitStatus();
      return { ok, status: this._availability, error: null };
    } catch (err) {
      const info = getErrNameAndMsg(err);
      this._lastError = { code: info.name || 'install-error', message: info.message };
      this._availability = 'downloadable';
      this._emitStatus();
      return { ok: false, status: this._availability, error: this._lastError.message };
    }
  }

  setEnabled(enabled: boolean): boolean {
    this.enabled = Boolean(enabled);
    if (!this.enabled && this._listening) {
      this.stop();
    } else {
      this._emitStatus();
    }
    return this.enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isListening(): boolean {
    return this._listening;
  }

  setAudioEngine(audio: VoiceCommanderAudioLike | null): void {
    this.audio = audio || null;
  }

  private _syncInputDucking(active: boolean): void {
    const next = Boolean(active);
    if (next === this._inputDucked) return;
    this._inputDucked = next;
    this.audio?.setInputDucking?.(next);
    this.onPushToTalk?.(next);
  }

  setPushToTalk(pressed: boolean): boolean {
    const next = Boolean(pressed);
    if (next === this._pttPressed) return this._listening;
    this._pttPressed = next;
    if (next) {
      if (this.enabled) {
        const started = this.start();
        this._syncInputDucking(started);
      } else {
        this._emitStatus();
      }
    } else {
      this._syncInputDucking(false);
      if (this._listening) {
        this.stop();
      } else {
        this._emitStatus();
      }
    }
    return this._listening;
  }

  toggle(): boolean {
    if (this._listening) {
      this.stop();
      return false;
    }
    return this.start();
  }

  start(): boolean {
    if (this._destroyed) return false;
    if (!this.enabled) {
      this._status = 'disabled';
      this._emitStatus();
      return false;
    }
    const Ctor = this._getCtor();
    if (!Ctor) {
      this._status = 'unsupported';
      this._emitStatus();
      return false;
    }
    if (this._listening) return true;

    const rec = this._ensureRecognition(Ctor);
    if (!rec) return false;

    this._lastError = null;
    try {
      rec.start();
      this._listening = true;
      this._status = 'listening';
      this._emitStatus();
      return true;
    } catch (err) {
      // InvalidStateError if already started or blocked
      const info = getErrNameAndMsg(err);
      this._listening = false;
      this._status = 'error';
      this._lastError = { code: info.name || 'start-failed', message: info.message };
      this.onError?.(this._lastError);
      this._emitStatus();
      return false;
    }
  }

  stop(): boolean {
    this._pttPressed = false;
    this._syncInputDucking(false);
    if (!this._recognition) {
      this._listening = false;
      this._status = this.isSupported() ? 'idle' : 'unsupported';
      this._emitStatus();
      return false;
    }
    try {
      this._recognition.stop();
    } catch {
      // Ignore InvalidStateError when already stopped
    }
    this._listening = false;
    if (this._status === 'listening') {
      this._status = 'idle';
    }
    this._emitStatus();
    return true;
  }

  _ensureRecognition(Ctor: SpeechRecognitionCtorLike): SpeechRecognitionInstanceLike | null {
    if (this._recognition) return this._recognition;
    try {
      const rec = new Ctor();
      rec.lang = this.lang;
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      if (this.preferLocal && 'processLocally' in rec) {
        try {
          rec.processLocally = true;
          this._localActive = Boolean(rec.processLocally);
        } catch {
          this._localActive = false;
        }
      } else {
        this._localActive = false;
      }

      // Apply SpeechRecognitionPhrase command biasing when supported
      const PhraseCtor = (
        globalThis as {
          SpeechRecognitionPhrase?: new (phrase: string, boost?: number) => { phrase: string; boost?: number };
        }
      ).SpeechRecognitionPhrase;
      if (typeof PhraseCtor === 'function' && this.phrases.length > 0) {
        try {
          rec.phrases = this.phrases.map((item) => new PhraseCtor(item.phrase, item.boost ?? 3.0));
        } catch {
          // Ignore browsers that reject phrases assignment
        }
      }

      rec.onstart = () => {
        if (this._destroyed) return;
        this._listening = true;
        this._status = 'listening';
        this._emitStatus();
      };

      rec.onend = () => {
        if (this._destroyed) return;
        this._listening = false;
        this._syncInputDucking(false);
        if (this._status === 'listening') {
          this._status = 'idle';
        }
        this._emitStatus();
      };

      rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
        if (this._destroyed) return;
        const code = ev?.error || 'unknown';
        const message = ev?.message || code;
        this._listening = false;
        this._syncInputDucking(false);
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          this._status = 'permission-denied';
        } else if (code === 'language-not-supported') {
          this._status = 'unavailable';
          this._availability = 'downloadable';
        } else if (code === 'no-speech' || code === 'aborted') {
          this._status = 'idle';
        } else {
          this._status = 'error';
        }
        this._lastError = { code, message };
        if (code !== 'no-speech' && code !== 'aborted') {
          this.onError?.(this._lastError);
        }
        this._emitStatus();
      };

      rec.onresult = (ev: SpeechRecognitionResultEventLike) => {
        if (this._destroyed || !ev?.results) return;
        let interimText = '';
        for (let i = ev.resultIndex || 0; i < ev.results.length; i++) {
          const result = ev.results[i];
          if (!result || result.length === 0) continue;

          if (!result.isFinal) {
            interimText += (interimText ? ' ' : '') + String(result[0]?.transcript || '').trim();
            continue;
          }

          // Check alternatives in confidence/index order for first valid command parse
          let matched: VoiceCommandResult | null = null;
          let matchedTranscript = '';
          let matchedConfidence = 0;

          for (let altIdx = 0; altIdx < result.length; altIdx++) {
            const alt = result[altIdx];
            const transcript = String(alt?.transcript || '').trim();
            if (!transcript) continue;
            if (altIdx === 0) {
              this._lastTranscript = transcript;
            }
            const parsed = parseVoiceCommand(transcript);
            if (parsed) {
              matched = parsed;
              matchedTranscript = transcript;
              matchedConfidence =
                typeof alt?.confidence === 'number' && Number.isFinite(alt.confidence)
                  ? alt.confidence
                  : parsed.confidence;
              break;
            }
          }

          if (matched) {
            this._lastTranscript = matchedTranscript;
            this.onCommand?.(matched, {
              transcript: matchedTranscript,
              confidence: matchedConfidence,
            });
          } else {
            const rawTranscript = String(result[0]?.transcript || '').trim();
            if (rawTranscript) {
              this._lastTranscript = rawTranscript;
              this.onUnrecognized?.(rawTranscript);
            }
          }
        }

        if (interimText) {
          this.onInterim?.(interimText);
        }
        this._emitStatus();
      };

      this._recognition = rec;
      return rec;
    } catch (err) {
      const info = getErrNameAndMsg(err);
      this._status = 'error';
      this._lastError = { code: info.name || 'init-error', message: info.message };
      this.onError?.(this._lastError);
      this._emitStatus();
      return null;
    }
  }

  _emitStatus(): void {
    this.onStatusChange?.(this.getState());
  }

  getState(): VoiceCommanderState {
    return {
      supported: this.isSupported(),
      localSupported: VoiceCommander.supportsLocalProcessing(),
      localActive: this._localActive,
      enabled: this.enabled,
      listening: this._listening,
      pttPressed: this._pttPressed,
      status: this._status,
      availability: this._availability,
      lang: this.lang,
      lastTranscript: this._lastTranscript,
      lastError: this._lastError,
    };
  }

  destroy(): void {
    this._destroyed = true;
    this.stop();
    if (this._recognition) {
      this._recognition.onstart = null;
      this._recognition.onend = null;
      this._recognition.onerror = null;
      this._recognition.onresult = null;
      this._recognition = null;
    }
  }
}
