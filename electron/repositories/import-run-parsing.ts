import { countDraftUnits } from '../../src/shared/draft-units'
import { AuthorImportPreviewStaleError } from '../../src/shared/import-run'
import type {
  ImportPurpose,
  ImportRunChapterInput,
  ImportRunPreparationResult,
  ImportRunPrepareRequest,
  ImportSourceDisplayMetadata,
} from '../../src/shared/import-run'
import {
  MAX_IMPORT_CHAPTERS,
  MAX_IMPORT_TOTAL_BYTES,
} from '../../src/shared/import-limits'
import { FinalizedDraftImportRepository } from './finalized-draft-import-repository'
import { SHA256 } from './import-run-schema'
import { rowToEffectReceipt } from './import-run-effects'
import {
  db,
  rowToSnapshot,
  readRunRow,
  MAX_DISPLAY_SOURCES,
  OPAQUE_SOURCE_ID,
  MAX_CHAPTER_BYTES,
  type ImportRunRow,
  type ImportRunEffectReceiptRow,
  type NormalizedImportRunChapter,
} from './import-run-store'

export function normalizeDisplay(items: ImportSourceDisplayMetadata[]): ImportSourceDisplayMetadata[] {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_DISPLAY_SOURCES) {
    throw new Error('导入来源展示信息无效')
  }
  return items.map(item => {
    const displayName = item.displayName?.trim()
    const mediaType = item.mediaType?.trim()
    if (!displayName || displayName.length > 255 || displayName.includes('/') || displayName.includes('\\')) {
      throw new Error('导入来源展示名无效')
    }
    if (!mediaType || mediaType.length > 100 || !Number.isSafeInteger(item.size) || item.size < 0) {
      throw new Error('导入来源展示信息无效')
    }
    return { displayName, mediaType, size: item.size }
  })
}

export function normalizeSourceIds(
  items: string[] | undefined,
  sourceDisplay: ImportSourceDisplayMetadata[],
  sourceFingerprint: string,
): string[] {
  if (items === undefined) return [`legacy:${sourceFingerprint}`]
  if (!Array.isArray(items) || items.length !== sourceDisplay.length || items.length === 0) {
    throw new Error('导入来源身份与展示信息不匹配')
  }
  const normalized = items.map(item => item?.trim())
  if (normalized.some(item => !OPAQUE_SOURCE_ID.test(item)) || new Set(normalized).size !== normalized.length) {
    throw new Error('导入来源身份无效或重复')
  }
  return normalized
}

export function normalizeSourceFingerprints(items: string[] | undefined, sourceIds: string[]): string[] {
  if (items === undefined) return []
  if (
    !Array.isArray(items)
    || items.length !== sourceIds.length
    || items.some(item => !SHA256.test(item))
  ) throw new Error('导入来源单文件指纹无效')
  return items
}

export function normalizeChapters(
  items: ImportRunChapterInput[],
  sourceIds: string[],
): NormalizedImportRunChapter[] {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_IMPORT_CHAPTERS) {
    throw new Error('导入章节清单无效')
  }
  const sourceChapters = new Set<string>()
  let aggregateBytes = 0
  const normalized = items.map(item => {
    const sourceIndex = item.sourceIndex ?? 0
    const sourceChapterNumber = item.sourceChapterNumber ?? item.number
    if (
      !Number.isSafeInteger(item.number)
      || item.number < 1
      || !Number.isSafeInteger(sourceIndex)
      || sourceIndex < 0
      || sourceIndex >= sourceIds.length
      || !Number.isSafeInteger(sourceChapterNumber)
      || sourceChapterNumber < 1
    ) throw new Error('导入章节归属无效')
    const sourceId = sourceIds[sourceIndex]
    const affiliation = `${sourceId}:${sourceChapterNumber}`
    if (sourceChapters.has(affiliation)) throw new Error('导入章节来源归属重复')
    sourceChapters.add(affiliation)
    const bytes = Buffer.byteLength(item.content, 'utf8')
    if (
      typeof item.title !== 'string'
      || item.title.length > 500
      || !SHA256.test(item.contentFingerprint)
      || !Number.isSafeInteger(item.contentSize)
      || item.contentSize !== bytes
      || bytes === 0
      || bytes > MAX_CHAPTER_BYTES
    ) throw new Error(`导入章节 ${item.number} 快照无效`)
    aggregateBytes += bytes
    if (aggregateBytes > MAX_IMPORT_TOTAL_BYTES) throw new Error('导入正文总字节数超过安全上限')
    return { ...item, title: item.title.trim(), sourceIndex, sourceId, sourceChapterNumber }
  })
  return normalized
}

