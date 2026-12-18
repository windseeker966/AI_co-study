import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  deleteDocument,
  errorMessage,
  getDocument,
  listChunks,
  listDocuments,
  reindexDocument,
  uploadDocument,
} from '../api'
import type { DocChunk, DocPage, DocState, DocumentItem } from '../api'
import { Icon } from '../components/Icon'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  EmptyState,
  InlineError,
  Pagination,
  Select,
  SkeletonLines,
  type BadgeTone,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { formatBytes } from '../utils/format'

const PAGE_SIZE = 6
const SUPPORTED = ['pdf', 'docx', 'pptx', 'txt', 'md']

const FILTER_CACHE = { keyword: '', state: '' }

interface UploadItem {
  id: string
  name: string
  size: number
  ext: string
  state: 'uploading' | 'failed'
  error?: string
}

const STATE_META: Record<DocState, { label: string; tone: BadgeTone }> = {
  pending: { label: '待解析', tone: 'warning' },
  parsed: { label: '解析中', tone: 'warning' },
  indexed: { label: '已索引', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
}

function stateMeta(state: DocState) {
  return STATE_META[state] ?? { label: state, tone: 'neutral' as BadgeTone }
}

export function LibraryPage() {
  const navigate = useNavigate()
  const toast = useToast()
  usePageMeta('知识库', '上传、查看解析状态、预览文本块')

  const [keyword, setKeyword] = useState(FILTER_CACHE.keyword)
  const [stateFilter, setStateFilter] = useState(FILTER_CACHE.state)
  const [applied, setApplied] = useState({
    keyword: FILTER_CACHE.keyword,
    state: FILTER_CACHE.state,
  })
  const [page, setPage] = useState(1)
  const [data, setData] = useState<DocPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [queue, setQueue] = useState<UploadItem[]>([])
  const [dragging, setDragging] = useState(false)
  const [conflictName, setConflictName] = useState<string | null>(null)
  const pendingConflict = useRef<{ file: File; rest: File[] } | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null)
  const [chunks, setChunks] = useState<DocChunk[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailVersion, setDetailVersion] = useState(0)
  const [reindexing, setReindexing] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const autoSelected = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const pageData = await listDocuments({
        page,
        page_size: PAGE_SIZE,
        keyword: applied.keyword || undefined,
        state: applied.state || undefined,
      })
      setData(pageData)
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [page, applied])

  useEffect(() => {
    void load()
  }, [load])

  /* URL 中的文档编号恢复或校验 */
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('doc')
    if (!param) return
    let cancelled = false
    getDocument(param)
      .then((doc) => {
        if (!cancelled) setSelectedId(doc.doc_id)
      })
      .catch(() => {
        if (cancelled) return
        toast.show('文档不存在或已被删除，已回到列表')
        navigate('/library', { replace: true })
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 无 URL 参数时默认选中首条，便于直接查看详情 */
  useEffect(() => {
    if (selectedId || autoSelected.current || !data?.items.length) return
    autoSelected.current = true
    setSelectedId(data.items[0].doc_id)
    navigate(`/library?doc=${data.items[0].doc_id}`, { replace: true })
  }, [data, selectedId, navigate])

  /* 详情与文本块 */
  useEffect(() => {
    if (!selectedId) {
      setSelectedDoc(null)
      setChunks([])
      return
    }
    let cancelled = false
    setDetailLoading(true)
    setDetailError(null)
    void (async () => {
      try {
        const doc = await getDocument(selectedId)
        if (cancelled) return
        setSelectedDoc(doc)
        const chunkPage = await listChunks(selectedId, { page_size: 100 })
        if (!cancelled) setChunks(chunkPage.items)
      } catch (error) {
        if (!cancelled) {
          setDetailError(errorMessage(error))
          setSelectedDoc(null)
        }
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, detailVersion])

  function selectDoc(docId: string) {
    setSelectedId(docId)
    navigate(`/library?doc=${docId}`, { replace: true })
  }

  function closeDetail() {
    setSelectedId(null)
    navigate('/library', { replace: true })
  }

  function applyFilters() {
    FILTER_CACHE.keyword = keyword
    FILTER_CACHE.state = stateFilter
    setPage(1)
    setApplied({ keyword, state: stateFilter })
  }

  function resetFilters() {
    setKeyword('')
    setStateFilter('')
    FILTER_CACHE.keyword = ''
    FILTER_CACHE.state = ''
    setPage(1)
    setApplied({ keyword: '', state: '' })
  }

  async function runQueue(files: File[]) {
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
      const itemId = `up_${Date.now()}_${index}`
      if (!SUPPORTED.includes(extension)) {
        setQueue((previous) => [
          ...previous,
          {
            id: itemId,
            name: file.name,
            size: file.size,
            ext: extension,
            state: 'failed',
            error: '不支持的文件类型',
          },
        ])
        continue
      }
      if (file.size > 30 * 1024 * 1024) {
        setQueue((previous) => [
          ...previous,
          {
            id: itemId,
            name: file.name,
            size: file.size,
            ext: extension,
            state: 'failed',
            error: '文件超过 30MB',
          },
        ])
        continue
      }
      setQueue((previous) => [
        ...previous,
        { id: itemId, name: file.name, size: file.size, ext: extension, state: 'uploading' },
      ])
      try {
        const doc = await uploadDocument(file)
        setQueue((previous) => previous.filter((item) => item.id !== itemId))
        toast.show(`已上传「${doc.doc_name}」并建立索引`)
        setPage(1)
        setApplied((current) => ({ ...current }))
        selectDoc(doc.doc_id)
      } catch (error) {
        if (error instanceof ApiError && error.code === 'E_CONFLICT') {
          setQueue((previous) => previous.filter((item) => item.id !== itemId))
          pendingConflict.current = { file, rest: files.slice(index + 1) }
          setConflictName(file.name)
          return
        }
        setQueue((previous) =>
          previous.map((item) =>
            item.id === itemId
              ? { ...item, state: 'failed', error: errorMessage(error) }
              : item,
          ),
        )
      }
    }
  }

  async function resolveConflict(choice: 'keep' | 'overwrite' | 'cancel') {
    const pending = pendingConflict.current
    pendingConflict.current = null
    setConflictName(null)
    if (!pending) return
    if (choice !== 'cancel') {
      const itemId = `up_${Date.now()}_dup`
      setQueue((previous) => [
        ...previous,
        {
          id: itemId,
          name: pending.file.name,
          size: pending.file.size,
          ext: pending.file.name.split('.').pop()?.toLowerCase() ?? '',
          state: 'uploading',
        },
      ])
      try {
        const doc = await uploadDocument(pending.file, choice)
        setQueue((previous) => previous.filter((item) => item.id !== itemId))
        toast.show(choice === 'overwrite' ? '已覆盖原文件并重建索引' : '已保留两份文档')
        setPage(1)
        setApplied((current) => ({ ...current }))
        selectDoc(doc.doc_id)
      } catch (error) {
        setQueue((previous) =>
          previous.map((item) =>
            item.id === itemId
              ? { ...item, state: 'failed', error: errorMessage(error) }
              : item,
          ),
        )
      }
    }
    if (pending.rest.length) await runQueue(pending.rest)
  }

  function handleFiles(list: FileList | File[]) {
    const files = Array.from(list)
    if (files.length) void runQueue(files)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer.files?.length) handleFiles(event.dataTransfer.files)
  }

  async function runReindex(doc: DocumentItem) {
    setReindexing(true)
    setDetailError(null)
    try {
      const updated = await reindexDocument(doc.doc_id)
      setSelectedDoc(updated)
      setDetailVersion((value) => value + 1)
      setApplied((current) => ({ ...current }))
      toast.show('索引已重建')
    } catch (error) {
      setDetailError(`${errorMessage(error)}。本次重建未生效，文档仍可检索。`)
    } finally {
      setReindexing(false)
    }
  }

  async function confirmDelete() {
    if (!selectedDoc) return
    setDeleteBusy(true)
    try {
      await deleteDocument(selectedDoc.doc_id)
      setDeleteOpen(false)
      toast.show('文档已删除')
      closeDetail()
      if (data && data.items.length === 1 && page > 1) setPage(page - 1)
      else setApplied((current) => ({ ...current }))
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setDeleteBusy(false)
    }
  }

  const items = data?.items ?? []
  const showEmpty = !loading && !loadError && items.length === 0 && queue.length === 0

  return (
    <div className="page-stack library-page">
      <div
        className={cx('upload-card', dragging && 'is-dragging')}
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            fileInputRef.current?.click()
          }
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span className="upload-card__icon">
          <Icon name="upload" size={22} />
        </span>
        <div>
          <div className="upload-card__title">拖入 PDF / DOCX / PPTX / TXT / MD，或点击选择文件</div>
          <div className="upload-card__hint">
            单文件不超过 30MB；多选时逐个上传，单个失败不影响其余文件。
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.pptx,.txt,.md"
          className="visually-hidden"
          onChange={(event) => {
            if (event.target.files?.length) handleFiles(event.target.files)
            event.target.value = ''
          }}
          aria-label="选择文档"
        />
      </div>

      <div className={cx('library-layout', !selectedDoc && !selectedId && 'library-layout--no-detail')}>
        <section className="card library-table-card">
          <div className="library-toolbar">
            <div className="search-box library-search">
              <Icon name="search" size={16} />
              <input
                className="search-box__input"
                placeholder="文件名关键词"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') applyFilters()
                }}
                aria-label="文件名关键词"
              />
            </div>
            <Select
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value)}
              aria-label="按状态筛选"
              style={{ width: 132 }}
            >
              <option value="">状态：全部</option>
              <option value="pending">状态：待解析</option>
              <option value="parsed">状态：解析中</option>
              <option value="indexed">状态：已索引</option>
              <option value="failed">状态：失败</option>
            </Select>
            <Button variant="secondary" onClick={applyFilters}>
              筛选
            </Button>
            {(applied.keyword || applied.state) && (
              <button type="button" className="text-button" onClick={resetFilters}>
                重置
              </button>
            )}
          </div>

          {loadError && (
            <div style={{ padding: 12 }}>
              <InlineError message={loadError} onRetry={() => void load()} />
            </div>
          )}

          <div className="library-table-wrap">
            <table className="table library-table">
              <colgroup>
                <col />
                <col style={{ width: 54 }} />
                <col style={{ width: 74 }} />
                <col style={{ width: 76 }} />
                <col style={{ width: 50 }} />
                <col style={{ width: 104 }} />
                <col style={{ width: 56 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>类型</th>
                  <th>大小</th>
                  <th>状态</th>
                  <th>块数</th>
                  <th>上传时间</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="doc-name">{item.name}</div>
                      {item.error && <div className="doc-error">{item.error}</div>}
                    </td>
                    <td className="aux">{item.ext.toUpperCase()}</td>
                    <td className="num aux">{formatBytes(item.size)}</td>
                    <td>
                      {item.state === 'uploading' ? (
                        <Badge tone="warning">上传中</Badge>
                      ) : (
                        <Badge tone="danger">失败</Badge>
                      )}
                    </td>
                    <td className="aux">—</td>
                    <td className="aux">—</td>
                    <td style={{ textAlign: 'right' }}>
                      {item.state === 'failed' && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            setQueue((previous) => previous.filter((entry) => entry.id !== item.id))
                          }
                        >
                          移除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {loading ? (
                  <tr>
                    <td colSpan={7}>
                      <SkeletonLines rows={4} />
                    </td>
                  </tr>
                ) : showEmpty ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        icon="book"
                        title={applied.keyword || applied.state ? '没有符合条件的文档' : '还没有资料'}
                        hint={
                          applied.keyword || applied.state
                            ? '换一个筛选条件，或重置后查看全部。'
                            : '上传讲义后，就能在对话中引用原文。'
                        }
                        action={
                          applied.keyword || applied.state ? (
                            <Button variant="secondary" onClick={resetFilters}>
                              重置筛选
                            </Button>
                          ) : (
                            <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
                              上传文档
                            </Button>
                          )
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  items.map((doc) => {
                    const meta = stateMeta(doc.doc_state)
                    return (
                      <tr
                        key={doc.doc_id}
                        className={cx('is-clickable', selectedId === doc.doc_id && 'is-selected')}
                        onClick={() => selectDoc(doc.doc_id)}
                      >
                        <td>
                          <div className="doc-name" title={doc.doc_name}>
                            {doc.doc_name}
                          </div>
                        </td>
                        <td className="aux">{doc.file_type.toUpperCase()}</td>
                        <td className="num aux">{formatBytes(doc.file_size)}</td>
                        <td>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="num">{doc.chunk_count || '—'}</td>
                        <td className="aux num">
                          {doc.uploaded_at ? `${doc.uploaded_at.slice(5, 10)} ${doc.uploaded_at.slice(11, 16)}` : '—'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {doc.doc_state === 'indexed' ? (
                            <button
                              type="button"
                              className="text-button"
                              onClick={(event) => {
                                event.stopPropagation()
                                selectDoc(doc.doc_id)
                              }}
                            >
                              查看
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="text-button"
                              onClick={(event) => {
                                event.stopPropagation()
                                selectDoc(doc.doc_id)
                                void runReindex(doc)
                              }}
                            >
                              重试
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="library-table-footer">
            <Pagination
              page={data?.page ?? page}
              pageSize={PAGE_SIZE}
              total={data?.total ?? 0}
              onChange={(next) => setPage(next)}
              disabled={loading}
            />
          </div>
        </section>

        {(selectedId || selectedDoc) && (
          <>
            <aside className="card side-panel library-detail" aria-label="文档详情">
              <div className="side-panel__header">
                <span className="side-panel__title">文档详情</span>
                <button
                  type="button"
                  className="icon-button"
                  onClick={closeDetail}
                  aria-label="关闭文档详情"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className="side-panel__body">
                {detailLoading ? (
                  <SkeletonLines rows={6} />
                ) : detailError ? (
                  <InlineError
                    message={detailError}
                    onRetry={() => setDetailVersion((value) => value + 1)}
                  />
                ) : selectedDoc ? (
                  <>
                    <div className="doc-detail__head">
                      <span className="doc-detail__icon">
                        <Icon name="file" size={20} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="doc-detail__name" title={selectedDoc.doc_name}>
                          {selectedDoc.doc_name}
                        </div>
                        <div className="aux">
                          {selectedDoc.file_type.toUpperCase()} · {formatBytes(selectedDoc.file_size)} ·{' '}
                          {selectedDoc.chunk_count} 块
                        </div>
                      </div>
                    </div>
                    <div className="doc-detail__status">
                      状态：<Badge tone={stateMeta(selectedDoc.doc_state).tone}>
                        {stateMeta(selectedDoc.doc_state).label}
                      </Badge>
                    </div>
                    {selectedDoc.fail_reason && (
                      <div className="doc-detail__fail">{selectedDoc.fail_reason}</div>
                    )}
                    <div className="doc-detail__actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void runReindex(selectedDoc)}
                        loading={reindexing}
                        loadingText="重建中…"
                      >
                        重建索引
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setDeleteOpen(true)}
                        disabled={reindexing}
                      >
                        删除
                      </Button>
                    </div>

                    <hr className="divider" />
                    <h2 className="doc-detail__section">文本块预览</h2>
                    <div className="chunk-list">
                      {chunks.length === 0 ? (
                        <div className="aux">暂无文本块；解析成功后会在列表中显示。</div>
                      ) : (
                        chunks.map((chunk) => (
                          <details className="chunk-item" key={chunk.chunk_id}>
                            <summary>
                              <div className="chunk-item__head">
                                第 {chunk.chunk_no} 块
                                {chunk.page_no ? ` · 第 ${chunk.page_no} 页` : ''} · {chunk.char_count} 字
                              </div>
                              <div className="chunk-item__preview">{chunk.preview}</div>
                              <span className="chunk-item__more">展开全文</span>
                            </summary>
                            <div className="chunk-item__full">{chunk.chunk_text}</div>
                          </details>
                        ))
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            </aside>
            <button
              type="button"
              className="side-panel-backdrop"
              aria-label="关闭文档详情"
              onClick={closeDetail}
            />
          </>
        )}
      </div>

      <Dialog
        open={Boolean(conflictName)}
        title="已存在同名文档"
        onClose={() => void resolveConflict('cancel')}
        footer={
          <>
            <Button variant="secondary" onClick={() => void resolveConflict('cancel')} autoFocus>
              取消
            </Button>
            <Button variant="secondary" onClick={() => void resolveConflict('keep')}>
              保留两份
            </Button>
            <Button variant="danger" onClick={() => void resolveConflict('overwrite')}>
              覆盖原文件
            </Button>
          </>
        }
      >
        <p>
          已存在名为“<strong>{conflictName}</strong>”的文档。保留两份会在文件名后追加序号；覆盖会替换原文件并重建索引。
        </p>
        <p className="aux" style={{ marginTop: 8 }}>
          取消将跳过该文件，其余文件继续上传。
        </p>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        title="删除文档"
        danger
        confirmText="删除"
        loading={deleteBusy}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      >
        删除“<strong>{selectedDoc?.doc_name}</strong>”会同时删除其文本块、向量和物理文件。历史引用保留文档名与命中片段，但来源标记为“原文已删除”。
      </ConfirmDialog>
    </div>
  )
}
