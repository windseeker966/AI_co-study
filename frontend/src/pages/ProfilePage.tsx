import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  clearProfile,
  errorMessage,
  getProfile,
  getProfileReport,
  listMastery,
  setProfileSwitch,
} from '../api'
import type { MasteryRow, ProfileOverview, ProfileReport } from '../api'
import { Icon } from '../components/Icon'
import { ConfirmDialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  EmptyState,
  InlineError,
  Segmented,
  SkeletonLines,
  StatCard,
  Switch,
  Tabs,
  type BadgeTone,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { percent } from '../utils/format'

type Range = '7d' | '30d' | 'all'
type ProfileTab = 'report' | 'mastery'

const RANGE_ITEMS: Array<{ key: Range; label: string }> = [
  { key: '7d', label: '7 天' },
  { key: '30d', label: '30 天' },
  { key: 'all', label: '全部' },
]

const RANGE_LABEL: Record<Range, string> = {
  '7d': '近 7 天',
  '30d': '近 30 天',
  all: '全部范围',
}

const MASTERY_META: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: '正常', tone: 'success' },
  insufficient: { label: '样本不足', tone: 'warning' },
  pending: { label: '待评估', tone: 'neutral' },
}

export function ProfilePage() {
  const navigate = useNavigate()
  const toast = useToast()
  usePageMeta('学情画像', '画像授权、报告与知识点掌握度')

  const [overview, setOverview] = useState<ProfileOverview | null>(null)
  const [report, setReport] = useState<ProfileReport | null>(null)
  const [mastery, setMastery] = useState<MasteryRow[]>([])
  const [range, setRange] = useState<Range>('30d')
  const [tab, setTab] = useState<ProfileTab>('report')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toggling, setToggling] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  const masteryRef = useRef<HTMLElement>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const profile = await getProfile()
      setOverview(profile)
      if (!profile.enabled) {
        setReport(null)
        setMastery([])
        return
      }
      const [reportData, masteryData] = await Promise.all([
        getProfileReport(range),
        listMastery({ page_size: 100 }),
      ])
      setReport(reportData)
      setMastery(masteryData.items)
    } catch (exception) {
      if (exception instanceof ApiError && exception.code === 'E_PROFILE_OFF') {
        setOverview({ enabled: false, switch_time: null })
        setReport(null)
        setMastery([])
      } else {
        setError(errorMessage(exception))
      }
    } finally {
      setLoading(false)
    }
  }, [range])

  useEffect(() => {
    void load()
  }, [load])

  async function toggle(next: boolean) {
    setToggling(true)
    try {
      await setProfileSwitch(next)
      toast.show(next ? '画像采集已开启' : '画像采集已关闭，已有数据保留，重新开启后可查看报告')
      await load()
    } catch (exception) {
      toast.show(errorMessage(exception))
    } finally {
      setToggling(false)
    }
  }

  async function confirmClear() {
    setClearing(true)
    try {
      await clearProfile()
      setClearOpen(false)
      setReport(null)
      setMastery([])
      toast.show('画像与掌握度记录已清除，画像采集已关闭')
      await load()
    } catch (exception) {
      toast.show(errorMessage(exception))
    } finally {
      setClearing(false)
    }
  }

  function changeTab(next: ProfileTab) {
    setTab(next)
    const target = next === 'mastery' ? masteryRef.current : reportRef.current
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const enabled = Boolean(overview?.enabled)
  const answered = mastery.some((row) => row.answer_count > 0)
  const samples = report?.samples ?? mastery.reduce((sum, row) => sum + row.answer_count, 0)
  const hasData = Boolean(report && (answered || samples > 0 || report.overall_mastery > 0))

  if (loading && !overview) {
    return (
      <div className="page-stack">
        <div className="card card--pad">
          <SkeletonLines rows={3} />
        </div>
        <div className="card card--pad">
          <SkeletonLines rows={6} />
        </div>
      </div>
    )
  }

  if (error && !overview) {
    return <InlineError message={error} onRetry={() => void load()} />
  }

  return (
    <div className="page-stack profile-page">
      <section className="card profile-switch-card">
        <div className="profile-switch-card__main">
          <h2 className="section-title">画像采集</h2>
          <p className="aux">
            开启后记录提问、作答、文档访问三类行为；数据只保存在本机，可随时关闭和清除。
          </p>
        </div>
        <div className="profile-switch-card__control">
          <span className={cx('profile-switch-card__state', enabled && 'is-on')}>
            {enabled ? '已开启' : '未开启'}
          </span>
          <Switch
            checked={enabled}
            onChange={(next) => void toggle(next)}
            label="画像采集开关"
            busy={toggling}
          />
        </div>
      </section>

      {!enabled ? (
        <section className="card profile-off-card">
          <Icon name="chart" size={26} />
          <div>
            <div className="profile-off-card__title">画像未开启</div>
            <p className="aux">
              开启后即可查看总体掌握度、薄弱知识点与学习建议。关闭期间不新增行为记录，也不展示报告；已有数据会保留，重新开启后可继续查看，如需删除可使用下方“清除画像”。
            </p>
          </div>
        </section>
      ) : (
        <>
          {error && <InlineError message={error} onRetry={() => void load()} />}

          <div className="profile-toolbar">
            <Tabs<ProfileTab>
              items={[
                { key: 'report', label: '报告' },
                { key: 'mastery', label: '掌握度' },
              ]}
              value={tab}
              onChange={changeTab}
              ariaLabel="画像视图"
            />
            <Segmented<Range>
              items={RANGE_ITEMS}
              value={range}
              onChange={(next) => setRange(next)}
              ariaLabel="统计范围"
              disabled={loading}
            />
          </div>

          {loading && !report ? (
            <div className="card card--pad">
              <SkeletonLines rows={6} />
            </div>
          ) : !hasData ? (
            <section className="card">
              <EmptyState
                icon="chart"
                title="暂无足够作答"
                hint="完成几次练习或错题重做后，画像会按知识点汇总掌握度。"
                action={
                  <div className="row">
                    <Button variant="primary" onClick={() => navigate('/chat')}>
                      去对话
                    </Button>
                    <Button variant="secondary" onClick={() => navigate('/mistakes')}>
                      去错题本
                    </Button>
                  </div>
                }
              />
            </section>
          ) : (
            <div className="profile-report" ref={reportRef}>
              <div className="stat-grid">
                <StatCard
                  label="总体掌握度"
                  value={percent(report?.overall_mastery ?? 0)}
                  caption={`${RANGE_LABEL[range]} · 按时间衰减加权`}
                />
                <StatCard
                  label="累计学习"
                  value={((report?.study_time ?? 0) / 60).toFixed(1)}
                  unit="h"
                  caption={RANGE_LABEL[range]}
                />
                <StatCard
                  label="正确率"
                  value={percent(report?.accuracy ?? 0)}
                  caption={`共 ${samples} 个作答样本（同题同日合并）`}
                />
                <StatCard
                  label="薄弱知识点"
                  value={report?.weak_points.length ?? 0}
                  unit="个"
                  caption="掌握度低于 60%"
                />
              </div>

              <div className="profile-two-col">
                <section className="card">
                  <div className="card__header">
                    <span className="card__title">薄弱知识点</span>
                  </div>
                  <div className="card__body">
                    {report?.weak_points.length ? (
                      <div className="weak-list">
                        {report.weak_points.map((point) => (
                          <div className="weak-row" key={point.kp_id}>
                            <span className="weak-row__label" title={point.kp_name}>
                              {point.kp_name}
                            </span>
                            <span className="weak-row__bar" aria-hidden="true">
                              <span
                                className="weak-row__fill"
                                style={{ width: `${Math.round(point.mastery * 100)}%` }}
                              />
                            </span>
                            <span className="weak-row__value">{percent(point.mastery)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="aux">暂无明显薄弱知识点。</div>
                    )}
                  </div>
                </section>

                <section className="card">
                  <div className="card__header">
                    <span className="card__title">学习建议</span>
                  </div>
                  <div className="card__body">
                    {report?.suggestion ? (
                      <div className="suggestion-list">
                        {report.suggestion
                          .split(/\n+/)
                          .filter(Boolean)
                          .map((line, index) => (
                            <div className="suggestion-item" key={index}>
                              {line}
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="aux">暂无学习建议。</div>
                    )}
                  </div>
                </section>
              </div>

              <section className="card mastery-card" ref={masteryRef}>
                <div className="card__header">
                  <span className="card__title">掌握度明细</span>
                  <span className="aux">按掌握度升序</span>
                </div>
                <div className="mastery-table-wrap">
                  <table className="table mastery-table">
                    <colgroup>
                      <col />
                      <col style={{ width: 120 }} />
                      <col style={{ width: 140 }} />
                      <col style={{ width: 100 }} />
                      <col style={{ width: 120 }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>知识点</th>
                        <th>学科</th>
                        <th>掌握度</th>
                        <th>作答</th>
                        <th>状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mastery.length === 0 ? (
                        <tr>
                          <td colSpan={5}>
                            <EmptyState title="暂无掌握度数据" hint="完成练习后会自动汇总。" />
                          </td>
                        </tr>
                      ) : (
                        mastery.map((row) => {
                          const meta = MASTERY_META[row.mastery_state] ?? MASTERY_META.pending
                          return (
                            <tr key={row.kp_id}>
                              <td style={{ fontWeight: 600 }}>{row.kp_name}</td>
                              <td>{row.subject}</td>
                              <td className="num">{percent(row.mastery)}</td>
                              <td className="num">{row.answer_count}</td>
                              <td>
                                <Badge tone={meta.tone}>{meta.label}</Badge>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

            </div>
          )}
        </>
      )}

      <div className="profile-danger">
        <div>
          <strong>危险操作</strong>
          <div className="aux">
            清除画像与掌握度记录（需二次确认，不影响会话、错题与计划）。
          </div>
        </div>
        <Button variant="danger" onClick={() => setClearOpen(true)}>
          清除画像
        </Button>
      </div>

      <ConfirmDialog
        open={clearOpen}
        title="清除画像数据"
        danger
        confirmText="清除"
        loading={clearing}
        onClose={() => setClearOpen(false)}
        onConfirm={() => void confirmClear()}
      >
        此操作会删除画像、知识点掌握度与全部行为记录，且不可撤销，同时关闭画像采集；需要时可重新开启。会话、错题、学习计划与知识库不受影响。
      </ConfirmDialog>
    </div>
  )
}
