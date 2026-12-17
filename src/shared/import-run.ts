export type ImportRunLocale = 'zh-CN' | 'en-US'
export type ImportPurpose = 'author-manuscript'
export const AUTHOR_IMPORT_PREVIEW_STALE = 'AUTHOR_IMPORT_PREVIEW_STALE' as const

export class AuthorImportPreviewStaleError extends Error {
  readonly code = AUTHOR_IMPORT_PREVIEW_STALE

  constructor(message = 'Author manuscript authority changed after preview confirmation') {
    super(message)
    this.name = 'AuthorImportPreviewStaleError'
  }
}

export function isAuthorImportPreviewStaleError(error: unknown): boolean {
  return error instanceof AuthorImportPreviewStaleError
    || (!!error
      && typeof error === 'object'
      && 'code' in error
      && (error as { code?: unknown }).code === AUTHOR_IMPORT_PREVIEW_STALE)
}

export type ImportRunStage =
  | 'parsing'
  | 'prepared'
  | 'author-commit'
  | 'author-publish'
  | 'author-postprocess'
  | 'refresh'
  | 'completed'

export type ImportRunStatus = 'ready' | 'running' | 'failed' | 'cancelled' | 'completed'
export type ImportRunDirectCheckpointStage =
  | 'author-publish'
  | 'author-postprocess'
  | 'refresh'
export type ImportRunEffectKind =
  | 'author-finalized-batch'

export type ImportRunEffectReceiptState = 'prepared' | 'committed'
export const IMPORT_RUN_EFFECT_RECEIPT_SCHEMA_VERSION = 1 as const

export function isImportRunDirectCheckpointStage(stage: unknown): stage is ImportRunDirectCheckpointStage {
  return stage === 'author-publish'
    || stage === 'author-postprocess'
    || stage === 'refresh'
}

export interface ImportRunExecutionAuthority {
  owner: string
  epoch: number
}

export interface ImportRunExecutionLease extends ImportRunExecutionAuthority {
  expiresAt: number
}

export interface ImportRunStartResult {
  run: ImportRunSnapshot
  execution: ImportRunExecutionLease
}

export interface ImportRunEffectReceipt {
  schemaVersion: typeof IMPORT_RUN_EFFECT_RECEIPT_SCHEMA_VERSION
  runId: string
  effectNamespace: string
  effectKey: string
  stage: ImportRunStage
  batchId: string
  kind: ImportRunEffectKind
  payloadHash: string
  state: ImportRunEffectReceiptState
  payload: unknown
  effectReceipt?: unknown
  createdAt: string
  updatedAt: string
}

export function expectedImportRunEffectKey(
  kind: ImportRunEffectKind,
  stage: ImportRunStage,
  batchId: string,
): string | null {
  if (kind === 'author-finalized-batch' && stage === 'author-commit' && batchId === 'done') {
    return 'author-finalized-batch'
  }
  return null
}

/** Common binding checks used before storage commit and renderer replay. */
export function assertImportRunEffectReceiptMetadata(
  receipt: ImportRunEffectReceipt,
  run: ImportRunSnapshot,
): void {
  const expectedNamespace = `import:${run.purpose}:${run.id}`
  const expectedKey = expectedImportRunEffectKey(receipt.kind, receipt.stage, receipt.batchId)
  if (
    receipt.schemaVersion !== IMPORT_RUN_EFFECT_RECEIPT_SCHEMA_VERSION
    || receipt.runId !== run.id
    || run.effectNamespace !== expectedNamespace
    || receipt.effectNamespace !== expectedNamespace
    || !expectedKey
    || receipt.effectKey !== expectedKey
  ) throw new Error('导入 effect receipt 元数据损坏')
}

export interface ImportRunPrepareEffectReceiptRequest {
  runId: string
  stage: ImportRunStage
  batchId: string
  effectKey: string
  kind: ImportRunEffectKind
  payload: unknown
}

export interface ImportRunEffectCommitResult {
  receipt: ImportRunEffectReceipt
  run: ImportRunSnapshot
  cancelApplied: boolean
}

/** Display-only source facts. Paths, grants, credentials, and provider data are forbidden. */
export interface ImportSourceDisplayMetadata {
  displayName: string
  mediaType: string
  size: number
}

