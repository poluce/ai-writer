import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { knowledgeBaseLoader } from '../../services/knowledge-base-loader'
import { capturePiProjectContext } from '../project-context'
import { getEmbeddingConfig } from '../../services/embedding-config'
import {
  STORY_LEDGER_CATEGORIES,
  StoryLedgerRepository,
} from '../../repositories/story-ledger-repository'
import { isProjectDatabaseOpen } from '../../database-lifecycle'
import { checkLedgerAgainstProject, seedProjectRecords } from './project-record-ops'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import { describeUnexpectedToolValue, isKnowledgeBaseUnavailable } from './tool-outcome'

export const MANAGE_KNOWLEDGE_BASE_ACTIONS = [
  'search',
  'list',
  'add_text',
  'delete',
  'stats',
  'list_ledger',
  'read_ledger',
  'append_ledger',
  'list_summaries',
  'write_summary',
  'check_ledger',
  'seed_records',
  'commit_seed',
] as const

export type ManageKnowledgeBaseAction = typeof MANAGE_KNOWLEDGE_BASE_ACTIONS[number]

type LanguageText = (zhCN: string, enUS: string) => string

type ManageKnowledgeBaseParams = {
  action?: ManageKnowledgeBaseAction
  query?: string
  top_k?: number
  file_name?: string
  text?: string
  doc_id?: string
  category?: string
  entry_key?: string
  title?: string
  value?: string
  chapter_number?: number
  draft_id?: number
  evidence?: string
  note?: string
  summary?: string
  commit?: boolean
  ledger_entries?: Array<{
    category?: string
    entry_key?: string
    title?: string
    value?: string
    chapter_number?: number
    evidence?: string
  }>
  summaries?: Array<{ chapter_number?: number; summary?: string }>
}

type ToolOutput = {
  content: Array<{ type: 'text'; text: string }>
  details: unknown
}

const Schema = Type.Object({
  action: Type.Optional(StringEnum(MANAGE_KNOWLEDGE_BASE_ACTIONS, {
    description: '知识库操作类型：' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.' +
      '.',
  })),
  query: Type.Optional(Type.String({
    description: '搜索词或检索问题（search 专用，如 "2000年微软组织架构"）',
  })),
  top_k: Type.Optional(Type.Number({
    description: '搜索返回的最大片段数（默认 5）',
  })),
  file_name: Type.Optional(Type.String({
    description: '文档名称或标题（add_text 必填，如 "千禧年互联网科技史考据.md"；delete 可选作为匹配）',
  })),
  text: Type.Optional(Type.String({
    description: '要存入知识库的参考资料正文或 Markdown 文本（add_text 必填）',
  })),
  doc_id: Type.Optional(Type.String({
    description: '要删除的目标文档 ID（delete 专用）',
  })),
  category: Type.Optional(StringEnum(STORY_LEDGER_CATEGORIES, {
    description: '登记分类：hardware / milestone / organization / money / timeline / other',
  })),
  entry_key: Type.Optional(Type.String({ description: '登记标识，例如 pentium3_clock、ocr_accuracy' })),
  title: Type.Optional(Type.String({ description: '登记标题，例如 奔腾III主频' })),
  value: Type.Optional(Type.String({ description: '当前登记值，例如 733MHz' })),
  chapter_number: Type.Optional(Type.Integer({ minimum: 1, description: '该登记或摘要对应的章节号' })),
  commit: Type.Optional(Type.Boolean({ description: 'seed_records 是否直接落盘。默认 false，只返回待确认草稿。' })),
  ledger_entries: Type.Optional(Type.Array(Type.Object({
    category: Type.Optional(Type.String()),
    entry_key: Type.Optional(Type.String()),
    title: Type.Optional(Type.String()),
    value: Type.Optional(Type.String()),
    chapter_number: Type.Optional(Type.Integer({ minimum: 1 })),
    evidence: Type.Optional(Type.String()),
  }), { description: 'commit_seed 要写入的登记候选' })),
  summaries: Type.Optional(Type.Array(Type.Object({
    chapter_number: Type.Optional(Type.Integer({ minimum: 1 })),
    summary: Type.Optional(Type.String()),
  }), { description: 'commit_seed 要写入的摘要候选' })),
  draft_id: Type.Optional(Type.Integer({ minimum: 1, description: '依据的草稿 ID' })),
  evidence: Type.Optional(Type.String({ description: '正文或蓝图中的依据摘录' })),
  note: Type.Optional(Type.String({ description: '补充说明' })),
  summary: Type.Optional(Type.String({ description: '某章 3-5 句滚动摘要：谁做了什么、付出了什么、哪条线动了' })),
})

