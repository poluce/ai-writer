import { useEffect, useRef, useState } from 'react'

import type { CharacterRole } from '../../shared/character-role'
import { getCharacterRoleLabels } from '../../shared/character-role'
import { getCharacterStanceLabels, isOpposedToProtagonist } from '../../shared/character-stance'
import { useI18n } from '../i18n/use-i18n'
import {
  splitLinearCastByStance,
  type CharacterChapterLinearModel,
  type LinearCastMember,
} from './character-chapter-linear'
import { HoverTip } from '../ui/HoverTip'

const UNAPPEARED_NAV_ID = 'unappeared'

function chapterAnchorId(chapterNumber: number): string {
  return `linear-graph-chapter-${chapterNumber}`
}

const ALIGNED_ROLE_COLOR: Record<CharacterRole, string> = {
  protagonist: 'var(--color-accent)',
  supporting: 'var(--color-success-text, var(--color-text-secondary))',
  antagonist: 'var(--color-error-text, var(--color-error))',
  minor: 'var(--color-text-muted)',
}

const OPPOSED_COLOR = 'var(--color-error-text, var(--color-error))'

function castColor(person: LinearCastMember): string {
  return isOpposedToProtagonist(person.role, person.stance)
    ? OPPOSED_COLOR
    : ALIGNED_ROLE_COLOR[person.role]
}

function CastChip({
  person,
  onOpen,
}: {
  person: LinearCastMember
  onOpen: (name: string) => void
}) {
  const { text } = useI18n()
  const roleLabels = getCharacterRoleLabels(person.role)
  const stanceLabels = getCharacterStanceLabels(person.stance, person.role)
  const color = castColor(person)
  return (
    <HoverTip content={text(`查看${person.name}的角色卡`, `View ${person.name}'s character card`)}>
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs"
      style={{
        border: `1px solid ${color}`,
        color,
        backgroundColor: 'var(--color-panel)',
      }}
      onClick={() => onOpen(person.name)}
      aria-label={text(
        `${person.name}，${roleLabels.zhCN}，${stanceLabels.zhCN}`,
        `${person.name}, ${roleLabels.enUS}, ${stanceLabels.enUS}`,
      )}
      data-stance={isOpposedToProtagonist(person.role, person.stance) ? 'opposed' : 'aligned'}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span>{person.name}</span>
    </button>
    </HoverTip>
  )
}

