import { afterEach, describe, expect, it } from 'vitest'

import { useLayoutStore } from '../../../../../src/stores/layout-store'

const initial = useLayoutStore.getState()

afterEach(() => {
  useLayoutStore.setState({
    sidebarOpen: initial.sidebarOpen,
    sidebarView: initial.sidebarView,
    activeRailItem: initial.activeRailItem,
    settingsOpen: initial.settingsOpen,
    settingsSection: initial.settingsSection,
    settingsReturnRailItem: initial.settingsReturnRailItem,
  })
})

describe('settings page navigation state', () => {
  it('remembers the rail item that opened settings and restores it when closing', () => {
    useLayoutStore.setState({ activeRailItem: 'characters', sidebarView: 'characters', settingsOpen: false })

    useLayoutStore.getState().openSettings('llm')
    expect(useLayoutStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsSection: 'llm',
      activeRailItem: 'settings',
    })

    useLayoutStore.getState().closeSettings()
    expect(useLayoutStore.getState()).toMatchObject({
      settingsOpen: false,
      activeRailItem: 'characters',
    })
  })

  it('leaves the settings page when a workspace navigation is selected', () => {
    useLayoutStore.getState().openSettings()

    useLayoutStore.getState().setSidebarView('project')
    expect(useLayoutStore.getState().settingsOpen).toBe(false)
  })

  it('keeps the return target when switching sections while already open', () => {
    useLayoutStore.setState({ activeRailItem: 'knowledge', sidebarView: 'knowledge', settingsOpen: false })

    useLayoutStore.getState().openSettings('appearance')
    useLayoutStore.getState().openSettings('mcp')
    expect(useLayoutStore.getState().settingsSection).toBe('mcp')

    useLayoutStore.getState().closeSettings()
    expect(useLayoutStore.getState().activeRailItem).toBe('knowledge')
  })
})
