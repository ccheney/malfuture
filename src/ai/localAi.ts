/**
 * Built-in On-Device AI Manager (`src/ai/localAi.js`).
 *
 * Wraps Chrome's Built-in On-Device AI APIs (`LanguageModel`, `LanguageDetector`, `Translator`)
 * with zero external API keys, zero runtime dependencies, strict user-gesture-only model downloads,
 * rich offline/deterministic fallbacks, per-event faction banter cooldowns, plain-text-only
 * sanitization, and full session lifecycle cleanup.
 */

import type { FactionId } from '../game/types.js';
import { BUILDINGS, POWERS, getDefName, getFactionCallsign } from '../game/config.js';
import { formatCredits, getContentLocale, isCjkLocale, t } from '../i18n/format.js';

export const SUPPORTED_AI_FACTIONS: readonly FactionId[] = Object.freeze([
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
] as const);

export type AiAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
export type SamplingMode = 'creative' | 'predictable';
export type MapSignTone = 'corporate' | 'industrial' | 'frontier' | 'bio' | 'military' | 'blackout';

export const AI_COPY_SLOT_LIMITS = Object.freeze({
  banterText: 160,
  tickerHeadline: 76,
  adSlogan: 44,
  shopName: 26,
  siteLore: 140,
  debriefHeadline: 90,
  debriefTurningPoint: 220,
  debriefStrength: 130,
  debriefImprovement: 130,
  debriefSignoff: 90,
} as const);

/**
 * Lengths the debrief prompt asks for, well under the schema caps above, so the model finishes its
 * sentences before the cap can stop it.
 */
const DEBRIEF_PROMPT_BUDGETS = Object.freeze({
  headline: 64,
  turningPoint: 170,
  listItem: 100,
  signoff: 64,
} as const);

export interface FactionAiPersona {
  name: string;
  callsign: string;
  primer: string;
  signoff: string;
}

export interface BanterContext {
  target?: string;
  targetFaction?: string;
  amount?: number | string;
  stance?: string;
  eventName?: string;
  disasterType?: string;
  mapName?: string;
  placeNames?: ReadonlyArray<string>;
  landmarkNames?: ReadonlyArray<string>;
  [key: string]: unknown;
}

export interface PlaceKillCount {
  placeName: string;
  /** Enemy units and buildings lost in view near this place (the sim records no killer, so not kills). */
  kills: number;
  /** The local team's own units and buildings lost near this place. */
  losses?: number;
}

export interface MatchStatsSummary {
  duration?: number;
  durationSec?: number;
  creditsHarvested?: number;
  unitsTrained?: number;
  enemiesDestroyed?: number;
  buildingsBuilt?: number;
  unitsLost?: number;
  [key: string]: unknown;
}

export interface MatchTeamSummary {
  id?: number;
  faction?: string;
  allianceTeam?: number;
  isHuman?: boolean;
  defeated?: boolean;
  kills?: number;
  unitsBuilt?: number;
  [key: string]: unknown;
}

export interface MatchSummaryInput {
  victory?: boolean;
  faction?: string;
  localTeam?: number;
  mapName?: string;
  placeNames?: ReadonlyArray<string>;
  placeKillCounts?: ReadonlyArray<PlaceKillCount>;
  stats?: MatchStatsSummary;
  duration?: number;
  durationSec?: number;
  reason?: string;
  victoryReason?: string;
  creditsHarvested?: number;
  unitsTrained?: number;
  enemiesDestroyed?: number;
  buildingsBuilt?: number;
  unitsLost?: number;
  teams?: MatchTeamSummary[];
  [key: string]: unknown;
}

export interface OrbitalDebrief {
  headline: string;
  tacticalGrade: string;
  turningPoint: string;
  strengths: string[];
  improvements: string[];
  commanderSignoff: string;
  source: 'ai' | 'fallback';
}

export interface LocalAiStatus {
  supported: boolean;
  availability: AiAvailability;
  enabled: boolean;
  downloading: boolean;
  downloadProgress: number;
  hasSession: boolean;
  detectorSupported: boolean;
  translatorSupported: boolean;
  stalled?: boolean;
  statusLabel: string;
}

export interface DownloadProgressEventLike {
  loaded?: number;
  total?: number;
}

export interface DownloadModelResult {
  ok: boolean;
  availability: AiAvailability;
  progress: number;
  stalled?: boolean;
  error?: string;
}

export interface BanterResult {
  text: string | null;
  faction: FactionId;
  event: string;
  source: 'ai' | 'fallback' | 'cooldown';
  suppressed: boolean;
}

export interface TranslationResult {
  translated: string | null;
  sourceLang: string | null;
  targetLang?: string;
  original: string;
}

export interface LocalLanguageModelSession {
  prompt: (input: string, options?: Record<string, unknown>) => Promise<string>;
  destroy?: () => void;
  clone?: (options?: Record<string, unknown>) => Promise<LocalLanguageModelSession>;
}

export interface LocalLanguageModelApi {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<LocalLanguageModelSession>;
  params?: () => Promise<Record<string, unknown>>;
}

export interface LocalLanguageDetectorInstance {
  detect: (
    text: string,
    options?: Record<string, unknown>
  ) => Promise<Array<{ detectedLanguage: string; confidence: number }>>;
  destroy?: () => void;
}

export interface LocalLanguageDetectorApi {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<LocalLanguageDetectorInstance>;
}

export interface LocalTranslatorInstance {
  translate: (text: string, options?: Record<string, unknown>) => Promise<string>;
  destroy?: () => void;
}

export interface LocalTranslatorApi {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<LocalTranslatorInstance>;
}

export interface LocalAiManagerOptions {
  enabled?: boolean;
  banterCooldownMs?: number;
  promptTimeoutMs?: number;
  debriefTimeoutMs?: number;
  translateTimeoutMs?: number;
  now?: () => number;
  LanguageModel?: LocalLanguageModelApi | null;
  LanguageDetector?: LocalLanguageDetectorApi | null;
  Translator?: LocalTranslatorApi | null;
}

const DEFAULT_BANTER_COOLDOWN_MS = 35_000;
const DEFAULT_PROMPT_TIMEOUT_MS = 8_000;
const DEFAULT_DEBRIEF_TIMEOUT_MS = 12_000;
const DEFAULT_TRANSLATE_TIMEOUT_MS = 6_000;
const DEFAULT_DOWNLOAD_STALL_TIMEOUT_MS = 12_000;
const MAX_INFLIGHT_BANTER = 2;

function buildModelIoOptions(lang: string): {
  expectedInputs: Array<{ type: 'text'; languages: string[] }>;
  expectedOutputs: Array<{ type: 'text'; languages: string[] }>;
} {
  return {
    expectedInputs: [{ type: 'text', languages: [lang] }],
    expectedOutputs: [{ type: 'text', languages: [lang] }],
  };
}

function getPromptApiLanguage(): string {
  return baseLangCode(getContentLocale());
}

const VALID_GRADES = new Set(['S', 'A', 'B', 'C', 'D']);

interface StaticPersonaDefaults {
  readonly name: string;
  readonly primer: string;
  readonly signoff: string;
}

const DEFAULT_FACTION_PERSONAS: Readonly<Record<FactionId, StaticPersonaDefaults>> = Object.freeze({
  ironbloom: {
    name: 'Ironbloom Syndicate',
    primer:
      'You are the Forge-Marshal of Ironbloom Syndicate: blue-collar armored unionists forged in blast furnaces. Speak with gritty industrial solidarity, steel resolve, and blunt tactical confidence.',
    signoff: 'Steel holds. The Union endures.',
  },
  glassbone: {
    name: 'Glassbone Collective',
    primer:
      'You are the Prism Tactician of Glassbone Collective: hyper-mobile desert glass-runners and laser theorists. Speak with clinical geometric precision, cold velocity, and refractive elegance.',
    signoff: 'Trajectory locked. Refraction complete.',
  },
  chitin: {
    name: 'Chitin Covenant',
    primer:
      'You are the Swarm Oracle of Chitin Covenant: bio-synthetic Vitrix symbionts speaking as a collective hive. Use organic, crystalline, predatory metaphors with eerie serenity.',
    signoff: 'The carapace remembers. The crystal feeds.',
  },
  aurelia: {
    name: 'Aurelia Directorate',
    primer:
      'You are the Orbital Director of Aurelia Directorate: aristocratic corporate oligarchs commanding hover-fleets from LEO. Speak with polished executive hauteur and cold financial lethality.',
    signoff: 'Quarterly supremacy confirmed. Disconnecting.',
  },
  rustborn: {
    name: 'Rustborn Nomads',
    primer:
      'You are Scrapjack of the Rustborn Nomads: defiant wasteland scavengers and convoy raiders. Speak with wry, irreverent street grit and fierce independence.',
    signoff: 'Keep the rigs rolling and the scrap hot.',
  },
});

function createLocalizedPersona(faction: FactionId): FactionAiPersona {
  const def = DEFAULT_FACTION_PERSONAS[faction];
  return Object.freeze({
    get name(): string {
      return t(`ai.persona.${faction}.name`, undefined, def.name);
    },
    get callsign(): string {
      return getFactionCallsign(faction);
    },
    get primer(): string {
      return t(`ai.persona.${faction}.primer`, undefined, def.primer);
    },
    get signoff(): string {
      return t(`ai.persona.${faction}.signoff`, undefined, def.signoff);
    },
  });
}

export const FACTION_AI_PERSONAS: Readonly<Record<FactionId, FactionAiPersona>> = Object.freeze({
  ironbloom: createLocalizedPersona('ironbloom'),
  glassbone: createLocalizedPersona('glassbone'),
  chitin: createLocalizedPersona('chitin'),
  aurelia: createLocalizedPersona('aurelia'),
  rustborn: createLocalizedPersona('rustborn'),
});

