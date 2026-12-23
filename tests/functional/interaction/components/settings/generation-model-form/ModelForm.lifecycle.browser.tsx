import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'

import type { ModelProfile } from '../../../../../../src/shared/ipc-channels'
import { BUILTIN_PRESETS } from '../../../../../../src/shared/provider-presets'
import { ModelForm } from '../../../../../../src/components/settings/GenerationModelForm'
import { useLLMStore } from '../../../../../../src/stores/llm-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'

const originalLLMState = useLLMStore.getState()
const originalLocaleState = useLocaleStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function savedProfile(overrides: Partial<ModelProfile> = {}): ModelProfile {
  return {
    id: 'form-test-profile',
    name: 'manual-model',
    provider: 'custom',
    protocol: 'openai',
    modelName: 'manual-model',
    apiKey: 'test-credential',
    baseUrl: 'https://provider.invalid/v1',
    temperature: 0.7,
    maxTokens: 4096,
    purposes: ['generation'],
    ...overrides,
  }
}

// eslint-disable-next-line react-refresh/only-export-components -- browser-only test shell
function ModelFormHarness({
  initialModel,
  existingModels,
  onSave,
  onCancel,
}: {
  initialModel: ModelProfile
  existingModels?: readonly ModelProfile[]
  onSave?: (modelsToSave?: ModelProfile[], deletedIds?: string[]) => Promise<void> | void
  onCancel?: () => void
}) {
  const [model, setModel] = useState(initialModel)
  const [saving, setSaving] = useState(false)

  const handleSave = async (modelsToSave?: ModelProfile[], deletedIds?: string[]) => {
    setSaving(true)
    try {
      await onSave?.(modelsToSave, deletedIds)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModelForm
      model={model}
      onChange={setModel}
      onSave={(modelsToSave, deletedIds) => {
        void handleSave(modelsToSave, deletedIds)
      }}
      onCancel={onCancel ?? (() => {})}
      saving={saving}
      purposeOptions={model.purposes}
      presets={BUILTIN_PRESETS}
      existingModels={existingModels ?? [initialModel]}
      onAddModels={async () => {}}
    />
  )
}

let root: Root | undefined
let container: HTMLDivElement | undefined

async function renderForm(element: ReactNode) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(element)
  })
}

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  useLLMStore.setState(originalLLMState)
  useLocaleStore.setState(originalLocaleState)
  vi.restoreAllMocks()
})

