# AGENTS.md — ai-writer (Vela) 架构与工程规范指南

> 本文是 AI Agent 与维护者进入仓库的上下文入口。修改代码前先读本文件与对应 ADR；
> 若文档与可执行契约冲突，以 `tests/architecture/system/`、`tests/architecture/modules/`、
> `tests/release/test-placement-contract.test.ts` 和源码为准，并在同一次改动中修正文档，避免规则继续腐化。

---

## 一、核心工程红线

### 1. 界面与文案

* **默认禁止 Emoji**：UI、标题、Label、下拉选项、系统提示、按钮文案中不添加 Emoji；需要视觉提示时使用项目已有的 `lucide-react` 图标。
* **文案精炼**：选项直接使用最短明确的名词（如 `全局默认`、`关闭`、`低`、`中`、`高`、`最高`）；不要堆砌解释性括号后缀、营销话术或冗长说明。

### 2. 根因修复，不写“猜谜”代码

* 遇到历史数据、概念混淆或逻辑冲突，优先从数据结构、IPC 契约、领域类型和状态源头重构；
* 不要用通道名前缀、字符串包含、正则匹配或特殊字符猜测业务语义（例如不要根据 channel 名前缀猜写权限、不要根据 Markdown 标题猜角色名册结构）；
* 如果输入格式本身就是确定的正则文法（如固定编号、纯数字校验），正则可以作为解析/校验工具使用，但必须有明确契约与测试，不能用来弥补缺失的领域建模。

### 3. 持久化跟随交互语义

* **自动保存型设置**（语言/外观/编辑器选项/助手设置等已经在 UI 明示“自动保存”的项）必须在变更后立即持久化，不要求用户再点一次保存；
* **结构化表单/凭据类配置**（代理、MCP、模型表单、提示词模板、项目策略等）允许保留明确的“保存/应用”动作，但必须清楚显示 dirty/saving/success/error 状态，成功提交后再把结果当作已保存；
* 不要为了追求“零保存按钮”制造静默丢失，也不要在自动保存项旁边保留多余的旧保存按钮；新增设置时按现有 UI 契约选择交互，不把某一种交互绝对化。

### 4. 测试集中与镜像约定

* 全部测试和测试辅助文件统一放在仓库根 `tests/`；`src/`、`electron/`、`scripts/`、`.release/` 下不得新增 `__tests__`、共置测试文件或测试夹具；旧根 `test/` 不再使用。
* `tests/architecture/` 专门放架构测试（系统整体与模块边界），不再散落在其他目录。其 `system/` 守护全局分层/耦合，`modules/` 守护各模块依赖方向，`helpers/` 只放依赖图等架构测试支持代码。
* `tests/release/` 集中放发布测试与工程/CI 合同：发布策略/证据/资格/打包/更新 workflow、构建与原生 ABI 工具、仓库/README 卫生、更新交互安全，以及测试基础设施合同（locale setup、测试放置契约、source 换行 helper 测试）。`tests/scripts/` 不再保留测试；对应浏览器夹具与 node:test 同在本目录（`browser-fixtures/`、`*.node-test.mjs`）。
* `tests/` 根只保留共享基础设施：`setup-*.ts`（含 `setup-renderer-services.ts`）、`setup-locale.ts`、`source-contract.ts`、`helpers/` 等被其他测试引用的支持代码，不放测试文件。
* **只保留以下测试目录**：产品功能测试只放 `tests/functional/<interaction|display|services|flows>/`；工程/CI、发布、仓库卫生和测试基础设施合同放 `tests/release/`；架构边界测试放 `tests/architecture/`。原 `tests/src/**`、`tests/electron/**`、`tests/scripts/**` 的功能/工程测试已全部迁入新目录并删除旧树，禁止重建旧目录或新增并行测试位置。
* 功能模块内的历史迁移测试保留 `src/`、`electron/` 等原相对子目录（如 `tests/functional/services/services/**`、`tests/functional/services/electron/**`、`tests/functional/interaction/components/**`、`tests/functional/display/components/**`），新增行为用例放模块根。`tests/release/test-placement-contract.test.ts` 强制所有测试只属于三类目录并守护命名边界。
* 命名与运行器边界：`*.test.ts` / `*.test.tsx` 由 Node 套件运行，`*.browser.tsx` 由真实浏览器套件运行，`*.node-test.mjs` 由显式 Node 测试入口运行。Node 与浏览器测试共用 `tests/setup-locale.ts`（locale 通过异步 `beforeEach` 重置，避免 setup 抢先加载被测试 mock 的模块）。

### 5. 测试分类与变更原则（架构测试优先）

