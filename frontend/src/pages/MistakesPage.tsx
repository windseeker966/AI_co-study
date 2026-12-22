import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  correctLatestAttempt,
  deleteMistake,
  errorMessage,
  fileUrl,
  getMistake,
  getMistakeStats,
  listKnowledgePoints,
  listMistakes,
  submitAttempt,
} from '../api'
import type {
  Difficulty,
  GradingResult,
  KnowledgePoint,
  MasterState,
  Mistake,
  MistakePage,
  MistakeStats,
} from '../api'
import { Icon } from '../components/Icon'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { MistakeFormDialog } from '../components/MistakeFormDialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  CharCount,
  EmptyState,
  Field,
  InlineError,
  Pagination,
  Select,
  SkeletonLines,
  StatCard,
  Textarea,
  type BadgeTone,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { addDays, percent, todayStr } from '../utils/format'

const PAGE_SIZE = 10

interface Filters {
  keyword: string
  subject: string
  kp_id: string
  difficulty: string
  master_state: string
  due: boolean
}

const FILTER_CACHE: Filters = {
  keyword: '',
  subject: '',
  kp_id: '',
  difficulty: '',
  master_state: '',
  due: false,
}

const MASTER_META: Record<MasterState, { label: string; tone: BadgeTone }> = {
  unmastered: { label: '未掌握', tone: 'neutral' },
  vague: { label: '模糊', tone: 'warning' },
  mastered: { label: '已掌握', tone: 'success' },
}

const DIFFICULTY_LABEL: Record<Difficulty, string> = { 1: '易', 2: '中', 3: '难' }

function nextReviewLabel(value: string | null): string {
  if (!value) return '—'
  const today = todayStr()
  if (value <= today) return '今天'
  if (value === addDays(today, 1)) return '明天'
  return value.slice(5, 10)
}

