import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  addTask,
  createGoal,
  createPlan,
  deletePlan,
  deleteTask,
  errorMessage,
  generatePlan,
  getPlan,
  listDocuments,
  listGoals,
  listPlans,
  updateTask,
} from '../api'
import type {
  DocumentItem,
  Goal,
  PlanDetail,
  PlanSummary,
  Task,
  TaskState,
} from '../api'
import { Icon } from '../components/Icon'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  InlineError,
  Input,
  ProgressBar,
  Select,
  SkeletonLines,
  Textarea,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { addDays, formatShortDate, todayStr } from '../utils/format'

const PRIORITY_LABEL: Record<number, string> = { 1: '高', 2: '中', 3: '低' }
const TASK_META: Record<TaskState, { label: string; tone: 'neutral' | 'success' | 'warning' }> = {
  todo: { label: '待完成', tone: 'neutral' },
  done: { label: '已完成', tone: 'success' },
  skipped: { label: '已跳过', tone: 'warning' },
}

interface GoalForm {
  subject: string
  goal_desc: string
  target_date: string
  priority: 1 | 2 | 3
}

interface ManualTaskForm {
  task_text: string
  due_date: string
  duration_min: number
}

interface ManualForm {
  plan_name: string
  subject: string
  start_date: string
  end_date: string
  tasks: ManualTaskForm[]
}

function emptyManualForm(): ManualForm {
  return {
    plan_name: '',
    subject: '数学',
    start_date: todayStr(),
    end_date: addDays(todayStr(), 14),
    tasks: [{ task_text: '', due_date: addDays(todayStr(), 2), duration_min: 30 }],
  }
}

function applyTaskState(plan: PlanDetail, taskId: string, state: TaskState): PlanDetail {
  const phases = plan.phases.map((phase) => ({
    ...phase,
    tasks: phase.tasks.map((task) =>
      task.task_id === taskId
        ? {
            ...task,
            task_state: state,
            finished_at: state === 'done' ? new Date().toISOString() : null,
            checkin:
              state === 'done'
                ? { checkin_date: todayStr(), duration: task.duration_min, remark: null }
                : null,
          }
        : task,
    ),
  }))
  const tasks = phases.flatMap((phase) => phase.tasks)
  const progress = tasks.length
    ? Math.round((tasks.filter((task) => task.task_state === 'done').length / tasks.length) * 100)
    : 0
  return {
    ...plan,
    phases,
    progress,
    today_tasks: tasks.filter((task) => task.due_date === todayStr()),
  }
}

/** 阶段名已以“阶段”结尾（如手工计划的“默认阶段”）时不再重复拼接 */
export function phaseTitle(name: string): string {
  return name.endsWith('阶段') ? name : `${name}阶段`
}

