/**
 * 模型渠道支持的请求协议及其界面说明。
 *
 * 协议值是模型档案的持久化字段，不能随意改名；界面只展示这里的说明，
 * 运行时适配器映射在 electron/pi/pi-models.ts。
 */

export const MODEL_PROTOCOLS = [
  'openai',
  'openai-responses',
  'anthropic',
  'gemini',
] as const

export type ModelProtocol = typeof MODEL_PROTOCOLS[number]

export const DEFAULT_MODEL_PROTOCOL: ModelProtocol = 'openai'

export interface ModelProtocolOption {
  value: ModelProtocol
  labelZh: string
  labelEn: string
  shortLabelZh: string
  shortLabelEn: string
  baseUrlPlaceholder: string
  baseUrlHintZh: string
  baseUrlHintEn: string
}

export const MODEL_PROTOCOL_OPTIONS: readonly ModelProtocolOption[] = [
  {
    value: 'openai',
    labelZh: 'OpenAI 兼容（Chat Completions）',
    labelEn: 'OpenAI-compatible (Chat Completions)',
    shortLabelZh: 'OpenAI 兼容',
    shortLabelEn: 'OpenAI compatible',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
    baseUrlHintZh: 'Chat Completions 接口。填写 API 基础地址，通常包含版本路径，如 https://api.openai.com/v1。',
    baseUrlHintEn: 'Chat Completions API. Enter the API base URL, usually including the version path, such as https://api.openai.com/v1.',
  },
  {
    value: 'openai-responses',
    labelZh: 'OpenAI Responses',
    labelEn: 'OpenAI Responses',
    shortLabelZh: 'OpenAI Responses',
    shortLabelEn: 'OpenAI Responses',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
    baseUrlHintZh: 'Responses 接口（/responses）。填写 API 基础地址，通常包含版本路径，如 https://api.openai.com/v1；不要填写完整端点路径。',
    baseUrlHintEn: 'Responses API (/responses). Enter the API base URL, usually including the version path, such as https://api.openai.com/v1. Do not enter the full endpoint path.',
  },
  {
    value: 'anthropic',
    labelZh: 'Anthropic Messages',
    labelEn: 'Anthropic Messages',
    shortLabelZh: 'Anthropic Messages',
    shortLabelEn: 'Anthropic Messages',
    baseUrlPlaceholder: 'https://api.anthropic.com',
    baseUrlHintZh: 'Messages 接口。填写服务根地址，不要带 /v1；应用会请求 /v1/messages，如 https://api.anthropic.com。',
    baseUrlHintEn: 'Messages API. Enter the service root without /v1; the app requests /v1/messages, such as https://api.anthropic.com.',
  },
  {
    value: 'gemini',
    labelZh: 'Gemini 原生',
    labelEn: 'Gemini native',
    shortLabelZh: 'Gemini 原生',
    shortLabelEn: 'Gemini native',
    baseUrlPlaceholder: 'https://generativelanguage.googleapis.com',
    baseUrlHintZh: 'Gemini 原生接口。填写根地址或带版本路径的地址，应用会自动补全 /v1beta。',
    baseUrlHintEn: 'Gemini native API. Enter the root or a versioned base URL; the app adds /v1beta when needed.',
  },
]

export function isModelProtocol(value: unknown): value is ModelProtocol {
  return typeof value === 'string' && (MODEL_PROTOCOLS as readonly string[]).includes(value)
}

export function getModelProtocolOption(protocol: string): ModelProtocolOption | undefined {
  return MODEL_PROTOCOL_OPTIONS.find(option => option.value === protocol)
}

/** 未显式保存协议时，按服务商选择最贴近的默认协议。 */
export function defaultModelProtocolForProvider(provider: string): ModelProtocol {
  if (provider === 'gemini') return 'gemini'
  if (provider === 'anthropic') return 'anthropic'
  return DEFAULT_MODEL_PROTOCOL
}
