import fs from 'node:fs'
import path from 'node:path'

import { BlueprintRepository } from '../../repositories/blueprint-repository'
import { DraftRepository } from '../../repositories/draft-repository'
import { ProjectCoreRepository } from '../../repositories/project-core-repository'
import { ReviewRepository } from '../../repositories/review-repository'
import { ReviewItemResolutionRepository } from '../../repositories/review-item-resolution-repository'
import { StoryLedgerRepository } from '../../repositories/story-ledger-repository'
import { NarrativeThreadRepository } from '../../repositories/narrative-thread-repository'
import { StoryKnowledgeRepository } from '../../repositories/story-knowledge-repository'
import { CharacterRepository } from '../../repositories/character-repository'
import { reviewItemId } from '../../../src/shared/review-item-id'
import { parseHumanConfirmedReviewSnapshot } from '../../../src/shared/human-confirmed-review'

export interface ProjectSearchHit {
  source: 'draft' | 'blueprint' | 'ledger' | 'summary' | 'outline'
  chapterNumber?: number
  version?: number
  label: string
  excerpt: string
}

function excerptAround(body: string, query: string): string {
  const index = body.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
  if (index < 0) return body.slice(0, 80)
  const start = Math.max(0, index - 36)
  const end = Math.min(body.length, index + query.length + 36)
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`
}

function contains(body: string, query: string): boolean {
  return body.toLocaleLowerCase().includes(query.toLocaleLowerCase())
}

export function searchProjectRecords(query: string, options: {
  includeAllVersions?: boolean
  chapterNumber?: number
  limit?: number
} = {}): ProjectSearchHit[] {
  const needle = query.trim()
  if (!needle) return []
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 60)
  const hits: ProjectSearchHit[] = []

  for (const hit of DraftRepository.searchBodies(needle, {
    includeAllVersions: options.includeAllVersions ?? true,
    limit,
  })) {
    if (options.chapterNumber && hit.chapterNumber !== options.chapterNumber) continue
    hits.push({
      source: 'draft',
      chapterNumber: hit.chapterNumber,
      version: hit.version,
      label: `第 ${hit.chapterNumber} 章草稿 v${hit.version}`,
      excerpt: hit.excerpt,
    })
  }

  for (const blueprint of BlueprintRepository.getAll()) {
    if (options.chapterNumber && blueprint.chapterNumber !== options.chapterNumber) continue
    const body = [blueprint.title, blueprint.purpose, blueprint.keyEvents, blueprint.notes, blueprint.suspenseHook].join('\n')
    if (!contains(body, needle)) continue
    hits.push({
      source: 'blueprint',
      chapterNumber: blueprint.chapterNumber,
      label: `第 ${blueprint.chapterNumber} 章蓝图`,
      excerpt: excerptAround(body, needle),
    })
  }

  for (const entry of StoryLedgerRepository.list({ query: needle })) {
    hits.push({
      source: 'ledger',
      chapterNumber: entry.chapterNumber ?? undefined,
      label: `登记 ${entry.entryKey}`,
      excerpt: `${entry.title} = ${entry.currentValue}`,
    })
  }

  for (const rollup of StoryLedgerRepository.listRollups()) {
    if (options.chapterNumber && rollup.chapterNumber !== options.chapterNumber) continue
    if (!contains(rollup.summary, needle)) continue
    hits.push({
      source: 'summary',
      chapterNumber: rollup.chapterNumber,
      label: `第 ${rollup.chapterNumber} 章摘要`,
      excerpt: excerptAround(rollup.summary, needle),
    })
  }

  const core = ProjectCoreRepository.get()
  if (core) {
    for (const [label, body] of [
      ['核心大纲', core.coreOutline],
      ['故事大纲', core.synopsis],
      ['世界设定', core.worldSetting],
    ] as const) {
      if (body && contains(body, needle)) {
        hits.push({ source: 'outline', label, excerpt: excerptAround(body, needle) })
      }
    }
  }

  return hits.slice(0, limit)
}

function paragraphs(text: string): string[] {
  return text.split(/\n{2,}|\r?\n/u).map(part => part.trim()).filter(Boolean)
}

function nearbyValues(paragraph: string): string[] {
  return paragraph.match(/\d+(?:\.\d+)?\s*(?:MHz|mhz|MB|GB|tokens\/s|%|万|元|年)?/gu) ?? []
}

export interface LedgerCheckItem {
  entryKey: string
  title: string
  currentValue: string
  status: 'matched' | 'pending'
  chapterNumber?: number
  foundValue?: string
  excerpt: string
}

export function checkLedgerAgainstProject(chapterNumber?: number): LedgerCheckItem[] {
  const entries = StoryLedgerRepository.list()
  const results: LedgerCheckItem[] = []
  const drafts = DraftRepository.listAll()
  const chapters = [...new Set(drafts.map(draft => draft.chapterNumber))]
    .filter(chapter => chapterNumber === undefined || chapter === chapterNumber)

  for (const entry of entries) {
    let matched = false
    for (const chapter of chapters) {
      const adopted = DraftRepository.getAdoptedByChapter(chapter)
      const full = adopted ? DraftRepository.getFull(adopted.id) : null
      const blueprint = BlueprintRepository.getByChapter(chapter)
      const sources = [
        full?.content ?? '',
        blueprint ? `${blueprint.title}\n${blueprint.purpose}\n${blueprint.keyEvents}` : '',
      ]
      for (const source of sources) {
        if (!source) continue
        if (contains(source, entry.currentValue)) {
          matched = true
          results.push({
            entryKey: entry.entryKey,
            title: entry.title,
            currentValue: entry.currentValue,
            status: 'matched',
            chapterNumber: chapter,
            excerpt: excerptAround(source, entry.currentValue),
          })
          continue
        }
        for (const paragraph of paragraphs(source)) {
          if (!contains(paragraph, entry.title) && !contains(paragraph, entry.entryKey)) continue
          const values = nearbyValues(paragraph)
          const conflict = values.find(value => !entry.currentValue.includes(value) && !value.includes(entry.currentValue))
          if (conflict) {
            results.push({
              entryKey: entry.entryKey,
              title: entry.title,
              currentValue: entry.currentValue,
              status: 'pending',
              chapterNumber: chapter,
              foundValue: conflict,
              excerpt: paragraph.slice(0, 160),
            })
          }
        }
      }
    }
    if (!matched && !results.some(item => item.entryKey === entry.entryKey && item.status === 'pending')) {
      results.push({
        entryKey: entry.entryKey,
        title: entry.title,
        currentValue: entry.currentValue,
        status: 'pending',
        excerpt: '当前采用稿和蓝图里没有出现该登记值。',
      })
    }
  }
  return results
}

function countOpenReviewItems(chapterNumber: number): number {
  const reports = ReviewRepository.listSummaries({ chapterNumber })
  let open = 0
  for (const report of reports) {
    const full = ReviewRepository.getFull(report.id)
    if (!full) continue
    let items: Array<{ itemId: string }> = []
    if (full.kind === 'confirmation') {
      const snapshot = parseHumanConfirmedReviewSnapshot(full.content)
      items = (snapshot?.items ?? []).map((_, index) => ({ itemId: reviewItemId(index) }))
    } else {
      try {
        const parsed = JSON.parse(full.content) as { items?: unknown[] }
        items = Array.isArray(parsed.items)
          ? parsed.items.map((_, index) => ({ itemId: reviewItemId(index) }))
          : []
      } catch {
        items = []
      }
    }
    const resolutions = ReviewItemResolutionRepository.listByReview(report.id)
    for (const item of items) {
      const status = resolutions.find(entry => entry.itemId === item.itemId)?.status ?? 'open'
      if (status !== 'fixed' && status !== 'wont_fix') open += 1
    }
  }
  return open
}

export function buildChapterStatusRows(): Array<{
  chapterNumber: number
  hasBlueprint: boolean
  adoptedVersion: number | null
  wordCount: number
  finalized: boolean
  hasSummary: boolean
  openReviewItems: number
}> {
  const blueprints = BlueprintRepository.getAll()
  const drafts = DraftRepository.listAll()
  const chapters = [...new Set([
    ...blueprints.map(item => item.chapterNumber),
    ...drafts.map(item => item.chapterNumber),
  ])].sort((a, b) => a - b)

  return chapters.map(chapterNumber => {
    const adopted = DraftRepository.getAdoptedByChapter(chapterNumber)
    return {
      chapterNumber,
      hasBlueprint: blueprints.some(item => item.chapterNumber === chapterNumber),
      adoptedVersion: adopted?.version ?? null,
      wordCount: adopted?.wordCount ?? 0,
      finalized: adopted?.status === 'finalized',
      hasSummary: Boolean(StoryLedgerRepository.getRollup(chapterNumber)),
      openReviewItems: countOpenReviewItems(chapterNumber),
    }
  })
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/gu, '-')
}

export function exportAdoptedManuscript(projectRoot: string, format: 'md' | 'txt' = 'md'): {
  directory: string
  files: string[]
  chapters: number
} {
  const rows = buildChapterStatusRows().filter(row => row.adoptedVersion !== null)
  if (rows.length === 0) {
    return { directory: '', files: [], chapters: 0 }
  }
  const directory = path.join(projectRoot, '.vela', 'exports', stamp())
  ensureDir(directory)
  const files: string[] = []
  const merged: string[] = []
  for (const row of rows) {
    const adopted = DraftRepository.getAdoptedByChapter(row.chapterNumber)
    const full = adopted ? DraftRepository.getFull(adopted.id) : null
    if (!full) continue
    const blueprint = BlueprintRepository.getByChapter(row.chapterNumber)
    const title = blueprint?.title?.trim() || `第${row.chapterNumber}章`
    const body = format === 'md'
      ? `# 第${row.chapterNumber}章 ${title}\n\n${full.content}\n`
      : `第${row.chapterNumber}章 ${title}\n\n${full.content}\n`
    const fileName = `chapter_${row.chapterNumber}.${format}`
    fs.writeFileSync(path.join(directory, fileName), body, 'utf8')
    files.push(fileName)
    merged.push(body)
  }
  const mergedName = format === 'md' ? 'manuscript.md' : 'manuscript.txt'
  fs.writeFileSync(path.join(directory, mergedName), merged.join('\n\n'), 'utf8')
  files.push(mergedName)
  return { directory, files, chapters: rows.length }
}