* **测试分三类用途，不能混用**：
  1. **架构测试**（`tests/architecture/**`）：只检查模块边界、依赖方向、进程隔离、数据所有权、运行时无环与耦合 ratchet。用 AST/依赖图检查，不检查业务行为、界面文案、函数命名、调用字符串或 JSX 写法。**架构测试通过代表当前架构不变量成立**。
  2. **功能测试**（全部位于 `tests/functional/<interaction|display|services|flows>/`；原 `tests/src/**`、`tests/electron/**` 的测试已迁入并删除旧目录）：按目的分为 **界面交互功能**（点击/输入/键盘/拖拽/确认/取消/保存/加载/禁用/错误等交互与状态变化）、**界面显示功能**（布局、响应式、溢出/截断、主题/对比度、图标、双语字体排版、空/加载/错误态显示等可观察渲染结果）、**后台服务功能**（领域/应用服务、工作流、生成运行时、Pi 业务、SQLite 仓库/迁移、取消/错误/并发/恢复）、**跨层流程功能**（关键 UI/store/client→IPC→controller/handler→service/repository→结果/状态的全链路）。这些测试应断言可观察的外部结果，避免依赖内部实现；历史迁入测试中的源码字符串断言应随修改逐步迁移，不得新增。各模块的 `README.md` 说明边界、运行方式和已知限制；不设覆盖率硬门槛。
  3. **发布与工程/CI 测试**（`tests/release/**`）：独立于产品功能与架构测试的发布工程验证，覆盖发布 profile/版本/清理路径、云构建与晋级 workflow 合同、发布证据与资格收据（含旧资格收据最终打包）、Windows 打包/安装 smoke/更新产物校验与发布闸门脚本；并承接原先散落的工程/CI 测试：i18n 覆盖检查、README/仓库卫生、原生 ABI 准备、渲染层 E2E runner 合同、更新交互安全，以及 locale setup/测试放置/source helper 等测试基础设施契约。真实的 Windows 安装包构建、签名观测和更新端到端验收由 GitHub Actions qualification workflow 执行；本套件以 fixture/假命令/受控浏览器验证这些流程的确定性合同，不替代真实云端验收。发布或工程契约有意改变时，同一变更同步更新对应测试、release profile/ADR 或工程规范，并说明差异；不得为过测试削弱签名披露、证据绑定、固定 SHA、artifact 保留或更新完整性检查。
* **开发方向**：功能开发默认在现有架构边界内增加/修改功能，只新增或更新对应功能测试，**不修改架构测试**。架构测试失败先判断是否越过了既定边界：越界应调整功能实现；确属产品需要改变架构时，先更新 ADR 与本文件，再显式修改架构规则/登记项，禁止为了单个功能偷偷放宽规则或向 ratchet 基线添加条目。
* **功能测试跟随产品需求，不反过来决定产品**：需求未变且测试抓到真回归 → 修产品；需求已变 → 同一改动内更新验收条件与测试，并写清原因；流程/功能已删除 → 删除对应测试，只把仍有效的承诺迁到新链路。禁止用 `it.skip`、已知失败基线、永久 no-op 兼容 shim 或固定旧数值预算维持过时测试。不要新增依赖源码字符串的测试；存量源码字符串契约应随重构逐步迁为行为测试或架构依赖规则。
* **不设覆盖率硬门槛**：覆盖率只作参考。测试重点由风险决定：数据丢失、权限绕过、不可恢复写入、项目/会话串数据、错误恢复和关键用户流程；不得以覆盖率为由限制产品重构或新增功能。

### 6. 测试文案可理解性：禁止行业黑话

* **测试首先是写给未来维护者的行为说明，不是内部缩写汇集。** 测试标题、`describe` 名称、注释、跳过原因、断言失败消息和测试 README 必须用自然语言说清：在什么输入/场景下，执行什么动作，期望什么可观察结果。
* **禁止让读者必须先掌握某段历史、平台冷知识、工具内部术语或项目代号，才能看懂测试在测什么。** 例如只写 `8.3` 必须先知道 DOS 文件名历史才能理解，应写成“Windows 短文件名别名（长用户名被缩写为 USER~1）”，并说明它属于应用更新前置检查；`R6`/`R11`/`P4`/`P5` 等项目内部编号，`ratchet`、`hook`、`seam`、`shim`、`stub`、`mock`、`fixture`、`IPC`、`NSIS`、`E2E` 等术语不能单独代替测试目的。为定位实现而保留术语时，必须在同处用白话说明它在这里指什么、对用户或系统行为意味着什么；白话目的放测试名开头，术语放注释或括号中。
* **缩写先展开再使用。** 测试标题和说明中不要只写缩写：常见行业缩写至少给出全称或白话解释（如 `UI` 写成“界面”、`FTS` 写成“全文检索”、`SSE` 写成“服务器推送事件（SSE）”、`MCP` 写成“外部工具协议（MCP）”）；表格、公式或内部字段名确有保留价值时，用一句话说明它在被测行为里代表什么。
* **反例**：`accepts the real 8.3-path NSIS uninstaller helper process-check chain...`（要求读者先知道 8.3、NSIS helper、process-check chain 三段背景）。
  **正例**：`应用更新前置检查：安装目录经 Windows 短路径写法（长用户名缩写为 USER~1）传入时，仍能读取目录并生成安装指纹`；再在注释中解释等价路径、失败影响和被测功能。
* **审计优先顺序**：先处理被跳过/条件运行、发布与安全、跨层流程、架构规则编号等最容易被误解的测试，再处理存量。只改标题/说明/注释时不得改变断言语义；若测试本身依赖过时历史设计或只为兼容层存在，按“功能测试跟随需求”原则删除，而不是换个更隐晦的名字继续保留。
* **新测试提交前自检**：让一个没参与该模块开发、不知道项目历史的人只读测试名、README 与失败消息，能否说出它在保护什么用户/系统行为。不能则不合格。

---

## 二、系统全景与数据所有权

### 技术栈

