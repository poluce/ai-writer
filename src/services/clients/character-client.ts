/**
 * character 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbCharacterRosterCommit(...args: AllInvokeChannels['db:character-roster-commit']['args']): Promise<AllInvokeChannels['db:character-roster-commit']['return']> {
  return ipc.invoke('db:character-roster-commit', ...args)
}
export function dbCharacterRosterCommitWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:character-roster-commit']['args']): Promise<AllInvokeChannels['db:character-roster-commit']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:character-roster-commit', ...args)
}

export function dbCharacterRosterRead(...args: AllInvokeChannels['db:character-roster-read']['args']): Promise<AllInvokeChannels['db:character-roster-read']['return']> {
  return ipc.invoke('db:character-roster-read', ...args)
}
export function dbCharacterRosterReadWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:character-roster-read']['args']): Promise<AllInvokeChannels['db:character-roster-read']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:character-roster-read', ...args)
}

export function dbContinuitySaveCharacterStateCandidates(...args: AllInvokeChannels['db:continuity-save-character-state-candidates']['args']): Promise<AllInvokeChannels['db:continuity-save-character-state-candidates']['return']> {
  return ipc.invoke('db:continuity-save-character-state-candidates', ...args)
}
export function dbContinuitySaveCharacterStateCandidatesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:continuity-save-character-state-candidates']['args']): Promise<AllInvokeChannels['db:continuity-save-character-state-candidates']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:continuity-save-character-state-candidates', ...args)
}
