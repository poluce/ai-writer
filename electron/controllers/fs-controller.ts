import { dialog, ipcMain } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { FileNode, type FileWriteCommitState, type ProjectSessionContext } from '../../src/shared/ipc-channels'
import { isProjectSessionContext } from '../../src/shared/project-session-context'
import { getActiveProjectPath } from '../database-lifecycle'
import { projectAccess } from '../services/project-access'
import { mainText } from '../i18n'
import {
  assertProjectFilePath,
  assertRequiredExpectedProjectPath,
} from '../utils/project-context'
import {
  createSecureFileCapability,
  atomicWriteFailureCommitState,
  windowsSafeFileSystem,
  type SecureFileCapability,
  type WindowsSafeFileSystem,
} from '../security/windows-safe-file-system'
import { childFileCapability } from '../security/file-capability'
import { projectFileNameError } from '../../src/shared/project-file-name'
import { isProjectInformationProjectionPath } from '../../src/shared/project-information-projection'
import {
  assertNotProjectInformationProjection,
  recordWatchedFileChange,
  recordWatchedRename,
} from '../services/project-file-watch'

function assertProjectFileOperation(
  context: ProjectSessionContext,
  filePath: string,
  expectedProjectPath: string,
  mode: 'existing' | 'writable',
): SecureFileCapability {
  // 每次真正触碰文件系统前都以调用时冻结的完整租约重新认证。不能只比较
  // 路径：同一路径重新打开会得到新 lease，旧请求必须在 mutex 中失败。
  const active = projectAccess.assertCurrentProjectContext(context, getActiveProjectPath())
  assertRequiredExpectedProjectPath(active.rootPath, expectedProjectPath)
  assertProjectFilePath(filePath, active.rootPath, mode)
  return createSecureFileCapability(active.rootPath, filePath)
}

// 全局文件操作锁（按文件绝对路径分配 Mutex 队列）
const fileMutexMap = new Map<string, Promise<void>>()

type ProjectFilesystemHandler<Args extends unknown[] = unknown[]> = (
  event: unknown,
  context: ProjectSessionContext,
  ...args: Args
) => unknown

function text(zhCNText: string, enUSText: string): string {
  // This controller also runs in isolated IPC tests where Electron's `app`
  // singleton is intentionally absent. The persisted locale remains the
  // source of truth for both production and tests.
  return mainText(undefined, zhCNText, enUSText)
}

function isMissingFileError(error: unknown): boolean {
  let code: unknown
  if (typeof error === 'object' && error !== null && 'code' in error) {
    code = error.code
  }
  const message = error instanceof Error ? error.message : ''
  return code === 'ENOENT'
    || code === 'SECURE_FS_NOT_FOUND'
    || message === 'SECURE_FS_NOT_FOUND'
}

/** Do not expose filesystem paths or raw Node errors across the IPC boundary. */
function projectFilesystemFailure(
  channel: string,
  error: unknown,
  commitState: FileWriteCommitState = 'not_committed',
): unknown {
  const internalMessage = error instanceof Error ? error.message : ''
  const projectAccessMessage = () => {
    if (/缺少项目会话上下文/.test(internalMessage)) {
      return text(
        '缺少项目会话上下文，已拒绝操作。',
        'Project session context is missing; the operation was rejected.',
      )
    }
    if (/超出当前项目/.test(internalMessage)) {
      return text(
        '目标超出当前项目范围，已拒绝操作。',
        'The target is outside the current project; the operation was rejected.',
      )
    }
    if (/跨项目读写/.test(internalMessage)) {
      return text(
        '检测到跨项目读写，已拒绝操作。',
        'Cross-project file access was rejected.',
      )
    }
    if (/项目会话已失效|租约已失效/.test(internalMessage)) {
      return text(
        '项目租约已失效，已拒绝操作。',
        'The project lease has expired; the operation was rejected.',
      )
    }
    if (/只读投影|read-only projection/.test(internalMessage)) {
      return internalMessage
    }
    return undefined
  }
  const accessMessage = projectAccessMessage()
  if (channel === 'fs:read-file') {
    const missingFileMessage = isMissingFileError(error)
      ? text(
        '项目文件不存在。请检查文件路径；故事架构保存在项目数据中，请使用 read_architecture 工具读取。',
        'The project file does not exist. Check the file path; story architecture is stored in project data and must be read with the read_architecture tool.',
      )
      : undefined
    return {
      success: false,
      content: '',
      error: accessMessage ?? missingFileMessage ?? text('无法读取项目文件。', 'Could not read the project file.'),
    }
  }
  if (channel === 'fs:read-json') {
    return { success: false, data: null, error: accessMessage ?? text('无法读取项目数据。', 'Could not read the project data.') }
  }
  if (
    channel === 'fs:write-file'
    || channel === 'fs:mkdir'
    || channel === 'fs:rename'
    || channel === 'fs:delete'
    || channel === 'fs:import-files'
    || channel === 'fs:import-dropped-files'
    || channel === 'fs:write-json'
  ) {
    const failure: {
      success: false
      error: string
      commitState?: FileWriteCommitState
    } = {
      success: false,
      error: accessMessage ?? text('无法写入项目文件。', 'Could not write the project file.'),
    }
    if (channel === 'fs:write-file') failure.commitState = commitState
    return failure
  }
  throw error
}

