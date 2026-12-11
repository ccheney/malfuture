# Desktop release runbook

> **Verification status:** Verified end-to-end through `v1.0.0` (all four GitHub Actions platform builds, signed `.sig` artifacts, `latest.json`, and release publication). The live client upgrade verification step (`1.0.0` upgrading in-place to the next patch release) is marked draft until the first follow-up release runs.

This runbook covers cutting, signing, publishing, and verifying a full MALFUTURE release (production Vercel web deployment + per-locale Tauri v2 desktop builds) triggered by pushing a `v*` Git tag.

Out of scope: generating a new Minisign keypair from scratch and Windows Authenticode certificates. macOS builds are Apple Developer ID signed, notarized, and stapled in CI (`Developer ID Application: Raw Context LLC (U65DCW9TAK)`), and Vercel production web deployments run automatically in CI (`deploy-vercel`) after all desktop builds pass.

## Risk legend

Every command carries one or more tags:

- `[safe]` Read-only or local-only; safe to run anytime.
- `[operator]` Mutates Git, GitHub Releases, or live update metadata served to installed clients.
- `[manual]` Performed in a browser or inside the installed desktop app.

## How installed clients receive updates

The desktop app runs `UpdateNoticeController` (`src/ui/updateNotice.ts`) backed by `tauri-plugin-updater` and `tauri-plugin-process` (`src-tauri/src/lib.rs`). Desktop installers are built **per locale** (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`) using `MALFUTURE_BUNDLE_LOCALE=<locale>` and `src-tauri/locales/tauri.<locale>.conf.json` so each bundle only ships its own language's voice pack and catalogs. Installed clients check `https://github.com/ccheney/malfuture/releases/latest/download/latest-<locale>.json` (with `latest.json` published as an alias for `latest-en.json` for `v1.0.0` backward compatibility) at four points:

1. Immediately on app launch (`start()` forces a check).
2. Every 5 minutes (`DEFAULT_DESKTOP_UPDATE_POLL_MS = 300_000`) while open on a non-gameplay screen (lobby, debrief, or replay briefing).
3. Whenever the window regains focus or returns to a non-gameplay screen (rate-limited to once every 30 seconds).
4. Never during an active match or replay playback.

When `latest.json` advertises a version newer than the running binary and the Ed25519 signature matches `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`, the app surfaces the `UPDATE vX.Y.Z READY` chip. Clicking `UPDATE` downloads the signed archive, verifies the signature, swaps the bundle, and restarts the app.

## TL;DR happy path

```bash
# 1. [safe] Confirm clean master and green verification
git checkout master && git pull --ff-only
bun run verify:all && cargo test --manifest-path src-tauri/Cargo.toml

# 2. [operator] Bump version to X.Y.Z in package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml
#    (keep all three identical; mismatch breaks tag/updater version matching)

# 3. [operator] Commit version bump, tag vX.Y.Z, and push (triggers .github/workflows/desktop-release.yml)
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(desktop): release v1.0.1"
git tag v1.0.1
git push origin master --tags

# 4. [safe] Wait for all 28 desktop builds, Vercel prod deploy, and auto-published GitHub Release
gh run watch

# 5. [safe] Verify latest.json is reachable and lists all platforms
curl -fsSL https://github.com/ccheney/malfuture/releases/latest/download/latest.json | jq .
```

## Prerequisites

Verify each prerequisite before tagging.

| Tool or secret | Required version / state | Check command (`[safe]`) |
| --- | --- | --- |
| Bun | `1.4.5` (pinned in `.tool-versions`) | `bun --version` |
| Rust and Cargo | `1.77.2` or newer | `rustc --version && cargo --version` |
| GitHub CLI (`gh`) | Authenticated to `ccheney/malfuture` with `repo` scope | `gh auth status` |
| Updater signing secret | `TAURI_SIGNING_PRIVATE_KEY` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Apple Developer ID signing secrets | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Apple notarization secrets | `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_BASE64` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Vercel deployment secrets | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Updater public key | Non-empty `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` | `jq -r '.plugins.updater.pubkey' src-tauri/tauri.conf.json` |

If `gh` or `vp` reports `No version is set for command` under `asdf`, prefix the command with `ASDF_NODEJS_VERSION=24.22.1` or `ASDF_GITHUB_CLI_VERSION=2.105.0`.

## Procedure

### 1. Start from an up-to-date, green `master`

`[safe]` Pull latest `master` and run the full TypeScript and Rust verification gates before bumping versions.

```bash
git checkout master
git pull --ff-only
bun run verify:all
cargo test --manifest-path src-tauri/Cargo.toml
```

Do not skip `bun run verify:all`: `tests/repoInvariants.test.ts` enforces zero runtime dependencies, shader compilation, and strict TypeScript parity across the web and desktop builds.

### 2. Bump the semantic version in all three manifests

`[operator]` Pick the next SemVer version (`X.Y.Z`, for example `1.0.1`) that is strictly greater than the previous GitHub Release. Update `"version"` in all three files to the exact same value:

1. `package.json` (`"version": "1.0.1"`)
2. `src-tauri/tauri.conf.json` (`"version": "1.0.1"`)
3. `src-tauri/Cargo.toml` (`version = "1.0.1"`)

Then refresh `src-tauri/Cargo.lock` so Cargo does not reject a lockfile mismatch in CI:

```bash
# [safe] Refresh Cargo.lock and confirm the Rust crate still passes tests
cargo test --manifest-path src-tauri/Cargo.toml
```

Ordering note: bump all three files before tagging. Tagging before updating `src-tauri/tauri.conf.json` produces an archive whose embedded version is lower than the tag, causing installed clients to loop on the same update.

Rollback: `git checkout -- package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock`.

### 3. Commit the version bump, create the tag, and push

`[operator]` Commit the bump on `master`, create an annotated or lightweight tag `vX.Y.Z`, and push both the commit and the tag. Pushing a `v*` tag triggers `.github/workflows/desktop-release.yml`.

```bash
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(desktop): release v1.0.1"
git tag v1.0.1
git push origin master --tags
```

Rollback (before publishing the draft release): delete the remote and local tag, then cancel the workflow run.

```bash
# [operator] Cancel release before publishing
git push origin :refs/tags/v1.0.1
git tag -d v1.0.1
gh release delete v1.0.1 --yes
```

### 4. Wait for all four platform builds to complete (draft phase)

`[safe]` Monitor `.github/workflows/desktop-release.yml` until all four jobs succeed (`macos-latest` arm64, `macos-latest` x64, `ubuntu-22.04`, `windows-latest`).

```bash
gh run list --workflow=desktop-release.yml --limit 5
gh run watch
```

The workflow creates a temporary draft release, uploads every locale installer, `SHA256SUMS.txt`, and `latest-<locale>.json` / `latest.json`, atomically publishes the release (`--draft=false --latest`), rotates out all older GitHub Releases so only the latest release remains (preserving Git tags), and deletes the temporary GitHub Actions build artifacts (`retention-days: 1` fallback).

Inspect the draft assets before publishing:

```bash
# [safe] Confirm installers, .sig files, and latest.json are attached
gh release view v1.0.1 --json isDraft,assets --jq '{isDraft, assets: [.assets[].name]}'
```

Expected assets include `latest-<locale>.json` (plus `latest.json` alias for `en`), `SHA256SUMS.txt`, Apple-signed & notarized macOS `.dmg` and `.app.tar.gz` + `.sig` (arm64 and x64), Windows `.exe` / `.msi` + `.sig`, and Linux `.AppImage` / `.deb` / `.rpm` + `.sig`. Each macOS job validates `codesign --verify --deep --strict`, `xcrun stapler validate`, and `spctl --assess` on both the `.app` and `.dmg` before staging artifacts, and `deploy-vercel` deploys production web to Vercel once all desktop jobs succeed.

If `gh run list` shows no run after pushing a tag alongside a brand-new workflow file, trigger the workflow manually on the tag:

```bash
# [operator] Manual dispatch fallback if GitHub had not indexed a new workflow file yet
gh workflow run desktop-release.yml --ref v1.0.1 -R ccheney/malfuture
```

### 5. Publish the release to roll out the update

`[operator]` Publish the draft release (CLI recommended; GitHub UI equivalent is Releases -> Draft -> **Publish release**).

```bash
gh release edit v1.0.1 --draft=false --latest
```

Publishing immediately updates `https://github.com/ccheney/malfuture/releases/latest/download/latest.json` for every installed client.

Rollback (after publishing): you cannot un-download a binary already installed on a user's machine. To stop further upgrades immediately, mark the broken release back to draft or delete it so `/releases/latest/download/latest.json` reverts to the previous published release, then cut a higher-version fix release (`v1.0.2`) so already-upgraded users move forward cleanly.

```bash
# [operator] Halt rollout of a bad release
gh release edit v1.0.1 --draft=true
```

## Verify it worked

1. `[safe]` Fetch the live updater manifest and confirm the version, signature strings, and platform URLs:

```bash
curl -fsSL https://github.com/ccheney/malfuture/releases/latest/download/latest.json | jq '{version, pub_date, platforms: (.platforms | keys)}'
```

Expected end state: `version` equals `1.0.1` and `platforms` contains `darwin-aarch64`, `darwin-x86_64`, `linux-x86_64`, and `windows-x86_64`.

2. `[manual]` **(Draft until first follow-up patch release)** Open an older installed build of MALFUTURE Desktop (`1.0.0`).
   - Within a few seconds of opening the lobby, the `UPDATE v1.0.1 READY` chip appears at the top edge.
   - Clicking `UPDATE` transitions the button through `UPDATING ...%` and `INSTALLING...`, then relaunches the app.
   - After relaunch, the update chip does not reappear.

## Troubleshooting

### Installed app never shows the update chip

**Symptom**: Opening an older MALFUTURE Desktop build shows no `UPDATE vX.Y.Z READY` chip after 10 seconds in the lobby.
**Cause**: The GitHub Release is still a draft, `latest.json` is missing the user's platform key, `plugins.updater.pubkey` does not match the signing key, or the installed binary already has a version greater than or equal to `latest.json`.
**Fix**: Check what GitHub serves for `latest.json`:

```bash
curl -fsSL https://github.com/ccheney/malfuture/releases/latest/download/latest.json | jq .
```

If `curl` returns HTTP 404, publish the draft release (`gh release edit vX.Y.Z --draft=false`). If `version` matches the installed app, confirm `src-tauri/tauri.conf.json` was bumped before tagging.

### Clicking UPDATE shows RETRY

**Symptom**: Clicking `UPDATE` briefly shows `UPDATING...`, then switches to `RETRY`.
**Cause**: Signature verification failed (mismatched `TAURI_SIGNING_PRIVATE_KEY` vs `plugins.updater.pubkey`), network dropped mid-download, or macOS/Windows blocked replacing an app bundle in a read-only location (for example running directly from a mounted `.dmg` volume instead of `/Applications`).
**Fix**: Ensure the app was copied to `/Applications` (macOS) before launching, then re-verify that `TAURI_SIGNING_PRIVATE_KEY` in GitHub Secrets matches `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

### CI fails with missing signing key or updater artifact error

**Symptom**: `tauri-action` fails with `A public key has been found, but no private key` or `TAURI_SIGNING_PRIVATE_KEY` errors.
**Cause**: `TAURI_SIGNING_PRIVATE_KEY` is missing or empty in GitHub Actions secrets for `ccheney/malfuture`.
**Fix**: Re-upload the private key from your local keystore without echoing it:

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY -R ccheney/malfuture < ~/.tauri/malfuture.key
```
