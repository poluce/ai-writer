import { beforeEach, describe, expect, it, vi } from 'vitest'

const listAssistantModelCatalog = vi.fn()
const setAssistantModel = vi.fn()
const availableGenerationModelIds = vi.fn(() => ['deepseek-fast', 'gemini-flash'])

vi.mock('../../../../../../electron/pi/assistant-model-routing', () => ({
  listAssistantModelCatalog: () => listAssistantModelCatalog(),
  setAssistantModel: (assistant: string, modelId: string) => setAssistantModel(assistant, modelId),
  availableGenerationModelIds: () => availableGenerationModelIds(),
}))

import { createManageAssistantModelsTool } from '../../../../../../electron/pi/tools/manage-assistant-models.tool.ts'

beforeEach(() => {
  listAssistantModelCatalog.mockReset()
  setAssistantModel.mockReset()
  availableGenerationModelIds.mockReset()
  availableGenerationModelIds.mockReturnValue(['deepseek-fast', 'gemini-flash'])
  listAssistantModelCatalog.mockReturnValue({
    defaultModelId: 'deepseek-fast',
    models: [
      { id: 'deepseek-fast', name: 'DeepSeek Fast', modelName: 'deepseek-v4', provider: 'deepseek', channelName: null },
      { id: 'gemini-flash', name: 'Gemini Flash', modelName: 'gemini-flash', provider: 'gemini', channelName: 'google' },
    ],
    assistants: [
      { assistant: 'general', taskKey: 'assistant', configuredModelId: 'deepseek-fast', resolvedModelId: 'deepseek-fast', resolvedModelName: 'DeepSeek Fast', resolvedProvider: 'deepseek', followsDefault: false },
      { assistant: 'writer', taskKey: 'drafting', configuredModelId: 'gemini-flash', resolvedModelId: 'gemini-flash', resolvedModelName: 'Gemini Flash', resolvedProvider: 'gemini', followsDefault: false },
    ],
  })
})

function textOf(result: Awaited<ReturnType<ReturnType<typeof createManageAssistantModelsTool>['execute']>>): string {
  const first = result.content[0]
  return first && first.type === 'text' ? first.text : ''
}

describe('manage_assistant_models tool', () => {
  it('lists available models and each assistant current assignment', async () => {
    const tool = createManageAssistantModelsTool('zh-CN')
    const result = await tool.execute('call-1', { action: 'list' })
    const text = textOf(result)

    expect(text).toContain('deepseek-fast')
    expect(text).toContain('writer')
    expect(text).toContain('gemini-flash')
    expect(text).not.toContain('apiKey')
    expect(tool.isWriteOperation?.({ action: 'list' })).toBe(false)
  })

  it('assigns a writer model and asks the renderer to refresh routing', async () => {
    setAssistantModel.mockReturnValue({
      ok: true,
      snapshot: {
        assistant: 'writer',
        taskKey: 'drafting',
        configuredModelId: 'deepseek-fast',
        resolvedModelId: 'deepseek-fast',
        resolvedModelName: 'DeepSeek Fast',
        resolvedProvider: 'deepseek',
        followsDefault: false,
      },
      sharedAssistants: [],
    })
    const rendererAction = vi.fn()
    const tool = createManageAssistantModelsTool('zh-CN', rendererAction)

    const result = await tool.execute('call-2', {
      action: 'set',
      assistant: 'writer',
      model_id: 'deepseek-fast',
    })

    expect(setAssistantModel).toHaveBeenCalledWith('writer', 'deepseek-fast')
    expect(rendererAction).toHaveBeenCalledWith({ type: 'refresh_model_routing' })
    expect(textOf(result)).toContain('写作助手已改用模型 deepseek-fast')
    expect(tool.isWriteOperation?.({ action: 'set' })).toBe(true)
  })

  it('reports the missing model and the currently available model ids', async () => {
    setAssistantModel.mockReturnValue({
      ok: false,
      failure: {
        code: 'model_not_found',
        modelId: 'missing-model',
        availableModelIds: ['deepseek-fast', 'gemini-flash'],
      },
    })
    const tool = createManageAssistantModelsTool('zh-CN')

    await expect(tool.execute('call-3', {
      action: 'set',
      assistant: 'writer',
      model_id: 'missing-model',
    })).rejects.toThrow('找不到模型「missing-model」。当前可用模型：deepseek-fast、gemini-flash。')
  })
})
