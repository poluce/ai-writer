import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { NOVEL_CONFIG_FIELD_IDS, type ProseFieldKey } from './novel-config-content'
import { navigationSectionIds, resolveActiveSectionId, resolveScopeSectionId } from './novel-config-model'

const SECTION_SCROLL_MARGIN = 0
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 2500
const PROGRAMMATIC_SCROLL_SETTLE_PX = 2

export interface NovelConfigViewState {
  editingField: ProseFieldKey | null
  setEditingField: Dispatch<SetStateAction<ProseFieldKey | null>>
  coordinatesOpen: boolean
  setCoordinatesOpen: Dispatch<SetStateAction<boolean>>
  activeSection: string
  setActiveSection: Dispatch<SetStateAction<string>>
  scopeSection: string
  documentRef: RefObject<HTMLDivElement | null>
  scrollToSection: (id: string) => void
  handleDocumentScroll: () => void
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
  const [scopeSection, setScopeSection] = useState<string>(NOVEL_CONFIG_FIELD_IDS.coreOutline)
  const documentRef = useRef<HTMLDivElement>(null)
  const programmaticSectionRef = useRef<string | null>(null)
  const unlockTimerRef = useRef<number | null>(null)
  const detachScrollLockRef = useRef<(() => void) | null>(null)

  const clearProgrammaticLock = useCallback(() => {
    programmaticSectionRef.current = null
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current)
      unlockTimerRef.current = null
    }
    detachScrollLockRef.current?.()
    detachScrollLockRef.current = null
  }, [])

  const syncActiveSectionFromScroll = useCallback(() => {
    const container = documentRef.current
    if (!container) return
    const lockedSection = programmaticSectionRef.current
    const sectionIds = navigationSectionIds(goldenFingerEnabled)
    const sectionTops: Record<string, number | null> = {}
    for (const id of sectionIds) {
      const element = document.getElementById(id)
      sectionTops[id] = element ? element.getBoundingClientRect().top : null
    }
    const containerRect = container.getBoundingClientRect()
    const scrollInput = {
      sectionIds,
      sectionTops,
      containerTop: containerRect.top,
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      scrollHeight: container.scrollHeight,
    }
    if (lockedSection) {
      setScopeSection(previous => previous === lockedSection ? previous : lockedSection)
      setActiveSection(previous => previous === lockedSection ? previous : lockedSection)
      return
    }
    setScopeSection(previous => {
      const next = resolveScopeSectionId({ current: previous, ...scrollInput })
      return previous === next ? previous : next
    })
    setActiveSection(previous => {
      const next = resolveActiveSectionId({ current: previous, ...scrollInput })
      return previous === next ? previous : next
    })
  }, [goldenFingerEnabled])

  const scrollToSection = useCallback((id: string) => {
    setActiveSection(id)
    setScopeSection(id)
    const container = documentRef.current
    const element = document.getElementById(id)
    if (!container || !element) return

    clearProgrammaticLock()

    const nextTop = Math.max(
      0,
      container.scrollTop
        + element.getBoundingClientRect().top
        - container.getBoundingClientRect().top
        - SECTION_SCROLL_MARGIN,
    )
    const alreadyThere = Math.abs(container.scrollTop - nextTop) < 2
    if (alreadyThere) {
      container.scrollTo({ top: nextTop, behavior: 'auto' })
      return
    }

    programmaticSectionRef.current = id
    const startedAt = Date.now()
    const finishProgrammaticScroll = () => {
      if (programmaticSectionRef.current !== id) return
      const settled = Math.abs(container.scrollTop - nextTop) <= PROGRAMMATIC_SCROLL_SETTLE_PX
      if (!settled && Date.now() - startedAt < PROGRAMMATIC_SCROLL_FALLBACK_MS) return
      clearProgrammaticLock()
      setScopeSection(id)
      setActiveSection(id)
    }
    const releaseOnUserScroll = () => {
      if (programmaticSectionRef.current === id) clearProgrammaticLock()
    }
    const waitUntilSettled = () => {
      if (programmaticSectionRef.current !== id) return
      const settled = Math.abs(container.scrollTop - nextTop) <= PROGRAMMATIC_SCROLL_SETTLE_PX
      if (settled || Date.now() - startedAt >= PROGRAMMATIC_SCROLL_FALLBACK_MS) {
        finishProgrammaticScroll()
        return
      }
      unlockTimerRef.current = window.setTimeout(waitUntilSettled, 50)
    }
    container.addEventListener('scrollend', finishProgrammaticScroll)
    container.addEventListener('wheel', releaseOnUserScroll, { passive: true })
    container.addEventListener('touchstart', releaseOnUserScroll, { passive: true })
    detachScrollLockRef.current = () => {
      container.removeEventListener('scrollend', finishProgrammaticScroll)
      container.removeEventListener('wheel', releaseOnUserScroll)
      container.removeEventListener('touchstart', releaseOnUserScroll)
    }

    container.scrollTo({ top: nextTop, behavior: 'smooth' })
    unlockTimerRef.current = window.setTimeout(waitUntilSettled, 50)
  }, [clearProgrammaticLock])

  const handleDocumentScroll = () => {
    syncActiveSectionFromScroll()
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
    scopeSection,
    documentRef,
    scrollToSection,
    handleDocumentScroll,
    startEditing,
  }
}
