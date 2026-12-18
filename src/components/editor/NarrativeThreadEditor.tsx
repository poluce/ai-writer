import { useEffect, useRef, useState } from 'react'

import { openBuiltinEditor } from '../../application/editor/editor-file-openers'
import { hasUsablePlotTreeEventSource, type PlotTreeSnapshot, type PlotTreeSourceReference } from '../../shared/plot-tree'
import { resolveNarrativeThreadDormantThreshold } from '../../shared/narrative-thread'
import {
  narrativeThreadCandidateGenerator,
  type NarrativeThreadCandidateGenerator,
} from '../../services/narrative-thread-candidate-generator'
import { generatePlotTree, type GeneratePlotTreeInput } from '../../services/plot-tree-generator'
import { useProjectStore } from '../../stores/project-store'
import { useI18n } from '../i18n/use-i18n'
import { openChapterFile } from '../panels/sidebar/sidebar-file-openers'
import { Button } from '../ui/Button'
import PlotTreeView from './PlotTreeView'
import NarrativeThreadAIDialog from './narrative-thread-editor/NarrativeThreadAIDialog'
import NarrativeThreadPlansView from './narrative-thread-editor/NarrativeThreadPlansView'
import { useNarrativeThreadAi } from './narrative-thread-editor/use-narrative-thread-ai'
import { useNarrativeThreadData } from './narrative-thread-editor/use-narrative-thread-data'
import { useNarrativeThreadEventForm } from './narrative-thread-editor/use-narrative-thread-event-form'
import { useNarrativeThreadModels } from './narrative-thread-editor/use-narrative-thread-models'
import { useNarrativeThreadPersistence } from './narrative-thread-editor/use-narrative-thread-persistence'
import { useNarrativeThreadPlanEditor } from './narrative-thread-editor/use-narrative-thread-plan-editor'
import { usePlotTreeController } from './narrative-thread-editor/use-plot-tree-controller'

interface NarrativeThreadEditorProps {
  projectKey: string
  candidateGenerator?: NarrativeThreadCandidateGenerator
  initialView?: 'plot-tree' | 'plans'
  viewRequest?: number
  plotTreeGenerator?: (request: GeneratePlotTreeInput) => Promise<PlotTreeSnapshot>
}

/**
 * Thin coordinator for the "剧情与线索" editor tab. It owns only tab
 * navigation, request-driven view switching, source-to-plan highlighting and
 * wiring between feature hooks and focused presentational components:
 *
 * - data loading: `useNarrativeThreadData`
 * - model selection: `useNarrativeThreadModels`
 * - plan CRUD / candidate / event writes: `useNarrativeThreadPersistence`
 * - plan form state: `useNarrativeThreadPlanEditor`
 * - inline beat form state: `useNarrativeThreadEventForm`
 * - AI candidate dialog session: `useNarrativeThreadAi`
 * - plot-tree load/generate/clear lifecycle: `usePlotTreeController`
 */
