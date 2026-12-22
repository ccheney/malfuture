/**
 * Lobby mode briefs: what each game mode is, how it is won and lost, and what each
 * mode setting does at its selected value. Display text only; every number comes from
 * the mode config tables or the sim constants at call time, so the lobby never states
 * a rule the sim does not run.
 */

import { getLocalizedModeDesc, getLocalizedModeName } from '../i18n/catalogFormat.js';
import { formatList, formatNumber, getContentLocale, t, tPlural } from '../i18n/format.js';
import {
  GAUNTLET_LOADOUTS,
  MONOLITH_SIEGE_CONFIG,
  NOMADIC_PROTOCOL_CONFIG,
  SIEGE_PROTOCOL_CONFIG,
  SUPERWEAPON_RACE_CONFIG,
  UNITS,
  getNomadicReserveScale,
  getSiegeTargetWaves,
  getSuperweaponEconomyMult,
  getSuperweaponTechTimeMult,
  normalizeGauntletConfig,
  normalizeGauntletLoadoutId,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSiegeConfig,
  normalizeSuperweaponRaceConfig,
} from '../game/config.js';
import { ASCENDANCE_DURATION } from '../game/relicSystem.js';
import { WONDER_ASCENDANCE_DURATION } from '../game/strategySystem.js';
import { SACRED_VICTORY_DURATION } from '../game/worldMechanics.js';
import type {
  CitadelTier,
  GauntletConfig,
  GauntletLoadoutId,
  MonolithSiegeConfig,
  MonolithSiegeDurationSec,
  NomadicConfig,
  SiegeConfig,
  SiegeDifficulty,
  SiegeRole,
  SiegeVariant,
  SuperweaponCatalystCap,
  SuperweaponRaceConfig,
} from '../game/types.js';

export type LobbyGameMode =
  | 'skirmish'
  | 'siege_protocol'
  | 'monolith_siege'
  | 'tactical_gauntlet'
  | 'superweapon_race'
  | 'nomadic_mcv';

export interface LobbyBriefContext {
  siegeConfig?: Partial<SiegeConfig> | null;
  superweaponConfig?: Partial<SuperweaponRaceConfig> | null;
  nomadicConfig?: Partial<NomadicConfig> | null;
  monolithConfig?: Partial<MonolithSiegeConfig> | null;
  /** The local commander's Monolith Siege side; the brief's win and lose rows are written from it. */
  monolithRole?: SiegeRole | null;
  gauntletConfig?: Partial<GauntletConfig> | null;
  /** Players in the Gauntlet lobby: 1 for Solo, 2 for Co-op. */
  gauntletPlayers?: number | null;
  mutators?: { relics?: boolean; relicVictory?: boolean; sacredVictory?: boolean; wonders?: boolean } | null;
  /**
   * What the local commander's faction calls its superweapon (`getDefName`), so the line
   * names the building the build menu shows. Left out for Random, which reads "superweapon".
   */
  superweaponName?: string | null;
}

export interface BriefRoute {
  /** Short form shown on the brief card. */
  text: string;
  /** Full sentence for the route's tooltip. */
  detail: string;
}

export interface ModeBrief {
  mode: LobbyGameMode;
  /** Mode name as the tab shows it. */
  name: string;
  /** Short kind shown before the tagline, e.g. "Co-op Wave Defense". */
  kind: string;
  /** What the mode is, in one line. */
  tagline: string;
  /** Ways to win; any one of them ends the match. Endless Siege says in words that there is none. */
  win: BriefRoute[];
  /** How a player or team is knocked out. */
  lose: BriefRoute[];
}

export type ModeSettingField =
  | 'siege-variant'
  | 'siege-difficulty'
  | 'siege-defeat'
  | 'monolith-role'
  | 'monolith-duration'
  | 'monolith-tier'
  | 'gauntlet-operation'
  | 'gauntlet-loadout'
  | 'gauntlet-difficulty'
  | 'gauntlet-players'
  | 'doomsday-cap'
  | 'doomsday-pace'
  | 'doomsday-wonder'
  | 'nomadic-depletion'
  | 'nomadic-sudden-death'
  | 'nomadic-cap';

