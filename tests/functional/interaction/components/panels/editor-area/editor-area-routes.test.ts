import { describe, expect, it } from 'vitest'

import {
  DRAFT_URI_PREFIX,
  EMPTY_WORKSPACE_TITLES,
  MANUSCRIPT_URI_PREFIX,
  RECOVERY_URI_PREFIX,
  resolveEditorAreaShellView,
  resolveEditorTabContentRoute,
  resolveRevisionMergeView,
} from '../../../../../../src/components/panels/editor-area/editor-area-routes'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'
import type { LeftRailItem } from '../../../../../../src/stores/layout-store'

const projectPath = 'C:\\novels\\route-check'
const otherProjectPath = 'C:\\novels\\other'
const project = { path: projectPath }
const physicalChapterPath = `${projectPath}\\manuscript\\chapter_1.md`

function makeTab(overrides: Partial<EditorTab> & Pick<EditorTab, 'type'>): EditorTab {
  return {
    id: 'tab-1',
    name: '文件',
    projectKey: projectPath,
    ...overrides,
  }
}

function chapterTab(overrides: Partial<EditorTab> = {}): EditorTab {
  return makeTab({
    type: 'chapter',
    id: 'chapter-1',
    name: '第1章',
    filePath: physicalChapterPath,
    content: '正文',
    ...overrides,
  })
}

describe('resolveEditorAreaShellView', () => {
  it('maps known workspace rail items to their titled empty state when no project is open', () => {
    const expected: Array<[LeftRailItem, readonly [string, string]]> = [
      ['blueprint', ['章节细纲', 'Chapter briefs']],
      ['characters', ['角色', 'Cast']],
      ['world', ['故事架构', 'Story architecture']],
      ['plot-tree', ['剧情总览', 'Plot overview']],
      ['knowledge', ['知识库', 'Knowledge base']],
    ]

    expect(Object.keys(EMPTY_WORKSPACE_TITLES)).toEqual(expected.map(([railItem]) => railItem))
    for (const [railItem, title] of expected) {
      expect(resolveEditorAreaShellView({
        project: null,
        sidebarView: 'project',
        activeRailItem: railItem,
        tabCount: 0,
      })).toEqual({ kind: 'open-project', mode: 'workspace', title })
    }
  })

  it('falls back to the launcher for non-workspace rail items and when no tabs exist without a project', () => {
    for (const railItem of ['project', 'synopsis', 'settings', 'tasks', 'log', 'models'] as const) {
      expect(resolveEditorAreaShellView({
        project: undefined,
        sidebarView: 'project',
        activeRailItem: railItem,
        tabCount: 2,
      })).toEqual({ kind: 'open-project', mode: 'launcher' })
    }

    // 没有项目时先看工作区空态表，而不是角色/知识库侧栏固定页。
    expect(resolveEditorAreaShellView({
      project: null,
      sidebarView: 'characters',
      activeRailItem: 'project',
      tabCount: 0,
    })).toEqual({ kind: 'open-project', mode: 'launcher' })
    expect(resolveEditorAreaShellView({
      project: null,
      sidebarView: 'knowledge',
      activeRailItem: 'characters',
      tabCount: 0,
    })).toEqual({ kind: 'open-project', mode: 'workspace', title: ['角色', 'Cast'] })
  })

  it('gives the fixed characters and knowledge views precedence over tabs once a project is open', () => {
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'characters',
      activeRailItem: 'project',
      tabCount: 0,
    })).toEqual({ kind: 'characters', projectKey: projectPath })
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'characters',
      activeRailItem: 'knowledge',
      tabCount: 4,
    })).toEqual({ kind: 'characters', projectKey: projectPath })
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'knowledge',
      activeRailItem: 'world',
      tabCount: 3,
    })).toEqual({ kind: 'knowledge' })
  })

  it('distinguishes the no-tabs guidance from the tab workspace and ignores unrelated rail items', () => {
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'project',
      activeRailItem: 'knowledge',
      tabCount: 0,
    })).toEqual({ kind: 'empty-tabs' })
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'project',
      activeRailItem: 'project',
      tabCount: 1,
    })).toEqual({ kind: 'tabs' })
    // 只有角色/知识库侧栏会跳过 Tab 系统；设置等其它侧栏仍按 Tab 数量决定。
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'settings',
      activeRailItem: 'project',
      tabCount: 0,
    })).toEqual({ kind: 'empty-tabs' })
    expect(resolveEditorAreaShellView({
      project,
      sidebarView: 'settings',
      activeRailItem: 'project',
      tabCount: 2,
    })).toEqual({ kind: 'tabs' })
  })

  it('treats an open project object as authoritative even when its path is empty', () => {
    const emptyPathProject = { path: '' }
    expect(resolveEditorAreaShellView({
      project: emptyPathProject,
      sidebarView: 'project',
      activeRailItem: 'knowledge',
      tabCount: 0,
    })).toEqual({ kind: 'empty-tabs' })
    expect(resolveEditorAreaShellView({
      project: emptyPathProject,
      sidebarView: 'characters',
      activeRailItem: 'project',
      tabCount: 0,
    })).toEqual({ kind: 'characters', projectKey: '' })
  })
})

