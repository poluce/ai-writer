import { Users } from 'lucide-react'

import type { CharacterRosterSnapshot } from '../../shared/character-roster'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { useI18n } from '../i18n/use-i18n'
import { MarkdownDocumentBody } from './SettingSections'
import {
  buildCharacterRosterSummary,
  characterRosterRoleLabel,
} from './character-roster-summary'

export function CharacterRosterSummary({
  snapshot,
  fallbackMarkdown,
  onOpenCast,
}: {
  snapshot: CharacterRosterSnapshot | null
  fallbackMarkdown: string
  onOpenCast: () => void
}) {
  const { text, locale } = useI18n()
  const english = locale === 'en-US'

  if (snapshot?.status === 'ready' && snapshot.entries.length > 0) {
    const summary = buildCharacterRosterSummary(snapshot.entries)
    const countParts = summary.groups.map(group => (
      `${characterRosterRoleLabel(group.role, english)} ${group.people.length}`
    ))

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {text(
              `${summary.total} 位角色 · ${countParts.join(' · ')}`,
              `${summary.total} characters · ${countParts.join(' · ')}`,
            )}
          </p>
          <Button variant="outline" size="sm" onClick={onOpenCast}>
            <Users size={12} />
            {text('打开人物', 'Open cast')}
          </Button>
        </div>

        {summary.groups.map(group => (
          <section key={group.role} className="space-y-2">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
              {characterRosterRoleLabel(group.role, english)}
            </h3>
            <div className="space-y-2">
              {group.people.map(person => (
                <article
                  key={person.name}
                  className="rounded-lg px-3 py-2.5"
                  style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-panel)' }}
                >
                  <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
                    {person.name}
                  </div>
                  {person.positioning && (
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      {person.positioning}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    )
  }

  const legacyMarkdown = snapshot?.legacyMarkdown?.trim() || (
    snapshot && snapshot.status !== 'ready' ? fallbackMarkdown.trim() : ''
  )
  if (legacyMarkdown) {
    return (
      <MarkdownDocumentBody
        value={legacyMarkdown}
        onChange={() => {}}
        readOnly
        placeholder={text('暂无角色名单。', 'No character roster yet.')}
      />
    )
  }

  return (
    <EmptyState
      icon={<Users size={32} />}
      message={text('暂无角色名单。', 'No character roster yet.')}
      opacity={0.45}
    />
  )
}
