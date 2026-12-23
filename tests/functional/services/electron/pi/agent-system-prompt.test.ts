import { describe, expect, it } from 'vitest'

import { renderAssistantIdentity } from '../../../../../src/services/agent/assistant-identity'
import { filterAgentSkillCatalog, type AgentSkillCatalogEntry } from '../../../../../src/shared/agent-skills'
import { getBuiltinPromptTemplate } from '../../../../../src/services/prompt-templates'
import type { ProjectCoreData } from '../../../../../electron/repositories/project-core-repository'
import { buildAssistantProjectFactsBlock, buildAssistantSystemPrompt } from '../../../../../electron/pi/agent-system-prompt'
import { resolveAssistantPromptBlocks } from '../../../../../electron/pi/assistant-prompt'

function core(overrides: Partial<ProjectCoreData> = {}): ProjectCoreData {
  return {
    projectName: '潮门',
    genre: '悬疑',
    subGenre: '',
    targetAudience: '男频',
    totalChapters: 80,
    wordsPerChapter: 3000,
    writingLanguage: 'zh-CN',
    creativeStrategy: 'auto',
    narrativeThreadDormantChapterThreshold: 3,
    needsGoldenFinger: true,
    plotStructure: 'three_act',
    narrativePov: 'third_limited',
    writingStyle: '短句，克制。',
    referenceWorks: '',
    globalGuidance: '',
    goldenFinger: '',
    coreOutline: '顾舟必须在终章前揭开潮门真相。',
    worldSetting: '',
    protagonistProfile: '',
    premise: '',
    worldbuilding: '',
    charactersArch: '',
    synopsis: '',
    characterStates: '',
    ...overrides,
  }
}

const sceneSkill = {
  name: 'scene-craft',
  description: 'Scene craft',
  location: '/home/me/.vela/skills/scene-craft/SKILL.md',
  source: 'user' as const,
}

describe('buildAssistantSystemPrompt', () => {
  it('orders blocks as hard rules → identity → work rules → project-facts instruction', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    const order = [
      prompt.indexOf('【不可变系统合同】'),
      prompt.indexOf('长篇小说统筹与创作主助手'),
      prompt.indexOf('【多助手协同调度能力】'),
      prompt.indexOf('read_project_information'),
    ]
    expect(order.every(index => index >= 0)).toBe(true)
    expect([...order].sort((left, right) => left - right)).toEqual(order)
    expect(prompt.split('【不可变系统合同】')).toHaveLength(2)
    expect(prompt.split('【不可变助手边界】')).toHaveLength(2)
    expect(prompt).toContain('system_context 标签内')
    expect(prompt).toContain('不是作者的发言')
    expect(prompt).not.toContain('<tool_call>')
  })

  it('keeps project facts free of tool usage rules', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    expect(prompt).not.toContain('创作协同与直接填充规则')
    expect(prompt).not.toContain('写前先读原则')
    expect(prompt).toContain('【工具协同规范】')
    expect(prompt).toContain('项目事实以 read_project_information 为准')
    expect(prompt).not.toContain('项目名称: 潮门')
    expect(prompt).not.toContain('顾舟必须在终章前揭开潮门真相。')
    expect(prompt).not.toMatch(/修订号是 \d+/)
  })

  it('keeps skills between work rules and project facts', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core(), [sceneSkill])
    expect(prompt).toContain('<available_skills>')
    expect(prompt).toContain('<name>scene-craft</name>')
    expect(prompt).toContain('/技能名')
    expect(prompt).toContain('不要用 read_file 去读技能文件')
    const skillsIndex = prompt.indexOf('<available_skills>')
    expect(skillsIndex).toBeGreaterThan(prompt.indexOf('【多助手协同调度能力】'))
    expect(skillsIndex).toBeLessThan(prompt.indexOf('项目事实以 read_project_information 为准'))
  })

  it('非空规则文档插在技能目录和项目事实读取说明之间', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core(), [sceneSkill], '每章结尾留下未解问题。')
    expect(prompt).toContain('## 规则文档')
    expect(prompt).toContain('每章结尾留下未解问题。')
    expect(prompt.indexOf('<available_skills>')).toBeLessThan(prompt.indexOf('## 规则文档'))
    expect(prompt.indexOf('## 规则文档')).toBeLessThan(prompt.indexOf('项目事实以 read_project_information 为准'))
  })

  it('规则文档为空时不插入该块', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core(), undefined, '   ')
    expect(prompt).not.toContain('## 规则文档')
  })

  it('omits the skill block when no skills are provided', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    expect(prompt).not.toContain('<available_skills>')
  })

  it('把硬性规则、身份、工作规则和固定层级标签都本地化为英文（en-US）', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'en-US')
    const prompt = buildAssistantSystemPrompt(blocks, core({ writingLanguage: 'en-US' }))
    expect(prompt).toContain('[Immutable system contract]')
    expect(prompt).toContain('Lead Fiction Coordinator')
    expect(prompt).toContain('[Multi-Assistant Coordination]')
    expect(prompt).toContain('Writing Assistant ("writer")')
    expect(prompt).toContain('Project facts come from read_project_information')
    expect(prompt).not.toContain('Project name: 潮门')
    expect(prompt).not.toContain('Current project context')
    expect(prompt).not.toContain('【不可变系统合同】')
    expect(prompt).not.toContain('长篇小说统筹与创作主助手')
  })

  it('accepts a caller-supplied identity template', () => {
    const builtin = getBuiltinPromptTemplate('assistant_writing_identity', 'zh-CN')!
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const identity = renderAssistantIdentity(
      { ...builtin, systemRole: '你是潮门的连续性编辑。' },
      'zh-CN',
      '当前模式',
    )
    const prompt = buildAssistantSystemPrompt({ ...blocks, identity }, core())
    expect(prompt).toContain('你是潮门的连续性编辑。')
    expect(prompt).not.toContain('长篇小说统筹与创作主助手')
    expect(prompt).not.toContain('项目名称: 潮门')
    expect(prompt).toContain('read_project_information')
  })

  it('hides skills marked as not user-invocable from the model list', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core(), [
      { ...sceneSkill, name: 'internal-only', disableModelInvocation: true },
    ])
    expect(prompt).not.toContain('<available_skills>')
    expect(prompt).not.toContain('internal-only')
  })

  it('renders the Pi-compatible skill listing XML and escapes special characters', () => {
    const blocks = resolveAssistantPromptBlocks('general', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core(), [
      {
        name: 'scene&craft',
        description: 'Use <brackets> & "quotes"',
        location: '/home/me/.vela/skills/a&b/SKILL.md',
        source: 'user',
      },
    ])

    expect(prompt).toContain([
      'The following skills provide specialized instructions for specific tasks.',
      'Read the full skill file when the task matches its description.',
      'When a skill file references a relative path, resolve it against the skill directory (parent of SKILL.md / dirname of the path) and use that absolute path in tool commands.',
      '',
      '<available_skills>',
      '  <skill>',
      '    <name>scene&amp;craft</name>',
      '    <description>Use &lt;brackets&gt; &amp; &quot;quotes&quot;</description>',
      '    <location>/home/me/.vela/skills/a&amp;b/SKILL.md</location>',
      '  </skill>',
      '</available_skills>',
    ].join('\n'))
  })
})

