import { useMemo, useState, type DragEvent } from 'react'
import { ChevronDown, ChevronRight, FilePlus, FileText, Folder, FolderInput, FolderPlus, Pencil, Trash2 } from 'lucide-react'

import type { FileNode } from '../../../shared/ipc-channels'
import { isProjectAgentsFilePath } from '../../../shared/project-agents-file'
import { isProjectCompactFilePath } from '../../../shared/project-compact-file'
import { joinProjectPath, projectFileNameError } from '../../../shared/project-file-name'
import { isProjectInformationProjectionPath } from '../../../shared/project-information-projection'
import { fsCheckExistsWithSession, fsDeleteWithSession, fsImportDroppedFilesWithSession, fsImportFilesWithSession, fsMkdirWithSession, fsRenameWithSession, fsWriteFileWithSession } from '../../../services/clients/file-client'
import { useProjectStore } from '../../../stores/project-store'
import { captureProjectSession, isProjectSessionCurrent } from '../../project-session-gate'
import { confirm } from '../../ui/Confirm'
import { Button } from '../../ui/Button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ui/Dialog'
import { Input } from '../../ui/Input'
import { toast } from '../../ui/Toast'
import { useI18n } from '../../i18n/use-i18n'
import { HoverTip } from '../../ui/HoverTip'
import { showSidebarMenu } from './sidebar-menu'
import { openProjectFile } from './sidebar-file-openers'

type NameDialogState =
  | { kind: 'create-file'; parentPath: string }
  | { kind: 'create-folder'; parentPath: string }
  | { kind: 'rename'; node: FileNode }