/** The dataset key each setting's buttons carry, e.g. `data-siege-variant` -> `siegeVariant`. */
export const MODE_SETTING_DATASET_KEYS: Readonly<Record<ModeSettingField, string>> = Object.freeze({
  'siege-variant': 'siegeVariant',
  'siege-difficulty': 'siegeDifficulty',
  'siege-defeat': 'siegeDefeat',
  'monolith-role': 'monolithRole',
  'monolith-duration': 'monolithDuration',
  'monolith-tier': 'monolithTier',
  'gauntlet-operation': 'gauntletOperation',
  'gauntlet-loadout': 'gauntletLoadout',
  'gauntlet-difficulty': 'gauntletDifficulty',
  'gauntlet-players': 'gauntletPlayers',
  'doomsday-cap': 'doomsdayCap',
  'doomsday-pace': 'doomsdayPace',
  'doomsday-wonder': 'doomsdayWonder',
  'nomadic-depletion': 'nomadicDepletion',
  'nomadic-sudden-death': 'nomadicSuddenDeath',
  'nomadic-cap': 'nomadicCap',
});

/** Settings shown in each mode's panel, in panel order. */
export const MODE_SETTING_FIELDS: Readonly<Record<LobbyGameMode, readonly ModeSettingField[]>> = Object.freeze({
  skirmish: [],
  siege_protocol: ['siege-variant', 'siege-difficulty', 'siege-defeat'],
  monolith_siege: ['monolith-role', 'monolith-duration', 'monolith-tier'],
  tactical_gauntlet: ['gauntlet-loadout', 'gauntlet-difficulty'],
  superweapon_race: ['doomsday-cap', 'doomsday-pace', 'doomsday-wonder'],
  nomadic_mcv: ['nomadic-depletion', 'nomadic-sudden-death', 'nomadic-cap'],
});

function standardDefeat(): BriefRoute {
  return {
    text: t('modes.brief.standardDefeat.text', undefined, 'All essential buildings and MCVs lost'),
    detail: t(
      'modes.brief.standardDefeat.detail',
      undefined,
      "You're out once every essential building and every MCV is destroyed. Walls, defenses and storage don't keep you in."
    ),
  };
}

export function getBriefOrLabel(): string {
  return t('uiFront.briefs.or', undefined, 'OR');
}

function secs(value: number): string {
  const n = Math.round(value);
  return t('uiFront.briefs.secs', { secs: formatNumber(n) }, `${n}s`);
}

function pct(fraction: number): string {
  const n = Math.round(fraction * 100);
  return t('uiFront.briefs.pct', { pct: formatNumber(n) }, `${n}%`);
}

function wonderRoute(seconds: number): BriefRoute {
  const s = secs(seconds);
  return {
    text: t('uiFront.briefs.wonder.text', { secs: s }, `Stage 3 Wonder for ${s}`),
    detail: t(
      'uiFront.briefs.wonder.detail',
      { secs: s },
      `Advance a Wonder to Stage 3 and keep it standing for ${s}. Destroying or capturing it resets the clock.`
    ),
  };
}

function lastStanding(): BriefRoute {
  return {
    text: t('modes.brief.lastStanding.text', undefined, 'Last team standing'),
    detail: t('modes.brief.lastStanding.detail', undefined, 'Knock out every rival commander and alliance.'),
  };
}

/** Mutator win routes, live unless their mutator is off or the mode turns them off. */
function mutatorWinRoutes(ctx: LobbyBriefContext, opts: { relic: boolean; sacred: boolean }): BriefRoute[] {
  const m = ctx.mutators || {};
  const routes: BriefRoute[] = [];
  if (opts.relic && m.relics !== false && m.relicVictory !== false) {
    const s = secs(ASCENDANCE_DURATION);
    routes.push({
      text: t('uiFront.briefs.relic.text', { secs: s }, `Relics for ${s}`),
      detail: t(
        'uiFront.briefs.relic.detail',
        { secs: s },
        `Relic Victory: hold every Singularity Core relic at once for ${s}.`
      ),
    });
  }
  if (opts.sacred && m.sacredVictory !== false) {
    const s = secs(SACRED_VICTORY_DURATION);
    routes.push({
      text: t('uiFront.briefs.sacred.text', { secs: s }, `3 Resonators for ${s}`),
      detail: t(
        'uiFront.briefs.sacred.detail',
        { secs: s },
        `Sacred Resonators: hold all 3 Resonator sites at once for ${s}.`
      ),
    });
  }
  return routes;
}

