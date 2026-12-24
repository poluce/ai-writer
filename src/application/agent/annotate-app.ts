import type { RendererActionResult } from '../../shared/agent-events'
import {
  formatDraftParagraphLocateFailure,
  locateDraftParagraph,
} from '../../shared/draft-paragraphs'
import {
  formatUnknownUiTarget,
  isUiTargetId,
} from '../../shared/ui-targets'
import { projectSessionContextFromProject } from '../../shared/project-session-context'
import { dbDraftGetFullWithSession, dbDraftGetLatestWithSession, dbDraftGetMetaWithSession } from '../../services/clients/draft-client'
import { getI18nState } from '../ui/i18n'
import { useEditorStore } from '../../stores/editor-store'
import { useProjectStore } from '../../stores/project-store'
import { useUiAnnotationStore } from '../../stores/ui-annotation-store'
import type { DraftStatus } from '../../shared/draft-status'
import { handleOperateApp } from './operate-app'
import {
  findDraftParagraphElement,
  findUiTargetElement,
  readOpenDraftContent,
  revealDraftParagraph,
  waitForUiTarget,
} from './ui-target-runtime'
function text(zh: string, en: string): string {
  return getI18nState().text(zh, en)
}

function fail(error: string): RendererActionResult {
  return { ok: false, error }
}

function ok(summary: string): RendererActionResult {
  return { ok: true, summary }
}

async function openChapterDraft(chapterNumber: number, draftId?: number): Promise<RendererActionResult | { content: string }> {
  const project = useProjectStore.getState().currentProject
  if (!project) return fail(text('未打开小说项目，无法打开章节草稿。', 'No novel project is open, so the chapter draft cannot be opened.'))
  const projectSession = projectSessionContextFromProject(project)
  if (!projectSession) return fail(text('项目会话已失效，请重新打开项目。', 'The project session has expired; reopen the project.'))

  const draftMeta = draftId
    ? await dbDraftGetMetaWithSession(projectSession, draftId, project.path)
    : await dbDraftGetLatestWithSession(projectSession, chapterNumber, project.path)
  if (!draftMeta) {
    return fail(text(
      `找不到第 ${chapterNumber} 章的草稿。`,
      `No draft found for Chapter ${chapterNumber}.`,
    ))
  }
  const full = await dbDraftGetFullWithSession(projectSession, draftMeta.id, project.path)
  const content = full?.content ?? ''
  const filePath = `vela://draft/${draftMeta.id}`
  useEditorStore.getState().openFile({
    id: filePath,
    name: draftMeta.chapterTitle || text(`第${draftMeta.chapterNumber}章`, `Chapter ${draftMeta.chapterNumber}`),
    type: 'chapter',
    filePath,
    content,
    savedContent: content,
    draftId: draftMeta.id,
    chapterNumber: draftMeta.chapterNumber,
    draftStatus: draftMeta.status as DraftStatus,
    projectKey: project.path,
  })
  return { content }
}

export async function handleAnnotateApp(action: {
  action: 'show' | 'clear' | 'clear_all'
  target?: string
  note?: string
  chapterNumber?: number
  quote?: string
  paragraphIndex?: number
  draftId?: number
  annotationId?: string
}): Promise<RendererActionResult> {
  const language = getI18nState().locale === 'en-US' ? 'en-US' : 'zh-CN'
  const store = useUiAnnotationStore.getState()

  if (action.action === 'clear_all') {
    store.clear()
    return ok(text('已清除全部界面标注', 'Cleared all interface annotations'))
  }
  if (action.action === 'clear') {
    if (action.annotationId) store.dismiss(action.annotationId)
    else store.clear()
    return ok(text('已清除界面标注', 'Cleared interface annotations'))
  }

  const note = action.note?.trim() ?? ''

  if (action.chapterNumber !== undefined) {
    const opened = await openChapterDraft(action.chapterNumber, action.draftId)
    if ('ok' in opened) return opened
    const live = readOpenDraftContent()
    const content = live ?? opened.content
    const located = locateDraftParagraph(content, {
      quote: action.quote,
      paragraphIndex: action.paragraphIndex,
    })
    if (!located.ok) {
      return fail(formatDraftParagraphLocateFailure(located.failure, language))
    }
    if (typeof document !== 'undefined') {
      const revealed = await revealDraftParagraph(located.paragraph.index, located.paragraph.lineNumber)
      if (!revealed && !findDraftParagraphElement(located.paragraph.index)) {
        return fail(text(
          `已打开第 ${action.chapterNumber} 章草稿，但第 ${located.paragraph.index} 段当前不可见。`,
          `Opened the Chapter ${action.chapterNumber} draft, but paragraph ${located.paragraph.index} is not currently visible.`,
        ))
      }
    }
    store.show({
      anchor: {
        kind: 'draft-paragraph',
        chapterNumber: action.chapterNumber,
        paragraphIndex: located.paragraph.index,
      },
      note,
    })
    return ok(text(
      `已在第 ${action.chapterNumber} 章第 ${located.paragraph.index} 段旁显示标注`,
      `Annotated paragraph ${located.paragraph.index} of Chapter ${action.chapterNumber}`,
    ))
  }

  const target = action.target?.trim() ?? ''
  if (!target) {
    return fail(text('显示标注时必须提供 target，或提供 chapter_number 以标注草稿段落。', 'Showing an annotation requires target, or chapter_number to annotate a draft paragraph.'))
  }
  if (!isUiTargetId(target)) {
    return fail(formatUnknownUiTarget(target, language))
  }

  const operated = await handleOperateApp({ action: 'open', target })
  if (!operated.ok) return operated

  if (typeof document !== 'undefined') {
    const element = await waitForUiTarget(target) ?? findUiTargetElement(target)
    if (!element) {
      return fail(text(`界面目标「${target}」当前不可见，无法放置标注。`, `Interface target "${target}" is not currently visible, so the annotation cannot be placed.`))
    }
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  store.show({
    anchor: { kind: 'ui-target', targetId: target },
    note,
  })
  return ok(text(`已在 ${target} 旁显示标注`, `Annotated ${target}`))
}
