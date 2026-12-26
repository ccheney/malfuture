import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { PHONE_CARD_QUERY, phoneCardScript, type PhoneCard } from '../src/ui/phoneCard.js';

const read = (file: string) => readFileSync(resolve(import.meta.dirname, '..', file), 'utf8');

/** A page that runs the card's own script, on a screen that is `narrow` or not. */
function openCard({ narrow = true, search = '', clipboard = true } = {}) {
  let pageLoaded = () => {};
  const part = (hidden = false) => ({
    hidden,
    textContent: 'as in the page',
    aria: 'true',
    click: async () => {},
    setAttribute(_name: string, value: string) {
      this.aria = value;
    },
    addEventListener(_type: string, run: () => Promise<void>) {
      this.click = run;
    },
  });
  const parts = {
    'mobile-gate': part(),
    'mobile-url-text': part(),
    'mobile-copy-btn': part(),
    'mobile-spectate-btn': part(true),
  };
  const copied: string[] = [];
  const classes = new Set<string>();
  const screen = {
    matches: narrow,
    change: () => {},
    addEventListener: (_: string, run: () => void) => (screen.change = run),
  };
  const window: { phoneCard?: PhoneCard } = {};
  const field = { style: {}, select() {}, remove() {}, value: '' };
  const scope = {
    globalThis: window,
    addEventListener: (_type: string, run: () => void) => (pageLoaded = run),
    matchMedia: (query: string) => {
      assert.equal(query, PHONE_CARD_QUERY);
      return screen;
    },
    location: { host: 'malfuture.com', pathname: '/', search, href: `https://malfuture.com/${search}` },
    navigator: {
      clipboard: {
        writeText: async (text: string) => {
          if (!clipboard) throw new Error('refused');
          copied.push(text);
        },
      },
    },
    document: {
      readyState: 'interactive',
      documentElement: { classList: classes },
      body: { append() {} },
      getElementById: (id: keyof typeof parts) => parts[id],
      createElement: () => field,
      execCommand: () => copied.push(`old way: ${field.value}`) > 0,
    },
  };
  new Function(...Object.keys(scope), phoneCardScript())(...Object.values(scope));
  const card = window.phoneCard!;
  let wanted = false;
  void card.wanted.then(() => (wanted = true));
  const isWanted = async () => {
    await vi.advanceTimersByTimeAsync(0);
    return wanted;
  };
  const resize = (matches: boolean) => {
    screen.matches = matches;
    screen.change();
  };
  return { card, parts, copied, classes, isWanted, resize, pageLoaded: () => pageLoaded() };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('phone card: a wide screen gets the game at once, a phone when its window outgrows the card', async () => {
  assert.equal(await openCard({ narrow: false }).isWanted(), true);
  const phone = openCard();
  assert.equal(await phone.isWanted(), false);
  assert.equal(phone.parts['mobile-gate'].aria, 'false');
  phone.resize(false);
  assert.equal(await phone.isWanted(), true);
  assert.equal(phone.parts['mobile-gate'].aria, 'true');
});

test('phone card: the address and the copy button work without the game', async () => {
  const { parts, copied } = openCard({ search: '?join=ABCDEF' });
  assert.equal(parts['mobile-url-text'].textContent, 'malfuture.com?join=ABCDEF');
  assert.equal(parts['mobile-spectate-btn'].hidden, true);
  const button = parts['mobile-copy-btn'];
  await button.click();
  assert.deepEqual(copied, ['https://malfuture.com/?join=ABCDEF']);
  assert.equal(button.textContent, 'COPIED — OPEN ON DESKTOP');
  await vi.advanceTimersByTimeAsync(2500);
  assert.equal(button.textContent, 'COPY DESKTOP LINK');

  const refused = openCard({ clipboard: false });
  await refused.parts['mobile-copy-btn'].click();
  assert.deepEqual(refused.copied, ['old way: https://malfuture.com/']);
});

test('phone card: a replay link offers to watch, which loads the game and later tells it', async () => {
  const phone = openCard({ search: '?replay=abc' });
  const watch = phone.parts['mobile-spectate-btn'];
  assert.equal(watch.hidden, false);
  await watch.click();
  assert.equal(await phone.isWanted(), true);
  assert.equal(phone.card.spectating, true);
  assert.ok(phone.classes.has('spectate-bypass'));

  let spectated = 0;
  phone.card.game = { say: (key) => key, spectate: () => spectated++ };
  await watch.click();
  assert.equal(spectated, 1);
  await phone.parts['mobile-copy-btn'].click();
  assert.equal(phone.parts['mobile-copy-btn'].textContent, 'uiFront.mobile.copied', 'in the language of the game');
});

test('phone card: with a replay link the game loads behind the finished card, with any other link it does not', async () => {
  const phone = openCard({ search: '?replay=abc' });
  assert.equal(await phone.isWanted(), false, 'the card comes first');
  phone.pageLoaded();
  assert.equal(await phone.isWanted(), true);
  assert.equal(phone.card.spectating, false);
  assert.equal(phone.parts['mobile-gate'].aria, 'false', 'the card stays');
  const other = openCard({ search: '?join=ABCDEF' });
  other.pageLoaded();
  assert.equal(await other.isWanted(), false);
});

test('phone card: page, styles and game agree on who gets it, and it fetches a small picture and nothing of the splash', () => {
  const html = read('index.html');
  for (const file of ['styles/loading.css', 'styles/hud/responsive.css'])
    assert.ok(read(file).includes(`@media ${PHONE_CARD_QUERY} {`), file);
  // A comma ends a query, so inside `not (...)` it would make one that no screen matches.
  const [narrow, flat] = PHONE_CARD_QUERY.split(', ');
  assert.ok(html.includes(`href="./assets/loading-bg.jpg" media="not (${narrow} or (${flat}))"`));
  assert.match(html, /<img class="boot-bg-img"[^>]* loading="lazy"/);
  const main = read('src/app/mount.ts');
  assert.match(main, /matchMedia\(PHONE_CARD_QUERY\)/);
  assert.match(main, /if \(phoneCard\.spectating\) spectatorBypass\.start\(\);\s*else syncGateState\(mq\.matches\);/);

  const art = /<img class="mobile-gate-art"[^>]*>/.exec(html)![0];
  assert.match(art, /loading="lazy"/, 'nobody on a desktop downloads it');
  const sizes = [...art.matchAll(/\.\/(assets\/phone-card\/phone-card-(\d+)\.webp) \2w/g)];
  assert.deepEqual(
    sizes.map(([, , width]) => width),
    ['480', '800', '1200']
  );
  for (const [, file] of sizes) assert.ok(statSync(resolve(import.meta.dirname, '..', file)).size < 210_000, file);
  assert.match(html, /<meta property="og:image" content="https:\/\/malfuture\.com\/assets\/og-image\.png">/);
});
