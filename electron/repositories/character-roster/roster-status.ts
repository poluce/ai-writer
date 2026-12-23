/**
 * Pure classification of the persisted roster meta, cards and projection into
 * the reader-facing status. Keeping this separate from SQL reads makes the
 * fail-closed consistency rules directly testable.
 */
import type {
  CharacterRosterEntry,
  CharacterRosterMigrationState,
  CharacterRosterStatus,
} from '../../../src/shared/character-roster'
import { hashRosterText, rosterFactHash } from './roster-projection'

export interface RosterStatusMeta {
  migration_state: CharacterRosterMigrationState
  legacy_markdown: string
  projection_hash: string
  fact_hash: string
}

/**
 * 严格区分“可安全使用的既有角色卡”和“需要作者显式修复的旧 Markdown”。
 * 所有自动打开/读取路径只做分类，绝不在这里写入或解析旧文本。
 */
export function deriveRosterStatus(
  meta: RosterStatusMeta,
  entries: readonly CharacterRosterEntry[],
  renderedMarkdown: string,
  currentProjection: string,
): CharacterRosterStatus {
  switch (meta.migration_state) {
    case 'empty':
      return entries.length === 0 && !meta.legacy_markdown.trim() && !currentProjection.trim()
        ? 'empty'
        : 'inconsistent'
    case 'legacy_cards_preserved':
      // 已有角色卡本身是受保护的结构化事实，但旧项目还未用这些事实重建
      // 确定性只读图谱。不能在打开项目时自动写入，也不能直接标记 ready。
      return 'inconsistent'
    case 'legacy_markdown_pending':
      return entries.length === 0 && !!meta.legacy_markdown.trim()
        ? 'legacy_repair_required'
        : 'inconsistent'
    case 'ready': {
      // #83 起，read/commit 是唯一写入 seam。事实哈希必须与表内角色卡一致。
      // 若角色卡未改、库内投影也仍与当时哈希相符，只是展示文案随标签或语言
      // 重绘，则视为可继续写入；下一次 commit 会按当前规则重写投影。
      const factsMatch = meta.fact_hash === rosterFactHash([...entries])
      if (!factsMatch) return 'inconsistent'
      const storedProjectionIntact = meta.projection_hash === hashRosterText(currentProjection)
      const rendererCurrent = (
        meta.projection_hash === hashRosterText(renderedMarkdown)
        && currentProjection === renderedMarkdown
      )
      if (rendererCurrent) return entries.length > 0 ? 'ready' : 'empty'
      // 角色卡未改、库内投影也仍是当时写下的原文，只是当前渲染标签变了。
      if (storedProjectionIntact && entries.length > 0 && renderedMarkdown !== currentProjection) {
        return 'ready'
      }
      return 'inconsistent'
    }
  }
}
