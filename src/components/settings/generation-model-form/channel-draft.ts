/**
 * 渠道草稿的纯映射与校验。
 *
 * 从已保存档案播种表单行，并描述行内编辑（模型 ID、别名、容量、温度、
 * 发现结果）如何更新草稿。不依赖 React 或 store；hooks 持有状态，
 * 保存/测试计划复用同一套规则。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ModelCapabilities, ProviderPreset } from '../../../shared/provider-presets'
import { normalizedModelBaseUrl } from '../../../shared/agent-runtime'
import {
  type ChannelModelRow,
  channelModelRowFromProfile,
} from '../generation-model-settings-shared'
import { capacityDraftInvalid, parseCapacity } from './capacity'
import { capabilitiesForPresetModel } from './provider-preset'

export type CapacityField = 'contextWindow' | 'maxOutput'

export interface ChannelSeed {
  initialChannelProfiles: ModelProfile[]
  initialChannelName: string
  initialModelIds: Set<string>
  initialRows: ChannelModelRow[]
}

/**
 * 由当前编辑档案与已保存档案推导初始渠道：同 provider / protocol / 归一化
 * baseUrl / apiKey 的其他已保存档案都属于同一渠道。
 */
export function buildChannelSeed({
  model,
  existingModels,
  presets,
}: {
  model: ModelProfile
  existingModels: readonly ModelProfile[]
  presets: readonly ProviderPreset[]
}): ChannelSeed {
  const isEmbedding = model.purposes?.includes('embedding') ?? false
  const initialChannelProfiles: ModelProfile[] = []
  if (model.modelName?.trim()) initialChannelProfiles.push(model)
  const others = existingModels.filter((candidate) => (
    candidate.id !== model.id &&
    candidate.provider === model.provider &&
    candidate.protocol === model.protocol &&
    normalizedModelBaseUrl(candidate.baseUrl) === normalizedModelBaseUrl(model.baseUrl) &&
    candidate.apiKey === model.apiKey
  ))
  for (const other of others) {
    if (other.modelName?.trim()) initialChannelProfiles.push(other)
  }

  const initialModelIds = new Set(initialChannelProfiles.map((profile) => profile.id))

  const initialChannelName = (() => {
    const modelChannel = model.channelName?.trim()
    if (modelChannel) return modelChannel
    const profileChannel = initialChannelProfiles.find((profile) => profile.channelName?.trim())?.channelName?.trim()
    if (profileChannel) return profileChannel
    const modelNameStr = (model.modelName ?? '').trim()
    const nameStr = (model.name ?? '').trim()
    if (nameStr && nameStr !== modelNameStr) return nameStr
    return ''
  })()

  const initialRows = initialChannelProfiles.map((profile) => channelModelRowFromProfile(
    profile,
    capabilitiesForPresetModel(presets, model.provider, profile.modelName, isEmbedding),
    initialChannelName,
  ))

  return { initialChannelProfiles, initialChannelName, initialModelIds, initialRows }
}

/** 新建空模型行（「添加模型」按钮）的默认值。 */
export function emptyChannelModelRow(id: string): ChannelModelRow {
  return {
    id,
    modelName: '',
    name: '',
    temperature: 0.7,
    contextWindowTokens: null,
    maxOutputTokens: 4096,
  }
}

/** 从发现弹层批量加入的行：别名与模型 ID 相同，其余字段沿用行默认。 */
export function discoveredChannelModelRow(id: string, modelName: string): ChannelModelRow {
  return { id, modelName, name: modelName }
}

export function isValidChannelRow(row: ChannelModelRow): boolean {
  return (row.modelName ?? '').trim() !== ''
}

export function hasInvalidCapacityDraft(rows: readonly ChannelModelRow[]): boolean {
  return rows.some((row) => (
    capacityDraftInvalid(row.contextWindowDraft) || capacityDraftInvalid(row.maxOutputDraft)
  ))
}

/** 行内最大输出不小于上下文窗口时给出提醒（仅提醒，不阻止保存）。 */
export function rowOutputExceedsContextWindow(row: ChannelModelRow): boolean {
  return Boolean(
    row.contextWindowTokens
    && row.maxOutputTokens
    && row.maxOutputTokens >= row.contextWindowTokens,
  )
}

/** 编辑模型 ID 时按预设能力补全容量；仅预设提供非空值时才覆盖行内值。 */
export function updateRowModelName(
  rows: ChannelModelRow[],
  index: number,
  value: string,
  presetCaps: ModelCapabilities | undefined,
): ChannelModelRow[] {
  return rows.map((row, i) => i === index ? {
    ...row,
    modelName: value,
    ...(presetCaps?.contextWindowTokens ? { contextWindowTokens: presetCaps.contextWindowTokens } : {}),
    ...(presetCaps?.maxOutputTokens ? { maxOutputTokens: presetCaps.maxOutputTokens } : {}),
  } : row)
}

export function updateRowAlias(rows: ChannelModelRow[], index: number, value: string): ChannelModelRow[] {
  return rows.map((row, i) => i === index ? { ...row, name: value } : row)
}

/** 温度输入：清空输入框时立即回到默认 0.7；其余交给 parseFloat，失焦时再兜底。 */
export function temperatureFromInput(raw: string): number {
  return raw === '' ? 0.7 : parseFloat(raw)
}