* **宿主**：Electron 41 + Windows x64 桌面应用，包管理器 `pnpm@11.21.0`，Node `>=22.19.0`（当前开发环境 24.x）；仓库按 Windows 单一工具链维护。
* **渲染层**：React 19 + TypeScript + Tailwind CSS v4 + Zustand 5；编辑器为 CodeMirror 6（章节正文排版、草稿单元、diff 等）。
* **主进程**：Electron 主进程 + better-sqlite3 + `@earendil-works/pi-*` 1.10（`pi-durable` / `pi-ai` / `pi-agent-core`）+ LanceDB（知识库向量）。
* **测试**：Vitest（Node 套件）+ Vitest Browser Mode + Playwright Chromium（真实浏览器 DOM 套件）+ `scripts/run-node-test-suite.mjs` 的显式 Node 套件。

### 每类事实只有一个权威源

不要把“SQLite”理解成整个应用所有数据的唯一存储；按事实归属区分：

| 事实 | 权威存储 / 入口 | 说明 |
| :--- | :--- | :--- |
| 全局配置、外观、模型设置、最近项目 | `~/.vela/config.json`、`~/.vela/models.json`、`~/.vela/recent-projects.json` | 由 `electron/utils/config-utils.ts` 等定义；MCP 配置另存 `~/.vela/mcp_config.json`。标题栏项目标签读取这份最近项目名单，用来切换、新建或打开作品 |
| 项目创作事实 | `<项目根>/.vela/vela.db`（SQLite） | 项目核心、细纲、草稿/修订、审稿、定稿、后处理、连续性、叙事线、恢复/知识库元数据等；schema 与事务由 `electron/repositories/**` 拥有 |
| 项目更新账本 | `<项目根>/.vela/vela.db` | 资源修订、项目信息快照、本项目监听设置与各会话已读/已提醒游标。会话正文仍以 durable 日志为权威；删除会话或 `/clear` 时删除该 `conversationId` 的游标 |
| 助手会话 | `<项目根>/.vela/agent-durable/<conversationId>/main.jsonl` + `.vela/agent-durable/index.json` | 唯一权威会话日志与索引；残留的 `<项目根>/.vela/agent-sessions/**` 文件会被忽略，不再导入 |
| 已定稿实体稿 | 从 SQLite 定稿事实发布/重建的物理 Markdown 投影 | 定稿事实以 SQLite 为准；物理文件失败可重试恢复，不能用旧文件内容回写覆盖数据库事实 |
| 项目信息只读投影 | 项目根 `项目信息.md`（中文写作）或 `Project Information.md`（英文写作） | 从 SQLite 项目信息生成，只供打开查看；磁盘写入失败可重试，不能用文件内容回写数据库 |
| 规则文档 | 项目根 `规则文档.md`（中文写作）或 `Rules Document.md`（英文写作） | 用户可改写的本项目规则；默认空文件。非空正文只在会话重新加载，或出现新的压缩记录后的下一次模型请求时进入系统提示；之后的更新靠监听通知和 `read_file`；默认列入更新监听。旧项目里的 `Agents.md` 会在打开时迁到当前文件名 |
| 压缩设定 | 项目根 `压缩设定.md`（中文写作）或 `Compaction Settings.md`（英文写作） | 用户可改写的压缩补充提示；默认空文件。非空时在自动压缩的系统提示后追加；空文件走 Pi 默认压缩。旧项目里的 `compact.md` 会在打开时迁到当前文件名 |
| 工作区普通文件 | 用户工作区文件（受文件 capability/路径围栏约束） | 通用 read/write/edit/bash 不等于可以绕过领域工具直接改数据库事实 |

### 分层架构

```mermaid
flowchart LR
  subgraph Renderer["渲染层 src/"]
    View["components/**<br/>React 视图与容器"]
    App["application/**<br/>跨 store 用例、组合根端口实现"]
    Stores["stores/**<br/>Zustand 状态容器"]
    Clients["services/clients/**<br/>领域 IPC 客户端"]
    Domain["services/**<br/>领域服务、生成运行时、纯适配"]
    Shared["shared/** + hooks/utils/lib/tokens/i18n<br/>契约与根级辅助"]
    Transport["services/ipc-client.ts<br/>唯一通用传输层"]
  end

  Preload["preload / window.velaAPI"]
  Main["electron/**<br/>ipc-handlers、controllers、services、pi"]
  Repos["repositories/**<br/>SQL 与事务"]
  Lifecycle["database-lifecycle.ts"]
  Database["database.ts<br/>低层连接生命周期"]

  View --> App
  View --> Stores
  View --> Clients
  View --> Shared
  App --> Stores
  App --> Domain
  App --> Clients
  App --> Shared
  Stores --> Domain
  Stores --> Clients
  Clients --> Transport
  Domain --> Shared
  Transport --> Preload
  Preload --> Main
  Main --> Repos
  Main --> Lifecycle
  Repos --> Database
  Lifecycle --> Database
```

图中的跨越 preload 的箭头是 IPC 边界，不是 TypeScript 静态 import；主进程不能静态依赖渲染层模块。

---

## 三、分层硬性规则（由契约测试守护）

以下规则是当前可执行事实，不只是口号。违反时先修代码；不要为了通过测试放宽契约。

1. **单向依赖与 store-free 服务（R1/R6/R7）**
   * `src/application/**` 负责跨 store 用例编排：可依赖 stores、services（含 clients）、shared、helpers、prompts，不得依赖 components；组件可以依赖 application。
   * `src/services/**` 保持 store-free：不得依赖 stores、application、components。
   * `src/stores/**` 不得依赖 application、components；store 需要触发生命周期/应用编排时通过组合根注入端口（见下）。
   * `src/shared/**` 是叶子：不得依赖 stores/services/application/components（包括 `import type`）。
   * `src/hooks|utils|lib|tokens|i18n/**` 根级辅助层不得依赖 components/stores/services/application。

