/** Stable IDs for items inside an immutable review report body. */
export function reviewItemId(index: number): string {
  return `item-${index + 1}`
}

export function parseReviewItemIndex(itemId: string): number | null {
  const match = /^item-(\d+)$/u.exec(itemId.trim())
  if (!match) return null
  const index = Number(match[1]) - 1
  return Number.isInteger(index) && index >= 0 ? index : null
}
