/* global process */
/**
 * run-functional-test-suite — 运行功能测试模块。
 *
 * 模块：interaction（界面交互）、display（界面显示）、services（后台服务）、flows（跨层流程）。
 * 不传参数运行全部模块；也可传一个或多个模块名。
 * Node 测试走默认 Vitest 配置；包含 *.browser.tsx 的模块会额外使用真实浏览器配置运行。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODULE_ORDER = ['interaction', 'display', 'services', 'flows']
const MODULE_LABELS = {
  interaction: '界面交互功能',
  display: '界面显示功能',
  services: '后台服务功能',
  flows: '跨层流程功能',
}
const MODULE_BROWSER_PORTS = {
  interaction: '63511',
  display: '63512',
  services: '63513',
  flows: '63514',
}

function fail(message) {
  console.error(`[test:functional] ${message}`)
  process.exit(1)
}

const requested = process.argv.slice(2)
const unknown = requested.filter(name => !MODULE_ORDER.includes(name))
if (unknown.length > 0) fail(`未知功能测试模块：${unknown.join(', ')}；可选：${MODULE_ORDER.join(', ')}`)
const modules = requested.length > 0
  ? MODULE_ORDER.filter(name => requested.includes(name))
  : MODULE_ORDER

function walk(directory) {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name)
    return entry.isDirectory() ? walk(fullPath) : [fullPath]
  })
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: repositoryRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: process.env,
    ...options,
  })
}

function ensurePrepared() {
  const prepared = run(process.execPath, [path.join('scripts', 'prepare-native-for-node.mjs')])
  if (prepared.error) fail(`准备 better-sqlite3 Node 旁路失败：${prepared.error.message}`)
  if (prepared.status !== 0) process.exit(prepared.status ?? 1)
}

function runVitest(args, env = process.env) {
  const result = run(
    'pnpm',
    ['exec', 'vitest', 'run', ...args],
    { shell: process.platform === 'win32', env },
  )
  if (result.error) fail(`启动 Vitest 失败：${result.error.message}`)
  return result.status ?? 1
}

ensurePrepared()

for (const name of modules) {
  const label = MODULE_LABELS[name]
  const moduleDir = `tests/functional/${name}`
  const files = walk(path.join(repositoryRoot, moduleDir))
    .map(file => path.relative(repositoryRoot, file).split(path.sep).join('/'))
  const browserTests = files.filter(file => file.endsWith('.browser.tsx'))
  const nodeTests = files.filter(file => /\.test\.tsx?$/u.test(file) && !file.endsWith('.browser.tsx'))
  if (browserTests.length === 0 && nodeTests.length === 0) {
    fail(`功能测试模块 ${name}（${label}）没有测试文件：${moduleDir}`)
  }

  console.log(`\n[test:functional] ${name}（${label}）`)
  if (nodeTests.length > 0) {
    console.log(`[test:functional] Node 测试 ${nodeTests.length} 个文件`)
    const status = runVitest([moduleDir])
    if (status !== 0) process.exit(status)
  }
  if (browserTests.length > 0) {
    console.log(`[test:functional] 浏览器测试 ${browserTests.length} 个文件`)
    const port = process.env.AI_NOVEL_VITEST_BROWSER_API_PORT || MODULE_BROWSER_PORTS[name]
    const status = runVitest(
      ['--config', 'vitest.browser.config.ts', moduleDir],
      { ...process.env, AI_NOVEL_VITEST_BROWSER_API_PORT: port },
    )
    if (status !== 0) process.exit(status)
  }
}