export function MistakesPage() {
  const navigate = useNavigate()
  const toast = useToast()

  const [stats, setStats] = useState<MistakeStats | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState<string | null>(null)

  const [filters, setFilters] = useState<Filters>({ ...FILTER_CACHE })
  const [keywordDraft, setKeywordDraft] = useState(FILTER_CACHE.keyword)
  const [page, setPage] = useState(1)
  const [list, setList] = useState<MistakePage | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [points, setPoints] = useState<KnowledgePoint[]>([])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Mistake | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [answer, setAnswer] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [grading, setGrading] = useState<GradingResult | null>(null)
  const [previousState, setPreviousState] = useState<MasterState | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [panelVersion, setPanelVersion] = useState(0)
  const [detailError, setDetailError] = useState<string | null>(null)

  const [correctOpen, setCorrectOpen] = useState(false)
  const [correctValue, setCorrectValue] = useState(true)
  const [correctRemark, setCorrectRemark] = useState('')
  const [remarkTouched, setRemarkTouched] = useState(false)
  const [correcting, setCorrecting] = useState(false)

  const [editOpen, setEditOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const gradingRef = useRef<GradingResult | null>(null)
  const autoSelected = useRef(false)
  gradingRef.current = grading

  usePageMeta(
    '错题本',
    stats
      ? `今天到期 ${stats.due_today} 道 · 按学科、知识点与掌握状态筛选`
      : '按学科、知识点与掌握状态筛选',
  )

  const loadStats = useCallback(async () => {
    setStatsLoading(true)
    try {
      const data = await getMistakeStats()
      setStats(data)
      setStatsError(null)
    } catch (error) {
      setStatsError(errorMessage(error))
    } finally {
      setStatsLoading(false)
    }
  }, [])

  const loadList = useCallback(async () => {
    setListLoading(true)
    setListError(null)
    try {
      const data = await listMistakes({
        page,
        page_size: PAGE_SIZE,
        keyword: filters.keyword || undefined,
        subject: filters.subject || undefined,
        kp_id: filters.kp_id ? Number(filters.kp_id) : undefined,
        difficulty: filters.difficulty ? Number(filters.difficulty) : undefined,
        master_state: filters.master_state || undefined,
        due: filters.due ? 'today' : undefined,
      })
      setList(data)
    } catch (error) {
      setListError(errorMessage(error))
    } finally {
      setListLoading(false)
    }
  }, [page, filters])

  useEffect(() => {
    void loadStats()
  }, [loadStats])

  const loadPoints = useCallback(async () => {
    try {
      const page = await listKnowledgePoints({ page_size: 100 })
      setPoints(page.items)
    } catch {
      /* 知识点只用于筛选与显示，加载失败不影响错题列表 */
    }
  }, [])

  useEffect(() => {
    void loadPoints()
  }, [loadPoints])

  const subjects = Array.from(new Set(points.map((point) => point.subject)))
  const subjectPoints = points.filter(
    (point) => !filters.subject || point.subject === filters.subject,
  )

  useEffect(() => {
    void loadList()
  }, [loadList])

  /* URL 中的错题编号恢复 */
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('wrong')
    if (!param) return
    getMistake(param)
      .then((mistake) => setSelectedId(mistake.wrong_id))
      .catch(() => {
        toast.show('错题不存在或已被移除')
        navigate('/mistakes', { replace: true })
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 默认选中首条 */
  useEffect(() => {
    if (selectedId || autoSelected.current || !list?.items.length) return
    autoSelected.current = true
    selectMistake(list.items[0].wrong_id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])

  /* 选中错题时重置作答区 */
  useEffect(() => {
    setSelected(null)
    setAnswer('')
    setGrading(null)
    setPreviousState(null)
    setElapsed(0)
    setDetailError(null)
  }, [selectedId])

  /* 作答计时 */
  useEffect(() => {
    if (!selectedId) return
    const started = Date.now()
    const timer = window.setInterval(() => {
      if (!gradingRef.current) {
        setElapsed(Math.floor((Date.now() - started) / 1000))
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [selectedId])

  /* 详情加载 */
  useEffect(() => {
    if (!selectedId) {
      setSelected(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    getMistake(selectedId)
      .then((mistake) => {
        if (!cancelled) setSelected(mistake)
      })
      .catch((error) => {
        if (!cancelled) setDetailError(errorMessage(error))
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, panelVersion])

  function selectMistake(wrongId: string) {
    setSelectedId(wrongId)
    navigate(`/mistakes?wrong=${wrongId}`, { replace: true })
  }

  function applyFilters(patch: Partial<Filters>) {
    const next = { ...filters, ...patch }
    Object.assign(FILTER_CACHE, next)
    setFilters(next)
    setPage(1)
  }

  function applyKeyword() {
    applyFilters({ keyword: keywordDraft.trim() })
  }

  function resetFilters() {
    const next: Filters = {
      keyword: '',
      subject: '',
      kp_id: '',
      difficulty: '',
      master_state: '',
      due: false,
    }
    Object.assign(FILTER_CACHE, next)
    setKeywordDraft('')
    setFilters(next)
    setPage(1)
  }

  async function submit() {
    if (!selected || !answer.trim() || submitting) return
    setSubmitting(true)
    const before = selected.master_state
    try {
      const result = await submitAttempt(selected.wrong_id, answer.trim(), elapsed)
      setGrading(result)
      setPreviousState(before)
      setSelected((current) =>
        current
          ? {
              ...current,
              master_state: result.master_state,
              next_review: result.next_review,
              review_count: current.review_count + (result.is_correct ? 1 : 0),
            }
          : current,
      )
      setPanelVersion((value) => value + 1)
      await Promise.all([loadStats(), loadList()])
      toast.show(result.is_correct ? '判分完成：回答正确' : '判分完成：回答有误')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  function nextQuestion() {
    const items = list?.items ?? []
    const index = items.findIndex((item) => item.wrong_id === selectedId)
    const next = items[index + 1]
    if (!next) {
      toast.show('已是当前列表的最后一题')
      return
    }
    selectMistake(next.wrong_id)
  }

  const remarkError = correctRemark.trim() ? '' : '请填写修正说明'

  async function submitCorrection() {
    if (!selected || !grading) return
    if (remarkError) {
      setRemarkTouched(true)
      return
    }
    setCorrecting(true)
    try {
      const result = await correctLatestAttempt(
        selected.wrong_id,
        correctValue,
        correctRemark.trim(),
      )
      setGrading(result)
      setSelected((current) =>
        current
          ? { ...current, master_state: result.master_state, next_review: result.next_review }
          : current,
      )
      setCorrectOpen(false)
      setPanelVersion((value) => value + 1)
      await Promise.all([loadStats(), loadList()])
      toast.show('已修正最近一次判分')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setCorrecting(false)
    }
  }

  function closePanel() {
    setSelectedId(null)
    navigate('/mistakes', { replace: true })
  }

  async function confirmDelete() {
    if (!selected) return
    setDeleting(true)
    try {
      await deleteMistake(selected.wrong_id)
      setDeleteOpen(false)
      closePanel()
      await Promise.all([loadStats(), loadList()])
      toast.show('错题已删除')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  const activeChips: Array<{ key: string; label: string; clear: () => void }> = []
  if (filters.due) {
    activeChips.push({ key: 'due', label: '仅看今日到期', clear: () => applyFilters({ due: false }) })
  }
  if (filters.subject) {
    activeChips.push({
      key: 'subject',
      label: `学科：${filters.subject}`,
      clear: () => applyFilters({ subject: '' }),
    })
  }
  if (filters.kp_id) {
    const point = points.find((item) => String(item.kp_id) === filters.kp_id)
    activeChips.push({
      key: 'kp',
      label: `知识点：${point?.kp_name ?? filters.kp_id}`,
      clear: () => applyFilters({ kp_id: '' }),
    })
  }
  if (filters.difficulty) {
    activeChips.push({
      key: 'difficulty',
      label: `难度：${DIFFICULTY_LABEL[Number(filters.difficulty) as Difficulty]}`,
      clear: () => applyFilters({ difficulty: '' }),
    })
  }
  if (filters.master_state) {
    activeChips.push({
      key: 'state',
      label: `状态：${MASTER_META[filters.master_state as MasterState]?.label ?? filters.master_state}`,
      clear: () => applyFilters({ master_state: '' }),
    })
  }
  if (filters.keyword) {
    activeChips.push({
      key: 'keyword',
      label: `关键词：${filters.keyword}`,
      clear: () => {
        setKeywordDraft('')
        applyFilters({ keyword: '' })
      },
    })
  }

  const emptyDue =
    filters.due && !listLoading && !listError && (list?.total ?? 0) === 0

  return (
    <div className="page-stack mistakes-page">
      {statsError ? (
        <InlineError message={statsError} onRetry={() => void loadStats()} />
      ) : (
        <div className="stat-grid">
          {statsLoading || !stats ? (
            Array.from({ length: 4 }).map((_, index) => (
              <div className="stat-card" key={index}>
                <SkeletonLines rows={2} />
              </div>
            ))
          ) : (
            <>
              <StatCard label="错题总数" value={stats.total} />
              <StatCard label="今日到期" value={stats.due_today} />
              <StatCard label="已掌握" value={stats.mastered} />
              <StatCard label="正确率" value={percent(stats.accuracy)} caption="按每条错题当天最好一次作答" />
            </>
          )}
        </div>
      )}

      <section className="card filter-card">
        <div className="filter-bar">
          <div className="search-box filter-search">
            <Icon name="search" size={16} />
            <input
              className="search-box__input"
              placeholder="搜索题干"
              value={keywordDraft}
              onChange={(event) => setKeywordDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyKeyword()
              }}
              onBlur={applyKeyword}
              aria-label="搜索题干"
            />
          </div>
          <Select
            value={filters.subject}
            onChange={(event) => {
              const subject = event.target.value
              const point = points.find((item) => String(item.kp_id) === filters.kp_id)
              // 切换学科时清除不属于该学科的知识点筛选
              applyFilters({
                subject,
                kp_id: point && subject && point.subject !== subject ? '' : filters.kp_id,
              })
            }}
            aria-label="按学科筛选"
            style={{ width: 110 }}
          >
            <option value="">学科：全部</option>
            {subjects.map((subject) => (
              <option key={subject} value={subject}>
                学科：{subject}
              </option>
            ))}
          </Select>
          <Select
            value={filters.kp_id}
            onChange={(event) => applyFilters({ kp_id: event.target.value })}
            aria-label="按知识点筛选"
            style={{ width: 150 }}
            disabled={subjectPoints.length === 0}
          >
            <option value="">知识点：全部</option>
            {subjectPoints.map((point) => (
              <option key={point.kp_id} value={String(point.kp_id)}>
                {point.kp_name}
              </option>
            ))}
          </Select>
          <Select
            value={filters.difficulty}
            onChange={(event) => applyFilters({ difficulty: event.target.value })}
            aria-label="按难度筛选"
            style={{ width: 110 }}
          >
            <option value="">难度：全部</option>
            <option value="1">难度：易</option>
            <option value="2">难度：中</option>
            <option value="3">难度：难</option>
          </Select>
          <Select
            value={filters.master_state}
            onChange={(event) => applyFilters({ master_state: event.target.value })}
            aria-label="按掌握状态筛选"
            style={{ width: 124 }}
          >
            <option value="">状态：全部</option>
            <option value="unmastered">状态：未掌握</option>
            <option value="vague">状态：模糊</option>
            <option value="mastered">状态：已掌握</option>
          </Select>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={filters.due}
              onChange={(event) => applyFilters({ due: event.target.checked })}
            />
            仅看今日到期
          </label>
          <Button variant="secondary" onClick={resetFilters} style={{ marginLeft: 'auto' }}>
            重置
          </Button>
          <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
            录入错题
          </Button>
        </div>
        {activeChips.length > 0 && (
          <div className="filter-chips">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="filter-chip"
                onClick={chip.clear}
                title={`移除筛选：${chip.label}`}
              >
                {chip.label}
                <Icon name="close" size={12} />
              </button>
            ))}
          </div>
        )}
      </section>

      <div
        className={cx(
          'mistakes-layout',
          !selectedId && 'mistakes-layout--no-detail',
        )}
      >
        <section className="card mistakes-table-card">
          {listError && (
            <div style={{ padding: 12 }}>
              <InlineError message={listError} onRetry={() => void loadList()} />
            </div>
          )}
          {emptyDue ? (
            <EmptyState
              icon="check"
              title="今天没有到期错题"
              hint="可以查看全部错题，或先去完成今日学习任务。"
              action={
                <Button variant="primary" onClick={() => applyFilters({ due: false })}>
                  查看全部
                </Button>
              }
            />
          ) : (
            <>
              <div className="mistakes-table-wrap">
                <table className="table mistakes-table">
                  <colgroup>
                    <col />
                    <col style={{ width: 110 }} />
                    <col style={{ width: 56 }} />
                    <col style={{ width: 84 }} />
                    <col style={{ width: 92 }} />
                    <col style={{ width: 56 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>题干</th>
                      <th>知识点</th>
                      <th>难度</th>
                      <th>状态</th>
                      <th>下次复习</th>
                      <th style={{ textAlign: 'right' }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listLoading ? (
                      <tr>
                        <td colSpan={6}>
                          <SkeletonLines rows={5} />
                        </td>
                      </tr>
                    ) : (list?.items.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          {activeChips.length === 0 ? (
                            <EmptyState
                              title="还没有错题"
                              hint="可以在这里录入，也可以在对话回答或识图结果中点击“加入错题”。"
                              action={
                                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                                  录入错题
                                </Button>
                              }
                            />
                          ) : (
                            <EmptyState
                              title="没有符合条件的错题"
                              hint="调整筛选条件，或重置后查看全部。"
                              action={
                                <Button variant="secondary" onClick={resetFilters}>
                                  重置筛选
                                </Button>
                              }
                            />
                          )}
                        </td>
                      </tr>
                    ) : (
                      list?.items.map((item) => {
                        const meta = MASTER_META[item.master_state]
                        return (
                          <tr
                            key={item.wrong_id}
                            className={cx(
                              'is-clickable',
                              selectedId === item.wrong_id && 'is-selected',
                            )}
                            onClick={() => selectMistake(item.wrong_id)}
                          >
                            <td>
                              <div className="mistake-question" title={item.question_text}>
                                {item.question_text}
                              </div>
                            </td>
                            <td className="aux">
                              <div
                                className="mistake-points"
                                title={(item.kp_names ?? []).join('、')}
                              >
                                {(item.kp_names ?? []).join('、') || '—'}
                              </div>
                            </td>
                            <td>{DIFFICULTY_LABEL[item.difficulty]}</td>
                            <td>
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </td>
                            <td className="num aux">{nextReviewLabel(item.next_review)}</td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                className="text-button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  selectMistake(item.wrong_id)
                                }}
                              >
                                重做
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mistakes-table-footer">
                <Pagination
                  page={list?.page ?? page}
                  pageSize={PAGE_SIZE}
                  total={list?.total ?? 0}
                  onChange={(next) => setPage(next)}
                  disabled={listLoading}
                />
              </div>
            </>
          )}
        </section>

        {selectedId && (
          <>
            <aside className="card side-panel redo-panel" aria-label="重做面板">
              <div className="side-panel__header">
                <span className="side-panel__title">重做</span>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => setEditOpen(true)}
                  disabled={!selected || submitting}
                >
                  编辑
                </Button>
                <Button
                  variant="text"
                  size="sm"
                  className="text-button--danger"
                  onClick={() => setDeleteOpen(true)}
                  disabled={!selected || submitting}
                >
                  删除
                </Button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="关闭重做面板"
                  onClick={closePanel}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className="side-panel__body redo-body">
                {detailLoading && !selected ? (
                  <SkeletonLines rows={6} />
                ) : detailError ? (
                  <InlineError message={detailError} onRetry={() => setPanelVersion((v) => v + 1)} />
                ) : selected ? (
                  <>
                    <div className="redo-question">{selected.question_text}</div>
                    {selected.question_image && (
                      <img
                        className="redo-image"
                        src={fileUrl(selected.question_image)}
                        alt="题图"
                        onError={(event) => {
                          // 题图已过保留期或被删除时不显示破图
                          event.currentTarget.style.display = 'none'
                        }}
                      />
                    )}

                    <div className="field">
                      <label className="redo-label" htmlFor="redo-answer">
                        你的答案
                      </label>
                      <Textarea
                        id="redo-answer"
                        value={answer}
                        onChange={(event) => setAnswer(event.target.value)}
                        placeholder="输入答案或解题步骤…"
                        rows={4}
                        disabled={Boolean(grading) || submitting}
                      />
                    </div>

                    <div className="redo-submit-row">
                      <label className="redo-duration" htmlFor="redo-duration">
                        作答时长
                        <input
                          id="redo-duration"
                          className="redo-duration__input num"
                          value={`${elapsed} 秒`}
                          readOnly
                          aria-label="作答时长（秒）"
                        />
                      </label>
                      {grading ? (
                        <Badge tone={grading.is_correct ? 'success' : 'danger'}>
                          {grading.is_correct ? '正确' : '错误'}
                        </Badge>
                      ) : (
                        <Button
                          variant="primary"
                          onClick={() => void submit()}
                          loading={submitting}
                          loadingText="判分中…"
                          disabled={!answer.trim()}
                        >
                          提交判分
                        </Button>
                      )}
                    </div>

                    {grading && previousState && (
                      <>
                        <hr className="divider" />
                        <div className="grade-result">
                          <div className="grade-result__head">
                            <h2 className="grade-result__title">判分结果</h2>
                            <Badge tone={grading.is_correct ? 'success' : 'danger'}>
                              {grading.is_correct ? '正确' : '错误'}
                            </Badge>
                          </div>
                          <div className="grade-row">
                            <span className="grade-row__label">标准答案</span>
                            <span className="grade-row__value">{grading.right_answer}</span>
                          </div>
                          <div className="grade-row">
                            <span className="grade-row__label">解析</span>
                            <span className="grade-row__value">{grading.explanation}</span>
                          </div>
                          <div className="grade-row">
                            <span className="grade-row__label">掌握状态</span>
                            <span className="grade-row__value">
                              {MASTER_META[previousState].label} →{' '}
                              {MASTER_META[grading.master_state].label}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setCorrectValue(grading.is_correct)
                              setCorrectRemark('')
                              setRemarkTouched(false)
                              setCorrectOpen(true)
                            }}
                          >
                            判分有误？申请修正
                          </button>
                        </div>
                      </>
                    )}

                    {!grading && (
                      <div className="aux redo-hint">
                        提交后显示是否正确、标准答案、解析与掌握状态变化。
                      </div>
                    )}

                    <div className="redo-footer">
                      <Button variant="secondary" onClick={nextQuestion} disabled={submitting}>
                        下一题
                      </Button>
                    </div>
                  </>
                ) : null}
              </div>
            </aside>
            <button
              type="button"
              className="side-panel-backdrop"
              aria-label="关闭重做面板"
              onClick={closePanel}
            />
          </>
        )}
      </div>

      <MistakeFormDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(created, action) => {
          setCreateOpen(false)
          void Promise.all([loadStats(), loadList(), loadPoints()])
          selectMistake(created.wrong_id)
          setPanelVersion((value) => value + 1)
          toast.show(action === 'merged' ? '已合并到已有错题' : '错题已录入')
        }}
      />

      <MistakeFormDialog
        open={editOpen}
        mistake={selected}
        onClose={() => setEditOpen(false)}
        onSaved={(updated) => {
          setEditOpen(false)
          setSelected((current) => (current ? { ...current, ...updated } : updated))
          setPanelVersion((value) => value + 1)
          void Promise.all([loadStats(), loadList(), loadPoints()])
          toast.show('错题已保存')
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="删除错题"
        danger
        confirmText="删除"
        loading={deleting}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      >
        删除后，这道错题及其作答与修正记录会一并移除，且无法恢复；知识点保留。
      </ConfirmDialog>

      <Dialog
        open={correctOpen}
        title="申请修正判分"
        onClose={() => setCorrectOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCorrectOpen(false)} autoFocus>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void submitCorrection()}
              loading={correcting}
              loadingText="提交中…"
            >
              提交修正
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="aux">修正只作用于最近一次作答，并写入修正说明。</div>
          <div className="radio-group" role="radiogroup" aria-label="修正判分结果">
            <label className="radio-row">
              <input
                type="radio"
                name="correct-value"
                checked={correctValue}
                onChange={() => setCorrectValue(true)}
              />
              本次作答正确
            </label>
            <label className="radio-row">
              <input
                type="radio"
                name="correct-value"
                checked={!correctValue}
                onChange={() => setCorrectValue(false)}
              />
              本次作答错误
            </label>
          </div>
          <Field
            label="修正说明（必填）"
            htmlFor="correct-remark"
            error={remarkTouched ? remarkError : ''}
            aside={<CharCount value={correctRemark.trim().length} max={200} />}
          >
            <Textarea
              id="correct-remark"
              value={correctRemark}
              onChange={(event) => setCorrectRemark(event.target.value)}
              onBlur={() => setRemarkTouched(true)}
              placeholder="说明判分有误的原因，1 至 200 字"
              rows={3}
              maxLength={200}
              invalid={remarkTouched && Boolean(remarkError)}
            />
          </Field>
        </div>
      </Dialog>
    </div>
  )
}
