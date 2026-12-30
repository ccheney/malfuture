import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { isProfileBroadcast, profileHomeVisit, profileMission } from '../src/game/campaign/profileMetadata.js';
import { parseAndMigrateCampaignProfiles } from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  listCommandHomeVisitIds,
  listCommandMissionIds,
  summarizeCampaignProfiles,
} from '../src/game/campaign/profiles.js';
import { CAMPAIGN_BROADCAST_ORDER } from '../src/game/campaign/types.js';

test('profile IDs, unlocks and names match every command in the full catalog', () => {
  const summaries = summarizeCampaignProfiles(createFreshCampaignProfileStore());
  for (const commandId of CAMPAIGN_CATALOG.commandOrder) {
    const { name, missions, home } = CAMPAIGN_CATALOG.commands[commandId];
    assert.equal(summaries[commandId].name, name);
    assert.deepEqual(
      listCommandMissionIds(commandId),
      missions.map((m) => m.id)
    );
    assert.deepEqual(
      listCommandHomeVisitIds(commandId),
      home.visits.map((v) => v.id)
    );
    for (const { id, index, unlocksHomeVisitId, unlocksEndingId } of missions) {
      assert.deepEqual(profileMission(id), {
        id,
        commandId,
        index,
        ...(unlocksHomeVisitId && { unlocksHomeVisitId }),
        ...(unlocksEndingId && { unlocksEndingId }),
      });
    }
    for (const { id, visitIndex, unlockedAfterMissionId } of home.visits) {
      assert.deepEqual(profileHomeVisit(id), { id, commandId, visitIndex, unlockedAfterMissionId });
    }
  }
  assert.deepEqual(
    CAMPAIGN_BROADCAST_ORDER,
    CAMPAIGN_CATALOG.broadcasts.map((b) => b.id)
  );
  assert.equal(isProfileBroadcast('unknown'), false);
  assert.equal(profileMission('ironbloom-1'), undefined);
  assert.equal(profileHomeVisit('ironbloom-visit-4'), undefined);
});

test('legacy ID-only saves hydrate identically with profile metadata or the complete catalog', () => {
  for (const commandId of CAMPAIGN_CATALOG.commandOrder) {
    const command = CAMPAIGN_CATALOG.commands[commandId];
    const road = CAMPAIGN_CATALOG.ending.roadChoices[commandId];
    for (const option of road.options) {
      const raw = JSON.stringify({
        version: 0,
        factions: {
          [commandId]: {
            victories: command.missions.map((m) => m.id),
            liftChoice: option.id,
            broadcasts: [...CAMPAIGN_BROADCAST_ORDER, 'unknown'],
            activeRun: { kind: 'home_visit', scenarioId: command.home.visits[2].id },
          },
        },
      });
      const actual = parseAndMigrateCampaignProfiles(raw);
      assert.deepEqual(actual, parseAndMigrateCampaignProfiles(raw, { catalog: CAMPAIGN_CATALOG }));
      const profile = actual.store.commands[commandId];
      assert.equal(profile.lastFreightCard?.optionId, option.id);
      assert.equal(profile.lastFreightCard?.outcomeSummary, option.outcomeSummary);
      assert.equal(profile.lastFreightCard?.epilogueHook, road.epilogueHook);
      assert.deepEqual(profile.viewedBroadcastIds, CAMPAIGN_BROADCAST_ORDER);
      assert.equal(profile.activeRun?.chapterIndex, 7);
    }
  }
});

test('an explicit restricted catalog stays authoritative for profile lookups', () => {
  const catalog = { ...CAMPAIGN_CATALOG, commandOrder: ['rustborn'] as const, broadcasts: [] };
  assert.equal(profileMission('ironbloom-01', catalog), undefined);
  assert.equal(profileHomeVisit('ironbloom-visit-1', catalog), undefined);
  assert.equal(isProfileBroadcast(CAMPAIGN_BROADCAST_ORDER[0], catalog), false);
  assert.equal(profileMission('rustborn-09', catalog)?.index, 9);
});
