import { describe, expect, it } from 'vitest'

import type { RendererAction } from '../../../../../src/shared/agent-events'
import { createRendererServices } from '../../../../../src/application/create-renderer-services'
import {
  disposeDefaultTestRendererServices,
} from '../../../../helpers/renderer-services'
import { captureAgentEditorSnapshot } from '../../../../../src/services/ports/agent-editor-snapshot-port'
import { dispatchAgentRendererAction } from '../../../../../src/services/ports/agent-renderer-action-port'
import { getGenerationRuntimeEnvironment } from '../../../../../src/services/ports/generation-runtime-environment-port'
import {
  cancelProjectWorkflowsAndWait,
  confirmAndCancelProjectWorkflows,
} from '../../../../../src/services/ports/project-workflow-gate-port'
import {
  getRendererServices,
  installRendererServices,
  isRendererServicesInstalled,
} from '../../../../../src/services/ports/renderer-services'
import { notifyWorkflowRunStarted } from '../../../../../src/services/workflows/workflow-ui-port'

describe('renderer services composition root', () => {
  it('installs a complete composition object for store and service ports', () => {
    expect(isRendererServicesInstalled()).toBe(true)
    const services = getRendererServices()

    expect(typeof services.projectLifecycleHooks.onProjectOpening).toBe('function')
    expect(typeof services.projectLifecycleHooks.onProjectOpened).toBe('function')
    expect(typeof services.projectLifecycleHooks.onProjectClosed).toBe('function')
    expect(typeof services.projectLifecycleHooks.disableProjectBindingsPreservingDrafts).toBe('function')
    expect(services.projectWorkflowGate.confirmAndCancelProjectWorkflows).toEqual(expect.any(Function))
    expect(services.projectWorkflowGate.cancelProjectWorkflowsAndWait).toEqual(expect.any(Function))
    expect(services.agentEditorSnapshotProvider).toEqual(expect.any(Function))
    expect(services.agentRendererActionHandler).toEqual(expect.any(Function))
    expect(services.generationRuntimeEnvironment).toEqual(expect.any(Function))
    expect(services.workflowRunStartedListener).toEqual(expect.any(Function))
    expect(services.assistantTaskRouting.persistModelId).toEqual(expect.any(Function))
    expect(services.assistantTaskRouting.persistThinkingLevel).toEqual(expect.any(Function))
    expect(services.assistantTaskRouting.listModels).toEqual(expect.any(Function))
    expect(services.editorDraftLedger.readLedger).toEqual(expect.any(Function))
    expect(services.editorDraftLedger.readLedgers).toEqual(expect.any(Function))
    expect(services.editorDraftLedger.replaceLedgers).toEqual(expect.any(Function))
    expect(services.editorDraftLedger.clearProjectLedgers).toEqual(expect.any(Function))
    expect(services.editorDraftLedger.composeWriter).toEqual(expect.any(Function))
    expect(services.draftEditorTabSync.readTabs).toEqual(expect.any(Function))
    expect(services.draftEditorTabSync.settleMergedRevision).toEqual(expect.any(Function))
  })

  it('rejects a second installation instead of silently replacing active services', () => {
    expect(() => installRendererServices(createRendererServices()))
      .toThrow(/already installed/)
  })

  it('validates every port up front and leaves the container untouched on failure', () => {
    disposeDefaultTestRendererServices()
    const complete = createRendererServices()
    const cases: Array<[string, unknown]> = [
      ['projectLifecycleHooks.onProjectOpening', {
        ...complete,
        projectLifecycleHooks: { ...complete.projectLifecycleHooks, onProjectOpening: undefined },
      }],
      ['projectLifecycleHooks.onProjectOpened', {
        ...complete,
        projectLifecycleHooks: { ...complete.projectLifecycleHooks, onProjectOpened: undefined },
      }],
      ['projectLifecycleHooks.onProjectClosed', {
        ...complete,
        projectLifecycleHooks: { ...complete.projectLifecycleHooks, onProjectClosed: undefined },
      }],
      ['projectLifecycleHooks.disableProjectBindingsPreservingDrafts', {
        ...complete,
        projectLifecycleHooks: {
          ...complete.projectLifecycleHooks,
          disableProjectBindingsPreservingDrafts: undefined,
        },
      }],
      ['projectWorkflowGate.confirmAndCancelProjectWorkflows', {
        ...complete,
        projectWorkflowGate: {
          ...complete.projectWorkflowGate,
          confirmAndCancelProjectWorkflows: undefined,
        },
      }],
      ['projectWorkflowGate.cancelProjectWorkflowsAndWait', {
        ...complete,
        projectWorkflowGate: {
          ...complete.projectWorkflowGate,
          cancelProjectWorkflowsAndWait: undefined,
        },
      }],
      ['agentEditorSnapshotProvider', { ...complete, agentEditorSnapshotProvider: undefined }],
      ['agentRendererActionHandler', { ...complete, agentRendererActionHandler: undefined }],
      ['generationRuntimeEnvironment', { ...complete, generationRuntimeEnvironment: undefined }],
      ['workflowRunStartedListener', { ...complete, workflowRunStartedListener: undefined }],
      ['assistantTaskRouting.persistModelId', {
        ...complete,
        assistantTaskRouting: { ...complete.assistantTaskRouting, persistModelId: undefined },
      }],
      ['assistantTaskRouting.persistThinkingLevel', {
        ...complete,
        assistantTaskRouting: { ...complete.assistantTaskRouting, persistThinkingLevel: undefined },
      }],
      ['assistantTaskRouting.listModels', {
        ...complete,
        assistantTaskRouting: { ...complete.assistantTaskRouting, listModels: undefined },
      }],
      ['editorDraftLedger.readLedger', {
        ...complete,
        editorDraftLedger: { ...complete.editorDraftLedger, readLedger: undefined },
      }],
      ['editorDraftLedger.readLedgers', {
        ...complete,
        editorDraftLedger: { ...complete.editorDraftLedger, readLedgers: undefined },
      }],
      ['editorDraftLedger.replaceLedgers', {
        ...complete,
        editorDraftLedger: { ...complete.editorDraftLedger, replaceLedgers: undefined },
      }],
      ['editorDraftLedger.clearProjectLedgers', {
        ...complete,
        editorDraftLedger: { ...complete.editorDraftLedger, clearProjectLedgers: undefined },
      }],
      ['editorDraftLedger.composeWriter', {
        ...complete,
        editorDraftLedger: { ...complete.editorDraftLedger, composeWriter: undefined },
      }],
      ['draftEditorTabSync.readTabs', {
        ...complete,
        draftEditorTabSync: { ...complete.draftEditorTabSync, readTabs: undefined },
      }],
      ['draftEditorTabSync.settleMergedRevision', {
        ...complete,
        draftEditorTabSync: { ...complete.draftEditorTabSync, settleMergedRevision: undefined },
      }],
    ]

    for (const [port, invalid] of cases) {
      expect(() => installRendererServices(invalid as never))
        .toThrow(`Renderer service port "${port}"`)
      expect(isRendererServicesInstalled()).toBe(false)
    }
  })

  it('fails fast from every adapter when no composition is installed', async () => {
    disposeDefaultTestRendererServices()
    expect(isRendererServicesInstalled()).toBe(false)

    let readError: unknown
    try {
      getRendererServices()
    } catch (error) {
      readError = error
    }
    expect(String(readError)).toMatch(/not installed/)
    expect(() => captureAgentEditorSnapshot()).toThrow(/not installed/)
    expect(() => getGenerationRuntimeEnvironment()).toThrow(/not installed/)
    const { persistAssistantModelId } = await import('../../../../../src/services/ports/assistant-task-routing-port')
    const { readEditorDraftLedger } = await import('../../../../../src/services/ports/editor-draft-ledger-port')
    const { readOpenEditorTabs } = await import('../../../../../src/services/ports/draft-editor-tab-sync-port')
    expect(() => persistAssistantModelId('assistant', 'model-a')).toThrow(/not installed/)
    expect(() => readEditorDraftLedger('character-editor-drafts')).toThrow(/not installed/)
    expect(() => readOpenEditorTabs()).toThrow(/not installed/)
    expect(() => notifyWorkflowRunStarted('run-without-composition')).toThrow(/not installed/)
    await expect(confirmAndCancelProjectWorkflows('C:/novels/missing', 'close'))
      .rejects.toThrow(/not installed/)
    await expect(cancelProjectWorkflowsAndWait('C:/novels/missing'))
      .rejects.toThrow(/not installed/)
    await expect(dispatchAgentRendererAction({} as RendererAction))
      .rejects.toThrow(/not installed/)
  })
})
