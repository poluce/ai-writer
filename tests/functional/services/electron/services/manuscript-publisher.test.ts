import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import { UpdateLedgerRepository } from '../../../../../electron/repositories/update-ledger-repository'
import { publishManuscript, resolveManuscriptTarget } from '../../../../../electron/services/manuscript-publisher'

const roots: string[] = []

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-manuscript-'))
  roots.push(root)
  return root
}

afterEach(() => {
  closeProjectDatabase()
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

describe('稿件发布器的目标目录处理入口', () => {
  it('turns dangerous Windows titles into a non-empty direct-child target inside the trusted manuscript boundary', () => {
    const projectRoot = makeRoot()
    const target = resolveManuscriptTarget({
      projectRoot,
      chapterNumber: 1,
      chapterTitle: ' CON<>:"/\\|?* . ',
      finalizationId: 'finalization-1',
    })

    expect(path.dirname(target.absolutePath)).toBe(projectRoot)
    expect(target.fileName).toMatch(/^第1章 /)
    expect(target.fileName).not.toMatch(/[<>:"/\\|?*]/)
    expect(target.fileName).not.toMatch(/[. ]\.txt$/)
    expect(target.fileName).not.toContain(' CON.')
  })

  it('uses a stable fallback for an empty title and never overwrites a collision', () => {
    const projectRoot = makeRoot()
    const first = resolveManuscriptTarget({
      projectRoot,
      chapterNumber: 2,
      chapterTitle: '   ',
      finalizationId: 'finalization-1',
    })
    fs.writeFileSync(first.absolutePath, 'pre-existing user manuscript', 'utf8')

    const second = resolveManuscriptTarget({
      projectRoot,
      chapterNumber: 2,
      chapterTitle: '   ',
      finalizationId: 'finalization-2',
    })

    expect(first.fileName).toBe('第2章.txt')
    expect(second.absolutePath).not.toBe(first.absolutePath)
    expect(fs.readFileSync(first.absolutePath, 'utf8')).toBe('pre-existing user manuscript')
  })
})

describe('定稿发布后的监听文件修订', () => {
  it('bumps a watched manuscript revision when publication writes the chapter file', async () => {
    const projectRoot = makeRoot()
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('潮门')
    UpdateLedgerRepository.ensureInitialized()
    const target = resolveManuscriptTarget({
      projectRoot,
      chapterNumber: 1,
      chapterTitle: '潮门',
      finalizationId: 'finalization-watch',
    })
    UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: [target.fileName],
    })

    await publishManuscript({
      projectRoot,
      targetFileName: target.fileName,
      chapterNumber: 1,
      chapterTitle: '潮门',
      content: '潮声从门缝里涌出来。',
    })

    expect(fs.existsSync(target.absolutePath)).toBe(true)
    expect(UpdateLedgerRepository.getRevision(`file:${target.fileName}`).revision).toBeGreaterThanOrEqual(1)
  })
})
