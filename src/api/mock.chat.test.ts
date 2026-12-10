import { describe, expect, it } from 'vitest'
import {
  createSession,
  deleteSession,
  explainVision,
  listMessages,
  listSessions,
  recognizeVision,
  renameSession,
  saveVisionSession,
  sendMessageStream,
  transcribeAudio,
  uploadVisionImage,
} from './mock'
import { db } from './mockDb'
import type { StreamEvent } from './types'
import { collectStream, settle, useMockDb } from '../test/mockHelpers'

useMockDb()

const textInput = (content: string, extra: Record<string, unknown> = {}) => ({
  content,
  msg_type: 'text' as const,
  retrieval_enabled: false,
  ...extra,
})

describe('listSessions', () => {
  it('按最后消息时间倒序返回全部会话', async () => {
    const page = await settle(listSessions({}))
    expect(page.total).toBe(4)
    const times = page.items.map((item) => item.last_message_at)
    expect(times).toEqual([...times].sort().reverse())
  })

  it('按会话类型筛选', async () => {
    const page = await settle(listSessions({ type: 'image' }))
    expect(page.items.map((item) => item.session_id)).toEqual(['ses_linear'])
  })

  it('按标题关键字筛选（去掉首尾空格）', async () => {
    const page = await settle(listSessions({ keyword: '  极限 ' }))
    expect(page.items.map((item) => item.session_id)).toEqual(['ses_limit'])
  })

  it('关键字只有空格时不筛选', async () => {
    expect((await settle(listSessions({ keyword: '   ' }))).total).toBe(4)
  })

  it('分页：total 是筛选后的总数，items 是当前页', async () => {
    const page = await settle(listSessions({ page: 2, page_size: 3 }))
    expect(page).toMatchObject({ total: 4, page: 2, page_size: 3 })
    expect(page.items).toHaveLength(1)
  })
})

describe('createSession', () => {
  it('未传标题时默认为“新会话”，并插到列表最前', async () => {
    const session = await settle(createSession())
    expect(session).toMatchObject({ title: '新会话', session_type: 'text', message_count: 0 })
    expect(session.session_id).toMatch(/^ses_/)
    expect(db().sessions[0]).toBe(session)
  })

  it('标题去掉首尾空格；全是空格时也使用默认标题', async () => {
    expect((await settle(createSession('  复习  '))).title).toBe('复习')
    expect((await settle(createSession('   '))).title).toBe('新会话')
  })
})

describe('renameSession', () => {
  it('成功修改标题', async () => {
    const session = await settle(renameSession('ses_limit', ' 极限专题 '))
    expect(session.title).toBe('极限专题')
  })

  it('标题为空时报 E_VALIDATION', async () => {
    await expect(settle(renameSession('ses_limit', '  '))).rejects.toMatchObject({
      code: 'E_VALIDATION',
      message: '会话标题不能为空',
    })
  })

  it('边界值：60 字可以，61 字报错', async () => {
    await expect(settle(renameSession('ses_limit', 'a'.repeat(60)))).resolves.toBeTruthy()
    await expect(settle(renameSession('ses_limit', 'a'.repeat(61)))).rejects.toMatchObject({
      message: '会话标题不能超过 60 字',
    })
  })

  it('会话不存在时报 404', async () => {
    await expect(settle(renameSession('nope', 'x'))).rejects.toMatchObject({ code: 'E_NOT_FOUND', status: 404 })
  })
})

