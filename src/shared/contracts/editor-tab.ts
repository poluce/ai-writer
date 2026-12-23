import type { DraftStatus } from '../draft-status'

export interface EditorTabSaveSnapshot {
  content: string
  contentRevision: number
}

/** 编辑器 Tab 数据 */
export interface EditorTab {
  id: string
  name: string
  type: 'chapter' | 'outline' | 'character' | 'config' | 'diff' | 'chapter-card' | 'world-building' | 'synopsis' | 'arch-file' | 'project-file' | 'version-history' | 'review-report' | 'narrative-thread' | 'world-map'
  filePath?: string
  content?: string
  /** 架构文档已持久化的基准内容，用于跨 Tab/项目切换后恢复脏状态。 */
  savedContent?: string
  /** diff 视图的原始内容 */
  originalContent?: string
  dirty?: boolean
  /** 固定 Tab，不可关闭 */
  pinned?: boolean
  /** 修稿文件路径（三栏合并用） */
  revisionPath?: string
  /** 审稿报告内容（供「根据意见修稿」使用） */
  reviewReport?: string
  /** 草稿所属章节号 */
  chapterNumber?: number
  /** 数据库草稿标识，用于定稿事件精确定位已打开的虚拟草稿。 */
  draftId?: number
  /** 数据库草稿状态；定稿或归档状态必须只读。 */
  draftStatus?: DraftStatus
  /** 内容变更代次，用于阻止异步保存响应覆盖保存期间的新输入。 */
  contentRevision?: number
  /** 伪协议资源所属项目；用于隔离同一路径在不同项目中的编辑草稿。 */
  projectKey?: string
  /** 已提交定稿的稳定身份，供发布重试和冲突提示关联。 */
  finalizationId?: string
  /** 实体稿发布投影状态；pending 表示数据库已定稿但文件待发布。 */
  finalizationPublication?: 'pending' | 'published'
  /** 完成事件落后于本地编辑时保留的显式冲突信息。 */
  finalizationConflict?: {
    finalizationId: string
    publicationStatus: 'pending' | 'published'
  }
  /** 草稿所在章节目录 */
  chapterDir?: string
  /** 审稿报告存放路径 */
  reportPath?: string
  /** 原始 AI 审稿报告的数据库标识；人工确认快照与审稿修稿均以此为来源。 */
  reviewId?: number
  /** 叙事线编辑器本次打开的视图。 */
  narrativeThreadView?: 'plot-tree' | 'plans'
  /** 重复打开同一叙事线 Tab 时递增，确保本次视图请求生效。 */
  narrativeThreadViewRequest?: number
}
