import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft, Globe, Cpu, Database, Type, Settings2, MessageSquare,
  Info, Palette, BookOpen, Sliders, Server, Bot,
} from 'lucide-react'
import PromptSettings from './PromptSettings'
import AssistantSettings from './AssistantSettings'
import SkillSettings from './SkillSettings'
import AppearanceSettings from './AppearanceSettings'
import PresetsSettings from './PresetsSettings'
import MCPSettings from './MCPSettings'
import { LLMSection } from './GenerationModelSettings'
import { ProxySection } from './ProxySettings'
import { EditorSection } from './EditorSettings'
import { AboutSection } from './AboutSettings'
import { cn } from '../../lib/utils'
import { useLayoutStore, type SettingsSection } from '../../stores/layout-store'
import { useI18n } from '../i18n/use-i18n'

interface SectionItem {
  id: SettingsSection
  label: string
  labelEn: string
  icon: ReactNode
  description: string
  descriptionEn: string
}

interface SettingsNavGroup {
  label: string
  labelEn: string
  sections: SettingsSection[]
}

// eslint-disable-next-line react-refresh/only-export-components
export const SETTINGS_SECTIONS: SectionItem[] = [
  { id: 'appearance', label: '外观', labelEn: 'Appearance', icon: <Palette size={16} />, description: '主题与界面皮肤彼此独立，可随时切换', descriptionEn: 'Themes and interface skins can be changed independently' },
  { id: 'llm', label: 'AI 生成模型', labelEn: 'Generation models', icon: <Cpu size={16} />, description: '配置用于文章生成、改写、摘要的语言模型', descriptionEn: 'Models used for writing, rewriting, and summarization' },
  { id: 'embedding', label: '向量模型', labelEn: 'Embedding model', icon: <Database size={16} />, description: '配置用于知识库检索的 Embedding 模型', descriptionEn: 'Embedding model used for knowledge retrieval' },
  { id: 'presets', label: '预设', labelEn: 'Presets', icon: <Sliders size={16} />, description: '配置小说创作各阶段（起草、规划、审稿）的思考预设与策略', descriptionEn: 'Configure reasoning presets across writing stages' },
  { id: 'proxy', label: '网络代理', labelEn: 'Network proxy', icon: <Globe size={16} />, description: '配置 HTTP / SOCKS5 代理，用于访问受限 API', descriptionEn: 'HTTP / SOCKS5 proxy for restricted APIs' },
  { id: 'editor', label: '编辑器', labelEn: 'Editor', icon: <Type size={16} />, description: '字体大小、自动保存等编辑器偏好设置', descriptionEn: 'Fonts and other editor preferences' },
  { id: 'prompts', label: '提示词模板', labelEn: 'Prompt templates', icon: <MessageSquare size={16} />, description: '自定义 AI 创作各环节使用的提示词模板', descriptionEn: 'Customize guidance for each AI writing stage' },
  { id: 'assistant', label: '助手设定', labelEn: 'Assistant settings', icon: <Bot size={16} />, description: '五个助手共用的硬规则，以及各自的身份与工作规范', descriptionEn: 'Shared hard rules plus each assistant identity and work rules' },
  { id: 'skills', label: '写作 Skills', labelEn: 'Writing skills', icon: <BookOpen size={16} />, description: '检查并安装提示词型写作 Skill', descriptionEn: 'Inspect and install prompt-only writing skills' },
  { id: 'mcp', label: 'MCP 服务器', labelEn: 'MCP servers', icon: <Server size={16} />, description: '添加、修改或删除项目助手可用的 MCP 服务器', descriptionEn: 'Add, edit, or delete MCP servers for the project assistant' },
  { id: 'about', label: '关于', labelEn: 'About', icon: <Info size={16} />, description: '版本、更新与本地部署说明', descriptionEn: 'Version, updates, and local deployment' },
]

