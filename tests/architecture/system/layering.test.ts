import { describe, expect, it } from 'vitest'
import {
  buildValueGraph,
  layerOf,
  loadSources,
  reachableTargets,
  tarjanSccs,
} from '../helpers/dependency-graph'

/**
 * 分层规则测试：用可执行检查守住模块之间的依赖方向。
 *
 * 每条规则对应一条架构约束，违规时测试直接失败并列出证据路径：
 *  R1 状态层、服务层、共享层不得依赖界面组件（components）。
 *  R2 共享契约层不得依赖状态仓库、服务层或界面组件。
 *  R3 主进程的运行时依赖链不得进入界面层的通信、状态、视图或应用编排代码
 *     （ipc-client、stores、application、components）。
 *  R4 根级辅助代码（hooks/utils/lib/tokens/i18n）不得依赖业务层。
 *  R5 运行时依赖约束：
 *     R5a 共享代码与主进程代码的运行时依赖不得形成循环。
 *     R5b 全仓库（src 与 electron）的运行时依赖不得形成循环；
 *         新增任何静态值依赖或动态 import() 循环都会失败。
 * 进一步的双向依赖和基础设施泄漏由同目录 coupling.test.ts 的 R6–R11 检查。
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

describe('架构测试：整体分层与运行时依赖', () => {
  const sources = loadSources()

  it('状态层、服务层和共享层不得依赖界面组件（规则 R1）', () => {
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

  it('共享契约层不得依赖状态仓库、服务层或界面组件，仅导入类型也不行（规则 R2）', () => {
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

  it('根级辅助代码不得依赖界面组件、状态仓库或服务层（规则 R4）', () => {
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

  it('主进程运行时依赖链不得进入界面层的通信、状态或视图代码（规则 R3）', () => {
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

  it('共享代码与主进程代码的运行时依赖不得形成循环（规则 R5a）', () => {
    const valueGraph = buildValueGraph(sources.filter(file =>
      VALUE_EDGE_ROOTS.some(prefix => file.rel.startsWith(prefix))))
    const sccs = tarjanSccs(valueGraph)
    expect(sccs, `shared/electron 出现运行时环：\n${sccs.map(c => c.join(' <-> ')).join('\n')}`).toEqual([])
  })

  it('全仓库运行时代码的依赖不得形成循环（规则 R5b）', () => {
    const valueGraph = buildValueGraph(sources)
    const sccs = tarjanSccs(valueGraph)
    expect(sccs, `运行时依赖图出现环：\n${sccs.map(c => c.join(' <-> ')).join('\n')}`).toEqual([])
  })
})
