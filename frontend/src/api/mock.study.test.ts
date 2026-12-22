import { describe, expect, it } from 'vitest'
import {
  addTask,
  correctLatestAttempt,
  createGoal,
  createPlan,
  currentModelStatus,
  deletePlan,
  deleteTask,
  fileUrl,
  generatePlan,
  getMistake,
  getMistakeStats,
  getPlan,
  listGoals,
  listMistakes,
  listPlans,
  submitAttempt,
  updateGoal,
  updatePlan,
  updateTask,
} from './mock'
import { db } from './mockDb'
import { TODAY, settle, useMockDb } from '../test/mockHelpers'

useMockDb()

const mistake = (id: string) => db().mistakes.find((item) => item.wrong_id === id)!
const plan = (id: string) => db().plans.find((item) => item.plan_id === id)!
const allTasks = (id: string) => plan(id).phases.flatMap((phase) => phase.tasks)

/* ================= 错题 ================= */
describe('listMistakes', () => {
  it('默认每页 20 条，按创建时间倒序', async () => {
    const page = await settle(listMistakes({}))
    expect(page).toMatchObject({ total: 126, page_size: 20 })
    expect(page.items).toHaveLength(20)
    const times = page.items.map((item) => item.created_at)
    expect(times).toEqual([...times].sort().reverse())
  })

  it('今天到期：未掌握且复习日期不晚于今天', async () => {
    const page = await settle(listMistakes({ due: 'today' }))
    expect(page.total).toBe(8)
    expect(page.items.every((item) => item.master_state !== 'mastered' && item.next_review! <= TODAY)).toBe(true)
  })

  it.each([
    [{ difficulty: 3 }, (item: { difficulty: number }) => item.difficulty === 3],
    [{ master_state: 'mastered' }, (item: { master_state: string }) => item.master_state === 'mastered'],
    [{ kp_id: 2 }, (item: { kp_ids: number[] }) => item.kp_ids.includes(2)],
    [{ keyword: '级数' }, (item: { question_text: string }) => item.question_text.includes('级数')],
  ])('按条件 %o 筛选', async (filter, predicate) => {
    const page = await settle(listMistakes({ ...filter, page_size: 200 }))
    expect(page.total).toBeGreaterThan(0)
    expect(page.items.every(predicate as (item: unknown) => boolean)).toBe(true)
  })

  it('多个条件同时生效（取交集）', async () => {
    const page = await settle(listMistakes({ kp_id: 1, master_state: 'mastered', page_size: 200 }))
    expect(page.items.every((item) => item.kp_ids.includes(1) && item.master_state === 'mastered')).toBe(true)
  })
})

describe('getMistake / getMistakeStats', () => {
  it('getMistake 不存在时报 404', async () => {
    await expect(settle(getMistake('wrg_0001'))).resolves.toMatchObject({ right_answer: '1' })
    await expect(settle(getMistake('nope'))).rejects.toMatchObject({ status: 404 })
  })

  it('统计总数、今日到期、已掌握与正确率', async () => {
    const stats = await settle(getMistakeStats())
    expect(stats).toMatchObject({ total: 126, due_today: 8, mastered: 57 })
    // 前 100 道各有 1 次作答，其中第 75~100 道（26 道）答错
    expect(stats.accuracy).toBeCloseTo(74 / 100)
  })

  it('高频错误知识点最多 5 个，按错题数倒序', async () => {
    const { top_points } = await settle(getMistakeStats())
    expect(top_points.length).toBeLessThanOrEqual(5)
    const counts = top_points.map((point) => point.wrong_count)
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
  })

  it('没有作答记录时正确率为 0（避免除以 0）', async () => {
    db().mistakes.forEach((item) => {
      item.attempts = []
    })
    expect((await settle(getMistakeStats())).accuracy).toBe(0)
  })
})

