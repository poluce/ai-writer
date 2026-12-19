import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { dependencyRepositoryRoot, layerOf, loadSources, type ImportEdge, type SourceFile } from '../helpers/dependency-graph'
import {
  LEGACY_DATABASE_IMPORTERS,
  LEGACY_IPC_CLIENT_IMPORTERS,
  LEGACY_RAW_IPC_MOVED_IN_P1,
  LEGACY_RAW_IPC_FILES,
  LEGACY_SERVICE_STORE_EDGES,
  LEGACY_STORE_STORE_EDGES,
  LEGACY_UI_STORE_EDGES,
} from '../helpers/coupling-baseline'

/**
 * 耦合预算契约（ratchet）— 在 R1–R5“方向与无环”之外，收紧容易蔓延的跨层访问。
 *
 * 所有 *_BASELINE 清单只减不增：新代码必须满足最终规则；迁移阶段完成后清空对应基线。
 *  R6 services 不得依赖 stores / application / components
 *  R7 stores 不得依赖 application / components
 *  R8 通用 IPC 传输只能由领域客户端使用：
 *     R8a components/stores 不得直接导入 src/services/ipc-client.ts
 *     R8b src 中只有 src/services/clients/** 与 ipc-client.ts 可以写原始 channel 调用或 window.velaAPI
 *  R9 主进程仅 repository 与 database-lifecycle 适配层可以导入 electron/database.ts
 *  R10 components/ui 纯展示组件不得读取 stores
 *  R11 store→store 运行时值边只减不增：当前剩余边登记在基线中并注明原因
 */

const TRANSPORT = 'src/services/ipc-client.ts'
const CLIENTS_DIR = 'src/services/clients/'
const DATABASE_MODULE = 'electron/database.ts'
const RAW_RENDERER_IPC = /\bipc\.(?:invoke|invokeWithProjectSession|on|once|send)\s*\(|\bvelaAPI\b/

function edgeKey(file: string, edge: ImportEdge): string {
  return `${file} -> ${edge.target} [${edge.kind}]`
}

function unexpectedEdges(
  sources: SourceFile[],
  predicate: (file: SourceFile, edge: ImportEdge) => boolean,
  allowed: ReadonlySet<string>,
): string[] {
  const violations: string[] = []
  for (const file of sources) {
    for (const edge of file.imports) {
      if (!predicate(file, edge)) continue
      const key = edgeKey(file.rel, edge)
      if (!allowed.has(key)) violations.push(key)
    }
  }
  return violations.sort()
}

describe('architecture / system / coupling', () => {
  const sources = loadSources()

  it('R6: services 不得依赖 stores / application / components', () => {
    const violations = unexpectedEdges(
      sources,
      (file, edge) => layerOf(file.rel) === 'services'
        && (edge.target.startsWith('src/stores/')
          || edge.target.startsWith('src/application/')
          || edge.target.startsWith('src/components/')),
      LEGACY_SERVICE_STORE_EDGES,
    )
    expect(violations, `services 出现新的反向依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('R7: stores 不得依赖 application / components', () => {
    const violations = unexpectedEdges(
      sources,
      (file, edge) => layerOf(file.rel) === 'stores'
        && (edge.target.startsWith('src/application/') || edge.target.startsWith('src/components/')),
      new Set(),
    )
    expect(violations, `stores 出现上层反向依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('R8a: components/stores 不得直接导入通用 ipc-client（迁移基线只减不增）', () => {
    const violations: string[] = []
    for (const file of sources) {
      if (file.rel.startsWith('src/components/') || file.rel.startsWith('src/stores/')) {
        if (file.imports.some(edge => edge.target === TRANSPORT)
          && !LEGACY_IPC_CLIENT_IMPORTERS.has(file.rel)) {
          violations.push(file.rel)
        }
      }
    }
    expect(violations, `出现新的 ipc-client 直连：\n${violations.join('\n')}`).toEqual([])
  })

  it('R8b: 原始 IPC / velaAPI 调用只能位于领域客户端与传输层', () => {
    const violations: string[] = []
    for (const file of sources) {
      if (!file.rel.startsWith('src/')) continue
      if (file.rel === TRANSPORT || file.rel.startsWith(CLIENTS_DIR)) continue
      const source = readFileSync(path.join(dependencyRepositoryRoot, file.rel), 'utf8')
      if (!RAW_RENDERER_IPC.test(source)) continue
      if (!LEGACY_RAW_IPC_FILES.has(file.rel) && !LEGACY_RAW_IPC_MOVED_IN_P1.has(file.rel)) {
        violations.push(file.rel)
      }
    }
    expect(violations, `出现新的原始 IPC 访问：\n${violations.join('\n')}`).toEqual([])
  })

  it('R9: electron/database.ts 只能由 repository 与 database-lifecycle 适配层导入', () => {
    const violations: string[] = []
    for (const file of sources) {
      if (layerOf(file.rel) !== 'electron') continue
      for (const edge of file.imports) {
        if (edge.target !== DATABASE_MODULE) continue
        if (file.rel.startsWith('electron/repositories/')
          || file.rel === 'electron/database-lifecycle.ts'
          || file.rel === DATABASE_MODULE
          || LEGACY_DATABASE_IMPORTERS.has(file.rel)) continue
        violations.push(edgeKey(file.rel, edge))
      }
    }
    expect(violations, `database.ts 出现新的非仓库导入者：\n${violations.join('\n')}`).toEqual([])
  })

  it('R10: components/ui 纯展示组件不得读取 stores（迁移基线只减不增）', () => {
    const violations = unexpectedEdges(
      sources,
      (file, edge) => file.rel.startsWith('src/components/ui/') && edge.target.startsWith('src/stores/'),
      LEGACY_UI_STORE_EDGES,
    )
    expect(violations, `UI 基础组件出现新的 store 依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('R11: store→store 运行时值边不得超过 P5 基线（只减不增）', () => {
    const actual = sources
      .filter(file => layerOf(file.rel) === 'stores')
      .flatMap(file => file.imports
        .filter(edge => edge.kind === 'value' && layerOf(edge.target) === 'stores')
        .map(edge => edgeKey(file.rel, edge)))
      .sort()
    const baseline = [...LEGACY_STORE_STORE_EDGES].sort()
    const unexpected = actual.filter(key => !LEGACY_STORE_STORE_EDGES.has(key))
    expect(unexpected, `出现新的 store→store 运行时值边：\n${unexpected.join('\n')}`).toEqual([])
    const stale = baseline.filter(key => !actual.includes(key))
    expect(stale, `基线中的 store→store 值边已消除，请同步收缩 R11 基线：\n${stale.join('\n')}`).toEqual([])
    expect(actual.length, 'store→store 运行时值边数量不得超过 R11 基线').toBeLessThanOrEqual(baseline.length)
  })
})