export function saveProjectSnapshot(projectRoot: string): { directory: string; files: string[] } {
  const directory = path.join(projectRoot, '.vela', 'snapshots', stamp())
  ensureDir(directory)
  const payload = {
    savedAt: new Date().toISOString(),
    chapters: buildChapterStatusRows(),
    ledger: StoryLedgerRepository.list(),
    summaries: StoryLedgerRepository.listRollups(),
    threads: NarrativeThreadRepository.list(),
    knowledge: StoryKnowledgeRepository.listKnowledge(),
    drafts: DraftRepository.listAll().map(draft => {
      const adopted = DraftRepository.getAdoptedByChapter(draft.chapterNumber)
      if (!adopted || adopted.id !== draft.id) return null
      return DraftRepository.getFull(draft.id)
    }).filter(Boolean),
  }
  const fileName = 'snapshot.json'
  fs.writeFileSync(path.join(directory, fileName), JSON.stringify(payload, null, 2), 'utf8')
  return { directory, files: [fileName] }
}

export function listProjectSnapshots(projectRoot: string): string[] {
  const root = path.join(projectRoot, '.vela', 'snapshots')
  if (!fs.existsSync(root)) return []
  return fs.readdirSync(root).filter(name => fs.statSync(path.join(root, name)).isDirectory()).sort()
}

