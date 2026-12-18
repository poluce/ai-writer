/**
 * mcp 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */

export type MCPConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface MCPServerSummary {
  id: string
  name: string
  transport: 'stdio' | 'sse'
  disabled?: boolean
}

export interface MCPServerStatus {
  id: string
  name: string
  status: MCPConnectionStatus
  toolCount: number
  error?: string
  disabled?: boolean
}

export interface MCPToolDescription {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  serverId: string
}

export interface MCPResourceDescription {
  uri: string
  name: string
  description?: string
  mimeType?: string
  serverId: string
}

export type MCPConfigLoadResult =
  | { status: 'missing'; servers: [] }
  | { status: 'loaded'; servers: MCPServerSummary[] }
  | { status: 'error'; servers: []; error: string }

export type MCPConfigLoadResponse =
  | ({ status: 'missing'; servers: [] } & { success: true })
  | ({ status: 'loaded'; servers: MCPServerSummary[] } & { success: true })
  | ({ status: 'error'; servers: []; error: string } & { success: false })

export interface MCPServerConfigView {
  id: string
  transport: 'stdio' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  disabled?: boolean
}

export interface MCPServerSaveRequest {
  id: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  disabled?: boolean
}

export interface MCPChannels {
  'mcp:load-config': { args: []; return: MCPConfigLoadResponse }
  'mcp:connect': { args: [serverId: string]; return: { success: boolean; error?: string } }
  'mcp:disconnect': { args: [serverId: string]; return: { success: boolean; error?: string } }
  'mcp:disconnect-all': { args: []; return: { success: boolean; error?: string } }
  'mcp:list-tools': { args: []; return: MCPToolDescription[] }
  'mcp:list-resources': { args: []; return: MCPResourceDescription[] }
  'mcp:get-servers-status': { args: []; return: MCPServerStatus[] }
  'mcp:get-config-path': { args: []; return: string }
  /** 按需读取单个服务器的完整配置（设置页编辑用）。 */
  'mcp:get-server-config': { args: [serverId: string]; return: { success: boolean; config?: MCPServerConfigView; error?: string } }
  /** 新增或覆盖一个服务器（原子写盘并重新加载）。 */
  'mcp:save-server': { args: [request: MCPServerSaveRequest]; return: { success: boolean; error?: string } }
  /** 删除一个服务器（原子写盘、断开连接并重新加载）。 */
  'mcp:delete-server': { args: [serverId: string]; return: { success: boolean; error?: string } }
}

export interface MCPStreamEvents {
  /** MCP 服务器配置发生增删改（设置页或项目助手工具写入）后推送。 */
  'mcp:config-changed': Record<string, never>
}
