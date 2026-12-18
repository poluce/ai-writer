/** 任务页签上的运行中数量：只统计正在跑或等待中的任务。 */
export function runningTaskCount(runs: ReadonlyArray<{ status?: string }>): number {
  return runs.filter(r => r.status === 'running' || r.status === 'waiting').length
}
