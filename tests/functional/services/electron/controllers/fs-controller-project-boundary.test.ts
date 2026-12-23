import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SecureFileCapability, WindowsSafeFileSystem } from '../../../../../electron/security/windows-safe-file-system'

type IpcHandler = (...args: unknown[]) => Promise<unknown>

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
  currentProjectPath: '',
  activeProjectId: 'project-A',
  assertCurrentProjectContext: vi.fn(),
  importFiles: null as string[] | null,
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      mocks.handlers.set(channel, handler)
    }),
  },
  dialog: {
    showOpenDialog: vi.fn(),
  },
}))

vi.mock('../../../../../electron/database', () => ({
  getCurrentProjectPath: () => mocks.currentProjectPath,
}))

vi.mock('../../../../../electron/services/project-access', () => ({
  projectAccess: {
    assertCurrentProjectContext: mocks.assertCurrentProjectContext,
  },
}))

import { registerFSController } from '../../../../../electron/controllers/fs-controller'

const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-fs-controller-'))
const projectAPath = path.join(temporaryRoot, 'A')
const projectBPath = path.join(temporaryRoot, 'B')
fs.mkdirSync(projectAPath)
fs.mkdirSync(projectBPath)

function capabilityPath(capability: SecureFileCapability): string {
  return capability.relativePath
    ? path.join(capability.rootPath, ...capability.relativePath.split('\\'))
    : capability.rootPath
}

// 生产环境的主进程控制入口没有退回到 Node 文件接口的备用路径。这里的可替换文件接口
// 用于观察资源租约的时机，同时保持与 Windows 目录句柄辅助程序相同的提交边界：
// 在替换文件之前先确认租约仍然有效。
const testFileSystem: WindowsSafeFileSystem = {
  async readBytes(capability) {
    return fsPromises.readFile(capabilityPath(capability))
  },
  async readText(capability) {
    return fsPromises.readFile(capabilityPath(capability), 'utf8')
  },
  async writeTextAtomically(capability, content, beforeReplace) {
    await this.writeBytesAtomically(capability, Buffer.from(content, 'utf8'), beforeReplace)
  },
  async writeBytesAtomically(capability, content, beforeReplace) {
    const target = capabilityPath(capability)
    const temporary = `${target}.test-tmp`
    try {
      await fsPromises.writeFile(temporary, content)
      await beforeReplace?.()
      fs.renameSync(temporary, target)
    } finally {
      await fsPromises.unlink(temporary).catch(() => undefined)
    }
  },
  async mkdir(capability) {
    fs.mkdirSync(capabilityPath(capability), { recursive: true })
  },
  async exists(capability) {
    return fs.existsSync(capabilityPath(capability))
  },
  async listDirectory(capability) {
    return fs.readdirSync(capabilityPath(capability), { withFileTypes: true }).map(entry => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
    }))
  },
  async rename(capability, destination) {
    fs.renameSync(capabilityPath(capability), capabilityPath(destination))
  },
  async remove(capability) {
    const target = capabilityPath(capability)
    if (fs.statSync(target).isDirectory()) fs.rmdirSync(target)
    else fs.unlinkSync(target)
  },
}

function rawHandler(channel: string): IpcHandler {
  const registered = mocks.handlers.get(channel)
  if (!registered) throw new Error(`Missing IPC handler: ${channel}`)
  return registered
}

