import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { alertError } from '../../../src/components/ui/AlertDialog'
import { confirm } from '../../../src/components/ui/Confirm'
import { ContextMenu, type ContextMenuEntry } from '../../../src/components/ui/ContextMenu'
import { Switch } from '../../../src/components/ui/Switch'
import { useLocaleStore } from '../../../src/stores/locale-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocaleState = useLocaleStore.getState()

let root: Root | undefined
let container: HTMLDivElement | undefined
let bodyChildrenBeforeTest: Set<Element>

beforeEach(() => {
  bodyChildrenBeforeTest = new Set(Array.from(document.body.children))
})

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
  }
  root = undefined
  container = undefined
  for (const child of Array.from(document.body.children)) {
    if (!bodyChildrenBeforeTest.has(child)) child.remove()
  }
  useLocaleStore.setState(originalLocaleState, true)
})

async function mount(node: ReactNode): Promise<HTMLDivElement> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(node)
  })
  return container
}

/** 打开命令式确认框，并把用户决定以 Promise 交回测试。 */
async function openConfirm(
  message: string,
  options?: Parameters<typeof confirm>[1],
): Promise<{ decision: Promise<boolean> }> {
  let decision!: Promise<boolean>
  await act(async () => {
    decision = confirm(message, options)
  })
  return { decision }
}

async function openAlert(
  message: string,
  options?: Parameters<typeof alertError>[1],
): Promise<{ closed: Promise<void> }> {
  let closed!: Promise<void>
  await act(async () => {
    closed = alertError(message, options)
  })
  return { closed }
}

function waitForDialogToDisappear(selector: string): Promise<void> {
  return vi.waitFor(() => {
    expect(document.querySelector(selector)).toBeNull()
  })
}

describe('confirm dialog interaction', () => {
  it('focuses the primary action, resolves true on confirmation, and removes the dialog', async () => {
    const { decision } = await openConfirm('删除后无法恢复。', {
      title: '删除草稿',
      confirmText: '确认删除',
      cancelText: '暂不删除',
      danger: true,
    })

    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.element(page.getByText('删除草稿')).toBeVisible()
    await expect.element(page.getByText('删除后无法恢复。')).toBeVisible()

    const confirmButton = page.getByRole('button', { name: '确认删除' })
    const cancelButton = page.getByRole('button', { name: '暂不删除' })
    await expect.element(confirmButton).toBeVisible()
    await expect.element(cancelButton).toBeVisible()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(confirmButton.element())
    })

    await act(async () => {
      await confirmButton.click()
    })

    let resolved: boolean | undefined
    await act(async () => {
      resolved = await decision
    })
    expect(resolved).toBe(true)
    await waitForDialogToDisappear('[role="dialog"]')
  })

  it('returns false and closes when the user activates the cancel button', async () => {
    const { decision } = await openConfirm('放弃未保存的修改？')
    await expect.element(page.getByRole('dialog')).toBeVisible()

    await act(async () => {
      await page.getByRole('button', { name: '取消' }).click()
    })

    let resolved: boolean | undefined
    await act(async () => {
      resolved = await decision
    })
    expect(resolved).toBe(false)
    await waitForDialogToDisappear('[role="dialog"]')
  })

  it('treats Escape as cancellation without requiring a pointer', async () => {
    const { decision } = await openConfirm('退出编辑？', { confirmText: '继续退出' })
    const confirmButton = page.getByRole('button', { name: '继续退出' })
    await expect.element(confirmButton).toBeVisible()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(confirmButton.element())
    })

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })

    let resolved: boolean | undefined
    await act(async () => {
      resolved = await decision
    })
    expect(resolved).toBe(false)
    await waitForDialogToDisappear('[role="dialog"]')
  })
})

