// WiX compresses the .msi as a whole, so one changed script gives new bytes for all media
// around it, and a small update would save nothing. The bundler has no setting for this, but
// it leaves the source of the installer behind. This bundles that source again with the game
// stored as it is, and signs the result. The media is compressed already, so the size hardly
// changes.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MEDIA = '<Media Id="1" Cabinet="app.cab" EmbedCab="yes" />';

export function withoutCompression(source) {
  if (source.split(MEDIA).length !== 2) throw new Error('Unexpected WiX source');
  return source.replace(MEDIA, MEDIA.replace('/>', 'CompressionLevel="none" />'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const releaseDir = resolve(process.argv[2]);
  const template = join(releaseDir, 'uncompressed.wxs');
  writeFileSync(template, withoutCompression(readFileSync(join(releaseDir, 'wix', 'x64', 'main.wxs'), 'utf8')));
  const config = JSON.stringify({ bundle: { windows: { wix: { template } } } });
  const args = ['--bun', 'tauri', 'bundle', '--bundles', 'msi', '--config', 'src-tauri/tauri.release.conf.json'];
  execFileSync('bunx', [...args, '--config', config], { stdio: 'inherit' });
}
