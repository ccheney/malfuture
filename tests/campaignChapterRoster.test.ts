import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import {
  BUILDINGS,
  BUILDING_ORDER,
  POWERS,
  RESEARCH,
  RESEARCH_ORDER,
  UNITS,
  UNIT_ORDER,
  getDefDesc,
  getDefName,
  getYardTierName,
  isAllowedForFaction,
} from '../src/game/config.js';
import {
  CAMPAIGN_CATALOG,
  CAMPAIGN_COMMAND_ORDER,
  type CampaignCommandId,
  type CampaignMissionIndex,
} from '../src/game/campaign/index.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  clearCampaignChapterRoster,
  createCampaignChapterRosterFromMission,
  formatCampaignSafeDescription,
  getCampaignChapterRoster,
  getCampaignHudRosterView,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
  type CampaignRosterSimLike,
} from '../src/game/campaign/chapterRoster.js';
import {
  packRustbornFacility,
  startChitinMorph,
  type FactionMechanicsSimLike,
} from '../src/game/sim/factionMechanics.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import { HUDController } from '../src/ui/hud.js';
import { HudV2 } from '../src/ui/hudV2.js';
import { asHudSim, getStrategy, installModeLobbyDom } from './modeBatchHelpers.js';
import { relicsOf } from './simBatchHelpers.js';
import { createFakeElement, type FakeElement } from './testDom.js';

function makeSim(faction: CampaignCommandId = 'ironbloom', seed = 33301): Simulation {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed,
    enableAI: false,
    playerFaction: faction,
    enemyFaction: faction === 'ironbloom' ? 'rustborn' : 'ironbloom',
  });
  sim.teams[0].credits = 25000;
  sim.teams[0].alloy = 10000;
  return sim;
}

function findBuildableSpot(sim: Simulation, team: number, type: string): { tx: number; tz: number } {
  const anchor = sim.buildings.find((b) => b.team === team && b.hp > 0);
  const cx = anchor?.tx ?? 20;
  const cz = anchor?.tz ?? 20;
  for (let ring = 4; ring <= 20; ring++) {
    for (let step = -ring; step <= ring; step++) {
      const candidates: ReadonlyArray<readonly [number, number]> = [
        [cx + step, cz - ring],
        [cx + step, cz + ring],
        [cx - ring, cz + step],
        [cx + ring, cz + step],
      ];
      for (const [tx, tz] of candidates) {
        if (sim.canPlaceBuilding(team, type, tx, tz, { free: true })) return { tx, tz };
      }
    }
  }
  throw new Error(`No buildable spot found for ${type}`);
}

function placeCompletedFree(sim: Simulation, team: number, type: string): SimBuildingState {
  const spot = findBuildableSpot(sim, team, type);
  const b = sim.placeBuilding(team, type, spot.tx, spot.tz, { free: true, instant: true });
  assert.ok(b, `Expected free setup placement of ${type} to succeed`);
  return b;
}

function installCampaignHudDom() {
  const dom = installModeLobbyDom({ includeGauntlet: true });
  const app = dom.get('app');
  const buildTabs = dom.query('.build-tabs');
  for (const tab of ['structures', 'droids', 'vehicles', 'research']) {
    const btn = createFakeElement('button');
    btn.className = tab === 'structures' ? 'build-tab active' : 'build-tab';
    btn.dataset.tab = tab;
    const bar = createFakeElement('i');
    bar.className = 'tab-progress';
    btn.appendChild(bar);
    buildTabs.appendChild(btn);
  }

  const powersBar = dom.get('powers-bar');
  const powerSpecs = [
    ['btn-power-emp', 'power-emp-status'],
    ['btn-power-recon', 'power-recon-status'],
    ['btn-power-catalyst', 'power-catalyst-status'],
  ] as const;
  for (const [btnId, statusId] of powerSpecs) {
    const btn = createFakeElement('button');
    btn.id = btnId;
    btn.className = 'bt lk power-btn locked';
    const nameEl = createFakeElement('span');
    nameEl.className = 'power-name';
    const statusEl = createFakeElement('span');
    statusEl.id = statusId;
    statusEl.className = 'power-status';
    const fillEl = createFakeElement('i');
    fillEl.className = 'power-cd-fill';
    btn.append(nameEl, statusEl, fillEl);
    powersBar.appendChild(btn);
    dom.byId.set(btnId, btn);
    dom.byId.set(statusId, statusEl);
  }

  const extraIds: Array<[string, string]> = [
    ['build-info-card', 'aside'],
    ['cmd-pack-yard', 'button'],
    ['cmd-deploy-mcv', 'button'],
    ['inspector-actions', 'div'],
    ['inspector-desc', 'p'],
    ['inspector-stats', 'div'],
    ['inspector-buffs', 'div'],
    ['inspector-squad-strip', 'div'],
    ['inspector-title', 'div'],
    ['inspector-sub', 'div'],
    ['inspector-hp-fill', 'div'],
    ['inspector-hp-text', 'span'],
    ['inspector-empty', 'div'],
    ['inspector-body', 'div'],
    ['hudv2-market-bar', 'div'],
    ['hudv2-command-bar', 'div'],
    ['hudv2-doctrine-strip', 'div'],
    ['hudv2-doctrine-choices', 'div'],
    ['hudv2-doctrine-badge', 'div'],
    ['hudv2-directives-row', 'div'],
    ['hudv2-edict-status', 'span'],
  ];
  for (const [id, tag] of extraIds) {
    if (!dom.byId.has(id)) {
      const el = createFakeElement(tag);
      el.id = id;
      app.appendChild(el);
      dom.byId.set(id, el);
    }
  }
  const cmdBar = dom.get('hudv2-command-bar');
  const docStrip = dom.get('hudv2-doctrine-strip');
  const docChoices = dom.get('hudv2-doctrine-choices');
  docStrip.appendChild(docChoices);
  const dirRow = dom.get('hudv2-directives-row');
  for (const dirId of ['martial_overdrive', 'silent_grid', 'scorched_earth']) {
    const b = createFakeElement('button');
    b.className = 'comic-btn hudv2-directive-btn is-ready';
    b.dataset.directive = dirId;
    b.hidden = true;
    const nm = createFakeElement('span');
    nm.className = 'hudv2-directive-name';
    const tm = createFakeElement('span');
    tm.className = 'hudv2-directive-timer';
    const fl = createFakeElement('span');
    fl.className = 'hudv2-directive-fill';
    b.append(nm, tm, fl);
    dirRow.appendChild(b);
  }
  cmdBar.append(docStrip, dom.get('hudv2-doctrine-badge'), dirRow, dom.get('hudv2-edict-status'));
  const inspBody = dom.get('inspector-body');
  inspBody.append(
    dom.get('inspector-actions'),
    dom.get('inspector-desc'),
    dom.get('inspector-stats'),
    dom.get('inspector-buffs'),
    dom.get('inspector-squad-strip')
  );
  return dom;
}