describe('submitAttempt 判分', () => {
  it('答对：复习次数 +1，状态变为“模糊”，间隔 2 天', async () => {
    // wrg_0001：标准答案 “1”，复习次数 0
    const result = await settle(submitAttempt('wrg_0001', '1', 30))
    expect(result).toMatchObject({ is_correct: true, master_state: 'vague', next_review: '2025-06-12' })
    expect(result.explanation).toContain('直接代入')
    expect(mistake('wrg_0001').review_count).toBe(1)
  })

  it('第 3 次答对：变为“已掌握”，30 天后复习（边界）', async () => {
    // wrg_0003：复习次数 2
    const result = await settle(submitAttempt('wrg_0003', 'P(A∩B)/P(B)', 30))
    expect(result).toMatchObject({ is_correct: true, master_state: 'mastered', next_review: '2025-07-10' })
  })

  it('答错：复习次数清零，状态为“未掌握”，明天复习', async () => {
    const result = await settle(submitAttempt('wrg_0003', '不会', 30))
    expect(result).toMatchObject({ is_correct: false, master_state: 'unmastered', next_review: '2025-06-11' })
    expect(result.explanation).toContain('标准答案是“P(A∩B)/P(B)”')
    expect(mistake('wrg_0003').review_count).toBe(0)
  })

  it('忽略大小写、空白和常见标点', async () => {
    const result = await settle(submitAttempt('wrg_0003', '  p(a∩b) / p(b)。 ', 30))
    expect(result.is_correct).toBe(true)
  })

  it('答案中包含完整的标准答案也判对', async () => {
    expect((await settle(submitAttempt('wrg_0002', '这个级数发散', 30))).is_correct).toBe(true)
  })

  it('标准答案只有 1 个字符时，不能靠“包含”判对', async () => {
    expect((await settle(submitAttempt('wrg_0001', '10', 30))).is_correct).toBe(false)
  })

  it('空答案判错', async () => {
    expect((await settle(submitAttempt('wrg_0001', '   ', 30))).is_correct).toBe(false)
  })

  it('每次作答都追加一条作答记录', async () => {
    const before = mistake('wrg_0001').attempts!.length
    await settle(submitAttempt('wrg_0001', '1', 42))
    const attempts = mistake('wrg_0001').attempts!
    expect(attempts).toHaveLength(before + 1)
    expect(attempts[attempts.length - 1]).toMatchObject({
      stu_answer: '1',
      is_correct: true,
      duration: 42,
      answered_at: '2025-06-10T12:00:00',
    })
  })

  it('错题不存在时报 404', async () => {
    await expect(settle(submitAttempt('nope', '1', 1))).rejects.toMatchObject({ status: 404 })
  })

  it('只答出标准答案的一部分不判对', async () => {
    expect((await settle(submitAttempt('wrg_0002', '发', 30))).is_correct).toBe(false)
  })
})

describe('correctLatestAttempt 人工修正', () => {
  it('改判为正确：更新最近一次作答，状态“模糊”，4 天后复习', async () => {
    await settle(submitAttempt('wrg_0001', '不会', 30))
    const result = await settle(correctLatestAttempt('wrg_0001', true, '其实写对了'))
    expect(result).toMatchObject({ is_correct: true, master_state: 'vague', next_review: '2025-06-14' })
    const attempts = mistake('wrg_0001').attempts!
    expect(attempts[attempts.length - 1]).toMatchObject({ is_correct: true, remark: '其实写对了' })
  })

  it('改判为错误：状态“未掌握”，明天复习；备注去除首尾空白后保存', async () => {
    const result = await settle(correctLatestAttempt('wrg_0001', false, '  步骤漏写  '))
    expect(result).toMatchObject({ is_correct: false, master_state: 'unmastered', next_review: '2025-06-11' })
    const attempts = mistake('wrg_0001').attempts!
    expect(attempts[attempts.length - 1].remark).toBe('步骤漏写')
  })

  it('修正说明为空或仅空白时报 422', async () => {
    for (const remark of ['', '  ']) {
      await expect(settle(correctLatestAttempt('wrg_0001', true, remark))).rejects.toMatchObject({
        status: 422,
      })
    }
  })

  it('没有作答记录时也能更新掌握状态', async () => {
    // wrg_0101 起没有作答记录
    expect(mistake('wrg_0101').attempts).toEqual([])
    await expect(settle(correctLatestAttempt('wrg_0101', true, '人工复核'))).resolves.toMatchObject({ master_state: 'vague' })
  })

  it('错题不存在时报 404', async () => {
    await expect(settle(correctLatestAttempt('nope', true, '人工复核'))).rejects.toMatchObject({ status: 404 })
  })
})