const STATIC_BANTER_BANK: Readonly<Record<FactionId, Record<string, readonly string[]>>> = Object.freeze({
  ironbloom: {
    postBounty: [
      'Union put {amount} VTX on {target}. Bring back their scrap, comrades.',
      'Bounty posted on {target}. Heavy armor gets first claim on the payout.',
    ],
    setDiplomacy: [
      'Forge Council confirms new diplomatic stance with {target}: {stance}. Watch your flanks.',
      'Stance toward {target} shifted to {stance}. Keep the blast shields hot.',
    ],
    relic: [
      'Singularity Core secured in the vault. Forge output climbing.',
      'Core telemetry locked! Escort that carrier back to the foundry.',
    ],
    superweapon: [
      'Orbital Slag-Hammer inbound! Clear the blast zone and brace.',
      'Orbital slag incoming—watch the ground turn to glass.',
    ],
    disaster: [
      'Seismic sensors redlining—{eventName} hitting the sector. Anchor the line!',
      'Weather hazard {eventName} active. Union steel does not buckle.',
    ],
    yard_breach: [
      'Union Foundry-Yard taking heavy fire! Rally all squads to HQ!',
      'Structural integrity dropping on the Foundry-Yard—drop everything and defend!',
    ],
    match_start: [
      'Furnaces lit, shifts clocked in. Let us carve out this sector.',
      'Furnace Haulers rolling. Keep the power grid green and the Anvil HK-Tanks heavy.',
    ],
    generic: [
      'Hold the perimeter and keep the Smelter Refineries spinning.',
      'Ironbloom line holding steady—push on my mark.',
    ],
  },
  glassbone: {
    postBounty: [
      'Target {target} marked with a {amount} VTX refraction bounty. Intercept vector open.',
      'Bounty contract {amount} VTX active on {target}. Precision strikes advised.',
    ],
    setDiplomacy: [
      'Diplomatic matrix updated for {target}: {stance}. Adjusting prism corridors.',
      'Protocol shift with {target} -> {stance}. Recalculating threat angles.',
    ],
    relic: [
      'Singularity Core resonance captured. Beam harmonics intensifying.',
      'Core trajectory plotted. Do not let hostiles intercept the carrier.',
    ],
    superweapon: [
      'Solar Refraction Beam authorized. Target sector vaporizing.',
      'Prism array aligned—zero margin for target survival.',
    ],
    disaster: [
      'Atmospheric anomaly {eventName} detected. Recalibrating sensor optics.',
      'Hazard alert: {eventName}. Maintain mobile dispersion.',
    ],
    yard_breach: [
      'Stealth Arcology envelope compromised! Reroute interceptors immediately!',
      'Arcology hull fracturing—converge all prism units on home coordinates.',
    ],
    match_start: [
      'Optics calibrated. Outpace their economy before they settle.',
      'Velocity equals survival. Sweep the outer fields first.',
    ],
    generic: ['Angles verified. Keep pressure on exposed flanks.', 'Grid nominal. Maintain kinetic tempo.'],
  },
  chitin: {
    postBounty: [
      'We scent {target}. {amount} VTX offered to whoever cracks their shell.',
      'The hive marks {target} for harvest—{amount} VTX bounty.',
    ],
    setDiplomacy: [
      'The Covenant shifts toward {target}: {stance}. Pheromone trails updated.',
      'Pact status with {target} is now {stance}. The swarm listens.',
    ],
    relic: [
      'The Core sings inside our carapace. Evolution accelerates.',
      'A Singularity Core awakens—bring its light into the brood nest.',
    ],
    superweapon: [
      'The sky splits with living Vitrix fire. Feed on the ashes.',
      'Catalyst bloom descending—new crystal veins will sprout from the crater.',
    ],
    disaster: [
      'The earth convulses: {eventName}. The swarm adapts and endures.',
      '{eventName} sweeps the hive. Burrow deep or strike through the storm.',
    ],
    yard_breach: [
      'Brood Nexus under siege! All drones, swarm the intruders!',
      'Our heart-hive bleeds! Tear them from the gates!',
    ],
    match_start: [
      'Spores awaken. Expand across every crystal vein.',
      'Hunger stirs beneath the concrete. Let the swarm multiply.',
    ],
    generic: [
      'The crystal roots grow deeper. Strike where their shell is thin.',
      'Many claws, one pulse. Keep advancing.',
    ],
  },
  aurelia: {
    postBounty: [
      'Directorate Compliance has issued a {amount} VTX liquidation bonus on {target}.',
      'Market notice: {amount} VTX bounty assigned to {target} assets.',
    ],
    setDiplomacy: [
      'Executive memo: bilateral status with {target} revised to {stance}.',
      'Treaty ledger updated for {target} ({stance}). Proceed accordingly.',
    ],
    relic: [
      'Singularity asset acquired. Directorate valuation just spiked.',
      'Core telemetry routed to LEO. Guard our proprietary asset.',
    ],
    superweapon: [
      'Orbital Lance Liquidation authorized. Consider that district written off.',
      'Directorate Lance deployed—clean, surgical, profitable.',
    ],
    disaster: [
      'Force majeure event: {eventName}. Protect high-value infrastructure.',
      'Orbital weather desk flags {eventName}. Adjust flight corridors.',
    ],
    yard_breach: [
      'Directorate Citadel under attack! Deploy Aegis reserves immediately!',
      'Executive HQ taking fire—all security wings respond!',
    ],
    match_start: [
      'Orbital uplink green. Establish market dominance early.',
      'Skimmers fueled, reactors online. Out-produce the competition.',
    ],
    generic: ['Efficiency separates sovereigns from spectators.', 'Maintain grid surplus and orbital oversight.'],
  },
  rustborn: {
    postBounty: [
      'Slapped a {amount} VTX price tag on {target}. First rig to wreck them keeps the teeth!',
      'Hey scavengers—{amount} VTX bounty on {target}. Happy hunting!',
    ],
    setDiplomacy: [
      'Radioed {target}: we are calling it {stance} for now. Keep one hand on the trigger.',
      'New deal with {target}: {stance}. Do not blink.',
    ],
    relic: [
      'Shiny Core in the trunk! Floor it before the suits catch up!',
      'We bagged a Singularity Core—wire that thing straight into the rig!',
    ],
    superweapon: [
      'Hellfire Sky-Hammer away! Better not be standing under it!',
      'Dropping sky-fire—that is gonna leave a wicked scrap pile!',
    ],
    disaster: [
      'Heads up, {eventName} rolling in! Tie down the spare parts!',
      'Sector is going sideways with {eventName}. Ride the chaos!',
    ],
    yard_breach: [
      'They are chewing on our Convoy Rig-Citadel! Turn every gun back home!',
      'Rig-Hub is smoking! Get the rigs back here right now!',
    ],
    match_start: [
      'Engines coughing, scrap waiting. Let us strip this city bare.',
      'Roll out the Junk-Picker Rigs—every wreck is free armor.',
    ],
    generic: ['If it moves, shoot it. If it smokes, salvage it.', 'Keep the convoys moving and the turrets loaded.'],
  },
});

export const BANTER_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['text'],
  properties: {
    text: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.banterText },
  },
});

export const TICKER_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['headline'],
  properties: {
    headline: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.tickerHeadline },
  },
});

export const DEBRIEF_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'tacticalGrade', 'turningPoint', 'strengths', 'improvements'],
  properties: {
    headline: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.debriefHeadline },
    tacticalGrade: { type: 'string', enum: ['S', 'A', 'B', 'C', 'D'] },
    turningPoint: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.debriefTurningPoint },
    strengths: {
      type: 'array',
      items: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.debriefStrength },
      minItems: 1,
      maxItems: 4,
    },
    improvements: {
      type: 'array',
      items: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.debriefImprovement },
      minItems: 1,
      maxItems: 4,
    },
    commanderSignoff: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.debriefSignoff },
  },
});

export const SIGNAGE_BATCH_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['tickerLines', 'adSlogans', 'shopNames', 'siteLore'],
  properties: {
    tickerLines: {
      type: 'array',
      minItems: 2,
      maxItems: 4,
      items: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.tickerHeadline },
    },
    adSlogans: {
      type: 'array',
      minItems: 2,
      maxItems: 4,
      items: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.adSlogan },
    },
    shopNames: {
      type: 'array',
      minItems: 2,
      maxItems: 4,
      items: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.shopName },
    },
    siteLore: {
      type: 'array',
      minItems: 0,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['siteName', 'lore'],
        properties: {
          siteName: { type: 'string', maxLength: 48 },
          lore: { type: 'string', maxLength: AI_COPY_SLOT_LIMITS.siteLore },
        },
      },
    },
  },
});

/**
 * Strip HTML tags/angle brackets and control chars so AI text is safe for `textContent`.
 */
