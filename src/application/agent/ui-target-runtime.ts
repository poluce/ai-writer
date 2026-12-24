import { EditorView } from '@codemirror/view'

import {
  draftParagraphSelector,
  uiTargetSelector,
  DRAFT_EDITOR_TARGET_ATTR,
} from '../../shared/ui-targets'
import { splitDraftParagraphs } from '../../shared/draft-paragraphs'

const WAIT_MS = 2500

function hasDom(): boolean {
  return typeof document !== 'undefined'
}

export function findUiTargetElement(targetId: string): HTMLElement | null {
  if (!hasDom()) return null
  const node = document.querySelector(uiTargetSelector(targetId))
  return node instanceof HTMLElement ? node : null
}

export function findDraftParagraphElement(paragraphIndex: number): HTMLElement | null {
  if (!hasDom()) return null
  const node = document.querySelector(draftParagraphSelector(paragraphIndex))
  return node instanceof HTMLElement ? node : null
}

export async function waitForElement(
  finder: () => HTMLElement | null,
  timeoutMs = WAIT_MS,
): Promise<HTMLElement | null> {
  if (!hasDom()) return finder()
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const found = finder()
    if (found) return found
    await new Promise<void>(resolve => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
      else setTimeout(resolve, 16)
    })
  }
  return finder()
}

export async function waitForUiTarget(targetId: string, timeoutMs = WAIT_MS): Promise<HTMLElement | null> {
  return waitForElement(() => findUiTargetElement(targetId), timeoutMs)
}

export function clickUiTarget(targetId: string): boolean {
  const element = findUiTargetElement(targetId)
  if (!element) return false
  element.click()
  return true
}

export function scrollElementIntoView(element: HTMLElement): void {
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function findDraftEditorView(): EditorView | null {
  if (!hasDom()) return null
  const host = document.querySelector(`[${DRAFT_EDITOR_TARGET_ATTR}]`)
  if (!(host instanceof HTMLElement)) return null
  return EditorView.findFromDOM(host)
}

export async function revealDraftParagraph(paragraphIndex: number, lineNumber: number): Promise<HTMLElement | null> {
  const view = findDraftEditorView()
  if (view) {
    const line = view.state.doc.line(Math.min(Math.max(lineNumber, 1), view.state.doc.lines))
    view.dispatch({
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    })
  }
  const element = await waitForElement(() => findDraftParagraphElement(paragraphIndex))
  if (element) scrollElementIntoView(element)
  return element
}

export function readOpenDraftContent(): string | null {
  const view = findDraftEditorView()
  if (view) return view.state.doc.toString()
  return null
}

export function draftParagraphLineNumber(content: string, paragraphIndex: number): number | null {
  return splitDraftParagraphs(content).find(item => item.index === paragraphIndex)?.lineNumber ?? null
}
