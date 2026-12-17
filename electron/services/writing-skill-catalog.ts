import fs from 'node:fs'
import path from 'node:path'

import { inspectWritingSkillMarkdown, type WritingSkillInspection } from '../../src/shared/writing-skills'
import type {
  WritingSkillCatalog,
  WritingSkillCatalogRecord,
  WritingSkillCatalogSource,
} from '../../src/shared/writing-skill-catalog'
import { DIR_VELA_INTERNAL } from '../../src/shared/project-paths'
import { logFailure } from '../../src/shared/fail-log'
import { VELA_HOME } from '../utils/config-utils'

export type {
  WritingSkillCatalog,
  WritingSkillCatalogDiagnostic,
  WritingSkillCatalogRecord,
  WritingSkillCatalogSource,
} from '../../src/shared/writing-skill-catalog'

/**
 * 技能目录加载器产出的最小技能形态。
 *
 * Pi 1.10 移除了实验性的 harness 技能加载器，应用自己维护这份契约：
 * 只保留目录记录需要的字段，`inspectWritingSkillMarkdown` 仍负责补上
 * 写作技能的扩展字段与兼容性判定。
 */
interface Skill {
  name: string
  description: string
  content: string
  filePath: string
  disableModelInvocation?: boolean
}

const MAX_SKILL_NAME_LENGTH = 64
const MAX_SKILL_DESCRIPTION_LENGTH = 1024
const IGNORE_FILE_NAMES = ['.gitignore', '.ignore', '.fdignore'] as const

type SkillDiagnosticCode =
  | 'file_info_failed'
  | 'list_failed'
  | 'read_failed'
  | 'parse_failed'
  | 'invalid_metadata'

interface SkillDiagnostic {
  code: SkillDiagnosticCode
  message: string
  path: string
}

interface LoadedSkill {
  skill: Skill | null
  diagnostics: SkillDiagnostic[]
}

/** 技能根目录必须本身是真实目录：注入的根目录同样不能是符号链接。 */
function isTrustedSkillsRoot(root: string): boolean {
  try {
    if (!fs.existsSync(root)) return false
    const info = fs.lstatSync(root)
    return !info.isSymbolicLink() && info.isDirectory()
  } catch (error) {
    logFailure('Skill', 'failed to resolve skill root', error, { root })
    return false
  }
}

/** 用户级技能根目录；不是受信任的本地目录时返回 null（不读、不建）。 */
export function userSkillsRoot(): string | null {
  const root = path.join(VELA_HOME, 'skills')
  if (!isTrustedSkillsRoot(root)) return null
  try {
    return fs.realpathSync.native(root)
  } catch (error) {
    logFailure('Skill', 'failed to resolve user skill root', error, { root })
    return null
  }
}

/** 项目级技能根目录。调用方负责先做项目会话校验。 */
export function projectSkillsRoot(projectPath: string): string {
  return path.join(projectPath, DIR_VELA_INTERNAL, 'skills')
}

/**
 * 扫描技能目录并生成目录记录。
 *
 * 应用自己实现技能发现与解析（原先依赖 Pi 0.99 实验性 harness 的
 * `loadSourcedSkills`）：递归发现 `SKILL.md`、支持根目录直接放置的 `.md`、
 * 解析 YAML frontmatter、校验名字与描述、遵守 `.gitignore` / `.ignore` /
 * `.fdignore`、跳过点目录与 `node_modules`，并把不合规之处收进诊断而不是抛出。
 * 应用扩展字段与写作技能兼容性仍由 `inspectWritingSkillMarkdown` 补上。
 */
