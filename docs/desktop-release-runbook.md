# Desktop release runbook

Pushing a `v*` tag starts [Release (Web + Desktop)](../.github/workflows/desktop-release.yml). The workflow prepares a draft, builds one multilingual app for each of four platform targets, and promotes the draft only after verifying every asset. Production Vercel deployment and release publication run in parallel after packaging succeeds.

## Build and transfer plan

| Work | Where it runs | Parallelism |
| --- | --- | --- |
| Mac compilation | Dedicated Mac Studio runner, label `malfuture-release-studio` | One job, separate Apple Silicon and Intel workspaces and persistent Cargo targets |
| Windows x64 | GitHub-hosted Windows | One job |
| Linux x64 | GitHub-hosted Ubuntu 22.04 | One job |
| Mac packaging and signing | GitHub-hosted macOS | Two jobs, one per architecture |
| Draft checks, publication and web deployment | GitHub-hosted Ubuntu | Two jobs |

Windows and Linux start alongside the Studio. Only the Studio compiles Mac executables. It runs Tauri with `--no-bundle` and sends a single lossless Zstandard archive. A 1 GiB window lets adjacent executables share identical embedded media. The two Mac jobs extract only their files, check the SHA-256 hashes and architectures, then run `tauri bundle`. Apple Developer ID signing, app and DMG notarization, stapling, Gatekeeper checks and updater signing stay on hosted runners. The release workflow passes no signing keys to the Studio.

Each packaging job uploads directly to the same draft and passes only checksums and updater metadata to the publisher. The publisher checks the complete set of 16 packages and signatures against GitHub's [release asset digests](https://docs.github.com/en/rest/releases/assets), validates seven update entries, creates nine manifests and `SHA256SUMS.txt`, and checks all 26 assets, plus the small updates that exist, before publishing. The publisher never needs to download or re-upload the installers. A successful publication retains the existing latest-release-only rotation policy. Old Git tags remain. Temporary Actions artifacts are deleted after success or expire after one day.

The schedule and release checks live in [desktop.mjs](../tools/release/desktop.mjs). Use `bun run verify:release` to test the worker allocation, job guard, manifests, checksums and failure cases locally. Run `actionlint` from the repository root with ShellCheck installed to validate both workflows.

### Historical release times before multilingual packaging

