import type { CharacterCard } from '../../stores/character-store'
import { getCharacterRoleLabels } from '../../shared/character-role'
import { getCharacterStanceLabels } from '../../shared/character-stance'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/Dialog'
import { useI18n } from '../i18n/use-i18n'

function introductionOf(character: CharacterCard): string {
  return character.motivation.trim()
    || character.background.trim()
    || character.personality.trim()
    || character.appearance.trim()
}

export function CharacterCardPopup({
  character,
  open,
  onOpenChange,
}: {
  character: CharacterCard | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { text } = useI18n()
  if (!character) return null

  const role = getCharacterRoleLabels(character.role)
  const stance = getCharacterStanceLabels(character.stance, character.role)
  const introduction = introductionOf(character)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>{character.name}</DialogTitle>
          <DialogDescription>
            {text(role.zhCN, role.enUS)}
            {character.role === 'supporting' || character.role === 'minor'
              ? ` · ${text(stance.zhCN, stance.enUS)}`
              : ''}
            {character.gender ? ` · ${character.gender}` : ''}
            {character.age ? ` · ${character.age}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4">
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text)' }}>
            {introduction || text('暂无人物介绍。', 'No character introduction yet.')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
