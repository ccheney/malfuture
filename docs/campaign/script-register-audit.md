# Campaign Script Register & Continuity Audit

*Issue #327 — Narrative & localization register for MALFUTURE · The Last District.*
*Source of truth in code: `src/game/campaign/narrative/` · Automated verification: `tests/campaignNarrative.test.ts`.*

## 1. Audit Summary

| Metric | Verified Count | Scope |
| --- | ---: | --- |
| Player-visible script entries | 110 | 65/65 chapters (`opening-film`, 3 broadcasts, 45 missions, 15 home visits, shared ending & 5 epilogues) |
| Conditional script variants | 64 | Local choices, command perspectives, and witness states |
| Author-only entries in player register | 0 | Zero leakage enforced by `isEntryPlayerVisible()` and `validateCampaignNarrative()` |
| Audited cast entries | 92 | 5 commanders, 22 major cast, 6 civic cast, 37 historical/archive names, 22 scene voices (47 active speakers) |
| Handoff witness records | 13 | 7 cross-campaign shared events + all 6 Day 12 Bell relay legs (`04:10`–`05:02`) |
| Campaign calendar days | 12 | Days 1–12 across all 45 missions (Day 9 non-combat assembly travel) + 31 historical milestones |
| Tracked continuity anchors | 6 | `ticket`, `blueSquare`, `officePrint`, `spareRing`, `tractorCount`, `tenPassengerOutcomes` |
| Last Lift passenger outcomes | 10 | 5 separate approach roads × 2 groups, strictly isolated per command |
| Fixed events / Local choices | 13 / 25 | Plus 7 shared-battle reconciliations & 6 cross-story witness links |
| Author-note exclusions | 20 | `audience: 'author_only'`, `availableToPlayers: false` across all writer, sealed, and city-staging docs |

## 2. Faction Callsign Parity (`src/i18n/locales/en/lore.json`)

| Command ID | Canonical Callsign (`lore.json`) | Lore Key | Commander Cast ID | Prose Shorthand / Aliases | Day 1 Witness (`05:02`) |
| --- | --- | --- | --- | --- | --- |
| `ironbloom` | `FORGE-MARSHAL` | `lore.ironbloom.callsign` | `forge-marshal` | `Marshal`, `Gate Forty-Seven`, `Forty-Seven`, `Gate`, `You` | `tack` |
| `glassbone` | `PRISM TACTICIAN` | `lore.glassbone.callsign` | `prism-tactician` | `Tactician`, `You` | `pell` |
| `chitin` | `SWARM ORACLE` | `lore.chitin.callsign` | `swarm-oracle` | `Oracle`, `You` | `tik` |
| `aurelia` | `ORBITAL DIRECTOR` | `lore.aurelia.callsign` | `orbital-director` | `Director`, `You` | `june` |
| `rustborn` | `SCRAPJACK` | `lore.rustborn.callsign` | `scrapjack` | `You` | `aunt-coil` |

At `05:02` on Day 12 (`shared-last-lift-0502-callsign`), each command hears its Day 1 contact speak the exact uppercase callsign above.

## 3. Date & 12-Day Calendar Audit

- **Pre-campaign chronology (Years relative to Night of the Ships · Year 0)**:
  - `Year -23` Chrome Optics founded; `Year -16` Ila Sen (26) & Od Sen film Reel A; `Year 0` evacuation fleet sails early, Ila promises *Last District* and dies at the baths pumps, Nim hides the Bell and buys the Nine’s 31 kg ticket, Pell signs the false hospital receipt, Sunday goes on wheels (9 school tractors).
  - `Year 1` Clean Genomics founded from Hesta’s loose tooth; `Year 3` Prince of the Sea steam loss kills 7 workers (Sella’s crane deposition); `Year 4` Brass & Child founded; `Year 8` Gate 47 proxy vote; `Year 12` Index founded; `Year 14` Director Gale transfers road accounts for one coin; `Year 52` Night Service peace treaty signed; `Year 64` Emil Carr dies (last human on Vesper — exact 19-year match with Year 83 Day 10); `Year 81–82` Starlight matinee program and Neon Exchange review.
