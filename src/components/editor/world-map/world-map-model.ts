import type { WorldMapData, WorldMapFaction } from '../../../shared/world-map'

export const EMPTY_WORLD_MAP_CONTEXT = [
  { key: 'coreOutline', zh: '核心大纲', en: 'Core outline' },
  { key: 'worldSetting', zh: '世界观', en: 'Worldbuilding' },
  { key: 'goldenFinger', zh: '金手指', en: 'Golden finger' },
  { key: 'protagonistProfile', zh: '主角', en: 'Protagonist' },
] as const

export function textValue(value: string | undefined | null): string {
  return value?.trim() ?? ''
}

export function factionKindLabel(
  kind: WorldMapFaction['kind'],
  text: (zh: string, en: string) => string,
): string {
  if (kind === 'sect') return text('宗门', 'Sect')
  if (kind === 'dynasty') return text('王朝', 'Dynasty')
  return text('组织', 'Organization')
}

export function relationSummary(
  data: WorldMapData,
  factionId: string,
  text: (zh: string, en: string) => string,
): string[] {
  return data.relations
    .filter(relation => relation.fromFactionId === factionId || relation.toFactionId === factionId)
    .map(relation => {
      const otherId = relation.fromFactionId === factionId ? relation.toFactionId : relation.fromFactionId
      const other = data.factions.find(faction => faction.id === otherId)
      const label = relation.kind === 'ally'
        ? text('同盟', 'Ally')
        : relation.kind === 'enemy'
          ? text('敌对', 'Enemy')
          : text('中立', 'Neutral')
      return `${label} ${other?.name ?? ''}`.trim()
    })
}