function ensureTextFileName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.endsWith('.md') || trimmed.endsWith('.txt')) {
    return trimmed
  }
  return `${trimmed}.md`
}

function extractErrorMessage(result: unknown): string {
  if (isKnowledgeBaseUnavailable(result)) {
    return 'KNOWLEDGE_BASE_NATIVE_UNAVAILABLE'
  }
  if (result && typeof result === 'object' && 'error' in result && result.error) {
    return String(result.error)
  }
  return describeUnexpectedToolValue(result)
}

function knowledgeBaseCallFailure(
  zhAction: string,
  enAction: string,
  result: unknown,
  text: LanguageText,
): string {
  if (isKnowledgeBaseUnavailable(result)) {
    return text(
      `${zhAction}失败：知识库原生模块不可用（KNOWLEDGE_BASE_NATIVE_UNAVAILABLE）。`,
      `${enAction} failed: the native knowledge-base module is unavailable (KNOWLEDGE_BASE_NATIVE_UNAVAILABLE).`,
    )
  }
  return text(
    `${zhAction}失败：没有返回可用结果，实际返回 ${describeUnexpectedToolValue(result)}。`,
    `${enAction} failed: no usable result was returned, got ${describeUnexpectedToolValue(result)}.`,
  )
}

function formatVectorStatus(dimension: number, text: LanguageText): string {
  if (dimension > 0) {
    return text(`已启用（维度: ${dimension}）`, `Enabled (dimension: ${dimension})`)
  }
  return text('未配置（当前为 BM25 全文检索模式）', 'Not configured (currently in BM25 FTS mode)')
}

function textOutput(body: string, details: unknown): ToolOutput {
  return {
    content: [{ type: 'text', text: body }],
    details,
  }
}

function requireProjectPath(text: LanguageText): string {
  const projectPath = capturePiProjectContext()?.rootPath
  if (!projectPath) {
    throw new Error(text(
      '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
      'No novel project is currently open: capturePiProjectContext() returned no project session.',
    ))
  }
  return projectPath
}

function resolveAction(params: ManageKnowledgeBaseParams): ManageKnowledgeBaseAction {
  if (params.action) return params.action
  if (params.query) return 'search'
  if (params.summary && params.chapter_number) return 'write_summary'
  if (params.entry_key && params.value) return 'append_ledger'
  if (params.text || params.file_name) return 'add_text'
  return 'list'
}

function requireOpenLedger(text: LanguageText): void {
  if (!isProjectDatabaseOpen()) {
    throw new Error(text(
      '项目数据库未初始化：isProjectDatabaseOpen() 为 false。',
      'Project database is not initialized: isProjectDatabaseOpen() is false.',
    ))
  }
}

function handleListLedger(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const entries = StoryLedgerRepository.list({ category: params.category, query: params.query })
  if (entries.length === 0) {
    return textOutput(
      text('设定与参数登记表还是空的。可用 append_ledger 按章追加硬件、里程碑、组织、金额或时间线。', 'The setting ledger is empty. Use append_ledger to record hardware, milestones, organizations, money, or timeline facts.'),
      { total: 0, entries: [] },
    )
  }
  const lines = [
    text(`### 设定与参数登记（${entries.length} 条）`, `### Setting ledger (${entries.length})`),
    ...entries.map(entry => text(
      `- [${entry.category}] ${entry.entryKey} · ${entry.title} = ${entry.currentValue}${entry.chapterNumber ? ` · 第${entry.chapterNumber}章` : ''}`,
      `- [${entry.category}] ${entry.entryKey} · ${entry.title} = ${entry.currentValue}${entry.chapterNumber ? ` · ch.${entry.chapterNumber}` : ''}`,
    )),
  ]
  return textOutput(lines.join('\n'), { total: entries.length, entries })
}

