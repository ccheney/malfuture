import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignMissionId } from '../src/game/campaign/types.js';
import { CampaignCoach, type CampaignControls } from '../src/ui/campaignCoach.js';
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
  return { rail, start, text, restore: harness.restore };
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