function handler(channel: string): IpcHandler {
  const registered = rawHandler(channel)
  return async (event, ...args) => registered(event, ...args, {
    projectId: 'project-A',
    projectPath: mocks.currentProjectPath,
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

/**
 * Project-boundary failures are deliberately localized by the main process.
 * Keep the exact security outcome under test while allowing either supported
 * user-facing locale, rather than accidentally coupling this safety suite to
 * the developer machine's persisted locale.
 */
function expectLocalizedSecurityFailure(
  result: unknown,
  messages: readonly [string, string],
): void {
  expect(result).toMatchObject({ success: false })
  expect(result).toHaveProperty('error')
  expect(messages).toContain((result as { error?: unknown }).error)
}

beforeAll(() => {
  registerFSController(testFileSystem, async () => mocks.importFiles)
})

beforeEach(() => {
  mocks.currentProjectPath = projectAPath
  mocks.activeProjectId = 'project-A'
  vi.restoreAllMocks()
  vi.clearAllMocks()
  mocks.assertCurrentProjectContext.mockImplementation((context: { projectPath?: string; projectId?: string } | undefined, currentProjectPath: string) => {
    if (!context?.projectPath || !context.projectId) throw new Error('缺少项目会话上下文，已拒绝操作')
    if (context.projectPath !== currentProjectPath) {
      throw new Error('项目会话与当前数据库不匹配，已拒绝操作')
    }
    if (context.projectId !== mocks.activeProjectId) {
      throw new Error('项目会话已失效，已拒绝操作')
    }
    return { rootPath: currentProjectPath }
  })
})

afterAll(() => {
  fs.rmSync(temporaryRoot, { recursive: true, force: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('project-scoped filesystem boundary', () => {
  it('does not register legacy raw external filesystem channels', () => {
    expect(mocks.handlers.has('fs:external-read-file')).toBe(false)
    expect(mocks.handlers.has('fs:external-write-file')).toBe(false)
    expect(mocks.handlers.has('fs:external-list-dir')).toBe(false)
    expect(mocks.handlers.has('fs:external-mkdir')).toBe(false)
    expect(mocks.handlers.has('fs:external-check-exists')).toBe(false)
  })

  it('rejects project file access when the renderer omits project identity', async () => {
    const result = await rawHandler('fs:read-file')(
      {},
      path.join(projectAPath, 'chapter.md'),
    )

    expectLocalizedSecurityFailure(result, [
      '缺少项目会话上下文，已拒绝操作。',
      'Project session context is missing; the operation was rejected.',
    ])
  })

  it('rejects a matching filesystem path when its project session is omitted', async () => {
    const result = await rawHandler('fs:mkdir')(
      {},
      path.join(projectAPath, 'without-session'),
      projectAPath,
    )

    expectLocalizedSecurityFailure(result, [
      '缺少项目会话上下文，已拒绝操作。',
      'Project session context is missing; the operation was rejected.',
    ])
  })

  it('rejects traversal and unrelated absolute paths before read or write', async () => {
    const traversalResult = await handler('fs:read-file')(
      {},
      path.join(projectAPath, '..', 'B', 'secret.md'),
      projectAPath,
    )
    expectLocalizedSecurityFailure(traversalResult, [
      '目标超出当前项目范围，已拒绝操作。',
      'The target is outside the current project; the operation was rejected.',
    ])

    const unrelatedWriteResult = await handler('fs:write-file')(
      {},
      path.join(projectBPath, 'secret.md'),
      'content',
      projectAPath,
    )
    expectLocalizedSecurityFailure(unrelatedWriteResult, [
      '目标超出当前项目范围，已拒绝操作。',
      'The target is outside the current project; the operation was rejected.',
    ])
  })

  it('rejects a project identity that no longer matches the active database', async () => {
    mocks.currentProjectPath = projectBPath

    const result = await handler('fs:read-file')(
      {},
      path.join(projectAPath, 'chapter.md'),
      projectAPath,
    )
    expectLocalizedSecurityFailure(result, [
      '检测到跨项目读写，已拒绝操作。',
      'Cross-project file access was rejected.',
    ])
  })

  it('propagates directory enumeration failures instead of returning an empty tree', async () => {
    await expect(handler('fs:list-dir')(
      {},
      path.join(projectAPath, 'missing'),
      projectAPath,
    )).rejects.toThrow()
  })

  it('returns actionable guidance for a missing project file without creating it or exposing its path', async () => {
    const missingPath = path.join(projectAPath, '02_architecture', '世界观.md')

    const result = await handler('fs:read-file')(
      {},
      missingPath,
      projectAPath,
    )

    expect(result).toMatchObject({ success: false, content: '' })
    const error = (result as { error?: string }).error ?? ''
    expect(error).toContain('read_architecture')
    expect(error).toMatch(/项目文件不存在|does not exist/)
    expect(error).not.toContain(missingPath)
    expect(fs.existsSync(missingPath)).toBe(false)
  })

  it('rejects a delayed same-path read when another project becomes active', async () => {
    const target = path.join(projectAPath, 'chapter.md')
    fs.writeFileSync(target, 'old content', 'utf8')
    const pendingRead = deferred<string>()
    const readSpy = vi.spyOn(fsPromises, 'readFile').mockImplementationOnce(async () => pendingRead.promise)

    const resultPromise = handler('fs:read-file')(
      {},
      target,
      projectAPath,
    )

    await vi.waitFor(() => expect(readSpy).toHaveBeenCalledOnce())
    mocks.activeProjectId = 'project-B'
    pendingRead.resolve('stale content')

    expectLocalizedSecurityFailure(await resultPromise, [
      '项目租约已失效，已拒绝操作。',
      'The project lease has expired; the operation was rejected.',
    ])
  })

  it('rejects a delayed same-path write before it can replace the target after switching projects', async () => {
    const target = path.join(projectAPath, 'chapter.md')
    fs.writeFileSync(target, 'original', 'utf8')
    const pendingWrite = deferred<void>()
    const mkdirSpy = vi.spyOn(fs, 'mkdirSync')
    const writeSpy = vi.spyOn(fsPromises, 'writeFile').mockImplementationOnce(async () => pendingWrite.promise)
    const renameSpy = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => undefined)

    const resultPromise = handler('fs:write-file')(
      {},
      target,
      'stale write',
      projectAPath,
    )

    await vi.waitFor(() => expect(writeSpy).toHaveBeenCalledOnce())
    mocks.activeProjectId = 'project-B'
    pendingWrite.resolve()

    expectLocalizedSecurityFailure(await resultPromise, [
      '项目租约已失效，已拒绝操作。',
      'The project lease has expired; the operation was rejected.',
    ])
    await expect(resultPromise).resolves.toMatchObject({ commitState: 'not_committed' })
    expect(mkdirSpy).toHaveBeenCalledOnce()
    expect(renameSpy).not.toHaveBeenCalled()
    expect(fs.readFileSync(target, 'utf8')).toBe('original')
  })

  it('reports committed when the file was replaced before the project switched', async () => {
    const target = path.join(projectAPath, 'chapter.md')
    fs.writeFileSync(target, 'original', 'utf8')
    const writeSpy = vi.spyOn(testFileSystem, 'writeTextAtomically').mockImplementationOnce(async (capability, content, beforeReplace) => {
      await beforeReplace?.()
      fs.writeFileSync(capabilityPath(capability), content, 'utf8')
      mocks.activeProjectId = 'project-B'
      mocks.currentProjectPath = projectBPath
    })

    const result = await handler('fs:write-file')(
      {},
      target,
      'committed content',
      projectAPath,
    )

    expect(result).toMatchObject({ success: false, commitState: 'committed' })
    expect(writeSpy).toHaveBeenCalledOnce()
    expect(fs.readFileSync(target, 'utf8')).toBe('committed content')
  })

  it('reports unknown when the atomic helper loses its receipt after the commit command', async () => {
    const target = path.join(projectAPath, 'chapter.md')
    fs.writeFileSync(target, 'original', 'utf8')
    vi.spyOn(testFileSystem, 'writeTextAtomically').mockRejectedValueOnce(Object.assign(
      new Error('SECURE_FS_HELPER_TIMEOUT'),
      { commitState: 'unknown' as const },
    ))

    const result = await handler('fs:write-file')(
      {},
      target,
      'possibly committed content',
      projectAPath,
    )

    expect(result).toMatchObject({ success: false, commitState: 'unknown' })
  })

  it('renames and deletes ordinary project files without leaving the project root', async () => {
    const source = path.join(projectAPath, 'notes.md')
    const renamed = path.join(projectAPath, 'research.md')
    fs.writeFileSync(source, 'notes', 'utf8')

    await expect(handler('fs:rename')({}, source, renamed, projectAPath)).resolves.toEqual({ success: true })
    expect(fs.existsSync(source)).toBe(false)
    expect(fs.readFileSync(renamed, 'utf8')).toBe('notes')

    const folder = path.join(projectAPath, 'refs')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'a.md'), 'a', 'utf8')
    await expect(handler('fs:delete')({}, folder, projectAPath)).resolves.toEqual({ success: true })
    expect(fs.existsSync(folder)).toBe(false)
  })

  it('refuses to rename or delete the project root or hidden application files', async () => {
    const hidden = path.join(projectAPath, '.vela')
    fs.mkdirSync(hidden, { recursive: true })

    const rootDelete = await handler('fs:delete')({}, projectAPath, projectAPath)
    expect(rootDelete).toMatchObject({ success: false })

    const hiddenDelete = await handler('fs:delete')({}, hidden, projectAPath)
    expect(hiddenDelete).toMatchObject({ success: false })
    expect(fs.existsSync(hidden)).toBe(true)
  })

  it('imports user-selected files into the project folder and skips names that already exist', async () => {
    const sourceDir = path.join(temporaryRoot, 'incoming')
    fs.mkdirSync(sourceDir, { recursive: true })
    const source = path.join(sourceDir, 'notes.md')
    fs.writeFileSync(source, 'imported notes', 'utf8')
    fs.writeFileSync(path.join(projectAPath, 'notes.md'), 'existing', 'utf8')
    const extra = path.join(sourceDir, 'research.txt')
    fs.writeFileSync(extra, 'research', 'utf8')
    mocks.importFiles = [source, extra]

    const result = await handler('fs:import-files')({}, projectAPath, projectAPath)
    expect(result).toEqual({
      success: true,
      imported: ['research.txt'],
      skipped: ['notes.md'],
    })
    expect(fs.readFileSync(path.join(projectAPath, 'notes.md'), 'utf8')).toBe('existing')
    expect(fs.readFileSync(path.join(projectAPath, 'research.txt'), 'utf8')).toBe('research')
  })

  it('imports dropped file contents into the project folder', async () => {
    const result = await handler('fs:import-dropped-files')(
      {},
      projectAPath,
      [{ name: 'dropped.md', content: new TextEncoder().encode('dropped notes') }],
      projectAPath,
    )
    expect(result).toEqual({
      success: true,
      imported: ['dropped.md'],
      skipped: [],
    })
    expect(fs.readFileSync(path.join(projectAPath, 'dropped.md'), 'utf8')).toBe('dropped notes')
  })

  it('rejects writing, renaming, deleting, or importing over the project-information projection file', async () => {
    const projection = path.join(projectAPath, '项目信息.md')
    fs.writeFileSync(projection, '只读投影', 'utf8')

    const writeResult = await handler('fs:write-file')({}, projection, '试图改写', projectAPath)
    expect(writeResult).toMatchObject({ success: false })
    expect(String((writeResult as { error?: string }).error)).toMatch(/只读投影|read-only projection/)
    expect(fs.readFileSync(projection, 'utf8')).toBe('只读投影')

    const renameResult = await handler('fs:rename')({}, projection, path.join(projectAPath, '设定.md'), projectAPath)
    expect(renameResult).toMatchObject({ success: false })
    expect(String((renameResult as { error?: string }).error)).toMatch(/只读投影|read-only projection/)
    expect(fs.existsSync(projection)).toBe(true)

    const deleteResult = await handler('fs:delete')({}, projection, projectAPath)
    expect(deleteResult).toMatchObject({ success: false })
    expect(String((deleteResult as { error?: string }).error)).toMatch(/只读投影|read-only projection/)
    expect(fs.existsSync(projection)).toBe(true)

    const incoming = path.join(temporaryRoot, 'incoming-projection')
    fs.mkdirSync(incoming, { recursive: true })
    const source = path.join(incoming, '项目信息.md')
    fs.writeFileSync(source, '导入覆盖', 'utf8')
    mocks.importFiles = [source]
    const importResult = await handler('fs:import-files')({}, projectAPath, projectAPath)
    expect(importResult).toMatchObject({ success: false })
    expect(String((importResult as { error?: string }).error)).toMatch(/只读投影|read-only projection/)
    expect(fs.readFileSync(projection, 'utf8')).toBe('只读投影')

    const droppedResult = await handler('fs:import-dropped-files')(
      {},
      projectAPath,
      [{ name: '项目信息.md', content: new TextEncoder().encode('拖放覆盖') }],
      projectAPath,
    )
    expect(droppedResult).toMatchObject({ success: false })
    expect(String((droppedResult as { error?: string }).error)).toMatch(/只读投影|read-only projection/)
    expect(fs.readFileSync(projection, 'utf8')).toBe('只读投影')
  })
})
