import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_ORDER,
  BUILDINGS,
  BUILDING_ORDER,
  FACTION_ORDER,
  RESEARCH,
  SALVAGE_SMELTER_RATE,
  SIM_DT,
  SIM_TICK_HZ,
  UNITS,
  UNIT_ORDER,
  YARD_TIERS,
} from '../src/game/config.js';
import { FACTION_LORE } from '../src/game/factionLore.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import type { SimulationLike } from '../src/game/types.js';
import { Simulation } from '../src/game/simulation.js';
import { computeSimCheckpointHash, type ReplaySimLike } from '../src/game/replayManager.js';
import { SUPPORTED_COMMAND_LIST } from '../src/net/netSync.js';
import { buildCpuModels } from '../src/assets/models.js';
import { CAMPAIGN_ENABLED } from '../src/ui/campaignAvailability.js';
import { shouldCopyStaticAsset } from '../vite.config.js';

const ROOT = resolve(import.meta.dirname, '..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function decodeOriginTrialPayload(token: string): { origin: string; feature: string; expiry: number } {
  const buf = Buffer.from(token.trim(), 'base64');
  // Chrome Origin-Trial v3 wire format: [1B version][64B signature][4B big-endian payload length][JSON payload]
  const payloadLen = buf.readUInt32BE(65);
  const jsonStr = buf.subarray(69, 69 + payloadLen).toString('utf8');
  return JSON.parse(jsonStr) as { origin: string; feature: string; expiry: number };
}

test('zero runtime npm dependencies and pinned Bun runtime in .tool-versions', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    packageManager?: string;
  };
  assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0, 'package.json must have zero runtime dependencies');
  assert.equal(
    Object.keys(pkg.optionalDependencies ?? {}).length,
    0,
    'package.json must have zero optionalDependencies'
  );
  assert.equal(Object.keys(pkg.peerDependencies ?? {}).length, 0, 'package.json must have zero peerDependencies');
  assert.ok(Object.keys(pkg.devDependencies ?? {}).length > 0, 'package.json must retain devDependencies');

  const toolVersions = readFileSync(join(ROOT, '.tool-versions'), 'utf8').trim();
  const bunLine = toolVersions
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('bun '));
  assert.ok(bunLine, '.tool-versions must pin bun');
  const pinnedVersion = bunLine.split(/\s+/)[1];
  assert.equal(pkg.packageManager, `bun@${pinnedVersion}`, 'packageManager must match .tool-versions bun pin');
});

test('100% strict TypeScript across src/, api/, tests/, and vite.config.ts (0 .js source files)', () => {
  const forbiddenExt = new Set(['.js', '.jsx', '.mjs', '.cjs']);
  for (const dir of ['src', 'api', 'tests']) {
    const bad = walkFiles(join(ROOT, dir)).filter((f) => forbiddenExt.has(extname(f)));
    assert.deepEqual(bad, [], `Found forbidden JavaScript files under ${dir}/: ${bad.join(', ')}`);
  }

  const tsconfig = JSON.parse(readFileSync(join(ROOT, 'tsconfig.json'), 'utf8')) as {
    compilerOptions: Record<string, unknown>;
    include: string[];
  };
  assert.equal(tsconfig.compilerOptions.target, 'ES2025', 'tsconfig.json must target ES2025');
  assert.equal(tsconfig.compilerOptions.strict, true, 'tsconfig.json must enforce strict: true');
  assert.equal(
    tsconfig.compilerOptions.verbatimModuleSyntax,
    true,
    'tsconfig.json must enforce verbatimModuleSyntax: true'
  );
  assert.equal(
    tsconfig.compilerOptions.erasableSyntaxOnly,
    true,
    'tsconfig.json must enforce erasableSyntaxOnly: true'
  );
  assert.equal(
    tsconfig.compilerOptions.noImplicitOverride,
    true,
    'tsconfig.json must enforce noImplicitOverride: true'
  );
  assert.equal(tsconfig.compilerOptions.moduleDetection, 'force', 'tsconfig.json must enforce moduleDetection: force');
  assert.equal(tsconfig.compilerOptions.allowJs, false, 'tsconfig.json must enforce allowJs: false');
  assert.equal(tsconfig.compilerOptions.noEmit, true, 'tsconfig.json must enforce noEmit: true');
  for (const inc of ['src/**/*', 'api/**/*', 'tests/**/*', 'vite.config.ts']) {
    assert.ok(tsconfig.include.includes(inc), `tsconfig.json include missing ${inc}`);
  }

  const badSpecs: string[] = [];
  const relImportRe = /(?:^|\s)(?:from|import)\s+['"](\.[^'"]+)['"]/gm;
  for (const dir of ['src', 'api', 'tests']) {
    for (const file of walkFiles(join(ROOT, dir))) {
      if (!file.endsWith('.ts')) continue;
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(relImportRe)) {
        const spec = m[1];
        if (!/\.(?:js|mjs|json|css)$|\?raw$/.test(spec)) {
          badSpecs.push(`${file.slice(ROOT.length + 1)} -> ${spec}`);
        }
      }
    }
  }
  assert.deepEqual(badSpecs, [], `Relative TS imports must use explicit .js/.mjs/.json/.css/?raw extensions`);
});

