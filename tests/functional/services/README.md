# 后台服务功能测试模块

本目录是 ai-writer（Vela）独立功能测试模块中的「后台服务功能」部分，只验证不依赖界面渲染与点击交互的后台可观察行为。

## 模块职责

- 领域/应用服务：主进程服务与渲染层后台服务在输入、返回值和持久化结果上的行为。
- 工作流与生成运行时：运行状态流转、取消、资源占用、错误处理与安全边界。
- Pi 业务逻辑：写作 Skill、会话持久化、工具能力等不经过 UI 的业务规则。
- SQLite repository：项目数据库的持久化、事务、回滚、幂等、并发与恢复。
- 跨存储一致性：SQLite 权威事实与项目文件、定稿实体稿、恢复候选、幂等回执等派生结果之间的一致性。
- 迁移与恢复：对历史数据和未完成操作的可重复、可清理、可回滚处理。

测试应围绕产品风险和需求做黑盒行为验证，重点覆盖：数据丢失、权限绕过、不可逆写入、项目/会话串数据、取消与错误恢复、并发写入冲突、事务回滚、持久化幂等。

## 边界

- **不验证**界面布局、样式、文案显示、点击/输入/拖拽/键盘等交互；这些属于同级的 `tests/functional/interaction/` 与 `tests/functional/display/`。
- **不验证**从 UI 经 IPC、controller、service/repository 再回到 UI 状态的完整跨层流程；这些属于 `tests/functional/flows/`。
- **不验证**模块边界、依赖方向、进程隔离与耦合 ratchet；这些属于 `tests/architecture/`。
- **不验证**发布 profile、打包、更新、CI/workflow 等发布工程合同；这些属于 `tests/release/`。
- 不直接调用真实模型 Provider、不访问真实 `~/.vela`、不依赖桌面端原生 Electron 进程。外部存储边界用临时目录和临时项目数据库验证。
- 不把源码字符串、正则匹配、私有字段或内部调用顺序当作断言对象；行为测试应通过公开服务/repository、契约返回值、SQLite 持久化结果、文件系统副作用和错误结果观察系统。

## 与旧测试体系的关系

- 原 `tests/src/**`、`tests/electron/**` 中按后台行为归类的全部测试已迁入本模块子目录，保留 `services/**`、`stores/**`、`shared/**`、`i18n/**`、`application/**`、`electron/**` 等原相对路径；旧 `tests/src`、`tests/electron` 已删除。它们是当前后台服务回归的主体，覆盖项目会话/授权、数据库生命周期、Pi Durable、repository 事务与迁移等。
- 本模块根目录保留新增的、以风险为导向的后台行为用例，补充旧测试尚未直接覆盖的集成/边界场景，例如：真实初始化项目库后的清空事务回滚与文件恢复、定稿 outbox 与实体稿冲突重试的跨存储链路、自定义 Writing Skill 的用户/项目作用域隔离与非法名称防护、工作流取消期间资源占用的释放时机。
- 后续新增或修复行为时，在迁入的相邻旧测试子目录补充/更新，或在模块根新增独立后台行为用例；都在本模块内完成，不再新建并行测试树。迁入旧测试中的源码字符串/实现细节断言应逐步改写成可观察行为断言。

## 当前用例

模块根目录新增 4 个测试文件、9 个用例：

| 文件 | 关注点 | 已验证行为 |
| :--- | :--- | :--- |
| `writing-skill-service.test.ts` | Pi 业务 / 应用服务 / 文件作用域隔离 | 用户级与项目级 Writing Skill 的创建、重复安装保护、正文更新时保留未变元数据、删除只作用于目标作用域、非法名称与路径穿越被拒绝且不越界写入/删除 |
| `project-clear-transaction.test.ts` | SQLite 事务 / 数据安全 / 文件恢复 | 真实初始化项目库中清空生成文本会同时清理草稿、修订、恢复候选、后处理、摘要、定稿 outbox 与生成稿文件，并保留细纲、角色、项目身份及创作设置；在后续删除失败时 SQLite 全量回滚且移动到回收目录的章节文件被恢复 |
| `finalization-manuscript-recovery.test.ts` | 定稿持久化 / 实体稿投影恢复 / 错误处理 | 定稿事实先提交，实体稿投影发生同名冲突时保持已提交事实为 pending、不覆盖已有文件，并在移除冲突后由新的服务实例按冻结快照重试发布；outbox 写入失败时回滚数据库且不发布任何实体稿文件 |
| `workflow-cancel-resource-release.test.ts` | 工作流 / 取消 / 并发资源占用 | 取消请求发出后在途步骤退出前仍保留章节资源占用并阻止同资源新任务，步骤退出后才释放并可重新启动；并发运行多个工作流时只取消目标运行，另一章节运行正常完成 |

