import type { RefreshResourcePayload } from '../../application/ui/events'

export function shouldRefreshBlueprints(resources: RefreshResourcePayload['resources']): boolean {
  return resources.includes('all') || resources.includes('blueprints')
}
