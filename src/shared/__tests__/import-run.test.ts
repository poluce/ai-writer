import { describe, expect, it } from 'vitest'

import { expectedImportRunEffectKey } from '../import-run'

describe('import-run effect key bindings', () => {
  it('binds the author finalized batch receipt to author-commit/done', () => {
    expect(expectedImportRunEffectKey('author-finalized-batch', 'author-commit', 'done'))
      .toBe('author-finalized-batch')
  })

  it('rejects mismatched stages or batch ids', () => {
    expect(expectedImportRunEffectKey('author-finalized-batch', 'author-publish', 'done')).toBeNull()
    expect(expectedImportRunEffectKey('author-finalized-batch', 'author-commit', 'other')).toBeNull()
  })
})
