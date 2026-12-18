/**
 * 串行异步队列：后续任务只在前一个任务 settle 后开始；前一个任务的失败不会阻断队列，
 * 且每个调用方各自收到自己任务的真实结果/错误。
 *
 * 会话索引锁与变更队列都基于这个原语；两者必须是各自独立的实例（索引锁内可再次读取索引，
 * 但变更队列内调用索引锁不能与外部变更队列共用同一条链）。
 */
export class SerialTaskQueue {
  private tail: Promise<void> = Promise.resolve()

  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation)
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }
}
