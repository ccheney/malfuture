#!/usr/bin/env bun
/**
 * CI helper for `.github/workflows/desktop-release.yml`:
 *
 * Subcommands:
 *   stage <locale> <platformKey> <bundleRoot> <outDir>
 *     Copies and renames built Tauri installers + updater archives + `.sig` files into
 *     canonical, versionless locale-scoped filenames (e.g. `MALFUTURE-ja-macos-arm64.dmg`)
 *     and writes a `<locale>--<platformKey>.meta.json` descriptor for manifest assembly.
 *
 *   manifests <stagedRoot> <version> <repoSlug> <outDir>
 *     Combines all staged platform descriptors into per-locale signed updater manifests
 *     `latest-<locale>.json` (plus `latest.json` as an alias for `latest-en.json` so
 *     existing v1.0.0 English desktop installs seamlessly upgrade).
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signedBundle, verifyBundleSignature } from './release/signed-bundle.mjs';

const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja', 'uk'];

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function findOne(files, predicate) {
  return files.find(predicate) ?? null;
}

function copyIfFound(src, dstDir, dstName) {
  if (!src) return null;
  const dst = join(dstDir, dstName);
  copyFileSync(src, dst);
  return dstName;
}

async function stageCommand(args) {
  const [locale, platformKey, bundleRoot, outDir] = args;
  if (!SUPPORTED_LOCALES.includes(locale)) {
    throw new Error(`Unsupported locale: ${locale}`);
  }
  mkdirSync(outDir, { recursive: true });
  const files = walkFiles(resolve(bundleRoot));

  let updaterPlatform = '';
  let updaterAsset = null;
  let updaterSigFile = null;
  const installers = [];
  const publicKey = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')).plugins.updater.pubkey;
  async function verified(suffix) {
    const file = signedBundle(files, suffix);
    await verifyBundleSignature(file, readFileSync(file + '.sig', 'utf8').trim(), publicKey);
    return file;
  }

  if (platformKey === 'macos-arm64' || platformKey === 'macos-x64') {
    updaterPlatform = platformKey === 'macos-arm64' ? 'darwin-aarch64' : 'darwin-x86_64';
    const dmg = findOne(files, (f) => f.endsWith('.dmg'));
    const tar = await verified('.app.tar.gz');
    const sig = tar + '.sig';
    const dmgOut = copyIfFound(dmg, outDir, `MALFUTURE-${locale}-${platformKey}.dmg`);
    if (dmgOut) installers.push(dmgOut);
    updaterAsset = copyIfFound(tar, outDir, `MALFUTURE-${locale}-${platformKey}.app.tar.gz`);
    updaterSigFile = copyIfFound(sig, outDir, `MALFUTURE-${locale}-${platformKey}.app.tar.gz.sig`);
  } else if (platformKey === 'windows-x64') {
    updaterPlatform = 'windows-x86_64';
    const exe = await verified('-setup.exe');
    const exeSig = exe + '.sig';
    const msi = await verified('.msi');
    const msiSig = msi + '.sig';
    const exeOut = copyIfFound(exe, outDir, `MALFUTURE-${locale}-windows-x64-setup.exe`);
    const exeSigOut = copyIfFound(exeSig, outDir, `MALFUTURE-${locale}-windows-x64-setup.exe.sig`);
    const msiOut = copyIfFound(msi, outDir, `MALFUTURE-${locale}-windows-x64.msi`);
    const msiSigOut = copyIfFound(msiSig, outDir, `MALFUTURE-${locale}-windows-x64.msi.sig`);
    if (exeOut) installers.push(exeOut);
    if (msiOut) installers.push(msiOut);
    updaterAsset = exeOut ?? msiOut;
    updaterSigFile = exeOut ? exeSigOut : msiSigOut;
  } else if (platformKey === 'linux-x64') {
    updaterPlatform = 'linux-x86_64';
    const appImage = await verified('.AppImage');
    const appImageSig = appImage + '.sig';
    const deb = findOne(files, (f) => f.endsWith('.deb'));
    const rpm = findOne(files, (f) => f.endsWith('.rpm'));
    const appImageOut = copyIfFound(appImage, outDir, `MALFUTURE-${locale}-linux-x64.AppImage`);
    const appImageSigOut = copyIfFound(appImageSig, outDir, `MALFUTURE-${locale}-linux-x64.AppImage.sig`);
    const debOut = copyIfFound(deb, outDir, `MALFUTURE-${locale}-linux-x64.deb`);
    const rpmOut = copyIfFound(rpm, outDir, `MALFUTURE-${locale}-linux-x64.rpm`);
    if (appImageOut) installers.push(appImageOut);
    if (debOut) installers.push(debOut);
    if (rpmOut) installers.push(rpmOut);
    updaterAsset = appImageOut;
    updaterSigFile = appImageSigOut;
  } else {
    throw new Error(`Unknown platformKey: ${platformKey}`);
  }

  const signature = readFileSync(join(outDir, updaterSigFile), 'utf8').trim();
  const meta = {
    locale,
    platformKey,
    updaterPlatform,
    updaterAsset,
    signature,
    installers,
  };
  writeFileSync(join(outDir, `${locale}--${platformKey}.meta.json`), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`Staged ${locale}/${platformKey}: ${installers.join(', ')}`);
}

function manifestsCommand(args) {
  const [stagedRoot, version, repoSlug, outDir] = args;
  mkdirSync(outDir, { recursive: true });
  const files = walkFiles(resolve(stagedRoot));
  const byLocale = new Map();
  for (const loc of SUPPORTED_LOCALES) byLocale.set(loc, {});

  const tag = version.startsWith('v') ? version : `v${version}`;
  const cleanVersion = version.replace(/^v/, '');
  const baseDownload = `https://github.com/${repoSlug}/releases/download/${tag}`;

  for (const file of files) {
    if (!file.endsWith('.meta.json')) continue;
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    if (!meta.updaterPlatform || !meta.updaterAsset || !meta.signature) continue;
    const platforms = byLocale.get(meta.locale);
    if (!platforms) continue;
    platforms[meta.updaterPlatform] = {
      signature: meta.signature,
      url: `${baseDownload}/${meta.updaterAsset}`,
    };
  }

  const pubDate = new Date().toISOString();
  for (const [locale, platforms] of byLocale.entries()) {
    if (Object.keys(platforms).length === 0) continue;
    const manifest = {
      version: cleanVersion,
      notes: `MALFUTURE ${tag} (${locale})`,
      pub_date: pubDate,
      platforms,
    };
    const json = JSON.stringify(manifest, null, 2) + '\n';
    writeFileSync(join(outDir, `latest-${locale}.json`), json, 'utf8');
    if (locale === 'en') {
      writeFileSync(join(outDir, 'latest.json'), json, 'utf8');
    }
    console.log(`Wrote latest-${locale}.json (${Object.keys(platforms).length} platforms)`);
  }
}

const [subcommand, ...rest] = process.argv.slice(2);
if (subcommand === 'stage') {
  await stageCommand(rest);
} else if (subcommand === 'manifests') {
  manifestsCommand(rest);
} else {
  console.error('Usage: bun tools/package-tauri-locale-assets.mjs <stage|manifests> ...');
  process.exit(1);
}
