import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/**
 * 生产源码依赖图助手。
 *
 * 供分层契约、耦合预算契约与本地分析共用：只扫描 src/electron 的运行时代码，
 * 以 TypeScript AST 区分运行时值边与纯类型边，解析相对路径与动态 import。
 * 不扫描 tests/、stories、声明文件；样式/资源导入不计入源码依赖。
 */

export const dependencyRepositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
)

export const SOURCE_ROOTS = ['src', 'electron'] as const
const SKIP_DIR_DIRS = new Set(['node_modules', 'stories'])
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx'] as const
const RESOLVE_CANDIDATES = [
  ...SOURCE_EXTENSIONS,
  ...SOURCE_EXTENSIONS.map(extension => `/index${extension}`),
]

export type EdgeKind = 'value' | 'type'
export type SourceLayer = 'components' | 'stores' | 'services' | 'application' | 'shared' | 'helpers' | 'prompts' | 'electron' | 'other'

export interface ImportEdge {
  target: string
  kind: EdgeKind
}

export interface SourceFile {
  /** 仓库相对路径，统一正斜杠 */
  rel: string
  imports: ImportEdge[]
}

export interface RawImportEdge {
  specifier: string
  kind: EdgeKind
}

function isSkippedDir(name: string): boolean {
  return name.startsWith('.') || SKIP_DIR_DIRS.has(name)
}