test('core deterministic 20 Hz, finite economy, pop-cap tiers, fair AI, and exit-apron invariants', () => {
  assert.equal(SIM_TICK_HZ, 20, 'simulation tick rate must stay 20 Hz');
  assert.equal(SIM_DT, 1 / 20, 'SIM_DT must equal 1 / 20');
  assert.equal(SALVAGE_SMELTER_RATE, 0, 'SALVAGE_SMELTER_RATE must remain 0 (Alloy comes from relays/salvage)');

  assert.deepEqual(
    [YARD_TIERS[1].popCap, YARD_TIERS[2].popCap, YARD_TIERS[3].popCap, YARD_TIERS[4].popCap],
    [75, 130, 200, 280],
    'YARD_TIERS population caps must remain 75 -> 130 -> 200 -> 280'
  );

  for (const diffId of ['easy', 'normal', 'hard', 'brutal'] as const) {
    assert.ok(AI_DIFFICULTY_ORDER.includes(diffId), `Missing fair AI difficulty ${diffId}`);
    const spec = AI_DIFFICULTIES[diffId];
    assert.equal(spec.incomeMult, 1.0, `Fair AI ${diffId} must run at 1.0x income`);
    assert.equal(spec.buildRateMult, 1.0, `Fair AI ${diffId} must run at 1.0x build rate`);
  }
  assert.ok(AI_DIFFICULTIES.unfair.incomeMult > 1.0, 'unfair AI should remain the sole opt-in boosted difficulty');

  const sim = new Simulation({ mapId: 'rustbasin', seed: 101 });
  for (const [bType, def] of Object.entries(BUILDINGS)) {
    const expectsApron = Boolean(
      def.trains || def.spawnsHarvester || def.spawnsSalvager || bType === 'refinery' || bType === 'extractor'
    );
    assert.equal(sim.hasExitApron(bType), expectsApron, `${bType} exit apron mismatch`);
    if (expectsApron) {
      const apron = sim.getBuildingExitApron(bType, 20, 20);
      assert.equal(apron.length, def.w, `${bType} south exit apron must span footprint width`);
      assert.ok(
        apron.every((t) => t.tz === 20 + def.h),
        `${bType} exit apron must sit 1 tile south of footprint`
      );
    }
  }
});

