/**
 * 界面显示功能：响应式切换、文本截断、宽内容溢出、以及空/加载/失败/跳过状态的可见结果。
 *
 * 所有用例都在真实 Chromium 中挂载产品组件，断言角色与可访问名称、可见文本、
 * 几何盒/滚动尺寸和 computed style；不点击业务操作，也不读取源码字符串。
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Inbox } from 'lucide-react'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import { AssistantSwitcher } from '../../../src/components/panels/agent/AssistantSwitcher'
import StatusBar from '../../../src/components/layout/StatusBar'
import MarkdownContent from '../../../src/components/ui/MarkdownContent'
import { EmptyState } from '../../../src/components/ui/EmptyState'
import { WorkflowStepItem } from '../../../src/components/panels/bottom/WorkflowStepStream'
import { useLayoutStore } from '../../../src/stores/layout-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { useWorkflowStore } from '../../../src/stores/workflow-store'
import type { ProjectData } from '../../../src/shared/ipc-channels'
import type { WorkflowStep } from '../../../src/services/workflows/workflow-contracts'
import { contrastRatio, effectiveBackground } from './display-probe'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocale = useLocaleStore.getState()
const originalLayout = useLayoutStore.getState()
const originalProject = useProjectStore.getState()
const originalWorkflow = useWorkflowStore.getState()
const originalViewport = { width: window.innerWidth, height: window.innerHeight }
const HAN_PATTERN = /[\u3400-\u9fff]/u

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useLayoutStore.setState({ rightView: 'agent' })
  useProjectStore.setState({ currentProject: null })
  useWorkflowStore.setState({ activeRuns: [], history: [], currentRun: null })
  await page.viewport(1024, 768)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useLocaleStore.setState(originalLocale, true)
  useLayoutStore.setState(originalLayout, true)
  useProjectStore.setState(originalProject, true)
  useWorkflowStore.setState(originalWorkflow, true)
})

afterAll(async () => {
  if (originalViewport.width > 0 && originalViewport.height > 0) {
    await page.viewport(originalViewport.width, originalViewport.height)
  }
})

async function render(node: ReactNode): Promise<void> {
  await act(async () => root.render(node))
}

function setContainerWidth(width: number): void {
  container.style.width = `${width}px`
}

function makeStep(
  overrides: Partial<WorkflowStep> & Pick<WorkflowStep, 'id' | 'name' | 'status'>,
): WorkflowStep {
  return { description: '', logs: [], ...overrides }
}

describe('assistant view switcher display', () => {
  it('keeps all five tabs reachable when the rail narrows below the compact breakpoint', async () => {
    const labels = ['助手', '架构', '细纲', '写作', '审稿']
    setContainerWidth(620)
    await render(<AssistantSwitcher />)
    const rail = container.firstElementChild as HTMLElement

    await vi.waitFor(() => {
      const tabs = Array.from(rail.querySelectorAll<HTMLElement>('[role="tab"]'))
      expect(tabs).toHaveLength(5)
      expect(tabs.map(tab => tab.textContent?.trim())).toEqual(labels)
      expect(tabs.map(tab => tab.getAttribute('aria-label'))).toEqual(labels)
    })

    await act(async () => {
      container.style.width = '240px'
    })
    await vi.waitFor(() => {
      const tabs = Array.from(rail.querySelectorAll<HTMLElement>('[role="tab"]'))
      for (const tab of tabs) expect(tab.textContent?.trim()).toBe('')
    })

    const compactTabs = Array.from(rail.querySelectorAll<HTMLElement>('[role="tab"]'))
    const railRect = rail.getBoundingClientRect()
    expect(Math.round(railRect.width)).toBe(240)
    for (const [index, label] of labels.entries()) {
      const tab = compactTabs[index]
      const tabRect = tab.getBoundingClientRect()
      expect(tab.getAttribute('aria-label')).toBe(label)
      expect(tab.getAttribute('title')).toBeNull()
      const icon = tab.querySelector('svg')
      expect(icon, `${label} 在紧凑模式下仍应显示图标`).not.toBeNull()
      const iconRect = icon!.getBoundingClientRect()
      expect(iconRect.width).toBeGreaterThan(12)
      expect(iconRect.height).toBeGreaterThan(12)
      expect(tabRect.width).toBeGreaterThan(20)
      expect(tabRect.left).toBeGreaterThanOrEqual(railRect.left - 0.5)
      expect(tabRect.right).toBeLessThanOrEqual(railRect.right + 0.5)
    }
    expect(new Set(compactTabs.map(tab => Math.round(tab.getBoundingClientRect().top))).size).toBe(1)
    expect(rail.scrollWidth).toBeLessThanOrEqual(rail.clientWidth + 1)

    await act(async () => {
      container.style.width = '620px'
    })
    await vi.waitFor(() => {
      expect(compactTabs.map(tab => tab.textContent?.trim())).toEqual(labels)
    })
  })

  it('shows English labels and accessible tab names after switching the interface language', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    const expected = ['Assistant', 'Architect', 'Brief', 'Write', 'Review']
    setContainerWidth(620)
    await render(<AssistantSwitcher />)

    await vi.waitFor(() => {
      const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'))
      expect(tabs.map(tab => tab.textContent?.trim())).toEqual(expected)
      expect(tabs.map(tab => tab.getAttribute('aria-label'))).toEqual(expected)
    })
    expect(container.textContent).not.toMatch(HAN_PATTERN)
    for (const name of expected) {
      await expect.element(page.getByRole('tab', { name, exact: true })).toBeVisible()
    }
  })
})

describe('status bar project display', () => {
  it('truncates a long project name with an ellipsis while keeping the full name and path available', async () => {
    const project: ProjectData = {
      id: 'display-statusbar-project',
      name: '一部名字特别特别长、需要在状态栏中被稳定截断的测试小说作品集',
      path: 'D:\\novels\\a-very-long-project-folder-name\\workspace',
      novelConfig: {
        genre: '', subGenre: '', targetAudience: '', totalChapters: 12, wordsPerChapter: 2500,
        plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: '',
        worldSetting: '', goldenFinger: '', protagonistProfile: '', globalGuidance: '',
      },
      characterStates: '',
      createdAt: '',
      updatedAt: '',
    }
    useProjectStore.setState({ currentProject: project })
    setContainerWidth(480)
    await render(<StatusBar />)
    const bar = container.firstElementChild as HTMLElement
    const nameLocator = page.getByText(project.name, { exact: true })
    await expect.element(nameLocator).toBeVisible()
    const nameElement = nameLocator.element()

    const nameStyle = getComputedStyle(nameElement)
    expect(nameStyle.whiteSpace).toBe('nowrap')
    expect(nameStyle.overflow).toBe('hidden')
    expect(nameStyle.textOverflow).toBe('ellipsis')
    const nameRect = nameElement.getBoundingClientRect()
    expect(nameRect.width).toBeLessThanOrEqual(181)
    expect(nameRect.width).toBeGreaterThan(40)
    expect(nameElement.scrollWidth).toBeGreaterThan(nameElement.clientWidth)
    expect(nameElement.textContent).toBe(project.name)

    const segment = page.getByLabelText(project.path)
    await expect.element(segment).toBeVisible()
    expect(segment.element().contains(nameElement)).toBe(true)

    const barRect = bar.getBoundingClientRect()
    expect(Math.round(barRect.width)).toBe(480)
    expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth + 1)
    expect(nameRect.right).toBeLessThanOrEqual(barRect.right + 0.5)
    const heightToken = getComputedStyle(document.documentElement).getPropertyValue('--height-statusbar').trim()
    expect(getComputedStyle(bar).height).toBe(heightToken)
  })
})

describe('markdown content display', () => {
  it('wraps long code lines and scrolls wide tables inside a narrow assistant column', async () => {
    setContainerWidth(320)
    const longCode = `const aVeryLongIdentifierThatMustNotStretchTheWholeAssistantPanel = "${'x'.repeat(160)}"`
    const content = [
      '## 输出结果',
      '',
      '| 字段 | 说明 | 一个非常非常长的列名用来撑开表格 |',
      '| --- | --- | --- |',
      `| 章节 | 第一章 | ${'很长的表格单元格内容'.repeat(6)} |`,
      '',
      '```ts',
      longCode,
      '```',
    ].join('\n')
    await render(
      <div style={{ padding: 8, background: 'var(--color-raised)' }}>
        <MarkdownContent content={content} />
      </div>,
    )
    await expect.element(page.getByText('输出结果', { exact: true })).toBeVisible()

    const table = container.querySelector('table')
    expect(table).not.toBeNull()
    const tableScroller = table!.parentElement as HTMLElement
    const column = tableScroller.parentElement as HTMLElement
    expect(getComputedStyle(tableScroller).overflowX).toBe('auto')
    const columnRect = column.getBoundingClientRect()
    const scrollerRect = tableScroller.getBoundingClientRect()
    expect(scrollerRect.left).toBeGreaterThanOrEqual(columnRect.left - 0.5)
    expect(scrollerRect.right).toBeLessThanOrEqual(columnRect.right + 0.5)
    expect(tableScroller.scrollWidth).toBeGreaterThan(tableScroller.clientWidth)
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth + 1)

    const codeBlock = container.querySelector('pre')
    expect(codeBlock).not.toBeNull()
    const codeRect = codeBlock!.getBoundingClientRect()
    expect(codeBlock!.textContent).toContain(longCode)
    expect(codeRect.left).toBeGreaterThanOrEqual(columnRect.left - 0.5)
    expect(codeRect.right).toBeLessThanOrEqual(columnRect.right + 0.5)
    expect(codeBlock!.scrollWidth).toBeLessThanOrEqual(codeBlock!.clientWidth + 1)
    expect(codeBlock!.scrollHeight).toBeGreaterThan(40)
    expect(getComputedStyle(codeBlock!).whiteSpace).toBe('pre-wrap')
  })

  it('shows a visible streaming caret only while the response is streaming', async () => {
    setContainerWidth(320)
    const cursorSpans = () => Array.from(container.querySelectorAll('span')).filter((span) => {
      const rect = span.getBoundingClientRect()
      const style = getComputedStyle(span)
      return rect.width >= 2 && rect.width <= 5
        && rect.height >= 8 && rect.height <= 16
        && style.backgroundColor !== 'rgba(0, 0, 0, 0)'
    })
    await render(<MarkdownContent content="正在生成正文" streaming />)
    await expect.element(page.getByText('正在生成正文', { exact: true })).toBeVisible()
    const cursors = cursorSpans()
    expect(cursors).toHaveLength(1)
    expect(getComputedStyle(cursors[0]).animationName).not.toBe('none')

    await render(<MarkdownContent content="正在生成正文" streaming={false} />)
    await vi.waitFor(() => expect(cursorSpans()).toHaveLength(0))
  })
})

describe('workflow step state display', () => {
  it('shows an animated spinner, progress and waiting copy for the running step', async () => {
    const running = makeStep({ id: 'draft', name: '生成章节草稿', status: 'running', progress: 42 })
    setContainerWidth(360)
    await render(
      <div style={{ padding: 12, background: 'var(--color-raised)' }}>
        <WorkflowStepItem step={running} index={0} isLast={false} isActiveRun isCurrentStep runFailed={false} uiLocale="en-US" />
      </div>,
    )
    await expect.element(page.getByText('1. 生成章节草稿', { exact: true })).toBeVisible()
    await expect.element(page.getByText('42%', { exact: true })).toBeVisible()
    await expect.element(page.getByText('Waiting for the workflow step...', { exact: true })).toBeVisible()

    const row = container.firstElementChild!.firstElementChild as HTMLElement
    const spinner = Array.from(row.querySelectorAll('svg'))
      .find(svg => getComputedStyle(svg).animationName !== 'none')
    expect(spinner, '运行中的步骤应显示动画旋转图标').toBeDefined()
    expect(getComputedStyle(spinner!).animationIterationCount).toBe('infinite')
    const spinnerRect = spinner!.getBoundingClientRect()
    expect(Math.round(spinnerRect.width)).toBe(13)
    expect(Math.round(spinnerRect.height)).toBe(13)

    const nameRect = page.getByText('1. 生成章节草稿', { exact: true }).element().getBoundingClientRect()
    const progressRect = page.getByText('42%', { exact: true }).element().getBoundingClientRect()
    expect(Math.abs((nameRect.top + nameRect.height / 2) - (progressRect.top + progressRect.height / 2))).toBeLessThanOrEqual(3)
    expect(nameRect.height).toBeLessThan(24)
    expect(progressRect.right).toBeLessThanOrEqual(row.getBoundingClientRect().right + 0.5)
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
  })

  it('renders a failed step with visible error copy that keeps AA contrast and error status color', async () => {
    const errorMessage = '模型请求超时，请稍后重试。'
    const failed = makeStep({ id: 'draft', name: '生成章节草稿', status: 'failed', error: errorMessage })
    setContainerWidth(360)
    await render(
      <div style={{ padding: 12, background: 'var(--color-raised)' }}>
        <WorkflowStepItem step={failed} index={0} isLast isActiveRun={false} isCurrentStep runFailed={false} uiLocale="zh-CN" />
      </div>,
    )
    const name = '1. 生成章节草稿'
    await expect.element(page.getByText(name, { exact: true })).toBeVisible()
    const errorLocator = page.getByText(errorMessage, { exact: true })
    await expect.element(errorLocator).toBeVisible()
    const errorElement = errorLocator.element()
    const nameElement = page.getByText(name, { exact: true }).element()

    const probe = document.createElement('span')
    container.append(probe)
    probe.style.color = 'var(--color-error-text)'
    const errorTextColor = getComputedStyle(probe).color
    probe.style.color = 'var(--color-error)'
    const errorDecorationColor = getComputedStyle(probe).color
    probe.remove()

    expect(getComputedStyle(nameElement).color).toBe(errorTextColor)
    expect(getComputedStyle(errorElement).color).toBe(errorTextColor)
    expect(
      contrastRatio(getComputedStyle(errorElement).color, effectiveBackground(errorElement)),
      '失败步骤错误信息的对比度',
    ).toBeGreaterThanOrEqual(4.5)

    const row = container.firstElementChild!.firstElementChild as HTMLElement
    const icon = Array.from(row.querySelectorAll('svg'))
      .find(svg => getComputedStyle(svg).color === errorDecorationColor)
    expect(icon, '失败步骤应显示错误色状态图标').toBeDefined()
    expect(Math.round(icon!.getBoundingClientRect().width)).toBe(13)
    expect(errorElement.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right + 0.5)
  })

  it.each([
    ['zh-CN', '生成章节草稿', '已跳过'],
    ['en-US', 'Draft chapter', 'Skipped'],
  ] as const)('labels a skipped step in the %s interface without losing its name', async (locale, name, stateLabel) => {
    const skipped = makeStep({ id: 'skip', name, status: 'skipped' })
    setContainerWidth(360)
    await render(
      <div style={{ padding: 12, background: 'var(--color-raised)' }}>
        <WorkflowStepItem step={skipped} index={2} isLast isActiveRun={false} isCurrentStep={false} runFailed={false} uiLocale={locale} />
      </div>,
    )
    await expect.element(page.getByText(`3. ${name}`, { exact: true })).toBeVisible()
    await expect.element(page.getByText(stateLabel, { exact: true })).toBeVisible()
    const rowText = container.textContent ?? ''
    expect(rowText).toContain(stateLabel)
    if (locale === 'en-US') expect(rowText).not.toMatch(HAN_PATTERN)
  })
})

describe('empty state display', () => {
  it('centers the icon and wrapped message inside a narrow empty panel', async () => {
    setContainerWidth(320)
    const message = '还没有可显示的章节草稿，请在左侧项目树中创建或打开一个已有章节。'
    await render(
      <div data-testid="empty-panel" style={{ width: 320, height: 180, background: 'var(--color-raised)' }}>
        <EmptyState icon={<Inbox size={32} />} message={message} />
      </div>,
    )
    const panel = page.getByTestId('empty-panel').element()
    const messageLocator = page.getByText(message, { exact: true })
    await expect.element(messageLocator).toBeVisible()
    const messageElement = messageLocator.element()
    const icon = panel.querySelector('svg')
    expect(icon).not.toBeNull()

    const panelRect = panel.getBoundingClientRect()
    const iconRect = icon!.getBoundingClientRect()
    const messageRect = messageElement.getBoundingClientRect()
    expect(Math.round(iconRect.width)).toBe(32)
    expect(Math.round(iconRect.height)).toBe(32)
    expect(iconRect.bottom).toBeLessThanOrEqual(messageRect.top)
    expect(messageElement.scrollWidth).toBeLessThanOrEqual(messageElement.clientWidth + 1)
    expect(messageRect.height).toBeGreaterThan(24)
    expect(messageRect.left).toBeGreaterThanOrEqual(panelRect.left)
    expect(messageRect.right).toBeLessThanOrEqual(panelRect.right + 0.5)

    const groupLeft = Math.min(iconRect.left, messageRect.left)
    const groupRight = Math.max(iconRect.right, messageRect.right)
    const groupTop = Math.min(iconRect.top, messageRect.top)
    const groupBottom = Math.max(iconRect.bottom, messageRect.bottom)
    expect(Math.abs((groupLeft + groupRight) / 2 - (panelRect.left + panelRect.right) / 2)).toBeLessThanOrEqual(1)
    expect(Math.abs((groupTop + groupBottom) / 2 - (panelRect.top + panelRect.bottom) / 2)).toBeLessThanOrEqual(1)
  })
})
