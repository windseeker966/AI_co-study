import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './errors'
import { query, request, streamEvents, uploadFile } from './http'
import type { StreamEvent } from './types'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** 桩：替换全局 fetch，返回给定响应。 */
function stubFetch(response: Response | (() => Response)) {
  const fetchMock = vi.fn().mockImplementation(async () =>
    typeof response === 'function' ? response() : response,
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** 桩：一个永不返回、只在 signal 取消时以 AbortError 拒绝的 fetch。 */
function stubHangingFetch() {
  const fetchMock = vi.fn().mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        const abort = () => reject(new DOMException('aborted', 'AbortError'))
        // 与真实 fetch 一致：signal 已取消时立即拒绝
        if (init.signal?.aborted) abort()
        else init.signal?.addEventListener('abort', abort)
      }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** 把若干字符串片段包装成 SSE 响应体，用于模拟分片到达。 */
function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)))
      controller.close()
    },
  })
  return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } })
}

async function collect(iterable: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const events: StreamEvent[] = []
  for await (const event of iterable) events.push(event)
  return events
}

describe('query', () => {
  it('忽略空值并拼接查询串', () => {
    expect(query({ page: 2, q: '数学', tag: '', x: undefined, y: null })).toBe('?page=2&q=%E6%95%B0%E5%AD%A6')
  })

  it('全部为空时返回空字符串', () => {
    expect(query({ a: undefined })).toBe('')
  })

  it('布尔值 false 与数字 0 不会被当作空值', () => {
    expect(query({ enabled: false, page: 0 })).toBe('?enabled=false&page=0')
  })
})

describe('request', () => {
  it('成功时返回 JSON', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify({ ok: 1 }), { status: 200 }))

    await expect(request('/ping')).resolves.toEqual({ ok: 1 })
    expect(fetchMock).toHaveBeenCalledWith('/api/ping', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('有 JSON 请求体时自动加上 Content-Type', async () => {
    const fetchMock = stubFetch(new Response('{}', { status: 200 }))
    await request('/x', { method: 'POST', body: JSON.stringify({ a: 1 }) })
    const headers = fetchMock.mock.calls[0][1].headers as Headers
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it('不覆盖调用方显式指定的 Content-Type', async () => {
    const fetchMock = stubFetch(new Response('{}', { status: 200 }))
    await request('/x', { method: 'POST', body: 'a=1', headers: { 'Content-Type': 'text/plain' } })
    const headers = fetchMock.mock.calls[0][1].headers as Headers
    expect(headers.get('Content-Type')).toBe('text/plain')
  })

  it('非 2xx 时抛出带后端 code/message 的 ApiError', async () => {
    stubFetch(new Response(JSON.stringify({ code: 'E_NOT_FOUND', message: '资源不存在' }), { status: 404 }))

    const error = await request('/missing').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'E_NOT_FOUND', message: '资源不存在', status: 404 })
  })

  it('错误体不是 JSON 时使用按状态码生成的通用文案', async () => {
    stubFetch(new Response('<html>Bad Gateway</html>', { status: 502 }))
    await expect(request('/x')).rejects.toMatchObject({
      code: 'E_INTERNAL',
      message: '请求失败（502），请稍后重试',
      status: 502,
    })
  })

  it('504 且文案未提到超时时统一提示“请求超时”', async () => {
    stubFetch(new Response(JSON.stringify({ code: 'E_GATEWAY', message: '网关错误' }), { status: 504 }))
    await expect(request('/x')).rejects.toMatchObject({ code: 'E_GATEWAY', message: '请求超时，请重试' })
  })

  it('204 时返回 undefined', async () => {
    stubFetch(new Response(null, { status: 204 }))
    await expect(request('/empty')).resolves.toBeUndefined()
  })

  it('超过 timeoutMs 后中止请求并抛出 E_TIMEOUT', async () => {
    vi.useFakeTimers()
    stubHangingFetch()

    const promise = request('/slow', {}, 1000)
    const assertion = expect(promise).rejects.toMatchObject({ code: 'E_TIMEOUT', status: 504 })
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
  })

  it('调用方主动取消时抛出原始 AbortError，而不是超时错误', async () => {
    stubHangingFetch()
    const controller = new AbortController()

    const promise = request('/slow', { signal: controller.signal })
    controller.abort()

    const error = await promise.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DOMException)
    expect((error as DOMException).name).toBe('AbortError')
  })

  it('传入已取消的 signal 时立即中止', async () => {
    const fetchMock = stubHangingFetch()
    const controller = new AbortController()
    controller.abort()

    await expect(request('/x', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true)
  })
})