export async function loadWritingSkillCatalog(options: {
  projectPath?: string | null
  /** 便于测试注入；默认用应用数据目录下的用户技能根。 */
  userRoot?: string | null
} = {}): Promise<WritingSkillCatalog> {
  const diagnostics: WritingSkillCatalog['diagnostics'] = []
  const inputs: Array<{ path: string; source: WritingSkillCatalogSource }> = []

  const resolvedUserRoot = options.userRoot === undefined
    ? userSkillsRoot()
    : options.userRoot === null || !isTrustedSkillsRoot(options.userRoot)
      ? null
      : options.userRoot
  if (resolvedUserRoot) inputs.push({ path: resolvedUserRoot, source: 'user' })

  if (options.projectPath) {
    const root = projectSkillsRoot(options.projectPath)
    if (fs.existsSync(root)) inputs.push({ path: root, source: 'project' })
  }

  if (inputs.length === 0) return { skills: [], diagnostics }

  try {
    const skills: WritingSkillCatalogRecord[] = []
    for (const input of inputs) {
      const rootDiagnostics: SkillDiagnostic[] = []
      const loaded = await loadSkillsFromRoot(input.path, rootDiagnostics)
      for (const skill of loaded) skills.push(toCatalogRecord(skill, input.source))
      for (const diagnostic of rootDiagnostics) {
        diagnostics.push({
          code: diagnostic.code,
          message: diagnostic.message,
          path: diagnostic.path,
          source: input.source,
        })
      }
    }
    return { skills, diagnostics }
  } catch (error) {
    logFailure('Skill', 'failed to load skill catalog', error, { roots: inputs.map(input => input.path) })
    diagnostics.push({
      code: 'list_failed',
      message: error instanceof Error ? error.message : String(error),
      path: inputs.map(input => input.path).join('、'),
    })
    return { skills: [], diagnostics }
  }
}

/** 应用技能 + 自家扩展字段 → 目录记录。 */
function toCatalogRecord(skill: Skill, source: WritingSkillCatalogSource): WritingSkillCatalogRecord {
  const inspected = readInspection(skill.filePath)
  return {
    name: skill.name,
    description: skill.description,
    content: skill.content,
    filePath: skill.filePath,
    baseDir: path.dirname(skill.filePath),
    source,
    ...(skill.disableModelInvocation ? { disableModelInvocation: true } : {}),
    ...(inspected
      ? {
        displayName: inspected.metadata.displayName,
        version: inspected.metadata.version,
        language: inspected.metadata.language,
        stage: inspected.metadata.stage,
        compatible: inspected.compatible,
        reasons: inspected.reasons,
        suggestedStage: inspected.suggestedStage,
        utf8Bytes: inspected.utf8Bytes,
      }
      : {
        // 读不到原文（极少见）时按最宽松处理，不因为没有扩展字段就禁用技能。
        language: 'bilingual' as const,
        compatible: true,
        reasons: [] as const,
        suggestedStage: 'drafting' as const,
        utf8Bytes: Buffer.byteLength(skill.content, 'utf8'),
      }),
  }
}