export function buildWordTargetDeviations(thresholdRatio = 0.15): Array<{
  chapterNumber: number
  wordCount: number
  target: number
  delta: number
  ratio: number
}> {
  const target = ProjectCoreRepository.get()?.wordsPerChapter || 3000
  return buildChapterStatusRows()
    .filter(row => row.adoptedVersion !== null)
    .map(row => {
      const delta = row.wordCount - target
      return {
        chapterNumber: row.chapterNumber,
        wordCount: row.wordCount,
        target,
        delta,
        ratio: target > 0 ? delta / target : 0,
      }
    })
    .filter(row => Math.abs(row.ratio) >= thresholdRatio)
}

export interface SeedLedgerCandidate {
  category: 'hardware' | 'milestone' | 'organization' | 'money' | 'timeline' | 'other'
  entryKey: string
  title: string
  value: string
  chapterNumber: number
  evidence: string
}

export interface SeedSummaryCandidate {
  chapterNumber: number
  summary: string
}

export interface SeedThreadCandidate {
  title: string
  type: string
  targetStartChapter: number
  targetEndChapter: number
  authorIntent: string
}

function slugKey(value: string): string {
  return value.replace(/\s+/gu, '_').slice(0, 80)
}

function categoryForUnit(unit: string): SeedLedgerCandidate['category'] {
  if (unit === '年') return 'timeline'
  if (unit === '元' || unit === '万元') return 'money'
  if (unit === '台' || unit === 'MHz' || unit === 'MB' || unit === 'GB' || unit === 'tokens/s' || unit === '%') {
    return 'hardware'
  }
  return 'other'
}

