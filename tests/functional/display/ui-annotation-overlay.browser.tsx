/**
 * 界面显示：浮动标注出现在目标旁边，不盖住目标，窗口尺寸变化后仍对齐。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import '../../../src/index.css'
import { UiAnnotationHost } from '../../../src/components/UiAnnotationHost'
import { rectsOverlap } from '../../../src/shared/ui-annotation-placement'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useUiAnnotationStore } from '../../../src/stores/ui-annotation-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocale = useLocaleStore.getState()
const originalViewport = { width: window.innerWidth, height: window.innerHeight }

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useUiAnnotationStore.getState().clear()
  await page.viewport(960, 640)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useUiAnnotationStore.getState().clear()
  useLocaleStore.setState(originalLocale, true)
})

afterAll(async () => {
  await page.viewport(originalViewport.width, originalViewport.height)
})

async function mountScene(paragraph = false) {
  await act(async () => {
    root.render(
      <div>
        {paragraph ? (
          <div
            data-draft-paragraph="2"
            style={{ position: 'absolute', top: 180, left: 80, width: 220, height: 28 }}
          >
            他推开门。
          </div>
        ) : (
          <button
            type="button"
            data-ui-target="settings.mcp"
            style={{ position: 'absolute', top: 120, left: 64, width: 140, height: 32 }}
          >
            MCP
          </button>
        )}
        <UiAnnotationHost />
      </div>,
    )
  })
}

function box(selector: string) {
  const element = document.querySelector(selector)
  if (!(element instanceof HTMLElement)) throw new Error(`missing ${selector}`)
  const rect = element.getBoundingClientRect()
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

describe('界面标注显示', () => {
  it('标注出现在目标旁边，并且不盖住目标本身', async () => {
    await mountScene()
    await act(async () => {
      useUiAnnotationStore.getState().show({
        anchor: { kind: 'ui-target', targetId: 'settings.mcp' },
        note: '在这里添加服务器',
      })
    })
    await expect.poll(() => document.querySelector('[data-ui-annotation-note]') !== null).toBe(true)

    const target = box('[data-ui-target="settings.mcp"]')
    const note = box('[data-ui-annotation-note]')
    expect(rectsOverlap(target, note)).toBe(false)
    expect(note.left === 0 && note.top === 0).toBe(false)
  })

  it('窗口尺寸变化后，标注仍停在目标旁边', async () => {
    await mountScene()
    await act(async () => {
      useUiAnnotationStore.getState().show({
        anchor: { kind: 'ui-target', targetId: 'settings.mcp' },
        note: '在这里添加服务器',
      })
    })
    await expect.poll(() => document.querySelector('[data-ui-annotation-note]') !== null).toBe(true)
    await page.viewport(720, 520)
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    const target = box('[data-ui-target="settings.mcp"]')
    const note = box('[data-ui-annotation-note]')
    expect(rectsOverlap(target, note)).toBe(false)
    const gap = Math.min(
      Math.abs(note.left - (target.left + target.width)),
      Math.abs(target.left - (note.left + note.width)),
      Math.abs(note.top - (target.top + target.height)),
      Math.abs(target.top - (note.top + note.height)),
    )
    expect(gap).toBeLessThan(48)
  })

  it('草稿段落标注出现在该段旁边，滚动后仍对齐', async () => {
    await mountScene(true)
    await act(async () => {
      useUiAnnotationStore.getState().show({
        anchor: { kind: 'draft-paragraph', chapterNumber: 1, paragraphIndex: 2 },
        note: '这一段节奏偏快',
      })
    })
    await expect.poll(() => document.querySelector('[data-ui-annotation-note]') !== null).toBe(true)
    const paragraph = document.querySelector('[data-draft-paragraph="2"]') as HTMLElement
    paragraph.style.top = '260px'
    await act(async () => {
      window.dispatchEvent(new Event('scroll'))
    })
    const target = box('[data-draft-paragraph="2"]')
    const note = box('[data-ui-annotation-note]')
    expect(rectsOverlap(target, note)).toBe(false)
    expect(Math.abs(note.top - target.top)).toBeLessThan(80)
  })
})
