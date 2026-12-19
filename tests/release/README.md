# 发布与工程测试（Release & Engineering Tests）

本目录放发布流程、工程工具、仓库与文档卫生，以及测试基础设施的约定检查，不属于产品功能验收，也不计入架构边界测试。它用临时测试数据、模拟命令和受控浏览器验证规则本身，防止发布门禁、构建工具或测试基础设施在无人察觉的情况下失效。

真实的 Windows 安装包构建、安装/卸载冒烟验证、安装签名观测和应用内更新端到端验收，仍由 `.github/workflows/windows-cloud-build-test.yml` 与 `.github/workflows/cross-platform-runtime-artifact-promotion.yml` 在 Windows 运行环境上执行；本目录的本地检查不替代真实云端验收。测试专用的初始化代码、源码换行规范化辅助函数和通用测试支持代码仍留在 `tests/` 根。

## 覆盖范围

| 方面 | 测试文件（均在 `tests/release/`） | 检查内容 |
| --- | --- | --- |
| 发布策略与配置 | `release-profile-contract.test.ts`、`release-version.test.ts`、`release-paths.test.ts` | 发布配置、版本与资产名、清理路径及可写入边界。 |
| 云构建清单 | `generate-cloud-build-manifest.test.ts` | Windows 预构建记录、文件哈希与清单生成。 |
| 发布记录与资格确认 | `release-evidence-v2.test.ts`、`release-qualification-adapter.test.ts`、`finalize-legacy-qualification.test.ts`、`release-promotion-qualification-entities.test.ts`、`release-promotion-repository-separation.test.ts` | 第二版发布记录的初始化/记录/校验、旧版资格回执的归一化与最终打包、晋级资格实体和仓库隔离。 |
| 构建产物保留 | `release-artifact-retention.node-test.mjs` | 晋级完成后只清理已发布资产对应的中间构建产物，保留证据和安全边界。 |
| 发布流程约定 | `windows-cloud-build-workflow.test.ts`、`cross-platform-runtime-artifact-promotion-workflow.test.ts`、`renderer-browser-qualification-contract.test.ts` | 云构建与晋级工作流的权限、固定提交哈希、证据链、超时限制和浏览器资格步骤。 |
| 打包与包验证 | `package-contract.test.ts`、`release-native-restore.test.ts`、`verify-win-package.test.ts`、`smoke-win-installer.test.ts` | 依赖与打包配置、原生模块恢复回退、包内容校验、安装/卸载冒烟脚本约定。 |
| 更新交付 | `verify-github-update-release.test.ts`、`verify-win-update-artifacts.test.ts`、`windows-in-app-update-e2e.test.ts` | GitHub Release 更新资产、完整性校验与 Windows 应用内更新脚本/证据约定。 |
| 更新交互安全 | `update-section.interaction.test.ts`、`browser-fixtures/update-section-harness.*` | 真实浏览器验证：有未保存修改或正在运行的工作流时阻止更新重启，必须明确保存或放弃后才继续。 |
| 最终发布闸门 | `release-win-verify.test.ts` | 发布验证编排、进程监控器启动与清理、结果证据，以及超时/失败闭环。 |
| 工程与持续集成工具 | `check-i18n-coverage.test.ts`、`native-abi.test.ts`、`prepare-native-for-electron.test.ts`、`renderer-public-asset-paths.test.ts`、`renderer-surface-e2e.test.ts` | 国际化覆盖检查、原生模块二进制兼容性准备与校验、公共资源路径、界面渲染结果检查运行器的外围约定。 |
| 校准工具 | `continuity-calibration.node-test.mjs`、`continuity-calibration-runner.node-test.mjs` | 连续性校准消息构造、结果解析/汇总，以及运行器拒绝非法标准答案输入且不写输出目录；旧的一次性源码基线冻结不再作为可重复测试。 |
| 仓库与文档卫生 | `gitignore-worktree-hygiene.test.ts`、`public-repository-hygiene.test.ts`、`readme-localization.test.ts`、`source-contract.test.ts` | gitignore 与工作副本卫生、公开仓库卫生、README 双语一致性、源文件换行规范化辅助函数。 |
| 测试基础设施约定 | `setup-locale.test.ts`、`test-placement-contract.test.ts` | 测试语言环境隔离、测试集中放置/命名/目录归属规则。 |

## 运行

```powershell
pnpm run test:release
```

该命令先运行 `tests/release/**/*.test.ts`（Vitest，含更新交互与测试基础设施约定），再运行 `tests/release/*.node-test.mjs`（构建产物保留与连续性校准工具）。

## 变更规则

- 发布策略、工作流、发布记录结构、打包或更新校验行为有意变化时，在同一个变更里更新对应发布测试、发布配置或架构决策记录，并说明新旧发布约定的差异。
- 不得为了让测试变绿放宽或删除签名披露、证据绑定、固定提交哈希、构建产物保留、更新完整性等发布闸门。
- 本目录只放发布工程、工程/持续集成、仓库卫生与测试基础设施约定，不放产品功能验收。产品界面/服务/工作流的功能测试全部放在 `tests/functional/{interaction,display,services,flows}/`；架构边界测试放在 `tests/architecture/**`。构建/持续集成工具的约定测试也归本目录，不再散落到 `tests/scripts/**` 或 `tests/` 根。
