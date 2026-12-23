# 架构 ADR 0014：渲染层显式服务组合与 fail-fast 端口容器

- 状态：已实施
- 领域：渲染层组合根 / 端口与依赖注入
- 相关：ADR 0012

## 背景

ADR 0012 引入 application 层后，stores/services 通过 `src/services/ports/**` 读取 application 能力以避免反向静态依赖。但初版端口实现存在以下问题：

- 每个端口各自维护模块级可空变量与独立 `register*` 函数；
- 缺失端口时行为不一致：project workflow gate 返回 `true` 直接放行、agent renderer action 返回 `undefined`、workflow listener 静默 no-op，只有 generation runtime environment 与 editor snapshot 抛错；
- project lifecycle hooks 也是 project-store 内的另一个全局登记口，并带静默降级；
- 组合根安装发生在 App 挂载后的异步 effect 中，启动顺序变化或漏注册只能在运行时表现为跳过确认/动作静默失败；
- 多个测试文件在模块顶层手工 register，容易相互污染，也重复模拟真实组合。

## 决策

1. **一个显式容器契约**：`src/services/ports/renderer-services.ts` 定义 `RendererServices` 及全部端口类型，包含 project lifecycle hooks、project workflow gate、workflow UI listener、agent editor snapshot provider、agent renderer action handler、generation runtime renderer environment、assistant task routing、editor draft ledger（读取、整表替换、按项目清理、组合写入器）、draft editor tab sync。
2. **单一安装/读取入口**：`installRendererServices(services)` 在安装前校验每个必需端口，缺失或不可调用时立即抛错；重复安装未清理的容器也抛错。`getRendererServices()` 未安装时抛错。清理函数幂等且只卸载自己安装的那一份。
3. **显式组装，不在启动后异步补装**：`src/application/create-renderer-services.ts` 的 `createRendererServices()` 只返回对象；`src/main.tsx` 在 `ReactDOM.createRoot()` 之前调用 `installRendererServices(createRendererServices())`。`initProjectService`/`disposeProjectService` 只管理事件监听，不再注册任何端口。
4. **适配器统一 fail-fast**：各单端口模块（editor snapshot、renderer action、generation environment、project workflow gate、assistant task routing、editor draft ledger、draft editor tab sync、workflow UI port）及 project-store 的生命周期钩子只调用容器；缺失时同步抛错或异步拒绝，不再有静默放行、空动作或 no-op。agent renderer action 监听器会把拒绝转成明确的失败回复。
5. **测试 bootstrap 使用同一组合根**：`tests/setup-renderer-services.ts` 在 `beforeEach` 中延迟导入并安装真实 `createRendererServices()`（延迟避免抢在测试的 `vi.mock` 之前加载传输层），`afterEach` 清理。需要局部 fake 的测试调用 `tests/helpers/renderer-services.ts` 的 `replaceTestRendererServices(overrides)`，仍走完整校验与自动清理，不再直接写单端口全局变量。
6. **端口自检成为测试**：`tests/functional/services/services/ports/renderer-services.test.ts` 覆盖完整安装、重复安装拒绝、缺失端口校验、未安装时所有适配器 fail-fast；`tests/functional/services/application/create-renderer-services.test.ts` 验证真实组合可安装、清理幂等，以及生产入口先安装再挂载 React。

## 后果与权衡

- 收益：漏装/漏清理在启动或测试边界的第一个调用点立即暴露；所有端口有一条可审计的安装路径；测试获得与生产一致的真实端口，不再散落手工注册。
- 权衡：容器本身仍是模块级读取点，但它是唯一受校验的容器，且生产仅由 `src/main.tsx` 安装一次；局部测试替身必须显式替换并依赖测试 bootstrap 清理。
- `dialog-port` 保留其既有设计：它是 UI 反馈 Seam，文档明确未注入时降级为 console，避免非 UI 环境崩溃；后续也可纳入同一组合对象，但不与本次业务端口 fail-fast 语义混用。
