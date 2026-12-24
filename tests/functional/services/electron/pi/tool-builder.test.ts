import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../../../electron/mcp/mcp-manager', () => ({
  mcpManager: {
    getAllTools: () => [{
      name: 'search',
      description: 'Search',
      inputSchema: {},
      serverId: 'docs',
    }],
  },
}))
vi.mock('../../../../../electron/database', () => ({
  getProjectDb: vi.fn(() => ({})),
}))
vi.mock('../../../../../electron/pi/project-context', () => ({
  capturePiProjectContext: () => ({ projectId: 'test-project', rootPath: '/workspace/novel' }),
}))

import { buildAgentTools, buildArchitectAgentTools, buildBlueprintAgentTools, buildReviewAgentTools, buildToolsForAssistantType, buildWriterAgentTools, confirmationToolNames, sequentialToolNames } from '../../../../../electron/pi/tool-builder'

describe('buildAgentTools', () => {
  it('keeps every tool name flat, colon-free and snake case', () => {
    // 工具名是单层平坦名字空间：harness 按名字做全局唯一校验，名字里不允许冒号
    // （Gemini 的函数名规范同样只接受字母数字、下划线、点、横线）。唯一的“前缀”
  // 是外部工具协议（MCP）的 `mcp__<服务器>__<工具名>` 约定，用的也是下划线。
    const names = buildAgentTools('zh-CN', () => {}).map(tool => tool.name)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      expect(name).not.toContain(':')
      expect(name).toMatch(/^[a-z0-9_]+$/)
    }
  })

  it('always mounts the full project tool set', () => {
    const names = buildAgentTools('zh-CN', () => {}).map(tool => tool.name)
    for (const projectTool of [
      'novel_config', 'story_architecture',
      'read_architecture', 'manage_characters', 'read_blueprint', 'manage_drafts',
      'read_project_state', 'read_project_information', 'read_narrative_threads', 'manage_narrative_threads', 'search_knowledge', 'read_file', 'list_files',
      'manage_skills', 'open_editor', 'operate_app', 'annotate_app',
      'propose_chapter_blueprint', 'manage_mcp', 'manage_assistant_models',
    ]) {
      expect(names).toContain(projectTool)
    }
    expect(names).toContain('mcp__docs__search')
    expect(names).not.toContain('report_to_lead')
    expect(names).not.toContain('load_writing_skill')
    expect(names).not.toContain('inspect_writing_skill')
    expect(names).not.toContain('install_writing_skill')
  })

  it('把写文件工具和外部工具协议（MCP）工具标记为按顺序执行，读取工具仍可并行', () => {
    const tools = buildAgentTools('zh-CN', () => {})
    const novelConfig = tools.find(tool => tool.name === 'novel_config')
    const manageDrafts = tools.find(tool => tool.name === 'manage_drafts')
    const mcp = tools.find(tool => tool.name === 'mcp__docs__search')
    const read = tools.find(tool => tool.name === 'read_file')
    expect(novelConfig?.executionMode).toBe('sequential')
    expect(manageDrafts?.executionMode).toBe('sequential')
    expect(mcp?.executionMode).toBe('sequential')
    expect(read?.executionMode).toBeUndefined()
  })

  it('exposes one overview tool and no list_chapters', () => {
    const tools = buildAgentTools('zh-CN', () => {})
    const names = tools.map(tool => tool.name)

    expect(names).not.toContain('list_chapters')
    expect(names).toContain('read_project_state')
    expect(names).toContain('read_blueprint')
    // 角色事实统一通过 manage_characters 进行读取与管理。
    expect(names).toContain('manage_characters')
  })

  it('gives every built-in tool an English description without Chinese fallback', () => {
    const tools = buildAgentTools('en-US', () => {})

    for (const tool of tools) {
      if (tool.name.startsWith('mcp__')) continue
      expect(tool.description, tool.name).toBeTruthy()
      expect(`${tool.description}\n${tool.name}`, tool.name).not.toMatch(/[\u3400-\u9fff]/u)
    }
  })

  it('keeps only the intended tools behind user confirmation', () => {
    expect([...confirmationToolNames()].sort()).toEqual([
      // harness 自带的执行工具同样逐次确认。
      'bash',
      'delegate_to_assistant',
      'delete_review_report',
      'edit',
      'manage_assistant_models',
      'manage_characters',
      'manage_drafts',
      'manage_knowledge_base',
      'manage_mcp',
      'manage_narrative_threads',
      'manage_review_reports',
      'manage_skills',
      'novel_config',
      'operate_app',
      'propose_chapter_blueprint',
      'story_architecture',
      'submit_chapter_review',
      'write',
    ])
  })

  it('keeps sequentialToolNames explicitly defined and decoupled from confirmation', () => {
    expect([...sequentialToolNames()].sort()).toEqual([
      'annotate_app',
      'bash',
      'delegate_to_assistant',
      'delete_review_report',
      'edit',
      'manage_assistant_models',
      'manage_characters',
      'manage_drafts',
      'manage_knowledge_base',
      'manage_mcp',
      'manage_narrative_threads',
      'manage_review_reports',
      'manage_skills',
      'novel_config',
      'open_editor',
      'operate_app',
      'propose_chapter_blueprint',
      'report_to_lead',
      'story_architecture',
      'submit_chapter_review',
      'write',
    ])
  })

  it('attaches delegate_to_assistant to project assistant only when delegate handler is provided', () => {
    const withoutDelegate = buildAgentTools('zh-CN', () => {})
    expect(withoutDelegate.some(t => t.name === 'delegate_to_assistant')).toBe(false)

    const withDelegate = buildAgentTools('zh-CN', () => {}, [], [], vi.fn())
    expect(withDelegate.some(t => t.name === 'delegate_to_assistant')).toBe(true)
  })

  it('keeps manage_drafts read-only on the lead general assistant so writing is delegated', async () => {
    const tools = buildAgentTools('zh-CN', () => {})
    const manageDrafts = tools.find(tool => tool.name === 'manage_drafts')
    expect(manageDrafts?.description).toContain('只读草稿工具')
    const denied = await manageDrafts?.execute('c1', { action: 'write', chapter_number: 1, content: 'x' } as never, undefined as never, undefined as never) as {
      content: Array<{ text?: string }>
      isError?: boolean
    }
    expect(denied.isError).toBe(true)
    expect(denied.content[0]?.text).toContain('委派写作助手')
  })
})

