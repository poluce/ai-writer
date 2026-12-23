import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { DraftRepository, type DraftMeta } from '../../repositories/draft-repository'
import { DraftAnnotationRepository } from '../../repositories/draft-annotation-repository'
import { RevisionRepository } from '../../repositories/revision-repository'
import { countDraftUnits } from '../../../src/shared/draft-units'
import { MAX_DRAFT_EXCERPT_CHARS } from '../../../src/shared/draft-excerpt'
import type { DraftAnnotation } from '../../../src/shared/draft-annotation'
import { isProjectDatabaseOpen } from '../../database-lifecycle'
import { capturePiProjectContext } from '../project-context'
import {
  exportAdoptedManuscript,
  listProjectSnapshots,
  restoreProjectSnapshot,
  saveProjectSnapshot,
  searchProjectRecords,
} from './project-record-ops'
import type { RendererActionSink } from '../renderer-action'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import {
  joinAvailableValues,
  missingOpenProjectMessage,
  missingProjectDatabaseMessage,
} from './tool-outcome'

export const DRAFT_ACTIONS = [
  'read',
  'write',
  'replace_excerpt',
  'list_versions',
  'compare',
  'search',
  'export_book',
  'save_snapshot',
  'list_snapshots',
  'restore_snapshot',
  'mark_recommended',
  'list_revisions',
  'read_revision',
  'list_annotations',
  'resolve_annotation',
  'delete',
] as const

export const DRAFT_TYPES = ['latest', 'draft_v1', 'revised'] as const
export const WRITE_MODES = ['new_version', 'overwrite'] as const

export type DraftAction = typeof DRAFT_ACTIONS[number]
type LanguageText = (zhCN: string, enUS: string) => string

type DraftReplacement = {
  old_text: string
  new_text: string
}

type ManageDraftsParams = {
  action?: string
  chapter_number?: number
  draft_type?: string
  version?: number
  offset?: number
  limit?: number
  content?: string
  mode?: string
  change_summary?: string
  query?: string
  include_all_versions?: boolean
  search_scope?: string
  export_format?: string
  snapshot_name?: string
  base_draft_id?: number
  target_draft_id?: number
  base_version?: number
  target_version?: number
  old_text?: string
  new_text?: string
  replacements?: DraftReplacement[]
  annotation_id?: string
  resolve_all?: boolean
  include_resolved?: boolean
  draft_id?: number
  revision_id?: number
}

type ToolOutput = {
  content: Array<{ type: 'text'; text: string }>
  details: unknown
}

type DraftToolContext = {
  text: LanguageText
  isEn: boolean
  rendererAction: RendererActionSink
  chapterNumber: number
  params: ManageDraftsParams
}

const Schema = Type.Object({
  action: Type.Optional(StringEnum(DRAFT_ACTIONS, {
    description: 'Operation action: "read", "write", "replace_excerpt", "list_versions", "compare", "search" (drafts, or project-wide with search_scope=project), "export_book" (export adopted drafts even before finalization), "save_snapshot", "list_snapshots", "mark_recommended", "list_revisions", "read_revision", "list_annotations", "resolve_annotation", "delete".',
  })),
  chapter_number: Type.Optional(Type.Integer({ minimum: 1, description: '目标章节序号（正整数，如 1 代表第 1 章）。search 可省略以检索全书草稿。' })),

  // === read 参数 ===
  draft_type: Type.Optional(StringEnum(DRAFT_TYPES, {
    description: 'Draft type to read: "latest" (default), "draft_v1" (initial draft), or "revised" (revised draft).',
  })),
  version: Type.Optional(Type.Integer({ minimum: 1, description: '指定的草稿版本号（如 1、2、3）' })),
  offset: Type.Optional(Type.Integer({ minimum: 1, description: '读取起始行号（从 1 开始）' })),
  limit: Type.Optional(Type.Integer({ minimum: 1, description: '单次读取的最大行数' })),

  // === write 参数 ===
  content: Type.Optional(Type.String({ description: '要写入的完整草稿正文内容（write 操作必填）' })),
  mode: Type.Optional(StringEnum(WRITE_MODES, {
    description: 'Write mode: "new_version" (create new version v2/v3, recommended default) or "overwrite" (overwrite unfinalized draft).',
  })),
  change_summary: Type.Optional(Type.String({ description: '这一版改了什么。write / replace_excerpt / mark_recommended 时可写入，供后续对照版本。' })),
  query: Type.Optional(Type.String({ description: 'search 专用：要在草稿正文中查找的关键词或短句' })),
  include_all_versions: Type.Optional(Type.Boolean({ description: 'search 是否检索全部历史版本；默认只搜每章当前采用版' })),
  search_scope: Type.Optional(StringEnum(['drafts', 'project'] as const, {
    description: 'search 范围：drafts 只搜草稿；project 同时搜历史版本、蓝图、登记表、摘要和大纲。默认 drafts。',
  })),
  export_format: Type.Optional(StringEnum(['md', 'txt'] as const, {
    description: 'export_book 的导出格式，默认 md。',
  })),
  snapshot_name: Type.Optional(Type.String({ description: 'restore_snapshot 要恢复的快照目录名，可从 list_snapshots 取得。' })),
  base_draft_id: Type.Optional(Type.Integer({ minimum: 1, description: 'compare 的基准草稿 ID' })),
  target_draft_id: Type.Optional(Type.Integer({ minimum: 1, description: 'compare 的对照草稿 ID' })),
  base_version: Type.Optional(Type.Integer({ minimum: 1, description: 'compare 的基准版本号；未给 draft_id 时使用' })),
  target_version: Type.Optional(Type.Integer({ minimum: 1, description: 'compare 的对照版本号；未给 draft_id 时默认最新版' })),

  // === replace_excerpt 参数 ===
  old_text: Type.Optional(Type.String({ description: '单处替换：要被替换的原文片段（必须唯一存在）' })),
  new_text: Type.Optional(Type.String({ description: '单处替换：替换后的新正文片段（润色、扩写或修改后的段落）' })),
  replacements: Type.Optional(Type.Array(
    Type.Object({
      old_text: Type.String({ description: '要替换的原文片段（必须唯一匹配）' }),
      new_text: Type.String({ description: '替换后的新段落内容' }),
    }),
    { description: '批量替换列表（一次性原子应用全章多处修改，优先于单组 old_text/new_text）' },
  )),

  // === resolve_annotation 参数 ===
  annotation_id: Type.Optional(Type.String({ description: '要标记已解决的批注 ID（resolve_annotation 操作使用）' })),
  include_resolved: Type.Optional(Type.Boolean({ description: 'list_annotations 是否包含已解决批注（默认 false，只看待处理）' })),
  resolve_all: Type.Optional(Type.Boolean({ description: '是否将本章所有未解决批注一次性标记为已解决（resolve_annotation 操作使用）' })),

  // === 通用版本指定 / 删除参数 ===
  draft_id: Type.Optional(Type.Integer({ minimum: 1, description: '可选的具体草稿版本数据库 ID（delete 操作必填）' })),
  revision_id: Type.Optional(Type.Integer({ minimum: 1, description: '修稿记录 ID（read_revision 操作必填，可从 list_revisions 获取）' })),
})

function textOutput(body: string, details: unknown): ToolOutput {
  return {
    content: [{ type: 'text', text: body }],
    details,
  }
}

