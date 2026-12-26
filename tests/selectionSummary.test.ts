import assert from 'node:assert/strict';
import { afterAll, test } from 'vite-plus/test';
import { BUILDINGS, FACTION_ORDER, RESEARCH, UNITS, resolveBuildingDef, resolveUnitDef } from '../src/game/config.js';
import { getEntityBadgeIcon, getEntityInspectorData, getMultiSelectionSummary } from '../src/game/entityStats.js';
import { Simulation } from '../src/game/simulation.js';
import type {
  BuildingState,
  EntityStatBadge,
  EntityStatRow,
  FactionId,
  SimulationLike,
  UnitState,
} from '../src/game/types.js';
import { loadLocaleCatalog, setActiveCatalog, SUPPORTED_LOCALES, type LocaleId } from '../src/i18n/index.js';
import { formatNumber, t } from '../src/i18n/format.js';
import { asSimLike, must } from './simBatchHelpers.js';

type Entity = UnitState | BuildingState;

const LOCALES: readonly LocaleId[] = [...SUPPORTED_LOCALES, 'qps'];
const english = await loadLocaleCatalog('en');
const catalogs = new Map<LocaleId, typeof english>([['qps', english]]);
for (const locale of SUPPORTED_LOCALES) catalogs.set(locale, await loadLocaleCatalog(locale));
const speak = (locale: LocaleId) => setActiveCatalog(locale, must(catalogs.get(locale)), english);
afterAll(() => speak('en'));

/** The summary read off the members' own cards: every number and chip a player sees on one card, added up. */
function summaryFromCards(sim: SimulationLike, entities: Entity[], isBuilding: boolean) {
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const sums = { dps: 0, speed: 0, power: 0 };
  const counts = { dps: 0, speed: 0, power: 0 };
  const buffs = new Map<string, EntityStatBadge>();
  let population = 0;
  for (const e of entities) {
    if (e.kind === 'unit') population += e.popCost ?? UNITS[e.type]?.popCost ?? 1;
    const card = getEntityInspectorData(sim, e);
    for (const { id, value } of card.stats) {
      if (id !== 'dps' && id !== 'speed' && id !== 'power') continue;
      const n = parseFloat(value);
      if (id === 'power' && !Number.isFinite(n)) continue;
      sums[id] += n || 0;
      counts[id]++;
    }
    for (const b of card.buffs) if (b.kind === 'buff' && !buffs.has(b.label)) buffs.set(b.label, b);
  }
  const row = (id: string, key: string, value: string, state: EntityStatRow['state'] = 'normal') => ({
    id,
    label: t(`uiHud.stats.label.${key}`),
    value,
    delta: '',
    state,
  });
  const stats: EntityStatRow[] = [];
  if (counts.dps) stats.push(row('totdps', 'squadDps', `${round1(sums.dps)}/s`));
  if (!isBuilding && counts.speed) stats.push(row('avgspd', 'avgSpeed', `${round1(sums.speed / counts.speed)}`));
  if (!isBuilding) stats.push(row('popcost', 'popCost', formatNumber(population)));
  if (isBuilding && counts.power) {
    const value = `${sums.power > 0 ? '+' : ''}${Math.round(sums.power)}⚡`;
    stats.push(row('netpwr', 'netPower', value, sums.power >= 0 ? 'buff' : 'debuff'));
  }
  stats.push(row('count', 'selected', `${entities.length}`));
  return { description: '', stats, buffs: [...buffs.values()].slice(0, 6) };
}

function assertSame(sim: SimulationLike, entities: Entity[], isBuilding: boolean, where: string): string[] {
  if (entities.length < 2) return [];
  const actual = getMultiSelectionSummary(sim, entities, isBuilding);
  const expected = summaryFromCards(sim, entities, isBuilding);
  assert.deepEqual(actual, expected, where);
  assert.deepEqual(actual.buffs.map(getEntityBadgeIcon), expected.buffs.map(getEntityBadgeIcon), where);
  return actual.buffs.map((b) => b.label);
}

function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

const skirmish = (faction: FactionId, rival: FactionId, isHuman: boolean, seed: number) =>
  new Simulation({
    mapId: 'rustbasin',
    seed,
    startingCredits: 20000,
    slots: [faction, rival].map((f, i) => ({ faction: f, allianceTeam: i + 1, isHuman, difficulty: 'hard' })),
  });

