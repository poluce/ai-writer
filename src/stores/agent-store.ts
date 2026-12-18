import { create } from 'zustand'
import { useLLMStore } from './llm-store'
import type { ToolCallInfo } from '../shared/agent-ui-types'
import { skillRegistry, type LoadedSkill } from '../services/agent/skill-registry'
import { buildAgentSkillCatalog, skillDisplayName } from '../services/agent/skill-catalog'
import {
  getAllMentionTargets,
  getAllSlashCommands,
  parseSlashCommand,
} from '../services/agent/intent-router'
import {
  artifactFromToolResult,
  type ArtifactContext,
  type ToolArtifact,
} from '../shared/agent-artifacts'
import { captureAgentEditorSnapshot } from '../services/ports/agent-editor-snapshot-port'
import { dispatchAgentRendererAction } from '../services/ports/agent-renderer-action-port'
import { createAgentExecutionContext } from '../services/agent/project-context'
import { writingLanguageText } from '../shared/writing-language'
import { projectSessionContextFromProject } from '../shared/project-session-context'
import { readActiveProject } from '../services/active-project'
import type { CreationTaskKey, ProjectSessionContext } from '../shared/ipc-channels'
import type { AssistantThinkingLevel } from '../shared/agent-runtime'
import {
  ASSISTANT_TYPES,
  assistantTypeFromConversationId,
  conversationPrefixForAssistantType,
  toAgentPromptHistory,
  type AgentConversationArchive,
  type AssistantType,
  type PersistedAgentConversation,
} from '../shared/agent-conversation-archive'
import {
  formatDraftPassageCitations,
  type DraftPassageCitation,
} from '../shared/draft-excerpt'
import { ipc } from '../services/ipc-client'
import { logFailure, logInfo } from '../shared/fail-log'
import { describeProviderFailure } from '../shared/provider-error-message'
import { describeAgentTurnRefusal } from '../shared/agent-turn-refusal'
import type {
  PiAgentEvent,
  PiToolCallInfo,
  RendererActionResult,
} from '../shared/agent-events'
import { useLocaleStore } from './locale-store'
import type { Locale } from '../i18n/types'

// ===== 类型定义 =====

/** 对话模式：Planning（深度推理）/ Fast（快速执行） */
export type AgentMode = 'planning' | 'fast'

/** 单条消息 */
export interface AgentMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
  /** 是否正在流式生成中 */
  streaming?: boolean
  /** Tool 调用信息（Agent 回复时） */
  toolCalls?: ToolCallInfo[]
  /** 产物列表（Agent 创建/修改的文件、触发的工作流等） */
  artifacts?: ToolArtifact[]
}

/** 单个会话 */
export interface AgentConversation {
  id: string
  /** 会话标题（取自第一条用户消息前 20 个字符） */
  title: string
  messages: AgentMessage[]
  createdAt: number
  updatedAt: number
  /** 当前会话使用的模式 */
  mode: AgentMode
  /** 当前会话使用的模型 ID（null 表示使用默认） */
  modelId: string | null
  /** 会话级思考等级；null 表示不指定（Pi 默认的 off）。 */
  thinkingLevel: AssistantThinkingLevel | null
  /** 助手类型：通用写作助手（general）或架构助手（architect） */
  assistantType?: AssistantType
}

// ===== Store 状态接口 =====

export interface AgentState {
  /** 所有会话列表（最新的排在前面） */
  conversations: AgentConversation[]
  /** 当前活跃通用会话 ID */
  activeConversationId: string | null
  /** 当前活跃架构助手会话 ID */
  activeArchitectConversationId: string | null
  /** 当前活跃章节蓝图助手会话 ID */
  activeBlueprintConversationId: string | null
  /** 当前活跃写作助手会话 ID */
  activeWriterConversationId: string | null
  /** 当前活跃审稿助手会话 ID */
  activeReviewConversationId: string | null
  /** 是否显示通用助手历史面板 */
  showHistory: boolean
  /** 是否显示架构助手历史面板 */
  showArchitectHistory: boolean
  /** 是否显示章节蓝图助手历史面板 */
  showBlueprintHistory: boolean
  /** 是否显示写作助手历史面板 */
  showWriterHistory: boolean
  /** 是否显示审稿助手历史面板 */
  showReviewHistory: boolean
  /** 全局默认模式 */
  defaultMode: AgentMode
  /** 当前流式请求 ID（用于取消） */
  activeRequestId: string | null
  /** Tool 系统是否已初始化 */
  toolsInitialized: boolean
  /** 当前会话存档绑定的项目会话；无项目时为 null */
  dataProjectSession: ProjectSessionContext | null
  /** 待随下一句用户消息发送的草稿选区引用 */
  composerCitations: DraftPassageCitation[]
  /** 按助手类型预填到输入框的草稿上下文文本（不自动发送） */
  composerDrafts: Partial<Record<AssistantType, string>>
  /** 助手执行模式：'plan'（审查计划）| 'writing'（全自动写作） */
  executionMode: 'plan' | 'writing'