describe('resolveEditorTabContentRoute — chapter tabs', () => {
  it('routes draft and manuscript pseudo files of the current project to DraftEditor', () => {
    for (const filePath of [
      `${DRAFT_URI_PREFIX}12`,
      `${MANUSCRIPT_URI_PREFIX}chapter_1.md`,
    ]) {
      const tab = chapterTab({ filePath, content: undefined })
      expect(resolveEditorTabContentRoute(tab, projectPath)).toEqual({
        kind: 'draft-chapter',
        tabId: 'chapter-1',
        filePath,
        content: '',
        projectKey: projectPath,
      })
    }
  })

  it('routes recovery candidates of the current project to the recovery prose wrapper', () => {
    const tab = chapterTab({ filePath: `${RECOVERY_URI_PREFIX}candidate-1`, content: '候选正文' })
    expect(resolveEditorTabContentRoute(tab, projectPath)).toEqual({
      kind: 'recovery-chapter',
      tab,
      projectKey: projectPath,
    })
  })

  it('routes physical chapter files and path-less chapter tabs to the physical prose wrapper', () => {
    const physical = chapterTab()
    expect(resolveEditorTabContentRoute(physical, projectPath)).toEqual({
      kind: 'physical-chapter',
      tab: physical,
      projectKey: projectPath,
    })
    expect(resolveEditorTabContentRoute(chapterTab({ filePath: undefined }), projectPath)).toMatchObject({
      kind: 'physical-chapter',
      projectKey: projectPath,
    })
  })

  it('matches only exact pseudo-URI prefixes rather than similarly named paths', () => {
    for (const filePath of [
      'vela://drafting/12',
      'vela://manuscripts/chapter_1.md',
      'vela://recovery',
      'vela://draft',
    ]) {
      expect(resolveEditorTabContentRoute(chapterTab({ filePath }), projectPath)).toMatchObject({
        kind: 'physical-chapter',
      })
    }
    expect(resolveEditorTabContentRoute(chapterTab({ filePath: `${DRAFT_URI_PREFIX}` }), projectPath))
      .toMatchObject({ kind: 'draft-chapter', filePath: DRAFT_URI_PREFIX })
    expect(resolveEditorTabContentRoute(chapterTab({ filePath: `${RECOVERY_URI_PREFIX}` }), projectPath))
      .toMatchObject({ kind: 'recovery-chapter' })
  })

  it('hides chapter tabs owned by another project or missing a project key', () => {
    for (const projectKey of [otherProjectPath, undefined, '']) {
      for (const filePath of [
        `${DRAFT_URI_PREFIX}12`,
        `${MANUSCRIPT_URI_PREFIX}chapter_1.md`,
        `${RECOVERY_URI_PREFIX}candidate-1`,
        physicalChapterPath,
        undefined,
      ]) {
        expect(resolveEditorTabContentRoute(chapterTab({ projectKey, filePath }), projectPath))
          .toEqual({ kind: 'none' })
      }
    }
  })
})

