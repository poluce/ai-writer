import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

import { ensureElectronNativeBinding } from '../../scripts/prepare-native-for-electron.mjs'

describe('prepare native dependencies for Electron development', () => {
  it('启动开发服务器前先检查原生模块是否与当前 Electron 版本兼容', () => {
    const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))

    expect(packageJson.scripts.predev).toBe('node scripts/prepare-native-for-electron.mjs')
  })

  it('正式发布重新构建时使用已经验证过的 Electron 原生模块准备流程', () => {
    const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))

    expect(packageJson.scripts['rebuild:electron']).toBe('node scripts/prepare-native-for-electron.mjs')
  })

  it('returns immediately when better-sqlite3 already loads in Electron', async () => {
    const probe = vi.fn().mockReturnValue({ ok: true, diagnostic: '' })
    const rebuild = vi.fn()

    await expect(ensureElectronNativeBinding({ probe, rebuild })).resolves.toEqual({
      repaired: false,
    })
    expect(probe).toHaveBeenCalledOnce()
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('只有原生模块与当前 Electron 版本不匹配时才重新构建，并验证修复后的模块可以加载', async () => {
    const probe = vi.fn()
      .mockReturnValueOnce({
        ok: false,
        diagnostic: 'NODE_MODULE_VERSION 141. This version requires NODE_MODULE_VERSION 145.',
      })
      .mockReturnValueOnce({ ok: true, diagnostic: '' })
    const rebuild = vi.fn().mockResolvedValue(undefined)

    await expect(ensureElectronNativeBinding({ probe, rebuild })).resolves.toEqual({
      repaired: true,
    })
    expect(rebuild).toHaveBeenCalledOnce()
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('stops before Vite when the rebuilt binding still cannot load in Electron', async () => {
    const probe = vi.fn().mockReturnValue({
      ok: false,
      diagnostic: 'ERR_DLOPEN_FAILED',
    })

    await expect(ensureElectronNativeBinding({
      probe,
      rebuild: vi.fn().mockResolvedValue(undefined),
    })).rejects.toThrow('ERR_DLOPEN_FAILED')
  })
})
