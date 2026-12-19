# 发布测试（Release Tests）

本目录是发布工程与工程/CI 的独立测试套件，不属于产品功能测试，也不计入架构测试。它验证发布策略、
发布流程合同、证据/资格收据、Windows 打包/更新工具，以及构建/仓库卫生/测试基础设施的确定性合同，
防止发布门禁和工程基线本身失效。测试专用 setup、source-contract helper 和通用 helper 仍留在 `tests/` 根。

真实的 Windows 安装包构建、安装/卸载 smoke、签名观测和更新端到端验收仍由
`.github/workflows/windows-cloud-build-test.yml` 与
`.github/workflows/cross-platform-runtime-artifact-promotion.yml` 在 Windows runner 上执行；
本目录用 fixture、假命令和本地脚本验证这些流程的规则，不替代真实云端验收。

## 覆盖范围

| 方面 | 测试文件（均在 `tests/release/`） | 守护内容 |
| --- | --- | --- |
| 发布策略 | `release-profile-contract.test.ts`、`release-version.test.ts`、`release-paths.test.ts` | 发布 profile、版本/资产名、清理路径与只读边界。 |
| 云构建清单 | `generate-cloud-build-manifest.test.ts` | Windows 预构建证据、资产哈希与 manifest 生成。 |
| 发布证据/资格 | `release-evidence-v2.test.ts`、`release-qualification-adapter.test.ts`、`finalize-legacy-qualification.test.ts`、`release-promotion-qualification-entities.test.ts`、`release-promotion-repository-separation.test.ts` | evidence v2 初始化/记录/校验、旧版资格收据归一化与最终打包、晋级实体和仓库隔离。 |
| Artifact 保留 | `release-artifact-retention.node-test.mjs` | 晋级完成后仅清理已发布资产对应的中间 artifact，保留证据与安全边界。 |
| 流水线合同 | `windows-cloud-build-workflow.test.ts`、`cross-platform-runtime-artifact-promotion-workflow.test.ts`、`renderer-browser-qualification-contract.test.ts` | 云构建/晋级 workflow 的权限、固定 SHA、证据链、超时与浏览器资格步骤。 |
| 打包与包验证 | `package-contract.test.ts`、`release-native-restore.test.ts`、`verify-win-package.test.ts`、`smoke-win-installer.test.ts` | 依赖/打包配置、原生模块恢复回退、包内容校验、安装/卸载 smoke 脚本合同。 |
| 更新交付 | `verify-github-update-release.test.ts`、`verify-win-update-artifacts.test.ts`、`windows-in-app-update-e2e.test.ts` | Release 更新资产、完整性校验与 Windows 应用内更新脚本/证据合同。 |
| 更新交互安全 | `update-section.interaction.test.ts`、`browser-fixtures/update-section-harness.*` | 真实浏览器验证：有未保存修改或运行中工作流时阻止更新重启，必须明确保存/放弃后继续。 |
| 最终发布闸门 | `release-win-verify.test.ts` | 发布验证编排、monitor 启动/清理、结果证据与超时/失败闭环；其中一项专门验证 Windows 以 8.3 短路径报告 NSIS 临时 helper 时，monitor 能把短路径还原成长路径、确认 helper 属于受信 TEMP 根的直接子目录，并只在身份绑定的 TEMP 宿主被观察到后才放行该进程链（防误拒与防路径别名绕过，不是要求用户开启 8.3）。 |
| 工程/CI 工具 | `check-i18n-coverage.test.ts`、`native-abi.test.ts`、`prepare-native-for-electron.test.ts`、`renderer-public-asset-paths.test.ts`、`renderer-surface-e2e.test.ts` | i18n 覆盖检查、原生模块 ABI 准备与校验、公共资源路径、渲染层 E2E runner 的外围合同。 |
| 校准工具 | `continuity-calibration.node-test.mjs`、`continuity-calibration-runner.node-test.mjs` | 连续性校准消息构造、结果解析/汇总，以及 runner 拒绝非法 gold 输入且不写 output；旧的 b96e102 一次性源码基线冻结不再作为可重复测试。 |
| 仓库与文档卫生 | `gitignore-worktree-hygiene.test.ts`、`public-repository-hygiene.test.ts`、`readme-localization.test.ts`、`source-contract.test.ts` | gitignore/worktree 卫生、公开仓库卫生、README 双语一致性、源文件换行归一化 helper。 |
| 测试基础设施合同 | `setup-locale.test.ts`、`test-placement-contract.test.ts` | 测试 locale 隔离、测试集中放置/命名/目录归属规则。 |

## 运行

```powershell
pnpm run test:release
```

该命令先运行 `tests/release/**/*.test.ts`（Vitest，含更新交互与测试基础设施合同），再运行
`tests/release/*.node-test.mjs`（artifact retention 与连续性校准工具）。

## 变更规则

- 发布策略、workflow、证据 schema、打包或更新校验行为有意变化时，在同一个变更里更新对应发布测试、
  release profile / ADR，并说明新旧发布合同的差异。
- 不得为了让测试变绿放宽或删除签名披露、证据绑定、固定 SHA、artifact 保留、更新完整性等发布闸门。
- 本目录只放发布工程、工程/CI、仓库卫生与测试基础设施合同，不放产品功能验收。产品界面/服务/工作流
  的功能测试全部放在 `tests/functional/{interaction,display,services,flows}/`；架构边界测试放在
  `tests/architecture/**`。构建/CI 工具的合同测试也归本目录，不再散落到 `tests/scripts/**` 或 `tests/` 根。
