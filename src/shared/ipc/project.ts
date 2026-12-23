/**
 * project 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { ExternalDirectoryGrant, FileNode, ProjectData, ProjectSessionContext } from '../domain-data'
import type { ProjectUpdateWatchSettings } from '../project-update-watch'
import type { RecentProjectEntry } from '../recent-projects'
import type { WritingLanguage } from '../writing-language'
import type { AppErrorCode } from './config'

export type { ProjectUpdateWatchSettings }

export type SourceDraftGuardErrorCode = 'SOURCE_DRAFT_CHANGED'

export interface CreateProjectConfig {
  name: string
  path: string
  genre: string
  targetAudience: string
  writingLanguage?: WritingLanguage
}

export interface ProjectChannels {
  'project:get-runtime-context': {
    args: []
    return: {
      activeProjectPath: string | null
      dbReady: boolean
    }
  }
  'project:create': {
    args: [
      config: CreateProjectConfig,
      requestToken: string,
      rendererProjectPath: string | null,
    ]
    return: {
      success: boolean
      projectId: string
      projectPath?: string
      requestToken: string
      activeProjectPath: string | null
      databaseRestored: boolean
      dbReady: boolean
      stale?: boolean
      error?: string
      errorCode?: AppErrorCode
    }
  }
  'project:open': {
    args: [projectPath: string, requestToken: string, rendererProjectPath: string | null]
    return: {
      success: boolean
      project: ProjectData | null
      requestToken: string
      activeProjectPath: string | null
      databaseRestored: boolean
      dbReady: boolean
      stale?: boolean
      error?: string
      errorCode?: AppErrorCode
    }
  }
  'project:save': {
    args: [projectId: string, data: Partial<ProjectData>, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'project:update-watch-get': {
    args: [projectSession: ProjectSessionContext]
    return: {
      success: boolean
      settings: ProjectUpdateWatchSettings
      error?: string
    }
  }
  'project:update-watch-save': {
    args: [projectSession: ProjectSessionContext, settings: ProjectUpdateWatchSettings]
    return: { success: boolean; error?: string }
  }
  'project:recent-list': {
    args: []
    return: RecentProjectEntry[]
  }
  'project:recent-remove': {
    args: [projectPath: string]
    return: { success: boolean; error?: string }
  }
  'project:delete': {
    args: [projectPath: string, projectId: string]
    return: {
      success: boolean
      directoryDeleted: boolean
      databaseRestored: boolean
      error?: string
      warning?: string
    }
  }
  'project:smoke-open-request': {
    args: []
    return: { projectPath: string; markerPath: string } | null
  }
  'project:smoke-open-confirm': {
    args: [projectPath: string]
    return: { success: boolean; error?: string }
  }
  'dialog:select-folder': {
    args: []
    return: string | null
  }
}

export type FileWriteCommitState = 'not_committed' | 'committed' | 'unknown'

export interface FileChannels {
  'fs:read-file': {
    args: [filePath: string, expectedProjectPath: string]
    return: { success: boolean; content: string; error?: string }
  }
  'fs:write-file': {
    args: [filePath: string, content: string, expectedProjectPath: string]
    return: { success: boolean; commitState: FileWriteCommitState; error?: string }
  }
  'fs:list-dir': {
    args: [dirPath: string, expectedProjectPath: string]
    return: FileNode[]
  }
  'fs:mkdir': {
    args: [dirPath: string, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'fs:rename': {
    args: [fromPath: string, toPath: string, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'fs:delete': {
    args: [targetPath: string, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'fs:import-files': {
    args: [targetDir: string, expectedProjectPath: string]
    return: {
      success: boolean
      canceled?: boolean
      imported?: string[]
      skipped?: string[]
      error?: string
    }
  }
  'fs:import-dropped-files': {
    args: [targetDir: string, files: Array<{ name: string; content: Uint8Array }>, expectedProjectPath: string]
    return: {
      success: boolean
      imported?: string[]
      skipped?: string[]
      error?: string
    }
  }
  'fs:check-exists': {
    args: [filePath: string, expectedProjectPath: string]
    return: boolean
  }
  'fs:read-json': {
    args: [filePath: string, expectedProjectPath: string]
    return: { success: boolean; data: unknown; error?: string }
  }
  'fs:write-json': {
    args: [filePath: string, data: unknown, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  /** 用户选择后签发的授权；渲染进程仅能携带 grantId 与受限相对路径。 */
  'fs:grant-read-file': {
    args: [grantId: string, relativePath?: string]
    return: { success: boolean; content: string; error?: string }
  }
  'fs:grant-write-file': {
    args: [grantId: string, relativePath: string, content: string]
    return:
      | { success: true }
      | { success: false; commitState: Exclude<FileWriteCommitState, 'committed'>; error?: string }
  }
  'fs:grant-mkdir': {
    args: [grantId: string, relativePath: string]
    return: { success: boolean; error?: string }
  }
  'dialog:select-export-directory': {
    args: []
    return: ExternalDirectoryGrant | null
  }
}
