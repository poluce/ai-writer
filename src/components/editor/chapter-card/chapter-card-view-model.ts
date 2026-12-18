/**
 * 章节细纲卡片视图模型 — 纯状态派生与展示校验。
 *
 * 只做类型收窄、列表筛选、目录联动和按钮可用性推导，不依赖 React、store 或 IPC；
 * 由 ChapterCardEditor 及其子组件组合，并在 Node 测试中直接覆盖。
 */

import type { ChapterBlueprint } from '../../../services/blueprint-domain'
import { ROLE_ORDER } from '../chapter-card-shared'

export type AutoSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

export type LedgerDensity = 'read' | 'compact'

/** 条目呈现模式：原地编辑优先于当前阅读密度。 */
export type ChapterCardEntryMode = LedgerDensity | 'edit'

/** 与组件内联双语 `text(zh, en)` 同型的本地化函数。 */
export type LocalizeText = (zhCNText: string, enUSText: string) => string

export const AUTO_SAVE_DELAY_MS = 700
export const FILTER_ALL = 'all'
export const FILTER_GUIDANCE = 'guidance'

export interface ChapterCardFilters {
  roleFilter: string
  searchQuery: string
}

export interface ChapterCardCapabilityInput {
  projectDataReady: boolean
  authorityError: string | null
  nextWriteChapter: number | null
  blueprintCount: number
  saving: boolean
}

export interface ChapterCardCapabilities {
  canPlanBlueprints: boolean
  canAddChapter: boolean
  canClearAllBlueprints: boolean
}

export interface ChapterAdditionPlan {
  /** 本次手动新建应使用的章节号。 */
  chapterNumber: number
  /** 权威定稿给出的下一待写章节号。 */
  nextWriteChapter: number
  /** 下一待写章节已有细纲，因此本次改为追加到既有最大章节之后。 */
  authoritativeBlueprintExists: boolean
}

export interface ChapterScrollSpyEntry {
  chapterNumber: number
  /** 条目根节点相对视口的顶部坐标。 */
  top: number
}

export interface ChapterScrollSpyBounds {
  firstChapterNumber: number
  lastChapterNumber: number
}

export interface ChapterScrollSpyMetrics {
  threshold: number
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}

const AUTO_SAVE_LABELS: Record<AutoSaveState, readonly [zhCNText: string, enUSText: string]> = {
  idle: ['已自动保存', 'Saved automatically'],
  saved: ['已自动保存', 'Saved automatically'],
  pending: ['待保存', 'Unsaved'],
  saving: ['保存中…', 'Saving…'],
  error: ['保存失败', 'Save failed'],
}

/**
 * 脏章节存在但自动保存状态仍停在 idle（例如刚从账本恢复草稿）时，显示为待保存。
 */
export function resolveDisplayedAutoSaveState(
  autoSaveState: AutoSaveState,
  dirtyChapterCount: number,
): AutoSaveState {
  return dirtyChapterCount > 0 && autoSaveState === 'idle' ? 'pending' : autoSaveState
}

export function resolveAutoSaveLabel(state: AutoSaveState, text: LocalizeText): string {
  const [zhCNText, enUSText] = AUTO_SAVE_LABELS[state]
  return text(zhCNText, enUSText)
}

/** 已保存或无脏章节时展示对勾图标。 */
export function isAutoSaveSettled(state: AutoSaveState): boolean {
  return state === 'saved' || state === 'idle'
}

/**
 * 筛选芯片顺序：先按既有角色顺序展示出现过的角色，再把不在顺序表中的
 * AI 自定义角色按首次出现顺序追加，保证非标准角色（如「开端」）仍可筛选。
 */
export function deriveAvailableRoles(blueprints: readonly ChapterBlueprint[]): string[] {
  const present = new Set(blueprints.map(blueprint => blueprint.role).filter(Boolean))
  const ordered = ROLE_ORDER.filter(role => present.has(role))
  for (const role of present) {
    if (!ordered.includes(role)) ordered.push(role)
  }
  return ordered
}

export function hasAnyAuthorGuidance(blueprints: readonly ChapterBlueprint[]): boolean {
  return blueprints.some(blueprint => Boolean(blueprint.userGuidance.trim()))
}

function matchesChapterBlueprintFilter(
  blueprint: ChapterBlueprint,
  roleFilter: string,
  trimmedSearch: string,
): boolean {
  if (roleFilter === FILTER_GUIDANCE && !blueprint.userGuidance.trim()) return false
  if (roleFilter !== FILTER_ALL && roleFilter !== FILTER_GUIDANCE && blueprint.role !== roleFilter) {
    return false
  }
  if (!trimmedSearch) return true
  return (
    String(blueprint.chapterNumber).includes(trimmedSearch)
    || blueprint.title.toLowerCase().includes(trimmedSearch)
    || blueprint.purpose.toLowerCase().includes(trimmedSearch)
    || blueprint.keyEvents.toLowerCase().includes(trimmedSearch)
    || blueprint.suspenseHook.toLowerCase().includes(trimmedSearch)
    || blueprint.characters.some(character => character.toLowerCase().includes(trimmedSearch))
  )
}