2. **渲染层 IPC 唯一出口（R8a/R8b）**
   * `src/services/ipc-client.ts` 只允许 `src/services/clients/**` 使用；components、stores、application 的业务文件不得直接导入它，也不得写原始 `ipc.invoke*` / `ipc.on` / `ipc.once` / `ipc.send` channel，或直接访问 `window.velaAPI`。
   * 领域客户端位于 `src/services/clients/**`（config、window、project、draft、blueprint、character、review、narrative、knowledge、llm、agent、mcp、skills、update、stats、post-process、finalization-data 等）。基础函数走当前/默认会话，`*WithSession` 函数显式接收冻结的 `ProjectSessionContext`；工作流与异步用例必须传调用方冻结的 session，不能重新读取当前项目。
   * `src/shared/ipc/*.ts` 按领域定义 channel/类型；`src/shared/ipc-channels.ts` 只做聚合导出与 `AllInvokeChannels`/`AllEventChannels` 组合，保持既有 import 路径可用。不得把 channel 字符串重新散落到组件或 store。
   * `src/services/finalization-client.ts` 已迁入 `src/services/clients/finalization-client.ts`；它因直接调用 preload 的定稿通道而保留 `window.velaAPI` 访问，但只能存在于 clients 边界。

3. **运行时值依赖图必须无环（R5）**
   * `src` 与 `electron` 的全部运行时（值）依赖，包括静态 import 与动态 `import()`，构成严格 DAG；`shared` 与 `electron` 子图也必须无环。
   * 类型-only 边不等于运行时依赖；类型循环由 TypeScript 编译约束，不能借类型边引入运行时循环。新增 seam/端口必须在组件装配处解除方向冲突，而不是加 `@ts-ignore` 或让反向运行时 import 混过去。

4. **主进程运行时闭包不能进入渲染层（R3）**
   * `electron/**` 的值依赖闭包不得到达 `src/services/ipc-client.ts`、`src/stores/**`、`src/application/**`、`src/components/**`。
   * 主进程需要共享逻辑时只引入环境无关的 `src/shared/**`、`src/prompts/**` 或明确列在契约测试允许范围内的纯辅助模块（如 `src/services/prompt-templates-core.ts`、`src/services/agent/assistant-identity.ts`）；不要从主进程 import 渲染层运行时。

5. **渲染层组合根与端口（ADR 0012）**
   * `src/main.tsx` 在 `ReactDOM.createRoot(...)` 挂载 React 之前完成组合根装配：`installRendererServices(createRendererServices())` 一次性安装全部应用服务，并通过 `setDialogPort` 注入真实弹窗实现。
   * `src/application/create-renderer-services.ts` 只构建并返回显式 `RendererServices` 对象，不写模块级状态。对象包含：project lifecycle hooks（`projectLifecycleHooks`）、project workflow gate、workflow UI listener、agent editor snapshot provider、agent renderer action handler、generation runtime renderer environment、assistant task routing、editor draft ledger、draft editor tab sync。
   * `src/services/ports/renderer-services.ts` 是唯一的端口容器：负责校验全部必需端口、安装、读取和清理。`installRendererServices` 遇到缺失端口、重复安装（未清理的泄漏）立即抛错；`getRendererServices()` 在未安装时也直接抛错。`initProjectService()`/`disposeProjectService()` 只管理事件监听及其清理，不负责端口生命周期。
   * 各单端口模块（`agent-editor-snapshot-port.ts`、`agent-renderer-action-port.ts`、`generation-runtime-environment-port.ts`、`project-workflow-gate-port.ts`、`assistant-task-routing-port.ts`、`editor-draft-ledger-port.ts`、`draft-editor-tab-sync-port.ts`、`src/services/workflows/workflow-ui-port.ts`）以及 `project-store` 只是容器适配器；缺失端口时统一 fail-fast，不再有 `return true`/`return undefined`/静默 no-op。store/service 不得静态 import application 实现。
   * 测试 bootstrap 由 `tests/setup-renderer-services.ts` 在每个测试前延迟安装真实 `createRendererServices()`，测试结束后清理；绝大多数测试不再手工注册端口。需要局部 fake 的测试用 `tests/helpers/renderer-services.ts` 的 `replaceTestRendererServices(overrides)`，通过同一容器校验并自动清理。
   * 应用层实现示例：`src/application/project/{project-workflow-gate,project-coordinator}.ts`、`src/application/agent/{editor-snapshot,renderer-actions}.ts`、`src/application/generation/renderer-environment.ts`、`src/application/workflows/workflow-ui-bridge.ts`。

6. **当前项目读取的真实边界**
   * 渲染层非响应式的“当前项目”快照读取统一走 `src/services/active-project.ts`（`readActiveProject` / `readActiveProjectSession` / `isActiveProjectSession` / `matchActiveProjectSession`）；投影源是 `project-store` 提交时更新到 `src/shared/project-session-context.ts` 的只读镜像。不要绕过它去 import store。
   * 该镜像只是便利入口，不是权限凭证。跨异步执行必须一开始就捕获并冻结 `ProjectSessionContext`/租约并传参；不能用执行中“再读当前项目”替代冻结会话。
   * 主进程受信项目会话由 `electron/services/project-access.ts` 的 `ProjectAccessService` 持有；Pi 工具通过 `electron/pi/project-context.ts` 的 `capturePiProjectContext()` 获取冻结项目上下文，再经 repository 访问数据。不能把渲染层镜像当作主进程权限依据。

