/** 角色卡与角色名单领域 db:* 子注册器。 */
import type { CharacterRosterCommitRequest } from '../../../src/shared/character-roster'
import { CharacterRepository } from '../../repositories/character-repository'
import { CharacterRosterRepository } from '../../repositories/character-roster-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerCharacterDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:character-get-all', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return CharacterRepository.getAll()
  })

  register('db:character-roster-read', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return CharacterRosterRepository.read()
  })

  register('db:character-roster-commit', async (
    _event,
    request: CharacterRosterCommitRequest,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return { success: true, receipt: CharacterRosterRepository.commit(request) }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })
}
