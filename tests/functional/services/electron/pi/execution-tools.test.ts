import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { ok, type ExecutionEnv } from '../../../../../electron/pi/execution-env'
import { buildExecutionTools, DEFAULT_COMMAND_TIMEOUT_SECONDS, projectExecutionEnv } from '../../../../../electron/pi/execution-tools'
import { LocalExecutionEnv } from '../../../../../electron/pi/local-execution-env'
import { BACKGROUND_CONTEXT } from '../../../../../electron/pi/runtime-context'
import type { AnyAgentTool } from '../../../../../electron/pi/tool-types'

const roots: string[] = []

function temporaryDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-exec-tools-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // 清理失败不该让用例变红。
    }
  }
})

const EMPTY_TRUNCATION = {
  truncated: false,
  truncatedBy: null,
  totalLines: 1,
  totalBytes: 1,
  outputLines: 1,
  outputBytes: 1,
  lastLinePartial: false,
  firstLineExceedsLimit: false,
  maxLines: 2000,
  maxBytes: 50_000,
} as const

/** 只实现 exec 的假环境：用于断言工具把哪些参数交给了环境。 */
function mockExecEnv(calls: Array<Record<string, unknown>>): ExecutionEnv {
  return {
    cwd: temporaryDir(),
    exec: async (_command: string, options: Record<string, unknown>) => {
      calls.push(options)
      return ok({ exitCode: 0, truncation: { ...EMPTY_TRUNCATION } })
    },
  } as unknown as ExecutionEnv
}

function textOf(result: { content: ReadonlyArray<{ type: string; text?: string }> }): string {
  return result.content
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('')
}

function findTool(tools: readonly AnyAgentTool[], name: string): AnyAgentTool {
  const tool = tools.find(candidate => candidate.name === name)
  if (!tool) throw new Error(`Missing tool: ${name}`)
  return tool
}

describe('buildExecutionTools', () => {
  it('mounts the four Pi harness execution tools', () => {
    expect(buildExecutionTools().map(tool => tool.name).sort())
      .toEqual(['bash', 'edit', 'read', 'write'])
  })

  it('marks write, edit, and bash as sequential, leaving read parallel', () => {
    const tools = buildExecutionTools()
    const read = findTool(tools, 'read')
    const write = findTool(tools, 'write')
    const edit = findTool(tools, 'edit')
    const bash = findTool(tools, 'bash')

    expect(read.executionMode).toBeUndefined()
    expect(write.executionMode).toBe('sequential')
    expect(edit.executionMode).toBe('sequential')
    expect(bash.executionMode).toBe('sequential')
  })

  it('lists the tools without an environment but refuses to execute them', async () => {
    const paramsByTool: Record<string, Record<string, unknown>> = {
      read: { path: 'note.md' },
      write: { path: 'note.md', content: '正文' },
      edit: { path: 'note.md', edits: [{ oldText: '旧', newText: '新' }] },
      bash: { command: 'echo hi' },
    }
    for (const [name, params] of Object.entries(paramsByTool)) {
      const tool = findTool(buildExecutionTools(null), name)
      await expect(tool.execute('call-missing', params as never, undefined, undefined))
        .rejects.toThrow(/execution environment/i)
    }
  })

  it('gives a command without an explicit timeout the default cap', async () => {
    const calls: Array<Record<string, unknown>> = []
    const env = mockExecEnv(calls)
    const bash = findTool(buildExecutionTools(env), 'bash')

    await bash.execute('call-1', { command: 'echo hi' }, undefined, undefined)

    expect(calls[0]?.timeout).toBe(DEFAULT_COMMAND_TIMEOUT_SECONDS)
    expect(calls[0]?.cwd).toBe(env.cwd)
    expect(calls[0]?.inheritEnv).toBe(true)
  })

  it('keeps an explicit timeout from the model', async () => {
    const calls: Array<Record<string, unknown>> = []
    const env = mockExecEnv(calls)
    const bash = findTool(buildExecutionTools(env), 'bash')

    await bash.execute('call-1', { command: 'sleep 1', timeout: 5 }, undefined, undefined)

    expect(calls[0]?.timeout).toBe(5)
  })
})

