import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import LeftToolWindowBar from '../../../../../src/components/layout/LeftToolWindowBar'
import { useLayoutStore } from '../../../../../src/stores/layout-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
function countActiveRailButtons(html: string) {
  return [...html.matchAll(/<button\b[^>]*\bclass="([^"]*)"[^>]*>/g)]
    .filter(([, className]) => {
      const classTokens = className.split(/\s+/)
      return classTokens.includes('left-nav-button') && classTokens.includes('is-active')
    })
    .length
}

describe('LeftToolWindowBar', () => {
  it('keeps bottom panel tabs out of the content rail', () => {
    const html = renderToString(<LeftToolWindowBar />)
    // 任务/日志/模型 属于底部页签条（BottomPanelTabs），不应再占用左侧内容导航
    for (const label of ['任务', '日志', '模型']) {
      expect(html).not.toContain(`<span class="left-nav-label">${label}</span>`)
    }
  })

  it('does not render legacy sidebar labels as primary nav labels', () => {
    const html = renderToString(<LeftToolWindowBar />)

    expect(html).not.toContain('项目结构</span>')
    expect(html).not.toContain('小说</span>')
    expect(html).not.toContain('角色管理</span>')
  })

  it('keeps exactly one primary rail item visually active', () => {
    useLayoutStore.setState({
      sidebarOpen: true,
      sidebarView: 'project',
      aiPanelOpen: true,
      rightView: 'agent',
      bottomPanelOpen: true,
      bottomTab: 'models'})
    const html = renderToString(<LeftToolWindowBar />)

    expect(countActiveRailButtons(html)).toBe(1)
  })

  it('keeps document editors out of the left rail so the project tree is the single document outline', () => {
    const rail = readFileSync(resolve(process.cwd(), 'src/components/layout/LeftToolWindowBar.tsx'), 'utf8')

    expect(rail).not.toContain('openBuiltinEditor')
    for (const label of ['架构', '情节', '蓝图', '剧情']) {
      expect(rail).not.toContain(`left-nav-label">${label}`)
    }

    const tree = readFileSync(resolve(process.cwd(), 'src/components/panels/sidebar/ProjectTree.tsx'), 'utf8')
    for (const label of ['故事大纲', '章节细纲', '剧情与线索']) {
      expect(tree).toContain(`text('${label}'`)
    }
    expect(tree).toContain("text('故事规划', 'Story planning')")
  })

  it('opens the story planning workspace from the project tree instead of a rail shortcut', () => {
    const tree = readFileSync(resolve(process.cwd(), 'src/components/panels/sidebar/ProjectTree.tsx'), 'utf8')
    expect(tree).toContain("openBuiltinEditor('synopsis-editor'")
    expect(tree).toContain("openBuiltinEditor('chapter-card-editor'")
    expect(tree).toContain("openBuiltinEditor('narrative-thread-editor'")

    const empty = readFileSync(resolve(process.cwd(), 'src/components/panels/OpenProjectFirstPage.tsx'), 'utf8')
    expect(empty).toContain("text('开始一部长篇', 'Start a long-form project')")
    const sidebar = readFileSync(resolve(process.cwd(), 'src/components/panels/Sidebar.tsx'), 'utf8')
    expect(sidebar).toContain('workspaceNeedsProject')
    expect(sidebar).toContain("activeRailItem !== 'project'")
  })

  it('keeps only the project and settings entries on the launcher', () => {
    useProjectStore.setState({ currentProject: null })

    const html = renderToString(<LeftToolWindowBar />)
    expect(html).toContain('<span class="left-nav-label">项目</span>')
    expect(html).toContain('<span class="left-nav-label">设置</span>')
    for (const label of ['架构', '情节', '蓝图', '剧情', '人物', '知识库']) {
      expect(html).not.toContain(`<span class="left-nav-label">${label}</span>`)
    }
  })
})
