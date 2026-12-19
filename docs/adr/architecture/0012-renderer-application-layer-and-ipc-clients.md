# 架构 ADR 0012：渲染层应用编排层与领域 IPC 客户端边界

- 状态：已实施（P1–P4 完成；基线已清零）
- 领域：渲染层分层 / 渲染-主进程 IPC 传输边界

## 背景

渲染层原先只区分 `components`、`stores`、`services` 与 `shared`，但 `stores` 与 `services` 之间没有方向约束：

- service 直接读取/写入 Zustand store，store 又静态导入 orchestration service，形成层级上的双向依赖；
- 通用 `ipc-client.ts` 被组件、store 和 service 直接导入，channel 字符串散落在渲染层各处，`window.velaAPI` 还存在旁路访问；
- 全部 IPC channel 声明集中在单个 `ipc-channels.ts`，大量模块仅以类型方式依赖这份巨型契约；
- 组件直接调用 workflow/agent 编排器及原始数据库通道，视图层承担了应用用例与持久化细节；
- 所有组件直接订阅 `locale-store` 等全局单例，公共读取入口形成很高的修改扇入。

`tests/architecture/system/layering.test.ts` 的“无值依赖环、不得反向依赖 components”是必要的底线，但它不包含上述双向业务依赖与基础设施直连。

## 决策

1. **新增显式应用层 `src/application/**`**：承载跨 store 用例编排、项目生命周期、工作流运行、agent renderer 动作、导出/清理等。应用层可以依赖 stores、services、shared、helpers、prompts，但不得依赖 components，也不包含 React JSX。
2. **services 保持无状态且 store-free**：`src/services/**` 不依赖 `src/stores/**`、`src/application/**` 或 `src/components/**`。纯领域计算、协议适配和领域客户端留在 services；需要组合多个 store 的代码迁入 application。
3. **stores 只做状态容器**：`src/stores/**` 可以依赖其他 store、store-free service 或领域客户端，但不得依赖 application/components。store 内需要触发生命周期或界面副作用时，通过显式 `RendererServices` 容器读取应用层端口（见 ADR 0014），不静态导入应用编排器，也不保留可变的单端口全局变量。
4. **领域 IPC 客户端是渲染层唯一传输出口**：通用 `src/services/ipc-client.ts` 只由 `src/services/clients/**`（及自身诊断 sink）使用；领域客户端封装 channel、参数/返回类型、项目会话冻结与传递、结果解包、错误归一化和订阅清理。components 与 stores 不得直接导入 `ipc-client.ts`，不得写入原始 `ipc.invoke*`/`ipc.on` channel 调用或访问 `window.velaAPI`。components 通过 store action、application 用例或领域客户端函数工作。
5. **IPC 契约按领域拆分**：channel 类型定义迁至 `src/shared/ipc/<domain>.ts`，`src/shared/ipc-channels.ts` 只负责组合与重导出 `AllInvokeChannels`/`AllEventChannels`；channel 名、参数、返回值保持不变。
6. **视图公共读取入口独立**：纯展示基础组件不读取 store；i18n 等高频读取通过 view 层的适配 hook（如 `useI18n`）统一暴露，保持 `locale-store` 为唯一状态源。事件总线的领域刷新事件由 application 拥有，组件不直接导入或发射全局事件总线。
7. **逐步收紧、只减不增**：`tests/architecture/system/coupling.test.ts` 的 R6–R8、R10 与 `tests/architecture/helpers/coupling-baseline.ts` 记录迁移前的历史边；每个迁移切片删除对应基线条目，禁止新增条目。

## 后果与权衡

- 收益：服务逻辑可独立单测、store 不再隐式启动跨模块业务、组件不再知道 channel 与数据库细节；项目会话、取消和错误处理集中到领域客户端；后续拆分大组件有明确的用例下沉位置。
- 权衡：多一层 `application` 与 `clients` 转发，需要维护少量委托代码；跨 store 流程的调用点和测试 mock 需要从 store/service 改到显式用例或客户端。迁移期间基线清单会出现“旧代码暂时允许”，但不得扩大。
- 守护：`tests/architecture/system/layering.test.ts`（R1–R5）与 `tests/architecture/system/coupling.test.ts`（R6–R11）配合 AST 依赖图助手 `tests/architecture/helpers/dependency-graph.ts` 执行约束；分模块边界（渲染层、UI、主进程）见 `tests/architecture/modules/`；R11 的 store→store 预算及剩余边原因见 ADR 0015。
