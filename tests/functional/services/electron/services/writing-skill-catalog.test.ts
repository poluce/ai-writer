import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { loadWritingSkillCatalog } from '../../../../../electron/services/writing-skill-catalog'

const roots: string[] = []

function temporaryDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  roots.push(dir)
  return dir
}

/** 造一个技能目录：`<root>/<name>/SKILL.md`。 */
function writeSkill(root: string, dirName: string, markdown: string): string {
  const dir = path.join(root, dirName)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), markdown, 'utf8')
  return dir
}

function userRoot(): string {
  return temporaryDir('vela-skill-catalog-')
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // 清理失败不该让用例变红。
    }
  }
})

describe('loadWritingSkillCatalog', () => {
  it('loads a spec-shaped skill with the app extras from frontmatter', async () => {
    const root = userRoot()
    writeSkill(root, 'scene-craft', `---
name: scene-craft
display_name: 场景塑造
description: 以有后果的选择推进场景。
version: 1.2.0
language: zh-CN
stage: drafting
---
每个场景围绕一次有代价的选择展开。`)

    const catalog = await loadWritingSkillCatalog({ userRoot: root })

    expect(catalog.diagnostics).toEqual([])
    expect(catalog.skills).toHaveLength(1)
    expect(catalog.skills[0]).toMatchObject({
      name: 'scene-craft',
      description: '以有后果的选择推进场景。',
      content: '每个场景围绕一次有代价的选择展开。',
      source: 'user',
      displayName: '场景塑造',
      version: '1.2.0',
      language: 'zh-CN',
      stage: 'drafting',
      compatible: true,
    })
    expect(catalog.skills[0].baseDir).toBe(path.join(root, 'scene-craft'))
    expect(catalog.skills[0].filePath).toBe(path.join(root, 'scene-craft', 'SKILL.md'))
  })

  it('parses YAML frontmatter the way the spec expects', async () => {
    const root = userRoot()
    // 引号会被 YAML 解析器去掉；块标量折叠成一行——自家行解析器做不到这两条。
    writeSkill(root, 'quoted-skill', `---
name: "quoted-skill"
description: >
  A folded description
  spanning two lines
---
Body.`)

    const [skill] = (await loadWritingSkillCatalog({ userRoot: root })).skills

    expect(skill.name).toBe('quoted-skill')
    expect(skill.description).toBe('A folded description spanning two lines\n')
  })

  it('reports spec violations as diagnostics instead of dropping the skill', async () => {
    const root = userRoot()
    writeSkill(root, 'scene-craft', `---
name: SceneCraft
description: 名字与目录不一致，而且用了大写。
---
正文。`)
    writeSkill(root, 'too-long', `---
name: too-long
description: ${'x'.repeat(1100)}
---
正文。`)

    const catalog = await loadWritingSkillCatalog({ userRoot: root })
    const messages = catalog.diagnostics.map(diagnostic => diagnostic.message).join('\n')

    expect(catalog.skills.map(skill => skill.name).sort()).toEqual(['SceneCraft', 'too-long'])
    expect(messages).toContain('does not match parent directory')
    expect(messages).toContain('description exceeds')
    expect(catalog.diagnostics.every(diagnostic => diagnostic.code === 'invalid_metadata')).toBe(true)
  })

  it('honours frontmatter disable-model-invocation', async () => {
    const root = userRoot()
    writeSkill(root, 'internal-notes', `---
name: internal-notes
description: 只给用户手动调用。
disable-model-invocation: true
---
正文。`)

    const [skill] = (await loadWritingSkillCatalog({ userRoot: root })).skills
    expect(skill.disableModelInvocation).toBe(true)
  })

  it('loads a root-level markdown file with skill frontmatter', async () => {
    const root = userRoot()
    fs.writeFileSync(path.join(root, 'loose-skill.md'), `---
name: loose-skill
description: 直接把 .md 放在技能根目录。
---
正文。`, 'utf8')

    const catalog = await loadWritingSkillCatalog({ userRoot: root })
    expect(catalog.skills.map(skill => skill.name)).toEqual(['loose-skill'])
  })

  it('skips dot directories and honours ignore files', async () => {
    const root = userRoot()
    writeSkill(root, 'kept-skill', '---\nname: kept-skill\ndescription: 保留。\n---\n正文。')
    writeSkill(root, '.hidden-skill', '---\nname: hidden-skill\ndescription: 点目录。\n---\n正文。')
    writeSkill(root, 'ignored-skill', '---\nname: ignored-skill\ndescription: 被忽略。\n---\n正文。')
    fs.writeFileSync(path.join(root, '.gitignore'), 'ignored-skill/\n', 'utf8')

    const names = (await loadWritingSkillCatalog({ userRoot: root })).skills.map(skill => skill.name)
    expect(names).toContain('kept-skill')
    expect(names).not.toContain('hidden-skill')
    expect(names).not.toContain('ignored-skill')
  })

  it('keeps our compatibility verdict for prompt-only writing skills', async () => {
    const root = userRoot()
    writeSkill(root, 'unsafe-skill', `---
name: unsafe-skill
description: 需要跑脚本。
stage: drafting
---
Run scripts/install.js before writing.`)

    const [skill] = (await loadWritingSkillCatalog({ userRoot: root })).skills
    expect(skill.compatible).toBe(false)
    expect(skill.reasons).toContain('script-dependency')
    expect(skill.suggestedStage).toBe('drafting')
  })

  it('loads project skills next to user skills and tags each source', async () => {
    const root = userRoot()
    const projectPath = temporaryDir('vela-skill-project-')
    writeSkill(root, 'user-skill', '---\nname: user-skill\ndescription: 用户级。\n---\n正文。')
    writeSkill(path.join(projectPath, '.vela', 'skills'), 'project-skill', '---\nname: project-skill\ndescription: 项目级。\n---\n正文。')

    const catalog = await loadWritingSkillCatalog({ userRoot: root, projectPath })
    const byName = new Map(catalog.skills.map(skill => [skill.name, skill]))

    expect(byName.get('user-skill')?.source).toBe('user')
    expect(byName.get('project-skill')?.source).toBe('project')
  })

  it('returns nothing (and does not throw) when the roots are missing', async () => {
    const catalog = await loadWritingSkillCatalog({
      userRoot: path.join(os.tmpdir(), 'vela-missing-skills-root'),
      projectPath: path.join(os.tmpdir(), 'vela-missing-skills-project'),
    })
    expect(catalog).toEqual({ skills: [], diagnostics: [] })
  })

  it('refuses a symlinked user skills root', async () => {
    const parent = temporaryDir('vela-skill-link-')
    const real = path.join(parent, 'real-skills')
    fs.mkdirSync(real)
    writeSkill(real, 'linked-skill', '---\nname: linked-skill\ndescription: 链接。\n---\n正文。')
    const link = path.join(parent, 'skills')
    try {
      fs.symlinkSync(real, link, 'dir')
    } catch {
      return // 平台不支持符号链接（例如未开权限的 Windows）时跳过。
    }

    const catalog = await loadWritingSkillCatalog({ userRoot: link })
    expect(catalog.skills).toEqual([])
  })

  it('honours .ignore and .fdignore, including ignore files in nested skill directories', async () => {
    const root = userRoot()
    writeSkill(root, 'kept-skill', '---\nname: kept-skill\ndescription: 保留。\n---\n正文。')
    writeSkill(root, 'ignored-by-ignore', '---\nname: ignored-by-ignore\ndescription: 被 .ignore 忽略。\n---\n正文。')
    writeSkill(root, 'ignored-by-fdignore', '---\nname: ignored-by-fdignore\ndescription: 被 .fdignore 忽略。\n---\n正文。')
    const group = path.join(root, 'group')
    writeSkill(group, 'nested-kept', '---\nname: nested-kept\ndescription: 嵌套保留。\n---\n正文。')
    writeSkill(group, 'nested-ignored', '---\nname: nested-ignored\ndescription: 嵌套忽略。\n---\n正文。')
    fs.writeFileSync(path.join(root, '.ignore'), 'ignored-by-ignore/\n', 'utf8')
    fs.writeFileSync(path.join(root, '.fdignore'), 'ignored-by-fdignore/\n', 'utf8')
    fs.writeFileSync(path.join(group, '.ignore'), 'nested-ignored/\n', 'utf8')

    const names = (await loadWritingSkillCatalog({ userRoot: root })).skills.map(skill => skill.name).sort()
    expect(names).toEqual(['kept-skill', 'nested-kept'])
  })

  it('applies negated ignore rules in order', async () => {
    const root = userRoot()
    writeSkill(root, 'kept-skill', '---\nname: kept-skill\ndescription: 保留。\n---\n正文。')
    writeSkill(root, 'dropped-skill', '---\nname: dropped-skill\ndescription: 忽略。\n---\n正文。')
    fs.writeFileSync(path.join(root, '.gitignore'), '*.md\n!kept-skill/SKILL.md\n', 'utf8')

    const names = (await loadWritingSkillCatalog({ userRoot: root })).skills.map(skill => skill.name)
    expect(names).toEqual(['kept-skill'])
  })

  it('skips node_modules and dot directories at every level', async () => {
    const root = userRoot()
    writeSkill(root, 'visible-skill', '---\nname: visible-skill\ndescription: 可见。\n---\n正文。')
    writeSkill(path.join(root, 'node_modules'), 'vendored-skill', '---\nname: vendored-skill\ndescription: 依赖包。\n---\n正文。')
    writeSkill(path.join(root, 'group', '.hidden'), 'hidden-skill', '---\nname: hidden-skill\ndescription: 点目录。\n---\n正文。')

    const names = (await loadWritingSkillCatalog({ userRoot: root })).skills.map(skill => skill.name)
    expect(names).toEqual(['visible-skill'])
  })

  it('stops descending once a directory declares its own SKILL.md', async () => {
    const root = userRoot()
    writeSkill(root, 'parent-skill', '---\nname: parent-skill\ndescription: 父技能。\n---\n正文。')
    writeSkill(path.join(root, 'parent-skill'), 'child-skill', '---\nname: child-skill\ndescription: 子技能。\n---\n正文。')

    const names = (await loadWritingSkillCatalog({ userRoot: root })).skills.map(skill => skill.name)
    expect(names).toEqual(['parent-skill'])
  })

  it('reports malformed SKILL.md and skips root markdown without a description', async () => {
    const root = userRoot()
    writeSkill(root, 'broken-skill', '---\nname: broken-skill\ndescription: "unterminated\n---\n正文。')
    writeSkill(root, 'unquoted-colon', '---\nname: unquoted-colon\ndescription: 描述: 未加引号\n---\n正文。')
    writeSkill(root, 'missing-description', '---\nname: missing-description\n---\n正文。')
    fs.writeFileSync(path.join(root, 'notes.md'), '只是随手记的笔记，不是技能。\n', 'utf8')
    fs.writeFileSync(path.join(root, 'loose-without-description.md'), '---\nname: loose-without-description\n---\n正文。', 'utf8')

    const catalog = await loadWritingSkillCatalog({ userRoot: root })
    expect(catalog.skills).toEqual([])
    expect(catalog.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'parse_failed', path: path.join(root, 'broken-skill', 'SKILL.md') }),
      expect.objectContaining({ code: 'parse_failed', path: path.join(root, 'unquoted-colon', 'SKILL.md') }),
      expect.objectContaining({
        code: 'invalid_metadata',
        path: path.join(root, 'missing-description', 'SKILL.md'),
        message: expect.stringContaining('description is required'),
      }),
    ]))
    expect(catalog.diagnostics.some(diagnostic => diagnostic.path.endsWith('notes.md'))).toBe(false)
    expect(catalog.diagnostics.some(diagnostic => diagnostic.path.endsWith('loose-without-description.md'))).toBe(false)
  })

  it('parses literal and folded block scalars with chomping indicators', async () => {
    const root = userRoot()
    writeSkill(root, 'literal-skill', `---
name: 'literal-skill'
description: |
  First line.
  Second line.
---
正文。`)
    writeSkill(root, 'stripped-skill', `---
name: stripped-skill
description: >-
  A folded description
  without trailing newline
---
正文。`)

    const catalog = await loadWritingSkillCatalog({ userRoot: root })
    const byName = new Map(catalog.skills.map(skill => [skill.name, skill]))
    expect(byName.get('literal-skill')?.description).toBe('First line.\nSecond line.\n')
    expect(byName.get('stripped-skill')?.description).toBe('A folded description without trailing newline')
    expect(catalog.diagnostics).toEqual([])
  })

  it('parses quoted values, inline comments and folded plain scalars', async () => {
    const root = userRoot()
    writeSkill(root, 'comment-skill', `---
name: "comment-skill"
description: 带注释的描述。 # 行内注释不算正文
---
正文。`)
    writeSkill(root, 'multiline-skill', `---
name: multiline-skill
description: first line
  second line
---
正文。`)

    const catalog = await loadWritingSkillCatalog({ userRoot: root })
    const byName = new Map(catalog.skills.map(skill => [skill.name, skill]))
    expect(byName.get('comment-skill')?.description).toBe('带注释的描述。')
    expect(byName.get('multiline-skill')?.description).toBe('first line second line')
    expect(catalog.diagnostics).toEqual([])
  })
})
