import { describe, expect, it } from 'vitest'

import {
  deriveRosterStatus,
  type RosterStatusMeta,
} from '../../../../../../electron/repositories/character-roster/roster-status'
import {
  hashRosterText,
  rosterFactHash,
} from '../../../../../../electron/repositories/character-roster/roster-projection'
import { entry, state } from './roster-fixtures'

function meta(
  migrationState: RosterStatusMeta['migration_state'],
  overrides: Partial<RosterStatusMeta> = {},
): RosterStatusMeta {
  return {
    migration_state: migrationState,
    legacy_markdown: '',
    projection_hash: '',
    fact_hash: '',
    ...overrides,
  }
}

describe('character roster status classification', () => {
  it('classifies an empty project as empty only when every stored surface is blank', () => {
    expect(deriveRosterStatus(meta('empty'), [], '', '')).toBe('empty')
    expect(deriveRosterStatus(meta('empty', { legacy_markdown: '  \n' }), [], '', '  ')).toBe('empty')
    expect(deriveRosterStatus(meta('empty'), [entry('已有角色')], '', '')).toBe('inconsistent')
    expect(deriveRosterStatus(meta('empty', { legacy_markdown: '旧图谱' }), [], '', '')).toBe('inconsistent')
    expect(deriveRosterStatus(meta('empty'), [], '', '旧投影')).toBe('inconsistent')
  })

  it('always treats preserved legacy cards as inconsistent until explicitly adopted', () => {
    const entries = [entry('手工主角')]
    const rendered = '# 角色图谱'
    expect(deriveRosterStatus(meta('legacy_cards_preserved'), entries, rendered, rendered)).toBe('inconsistent')
    expect(deriveRosterStatus(meta('legacy_cards_preserved'), [], '', '')).toBe('inconsistent')
  })

  it('requires legacy repair only for a zero-card pending legacy Markdown graph', () => {
    expect(deriveRosterStatus(meta('legacy_markdown_pending', { legacy_markdown: '旧图谱' }), [], '', ''))
      .toBe('legacy_repair_required')
    expect(deriveRosterStatus(meta('legacy_markdown_pending', { legacy_markdown: '   ' }), [], '', ''))
      .toBe('inconsistent')
    expect(deriveRosterStatus(
      meta('legacy_markdown_pending', { legacy_markdown: '旧图谱' }),
      [entry('已有角色')],
      '',
      '',
    )).toBe('inconsistent')
  })

  it('角色卡和库内投影都还在，只是展示标签变了时，仍判定为可继续使用', () => {
    const entries = [entry('林舟'), entry('苏绾')]
    const storedProjection = '# 角色图谱\n\n## 反派：林舟'
    const rendered = '# 角色图谱\n\n## 对立：林舟'
    const readyMeta = meta('ready', {
      projection_hash: hashRosterText(storedProjection),
      fact_hash: rosterFactHash(entries),
    })

    expect(deriveRosterStatus(readyMeta, entries, rendered, storedProjection)).toBe('ready')
  })

  it('trusts ready metadata only while projection, full fact hash and stored projection all agree', () => {
    const entries = [
      entry('林舟', { currentState: state({ location: '港口', updatedAtChapter: 2 }) }),
      entry('苏绾'),
    ]
    const rendered = '# 角色图谱\n\n## 主角：林舟'
    const readyMeta = meta('ready', {
      projection_hash: hashRosterText(rendered),
      fact_hash: rosterFactHash(entries),
    })

    expect(deriveRosterStatus(readyMeta, entries, rendered, rendered)).toBe('ready')
    expect(deriveRosterStatus(readyMeta, [...entries].reverse(), rendered, rendered)).toBe('ready')
    expect(deriveRosterStatus({ ...readyMeta, legacy_markdown: '历史迁移证据' }, entries, rendered, rendered))
      .toBe('ready')

    expect(deriveRosterStatus(
      { ...readyMeta, projection_hash: hashRosterText('旧语言投影') },
      entries,
      rendered,
      rendered,
    )).toBe('inconsistent')
    expect(deriveRosterStatus(
      { ...readyMeta, fact_hash: rosterFactHash([entry('苏绾')]) },
      entries,
      rendered,
      rendered,
    )).toBe('inconsistent')
    expect(deriveRosterStatus(
      readyMeta,
      [{ ...entries[0]!, currentState: state({ location: '别处', updatedAtChapter: 2 }) }, entries[1]!],
      rendered,
      rendered,
    )).toBe('inconsistent')
    expect(deriveRosterStatus(readyMeta, entries, rendered, '旧投影')).toBe('inconsistent')
    expect(deriveRosterStatus(readyMeta, [...entries, entry('顾临')], rendered, rendered))
      .toBe('inconsistent')
  })

  it('classifies a ready metadata row with no facts as empty once hashes match', () => {
    const emptyReady = meta('ready', {
      projection_hash: hashRosterText(''),
      fact_hash: rosterFactHash([]),
    })
    expect(deriveRosterStatus(emptyReady, [], '', '')).toBe('empty')
    expect(deriveRosterStatus(emptyReady, [entry('新角色')], '', '')).toBe('inconsistent')
    expect(deriveRosterStatus(emptyReady, [], '由新角色生成的投影', '')).toBe('inconsistent')
  })
})