function handleReadLedger(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const entryKey = params.entry_key?.trim() ?? ''
  if (!entryKey) throw new Error(text(
    'read_ledger 必须提供 entry_key。',
    'entry_key is required for read_ledger.',
  ))
  const entry = StoryLedgerRepository.getByKey(entryKey)
  if (!entry) throw new Error(text(
    `未找到登记 ${entryKey}。当前已有登记：${StoryLedgerRepository.list().map(item => item.entryKey).join('、') || '无'}。`,
    `Ledger entry ${entryKey} was not found. Existing keys: ${StoryLedgerRepository.list().map(item => item.entryKey).join(', ') || 'none'}.`,
  ))
  const history = StoryLedgerRepository.listHistory(entryKey)
  const lines = [
    text(`### ${entry.title}（${entry.entryKey}）`, `### ${entry.title} (${entry.entryKey})`),
    text(`当前值：${entry.currentValue}`, `Current value: ${entry.currentValue}`),
    text('历史（只追加）：', 'History (append-only):'),
    ...history.map((row, index) => text(
      `${index + 1}. ${row.value}${row.chapterNumber ? ` · 第${row.chapterNumber}章` : ''}${row.evidence ? ` · 「${row.evidence}」` : ''}`,
      `${index + 1}. ${row.value}${row.chapterNumber ? ` · ch.${row.chapterNumber}` : ''}${row.evidence ? ` · "${row.evidence}"` : ''}`,
    )),
  ]
  return textOutput(lines.join('\n'), { entry, history })
}

function handleAppendLedger(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const entry = StoryLedgerRepository.append({
    category: params.category ?? 'other',
    entryKey: params.entry_key ?? '',
    title: params.title ?? params.entry_key ?? '',
    value: params.value ?? '',
    chapterNumber: params.chapter_number ?? null,
    draftId: params.draft_id ?? null,
    evidence: params.evidence,
    note: params.note,
  })
  return textOutput(
    text(
      `已追加登记 ${entry.entryKey}：${entry.title} = ${entry.currentValue}。旧值保留在历史中。`,
      `Appended ledger ${entry.entryKey}: ${entry.title} = ${entry.currentValue}. Previous values remain in history.`,
    ),
    { entry },
  )
}

function handleListSummaries(text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const rollups = StoryLedgerRepository.listRollups()
  if (rollups.length === 0) {
    return textOutput(
      text('还没有章节滚动摘要。每完成一章后用 write_summary 补 3-5 句。', 'No chapter summaries yet. After each chapter, write 3-5 sentences with write_summary.'),
      { total: 0, summaries: [] },
    )
  }
  const lines = [
    text(`### 章节滚动摘要（${rollups.length} 章）`, `### Chapter summaries (${rollups.length})`),
    ...rollups.map(item => text(
      `- 第 ${item.chapterNumber} 章：${item.summary}`,
      `- Chapter ${item.chapterNumber}: ${item.summary}`,
    )),
  ]
  return textOutput(lines.join('\n'), { total: rollups.length, summaries: rollups })
}

function handleSeedRecords(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const seeded = seedProjectRecords()
  if (seeded.ledger.length === 0 && seeded.summaries.length === 0) {
    return textOutput(
      text(
        '没有可从正文或蓝图生成的登记或摘要候选。请先确认已有章节正文或蓝图，或改用 append_ledger / write_summary 手工补录。',
        'No ledger or summary candidates could be generated from drafts or blueprints. Confirm chapter text exists, or add records manually with append_ledger / write_summary.',
      ),
      { ok: true, empty: true, ledger: [], summaries: [] },
    )
  }
  if (params.commit) {
    return handleCommitSeed({
      ledger_entries: seeded.ledger.map(item => ({
        category: item.category,
        entry_key: item.entryKey,
        title: item.title,
        value: item.value,
        chapter_number: item.chapterNumber,
        evidence: item.evidence,
      })),
      summaries: seeded.summaries.map(item => ({
        chapter_number: item.chapterNumber,
        summary: item.summary,
      })),
    }, text)
  }
  const lines = [
    text(
      `### 批量候选（登记 ${seeded.ledger.length} 条，摘要 ${seeded.summaries.length} 条，未落盘）`,
      `### Seed candidates (${seeded.ledger.length} ledger, ${seeded.summaries.length} summaries, not saved)`,
    ),
    text('确认后请调用 commit_seed，或逐条 append_ledger / write_summary。', 'After confirmation, call commit_seed, or write items one by one with append_ledger / write_summary.'),
    ...seeded.ledger.slice(0, 20).map(item => `- ${item.entryKey} · ${item.title} = ${item.value}`),
    ...seeded.summaries.slice(0, 10).map(item => `- 第${item.chapterNumber}章摘要：${item.summary}`),
  ]
  return textOutput(lines.join('\n'), { ok: true, committed: false, ...seeded })
}