function readInspection(filePath: string): WritingSkillInspection | null {
  try {
    return inspectWritingSkillMarkdown(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    logFailure('Skill', 'failed to inspect skill file', error, { filePath })
    return null
  }
}

// ---------------------------------------------------------------------------
// 目录遍历与技能文件解析
// ---------------------------------------------------------------------------

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

interface FileInfo {
  name: string
  path: string
  kind: 'file' | 'directory' | 'symlink'
}

type FileInfoResult =
  | { ok: true; info: FileInfo }
  | { ok: false; message: string; notFound: boolean }

async function fileInfo(target: string): Promise<FileInfoResult> {
  try {
    const stats = await fs.promises.lstat(target)
    const kind = stats.isFile()
      ? 'file'
      : stats.isDirectory()
        ? 'directory'
        : stats.isSymbolicLink()
          ? 'symlink'
          : null
    if (!kind) return { ok: false, message: `Unsupported file type: ${target}`, notFound: false }
    return { ok: true, info: { name: path.basename(target), path: target, kind } }
  } catch (error) {
    return { ok: false, message: errorMessage(error), notFound: isNotFound(error) }
  }
}

function isNotFound(error: unknown): boolean {
  return errorCode(error) === 'ENOENT'
}

async function listDirectory(target: string): Promise<{ ok: true; entries: FileInfo[] } | { ok: false; message: string }> {
  try {
    const names = await fs.promises.readdir(target)
    const entries: FileInfo[] = []
    for (const name of names) {
      const entryPath = path.resolve(target, name)
      const info = await fileInfo(entryPath)
      // 与旧执行环境一致：不支持的条目类型直接从列表中略去。
      if (info.ok) entries.push(info.info)
    }
    return { ok: true, entries }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

/**
 * 符号链接按目标类型处理；目标不存在或不可读时尽量保持静默，只在真正出错时诊断。
 */
async function resolveKind(info: FileInfo, diagnostics: SkillDiagnostic[]): Promise<'file' | 'directory' | undefined> {
  if (info.kind === 'file' || info.kind === 'directory') return info.kind
  let canonical: string
  try {
    canonical = await fs.promises.realpath(info.path)
  } catch (error) {
    if (!isNotFound(error)) {
      diagnostics.push({ code: 'file_info_failed', message: errorMessage(error), path: info.path })
    }
    return undefined
  }
  const target = await fileInfo(canonical)
  if (!target.ok) {
    if (!target.notFound) {
      diagnostics.push({ code: 'file_info_failed', message: target.message, path: info.path })
    }
    return undefined
  }
  return target.info.kind === 'file' || target.info.kind === 'directory' ? target.info.kind : undefined
}

async function loadSkillsFromRoot(root: string, diagnostics: SkillDiagnostic[]): Promise<Skill[]> {
  const rootInfo = await fileInfo(root)
  if (!rootInfo.ok) {
    // 缺失的输入目录静默跳过；其它读取失败保留诊断。
    if (!rootInfo.notFound) diagnostics.push({ code: 'file_info_failed', message: rootInfo.message, path: root })
    return []
  }
  if (await resolveKind(rootInfo.info, diagnostics) !== 'directory') return []
  return loadSkillsFromDir(rootInfo.info.path, true, new IgnoreMatcher(), rootInfo.info.path, diagnostics)
}

async function loadSkillsFromDir(
  dir: string,
  includeRootFiles: boolean,
  ignoreMatcher: IgnoreMatcher,
  rootDir: string,
  diagnostics: SkillDiagnostic[],
): Promise<Skill[]> {
  const skills: Skill[] = []
  const dirInfoResult = await fileInfo(dir)
  if (!dirInfoResult.ok) {
    if (!dirInfoResult.notFound) diagnostics.push({ code: 'file_info_failed', message: dirInfoResult.message, path: dir })
    return skills
  }
  const dirInfo = dirInfoResult.info
  if (await resolveKind(dirInfo, diagnostics) !== 'directory') return skills

  await addIgnoreRules(dir, ignoreMatcher, rootDir, diagnostics)

  const entriesResult = await listDirectory(dir)
  if (!entriesResult.ok) {
    diagnostics.push({ code: 'list_failed', message: entriesResult.message, path: dir })
    return skills
  }
  const entries = entriesResult.entries

  // 一个技能目录只认最近的 SKILL.md：找到后不再向下递归。
  for (const entry of entries) {
    if (entry.name !== 'SKILL.md') continue
    const kind = await resolveKind(entry, diagnostics)
    if (kind !== 'file') continue
    const relativePath = relativeEnvPath(rootDir, entry.path)
    if (ignoreMatcher.ignores(relativePath)) continue
    const result = await loadSkillFromFile(entry.path, dirInfo.name)
    if (result.skill) skills.push(result.skill)
    diagnostics.push(...result.diagnostics)
    return skills
  }

  for (const entry of [...entries].sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const kind = await resolveKind(entry, diagnostics)
    if (!kind) continue
    const relativePath = relativeEnvPath(rootDir, entry.path)
    const ignorePath = kind === 'directory' ? `${relativePath}/` : relativePath
    if (ignoreMatcher.ignores(ignorePath)) continue
    if (kind === 'directory') {
      const nested = await loadSkillsFromDir(entry.path, false, ignoreMatcher, rootDir, diagnostics)
      skills.push(...nested)
      continue
    }
    if (kind !== 'file' || !includeRootFiles || !entry.name.endsWith('.md')) continue
    const result = await loadSkillFromFile(entry.path, dirInfo.name)
    if (result.skill) skills.push(result.skill)
    diagnostics.push(...result.diagnostics)
  }
  return skills
}

async function addIgnoreRules(
  dir: string,
  ignoreMatcher: IgnoreMatcher,
  rootDir: string,
  diagnostics: SkillDiagnostic[],
): Promise<void> {
  const relativeDir = relativeEnvPath(rootDir, dir)
  const prefix = relativeDir ? `${relativeDir}/` : ''
  for (const filename of IGNORE_FILE_NAMES) {
    const ignorePath = path.join(dir, filename)
    const info = await fileInfo(ignorePath)
    if (!info.ok) {
      if (!info.notFound) diagnostics.push({ code: 'file_info_failed', message: info.message, path: ignorePath })
      continue
    }
    if (info.info.kind !== 'file') continue
    let content: string
    try {
      content = await fs.promises.readFile(ignorePath, 'utf8')
    } catch (error) {
      diagnostics.push({ code: 'read_failed', message: errorMessage(error), path: ignorePath })
      continue
    }
    const patterns = content
      .split(/\r?\n/)
      .map(line => prefixIgnorePattern(line, prefix))
      .filter((line): line is string => Boolean(line))
    if (patterns.length > 0) ignoreMatcher.add(patterns)
  }
}

function prefixIgnorePattern(line: string, prefix: string): string | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('#') && !trimmed.startsWith('\\#')) return null
  let pattern = line
  let negated = false
  if (pattern.startsWith('!')) {
    negated = true
    pattern = pattern.slice(1)
  } else if (pattern.startsWith('\\!')) {
    pattern = pattern.slice(1)
  }
  if (pattern.startsWith('/')) pattern = pattern.slice(1)
  const prefixed = prefix ? `${prefix}${pattern}` : pattern
  return negated ? `!${prefixed}` : prefixed
}

function relativeEnvPath(root: string, target: string): string {
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const normalizedPath = target.replace(/\\/g, '/').replace(/\/+$/, '')
  if (normalizedPath === normalizedRoot) return ''
  return normalizedPath.startsWith(`${normalizedRoot}/`)
    ? normalizedPath.slice(normalizedRoot.length + 1)
    : normalizedPath.replace(/^\/+/, '')
}

async function loadSkillFromFile(filePath: string, parentDirName: string): Promise<LoadedSkill> {
  const diagnostics: SkillDiagnostic[] = []
  const isDeclaredSkill = filePath
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() === 'SKILL.md'
  let rawContent: string
  try {
    rawContent = await fs.promises.readFile(filePath, 'utf8')
  } catch (error) {
    diagnostics.push({ code: 'read_failed', message: errorMessage(error), path: filePath })
    return { skill: null, diagnostics }
  }
  const parsed = parseFrontmatter(rawContent)
  if (!parsed.ok) {
    if (isDeclaredSkill) {
      diagnostics.push({ code: 'parse_failed', message: parsed.error.message, path: filePath })
    }
    return { skill: null, diagnostics }
  }
  const { frontmatter, body } = parsed.value
  const description = typeof frontmatter.description === 'string' ? frontmatter.description : undefined
  // 根目录下的散装 .md 只有声明了 description 才算技能；SKILL.md 缺失字段要诊断。
  if (!isDeclaredSkill && (!description || description.trim() === '')) {
    return { skill: null, diagnostics }
  }
  for (const error of validateDescription(description)) {
    diagnostics.push({ code: 'invalid_metadata', message: error, path: filePath })
  }
  const frontmatterName = typeof frontmatter.name === 'string' ? frontmatter.name : undefined
  const name = frontmatterName || parentDirName
  for (const error of validateName(name, parentDirName)) {
    diagnostics.push({ code: 'invalid_metadata', message: error, path: filePath })
  }
  if (!description || description.trim() === '') {
    return { skill: null, diagnostics }
  }
  return {
    skill: {
      name,
      description,
      content: body,
      filePath,
      disableModelInvocation: frontmatter['disable-model-invocation'] === true,
    },
    diagnostics,
  }
}

function validateName(name: string, parentDirName: string): string[] {
  const errors: string[] = []
  if (name !== parentDirName) {
    errors.push(`name "${name}" does not match parent directory "${parentDirName}"`)
  }
  if (name.length > MAX_SKILL_NAME_LENGTH) {
    errors.push(`name exceeds ${MAX_SKILL_NAME_LENGTH} characters (${name.length})`)
  }
  if (!/^[a-z0-9-]+$/.test(name)) {
    errors.push('name contains invalid characters (must be lowercase a-z, 0-9, hyphens only)')
  }
  if (name.startsWith('-') || name.endsWith('-')) {
    errors.push('name must not start or end with a hyphen')
  }
  if (name.includes('--')) {
    errors.push('name must not contain consecutive hyphens')
  }
  return errors
}

function validateDescription(description: string | undefined): string[] {
  const errors: string[] = []
  if (!description || description.trim() === '') {
    errors.push('description is required')
  } else if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    errors.push(`description exceeds ${MAX_SKILL_DESCRIPTION_LENGTH} characters (${description.length})`)
  }
  return errors
}

