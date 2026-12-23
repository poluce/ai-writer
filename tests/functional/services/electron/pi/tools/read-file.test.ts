import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createReadFileTool } from '../../../../../../electron/pi/tools/read-file.tool.ts'

vi.mock('../../../../../../electron/pi/project-context', () => ({
  capturePiProjectContext: vi.fn(),
}))
vi.mock('../../../../../../electron/utils/project-context', () => ({
  assertProjectFilePath: vi.fn(),
}))
vi.mock('../../../../../../electron/security/windows-safe-file-system', () => ({
  createSecureFileCapability: vi.fn(() => ({})),
  windowsSafeFileSystem: { readText: vi.fn() },
}))

import { capturePiProjectContext } from '../../../../../../electron/pi/project-context'
import { assertProjectFilePath } from '../../../../../../electron/utils/project-context'
import { windowsSafeFileSystem } from '../../../../../../electron/security/windows-safe-file-system'

const projectContextMock = capturePiProjectContext as ReturnType<typeof vi.fn>
const assertPathMock = assertProjectFilePath as ReturnType<typeof vi.fn>
const readTextMock = windowsSafeFileSystem.readText as ReturnType<typeof vi.fn>

beforeEach(() => {
  projectContextMock.mockReset()
  assertPathMock.mockReset()
  readTextMock.mockReset()
})

describe('read_file', () => {
  it('reads a project file and returns its content', async () => {
    projectContextMock.mockReturnValue({ projectId: 'test-project', rootPath: '/proj' })
    assertPathMock.mockReturnValue(undefined)
    readTextMock.mockResolvedValue('文件内容')

    const tool = createReadFileTool('zh-CN')
    const result = await tool.execute('c1', { file_path: 'notes.md' })
    const first = result.content[0]
    if (first.type === 'text') expect(first.text).toBe('文件内容')
  })

  it('throws when the path escapes the project', async () => {
    projectContextMock.mockReturnValue({ projectId: 'test-project', rootPath: '/proj' })
    assertPathMock.mockImplementation(() => { throw new Error('outside') })

    const tool = createReadFileTool('zh-CN')
    await expect(tool.execute('c1', { file_path: '../secret.md' })).rejects.toThrow('路径越界')
  })

  it('throws when trying to read inside .vela directory', async () => {
    projectContextMock.mockReturnValue({ projectId: 'test-project', rootPath: '/proj' })
    assertPathMock.mockReturnValue(undefined)

    const tool = createReadFileTool('zh-CN')
    await expect(tool.execute('c1', { file_path: '.vela/vela.db' })).rejects.toThrow('路径受限')
  })

  it('includes the underlying read error when a project file cannot be opened', async () => {
    projectContextMock.mockReturnValue({ projectId: 'test-project', rootPath: '/proj' })
    assertPathMock.mockReturnValue(undefined)
    readTextMock.mockRejectedValue(new Error('ENOENT: notes.md'))

    const tool = createReadFileTool('zh-CN')
    await expect(tool.execute('c1', { file_path: 'notes.md' })).rejects.toThrow('ENOENT: notes.md')
  })
})
