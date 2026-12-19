# 发布测试（Release Tests）

本目录是发布工程的独立测试套件，不属于产品功能测试，也不计入架构测试。它验证发布策略、
发布流程合同、证据/资格收据和 Windows 打包/更新工具的确定性行为，防止发布门禁本身失效。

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
| 最终发布闸门 | `release-win-verify.test.ts` | 发布验证编排、monitor 启动/清理、结果证据与超时/失败闭环。 |

## 运行

```powershell
pnpm run test:release
```

该命令先运行 `tests/release/**/*.test.ts`（Vitest），再运行 `release-artifact-retention.node-test.mjs`。

## 变更规则

- 发布策略、workflow、证据 schema、打包或更新校验行为有意变化时，在同一个变更里更新对应发布测试、
  release profile / ADR，并说明新旧发布合同的差异。
- 不得为了让测试变绿放宽或删除签名披露、证据绑定、固定 SHA、artifact 保留、更新完整性等发布闸门。
- 本目录只测发布工程行为。产品界面/服务/工作流的功能测试放在 `tests/src/**` 与
  `tests/electron/**`；架构边界测试放在 `tests/architecture/**`。