describe('uploadFile', () => {
  it('以 multipart 表单 POST 文件和附加字段，且不手动设置 Content-Type', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify({ file_id: 'f1' }), { status: 200 }))
    const file = new File(['hello'], 'note.txt', { type: 'text/plain' })

    await expect(uploadFile('/files', file, { purpose: 'doc' })).resolves.toEqual({ file_id: 'f1' })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    const form = init.body as FormData
    expect(form).toBeInstanceOf(FormData)
    expect((form.get('file') as File).name).toBe('note.txt')
    expect(form.get('purpose')).toBe('doc')
    // FormData 的 boundary 需要浏览器自动生成，不能手动写 Content-Type
    expect((init.headers as Headers).has('Content-Type')).toBe(false)
  })
})

describe('streamEvents', () => {
  it('按顺序解析 meta / delta / citations / done 事件', async () => {
    stubFetch(
      sseResponse([
        'event: meta\ndata: {"session_id":"s1"}\n\n',
        'event: delta\ndata: {"text":"你好"}\n\n',
        'event: citations\ndata: {"citations":[]}\n\n',
        'event: done\ndata: {"finish_reason":"stop"}\n\n',
      ]),
    )

    const events = await collect(streamEvents('/chat', { q: 1 }))
    expect(events.map((event) => event.event)).toEqual(['meta', 'delta', 'citations', 'done'])
    expect(events[1].data).toEqual({ text: '你好' })
  })

  it('以 POST + JSON 发送请求体并声明接收 event-stream', async () => {
    const fetchMock = stubFetch(() => sseResponse([]))
    await collect(streamEvents('/chat', { content: 'hi' }))
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/chat')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"content":"hi"}')
    expect(init.headers).toMatchObject({ Accept: 'text/event-stream' })
  })

  it('事件被拆成多个网络分片时仍能正确拼接', async () => {
    stubFetch(sseResponse(['event: del', 'ta\ndata: {"te', 'xt":"拼接"}\n', '\n']))
    const events = await collect(streamEvents('/chat', {}))
    expect(events).toEqual([{ event: 'delta', data: { text: '拼接' } }])
  })

  it('支持 CRLF 换行，忽略注释行', async () => {
    stubFetch(sseResponse([': keep-alive\r\n\r\n', 'event: delta\r\ndata: {"text":"a"}\r\n\r\n']))
    const events = await collect(streamEvents('/chat', {}))
    expect(events).toEqual([{ event: 'delta', data: { text: 'a' } }])
  })

  it('多行 data 用换行拼接后再解析', async () => {
    stubFetch(sseResponse(['event: delta\ndata: {"text":\ndata: "多行"}\n\n']))
    const events = await collect(streamEvents('/chat', {}))
    expect(events).toEqual([{ event: 'delta', data: { text: '多行' } }])
  })

  it('忽略未知事件、损坏的 JSON 和没有 data 的块', async () => {
    stubFetch(
      sseResponse([
        'event: unknown\ndata: {}\n\n',
        'event: delta\ndata: {broken\n\n',
        'event: delta\n\n',
        'data: {"text":"默认 message 事件"}\n\n',
        'event: delta\ndata: {"text":"ok"}\n\n',
      ]),
    )
    const events = await collect(streamEvents('/chat', {}))
    expect(events).toEqual([{ event: 'delta', data: { text: 'ok' } }])
  })

  it('流结束时缓冲区里没有空行结尾的最后一个事件也会被解析', async () => {
    stubFetch(sseResponse(['event: done\ndata: {"finish_reason":"stop"}']))
    const events = await collect(streamEvents('/chat', {}))
    expect(events).toEqual([{ event: 'done', data: { finish_reason: 'stop' } }])
  })

  it('HTTP 错误时抛出 ApiError', async () => {
    stubFetch(new Response(JSON.stringify({ code: 'E_VALIDATION', message: '提问内容不能为空' }), { status: 422 }))
    await expect(collect(streamEvents('/chat', {}))).rejects.toMatchObject({
      code: 'E_VALIDATION',
      status: 422,
    })
  })

  it('响应没有 body 时抛出“回答流不可用”', async () => {
    stubFetch(new Response(null, { status: 200 }))
    await expect(collect(streamEvents('/chat', {}))).rejects.toMatchObject({
      code: 'E_INTERNAL',
      message: '回答流不可用，请重试',
    })
  })
})