test('cross-cutting completeness: every unit, building, and research id has lore, 3D model, and inspector metadata across all 5 factions', () => {
  const models = buildCpuModels();
  const sim = new Simulation({ mapId: 'rustbasin', seed: 42 });

  const buildingKeys = Object.keys(BUILDINGS);
  assert.ok(buildingKeys.includes('yard'), 'BUILDINGS must include yard');
  for (const id of BUILDING_ORDER) {
    assert.ok(BUILDINGS[id], `BUILDING_ORDER entry ${id} missing from BUILDINGS`);
  }
  for (const id of buildingKeys) {
    if (id !== 'yard') {
      assert.ok(BUILDING_ORDER.includes(id), `BUILDINGS entry ${id} missing from BUILDING_ORDER`);
    }
    const def = BUILDINGS[id];
    assert.ok(Number.isFinite(def.hp) && def.hp > 0, `Building ${id} must have finite positive HP`);
    for (const faction of FACTION_ORDER) {
      const lore = FACTION_LORE[faction].buildings[id];
      assert.ok(lore?.name && lore?.short && lore?.desc, `Missing factionLore.buildings.${id} for ${faction}`);
      assert.ok(models.buildingsByFaction[faction]?.[id], `Missing 3D building model ${id} for ${faction}`);
    }
    const insp = getEntityInspectorData(
      sim as unknown as SimulationLike,
      {
        entityKind: 'building',
        id: 9000,
        type: id,
        owner: 0,
        hp: def.hp,
        maxHp: def.hp,
        tx: 10,
        tz: 10,
        x: 20,
        z: 20,
        complete: true,
      } as never
    );
    assert.ok(
      insp.role &&
        insp.description &&
        Number.isFinite(insp.maxHp) &&
        !/undefined|NaN/.test(`${insp.role} ${insp.description}`),
      `Invalid inspector data for building ${id}`
    );
  }

  const unitKeys = Object.keys(UNITS);
  assert.deepEqual([...UNIT_ORDER].sort(), [...unitKeys].sort(), 'UNIT_ORDER and UNITS keys must match exactly');
  for (const id of unitKeys) {
    const def = UNITS[id];
    assert.ok(Number.isFinite(def.hp) && def.hp > 0, `Unit ${id} must have finite positive HP`);
    for (const faction of FACTION_ORDER) {
      const lore = FACTION_LORE[faction].units[id];
      assert.ok(lore?.name && lore?.short && lore?.desc, `Missing factionLore.units.${id} for ${faction}`);
      assert.ok(models.unitsByFaction[faction]?.[id], `Missing 3D unit model ${id} for ${faction}`);
    }
    const insp = getEntityInspectorData(
      sim as unknown as SimulationLike,
      {
        entityKind: 'unit',
        id: 9001,
        type: id,
        owner: 0,
        hp: def.hp,
        maxHp: def.hp,
        x: 20,
        z: 20,
        vx: 0,
        vz: 0,
        vet: 0,
        kills: 0,
      } as never
    );
    assert.ok(
      insp.role &&
        insp.description &&
        Number.isFinite(insp.maxHp) &&
        !/undefined|NaN/.test(`${insp.role} ${insp.description}`),
      `Invalid inspector data for unit ${id}`
    );
  }

  for (const id of Object.keys(RESEARCH)) {
    for (const faction of FACTION_ORDER) {
      const lore = FACTION_LORE[faction].research[id];
      assert.ok(lore?.name && lore?.short && lore?.desc, `Missing factionLore.research.${id} for ${faction}`);
    }
  }
});

test('styles/hud.css stays an @import-only manifest covering every styles/hud/*.css sheet in cascade order', () => {
  const manifest = readFileSync(join(ROOT, 'styles/hud.css'), 'utf8');
  const stripped = manifest.replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const imported: string[] = [];
  for (const line of lines) {
    const m = /^@import\s+['"]\.\/hud\/([^'"]+\.css)['"];$/.exec(line);
    assert.ok(m, `styles/hud.css must contain only @import './hud/*.css'; rules — found: ${line}`);
    imported.push(m[1]);
  }
  assert.equal(imported[0], 'tokens.css', 'styles/hud.css must import tokens.css first');
  assert.equal(imported[imported.length - 1], 'responsive.css', 'styles/hud.css must import responsive.css last');
  assert.equal(new Set(imported).size, imported.length, 'styles/hud.css must not import duplicate sheets');

  const onDisk = readdirSync(join(ROOT, 'styles/hud'))
    .filter((f) => f.endsWith('.css'))
    .sort();
  assert.deepEqual([...imported].sort(), onDisk, 'styles/hud.css must import every sheet in styles/hud/');
});

test('api/ helper prefix convention, static asset filter, and og-video size budget', () => {
  const PUBLIC_API_ROUTES = new Set(['matchmake.ts', 'replays.ts', 'replay-page.ts', 'replay-og.ts', 'signal.ts']);
  const apiFiles = readdirSync(join(ROOT, 'api')).filter((f) => f.endsWith('.ts'));
  for (const file of apiFiles) {
    if (!PUBLIC_API_ROUTES.has(file)) {
      assert.ok(
        file.startsWith('_'),
        `Non-endpoint helper api/${file} must be _-prefixed so Vercel does not expose it as a serverless route`
      );
    }
  }

  const assetsDir = join(ROOT, 'assets');
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'fonts/barlow-400.woff2'), assetsDir), false);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'fonts/OFL-Barlow.txt'), assetsDir), true);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'portraits/ironbloom.png'), assetsDir), false);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'portraits/ironbloom.webp'), assetsDir), true);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'lobby-bg/lobby-bg.png'), assetsDir), false);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'lobby-bg/lobby-bg-1600.webp'), assetsDir), true);
  assert.equal(shouldCopyStaticAsset(join(assetsDir, 'music/acid-harbor.mp3'), assetsDir), true);

  const ogVideoSize = statSync(join(assetsDir, 'og-video.mp4')).size;
  assert.ok(ogVideoSize < 5 * 1024 * 1024, `assets/og-video.mp4 must stay under 5 MB (got ${ogVideoSize} bytes)`);
});

