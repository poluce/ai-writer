import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  appendAgentsFilePrompt,
  latestCompactionEntryId,
  resolveAgentsFilePromptState,
} from '../../../../../electron/pi/agents-file-prompt'

const roots: string[] = []

afterEach(() => {
  while (roots.length > 0) fs.rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('规则文档系统提示装入时机', () => {
  it('loads the file when the session is loaded and keeps that snapshot after the file changes', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-prompt-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, '规则文档.md'), '初版规范', 'utf8')

    const first = resolveAgentsFilePromptState({
      stored: null,
      latestCompactionId: null,
      projectPath: root,
    })
    expect(first.reloaded).toBe(true)
    expect(first.state.text).toBe('初版规范')

    fs.writeFileSync(path.join(root, '规则文档.md'), '改过的规范', 'utf8')
    const later = resolveAgentsFilePromptState({
      stored: first.state,
      latestCompactionId: null,
      projectPath: root,
    })
    expect(later.reloaded).toBe(false)
    expect(later.state.text).toBe('初版规范')
  })

  it('会话重新加载时重新读取规则文档', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-prompt-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, '规则文档.md'), '重新加载后的规范', 'utf8')

    const reloaded = resolveAgentsFilePromptState({
      stored: null,
      latestCompactionId: '12',
      projectPath: root,
    })
    expect(reloaded.reloaded).toBe(true)
    expect(reloaded.state.text).toBe('重新加载后的规范')
  })

  it('只有写入更新的压缩记录后才重新读取规则文档', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agents-prompt-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, '规则文档.md'), '压缩后的规范', 'utf8')

    const unchanged = resolveAgentsFilePromptState({
      stored: { text: '初版规范', latestCompactionId: '8' },
      latestCompactionId: '8',
      projectPath: root,
    })
    expect(unchanged.reloaded).toBe(false)
    expect(unchanged.state.text).toBe('初版规范')

    const reloaded = resolveAgentsFilePromptState({
      stored: { text: '初版规范', latestCompactionId: '8' },
      latestCompactionId: '21',
      projectPath: root,
    })
    expect(reloaded.reloaded).toBe(true)
    expect(reloaded.state).toEqual({ text: '压缩后的规范', latestCompactionId: '21' })
  })

  it('reads the newest compaction entry id from the conversation', () => {
    expect(latestCompactionEntryId([
      { id: 1, kind: 'pi.user' },
      { id: 4, kind: 'pi.compaction' },
      { id: 9, kind: 'pi.assistant' },
      { id: 12, kind: 'pi.compaction' },
    ])).toBe('12')
    expect(latestCompactionEntryId([{ id: 1, kind: 'pi.user' }])).toBeNull()
  })

  it('把已装入的规则文档插在项目事实读取说明前面', () => {
    const prompt = appendAgentsFilePrompt(
      '硬规则\n\n项目事实以 read_project_information 为准。需要时再读。',
      '对白保持短句。',
      'zh-CN',
    )
    expect(prompt.indexOf('## 规则文档')).toBeGreaterThan(prompt.indexOf('硬规则'))
    expect(prompt.indexOf('## 规则文档')).toBeLessThan(prompt.indexOf('项目事实以 read_project_information 为准'))
    expect(prompt).toContain('对白保持短句。')
  })
})
