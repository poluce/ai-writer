/**
 * llm 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, AllEventChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function llmCancel(...args: AllInvokeChannels['llm:cancel']['args']): Promise<AllInvokeChannels['llm:cancel']['return']> {
  return ipc.invoke('llm:cancel', ...args)
}
export function llmCancelWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:cancel']['args']): Promise<AllInvokeChannels['llm:cancel']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:cancel', ...args)
}

export function llmDeleteModel(...args: AllInvokeChannels['llm:delete-model']['args']): Promise<AllInvokeChannels['llm:delete-model']['return']> {
  return ipc.invoke('llm:delete-model', ...args)
}
export function llmDeleteModelWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:delete-model']['args']): Promise<AllInvokeChannels['llm:delete-model']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:delete-model', ...args)
}

export function llmDiscoverModels(...args: AllInvokeChannels['llm:discover-models']['args']): Promise<AllInvokeChannels['llm:discover-models']['return']> {
  return ipc.invoke('llm:discover-models', ...args)
}
export function llmDiscoverModelsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:discover-models']['args']): Promise<AllInvokeChannels['llm:discover-models']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:discover-models', ...args)
}

export function llmGenerateStream(...args: AllInvokeChannels['llm:generate-stream']['args']): Promise<AllInvokeChannels['llm:generate-stream']['return']> {
  return ipc.invoke('llm:generate-stream', ...args)
}
export function llmGenerateStreamWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:generate-stream']['args']): Promise<AllInvokeChannels['llm:generate-stream']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:generate-stream', ...args)
}

export function llmGetDefaultEmbeddingModel(...args: AllInvokeChannels['llm:get-default-embedding-model']['args']): Promise<AllInvokeChannels['llm:get-default-embedding-model']['return']> {
  return ipc.invoke('llm:get-default-embedding-model', ...args)
}
export function llmGetDefaultEmbeddingModelWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:get-default-embedding-model']['args']): Promise<AllInvokeChannels['llm:get-default-embedding-model']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:get-default-embedding-model', ...args)
}

export function llmGetDefaultModel(...args: AllInvokeChannels['llm:get-default-model']['args']): Promise<AllInvokeChannels['llm:get-default-model']['return']> {
  return ipc.invoke('llm:get-default-model', ...args)
}
export function llmGetDefaultModelWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:get-default-model']['args']): Promise<AllInvokeChannels['llm:get-default-model']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:get-default-model', ...args)
}

export function llmListModels(...args: AllInvokeChannels['llm:list-models']['args']): Promise<AllInvokeChannels['llm:list-models']['return']> {
  return ipc.invoke('llm:list-models', ...args)
}
export function llmListModelsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:list-models']['args']): Promise<AllInvokeChannels['llm:list-models']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:list-models', ...args)
}

export function llmSaveModel(...args: AllInvokeChannels['llm:save-model']['args']): Promise<AllInvokeChannels['llm:save-model']['return']> {
  return ipc.invoke('llm:save-model', ...args)
}
export function llmSaveModelWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:save-model']['args']): Promise<AllInvokeChannels['llm:save-model']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:save-model', ...args)
}

export function onLlmStreamDone(listener: (payload: AllEventChannels['llm:stream-done']) => void): () => void {
  return ipc.on('llm:stream-done', listener)
}

export function onLlmStreamError(listener: (payload: AllEventChannels['llm:stream-error']) => void): () => void {
  return ipc.on('llm:stream-error', listener)
}

export function llmTestConnection(...args: AllInvokeChannels['llm:test-connection']['args']): Promise<AllInvokeChannels['llm:test-connection']['return']> {
  return ipc.invoke('llm:test-connection', ...args)
}
export function llmTestConnectionWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['llm:test-connection']['args']): Promise<AllInvokeChannels['llm:test-connection']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'llm:test-connection', ...args)
}

export function llmSetDefaultModel(...args: AllInvokeChannels['llm:set-default-model']['args']): Promise<AllInvokeChannels['llm:set-default-model']['return']> {
  return ipc.invoke('llm:set-default-model', ...args)
}

export function llmSetDefaultEmbeddingModel(...args: AllInvokeChannels['llm:set-default-embedding-model']['args']): Promise<AllInvokeChannels['llm:set-default-embedding-model']['return']> {
  return ipc.invoke('llm:set-default-embedding-model', ...args)
}
