import { isProjectAgentsFileName } from '../../src/shared/project-agents-file'
import { writingLanguageText, type WritingLanguage } from '../../src/shared/writing-language'
import {
  ARCHITECTURE_RESOURCE,
  BLUEPRINT_RESOURCE,
  CHARACTERS_RESOURCE,
  NARRATIVE_THREADS_RESOURCE,
  PROJECT_INFORMATION_RESOURCE,
  UpdateLedgerRepository,
  type PendingUpdateNotice,
} from '../repositories/update-ledger-repository'

const conversationLocks = new Map<string, Promise<void>>()

export async function withConversationNoticeLock<T>(
  conversationId: string,
  operation: () => Promise<T> | T,
): Promise<T> {
  const previous = conversationLocks.get(conversationId) ?? Promise.resolve()
  let release: () => void = () => {}
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  conversationLocks.set(conversationId, previous.then(() => current))
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (conversationLocks.get(conversationId) === current) {
      conversationLocks.delete(conversationId)
    }
  }
}

export function formatUpdateNotice(
  notice: PendingUpdateNotice,
  language: WritingLanguage,
): string {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  if (notice.resourceKey === PROJECT_INFORMATION_RESOURCE) {
    const since = notice.previousRevision > 0 ? notice.previousRevision : Math.max(1, notice.revision - 1)
    return text(
      `项目信息已更新到修订 ${notice.revision}。请调用 read_project_information（since_revision: ${since}）读取差异。`,
      `Project information updated to revision ${notice.revision}. Call read_project_information (since_revision: ${since}) to read the diff.`,
    )
  }
  if (notice.resourceKey === ARCHITECTURE_RESOURCE) {
    return text(
      `故事架构已更新到修订 ${notice.revision}。请调用 read_architecture 读取全文。`,
      `Story architecture updated to revision ${notice.revision}. Call read_architecture for the full text.`,
    )
  }
  if (notice.resourceKey === BLUEPRINT_RESOURCE) {
    const chapters = notice.changedChapters
    if (chapters.length === 1) {
      return text(
        `第 ${chapters[0]} 章细纲已更新。请调用 read_blueprint（chapter_number: ${chapters[0]}）。`,
        `Chapter ${chapters[0]} blueprint updated. Call read_blueprint (chapter_number: ${chapters[0]}).`,
      )
    }
    if (chapters.length > 1) {
      return text(
        `第 ${chapters.join('、')} 章细纲已更新。请按章调用 read_blueprint，或先用 read_project_state 查看蓝图清单后再按章读取。`,
        `Blueprints for chapters ${chapters.join(', ')} updated. Call read_blueprint for each chapter, or list blueprints with read_project_state first.`,
      )
    }
    return text(
      `章节细纲已更新到修订 ${notice.revision}。请调用 read_project_state 查看蓝图清单，再按章调用 read_blueprint。`,
      `Chapter blueprints updated to revision ${notice.revision}. Call read_project_state for the blueprint list, then read_blueprint per chapter.`,
    )
  }
  if (notice.resourceKey === CHARACTERS_RESOURCE) {
    return text(
      `角色名册已更新到修订 ${notice.revision}。请调用 manage_characters 读取。`,
      `Character roster updated to revision ${notice.revision}. Call manage_characters to read it.`,
    )
  }
  if (notice.resourceKey === NARRATIVE_THREADS_RESOURCE) {
    return text(
      `叙事线已更新到修订 ${notice.revision}。请调用 read_narrative_threads 读取。`,
      `Narrative threads updated to revision ${notice.revision}. Call read_narrative_threads to read them.`,
    )
  }
  if (notice.resourceKey.startsWith('file:')) {
    const relativePath = notice.resourceKey.slice('file:'.length)
    const watchedName = relativePath.replace(/\\/g, '/')
    if (isProjectAgentsFileName(watchedName)) {
      if (notice.deleted) {
        return text(
          `规则文档 ${watchedName} 已删除。请调用 read_file 确认该文件已不存在。`,
          `Rules document ${watchedName} was deleted. Call read_file to confirm the file no longer exists.`,
        )
      }
      return text(
        `规则文档 ${watchedName} 已更新到修订 ${notice.revision}。请调用 read_file（file_path: "${watchedName}"）读取最新内容。`,
        `Rules document ${watchedName} updated to revision ${notice.revision}. Call read_file (file_path: "${watchedName}") to read the latest text.`,
      )
    }
    if (notice.deleted) {
      return text(
        `监听路径 ${relativePath} 已删除。该文件已不存在，可用 list_files 核对当前目录。`,
        `Watched path ${relativePath} was deleted. The file no longer exists; use list_files to inspect the current directory.`,
      )
    }
    return text(
      `监听文件 ${relativePath} 已更新到修订 ${notice.revision}。请调用 read_file 读取。`,
      `Watched file ${relativePath} updated to revision ${notice.revision}. Call read_file to read it.`,
    )
  }
  return text(
    `资源 ${notice.resourceKey} 已更新到修订 ${notice.revision}。`,
    `Resource ${notice.resourceKey} updated to revision ${notice.revision}.`,
  )
}

export function unreadProjectInformationSentence(
  conversationId: string,
  language: WritingLanguage,
): string | null {
  try {
    if (UpdateLedgerRepository.hasReadCurrentProjectInformation(conversationId)) return null
    const revision = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    return writingLanguageText(
      language,
      `本会话尚未读取项目信息，当前修订号是 ${revision}。`,
      `This conversation has not read project information yet. The current revision is ${revision}.`,
    )
  } catch {
    return null
  }
}

export function takePendingNoticeText(
  conversationId: string,
  language: WritingLanguage,
): string {
  const pending = UpdateLedgerRepository.listPendingNotices(conversationId)
  if (pending.length === 0) return ''
  const lines = pending.map(notice => formatUpdateNotice(notice, language))
  for (const notice of pending) {
    UpdateLedgerRepository.markConversationNotified(conversationId, notice.resourceKey, notice.revision)
  }
  return lines.join('\n')
}

export function resourceKeyForSuccessfulRead(
  toolName: string,
  params: Record<string, unknown>,
): string | null {
  if (toolName === 'read_project_information') return PROJECT_INFORMATION_RESOURCE
  if (toolName === 'read_architecture') return ARCHITECTURE_RESOURCE
  if (toolName === 'read_blueprint') return BLUEPRINT_RESOURCE
  if (toolName === 'manage_characters') return CHARACTERS_RESOURCE
  if (toolName === 'read_narrative_threads') return NARRATIVE_THREADS_RESOURCE
  if (toolName === 'read_file') {
    const filePath = typeof params.file_path === 'string'
      ? params.file_path
      : typeof params.path === 'string' ? params.path : ''
    return filePath ? `file:${filePath.replace(/\\/g, '/')}` : null
  }
  return null
}

export function resourceKeysForSuccessfulWrite(
  toolName: string,
  params: Record<string, unknown>,
): string[] {
  if (toolName === 'novel_config') return [PROJECT_INFORMATION_RESOURCE]
  if (toolName === 'story_architecture') return [ARCHITECTURE_RESOURCE]
  if (toolName === 'propose_chapter_blueprint') return [BLUEPRINT_RESOURCE]
  if (toolName === 'manage_characters') return [CHARACTERS_RESOURCE]
  if (toolName === 'manage_narrative_threads') return [NARRATIVE_THREADS_RESOURCE]
  if (toolName === 'write' || toolName === 'edit') {
    const filePath = typeof params.path === 'string' ? params.path : ''
    return filePath ? [`file:${filePath.replace(/\\/g, '/')}`] : []
  }
  return []
}