describe('execution tools with a LocalExecutionEnv', () => {
  function buildWorkspace() {
    const root = temporaryDir()
    const env = new LocalExecutionEnv({ cwd: root })
    return { root, env, tools: buildExecutionTools(env) }
  }

  it('writes, reads, and edits files through the environment', async () => {
    const { root, tools } = buildWorkspace()
    const write = findTool(tools, 'write')
    const read = findTool(tools, 'read')
    const edit = findTool(tools, 'edit')

    const writeResult = await write.execute(
      'call-write',
      { path: 'chapters/draft.md', content: '第一行\n第二行\n' },
      undefined,
      undefined,
    )
    expect(textOf(writeResult)).toBe('Successfully wrote to chapters/draft.md')
    expect(fs.readFileSync(path.join(root, 'chapters', 'draft.md'), 'utf8')).toBe('第一行\n第二行\n')

    const readResult = await read.execute('call-read', { path: 'chapters/draft.md' }, undefined, undefined)
    expect(textOf(readResult)).toBe('第一行\n第二行\n')

    const editResult = await edit.execute(
      'call-edit',
      { path: 'chapters/draft.md', edits: [{ oldText: '第二行', newText: '第二行（修订）' }] },
      undefined,
      undefined,
    )
    expect(textOf(editResult)).toBe('Successfully replaced 1 block(s) in chapters/draft.md.')
    expect(editResult.details).toMatchObject({ replacedBlocks: 1, firstChangedLine: 2 })
    expect(fs.readFileSync(path.join(root, 'chapters', 'draft.md'), 'utf8')).toBe('第一行\n第二行（修订）\n')
  })

  it('reads a line range with offset and limit', async () => {
    const { tools } = buildWorkspace()
    const write = findTool(tools, 'write')
    const read = findTool(tools, 'read')

    await write.execute('call-write', { path: 'lines.txt', content: '一\n二\n三\n四' }, undefined, undefined)
    const result = await read.execute('call-read', { path: 'lines.txt', offset: 2, limit: 1 }, undefined, undefined)
    const text = textOf(result)
    expect(text).toContain('二')
    expect(text).not.toContain('一')
    expect(text).toContain('offset=3')

    const beyond = await read.execute('call-read-end', { path: 'lines.txt', offset: 99 }, undefined, undefined)
      .then(() => undefined, (error: unknown) => error)
    expect(beyond).toBeInstanceOf(Error)
  })

  it('accepts the legacy single-edit shapes for edit', async () => {
    const { root, tools } = buildWorkspace()
    const write = findTool(tools, 'write')
    const edit = findTool(tools, 'edit')
    await write.execute('call-write', { path: 'legacy.txt', content: 'alpha beta gamma' }, undefined, undefined)

    await edit.execute(
      'call-edit-single-object',
      { path: 'legacy.txt', edits: { oldText: 'alpha', newText: 'ALPHA' } } as never,
      undefined,
      undefined,
    )
    expect(fs.readFileSync(path.join(root, 'legacy.txt'), 'utf8')).toBe('ALPHA beta gamma')

    await edit.execute(
      'call-edit-legacy',
      { path: 'legacy.txt', oldText: 'gamma', newText: 'GAMMA' } as never,
      undefined,
      undefined,
    )
    expect(fs.readFileSync(path.join(root, 'legacy.txt'), 'utf8')).toBe('ALPHA beta GAMMA')
  })

  it('rejects edits whose oldText is duplicated in the file', async () => {
    const { root, tools } = buildWorkspace()
    const write = findTool(tools, 'write')
    const edit = findTool(tools, 'edit')
    await write.execute('call-write', { path: 'duplicate.txt', content: '重复一次\n重复二次' }, undefined, undefined)

    await expect(edit.execute(
      'call-duplicate',
      { path: 'duplicate.txt', edits: [{ oldText: '重复', newText: '唯一' }] },
      undefined,
      undefined,
    )).rejects.toThrow(/unique/i)
    expect(fs.readFileSync(path.join(root, 'duplicate.txt'), 'utf8')).toBe('重复一次\n重复二次')
  })

  it('preserves carriage-return-plus-line-feed (CRLF) line endings while editing', async () => {
    const { root, tools } = buildWorkspace()
    fs.writeFileSync(path.join(root, 'crlf.txt'), '第一行\r\n第二行\r\n')
    const edit = findTool(tools, 'edit')

    await edit.execute(
      'call-crlf',
      { path: 'crlf.txt', edits: [{ oldText: '第二行', newText: '第二行改' }] },
      undefined,
      undefined,
    )
    expect(fs.readFileSync(path.join(root, 'crlf.txt'), 'utf8')).toBe('第一行\r\n第二行改\r\n')
  })

  it('runs a command and returns combined output', async () => {
    const { tools } = buildWorkspace()
    const bash = findTool(tools, 'bash')

    const result = await bash.execute('call-bash', { command: 'echo tool-ok' }, undefined, undefined)

    expect(textOf(result)).toContain('tool-ok')
  })

  it('reports a non-zero exit status as a tool error', async () => {
    const { tools } = buildWorkspace()
    const bash = findTool(tools, 'bash')

    await expect(bash.execute('call-fail', { command: 'node -e "process.exit(3)"' }, undefined, undefined))
      .rejects.toThrow(/exited with code 3/i)
  })

  it('propagates a timeout as a tool error', async () => {
    const { tools } = buildWorkspace()
    const bash = findTool(tools, 'bash')

    await expect(bash.execute(
      'call-timeout',
      { command: 'node -e "setTimeout(() => {}, 10000)"', timeout: 0.25 },
      undefined,
      undefined,
    )).rejects.toThrow(/timed out after 0\.25 seconds/)
  })
})

