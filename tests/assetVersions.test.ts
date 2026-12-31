import assert from 'node:assert/strict';
import { cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'vite-plus/test';
import { AMBIENCE_ONESHOT_URLS, SOUND_BED_URLS } from '../src/engine/ambienceAudio.js';
import { resolveAssetUrl, setAssetRoot, setAssetVersions } from '../src/engine/assetUrl.js';
import { ASSET_VERSIONS } from '../src/engine/assetVersions.js';
import { SFX_MANIFEST } from '../src/engine/audio.js';
import { warTakes } from '../src/engine/campaign/warTakes.js';
import { CORP_BILLBOARD_LOGOS } from '../src/engine/corpBillboardAtlas.js';
import { SIGNAGE_POSTERS, SOLARPUNK_SIGNAGE_POSTERS } from '../src/engine/htmlSignageAtlas.js';
import { DISCOVERY_STINGERS, MAP_INTRO_STINGERS, TRACK_MAP } from '../src/engine/music.js';
import { portraitUrl } from '../src/ui/holoPortrait.js';
import { LOBBY_SCENES, lobbySceneSources } from '../src/ui/lobbyStage.js';
import { UpdateNoticeController } from '../src/ui/updateNotice.js';
import { hashAssets, keptVersions, stampAssetVersions } from '../vite.config.js';

const ROOT = dirname(import.meta.dirname);
const ASSETS = join(ROOT, 'assets');

afterEach(() => {
  setAssetRoot(null);
  setAssetVersions(ASSET_VERSIONS);
});

interface HeaderRule {
  source: string;
  has?: Array<{ type: string; key: string; value: string }>;
  headers: Array<{ key: string; value: string }>;
}

/** The Cache-Control that `vercel.json` gives an address, or null for Vercel's default: check every time. */
function cacheControl(address: string): string | null {
  const url = new URL(address, 'https://malfuture.com');
  const { headers } = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: HeaderRule[] };
  let found: string | null = null;
  for (const rule of headers) {
    if (!new RegExp(`^${rule.source}$`).test(url.pathname)) continue;
    const met = (rule.has ?? []).every((need) => {
      assert.equal(need.type, 'query');
      return new RegExp(need.value).test(url.searchParams.get(need.key) ?? '');
    });
    if (met) found = rule.headers.find((header) => header.key === 'Cache-Control')?.value ?? found;
  }
  return found;
}

test('asset addresses carry the version of their file, or of their folder', () => {
  setAssetVersions({ 'music/a.mp3': 'AAAAAA', 'sfx/voices/en/chitin': 'BBBBBB' });
  setAssetRoot('https://malfuture.com/r/../?replay=x');
  assert.equal(resolveAssetUrl('./assets/music/a.mp3'), 'https://malfuture.com/assets/music/a.mp3?v=AAAAAA');
  assert.equal(
    resolveAssetUrl('./assets/sfx/voices/en/chitin/unit_ready.mp3'),
    'https://malfuture.com/assets/sfx/voices/en/chitin/unit_ready.mp3?v=BBBBBB'
  );
  assert.equal(resolveAssetUrl('./assets/music/b.mp3'), 'https://malfuture.com/assets/music/b.mp3');
  assert.equal(resolveAssetUrl('./version.json'), 'https://malfuture.com/version.json');
  assert.equal(resolveAssetUrl('/api/replays'), '/api/replays');
});

test('a changed file gets a new version and every other file keeps its own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'asset-versions-'));
  const copy = dir + '-copy';
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  try {
    for (const folder of ['lobby-bg', 'logos', 'music', 'portraits', 'posters', 'sfx'])
      write(`${folder}/a.mp3`, folder);
    write('portraits/source.png', 'not shipped');
    write('campaign/dead-weight/orders.mp3', 'orders');
    write('campaign/gallery/survey.webp', 'survey');
    write('campaign/broadcasts/scene.webp', 'scene');
    write('sfx/campaign/intro.mp3', 'effect');
    write('music/campaign/theme.mp3', 'theme');
    write('sfx/voices/en/campaign/line.mp3', 'line');
    write('sfx/voices/en/campaign/broadcasts/intro.mp3', 'intro');
    for (const bank of ['en/chitin', 'en/aurelia', 'de/chitin'])
      for (const line of ['hello', 'bye']) write(`sfx/voices/${bank}/${line}.mp3`, bank + line);
    const before = hashAssets(dir);
    assert.deepEqual(Object.keys(before), [
      'campaign/dead-weight',
      'campaign/gallery',
      'lobby-bg/a.mp3',
      'logos/a.mp3',
      'music/a.mp3',
      'portraits/a.mp3',
      'posters/a.mp3',
      'sfx/a.mp3',
      'sfx/voices/de/chitin',
      'sfx/voices/en/aurelia',
      'sfx/voices/en/chitin',
    ]);
    for (const version of Object.values(before)) assert.match(version, /^[A-Za-z0-9_-]{6}$/);

    write('campaign/gallery/survey.webp', 'new map');
    write('campaign/broadcasts/scene.webp', 'updated scene');
    write('music/a.mp3', 'new take');
    write('sfx/voices/en/campaign/broadcasts/intro.mp3', 'new intro');
    write('sfx/voices/en/chitin/bye.mp3', 'en/chitinBYE');
    // Files that a computer leaves in a folder do not count.
    write('sfx/voices/en/aurelia/.DS_Store', 'left by the Finder');
    const after = hashAssets(dir);
    const changed = Object.keys(after).filter((key) => after[key] !== before[key]);
    assert.deepEqual(changed, ['campaign/gallery', 'music/a.mp3', 'sfx/voices/en/chitin']);

    // A page from either release, asking the other for its own version, gets an answer the browser may not keep.
    for (const [page, server] of [
      [before, after],
      [after, before],
    ]) {
      const kept = keptVersions(server);
      const refused = Object.keys(page).filter(
        (key) => !new RegExp(kept[`/assets/${key.split('/')[0]}/(.*)`]).test(page[key])
      );
      assert.deepEqual(refused, changed);
    }

    // A copy of the same files elsewhere, as on a build machine, gets the same versions.
    cpSync(dir, copy, { recursive: true });
    assert.deepEqual(hashAssets(copy), after);
  } finally {
    for (const made of [dir, copy]) rmSync(made, { recursive: true, force: true });
  }
});

