import { describe, expect, it } from 'vitest'

import { loadSources, type ImportEdge } from '../helpers/dependency-graph'

/**
 * 主进程模块边界。
 *
 * 主进程可以自由组合自己的 controllers / services / repositories / pi 等模块，
 * 但不能把渲染层业务重新拉进来；数据层和工具层也不能反向依赖上层编排。
 */

const sources = loadSources()
const electron = sources.filter(file => file.rel.startsWith('electron/'))

/**
 * 主进程唯一允许引用的渲染层代码：纯契约、提示词、共享文案，以及少量显式登记的
 * 无状态纯辅助模块。新增值依赖必须在这里登记并说明属于纯辅助；不能登记业务模块。
 */
const MAIN_RENDERER_VALUE_HELPERS = new Set([
  'src/services/agent/assistant-identity.ts',
  'src/services/agent/l1-context.ts',
  'src/services/prompt-templates-core.ts',
])

/** 目前唯一允许的跨进程纯类型引用；类型不产生运行时闭包。 */
const MAIN_RENDERER_TYPE_ONLY_HELPERS = new Set([
  'src/services/finalization-snapshot.ts',
])

const MAIN_SHARED_PREFIXES = ['src/shared/', 'src/prompts/', 'src/i18n/']

function edgeText(file: string, edge: ImportEdge): string {
  return `${file} -> ${edge.target} [${edge.kind}]`
}

function violationsFrom(
  files: readonly { rel: string; imports: readonly ImportEdge[] }[],
  predicate: (file: string, edge: ImportEdge) => boolean,
): string[] {
  return files.flatMap(file => file.imports
    .filter(edge => predicate(file.rel, edge))
    .map(edge => edgeText(file.rel, edge)))
    .sort()
}

describe('architecture / modules / main-process', () => {
  it('limits main-process imports of renderer code to shared contracts and explicit pure helpers', () => {
    const violations = violationsFrom(
      electron,
      (_file, edge) => {
        if (!edge.target.startsWith('src/')) return false
        if (MAIN_SHARED_PREFIXES.some(prefix => edge.target.startsWith(prefix))) return false
        if (edge.kind === 'value' && MAIN_RENDERER_VALUE_HELPERS.has(edge.target)) return false
        if (edge.kind === 'type' && MAIN_RENDERER_TYPE_ONLY_HELPERS.has(edge.target)) return false
        return true
      },
    )
    expect(
      violations,
      `主进程导入了未登记的渲染层模块：\n${violations.join('\n')}\n`
        + '纯类型引用可登记到 MAIN_RENDERER_TYPE_ONLY_HELPERS；运行时辅助必须是无状态纯函数并登记到 MAIN_RENDERER_VALUE_HELPERS。',
    ).toEqual([])
  })

  it('keeps repositories inside the data layer (repositories, database, shared contracts)', () => {
    const repositories = electron.filter(file => file.rel.startsWith('electron/repositories/'))
    const allowedTargets = ['electron/repositories/', 'src/shared/']
    const violations = violationsFrom(
      repositories,
      (_file, edge) => edge.target !== 'electron/database.ts'
        && !allowedTargets.some(prefix => edge.target.startsWith(prefix)),
    )
    expect(violations, `repository 依赖了数据层以外的模块：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps Pi tools and runtime below controllers and away from preload/main entrypoints', () => {
    const pi = electron.filter(file => file.rel.startsWith('electron/pi/'))
    const violations = violationsFrom(
      pi,
      (_file, edge) => edge.target.startsWith('electron/controllers/')
        || edge.target === 'electron/main.ts'
        || edge.target === 'electron/preload.ts',
    )
    expect(violations, `electron/pi 反向依赖了控制器或入口：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps controllers away from main/preload entrypoints', () => {
    const controllers = electron.filter(file => file.rel.startsWith('electron/controllers/'))
    const violations = violationsFrom(
      controllers,
      (_file, edge) => edge.target === 'electron/main.ts' || edge.target === 'electron/preload.ts',
    )
    expect(violations, `controllers 依赖了主入口或 preload：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps services free of controller-layer runtime dependencies', () => {
    const services = electron.filter(file => file.rel.startsWith('electron/services/'))
    const violations = violationsFrom(
      services,
      (_file, edge) => edge.kind === 'value' && (
        edge.target.startsWith('electron/controllers/')
        || edge.target === 'electron/main.ts'
        || edge.target === 'electron/preload.ts'
      ),
    )
    expect(violations, `主进程 services 反向依赖了控制器层：\n${violations.join('\n')}`).toEqual([])
  })
})
