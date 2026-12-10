import { afterEach, beforeEach, vi } from 'vitest'
import { resetMock } from '../api/mockDb'
import type { StreamEvent } from '../api/types'

/** 测试统一使用的“当前时间”：2025-06-10 12:00（本地时间）。 */
export const NOW = new Date(2025, 5, 10, 12, 0, 0)
export const TODAY = '2025-06-10'

/**
 * mock 接口内部用 setTimeout 模拟网络延迟。
 * 每个用例使用假时钟 + 全新的种子数据，保证用例之间互不影响、执行不需要真实等待。
 */
export function useMockDb(): void {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    window.localStorage.clear()
    resetMock()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
}

/**
 * 推进假时钟直到 promise 完成，并返回其结果（失败时抛出原错误）。
 * 先挂上 then/catch 再推进时钟，避免出现“未处理的 Promise 拒绝”。
 */
export async function settle<T>(promise: Promise<T>): Promise<T> {
  const outcome = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  )
  await vi.runAllTimersAsync()
  const result = await outcome
  if (!result.ok) throw result.error
  return result.value
}

/** 消费异步生成器的全部事件；onEvent 可用于在中途取消。 */
export async function collectStream(
  stream: AsyncGenerator<StreamEvent>,
  onEvent?: (event: StreamEvent) => void,
): Promise<StreamEvent[]> {
  const events: StreamEvent[] = []
  for await (const event of stream) {
    events.push(event)
    onEvent?.(event)
  }
  return events
}
