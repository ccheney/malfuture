import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUILDINGS,
  GAUNTLET_LOADOUTS,
  MONOLITH_SIEGE_CONFIG,
  NOMADIC_PROTOCOL_CONFIG,
  SIEGE_PROTOCOL_CONFIG,
  SUPERWEAPON_RACE_CONFIG,
  getDefName,
  getSuperweaponTechTimeMult,
} from '../src/game/config.js';
import { ASCENDANCE_DURATION } from '../src/game/relicSystem.js';
import { WONDER_ASCENDANCE_DURATION } from '../src/game/strategySystem.js';
import { SACRED_VICTORY_DURATION } from '../src/game/worldMechanics.js';
import { initI18n, t } from '../src/i18n/index.js';
import {
  MODE_SETTING_DATASET_KEYS,
  MODE_SETTING_FIELDS,
  describeModeSetting,
  getModeBrief,
  getModeSettingValue,
  readModeSettingButton,
  type BriefRoute,
  type LobbyBriefContext,
  type LobbyGameMode,
  type ModeBrief,
  type ModeSettingField,
} from '../src/ui/lobbyModeBriefs.js';
import type { MonolithDefenderResources, SuperweaponEconomyPace } from '../src/game/types.js';

const MODES: readonly LobbyGameMode[] = [
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'tactical_gauntlet',
  'superweapon_race',
  'nomadic_mcv',
];
const html = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8');