已有的项目会话与权限授权、数据库生命周期、Pi 会话持久化/迁移、生成运行时取消、幂等回执迁移等覆盖由本模块子目录中迁入的旧测试负责；如需扩展，应在对应风险点补新场景而不是照搬旧断言。

## 如何运行

在仓库根目录（或 worktree）执行：

```powershell
node scripts/prepare-native-for-node.mjs
pnpm exec vitest run tests/functional/services
```

- `prepare-native-for-node.mjs` 在需要时准备 Node 可用的 `better-sqlite3` sidecar，不会覆盖桌面端 Electron 使用的原生模块。
- Vitest 配置中的全局 setup 会加载 `tests/setup-vela-home.ts`、`tests/setup-locale.ts`、`tests/setup-better-sqlite3.ts` 与 `tests/setup-renderer-services.ts`。本模块复用这些隔离能力：需要新建 Vela home 的用例在 `AI_NOVEL_VELA_HOME` 下创建临时目录并恢复原值；需要 SQLite 的用例用 `mkdtemp` 创建临时项目根，在 `afterEach` 中关闭数据库并删除临时目录。
- 本模块只运行自己的目录；全量 Node/浏览器套件与总 runner 由共享配置统一维护，不要用本模块目录替代全量回归结论。
- 在通过 junction 共享 `node_modules` 的 git worktree 中，如果 `pnpm exec` 因 `ERR_PNPM_UNSAFE_MODULES_DIR` 触发依赖校验失败，可改用等价命令：

```powershell
pnpm --config.verify-deps-before-run=false exec vitest run tests/functional/services
```

或直接调用已安装的 Vitest：

```powershell
node node_modules/vitest/vitest.mjs run tests/functional/services
```

## 如何新增或修改测试

1. 先阅读 `AGENTS.md`、本目录 README、相关生产模块以及本模块子目录中相邻的旧测试，确认该行为尚未被覆盖且属于后台可观察行为。
2. 文件使用 `.test.ts`，放在 `tests/functional/services/`，由 Node Vitest 运行；从本目录到仓库根是 `../../../`。
3. 涉及数据库/项目文件时使用 `fs.mkdtempSync` 创建临时目录；项目数据库通过 `initProjectDatabase` / `closeProjectDatabase` 成对管理，或使用现有测试 helper；所有临时资源在 `afterEach` 中清理，Windows 下可带 `maxRetries` / `retryDelay`。禁止读写真实 `~/.vela` 或真实用户项目。
4. 断言应为可观察结果：持久化到 SQLite 的行与字段、返回值和错误、文件是否存在及其内容、幂等/回滚/取消后的状态。不要断言源码字符串、实现细节、私有方法调用次数或导出常量文本。
5. **数据安全、权限边界、不可逆操作必须硬断言**：例如不覆盖已有文件、不跨作用域删除、事务失败后原始数据和文件必须完整保留、未授权/非法名称必须被拒绝且目标目录无变化。不能只断言「抛出了错误」而漏掉副作用检查。
6. 禁止使用 `it.skip`、`test.skip`、`.todo`、`known-failure` 基线或将失败归因于环境的兜底逻辑。真实缺陷应作为回归失败暴露并修复产品，或单独记录；不要为通过测试修改生产源码或放宽断言。
7. 新增/修改本目录用例不顺手修改共享的 `package.json`、`AGENTS.md`、`tests/release/test-placement-contract.test.ts`、总 runner 或 `tests/functional/README.md`；共享测试基础设施的调整走单独的测试治理变更。

## 当前未覆盖项与限制

- 本模块不覆盖 UI 显示与交互，也不覆盖完整跨层 UI→IPC→controller→UI 流程。
- 不覆盖真实 Electron 主进程、安装包/更新、真实 Provider 流式网络调用、跨进程并发写入、真实磁盘掉电/权限拒绝等环境级故障；事务失败通过 SQLite trigger 注入进行确定性验证。
- 本模块迁入的旧测试已覆盖权限/项目会话隔离、Pi Durable 迁移、生成运行时 harness 取消等；若后续需求变化影响这些边界，应在对应风险位置补充新的行为区分，而不是修改本模块去镜像实现。
- 不设覆盖率硬门槛；用例增减由产品风险、真实缺陷和验收需求驱动。