export function collectSourceFiles(root = dependencyRepositoryRoot): string[] {
  const files: string[] = []
  for (const sourceRoot of SOURCE_ROOTS) {
    const walk = (dir: string): void => {
      for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`
        if (entry.isDirectory()) {
          if (!isSkippedDir(entry.name)) walk(rel)
        } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
          files.push(rel)
        }
      }
    }
    walk(sourceRoot)
  }
  return files
}

function isNamedBindingsTypeOnly(bindings: ts.NamedImportBindings | undefined): boolean {
  if (!bindings || !ts.isNamedImports(bindings) || bindings.elements.length === 0) return false
  return bindings.elements.every(element => element.isTypeOnly)
}

function isImportClauseTypeOnly(clause: ts.ImportClause | undefined): boolean {
  if (!clause) return false
  if (clause.isTypeOnly) return true
  // `import { type Foo }` 仅绑定类型时不产生运行时加载。
  return !clause.name && isNamedBindingsTypeOnly(clause.namedBindings)
}

function isExportDeclarationTypeOnly(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true
  if (!node.exportClause || !ts.isNamedExports(node.exportClause)) return false
  return node.exportClause.elements.length > 0
    && node.exportClause.elements.every(element => element.isTypeOnly)
}

function stringLiteralText(node: ts.Node | undefined): string | null {
  if (!node) return null
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  return null
}

export function parseImportEdges(source: string, fromRel = 'source.ts'): RawImportEdge[] {
  const scriptKind = fromRel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sourceFile = ts.createSourceFile(fromRel, source, ts.ScriptTarget.Latest, true, scriptKind)
  const edges: RawImportEdge[] = []

  const add = (specifier: string | null, kind: EdgeKind): void => {
    if (specifier) edges.push({ specifier, kind })
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      add(stringLiteralText(node.moduleSpecifier), isImportClauseTypeOnly(node.importClause) ? 'type' : 'value')
      return
    }
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) {
        add(stringLiteralText(node.moduleSpecifier), isExportDeclarationTypeOnly(node) ? 'type' : 'value')
      }
      return
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(stringLiteralText(node.moduleReference.expression), 'value')
      return
    }
    if (ts.isImportTypeNode(node)) {
      const argument = node.argument
      if (ts.isLiteralTypeNode(argument)) add(stringLiteralText(argument.literal), 'type')
      // 继续进入 qualifier/typeArguments 等子节点没有额外 specifier。
      return
    }
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        add(stringLiteralText(node.arguments[0]), 'value')
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        add(stringLiteralText(node.arguments[0]), 'value')
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return edges
}

export function resolveTarget(fromRel: string, specifier: string, root = dependencyRepositoryRoot): string | null {
  if (!specifier.startsWith('.')) return null
  const fromAbs = path.resolve(root, fromRel)
  const base = path.resolve(path.dirname(fromAbs), specifier)
  for (const suffix of ['', ...RESOLVE_CANDIDATES]) {
    const candidate = base + suffix
    if (!existsSync(candidate) || !statSync(candidate).isFile()) continue
    const rel = path.relative(root, candidate)
    if (!rel || rel.startsWith('..')) continue
    return rel.split(path.sep).join('/')
  }
  return null
}

export function loadSources(root = dependencyRepositoryRoot): SourceFile[] {
  return collectSourceFiles(root).map(rel => {
    // 同一对 from/target 同时存在值导入与类型导入时，以运行时值边为准。
    const edgeByTarget = new Map<string, EdgeKind>()
    for (const edge of parseImportEdges(readFileSync(path.join(root, rel), 'utf8'), rel)) {
      const target = resolveTarget(rel, edge.specifier, root)
      if (!target) continue
      const previous = edgeByTarget.get(target)
      if (!previous || edge.kind === 'value') edgeByTarget.set(target, edge.kind)
    }
    return {
      rel,
      imports: [...edgeByTarget.entries()].map(([target, kind]) => ({ target, kind })),
    }
  })
}

export function layerOf(rel: string): SourceLayer {
  if (rel.startsWith('electron/')) return 'electron'
  if (rel.startsWith('src/components/')) return 'components'
  if (rel.startsWith('src/application/')) return 'application'
  if (rel.startsWith('src/stores/')) return 'stores'
  if (rel.startsWith('src/services/')) return 'services'
  if (rel.startsWith('src/shared/')) return 'shared'
  if (/^src\/(hooks|utils|lib|tokens|i18n)\//.test(rel)) return 'helpers'
  if (rel.startsWith('src/prompts/')) return 'prompts'
  return 'other'
}

export function buildValueGraph(sources: SourceFile[]): Map<string, string[]> {
  const graph = new Map<string, string[]>()
  for (const file of sources) {
    graph.set(file.rel, file.imports.filter(edge => edge.kind === 'value').map(edge => edge.target))
  }
  return graph
}

export function tarjanSccs(graph: Map<string, string[]>): string[][] {
  const nodes = [...graph.keys()]
  const index = new Map<string, number>(nodes.map((node, i) => [node, i]))
  const ids = nodes.map(() => -1)
  const low = nodes.map(() => 0)
  const onStack = nodes.map(() => false)
  const stack: number[] = []
  const sccs: string[][] = []
  let counter = 0

  const dfs = (u: number): void => {
    low[u] = ids[u] = counter++
    onStack[u] = true
    stack.push(u)
    for (const target of graph.get(nodes[u]) ?? []) {
      const v = index.get(target)
      if (v === undefined) continue
      if (ids[v] === -1) dfs(v)
      if (onStack[v]) low[u] = Math.min(low[u], low[v])
    }
    if (low[u] === ids[u]) {
      const component: string[] = []
      let v: number
      do {
        v = stack.pop() as number
        onStack[v] = false
        component.push(nodes[v])
      } while (v !== u)
      if (component.length > 1) sccs.push(component.sort())
    }
  }

  for (let i = 0; i < nodes.length; i++) {
    if (ids[i] === -1) dfs(i)
  }
  return sccs
}

export function reachableTargets(graph: Map<string, string[]>, from: string): Set<string> {
  const visited = new Set<string>()
  const queue = [...(graph.get(from) ?? [])]
  while (queue.length > 0) {
    const current = queue.pop() as string
    if (visited.has(current)) continue
    visited.add(current)
    for (const next of graph.get(current) ?? []) queue.push(next)
  }
  return visited
}

export interface CouplingSummary {
  files: number
  edges: number
  valueEdges: number
  typeEdges: number
  layerEdges: Record<string, Record<string, { value: number; type: number }>>
  fanIn: Array<[string, number]>
  fanOut: Array<[string, number]>
}

/** 可复现的耦合摘要：按来源层/目标层及文件扇入扇出统计值边。 */
export function summarizeDependencies(sources: SourceFile[]): CouplingSummary {
  const layerEdges: CouplingSummary['layerEdges'] = {}
  const fanIn = new Map<string, number>()
  const fanOut = new Map<string, number>()
  let valueEdges = 0
  let typeEdges = 0

  for (const file of sources) {
    for (const edge of file.imports) {
      if (edge.kind === 'type') {
        typeEdges++
      } else {
        valueEdges++
        fanIn.set(edge.target, (fanIn.get(edge.target) ?? 0) + 1)
        fanOut.set(file.rel, (fanOut.get(file.rel) ?? 0) + 1)
      }
      const fromLayer = layerOf(file.rel)
      const toLayer = layerOf(edge.target)
      const row = layerEdges[fromLayer] ??= {}
      const cell = row[toLayer] ??= { value: 0, type: 0 }
      cell[edge.kind]++
    }
  }

  return {
    files: sources.length,
    edges: valueEdges + typeEdges,
    valueEdges,
    typeEdges,
    layerEdges,
    fanIn: [...fanIn.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    fanOut: [...fanOut.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  }
}
