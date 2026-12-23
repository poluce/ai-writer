/**
 * 章节细纲目录 — 随筛选结果与滚动位置联动高亮当前章节。
 */

import type { ChapterBlueprint } from '../../../services/blueprint-domain'
import { useI18n } from '../../i18n/use-i18n'
import { isTocChapterActive } from './chapter-card-view-model'
import { HoverTip } from '../../ui/HoverTip'

export interface ChapterCardTocProps {
  blueprints: readonly ChapterBlueprint[]
  activeTocChapter: number | null
  onSelectChapter: (chapterNumber: number) => void
}

export function ChapterCardToc({
  blueprints,
  activeTocChapter,
  onSelectChapter,
}: ChapterCardTocProps) {
  const { text } = useI18n()
  const firstVisibleChapterNumber = blueprints[0]?.chapterNumber ?? null

  return (
    <nav
      className="chapter-ledger-toc"
      aria-label={text('章节目录', 'Chapter index')}
    >
      <div className="chapter-ledger-toc-head">
        <span>{text('目录', 'Index')}</span>
        <span className="chapter-ledger-toc-count">
          {text(`${blueprints.length} 章`, `${blueprints.length}`)}
        </span>
      </div>
      {blueprints.map(blueprint => {
        const isActive = isTocChapterActive(
          activeTocChapter,
          blueprint.chapterNumber,
          firstVisibleChapterNumber ?? blueprint.chapterNumber,
        )
        return (
          <button
            key={blueprint.chapterNumber}
            type="button"
            className={`chapter-ledger-toc-item${isActive ? ' active' : ''}`}
            onClick={() => onSelectChapter(blueprint.chapterNumber)}
          >
            <span className="chapter-ledger-toc-num">
              {String(blueprint.chapterNumber).padStart(2, '0')}
            </span>
            <span className="chapter-ledger-toc-title">
              {blueprint.title || text('未命名', 'Untitled')}
            </span>
            {blueprint.userGuidance.trim() && (
              <HoverTip content={text('已有作者微操指导', 'Author guidance is available')}>
              <span
                className="chapter-ledger-toc-dot"
                aria-hidden="true"
              />
              </HoverTip>
            )}
          </button>
        )
      })}
    </nav>
  )
}
