import { describe, expect, it } from 'vitest'

import { mergeProjectTabs, upsertRecentProject } from '../../../../src/shared/project-tabs'

const first = {
  name: '你还有这本事啊？',
  path: 'D:\\novel_document\\你还有这本事啊？',
  updatedAt: '2026-12-24T08:21:38.227Z',
}
const second = {
  name: '掌管仙宗差点被推翻',
  path: 'D:\\novel_document\\掌管仙宗差点被推翻',
  updatedAt: '2026-12-24T08:34:26.649Z',
}

describe('标题栏项目标签顺序', () => {
  it('已经排好的标签在切换项目后仍停在原来的位置', () => {
    const previous = mergeProjectTabs([first, second], [first, second], {
      name: first.name,
      path: first.path,
    })

    expect(mergeProjectTabs(previous, [second, first], {
      name: second.name,
      path: second.path,
    }).map(tab => tab.name)).toEqual([first.name, second.name])
  })

  it('当前项目还没进入最近列表时，也会出现在标签条上', () => {
    expect(mergeProjectTabs([], [first], {
      name: second.name,
      path: second.path,
    }).map(tab => tab.path)).toEqual([second.path])
  })

  it('关掉的标签即使还在最近列表里，也不会自己回到标题栏', () => {
    expect(mergeProjectTabs([first], [first, second], {
      name: first.name,
      path: first.path,
    }).map(tab => tab.path)).toEqual([first.path])
  })

  it('从最近列表移除且不是当前项目的书，会从标签条消失', () => {
    const previous = mergeProjectTabs([], [first, second], {
      name: first.name,
      path: first.path,
    })

    expect(mergeProjectTabs(previous, [first], {
      name: first.name,
      path: first.path,
    }).map(tab => tab.path)).toEqual([first.path])
  })

  it('打开成功后把这本书放到最近列表最前，并保留原来的写作快照', () => {
    const withSnapshot = {
      ...first,
      snapshot: {
        lastChapterNumber: 1,
        totalWords: 3201,
        finalizedChapters: 0,
      },
    }

    expect(upsertRecentProject([second, withSnapshot], {
      name: first.name,
      path: first.path,
      updatedAt: '2026-12-24T09:00:00.000Z',
    })).toEqual([
      {
        ...withSnapshot,
        updatedAt: '2026-12-24T09:00:00.000Z',
      },
      second,
    ])
  })
})
