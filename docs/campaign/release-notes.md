> These notes cover the previous campaign. See the [Dead Weight field guide](dead-weight/README.md) for current missions, save compatibility and verification.

# MALFUTURE: The Last District — Release Notes & Asset Provenance

*Player release notes, asset provenance inventory, save recovery guide, and rollback boundary for the single-player campaign (**Epic #324**).*

---

## Playtest status

See the [live integration review](integration-review.md) for measured mission times, story coverage and release gaps. The feature list below describes the target release. The [field operations guide](mission-design.md) covers the playable rules and routes through the new objectives.

## The Last District

> The last evacuation ship left Vesper eighty-three years ago. The machines at the docks still keep a lane clear for ambulances.
>
> Now a tram has come up out of the drowned part of town with a route to the missing **Singularity Core**. In the old films you can see what one of those things could do. A whole neighborhood rose into orbit, houses and gardens and six feet of good black soil. There was a little girl on a swing. She kept swinging all the way up.
>
> The ground under the ring-cities is turning to white crystal. Five armies have come for the Core. Each has a neighborhood in mind.

### What's New

- **Chapter opponents.** The forces on each street now follow the story. On Slag Delta, Ironbloom meets the Chitin colony and the Covenant faces Ironbloom surveyors.
- **The Weight of a Ship.** The two quarry loaders can be destroyed or captured. Put a unit on a terrace to switch on the survey camera. Keep one of the two cutter wagons working at the spillway.
- **Returning to a mission.** Older checkpoints in changed chapters offer a restart from that chapter’s briefing. Returning to the command desk keeps the checkpoint. Completed chapters stay complete.
- **Faction guides.** Select Guide for a lesson specific to the chapter. When you build your first base, look for sites near your Yard. In Ironbloom, a nearby turbine speeds up training at the bunker.
- **Word from the district.** Optional requests show what the crew can offer. Look for a message from the people you met in the next briefing.

- **Home visits.** Choose Local stories to meet the neighbors. Finish the errand to see what each choice brings to later chapters. You can change your mind until you confirm departure. The report shows what happened and what you earned.
- **Keeping heat.** Guard both beds for two minutes. Watch the cooling bar for the next raid. The final wave comes from both sides.
- **Take command of your [Legend](legends.md).** Tik joins in Chapter 7, Pell and Aunt Coil in Chapter 8, and Forty-Seven and June in Chapter 9. Use the portrait or **0** to take control. Finish The Last Lift with either choice to keep that faction’s Legend for standard Skirmish.
- **A skyline for every command.** Follow the foundry clocks to Gate 47, see the lights come on above the Glassbone pressing shops or drive between Rustborn’s rolling workshops. The five home districts have ten times their previous playable area. All 45 chapters have new street scenes. The headquarters now rise above the surrounding streets, with a wider arrival view at each home. Fifty new high-rises share the skyline with familiar skirmish shops and illuminated signs. Live displays identify the headquarters and carry news and market updates on the streets. Tall campaign buildings and their billboards fade when they come between the camera and a visible unit. The big clock on Ironbloom’s Time Office keeps your local time.
- **Five independent nine-chapter commands (45 streets):** Start anywhere; each book follows the same twelve days from a distinct perspective, with **Ironbloom Syndicate** offering the gentlest first shift.
  - **Ironbloom Syndicate — *The Names Inside*** (*Time Office* home, Chapters 1–9: *Six minutes past* through *A gate's work*)
  - **Glassbone Collective — *Proof of Delivery*** (*Dead-Letter Office* home, Chapters 1–9: *The long way round* through *Hand to hand*)
  - **Chitin Covenant — *A Private Sunrise*** (*The place for little things* home, Chapters 1–9: *The bitter patch* through *The length of a breath*)
  - **Aurelia Directorate — *The Return Dividend*** (*A desk with a view* home, Chapters 1–9: *Welcome home* through *Eleven seconds of gold*)
  - **Rustborn Nomads — *House on Wheels*** (*The rolling garage* home, Chapters 1–9: *Cash on collection* through *On the front seat*)
- **Five walkable homes & fifteen optional visits:** After Chapters 1, 4, and 7, each command offers a short home visit with persistent visual and story carryovers—all safely optional or declinable without locking progression.
- **Six reconciled shared battles:** *Acid Bridgehead*, *Vitrix Basin*, *Maglev Ringline*, *The Harbor Exchange*, *Slag Delta*, and *Terrace Mesa* line up across both participating commands in landmarks, sound cues, paperwork, and compatible optional branches.
- **Opening film, three public broadcasts, and the Vesper civilian archive:** Seventy street archive entries reveal Vesper's daily life without spoiling later chapters or leaking off-map knowledge.
- **Day 12 relay, the Fracture, and ten Last Lift endings:** Play any command's final approach (`04:10` → `05:02` radio chain) into the Pentad Joint Yard, choose between two passenger manifests on your road, and carry your command's closing beat into post-Fracture orbit.
- **Earned plans & non-destructive replays:** Each command unlocks units, structures, and tiers chapter by chapter. Replaying an earlier mission uses that chapter's historical roster without erasing later unlocks, discoveries, or canonical endings; retrying a checkpoint never pays side-job rewards twice.
- **Living surface & unbroken Vesper horizon:** Pre-Fracture chapters render Vesper's intact continuous coastal sky and receding city horizon, transitioning through the rising sky to the familiar fractured orbital skirmish backdrop only at the Fracture—leaving all existing skirmish and multiplayer maps unchanged.
- **Offline, localized, and accessible:** The catalogs for the eight launch languages (`en`, `de`, `es`, `ja`, `ko`, `ru`, `uk`, `zh-CN`) include 327 campaign keys each. The new radio performances and chapter closings are in English. Some live labels and mission directions still need translations.

---

## Asset Provenance Inventory

Every campaign audio file, visual plate, and 3D prop is packaged locally in the repository and copied into web and desktop bundles at build time. **Zero runtime generation APIs or remote media URLs are contacted during play.**

| Asset Group | Count | Local Path & Provenance Manifest | Disk Footprint | Source / Licensing Basis |
| --- | ---: | --- | ---: | --- |
| Campaign Score Tracks | 11 MP3s | `assets/music/campaign/*.mp3` · [`provenance.json`](../../assets/music/campaign/provenance.json) · [`score-production.md`](score-production.md) | 14.01 MiB | Suno `v6` original generations (10 credits in `#346` + 1 reused from `#328`; LUFS-leveled, Fracture-only 3-note chime strictly isolated to `fracture-containment-coda.mp3`) |
| Audited Library Score Reuse | 46 tracks | `assets/music/*.mp3` (existing soundtrack catalog) | Shared (0 added) | Existing shipped MALFUTURE soundtrack audited for LUFS/true-peak balance and runtime gain trim |
| Campaign SFX, Ambience & Chimes | 45 MP3s | `assets/sfx/campaign/*.mp3` · [`provenance.json`](../../assets/sfx/campaign/provenance.json) · [`sfx-production.md`](sfx-production.md) | 3.78 MiB | ElevenLabs MCP local synthesis (`flow 8I0ZKljx2eMMrP8L69N5` + `#328` bases); includes 5 two-note faction chimes, 1 Fracture-only 3-note chime, and viewpoint acoustic derivations |
| Campaign Voice Cast Recordings | 75 MP3s | [Field recordings](../../assets/sfx/voices/en/campaign/provenance.json) · [Casting](voice-casting.md) | 5.59 MiB | English ElevenLabs Flash 2.5 and v4 recordings. Single-language desktop builds outside English retain written briefings. |
| Narrated scenes | 210 MP3s | [Chapters](../../assets/sfx/voices/en/campaign/broadcasts/chapter-provenance.json) · [Broadcasts](../../assets/sfx/voices/en/campaign/broadcasts/provenance.json) · [Finale](../../assets/sfx/voices/en/campaign/broadcasts/finale-provenance.json) | 92.65 MiB | Five English narrators cover the faction stories through both endings. The world prologue has a separate narrator. Subtitles are on by default. |
| Civilian archive | 70 MP3s | [Reading ledger](../../assets/sfx/voices/en/campaign/archive/provenance.json) | 24.26 MiB | English readings of the player-facing text. Each item has its own recording. |
| Campaign illustrations | 873 WebPs | [Art ledger](visual-provenance.json) | 460.11 MiB | Cel-shaded stills for the broadcasts, five commands, and the final lift. |
| Procedural Scene Props | 15 standard props plus Gate 47 and two coaches | `src/assets/campaign/props.ts` (2,882 triangles in the original set and 696 on the clock) | Procedural (0 external media) | The original set has contrast checks. [May and Brother](../../src/assets/campaign/shiftBuses.ts) use 808 and 862 triangles. |
| Districts and home bases | 26 landmarks and 17 home models | [Landmarks](../../src/assets/campaign/districtModels.ts) · [Home works](../../src/assets/campaign/homeWorks.ts) · [Wings and courts](../../src/assets/campaign/homeWings.ts) | Procedural | Animated parts use the city renderer. The [two courier bikes](../../src/assets/campaign/couriers.ts) also have six lamp states each. |
| Art Kit & Horizon Reference Plates | 10 PNGs (1280×720) | `docs/art-references/campaign/{readability,horizons}/*.png` · [`art-kit.md`](art-kit.md) | Docs only (not shipped in runtime `dist/`) | Captured locally via `tools/capture-campaign-art-kit.mjs` from the live WebGL2 renderer |
| Campaign Locale Catalogs | 8 JSONs (327 keys each) | `src/i18n/locales/{en,de,es,ja,ko,ru,uk,zh-CN}/campaign.json` | Bundled per locale chunk | Authored in-repo; slim desktop builds (`MALFUTURE_BUNDLE_LOCALE=<locale>`) ship only the target locale chunk |

---

## Recovery Path for Older Saves

Campaign profiles use a dedicated versioned envelope (`schemaVersion: 1`) completely isolated from existing skirmish saves and replays:

| Storage Layer | Primary Key / Store | Backup / Quarantine | Legacy Migration |
| --- | --- | --- | --- |
| Campaign Profiles (Web & Desktop) | `malfuture.campaignProfiles.v1` (IndexedDB `malfuture-campaign-v1` → `localStorage` → memory; Tauri desktop uses isolated desktop storage adapter / WebView storage) | `malfuture.campaignProfiles.v1.bak` (shadow copy written before primary updates) & `malfuture.campaignProfiles.v1.quarantine` (preserves unreadable raw data) | Automatically upgrades legacy `malfuture.campaignProfiles.v0` and `malfuture_campaign_v0` records in place, preserving completed chapters, story flags, and discoveries, then removes the old key once the upgraded v1 envelope commits. |
| Existing Skirmish Saves | `malfuture-storage-v1` (`saves`) / `malfuture_save_v2:*` | Legacy `malfuture_autosave_v1` auto-migration unchanged | Legacy skirmish saves (without any `campaign` field) validate and restore identically with `campaignRuntime === null`. |
| Existing Replays | `malfuture-storage-v1` (`replays`) / `malfuture_replay_v2:*` | Unchanged | Existing skirmish replays play back identically without campaign hooks. |

### Automated Crash & Corruption Recovery
1. **Interrupted write recovery:** Every save writes a verified shadow copy to `.bak` before replacing the primary key. If a browser tab closes or desktop app loses power mid-write, startup automatically promotes the last committed `.bak` envelope and persists the repaired primary copy.
2. **Corrupt payload quarantine:** If both primary and backup payloads are damaged beyond repair, the raw payload is preserved verbatim under `malfuture.campaignProfiles.v1.quarantine` for manual inspection while starting cleanly with fresh command profiles—never blocking app launch or skirmish play.
3. **Interrupted mid-mission runs:** Older records that contain a checkpoint label without a matching world snapshot offer a fresh deployment with a notice. New saves include a checksummed checkpoint bundle. Any mission left active during an unexpected exit is marked `interrupted` on next startup so the player can either **Resume Checkpoint** (restoring exact deterministic simulation & scenario state without duplicate reward payouts) or **Restart Chapter** cleanly.

---

## Clean Rollback Boundary

*The Last District* was built behind explicit isolation seams so existing modes retain a clean rollback boundary:

- **Simulation & Networking (`src/game/simulation.ts`, `src/game/sim/netCommands.ts`, `src/net/netSync.ts`):** Campaign logic executes only when `sim.campaignRuntime !== null` in single-player campaign sessions. All six competitive modes (`skirmish`, `siege_protocol`, `monolith_siege`, `superweapon_race`, `nomadic_mcv`, `tactical_gauntlet`), multiplayer lobbies, guest command allowlists, and binary/delta network snapshots reject every `campaign_*` command and omit the `campaign` payload field completely.
- **Renderer (`src/engine/renderer.ts`, `src/engine/render/livingSurface.ts`):** Living-surface horizon rendering activates exclusively on `isCampaignMap === true` maps; every skirmish and multiplayer map renders the original fractured orbital rim, space sky, homeworld, and orbital islands verbatim.
- **Persistence (`src/game/storageManager.ts`):** Clearing or rolling back `malfuture.campaignProfiles.v1*` keys resets only campaign state and leaves all skirmish saves, replays, preferences, and desktop updater metadata untouched.
- **Desktop Packaging (`vite.config.ts`, `tools/release/desktop.mjs`):** The multilingual desktop frontend includes the English recordings. Separate single-language frontends retain only the selected voice directory. Native signing and update tests are a separate release step.