describe('deleteSession', () => {
  it('同时删除会话及其全部消息', async () => {
    expect(db().messages.some((item) => item.session_id === 'ses_limit')).toBe(true)
    await settle(deleteSession('ses_limit'))
    expect(db().sessions.some((item) => item.session_id === 'ses_limit')).toBe(false)
    expect(db().messages.some((item) => item.session_id === 'ses_limit')).toBe(false)
  })

  it('会话不存在时报 404', async () => {
    await expect(settle(deleteSession('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('listMessages', () => {
  it('按时间正序返回，消息数少于 limit 时没有更多', async () => {
    const page = await settle(listMessages('ses_blackred'))
    const times = page.items.map((item) => item.created_at)
    expect(times).toEqual([...times].sort())
    expect(page.has_more).toBe(false)
    expect(page.next_before).toBeNull()
  })

  it('limit + before 实现向前翻页', async () => {
    const all = (await settle(listMessages('ses_blackred'))).items
    const latest = await settle(listMessages('ses_blackred', { limit: 2 }))
    expect(latest.items).toEqual(all.slice(-2))
    expect(latest.has_more).toBe(true)
    expect(latest.next_before).toBe(latest.items[0].msg_id)

    const older = await settle(listMessages('ses_blackred', { limit: 2, before: latest.next_before }))
    expect(older.items).toEqual(all.slice(-4, -2))
  })

  it('before 指向不存在的消息时从最新开始', async () => {
    const page = await settle(listMessages('ses_blackred', { before: 'msg_unknown' }))
    expect(page.items.length).toBeGreaterThan(0)
  })

  it('会话不存在时报 404', async () => {
    await expect(settle(listMessages('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('sendMessageStream 输入校验', () => {
  const run = (input: Parameters<typeof sendMessageStream>[1], sessionId = 'ses_limit') =>
    settle(collectStream(sendMessageStream(sessionId, input)))

  it('会话不存在', async () => {
    await expect(run(textInput('hi'), 'nope')).rejects.toMatchObject({ code: 'E_NOT_FOUND' })
  })

  it('边界值：4000 字可以，4001 字报错', async () => {
    await expect(run(textInput('a'.repeat(4000)))).resolves.toBeTruthy()
    await expect(run(textInput('a'.repeat(4001)))).rejects.toMatchObject({ message: '提问超过 4000 字' })
  })

  it('文本消息内容不能为空', async () => {
    await expect(run(textInput('  '))).rejects.toMatchObject({ message: '提问内容不能为空' })
  })

  it('语音消息必须带录音文件', async () => {
    await expect(run({ ...textInput(''), msg_type: 'voice' })).rejects.toMatchObject({
      message: '语音消息缺少录音文件',
    })
  })

  it('图片消息必须带图片文件', async () => {
    await expect(run({ ...textInput(''), msg_type: 'image' })).rejects.toMatchObject({
      message: '图片消息缺少图片文件',
    })
  })
})

describe('sendMessageStream 正常流程', () => {
  it('事件顺序为 meta → 若干 delta → citations → done，delta 拼起来是完整回答', async () => {
    const events = await settle(collectStream(sendMessageStream('ses_limit', textInput('极限怎么求'))))
    const kinds = events.map((event) => event.event)
    expect(kinds[0]).toBe('meta')
    expect(kinds.slice(-2)).toEqual(['citations', 'done'])
    expect(kinds.slice(1, -2).every((kind) => kind === 'delta')).toBe(true)

    const text = events
      .filter((event): event is Extract<StreamEvent, { event: 'delta' }> => event.event === 'delta')
      .map((event) => event.data.text)
      .join('')
    const saved = db().messages.find((item) => item.msg_id === (events[0].data as { assistant_msg_id: string }).assistant_msg_id)
    expect(saved?.content).toBe(text)
    expect(text).toContain('洛必达')
  })

  it('保存一问一答两条消息，并更新会话的消息数与时间', async () => {
    const before = db().messages.filter((item) => item.session_id === 'ses_limit').length
    await settle(collectStream(sendMessageStream('ses_limit', textInput('hello'))))
    const session = db().sessions.find((item) => item.session_id === 'ses_limit')!
    expect(session.message_count).toBe(before + 2)
    expect(session.last_message_at).toBe('2025-06-10T12:00:00')
  })

  it('“新会话”在首次提问后用问题前 20 个字命名', async () => {
    const session = await settle(createSession())
    await settle(collectStream(sendMessageStream(session.session_id, textInput('一二三四五六七八九十一二三四五六七八九十多余部分'))))
    expect(db().sessions[0].title).toBe('一二三四五六七八九十一二三四五六七八九十')
  })

  it('已有标题的会话不会被改名', async () => {
    await settle(collectStream(sendMessageStream('ses_limit', textInput('随便问问'))))
    expect(db().sessions.find((item) => item.session_id === 'ses_limit')!.title).toBe('函数极限复习')
  })

  it('关闭检索时没有引用，回答模式为 general', async () => {
    const events = await settle(collectStream(sendMessageStream('ses_limit', textInput('hi'))))
    expect(events.find((event) => event.event === 'citations')!.data).toEqual({ citations: [] })
    expect(events[events.length - 1].data).toMatchObject({ mode: 'general', finish_reason: 'stop' })
  })

  it('开启检索时最多引用 3 篇已索引文档，模式为 kb', async () => {
    const events = await settle(
      collectStream(sendMessageStream('ses_limit', textInput('红黑树', { retrieval_enabled: true }))),
    )
    const { citations } = events.find((event) => event.event === 'citations')!.data as {
      citations: Array<{ doc_id: string; ref_no: number }>
    }
    expect(citations).toHaveLength(3)
    expect(citations.map((item) => item.ref_no)).toEqual([1, 2, 3])
    const indexed = new Set(db().documents.filter((doc) => doc.doc_state === 'indexed').map((doc) => doc.doc_id))
    expect(citations.every((item) => indexed.has(item.doc_id))).toBe(true)
    expect(events[events.length - 1].data).toMatchObject({ mode: 'kb' })
  })

  it('指定 document_ids 时只引用这些文档（未索引的文档会被排除）', async () => {
    const events = await settle(
      collectStream(
        sendMessageStream(
          'ses_limit',
          textInput('hi', { retrieval_enabled: true, document_ids: ['doc_la', 'doc_en'] }),
        ),
      ),
    )
    const { citations } = events.find((event) => event.event === 'citations')!.data as {
      citations: Array<{ doc_id: string }>
    }
    expect(citations.map((item) => item.doc_id)).toEqual(['doc_la'])
  })

  it('记住该会话的检索开关状态', async () => {
    await settle(collectStream(sendMessageStream('ses_limit', textInput('hi', { retrieval_enabled: true }))))
    expect(db().retrievalBySession.ses_limit).toBe(true)
  })

  it('未指定 agent_id 时使用当前智能体', async () => {
    const events = await settle(collectStream(sendMessageStream('ses_limit', textInput('hi'))))
    expect(events[0].data).toMatchObject({ agent_id: 'agt_patient' })
  })
})

describe('sendMessageStream 取消', () => {
  it('开始前已取消：不产生任何事件，也不保存消息', async () => {
    const before = db().messages.length
    const controller = new AbortController()
    controller.abort()
    const events = await settle(collectStream(sendMessageStream('ses_limit', textInput('hi'), controller.signal)))
    expect(events).toEqual([])
    expect(db().messages.length).toBe(before)
  })

  it('收到第一段回答后取消：流立即结束，不保存消息', async () => {
    const before = db().messages.length
    const controller = new AbortController()
    const events = await settle(
      collectStream(sendMessageStream('ses_limit', textInput('hi'), controller.signal), (event) => {
        if (event.event === 'delta') controller.abort()
      }),
    )
    expect(events.map((event) => event.event)).toEqual(['meta', 'delta'])
    expect(db().messages.length).toBe(before)
  })
})

describe('语音与识图', () => {
  it('transcribeAudio 返回转写文本并回传时长', async () => {
    const result = await settle(transcribeAudio(new Blob(), 3200))
    expect(result).toMatchObject({ duration_ms: 3200, confidence: 0.92 })
    expect(result.text).toBeTruthy()
    expect(result.voice_file).toMatch(/^file_/)
  })

  it('uploadVisionImage 只接受 JPG / PNG', async () => {
    const gif = new File(['x'], 'a.gif', { type: 'image/gif' })
    await expect(settle(uploadVisionImage(gif))).rejects.toMatchObject({ code: 'E_FILE_TYPE' })
  })

  it('uploadVisionImage 拒绝超过 10MB 的图片', async () => {
    const big = new File(['x'], 'a.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 })
    await expect(settle(uploadVisionImage(big))).rejects.toMatchObject({ code: 'E_FILE_SIZE' })
  })

  it('recognizeVision 返回识别文本与公式', async () => {
    const result = await settle(recognizeVision('file_1'))
    expect(result.text).toContain('x^2+2x+1=0')
    expect(result.formulas.length).toBeGreaterThan(0)
  })

  it('explainVision 返回讲解和引用', async () => {
    const result = await settle(
      explainVision({ image_file: 'file_1', recognized_text: 't', formulas: [] }),
    )
    expect(result.explanation).toContain('判别式')
    expect(result.citations.length).toBeLessThanOrEqual(3)
  })

  it('saveVisionSession 新建识图会话（标题取前 20 字）并保存两条消息', async () => {
    const { session_id, msg_id } = await settle(
      saveVisionSession({
        image_file: 'file_1',
        recognized_text: '求方程的根并说明判别式的含义以及几何意义是什么',
        explanation: '讲解内容',
        citations: [],
      }),
    )
    const session = db().sessions[0]
    expect(session).toMatchObject({ session_id, session_type: 'image', message_count: 2 })
    expect(Array.from(session.title)).toHaveLength(20)
    const messages = db().messages.filter((item) => item.session_id === session_id)
    expect(messages.map((item) => item.role)).toEqual(['user', 'assistant'])
    expect(messages[1]).toMatchObject({ msg_id, content: '讲解内容' })
  })

  it('识别文本为空时使用“识图会话”作为标题', async () => {
    await settle(saveVisionSession({ image_file: 'f', recognized_text: '', explanation: '', citations: [] }))
    expect(db().sessions[0].title).toBe('识图会话')
  })
})
