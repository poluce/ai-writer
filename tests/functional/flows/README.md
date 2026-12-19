# 跨层流程功能测试模块（tests/functional/flows）

## 定位

本模块验证**关键用户操作和业务动作走完整条链路后是否仍然正确**：请求从界面层负责数据访问的领域客户端
（`src/services/clients/**`）出发，经过页面与主进程之间的通信，到达主进程的控制入口和请求处理函数，
再经过项目会话校验、业务服务和数据存储层，最终写入真实的项目数据库（SQLite）、项目目录文件或返回结果，
并把可观察的结果读回来。

它关心的是“这些层接起来之后，用户的关键动作是否仍然正确、安全、可恢复”，例如：

- 定稿提交是否同时在项目数据库与磁盘实体稿落地，重试/重放是否幂等；
- 不可替换的定稿事实是否真的不能被不同正文覆盖；
- 项目创建、打开、切换、保存后重新打开是否能从项目数据库读回，且 A/B 项目不会串数据；
- 章节蓝图写入、修订、关闭重开数据库后读回是否保持同一事实；
- 旧项目会话、错误项目身份或跨项目路径的写入是否被门禁拒绝，并且不产生任何持久化副作用。

### 不属于本模块的内容

- **单层纯函数/单服务/单仓库测试**：属于 `tests/functional/services/` 或既有仓库测试；这里不重复。
- **大量界面显示测试**（布局、主题、文案、对比度、空态等）：属于 `tests/functional/display/`。
- **组件点击/输入/键盘/拖拽交互**：属于 `tests/functional/interaction/`；本模块不重复逐控件交互。
- **架构依赖与耦合规则**：属于 `tests/architecture/`。
- **发布/工程/持续集成的约定检查**：属于 `tests/release/`。

本模块当前全部是 Node 测试（`*.test.ts`）。它验证“界面层客户端 → 页面与主进程通信约定 → 主进程 → 项目数据库/文件 → 返回”这条链，
不承担真实 Electron 进程内的页面预加载脚本装配或 React 页面渲染验证；这些分别由浏览器套件、
既有 Electron/主进程控制入口测试和真实应用冒烟验证覆盖。

## 当前覆盖的关键流程

| 文件 | 用例数 | 关键动作 | 实际经过的层/边界 |
| --- | --- | --- | --- |
| `finalization-publish-flow.test.ts` | 3 | 定稿提交与实体稿发布；同一份数据的重试/重放；不同正文的不可替换定稿被拒；项目切换后旧会话写入被拒 | 界面层 `finalization-client`（含冻结会话校验）→ `window.velaAPI` 调用约定（可控桥接）→ `finalization-controller` 请求处理函数 → `ProjectAccessService` 会话校验 → `FinalizationService` → `FinalizationRepository`/真实项目数据库（`drafts`、`contents`、`finalization_outbox`）→ `manuscript-publisher` 写真实实体稿文件 → 返回结果/读回 |
| `project-open-switch-save-flow.test.ts` | 2 | 创建、打开、保存、重新打开读回；A/B 切换后旧会话写入、伪造项目身份写入均被拒且互不覆盖 | 界面层 `project-client` + `ipc-client`（`invokeWithProjectSession` 传递冻结会话）→ 可控页面预加载桥接 → `project-controller` 请求处理函数 → `ProjectAccessService` + `database-lifecycle` → `ProjectCoreRepository`/真实项目数据库 → 最近项目 JSON（隔离的 VELA_HOME）；重新 `project:open` 读回 |
| `blueprint-write-readback-flow.test.ts` | 2 | 章节蓝图写入、重开数据库读回、原地修订；项目切换后蓝图读写门禁拒绝、跨项目路径拒绝 | 界面层 `blueprint-client` + `ipc-client` → 可控页面预加载桥接 → `db-controller` 的统一会话/路径门禁包装（`controllers/db/shared.ts`）→ `BlueprintRepository`/真实项目数据库 → `db:blueprint-get`/`get-all` 读回 |

## 真实边界与可控边界的取舍

**真实执行、不用模拟替身替换的部分：**

- 真实的项目目录与 better-sqlite3 项目数据库（`<临时项目>/.vela/vela.db`，经 `initProjectDatabase` 建表）；
  测试结束前关闭连接并删除临时目录。
- 真实的主进程控制入口和请求处理函数、`ProjectAccessService` 会话租约与校验、业务服务、数据存储层、
  统一数据库门禁。
- 真实的界面层领域客户端（`src/services/clients/**`）与 `ipc-client` 的会话附加逻辑。
- 真实的实体稿文件发布、最近项目 JSON 写入，以及返回给调用方的结构化结果。

**只替换的宿主/外部边界：**

- `electron` 模块只模拟替换 `ipcMain.handle`（用于收集真实注册的请求处理函数）与 `dialog`；测试自己把
  `window.velaAPI.invoke` 接到这些真实请求处理函数上，模拟页面预加载脚本的调用约定。没有模拟替换业务层。
- `project-open-switch-save-flow.test.ts` 中模拟替换了与项目打开/保存无关的 `electron/vector-store`
  （避免为此流程加载 LanceDB 原生引擎）；它不在这条链路的断言范围内。
- 不依赖模型网络、Electron 窗口（`BrowserWindow`）、真实 Chromium 或桌面窗口。因此这些流程是确定性的、
  可在 Node 环境中稳定运行的。

**隔离与清理：**

