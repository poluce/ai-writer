import { create } from 'zustand'

export type UiAnnotationAnchor =
  | { kind: 'ui-target'; targetId: string }
  | { kind: 'draft-paragraph'; chapterNumber: number; paragraphIndex: number }

export interface UiAnnotation {
  id: string
  anchor: UiAnnotationAnchor
  note: string
}

interface UiAnnotationState {
  annotations: UiAnnotation[]
  show: (annotation: Omit<UiAnnotation, 'id'> & { id?: string }) => string
  dismiss: (id: string) => void
  clear: () => void
}

let annotationSeq = 0

export const useUiAnnotationStore = create<UiAnnotationState>()(set => ({
  annotations: [],
  show: (annotation) => {
    const id = annotation.id ?? `ui-annotation-${++annotationSeq}`
    set(state => ({
      annotations: [
        ...state.annotations.filter(item => item.id !== id),
        { id, anchor: annotation.anchor, note: annotation.note },
      ],
    }))
    return id
  },
  dismiss: (id) => set(state => ({
    annotations: state.annotations.filter(item => item.id !== id),
  })),
  clear: () => set({ annotations: [] }),
}))
