import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { loadSources } from '../../../helpers/dependency-graph'

function source(file: string): string {
  return readFileSync(resolve(process.cwd(), file), 'utf8')
}

const LOCALE_STORE = 'src/stores/locale-store.ts'
const EVENT_BUS = 'src/shared/event-bus.ts'
const componentSources = loadSources().filter(file => file.rel.startsWith('src/components/'))

describe('P4 UI decoupling contract', () => {
  it('keeps components free of direct locale-store imports', () => {
    const directImporters = componentSources
      .filter(file => file.imports.some(edge => edge.target === LOCALE_STORE))
      .map(file => file.rel)

    expect(directImporters).toEqual([])
  })

  it('keeps src/components/ui free of direct store imports', () => {
    const directStoreEdges = componentSources
      .filter(file => file.rel.startsWith('src/components/ui/'))
      .flatMap(file => file.imports
        .filter(edge => edge.target.startsWith('src/stores/'))
        .map(edge => `${file.rel} -> ${edge.target} [${edge.kind}]`))

    expect(directStoreEdges).toEqual([])
  })

  it('keeps components free of direct globalEventBus imports', () => {
    const directImporters = componentSources
      .filter(file => file.imports.some(edge => edge.target === EVENT_BUS))
      .map(file => file.rel)

    expect(directImporters).toEqual([])
  })

  it('routes component refresh and deletion events through application UI adapters', () => {
    const events = source('src/application/ui/events.ts')
    expect(events).toContain("globalEventBus.emit('REFRESH_RESOURCE'")
    expect(events).toContain("globalEventBus.on('REFRESH_RESOURCE'")
    expect(events).toContain("globalEventBus.emit('CHAPTER_DELETION_UPDATED'")
    expect(events).toContain("globalEventBus.on('CHAPTER_DELETION_UPDATED'")

    const refreshCallers = [
      'src/components/editor/chapter-card-shared.ts',
      'src/components/editor/ReviewReport.tsx',
      'src/components/editor/ChapterCardEditor.tsx',
      'src/components/pages/KnowledgeOverview.tsx',
      'src/components/panels/KnowledgePanel.tsx',
      'src/components/panels/sidebar/DraftBoxGroup.tsx',
      'src/components/panels/sidebar/ManuscriptGroup.tsx',
      'src/components/panels/sidebar/ProjectTree.tsx',
    ]
    for (const file of refreshCallers) {
      const content = source(file)
      expect(content, file).not.toContain('globalEventBus')
      expect(content, file).toMatch(/emitRefreshResource\(|onRefreshResource\(/)
    }

    const finalizedDeletion = source('src/components/panels/sidebar/finalized-chapter-deletion.ts')
    expect(finalizedDeletion).not.toContain('globalEventBus')
    expect(finalizedDeletion).toContain('emitRefreshResource(')
    expect(finalizedDeletion).toContain('emitChapterDeletionUpdated(')

    const manuscript = source('src/components/panels/sidebar/ManuscriptGroup.tsx')
    expect(manuscript).not.toContain('globalEventBus')
    expect(manuscript).toContain('onChapterDeletionUpdated(')
  })

  it('keeps the post-process status panel presentational and moves loading/events to its container', () => {
    const panel = source('src/components/ui/PostProcessStatusPanel.tsx')
    expect(panel).not.toContain('globalEventBus')
    expect(panel).not.toContain('shared/event-bus')
    expect(panel).not.toContain('stores/')
    expect(panel).not.toContain('readPostProcessStatus(')
    expect(panel).not.toContain('useProjectStore')
    expect(panel).toContain('status: PostProcessStatus | null')
    expect(panel).toContain('text: I18nText')
    expect(panel).toContain('onRetry?: (stepKey?: string) => void')
    expect(panel).toContain('onStatusLoad?: (hasFailure: boolean) => void')

    const container = source('src/components/editor/PostProcessStatusContainer.tsx')
    expect(container).toContain('readPostProcessStatus(')
    expect(container).toContain('onFinalizeComplete(')
    expect(container).toContain('onWorkflowComplete(')
    expect(container).toContain('captureProjectSession(')
    expect(container).not.toContain('globalEventBus')

    const draftEditor = source('src/components/editor/DraftEditor.tsx')
    expect(draftEditor).toContain("import { PostProcessStatusContainer } from './PostProcessStatusContainer'")
    expect(draftEditor).toContain('<PostProcessStatusContainer')
  })

  it('exposes a thin component-facing i18n adapter over the application UI core', () => {
    const hook = source('src/components/i18n/use-i18n.ts')
    expect(hook).toContain("export { getI18nState, useI18n } from '../../application/ui/i18n'")
    expect(hook).not.toMatch(/import .*stores\//)

    const core = source('src/application/ui/i18n.ts')
    expect(core).toContain("from '../../stores/locale-store'")
    expect(core).toContain('export function useI18n()')
    expect(core).toContain('export function getI18nState()')
  })
})
