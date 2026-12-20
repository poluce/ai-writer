import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { NOVEL_CONFIG_FIELD_KEYS } from '../../../../../src/shared/novel-config-fields'

function source(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
}

describe('novel config field order', () => {
  it('renders story setting sections in the same order used to find the next empty field', () => {
    const document = source('src/components/editor/novel-config/NovelConfigDocument.tsx')
    const discipline = source('src/components/editor/novel-config/NovelConfigDisciplineSection.tsx')
    const renderedOrder = [...`${document}\n${discipline}`.matchAll(/onAskAssistant\('(\w+)'\)/g)]
      .map(match => match[1])

    expect(renderedOrder).toEqual([...NOVEL_CONFIG_FIELD_KEYS])
  })
})