export function sanitizePlainText(raw: unknown, maxLen = 360): string {
  if (raw == null) return '';
  let text = String(raw);
  // Strip any HTML-like tags and stray angle brackets
  text = text.replace(/<[^>]*>/g, ' ').replace(/[<>]/g, '');
  // Normalize control chars and whitespace
  text = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (maxLen > 0 && text.length > maxLen) {
    text = `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return text;
}

/** Text this close to its schema `maxLength` was most likely stopped by the cap, not by the model. */
const GENERATED_CUT_MARGIN = 3;
/** A kept sentence must be at least this long; a shorter head is no answer. */
const MIN_KEPT_SENTENCE = 22;
const MIN_KEPT_SENTENCE_CJK = 8;
const SENTENCE_END_RE = /[.!?…。！？]+["'”’」』)\]]*$/;
const SENTENCE_BREAK_RE = /(?:[.!?…]+["'”’)\]]*(?=\s)|[。！？]+["'”’」』)\]]*)/g;
const DANGLING_END_RE = /[-–—,;:、，；：&/]$/;

/**
 * The schema's `maxLength` makes the model stop mid-word when it writes past the cap ("leading to
 * strategic dis-"). Text that ends that way is trimmed back to its last full sentence, or comes back
 * as '' when no sentence is left, so the caller shows deterministic copy instead of a broken line.
 * Short text that is not near the cap is kept as written, so terse items without a full stop pass.
 */
export function finishGeneratedSentence(raw: unknown, maxLen: number): string {
  const text = sanitizePlainText(raw, 0);
  if (!text) return '';
  const nearCap = text.length >= maxLen - GENERATED_CUT_MARGIN;
  if (!nearCap && !DANGLING_END_RE.test(text)) return text;
  if (text.length <= maxLen && SENTENCE_END_RE.test(text)) return text;
  const head = `${text.slice(0, maxLen)} `;
  let cut = -1;
  for (const m of head.matchAll(SENTENCE_BREAK_RE)) cut = (m.index ?? 0) + m[0].length;
  const minKept = isCjkLocale() ? MIN_KEPT_SENTENCE_CJK : MIN_KEPT_SENTENCE;
  return cut >= minKept ? head.slice(0, cut) : '';
}

/**
 * A headline or sign-off has no full stop to repair to: one that reaches its cap or ends on a
 * dangling joiner was cut, and comes back as '' so the caller uses its deterministic line.
 */
export function finishGeneratedLabel(raw: unknown, maxLen: number): string {
  const text = sanitizePlainText(raw, 0);
  if (!text || text.length >= maxLen - GENERATED_CUT_MARGIN || DANGLING_END_RE.test(text)) return '';
  return text;
}

/** The first sentence that fits `maxLen`, so deterministic copy drops clauses instead of being cut. */
function firstFitting(candidates: string[], maxLen: number): string {
  for (const c of candidates) {
    const text = sanitizePlainText(c, 0);
    if (text.length <= maxLen) return text;
  }
  return sanitizePlainText(candidates[candidates.length - 1], maxLen);
}

function normalizeFactionId(faction: unknown): FactionId {
  const f = String(faction || '')
    .trim()
    .toLowerCase();
  return (SUPPORTED_AI_FACTIONS as readonly string[]).includes(f) ? (f as FactionId) : 'ironbloom';
}

function normalizeEventKey(event: unknown): string {
  const raw = String(event || 'generic')
    .trim()
    .toLowerCase();
  if (!raw) return 'generic';
  if (raw.includes('bounty')) return 'postBounty';
  if (raw.includes('diplomacy')) return 'setDiplomacy';
  if (raw.includes('relic')) return 'relic';
  if (raw.includes('superweapon') || raw.includes('catalyst')) return 'superweapon';
  if (raw.includes('disaster') || raw.includes('storm') || raw.includes('quake') || raw.includes('surge')) {
    return 'disaster';
  }
  if (raw.includes('yard') || raw.includes('breach')) return 'yard_breach';
  if (raw.includes('start')) return 'match_start';
  return raw;
}

function formatStaticBanter(
  factionId: FactionId,
  eventKey: string,
  lineIdx: number,
  fallbackTpl: string,
  context: BanterContext = {}
): string {
  const defaultTarget = t('ai.banter.defaultTarget', undefined, 'Hostile Force');
  const defaultStance = t('ai.banter.defaultStance', undefined, 'hostile');
  const defaultEvent = t('ai.banter.defaultEvent', undefined, 'Hazard Surge');
  return t(
    `ai.banter.${factionId}.${eventKey}.${lineIdx}`,
    {
      target: sanitizePlainText(context.target || context.targetFaction || defaultTarget, 40),
      amount: sanitizePlainText(String(context.amount ?? 300), 16),
      stance: sanitizePlainText(String(context.stance || defaultStance).toUpperCase(), 24),
      eventName: sanitizePlainText(context.eventName || context.disasterType || defaultEvent, 40),
    },
    fallbackTpl
  );
}

function normalizeLangTag(raw: unknown): string {
  const s = String(raw || '')
    .trim()
    .replace(/_/g, '-');
  return s || 'en';
}

function baseLangCode(tag: unknown): string {
  return normalizeLangTag(tag).toLowerCase().split('-')[0];
}

function clampProgress(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function summarizeOpponents(matchSummary: MatchSummaryInput): string {
  const teams = Array.isArray(matchSummary.teams) ? matchSummary.teams : [];
  if (teams.length === 0) return '';
  const localFaction = matchSummary.faction ? normalizeFactionId(matchSummary.faction) : null;
  const localTeamObj =
    (typeof matchSummary.localTeam === 'number'
      ? teams.find((t) => t && t.id === matchSummary.localTeam)
      : undefined) ||
    teams.find((t) => t && t.isHuman) ||
    (localFaction ? teams.find((t) => t && normalizeFactionId(t.faction) === localFaction) : undefined);
  const localId = localTeamObj?.id;
  const localAlliance = localTeamObj?.allianceTeam;

  const opponents = teams.filter((t) => {
    if (!t) return false;
    if (localId !== undefined && t.id === localId) return false;
    if (localAlliance !== undefined && t.allianceTeam !== undefined && t.allianceTeam === localAlliance) return false;
    if (localId === undefined && localFaction && normalizeFactionId(t.faction) === localFaction) return false;
    return true;
  });

  if (opponents.length === 0) return '';
  const defaultOpp = t('ai.debrief.opponentDefault', undefined, 'Opponent');
  const defeatedLbl = t('ai.debrief.statusDefeated', undefined, 'defeated');
  const activeLbl = t('ai.debrief.statusActive', undefined, 'active');
  return opponents
    .slice(0, 5)
    .map((tObj) => {
      const facKey = normalizeFactionId(tObj.faction);
      const facName = FACTION_AI_PERSONAS[facKey]?.name || sanitizePlainText(tObj.faction || defaultOpp, 24);
      const status = tObj.defeated ? defeatedLbl : activeLbl;
      const kills =
        typeof tObj.kills === 'number' && tObj.kills > 0
          ? t('ai.debrief.opponentKills', { kills: tObj.kills }, ', {kills} kills')
          : '';
      return t('ai.debrief.opponentEntry', { name: facName, status, kills }, '{name} ({status}{kills})');
    })
    .join('; ');
}

/**
 * Deterministic Orbital Tactical Debrief fallback (never blocks `#endgame-dialog`).
 */
export function buildDeterministicOrbitalDebrief(matchSummary: MatchSummaryInput = {}): OrbitalDebrief {
  const victory = Boolean(matchSummary.victory);
  const faction = normalizeFactionId(matchSummary.faction);
  const persona = FACTION_AI_PERSONAS[faction] || FACTION_AI_PERSONAS.ironbloom;
  const stats = matchSummary.stats && typeof matchSummary.stats === 'object' ? matchSummary.stats : matchSummary;

  const duration = Math.max(
    0,
    Number(matchSummary.durationSec ?? matchSummary.duration ?? stats.durationSec ?? stats.duration ?? 0)
  );
  const creditsHarvested = Math.max(0, Number(stats.creditsHarvested ?? 0));
  const unitsTrained = Math.max(0, Number(stats.unitsTrained ?? 0));
  const enemiesDestroyed = Math.max(0, Number(stats.enemiesDestroyed ?? 0));
  const buildingsBuilt = Math.max(0, Number(stats.buildingsBuilt ?? 0));
  const unitsLost = Math.max(0, Number(stats.unitsLost ?? 0));

  const kdRatio = unitsLost > 0 ? enemiesDestroyed / unitsLost : enemiesDestroyed;
  const mins = Math.max(1, duration / 60);
  const incomePerMin = creditsHarvested / mins;

  let score = victory ? 62 : 28;
  score += Math.min(20, kdRatio * 7);
  score += Math.min(10, incomePerMin / 350);
  score += Math.min(8, buildingsBuilt * 0.8);
  if (victory && duration > 0 && duration < 420) score += 6;
  if (unitsLost > enemiesDestroyed * 1.6 && unitsLost >= 6) score -= 10;

  let tacticalGrade = 'C';
  if (score >= 90) tacticalGrade = 'S';
  else if (score >= 76) tacticalGrade = 'A';
  else if (score >= 58) tacticalGrade = 'B';
  else if (score >= 40) tacticalGrade = 'C';
  else tacticalGrade = 'D';

  const reasonStr = sanitizePlainText(matchSummary.victoryReason || matchSummary.reason || '', 80);
  // Uncut: a summary too long for the line is dropped whole by firstFitting below.
  const opponentSummary = sanitizePlainText(summarizeOpponents(matchSummary), 0);
  const mapLabel = sanitizePlainText(matchSummary.mapName || '', 40);
  const placeKillCounts = Array.isArray(matchSummary.placeKillCounts)
    ? matchSummary.placeKillCounts
        .filter((entry) => entry && typeof entry.placeName === 'string' && entry.placeName.trim())
        .map((entry) => ({
          placeName: sanitizePlainText(entry.placeName, 40),
          kills: Math.max(0, Math.round(Number(entry.kills ?? 0))),
          losses: Math.max(0, Math.round(Number(entry.losses ?? 0))),
        }))
        .filter((entry) => entry.kills > 0 || entry.losses > 0)
        .sort((a, b) => b.kills * 2 + b.losses - (a.kills * 2 + a.losses))
    : [];
  const topHotspot = placeKillCounts[0] || null;
  const fallbackPlace =
    topHotspot?.placeName ||
    (Array.isArray(matchSummary.placeNames) && matchSummary.placeNames[0]
      ? sanitizePlainText(matchSummary.placeNames[0], 40)
      : '') ||
    mapLabel;
  const hotspotClause = topHotspot
    ? topHotspot.kills > 0
      ? t(
          'ai.debrief.hotspotKills',
          { place: topHotspot.placeName, kills: topHotspot.kills },
          ' centered on {place} ({kills} enemy losses seen)'
        )
      : t('ai.debrief.hotspotNear', { place: topHotspot.placeName }, ' near {place}')
    : fallbackPlace
      ? t('ai.debrief.hotspotAcross', { place: fallbackPlace }, ' across {place}')
      : '';
  const headline = victory
    ? sanitizePlainText(
        t(
          'ai.debrief.headlineVictory',
          { faction: persona.name, grade: tacticalGrade },
          '{faction}: Sector Secured ({grade}-Rank)'
        ),
        AI_COPY_SLOT_LIMITS.debriefHeadline
      )
    : sanitizePlainText(
        t(
          'ai.debrief.headlineDefeat',
          { faction: persona.name, grade: tacticalGrade },
          '{faction}: Command Uplink Lost ({grade}-Rank)'
        ),
        AI_COPY_SLOT_LIMITS.debriefHeadline
      );

  // Most detailed first: the opponent and place clauses are dropped, not cut, when the line runs long.
  const vsClause = opponentSummary
    ? t('ai.debrief.vsClause', { opponents: opponentSummary }, ' against {opponents}')
    : '';
  const clauseSets = [`${vsClause}${hotspotClause}`, hotspotClause, vsClause, ''];
  const roundedMins = Math.round(mins);
  const creditsFormatted = formatCredits(creditsHarvested);
  const turningPoint = firstFitting(
    clauseSets.map((clauses) => {
      if (reasonStr) {
        return victory
          ? t(
              'ai.debrief.turningReasonVictory',
              {
                clauses,
                reason: reasonStr.toLowerCase(),
                mins: roundedMins,
                kills: enemiesDestroyed,
                losses: unitsLost,
              },
              'Decisive outcome achieved{clauses} via {reason} after {mins} min ({kills} kills vs {losses} losses).'
            )
          : t(
              'ai.debrief.turningReasonDefeat',
              {
                clauses,
                reason: reasonStr.toLowerCase(),
                mins: roundedMins,
                kills: enemiesDestroyed,
                losses: unitsLost,
              },
              'Match decided{clauses} via {reason} after {mins} min ({kills} kills vs {losses} losses).'
            );
      }
      if (victory) {
        return t(
          'ai.debrief.turningVictory',
          { clauses, kills: enemiesDestroyed, credits: creditsFormatted, mins: roundedMins },
          'Sustained combat efficiency{clauses} ({kills} enemy kills, {credits} harvested over {mins} min) overwhelmed hostile production.'
        );
      }
      return t(
        'ai.debrief.turningDefeat',
        { clauses, mins: roundedMins, losses: unitsLost, kills: enemiesDestroyed },
        'Attrition{clauses} tilted against your forces after {mins} min ({losses} losses vs {kills} kills) before late-tier infrastructure stabilized.'
      );
    }),
    AI_COPY_SLOT_LIMITS.debriefTurningPoint
  );

  const strengths = [];
  if (topHotspot && topHotspot.kills >= 2) {
    strengths.push(
      t(
        'ai.debrief.strengthHotspot',
        { place: topHotspot.placeName, kills: topHotspot.kills },
        'Held {place} under pressure ({kills} enemy losses seen there).'
      )
    );
  }
  if (kdRatio >= 1.4 || enemiesDestroyed >= 10) {
    strengths.push(
      t(
        'ai.debrief.strengthKd',
        { kills: enemiesDestroyed, losses: unitsLost },
        'Strong engagement trade ratio ({kills} kills vs {losses} losses).'
      )
    );
  }
  if (incomePerMin >= 900 || creditsHarvested >= 6000) {
    strengths.push(
      t(
        'ai.debrief.strengthHarvest',
        { credits: creditsFormatted },
        'Robust Vitrix harvesting ({credits} total secured).'
      )
    );
  }
  if (buildingsBuilt >= 6) {
    strengths.push(
      t(
        'ai.debrief.strengthExpansion',
        { buildings: buildingsBuilt },
        'Consistent base expansion ({buildings} structures constructed).'
      )
    );
  }
  if (strengths.length === 0) {
    strengths.push(
      unitsTrained > 0
        ? t(
            'ai.debrief.strengthProduction',
            { units: unitsTrained },
            'Maintained active production ({units} units deployed).'
          )
        : t('ai.debrief.strengthOpening', undefined, 'Preserved core command assets through opening phase.')
    );
  }

  const factionKey = (matchSummary.faction || 'ironbloom') as FactionId;
  const reconPowerName = getDefName(POWERS.recon_sweep, factionKey);
  const repairName = getDefName(BUILDINGS.repairbay, factionKey);
  const improvements = [];
  if (incomePerMin < 850) {
    improvements.push(
      t(
        'ai.debrief.improveExpand',
        undefined,
        'Expand earlier to secondary Vitrix fields and Salvage Relays to sustain dual-factory output.'
      )
    );
  }
  if (unitsLost > Math.max(4, enemiesDestroyed)) {
    improvements.push(
      t(
        'ai.debrief.improvePreserve',
        { repairName },
        'Use attack-move formations and {repairName} drones to preserve veteran squads.'
      )
    );
  }
  if (buildingsBuilt < 5) {
    improvements.push(
      t(
        'ai.debrief.improveTech',
        undefined,
        'Scale power and tech buildings faster to unlock Tier 2/3 armor and commander powers.'
      )
    );
  }
  while (improvements.length < 2) {
    improvements.push(
      improvements.length === 0
        ? t(
            'ai.debrief.improveScouts',
            undefined,
            'Keep scouts cycling around contested Singularity Cores and caches for map control.'
          )
        : t(
            'ai.debrief.improveRecon',
            { reconPowerName },
            'Coordinate {reconPowerName} cooldowns before committing main armor columns.'
          )
    );
  }

  return {
    headline,
    tacticalGrade,
    turningPoint,
    strengths: strengths.slice(0, 3).map((s) => sanitizePlainText(s, AI_COPY_SLOT_LIMITS.debriefStrength)),
    improvements: improvements.slice(0, 2).map((s) => sanitizePlainText(s, AI_COPY_SLOT_LIMITS.debriefImprovement)),
    commanderSignoff: sanitizePlainText(persona.signoff, AI_COPY_SLOT_LIMITS.debriefSignoff),
    source: 'fallback',
  };
}

export interface SectorTickerContext {
  mapId?: string;
  mapName?: string;
  themeId?: string;
  signTone?: MapSignTone | string;
  faction?: string;
  playerCallsign?: string;
  matchTimeSec?: number;
  credits?: number;
  alloy?: number;
  districtNames?: ReadonlyArray<string>;
  landmarkNames?: ReadonlyArray<string>;
  cachedBatchLines?: ReadonlyArray<string>;
  bridgeCount?: number;
  intactBridges?: number;
  tunnelCount?: number;
  activeDisaster?: string | null;
  superweaponPct?: number;
  superweaponReady?: boolean;
  unitsLost?: number;
  seed?: number;
}

export interface SectorTickerResult {
  headline: string;
  source: 'ai' | 'fallback';
}

export interface MatchSignageSitePromptInput {
  id: string;
  name: string;
  kitId?: string;
  zone?: string;
  authoredLore?: string;
}

export interface MatchSignageCopyBatchInput {
  mapId?: string;
  mapName?: string;
  themeId?: string;
  signTone?: MapSignTone | string;
  faction?: string;
  districtNames?: ReadonlyArray<string>;
  landmarkNames?: ReadonlyArray<string>;
  sites?: ReadonlyArray<MatchSignageSitePromptInput>;
  seed?: number;
}

export interface MatchSignageCopyBatchResult {
  tickerLines: string[];
  adSlogans: string[];
  shopNames: string[];
  siteLore: Record<string, string>;
  themeTone: MapSignTone;
  source: 'ai' | 'fallback';
}

const VALID_SIGN_TONES = new Set<MapSignTone>(['corporate', 'industrial', 'frontier', 'bio', 'military', 'blackout']);

function normalizeSignTone(tone: unknown): MapSignTone {
  const s = String(tone || '')
    .trim()
    .toLowerCase() as MapSignTone;
  return VALID_SIGN_TONES.has(s) ? s : 'industrial';
}

function compactPlaceToken(name: string, maxLen = 14): string {
  const clean = sanitizePlainText(name, 32).toUpperCase();
  if (!clean) return 'SECTOR';
  if (clean.length <= maxLen) return clean;
  const words = clean.split(/\s+/).filter(Boolean);
  return sanitizePlainText(words[0] || clean, maxLen);
}

const THEME_SIGNAGE_FALLBACKS: Readonly<
  Record<
    MapSignTone,
    {
      tickers: readonly string[];
      ads: readonly string[];
      shops: readonly string[];
    }
  >
> = Object.freeze({
  corporate: {
    tickers: [
      'AURELIA EXCHANGE // {a} FUTURES UP +6% — {b} SENSOR LINK NOMINAL',
      'ORBITAL BOARD // {sector} ZONING LOCKED AROUND {a} & {b}',
      'SYNDICATE WIRE // CONVOY PRIORITY CORRIDOR OPEN FROM {a} TO {b}',
    ],
    ads: [
      'CHROME OPTICS: CLEAR VISION OVER {a}',
      'ORBITAL CREDIT: INSURE CARGO AT {b}',
      'HELIO SYNTH: LUXURY QUARTERS IN {a}',
    ],
    shops: ['{a} NOODLE SYNTH', '{b} BIOMED LOUNGE', '{a} DATA BROKER'],
  },
  industrial: {
    tickers: [
      'FORGE DISPATCH // {a} SMELTERS AT CAPACITY — {b} RAIL CLEAR',
      'HEAVY GRID // ALLOY HAULERS CLEARED THROUGH {sector} VIA {a}',
      'UNION WATCH // CHECK COOLANT PRESSURE FROM {a} TO {b}',
    ],
    ads: ['SLAG-CAST ARMOR · FORGED IN {a}', 'HEAVY TORQUE RIGS AT {b} YARDS', 'NO-STOP SHIFTS // {a} REFINERY'],
    shops: ['{a} ARC WELDING', '{b} STEAM WORKS', '{a} ALLOY FOUNDRY'],
  },
  frontier: {
    tickers: [
      'OUTPOST WIRE // CONVOYS RUNNING LIGHTS-ON PAST {a} & {b}',
      'SCAV NET // {sector} SALVAGE CLAIMS HOT AROUND {b}',
      'DUST ADVISORY // KEEP FILTERS SEALED BETWEEN {a} AND {b}',
    ],
    ads: ['DUST-PROOF TURBINES AT {a} DEPOT', 'CASH FOR CORES · {b} SWAP MEET', 'RUSTBORN FUEL — PURE OCTANE NEAR {a}'],
    shops: ['{a} SALVAGE CO', '{b} TURBINE YARD', '{a} WATER STILLS'],
  },
  bio: {
    tickers: [
      'XENO MONITOR // VITRIX BLOOM DETECTED NEAR {b} — SEAL {a}',
      'BIOSPHERE WIRE // {sector} SPORE DRIFT CROSSING {a} CORRIDOR',
      'CONTAINMENT NET // CARAPACE SIGNATURES REPORTED AROUND {b}',
    ],
    ads: [
      'VITRIX RECOMBINATION · {a} CLINIC',
      'SEALED REBREATHERS FOR {b} CROSSINGS',
      'CLEAN GENOMICS // {a} QUARANTINE',
    ],
    shops: ['{a} MYCO LABS', '{b} SPORE APOTHECARY', '{a} CRYO CLINIC'],
  },
  military: {
    tickers: [
      'SECTOR COMMAND // OVERWATCH ACTIVE OVER {a} AND {b}',
      'TACTICAL WIRE // {sector} ARMOR COLUMNS STAGING NEAR {a}',
      'FIRE CONTROL // RADAR LOCK SWEPT FROM {a} THROUGH {b}',
    ],
    ads: ['AEGIS PLATING · TRUSTED AT {a}', 'ORBITAL TARGETING OPTICS · {b}', 'ENLIST TODAY — DEFEND {a} SECTOR'],
    shops: ['{a} MUNITIONS', '{b} ARMORY BAY', '{a} COMBAT RATIONS'],
  },
  blackout: {
    tickers: [
      'GRID BLACKOUT // {a} SUBSTATIONS DARK — REROUTE PAST {b}',
      'EMERGENCY WIRE // AUX POWER ONLY IN {sector} AROUND {a}',
      'SHADOW NET // UNLIT ARMOR MOVING BETWEEN {a} AND {b}',
    ],
    ads: [
      'AUX FUEL CELLS · SURVIVE {a} DARK',
      'INFRARED VISORS AT {b} BLACK MARKET',
      'STATIC-FREE RADIOS // {a} BUNKER',
    ],
    shops: ['{a} BATTERY DEPOT', '{b} DARKNET RELAY', '{a} FLARE CO'],
  },
});

const TICKER_ROTATION_TEMPLATES: readonly string[] = Object.freeze([
  'ORBITAL WIRE // {sector} GRID STABLE — {district} TELEMETRY NOMINAL',
  'RECON ATLAS // {landmark} SENSORS ACTIVE — WATCH {district} FLANKS',
  'LOGISTICS NET // {faction} RESERVE {credits} CR // {alloy}T ALLOY ON LEDGER',
  'TRANSIT ADVISORY // {bridges} — {tunnels} PAST {landmark}',
  'NEON ATLAS // ORBITAL SCAN SWEEPING {district} & {landmark}',
  'MAGLEV DISPATCH // CARGO RELAYS LOCKED ACROSS {sector} CORRIDORS',
]);

function renderThemeTemplate(
  tone: MapSignTone,
  kind: 'ticker' | 'ad' | 'shop',
  idx: number,
  params: { a: string; b: string; sector?: string }
): string {
  const bank = THEME_SIGNAGE_FALLBACKS[tone];
  const list = kind === 'ticker' ? bank.tickers : kind === 'ad' ? bank.ads : bank.shops;
  const fallback = list[idx % list.length];
  return t(`ai.theme.${tone}.${kind}.${idx % list.length}`, params, fallback);
}

/**
 * Deterministic theme-authored signage/ad/lore generator grounded in canonical map place names
 * when Chrome Built-in AI (`LanguageModel`) is absent or fails.
 */
export function buildDeterministicMatchSignageCopy(
  input: MatchSignageCopyBatchInput = {}
): MatchSignageCopyBatchResult {
  const tone = normalizeSignTone(input.signTone);
  const bank = THEME_SIGNAGE_FALLBACKS[tone];
  const defaultSector = t('ai.ticker.defaultSector', undefined, 'SECTOR 07');
  const sector = sanitizePlainText(input.mapName || input.mapId || defaultSector, 26).toUpperCase() || defaultSector;
  const districts = (Array.isArray(input.districtNames) ? input.districtNames : [])
    .map((d) => sanitizePlainText(d, 24).toUpperCase())
    .filter(Boolean);
  const landmarks = (Array.isArray(input.landmarkNames) ? input.landmarkNames : [])
    .map((l) => sanitizePlainText(l, 24).toUpperCase())
    .filter(Boolean);
  const allPlaces = [...new Set([...districts, ...landmarks])];
  const placeA = districts[0] || allPlaces[0] || t('ai.ticker.sectorCore', { sector }, '{sector} CORE');
  const placeB = landmarks[0] || allPlaces[1] || districts[1] || placeA;
  const placeC = allPlaces[2] || placeB;
  const tokA = compactPlaceToken(placeA, 10);
  const tokB = compactPlaceToken(placeB, 10);

  const tickerLines = bank.tickers
    .map((_, idx) =>
      sanitizePlainText(
        renderThemeTemplate(tone, 'ticker', idx, { a: idx % 2 === 0 ? placeA : placeC, b: placeB, sector }),
        AI_COPY_SLOT_LIMITS.tickerHeadline
      ).toUpperCase()
    )
    .filter(Boolean);

  const adSlogans = bank.ads
    .map((_, idx) =>
      sanitizePlainText(
        renderThemeTemplate(tone, 'ad', idx, { a: placeA, b: placeB }),
        AI_COPY_SLOT_LIMITS.adSlogan
      ).toUpperCase()
    )
    .filter(Boolean);

  const shopNames = bank.shops
    .map((_, idx) =>
      sanitizePlainText(
        renderThemeTemplate(tone, 'shop', idx, { a: tokA, b: tokB }),
        AI_COPY_SLOT_LIMITS.shopName
      ).toUpperCase()
    )
    .filter(Boolean);

  // Fallback lore is the authored line per kit, unchanged: the input carries no site positions, so
  // a district named here could be the wrong one.
  const siteLore: Record<string, string> = {};
  const sites = Array.isArray(input.sites) ? input.sites : [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || !s.name) continue;
    const authored = sanitizePlainText(s.authoredLore || '', AI_COPY_SLOT_LIMITS.siteLore);
    if (!authored) continue;
    if (s.id) siteLore[s.id] = authored;
    siteLore[s.name] = authored;
  }

  return {
    tickerLines,
    adSlogans,
    shopNames,
    siteLore,
    themeTone: tone,
    source: 'fallback',
  };
}

/**
 * Deterministic cyberpunk orbital-broadcast headline generator for in-world news signage
 * and HUD tickers when on-device Chrome `LanguageModel` is unavailable.
 */
export function buildDeterministicSectorHeadline(context: SectorTickerContext = {}): SectorTickerResult {
  const defaultSector = t('ai.ticker.defaultSector', undefined, 'SECTOR 07');
  const sector =
    sanitizePlainText(context.mapName || context.mapId || defaultSector, 26).toUpperCase() || defaultSector;
  const factionId = normalizeFactionId(context.faction);
  const factionLabel = sanitizePlainText(FACTION_AI_PERSONAS[factionId]?.name || factionId, 18).toUpperCase();
  const credits = Math.max(0, Math.round(Number(context.credits ?? 0)));
  const alloy = Math.max(0, Math.round(Number(context.alloy ?? 0)));
  const districts = Array.isArray(context.districtNames)
    ? context.districtNames.map((d) => sanitizePlainText(d, 22).toUpperCase()).filter(Boolean)
    : [];
  const landmarks = Array.isArray(context.landmarkNames)
    ? context.landmarkNames.map((l) => sanitizePlainText(l, 22).toUpperCase()).filter(Boolean)
    : [];
  const placePool = [...new Set([...districts, ...landmarks])];
  const timeBucket = Math.max(
    0,
    Math.floor(Number(context.matchTimeSec ?? 0) / 18) + Math.floor(Number(context.seed ?? 0))
  );
  const district =
    districts.length > 0
      ? districts[timeBucket % districts.length]
      : t('ai.ticker.sectorCore', { sector }, '{sector} CORE');
  const landmark =
    landmarks.length > 0
      ? landmarks[timeBucket % landmarks.length]
      : placePool.length > 0
        ? placePool[(timeBucket + 1) % placePool.length]
        : district;
  const bridgeCount = Math.max(0, Math.round(Number(context.bridgeCount ?? 0)));
  const intactBridges = Math.max(0, Math.round(Number(context.intactBridges ?? bridgeCount)));
  const tunnelCount = Math.max(0, Math.round(Number(context.tunnelCount ?? 0)));
  const bridges =
    bridgeCount > 0
      ? t('ai.ticker.bridgesOnline', { intact: intactBridges, total: bridgeCount }, '{intact}/{total} BRIDGES ONLINE')
      : t('ai.ticker.surfaceLanesOpen', undefined, 'SURFACE LANES OPEN');
  const tunnels =
    tunnelCount > 0
      ? t('ai.ticker.subTunnelsActive', { count: tunnelCount }, '{count} SUB-TUNNELS ACTIVE')
      : t('ai.ticker.noSubCorridors', undefined, 'NO SUB-CORRIDORS');

  let headline = '';
  const disaster = sanitizePlainText(context.activeDisaster || '', 24).toUpperCase();
  const swPct = Math.max(0, Math.min(100, Math.round(Number(context.superweaponPct ?? 0))));
  const unitsLost = Math.max(0, Math.round(Number(context.unitsLost ?? 0)));

  if (context.superweaponReady || swPct >= 100) {
    headline = t(
      'ai.ticker.superweaponArmed',
      { sector },
      'RED ALERT // SUPERWEAPON ARRAY ARMED IN {sector} — IMPACT IMMINENT'
    );
  } else if (disaster) {
    headline = t(
      'ai.ticker.hazardWire',
      { disaster, landmark },
      'HAZARD WIRE // {disaster} DETECTED OVER {landmark} — REROUTE UNITS'
    );
  } else if (swPct >= 65 && timeBucket % 2 === 0) {
    headline = t(
      'ai.ticker.orbitalScan',
      { faction: factionLabel, pct: swPct, sector },
      'ORBITAL SCAN // {faction} STRATEGIC CAPACITOR AT {pct}% IN {sector}'
    );
  } else if (bridgeCount > 0 && intactBridges < bridgeCount && timeBucket % 3 === 1) {
    headline = t(
      'ai.ticker.bridgeSevered',
      { landmark, bridges },
      'INFRASTRUCTURE ALERT // BRIDGE SPAN SEVERED NEAR {landmark} — {bridges}'
    );
  } else if (unitsLost >= 10 && timeBucket % 4 === 2) {
    headline = t(
      'ai.ticker.combatWire',
      { unitsLost, landmark },
      'COMBAT WIRE // {unitsLost} CHASSIS SCRAPPED ACROSS {landmark} PERIMETER'
    );
  } else if (Array.isArray(context.cachedBatchLines) && context.cachedBatchLines.length > 0 && timeBucket % 2 === 0) {
    headline = String(context.cachedBatchLines[timeBucket % context.cachedBatchLines.length] || '');
  } else if (context.signTone && timeBucket % 3 === 0) {
    const tone = normalizeSignTone(context.signTone);
    headline = renderThemeTemplate(tone, 'ticker', timeBucket, { a: district, b: landmark, sector });
  } else {
    const rotIdx = timeBucket % TICKER_ROTATION_TEMPLATES.length;
    headline = t(
      `ai.ticker.rot.${rotIdx}`,
      { sector, district, landmark, faction: factionLabel, credits, alloy, bridges, tunnels },
      TICKER_ROTATION_TEMPLATES[rotIdx]
    );
  }

  return {
    headline:
      sanitizePlainText(headline, AI_COPY_SLOT_LIMITS.tickerHeadline).toUpperCase() ||
      t('ai.ticker.defaultFallback', undefined, 'ORBITAL WIRE // SECTOR TELEMETRY NOMINAL'),
    source: 'fallback',
  };
}

/**
 * Settles like `pending`, or with null once `signal` aborts. The browser may never answer a request, and
 * a promise it never settles keeps everything that waits on it in memory.
 */
function untilAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) resolve(null);
    else signal.addEventListener('abort', () => resolve(null), { once: true });
    pending.then(resolve, reject);
  });
}

