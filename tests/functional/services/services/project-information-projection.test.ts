import { describe, expect, it } from 'vitest'

import {
  isProjectInformationProjectionPath,
  projectInformationProjectionFileName,
  stripProjectInformationProjectionNote,
} from '../../../../src/shared/project-information-projection'
import {
  isExcludedWatchPath,
  projectRelativeWatchPath,
} from '../../../../src/shared/project-update-watch'

describe('项目信息只读投影路径', () => {
  it('按写作语言返回固定文件名，并识别项目根下的中英文投影文件', () => {
    expect(projectInformationProjectionFileName('zh-CN')).toBe('项目信息.md')
    expect(projectInformationProjectionFileName('en-US')).toBe('Project Information.md')
    expect(isProjectInformationProjectionPath('C:\\novels\\demo', 'C:\\novels\\demo\\项目信息.md')).toBe(true)
    expect(isProjectInformationProjectionPath('C:/novels/demo', 'C:/novels/demo/Project Information.md')).toBe(true)
    expect(isProjectInformationProjectionPath('C:\\novels\\demo', 'C:\\novels\\demo\\笔记.txt')).toBe(false)
  })

  it('监听列表排除内部目录和项目信息投影', () => {
    expect(projectRelativeWatchPath('C:\\novels\\demo', 'C:\\novels\\demo\\笔记.txt')).toBe('笔记.txt')
    expect(isExcludedWatchPath('.vela\\vela.db')).toBe(true)
    expect(isExcludedWatchPath('项目信息.md')).toBe(true)
    expect(isExcludedWatchPath('笔记.txt')).toBe(false)
  })

  it('显示旧投影文件时去掉开头的只读说明', () => {
    expect(stripProjectInformationProjectionNote(
      '这是只读投影，供打开查看。修改请到《作品设定》。不要直接改这个文件。\n\n## 当前项目信息\n',
    )).toBe('## 当前项目信息\n')
  })
})
