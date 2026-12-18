import { ApiError } from './errors'
import type { StreamEvent } from './types'

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

async function toApiError(response: Response): Promise<ApiError> {
  let code = 'E_INTERNAL'
  let message = `请求失败（${response.status}），请稍后重试`
  try {
    const body = (await response.json()) as { code?: string; message?: string }
    if (body?.code) code = body.code
    if (body?.message) message = body.message
  } catch {
    /* 非 JSON 错误体按状态码给出通用文案 */
  }
  if (response.status === 504 && !message.includes('超时')) message = '请求超时，请重试'
  return new ApiError(code, message, response.status)
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 30000,
): Promise<T> {
  const controller = new AbortController()
  const external = init.signal
  const abortFromOutside = () => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', abortFromOutside, { once: true })
  }
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', JSON_HEADERS['Content-Type'])
  }

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    })
    if (!response.ok) throw await toApiError(response)
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  } catch (error) {
    if (controller.signal.aborted && !external?.aborted) {
      throw new ApiError('E_TIMEOUT', '请求超时，请重试', 504)
    }
    throw error
  } finally {
    window.clearTimeout(timer)
    external?.removeEventListener('abort', abortFromOutside)
  }
}

export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

export async function uploadFile<T>(
  path: string,
  file: File,
  fields: Record<string, string> = {},
  timeoutMs = 120000,
): Promise<T> {
  const form = new FormData()
  form.append('file', file)
  Object.entries(fields).forEach(([key, value]) => form.append(key, value))
  return request<T>(path, { method: 'POST', body: form }, timeoutMs)
}

/* ---------------- SSE ---------------- */
function parseBlock(block: string): StreamEvent | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
  }
  if (!dataLines.length) return null
  try {
    const data = JSON.parse(dataLines.join('\n'))
    if (event === 'meta' || event === 'delta' || event === 'citations' || event === 'done' || event === 'error') {
      return { event, data } as StreamEvent
    }
  } catch {
    /* 未知或损坏的事件直接忽略 */
  }
  return null
}

export async function* streamEvents(
  path: string,
  body: unknown,
  signal?: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw await toApiError(response)
  if (!response.body) throw new ApiError('E_INTERNAL', '回答流不可用，请重试', 500)

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let match = /\r?\n\r?\n/.exec(buffer)
      while (match) {
        const block = buffer.slice(0, match.index)
        buffer = buffer.slice(match.index + match[0].length)
        const parsed = parseBlock(block)
        if (parsed) yield parsed
        match = /\r?\n\r?\n/.exec(buffer)
      }
    }
    if (buffer.trim()) {
      const parsed = parseBlock(buffer)
      if (parsed) yield parsed
    }
  } finally {
    reader.releaseLock()
  }
}