function requireOpenProject(text: LanguageText): void {
  if (!capturePiProjectContext()) {
    throw new Error(text(
      missingOpenProjectMessage('zh-CN'),
      missingOpenProjectMessage('en-US'),
    ))
  }
  if (!isProjectDatabaseOpen()) {
    throw new Error(text(
      missingProjectDatabaseMessage('zh-CN'),
      missingProjectDatabaseMessage('en-US'),
    ))
  }
}

export function resolveDraftAction(rawAction: string): DraftAction {
  if (rawAction === 'list_versions' || rawAction === '版本清单' || rawAction === '查看版本') {
    return 'list_versions'
  }
  if (rawAction === 'compare' || rawAction === '对比' || rawAction === '版本对比' || rawAction === 'diff') {
    return 'compare'
  }
  if (rawAction === 'search' || rawAction === '检索' || rawAction === '搜索' || rawAction === '全文检索') {
    return 'search'
  }
  if (rawAction === 'export_book' || rawAction === '导出' || rawAction === '导出全书') {
    return 'export_book'
  }
  if (rawAction === 'save_snapshot' || rawAction === '保存快照' || rawAction === '快照') {
    return 'save_snapshot'
  }
  if (rawAction === 'list_snapshots' || rawAction === '快照列表') {
    return 'list_snapshots'
  }
  if (rawAction === 'restore_snapshot' || rawAction === '恢复快照' || rawAction === '回滚') {
    return 'restore_snapshot'
  }
  if (rawAction === 'mark_recommended' || rawAction === '推荐版本' || rawAction === '标记推荐') {
    return 'mark_recommended'
  }
  if (rawAction === 'list_revisions' || rawAction === '修稿记录' || rawAction === '待合并修稿') {
    return 'list_revisions'
  }
  if (rawAction === 'read_revision' || rawAction === '读取修稿' || rawAction === '查看修稿') {
    return 'read_revision'
  }
  if (rawAction === 'list_annotations' || rawAction === '查看标注' || rawAction === '标注列表' || rawAction === '批注') {
    return 'list_annotations'
  }
  if (rawAction === 'replace_excerpt' || rawAction === '局部替换' || rawAction === '修改段落' || rawAction === '润色') {
    return 'replace_excerpt'
  }
  if (rawAction === 'resolve_annotation' || rawAction === '解决批注' || rawAction === '解决标注' || rawAction === '归档批注') {
    return 'resolve_annotation'
  }
  if (rawAction === 'delete' || rawAction === '删除') {
    return 'delete'
  }
  if (rawAction === 'write' || rawAction === '新建' || rawAction === '重写' || rawAction === '保存草稿') {
    return 'write'
  }
  return 'read'
}

function formatDraftStatus(status: string, isEn: boolean): string {
  switch (status) {
    case 'draft': return isEn ? 'Draft' : '草稿'
    case 'revised': return isEn ? 'Revised' : '已修订'
    case 'finalized': return isEn ? 'Finalized' : '已定稿'
    case 'archived': return isEn ? 'Archived' : '已归档'
    default: return status
  }
}

function formatAnnotationLine(item: DraftAnnotation, index: number, text: LanguageText): string {
  const resolved = item.resolved
    ? text('（已解决）', ' (resolved)')
    : ''
  return text(
    `${index + 1}. 原文选区：「${item.quote.trim()}」${resolved}\n   作者意见：${item.note.trim()}`,
    `${index + 1}. Original: "${item.quote.trim()}"${resolved}\n   Author Note: ${item.note.trim()}`,
  )
}

function annotationSummaries(annotations: DraftAnnotation[]): Array<{ id: string; quote: string; note: string }> {
  return annotations.map(function (item) {
    return { id: item.id, quote: item.quote, note: item.note }
  })
}

async function syncDraftContent(
  rendererAction: RendererActionSink,
  chapterNumber: number,
  draftId: number,
  content: string,
  isNewVersion: boolean,
): Promise<void> {
  await rendererAction({
    type: 'sync_draft_content',
    chapterNumber,
    draftId,
    content,
    isNewVersion,
  })
}

function resolveListedDraft(chapterNumber: number, params: ManageDraftsParams, drafts: DraftMeta[]): DraftMeta | null | undefined {
  if (params.draft_id) {
    return DraftRepository.getMeta(params.draft_id)
  }
  if (params.version !== undefined) {
    return drafts.find(function (draft) {
      return draft.version === params.version
    })
  }
  return DraftRepository.getAdoptedByChapter(chapterNumber)
}

function resolveReadDraft(
  chapterNumber: number,
  drafts: DraftMeta[],
  params: ManageDraftsParams,
  text: LanguageText,
): DraftMeta {
  if (params.version !== undefined) {
    const match = drafts.find(function (draft) {
      return draft.version === params.version
    })
    if (!match) {
      throw new Error(text(
        `第 ${chapterNumber} 章未找到版本 v${params.version}。当前可用版本：${drafts.map(function (draft) { return `v${draft.version}` }).join('、')}`,
        `Draft v${params.version} not found for chapter ${chapterNumber}. Available versions: ${drafts.map(function (draft) { return `v${draft.version}` }).join(', ')}`,
      ))
    }
    return match
  }

  const rawType = params.draft_type || 'latest'
  let targetMeta: DraftMeta | null | undefined
  if (rawType === 'draft_v1') {
    targetMeta = drafts.find(function (draft) { return draft.version === 1 }) ?? drafts[0]
  } else if (rawType === 'revised') {
    targetMeta = drafts.find(function (draft) {
      return draft.status === 'revised' || draft.version > 1
    }) ?? drafts[drafts.length - 1]
  } else {
    targetMeta = DraftRepository.getAdoptedByChapter(chapterNumber) ?? drafts[drafts.length - 1]
  }

  if (!targetMeta) {
    throw new Error(text(
      `未找到第 ${chapterNumber} 章对应的草稿。当前有草稿的章节：${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'zh-CN')}。`,
      `Could not find draft for chapter ${chapterNumber}. Chapters that currently have drafts: ${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'en-US')}.`,
    ))
  }
  return targetMeta
}

function handleListVersions(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, text, isEn } = ctx
  const drafts = DraftRepository.listByChapter(chapterNumber)
  if (drafts.length === 0) {
    return textOutput(
      text(
        `第 ${chapterNumber} 章暂无任何草稿记录。可使用 action: "write" 为该章撰写首版草稿。`,
        `Chapter ${chapterNumber} currently has no drafts. Use action: "write" to create the initial draft.`,
      ),
      { chapterNumber, totalVersions: 0, versions: [] },
    )
  }

  const lines: string[] = [
    text(`### 第 ${chapterNumber} 章草稿版本清单（共 ${drafts.length} 版）：\n`, `### Draft Versions for Chapter ${chapterNumber} (${drafts.length} versions):\n`),
  ]
  for (const draft of drafts) {
    const statusText = formatDraftStatus(draft.status, isEn)
    const recommended = draft.recommended ? (isEn ? ' · recommended' : ' · 当前推荐') : ''
    const summary = draft.changeSummary?.trim()
      ? (isEn ? ` · change: ${draft.changeSummary.trim()}` : ` · 变更: ${draft.changeSummary.trim()}`)
      : ''
    lines.push(
      `- **Draft v${draft.version}** (ID: ${draft.id}) · 状态: [${statusText}] · 字数: ${draft.wordCount} 字 · 来源: ${draft.source}${recommended}${summary} · 更新时间: ${draft.updatedAt || draft.createdAt}`,
    )
  }

  return textOutput(lines.join('\n'), {
    chapterNumber,
    totalVersions: drafts.length,
    versions: drafts.map(function (draft) {
      return {
        id: draft.id,
        version: draft.version,
        status: draft.status,
        wordCount: draft.wordCount,
        changeSummary: draft.changeSummary ?? '',
        recommended: Boolean(draft.recommended),
      }
    }),
  })
}