function createHudControllers(dom: ReturnType<typeof installCampaignHudDom>): {
  hud: HUDController;
  hudV2: HudV2;
} {
  const appEl = dom.get('app') as unknown as HTMLElement;
  return {
    hud: new HUDController(dom.get('lobby-map-preview') as unknown as HTMLCanvasElement, {}),
    hudV2: new HudV2({ root: appEl }).mount({ app: appEl }),
  };
}

function getBuildTabButton(dom: ReturnType<typeof installCampaignHudDom>, tab: string): FakeElement {
  const hit = dom.query('.build-tabs').children.find((c) => c.dataset.tab === tab);
  assert.ok(hit, `Expected .build-tab[data-tab="${tab}"]`);
  return hit;
}

describe('Campaign chapter roster enforcement (#333)', () => {
  test('covers all 9 cumulative grants, 5 faction exception tables, faction-only equipment, and Ch 9 field-only Core', () => {
    const expectedYardTiers: Record<CampaignMissionIndex, number> = {
      1: 0,
      2: 1,
      3: 2,
      4: 2,
      5: 3,
      6: 3,
      7: 3,
      8: 4,
      9: 4,
    };

    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      let prevBuildings = 0;
      let prevUnits = 0;
      let prevResearch = 0;
      for (let m = 1; m <= 9; m++) {
        const idx = m as CampaignMissionIndex;
        const catalogMission = CAMPAIGN_CATALOG.commands[commandId].missions[m - 1];
        const policy = resolveCampaignChapterRoster(commandId, idx);
        const fromMission = createCampaignChapterRosterFromMission(catalogMission);
        assert.deepEqual([...policy.allowedBuildableBuildings], [...fromMission.allowedBuildableBuildings]);
        assert.deepEqual([...policy.allowedTrainableUnits], [...fromMission.allowedTrainableUnits]);
        assert.deepEqual([...policy.allowedResearch], [...fromMission.allowedResearch]);
        assert.equal(policy.maxYardTier, expectedYardTiers[idx], `${commandId} ch ${idx} maxYardTier`);
        assert.equal(policy.maxFacilityTier, idx >= 6 ? 3 : 1, `${commandId} ch ${idx} maxFacilityTier`);
        assert.equal(policy.maxSiloTier, idx >= 4 ? 2 : 1, `${commandId} ch ${idx} maxSiloTier`);
        assert.equal(policy.canManufactureCore, false);
        assert.equal(policy.fieldOnlyCoreObjective, idx === 9);
        assert.equal(policy.hasHiddenFuturePlans, idx < 8, `${commandId} ch ${idx} hasHiddenFuturePlans`);

        assert.ok(policy.allowedBuildableBuildings.size >= prevBuildings, `${commandId} ch ${idx} buildings monotonic`);
        assert.ok(policy.allowedTrainableUnits.size >= prevUnits, `${commandId} ch ${idx} units monotonic`);
        assert.ok(policy.allowedResearch.size >= prevResearch, `${commandId} ch ${idx} research monotonic`);
        prevBuildings = policy.allowedBuildableBuildings.size;
        prevUnits = policy.allowedTrainableUnits.size;
        prevResearch = policy.allowedResearch.size;

        // Faction-only equipment restrictions hold across every chapter 1..9
        if (commandId !== 'glassbone' && commandId !== 'chitin') {
          assert.equal(policy.allowedBuildings.has('sleeper'), false, `${commandId} must never earn sleeper`);
        }
        if (commandId !== 'ironbloom' && commandId !== 'rustborn') {
          assert.equal(policy.allowedUnits.has('towrig'), false, `${commandId} must never earn towrig`);
        }
        if (commandId !== 'glassbone' && commandId !== 'aurelia') {
          assert.equal(policy.allowedUnits.has('skimmer'), false, `${commandId} must never earn skimmer`);
          assert.equal(policy.allowedBuildings.has('aegis_dome'), false, `${commandId} must never earn aegis_dome`);
        }
        if (commandId !== 'ironbloom') {
          assert.equal(policy.allowedResearch.has('upg_wall_t3'), false, `${commandId} must never earn upg_wall_t3`);
        }

        // Chapter 1: zero production plans
        if (idx === 1) {
          assert.equal(policy.hasAnyProduction, false);
          assert.deepEqual(policy.visibleTabs, []);
          assert.equal(policy.allowedBuildableBuildings.size, 0);
          assert.equal(policy.allowedTrainableUnits.size, 0);
          assert.equal(policy.allowedResearch.size, 0);
          assert.equal(policy.allowedDoctrines.size, 0);
          assert.equal(policy.allowedDirectives.size, 0);
          assert.equal(policy.allowedPowers.size, 0);
        }

        // Chapter 2: power, refinery, droidbay + droid only (harvester comes free with refinery; Vehicles & Research omitted)
        if (idx === 2) {
          assert.deepEqual(policy.visibleTabs, ['structures', 'droids']);
          assert.deepEqual([...policy.allowedBuildableBuildings].sort(), ['droidbay', 'power', 'refinery']);
          assert.deepEqual([...policy.allowedTrainableUnits], ['droid']);
          assert.equal(policy.allowedTrainableUnits.has('harvester'), false);
          assert.equal(policy.allowedResearch.size, 0);
        }

        // Doctrines unlock at Ch 5 (both faction doctrines)
        assert.equal(policy.allowedDoctrines.size, idx >= 5 ? 2 : 0, `${commandId} ch ${idx} doctrine count`);

        // Directives: 0 before Ch 7, 2 on Ch 7, 3 on Ch 8-9
        assert.equal(
          policy.allowedDirectives.size,
          idx < 7 ? 0 : idx === 7 ? 2 : 3,
          `${commandId} ch ${idx} directives`
        );
        if (idx === 7) {
          assert.equal(policy.allowedDirectives.has('martial_overdrive'), true);
          assert.equal(policy.allowedDirectives.has('silent_grid'), true);
          assert.equal(policy.allowedDirectives.has('scorched_earth'), false);
        }
      }

      // Chapter 8 grants the full faction skirmish roster
      const ch8 = resolveCampaignChapterRoster(commandId, 8);
      for (const bId of BUILDING_ORDER) {
        assert.equal(
          ch8.allowedBuildableBuildings.has(bId),
          isAllowedForFaction(BUILDINGS[bId], commandId),
          `${commandId} ch 8 building ${bId}`
        );
      }
      for (const uId of UNIT_ORDER) {
        assert.equal(
          ch8.allowedTrainableUnits.has(uId),
          isAllowedForFaction(UNITS[uId], commandId),
          `${commandId} ch 8 unit ${uId}`
        );
      }
      for (const rId of RESEARCH_ORDER) {
        assert.equal(
          ch8.allowedResearch.has(rId),
          isAllowedForFaction(RESEARCH[rId], commandId),
          `${commandId} ch 8 research ${rId}`
        );
      }
    }

    // Exact 5 faction exception tables from docs/campaign/progression.md:
    // Ironbloom
    assert.equal(resolveCampaignChapterRoster('ironbloom', 3).allowedBuildings.has('turret'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 3).allowedResearch.has('upg_wall_t2'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 5).allowedDoctrines.has('ironbloom_bastion'), true);
    assert.equal(
      resolveCampaignChapterRoster('ironbloom', 5).allowedDoctrines.has('ironbloom_armored_spearhead'),
      true
    );
    assert.equal(resolveCampaignChapterRoster('ironbloom', 6).allowedTrainableUnits.has('siege'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 6).allowedTrainableUnits.has('towrig'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 7).allowedResearch.has('upg_wall_t3'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 7).allowedBuildings.has('wallturret'), true);
    assert.equal(resolveCampaignChapterRoster('ironbloom', 7).allowedBuildings.has('artillery'), true);

    // Glassbone
    assert.equal(resolveCampaignChapterRoster('glassbone', 3).allowedResearch.has('upg_crystal_cracking'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 5).allowedBuildings.has('obelisk'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 5).allowedBuildings.has('aegis_dome'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 6).allowedTrainableUnits.has('skimmer'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 6).allowedBuildings.has('sleeper'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 7).allowedBuildings.has('emptower'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 7).allowedTrainableUnits.has('empwalker'), true);
    assert.equal(resolveCampaignChapterRoster('glassbone', 7).allowedPowers.has('emp_shockwave'), true);

    // Chitin
    assert.equal(resolveCampaignChapterRoster('chitin', 3).allowedResearch.has('upg_rad_shield'), true);
    assert.deepEqual(resolveCampaignChapterRoster('chitin', 4).allowedChitinMorphs, { droid: [], tank: [] });
    assert.equal(resolveCampaignChapterRoster('chitin', 5).allowedTrainableUnits.has('purge'), true);
    assert.deepEqual(resolveCampaignChapterRoster('chitin', 5).allowedChitinMorphs, { droid: ['purge'], tank: [] });
    assert.deepEqual(resolveCampaignChapterRoster('chitin', 7).allowedChitinMorphs, { droid: ['purge'], tank: [] });
    assert.equal(resolveCampaignChapterRoster('chitin', 6).allowedBuildings.has('sleeper'), true);
    assert.deepEqual(resolveCampaignChapterRoster('chitin', 8).allowedChitinMorphs, {
      droid: ['purge'],
      tank: ['siege', 'railgun'],
    });

    // Aurelia
    assert.equal(resolveCampaignChapterRoster('aurelia', 3).allowedResearch.has('upg_crystal_cracking'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 4).allowedTrainableUnits.has('skimmer'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 5).allowedBuildings.has('aegis_dome'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 6).allowedBuildings.has('geotap'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 6).allowedBuildings.has('launchpad'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 6).allowedResearch.has('upg_sat_optics'), true);
    assert.equal(resolveCampaignChapterRoster('aurelia', 7).allowedBuildings.has('wonder'), true);

    // Rustborn
    assert.equal(resolveCampaignChapterRoster('rustborn', 3).allowedResearch.has('upg_scrap_smelting'), true);
    assert.equal(resolveCampaignChapterRoster('rustborn', 3).allowedTrainableUnits.has('towrig'), true);
    assert.equal(resolveCampaignChapterRoster('rustborn', 4).canPackYard, false);
    assert.equal(resolveCampaignChapterRoster('rustborn', 4).packableFacilities.size, 0);
    assert.equal(resolveCampaignChapterRoster('rustborn', 5).canPackYard, true);
    assert.equal(resolveCampaignChapterRoster('rustborn', 5).allowedTrainableUnits.has('mcv'), true);
    assert.deepEqual([...resolveCampaignChapterRoster('rustborn', 5).packableFacilities].sort(), [
      'droidbay',
      'factory',
    ]);
    assert.equal(resolveCampaignChapterRoster('rustborn', 6).allowedTrainableUnits.has('siege'), true);
    assert.equal(resolveCampaignChapterRoster('rustborn', 7).allowedBuildings.has('artillery'), true);
  });

  test('first shifts (Ch 1 & Ch 2): zero Ch 1 menus, omitted unopened tabs/icons/hotkeys/counts/tooltips, and direct ground placement without READY state', () => {
    const dom = installCampaignHudDom();
    try {
      const sim = makeSim('ironbloom', 33302);
      const { hud, hudV2 } = createHudControllers(dom);

      // Chapter 1 ("first shift"): zero production tabs/menus/powers/market
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 1));
      hud.update(asHudSim(sim), { selectedIds: [] });
      hudV2.update(asHudSim(sim) as never, {});

      assert.equal(dom.query('.build-tabs').hidden, true);
      assert.equal(dom.get('production-grid').hidden, true);
      assert.equal(dom.get('powers-bar').hidden, true);
      assert.equal(dom.get('btn-tech').hidden, true);
      assert.equal(dom.get('btn-home').hidden, true);
      assert.equal(dom.get('btn-harv').hidden, true);
      assert.equal(dom.get('btn-salv').hidden, true);
      assert.equal(dom.query('.sidebar-footer').hidden, true);
      assert.equal(dom.get('hudv2-market-bar').hidden, true);
      assert.equal(dom.get('hudv2-command-bar').hidden, true);
      assert.equal(hud._cards.size, 0);

      // Every production/build/research/upgrade/power/doctrine command rejected on Chapter 1
      const pSpot = findBuildableSpot(sim, 0, 'power');
      assert.equal(sim.placeBuilding(0, 'power', pSpot.tx, pSpot.tz), null);
      assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'power', tx: pSpot.tx, tz: pSpot.tz }), false);
      assert.equal(sim.queueProduction(0, 'droid', 'droid'), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'droid' }), false);
      assert.equal(sim.queueResearch(0, 'upg_wall_t2'), false);
      assert.equal(sim.executeNetCommand(0, 'upgradeYard', {}), false);

      // Chapter 2: only Structures (3 items) and Droids (1 item); Vehicles & Research tabs omitted completely
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 2));
      hud.update(asHudSim(sim), { selectedIds: [] });
      hudV2.update(asHudSim(sim) as never, {});

      assert.equal(dom.query('.build-tabs').hidden, false);
      assert.equal(dom.get('production-grid').hidden, false);
      assert.equal(dom.get('powers-bar').hidden, true);
      assert.equal(dom.get('btn-tech').hidden, true);
      assert.equal(getBuildTabButton(dom, 'structures').hidden, false);
      assert.equal(getBuildTabButton(dom, 'droids').hidden, false);
      assert.equal(getBuildTabButton(dom, 'vehicles').hidden, true);
      assert.equal(getBuildTabButton(dom, 'vehicles').getAttribute('aria-hidden'), 'true');
      assert.equal(getBuildTabButton(dom, 'research').hidden, true);
      assert.equal(getBuildTabButton(dom, 'research').getAttribute('aria-hidden'), 'true');
      assert.deepEqual([...hud._cards.keys()].sort(), ['building:droidbay', 'building:power', 'building:refinery']);

      // Attempting to switch to hidden Vehicles tab is blocked and stays on an open tab
      hud.setTab('vehicles');
      assert.equal(hud.activeTab, 'structures');
      hud.setTab('droids');
      assert.equal(hud.activeTab, 'droids');
      assert.deepEqual([...hud._cards.keys()], ['unit:droid']);

      // Structures build directly on the ground on placement — never a READY queue state
      assert.equal(sim.queueProduction(0, 'building', 'power'), false);
      assert.equal(sim.executeNetCommand(0, 'queueBuilding', { type: 'power' }), false);
      assert.equal(sim.teams[0].readyBuilding, null);
      assert.equal(sim.teams[0].queues.building.length, 0);

      const powerSpot = findBuildableSpot(sim, 0, 'power');
      const placedPower = sim.placeBuilding(0, 'power', powerSpot.tx, powerSpot.tz);
      assert.ok(placedPower, 'Earned power plant places directly on ground');
      assert.equal(placedPower.constructing, true);
      assert.equal(placedPower.buildProgress, 0);
      assert.equal(sim.teams[0].readyBuilding, null);

      const refSpot = findBuildableSpot(sim, 0, 'refinery');
      assert.equal(
        sim.executeNetCommand(0, 'placeBuilding', { type: 'refinery', tx: refSpot.tx, tz: refSpot.tz }),
        true,
        'Earned refinery places directly on ground via net command'
      );
      const placedRef = sim.buildings.find(
        (b) => b.team === 0 && b.type === 'refinery' && b.tx === refSpot.tx && b.tz === refSpot.tz
      );
      assert.ok(placedRef && placedRef.constructing && placedRef.buildProgress === 0);
      assert.equal(sim.teams[0].readyBuilding, null);

      // Unearned buildings/units/research rejected on Chapter 2
      const facSpot = findBuildableSpot(sim, 0, 'factory');
      assert.equal(sim.placeBuilding(0, 'factory', facSpot.tx, facSpot.tz), null);
      assert.equal(
        sim.getNetCommandFailureReason(0, 'placeBuilding', { type: 'factory', tx: facSpot.tx, tz: facSpot.tz })?.code,
        'UNKNOWN_TYPE'
      );
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'harvester' }), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'tank' }), false);
      assert.equal(sim.executeNetCommand(0, 'research', { researchId: 'upg_wall_t2' }), false);
    } finally {
      dom.restore();
    }
  });

  test('tooltip descriptions for every earned item across all 5 factions x chapters 1-7 never leak unearned future names', () => {
    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      for (let m = 1; m <= 7; m++) {
        const policy = resolveCampaignChapterRoster(commandId, m as CampaignMissionIndex);
        const resolver = {
          getBuildingName: (id: string) => getDefName(BUILDINGS[id], commandId),
          getUnitName: (id: string) => getDefName(UNITS[id], commandId),
          getResearchName: (id: string) => getDefName(RESEARCH[id], commandId),
          getPowerName: (id: string) => getDefName(POWERS[id], commandId),
          getYardTierName: (tier: number) => getYardTierName(tier, commandId),
        };

        const forbiddenNames: string[] = [];
        for (const id of BUILDING_ORDER) {
          if (!policy.allowedBuildings.has(id)) {
            forbiddenNames.push(getDefName(BUILDINGS[id], commandId), BUILDINGS[id].name);
          }
        }
        for (const id of UNIT_ORDER) {
          if (!policy.allowedUnits.has(id)) {
            forbiddenNames.push(getDefName(UNITS[id], commandId), UNITS[id].name);
          }
        }
        for (const id of RESEARCH_ORDER) {
          if (!policy.allowedResearch.has(id)) {
            forbiddenNames.push(getDefName(RESEARCH[id], commandId), RESEARCH[id].name);
          }
        }
        for (const id of Object.keys(POWERS)) {
          if (!policy.allowedPowers.has(id)) {
            forbiddenNames.push(getDefName(POWERS[id], commandId), POWERS[id].name);
          }
        }
        for (let t = policy.maxYardTier + 1; t <= 4; t++) {
          forbiddenNames.push(getYardTierName(t, commandId));
        }

        const earnedChecks: Array<['building' | 'unit' | 'research' | 'power', string, string]> = [
          ...[...policy.allowedBuildings].map((id): ['building', string, string] => [
            'building',
            id,
            getDefDesc(BUILDINGS[id], commandId),
          ]),
          ...[...policy.allowedTrainableUnits].map((id): ['unit', string, string] => [
            'unit',
            id,
            getDefDesc(UNITS[id], commandId),
          ]),
          ...[...policy.allowedResearch].map((id): ['research', string, string] => [
            'research',
            id,
            getDefDesc(RESEARCH[id], commandId),
          ]),
          ...[...policy.allowedPowers].map((id): ['power', string, string] => [
            'power',
            id,
            getDefDesc(POWERS[id], commandId),
          ]),
        ];

        for (const [kind, id, rawDesc] of earnedChecks) {
          const safe = formatCampaignSafeDescription(policy, kind, id, rawDesc, resolver);
          const lower = safe.toLowerCase();
          for (const bad of forbiddenNames) {
            if (!bad || bad.length < 4) continue;
            assert.equal(
              lower.includes(bad.toLowerCase()),
              false,
              `${commandId} ch ${m} ${kind}:${id} tooltip leaked unearned term "${bad}": ${safe}`
            );
          }
        }
      }
    }
  });

  test('Chitin morphs (Ch 5 Mantis->Ravager with Cathedral, Ch 8 Crusher->Arachnid/Maw-Titan hidden before Ch 8) and Rustborn packing (Ch 5)', () => {
    const dom = installCampaignHudDom();
    try {
      const hud = new HUDController(dom.get('lobby-map-preview') as unknown as HTMLCanvasElement, {});

      // --- CHITIN MORPHS ---
      const chitinSim = makeSim('chitin', 33303);
      const mantis = chitinSim.spawnUnit(0, 'droid', 40, 40)!;
      const crusher = chitinSim.spawnUnit(0, 'tank', 44, 40)!;
      const cathedral = placeCompletedFree(chitinSim, 0, 'tech');

      // Ch 4: both Mantis & Crusher morphs hidden & rejected even with a Cathedral on map
      attachCampaignChapterRoster(chitinSim, resolveCampaignChapterRoster('chitin', 4));
      assert.equal(
        hud
          ._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [mantis], [])
          .some((a) => a.id.startsWith('faction-morph-')),
        false
      );
      assert.equal(
        hud
          ._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [crusher], [])
          .some((a) => a.id.startsWith('faction-morph-')),
        false
      );
      assert.equal(startChitinMorph(chitinSim as unknown as FactionMechanicsSimLike, 0, [mantis.id], 'purge'), false);
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [mantis.id], morphType: 'purge' }), false);
      assert.equal(startChitinMorph(chitinSim as unknown as FactionMechanicsSimLike, 0, [crusher.id], 'siege'), false);
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [crusher.id], morphType: 'railgun' }), false);

      // Ch 5: Mantis->Bile Ravager unlocked with Cathedral; Crusher morphs STILL completely hidden & rejected!
      attachCampaignChapterRoster(chitinSim, resolveCampaignChapterRoster('chitin', 5));
      const ch5MantisActions = hud._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [mantis], []);
      const ch5PurgeBtn = ch5MantisActions.find((a) => a.id === 'faction-morph-purge');
      assert.ok(ch5PurgeBtn && !ch5PurgeBtn.disabled, 'Chitin Ch 5 shows enabled Mantis->Ravager morph with Cathedral');

      const ch5CrusherActions = hud._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [crusher], []);
      assert.equal(
        ch5CrusherActions.some((a) => a.id.startsWith('faction-morph-')),
        false,
        'Chitin Ch 5 must keep Crusher morph destinations completely hidden'
      );
      assert.equal(startChitinMorph(chitinSim as unknown as FactionMechanicsSimLike, 0, [crusher.id], 'siege'), false);
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [crusher.id], morphType: 'siege' }), false);
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [crusher.id], morphType: 'railgun' }), false);

      // Lose Cathedral mid-battle on Ch 5 -> earned Mantis->Ravager button stays visible (disabled), command rejected
      cathedral.hp = 0;
      const ch5NoTechActions = hud._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [mantis], []);
      const ch5NoTechBtn = ch5NoTechActions.find((a) => a.id === 'faction-morph-purge');
      assert.ok(ch5NoTechBtn && ch5NoTechBtn.disabled, 'Earned morph stays visible as disabled when Cathedral is lost');
      assert.equal(startChitinMorph(chitinSim as unknown as FactionMechanicsSimLike, 0, [mantis.id], 'purge'), false);
      assert.equal(
        chitinSim.getNetCommandFailureReason(0, 'morphUnit', { unitIds: [mantis.id], morphType: 'purge' })?.code,
        'MISSING_PREREQ'
      );

      // Restore Cathedral on Ch 5 -> Mantis->Ravager morph succeeds!
      cathedral.hp = cathedral.maxHp;
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [mantis.id], morphType: 'purge' }), true);
      assert.equal(mantis.morphTargetType, 'purge');

      // Ch 8: Crusher -> Spore-Mortar Arachnid & Maw-Titan morphs both appear and execute cleanly
      attachCampaignChapterRoster(chitinSim, resolveCampaignChapterRoster('chitin', 8));
      const ch8CrusherActions = hud._buildFactionInspectorActions(asHudSim(chitinSim), {}, 0, 'chitin', [crusher], []);
      assert.ok(ch8CrusherActions.some((a) => a.id === 'faction-morph-siege' && !a.disabled));
      assert.ok(ch8CrusherActions.some((a) => a.id === 'faction-morph-railgun' && !a.disabled));
      assert.equal(chitinSim.executeNetCommand(0, 'morphUnit', { unitIds: [crusher.id], morphType: 'siege' }), true);
      assert.equal(crusher.morphTargetType, 'siege');

      const crusher2 = chitinSim.spawnUnit(0, 'tank', 48, 40)!;
      assert.equal(
        startChitinMorph(chitinSim as unknown as FactionMechanicsSimLike, 0, [crusher2.id], 'railgun'),
        true
      );
      assert.equal(crusher2.morphTargetType, 'railgun');

      // --- RUSTBORN PACKING ---
      const rustSim = makeSim('rustborn', 33304);
      const rustYard = rustSim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
      const rustBarracks = placeCompletedFree(rustSim, 0, 'droidbay');
      const rustGarage = placeCompletedFree(rustSim, 0, 'factory');

      // Ch 4: Yard, Barracks & Garage folding blocked and hidden
      attachCampaignChapterRoster(rustSim, resolveCampaignChapterRoster('rustborn', 4));
      hud.update(asHudSim(rustSim), { selectedIds: [rustYard.id] });
      assert.equal(dom.get('cmd-pack-yard').hidden, true);
      assert.equal(
        hud
          ._buildFactionInspectorActions(asHudSim(rustSim), {}, 0, 'rustborn', [], [rustBarracks])
          .some((a) => a.id === 'faction-pack-facility'),
        false
      );
      assert.equal(rustSim.startPackYard(0, rustYard.id), false);
      assert.equal(rustSim.executeNetCommand(0, 'packYard', { buildingId: rustYard.id }), false);
      assert.equal(packRustbornFacility(rustSim as unknown as FactionMechanicsSimLike, 0, rustBarracks.id), false);
      assert.equal(rustSim.executeNetCommand(0, 'packFacility', { buildingId: rustGarage.id }), false);

      // Ch 5: Yard, Barracks & Garage folding unlocked and visible
      attachCampaignChapterRoster(rustSim, resolveCampaignChapterRoster('rustborn', 5));
      hud.update(asHudSim(rustSim), { selectedIds: [rustYard.id] });
      assert.equal(dom.get('cmd-pack-yard').hidden, false);
      assert.equal(
        hud
          ._buildFactionInspectorActions(asHudSim(rustSim), {}, 0, 'rustborn', [], [rustBarracks])
          .some((a) => a.id === 'faction-pack-facility'),
        true
      );
      assert.equal(rustSim.executeNetCommand(0, 'packFacility', { buildingId: rustBarracks.id }), true);
      assert.equal(rustBarracks.packing, true);
      assert.equal(packRustbornFacility(rustSim as unknown as FactionMechanicsSimLike, 0, rustGarage.id), true);
      assert.equal(rustGarage.packing, true);
      assert.equal(rustSim.executeNetCommand(0, 'packYard', { buildingId: rustYard.id }), true);
      assert.equal(rustYard.packing, true);
    } finally {
      dom.restore();
    }
  });

  test('doctrines (Ch 5), directives (Ch 7/8), commander powers, Yard/Facility tier caps, and Ch 9 Core manufacturing rejection', () => {
    const dom = installCampaignHudDom();
    try {
      const sim = makeSim('aurelia', 33305);
      const { hud, hudV2 } = createHudControllers(dom);
      const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
      const ref = placeCompletedFree(sim, 0, 'refinery');
      placeCompletedFree(sim, 0, 'factory');
      placeCompletedFree(sim, 0, 'radar');
      placeCompletedFree(sim, 0, 'tech');

      // Ch 4: even with Tech Lab on map, doctrines & directives are hidden/rejected; only recon_sweep power is allowed; Yard caps at T2; Facility caps at T1
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 4));
      hud.update(asHudSim(sim), { selectedIds: [yard.id] });
      hudV2.update(asHudSim(sim) as never, {});

      assert.equal(dom.get('hudv2-doctrine-strip').hidden, true);
      assert.equal(dom.get('hudv2-directives-row').hidden, true);
      assert.equal(dom.get('btn-power-recon').hidden, false);
      assert.equal(dom.get('btn-power-emp').hidden, true);
      assert.equal(dom.get('btn-power-catalyst').hidden, true);

      const strategy = getStrategy(sim);
      assert.equal(strategy.chooseDoctrine(0, 'aurelia_orbital_aegis'), false);
      assert.equal(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'aurelia_aegis_protocols' }), false);
      // Aurelia cannot cast EMP Shockwave via radar before Ch 8
      assert.equal(sim.castPower(0, 'emp_shockwave', 40, 40), false);
      assert.equal(sim.executeNetCommand(0, 'usePower', { powerId: 'emp_shockwave', x: 40, z: 40 }), false);
      assert.equal(sim.executeNetCommand(0, 'usePower', { powerId: 'recon_sweep', x: 40, z: 40 }), true);

      // Yard upgrades to T2 on Ch 4, then rejects T3
      assert.equal(sim.upgradeYard(0, yard.id), true);
      yard.upgradingTier = 0;
      yard.yardTier = 2;
      assert.equal(sim.upgradeYard(0, yard.id), false);
      assert.equal(sim.executeNetCommand(0, 'upgradeYard', { buildingId: yard.id }), false);

      // Facility T2 upgrade rejected before Ch 6 ("advanced resource processing")
      assert.equal(sim.upgradeFacility(0, ref.id), false);
      assert.equal(sim.executeNetCommand(0, 'upgradeFacility', { buildingId: ref.id }), false);

      // Ch 5: doctrines appear & chooseDoctrine succeeds; Yard T3 allowed; Facility T2 still blocked
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 5));
      hud.update(asHudSim(sim), { selectedIds: [yard.id] });
      hudV2.update(asHudSim(sim) as never, {});
      assert.equal(dom.get('hudv2-doctrine-strip').hidden, false);
      assert.equal(dom.get('hudv2-doctrine-choices').children.length, 2);
      assert.equal(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'ironbloom_bastion' }), false);
      assert.equal(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'aurelia_orbital_aegis' }), true);
      assert.equal(strategy.doctrines[0], 'aurelia_orbital_aegis');
      assert.equal(sim.upgradeYard(0, yard.id), true);
      yard.upgradingTier = 0;
      yard.yardTier = 3;
      assert.equal(sim.upgradeYard(0, yard.id), false);

      // Ch 6: advanced resource processing unlocks Facility T2 upgrade
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 6));
      assert.equal(sim.upgradeFacility(0, ref.id), true);

      // Ch 7: martial_overdrive & silent_grid allowed; scorched_earth rejected even if research added directly
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 7));
      sim.teams[0].research.add('upg_edict_overdrive');
      sim.teams[0].research.add('upg_edict_scorched');
      assert.equal(strategy.isDirectiveUnlocked(0, 'martial_overdrive'), true);
      assert.equal(strategy.isDirectiveUnlocked(0, 'scorched_earth'), false);
      assert.equal(strategy.activateDirective(0, 'scorched_earth'), false);
      assert.equal(sim.executeNetCommand(0, 'setDirective', { edictId: 'scorched_earth' }), false);
      assert.equal(sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }), true);

      // Ch 9: Yard T4 allowed; Singularity Core can NEVER be manufactured
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 9));
      assert.equal(sim.upgradeYard(0, yard.id), true);
      assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'singularity_core', tx: 20, tz: 20 }), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'singularity_core' }), false);
    } finally {
      dom.restore();
    }
  });

  test('borrowed units grant zero production, lost prerequisites keep earned plans visible, older replayed chapter restores limits, and skirmish stays unrestricted', () => {
    const dom = installCampaignHudDom();
    try {
      const sim = makeSim('ironbloom', 33306);
      const hud = new HUDController(dom.get('lobby-map-preview') as unknown as HTMLCanvasElement, {});

      // --- BORROWED UNITS ON CHAPTER 2 ---
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 2));
      const borrowedTank = sim.spawnUnit(0, 'tank', 42, 42)!;
      const borrowedSiege = sim.spawnUnit(0, 'siege', 45, 42)!;
      const borrowedGunship = sim.spawnUnit(0, 'gunship', 48, 42)!;
      const borrowedSkimmer = sim.spawnUnit(0, 'skimmer', 51, 42)!;
      const borrowedFactory = placeCompletedFree(sim, 0, 'factory');

      // Borrowed units can execute normal movement orders
      assert.equal(
        sim.executeNetCommand(0, 'move', { unitIds: [borrowedTank.id, borrowedSiege.id], x: 55, z: 55 }),
        true
      );
      assert.ok(borrowedGunship.hp > 0 && borrowedSkimmer.hp > 0);

      // Borrowed units & preplaced factory grant ZERO production plans for their types or factory
      const ch2View = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, 0, 'ironbloom');
      assert.deepEqual(ch2View.visibleTabs, ['structures', 'droids']);
      assert.equal(ch2View.itemsByTab.structures.includes('factory'), false);
      assert.equal(ch2View.itemsByTab.vehicles.length, 0);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'tank' }), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'siege' }), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'gunship' }), false);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'skimmer' }), false);

      // Selecting a borrowed factory on Ch 2 MUST NOT switch HUD to hidden Vehicles tab
      hud.update(asHudSim(sim), { selectedIds: [borrowedFactory.id] });
      assert.equal(hud.activeTab, 'structures');
      assert.equal(getBuildTabButton(dom, 'vehicles').hidden, true);

      // --- LOST PREREQUISITE MID-BATTLE ON CHAPTER 5 ---
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 5));
      placeCompletedFree(sim, 0, 'radar');
      hud.update(asHudSim(sim), { selectedIds: [] });
      assert.equal(getBuildTabButton(dom, 'vehicles').hidden, false);
      assert.equal(getBuildTabButton(dom, 'research').hidden, false);

      // Destroy factory mid-battle: earned plans needing factory (tech, repairbay, tank, upg_armor_hp) MUST STAY VISIBLE!
      borrowedFactory.hp = 0;
      hud.setTab('structures');
      hud.update(asHudSim(sim), { selectedIds: [] });
      assert.equal(hud._cards.has('building:tech'), true, 'Earned Tech Lab stays visible when Factory is lost');
      assert.equal(
        hud._cards.has('building:repairbay'),
        true,
        'Earned Repair Depot stays visible when Factory is lost'
      );
      assert.equal(sim.getBuildCostFailureReason(0, 'tech')?.code, 'MISSING_PREREQ');

      hud.setTab('vehicles');
      assert.equal(hud._cards.has('unit:tank'), true, 'Earned Tank stays visible when Factory is lost');
      assert.equal(sim.getProductionFailureReason(0, 'vehicle', 'tank')?.code, 'MISSING_PREREQ');

      hud.setTab('research');
      assert.equal(
        hud._cards.has('research:upg_armor_hp'),
        true,
        'Earned Chassis research stays visible when Factory is lost'
      );
      assert.equal(sim.getResearchFailureReason(0, 'upg_armor_hp')?.code, 'MISSING_PREREQ');

      // --- OLDER REPLAYED CHAPTER RESTORES HISTORICAL LIMITS ---
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 8));
      placeCompletedFree(sim, 0, 'factory');
      placeCompletedFree(sim, 0, 'tech');
      hud.setTab('structures');
      hud.update(asHudSim(sim), { selectedIds: [] });
      assert.equal(hud._cards.has('building:superweapon'), true);
      assert.equal(dom.get('btn-power-catalyst').hidden, false);

      // Replay Chapter 3 -> historical caps immediately re-applied!
      attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 3));
      hud.update(asHudSim(sim), { selectedIds: [] });
      assert.equal(hud._cards.has('building:superweapon'), false);
      assert.equal(hud._cards.has('building:tech'), false);
      assert.equal(dom.get('powers-bar').hidden, true);
      assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'leviathan' }), false);
      assert.equal(sim.executeNetCommand(0, 'usePower', { powerId: 'recon_sweep', x: 40, z: 40 }), false);
      assert.equal(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'ironbloom_bastion' }), false);

      // --- UNRESTRICTED SKIRMISH ---
      clearCampaignChapterRoster(sim);
      assert.equal(getCampaignChapterRoster(sim), null);
      hud.update(asHudSim(sim), { selectedIds: [] });
      const skirmishView: ReturnType<typeof buildChapterRosterHudView> = getCampaignHudRosterView(
        sim as unknown as CampaignRosterSimLike,
        0,
        'ironbloom'
      );
      assert.equal(skirmishView.restricted, false);
      assert.equal(skirmishView.visibleTabs.length, 4);
      assert.equal(hud._cards.has('building:superweapon'), true);
      assert.equal(dom.get('btn-tech').hidden, false);
      assert.equal(dom.get('powers-bar').hidden, false);
      // Skirmish asks for a banked Singularity Core, not a campaign plan.
      assert.equal(sim.getProductionFailureReason(0, 'vehicle', 'leviathan')?.code, 'MISSING_PREREQ');
      const vault = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
      Object.assign(relicsOf(sim).relics[0], {
        socketTeam: 0,
        socketBuildingId: vault.id,
        exposed: true,
        x: vault.x,
        z: vault.z,
      });
      sim.teams[0].credits = 60000;
      sim.teams[0].alloy = 30000;
      assert.equal(sim.queueProduction(0, 'vehicle', 'leviathan'), true);
      assert.equal(sim.queueProduction(0, 'building', 'power'), true, 'Skirmish building queue remains untouched');

      // Fresh skirmish simulation with no campaign policy attached is unrestricted for every faction
      const freshChitin = makeSim('chitin', 33307);
      const freshCrusher = freshChitin.spawnUnit(0, 'tank', 40, 40)!;
      assert.equal(getCampaignChapterRoster(freshChitin), null);
      assert.equal(
        startChitinMorph(freshChitin as unknown as FactionMechanicsSimLike, 0, [freshCrusher.id], 'siege'),
        true
      );
      assert.equal(
        resolveCampaignChapterRoster('chitin', 1).hasAnyProduction,
        false,
        'Pure policy resolver never mutates skirmish sims'
      );

      // Type check helper ensures CampaignChapterRosterPolicy is assignable
      const checkPolicy: CampaignChapterRosterPolicy = resolveCampaignChapterRoster('glassbone', 7);
      assert.equal(checkPolicy.allowedPowers.has('emp_shockwave'), true);
    } finally {
      dom.restore();
    }
  });
});