/* ================= 学习目标 ================= */
describe('学习目标', () => {
  const goalInput = (patch: Record<string, unknown> = {}) => ({
    subject: '英语',
    goal_desc: '背完四级词汇',
    target_date: '2025-07-01',
    priority: 3 as const,
    ...patch,
  })

  it('listGoals 按优先级升序', async () => {
    const goals = await settle(listGoals())
    expect(goals.map((goal) => goal.priority)).toEqual([1, 2])
  })

  it('createGoal 编号自增，并去掉首尾空格', async () => {
    const goal = await settle(createGoal(goalInput({ subject: ' 英语 ', goal_desc: ' 背单词 ' })))
    expect(goal).toMatchObject({ goal_id: 3, subject: '英语', goal_desc: '背单词' })
  })

  it('学科不能为空', async () => {
    await expect(settle(createGoal(goalInput({ subject: ' ' })))).rejects.toMatchObject({ message: '学科不能为空' })
  })

  it('目标描述：200 字可以，201 字报错', async () => {
    await expect(settle(createGoal(goalInput({ goal_desc: '字'.repeat(200) })))).resolves.toBeTruthy()
    await expect(settle(createGoal(goalInput({ goal_desc: '字'.repeat(201) })))).rejects.toMatchObject({
      message: '目标描述不能超过 200 字',
    })
  })

  it('目标日期：今天可以，昨天报 E_PLAN_INVALID', async () => {
    await expect(settle(createGoal(goalInput({ target_date: TODAY })))).resolves.toBeTruthy()
    await expect(settle(createGoal(goalInput({ target_date: '2025-06-09' })))).rejects.toMatchObject({
      code: 'E_PLAN_INVALID',
    })
  })

  it('updateGoal 修改字段，不存在时报 404', async () => {
    await expect(settle(updateGoal(1, { priority: 3 }))).resolves.toMatchObject({ priority: 3 })
    await expect(settle(updateGoal(999, {}))).rejects.toMatchObject({ status: 404 })
  })
})

