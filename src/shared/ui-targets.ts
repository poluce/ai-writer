/**
 * 稳定界面目标目录。主进程工具与渲染层共用同一份 ID，不依赖双语 aria-label。
 */

export const UI_TARGET_IDS = [
  'rail.project',
  'rail.cast',
  'rail.knowledge',
  'rail.settings',
  'sidebar.collapse',
  'bottom.tasks',
  'bottom.logs',
  'bottom.models',
  'assistant.agent',
  'assistant.architect',
  'assistant.blueprint',
  'assistant.writer',
  'assistant.review',
  'title.menu',
  'dialog.new-project',
  'dialog.export',
  'app.quit',
  'project.story-settings',
  'project.architecture',
  'project.world-map',
  'project.synopsis',
  'project.chapter-briefs',
  'project.plot-threads',
  'project.drafts',
  'project.manuscripts',
  'project.files',
  'project.more-actions',
  'project.clear-generated',
  'project.delete',
  'settings.appearance',
  'settings.llm',
  'settings.embedding',
  'settings.presets',
  'settings.proxy',
  'settings.editor',
  'settings.prompts',
  'settings.assistant',
  'settings.skills',
  'settings.mcp',
  'settings.about',
  'settings.back',
  'novel-config.coreOutline',
  'novel-config.worldSetting',
  'novel-config.goldenFinger',
  'novel-config.protagonistProfile',
  'novel-config.globalGuidance',
  'novel-config.writingStyle',
] as const

export type UiTargetId = (typeof UI_TARGET_IDS)[number]

export interface UiTargetDefinition {
  id: UiTargetId
  zh: string
  en: string
  /** 打开或点击后，界面上应能看到的目标；缺省即自身。 */
  revealId?: UiTargetId
  destructive?: boolean
  requiresProject?: boolean
}

