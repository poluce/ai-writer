import { describe, expect, it } from 'vitest'

import { loadSources, type ImportEdge } from '../helpers/dependency-graph'

/**
 * 界面模块边界：组件只通过应用层适配器读语言/发事件，纯展示组件不接状态与业务。
 * 不检查具体文案、界面模板写法或某个组件必须调用哪个函数。
 */

const sources = loadSources()
const EVENT_BUS = 'src/shared/event-bus.ts'
const LOCALE_STORE = 'src/stores/locale-store.ts'
const IPC_CLIENT = 'src/services/ipc-client.ts'
const components = sources.filter(file => file.rel.startsWith('src/components/'))

function edgeText(file: string, edge: ImportEdge): string {
  return `${file} -> ${edge.target} [${edge.kind}]`
}

function violationsFrom(
  files: typeof sources,
  predicate: (file: string, edge: ImportEdge) => boolean,
): string[] {
  return files.flatMap(file => file.imports
    .filter(edge => predicate(file.rel, edge))
    .map(edge => edgeText(file.rel, edge)))
    .sort()
}

describe('架构测试：界面组件边界', () => {
  it('界面组件不得直接导入语言状态仓库', () => {
    const violations = violationsFrom(components, (_file, edge) => edge.target === LOCALE_STORE)
    expect(violations, `组件绕过 i18n 适配器直连 locale-store：\n${violations.join('\n')}`).toEqual([])
  })

  it('界面组件不得直接导入全局事件总线', () => {
    const violations = violationsFrom(components, (_file, edge) => edge.target === EVENT_BUS)
    expect(violations, `组件绕过应用层事件适配器直连事件总线：\n${violations.join('\n')}`).toEqual([])
  })

  it('界面组件的国际化适配层不得依赖状态仓库、服务层或主进程代码', () => {
    const adapters = sources.filter(file => file.rel.startsWith('src/components/i18n/'))
    const violations = violationsFrom(
      adapters,
      (_file, edge) => edge.target.startsWith('src/stores/')
        || edge.target.startsWith('src/services/')
        || edge.target.startsWith('electron/')
        || edge.target === EVENT_BUS,
    )
    expect(violations, `i18n 适配器出现业务/主进程依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('基础展示组件不得包含状态、业务编排、通信传输或事件总线依赖', () => {
    const uiComponents = components.filter(file => file.rel.startsWith('src/components/ui/'))
    const violations = violationsFrom(uiComponents, (_file, edge) => {
      const forbiddenAnyKind = edge.target.startsWith('src/stores/')
        || edge.target.startsWith('src/application/')
        || edge.target.startsWith('electron/')
        || edge.target === IPC_CLIENT
        || edge.target === EVENT_BUS
      const forbiddenValue = edge.kind === 'value' && edge.target.startsWith('src/services/')
      return forbiddenAnyKind || forbiddenValue
    })
    expect(violations, `纯展示组件依赖了业务层/状态/事件/传输：\n${violations.join('\n')}`).toEqual([])
  })
})