7. **主进程数据库访问边界（R9 / ADR 0013）**
   * `electron/database.ts` 只允许 `electron/repositories/**` 与 `electron/database-lifecycle.ts` 导入（以及它自己的测试）；controller、Pi 工具、services、`ipc-handlers.ts` 不得直接 import `database.ts`、`getProjectDb()`、`getCurrentProjectPath()`。
   * `electron/database-lifecycle.ts` 是合法生命周期适配层，暴露打开/关闭/状态/路径查询/受控事务；`electron/controllers/project-controller.ts` 的项目打开/关闭/回滚经由它完成。领域读写走 repository；缺少仓库能力时新增 repository 方法并补测试，不要在 controller/工具里就地写 SQL。
   * `electron/controllers/db-controller.ts` 只做组合注册；具体 handler 按领域位于 `electron/controllers/db/{project-core,blueprint,character,draft,continuity,narrative,review,workflow-records}.ts`，统一会话/路径/mutation guard 包装位于 `db/shared.ts`。新增 `db:*` channel 必须接入共享注册器与契约类型，保持 channel 名、参数、返回值与 guard 语义不变。
   * 大型仓储按领域职责拆分，公共文件保留门面/事务边界：`electron/repositories/character-roster-repository.ts` 只协调 `read`/`commit`、事务与幂等，纯归一化/投影/合并/状态/提交计划与 SQL 原语分别位于 `electron/repositories/character-roster/*`；修改时不要把聚合逻辑重新塞回门面，也不要绕过 `commit` 的 revision/idempotency/authoritative projection 语义。

8. **UI 公共入口与事件边界（R10 / P4）**
   * `src/components/ui/**` 是纯展示基础组件：不得直接读取 stores，也不得直接使用事件总线。数据、文案、回调由容器或调用方注入；例如 `PostProcessStatusPanel` 由 `src/components/editor/PostProcessStatusContainer.tsx` 负责项目会话、数据加载与刷新订阅。
   * 组件读取语言统一经 `src/components/i18n/use-i18n.ts`（重导出 `src/application/ui/i18n.ts` 的 `useI18n` / `getI18nState`）；组件不得直接 import `src/stores/locale-store.ts`。非组件应用代码读取语言也使用 `getI18nState()`，使 locale-store 只作为适配核心的唯一状态源。
   * 组件不得直接 import 或 emit `globalEventBus`。跨组件领域刷新统一经 `src/application/ui/events.ts` 的适配函数（如 `emitRefreshResource`/`onRefreshResource`、`emitChapterDeletionUpdated`/`onChapterDeletionUpdated`、`onArchFileUpdated`、`onFinalizeComplete`、`onWorkflowComplete`）；适配层内部继续复用同一个总线实例，订阅返回解绑函数，行为不变。stores/services/application 自身仍可按原有契约使用 `shared/event-bus.ts`，但不要把它重新暴露给 components。
   * 需要按界面语言生成非响应式日志/文案的 stores 读取 `src/shared/active-locale.ts` 的 `readActiveLocale()` 只读快照；`locale-store` 仍是唯一状态源并负责投影，stores 不应为文案重新直接 import `locale-store`。UI 刷新仍应使用 `useI18n`/`useLocaleStore`。

9. **P5 大型组件与热点拆分（ADR 0015）**
   * 大型编辑器/设置容器已拆为薄 coordinator + 同目录子文件夹（`novel-config/`、`chapter-card/`、`draft-editor/`、`narrative-thread-editor/`、`src/components/panels/editor-area/`、`src/components/settings/generation-model-form/`）：数据加载/保存/取消/生成等用例放在 `use-*` hooks，纯转换/校验/选择器放在可单测的模型文件，展示片段拆成小组件。不要重新把保存、IPC、form 状态和 JSX 大规模塞回主组件。
   * 极少数组件保留薄门面，是为了职责清晰和稳定导出位置，而不是为了迎合源码字符串测试。现有源码/UI 契约测试属于历史实现细节断言，不得再新增；拆分或重构触及相关断言时应改为行为断言或删除过时检查，不能为了保住字符串而扭曲产品实现。拆分出的可见文案目录已加入 `scripts/check-i18n-coverage.mjs` 的 `rendererRoots`；再提取新目录时要同步加入，避免扫描覆盖后退。
   * 主进程热点同样保留薄入口：`electron/pi/agent-conversation-store.ts` 的门面/生命周期与 `electron/pi/agent-conversation/*` 的折叠/索引/迁移/存储/水合模块分离；`electron/pi/tools/manage-characters.tool.ts` 只做 schema/注册/分发，动作计划、输入解析、格式化与各 action handler 位于 `electron/pi/tools/manage-characters/*`。保持既有导出路径与行为。