function splitDraftParagraphs(content: string): string[] {
  return content.split(/\n{2,}/u).map(part => part.trim()).filter(Boolean)
}

function resolveCompareDraft(
  chapterNumber: number,
  draftId: number | undefined,
  version: number | undefined,
  fallback: 'latest' | 'previous',
  text: LanguageText,
): DraftMeta {
  if (draftId) {
    const meta = DraftRepository.getMeta(draftId)
    if (!meta || meta.chapterNumber !== chapterNumber) {
      throw new Error(text(
        `compare 的草稿 ID 不属于第 ${chapterNumber} 章。`,
        `The compare draft ID does not belong to chapter ${chapterNumber}.`,
      ))
    }
    return meta
  }
  const drafts = DraftRepository.listByChapter(chapterNumber)
  if (drafts.length === 0) {
    throw new Error(text(
      `第 ${chapterNumber} 章暂无草稿。当前有草稿的章节：${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'zh-CN')}。`,
      `No draft found for chapter ${chapterNumber}. Chapters that currently have drafts: ${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'en-US')}.`,
    ))
  }
  if (version) {
    const match = drafts.find(draft => draft.version === version)
    if (!match) throw new Error(text(
      `未找到第 ${chapterNumber} 章 Draft v${version}。当前可用版本：${drafts.map(draft => `v${draft.version}`).join('、') || '无'}。`,
      `Draft v${version} was not found for chapter ${chapterNumber}. Available versions: ${drafts.map(draft => `v${draft.version}`).join(', ') || 'none'}.`,
    ))
    return match
  }
  if (fallback === 'previous') {
    if (drafts.length < 2) {
      throw new Error(text(
        `compare 需要至少两个版本，或显式提供 base_draft_id / target_draft_id。`,
        `compare needs two versions, or explicit base_draft_id / target_draft_id.`,
      ))
    }
    return drafts[drafts.length - 2]!
  }
  return drafts[drafts.length - 1]!
}

function handleCompare(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text, isEn } = ctx
  const base = resolveCompareDraft(chapterNumber, params.base_draft_id, params.base_version, 'previous', text)
  const target = resolveCompareDraft(chapterNumber, params.target_draft_id ?? params.draft_id, params.target_version, 'latest', text)
  const baseFull = DraftRepository.getFull(base.id)
  const targetFull = DraftRepository.getFull(target.id)
  if (!baseFull || !targetFull) {
    const missing = [
      !baseFull ? `base draft ${base.id}` : '',
      !targetFull ? `target draft ${target.id}` : '',
    ].filter(Boolean).join(', ')
    throw new Error(text(
      `读取对比草稿失败：第 ${chapterNumber} 章草稿记录在列出后消失。缺失：${!baseFull ? `基准稿 ID ${base.id}` : ''}${!baseFull && !targetFull ? '、' : ''}${!targetFull ? `对照稿 ID ${target.id}` : ''}。`,
      `Could not read drafts for comparison: chapter ${chapterNumber} draft records disappeared after listing. Missing: ${missing}.`,
    ))
  }

  const baseParagraphs = splitDraftParagraphs(baseFull.content)
  const targetParagraphs = splitDraftParagraphs(targetFull.content)
  const baseSet = new Set(baseParagraphs)
  const targetSet = new Set(targetParagraphs)
  const removed = baseParagraphs.filter(paragraph => !targetSet.has(paragraph))
  const added = targetParagraphs.filter(paragraph => !baseSet.has(paragraph))
  const unchanged = targetParagraphs.filter(paragraph => baseSet.has(paragraph)).length
  const wordDelta = target.wordCount - base.wordCount

  const lines = [
    text(
      `### 第 ${chapterNumber} 章版本对比：v${base.version} → v${target.version}`,
      `### Chapter ${chapterNumber} comparison: v${base.version} → v${target.version}`,
    ),
    text(
      `字数：${base.wordCount} → ${target.wordCount}（${wordDelta >= 0 ? '+' : ''}${wordDelta}）`,
      `Words: ${base.wordCount} → ${target.wordCount} (${wordDelta >= 0 ? '+' : ''}${wordDelta})`,
    ),
    text(
      `段落：保留 ${unchanged}，删除 ${removed.length}，新增 ${added.length}`,
      `Paragraphs: ${unchanged} kept, ${removed.length} removed, ${added.length} added`,
    ),
  ]
  if (base.changeSummary?.trim() || target.changeSummary?.trim()) {
    lines.push(text(
      `变更说明：v${base.version}「${base.changeSummary?.trim() || '无'}」；v${target.version}「${target.changeSummary?.trim() || '无'}」`,
      `Change notes: v${base.version} "${base.changeSummary?.trim() || 'none'}"; v${target.version} "${target.changeSummary?.trim() || 'none'}"`,
    ))
  }
  const preview = (items: string[]) => items.slice(0, 8).map((item, index) => `${index + 1}. ${item.slice(0, 180)}${item.length > 180 ? '…' : ''}`)
  if (removed.length > 0) {
    lines.push('', isEn ? 'Removed paragraphs:' : '删除的段落：', ...preview(removed))
  }
  if (added.length > 0) {
    lines.push('', isEn ? 'Added paragraphs:' : '新增的段落：', ...preview(added))
  }
  if (removed.length === 0 && added.length === 0) {
    lines.push('', text('两版段落一致。', 'The two versions have the same paragraphs.'))
  }

  return textOutput(lines.join('\n'), {
    chapterNumber,
    baseDraftId: base.id,
    targetDraftId: target.id,
    baseVersion: base.version,
    targetVersion: target.version,
    wordDelta,
    unchanged,
    removedCount: removed.length,
    addedCount: added.length,
    removed: removed.slice(0, 8),
    added: added.slice(0, 8),
  })
}