// ---------------------------------------------------------------------------
// 忽略规则（.gitignore / .ignore / .fdignore）
// ---------------------------------------------------------------------------

interface IgnoreRule {
  negated: boolean
  directoryOnly: boolean
  matcher: RegExp
}

/** 轻量 gitignore 风格匹配器：按顺序应用规则，支持否定、目录限定与 `**` 通配。 */
class IgnoreMatcher {
  private readonly rules: IgnoreRule[] = []

  add(patterns: readonly string[]): void {
    for (const pattern of patterns) {
      const rule = compileIgnoreRule(pattern)
      if (rule) this.rules.push(rule)
    }
  }

  ignores(relativePath: string): boolean {
    const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '')
    if (!normalized) return false
    const isDirectory = normalized.endsWith('/')
    const candidate = normalized.replace(/\/+$/, '')
    if (!candidate) return false
    let ignored = false
    for (const rule of this.rules) {
      if (rule.directoryOnly && !isDirectory) continue
      if (rule.matcher.test(candidate)) ignored = !rule.negated
    }
    return ignored
  }
}

function compileIgnoreRule(rawPattern: string): IgnoreRule | null {
  let pattern = rawPattern.replace(/\r$/, '')
  if (!pattern.trim()) return null
  let negated = false
  if (pattern.startsWith('!')) {
    negated = true
    pattern = pattern.slice(1)
  }
  // 未转义的行尾空白在 gitignore 里无意义。
  pattern = pattern.replace(/(?<!\\)\s+$/, '')
  if (!pattern) return null
  let directoryOnly = false
  if (pattern.endsWith('/')) {
    directoryOnly = true
    pattern = pattern.replace(/\/+$/, '')
  }
  if (!pattern) return null

  const hasSlash = pattern.includes('/')
  const source = `${hasSlash ? '^' : '^(?:.*/)?'}${globToRegExpSource(pattern)}$`
  try {
    return { negated, directoryOnly, matcher: new RegExp(source) }
  } catch {
    return null
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function globToRegExpSource(pattern: string): string {
  let result = ''
  let index = 0
  while (index < pattern.length) {
    const char = pattern[index]
    if (char === '*') {
      let end = index
      while (pattern[end] === '*') end += 1
      const atSegmentStart = index === 0 || pattern[index - 1] === '/'
      const atSegmentEnd = end === pattern.length || pattern[end] === '/'
      if (pattern[end] === '/' && atSegmentStart) {
        // `**/`：匹配零层或多层目录。
        result += '(?:[^/]+/)*'
        index = end + 1
        continue
      }
      if (atSegmentStart && atSegmentEnd && end - index > 1) {
        result += '.*'
        index = end
        continue
      }
      result += '[^/]*'
      index = end
      continue
    }
    if (char === '?') {
      result += '[^/]'
      index += 1
      continue
    }
    if (char === '[') {
      let cursor = index + 1
      let characterClass = ''
      if (pattern[cursor] === '!' || pattern[cursor] === '^') {
        characterClass += '^'
        cursor += 1
      }
      if (pattern[cursor] === ']') {
        characterClass += '\\]'
        cursor += 1
      }
      while (cursor < pattern.length && pattern[cursor] !== ']') {
        const current = pattern[cursor]
        if (current === '\\') {
          characterClass += '\\\\'
          cursor += 1
          if (cursor < pattern.length) {
            characterClass += pattern[cursor].replace(/[\\\]^]/g, '\\$&')
            cursor += 1
          }
          continue
        }
        characterClass += current === '^' || current === ']' ? `\\${current}` : current
        cursor += 1
      }
      if (cursor < pattern.length && pattern[cursor] === ']') {
        result += `[${characterClass}]`
        index = cursor + 1
        continue
      }
      result += '\\['
      index += 1
      continue
    }
    if (char === '\\' && index + 1 < pattern.length) {
      result += escapeRegExp(pattern[index + 1])
      index += 2
      continue
    }
    result += escapeRegExp(char)
    index += 1
  }
  return result
}

// ---------------------------------------------------------------------------
// YAML frontmatter（仅解析技能目录需要的标量与块标量）
// ---------------------------------------------------------------------------

interface ParsedFrontmatter {
  frontmatter: Record<string, unknown>
  body: string
}

type FrontmatterResult =
  | { ok: true; value: ParsedFrontmatter }
  | { ok: false; error: Error }

function parseFrontmatter(content: string): FrontmatterResult {
  try {
    const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    if (!normalized.startsWith('---')) {
      return { ok: true, value: { frontmatter: {}, body: normalized } }
    }
    const endIndex = normalized.indexOf('\n---', 3)
    if (endIndex === -1) {
      return { ok: true, value: { frontmatter: {}, body: normalized } }
    }
    const yamlString = normalized.slice(4, endIndex)
    const body = normalized.slice(endIndex + 4).trim()
    return { ok: true, value: { frontmatter: parseYamlMapping(yamlString), body } }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) }
  }
}