describe('resolveEditorTabContentRoute — other tab types', () => {
  it('routes config tabs by truthy projectKey and world maps by the current project', () => {
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'config', id: 'config:1', projectKey: projectPath }),
      projectPath,
    )).toEqual({ kind: 'config', tabId: 'config:1', projectKey: projectPath })
    // 配置和角色等编辑器仅要求存在 projectKey，不要求等于当前项目路径。
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'config', id: 'config:other', projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'config', tabId: 'config:other', projectKey: otherProjectPath })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'config', projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })

    const map = makeTab({ type: 'world-map', id: 'world-map:1' })
    expect(resolveEditorTabContentRoute(map, projectPath)).toEqual({
      kind: 'world-map',
      tabId: 'world-map:1',
      projectKey: projectPath,
    })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'world-map', projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'none' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'world-map', projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
  })

  it('routes project files only when the tab belongs to the current project', () => {
    const filePath = `${projectPath}\\notes.md`
    expect(resolveEditorTabContentRoute(
      makeTab({
        type: 'project-file',
        id: filePath,
        filePath,
        content: '资料',
        savedContent: '资料',
      }),
      projectPath,
    )).toEqual({
      kind: 'project-file',
      tabId: filePath,
      filePath,
      projectKey: projectPath,
      content: '资料',
      savedContent: '资料',
    })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'project-file', filePath, projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'none' })
  })

  it('routes outline tabs without project scoping and falls back to a loading placeholder', () => {
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'outline', projectKey: undefined, content: '大纲正文' }),
      projectPath,
    )).toEqual({ kind: 'outline', content: '大纲正文' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'outline', projectKey: otherProjectPath, content: undefined }),
      projectPath,
    )).toEqual({ kind: 'outline', content: '' })
  })

  it('routes projectKey-scoped editors and preserves chapter number for chapter cards', () => {
    for (const type of ['character', 'world-building', 'synopsis'] as const) {
      const tab = makeTab({ type, id: `${type}:1` })
      expect(resolveEditorTabContentRoute(tab, projectPath)).toEqual({
        kind: type === 'character' ? 'character' : type === 'world-building' ? 'world-building' : 'synopsis',
        tabId: `${type}:1`,
        projectKey: projectPath,
      })
      expect(resolveEditorTabContentRoute(
        makeTab({ type, id: 'other', projectKey: otherProjectPath }),
        projectPath,
      )).toMatchObject({ kind: type, projectKey: otherProjectPath })
      expect(resolveEditorTabContentRoute(
        makeTab({ type, projectKey: undefined }),
        projectPath,
      )).toEqual({ kind: 'none' })
    }

    const card = makeTab({ type: 'chapter-card', id: 'card:1', chapterNumber: 3 })
    expect(resolveEditorTabContentRoute(card, projectPath)).toEqual({
      kind: 'chapter-card',
      tabId: 'card:1',
      projectKey: projectPath,
      initialChapterNumber: 3,
    })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'chapter-card', projectKey: undefined, chapterNumber: 1 }),
      projectPath,
    )).toEqual({ kind: 'none' })
    // 0 是有效章节号，不能因 falsy 丢失。
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'chapter-card', chapterNumber: 0 }),
      projectPath,
    )).toMatchObject({ kind: 'chapter-card', initialChapterNumber: 0 })
  })

  it('routes narrative threads only for the current project with the requested initial view', () => {
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'narrative-thread', id: 'thread:1' }),
      projectPath,
    )).toEqual({
      kind: 'narrative-thread',
      tabId: 'thread:1',
      projectKey: projectPath,
      initialView: 'plans',
      viewRequest: undefined,
    })
    expect(resolveEditorTabContentRoute(
      makeTab({
        type: 'narrative-thread',
        id: 'thread:2',
        narrativeThreadView: 'plot-tree',
        narrativeThreadViewRequest: 4,
      }),
      projectPath,
    )).toEqual({
      kind: 'narrative-thread',
      tabId: 'thread:2',
      projectKey: projectPath,
      initialView: 'plot-tree',
      viewRequest: 4,
    })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'narrative-thread', projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'none' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'narrative-thread', projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
  })

  it('只有同时提供文件路径和项目标识时才路由到架构文件，并给出当前内容和已保存内容', () => {
    const archPath = `${projectPath}\\.vela\\arch\\premise.md`
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', id: 'arch:1', filePath: archPath, content: undefined, savedContent: undefined }),
      projectPath,
    )).toEqual({
      kind: 'arch-file',
      tabId: 'arch:1',
      filePath: archPath,
      projectKey: projectPath,
      content: '',
      savedContent: '',
    })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', id: 'arch:2', filePath: archPath, content: '新内容', savedContent: '已存内容' }),
      projectPath,
    )).toMatchObject({ kind: 'arch-file', content: '新内容', savedContent: '已存内容' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', id: 'arch:3', filePath: archPath, content: '新内容', savedContent: undefined }),
      projectPath,
    )).toMatchObject({ kind: 'arch-file', content: '新内容', savedContent: '新内容' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', id: 'arch:4', filePath: archPath, content: undefined, savedContent: '已存内容' }),
      projectPath,
    )).toMatchObject({ kind: 'arch-file', content: '', savedContent: '已存内容' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', filePath: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', filePath: archPath, projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
    // 架构文件同角色编辑器：projectKey 存在即可，不要求等于当前项目。
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'arch-file', id: 'arch:other', filePath: archPath, projectKey: otherProjectPath }),
      projectPath,
    )).toMatchObject({ kind: 'arch-file', projectKey: otherProjectPath })
  })

  it('routes version history only for the current project', () => {
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'version-history', projectKey: projectPath }),
      projectPath,
    )).toEqual({ kind: 'version-history', projectKey: projectPath })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'version-history', projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'none' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'version-history', projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
  })

  it('routes review reports only when the current project owns a non-empty report', () => {
    const report = makeTab({
      type: 'review-report',
      id: 'review:1',
      content: '审稿报告',
      filePath: 'vela://draft/12',
      chapterNumber: 3,
      chapterDir: `${projectPath}\\drafts\\ch003`,
      reviewId: 7,
    })
    expect(resolveEditorTabContentRoute(report, projectPath)).toEqual({
      kind: 'review-report',
      reportText: '审稿报告',
      draftPath: 'vela://draft/12',
      chapterNumber: 3,
      chapterDir: `${projectPath}\\drafts\\ch003`,
      reviewId: 7,
      projectKey: projectPath,
    })
    for (const content of [undefined, '']) {
      expect(resolveEditorTabContentRoute(
        makeTab({ type: 'review-report', content }),
        projectPath,
      )).toEqual({ kind: 'none' })
    }
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'review-report', content: '审稿报告', projectKey: otherProjectPath }),
      projectPath,
    )).toEqual({ kind: 'none' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'review-report', content: '审稿报告', projectKey: undefined }),
      projectPath,
    )).toEqual({ kind: 'none' })
  })

  it('classifies diff tabs as the modal merge route regardless of payload validity', () => {
    expect(resolveEditorTabContentRoute(makeTab({ type: 'diff', content: '修订' }), projectPath))
      .toEqual({ kind: 'diff' })
    expect(resolveEditorTabContentRoute(
      makeTab({ type: 'diff', projectKey: otherProjectPath, originalContent: undefined, content: undefined }),
      projectPath,
    )).toEqual({ kind: 'diff' })
    expect(resolveEditorTabContentRoute(undefined, projectPath)).toEqual({ kind: 'none' })
  })
})

