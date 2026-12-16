import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'vite-plus/test';
import pictureCuts from '../src/game/campaign/broadcasts/pictureCuts.json';
import sceneCuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import legacyStills from '../src/game/campaign/broadcasts/legacyStills.json';
import { storyArt } from '../src/ui/campaignPictures.js';

const root = resolve(import.meta.dirname, '..');
type Picture = {
  file: string;
  sha256: string;
  sourceSha256: string;
  dimensions: number[];
  firstCue: number;
  endCueExclusive: number;
  scene: string;
  job: string;
  references: string[];
};
const read = (name: string) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const ledger: Picture[] = read('docs/campaign/visual-provenance.json').images;
const legacy = new Set<string>(legacyStills);

test('every cinematic cut resolves to the checked-in art it was reviewed against', () => {
  const files = new Map(ledger.map((r) => [r.file, r]));
  const dir = join(root, 'assets/campaign/broadcasts');
  assert.equal(files.size, ledger.length);
  assert.deepEqual(
    [...files.keys()].sort(),
    readdirSync(dir)
      .filter((n) => /\.(jpg|webp)$/.test(n))
      .sort()
  );
  const used = new Set<string>();
  const sources = new Set<string>();
  const jobs = new Set<string>();
  const outputs = new Set<string>();
  for (const [name, r] of files) {
    const data = readFileSync(join(dir, name));
    const hash = createHash('sha256').update(data).digest('hex');
    assert.equal(hash, r.sha256, name);
    assert(!outputs.has(hash), name);
    outputs.add(hash);
    if (name.endsWith('.jpg')) continue;
    assert(!sources.has(r.sourceSha256), name);
    sources.add(r.sourceSha256);
    assert(!jobs.has(r.job), name);
    jobs.add(r.job);
    assert.equal(data.toString('ascii', 8, 16), 'WEBPVP8 ', name);
    const dimensions = [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    assert.deepEqual(dimensions, r.dimensions, name);
    assert.deepEqual(dimensions, [2944, 1648], name);
    // These original establishing shots are themselves the design references.
    if (!['p-sella.webp', 'p-west.webp', 'p-signal.webp', 'p-cranes.webp', 'p-ship.webp'].includes(name))
      assert(r.references.length, name);
  }
  for (const [scene, plan] of Object.entries(pictureCuts)) {
    const track = sceneCuts[scene as keyof typeof sceneCuts];
    assert.equal(plan[0][0], 0, scene);
    for (const [i, pair] of plan.entries()) {
      const cue = Number(pair[0]);
      const art = String(pair[1]);
      const after = Number(plan[i + 1]?.[0] ?? track.lines.length);
      assert(cue >= 0 && cue < after && after <= track.lines.length, scene);
      const name = storyArt(art).split('/').at(-1)!;
      const row = files.get(name);
      assert(row, name);
      if (legacy.has(art)) continue;
      assert(!used.has(art), 'Repeated shot ' + art);
      used.add(art);
      assert.equal(row.scene, scene, name);
      assert.equal(row.firstCue, cue, name);
      assert.equal(row.endCueExclusive, after, name);
      for (const timing of Object.values(track.recordings)) {
        const duration = (timing.starts[after] ?? timing.durationMs) - timing.starts[cue];
        assert(duration > 0 && duration <= 12000, scene + ' ' + name + ' holds for ' + duration + ' ms');
      }
    }
  }
  assert.equal(used.size + legacy.size, files.size);
});