describe('error alert interaction', () => {
  it('announces the failure, focuses the acknowledgement, and resolves after the user confirms it', async () => {
    const { closed } = await openAlert('磁盘空间不足，无法保存。', {
      title: '保存失败',
      confirmText: '知道了',
    })

    const alert = page.getByRole('alertdialog', { name: '保存失败' })
    await expect.element(alert).toBeVisible()
    await expect.element(page.getByText('磁盘空间不足，无法保存。')).toBeVisible()

    const acknowledge = page.getByRole('button', { name: '知道了' })
    await expect.element(acknowledge).toBeVisible()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(acknowledge.element())
    })

    await act(async () => {
      await acknowledge.click()
    })
    await act(async () => {
      await closed
    })
    await waitForDialogToDisappear('[role="alertdialog"]')
  })

  it('dismisses an error alert with Escape', async () => {
    const { closed } = await openAlert('写入失败，请检查磁盘权限。')
    await expect.element(page.getByRole('alertdialog', { name: '发生错误' })).toBeVisible()
    await expect.element(page.getByText('写入失败，请检查磁盘权限。')).toBeVisible()

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    await act(async () => {
      await closed
    })
    await waitForDialogToDisappear('[role="alertdialog"]')
  })
})

describe('context menu interaction', () => {
  it('keeps disabled entries inert while the chosen enabled action runs once and closes the menu', async () => {
    const rename = vi.fn()
    const remove = vi.fn()
    const onClose = vi.fn()
    const items: ContextMenuEntry[] = [
      { key: 'rename', label: '重命名', onClick: rename },
      { key: 'divider', type: 'divider' },
      { key: 'delete', label: '删除', danger: true, disabled: true, onClick: remove },
    ]
    await mount(<ContextMenu items={items} position={{ x: 24, y: 24 }} onClose={onClose} />)

    const deleteItem = page.getByRole('button', { name: '删除' })
    await expect.element(deleteItem).toBeVisible()
    await expect.element(deleteItem).toBeDisabled()
    await act(async () => {
      (deleteItem.element() as HTMLButtonElement).click()
    })
    expect(remove).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    const renameItem = page.getByRole('button', { name: '重命名' })
    await act(async () => {
      await renameItem.click()
    })
    expect(rename).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('requests close on Escape and on a pointer press outside the menu', async () => {
    const onClose = vi.fn()
    const outside = document.createElement('button')
    outside.textContent = '菜单外区域'
    document.body.append(outside)

    await mount(
      <ContextMenu
        items={[{ key: 'open', label: '打开', onClick: vi.fn() }]}
        position={{ x: 24, y: 24 }}
        onClose={onClose}
      />,
    )
    await expect.element(page.getByRole('button', { name: '打开' })).toBeVisible()

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => {
      await userEvent.click(outside)
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

// eslint-disable-next-line react-refresh/only-export-components -- browser-only test harness
function SwitchHarness({
  initial = false,
  disabled = false,
  onChange,
}: {
  initial?: boolean
  disabled?: boolean
  onChange?: (checked: boolean) => void
}) {
  const [checked, setChecked] = useState(initial)
  return (
    <Switch
      aria-label="自动保存"
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => {
        onChange?.(next)
        setChecked(next)
      }}
    />
  )
}

describe('switch interaction', () => {
  it('toggles the controlled state with pointer and keyboard activation', async () => {
    const onChange = vi.fn()
    await mount(<SwitchHarness onChange={onChange} />)

    const control = page.getByRole('switch', { name: '自动保存' })
    await expect.element(control).toBeVisible()
    expect(control.element().getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      await userEvent.click(control)
    })
    expect(control.element().getAttribute('aria-checked')).toBe('true')
    expect(onChange).toHaveBeenLastCalledWith(true)

    await act(async () => {
      await userEvent.keyboard(' ')
    })
    expect(control.element().getAttribute('aria-checked')).toBe('false')
    expect(onChange).toHaveBeenLastCalledWith(false)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('ignores activation while disabled and keeps the checked state unchanged', async () => {
    const onChange = vi.fn()
    await mount(<SwitchHarness disabled onChange={onChange} />)

    const control = page.getByRole('switch', { name: '自动保存' })
    await expect.element(control).toBeVisible()
    await expect.element(control).toBeDisabled()
    expect(control.element().getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      (control.element() as HTMLButtonElement).click()
      await userEvent.keyboard(' ')
    })

    expect(control.element().getAttribute('aria-checked')).toBe('false')
    expect(onChange).not.toHaveBeenCalled()
  })
})
