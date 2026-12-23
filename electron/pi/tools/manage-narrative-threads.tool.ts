import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { isProjectDatabaseOpen } from '../../database-lifecycle'
import { capturePiProjectContext } from '../project-context'
import { NarrativeThreadRepository } from '../../repositories/narrative-thread-repository'
import { seedProjectRecords } from './project-record-ops'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import { joinAvailableValues } from './tool-outcome'

export const NARRATIVE_THREAD_ACTIONS = [
  'create_plan',
  'update_plan',
  'delete_plan',
  'confirm_event',
  'seed_plans',
  'commit_plans',
] as const

export const NARRATIVE_EVENT_TYPES = ['planted', 'progressing', 'resolved', 'abandoned'] as const

type NarrativeThreadAction = (typeof NARRATIVE_THREAD_ACTIONS)[number]
type NarrativeEventType = (typeof NARRATIVE_EVENT_TYPES)[number]

function resolveAction(raw: string): NarrativeThreadAction {
  if (raw === 'create_plan' || raw === '新建计划' || raw === '新增线索') return 'create_plan'
  if (raw === 'update_plan' || raw === '修改计划' || raw === '更新线索') return 'update_plan'
  if (raw === 'delete_plan' || raw === '删除计划' || raw === '删除线索') return 'delete_plan'
  if (raw === 'confirm_event' || raw === '确认事件' || raw === '记录事件') return 'confirm_event'
  if (raw === 'seed_plans' || raw === '批量候选' || raw === '从蓝图立项') return 'seed_plans'
  if (raw === 'commit_plans' || raw === '确认立项') return 'commit_plans'
  return 'create_plan'
}

const Schema = Type.Object({
  action: StringEnum(NARRATIVE_THREAD_ACTIONS, {
    description: 'Operation: "create_plan", "update_plan", "delete_plan", "confirm_event", "seed_plans" (preview thread candidates from drafts and blueprints), or "commit_plans" (save confirmed candidates). Use read_narrative_threads to inspect existing threads first.',
  }),
  thread_id: Type.Optional(Type.Integer({
    minimum: 1,
    description: 'Target narrative thread ID. Required for update_plan, delete_plan, and confirm_event.',
  })),
  title: Type.Optional(Type.String({
    description: 'Thread title (required for create_plan).',
  })),
  type: Type.Optional(Type.String({
    description: 'Thread type, for example 伏笔, 支线, 长期承诺 (required for create_plan)。',
  })),
  target_start_chapter: Type.Optional(Type.Integer({
    minimum: 1,
    description: 'First chapter the thread is expected to cover (required for create_plan).',
  })),
  target_end_chapter: Type.Optional(Type.Integer({
    minimum: 1,
    description: 'Last chapter by which the thread should be resolved (required for create_plan).',
  })),
  author_intent: Type.Optional(Type.String({
    description: 'The author intent: what this thread should accomplish (required for create_plan).',
  })),
  draft_id: Type.Optional(Type.Integer({
    minimum: 1,
    description: 'Draft ID that provides the evidence for confirm_event. Unfinalized drafts are allowed; the event is stored as draft evidence until the chapter is finalized.',
  })),
  event_type: Type.Optional(StringEnum(NARRATIVE_EVENT_TYPES, {
    description: 'Event type for confirm_event: "planted", "progressing", "resolved", or "abandoned".',
  })),
  evidence: Type.Optional(Type.String({
    description: 'Short verbatim excerpt copied from the bound draft (required for confirm_event).',
  })),
  reason: Type.Optional(Type.String({
    description: 'Why this event matters for the thread (optional for confirm_event).',
  })),
  commit: Type.Optional(Type.Boolean({
    description: 'seed_plans writes candidates only when true. Default false returns a preview.',
  })),
  plans: Type.Optional(Type.Array(Type.Object({
    title: Type.Optional(Type.String()),
    type: Type.Optional(Type.String()),
    target_start_chapter: Type.Optional(Type.Integer({ minimum: 1 })),
    target_end_chapter: Type.Optional(Type.Integer({ minimum: 1 })),
    author_intent: Type.Optional(Type.String()),
  }), { description: 'commit_plans 要写入的已确认线索候选' })),
})