export default function NarrativeThreadEditor({
  projectKey,
  candidateGenerator = narrativeThreadCandidateGenerator,
  initialView = 'plans',
  viewRequest,
  plotTreeGenerator = generatePlotTree,
}: NarrativeThreadEditorProps) {
  const currentProject = useProjectStore(state => state.currentProject)
  const { text } = useI18n()
  const dormantThreshold = resolveNarrativeThreadDormantThreshold(
    currentProject?.novelConfig.narrativeThreadDormantChapterThreshold,
  )
  const [view, setView] = useState<'plot-tree' | 'plans'>(initialView)
  const [sourcePlanId, setSourcePlanId] = useState<number | null>(null)
  const previousViewRequestRef = useRef(viewRequest)

  const data = useNarrativeThreadData({ projectKey, view })
  const models = useNarrativeThreadModels()
  const persistence = useNarrativeThreadPersistence({ projectKey, reload: data.reload })
  const planEditor = useNarrativeThreadPlanEditor({
    savePlan: persistence.savePlan,
    deletePlan: persistence.deletePlan,
  })
  const eventForm = useNarrativeThreadEventForm({
    draftId: data.eventDraftId,
    onDraftChange: data.setEventDraftId,
    saveEvent: persistence.saveEvent,
  })
  const plot = usePlotTreeController({
    projectKey,
    view,
    generator: plotTreeGenerator,
    selectedPlotModelId: models.selectedPlotModel?.id ?? null,
  })
  const ai = useNarrativeThreadAi({
    projectKey,
    candidateGenerator,
    fallbackModelId: models.fallbackModelId,
    selectedModel: models.selectedModel,
    setAiModelId: models.setAiModelId,
    blueprints: data.blueprints,
    threads: data.threads,
    finalizedDrafts: data.finalizedDrafts,
    aiBlueprintChapter: data.aiBlueprintChapter,
    setAiBlueprintChapter: data.setAiBlueprintChapter,
    eventPlanId: eventForm.planId,
    eventDraftId: data.eventDraftId,
    confirmPlanCandidate: persistence.confirmPlanCandidate,
    confirmEventCandidate: persistence.confirmEventCandidate,
  })

  useEffect(() => {
    if (previousViewRequestRef.current === viewRequest) return
    previousViewRequestRef.current = viewRequest
    setView(initialView)
  }, [initialView, viewRequest])

  useEffect(() => {
    if (view !== 'plans' || sourcePlanId === null) return
    document.getElementById(`narrative-plan-${sourcePlanId}`)?.scrollIntoView({ block: 'center' })
  }, [sourcePlanId, data.threads, view])

  const openPlotSource = (source: PlotTreeSourceReference) => {
    if (source.type === 'blueprint') {
      openBuiltinEditor(
        'chapter-card-editor',
        text('章节细纲', 'Chapter brief'),
        'chapter-card',
        undefined,
        source.chapterNumber,
      )
      return
    }
    if (source.type === 'finalized-chapter') {
      void openChapterFile(
        `vela://manuscript/${source.draftId}`,
        text(`第 ${source.chapterNumber} 章定稿`, `Chapter ${source.chapterNumber} finalized draft`),
      )
      return
    }
    setSourcePlanId(source.planId)
    setView('plans')
  }

  return (
    <div className="h-full overflow-y-auto p-5" style={{ color: 'var(--color-text)' }}>
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{text('剧情与线索', 'Plot & threads')}</h2>
          <div className="flex gap-2" role="tablist" aria-label={text('剧情与线索视图', 'Plot and thread views')}>
            <Button
              size="sm"
              variant={view === 'plot-tree' ? 'default' : 'outline'}
              role="tab"
              aria-selected={view === 'plot-tree'}
              onClick={() => setView('plot-tree')}
            >
              {text('剧情总览', 'Plot overview')}
            </Button>
            <Button
              size="sm"
              variant={view === 'plans' ? 'default' : 'outline'}
              role="tab"
              aria-selected={view === 'plans'}
              onClick={() => setView('plans')}
            >
              {text('伏笔与线索', 'Foreshadowing & threads')}
            </Button>
          </div>
        </header>

        {view === 'plot-tree' ? (
          <PlotTreeView
            key={plot.plotSources?.snapshot?.generatedAt ?? 'empty'}
            snapshot={plot.plotSources?.snapshot ?? null}
            sourceRevision={plot.plotSources?.sourceRevision ?? ''}
            currentChapter={Math.max(1, ...(plot.plotSources?.finalizedChapters.map(chapter => chapter.chapterNumber) ?? []))}
            models={models.generationModels}
            selectedModelId={models.selectedPlotModel?.id ?? null}
            busy={plot.plotBusy}
            error={plot.plotError || models.plotModelSelectionError}
            sourceReady={Boolean(plot.plotSources && hasUsablePlotTreeEventSource(plot.plotSources))}
            storedSnapshotInvalid={plot.plotSources?.storedSnapshotInvalid === true}
            onModelChange={models.setPlotModelId}
            onGenerate={() => void plot.refreshPlotTree()}
            onClear={() => void plot.clearPlotTree()}
            onOpenSource={openPlotSource}
          />
        ) : (
          <NarrativeThreadPlansView
            threads={data.threads}
            finalizedDrafts={data.finalizedDrafts}
            dormantThreshold={dormantThreshold}
            sourcePlanId={sourcePlanId}
            busy={persistence.busy}
            canSuggestPlans={data.blueprints.length > 0}
            plan={planEditor.plan}
            editingId={planEditor.editingId}
            canSavePlan={planEditor.canSave}
            onPlanChange={planEditor.changePlan}
            onSavePlan={planEditor.submit}
            onEditThread={planEditor.editThread}
            onDeleteThread={planEditor.remove}
            eventForm={eventForm}
            onSuggestPlans={() => ai.openAI('plan')}
            onOpenAiEvent={() => ai.openAI('event')}
          />
        )}
      </div>
      <NarrativeThreadAIDialog
        open={ai.aiOpen}
        mode={ai.aiMode}
        onClose={ai.closeAI}
        generationModels={models.generationModels}
        selectedModelId={models.selectedModelId}
        onModelChange={models.setAiModelId}
        modelSelectionError={models.modelSelectionError}
        blueprints={data.blueprints}
        blueprintChapter={data.aiBlueprintChapter}
        onBlueprintChapterChange={data.setAiBlueprintChapter}
        planCandidates={ai.planCandidates}
        eventCandidates={ai.eventCandidates}
        aiBusy={ai.aiBusy}
        aiError={ai.aiError}
        busy={persistence.busy}
        onGenerate={ai.generateCandidates}
        onConfirmPlanCandidate={ai.confirmPlanCandidate}
        onRejectPlanCandidate={ai.rejectPlanCandidate}
        onConfirmEventCandidate={ai.confirmEventCandidate}
        onRejectEventCandidate={ai.rejectEventCandidate}
      />
    </div>
  )
}
