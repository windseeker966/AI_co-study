import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeedState, db, generateChunks, resetMock, save } from './mockDb'
import type { DocumentItem } from './types'
import { NOW, TODAY } from '../test/mockHelpers'

const STORAGE_KEY = 'ai-study-helper-mock-v7'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  window.localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('createSeedState 种子数据', () => {
  it('包含各类演示数据', () => {
    const state = createSeedState()
    expect(state.sessions).toHaveLength(4)
    expect(state.documents).toHaveLength(7)
    expect(state.agents).toHaveLength(5)
    expect(state.templates).toHaveLength(5)
    expect(state.mistakes).toHaveLength(126)
    expect(state.goals).toHaveLength(2)
    expect(state.currentAgentId).toBe('agt_patient')
    expect(state.profile.enabled).toBe(true)
  })

  it('每次调用都生成独立的新对象', () => {
    const a = createSeedState()
    const b = createSeedState()
    a.sessions.pop()
    expect(b.sessions).toHaveLength(4)
  })

  it('错题的编号唯一，前 8 道今天到期', () => {
    const { mistakes } = createSeedState()
    expect(new Set(mistakes.map((item) => item.wrong_id)).size).toBe(mistakes.length)
    const due = mistakes.filter(
      (item) => item.master_state !== 'mastered' && item.next_review !== null && item.next_review <= TODAY,
    )
    expect(due).toHaveLength(8)
  })

  it('当前智能体存在于智能体列表中', () => {
    const state = createSeedState()
    expect(state.agents.some((agent) => agent.agent_id === state.currentAgentId)).toBe(true)
  })
})

describe('db / save / resetMock', () => {
  it('save 把当前状态写入 localStorage', () => {
    resetMock()
    db().currentAgentId = 'agt_exam'
    save()
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)
    expect(stored.currentAgentId).toBe('agt_exam')
  })

  it('resetMock 恢复种子数据并覆盖本地存储', () => {
    resetMock()
    db().sessions.length = 0
    save()
    resetMock()
    expect(db().sessions).toHaveLength(4)
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).sessions).toHaveLength(4)
  })

  it('localStorage 写满（抛异常）时 save 不影响调用方', () => {
    resetMock()
    // 不能直接在 localStorage 实例上打桩（会被当成存储项），所以对其原型打桩
    const storageProto = Object.getPrototypeOf(window.localStorage) as Storage
    vi.spyOn(storageProto, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => save()).not.toThrow()
  })
})

describe('首次加载（每个用例重新导入模块以清空内存缓存）', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('本地没有数据时生成种子数据并写入 localStorage', async () => {
    const fresh = await import('./mockDb')
    expect(fresh.db().sessions).toHaveLength(4)
    expect(window.localStorage.getItem(STORAGE_KEY)).not.toBeNull()
  })

  it('本地已有数据时直接读取', async () => {
    const custom = { ...createSeedState(), currentAgentId: 'agt_concise' }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(custom))
    const fresh = await import('./mockDb')
    expect(fresh.db().currentAgentId).toBe('agt_concise')
  })

  it('本地数据损坏时退回种子数据', async () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json')
    const fresh = await import('./mockDb')
    expect(fresh.db().currentAgentId).toBe('agt_patient')
  })

  it('多次调用 db() 返回同一个对象（内存缓存）', async () => {
    const fresh = await import('./mockDb')
    expect(fresh.db()).toBe(fresh.db())
  })
})

describe('generateChunks', () => {
  const doc = (patch: Partial<DocumentItem>): DocumentItem => ({
    doc_id: 'doc_x',
    doc_name: '其他资料.pdf',
    file_type: 'pdf',
    file_size: 1000,
    doc_state: 'indexed',
    chunk_count: 3,
    fail_reason: null,
    uploaded_at: '2025-06-10T00:00:00',
    ...patch,
  })

  it('块数等于文档的 chunk_count，编号从 1 开始', () => {
    const chunks = generateChunks(doc({ chunk_count: 5 }))
    expect(chunks).toHaveLength(5)
    expect(chunks.map((chunk) => chunk.chunk_no)).toEqual([1, 2, 3, 4, 5])
    expect(chunks[0].chunk_id).toBe('chk_doc_x_1')
  })

  it('chunk_count 为 0 时返回空数组（边界值）', () => {
    expect(generateChunks(doc({ chunk_count: 0 }))).toEqual([])
  })

  it('PDF 有页码，其他类型页码为 null', () => {
    expect(generateChunks(doc({ file_type: 'pdf' }))[0].page_no).toBe(41)
    expect(generateChunks(doc({ file_type: 'txt' }))[0].page_no).toBeNull()
  })

  it('按文档名匹配对应学科的示例文本，匹配不到时使用通用文本', () => {
    expect(generateChunks(doc({ doc_name: '线性代数笔记.docx' }))[0].chunk_text).toContain('矩阵')
    expect(generateChunks(doc({ doc_name: '其他资料.pdf' }))[0].chunk_text).toContain('标题路径')
  })

  it('预览不超过 80 个字符，且是全文的前缀', () => {
    for (const chunk of generateChunks(doc({ chunk_count: 2 }))) {
      expect(chunk.preview.length).toBeLessThanOrEqual(80)
      expect(chunk.chunk_text.startsWith(chunk.preview)).toBe(true)
    }
  })
})

describe('种子会话与消息一致', () => {
  it('每个会话的消息数、起止时间与实际消息一致，且没有空会话', () => {
    const { sessions, messages } = createSeedState()
    for (const session of sessions) {
      const own = messages
        .filter((message) => message.session_id === session.session_id)
        .map((message) => message.created_at)
        .sort()
      expect(own.length).toBeGreaterThan(0)
      expect(session.message_count).toBe(own.length)
      expect(session.start_time).toBe(own[0])
      expect(session.last_message_at).toBe(own[own.length - 1])
    }
  })
})
