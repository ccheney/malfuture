/**
 * Lobby mode briefs: what each game mode is, how it is won and lost, and what each
 * mode setting does at its selected value. Display text only; every number comes from
 * the mode config tables or the sim constants at call time, so the lobby never states
 * a rule the sim does not run.
 */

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

const STANDARD_DEFEAT: BriefRoute = {
  text: 'All essential buildings and MCVs lost',
  detail:
    "You're out once every essential building and every MCV is destroyed. Walls, defenses and storage don't keep you in.",
};

function secs(value: number): string {
  return `${Math.round(value)}s`;
}

function pct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

function wonderRoute(seconds: number): BriefRoute {
  return {
    text: `Stage 3 Wonder for ${secs(seconds)}`,
    detail: `Advance a Wonder to Stage 3 and keep it standing for ${secs(seconds)}. Destroying or capturing it resets the clock.`,
  };
}

const LAST_STANDING: BriefRoute = {
  text: 'Last team standing',
  detail: 'Knock out every rival commander and alliance.',
};

/** Mutator win routes, live unless their mutator is off or the mode turns them off. */
function mutatorWinRoutes(ctx: LobbyBriefContext, opts: { relic: boolean; sacred: boolean }): BriefRoute[] {
  const m = ctx.mutators || {};
  const routes: BriefRoute[] = [];
  if (opts.relic && m.relics !== false && m.relicVictory !== false) {
    routes.push({
      text: `Relics for ${secs(ASCENDANCE_DURATION)}`,
      detail: `Relic Victory: hold every Singularity Core relic at once for ${secs(ASCENDANCE_DURATION)}.`,
    });
  }
  if (opts.sacred && m.sacredVictory !== false) {
    routes.push({
      text: `3 Resonators for ${secs(SACRED_VICTORY_DURATION)}`,
      detail: `Sacred Resonators: hold all 3 Resonator sites at once for ${secs(SACRED_VICTORY_DURATION)}.`,
    });
  }
  return routes;
}

function siegeBossWaves(targetWaves: number): number[] {
  const t = SIEGE_PROTOCOL_CONFIG.timing;
  const out: number[] = [];
  for (let w = t.bossFirstWave; w <= targetWaves; w += t.bossIntervalWaves) out.push(w);
  return out;
}

