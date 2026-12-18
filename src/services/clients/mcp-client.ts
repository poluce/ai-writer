/**
 * mcp 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, AllEventChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function onMcpConfigChanged(listener: (payload: AllEventChannels['mcp:config-changed']) => void): () => void {
  return ipc.on('mcp:config-changed', listener)
}

export function mcpConnect(...args: AllInvokeChannels['mcp:connect']['args']): Promise<AllInvokeChannels['mcp:connect']['return']> {
  return ipc.invoke('mcp:connect', ...args)
}
export function mcpConnectWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:connect']['args']): Promise<AllInvokeChannels['mcp:connect']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:connect', ...args)
}

export function mcpDeleteServer(...args: AllInvokeChannels['mcp:delete-server']['args']): Promise<AllInvokeChannels['mcp:delete-server']['return']> {
  return ipc.invoke('mcp:delete-server', ...args)
}
export function mcpDeleteServerWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:delete-server']['args']): Promise<AllInvokeChannels['mcp:delete-server']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:delete-server', ...args)
}

export function mcpDisconnect(...args: AllInvokeChannels['mcp:disconnect']['args']): Promise<AllInvokeChannels['mcp:disconnect']['return']> {
  return ipc.invoke('mcp:disconnect', ...args)
}
export function mcpDisconnectWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:disconnect']['args']): Promise<AllInvokeChannels['mcp:disconnect']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:disconnect', ...args)
}

export function mcpDisconnectAll(...args: AllInvokeChannels['mcp:disconnect-all']['args']): Promise<AllInvokeChannels['mcp:disconnect-all']['return']> {
  return ipc.invoke('mcp:disconnect-all', ...args)
}
export function mcpDisconnectAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:disconnect-all']['args']): Promise<AllInvokeChannels['mcp:disconnect-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:disconnect-all', ...args)
}

export function mcpGetConfigPath(...args: AllInvokeChannels['mcp:get-config-path']['args']): Promise<AllInvokeChannels['mcp:get-config-path']['return']> {
  return ipc.invoke('mcp:get-config-path', ...args)
}
export function mcpGetConfigPathWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:get-config-path']['args']): Promise<AllInvokeChannels['mcp:get-config-path']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:get-config-path', ...args)
}

export function mcpGetServerConfig(...args: AllInvokeChannels['mcp:get-server-config']['args']): Promise<AllInvokeChannels['mcp:get-server-config']['return']> {
  return ipc.invoke('mcp:get-server-config', ...args)
}
export function mcpGetServerConfigWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:get-server-config']['args']): Promise<AllInvokeChannels['mcp:get-server-config']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:get-server-config', ...args)
}

export function mcpGetServersStatus(...args: AllInvokeChannels['mcp:get-servers-status']['args']): Promise<AllInvokeChannels['mcp:get-servers-status']['return']> {
  return ipc.invoke('mcp:get-servers-status', ...args)
}
export function mcpGetServersStatusWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:get-servers-status']['args']): Promise<AllInvokeChannels['mcp:get-servers-status']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:get-servers-status', ...args)
}

export function mcpListResources(...args: AllInvokeChannels['mcp:list-resources']['args']): Promise<AllInvokeChannels['mcp:list-resources']['return']> {
  return ipc.invoke('mcp:list-resources', ...args)
}
export function mcpListResourcesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:list-resources']['args']): Promise<AllInvokeChannels['mcp:list-resources']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:list-resources', ...args)
}

export function mcpListTools(...args: AllInvokeChannels['mcp:list-tools']['args']): Promise<AllInvokeChannels['mcp:list-tools']['return']> {
  return ipc.invoke('mcp:list-tools', ...args)
}
export function mcpListToolsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:list-tools']['args']): Promise<AllInvokeChannels['mcp:list-tools']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:list-tools', ...args)
}

export function mcpLoadConfig(...args: AllInvokeChannels['mcp:load-config']['args']): Promise<AllInvokeChannels['mcp:load-config']['return']> {
  return ipc.invoke('mcp:load-config', ...args)
}
export function mcpLoadConfigWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:load-config']['args']): Promise<AllInvokeChannels['mcp:load-config']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:load-config', ...args)
}

export function mcpSaveServer(...args: AllInvokeChannels['mcp:save-server']['args']): Promise<AllInvokeChannels['mcp:save-server']['return']> {
  return ipc.invoke('mcp:save-server', ...args)
}
export function mcpSaveServerWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['mcp:save-server']['args']): Promise<AllInvokeChannels['mcp:save-server']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'mcp:save-server', ...args)
}