function handleCommitSeed(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const ledger = params.ledger_entries ?? []
  const summaries = params.summaries ?? []
  if (ledger.length === 0 && summaries.length === 0) {
    return textOutput(
      text(
        'commit_seed 没有收到可写入的候选。请先调用 seed_records 生成草稿，再把确认后的 ledger_entries / summaries 传回来。',
        'commit_seed received no candidates. Call seed_records first, then pass back the confirmed ledger_entries / summaries.',
      ),
      { ok: true, empty: true, writtenLedger: 0, writtenSummaries: 0 },
    )
  }
  let writtenLedger = 0
  for (const item of ledger) {
    StoryLedgerRepository.append({
      category: item.category ?? 'other',
      entryKey: item.entry_key ?? '',
      title: item.title ?? item.entry_key ?? '',
      value: item.value ?? '',
      chapterNumber: item.chapter_number ?? null,
      evidence: item.evidence,
    })
    writtenLedger += 1
  }
  let writtenSummaries = 0
  for (const item of summaries) {
    if (!item.chapter_number || !item.summary?.trim()) continue
    StoryLedgerRepository.upsertRollup({
      chapterNumber: item.chapter_number,
      summary: item.summary,
    })
    writtenSummaries += 1
  }
  return textOutput(
    text(
      `已写入登记 ${writtenLedger} 条、摘要 ${writtenSummaries} 条。未确认的候选没有落盘。`,
      `Wrote ${writtenLedger} ledger entries and ${writtenSummaries} summaries. Unconfirmed candidates were not saved.`,
    ),
    { ok: true, writtenLedger, writtenSummaries },
  )
}

function handleCheckLedger(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const entries = StoryLedgerRepository.list()
  if (entries.length === 0) {
    return textOutput(
      text(
        '登记表为空，无法核对。请先用 append_ledger 写入当前值，再调用 check_ledger。也可先用 list_ledger 确认是否已有登记。',
        'The ledger is empty, so nothing can be checked. Append current values with append_ledger, then call check_ledger. Use list_ledger to confirm whether any records exist.',
      ),
      { ok: true, empty: true, total: 0, pending: [], matched: [] },
    )
  }
  const results = checkLedgerAgainstProject(params.chapter_number)
  const pending = results.filter(item => item.status === 'pending')
  const matched = results.filter(item => item.status === 'matched')
  const lines = [
    text(
      `### 登记表核对（登记 ${entries.length} 条；吻合 ${matched.length}；待确认 ${pending.length}）`,
      `### Ledger check (${entries.length} entries; ${matched.length} matched; ${pending.length} pending)`,
    ),
  ]
  if (pending.length === 0) {
    lines.push(text('没有待确认的不一致项。', 'No pending mismatches.'))
  } else {
    lines.push(text('待确认：', 'Pending:'))
    for (const item of pending) {
      lines.push(text(
        `- ${item.entryKey} · ${item.title} · 登记值 ${item.currentValue}${item.chapterNumber ? ` · 第${item.chapterNumber}章` : ''}${item.foundValue ? ` · 正文出现 ${item.foundValue}` : ''} · ${item.excerpt}`,
        `- ${item.entryKey} · ${item.title} · ledger ${item.currentValue}${item.chapterNumber ? ` · ch.${item.chapterNumber}` : ''}${item.foundValue ? ` · found ${item.foundValue}` : ''} · ${item.excerpt}`,
      ))
    }
  }
  return textOutput(lines.join('\n'), { ok: true, total: results.length, pending, matched })
}

function handleWriteSummary(params: ManageKnowledgeBaseParams, text: LanguageText): ToolOutput {
  requireOpenLedger(text)
  const chapterNumber = params.chapter_number
  if (!chapterNumber) throw new Error(text(
    'write_summary 必须提供 chapter_number。',
    'chapter_number is required for write_summary.',
  ))
  const rollup = StoryLedgerRepository.upsertRollup({
    chapterNumber,
    summary: params.summary ?? '',
    draftId: params.draft_id ?? null,
  })
  return textOutput(
    text(`已写入第 ${rollup.chapterNumber} 章滚动摘要。`, `Wrote the rolling summary for chapter ${rollup.chapterNumber}.`),
    { summary: rollup },
  )
}