describe('review assistant tool closure', () => {
  it('can read back the review reports it writes and list project files', () => {
    const names = buildReviewAgentTools('zh-CN', () => {}).map(tool => tool.name)
    expect(names).toContain('submit_chapter_review')
    expect(names).toContain('manage_review_reports')
    expect(names).toContain('list_files')
    expect(names).toContain('read_narrative_threads')
    expect(names).not.toContain('operate_app')
    expect(names).not.toContain('annotate_app')
    expect(names).not.toContain('manage_narrative_threads')
    expect(names).not.toContain('manage_assistant_models')
    expect(names).not.toContain('bash')
    expect(names).toContain('report_to_lead')
  })

  it('mounts shared read tools for every assistant type', () => {
    for (const assistantType of ['general', 'architect', 'blueprint', 'writer', 'review'] as const) {
      const names = buildToolsForAssistantType(assistantType, 'zh-CN', () => {}).map(tool => tool.name)
      expect(names, assistantType).toContain('list_files')
      expect(names, assistantType).toContain('read_narrative_threads')
      expect(names, assistantType).toContain('read_project_information')
    }
  })
})

describe('buildWriterAgentTools', () => {
  it('mounts prose, character, and narrative-thread tools while blocking config/blueprint/review/OS writes', () => {
    const tools = buildWriterAgentTools('zh-CN', () => {})
    const names = tools.map(t => t.name)

    expect(names).toContain('manage_drafts')
    expect(names).toContain('manage_characters')
    expect(names).toContain('manage_narrative_threads')
    expect(names).toContain('read_blueprint')
    expect(names).toContain('read_continuity_facts')
    expect(names).toContain('read_architecture')
    expect(names).toContain('read_narrative_threads')
    expect(names).toContain('read_project_state')
    expect(names).toContain('read_project_information')
    expect(names).toContain('search_knowledge')
    expect(names).toContain('open_editor')
    expect(names).not.toContain('operate_app')
    expect(names).not.toContain('annotate_app')
    expect(names).toContain('manage_skills')

    const manageDrafts = tools.find(t => t.name === 'manage_drafts')
    expect(manageDrafts?.description).toContain('全功能草稿中枢工具')
    expect(manageDrafts?.executionMode).toBe('sequential')

    expect(names).not.toContain('novel_config')
    expect(names).not.toContain('story_architecture')
    expect(names).not.toContain('propose_chapter_blueprint')
    expect(names).toContain('manage_review_reports')
    expect(names).not.toContain('submit_chapter_review')
    expect(names).not.toContain('delete_review_report')
    expect(names).toContain('manage_knowledge_base')
    expect(names).not.toContain('manage_mcp')
    expect(names).not.toContain('manage_assistant_models')
    expect(names).not.toContain('delegate_to_assistant')
    expect(names).toContain('report_to_lead')
    expect(names).not.toContain('write')
    expect(names).not.toContain('edit')
    expect(names).not.toContain('bash')
  })
})