type BlockChomping = 'clip' | 'strip' | 'keep'
type BlockStyle = 'literal' | 'folded'

function leadingIndent(line: string): number {
  let count = 0
  while (count < line.length && line[count] === ' ') count += 1
  return count
}

function isIgnorableYamlLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed === '' || trimmed.startsWith('#')
}

/** 以顶层映射的方式解析 frontmatter；嵌套结构只跳过，不影响标量字段。 */
function parseYamlMapping(source: string): Record<string, unknown> {
  const lines = source.split('\n')
  const result: Record<string, unknown> = {}
  let index = 0

  while (index < lines.length) {
    const rawLine = lines[index]
    index += 1
    if (isIgnorableYamlLine(rawLine)) continue
    if (leadingIndent(rawLine) > 0) continue
    const line = rawLine.trimEnd()
    if (line === '---' || line === '...') continue
    const entry = splitYamlKeyValue(line)
    if (!entry) {
      throw new Error(`Expected a "key: value" entry in skill frontmatter: ${line}`)
    }
    const { key, rest } = entry
    if (key in result) throw new Error(`Duplicate key "${key}" in skill frontmatter`)

    if (rest.startsWith('|') || rest.startsWith('>')) {
      const header = parseBlockScalarHeader(rest)
      if (!header) throw new Error(`Invalid block scalar header for "${key}": ${rest}`)
      const collected = collectBlockScalarLines(lines, index, header.indent, 0)
      index = collected.nextIndex
      result[key] = buildBlockScalar(collected.lines, header.style, header.chomping)
      continue
    }

    if (rest === '' || rest.startsWith('#')) {
      const nested = consumeIndentedValue(lines, index)
      index = nested.nextIndex
      result[key] = nested.value
      continue
    }

    if (rest.startsWith('"') || rest.startsWith("'")) {
      const parsed = parseQuotedScalar(rest, rest[0] as '"' | "'")
      const trailing = parsed.rest.trim()
      if (trailing && !trailing.startsWith('#')) {
        throw new Error(`Unexpected content after quoted value for "${key}"`)
      }
      result[key] = parsed.value
      continue
    }

    const valueText = stripPlainComment(rest)
    if (valueText.startsWith('[') || valueText.startsWith('{')) {
      let combined = valueText
      while (index < lines.length && !isBalancedFlow(combined)) {
        combined += ` ${lines[index].trim()}`
        index += 1
      }
      if (!isBalancedFlow(combined)) throw new Error(`Unterminated flow collection for "${key}"`)
      result[key] = valueText.startsWith('[') ? [] : {}
      continue
    }

    // 行内标量后面可能跟着缩进的续行（纯量多行折叠）。
    let text = valueText
    let cursor = index
    let pendingBlanks = 0
    while (cursor < lines.length) {
      const next = lines[cursor]
      if (next.trim() === '') {
        pendingBlanks += 1
        cursor += 1
        continue
      }
      if (leadingIndent(next) === 0) break
      text += pendingBlanks > 0
        ? `${'\n'.repeat(pendingBlanks)}${next.trim()}`
        : ` ${next.trim()}`
      pendingBlanks = 0
      cursor += 1
    }
    index = cursor
    result[key] = parsePlainScalar(text)
  }
  return result
}

