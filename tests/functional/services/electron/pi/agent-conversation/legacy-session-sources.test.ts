import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PiSessionFileHeader } from '../../../../../../electron/pi/agent-session-store'
import {
  LegacySessionScanner,
  isRemovableLegacySource,
  sortLegacyCandidates,
  type LegacyFileCandidate,
} from '../../../../../../electron/pi/agent-conversation/legacy-session-sources'

const roots: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const sessionsRoot = path.resolve(os.tmpdir(), 'vela-legacy-root', 'project', '.vela', 'agent-sessions')

function candidate(filePath: string, modifiedAt: number, id = 'conv-1'): LegacyFileCandidate {
  const header: PiSessionFileHeader = { id, format: 'legacy-v4', createdAt: 1, modifiedAt }
  return { filePath, header }
}

describe('sortLegacyCandidates', () => {
  it('puts flat files first, then newest modifiedAt, then filePath ascending', () => {
    const nestedRoot = path.join(sessionsRoot, '--cwd--')
    const flat = candidate(path.join(sessionsRoot, 'flat.jsonl'), 100)
    const older = candidate(path.join(nestedRoot, 'older.jsonl'), 500)
    const newer = candidate(path.join(nestedRoot, 'newer.jsonl'), 900)
    const tieB = candidate(path.join(nestedRoot, 'tie-b.jsonl'), 700)
    const tieA = candidate(path.join(nestedRoot, 'tie-a.jsonl'), 700)

    const input = [older, tieB, newer, flat, tieA]
    const sorted = sortLegacyCandidates(input, sessionsRoot)
    expect(sorted.map(item => path.basename(item.filePath))).toEqual([
      'flat.jsonl',
      'newer.jsonl',
      'tie-a.jsonl',
      'tie-b.jsonl',
      'older.jsonl',
    ])
    // 不修改入参数组。
    expect(input.map(item => path.basename(item.filePath))).toEqual([
      'older.jsonl',
      'tie-b.jsonl',
      'newer.jsonl',
      'flat.jsonl',
      'tie-a.jsonl',
    ])
    expect(sorted[0]).toBe(flat)
  })

  it('treats a trailing separator or dot segment in sessionsRoot as the same flat root', () => {
    const nested = candidate(path.join(sessionsRoot, '--cwd--', 'nested.jsonl'), 999)
    const flat = candidate(path.join(sessionsRoot, 'flat.jsonl'), 1)
    for (const rootVariant of [`${sessionsRoot}${path.sep}`, path.join(sessionsRoot, '.')]) {
      expect(sortLegacyCandidates([nested, flat], rootVariant).map(item => path.basename(item.filePath)))
        .toEqual(['flat.jsonl', 'nested.jsonl'])
    }
  })

  it('returns a new empty array for no candidates', () => {
    const input: LegacyFileCandidate[] = []
    const sorted = sortLegacyCandidates(input, sessionsRoot)
    expect(sorted).toEqual([])
    expect(sorted).not.toBe(input)
  })
})

describe('isRemovableLegacySource', () => {
  it('accepts jsonl files strictly inside the sessions root, case-insensitively', () => {
    expect(isRemovableLegacySource(path.join(sessionsRoot, 'flat.jsonl'), sessionsRoot)).toBe(true)
    expect(isRemovableLegacySource(path.join(sessionsRoot, '--cwd--', 'nested.jsonl'), sessionsRoot)).toBe(true)
    expect(isRemovableLegacySource(path.join(sessionsRoot, '--cwd--', 'NESTED.JSONL'), sessionsRoot)).toBe(true)
    expect(isRemovableLegacySource(path.join(sessionsRoot, 'sub', 'dir', 'Mixed.JsonL'), sessionsRoot)).toBe(true)
  })

  it('refuses the root itself, non-jsonl files and any path outside the sessions root', () => {
    expect(isRemovableLegacySource(sessionsRoot, sessionsRoot)).toBe(false)
    expect(isRemovableLegacySource(path.join(sessionsRoot, 'keep.txt'), sessionsRoot)).toBe(false)
    expect(isRemovableLegacySource(path.join(sessionsRoot, 'notes.jsonl.bak'), sessionsRoot)).toBe(false)
    expect(isRemovableLegacySource(path.join(sessionsRoot, '..', 'escape.jsonl'), sessionsRoot)).toBe(false)
    expect(isRemovableLegacySource(path.join(path.dirname(sessionsRoot), 'agent-sessions-evil', 'x.jsonl'), sessionsRoot))
      .toBe(false)
    expect(isRemovableLegacySource(path.join(path.dirname(sessionsRoot), 'other.jsonl'), sessionsRoot)).toBe(false)
    // 与旧实现一致：文件名以 `..` 开头的根内文件也按越界候选拒绝。
    expect(isRemovableLegacySource(path.join(sessionsRoot, '..notes.jsonl'), sessionsRoot)).toBe(false)
  })
})

describe('LegacySessionScanner.removeSources', () => {
  it('deletes removable legacy files but leaves outside or non-jsonl paths untouched', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-legacy-sources-'))
    roots.push(root)
    const projectSessionsRoot = path.join(root, '.vela', 'agent-sessions')
    const nested = path.join(projectSessionsRoot, '--cwd--', 'nested.jsonl')
    const flat = path.join(projectSessionsRoot, 'flat.jsonl')
    const nonJsonl = path.join(projectSessionsRoot, 'keep.txt')
    const outside = path.join(root, 'outside.jsonl')
    fs.mkdirSync(path.dirname(nested), { recursive: true })
    for (const file of [nested, flat, nonJsonl, outside]) fs.writeFileSync(file, 'x', 'utf8')

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const scanner = new LegacySessionScanner(projectSessionsRoot)
    await scanner.removeSources([nested, nonJsonl, outside, flat], 'conv-1')

    expect(fs.existsSync(nested)).toBe(false)
    expect(fs.existsSync(flat)).toBe(false)
    expect(fs.existsSync(nonJsonl)).toBe(true)
    expect(fs.existsSync(outside)).toBe(true)
    // 两条被拒绝的路径各记录一次失败事件。
    expect(errorSpy).toHaveBeenCalledTimes(2)
  })

  it('uses the same ordering and containment rules as the exported pure helpers', () => {
    const scanner = new LegacySessionScanner(sessionsRoot)
    const nested = candidate(path.join(sessionsRoot, '--cwd--', 'n.jsonl'), 20)
    const flat = candidate(path.join(sessionsRoot, 'flat.jsonl'), 10)
    expect(scanner.isRemovableSource(path.join(sessionsRoot, 'x.jsonl'))).toBe(true)
    expect(scanner.isRemovableSource(path.join(path.dirname(sessionsRoot), 'x.jsonl'))).toBe(false)
    expect(scanner.sortCandidates([nested, flat]).map(item => path.basename(item.filePath)))
      .toEqual(['flat.jsonl', 'n.jsonl'])
  })
})