function registerFilesystemHandler<Args extends unknown[]>(
  channel: string,
  handler: ProjectFilesystemHandler<Args>,
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    const candidate = args.at(-1)
    const context = isProjectSessionContext(candidate) ? candidate : undefined
    if (context) args.pop()
    try {
      projectAccess.assertCurrentProjectContext(context, getActiveProjectPath())
      if (!context) {
        throw new Error('缺少项目会话上下文，已拒绝操作')
      }
      return await handler(event, context, ...(args as Args))
    } catch (error) {
      return projectFilesystemFailure(channel, error)
    }
  })
}

/** 互斥锁执行器：确保同一文件的读写完全串行排队 */
async function withFileMutex<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  // Normalize path across OS
  const normalPath = path.resolve(filePath)
  const previousTask = fileMutexMap.get(normalPath) || Promise.resolve()
  
  const currentTask = (async () => {
    try {
      await previousTask
    } catch { /* 前置任务错误不影响后续任务启动 */ }
    return task()
  })()

  // 缓存 stored promise 引用，供 finally 比较用
  const stored = currentTask.then(() => {}).catch(() => {})
  fileMutexMap.set(normalPath, stored)
  
  try {
    return await currentTask
  } finally {
    // 垃圾回收防御：如果当前任务是最后在等待的，则移除记录
    if (fileMutexMap.get(normalPath) === stored) {
      fileMutexMap.delete(normalPath)
    }
  }
}

function parentCapability(capability: SecureFileCapability): SecureFileCapability {
  const parent = path.win32.dirname(capability.relativePath)
  return {
    rootPath: capability.rootPath,
    relativePath: parent === '.' ? '' : parent,
    rootIdentity: capability.rootIdentity,
  }
}

function capabilityDisplayPath(capability: SecureFileCapability): string {
  return capability.relativePath
    ? path.join(capability.rootPath, ...capability.relativePath.split('\\'))
    : capability.rootPath
}

function assertUserProjectEntry(
  context: ProjectSessionContext,
  filePath: string,
  expectedProjectPath: string,
  mode: 'existing' | 'writable',
): SecureFileCapability {
  const capability = assertProjectFileOperation(context, filePath, expectedProjectPath, mode)
  if (!capability.relativePath) {
    throw new Error(text('不能修改项目根目录。', 'The project root cannot be modified.'))
  }
  const segments = capability.relativePath.split(/[\\/]+/).filter(Boolean)
  if (segments.some(segment => segment.startsWith('.'))) {
    throw new Error(text('不能修改隐藏的应用目录或文件。', 'Hidden application directories and files cannot be modified.'))
  }
  return capability
}

async function removeProjectEntry(
  fileSystem: WindowsSafeFileSystem,
  capability: SecureFileCapability,
): Promise<void> {
  let entries: Awaited<ReturnType<WindowsSafeFileSystem['listDirectory']>> | null = null
  try {
    entries = await fileSystem.listDirectory(capability)
  } catch {
    entries = null
  }
  if (entries) {
    for (const entry of entries) {
      await removeProjectEntry(fileSystem, childFileCapability(capability, entry.name))
    }
  }
  await fileSystem.remove(capability)
}