function siegeBossWaves(targetWaves: number): number[] {
  const timing = SIEGE_PROTOCOL_CONFIG.timing;
  const out: number[] = [];
  for (let w = timing.bossFirstWave; w <= targetWaves; w += timing.bossIntervalWaves) out.push(w);
  return out;
}

function formatBriefList(items: readonly (string | number)[]): string {
  const parts = items.map(String);
  const formatted = formatList(parts, 'conjunction');
  return getContentLocale() === 'en' ? formatted.replace(/, and /, ' and ') : formatted;
}

function count(n: number): string {
  return formatNumber(Math.round(n));
}

function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return t('uiFront.briefs.minShort', { mins: formatNumber(m) }, `${m} min`);
}

export function getModeBrief(mode: LobbyGameMode, ctx: LobbyBriefContext = {}): ModeBrief {
  if (mode === 'siege_protocol') {
    const cfg = normalizeSiegeConfig(ctx.siegeConfig as SiegeConfig | null | undefined);
    const target = getSiegeTargetWaves(cfg.variant);
    const win: BriefRoute[] =
      target === null
        ? [
            {
              text: t('uiFront.briefs.siege.endlessWin.text', undefined, 'None: survive for score'),
              detail: t(
                'uiFront.briefs.siege.endlessWin.detail',
                undefined,
                'Endless Siege has no victory. Survive as long as you can; kills, waves cleared and time add to your score.'
              ),
            },
          ]
        : [
            {
              text: t('uiFront.briefs.siege.clearWave.text', { target }, `Clear wave ${target}`),
              detail: t(
                'uiFront.briefs.siege.clearWave.detail',
                { target },
                `Destroy every enemy of wave ${target} to win.`
              ),
            },
            ...(ctx.mutators?.wonders !== false
              ? [
                  {
                    text: t('uiFront.briefs.siege.wonderWin.text', undefined, 'Stage 3 Wonder'),
                    detail: t(
                      'uiFront.briefs.siege.wonderWin.detail',
                      undefined,
                      'In Holdout, a Wonder that reaches Stage 3 wins at once, with no countdown.'
                    ),
                  },
                ]
              : []),
            ...mutatorWinRoutes(ctx, { relic: true, sacred: false }),
          ];
    const lose: BriefRoute[] =
      cfg.defeatRule === 'all_buildings'
        ? [
            {
              text: t('uiFront.briefs.siege.loseAll.text', undefined, 'Every defender loses every structure'),
              detail: t(
                'uiFront.briefs.siege.loseAll.detail',
                undefined,
                'The match is lost when every defender has lost every structure and every MCV.'
              ),
            },
          ]
        : [
            {
              text: t('uiFront.briefs.siege.loseBase.text', undefined, 'Every defender loses their base'),
              detail: t(
                'uiFront.briefs.siege.loseBase.detail',
                undefined,
                'The match is lost when every defender has lost all essential buildings and MCVs.'
              ),
            },
          ];
    return {
      mode,
      name: getLocalizedModeName(mode, 'Siege Protocol'),
      kind: t('modes.siege_protocol.kind', undefined, 'Co-op Wave Defense'),
      tagline: getLocalizedModeDesc(mode, 'Hold your base against AI waves that grow stronger every round.'),
      win,
      lose,
    };
  }
  if (mode === 'monolith_siege') {
    const cfg = normalizeMonolithSiegeConfig(ctx.monolithConfig);
    const clock = minutes(cfg.siegeDurationSec);
    const attacker = ctx.monolithRole === 'attacker';
    const win: BriefRoute[] = attacker
      ? [
          {
            text: t('uiFront.briefs.monolith.atkWin.text', undefined, 'Every Defender out'),
            detail: t(
              'uiFront.briefs.monolith.atkWin.detail',
              { clock },
              `Destroy every essential building and MCV of every Defender before the ${clock} relief clock runs out.`
            ),
          },
        ]
      : [
          {
            text: t('uiFront.briefs.monolith.defHold.text', { clock }, `Hold out for ${clock}`),
            detail: t(
              'uiFront.briefs.monolith.defHold.detail',
              { clock },
              `Orbital relief lands when the ${clock} clock runs out. Defenders win if any of them still stands.`
            ),
          },
          {
            text: t('uiFront.briefs.monolith.defClear.text', undefined, 'Every Attacker out'),
            detail: t(
              'uiFront.briefs.monolith.defClear.detail',
              undefined,
              'Knock out every Attacker before relief lands and the Citadel wins early.'
            ),
          },
        ];
    const lose: BriefRoute[] = attacker
      ? [
          {
            text: t('uiFront.briefs.monolith.atkLoseRelief.text', undefined, 'Relief lands'),
            detail: t(
              'uiFront.briefs.monolith.atkLoseRelief.detail',
              { clock },
              `Attackers lose if any Defender still stands when the ${clock} relief clock runs out.`
            ),
          },
          {
            text: t('modes.brief.standardDefeat.text', undefined, 'All essential buildings and MCVs lost'),
            detail: t(
              'uiFront.briefs.monolith.atkLoseBase.detail',
              undefined,
              "You're out once every essential building and MCV is gone. If you never built anything, your army keeps you in."
            ),
          },
        ]
      : [
          {
            text: t('uiFront.briefs.monolith.defLose.text', undefined, 'Every Defender loses their base'),
            detail: t(
              'uiFront.briefs.monolith.defLose.detail',
              undefined,
              'A Defender is out once every essential building and MCV is gone. When every Defender is out, the Citadel falls.'
            ),
          },
        ];
    return {
      mode,
      name: getLocalizedModeName(mode, 'Monolith Siege'),
      kind: t('modes.monolith_siege.kind', undefined, 'Citadel Assault'),
      tagline: getLocalizedModeDesc(mode, 'Defend the walled Citadel until orbital relief lands, or storm it first.'),
      win,
      lose,
    };
  }
  if (mode === 'tactical_gauntlet') {
    return {
      mode,
      name: getLocalizedModeName(mode, 'Tactical Gauntlet'),
      kind: t('modes.tactical_gauntlet.kind', undefined, 'Commando Operation'),
      tagline: getLocalizedModeDesc(mode, 'No base: lead a strike squad through a fortified enemy stronghold.'),
      win: [
        {
          text: t('uiFront.briefs.gauntlet.win.text', undefined, 'Every primary objective'),
          detail: t(
            'uiFront.briefs.gauntlet.win.detail',
            undefined,
            'Complete every primary objective. Time, squad survival and secondary objectives set your Gold, Silver or Bronze medal.'
          ),
        },
      ],
      lose: [
        {
          text: t('uiFront.briefs.gauntlet.lose.text', undefined, 'Squad wiped out'),
          detail: t(
            'uiFront.briefs.gauntlet.lose.detail',
            undefined,
            'You lose when every squad unit is down with no Skydrop reinforcements on the way, or when every player surrenders.'
          ),
        },
      ],
    };
  }
  if (mode === 'superweapon_race') {
    const cfg = normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null | undefined);
    return {
      mode,
      name: getLocalizedModeName(mode, 'Doomsday Protocol'),
      kind: t('modes.superweapon_race.kind', undefined, 'Superweapon Arms Race'),
      tagline: getLocalizedModeDesc(mode, 'Fast economy and tech. Race for a Wonder under Catalyst fire.'),
      win: [
        ...(ctx.mutators?.wonders !== false ? [wonderRoute(cfg.wonderCountdownSec)] : []),
        lastStanding(),
        ...mutatorWinRoutes(ctx, { relic: true, sacred: true }),
      ],
      lose: [standardDefeat()],
    };
  }
  const standardConquestWinRoutes = (): BriefRoute[] => [
    lastStanding(),
    ...(ctx.mutators?.wonders !== false ? [wonderRoute(WONDER_ASCENDANCE_DURATION)] : []),
    ...mutatorWinRoutes(ctx, { relic: true, sacred: true }),
  ];
  if (mode === 'nomadic_mcv') {
    const cfg = normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null | undefined);
    return {
      mode,
      name: getLocalizedModeName(mode, 'Nomadic Protocol'),
      kind: t('modes.nomadic_mcv.kind', undefined, 'Mobile Base Survival'),
      tagline: getLocalizedModeDesc(mode, 'Resources never regrow, so pack up and chase fresh fields.'),
      win: standardConquestWinRoutes(),
      lose: [
        cfg.suddenDeathMcv
          ? {
              text: t('uiFront.briefs.nomadic.suddenDeath.text', undefined, 'Construction Yard and every MCV lost'),
              detail: t(
                'uiFront.briefs.nomadic.suddenDeath.detail',
                undefined,
                "Sudden Death MCV: you're out the moment you have no Construction Yard and no MCV, army or not."
              ),
            }
          : standardDefeat(),
      ],
    };
  }
  return {
    mode: 'skirmish',
    name: getLocalizedModeName('skirmish', 'Skirmish'),
    kind: t('modes.skirmish.kind', undefined, 'Base Conquest'),
    tagline: getLocalizedModeDesc('skirmish', 'Build a base, mine Vitrix and Alloy, and break every rival commander.'),
    win: standardConquestWinRoutes(),
    lose: [standardDefeat()],
  };
}