export function PlansPage() {
  const navigate = useNavigate()
  const toast = useToast()
  usePageMeta('学习计划', '目标、阶段、任务与打卡')

  const [goals, setGoals] = useState<Goal[]>([])
  const [plans, setPlans] = useState<PlanSummary[]>([])
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
  const [detail, setDetail] = useState<PlanDetail | null>(null)
  const [phaseNo, setPhaseNo] = useState(1)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailVersion, setDetailVersion] = useState(0)
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null)

  const [goalOpen, setGoalOpen] = useState(false)
  const [goalForm, setGoalForm] = useState<GoalForm>({
    subject: '',
    goal_desc: '',
    target_date: addDays(todayStr(), 14),
    priority: 2,
  })
  const [goalError, setGoalError] = useState('');
  const [goalSaving, setGoalSaving] = useState(false)

  const [generateOpen, setGenerateOpen] = useState(false)
  const [genGoalId, setGenGoalId] = useState(0)
  const [genMinutes, setGenMinutes] = useState(60)
  const [genDocIds, setGenDocIds] = useState<string[]>([])
  const [genDocs, setGenDocs] = useState<DocumentItem[]>([])
  const [genBusy, setGenBusy] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [genStage, setGenStage] = useState('')
  const stageTimer = useRef<number>()

  const [manualOpen, setManualOpen] = useState(false)
  const [manualForm, setManualForm] = useState<ManualForm>(emptyManualForm)
  const [manualError, setManualError] = useState<string | null>(null)
  const [manualBusy, setManualBusy] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  /* 任务编辑：editingTask 为 null 且 taskFormOpen 时为追加 */
  const [taskFormOpen, setTaskFormOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [taskForm, setTaskForm] = useState({ task_text: '', due_date: '', duration_min: 30 })
  const [taskFormError, setTaskFormError] = useState<string | null>(null)
  const [taskSaving, setTaskSaving] = useState(false)
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)
  const [taskDeleting, setTaskDeleting] = useState(false)

  const load = useCallback(async (preferred?: string) => {
    setLoading(true)
    setError(null)
    try {
      const [goalList, planPage] = await Promise.all([
        listGoals(),
        listPlans({ page_size: 50 }),
      ])
      setGoals(goalList)
      setPlans(planPage.items)
      const param = new URLSearchParams(window.location.search).get('plan')
      const target =
        planPage.items.find((plan) => plan.plan_id === param) ??
        planPage.items.find((plan) => plan.plan_id === preferred) ??
        planPage.items[0]
      if (target) {
        setSelectedPlanId(target.plan_id)
        navigate(`/plans?plan=${target.plan_id}`, { replace: true })
      } else {
        setSelectedPlanId(null)
        setDetail(null)
      }
    } catch (exception) {
      setError(errorMessage(exception))
    } finally {
      setLoading(false)
    }
  }, [navigate])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!selectedPlanId) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    setDetailError(null)
    getPlan(selectedPlanId)
      .then((plan) => {
        if (cancelled) return
        setDetail(plan)
        setPhaseNo(plan.phases[0]?.phase_no ?? 1)
      })
      .catch((exception) => {
        if (cancelled) return
        setDetailError(errorMessage(exception))
        setDetail(null)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedPlanId, detailVersion])

  useEffect(() => () => window.clearInterval(stageTimer.current), [])

  async function refreshPlans() {
    const page = await listPlans({ page_size: 50 })
    setPlans(page.items)
  }

  function selectPlan(planId: string) {
    setSelectedPlanId(planId)
    navigate(`/plans?plan=${planId}`, { replace: true })
  }

  async function toggleTask(task: Task) {
    if (taskBusyId) return
    const next: TaskState = task.task_state === 'done' ? 'todo' : 'done'
    const previous = detail
    if (detail) setDetail(applyTaskState(detail, task.task_id, next))
    setTaskBusyId(task.task_id)
    try {
      const result = await updateTask(task.task_id, { task_state: next })
      setDetail((current) => (current ? { ...current, progress: result.progress } : current))
      await refreshPlans()
      toast.show(next === 'done' ? `已打卡：${task.task_text}` : '已取消打卡，进度回退')
    } catch (exception) {
      setDetail(previous)
      toast.show(errorMessage(exception))
    } finally {
      setTaskBusyId(null)
    }
  }

  function openTaskForm(task: Task | null) {
    const phase = activePhase
    const fallbackDate =
      phase && todayStr() >= phase.start_date && todayStr() <= phase.end_date
        ? todayStr()
        : (phase?.start_date ?? todayStr())
    setEditingTask(task)
    setTaskForm({
      task_text: task?.task_text ?? '',
      due_date: task?.due_date ?? fallbackDate,
      duration_min: task?.duration_min ?? 30,
    })
    setTaskFormError(null)
    setTaskFormOpen(true)
  }

  async function saveTask() {
    if (!detail || !activePhase || taskSaving) return
    const text = taskForm.task_text.trim()
    if (!text) return setTaskFormError('请填写任务内容')
    if (Array.from(text).length > 200) return setTaskFormError('任务内容不能超过 200 字')
    if (!taskForm.due_date) return setTaskFormError('请选择截止日期')
    if (taskForm.due_date < activePhase.start_date || taskForm.due_date > activePhase.end_date) {
      return setTaskFormError(
        `截止日期需在本阶段 ${activePhase.start_date} 至 ${activePhase.end_date} 之间`,
      )
    }
    if (taskForm.duration_min < 15 || taskForm.duration_min > 60) {
      return setTaskFormError('预计时长需在 15 至 60 分钟之间')
    }
    setTaskSaving(true)
    setTaskFormError(null)
    try {
      if (editingTask) {
        const patch: Parameters<typeof updateTask>[1] = {}
        if (text !== editingTask.task_text) patch.task_text = text
        if (taskForm.due_date !== editingTask.due_date) patch.due_date = taskForm.due_date
        if (taskForm.duration_min !== editingTask.duration_min) {
          patch.duration_min = taskForm.duration_min
        }
        if (Object.keys(patch).length) await updateTask(editingTask.task_id, patch)
      } else {
        await addTask(detail.plan_id, {
          task_text: text,
          due_date: taskForm.due_date,
          duration_min: taskForm.duration_min,
          phase_no: activePhase.phase_no,
        })
      }
      setTaskFormOpen(false)
      setDetailVersion((value) => value + 1)
      await refreshPlans()
      toast.show(editingTask ? '任务已更新' : '任务已添加')
    } catch (exception) {
      setTaskFormError(errorMessage(exception))
    } finally {
      setTaskSaving(false)
    }
  }

  async function confirmDeleteTask() {
    if (!taskToDelete) return
    setTaskDeleting(true)
    try {
      await deleteTask(taskToDelete.task_id)
      setTaskToDelete(null)
      setDetailVersion((value) => value + 1)
      await refreshPlans()
      toast.show('任务已删除')
    } catch (exception) {
      toast.show(errorMessage(exception))
    } finally {
      setTaskDeleting(false)
    }
  }

  function openGoalDialog() {
    setGoalForm({
      subject: '',
      goal_desc: '',
      target_date: addDays(todayStr(), 14),
      priority: 2,
    })
    setGoalError('')
    setGoalOpen(true)
  }

  async function saveGoal() {
    if (!goalForm.subject.trim()) {
      setGoalError('请填写学科或目标名称')
      return
    }
    if (Array.from(goalForm.goal_desc).length > 200) {
      setGoalError('目标描述不能超过 200 字')
      return
    }
    if (goalForm.target_date < todayStr()) {
      setGoalError('目标日期不能早于今天')
      return
    }
    setGoalSaving(true)
    setGoalError('')
    try {
      const goal = await createGoal(goalForm)
      setGoals((previous) => [...previous, goal])
      setGoalOpen(false)
      toast.show('学习目标已创建')
    } catch (exception) {
      setGoalError(errorMessage(exception))
    } finally {
      setGoalSaving(false)
    }
  }

  async function openGenerate() {
    if (!goals.length) {
      toast.show('请先新建学习目标')
      return
    }
    setGenGoalId(goals[0].goal_id)
    setGenMinutes(60)
    setGenDocIds([])
    setGenError(null)
    setGenStage('')
    setGenerateOpen(true)
    try {
      const page = await listDocuments({ page_size: 100, state: 'indexed' })
      setGenDocs(page.items)
    } catch {
      setGenDocs([])
    }
  }

  function startStages() {
    const stages = ['基础阶段', '强化阶段', '冲刺阶段']
    let index = 0
    setGenStage(stages[0])
    window.clearInterval(stageTimer.current)
    stageTimer.current = window.setInterval(() => {
      index = (index + 1) % stages.length
      setGenStage(stages[index])
    }, 700)
  }

  async function submitGenerate() {
    if (genMinutes < 15 || genMinutes > 240) {
      setGenError('每日可用时长需在 15 至 240 分钟之间')
      return
    }
    setGenBusy(true)
    setGenError(null)
    startStages()
    try {
      const plan = await generatePlan({
        goal_id: genGoalId,
        daily_minutes: genMinutes,
        // 不勾选时省略该字段，由后端参考全部已索引文档
        document_ids: genDocIds.length ? genDocIds : undefined,
      })
      setGenerateOpen(false)
      toast.show('学习计划已生成')
      await load(plan.plan_id)
      if (!plan.based_on_documents) {
        toast.show('未结合资料，已按学科通用阶段生成')
      }
    } catch (exception) {
      setGenError(errorMessage(exception))
    } finally {
      window.clearInterval(stageTimer.current)
      setGenBusy(false)
      setGenStage('')
    }
  }

  function openManual() {
    setManualForm(emptyManualForm())
    setManualError(null)
    setManualOpen(true)
  }

  async function submitManual() {
    const form = manualForm
    if (!form.plan_name.trim()) {
      setManualError('请填写计划名称')
      return
    }
    if (Array.from(form.plan_name).length > 60) {
      setManualError('计划名称不能超过 60 字')
      return
    }
    if (form.end_date < form.start_date) {
      setManualError('结束日期不能早于开始日期')
      return
    }
    const tasks = form.tasks
      .filter((task) => task.task_text.trim())
      .map((task) => ({
        task_text: task.task_text.trim(),
        due_date: task.due_date,
        duration_min: task.duration_min,
      }))
    if (!tasks.length) {
      setManualError('请至少填写一条任务')
      return
    }
    if (tasks.some((task) => task.duration_min < 15 || task.duration_min > 60)) {
      setManualError('单条任务预计时长需在 15 至 60 分钟之间')
      return
    }
    setManualBusy(true)
    setManualError(null)
    try {
      const plan = await createPlan({
        plan_name: form.plan_name.trim(),
        subject: form.subject.trim(),
        start_date: form.start_date,
        end_date: form.end_date,
        tasks,
      })
      setManualOpen(false)
      toast.show('计划已创建')
      await load(plan.plan_id)
    } catch (exception) {
      setManualError(errorMessage(exception))
    } finally {
      setManualBusy(false)
    }
  }

  async function confirmDelete() {
    if (!detail) return
    setDeleting(true)
    try {
      await deletePlan(detail.plan_id)
      setDeleteOpen(false)
      toast.show('计划已删除')
      await load()
    } catch (exception) {
      toast.show(errorMessage(exception))
    } finally {
      setDeleting(false)
    }
  }

  const phases = detail?.phases ?? []
  const activePhase = phases.find((phase) => phase.phase_no === phaseNo) ?? phases[0]
  const todayTasks = detail?.today_tasks ?? []
  const doneToday = todayTasks.filter((task) => task.task_state === 'done').length
  const nextToday = todayTasks.find((task) => task.task_state !== 'done')
  const goal = goals.find((item) => item.goal_id === detail?.goal_id)

  return (
    <div className="page-stack plans-page">
      <div className="goal-bar">
        {goals.map((item) => (
          <div className="goal-card" key={item.goal_id}>
            <span className="goal-card__icon">
              <Icon name="flag" size={20} />
            </span>
            <div className="goal-card__main">
              <div className="goal-card__title">{item.subject}</div>
              <div className="goal-card__desc">{item.goal_desc}</div>
            </div>
            <Badge tone={item.priority === 1 ? 'danger' : item.priority === 2 ? 'warning' : 'neutral'}>
              {PRIORITY_LABEL[item.priority]}
            </Badge>
          </div>
        ))}
        <Button variant="secondary" onClick={openGoalDialog} style={{ marginLeft: 'auto' }}>
          <Icon name="plus" size={15} />
          新建目标
        </Button>
      </div>

      {error && <InlineError message={error} onRetry={() => void load()} />}

      <div className="plans-layout">
        <section className="card plans-list-card" aria-label="计划列表">
          <div className="chat-pane__header">
            <span className="chat-pane__title">计划</span>
            <Button variant="secondary" size="sm" onClick={openManual}>
              新建
            </Button>
          </div>
          <div className="plans-list">
            {loading ? (
              <div style={{ padding: 12 }}>
                <SkeletonLines rows={4} />
              </div>
            ) : plans.length === 0 ? (
              <EmptyState title="还没有计划" hint="用 AI 生成或手工创建第一个学习计划。" />
            ) : (
              plans.map((plan) => (
                <button
                  key={plan.plan_id}
                  type="button"
                  className={cx('plan-item', plan.plan_id === selectedPlanId && 'is-active')}
                  onClick={() => selectPlan(plan.plan_id)}
                >
                  <span className="plan-item__name">{plan.plan_name}</span>
                  <span className="plan-item__meta">
                    {plan.progress >= 100
                      ? '已完成'
                      : plan.progress <= 0
                        ? '未开始'
                        : `进行中 · ${plan.progress}%`}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="card plan-detail" aria-label="计划详情">
          {detailLoading && !detail ? (
            <div className="plan-detail__body">
              <SkeletonLines rows={10} />
            </div>
          ) : detailError ? (
            <div style={{ padding: 16 }}>
              <InlineError message={detailError} onRetry={() => setDetailVersion((value) => value + 1)} />
            </div>
          ) : detail ? (
            <>
              <div className="plan-detail__body">
                <div className="plan-detail__head">
                  <div className="plan-detail__title-wrap">
                    <h2 className="plan-detail__title">{detail.plan_name}</h2>
                    <div className="aux">
                      {formatShortDate(detail.start_date)} 至 {formatShortDate(detail.end_date)}
                      {goal ? ` · 目标：${goal.subject}` : ''}
                      {!detail.based_on_documents && ' · 未结合资料'}
                    </div>
                  </div>
                  <div className="plan-detail__progress-value">{detail.progress}%</div>
                </div>
                <ProgressBar value={detail.progress} label="计划进度" />

                <div className="phase-tabs" role="tablist" aria-label="计划阶段">
                  {phases.map((phase) => (
                    <button
                      key={phase.phase_no}
                      type="button"
                      role="tab"
                      aria-selected={phase.phase_no === activePhase?.phase_no}
                      className={cx(
                        'phase-tab',
                        phase.phase_no === activePhase?.phase_no && 'is-active',
                      )}
                      onClick={() => setPhaseNo(phase.phase_no)}
                    >
                      {phase.phase_name}
                    </button>
                  ))}
                </div>

                {activePhase ? (
                  <>
                    <div className="phase-head">
                      {phaseTitle(activePhase.phase_name)} · {formatShortDate(activePhase.start_date)} 至{' '}
                      {formatShortDate(activePhase.end_date)}
                    </div>
                    <div className="task-list">
                      {activePhase.tasks.length === 0 ? (
                        <div className="aux" style={{ padding: '12px 0' }}>
                          该阶段还没有任务。
                        </div>
                      ) : (
                        activePhase.tasks.map((task) => (
                          <div className="task-row" key={task.task_id}>
                            <input
                              type="checkbox"
                              className="task-check"
                              checked={task.task_state === 'done'}
                              disabled={Boolean(taskBusyId)}
                              onChange={() => void toggleTask(task)}
                              aria-label={`完成：${task.task_text}`}
                            />
                            <span className="task-text">{task.task_text}</span>
                            <span className="task-meta">{task.duration_min} 分钟</span>
                            <span className="task-meta">{formatShortDate(task.due_date)}</span>
                            <span className="task-state">
                              <Badge tone={TASK_META[task.task_state].tone}>
                                {TASK_META[task.task_state].label}
                              </Badge>
                            </span>
                            <span className="task-actions">
                              <button
                                type="button"
                                className="icon-button"
                                onClick={() => openTaskForm(task)}
                                aria-label={`编辑任务：${task.task_text}`}
                                title="编辑任务"
                                disabled={Boolean(taskBusyId)}
                              >
                                <Icon name="pencil" size={14} />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                onClick={() => setTaskToDelete(task)}
                                aria-label={`删除任务：${task.task_text}`}
                                title="删除任务"
                                disabled={Boolean(taskBusyId)}
                              >
                                <Icon name="trash" size={14} />
                              </button>
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="task-add-row">
                      <Button variant="text" size="sm" icon="plus" onClick={() => openTaskForm(null)}>
                        在本阶段添加任务
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="aux">该计划暂无阶段。</div>
                )}

                <div className="today-card">
                  <div className="today-card__main">
                    <div className="today-card__title">今日任务</div>
                    {todayTasks.length ? (
                      <>
                        {todayTasks.map((task) => (
                          <div className="today-card__task" key={task.task_id}>
                            {task.task_text} · {task.duration_min} 分钟
                          </div>
                        ))}
                        <div className="today-card__count">
                          完成 {doneToday} / {todayTasks.length}
                        </div>
                      </>
                    ) : (
                      <div className="today-card__task">今天没有到期任务。</div>
                    )}
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => nextToday && void toggleTask(nextToday)}
                    disabled={!nextToday || Boolean(taskBusyId)}
                  >
                    {nextToday ? '打卡' : '今日已完成'}
                  </Button>
                </div>

                <div className="plan-footnote">勾选任务即打卡；再次点击取消，进度回退。可编辑或删除单个任务，也可在阶段内追加任务。</div>
              </div>

              <div className="plan-detail__footer">
                <div className="row">
                  <Button
                    variant="secondary"
                    onClick={() => void openGenerate()}
                    disabled={!goals.length}
                    title={!goals.length ? '请先新建学习目标' : undefined}
                  >
                    AI 生成计划
                  </Button>
                  <Button variant="secondary" onClick={openManual}>
                    手工创建
                  </Button>
                </div>
                <div className="row">
                  <span className="aux">删除计划会级联删除阶段、任务与打卡。</span>
                  <Button variant="text" className="text-button--danger" onClick={() => setDeleteOpen(true)}>
                    删除计划
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <EmptyState
              icon="calendar"
              title="还没有学习计划"
              hint="先建目标，再用 AI 生成或手工创建计划。"
              action={
                <div className="row">
                  <Button variant="primary" onClick={() => void openGenerate()}>
                    AI 生成计划
                  </Button>
                  <Button variant="secondary" onClick={openManual}>
                    手工创建
                  </Button>
                </div>
              }
            />
          )}
        </section>
      </div>

      {/* 新建目标 */}
      <Dialog
        open={goalOpen}
        title="新建学习目标"
        onClose={() => setGoalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setGoalOpen(false)} autoFocus>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void saveGoal()}
              loading={goalSaving}
              loadingText="保存中…"
            >
              保存
            </Button>
          </>
        }
      >
        <div className="stack">
          {goalError && <InlineError message={goalError} />}
          <Field label="学科或目标名称" htmlFor="goal-subject">
            <Input
              id="goal-subject"
              value={goalForm.subject}
              onChange={(event) => setGoalForm({ ...goalForm, subject: event.target.value })}
              placeholder="例如：考研数学"
              maxLength={30}
            />
          </Field>
          <Field
            label="目标描述"
            htmlFor="goal-desc"
            aside={<span className="char-count">{Array.from(goalForm.goal_desc).length} / 200</span>}
          >
            <Textarea
              id="goal-desc"
              value={goalForm.goal_desc}
              onChange={(event) => setGoalForm({ ...goalForm, goal_desc: event.target.value })}
              placeholder="例如：12-20 前完成高数强化"
              rows={3}
            />
          </Field>
          <div className="form-row">
            <Field label="目标日期" htmlFor="goal-date">
              <Input
                id="goal-date"
                type="date"
                value={goalForm.target_date}
                min={todayStr()}
                onChange={(event) => setGoalForm({ ...goalForm, target_date: event.target.value })}
              />
            </Field>
            <Field label="优先级" htmlFor="goal-priority">
              <Select
                id="goal-priority"
                value={goalForm.priority}
                onChange={(event) =>
                  setGoalForm({
                    ...goalForm,
                    priority: Number(event.target.value) as 1 | 2 | 3,
                  })
                }
              >
                <option value={1}>高</option>
                <option value={2}>中</option>
                <option value={3}>低</option>
              </Select>
            </Field>
          </div>
        </div>
      </Dialog>

      {/* AI 生成计划 */}
      <Dialog
        open={generateOpen}
        title="AI 生成计划"
        onClose={() => {
          if (!genBusy) setGenerateOpen(false)
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setGenerateOpen(false)}
              disabled={genBusy}
              autoFocus
            >
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void submitGenerate()}
              loading={genBusy}
              loadingText="生成中…"
            >
              生成计划
            </Button>
          </>
        }
      >
        <div className="stack">
          {genError && <InlineError message={genError} />}
          <Field label="学习目标" htmlFor="gen-goal">
            <Select
              id="gen-goal"
              value={genGoalId}
              onChange={(event) => setGenGoalId(Number(event.target.value))}
              disabled={genBusy}
            >
              {goals.map((item) => (
                <option key={item.goal_id} value={item.goal_id}>
                  {item.subject} · {item.goal_desc}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="每日可用时长"
            htmlFor="gen-minutes"
            hint="15 至 240 分钟；每日任务总时长不会超过该值。"
          >
            <Input
              id="gen-minutes"
              type="number"
              min={15}
              max={240}
              value={genMinutes}
              onChange={(event) => setGenMinutes(Number(event.target.value))}
              disabled={genBusy}
              style={{ width: 140 }}
            />
          </Field>
          <Field
            label="参考文档范围"
            hint={
              genDocs.length
                ? '不勾选表示使用全部已索引文档。'
                : '知识库为空，将按学科通用阶段生成。'
            }
          >
            <div className="doc-checks">
              {genDocs.map((doc) => (
                <label className="doc-check" key={doc.doc_id}>
                  <input
                    type="checkbox"
                    checked={genDocIds.includes(doc.doc_id)}
                    disabled={genBusy}
                    onChange={(event) =>
                      setGenDocIds((previous) =>
                        event.target.checked
                          ? [...previous, doc.doc_id]
                          : previous.filter((id) => id !== doc.doc_id),
                      )
                    }
                  />
                  <span>{doc.doc_name}</span>
                </label>
              ))}
            </div>
          </Field>
          {genBusy && (
            <div className="gen-stage" role="status">
              <span className="skeleton skeleton-line" style={{ width: '100%' }} />
              <div className="aux">正在生成：{genStage}…</div>
            </div>
          )}
        </div>
      </Dialog>

      {/* 手工创建 */}
      <Dialog
        open={manualOpen}
        title="手工创建计划"
        onClose={() => setManualOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setManualOpen(false)} autoFocus>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void submitManual()}
              loading={manualBusy}
              loadingText="保存中…"
            >
              创建
            </Button>
          </>
        }
      >
        <div className="stack">
          {manualError && <InlineError message={manualError} />}
          <Field label="计划名称" htmlFor="manual-name">
            <Input
              id="manual-name"
              value={manualForm.plan_name}
              onChange={(event) => setManualForm({ ...manualForm, plan_name: event.target.value })}
              placeholder="例如：线代期末冲刺"
              maxLength={60}
            />
          </Field>
          <div className="form-row">
            <Field label="学科" htmlFor="manual-subject">
              <Input
                id="manual-subject"
                value={manualForm.subject}
                onChange={(event) => setManualForm({ ...manualForm, subject: event.target.value })}
                maxLength={20}
              />
            </Field>
            <Field label="开始日期" htmlFor="manual-start">
              <Input
                id="manual-start"
                type="date"
                value={manualForm.start_date}
                onChange={(event) => setManualForm({ ...manualForm, start_date: event.target.value })}
              />
            </Field>
            <Field label="结束日期" htmlFor="manual-end">
              <Input
                id="manual-end"
                type="date"
                value={manualForm.end_date}
                onChange={(event) => setManualForm({ ...manualForm, end_date: event.target.value })}
              />
            </Field>
          </div>
          <div className="manual-tasks">
            <div className="field__label">任务</div>
            {manualForm.tasks.map((task, index) => (
              <div className="manual-task-row" key={index}>
                <Input
                  value={task.task_text}
                  onChange={(event) =>
                    setManualForm({
                      ...manualForm,
                      tasks: manualForm.tasks.map((item, taskIndex) =>
                        taskIndex === index ? { ...item, task_text: event.target.value } : item,
                      ),
                    })
                  }
                  placeholder="任务内容，不超过 200 字"
                  maxLength={200}
                  aria-label={`任务 ${index + 1} 内容`}
                />
                <Input
                  type="date"
                  value={task.due_date}
                  onChange={(event) =>
                    setManualForm({
                      ...manualForm,
                      tasks: manualForm.tasks.map((item, taskIndex) =>
                        taskIndex === index ? { ...item, due_date: event.target.value } : item,
                      ),
                    })
                  }
                  aria-label={`任务 ${index + 1} 截止日期`}
                  style={{ width: 150 }}
                />
                <Input
                  type="number"
                  min={15}
                  max={60}
                  value={task.duration_min}
                  onChange={(event) =>
                    setManualForm({
                      ...manualForm,
                      tasks: manualForm.tasks.map((item, taskIndex) =>
                        taskIndex === index
                          ? { ...item, duration_min: Number(event.target.value) }
                          : item,
                      ),
                    })
                  }
                  aria-label={`任务 ${index + 1} 预计时长`}
                  style={{ width: 92 }}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`删除任务 ${index + 1}`}
                  disabled={manualForm.tasks.length === 1}
                  onClick={() =>
                    setManualForm({
                      ...manualForm,
                      tasks: manualForm.tasks.filter((_, taskIndex) => taskIndex !== index),
                    })
                  }
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setManualForm({
                  ...manualForm,
                  tasks: [
                    ...manualForm.tasks,
                    {
                      task_text: '',
                      due_date: manualForm.end_date,
                      duration_min: 30,
                    },
                  ],
                })
              }
            >
              <Icon name="plus" size={14} />
              添加任务
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={taskFormOpen}
        title={editingTask ? '编辑任务' : `添加任务 · ${activePhase ? phaseTitle(activePhase.phase_name) : ''}`}
        onClose={() => {
          if (!taskSaving) setTaskFormOpen(false)
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setTaskFormOpen(false)}
              disabled={taskSaving}
              autoFocus
            >
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void saveTask()}
              loading={taskSaving}
              loadingText="保存中…"
            >
              保存
            </Button>
          </>
        }
      >
        <div className="stack">
          {taskFormError && <InlineError message={taskFormError} />}
          <Field
            label="任务内容"
            htmlFor="task-text"
            aside={<span className="char-count">{Array.from(taskForm.task_text).length} / 200</span>}
          >
            <Textarea
              id="task-text"
              value={taskForm.task_text}
              onChange={(event) => setTaskForm({ ...taskForm, task_text: event.target.value })}
              rows={3}
              placeholder="例如：完成 10 道一元二次方程练习"
            />
          </Field>
          <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
            <Field label="截止日期" htmlFor="task-date">
              <Input
                id="task-date"
                type="date"
                value={taskForm.due_date}
                min={activePhase?.start_date}
                max={activePhase?.end_date}
                onChange={(event) => setTaskForm({ ...taskForm, due_date: event.target.value })}
              />
            </Field>
            <Field label="预计时长（分钟）" htmlFor="task-duration" hint="15 至 60 分钟">
              <Input
                id="task-duration"
                type="number"
                min={15}
                max={60}
                step={5}
                value={taskForm.duration_min}
                onChange={(event) =>
                  setTaskForm({ ...taskForm, duration_min: Number(event.target.value) })
                }
                style={{ width: 120 }}
              />
            </Field>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(taskToDelete)}
        title="删除任务"
        danger
        confirmText="删除"
        loading={taskDeleting}
        onClose={() => setTaskToDelete(null)}
        onConfirm={() => void confirmDeleteTask()}
      >
        删除“<strong>{taskToDelete?.task_text}</strong>”会同时删除它的打卡记录，计划进度将重新计算。
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        title="删除学习计划"
        danger
        confirmText="删除"
        loading={deleting}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      >
        删除“<strong>{detail?.plan_name}</strong>”会级联删除其阶段、任务和打卡记录，且无法恢复。学习目标不受影响。
      </ConfirmDialog>
    </div>
  )
}
