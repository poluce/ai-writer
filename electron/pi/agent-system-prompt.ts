import {
  AGENT_SKILL_DESCRIPTION_MAX_CHARS,
  type AgentSkillCatalogEntry,
} from '../../src/shared/agent-skills'
import { localizeNovelConfigFacts } from '../../src/shared/novel-config-localization'
import {
  goldenFingerForPrompt,
  isGoldenFingerEnabled,
} from '../../src/shared/novel-config-fields'
import { writingLanguageText, type WritingLanguage } from '../../src/shared/writing-language'
import type { ProjectCoreData } from '../repositories/project-core-repository'

/**
 * 技能清单条目的最小形态（与 Pi 旧 `Skill` 契约对齐）。
 * Pi 1.10 移除了实验性 harness，因此清单装配与格式化由应用自己维护。
 */
interface Skill {
  name: string
  description: string
  content: string
  filePath: string
  disableModelInvocation?: boolean
}

/** 助手系统提示的三个可编辑块；项目信息与技能目录由系统自动装配。 */
export interface AssistantPromptBlocks {
  /** 五个助手共用的软件硬规则。 */
  hardRules: string
  /** 当前助手的身份（已包含 {{mode_instruction}} 插值结果）。 */
  identity: string
  /** 当前助手的工作规范。 */
  workRules: string
}

/**
 * 五助手共用的系统提示装配器。
 *
 * 顺序在代码里固定，UI 不允许调整：
 * 软件硬规则 → 助手身份 → 工作规范 → 技能目录 → 项目规则文档 → 项目事实读取说明。
 * 空块会被跳过，但相对顺序不变。项目事实正文不进入系统提示。
 */
export function buildAssistantSystemPrompt(
  blocks: AssistantPromptBlocks,
  core: ProjectCoreData | null,
  skills?: readonly AgentSkillCatalogEntry[],
  agentsFileText?: string | null,
): string {
  const language: WritingLanguage = core?.writingLanguage ?? 'zh-CN'
  const skillCatalog = buildAssistantSkillCatalogBlock(skills, language)
  const agentsFile = buildProjectAgentsFileBlock(agentsFileText, language)
  const factsInstruction = buildProjectFactsReadInstruction(language)
  return [blocks.hardRules, blocks.identity, blocks.workRules, skillCatalog, agentsFile, factsInstruction]
    .map(part => part?.trim() ?? '')
    .filter((part): part is string => part.length > 0)
    .join('\n\n')
}

/** 项目根规则文档的非空正文进入系统提示；空文件不占块。 */
export function buildProjectAgentsFileBlock(
  agentsFileText: string | null | undefined,
  language: WritingLanguage,
): string | null {
  const body = agentsFileText?.trim() ?? ''
  if (!body) return null
  const heading = writingLanguageText(language, '规则文档', 'Rules document')
  return `## ${heading}\n${body}`
}

/** 稳定说明：项目事实以工具读取为准。不含修订号，避免冲掉前缀缓存。 */
export function buildProjectFactsReadInstruction(language: WritingLanguage): string {
  return writingLanguageText(
    language,
    '项目事实以 read_project_information 为准。需要项目名称、类型、读者、章节规模、结构、视角、核心大纲、金手指、世界观、主角人设或写作风格时，先调用该工具读取。',
    'Project facts come from read_project_information. Call that tool before using the project name, genre, readers, chapter scale, structure, point of view, core outline, golden finger, world setting, protagonist profile, or writing style.',
  )
}

/**
 * The skill listing (name / description / location) plus the two facts the
 * listing cannot know: in this app skills are not read by the assistant, they
 * take effect through `/技能名` and workflow stage bindings only.
 */
export function buildAssistantSkillCatalogBlock(
  skills: readonly AgentSkillCatalogEntry[] | undefined,
  language: WritingLanguage,
): string | null {
  if (!skills || skills.length === 0) return null
  const block = formatSkillsForSystemPrompt(skills.map(toPiSkill))
  if (!block) return null
  return `${block}\n\n${skillInvocationNote(language)}`
}

/**
 * 格式化模型可见的技能清单（name / description / location）。
 * 保持与 Pi 0.99 harness 的 `<available_skills>` 文本格式一致；
 * `disableModelInvocation` 的技能不进入清单。
 */
