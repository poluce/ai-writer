import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * 测试集中放置契约：所有测试只存在于仓库根 tests/ 下。
 *
 * 只允许三套测试目录：tests/architecture/、tests/release/、tests/functional/{interaction,display,services,flows}/。
 * 不再使用 tests/src、tests/electron、tests/scripts 等旧测试树或 __tests__ 目录；
 * 浏览器测试、Node 测试与显式 node:test 各有固定命名。
 * 发布/工程/CI 与测试基础设施测试集中在 tests/release/；
 * 测试专用夹具同样归 tests/ 管理，不留在 scripts/ 等生产目录。
 */
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const ALWAYS_SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  '.runtime',
  '.vitest-attachments',
  '.agents',
  '.worktrees',
  '.pnpm-store',
  '.workbuddy',
  '.cache',
])
const ROOT_OUTPUT_DIRS = new Set(['dist', 'dist-electron', 'build', 'release', 'coverage'])

function isLocalOnlyDir(name: string, directory: string): boolean {
  if (ALWAYS_SKIPPED_DIRS.has(name)) return true
  if (directory === repositoryRoot && ROOT_OUTPUT_DIRS.has(name)) return true
  return name.startsWith('.') && name !== '.release'
}

function walkFiles(directory: string, collected: string[] = []): string[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (!isLocalOnlyDir(entry.name, directory)) walkFiles(fullPath, collected)
    } else {
      collected.push(fullPath)
    }
  }
  return collected
}

function toRepoPath(absolutePath: string): string {
  return path.relative(repositoryRoot, absolutePath).split(path.sep).join('/')
}

const FORBIDDEN_OUTSIDE_TEST_DIRS = new Set([
  '__tests__',
  '__mocks__',
  '__fixtures__',
  'browser-fixtures',
  '__screenshots__',
  '__snapshots__',
])

function findForbiddenTestDirs(directory: string, collected: string[] = []): string[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || isLocalOnlyDir(entry.name, directory)) continue
    const fullPath = path.join(directory, entry.name)
    const repoPath = toRepoPath(fullPath)
    const outsideTests = !repoPath.startsWith('tests/')
    if (
      (directory === repositoryRoot && entry.name === 'test')
      || entry.name === '__tests__'
      || (outsideTests && FORBIDDEN_OUTSIDE_TEST_DIRS.has(entry.name))
    ) {
      collected.push(repoPath)
      continue
    }
    findForbiddenTestDirs(fullPath, collected)
  }
  return collected
}

const TEST_FILE_PATTERN = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|\.browser\.[jt]sx?|\.node-test\.mjs)$/
const testFiles = walkFiles(repositoryRoot)
  .map(toRepoPath)
  .filter(file => TEST_FILE_PATTERN.test(file))
  .sort()

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repositoryRoot, relativePath), 'utf8')
}