function handleSearch(ctx: DraftToolContext): ToolOutput {
  const { params, text } = ctx
  const query = params.query?.trim() ?? ''
  if (!query) {
    throw new Error(text(
      'search 必须提供 query。',
      'query is required for search.',
    ))
  }
  const hits = DraftRepository.searchBodies(query, {
    includeAllVersions: Boolean(params.include_all_versions),
    limit: params.limit,
  }).filter(hit => params.chapter_number === undefined || hit.chapterNumber === params.chapter_number)

  if (params.search_scope === 'project') {
    const projectHits = searchProjectRecords(query, {
      includeAllVersions: params.include_all_versions ?? true,
      chapterNumber: params.chapter_number,
      limit: params.limit,
    })
    if (projectHits.length === 0) {
      return textOutput(
        text(
          `全书检索「${query}」结果为空。已查当前采用稿、历史版本、蓝图、登记表、章节摘要和大纲。可改用更短的关键词，或先用 list_ledger / read_blueprint 确认这些资料是否已写入。`,
          `Project-wide search for "${query}" returned no hits. Adopted drafts, earlier versions, blueprints, the ledger, chapter summaries, and outlines were searched. Try a shorter keyword, or use list_ledger / read_blueprint to confirm those records exist.`,
        ),
        { ok: true, empty: true, query, scope: 'project', total: 0, hits: [] },
      )
    }
    const lines = [
      text(`### 全书检索「${query}」（${projectHits.length} 处）`, `### Project search "${query}" (${projectHits.length} hits)`),
      ...projectHits.map(hit => `- [${hit.source}] ${hit.label}：${hit.excerpt}`),
    ]
    return textOutput(lines.join('\n'), { ok: true, query, scope: 'project', total: projectHits.length, hits: projectHits })
  }

  if (hits.length === 0) {
    return textOutput(
      text(
        `草稿检索「${query}」结果为空。当前只查了各章采用版正文。若要连历史版本、蓝图和登记表一起查，请加上 search_scope: "project"；若要包含全部历史版本，请加上 include_all_versions: true。`,
        `Draft search for "${query}" returned no hits. Only adopted chapter drafts were searched. Add search_scope: "project" to include earlier versions, blueprints, and the ledger; add include_all_versions: true to search every draft version.`,
      ),
      { ok: true, empty: true, query, scope: 'drafts', total: 0, hits: [] },
    )
  }

  const lines = [
    text(`### 草稿检索「${query}」（${hits.length} 处）`, `### Draft search "${query}" (${hits.length} hits)`),
    ...hits.map(hit => text(
      `- 第 ${hit.chapterNumber} 章 v${hit.version}（ID ${hit.draftId}${hit.recommended ? ' · 推荐' : ''}）：${hit.excerpt}`,
      `- Chapter ${hit.chapterNumber} v${hit.version} (ID ${hit.draftId}${hit.recommended ? ' · recommended' : ''}): ${hit.excerpt}`,
    )),
  ]
  return textOutput(lines.join('\n'), { ok: true, query, scope: 'drafts', total: hits.length, hits })
}

function requireProjectRoot(text: LanguageText): string {
  const root = capturePiProjectContext()?.rootPath
  if (!root) throw new Error(text(
    missingOpenProjectMessage('zh-CN'),
    missingOpenProjectMessage('en-US'),
  ))
  return root
}

function handleExportBook(ctx: DraftToolContext): ToolOutput {
  const { params, text } = ctx
  const format = params.export_format === 'txt' ? 'txt' : 'md'
  const result = exportAdoptedManuscript(requireProjectRoot(text), format)
  if (result.chapters === 0) {
    return textOutput(
      text(
        '没有可导出的采用版正文。请先确认至少有一章草稿，或用 list_versions 查看各章版本。',
        'No adopted draft text is available to export. Confirm that at least one chapter has a draft, or use list_versions to inspect versions.',
      ),
      { ok: true, empty: true, chapters: 0, files: [] },
    )
  }
  return textOutput(
    text(
      `已导出 ${result.chapters} 章采用版正文到 ${result.directory}。文件：${result.files.join('、')}。未定稿章节也会导出。`,
      `Exported ${result.chapters} adopted chapters to ${result.directory}. Files: ${result.files.join(', ')}. Unfinalized chapters are included.`,
    ),
    { ok: true, ...result },
  )
}

function handleSaveSnapshot(ctx: DraftToolContext): ToolOutput {
  const { text } = ctx
  const result = saveProjectSnapshot(requireProjectRoot(text))
  return textOutput(
    text(
      `已保存项目快照：${result.directory}。内含章节状态、登记表、摘要、线索、知情矩阵和当前采用版正文。`,
      `Saved a project snapshot at ${result.directory}, including chapter status, ledger, summaries, threads, knowledge, and adopted drafts.`,
    ),
    { ok: true, ...result },
  )
}

function handleRestoreSnapshot(ctx: DraftToolContext): ToolOutput {
  const { params, text } = ctx
  const snapshotName = params.snapshot_name?.trim() ?? ''
  if (!snapshotName) {
    const snapshots = listProjectSnapshots(requireProjectRoot(text))
    return textOutput(
      text(
        `restore_snapshot 必须提供 snapshot_name。当前可用快照：${snapshots.join('、') || '无'}。可先 list_snapshots 查看。`,
        `snapshot_name is required for restore_snapshot. Available snapshots: ${snapshots.join(', ') || 'none'}. Call list_snapshots first.`,
      ),
      { ok: false, empty: snapshots.length === 0, snapshots },
    )
  }
  const result = restoreProjectSnapshot(requireProjectRoot(text), snapshotName)
  return textOutput(
    text(
      `已从快照 ${snapshotName} 恢复：草稿 ${result.restoredDrafts} 章，登记 ${result.restoredLedger} 条，摘要 ${result.restoredSummaries} 条，线索 ${result.restoredThreads} 条。定稿章节未覆盖：${result.skippedFinalized.join('、') || '无'}。恢复前已另存当前快照：${result.backupDirectory}。`,
      `Restored snapshot ${snapshotName}: ${result.restoredDrafts} draft chapters, ${result.restoredLedger} ledger entries, ${result.restoredSummaries} summaries, ${result.restoredThreads} threads. Finalized chapters skipped: ${result.skippedFinalized.join(', ') || 'none'}. Current state was snapshotted first at ${result.backupDirectory}.`,
    ),
    { ok: true, snapshotName, ...result },
  )
}

function handleListSnapshots(ctx: DraftToolContext): ToolOutput {
  const { text } = ctx
  const snapshots = listProjectSnapshots(requireProjectRoot(text))
  if (snapshots.length === 0) {
    return textOutput(
      text(
        '当前没有本地快照。可用 save_snapshot 保存一个时间点，之后再用 list_snapshots 查看。',
        'There are no local snapshots yet. Use save_snapshot to keep a point-in-time copy, then list_snapshots to review them.',
      ),
      { ok: true, empty: true, snapshots: [] },
    )
  }
  return textOutput(
    text(`### 本地快照（${snapshots.length} 个）\n${snapshots.map(name => `- ${name}`).join('\n')}`, `### Local snapshots (${snapshots.length})\n${snapshots.map(name => `- ${name}`).join('\n')}`),
    { ok: true, snapshots },
  )
}

function handleMarkRecommended(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text } = ctx
  const drafts = DraftRepository.listByChapter(chapterNumber)
  const target = params.draft_id
    ? DraftRepository.getMeta(params.draft_id)
    : params.version
      ? drafts.find(draft => draft.version === params.version)
      : DraftRepository.getLatestByChapter(chapterNumber)
  if (!target || target.chapterNumber !== chapterNumber) {
    throw new Error(text(
      `未找到要标记为推荐的草稿。第 ${chapterNumber} 章请求 draft_id=${params.draft_id ?? '无'}、version=${params.version ?? '无'}。当前可用版本：${drafts.map(draft => `v${draft.version}(ID ${draft.id})`).join('、') || '无'}。`,
      `Could not find the draft to mark as recommended for chapter ${chapterNumber}. Requested draft_id=${params.draft_id ?? 'none'}, version=${params.version ?? 'none'}. Available versions: ${drafts.map(draft => `v${draft.version} (ID ${draft.id})`).join(', ') || 'none'}.`,
    ))
  }
  const updated = DraftRepository.markRecommended(target.id)
  if (params.change_summary?.trim()) {
    DraftRepository.updateChangeSummary(updated.id, params.change_summary)
  }
  return textOutput(
    text(
      `已将第 ${chapterNumber} 章 Draft v${updated.version} 标为当前推荐版本。`,
      `Marked chapter ${chapterNumber} draft v${updated.version} as the recommended version.`,
    ),
    { chapterNumber, draftId: updated.id, version: updated.version, recommended: true },
  )
}

