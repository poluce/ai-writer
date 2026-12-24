/**
 * 界面显示：靠近窗口上沿的按钮悬停时，说明出现在指针左侧或右侧，不落到指针下方。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import { HoverTip } from '../../../src/components/ui/HoverTip'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('窗口上沿按钮的悬停说明位置', () => {
  it('靠近上沿时，说明出现在指针侧面，并且不遮挡指针', async () => {
    await act(async () => root.render(
      <div style={{ position: 'fixed', top: 4, right: 8 }}>
        <HoverTip content="最小化">
          <button type="button" aria-label="最小化">最小化</button>
        </HoverTip>
      </div>,
    ))

    const button = page.getByRole('button', { name: '最小化' })
    await act(async () => button.hover())

    await vi.waitFor(() => {
      const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
      expect(tip, '悬停后应显示最小化说明').not.toBeNull()
      expect(tip?.textContent).toBe('最小化')
      expect(tip?.style.visibility).toBe('visible')
    })

    const buttonRect = button.element().getBoundingClientRect()
    const pointerX = buttonRect.left + buttonRect.width / 2
    const pointerY = buttonRect.top + buttonRect.height / 2
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
    if (!tip) throw new Error('最小化说明缺失')
    const tipRect = tip.getBoundingClientRect()
    const overlapsPointer = pointerX >= tipRect.left
      && pointerX <= tipRect.right
      && pointerY >= tipRect.top
      && pointerY <= tipRect.bottom
    const placedBesidePointer = tipRect.right <= pointerX || tipRect.left >= pointerX
    const placedBelowPointer = tipRect.top >= pointerY

    expect(overlapsPointer, '上沿按钮的说明不应遮挡指针').toBe(false)
    expect(placedBelowPointer, '上沿按钮的说明不应落到指针下方').toBe(false)
    expect(placedBesidePointer, '上方空间不足时，说明应出现在指针左侧或右侧').toBe(true)
  })
})
