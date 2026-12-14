import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AlertStackModel, alertToastOptions, unannouncedCoreCue } from '../src/ui/alertStack.js';

test('core status replaces the previous handoff at this fight and leaves the other front intact', () => {
  const stack = new AlertStackModel();
  const report = (cue: string, x: number, time: number) =>
    stack.push(
      {
        title: cue,
        tone: 'info',
        ttlMs: 4200,
        ...alertToastOptions(cue, 'relic', x, 100),
      },
      time
    ).chip;
  const first = report('enemy_relic', 100, 0);
  const other = report('relic_picked_up', 221, 10);
  for (let i = 1; i <= 40; i++) {
    const cue = i % 2 ? 'relic_dropped' : 'relic_picked_up';
    const chip = report(cue, 100 + i, i * 100);
    assert.equal(chip.id, first.id);
    assert.equal(chip.title, cue);
    assert.equal(chip.x, 100 + i);
    assert.equal(chip.count, 1);
  }
  assert.equal(stack.live(4001).length, 2);
  assert.equal(other.x, 221);
  assert.equal(report('relic_secured', 141, 4070).id, first.id);
  assert.deepEqual(
    stack.live(4700).map((c) => c.title),
    ['relic_secured']
  );
  assert.equal(stack.live(8300).length, 0);
});

test('a suppressed core ping only gets a fallback for a visible handoff or a friendly recovery', () => {
  const mirrored = (cue: string) => ({ kind: 'announce', cue });
  assert.equal(unannouncedCoreCue('relic_pickup', mirrored('enemy_relic'), true, false), null);
  assert.equal(unannouncedCoreCue('relic_pickup', mirrored('relic_picked_up'), true, true), null);
  assert.equal(unannouncedCoreCue('relic_dropped', mirrored('relic_dropped'), true, false), null);
  assert.equal(unannouncedCoreCue('relic_dropped', undefined, false, false), null);
  assert.equal(unannouncedCoreCue('relic_pickup', undefined, false, false), null);
  assert.equal(unannouncedCoreCue('relic_pickup', undefined, false, true), 'relic_picked_up');
  assert.equal(unannouncedCoreCue('relic_pickup', undefined, true, false), 'enemy_relic');
  assert.equal(unannouncedCoreCue('relic_dropped', mirrored('unit_ready'), true, false), 'relic_dropped');
});
