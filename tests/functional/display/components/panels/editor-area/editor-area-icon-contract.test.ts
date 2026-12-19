import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const sourceDir = 'src/components/panels/editor-area'

// 与 tests/functional/display/components/panels/data-driven-menu-icon-contract.test.ts 相同的伪图标范围。
const pseudoIconPattern = new RegExp([
  '[\\u2600-\\u27BF]',
  '[\\u{1F300}-\\u{1FAFF}]',
  '[\\u2190-\\u25FF]',
  '[\\u00AB\\u00BB]',
  '\\uFE0F',
].join('|'), 'u')

function visibleJsxSource(file: string): string {
  const content = readFileSync(resolve(process.cwd(), file), 'utf8')
  const sourceFile = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visible: string[] = []

  function visit(node: ts.Node) {
    if (
      ts.isJsxText(node)
      || (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer))
      || (ts.isJsxExpression(node) && node.expression && (
        ts.isStringLiteral(node.expression) || ts.isNoSubstitutionTemplateLiteral(node.expression)
      ))
    ) {
      visible.push(node.getText(sourceFile))
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return visible.join('\n')
}

describe('editor-area icon contract', () => {
  it('keeps visible interface template in EditorArea and its extracted subcomponents free of Unicode pseudo-icons', () => {
    const files = [
      'src/components/panels/EditorArea.tsx',
      ...readdirSync(resolve(process.cwd(), sourceDir))
        .filter(name => name.endsWith('.tsx'))
        .map(name => join(sourceDir, name)),
    ]

    expect(files.length).toBeGreaterThan(1)
    for (const file of files) {
      expect(visibleJsxSource(file), file).not.toMatch(pseudoIconPattern)
    }
  })

  it('keeps the open-editor affordance on the shared lucide Check icon', () => {
    const menuSource = readFileSync(
      resolve(process.cwd(), `${sourceDir}/EditorMenus.tsx`),
      'utf8',
    )

    expect(menuSource).toContain("import { Check } from 'lucide-react'")
    expect(menuSource).toContain('<Check size={14} strokeWidth={2}')
    expect(menuSource).not.toMatch(/[\u2713\u2714]/u)
  })
})
