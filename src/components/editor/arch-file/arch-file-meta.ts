import { CORE_FIELD_MAP, parseCoreField } from '../../../services/vela-protocol'

export type ArchStepKey = 'premise' | 'characters' | 'worldbuilding' | 'synopsis'

/** 情节大纲已拆为独立页面，不再参与故事架构的批量生成。 */
export const ARCHITECTURE_STEP_KEYS = ['premise', 'worldbuilding', 'characters'] as const

export const ARCH_META: Record<ArchStepKey, {
  iconName: string
  label: string
  labelEn: string
  desc: string
  descEn: string
}> = {
  premise: { iconName: 'target', label: '前提概要', labelEn: 'Premise', desc: '一句话前提、核心冲突、金手指定位', descEn: 'Logline, central conflict, and story hook' },
  characters: { iconName: 'users', label: '人物', labelEn: 'Characters', desc: '人物格局', descEn: 'Cast overview' },
  worldbuilding: { iconName: 'globe', label: '环境', labelEn: 'Setting', desc: '核心规则、阶层断层、深层危机', descEn: 'Core rules, social divides, and deeper crises' },
  synopsis: { iconName: 'map', label: '情节', labelEn: 'Plot', desc: '三幕式情节骨架', descEn: 'Three-act story structure' },
}

export function detectArchStepKey(filePath: string): ArchStepKey | null {
  const field = parseCoreField(filePath)
  const coreKey = Object.keys(CORE_FIELD_MAP).find(key => CORE_FIELD_MAP[key] === field)
  if (coreKey) return coreKey as ArchStepKey
  if (filePath.endsWith('premise.md')) return 'premise'
  if (filePath.endsWith('characters.md')) return 'characters'
  if (filePath.endsWith('worldbuilding.md')) return 'worldbuilding'
  if (filePath.endsWith('synopsis.md')) return 'synopsis'
  return null
}
