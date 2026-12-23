import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  ensureProjectCompactFile,
  readProjectCompactFile,
} from '../../../../../electron/services/project-compact-file'

const roots: string[] = []

afterEach(() => {
  while (roots.length > 0) fs.rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('项目根目录压缩设定', () => {
  it('中文项目还没有压缩设定时，创建空的 压缩设定.md', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-compact-file-'))
    roots.push(root)
    expect(ensureProjectCompactFile(root, 'zh-CN')).toBe(true)
    expect(readProjectCompactFile(root, 'zh-CN')).toBe('')
    expect(fs.existsSync(path.join(root, '压缩设定.md'))).toBe(true)
  })

  it('已有压缩设定时不覆盖其中的正文', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-compact-file-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, '压缩设定.md'), '保留伏笔', 'utf8')
    expect(ensureProjectCompactFile(root, 'zh-CN')).toBe(true)
    expect(readProjectCompactFile(root, 'zh-CN')).toBe('保留伏笔')
  })

  it('打开旧项目时把 compact.md 迁成压缩设定.md，并保留原文', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-compact-file-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, 'compact.md'), '保留伏笔', 'utf8')
    expect(ensureProjectCompactFile(root, 'zh-CN')).toBe(true)
    expect(fs.existsSync(path.join(root, 'compact.md'))).toBe(false)
    expect(readProjectCompactFile(root, 'zh-CN')).toBe('保留伏笔')
  })
})
