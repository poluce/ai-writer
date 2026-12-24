import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { ProjectCoreRepository } from '../../repositories/project-core-repository'
import { BlueprintRepository } from '../../repositories/blueprint-repository'
import { DraftRepository } from '../../repositories/draft-repository'
import { FinalizationRepository } from '../../repositories/finalization-repository'
import { PostProcessRepository } from '../../repositories/post-process-repository'
import { NarrativeThreadRepository } from '../../repositories/narrative-thread-repository'
import { StoryLedgerRepository } from '../../repositories/story-ledger-repository'
import { buildChapterStatusRows, buildWordTargetDeviations } from './project-record-ops'
import { localizeNovelConfigFacts } from '../../../src/shared/novel-config-localization'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'

/** 单次返回的最大章节行数，避免几千章的项目把结果撑爆。 */
const MAX_CHAPTER_ROWS = 200

function projectStatusHeading(english: boolean, projectName: string): string {
  if (english) return `# Project status: "${projectName}"\n`
  return `# 📊 项目状态：《${projectName}》\n`
}

function configLoadFailureMessage(english: boolean): string {
  if (english) return '## Novel configuration\nFailed to load configuration: ProjectCoreRepository.get() returned no project core. The project database may be closed or the project record is missing.'
  return '## 小说配置\n获取配置失败：ProjectCoreRepository.get() 没有返回项目核心记录。项目数据库可能未打开，或项目记录不存在。'
}

function presenceMark(present: boolean): string {
  if (present) return '✅'
  return '❌'
}

const ALL_SECTIONS = ['config', 'progress', 'recent_notes', 'blueprints', 'health', 'outlines', 'stats', 'ledger', 'summaries', 'word_targets'] as const
type SectionKey = (typeof ALL_SECTIONS)[number]

const SECTION_ALIASES: Record<string, SectionKey> = {
  config: 'config',
  progress: 'progress',
  recent_notes: 'recent_notes',
  blueprints: 'blueprints',
  '配置': 'config',
  '小说配置': 'config',
  '进度': 'progress',
  '章节进度': 'progress',
  '近章要点': 'recent_notes',
  '要点': 'recent_notes',
  '蓝图': 'blueprints',
  '章节蓝图': 'blueprints',
  outlines: 'outlines',
  '大纲': 'outlines',
  '大纲对照': 'outlines',
  stats: 'stats',
  '统计': 'stats',
  '全书统计': 'stats',
  ledger: 'ledger',
  '登记': 'ledger',
  '参数登记': 'ledger',
  '设定记录': 'ledger',
  summaries: 'summaries',
  '摘要': 'summaries',
  '章节摘要': 'summaries',
  '滚动摘要': 'summaries',
  word_targets: 'word_targets',
  '字数': 'word_targets',
  '字数偏离': 'word_targets',
  '目标字数': 'word_targets',
  '最少字数': 'word_targets',
  '未达最少字数': 'word_targets',
}

const Section = StringEnum(ALL_SECTIONS, {
  description: 'Project state section: "config", "progress", "recent_notes", "blueprints", "health", "outlines", "stats", "ledger", "summaries", or "word_targets" (chapters whose adopted word count is below the per-chapter minimum).',
})

const Schema = Type.Object({
  sections: Type.Optional(Type.Array(Section, { description: '要读取的状态板块列表，不传时默认读取全部 4 个板块' })),
})

interface ReadProjectStateDetails {
  sections: string[]
  chapters: number
  finalizationPending?: number
  postProcessFailures?: number
}