10. **只减不增的耦合 ratchet（R6–R11）**
   * `tests/architecture/system/coupling.test.ts` 守护 service→store、store→application/components、components/store→ipc-client、原始 IPC/velaAPI 白名单、database.ts 导入者、components/ui→stores；R6–R10 的迁移基线已全部清零。模块级依赖边界由 `tests/architecture/modules/**` 守护。
   * R11 守护 store→store 运行时值边：P5 通过纯账本/快照逻辑下沉 `src/shared/**`、`editor-store` 账本门面对齐、`active-locale` 只读投影，将 23 条降至 9 条；随后助手模型路由、放弃编辑、项目打开侧栏、领域账本读写、修稿 Tab 结算和 editor-store 对后台账本的协调都改走组合根端口或应用层用例，`LEGACY_STORE_STORE_EDGES` 已清零。该集合只减不增；若你消除了其中一条边，必须同步收缩集合（契约有 stale 检查），不得为通过测试添加条目。
   * 新增代码必须直接遵守最终规则；不得向 `coupling-baseline.ts` 的任何集合添加条目或扩大集合。确需临时基线时，先确认目标规则需要调整并有 ADR 与评审，而不是偷偷减弱测试。

### UI 反馈 Seam（dialog-port）

* Store/Service/Application 需要弹窗反馈（错误告警、破坏性确认）时，统一通过 `src/shared/dialog-port.ts` 的 `alertError` / `confirm` 转发，严禁直接（或动态）import `components/ui`。
* `src/main.tsx` 的 `setDialogPort` 是生产组合根；测试用 `setDialogPort` 注入 mock，未注入时降级为 console，任何环境不崩溃。

---

## 四、核心领域系统

### 1. 渠道与模型（Channels & Models Separation）

* **Channel（模型渠道 / 传输网关）**：传输凭证与端点（`provider`、`protocol`、`baseUrl`、`apiKey`、`channelName` 等），一个渠道可有多个模型。
* **Model（具体执行模型）**：执行配置与档案（`modelName`、`name`、`temperature`、`contextWindowTokens`、`maxOutputTokens`、`capabilities` 等）；单个模型的采样参数不得提升为渠道全局。
* 前端按渠道稳定分组展示模型：`src/shared/agent-runtime.ts` 的 `groupModelsByChannel(models)`；不要在组件里各自写聚类逻辑。

### 2. 创作环节模型与思考调度矩阵（Task Model Routing & Presets）

| 环节 (`CreationTaskKey`) | 对应场景 | 运行时语义 |
| :--- | :--- | :--- |
| `outline` | 《小说设定》里的核心大纲、世界观、人物设定、金手指等字段生成 | `reasoningStage: 'planning'` |
| `planning` | 故事架构规划、分卷大纲、主支线推演、章节细纲拆解 | `reasoningStage: 'planning'` |
| `drafting` | 章节正文起草、段落扩写、剧情续写、对话生成 | `reasoningStage: 'drafting'` |
| `review` | 审稿错漏排查、前后文冲突检测、伏笔核验、正文润色 | `reasoningStage: 'review'` |
| `assistant` | 右侧边栏 AI 创作助手日常问答与灵感协作 | `reasoningStage: 'general'` |

* 全局基准为 `defaultModelId` 与 `defaultThinkingLevel`；环节级配置选择“全局默认”时自动跟随，否则用专属覆盖。
* 解析入口在 `useLLMStore.getState()`：`resolveTaskModelId(taskKey)` 与 `resolveTaskThinkingLevel(taskKey)`；实际生成必须通过 `GenerationRuntime`（或 assistant 的 pi 运行时）解析，不要在组件内自行 fallback。

### 3. 统一思考与推理策略（Reasoning Policy Engine）

* `src/shared/provider-presets.ts` 拥有内置 Provider、模型能力和 `reasoningAdapter` / `providerValues` 映射；`src/shared/reasoning-policy.ts` 将抽象意图（`off | low | medium | high | max`）解析为有效推理等级、状态（`mapped | capped | forced | unsupported` 等）和 Provider 指令；主进程 `electron/llm/generation-parameter-policy.ts` 把指令落到请求参数。
* 支持 `openai-reasoning-effort`、`gemini-thinking-budget`、`deepseek-v4-thinking` 等适配器；具体数值与能力以 provider preset 数据为准，不要在 UI/服务中复制一份映射。
* 模型不支持推理时，策略返回 `unsupported` 并安全降级，不发送非法参数；若用户请求被 Provider 实际上限裁剪，保留可解释回执。
* 工作流与单次生成按模型档案/Provider 指令应用温度与思考策略；assistant 会话改由 pi-durable/pi-ai 原生模型与思考等级驱动，不再向 assistant 请求注入应用自定的温度或思考预算补丁。

### 4. 生成运行时与取消（Generation Runtime & AbortSignal）

* 位于 `src/services/generation/generation-runtime.ts`；请求统一封装为 `GenerationCompletionRequest`（`modelId`、`messages`、`plan`、`signal`、可选 `submitTool` 等），并绑定标准 `AbortSignal`。
* 运行时通过 `GenerationRuntimeEnvironment` 读取默认模型、创意策略、模型档案和实际流式完成函数；默认渲染环境由 `src/application/generation/renderer-environment.ts` 实现，经组合根容器安装。services 不直接读 llm/project store（P1 已清零）；测试 bootstrap 安装真实环境，需要替身时显式传 environment 或通过 `replaceTestRendererServices` 覆盖并清理。
* 取消/卸载必须触发 abort，运行时负责取消主进程流并清理监听；新增长时生成路径不得自建不受控的请求循环。

### 5. Pi Durable 内核与会话事实源