  // ===== 计算属性（Getters） =====
  /** 获取当前活跃会话 */
  getActiveConversation: (type?: AssistantType) => AgentConversation | null
  /** 当前助手的历史面板是否打开 */
  getShowHistory: (type?: AssistantType) => boolean

  // ===== Actions =====
  /** 切换执行模式（计划/写作） */
  setExecutionMode: (mode: 'plan' | 'writing') => void
  /** 初始化 Tool 系统 */
  initializeTools: () => void
  /** 新建会话并激活 */
  createConversation: (type?: AssistantType) => AgentConversation
  /** 激活指定会话 */
  selectConversation: (id: string, type?: AssistantType) => void
  /** 删除指定会话 */
  deleteConversation: (id: string) => void
  /** 重命名会话 */
  renameConversation: (id: string, title: string) => void
  /** 清空会话 */
  clearAll: (type?: AssistantType) => void
  /** 切换历史面板 */
  toggleHistory: (type?: AssistantType) => void
  /** 设置历史面板可见性 */
  setShowHistory: (show: boolean, type?: AssistantType) => void
  /** 设置当前会话模式 */
  setMode: (mode: AgentMode, type?: AssistantType) => void
  /** 设置当前会话使用的模型档案（渠道）；同时自动持久化到该助手对应的创作环节。 */
  setModelId: (modelId: string | null, type?: AssistantType) => void
  /** 设置当前会话的思考等级；null 表示不指定（Pi 默认）。 */
  setThinkingLevel: (thinkingLevel: AssistantThinkingLevel | null, type?: AssistantType) => void
  /** 发送消息（触发 Agent ReAct 循环） */
  sendMessage: (content: string, type?: AssistantType) => Promise<void>
  /** 取消当前生成 */
  cancelGeneration: (type?: AssistantType) => Promise<void>
  /** 响应 Tool 确认（用于 ConfirmCard） */
  resolveToolConfirmation: (toolCallId: string, confirmed: boolean, options?: unknown) => void
  /** 切书/开书前清空会话，避免短暂显示上一本的对话 */
  beginProjectLoad: () => void
  /** 用当前项目存档替换内存中的会话 */
  hydrateFromArchive: (projectSession: ProjectSessionContext, archive: AgentConversationArchive) => void
  addComposerCitation: (citation: DraftPassageCitation) => void
  removeComposerCitation: (id: string) => void
  setComposerDraft: (assistantType: AssistantType, draft: string) => void
}

// ===== 工具函数 =====

type ActiveConversationField =
  | 'activeConversationId'
  | 'activeArchitectConversationId'
  | 'activeBlueprintConversationId'
  | 'activeWriterConversationId'
  | 'activeReviewConversationId'

type HistoryVisibleField =
  | 'showHistory'
  | 'showArchitectHistory'
  | 'showBlueprintHistory'
  | 'showWriterHistory'
  | 'showReviewHistory'

const ACTIVE_CONVERSATION_FIELD: Record<AssistantType, ActiveConversationField> = {
  general: 'activeConversationId',
  architect: 'activeArchitectConversationId',
  blueprint: 'activeBlueprintConversationId',
  writer: 'activeWriterConversationId',
  review: 'activeReviewConversationId',
}

const HISTORY_VISIBLE_FIELD: Record<AssistantType, HistoryVisibleField> = {
  general: 'showHistory',
  architect: 'showArchitectHistory',
  blueprint: 'showBlueprintHistory',
  writer: 'showWriterHistory',
  review: 'showReviewHistory',
}

/** 每个助手新建会话的默认标题（zh, en）。 */
const DEFAULT_CONVERSATION_TITLES: Record<AssistantType, readonly [string, string]> = {
  general: ['新对话', 'New conversation'],
  architect: ['新架构推演', 'New architecture discussion'],
  blueprint: ['新章节蓝图推演', 'New chapter blueprint'],
  writer: ['新写作会话', 'New writing session'],
  review: ['审稿对话', 'New review'],
}

function assistantTaskKey(type: AssistantType): CreationTaskKey {
  if (type === 'review') return 'review'
  if (type === 'writer') return 'drafting'
  if (type === 'architect' || type === 'blueprint') return 'planning'
  return 'assistant'
}

/** 切换助手面板的活跃会话，并收起历史面板。 */
function activeConversationPatch(
  type: AssistantType,
  conversationId: string | null,
): Partial<Pick<AgentState, ActiveConversationField | HistoryVisibleField>> {
  switch (type) {
    case 'architect':
      return { activeArchitectConversationId: conversationId, showArchitectHistory: false }
    case 'blueprint':
      return { activeBlueprintConversationId: conversationId, showBlueprintHistory: false }
    case 'writer':
      return { activeWriterConversationId: conversationId, showWriterHistory: false }
    case 'review':
      return { activeReviewConversationId: conversationId, showReviewHistory: false }
    case 'general':
      return { activeConversationId: conversationId, showHistory: false }
  }
}