function revisionStatusLabel(status: string, isEn: boolean): string {
  if (status === 'pending') return isEn ? 'Pending merge' : '待合并'
  if (status === 'merged') return isEn ? 'Merged' : '已合并'
  if (status === 'discarded') return isEn ? 'Discarded' : '已丢弃'
  return status
}

function revisionTypeLabel(type: string, isEn: boolean): string {
  if (type === 'review-fix') return isEn ? 'From confirmed review' : '按审稿修稿'
  if (type === 'refine') return isEn ? 'Direct revision' : '直接修稿'
  return type
}

function handleListRevisions(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text, isEn } = ctx
  const drafts = DraftRepository.listByChapter(chapterNumber)
  if (drafts.length === 0) {
    return textOutput(
      text(
        `第 ${chapterNumber} 章暂无任何草稿记录，也没有修稿记录。`,
        `Chapter ${chapterNumber} has no drafts and no revisions.`,
      ),
      { chapterNumber, totalRevisions: 0, revisions: [] },
    )
  }

  const targetMeta = resolveListedDraft(chapterNumber, params, drafts)
  if (!targetMeta) {
    throw new Error(text(
      `未找到第 ${chapterNumber} 章对应的草稿版本。当前可用版本：${joinAvailableValues(DraftRepository.listByChapter(chapterNumber).map(draft => `v${draft.version}(ID ${draft.id})`), 'zh-CN')}。`,
      `Could not find a draft version for chapter ${chapterNumber}. Available versions: ${joinAvailableValues(DraftRepository.listByChapter(chapterNumber).map(draft => `v${draft.version} (ID ${draft.id})`), 'en-US')}.`,
    ))
  }

  const revisions = RevisionRepository.listByDraft(targetMeta.id)
  if (revisions.length === 0) {
    return textOutput(
      text(
        `第 ${chapterNumber} 章 Draft v${targetMeta.version}（ID ${targetMeta.id}）暂无修稿记录。修稿会由「按确认意见修稿」产生；当前没有待合并的修订。`,
        `Chapter ${chapterNumber} draft v${targetMeta.version} (ID ${targetMeta.id}) has no revisions. Revisions come from the confirmed-review revision flow; nothing is pending merge.`,
      ),
      { chapterNumber, draftId: targetMeta.id, version: targetMeta.version, totalRevisions: 0, pending: 0, revisions: [] },
    )
  }

  const pending = revisions.filter(revision => revision.status === 'pending')
  const lines: string[] = [
    text(
      `### 第 ${chapterNumber} 章 Draft v${targetMeta.version} 的修稿记录（共 ${revisions.length} 份，待合并 ${pending.length} 份）\n`,
      `### Revisions of Chapter ${chapterNumber} draft v${targetMeta.version} (${revisions.length} total, ${pending.length} pending)\n`,
    ),
  ]
  for (const revision of revisions) {
    const reviewRef = revision.reviewSourceId !== null ? text(` · 来源确认快照 #${revision.reviewSourceId}`, ` · confirmed snapshot #${revision.reviewSourceId}`) : ''
    const mergedRef = revision.mergedToDraftId !== null ? text(` · 已并入草稿 #${revision.mergedToDraftId}`, ` · merged into draft #${revision.mergedToDraftId}`) : ''
    lines.push(text(
      `- 修稿 #${revision.revisionIndex}（ID ${revision.id}）· ${revisionStatusLabel(revision.status, isEn)} · ${revisionTypeLabel(revision.revisionType, isEn)} · ${revision.wordCount} 字 · 创建于 ${revision.createdAt}${reviewRef}${mergedRef}`,
      `- Revision #${revision.revisionIndex} (ID ${revision.id}) · ${revisionStatusLabel(revision.status, isEn)} · ${revisionTypeLabel(revision.revisionType, isEn)} · ${revision.wordCount} words · created ${revision.createdAt}${reviewRef}${mergedRef}`,
    ))
    if (revision.userPrompt.trim()) {
      lines.push(text(`  作者附加要求：${revision.userPrompt.trim()}`, `  Author guidance: ${revision.userPrompt.trim()}`))
    }
  }
  lines.push('')
  lines.push(text(
    '待合并的修稿只存在于草稿的合并视图里；读取正文用 action: "read_revision" 并传入 revision_id。',
    'Pending revisions live in the draft merge view. Read a revision body with action: "read_revision" and its revision_id.',
  ))

  return textOutput(lines.join('\n'), {
    chapterNumber,
    draftId: targetMeta.id,
    version: targetMeta.version,
    totalRevisions: revisions.length,
    pending: pending.length,
    revisions: revisions.map(revision => ({
      id: revision.id,
      revisionIndex: revision.revisionIndex,
      revisionType: revision.revisionType,
      status: revision.status,
      reviewSourceId: revision.reviewSourceId,
      mergedToDraftId: revision.mergedToDraftId,
      wordCount: revision.wordCount,
      createdAt: revision.createdAt,
    })),
  })
}

function handleReadRevision(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text, isEn } = ctx
  const revisionId = params.revision_id
  if (!Number.isInteger(revisionId) || (revisionId ?? 0) < 1) {
    throw new Error(text('read_revision 需要正整数 revision_id，可先用 list_revisions 获取', 'read_revision requires a positive revision_id; get it from list_revisions first'))
  }

  const revision = RevisionRepository.getFull(revisionId!)
  if (!revision) {
    throw new Error(text(
      `未找到修稿记录 #${revisionId}。`,
      `Revision #${revisionId} was not found.`,
    ))
  }
  const baseDraft = DraftRepository.getMeta(revision.baseDraftId)
  if (!baseDraft || baseDraft.chapterNumber !== chapterNumber) {
    throw new Error(text(
      `修稿记录 #${revisionId} 不属于第 ${chapterNumber} 章。`,
      `Revision #${revisionId} does not belong to Chapter ${chapterNumber}.`,
    ))
  }

  const lines: string[] = [
    text(
      `### 修稿 #${revision.revisionIndex}（ID ${revision.id}）· ${revisionStatusLabel(revision.status, isEn)} · ${revisionTypeLabel(revision.revisionType, isEn)}`,
      `### Revision #${revision.revisionIndex} (ID ${revision.id}) · ${revisionStatusLabel(revision.status, isEn)} · ${revisionTypeLabel(revision.revisionType, isEn)}`,
    ),
    text(
      `基准草稿：Draft v${baseDraft.version}（ID ${baseDraft.id}）· ${revision.wordCount} 字 · 创建于 ${revision.createdAt}`,
      `Base draft: v${baseDraft.version} (ID ${baseDraft.id}) · ${revision.wordCount} words · created ${revision.createdAt}`,
    ),
  ]
  if (revision.reviewSourceId !== null) {
    lines.push(text(`来源确认快照：审核记录 #${revision.reviewSourceId}`, `Confirmed review snapshot: review #${revision.reviewSourceId}`))
  }
  if (revision.userPrompt.trim()) {
    lines.push(text(`作者附加要求：${revision.userPrompt.trim()}`, `Author guidance: ${revision.userPrompt.trim()}`))
  }
  lines.push('')
  lines.push('```')
  lines.push(revision.content)
  lines.push('```')

  return textOutput(lines.join('\n'), {
    chapterNumber,
    revisionId: revision.id,
    baseDraftId: revision.baseDraftId,
    revisionIndex: revision.revisionIndex,
    revisionType: revision.revisionType,
    status: revision.status,
    reviewSourceId: revision.reviewSourceId,
    mergedToDraftId: revision.mergedToDraftId,
    wordCount: revision.wordCount,
    content: revision.content,
  })
}