export function updateRowTemperature(rows: ChannelModelRow[], index: number, raw: string): ChannelModelRow[] {
  const temperature = temperatureFromInput(raw)
  return rows.map((row, i) => i === index ? { ...row, temperature } : row)
}

/** 失焦时把无法解析为数字的温度恢复为 0.7；合法温度不触发变更。 */
export function normalizeRowTemperature(rows: ChannelModelRow[], index: number): ChannelModelRow[] {
  const row = rows[index]
  if (!row || !Number.isNaN(Number(row.temperature))) return rows
  return rows.map((candidate, i) => i === index ? { ...candidate, temperature: 0.7 } : candidate)
}

/**
 * 容量输入框的编辑态：始终保留原始文本 draft；可解析时同步数值，
 * 非法文本只保留 draft（等失焦或保存时判定），空文本回落到默认值。
 */
export function updateRowCapacityDraft(
  rows: ChannelModelRow[],
  index: number,
  field: CapacityField,
  raw: string,
): ChannelModelRow[] {
  const parsed = parseCapacity(raw)
  return rows.map((row, i) => {
    if (i !== index) return row
    if (field === 'contextWindow') {
      return {
        ...row,
        contextWindowDraft: raw,
        ...(parsed === undefined
          ? { contextWindowTokens: null }
          : !Number.isNaN(parsed) ? { contextWindowTokens: parsed } : {}),
      }
    }
    return {
      ...row,
      maxOutputDraft: raw,
      ...(parsed === undefined
        ? { maxOutputTokens: undefined }
        : !Number.isNaN(parsed) ? { maxOutputTokens: parsed } : {}),
    }
  })
}

/**
 * 容量输入框失焦：合法（空、或正整数）时清除 draft 并回写数值；
 * 非法或非正整数保留 draft，让行内错误提示继续可见。
 */
export function commitRowCapacityDraft(
  rows: ChannelModelRow[],
  index: number,
  field: CapacityField,
): ChannelModelRow[] {
  const row = rows[index]
  if (!row) return rows
  const raw = field === 'contextWindow' ? row.contextWindowDraft : row.maxOutputDraft
  if (raw === undefined) return rows
  const parsed = parseCapacity(raw)
  if (!(parsed === undefined || (!Number.isNaN(parsed) && Number.isInteger(parsed) && parsed > 0))) {
    return rows
  }
  return rows.map((candidate, i) => {
    if (i !== index) return candidate
    if (field === 'contextWindow') {
      return { ...candidate, contextWindowDraft: undefined, contextWindowTokens: parsed ?? null }
    }
    return {
      ...candidate,
      maxOutputDraft: undefined,
      ...(parsed === undefined ? { maxOutputTokens: undefined } : { maxOutputTokens: parsed }),
    }
  })
}

export function removeRowAt(rows: ChannelModelRow[], index: number): ChannelModelRow[] {
  return rows.filter((_, i) => i !== index)
}

export function appendEmptyRow(rows: ChannelModelRow[], id: string): ChannelModelRow[] {
  return [...rows, emptyChannelModelRow(id)]
}

/** 发现弹层批量加入：跳过当前行里已存在的模型 ID，顺序保持选择顺序。 */
export function appendDiscoveredRows(
  rows: ChannelModelRow[],
  modelNames: readonly string[],
  createId: () => string,
): ChannelModelRow[] {
  const toAdd = modelNames.filter((name) => !rows.some((row) => row.modelName === name))
  return [...rows, ...toAdd.map((name) => discoveredChannelModelRow(createId(), name))]
}

/**
 * 端点返回的模型下拉快捷填入：
 * - 至多一行时直接替换/填充当前行并补全容量（保留行 id 与别名）；
 * - 多行时优先填入第一个空模型 ID 行，其次跳过已存在项，最后追加新行。
 */
export function applyDiscoveredModelSelection({
  rows,
  model,
  value,
  presetCaps,
  createId,
}: {
  rows: ChannelModelRow[]
  model: ModelProfile
  value: string
  presetCaps: ModelCapabilities | undefined
  createId: () => string
}): ChannelModelRow[] {
  if (rows.length <= 1) {
    const current = rows[0]
    return [{
      id: current?.id || model.id,
      modelName: value,
      name: current?.name || '',
      temperature: current?.temperature ?? model.temperature ?? 0.7,
      contextWindowTokens: current?.contextWindowTokens
        ?? model.capabilities?.contextWindowTokens
        ?? presetCaps?.contextWindowTokens
        ?? null,
      maxOutputTokens: current?.maxOutputTokens
        ?? model.capabilities?.maxOutputTokens
        ?? model.maxTokens
        ?? presetCaps?.maxOutputTokens
        ?? 4096,
    }]
  }

  const emptyIndex = rows.findIndex((row) => !(row.modelName ?? '').trim())
  if (emptyIndex >= 0) {
    return rows.map((row, i) => i === emptyIndex ? {
      ...row,
      modelName: value,
      contextWindowTokens: row.contextWindowTokens ?? presetCaps?.contextWindowTokens ?? null,
      maxOutputTokens: row.maxOutputTokens ?? presetCaps?.maxOutputTokens ?? 4096,
    } : row)
  }

  if (rows.some((row) => row.modelName === value)) return rows

  return [...rows, {
    id: createId(),
    modelName: value,
    name: '',
    temperature: 0.7,
    contextWindowTokens: presetCaps?.contextWindowTokens ?? null,
    maxOutputTokens: presetCaps?.maxOutputTokens ?? 4096,
  }]
}