function splitYamlKeyValue(line: string): { key: string; rest: string } | null {
  let quote: '"' | "'" | null = null
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote) {
      if (quote === '"' && char === '\\') {
        index += 1
        continue
      }
      if (quote === "'" && char === "'" && line[index + 1] === "'") {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === ':' && (index + 1 === line.length || line[index + 1] === ' ' || line[index + 1] === '\t')) {
      let key = line.slice(0, index).trim()
      if (!key) return null
      if (
        (key.startsWith('"') && key.endsWith('"') && key.length >= 2)
        || (key.startsWith("'") && key.endsWith("'") && key.length >= 2)
      ) {
        key = key.slice(1, -1)
      }
      return { key, rest: line.slice(index + 1).trimStart() }
    }
  }
  return null
}

function parseBlockScalarHeader(
  rest: string,
): { style: BlockStyle; chomping: BlockChomping; indent: number | null } | null {
  const header = stripPlainComment(rest).trim()
  const match = header.match(/^([|>])([0-9+-]*)$/)
  if (!match) return null
  let chomping: BlockChomping = 'clip'
  let indent: number | null = null
  for (const char of match[2]) {
    if (char === '+') chomping = 'keep'
    else if (char === '-') chomping = 'strip'
    else if (char >= '1' && char <= '9') {
      if (indent !== null) throw new Error('Duplicate indentation indicator in block scalar header')
      indent = Number(char)
    } else {
      throw new Error(`Invalid block scalar header: ${header}`)
    }
  }
  return { style: match[1] === '|' ? 'literal' : 'folded', chomping, indent }
}