function historyVisiblePatch(
  type: AssistantType,
  show: boolean,
): Partial<Pick<AgentState, HistoryVisibleField>> {
  switch (type) {
    case 'architect':
      return { showArchitectHistory: show }
    case 'blueprint':
      return { showBlueprintHistory: show }
    case 'writer':
      return { showWriterHistory: show }
    case 'review':
      return { showReviewHistory: show }
    case 'general':
      return { showHistory: show }
  }
}

/** 生成唯一 ID */
const genId = () => crypto.randomUUID()

function fromPersistedConversation(
  conversation: PersistedAgentConversation,
): AgentConversation {
  return {
    id: conversation.id,
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    mode: conversation.mode,
    modelId: conversation.modelId,
    thinkingLevel: conversation.thinkingLevel ?? null,
    assistantType: conversation.assistantType ?? assistantTypeFromConversationId(conversation.id),
    messages: conversation.messages.map(message => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      toolCalls: Array.isArray(message.toolCalls) ? message.toolCalls as ToolCallInfo[] : undefined,
      artifacts: Array.isArray(message.artifacts) ? message.artifacts as ToolArtifact[] : undefined,
    })),
  }
}

/** 从消息内容生成会话标题 */
const generateTitle = (content: string): string => {
  const cleaned = content.replace(/\s+/g, ' ').trim()
  return cleaned.length > 24 ? cleaned.slice(0, 24) + '…' : cleaned
}

/** 生成 /help 命令的帮助文本 */
const generateHelpText = (locale: Locale): string => {
  const text = (zhCN: string, enUS: string) => locale === 'en-US' ? enUS : zhCN
  const skillCount = skillRegistry.listAll().length
  const commands = getAllSlashCommands(locale)
  const lines: string[] = [
    text('## AI Writer AI 助手 — 帮助', '## AI Writer Assistant — Help'),
    '',
    text('### 可用命令', '### Available commands'),
    ...commands
      .filter(command => command.source === 'builtin_command')
      .map(command => `- \`/${command.name}\` — ${command.description}`),
    '',
    text('### @ 提及', '### @ mentions'),
    text(
      '输入 `@` 可提示助手用工具读取项目上下文：故事架构、角色卡、蓝图、知识库等。提及不会预先塞进消息。',
      `Type \`@\` to hint that the assistant should use tools for project context: ${getAllMentionTargets(locale).map(target => target.displayName).join(', ')}. Mentions are not prefetched into the message.`,
    ),
    '',
    text('### 可用工具', '### Available tools'),
    text(
      `读写与工作流工具在主进程执行。当前已加载 **${skillCount}** 个 Skill。`,
      `Read, write, and workflow tools run in the main process. Currently loaded: **${skillCount}** skills.`,
    ),
    '',
    text('### Skill 命令', '### Skill commands'),
  ]
  for (const command of commands.filter(command => command.source === 'skill')) {
    lines.push(`- \`/${command.name}\` — ${command.description}`)
  }
  lines.push('', text('有任何创作问题，直接问我即可！', 'Ask me whenever you need help with your story.'))
  return lines.join('\n')
}

// ===== 主进程 Agent 会话状态 =====
/**
 * 在途回合表：按会话 ID 记录这一轮的助手消息与界面语言。
 *
 * 之前是「当前会话」两个单例，切到另一个助手就会把后台那一侧的流式事件
 * 丢掉；改成按会话索引之后，两边同时生成也不会串。
 */
interface InflightTurn {
  assistantMsgId: string
  uiLocale: Locale
}
const inflightTurns = new Map<string, InflightTurn>()

/** True when the active conversation has an in-flight assistant turn. */
export function selectIsGenerating(state: Pick<AgentState, 'conversations' | 'activeConversationId'>): boolean {
  const conversation = state.conversations.find(item => item.id === state.activeConversationId)
  return Boolean(conversation?.messages.some(message => message.streaming))
}

/** 把主进程 PiToolCallInfo 映射为渲染层 ToolCallInfo（UI 兼容）。 */
function toToolCallInfo(call: PiToolCallInfo): ToolCallInfo {
  const resultText = typeof call.result === 'string'
    ? call.result
    : call.result
      ? JSON.stringify(call.result, null, 2)
      : undefined
  return {
    id: call.id,
    toolName: call.toolName,
    arguments: call.arguments as Record<string, unknown>,
    status: call.status,
    error: call.error,
    details: call.result,
    result: resultText,
    // MCP 工具的命名由主进程决定（mcp__server__tool），这里是唯一可推断来源的地方。
    source: call.toolName.startsWith('mcp__') ? 'mcp' : 'builtin',
  }
}

/** 当前项目的产物上下文；没有打开项目时不生成卡片。 */
export function currentArtifactContext(): ArtifactContext | null {
  const project = readActiveProject()
  if (!project) return null
  return {
    projectPath: project.path,
    projectSession: projectSessionContextFromProject(project),
  }
}

/**
 * 工具完成时更新调用卡片，并在必要时追加产物卡片。
 * 导出以便直接测试这条渲染映射（主进程 details → 用户可见产物）。
 */