export class LocalAiManager {
  private _enabled: boolean;
  private _banterCooldownMs: number;
  private _promptTimeoutMs: number;
  private _debriefTimeoutMs: number;
  private _translateTimeoutMs: number;
  private _now: () => number;
  private _languageModelApi: LocalLanguageModelApi | null;
  private _languageDetectorApi: LocalLanguageDetectorApi | null;
  private _translatorApi: LocalTranslatorApi | null;
  private _baseSession: LocalLanguageModelSession | null;
  private _baseSessionPromise: Promise<LocalLanguageModelSession | null> | null;
  /** One base session per sampling mode (#102); the mode is a create() option, not a prompt() one. */
  private _modeSessions = new Map<SamplingMode, LocalLanguageModelSession>();
  private _modeSessionPromises = new Map<SamplingMode, Promise<LocalLanguageModelSession | null>>();
  private _sessionPromptLocks = new WeakMap<LocalLanguageModelSession, Promise<void>>();
  private _sessionGen = 0;
  private _detector: LocalLanguageDetectorInstance | null;
  private _detectorPromise: Promise<LocalLanguageDetectorInstance | null> | null = null;
  private _translators: Map<string, LocalTranslatorInstance>;
  private _translatorPromises = new Map<string, Promise<LocalTranslatorInstance | null>>();
  private _cooldowns: Map<string, number>;
  private _banterRotation: Map<string, number>;
  private _inflightBanter: number;
  private _activeControllers: Set<AbortController>;
  private _downloading: boolean;
  private _downloadProgress: number;
  private _downloadStalled: boolean;
  private _lastAvailability: AiAvailability | null;
  private _resolvedModelLang: string;
  private _sessionLang: string;
  private _destroyed: boolean;

