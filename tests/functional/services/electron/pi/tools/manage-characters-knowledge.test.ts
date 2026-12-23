import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { projectAccess } from '../../../../../../electron/services/project-access'
import { CharacterRepository } from '../../../../../../electron/repositories/character-repository'
import { createManageCharactersTool } from '../../../../../../electron/pi/tools/manage-characters.tool.ts'

let projectRoot = ''

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const first = result.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-knowledge-'))
  initProjectDatabase(projectRoot)
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
  CharacterRepository.upsert({
    name: '顾晨',
    role: 'protagonist',
    gender: '',
    age: '',
    appearance: '',
    personality: '',
    background: '',
    abilities: '',
    motivation: '',
    relationships: '',
    arc: '',
    notes: '',
  })
  CharacterRepository.upsert({
    name: '高远',
    role: 'supporting',
    gender: '',
    age: '',
    appearance: '',
    personality: '',
    background: '',
    abilities: '',
    motivation: '',
    relationships: '',
    arc: '',
    notes: '',
  })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('manage_characters 知情矩阵', () => {
  it('records who knows or misunderstands a story fact and can read it back', async () => {
    const tool = createManageCharactersTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))

    await tool.execute('k1', {
      action: 'update_knowledge',
      character_name: '顾晨',
      fact_key: 'phone_secret',
      fact_summary: '顾晨持有装着本地模型的手机',
      knowledge_state: 'knows',
      chapter_number: 1,
      knowledge_evidence: '他按灭了那部手机',
    })
    await tool.execute('k2', {
      action: 'update_knowledge',
      character_name: '高远',
      fact_key: 'phone_secret',
      knowledge_state: 'misinformed',
      chapter_number: 2,
      knowledge_evidence: '高远以为那只是普通手机',
    })

    const result = await tool.execute('k3', { action: 'read_knowledge', fact_key: 'phone_secret' })
    expect(textOf(result)).toContain('顾晨 / phone_secret：知道')
    expect(textOf(result)).toContain('高远 / phone_secret：误信')
  })

  it('names the missing fields when a knowledge update is incomplete', async () => {
    const tool = createManageCharactersTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))
    await expect(tool.execute('k4', {
      action: 'update_knowledge',
      character_name: '顾晨',
    })).rejects.toThrow('update_knowledge 缺少 fact_key、knowledge_state')
  })
})
