import {
  DEFAULT_GLOBAL_CONFIG,
  GLOBAL_CONFIG_PATH,
  MODELS_CONFIG_PATH,
  readJsonFile,
  tryReadJsonFile,
  writeJsonFile,
} from '../utils/config-utils'
import { assistantTaskKey } from '../../src/shared/agent-conversation-state'
import {
  ASSISTANT_TYPES,
  isAssistantType,
  type AssistantType,
} from '../../src/shared/agent-conversation-archive'
import type { CreationTaskKey, GlobalConfig, ModelProfile } from '../../src/shared/ipc-channels'
import { normalizeModelProfiles } from '../../src/shared/model-profile'

export type AssistantModelSnapshot = {
  assistant: AssistantType
  taskKey: CreationTaskKey
  configuredModelId: string | null
  resolvedModelId: string | null
  resolvedModelName: string | null
  resolvedProvider: string | null
  followsDefault: boolean
}

export type AssistantModelCatalog = {
  defaultModelId: string | null
  models: Array<{
    id: string
    name: string
    modelName: string
    provider: string
    channelName: string | null
  }>
  assistants: AssistantModelSnapshot[]
}

export type SetAssistantModelFailure =
  | { code: 'unknown_assistant'; assistant: string }
  | { code: 'empty_model_id' }
  | { code: 'no_models' }
  | { code: 'model_not_found'; modelId: string; availableModelIds: string[] }
  | { code: 'embedding_only'; modelId: string; availableModelIds: string[] }
  | { code: 'config_unreadable'; reason: string }
  | { code: 'config_write_failed'; reason: string }
  | { code: 'routing_unreadable'; assistant: AssistantType }

function readModels(): ModelProfile[] {
  return normalizeModelProfiles(readJsonFile<unknown[]>(MODELS_CONFIG_PATH, []))
}

function readConfig(): GlobalConfig {
  return readJsonFile<GlobalConfig>(GLOBAL_CONFIG_PATH, DEFAULT_GLOBAL_CONFIG)
}

function isEmbeddingOnly(model: ModelProfile): boolean {
  return Array.isArray(model.purposes)
    && model.purposes.length === 1
    && model.purposes[0] === 'embedding'
}

export function listGenerationModels(): ModelProfile[] {
  return readModels().filter(model => !isEmbeddingOnly(model))
}

export function findConfiguredModel(modelId: string): ModelProfile | null {
  const needle = modelId.trim()
  if (!needle) return null
  const models = readModels()
  return models.find(model => model.id === needle)
    ?? models.find(model => model.modelName === needle)
    ?? null
}

function resolveAssistantModel(
  assistant: AssistantType,
  config: GlobalConfig,
  models: readonly ModelProfile[],
): ModelProfile | null {
  const taskConfigId = config.taskModelRouting?.[assistantTaskKey(assistant)]?.modelId?.trim()
  const defaultId = taskConfigId || config.defaultModelId
  if (defaultId) {
    const found = models.find(model => model.id === defaultId)
      ?? models.find(model => model.modelName === defaultId)
    if (found) return found
  }
  return models.find(model => model.purposes?.includes('generation')) ?? models[0] ?? null
}

export function listAssistantModelCatalog(): AssistantModelCatalog {
  const models = readModels()
  const config = readConfig()
  const generationModels = models.filter(model => !isEmbeddingOnly(model))
  return {
    defaultModelId: config.defaultModelId ?? null,
    models: generationModels.map(model => ({
      id: model.id,
      name: model.name,
      modelName: model.modelName,
      provider: model.provider,
      channelName: model.channelName ?? null,
    })),
    assistants: ASSISTANT_TYPES.map((assistant) => {
      const taskKey = assistantTaskKey(assistant)
      const configuredModelId = config.taskModelRouting?.[taskKey]?.modelId?.trim() || null
      const resolved = resolveAssistantModel(assistant, config, models)
      return {
        assistant,
        taskKey,
        configuredModelId,
        resolvedModelId: resolved?.id ?? null,
        resolvedModelName: resolved?.name ?? resolved?.modelName ?? null,
        resolvedProvider: resolved?.provider ?? null,
        followsDefault: !configuredModelId,
      }
    }),
  }
}

export function availableGenerationModelIds(): string[] {
  return listGenerationModels().map(model => model.id)
}

export function setAssistantModel(
  assistant: string,
  modelId: string,
): { ok: true; snapshot: AssistantModelSnapshot; sharedAssistants: AssistantType[] } | { ok: false; failure: SetAssistantModelFailure } {
  if (!isAssistantType(assistant)) {
    return { ok: false, failure: { code: 'unknown_assistant', assistant } }
  }
  const trimmedModelId = modelId.trim()
  if (!trimmedModelId) {
    return { ok: false, failure: { code: 'empty_model_id' } }
  }

  const models = readModels()
  if (models.length === 0) {
    return { ok: false, failure: { code: 'no_models' } }
  }

  const profile = findConfiguredModel(trimmedModelId)
  const availableModelIds = availableGenerationModelIds()
  if (!profile) {
    return { ok: false, failure: { code: 'model_not_found', modelId: trimmedModelId, availableModelIds } }
  }
  if (isEmbeddingOnly(profile)) {
    return { ok: false, failure: { code: 'embedding_only', modelId: profile.id, availableModelIds } }
  }

  const existingRead = tryReadJsonFile<GlobalConfig>(GLOBAL_CONFIG_PATH)
  if (existingRead.status === 'error') {
    const reason = existingRead.error instanceof Error ? existingRead.error.message : String(existingRead.error)
    return { ok: false, failure: { code: 'config_unreadable', reason } }
  }

  const existing = existingRead.status === 'ok'
    ? existingRead.value
    : { ...DEFAULT_GLOBAL_CONFIG }
  const taskKey = assistantTaskKey(assistant)
  const currentRouting = existing.taskModelRouting ?? {}
  const nextConfig: GlobalConfig = {
    ...existing,
    taskModelRouting: {
      ...currentRouting,
      [taskKey]: {
        ...currentRouting[taskKey],
        modelId: profile.id,
      },
    },
  }

  try {
    writeJsonFile(GLOBAL_CONFIG_PATH, nextConfig)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, failure: { code: 'config_write_failed', reason } }
  }

  const catalog = listAssistantModelCatalog()
  const snapshot = catalog.assistants.find(entry => entry.assistant === assistant)
  if (!snapshot) {
    return { ok: false, failure: { code: 'routing_unreadable', assistant } }
  }

  const sharedAssistants = ASSISTANT_TYPES.filter(type => type !== assistant && assistantTaskKey(type) === taskKey)
  return { ok: true, snapshot, sharedAssistants }
}
