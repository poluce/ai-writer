# 架构 ADR 0015：大型组件、主进程热点与 store 间耦合的 P5 拆分

- 状态：已实施
- 领域：渲染层组件结构 / 主进程仓储与 Pi 工具 / store 耦合预算
- 相关：ADR 0012、ADR 0014

## 背景

P0–P4 完成应用层、IPC 客户端、数据库边界和 UI 公共入口的收口后，剩余维护成本集中在：

- 编辑器与设置页的单文件同时承担表单状态、加载/保存/取消、IPC、错误反馈与全部 JSX（`NovelConfigEditor`、`ChapterCardEditor`、`DraftEditor`、`EditorArea`、`NarrativeThreadEditor`、`GenerationModelForm` 每文件约 800–1200 行）；
- 主进程高修改热点仍是单文件（`character-roster-repository.ts` 约 990 行、`agent-conversation-store.ts` 约 990 行、`manage-characters.tool.ts` 约 680 行），测试难以直接覆盖其中的纯逻辑；
- `src/stores/**` 内部仍有 23 条直接运行时值依赖（账本纯函数、locale 文案读取、编辑器/项目 store 互相读写），缺少防新增的预算契约。

## 决策

1. **组件按职责拆成薄 coordinator + 子文件夹**：每个大组件保留原路径、默认导出和 props，只负责组合、路由与清晰的公共门面；纯转换/校验/选择器、`use-*` hooks 与展示子组件放到同名子目录（`novel-config/`、`chapter-card/`、`draft-editor/`、`narrative-thread-editor/`、`panels/editor-area/`、`settings/generation-model-form/`）。不改变用户可见行为、DOM/样式、i18n 和持久化语义。
2. **功能测试归入四模块**：拆分出的纯模型/hook 配套测试放在 `tests/functional/interaction/components/...` 或对应功能模块子目录（显示归 `display`、后台归 `services`）。测试应断言可观察行为；旧源码文本契约不再新增，并随重构迁移为行为测试或删除过时检查。
3. **主进程热点保留公共门面**：`character-roster-repository.ts` 保留 `read`/`commit` 事务、revision、幂等与权威投影边界，纯归一化/投影/合并/提交计划/SQL 原语拆到 `character-roster/*`；`agent-conversation-store.ts` 保留公共 API 与生命周期/并发编排，折叠、索引 schema、配置、legacy 扫描迁移、记录水合、存储拆到 `agent-conversation/*`；`manage-characters.tool.ts` 保留 schema/注册/分发，输入、计划、格式化与各 action handler 拆到 `manage-characters/*`。不改变存储格式、SQLite 事务、JSONL/索引格式、migration 幂等、权限/确认或错误文案。
4. **纯账本/快照逻辑下沉 shared，store 只留协调**：`chapter-card-draft-ledger`、`character-rename-ledger`、`project-editor-draft-ledger`、`editor-unsaved`、`editor-tab-snapshot` 的纯函数移到 `src/shared/**`；迁移完成后删除旧 store 路径下的纯 re-export shim，生产代码与测试均直接从 `src/shared/**` 导入。`editor-store` 集中 `composeEditorDraftTabWriter`/`readEditorDraftLedger` 门面，character/project/editor-discard 不再直接依赖多个 ledger store。
5. **语言读取用只读投影**：`src/shared/active-locale.ts` 保存当前 locale 的只读快照，由唯一状态源 `locale-store` 在创建和每次 locale 变化时投影；只需要非响应式文案的 agent/project/workflow store 读取 `readActiveLocale()`，不把 locale-store 重新变成跨 store 依赖；UI 仍用 `useI18n`/`useLocaleStore`。
6. **R11 预算 ratchet**：`tests/architecture/system/coupling.test.ts` 新增 R11，`tests/architecture/helpers/coupling-baseline.ts` 的 `LEGACY_STORE_STORE_EDGES` 登记剩余 9 条有原因的跨 store 值边，并做 unexpected + stale 双向检查；只减不增。P5 将 23 条降至 9 条，未消除的边（助手模型路由、editor 账本门面、editor-discard 编排、项目打开后的 layout 副作用等）明确记录，不伪装成已解耦。
7. **i18n 覆盖跟随文件拆分**：`scripts/check-i18n-coverage.mjs` 的 `rendererRoots` 纳入所有新组件子目录与 `project-lifecycle-hooks.ts`，防止文案扫描因拆文件而漏扫。

## 后果与权衡

- 收益：每个主文件缩减为几十到几百行，纯逻辑可直接 Node 单测；现有浏览器行为回归继续守护交互；store→store 值边减少 14 条并有 R11 防回退；主进程热点职责清晰，仍保持既有公共导入路径。
- 权衡：文件数明显增加，定位行为需要在 coordinator、hooks、模型与展示组件间跳转；部分 hook 仍主要通过现有浏览器套件而非独立 hook 单测覆盖；R11 仍有 9 条合理但未消除的耦合，需后续通过应用层端口/用例编排继续收敛。
- 守护：`typecheck`、layering/coupling（含 R11）/source/test-placement 契约、定向 Node/browser 测试与 i18n coverage。
