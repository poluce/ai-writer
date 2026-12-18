import fsp from 'node:fs/promises'
import path from 'node:path'

import { logFailure } from '../../../src/shared/fail-log'
import {
  listPiSessionFiles,
  readPiSessionFileHeader,
  type PiSessionFileHeader,
} from '../agent-session-store'

/** 一个旧 v4 / vela-v1 会话文件候选项：绝对路径 + 只读解析出的文件头。 */
export interface LegacyFileCandidate {
  filePath: string
  header: PiSessionFileHeader
}

/**
 * 与旧 store 一致：扁平文件 `<sessionsRoot>/<id>.jsonl` 优先，其次修改时间更新的嵌套文件；
 * 修改时间相同再按 filePath 升序，保证迁移来源确定。
 */
export function sortLegacyCandidates(
  candidates: readonly LegacyFileCandidate[],
  sessionsRoot: string,
): LegacyFileCandidate[] {
  const flatRoot = path.resolve(sessionsRoot)
  const isFlat = (candidate: LegacyFileCandidate): boolean => (
    path.dirname(path.resolve(candidate.filePath)) === flatRoot
  )
  return [...candidates].sort((a, b) => {
    const aFlat = isFlat(a)
    const bFlat = isFlat(b)
    if (aFlat !== bFlat) return aFlat ? -1 : 1
    if (a.header.modifiedAt !== b.header.modifiedAt) return b.header.modifiedAt - a.header.modifiedAt
    return a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0
  })
}

/**
 * 删除会话时能否清理该旧来源文件：必须严格位于 sessionsRoot 内部（非根目录、不越界），
 * 且扩展名为 `.jsonl`（大小写不敏感）。只读迁移不会调用这里。
 */
export function isRemovableLegacySource(filePath: string, sessionsRoot: string): boolean {
  const resolved = path.resolve(filePath)
  const relative = path.relative(path.resolve(sessionsRoot), resolved)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false
  return resolved.toLowerCase().endsWith('.jsonl')
}

/**
 * 旧会话来源的只读发现与删除清理。扫描逐文件容错：单个坏文件只记录失败并跳过，
 * 不影响同一项目里的其它旧会话；写盘/删除只发生在显式删除会话时。
 */
export class LegacySessionScanner {
  constructor(private readonly sessionsRoot: string) {}

  /** 扫描所有旧会话文件并按 header.id 分组；没有可读 header 的文件被跳过。 */
  async scanGroups(): Promise<Map<string, LegacyFileCandidate[]>> {
    const groups = new Map<string, LegacyFileCandidate[]>()
    const files = await listPiSessionFiles(this.sessionsRoot)
    for (const filePath of files) {
      try {
        const header = await readPiSessionFileHeader(filePath)
        if (!header) continue
        const candidate: LegacyFileCandidate = { filePath: path.resolve(filePath), header }
        const list = groups.get(header.id)
        if (list) list.push(candidate)
        else groups.set(header.id, [candidate])
      } catch (error) {
        logFailure('Agent', 'failed to read conversation session header', error, { filePath })
      }
    }
    return groups
  }

  /** 只扫描指定会话 id 的旧文件候选（打开/创建/删除单个会话时用，不读其它会话 header）。 */
  async scanCandidatesFor(conversationId: string): Promise<LegacyFileCandidate[]> {
    const files = await listPiSessionFiles(this.sessionsRoot)
    const candidates: LegacyFileCandidate[] = []
    for (const filePath of files) {
      try {
        const header = await readPiSessionFileHeader(filePath)
        if (!header || header.id !== conversationId) continue
        candidates.push({ filePath: path.resolve(filePath), header })
      } catch (error) {
        logFailure('Agent', 'failed to read conversation session header', error, { filePath })
      }
    }
    return candidates
  }

  sortCandidates(candidates: readonly LegacyFileCandidate[]): LegacyFileCandidate[] {
    return sortLegacyCandidates(candidates, this.sessionsRoot)
  }

  isRemovableSource(filePath: string): boolean {
    return isRemovableLegacySource(filePath, this.sessionsRoot)
  }

  /**
   * 尽力清理给定旧来源文件：越界/非 `.jsonl` 的路径拒绝删除并记录；单个删除失败不抛出，
   * 以便随后的索引移除仍能执行（防止已删除会话在下次 list 时复活）。
   */
  async removeSources(paths: Iterable<string>, conversationId: string): Promise<void> {
    for (const legacyPath of paths) {
      if (!this.isRemovableSource(legacyPath)) {
        logFailure('Agent', 'refusing to delete legacy source outside the sessions root', undefined, {
          conversationId,
          legacyPath,
        })
        continue
      }
      try {
        await fsp.rm(legacyPath, { force: true })
      } catch (error) {
        logFailure('Agent', 'failed to remove legacy conversation source', error, { conversationId, legacyPath })
      }
    }
  }
}
