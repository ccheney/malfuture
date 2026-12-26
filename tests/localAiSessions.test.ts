import { expect, test, vi } from 'vite-plus/test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { LocalAiManager, type LocalLanguageModelApi, type LocalLanguageModelSession } from '../src/ai/localAi.js';
import { readRepoFile } from './uiBatchHelpers.js';

setFlagsFromString('--expose_gc');
const collectGarbage = runInNewContext('gc') as () => void;

// A request that is never answered must fail its test, not hang the file.
vi.setConfig({ testTimeout: 3000 });

const never = <T>(): Promise<T> => new Promise<T>(() => {});
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function fakeSession(headline = 'Late but here') {
  const state = { destroyed: 0 };
  const session: LocalLanguageModelSession = {
    prompt: async () => JSON.stringify({ headline }),
    destroy: () => void state.destroyed++,
  };
  return { state, session };
}

/** Asks for a headline the way a match does: what follows the answer refers to the match. */
function askForMatch(ai: LocalAiManager): { match: WeakRef<object>; done: Promise<void> } {
  const match = { units: Array.from({ length: 100 }, (_, i) => i) };
  const done = ai.generateSectorTickerHeadline({ mapName: 'Test' }).then(() => void match.units.length);
  return { match: new WeakRef(match), done };
}

// The browser keeps an open request alive by itself, so the test holds each unanswered promise.
const cases: Array<[string, (held: unknown[]) => LocalLanguageModelApi]> = [
  [
    'availability() never answers',
    (held) => ({
      availability: () => {
        const p = never<string>();
        held.push(p);
        return p;
      },
      create: async () => fakeSession().session,
    }),
  ],
  [
    'create() never answers and ignores its signal',
    (held) => ({
      availability: async () => 'available',
      create: () => {
        const p = never<LocalLanguageModelSession>();
        held.push(p);
        return p;
      },
    }),
  ],
  [
    'the plain session never opens either',
    (held) => ({
      availability: async () => 'available',
      create: (opts) => {
        if (opts?.samplingMode) return Promise.reject(new Error('no sampling modes'));
        const p = never<LocalLanguageModelSession>();
        held.push(p);
        return p;
      },
    }),
  ],
  [
    'every session fails',
    () => ({ availability: async () => 'available', create: () => Promise.reject(new Error('no model')) }),
  ],
  ['the session opens', () => ({ availability: async () => 'available', create: async () => fakeSession().session })],
];

test.each(cases)('a finished match can be collected when %s', async (_name, api) => {
  const held: unknown[] = [];
  const ai = new LocalAiManager({ LanguageModel: api(held) });
  const { match } = askForMatch(ai);
  await settle();
  ai.releaseSessions();
  await settle();
  collectGarbage();
  await settle();
  collectGarbage();
  expect(match.deref()).toBeUndefined();
  expect(held.length).toBeLessThanOrEqual(1);
});

test('a session that opens late in its match still works', async () => {
  const { session, state } = fakeSession();
  let open!: (s: LocalLanguageModelSession) => void;
  const ai = new LocalAiManager({
    LanguageModel: { availability: async () => 'available', create: () => new Promise((resolve) => (open = resolve)) },
  });
  const asked = ai.generateSectorTickerHeadline({ mapName: 'Test' });
  await settle();
  open(session);
  expect((await asked).source).toBe('ai');
  expect(state.destroyed).toBe(0);
  ai.releaseSessions();
  expect(state.destroyed).toBe(1);
});

test('a release cancels the request, closes a session that opens afterwards, and leaves the next match its own', async () => {
  const requests: Array<{ open: (s: LocalLanguageModelSession) => void; signal: AbortSignal }> = [];
  const ai = new LocalAiManager({
    LanguageModel: {
      availability: async () => 'available',
      create: (opts) => new Promise((resolve) => requests.push({ open: resolve, signal: opts?.signal as AbortSignal })),
    },
  });
  const first = ai.generateSectorTickerHeadline({ mapName: 'First' });
  await settle();
  ai.releaseSessions();
  const second = ai.generateSectorTickerHeadline({ mapName: 'Second' });
  expect((await first).source).toBe('fallback');
  expect(requests[0].signal.aborted).toBe(true);
  // The end of the first request must not drop the second one: this shares it instead of opening a third.
  const sharing = ai.generateSectorTickerHeadline({ mapName: 'Second' });
  await settle();
  expect(requests).toHaveLength(2);

  const late = fakeSession('Headline of the old match');
  requests[0].open(late.session);
  await settle();
  expect(late.state.destroyed).toBe(1);

  const current = fakeSession('Headline of the new match');
  requests[1].open(current.session);
  expect((await second).headline).toBe('HEADLINE OF THE NEW MATCH');
  expect((await sharing).headline).toBe('HEADLINE OF THE NEW MATCH');
  expect(current.state.destroyed).toBe(0);
});

test('a cancelled request does not open a plain session for the finished match', async () => {
  const signals: AbortSignal[] = [];
  const ai = new LocalAiManager({
    LanguageModel: {
      availability: async () => 'available',
      create: (opts) => {
        const signal = opts?.signal as AbortSignal;
        signals.push(signal);
        return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
      },
    },
  });
  const asked = ai.generateSectorTickerHeadline({ mapName: 'Test' });
  await settle();
  ai.releaseSessions();
  expect((await asked).source).toBe('fallback');
  await settle();
  expect(signals).toHaveLength(1);
});

test('answers that a release sets free do not reach the next match', () => {
  const main = readRepoFile('src/app/mount.ts');
  expect(main).toMatch(/if \(live\.sim === activeSim && res\?\.headline\)/);
  expect(main).toMatch(/if \(!live\.sim \|\| live\.sim !== activeSim \|\| live\.sim\.gameOver/);
});