/**
 * 角色/微操筛选与全文搜索同时生效；搜索命中章节号、标题、目标、关键事件、
 * 悬念钩子或出场角色，大小写不敏感且忽略首尾空白。
 */
export function filterChapterBlueprints(
  blueprints: readonly ChapterBlueprint[],
  { roleFilter, searchQuery }: ChapterCardFilters,
): ChapterBlueprint[] {
  const trimmedSearch = searchQuery.trim().toLowerCase()
  return blueprints.filter(blueprint => matchesChapterBlueprintFilter(
    blueprint,
    roleFilter,
    trimmedSearch,
  ))
}

export function resolveChapterEntryMode(
  editingChapterNumber: number | null,
  density: LedgerDensity,
  chapterNumber: number,
): ChapterCardEntryMode {
  return editingChapterNumber === chapterNumber ? 'edit' : density
}

/** 目录高亮：显式滚动到的章节优先，否则默认高亮当前筛选列表的第一章。 */
export function isTocChapterActive(
  activeTocChapter: number | null,
  chapterNumber: number,
  firstVisibleChapterNumber: number,
): boolean {
  return activeTocChapter === chapterNumber
    || (activeTocChapter === null && chapterNumber === firstVisibleChapterNumber)
}

/**
 * 远端刷新完成后校正目录选择：原选择仍存在则保留；否则回落到第一章。
 * 空列表不改变原选择。
 */
export function resolveActiveTocChapterAfterLoad(
  previous: number | null,
  blueprints: readonly ChapterBlueprint[],
): number | null {
  if (blueprints.length === 0) return previous
  if (previous !== null && blueprints.some(blueprint => blueprint.chapterNumber === previous)) {
    return previous
  }
  return blueprints[0].chapterNumber
}

/** 删除章节后，仅当目录高亮指向被删章节时回落到剩余列表首章（或空）。 */
export function resolveActiveTocChapterAfterRemoval(
  activeTocChapter: number | null,
  removedChapterNumber: number,
  remainingBlueprints: readonly ChapterBlueprint[],
): number | null {
  if (activeTocChapter !== removedChapterNumber) return activeTocChapter
  return remainingBlueprints[0]?.chapterNumber ?? null
}

/**
 * 页面滚动时的目录高亮：取顶部越过阈值 anchor 的最后一个条目；
 * 触底（距底部 24px 内）时强制高亮最后一个可见条目。
 */
export function resolveActiveTocChapterFromScroll(
  entries: readonly ChapterScrollSpyEntry[],
  { firstChapterNumber, lastChapterNumber }: ChapterScrollSpyBounds,
  { threshold, scrollTop, clientHeight, scrollHeight }: ChapterScrollSpyMetrics,
): number {
  let next = firstChapterNumber
  for (const entry of entries) {
    if (entry.top <= threshold) next = entry.chapterNumber
  }
  if (scrollTop + clientHeight >= scrollHeight - 24) {
    next = lastChapterNumber
  }
  return next
}

/**
 * 手动新建章节的章节号决策：
 * - 权威下一章尚无细纲：直接使用权威章节号；
 * - 权威下一章已有细纲：在权威章节号与既有最大章节号之后追加一章，
 *   写作入口仍保持权威下一章。
 * 权威下一章不可用时返回 null，由调用方提示用户先修复定稿章节。
 */
export function planChapterAddition(
  blueprints: readonly ChapterBlueprint[],
  nextWriteChapter: number | null,
): ChapterAdditionPlan | null {
  if (nextWriteChapter === null) return null
  const authoritativeBlueprintExists = blueprints.some(
    blueprint => blueprint.chapterNumber === nextWriteChapter,
  )
  const chapterNumber = authoritativeBlueprintExists
    ? Math.max(nextWriteChapter, ...blueprints.map(blueprint => blueprint.chapterNumber)) + 1
    : nextWriteChapter
  return {
    chapterNumber,
    nextWriteChapter,
    authoritativeBlueprintExists,
  }
}

/**
 * 页头与空态操作按钮的可用性推导，集中避免各渲染分支出现不一致的禁用条件。
 * 清空全部仅在有可见细纲、项目数据就绪且没有保存进行中时可用。
 */
export function deriveChapterCardCapabilities({
  projectDataReady,
  authorityError,
  nextWriteChapter,
  blueprintCount,
  saving,
}: ChapterCardCapabilityInput): ChapterCardCapabilities {
  const hasAuthorityError = Boolean(authorityError)
  return {
    canPlanBlueprints: projectDataReady && !hasAuthorityError,
    canAddChapter: projectDataReady && nextWriteChapter !== null && !hasAuthorityError,
    canClearAllBlueprints: !saving && blueprintCount > 0 && projectDataReady,
  }
}
