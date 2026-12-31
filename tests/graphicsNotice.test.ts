import { describe, expect, test } from 'vite-plus/test';
import type { GraphicsChipKind } from '../src/engine/graphicsChip.js';
import { createMemoryStorage } from '../src/ui/domUtils.js';
import { GraphicsNotice, graphicsAdvice } from '../src/ui/graphicsNotice.js';

function noticeFor(
  kind: GraphicsChipKind,
  storage = createMemoryStorage().storage,
  windows = true,
  desktopApp = false
) {
  const shown: string[] = [];
  const notice = new GraphicsNotice({
    chipKind: () => kind,
    show: (text) => shown.push(text),
    windows,
    desktopApp,
    storage,
  });
  const run = (seconds: number, frameMs: number, reliefLevel = 0) => {
    for (let ms = 0; ms < seconds * 1000; ms += frameMs) notice.observe(frameMs, reliefLevel);
  };
  return { shown, run };
}

describe('slow graphics notice', () => {
  test('comes once for software drawing, and not again on the next visit', () => {
    const { storage } = createMemoryStorage();
    const first = noticeFor('software', storage);
    first.run(9, 80);
    expect(first.shown).toHaveLength(0);
    first.run(60, 80);
    expect(first.shown).toEqual([graphicsAdvice('software', true, false)]);
    const second = noticeFor('software', storage);
    second.run(60, 80);
    expect(second.shown).toHaveLength(0);
  });

  test('stores the kind of chip, never its name', () => {
    const written: string[] = [];
    const storage = { getItem: () => null, setItem: (...entry: string[]) => void written.push(...entry) };
    noticeFor('integrated', storage).run(20, 80);
    expect(written).toEqual(['malfuture.graphicsNotice.v1', 'integrated']);
  });

  test('stays away from games that run well', () => {
    for (const kind of ['software', 'integrated'] as const) {
      const { shown, run } = noticeFor(kind);
      run(120, 16.7);
      run(120, 33.4);
      run(5, 90);
      run(30, 16.7);
      run(120, 5000);
      expect(shown).toHaveLength(0);
    }
  });

  test('still comes when only a much reduced picture keeps the frames smooth', () => {
    const { shown, run } = noticeFor('software');
    run(20, 25, 4);
    expect(shown).toHaveLength(1);
  });

  test('speaks only when the player can do something', () => {
    expect(graphicsAdvice('other', true, false)).toBe('');
    // A Mac or Linux computer with an integrated chip.
    expect(graphicsAdvice('integrated', false, false)).toBe('');
    expect(graphicsAdvice('integrated', false, true)).toBe('');
    expect(graphicsAdvice('integrated', true, false)).toContain(
      'plug the monitor into it. On a laptop, set your browser to High performance'
    );
    expect(graphicsAdvice('integrated', true, true)).toContain('plug the monitor into it and restart');
    expect(graphicsAdvice('integrated', true, true)).not.toContain('laptop');
    expect(graphicsAdvice('software', false, false)).toContain('browser');
    expect(graphicsAdvice('software', true, true)).not.toContain('browser');
    const { shown, run } = noticeFor('other');
    run(60, 90);
    expect(shown).toHaveLength(0);
  });
});
