import { describe, it, expect, vi, beforeEach } from 'vitest'
import { openMcpSdkSession } from '../../../../../electron/mcp/mcp-sdk-session'

const mockConnect = vi.fn()
const mockListTools = vi.fn().mockResolvedValue({ tools: [{ name: 'test_tool' }] })
const mockListResources = vi.fn().mockResolvedValue({ resources: [] })
const mockCallTool = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'result' }] })
const mockClose = vi.fn().mockResolvedValue(undefined)
const mockGetServerCapabilities = vi.fn()

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => {
  return {
    Client: class MockClient {
      connect = mockConnect
      listTools = mockListTools
      listResources = mockListResources
      callTool = mockCallTool
      close = mockClose
      getServerCapabilities = mockGetServerCapabilities
    },
  }
})

vi.mock('@modelcontextprotocol/sdk/client/sse.js', () => ({
  SSEClientTransport: class MockSSETransport {
    constructor(public url: unknown) {}
  },
}))

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: class MockStdioTransport {
    constructor(public opts: unknown) {}
  },
}))

vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: class MockStreamableHTTPTransport {
    constructor(public url: unknown) {}
  },
}))

describe('openMcpSdkSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetServerCapabilities.mockReturnValue({ tools: {}, resources: {} })
  })

  it('connects via stdio transport', async () => {
    mockConnect.mockResolvedValue(undefined)
    const session = await openMcpSdkSession({
      transport: 'stdio',
      command: 'node',
      args: ['index.js'],
    })

    expect(mockConnect).toHaveBeenCalledTimes(1)
    const tools = await session.listTools()
    expect(tools.tools).toHaveLength(1)
  })

  it('connects via streamable-http directly', async () => {
    mockConnect.mockResolvedValue(undefined)
    const session = await openMcpSdkSession({
      transport: 'streamable-http',
      url: 'https://api.example.com/mcp',
    })

    expect(mockConnect).toHaveBeenCalledTimes(1)
    const tools = await session.listTools()
    expect(tools.tools[0].name).toBe('test_tool')
  })

  it('连接成功时使用服务器推送事件（SSE）', async () => {
    mockConnect.mockResolvedValue(undefined)
    const session = await openMcpSdkSession({
      transport: 'sse',
      url: 'https://api.example.com/sse',
    })

    expect(mockConnect).toHaveBeenCalledTimes(1)
    const tools = await session.listTools()
    expect(tools.tools[0].name).toBe('test_tool')
  })

  it('服务器推送事件（SSE）返回 405 时，自动退回到可流式 HTTP 客户端传输', async () => {
  // 第一次连接尝试（服务器推送事件）返回 405。
    mockConnect
      .mockRejectedValueOnce(new Error('SSE error: Non-200 status code (405)'))
      .mockResolvedValueOnce(undefined) // Second attempt (StreamableHTTP) succeeds

    const session = await openMcpSdkSession({
      transport: 'sse',
      url: 'https://api.anysearch.com/mcp',
    })

  // 连接接口被调用两次（先用服务器推送事件，失败后改用可流式 HTTP 传输）。
    expect(mockConnect).toHaveBeenCalledTimes(2)
    const tools = await session.listTools()
    expect(tools.tools[0].name).toBe('test_tool')
  })

  it('服务器推送事件（SSE）连接返回 405 以外的错误时原样传播', async () => {
    mockConnect.mockRejectedValueOnce(new Error('Connection refused (ECONNREFUSED)'))

    await expect(openMcpSdkSession({
      transport: 'sse',
      url: 'https://api.example.com/sse',
    })).rejects.toThrow('Connection refused')
  })

  it('外部工具协议（MCP）服务器未声明资源能力时，不请求资源列表并返回空列表', async () => {
    mockConnect.mockResolvedValue(undefined)
    mockGetServerCapabilities.mockReturnValue({ tools: {} })

    const session = await openMcpSdkSession({
      transport: 'streamable-http',
      url: 'https://api.example.com/mcp',
    })

    await expect(session.listResources()).resolves.toEqual({ resources: [] })
    expect(mockListResources).not.toHaveBeenCalled()
  })

  it('外部工具协议（MCP）服务器声明资源能力时，请求并返回资源列表', async () => {
    mockConnect.mockResolvedValue(undefined)
    mockGetServerCapabilities.mockReturnValue({ resources: {} })
    mockListResources.mockResolvedValueOnce({
      resources: [{ uri: 'file:///notes.md', name: 'notes' }],
    })

    const session = await openMcpSdkSession({
      transport: 'streamable-http',
      url: 'https://api.example.com/mcp',
    })

    await expect(session.listResources()).resolves.toEqual({
      resources: [{ uri: 'file:///notes.md', name: 'notes' }],
    })
    expect(mockListResources).toHaveBeenCalledTimes(1)
  })

  it('外部工具协议（MCP）服务器未声明工具能力时，不请求工具列表并返回空列表', async () => {
    mockConnect.mockResolvedValue(undefined)
    mockGetServerCapabilities.mockReturnValue({ resources: {} })

    const session = await openMcpSdkSession({
      transport: 'streamable-http',
      url: 'https://api.example.com/mcp',
    })

    await expect(session.listTools()).resolves.toEqual({ tools: [] })
    expect(mockListTools).not.toHaveBeenCalled()
  })

  it('外部工具协议（MCP）服务器没有声明任何能力时，不发起工具或资源列表请求', async () => {
    mockConnect.mockResolvedValue(undefined)
    mockGetServerCapabilities.mockReturnValue(undefined)

    const session = await openMcpSdkSession({
      transport: 'streamable-http',
      url: 'https://api.example.com/mcp',
    })

    await expect(session.listTools()).resolves.toEqual({ tools: [] })
    await expect(session.listResources()).resolves.toEqual({ resources: [] })
    expect(mockListTools).not.toHaveBeenCalled()
    expect(mockListResources).not.toHaveBeenCalled()
  })
})