- **12-day campaign calendar (`Year 83`)**:
  - **Day 0 (Eve)**: Opening film (`opening-film`) and Broadcast 1 (`broadcast-1-missing-note`) at Pentad Concourse.
  - **Day 1**: `05:17` Aurelia opens sea gates (`aurelia-01`, Harbor Light Day 1) & final white front starts; `05:40` Glassbone blackout run (`glassbone-01`, +23 min); all 5 commands run Mission 1 + Home Visit 1.
  - **Day 2**: All 5 commands run Mission 2; Fen quotes 9 days to seedling maturity (setting Day 12 morning deadline).
  - **Day 3**: `ironbloom-03` & `rustborn-03` (Acid Bridgehead), `glassbone-03` (Quadrant Megaplex).
  - **Day 4**: `chitin-03` & `aurelia-03` (Vitrix Basin).
  - **Day 5**: `ironbloom-04` & `glassbone-04` (Maglev Ringline), `chitin-04` (Forty hooks), `aurelia-04` & `rustborn-04` (Harbor Exchange); Broadcast 2 (`broadcast-2-after-four`) + Home Visit 2.
  - **Day 6**: `ironbloom-05`, `glassbone-05`, `rustborn-05`.
  - **Day 7**: `chitin-05`, `aurelia-05`; dispatch board shows tire tracks under the viaduct lamp; Ilse’s bread-tin note.
  - **Day 8**: `ironbloom-06` & `chitin-06` (Slag Delta), `glassbone-06` (Sunken Harbor), `aurelia-06` & `rustborn-06` (Terrace Mesa); viaduct stop now empty.
  - **Day 9**: Non-combat testimony & travel day (delegates travel, Pell testifies, Tik sleeps, June counts, Sunday draws); Harbor Light publishes *"How to pack for Saturday"* (placing Day 12 on Saturday, echoing Kite’s launch).
  - **Day 10**: Broadcast 3 (`broadcast-3-public-hearing`) & all 5 Mission 7s + Home Visit 3; all 40 test weights pass that night.
  - **Day 11**: Clinic lamp stays lit with wall switch removed; Bast sets the 7 Prince of the Sea names; all 5 Mission 8s.
  - **Day 12**: Monotonic 5-leg relay (`04:10` -> `04:19` -> `04:31` -> `04:46` -> `04:55` -> `05:02`), docking, Fracture, and 5 separate approach-road freight lifts.
- **Post-Fracture (`Year 84`)**: Nine minutes through Month 11 containment gap broadcast & first Blackout Megaplex Core heist; Sunday’s odometer rolls to zero near the first anniversary (84 years).

## 4. Six Tracked Continuity Anchors & Fixed-vs-Local Rules

| Anchor ID | Fixed World Invariants | Local Campaign Variations |
| --- | --- | --- |
| `ticket` | Original card stays in the Nine’s punch on Day 1; all 5 commands take rubbings; circular punched disk drops at dawn and lies in the Striker’s tray after Fracture. | Faction resonance on each rubbing; paired with local passenger freight card in the after-action photo. |
| `blueSquare` | Foreman in north, children watch via south scale camera; arm copies Tik’s blue square onto the north test block at Day 8 decoupling. | Written reply channel (barge bottoms, postal station, hands); curved blue goggle enamel left on baths apron in `glassbone-06`. |
| `officePrint` | Year 0 charge, Year 14 Gale one-coin transfer; Aurelia Auditor always prints the roll on Day 5 while Sunday always escapes via the free span. | Early one-coin discovery via marigold saucer (`rustborn-04`) vs Day 10 discovery (`rustborn-07`); last page may get wet. |
| `spareRing` | Cast at Number Two Works (Day 2), matching mold recovered at Acid Bridgehead (Day 3), calibrated for 40 lifts (Day 8), tripped by Tack during Fracture (runs true 1 turn, then fails). | Time Office hat in M2 opening shot; Venn alive vs dead weight call on Foundry road. |
| `tractorCount` | School originally used 9 tractors (Year 0); rescue always leaves at least 1 working tractor (`1..9`) to reach the mine and dry lift. | Crossing governor in `rustborn-09` = `90 + 6 * (N - 1)` seconds (`90s`–`138s`); School road rings `N` bells if taking the kitchen. |
| `tenPassengerOutcomes` | Five physically separate lifts (no cross-campaign displacement); both groups heard; no score or retry; left-behind districts keep air and call across the gap. | 10 outcomes: Ironbloom (`dies` / `shop`), Glassbone (`racks` / `charts`), Chitin (`Long Mother` / `nursery`), Aurelia (`pots` / `children`), Rustborn (`school` / `kitchen`). |

## 5. Handoff Witness Audit

