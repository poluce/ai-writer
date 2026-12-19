# 界面交互功能测试模块（interaction）

本目录是 `tests/functional/` 四个独立功能测试模块中的「界面交互功能」模块，只验证**用户操作界面时发生的交互行为与状态变化**。

## 职责与边界

### 本模块验证什么

- 真实用户操作：点击、输入、回车/空格/Escape 等键盘操作、勾选、确认/取消、关闭；
- 操作后的可观察结果：元素的出现/移除、`role` 与可访问名称、可见反馈文本、焦点落点、`aria-checked` / `checked` / `disabled` 等可访问状态、受控组件回调，以及 pending → success / error 的异步状态流转；
- 以 `window.velaAPI` 假实现承接 IPC 边界，只断言交互对外发出的调用参数、调用次数与调用时机等可观察效果，不进入 controller/service/repository 内部。

### 本模块不验证什么（归属其他模块）

- 纯显示结果：布局、像素、主题/对比度、字体排版、静态双语文案 → 界面显示功能模块；
- 后台内部实现：领域/应用服务、工作流运行时、SQLite 仓库、Pi 会话与工具、取消与错误处理 → 后台服务功能模块；
- UI → IPC → controller → service/repository → UI 的完整跨层链路 → 跨层流程功能模块；
- 模块边界、依赖方向、发布工程契约 → `tests/architecture/**`、`tests/release/**`；
- 已迁入本模块的旧测试继续作为回归覆盖，新增用例优先补其未覆盖的交互面。

### 与迁入旧测试的关系

- 原 `tests/src/**`、`tests/electron/**` 的交互/组件相关测试已迁入本模块子目录（主要是 `components/**`、`i18n/**` 等），旧 `tests/src`、`tests/electron` 已删除；它们与本模块根目录的新增用例一起由 `test:functional:interaction` 运行。
- 本模块根目录的新增行为用例优先补旧测试未覆盖的交互面（例如禁用门控、异步锁定、错误恢复），不复制既有断言；迁入旧测试中的源码字符串断言应按功能变更逐步迁移，不得新增。
- 本模块就是当前交互功能回归的归属地；不再保留另一套并行的旧测试目录。

## 当前覆盖

| 文件（根目录新增） | 用例数 | 覆盖的交互行为 |
| :--- | :---: | :--- |
| `feedback-overlays.browser.tsx` | 9 | `confirm()`：初始焦点、确认返回 `true` 并移除对话框、取消按钮/Escape 返回 `false`；`alertError()`：`alertdialog` 可访问语义、确认按钮焦点、确认/Escape 关闭；`ContextMenu`：禁用项不响应、启用项只执行一次并请求关闭、Escape 与外部按下关闭；`Switch`：鼠标与空格切换受控状态、禁用态不触发回调 |
| `project-dialogs.browser.tsx` | 8 | `ClearProjectDataDialog`：勾选数量门控清除按钮、只提交选中的数据范围、清除中锁定复选框/按钮并忽略 Escape 与遮罩点击、后续刷新完成后才关闭、失败时弹出告警并恢复控件、取消/Escape/遮罩关闭且不触发清除；`ExportDialog`：切换导出格式与大纲复选框、导出中禁用并显示进度、成功后显示目标位置、失败内联反馈并支持重试、取消选择目录保持空闲；`NewProjectDialog`：必填字段门控、Enter 提交、创建中禁用、失败后恢复输入与按钮 |

根目录新增用例全部为真实 Chromium 浏览器用例，共 17 个；此外本模块子目录承载迁入的旧交互/组件测试（Node 与真实浏览器均有，见 `components/**` 等），共同构成当前全部界面交互回归。

### 未覆盖项与后续可补方向

- Toast 自动消失、退场计时与操作按钮（`ActionToast` 的调用契约已有存量测试覆盖，本模块未重复）；
- 拖拽类交互（目录宽度、关系图/世界地图等，已有存量浏览器用例，新增用例应避免重复）；
- 复杂编辑器（CodeMirror 选区、撤销/重做、草稿单元等，归存量编辑器回归）；
- 多对话框叠加、退出动画期间的重复点击竞态尚未写成断言；已复现 `confirm()`/`alertError()` 在退场动画期间重复触发 cleanup 会抛出 `NotFoundError` 的缺陷，待产品修复后补回归断言并更新本说明；
- 触屏/移动端手势：产品为 Windows 桌面端。

## 如何运行

