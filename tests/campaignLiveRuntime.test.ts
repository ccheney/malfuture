import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'vite-plus/test';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
  getCampaignHudRosterView,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import {
  buildLiveCampaignScenarioDef,
  collectCampaignWorldMarkers,
  isCampaignDetachmentSelectionMode,
  resolveCampaignCellWorldCenter,
} from '../src/game/campaign/runtime/index.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

describe('Campaign Live Runtime & Skirmish Clutter Isolation', () => {
  test('Ironbloom Chapter 1 spawns zero skirmish clutter, exact detachment, zero upkeep penalty, and plays through to Victory', () => {
    const mission = getCampaignMission('ironbloom-01');
    assert.ok(mission, 'ironbloom-01 mission must exist in catalog');

    const map = loadAuthoredCampaignMissionMap('ironbloom-01', { seed: 35601 });
    const scenarioDef = buildLiveCampaignScenarioDef(mission, map);

    const sim = new Simulation(map as unknown as Simulation['map'], {
      playerFaction: 'ironbloom',
      aiFaction: 'aurelia',
      difficulty: 'normal',
      seed: 35601,
      localTeam: 0,
      enableAI: true,
      campaignScenario: scenarioDef,
    });

    // 1. Zero skirmish world clutter on authored campaign maps
    assert.equal(sim.relics.relics.length, 0, 'Campaign Ch 1 must spawn 0 random Singularity Cores');
    assert.equal(sim.worldMechanics.sacredSites.length, 0, 'Campaign Ch 1 must spawn 0 Sacred Resonators');
    assert.equal(sim.worldMechanics.techLandmarks.length, 0, 'Campaign Ch 1 must spawn 0 fallback Tech Landmarks');
    assert.equal(
      Boolean((sim.worldMechanics.maglev as { active?: boolean } | null | undefined)?.active),
      false,
      'Campaign Ch 1 must not spawn a fallback Maglev loop'
    );
    assert.equal(sim.caches.caches.length, 0, 'Campaign Ch 1 must spawn 0 random skirmish caches/nano kits');
    assert.equal(sim.caches.vaults.length, 0, 'Campaign Ch 1 must spawn 0 random Corporate Vaults');
    assert.equal(sim.hazards.stealthParks.length, 0, 'Campaign Ch 1 must spawn 0 fallback Bio-Parks');
    assert.equal(sim.hazards.geoVents.length, 0, 'Campaign Ch 1 must spawn 0 fallback Geo-Vents');
    assert.equal(sim.hazards.cryoLeaks.length, 0, 'Campaign Ch 1 must spawn 0 fallback Cryo-Leaks');
    assert.equal(sim.hazards.streetTransformers.length, 0, 'Campaign Ch 1 must spawn 0 fallback Street Transformers');
    assert.equal(sim.disasters.mode, 'off', 'Campaign Ch 1 must disable random skirmish disasters by default');
    assert.equal(sim.hoverTraffic.length, 0, 'Campaign Ch 1 must spawn 0 skirmish flying-car swarms');
    assert.equal(sim.groundTraffic.length, 0, 'Campaign Ch 1 must spawn 0 skirmish ground-car swarms');
    assert.equal(sim.civilians.length, 0, 'Campaign Ch 1 must spawn 0 skirmish ambient civilian swarms');

    // 2. Zero-production Chapter 1 detachment: NO Construction Yard / Refinery / Power Plant
    assert.equal(sim.buildings.length, 0, 'Detachment-only Chapter 1 must spawn 0 starter structures');
    const playerUnits = sim.units.filter((u) => u.team === 0 && !u.dead);
    assert.equal(playerUnits.length, 4, 'Ironbloom Ch 1 starts with 3 K-9 Strikers and 1 Cybertruck');
    assert.equal(playerUnits.filter((u) => u.type === 'droid').length, 3, 'Ironbloom Ch 1 starts with 3 K-9 Strikers');
    assert.equal(playerUnits.filter((u) => u.type === 'scout').length, 1, 'Ironbloom Ch 1 starts with 1 Cybertruck');
    assert.equal(sim.teams[0].credits, 0, 'Zero-production Chapter 1 starts with 0 VTX');
    assert.equal(
      isCampaignDetachmentSelectionMode(sim),
      true,
      'Zero-production Chapter 1 enables unified detachment selection and hides economy ribbon'
    );

    // 3. Active world markers guide player immediately to B3, D4, and optional B5
    const initialMarkers = collectCampaignWorldMarkers(sim.campaignRuntime!, map);
    assert.ok(
      initialMarkers.some((m) => m.coord === 'B3'),
      'Must mark B3 May lay-by'
    );
    assert.ok(
      initialMarkers.some((m) => m.coord === 'D4'),
      'Must mark D4 Brother pit'
    );
    assert.ok(
      initialMarkers.some((m) => m.coord === 'B5'),
      'Must mark B5 Soup Kitchen side job'
    );

    // 4. Zero upkeep shortfall on detachment-only Chapter 1 even after 35+ seconds
    for (let i = 0; i < 40; i++) sim.step(SIM_DT);
    assert.equal(sim.teams[0].upkeepShortfallSec, 0, 'Detachment-only Chapter 1 must incur 0 upkeep shortfall');

    // 5. Full playable progression: B3 (May) -> E2 (Loose Wheel) -> D4 (Free Brother) -> B1 (Gate 47) => Victory
    const lead = playerUnits[0];
    const b3 = resolveCampaignCellWorldCenter(map, 'B3')!;
    const e2 = resolveCampaignCellWorldCenter(map, 'E2')!;
    const d4 = resolveCampaignCellWorldCenter(map, 'D4')!;
    const b1 = resolveCampaignCellWorldCenter(map, 'B1')!;

    // Clear E2 picket and move to B3 (May)
    lead.x = b3.x;
    lead.z = b3.z;
    sim.step(SIM_DT);
    assert.equal(sim.campaignRuntime!.getState().flags['ib01:may_found'], true, 'Visiting B3 locates May');
    const mayBusId = Number(sim.campaignRuntime!.getState().flags['ib01:may_bus_unit_id']);
    assert.ok(mayBusId > 0, 'May shift bus joins player detachment');

    // Clear E2 hostile and pick up loose wheel
    for (const u of sim.units) {
      if (u.team !== 0 && Math.hypot(u.x - e2.x, u.z - e2.z) < 10) {
        u.hp = 0;
        u.dead = true;
      }
    }
    lead.x = e2.x;
    lead.z = e2.z;
    sim.step(SIM_DT);
    assert.equal(sim.campaignRuntime!.getState().flags['ib01:wheel_picked'], true, 'Visiting E2 recovers loose wheel');

    // Bring loose wheel to D4 (finds & frees Brother via scale trade!)
    lead.x = d4.x;
    lead.z = d4.z;
    sim.step(SIM_DT);
    assert.equal(
      sim.campaignRuntime!.getState().flags['ib01:brother_freed'],
      true,
      'Trading wheel at D4 frees Brother'
    );
    const brotherBusId = Number(sim.campaignRuntime!.getState().flags['ib01:brother_bus_unit_id']);
    assert.ok(brotherBusId > 0, 'Brother shift bus joins player detachment');

    // Escort both shift buses through Gate 47 (B1)
    for (const u of sim.units) {
      if (u.id === lead.id || u.id === mayBusId || u.id === brotherBusId) {
        u.x = b1.x;
        u.z = b1.z;
      }
    }
    sim.step(SIM_DT);
    assert.equal(sim.campaignRuntime!.getState().outcome, 'victory', 'Bringing both buses through Gate 47 wins Ch 1');
    assert.equal(sim.gameOver, true, 'Simulation enters gameOver cleanly on campaign victory');
  });

  test('Base-building Chapter 2 restores economy ribbon and skirmish worker/combat selection split', () => {
    const m2 = getCampaignMission('ironbloom-02');
    assert.ok(m2, 'ironbloom-02 mission must exist in catalog');
    const map2 = loadAuthoredCampaignMissionMap('ironbloom-02', { seed: 35702 });
    const sim2 = new Simulation(map2 as unknown as Simulation['map'], {
      playerFaction: 'ironbloom',
      aiFaction: 'aurelia',
      difficulty: 'normal',
      seed: 35702,
      localTeam: 0,
      enableAI: true,
      campaignScenario: buildLiveCampaignScenarioDef(m2, map2),
    });
    assert.equal(
      isCampaignDetachmentSelectionMode(sim2),
      false,
      'Base-building Chapter 2 must restore economy UI and standard worker/combat selection split'
    );
    assert.ok(
      sim2.buildings.some((b) => b.team === 0 && b.type === 'yard'),
      'Chapter 2 spawns authored starter Construction Yard'
    );
    const ch2StartCredits = sim2.teams[0].credits;
    assert.ok(
      ch2StartCredits >= 2550,
      'Chapter 2 must fund both Blast-Stack Turbine ($550) and Smelter Refinery ($2000) in either build order'
    );
    for (let i = 0; i < 60; i++) sim2.step(SIM_DT);
    assert.equal(sim2.teams[0].upkeepPerMinute, 0, 'Campaign mode disables unit/building maintenance upkeep');
    assert.equal(sim2.teams[0].credits, ch2StartCredits, 'Chapter 2 starting VTX does not bleed from upkeep');
    const ch2Markers = collectCampaignWorldMarkers(sim2.campaignRuntime!, map2);
    assert.ok(
      ch2Markers.some(
        (m) => m.coord === map2.campaign.starterBase?.anchorCoord && m.label.includes('BLAST-STACK TURBINE')
      ),
      'The suggested Blast-Stack Turbine is beside the actual Yard'
    );
    const ch2Roster = createCampaignChapterRosterFromPlans('ironbloom', 2, m2.chapterPlans, {
      detachmentOnly: false,
    });
    attachCampaignChapterRoster(sim2, ch2Roster);
    const hudView = getCampaignHudRosterView(sim2, 0, 'ironbloom');
    assert.equal(hudView.hasAnyProduction, true, 'Chapter 2 must show production build tabs in sidebar');
    assert.ok(hudView.itemsByTab.structures.includes('power'), 'Chapter 2 must allow building Turbine Plant');
    assert.ok(hudView.itemsByTab.structures.includes('refinery'), 'Chapter 2 must allow building Vitrix Refinery');
    assert.ok(hudView.itemsByTab.structures.includes('droidbay'), 'Chapter 2 must allow building UGV Assembly Bunker');
  });

  test('All 9 packaged campaign broadcast plates exist locally', () => {
    const dir = path.resolve(process.cwd(), 'assets/campaign/broadcasts');
    const expected = [
      'of-01-red-bathing-cap.jpg',
      'of-02-municipal-pool.jpg',
      'of-03-second-circuit.jpg',
      'of-04-anyone-for-the-baths.jpg',
      'of-05-five-waiting-vehicles.jpg',
      'of-06-intact-vesper-two-notes.jpg',
      'b1-missing-note.jpg',
      'b2-night-service.jpg',
      'b3-public-hearing.jpg',
    ];
    for (const file of expected) {
      const full = path.join(dir, file);
      assert.ok(fs.existsSync(full), `Missing broadcast artwork plate: ${file}`);
      assert.ok(fs.statSync(full).size > 20_000, `Broadcast artwork plate too small: ${file}`);
    }
  });
});