export function matchingResumableRun(purpose: ImportPurpose, sourceFingerprint: string, manifestFingerprint: string): ImportRunRow | undefined {
  return db().prepare(`
    SELECT * FROM import_runs
    WHERE purpose = ? AND source_fingerprint = ? AND manifest_fingerprint = ?
      AND stage <> 'parsing' AND resumable = 1
      AND status IN ('ready', 'running', 'failed', 'cancelled')
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(purpose, sourceFingerprint, manifestFingerprint) as ImportRunRow | undefined
}

export function hasCommittedAuthorFinalizationReceipt(run: ImportRunRow): boolean {
  const receipt = db().prepare(`
    SELECT * FROM import_run_receipts
    WHERE run_id = ? AND kind = 'author-finalized-batch' AND state = 'committed'
    ORDER BY updated_at DESC, rowid DESC LIMIT 1
  `).get(run.id) as ImportRunEffectReceiptRow | undefined
  if (!receipt) return false
  rowToEffectReceipt(receipt, run)
  return true
}

export function fenceUncommittedAuthorRun(run: ImportRunRow, now = Date.now()): void {
  if (run.status === 'running' && run.execution_owner && run.lease_expires_at > now) {
    throw new Error(run.locale === 'en-US'
      ? 'The previous author import is still running. Wait for it to stop, then confirm the latest preview again.'
      : '之前的作者原稿导入仍在运行，请等待其停止后重新确认最新预览')
  }
  const guidance = run.locale === 'en-US'
    ? 'Author manuscript authority changed. Confirm the latest preview to create a new import run.'
    : '作者原稿权威状态已变化，请根据最新预览重新确认导入'
  const fenced = db().prepare(`
    UPDATE import_runs
    SET resumable = 0, cancel_requested = 0, last_error = ?,
        execution_owner = '', execution_epoch = execution_epoch + 1, lease_expires_at = 0,
        updated_at = datetime('now')
    WHERE id = ? AND purpose = 'author-manuscript' AND resumable = 1
      AND status IN ('ready', 'running', 'failed', 'cancelled')
      AND (status <> 'running' OR execution_owner = '' OR lease_expires_at <= ?)
      AND NOT EXISTS (
        SELECT 1 FROM import_run_receipts
        WHERE run_id = import_runs.id
          AND kind = 'author-finalized-batch' AND state = 'committed'
      )
  `).run(guidance, run.id, now)
  if (fenced.changes !== 1) {
    throw new Error(run.locale === 'en-US'
      ? 'The author import state changed. Confirm the latest preview again.'
      : '作者原稿导入状态已变化，请重新确认最新预览')
  }
}

export function prepare(candidate: ImportRunPrepareRequest): ImportRunPreparationResult {
    const runId = candidate.runId?.trim()
    if (!runId || runId.length > 160 || !SHA256.test(candidate.sourceFingerprint)) {
      throw new Error('导入运行身份无效')
    }
    if (candidate.purpose !== 'author-manuscript') {
      throw new Error('导入用途无效')
    }
    if (candidate.locale !== 'zh-CN' && candidate.locale !== 'en-US') throw new Error('导入运行语言无效')
    const sourceDisplay = normalizeDisplay(candidate.sourceDisplay)
    const sourceIds = normalizeSourceIds(candidate.sourceIds, sourceDisplay, candidate.sourceFingerprint)
    normalizeSourceFingerprints(candidate.sourceFingerprints, sourceIds)
    const normalizedChapters = normalizeChapters(candidate.chapters, sourceIds)

    return db().transaction(() => {
      if (
        !candidate.authorityFingerprint
        || !SHA256.test(candidate.authorityFingerprint)
        || !candidate.expectedManifestFingerprint
        || !SHA256.test(candidate.expectedManifestFingerprint)
      ) throw new Error('作者原稿缺少已确认的权威预览')
      const authorChapters = normalizedChapters
        .map(chapter => ({
          chapterNumber: chapter.number,
          title: chapter.title,
          content: chapter.content,
          wordCount: countDraftUnits(chapter.content),
        }))
        .sort((left, right) => left.chapterNumber - right.chapterNumber)
      const preview = FinalizedDraftImportRepository.preview(authorChapters)
      if (preview.manifestFingerprint !== candidate.expectedManifestFingerprint) {
        throw new Error('作者原稿清单与已确认预览不一致')
      }
      const resumable = matchingResumableRun(
        candidate.purpose,
        candidate.sourceFingerprint,
        preview.manifestFingerprint,
      )
      if (preview.authorityFingerprint !== candidate.authorityFingerprint) {
        throw new AuthorImportPreviewStaleError('项目权威章节已变化，作者原稿预览已过期')
      }
      if (resumable) {
        if (
          hasCommittedAuthorFinalizationReceipt(resumable)
          || resumable.authority_fingerprint === preview.authorityFingerprint
        ) {
          return {
            classification: 'resumable' as const,
            run: rowToSnapshot(resumable),
            newChapterNumbers: [],
            conflictChapterNumbers: [],
            duplicateChapterNumbers: authorChapters.map(chapter => chapter.chapterNumber),
          }
        }
        fenceUncommittedAuthorRun(resumable)
      }
      if (preview.classification === 'conflict') {
        if (preview.authorityInvalid) {
          throw new Error(
            `现有权威正文章节不连续；请先修复第 ${preview.firstGapChapterNumber ?? '?'} 章附近的数据`,
          )
        }
        if (preview.conflictChapterNumbers.length > 0) {
          throw new Error(
            `作者原稿与现有正文冲突：第 ${preview.conflictChapterNumbers.join('、')} 章`,
          )
        }
        throw new Error(
          `作者原稿存在缺章；请从第 ${preview.firstGapChapterNumber ?? '?'} 章连续导入`,
        )
      }
      if (preview.classification === 'exact-duplicate') {
        return {
          classification: 'exact-duplicate' as const,
          run: undefined,
          newChapterNumbers: [],
          conflictChapterNumbers: [],
          duplicateChapterNumbers: preview.duplicateChapterNumbers,
        }
      }
      if (readRunRow(runId)) throw new Error('导入运行 ID 已存在')
      const newChapterSet = new Set(preview.newChapterNumbers)
      const chaptersToPersist = normalizedChapters
        .filter(chapter => newChapterSet.has(chapter.number))
        .sort((left, right) => left.number - right.number)
      const manifestContentSize = normalizedChapters.reduce((sum, chapter) => sum + chapter.contentSize, 0)
      const manifestWordCount = normalizedChapters.reduce((sum, chapter) => sum + countDraftUnits(chapter.content), 0)
      db().prepare(`
        INSERT INTO import_runs (
          id, purpose, root_run_id, effect_namespace, source_fingerprint, manifest_fingerprint,
          authority_fingerprint, source_display_json, locale, stage, status,
          total_chapters, total_content_size, completed_chapters, base_run_id,
          manifest_chapter_count, manifest_content_size, manifest_word_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'author-commit', 'ready', ?, ?, 0, NULL, ?, ?, ?)
      `).run(
        runId,
        candidate.purpose,
        runId,
        `import:${candidate.purpose}:${runId}`,
        candidate.sourceFingerprint,
        preview.manifestFingerprint,
        candidate.authorityFingerprint,
        JSON.stringify(sourceDisplay),
        candidate.locale,
        chaptersToPersist.length,
        chaptersToPersist.reduce((sum, chapter) => sum + chapter.contentSize, 0),
        normalizedChapters.length,
        manifestContentSize,
        manifestWordCount,
      )
      const insertChapter = db().prepare(`
        INSERT INTO import_run_chapters (
          run_id, chapter_number, source_id, source_chapter_number,
          title, content_fingerprint, content_size, content_snapshot
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const chapter of chaptersToPersist) {
        insertChapter.run(
          runId,
          chapter.number,
          chapter.sourceId,
          chapter.sourceChapterNumber,
          chapter.title,
          chapter.contentFingerprint,
          chapter.contentSize,
          chapter.content,
        )
      }
      const created = readRunRow(runId)
      if (!created) throw new Error('作者原稿导入运行创建失败')
      return {
        classification: 'new' as const,
        run: rowToSnapshot(created),
        newChapterNumbers: preview.newChapterNumbers,
        conflictChapterNumbers: [],
        duplicateChapterNumbers: preview.duplicateChapterNumbers,
      }
    })()
  }
