import { describe, expect, it } from 'vitest'

import { SETTINGS_NAV_GROUPS, SETTINGS_SECTIONS } from '../../../../../src/components/settings/SettingsPage'

describe('settings appearance navigation seam', () => {
  it('exposes Appearance alongside the existing settings areas', () => {
    const appearance = SETTINGS_SECTIONS.find((section) => section.id === 'appearance')

    expect(appearance).toMatchObject({
      id: 'appearance',
      label: '外观',
      labelEn: 'Appearance',
    })
  })

  it('exposes Presets alongside the existing settings areas', () => {
    const presets = SETTINGS_SECTIONS.find((section) => section.id === 'presets')

    expect(presets).toMatchObject({
      id: 'presets',
      label: '预设',
      labelEn: 'Presets',
    })
  })

  it('groups every settings section exactly once in the page navigation', () => {
    const grouped = SETTINGS_NAV_GROUPS.flatMap((group) => group.sections)

    expect(grouped).toHaveLength(SETTINGS_SECTIONS.length)
    expect(new Set(grouped)).toEqual(new Set(SETTINGS_SECTIONS.map((section) => section.id)))
    expect(SETTINGS_NAV_GROUPS.map((group) => group.label)).toEqual([
      '使用偏好',
      '模型与生成',
      '助手与工具',
      '网络与关于',
    ])
  })
})
