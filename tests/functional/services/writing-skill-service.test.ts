import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { inspectWritingSkillMarkdown } from '../../../src/shared/writing-skills'

vi.mock('electron', () => ({
  app: { getLocale: () => 'en-US' },
}))

const originalVelaHome = process.env.AI_NOVEL_VELA_HOME
let workspaceRoot = ''
let velaHome = ''
let projectRoot = ''
let scratchProjectRoot = ''
let service: typeof import('../../../electron/services/writing-skill-service')

function inspectSkill(filePath: string) {
  return inspectWritingSkillMarkdown(fs.readFileSync(filePath, 'utf8'))
}

beforeEach(async () => {
  // The service captures VELA_HOME at module load; reload it against this test's sandbox.
  vi.resetModules()
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-functional-writing-skills-'))
  velaHome = path.join(workspaceRoot, 'vela-home')
  projectRoot = path.join(workspaceRoot, 'project')
  scratchProjectRoot = path.join(workspaceRoot, 'scratch-project')
  fs.mkdirSync(velaHome)
  fs.mkdirSync(projectRoot)
  fs.mkdirSync(scratchProjectRoot)
  process.env.AI_NOVEL_VELA_HOME = velaHome
  service = await import('../../../electron/services/writing-skill-service')
})

afterEach(() => {
  if (originalVelaHome === undefined) delete process.env.AI_NOVEL_VELA_HOME
  else process.env.AI_NOVEL_VELA_HOME = originalVelaHome
  if (workspaceRoot) {
    fs.rmSync(workspaceRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
  workspaceRoot = ''
  velaHome = ''
  projectRoot = ''
  scratchProjectRoot = ''
})

describe('custom writing skill application service', () => {
  it('creates a user-scoped skill under the app skill root and refuses to overwrite a duplicate name', async () => {
    const created = await service.createCustomWritingSkill({
      name: 'dialogue-sharpener',
      scope: 'user',
      description: 'Sharpen dialogue.',
      displayName: '对白打磨',
      stage: 'drafting',
      content: 'Keep every exchange short and purposeful.',
    })

    expect(created).toMatchObject({
      success: true,
      skill: {
        name: 'dialogue-sharpener',
        source: 'user',
        version: '1.0.0',
        language: 'bilingual',
        compatible: true,
        utf8Bytes: expect.any(Number),
      },
    })
    const skillFile = path.join(velaHome, 'skills', 'dialogue-sharpener', 'SKILL.md')
    expect(fs.existsSync(skillFile)).toBe(true)
    expect(inspectSkill(skillFile)).toMatchObject({
      compatible: true,
      content: 'Keep every exchange short and purposeful.',
      metadata: {
        name: 'dialogue-sharpener',
        displayName: '对白打磨',
        description: 'Sharpen dialogue.',
        version: '1.0.0',
        language: 'bilingual',
        stage: 'drafting',
      },
    })

    const originalRaw = fs.readFileSync(skillFile, 'utf8')
    const duplicate = await service.createCustomWritingSkill({
      name: 'dialogue-sharpener',
      scope: 'user',
      description: 'Replacement.',
      content: 'This must not overwrite the installed skill.',
    })

    expect(duplicate.success).toBe(false)
    if (duplicate.success) throw new Error('Expected the duplicate skill creation to be rejected')
    expect(duplicate.error).toBeTruthy()
    expect(fs.readFileSync(skillFile, 'utf8')).toBe(originalRaw)
    expect(fs.readdirSync(path.join(velaHome, 'skills'))).toEqual(['dialogue-sharpener'])
  })

  it('isolates project and user copies, preserves metadata on content-only updates, and deletes only the targeted scope', async () => {
    const userCreated = await service.createCustomWritingSkill({
      name: 'pace-control',
      scope: 'user',
      description: 'User pacing guidance.',
      displayName: '节奏控制',
      stage: 'planning',
      content: 'User copy.',
    })
    expect(userCreated).toMatchObject({ success: true, skill: { source: 'user' } })
    const userFile = path.join(velaHome, 'skills', 'pace-control', 'SKILL.md')
    const projectFile = path.join(projectRoot, '.vela', 'skills', 'pace-control', 'SKILL.md')

    const projectCreated = await service.createCustomWritingSkill({
      name: 'pace-control',
      scope: 'project',
      projectPath: projectRoot,
      description: 'Project pacing guidance.',
      displayName: '项目节奏',
      stage: 'review',
      content: 'Project copy.',
    })
    expect(projectCreated).toMatchObject({
      success: true,
      skill: { name: 'pace-control', source: 'project' },
    })
    expect(fs.existsSync(projectFile)).toBe(true)
    expect(inspectSkill(userFile).content).toBe('User copy.')
    expect(inspectSkill(projectFile).content).toBe('Project copy.')

    // A project copy with the same name is the one updated; metadata not supplied by the caller stays intact.
    const projectUpdated = await service.updateCustomWritingSkill({
      name: 'pace-control',
      projectPath: projectRoot,
      content: 'Project copy revised for slow chapters.',
    })
    expect(projectUpdated.success).toBe(true)
    expect(inspectSkill(projectFile)).toMatchObject({
      content: 'Project copy revised for slow chapters.',
      metadata: {
        name: 'pace-control',
        description: 'Project pacing guidance.',
        displayName: '项目节奏',
        stage: 'review',
      },
    })
    expect(inspectSkill(userFile).content).toBe('User copy.')

    // A project without its own copy falls back to the user copy and leaves the project copy untouched.
    const userUpdated = await service.updateCustomWritingSkill({
      name: 'pace-control',
      projectPath: scratchProjectRoot,
      content: 'User copy revised.',
    })
    expect(userUpdated.success).toBe(true)
    expect(inspectSkill(userFile).content).toBe('User copy revised.')
    expect(inspectSkill(projectFile).content).toBe('Project copy revised for slow chapters.')

    const projectDeleted = await service.deleteCustomWritingSkill({
      name: 'pace-control',
      projectPath: projectRoot,
    })
    expect(projectDeleted.success).toBe(true)
    expect(fs.existsSync(path.join(projectRoot, '.vela', 'skills', 'pace-control'))).toBe(false)
    expect(fs.existsSync(userFile)).toBe(true)
    expect(inspectSkill(userFile).content).toBe('User copy revised.')

    const userDeleted = await service.deleteCustomWritingSkill({
      name: 'pace-control',
      projectPath: scratchProjectRoot,
    })
    expect(userDeleted.success).toBe(true)
    expect(fs.existsSync(path.join(velaHome, 'skills', 'pace-control'))).toBe(false)
  })

  it('rejects unsafe or spec-invalid names and unknown skills without writing or deleting outside the owned skill roots', async () => {
    for (const name of ['../outside', 'Bad Name', '-leading', 'trailing-']) {
      const created = await service.createCustomWritingSkill({
        name,
        scope: 'project',
        projectPath: projectRoot,
        content: 'Unsafe name.',
      })
      expect(created.success).toBe(false)
      if (created.success) throw new Error('Expected the unsafe skill name to be rejected')
      expect(created.error).toBeTruthy()
    }
    expect(fs.existsSync(path.join(workspaceRoot, 'outside'))).toBe(false)
    expect(fs.existsSync(path.join(workspaceRoot, 'outside', 'SKILL.md'))).toBe(false)
    expect(fs.existsSync(path.join(projectRoot, '.vela'))).toBe(false)

    const keptDirectory = path.join(projectRoot, '.vela', 'skills', 'keep-me')
    fs.mkdirSync(keptDirectory, { recursive: true })
    fs.writeFileSync(path.join(keptDirectory, 'SKILL.md'), 'Keep this unrelated skill.', 'utf8')

    const traversalDelete = await service.deleteCustomWritingSkill({
      name: '../keep-me',
      projectPath: projectRoot,
    })
    expect(traversalDelete.success).toBe(false)
    expect(fs.readFileSync(path.join(keptDirectory, 'SKILL.md'), 'utf8')).toBe('Keep this unrelated skill.')

    const missingUpdate = await service.updateCustomWritingSkill({
      name: 'never-created',
      projectPath: projectRoot,
    })
    const missingDelete = await service.deleteCustomWritingSkill({
      name: 'never-created',
      projectPath: projectRoot,
    })
    expect(missingUpdate.success).toBe(false)
    expect(missingUpdate.error).toBeTruthy()
    expect(missingDelete.success).toBe(false)
    expect(missingDelete.error).toBeTruthy()
    expect(fs.existsSync(path.join(velaHome, 'skills', 'never-created'))).toBe(false)
    expect(fs.existsSync(path.join(projectRoot, '.vela', 'skills', 'never-created'))).toBe(false)
  })
})
