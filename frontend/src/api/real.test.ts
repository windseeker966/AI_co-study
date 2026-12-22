import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSession, listSessions } from './real'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('会话标题空值兼容', () => {
  it('createSession 返回的 null 标题按“新会话”处理', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            session_id: 'ses_1',
            session_type: 'text',
            title: null,
            message_count: 0,
            start_time: '2026-12-19T10:00:00',
            last_message_at: '2026-12-19T10:00:00',
          }),
          { status: 201 },
        ),
      ),
    )
    await expect(createSession()).resolves.toMatchObject({ title: '新会话' })
  })

  it('listSessions 返回的 null 标题按“新会话”处理', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                session_id: 'ses_1',
                session_type: 'text',
                title: null,
                message_count: 0,
                start_time: '2026-12-19T10:00:00',
                last_message_at: '2026-12-19T10:00:00',
              },
            ],
            total: 1,
            page: 1,
            page_size: 100,
          }),
          { status: 200 },
        ),
      ),
    )
    const page = await listSessions({ page_size: 100 })
    expect(page.items[0].title).toBe('新会话')
  })
})
