export type AuthoritativeChapterSequenceStatus = 'empty' | 'continuous' | 'invalid'

export interface AuthoritativeChapterSequence {
  status: AuthoritativeChapterSequenceStatus
  lastChapterNumber: number
  nextChapterNumber?: number
  firstGapChapterNumber?: number
  duplicateChapterNumbers: number[]
  authorityFingerprint: string
}