describe('buildArchitectAgentTools', () => {
  it('mounts strictly focused architecture and worldbuilding tools without raw write or draft tools', () => {
    const tools = buildArchitectAgentTools('zh-CN', () => {})
    const names = tools.map(t => t.name)

    // 包含的架构工具
    expect(names).toContain('novel_config')
    expect(names).toContain('story_architecture')
    expect(names).toContain('read_architecture')
    expect(names).toContain('read_blueprint')
    expect(names).toContain('read_project_state')
    expect(names).toContain('read_project_information')
    expect(names).toContain('read_narrative_threads')
    expect(names).toContain('manage_narrative_threads')
    expect(names).toContain('search_knowledge')
    expect(names).toContain('manage_knowledge_base')
    expect(names).toContain('read_file')
    expect(names).toContain('list_files')
    expect(names).toContain('open_editor')
    expect(names).not.toContain('operate_app')
    expect(names).not.toContain('annotate_app')
    expect(names).toContain('propose_chapter_blueprint')
    expect(names).toContain('manage_characters')
    expect(names).toContain('web_fetch')

    // 严禁包含破坏性写工具与正文草稿工具
    expect(names).not.toContain('manage_drafts')
    expect(names).not.toContain('write')
    expect(names).not.toContain('edit')
    expect(names).not.toContain('bash')
    // 每个助手都有自己的技能管理工具（技能库写入不属于项目事实修改）。
    expect(names).toContain('manage_skills')
    expect(names).not.toContain('manage_mcp')
    expect(names).not.toContain('manage_assistant_models')
    expect(names).not.toContain('delegate_to_assistant')
    expect(names).toContain('report_to_lead')
  })

  it('marks sequential tools appropriately for serial execution', () => {
    const tools = buildArchitectAgentTools('zh-CN', () => {})
    const novelConfig = tools.find(tool => tool.name === 'novel_config')
    const storyArch = tools.find(tool => tool.name === 'story_architecture')
    const read = tools.find(tool => tool.name === 'read_file')

    expect(novelConfig?.executionMode).toBe('sequential')
    expect(storyArch?.executionMode).toBe('sequential')
    expect(read?.executionMode).toBeUndefined()
  })
})

describe('buildBlueprintAgentTools', () => {
  it('mounts chapter blueprint tools and excludes draft prose tools and raw OS tools', () => {
    const tools = buildBlueprintAgentTools('zh-CN', () => {})
    const names = tools.map(t => t.name)

    // 包含的核心工具
    expect(names).toContain('propose_chapter_blueprint')
    expect(names).toContain('read_blueprint')
    expect(names).toContain('read_continuity_facts')
    expect(names).toContain('read_narrative_threads')
    expect(names).toContain('read_project_state')
    expect(names).toContain('read_project_information')
    expect(names).toContain('read_architecture')
    expect(names).toContain('manage_characters')
    expect(names).toContain('search_knowledge')
    expect(names).toContain('read_file')
    expect(names).toContain('list_files')
    expect(names).toContain('open_editor')
    expect(names).not.toContain('operate_app')
    expect(names).not.toContain('annotate_app')
    expect(names).toContain('web_fetch')

    // 严禁包含的工具
    expect(names).not.toContain('manage_drafts')
    expect(names).not.toContain('manage_narrative_threads')
    expect(names).not.toContain('write')
    expect(names).not.toContain('edit')
    expect(names).not.toContain('bash')
    // 每个助手都有自己的技能管理工具。
    expect(names).toContain('manage_skills')
    expect(names).not.toContain('manage_mcp')
    expect(names).not.toContain('manage_assistant_models')
    expect(names).not.toContain('delegate_to_assistant')
    expect(names).toContain('report_to_lead')
  })

  it('marks blueprint proposal sequential', () => {
    const tools = buildBlueprintAgentTools('zh-CN', () => {})
    const proposeBlueprint = tools.find(tool => tool.name === 'propose_chapter_blueprint')
    const readBlueprint = tools.find(tool => tool.name === 'read_blueprint')

    expect(proposeBlueprint?.executionMode).toBe('sequential')
    expect(readBlueprint?.executionMode).toBeUndefined()
  })
})