describe('ModelForm explicit save lifecycle', () => {
  it('edits without auto-saving, then submits only on click and exposes saving feedback', async () => {
    let resolveSave!: () => void
    const pendingSave = new Promise<void>((resolve) => {
      resolveSave = resolve
    })
    const onSave = vi.fn(async () => {
      await pendingSave
    })
    const onCancel = vi.fn()
    const initial = savedProfile({
      id: 'lifecycle-model',
      channelName: 'Lifecycle',
    })

    await renderForm(
      <ModelFormHarness initialModel={initial} onSave={onSave} onCancel={onCancel} />,
    )
    expect(onSave).not.toHaveBeenCalled()

    await act(async () => {
      await page.getByPlaceholder('如：hajimi / 自定义中转').fill('Renamed Channel')
      await page.getByPlaceholder('https://api.openai.com/v1').fill('https://edited-provider.invalid/v1')
    })
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: '保存配置', exact: true })).toBeEnabled()

    await act(async () => {
      await page.getByRole('button', { name: '保存配置', exact: true }).click()
    })
    expect(onSave).toHaveBeenCalledTimes(1)
    await expect.element(page.getByRole('button', { name: '保存中...', exact: true })).toBeDisabled()

    const [profiles, deletedIds] = onSave.mock.calls[0] as unknown as [ModelProfile[], string[]]
    expect(profiles).toHaveLength(1)
    expect(profiles[0]).toMatchObject({
      id: 'lifecycle-model',
      modelName: 'manual-model',
      name: 'manual-model',
      channelName: 'Renamed Channel',
      baseUrl: 'https://edited-provider.invalid/v1',
    })
    expect(deletedIds).toEqual([])
    expect(initial.channelName).toBe('Lifecycle')

    await act(async () => {
      resolveSave()
      await pendingSave
    })
    await expect.element(page.getByRole('button', { name: '保存配置', exact: true })).toBeEnabled()
  })

  it('disables save for missing endpoint or credentials and allows local Ollama without a key', async () => {
    const onSave = vi.fn(async () => {})
    await renderForm(
      <ModelFormHarness initialModel={savedProfile()} onSave={onSave} />,
    )
    const saveButton = () => page.getByRole('button', { name: '保存配置', exact: true })
    await expect.element(saveButton()).toBeEnabled()

    await act(async () => {
      await page.getByPlaceholder('https://api.openai.com/v1').fill('')
    })
    await expect.element(saveButton()).toBeDisabled()

    await act(async () => {
      await page.getByPlaceholder('https://api.openai.com/v1').fill('https://restored.invalid/v1')
    })
    await expect.element(saveButton()).toBeEnabled()

    await act(async () => {
      await page.getByPlaceholder('sk-...').fill('')
    })
    await expect.element(saveButton()).toBeDisabled()
    expect(onSave).not.toHaveBeenCalled()

    await act(async () => {
      const providerSelect = document.querySelector('select')
      if (!(providerSelect instanceof HTMLSelectElement)) throw new Error('Missing provider select')
      providerSelect.value = 'ollama'
      providerSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const baseUrlInput = document.querySelector('input[placeholder="https://api.openai.com/v1"]')
    expect(baseUrlInput).toBeInstanceOf(HTMLInputElement)
    expect((baseUrlInput as HTMLInputElement).value).toBe('http://localhost:11434/v1')
    await expect.element(saveButton()).toBeEnabled()
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('ModelForm connection test feedback', () => {
  it('tests every row, shows per-model statuses, partial summary and auto-hides the banner', async () => {
    const modelA = savedProfile({
      id: 'test-model-a',
      name: 'Model A',
      channelName: 'Test Channel',
      modelName: 'model-a',
    })
    const modelB = savedProfile({
      id: 'test-model-b',
      name: 'Model B',
      channelName: 'Test Channel',
      modelName: 'model-b',
      temperature: 0.3,
      maxTokens: 8192,
    })
    const testConnection = vi.fn(async (profile: ModelProfile) => (
      profile.modelName === 'model-a'
        ? { success: true as const }
        : { success: false as const, error: 'bad key' }
    ))
    useLLMStore.setState({ testConnection, discoverModels: vi.fn() })

    await renderForm(
      <ModelFormHarness
        initialModel={modelA}
        existingModels={[modelA, modelB]}
        onSave={vi.fn(async () => {})}
      />,
    )

    await act(async () => {
      await page.getByRole('button', { name: '测试连接', exact: true }).click()
    })
    await vi.waitFor(() => expect(testConnection).toHaveBeenCalledTimes(2))
    expect(testConnection.mock.calls[0]?.[0]).toMatchObject({
      modelName: 'model-a',
      name: 'Model A',
      temperature: 0.7,
      maxTokens: 4096,
      capabilities: {
        reasoning: false,
        structuredOutput: false,
        usage: false,
        contextWindowTokens: null,
        maxOutputTokens: 4096,
      },
    })
    expect(testConnection.mock.calls[1]?.[0]).toMatchObject({
      modelName: 'model-b',
      name: 'Model B',
      temperature: 0.3,
      maxTokens: 8192,
      capabilities: {
        reasoning: false,
        structuredOutput: false,
        usage: false,
        contextWindowTokens: null,
        maxOutputTokens: 8192,
      },
    })

    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-status="success"]')).not.toBeNull()
      expect(document.querySelector('[data-test-status="error"]')).not.toBeNull()
    })
    expect(document.querySelector('button[aria-label="测试通过：连接正常可用"]')).not.toBeNull()
    expect(document.querySelector('button[aria-label="测试未通过：bad key"]')).not.toBeNull()

    await expect.element(page.getByText('连接失败：1/2 可用', { exact: true })).toBeVisible()
    expect(document.body.textContent).toContain('部分通过：1/2 个模型连通可用，1 个失败')
    expect(testConnection.mock.calls.some(([request]) => (
      (request as ModelProfile).capabilities?.toolCalling !== undefined
    ))).toBe(false)
    expect(useLLMStore.getState().models).toEqual(originalLLMState.models)

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 4300))
    })
    await expect.element(page.getByText('连接失败：1/2 可用', { exact: true })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '测试连接', exact: true })).toBeEnabled()
  })
})

describe('ModelForm protocol choices', () => {
  it('lists all four wire protocols with clear base URL guidance and saves the chosen protocol', async () => {
    const onSave = vi.fn(async () => {})
    await renderForm(
      <ModelFormHarness
        initialModel={savedProfile({ id: 'protocol-model', name: 'Protocol model' })}
        onSave={onSave}
      />,
    )
    const protocolSelect = Array.from(document.querySelectorAll('select'))
      .find(select => Array.from(select.options).some(option => option.value === 'openai-responses'))
    if (!(protocolSelect instanceof HTMLSelectElement)) throw new Error('Missing protocol select')

    expect(Array.from(protocolSelect.options).map(option => [option.value, option.textContent])).toEqual([
      ['openai', 'OpenAI 兼容（Chat Completions）'],
      ['openai-responses', 'OpenAI Responses'],
      ['anthropic', 'Anthropic Messages'],
      ['gemini', 'Gemini 原生'],
    ])
    expect(document.body.textContent).toContain('Chat Completions 接口。填写 API 基础地址，通常包含版本路径')

    await act(async () => {
      protocolSelect.value = 'openai-responses'
      protocolSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(document.body.textContent).toContain('Responses 接口（/responses）')
    expect(document.body.textContent).toContain('不要填写完整端点路径')

    await act(async () => {
      protocolSelect.value = 'anthropic'
      protocolSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(document.body.textContent).toContain('Messages 接口。填写服务根地址，不要带 /v1')
    expect(document.querySelector('input[placeholder="https://api.anthropic.com"]')).toBeInstanceOf(HTMLInputElement)

    await act(async () => {
      await page.getByRole('button', { name: '保存配置', exact: true }).click()
    })
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const [profiles] = onSave.mock.calls[0] as unknown as [ModelProfile[], string[]]
    expect(profiles[0]).toMatchObject({
      id: 'protocol-model',
      provider: 'custom',
      protocol: 'anthropic',
      baseUrl: 'https://provider.invalid/v1',
    })
  })
})
