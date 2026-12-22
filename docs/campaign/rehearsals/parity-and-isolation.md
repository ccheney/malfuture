# Campaign parity, command validation, fog gating, and mode isolation

All acceptance checks for Issue #410 pass: shared simulation and campaign state stay identical across direct execution, save/restore, replay, and network snapshot paths; every campaign command is sanitized and rejected outside active campaign play; all five player-facing read surfaces stay bit-identical when only unobserved hidden state changes; and existing competitive modes, legacy saves, replays, Cognitive AI 2.0, RelicSystem, WorldMechanics, walkable homes, and multiplayer NetSession keep their exact behavior.

- Automated suite: `tests/campaignParityIsolation410.test.ts` (9 tests)
- Related verification suites: `tests/campaignCheckpoints.test.ts`, `tests/campaignKnowledgeGate.test.ts`, `tests/netSync.test.ts`, `tests/repoInvariants.test.ts`

## Four-path parity across critical checkpoints

Direct play, `serializeState`/`restoreState` (plus `captureCampaignCheckpointBundle`/`restoreCampaignCheckpointBundle`), `PlaybackController` replay, and `packNetSnapshot`/`applyNetSnapshot` (full snapshot, binary codec via `encodeBinarySnapshot`/`decodeBinarySnapshot`, and delta reconstruction via `reconstructFullNetSnapshot`) produce matching `computeSimCheckpointHash(sim)`, matching `computeSimCampaignHash(sim)`, matching subsystem state hashes, and exact 28-element or 32-element building wire rows across all four critical moments.

| Critical moment | Test case | Simulation & subsystem state exercised | Parity checks verified |
| --- | --- | --- | --- |
| Mid-escort | `1.1` in `tests/campaignParityIsolation410.test.ts` | Active `campaign_accept_side_job` on a player unit, `CampaignConvoyDirector` articulated school train mid-route with attached courier parcel | Identical sim, campaign, and convoy hashes at checkpoint and end tick; exact 28/32 building wire rows; post-restore courier delivery matches direct and replay |
| During a terrain change | `1.2` in `tests/campaignParityIsolation410.test.ts` | `CampaignWorldDynamicsEngine` mid-transition across `temporary_bridge` retracting, `flood_level` warning/surge, and `closing_gallery` sealing with fallback route | Identical sim, campaign, world-dynamics hashes, and tile traversal state across direct, restore, replay, and net snapshots before and after completion |
| After a witness | `1.3` in `tests/campaignParityIsolation410.test.ts` | Witnessed discovery plus unverified rumor and Fog-of-War tile memory in `CampaignTeamKnowledgeLedger` on `NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC` | Identical sim, campaign, and serialized knowledge-ledger hashes; `seen`, `remembered`, and `rumored` sets survive round-trip identically |
| At joint control (`05:02` white line) | `1.4` in `tests/campaignParityIsolation410.test.ts` | `FractureStageController` + `CoreRelaySystem` awaiting explicit return order on the white line, followed by explicit dock order and `campaign_select_lift_choice` commit | Striker never auto-docks on the white line; pre-dock and post-dock hashes match across direct, restore, replay, and net snapshots; post-dock `campaign_retry_checkpoint` remains blocked |

## Guest command validation and non-campaign rejection

Every order in `CAMPAIGN_NET_COMMAND_LIST` (`campaign_accept_side_job`, `campaign_abandon_side_job`, `campaign_retry_checkpoint`, `campaign_restart_mission`, `campaign_set_briefing_pause`, `campaign_select_lift_choice`) is registered in `SUPPORTED_COMMAND_LIST` (`src/net/netSync.ts`) and handled in `src/game/sim/netCommands.ts`. Valid payloads strip unexpected extra fields, while malformed types, oversized strings, own prototype-pollution keys (`__proto__`, `constructor`, `prototype`), prototype-key ID strings (`toString`, `valueOf`, `constructor`), bogus unit or checkpoint IDs, cross-command lift choices, and unauthorized teams are rejected without mutating simulation state.

### Hardened rejection boundaries

Three surgical rejection gaps uncovered during verification are closed and covered by tests `2.1`, `2.2`, and `2.3`:

1. Prototype-key lookup and mode isolation in `src/game/sim/netCommands.ts`: `getCampaignScenarioCommandFailure` and all six `campaign_*` command handlers reject any simulation where `gameMode !== 'skirmish'`, and side-job lookups use `Object.prototype.hasOwnProperty.call(state.sideJobs, sideJobId)` so prototype property names return `UNKNOWN_TYPE` instead of resolving inherited `Object.prototype` functions.
2. Guest sanitization and multiplayer lobby blocking in `src/net/netSync.ts`: `sanitizeGuestCommandPayload` rejects non-object or array payloads, own prototype-pollution keys, and prototype-key ID values on campaign orders. `NetSession._campaignCommandBlockReason` blocks campaign commands in `sendCommand`, `sendCommandAwaitAck`, and `_handleGuestCommand` with `NOT_IN_MATCH` during lobby setup (`!inMatch`) and `UNSUPPORTED_COMMAND` during competitive lobby matches (`lobbyState !== null`), including during intro hold so campaign orders are never queued as `held`.
3. Remote control gating in `src/net/webmcp.ts`: `WebMcpBridge._beginCommand` rejects any command in `CAMPAIGN_NET_COMMANDS` with `UNSUPPORTED_COMMAND` before `_dispatchCommand` whenever `sim.campaignRuntime` is absent or `sim.gameMode !== 'skirmish'`, and `get_campaign_knowledge` stays hidden from `listTools()` in lobby and skirmish sessions.

### Rejection coverage matrix

