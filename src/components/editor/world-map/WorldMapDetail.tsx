import { PenLine } from 'lucide-react'

import { Button } from '../../ui/Button'
import type { WorldMapData, WorldMapFaction, WorldMapRegion } from '../../../shared/world-map'
import { factionKindLabel, relationSummary } from './world-map-model'
import { factionTierColor } from './world-map-layout'

export function WorldMapDetail({
  data,
  faction,
  region,
  text,
  editMode,
  onEdit,
}: {
  data: WorldMapData
  faction?: WorldMapFaction
  region?: WorldMapRegion
  text: (zh: string, en: string) => string
  editMode: boolean
  onEdit: () => void
}) {
  if (!faction) {
    return (
      <div className="world-map-detail world-map-detail-empty">
        <span>{text('点击地图上的势力印标查看档案', 'Select a faction seal on the map to inspect it.')}</span>
      </div>
    )
  }
  const tier = data.tiers.find(item => item.id === faction.tierId)
  const realm = data.realms.find(item => item.id === faction.realmId)
  const relations = relationSummary(data, faction.id, text)
  return (
    <div className="world-map-detail">
      <div
        className="world-map-faction-seal"
        style={{ color: factionTierColor(tier?.order, data.tiers.length) }}
        aria-hidden="true"
      >
        {faction.name.slice(0, 1)}
      </div>
      <div className="world-map-detail-main">
        <div className="world-map-detail-title">
          <h2>{faction.name}</h2>
          {tier && <span className="world-map-tier-badge">{tier.name}</span>}
          <span className="world-map-kind">{factionKindLabel(faction.kind, text)}</span>
        </div>
        <p>
          {region?.name ?? text('未知区域', 'Unknown region')}
          {region?.continent ? ` · ${region.continent}` : ''}
          {faction.leader ? ` · ${text('掌门', 'Leader')} ${faction.leader}` : ''}
          {realm ? ` · ${realm.name}` : ''}
        </p>
      </div>
      <div className="world-map-detail-facts">
        <span><b>{text('掌控', 'Controls')}</b>{faction.resource}</span>
        <span><b>{text('关系', 'Relations')}</b>{relations.length > 0 ? relations.join(' · ') : text('暂无', 'None')}</span>
      </div>
      <div className="world-map-detail-actions">
        {editMode ? (
          <Button type="button" variant="outline" onClick={onEdit}>
            <PenLine size={13} />
            {text('编辑势力', 'Edit faction')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