function formatSkillsForSystemPrompt(skills: readonly Skill[]): string {
  const visibleSkills = skills.filter(skill => !skill.disableModelInvocation)
  if (visibleSkills.length === 0) return ''
  const lines = [
    'The following skills provide specialized instructions for specific tasks.',
    'Read the full skill file when the task matches its description.',
    'When a skill file references a relative path, resolve it against the skill directory (parent of SKILL.md / dirname of the path) and use that absolute path in tool commands.',
    '',
    '<available_skills>',
  ]
  for (const skill of visibleSkills) {
    lines.push('  <skill>')
    lines.push(`    <name>${escapeXml(skill.name)}</name>`)
    lines.push(`    <description>${escapeXml(skill.description)}</description>`)
    lines.push(`    <location>${escapeXml(skill.filePath)}</location>`)
    lines.push('  </skill>')
  }
  lines.push('</available_skills>')
  return lines.join('\n')
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toPiSkill(entry: AgentSkillCatalogEntry): Skill {
  return {
    name: entry.name,
    description: entry.description.slice(0, AGENT_SKILL_DESCRIPTION_MAX_CHARS),
    // Pi only reads `content` for explicit invocation; this listing never
    // carries skill bodies into the system prompt.
    content: '',
    filePath: entry.location,
    disableModelInvocation: entry.disableModelInvocation,
  }
}

function skillInvocationNote(language: WritingLanguage): string {
  return writingLanguageText(
    language,
    [
      '技能自动加载与按需执行规则：',
      '- 目录里只有技能名与描述。当任务或用户意图与某个技能的描述相符时，先用 manage_skills（action: "load"）读出正文，再按正文自动执行，为用户提供自动化的专家体验。',
      '- 当用户需要管理技能（查看列表、创建自定义技能、修改技能内容、删除技能、检查或安装远程技能）时，使用统一的 manage_skills 工具。',
      '- 用户在输入框输入 `/技能名` 时，正文已经注入到那一轮消息，不需要再读；技能纯粹作为工具按需调用，全书底层文风由项目设定的写作风格（writingStyle）统一规范。',
      '- 不要用 read_file 去读技能文件：用户级技能在项目目录之外，会被拒绝。',
      '- 必须主动自动加载执行，避免让用户重复手动输入；仅在向用户汇报或推荐时才提 `/技能名`。',
    ].join('\n'),
    [
      'Read skill instructions on demand instead of guessing from a description:',
      '- The listing carries only names and descriptions. When a task matches a skill description, load its body with manage_skills (action: "load") first and then follow it automatically.',
      '- When managing skills (listing, creating, updating, deleting, inspecting, or installing), use the manage_skills tool.',
      '- When the user types `/skill-name`, that skill body is already injected into that turn and does not need loading; skills are on-demand callable tools, while the baseline writing style is governed by the novel\'s writingStyle setting.',
      '- Do not read skill files with read_file: user-level skills live outside the project directory and such reads are rejected.',
      '- Prioritize automatic tool loading over manual requests; only when relevant you may suggest the user enable it with `/skill-name`.',
    ].join('\n'),
  )
}

export function buildAssistantProjectFactsBlock(core: ProjectCoreData | null, language: WritingLanguage): string | null {
  if (!core) return null
  const modelFacts = localizeNovelConfigFacts({
    genre: core.genre,
    targetAudience: core.targetAudience,
    plotStructure: core.plotStructure,
    narrativePOV: core.narrativePov,
  }, language)
  const label = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const parts: string[] = [
    `## ${label('当前项目上下文', 'Current project context')}`,
    `${label('项目名称', 'Project name')}: ${core.projectName}`,
  ]
  if (modelFacts.genre) {
    parts.push(`${label('类型', 'Genre')}: ${modelFacts.genre}${core.subGenre ? ` · ${core.subGenre}` : ''}`)
  }
  if (modelFacts.targetAudience) {
    parts.push(`${label('目标读者', 'Target readers')}: ${modelFacts.targetAudience}`)
  }
  if (core.totalChapters) {
    parts.push(`${label('计划章节数', 'Planned chapters')}: ${core.totalChapters}`)
  }
  if (core.wordsPerChapter) {
    parts.push(`${label('每章最少字数', 'Minimum words per chapter')}: ${core.wordsPerChapter}`)
  }
  if (modelFacts.plotStructure) {
    parts.push(`${label('故事结构', 'Story structure')}: ${modelFacts.plotStructure}`)
  }
  if (modelFacts.narrativePOV) {
    parts.push(`${label('叙事视角', 'Point of view')}: ${modelFacts.narrativePOV}`)
  }
  if (core.coreOutline) {
    parts.push(`${label('核心大纲', 'Core outline')}: ${core.coreOutline}`)
  }
  const goldenFinger = goldenFingerForPrompt(core)
  if (goldenFinger) {
    parts.push(`${label('金手指', 'Golden finger')}: ${goldenFinger}`)
  } else if (!isGoldenFingerEnabled(core)) {
    parts.push(`${label('金手指', 'Golden finger')}: ${label('不需要', 'Not needed')}`)
  }
  if (core.worldSetting) {
    parts.push(`${label('世界观设定', 'World setting')}: ${core.worldSetting}`)
  }
  if (core.protagonistProfile) {
    parts.push(`${label('主角人设', 'Protagonist profile')}: ${core.protagonistProfile}`)
  }
  if (core.writingStyle) {
    parts.push(`${label('写作风格', 'Writing style')}: ${core.writingStyle}`)
  }
  return parts.join('\n')
}
