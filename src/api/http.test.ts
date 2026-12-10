import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './errors'
import { query, request } from './http'

describe('query', () => {
  it('忽略空值并拼接查询串', () => {
    expect(query({ page: 2, q: '数学', tag: '', x: undefined, y: null })).toBe('?page=2&q=%E6%95%B0%E5%AD%A6')
  })

  it('全部为空时返回空字符串', () => {
    expect(query({ a: undefined })).toBe('')
  })
})

describe('request', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('成功时返回 JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(request('/ping')).resolves.toEqual({ ok: 1 })
    expect(fetchMock).toHaveBeenCalledWith('/api/ping', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('非 2xx 时抛出带后端 code/message 的 ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'E_NOT_FOUND', message: '资源不存在' }), { status: 404 }),
      ),
    )

    const error = await request('/missing').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'E_NOT_FOUND', message: '资源不存在', status: 404 })
  })

  it('204 时返回 undefined', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    await expect(request('/empty')).resolves.toBeUndefined()
  })
})