export default function ProjectFilesGroup({
  open,
  onToggle,
}: {
  open: boolean
  onToggle: () => void
}) {
  const { text } = useI18n()
  const currentProject = useProjectStore(s => s.currentProject)
  const fileTree = useProjectStore(s => s.fileTree)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [dialog, setDialog] = useState<NameDialogState | null>(null)
  const [draftName, setDraftName] = useState('')

  const projectPath = currentProject?.path ?? ''
  const visibleTree = useMemo(() => fileTree, [fileTree])

  if (!currentProject) return null

  const refresh = async () => {
    await useProjectStore.getState().refreshFileTree(projectPath)
  }

  const openNameDialog = (next: NameDialogState, initial = '') => {
    setDraftName(initial)
    setDialog(next)
  }

  const submitName = async () => {
    if (!dialog) return
    const error = projectFileNameError(draftName)
    if (error === 'empty') {
      toast.error(text('名称不能为空', 'The name cannot be empty'))
      return
    }
    if (error === 'hidden') {
      toast.error(text('不能使用隐藏名称', 'Hidden names are not allowed'))
      return
    }
    if (error === 'invalid') {
      toast.error(text('名称包含无效字符', 'The name contains invalid characters'))
      return
    }

    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    const name = draftName.trim()

    try {
      if (dialog.kind === 'create-file') {
        const target = joinProjectPath(dialog.parentPath, name)
        if (await fsCheckExistsWithSession(projectSession, target, projectSession.projectPath)) {
          throw new Error(text('目标名称已存在', 'The destination name already exists'))
        }
        const result = await fsWriteFileWithSession(projectSession, target, '', projectSession.projectPath)
        if (!result.success) throw new Error(result.error ?? text('无法创建文件', 'Could not create the file'))
      } else if (dialog.kind === 'create-folder') {
        const target = joinProjectPath(dialog.parentPath, name)
        if (await fsCheckExistsWithSession(projectSession, target, projectSession.projectPath)) {
          throw new Error(text('目标名称已存在', 'The destination name already exists'))
        }
        const result = await fsMkdirWithSession(projectSession, target, projectSession.projectPath)
        if (!result.success) throw new Error(result.error ?? text('无法创建文件夹', 'Could not create the folder'))
      } else {
        const parent = dialog.node.path.slice(0, dialog.node.path.length - dialog.node.name.length).replace(/[\\/]+$/, '')
        const target = joinProjectPath(parent || projectPath, name)
        if (target !== dialog.node.path) {
          const result = await fsRenameWithSession(projectSession, dialog.node.path, target, projectSession.projectPath)
          if (!result.success) throw new Error(result.error ?? text('无法重命名', 'Could not rename'))
        }
      }
      if (!isProjectSessionCurrent(projectSession)) return
      setDialog(null)
      await refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : text('文件操作失败', 'The file operation failed'))
    }
  }

  const reportImportResult = async (
    projectSession: NonNullable<ReturnType<typeof captureProjectSession>>,
    result: { success: boolean; imported?: string[]; skipped?: string[]; error?: string },
  ) => {
    if (!isProjectSessionCurrent(projectSession)) return
    if (!result.success) {
      toast.error(result.error ?? text('无法导入文件', 'Could not import files'))
      return
    }
    await refresh()
    const importedCount = result.imported?.length ?? 0
    const skippedCount = result.skipped?.length ?? 0
    if (importedCount === 0 && skippedCount > 0) {
      toast.error(text('没有导入文件，目标中已有同名文件或名称不可用', 'No files were imported because the names already exist or are not allowed'))
      return
    }
    if (skippedCount > 0) {
      toast.success(text(`已导入 ${importedCount} 个文件，跳过 ${skippedCount} 个`, `Imported ${importedCount} files and skipped ${skippedCount}`))
      return
    }
    if (importedCount > 0) {
      toast.success(text(`已导入 ${importedCount} 个文件`, `Imported ${importedCount} files`))
    }
  }

  const importFiles = async (targetDir: string) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    const result = await fsImportFilesWithSession(projectSession, targetDir, projectSession.projectPath)
    if (!isProjectSessionCurrent(projectSession)) return
    if (result.canceled) return
    await reportImportResult(projectSession, result)
  }

  const importDroppedFiles = async (targetDir: string, dataTransfer: DataTransfer) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    const dropped = await readDroppedFiles(dataTransfer)
    if (dropped.files.length === 0) {
      toast.error(text('没有可导入的文件', 'There are no files to import'))
      return
    }
    const result = await fsImportDroppedFilesWithSession(
      projectSession,
      targetDir,
      dropped.files,
      projectSession.projectPath,
    )
    await reportImportResult(projectSession, result)
  }

  const deleteNode = async (node: FileNode) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    const ok = await confirm(
      text(
        `确认删除「${node.name}」？${node.isDir ? '\n文件夹内的内容也会一起删除。' : ''}`,
        `Delete “${node.name}”?${node.isDir ? '\nEverything inside the folder will also be deleted.' : ''}`,
      ),
      {
        title: text('删除项目文件', 'Delete project file'),
        confirmText: text('删除', 'Delete'),
        danger: true,
      },
    )
    if (!ok || !isProjectSessionCurrent(projectSession)) return
    const result = await fsDeleteWithSession(projectSession, node.path, projectSession.projectPath)
    if (!isProjectSessionCurrent(projectSession)) return
    if (!result.success) {
      toast.error(result.error ?? text('无法删除', 'Could not delete'))
      return
    }
    await refresh()
  }

  return (
    <section
      className={`flex min-h-0 flex-col border-t border-[var(--color-border)] ${open ? 'flex-1' : 'flex-none'}`}
      onDragOver={allowFileDrop}
      onDrop={(event) => {
        event.preventDefault()
        void importDroppedFiles(projectPath, event.dataTransfer)
      }}
    >
      <div
        className="sidebar-section-header"
        onContextMenu={event => showSidebarMenu([
          {
            key: 'new-file',
            label: text('新建文件', 'New file'),
            icon: <FilePlus size={13} />,
            onClick: () => openNameDialog({ kind: 'create-file', parentPath: projectPath }),
          },
          {
            key: 'new-folder',
            label: text('新建文件夹', 'New folder'),
            icon: <FolderPlus size={13} />,
            onClick: () => openNameDialog({ kind: 'create-folder', parentPath: projectPath }),
          },
          {
            key: 'import',
            label: text('导入文件', 'Import files'),
            icon: <FolderInput size={13} />,
            onClick: () => void importFiles(projectPath),
          },
        ], event)}
      >
        <button
          type="button"
          className="sidebar-section-header-toggle"
          onClick={onToggle}
          aria-expanded={open}
          data-ui-target="project.files"
        >
          {open
            ? <ChevronDown size={12} />
            : <ChevronRight size={12} />}
          <span>{text('文件', 'Files')}</span>
        </button>
        <span className="ml-auto flex items-center gap-0.5">
          <HoverTip content={text('新建文件', 'New file')}>
          <button
            type="button"
            className="rounded p-0.5 hover:bg-[var(--color-hover)]"
            aria-label={text('新建文件', 'New file')}
            onClick={() => openNameDialog({ kind: 'create-file', parentPath: projectPath })}
          >
            <FilePlus size={12} />
          </button>
          </HoverTip>
          <HoverTip content={text('新建文件夹', 'New folder')}>
          <button
            type="button"
            className="rounded p-0.5 hover:bg-[var(--color-hover)]"
            aria-label={text('新建文件夹', 'New folder')}
            onClick={() => openNameDialog({ kind: 'create-folder', parentPath: projectPath })}
          >
            <FolderPlus size={12} />
          </button>
          </HoverTip>
          <HoverTip content={text('导入文件', 'Import files')}>
          <button
            type="button"
            className="rounded p-0.5 hover:bg-[var(--color-hover)]"
            aria-label={text('导入文件', 'Import files')}
            onClick={() => void importFiles(projectPath)}
          >
            <FolderInput size={12} />
          </button>
          </HoverTip>
        </span>
      </div>

      {open && (
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {visibleTree.length === 0 ? (
          <div className="px-6 py-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {text('项目目录里还没有可显示的文件', 'No visible files in the project folder')}
          </div>
        ) : (
          visibleTree.map(node => (
            <ProjectFileNode
              key={node.path}
              node={node}
              projectPath={projectPath}
              depth={0}
              expanded={expanded}
              onToggle={(path) => setExpanded(current => ({ ...current, [path]: !current[path] }))}
              onRename={(target) => openNameDialog({ kind: 'rename', node: target }, target.name)}
              onDelete={deleteNode}
              onCreateFile={(parentPath) => openNameDialog({ kind: 'create-file', parentPath })}
              onCreateFolder={(parentPath) => openNameDialog({ kind: 'create-folder', parentPath })}
              onImport={(parentPath) => void importFiles(parentPath)}
              onDropFiles={(parentPath, dataTransfer) => void importDroppedFiles(parentPath, dataTransfer)}
            />
          ))
        )}
        </div>
      )}

      <Dialog open={dialog !== null} onOpenChange={(next) => { if (!next) setDialog(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === 'rename'
                ? text('重命名', 'Rename')
                : dialog?.kind === 'create-folder'
                  ? text('新建文件夹', 'New folder')
                  : text('新建文件', 'New file')}
            </DialogTitle>
          </DialogHeader>
          <div className="px-6 py-4">
            <Input
              value={draftName}
              autoFocus
              onChange={event => setDraftName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') void submitName()
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{text('取消', 'Cancel')}</Button>
            <Button onClick={() => void submitName()}>{text('确定', 'OK')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function allowFileDrop(event: DragEvent) {
  if (![...event.dataTransfer.types].includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
}

async function readDroppedFiles(dataTransfer: DataTransfer): Promise<{
  files: Array<{ name: string; content: Uint8Array }>
}> {
  const files: Array<{ name: string; content: Uint8Array }> = []
  const items = [...dataTransfer.items]
  if (items.length > 0) {
    for (const item of items) {
      if (item.kind !== 'file') continue
      const entry = item.webkitGetAsEntry?.()
      if (entry?.isDirectory) continue
      const file = item.getAsFile()
      if (!file) continue
      files.push({
        name: file.name,
        content: new Uint8Array(await file.arrayBuffer()),
      })
    }
    return { files }
  }
  for (const file of [...dataTransfer.files]) {
    files.push({
      name: file.name,
      content: new Uint8Array(await file.arrayBuffer()),
    })
  }
  return { files }
}

function projectRootDocumentTip(
  projectPath: string,
  node: FileNode,
  text: (zhCN: string, enUS: string) => string,
): string | null {
  if (node.isDir) return null
  if (isProjectInformationProjectionPath(projectPath, node.path)) {
    return text('只读，内容来自作品设定', 'Read-only. Content comes from novel settings')
  }
  if (isProjectAgentsFilePath(projectPath, node.path)) {
    return text('可改写，本项目给助手的规则', 'Editable. Rules for assistants in this project')
  }
  if (isProjectCompactFilePath(projectPath, node.path)) {
    return text('可改写，压缩对话时会参考这里的说明', 'Editable. Extra instructions used when compacting the conversation')
  }
  return null
}

function ProjectFileNode({
  node,
  projectPath,
  depth,
  expanded,
  onToggle,
  onRename,
  onDelete,
  onCreateFile,
  onCreateFolder,
  onImport,
  onDropFiles,
}: {
  node: FileNode
  projectPath: string
  depth: number
  expanded: Record<string, boolean>
  onToggle: (path: string) => void
  onRename: (node: FileNode) => void
  onDelete: (node: FileNode) => void
  onCreateFile: (parentPath: string) => void
  onCreateFolder: (parentPath: string) => void
  onImport: (parentPath: string) => void
  onDropFiles: (parentPath: string, dataTransfer: DataTransfer) => void
}) {
  const { text } = useI18n()
  const isOpen = expanded[node.path] ?? false
  const tip = projectRootDocumentTip(projectPath, node, text)

  const row = (
    <div
      className="tree-item gap-1.5 cursor-pointer select-none"
      style={{ paddingLeft: 8 + depth * 12 }}
      onClick={() => {
        if (node.isDir) onToggle(node.path)
        else void openProjectFile(node.path, node.name)
      }}
      onDragOver={allowFileDrop}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        const targetDir = node.isDir
          ? node.path
          : node.path.slice(0, node.path.length - node.name.length).replace(/[\\/]+$/, '')
        onDropFiles(targetDir, event.dataTransfer)
      }}
      onContextMenu={event => showSidebarMenu([
        ...(node.isDir ? [
          {
            key: 'new-file',
            label: text('新建文件', 'New file'),
            icon: <FilePlus size={13} />,
            onClick: () => onCreateFile(node.path),
          },
          {
            key: 'new-folder',
            label: text('新建文件夹', 'New folder'),
            icon: <FolderPlus size={13} />,
            onClick: () => onCreateFolder(node.path),
          },
          {
            key: 'import',
            label: text('导入文件', 'Import files'),
            icon: <FolderInput size={13} />,
            onClick: () => onImport(node.path),
          },
          { key: 'div-create', type: 'divider' as const },
        ] : [
          {
            key: 'open',
            label: text('打开文件', 'Open file'),
            icon: <FileText size={13} />,
            onClick: () => void openProjectFile(node.path, node.name),
          },
          { key: 'div-open', type: 'divider' as const },
        ]),
        {
          key: 'rename',
          label: text('重命名', 'Rename'),
          icon: <Pencil size={13} />,
          onClick: () => onRename(node),
        },
        {
          key: 'delete',
          label: text('删除', 'Delete'),
          icon: <Trash2 size={13} />,
          danger: true,
          onClick: () => void onDelete(node),
        },
      ], event)}
    >
      {node.isDir ? (
        isOpen
          ? <ChevronDown size={12} style={{ color: 'var(--color-text-muted)' }} />
          : <ChevronRight size={12} style={{ color: 'var(--color-text-muted)' }} />
      ) : (
        <span style={{ width: 12 }} />
      )}
      {node.isDir
        ? <Folder size={13} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
        : <FileText size={13} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />}
      <span className="text-sm flex-1 truncate" style={{ color: 'var(--color-text)' }}>{node.name}</span>
    </div>
  )

  return (
    <div>
      {tip ? <HoverTip content={tip}>{row}</HoverTip> : row}
      {node.isDir && isOpen && (node.children ?? []).map(child => (
        <ProjectFileNode
          key={child.path}
          node={child}
          projectPath={projectPath}
          depth={depth + 1}
          expanded={expanded}
          onToggle={onToggle}
          onRename={onRename}
          onDelete={onDelete}
          onCreateFile={onCreateFile}
          onCreateFolder={onCreateFolder}
          onImport={onImport}
          onDropFiles={onDropFiles}
        />
      ))}
    </div>
  )
}
