/**
 * 模型发现 hook。
 *
 * 端点配置变化、组件卸载或新请求都会推进 revision，使旧请求的迟到结果
 * 被丢弃；失败只暴露通用错误码（auth/unsupported/network/...），不携带
 * IPC 原始错误详情。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  DiscoveredModel,
  ModelDiscoveryErrorCode,
  ModelProfile,
} from '../../../shared/ipc-channels'
import { useLLMStore } from '../../../stores/llm-store'
import {
  discoveryEndpointSnapshot,
  isCurrentDiscoveryResponse,
} from './discovery-request'

export function useModelDiscovery(model: ModelProfile) {
  const discoverModels = useLLMStore((state) => state.discoverModels)
  const [discovering, setDiscovering] = useState(false)
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>([])
  const [discoveryNotice, setDiscoveryNotice] = useState<ModelDiscoveryErrorCode | null>(null)
  const [showDiscoveryModal, setShowDiscoveryModal] = useState(false)
  const discoveryRevision = useRef(0)
  const currentDiscoveryConfig = useRef(discoveryEndpointSnapshot(model))

  useLayoutEffect(() => {
    currentDiscoveryConfig.current = {
      id: model.id,
      provider: model.provider,
      protocol: model.protocol,
      baseUrl: model.baseUrl,
      apiKey: model.apiKey,
    }
  }, [model.apiKey, model.baseUrl, model.id, model.protocol, model.provider])

  useEffect(() => () => {
    discoveryRevision.current += 1
  }, [])

  const invalidateDiscovery = () => {
    discoveryRevision.current += 1
    setDiscovering(false)
    setDiscoveredModels([])
    setDiscoveryNotice(null)
    setShowDiscoveryModal(false)
  }

  const handleDiscoverModels = async (): Promise<void> => {
    const requestRevision = discoveryRevision.current + 1
    discoveryRevision.current = requestRevision
    const requestConfig = { ...currentDiscoveryConfig.current }
    const isCurrentRequest = () => isCurrentDiscoveryResponse(
      currentDiscoveryConfig.current,
      requestConfig,
      discoveryRevision.current,
      requestRevision,
    )
    setDiscovering(true)
    setDiscoveredModels([])
    setDiscoveryNotice(null)
    try {
      const result = await discoverModels({
        provider: model.provider,
        protocol: model.protocol,
        baseUrl: model.baseUrl,
        apiKey: model.apiKey,
      })
      if (!isCurrentRequest()) return
      if (result.success) {
        setDiscoveredModels(result.models)
        setShowDiscoveryModal(true)
      } else {
        setDiscoveryNotice(result.errorCode)
      }
    } catch {
      if (isCurrentRequest()) setDiscoveryNotice('network')
    } finally {
      if (isCurrentRequest()) setDiscovering(false)
    }
  }

  const closeDiscoveryModal = () => setShowDiscoveryModal(false)

  return {
    discovering,
    discoveredModels,
    discoveryNotice,
    showDiscoveryModal,
    closeDiscoveryModal,
    invalidateDiscovery,
    handleDiscoverModels,
  }
}
