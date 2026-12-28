// Bundles the .msi again from the source that the bundler leaves behind, with three changes
// that the bundler has no setting for, and signs the result:
//
// - The game is stored as it is. WiX compresses the .msi as a whole, so one changed script gives
//   new bytes for all media around it, and a small update would save nothing. The media is
//   compressed already, so the size hardly changes.
// - Windows Installer leaves other programs alone. By default it ends each one that has a file
//   of the game open, such as a virus scanner or a screen recorder.
// - It waits up to a minute until such a program has closed the file, and it never restarts the
//   computer. By default Windows Installer restarts it when it cannot replace the file, and an
//   update runs without questions, so the player would get no warning.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MEDIA = '<Media Id="1" Cabinet="app.cab" EmbedCab="yes" />';

// A file can be replaced once it can be renamed and written to. `ping` waits for a second.
const WAIT_FOR_GAME =
  '&quot;[System64Folder]cmd.exe&quot; /d /c for /l %i in (1,1,60) do if exist malfuture.exe ' +
  '(ren malfuture.exe malfuture.exe &amp;&amp; break &gt;&gt;malfuture.exe &amp;&amp; exit || ping -n 2 127.0.0.1) else exit';

const CHANGES = [
  '<Property Id="MSIRESTARTMANAGERCONTROL" Value="Disable" />',
  '<Property Id="REBOOT" Value="ReallySuppress" />',
  `<CustomAction Id="WaitForGame" Directory="INSTALLDIR" ExeCommand="${WAIT_FOR_GAME}" Execute="deferred" Impersonate="no" Return="ignore" />`,
  '<InstallExecuteSequence><Custom Action="WaitForGame" Before="RemoveFiles">Installed</Custom></InstallExecuteSequence>',
].join('');

export function releaseSource(source) {
  if (source.split(MEDIA).length !== 2) throw new Error('Unexpected WiX source');
  return source.replace(MEDIA, () => MEDIA.replace('/>', 'CompressionLevel="none" />') + CHANGES);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const releaseDir = resolve(process.argv[2]);
  const template = join(releaseDir, 'release.wxs');
  writeFileSync(template, releaseSource(readFileSync(join(releaseDir, 'wix', 'x64', 'main.wxs'), 'utf8')));
  const config = JSON.stringify({ bundle: { windows: { wix: { template } } } });
  const args = ['--bun', 'tauri', 'bundle', '--bundles', 'msi', '--config', 'src-tauri/tauri.release.conf.json'];
  execFileSync('bunx', [...args, '--config', config], { stdio: 'inherit' });
}