function collectBlockScalarLines(
  lines: string[],
  startIndex: number,
  explicitIndent: number | null,
  parentIndent: number,
): { lines: string[]; nextIndex: number } {
  const collected: Array<{ text: string; indent: number }> = []
  let cursor = startIndex
  while (cursor < lines.length) {
    const line = lines[cursor]
    if (line.trim() === '') {
      collected.push({ text: '', indent: -1 })
      cursor += 1
      continue
    }
    const indent = leadingIndent(line)
    if (indent <= parentIndent) break
    collected.push({ text: line, indent })
    cursor += 1
  }
  let contentIndent: number
  if (explicitIndent !== null) {
    contentIndent = parentIndent + explicitIndent
  } else {
    const indents = collected.filter(entry => entry.indent >= 0).map(entry => entry.indent)
    contentIndent = indents.length > 0 ? Math.min(...indents) : parentIndent + 1
  }
  const content = collected.map((entry) => {
    if (entry.indent < 0) return ''
    if (entry.indent < contentIndent) throw new Error('Invalid indentation in block scalar')
    return entry.text.slice(contentIndent)
  })
  return { lines: content, nextIndex: cursor }
}

function buildBlockScalar(lines: string[], style: BlockStyle, chomping: BlockChomping): string {
  const content = [...lines]
  let trailingBlanks = 0
  while (content.length > 0 && content[content.length - 1] === '') {
    trailingBlanks += 1
    content.pop()
  }
  let text: string
  if (style === 'literal') {
    text = content.join('\n')
  } else {
    let folded = ''
    let hasText = false
    let blanks = 0
    for (const line of content) {
      if (line === '') {
        blanks += 1
        continue
      }
      if (!hasText) {
        folded = line
        hasText = true
        blanks = 0
      } else if (blanks > 0) {
        folded += `${'\n'.repeat(blanks)}${line}`
        blanks = 0
      } else {
        folded += ` ${line}`
      }
    }
    text = folded
  }
  const hasContent = text.length > 0
  if (chomping === 'strip') return text
  if (chomping === 'clip') return hasContent ? `${text}\n` : ''
  if (!hasContent && trailingBlanks === 0) return ''
  return `${text}\n${'\n'.repeat(trailingBlanks)}`
}

function consumeIndentedValue(lines: string[], startIndex: number): { value: unknown; nextIndex: number } {
  let cursor = startIndex
  while (cursor < lines.length && lines[cursor].trim() === '') cursor += 1
  if (cursor >= lines.length || leadingIndent(lines[cursor]) === 0) {
    return { value: null, nextIndex: cursor }
  }
  const firstLine = lines[cursor]
  const first = firstLine.trim()

  if (first.startsWith('|') || first.startsWith('>')) {
    const header = parseBlockScalarHeader(first)
    if (!header) throw new Error(`Invalid block scalar header: ${first}`)
    const collected = collectBlockScalarLines(lines, cursor + 1, header.indent, leadingIndent(firstLine))
    return {
      value: buildBlockScalar(collected.lines, header.style, header.chomping),
      nextIndex: collected.nextIndex,
    }
  }

  if (isNestedYamlStart(first)) {
    cursor += 1
    while (cursor < lines.length) {
      if (lines[cursor].trim() === '') {
        cursor += 1
        continue
      }
      if (leadingIndent(lines[cursor]) === 0) break
      cursor += 1
    }
    return { value: null, nextIndex: cursor }
  }

  let text = ''
  let hasText = false
  let blanks = 0
  while (cursor < lines.length) {
    const line = lines[cursor]
    if (line.trim() === '') {
      blanks += 1
      cursor += 1
      continue
    }
    if (leadingIndent(line) === 0) break
    const piece = line.trim()
    if (!hasText) {
      text = piece
      hasText = true
      blanks = 0
    } else if (blanks > 0) {
      text += `${'\n'.repeat(blanks)}${piece}`
      blanks = 0
    } else {
      text += ` ${piece}`
    }
    cursor += 1
  }
  return { value: hasText ? text : null, nextIndex: cursor }
}

