/**
 * `manage_characters` action vocabulary and pure action-parsing helpers.
 *
 * Aliases intentionally stay centralized here: write detection and dispatch
 * must agree on the same raw-string normalization as the original tool.
 */
export const CHARACTER_ACTIONS = [
  'read',
  'track_appearances',
  'read_knowledge',
  'update_knowledge',
  'create',
  'batch_create',
  'update',
  'rename',
  'update_relationship',
  'delete',
  'repair',
] as const

export type ManageCharactersAction = typeof CHARACTER_ACTIONS[number]

const READ_ACTION_ALIASES: ReadonlySet<string> = new Set([
  'read',
  '读取',
  '查看',
  'list',
  '列表',
])

const TRACK_APPEARANCE_ACTION_ALIASES: ReadonlySet<string> = new Set([
  'track_appearances',
  '出场追踪',
  '出场',
])

const READ_KNOWLEDGE_ACTION_ALIASES: ReadonlySet<string> = new Set([
  'read_knowledge',
  '知情查询',
  '知情矩阵',
])

/** Normalize the raw `action` parameter exactly as the tool layer always has. */
export function rawManageCharactersAction(params: Record<string, unknown>): string {
  return String(params.action || 'read').toLowerCase().trim()
}

/** 判定某次 manage_characters 调用是否为写入操作。 */
export function isManageCharactersWrite(params: Record<string, unknown>): boolean {
  const rawAction = rawManageCharactersAction(params)
  return !(
    READ_ACTION_ALIASES.has(rawAction)
    || TRACK_APPEARANCE_ACTION_ALIASES.has(rawAction)
    || READ_KNOWLEDGE_ACTION_ALIASES.has(rawAction)
  )
}

/**
 * Resolve the effective action for execution.
 *
 * Unknown actions fall through to `read` for execution (the historical
 * behavior), while `isManageCharactersWrite` still treats them as writes so
 * read-only assistants cannot use them to bypass the guard.
 */
export function resolveManageCharactersAction(params: Record<string, unknown>): ManageCharactersAction {
  const rawAction = rawManageCharactersAction(params)

  if (TRACK_APPEARANCE_ACTION_ALIASES.has(rawAction)) return 'track_appearances'
  if (READ_KNOWLEDGE_ACTION_ALIASES.has(rawAction)) return 'read_knowledge'
  if (rawAction === 'update_knowledge' || rawAction === '更新知情' || rawAction === '登记知情') return 'update_knowledge'
  if (rawAction === 'rename' || rawAction === '改名') return 'rename'
  if (rawAction === 'update_relationship' || rawAction === '关系维护') return 'update_relationship'
  if (rawAction === 'batch_create' || rawAction === '批量创建') return 'batch_create'
  if (rawAction === 'create' || rawAction === '创建' || rawAction === '新建') return 'create'
  if (rawAction === 'delete' || rawAction === '删除') return 'delete'
  if (rawAction === 'update' || rawAction === '修改' || rawAction === '更新') return 'update'
  if (rawAction === 'repair' || rawAction === '修复' || rawAction === '修复名单') return 'repair'
  return 'read'
}