  constructor(opts: LocalAiManagerOptions = {}) {
    this._enabled = opts.enabled !== false;
    this._banterCooldownMs = Math.max(0, Number(opts.banterCooldownMs ?? DEFAULT_BANTER_COOLDOWN_MS));
    this._promptTimeoutMs = Math.max(500, Number(opts.promptTimeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS));
    this._debriefTimeoutMs = Math.max(500, Number(opts.debriefTimeoutMs ?? DEFAULT_DEBRIEF_TIMEOUT_MS));
    this._translateTimeoutMs = Math.max(500, Number(opts.translateTimeoutMs ?? DEFAULT_TRANSLATE_TIMEOUT_MS));
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();

    // Optional injectable APIs for testing
    this._languageModelApi = opts.LanguageModel ?? null;
    this._languageDetectorApi = opts.LanguageDetector ?? null;
    this._translatorApi = opts.Translator ?? null;

    this._baseSession = null;
    this._baseSessionPromise = null;
    this._detector = null;
    this._translators = new Map();
    this._cooldowns = new Map(); // factionId -> timestamp
    this._banterRotation = new Map();
    this._inflightBanter = 0;
    this._activeControllers = new Set();
    this._downloading = false;
    this._downloadProgress = 0;
    this._downloadStalled = false;
    this._lastAvailability = null;
    this._resolvedModelLang = 'en';
    this._sessionLang = 'en';
    this._destroyed = false;
  }

  _getLanguageModelApi(): LocalLanguageModelApi | null {
    return this._languageModelApi || (globalThis.LanguageModel as LocalLanguageModelApi | undefined) || null;
  }

  _getLanguageDetectorApi(): LocalLanguageDetectorApi | null {
    return this._languageDetectorApi || (globalThis.LanguageDetector as LocalLanguageDetectorApi | undefined) || null;
  }

  _getTranslatorApi(): LocalTranslatorApi | null {
    return this._translatorApi || (globalThis.Translator as LocalTranslatorApi | undefined) || null;
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  setEnabled(enabled: boolean): boolean {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this._destroySessionsOnly();
    }
    return this._enabled;
  }

  isSupported(): boolean {
    const lm = this._getLanguageModelApi();
    return Boolean(lm && typeof lm.availability === 'function' && typeof lm.create === 'function');
  }

  private _normalizeAvailability(raw: unknown): AiAvailability {
    return raw === 'available' || raw === 'downloadable' || raw === 'downloading' ? raw : 'unavailable';
  }

  /**
   * Probe `LanguageModel.availability()` safely without triggering downloads.
   * Checks the active content locale first; if unsupported by on-device Gemini Nano,
   * falls back cleanly to `'en'` without throwing.
   * Returns `'available' | 'downloadable' | 'downloading' | 'unavailable'`.
   */
  async checkAvailability(): Promise<AiAvailability> {
    const lm = this._getLanguageModelApi();
    if (!lm || typeof lm.availability !== 'function') {
      this._lastAvailability = 'unavailable';
      return 'unavailable';
    }
    const preferredLang = getPromptApiLanguage();
    const candidates = preferredLang === 'en' ? ['en'] : [preferredLang, 'en'];
    for (const lang of candidates) {
      try {
        const norm = this._normalizeAvailability(await lm.availability(buildModelIoOptions(lang)));
        if (norm !== 'unavailable') {
          this._resolvedModelLang = lang;
          this._lastAvailability = norm;
          return norm;
        }
      } catch {
        // Try next candidate language or zero-arg fallback
      }
    }
    try {
      const norm = this._normalizeAvailability(await lm.availability());
      this._resolvedModelLang = 'en';
      this._lastAvailability = norm;
      return norm;
    } catch {
      this._resolvedModelLang = 'en';
      this._lastAvailability = 'unavailable';
      return 'unavailable';
    }
  }

  async getStatus(): Promise<LocalAiStatus> {
    const availability = await this.checkAvailability();
    const detectorApi = this._getLanguageDetectorApi();
    const translatorApi = this._getTranslatorApi();
    if (availability === 'available') {
      this._downloadStalled = false;
    }
    let statusLabel = t('ai.status.unsupported', undefined, 'Unsupported on this browser/device');
    if (this._downloading || (availability === 'downloading' && !this._downloadStalled)) {
      statusLabel = t('ai.status.downloading', { pct: Math.round(this._downloadProgress * 100) }, 'Downloading {pct}%');
    } else if (availability === 'available') {
      statusLabel = t('ai.status.ready', undefined, 'Ready');
    } else if (this._downloadStalled) {
      statusLabel = t(
        'ai.status.stalled',
        undefined,
        'Stalled at 0% — Chrome requires ≥22 GB free disk space & unmetered Wi-Fi (check chrome://on-device-internals)'
      );
    } else if (availability === 'downloadable') {
      statusLabel = t(
        'ai.status.downloadRequired',
        undefined,
        'Download Required (Chrome needs ≥22 GB free disk + unmetered Wi-Fi)'
      );
    }
    return {
      supported: this.isSupported(),
      availability: this._downloadStalled && availability === 'downloading' ? 'downloadable' : availability,
      enabled: this._enabled,
      downloading: this._downloading || (availability === 'downloading' && !this._downloadStalled),
      downloadProgress: this._downloadProgress,
      hasSession: Boolean(this._baseSession || this._modeSessions.size > 0),
      detectorSupported: Boolean(detectorApi && typeof detectorApi.create === 'function'),
      translatorSupported: Boolean(translatorApi && typeof translatorApi.create === 'function'),
      stalled: this._downloadStalled,
      statusLabel,
    };
  }

