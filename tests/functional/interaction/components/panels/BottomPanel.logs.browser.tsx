import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useLayoutStore } from '../../../../../src/stores/layout-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useWorkflowStore } from '../../../../../src/stores/workflow-store'
import BottomPanel from '../../../../../src/components/panels/BottomPanel'

const originalLayoutState = useLayoutStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalWorkflowState = useWorkflowStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  useLayoutStore.setState({ ...originalLayoutState, bottomPanelOpen: true, bottomTab: 'log' })
  useLocaleStore.setState({ ...originalLocaleState, locale: 'en-US', initialized: true })
  useWorkflowStore.setState({ ...originalWorkflowState, globalLogs: [] })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<BottomPanel />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useLayoutStore.setState(originalLayoutState)
  useLocaleStore.setState(originalLocaleState)
  useWorkflowStore.setState(originalWorkflowState)
})

describe('workflow logs', () => {
  it('shows the running application version in the log view', () => {
    expect(container.textContent).toContain(`AI Writer v${__APP_VERSION__}`)
  })

})