const CONTENT_TOKEN = /[\u4e00-\u9fff]{2,8}|[A-Za-z][A-Za-z0-9._+-]{1,24}/gu
const AFTER_GAP = /^[\s的]*$/u
const BEFORE_GAP = /^[\s\p{P}的了着过在到为]*$/u
const THREAD_CUE = /伏笔|秘密|回收|线索|悬念|埋下/u
const COMMON_THREAD_TERMS = new Set([
  '他们', '我们', '自己', '什么', '没有', '已经', '因为', '所以', '但是', '如果', '还是', '只是',
  '这个', '那个', '这些', '那些', '一个', '不是', '可以', '知道', '觉得', '开始', '时候', '现在',
  '然后', '于是', '突然', '一声', '一眼', '一下', '这里', '那里', '出来', '起来', '过来', '过去',
  '看到', '看着', '说道', '问道', '只有', '忽然', '屋里', '还在',
])

function normalizeUnit(unit: string): string {
  return unit.toLowerCase() === 'mhz' ? 'MHz' : unit
}

function normalizeMeasuredValue(raw: string, unit: string): string {
  const numeric = Number(raw)
  const text = Number.isFinite(numeric) ? String(numeric) : raw
  return `${text} ${normalizeUnit(unit)}`
}

function isCalendarYear(raw: string, unit: string): boolean {
  if (unit !== '年') return false
  const year = Number(raw)
  return Number.isInteger(year) && year >= 1000 && year <= 2999
}

function contentTokens(text: string): Array<{ token: string; index: number }> {
  return [...text.matchAll(CONTENT_TOKEN)].map(match => ({
    token: match[0],
    index: match.index ?? 0,
  }))
}

/** 从数值两侧紧邻的通用词取出比较对象，不依赖某一本书的道具名单。 */
export function adjacentMeasurementSubject(source: string, matchIndex: number, matchLength: number): string | null {
  const after = source.slice(matchIndex + matchLength, matchIndex + matchLength + 16)
  const afterTokens = contentTokens(after)
  if (afterTokens[0] && AFTER_GAP.test(after.slice(0, afterTokens[0].index))) {
    return afterTokens[0].token
  }

  const beforeStart = Math.max(0, matchIndex - 16)
  const before = source.slice(beforeStart, matchIndex)
  const beforeTokens = contentTokens(before)
  const lastBefore = beforeTokens.at(-1)
  if (lastBefore && BEFORE_GAP.test(before.slice(lastBefore.index + lastBefore.token.length))) {
    return lastBefore.token
  }

  const clauseStart = Math.max(
    source.lastIndexOf('。', matchIndex),
    source.lastIndexOf('！', matchIndex),
    source.lastIndexOf('？', matchIndex),
    source.lastIndexOf('\n', matchIndex),
    source.lastIndexOf('；', matchIndex),
  ) + 1
  return contentTokens(source.slice(clauseStart, matchIndex)).at(-1)?.token
    ?? afterTokens[0]?.token
    ?? null
}

function chapterSources(): Array<{ chapterNumber: number; blueprintText: string; draftText: string; combined: string }> {
  const blueprints = BlueprintRepository.getAll()
  const chapters = [...new Set([
    ...blueprints.map(item => item.chapterNumber),
    ...DraftRepository.listAll().map(item => item.chapterNumber),
  ])].sort((a, b) => a - b)

  return chapters.map(chapterNumber => {
    const blueprint = BlueprintRepository.getByChapter(chapterNumber)
    const adopted = DraftRepository.getAdoptedByChapter(chapterNumber)
    const draftText = adopted ? (DraftRepository.getFull(adopted.id)?.content ?? '') : ''
    const blueprintText = [
      blueprint?.title,
      blueprint?.purpose,
      blueprint?.keyEvents,
      blueprint?.notes,
      blueprint?.suspenseHook,
    ].filter(Boolean).join('\n')
    return {
      chapterNumber,
      blueprintText,
      draftText,
      combined: `${draftText}\n${blueprintText}`.trim(),
    }
  })
}

