import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  AI_COPY_SLOT_LIMITS,
  DEBRIEF_JSON_SCHEMA,
  LocalAiManager,
  buildDeterministicOrbitalDebrief,
  finishGeneratedLabel,
  finishGeneratedSentence,
  type LocalLanguageModelApi,
} from '../src/ai/localAi.js';

const L = AI_COPY_SLOT_LIMITS;

/** Cuts `text` at exactly `cap` characters, the way the schema's maxLength stops the model. */
function cutAtCap(text: string, cap: number): string {
  assert.ok(text.length > cap, 'the sample must run past the cap');
  return text.slice(0, cap);
}

function mockModel(reply: Record<string, unknown>): { api: LocalLanguageModelApi; prompts: string[] } {
  const prompts: string[] = [];
  const session = {
    async prompt(promptText: string, opts?: { responseConstraint?: unknown }) {
      prompts.push(promptText);
      assert.equal(opts?.responseConstraint, DEBRIEF_JSON_SCHEMA);
      return JSON.stringify(reply);
    },
    destroy() {},
  };
  const api = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async prompt() {
          return '';
        },
        async clone() {
          return session;
        },
        destroy() {},
      };
    },
  } as unknown as LocalLanguageModelApi;
  return { api, prompts };
}

test('a turning point the length cap cut mid-word falls back to complete copy', async () => {
  const runOn =
    'Initial engagements across Tether Concourse, Vesper Concourse, Jackal Outpost, Volt Foundry and Slag Quarter ' +
    "were overwhelmed by Rustborn Nomad's overwhelming force, ultimately leading to strategic dis-integration of the line.";
  const cut = cutAtCap(runOn, L.debriefTurningPoint);
  assert.equal(finishGeneratedSentence(cut, L.debriefTurningPoint), '', 'no full sentence is left to keep');

  const { api, prompts } = mockModel({
    headline: 'Nomad Badlands Engagement - Defeat & Analysis',
    tacticalGrade: 'D',
    turningPoint: cut,
    strengths: ['Held the yard'],
    improvements: ['Scout the eastern ridge before committing armor.'],
    commanderSignoff: 'Regroup and rearm.',
  });
  const ai = new LocalAiManager({ LanguageModel: api });
  const summary = { victory: false, faction: 'ironbloom', durationSec: 900 };
  const debrief = await ai.generateOrbitalDebrief(summary);

  assert.equal(debrief.source, 'ai');
  assert.equal(debrief.headline, 'Nomad Badlands Engagement - Defeat & Analysis');
  assert.equal(debrief.turningPoint, buildDeterministicOrbitalDebrief(summary).turningPoint);
  assert.match(debrief.turningPoint, /[.!?]$/);
  assert.deepEqual(debrief.strengths, ['Held the yard'], 'a short item without a full stop is kept');
  // The prompt asks for lengths under the caps, so the model finishes before the cap stops it.
  assert.match(prompts[0], /turningPoint of 1-2 complete sentences under \d+ characters/);
  assert.match(prompts[0], /at most two of the places/);
});

test('cut text keeps its last full sentence; cut labels and list items are replaced or dropped', () => {
  const twoSentences =
    'Rustborn armor broke through at Jackal Outpost after the eastern turrets lost power. ' +
    'The counter-attack stalled in the open ground north of the refinery while reinforcements waited for an armored escort from the western depot that never';
  const cut = cutAtCap(twoSentences, L.debriefTurningPoint);
  assert.equal(
    finishGeneratedSentence(cut, L.debriefTurningPoint),
    'Rustborn armor broke through at Jackal Outpost after the eastern turrets lost power.'
  );
  // Over-long text from a model that ignores the cap is trimmed the same way.
  assert.equal(
    finishGeneratedSentence(`${twoSentences} arrived.`, L.debriefTurningPoint),
    'Rustborn armor broke through at Jackal Outpost after the eastern turrets lost power.'
  );
  assert.equal(finishGeneratedSentence('Expand earlier to the west field,', L.debriefImprovement), '');
  assert.equal(finishGeneratedLabel('Defeat at the Ridge -', L.debriefHeadline), '');
  assert.equal(finishGeneratedLabel('x'.repeat(L.debriefHeadline), L.debriefHeadline), '');
  assert.equal(finishGeneratedLabel('Steel holds.', L.debriefSignoff), 'Steel holds.');
});

test('the deterministic turning point drops clauses instead of cutting a word', () => {
  const debrief = buildDeterministicOrbitalDebrief({
    victory: false,
    faction: 'rustborn',
    durationSec: 1500,
    unitsLost: 42,
    enemiesDestroyed: 17,
    placeKillCounts: [{ placeName: 'Cooling Tower Nine Substation Annex West', kills: 12, losses: 9 }],
    teams: [
      { id: 0, faction: 'rustborn', isHuman: true },
      { id: 1, faction: 'aurelia', kills: 31 },
      { id: 2, faction: 'ironbloom', kills: 22 },
      { id: 3, faction: 'glassbone', kills: 14 },
      { id: 4, faction: 'aurelia', kills: 9, defeated: true },
    ],
  });
  assert.ok(debrief.turningPoint.length <= L.debriefTurningPoint);
  assert.equal(debrief.turningPoint.includes('…'), false, 'no cut-off ellipsis');
  assert.match(debrief.turningPoint, /\.$/);
  assert.ok(
    debrief.turningPoint.includes('Cooling Tower Nine Substation Annex West'),
    'the place clause fits and stays'
  );
});
