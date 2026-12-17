/**
 * 内置提示词的结构元数据。
 *
 * 散文正文在 ./zh-CN/*.md 与 ./en-US/*.md；这里只保留形状：
 * 有哪些 key、接受哪些插值变量、以及 Builder 必须补齐的上下文变量。
 * 修改提示词内容请改 markdown，不要在 TypeScript 里写死文案。
 */

export interface BuiltinPromptStructure {
  readonly key: string
  /** 插值变量名 → 设置页展示给作者的说明。 */
  readonly variables: Readonly<Record<string, string>>
  /** 自定义正文删掉占位符后，Builder 仍必须追加的权威上下文变量。 */
  readonly requiredContextVariables?: readonly string[]
}

export const BUILTIN_PROMPT_STRUCTURES: readonly BuiltinPromptStructure[] = [
  {
    key: "assistant_writing_identity",
    variables: {
      "mode_instruction": "当前助手工作模式说明",
    },
  },
  {
    key: "generate_novel_config_field",
    variables: {
      "existing_config": "已有小说配置",
      "field_label": "要生成的字段",
      "field_requirements": "该字段的具体要求",
    },
    requiredContextVariables: ["existing_config"],
  },
  {
    key: "consistency_check",
    variables: {
      "chapter_content": "章节内容",
      "character_states": "角色状态",
      "global_summary": "上下文检索结果",
      "world_building": "世界观设定",
      "review_focus": "审稿维度侧重点（可选）",
    },
  },
  {
    key: "generate_chapter_notes",
    variables: {
      "chapter_content": "章节正文内容",
      "chapter_number": "章节编号",
      "chapter_title": "章节标题",
    },
  },
  {
    key: "update_character_cards",
    variables: {
      "chapter_content": "章节正文内容",
      "chapter_number": "章节编号",
      "existing_cards_json": "现有角色卡 JSON 数组（包含 name/role 等基础信息）",
    },
  },
  {
    key: "assistant_hard_rules",
    variables: {},
  },
  {
    key: "assistant_writing_work_rules",
    variables: {},
  },
  {
    key: "assistant_architect_identity",
    variables: {
      "mode_instruction": "当前助手工作模式说明",
    },
  },
  {
    key: "assistant_blueprint_identity",
    variables: {
      "mode_instruction": "当前助手工作模式说明",
    },
  },
  {
    key: "assistant_writer_identity",
    variables: {
      "mode_instruction": "当前助手工作模式说明",
    },
  },
  {
    key: "assistant_review_identity",
    variables: {
      "mode_instruction": "当前助手工作模式说明",
    },
  },
  {
    key: "assistant_architect_work_rules",
    variables: {},
  },
  {
    key: "assistant_blueprint_work_rules",
    variables: {},
  },
  {
    key: "assistant_writer_work_rules",
    variables: {},
  },
  {
    key: "assistant_review_work_rules",
    variables: {},
  },
]

/** 允许用户自定义编辑的模板 Key 列表（其余为系统模板，不可编辑） */
export const EDITABLE_PROMPT_KEYS: readonly string[] = [
  "generate_novel_config_field",
  "generate_chapter_notes",
  "update_character_cards",
]

/**
 * Built-in templates used by the runtime lifecycle. Every key in this
 * list must provide an English overlay; commands may not silently fall back to
 * the historical Chinese template for an English project.
 */
export const CORE_LOCALIZED_BUILTIN_PROMPT_KEYS: readonly string[] = [
  "generate_novel_config_field",
  "consistency_check",
  "generate_chapter_notes",
  "update_character_cards",
  "assistant_hard_rules",
  "assistant_writing_work_rules",
  "assistant_architect_identity",
  "assistant_blueprint_identity",
  "assistant_writer_identity",
  "assistant_review_identity",
  "assistant_architect_work_rules",
  "assistant_blueprint_work_rules",
  "assistant_writer_work_rules",
  "assistant_review_work_rules",
]

const CORE_LOCALIZED_BUILTIN_PROMPT_KEY_SET = new Set<string>(CORE_LOCALIZED_BUILTIN_PROMPT_KEYS)

export type CoreLocalizedBuiltinPromptKey = typeof CORE_LOCALIZED_BUILTIN_PROMPT_KEYS[number]

export function isCoreLocalizedBuiltinPromptKey(key: string): key is CoreLocalizedBuiltinPromptKey {
  return CORE_LOCALIZED_BUILTIN_PROMPT_KEY_SET.has(key)
}