test('a web build versions every sound, track and picture the game loads by name', () => {
  assert.deepEqual(ASSET_VERSIONS, {}, 'the dev server and tests run without versions');
  const file = 'C:\\any\\src\\engine\\assetVersions.ts';
  assert.equal(stampAssetVersions(ASSETS, true).load(file), null, 'desktop files are local');
  assert.equal(stampAssetVersions(ASSETS, false).load('/any/src/engine/assetUrl.ts'), null);
  const code = stampAssetVersions(ASSETS, false).load(file)!;
  assert.ok(code.length < 25_000, `every visitor downloads this list; it is ${code.length} bytes`);
  setAssetVersions(JSON.parse(code.slice(code.indexOf('{'), code.lastIndexOf('}') + 1)));
  setAssetRoot('https://malfuture.com/');

  const voices = globSync('sfx/voices/*/{aurelia,chitin,glassbone,ironbloom,rustborn}/*.mp3', { cwd: ASSETS });
  assert.ok(voices.length > 1800);
  const campaign = globSync('campaign/{dead-weight,gallery}/*.{webp,mp3}', { cwd: ASSETS });
  assert.equal(
    campaign.length,
    Object.keys(warTakes).length + 60,
    'all field recordings and 60 mission or district images'
  );
  const addresses = [
    ...Object.values(SFX_MANIFEST).flatMap((entry) => entry.urls),
    ...Object.values(SOUND_BED_URLS),
    ...Object.values(AMBIENCE_ONESHOT_URLS),
    ...Object.values(TRACK_MAP).map((track) => track.url),
    ...DISCOVERY_STINGERS.map((stinger) => stinger.url),
    ...Object.values(MAP_INTRO_STINGERS).map((stinger) => stinger.url),
    ...[...CORP_BILLBOARD_LOGOS, ...SIGNAGE_POSTERS, ...SOLARPUNK_SIGNAGE_POSTERS].map((sign) => sign.url),
    ...LOBBY_SCENES.map((_, scene) => lobbySceneSources(scene).src),
    ...[...voices, ...campaign].map((file) => './assets/' + file.replaceAll('\\', '/')),
  ];
  assert.ok(addresses.length > 2200);
  for (const address of [...addresses.map(resolveAssetUrl), portraitUrl('chitin')])
    assert.equal(cacheControl(address), 'public, max-age=31536000, immutable', address);
});

test('vercel.json keeps exactly the versions of the files in this checkout', () => {
  const { headers } = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: HeaderRule[] };
  const listed = headers.filter((rule) => rule.has).map((rule) => [rule.source, rule.has?.[0].value]);
  const expected = keptVersions(hashAssets(ASSETS));
  assert.deepEqual(
    Object.fromEntries(listed),
    expected,
    'Run "bun run assets:versions" after changing a file in assets/'
  );
  for (const value of Object.values(expected)) assert.ok(value.length <= 4096, 'Vercel refuses a longer condition');
  assert.equal(cacheControl('/assets/music/acid-harbor.mp3?v=AAAAAA'), null, 'a version from another release');
});

test('no address without a version is ever cached for good', () => {
  const files = globSync('**/*.*', { cwd: ASSETS }).map((file) => '/assets/' + file.replaceAll('\\', '/'));
  assert.ok(files.length > 2800);
  for (const file of files) assert.equal(cacheControl(file), null, file);
  for (const query of ['?v=', '?v=short', '?v=toolong', '?v=has%20sp', '?t=AAAAAA'])
    assert.equal(cacheControl('/assets/music/a.mp3' + query), null, query);
  assert.equal(cacheControl('/version.json?v=AAAAAA'), 'no-store, no-cache, must-revalidate');
  assert.equal(cacheControl('/?v=AAAAAA'), null);
});

test('a page older than the server stops using its versions', async () => {
  setAssetVersions({ 'music/a.mp3': 'AAAAAA' });
  setAssetRoot('https://malfuture.com/');
  let buildId = 'build-1';
  const notice = new UpdateNoticeController({
    currentBuildId: 'build-1',
    fetchImpl: (async () => ({ ok: true, json: async () => ({ buildId }) })) as unknown as typeof fetch,
  });
  await notice.checkNow({ force: true });
  assert.equal(resolveAssetUrl('./assets/music/a.mp3'), 'https://malfuture.com/assets/music/a.mp3?v=AAAAAA');
  buildId = 'build-2';
  await notice.checkNow({ force: true });
  assert.equal(resolveAssetUrl('./assets/music/a.mp3'), 'https://malfuture.com/assets/music/a.mp3');
});

test('every loader that takes an asset address resolves it first', () => {
  for (const file of globSync('src/{engine,ui}/**/*.ts', { cwd: ROOT })) {
    const code = readFileSync(join(ROOT, file), 'utf8');
    if (!code.includes('./assets/')) continue;
    const direct = /\.src = (url|d\.posterUrl|(track|spec|meta)\.url);|fetch\(url\)/.exec(code);
    assert.equal(direct?.[0], undefined, `${file} must use resolveAssetUrl`);
  }
});
