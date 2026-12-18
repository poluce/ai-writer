/**
 * config 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { Locale } from '../../i18n/types'
import type { TaskModelRouting } from '../domain-data'
import type { ModelProviderResourceId } from '../model-provider-resources'
import type { CreativeStrategy, ReasoningEffort } from '../reasoning-types'
import type { SkinCommand, SkinExecuteResponse, SkinReadCustomAssetResponse, SkinState } from '../skin-types'
import type { UpdateActionResponse, UpdateCheckResponse, UpdatePreferences, UpdateReminderDelay, UpdateState } from '../update-types'

export interface ConfigChannels {
  'config:get': {
    args: []
    return: GlobalConfig
  }
  'config:set': {
    args: [config: Partial<GlobalConfig>]
    return: { success: boolean; error?: string }
  }
}

export interface UpdateChannels {
  'update:get-state': {
    args: []
    return: UpdateState
  }
  'update:check': {
    args: []
    return: UpdateCheckResponse
  }
  'update:download': {
    args: []
    return: UpdateActionResponse
  }
  'update:open-release': {
    args: []
    return: UpdateActionResponse
  }
  'update:defer-reminder': {
    args: [days: UpdateReminderDelay]
    return: UpdateActionResponse
  }
  'update:quit-and-install': {
    args: []
    return: UpdateActionResponse
  }
}

export interface UpdateStateEvents {
  'update:state': UpdateState
}

export interface SkinChannels {
  'skin:get-state': {
    args: []
    return: SkinState
  }
  'skin:execute': {
    args: [command: SkinCommand]
    return: SkinExecuteResponse
  }
  'skin:read-custom-asset': {
    args: []
    return: SkinReadCustomAssetResponse
  }
}

export interface WindowChannels {
  'window:minimize': {
    args: []
    return: { success: boolean }
  }
  'window:toggle-maximize': {
    args: []
    return: { success: boolean; maximized?: boolean }
  }
  'window:close': {
    args: []
    return: { success: boolean }
  }
  'window:resolve-close': {
    args: [requestId: string, decision: 'proceed' | 'cancel']
    return: { success: boolean }
  }
}

export interface WindowEvents {
  'window:close-requested': { requestId: string }
}

export interface OfficialHomepageChannels {
  'official-homepage:open': {
    args: []
    return: { success: boolean; error?: string }
  }
}

export interface ModelProviderResourceChannels {
  /** 只接受受信任资源 ID，由主进程映射为固定 HTTPS URL。 */
  'model-provider-resource:open': {
    args: [resource: ModelProviderResourceId]
    return: { success: boolean; error?: string }
  }
}

export interface GlobalConfig {
  theme: string
  locale?: Locale
  defaultModelId: string | null
  defaultEmbeddingModelId?: string | null
  /** 全局默认思考强度（关闭/低/中/高/最高），持久化到 ~/.vela/config.json */
  defaultThinkingLevel?: ReasoningEffort
  /** 定稿与后处理成功后，打开下一章的创作窗口（默认关闭）。 */
  autoOpenNextChapterAfterFinalize?: boolean
  editorFontSize: number
  editorFontFamily: string
  autoSaveInterval: number
  /** 全局创作策略预设（自动/一致性优先/深度规划），持久化到 ~/.vela/config.json */
  creativeStrategy?: CreativeStrategy
  /** 各创作环节专属模型与思考调度矩阵，持久化到 ~/.vela/config.json */
  taskModelRouting?: TaskModelRouting
  /** 更新检查和提醒延后的本机偏好，持久化到 ~/.vela/config.json。 */
  updatePreferences?: UpdatePreferences
  proxy?: {
    enabled: boolean
    type: 'http' | 'socks5'
    host: string
    port: number
  }
}

export type AppErrorCode =
  | 'KNOWLEDGE_BASE_NATIVE_UNAVAILABLE'
  | 'LEGACY_VECTOR_MIGRATION_BLOCKED'
  | 'PROJECT_NOT_OPEN'
  | 'EMBEDDING_MODEL_NOT_CONFIGURED'
  | 'PROJECT_STORAGE_PATH_UNSUPPORTED'
  | 'PROJECT_ROOT_REQUIRED'

export interface AppFailure {
  success: false
  errorCode: AppErrorCode
  error?: string
}

export type AppResult<T> = T | AppFailure