function isNestedYamlStart(first: string): boolean {
  if (first === '-' || first.startsWith('- ')) return true
  if (first.startsWith('[') || first.startsWith('{')) return true
  return splitYamlKeyValue(first) !== null
}

/** 纯量里的引号不是语法分隔符：只有行首或空白后的 `#` 才开始 YAML 注释。 */
function stripPlainComment(value: string): string {
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '#' && (index === 0 || value[index - 1] === ' ' || value[index - 1] === '\t')) {
      return value.slice(0, index).trimEnd()
    }
  }
  return value.trimEnd()
}

function parseQuotedScalar(raw: string, quote: '"' | "'"): { value: string; rest: string } {
  let value = ''
  for (let index = 1; index < raw.length; index += 1) {
    const char = raw[index]
    if (quote === "'") {
      if (char === "'") {
        if (raw[index + 1] === "'") {
          value += "'"
          index += 1
          continue
        }
        return { value, rest: raw.slice(index + 1) }
      }
      value += char
      continue
    }
    if (char === '"') return { value, rest: raw.slice(index + 1) }
    if (char === '\\') {
      const next = raw[index + 1]
      if (next === undefined) throw new Error('Unterminated escape sequence in double-quoted value')
      index += 1
      switch (next) {
        case '0': value += '\0'; break
        case 'a': value += '\x07'; break
        case 'b': value += '\b'; break
        case 't': value += '\t'; break
        case 'n': value += '\n'; break
        case 'v': value += '\v'; break
        case 'f': value += '\f'; break
        case 'r': value += '\r'; break
        case 'e': value += '\x1b'; break
        case ' ': value += ' '; break
        case '"': value += '"'; break
        case '/': value += '/'; break
        case '\\': value += '\\'; break
        case 'N': value += '\u0085'; break
        case '_': value += '\u00a0'; break
        case 'L': value += '\u2028'; break
        case 'P': value += '\u2029'; break
        case 'x':
        case 'u':
        case 'U': {
          const length = next === 'x' ? 2 : next === 'u' ? 4 : 8
          const hex = raw.slice(index + 1, index + 1 + length)
          if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(hex)) {
            throw new Error('Invalid hexadecimal escape in double-quoted value')
          }
          value += String.fromCodePoint(parseInt(hex, 16))
          index += length
          break
        }
        default:
          throw new Error(`Invalid escape sequence "\\${next}" in double-quoted value`)
      }
      continue
    }
    value += char
  }
  throw new Error(
    quote === '"'
      ? 'Unterminated double-quoted value in skill frontmatter'
      : 'Unterminated single-quoted value in skill frontmatter',
  )
}

function isBalancedFlow(text: string): boolean {
  let depth = 0
  let quote: '"' | "'" | null = null
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (quote === '"' && char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '[' || char === '{') depth += 1
    else if (char === ']' || char === '}') depth -= 1
  }
  return depth === 0 && quote === null
}

function parsePlainScalar(text: string): unknown {
  const value = text.trim()
  // YAML 纯量里的 `: `（或行尾冒号）会被解析成嵌套映射，而不是字符串。
  if (/:(?:\s|$)/.test(value)) {
    throw new Error('Nested mappings are not allowed in a plain scalar value; quote the value or use a block scalar')
  }
  if (value === '' || value === '~' || value === 'null' || value === 'Null' || value === 'NULL') return null
  if (value === 'true' || value === 'True' || value === 'TRUE') return true
  if (value === 'false' || value === 'False' || value === 'FALSE') return false
  const normalized = value.replace(/_/g, '')
  if (/^[-+]?(?:0|[1-9][0-9]*)$/.test(normalized)) return Number(normalized)
  if (/^0x[0-9a-fA-F]+$/.test(value)) return parseInt(value.slice(2), 16)
  if (/^0o[0-7]+$/.test(value)) return parseInt(value.slice(2), 8)
  if (
    /^[-+]?(?:[0-9]+\.[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/.test(normalized)
    || /^[-+]?[0-9]+[eE][-+]?[0-9]+$/.test(normalized)
  ) {
    return Number(normalized)
  }
  if (/^[-+]?\.(?:inf|Inf|INF)$/.test(value)) return value.startsWith('-') ? -Infinity : Infinity
  if (/^\.(?:nan|NaN|NAN)$/.test(value)) return NaN
  return value
}
