/**
 * 模型连通性测试 hook。
 *
 * 维护逐模型测试状态与汇总横幅；单模型测试复用同一个请求构造器，
 * 全部测试按汇总结果给出成功/部分/失败反馈，并在 4 秒后收起横幅。
 */
import { useEffect, useRef, useState } from 'react'
import type { ModelProfile } from '../../../shared/ipc-channels'
import { useLLMStore } from '../../../stores/llm-store'
import { useI18n } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import {
  type ChannelModelRow,
  type ModelTestStatus,
  thrownMessage,
} from '../generation-model-settings-shared'
import { buildConnectionTestRequest, summarizeConnectionTestResults } from './connection-test'

export function useModelTesting({
  model,
  rows,
}: {
  model: ModelProfile
  rows: readonly ChannelModelRow[]
}) {
  const { text } = useI18n()
  const testConnection = useLLMStore((state) => state.testConnection)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; error?: string } | null>(null)
  const [modelTestStatuses, setModelTestStatuses] = useState<Record<string, ModelTestStatus>>({})
  const resultTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (resultTimer.current !== null) clearTimeout(resultTimer.current)
  }, [])

  const handleTestSingleModel = async (targetId: string): Promise<boolean> => {
    const target = rows.find((candidate) => candidate.id === targetId)
    const targetModelName = (target?.modelName ?? '').trim()
    if (!target || !targetModelName) {
      setModelTestStatuses((prev) => ({
        ...prev,
        [targetId]: { status: 'error', error: text('模型 ID 不能为空', 'Model ID cannot be empty') },
      }))
      return false
    }

    setModelTestStatuses((prev) => ({
      ...prev,
      [targetId]: { status: 'testing' },
    }))

    try {
      const result = await testConnection(buildConnectionTestRequest(model, target))
      setModelTestStatuses((prev) => ({
        ...prev,
        [targetId]: {
          status: result.success ? 'success' : 'error',
          error: result.error,
        },
      }))
      return result.success
    } catch (err) {
      setModelTestStatuses((prev) => ({
        ...prev,
        [targetId]: {
          status: 'error',
          error: thrownMessage(err),
        },
      }))
      return false
    }
  }

  const handleTestAllModels = async (): Promise<void> => {
    const validModels = rows.filter((row) => (row.modelName ?? '').trim() !== '')
    if (validModels.length === 0) {
      toast.warning(text('请先输入至少一个模型 ID', 'Please enter at least one model ID'))
      return
    }

    setTesting(true)
    setTestResult(null)

    const results = await Promise.all(rows.map((row) => handleTestSingleModel(row.id)))
    const summary = summarizeConnectionTestResults(results)
    setTesting(false)

    if (summary.outcome === 'all-passed') {
      setTestResult({ success: true })
      toast.success(text(
        `全部 ${summary.passedCount} 个模型测试通过！`,
        `All ${summary.passedCount} models connected successfully!`,
      ))
    } else if (summary.outcome === 'partial') {
      setTestResult({ success: false, error: `${summary.passedCount}/${summary.totalCount} 可用` })
      toast.warning(text(
        `部分通过：${summary.passedCount}/${summary.totalCount} 个模型连通可用，${summary.failedCount} 个失败`,
        `Partial: ${summary.passedCount}/${summary.totalCount} models available, ${summary.failedCount} failed`,
      ))
    } else {
      setTestResult({ success: false, error: text('所有模型均测试失败', 'All models failed') })
      toast.error(text(
        '所有模型均连接失败，请检查 API Key、Base URL 或网络代理',
        'All models failed. Check your API Key, Base URL, or network',
      ))
    }

    if (resultTimer.current !== null) clearTimeout(resultTimer.current)
    resultTimer.current = setTimeout(() => {
      resultTimer.current = null
      setTestResult(null)
    }, 4000)
  }

  /** 修改模型 ID 后该行需要重新测试。 */
  const resetModelTestStatus = (modelId: string) => {
    setModelTestStatuses((prev) => ({ ...prev, [modelId]: { status: 'idle' } }))
  }

  const removeModelTestStatus = (modelId: string) => {
    setModelTestStatuses((prev) => {
      const next = { ...prev }
      delete next[modelId]
      return next
    })
  }

  return {
    testing,
    testResult,
    modelTestStatuses,
    handleTestSingleModel,
    handleTestAllModels,
    resetModelTestStatus,
    removeModelTestStatus,
  }
}
