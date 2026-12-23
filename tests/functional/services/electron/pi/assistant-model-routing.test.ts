import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const temporaryDirectories: string[] = []

function createTemporaryDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-writer-assistant-models-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

async function loadRouting(velaHome: string) {
  vi.stubEnv('AI_NOVEL_VELA_HOME', velaHome)
  vi.resetModules()
  return import('../../../../../electron/pi/assistant-model-routing')
}

function writeModels(velaHome: string, models: unknown[]) {
  fs.writeFileSync(path.join(velaHome, 'models.json'), JSON.stringify(models), 'utf-8')
}

function writeConfig(velaHome: string, config: unknown) {
  fs.writeFileSync(path.join(velaHome, 'config.json'), JSON.stringify(config), 'utf-8')
}

const generationModel = {
  id: 'deepseek-fast',
  name: 'DeepSeek Fast',
  modelName: 'deepseek/deepseek-v4.1-flash-fast',
  provider: 'deepseek',
  protocol: 'openai',
  apiKey: 'secret-key',
  baseUrl: 'https://example.test',
  temperature: 0.7,
  maxTokens: 4096,
  purposes: ['generation'],
}

const geminiModel = {
  id: 'gemini-flash',
  name: 'Gemini Flash',
  modelName: 'gemini-flash',
  provider: 'gemini',
  protocol: 'gemini',
  apiKey: 'secret-gemini',
  baseUrl: 'https://example.test',
  temperature: 0.7,
  maxTokens: 4096,
  purposes: ['generation'],
}

describe('assistant model routing', () => {
  it('lists generation models without credentials and shows each assistant current model', async () => {
    const velaHome = createTemporaryDirectory()
    writeModels(velaHome, [generationModel, geminiModel])
    writeConfig(velaHome, {
      defaultModelId: 'deepseek-fast',
      taskModelRouting: { drafting: { modelId: 'gemini-flash' } },
    })
    const routing = await loadRouting(velaHome)

    const catalog = routing.listAssistantModelCatalog()
    expect(catalog.models.map(model => model.id)).toEqual(['deepseek-fast', 'gemini-flash'])
    expect(JSON.stringify(catalog)).not.toContain('secret-key')
    expect(catalog.assistants.find(entry => entry.assistant === 'writer')).toMatchObject({
      configuredModelId: 'gemini-flash',
      resolvedModelId: 'gemini-flash',
      followsDefault: false,
    })
    expect(catalog.assistants.find(entry => entry.assistant === 'general')).toMatchObject({
      resolvedModelId: 'deepseek-fast',
      followsDefault: true,
    })
  })

  it('assigns a writer model and reports that architecture and brief share planning', async () => {
    const velaHome = createTemporaryDirectory()
    writeModels(velaHome, [generationModel, geminiModel])
    writeConfig(velaHome, {
      defaultModelId: 'gemini-flash',
      taskModelRouting: { drafting: { modelId: 'gemini-flash', thinkingLevel: 'low' } },
    })
    const routing = await loadRouting(velaHome)

    const writerResult = routing.setAssistantModel('writer', 'deepseek-fast')
    expect(writerResult.ok).toBe(true)
    if (writerResult.ok) {
      expect(writerResult.snapshot.resolvedModelId).toBe('deepseek-fast')
      expect(writerResult.sharedAssistants).toEqual([])
    }

    const architectResult = routing.setAssistantModel('architect', 'deepseek/deepseek-v4.1-flash-fast')
    expect(architectResult.ok).toBe(true)
    if (architectResult.ok) {
      expect(architectResult.sharedAssistants).toEqual(['blueprint'])
    }

    const saved = JSON.parse(fs.readFileSync(path.join(velaHome, 'config.json'), 'utf-8')) as {
      taskModelRouting: { drafting?: { modelId?: string; thinkingLevel?: string }; planning?: { modelId?: string } }
    }
    expect(saved.taskModelRouting.drafting).toEqual({ modelId: 'deepseek-fast', thinkingLevel: 'low' })
    expect(saved.taskModelRouting.planning?.modelId).toBe('deepseek-fast')
  })

  it('refuses an unknown model and leaves the previous routing unchanged', async () => {
    const velaHome = createTemporaryDirectory()
    writeModels(velaHome, [generationModel])
    writeConfig(velaHome, {
      defaultModelId: 'deepseek-fast',
      taskModelRouting: { drafting: { modelId: 'deepseek-fast' } },
    })
    const routing = await loadRouting(velaHome)

    const result = routing.setAssistantModel('writer', 'missing-model')
    expect(result).toEqual({
      ok: false,
      failure: {
        code: 'model_not_found',
        modelId: 'missing-model',
        availableModelIds: ['deepseek-fast'],
      },
    })
    expect(JSON.parse(fs.readFileSync(path.join(velaHome, 'config.json'), 'utf-8'))).toMatchObject({
      taskModelRouting: { drafting: { modelId: 'deepseek-fast' } },
    })
  })
})