function excerptAroundTerm(source: string, term: string): string {
  const index = source.indexOf(term)
  if (index < 0) return source.slice(0, 80)
  return source.slice(Math.max(0, index - 16), index + term.length + 24).replace(/\s+/gu, ' ').trim()
}

function hanNgrams(text: string): string[] {
  const grams: string[] = []
  const chars = [...text]
  for (let index = 0; index < chars.length; index += 1) {
    if (!/[\u4e00-\u9fff]/u.test(chars[index] ?? '')) continue
    for (const size of [2, 3, 4]) {
      const gram = chars.slice(index, index + size).join('')
      if (gram.length === size && /^[\u4e00-\u9fff]+$/u.test(gram)) grams.push(gram)
    }
  }
  return grams
}

export function seedProjectRecords(): {
  ledger: SeedLedgerCandidate[]
  summaries: SeedSummaryCandidate[]
  threads: SeedThreadCandidate[]
} {
  const sources = chapterSources()
  const ledger: SeedLedgerCandidate[] = []
  const summaries: SeedSummaryCandidate[] = []
  const threads: SeedThreadCandidate[] = []
  const seenLedger = new Set<string>()
  const seenThreads = new Set<string>()
  const lastChapter = sources.at(-1)?.chapterNumber ?? 1
  const characterNames = new Set(CharacterRepository.getAll().map(character => character.name).filter(Boolean))

  for (const chapter of sources) {
    const summarySource = chapter.draftText.trim() || chapter.blueprintText.trim()
    const summary = summarySource.replace(/\s+/gu, ' ').trim().slice(0, 240)
    if (summary) {
      summaries.push({ chapterNumber: chapter.chapterNumber, summary })
    }

    const seedSource = chapter.draftText.trim() || chapter.blueprintText
    for (const match of seedSource.matchAll(/(\d+(?:\.\d+)?)\s*(台|MHz|mhz|MB|GB|tokens\/s|%|万元|元|年)/gu)) {
      const unit = normalizeUnit(match[2])
      if (isCalendarYear(match[1], unit)) continue
      const subject = adjacentMeasurementSubject(seedSource, match.index ?? 0, match[0].length)
      if (!subject) continue
      const value = normalizeMeasuredValue(match[1], unit)
      const dedupeKey = `${subject}|${value}`
      if (seenLedger.has(dedupeKey)) continue
      seenLedger.add(dedupeKey)
      const around = seedSource.slice(Math.max(0, (match.index ?? 0) - 12), (match.index ?? 0) + match[0].length + 8).trim()
      ledger.push({
        category: categoryForUnit(unit),
        entryKey: slugKey(`${subject}_${value}`),
        title: subject,
        value,
        chapterNumber: chapter.chapterNumber,
        evidence: around,
      })
    }

    if (THREAD_CUE.test(chapter.combined)) {
      const title = (BlueprintRepository.getByChapter(chapter.chapterNumber)?.suspenseHook
        || BlueprintRepository.getByChapter(chapter.chapterNumber)?.title
        || `第${chapter.chapterNumber}章线索`).trim().slice(0, 40)
      if (!seenThreads.has(title)) {
        seenThreads.add(title)
        threads.push({
          title,
          type: '伏笔',
          targetStartChapter: chapter.chapterNumber,
          targetEndChapter: Math.min(lastChapter, chapter.chapterNumber + 8),
          authorIntent: excerptAroundTerm(chapter.combined, title.slice(0, 8)) || title,
        })
      }
    }
  }

  const termChapters = new Map<string, number[]>()
  for (const chapter of sources) {
    const seenInChapter = new Set<string>()
    const focus = `${BlueprintRepository.getByChapter(chapter.chapterNumber)?.suspenseHook ?? ''}\n${chapter.draftText.slice(0, 160)}\n${chapter.blueprintText}`
    for (const gram of hanNgrams(focus)) {
      if (COMMON_THREAD_TERMS.has(gram) || characterNames.has(gram) || seenInChapter.has(gram)) continue
      seenInChapter.add(gram)
      const chapters = termChapters.get(gram) ?? []
      chapters.push(chapter.chapterNumber)
      termChapters.set(gram, chapters)
    }
  }

  const recurring = [...termChapters.entries()]
    .filter(([, chapters]) => chapters.length >= 2)
    .map(([term, chapters]) => ({
      term,
      chapters,
      span: chapters[chapters.length - 1] - chapters[0],
    }))
    .sort((left, right) => (right.term.length - left.term.length)
      || (right.span * right.chapters.length) - (left.span * left.chapters.length)
      || right.chapters.length - left.chapters.length)
    .filter((item, _, list) => !list.some(other => other.term !== item.term && other.term.includes(item.term) && other.chapters.length >= item.chapters.length))
    .slice(0, 8)

  for (const item of recurring) {
    if (seenThreads.has(item.term)) continue
    seenThreads.add(item.term)
    const first = sources.find(chapter => chapter.chapterNumber === item.chapters[0])
    threads.push({
      title: item.term,
      type: '伏笔',
      targetStartChapter: item.chapters[0],
      targetEndChapter: item.chapters[item.chapters.length - 1],
      authorIntent: excerptAroundTerm(first?.combined ?? item.term, item.term),
    })
  }

  return { ledger, summaries, threads }
}

