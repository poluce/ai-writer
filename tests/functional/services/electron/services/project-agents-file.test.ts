import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  ensureProjectAgentsFile,
  readProjectAgentsFile,
} from '../../../../../electron/services/project-agents-file'

const roots: string[] = []

afterEach(() => {
  while (roots.length > 0) fs.rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('项目根目录规则文档', () => {
  it('中文项目还没有规则文档时，创建空的 规则文档.md', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-file-'))
    roots.push(root)
    expect(ensureProjectAgentsFile(root, 'zh-CN')).toBe(true)
    expect(fs.readFileSync(path.join(root, '规则文档.md'), 'utf8')).toBe('')
    expect(readProjectAgentsFile(root, 'zh-CN')).toBe('')
  })

  it('已有规则文档时不覆盖其中的正文', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-file-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, '规则文档.md'), '已有规范', 'utf8')
    expect(ensureProjectAgentsFile(root, 'zh-CN')).toBe(true)
    expect(readProjectAgentsFile(root, 'zh-CN')).toBe('已有规范')
  })

  it('打开旧项目时把 Agents.md 迁成规则文档.md，并保留原文', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-file-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, 'Agents.md'), '旧规范', 'utf8')
    expect(ensureProjectAgentsFile(root, 'zh-CN')).toBe(true)
    expect(fs.existsSync(path.join(root, 'Agents.md'))).toBe(false)
    expect(readProjectAgentsFile(root, 'zh-CN')).toBe('旧规范')
  })

  it('英文项目使用 Rules Document.md', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-file-'))
    roots.push(root)
    expect(ensureProjectAgentsFile(root, 'en-US')).toBe(true)
    expect(fs.existsSync(path.join(root, 'Rules Document.md'))).toBe(true)
    expect(fs.existsSync(path.join(root, '规则文档.md'))).toBe(false)
  })
})
