import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function source(file: string) {
  return readFileSync(resolve(process.cwd(), file), 'utf8')
}

describe('Electron startup native dependency isolation', () => {
  it('注册进程间通信命令时不会静态加载知识库模块', () => {
    const controller = source('electron/controllers/kb-controller.ts')

    expect(controller).not.toMatch(/from\s+['"]\.\.\/knowledge-base['"]/)
    expect(controller).toContain('knowledgeBaseLoader')
  })
})
