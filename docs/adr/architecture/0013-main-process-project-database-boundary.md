# 架构 ADR 0013：主进程项目数据库访问边界

- 状态：已实施（P3 完成；基线已清零）
- 领域：主进程数据访问 / IPC controller 与 Pi 工具边界

## 背景

`electron/database.ts` 同时承担连接生命周期与全局项目数据库句柄入口，导致：

- repository 之外的 controller、Pi 工具与服务也直接导入 `database.ts`，并调用 `getProjectDb()`/`getCurrentProjectPath()`；
- 全局当前项目/数据库句柄是隐式环境，绕过 repository 的 schema、事务与项目会话边界；
- `electron/controllers/db-controller.ts` 一个文件注册大量 IPC handler，直接导入几乎所有 repository，任何领域变更都集中到同一热点文件。

SQLite 仍是唯一项目事实源；问题不是使用 SQLite，而是访问入口没有收口。

## 决策

1. **`electron/database.ts` 仅作为低层连接生命周期模块**：生产代码中只允许 `electron/repositories/**` 与新建的 `electron/database-lifecycle.ts` 导入它。`database-lifecycle.ts` 暴露项目数据库打开、关闭、就绪查询等生命周期操作，供组合根和项目生命周期流程使用。
2. **repository 拥有数据访问**：controller、Pi 工具和应用服务不得直接调用 `getProjectDb()` 或持有原始 `Database` 句柄；需要读取/写入领域数据时调用 repository/领域 service。repository 负责 schema、SQL 与事务边界。
3. **显式项目会话**：Pi 工具与 controller 通过工具上下文/`ProjectAccess` 接收冻结的项目会话或项目路径，不再在调用点读取全局 `getCurrentProjectPath()`；项目切换或关闭后，旧会话请求必须继续被拒绝。
4. **拆分数据库 IPC controller**：`electron/controllers/db-controller.ts` 收缩为组合根，按 repository/领域所有权拆出 `electron/controllers/db/*` 子注册器（project-core、blueprint、character、draft、continuity、narrative、review、workflow-records）与共享 `shared.ts` 包装。每个子模块只依赖本领域 repository/service；channel 名、参数、返回值及统一的 mutation guard/项目会话校验语义不变。
5. **只减不增**：`tests/architecture/system/coupling.test.ts` 的 R9 与 `tests/architecture/helpers/coupling-baseline.ts` 的 `LEGACY_DATABASE_IMPORTERS` 在迁移期间记录历史非 repository 导入者；禁止新增，迁移完成后清空。

## 后果与权衡

- 收益：数据库连接与 schema 细节被收口在 repository；Pi 工具和 controller 可单测且不会越过项目会话边界；多领域 IPC 变更不再集中在一个大文件。
- 权衡：部分原本直接 SQL 的工具/controller 需要新增或复用 repository 方法；controller 拆分需要保持统一的 mutation guard 包装，测试需按领域镜像更新。
- 守护：`tests/architecture/system/coupling.test.ts` R9、分层契约 R1–R5、`tests/architecture/modules/main-process.test.ts` 的 repository 数据层边界，以及现有 project/db-controller/pi 工具测试与项目会话回归测试。