function handleListAnnotations(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text } = ctx
  const allDrafts = DraftRepository.listByChapter(chapterNumber)
  if (allDrafts.length === 0) {
    return textOutput(
      text(
        `第 ${chapterNumber} 章暂无任何草稿记录。`,
        `Chapter ${chapterNumber} currently has no drafts.`,
      ),
      { chapterNumber, totalAnnotations: 0, annotations: [] },
    )
  }

  const targetMeta = resolveListedDraft(chapterNumber, params, allDrafts)
  if (!targetMeta) {
    throw new Error(text(
      `未找到第 ${chapterNumber} 章对应的草稿版本。当前可用版本：${joinAvailableValues(DraftRepository.listByChapter(chapterNumber).map(draft => `v${draft.version}(ID ${draft.id})`), 'zh-CN')}。`,
      `Could not find a draft version for chapter ${chapterNumber}. Available versions: ${joinAvailableValues(DraftRepository.listByChapter(chapterNumber).map(draft => `v${draft.version} (ID ${draft.id})`), 'en-US')}.`,
    ))
  }

  const includeResolved = params.include_resolved === true
  const annotations = DraftAnnotationRepository.list(targetMeta.id, { includeResolved })
  if (annotations.length === 0) {
    return textOutput(
      text(
        `第 ${chapterNumber} 章（Draft v${targetMeta.version}）目前暂无作者划词标注意见。`,
        `Chapter ${chapterNumber} (Draft v${targetMeta.version}) currently has no author annotations.`,
      ),
      { chapterNumber, draftId: targetMeta.id, version: targetMeta.version, totalAnnotations: 0, annotations: [] },
    )
  }

  const lines: string[] = [
    text(
      `### 第 ${chapterNumber} 章作者划词标注清单（Draft v${targetMeta.version} · 共 ${annotations.length} 处修改意见${includeResolved ? '，含已解决' : ''}）：\n`,
      `### Author Passage Notes for Chapter ${chapterNumber} (Draft v${targetMeta.version} · ${annotations.length} notes${includeResolved ? ', including resolved' : ''}):\n`,
    ),
  ]
  annotations.forEach(function (item, index) {
    lines.push(formatAnnotationLine(item, index, text))
  })
  lines.push(
    text(
      `\n（修改提示：可直接调用 action: "replace_excerpt"，将上述「原文选区」作为 old_text，输入修改后的 new_text 完成针对性润色替换）`,
      `\n(Tip: Call action: "replace_excerpt" using the original quote as old_text to apply targeted changes)`,
    ),
  )

  return textOutput(lines.join('\n'), {
    chapterNumber,
    draftId: targetMeta.id,
    version: targetMeta.version,
    totalAnnotations: annotations.length,
    annotations: annotationSummaries(annotations),
  })
}

async function handleReplaceExcerpt(ctx: DraftToolContext): Promise<ToolOutput> {
  const { chapterNumber, params, text, rendererAction } = ctx
  const replacements = params.replacements
  const hasBatch = Array.isArray(replacements) && replacements.length > 0
  const oldText = params.old_text ?? ''
  const newText = params.new_text ?? ''

  if (!hasBatch && !oldText) {
    throw new Error(text(
      '缺少要替换的原文 old_text 或 replacements 批量列表。',
      'old_text or replacements list is required for replace_excerpt.',
    ))
  }

  if (hasBatch) {
    for (let i = 0; i < replacements.length; i++) {
      const item = replacements[i]
      if (!item.old_text || !item.old_text.trim()) {
        throw new Error(text(
          `第 ${i + 1} 项要替换的原文 old_text 不能为空。`,
          `Item ${i + 1} old_text cannot be empty.`,
        ))
      }
      if (item.old_text.length > MAX_DRAFT_EXCERPT_CHARS || (item.new_text && item.new_text.length > MAX_DRAFT_EXCERPT_CHARS)) {
        throw new Error(text(
          `第 ${i + 1} 项替换片段过长（单处最多 ${MAX_DRAFT_EXCERPT_CHARS} 字）`,
          `Item ${i + 1} excerpt is too long (max ${MAX_DRAFT_EXCERPT_CHARS} characters)`,
        ))
      }
    }
  } else if (oldText.length > MAX_DRAFT_EXCERPT_CHARS || newText.length > MAX_DRAFT_EXCERPT_CHARS) {
    throw new Error(text(
      `替换片段过长（最多 ${MAX_DRAFT_EXCERPT_CHARS} 字）`,
      `The excerpt is too long (max ${MAX_DRAFT_EXCERPT_CHARS} characters)`,
    ))
  }

  const outcome = await rendererAction({
    type: 'replace_draft_excerpt',
    chapterNumber,
    oldText: hasBatch ? undefined : oldText,
    newText: hasBatch ? undefined : newText,
    replacements: hasBatch ? replacements : undefined,
    draftId: params.draft_id,
  })

  if (!outcome || !outcome.ok) {
    const rendererError = outcome && 'error' in outcome && outcome.error
      ? String(outcome.error)
      : text(
        `渲染层没有返回失败原因。chapter_number=${chapterNumber}，draft_id=${params.draft_id ?? '无'}。`,
        `The renderer returned no failure reason. chapter_number=${chapterNumber}, draft_id=${params.draft_id ?? 'none'}.`,
      )
    throw new Error(rendererError)
  }

  if (params.change_summary?.trim()) {
    const latest = params.draft_id
      ? DraftRepository.getMeta(params.draft_id)
      : DraftRepository.getLatestByChapter(chapterNumber)
    if (latest) DraftRepository.updateChangeSummary(latest.id, params.change_summary)
  }

  return textOutput(outcome.summary, {
    chapterNumber,
    batchCount: hasBatch ? replacements.length : 1,
  })
}

async function handleResolveAnnotation(ctx: DraftToolContext): Promise<ToolOutput> {
  const { chapterNumber, params, text, rendererAction } = ctx
  const allDrafts = DraftRepository.listByChapter(chapterNumber)
  if (allDrafts.length === 0) {
    throw new Error(text(
      `第 ${chapterNumber} 章暂无草稿。当前有草稿的章节：${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'zh-CN')}。`,
      `No draft found for chapter ${chapterNumber}. Chapters that currently have drafts: ${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'en-US')}.`,
    ))
  }

  const targetMeta = params.draft_id
    ? DraftRepository.getMeta(params.draft_id)
    : DraftRepository.getLatestByChapter(chapterNumber)
  if (!targetMeta) {
    throw new Error(text(
      `未找到第 ${chapterNumber} 章对应的草稿。当前有草稿的章节：${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'zh-CN')}。`,
      `Could not find draft for chapter ${chapterNumber}. Chapters that currently have drafts: ${joinAvailableValues([...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b), 'en-US')}.`,
    ))
  }
  if (!params.resolve_all && !params.annotation_id) {
    throw new Error(text(
      'resolve_annotation 必须提供 annotation_id 或 resolve_all: true。',
      'annotation_id or resolve_all: true is required for resolve_annotation.',
    ))
  }

  let resolvedCount = 0
  if (params.resolve_all) {
    resolvedCount = DraftAnnotationRepository.resolve(targetMeta.id, 'all')
  } else if (params.annotation_id) {
    resolvedCount = DraftAnnotationRepository.resolve(targetMeta.id, [params.annotation_id])
  }

  await syncDraftContent(rendererAction, chapterNumber, targetMeta.id, '', false)

  return textOutput(
    text(
      `已成功将第 ${chapterNumber} 章（Draft v${targetMeta.version}）的 ${resolvedCount} 处作者批注标记为已解决并归档。\n下次调用 read 或 list_annotations 时将不再展示已解决项。`,
      `Successfully resolved ${resolvedCount} annotation(s) for chapter ${chapterNumber} (Draft v${targetMeta.version}).`,
    ),
    { chapterNumber, draftId: targetMeta.id, resolvedCount },
  )
}