async function handleSearch(
  params: ManageKnowledgeBaseParams,
  projectPath: string,
  text: LanguageText,
): Promise<ToolOutput> {
  const query = params.query?.trim()
  if (!query) {
    throw new Error(text(
      '缺少 query 参数（搜索词或问题）。',
      'The query parameter is required for search.',
    ))
  }
  const topK = params.top_k ?? 5

  const embConfig = getEmbeddingConfig()
  const results = await knowledgeBaseLoader.run((kb) => {
    if (embConfig) {
      return kb.searchKnowledge(query, projectPath, embConfig.protocol, embConfig.model, topK)
    }
    return kb.searchKnowledgeFTS(query, projectPath, topK)
  })

  if (!Array.isArray(results)) {
    throw new Error(knowledgeBaseCallFailure(`搜索「${query}」`, `Search for "${query}"`, results, text))
  }

  if (results.length === 0) {
    return textOutput(
      text(
        '知识库中未找到相关内容。可尝试更换搜索词，或使用 action: "list" 查看已收录的参考文档。',
        'No relevant results found in knowledge base. Try different keywords, or use action: "list" to check stored documents.',
      ),
      { total: 0 },
    )
  }

  const formatted = results.map((r, i) => text(
    `### 结果 ${i + 1} (相似度: ${r.score.toFixed(2)})\n**来源**: ${r.fileName}\n\n${r.text}`,
    `### Result ${i + 1} (Score: ${r.score.toFixed(2)})\n**Source**: ${r.fileName}\n\n${r.text}`,
  )).join('\n\n---\n\n')

  return textOutput(
    `${text(`## 知识库检索结果（共 ${results.length} 条）：`, `## Knowledge Base Search Results (${results.length} items):`)}\n\n${formatted}`,
    { total: results.length, results },
  )
}

async function handleList(projectPath: string, text: LanguageText): Promise<ToolOutput> {
  const docs = await knowledgeBaseLoader.run((kb) => kb.listDocuments(projectPath))
  if (!Array.isArray(docs)) {
    throw new Error(knowledgeBaseCallFailure('列出知识库文档', 'Listing knowledge-base documents', docs, text))
  }

  if (docs.length === 0) {
    return textOutput(
      text(
        '当前知识库为空，暂未导入任何参考资料。可使用 action: "add_text" 将考据设定保存入库。',
        'Knowledge base is currently empty. Use action: "add_text" to store reference documents.',
      ),
      { total: 0, documents: [] },
    )
  }

  const rows = docs.map((doc, idx) => {
    const dateStr = doc.importedAt ? new Date(doc.importedAt).toLocaleDateString() : ''
    return text(
      `${idx + 1}. **${doc.fileName}** (ID: \`${doc.id}\` · ${doc.chunkCount} 个切块${dateStr ? ` · 导入于 ${dateStr}` : ''})`,
      `${idx + 1}. **${doc.fileName}** (ID: \`${doc.id}\` · ${doc.chunkCount} chunks${dateStr ? ` · ${dateStr}` : ''})`,
    )
  })

  return textOutput(
    `${text(`## 项目知识库文档清单（共 ${docs.length} 篇）：`, `## Knowledge Base Documents (${docs.length} total):`)}\n\n${rows.join('\n')}`,
    { total: docs.length, documents: docs },
  )
}

async function handleAddText(
  params: ManageKnowledgeBaseParams,
  projectPath: string,
  text: LanguageText,
): Promise<ToolOutput> {
  if (!params.file_name?.trim()) {
    throw new Error(text(
      '缺少 file_name 参数（如 "历史考据.md"）',
      'The file_name parameter is required',
    ))
  }
  const fileName = ensureTextFileName(params.file_name)

  const rawText = params.text?.trim()
  if (!rawText) {
    throw new Error(text(
      '缺少 text 参数（要存入知识库的文本内容）',
      'The text parameter is required',
    ))
  }

  const embConfig = getEmbeddingConfig()
  const result = await knowledgeBaseLoader.run((kb) => {
    return kb.importText(
      rawText,
      fileName,
      projectPath,
      embConfig?.protocol ?? 'openai',
      embConfig?.model ?? { baseUrl: '', apiKey: '', modelName: '' },
    )
  })

  if (!result || typeof result !== 'object' || !('success' in result) || !result.success) {
    const err = extractErrorMessage(result)
    throw new Error(text(
      `存入知识库失败: ${err}。`,
      `Failed to store into knowledge base: ${err}.`,
    ))
  }

  return textOutput(
    text(
      `成功将参考文档“${fileName}”存入项目知识库（切分为 ${result.chunkCount ?? 0} 个知识切块，文档 ID: \`${result.docId}\`）。后续可通过语义检索随时调取。`,
      `Successfully stored document "${fileName}" into knowledge base (${result.chunkCount ?? 0} chunks, Doc ID: \`${result.docId}\`).`,
    ),
    { fileName, docId: result.docId, chunkCount: result.chunkCount },
  )
}

