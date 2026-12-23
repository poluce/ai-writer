import type { WorldMapData } from '../../../shared/world-map'
import { factionTierColor } from './world-map-layout'

export function WorldMapLadders({
  data,
  selectedFactionId,
  onSelectFaction,
  text,
}: {
  data: WorldMapData
  selectedFactionId?: string
  onSelectFaction: (factionId: string) => void
  text: (zh: string, en: string) => string
}) {
  const tierOrder = [...data.tiers].sort((left, right) => left.order - right.order)
  const realmOrder = [...data.realms].sort((left, right) => left.order - right.order)
  return (
    <>
      <section className="world-map-ladder world-map-tier-ladder">
        <div className="world-map-ladder-head">
          <h2>{text('势力等级', 'Faction tiers')}</h2>
          <span>{data.factions.length} {text('宗', 'factions')}</span>
        </div>
        <div className="world-map-tier-list">
          {tierOrder.map(tier => {
            const factions = data.factions.filter(faction => faction.tierId === tier.id)
            return (
              <div className="world-map-tier-group" key={tier.id}>
                <div className="world-map-tier-label">
                  <span style={{ color: factionTierColor(tier.order, data.tiers.length) }} className="dot" />
                  {tier.name}
                </div>
                <div className="world-map-tier-factions">
                  {factions.length === 0 ? (
                    <span className="world-map-tier-empty">{text('暂无', 'None')}</span>
                  ) : factions.map(faction => {
                    const region = data.regions.find(item => item.id === faction.regionId)
                    return (
                      <button
                        type="button"
                        key={faction.id}
                        className={`world-map-faction-row${faction.id === selectedFactionId ? ' selected' : ''}`}
                        onClick={() => onSelectFaction(faction.id)}
                      >
                        <span
                          className="dot"
                          style={{ background: factionTierColor(tier.order, data.tiers.length) }}
                        />
                        <span className="name">{faction.name}</span>
                        <span className="region">{region?.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
        <div className="world-map-ladder-source">
          {text('依据', 'Based on')} · {text('作品设定 · 世界观 · 主角 · 金手指', 'Project settings · worldbuilding · protagonist · golden finger')}
        </div>
      </section>

      {data.relations.length > 0 && (
        <section className="world-map-ladder world-map-relations-card">
          <div className="world-map-ladder-head">
            <h2>{text('核心关系', 'Core relations')}</h2>
            <span>{data.relations.length} {text('条', 'links')}</span>
          </div>
          <div className="world-map-relations">
            {data.relations.slice(0, 5).map(relation => {
              const from = data.factions.find(faction => faction.id === relation.fromFactionId)
              const to = data.factions.find(faction => faction.id === relation.toFactionId)
              if (!from || !to) return null
              return (
                <div className="world-map-relation-row" key={relation.id}>
                  <span className={`line ${relation.kind}`} />
                  <span>{from.name} ↔ {to.name}</span>
                  <span className="note">{relation.note || (relation.kind === 'ally' ? text('同盟', 'Ally') : relation.kind === 'enemy' ? text('敌对', 'Enemy') : text('中立', 'Neutral'))}</span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="world-map-ladder world-map-realm-ladder">
        <div className="world-map-ladder-head">
          <h2>{text('境界体系', 'Realm ladder')}</h2>
          <span>{realmOrder.length} {text('阶', 'realms')}</span>
        </div>
        <div className="world-map-realm-list">
          {realmOrder.map((realm) => {
            const holders = data.factions.filter(faction => faction.realmId === realm.id)
            const highest = realmOrder
              .filter(candidate => data.factions.some(faction => faction.realmId === candidate.id))
              .at(-1)?.id === realm.id
            return (
              <div className={`world-map-realm-row${highest ? ' highest' : ''}`} key={realm.id}>
                <span className="line" />
                <span className="dot" />
                <span className="name">{realm.name}</span>
                <span className="holders">{holders.length > 0 ? holders.map(faction => faction.name).join(' · ') : text('暂无', 'None')}</span>
              </div>
            )
          })}
        </div>
      </section>
    </>
  )
}
