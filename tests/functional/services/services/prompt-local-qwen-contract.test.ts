import { describe, expect, it } from 'vitest'

import { BUILTIN_PROMPTS, EDITABLE_PROMPT_KEYS, getBuiltinPromptTemplate, getPromptTemplate } from '../../../../src/services/prompt-templates'

const expectedPromptVariables: Record<string, string[]> = {
  assistant_writing_identity: ['mode_instruction'],
  consistency_check: ['chapter_content', 'character_states', 'global_summary', 'world_building', 'review_focus'],
  generate_chapter_notes: ['chapter_content', 'chapter_number', 'chapter_title'],
  update_character_cards: ['chapter_content', 'chapter_number', 'existing_cards_json'],
  assistant_hard_rules: [],
  assistant_writing_work_rules: [],
  assistant_architect_identity: ['mode_instruction'],
  assistant_blueprint_identity: ['mode_instruction'],
  assistant_writer_identity: ['mode_instruction'],
  assistant_review_identity: ['mode_instruction'],
  assistant_architect_work_rules: [],
  assistant_blueprint_work_rules: [],
  assistant_writer_work_rules: [],
  assistant_review_work_rules: [],
}

const expectedJsonFields: Record<string, string[]> = {
  consistency_check: ['items', 'category', 'severity', 'quote', 'description', 'summary'],
  update_character_cards: [
    'updates',
    'newCharacters',
    'currentState',
    'location',
    'powerLevel',
    'physicalState',
    'mentalState',
    'keyItems',
    'recentEvents',
    'updatedAtChapter',
  ],
}

const promptText = (key: string) => {
  const template = getPromptTemplate(key)
  expect(template, `missing prompt template: ${key}`).toBeTruthy()
  return [template?.systemRole, template?.content, template?.systemSuffix].filter(Boolean).join('\n')
}

describe('built-in model-neutral prompt contract', () => {
  it('drops templates that no runtime path consumes and hides offline-only ones from editors', () => {
    const builtinKeys = BUILTIN_PROMPTS.map((template) => template.key)
    const retiredKeys = [
      'edit_selected_text',
      'chapter_blueprint',
      'extract_initial_characters',
      'generate_global_config',
      'premise',
      'character_dynamics',
      'world_building',
      'synopsis',
      'chapter_blueprint_chunk',
      'first_chapter_draft',
      'next_chapter_draft',
      'refine_chapter',
      'refine_from_review',
    ]
    for (const key of retiredKeys) {
      expect(builtinKeys, `${key} must not be registered without a production consumer`).not.toContain(key)
      expect(EDITABLE_PROMPT_KEYS, `${key} must not stay editable`).not.toContain(key)
    }
    // consistency_check 只服务离线续写校准脚本，不再向用户暴露编辑入口
    expect(builtinKeys).toContain('consistency_check')
    expect(EDITABLE_PROMPT_KEYS).not.toContain('consistency_check')
  })

  it('keeps system roles free of overclaiming slogan identities', () => {
    for (const template of BUILTIN_PROMPTS) {
      expect(template.systemRole ?? '', `${template.key} system role`).not.toMatch(/顶尖|白金|爆款|大神/)
    }
  })

  it('keeps every built-in system role model-neutral and focused on fiction work', () => {
    for (const template of BUILTIN_PROMPTS) {
      const role = (template.systemRole ?? '').trim()
      // 规则模块（硬规则 / 工作规范）没有角色段落，不参与角色措辞约束。
      if (!role) continue
      expect(role, `${template.key} must not bind to one provider or prestige identity`).not.toMatch(/Qwen|量化模型|GPT|Claude|DeepSeek|Grok|顶尖|白金|大神|accomplished|top[- ]|web-fiction/i)
      expect(role, `${template.key} should stay focused on writing or structure`).toMatch(/小说|网文|章节|角色|正文|设定|审稿|风格|结构|JSON/)

      const englishRole = getBuiltinPromptTemplate(template.key, 'en-US')?.systemRole ?? ''
      expect(englishRole, `${template.key} English role`).not.toMatch(/Qwen|quantiz|GPT|Claude|DeepSeek|Grok|accomplished|top[- ]|web-fiction/i)
    }
  })

  it('preserves all built-in prompt keys and variable contracts', () => {
    expect(BUILTIN_PROMPTS.map((template) => template.key)).toEqual(Object.keys(expectedPromptVariables))

    for (const template of BUILTIN_PROMPTS) {
      expect(Object.keys(template.variables), `${template.key} variables`).toEqual(expectedPromptVariables[template.key])
    }
  })

  it('preserves JSON output field contracts for structured prompts', () => {
    for (const [key, fields] of Object.entries(expectedJsonFields)) {
      const text = promptText(key)
      for (const field of fields) {
        expect(text, `${key} should preserve JSON field ${field}`).toContain(field)
      }
    }
  })
})
