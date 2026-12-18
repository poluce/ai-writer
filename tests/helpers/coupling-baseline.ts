/**
 * 降耦期间的 ratchet 基线：只允许删除条目，不允许为了通过测试新增条目。
 *
 * 每个阶段迁移完成后同步删掉对应条目，最终清零。新增的违规边/导入/原始 IPC
 * 调用必须直接修复，不得写进这里。
 */

/**
 * P1 已清零：services 中读取 stores 的历史边（原 22 个文件、61 条边）已全部迁入
 * src/application 或改为 store-free/端口。此集合保持为空，不得再添加条目。
 */
export const LEGACY_SERVICE_STORE_EDGES: ReadonlySet<string> = new Set([])

/** P2 已清零：components/stores 不再直接导入通用 ipc-client；迁移期 44 个文件均已改用领域客户端。 */
export const LEGACY_IPC_CLIENT_IMPORTERS: ReadonlySet<string> = new Set([])

/** P2 已清零：渲染层原始 IPC / velaAPI 调用仅允许位于 src/services/clients/** 与 ipc-client.ts。 */
export const LEGACY_RAW_IPC_FILES: ReadonlySet<string> = new Set([])

/** P1 路径别名已清零：原迁入 application 的原始 IPC 文件在 P2 已全部迁入领域客户端。 */
export const LEGACY_RAW_IPC_MOVED_IN_P1: ReadonlySet<string> = new Set([])

/** P3 已清零：主进程 database.ts 只由 repositories/** 与 database-lifecycle.ts 导入；controller、Pi 工具与 service 均改走 repository/lifecycle。 */
export const LEGACY_DATABASE_IMPORTERS: ReadonlySet<string> = new Set([])

/** P4 已清零：components/ui 纯展示组件不再直接读取 stores；语言读取经 useI18n 适配器，数据由容器/调用方注入。 */
export const LEGACY_UI_STORE_EDGES: ReadonlySet<string> = new Set([])

/**
 * R11（P5）store→store 运行时值边基线：从 23 条降至 9 条，只减不增。
 *
 * 纯账本/改名/章节卡/快照/未保存计数逻辑已下沉到 src/shared/**；语言读取改为
 * locale-store 投影到 src/shared/active-locale.ts 的只读快照。剩余每条边都是
 * 仍需跨 store 协调的行为，新代码必须通过 shared 纯逻辑、组合根端口或应用层
 * 编排实现，不得向本集合添加条目。
 */
export const LEGACY_STORE_STORE_EDGES: ReadonlySet<string> = new Set([
  // 助手模型/思考档选择需要把选择持久化进 llm-store 的环节路由并读取模型目录；
  // 尚无对应的应用层端口，保留为跨域运行时协调。
  'src/stores/agent-store.ts -> src/stores/llm-store.ts [value]',
  // 角色卡 store 通过 editor-store 的组合写入器/读取适配访问后台草稿账本；
  // 账本与编辑器 Tab 的统一门面在 editor-store，避免直接依赖 ledger store。
  'src/stores/character-store.ts -> src/stores/editor-store.ts [value]',
  // 修稿合并必须在第一次 await 前冻结可见草稿 Tab，并在回执后结算同一 Tab；
  // 纯快照逻辑已抽到 shared/editor-tab-snapshot，剩余同步协调仍由 draft-store
  // 直接调用 editor-store 完成（尚无编辑器快照端口）。
  'src/stores/draft-store.ts -> src/stores/editor-store.ts [value]',
  // 放弃编辑是跨 store 用例：仍需关闭 Tab、恢复角色/项目保存基准并清理账本。
  // 它留在 store 层是因为组件直接调用；其中的纯账本逻辑已下沉 shared。
  'src/stores/editor-discard.ts -> src/stores/character-store.ts [value]',
  'src/stores/editor-discard.ts -> src/stores/editor-store.ts [value]',
  'src/stores/editor-discard.ts -> src/stores/project-store.ts [value]',
  // editor-store 是 Tab 生命周期与后台草稿账本的统一协调者；组合写入器与
  // 账本读取门面都依赖此边，构成剩余 store 跨域读写的核心。
  'src/stores/editor-store.ts -> src/stores/editor-draft-ledger-store.ts [value]',
  // 项目 store 通过 editor-store 门面读写小说配置后台草稿账本。
  'src/stores/project-store.ts -> src/stores/editor-store.ts [value]',
  // 项目成功打开后动态展开侧边栏并切到项目结构视图；这是 UI 副作用，理想
  // 形态是应用层项目生命周期端口，当前无对应端口，保留并单独记录。
  'src/stores/project-store.ts -> src/stores/layout-store.ts [value]',
])