/** Every option value index.html offers for a setting, read from its buttons' data-* attribute. */
function optionValuesInHtml(field: ModeSettingField): string[] {
  const attr = `data-${field}`;
  const values = [...html.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g'))].map((m) => m[1]);
  return [...new Set(values)];
}

const texts = (routes: readonly BriefRoute[]): string[] => routes.map((r) => r.text);
const ALL_VICTORY_MUTATORS = { relics: true, relicVictory: true, sacredVictory: true } as const;
const EXPECTED_SKIRMISH_WIN = [
  'Last team standing',
  `Stage 3 Wonder for ${WONDER_ASCENDANCE_DURATION}s`,
  `Relics for ${ASCENDANCE_DURATION}s`,
  `3 Resonators for ${SACRED_VICTORY_DURATION}s`,
] as const;

test('every mode has a kind, a one-line tagline, at least one win route and one lose line', () => {
  const briefs: Array<[LobbyGameMode, ModeBrief]> = [
    ...MODES.map((mode): [LobbyGameMode, ModeBrief] => [mode, getModeBrief(mode)]),
    ['monolith_siege', getModeBrief('monolith_siege', { monolithRole: 'attacker' })],
  ];
  for (const [mode, brief] of briefs) {
    assert.equal(brief.mode, mode);
    assert.ok(brief.name.length > 0, mode);
    assert.ok(brief.kind.length > 0, mode);
    assert.ok(brief.tagline.length > 20, mode);
    assert.ok(brief.kind.length + brief.tagline.length <= 90, `${mode} kind and tagline fit one line`);
    assert.ok(brief.win.length >= 1, mode);
    assert.ok(brief.lose.length >= 1, mode);
    for (const route of [...brief.win, ...brief.lose]) {
      assert.ok(route.text.length > 0 && route.text.length <= 40, `${mode}: ${route.text}`);
      assert.ok(route.detail.length > route.text.length, `${mode}: ${route.text} has a fuller tooltip`);
    }
  }
});

test('win routes follow the mode config and the victory mutators', () => {
  const allOn = ALL_VICTORY_MUTATORS;
  const skirmish = getModeBrief('skirmish', { mutators: allOn });
  assert.deepEqual(texts(skirmish.win), EXPECTED_SKIRMISH_WIN);
  const skirmishLine = texts(skirmish.win).join(' or ');
  assert.ok(skirmishLine.length <= 92, `Skirmish win line fits one row: ${skirmishLine}`);

  const noRelics = getModeBrief('skirmish', {
    mutators: { relics: false, relicVictory: true, sacredVictory: false },
  });
  assert.deepEqual(texts(noRelics.win), ['Last team standing', `Stage 3 Wonder for ${WONDER_ASCENDANCE_DURATION}s`]);

  const doomsday = getModeBrief('superweapon_race', {
    superweaponConfig: { wonderCountdownSec: 120 },
  });
  assert.equal(doomsday.win[0].text, 'Stage 3 Wonder for 120s');
  assert.match(doomsday.win[0].detail, /resets the clock/);

  const endless = getModeBrief('siege_protocol', {
    siegeConfig: { variant: 'endless' },
    mutators: allOn,
  });
  assert.equal(endless.win.length, 1);
  assert.match(endless.win[0].text, /^None/);

  const holdout = getModeBrief('siege_protocol', {
    siegeConfig: { variant: 'holdout_20' },
    mutators: allOn,
  });
  assert.deepEqual(texts(holdout.win), ['Clear wave 20', 'Stage 3 Wonder', `Relics for ${ASCENDANCE_DURATION}s`]);
  assert.match(holdout.win[1].detail, /no countdown/);

  const allBuildings = getModeBrief('siege_protocol', {
    siegeConfig: { defeatRule: 'all_buildings' },
  });
  assert.match(allBuildings.lose[0].text, /every structure/);

  const defender = getModeBrief('monolith_siege', { monolithConfig: { siegeDurationSec: 900 } });
  assert.deepEqual(texts(defender.win), ['Hold out for 15 min', 'Every Attacker out']);
  assert.match(defender.lose[0].detail, /Citadel falls/);
  const attacker = getModeBrief('monolith_siege', {
    monolithConfig: { siegeDurationSec: 1500 },
    monolithRole: 'attacker',
    mutators: allOn,
  });
  assert.deepEqual(
    texts(attacker.win),
    ['Every Defender out'],
    'Monolith Siege turns off Wonder, Relic and Sacred wins'
  );
  assert.match(attacker.win[0].detail, /25 min/);
  assert.deepEqual(texts(attacker.lose), ['Relief lands', 'All essential buildings and MCVs lost']);
  assert.match(attacker.lose[1].detail, /never built anything, your army keeps you in/);

  const gauntlet = getModeBrief('tactical_gauntlet', { mutators: allOn });
  assert.deepEqual(
    texts(gauntlet.win),
    ['Every primary objective'],
    'Gauntlet has one win route, whatever the mutators'
  );
  assert.match(gauntlet.lose[0].detail, /Skydrop/);

  const sdOff = getModeBrief('nomadic_mcv', { nomadicConfig: { suddenDeathMcv: false } });
  const sdOn = getModeBrief('nomadic_mcv', { nomadicConfig: { suddenDeathMcv: true } });
  assert.notEqual(sdOff.lose[0].text, sdOn.lose[0].text);
  assert.match(sdOn.lose[0].text, /Construction Yard/);
});

test('index.html gives every mode setting a label, a description line and buttons the module reads', () => {
  for (const mode of MODES) {
    for (const field of MODE_SETTING_FIELDS[mode]) {
      assert.ok(html.includes(`id="${field}-desc"`), `${field} has a description line`);
      assert.ok(html.includes(`id="${field}-label"`), `${field} has a label`);
      assert.ok(html.includes(`aria-describedby="${field}-desc"`), `${field} group points at its line`);
      const values = optionValuesInHtml(field);
      assert.ok(values.length >= 2, `${field} offers options`);
      for (const value of values) {
        const key = MODE_SETTING_DATASET_KEYS[field];
        assert.deepEqual(readModeSettingButton({ dataset: { [key]: value } }), { field, value });
      }
    }
  }
  assert.ok(html.includes('id="lobby-mode-brief"'));
  assert.equal(readModeSettingButton({ dataset: { credits: '1500' } }), null);
  assert.equal(readModeSettingButton(null), null);
});

test('every option of every mode setting has its own description', () => {
  for (const mode of MODES) {
    for (const field of MODE_SETTING_FIELDS[mode]) {
      const lines = optionValuesInHtml(field).map((v) => describeModeSetting(field, v));
      for (const line of lines) {
        assert.ok(line.length > 20, `${field}: ${line}`);
        assert.ok(line.length <= 100, `${field} line fits one row: ${line}`);
      }
      assert.equal(new Set(lines).size, lines.length, `${field} options read differently`);
    }
  }
});

test('setting descriptions take their numbers from the mode config tables', () => {
  for (const [id, spec] of Object.entries(SIEGE_PROTOCOL_CONFIG.difficulties)) {
    const line = describeModeSetting('siege-difficulty', id);
    assert.ok(line.includes(`${spec.graceSec}s`), line);
    assert.ok(line.includes(`${Math.round(spec.veterancyChance * 100)}% veterans`), line);
    assert.ok(line.includes(`${Math.round(spec.multiVectorProb * 100)}%`), line);
    const strength = (spec.baseBudget / SIEGE_PROTOCOL_CONFIG.difficulties.standard.baseBudget).toFixed(2);
    assert.ok(line.includes(`×${strength}`), line);
    assert.equal(line.includes('elites'), spec.eliteChance > 0, line);
  }

  assert.match(describeModeSetting('siege-variant', 'holdout_15'), /15 waves.*waves 10 and 15/);
  assert.match(describeModeSetting('siege-variant', 'holdout_20'), /20 waves.*waves 10, 15 and 20/);
  assert.match(describeModeSetting('siege-variant', 'endless'), /never stop/);

  for (const [id, res] of Object.entries(MONOLITH_SIEGE_CONFIG.defenderResources)) {
    const monolithConfig = { defenderResources: id as MonolithDefenderResources };
    const def = describeModeSetting('monolith-role', 'defender', { monolithConfig });
    const atk = describeModeSetting('monolith-role', 'attacker', { monolithConfig });
    assert.ok(def.includes(`${res.defenderCredits.toLocaleString('en-US')} VTX`), def);
    assert.ok(def.includes(`${res.defenderAlloy.toLocaleString('en-US')} Alloy`), def);
    assert.ok(def.includes(`${Math.round(res.internalCrystalCapFrac * 100)}%`), def);
    assert.ok(atk.includes(`${res.attackerCredits.toLocaleString('en-US')} VTX`), atk);
    assert.ok(atk.includes(`×${res.outerCrystalBoostMult.toFixed(2)}`), atk);
    assert.ok(def.length <= 100 && atk.length <= 100, `${def} / ${atk}`);
  }
  for (const sec of Object.keys(MONOLITH_SIEGE_CONFIG.durations)) {
    assert.ok(describeModeSetting('monolith-duration', sec).includes(`after ${Number(sec) / 60} minutes`));
  }
  for (const [tier, spec] of Object.entries(MONOLITH_SIEGE_CONFIG.citadelTiers)) {
    const line = describeModeSetting('monolith-tier', tier);
    assert.ok(line.startsWith(`T${spec.yardTier} Yard`), line);
    assert.ok(line.includes(`${spec.wallTurretCount} wall turrets`), line);
    assert.ok(
      line.includes(`${spec.garrisonStrongpointCount} strongpoints of ${spec.garrisonInfantryPerStrongpoint}`),
      line
    );
  }

  for (const [id, spec] of Object.entries(GAUNTLET_LOADOUTS)) {
    const line = describeModeSetting('gauntlet-loadout', id);
    assert.ok(line.startsWith(`Squad of ${spec.totalUnits}: `), line);
    const counted = spec.units.reduce((n, u) => n + u.count, 0);
    assert.equal(counted, spec.totalUnits, `${id} unit counts add up to its squad size`);
  }

  const cooldown = SUPERWEAPON_RACE_CONFIG.defaults.catalystCooldownSec;
  for (const cap of ['1', '2', 'unlimited']) {
    assert.ok(describeModeSetting('doomsday-cap', cap).includes(`${cooldown}s`));
  }
  assert.ok(describeModeSetting('doomsday-cap', '30').includes('Up to 2'), 'unknown cap reads as the default');
  assert.match(describeModeSetting('doomsday-cap', '1'), /^One superweapon per commander/);
  // Every faction names its superweapon; the line uses the local commander's name and still fits one row
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    const superweaponName = getDefName(BUILDINGS.superweapon, faction);
    for (const cap of ['1', '2', 'unlimited']) {
      const line = describeModeSetting('doomsday-cap', cap, { superweaponName });
      assert.ok(line.includes(superweaponName), line);
      assert.ok(line.length <= 100, line);
    }
  }

  for (const [pace, spec] of Object.entries(SUPERWEAPON_RACE_CONFIG.economyPaces)) {
    const line = describeModeSetting('doomsday-pace', pace);
    assert.ok(line.includes(`×${spec.economyMult.toFixed(2)}`), line);
    assert.ok(
      line.includes(`${Math.round((1 - getSuperweaponTechTimeMult(pace as SuperweaponEconomyPace)) * 100)}% less time`),
      line
    );
  }
  for (const sec of SUPERWEAPON_RACE_CONFIG.wonderCountdowns) {
    assert.ok(describeModeSetting('doomsday-wonder', String(sec)).includes(`${sec}s`));
  }

  for (const [rate, spec] of Object.entries(NOMADIC_PROTOCOL_CONFIG.depletionRates)) {
    assert.ok(describeModeSetting('nomadic-depletion', rate).includes(`${Math.round(spec.reserveScale * 100)}%`));
  }
  const refund = Math.round(NOMADIC_PROTOCOL_CONFIG.defaults.salvageRefundMult * 100);
  assert.match(describeModeSetting('nomadic-cap', '10'), /Your Yard takes 1 of 10 slots/);
  assert.match(describeModeSetting('siege-variant', 'holdout_20'), /^Clear 20 waves/);
  assert.ok(describeModeSetting('nomadic-cap', '20').includes(`${refund}%`));
  assert.ok(
    describeModeSetting('nomadic-cap', '14', {
      nomadicConfig: { salvageRefundMult: 0.6 },
    }).includes('60%')
  );
});