function describeSiegeVariant(variant: SiegeVariant): string {
  const target = getSiegeTargetWaves(variant);
  if (target === null) {
    return t(
      'uiFront.briefs.setting.siegeVariant.endless',
      undefined,
      'Waves never stop. Score counts kills, waves cleared and time; Wonder and Relic wins are off.'
    );
  }
  const bosses = siegeBossWaves(target);
  if (bosses.length > 0) {
    const bossList = formatBriefList(bosses);
    return t(
      'uiFront.briefs.setting.siegeVariant.holdoutWithBosses',
      { waves: formatNumber(target), bosses: bossList },
      `Clear ${target} waves to win. Leviathan bosses on waves ${bossList}. A Stage 3 Wonder wins at once.`
    );
  }
  return t(
    'uiFront.briefs.setting.siegeVariant.holdout',
    { waves: formatNumber(target) },
    `Clear ${target} waves to win. A Stage 3 Wonder wins at once.`
  );
}

function describeSiegeDifficulty(difficulty: SiegeDifficulty): string {
  const spec = SIEGE_PROTOCOL_CONFIG.difficulties[difficulty] ?? SIEGE_PROTOCOL_CONFIG.difficulties.standard;
  const base = SIEGE_PROTOCOL_CONFIG.difficulties.standard.baseBudget;
  const strength = (spec.baseBudget / base).toFixed(2);
  const grace = secs(spec.graceSec);
  const veterans = pct(spec.veterancyChance);
  const portals = pct(spec.multiVectorProb);
  if (spec.eliteChance > 0) {
    const elites = pct(spec.eliteChance);
    return t(
      'uiFront.briefs.setting.siegeDiff.withElites',
      { grace, strength, veterans, elites, portals },
      `${grace} to build up · waves ×${strength} · ${veterans} veterans, ${elites} elites · ${portals} chance of extra portals`
    );
  }
  return t(
    'uiFront.briefs.setting.siegeDiff.base',
    { grace, strength, veterans, portals },
    `${grace} to build up · waves ×${strength} · ${veterans} veterans · ${portals} chance of extra portals`
  );
}