export function createReadProjectStateTool(
  language: WritingLanguage,
): AgentTool<typeof Schema, ReadProjectStateDetails> {
  const english = language === 'en-US'
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = english
    ? 'Read the project overview: novel configuration, chapter progress, recent notes, blueprints, finalization health, outline drift between coreOutline and synopsis, and project stats (word counts, character appearances, open threads). This is the single entry point for "where does this project stand".'
    : '读取项目总览：小说配置、章节进度、近章要点、蓝图清单、定稿健康状态、核心大纲与故事大纲对照，以及全书字数、出场和未回收线索统计。了解「项目现在写到哪了」用这一个工具即可。'

  return {
    name: 'read_project_state',
    label: 'Read Project State',
    description,
    parameters: Schema,
    execute: async (_id, params) => {
      const mapped = params.sections?.map(s => SECTION_ALIASES[s] ?? s)
      const requested = mapped?.filter((section): section is SectionKey => (
        (ALL_SECTIONS as readonly string[]).includes(section as SectionKey)
      ))
      const sections = requested && requested.length > 0 ? [...new Set(requested)] : [...ALL_SECTIONS]
      const wants = (section: SectionKey) => sections.includes(section)

      const core = ProjectCoreRepository.get()
      const parts: string[] = [projectStatusHeading(english, core?.projectName ?? '')]

      if (wants('config')) {
        if (core) {
          const localizedFacts = localizeNovelConfigFacts({
            genre: core.genre,
            targetAudience: core.targetAudience,
            plotStructure: core.plotStructure,
            narrativePOV: core.narrativePov,
          }, language)
          parts.push(`${english ? '## Novel configuration' : '## 小说配置'}\n\`\`\`json\n${JSON.stringify({
            projectName: core.projectName,
            genre: localizedFacts.genre,
            subGenre: core.subGenre,
            targetAudience: localizedFacts.targetAudience,
            totalChapters: core.totalChapters,
            wordsPerChapter: core.wordsPerChapter,
            plotStructure: localizedFacts.plotStructure,
            narrativePOV: localizedFacts.narrativePOV,
            writingStyle: core.writingStyle,
          }, null, 2)}\n\`\`\``)
        } else {
          parts.push(configLoadFailureMessage(english))
        }
      }

      const blueprints = BlueprintRepository.getAll()

      if (wants('progress')) {
        const drafts = DraftRepository.listAll()
        const bpNums = new Set(blueprints.map(blueprint => blueprint.chapterNumber))
        const draftNums = new Set(drafts.map(draft => draft.chapterNumber))
        const finalizedNums = new Set(drafts
          .filter(draft => draft.status === 'finalized')
          .map(draft => draft.chapterNumber))
        const allNums = [...new Set([...bpNums, ...draftNums, ...finalizedNums])].sort((a, b) => a - b)

        if (allNums.length === 0) {
          parts.push(english
            ? '## Chapter progress\nNo chapter data yet. Generate the story architecture and chapter blueprints first.'
            : '## 章节进度\n暂无章节数据。建议先生成故事架构和章节蓝图。')
        } else {
          const shown = allNums.slice(0, MAX_CHAPTER_ROWS)
          const statusRows = buildChapterStatusRows()
          const rows = shown.map(num => {
            const status = statusRows.find(row => row.chapterNumber === num)
            return `| ${num} | ${presenceMark(bpNums.has(num))} | ${presenceMark(draftNums.has(num))} | ${presenceMark(finalizedNums.has(num))} | ${status?.adoptedVersion ?? '-'} | ${status?.wordCount ?? 0} | ${status?.hasSummary ? presenceMark(true) : presenceMark(false)} | ${status?.openReviewItems ?? 0} |`
          })
          const table = `${english ? '| Chapter | Blueprint | Draft | Finalized | Adopted | Words | Summary | Open reviews |' : '| 章节 | 蓝图 | 草稿 | 定稿 | 采用版 | 字数 | 摘要 | 未销项 |'}\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}`
          let truncated = ''
          if (allNums.length > shown.length) {
            truncated = text(
              `\n（共 ${allNums.length} 章，仅列出前 ${shown.length} 章）`,
              `\n(${allNums.length} chapters total; showing the first ${shown.length})`,
            )
          }
          parts.push(`${english ? '## Chapter progress' : '## 章节进度'}\n\n${table}\n\n${text(
            `总计：${allNums.length} 个章节，${bpNums.size} 个蓝图，${draftNums.size} 个草稿，${finalizedNums.size} 个定稿`,
            `Total: ${allNums.length} chapters, ${bpNums.size} blueprints, ${draftNums.size} drafts, ${finalizedNums.size} finalized`,
          )}${truncated}`)
        }
      }

      if (wants('recent_notes')) {
        const notesParts: string[] = []
        const sorted = [...blueprints].sort((a, b) => b.chapterNumber - a.chapterNumber)
        for (const blueprint of sorted) {
          if (blueprint.notes && blueprint.notes.trim()) {
            notesParts.unshift(english
              ? `### Chapter ${blueprint.chapterNumber} ${blueprint.title || ''}\n${blueprint.notes}`
              : `### 第${blueprint.chapterNumber}章 ${blueprint.title || ''}\n${blueprint.notes}`)
            if (notesParts.length >= 5) break
          }
        }

        if (notesParts.length > 0) {
          parts.push(`${english ? '## Recent chapter notes' : '## 近章要点'}\n${notesParts.join('\n\n')}`)
        } else {
          parts.push(english
            ? '## Recent chapter notes\nNo chapter notes yet. Chapter notes are generated after finalization and saved to the blueprint.'
            : '## 近章要点\n暂无章节要点。章节要点会在定稿后自动生成并写入蓝图。')
        }
      }

      if (wants('health')) {
        const finalizations = FinalizationRepository.listRecent(100)
        const pendingFinalizations = finalizations.filter(record => (
          record.publicationStatus !== 'published' || Boolean(record.lastError)
        ))
        const postProcessRuns = PostProcessRepository.listRuns(100)
        const failedRuns = postProcessRuns
          .map(run => ({
            run,
            failedSteps: PostProcessRepository.getSteps(run.id).filter(step => !step.ok),
          }))
          .filter(entry => entry.failedSteps.length > 0)

        if (pendingFinalizations.length === 0 && failedRuns.length === 0) {
          parts.push(english
            ? '## Finalization and post-processing\nNo pending publications or failed post-processing steps.'
            : '## 定稿与后处理状态\n当前没有待发布的定稿，也没有失败的后处理步骤。')
        } else {
          const healthLines: string[] = [english ? '## Finalization and post-processing' : '## 定稿与后处理状态']
          if (pendingFinalizations.length > 0) {
            healthLines.push(english
              ? `### Pending or failed publications (${pendingFinalizations.length})`
              : `### 待发布 / 发布失败（${pendingFinalizations.length} 条）`)
            for (const record of pendingFinalizations) {
              healthLines.push(english
                ? `- Chapter ${record.chapterNumber} ${record.chapterTitle || ''} · ${record.publicationStatus}${record.lastError ? ` · ${record.lastError}` : ''}`
                : `- 第${record.chapterNumber}章 ${record.chapterTitle || ''} · ${record.publicationStatus === 'published' ? '已发布' : '待发布'}${record.lastError ? ` · ${record.lastError}` : ''}`)
            }
          }
          if (failedRuns.length > 0) {
            healthLines.push(english
              ? `### Failed post-processing (${failedRuns.length})`
              : `### 后处理失败（${failedRuns.length} 条）`)
            for (const { run, failedSteps } of failedRuns) {
              healthLines.push(english
                ? `- ${run.sourceLabel || run.triggerSourceId} · run at ${run.createdAt}`
                : `- ${run.sourceLabel || run.triggerSourceId} · 运行于 ${run.createdAt}`)
              for (const step of failedSteps) {
                healthLines.push(english
                  ? `  - ${step.label || step.stepKey}${step.critical ? ' (critical)' : ''}${step.errorMsg ? `: ${step.errorMsg}` : ''}`
                  : `  - ${step.label || step.stepKey}${step.critical ? '（关键）' : ''}${step.errorMsg ? `：${step.errorMsg}` : ''}`)
              }
            }
          }
          parts.push(healthLines.join('\n'))
        }
      }

      if (wants('outlines')) {
        const coreOutline = core?.coreOutline?.trim() ?? ''
        const synopsis = core?.synopsis?.trim() ?? ''
        const identical = coreOutline.length > 0 && coreOutline === synopsis
        parts.push([
          english ? '## Outline sources' : '## 大纲对照',
          english
            ? '- coreOutline (novel_config): premise, central conflict, and ending direction.'
            : '- coreOutline（作品设定 / novel_config）：故事前提、主冲突与结局方向。',
          english
            ? '- synopsis (story_architecture): volume and chapter progression.'
            : '- synopsis（故事架构 / story_architecture）：分卷与章节推进。',
          english
            ? `- coreOutline: ${coreOutline ? `${coreOutline.length} chars` : 'empty'}`
            : `- 核心大纲：${coreOutline ? `${coreOutline.length} 字` : '空'}`,
          english
            ? `- synopsis: ${synopsis ? `${synopsis.length} chars` : 'empty'}`
            : `- 故事大纲：${synopsis ? `${synopsis.length} 字` : '空'}`,
          identical
            ? (english ? '- The two texts are currently identical.' : '- 两份文本目前完全一致。')
            : (coreOutline && synopsis
              ? (english
                ? '- The two texts differ. Treat them as independent facts and say which one you are using.'
                : '- 两份文本不一致。它们是两份独立事实，引用时请说明依据的是哪一份。')
              : (english ? '- One of the two outlines is still empty.' : '- 其中一份大纲仍为空。')),
        ].join('\n'))
      }

      if (wants('stats')) {
        const drafts = DraftRepository.listAll()
        const latestByChapter = new Map<number, { wordCount: number; version: number }>()
        for (const draft of drafts) {
          const current = latestByChapter.get(draft.chapterNumber)
          const version = draft.version ?? 0
          if (!current || version > current.version) {
            latestByChapter.set(draft.chapterNumber, { wordCount: draft.wordCount ?? 0, version })
          }
        }
        const totalWords = [...latestByChapter.values()].reduce((sum, item) => sum + item.wordCount, 0)
        const appearance = new Map<string, number>()
        for (const blueprint of blueprints) {
          for (const name of blueprint.characters ?? []) {
            appearance.set(name, (appearance.get(name) ?? 0) + 1)
          }
        }
        const appearanceLines = [...appearance.entries()]
          .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'zh-CN'))
          .slice(0, 20)
          .map(([name, count]) => english ? `- ${name}: ${count} chapters` : `- ${name}：${count} 章`)
        const threads = NarrativeThreadRepository.list()
        const openThreads = threads.filter(thread => thread.status !== 'resolved' && thread.status !== 'abandoned')
        parts.push([
          english ? '## Project stats' : '## 全书统计',
          english
            ? `- Latest-draft chapters: ${latestByChapter.size}; total words: ${totalWords}`
            : `- 有最新草稿的章节：${latestByChapter.size}；合计字数：${totalWords}`,
          english
            ? `- Narrative threads: ${threads.length} total, ${openThreads.length} still open`
            : `- 叙事线索：共 ${threads.length} 条，未回收 ${openThreads.length} 条`,
          appearanceLines.length > 0
            ? `${english ? 'Blueprint appearances:' : '蓝图出场：'}\n${appearanceLines.join('\n')}`
            : (english ? 'No blueprint appearances yet.' : '尚无蓝图出场记录。'),
        ].join('\n'))
      }

      if (wants('word_targets')) {
        const deviations = buildWordTargetDeviations()
        const target = core?.wordsPerChapter || 3000
        if (deviations.length === 0) {
          parts.push(english
            ? `## Minimum word count\nEvery adopted chapter meets the ${target}-word minimum. Chapters may be longer.`
            : `## 每章最少字数\n所有采用版都已达到每章最少 ${target} 字。可以多写。`)
        } else {
          parts.push([
            english ? `## Below minimum word count (minimum ${target})` : `## 未达每章最少字数（最少 ${target} 字）`,
            ...deviations.map(row => english
              ? `- Chapter ${row.chapterNumber}: ${row.wordCount} words (${row.delta})`
              : `- 第 ${row.chapterNumber} 章：${row.wordCount} 字（${row.delta}）`),
          ].join('\n'))
        }
      }

      if (wants('ledger')) {
        const entries = StoryLedgerRepository.list()
        if (entries.length === 0) {
          parts.push(english
            ? '## Setting ledger\nNo parameter records yet. Append hardware, milestones, organizations, money, or timeline facts with manage_knowledge_base (action: "append_ledger").'
            : '## 设定与参数登记\n还没有登记。可用 manage_knowledge_base（action: "append_ledger"）按章追加硬件、里程碑、组织、金额或时间线。')
        } else {
          parts.push(`${english ? '## Setting ledger' : '## 设定与参数登记'}\n${entries.map(entry => (
            english
              ? `- [${entry.category}] ${entry.entryKey} · ${entry.title} = ${entry.currentValue}`
              : `- [${entry.category}] ${entry.entryKey} · ${entry.title} = ${entry.currentValue}`
          )).join('\n')}`)
        }
      }

      if (wants('summaries')) {
        const rollups = StoryLedgerRepository.listRollups()
        if (rollups.length === 0) {
          parts.push(english
            ? '## Chapter summaries\nNo rolling summaries yet. After each chapter, write 3-5 sentences with manage_knowledge_base (action: "write_summary").'
            : '## 章节滚动摘要\n还没有摘要。每完成一章后用 manage_knowledge_base（action: "write_summary"）补 3-5 句。')
        } else {
          parts.push(`${english ? '## Chapter summaries' : '## 章节滚动摘要'}\n${rollups.map(item => (
            english
              ? `- Chapter ${item.chapterNumber}: ${item.summary}`
              : `- 第 ${item.chapterNumber} 章：${item.summary}`
          )).join('\n')}`)
        }
      }

      if (wants('blueprints')) {
        if (blueprints.length === 0) {
          parts.push(text('## 蓝图清单\n蓝图为空。可由「蓝图」助手通过 propose_chapter_blueprint 工具与作者共同规划并写入。', '## Blueprints\nThere are no blueprints yet. Plan and write chapter blueprints with the Blueprint assistant via propose_chapter_blueprint.'))
        } else {
          const sorted = [...blueprints].sort((a, b) => a.chapterNumber - b.chapterNumber)
          const shown = sorted.slice(0, MAX_CHAPTER_ROWS)
          const list = shown.map(blueprint => text(
            `  - 第 ${blueprint.chapterNumber} 章: ${blueprint.title || '无标题'}`,
            `  - Chapter ${blueprint.chapterNumber}: ${blueprint.title || 'Untitled'}`,
          )).join('\n')
          const truncated = sorted.length > shown.length
            ? text(`\n（共 ${sorted.length} 章，仅列出前 ${shown.length} 章）`, `\n(${sorted.length} chapters total; showing the first ${shown.length})`)
            : ''
          parts.push(`${text(`## 蓝图清单（${sorted.length} 个）`, `## Blueprints (${sorted.length})`)}\n${list}${truncated}\n\n${text(
            '使用 read_blueprint 并传入 chapter_number 读取某一章的完整规划。',
            'Use read_blueprint with chapter_number to read one chapter\'s full plan.',
          )}`)
        }
      }

      return {
        content: [{ type: 'text', text: parts.join('\n\n') }],
        details: {
          sections,
          chapters: blueprints.length,
          ...(wants('health')
            ? {
              finalizationPending: FinalizationRepository.listRecent(100).filter(record => (
                record.publicationStatus !== 'published' || Boolean(record.lastError)
              )).length,
              postProcessFailures: PostProcessRepository.listRuns(100).filter(run => (
                PostProcessRepository.getSteps(run.id).some(step => !step.ok)
              )).length,
            }
            : {}),
        },
      }
    },
  }
}
