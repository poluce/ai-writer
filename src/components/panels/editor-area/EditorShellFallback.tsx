import { PenTool } from 'lucide-react'

import CharacterEditor from '../../editor/CharacterEditor'
import KnowledgeOverview from '../../pages/KnowledgeOverview'
import { useI18n } from '../../i18n/use-i18n'
import { OpenProjectFirstPage } from '../OpenProjectFirstPage'
import type { EditorAreaShellView } from './editor-area-routes'

export type EditorShellFallbackView = Exclude<EditorAreaShellView, { kind: 'tabs' }>

/**
 * 未进入 Tab 工作区时的外壳视图：
 * 未打开项目的启动页/工作区空态、角色管理固定页、知识库固定页，以及有项目但无 Tab 的引导空态。
 */
export function EditorShellFallback({ view }: { view: EditorShellFallbackView }) {
  const { text } = useI18n()

  // 未打开项目时：项目工作区给启动页，其它工作区给自己的空态说明。
  if (view.kind === 'open-project') {
    return view.mode === 'workspace'
      ? <OpenProjectFirstPage mode="workspace" title={text(view.title[0], view.title[1])} />
      : <OpenProjectFirstPage mode="launcher" />
  }

  // 侧栏为「角色管理」时，中间区域固定展示角色编辑器（跳过 Tab 系统）。
  if (view.kind === 'characters') {
    return (
      <div
        className="skin-workspace-page w-full h-full flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--color-editor-bg)' }}
      >
        <CharacterEditor projectKey={view.projectKey} />
      </div>
    )
  }

  // 侧栏为「知识库」时，中间区域固定展示向量数据库查询界面（跳过 Tab 系统）。
  if (view.kind === 'knowledge') {
    return <KnowledgeOverview />
  }

  // 有项目但没有打开的 Tab。
  return (
    <div
      className="skin-workspace-page w-full h-full flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--color-editor-bg)' }}
    >
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center opacity-40">
          <PenTool size={36} style={{ color: 'var(--color-text-muted)', opacity: 0.5, display: 'block', margin: '0 auto 12px' }} />
          <span className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            {text('在左侧项目树中单击文件开始编辑', 'Select a file in the project tree to start editing.')}
          </span>
        </div>
      </div>
    </div>
  )
}
