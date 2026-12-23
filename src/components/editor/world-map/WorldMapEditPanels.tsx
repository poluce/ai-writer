import { useState } from 'react'
import { Loader2, Save, X } from 'lucide-react'

import { Button } from '../../ui/Button'
import type { WorldMapData, WorldMapFaction } from '../../../shared/world-map'

export function FactionEditPanel({
  faction,
  data,
  text,
  saving,
  onClose,
  onSave,
}: {
  faction: WorldMapFaction
  data: WorldMapData
  text: (zh: string, en: string) => string
  saving: boolean
  onClose: () => void
  onSave: (faction: WorldMapFaction) => void | Promise<void>
}) {
  const [draft, setDraft] = useState<WorldMapFaction>(faction)
  return (
    <div className="world-map-edit-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <form
        className="world-map-edit-panel"
        onSubmit={(event) => {
          event.preventDefault()
          void onSave({
            ...draft,
            name: draft.name.trim(),
            resource: draft.resource.trim(),
            summary: draft.summary.trim(),
            leader: draft.leader?.trim() || undefined,
          })
        }}
      >
        <div className="world-map-edit-head">
          <div>
            <span className="world-map-edit-eyebrow">{text('校对 · 势力', 'Proofread · faction')}</span>
            <h2>{faction.name}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={text('关闭', 'Close')}>
            <X size={15} />
          </button>
        </div>
        <label>
          {text('名称', 'Name')}
          <input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} required />
        </label>
        <div className="world-map-edit-row">
          <label>
            {text('类型', 'Kind')}
            <select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as WorldMapFaction['kind'] })}>
              <option value="sect">{text('宗门', 'Sect')}</option>
              <option value="dynasty">{text('王朝', 'Dynasty')}</option>
              <option value="organization">{text('组织', 'Organization')}</option>
            </select>
          </label>
          <label>
            {text('所在地', 'Region')}
            <select value={draft.regionId} onChange={event => setDraft({ ...draft, regionId: event.target.value })}>
              {data.regions.map(region => <option key={region.id} value={region.id}>{region.name}</option>)}
            </select>
          </label>
        </div>
        <div className="world-map-edit-row">
          <label>
            {text('势力等级', 'Tier')}
            <select value={draft.tierId} onChange={event => setDraft({ ...draft, tierId: event.target.value })}>
              {[...data.tiers].sort((left, right) => left.order - right.order).map(tier => (
                <option key={tier.id} value={tier.id}>{tier.name}</option>
              ))}
            </select>
          </label>
          <label>
            {text('首领境界', 'Leader realm')}
            <select value={draft.realmId ?? ''} onChange={event => setDraft({ ...draft, realmId: event.target.value || undefined })}>
              <option value="">{text('未填', 'None')}</option>
              {[...data.realms].sort((left, right) => left.order - right.order).map(realm => (
                <option key={realm.id} value={realm.id}>{realm.name}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          {text('掌控资源', 'Resources')}
          <input value={draft.resource} onChange={event => setDraft({ ...draft, resource: event.target.value })} required />
        </label>
        <label>
          {text('掌门 / 首领', 'Leader')}
          <input value={draft.leader ?? ''} onChange={event => setDraft({ ...draft, leader: event.target.value })} />
        </label>
        <label>
          {text('一句话定位', 'One-line role')}
          <textarea rows={3} value={draft.summary} onChange={event => setDraft({ ...draft, summary: event.target.value })} required />
        </label>
        <div className="world-map-edit-actions">
          <Button type="button" variant="ghost" onClick={onClose}>{text('取消', 'Cancel')}</Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            {text('保存修改', 'Save changes')}
          </Button>
        </div>
      </form>
    </div>
  )
}

export function WorldSettingsPanel({
  data,
  text,
  saving,
  onClose,
  onSave,
}: {
  data: WorldMapData
  text: (zh: string, en: string) => string
  saving: boolean
  onClose: () => void
  onSave: (worldName: string, premise: string) => void | Promise<void>
}) {
  const [worldName, setWorldName] = useState(data.worldName)
  const [premise, setPremise] = useState(data.premise)
  return (
    <div className="world-map-edit-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <form
        className="world-map-edit-panel"
        onSubmit={(event) => {
          event.preventDefault()
          void onSave(worldName.trim(), premise.trim())
        }}
      >
        <div className="world-map-edit-head">
          <div>
            <span className="world-map-edit-eyebrow">{text('校对 · 世界', 'Proofread · world')}</span>
            <h2>{text('世界坐标', 'World header')}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={text('关闭', 'Close')}>
            <X size={15} />
          </button>
        </div>
        <label>
          {text('世界名称', 'World name')}
          <input value={worldName} onChange={event => setWorldName(event.target.value)} required />
        </label>
        <label>
          {text('一句话前提', 'Premise')}
          <textarea rows={4} value={premise} onChange={event => setPremise(event.target.value)} required />
        </label>
        <div className="world-map-edit-actions">
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            {text('保存世界坐标', 'Save world header')}
          </Button>
        </div>
      </form>
    </div>
  )
}
