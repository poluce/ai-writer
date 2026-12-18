/**
 * 草稿冻结源与修订合并的纯守卫：只判断身份/正文是否仍匹配，不读写 store。
 */
import type { FrozenDraftSourceIdentity } from '../../../application/workflows/chapter-workflow'
import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { ExpectedDraftSource } from '../../../shared/contracts/draft'
import type { DraftStatus } from '../../../shared/draft-status'
import type { I18nText } from '../../i18n/use-i18n'
import type { DraftEditorMeta, DraftSnapshot } from './draft-editor-model'

export type RevisionStaleReason = 'missing-source' | 'source-mismatch'

/** 旧 Tab 可能尚未写入 draftId；此时不因身份缺失拒绝目标。 */
export function isDraftTargetTab(tab: EditorTab | undefined, draftId: number): tab is EditorTab {
  return !!tab && (tab.draftId === undefined || tab.draftId === draftId)
}

/** 冻结当前草稿身份，供 AI 操作在异步落盘后核对同一草稿与同一修订。 */
export function buildFrozenDraftSource(
  meta: Pick<DraftEditorMeta, 'id' | 'chapterNumber' | 'version' | 'status'>,
  tab: Pick<EditorTab, 'draftStatus' | 'contentRevision'>,
): FrozenDraftSourceIdentity {
  return Object.freeze({
    id: meta.id,
    chapterNumber: meta.chapterNumber,
    version: meta.version,
    status: tab.draftStatus ?? meta.status,
    contentRevision: tab.contentRevision ?? 0,
  })
}

/** 确认后的正文、修订代次与草稿身份任一变化都视为 AI 源已失效。 */
export function matchesFrozenDraftSource(
  tab: EditorTab | undefined,
  body: string,
  sourceDraft: FrozenDraftSourceIdentity,
): boolean {
  if (!tab) return false
  return tab.content === body
    && (tab.contentRevision ?? 0) === sourceDraft.contentRevision
    && (tab.draftId === undefined || tab.draftId === sourceDraft.id)
    && (tab.chapterNumber === undefined || tab.chapterNumber === sourceDraft.chapterNumber)
    && (tab.draftStatus === undefined || tab.draftStatus === sourceDraft.status)
}

/** 异步读取期间草稿必须仍干净且停在同一保存快照上，才允许继续提交/合并。 */
export function matchesCleanDraftSnapshot(
  tab: EditorTab | undefined,
  snapshot: DraftSnapshot,
): tab is EditorTab {
  return !!tab
    && !tab.dirty
    && tab.content === snapshot.content
    && (tab.contentRevision ?? 0) === snapshot.contentRevision
}

export interface RevisionSourceExpectation {
  id: number
  chapterNumber: number
  version: number
  status: DraftStatus
}

/** 修订只能合并进其生成时源稿；旧修订缺少源稿或当前草稿已漂移时降级为只读查看。 */
export function classifyRevisionStaleReason(input: {
  source: ExpectedDraftSource | null | undefined
  expected: RevisionSourceExpectation
  currentSavedContent: string
}): RevisionStaleReason | null {
  const { source, expected, currentSavedContent } = input
  if (!source) return 'missing-source'
  if (source.id !== expected.id
    || source.chapterNumber !== expected.chapterNumber
    || source.version !== expected.version
    || source.status !== expected.status
    || source.content !== currentSavedContent) {
    return 'source-mismatch'
  }
  return null
}

export function formatRevisionStaleReason(reason: RevisionStaleReason | null, text: I18nText): string | null {
  if (reason === 'missing-source') {
    return text(
      '旧修订稿缺少生成时源稿，修订仍可查看但不能合并。',
      'This legacy revision has no generation source. It remains viewable but cannot be merged.',
    )
  }
  if (reason === 'source-mismatch') {
    return text(
      '当前草稿已不是该修订稿的生成时源稿，修订仍可查看但不能合并。',
      'The current draft no longer matches this revision’s generation source. It remains viewable but cannot be merged.',
    )
  }
  return null
}