- `tests/setup-vela-home.ts` 将 `AI_NOVEL_VELA_HOME` 指向临时隔离目录，最近项目等全局文件不会读写宿主
  真实 `~/.vela`；项目流程每个用例开始前还会清空隔离目录内的 `recent-projects.json`。
- 每个用例用 `fs.mkdtempSync` 创建独立父目录与项目；`afterEach` 关闭数据库、使 `projectAccess`
  会话失效、清空界面层会话快照、解除全局测试替身，并删除临时目录。
- 请求令牌/操作编号各自独立；不跨用例共享内存状态。

## 如何运行

在仓库根执行（首次或原生模块二进制接口不匹配时先准备 Node 使用的 better-sqlite3 原生模块副本）：

```powershell
node scripts/prepare-native-for-node.mjs
pnpm exec vitest run tests/functional/flows
```

单独运行某条流程：

```powershell
pnpm exec vitest run tests/functional/flows/finalization-publish-flow.test.ts
pnpm exec vitest run tests/functional/flows/project-open-switch-save-flow.test.ts
pnpm exec vitest run tests/functional/flows/blueprint-write-readback-flow.test.ts
```

工作副本通过目录联接（junction）复用主工作副本 `node_modules` 时，pnpm 11 的依赖状态检查可能拒绝执行；
此时可加 `--config.verify-deps-before-run=false`，例如：

```powershell
pnpm --config.verify-deps-before-run=false exec vitest run tests/functional/flows
```

本模块当前没有 `*.browser.tsx` 用例，因此不需要浏览器测试配置；若后续确有真实浏览器层的跨层流程，
再按浏览器测试的独占端口方式运行，避免与其他套件争用端口。

## 如何新增一条关键流程

1. **先选风险，不凑数量。** 优先覆盖数据丢失、权限/会话绕过、不可恢复写入、A/B 项目或会话串数据、
   失败恢复、幂等重放等关键路径；不设覆盖率硬门槛，也不要为了数量重复已有单层测试。
2. **从最靠近用户的真实入口开始。** 优先调用 `src/services/clients/**` 中真实的领域客户端函数；
   需要界面层/状态仓库状态时，可只替换 `window.velaAPI` 这份页面预加载调用约定，并用一个请求处理函数注册表桥接
   真实主进程请求处理函数，不要把控制入口、业务服务或数据存储层也换成模拟替身。
3. **至少保留三个真实层/边界。** 例如 `界面客户端 → 主进程控制入口 → 真实业务服务/数据存储层 → 真实项目数据库/文件`；
   只替换外部昂贵或非确定性资源（模型网络、Electron 窗口、无关原生引擎）。不要用模拟替身代替整条
   持久化链路，否则它就不是跨层流程测试。
4. **使用真实临时项目数据。** 通过 `projectAccess.createProject(parent, name)` + `beginSession` +
   `initProjectDatabase(root)`（或真实 `project:create`/`project:open` 请求处理函数）得到临时项目和数据库；
   从 `tests/functional/flows/` 到仓库根是 `../../../`。
5. **断言可观察结果，而非实现细节。** 断言页面通信返回值、重新打开/经另一个真实客户端读回的项目数据库事实、
   磁盘文件内容与数量、以及拒绝场景下「数据库/文件/其他项目均未变化」。不要写源码字符串/正则匹配实现，
   不要断言内部调用次数来替代行为结果（跨边界通道记录仅用于确认请求确实经过页面与主进程通信约定）。
6. **关键数据安全/权限/不可恢复操作保持硬断言。** 例如定稿不可替换、旧会话写入必须失败且无副作用、
   跨项目路径必须被拒、发布失败/重试幂等；不要用宽松的「只要不抛错」或「结果里有某个字段」代替。
7. **禁止 `it.skip` / `todo` / 已知失败清单。** 测试必须稳定通过；若发现真实产品缺陷，在测试报告/
   提交说明中记录，不要改生产源码来迁就测试，也不要降低断言掩盖问题。
8. **清理资源。** 每个用例独立临时目录；`afterEach` 关闭数据库、清理 `projectAccess` 会话与界面层
   共享会话上下文、解除 `vi.stubGlobal`，再删除临时目录，避免全局状态串到下一个用例。

## 已知局限与未覆盖项

- 当前流程在 Node 中直接驱动真实主进程模块与真实项目数据库/文件，**未启动真实 Electron 进程**，也不经
   真实页面预加载脚本 `preload.ts` 或真实窗口（`BrowserWindow`）；`window.velaAPI` 是由测试桥接的调用约定替身。
   真实 Electron 装配由应用冒烟验证与既有 Electron 测试覆盖。
- 未驱动真实 React 组件或完整界面状态仓库（如项目状态仓库的界面加载/错误提示消息状态）；本模块只从
   真实领域客户端开始。界面状态与交互分别由 `interaction`/`display` 模块及既有浏览器测试覆盖。
- 未覆盖助手提案确认/提交/回滚、导出、工作流恢复、模型调用等流程；这些若出现高风险跨层回归，可按
   上面的方式在本模块补充。
- 项目流程用模拟替身替换了 `electron/vector-store`（与打开/保存路径无关）；知识库向量相关流程不在本
   模块当前断言范围内。
- 发现但未修（不在本模块修改生产源码）：`project:save` 的共享页面通信返回类型只声明了
  `{ success: boolean; error?: string }`，但主进程控制入口实际还会返回 `recentProjectUpdated` /
  `warning`。测试不依赖这些未声明字段，而通过 `project:recent-list` 观察最近项目更新；建议后续统一
  返回类型约定或收敛返回字段。