async function readDirRecursive(
  fileSystem: WindowsSafeFileSystem,
  directory: SecureFileCapability,
): Promise<FileNode[]> {
  const entries = await fileSystem.listDirectory(directory)
  const visibleEntries = entries
    .filter(entry => !entry.name.startsWith('.'))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
  return Promise.all(visibleEntries.map(async (entry) => {
    const child = childFileCapability(directory, entry.name)
    if (entry.isDirectory) {
      return {
        name: entry.name,
        path: capabilityDisplayPath(child),
        isDir: true,
        children: await readDirRecursive(fileSystem, child),
      }
    }
    return { name: entry.name, path: capabilityDisplayPath(child), isDir: false }
  }))
}

export type ImportFilePicker = () => Promise<string[] | null>

async function selectImportFilesWithDialog(): Promise<string[] | null> {
  const result = await dialog.showOpenDialog({
    title: text('导入文件', 'Import files'),
    properties: ['openFile', 'multiSelections'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths
}

function droppedFileBytes(content: unknown): Buffer | null {
  if (content instanceof Uint8Array) return Buffer.from(content)
  if (content instanceof ArrayBuffer) return Buffer.from(content)
  return null
}

function assertImportTarget(
  context: ProjectSessionContext,
  targetDir: string,
  expectedProjectPath: string,
): SecureFileCapability {
  const capability = assertProjectFileOperation(context, targetDir, expectedProjectPath, 'existing')
  const segments = capability.relativePath.split(/[\\/]+/).filter(Boolean)
  if (segments.some(segment => segment.startsWith('.'))) {
    throw new Error(text('不能导入到隐藏的应用目录。', 'Files cannot be imported into a hidden application directory.'))
  }
  return capability
}

export function registerFSController(
  fileSystem: WindowsSafeFileSystem = windowsSafeFileSystem,
  selectImportFiles: ImportFilePicker = selectImportFilesWithDialog,
): void {
  // 所有项目 fs:* 通道统一以当前租约与 canonical 项目根为权限边界。
  const ipcMain = { handle: registerFilesystemHandler }
  // 安全的异步读取
  ipcMain.handle('fs:read-file', async (
    _event,
    context: ProjectSessionContext,
    filePath: string,
    expectedProjectPath: string,
  ) => {
    try {
        assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
        return await withFileMutex(filePath, async () => {
          const target = assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          const content = await fileSystem.readText(target)
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          return { success: true, content }
        })
    } catch (error) {
      return projectFilesystemFailure('fs:read-file', error)
    }
  })

  // 跨平台绝对安全异步写入（防踩空）
  ipcMain.handle('fs:write-file', async (
    _event,
    context: ProjectSessionContext,
    filePath: string,
    content: string,
    expectedProjectPath: string,
  ) => {
    const outcome = { commitState: 'not_committed' as FileWriteCommitState }
    try {
        assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
        assertNotProjectInformationProjection(context.projectPath, filePath)
        return await withFileMutex(filePath, async () => {
          const target = assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          assertNotProjectInformationProjection(context.projectPath, filePath)
          // Both mkdir and replacement operate from the same type of bound
          // directory handle. Revalidate the full lease after each await.
          await fileSystem.mkdir(parentCapability(target))
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          await fileSystem.writeTextAtomically(target, content, () => {
            // The helper has the temp file and parent directory handles open at
            // this exact commit point; an old lease must not replace a file.
            assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          })
          outcome.commitState = 'committed'
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          recordWatchedFileChange(filePath, { projectRoot: context.projectPath })
          return { success: true, commitState: outcome.commitState }
        })
    } catch (error) {
      if (outcome.commitState !== 'committed') {
        outcome.commitState = atomicWriteFailureCommitState(error) ?? 'not_committed'
      }
      return projectFilesystemFailure('fs:write-file', error, outcome.commitState)
    }
  })

  ipcMain.handle('fs:list-dir', async (
    _event,
    context: ProjectSessionContext,
    dirPath: string,
    expectedProjectPath: string,
  ): Promise<FileNode[]> => {
    // 不把生产读取错误伪装成“空目录”；调用方需要区分真实空项目与读取失败。
    const directory = assertProjectFileOperation(context, dirPath, expectedProjectPath, 'existing')
    const tree = await readDirRecursive(fileSystem, directory)
    assertProjectFileOperation(context, dirPath, expectedProjectPath, 'existing')
    return tree
  })

  ipcMain.handle('fs:mkdir', async (
    _event,
    context: ProjectSessionContext,
    dirPath: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertProjectFileOperation(context, dirPath, expectedProjectPath, 'writable')
      return await withFileMutex(dirPath, async () => {
        const directory = assertProjectFileOperation(context, dirPath, expectedProjectPath, 'writable')
        await fileSystem.mkdir(directory)
        assertProjectFileOperation(context, dirPath, expectedProjectPath, 'existing')
        return { success: true }
      })
    } catch {
      return { success: false, error: text('无法创建项目目录。', 'Could not create the project directory.') }
    }
  })

  ipcMain.handle('fs:rename', async (
    _event,
    context: ProjectSessionContext,
    fromPath: string,
    toPath: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertUserProjectEntry(context, fromPath, expectedProjectPath, 'existing')
      assertUserProjectEntry(context, toPath, expectedProjectPath, 'writable')
      assertNotProjectInformationProjection(context.projectPath, fromPath)
      assertNotProjectInformationProjection(context.projectPath, toPath)
      return await withFileMutex(fromPath, async () => {
        const source = assertUserProjectEntry(context, fromPath, expectedProjectPath, 'existing')
        const destination = assertUserProjectEntry(context, toPath, expectedProjectPath, 'writable')
        if (await fileSystem.exists(destination)) {
          return { success: false, error: text('目标名称已存在。', 'The destination name already exists.') }
        }
        await fileSystem.rename(source, destination)
        assertProjectFileOperation(context, toPath, expectedProjectPath, 'existing')
        recordWatchedRename(fromPath, toPath, context.projectPath)
        return { success: true }
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      if (reason.includes('只读投影') || reason.includes('read-only projection')) {
        return { success: false, error: reason }
      }
      return { success: false, error: text('无法重命名项目文件。', 'Could not rename the project file.') }
    }
  })

  ipcMain.handle('fs:delete', async (
    _event,
    context: ProjectSessionContext,
    targetPath: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertUserProjectEntry(context, targetPath, expectedProjectPath, 'existing')
      assertNotProjectInformationProjection(context.projectPath, targetPath)
      return await withFileMutex(targetPath, async () => {
        const target = assertUserProjectEntry(context, targetPath, expectedProjectPath, 'existing')
        await removeProjectEntry(fileSystem, target)
        recordWatchedFileChange(targetPath, { deleted: true, projectRoot: context.projectPath })
        return { success: true }
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      if (reason.includes('只读投影') || reason.includes('read-only projection')) {
        return { success: false, error: reason }
      }
      return { success: false, error: text('无法删除项目文件。', 'Could not delete the project file.') }
    }
  })

  ipcMain.handle('fs:check-exists', async (
    _event,
    context: ProjectSessionContext,
    filePath: string,
    expectedProjectPath: string,
  ) => {
    const target = assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
    const exists = await fileSystem.exists(target)
    assertProjectFileOperation(context, filePath, expectedProjectPath, exists ? 'existing' : 'writable')
    return exists
  })

  ipcMain.handle('fs:import-files', async (
    _event,
    context: ProjectSessionContext,
    targetDir: string,
    expectedProjectPath: string,
  ) => {
    try {
      const target = assertImportTarget(context, targetDir, expectedProjectPath)
      await fileSystem.listDirectory(target)
      const selected = await selectImportFiles()
      if (!selected) return { success: true, canceled: true, imported: [], skipped: [] }

      const imported: string[] = []
      const skipped: string[] = []
      for (const sourcePath of selected) {
        const fileName = path.basename(sourcePath)
        if (projectFileNameError(fileName)) {
          skipped.push(fileName)
          continue
        }
        const destinationPath = path.join(capabilityDisplayPath(target), fileName)
        if (isProjectInformationProjectionPath(context.projectPath, destinationPath)) {
          return {
            success: false,
            error: text(
              '项目信息.md / Project Information.md 是项目事实的只读投影，不能通过导入覆盖。请到《作品设定》修改这些事实。',
              'Project Information.md / 项目信息.md is a read-only projection of project facts and cannot be overwritten by import. Edit those facts in Novel Settings.',
            ),
          }
        }
        const destination = assertProjectFileOperation(context, destinationPath, expectedProjectPath, 'writable')
        if (await fileSystem.exists(destination)) {
          skipped.push(fileName)
          continue
        }
        const sourceStat = await fs.lstat(sourcePath)
        if (!sourceStat.isFile()) {
          skipped.push(fileName)
          continue
        }
        const content = await fs.readFile(sourcePath)
        await fileSystem.writeBytesAtomically(destination, content, () => {
          assertProjectFileOperation(context, destinationPath, expectedProjectPath, 'writable')
        })
        recordWatchedFileChange(destinationPath, { projectRoot: context.projectPath })
        imported.push(fileName)
      }
      return { success: true, imported, skipped }
    } catch {
      return { success: false, error: text('无法导入文件。', 'Could not import files.') }
    }
  })

  ipcMain.handle('fs:import-dropped-files', async (
    _event,
    context: ProjectSessionContext,
    targetDir: string,
    files: Array<{ name: string; content: Uint8Array }>,
    expectedProjectPath: string,
  ) => {
    try {
      const target = assertImportTarget(context, targetDir, expectedProjectPath)
      await fileSystem.listDirectory(target)
      if (!Array.isArray(files)) {
        return { success: false, error: text('无法导入文件。', 'Could not import files.') }
      }

      const imported: string[] = []
      const skipped: string[] = []
      for (const file of files) {
        const fileName = typeof file?.name === 'string' ? file.name : ''
        const content = droppedFileBytes(file?.content)
        if (!fileName || projectFileNameError(fileName) || !content) {
          skipped.push(fileName || '')
          continue
        }
        const destinationPath = path.join(capabilityDisplayPath(target), fileName)
        if (isProjectInformationProjectionPath(context.projectPath, destinationPath)) {
          return {
            success: false,
            error: text(
              '项目信息.md / Project Information.md 是项目事实的只读投影，不能通过导入覆盖。请到《作品设定》修改这些事实。',
              'Project Information.md / 项目信息.md is a read-only projection of project facts and cannot be overwritten by import. Edit those facts in Novel Settings.',
            ),
          }
        }
        const destination = assertProjectFileOperation(context, destinationPath, expectedProjectPath, 'writable')
        if (await fileSystem.exists(destination)) {
          skipped.push(fileName)
          continue
        }
        await fileSystem.writeBytesAtomically(destination, content, () => {
          assertProjectFileOperation(context, destinationPath, expectedProjectPath, 'writable')
        })
        recordWatchedFileChange(destinationPath, { projectRoot: context.projectPath })
        imported.push(fileName)
      }
      return { success: true, imported, skipped }
    } catch {
      return { success: false, error: text('无法导入文件。', 'Could not import files.') }
    }
  })

  ipcMain.handle('fs:read-json', async (
    _event,
    context: ProjectSessionContext,
    filePath: string,
    expectedProjectPath: string,
  ) => {
    try {
        assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
        return await withFileMutex(filePath, async () => {
          const target = assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          const content = await fileSystem.readText(target)
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          return { success: true, data: JSON.parse(content) }
        })
    } catch {
      return { success: false, data: null, error: text('无法读取项目数据。', 'Could not read the project data.') }
    }
  })

  ipcMain.handle('fs:write-json', async (
    _event,
    context: ProjectSessionContext,
    filePath: string,
    data: unknown,
    expectedProjectPath: string,
  ) => {
    try {
        assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
        assertNotProjectInformationProjection(context.projectPath, filePath)
        return await withFileMutex(filePath, async () => {
          const target = assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          assertNotProjectInformationProjection(context.projectPath, filePath)
          await fileSystem.mkdir(parentCapability(target))
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          await fileSystem.writeTextAtomically(target, JSON.stringify(data, null, 2), () => {
            assertProjectFileOperation(context, filePath, expectedProjectPath, 'writable')
          })
          assertProjectFileOperation(context, filePath, expectedProjectPath, 'existing')
          recordWatchedFileChange(filePath, { projectRoot: context.projectPath })
          return { success: true }
        })
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      if (reason.includes('只读投影') || reason.includes('read-only projection')) {
        return { success: false, error: reason }
      }
      return { success: false, error: text('无法写入项目数据。', 'Could not write the project data.') }
    }
  })

}
