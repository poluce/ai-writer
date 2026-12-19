import { describe, expect, it } from 'vitest'
import {
  buildValueGraph,
  layerOf,
  loadSources,
  reachableTargets,
  tarjanSccs,
} from '../helpers/dependency-graph'

/**
 * 分层契约测试 — 模块间低耦合的可执行守护（fitness function）。
 *
 * 每条规则对应一条架构不变量，违规时直接红灯并打印证据路径：
 *  R1 状态层/服务层/共享层不得依赖视图层（components）
 *  R2 共享契约层不得依赖任何业务上层（stores/services/components）
 *  R3 主进程的运行时闭包不得进入渲染层传输/状态/视图/应用编排（ipc-client、stores、application、components）
 *  R4 根级辅助层（hooks/utils/lib/tokens/i18n）不得依赖业务层
 *  R5 运行时（值）依赖图约束：
 *     R5a shared 与 electron 子图必须是无环 DAG
 *     R5b 全图（src + electron）无环——新增任何静态值边或动态 import() 环都会红灯
 * 进一步的双向依赖/基础设施泄漏由同目录 coupling.test.ts 的 R6–R11 守护。
 */

const VALUE_EDGE_ROOTS = ['src/shared', 'electron']

const FORBIDDEN_VIEW_LAYERS: Record<string, string[]> = {
  application: ['src/components/'],
  stores: ['src/components/'],
  services: ['src/components/'],
  shared: ['src/components/'],
}
const SHARED_FORBIDDEN_PREFIXES = ['src/stores/', 'src/services/', 'src/application/', 'src/components/']
const HELPERS_FORBIDDEN_PREFIXES = ['src/application/', 'src/components/', 'src/stores/', 'src/services/']

describe('architecture / system / layering', () => {
  const sources = loadSources()

  it('R1: 状态层/服务层/共享层不得依赖视图层 components', () => {
    const violations: string[] = []
    for (const file of sources) {
      const forbidden = FORBIDDEN_VIEW_LAYERS[layerOf(file.rel)]
      if (!forbidden) continue
      for (const edge of file.imports) {
        if (forbidden.some(prefix => edge.target.startsWith(prefix))) {
          violations.push(`${file.rel} -> ${edge.target} [${edge.kind}]`)
        }
      }
    }
    expect(violations, `发现视图层反向依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('R2: 共享契约层不得依赖 stores/services/components（含类型边）', () => {
    const violations: string[] = []
    for (const file of sources) {
      if (layerOf(file.rel) !== 'shared') continue
      for (const edge of file.imports) {
        if (SHARED_FORBIDDEN_PREFIXES.some(prefix => edge.target.startsWith(prefix))) {
          violations.push(`${file.rel} -> ${edge.target} [${edge.kind}]`)
        }
      }
    }
    expect(violations, `共享层依赖了业务上层：\n${violations.join('\n')}`).toEqual([])
  })

  it('R4: 根级辅助层不得依赖 components/stores/services', () => {
    const violations: string[] = []
    for (const file of sources) {
      if (layerOf(file.rel) !== 'helpers') continue
      for (const edge of file.imports) {
        if (HELPERS_FORBIDDEN_PREFIXES.some(prefix => edge.target.startsWith(prefix))) {
          violations.push(`${file.rel} -> ${edge.target} [${edge.kind}]`)
        }
      }
    }
    expect(violations, `辅助层依赖了业务层：\n${violations.join('\n')}`).toEqual([])
  })

  it('R3: 主进程运行时闭包不得进入渲染层传输/状态/视图', () => {
    const valueGraph = buildValueGraph(sources)
    const violations: string[] = []
    for (const file of sources) {
      if (layerOf(file.rel) !== 'electron') continue
      for (const reached of reachableTargets(valueGraph, file.rel)) {
        const isRendererTransport = reached === 'src/services/ipc-client.ts'
        const isRendererStateOrView = reached.startsWith('src/stores/')
          || reached.startsWith('src/application/')
          || reached.startsWith('src/components/')
        if (isRendererTransport || isRendererStateOrView) {
          violations.push(`${file.rel} 运行时闭包包含 ${reached}`)
        }
      }
    }
    expect(violations, `主进程闭包进入渲染层：\n${[...new Set(violations)].join('\n')}`).toEqual([])
  })

  it('R5a: shared 与 electron 的运行时依赖图必须无环', () => {
    const valueGraph = buildValueGraph(sources.filter(file =>
      VALUE_EDGE_ROOTS.some(prefix => file.rel.startsWith(prefix))))
    const sccs = tarjanSccs(valueGraph)
    expect(sccs, `shared/electron 出现运行时环：\n${sccs.map(c => c.join(' <-> ')).join('\n')}`).toEqual([])
  })

  it('R5b: 运行时（值）依赖图全图无环', () => {
    const valueGraph = buildValueGraph(sources)
    const sccs = tarjanSccs(valueGraph)
    expect(sccs, `运行时依赖图出现环：\n${sccs.map(c => c.join(' <-> ')).join('\n')}`).toEqual([])
  })
})