async function handleDelete(ctx: DraftToolContext): Promise<ToolOutput> {
  const { chapterNumber, params, text, rendererAction } = ctx
  const draftId = params.draft_id
  if (!draftId) {
    throw new Error(text('删除草稿必须指定 draft_id。可先使用 action: "list_versions" 查询草稿 ID。', 'draft_id is required for delete. Use action: "list_versions" first.'))
  }

  const meta = DraftRepository.getMeta(draftId)
  if (!meta) {
    throw new Error(text(
      `未找到 ID 为 ${draftId} 的草稿。`,
      `Draft with ID ${draftId} not found.`,
    ))
  }
  if (meta.chapterNumber !== chapterNumber) {
    throw new Error(text(
      `草稿 ID ${draftId} 属于第 ${meta.chapterNumber} 章，与请求的第 ${chapterNumber} 章不符`,
      `Draft ID ${draftId} belongs to chapter ${meta.chapterNumber}, not chapter ${chapterNumber}`,
    ))
  }
  if (meta.status === 'finalized') {
    throw new Error(text(
      '已定稿草稿为不可变最终事实，严禁删除。',
      'Finalized drafts are immutable and cannot be deleted.',
    ))
  }

  DraftRepository.delete(draftId)
  await syncDraftContent(rendererAction, chapterNumber, draftId, '', false)

  return textOutput(
    text(
      `已成功删除第 ${chapterNumber} 章的草稿（Draft v${meta.version}, ID: ${draftId}）。`,
      `Deleted draft v${meta.version} (ID: ${draftId}) of chapter ${chapterNumber}.`,
    ),
    { chapterNumber, deletedId: draftId, version: meta.version },
  )
}

async function handleWrite(ctx: DraftToolContext): Promise<ToolOutput> {
  const { chapterNumber, params, text, rendererAction } = ctx
  const content = (params.content || '').trim()
  if (!content) {
    throw new Error(text(
      '写入草稿必须提供非空正文 content。',
      'content is required for write.',
    ))
  }

  const wordCount = countDraftUnits(content)
  const existingDrafts = DraftRepository.listByChapter(chapterNumber)
  const mode = params.mode || 'new_version'

  if (mode === 'overwrite' && existingDrafts.length > 0) {
    const targetMeta = params.draft_id
      ? DraftRepository.getMeta(params.draft_id)
      : DraftRepository.getLatestByChapter(chapterNumber)
    if (!targetMeta) {
      throw new Error(text(
        `未找到要覆盖的草稿版本。第 ${chapterNumber} 章请求 draft_id=${params.draft_id ?? '无'}。当前可用版本：${joinAvailableValues(existingDrafts.map(draft => `v${draft.version}(ID ${draft.id})`), 'zh-CN')}。`,
        `No draft found to overwrite for chapter ${chapterNumber}. Requested draft_id=${params.draft_id ?? 'none'}. Available versions: ${joinAvailableValues(existingDrafts.map(draft => `v${draft.version} (ID ${draft.id})`), 'en-US')}.`,
      ))
    }
    if (targetMeta.status === 'finalized') {
      throw new Error(text(
        `第 ${chapterNumber} 章 Draft v${targetMeta.version} 已经定稿锁定，严禁覆盖修改。\n如需重写该章，请使用 mode: "new_version" 生成新版草稿，或者在界面中解除定稿。`,
        `Chapter ${chapterNumber} draft v${targetMeta.version} is finalized and locked. Use mode: "new_version" instead.`,
      ))
    }

    if (params.change_summary !== undefined) {
      DraftRepository.updateContent(targetMeta.id, content, wordCount, params.change_summary)
    } else {
      DraftRepository.updateContent(targetMeta.id, content, wordCount)
    }
    DraftAnnotationRepository.replace(targetMeta.id, [])
    await syncDraftContent(rendererAction, chapterNumber, targetMeta.id, content, false)

    return textOutput(
      text(
        `已成功全量更新第 ${chapterNumber} 章草稿（Draft v${targetMeta.version}，共 ${wordCount} 字）。正文编辑器与草稿箱已即时同步。`,
        `Successfully updated chapter ${chapterNumber} draft v${targetMeta.version} (${wordCount} words).`,
      ),
      { chapterNumber, draftId: targetMeta.id, version: targetMeta.version, wordCount, mode: 'overwrite' },
    )
  }

  const source = existingDrafts.length > 0 ? 'rewrite' : 'write'
  const newDraftId = DraftRepository.create({
    chapterNumber,
    source,
    content,
    wordCount,
    changeSummary: params.change_summary,
  })
  const newMeta = DraftRepository.getMeta(newDraftId)
  const newVersion = newMeta?.version ?? (existingDrafts.length + 1)
  await syncDraftContent(rendererAction, chapterNumber, newDraftId, content, true)

  return textOutput(
    text(
      `已成功为第 ${chapterNumber} 章生成新草稿（Draft v${newVersion}，共 ${wordCount} 字，ID: ${newDraftId}）。\n草稿已入库并在草稿箱中就绪。`,
      `Successfully created new draft v${newVersion} for chapter ${chapterNumber} (${wordCount} words, ID: ${newDraftId}).`,
    ),
    { chapterNumber, draftId: newDraftId, version: newVersion, wordCount, mode: 'new_version' },
  )
}