| Surface | Mode or phase | Expected outcome | Verified by |
| --- | --- | --- | --- |
| Guest sanitizer | `sanitizeGuestCommandPayload` on all 6 campaign commands | Strips extra fields on valid input; rejects malformed types, oversized strings, prototype keys, and prototype IDs | `tests/campaignParityIsolation410.test.ts` (`2.1`) |
| Simulation command gate | `skirmish`, `siege_protocol`, `monolith_siege`, `superweapon_race`, `nomadic_mcv`, `tactical_gauntlet` | Failure reason non-null, `executeNetCommand` returns `false`, `campaignRuntime === null`, sim hash unchanged | `tests/campaignParityIsolation410.test.ts` (`2.2`) |
| `NetSession` lobby setup | `inMatch === false`, connected host and team-1 guest | Host/guest `sendCommand` returns `false`, `sendCommandAwaitAck` and raw guest wire frames reject with `NOT_IN_MATCH`, `onCommand` never invoked, lobby state unchanged | `tests/campaignParityIsolation410.test.ts` (`2.3`) |
| `NetSession` competitive match | `launchMatch` active (`lobbyState !== null`), including intro hold | Host/guest `sendCommand` returns `false`, `sendCommandAwaitAck` and raw guest wire frames reject with `UNSUPPORTED_COMMAND` (never `held`), `onCommand` never invoked | `tests/campaignParityIsolation410.test.ts` (`2.3`) |
| `WebMcpBridge` remote controls | Lobby (`sim === null`) and skirmish (`campaignRuntime === null`) | `get_campaign_knowledge` and all 6 campaign commands absent from `listTools()`; `invokeTool` and `_runCommand` reject with `UNSUPPORTED_COMMAND`; `dispatchCommand` never called | `tests/campaignParityIsolation410.test.ts` (`2.3`) |

## Paired hidden-state indistinguishability across five surfaces

Test `3.1` constructs two simulations and knowledge worlds (`worldA` and `worldB`) that share identical allied vision, remembered tiles, known addresses, rumors, and public dispatches, while diverging across five unobserved hidden states in Fog of War:

- Hidden articulated convoy/escort position and passenger count
- Hidden temporary bridge state flip (open vs retracted)
- Hidden stealthed enemy scout in unexplored fog
- Hidden district landmark ownership change
- Hidden Core thief and theft alert outside allied sight

Every read-only consumer surface is evaluated against deeply frozen world inputs and produces bit-for-bit identical canonical projections between `worldA` and `worldB` with zero simulation or ledger mutation:

| Consumer surface | Entry points verified | Result |
| --- | --- | --- |
| Observers | `createPovSimView`, `projectCampaignObserverObservation`, `inspectCampaignEntityForObserver`, `isCampaignCueVisibleToObserver` (`src/game/observerGate.ts`) | Bit-identical JSON projections; hidden units, cues, and entities excluded; sim hash unchanged |
| Entity inspector | `getCampaignSafeEntityInspectorData` (`src/game/entityStats.ts`) | Bit-identical inspection output for visible, remembered, and hidden entities; hidden stealthed unit and hidden convoy return redacted/absent fields |
| Campaign HUD | `projectCampaignHudObservation` (`src/game/campaign/knowledgeGate.ts`), `buildCampaignHudViewModel` (`src/ui/campaignHud.ts`) | Bit-identical HUD state, route indicators, and rumor labels across hidden-state pairs |
| Sound and captions | `projectCampaignAudioObservation`, `projectCampaignCaptionObservation` (`src/game/campaign/knowledgeGate.ts`), `CampaignSfxController` (`src/engine/campaign/sfxController.ts`) | Bit-identical emitted audio cues, caption rows, and telemetry; hidden audio triggers produce zero cues |
| WebMCP | `buildCampaignKnowledgeWebMcpSummary`, `WebMcpBridge.invokeTool('get_campaign_knowledge', ...)` (`src/net/webmcp.ts`) | Bit-identical tool responses across hidden-state pairs; hidden convoy, bridge, stealth, ownership, and Core theft stay absent |

## Preservation of existing saves, replays, AI, mechanics, and multiplayer

Test `3.2` verifies that legacy and competitive paths stay completely isolated from campaign subsystems:

- Legacy skirmish saves: a serialized skirmish payload stripped of any `campaign` field passes `validateSavedMatchPayload`, round-trips through `StorageManager` save/load and `Simulation.restoreState`, leaves `campaignRuntime === null`, and produces identical post-load simulation hashes.
- Existing skirmish replays: `PlaybackController` reproduces a skirmish match without any `campaign` block and matches direct execution hash-for-hash.
- Cognitive AI 2.0: skirmish simulations with `enableAI: true` advance cleanly with `campaignRuntime === null`.
- `RelicSystem` modern Core bonuses: three socketed Cores in skirmish still grant Tier 3 (`industrialOverdrive`, `apexProtocol`, `singularitySupercharge`), whereas `getDisabledCampaignSocketBonuses` keeps socket bonuses disabled only for campaign relay state.
- `WorldMechanics` skirmish freight: maglev train simulation advances cleanly in skirmish without campaign interference.
- Walkable home isolation: `openHomeSessionFromStore`, `prepareNextMissionLaunch`, and `auditHomeToBattleIsolation` confirm zero credit, Alloy, power, home-unit, or cross-command favor carryover.
- Competitive multiplayer `NetSession`: a connected host and team-1 guest complete `launchMatch` and `notifyIntroReady`, execute a normal `move` order with `status: 'applied'`, omit `campaign` from `packNetSnapshot`, preserve exact 28/32 building wire rows, and apply snapshots cleanly on the client with `campaignRuntime === null`.