test('a squad summary equals its members’ cards added up, all through AI matches, in every language', () => {
  const pick = random(7);
  let compared = 0;
  for (const [i, faction] of FACTION_ORDER.entries()) {
    const sim = skirmish(faction as FactionId, FACTION_ORDER[(i + 1) % 5] as FactionId, false, 31781 + i);
    const at = must(sim.buildings.find((b) => b.team === 0));
    // Armies on the field from the start, so shots, wrecks and retreats begin at once.
    for (const [n, type] of ['tank', 'rocket', 'scout', 'droid', 'flamer', 'siege', 'gunship'].entries())
      for (const team of [0, 1])
        for (let k = 0; k < 4; k++) sim.spawnUnit(team, type, at.x + 14 + n * 3, at.z + 14 + team * 12 + k * 3);
    for (let tick = 1; tick <= 600; tick++) {
      sim.step(0.05);
      if (tick % 60) continue;
      const view = asSimLike(sim);
      for (const viewer of [0, 1, -1]) {
        view.localTeam = viewer;
        for (const isBuilding of [false, true]) {
          const all = (isBuilding ? sim.buildings : sim.units) as Entity[];
          const own = all.filter((e) => viewer < 0 || e.team === viewer);
          for (const squad of [own, own.filter(() => pick() < 0.4).reverse()]) {
            speak(LOCALES[compared++ % LOCALES.length]);
            assertSame(view, squad, isBuilding, `${faction} tick ${tick} viewer ${viewer}`);
          }
        }
      }
    }
  }
  assert.equal(compared, 600);
});

test('it also holds for every unit and building type in every faction, with upgrades, ranks, auras and brownouts', () => {
  const next = random(11);
  const maybe = <T>(value: T, share = 0.25): T | undefined => (next() < share ? value : undefined);
  const labels = new Set<string>();
  const upgrades = Object.keys(RESEARCH);
  for (const faction of FACTION_ORDER as readonly FactionId[]) {
    const sim = skirmish(faction, FACTION_ORDER[0] as FactionId, true, 5);
    const view = asSimLike(sim);
    const unit = must(sim.units[0]);
    const yard = must(sim.buildings.find((b) => b.team === 0));
    const ship = must(sim.spawnUnit(0, 'leviathan', unit.x + 6, unit.z + 6));
    for (let round = 0; round < 20; round++) {
      const units = Object.keys(UNITS).map((type, i) => {
        const def = must(resolveUnitDef(type, faction));
        return {
          ...unit,
          id: 90000 + i,
          type,
          team: next() < 0.8 ? 0 : 1,
          category: def.category,
          flying: def.flying,
          weapon: def.weapon,
          speed: (def.speed ?? 0) * (1 + next() * 0.3),
          x: unit.x + next() * 60,
          z: unit.z + next() * 60,
          vetRank: Math.floor(next() * 3),
          scrapTier: Math.floor(next() * 3),
          empTimer: maybe(next() * 3) ?? 0,
          anchored: maybe(true, 0.1),
          stealthed: maybe(true, 0.1),
          inSteamCloud: maybe(true),
          harpoonedTimer: maybe(1, 0.1),
          morphProgress: maybe(next(), 0.1),
          overshield: maybe(next() * 90, 0.1),
          overshieldTimer: 1,
          selfRepairDronesMax: Math.floor(next() * 3),
          selfRepairDrones: Math.floor(next() * 3),
          selfRepairActive: next() < 0.5,
        } as unknown as Entity;
      });
      const buildings = Object.keys(BUILDINGS).map((type, i) => {
        const def = must(resolveBuildingDef(type, faction));
        return {
          ...yard,
          id: 95000 + i,
          type,
          team: next() < 0.8 ? 0 : 1,
          weapon: def.weapon,
          requiresPower: (def.power || 0) < 0,
          yardTier: 1 + Math.floor(next() * 4),
          wallTier: 1 + Math.floor(next() * 3),
          poweredOff: next() < 0.15,
          empTimer: maybe(next() * 3) ?? 0,
          furnaceStacks: Math.floor(next() * 3),
          harmonicTier: Math.floor(next() * 3),
          siphonPower: maybe(Math.floor(next() * 40)),
          flightCount: Math.floor(next() * 3),
          socketedCores: maybe(1 + Math.floor(next() * 3), 0.1),
          _isFogGhost: next() < 0.15,
        } as unknown as Entity;
      });
      for (const team of sim.teams) {
        // Late rounds hold nearly everything; early ones little, so the chip limit is not always reached.
        team.research = new Set(upgrades.filter(() => next() < round / 20));
        team.lowPower = next() < 0.3;
        team.upkeepShortfallSec = maybe(next() * 120) ?? 0;
      }
      const cores = Math.floor(next() * 4);
      const strategy = must(sim.strategy);
      const { getDoctrineBonuses, getAdjacencyBonus, getWonderBonuses } = Object.getPrototypeOf(
        strategy
      ) as typeof strategy;
      strategy.getDoctrineBonuses = (team) => ({
        ...must(getDoctrineBonuses).call(strategy, team),
        ...(round % 4 === 1 ? { doctrineId: 'test', name: `Doctrine ${team}`, damageMult: 1.1, speedMult: 1.07 } : {}),
      });
      strategy.getAdjacencyBonus = (building) => ({
        ...must(getAdjacencyBonus).call(strategy, building),
        powerBonus: Number(building?.id) % 3,
        prodSpeedMult: 1 + (Number(building?.id) % 4) / 10,
        wallBastionBonus: Number(building?.id) % 5 === 0,
        bastionFireRateMult: 1.1 + (Number(building?.id) % 2) / 10,
        tags: ['power_district', 'powered_hub', 'relay_boost'].slice(Number(building?.id) % 3),
      });
      strategy.getWonderBonuses = (team) => ({
        ...must(getWonderBonuses).call(strategy, team),
        active: round % 5 === 2 && team === 0,
        damageMult: 1.1,
      });
      must(sim.relics).getTeamCoreCount = (team) => (team === 0 ? cores : 1);
      sim.isUnitBehindFriendlyWall = (u) => Number((u as Partial<UnitState>).id) % 4 === round % 9;
      sim.getCoverDamageMultiplier = (u) => (round % 3 ? 1 : 1 - (Number((u as Partial<UnitState>).id) % 4) / 10);
      Object.assign(must(sim.disasters), { acidSurgeActive: round % 6 === 3 });
      for (const viewer of [0, 1, -1]) {
        view.localTeam = viewer;
        for (const [squad, isBuilding] of [
          [[ship, ...units, ...units.map((u) => ({ ...u, id: u.id + 500, vetRank: 1 }))], false],
          [units.filter(() => next() < 0.2), false],
          [buildings, true],
          [buildings.filter(() => next() < 0.2), true],
        ] as [Entity[], boolean][]) {
          speak(LOCALES[Math.floor(next() * LOCALES.length)]);
          for (const l of assertSame(view, squad, isBuilding, `${faction} round ${round}`)) labels.add(l);
        }
      }
    }
  }
  assert.ok(labels.size > 200, `${labels.size} different chips compared`);
});