| Elapsed time | [v1.2.1](https://github.com/ccheney/malfuture/actions/runs/48873839025) | [v1.3.0 replacement](https://github.com/ccheney/malfuture/actions/runs/48896427813) |
| --- | ---: | ---: |
| Windows, longest worker | 73m 06s | 17m 14s |
| Linux, longest worker | 44m 13s | 17m 20s |
| Mac, first compiler start to last packaging job finish | 58m 33s | 23m 30s |
| GitHub publication job | 16m 03s | 30s |
| Production web job | 1m 17s | 1m 12s |
| **Whole workflow** | **89m 15s** | **25m 00s** |

The rows overlap. The replacement saved 64m 15s of elapsed time. Summing individual job durations gives 244 runner minutes before and 251 after, including eight minutes on the Studio. This is wall time across jobs, without billing multipliers. The replacement used a warm Studio cache. Windows and Linux populated caches on master. Apple queues, GitHub runner availability, network speed and cache state can all change the next result.

For v1.3.0 the Studio compiled and archived 16 executables in 4m 36s, then uploaded 725 MB in 2m 55s. The unpacked executables totaled 7.17 GB. The [published release](https://github.com/ccheney/malfuture/releases/tag/v1.3.0) contains 32.17 GB across 122 files. The replacement used the original v1.3.0 commit. Including the [canceled run](https://github.com/ccheney/malfuture/actions/runs/48891415179), the one-time rollout took 59m 18s from the initial tag push through web deployment.

### Studio operations

The dedicated macOS user LaunchAgent runs from `~/actions-runner-malfuture` with its own work directory and only the custom label. It is separate from eudoxus3. Check `./svc.sh status` in that directory and the repository's Actions runners page if compilation queues. The account must be logged in. Keep at least 15 GiB free before starting a warm build, with additional space for cold Cargo targets.

The Studio needs Xcode at `/Applications/Xcode.app`, Homebrew Node and Zstandard, the Bun version in `.tool-versions` installed under `~/.asdf/installs/bun/`, and a dedicated Rust installation. The runner uses `~/Library/Caches/malfuture-release/{cargo,rustup,target-arm64,target-x64}`. To repair a missing Rust target or refresh the stable toolchain between releases, use the Studio account:

```bash
root="$HOME/Library/Caches/malfuture-release"
export CARGO_HOME="$root/cargo" RUSTUP_HOME="$root/rustup"
"$CARGO_HOME/bin/rustup" toolchain install stable --profile minimal --target x86_64-apple-darwin
"$CARGO_HOME/bin/rustup" default stable
"$CARGO_HOME/bin/rustup" target list --installed
```

The public repository's runner has a [job-start hook](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts) outside the checkout. It admits only the Studio job of this repository's release workflow on version tag pushes and manual master dispatches. Install the reviewed [guard](../tools/release/studio-guard.sh) as `~/actions-runner-malfuture/guard.sh` with mode 700. Set `ACTIONS_RUNNER_HOOK_JOB_STARTED` in the runner's `.env` to its absolute path and restart the service after changing that setting. Updating the repository copy does not modify the installed hook. Keep pull-request jobs on hosted runners. The hook filters jobs but provides no OS-level isolation. Review [GitHub's self-hosted runner guidance](https://docs.github.com/en/actions/reference/security/secure-use) before changing this trust boundary.

## Risk legend

Every command carries one or more tags:

- `[safe]` Read-only or local-only; safe to run anytime.
- `[operator]` Mutates Git, GitHub Releases, or live update metadata served to installed clients.
- `[manual]` Performed in a browser or inside the installed desktop app.

## How installed clients receive updates

The desktop app runs `UpdateNoticeController` (`src/ui/updateNotice.ts`) backed by `tauri-plugin-updater` and `tauri-plugin-process` (`src-tauri/src/lib.rs`). Since v1.7.2, each installer includes all eight catalogs and voice packs. The game detects the operating system language on startup. CI sets `MALFUTURE_DESKTOP=1` to omit website previews and pre-rendered pages. Leave `MALFUTURE_BUNDLE_LOCALE` unset for these releases.

The shared updater endpoint is `https://github.com/ccheney/malfuture/releases/latest/download/latest.json`. Keep publishing identical `latest-<locale>.json` aliases so earlier installs receive the same signed updates. The desktop app checks for updates at the following times.

1. Immediately on app launch (`start()` forces a check).
2. Every 5 minutes (`DEFAULT_DESKTOP_UPDATE_POLL_MS = 300_000`) while open on a non-gameplay screen (lobby, debrief, or replay briefing).
3. Whenever the window regains focus or returns to a non-gameplay screen (rate-limited to once every 30 seconds).
4. Never during an active match or replay playback.

When `latest.json` advertises a version newer than the running binary and the Ed25519 signature matches `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`, the app surfaces the `UPDATE vX.Y.Z READY` chip. Clicking `UPDATE` downloads the signed package (first [a small update](#small-updates)), verifies the signature, installs it, and restarts the app.

### One update for each kind of installation

A game can only be replaced by the kind of package that it was installed from. The bundler writes that kind into the program, and the updater asks `latest.json` for it first:

| Installed from | Entry in `latest.json` | How it is installed |
| --- | --- | --- |
| macOS `.dmg` | `darwin-aarch64`, `darwin-x86_64` | The updater swaps the app bundle. |
| Windows `-setup.exe` | `windows-x86_64` | The setup runs without questions. |
| Windows `.msi` | `windows-x86_64-msi` | `msiexec` replaces the old version. Windows asks for an administrator once. |
| Linux `.AppImage` | `linux-x86_64` | The updater replaces the file. |
| Linux `.deb` | `linux-x86_64-deb` | `dpkg -i` as administrator. The system asks for the password. |
| Linux `.rpm` | `linux-x86_64-rpm` | `rpm -U --nosignature` as administrator. The system asks for the password. |

A kind without its own entry gets the entry of its platform, which is the wrong package. Up to v1.10.0 this kept `.deb` and `.rpm` installations from updating, and made `.msi` installations ask to remove the old version. The entries also serve those older versions, with one exception: an `.rpm` installation of v1.10.0 or older on Fedora 43 or newer has to be updated by hand once.

The exception exists because RPM 6 installs only packages with an OpenPGP signature that it knows. Ours are signed with the updater key instead. The updater checks that signature and then calls plain `rpm -U`, which refuses the package. The game therefore installs `.rpm` updates itself, after the same check ([rpm.rs](../src-tauri/src/rpm.rs)).

A Windows installer must not end other programs. Tauri's setup and Windows Installer both ask Windows which programs have `malfuture.exe` open and end all of them. That hits virus scanners, screen recorders and Explorer, which look at the file while the game starts or quits, and an update stops when the installer may not end one of them. [close-game.nsh](../src-tauri/nsis/close-game.nsh) replaces that step in the setup: it ends only the game and waits until the file is free. [msi.mjs](../tools/release/msi.mjs) turns it off in the `.msi` and adds the same wait. It also forbids Windows Installer to restart the computer, which it otherwise does without asking when it cannot replace the file during an update. Windows removes the old version by the rules in the old package, so replacing an `.msi` of v1.10.0 or older still ends those programs once. On a GitHub runner the old behavior ended `provjobd`, the program that connects the machine to GitHub, and the job went silent.

On Windows the updater leaves each installer in the temp folder of the player. The game removes the ones for its own version and older a few seconds after it starts ([leftovers.rs](../src-tauri/src/leftovers.rs)).

### Small updates

Nearly all of a package is media that the previous release already had. Each packaging job therefore also makes a small update for each of its packages with [small-update.mjs](../tools/release/small-update.mjs), about 10 MB instead of 500 to 600 MB. It downloads one package of the latest public release, finds the media that both releases contain, and stores the rest: code, scripts, new media and signatures. The files are called `MALFUTURE-<platform>.small-update` for the first package of a platform, and `MALFUTURE-<platform>.msi.small-update`, `.deb.small-update` and `.rpm.small-update` for the others.

The app ([small_update.rs](../src-tauri/src/small_update.rs)) looks for that file beside the package named in `latest.json`. It finds the unchanged media in its own files by content, so an app that is several releases behind can use the same file while it has all of that media. It hands the rebuilt package to `tauri-plugin-updater`, which checks the signature with the public key in the app before it replaces anything.

The app can only rebuild data that is stored as it is, because compressed output differs between libraries. Each system gets there in its own way:

| System | Old data comes from | The app rebuilds | Signature |
| --- | --- | --- | --- |
| macOS | the files in the app bundle | the `.app.tar.gz` as gzip without compression | The job signs that form with the updater key and the version. |
| Windows | the installed `malfuture.exe` | the published `-setup.exe` or `.msi` | the published `.sig` |
| Linux, AppImage | the AppImage | the published `.AppImage` | the published `.sig` |
| Linux, installed | the installed `malfuture` | the published `.deb` or `.rpm` | the published `.sig` |

For this the game program is stored uncompressed in every Windows and Linux package. The setup, `.deb` and `.rpm` have a setting for it in [tauri.release.conf.json](../src-tauri/tauri.release.conf.json). The other two have none, so [appimage.mjs](../tools/release/appimage.mjs) packs the AppImage again, and [msi.mjs](../tools/release/msi.mjs) bundles the `.msi` again from the source that the bundler leaves behind. The packages are 2 to 4% larger for it, as the media inside is compressed already.

The small update is optional on both sides:

- The packaging step may fail. The release is then published without the file. It makes no file either when the file would be larger than 64 MB.
- The publisher removes a small update from the draft when it is damaged or left over from an earlier attempt.
- Refusing the administrator prompt ends the update. The game does not download the full package just to ask again.
- The app downloads the full package when the file is missing, damaged or cut off, when its own files lack some of the media, when the disk is full, or when the signature does not match. It writes the reason to standard error.

`latest.json` does not mention the small update, so older apps are not affected. Macs use small updates since v1.9.10, the Windows setup and the AppImage since v1.10.0, and the `.msi`, `.deb` and `.rpm` since v1.10.1.

## TL;DR happy path

```bash
# 1. [safe] Confirm clean master and green verification
git checkout master && git pull --ff-only
bun run verify:all && cargo test --manifest-path src-tauri/Cargo.toml

# 2. [operator] Bump version to X.Y.Z in package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml
#    (keep all three identical; mismatch breaks tag/updater version matching)

# 3. [operator] Commit version bump, tag vX.Y.Z, and push (triggers .github/workflows/desktop-release.yml)
git add index.html package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
tag="v$(node -p "require('./package.json').version")"
git commit -m "chore(desktop): release $tag"
git tag "$tag"
git push origin master "$tag"

# 4. [safe] Wait for all four desktop targets, Vercel prod deploy, and auto-published GitHub Release
gh run watch

# 5. [safe] Verify latest.json is reachable and lists all platforms
curl -fsSL https://github.com/ccheney/malfuture/releases/latest/download/latest.json | jq .
```

## Prerequisites

Verify each prerequisite before tagging.

| Tool or secret | Required version / state | Check command (`[safe]`) |
| --- | --- | --- |
| Bun | `1.4.5` (pinned in `.tool-versions`) | `bun --version` |
| Rust and Cargo | `1.85` or newer | `rustc --version && cargo --version` |
| GitHub CLI (`gh`) | Authenticated to `ccheney/malfuture` with `repo` scope | `gh auth status` |
| Updater signing secret | `TAURI_SIGNING_PRIVATE_KEY` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Apple Developer ID signing secrets | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Apple notarization secrets | `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_BASE64` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Vercel deployment secrets | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` set in repo Actions secrets | `gh secret list -R ccheney/malfuture` |
| Updater public key | Non-empty `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` | `jq -e '(.plugins.updater.pubkey // "") != ""' src-tauri/tauri.conf.json` |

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

The verification gate includes the release tests, repository invariants, shader validation and strict TypeScript checks.

### 2. Bump the semantic version in all three manifests and the boot screen

`[operator]` Pick the next SemVer version (`X.Y.Z`, for example `1.0.1`) that is strictly greater than the previous GitHub Release. Update `"version"` in all three files to the exact same value:

1. `package.json` (`"version": "1.0.1"`)
2. `src-tauri/tauri.conf.json` (`"version": "1.0.1"`)
3. `src-tauri/Cargo.toml` (`version = "1.0.1"`)

Update the boot version in `index.html`. Then refresh `src-tauri/Cargo.lock` so Cargo does not reject a lockfile mismatch in CI:

```bash
# [safe] Refresh Cargo.lock and confirm the Rust crate still passes tests
cargo test --manifest-path src-tauri/Cargo.toml
```

Ordering note: bump all three files before tagging. Tagging before updating `src-tauri/tauri.conf.json` produces an archive whose embedded version is lower than the tag, causing installed clients to loop on the same update.

Rollback: `git checkout -- package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock`.

### 3. Commit the version bump, create the tag, and push

`[operator]` Commit the bump on `master`, create an annotated or lightweight tag `vX.Y.Z`, and push both the commit and the tag. Pushing a `v*` tag triggers `.github/workflows/desktop-release.yml`.

```bash
git add index.html package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
tag="v$(node -p "require('./package.json').version")"
git commit -m "chore(desktop): release $tag"
git tag "$tag"
git push origin master "$tag"
```

To stop an unpublished release, cancel the run first. Keep the tag for a retry.

```bash
# [operator] Cancel release before publishing
gh run cancel RUN_ID
# Remove a draft or tag only after verifying it is unused and unpublished.
```

### 4. Follow the workflow through publication

`[safe]` Watch a specific run. The draft is intentionally incomplete while workers upload.

```bash
gh run list --workflow=desktop-release.yml --limit 5
gh run watch RUN_ID --exit-status
gh release view vX.Y.Z --json isDraft,assets --jq '{isDraft, count: (.assets | length)}'
```

`[operator]` After a transient job failure, rerun failed jobs while the temporary receipts and Mac binary archive still exist. Failed workers replace only their own draft files. Publication rechecks the complete set. Avoid publishing a partial draft by hand.

```bash
gh run rerun RUN_ID --failed
```

For a workflow fix or expired artifacts, run the current workflow from master and provide the **existing** tag. It resolves the tag once, checks the package version, and pins the Studio, hosted builds and web deploy to that commit. It refuses an already public release. Check that an older run is no longer publishing the same tag first.

```bash
gh workflow run desktop-release.yml --ref master -f tag=vX.Y.Z
```

The Windows and Linux jobs can restore Rust caches from master. Only one worker per platform writes the cache during a master dispatch. GitHub [does not share caches between different tags](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache). Tag runs skip redundant cache saves.

### 5. Confirm rollout

Publication updates the shared manifest and all eight compatibility URLs. Rolling a release back to a draft stops new downloads but cannot undo an installed update. Ship a higher patch version to correct a released build.

```bash
# [operator] Halt rollout of a bad release
gh release edit vX.Y.Z --draft=true
```

## Verify it worked

1. `[safe]` Fetch the live updater manifest and confirm the version, signature strings, and platform URLs:

```bash
curl -fsSL https://github.com/ccheney/malfuture/releases/latest/download/latest.json | jq '{version, pub_date, platforms: (.platforms | keys)}'
```

The manifest version should match the released version. Its `platforms` object must contain the seven entries [listed above](#one-update-for-each-kind-of-installation).

2. `[manual]` Open the previous installed version of MALFUTURE Desktop.
   - Within a few seconds of opening the lobby, the new version’s update chip appears at the top edge.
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

If `curl` returns HTTP 404, check the publication job and any missing receipts before retrying. If `version` matches the installed app, confirm `src-tauri/tauri.conf.json` was bumped before tagging.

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
