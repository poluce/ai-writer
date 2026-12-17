/**
 * 应用自有的运行时上下文。
 *
 * Pi 1.10 移除了实验性 harness，也不再导出旧的 `Context` / `BACKGROUND_CONTEXT`。
 * Vela 只需要一个可选的取消信号；这个最小接口覆盖文件围栏、Pi 侧无取消
 * 操作与测试。
 */
export interface PiRuntimeContext {
  readonly abortSignal?: AbortSignal
}

/** 不携带取消信号的常驻上下文（原本来自 pi-agent-core 的 BACKGROUND_CONTEXT）。 */
export const BACKGROUND_CONTEXT: PiRuntimeContext = Object.freeze({})