function joinList(items: readonly (string | number)[]): string {
  const parts = items.map(String);
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function count(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function minutes(seconds: number): string {
  return `${Math.round(seconds / 60)} min`;
}

function plural(name: string): string {
  return /s$/i.test(name) ? name : `${name}s`;
}

export function getModeBrief(mode: LobbyGameMode, ctx: LobbyBriefContext = {}): ModeBrief {
  if (mode === 'siege_protocol') {
    const cfg = normalizeSiegeConfig(ctx.siegeConfig as SiegeConfig | null | undefined);
    const target = getSiegeTargetWaves(cfg.variant);
    const win: BriefRoute[] =
      target === null
        ? [
            {
              text: 'None: survive for score',
              detail:
                'Endless Siege has no victory. Survive as long as you can; kills, waves cleared and time add to your score.',
            },
          ]
        : [
            { text: `Clear wave ${target}`, detail: `Destroy every enemy of wave ${target} to win.` },
            ...(ctx.mutators?.wonders !== false
              ? [
                  {
                    text: 'Stage 3 Wonder',
                    detail: 'In Holdout, a Wonder that reaches Stage 3 wins at once, with no countdown.',
                  },
                ]
              : []),
            ...mutatorWinRoutes(ctx, { relic: true, sacred: false }),
          ];
    const lose: BriefRoute[] =
      cfg.defeatRule === 'all_buildings'
        ? [
            {
              text: 'Every defender loses every structure',
              detail: 'The match is lost when every defender has lost every structure and every MCV.',
            },
          ]
        : [
            {
              text: 'Every defender loses their base',
              detail: 'The match is lost when every defender has lost all essential buildings and MCVs.',
            },
          ];
    return {
      mode,
      name: 'Siege Protocol',
      kind: 'Co-op Wave Defense',
      tagline: 'Hold your base against AI waves that grow stronger every round.',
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
            text: 'Every Defender out',
            detail: `Destroy every essential building and MCV of every Defender before the ${clock} relief clock runs out.`,
          },
        ]
      : [
          {
            text: `Hold out for ${clock}`,
            detail: `Orbital relief lands when the ${clock} clock runs out. Defenders win if any of them still stands.`,
          },
          {
            text: 'Every Attacker out',
            detail: 'Knock out every Attacker before relief lands and the Citadel wins early.',
          },
        ];
    const lose: BriefRoute[] = attacker
      ? [
          {
            text: 'Relief lands',
            detail: `Attackers lose if any Defender still stands when the ${clock} relief clock runs out.`,
          },
          {
            text: 'All essential buildings and MCVs lost',
            detail:
              "You're out once every essential building and MCV is gone. If you never built anything, your army keeps you in.",
          },
        ]
      : [
          {
            text: 'Every Defender loses their base',
            detail:
              'A Defender is out once every essential building and MCV is gone. When every Defender is out, the Citadel falls.',
          },
        ];
    return {
      mode,
      name: 'Monolith Siege',
      kind: 'Citadel Assault',
      tagline: 'Defend the walled Citadel until orbital relief lands, or storm it first.',
      win,
      lose,
    };
  }
  if (mode === 'tactical_gauntlet') {
    return {
      mode,
      name: 'Tactical Gauntlet',
      kind: 'Commando Operation',
      tagline: 'No base: lead a strike squad through a fortified enemy stronghold.',
      win: [
        {
          text: 'Every primary objective',
          detail:
            'Complete every primary objective. Time, squad survival and secondary objectives set your Gold, Silver or Bronze medal.',
        },
      ],
      lose: [
        {
          text: 'Squad wiped out',
          detail:
            'You lose when every squad unit is down with no Skydrop reinforcements on the way, or when every player surrenders.',
        },
      ],
    };
  }
  if (mode === 'superweapon_race') {
    const cfg = normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null | undefined);
    return {
      mode,
      name: 'Doomsday Protocol',
      kind: 'Superweapon Arms Race',
      tagline: 'Fast economy and tech. Race for a Wonder under Catalyst fire.',
      win: [
        ...(ctx.mutators?.wonders !== false ? [wonderRoute(cfg.wonderCountdownSec)] : []),
        LAST_STANDING,
        ...mutatorWinRoutes(ctx, { relic: true, sacred: true }),
      ],
      lose: [STANDARD_DEFEAT],
    };
  }
  if (mode === 'nomadic_mcv') {
    const cfg = normalizeNomadicConfig(ctx.nomadicConfig as NomadicConfig | null | undefined);
    return {
      mode,
      name: 'Nomadic Protocol',
      kind: 'Mobile Base Survival',
      tagline: 'Resources never regrow, so pack up and chase fresh fields.',
      win: [
        LAST_STANDING,
        ...(ctx.mutators?.wonders !== false ? [wonderRoute(WONDER_ASCENDANCE_DURATION)] : []),
        ...mutatorWinRoutes(ctx, { relic: true, sacred: true }),
      ],
      lose: [
        cfg.suddenDeathMcv
          ? {
              text: 'Construction Yard and every MCV lost',
              detail: "Sudden Death MCV: you're out the moment you have no Construction Yard and no MCV, army or not.",
            }
          : STANDARD_DEFEAT,
      ],
    };
  }
  return {
    mode: 'skirmish',
    name: 'Skirmish',
    kind: 'Base Conquest',
    tagline: 'Build a base, mine Vitrix and Alloy, and break every rival commander.',
    win: [
      LAST_STANDING,
      ...(ctx.mutators?.wonders !== false ? [wonderRoute(WONDER_ASCENDANCE_DURATION)] : []),
      ...mutatorWinRoutes(ctx, { relic: true, sacred: true }),
    ],
    lose: [STANDARD_DEFEAT],
  };
}

function describeSiegeVariant(variant: SiegeVariant): string {
  const target = getSiegeTargetWaves(variant);
  if (target === null) {
    return 'Waves never stop. Score counts kills, waves cleared and time; Wonder and Relic wins are off.';
  }
  const bosses = siegeBossWaves(target);
  const bossText = bosses.length > 0 ? ` Leviathan bosses on waves ${joinList(bosses)}.` : '';
  return `Clear ${target} waves to win.${bossText} A Stage 3 Wonder wins at once.`;
}

function describeSiegeDifficulty(difficulty: SiegeDifficulty): string {
  const spec = SIEGE_PROTOCOL_CONFIG.difficulties[difficulty] ?? SIEGE_PROTOCOL_CONFIG.difficulties.standard;
  const base = SIEGE_PROTOCOL_CONFIG.difficulties.standard.baseBudget;
  const strength = (spec.baseBudget / base).toFixed(2);
  const elites = spec.eliteChance > 0 ? `, ${pct(spec.eliteChance)} elites` : '';
  return (
    `${secs(spec.graceSec)} to build up · waves ×${strength} · ${pct(spec.veterancyChance)} veterans${elites} · ` +
    `${pct(spec.multiVectorProb)} chance of extra portals`
  );
}

function describeSiegeDefeat(rule: string): string {
  if (rule === 'all_buildings') {
    return 'Out only when every structure, walls and turrets included, and every MCV is gone.';
  }
  return "Out once all essential buildings and MCVs are gone. Walls, defenses and storage don't count.";
}

function describeMonolithRole(role: SiegeRole, cfg: MonolithSiegeConfig): string {
  const res = MONOLITH_SIEGE_CONFIG.defenderResources[cfg.defenderResources];
  if (role === 'attacker') {
    return (
      `Storm the Citadel. Always start with ${count(res.attackerCredits)} VTX and ${count(res.attackerAlloy)} Alloy; ` +
      `fields near you hold up to ×${res.outerCrystalBoostMult.toFixed(2)}.`
    );
  }
  return (
    `Hold the walled Citadel with at least ${count(res.defenderCredits)} VTX and ${count(res.defenderAlloy)} Alloy. ` +
    `Nearby fields are cut to about ${pct(res.internalCrystalCapFrac)}.`
  );
}

