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