async function handleDelete(
  params: ManageKnowledgeBaseParams,
  projectPath: string,
  text: LanguageText,
): Promise<ToolOutput> {
  let targetDocId = params.doc_id?.trim()
  let targetFileName = params.file_name?.trim()

  if (!targetDocId && targetFileName) {
    const fileName = targetFileName
    const docs = await knowledgeBaseLoader.run((kb) => kb.listDocuments(projectPath))
    if (!Array.isArray(docs)) {
      throw new Error(knowledgeBaseCallFailure(
        `按文件名「${fileName}」查找待删文档`,
        `Looking up document "${fileName}" for deletion`,
        docs,
        text,
      ))
    }
    const matched = docs.find((d) => d.fileName === fileName || d.fileName.startsWith(fileName))
    if (matched) {
      targetDocId = matched.id
      targetFileName = matched.fileName
    } else {
      throw new Error(text(
        `知识库中没有文件名匹配「${fileName}」的文档。当前已收录：${docs.map(doc => `${doc.fileName} (ID ${doc.id})`).join('、') || '无'}。`,
        `No knowledge-base document matches file name "${fileName}". Stored documents: ${docs.map(doc => `${doc.fileName} (ID ${doc.id})`).join(', ') || 'none'}.`,
      ))
    }
  }

  if (!targetDocId) {
    throw new Error(text(
      '删除文档时既没有提供 doc_id，也没有提供 file_name。',
      'Delete requires either doc_id or file_name.',
    ))
  }

  const removeRes = await knowledgeBaseLoader.run((kb) => kb.removeDocument(targetDocId, projectPath))
  if (removeRes !== true) {
    throw new Error(text(
      isKnowledgeBaseUnavailable(removeRes)
        ? `删除文档失败（Doc ID: ${targetDocId}）：知识库原生模块不可用（KNOWLEDGE_BASE_NATIVE_UNAVAILABLE）。`
        : `删除文档失败（Doc ID: ${targetDocId}）：removeDocument 返回 ${describeUnexpectedToolValue(removeRes)}。`,
      isKnowledgeBaseUnavailable(removeRes)
        ? `Failed to delete document (Doc ID: ${targetDocId}): the native knowledge-base module is unavailable (KNOWLEDGE_BASE_NATIVE_UNAVAILABLE).`
        : `Failed to delete document (Doc ID: ${targetDocId}): removeDocument returned ${describeUnexpectedToolValue(removeRes)}.`,
    ))
  }

  return textOutput(
    text(
      `已成功从知识库中删除文档（${targetFileName ? `“${targetFileName}”，` : ''}ID: \`${targetDocId}\`）。`,
      `Successfully deleted document from knowledge base (${targetFileName ? `"${targetFileName}", ` : ''}ID: \`${targetDocId}\`).`,
    ),
    { docId: targetDocId, fileName: targetFileName },
  )
}

async function handleStats(projectPath: string, text: LanguageText): Promise<ToolOutput> {
  const stats = await knowledgeBaseLoader.run((kb) => kb.getKnowledgeStats(projectPath))
  if (!stats || typeof stats !== 'object' || !('documentCount' in stats)) {
    throw new Error(knowledgeBaseCallFailure('读取知识库统计', 'Reading knowledge-base stats', stats, text))
  }

  const embConfig = getEmbeddingConfig()
  const vectorStatus = formatVectorStatus(stats.vectorDimension, text)
  const embeddingLine = embConfig
    ? `- ${text('当前嵌入模型', 'Embedding model')}: \`${embConfig.model.modelName}\` (${embConfig.protocol})\n`
    : ''

  return textOutput(
    `${text('## 项目知识库统计信息：', '## Knowledge Base Statistics:')}\n` +
      `- ${text('文档总数', 'Document count')}: **${stats.documentCount}**\n` +
      `- ${text('切块总数', 'Total chunks')}: **${stats.totalChunks}**\n` +
      `- ${text('向量检索状态', 'Vector status')}: ${vectorStatus}\n` +
      embeddingLine,
    { stats, embConfig: embConfig ? { protocol: embConfig.protocol, model: embConfig.model.modelName } : null },
  )
}