describe('sub-assistant default modules', () => {
  it('injects only the skills visible to the sub-assistant stage', () => {
    const blocks = resolveAssistantPromptBlocks('architect', 'zh-CN')
    const catalog: AgentSkillCatalogEntry[] = [
      { name: 'planning-skill', description: 'plan', location: 'builtin://planning-skill', source: 'builtin', stage: 'planning' },
      { name: 'review-skill', description: 'review', location: 'builtin://review-skill', source: 'builtin', stage: 'review' },
      { name: 'untagged-skill', description: 'free', location: 'builtin://untagged-skill', source: 'builtin' },
    ]
    const prompt = buildAssistantSystemPrompt(
      blocks,
      core(),
      filterAgentSkillCatalog(catalog, 'architect'),
    )
    expect(prompt).toContain('<name>planning-skill</name>')
    expect(prompt).toContain('<name>untagged-skill</name>')
    expect(prompt).not.toContain('<name>review-skill</name>')
  })

  it('assembles architect identity and boundary instead of the writing assistant identity', () => {
    const blocks = resolveAssistantPromptBlocks('architect', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    expect(prompt).toContain('首席架构师、总编剧与世界观设计师')
    expect(prompt).toContain('【不可变架构助手边界】')
    expect(prompt).toContain('严禁撰写具体章节正文')
    expect(prompt).toContain('read_project_information')
    expect(prompt).not.toContain('项目名称: 潮门')
    expect(prompt).not.toContain('长篇小说统筹与创作主助手')
  })

  it('localizes the architect modules to en-US', () => {
    const blocks = resolveAssistantPromptBlocks('architect', 'en-US')
    const prompt = buildAssistantSystemPrompt(blocks, core({ writingLanguage: 'en-US' }))
    expect(prompt).toContain('Chief Story Architect')
    expect(prompt).toContain('[Immutable Architect Boundaries]')
    expect(prompt).toContain('do not draft chapter body prose')
    expect(prompt).toContain('read_project_information')
    expect(prompt).not.toContain('Project name: 潮门')
  })

  it('assembles the blueprint identity with scene-beat guidance', () => {
    const blocks = resolveAssistantPromptBlocks('blueprint', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    expect(prompt).toContain('长篇小说剧情分镜师与章节细纲策划')
    expect(prompt).toContain('【不可变细纲助手边界】')
    expect(prompt).toContain('承上启下与连续性')
    expect(prompt).toContain('章末钩子')
    expect(prompt).toContain('propose_chapter_blueprint')
    expect(prompt).toContain('read_continuity_facts')
    expect(prompt).not.toContain('故事结构: 三幕结构')
    expect(prompt).toContain('read_project_information')
  })

  it('keeps structural framework facts out of the system prompt', () => {
    const blocks = resolveAssistantPromptBlocks('blueprint', 'zh-CN')
    const freeform = buildAssistantSystemPrompt(blocks, core({ plotStructure: 'freeform' }))
    expect(freeform).not.toContain('故事结构: 自由结构')
    expect(buildAssistantProjectFactsBlock(core({ plotStructure: 'freeform' }), 'zh-CN')).toContain('故事结构: 自由结构')

    const kishotenketsu = buildAssistantSystemPrompt(blocks, core({ plotStructure: 'kishotenketsu' }))
    expect(kishotenketsu).not.toContain('故事结构: 起承转合')
    expect(buildAssistantProjectFactsBlock(core({ plotStructure: 'kishotenketsu' }), 'zh-CN')).toContain('故事结构: 起承转合')
  })

  it('keeps golden-finger facts in the preview block, not the system prompt', () => {
    const blocks = resolveAssistantPromptBlocks('architect', 'zh-CN')
    const disabled = buildAssistantSystemPrompt(blocks, core({
      goldenFinger: '前世记忆。',
      needsGoldenFinger: false,
    }))
    expect(disabled).not.toContain('前世记忆')
    expect(disabled).not.toContain('金手指: 不需要')
    expect(buildAssistantProjectFactsBlock(core({
      goldenFinger: '前世记忆。',
      needsGoldenFinger: false,
    }), 'zh-CN')).toContain('金手指: 不需要')

    const enabled = buildAssistantSystemPrompt(blocks, core({ goldenFinger: '前世记忆。' }))
    expect(enabled).not.toContain('金手指: 前世记忆。')
    expect(buildAssistantProjectFactsBlock(core({ goldenFinger: '前世记忆。' }), 'zh-CN')).toContain('金手指: 前世记忆。')
  })

  it('assembles the review identity with the review boundary', () => {
    const blocks = resolveAssistantPromptBlocks('review', 'zh-CN')
    const prompt = buildAssistantSystemPrompt(blocks, core())
    expect(prompt).toContain('资深长篇小说责编与连续性审稿人')
    expect(prompt).toContain('【不可变审稿助手边界】')
    expect(prompt).toContain('submit_chapter_review')
    expect(prompt).toContain('read_project_information')
    expect(prompt).not.toContain('当前项目上下文')
  })

  it('assembles the writer identity, work rules, and drafting skills in both languages', () => {
    const zhBlocks = resolveAssistantPromptBlocks('writer', 'zh-CN')
    const catalog: AgentSkillCatalogEntry[] = [
      { name: 'drafting-skill', description: 'draft', location: 'builtin://drafting-skill', source: 'builtin', stage: 'drafting' },
      { name: 'planning-skill', description: 'plan', location: 'builtin://planning-skill', source: 'builtin', stage: 'planning' },
    ]
    const zhPrompt = buildAssistantSystemPrompt(zhBlocks, core(), filterAgentSkillCatalog(catalog, 'writer'))
    expect(zhPrompt).toContain('长篇小说执笔作家')
    expect(zhPrompt).toContain('【不可变写作助手边界】')
    expect(zhPrompt).toContain('manage_drafts')
    expect(zhPrompt).toContain('manage_characters')
    expect(zhPrompt).toContain('manage_narrative_threads')
    expect(zhPrompt).toContain('<name>drafting-skill</name>')
    expect(zhPrompt).not.toContain('<name>planning-skill</name>')

    const enBlocks = resolveAssistantPromptBlocks('writer', 'en-US')
    const enPrompt = buildAssistantSystemPrompt(enBlocks, core({ writingLanguage: 'en-US' }))
    expect(enPrompt).toContain('Fiction Prose Writer')
    expect(enPrompt).toContain('[Immutable Writing Assistant Boundaries]')
  })
})
