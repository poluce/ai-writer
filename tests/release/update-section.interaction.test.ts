import { existsSync } from 'node:fs'
import path from 'node:path'

import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

const repositoryRoot = path.resolve('.')
const chromeExecutable = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const describeWithChrome = existsSync(chromeExecutable) ? describe : describe.skip
const VITE_SERVER_HOOK_TIMEOUT_MS = 30_000
// Release 套件与其他重型 PowerShell 测试并行时会争用 CPU；单用例等待真实浏览器
// 完成用户动作的预算放宽到 45s，不改变任何行为断言。
const BROWSER_INTERACTION_TIMEOUT_MS = 45_000

describeWithChrome('UpdateSection browser interactions', () => {
  let server: ViteDevServer
  let browser: Browser
  let pageUrl: string

  beforeAll(async () => {
    server = await createServer({
      root: repositoryRoot,
      configFile: false,
      plugins: [react()],
      server: { host: '127.0.0.1', port: 0, strictPort: false },
      appType: 'spa',
    })
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === 'string') throw new Error('Unable to determine browser harness address')
    pageUrl = `http://127.0.0.1:${address.port}/tests/release/browser-fixtures/update-section-harness.html`
    browser = await chromium.launch({ executablePath: chromeExecutable, headless: true })
  }, VITE_SERVER_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await browser?.close()
    await server?.close()
  }, VITE_SERVER_HOOK_TIMEOUT_MS)

  async function openHarness(): Promise<Page> {
    const page = await browser.newPage()
    await page.goto(pageUrl)
    await page.getByRole('button', { name: '立即重启更新' }).waitFor()
    return page
  }

  it('requires an explicit save-or-discard decision before restarting an update with dirty tabs', async () => {
    const page = await openHarness()

    await page.getByRole('button', { name: '立即重启更新' }).click()
    expect(await page.getByText('请先处理未保存的修改').isVisible()).toBe(true)
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)

    await page.getByRole('button', { name: '返回保存' }).click()
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)

    await page.getByRole('button', { name: '立即重启更新' }).click()
    await page.getByRole('button', { name: '放弃修改并重启更新' }).click()
    await page.waitForFunction(() => window.__updateHarness.installCalls === 1)
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(1)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it.each(['running', 'paused', 'waiting', 'completed', 'failed'] as const)(
    'blocks restarting an update while a %s workflow may still have unpersisted results',
    async (status) => {
      const page = await openHarness()
      await page.evaluate((nextStatus) => {
        window.__updateHarness.setActiveWorkflowStatuses([nextStatus])
      }, status)

      await page.getByRole('button', { name: '立即重启更新' }).click()

      expect(await page.getByText('创作任务尚未结束，暂不能更新').isVisible()).toBe(true)
      expect(await page.getByText(/结果可能尚未完整写入项目/).isVisible()).toBe(true)
      expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)
      expect(await page.getByText('请先处理未保存的修改').count()).toBe(0)
      await page.close()
    },
    BROWSER_INTERACTION_TIMEOUT_MS,
  )

  it('rechecks workflows before the final discard-and-install action', async () => {
    const page = await openHarness()

    await page.getByRole('button', { name: '立即重启更新' }).click()
    expect(await page.getByText('请先处理未保存的修改').isVisible()).toBe(true)

    await page.evaluate(() => {
      window.__updateHarness.setActiveWorkflowStatuses(['running'])
    })
    await page.getByRole('button', { name: '放弃修改并重启更新' }).click()

    expect(await page.getByText('创作任务尚未结束，暂不能更新').isVisible()).toBe(true)
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('does not recheck after download and offers an explicit seven-day later action', async () => {
    const page = await openHarness()

    expect(await page.getByRole('button', { name: '检查更新' }).isDisabled()).toBe(true)
    await page.getByRole('button', { name: '稍后（7天后提醒）', exact: true }).click()
    await page.waitForFunction(() => window.__updateHarness.deferCalls.includes(7))

    expect(await page.evaluate(() => window.__updateHarness.checkCalls)).toBe(0)
    expect(await page.evaluate(() => window.__updateHarness.deferCalls)).toEqual([7])
    expect(await page.getByText('更新已准备就绪').count()).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('downloads a Windows update only after the explicit download action', async () => {
    const page = await openHarness()
    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'available',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'download',
      isReminderDeferred: false,
    }))

    await page.locator('#vela-action-toast-root').getByRole('button', { name: '下载更新', exact: true }).click()
    await page.waitForFunction(() => window.__updateHarness.downloadCalls === 1)

    expect(await page.evaluate(() => window.__updateHarness.downloadCalls)).toBe(1)
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('opens the fixed Release page instead of downloading on macOS', async () => {
    const page = await openHarness()
    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'available',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'open-release',
      isReminderDeferred: false,
    }))

    await page.locator('#vela-action-toast-root').getByRole('button', { name: '打开下载页', exact: true }).click()
    await page.waitForFunction(() => window.__updateHarness.openReleaseCalls === 1)

    expect(await page.evaluate(() => window.__updateHarness.openReleaseCalls)).toBe(1)
    expect(await page.evaluate(() => window.__updateHarness.downloadCalls)).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('shows one persistent global reminder per version and updates its action as the state moves', async () => {
    const page = await openHarness()
    const toast = page.locator('#vela-action-toast-root')

    await toast.getByRole('button', { name: '重启更新', exact: true }).waitFor()
    expect(await toast.getByRole('button', { name: '重启更新', exact: true }).count()).toBe(1)
    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'available',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'download',
      isReminderDeferred: false,
    }))
    await toast.getByRole('button', { name: '下载更新', exact: true }).waitFor()
    expect(await toast.getByRole('button', { name: '下载更新', exact: true }).count()).toBe(1)
    await page.waitForFunction(() => {
      const buttons = Array.from(document.querySelectorAll('#vela-action-toast-root button'))
      return buttons.filter(button => button.textContent?.trim() === '重启更新').length === 0
    })
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('downloads from the global reminder and offers a guarded restart once ready', async () => {
    const page = await openHarness()
    const toast = page.locator('#vela-action-toast-root')

    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'available',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'download',
      isReminderDeferred: false,
    }))
    await toast.getByRole('button', { name: '下载更新', exact: true }).click()
    await page.waitForFunction(() => window.__updateHarness.downloadCalls === 1)

    // 下载完成后同一条提醒切换为「重启更新」；夹具默认存在未保存编辑，必须先过门禁。
    await toast.getByRole('button', { name: '重启更新', exact: true }).waitFor()
    await toast.getByRole('button', { name: '重启更新', exact: true }).click()
    expect(await page.getByText('请先处理未保存的修改').isVisible()).toBe(true)
    expect(await page.evaluate(() => window.__updateHarness.installCalls)).toBe(0)

    // 取消门禁对话框后，全局提醒必须恢复，而不是随按钮点击一起消失。
    // 旧提示的退场动画有约 250ms 过渡，先等数量收敛再继续操作。
    await page.getByRole('button', { name: '返回保存' }).click()
    await page.waitForFunction(() => {
      const buttons = Array.from(document.querySelectorAll('#vela-action-toast-root button'))
      return buttons.filter(button => button.textContent?.trim() === '重启更新').length === 1
    })

    await toast.getByRole('button', { name: '重启更新', exact: true }).click()
    await page.getByRole('button', { name: '放弃修改并重启更新' }).click()
    await page.waitForFunction(() => window.__updateHarness.installCalls === 1)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('dismisses the global reminder while deferred and can remind the same version after expiry', async () => {
    const page = await openHarness()
    const toast = page.locator('#vela-action-toast-root')
    await toast.getByRole('button', { name: '重启更新', exact: true }).waitFor()

    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'downloaded',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'download',
      isReminderDeferred: true,
      reminderUntil: '2026-08-01T00:00:00.000Z',
    }))
    await page.waitForFunction(() => document.querySelectorAll('#vela-action-toast-root button').length === 0)

    await page.evaluate(() => window.__updateHarness.setUpdateState({
      status: 'downloaded',
      currentVersion: '0.2.5',
      availableVersion: '0.2.6',
      updateAction: 'download',
      isReminderDeferred: false,
    }))
    await toast.getByRole('button', { name: '重启更新', exact: true }).waitFor()
    expect(await toast.getByRole('button', { name: '重启更新', exact: true }).count()).toBe(1)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('uses the visible thirty-day action to postpone a downloaded update', async () => {
    const page = await openHarness()

    await page.getByRole('button', { name: '30 天后提醒', exact: true }).click()
    await page.waitForFunction(() => window.__updateHarness.deferCalls.includes(30))

    expect(await page.evaluate(() => window.__updateHarness.deferCalls)).toEqual([30])
    expect(await page.getByText('更新已准备就绪').count()).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('treats closing the update card as a seven-day reminder postponement', async () => {
    const page = await openHarness()

    await page.getByRole('button', { name: '关闭并在 7 天后提醒' }).click()
    await page.waitForFunction(() => window.__updateHarness.deferCalls.includes(7))

    expect(await page.evaluate(() => window.__updateHarness.deferCalls)).toEqual([7])
    expect(await page.getByText('更新已准备就绪').count()).toBe(0)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('keeps the official homepage beside the update action and invokes its fixed no-argument intent', async () => {
    const page = await openHarness()
    const actionGroup = page.getByTestId('update-entry-actions')

    expect((await actionGroup.getByRole('button').allTextContents()).map(label => label.trim()))
      .toEqual(['官方主页', '检查更新'])
    expect(await actionGroup.evaluate((element) => {
      const [homepage, update] = Array.from(element.querySelectorAll('button'))
      if (!homepage || !update) return false
      const homepageBox = homepage.getBoundingClientRect()
      const updateBox = update.getBoundingClientRect()
      return homepageBox.right <= updateBox.left && Math.abs(homepageBox.top - updateBox.top) < 1
    })).toBe(true)

    await page.getByRole('button', { name: '官方主页' }).click()
    await page.waitForFunction(() => {
      const harness = (window as unknown as { __updateHarness: { officialHomepageRequests: unknown[] } }).__updateHarness
      return harness.officialHomepageRequests.length === 1
    })

    expect(await page.evaluate(() => (
      (window as unknown as { __updateHarness: { officialHomepageRequests: unknown[] } }).__updateHarness.officialHomepageRequests
    ))).toEqual([{ channel: 'official-homepage:open', args: [] }])
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)

  it('uses English homepage copy and shows a localized error when its trusted intent fails', async () => {
    const page = await openHarness()

    await page.evaluate(() => {
      const harness = (window as unknown as {
        __updateHarness: {
          setLocale: (locale: 'en-US') => void
          setOfficialHomepageFailure: (shouldFail: boolean) => void
        }
      }).__updateHarness
      harness.setLocale('en-US')
      harness.setOfficialHomepageFailure(true)
    })

    await page.getByRole('button', { name: 'Official Website' }).click()
    expect(await page.getByText('Unable to open the official homepage. Please try again later.').isVisible()).toBe(true)
    await page.close()
  }, BROWSER_INTERACTION_TIMEOUT_MS)
})
