import { describe, expect, it } from 'vitest'

import { loadSources, type ImportEdge, type SourceFile } from '../helpers/dependency-graph'

/**
 * 渲染层模块边界。
 *
 * 这里只检查模块之间允不允许依赖，不检查函数名、文件名或调用写法；
 * 在边界内增删组件/功能不需要改这些测试。
 */

const sources = loadSources()
const IPC_CLIENT = 'src/services/ipc-client.ts'

function edgeText(file: string, edge: ImportEdge): string {
  return `${file} -> ${edge.target} [${edge.kind}]`
}

function violationsFrom(
  files: readonly SourceFile[],
  predicate: (file: SourceFile, edge: ImportEdge) => boolean,
): string[] {
  return files.flatMap(file => file.imports
    .filter(edge => predicate(file, edge))
    .map(edge => edgeText(file.rel, edge)))
    .sort()
}

describe('architecture / modules / renderer', () => {
  it('keeps renderer code independent of the main-process implementation', () => {
    const violations = violationsFrom(
      sources.filter(file => file.rel.startsWith('src/')),
      (_file, edge) => edge.target.startsWith('electron/'),
    )
    expect(violations, `渲染层直接依赖了主进程实现：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps application orchestration above stores/services and below views/main/transport', () => {
    const violations = violationsFrom(
      sources.filter(file => file.rel.startsWith('src/application/')),
      (_file, edge) => edge.target.startsWith('src/components/')
        || edge.target.startsWith('electron/')
        || edge.target === IPC_CLIENT,
    )
    expect(violations, `应用层出现越级依赖：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps services independent of the main-process implementation', () => {
    const violations = violationsFrom(
      sources.filter(file => file.rel.startsWith('src/services/')),
      (_file, edge) => edge.target.startsWith('electron/'),
    )
    expect(violations, `services 直接依赖了主进程实现：\n${violations.join('\n')}`).toEqual([])
  })

  it('lets only domain IPC clients import the shared transport', () => {
    const violations = violationsFrom(
      sources.filter(file => file.rel !== IPC_CLIENT),
      (_file, edge) => edge.target === IPC_CLIENT && !_file.rel.startsWith('src/services/clients/'),
    )
    expect(violations, `非领域客户端导入了 ipc-client：\n${violations.join('\n')}`).toEqual([])
  })

  it('keeps shared modules as a leaf over shared contracts, i18n and prompts only', () => {
    const allowedTargets = ['src/shared/', 'src/i18n/', 'src/prompts/']
    const violations = violationsFrom(
      sources.filter(file => file.rel.startsWith('src/shared/')),
      (_file, edge) => !allowedTargets.some(prefix => edge.target.startsWith(prefix)),
    )
    expect(violations, `shared 依赖了叶子层以外的模块：\n${violations.join('\n')}`).toEqual([])
  })
})
