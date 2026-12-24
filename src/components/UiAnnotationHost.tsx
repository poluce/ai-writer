import { useEffect, useState } from 'react'

import { draftParagraphSelector, uiTargetSelector } from '../shared/ui-targets'
import { useUiAnnotationStore, type UiAnnotation } from '../stores/ui-annotation-store'
import { placeAnnotationNote } from '../shared/ui-annotation-placement'
import {
  UiAnnotationOverlay,
  type UiAnnotationOverlayItem,
} from './ui/UiAnnotationOverlay'

const NOTE_WIDTH = 240
const NOTE_HEIGHT = 72

function anchorSelector(annotation: UiAnnotation): string {
  if (annotation.anchor.kind === 'ui-target') return uiTargetSelector(annotation.anchor.targetId)
  return draftParagraphSelector(annotation.anchor.paragraphIndex)
}

function measureItems(annotations: readonly UiAnnotation[]): UiAnnotationOverlayItem[] {
  if (typeof document === 'undefined') return []
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  return annotations.flatMap((annotation) => {
    const element = document.querySelector(anchorSelector(annotation))
    if (!(element instanceof HTMLElement)) return []
    const rect = element.getBoundingClientRect()
    const targetRect = {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    }
    const noteRect = placeAnnotationNote(
      targetRect,
      { width: NOTE_WIDTH, height: NOTE_HEIGHT },
      viewport,
    )
    return [{
      id: annotation.id,
      note: annotation.note,
      targetRect,
      noteRect,
    }]
  })
}

/** 把标注状态接到根节点覆盖层，并在滚动、缩放、布局变化后重新对齐。 */
export function UiAnnotationHost() {
  const annotations = useUiAnnotationStore(s => s.annotations)
  const dismiss = useUiAnnotationStore(s => s.dismiss)
  const clear = useUiAnnotationStore(s => s.clear)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const bump = () => setTick(value => value + 1)
    window.addEventListener('scroll', bump, true)
    window.addEventListener('resize', bump)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(bump) : null
    observer?.observe(document.documentElement)
    const mutation = new MutationObserver(bump)
    mutation.observe(document.body, { subtree: true, childList: true, attributes: true })
    return () => {
      window.removeEventListener('scroll', bump, true)
      window.removeEventListener('resize', bump)
      observer?.disconnect()
      mutation.disconnect()
    }
  }, [])

  const items = measureItems(annotations)
  void tick

  return (
    <UiAnnotationOverlay
      items={items}
      onDismiss={dismiss}
      onDismissAll={clear}
    />
  )
}
