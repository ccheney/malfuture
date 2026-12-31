import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { objectiveDoneFlag } from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignMissionId } from '../src/game/campaign/types.js';
import { CampaignCoach, type CampaignControls } from '../src/ui/campaignCoach.js';
import { factionLesson, advanceTactic, type CampaignGuideState } from '../src/ui/campaignFactionGuide.js';
import { BUILDINGS, getDefName } from '../src/game/config.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { createMemoryStorage } from '../src/ui/domUtils.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const view: CampaignControls = {
  selectedIds: [],
  cameraX: 50,
  cameraZ: 40,
  height: 30,
  groupCount: 0,
  placing: false,
  paused: false,
};
function fixture() {
  const harness = installFrontHarness({ bodyQuery: true });
  const rail = document.createElement('div');
  const actions = document.createElement('div');
  actions.className = 'chud-rail-actions';
  rail.appendChild(actions);
  const memory = createMemoryStorage();
  const start = (id: CampaignMissionId) => new CampaignCoach(getCampaignMission(id)!, rail, memory.storage);
  const text = () => rail.querySelector('p')?.textContent ?? '';
  return { rail, start, text, storage: memory.storage, restore: harness.restore };
}
test('field guide follows selection, movement and camera controls across a restart', () => {
  const { rail, start, text, restore } = fixture();
  try {
    const coach = start('ironbloom-01');
    coach.update(view, 0, 4, 0);
    assert.match(text(), /Left-click.*Striker.*drag a box.*Right-click/);
    coach.update({ ...view, paused: true }, 1, 4, 0);
    assert.match(text(), /Left-click/);
    coach.update(view, 1, 4, 0);
    assert.match(text(), /Right-click.*lay-by/);
    coach.command('move', { unitIds: [5] });
    coach.update(view, 1, 4, 0);
    assert.match(text(), /camera/);
    coach.update({ ...view, cameraX: 60 }, 1, 4, 0);
    assert.match(text(), /drag a box/);
    coach.dispose();
    const next = start('ironbloom-01');
    assert.match(text(), /Right-click/, 'movement is visible immediately on a fresh deployment');
    next.update(view, 2, 4, 0);
    assert.match(text(), /Right-click/);
    next.command('move', { unitIds: [2, 3] });
    next.update(view, 2, 4, 0);
    assert.match(text(), /wheel/);
    next.update({ ...view, height: 25 }, 2, 4, 0);
    assert.match(text(), /mission log/);
    next.command('book');
    next.update({ ...view, height: 25 }, 2, 4, 0);
    assert.match(text(), /Ctrl/);
    next.command('attackTarget', { unitIds: [2, 3] });
    next.update(view, 2, 4, 0);
    assert.match(text(), /Ctrl/, 'A direct attack does not teach attack-move');
    next.command('move', { attackMove: true });
    next.update(view, 2, 4, 0);
    assert.equal(rail.querySelector<HTMLElement>('.chud-guide')!.hidden, true);
    next.dispose();
    assert.equal(rail.querySelector('.chud-guide'), null);
  } finally {
    restore();
  }
});

test('later lessons only appear when unlocked and the guide can be disabled across factions', () => {
  const { rail, start, text, restore } = fixture();
  try {
    for (const faction of CAMPAIGN_COMMAND_ORDER) {
      const lesson = start((faction + '-01') as CampaignMissionId);
      lesson.update(view, 0, 4, 0);
      assert.match(text(), /Left-click/);
      lesson.dispose();
    }
    const coach = start('ironbloom-02');
    coach.update(view, 0, 2, 1);
    assert.match(text(), /minimap/);
    coach.command('minimap');
    coach.update(view, 0, 2, 1);
    assert.match(text(), /Structures/);
    coach.update({ ...view, placing: true }, 0, 2, 1);
    assert.match(text(), /footprint/);
    coach.update(view, 0, 2, 2);
    assert.match(text(), /training/);
    coach.command('trainUnit');
    coach.update(view, 0, 2, 2);
    assert.match(text(), /new units/);
    const off = rail.querySelector('.chud-guide')!.querySelectorAll('button')[1];
    off.click();
    coach.dispose();
    const again = start('chitin-01');
    again.update(view, 0, 5, 0);
    assert.equal(rail.querySelector<HTMLElement>('.chud-guide')!.hidden, true);
    rail.querySelector<HTMLButtonElement>('.chud-rail-actions')!.querySelector('button')!.click();
    assert.match(text(), /Left-click/);
    again.dispose();
  } finally {
    restore();
  }
});