test('server functions load only the small shared files they use, never the game', () => {
  // A function reads all of these before its first answer. Add a file only if it does not import the game.
  const shared = [
    'src/game/replayText.ts',
    'src/i18n/negotiate.ts',
    'src/i18n/types.ts',
    'src/net/pqcShared.ts',
    'src/ui/domUtils.ts',
  ];
  // `import type` is erased when a function is built. Every other import, also `import { type A }`, loads the file.
  const importRe =
    /^(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\sfrom\s+)?['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]/gm;
  const reached = new Set<string>();
  const extra: string[] = [];
  const visit = (name: string, from: string) => {
    if (reached.has(name)) return;
    reached.add(name);
    if (!name.startsWith('api/') && !shared.includes(name)) {
      extra.push(`${from} -> ${name}`);
      return;
    }
    for (const m of readFileSync(join(ROOT, name), 'utf8').matchAll(importRe)) {
      const file = resolve(ROOT, name, '..', (m[1] ?? m[2]).replace(/\.js$/, '.ts'));
      visit(relative(ROOT, file).split(sep).join('/'), name);
    }
  };
  for (const file of readdirSync(join(ROOT, 'api'))) {
    if (file.endsWith('.ts') && !file.startsWith('_')) visit(`api/${file}`, '');
  }
  assert.deepEqual(extra, [], 'these imports make a function load more than it needs');
  assert.deepEqual([...reached].filter((name) => !name.startsWith('api/')).sort(), shared, 'the list has no leftovers');
});

test('campaign media ship exactly when players can open the campaign, and no other file depends on it', () => {
  const assetsDir = join(ROOT, 'assets');
  const files = readdirSync(assetsDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const inCampaignFolder = (file: string) => relative(assetsDir, file).split(sep).slice(0, -1).includes('campaign');
  // Notes on where the media came from never ship.
  const campaign = files.filter((file) => inCampaignFolder(file) && !file.endsWith('provenance.json'));
  for (const folder of [
    'campaign/broadcasts',
    'campaign/gallery',
    'music/campaign',
    'sfx/campaign',
    'sfx/voices/en/campaign',
  ]) {
    assert.ok(
      campaign.some((file) => file.startsWith(join(assetsDir, folder) + sep)),
      `assets/${folder} has files`
    );
  }
  for (const desktop of [false, true]) {
    const ships = (file: string, enabled: boolean) => shouldCopyStaticAsset(file, assetsDir, null, desktop, enabled);
    assert.deepEqual(
      files.filter((file) => ships(file, true) && !ships(file, false)),
      campaign
    );
    assert.deepEqual(
      files.filter((file) => ships(file, false) && !ships(file, true)),
      []
    );
    // A new language's campaign voices follow the same rule, and so do the folders themselves.
    for (const path of ['sfx/voices/ja/campaign/example.mp3', 'sfx/campaign', 'campaign']) {
      assert.equal(ships(join(assetsDir, path), false), false, path);
      assert.equal(ships(join(assetsDir, path), true), true, path);
    }
  }
  // Vercel rejects uploads over 1 GB, and the broadcast pictures take the web upload past that.
  const ignored = readFileSync(join(ROOT, '.vercelignore'), 'utf8').split('\n');
  assert.equal(ignored.includes('assets/campaign/broadcasts'), !CAMPAIGN_ENABLED);
});

test('web deployment includes the model baker and its mesh simplifier', () => {
  const ignored = readFileSync(join(ROOT, '.vercelignore'), 'utf8').split('\n');
  const config = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
  const baker = 'build-tools/bake-models.ts';
  assert.ok(config.includes(`'${baker}'`));
  for (const source of [baker, 'build-tools/model-lod.ts']) {
    assert.ok(statSync(join(ROOT, source)).isFile());
    assert.equal(
      ignored.some((rule) => rule && (source === rule || source.startsWith(rule + '/'))),
      false,
      source
    );
  }
});

test('Vercel redirects, /r/:id rewrite, Chrome Origin-Trial headers, and commented index.html meta slots', () => {
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as {
    rewrites: Array<{ source: string; destination: string }>;
    redirects: Array<{ has?: Array<{ value: string }>; destination: string; statusCode: number }>;
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };

  assert.ok(
    vercel.rewrites.some((r) => r.source === '/r/:id' && r.destination === '/api/replay-page?id=:id'),
    'vercel.json must rewrite /r/:id to /api/replay-page?id=:id'
  );
  for (const host of ['malfuture.cheney.dev', 'www.malfuture.com']) {
    assert.ok(
      vercel.redirects.some(
        (r) =>
          r.statusCode === 301 &&
          r.destination.startsWith('https://malfuture.com/') &&
          r.has?.some((h) => h.value === host)
      ),
      `vercel.json must 301-redirect ${host} to https://malfuture.com/`
    );
  }

  const rootBlock = vercel.headers.find((h) => h.source === '/(.*)');
  assert.ok(rootBlock, 'vercel.json must have a /(.*) headers block');
  const perms = rootBlock.headers.find((h) => h.key === 'Permissions-Policy');
  assert.equal(perms?.value, 'tools=(self)', 'vercel.json must set Permissions-Policy: tools=(self)');

  const otHeader = rootBlock.headers.find((h) => h.key === 'Origin-Trial');
  assert.ok(otHeader, 'vercel.json must serve Origin-Trial header');
  const payloads = otHeader.value.split(',').map((tok) => decodeOriginTrialPayload(tok));
  for (const p of payloads) {
    assert.equal(p.origin, 'https://malfuture.com:443', `Origin-Trial token ${p.feature} has unexpected origin`);
  }
  const features = new Set(payloads.map((p) => p.feature));
  for (const required of ['WebMCP', 'WebRtcSctpSnap', 'HTMLInCanvas', 'AIPromptAPIParams']) {
    assert.ok(features.has(required), `Origin-Trial header missing ${required}`);
  }

  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.equal(
    /<meta[^>]+http-equiv=["']origin-trial["']/i.test(htmlWithoutComments),
    false,
    'index.html must keep origin-trial <meta> tags commented out so local/dev origins do not log warnings'
  );
});

test('runtime asset loaders route relative ./assets/ URLs through resolveAssetUrl for /r/:id replay pages', () => {
  for (const rel of [
    'src/engine/audio.ts',
    'src/engine/music.ts',
    'src/engine/ambienceAudio.ts',
    'src/engine/corpBillboardAtlas.ts',
    'src/ui/holoPortrait.ts',
  ]) {
    const src = readFileSync(join(ROOT, rel), 'utf8');
    assert.ok(src.includes('resolveAssetUrl'), `${rel} must use resolveAssetUrl from src/engine/assetUrl.ts`);
  }
});

test('net snapshot building row-length contract (28 standard / 32 launchpad), replay checkpoint sensitivity, and command handler parity', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 55 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected starting yard');

  // Verify every packed building row respects exact 28 (normal) or 32 (launchpad) wire length
  const snap = sim.packNetSnapshot();
  const rows = snap.buildings as unknown[][];
  assert.ok(rows.length > 0, 'Expected buildings in snapshot');
  for (const row of rows) {
    const bType = row[2];
    const expectedLen = bType === 'launchpad' ? 32 : 28;
    assert.equal(
      row.length,
      expectedLen,
      `Building snapshot row for ${String(bType)} must have exact length ${expectedLen} (got ${row.length}); bit-pack flags in row[11] rather than colliding with launchpad tail row[28..31]`
    );
  }

  // Verify building power toggle changes replay checkpoint hash and round-trips through save + net snapshot
  const hashBefore = computeSimCheckpointHash(sim as unknown as ReplaySimLike);
  sim.toggleBuildingPower(0, yard.id);
  const hashAfter = computeSimCheckpointHash(sim as unknown as ReplaySimLike);
  assert.notEqual(
    hashAfter,
    hashBefore,
    'computeSimCheckpointHash must detect building poweredOff / power grid changes'
  );

  const restored = new Simulation({ mapId: 'rustbasin', seed: 55 });
  restored.restoreState(sim.serializeState());
  assert.equal(
    restored.buildingById.get(yard.id)?.poweredOff,
    true,
    'poweredOff must survive serializeState/restoreState'
  );

  const guest = new Simulation({ mapId: 'rustbasin', seed: 55 });
  guest.applyNetSnapshot(sim.packNetSnapshot());
  assert.equal(
    guest.buildingById.get(yard.id)?.poweredOff,
    true,
    'poweredOff must survive packNetSnapshot/applyNetSnapshot'
  );

  // Every command registered in SUPPORTED_COMMAND_LIST must have a matching case in netCommands.ts
  const netCommandsSrc = readFileSync(join(ROOT, 'src/game/sim/netCommands.ts'), 'utf8');
  const missingHandlers = SUPPORTED_COMMAND_LIST.filter((cmd) => !netCommandsSrc.includes(`case '${cmd}':`));
  assert.deepEqual(missingHandlers, [], `SUPPORTED_COMMAND_LIST commands missing handlers in netCommands.ts`);
});

test('sounds, pictures and video in assets/ carry no provenance or descriptive metadata', async () => {
  const toolPath = '../tools/strip-asset-metadata.mjs';
  const { stripMetadata } = (await import(toolPath)) as { stripMetadata(bytes: Buffer, name: string): Buffer };

  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const riff = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length & 1)]);
  };
  const webp = (...chunks: Buffer[]) => riff('RIFF', Buffer.concat([Buffer.from('WEBP'), ...chunks]));
  const segment = (marker: number, data: Buffer) =>
    Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), data]);
  // EXIF with one entry, the picture's orientation: 1 is upright, 6 is turned on its side.
  const exif = (orientation: number) =>
    Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const c2pa = Buffer.from('jumdc2pa');

  const frames = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.from('Info'), Buffer.alloc(200, 0x55)]);
  const id3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 1, 2]), Buffer.alloc(130, 0x41)]);
  const id3v1 = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125)]);
  const signature = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
  const pixels = [chunk('IHDR', Buffer.alloc(13)), chunk('iCCP', c2pa), chunk('acTL', Buffer.alloc(8))];
  const soi = Buffer.from([0xff, 0xd8]);
  const icc = segment(0xe2, Buffer.from('ICC_PROFILE'));
  const scan = Buffer.from([0xff, 0xda, 0, 2, 0xff, 0xfe, 0, 4, 1, 2, 0xff, 0xd9]);
  const jpegExif = (orientation: number) => segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(orientation)]));
  const picture = riff('VP8 ', Buffer.alloc(5));
  const profile = riff('ICCP', Buffer.alloc(3));
  const vp8x = (flags: number) => riff('VP8X', Buffer.from([flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]));

  const cases: [name: string, tagged: Buffer, clean: Buffer][] = [
    ['a.mp3', Buffer.concat([id3, id3, frames, id3v1]), frames],
    [
      'a.png',
      Buffer.concat([signature, ...pixels, chunk('caBX', c2pa), chunk('tEXt', c2pa), chunk('eXIf', exif(1))]),
      Buffer.concat([signature, ...pixels]),
    ],
    [
      'a.jpg',
      Buffer.concat([soi, jpegExif(1), icc, segment(0xeb, c2pa), segment(0xfe, c2pa), scan]),
      Buffer.concat([soi, icc, scan]),
    ],
    [
      'a.webp',
      webp(vp8x(0x2c), profile, picture, riff('EXIF', exif(1)), riff('XMP ', c2pa)),
      webp(vp8x(0x20), profile, picture),
    ],
  ];
  const turned: [name: string, bytes: Buffer][] = [
    ['turned.png', Buffer.concat([signature, ...pixels, chunk('eXIf', exif(6))])],
    ['turned.jpg', Buffer.concat([soi, jpegExif(6), scan])],
    ['turned.webp', webp(vp8x(0x08), picture, riff('EXIF', exif(6)))],
  ];
  for (const [name, tagged, clean] of cases) assert.deepEqual(stripMetadata(tagged, name), clean, name);
  for (const [name, bytes] of turned) assert.deepEqual(stripMetadata(bytes, name), bytes, name);

  const dirty = walkFiles(join(ROOT, 'assets')).filter((file) => {
    const bytes = readFileSync(file);
    // The tool does not edit video, fonts or SVG, so for those only look for a C2PA record or, in video, the encoder's name.
    return (
      stripMetadata(bytes, file).length !== bytes.length ||
      bytes.includes(c2pa) ||
      (extname(file) === '.mp4' && /Lavf|Lavc|x264 - core/.test(bytes.toString('latin1')))
    );
  });
  assert.deepEqual(
    dirty.map((file) => relative(ROOT, file)),
    [],
    'Run node tools/strip-asset-metadata.mjs on these files (its header covers video)'
  );
});