export const seedRecordsFromBlueprints = seedProjectRecords

const ROLE_TITLES = ['助教', '副教授', '教授', '讲师', '主任', '经理', '总裁', '老板'] as const

export interface BookCheckItem {
  kind: 'ledger' | 'number' | 'title'
  status: 'pending'
  chapterNumbers: number[]
  subject: string
  detail: string
  excerpt: string
}

export function checkBookConsistency(): BookCheckItem[] {
  const items: BookCheckItem[] = []
  for (const pending of checkLedgerAgainstProject().filter(item => item.status === 'pending')) {
    items.push({
      kind: 'ledger',
      status: 'pending',
      chapterNumbers: pending.chapterNumber ? [pending.chapterNumber] : [],
      subject: pending.entryKey,
      detail: `登记值 ${pending.currentValue}${pending.foundValue ? `，正文出现 ${pending.foundValue}` : ''}`,
      excerpt: pending.excerpt,
    })
  }

  const numberHits = new Map<string, Array<{ chapterNumber: number; value: string; excerpt: string }>>()
  const titleHits = new Map<string, Array<{ chapterNumber: number; title: string; excerpt: string }>>()
  const names = CharacterRepository.getAll().map(character => character.name).filter(Boolean)

  for (const row of buildChapterStatusRows()) {
    const adopted = DraftRepository.getAdoptedByChapter(row.chapterNumber)
    const full = adopted ? DraftRepository.getFull(adopted.id) : null
    const blueprint = BlueprintRepository.getByChapter(row.chapterNumber)
    const source = `${full?.content ?? ''}\n${blueprint?.keyEvents ?? ''}`
    for (const match of source.matchAll(/(\d+(?:\.\d+)?)\s*(台|MHz|MB|GB|tokens\/s|%)/gu)) {
      const subject = adjacentMeasurementSubject(source, match.index ?? 0, match[0].length)
      if (!subject) continue
      const start = Math.max(0, (match.index ?? 0) - 16)
      const key = `${subject}|${normalizeUnit(match[2])}`
      const list = numberHits.get(key) ?? []
      list.push({
        chapterNumber: row.chapterNumber,
        value: normalizeMeasuredValue(match[1], match[2]),
        excerpt: source.slice(start, (match.index ?? 0) + match[0].length + 8).trim(),
      })
      numberHits.set(key, list)
    }
    for (const name of names) {
      const index = source.indexOf(name)
      if (index < 0) continue
      const window = source.slice(index + name.length, index + name.length + 16)
      const title = ROLE_TITLES.find(role => window.includes(role))
      if (!title) continue
      const list = titleHits.get(name) ?? []
      list.push({ chapterNumber: row.chapterNumber, title, excerpt: window })
      titleHits.set(name, list)
    }
  }

  for (const [key, hits] of numberHits) {
    const values = [...new Set(hits.map(hit => hit.value))]
    if (values.length < 2) continue
    items.push({
      kind: 'number',
      status: 'pending',
      chapterNumbers: [...new Set(hits.map(hit => hit.chapterNumber))],
      subject: key.split('|')[0] || key,
      detail: `同一对象出现不同值：${values.join(' / ')}`,
      excerpt: hits.map(hit => `第${hit.chapterNumber}章 ${hit.excerpt}`).join('；'),
    })
  }

  for (const [name, hits] of titleHits) {
    const titles = [...new Set(hits.map(hit => hit.title))]
    if (titles.length < 2) continue
    items.push({
      kind: 'title',
      status: 'pending',
      chapterNumbers: [...new Set(hits.map(hit => hit.chapterNumber))],
      subject: name,
      detail: `称呼前后不一致：${titles.join(' / ')}`,
      excerpt: hits.map(hit => `第${hit.chapterNumber}章 ${hit.excerpt}`).join('；'),
    })
  }

  return items
}

