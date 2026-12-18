/**
 * IPC 频道定义 — 渲染进程与主进程的类型安全通信契约
 * 所有 IPC 调用都通过此文件定义频道名和参数/返回值类型
 * 域数据模型在 domain-data.ts；此处再导出保持既有导入路径不变。
 */

// 迁移后：频道与契约类型按领域位于 src/shared/ipc/*，此处仅聚合；既有的所有导入路径保持可用。
export * from './ipc/config'
export * from './ipc/project'
export * from './ipc/llm'
export * from './ipc/data'
export * from './ipc/knowledge'
export * from './ipc/chapter'
export * from './ipc/mcp'
export * from './ipc/agent'
export * from './ipc/world-map'

import type { BlueprintCharacterSyncOperation, BlueprintRangeCommitReceipt, BlueprintRangeCommitRequest } from './contracts/blueprint-commit'
import type { CharacterData } from './contracts/character'
import type { DraftFull, DraftMeta } from './contracts/draft'
import type { FinalizedDraftExportAuthorityReceipt, FinalizedDraftExportSnapshot } from './contracts/finalization'
import type { PostProcessRunData, PostProcessStepData } from './contracts/post-process'
import type { ProjectCoreData, ProjectCoreSynopsisCommitRequest } from './contracts/project-core'
import type { ReviewFull, ReviewMeta } from './contracts/review'
import type { RevisionFull, RevisionMeta } from './contracts/revision'
import type { AgentChannels, AgentStreamEvents } from './ipc/agent'
import type { ChapterLifecycleChannels } from './ipc/chapter'
import type { ConfigChannels, ModelProviderResourceChannels, OfficialHomepageChannels, SkinChannels, UpdateChannels, UpdateStateEvents, WindowChannels, WindowEvents } from './ipc/config'
import type { AppDataChannels, DatabaseChannels } from './ipc/data'
import type { KnowledgeBaseChannels } from './ipc/knowledge'
import type { LLMChannels, LLMStreamEvents } from './ipc/llm'
import type { MCPChannels, MCPStreamEvents } from './ipc/mcp'
import type { FileChannels, ProjectChannels } from './ipc/project'
import type { WorldMapChannels } from './ipc/world-map'

export type AllInvokeChannels = WindowChannels & OfficialHomepageChannels & ModelProviderResourceChannels & ConfigChannels & UpdateChannels & SkinChannels & ProjectChannels & FileChannels & AppDataChannels & LLMChannels & DatabaseChannels & KnowledgeBaseChannels & ChapterLifecycleChannels & MCPChannels & AgentChannels & WorldMapChannels

export type AllEventChannels = LLMStreamEvents & UpdateStateEvents & WindowEvents & AgentStreamEvents & MCPStreamEvents

export type InvokeChannel = keyof AllInvokeChannels

export type EventChannel = keyof AllEventChannels

// 域数据模型唯一定义处在 domain-data.ts；此处再导出保持既有导入路径。
export type {
  AppPromptLoadReceipt,
  AppPromptTemplate,
  CreationTaskKey,
  ExternalDirectoryGrant,
  ExternalFileGrant,
  FileNode,
  LLMFinishReason,
  LLMRequest,
  ModelExecutionCapabilityEvidence,
  ModelExecutionCapabilityEvidenceSource,
  ModelExecutionLeaseReceipt,
  ModelProfile,
  NovelConfig,
  ProjectClearOptions,
  ProjectClearScope,
  ProjectData,
  ProjectSessionContext,
  PromptLoadDiagnostic,
  TaskModelConfig,
  TaskModelRouting,
  TokenUsage} from './domain-data'

/** Renderer-captured source draft contract revalidated by the main-process write transaction. */
export type { ExpectedDraftSource } from './contracts/draft'

export type {
  BlueprintCharacterSyncOperation,
  BlueprintRangeCommitReceipt,
  BlueprintRangeCommitRequest,
  CharacterData,
  DraftFull,
  DraftMeta,
  FinalizedDraftExportAuthorityReceipt,
  FinalizedDraftExportSnapshot,
  PostProcessRunData,
  PostProcessStepData,
  ProjectCoreData,
  ProjectCoreSynopsisCommitRequest,
  ReviewFull,
  ReviewMeta,
  RevisionFull,
  RevisionMeta}