test('builds copy only media and font licences from assets/, never production records', () => {
  const assetsDir = join(ROOT, 'assets');
  const files = walkFiles(assetsDir);
  assert.ok(files.some((file) => file.endsWith('provenance.json')));
  for (const desktop of [false, true]) {
    const extra = files.filter(
      (file) =>
        shouldCopyStaticAsset(file, assetsDir, null, desktop, true) &&
        !/\.(?:mp3|mp4|webp|png|jpg|svg)$/.test(file) &&
        !file.includes(`${sep}fonts${sep}OFL-`)
    );
    assert.deepEqual(extra, [], desktop ? 'desktop' : 'web');
  }
});

// The pathfinder remembers routes until invalidateReachabilityCache is called. These are the
// places that change what it reads outside of the map generator and the pathfinder's own methods,
// and where each one announces it. Before you add a line here, make sure that the announcement
// comes before the next route search.
const GRID_WRITES: Record<string, string[]> = {
  // _recomputeDynamicLayers announces at its end
  'src/game/campaign/world/dynamics.ts': [
    'this.map.walkGrid[idx] = base.walk;',
    'this.map.biomes[idx] = base.biome;',
    'this.map.walkGrid[idx] = eff.activeWalkGridValue;',
    'this.map.walkGrid[idx] = eff.activeWalkGridValue;',
    'this.map.biomes[idx] = eff.activeBiomeOverride;',
    'this.map.walkGrid[idx] = 1;',
    'this.map.biomes[idx] = eff.openBiomeOverride;',
  ],
  // placeBuilding calls updateBuildingObstacles once the building stands
  'src/game/sim/placement.ts': ['this.map.walkGrid[idx] = 1;'],
  // createCrater, for maps without their own sculptCrater
  'src/game/sim/propsAndCraters.ts': ['this.map.heights[idx] = (h00 + h10 + h01 + h11) * 0.25;'],
  // restoreState calls updatePropObstacles and updateBuildingObstacles, and announces at its end
  'src/game/sim/serialization.ts': ['this.pathfinder.buildingGrid.fill(0);'],
  // Construction and _rebuildDiplomacyMatrices, which announces at its end
  'src/game/sim/setup.ts': ['this._allyMatrix = new Uint8Array(64);', 'this.pathfinder.allyMatrix = this._allyMatrix;'],
  'src/game/simulation.ts': [
    'this._allyMatrix.fill(0);',
    'this._allyMatrix[idx] = 1;',
    "this._allyMatrix[idx] = diplo.stance === 'ally' ? 1 : 0;",
    'this._allyMatrix[idx] = same ? 1 : 0;',
    'this._allyMatrix[idx] = 0;',
  ],
  // every caller ends in _syncWorldGraphCrossingStates
  'src/game/worldMechanics.ts': [
    'map.walkGrid[t.idx] = walkable ? 1 : 0;',
    'map.walkGrid[t.idx] = blocked ? 0 : (t.prevWalk ?? 1);',
  ],
};

