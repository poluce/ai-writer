export function placeAnnotationNote(
  target: { top: number; left: number; width: number; height: number },
  noteSize: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number } {
  const gap = 10
  const pad = 8
  const candidates = [
    { top: target.top, left: target.left + target.width + gap },
    { top: target.top, left: target.left - noteSize.width - gap },
    { top: target.top + target.height + gap, left: target.left },
    { top: target.top - noteSize.height - gap, left: target.left },
  ]
  for (const candidate of candidates) {
    const fitsHorizontally = candidate.left >= pad && candidate.left + noteSize.width <= viewport.width - pad
    const fitsVertically = candidate.top >= pad && candidate.top + noteSize.height <= viewport.height - pad
    if (fitsHorizontally && fitsVertically) return candidate
  }
  return {
    top: Math.min(Math.max(pad, target.top), Math.max(pad, viewport.height - noteSize.height - pad)),
    left: Math.min(Math.max(pad, target.left + target.width + gap), Math.max(pad, viewport.width - noteSize.width - pad)),
  }
}

export function rectsOverlap(
  a: { top: number; left: number; width: number; height: number },
  b: { top: number; left: number; width: number; height: number },
): boolean {
  return a.left < b.left + b.width
    && a.left + a.width > b.left
    && a.top < b.top + b.height
    && a.top + a.height > b.top
}
