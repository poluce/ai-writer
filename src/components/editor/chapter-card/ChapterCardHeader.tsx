/**
 * 章节细纲页头 — 标题、章节计数、下一待写快捷入口、自动保存状态、
 * 规划/新建主操作以及二次菜单（重新加载、清空全部细纲）。
 * 菜单开合与外部点击/Escape 关闭由本组件自持；工具栏由协调层作为插槽传入。
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Button } from '../../ui/Button'
import { MenuItem } from '../../ui/MenuItem'
import { useI18n } from '../../i18n/use-i18n'
import type { ChapterBlueprint } from '../../../services/blueprint-domain'
import type {
  AutoSaveState,
  ChapterCardCapabilities,
} from './chapter-card-view-model'

export interface ChapterCardHeaderProps {
  visibleBlueprints: readonly ChapterBlueprint[]
  projectDataReady: boolean
  nextWritableBlueprint: ChapterBlueprint | null | undefined
  resolvedAutoSaveState: AutoSaveState
  autoSaveSettled: boolean
  saveLabel: string
  loading: boolean
  capabilities: ChapterCardCapabilities
  /** 清空全部入口文案与确认弹窗标题保持一致，由协调层统一传入。 */
  clearAllLabel: string
  toolbar?: ReactNode
  onJumpToWritable: () => void
  onPlanBlueprints: () => void
  onAddChapter: () => void
  onReload: () => void
  onClearAll: () => void
}

export function ChapterCardHeader({
  visibleBlueprints,
  projectDataReady,
  nextWritableBlueprint,
  resolvedAutoSaveState,
  autoSaveSettled,
  saveLabel,
  loading,
  capabilities,
  clearAllLabel,
  toolbar,
  onJumpToWritable,
  onPlanBlueprints,
  onAddChapter,
  onReload,
  onClearAll,
}: ChapterCardHeaderProps) {
  const { text } = useI18n()
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false)
  const headerMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!headerMenuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(event.target as Node)) {
        setHeaderMenuOpen(false)
      }
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setHeaderMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [headerMenuOpen])

  return (
    <div className="chapter-ledger-head">
      <div className="chapter-ledger-title-row">
        <div>
          <h1 className="chapter-ledger-title">{text('章节细纲', 'Chapter briefs')}</h1>
          <p className="chapter-ledger-sub">
            <span>
              {visibleBlueprints.length > 0
                ? text(`共 ${visibleBlueprints.length} 章`, `${visibleBlueprints.length} chapters`)
                : text('尚未规划章节', 'No chapters yet')}
            </span>
            {projectDataReady && nextWritableBlueprint && (
              <>
                <span className="chapter-ledger-sep">·</span>
                <button
                  type="button"
                  className="chapter-ledger-next-link"
                  onClick={onJumpToWritable}
                >
                  {text(
                    `下一待写 第 ${nextWritableBlueprint.chapterNumber} 章`,
                    `Next to write: Chapter ${nextWritableBlueprint.chapterNumber}`,
                  )}
                </button>
              </>
            )}
            {visibleBlueprints.length > 0 && (
              <>
                <span className="chapter-ledger-sep">·</span>
                <span
                  className={`chapter-ledger-save ${resolvedAutoSaveState}`}
                  aria-live="polite"
                >
                  {autoSaveSettled ? <Check size={11} /> : null}
                  {saveLabel}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="chapter-ledger-head-actions">
          <Button
            variant="ai"
            size="default"
            onClick={onPlanBlueprints}
            disabled={!capabilities.canPlanBlueprints}
            title={text('交给细纲助手共同规划章节细纲', 'Collaborate with the Blueprint assistant on chapter outlines')}
          >
            <Sparkles size={12} />
            {text('AI 规划细纲', 'Plan with AI')}
          </Button>

          <Button
            variant="ghost"
            size="default"
            onClick={onAddChapter}
            disabled={!capabilities.canAddChapter}
            title={text('新建章节', 'New chapter')}
          >
            <Plus size={13} />
            {text('新建章', 'New chapter')}
          </Button>

          <div className="relative" ref={headerMenuRef}>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setHeaderMenuOpen(open => !open)}
              aria-expanded={headerMenuOpen}
              aria-label={text('细纲更多操作', 'More blueprint actions')}
              title={text('更多操作', 'More actions')}
            >
              <MoreHorizontal size={15} />
            </Button>
            {headerMenuOpen && (
              <div className="chapter-ledger-popover" role="menu">
                <MenuItem
                  label={text('重新加载', 'Reload')}
                  icon={<RefreshCw size={13} />}
                  disabled={loading}
                  onClick={() => {
                    setHeaderMenuOpen(false)
                    onReload()
                  }}
                />
                <div
                  className="my-1"
                  style={{ height: 1, backgroundColor: 'var(--color-border)' }}
                />
                <MenuItem
                  label={clearAllLabel}
                  icon={<Trash2 size={13} />}
                  danger
                  disabled={!capabilities.canClearAllBlueprints}
                  onClick={() => {
                    setHeaderMenuOpen(false)
                    onClearAll()
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {toolbar}
    </div>
  )
}
