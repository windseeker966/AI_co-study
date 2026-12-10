import { describe, expect, it } from 'vitest'
import {
  deleteDocument,
  getDocument,
  listChunks,
  listDocuments,
  reindexDocument,
  uploadDocument,
} from './mock'
import { db } from './mockDb'
import { settle, useMockDb } from '../test/mockHelpers'

useMockDb()

const MB = 1024 * 1024

/** 构造指定大小的文件；用 defineProperty 伪造 size，避免真的分配大内存。 */
function fakeFile(name: string, size = 120000): File {
  const file = new File(['x'], name)
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('listDocuments', () => {
  it('默认每页 10 条，按上传时间倒序', async () => {
    const page = await settle(listDocuments({}))
    expect(page).toMatchObject({ total: 7, page: 1, page_size: 10 })
    const times = page.items.map((doc) => doc.uploaded_at)
    expect(times).toEqual([...times].sort().reverse())
  })

  it('按状态筛选', async () => {
    const page = await settle(listDocuments({ state: 'failed' }))
    expect(page.items.map((doc) => doc.doc_id)).toEqual(['doc_en'])
  })

  it('按文件名关键字筛选（不区分大小写）', async () => {
    const page = await settle(listDocuments({ keyword: '.PDF' }))
    expect(page.items.every((doc) => doc.doc_name.endsWith('.pdf'))).toBe(true)
    expect(page.total).toBe(4)
  })
})

describe('uploadDocument 校验', () => {
  it.each(['a.exe', 'a.doc', 'noext'])('不支持的类型 %s 报 E_FILE_TYPE', async (name) => {
    await expect(settle(uploadDocument(fakeFile(name)))).rejects.toMatchObject({ code: 'E_FILE_TYPE' })
  })

  it.each(['a.pdf', 'a.DOCX', 'a.pptx', 'a.txt', 'a.md'])('支持的类型 %s（扩展名不区分大小写）', async (name) => {
    await expect(settle(uploadDocument(fakeFile(name)))).resolves.toMatchObject({ doc_state: 'indexed' })
  })

  it('边界值：恰好 30MB 可以上传，多 1 字节报 E_FILE_SIZE', async () => {
    await expect(settle(uploadDocument(fakeFile('ok.pdf', 30 * MB)))).resolves.toBeTruthy()
    await expect(settle(uploadDocument(fakeFile('big.pdf', 30 * MB + 1)))).rejects.toMatchObject({
      code: 'E_FILE_SIZE',
    })
  })
})

describe('uploadDocument 正常与重名处理', () => {
  it('新文档插到最前，分块数至少为 6', async () => {
    const doc = await settle(uploadDocument(fakeFile('新资料.md', 100)))
    expect(db().documents[0]).toBe(doc)
    expect(doc).toMatchObject({ doc_name: '新资料.md', file_type: 'md', chunk_count: 6, fail_reason: null })
  })

  it('分块数随文件大小增长', async () => {
    const doc = await settle(uploadDocument(fakeFile('大文件.pdf', 600000)))
    expect(doc.chunk_count).toBe(10)
  })

  it('重名且策略为 reject（默认）时报 E_CONFLICT', async () => {
    await expect(settle(uploadDocument(fakeFile('数据结构讲义.pdf')))).rejects.toMatchObject({
      code: 'E_CONFLICT',
      message: '已存在同名文档“数据结构讲义.pdf”',
    })
  })

  it('策略为 keep 时自动编号为 (2)、(3)…', async () => {
    const first = await settle(uploadDocument(fakeFile('数据结构讲义.pdf'), 'keep'))
    const second = await settle(uploadDocument(fakeFile('数据结构讲义.pdf'), 'keep'))
    expect(first.doc_name).toBe('数据结构讲义 (2).pdf')
    expect(second.doc_name).toBe('数据结构讲义 (3).pdf')
    expect(db().documents).toHaveLength(9)
  })

  it('策略为 overwrite 时更新原文档而不新增', async () => {
    const before = db().documents.length
    const doc = await settle(uploadDocument(fakeFile('英语阅读材料.pdf', 2 * MB), 'overwrite'))
    expect(doc.doc_id).toBe('doc_en')
    expect(doc).toMatchObject({ doc_state: 'indexed', fail_reason: null, file_size: 2 * MB })
    expect(db().documents).toHaveLength(before)
  })
})

describe('getDocument / listChunks / reindexDocument', () => {
  it('getDocument 返回文档，不存在时报 404', async () => {
    await expect(settle(getDocument('doc_ds'))).resolves.toMatchObject({ doc_name: '数据结构讲义.pdf' })
    await expect(settle(getDocument('nope'))).rejects.toMatchObject({ status: 404 })
  })

  it('listChunks 分页返回分块，total 为分块总数', async () => {
    const page = await settle(listChunks('doc_la', { page: 3, page_size: 20 }))
    expect(page.total).toBe(48)
    expect(page.items).toHaveLength(8)
    expect(page.items[0].chunk_no).toBe(41)
  })

  it('listChunks 文档不存在时报 404', async () => {
    await expect(settle(listChunks('nope'))).rejects.toMatchObject({ status: 404 })
  })

  it('reindexDocument 把失败文档改为已索引并清除失败原因', async () => {
    const doc = await settle(reindexDocument('doc_en'))
    expect(doc).toMatchObject({ doc_state: 'indexed', fail_reason: null })
    expect(doc.chunk_count).toBeGreaterThanOrEqual(6)
  })

  it('reindexDocument 文档不存在时报 404', async () => {
    await expect(settle(reindexDocument('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('deleteDocument', () => {
  it('删除文档，并把历史消息里对它的引用置为 doc_id = null', async () => {
    db().messages[0].citations = [
      { ref_no: 1, doc_id: 'doc_ds', doc_name: '数据结构讲义.pdf', hit_chunk: '…', score: 0.9, page_no: 1 },
      { ref_no: 2, doc_id: 'doc_la', doc_name: '线性代数笔记.docx', hit_chunk: '…', score: 0.8, page_no: null },
    ]
    await settle(deleteDocument('doc_ds'))

    expect(db().documents.some((doc) => doc.doc_id === 'doc_ds')).toBe(false)
    const citations = db().messages[0].citations!
    expect(citations[0]).toMatchObject({ doc_id: null, doc_name: '数据结构讲义.pdf' })
    expect(citations[1].doc_id).toBe('doc_la')
  })

  it('文档不存在时报 404', async () => {
    await expect(settle(deleteDocument('nope'))).rejects.toMatchObject({ status: 404 })
  })
})
