# 界面显示功能测试（`tests/functional/display/`）

## 职责与边界

本模块只验证**渲染后的显示结果**：布局尺寸与对齐、溢出与截断、响应式容器变化、
主题表面与文字对比度、双语排版与可访问名称、图标/空态/加载态/失败态/跳过态的可见性。
断言对象是真实 Chromium 中可观察的 DOM 结果：ARIA 角色与可访问名称、可见文本、
`getBoundingClientRect()` 几何盒、`scrollWidth/clientWidth`、computed style 和浏览器动画状态。

不负责：

- 点击、输入、键盘、拖拽、保存、取消等**交互逻辑**（属于 `tests/functional/interaction/`）；
- 状态管理、IPC、数据库、生成运行时等**后台实现**；
- 依赖源码文本、正则匹配实现或内部类名的“契约”检查（架构边界由 `tests/architecture/` 守护；
  历史迁入的源码字符串断言不得继续新增，并按产品变更逐步转为行为断言）；
- 像素级截图快照。视觉结果以可解释的几何/样式/可访问性断言表达，避免字体或平台差异造成抖动。

与旧测试的关系：原 `tests/src/**`、`tests/electron/**` 中按显示目的归类的测试已迁入本模块的
`components/**`、`styles/**`、`i18n/**`、`stores/**`、`services/**`、`electron/**` 等子目录，
旧 `tests/src`、`tests/electron` 已删除；它们和根目录新增用例一起由 `test:functional:display` 运行。
本模块按“界面显示功能”统一承载显示验收：根目录新增用例优先补旧测试尚未覆盖的显示行为
（响应式切换器、状态栏截断、宽表格/长代码溢出、阻塞错误弹窗主题与紧凑视口、工作流步骤状态）。
迁入旧测试继续作为回归资产；发现其断言与当前产品需求冲突时，由维护者在同一模块内更新或删除。

## 文件

| 文件 | 作用 |
| --- | --- |
| `display-probe.ts` | 真实渲染测量辅助：解析 computed color、WCAG 对比度、半透明背景合成、把有限时长动画推进到终态。不读取源码文本。 |
| `theme-and-dialog.browser.tsx` | 主题/对比度与阻塞式错误提示（`alertError` 公共 API）的可访问信息和紧凑视口布局。 |
| `layout-and-states.browser.tsx` | 响应式切换器、状态栏长项目名截断、Markdown 宽表格/长代码包容、流式光标、工作流运行/失败/跳过状态、空态居中与换行。 |

根目录新增用例均为真实浏览器测试（`*.browser.tsx`）；迁入的旧测试还包含 Node 级的样式 token、
主题/语言 store 等用例（位于子目录）。新增浏览器显示验收需要真实布局与 `ResizeObserver`，jsdom 不适用。

## 如何运行

在独立 worktree 根目录执行，使用本模块独占的浏览器 API 端口，不跑全量套件：

```powershell
$env:AI_NOVEL_VITEST_BROWSER_API_PORT='63512'
pnpm exec vitest run --config vitest.browser.config.ts tests/functional/display
```

若 shell 的 pnpm 因 worktree 的 `node_modules` junction 触发无关的依赖检查
（`ERR_PNPM_UNSAFE_MODULES_DIR`），可关闭该次运行的依赖检查，或等价地直接调用已安装的
Vitest 入口（同样需要设置端口）：

```powershell
$env:AI_NOVEL_VITEST_BROWSER_API_PORT='63512'
pnpm --config.verify-deps-before-run=false exec vitest run --config vitest.browser.config.ts tests/functional/display

node node_modules/vitest/vitest.mjs run --config vitest.browser.config.ts tests/functional/display
```

也可直接使用根脚本 `pnpm run test:functional:display`（由仓库共享配置维护）。
今后若新增纯显示模型 `.test.ts`，使用 `pnpm exec vitest run tests/functional/display` 运行 Node 部分；
浏览器用例仍需上面的 browser config。

## 覆盖的显示行为（15 个用例）

### `theme-and-dialog.browser.tsx`（5）

- `light` / `paper` / `galaxy` / `dark` 四个主题下，阻塞错误提示（`role="alertdialog"`，可访问名称
  即标题）使用对应的浅色/深色不透明表面，标题与正文对比度均达到 WCAG AA 4.5:1 以上。
- 480×640 紧凑视口、英文长文案下，错误提示宽度保持在 360–460px、在视口内水平与垂直居中；
  正文自动换行、无水平溢出且完整位于弹窗内；确认按钮可见且位于弹窗内并持有初始焦点（可访问焦点）。

### `layout-and-states.browser.tsx`（10）

- 助手视图切换器在 620px 宽时显示五个双语标签；容器经 `ResizeObserver` 收窄到 240px 后进入紧凑模式：
  文字标签隐藏、仅保留图标，每个 tab 仍保留 `aria-label`/`title` 可访问名称，五个 tab 同行且不溢出轨道；
  恢复到 620px 后标签重新出现。
- 切换界面语言为 `en-US` 后，五个 tab 的可见文字与可访问名称变为
  `Assistant / Architect / Brief / Write / Review`，轨道内不残留中文。
- 状态栏在 480px 宽下遇到超长中文项目名时，名称保持完整文本但以单行省略号截断
  （`white-space: nowrap`、`overflow: hidden`、`text-overflow: ellipsis`、实际 `scrollWidth > clientWidth`、
  宽度被限制在 180px 以内）；所在分段通过 `title` 提供完整项目路径；状态栏宽度不溢出、高度使用
  `--height-statusbar`。