  /**
   * Explicit user-gesture model download. Never called automatically.
   */
  async downloadModel({
    onProgress,
    stallTimeoutMs = DEFAULT_DOWNLOAD_STALL_TIMEOUT_MS,
  }: {
    onProgress?: (progress: number, ev?: DownloadProgressEventLike) => void;
    stallTimeoutMs?: number;
  } = {}): Promise<DownloadModelResult> {
    if (this._destroyed) {
      return {
        ok: false,
        availability: 'unavailable',
        progress: 0,
        error: t('ai.error.destroyed', undefined, 'Manager destroyed'),
      };
    }
    const lm = this._getLanguageModelApi();
    if (!lm || typeof lm.create !== 'function') {
      return {
        ok: false,
        availability: 'unavailable',
        progress: 0,
        error: t('ai.error.notAvailable', undefined, 'On-device AI is not available in this browser'),
      };
    }

    const avail = await this.checkAvailability();
    if (avail === 'unavailable') {
      return {
        ok: false,
        availability: 'unavailable',
        progress: 0,
        error: t('ai.error.unavailable', undefined, 'On-device model unavailable on this device'),
      };
    }

    if (avail === 'available' && this._baseSession && this._sessionLang === this._resolvedModelLang) {
      this._downloadProgress = 1;
      this._downloadStalled = false;
      onProgress?.(1);
      return { ok: true, availability: 'available', progress: 1 };
    }

    this._downloading = true;
    this._downloadStalled = false;
    this._downloadProgress = avail === 'available' ? 1 : 0;

    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (abortController) this._activeControllers.add(abortController);
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;
    let timedOutOrAborted = false;

    const clearStallTimer = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    try {
      const stallMessage = t(
        'ai.status.stalled',
        undefined,
        'Stalled at 0% — Chrome requires ≥22 GB free disk space & unmetered Wi-Fi (check chrome://on-device-internals)'
      );
      const modelLang = this._resolvedModelLang;
      const sessionPromise = lm.create({
        ...buildModelIoOptions(modelLang),
        ...(abortController ? { signal: abortController.signal } : {}),
        initialPrompts: [
          {
            role: 'system',
            content: t(
              'ai.prompt.systemDownload',
              undefined,
              'You are a terse cyberpunk RTS tactical communications officer for Malfuture. Reply in plain text only without HTML or markdown.'
            ),
          },
        ],
        monitor: (monitor: {
          addEventListener?: (type: string, listener: (ev: DownloadProgressEventLike) => void) => void;
        }) => {
          monitor?.addEventListener?.('downloadprogress', (ev: DownloadProgressEventLike) => {
            const ratio =
              ev?.total !== undefined && Number.isFinite(ev.total) && ev.total > 0
                ? (ev.loaded ?? 0) / ev.total
                : Number(ev?.loaded ?? 0);
            const clamped = clampProgress(ratio);
            this._downloadProgress = clamped;
            if (clamped > 0.001) {
              clearStallTimer();
            }
            try {
              onProgress?.(clamped, ev);
            } catch {
              // Ignore progress listener errors
            }
          });
        },
      });
      // Destroy late-resolving sessions if downloadModel timed out, failed, or the manager was destroyed.
      sessionPromise.then(
        (lateSession) => {
          if (
            lateSession &&
            (timedOutOrAborted || this._destroyed || !this._enabled) &&
            lateSession !== this._baseSession
          ) {
            try {
              lateSession.destroy?.();
            } catch {}
          }
        },
        () => {}
      );

      const stallPromise = new Promise<never>((_, reject) => {
        if (avail === 'available' || stallTimeoutMs <= 0) return;
        stallTimer = setTimeout(() => {
          if (settled || this._downloadProgress > 0.001) return;
          timedOutOrAborted = true;
          this._downloadStalled = true;
          try {
            abortController?.abort(new Error(stallMessage));
          } catch {}
          reject(new Error(stallMessage));
        }, stallTimeoutMs);
      });

      const session = await Promise.race([sessionPromise, stallPromise]);
      settled = true;
      clearStallTimer();

      if (this._destroyed || !this._enabled) {
        try {
          session?.destroy?.();
        } catch {}
        return {
          ok: false,
          availability: 'unavailable',
          progress: 0,
          error: t('ai.error.destroyed', undefined, 'Manager destroyed'),
        };
      }

      this._destroyBaseSession();
      this._baseSession = session;
      this._sessionLang = modelLang;
      this._downloading = false;
      this._downloadStalled = false;
      this._downloadProgress = 1;
      this._lastAvailability = 'available';
      try {
        onProgress?.(1);
      } catch {}
      return { ok: true, availability: 'available', progress: 1 };
    } catch (err) {
      settled = true;
      timedOutOrAborted = true;
      clearStallTimer();
      this._downloading = false;
      const nextAvail = await this.checkAvailability();
      const errMsg = err instanceof Error ? err.message : String(err);
      if (this._downloadProgress <= 0.001) {
        this._downloadStalled = true;
      }
      return {
        ok: false,
        availability: this._downloadStalled && nextAvail === 'downloading' ? 'downloadable' : nextAvail,
        progress: this._downloadProgress,
        stalled: this._downloadStalled,
        error: errMsg,
      };
    } finally {
      clearStallTimer();
      if (abortController) this._activeControllers.delete(abortController);
    }
  }

  private _getSystemPrompt(): string {
    return t(
      'ai.prompt.system',
      undefined,
      'You are a terse cyberpunk RTS tactical communications officer for Malfuture. Respond in plain text only, never HTML or markdown.'
    );
  }

  async _ensureReadyBaseSession(signal?: AbortSignal): Promise<LocalLanguageModelSession | null> {
    if (this._destroyed || !this._enabled) return null;
    if (this._baseSession && this._sessionLang === this._resolvedModelLang) return this._baseSession;
    if (this._baseSessionPromise) return this._baseSessionPromise;

    const lm = this._getLanguageModelApi();
    if (!lm || typeof lm.create !== 'function') return null;
    const createSession = lm.create.bind(lm);

    // CRITICAL: never trigger automatic download if availability !== 'available'
    const avail = await this.checkAvailability();
    if (avail !== 'available') return null;
    if (this._baseSession && this._sessionLang !== this._resolvedModelLang) {
      this._destroyBaseSession();
    }

    const gen = this._sessionGen;
    const modelLang = this._resolvedModelLang;
    this._baseSessionPromise = (async () => {
      try {
        const session = await createSession({
          ...buildModelIoOptions(modelLang),
          ...(signal ? { signal } : {}),
          initialPrompts: [{ role: 'system', content: this._getSystemPrompt() }],
        });
        if (this._destroyed || !this._enabled || gen !== this._sessionGen) {
          try {
            session?.destroy?.();
          } catch {}
          return null;
        }
        this._baseSession = session;
        this._sessionLang = modelLang;
        return session;
      } catch {
        return null;
      } finally {
        // After a release this slot may already belong to a newer request.
        if (gen === this._sessionGen) this._baseSessionPromise = null;
      }
    })();

    return this._baseSessionPromise;
  }

  /**
   * Base session for a sampling mode. Chrome takes `samplingMode` in `LanguageModel.create()` under the
   * sampling-parameters origin trial; without the token create() rejects it, and the plain base session
   * is used for that mode instead (allocated lazily only as fallback so it never idles in VRAM).
   * Callers wait until the session opens, fails, or `releaseSessions()` ends the wait with null.
   */
  async _ensureModeSession(mode: SamplingMode): Promise<LocalLanguageModelSession | null> {
    if (this._destroyed || !this._enabled) return null;
    const ready = this._modeSessions.get(mode);
    if (ready && this._sessionLang === this._resolvedModelLang) return ready;
    const pending = this._modeSessionPromises.get(mode);
    if (pending) return pending;
    const gen = this._sessionGen;
    const controller = new AbortController();
    const { signal } = controller;
    this._activeControllers.add(controller);
    const opening = (async () => {
      const lm = this._getLanguageModelApi();
      if (!lm || typeof lm.create !== 'function') return null;
      const avail = await this.checkAvailability();
      if (avail !== 'available' || this._destroyed || !this._enabled || gen !== this._sessionGen) return null;
      if (this._sessionLang !== this._resolvedModelLang && (this._baseSession || this._modeSessions.size > 0)) {
        this._destroyBaseSession();
      }
      const modelLang = this._resolvedModelLang;
      const activeGen = this._sessionGen;
      let session: LocalLanguageModelSession | null = null;
      try {
        session = await lm.create({
          ...buildModelIoOptions(modelLang),
          samplingMode: mode,
          signal,
          initialPrompts: [{ role: 'system', content: this._getSystemPrompt() }],
        });
      } catch {
        if (signal.aborted) return null;
        session = await this._ensureReadyBaseSession(signal);
      }
      if (!session) return null;
      if (this._destroyed || !this._enabled || activeGen !== this._sessionGen) {
        if (session !== this._baseSession) {
          try {
            session.destroy?.();
          } catch {}
        }
        return null;
      }
      this._sessionLang = modelLang;
      this._modeSessions.set(mode, session);
      return session;
    })();
    // Not only create(): availability() can stay unanswered too, and it takes no signal.
    const promise = untilAborted(opening, signal);
    this._modeSessionPromises.set(mode, promise);
    try {
      return await promise;
    } finally {
      this._activeControllers.delete(controller);
      // After a release this slot may already belong to a newer request.
      if (this._modeSessionPromises.get(mode) === promise) this._modeSessionPromises.delete(mode);
    }
  }

  private async _withPromptSession<T>(
    baseSession: LocalLanguageModelSession,
    signal: AbortSignal,
    fn: (session: LocalLanguageModelSession) => Promise<T>
  ): Promise<T> {
    if (typeof baseSession.clone === 'function') {
      const cloned = await baseSession.clone({ signal });
      try {
        return await fn(cloned);
      } finally {
        try {
          cloned?.destroy?.();
        } catch {}
      }
    }
    const prev = this._sessionPromptLocks.get(baseSession) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(
      () => next,
      () => next
    );
    this._sessionPromptLocks.set(baseSession, tail);
    await prev;
    try {
      if (signal.aborted || this._destroyed || !this._enabled) {
        throw signal.reason instanceof Error ? signal.reason : new Error(t('ai.error.aborted', undefined, 'Aborted'));
      }
      return await fn(baseSession);
    } finally {
      release();
      if (this._sessionPromptLocks.get(baseSession) === tail) {
        this._sessionPromptLocks.delete(baseSession);
      }
    }
  }