type Structure = NonNullable<CampaignGuideState['buildings']>[number];
function structure(id: number, type: string, tx: number, extra: Partial<Structure> = {}): Structure {
  const { w, h } = BUILDINGS[type];
  return Object.freeze({
    id,
    type,
    team: 0,
    hp: 200,
    tx,
    tz: 10,
    w,
    h,
    x: (tx + w / 2) * TILE_SIZE,
    z: (10 + h / 2) * TILE_SIZE,
    ...extra,
  });
}
const yard = structure(1, 'yard', 3);
const turbine = structure(2, 'power', 10);
const refinery = structure(3, 'refinery', 23);
const bunker = structure(4, 'droidbay', 16);
const empty = { buildings: [yard] };

test('Ironbloom checks the actual bunker footprint and online turbines, including recovery after a distant placement', () => {
  const { rail, start, text, restore } = fixture();
  try {
    const coach = start('ironbloom-02');
    const title = () => rail.querySelector('strong')!.textContent;
    const update = (buildings: readonly Structure[], tx?: number, type = 'droidbay', valid = true) => {
      coach.update(
        { ...view, placing: tx !== undefined, placement: tx === undefined ? null : { type, tx, tz: 10, valid } },
        0,
        4,
        buildings.length,
        { buildings }
      );
    };
    update([yard]);
    assert.match(title()!, /FOUNDRY.*Blast-Stack/);
    assert.match(text(), /Bunker within 3 tiles.*20%.*35%/);
    update([yard, refinery, structure(5, 'power', 10, { team: 1 })]);
    assert.match(title()!, /Blast-Stack/);
    update([yard, { ...turbine, buildProgress: 0.5 }]);
    assert.match(title()!, /Building .*Turbine/);
    update([yard, turbine]);
    assert.match(title()!, /Smelter Refinery/);
    update([yard, turbine, refinery], 16, 'droidbay', false);
    assert.match(text(), /blocked/);
    update([yard, turbine, refinery], 17);
    assert.match(text(), /Outside furnace range/);
    update([yard, turbine, refinery], 16);
    assert.match(text(), /20% training bonus/);
    const base = [yard, turbine, refinery, bunker];
    update([...base.slice(0, 3), { ...bunker, buildProgress: 0.6 }]);
    assert.match(text(), /Once complete/);
    update(base);
    assert.match(text(), /20% training bonus.*UGVs.*K-9/);
    for (const extra of [{ team: 1 }, { hp: 0 }, { poweredOff: true }, { buildProgress: 0.4 }, { empTimer: 0.5 }]) {
      update([...base, structure(5, 'power', 21, extra)]);
      assert.match(text(), /20% training bonus/);
    }
    update(base, 21, 'power');
    assert.match(text(), /full 35%/);
    update([...base, structure(5, 'power', 21)]);
    assert.match(text(), /full 35%/);
    update([yard, { ...turbine, poweredOff: true }, refinery, bunker]);
    assert.match(text(), /Switch its power/);
    update([yard, turbine, refinery, structure(4, 'droidbay', 17)]);
    assert.match(text(), /No furnace bonus.*3 tiles/);
    coach.command('trainUnit');
    update(base);
    assert.match(text(), /minimap/);
    coach.dispose();
  } finally {
    restore();
  }
});