function describeSiegeDefeat(rule: string): string {
  if (rule === 'all_buildings') {
    return t(
      'uiFront.briefs.setting.siegeDefeat.allBuildings',
      undefined,
      'Out only when every structure, walls and turrets included, and every MCV is gone.'
    );
  }
  return t(
    'uiFront.briefs.setting.siegeDefeat.essential',
    undefined,
    "Out once all essential buildings and MCVs are gone. Walls, defenses and storage don't count."
  );
}

function describeMonolithRole(role: SiegeRole, cfg: MonolithSiegeConfig): string {
  const res = MONOLITH_SIEGE_CONFIG.defenderResources[cfg.defenderResources];
  if (role === 'attacker') {
    const credits = count(res.attackerCredits);
    const alloy = count(res.attackerAlloy);
    const boost = res.outerCrystalBoostMult.toFixed(2);
    return t(
      'uiFront.briefs.setting.monolithRole.attacker',
      { credits, alloy, boost },
      `Storm the Citadel. Always start with ${credits} VTX and ${alloy} Alloy; fields near you hold up to ×${boost}.`
    );
  }
  const credits = count(res.defenderCredits);
  const alloy = count(res.defenderAlloy);
  const cap = pct(res.internalCrystalCapFrac);
  return t(
    'uiFront.briefs.setting.monolithRole.defender',
    { credits, alloy, cap },
    `Hold the walled Citadel with at least ${credits} VTX and ${alloy} Alloy. Nearby fields are cut to about ${cap}.`
  );
}

function describeMonolithDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  return tPlural(
    'uiFront.briefs.setting.monolithDuration',
    mins,
    { count: formatNumber(mins) },
    `Orbital relief lands after ${mins} minutes. Defenders win if any of them still stands.`
  );
}

function describeMonolithTier(tier: CitadelTier): string {
  const spec = MONOLITH_SIEGE_CONFIG.citadelTiers[tier] ?? MONOLITH_SIEGE_CONFIG.citadelTiers.standard;
  return t(
    'uiFront.briefs.setting.monolithTier',
    {
      yardTier: spec.yardTier,
      wallTier: spec.wallTier,
      gates: spec.gateCount,
      wallTurrets: spec.wallTurretCount,
      bunkers: spec.turretCount,
      strongpoints: spec.garrisonStrongpointCount,
      infantry: spec.garrisonInfantryPerStrongpoint,
    },
    `T${spec.yardTier} Yard behind T${spec.wallTier} walls: ${spec.gateCount} gates, ${spec.wallTurretCount} wall turrets, ${spec.turretCount} bunkers, ${spec.garrisonStrongpointCount} strongpoints of ${spec.garrisonInfantryPerStrongpoint} infantry.`
  );
}

/** One line per operation; the map card beside the panel carries the full briefing. */
const GAUNTLET_OPERATION_LINES: Readonly<Record<string, string>> = Object.freeze({
  gauntlet_blackout: 'Megaplex infiltration: black out its Obelisk grid, then take down the Command Citadel.',
  gauntlet_cryo_pass: 'Canyon assault: clear the strongpoints, lure armor through Cryo leaks and beat the Leviathan.',
  gauntlet_causeway: 'Island raid: rebuild Holo-Bridges, dodge Sleeper Ambush Pods and wreck the Catalyst Cannons.',
});

/** The AI level that runs the Hostile Garrison for each Gauntlet difficulty (see the lobby's hostile slot). */
const GAUNTLET_GARRISON_AI: Readonly<Record<string, { key: string; fallback: string }>> = Object.freeze({
  standard: { key: 'modes.difficulty.normal.label', fallback: 'Normal' },
  hard: { key: 'modes.difficulty.hard.label', fallback: 'Hard' },
  brutal: { key: 'modes.difficulty.brutal.label', fallback: 'Brutal' },
});

