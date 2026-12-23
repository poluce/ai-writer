const INVALID_NAME = /[\\/:*?"<>|]/

export function projectFileNameError(name: string): 'empty' | 'hidden' | 'invalid' | null {
  const trimmed = name.trim()
  if (!trimmed) return 'empty'
  if (trimmed === '.' || trimmed === '..' || trimmed.startsWith('.')) return 'hidden'
  if (INVALID_NAME.test(trimmed) || trimmed.endsWith('.') || trimmed.endsWith(' ')) return 'invalid'
  return null
}

export function joinProjectPath(parentPath: string, name: string): string {
  const separator = parentPath.includes('\\') ? '\\' : '/'
  return `${parentPath.replace(/[\\/]+$/, '')}${separator}${name.trim()}`
}