test('each first base uses the command’s actual production names and faction benefits', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const mission = getCampaignMission(`${faction}-02`)!;
    const lesson = factionLesson(mission, empty)!;
    assert.ok(lesson.title.includes(getDefName(BUILDINGS.power, faction)));
    assert.ok(
      factionLesson(mission, { buildings: [yard, turbine, refinery] })!.title.includes(
        getDefName(BUILDINGS.droidbay, faction)
      )
    );
    const key = {
      ironbloom: /20%/,
      glassbone: /16 tiles/,
      chitin: /roots/,
      aurelia: /50 power in reserve.*4 extra credits per second.*shields/,
      rustborn: /80% speed/,
    }[faction];
    assert.match(lesson.text, key);
  }
  const glass = getCampaignMission('glassbone-02')!;
  assert.match(factionLesson(glass, empty, { type: 'power', tx: 8, tz: 10, valid: true })!.text, /In range/);
  assert.match(factionLesson(glass, empty, { type: 'power', tx: 29, tz: 10, valid: true })!.text, /Too far/);
  const cells = [
    { ...turbine, harmonicTier: 1 },
    { ...turbine, id: 7, harmonicTier: 1 },
  ];
  assert.match(factionLesson(glass, { buildings: [yard, refinery, ...cells] })!.text, /No prism link/);
  assert.match(
    factionLesson(glass, { buildings: [{ ...yard, harmonicTier: 2 }, refinery, ...cells] })!.text,
    /10 extra/
  );
  for (const id of ['rustborn-02', 'chitin-02'] as const) {
    const mission = getCampaignMission(id)!;
    const stages = [[yard], [yard, turbine], [yard, turbine, refinery], [yard, turbine, refinery, bunker]];
    assert.equal(new Set(stages.map((buildings) => factionLesson(mission, { buildings })!.text)).size, 4);
  }
  const aurelia = getCampaignMission('aurelia-02')!;
  const at = (spare: number) =>
    factionLesson(aurelia, {
      buildings: [yard, turbine, refinery],
      teams: [{ powerProduced: 200, powerConsumed: 200 - spare }],
    })!.text;
  assert.match(at(49.9), /Reach 50/);
  assert.match(at(50), /paying 4/);
  assert.match(at(150), /paying 8/);
});

test('the workshop and radar lessons follow real production prerequisites and completed research', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const mission = getCampaignMission(`${faction}-03`)!;
    const research = mission.chapterPlans.research[0];
    const buildings = [yard, turbine, refinery, bunker];
    const lesson = () => factionLesson(mission, { buildings })!;
    assert.ok(lesson().title.includes(getDefName(BUILDINGS.extractor, faction)));
    buildings.push(structure(5, 'extractor', 30));
    assert.match(lesson().title, /Upgrade/);
    buildings[0] = { ...yard, yardTier: 2 };
    assert.ok(lesson().title.includes(getDefName(BUILDINGS.factory, faction)));
    buildings.push(structure(6, 'factory', 35));
    assert.ok(lesson().title);
    assert.equal(factionLesson(mission, { buildings, teams: [{ research: new Set([research]) }] }), undefined);
    const scan = getCampaignMission(`${faction}-04`)!;
    assert.ok(factionLesson(scan, { buildings })!.title.includes(getDefName(BUILDINGS.radar, faction)));
    buildings.push(structure(7, 'radar', 42));
    assert.match(
      factionLesson(scan, { buildings })!.text,
      {
        ironbloom: /15%/,
        glassbone: /20%.*15%/,
        chitin: /20%/,
        aurelia: /deed trailer.*Hostile Auditor/,
        rustborn: /50 Vitrix/,
      }[faction]
    );
    assert.equal(factionLesson(scan, { buildings, teams: [{ powerCooldowns: { recon_sweep: 3 } }] }), undefined);
  }
});

