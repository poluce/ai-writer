import { describe, expect, it } from 'vitest'

import { SerialTaskQueue } from '../../../../../../electron/pi/agent-conversation/serial-task-queue'

describe('SerialTaskQueue', () => {
  it('runs queued operations strictly in FIFO order, waiting for async predecessors', async () => {
    const queue = new SerialTaskQueue()
    const events: string[] = []

    const first = queue.run(async () => {
      events.push('first:start')
      await Promise.resolve()
      await Promise.resolve()
      events.push('first:end')
      return 'first-result'
    })
    const second = queue.run(async () => {
      events.push('second:start')
      return 'second-result'
    })
    const third = queue.run(async () => {
      events.push('third:start')
      return 'third-result'
    })

    expect(await Promise.all([first, second, third])).toEqual(['first-result', 'second-result', 'third-result'])
    expect(events).toEqual(['first:start', 'first:end', 'second:start', 'third:start'])
  })

  it('propagates each failure to its own caller without poisoning later operations', async () => {
    const queue = new SerialTaskQueue()
    const events: string[] = []

    const first = queue.run(async () => {
      events.push('first')
      throw new Error('first failed')
    })
    const second = queue.run<string>(() => {
      events.push('second-sync-throw')
      throw new Error('second failed synchronously')
    })
    const third = queue.run(async () => {
      events.push('third')
      return 'recovered'
    })

    await expect(first).rejects.toThrow('first failed')
    await expect(second).rejects.toThrow('second failed synchronously')
    await expect(third).resolves.toBe('recovered')
    expect(events).toEqual(['first', 'second-sync-throw', 'third'])
  })

  it('keeps independent queues independent so one blocked queue does not stall another', async () => {
    const indexQueue = new SerialTaskQueue()
    const mutationQueue = new SerialTaskQueue()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })

    let mutationStarted = false
    const blocked = indexQueue.run(async () => {
      await gate
      return 'index-done'
    })
    // 两个独立队列互不阻塞：一个队列被挂起时，另一个队列仍能完成自己的任务。
    const parallel = mutationQueue.run(async () => {
      mutationStarted = true
      return 'mutation-done'
    })

    await expect(parallel).resolves.toBe('mutation-done')
    expect(mutationStarted).toBe(true)
    release()
    await expect(blocked).resolves.toBe('index-done')
  })

  it('executes operations queued from inside a previous operation after that operation settles', async () => {
    const queue = new SerialTaskQueue()
    const events: string[] = []
    let inner: Promise<string> | undefined

    const outer = queue.run(async () => {
      events.push('outer:start')
      inner = queue.run(async () => {
        events.push('inner')
        return 'inner-result'
      })
      events.push('outer:end')
      return 'outer-result'
    })

    await expect(outer).resolves.toBe('outer-result')
    await expect(inner).resolves.toBe('inner-result')
    expect(events).toEqual(['outer:start', 'outer:end', 'inner'])
  })
})
