import type { NovelConfig } from '../../../shared/ipc-channels'
import { useI18n } from '../../i18n/use-i18n'
import { NOVEL_CONFIG_FIELD_IDS } from './novel-config-content'
import { hasFieldContent } from './novel-config-model'

function NavItem({
  active,
  filled,
  label,
  onClick,
  uiTarget,
}: {
  active: boolean
  filled: boolean
  label: string
  onClick: () => void
  uiTarget: string
}) {
  return (
    <button
      type="button"
      className={`novel-settings-nav-item${active ? ' active' : ''}`}
      data-ui-target={uiTarget}
      onClick={onClick}
    >
      <span className={`novel-settings-nav-dot${filled ? ' done' : ' pending'}`} aria-hidden="true" />
      {label}
    </button>
  )
}

export interface NovelConfigNavigationProps {
  config: NovelConfig
  goldenFingerEnabled: boolean
  activeSection: string
  onNavigate: (id: string) => void
}

/** 文档左侧的本页目录：点击平滑滚动到对应锚点。 */
export function NovelConfigNavigation({
  config,
  goldenFingerEnabled,
  activeSection,
  onNavigate,
}: NovelConfigNavigationProps) {
  const { text } = useI18n()

  return (
    <nav className="novel-settings-nav" aria-label={text('本页目录', 'On this page')}>
      <div className="novel-settings-nav-label">{text('本页', 'On this page')}</div>
      <NavItem
        active={activeSection === NOVEL_CONFIG_FIELD_IDS.coreOutline}
        filled={hasFieldContent(config.coreOutline)}
        label={text('核心大纲', 'Core outline')}
        uiTarget="novel-config.coreOutline"
        onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.coreOutline)}
      />
      <NavItem
        active={activeSection === NOVEL_CONFIG_FIELD_IDS.worldSetting}
        filled={hasFieldContent(config.worldSetting)}
        label={text('世界观与规则', 'World & rules')}
        uiTarget="novel-config.worldSetting"
        onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.worldSetting)}
      />
      {goldenFingerEnabled && (
        <NavItem
          active={activeSection === NOVEL_CONFIG_FIELD_IDS.goldenFinger}
          filled={hasFieldContent(config.goldenFinger)}
          label={text('金手指', 'Core hook')}
          uiTarget="novel-config.goldenFinger"
          onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.goldenFinger)}
        />
      )}
      <NavItem
        active={activeSection === NOVEL_CONFIG_FIELD_IDS.protagonistProfile}
        filled={hasFieldContent(config.protagonistProfile)}
        label={text('主角人设', 'Protagonist')}
        uiTarget="novel-config.protagonistProfile"
        onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.protagonistProfile)}
      />
      <NavItem
        active={activeSection === NOVEL_CONFIG_FIELD_IDS.globalGuidance}
        filled={hasFieldContent(config.globalGuidance)}
        label={text('写作要求', 'Writing rules')}
        uiTarget="novel-config.globalGuidance"
        onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.globalGuidance)}
      />
      <NavItem
        active={activeSection === NOVEL_CONFIG_FIELD_IDS.writingStyle}
        filled={hasFieldContent(config.writingStyle)}
        label={text('文风配置', 'Writing style')}
        uiTarget="novel-config.writingStyle"
        onClick={() => onNavigate(NOVEL_CONFIG_FIELD_IDS.writingStyle)}
      />
    </nav>
  )
}