/** Main-process-only aliases captured while the external file grant is issued. */
export interface ImportSourceFileIdentity {
  canonicalLocation: string
  fileIdentity?: string
}

export interface ImportRunChapterInput {
  number: number
  /** Index into the main-process source list; never supplied by renderer input. */
  sourceIndex?: number
  /** Stable chapter affiliation within one source. */
  sourceChapterNumber?: number
  title: string
  contentFingerprint: string
  contentSize: number
  /** Project-owned frozen snapshot; external grants are deliberately not persisted. */
  content: string
}

/** Renderer-safe frozen chapter snapshot; source affiliations remain main-process-only. */
export interface ImportRunChapterSnapshot {
  number: number
  title: string
  contentFingerprint: string
  contentSize: number
  content: string
}

export interface ImportRunPrepareRequest {
  runId: string
  purpose: ImportPurpose
  sourceFingerprint: string
  /** Opaque per-source IDs aligned with sourceDisplay. Main-process only. */
  sourceIds?: string[]
  /** Legacy single-source collection fingerprints aligned with sourceIds. Main-process only. */
  sourceFingerprints?: string[]
  sourceDisplay: ImportSourceDisplayMetadata[]
  locale: ImportRunLocale
  /** Required for author manuscripts; frozen from a read-only project preview. */
  authorityFingerprint?: string
  /** Required for author manuscripts; binds confirmation to the inspected chapter manifest. */
  expectedManifestFingerprint?: string
  chapters: ImportRunChapterInput[]
}

/** Renderer-safe inspection metadata. Chapter content and source identities stay in main memory. */
export type ImportChapterTargetStatus = 'new' | 'duplicate' | 'conflict'

export interface ImportChapterPreview {
  number: number
  title: string
  wordCount: number
  /** Present once the durable project ledger has classified the target chapter. */
  targetStatus?: ImportChapterTargetStatus
}

export interface ImportInspectionSummary {
  inspectionId: string
  purpose: ImportPurpose
  sourceCount: number
  sourceDisplayNames: string[]
  chapterCount: number
  totalWords: number
  totalBytes: number
  preview: ImportChapterPreview[]
  /** Present for bounded durable previews; legacy in-memory inspections may omit it. */
  previewRemaining?: number
}

export interface ImportRunPrepareFromInspectionRequest {
  inspectionId: string
  runId: string
  purpose: 'author-manuscript'
  locale: ImportRunLocale
  authorityFingerprint: string
  manifestFingerprint: string
}

/** Current-project selection binds parsing to one frozen project lease before any source is read. */
export interface ImportNovelFileSelectionRequest {
  runId: string
  purpose: ImportPurpose
  locale: ImportRunLocale
  expectedProjectPath: string
}

export interface ImportRunSnapshot {
  id: string
  purpose: ImportPurpose
  rootRunId: string
  effectNamespace: string
  /** Author-manuscript snapshots expose only the hashes needed to resume their confirmed commit. */
  manifestFingerprint?: string
  authorityFingerprint?: string
  sourceDisplay: ImportSourceDisplayMetadata[]
  /** Safe display facts for sources that still need user reauthorization. */
  unfinishedSourceDisplay?: ImportSourceDisplayMetadata[]
  locale: ImportRunLocale
  stage: ImportRunStage
  status: ImportRunStatus
  completedBatches: Partial<Record<ImportRunStage, string[]>>
  lastError: string
  resumable: boolean
  cancelRequested: boolean
  totalChapters: number
  totalContentSize: number
  manifestChapterCount: number
  manifestContentSize: number
  manifestWordCount: number
  completedChapters: number
  completedSources?: number
  totalSources?: number
  progressCompleted?: number
  progressTotal?: number
  baseRunId?: string
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export type ImportRunClassification = 'exact-duplicate' | 'new' | 'conflict' | 'resumable'

export interface ImportRunPreparationResult {
  classification: ImportRunClassification
  run?: ImportRunSnapshot
  newChapterNumbers: number[]
  conflictChapterNumbers: number[]
  duplicateChapterNumbers: number[]
}

export type ImportRunPrepareFromInspectionResult = {
  success: true
  preparation: ImportRunPreparationResult
} | {
  success: false
  errorCode?: typeof AUTHOR_IMPORT_PREVIEW_STALE
  error?: string
}