  _trackAbortSignal(timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController();
    this._activeControllers.add(controller);
    const timer = setTimeout(
      () => controller.abort(new Error(t('ai.error.timeout', undefined, 'AI request timed out'))),
      timeoutMs
    );
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer);
        this._activeControllers.delete(controller);
      },
    };
  }

  /**
   * Generate dynamic or fallback faction banter with per-faction/speaker cooldowns (>= 35s default)
   * and burst-overflow suppression when concurrent AI banter hits `MAX_INFLIGHT_BANTER`.
   */
  async generateFactionBanter({
    faction = 'ironbloom',
    event = 'generic',
    context = {},
    bypassCooldown = false,
  }: {
    faction?: string;
    event?: string;
    context?: BanterContext;
    bypassCooldown?: boolean;
  } = {}): Promise<BanterResult> {
    const factionId = normalizeFactionId(faction);
    const eventKey = normalizeEventKey(event);
    const rotKey = `${factionId}:${eventKey}`;
    const now = this._now();

    if (!bypassCooldown && this._banterCooldownMs > 0) {
      const lastAt = this._cooldowns.get(factionId);
      if (lastAt !== undefined && now - lastAt < this._banterCooldownMs) {
        return {
          text: null,
          faction: factionId,
          event: eventKey,
          source: 'cooldown',
          suppressed: true,
        };
      }
    }

    if (this._inflightBanter >= MAX_INFLIGHT_BANTER) {
      return {
        text: null,
        faction: factionId,
        event: eventKey,
        source: 'cooldown',
        suppressed: true,
      };
    }

    // Reserve per-speaker cooldown timestamp immediately to prevent concurrent burst spam
    this._cooldowns.set(factionId, now);

    const staticBank = STATIC_BANTER_BANK[factionId] || STATIC_BANTER_BANK.ironbloom;
    const resolvedEventKey = staticBank[eventKey] ? eventKey : 'generic';
    const lines = staticBank[resolvedEventKey];
    const rotIdx = this._banterRotation.get(rotKey) ?? 0;
    this._banterRotation.set(rotKey, rotIdx + 1);
    const lineIdx = rotIdx % lines.length;
    const fallbackText = sanitizePlainText(
      formatStaticBanter(factionId, resolvedEventKey, lineIdx, lines[lineIdx], context),
      200
    );

    if (this._destroyed || !this._enabled) {
      return {
        text: fallbackText,
        faction: factionId,
        event: eventKey,
        source: 'fallback',
        suppressed: false,
      };
    }

    this._inflightBanter++;
    const { signal, cleanup } = this._trackAbortSignal(this._promptTimeoutMs);
    try {
      const baseSession = await this._ensureModeSession('creative');
      if (!baseSession) {
        return {
          text: fallbackText,
          faction: factionId,
          event: eventKey,
          source: 'fallback',
          suppressed: false,
        };
      }
      const persona = FACTION_AI_PERSONAS[factionId];
      const ctxSummary = sanitizePlainText(JSON.stringify(context || {}), 220);
      const prompt = t(
        'ai.prompt.banter',
        { primer: persona.primer, event: eventKey, context: ctxSummary, maxLen: AI_COPY_SLOT_LIMITS.banterText },
        '{primer}\nEvent: {event}. Context: {context}.\nReturn JSON {"text": "..."} with a 1-2 sentence in-character tactical radio transmission (max {maxLen} chars, plain text, no HTML).'
      );
      const raw = await this._withPromptSession(baseSession, signal, (session) =>
        session.prompt(prompt, {
          responseConstraint: BANTER_JSON_SCHEMA,
          signal,
        })
      );
      let extracted = '';
      if (typeof raw === 'string' && raw.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { text?: unknown };
          if (typeof parsed?.text === 'string') {
            extracted = parsed.text;
          }
        } catch {
          extracted = raw;
        }
      } else if (typeof raw === 'string') {
        extracted = raw;
      } else if (raw && typeof raw === 'object' && typeof (raw as { text?: unknown }).text === 'string') {
        extracted = String((raw as { text?: unknown }).text);
      }
      const text = sanitizePlainText(extracted, AI_COPY_SLOT_LIMITS.banterText);
      if (text) {
        return {
          text,
          faction: factionId,
          event: eventKey,
          source: 'ai',
          suppressed: false,
        };
      }
    } catch {
      // Fall back cleanly to static line
    } finally {
      cleanup();
      this._inflightBanter = Math.max(0, this._inflightBanter - 1);
    }

    return {
      text: fallbackText,
      faction: factionId,
      event: eventKey,
      source: 'fallback',
      suppressed: false,
    };
  }

  /**
   * Generate async JSON-constrained Orbital Tactical Debrief with deterministic fallback.
   */
  async generateOrbitalDebrief(matchSummary: MatchSummaryInput = {}): Promise<OrbitalDebrief> {
    const fallback = buildDeterministicOrbitalDebrief(matchSummary);
    if (this._destroyed || !this._enabled) {
      return fallback;
    }

    const baseSession = await this._ensureModeSession('predictable');
    if (!baseSession) {
      return fallback;
    }

    const { signal, cleanup } = this._trackAbortSignal(this._debriefTimeoutMs);
    try {
      const factionId = normalizeFactionId(matchSummary.faction);
      const persona = FACTION_AI_PERSONAS[factionId];
      const stats = matchSummary.stats && typeof matchSummary.stats === 'object' ? matchSummary.stats : matchSummary;
      const durationSec = Math.max(
        0,
        Number(matchSummary.durationSec ?? matchSummary.duration ?? stats.durationSec ?? stats.duration ?? 0)
      );
      const reasonLabel = sanitizePlainText(matchSummary.victoryReason || matchSummary.reason || '', 80);
      const opponentSummary = sanitizePlainText(summarizeOpponents(matchSummary), 160);
      // Named fields, not a truncated dump: every count reaches the model, and only the places that
      // have counts (top six) are named.
      const num = (v: unknown): number => Math.max(0, Math.round(Number(v ?? 0)) || 0);
      const mapLabel = sanitizePlainText(matchSummary.mapName || '', 40);
      const placeLines = (Array.isArray(matchSummary.placeKillCounts) ? matchSummary.placeKillCounts : [])
        .filter((e) => e && typeof e.placeName === 'string' && e.placeName.trim())
        .slice(0, 6)
        .map((e) =>
          t(
            'ai.prompt.debrief.placeEntry',
            { placeName: sanitizePlainText(e.placeName, 40), kills: num(e.kills), losses: num(e.losses) },
            '{placeName}: {kills} enemy losses seen, {losses} own losses'
          )
        );
      const outcomeWord = matchSummary.victory
        ? t('ai.prompt.debrief.outcomeVictory', undefined, 'victory')
        : t('ai.prompt.debrief.outcomeDefeat', undefined, 'defeat');
      const mapClause = mapLabel ? t('ai.prompt.debrief.onMap', { mapName: mapLabel }, ' on {mapName}') : '';
      const prompt = [
        `${persona.primer}`,
        t(
          'ai.prompt.debrief.intro',
          undefined,
          'Analyze this completed RTS match and produce a concise Orbital Tactical Debrief JSON.'
        ),
        t(
          'ai.prompt.debrief.outcome',
          { outcome: outcomeWord, mapClause, mins: Math.round(durationSec / 60) },
          'Outcome: {outcome}{mapClause} after {mins} min.'
        ),
        t(
          'ai.prompt.debrief.stats',
          {
            enemiesDestroyed: num(stats.enemiesDestroyed),
            unitsLost: num(stats.unitsLost),
            unitsTrained: num(stats.unitsTrained),
            buildingsBuilt: num(stats.buildingsBuilt),
            creditsHarvested: num(stats.creditsHarvested),
          },
          'Stats: {enemiesDestroyed} enemies destroyed, {unitsLost} units lost, {unitsTrained} units trained, {buildingsBuilt} buildings built, {creditsHarvested} credits harvested.'
        ),
        placeLines.length > 0
          ? t('ai.prompt.debrief.fightingByPlace', { places: placeLines.join('; ') }, 'Fighting by place: {places}.')
          : '',
        reasonLabel
          ? t('ai.prompt.debrief.reason', { reason: reasonLabel }, 'Victory condition / reason: {reason}.')
          : '',
        opponentSummary
          ? t('ai.prompt.debrief.opponents', { opponents: opponentSummary }, 'Opponents faced: {opponents}.')
          : '',
        t(
          'ai.prompt.debrief.requirements',
          {
            headlineBudget: DEBRIEF_PROMPT_BUDGETS.headline,
            turningPointBudget: DEBRIEF_PROMPT_BUDGETS.turningPoint,
            listItemBudget: DEBRIEF_PROMPT_BUDGETS.listItem,
            signoffBudget: DEBRIEF_PROMPT_BUDGETS.signoff,
          },
          'Requirements: plain text only (no HTML), tacticalGrade S/A/B/C/D, a headline under {headlineBudget} characters, a turningPoint of 1-2 complete sentences under {turningPointBudget} characters referencing the outcome, the opponents and at most two of the places above when given (name no other place), 2-3 strengths and 2 improvements of one complete sentence under {listItemBudget} characters each, and a commanderSignoff under {signoffBudget} characters.'
        ),
      ]
        .filter(Boolean)
        .join('\n');

      const raw = await this._withPromptSession(baseSession, signal, (session) =>
        session.prompt(prompt, {
          responseConstraint: DEBRIEF_JSON_SCHEMA,
          signal,
        })
      );

      const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        // A slot the length cap cut short is repaired to a full sentence or replaced by deterministic copy.
        const headline =
          finishGeneratedLabel(parsed.headline, AI_COPY_SLOT_LIMITS.debriefHeadline) || fallback.headline;
        const tacticalGrade =
          typeof parsed.tacticalGrade === 'string' && VALID_GRADES.has(parsed.tacticalGrade)
            ? parsed.tacticalGrade
            : fallback.tacticalGrade;
        const turningPoint =
          finishGeneratedSentence(parsed.turningPoint, AI_COPY_SLOT_LIMITS.debriefTurningPoint) ||
          fallback.turningPoint;
        const strengths = Array.isArray(parsed.strengths)
          ? parsed.strengths
              .map((s: unknown) => finishGeneratedSentence(s, AI_COPY_SLOT_LIMITS.debriefStrength))
              .filter(Boolean)
              .slice(0, 3)
          : [];
        const improvements = Array.isArray(parsed.improvements)
          ? parsed.improvements
              .map((s: unknown) => finishGeneratedSentence(s, AI_COPY_SLOT_LIMITS.debriefImprovement))
              .filter(Boolean)
              .slice(0, 3)
          : [];
        const commanderSignoff =
          finishGeneratedLabel(parsed.commanderSignoff, AI_COPY_SLOT_LIMITS.debriefSignoff) ||
          fallback.commanderSignoff;

        if (strengths.length > 0 && improvements.length > 0) {
          return {
            headline,
            tacticalGrade,
            turningPoint,
            strengths,
            improvements,
            commanderSignoff,
            source: 'ai',
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic debrief
    } finally {
      cleanup();
    }

    return fallback;
  }

  async _runWithModeSession<T>(
    mode: SamplingMode,
    timeoutMs: number,
    fallback: T,
    task: (baseSession: LocalLanguageModelSession, signal: AbortSignal) => Promise<T | null | undefined>
  ): Promise<T> {
    if (this._destroyed || !this._enabled) {
      return fallback;
    }

    const baseSession = await this._ensureModeSession(mode);
    if (!baseSession) {
      return fallback;
    }

    const { signal, cleanup } = this._trackAbortSignal(timeoutMs);
    try {
      const result = await task(baseSession, signal);
      if (result != null) return result;
    } catch {
      // Fall back cleanly to deterministic output
    } finally {
      cleanup();
    }

    return fallback;
  }

  /**
   * Generate a punchy in-world cyberpunk orbital broadcast headline for the Sector News Ticker
   * signage banner, optionally enriched via an already-ready on-device Chrome `LanguageModel`.
   */
  async generateSectorTickerHeadline(context: SectorTickerContext = {}): Promise<SectorTickerResult> {
    const fallback = buildDeterministicSectorHeadline(context);
    return this._runWithModeSession(
      'creative',
      Math.min(this._promptTimeoutMs || 3500, 3500),
      fallback,
      async (baseSession, signal) => {
        const sector = sanitizePlainText(context.mapName || context.mapId || 'SECTOR 07', 28);
        const factionId = normalizeFactionId(context.faction);
        const districtNames = (Array.isArray(context.districtNames) ? context.districtNames : [])
          .map((d) => sanitizePlainText(d, 24))
          .filter(Boolean)
          .slice(0, 4);
        const landmarkNames = (Array.isArray(context.landmarkNames) ? context.landmarkNames : [])
          .map((l) => sanitizePlainText(l, 24))
          .filter(Boolean)
          .slice(0, 4);
        const compactCtx = sanitizePlainText(
          JSON.stringify({
            sector,
            themeId: context.themeId || undefined,
            signTone: context.signTone || undefined,
            faction: factionId,
            districtNames,
            landmarkNames,
            matchTimeSec: Math.round(Number(context.matchTimeSec ?? 0)),
            credits: Math.round(Number(context.credits ?? 0)),
            alloy: Math.round(Number(context.alloy ?? 0)),
            activeDisaster: context.activeDisaster || null,
            superweaponPct: Math.round(Number(context.superweaponPct ?? 0)),
            intactBridges: context.intactBridges ?? context.bridgeCount ?? 0,
            tunnelCount: context.tunnelCount ?? 0,
          }),
          420
        );
        const prompt = [
          t(
            'ai.prompt.ticker',
            { maxLen: AI_COPY_SLOT_LIMITS.tickerHeadline },
            'Write ONE cyberpunk orbital news ticker headline referencing real districtNames/landmarkNames (plain text JSON {"headline": "..."}, max {maxLen} chars) based on:'
          ),
          compactCtx,
        ].join('\n');
        const raw = await this._withPromptSession(baseSession, signal, (session) =>
          session.prompt(prompt, {
            responseConstraint: TICKER_JSON_SCHEMA,
            signal,
          })
        );
        let extracted = '';
        if (typeof raw === 'string' && raw.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(raw) as { headline?: unknown };
            if (typeof parsed?.headline === 'string') extracted = parsed.headline;
          } catch {
            extracted = raw;
          }
        } else if (typeof raw === 'string') {
          extracted = raw;
        } else if (raw && typeof raw === 'object' && typeof (raw as { headline?: unknown }).headline === 'string') {
          extracted = String((raw as { headline?: unknown }).headline);
        }
        const cleaned = sanitizePlainText(extracted, AI_COPY_SLOT_LIMITS.tickerHeadline)
          .replace(/^["'`]+|["'`]+$/g, '')
          .toUpperCase();
        if (cleaned.length >= 12) {
          return {
            headline: cleaned,
            source: 'ai',
          };
        }
        return null;
      }
    );
  }

  /**
   * Generate match signage copy (ticker lines, ad slogans, shop names, and per-site lore polish)
   * in ONE constrained batch call behind match-start user activation, falling back cleanly per theme.
   */
  async generateMatchSignageCopyBatch(input: MatchSignageCopyBatchInput = {}): Promise<MatchSignageCopyBatchResult> {
    const fallback = buildDeterministicMatchSignageCopy(input);
    return this._runWithModeSession(
      'creative',
      Math.max(this._promptTimeoutMs, 6_000),
      fallback,
      async (baseSession, signal) => {
        const sites = (Array.isArray(input.sites) ? input.sites : []).slice(0, 6).map((s) => ({
          name: sanitizePlainText(s.name, 40),
          zone: s.zone || 'open_flats',
          authoredLore: sanitizePlainText(s.authoredLore || '', 90),
        }));
        const compactInput = sanitizePlainText(
          JSON.stringify({
            mapName: input.mapName || input.mapId || 'Contested Sector',
            themeId: input.themeId || 'default',
            signTone: fallback.themeTone,
            faction: normalizeFactionId(input.faction),
            districtNames: (input.districtNames || []).slice(0, 6),
            landmarkNames: (input.landmarkNames || []).slice(0, 8),
            sites,
          }),
          900
        );
        const prompt = [
          t(
            'ai.prompt.signageBatch.line1',
            undefined,
            'Generate grounded cyberpunk street/orbital signage copy for this RTS map in ONE JSON batch.'
          ),
          t(
            'ai.prompt.signageBatch.line2',
            undefined,
            'Ground tickerLines, adSlogans, shopNames, and siteLore in the provided districtNames, landmarkNames, and site names.'
          ),
          t(
            'ai.prompt.signageBatch.line3',
            {
              tickerMax: AI_COPY_SLOT_LIMITS.tickerHeadline,
              adMax: AI_COPY_SLOT_LIMITS.adSlogan,
              shopMax: AI_COPY_SLOT_LIMITS.shopName,
              loreMax: AI_COPY_SLOT_LIMITS.siteLore,
            },
            'Max lengths: tickerLines <= {tickerMax}, adSlogans <= {adMax}, shopNames <= {shopMax}, siteLore.lore <= {loreMax}. Plain text only.'
          ),
          compactInput,
        ].join('\n');

        const raw = await this._withPromptSession(baseSession, signal, (session) =>
          session.prompt(prompt, {
            responseConstraint: SIGNAGE_BATCH_JSON_SCHEMA,
            signal,
          })
        );
        const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
          tickerLines?: unknown[];
          adSlogans?: unknown[];
          shopNames?: unknown[];
          siteLore?: Array<{ siteName?: unknown; lore?: unknown }>;
        } | null;

        if (parsed && typeof parsed === 'object') {
          const tickerLines = Array.isArray(parsed.tickerLines)
            ? parsed.tickerLines
                .map((s) => sanitizePlainText(s, AI_COPY_SLOT_LIMITS.tickerHeadline).toUpperCase())
                .filter(Boolean)
                .slice(0, 4)
            : [];
          const adSlogans = Array.isArray(parsed.adSlogans)
            ? parsed.adSlogans
                .map((s) => sanitizePlainText(s, AI_COPY_SLOT_LIMITS.adSlogan).toUpperCase())
                .filter(Boolean)
                .slice(0, 4)
            : [];
          const shopNames = Array.isArray(parsed.shopNames)
            ? parsed.shopNames
                .map((s) => sanitizePlainText(s, AI_COPY_SLOT_LIMITS.shopName).toUpperCase())
                .filter(Boolean)
                .slice(0, 4)
            : [];

          // Model lore only, and only for sites that were sent: the model must not name new places.
          const siteLore: Record<string, string> = {};
          const inputSites = Array.isArray(input.sites) ? input.sites : [];
          if (Array.isArray(parsed.siteLore)) {
            for (const entry of parsed.siteLore) {
              if (!entry || typeof entry !== 'object') continue;
              const sName = sanitizePlainText(entry.siteName, 48);
              const lore = sanitizePlainText(entry.lore, AI_COPY_SLOT_LIMITS.siteLore);
              if (!sName || !lore) continue;
              const matched = inputSites.find(
                (s) => s.name.trim().toLowerCase() === sName.toLowerCase() || s.id === sName
              );
              if (!matched) continue;
              if (matched.id) siteLore[matched.id] = lore;
              siteLore[matched.name] = lore;
            }
          }

          if (tickerLines.length > 0 || adSlogans.length > 0 || shopNames.length > 0) {
            return {
              tickerLines: tickerLines.length > 0 ? tickerLines : fallback.tickerLines,
              adSlogans: adSlogans.length > 0 ? adSlogans : fallback.adSlogans,
              shopNames: shopNames.length > 0 ? shopNames : fallback.shopNames,
              siteLore,
              themeTone: fallback.themeTone,
              source: 'ai',
            };
          }
        }
        return null;
      }
    );
  }

  /**
   * Zero-backend P2P chat translation via `LanguageDetector` + `Translator`.
   * Returns `{ translated: string | null, sourceLang: string | null, targetLang?: string, original: string }`.
   */
  async detectAndTranslate(text: string, targetLang: string = getContentLocale()): Promise<TranslationResult> {
    const original = sanitizePlainText(text, 400);
    if (!original || this._destroyed || !this._enabled) {
      return { translated: null, sourceLang: null, original };
    }

    const detectorApi = this._getLanguageDetectorApi();
    const translatorApi = this._getTranslatorApi();
    if (!detectorApi || typeof detectorApi.create !== 'function') {
      return { translated: null, sourceLang: null, original };
    }

    const normTarget = normalizeLangTag(targetLang);
    const targetBase = baseLangCode(normTarget);
    const { signal, cleanup } = this._trackAbortSignal(this._translateTimeoutMs);

    try {
      if (typeof detectorApi.availability === 'function') {
        const detAvail = await detectorApi.availability();
        if (detAvail !== 'available') {
          return { translated: null, sourceLang: null, original };
        }
      }

      const detector = await this._getOrCreateDetector(detectorApi, signal);
      if (!detector) {
        return { translated: null, sourceLang: null, original };
      }

      const detections = await detector.detect(original, { signal });
      const top = Array.isArray(detections) && detections.length > 0 ? detections[0] : null;
      const detectedLang = top?.detectedLanguage ? normalizeLangTag(top.detectedLanguage) : null;
      const confidence = top?.confidence;

      if (!detectedLang || detectedLang === 'und' || (typeof confidence === 'number' && confidence < 0.45)) {
        return { translated: null, sourceLang: null, original };
      }

      const sourceBase = baseLangCode(detectedLang);
      if (sourceBase === targetBase) {
        return { translated: null, sourceLang: detectedLang, original };
      }

      if (!translatorApi || typeof translatorApi.create !== 'function') {
        return { translated: null, sourceLang: detectedLang, original };
      }

      if (typeof translatorApi.availability === 'function') {
        const trAvail = await translatorApi.availability({
          sourceLanguage: sourceBase,
          targetLanguage: targetBase,
        });
        if (trAvail !== 'available') {
          return { translated: null, sourceLang: detectedLang, original };
        }
      }

      const translator = await this._getOrCreateTranslator(translatorApi, sourceBase, targetBase, signal);
      if (!translator) {
        return { translated: null, sourceLang: null, original };
      }

      const rawTranslated = await translator.translate(original, { signal });
      const translated = sanitizePlainText(rawTranslated, 400);
      if (!translated || translated === original) {
        return { translated: null, sourceLang: detectedLang, original };
      }

      return {
        translated,
        sourceLang: detectedLang,
        targetLang: normTarget,
        original,
      };
    } catch {
      return { translated: null, sourceLang: null, original };
    } finally {
      cleanup();
    }
  }

  private async _getOrCreateDetector(
    detectorApi: LocalLanguageDetectorApi,
    signal: AbortSignal
  ): Promise<LocalLanguageDetectorInstance | null> {
    if (this._detector) return this._detector;
    if (!this._detectorPromise) {
      const createDetector = detectorApi.create;
      if (typeof createDetector !== 'function') return null;
      const gen = this._sessionGen;
      this._detectorPromise = (async () => {
        try {
          const det = await createDetector.call(detectorApi, { signal });
          if (this._destroyed || !this._enabled || gen !== this._sessionGen) {
            try {
              det?.destroy?.();
            } catch {}
            return null;
          }
          this._detector = det;
          return det;
        } finally {
          this._detectorPromise = null;
        }
      })();
    }
    return this._detectorPromise;
  }

  private async _getOrCreateTranslator(
    translatorApi: LocalTranslatorApi,
    sourceBase: string,
    targetBase: string,
    signal: AbortSignal
  ): Promise<LocalTranslatorInstance | null> {
    const cacheKey = `${sourceBase}->${targetBase}`;
    const cached = this._translators.get(cacheKey);
    if (cached) return cached;
    let pending = this._translatorPromises.get(cacheKey);
    if (!pending) {
      const createTranslator = translatorApi.create;
      if (typeof createTranslator !== 'function') return null;
      const gen = this._sessionGen;
      pending = (async () => {
        try {
          const tr = await createTranslator.call(translatorApi, {
            sourceLanguage: sourceBase,
            targetLanguage: targetBase,
            signal,
          });
          if (this._destroyed || !this._enabled || gen !== this._sessionGen) {
            try {
              tr?.destroy?.();
            } catch {}
            return null;
          }
          this._translators.set(cacheKey, tr);
          return tr;
        } finally {
          this._translatorPromises.delete(cacheKey);
        }
      })();
      this._translatorPromises.set(cacheKey, pending);
    }
    return pending;
  }

  _destroyBaseSession(): void {
    this._sessionGen++;
    for (const session of this._modeSessions.values()) {
      if (session === this._baseSession) continue;
      try {
        session.destroy?.();
      } catch {}
    }
    this._modeSessions.clear();
    this._modeSessionPromises.clear();
    if (this._baseSession) {
      try {
        this._baseSession.destroy?.();
      } catch {}
      this._baseSession = null;
    }
    this._baseSessionPromise = null;
  }

  _destroySessionsOnly(): void {
    for (const ctrl of this._activeControllers) {
      try {
        ctrl.abort();
      } catch {}
    }
    this._activeControllers.clear();
    this._destroyBaseSession();

    this._detectorPromise = null;
    if (this._detector) {
      try {
        this._detector.destroy?.();
      } catch {}
      this._detector = null;
    }

    this._translatorPromises.clear();
    for (const translator of this._translators.values()) {
      try {
        translator?.destroy?.();
      } catch {}
    }
    this._translators.clear();
  }

  /**
   * Release cached on-device AI sessions (`LanguageModel`, `LanguageDetector`, `Translator`)
   * without permanently marking this manager as destroyed.
   */
  releaseSessions(): void {
    this._destroySessionsOnly();
  }

  destroy(): void {
    this._destroyed = true;
    this._downloading = false;
    this._destroySessionsOnly();
    this._cooldowns.clear();
    this._banterRotation.clear();
  }
}

/**
 * Convenience helper for generating a Sector News Ticker headline using an optional
 * `LocalAiManager` instance or deterministic orbital templates.
 */
export async function generateSectorTickerHeadline(
  context: SectorTickerContext = {},
  manager?: LocalAiManager | null
): Promise<SectorTickerResult> {
  if (manager) {
    return manager.generateSectorTickerHeadline(context);
  }
  return buildDeterministicSectorHeadline(context);
}
