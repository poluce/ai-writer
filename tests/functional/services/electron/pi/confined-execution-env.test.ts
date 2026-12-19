import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { ConfinedExecutionEnv, type AtomicTextWrite } from '../../../../../electron/pi/confined-execution-env'
import {
  DEFAULT_MAX_BYTES,
  ok,
  type ShellOutputUpdate,
  type ShellOutputView,
} from '../../../../../electron/pi/execution-env'
import { LocalExecutionEnv } from '../../../../../electron/pi/local-execution-env'
import { BACKGROUND_CONTEXT } from '../../../../../electron/pi/runtime-context'

const roots: string[] = []

function temporaryDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    // Windows 上刚跑过命令的目录可能还被 shell 占着，重试几次再放弃。
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // 清理失败不该让用例变红。
    }
  }
})

function buildEnv(allowed: string) {
  return new ConfinedExecutionEnv(new LocalExecutionEnv({ cwd: allowed }), [allowed])
}

describe('ConfinedExecutionEnv', () => {
  it('reads and writes inside the allowed root', async () => {
    const root = temporaryDir('vela-confined-')
    const env = buildEnv(root)

    const written = await env.writeFile(path.join(root, 'note.md'), '第三章', BACKGROUND_CONTEXT)
    expect(written.ok).toBe(true)
    const read = await env.readTextFile(path.join(root, 'note.md'), BACKGROUND_CONTEXT)
    expect(read.ok && read.value).toBe('第三章')
    const listed = await env.listDir(root, BACKGROUND_CONTEXT)
    expect(listed.ok && listed.value.map(entry => entry.name)).toContain('note.md')
  })

  it('accepts relative paths against the pinned cwd', async () => {
    const root = temporaryDir('vela-confined-')
    const env = buildEnv(root)

    await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)
    const read = await env.readTextFile('draft.md', BACKGROUND_CONTEXT)
    expect(read.ok && read.value).toBe('正文')
  })

  it('denies reads and writes outside the allowed root', async () => {
    const root = temporaryDir('vela-confined-')
    const outside = temporaryDir('vela-outside-')
    fs.writeFileSync(path.join(outside, 'secret.txt'), '不该被读到')
    const env = buildEnv(root)

    const read = await env.readTextFile(path.join(outside, 'secret.txt'), BACKGROUND_CONTEXT)
    expect(read.ok).toBe(false)
    if (!read.ok) expect(read.error.code).toBe('permission_denied')

    const write = await env.writeFile(path.join(outside, 'new.txt'), 'x', BACKGROUND_CONTEXT)
    expect(write.ok).toBe(false)
    expect(fs.existsSync(path.join(outside, 'new.txt'))).toBe(false)

    const escape = await env.readTextFile(path.join(root, '..', path.basename(outside), 'secret.txt'), BACKGROUND_CONTEXT)
    expect(escape.ok).toBe(false)

    const removed = await env.remove(outside, { recursive: true }, BACKGROUND_CONTEXT)
    expect(removed.ok).toBe(false)
    expect(fs.existsSync(outside)).toBe(true)
  })

  it('guards openTextLineReader and readTextLines with the same fence', async () => {
    const root = temporaryDir('vela-confined-')
    const outside = temporaryDir('vela-outside-')
    fs.writeFileSync(path.join(outside, 'secret.txt'), '不该被读到\n')
    fs.writeFileSync(path.join(root, 'inside.txt'), '第一行\n第二行\n')
    const env = buildEnv(root)

    const insideReader = await env.openTextLineReader('inside.txt', BACKGROUND_CONTEXT)
    expect(insideReader.ok).toBe(true)
    if (insideReader.ok) {
      const first = await insideReader.value.readLine(BACKGROUND_CONTEXT)
      expect(first.ok && first.value).toEqual({ text: '第一行', terminated: true })
      await insideReader.value.close(BACKGROUND_CONTEXT)
    }
    const insideLines = await env.readTextLines('inside.txt', { maxLines: 1 }, BACKGROUND_CONTEXT)
    expect(insideLines).toEqual(ok(['第一行']))

    const outsideReader = await env.openTextLineReader(path.join(outside, 'secret.txt'), BACKGROUND_CONTEXT)
    expect(outsideReader.ok).toBe(false)
    if (!outsideReader.ok) expect(outsideReader.error.code).toBe('permission_denied')
    const outsideLines = await env.readTextLines(path.join(outside, 'secret.txt'), undefined, BACKGROUND_CONTEXT)
    expect(outsideLines.ok).toBe(false)
    if (!outsideLines.ok) expect(outsideLines.error.code).toBe('permission_denied')
  })

  it('rejects a rename that would move a file out of the root', async () => {
    const root = temporaryDir('vela-confined-')
    const outside = temporaryDir('vela-outside-')
    const env = buildEnv(root)
    await env.writeFile(path.join(root, 'note.md'), '正文', BACKGROUND_CONTEXT)

    const moved = await env.renameFile(
      path.join(root, 'note.md'),
      path.join(outside, 'note.md'),
      BACKGROUND_CONTEXT,
    )
    expect(moved.ok).toBe(false)
    expect(fs.existsSync(path.join(root, 'note.md'))).toBe(true)
  })

  it('denies a symlink that points outside the root', async () => {
    const root = temporaryDir('vela-confined-')
    const outside = temporaryDir('vela-outside-')
    fs.writeFileSync(path.join(outside, 'secret.txt'), '不该被读到')
    const linkPath = path.join(root, 'link.txt')
    try {
      fs.symlinkSync(path.join(outside, 'secret.txt'), linkPath)
    } catch {
      return // 平台不支持符号链接（例如未开权限的 Windows）时跳过。
    }

    const env = buildEnv(root)
    const read = await env.readTextFile(linkPath, BACKGROUND_CONTEXT)
    expect(read.ok).toBe(false)
  })

  it('keeps cwd and shell execution on the inner environment', async () => {
    const root = temporaryDir('vela-confined-')
    const env = buildEnv(root)
    expect(env.cwd).toBe(root)

    const result = await env.exec('echo hi', { cwd: root }, BACKGROUND_CONTEXT)
    expect(result.ok).toBe(true)
  })

  it('blocks reads, writes, and modifications inside protectedPaths and filters listDir', async () => {
    const root = temporaryDir('vela-confined-')
    const velaDir = path.join(root, '.vela')
    fs.mkdirSync(velaDir, { recursive: true })
    fs.writeFileSync(path.join(velaDir, 'vela.db'), 'sqlite content')
    fs.writeFileSync(path.join(root, 'chapter1.md'), '正文')

    const env = new ConfinedExecutionEnv(
      new LocalExecutionEnv({ cwd: root }),
      [root],
      { protectedPaths: [velaDir] },
    )

    // 禁止读取 .vela 及其子文件
    const readDb = await env.readTextFile(path.join(velaDir, 'vela.db'), BACKGROUND_CONTEXT)
    expect(readDb.ok).toBe(false)
    if (!readDb.ok) {
      expect(readDb.error.code).toBe('permission_denied')
      expect(readDb.error.message).toContain('受保护')
    }

    // 禁止通过相对路径写入 .vela
    const writeDb = await env.writeFile(path.join('.vela', 'vela.db'), 'hacked', BACKGROUND_CONTEXT)
    expect(writeDb.ok).toBe(false)
    if (!writeDb.ok) {
      expect(writeDb.error.code).toBe('permission_denied')
    }
    expect(fs.readFileSync(path.join(velaDir, 'vela.db'), 'utf8')).toBe('sqlite content')

    // 禁止删除受保护文件
    const removeDb = await env.remove(path.join('.vela', 'vela.db'), undefined, BACKGROUND_CONTEXT)
    expect(removeDb.ok).toBe(false)
    expect(fs.existsSync(path.join(velaDir, 'vela.db'))).toBe(true)

    // listDir 根目录时自动过滤掉受保护的 .vela
    const listed = await env.listDir(root, BACKGROUND_CONTEXT)
    expect(listed.ok).toBe(true)
    if (listed.ok) {
      const names = listed.value.map(entry => entry.name)
      expect(names).toContain('chapter1.md')
      expect(names).not.toContain('.vela')
    }

    // 直接 listDir 受保护目录本身被拒绝
    const listVela = await env.listDir(velaDir, BACKGROUND_CONTEXT)
    expect(listVela.ok).toBe(false)
    if (!listVela.ok) {
      expect(listVela.error.code).toBe('permission_denied')
    }
  })
})

