import type { CharacterRole } from '../../shared/character-role'
import type { CharacterStance } from '../../shared/character-stance'
import { isOpposedToProtagonist } from '../../shared/character-stance'

export interface LinearCastMember {
  name: string
  role: CharacterRole
  stance: CharacterStance
}

export function splitLinearCastByStance(cast: readonly LinearCastMember[]): {
  opposed: LinearCastMember[]
  aligned: LinearCastMember[]
} {
  const opposed: LinearCastMember[] = []
  const aligned: LinearCastMember[] = []
  for (const person of cast) {
    if (isOpposedToProtagonist(person.role, person.stance)) opposed.push(person)
    else aligned.push(person)
  }
  return { opposed, aligned }
}

export interface LinearChapterSource {
  chapterNumber: number
  finalized: boolean
  blueprintCharacters: readonly string[]
  finalizedContent?: string
}

export interface LinearChapterSegment {
  chapterNumber: number
  written: boolean
  source: 'finalized' | 'blueprint' | 'empty'
  cast: LinearCastMember[]
}

export interface CharacterChapterLinearModel {
  lastWrittenChapter: number
  nodes: number[]
  segments: LinearChapterSegment[]
  unappeared: LinearCastMember[]
}

function rosterIndex(people: readonly LinearCastMember[]): Map<string, LinearCastMember> {
  return new Map(people.map(person => [person.name, person]))
}

function uniqueKnownCast(
  names: readonly string[],
  roster: Map<string, LinearCastMember>,
): LinearCastMember[] {
  const seen = new Set<string>()
  const cast: LinearCastMember[] = []
  for (const raw of names) {
    const name = raw.trim()
    const person = roster.get(name)
    if (!person || seen.has(name)) continue
    seen.add(name)
    cast.push(person)
  }
  return cast
}

function namesInFinalizedContent(
  content: string,
  people: readonly LinearCastMember[],
): string[] {
  return people
    .filter(person => person.name && content.includes(person.name))
    .map(person => person.name)
}

export function buildCharacterChapterLinearModel(
  people: readonly LinearCastMember[],
  chapters: readonly LinearChapterSource[],
): CharacterChapterLinearModel {
  const roster = rosterIndex(people)
  const byChapter = new Map<number, LinearChapterSource>()
  for (const chapter of chapters) {
    if (chapter.chapterNumber < 1) continue
    byChapter.set(chapter.chapterNumber, chapter)
  }

  const writtenNumbers = [...byChapter.keys()].sort((left, right) => left - right)
  const lastWrittenChapter = writtenNumbers[writtenNumbers.length - 1] ?? 0
  const nodes = lastWrittenChapter > 0
    ? Array.from({ length: lastWrittenChapter + 1 }, (_, index) => index + 1)
    : []

  const appeared = new Set<string>()
  const segments: LinearChapterSegment[] = []
  for (let chapterNumber = 1; chapterNumber <= lastWrittenChapter; chapterNumber += 1) {
    const chapter = byChapter.get(chapterNumber)
    if (!chapter) {
      segments.push({
        chapterNumber,
        written: false,
        source: 'empty',
        cast: [],
      })
      continue
    }

    let names: string[] = []
    let source: LinearChapterSegment['source'] = 'blueprint'
    if (chapter.finalized && chapter.finalizedContent) {
      names = namesInFinalizedContent(chapter.finalizedContent, people)
      source = 'finalized'
      if (names.length === 0) {
        names = [...chapter.blueprintCharacters]
        source = 'blueprint'
      }
    } else {
      names = [...chapter.blueprintCharacters]
    }

    const cast = uniqueKnownCast(names, roster)
    for (const person of cast) appeared.add(person.name)
    segments.push({
      chapterNumber,
      written: true,
      source,
      cast,
    })
  }

  return {
    lastWrittenChapter,
    nodes,
    segments,
    unappeared: people.filter(person => !appeared.has(person.name)),
  }
}
