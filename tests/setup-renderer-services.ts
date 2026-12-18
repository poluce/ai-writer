import { afterEach, beforeEach } from 'vitest'

import {
  disposeDefaultTestRendererServices,
  installDefaultTestRendererServices,
} from './helpers/renderer-services'

/**
 * 测试默认使用与生产相同的组合根实现，但延迟到 beforeEach 再动态加载：
 * 这样测试文件里的 vi.mock('...ipc-client') 已经注册，不会被 setup 抢先加载真实传输层。
 */
beforeEach(installDefaultTestRendererServices, 30_000)

afterEach(disposeDefaultTestRendererServices)