describe('ConfinedExecutionEnv atomic writes', () => {
  function buildAtomicEnv(allowed: string, writeTextAtomically: AtomicTextWrite) {
    return new ConfinedExecutionEnv(new LocalExecutionEnv({ cwd: allowed }), [allowed], {
      writeTextAtomically,
    })
  }

  it('routes text writes through the shared atomic writer', async () => {
    const root = temporaryDir('vela-atomic-')
    const written: Array<{ path: string; content: string }> = []
    const env = buildAtomicEnv(root, async (fullPath, content) => {
      written.push({ path: fullPath, content })
    })

    const result = await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)

    expect(result.ok).toBe(true)
    expect(written).toEqual([{ path: path.join(root, 'draft.md'), content: '正文' }])
  })

  it('reports a failed atomic write without a commit state as a plain failure', async () => {
    const root = temporaryDir('vela-atomic-')
    const env = buildAtomicEnv(root, async () => {
      throw new Error('磁盘满了')
    })

    const result = await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.message).toContain('写入失败')
      expect(result.error.message).not.toContain('提交态未知')
    }
    expect(env.consumeUnknownCommit('draft.md')).toBe(false)
  })

  it('tracks an unknown commit once and clears it on the next successful write', async () => {
    const root = temporaryDir('vela-atomic-')
    let fail = true
    const env = buildAtomicEnv(root, async () => {
      if (fail) throw Object.assign(new Error('助手崩了'), { commitState: 'unknown' })
    })

    const failed = await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)
    expect(failed.ok).toBe(false)
    if (!failed.ok) expect(failed.error.message).toContain('提交态未知')
    expect(env.consumeUnknownCommit(path.join(root, 'draft.md'))).toBe(true)
    expect(env.consumeUnknownCommit(path.join(root, 'draft.md'))).toBe(false)

    await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)
    fail = false
    const succeeded = await env.writeFile('draft.md', '正文', BACKGROUND_CONTEXT)
    expect(succeeded.ok).toBe(true)
    expect(env.consumeUnknownCommit('draft.md')).toBe(false)
  })

  it('leaves binary writes on the inner environment', async () => {
    const root = temporaryDir('vela-atomic-')
    let atomicCalls = 0
    const env = buildAtomicEnv(root, async () => {
      atomicCalls += 1
    })

    const result = await env.writeFile('blob.bin', new Uint8Array([1, 2, 3]), BACKGROUND_CONTEXT)

    expect(result.ok).toBe(true)
    expect(atomicCalls).toBe(0)
    expect(fs.readFileSync(path.join(root, 'blob.bin'))).toEqual(Buffer.from([1, 2, 3]))
  })
})

