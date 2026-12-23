import { describe, expect, it } from 'vitest'

import { joinProjectPath, projectFileNameError } from '../../../../../../src/shared/project-file-name'

describe('project file names', () => {
  it('rejects empty, hidden, and path-like names', () => {
    expect(projectFileNameError('')).toBe('empty')
    expect(projectFileNameError('   ')).toBe('empty')
    expect(projectFileNameError('.vela')).toBe('hidden')
    expect(projectFileNameError('notes/ch1.md')).toBe('invalid')
    expect(projectFileNameError('notes\\ch1.md')).toBe('invalid')
  })

  it('accepts ordinary file and folder names and joins them under the parent path', () => {
    expect(projectFileNameError('考据.md')).toBeNull()
    expect(projectFileNameError('参考资料')).toBeNull()
    expect(joinProjectPath('C:\\novels\\book', '考据.md')).toBe('C:\\novels\\book\\考据.md')
  })
})