export function applyToolCallResult(
  message: AgentMessage,
  call: PiToolCallInfo,
  context: ArtifactContext | null,
): AgentMessage {
  const artifact = context
    ? artifactFromToolResult(call.toolName, call.result, context)
    : null
  return {
    ...message,
    toolCalls: (message.toolCalls ?? []).map(tc =>
      tc.id === call.id ? toToolCallInfo(call) : tc
    ),
    artifacts: artifact ? [...(message.artifacts ?? []), artifact] : message.artifacts,
  }
}

// ===== Zustand Store =====

const EXECUTION_MODE_STORAGE_KEY = 'vela:agent:execution-mode'

function getSavedExecutionMode(): 'plan' | 'writing' {
  try {
    const saved = localStorage.getItem(EXECUTION_MODE_STORAGE_KEY)
    if (saved === 'writing' || saved === 'plan') return saved
  } catch {
    // localStorage may be unavailable in some environments
  }
  return 'plan'
}

export const useAgentStore = create<AgentState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  activeArchitectConversationId: null,
  activeBlueprintConversationId: null,
  activeWriterConversationId: null,
  activeReviewConversationId: null,
  showHistory: false,
  showArchitectHistory: false,
  showBlueprintHistory: false,
  showWriterHistory: false,
  showReviewHistory: false,
  defaultMode: 'planning',
  executionMode: getSavedExecutionMode(),
  activeRequestId: null,
  toolsInitialized: false,
  dataProjectSession: null,
  composerCitations: [],
  composerDrafts: {},

  setExecutionMode: (mode) => {
    try {
      localStorage.setItem(EXECUTION_MODE_STORAGE_KEY, mode)
    } catch {
      // ignore
    }
    set({ executionMode: mode })
  },

  getActiveConversation: (type: AssistantType = 'general') => {
    const { conversations } = get()
    const targetId = get()[ACTIVE_CONVERSATION_FIELD[type]]
    if (targetId) {
      const found = conversations.find(c => c.id === targetId)
      if (found) return found
    }
    return conversations.find(c => (c.assistantType ?? 'general') === type) ?? null
  },

  getShowHistory: (type: AssistantType = 'general') => Boolean(get()[HISTORY_VISIBLE_FIELD[type]]),

  initializeTools: () => {
    if (get().toolsInitialized) return
    // Generation tools live in the main-process Pi Agent. Renderer only loads Skills for /commands.
    skillRegistry.loadAll().catch(e => console.warn('[Agent] Skill 加载失败:', e))
    set({ toolsInitialized: true })
  },

  createConversation: (type: AssistantType = 'general') => {
    // 确保 Tool 已初始化
    get().initializeTools()

    const previous = get().getActiveConversation(type)
    const isEn = useLocaleStore.getState().locale === 'en-US'

    const prefix = conversationPrefixForAssistantType(type)
    const defaultTitle = isEn
      ? DEFAULT_CONVERSATION_TITLES[type][1]
      : DEFAULT_CONVERSATION_TITLES[type][0]

    const newConv: AgentConversation = {
      id: prefix ? `${prefix}${genId()}` : genId(),
      title: defaultTitle,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: get().defaultMode,
      // 新会话抄上一条对话的模型和思考档；没有上一条才留空，
      // 运行时自动跟随项目助手预设模型 / 默认思考。
      modelId: previous?.modelId ?? null,
      thinkingLevel: previous?.thinkingLevel ?? null,
      assistantType: type,
    }
    set(state => ({
      conversations: [newConv, ...state.conversations],
      ...activeConversationPatch(type, newConv.id),
    }))
    return newConv
  },

  selectConversation: (id, type) => {
    const conv = get().conversations.find(c => c.id === id)
    const resolvedType = conv?.assistantType
      ?? type
      ?? assistantTypeFromConversationId(id)
    set(activeConversationPatch(resolvedType, id))
  },

  deleteConversation: (id) => {
    // Pi 会话存档跟着一起删。
    void ipc.invoke('agent:discard-session', id).catch((error) => {
      logFailure('Agent', 'discard conversation session failed', error, { conversationId: id })
    })
    set(state => {
      const filtered = state.conversations.filter(c => c.id !== id)
      const patch: Partial<AgentState> = { conversations: filtered }
      for (const type of ASSISTANT_TYPES) {
        if (state[ACTIVE_CONVERSATION_FIELD[type]] !== id) continue
        const nextId = filtered.find(c => (c.assistantType ?? 'general') === type)?.id ?? null
        Object.assign(patch, activeConversationPatch(type, nextId))
      }
      return patch
    })
  },

  renameConversation: (id, title) => {
    void ipc.invoke('agent:rename-conversation', id, title).catch(() => {})
    set(state => ({
      conversations: state.conversations.map(c => c.id === id ? { ...c, title, updatedAt: Date.now() } : c),
    }))
  },

  clearAll: (type?: AssistantType) => {
    const state = get()
    const toDelete = type
      ? state.conversations.filter(c => (c.assistantType ?? 'general') === type)
      : state.conversations
    for (const conversation of toDelete) {
      void ipc.invoke('agent:discard-session', conversation.id).catch((error) => {
        logFailure('Agent', 'discard conversation session failed', error, {
          conversationId: conversation.id,
        })
      })
    }
    if (!type) {
      const patch: Partial<AgentState> = { conversations: [] }
      for (const assistantType of ASSISTANT_TYPES) {
        Object.assign(patch, activeConversationPatch(assistantType, null))
      }
      set(patch)
    } else {
      set(s => {
        const patch: Partial<AgentState> = {
          conversations: s.conversations.filter(c => (c.assistantType ?? 'general') !== type),
        }
        Object.assign(patch, activeConversationPatch(type, null))
        return patch
      })
    }
  },

  toggleHistory: (type: AssistantType = 'general') => {
    const field = HISTORY_VISIBLE_FIELD[type]
    set(historyVisiblePatch(type, !get()[field]))
  },

  setShowHistory: (show: boolean, type: AssistantType = 'general') => {
    set(historyVisiblePatch(type, show))
  },

  beginProjectLoad: () => {
    const patch: Partial<AgentState> = {
      conversations: [],
      activeRequestId: null,
      dataProjectSession: null,
      composerCitations: [],
      composerDrafts: {},
    }
    for (const type of ASSISTANT_TYPES) {
      Object.assign(patch, activeConversationPatch(type, null))
    }
    set(patch)
  },

  addComposerCitation: (citation) => {
    set(state => ({
      composerCitations: [
        ...state.composerCitations.filter(item => item.quote !== citation.quote),
        citation,
      ],
    }))
  },

  removeComposerCitation: (id) => {
    set(state => ({
      composerCitations: state.composerCitations.filter(item => item.id !== id),
    }))
  },

  setComposerDraft: (assistantType, draft) => {
    set(state => ({
      composerDrafts: {
        ...state.composerDrafts,
        [assistantType]: draft,
      },
    }))
  },

  hydrateFromArchive: (projectSession, archive) => {
    const conversations = archive.conversations.map(fromPersistedConversation)
    const patch: Partial<AgentState> = {
      conversations,
      activeRequestId: get().activeRequestId,
      dataProjectSession: projectSession,
    }
    for (const type of ASSISTANT_TYPES) {
      const matches = conversations.filter(c => (c.assistantType ?? 'general') === type)
      const currentId = get()[ACTIVE_CONVERSATION_FIELD[type]]
      let nextId = currentId && matches.some(c => c.id === currentId)
        ? currentId
        : matches[0]?.id ?? null
      // 通用助手的活跃会话由存档本身记录，其余助手按各自列表恢复。
      if (
        type === 'general'
        && archive.activeConversationId
        && matches.some(c => c.id === archive.activeConversationId)
      ) {
        nextId = archive.activeConversationId
      }
      Object.assign(patch, activeConversationPatch(type, nextId))
    }
    set(patch)
  },

  setMode: (mode, type = 'general') => {
    const conv = get().getActiveConversation(type)
    if (!conv) {
      set({ defaultMode: mode })
      return
    }
    set(state => ({
      defaultMode: mode,
      conversations: state.conversations.map(c =>
        c.id === conv.id ? { ...c, mode } : c
      ),
    }))
  },

  setModelId: (modelId, type = 'general') => {
    const conv = get().getActiveConversation(type) ?? get().createConversation(type)
    set(state => ({
      conversations: state.conversations.map(c =>
        c.id === conv.id ? { ...c, modelId } : c
      ),
    }))
    // 助手选择的模型自动持久化保存到对应的创作环节预设
    if (modelId) {
      const taskKey = assistantTaskKey(type)
      const currentRouting = useLLMStore.getState().taskModelRouting[taskKey]
      void useLLMStore.getState().setTaskConfig(taskKey, {
        ...currentRouting,
        modelId,
      })
    }
  },

  setThinkingLevel: (thinkingLevel, type = 'general') => {
    const conv = get().getActiveConversation(type) ?? get().createConversation(type)
    set(state => ({
      conversations: state.conversations.map(c =>
        c.id === conv.id ? { ...c, thinkingLevel } : c
      ),
    }))
    // 助手选择的思考档位自动持久化保存到对应的创作环节预设
    if (thinkingLevel) {
      const taskKey = assistantTaskKey(type)
      const currentRouting = useLLMStore.getState().taskModelRouting[taskKey]
      void useLLMStore.getState().setTaskConfig(taskKey, {
        ...currentRouting,
        thinkingLevel: thinkingLevel === 'off' ? 'off' : thinkingLevel,
      })
    }
  },

  sendMessage: async (content, type = 'general') => {
    if (!content.trim() && get().composerCitations.length === 0) return
    if (selectIsGenerating(get())) {
      logInfo('Agent', 'ignored send while a turn is already in flight')
      return
    }
    const requestLocale = useLocaleStore.getState().locale
    const text = (zhCNText: string, enUSText: string) => requestLocale === 'en-US' ? enUSText : zhCNText
    let skillInvocation: { skill: LoadedSkill; input: string } | null = null

    // 确保 Tool 已初始化
    get().initializeTools()

    // ===== P0-4: / 命令拦截 =====
    const trimmedContent = content.trim()
    if (trimmedContent.startsWith('/')) {
      const { command, args } = parseSlashCommand(trimmedContent, requestLocale)
      if (command) {
        switch (command.name) {
          case 'clear': {
            const activeConv = get().getActiveConversation(type)
            if (activeConv) {
              void ipc.invoke('agent:discard-session', activeConv.id).catch((error) => {
                logFailure('Agent', 'discard conversation session on clear failed', error, { conversationId: activeConv.id })
              })
              set(state => ({
                conversations: state.conversations.map(c =>
                  c.id === activeConv.id ? { ...c, messages: [] } : c
                ),
              }))
            }
            return
          }
          case 'new':
            get().createConversation(type)
            return
          case 'help': {
            // 构造帮助信息作为系统消息
            const helpConv = get().getActiveConversation(type) ?? get().createConversation(type)
            const helpMsg: AgentMessage = {
              id: genId(), role: 'assistant', content: generateHelpText(requestLocale), createdAt: Date.now(),
            }
            set(state => ({
              conversations: state.conversations.map(c =>
                c.id === helpConv.id ? { ...c, messages: [...c.messages, helpMsg] } : c
              ),
            }))
            return
          }
          case 'status': {
            // /status → 直接将 read_project_state 的结果展示
            // 不拦截，作为普通消息让 Agent 处理（它会调用 read_project_state）
            break
          }
          default:
            // Skill 命令：把 Skill 内容注入到用户消息中
            if (command.source === 'skill' && command.skill) {
              skillInvocation = {
                skill: command.skill,
                input: args,
              }
            }
            break
        }
      }
    }

    // 确保有活跃会话（无则创建）
    let conv = get().getActiveConversation(type)
    if (!conv) {
      conv = get().createConversation(type)
    }
    const convId = conv.id
    const resolvedAssistantType = conv.assistantType ?? type
    const allModels = useLLMStore.getState().models
    let modelId = conv.modelId ?? undefined
    if (modelId && allModels.length > 0) {
      const match = allModels.find(m => m.id === modelId)
        ?? allModels.find(m => m.modelName === modelId)
      if (match) {
        modelId = match.id
      }
    }
    // 会话级思考等级随这一轮下发；没选时不传，主进程按 Pi 默认的 off 处理。
    const thinkingLevel = conv.thinkingLevel ?? undefined
    const executionContext = createAgentExecutionContext(modelId, requestLocale)
    const modelText = (zhCNText: string, enUSText: string) => writingLanguageText(
      executionContext.writingLanguage,
      zhCNText,
      enUSText,
    )
    const citations = get().composerCitations
    if (citations.length > 0) {
      const citationBlock = formatDraftPassageCitations(citations, executionContext.writingLanguage)
      content = citationBlock ? `${citationBlock}\n\n${content}` : content
      set({ composerCitations: [] })
    }

    if (skillInvocation) {
      const skill = skillInvocation.skill
      const displayName = skillDisplayName(skill, executionContext.writingLanguage)
      const inputStr = skillInvocation.input ? `\n${modelText('输入参数：', 'Arguments: ')}${skillInvocation.input}` : ''
      content = `${modelText('[用户请求调用技能：', '[The user invoked skill: ')}${skill.metadata.name} (${displayName})]${inputStr}\n\n${modelText('请根据需要通过 manage_skills（action: "load"）加载并执行该技能要求。', 'Please load and execute this skill via manage_skills (action: "load") as appropriate.')}`
    }

    // 构建用户消息
    const userMsg: AgentMessage = {
      id: genId(),
      role: 'user',
      content: content.trim(),
      createdAt: Date.now(),
    }

    // 构建占位助手消息（ReAct 循环中实时更新）
    const assistantMsg: AgentMessage = {
      id: genId(),
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      streaming: true,
      toolCalls: [],
      artifacts: [],
    }

    // 更新会话标题（取第一条用户消息）
    const isFirstMsg = conv.messages.length === 0
    const newTitle = isFirstMsg ? generateTitle(content) : conv.title

    // 把用户消息 + 空助手消息写入会话
    set(state => ({
      conversations: state.conversations.map(c =>
        c.id === convId
          ? {
              ...c,
              title: newTitle,
              messages: [...c.messages, userMsg, assistantMsg],
              updatedAt: Date.now(),
            }
          : c
      ),
    }))
    if (isFirstMsg) {
      void ipc.invoke('agent:rename-conversation', convId, newTitle).catch(() => {})
    }
    // 辅助函数：更新助手消息
    const updateAssistantMsg = (updater: (msg: AgentMessage) => AgentMessage) => {
      set(state => ({
        conversations: state.conversations.map(c =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map(m =>
                  m.id === assistantMsg.id ? updater(m) : m
                ),
              }
            : c
        ),
      }))
    }

    try {
      // 记录这一轮的在途回合（按会话索引，另一侧后台生成也能收到自己的事件）
      inflightTurns.set(convId, { assistantMsgId: assistantMsg.id, uiLocale: requestLocale })
      set({ activeRequestId: assistantMsg.id })

      // 技能目录随系统提示词一起下发：注册表可能刚开始加载（例如刚清空会话后
      // 新建第一条），先等它，别把空目录发给模型。
      await skillRegistry.ensureLoaded()
      const result = await ipc.invoke(
        'agent:prompt',
        convId,
        content.trim(),
        modelId,
        captureAgentEditorSnapshot(),
        toAgentPromptHistory(conv.messages),
        buildAgentSkillCatalog(executionContext.writingLanguage),
        thinkingLevel,
        get().executionMode,
        resolvedAssistantType,
      )
      if (!result.success) {
        logFailure('Agent', 'renderer prompt returned failure', undefined, {
          conversationId: convId,
          modelId,
          error: result.error,
        })
        updateAssistantMsg(m => ({
          ...m,
          // 主进程主动拒绝时带原因码（模型没了、上一轮还没跑完…），按码给出
          // 可读文案；未知异常仍旧只显示通用失败，不把内部文本甩进气泡。
          content: result.code
            ? describeAgentTurnRefusal(result.code, requestLocale)
            : text('生成失败，请重试。', 'Generation failed. Please try again.'),
          streaming: false,
        }))
        set({ activeRequestId: null })
        return
      }
      updateAssistantMsg(m => ({
        ...m,
        streaming: false,
        content: m.content.trim()
          ? m.content
          : text(
            '生成结束但没有返回正文。请查看 ~/.vela/logs/vela.log',
            'Generation finished with no text. See ~/.vela/logs/vela.log',
          ),
      }))
      set({ activeRequestId: null })
    } catch (error) {
      logFailure('Agent', 'renderer prompt threw', error, { conversationId: convId, modelId })
      updateAssistantMsg(m => ({
        ...m,
        content: text('生成失败，请重试。', 'Generation failed. Please try again.'),
        streaming: false,
      }))
      set({ activeRequestId: null })
    }
  },

  cancelGeneration: async (type) => {
    const state = get()
    const streamingConv = state.activeRequestId
      ? state.conversations.find(c => c.messages.some(m => m.id === state.activeRequestId || m.streaming))
      : state.conversations.find(c => c.messages.some(m => m.streaming))
    const convId = (type ? state.getActiveConversation(type)?.id : undefined)
      ?? streamingConv?.id
      ?? state.activeConversationId
    const cancelledUiLocale = (convId ? inflightTurns.get(convId)?.uiLocale : null)
      ?? useLocaleStore.getState().locale
    const stoppedText = cancelledUiLocale === 'en-US'
      ? '\n\n_(Generation stopped)_'
      : '\n\n_（已停止生成）_'
    // 通知主进程中止当前会话的 Agent
    if (convId) {
      await ipc.invoke('agent:abort', convId)
      inflightTurns.delete(convId)
    }

    // 只关闭当前会话里正在 streaming 的消息
    set(current => ({
      activeRequestId: null,
      conversations: current.conversations.map(c => c.id !== convId
        ? c
        : {
          ...c,
          messages: c.messages.map(m =>
            m.streaming ? { ...m, streaming: false, content: m.content + stoppedText } : m
          ),
        }),
    }))
  },

  resolveToolConfirmation: (toolCallId, confirmed) => {
    // 工具卡属于哪段会话就回哪段：架构/蓝图助手各自持有活跃会话，
    // 只用通用助手的会话 ID 会把确认发错会话，工具永远等不到批准。
    const conversationId = findConversationIdForToolCall(toolCallId) ?? get().activeConversationId
    // 点击立刻落到界面上：卡片不该在慢工具（联网检索等）跑完前一直停在「待确认」。
    patchToolCall(toolCallId, confirmed
      ? { status: 'running' }
      : {
          status: 'failed',
          error: useLocaleStore.getState().text('用户拒绝执行', 'Rejected by the user'),
        })
    if (!conversationId) return
    void ipc.invoke('agent:confirm', conversationId, toolCallId, confirmed)
      .then(result => {
        if (result?.success !== false) return
        patchToolCall(toolCallId, {
          status: 'failed',
          error: useLocaleStore.getState().text(
            '会话已失效，无法确认；请重新提问。',
            'The session is gone, so the confirmation was dropped. Please ask again.',
          ),
        })
      })
      .catch(() => {
        patchToolCall(toolCallId, {
          status: 'failed',
          error: useLocaleStore.getState().text('确认失败，请重试。', 'Confirmation failed; please retry.'),
        })
      })
  },
}))

