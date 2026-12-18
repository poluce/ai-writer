import { beforeEach } from 'vitest'

/**
 * Renderer tests assert the Chinese-first product copy by default. Keep that
 * test baseline independent from the runner's operating-system locale.
 */
export async function resetTestLocale(): Promise<void> {
  // 延迟加载：locale-store 现在依赖领域 IPC 客户端；测试文件的 vi.mock('ipc-client')
  // 必须先注册，setup 静态导入不能抢先加载真实传输层。
  const { useLocaleStore } = await import('../src/stores/locale-store')
  useLocaleStore.setState({ locale: 'zh-CN', initialized: false })
}

beforeEach(resetTestLocale)
