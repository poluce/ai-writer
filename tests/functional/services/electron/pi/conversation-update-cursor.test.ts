import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { AgentConversationStore } from '../../../../../electron/pi/agent-conversation-store'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import {
  PROJECT_INFORMATION_RESOURCE,
  UpdateLedgerRepository,
} from '../../../../../electron/repositories/update-ledger-repository'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-cursor-'))
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('潮门')
  UpdateLedgerRepository.ensureInitialized()
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('删除会话或清空对话后的更新游标', () => {
  it('deletes the conversation read cursor when the durable session is discarded so a reused id looks unread', async () => {
    const store = AgentConversationStore.forProject(projectRoot)
    await store.open('conv-clear', { create: true })
    UpdateLedgerRepository.advanceConversationRead('conv-clear', PROJECT_INFORMATION_RESOURCE)
    expect(UpdateLedgerRepository.hasReadCurrentProjectInformation('conv-clear')).toBe(true)

    await store.delete('conv-clear')
    expect(UpdateLedgerRepository.hasReadCurrentProjectInformation('conv-clear')).toBe(false)
    await store.close()
  })
})