// ===== 主进程 Agent 事件订阅 =====

/** 找到承载这张工具卡的会话；没有时返回 null。 */
function findConversationIdForToolCall(toolCallId: string): string | null {
  for (const conversation of useAgentStore.getState().conversations) {
    for (const message of conversation.messages) {
      if ((message.toolCalls ?? []).some(toolCall => toolCall.id === toolCallId)) {
        return conversation.id
      }
    }
  }
  return null
}

/** 就地更新一张工具卡：确认点击要先给出结果，再等主进程的权威事件收敛。 */
function patchToolCall(toolCallId: string, patch: Partial<ToolCallInfo>): void {
  useAgentStore.setState(state => ({
    conversations: state.conversations.map(conversation => {
      const ownsToolCall = conversation.messages.some(message =>
        (message.toolCalls ?? []).some(toolCall => toolCall.id === toolCallId))
      if (!ownsToolCall) return conversation
      return {
        ...conversation,
        messages: conversation.messages.map(message => {
          if (!(message.toolCalls ?? []).some(toolCall => toolCall.id === toolCallId)) return message
          return {
            ...message,
            toolCalls: (message.toolCalls ?? []).map(toolCall =>
              toolCall.id === toolCallId ? { ...toolCall, ...patch } : toolCall),
          }
        }),
      }
    }),
  }))
}

