import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vite-plus/test';
import { resolveBroadcastScript } from '../src/game/campaign/broadcasts/index.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import sceneCuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { didJuneDriveLimousine, rehearseAureliaVeryBigCar } from '../src/game/campaign/content/aurelia/home.js';
import { FRACTURE_SEQUENCE_STAGES } from '../src/game/campaign/finale/index.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId } from '../src/game/campaign/types.js';
import { lastLiftScenes } from '../src/ui/campaignInteractivePanels.js';
import { storyArt, timedPictures } from '../src/ui/campaignPictures.js';
import { preparePrologue } from '../src/ui/campaignPrologue.js';
import { factionOpening, missionClosingScenes } from '../src/ui/campaignStory.js';
import { buildBroadcastReplayOptions } from '../src/ui/frontCampaign.js';

interface Branch {
  vennAlive?: boolean;
  rillKeptVoice?: boolean;
  droveLimo?: boolean;
}

const branches: Record<CampaignCommandId, Branch[]> = {
  ironbloom: [{ vennAlive: true }, { vennAlive: false }],
  glassbone: [{ rillKeptVoice: true }, { rillKeptVoice: false }],
  chitin: [{}],
  aurelia: [{ droveLimo: true }, { droveLimo: false }],
  rustborn: [{}],
};

function firstPlaythrough(commandId: CampaignCommandId, choice: string, branch: Branch) {
  const command = CAMPAIGN_CATALOG.commands[commandId];
  const { vennAlive = true, rillKeptVoice = true, droveLimo = false } = branch;
  const opening = preparePrologue({ commandId, progress: null, save: () => {} });
  const ids = opening.scenes.map((s) => s.recording.id);
  ids.push(factionOpening(commandId, command.bookTitle).id);

  for (const mission of command.missions) {
    // The prologue already includes The Missing Note. Mission metadata can
    // mention the same transmission on both sides of a chapter boundary.
    for (const broadcast of CAMPAIGN_CATALOG.broadcasts) {
      if (mission.index === 1 || broadcast.beforeMissionIndex !== mission.index) continue;
      const script = resolveBroadcastScript(broadcast.id, commandId, {
        aureliaSpireStage: 0,
        aureliaVisit2LimoDriven: droveLimo,
      });
      ids.push(...script.beats.map((beat) => beat.recording.id));
    }
    ids.push(...missionClosingScenes(mission, false, droveLimo).map((s) => s.id));
    for (const visit of command.home.visits) {
      if (visit.unlockedAfterMissionId === mission.id) ids.push(visit.id);
    }
  }
  ids.push(
    'last-mile',
    ...FRACTURE_SEQUENCE_STAGES.map((stage) => 'yard-' + (stage.index + 1)),
    'landing-' + commandId
  );
  ids.push(...lastLiftScenes(commandId, choice, vennAlive, rillKeptVoice).map((s) => s.id));
  return ids;
}

test('each first playthrough reaches the ending without repeating a recording or campaign still', () => {
  const ledger: { file: string; sourceSha256: string }[] = JSON.parse(
    readFileSync(new URL('../docs/campaign/visual-provenance.json', import.meta.url), 'utf8')
  ).images;
  const originals = new Map(ledger.map((entry) => [entry.file, entry.sourceSha256]));
  const covered = new Set<string>();
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    for (const { id: option } of CAMPAIGN_CATALOG.ending.roadChoices[command].options) {
      for (const branch of branches[command]) {
        const route = firstPlaythrough(command, option, branch);
        const label = option + ' ' + JSON.stringify(branch);
        const recordings = new Set<string>();
        const pictures = new Map<string, string>();
        const finale = route.indexOf('last-mile');
        for (const [index, id] of route.entries()) {
          assert(!recordings.has(id), `${label} repeats scene ${id}`);
          recordings.add(id);
          covered.add(id);
          const shots = timedPictures(sceneTrack(id, command));
          assert.equal(shots[0]?.startMs, 0, `${label} has no opening picture for ${id}`);
          for (const { art } of shots) {
            const file = storyArt(art).split('/').at(-1)!;
            // The old finale reuses JPEGs. Check every replacement as soon as it ships.
            if (index >= finale && file.endsWith('.jpg')) continue;
            const source = originals.get(file);
            assert(source, `Missing source for ${file}`);
            assert(!pictures.has(source), `${label} reuses ${pictures.get(source)} in ${id} (${file})`);
            pictures.set(source, `${id} (${file})`);
          }
        }
        assert.equal(recordings.size, command === 'aurelia' ? 50 : 48, label);
      }
    }
  }
  assert.deepEqual(covered, new Set(Object.keys(sceneCuts)));
});

test('both rescue routes keep the sweeper’s greeting in the live hearing and its replay after reloading', () => {
  const hearing = 'broadcast-3-public-hearing';
  const mission = CAMPAIGN_CATALOG.commands.aurelia.missions.find((m) => m.id === 'aurelia-07')!;
  for (const [options, expected] of [
    [{ route: 'carpeted_viaduct' }, 'b3-06-very-big-car-june'],
    [{ route: 'department_store_detour' }, 'b3-06-very-big-car-june'],
    [{ decline: true }, 'b3-06-very-big-car'],
  ] as const) {
    let { store } = rehearseAureliaVeryBigCar(options);
    for (const missionId of ['aurelia-05', 'aurelia-06'] as const)
      store = recordMissionVictory(store, { missionId }).store;
    const before = parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(store)).store;
    const drove = didJuneDriveLimousine(before.commands.aurelia);
    const closing = missionClosingScenes(mission, false, drove);
    assert.deepEqual(
      closing.filter((s) => s.id.startsWith('b3-06')).map((s) => s.id),
      [expected]
    );

    const won = recordMissionVictory(before, { missionId: mission.id }).store;
    const after = parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(won)).store;
    const replay = buildBroadcastReplayOptions(after, 'aurelia', hearing);
    assert.equal(resolveBroadcastScript(hearing, 'aurelia', replay).beats.at(-1)?.recording.id, expected);
    assert.equal(buildBroadcastReplayOptions(after, 'chitin', hearing).aureliaVisit2LimoDriven, false);
  }
});

test('early limousine rescue flags and visit status still select June’s hearing', () => {
  const profile = createFreshCampaignProfileStore().commands.aurelia;
  assert.equal(didJuneDriveLimousine(profile), false);
  const legacyFlags = { ...profile, storyFlags: { 'visit_au_2:limo_rescue': true } };
  const legacyVisit = { ...profile, homeVisits: { 'aurelia-visit-2': { status: 'completed' } } };
  assert.equal(didJuneDriveLimousine(legacyFlags), true);
  assert.equal(didJuneDriveLimousine(legacyVisit), true);
  for (const [flag, value] of [
    ['home.visit.aurelia-visit-2.june-drives-personally', true],
    ['aurelia.limo_driver', 'june-drives-personally'],
    ['aurelia.sweeper_knows_name', true],
  ] as const) {
    assert.equal(didJuneDriveLimousine({ ...profile, localStoryFlags: { [flag]: value } }), true, flag);
  }
});
