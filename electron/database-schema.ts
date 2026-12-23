/**
 * 项目库 schema 与增量迁移。连接生命周期在 database.ts。
 */
import type BetterSqlite3 from "better-sqlite3"
import { parseHumanConfirmedReviewSnapshot } from "../src/shared/human-confirmed-review"
import { migrateDraftUnitCounts } from "./services/draft-unit-migration"
import { ensureCharacterRosterSchema } from "./repositories/character-roster-schema"
import { migrateLegacyReceiptTables } from "./services/receipt-table-migration"
import { IDEMPOTENCY_RETENTION_DAYS } from "../src/shared/idempotency"

export function ensureProjectSchema(db: BetterSqlite3.Database) {
  // Retired author-manuscript import tables (import_runs*, import_source_*,
  // import_legacy_identity_bridge) may still exist in older project databases.
  // They are intentionally left untouched: this schema neither creates nor
  // migrates nor drops them, and new projects never receive those tables.
  db.exec(`
    -- ============================================================
    -- 1. project_core — 项目主台账（NovelConfig + 架构四大件）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS project_core (
      id TEXT PRIMARY KEY DEFAULT 'main',
      project_name TEXT NOT NULL DEFAULT '',      -- 小说工程名
      -- [基础定位]
      genre TEXT DEFAULT '',                      -- 核心流派
      sub_genre TEXT DEFAULT '',                  -- 细分流派
      target_audience TEXT DEFAULT '',            -- 目标受众
      total_chapters INTEGER DEFAULT 100,         -- 预计总章数
      words_per_chapter INTEGER DEFAULT 3000,     -- 单章基准字数
      writing_language TEXT NOT NULL DEFAULT 'zh-CN', -- 项目级写作语言
      creative_strategy TEXT NOT NULL DEFAULT 'auto', -- 项目级创作策略
      narrative_thread_dormant_threshold INTEGER NOT NULL DEFAULT 3,
      -- [写作技法]
      plot_structure TEXT DEFAULT 'three_act',    -- 故事模型
      narrative_pov TEXT DEFAULT 'third_limited', -- 叙事视角
      writing_style TEXT DEFAULT '',              -- 文风描述
      reference_works TEXT DEFAULT '',            -- 参考作品
      global_guidance TEXT DEFAULT '',            -- 全局行文指导
      golden_finger TEXT DEFAULT '',              -- 金手指设定
      needs_golden_finger INTEGER NOT NULL DEFAULT 1, -- 是否需要金手指（0=不需要）
      core_outline TEXT DEFAULT '',               -- 作者配置核心大纲（独立于推演摘要）
      world_setting TEXT DEFAULT '',              -- 作者配置世界设定（独立于架构世界观）
      protagonist_profile TEXT DEFAULT '',        -- 作者配置主角档案（独立于角色名单投影）
      -- [架构四大件]
      premise TEXT DEFAULT '',                    -- 故事前提
      worldbuilding TEXT DEFAULT '',              -- 世界观
      characters_arch TEXT DEFAULT '',            -- 人物群像网络
      synopsis TEXT DEFAULT '',                   -- 情节总大纲
      -- [系统缓存]
      character_states TEXT DEFAULT '',           -- 全书角色动态快照
      plot_tree_snapshot TEXT NOT NULL DEFAULT '',-- 可重建的剧情树派生快照
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- ============================================================
    -- 2. blueprints — 章节蓝图
    -- ============================================================
    CREATE TABLE IF NOT EXISTS blueprints (
      chapter_number INTEGER PRIMARY KEY,         -- 章节序号
      title TEXT NOT NULL DEFAULT '',             -- 章节标题
      role TEXT DEFAULT '',                       -- 章节角色
      purpose TEXT DEFAULT '',                    -- 核心目的
      key_events TEXT DEFAULT '',                 -- 关键事件
      characters TEXT DEFAULT '[]',               -- 出场角色 (JSON Array)
      suspense_hook TEXT DEFAULT '',              -- 悬念钩子
      user_guidance TEXT DEFAULT '',              -- 用户预设指导
      notes TEXT DEFAULT '',                      -- 后处理提取的章节要点
      notes_updated_at TEXT DEFAULT '',           -- notes 提取时间
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- ============================================================
    -- 3. characters — 角色卡（currentState 拍平为 cs_* 列）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS characters (
      name TEXT PRIMARY KEY,                      -- 角色名
      role TEXT DEFAULT 'supporting',             -- protagonist/antagonist/supporting/minor
      stance TEXT NOT NULL DEFAULT 'aligned',     -- aligned/opposed relative to the protagonist
      gender TEXT DEFAULT '',
      age TEXT DEFAULT '',
      appearance TEXT DEFAULT '',                 -- 外貌
      personality TEXT DEFAULT '',                -- 性格
      background TEXT DEFAULT '',                 -- 背景
      abilities TEXT DEFAULT '',                  -- 能力
      motivation TEXT DEFAULT '',                 -- 动机
      relationships TEXT DEFAULT '',              -- 关系链
      arc TEXT DEFAULT '',                        -- 弧光
      notes TEXT DEFAULT '',                      -- 备忘录
      cs_location TEXT DEFAULT '',                -- 当前位置
      cs_power_level TEXT DEFAULT '',             -- 修为境界
      cs_physical_state TEXT DEFAULT '',          -- 身体状态
      cs_mental_state TEXT DEFAULT '',            -- 心理状态
      cs_key_items TEXT DEFAULT '',               -- 关键道具
      cs_recent_events TEXT DEFAULT '',           -- 最近事件
      cs_updated_at_chapter INTEGER DEFAULT NULL, -- 状态更新于第几章；NULL = 无 currentState
      cs_provenance TEXT NOT NULL DEFAULT '{}',   -- currentState 字段级来源
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- ============================================================
    -- 4. contents — 文本内容池（正文与元数据分离）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS contents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      body TEXT NOT NULL DEFAULT '',              -- 正文/报告内容
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ============================================================
    -- 5. drafts — 草稿主线（finalized = 定稿）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_number INTEGER NOT NULL,            -- 归属章节
      version INTEGER NOT NULL,                   -- v1, v2...
      status TEXT DEFAULT 'draft',                -- draft/revised/finalized/archived
      source TEXT DEFAULT 'write',                -- write/rewrite
      content_id INTEGER NOT NULL,                -- FK -> contents
      word_count INTEGER DEFAULT 0,               -- 字数缓存
      source_dependencies TEXT NOT NULL DEFAULT '[]', -- ordered draft ids + frozen prose hashes
      change_summary TEXT NOT NULL DEFAULT '',    -- 这一版改了什么
      recommended INTEGER NOT NULL DEFAULT 0,     -- 本章当前推荐采用的版本
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_drafts_chapter ON drafts(chapter_number);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_chapter_version
      ON drafts(chapter_number, version);

    CREATE TABLE IF NOT EXISTS draft_annotations (
      id TEXT PRIMARY KEY,
      draft_id INTEGER NOT NULL,
      start_offset INTEGER NOT NULL,
      end_offset INTEGER NOT NULL,
      quote TEXT NOT NULL,
      note TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_draft_annotations_draft ON draft_annotations(draft_id);

    -- Failed generation output is a recoverable candidate, never a draft or
    -- finalized fact. It remains project-local and requires an explicit user
    -- action before entering an unsaved editor buffer.
    CREATE TABLE IF NOT EXISTS recovery_candidates (
      candidate_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      step_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      chapter_number INTEGER NOT NULL CHECK(chapter_number > 0),
      chapter_title TEXT NOT NULL DEFAULT '',
      source_snapshot TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      source_draft_id INTEGER DEFAULT NULL,
      source_draft_version INTEGER DEFAULT NULL,
      source_draft_identity_captured INTEGER NOT NULL DEFAULT 0
        CHECK(source_draft_identity_captured IN (0, 1)),
      visible_text TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      failure_code TEXT NOT NULL DEFAULT '',
      failure_reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'continued', 'discarded')),
      replaces_candidate_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT DEFAULT NULL,
      FOREIGN KEY (replaces_candidate_id) REFERENCES recovery_candidates(candidate_id)
    );
    CREATE INDEX IF NOT EXISTS idx_recovery_candidates_pending
      ON recovery_candidates(status, created_at);

    -- ============================================================
    -- 5b. finalization_outbox — 定稿实体稿发布投影
    -- SQLite 中的正文与定稿状态先在同一事务提交；根目录实体稿由此 outbox
    -- 异步发布，失败保持 pending 并可根据冻结快照精确重试。
    -- ============================================================
    CREATE TABLE IF NOT EXISTS finalization_outbox (
      finalization_id TEXT PRIMARY KEY,
      draft_id INTEGER NOT NULL UNIQUE,
      chapter_number INTEGER NOT NULL,
      chapter_title TEXT NOT NULL DEFAULT '',
      content_hash TEXT NOT NULL,
      content_revision INTEGER NOT NULL,
      content_snapshot TEXT NOT NULL DEFAULT '',
      target_file_name TEXT NOT NULL,
      knowledge_document_id TEXT NOT NULL DEFAULT '',
      publication_status TEXT NOT NULL DEFAULT 'pending',
      last_error TEXT NOT NULL DEFAULT '',
      published_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_finalization_outbox_status
      ON finalization_outbox(publication_status);

    -- 已定稿章节删除：SQLite 事实删除与投影清理收据在同一事务登记。
    -- 实体稿和知识库跨存储清理失败后，可按冻结身份幂等重试。
    CREATE TABLE IF NOT EXISTS chapter_deletion_operations (
      operation_id TEXT PRIMARY KEY,
      draft_id INTEGER NOT NULL UNIQUE,
      chapter_number INTEGER NOT NULL,
      chapter_title TEXT NOT NULL DEFAULT '',
      finalization_id TEXT NOT NULL,
      target_file_name TEXT NOT NULL DEFAULT '',
      knowledge_document_id TEXT NOT NULL DEFAULT '',
      post_process_run_ids TEXT NOT NULL DEFAULT '[]',
      manuscript_status TEXT NOT NULL DEFAULT 'pending',
      manuscript_error TEXT NOT NULL DEFAULT '',
      knowledge_status TEXT NOT NULL DEFAULT 'pending',
      knowledge_error TEXT NOT NULL DEFAULT '',
      legacy_knowledge_authorization TEXT NOT NULL DEFAULT 'not_required',
      legacy_knowledge_authorized_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_chapter_deletion_status
      ON chapter_deletion_operations(status);

    -- 通用幂等键：所有需要“重试只生效一次”的写操作共用一张表，
    -- (scope, key) 唯一定位，request_hash 防止同 key 绑定不同载荷，
    -- response_json 保存首次执行结果；仅保留 90 天。
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      scope TEXT NOT NULL,
      key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      response_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (scope, key)
    );
    CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created
      ON idempotency_keys(created_at);

    -- ============================================================
    -- 6. revisions — 修稿（派生自 draft）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      base_draft_id INTEGER NOT NULL,             -- 父草稿 FK
      revision_index INTEGER NOT NULL,            -- r1, r2
      revision_type TEXT NOT NULL,                -- refine | review-fix
      status TEXT DEFAULT 'pending',              -- pending/merged/discarded
      merged_to_draft_id INTEGER,                 -- 合并产出的新 draft
      user_prompt TEXT DEFAULT '',                -- 用户指导
      review_source_id INTEGER,                   -- 关联审稿 ID
      source_draft_chapter_number INTEGER,        -- 生成时冻结源稿章节
      source_draft_version INTEGER,               -- 生成时冻结源稿版本
      source_draft_status TEXT,                   -- 生成时冻结源稿状态
      source_content TEXT,                        -- 生成时冻结源稿正文
      content_id INTEGER NOT NULL,                -- FK -> contents
      word_count INTEGER DEFAULT 0,               -- 字数缓存
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (base_draft_id) REFERENCES drafts(id) ON DELETE CASCADE,
      FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_revisions_draft_index
      ON revisions(base_draft_id, revision_index);

    -- ============================================================
    -- 7. reviews — 审稿（派生自 draft）
    -- ============================================================
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      base_draft_id INTEGER NOT NULL,             -- 审查对象 FK
      review_index INTEGER NOT NULL,              -- 审阅顺位
      source_draft_chapter_number INTEGER,        -- 审稿时冻结源稿章节
      source_draft_version INTEGER,               -- 审稿时冻结源稿版本
      source_draft_status TEXT,                   -- 审稿时冻结源稿状态
      source_content TEXT,                        -- 审稿时冻结源稿正文
      kind TEXT NOT NULL DEFAULT 'review',        -- review=AI 审稿报告 | confirmation=人工确认快照
      source_review_id INTEGER,                   -- confirmation 指向的原始审稿报告
      content_id INTEGER NOT NULL,                -- FK -> contents
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (base_draft_id) REFERENCES drafts(id) ON DELETE CASCADE,
      FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_draft_index
      ON reviews(base_draft_id, review_index);

    -- ============================================================
    -- 8. post_process_runs — 后处理跑批实例
    -- ============================================================
    CREATE TABLE IF NOT EXISTS post_process_runs (
      id TEXT PRIMARY KEY,                        -- UUID
      trigger_source_type TEXT NOT NULL,           -- chapter_finalize / arch_extract
      trigger_source_id TEXT NOT NULL,             -- 章节号 / draft_id
      source_label TEXT DEFAULT '',               -- UI 标签
      all_critical_passed INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_post_runs_source
      ON post_process_runs(trigger_source_type, trigger_source_id);

    -- ============================================================
    -- 9. post_process_steps — 后处理步骤明细
    -- ============================================================
    CREATE TABLE IF NOT EXISTS post_process_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,                       -- FK -> post_process_runs
      step_key TEXT NOT NULL,                     -- 步骤标识
      label TEXT DEFAULT '',                      -- 展示名称
      critical INTEGER DEFAULT 0,                 -- 是否关键步骤
      ok INTEGER DEFAULT 0,                       -- 是否完成
      error_msg TEXT DEFAULT '',
      attempt_count INTEGER DEFAULT 0,
      completed_at TEXT DEFAULT '',
      last_attempt_at TEXT DEFAULT '',
      FOREIGN KEY (run_id) REFERENCES post_process_runs(id) ON DELETE CASCADE
    );

    -- ============================================================
    -- 沿用表：LLM 调用记录
    -- ============================================================
    CREATE TABLE IF NOT EXISTS llm_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_id TEXT NOT NULL,
      model_name TEXT DEFAULT '',
      purpose TEXT DEFAULT '',
      prompt_tokens INTEGER DEFAULT 0,
      completion_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      duration_ms INTEGER DEFAULT 0,
      success INTEGER DEFAULT 1,
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ============================================================
    -- 沿用表：角色状态快照
    -- ============================================================
    CREATE TABLE IF NOT EXISTS summary_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER DEFAULT NULL,
      chapter_number INTEGER NOT NULL,
      character_states TEXT DEFAULT '',
      chapter_notes TEXT NOT NULL DEFAULT '',
      continuity_facts TEXT NOT NULL DEFAULT '[]',
      character_state_candidates TEXT NOT NULL DEFAULT '[]',
      source_finalization_id TEXT NOT NULL DEFAULT '',
      source_content_hash TEXT NOT NULL DEFAULT '',
      projection_generation INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS narrative_thread_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      target_start_chapter INTEGER NOT NULL CHECK(target_start_chapter > 0),
      target_end_chapter INTEGER NOT NULL CHECK(target_end_chapter >= target_start_chapter),
      author_intent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS narrative_thread_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      draft_id INTEGER NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('planted', 'progressing', 'resolved', 'abandoned')),
      evidence TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      evidence_stage TEXT NOT NULL DEFAULT 'finalized'
        CHECK(evidence_stage IN ('draft', 'finalized')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (plan_id) REFERENCES narrative_thread_plans(id) ON DELETE CASCADE,
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE,
      UNIQUE(plan_id, draft_id, event_type, evidence)
    );
    CREATE INDEX IF NOT EXISTS idx_narrative_thread_confirmations_plan
      ON narrative_thread_confirmations(plan_id, draft_id, id);

    -- 审稿条目在后续草稿上的处理结果。报告正文保持不可变，状态挂在条目上。
    CREATE TABLE IF NOT EXISTS review_item_resolutions (
      review_id INTEGER NOT NULL,
      item_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open', 'fixed', 'still_open', 'wont_fix')),
      checked_draft_id INTEGER,
      evidence TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (review_id, item_id),
      FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE,
      FOREIGN KEY (checked_draft_id) REFERENCES drafts(id) ON DELETE SET NULL
    );

    -- 故事事实与角色知情状态。草稿阶段即可登记，定稿后仍沿用同一条记录。
    CREATE TABLE IF NOT EXISTS story_facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fact_key TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS character_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      character_name TEXT NOT NULL,
      fact_id INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('knows', 'suspects', 'unaware', 'misinformed')),
      chapter_number INTEGER,
      first_chapter_number INTEGER,
      draft_id INTEGER,
      evidence TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(character_name, fact_id),
      FOREIGN KEY (character_name) REFERENCES characters(name) ON DELETE CASCADE ON UPDATE CASCADE,
      FOREIGN KEY (fact_id) REFERENCES story_facts(id) ON DELETE CASCADE,
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_character_knowledge_fact
      ON character_knowledge(fact_id, character_name);

    -- 设定与参数登记：当前值可对照，历史只追加不改写。
    CREATE TABLE IF NOT EXISTS story_ledger_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK(category IN ('hardware', 'milestone', 'organization', 'money', 'timeline', 'other')),
      entry_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      current_value TEXT NOT NULL,
      chapter_number INTEGER,
      draft_id INTEGER,
      evidence TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS story_ledger_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL,
      value TEXT NOT NULL,
      chapter_number INTEGER,
      draft_id INTEGER,
      evidence TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (entry_id) REFERENCES story_ledger_entries(id) ON DELETE CASCADE,
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_story_ledger_history_entry
      ON story_ledger_history(entry_id, id);

    -- 草稿阶段即可维护的章节滚动摘要，不依赖定稿。
    CREATE TABLE IF NOT EXISTS chapter_rollups (
      chapter_number INTEGER PRIMARY KEY,
      summary TEXT NOT NULL,
      draft_id INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE SET NULL
    );

    -- 索引
    CREATE INDEX IF NOT EXISTS idx_llm_calls_time ON llm_calls(created_at);

  `)

  const draftColumns = db.prepare('PRAGMA table_info(drafts)').all() as Array<{ name: string }>
  if (!draftColumns.some(column => column.name === 'source_dependencies')) {
    db.exec("ALTER TABLE drafts ADD COLUMN source_dependencies TEXT NOT NULL DEFAULT '[]'")
  }
  if (!draftColumns.some(column => column.name === 'change_summary')) {
    db.exec("ALTER TABLE drafts ADD COLUMN change_summary TEXT NOT NULL DEFAULT ''")
  }
  if (!draftColumns.some(column => column.name === 'recommended')) {
    db.exec('ALTER TABLE drafts ADD COLUMN recommended INTEGER NOT NULL DEFAULT 0')
    db.exec(`
      UPDATE drafts
      SET recommended = 1
      WHERE id IN (
        SELECT latest.id
        FROM drafts latest
        JOIN (
          SELECT chapter_number, MAX(version) AS version
          FROM drafts
          GROUP BY chapter_number
        ) picked
          ON picked.chapter_number = latest.chapter_number
         AND picked.version = latest.version
      )
    `)
  }

  const narrativeConfirmationColumns = new Set(
    (db.prepare('PRAGMA table_info(narrative_thread_confirmations)').all() as Array<{ name: string }>).map(column => column.name),
  )
  if (!narrativeConfirmationColumns.has('evidence_stage')) {
    db.exec("ALTER TABLE narrative_thread_confirmations ADD COLUMN evidence_stage TEXT NOT NULL DEFAULT 'finalized'")
  }

  const knowledgeColumns = new Set(
    (db.prepare('PRAGMA table_info(character_knowledge)').all() as Array<{ name: string }>).map(column => column.name),
  )
  if (knowledgeColumns.size > 0 && !knowledgeColumns.has('first_chapter_number')) {
    db.exec('ALTER TABLE character_knowledge ADD COLUMN first_chapter_number INTEGER')
    db.exec('UPDATE character_knowledge SET first_chapter_number = chapter_number WHERE first_chapter_number IS NULL')
  }

  const draftAnnotationColumns = db.prepare('PRAGMA table_info(draft_annotations)').all() as Array<{ name: string }>
  if (!draftAnnotationColumns.some(column => column.name === 'resolved')) {
    db.exec('ALTER TABLE draft_annotations ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0')
  }

  // Legacy candidates did not freeze the draft identity. Keep them marked
  // unknown so update/continue fails closed instead of rebinding to today's draft.
  const recoveryCandidateColumns = new Set(
    (db.prepare('PRAGMA table_info(recovery_candidates)').all() as Array<{ name: string }>).map(column => column.name),
  )
  if (!recoveryCandidateColumns.has('source_draft_id')) {
    db.exec('ALTER TABLE recovery_candidates ADD COLUMN source_draft_id INTEGER')
  }
  if (!recoveryCandidateColumns.has('source_draft_version')) {
    db.exec('ALTER TABLE recovery_candidates ADD COLUMN source_draft_version INTEGER')
  }
  if (!recoveryCandidateColumns.has('source_draft_identity_captured')) {
    db.exec('ALTER TABLE recovery_candidates ADD COLUMN source_draft_identity_captured INTEGER NOT NULL DEFAULT 0')
  }

  // Legacy rows cannot be safely rebound to today's mutable draft body. Add
  // nullable columns and leave old source identity unknown so merge/refine can fail closed.
  for (const table of ['revisions', 'reviews'] as const) {
    const columns = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(column => column.name),
    )
    const addSourceColumn = (name: string, type: string) => {
      if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
    }
    addSourceColumn('source_draft_chapter_number', 'INTEGER')
    addSourceColumn('source_draft_version', 'INTEGER')
    addSourceColumn('source_draft_status', 'TEXT')
    addSourceColumn('source_content', 'TEXT')
  }

  // 审稿报告与人工确认快照是两类记录：确认快照是派生数据，必须随来源审稿一起清理。
  // 历史库需要从快照正文的显式 kind 字段回填 kind/source_review_id，不能靠猜测。
  {
    const reviewColumns = new Set(
      (db.prepare('PRAGMA table_info(reviews)').all() as Array<{ name: string }>).map(column => column.name),
    )
    const needsKindBackfill = !reviewColumns.has('kind')
    if (needsKindBackfill) {
      db.exec("ALTER TABLE reviews ADD COLUMN kind TEXT NOT NULL DEFAULT 'review'")
    }
    if (!reviewColumns.has('source_review_id')) {
      db.exec('ALTER TABLE reviews ADD COLUMN source_review_id INTEGER')
    }
    if (needsKindBackfill) {
      const legacyRows = db.prepare(`
        SELECT reviews.id AS id, contents.body AS body
        FROM reviews
        JOIN contents ON contents.id = reviews.content_id
      `).all() as Array<{ id: number; body: string }>
      const updateClassification = db.prepare(
        'UPDATE reviews SET kind = ?, source_review_id = ? WHERE id = ?',
      )
      for (const row of legacyRows) {
        const snapshot = parseHumanConfirmedReviewSnapshot(row.body)
        if (snapshot) {
          updateClassification.run('confirmation', snapshot.sourceReviewId, row.id)
        }
      }
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_reviews_source ON reviews(source_review_id)')
  }

  // Durable continuity facts were added to the existing summary projection so
  // older projects keep their legacy snapshots while new rows bind to a
  // finalized draft identity.
  const summaryColumns = new Set(
    (db.prepare('PRAGMA table_info(summary_snapshots)').all() as Array<{ name: string }>).map(column => column.name),
  )
  if (!summaryColumns.has('draft_id')) {
    db.exec(`
      ALTER TABLE summary_snapshots
      ADD COLUMN draft_id INTEGER DEFAULT NULL REFERENCES drafts(id) ON DELETE CASCADE
    `)
  }
  if (!summaryColumns.has('chapter_notes')) {
    db.exec("ALTER TABLE summary_snapshots ADD COLUMN chapter_notes TEXT NOT NULL DEFAULT ''")
  }
  if (!summaryColumns.has('continuity_facts')) {
    db.exec("ALTER TABLE summary_snapshots ADD COLUMN continuity_facts TEXT NOT NULL DEFAULT '[]'")
  }
  if (!summaryColumns.has('character_state_candidates')) {
    db.exec("ALTER TABLE summary_snapshots ADD COLUMN character_state_candidates TEXT NOT NULL DEFAULT '[]'")
  }
  if (!summaryColumns.has('source_finalization_id')) {
    db.exec("ALTER TABLE summary_snapshots ADD COLUMN source_finalization_id TEXT NOT NULL DEFAULT ''")
  }
  if (!summaryColumns.has('source_content_hash')) {
    db.exec("ALTER TABLE summary_snapshots ADD COLUMN source_content_hash TEXT NOT NULL DEFAULT ''")
  }
  if (!summaryColumns.has('projection_generation')) {
    db.exec('ALTER TABLE summary_snapshots ADD COLUMN projection_generation INTEGER NOT NULL DEFAULT 0')
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS continuity_projection_meta (
      id TEXT PRIMARY KEY CHECK (id = 'main'),
      generation INTEGER NOT NULL DEFAULT 0 CHECK (generation >= 0),
      stale_from_chapter INTEGER DEFAULT NULL CHECK (stale_from_chapter IS NULL OR stale_from_chapter > 0)
    );
    INSERT OR IGNORE INTO continuity_projection_meta (id) VALUES ('main');
  `)
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_summary_snapshots_draft
      ON summary_snapshots(draft_id) WHERE draft_id IS NOT NULL
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS consistency_exemptions (
      stable_fact_key TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0, 1))
    )
  `)

  // 角色事实继续存放于 characters；这里仅建立 revision、迁移与幂等元数据。
  // 旧角色图谱原文在首次打开时只归档，不自动解析或改写。
  ensureCharacterRosterSchema(db)

  // 兼容早期 #23 预览数据库：该表一旦已经存在，CREATE TABLE IF NOT EXISTS
  // 不会补列。正文快照必须留在 outbox，重试时不能再从可变 contents.body 回读。
  const outboxColumns = db.prepare('PRAGMA table_info(finalization_outbox)').all() as Array<{ name: string }>
  const addedContentSnapshotColumn = !outboxColumns.some(column => column.name === 'content_snapshot')
  if (addedContentSnapshotColumn) {
    db.exec(`
      ALTER TABLE finalization_outbox
      ADD COLUMN content_snapshot TEXT NOT NULL DEFAULT ''
    `)
    // 只在本次确实新增列时回填旧行。之后空正文也可能是合法冻结快照，绝不能在
    // 每次项目重开时又把它替换为可变 contents.body。
    db.exec(`
      UPDATE finalization_outbox
      SET content_snapshot = COALESCE((
        SELECT contents.body
        FROM drafts
        JOIN contents ON contents.id = drafts.content_id
        WHERE drafts.id = finalization_outbox.draft_id
      ), '')
      WHERE content_snapshot = ''
    `)
  }
  if (!outboxColumns.some(column => column.name === 'knowledge_document_id')) {
    db.exec(`
      ALTER TABLE finalization_outbox
      ADD COLUMN knowledge_document_id TEXT NOT NULL DEFAULT ''
    `)
  }

  const deletionColumns = new Set(
    (db.prepare('PRAGMA table_info(chapter_deletion_operations)').all() as Array<{ name: string }>)
      .map(column => column.name),
  )
  const addDeletionTextColumn = (column: string, defaultValue: string) => {
    if (deletionColumns.has(column)) return
    db.exec(`ALTER TABLE chapter_deletion_operations ADD COLUMN ${column} TEXT NOT NULL DEFAULT '${defaultValue}'`)
    deletionColumns.add(column)
  }
  addDeletionTextColumn('legacy_knowledge_authorization', 'not_required')
  addDeletionTextColumn('legacy_knowledge_authorized_at', '')

  // 旧项目把作者配置字段映射到架构字段，导致重开漂移。新列保持独立事实：
  // 大纲和世界设定可从旧显示来源无损继承；主角档案绝不复制 characters_arch，
  // 因为后者是结构化角色名单的派生投影。
  const projectCoreColumns = new Set(
    (db.prepare('PRAGMA table_info(project_core)').all() as Array<{ name: string }>).map(column => column.name),
  )
  const addProjectCoreTextColumn = (column: string, legacySource?: string) => {
    if (projectCoreColumns.has(column)) return
    db.exec(`ALTER TABLE project_core ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`)
    if (legacySource) db.exec(`UPDATE project_core SET ${column} = COALESCE(${legacySource}, '')`)
    projectCoreColumns.add(column)
  }
  addProjectCoreTextColumn('core_outline', 'synopsis')
  addProjectCoreTextColumn('world_setting', 'worldbuilding')
  addProjectCoreTextColumn('protagonist_profile')
  addProjectCoreTextColumn('plot_tree_snapshot')
  if (!projectCoreColumns.has('writing_language')) {
    db.exec("ALTER TABLE project_core ADD COLUMN writing_language TEXT NOT NULL DEFAULT 'zh-CN'")
    projectCoreColumns.add('writing_language')
  }
  if (!projectCoreColumns.has('creative_strategy')) {
    db.exec("ALTER TABLE project_core ADD COLUMN creative_strategy TEXT NOT NULL DEFAULT 'auto'")
    projectCoreColumns.add('creative_strategy')
  }
  if (!projectCoreColumns.has('narrative_thread_dormant_threshold')) {
    db.exec('ALTER TABLE project_core ADD COLUMN narrative_thread_dormant_threshold INTEGER NOT NULL DEFAULT 3')
    projectCoreColumns.add('narrative_thread_dormant_threshold')
  }
  if (!projectCoreColumns.has('needs_golden_finger')) {
    db.exec('ALTER TABLE project_core ADD COLUMN needs_golden_finger INTEGER NOT NULL DEFAULT 1')
    projectCoreColumns.add('needs_golden_finger')
  }

  const characterStateColumns = new Set(
    (db.prepare('PRAGMA table_info(characters)').all() as Array<{ name: string }>).map(column => column.name),
  )
  if (!characterStateColumns.has('cs_provenance')) {
    db.exec("ALTER TABLE characters ADD COLUMN cs_provenance TEXT NOT NULL DEFAULT '{}'")
  }
  if (!characterStateColumns.has('stance')) {
    db.exec("ALTER TABLE characters ADD COLUMN stance TEXT NOT NULL DEFAULT 'aligned'")
    db.exec("UPDATE characters SET stance = 'opposed' WHERE role = 'antagonist'")
    db.exec("UPDATE characters SET stance = 'aligned' WHERE role = 'protagonist'")
  }

  // 兼容旧库：将「无 currentState」的哨兵 0 迁移为 NULL（chapter 0 合法状态不受影响）
  try {
    db.prepare(`
      UPDATE characters SET cs_updated_at_chapter = NULL
      WHERE cs_updated_at_chapter = 0
        AND IFNULL(cs_location, '') = ''
        AND IFNULL(cs_power_level, '') = ''
        AND IFNULL(cs_physical_state, '') = ''
        AND IFNULL(cs_mental_state, '') = ''
        AND IFNULL(cs_key_items, '') = ''
        AND IFNULL(cs_recent_events, '') = ''
    `).run()
  } catch (error) {
    console.warn('[Vela DB] skipped cs_updated_at_chapter sentinel migration', error)
  }

  // 旧版领域收据表迁移到通用幂等表（幂等：旧表不存在时跳过）。
  migrateLegacyReceiptTables(db)
  // 幂等键只保留最近 90 天，项目打开时统一清理，避免再次只增不减。
  db.prepare("DELETE FROM idempotency_keys WHERE created_at < datetime('now', ?)")
    .run(`-${IDEMPOTENCY_RETENTION_DAYS} days`)

  migrateDraftUnitCounts(db)

  // 助手更新账本：资源修订、项目信息快照、本项目监听设置、会话投递游标。
  // 不复用 drafts 派生的 revisions 表。
  db.exec(`
    CREATE TABLE IF NOT EXISTS update_resource_revisions (
      resource_key TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
      changed_chapters TEXT NOT NULL DEFAULT '[]',
      deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0, 1)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS project_information_snapshots (
      revision INTEGER PRIMARY KEY CHECK(revision >= 1),
      fields_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS update_watch_settings (
      id TEXT PRIMARY KEY CHECK(id = 'main'),
      project_information INTEGER NOT NULL DEFAULT 1 CHECK(project_information IN (0, 1)),
      architecture INTEGER NOT NULL DEFAULT 0 CHECK(architecture IN (0, 1)),
      blueprint INTEGER NOT NULL DEFAULT 0 CHECK(blueprint IN (0, 1)),
      characters INTEGER NOT NULL DEFAULT 0 CHECK(characters IN (0, 1)),
      narrative_threads INTEGER NOT NULL DEFAULT 0 CHECK(narrative_threads IN (0, 1)),
      interface_state INTEGER NOT NULL DEFAULT 1 CHECK(interface_state IN (0, 1)),
      files_json TEXT NOT NULL DEFAULT '[]',
      agents_watch_seeded INTEGER NOT NULL DEFAULT 0 CHECK(agents_watch_seeded IN (0, 1))
    );
    INSERT OR IGNORE INTO update_watch_settings (id) VALUES ('main');
    CREATE TABLE IF NOT EXISTS update_conversation_cursors (
      conversation_id TEXT PRIMARY KEY,
      read_revisions_json TEXT NOT NULL DEFAULT '{}',
      notified_revisions_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  const watchColumns = db.prepare('PRAGMA table_info(update_watch_settings)').all() as Array<{ name: string }>
  if (!watchColumns.some(column => column.name === 'interface_state')) {
    db.exec('ALTER TABLE update_watch_settings ADD COLUMN interface_state INTEGER NOT NULL DEFAULT 1 CHECK(interface_state IN (0, 1))')
  }
  if (!watchColumns.some(column => column.name === 'agents_watch_seeded')) {
    db.exec('ALTER TABLE update_watch_settings ADD COLUMN agents_watch_seeded INTEGER NOT NULL DEFAULT 0 CHECK(agents_watch_seeded IN (0, 1))')
  }
}