/** 按会话更新在途回合的助手消息（不依赖"当前可见的是哪一个"）。 */
function updateInflightAssistantMsg(
  conversationId: string,
  updater: (msg: AgentMessage) => AgentMessage,
): void {
  const msgId = inflightTurns.get(conversationId)?.assistantMsgId
  if (!msgId) return
  useAgentStore.setState(state => ({
    conversations: state.conversations.map(conversation => {
      if (conversation.id !== conversationId) return conversation
      return {
        ...conversation,
        messages: conversation.messages.map(message => (
          message.id === msgId ? updater(message) : message
        )),
      }
    }),
  }))
}

/**
 * 处理主进程推来的 Agent 事件：按会话定位在途回合，当前可见的是哪一个不影响。
 * 导出以便直接测试路由（渲染层监听在 window 存在时才注册）。
 */
export function handleAgentEvent({ conversationId, event }: {
  conversationId: string
  event: PiAgentEvent
}): void {
    if (!inflightTurns.has(conversationId)) return
    switch (event.type) {
      case 'text_delta':
        updateInflightAssistantMsg(conversationId, m => ({ ...m, content: m.content + event.delta }))
        break
      case 'tool_call_start':
        updateInflightAssistantMsg(conversationId, m => ({
          ...m,
          toolCalls: [...(m.toolCalls ?? []), toToolCallInfo(event.call)],
        }))
        break
      case 'tool_call_confirm':
        updateInflightAssistantMsg(conversationId, m => ({
          ...m,
          toolCalls: (m.toolCalls ?? []).map(tc =>
            tc.id === event.call.id ? { ...tc, status: 'waiting_confirm' as const } : tc
          ),
        }))
        break
      case 'tool_call_status':
        updateInflightAssistantMsg(conversationId, m => ({
          ...m,
          toolCalls: (m.toolCalls ?? []).map(tc =>
            tc.id === event.call.id
              ? {
                  ...tc,
                  status: event.call.status,
                  ...(event.call.error ? { error: event.call.error } : {}),
                }
              : tc
          ),
        }))
        break
      case 'tool_call_complete':
        updateInflightAssistantMsg(
          conversationId,
          m => applyToolCallResult(m, event.call, currentArtifactContext()),
        )
        break
      case 'done':
        updateInflightAssistantMsg(conversationId, m => ({
          ...m,
          content: event.fullText,
          streaming: false,
        }))
        inflightTurns.delete(conversationId)
        useAgentStore.setState(state => ({
          activeRequestId: null,
          conversations: state.conversations.map(c =>
            c.id === conversationId ? { ...c, updatedAt: Date.now() } : c
          ),
        }))
        break
      case 'error':
        logFailure('Agent', 'renderer received error event', undefined, {
          conversationId,
          message: event.message,
        })
        updateInflightAssistantMsg(conversationId, m => ({
          ...m,
          // 日志里留原始报文，界面上给人话。
          content: describeProviderFailure(
            event.message,
            inflightTurns.get(conversationId)?.uiLocale ?? useLocaleStore.getState().locale,
          ),
          streaming: false,
        }))
        inflightTurns.delete(conversationId)
        useAgentStore.setState({ activeRequestId: null })
        break
    }
}

if (typeof window !== 'undefined') {
  ipc.on('agent:event', handleAgentEvent)

  ipc.on('agent:renderer-action', ({ action, requestId }) => {
    void dispatchAgentRendererAction(action).then((result) => {
      if (!requestId) return
      const payload: RendererActionResult = result ?? {
        ok: false,
        error: useLocaleStore.getState().text(
          '工作流未能注册到任务中心，已拒绝报告启动成功。',
          'The workflow was not registered in the task panel, so start was not reported as success.',
        ),
      }
      return ipc.invoke('agent:renderer-action-result', requestId, payload)
    }).catch((error) => {
      logFailure('Agent', 'renderer action reply failed', error, { requestId })
      if (!requestId) return
      return ipc.invoke('agent:renderer-action-result', requestId, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    })
  })

  ipc.on('agent:conversations-updated', async () => {
    const currentSession = useAgentStore.getState().dataProjectSession
    if (!currentSession) return
    try {
      const { loadProjectAgentConversations } = await import('../services/agent/conversation-archive')
      const archive = await loadProjectAgentConversations(currentSession)
      useAgentStore.getState().hydrateFromArchive(currentSession, archive)
    } catch {
      // ignore
    }
  })
}