* **复用 Pi 原生内核**：多轮循环、工具调用、重试、压缩与恢复由 `@earendil-works/pi-durable` 的 `Harness` 承担，模型传输走 `@earendil-works/pi-ai`，领域工具通过 `electron/pi/tool-types.ts` / `submit-tools.ts` 适配。`@earendil-works/pi-agent-core` 1.10 在这里主要提供 `AgentTool`/消息类型等，不要再引入旧的实验性 `AgentHarness`/`SessionRepo`/`ExecutionEnv`/Skills API。
* 应用自有组合位于 `electron/pi/`：`agent-session.ts` 把 domain tools、execution tools、确认钩子、系统提示、用量记账接到 durable harness；`execution-env.ts`、`confined-execution-env.ts`、`local-execution-env.ts`、`execution-tools.ts` 提供 read/write/edit/bash 的受控执行环境；`agent-system-prompt.ts` 与 `electron/services/writing-skill-catalog.ts` 负责系统提示/技能目录。
* **会话数据唯一权威**：每个会话的 durable JSONL 位于 `<项目>/.vela/agent-durable/<id>/`（`main.jsonl` + 文档日志），由 `AgentConversationStore` + `DurableConversationSession`（`electron/pi/agent-conversation-store.ts`、`durable-conversation-store.ts`）管理；`.vela/agent-durable/index.json` 存标题与配置快照。前端不得恢复 `agent-conversations.json` 双轨或防抖写盘。
* **项目设定读取入口**：五个助手用 `read_project_information` 读取设定正文（名称、类型、作品设定、写作要求、文风，以及故事架构的前提、世界观与大纲）。`read_project_state` 仍是进度总览；`novel_config` 继续负责读写设定。
* `electron/pi/agent-conversation-store.ts` 是 `AgentConversationStore` 的公共门面与生命周期编排（打开/关闭/删除/列表/重命名/并发器）；条目折叠、索引 schema 与持久化、配置解析、会话记录/水合、存储创建/清理等实现位于 `electron/pi/agent-conversation/*`，不要恢复为单文件 God file。
* 残留的 `<项目>/.vela/agent-sessions/**/*.jsonl` 不再导入。列出、打开、重命名只读取 durable 存储；索引里若仍留有过时的 `legacySources` 字段，读取时忽略。durable 条目经 `durable-entry-mapping.ts` 还原成折叠用消息形状。
* `electron/pi/tools/manage-characters.tool.ts` 只保留工具 schema/注册、只读 guard 与分发入口；动作输入/计划/格式化以及各 action handler 位于 `electron/pi/tools/manage-characters/*`。修改角色工具时优先改对应子模块，不要重新堆回入口文件。
* **双模态执行**：边栏有 `plan` 与 `writing` 模式。`writing` 会自动放行常规领域创作工具落盘，但不是无限制静默：`bash`、MCP 写入、`manage_skills` 安装、`delete_review_report` 等高风险/敏感操作仍走确认；`plan` 模式对配置为需确认的写入操作展示审核卡/Diff，用户确认后才提交。不要把写作模式描述成“零确认”，也不要绕过确认钩子。
* **受控 Seam / Zero Raw Write**：大模型不得通过裸 SQL 直接写 SQLite 事实，也不得用通用文件工具绕过领域 proposal/commit 流程改定稿、细纲、角色名册等权威事实。需要改变领域事实时走对应 Domain Tool 与确认/提交 seam；通用 read/write/edit/bash 只处理工作区文件与辅助材料。
* **工具报错必须带具体原因，并且能被别的工具继续处理**：每个领域工具、执行工具和 MCP 包装的失败回执都必须写明真实失败条件，例如缺了哪个参数、哪条记录不存在、当前可用的是哪些值、底层返回了什么、哪项校验没通过。禁止只返回“失败”“不可用”“请联系支持”这类空原因。错误文案只陈述事实，不要追加“下一步”或脚本化操作指令。任何一个工具报错后，助手都必须还能调用别的工具继续调查或修复该失败条件；新增或修改工具时，要同时确认对应的读取、列表或修复动作能处理这类失败，不能留下只能报错、没有后续工具可走的死胡同。

### 6. SQLite 与跨环境双 ABI

* `better-sqlite3` 是项目创作事实的 SQLite 底座（`<项目>/.vela/vela.db`），事务回滚与同步低延迟由 repository 持有；参见上文数据库边界。
* **Electron 运行时**使用包内 `node_modules/better-sqlite3/build/Release/` 的 Electron ABI；`pnpm run rebuild:electron`（或 `predev`）通过 `scripts/prepare-native-for-electron.mjs` 准备。
* **Node 测试**不覆盖 Electron 的 Release：`pretest` 运行 `scripts/prepare-native-for-node.mjs`，把 sidecar 放到 `node_modules/.native-abi/better-sqlite3/<node-abi-key>/better_sqlite3.node`（必要时优先复用/下载）；Vitest 通过 alias 指向 `scripts/better-sqlite3-node.cjs` 与 `tests/setup-better-sqlite3.ts` 加载该 sidecar。
* 因此桌面端开着时也可以并行跑 Node 测试，不共享同一 `.node` 文件；不要为了修测试去覆盖应用用的 `build/Release`。

---

## 五、开发与验证命令

### 环境

* Windows x64；Node `>=22.19.0`（当前开发环境 24.x），`pnpm@11.21.0`；首次配置：
  ```powershell
  corepack enable
  pnpm install
  ```

### 常用命令

