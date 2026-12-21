import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { ProjectData } from '../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import { ipc } from '../../../../../src/services/ipc-client'
import { useCharacterStore, type CharacterCard } from '../../../../../src/stores/character-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import CharacterEditor from '../../../../../src/components/editor/CharacterEditor'

const PROJECT_PATH = 'C:\\novels\\linear-cast-graph'
const PROJECT_SESSION = Object.freeze({
  projectId: 'linear-cast-graph',
  projectPath: PROJECT_PATH,
})

const originalCharacterState = useCharacterStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined

function project(): ProjectData {
  return {
    id: PROJECT_SESSION.projectId,
    name: '线性图谱测试项目',
    path: PROJECT_PATH,
    novelConfig: {
      genre: '',
      subGenre: '',
      targetAudience: '',
      totalChapters: 10,
      wordsPerChapter: 3000,
      plotStructure: 'three_act',
      narrativePOV: 'third_limited',
      coreOutline: '',
      worldSetting: '',
      goldenFinger: '',
      protagonistProfile: '',
      globalGuidance: '',
    },
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

function character(name: string, role: CharacterCard['role'], stance: CharacterCard['stance'] = role === 'antagonist' ? 'opposed' : 'aligned'): CharacterCard {
  return {
    name,
    role,
    stance,
    gender: '',
    age: '',
    appearance: '',
    personality: '',
    background: '',
    abilities: '',
    motivation: '',
    relationships: '',
    arc: '',
    notes: '',
  }
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN' })
  useProjectStore.setState({ currentProject: project(), fileTree: [], loading: false })
  setActiveProjectSessionContext(PROJECT_SESSION)
  useCharacterStore.setState({
    characters: [
      character('顾晨', 'protagonist'),
      {
        ...character('唐晓峰', 'supporting'),
        motivation: '把顾晨的技术做成生意',
        relationships: JSON.stringify([{ target: '顾晨', relation: '创业合伙人' }]),
      },
      character('徐立伟', 'antagonist'),
      character('高远', 'supporting', 'opposed'),
    ],
    selectedName: '顾晨',
    dataProjectKey: PROJECT_PATH,
    loadingProjectKey: null,
    lastError: null,
    saving: false,
    identityBusy: false,
    rosterRevision: 1,
    dataProjectSession: PROJECT_SESSION,
  })
  vi.spyOn(ipc, 'invokeWithProjectSession').mockImplementation((async (_session: unknown, channel: string) => {
    if (channel === 'db:blueprint-get-all') {
      return [
        { chapterNumber: 1, title: '开端', role: '', purpose: '', keyEvents: '', characters: ['顾晨'] },
        { chapterNumber: 2, title: '合作', role: '', purpose: '', keyEvents: '', characters: ['顾晨', '唐晓峰'] },
      ]
    }
    if (channel === 'db:draft-list-all') return []
    throw new Error(`unexpected channel: ${channel}`)
  }) as never)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  vi.restoreAllMocks()
  setActiveProjectSessionContext(null)
  useCharacterStore.setState(originalCharacterState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
})

describe('人物页线性图谱按章节展示出场角色', () => {
  it('从角色卡工具栏直接打开线性图，并在末尾保留尚未写入的下一章节点', async () => {
    await act(async () => {
      root?.render(<CharacterEditor projectKey={PROJECT_PATH} />)
    })

    await act(async () => page.getByRole('button', { name: '线性图' }).click())
    await vi.waitFor(() => expect(container?.textContent).toContain('第 1 章'))
    expect(container?.textContent).toContain('线性图谱')
    expect(container?.textContent).toContain('第 2 章')
    expect(container?.textContent).toContain('第 3 章 · 尚未写入')
    expect(container?.textContent).toContain('顾晨')
    expect(container?.textContent).toContain('唐晓峰')
    expect(container?.textContent).toContain('尚未出场')
    expect(container?.textContent).toContain('徐立伟')
    const tangChip = [...(container?.querySelectorAll('button') ?? [])]
      .find(button => button.textContent?.includes('唐晓峰'))
    expect(tangChip?.textContent).toBe('唐晓峰')
    expect(tangChip?.getAttribute('data-stance')).toBe('aligned')
    const opposedSupport = [...(container?.querySelectorAll('button') ?? [])]
      .find(button => button.textContent?.includes('高远'))
    expect(opposedSupport?.getAttribute('data-stance')).toBe('opposed')
    const opposedLead = [...(container?.querySelectorAll('button') ?? [])]
      .find(button => button.textContent?.includes('徐立伟'))
    expect(opposedLead?.getAttribute('data-stance')).toBe('opposed')
    expect(container?.querySelector('canvas')).toBeNull()
    expect(container?.querySelector('nav[aria-label="章节导航"]')).not.toBeNull()
  })

  it('点击左侧章节导航后跳到对应章节', async () => {
    await act(async () => {
      root?.render(<CharacterEditor projectKey={PROJECT_PATH} />)
    })

    await act(async () => page.getByRole('button', { name: '线性图' }).click())
    await vi.waitFor(() => expect(container?.textContent).toContain('第 2 章'))
    const chapterNav = container?.querySelector('nav[aria-label="章节导航"]')
    const chapterTwo = [...(chapterNav?.querySelectorAll('button') ?? [])]
      .find(button => button.textContent === '第 2 章')
    if (!chapterTwo) throw new Error('章节导航中未找到第 2 章')
    await act(async () => chapterTwo.click())
    expect(chapterTwo.getAttribute('aria-current')).toBe('true')
    expect(container?.querySelector('#linear-graph-chapter-2')).not.toBeNull()
  })

  it('点击线性图中的人物后弹出角色卡，不离开线性图', async () => {
    await act(async () => {
      root?.render(<CharacterEditor projectKey={PROJECT_PATH} />)
    })

    await act(async () => page.getByRole('button', { name: '线性图' }).click())
    await vi.waitFor(() => expect(container?.textContent).toContain('唐晓峰'))
    const tang = [...(container?.querySelectorAll('button') ?? [])]
      .find(button => button.textContent?.includes('唐晓峰'))
    if (!tang) throw new Error('线性图中未找到唐晓峰')
    await act(async () => tang.click())
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(page.getByRole('dialog').element().textContent).toContain('唐晓峰')
    expect(page.getByRole('dialog').element().textContent).toContain('把顾晨的技术做成生意')
    expect(page.getByRole('dialog').element().textContent).not.toContain('创业合伙人')
    expect(container?.textContent).toContain('第 1 章')
    expect(container?.textContent).not.toContain('唐晓峰 — 编辑档案')
    expect(useCharacterStore.getState().selectedName).toBe('顾晨')
  })
})