- **Cross-campaign shared-battle witnesses (7)**:
  1. Day 1 Nine ticket rubbing (`nine-driver`, `aunt-coil`, `scrapjack`, `june`, `soma`).
  2. Day 3 Acid Bridgehead (`bast`, `tack`, `aunt-coil`, `scrapjack` — Bast always escapes).
  3. Day 4 Vitrix Basin (`june`, `tik`, `swarm-oracle` — white clutch already lost).
  4. Day 5 Maglev Ringline (`pell`, `tack`, `prism-tactician`, `forge-marshal` — night crew holds west gap).
  5. Day 5 Harbor Exchange (`june`, `sunday`, `aunt-coil`, `scrapjack`).
  6. Day 8 Slag Delta (`tack`, `tik`, `quarry-foreman`, `chitin-keeper` — synchronized double whistle).
  7. Day 8 Terrace Mesa (`june`, `sunday`, `orbital-director`, `scrapjack`).
- **Day 12 single-Bell relay chain (6 legs)**:
  1. `04:10` Extraction (`glassbone`, `Prism Gyro-Node`) — `pell`, `prism-tactician`, `freight-attendant`.
  2. `04:19` Filter plate (`glassbone` -> `chitin`, `Mantis Stalker`) — `pell`, `prism-tactician`, `swarm-oracle`, `tik`.
  3. `04:31` Mine ramp (`chitin` -> `rustborn`, `Dune-Ripper Technical`) — `swarm-oracle`, `tik`, `scrapjack`, `sunday`, `aunt-coil`.
  4. `04:46` Tide plate (`rustborn` -> `aurelia`, `Valkyrie Skimmer`) — `sunday`, `scrapjack`, `orbital-director`, `june`, `harbor-control`.
  5. `04:55` Pier plate (`aurelia` -> `ironbloom`, `K-9 Striker`) — `orbital-director`, `june`, `orris`, `forge-marshal`, `tack`.
  6. `05:02` Joint Yard white line (`ironbloom` -> `joint`, `K-9 Striker`) — all 5 commanders, Day 1 contacts, `nine-driver`, `joint-yard`, `yard-clerk`.

## 6. Audited Personal Names & Cast Inventory (92 Entries)

- **Ironbloom**: `Forge-Marshal` (Gate Forty-Seven / Apricot Street), Chair `Venn`, `Tack`, `May`, `Brother`, `Bast`, `Sella`, `Ibis`, `Em`, `Teeth`, `Lettie`, `Gorse`, plus the seven Year 3 Prince of the Sea workers (`Kas Ul`, `Jo Seven`, `Ara Wool`, `Mikel Ro`, `Ivo Saint`, `Orla Bee`, `Dev Sesil`) and 6 scene voices.
- **Glassbone**: `Prism Tactician`, `Pell`, `Index`, `Asta`, `Rill`, `Vera`, `Ilse`, `Sab`, `Dema Sol`, `Mr. Pol`, plus 4 scene voices.
- **Chitin**: `Swarm Oracle`, `Tik`, `Long Mother`, `Nim`, Teacher `Reed`, `Lea`, `Ull`, `Hesta`, `Veranda`, plus 3 scene voices.
- **Aurelia**: `Orbital Director`, First Director `Orris`, `June`, Inspector `Soma`, `Fen`, `Esther`, `Moss`, Director `Gale`, `Marden`, plus 2 scene voices.
- **Rustborn**: `Scrapjack`, `Sunday`, `Aunt Coil` (`A. Coil`), plus `registry-clerk`.
- **Neutral & City Archive**: `Number Nine Driver`, `Night Service Sweeper`, `Public Dispatch`, `Ila Sen`, `Od Sen`, `Kit Or`, `Emil Carr`, `Sive Ort`, `Eda Gant`, `Ludo Veil`, `Noreen Fruit`, `Ines Luck`, `Pia`, `Mrs. Lida Sesil`, `Mina Still`, `Russ`, `Len`, `Mags`, and 8 shared scene voices.

## 7. Author-Note & Spoiler Isolation Boundaries (`availableToPlayers: false`)

All 20 entries in `AUTHOR_NOTE_EXCLUSIONS` are stamped `audience: 'author_only'` and `availableToPlayers: false` and blocked from player-visible script queries and localization exports:

