# 功能测试（Functional Tests）

功能测试是当前产品需求的回归护栏，按验证目的分为四个独立模块：

| 模块 | 目录 | 职责 |
| --- | --- | --- |
| 界面交互功能 | `tests/functional/interaction/` | 点击、输入、键盘、拖拽、确认/取消、保存/加载/禁用/错误等用户交互和状态变化。 |
| 界面显示功能 | `tests/functional/display/` | 布局、响应式、溢出/截断、主题/对比度、双语字体排版、图标与空/加载/错误态等可观察显示结果。 |
| 后台服务功能 | `tests/functional/services/` | 领域/应用服务、工作流、生成运行时、Pi 业务逻辑、SQLite 仓库/迁移、取消、错误、并发与恢复。 |
| 跨层流程功能 | `tests/functional/flows/` | 关键用户/业务全链路跨越 UI/store/client、IPC、controller/handler、service/repository 并返回结果或反映到状态。 |

## 与旧测试体系的关系（已迁移）

- 原 `tests/src/**` 与 `tests/electron/**` 下的全部功能测试、helper、fixture 与截图快照已迁移到上面四个模块；旧 `tests/src`、`tests/electron` 目录已删除，不再作为测试位置存在。
- 迁入的测试保留原 `src/` 或 `electron/` 的相对子目录结构（例如 `services/services/**`、`services/electron/**`、`interaction/components/**`、`display/components/**`），import 路径已按新位置修正；新增行为用例放在模块根目录。四个模块现在承载全部产品功能测试，不再有并行的旧测试树。
- 迁入测试是当前需求的回归资产；未来修改或删除必须按“需求是否仍成立”判断，并逐步把迁入的源码字符串/实现细节断言改为可观察行为断言。禁止为过时旧测试保留生产兼容层。
- 架构测试在 `tests/architecture/**`：边界/依赖/耦合 ratchet，不验证业务行为。功能开发不修改架构测试。
- 发布、工程/CI、仓库卫生与测试基础设施合同在 `tests/release/**`：不承载产品功能验收。
- 模块 `README.md` 说明各自边界、已有测试、运行方式与已知限制；跨模块/跨关注点的测试按主要验收目的归类，不重复堆三份。

## 运行

```powershell
pnpm run test:functional                     # 依次运行四个功能模块（有浏览器测试的模块用真实浏览器）
pnpm run test:functional:interaction        # 仅界面交互
pnpm run test:functional:display            # 仅界面显示
pnpm run test:functional:services           # 仅后台服务
pnpm run test:functional:flows              # 仅跨层流程
```

`scripts/run-functional-test-suite.mjs` 会先准备 better-sqlite3 Node 旁路；每个模块的 `.test.ts(x)` 走默认 Vitest 配置，`.browser.tsx` 额外走 `vitest.browser.config.ts` 的 Chromium 真实浏览器配置。也可以单跑某个文件：`pnpm exec vitest run tests/functional/<module>/<file>.test.ts`，浏览器文件用 `pnpm exec vitest run --config vitest.browser.config.ts tests/functional/<module>/<file>.browser.tsx`。

## 修改原则

- 功能测试跟随当前产品需求：需求未变且测试抓到真回归，修产品；需求改变，同一改动更新验收条件与测试；功能/流程删除，删除对应测试，只把仍有效的承诺迁到新链路。
- 测试断言可观察结果（用户可见 DOM/role/文案、computed style、返回值、持久化结果、可恢复状态、副作用），不写源码字符串/正则/私有函数名/固定内部实现细节。
- 禁止 `it.skip`、`describe.skip`、`todo`、known-failure 基线、永久 no-op 兼容 shim 或固定旧数值预算维持过时测试。真实环境能力条件（如真实浏览器/系统 API 不可用）导致的不适用须由 harness 明确处理并记录，不伪装成通过。
- 不设覆盖率硬门槛。数据丢失、权限/项目会话隔离、不可逆写入、错误恢复和关键用户流程仍须硬断言，不能被重构绕过。
- 每个模块独立扩展自己的目录与 README；共享 runner/placement 只由维护测试基础设施的变更统一调整。
