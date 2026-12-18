/**
 * 章节细纲空态 — 尚无细纲时的规划/新建入口，以及筛选无结果时的重置入口。
 */

import { BookOpen, Plus, Search, Sparkles } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'

export interface ChapterCardEmptyBlueprintStateProps {
  canPlanBlueprints: boolean
  canAddChapter: boolean
  onPlanBlueprints: () => void
  onAddChapter: () => void
}

export function ChapterCardEmptyBlueprintState({
  canPlanBlueprints,
  canAddChapter,
  onPlanBlueprints,
  onAddChapter,
}: ChapterCardEmptyBlueprintStateProps) {
  const { text } = useI18n()

  return (
    <div className="chapter-ledger-empty-sheet">
      <BookOpen size={30} style={{ opacity: 0.45 }} />
      <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
        {text('暂无细纲', 'No blueprints yet')}
      </div>
      <p className="max-w-md text-xs leading-relaxed">
        {text(
          '可用「AI 规划细纲」交给细纲助手一起拆解细纲，或点击右上角手动新建一章。',
          'Use “Plan with AI” to outline with the Blueprint assistant, or create a chapter manually.',
        )}
      </p>
      <div className="flex items-center gap-2 pt-1">
        <Button
          variant="ai"
          size="default"
          onClick={onPlanBlueprints}
          disabled={!canPlanBlueprints}
        >
          <Sparkles size={12} />
          {text('AI 规划细纲', 'Plan with AI')}
        </Button>
        <Button
          variant="outline"
          size="default"
          onClick={onAddChapter}
          disabled={!canAddChapter}
        >
          <Plus size={12} />
          {text('手动新建', 'Create manually')}
        </Button>
      </div>
    </div>
  )
}

export interface ChapterCardNoMatchingStateProps {
  onResetFilters: () => void
}

export function ChapterCardNoMatchingState({ onResetFilters }: ChapterCardNoMatchingStateProps) {
  const { text } = useI18n()

  return (
    <div className="chapter-ledger-empty-sheet">
      <Search size={26} style={{ opacity: 0.4 }} />
      <p className="text-xs">
        {text('没有符合当前筛选条件的章节细纲。', 'No chapter blueprints match the current filter.')}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={onResetFilters}
      >
        {text('重置筛选', 'Reset filters')}
      </Button>
    </div>
  )
}