function describeMonolithDuration(seconds: number): string {
  return `Orbital relief lands after ${Math.round(seconds / 60)} minutes. Defenders win if any of them still stands.`;
}

function describeMonolithTier(tier: CitadelTier): string {
  const t = MONOLITH_SIEGE_CONFIG.citadelTiers[tier] ?? MONOLITH_SIEGE_CONFIG.citadelTiers.standard;
  return (
    `T${t.yardTier} Yard behind T${t.wallTier} walls: ${t.gateCount} gates, ${t.wallTurretCount} wall turrets, ` +
    `${t.turretCount} bunkers, ${t.garrisonStrongpointCount} strongpoints of ${t.garrisonInfantryPerStrongpoint} infantry.`
  );
}

/** One line per operation; the map card beside the panel carries the full briefing. */
const GAUNTLET_OPERATION_LINES: Readonly<Record<string, string>> = Object.freeze({
  gauntlet_blackout: 'Megaplex infiltration: black out its Obelisk grid, then take down the Command Citadel.',
  gauntlet_cryo_pass: 'Canyon assault: clear the strongpoints, lure armor through Cryo leaks and beat the Leviathan.',
  gauntlet_causeway: 'Island raid: rebuild Holo-Bridges, dodge Sleeper Ambush Pods and wreck the Catalyst Cannons.',
});

/** The AI level that runs the Hostile Garrison for each Gauntlet difficulty (see the lobby's hostile slot). */
const GAUNTLET_GARRISON_AI: Readonly<Record<string, string>> = Object.freeze({
  standard: 'Normal',
  hard: 'Hard',
  brutal: 'Brutal',
});

function titleCase(word: string): string {
  return word.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

function describeGauntletLoadout(id: GauntletLoadoutId): string {
  const spec = GAUNTLET_LOADOUTS[id] ?? GAUNTLET_LOADOUTS.combined_arms;
  const parts = spec.units.map((u) => {
    const name = titleCase(UNITS[u.type]?.short || u.type);
    return u.count > 1 ? `${u.count} ${plural(name)}` : name;
  });
  return `Squad of ${spec.totalUnits}: ${joinList(parts)}.`;
}

function describeGauntletPlayers(players: number): string {
  if (players >= 2) return 'Two players run the operation together. Squad losses and the medal are shared.';
  return 'You run the whole operation alone.';
}

function describeDoomsdayCap(cap: SuperweaponCatalystCap, cooldownSec: number, name: string): string {
  const cd = secs(cooldownSec);
  if (cap === 1) return `One ${name} per commander, firing a Catalyst strike every ${cd}.`;
  if (cap === 'unlimited') return `No limit. Every ${name} you build adds another Catalyst strike every ${cd}.`;
  return `Up to ${cap} ${plural(name)} per commander, each recharging on its own every ${cd}.`;
}

function describeDoomsdayPace(pace: string): string {
  const mult = getSuperweaponEconomyMult(pace === 'overdrive' ? 'overdrive' : 'fast');
  const less = pct(1 - getSuperweaponTechTimeMult(pace === 'overdrive' ? 'overdrive' : 'fast'));
  return `Funds, storage and income ×${mult.toFixed(2)}. Tech, superweapons and Wonders take ${less} less time to build.`;
}

function describeDoomsdayWonder(seconds: number): string {
  return `A Stage 3 Wonder wins once it survives ${secs(seconds)}. Destroying or capturing it resets the clock.`;
}

function describeNomadicDepletion(rate: string): string {
  const scale = getNomadicReserveScale(rate === 'extreme' ? 'extreme' : 'fast');
  return `Every crystal field, vent and scrap pile starts at ${pct(scale)} and never regrows.`;
}

function describeNomadicSuddenDeath(on: boolean): string {
  if (on) return "Lose your Construction Yard and every MCV and you're out, even with an army left.";
  return "Normal elimination: you're out once all essential buildings and MCVs are gone.";
}

function describeNomadicCap(cap: number, refundMult: number): string {
  return `Up to ${cap} buildings, Yard included; walls, gates and wall turrets are free. Sell for ${pct(refundMult)} back.`;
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
    case 'gauntlet-operation':
      return GAUNTLET_OPERATION_LINES[value] ?? 'A commando operation with its own primary and secondary objectives.';
    case 'gauntlet-loadout':
      return describeGauntletLoadout(normalizeGauntletLoadoutId(value));
    case 'gauntlet-difficulty':
      return `The Hostile Garrison is commanded by the ${GAUNTLET_GARRISON_AI[value] ?? 'Normal'} AI.`;
    case 'gauntlet-players':
      return describeGauntletPlayers(Number(value) || 1);
    case 'doomsday-cap': {
      const cfg = normalizeSuperweaponRaceConfig(ctx.superweaponConfig as SuperweaponRaceConfig | null | undefined);
      const cap: SuperweaponCatalystCap = value === 'unlimited' ? 'unlimited' : value === '1' ? 1 : 2;
      const name = ctx.superweaponName?.trim() || 'superweapon';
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