浏览器用例（Vitest Browser Mode + Playwright Chromium）使用独占端口，避免并行开发/测试时端口冲突：

```powershell
$env:AI_NOVEL_VITEST_BROWSER_API_PORT='63511'
pnpm exec vitest run --config vitest.browser.config.ts tests/functional/interaction
```

纯 Node 交互控制逻辑用例（`*.test.ts`，若新增）：

```powershell
pnpm exec vitest run tests/functional/interaction
```

也可直接运行根脚本的本模块入口（由仓库共享配置维护）：

```powershell
pnpm run test:functional:interaction
```

> 环境提示：在通过 junction 复用主工作树 `node_modules` 的 worktree 中，pnpm 的依赖状态校验可能拒绝执行；此时使用
> `pnpm --config.verify-deps-before-run=false exec vitest run ...`，或直接 `node node_modules/vitest/vitest.mjs run ...`。
> 浏览器可执行文件缺失时先按仓库约定准备 Playwright Chromium。

## 如何新增或修改测试

1. **选对文件类型**：真实浏览器中的点击/输入/键盘/DOM 状态变化放 `*.browser.tsx`；不渲染 DOM、纯 Node 可测的交互控制逻辑（如键盘导航、焦点顺序、菜单选择状态机）放 `*.test.ts`。不要用 `it.skip` 或条件跳过。
2. **沿用浏览器测试模式**：
   - 从 `vitest/browser` 引入 `page` 与 `userEvent`，用真实点击与键盘事件驱动；
   - 用 `react-dom/client` 的 `createRoot` + `react` 的 `act` 挂载/卸载组件，并设置 `IS_REACT_ACT_ENVIRONMENT = true`；
   - 每个用例后在 `afterEach` 中卸载根、移除本用例新增的 `document.body` 节点、删除 `window.velaAPI`、恢复 locale 与项目 store 快照，并调用 `resetEditorSessionStores()` 清理编辑器状态；
   - 参考本目录两个文件的挂载、清理与 `vi.waitFor` / `await expect.element(...)` 写法。
3. **只替换外部边界，不替换交互本身**：
   - 需要 IPC 时，为 `window.velaAPI.invoke` 提供按通道返回的假实现（可断言调用参数与顺序）；需要验证 loading 时用 deferred Promise 控制解析时机；
   - 用 `useProjectStore.setState` / `useLocaleStore.setState` 注入初始状态，并用 `setActiveProjectSessionContext` 同步当前项目会话镜像；
   - 不要 mock 组件内部 hook/私有函数，也不要读取内部 store 字段来替代可见断言（可断言确实被驱动的受控回调和提交边界）。
4. **断言可观察结果**：
   - 优先用 `getByRole` + 可访问名称、可见文本、`toBeDisabled` / `toBeChecked` / `toHaveFocus` / `toHaveValue` 等语义定位与断言；
   - 等待可观察状态出现或消失（`await expect.element(...)`、`vi.waitFor`），不要用固定 `sleep` 赌动画时序；
   - 不依赖偶然的样式类名、内部元素 id、DOM 层级或具体实现函数名。
5. **修改既有用例**：若只是文案或结构重构但行为不变，更新定位与断言并说明原因；若是行为回归，应视为真实缺陷并报告，不得通过放宽断言、删除断言或跳过用例维持绿色。

## 禁止项

- **禁止源码字符串断言**：不读取 `src/**` 源码文本做 `toContain` / 正则匹配，不断言 JSX 写法、私有函数名、内部样式类名或源码注释；只断言用户可感知的 DOM/可访问状态/文案/焦点与真实外部边界（如 `window.velaAPI` 调用）的可观察效果。
- **禁止 `it.skip` / `describe.skip` / `it.todo`（`todo`）与已知失败基线**、条件跳过或永久 no-op 兼容 shim；所有用例必须稳定通过。
- **禁止为了让测试通过修改生产源码**。发现真实 bug 时在交付/评审中记录复现步骤与影响范围，由产品修复单独处理。
- 共享测试基础设施（根 `package.json`、`AGENTS.md`、placement contract、总 runner、功能模块总 README）走单独的测试治理变更；迁入旧测试与本模块新增用例都留在本模块内维护，不再新建 `tests/src`/`tests/electron`。
- 不新增对偶然内部实现的断言；如确需验证视觉结果，用角色、可访问属性、computed style 等可观察结果，纯像素级视觉回归归显示模块。