test('the selected value of each setting reads back as its button value', () => {
  const ctx: LobbyBriefContext = {
    siegeConfig: { variant: 'holdout_15', difficulty: 'brutal', defeatRule: 'all_buildings' },
    superweaponConfig: {
      catalystCap: 'unlimited',
      economyPace: 'overdrive',
      wonderCountdownSec: 240,
    },
    nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: false, buildingCap: 20 },
    monolithConfig: { siegeDurationSec: 1500, citadelTier: 'fortified' },
    monolithRole: 'attacker',
    gauntletConfig: {
      operationId: 'gauntlet_causeway',
      loadout: 'heavy_breacher',
      difficulty: 'brutal',
    },
    gauntletPlayers: 2,
  };
  const expected: Record<ModeSettingField, string> = {
    'siege-variant': 'holdout_15',
    'siege-difficulty': 'brutal',
    'siege-defeat': 'all_buildings',
    'doomsday-cap': 'unlimited',
    'doomsday-pace': 'overdrive',
    'doomsday-wonder': '240',
    'nomadic-depletion': 'extreme',
    'nomadic-sudden-death': 'off',
    'nomadic-cap': '20',
    'monolith-role': 'attacker',
    'monolith-duration': '1500',
    'monolith-tier': 'fortified',
    'gauntlet-operation': 'gauntlet_causeway',
    'gauntlet-loadout': 'heavy_breacher',
    'gauntlet-difficulty': 'brutal',
    'gauntlet-players': '2',
  };
  const activeFields = new Set<ModeSettingField>(Object.values(MODE_SETTING_FIELDS).flat());
  for (const [field, value] of Object.entries(expected) as Array<[ModeSettingField, string]>) {
    assert.equal(getModeSettingValue(field, ctx), value, field);
    if (activeFields.has(field)) {
      assert.ok(optionValuesInHtml(field).includes(value), `${field}=${value} is a button in index.html`);
    }
  }
  assert.equal(getModeSettingValue('doomsday-cap', {}), String(SUPERWEAPON_RACE_CONFIG.defaults.catalystCap));
});