- 320px 窄助手列中，宽 Markdown 表格在自身滚动容器内横向滚动且不撑破外层列；超长单行代码在代码块内
  换行（`scrollWidth <= clientWidth`、`white-space: pre-wrap`），代码块与表格滚动盒均不越过列边界。
- 流式输出时显示可见的 3×12px 光标（带循环动画），`streaming` 结束后光标消失。
- 工作流步骤 `running` 状态显示持续旋转的状态图标、步骤名、进度百分比与英文等待文案
  （`Waiting for the workflow step...`）；步骤名与进度在同一行、名称不换行且不溢出。
- 工作流步骤 `failed` 状态显示可见的错误信息；步骤名与错误信息使用错误文本语义色，状态图标使用错误装饰色，
  错误信息在合成后的实际表面上的对比度达到 4.5:1，且不溢出容器。
- 工作流步骤 `skipped` 状态在 `zh-CN` 显示“已跳过”、在 `en-US` 显示 `Skipped`，同时保留带序号步骤名；
  英文界面下该行不残留中文。
- `EmptyState` 在 320×180 面板中把 32px 图标与长消息整体居中（水平/垂直中心误差 ≤1px），
  图标在消息上方，消息自动换行且不溢出面板。

## 如何新增或修改测试

1. **只放入本目录**：浏览器测试命名为 `*.browser.tsx`，纯显示模型测试才用 `*.test.ts`。
   不新增 `__tests__`、快照目录或截图基线；失败时 Vitest 生成的 `__screenshots__/` 是临时产物，提交前删除。
2. **挂载真实产品组件/公共 API**，引入 `src/index.css` 使 Tailwind token 与主题变量生效；
   `display-probe.ts` 仅从渲染结果测量。不要读取源码文件、匹配源码字符串或断言具体 class 名/固定 DOM 层级；
   定位元素优先用角色、可访问名称、可见文本或 `title`，必要时才用语义标签（如 `table`、`svg`）。
3. **显式固定视口与容器宽度**（`page.viewport(...)`、容器 inline width），并在 `afterAll` 恢复视口；
   测量布局前用 `finishFiniteAnimations()` 把有限时长入场动画推进到终态，避免读到中间帧。
   无限动画（加载旋转、流式光标）保留原样用于断言。
4. **状态与清理**：修改 Zustand store、`document.documentElement` 主题 class、`document.body` 挂载容器后，
   在 `afterEach` 恢复原状态并卸载 root；通过 `alertError` 等自建 root 的公共 API 测试时，用可见按钮关闭并
   `await` 其返回的 Promise，`afterEach` 兜底移除残留 `role="alertdialog"` 的挂载容器。
5. **只断言稳定的显示承诺**：文本断言使用产品明确的双语文案；样式断言优先比较颜色与对比度、几何关系、
   滚动包含关系，而不是绑定具体十六进制色值或某个 token 的实现方式；不要依赖鼠标悬停、计时器或随机数据。
   不写 `it.skip` / `it.todo` / 已知失败基线；断言必须当前通过。若发现真实缺陷，保留本模块通过并记录到
   下方“发现但未修复的显示问题”/问题单，由产品修复后再补对应断言；本模块不修改生产源码。
6. 修改文案、布局或主题 token 后，先跑本模块定向命令；若产品需求确实改变，更新断言并在提交说明中写清原因。
7. 新增用例时同步更新上面的覆盖列表与用例数。

## 未覆盖项与已知限制

- 未覆盖完整 Electron 窗口壳（真实标题栏、原生菜单、窗口最小尺寸/最大化）、系统缩放/高 DPI、
  操作系统字体实际安装情况与字体回退后的精确字宽；测试环境的字体回退与真实机器可能不同，故不做像素级字体断言。
- 未覆盖图片皮肤/高对比度皮肤开关（`data-skin-*`）、用户自定义强调色与背景图的全部组合；
  当前只覆盖四个内置主题类下的错误提示表面与文字。
- 未做截图视觉回归、动画时长/缓动曲线断言、滚动条外观、hover/focus 以外状态；hover 依赖真实指针，
  不属于稳定显示基线。
- 未覆盖设置页、项目树、编辑器正文等大型页面的全部布局与全部响应式断点；只在真实浏览器中验证了上述
  公共组件与局部容器的显示行为。
- 对比度换算基于 sRGB 相对亮度并假设不透明背景（半透明层沿祖先链合成）；不处理阴影、渐变、
  背景图或滤镜叠加后的实际像素颜色。

## 发现但未修复的显示问题（未纳入通过断言，待产品确认/修复）

1. `MarkdownContent` 在 `en-US` 下仍显示中文控件/标题：代码块复制按钮文案为“复制”，思考过程折叠标题为
   “思考过程”/“正在思考…”。这是可见的双语文案缺口；本模块未为它写失败断言，也未改生产源码。
2. 主题 muted 文本的潜在可读性：`--color-text-muted` 在 `galaxy` 主题的 `--color-bg` / `--color-raised`
   上对比度约为 4.02 / 3.82，在 `dark` 主题的 `--color-raised` 上约为 4.32，低于 WCAG AA 4.5:1；
   迁入的 `theme-text-contrast.test.ts` 只对 `light`/`paper` 的 muted 文本断言该项。
   本模块未把 muted 正文纳入全主题断言，需产品/设计确认这是否属于有意弱化还是待修缺陷。