test('a Legend in the squad counts with the speed its card prints', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 31781,
    enableAI: false,
    playerFaction: 'chitin',
    legendSeats: { 0: { chitin: 'first' } },
  });
  const hero = must(sim.units.find((u) => sim.legends.owner(u.id)));
  hero.speed = 7.35;
  for (const locale of LOCALES) {
    speak(locale);
    assertSame(asSimLike(sim), [hero, ...sim.units.filter((u) => u.team === 0 && u !== hero)], false, locale);
  }
});

test('more units of the same kind add no text work and no team lookups', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, enableAI: false });
  const tank = must(sim.spawnUnit(0, 'tank', sim.units[0].x + 4, sim.units[0].z + 4));
  must(sim.teams[0]).research = new Set(['upg_armor_hp', 'upg_voltaic_ammo']);
  let teamLookups = 0;
  const strategy = must(sim.strategy);
  const wonder = must(strategy.getWonderBonuses).bind(strategy);
  strategy.getWonderBonuses = (team) => {
    teamLookups++;
    return wonder(team);
  };
  let messages = 0;
  const counted = new Proxy(
    { ...english },
    {
      getOwnPropertyDescriptor(target, key) {
        messages++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    }
  );
  const cost = (count: number) => {
    const squad = Array.from({ length: count }, (_, i) => ({ ...tank, id: 90000 + i }));
    messages = teamLookups = 0;
    getMultiSelectionSummary(asSimLike(sim), squad, false);
    return { messages, teamLookups };
  };
  setActiveCatalog('en', counted, english);
  const pair = cost(2);
  assert.ok(pair.messages > 0, 'the counter sees translations');
  assert.equal(pair.teamLookups, 1);
  assert.deepEqual(cost(200), pair);
});
