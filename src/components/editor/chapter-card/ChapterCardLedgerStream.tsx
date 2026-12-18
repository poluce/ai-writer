/**
 * 章节细纲条目流 — 将筛选后的章节映射为阅读/紧凑/编辑三种呈现，
 * 并只在权威下一章条目旁注入写作入口。
 */

import { PenLine } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'
import type { ChapterBlueprint } from '../../../services/blueprint-domain'
import { ChapterCardForm, type ChapterCardFormProps } from '../ChapterCardForm'
import {
  resolveChapterEntryMode,
  type LedgerDensity,
} from './chapter-card-view-model'

export interface ChapterCardLedgerStreamProps {
  blueprints: readonly ChapterBlueprint[]
  projectDataReady: boolean
  nextWritableBlueprint: ChapterBlueprint | null | undefined
  editingChapterNumber: number | null
  density: LedgerDensity
  characterSuggestions: readonly string[]
  onStartEdit: (chapterNumber: number) => void
  onDoneEdit: () => void
  onUpdateField: ChapterCardFormProps['onUpdateField']
  onDeleteChapter: (selected: ChapterBlueprint) => void
  handleWriteChapter: (blueprint: ChapterBlueprint) => void
}

export function ChapterCardLedgerStream({
  blueprints,
  projectDataReady,
  nextWritableBlueprint,
  editingChapterNumber,
  density,
  characterSuggestions,
  onStartEdit,
  onDoneEdit,
  onUpdateField,
  onDeleteChapter,
  handleWriteChapter,
}: ChapterCardLedgerStreamProps) {
  const { text } = useI18n()

  return (
    <div className="chapter-ledger-stream">
      {blueprints.map(blueprint => {
        const isNextWritable = Boolean(
          projectDataReady
          && nextWritableBlueprint
          && blueprint.chapterNumber === nextWritableBlueprint.chapterNumber,
        )
        const entryMode = resolveChapterEntryMode(
          editingChapterNumber,
          density,
          blueprint.chapterNumber,
        )

        return (
          <ChapterCardForm
            key={blueprint.chapterNumber}
            blueprint={blueprint}
            mode={entryMode}
            isNextWritable={isNextWritable}
            characterSuggestions={characterSuggestions}
            writeButton={
              projectDataReady && nextWritableBlueprint && (
                blueprint.chapterNumber === nextWritableBlueprint.chapterNumber ? (
                  <Button
                    variant="ai"
                    size="sm"
                    onClick={() => handleWriteChapter(nextWritableBlueprint)}
                    title={text('以当前细纲信息生成草稿', 'Create a draft from this blueprint')}
                  >
                    <PenLine size={12} />
                    {text(
                      `写作第${nextWritableBlueprint.chapterNumber}章`,
                      `Write Chapter ${nextWritableBlueprint.chapterNumber}`,
                    )}
                  </Button>
                ) : null
              )
            }
            onStartEdit={() => onStartEdit(blueprint.chapterNumber)}
            onDoneEdit={onDoneEdit}
            onUpdateField={onUpdateField}
            onDeleteChapter={onDeleteChapter}
          />
        )
      })}
    </div>
  )
}