test('faction guidance follows chapter unlocks and introduces all five Legends in their actual chapters', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    assert.match(advanceTactic(faction), /Ctrl/);
    for (const step of [5, 6, 7, 8, 9]) {
      const mission = getCampaignMission((faction + '-0' + step) as CampaignMissionId)!;
      const tip = factionLesson(mission, empty)!;
      assert.equal(tip.informational, true);
      if (tip.text.includes('Morph'))
        assert.ok(mission.chapterPlans.specialRules?.some((rule) => rule.includes('morph')));
      if (tip.text.includes('Pack to Land-Train'))
        assert.ok(mission.chapterPlans.specialRules?.some((rule) => rule.includes('packable')));
      if (tip.text.includes('Pulse')) assert.ok(mission.chapterPlans.powers.includes('emp_shockwave'));
      if (mission.economy.basePreset === 'none') assert.doesNotMatch(tip.text, /build|train|production/i);
    }
  }
  for (const [id, name] of [
    ['ironbloom-09', 'Forty-Seven'],
    ['glassbone-08', 'Pell'],
    ['chitin-07', 'Tik'],
    ['aurelia-09', 'June'],
    ['rustborn-08', 'Aunt Coil'],
  ] as const)
    assert.ok(factionLesson(getCampaignMission(id)!, empty)!.text.includes('Press 0 for ' + name));
});

test('guide orders use the right controls, people and workplaces for the current mission', () => {
  const tip = (id: CampaignMissionId) => factionLesson(getCampaignMission(id)!, empty)!.text;
  assert.match(advanceTactic('ironbloom'), /both buses.*Gate 47/);
  assert.doesNotMatch(advanceTactic('ironbloom'), /repair/);
  assert.match(tip('ironbloom-05'), /Spider on its own.*Right-click.*capture/);
  assert.match(tip('ironbloom-06'), /Rail-Howitzer.*Anchor.*1.5 seconds.*right-click the loader/);
  const quarry = getCampaignMission('ironbloom-06')!;
  const cleared = objectiveDoneFlag(quarry.objectives[0].id);
  assert.equal(
    factionLesson(quarry, { ...empty, campaignRuntime: { getFlag: (flag) => flag === cleared } }),
    undefined
  );
  assert.match(tip('ironbloom-08'), /marked cart.*twelve seconds/);
  assert.match(tip('glassbone-08'), /Street Eyes.*Gyro-Node/);
  assert.match(tip('chitin-09'), /Myriapod Grazer.*roots ahead of the Bell.*green for injured escorts/);
  assert.doesNotMatch(tip('chitin-09'), /Hive-Titan|seed/);
  assert.match(tip('aurelia-08'), /right-click a Halo Barge.*eight tiles.*Unload/);
  assert.match(tip('rustborn-05'), /original Convoy Rig-Citadel.*Pack to Land-Train.*saddle.*oasis/);
  assert.match(tip('rustborn-09'), /two Tow-Rigs.*Technical/);
  const base = { buildings: [yard, turbine, refinery, bunker] };
  assert.match(
    factionLesson(getCampaignMission('glassbone-02')!, base)!.text,
    /pair of Shard Skimmers.*two pharmacies/
  );
  assert.match(factionLesson(getCampaignMission('aurelia-02')!, base)!.text, /two Vanguard Enforcers/);
});

test('skipping a chapter, disabling, and requesting a refresher preserve other factions and learned controls', () => {
  const { rail, start, text, storage, restore } = fixture();
  try {
    storage.setItem(
      'malfuture.campaign.controls.v1',
      JSON.stringify({ learned: ['minimap', 'construct', 'train', 'rally'] })
    );
    const skip = () => rail.querySelector('.chud-guide')!.querySelectorAll('button')[0].click();
    const guide = () => rail.querySelector('.chud-rail-actions')!.querySelector('button')!.click();
    const begin = (id: CampaignMissionId) => {
      const coach = start(id);
      coach.update(view, 0, 2, 1, empty);
      return coach;
    };
    const first = begin('ironbloom-02');
    assert.match(text(), /UGV Assembly/);
    skip();
    assert.equal(text(), '');
    first.dispose();
    const other = begin('chitin-02');
    assert.match(text(), /roots/);
    guide();
    assert.equal(text(), '');
    guide();
    assert.match(text(), /roots/);
    skip();
    guide();
    assert.match(text(), /roots/);
    other.dispose();
    const replay = begin('ironbloom-02');
    assert.equal(text(), '');
    guide();
    assert.match(text(), /UGV Assembly/);
    replay.dispose();
  } finally {
    restore();
  }
});
