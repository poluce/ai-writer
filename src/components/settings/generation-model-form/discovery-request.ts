/**
 * 模型发现请求的配置快照与陈旧响应判定。
 *
 * 端点/凭据任一变化都让进行中的发现失效；响应只在发出请求时的配置
 * 仍是当前配置、且期间没有失效/卸载时才能写入界面。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'

export type DiscoveryEndpointSnapshot = Pick<
  ModelProfile,
  'id' | 'provider' | 'protocol' | 'baseUrl' | 'apiKey'
>

export function discoveryEndpointSnapshot(model: DiscoveryEndpointSnapshot): DiscoveryEndpointSnapshot {
  return {
    id: model.id,
    provider: model.provider,
    protocol: model.protocol,
    baseUrl: model.baseUrl,
    apiKey: model.apiKey,
  }
}

export function isCurrentDiscoveryResponse(
  current: DiscoveryEndpointSnapshot,
  request: DiscoveryEndpointSnapshot,
  revision: number,
  requestRevision: number,
): boolean {
  return revision === requestRevision
    && current.id === request.id
    && current.provider === request.provider
    && current.protocol === request.protocol
    && current.baseUrl === request.baseUrl
    && current.apiKey === request.apiKey
}
