import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type {
  PostProcessStatus,
  PostProcessStepResult,
} from '../../../../../src/services/workflows/workflow-utils'
import { localize } from '../../../../../src/i18n/core'
import type { I18nText } from '../../../../../src/components/i18n/use-i18n'
import { PostProcessStatusPanel } from '../../../../../src/components/ui/PostProcessStatusPanel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined

const zhText: I18nText = (zhCNText, enUSText, params) => localize('zh-CN', zhCNText, enUSText, params)
const enText: I18nText = (zhCNText, enUSText, params) => localize('en-US', zhCNText, enUSText, params)

function step(overrides: Partial<PostProcessStepResult>): PostProcessStepResult {
  return {
    label: '步骤',
    critical: false,
    ok: false,
    attemptCount: 0,
    completedAt: undefined,
    error: undefined,
    lastAttemptAt: '',
    ...overrides,
  }
}

function status(
  steps: Record<string, PostProcessStepResult>,
  sourceLabel = '第1章定稿',
): PostProcessStatus {
  return {
    scope: 'chapter_1_finalize',
    sourceLabel,
    createdAt: '2026-08-22T09:59:35.000Z',
    updatedAt: '2026-08-22T09:59:36.000Z',
    allCriticalPassed: false,
    steps,
  }
}

async function renderPanel(options: {
  status: PostProcessStatus | null
  text?: I18nText
  locale?: 'zh-CN' | 'en-US'
  onStatusLoad?: (hasFailure: boolean) => void
  onRetry?: (stepKey?: string) => void
  defaultExpanded?: boolean
}) {
  const { status: panelStatus, text = zhText, locale = 'zh-CN', onStatusLoad, onRetry, defaultExpanded = true } = options
  await act(async () => {
    root?.render(
      <PostProcessStatusPanel
        status={panelStatus}
        text={text}
        locale={locale}
        defaultExpanded={defaultExpanded}
        onRetry={onRetry}
        onStatusLoad={onStatusLoad}
      />,
    )
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
})

describe('PostProcessStatusPanel (pure presentation)', () => {
  it('renders database-default unfinished steps as in progress, not as failed post-processing', async () => {
    const onStatusLoad = vi.fn()
    await renderPanel({
      onStatusLoad,
      status: status({
        kb_import: step({
          label: '导入知识库', critical: true, ok: true, attemptCount: 1,
          completedAt: '2026-08-22T09:59:36.000Z', lastAttemptAt: '2026-08-22T09:59:36.000Z',
        }),
        chapter_notes: step({ label: '章节剧情要点', critical: true }),
        character_cards: step({ label: '角色状态更新' }),
      }),
    })

    expect(container?.textContent).toContain('第1章定稿 正在处理（1/3）')
    expect(container?.textContent).not.toContain('步骤失败')
    expect(container?.textContent).not.toContain('重试失败步骤')
    expect(onStatusLoad).toHaveBeenLastCalledWith(false)
  })

  it('continues to expose a persisted post-processing failure for repair', async () => {
    const onStatusLoad = vi.fn()
    await renderPanel({
      onStatusLoad,
      status: status({
        kb_import: step({
          label: '导入知识库', critical: true, ok: true, attemptCount: 1,
          completedAt: '2026-08-22T09:59:36.000Z', lastAttemptAt: '2026-08-22T09:59:36.000Z',
        }),
        chapter_notes: step({
          label: '章节剧情要点', critical: true, error: '模型响应超时', attemptCount: 1,
          lastAttemptAt: '2026-08-22T09:59:42.000Z',
        }),
        character_cards: step({
          label: '角色状态更新', ok: true, attemptCount: 1,
          completedAt: '2026-08-22T10:00:00.000Z', lastAttemptAt: '2026-08-22T10:00:00.000Z',
        }),
      }),
      onRetry: vi.fn(),
    })

    expect(container?.textContent).toContain('第1章定稿 — 1 个步骤失败')
    expect(container?.textContent).toContain('模型响应超时')
    expect(container?.textContent).toContain('重试失败步骤')
    expect(container?.textContent).toContain('上次尝试')
    expect(onStatusLoad).toHaveBeenLastCalledWith(true)
  })

  it('distinguishes one-step retry from retrying all failed steps', async () => {
    const onRetry = vi.fn()
    await renderPanel({
      status: status({
        character_cards: step({
          label: '角色状态更新', error: '结构错误', attemptCount: 1,
          lastAttemptAt: '2026-08-22T09:59:42.000Z',
        }),
      }),
      onRetry,
    })
    await vi.waitFor(() => expect(container?.querySelector('button[aria-label="重试此步骤"]')).not.toBeNull())

    await act(async () => (container?.querySelector('button[aria-label="重试此步骤"]') as HTMLButtonElement).click())
    expect(onRetry).toHaveBeenLastCalledWith('character_cards')

    await act(async () => page.getByRole('button', { name: '重试失败步骤' }).click())
    expect(onRetry).toHaveBeenLastCalledWith()
  })

  it('localizes a persisted post-processing failure summary in English', async () => {
    await renderPanel({
      status: status({
        chapter_notes: step({
          label: 'Chapter plot notes', critical: true, error: 'The model timed out', attemptCount: 1,
          lastAttemptAt: '2026-08-22T09:59:42.000Z',
        }),
      }, 'Chapter 1 finalization'),
      text: enText,
      locale: 'en-US',
    })

    expect(container?.textContent).toContain('Chapter 1 finalization — 1 step failed')
    expect(container?.textContent).toContain('Last attempt')
    expect(container?.textContent).toContain('The model timed out')
    expect(container?.textContent).not.toMatch(/个步骤失败|上次尝试|重试失败步骤/u)
  })

  it('stays collapsed by default and reveals step details on demand', async () => {
    await renderPanel({
      status: status({
        chapter_notes: step({
          label: '章节剧情要点', critical: true, error: '模型响应超时', attemptCount: 1,
          lastAttemptAt: '2026-08-22T09:59:42.000Z',
        }),
      }),
      defaultExpanded: false,
    })

    expect(container?.textContent).toContain('第1章定稿 — 1 个步骤失败')
    expect(container?.textContent).not.toContain('模型响应超时')
    await act(async () => (container?.querySelector('button') as HTMLButtonElement).click())
    expect(container?.textContent).toContain('模型响应超时')
  })

  it('renders nothing until a status is injected', async () => {
    const onStatusLoad = vi.fn()
    await renderPanel({ status: null, onStatusLoad })

    expect(container?.textContent).toBe('')
    expect(onStatusLoad).not.toHaveBeenCalled()
  })
})