/** Lines that write to a grid the pathfinder reads, directly or through a local name for it. */
function gridWrites(source: string): string[] {
  const grid = '_?(?:walkGrid|biomes|heights|buildingGrid|propGrid|gateTeamGrid|gateOwnerGrid|allyMatrix)';
  const names = new Set<string>();
  const alias = new RegExp(
    `(?:const|let|var|,)\\s+(\\w+)(?:: [^=;,]+)? = [^;,(]*\\.${grid}\\b(?=!?\\s*(?:[;,:|]|\\?\\?|as ))`,
    'g'
  );
  for (const [, name] of source.matchAll(alias)) names.add(name);
  for (const [, fields] of source.matchAll(/(?:const|let|var) \{([^}]*)\} = [\w.?!]*(?:map|pathfinder|terrain)\b/gi)) {
    for (const [, field, name] of fields.matchAll(/(\w+)(?:: (\w+))?/g)) {
      if (new RegExp(`^${grid}$`).test(field)) names.add(name ?? field);
    }
  }
  const target = `(?:(?:\\.|\\?\\.)${grid}${names.size ? `|(?<![.\\w])(?:${[...names].join('|')})` : ''})\\b[!)]*`;
  const write = new RegExp(
    `${target}(?:\\[(?:[^[\\]]|\\[[^[\\]]*\\])*\\]\\s*(?:[-+*/|&^%]?=(?!=)|<<=|>>=|\\?\\?=|\\+\\+|--)|\\??\\.(?:set|fill|copyWithin|sort|reverse)\\()` +
      `|\\.${grid}\\s*=(?!=)|(?:\\+\\+|--)[\\w.!]*${target}\\[`
  );
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !/^(?:\/\/|\*|\/\*)/.test(line) && write.test(line));
}