describe('LocalExecutionEnv', () => {
  function buildLocal(root: string) {
    return new LocalExecutionEnv({ cwd: root })
  }

  it('resolves absolute and relative paths against its cwd', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)

    expect(env.cwd).toBe(root)
    const absolute = await env.absolutePath('notes/draft.md', BACKGROUND_CONTEXT)
    expect(absolute).toEqual(ok(path.join(root, 'notes', 'draft.md')))
    const joined = await env.joinPath(['notes', 'draft.md'], BACKGROUND_CONTEXT)
    expect(joined.ok && joined.value).toBe(path.join('notes', 'draft.md'))
  })

  it('creates parent directories for writes and appends', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)

    const nested = path.join('chapters', 'one', 'draft.md')
    expect((await env.writeFile(nested, '第一段', BACKGROUND_CONTEXT)).ok).toBe(true)
    expect((await env.appendFile(nested, '\n第二段', BACKGROUND_CONTEXT)).ok).toBe(true)
    const read = await env.readTextFile(nested, BACKGROUND_CONTEXT)
    expect(read).toEqual(ok('第一段\n第二段'))
    expect(fs.readFileSync(path.join(root, nested), 'utf8')).toBe('第一段\n第二段')
    // 二进制写入同样自动创建父目录。
    const binary = await env.writeFile(path.join('binary', 'blob.bin'), new Uint8Array([1, 2, 3]), BACKGROUND_CONTEXT)
    expect(binary.ok).toBe(true)
    expect(fs.readFileSync(path.join(root, 'binary', 'blob.bin'))).toEqual(Buffer.from([1, 2, 3]))
    const bytes = await env.readBinaryFile(path.join('binary', 'blob.bin'), BACKGROUND_CONTEXT)
    expect(bytes.ok).toBe(true)
    if (bytes.ok) expect(Buffer.from(bytes.value)).toEqual(Buffer.from([1, 2, 3]))
  })

  it('reports file info, listing, existence and canonical paths', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)
    const subdir = path.join(root, 'chapters')
    await env.createDir(subdir, undefined, BACKGROUND_CONTEXT)
    fs.writeFileSync(path.join(subdir, 'one.md'), 'abc')

    const info = await env.fileInfo(path.join('chapters', 'one.md'), BACKGROUND_CONTEXT)
    expect(info.ok).toBe(true)
    if (info.ok) {
      expect(info.value.kind).toBe('file')
      expect(info.value.name).toBe('one.md')
      expect(info.value.path).toBe(path.join(subdir, 'one.md'))
      expect(info.value.size).toBe(3)
      expect(info.value.mtimeMs).toBeGreaterThan(0)
    }
    const dirInfo = await env.fileInfo(subdir, BACKGROUND_CONTEXT)
    expect(dirInfo.ok && dirInfo.value.kind).toBe('directory')

    const listed = await env.listDir(root, BACKGROUND_CONTEXT)
    expect(listed.ok && listed.value.map(entry => entry.name)).toEqual(['chapters'])
    expect(await env.exists('chapters/one.md', BACKGROUND_CONTEXT)).toEqual(ok(true))
    expect(await env.exists('missing.md', BACKGROUND_CONTEXT)).toEqual(ok(false))
    expect((await env.exists('chapters', BACKGROUND_CONTEXT)).ok).toBe(true)

    const canonical = await env.canonicalPath('chapters', BACKGROUND_CONTEXT)
    expect(canonical.ok && canonical.value.toLowerCase()).toBe(fs.realpathSync(subdir).toLowerCase())
  })

  it('renames over an existing file and removes paths', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)
    await env.writeFile('source.txt', 'new', BACKGROUND_CONTEXT)
    await env.writeFile('target.txt', 'old', BACKGROUND_CONTEXT)

    const renamed = await env.renameFile('source.txt', 'target.txt', BACKGROUND_CONTEXT)
    expect(renamed.ok).toBe(true)
    expect(fs.readFileSync(path.join(root, 'target.txt'), 'utf8')).toBe('new')
    expect(fs.existsSync(path.join(root, 'source.txt'))).toBe(false)

    const removed = await env.remove('target.txt', undefined, BACKGROUND_CONTEXT)
    expect(removed.ok).toBe(true)
    expect(fs.existsSync(path.join(root, 'target.txt'))).toBe(false)
    const forceRemoved = await env.remove('still-missing.txt', { force: true }, BACKGROUND_CONTEXT)
    expect(forceRemoved.ok).toBe(true)
  })

  it('returns FileError results instead of throwing for missing paths', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)

    const read = await env.readTextFile('missing.md', BACKGROUND_CONTEXT)
    expect(read.ok).toBe(false)
    if (!read.ok) expect(read.error.code).toBe('not_found')

    const info = await env.fileInfo('missing.md', BACKGROUND_CONTEXT)
    expect(info.ok).toBe(false)
    if (!info.ok) expect(info.error.code).toBe('not_found')

    const canonical = await env.canonicalPath('missing.md', BACKGROUND_CONTEXT)
    expect(canonical.ok).toBe(false)
    if (!canonical.ok) expect(canonical.error.code).toBe('not_found')

    const listed = await env.listDir('missing-dir', BACKGROUND_CONTEXT)
    expect(listed.ok).toBe(false)
    if (!listed.ok) expect(listed.error.code).toBe('not_found')

    const removed = await env.remove('missing.md', undefined, BACKGROUND_CONTEXT)
    expect(removed.ok).toBe(false)
    if (!removed.ok) expect(removed.error.code).toBe('not_found')
  })

  it('reads text lines with a strict line-feed-only (LF) line reader', async () => {
    const root = temporaryDir('vela-local-')
    const env = buildLocal(root)
    await env.writeFile('lines.txt', '第一行\n第二行', BACKGROUND_CONTEXT)

    const opened = await env.openTextLineReader('lines.txt', BACKGROUND_CONTEXT)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(await opened.value.readLine(BACKGROUND_CONTEXT)).toEqual(ok({ text: '第一行', terminated: true }))
    expect(await opened.value.readLine(BACKGROUND_CONTEXT)).toEqual(ok({ text: '第二行', terminated: false }))
    expect(await opened.value.readLine(BACKGROUND_CONTEXT)).toEqual(ok(undefined))
    await opened.value.close(BACKGROUND_CONTEXT)

    const limited = await env.readTextLines('lines.txt', { maxLines: 1 }, BACKGROUND_CONTEXT)
    expect(limited).toEqual(ok(['第一行']))
    const all = await env.readTextLines('lines.txt', undefined, BACKGROUND_CONTEXT)
    expect(all).toEqual(ok(['第一行', '第二行']))
  })

  it('creates temporary directories and files', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))

    const dir = await env.createTempDir('vela-temp-', BACKGROUND_CONTEXT)
    expect(dir.ok).toBe(true)
    if (!dir.ok) return
    roots.push(dir.value)
    expect(fs.existsSync(dir.value)).toBe(true)

    const file = await env.createTempFile({ prefix: 'note-', suffix: '.txt' }, BACKGROUND_CONTEXT)
    expect(file.ok).toBe(true)
    if (!file.ok) return
    expect(fs.existsSync(file.value)).toBe(true)
    expect(path.basename(file.value)).toMatch(/^note-.*\.txt$/)
    roots.push(path.dirname(file.value))
  })

  it('executes a command and publishes combined output through onUpdate', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    const updates: ShellOutputUpdate[] = []

    const result = await env.exec('echo hi', { onUpdate: update => updates.push(update) }, BACKGROUND_CONTEXT)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.exitCode).toBe(0)
      expect(result.value.truncation.truncated).toBe(false)
    }
    expect(updates).toHaveLength(1)
    const update = updates[0]
    expect(update.kind).toBe('replace')
    if (update.kind === 'replace') {
      expect(update.output.text).toContain('hi')
      expect(update.output.truncation.totalLines).toBeGreaterThanOrEqual(1)
    }
  })

  it('kills a command that exceeds its timeout', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    const startedAt = Date.now()

    const result = await env.exec('node -e "setTimeout(() => {}, 10000)"', { timeout: 0.25 }, BACKGROUND_CONTEXT)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('timeout')
    expect(Date.now() - startedAt).toBeLessThan(8000)
  })

  it('runs a quoted executable path (Windows)', async () => {
    if (process.platform !== 'win32') return
    const env = buildLocal(temporaryDir('vela-local-'))
    const updates: ShellOutputUpdate[] = []
    const command = `"${process.execPath}" -e "console.log('quoted-exe')"`

    const result = await env.exec(command, { onUpdate: update => updates.push(update) }, BACKGROUND_CONTEXT)

    expect(result.ok).toBe(true)
    const update = updates[0]
    if (update?.kind === 'replace') expect(update.output.text).toContain('quoted-exe')
  })

  it('honors an aborted signal without spawning', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    const controller = new AbortController()
    controller.abort()

    const exec = await env.exec('echo hi', undefined, { abortSignal: controller.signal })
    expect(exec.ok).toBe(false)
    if (!exec.ok) expect(exec.error.code).toBe('aborted')

    const read = await env.readTextFile('any.md', { abortSignal: controller.signal })
    expect(read.ok).toBe(false)
    if (!read.ok) expect(read.error.code).toBe('aborted')
  })

  it('kills a running command when the signal aborts', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    const controller = new AbortController()
    const pending = env.exec('node -e "setTimeout(() => {}, 10000)"', undefined, {
      abortSignal: controller.signal,
    })
    setTimeout(() => controller.abort(), 150)

    const result = await pending

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('aborted')
  })

  it('reports spawn errors for a missing working directory', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))

    const result = await env.exec('echo hi', { cwd: 'no-such-dir' }, BACKGROUND_CONTEXT)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('spawn_error')
  })

  it('retains the tail of large output and spills the full text', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    const views: ShellOutputView[] = []

    const result = await env.exec(
      'node -e "console.log(\'a\'); console.log(\'b\'); console.log(\'c\')"',
      {
        capture: { limits: { maxBytes: DEFAULT_MAX_BYTES, maxLines: 2, retain: 'tail' }, spill: true },
        onUpdate: (update) => {
          if (update.kind === 'replace') views.push(update.output)
        },
      },
      BACKGROUND_CONTEXT,
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.truncation.truncated).toBe(true)
    expect(result.value.truncation.truncatedBy).toBe('lines')
    expect(result.value.truncation.totalLines).toBe(3)
    expect(result.value.truncation.outputLines).toBe(2)
    expect(result.value.truncation.maxLines).toBe(2)
    expect(views[0]?.text).toBe('b\nc')

    const spillPath = result.value.spillPath
    expect(spillPath).toBeDefined()
    if (spillPath) {
      roots.push(path.dirname(spillPath))
      const full = fs.readFileSync(spillPath, 'utf8')
      expect(full).toContain('a')
      expect(full).toContain('b')
      expect(full).toContain('c')
    }
  })

  it('cleans up tracked children without throwing', async () => {
    const env = buildLocal(temporaryDir('vela-local-'))
    await expect(env.cleanup(BACKGROUND_CONTEXT)).resolves.toBeUndefined()
  })
})