/** 设置页二级导航分组：按使用场景把 11 个分类收成 4 组。 */
// eslint-disable-next-line react-refresh/only-export-components
export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  { label: '使用偏好', labelEn: 'Preferences', sections: ['appearance', 'editor'] },
  { label: '模型与生成', labelEn: 'Models', sections: ['llm', 'embedding', 'presets'] },
  { label: '助手与工具', labelEn: 'Assistant & tools', sections: ['prompts', 'assistant', 'skills', 'mcp'] },
  { label: '网络与关于', labelEn: 'Network & about', sections: ['proxy', 'about'] },
]

interface SettingsPageProps {
  onBack: () => void
}

/**
 * 全屏设置页：作为主区域的独立视图，而不是覆盖工作区的弹窗。
 * 左栏主导航保留，页面内部提供分组二级导航、独立滚动的内容区与返回入口。
 */
export default function SettingsPage({ onBack }: SettingsPageProps) {
  const { text } = useI18n()
  const requestedSection = useLayoutStore(s => s.settingsSection)
  const [section, setSection] = useState<SettingsSection>(requestedSection)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const sectionsById = new Map(SETTINGS_SECTIONS.map(item => [item.id, item]))

  useEffect(() => {
    // 在提交后同步外部请求，避免 effect 阶段同步 setState 的级联渲染。
    const syncTimer = window.setTimeout(() => setSection(requestedSection), 0)
    return () => window.clearTimeout(syncTimer)
  }, [requestedSection])

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusFrame = window.requestAnimationFrame(() => titleRef.current?.focus())
    return () => {
      window.cancelAnimationFrame(focusFrame)
      previousFocusRef.current?.focus()
    }
  }, [])

  const currentSectionItem = sectionsById.get(section) ?? SETTINGS_SECTIONS[0]
  const sectionTitle = text(currentSectionItem.label, currentSectionItem.labelEn)
  const sectionDescription = text(currentSectionItem.description, currentSectionItem.descriptionEn)

  return (
    <section
      className="settings-page"
      data-settings-page=""
      aria-label={text('设置', 'Settings')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onBack()
      }}
    >
      <aside className="settings-page-nav">
        <div className="settings-page-nav-title">
          <Settings2 size={16} aria-hidden="true" style={{ color: 'var(--color-accent)' }} />
          <span>{text('设置', 'Settings')}</span>
        </div>
        <nav aria-label={text('设置分类', 'Settings sections')}>
          {SETTINGS_NAV_GROUPS.map((group) => (
            <div key={group.label} className="settings-nav-group">
              <p className="settings-nav-group-label">{text(group.label, group.labelEn)}</p>
              {group.sections.map((id) => {
                const item = sectionsById.get(id)
                if (!item) return null
                const active = section === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-settings-section={item.id}
                    data-ui-target={`settings.${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setSection(item.id)}
                    className={cn('settings-nav-item', active && 'settings-nav-item--active')}
                  >
                    {item.icon}
                    {text(item.label, item.labelEn)}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="settings-page-main">
        <header className="settings-page-header">
          <div className="settings-page-header-inner">
            <div className="settings-page-heading">
              <h1 ref={titleRef} tabIndex={-1} className="settings-page-title">{sectionTitle}</h1>
              <p className="settings-page-description">{sectionDescription}</p>
            </div>
            <button type="button" className="settings-back-button" data-ui-target="settings.back" onClick={onBack}>
              <ArrowLeft size={14} aria-hidden="true" />
              {text('返回工作台', 'Back to workspace')}
            </button>
          </div>
        </header>

        <div className="settings-page-scroll">
          <div className="settings-page-column">
            {section === 'appearance' && <AppearanceSettings />}
            {section === 'llm' && <LLMSection purposes={['generation', 'refinement', 'summary']} purposeLabel={text('生成模型', 'generation models')} />}
            {section === 'embedding' && <LLMSection purposes={['embedding']} purposeLabel={text('向量模型', 'embedding models')} />}
            {section === 'presets' && <PresetsSettings />}
            {section === 'proxy' && <ProxySection />}
            {section === 'editor' && <EditorSection />}
            {section === 'prompts' && <PromptSettings />}
            {section === 'assistant' && <AssistantSettings />}
            {section === 'skills' && <SkillSettings />}
            {section === 'mcp' && <MCPSettings />}
            {section === 'about' && <AboutSection />}
          </div>
        </div>
      </main>
    </section>
  )
}