function handleRead(ctx: DraftToolContext): ToolOutput {
  const { chapterNumber, params, text, isEn } = ctx
  const allDrafts = DraftRepository.listByChapter(chapterNumber)
  if (allDrafts.length === 0) {
    throw new Error(text(
      `第 ${chapterNumber} 章暂无任何草稿。建议调用 manage_drafts (action: "write") 为该章撰写首版正文。`,
      `No draft found for chapter ${chapterNumber}. Use manage_drafts (action: "write") to create one.`,
    ))
  }

  const targetMeta = resolveReadDraft(chapterNumber, allDrafts, params, text)
  const fullDraft = DraftRepository.getFull(targetMeta.id)
  if (!fullDraft) {
    throw new Error(text(
      `读取草稿正文失败：第 ${chapterNumber} 章 Draft v${targetMeta.version}（ID ${targetMeta.id}）的记录在读取元数据后消失。`,
      `Could not read draft content: Chapter ${chapterNumber} Draft v${targetMeta.version} (ID ${targetMeta.id}) disappeared after its metadata was read.`,
    ))
  }

  const lines = fullDraft.content.split('\n')
  const totalLines = lines.length
  const offset = params.offset ?? 1
  const limit = params.limit ?? 200
  const startIdx = Math.max(0, offset - 1)
  const endIdx = Math.min(totalLines, startIdx + limit)
  const visibleLines = lines.slice(startIdx, endIdx)
  const formatted = visibleLines.map(function (line, idx) {
    const lineNo = startIdx + idx + 1
    return `${String(lineNo).padStart(4, ' ')} | ${line}`
  }).join('\n')

  const statusLabel = formatDraftStatus(targetMeta.status, isEn)
  const adopted = DraftRepository.getAdoptedByChapter(chapterNumber)
  const adoptedNote = adopted && adopted.id === targetMeta.id
    ? (isEn ? ' · adopted' : ' · 当前采用')
    : ''
  const header = text(
    `### 第 ${chapterNumber} 章正文草稿（Draft v${targetMeta.version} · 状态: ${statusLabel}${adoptedNote} · 共 ${targetMeta.wordCount} 字 · 展示行 ${startIdx + 1}–${endIdx} / 总 ${totalLines} 行）：\n\n`,
    `### Chapter ${chapterNumber} Draft (v${targetMeta.version} · Status: ${statusLabel}${adoptedNote} · ${targetMeta.wordCount} words · Lines ${startIdx + 1}–${endIdx} of ${totalLines}):\n\n`,
  )

  const annotations = DraftAnnotationRepository.list(targetMeta.id)
  let annotationsSection = ''
  if (annotations.length > 0) {
    const annotationLines = annotations.map(function (item, idx) {
      return formatAnnotationLine(item, idx, text)
    })
    annotationsSection = text(
      `### 本章作者划词标注（修改意见 · 共 ${annotations.length} 处）：\n${annotationLines.join('\n')}\n（提示：可直接调用 action: "replace_excerpt" 传入上述原文进行定向修改）\n\n---\n\n`,
      `### Author Passage Notes (${annotations.length} notes):\n${annotationLines.join('\n')}\n(Tip: Call action: "replace_excerpt" with the original quote to apply changes)\n\n---\n\n`,
    )
  }

  return textOutput(header + annotationsSection + formatted, {
    chapterNumber,
    draftId: targetMeta.id,
    version: targetMeta.version,
    status: targetMeta.status,
    wordCount: targetMeta.wordCount,
    totalLines,
    offset: startIdx + 1,
    limit: visibleLines.length,
    annotationsCount: annotations.length,
    annotations: annotationSummaries(annotations),
  })
}

/** 判定某次 manage_drafts 调用是否为写入操作。 */
export function isManageDraftsWrite(params: Record<string, unknown>): boolean {
  const rawAction = String(params.action || 'read').toLowerCase().trim()
  const action = resolveDraftAction(rawAction)
  return action === 'write' || action === 'replace_excerpt' || action === 'delete' || action === 'mark_recommended' || action === 'export_book' || action === 'save_snapshot' || action === 'restore_snapshot'
}

export interface ManageDraftsToolOptions {
  /** 审稿助手等只读角色：只允许读取，写入动作在工具层直接拒绝。 */
  readOnly?: boolean
}

export function createManageDraftsTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
  options: ManageDraftsToolOptions = {},
): AgentTool<typeof Schema> {
  const isEn = language === 'en-US'
  function text(zhCN: string, enUS: string): string {
    return writingLanguageText(language, zhCN, enUS)
  }

  const description = options.readOnly
    ? (isEn
        ? 'Read-only Chapter Draft Tool: read draft bodies with pending author annotations, list and compare versions, and search manuscript drafts across chapters. This assistant cannot modify drafts.'
        : '只读草稿工具：读取草稿正文（含待处理的作者划词批注）、查看和对比版本，并跨章检索草稿正文。本助手不能修改草稿。')
    : (isEn
        ? 'All-in-one Chapter Draft Tool: read drafts with active author annotations; batch or single replace passages; write or rewrite complete drafts with a change_summary; compare versions; search manuscript drafts across chapters; mark the recommended version; resolve annotations; and delete unfinalized drafts. When the author asks to draft, rewrite, or address passage annotations, use this tool.'
        : '全功能草稿中枢工具：支持读取草稿正文及待处理批注；支持单处或批量精准替换；支持新建或重写草稿并附带 change_summary；支持版本对比、跨章检索草稿、标记当前推荐版本、归档批注与安全删除未定稿草稿。作者要求撰写或重写正文、或按划词批注修改时，使用本工具。')

  return {
    name: 'manage_drafts',
    label: 'Manage Drafts',
    description,
    parameters: Schema,
    isWriteOperation: isManageDraftsWrite,
    execute: async function execute(_id, params): Promise<ToolOutput> {
      requireOpenProject(text)

      if (options.readOnly) {
        const action = resolveDraftAction(String(params.action || 'read').toLowerCase().trim())
        if (
          action !== 'read'
          && action !== 'list_versions'
          && action !== 'compare'
          && action !== 'search'
          && action !== 'export_book'
          && action !== 'save_snapshot'
          && action !== 'list_snapshots'
          && action !== 'list_revisions'
          && action !== 'read_revision'
          && action !== 'list_annotations'
        ) {
          throw new Error(text(
            '当前助手仅有只读草稿权限，不能直接修改草稿；请只使用 read / list_versions / compare / search / export_book / save_snapshot / list_snapshots / list_revisions / read_revision / list_annotations（写稿或改稿请委派写作助手）。',
            'This assistant has read-only access to drafts and cannot modify them. Use read, list_versions, compare, search, export_book, save_snapshot, list_snapshots, list_revisions, read_revision, or list_annotations only (delegate prose writing or revisions to the writing assistant).',
          ))
        }
      }

      const action = resolveDraftAction(String(params.action || 'read').toLowerCase().trim())
      if (action === 'search' || action === 'export_book' || action === 'save_snapshot' || action === 'list_snapshots' || action === 'restore_snapshot') {
        const ctx: DraftToolContext = {
          text,
          isEn,
          rendererAction,
          chapterNumber: params.chapter_number ?? 0,
          params,
        }
        if (action === 'search') return handleSearch(ctx)
        if (action === 'export_book') return handleExportBook(ctx)
        if (action === 'save_snapshot') return handleSaveSnapshot(ctx)
        if (action === 'restore_snapshot') return handleRestoreSnapshot(ctx)
        return handleListSnapshots(ctx)
      }

      const chapterNumber = params.chapter_number
      if (!Number.isInteger(chapterNumber) || (chapterNumber ?? 0) < 1) {
        throw new Error(text(
          `chapter_number 必须是从 1 开始的正整数，实际收到 ${String(params.chapter_number)}。`,
          `chapter_number must be an integer starting at 1; received ${String(params.chapter_number)}.`,
        ))
      }

      const ctx: DraftToolContext = {
        text,
        isEn,
        rendererAction,
        chapterNumber: chapterNumber!,
        params,
      }

      switch (action) {
        case 'list_versions':
          return handleListVersions(ctx)
        case 'compare':
          return handleCompare(ctx)
        case 'mark_recommended':
          return handleMarkRecommended(ctx)
        case 'list_revisions':
          return handleListRevisions(ctx)
        case 'read_revision':
          return handleReadRevision(ctx)
        case 'list_annotations':
          return handleListAnnotations(ctx)
        case 'replace_excerpt':
          return handleReplaceExcerpt(ctx)
        case 'resolve_annotation':
          return handleResolveAnnotation(ctx)
        case 'delete':
          return handleDelete(ctx)
        case 'write':
          return handleWrite(ctx)
        default:
          return handleRead(ctx)
      }
    },
  }
}