/* ================= 学习计划 ================= */
describe('listPlans / getPlan', () => {
  it('列表只返回摘要字段，不包含阶段明细', async () => {
    const page = await settle(listPlans())
    expect(page.total).toBe(db().plans.length)
    expect(page.items[0]).not.toHaveProperty('phases')
  })

  it('分页', async () => {
    const page = await settle(listPlans({ page: 2, page_size: 2 }))
    expect(page.items).toHaveLength(Math.max(0, db().plans.length - 2))
  })

  it('getPlan 返回深拷贝，修改返回值不影响数据', async () => {
    const detail = await settle(getPlan('plan_func'))
    detail.phases[0].tasks[0].task_text = '被改了'
    expect(plan('plan_func').phases[0].tasks[0].task_text).not.toBe('被改了')
  })

  it('getPlan 不存在时报 404', async () => {
    await expect(settle(getPlan('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('generatePlan（AI 生成）', () => {
  it('目标不存在时报 404', async () => {
    await expect(settle(generatePlan({ goal_id: 999, daily_minutes: 60 }))).rejects.toMatchObject({ status: 404 })
  })

  it.each([14, 241])('每日时长越界 %i 分钟', async (minutes) => {
    await expect(settle(generatePlan({ goal_id: 1, daily_minutes: minutes }))).rejects.toMatchObject({
      code: 'E_PLAN_INVALID',
    })
  })

  it.each([15, 240])('每日时长边界 %i 分钟可以生成', async (minutes) => {
    await expect(settle(generatePlan({ goal_id: 1, daily_minutes: minutes }))).resolves.toBeTruthy()
  })

  it('剩余天数 ≥ 3 时生成“基础 / 强化 / 冲刺”三阶段计划', async () => {
    const result = await settle(generatePlan({ goal_id: 1, daily_minutes: 60, document_ids: ['doc_ds'] }))
    expect(result.phases.map((phase) => phase.phase_name)).toEqual(['基础', '强化', '冲刺'])
    expect(result.phases.map((phase) => phase.tasks.length)).toEqual([5, 3, 2])
    expect(result).toMatchObject({
      plan_name: '考研数学 · 三阶段计划',
      create_mode: 'ai',
      based_on_documents: true,
      progress: 0,
      start_date: TODAY,
      end_date: db().goals[0].target_date,
    })
    expect(db().plans[0]).toBe(result)
  })

  it('每个任务的时长在 15 ~ 60 分钟之间', async () => {
    const small = await settle(generatePlan({ goal_id: 1, daily_minutes: 15 }))
    const large = await settle(generatePlan({ goal_id: 1, daily_minutes: 240 }))
    const durations = [...small.phases, ...large.phases].flatMap((phase) => phase.tasks.map((task) => task.duration_min))
    expect(Math.min(...durations)).toBeGreaterThanOrEqual(15)
    expect(Math.max(...durations)).toBeLessThanOrEqual(60)
  })

  it('剩余天数 < 3 时只生成“冲刺”计划', async () => {
    const goal = await settle(
      createGoal({ subject: '物理', goal_desc: '明天考试', target_date: '2025-06-11', priority: 1 }),
    )
    const result = await settle(
      generatePlan({ goal_id: goal.goal_id, daily_minutes: 60, document_ids: [] }),
    )
    expect(result.phases.map((phase) => phase.phase_name)).toEqual(['冲刺'])
    expect(result.plan_name).toBe('物理 · 冲刺计划')
    expect(result.based_on_documents).toBe(false)
  })

  it('省略 document_ids 时参考全部已索引文档', async () => {
    const goal = await settle(
      createGoal({ subject: '数学', goal_desc: '复习', target_date: '2025-06-20', priority: 2 }),
    )
    const result = await settle(generatePlan({ goal_id: goal.goal_id, daily_minutes: 60 }))
    expect(result.based_on_documents).toBe(true)
  })
})

describe('createPlan（手工创建）', () => {
  const planInput = (patch: Record<string, unknown> = {}) => ({
    plan_name: '英语周计划',
    subject: '英语',
    start_date: TODAY,
    end_date: '2025-06-17',
    tasks: [
      { task_text: '背单词', due_date: TODAY, duration_min: 30 },
      { task_text: '做阅读', due_date: '2025-06-11', duration_min: 40 },
    ],
    ...patch,
  })

  it('名称为空或超过 60 字时报错', async () => {
    await expect(settle(createPlan(planInput({ plan_name: ' ' })))).rejects.toMatchObject({ message: '计划名称不能为空' })
    await expect(settle(createPlan(planInput({ plan_name: '计'.repeat(60) })))).resolves.toBeTruthy()
    await expect(settle(createPlan(planInput({ plan_name: '计'.repeat(61) })))).rejects.toMatchObject({
      message: '计划名称不能超过 60 字',
    })
  })

  it('结束日期早于开始日期时报错，同一天可以', async () => {
    await expect(settle(createPlan(planInput({ end_date: '2025-06-09' })))).rejects.toMatchObject({
      code: 'E_PLAN_INVALID',
    })
    await expect(settle(createPlan(planInput({ end_date: TODAY })))).resolves.toBeTruthy()
  })

  it('未关联目标时自动创建一个学习目标', async () => {
    const result = await settle(createPlan(planInput({ subject: '' })))
    const goal = db().goals.find((item) => item.goal_id === result.goal_id)!
    expect(goal).toMatchObject({ subject: '通用', goal_desc: '英语周计划（手工创建）', target_date: '2025-06-17', priority: 3 })
    expect(result.subject).toBeNull()
  })

  it('关联已有目标时不新建目标', async () => {
    const before = db().goals.length
    const result = await settle(createPlan(planInput({ goal_id: 2 })))
    expect(result.goal_id).toBe(2)
    expect(db().goals).toHaveLength(before)
  })

  it('任务全部放在一个阶段中，并算出今日任务', async () => {
    const result = await settle(createPlan(planInput()))
    expect(result.create_mode).toBe('manual')
    expect(result.phases).toHaveLength(1)
    expect(result.phases[0].tasks.map((task) => task.task_state)).toEqual(['todo', 'todo'])
    expect(result.today_tasks.map((task) => task.task_text)).toEqual(['背单词'])
  })
})

describe('updatePlan / deletePlan', () => {
  it('updatePlan 修改名称与日期，不存在时报 404', async () => {
    await expect(settle(updatePlan('plan_func', { plan_name: '新名字' }))).resolves.toMatchObject({ plan_name: '新名字' })
    await expect(settle(updatePlan('nope', {}))).rejects.toMatchObject({ status: 404 })
  })

  it('deletePlan 删除计划；计划不存在时静默成功', async () => {
    await settle(deletePlan('plan_func'))
    expect(db().plans.some((item) => item.plan_id === 'plan_func')).toBe(false)
    await expect(settle(deletePlan('nope'))).resolves.toBeUndefined()
  })
})

describe('任务增删改与进度重算', () => {
  const expectedProgress = (id: string) => {
    const tasks = allTasks(id)
    return Math.round((tasks.filter((task) => task.task_state === 'done').length / tasks.length) * 100)
  }

  it('addTask 加入指定阶段并重算进度', async () => {
    const task = await settle(
      addTask('plan_func', { task_text: '新任务', due_date: TODAY, duration_min: 20, phase_no: 2 }),
    )
    expect(task.phase_no).toBe(2)
    expect(plan('plan_func').phases[1].tasks).toContainEqual(task)
    expect(plan('plan_func').progress).toBe(expectedProgress('plan_func'))
    expect(plan('plan_func').today_tasks.map((item) => item.task_id)).toContain(task.task_id)
  })

  it('addTask 阶段不存在时放入第一个阶段', async () => {
    const task = await settle(addTask('plan_func', { task_text: 'x', due_date: TODAY, duration_min: 10, phase_no: 99 }))
    expect(task.phase_no).toBe(1)
  })

  it('addTask 计划不存在时报 404', async () => {
    await expect(settle(addTask('nope', { task_text: 'x', due_date: TODAY, duration_min: 10 }))).rejects.toMatchObject({
      status: 404,
    })
  })

  it('updateTask 标记完成：记录完成时间与打卡，并返回新进度', async () => {
    const { task, progress } = await settle(updateTask('task_02', { task_state: 'done' }))
    expect(task).toMatchObject({
      task_state: 'done',
      finished_at: '2025-06-10T12:00:00',
      checkin: { checkin_date: TODAY, duration: task.duration_min, remark: null },
    })
    expect(progress).toBe(expectedProgress('plan_func'))
  })

  it('updateTask 改回未完成：清除完成时间与打卡', async () => {
    const { task } = await settle(updateTask('task_01', { task_state: 'todo' }))
    expect(task).toMatchObject({ task_state: 'todo', finished_at: null, checkin: null })
  })

  it('updateTask 只改文字时不影响完成状态', async () => {
    const { task } = await settle(updateTask('task_01', { task_text: '改名' }))
    expect(task).toMatchObject({ task_text: '改名', task_state: 'done' })
    expect(task.checkin).not.toBeNull()
  })

  it('全部任务完成时进度为 100', async () => {
    for (const task of allTasks('plan_func')) {
      await settle(updateTask(task.task_id, { task_state: 'done' }))
    }
    expect(plan('plan_func').progress).toBe(100)
  })

  it('deleteTask 删除任务并重算进度；删光后进度为 0', async () => {
    for (const task of allTasks('plan_func')) {
      await settle(deleteTask(task.task_id))
    }
    expect(allTasks('plan_func')).toEqual([])
    expect(plan('plan_func').progress).toBe(0)
  })

  it('updateTask / deleteTask 任务不存在时报 404', async () => {
    await expect(settle(updateTask('nope', {}))).rejects.toMatchObject({ status: 404 })
    await expect(settle(deleteTask('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('其他', () => {
  it('fileUrl 返回已上传文件的地址，未知文件返回空串', () => {
    db().files.file_1 = 'data:image/png;base64,xx'
    expect(fileUrl('file_1')).toBe('data:image/png;base64,xx')
    expect(fileUrl('nope')).toBe('')
  })

  it('mock 模式下模型状态始终为 ok', () => {
    expect(currentModelStatus()).toBe('ok')
  })
})