describe('resolveRevisionMergeView', () => {
  const diffTab = makeTab({
    type: 'diff',
    id: 'diff:1',
    name: '修稿合并',
    projectKey: projectPath,
    originalContent: '原文',
    content: '修订稿',
    chapterDir: `${projectPath}\\drafts\\ch003`,
    filePath: 'vela://draft/12',
    revisionPath: `${projectPath}\\revisions\\rev1.md`,
    chapterNumber: 3,
  })

  it('returns the merge view only for a current-project diff tab with both contents', () => {
    expect(resolveRevisionMergeView(diffTab, projectPath)).toEqual({
      tab: diffTab,
      tabId: 'diff:1',
      name: '修稿合并',
      projectKey: projectPath,
      originalContent: '原文',
      content: '修订稿',
    })
  })

  it('rejects missing original or modified content, foreign projects, and non-diff tabs', () => {
    const withoutOriginal = [undefined, '']
    for (const originalContent of withoutOriginal) {
      expect(resolveRevisionMergeView({ ...diffTab, originalContent }, projectPath)).toBeNull()
    }
    for (const content of [undefined, '']) {
      expect(resolveRevisionMergeView({ ...diffTab, content }, projectPath)).toBeNull()
    }
    expect(resolveRevisionMergeView({ ...diffTab, projectKey: otherProjectPath }, projectPath)).toBeNull()
    expect(resolveRevisionMergeView({ ...diffTab, projectKey: undefined }, projectPath)).toBeNull()
    expect(resolveRevisionMergeView(makeTab({ type: 'chapter', originalContent: '原文', content: '修订稿' }), projectPath))
      .toBeNull()
    expect(resolveRevisionMergeView(undefined, projectPath)).toBeNull()
  })
})
