import { describe, expect, it } from 'vitest'

import { BUILTIN_PROMPTS, getBuiltinPromptTemplate } from '../../../../src/services/prompt-templates'
import {
  CORE_LOCALIZED_BUILTIN_PROMPT_KEYS,
  EN_US_BUILTIN_PROMPTS,
} from '../../../../src/services/prompt-language'

const REQUIRED_CORE_KEYS = [
  'consistency_check',
  'generate_chapter_notes',
  'update_character_cards',
  'assistant_hard_rules',
  'assistant_writing_work_rules',
  'assistant_architect_identity',
  'assistant_blueprint_identity',
  'assistant_writer_identity',
  'assistant_review_identity',
  'assistant_architect_work_rules',
  'assistant_blueprint_work_rules',
  'assistant_writer_work_rules',
  'assistant_review_work_rules',
] as const

function placeholders(value: string): string[] {
  return [...new Set(
    [...value.matchAll(/\{\{([a-z0-9_]+)\}\}/giu)].map(match => match[1]!),
  )].sort()
}

describe('core model prompt language contract', () => {
  it('enumerates every runtime built-in and requires an English overlay', () => {
    expect(CORE_LOCALIZED_BUILTIN_PROMPT_KEYS).toEqual(REQUIRED_CORE_KEYS)
    const builtinKeys = new Set(BUILTIN_PROMPTS.map(template => template.key))

    for (const key of CORE_LOCALIZED_BUILTIN_PROMPT_KEYS) {
      expect(builtinKeys.has(key), `${key} must remain a registered built-in prompt`).toBe(true)
      expect(
        Object.hasOwn(EN_US_BUILTIN_PROMPTS, key),
        `${key} must not silently fall back to Chinese for an English project`,
      ).toBe(true)
    }
  })

  it.each(REQUIRED_CORE_KEYS)('preserves the %s variable contract across zh-CN and en-US', (key) => {
    const zhCN = getBuiltinPromptTemplate(key, 'zh-CN')
    const enUS = getBuiltinPromptTemplate(key, 'en-US')

    expect(zhCN).toBeDefined()
    expect(enUS).toBeDefined()
    if ((zhCN?.systemRole ?? '').trim() || (enUS?.systemRole ?? '').trim()) {
      expect(enUS?.systemRole).not.toBe(zhCN?.systemRole)
    }
    if ((zhCN?.content ?? '') === (enUS?.content ?? '')) {
      // 身份模块的正文只有占位符；真正的双语内容在 systemRole 里。
      expect((zhCN?.content ?? '').replace(/\{\{[a-z0-9_]+\}\}/giu, '').trim()).toBe('')
    } else {
      expect(enUS?.content).not.toBe(zhCN?.content)
    }
    expect(`${enUS?.systemRole ?? ''}\n${enUS?.content ?? ''}\n${enUS?.systemSuffix ?? ''}`)
      .not.toMatch(/[\u3400-\u9fff]/u)
    expect(placeholders(`${enUS?.content ?? ''}\n${enUS?.systemSuffix ?? ''}`)).toEqual(
      placeholders(`${zhCN?.content ?? ''}\n${zhCN?.systemSuffix ?? ''}`),
    )
  })
})