describe('centralized test placement contract', () => {
  it('keeps every test-named file under tests/', () => {
    expect(testFiles.length).toBeGreaterThan(0)
    expect(testFiles.filter(file => !file.startsWith('tests/'))).toEqual([])
    expect(existsSync(path.join(repositoryRoot, 'tests'))).toBe(true)
  })

  it('removes colocated test and test-support directories outside tests/', () => {
    expect(findForbiddenTestDirs(repositoryRoot)).toEqual([])
    expect(existsSync(path.join(repositoryRoot, 'test'))).toBe(false)
  })

  it('keeps the update-section browser interaction fixtures under tests/release/', () => {
    expect(existsSync(path.join(repositoryRoot, 'tests/release/browser-fixtures/update-section-harness.html'))).toBe(true)
    expect(existsSync(path.join(repositoryRoot, 'tests/release/browser-fixtures/update-section-harness.tsx'))).toBe(true)
    expect(existsSync(path.join(repositoryRoot, 'scripts/browser-fixtures'))).toBe(false)
    const interactionTest = readRepoFile('tests/release/update-section.interaction.test.ts')
    expect(interactionTest).toContain('/tests/release/browser-fixtures/update-section-harness.html')
    expect(interactionTest).not.toContain('${address.port}/scripts/browser-fixtures/')
    const harness = readRepoFile('tests/release/browser-fixtures/update-section-harness.tsx')
    expect(harness).toContain("from '../../../src/components/updates/UpdateSection'")
  })

  it('keeps only the architecture, release, and four functional test suites', () => {
    const allowed = /^tests\/(?:architecture|release|functional)\//
    expect(testFiles.filter(file => !allowed.test(file))).toEqual([])
    for (const legacyDirectory of ['tests/src', 'tests/electron', 'tests/scripts']) {
      expect(existsSync(path.join(repositoryRoot, legacyDirectory)), legacyDirectory).toBe(false)
    }
    expect(existsSync(path.join(repositoryRoot, 'tests/release/release-artifact-retention.node-test.mjs'))).toBe(true)
    expect(existsSync(path.join(repositoryRoot, '.release/scripts/release-artifact-retention.mjs'))).toBe(true)
  })

  it('keeps architecture tests in the dedicated architecture suite', () => {
    for (const directory of ['system', 'modules', 'helpers']) {
      expect(existsSync(path.join(repositoryRoot, 'tests/architecture', directory))).toBe(true)
    }
    const architectureTests = testFiles.filter(file => file.startsWith('tests/architecture/'))
    expect(architectureTests.length).toBeGreaterThan(0)
    expect(architectureTests.every(file => file.endsWith('.test.ts'))).toBe(true)
  })

  it('keeps release contract tests in the dedicated release suite', () => {
    const releaseTests = testFiles.filter(file => file.startsWith('tests/release/'))
    expect(releaseTests.length).toBeGreaterThan(0)
    expect(releaseTests.every(file => file.endsWith('.test.ts') || file.endsWith('.node-test.mjs'))).toBe(true)

    expect(existsSync(path.join(repositoryRoot, 'tests/scripts'))).toBe(false)
    for (const legacyPath of [
      'tests/electron/package-contract.test.ts',
      'tests/source-contract.test.ts',
      'tests/test-placement-contract.test.ts',
      'tests/setup-locale.test.ts',
    ]) {
      expect(existsSync(path.join(repositoryRoot, legacyPath))).toBe(false)
    }
    expect(testFiles.filter(file => /^tests\/scripts\//.test(file))).toEqual([])
  })

  it('keeps functional tests in the four dedicated functional modules', () => {
    const modules = ['interaction', 'display', 'services', 'flows']
    for (const name of modules) {
      const moduleDirectory = path.join(repositoryRoot, 'tests/functional', name)
      expect(existsSync(moduleDirectory), `missing functional module: ${name}`).toBe(true)
      expect(existsSync(path.join(moduleDirectory, 'README.md')), `missing module README: ${name}`).toBe(true)
      expect(
        testFiles.filter(file => file.startsWith(`tests/functional/${name}/`)).length,
        `functional module has no tests: ${name}`,
      ).toBeGreaterThan(0)
    }
    const functionalTests = testFiles.filter(file => file.startsWith('tests/functional/'))
    expect(functionalTests.every(file => (
      modules.some(name => file.startsWith(`tests/functional/${name}/`))
      && /\.(?:test\.tsx?|browser\.tsx)$/.test(file)
    ))).toBe(true)
    expect(existsSync(path.join(repositoryRoot, 'tests/functional/README.md'))).toBe(true)
  })

  it('uses the centralized naming boundaries for node, browser, and node:test suites', () => {
    const browserTests = testFiles.filter(file => file.endsWith('.browser.tsx'))
    const nodeTests = testFiles.filter(file => file.endsWith('.node-test.mjs'))

    expect(browserTests.length).toBeGreaterThan(0)
    expect(browserTests.every(file => file.startsWith('tests/functional/'))).toBe(true)
    expect(nodeTests.sort()).toEqual([
      'tests/release/continuity-calibration-runner.node-test.mjs',
      'tests/release/continuity-calibration.node-test.mjs',
      'tests/release/release-artifact-retention.node-test.mjs',
    ])
    const unexpected = testFiles.filter(file => ![
      /^tests\/.+\.test\.tsx?$/,
      /^tests\/functional\/.+\.browser\.tsx$/,
      /^tests\/release\/.+\.node-test\.mjs$/,
    ].some(pattern => pattern.test(file)))
    expect(unexpected).toEqual([])
  })

  it('wires Vitest, TypeScript, browser tests, and node:test to the tests directory', () => {
    const viteConfig = readRepoFile('vite.config.ts')
    const browserConfig = readRepoFile('vitest.browser.config.ts')
    const settingsBrowserConfig = readRepoFile('vitest.settings-browser.config.ts')
    const tsconfig = readRepoFile('tsconfig.json')
    const promotionWorkflow = readRepoFile('.github/workflows/cross-platform-runtime-artifact-promotion.yml')

    expect(viteConfig).toContain("include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx']")
    for (const setupFile of [
      'tests/setup-vela-home.ts',
      'tests/setup-locale.ts',
      'tests/setup-better-sqlite3.ts',
      'tests/setup-renderer-services.ts',
    ]) {
      expect(viteConfig).toContain(`'${setupFile}'`)
    }
    expect(viteConfig).not.toMatch(/['"][^'"]*__tests__/)
    expect(browserConfig).not.toMatch(/['"][^'"]*__tests__/)
    expect(browserConfig).toContain("include: ['tests/**/*.browser.tsx']")
    expect(browserConfig).toContain(
      "setupFiles: ['tests/setup-locale.ts', 'tests/setup-renderer-services.ts']",
    )
    expect(settingsBrowserConfig).not.toMatch(/['"][^'"]*__tests__/)
    for (const name of [
      'embedding-registration-entry',
      'prompt-global-persistence',
      'prompt-load-errors',
    ]) {
      expect(settingsBrowserConfig).toContain(
        `'tests/functional/interaction/components/settings/${name}.browser.tsx'`,
      )
    }
    expect(tsconfig).toContain('"include": ["src", "electron", "tests"]')
    expect(promotionWorkflow).toContain(
      'node --test tests/release/release-artifact-retention.node-test.mjs',
    )
    for (const required of [
      'tests/setup-vela-home.ts',
      'tests/setup-locale.ts',
      'tests/setup-better-sqlite3.ts',
      'tests/setup-renderer-services.ts',
      'tests/source-contract.ts',
      'tests/helpers/node-test-secure-file-system.ts',
    ]) {
      expect(existsSync(path.join(repositoryRoot, required)), required).toBe(true)
    }
  })
})
