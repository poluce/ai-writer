/**
 * 旧版导入正文的显式恢复入口。
 *
 * 旧版导入功能曾把参考原文误写为草稿和定稿；这里只提供经用户确认后的恢复操作，
 * 不自动判定或删除任何项目内容。恢复流程绑定调用时冻结的项目会话，清除正文产物
 * 后重新加载细纲与权威章节状态；角色、架构、细纲与知识库保持不动。
 */

import { useState, type RefObject } from 'react'
import { clearProjectData } from '../../../application/project/project-clear-service'
import type { ProjectSessionContext } from '../../../shared/ipc-channels'
import { confirm } from '../../ui/Confirm'
import { toast } from '../../ui/Toast'
import {
  errorMessage,
  isCurrentProjectSession,
  matchingDataProjectSession,
} from '../chapter-card-shared'
import type { LocalizeText } from './chapter-card-view-model'

export interface UseChapterCardLegacyRecoveryOptions {
  projectKey: string
  projectMatches: boolean
  text: LocalizeText
  dataProjectSessionRef: RefObject<ProjectSessionContext | null>
  loadBlueprints: () => Promise<void>
}

export interface ChapterCardLegacyRecoveryController {
  recoveringLegacyImportedText: boolean
  handleClearLegacyImportedText: () => Promise<void>
}

export function useChapterCardLegacyRecovery({
  projectKey,
  projectMatches,
  text,
  dataProjectSessionRef,
  loadBlueprints,
}: UseChapterCardLegacyRecoveryOptions): ChapterCardLegacyRecoveryController {
  const [recoveringLegacyImportedText, setRecoveringLegacyImportedText] = useState(false)

  async function handleClearLegacyImportedText(): Promise<void> {
    if (!projectMatches) return
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return

    const ok = await confirm(text(
      '仅当当前草稿和正文来自旧版导入功能时，才继续清除。\n\n此操作会永久清除草稿、定稿、审稿和摘要等正文产物；会保留角色、故事架构、章节细纲与知识库。若只是尚未生成下一章细纲，请取消并先补充细纲。',
      'Continue only if the current drafts and manuscript text came from the legacy import feature.\n\nThis permanently clears drafts, final manuscript text, reviews, and summaries. Characters, story architecture, chapter blueprints, and the knowledge base are kept. If the next blueprint is simply missing, cancel and add that blueprint first.',
    ), {
      title: text('清除误导入正文', 'Clear incorrectly imported text'),
      confirmText: text('清除误导入正文', 'Clear incorrectly imported text'),
      danger: true,
    })
    if (!ok || !isCurrentProjectSession(projectSession)) return

    setRecoveringLegacyImportedText(true)
    try {
      await clearProjectData({ generatedText: true }, projectSession)
      if (!isCurrentProjectSession(projectSession)) return
      await loadBlueprints()
      if (!isCurrentProjectSession(projectSession)) return
      toast.success(text(
        '已清除误导入的正文产物；现在可从第 1 章开始写作。',
        'Incorrectly imported text was cleared. You can now start writing from Chapter 1.',
      ))
    } catch (error) {
      if (!isCurrentProjectSession(projectSession)) return
      const message = errorMessage(error)
      toast.error(text(
        `清除误导入正文失败\n\n${message}`,
        `Could not clear incorrectly imported text.\n\n${message}`,
      ))
    } finally {
      if (isCurrentProjectSession(projectSession)) setRecoveringLegacyImportedText(false)
    }
  }

  return {
    recoveringLegacyImportedText,
    handleClearLegacyImportedText,
  }
}
