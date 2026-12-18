import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readActiveLocale } from '../../../src/shared/active-locale'
import * as sharedChapterCardLedger from '../../../src/shared/chapter-card-draft-ledger'
import * as sharedCharacterRenameLedger from '../../../src/shared/character-rename-ledger'
import { freezeOpenDraftTabFromTabs } from '../../../src/shared/editor-tab-snapshot'
import * as sharedEditorUnsaved from '../../../src/shared/editor-unsaved'
import * as sharedProjectEditorDraftLedger from '../../../src/shared/project-editor-draft-ledger'
import * as legacyChapterCardLedger from '../../../src/stores/chapter-card-draft-ledger'
import * as legacyCharacterRenameLedger from '../../../src/stores/character-rename-ledger'
import { useEditorDraftLedgerStore } from '../../../src/stores/editor-draft-ledger-store'
import * as legacyEditorUnsaved from '../../../src/stores/editor-unsaved'
import {
  composeEditorDraftTabWriter,
  readEditorDraftLedger,
  resetEditorSessionStores,
  useEditorStore,
} from '../../../src/stores/editor-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import * as legacyProjectEditorDraftLedger from '../../../src/stores/project-editor-draft-ledger'
import { useWorkflowStore } from '../../../src/stores/workflow-store'

const PROJECT_A = 'C:\\novels\\a'

beforeEach(() => {
  resetEditorSessionStores()
  useLocaleStore.setState({ locale: 'zh-CN', initialized: false })
})

describe('P5 store coupling boundaries', () => {
  it('projects the locale store into the shared read-only snapshot used by stores', () => {
    expect(readActiveLocale()).toBe('zh-CN')

    useLocaleStore.setState({ locale: 'en-US' })
    expect(readActiveLocale()).toBe('en-US')

    useLocaleStore.setState({ locale: 'zh-CN' })
    expect(readActiveLocale()).toBe('zh-CN')
  })

  it('keeps workflow log default locale in sync with the locale store snapshot', () => {
    useEditorStore.setState({ tabs: [], activeTabId: null })
    useWorkflowStore.setState({ globalLogs: [] })
    const toLocaleTimeString = vi
      .spyOn(Date.prototype, 'toLocaleTimeString')
      .mockReturnValue('localized-time')
    try {
      useLocaleStore.setState({ locale: 'en-US' })
      useWorkflowStore.getState().addLog('info', 'mirror-locale-check')
      expect(toLocaleTimeString).toHaveBeenCalledWith('en-US')
      expect(useWorkflowStore.getState().globalLogs.at(-1)).toEqual({
        time: 'localized-time',
        level: 'info',
        message: 'mirror-locale-check',
      })
    } finally {
      toLocaleTimeString.mockRestore()
    }
  })

  it('keeps every pure ledger helper exported from the legacy store path as the shared implementation', () => {
    expect(legacyProjectEditorDraftLedger.parseProjectEditorDraftLedger)
      .toBe(sharedProjectEditorDraftLedger.parseProjectEditorDraftLedger)
    expect(legacyProjectEditorDraftLedger.recordProjectEditorEdit)
      .toBe(sharedProjectEditorDraftLedger.recordProjectEditorEdit)
    expect(legacyProjectEditorDraftLedger.persistProjectEditorDraftLedger)
      .toBe(sharedProjectEditorDraftLedger.persistProjectEditorDraftLedger)
    expect(legacyProjectEditorDraftLedger.CHARACTER_DRAFT_TAB)
      .toBe(sharedProjectEditorDraftLedger.CHARACTER_DRAFT_TAB)

    expect(legacyCharacterRenameLedger.mergeCharacterDraftWithRemote)
      .toBe(sharedCharacterRenameLedger.mergeCharacterDraftWithRemote)
    expect(legacyCharacterRenameLedger.rebuildCharacterRenamesAfterSave)
      .toBe(sharedCharacterRenameLedger.rebuildCharacterRenamesAfterSave)

    expect(legacyChapterCardLedger.parseChapterCardDraftLedger)
      .toBe(sharedChapterCardLedger.parseChapterCardDraftLedger)
    expect(legacyChapterCardLedger.persistChapterCardDraftLedger)
      .toBe(sharedChapterCardLedger.persistChapterCardDraftLedger)

    expect(legacyEditorUnsaved.countUnsavedEditorItems)
      .toBe(sharedEditorUnsaved.countUnsavedEditorItems)
  })

  it('freezes a draft tab snapshot from explicit tabs without reading an editor store', () => {
    const tabs = [{
      id: 'draft-11',
      name: 'draft',
      type: 'chapter' as const,
      filePath: 'vela://draft/11',
      projectKey: PROJECT_A,
      content: '原稿',
      contentRevision: 3,
      dirty: false,
    }]
    expect(freezeOpenDraftTabFromTabs(tabs, PROJECT_A, 'vela://draft/11', '回退正文')).toEqual({
      tabId: 'draft-11',
      snapshot: { content: '原稿', contentRevision: 3 },
    })
    expect(freezeOpenDraftTabFromTabs(
      [{ ...tabs[0], content: undefined }],
      PROJECT_A,
      'vela://draft/11',
      '回退正文',
    )).toEqual({
      tabId: 'draft-11',
      snapshot: { content: '回退正文', contentRevision: 3 },
    })
    expect(freezeOpenDraftTabFromTabs(tabs, 'C:\\novels\\b', 'vela://draft/11', '回退正文'))
      .toBeUndefined()
  })

  it('exposes the editor draft ledger through the editor-store facade for cross-store callers', () => {
    useEditorStore.setState({
      tabs: [{ id: 'config', name: '小说配置', type: 'config', projectKey: PROJECT_A }],
      activeTabId: 'config',
    })
    useEditorDraftLedgerStore.getState().setDraftLedger(
      'config',
      JSON.stringify(sharedProjectEditorDraftLedger.setProjectEditorDraft(
        sharedProjectEditorDraftLedger.createEmptyProjectEditorDraftLedger<{ coreOutline: string }>(),
        PROJECT_A,
        { coreOutline: '' },
        { coreOutline: '未保存大纲' },
      )),
    )

    expect(readEditorDraftLedger('config')).toContain('未保存大纲')
    expect(readEditorDraftLedger('missing')).toBeUndefined()

    const writer = composeEditorDraftTabWriter()
    expect(writer.tabs).toEqual([{ id: 'config', name: '小说配置', type: 'config', projectKey: PROJECT_A }])
    expect(writer.draftLedgers.config).toContain('未保存大纲')

    const updatedLedger = sharedProjectEditorDraftLedger.recordProjectEditorEdit(
      sharedProjectEditorDraftLedger.parseProjectEditorDraftLedger<{ coreOutline: string }>(
        writer.draftLedgers.config,
      ),
      PROJECT_A,
      { coreOutline: '' },
      { coreOutline: '继续编辑' },
    )
    sharedProjectEditorDraftLedger.persistProjectEditorDraftLedger(
      writer,
      sharedProjectEditorDraftLedger.CONFIG_DRAFT_TAB,
      updatedLedger,
    )
    expect(readEditorDraftLedger('config')).toContain('继续编辑')
    expect(useEditorStore.getState().tabs[0]?.dirty).toBe(true)
  })
})