test('only the known places change the grids that remembered routes depend on', () => {
  for (const sneaky of [
    'sim.map.walkGrid[a[0]] = 0;',
    'map.biomes![i]++;',
    'const { walkGrid: w } = sim.map;\nw[i] = 1;',
    'const g = this.sim.pathfinder.propGrid;\ng.fill(0);',
    'pf.gateTeamGrid = new Int8Array(9);',
    'const n = map.size,\n  b = map.biomes;\nb[n] = 3;',
  ])
    assert.equal(gridWrites(sneaky).length, 1, sneaky);
  assert.deepEqual(
    gridWrites('if (map.walkGrid[i] === 1) x[0] = map.biomes[i];\nconst h = map.heights[i];\nh.x[1] = 2;'),
    []
  );

  const found: Record<string, string[]> = {};
  for (const file of walkFiles(join(ROOT, 'src'))) {
    const name = relative(ROOT, file).split(sep).join('/');
    // The generator owns a map until the match starts. terrainMesh.ts also shapes live craters.
    if (!name.endsWith('.ts') || name === 'src/game/pathfinding.ts') continue;
    if (/^src\/game\/map(?:Gen\.ts|\/)/.test(name) && name !== 'src/game/map/terrainMesh.ts') continue;
    const writes = gridWrites(readFileSync(file, 'utf8'));
    if (writes.length) found[name] = writes;
  }
  assert.deepEqual(found, GRID_WRITES);
});

