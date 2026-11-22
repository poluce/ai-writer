export interface ArchFile {
  key: string
  fileName: string
  label: string
  iconName: string
  desc: string
}

/**
 * 故事架构（前提概要 / 环境 / 角色图谱）的三个子文件。
 * 情节已独立为「故事大纲」页面，不再属于故事架构组。
 */
export const ARCH_FILES: ArchFile[] = [
  { key: 'premise', fileName: 'premise.md', label: '前提概要', iconName: 'target', desc: 'Logline、核心冲突、金手指定位' },
  { key: 'worldbuilding', fileName: 'worldbuilding.md', label: '环境', iconName: 'globe', desc: '核心规则、阶层断层、深层危机' },
  { key: 'characters', fileName: 'characters.md', label: '角色图谱', iconName: 'users', desc: '角色名单的只读投影：角色弧光、关系网、矛盾交织' },
]
