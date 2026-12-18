import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { NOVEL_CONFIG_FIELD_IDS, type ProseFieldKey } from './novel-config-content'
import { navigationSectionIds, resolveActiveSectionId } from './novel-config-model'

export interface NovelConfigViewState {
  editingField: ProseFieldKey | null
  setEditingField: Dispatch<SetStateAction<ProseFieldKey | null>>
  coordinatesOpen: boolean
  setCoordinatesOpen: Dispatch<SetStateAction<boolean>>
  activeSection: string
  setActiveSection: Dispatch<SetStateAction<string>>
  pageRef: RefObject<HTMLDivElement | null>
  scrollToSection: (id: string) => void
  handlePageScroll: () => void
  startEditing: (field: ProseFieldKey) => void
}

/**
 * 文档视图的本地 UI 状态：正在编辑/生成的字段、
 * 作品坐标面板开关、当前目录项以及滚动定位。
 */
export function useNovelConfigViewState(goldenFingerEnabled: boolean): NovelConfigViewState {
  const [editingField, setEditingField] = useState<ProseFieldKey | null>(null)
  const [coordinatesOpen, setCoordinatesOpen] = useState(false)
  const [activeSection, setActiveSection] = useState<string>(NOVEL_CONFIG_FIELD_IDS.coreOutline)
  const pageRef = useRef<HTMLDivElement>(null)

  const scrollToSection = useCallback((id: string) => {
    setActiveSection(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const handlePageScroll = () => {
    const container = pageRef.current
    if (!container) return
    const sectionIds = navigationSectionIds(goldenFingerEnabled)
    const sectionTops: Record<string, number | null> = {}
    for (const id of sectionIds) {
      const element = document.getElementById(id)
      sectionTops[id] = element ? element.getBoundingClientRect().top : null
    }
    const containerRect = container.getBoundingClientRect()
    setActiveSection(previous => {
      const next = resolveActiveSectionId({
        current: previous,
        sectionIds,
        sectionTops,
        containerTop: containerRect.top,
        scrollTop: container.scrollTop,
        clientHeight: container.clientHeight,
        scrollHeight: container.scrollHeight,
      })
      return previous === next ? previous : next
    })
  }

  const startEditing = (field: ProseFieldKey) => {
    setEditingField(field)
    setActiveSection(NOVEL_CONFIG_FIELD_IDS[field])
  }

  return {
    editingField,
    setEditingField,
    coordinatesOpen,
    setCoordinatesOpen,
    activeSection,
    setActiveSection,
    pageRef,
    scrollToSection,
    handlePageScroll,
    startEditing,
  }
}
