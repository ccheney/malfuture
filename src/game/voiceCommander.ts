/**
 * On-Device Voice Commander for MALFUTURE (Issue #14).
 * - Wraps Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with
 *   `processLocally = true` (when supported) and `SpeechRecognitionPhrase`
 *   command biasing so zero audio/transcripts leave the player's machine.
 * - Exposes a pure, deterministic `parseVoiceCommand(transcript)` helper for
 *   tactical RTS command parsing (selection, camera, build, train, powers, system)
 *   across all supported locales.
 * - Handles unavailable APIs, missing local language packs, and permission
 *   denials gracefully with zero thrown errors.
 */

import { FACTION_LORE, PLAYABLE_FACTIONS, type LoreEntry } from './factionLore.js';
import { getContentLocale, getSpeechLangTag, hasKey, interpolateMessage, t } from '../i18n/format.js';
import { normalizeLocaleTag } from '../i18n/negotiate.js';
import type { SupportedLocale } from '../i18n/types.js';
import {
  VOICE_GRAMMARS,
  getSpeechBiasingPhrases,
  getVoiceGrammar,
  type VoiceAliasRow,
  type VoiceBiasingPhrase,
  type VoiceLocaleGrammar,
} from '../i18n/voiceGrammar.js';

export const SPEECH_BIASING_PHRASES: readonly VoiceBiasingPhrase[] = VOICE_GRAMMARS.en.biasingPhrases;

const CJK_NO_SPACE_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL_RE = /\p{Script=Hangul}/u;
const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;

function escapeRegex(s: string): string {
  return s.replace(ESCAPE_RE, '\\$&');
}