function titleCase(word: string): string {
  return word.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

function describeGauntletLoadout(id: GauntletLoadoutId): string {
  const spec = GAUNTLET_LOADOUTS[id] ?? GAUNTLET_LOADOUTS.combined_arms;
  const parts = spec.units.map((u) => {
    const rawShort = t(`sim.unit.${u.type}.short`, undefined, UNITS[u.type]?.short || u.type);
    const name = getContentLocale() === 'en' ? titleCase(rawShort) : rawShort;
    return u.count > 1
      ? tPlural('uiFront.briefs.unitCount', u.count, { count: formatNumber(u.count), name }, `${u.count} ${name}s`)
      : name;
  });
  const list = formatBriefList(parts);
  return t(
    'uiFront.briefs.setting.gauntletLoadout',
    { count: formatNumber(spec.totalUnits), units: list },
    `Squad of ${spec.totalUnits}: ${list}.`
  );
}

function describeGauntletPlayers(players: number): string {
  if (players >= 2) {
    return t(
      'uiFront.briefs.setting.gauntletPlayers.coop',
      undefined,
      'Two players run the operation together. Squad losses and the medal are shared.'
    );
  }
  return t('uiFront.briefs.setting.gauntletPlayers.solo', undefined, 'You run the whole operation alone.');
}

function describeDoomsdayCap(cap: SuperweaponCatalystCap, cooldownSec: number, name: string): string {
  const cd = secs(cooldownSec);
  if (cap === 1) {
    return t(
      'uiFront.briefs.setting.doomsdayCap.one',
      { name, cd },
      `One ${name} per commander, firing a Catalyst strike every ${cd}.`
    );
  }
  if (cap === 'unlimited') {
    return t(
      'uiFront.briefs.setting.doomsdayCap.unlimited',
      { name, cd },
      `No limit. Every ${name} you build adds another Catalyst strike every ${cd}.`
    );
  }
  return tPlural(
    'uiFront.briefs.setting.doomsdayCap.multi',
    cap,
    { count: formatNumber(cap), name, cd },
    `Up to ${cap} ${name}s per commander, each recharging on its own every ${cd}.`
  );
}

function describeDoomsdayPace(pace: string): string {
  const mult = getSuperweaponEconomyMult(pace === 'overdrive' ? 'overdrive' : 'fast').toFixed(2);
  const less = pct(1 - getSuperweaponTechTimeMult(pace === 'overdrive' ? 'overdrive' : 'fast'));
  return t(
    'uiFront.briefs.setting.doomsdayPace',
    { mult, less },
    `Funds, storage and income ×${mult}. Tech, superweapons and Wonders take ${less} less time to build.`
  );
}

function describeDoomsdayWonder(seconds: number): string {
  const s = secs(seconds);
  return t(
    'uiFront.briefs.setting.doomsdayWonder',
    { secs: s },
    `A Stage 3 Wonder wins once it survives ${s}. Destroying or capturing it resets the clock.`
  );
}

function describeNomadicDepletion(rate: string): string {
  const scale = pct(getNomadicReserveScale(rate === 'extreme' ? 'extreme' : 'fast'));
  return t(
    'uiFront.briefs.setting.nomadicDepletion',
    { scale },
    `Every crystal field, vent and scrap pile starts at ${scale} and never regrows.`
  );
}

function describeNomadicSuddenDeath(on: boolean): string {
  if (on) {
    return t(
      'uiFront.briefs.setting.nomadicSuddenDeath.on',
      undefined,
      "Lose your Construction Yard and every MCV and you're out, even with an army left."
    );
  }
  return t(
    'uiFront.briefs.setting.nomadicSuddenDeath.off',
    undefined,
    "Normal elimination: you're out once all essential buildings and MCVs are gone."
  );
}

function describeNomadicCap(cap: number, refundMult: number): string {
  const refund = pct(refundMult);
  return tPlural(
    'uiFront.briefs.setting.nomadicCap',
    cap,
    { count: formatNumber(cap), refund },
    `Up to ${cap} buildings, Yard included; walls, gates and wall turrets are free. Sell for ${refund} back.`
  );
}

/**
 * What a mode setting does at `value` (the raw `data-*` string on its button). The current
 * mode configs fill in any number the line needs from another setting.
 */
export function describeModeSetting(field: ModeSettingField, value: string, ctx: LobbyBriefContext = {}): string {
  switch (field) {
    case 'siege-variant':
      return describeSiegeVariant(normalizeSiegeConfig({ variant: value as SiegeVariant }).variant);
    case 'siege-difficulty':
      return describeSiegeDifficulty(normalizeSiegeConfig({ difficulty: value as SiegeDifficulty }).difficulty);
    case 'siege-defeat':
      return describeSiegeDefeat(value);
    case 'monolith-role':
      return describeMonolithRole(
        value === 'attacker' ? 'attacker' : 'defender',
        normalizeMonolithSiegeConfig(ctx.monolithConfig)
      );
    case 'monolith-duration':
      return describeMonolithDuration(
        normalizeMonolithSiegeConfig({ siegeDurationSec: Number(value) as MonolithSiegeDurationSec }).siegeDurationSec
      );
    case 'monolith-tier':
      return describeMonolithTier(value === 'fortified' ? 'fortified' : 'standard');
    case 'gauntlet-operation': {
      const opFallback = GAUNTLET_OPERATION_LINES[value];
      if (opFallback) {
        return t(`uiFront.briefs.setting.gauntletOp.${value}`, undefined, opFallback);
      }
      return t(
        'uiFront.briefs.setting.gauntletOp.default',
        undefined,
        'A commando operation with its own primary and secondary objectives.'
      );
    }
    case 'gauntlet-loadout':
      return describeGauntletLoadout(normalizeGauntletLoadoutId(value));
    case 'gauntlet-difficulty': {
      const diffSpec = GAUNTLET_GARRISON_AI[value] ?? GAUNTLET_GARRISON_AI.standard;
      const ai = t(diffSpec.key, undefined, diffSpec.fallback);
      return t('uiFront.briefs.setting.gauntletDiff', { ai }, `The Hostile Garrison is commanded by the ${ai} AI.`);
    }
    case 'gauntlet-players':
      return describeGauntletPlayers(Number(value) || 1);
    case 'doomsday-cap': {
      const cfg = normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null | undefined);
      const cap: SuperweaponCatalystCap = value === 'unlimited' ? 'unlimited' : value === '1' ? 1 : 2;
      const name = ctx.superweaponName?.trim() || t('uiFront.briefs.superweaponGeneric', undefined, 'superweapon');
      return describeDoomsdayCap(cap, cfg.catalystCooldownSec, name);
    }
    case 'doomsday-pace':
      return describeDoomsdayPace(value);
    case 'doomsday-wonder': {
      const n = Number(value);
      return describeDoomsdayWonder(
        Number.isFinite(n) && n > 0 ? n : SUPERWEAPON_RACE_CONFIG.defaults.wonderCountdownSec
      );
    }
    case 'nomadic-depletion':
      return describeNomadicDepletion(value);
    case 'nomadic-sudden-death':
      return describeNomadicSuddenDeath(value !== 'off');
    case 'nomadic-cap': {
      const cfg = normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null | undefined);
      const n = Number(value);
      return describeNomadicCap(
        Number.isFinite(n) && n > 0 ? n : NOMADIC_PROTOCOL_CONFIG.defaults.buildingCap,
        cfg.salvageRefundMult
      );
    }
    default:
      return '';
  }
}

