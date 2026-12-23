import fs from 'node:fs'
import path from 'node:path'

function filePath(projectRoot: string, fileName: string): string {
  return path.join(projectRoot, fileName)
}

function readIfExists(target: string): string | null {
  try {
    if (!fs.existsSync(target)) return null
    return fs.readFileSync(target, 'utf8')
  } catch {
    return null
  }
}

/**
 * 把旧文件名迁到当前写作语言的文件名。
 * 目标已有正文时保留目标；目标为空且旧文件有正文时沿用旧文件内容。
 */
export function ensureNamedProjectFile(
  projectRoot: string,
  canonicalName: string,
  knownNames: readonly string[],
): boolean {
  const target = filePath(projectRoot, canonicalName)
  const aliases = knownNames.filter((name) => name !== canonicalName)
  const existingCanonical = readIfExists(target)

  if (existingCanonical !== null) {
    if (existingCanonical.trim().length === 0) {
      for (const alias of aliases) {
        const aliasPath = filePath(projectRoot, alias)
        const aliasText = readIfExists(aliasPath)
        if (aliasText === null) continue
        if (aliasText.trim().length > 0) {
          fs.writeFileSync(target, aliasText, 'utf8')
        }
        fs.unlinkSync(aliasPath)
      }
    } else {
      for (const alias of aliases) {
        const aliasPath = filePath(projectRoot, alias)
        const aliasText = readIfExists(aliasPath)
        if (aliasText === null) continue
        if (aliasText === existingCanonical) fs.unlinkSync(aliasPath)
      }
    }
    return true
  }

  for (const alias of aliases) {
    const aliasPath = filePath(projectRoot, alias)
    if (!fs.existsSync(aliasPath)) continue
    fs.renameSync(aliasPath, target)
    for (const leftover of aliases) {
      const leftoverPath = filePath(projectRoot, leftover)
      if (leftover !== alias && fs.existsSync(leftoverPath)) {
        const leftoverText = readIfExists(leftoverPath)
        const canonicalText = readIfExists(target)
        if (leftoverText !== null && leftoverText === canonicalText) fs.unlinkSync(leftoverPath)
      }
    }
    return true
  }

  fs.writeFileSync(target, '', 'utf8')
  return true
}

/** 先读当前写作语言的文件，没有时再读旧名或其他语言文件名。 */
export function readNamedProjectFile(
  projectRoot: string,
  canonicalName: string,
  knownNames: readonly string[],
): string {
  const names = [canonicalName, ...knownNames.filter((name) => name !== canonicalName)]
  for (const name of names) {
    const text = readIfExists(filePath(projectRoot, name))
    if (text !== null) return text
  }
  return ''
}
