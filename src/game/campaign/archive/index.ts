/**
 * Public facade for MALFUTURE · The Last District civilian archive (#344).
 *
 * Pure deterministic data, encounter-order ledger, missed-item / post-scenery-loss
 * alternate recovery, early-chapter replay & fresh-faction spoiler isolation,
 * author-note sanitizer, optional-voice state controller, and optional-plot verifier.
 */

export * from './types.js';
export {
  CIVILIAN_ARCHIVE_COLLECTIONS,
  CIVILIAN_ARCHIVE_COLLECTION_BY_ID,
  CIVILIAN_ARCHIVE_ITEMS,
  CIVILIAN_ARCHIVE_ITEM_BY_ID,
  CIVILIAN_ARCHIVE_INVESTIGATIONS,
  CIVILIAN_ARCHIVE_INVESTIGATION_BY_ID,
  PRESS_EDITIONS,
  RADIO_88_4_SEGMENTS,
  getArchiveCollection,
  getArchiveItem,
  getArchiveItemsByCollection,
  getArchiveInvestigation,
} from './catalog.js';
export {
  FORBIDDEN_AUTHOR_NOTE_SNIPPETS,
  findAuthorNoteLeaks,
  sanitizeArchiveText,
  isArchiveItemSafeForPlayer,
  resolveEffectiveReaderTimeline,
  isItemAllowedAtTimeline,
  canDiscoverArchiveItemPrimary,
  createArchiveLedger,
  createArchiveLedgerFromProfile,
  recordSceneryLoss,
  recordArchiveEncounter,
  syncArchiveLedgerToProfile,
  resolveArchiveRecoveryOptions,
  listRecoverableArchiveItems,
  recoverMissedArchiveItem,
  projectArchiveReaderView,
  createArchiveVoiceController,
  validateCivilianArchive,
  verifyZeroArchiveMainPlotCompleteness,
  type ResolvedReaderTimeline,
  type RecordArchiveEncounterInput,
  type RecordArchiveEncounterResult,
  type RecoverMissedArchiveItemInput,
  type ArchiveVoiceControllerOptions,
  type ArchiveVoiceState,
  type ArchiveVoiceController,
} from './reader.js';