```powershell
pnpm run typecheck                         # tsc --noEmit，必须 exit 0
pnpm test -- tests/architecture             # 架构基线（全局 + 分模块），功能改动前先确认仍全绿
pnpm run test:release                       # 发布/工程/CI 测试：全部 release Vitest + 全部 release node:test
pnpm run test:functional                    # 功能测试：依次运行四个独立功能模块（Node + 真实浏览器）
pnpm run test:functional:interaction        # 仅界面交互功能
pnpm run test:functional:display            # 仅界面显示功能
pnpm run test:functional:services           # 仅后台服务功能
pnpm run test:functional:flows              # 仅跨层流程功能
pnpm test -- tests/<path>/<file>.test.ts   # Node/Vitest 定向套件
pnpm test                                  # 全量 Node 套件
pnpm test:browser -- tests/functional/<module>/<...>.browser.tsx
pnpm test:browser                          # 全量浏览器套件（Chromium）
pnpm test:node                             # 显式 Node 测试入口（scripts/run-node-test-suite.mjs）
pnpm run build                             # 生成提示词模块后 tsc + vite build
pnpm run lint                              # ESLint；改动文件保持 0 warnings，全量结果可能含既有历史告警
pnpm run check:i18n                        # i18n 覆盖检查
pnpm run check:prompts                     # 生成提示词模块一致性
pnpm dev                                   # 开发服务器；vite-plugin-electron 根据主进程文件变化重载
```

* 直接运行单个 node:test 文件：
  ```powershell
  node --test tests/release/release-artifact-retention.node-test.mjs
  ```
* `pnpm dev` 的端口/资源约束与主进程热重载由 `scripts/dev.mjs` 和 Vite 配置决定；不要另起未托管的开发服务器。
* 全量 Node、显式 node:test 与浏览器套件必须全部通过，没有允许保留的已知失败项；不得用跳过测试、删除断言或把失败归为环境问题来掩盖回归。

---

## 六、编码清单（提交前逐项自检）

1. [ ] 无 Emoji；新文案符合精炼与现有双语 `text(zh, en)` 风格；不为非自动保存表单虚构自动保存，也不为自动保存项增加多余保存按钮。
2. [ ] `pnpm run typecheck` exit 0；相关定向 Node/browser 测试通过；新增功能测试只放 `tests/functional/` 对应模块，未新增 `tests/src`、`tests/electron`、`tests/scripts`、`__tests__`/共置测试；架构测试只放 `tests/architecture/`，发布/工程/CI 测试只放 `tests/release/`。
3. [ ] 未把通道层字段塞进模型层，未把业务预设塞进模型基础设施；模型/环节路由优先复用现有 store 解析与 Provider preset。
4. [ ] 分层未反向：application 不依赖 components；services 不依赖 stores/application；stores 不依赖 application/components；shared 不依赖业务层；主进程闭包不进入渲染层。
5. [ ] 渲染层 IPC 只用 `src/services/clients/**` 领域客户端：不新增原始 `ipc.invoke*`/`ipc.on`/`velaAPI`；异步工作流传冻结 `ProjectSessionContext`，不读当前项目绕过冻结会话。
6. [ ] 主进程数据访问走 repository 或 `database-lifecycle.ts`/`ProjectAccess`；不 import `database.ts`，不直接 `getProjectDb()`/`getCurrentProjectPath()`；新 `db:*` handler 接入 `electron/controllers/db/**` 共享注册与 guard。
7. [ ] 组件不直接 import `locale-store` 或 `globalEventBus`；`components/ui/**` 保持纯展示（只通过 props/hooks 适配层），事件刷新走 `src/application/ui/events.ts`；界面语言用 `useI18n`/`getI18nState`。
8. [ ] store/service 需要应用能力时只读取 `RendererServices` 容器（`getRendererServices()`），不新增单端口 `register*` 全局变量；新端口要加入 `RendererServices` 接口、启动校验、`createRendererServices()` 与组合根自检测试，生产入口在挂载 React 前安装，缺失即抛错。
9. [ ] `pnpm test -- tests/architecture tests/release/test-placement-contract.test.ts` 全绿；R6–R10 基线保持为空，R11 的 `LEGACY_STORE_STORE_EDGES` 只允许同步收缩（消除边后更新），绝不新增/扩大条目。
10. [ ] 优先复用 Pi Durable/pi-ai/现有领域 Seam；不编写自研多轮循环、不裸写数据库事实、不用正则猜历史数据；改动涉及架构规则时同步更新 ADR/本文件及相应契约测试。新增或修改助手工具时，失败回执必须带具体原因，并且该失败能被别的工具继续调查或修复。
11. [ ] 改动大型编辑器/设置组件或主进程热点时，按 ADR 0015 的薄 coordinator + 子模块模式维护职责边界；提取出新的可见文案目录时同步更新 `scripts/check-i18n-coverage.mjs` 的 `rendererRoots`，不要依赖旧主文件扫描覆盖。
12. [ ] 产品功能变更只改对应功能测试并断言可观察行为（界面交互/显示/后台服务/跨层流程按主要目的归类）；不因功能需要改架构测试。确需改变架构时先更新 ADR/AGENTS 并显式修订边界规则，不能用跳过测试、旧数值预算或源码字符串断言维持过时设计。
13. [ ] 发布流程、发布合同、证据/资格 schema、打包或更新校验脚本有变更时，同步更新 `tests/release/` 对应测试与相关配置/ADR，并运行 `pnpm run test:release`；不得削弱发布闸门的校验。
14. [ ] 新增或修改的测试标题、注释、跳过原因、失败消息和测试 README 不含未经解释的行业黑话、历史简称或项目内部代号；用自然语言先说明场景、动作和预期行为，术语只作定位实现且在同处解释。
