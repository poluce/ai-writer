import {
  CHARACTER_KNOWLEDGE_STATES,
  StoryKnowledgeRepository,
  type CharacterKnowledgeState,
} from '../../../../repositories/story-knowledge-repository'
import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import type { ManageCharactersParams } from '../schema'

function stateLabel(state: CharacterKnowledgeState, isEn: boolean): string {
  if (state === 'knows') return isEn ? 'knows' : '知道'
  if (state === 'suspects') return isEn ? 'suspects' : '怀疑'
  if (state === 'unaware') return isEn ? 'unaware' : '不知道'
  return isEn ? 'misinformed' : '误信'
}

export function handleReadKnowledge(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): ManageCharactersResult {
  const { text, isEn } = context
  const characterName = (params.character_name || params.name || '').trim()
  const factKey = params.fact_key?.trim()
  const rows = StoryKnowledgeRepository.listKnowledge({
    characterName: characterName || undefined,
    factKey: factKey || undefined,
  })
  const facts = StoryKnowledgeRepository.listFacts().filter(fact => !factKey || fact.factKey === factKey)

  if (rows.length === 0 && facts.length === 0) {
    return textResult(
      text(
        `知情矩阵查询结果为空${characterName ? `（角色：${characterName}）` : ''}${factKey ? `（事实：${factKey}）` : ''}。可用 update_knowledge 登记谁知道哪条事实；不传 character_name 和 fact_key 可查看全图。`,
        `Knowledge query returned no records${characterName ? ` for ${characterName}` : ''}${factKey ? ` / ${factKey}` : ''}. Use update_knowledge to record who knows a fact; omit character_name and fact_key to see the full matrix.`,
      ),
      { total: 0, facts: [], knowledge: [] },
    )
  }

  const characters = [...new Set(rows.map(row => row.characterName))]
  const lines = [
    text('### 知情矩阵', '### Knowledge matrix'),
    ...facts.map(fact => text(`- 事实 ${fact.factKey}：${fact.summary}`, `- Fact ${fact.factKey}: ${fact.summary}`)),
  ]
  if (facts.length > 0 && characters.length > 0) {
    lines.push('')
    lines.push(text('| 事实 | ' + characters.join(' | ') + ' |', '| Fact | ' + characters.join(' | ') + ' |'))
    lines.push('| ' + ['---', ...characters.map(() => '---')].join(' | ') + ' |')
    for (const fact of facts) {
      const cells = characters.map(name => {
        const row = rows.find(item => item.factKey === fact.factKey && item.characterName === name)
        if (!row) return text('未登记', 'unrecorded')
        const first = row.firstChapterNumber ? text(`最早第${row.firstChapterNumber}章`, `first ch.${row.firstChapterNumber}`) : ''
        return `${stateLabel(row.state, isEn)}${first ? ` · ${first}` : ''}`
      })
      lines.push(`| ${fact.factKey} | ${cells.join(' | ')} |`)
    }
  }
  if (rows.length > 0) {
    lines.push('')
    lines.push(text('角色状态：', 'Character states:'))
    for (const row of rows) {
      const chapter = row.chapterNumber ? text(` · 第${row.chapterNumber}章`, ` · ch.${row.chapterNumber}`) : ''
      const first = row.firstChapterNumber ? text(` · 最早第${row.firstChapterNumber}章`, ` · first ch.${row.firstChapterNumber}`) : ''
      lines.push(text(
        `- ${row.characterName} / ${row.factKey}：${stateLabel(row.state, isEn)}${chapter}${first}${row.evidence ? ` · 证据「${row.evidence}」` : ''}`,
        `- ${row.characterName} / ${row.factKey}: ${stateLabel(row.state, isEn)}${chapter}${first}${row.evidence ? ` · evidence "${row.evidence}"` : ''}`,
      ))
    }
  }

  return textResult(lines.join('\n'), { total: rows.length, facts, knowledge: rows })
}

export function handleUpdateKnowledge(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): ManageCharactersResult {
  const { text, isEn } = context
  const characterName = (params.character_name || params.name || '').trim()
  const factKey = params.fact_key?.trim() ?? ''
  const state = params.knowledge_state
  if (!characterName || !factKey || !state || !CHARACTER_KNOWLEDGE_STATES.includes(state)) {
    const missing = [
      !characterName ? 'character_name' : '',
      !factKey ? 'fact_key' : '',
      !state ? 'knowledge_state' : '',
    ].filter(Boolean)
    throw new Error(text(
      missing.length > 0
        ? `update_knowledge 缺少 ${missing.join('、')}。`
        : `update_knowledge 的 knowledge_state「${String(state)}」无效，只能是 knows、suspects、unaware 或 misinformed。`,
      missing.length > 0
        ? `update_knowledge is missing ${missing.join(', ')}.`
        : `update_knowledge knowledge_state "${String(state)}" is invalid; use knows, suspects, unaware, or misinformed.`,
    ))
  }

  const saved = StoryKnowledgeRepository.upsertKnowledge({
    characterName,
    factKey,
    factSummary: params.fact_summary,
    state,
    chapterNumber: params.chapter_number ?? null,
    draftId: params.draft_id ?? null,
    evidence: params.knowledge_evidence,
    note: params.knowledge_note,
  })

  return textResult(
    text(
      `已记录知情状态：${saved.characterName} 对「${saved.factSummary}」为${stateLabel(saved.state, isEn)}。`,
      `Recorded knowledge: ${saved.characterName} ${stateLabel(saved.state, isEn)} "${saved.factSummary}".`,
    ),
    { knowledge: saved },
  )
}
