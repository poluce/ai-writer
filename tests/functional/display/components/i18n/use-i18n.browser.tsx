import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { getI18nState, useI18n } from '../../../../../src/components/i18n/use-i18n'
import { useLocaleStore } from '../../../../../src/stores/locale-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined
const originalLocaleState = useLocaleStore.getState()

// eslint-disable-next-line react-refresh/only-export-components -- browser-only test shell
function LocaleProbe() {
  const { locale, text, t, initialized } = useI18n()
  return (
    <div data-locale={locale} data-initialized={String(initialized)}>
      {locale}|{text('中文文案', 'English copy')}|{t('common.close')}
    </div>
  )
}

async function renderProbe() {
  await act(async () => {
    root?.render(<LocaleProbe />)
  })
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: false })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  useLocaleStore.setState(originalLocaleState)
})

describe('useI18n component adapter', () => {
  it('reads locale, text and keyed translations from the shared locale-store state', async () => {
    await renderProbe()

    expect(container?.textContent).toBe('zh-CN|中文文案|关闭')
    expect(getI18nState().locale).toBe('zh-CN')
    expect(getI18nState().text('中文', 'English')).toBe('中文')
  })

  it('re-renders subscribers when tests or settings drive locale-store with setState', async () => {
    await renderProbe()
    expect(container?.textContent).toBe('zh-CN|中文文案|关闭')

    await act(async () => {
      useLocaleStore.setState({ locale: 'en-US', initialized: true })
    })

    expect(container?.textContent).toBe('en-US|English copy|Close')
    expect(container?.querySelector('[data-locale]')?.getAttribute('data-locale')).toBe('en-US')
    expect(container?.querySelector('[data-locale]')?.getAttribute('data-initialized')).toBe('true')

    // Non-component callers read the same updated snapshot on demand.
    expect(getI18nState().locale).toBe('en-US')
    expect(getI18nState().text('中文', 'English')).toBe('English')
  })
})