test('mode briefs and setting descriptions interpolate every placeholder with the English catalog loaded', async () => {
  await initI18n({ locale: 'en', applyDom: false });
  const uninterpolated = /\{[a-zA-Z0-9_]+\}/;

  assert.deepEqual(texts(getModeBrief('skirmish', { mutators: ALL_VICTORY_MUTATORS }).win), EXPECTED_SKIRMISH_WIN);
  assert.deepEqual(texts(getModeBrief('monolith_siege', { monolithConfig: { siegeDurationSec: 900 } }).win), [
    'Hold out for 15 min',
    'Every Attacker out',
  ]);

  for (const mode of MODES) {
    const brief = getModeBrief(mode, { mutators: ALL_VICTORY_MUTATORS });
    for (const str of [
      brief.name,
      brief.kind,
      brief.tagline,
      ...brief.win.flatMap((r) => [r.text, r.detail]),
      ...brief.lose.flatMap((r) => [r.text, r.detail]),
    ]) {
      assert.doesNotMatch(str, uninterpolated, `${mode} brief left placeholder in "${str}"`);
    }
    for (const field of MODE_SETTING_FIELDS[mode]) {
      for (const value of optionValuesInHtml(field)) {
        const line = describeModeSetting(field, value);
        assert.doesNotMatch(line, uninterpolated, `${field}=${value} left placeholder in "${line}"`);
      }
    }
  }

  assert.match(describeModeSetting('siege-variant', 'holdout_20'), /^Clear 20 waves/);
  assert.match(describeModeSetting('gauntlet-loadout', 'combined_arms'), /^Squad of \d+:/);
  assert.equal(
    t('uiFront.tech.tooltipMeta', { cost: '$500', power: ' · -15 PWR', reqs: 'Barracks' }),
    '$500 · -15 PWR · Req: Barracks'
  );
});