export function restoreProjectSnapshot(projectRoot: string, snapshotName: string): {
  backupDirectory: string
  restoredDrafts: number
  skippedFinalized: number[]
  restoredLedger: number
  restoredSummaries: number
  restoredThreads: number
} {
  const snapshots = listProjectSnapshots(projectRoot)
  if (!snapshots.includes(snapshotName)) {
    throw new Error(`未找到快照 ${snapshotName}。可用快照：${snapshots.join('、') || '无'}。`)
  }
  const filePath = path.join(projectRoot, '.vela', 'snapshots', snapshotName, 'snapshot.json')
  if (!fs.existsSync(filePath)) {
    throw new Error(`快照 ${snapshotName} 缺少 snapshot.json，无法恢复。`)
  }
  const backup = saveProjectSnapshot(projectRoot)
  const payload = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
    ledger?: Array<{ category: string; entryKey: string; title: string; currentValue: string; chapterNumber: number | null; evidence: string; note: string }>
    summaries?: Array<{ chapterNumber: number; summary: string; draftId: number | null }>
    threads?: Array<{ title: string; type: string; targetStartChapter: number; targetEndChapter: number; authorIntent: string }>
    drafts?: Array<{ chapterNumber: number; content: string; wordCount: number }>
  }

  let restoredLedger = 0
  for (const entry of payload.ledger ?? []) {
    StoryLedgerRepository.append({
      category: entry.category,
      entryKey: entry.entryKey,
      title: entry.title,
      value: entry.currentValue,
      chapterNumber: entry.chapterNumber,
      evidence: entry.evidence,
      note: entry.note || `从快照 ${snapshotName} 恢复`,
    })
    restoredLedger += 1
  }

  let restoredSummaries = 0
  for (const summary of payload.summaries ?? []) {
    StoryLedgerRepository.upsertRollup({
      chapterNumber: summary.chapterNumber,
      summary: summary.summary,
      draftId: summary.draftId,
    })
    restoredSummaries += 1
  }

  const existingTitles = new Set(NarrativeThreadRepository.list().map(thread => thread.title))
  let restoredThreads = 0
  for (const thread of payload.threads ?? []) {
    if (existingTitles.has(thread.title)) continue
    NarrativeThreadRepository.createPlan({
      title: thread.title,
      type: thread.type,
      targetStartChapter: thread.targetStartChapter,
      targetEndChapter: thread.targetEndChapter,
      authorIntent: thread.authorIntent,
    })
    restoredThreads += 1
  }

  let restoredDrafts = 0
  const skippedFinalized: number[] = []
  for (const draft of payload.drafts ?? []) {
    const adopted = DraftRepository.getAdoptedByChapter(draft.chapterNumber)
    if (adopted?.status === 'finalized') {
      skippedFinalized.push(draft.chapterNumber)
      continue
    }
    DraftRepository.create({
      chapterNumber: draft.chapterNumber,
      source: 'rewrite',
      content: draft.content,
      wordCount: draft.wordCount,
      changeSummary: `从快照 ${snapshotName} 恢复`,
    })
    restoredDrafts += 1
  }

  return {
    backupDirectory: backup.directory,
    restoredDrafts,
    skippedFinalized,
    restoredLedger,
    restoredSummaries,
    restoredThreads,
  }
}