function CastSide({
  people,
  align,
  onOpen,
}: {
  people: readonly LinearCastMember[]
  align: 'left' | 'right'
  onOpen: (name: string) => void
}) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${align === 'left' ? 'justify-end pr-3' : 'justify-start pl-3'}`}>
      {people.map(person => (
        <CastChip key={person.name} person={person} onOpen={onOpen} />
      ))}
    </div>
  )
}

export default function CharacterChapterLinearGraph({
  model,
  onOpenCharacter,
}: {
  model: CharacterChapterLinearModel
  onOpenCharacter: (name: string) => void
}) {
  const { text } = useI18n()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [activeNavId, setActiveNavId] = useState<string>(
    model.nodes[0] ? chapterAnchorId(model.nodes[0]) : UNAPPEARED_NAV_ID,
  )

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const targets = [
      ...model.nodes.map(chapterNumber => scroller.querySelector(`#${chapterAnchorId(chapterNumber)}`)),
      model.unappeared.length > 0 ? scroller.querySelector(`#${UNAPPEARED_NAV_ID}`) : null,
    ].filter((node): node is Element => node instanceof Element)
    if (targets.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)
        const nextId = visible[0]?.target.id
        if (nextId) setActiveNavId(nextId)
      },
      { root: scroller, rootMargin: '0px 0px -60% 0px', threshold: 0.1 },
    )
    for (const target of targets) observer.observe(target)
    return () => observer.disconnect()
  }, [model.nodes, model.unappeared.length])

  const jumpTo = (id: string) => {
    setActiveNavId(id)
    scrollerRef.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (model.nodes.length === 0 && model.unappeared.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--color-text-muted)' }}>
        {text('暂无角色数据', 'No character data')}
      </div>
    )
  }

  const unappeared = splitLinearCastByStance(model.unappeared)

  return (
    <div className="flex h-full min-h-0">
      <nav
        className="w-28 shrink-0 overflow-y-auto px-2 py-4"
        style={{ borderRight: '1px solid var(--color-border)' }}
        aria-label={text('章节导航', 'Chapter navigation')}
      >
        <div className="space-y-0.5">
          {model.nodes.map(chapterNumber => {
            const id = chapterAnchorId(chapterNumber)
            const active = activeNavId === id
            return (
              <button
                key={id}
                type="button"
                className="block w-full rounded px-2 py-1 text-left text-xs"
                style={{
                  color: active ? 'var(--color-text)' : 'var(--color-text-muted)',
                  backgroundColor: active ? 'var(--color-hover)' : 'transparent',
                  fontWeight: active ? 600 : 400,
                }}
                aria-current={active ? 'true' : undefined}
                onClick={() => jumpTo(id)}
              >
                {text(`第 ${chapterNumber} 章`, `Chapter ${chapterNumber}`)}
              </button>
            )
          })}
          {model.unappeared.length > 0 && (
            <button
              type="button"
              className="block w-full rounded px-2 py-1 text-left text-xs"
              style={{
                color: activeNavId === UNAPPEARED_NAV_ID ? 'var(--color-text)' : 'var(--color-text-muted)',
                backgroundColor: activeNavId === UNAPPEARED_NAV_ID ? 'var(--color-hover)' : 'transparent',
                fontWeight: activeNavId === UNAPPEARED_NAV_ID ? 600 : 400,
              }}
              aria-current={activeNavId === UNAPPEARED_NAV_ID ? 'true' : undefined}
              onClick={() => jumpTo(UNAPPEARED_NAV_ID)}
            >
              {text('尚未出场', 'Not yet appeared')}
            </button>
          )}
        </div>
      </nav>
      <div ref={scrollerRef} className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
      <div className="mb-4 flex flex-wrap justify-center gap-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
        {([
          ['protagonist', ALIGNED_ROLE_COLOR.protagonist],
          ['supporting', ALIGNED_ROLE_COLOR.supporting],
          ['minor', ALIGNED_ROLE_COLOR.minor],
        ] as const).map(([role, color]) => {
          const labels = getCharacterRoleLabels(role)
          return (
            <span key={role} className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
              {text(labels.zhCN, labels.enUS)}
            </span>
          )
        })}
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: OPPOSED_COLOR }} aria-hidden="true" />
          {text('对立', 'Opposed')}
        </span>
      </div>

      <div className="relative">
        <div
          className="absolute bottom-2 left-1/2 top-2 w-px -translate-x-1/2"
          style={{ backgroundColor: 'var(--color-border)' }}
          aria-hidden="true"
        />

        {model.segments.map((segment, index) => {
          const node = model.nodes[index]
          const sides = splitLinearCastByStance(segment.cast)
          return (
            <div key={segment.chapterNumber} id={chapterAnchorId(segment.chapterNumber)}>
              <div className="relative grid grid-cols-[1fr_auto_1fr] items-center py-1">
                <span />
                <div className="flex flex-col items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--color-accent)', boxShadow: '0 0 0 3px var(--color-editor-bg)' }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                    {text(`第 ${node} 章`, `Chapter ${node}`)}
                  </span>
                </div>
                <span />
              </div>
              <div className="grid min-h-[52px] grid-cols-[1fr_auto_1fr] items-start py-2">
                {segment.cast.length > 0 ? (
                  <>
                    <CastSide people={sides.opposed} align="left" onOpen={onOpenCharacter} />
                    <span className="w-2.5" aria-hidden="true" />
                    <CastSide people={sides.aligned} align="right" onOpen={onOpenCharacter} />
                  </>
                ) : (
                  <>
                    <span />
                    <p className="px-3 text-center text-xs" style={{ color: 'var(--color-text-muted)' }}>
                      {segment.written
                        ? text('本章没有已登记出场角色', 'No registered cast in this chapter')
                        : text('本章尚未写入', 'This chapter has not been written')}
                    </p>
                    <span />
                  </>
                )}
              </div>
            </div>
          )
        })}

        {model.nodes.length > 0 && (
          <div id={chapterAnchorId(model.nodes[model.nodes.length - 1]!)} className="relative grid grid-cols-[1fr_auto_1fr] items-center py-1">
            <span />
            <div className="flex flex-col items-center gap-1">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: 'var(--color-panel)',
                  border: '1px solid var(--color-border)',
                  boxShadow: '0 0 0 3px var(--color-editor-bg)',
                }}
                aria-hidden="true"
              />
              <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                {text(`第 ${model.nodes[model.nodes.length - 1]} 章 · 尚未写入`, `Chapter ${model.nodes[model.nodes.length - 1]} · not written yet`)}
              </span>
            </div>
            <span />
          </div>
        )}
      </div>

      {model.unappeared.length > 0 && (
        <section id={UNAPPEARED_NAV_ID} className="mt-6 space-y-2">
          <h3 className="text-center text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
            {text('尚未出场', 'Not yet appeared')}
          </h3>
          <div className="grid grid-cols-[1fr_auto_1fr] items-start">
            <CastSide people={unappeared.opposed} align="left" onOpen={onOpenCharacter} />
            <span className="w-2.5" aria-hidden="true" />
            <CastSide people={unappeared.aligned} align="right" onOpen={onOpenCharacter} />
          </div>
        </section>
      )}
      </div>
    </div>
  )
}
