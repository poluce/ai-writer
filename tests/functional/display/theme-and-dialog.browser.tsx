/**
 * 界面显示功能：阻塞式错误提示的主题表面、文字对比度、可访问信息与紧凑视口布局。
 *
 * 只断言真实 Chromium 渲染后的角色、文字、几何盒与 computed style；
 * 不验证点击确认后的业务逻辑（点击只用于关闭测试提示并清理挂载）。
 */
import { act } from 'react'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import { alertError } from '../../../src/components/ui/AlertDialog'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { contrastRatio, finishFiniteAnimations, parseCssColor, relativeLuminance } from './display-probe'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocale = useLocaleStore.getState()
const originalViewport = { width: window.innerWidth, height: window.innerHeight }
const THEME_CLASSES = ['light', 'paper', 'galaxy', 'dark'] as const
type ThemeClass = (typeof THEME_CLASSES)[number]

const THEMES: ReadonlyArray<{ name: string; className: ThemeClass | null; dark: boolean }> = [
  { name: 'light', className: null, dark: false },
  { name: 'paper', className: 'paper', dark: false },
  { name: 'galaxy', className: 'galaxy', dark: true },
  { name: 'dark', className: 'dark', dark: true },
]

function applyTheme(themeClass: ThemeClass | null): void {
  document.documentElement.classList.remove(...THEME_CLASSES)
  if (themeClass) document.documentElement.classList.add(themeClass)
}

function removeMountedAlerts(): void {
  for (const dialog of document.querySelectorAll('[role="alertdialog"]')) {
    let outermost: Element = dialog
    while (outermost.parentElement && outermost.parentElement !== document.body) {
      outermost = outermost.parentElement
    }
    outermost.remove()
  }
}

beforeEach(async () => {
  applyTheme(null)
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  await page.viewport(960, 720)
})

afterEach(() => {
  removeMountedAlerts()
  applyTheme(null)
  useLocaleStore.setState(originalLocale, true)
})

afterAll(async () => {
  if (originalViewport.width > 0 && originalViewport.height > 0) {
    await page.viewport(originalViewport.width, originalViewport.height)
  }
})

async function openAlert(message: string, title: string): Promise<{ pending: Promise<void> }> {
  // alertError 会自行创建一个 React root；用对象包住 pending，避免 async 函数直接
  // 返回 Promise 时被 await 展开，从而等待到用户确认之后才继续。
  const pending = alertError(message, { title })
  await expect.element(page.getByRole('alertdialog', { name: title, exact: true })).toBeVisible()
  await act(async () => finishFiniteAnimations())
  return { pending }
}

async function confirmAlert(label: string, pending: Promise<void>): Promise<void> {
  await act(async () => {
    await page.getByRole('button', { name: label, exact: true }).click()
  })
  await pending
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull())
}

describe('blocking error dialog across themes', () => {
  it.each(THEMES)('renders the $name theme surface with readable title and message copy', async (theme) => {
    applyTheme(theme.className)
    const title = '保存失败'
    const message = '保存章节失败，请检查磁盘空间后重试。'
    const { pending } = await openAlert(message, title)
    const dialog = page.getByRole('alertdialog', { name: title, exact: true })
    await expect.element(dialog).toBeVisible()

    const dialogElement = dialog.element()
    const titleElement = page.getByText(title, { exact: true }).element()
    const messageElement = page.getByText(message, { exact: true }).element()
    const surface = getComputedStyle(dialogElement).backgroundColor
    const surfaceColor = parseCssColor(surface)
    expect(surfaceColor.a, `${theme.name} 的主题表面应为不透明底色`).toBe(1)
    const surfaceLuminance = relativeLuminance(surfaceColor)
    if (theme.dark) {
      expect(surfaceLuminance, `${theme.name} 应使用深色表面`).toBeLessThan(0.1)
    } else {
      expect(surfaceLuminance, `${theme.name} 应使用浅色表面`).toBeGreaterThan(0.7)
    }

    expect(
      contrastRatio(getComputedStyle(titleElement).color, surface),
      `${theme.name} 错误标题对比度`,
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(getComputedStyle(messageElement).color, surface),
      `${theme.name} 错误正文对比度`,
    ).toBeGreaterThanOrEqual(4.5)

    await confirmAlert('确定', pending)
  })
})

describe('blocking error dialog layout', () => {
  it('stays centered inside a compact viewport and wraps English copy without overflow', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    await page.viewport(480, 640)
    const title = 'Could not save chapter'
    const message = 'The chapter could not be saved because the target folder is no longer writable. Free some space, then try again. Your draft is still in the editor and has not been lost.'
    const { pending } = await openAlert(message, title)
    const dialog = page.getByRole('alertdialog', { name: title, exact: true })
    await expect.element(dialog).toBeVisible()

    const dialogRect = dialog.element().getBoundingClientRect()
    expect(dialogRect.width).toBeGreaterThanOrEqual(360)
    expect(dialogRect.width).toBeLessThanOrEqual(460)
    expect(dialogRect.left).toBeGreaterThanOrEqual(0)
    expect(dialogRect.right).toBeLessThanOrEqual(480)
    expect(dialogRect.top).toBeGreaterThanOrEqual(0)
    expect(dialogRect.bottom).toBeLessThanOrEqual(640)
    expect(Math.abs((dialogRect.left + dialogRect.right) / 2 - 240)).toBeLessThanOrEqual(1)
    expect(Math.abs((dialogRect.top + dialogRect.bottom) / 2 - 320)).toBeLessThanOrEqual(1)

    const messageElement = page.getByText(message, { exact: true }).element()
    const messageRect = messageElement.getBoundingClientRect()
    expect(messageElement.scrollWidth).toBeLessThanOrEqual(messageElement.clientWidth + 1)
    expect(messageRect.height).toBeGreaterThan(40)
    expect(messageRect.left).toBeGreaterThanOrEqual(dialogRect.left)
    expect(messageRect.right).toBeLessThanOrEqual(dialogRect.right)
    expect(messageRect.bottom).toBeLessThanOrEqual(dialogRect.bottom)

    const confirm = page.getByRole('button', { name: 'OK', exact: true })
    await expect.element(confirm).toBeVisible()
    const confirmElement = confirm.element()
    const confirmRect = confirmElement.getBoundingClientRect()
    expect(confirmRect.left).toBeGreaterThanOrEqual(dialogRect.left)
    expect(confirmRect.right).toBeLessThanOrEqual(dialogRect.right)
    expect(confirmRect.bottom).toBeLessThanOrEqual(dialogRect.bottom)
    expect(document.activeElement).toBe(confirmElement)

    await confirmAlert('OK', pending)
  })
})
