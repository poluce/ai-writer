import { describe, expect, it } from 'vitest'

import { createManageMcpTool } from '../../../../../electron/pi/tools/manage-mcp.tool.ts'
import { createManageSkillsTool, defaultSkillStageForAssistant } from '../../../../../electron/pi/tools/manage-skills.tool.ts'
import { createNovelConfigTool } from '../../../../../electron/pi/tools/novel-config.tool.ts'
import { createStoryArchitectureTool } from '../../../../../electron/pi/tools/story-architecture.tool.ts'
import { createWebFetchTool } from '../../../../../electron/pi/tools/web-fetch.tool.ts'

const sink = () => undefined

describe('tool declarations carry the migrated usage rules', () => {
  it('web_fetch requires itself instead of bash/curl/wget', () => {
    const zh = createWebFetchTool('zh-CN').description
    const en = createWebFetchTool('en-US').description
    expect(zh).toContain('bash')
    expect(zh).toContain('curl')
    expect(zh).toContain('wget')
    expect(en).toContain('bash')
    expect(en).toContain('curl')
    expect(en).toContain('wget')
  })

  it('manage_mcp forbids manual bash proxy scripts', () => {
    expect(createManageMcpTool('zh-CN').description).toContain('bash')
    expect(createManageMcpTool('zh-CN').description).toContain('代理')
    expect(createManageMcpTool('en-US').description).toContain('bash')
    expect(createManageMcpTool('en-US').description).toContain('prox')
  })

  it('novel_config and story_architecture require reading before modifying', () => {
    expect(createNovelConfigTool('zh-CN', sink).description).toContain('action: "read"')
    expect(createNovelConfigTool('zh-CN', sink).description).toContain('局部替换')
    expect(createStoryArchitectureTool('zh-CN', sink).description).toContain('action: "read"')
    expect(createStoryArchitectureTool('en-US', sink).description).toContain('action: "read"')
  })

  it('defaults new skill stages per assistant and exposes stage/audience', () => {
    expect(defaultSkillStageForAssistant('general')).toBe('planning')
    expect(defaultSkillStageForAssistant('architect')).toBe('planning')
    expect(defaultSkillStageForAssistant('blueprint')).toBe('planning')
    expect(defaultSkillStageForAssistant('writer')).toBe('drafting')
    expect(defaultSkillStageForAssistant('review')).toBe('review')

    const schema = createManageSkillsTool('zh-CN', []).parameters as {
      properties?: Record<string, unknown>
    }
    expect(schema.properties).toHaveProperty('stage')
    expect(schema.properties).toHaveProperty('audience')
  })
})