| File | Excluded Scope | Category | Rationale |
| --- | --- | --- | --- |
| `docs/campaign/notes.md` | Entire document | `continuity_notes` | Writer’s reference with full spoilers, meta-calendar, and craft bibliography. |
| `docs/campaign/vesper.md` | Entire writer history | `writer_history` | Explicitly writer-only per `notes.md`; players learn history through conflicting voices. |
| `docs/campaign/fracture.md` | *What happened to the Bell* & *The bargain at Pentad* | `sealed_history` | Sealed spoiler chronicle & omniscient staging notes (only playable Day 12 white-line & epilogue dialogue enters the register). |
| `docs/campaign/interludes.md` | Italicized director staging cues | `spoiler_directive` | Thumbnail scheduling and cross-links to sealed history. |
| `docs/campaign/operations/field-guide.md` | Entire document | `production_guide` | Sheet-reading spec for developers ("The player never gets a copy of the full street plan"). |
| `docs/campaign/progression.md` | Entire document | `production_guide` | Internal unlock table; forbids exposing future plans to players. |
| `docs/campaign/operations/last-lift.md` | Lift isolation & Tik camera guards | `spoiler_directive` | Prohibits showing other commands’ lift choices or cutting to Tik during ascent. |
| `docs/campaign/operations/ironbloom/09.md` | *Apricot Street* marker guard | `spoiler_directive` | Forbids putting `APRICOT STREET` on a mission marker prior to the epilogue. |
| `docs/campaign/city/README.md` + all 10 `city/*.md` | Staging footers, inline cues, cross-links & post-Fracture gate | `city_staging_note` | Separates in-world archive copy (gated by publication day/year) from staging notes (`commons`, `late`, `seven-rooms`, `inside`, `higher`, `radio`, `exchange`, `ships`, `press`, `after`). |

## 8. Prose & Continuity Discrepancies Audited and Resolved

1. **Spare ring circulation (Day 2 vs Day 3)**: `ironbloom-02` casts the first half of the spare ring on Day 2, while `notes.md` states welders send out a picture of the spare ring on Day 3. Resolved cleanly: casting finishes Day 2 evening; matching half-mold recovery (`ironbloom-03`) and circulation of the spare ring photograph occur on Day 3.
2. **Night Service sweeper pickup window (Day 5 vs Day 7–8)**: `aurelia-visit-2` unlocks immediately after `aurelia-04` (Day 5) and Broadcast 2, while `interludes.md` notes tire tracks appear on Day 7 and the viaduct stop is empty on Day 8. Resolved: Aurelia has no mission on Day 6, so Visit 2 canonically executes across the Day 5–7 off-stage window before the Day 10 Pentad hearing.
3. **Broadcast 3 placement in Aurelia**: Four commands hear Broadcast 3 opening Day 10; in Aurelia the opening exchange plays at end of Mission 6, breaks up, and transmits cleanly once Stage 3 of the Sovereign Spire finishes in `aurelia-07`. Captured as a `command_perspective` variant (`shared-b3-aurelia-signal-break`).
4. **Callsign casing parity**: `lore.json` uses uppercase (`FORGE-MARSHAL`, `PRISM TACTICIAN`, `SWARM ORACLE`, `ORBITAL DIRECTOR`, `SCRAPJACK`), while prose books use Title Case and short forms (`Marshal`, `Tactician`, `Oracle`, `Director`, `You`). Canonical uppercase callsigns are enforced in `FACTION_CALLSIGNS` and `05:02` variants, with prose forms recorded as cast `aliases`.
5. **Higher Street vs Milk Street overlap**: `glassbone-07`, `city/press.md` (Day 6), and `city/higher.md` all refer to the same rotating flat above the Starlight reached through borrowed hospital glass from multiple streets (`Milk Street` and `Number 18, Higher Street`). Reconciled under `link-hospital-glass`.
6. **Bast’s survival & seven Prince names**: `city/seven-rooms.md` (Year 62 letter + footer), `ironbloom-03` / `rustborn-03` (Day 3), and `city/press.md` (Day 11) agree that Bast always survives Acid Bridgehead even if the weigh office collapses, and sets the seven names on Day 11 (`fixed-day3-bast-escapes`).
7. **Emil Carr’s death date & Sunday’s 84-year odometer**: `vesper.md` ("nineteen years ago"), `city/ships.md` (`Year 64`), and `city/press.md` Day 10 ("nineteen years today") align exactly on `Year 64` (83 − 19). Sunday’s 83 rolling years in `rustborn-07` become 84 years near the first Fracture anniversary (`rustborn.md` epilogue).
8. **Film clock stamps vs playable escorts**: Day 12 timestamps (`04:10`–`05:02`) belong to the finished recording; live operations trigger by arrival so no playable escort is ever cut short (`last-lift.md`).
9. **Apricot Street spoiler boundary**: The street name `APRICOT STREET` appears reflected beneath office glass in `ironbloom-09` with an explicit staging ban against showing it on a mission marker; it is held for the `ironbloom` post-Fracture epilogue (`ib-epilogue-phasing-out-numbers`) and registered in `AUTHOR_NOTE_EXCLUSIONS`.