/** 管理叙事线索计划与已确认事件；事件证据必须来自已定稿正文。 */
export function createManageNarrativeThreadsTool(
  language: WritingLanguage,
): AgentTool<typeof Schema, Record<string, unknown>> {
  const isEn = language === 'en-US'
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = isEn
    ? 'Create, update, or delete narrative thread plans (foreshadowing and subplots), and confirm planted/progressing/resolved/abandoned events from draft or finalized chapter text. Read existing threads with read_narrative_threads first; confirmed events must quote the bound draft verbatim. Draft evidence is usable during writing and is labeled separately from finalized evidence.'
    : '创建、修改或删除叙事线索计划（伏笔/支线），并基于草稿或定稿正文确认埋设、推进、回收或放弃事件。修改前先用 read_narrative_threads 查看现有线索；确认事件必须引用所绑定草稿里的原文证据。草稿证据可在写作阶段入库，读取时会与定稿证据分开标注。'

  return {
    name: 'manage_narrative_threads',
    label: 'Manage Narrative Threads',
    description,
    parameters: Schema,
    isWriteOperation: () => true,
    execute: async (_id, params) => {
      if (!capturePiProjectContext() || !isProjectDatabaseOpen()) {
        throw new Error(text(
          '未打开小说项目：当前项目会话或数据库不可用。',
          'No novel project is currently open: the project session or database is unavailable.',
        ))
      }

      const action = resolveAction(String(params.action ?? 'create_plan').toLowerCase().trim())

      if (action === 'seed_plans' || action === 'commit_plans') {
        const candidates = action === 'seed_plans'
          ? seedProjectRecords().threads
          : (params.plans ?? []).map(plan => ({
            title: plan.title?.trim() ?? '',
            type: plan.type?.trim() || '伏笔',
            targetStartChapter: plan.target_start_chapter ?? 0,
            targetEndChapter: plan.target_end_chapter ?? 0,
            authorIntent: plan.author_intent?.trim() ?? '',
          }))
        if (candidates.length === 0) {
          return {
            content: [{ type: 'text', text: text(
              action === 'seed_plans'
                ? '没有从正文或蓝图生成线索候选。可在正文或蓝图里保留跨章重复出现的物件与悬念，或改用 create_plan 手工立项。'
                : 'commit_plans 没有收到可写入的候选。请先 seed_plans，再把确认后的 plans 传回来。',
              action === 'seed_plans'
                ? 'No thread candidates were generated from drafts or blueprints. Keep recurring objects or hooks across chapters, or create a plan manually.'
                : 'commit_plans received no candidates. Call seed_plans first, then pass back the confirmed plans.',
            ) }],
            details: { ok: true, empty: true, action, plans: [] },
          }
        }
        const shouldCommit = action === 'commit_plans' || params.commit === true
        if (!shouldCommit) {
          return {
            content: [{ type: 'text', text: [
              text(`### 线索候选（${candidates.length} 条，未落盘）`, `### Thread candidates (${candidates.length}, not saved)`),
              text('确认后请调用 commit_plans，或逐条 create_plan。', 'After confirmation, call commit_plans or create_plan one by one.'),
              ...candidates.map(plan => `- ${plan.title} · 第${plan.targetStartChapter}–${plan.targetEndChapter}章 · ${plan.authorIntent}`),
            ].join('\n') }],
            details: { ok: true, committed: false, action, plans: candidates },
          }
        }
        const created = candidates
          .filter(plan => plan.title && plan.authorIntent && plan.targetStartChapter >= 1 && plan.targetEndChapter >= plan.targetStartChapter)
          .map(plan => NarrativeThreadRepository.createPlan(plan))
        return {
          content: [{ type: 'text', text: text(
            `已写入 ${created.length} 条线索计划。未确认的候选没有落盘。`,
            `Wrote ${created.length} thread plans. Unconfirmed candidates were not saved.`,
          ) }],
          details: { ok: true, action, plans: created },
        }
      }

      if (action === 'create_plan') {
        const title = params.title?.trim() ?? ''
        const type = params.type?.trim() ?? ''
        const authorIntent = params.author_intent?.trim() ?? ''
        const start = params.target_start_chapter
        const end = params.target_end_chapter
        if (!title || !type || !authorIntent || !Number.isInteger(start) || !Number.isInteger(end)) {
          const missing = [
            !title ? 'title' : '',
            !type ? 'type' : '',
            !authorIntent ? 'author_intent' : '',
            !Number.isInteger(start) ? 'target_start_chapter' : '',
            !Number.isInteger(end) ? 'target_end_chapter' : '',
          ].filter(Boolean)
          throw new Error(text(
            `创建叙事线索缺少或无效：${missing.join('、')}。实际收到 title=${JSON.stringify(params.title ?? null)}，type=${JSON.stringify(params.type ?? null)}，author_intent=${JSON.stringify(params.author_intent ?? null)}，target_start_chapter=${String(start)}，target_end_chapter=${String(end)}。`,
            `Creating a thread is missing or has invalid fields: ${missing.join(', ')}. Received title=${JSON.stringify(params.title ?? null)}, type=${JSON.stringify(params.type ?? null)}, author_intent=${JSON.stringify(params.author_intent ?? null)}, target_start_chapter=${String(start)}, target_end_chapter=${String(end)}.`,
          ))
        }
        if (start! < 1 || end! < start!) {
          throw new Error(text(
            `目标章节范围无效：target_start_chapter=${start}，target_end_chapter=${end}。结束章必须不早于开始章，且开始章必须大于 0。`,
            `Invalid target chapter range: target_start_chapter=${start}, target_end_chapter=${end}. The end chapter must not be before the start chapter, and the start chapter must be greater than 0.`,
          ))
        }
        const created = NarrativeThreadRepository.createPlan({
          title,
          type,
          targetStartChapter: start!,
          targetEndChapter: end!,
          authorIntent,
        })
        return {
          content: [{
            type: 'text',
            text: text(
              `已创建叙事线索 #${created.id}「${created.title}」[${created.type}]，目标第 ${created.targetStartChapter}–${created.targetEndChapter} 章。`,
              `Created narrative thread #${created.id} "${created.title}" [${created.type}], targeting Chapters ${created.targetStartChapter}-${created.targetEndChapter}.`,
            ),
          }],
          details: { action, thread: created },
        }
      }

      const threadId = params.thread_id
      if (!Number.isInteger(threadId) || (threadId ?? 0) < 1) {
        throw new Error(text(
          `该操作需要正整数 thread_id，实际收到 ${String(params.thread_id)}。`,
          `This operation requires a positive thread_id; received ${String(params.thread_id)}.`,
        ))
      }

      if (action === 'update_plan') {
        const existing = NarrativeThreadRepository.getPlan(threadId!)
        if (!existing) {
          throw new Error(text(
            `叙事线索 #${threadId} 不存在。当前可用线索：${joinAvailableValues(NarrativeThreadRepository.list().map(thread => `#${thread.id} ${thread.title}`), 'zh-CN')}。`,
            `Narrative thread #${threadId} does not exist. Available threads: ${joinAvailableValues(NarrativeThreadRepository.list().map(thread => `#${thread.id} ${thread.title}`), 'en-US')}.`,
          ))
        }
        const start = params.target_start_chapter ?? existing.targetStartChapter
        const end = params.target_end_chapter ?? existing.targetEndChapter
        if (start < 1 || end < start) {
          throw new Error(text(
            '目标章节范围无效：结束章必须不早于开始章',
            'Invalid target chapter range: the end chapter must not be before the start chapter',
          ))
        }
        const updated = NarrativeThreadRepository.updatePlan(threadId!, {
          title: params.title?.trim() || existing.title,
          type: params.type?.trim() || existing.type,
          targetStartChapter: start,
          targetEndChapter: end,
          authorIntent: params.author_intent?.trim() || existing.authorIntent,
        })
        return {
          content: [{
            type: 'text',
            text: text(
              `已更新叙事线索 #${updated.id}「${updated.title}」，目标第 ${updated.targetStartChapter}–${updated.targetEndChapter} 章。`,
              `Updated narrative thread #${updated.id} "${updated.title}", targeting Chapters ${updated.targetStartChapter}-${updated.targetEndChapter}.`,
            ),
          }],
          details: { action, thread: updated },
        }
      }

      if (action === 'delete_plan') {
        const existing = NarrativeThreadRepository.getPlan(threadId!)
        if (!existing) {
          throw new Error(text(
            `叙事线索 #${threadId} 不存在。当前可用线索：${joinAvailableValues(NarrativeThreadRepository.list().map(thread => `#${thread.id} ${thread.title}`), 'zh-CN')}。`,
            `Narrative thread #${threadId} does not exist. Available threads: ${joinAvailableValues(NarrativeThreadRepository.list().map(thread => `#${thread.id} ${thread.title}`), 'en-US')}.`,
          ))
        }
        NarrativeThreadRepository.deletePlan(threadId!)
        return {
          content: [{
            type: 'text',
            text: text(
              `已删除叙事线索 #${threadId}「${existing.title}」，它的确认事件一并移除。`,
              `Deleted narrative thread #${threadId} "${existing.title}"; its confirmed events were removed too.`,
            ),
          }],
          details: { action, threadId },
        }
      }

      const draftId = params.draft_id
      const eventType = params.event_type
      const evidence = params.evidence?.trim() ?? ''
      if (!Number.isInteger(draftId) || (draftId ?? 0) < 1 || !eventType || !evidence) {
        const missing = [
          !Number.isInteger(draftId) || (draftId ?? 0) < 1 ? 'draft_id' : '',
          !eventType ? 'event_type' : '',
          !evidence ? 'evidence' : '',
        ].filter(Boolean)
        throw new Error(text(
          `确认事件缺少或无效：${missing.join('、')}。实际收到 thread_id=${String(threadId)}，draft_id=${String(draftId)}，event_type=${JSON.stringify(eventType ?? null)}，evidence=${evidence ? '已提供' : '空'}。`,
          `Confirming an event is missing or has invalid fields: ${missing.join(', ')}. Received thread_id=${String(threadId)}, draft_id=${String(draftId)}, event_type=${JSON.stringify(eventType ?? null)}, evidence=${evidence ? 'provided' : 'empty'}.`,
        ))
      }
      try {
        const event = NarrativeThreadRepository.confirmEvent({
          planId: threadId!,
          draftId: draftId!,
          type: eventType as NarrativeEventType,
          evidence,
          reason: params.reason?.trim() ?? '',
        })
        return {
          content: [{
            type: 'text',
            text: text(
              `已记录叙事线索 #${threadId} 的事件：第 ${event.chapterNumber} 章 ${event.chapterTitle}【${eventType}】「${event.evidence}」（${event.evidenceStage === 'finalized' ? '定稿证据' : '草稿证据'}）。`,
              `Recorded an event for narrative thread #${threadId}: Chapter ${event.chapterNumber} ${event.chapterTitle} [${eventType}] "${event.evidence}" (${event.evidenceStage} evidence).`,
            ),
          }],
          details: { action, event },
        }
      } catch (error) {
        throw new Error(text(
          `无法确认线索事件：${error instanceof Error ? error.message : '未知错误'}。`,
          `Could not confirm the thread event: ${error instanceof Error ? error.message : String(error)}.`,
        ))
      }
    },
  }
}
