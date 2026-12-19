import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { normalizeSourceEol } from '../../../source-contract'

function source(file: string) {
  return normalizeSourceEol(readFileSync(resolve(process.cwd(), file), 'utf8'))
}

function ipcChannelContracts() {
  return readdirSync(resolve(process.cwd(), 'src/shared/ipc'))
    .filter(name => name.endsWith('.ts'))
    .sort()
    .map(name => source(`src/shared/ipc/${name}`))
    .join('\n')
}

function dbControllers() {
  const dbDir = resolve(process.cwd(), 'electron/controllers/db')
  const splitModules = readdirSync(dbDir)
    .filter(name => name.endsWith('.ts'))
    .sort()
    .map(name => source(`electron/controllers/db/${name}`))
  return [source('electron/controllers/db-controller.ts'), ...splitModules].join('\n')
}

describe('generated content deletion affordances', () => {
  it('keeps all-generated-content clearing in the project menu without crowding the tree header', () => {
    const projectTree = source('src/components/panels/sidebar/ProjectTree.tsx')

    expect(projectTree).toContain('清除项目生成内容')
    expect(projectTree).toContain("text('清除项目生成内容', 'Clear generated project data')")
    expect(projectTree).toContain('disabled={clearDisabled}')
    expect(projectTree).toContain('setClearDialogOpen(true)')
  })

  it('localizes architecture document fallback and refresh affordance', () => {
    const archFileViewer = source('src/components/editor/ArchFileViewer.tsx')

    expect(archFileViewer).toContain("text('架构文档', 'Architecture document')")
    expect(archFileViewer).toContain("text('从磁盘重新加载（AI 生成完成后可点击刷新）', 'Reload from disk (refresh after AI generation completes)')")
  })

  it('supports deleting one blueprint and clearing all blueprints through persisted IPC', () => {
    const chapterCards = [
      source('src/components/editor/ChapterCardEditor.tsx'),
      source('src/components/editor/ChapterCardForm.tsx'),
    ].join('\n')
    const dbController = dbControllers()
    const ipcChannels = ipcChannelContracts()

    expect(chapterCards).toContain('删除此章')
    expect(chapterCards).toContain('清空全部细纲')
    expect(chapterCards).toContain('dbBlueprintDeleteWithSession(')
    expect(dbController).toContain("'db:blueprint-delete'")
    expect(ipcChannels).toContain("'db:blueprint-delete'")
  })

  it('supports deleting generated drafts and finalized manuscript chapters through persisted IPC', () => {
    const draftBox = source('src/components/panels/sidebar/DraftBoxGroup.tsx')
    const manuscript = source('src/components/panels/sidebar/ManuscriptGroup.tsx')
    const finalizedDeletion = source('src/components/panels/sidebar/finalized-chapter-deletion.ts')
    const dbController = dbControllers()
    const ipcChannels = ipcChannelContracts()

    expect(draftBox).toContain('删除这一稿')
    expect(draftBox).toContain('dbDraftDeleteWithSession(')
    expect(draftBox).toContain('deleteFinalizedChapter')
    expect(manuscript).toContain('删除正文')
    expect(manuscript).toContain('deleteFinalizedChapter')
    expect(manuscript).toContain('chapterListIncompleteDeletionsWithSession(')
    expect(manuscript).toContain('chapterRetryDeletionWithSession(')
    expect(manuscript).toContain('重试清理')
    expect(finalizedDeletion).toContain('chapterDeleteFinalizedWithSession(')
    expect(finalizedDeletion).toContain('emitRefreshResource(')
    expect(dbController).toContain("'db:draft-delete'")
    expect(ipcChannels).toContain("'chapter:delete-finalized'")
  })

  it('offers explicit legacy recovery and refreshes deletion receipts from both finalized surfaces', () => {
    const draftBox = source('src/components/panels/sidebar/DraftBoxGroup.tsx')
    const manuscript = source('src/components/panels/sidebar/ManuscriptGroup.tsx')
    const finalizedDeletion = source('src/components/panels/sidebar/finalized-chapter-deletion.ts')
    const eventBus = source('src/shared/event-bus.ts')
    const uiEvents = source('src/application/ui/events.ts')

    expect(finalizedDeletion).toContain('chapterConfirmLegacyKnowledgeAbsentWithSession(')
    expect(finalizedDeletion).toContain('我已人工核对/清理')
    expect(finalizedDeletion).toContain('I have manually checked or cleaned')
    expect(finalizedDeletion).toContain(String.raw`\n`)
    expect(finalizedDeletion).not.toContain(String.raw`\\n`)
    expect(finalizedDeletion).toContain('emitChapterDeletionUpdated(')
    expect(uiEvents).toContain("globalEventBus.emit('CHAPTER_DELETION_UPDATED'")
    expect(eventBus).toContain("| 'CHAPTER_DELETION_UPDATED'")
    expect(manuscript).toContain('onChapterDeletionUpdated(')
    expect(uiEvents).toContain("globalEventBus.on('CHAPTER_DELETION_UPDATED'")
    expect(manuscript).toContain('确认人工核对并继续')
    expect(draftBox).not.toContain('reloadDrafts')
    expect(manuscript).not.toContain('reloadDrafts')
    expect(finalizedDeletion).not.toContain('reloadDrafts:')
  })

  it('supports clearing the entire knowledge base from the knowledge page', () => {
    const knowledgePage = source('src/components/pages/KnowledgeOverview.tsx')
    const knowledgeService = source('src/services/knowledge-service.ts')
    const kbController = source('electron/controllers/kb-controller.ts')
    const ipcChannels = ipcChannelContracts()

    expect(knowledgePage).toContain('清空知识库')
    expect(knowledgePage).toContain('const handleClearKnowledgeBase = async () =>')
    expect(knowledgePage).toContain('captureProjectSession(currentProject)')
    expect(knowledgePage).toContain('isProjectSessionCurrent(projectSession)')
    expect(knowledgePage).toContain('kbClearAllWithSession(projectSession, expectedProjectPath)')
    expect(knowledgeService).toContain('kbClearAll(expectedProjectPath)')
    expect(kbController).toContain("'kb:clear-all'")
    expect(ipcChannels).toContain("'kb:clear-all'")
  })

  it('supports deleting recent and current projects through persisted IPC', () => {
    const projectTree = source('src/components/panels/sidebar/ProjectTree.tsx')
    const projectStore = source('src/stores/project-store.ts')
    const projectController = source('electron/controllers/project-controller.ts')
    const ipcChannels = ipcChannelContracts()

    expect(projectTree).toContain('删除项目')
    expect(projectStore).toContain('deleteProject')
    expect(projectController).toContain("'project:delete'")
    expect(ipcChannels).toContain("'project:delete'")
  })

  it('supports clearing individual novel config sections with confirmation', () => {
    const novelConfigEditor = [
      'src/components/editor/NovelConfigEditor.tsx',
      ...readdirSync(resolve(process.cwd(), 'src/components/editor/novel-config'))
        .filter(name => name.endsWith('.ts') || name.endsWith('.tsx'))
        .sort()
        .map(name => `src/components/editor/novel-config/${name}`),
    ].map(source).join('\n')
    const settingSections = source('src/components/editor/SettingSections.tsx')

    expect(settingSections).toContain('onClear')
    expect(settingSections).toContain("text('清除', 'Clear')")
    expect(novelConfigEditor).toContain('handleFieldClear')
    expect(novelConfigEditor).toContain("confirmText: text('清除', 'Clear')")
    expect(novelConfigEditor).toContain("onClear={() => void handleFieldClear('coreOutline'")
  })
})