describe('execution environments', () => {
  it('pins the assistant execution environment to the project root', async () => {
    const projectPath = temporaryDir()
    const env = projectExecutionEnv(projectPath)
    expect(env.cwd).toBe(projectPath)

    const written = await env.writeFile(path.join('chapters', 'one.md'), '正文', BACKGROUND_CONTEXT)
    expect(written.ok).toBe(true)
    expect(await env.readTextFile(path.join('chapters', 'one.md'), BACKGROUND_CONTEXT)).toEqual(ok('正文'))
  })

  it('enforces the project fence and protected paths through the execution tools', async () => {
    const projectPath = temporaryDir()
    const outsidePath = temporaryDir()
    fs.writeFileSync(path.join(outsidePath, 'secret.txt'), '不该被读到')
    fs.writeFileSync(path.join(projectPath, 'note.md'), '正文')

    const tools = buildExecutionTools(projectExecutionEnv(projectPath))
    const read = findTool(tools, 'read')
    const write = findTool(tools, 'write')

    const inside = await read.execute('call-read-inside', { path: 'note.md' }, undefined, undefined)
    expect(textOf(inside)).toBe('正文')

    await expect(read.execute('call-read-outside', { path: path.join(outsidePath, 'secret.txt') }, undefined, undefined))
      .rejects.toThrow(/不在助手可访问的目录内/)
    await expect(write.execute('call-write-protected', { path: path.join('.vela', 'vela.db'), content: 'hacked' }, undefined, undefined))
      .rejects.toThrow(/受保护/)
    await expect(write.execute('call-write-outside', { path: path.join(outsidePath, 'new.txt'), content: 'hacked' }, undefined, undefined))
      .rejects.toThrow(/不在助手可访问的目录内/)
    expect(fs.existsSync(path.join(outsidePath, 'new.txt'))).toBe(false)
    expect(fs.existsSync(path.join(projectPath, '.vela', 'vela.db'))).toBe(false)
  })
})
