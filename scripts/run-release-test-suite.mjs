/* global process */
/**
 * run-release-test-suite — 运行发布测试。
 *
 * 发布测试覆盖发布策略/配置、GitHub Actions 合同、发布证据与资格收据、
 * Windows 打包/更新验证脚本，以及并入的工程/CI、仓库卫生和测试基础设施合同；
 * 不负责在本机实际构建安装包或发布 GitHub Release。
 * 真实的 Windows 构建、安装包 smoke 与更新验收在云端 qualification workflow 执行。
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extraArgs = process.argv.slice(2)

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: repositoryRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: process.env,
    ...options,
  })
}

const prepareNative = run(process.execPath, [path.join('scripts', 'prepare-native-for-node.mjs')])
if (prepareNative.status !== 0) {
  console.error('[test:release] 准备 better-sqlite3 Node 旁路失败，发布测试未运行')
  process.exit(prepareNative.status ?? 1)
}

const vitest = run(
  'pnpm',
  ['exec', 'vitest', 'run', 'tests/release', ...extraArgs],
  { shell: process.platform === 'win32' },
)
if (vitest.error) console.error('[test:release] 启动 Vitest 失败:', vitest.error.message)
if (vitest.status !== 0) process.exit(vitest.status ?? 1)

const nodeTestFiles = readdirSync(path.join(repositoryRoot, 'tests', 'release'))
  .filter(name => name.endsWith('.node-test.mjs'))
  .sort()
  .map(name => path.join('tests', 'release', name))
const nodeTests = run(process.execPath, ['--test', ...nodeTestFiles])
if (nodeTests.error) {
  console.error('[test:release] 启动 node:test 失败:', nodeTests.error.message)
}
process.exit(nodeTests.status ?? 1)
