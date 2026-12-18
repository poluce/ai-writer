/**
 * 章节细纲横幅 — 旧版误导入正文的显式恢复入口与权威定稿错误提示。
 */

import { AlertTriangle, Trash2 } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'

export interface ChapterCardBannersProps {
  canRecoverLegacyImportedText: boolean
  legacyImportedTextRecoveryChapter: number | null
  recoveringLegacyImportedText: boolean
  authorityError: string | null
  showAuthorityError: boolean
  handleClearLegacyImportedText: () => void
}

export function ChapterCardBanners({
  canRecoverLegacyImportedText,
  legacyImportedTextRecoveryChapter,
  recoveringLegacyImportedText,
  authorityError,
  showAuthorityError,
  handleClearLegacyImportedText,
}: ChapterCardBannersProps) {
  const { text } = useI18n()

  return (
    <>
      {canRecoverLegacyImportedText && (
        <div className="chapter-ledger-banner">
          <div className="flex min-w-0 items-start gap-2" style={{ color: 'var(--color-text-secondary)' }}>
            <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" style={{ color: 'var(--color-warning)' }} />
            <p className="max-w-3xl leading-5">
              {text(
                `检测到后续正文但第 ${legacyImportedTextRecoveryChapter} 章尚未写作，可能是旧版导入功能误导入的参考原文。系统不会自动清除任何内容；确认“清除误导入正文”后会保留角色、故事架构、章节细纲与知识库，并可从第 ${legacyImportedTextRecoveryChapter} 章开始写作。`,
                `Later manuscript text exists while Chapter ${legacyImportedTextRecoveryChapter} has not been written. This may be reference text incorrectly imported by a legacy import feature. Nothing is cleared automatically; after you confirm “Clear incorrectly imported text”, characters, story architecture, chapter blueprints, and the knowledge base are kept, and you can start writing from Chapter ${legacyImportedTextRecoveryChapter}.`,
              )}
            </p>
          </div>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleClearLegacyImportedText}
            disabled={recoveringLegacyImportedText}
          >
            <Trash2 size={12} />
            {recoveringLegacyImportedText
              ? text('清除中...', 'Clearing...')
              : text('清除误导入正文', 'Clear incorrectly imported text')}
          </Button>
        </div>
      )}

      {showAuthorityError && (
        <div
          className="chapter-ledger-banner"
          style={{ color: 'var(--color-warning-text)' }}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" style={{ color: 'var(--color-warning)' }} />
            <p className="leading-5">{authorityError}</p>
          </div>
        </div>
      )}
    </>
  )
}
