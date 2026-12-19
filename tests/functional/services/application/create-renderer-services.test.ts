import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { createRendererServices } from '../../../../src/application/create-renderer-services'
import { captureAgentEditorSnapshot } from '../../../../src/services/ports/agent-editor-snapshot-port'
import { getGenerationRuntimeEnvironment } from '../../../../src/services/ports/generation-runtime-environment-port'
import {
  getRendererServices,
  installRendererServices,
  isRendererServicesInstalled,
} from '../../../../src/services/ports/renderer-services'
import { disposeDefaultTestRendererServices } from '../../../helpers/renderer-services'

describe('renderer bootstrap composition self-check', () => {
  it('installs the composed services before React mounts in the production entry', () => {
    const mainSource = readFileSync(new URL('../../../../src/main.tsx', import.meta.url), 'utf8')
    const installIndex = mainSource.indexOf('installRendererServices(createRendererServices())')
    const mountIndex = mainSource.indexOf('ReactDOM.createRoot(')

    expect(installIndex).toBeGreaterThanOrEqual(0)
    expect(mountIndex).toBeGreaterThan(installIndex)
  })

  it('creates a freeze-safe explicit composition that installs all real adapters before use', () => {
    disposeDefaultTestRendererServices()
    const services = createRendererServices()
    const dispose = installRendererServices(services)

    expect(isRendererServicesInstalled()).toBe(true)
    expect(getRendererServices()).toEqual(services)
    expect(getGenerationRuntimeEnvironment().snapshotDefaultModelId).toEqual(expect.any(Function))
    const snapshot = captureAgentEditorSnapshot()
    expect(snapshot).toMatchObject({ tabs: expect.any(Array) })

    dispose()
    expect(isRendererServicesInstalled()).toBe(false)
    dispose()
    expect(isRendererServicesInstalled()).toBe(false)
  })
})