export const UI_TARGET_CATALOG: readonly UiTargetDefinition[] = [
  { id: 'rail.project', zh: '左侧项目', en: 'Left rail: Project', requiresProject: false },
  { id: 'rail.cast', zh: '左侧人物', en: 'Left rail: Cast', requiresProject: true },
  { id: 'rail.knowledge', zh: '左侧知识库', en: 'Left rail: Knowledge', requiresProject: true },
  { id: 'rail.settings', zh: '左侧设置', en: 'Left rail: Settings' },
  { id: 'sidebar.collapse', zh: '收起侧边栏', en: 'Collapse sidebar', requiresProject: true },
  { id: 'bottom.tasks', zh: '底部任务', en: 'Bottom panel: Tasks' },
  { id: 'bottom.logs', zh: '底部日志', en: 'Bottom panel: Logs' },
  { id: 'bottom.models', zh: '底部模型调用', en: 'Bottom panel: Model calls' },
  { id: 'assistant.agent', zh: '主助手面板', en: 'Assistant panel: Lead', requiresProject: true },
  { id: 'assistant.architect', zh: '架构助手面板', en: 'Assistant panel: Architect', requiresProject: true },
  { id: 'assistant.blueprint', zh: '细纲助手面板', en: 'Assistant panel: Brief', requiresProject: true },
  { id: 'assistant.writer', zh: '写作助手面板', en: 'Assistant panel: Writer', requiresProject: true },
  { id: 'assistant.review', zh: '审稿助手面板', en: 'Assistant panel: Review', requiresProject: true },
  { id: 'title.menu', zh: '主菜单', en: 'Main menu' },
  { id: 'dialog.new-project', zh: '新建项目', en: 'New project dialog' },
  { id: 'dialog.export', zh: '导出', en: 'Export dialog', requiresProject: true },
  { id: 'app.quit', zh: '退出应用', en: 'Quit app', destructive: true },
  { id: 'project.story-settings', zh: '作品设定', en: 'Story settings', requiresProject: true },
  { id: 'project.architecture', zh: '故事架构', en: 'Story architecture', requiresProject: true },
  { id: 'project.world-map', zh: '世界地图', en: 'World map', requiresProject: true },
  { id: 'project.synopsis', zh: '故事大纲', en: 'Story outline', requiresProject: true },
  { id: 'project.chapter-briefs', zh: '章节细纲', en: 'Chapter briefs', requiresProject: true },
  { id: 'project.plot-threads', zh: '剧情线索', en: 'Plot threads', requiresProject: true },
  { id: 'project.drafts', zh: '草稿箱', en: 'Drafts', requiresProject: true },
  { id: 'project.manuscripts', zh: '正文章节', en: 'Manuscripts', requiresProject: true },
  { id: 'project.files', zh: '项目文件', en: 'Project files', requiresProject: true },
  { id: 'project.more-actions', zh: '更多项目操作', en: 'More project actions', requiresProject: true },
  { id: 'project.clear-generated', zh: '清除项目生成内容', en: 'Clear generated project data', destructive: true, requiresProject: true },
  { id: 'project.delete', zh: '删除项目', en: 'Delete project', destructive: true, requiresProject: true },
  { id: 'settings.appearance', zh: '设置：外观', en: 'Settings: Appearance' },
  { id: 'settings.llm', zh: '设置：生成模型', en: 'Settings: Generation models' },
  { id: 'settings.embedding', zh: '设置：向量模型', en: 'Settings: Embedding model' },
  { id: 'settings.presets', zh: '设置：预设', en: 'Settings: Presets' },
  { id: 'settings.proxy', zh: '设置：网络代理', en: 'Settings: Network proxy' },
  { id: 'settings.editor', zh: '设置：编辑器', en: 'Settings: Editor' },
  { id: 'settings.prompts', zh: '设置：提示词模板', en: 'Settings: Prompt templates' },
  { id: 'settings.assistant', zh: '设置：助手设定', en: 'Settings: Assistant' },
  { id: 'settings.skills', zh: '设置：写作技能', en: 'Settings: Writing skills' },
  { id: 'settings.mcp', zh: '设置：外部工具协议', en: 'Settings: MCP servers' },
  { id: 'settings.about', zh: '设置：关于', en: 'Settings: About' },
  { id: 'settings.back', zh: '返回工作台', en: 'Back to workspace' },
  { id: 'novel-config.coreOutline', zh: '作品设定：核心大纲', en: 'Story settings: Core outline', requiresProject: true },
  { id: 'novel-config.worldSetting', zh: '作品设定：世界观', en: 'Story settings: World', requiresProject: true },
  { id: 'novel-config.goldenFinger', zh: '作品设定：金手指', en: 'Story settings: Core hook', requiresProject: true },
  { id: 'novel-config.protagonistProfile', zh: '作品设定：主角人设', en: 'Story settings: Protagonist', requiresProject: true },
  { id: 'novel-config.globalGuidance', zh: '作品设定：写作要求', en: 'Story settings: Writing rules', requiresProject: true },
  { id: 'novel-config.writingStyle', zh: '作品设定：文风配置', en: 'Story settings: Writing style', requiresProject: true },
]

const CATALOG_BY_ID = new Map(UI_TARGET_CATALOG.map(item => [item.id, item]))

export function isUiTargetId(value: string): value is UiTargetId {
  return CATALOG_BY_ID.has(value as UiTargetId)
}

export function getUiTarget(id: string): UiTargetDefinition | undefined {
  return CATALOG_BY_ID.get(id as UiTargetId)
}

export function isDestructiveUiTarget(id: string): boolean {
  return Boolean(getUiTarget(id)?.destructive)
}

export function listUiTargetIds(): UiTargetId[] {
  return [...UI_TARGET_IDS]
}

export function formatUnknownUiTarget(id: string, language: 'zh-CN' | 'en-US'): string {
  const available = UI_TARGET_IDS.join(language === 'en-US' ? ', ' : '、')
  return language === 'en-US'
    ? `Unknown interface target "${id}". Available targets: ${available}.`
    : `未知界面目标「${id}」。当前可用目标：${available}。`
}

export function uiTargetSelector(id: string): string {
  return `[data-ui-target="${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
}

export function draftParagraphSelector(paragraphIndex: number): string {
  return `[data-draft-paragraph="${paragraphIndex}"]`
}

export const DRAFT_EDITOR_TARGET_ATTR = 'data-draft-editor'
