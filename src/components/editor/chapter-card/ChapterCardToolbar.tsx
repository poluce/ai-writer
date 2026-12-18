/**
 * 章节细纲工具栏 — 角色/微操筛选、关键字搜索与阅读密度切换。
 */

import { Search, X } from 'lucide-react'
import { useI18n } from '../../i18n/use-i18n'
import { roleLabel } from '../chapter-card-shared'
import {
  FILTER_ALL,
  FILTER_GUIDANCE,
  type LedgerDensity,
} from './chapter-card-view-model'

export interface ChapterCardToolbarProps {
  availableRoles: readonly string[]
  hasAnyGuidance: boolean
  roleFilter: string
  searchQuery: string
  density: LedgerDensity
  onRoleFilterChange: (role: string) => void
  onSearchQueryChange: (query: string) => void
  onDensityChange: (density: LedgerDensity) => void
}

export function ChapterCardToolbar({
  availableRoles,
  hasAnyGuidance,
  roleFilter,
  searchQuery,
  density,
  onRoleFilterChange,
  onSearchQueryChange,
  onDensityChange,
}: ChapterCardToolbarProps) {
  const { text } = useI18n()

  return (
    <div className="chapter-ledger-toolbar">
      <div className="chapter-ledger-filters">
        <button
          type="button"
          className={`chapter-ledger-chip${roleFilter === FILTER_ALL ? ' active' : ''}`}
          onClick={() => onRoleFilterChange(FILTER_ALL)}
        >
          {text('全部', 'All')}
        </button>
        {availableRoles.map(role => (
          <button
            key={role}
            type="button"
            className={`chapter-ledger-chip${roleFilter === role ? ' active' : ''}`}
            onClick={() => onRoleFilterChange(role)}
          >
            {roleLabel(role, text)}
          </button>
        ))}
        {(hasAnyGuidance || roleFilter === FILTER_GUIDANCE) && (
          <button
            type="button"
            className={`chapter-ledger-chip${roleFilter === FILTER_GUIDANCE ? ' active' : ''}`}
            onClick={() => onRoleFilterChange(FILTER_GUIDANCE)}
          >
            {text('有微操', 'Guidance')}
          </button>
        )}
      </div>

      <div className="chapter-ledger-toolbar-right">
        <div className="chapter-ledger-search">
          <Search size={12} className="chapter-ledger-search-icon" />
          <input
            type="text"
            className="chapter-ledger-search-input"
            value={searchQuery}
            onChange={event => onSearchQueryChange(event.target.value)}
            placeholder={text('筛查章名或角色', 'Filter title or cast')}
            aria-label={text('筛查章节细纲', 'Filter chapter blueprints')}
          />
          {searchQuery && (
            <button
              type="button"
              className="chapter-ledger-search-clear"
              onClick={() => onSearchQueryChange('')}
              aria-label={text('清除搜索', 'Clear filter')}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div className="chapter-ledger-seg" role="group" aria-label={text('视图密度', 'View density')}>
          <button
            type="button"
            className={`chapter-ledger-seg-btn${density === 'read' ? ' active' : ''}`}
            onClick={() => onDensityChange('read')}
          >
            {text('细纲阅读', 'Detail')}
          </button>
          <button
            type="button"
            className={`chapter-ledger-seg-btn${density === 'compact' ? ' active' : ''}`}
            onClick={() => onDensityChange('compact')}
          >
            {text('紧凑提纲', 'Outline')}
          </button>
        </div>
      </div>
    </div>
  )
}