function normalizeFullwidthDigits(raw: string): string {
  return raw.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

function normalizeAliasPhrase(raw: string): string {
  return normalizeFullwidthDigits(raw)
    .toLowerCase()
    .replaceAll(/[-_/]+/g, ' ')
    .replaceAll(/[^\p{L}\p{N}\s]/gu, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

const phraseRegExpCache = new Map<string, RegExp>();

function phraseRegExp(phrase: string, spaceFree = false): RegExp {
  const key = `${spaceFree ? '1' : '0'}:${phrase}`;
  const cached = phraseRegExpCache.get(key);
  if (cached) return cached;
  const escaped = escapeRegex(phrase);
  let re: RegExp;
  if (spaceFree || CJK_NO_SPACE_RE.test(phrase)) {
    re = new RegExp(escaped.replaceAll(/\s+/g, '\\s*'), 'u');
  } else if (HANGUL_RE.test(phrase)) {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped.replaceAll(/\s+/g, '\\s+')}`, 'u');
  } else {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped.replaceAll(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'u');
  }
  phraseRegExpCache.set(key, re);
  return re;
}

function buildPhraseListRegExp(phrases: readonly string[], spaceFree: boolean): RegExp | null {
  const unique = [...new Set(phrases.map((p) => normalizeAliasPhrase(p)).filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );
  if (unique.length === 0) return null;
  const parts = unique.map((p) => {
    const escaped = escapeRegex(p);
    if (spaceFree || CJK_NO_SPACE_RE.test(p)) {
      return escaped.replaceAll(/\s+/g, '\\s*');
    }
    if (HANGUL_RE.test(p)) {
      return `(?<![\\p{L}\\p{N}])${escaped.replaceAll(/\s+/g, '\\s+')}`;
    }
    return `(?<![\\p{L}\\p{N}])${escaped.replaceAll(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`;
  });
  return new RegExp(`(?:${parts.join('|')})`, 'u');
}

const EN_GENERIC_ALIAS_PHRASES: readonly string[] = [
  ...VOICE_GRAMMARS.en.buildingAliases,
  ...VOICE_GRAMMARS.en.unitAliases,
  ...VOICE_GRAMMARS.en.powerAliases,
].map((row) => row[0]);

function isInsideGenericAlias(phrase: string, genericPhrases: readonly string[], spaceFree: boolean): boolean {
  const re = phraseRegExp(phrase, spaceFree);
  return genericPhrases.some((generic) => re.test(generic));
}

function buildLoreAliasList(
  category: 'buildings' | 'units' | 'powers',
  locale: SupportedLocale,
  genericPhrases: readonly string[]
): readonly VoiceAliasRow[] {
  const targets = new Map<string, { id: string; label: string } | 'shared'>();
  const catalogCategory = { buildings: 'building', units: 'unit', powers: 'power' }[category];
  const localized = locale !== 'en' && locale === getContentLocale();
  const add = (phrase: string, id: string, label: string) => {
    const clean = normalizeAliasPhrase(phrase);
    const isCjkOrHangul = CJK_NO_SPACE_RE.test(clean) || HANGUL_RE.test(clean);
    const minLen = isCjkOrHangul ? 2 : 3;
    if (clean.length < minLen || isInsideGenericAlias(clean, genericPhrases, isCjkOrHangul)) return;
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

      if (localized) {
        const nameKey = `lore.${fid}.${catalogCategory}.${id}.name`;
        const shortKey = `lore.${fid}.${catalogCategory}.${id}.short`;
        const locName = hasKey(nameKey) ? t(nameKey) : '';
        const locShort = hasKey(shortKey) ? t(shortKey) : '';
        if (locName && locName !== entry.name) {
          add(locName, id, locName);
          const locWords = normalizeAliasPhrase(locName).split(' ');
          if (locWords.length >= 3) add(locWords.slice(-2).join(' '), id, locName);
        }
        if (locShort && locShort !== entry.short) {
          add(locShort, id, locName || entry.name);
        }
      }
    }
  }
  const rows: VoiceAliasRow[] = [];
  for (const [phrase, target] of targets) {
    if (target !== 'shared') rows.push([phrase, target.id, target.label]);
  }
  rows.sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1));
  return Object.freeze(rows);
}

interface CompiledGrammar {
  readonly locale: SupportedLocale;
  readonly spaceFree: boolean;
  readonly active: VoiceLocaleGrammar;
  readonly grammars: readonly VoiceLocaleGrammar[];
  readonly numberEntries: ReadonlyArray<readonly [string, number]>;
  readonly wakeSpaceRe: RegExp | null;
  readonly wakeNoSpaceRe: RegExp | null;
  readonly powerVerbRe: RegExp;
  readonly buildVerbRe: RegExp;
  readonly trainVerbRe: RegExp;
  readonly sharedProdVerbRe: RegExp;
  readonly explicitBuildVerbRe: RegExp;
  readonly buildOrSharedVerbRe: RegExp;
  readonly superweaponLaunchRe: RegExp;
  readonly superweaponNounRe: RegExp;
  readonly upgradeVerbRe: RegExp;
  readonly yardNounRe: RegExp;
  readonly cancelVerbRe: RegExp;
  readonly buildNounRe: RegExp;
  readonly groupNounRe: RegExp;
  readonly cameraVerbRe: RegExp;
  readonly baseNounRe: RegExp;
  readonly alertNounRe: RegExp;
  readonly bookmarkNounRe: RegExp;
  readonly buildingAliases: readonly VoiceAliasRow[];
  readonly artilleryBuildingAliases: readonly VoiceAliasRow[];
  readonly buildOnlyBuildingAliases: readonly VoiceAliasRow[];
  readonly unitAliases: readonly VoiceAliasRow[];
  readonly powerAliases: readonly VoiceAliasRow[];
  readonly loreBuildings: readonly VoiceAliasRow[];
  readonly loreUnits: readonly VoiceAliasRow[];
  readonly lorePowers: readonly VoiceAliasRow[];
}

function mergeAliasRows(lists: ReadonlyArray<readonly VoiceAliasRow[]>): readonly VoiceAliasRow[] {
  const seen = new Set<string>();
  const out: VoiceAliasRow[] = [];
  for (const list of lists) {
    for (const row of list) {
      const key = normalizeAliasPhrase(row[0]);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push([key, row[1], row[2]]);
    }
  }
  return Object.freeze(out);
}

const compiledGrammarCache = new Map<SupportedLocale, CompiledGrammar>();

function compileGrammar(locale: SupportedLocale): CompiledGrammar {
  const cached = compiledGrammarCache.get(locale);
  if (cached) return cached;

  const active = getVoiceGrammar(locale);
  const grammars: readonly VoiceLocaleGrammar[] = locale === 'en' ? [active] : [active, VOICE_GRAMMARS.en];
  const spaceFree = active.spaceFree;

  const collect = (pick: (g: VoiceLocaleGrammar) => readonly string[]): string[] =>
    grammars.flatMap((g) => [...pick(g)]);

  const numberMap = new Map<string, number>();
  for (const g of grammars) {
    for (const [word, val] of Object.entries(g.numberWords)) {
      if (!numberMap.has(word)) numberMap.set(word, val);
    }
  }
  const numberEntries = [...numberMap.entries()].sort((a, b) => b[0].length - a[0].length);

  const wakeWords = collect((g) => g.verbs.wakeWords);
  const spaceWake = wakeWords.filter((w) => !CJK_NO_SPACE_RE.test(w)).map((w) => escapeRegex(normalizeAliasPhrase(w)));
  const cjkWake = wakeWords.filter((w) => CJK_NO_SPACE_RE.test(w)).map((w) => escapeRegex(normalizeAliasPhrase(w)));

  const buildVerbs = collect((g) => g.verbs.build);
  const sharedProdVerbs = collect((g) => g.verbs.sharedProd);
  const explicitBuildVerbs = [...buildVerbs, ...sharedProdVerbs.filter((v) => v !== 'queue')];

  const buildingAliases = mergeAliasRows(grammars.map((g) => g.buildingAliases));
  const artilleryBuildingAliases = mergeAliasRows(grammars.map((g) => g.artilleryBuildingAliases));
  const buildOnlyBuildingAliases = mergeAliasRows(grammars.map((g) => g.buildOnlyBuildingAliases));
  const unitAliases = mergeAliasRows(grammars.map((g) => g.unitAliases));
  const powerAliases = mergeAliasRows(grammars.map((g) => g.powerAliases));

  const genericPhrases =
    locale === 'en'
      ? EN_GENERIC_ALIAS_PHRASES
      : [...buildingAliases, ...unitAliases, ...powerAliases].map((row) => row[0]);

  const compiled: CompiledGrammar = Object.freeze({
    locale,
    spaceFree,
    active,
    grammars,
    numberEntries,
    wakeSpaceRe: spaceWake.length > 0 ? new RegExp(`^(?:(?:${spaceWake.join('|')})\\s+)+`, 'u') : null,
    wakeNoSpaceRe: cjkWake.length > 0 ? new RegExp(`^(?:(?:${cjkWake.join('|')})\\s*)+`, 'u') : null,
    powerVerbRe: buildPhraseListRegExp(
      collect((g) => g.verbs.power),
      spaceFree
    )!,
    buildVerbRe: buildPhraseListRegExp(buildVerbs, spaceFree)!,
    trainVerbRe: buildPhraseListRegExp(
      collect((g) => g.verbs.train),
      spaceFree
    )!,
    sharedProdVerbRe: buildPhraseListRegExp(sharedProdVerbs, spaceFree)!,
    explicitBuildVerbRe: buildPhraseListRegExp(explicitBuildVerbs, spaceFree)!,
    buildOrSharedVerbRe: buildPhraseListRegExp([...buildVerbs, ...sharedProdVerbs], spaceFree)!,
    superweaponLaunchRe: buildPhraseListRegExp(
      collect((g) => g.verbs.superweaponLaunch),
      spaceFree
    )!,
    superweaponNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.superweaponNouns),
      spaceFree
    )!,
    upgradeVerbRe: buildPhraseListRegExp(
      collect((g) => g.verbs.upgrade),
      spaceFree
    )!,
    yardNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.yardNouns),
      spaceFree
    )!,
    cancelVerbRe: buildPhraseListRegExp(
      collect((g) => g.verbs.cancel),
      spaceFree
    )!,
    buildNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.buildNouns),
      spaceFree
    )!,
    groupNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.groupNouns),
      spaceFree
    )!,
    cameraVerbRe: buildPhraseListRegExp(
      collect((g) => g.verbs.cameraVerbs),
      spaceFree
    )!,
    baseNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.baseNouns),
      spaceFree
    )!,
    alertNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.alertNouns),
      spaceFree
    )!,
    bookmarkNounRe: buildPhraseListRegExp(
      collect((g) => g.verbs.bookmarkNouns),
      spaceFree
    )!,
    buildingAliases,
    artilleryBuildingAliases,
    buildOnlyBuildingAliases,
    unitAliases,
    powerAliases,
    loreBuildings: buildLoreAliasList('buildings', locale, genericPhrases),
    loreUnits: buildLoreAliasList('units', locale, genericPhrases),
    lorePowers: buildLoreAliasList('powers', locale, genericPhrases),
  });

  if (locale === 'en') {
    compiledGrammarCache.set(locale, compiled);
  }
  return compiled;
}

/**
 * First lore alias in the transcript whose category verb is spoken outside the
 * alias itself, so a name such as "Nomad Land-Train" does not supply its own
 * "train" ("attack the land train" stays no command).
 */
function findLoreMatch(
  text: string,
  loreTable: readonly VoiceAliasRow[],
  verbRe: RegExp,
  spaceFree: boolean
): { id: string; label: string; matchedPhrase: string } | null {
  for (const [phrase, id, label] of loreTable) {
    const re = phraseRegExp(phrase, spaceFree);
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

function normalizeTranscript(raw: unknown, grammar: CompiledGrammar): string {
  if (typeof raw !== 'string') return '';
  let text = normalizeAliasPhrase(raw);
  if (!text) return '';
  if (grammar.wakeNoSpaceRe) {
    text = text.replace(grammar.wakeNoSpaceRe, '').trim();
  }
  if (grammar.wakeSpaceRe) {
    text = text.replace(grammar.wakeSpaceRe, '').trim();
  }
  return text;
}

function parseSmallNumber(text: string, grammar: CompiledGrammar): number | null {
  const digitRe =
    grammar.spaceFree || grammar.locale === 'ko'
      ? /(?<![0-9])([1-9])(?![0-9])/
      : /(?<![\p{L}\p{N}])([1-9])(?![\p{L}\p{N}])/u;
  const digitMatch = text.match(digitRe);
  if (digitMatch) return Number(digitMatch[1]);

  for (const [word, val] of grammar.numberEntries) {
    if (val < 1 || val > 9) continue;
    if (phraseRegExp(word, grammar.spaceFree).test(text)) {
      return val;
    }
  }
  return null;
}

function findAliasMatch(
  text: string,
  aliasTable: readonly VoiceAliasRow[],
  spaceFree: boolean
): { id: string; label: string; matchedPhrase: string } | null {
  for (const [phrase, id, label] of aliasTable) {
    if (phraseRegExp(phrase, spaceFree).test(text)) {
      return { id, label, matchedPhrase: phrase };
    }
  }
  return null;
}

function matchesAnyPhrase(text: string, phrases: readonly string[], spaceFree: boolean): boolean {
  for (const phrase of phrases) {
    if (phraseRegExp(phrase, spaceFree).test(text)) return true;
  }
  return false;
}

function matchesAnyExactPhrase(text: string, phrases: readonly string[], spaceFree: boolean): boolean {
  const compact = spaceFree ? text.replaceAll(/\s+/g, '') : text;
  for (const phrase of phrases) {
    const norm = normalizeAliasPhrase(phrase);
    if (spaceFree ? compact === norm.replaceAll(/\s+/g, '') : text === norm) return true;
  }
  return false;
}

function matchesCommandPhrases(
  text: string,
  grammar: CompiledGrammar,
  pick: (g: VoiceLocaleGrammar) => readonly string[]
): boolean {
  for (const g of grammar.grammars) {
    if (matchesAnyPhrase(text, pick(g), g.spaceFree)) return true;
  }
  return false;
}

function matchesVerbAndNoun(text: string, verbRe: RegExp, nounRe: RegExp, orderedOnly: boolean): boolean {
  if (!orderedOnly) {
    return verbRe.test(text) && nounRe.test(text);
  }
  const vm = verbRe.exec(text);
  if (!vm) return false;
  const rest = text.slice(vm.index + vm[0].length);
  return nounRe.test(rest);
}

function localeFromSpeechLang(lang: string | undefined): SupportedLocale {
  if (lang) {
    const norm = normalizeLocaleTag(lang);
    if (norm && norm !== 'qps') return norm;
  }
  return getContentLocale();
}

/**
 * Pure, deterministic RTS voice transcript parser.
 * Maps spoken tactical commands into structured action descriptors.
 */
export function parseVoiceCommand(transcript: string, locale?: SupportedLocale): VoiceCommandResult | null {
  const activeLocale = locale ?? getContentLocale();
  const g = compileGrammar(activeLocale);
  const norm = normalizeTranscript(transcript, g);
  if (!norm) return null;

  const labels = g.active.canonicalLabels;
  const orderedOnly = activeLocale === 'en';

  // 1. Yard / construction meta actions
  if (
    matchesVerbAndNoun(norm, g.upgradeVerbRe, g.yardNounRe, orderedOnly) ||
    matchesCommandPhrases(norm, g, (gr) => gr.commands.upgradeYardPhrases)
  ) {
    return {
      action: 'upgradeYard',
      category: 'build',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: labels.upgradeYard,
    };
  }
  if (matchesVerbAndNoun(norm, g.cancelVerbRe, g.buildNounRe, orderedOnly)) {
    return {
      action: 'cancelBuild',
      category: 'build',
      params: {},
      confidence: 0.92,
      matchedText: norm,
      canonicalLabel: labels.cancelBuild,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.packOrDeployPhrases)) {
    return {
      action: 'packOrDeploy',
      category: 'tactical',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: labels.packOrDeploy,
    };
  }

  // 2. Selection & camera presets
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.selectAllArmyPhrases)) {
    return {
      action: 'selectAllArmy',
      category: 'selection',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: labels.selectAllArmy,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.findIdleHarvesterPhrases)) {
    return {
      action: 'findIdleHarvester',
      category: 'selection',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: labels.findIdleHarvester,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.findIdleCombatPhrases)) {
    return {
      action: 'findIdleCombat',
      category: 'selection',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: labels.findIdleCombat,
    };
  }
  if (g.groupNounRe.test(norm)) {
    const group = parseSmallNumber(norm, g);
    if (group !== null && group >= 1 && group <= 9) {
      return {
        action: 'selectGroup',
        category: 'selection',
        params: { group },
        confidence: 0.93,
        matchedText: norm,
        canonicalLabel: interpolateMessage(labels.selectGroup, { group }),
      };
    }
  }
  if (
    matchesVerbAndNoun(norm, g.cameraVerbRe, g.baseNounRe, orderedOnly) ||
    matchesCommandPhrases(norm, g, (gr) => gr.commands.cameraHomePhrases)
  ) {
    return {
      action: 'cameraHome',
      category: 'camera',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: labels.cameraHome,
    };
  }
  if (
    matchesVerbAndNoun(norm, g.cameraVerbRe, g.alertNounRe, orderedOnly) ||
    matchesCommandPhrases(norm, g, (gr) => gr.commands.cameraAlertPhrases)
  ) {
    return {
      action: 'cameraAlert',
      category: 'camera',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: labels.cameraAlert,
    };
  }
  if (g.bookmarkNounRe.test(norm)) {
    const slot = parseSmallNumber(norm, g);
    if (slot !== null && slot >= 1 && slot <= 4) {
      return {
        action: 'cameraBookmark',
        category: 'camera',
        params: { slot },
        confidence: 0.91,
        matchedText: norm,
        canonicalLabel: interpolateMessage(labels.cameraBookmark, { slot }),
      };
    }
  }

  // 3. Tactical unit orders
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.attackMovePhrases)) {
    return {
      action: 'attackMove',
      category: 'tactical',
      params: {},
      confidence: 0.96,
      matchedText: norm,
      canonicalLabel: labels.attackMove,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.retreatPhrases)) {
    return {
      action: 'retreat',
      category: 'tactical',
      params: {},
      confidence: 0.94,
      matchedText: norm,
      canonicalLabel: labels.retreat,
    };
  }
  const isStopExact = g.grammars.some((gr) => matchesAnyExactPhrase(norm, gr.commands.stopExactPhrases, gr.spaceFree));
  if (isStopExact || matchesCommandPhrases(norm, g, (gr) => gr.commands.stopContainsPhrases)) {
    return {
      action: 'stop',
      category: 'tactical',
      params: {},
      confidence: 0.93,
      matchedText: norm,
      canonicalLabel: labels.stop,
    };
  }

  // 4. Commander Powers (check before build so "fire superweapon" / "orbital strike" routes to power)
  const isExplicitBuildVerb = g.explicitBuildVerbRe.test(norm);
  if (!isExplicitBuildVerb) {
    const powerMatch =
      findLoreMatch(norm, g.lorePowers, g.powerVerbRe, g.spaceFree) ||
      findAliasMatch(norm, g.powerAliases, g.spaceFree);
    if (powerMatch) {
      return {
        action: 'power',
        category: 'power',
        params: { powerType: powerMatch.id },
        confidence: 0.95,
        matchedText: norm,
        canonicalLabel: interpolateMessage(labels.power, { label: powerMatch.label }),
      };
    }
    if (g.superweaponNounRe.test(norm) && g.superweaponLaunchRe.test(norm)) {
      return {
        action: 'power',
        category: 'power',
        params: { powerType: 'catalyst_strike' },
        confidence: 0.94,
        matchedText: norm,
        canonicalLabel: labels.powerCatalyst,
      };
    }
  }

  // 5. Build structures
  // Words like "make", "deploy", and "queue" match TRAIN_VERB_RE; allow them to fall through
  // to building matching when no unit matches, while strict train verbs ("train", "recruit") stay unit-only.
  const buildVerb = g.buildVerbRe.test(norm);
  const trainVerb = g.trainVerbRe.test(norm);
  const sharedProdVerb = g.sharedProdVerbRe.test(norm);
  const uMatch =
    (trainVerb ? findLoreMatch(norm, g.loreUnits, g.trainVerbRe, g.spaceFree) : null) ||
    findAliasMatch(norm, g.unitAliases, g.spaceFree);

  if (buildVerb || !trainVerb || (sharedProdVerb && !uMatch)) {
    const artilleryMatch = findAliasMatch(norm, g.artilleryBuildingAliases, g.spaceFree);
    const bMatch =
      (buildVerb || sharedProdVerb ? findLoreMatch(norm, g.loreBuildings, g.buildOrSharedVerbRe, g.spaceFree) : null) ||
      artilleryMatch ||
      findAliasMatch(norm, g.buildingAliases, g.spaceFree) ||
      (buildVerb ? findAliasMatch(norm, g.buildOnlyBuildingAliases, g.spaceFree) : null);
    if (bMatch && (buildVerb || !uMatch || Boolean(artilleryMatch))) {
      return {
        action: 'build',
        category: 'build',
        params: { buildingType: bMatch.id },
        confidence: buildVerb ? 0.95 : 0.84,
        matchedText: norm,
        canonicalLabel: interpolateMessage(labels.build, { label: bMatch.label }),
      };
    }
  }

  // 6. Train units
  if (trainVerb || !buildVerb) {
    if (uMatch) {
      // Count from the words around the name, so "K-9 Striker" or "Six-Cell Hive-Truck" is not read as a count.
      const countText = norm.replace(phraseRegExp(uMatch.matchedPhrase, g.spaceFree), ' ');
      const parsedCount = parseSmallNumber(countText, g);
      const count = parsedCount !== null ? Math.min(5, Math.max(1, parsedCount)) : 1;
      return {
        action: 'train',
        category: 'train',
        params: { unitType: uMatch.id, count },
        confidence: trainVerb ? 0.95 : 0.84,
        matchedText: norm,
        canonicalLabel:
          count > 1
            ? interpolateMessage(labels.trainMulti, { count, label: uMatch.label })
            : interpolateMessage(labels.trainSingle, { label: uMatch.label }),
      };
    }
  }

  // 7. System / game flow
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.pausePhrases)) {
    return {
      action: 'pause',
      category: 'system',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: labels.pause,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.resumePhrases)) {
    return {
      action: 'resume',
      category: 'system',
      params: {},
      confidence: 0.95,
      matchedText: norm,
      canonicalLabel: labels.resume,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.toggleMutePhrases)) {
    return {
      action: 'toggleMute',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: labels.toggleMute,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.nextTrackPhrases)) {
    return {
      action: 'nextTrack',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: labels.nextTrack,
    };
  }
  if (matchesCommandPhrases(norm, g, (gr) => gr.commands.toggleMusicPhrases)) {
    return {
      action: 'toggleMusic',
      category: 'system',
      params: {},
      confidence: 0.9,
      matchedText: norm,
      canonicalLabel: labels.toggleMusic,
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
    this.lang = typeof options.lang === 'string' && options.lang ? options.lang : getSpeechLangTag();
    this.preferLocal = options.processLocally !== false;
    this.phrases = Array.isArray(options.phrases)
      ? options.phrases
      : getSpeechBiasingPhrases(localeFromSpeechLang(this.lang));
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
        const parseLocale = localeFromSpeechLang(this.lang);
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
            const parsed = parseVoiceCommand(transcript, parseLocale);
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