/** 判定某次 manage_knowledge_base 调用是否为写入操作。 */
export function isManageKnowledgeBaseWrite(params: Record<string, unknown>): boolean {
  const rawAction = String(params.action ?? '').toLowerCase().trim()
  if (
    rawAction === 'add_text'
    || rawAction === 'delete'
    || rawAction === '添加'
    || rawAction === '删除'
    || rawAction === 'append_ledger'
    || rawAction === 'write_summary'
    || rawAction === 'commit_seed'
    || rawAction === '追加登记'
    || rawAction === '写摘要'
  ) {
    return true
  }
  if (
    rawAction === 'search'
    || rawAction === 'list'
    || rawAction === 'stats'
    || rawAction === 'list_ledger'
    || rawAction === 'read_ledger'
    || rawAction === 'list_summaries'
    || rawAction === 'check_ledger'
    || rawAction === 'seed_records'
    || rawAction === '搜索'
    || rawAction === '检索'
    || rawAction === '列表'
    || rawAction === '统计'
  ) {
    return false
  }
  // 未指定 action 时的推断：传了 text 或 file_name 为写入归档
  if (params.text || params.file_name) return true
  return false
}

/**
 * 统一知识库管理工具（Manage Knowledge Base）：
 *
 * 集合了知识库的全生命周期操作：
 * - 检索（search）：混合语义近邻与 BM25 全文检索；
 * - 目录（list）：列出已导入的参考文档列表；
 * - 归档（add_text）：将对话搜集到的资料或设定直接沉淀进知识库；
 * - 删除（delete）：清理过期或冗余的参考资料；
 * - 统计（stats）：查询文档数、切块数与向量维度。
 *
 * 只读操作（search, list, stats）自动放行；
 * 变更操作（add_text, delete）受受控 Seam 保护。
 */
export function createManageKnowledgeBaseTool(
  language: WritingLanguage,
): AgentTool<typeof Schema, unknown> {
  function text(zhCN: string, enUS: string): string {
    return writingLanguageText(language, zhCN, enUS)
  }

  return {
    name: 'manage_knowledge_base',
    label: 'Manage Knowledge Base',
    description: text(
      '统一资料与项目记录工具：检索/归档知识库文档，维护设定参数登记表（list_ledger / read_ledger / append_ledger / check_ledger）与各章滚动摘要（list_summaries / write_summary）。check_ledger 会把登记值与正文、蓝图对照，并列出待确认项。无论成功、为空还是失败，都会返回说明。',
      'Unified reference and project-record tool: search or store knowledge documents, maintain the setting ledger (list_ledger / read_ledger / append_ledger / check_ledger), and keep per-chapter rolling summaries. check_ledger compares ledger values with drafts and blueprints and lists pending mismatches. Every call returns a readable result, including empty or failed outcomes.',
    ),
    parameters: Schema,
    isWriteOperation: isManageKnowledgeBaseWrite,
    execute: async (_id, params) => {
      const projectPath = requireProjectPath(text)
      const action = resolveAction(params)

      switch (action) {
        case 'search':
          return handleSearch(params, projectPath, text)
        case 'list':
          return handleList(projectPath, text)
        case 'add_text':
          return handleAddText(params, projectPath, text)
        case 'delete':
          return handleDelete(params, projectPath, text)
        case 'stats':
          return handleStats(projectPath, text)
        case 'list_ledger':
          return handleListLedger(params, text)
        case 'read_ledger':
          return handleReadLedger(params, text)
        case 'append_ledger':
          return handleAppendLedger(params, text)
        case 'list_summaries':
          return handleListSummaries(text)
        case 'write_summary':
          return handleWriteSummary(params, text)
        case 'check_ledger':
          return handleCheckLedger(params, text)
        case 'seed_records':
          return handleSeedRecords(params, text)
        case 'commit_seed':
          return handleCommitSeed(params, text)
        default:
          throw new Error(text(
            `不支持的操作类型: ${action}`,
            `Unsupported action: ${action}`,
          ))
      }
    },
  }
}