/** The selected value of `field` in the current configs, as its button's `data-*` string. */
export function getModeSettingValue(field: ModeSettingField, ctx: LobbyBriefContext = {}): string {
  switch (field) {
    case 'siege-variant':
      return normalizeSiegeConfig(ctx.siegeConfig as SiegeConfig | null | undefined).variant;
    case 'siege-difficulty':
      return normalizeSiegeConfig(ctx.siegeConfig as SiegeConfig | null | undefined).difficulty;
    case 'siege-defeat':
      return normalizeSiegeConfig(ctx.siegeConfig as SiegeConfig | null | undefined).defeatRule;
    case 'monolith-role':
      return ctx.monolithRole === 'attacker' ? 'attacker' : 'defender';
    case 'monolith-duration':
      return String(normalizeMonolithSiegeConfig(ctx.monolithConfig).siegeDurationSec);
    case 'monolith-tier':
      return normalizeMonolithSiegeConfig(ctx.monolithConfig).citadelTier;
    case 'gauntlet-operation':
      return normalizeGauntletConfig(ctx.gauntletConfig).operationId;
    case 'gauntlet-loadout':
      return normalizeGauntletConfig(ctx.gauntletConfig).loadout;
    case 'gauntlet-difficulty':
      return normalizeGauntletConfig(ctx.gauntletConfig).difficulty;
    case 'gauntlet-players':
      return (ctx.gauntletPlayers ?? 1) >= 2 ? '2' : '1';
    case 'doomsday-cap':
      return String(normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null).catalystCap);
    case 'doomsday-pace':
      return normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null).economyPace;
    case 'doomsday-wonder':
      return String(
        normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null).wonderCountdownSec
      );
    case 'nomadic-depletion':
      return normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null).depletionRate;
    case 'nomadic-sudden-death':
      return normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null).suddenDeathMcv ? 'on' : 'off';
    case 'nomadic-cap':
      return String(normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null).buildingCap);
    default:
      return '';
  }
}

/** Which mode setting a button sets, read from its `data-*` attribute; null for other buttons. */
export function readModeSettingButton(
  el: { dataset?: Record<string, string | undefined> } | null | undefined
): { field: ModeSettingField; value: string } | null {
  const ds = el?.dataset;
  if (!ds) return null;
  for (const field of Object.keys(MODE_SETTING_DATASET_KEYS) as ModeSettingField[]) {
    const v = ds[MODE_SETTING_DATASET_KEYS[field]];
    if (typeof v === 'string' && v !== '') return { field, value: v };
  }
  return null;
}

export const FRONT_MENU_MODES: readonly LobbyGameMode[] = Object.freeze([
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'superweapon_race',
  'nomadic_mcv',
  'tactical_gauntlet',
]);

export const FRONT_MENU_ACCENTS: Readonly<Record<LobbyGameMode, string>> = Object.freeze({
  skirmish: 'var(--voltaic)',
  siege_protocol: 'var(--vermilion)',
  monolith_siege: 'var(--amber)',
  superweapon_race: 'var(--orchid)',
  nomadic_mcv: 'var(--acid-lime)',
  tactical_gauntlet: 'var(--gauntlet-accent)',
});
