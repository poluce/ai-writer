import fs from 'node:fs'
import path from 'node:path'

import { getCurrentProjectPath, getProjectDb } from '../database'
import { ensureCharacterRosterSchema } from './character-roster-schema'
import { clearBlueprintFactsWithinTransaction } from './blueprint-repository'
import { IdempotencyRepository, IDEMPOTENCY_SCOPES } from './idempotency-repository'
import { ensureIdempotencySchema } from './idempotency-schema'
import { UpdateLedgerRepository } from './update-ledger-repository'

export type ProjectClearScope = 'creativeFields' | 'blueprints' | 'generatedText'

export interface ProjectClearOptions {
    creativeFields?: boolean
    blueprints?: boolean
    generatedText?: boolean
}

export interface ProjectClearResult {
    cleared: ProjectClearScope[]
    physicalFilesDeleted: number
}

interface MovedFile {
    from: string
    to: string
}

const FINALIZED_CHAPTER_FILE_RE = /^第\d+章(?: .*)?\.txt$/u

function listGeneratedChapterFiles(projectPath: string): string[] {
    if (!fs.existsSync(projectPath)) return []
    return fs.readdirSync(projectPath, { withFileTypes: true })
        .filter(entry => entry.isFile() && FINALIZED_CHAPTER_FILE_RE.test(entry.name))
        .map(entry => path.join(projectPath, entry.name))
}

function moveGeneratedFilesToTrash(projectPath: string): MovedFile[] {
    const files = listGeneratedChapterFiles(projectPath)
    if (files.length === 0) return []

    const trashDir = path.join(
        projectPath,
        '.vela',
        'trash',
        `clear-${new Date().toISOString().replace(/[:.]/g, '-')}`,
    )
    fs.mkdirSync(trashDir, { recursive: true })

    const moved: MovedFile[] = []
    try {
        for (const file of files) {
            const target = path.join(trashDir, path.basename(file))
            fs.renameSync(file, target)
            moved.push({ from: file, to: target })
        }
        return moved
    } catch (error) {
        restoreMovedFiles(moved)
        throw error
    }
}

function restoreMovedFiles(moved: MovedFile[]): void {
    for (const item of [...moved].reverse()) {
        if (fs.existsSync(item.to) && !fs.existsSync(item.from)) {
            fs.renameSync(item.to, item.from)
        }
    }
}

function removeMovedFiles(moved: MovedFile[]): void {
    const dirs = new Set<string>()
    for (const item of moved) {
        dirs.add(path.dirname(item.to))
    }

    for (const dir of dirs) {
        fs.rmSync(dir, { recursive: true, force: true })
    }
}

export class ProjectClearRepository {
    static clearGeneratedData(options: ProjectClearOptions): ProjectClearResult {
        const db = getProjectDb()
        if (!db) throw new Error('项目数据库未打开')

        const projectPath = getCurrentProjectPath()
        if (options.generatedText && !projectPath) throw new Error('项目路径未初始化')

        const movedFiles = options.generatedText && projectPath
            ? moveGeneratedFilesToTrash(projectPath)
            : []
        const cleared: ProjectClearScope[] = []

        try {
            const tx = db.transaction(() => {
                if (options.generatedText) {
                    ensureIdempotencySchema(db)
                    // 旧版作者原稿导入的幂等回执（功能已下线，仅清理历史记录）
                    IdempotencyRepository.deleteScope(IDEMPOTENCY_SCOPES.finalizedDraftImport)
                    db.prepare('DELETE FROM post_process_steps').run()
                    db.prepare('DELETE FROM post_process_runs').run()
                    db.prepare('DELETE FROM reviews').run()
                    db.prepare('DELETE FROM revisions').run()
                    db.prepare('DELETE FROM recovery_candidates').run()
                    db.prepare('DELETE FROM drafts').run()
                    db.prepare('DELETE FROM contents').run()
                    db.prepare('DELETE FROM summary_snapshots').run()
                    cleared.push('generatedText')
                }

                if (options.blueprints) {
                    clearBlueprintFactsWithinTransaction(db)
                    cleared.push('blueprints')
                }

                if (options.creativeFields) {
                    // 即使项目是在 roster 元数据迁移前创建的，也必须先按唯一
                    // 迁移规则建立元数据表，再在同一 transaction 内清空角色事实
                    // 与 receipt。这样下次 read 会重新分类为空项目，而不会遗留
                    // ready 状态或旧角色参与新的架构生成。
                    ensureCharacterRosterSchema(db)
                    // 角色名单与全局事实导入的幂等回执随对应事实一起清空。
                    IdempotencyRepository.deleteScope(IDEMPOTENCY_SCOPES.characterRoster)
                    IdempotencyRepository.deleteScope(IDEMPOTENCY_SCOPES.importGlobalFacts)
                    db.prepare('DELETE FROM character_roster_meta').run()
                    db.prepare('DELETE FROM characters').run()
                    db.prepare(`
                        UPDATE project_core
                        SET writing_style = '',
                            reference_works = '',
                            global_guidance = '',
                            golden_finger = '',
                            premise = '',
                            worldbuilding = '',
                            characters_arch = '',
                            synopsis = '',
                            character_states = '',
                            updated_at = datetime('now')
                        WHERE id = 'main'
                    `).run()
                    cleared.push('creativeFields')
                }
            })

            tx()
            if (options.blueprints) {
                UpdateLedgerRepository.recordBlueprintChange([])
            }
            if (options.creativeFields) {
                UpdateLedgerRepository.recordProjectInformationChange()
                UpdateLedgerRepository.recordArchitectureChange()
                UpdateLedgerRepository.recordCharactersChange()
            }
            removeMovedFiles(movedFiles)
            return { cleared, physicalFilesDeleted: movedFiles.length }
        } catch (error) {
            restoreMovedFiles(movedFiles)
            throw error
        }
    }
}