// Shared mesh vertex arrays use the library layout. These vertex arrays own their own data:
const OWN_VERTEX_ARRAYS: Record<string, number> = {
  // The full upload and the fullscreen quad
  'src/engine/gl.ts': 2,
  'src/engine/render/fxInstances.ts': 1,
  'src/engine/render/introWarmUp.ts': 1,
  'src/engine/render/story/water.ts': 1,
  'src/engine/render/targetBuilds.ts': 1,
  'src/engine/render/terrainRelief.ts': 1,
};

/** Vertex arrays in this source that do not say which model they read. */
function ownVertexArrays(source: string): number {
  const builders = source.split(/\.createVertexArray\(/).slice(1);
  return builders.filter((after) => {
    const code = after.split('\n').slice(0, 14).join('\n');
    return !/\bbindMeshVertices\(/.test(code);
  }).length;
}

test('model vertex arrays use the shared layout and leave GL entry points intact', () => {
  assert.equal(ownVertexArrays('const v = gl.createVertexArray();\ngl.bindBuffer(gl.ARRAY_BUFFER, part.vbo);'), 1);
  assert.equal(ownVertexArrays('const v = gl.createVertexArray();\nbindMeshVertices(gl, part.vbo);'), 0);
  const found: Record<string, number> = {};
  for (const file of walkFiles(join(ROOT, 'src'))) {
    if (!file.endsWith('.ts')) continue;
    const name = relative(ROOT, file).split(sep).join('/');
    const source = readFileSync(file, 'utf8');
    const own = ownVertexArrays(source);
    if (own) found[name] = own;
    assert.doesNotMatch(
      source,
      /gl\.(?:bindVertexArray|drawElements|drawElementsInstanced)\s*=(?!=)/,
      `${name}: never intercept WebGL methods`
    );
  }
  assert.deepEqual(
    found,
    OWN_VERTEX_ARRAYS,
    'A new vertex array: call bindMeshVertices if it reads a model, or list it here if it has its own data'
  );
});

test('public entry points keep their domain modules and size limits', () => {
  const limits = [
    ['src/main.ts', 80, ['./app/gameApp.js', './app/mount.js']],
    ['src/ui/hud.ts', 80, ['./hud/controller.js']],
    ['src/ui/dialogs.ts', 80, ['./dialogs/controller.js']],
    ['src/game/input.ts', 80, ['./input/controller.js']],
    ['src/game/simulation.ts', 1000, ['./sim/setup.js', './sim/outcomes.js', './sim/stateTypes.js']],
    ['src/engine/audio.ts', 3000, ['./audio/synth.js', './audio/vocoder.js']],
  ] as const;
  for (const [entry, limit, modules] of limits) {
    const contents = readFileSync(join(ROOT, entry), 'utf8').trimEnd();
    const lines = contents.split('\n').length;
    assert.ok(lines <= limit, `${entry} has ${lines} lines. Keep domain logic in its modules (limit ${limit}).`);
    for (const module of modules)
      assert.ok(contents.includes(`from '${module}'`), `${entry} must delegate to ${module}`);
    if (limit === 80 && entry !== 'src/main.ts')
      assert.doesNotMatch(contents, /^(?:export )?(?:async )?(?:function|class|const|let)\s/m, entry);
  }
});
