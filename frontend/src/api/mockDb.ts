import type {
  Agent,
  DocChunk,
  DocumentItem,
  Goal,
  KnowledgePoint,
  MasteryRow,
  Message,
  Mistake,
  PersonaTemplate,
  PlanDetail,
  ProfileOverview,
  ProfileReport,
  Session,
} from './types'
import { addDays, dateOnly, localDateTime, todayStr, uid } from '../utils/format'

const STORAGE_KEY = 'ai-study-helper-mock-v7'

export interface MockState {
  sessions: Session[]
  messages: Message[]
  documents: DocumentItem[]
  agents: Agent[]
  templates: PersonaTemplate[]
  currentAgentId: string
  profile: ProfileOverview
  report: ProfileReport
  mastery: MasteryRow[]
  mistakes: Mistake[]
  /** 旧版本本地数据可能没有该字段，读取时由 mock 接口按掌握度与错题补齐 */
  knowledgePoints?: KnowledgePoint[]
  goals: Goal[]
  plans: PlanDetail[]
  files: Record<string, string>
  retrievalBySession: Record<string, boolean>
}

function isoAt(daysAgo: number, hour: number, minute: number): string {
  const date = new Date()
  date.setDate(date.getDate() - daysAgo)
  date.setHours(hour, minute, 0, 0)
  return localDateTime(date)
}

function atHourToday(hour: number, minute: number): string {
  const date = new Date()
  date.setHours(hour, minute, 0, 0)
  return localDateTime(date)
}

function seedAgents(): Agent[] {
  const now = localDateTime()
  const base = (id: string, name: string, tpl: string, prompt: string, builtIn: boolean) => ({
    agent_id: id,
    agent_name: name,
    tpl_id: tpl,
    prompt,
    model_params: { temperature: 0.7, max_tokens: 2048 },
    enabled: true,
    built_in: builtIn,
    created_at: now,
    updated_at: now,
  })
  return [
    base(
      'agt_patient',
      '耐心讲解型',
      'tpl_patient',
      '你是一位耐心的大学数学助教，先确认题目条件，再分步讲解，最后总结易错点。',
      true,
    ),
    base(
      'agt_concise',
      '简洁答疑型',
      'tpl_concise',
      '你是一位简洁的答疑助教，直接给出结论与关键步骤，避免展开无关内容。',
      true,
    ),
    base(
      'agt_exam',
      '考试冲刺型',
      'tpl_exam',
      '你是一位考试冲刺教练，围绕考点、常见题型和得分步骤讲解，提醒时间分配。',
      true,
    ),
    base(
      'agt_coach',
      '我的错题教练',
      'tpl_socratic',
      '你是一位错题教练，用提问引导学生自己发现错误原因，不直接给出完整答案。',
      false,
    ),
    base(
      'agt_paper',
      '论文阅读助手',
      'tpl_thesis',
      '你是一位论文阅读助手，帮助梳理论文结构、方法与结论，并解释关键术语。',
      false,
    ),
  ]
}

function seedTemplates(): PersonaTemplate[] {
  return [
    {
      tpl_id: 'tpl_patient',
      tpl_name: '耐心讲解',
      prompt: '你是一位耐心的大学数学助教，先确认题目条件，再分步讲解，最后总结易错点。',
      model_params: { temperature: 0.7, max_tokens: 2048 },
      subject: '数学',
    },
    {
      tpl_id: 'tpl_concise',
      tpl_name: '简洁答疑',
      prompt: '你是一位简洁的答疑助教，直接给出结论与关键步骤，避免展开无关内容。',
      model_params: { temperature: 0.4, max_tokens: 1024 },
      subject: '通用',
    },
    {
      tpl_id: 'tpl_exam',
      tpl_name: '考试冲刺',
      prompt: '你是一位考试冲刺教练，围绕考点、常见题型和得分步骤讲解，提醒时间分配。',
      model_params: { temperature: 0.5, max_tokens: 2048 },
      subject: '数学',
    },
    {
      tpl_id: 'tpl_socratic',
      tpl_name: '苏格拉底',
      prompt: '你是一位使用苏格拉底式提问的助教，通过连续追问引导学生自己得出结论。',
      model_params: { temperature: 0.8, max_tokens: 2048 },
      subject: '通用',
    },
    {
      tpl_id: 'tpl_thesis',
      tpl_name: '论文导师',
      prompt: '你是一位论文导师，帮助学生拆解论文结构、方法与论证，指出可改进之处。',
      model_params: { temperature: 0.6, max_tokens: 3072 },
      subject: '通用',
    },
  ]
}

function seedDocuments(): DocumentItem[] {
  return [
    {
      doc_id: 'doc_ds',
      doc_name: '数据结构讲义.pdf',
      file_type: 'pdf',
      file_size: Math.round(8.4 * 1024 * 1024),
      doc_state: 'indexed',
      chunk_count: 126,
      fail_reason: null,
      uploaded_at: isoAt(1, 10, 12),
    },
    {
      doc_id: 'doc_la',
      doc_name: '线性代数笔记.docx',
      file_type: 'docx',
      file_size: Math.round(1.2 * 1024 * 1024),
      doc_state: 'indexed',
      chunk_count: 48,
      fail_reason: null,
      uploaded_at: isoAt(2, 16, 40),
    },
    {
      doc_id: 'doc_prob',
      doc_name: '概率论讲义.pptx',
      file_type: 'pptx',
      file_size: Math.round(12.6 * 1024 * 1024),
      doc_state: 'parsed',
      chunk_count: 0,
      fail_reason: null,
      uploaded_at: isoAt(3, 15, 2),
    },
    {
      doc_id: 'doc_en',
      doc_name: '英语阅读材料.pdf',
      file_type: 'pdf',
      file_size: Math.round(0.8 * 1024 * 1024),
      doc_state: 'failed',
      chunk_count: 0,
      fail_reason: '未解析出文本，可能是扫描版 PDF',
      uploaded_at: isoAt(4, 9, 30),
    },
    {
      doc_id: 'doc_dm',
      doc_name: '离散数学.txt',
      file_type: 'txt',
      file_size: Math.round(0.2 * 1024 * 1024),
      doc_state: 'indexed',
      chunk_count: 31,
      fail_reason: null,
      uploaded_at: isoAt(5, 20, 15),
    },
    {
      doc_id: 'doc_algo',
      doc_name: '算法导论.pdf',
      file_type: 'pdf',
      file_size: Math.round(18.9 * 1024 * 1024),
      doc_state: 'indexed',
      chunk_count: 302,
      fail_reason: null,
      uploaded_at: isoAt(6, 14, 22),
    },
    {
      doc_id: 'doc_co',
      doc_name: '计算机组成原理.pdf',
      file_type: 'pdf',
      file_size: Math.round(15.2 * 1024 * 1024),
      doc_state: 'indexed',
      chunk_count: 87,
      fail_reason: null,
      uploaded_at: isoAt(7, 11, 5),
    },
  ]
}

const QUESTION_PATTERNS: Array<{
  text: string
  kp: string
  kpId: number
  difficulty: 1 | 2 | 3
  answer: string
  explanation: string
}> = [
  {
    text: '求 f(x)=x^2 在 x=1 处极限',
    kp: '函数极限',
    kpId: 1,
    difficulty: 2,
    answer: '1',
    explanation: '直接代入 x=1，得 f(1)=1。函数在该点连续，极限等于函数值。',
  },
  {
    text: '判断级数 ∑1/n 是否收敛',
    kp: '级数收敛',
    kpId: 2,
    difficulty: 3,
    answer: '发散',
    explanation: '这是调和级数，满足 p=1 的 p 级数，p≤1 时发散。',
  },
  {
    text: '求 P(A|B)',
    kp: '概率分布',
    kpId: 3,
    difficulty: 1,
    answer: 'P(A∩B)/P(B)',
    explanation: '条件概率定义：P(A|B)=P(A∩B)/P(B)，要求 P(B)>0。',
  },
  {
    text: '求矩阵 A 的特征值',
    kp: '矩阵',
    kpId: 4,
    difficulty: 2,
    answer: '解 |A-λE|=0',
    explanation: '由特征方程 |A-λE|=0 求 λ，再代回 (A-λE)x=0 求特征向量。',
  },
  {
    text: '求 ∫x·e^x dx',
    kp: '不定积分',
    kpId: 5,
    difficulty: 2,
    answer: '(x-1)e^x+C',
    explanation: '分部积分：令 u=x，dv=e^x dx，得 ∫x e^x dx = x e^x - e^x + C。',
  },
  {
    text: '证明函数 f(x)=x^2 在区间 [0,1] 上连续',
    kp: '连续',
    kpId: 6,
    difficulty: 1,
    answer: '多项式函数连续',
    explanation: '多项式函数在实数域上连续，因此在其定义区间 [0,1] 上连续。',
  },
]

function seedMistakes(): Mistake[] {
  const items: Mistake[] = []
  const today = todayStr()
  const questions = QUESTION_PATTERNS
  for (let index = 0; index < 126; index += 1) {
    const pattern = questions[index % questions.length]
    const mastered = index >= 8 && index < 65
    const due = index < 8
    const failed = index >= 74 && index < 100
    const createdDaysAgo = Math.floor(index / 4) + 1
    const reviewDate = mastered
      ? null
      : due
        ? today
        : addDays(today, (index % 18) + 1)
    const attempts =
      index < 100
        ? [
            {
              stu_answer: failed ? '不确定' : pattern.answer,
              is_correct: !failed,
              duration: 60 + (index % 90),
              answered_at: isoAt(Math.max(0, createdDaysAgo - 1), 20, 10),
            },
          ]
        : []
    items.push({
      wrong_id: `wrg_${String(index + 1).padStart(4, '0')}`,
      question_text: index < questions.length ? pattern.text : `${pattern.text}（变式 ${index + 1}）`,
      question_image: null,
      right_answer: pattern.answer,
      kp_ids: [pattern.kpId],
      kp_names: [pattern.kp],
      err_reason: ['概念不清', '计算失误', '审题错误', '其他'][index % 4],
      difficulty: pattern.difficulty,
      master_state: mastered
        ? 'mastered'
        : index < 8
          ? index % 3 === 1
            ? 'vague'
            : 'unmastered'
          : index % 3 === 0
            ? 'vague'
            : 'unmastered',
      review_count: mastered ? 3 : index % 4,
      next_review: reviewDate,
      source_msg_id: null,
      created_at: isoAt(createdDaysAgo, 19, 30),
      attempts,
    })
  }
  return items
}

function seedPlans(): { goals: Goal[]; plans: PlanDetail[] } {
  const today = todayStr()
  const goals: Goal[] = [
    {
      goal_id: 1,
      subject: '考研数学',
      goal_desc: `${addDays(today, 10).slice(5)} 前完成高数强化`,
      target_date: addDays(today, 10),
      priority: 1,
    },
    {
      goal_id: 2,
      subject: '期末复习',
      goal_desc: `${addDays(today, 20).slice(5)} 前过完线代`,
      target_date: addDays(today, 20),
      priority: 2,
    },
  ]

  const phase1Start = addDays(today, -19)
  const phase1End = addDays(today, -15)
  const phase2Start = addDays(today, -14)
  const phase2End = addDays(today, -9)
  const phase3Start = addDays(today, -8)
  const phase3End = addDays(today, -6)

  const plan: PlanDetail = {
    plan_id: 'plan_func',
    goal_id: 1,
    plan_name: '函数与导数两周计划',
    subject: '数学',
    create_mode: 'ai',
    based_on_documents: true,
    progress: 25,
    start_date: phase1Start,
    end_date: phase3End,
    phases: [
      {
        phase_no: 1,
        phase_name: '基础',
        start_date: phase1Start,
        end_date: phase1End,
        tasks: [
          {
            task_id: 'task_01',
            phase_no: 1,
            task_text: '复习函数定义域',
            due_date: addDays(today, -2),
            duration_min: 30,
            task_state: 'done',
            finished_at: isoAt(2, 20, 0),
            checkin: { checkin_date: addDays(today, -2), duration: 30, remark: null },
          },
          {
            task_id: 'task_02',
            phase_no: 1,
            task_text: '整理等价无穷小',
            due_date: today,
            duration_min: 40,
            task_state: 'todo',
            finished_at: null,
            checkin: null,
          },
          {
            task_id: 'task_03',
            phase_no: 1,
            task_text: '做 10 道极限题',
            due_date: addDays(today, 1),
            duration_min: 45,
            task_state: 'todo',
            finished_at: null,
            checkin: null,
          },
        ],
      },
      {
        phase_no: 2,
        phase_name: '强化',
        start_date: phase2Start,
        end_date: phase2End,
        tasks: [
          {
            task_id: 'task_04',
            phase_no: 2,
            task_text: '导数综合题训练',
            due_date: addDays(today, 3),
            duration_min: 60,
            task_state: 'todo',
            finished_at: null,
            checkin: null,
          },
        ],
      },
      {
        phase_no: 3,
        phase_name: '冲刺',
        start_date: phase3Start,
        end_date: phase3End,
        tasks: [],
      },
    ],
    today_tasks: [],
  }
  plan.today_tasks = plan.phases
    .flatMap((phase) => phase.tasks)
    .filter((task) => task.due_date === today)

  const plan2: PlanDetail = {
    plan_id: 'plan_linear',
    goal_id: 2,
    plan_name: '线代期末冲刺',
    subject: '数学',
    create_mode: 'manual',
    based_on_documents: false,
    progress: 0,
    start_date: addDays(today, 2),
    end_date: addDays(today, 20),
    phases: [
      {
        phase_no: 1,
        phase_name: '基础',
        start_date: addDays(today, 2),
        end_date: addDays(today, 20),
        tasks: [
          {
            task_id: 'task_11',
            phase_no: 1,
            task_text: '复习矩阵初等变换',
            due_date: addDays(today, 4),
            duration_min: 30,
            task_state: 'todo',
            finished_at: null,
            checkin: null,
          },
        ],
      },
    ],
    today_tasks: [],
  }

  const plan3: PlanDetail = {
    plan_id: 'plan_prob',
    goal_id: 1,
    plan_name: '概率论错题复习',
    subject: '数学',
    create_mode: 'manual',
    based_on_documents: false,
    progress: 100,
    start_date: addDays(today, -30),
    end_date: addDays(today, -20),
    phases: [
      {
        phase_no: 1,
        phase_name: '冲刺',
        start_date: addDays(today, -30),
        end_date: addDays(today, -20),
        tasks: [
          {
            task_id: 'task_21',
            phase_no: 1,
            task_text: '完成概率论错题二刷',
            due_date: addDays(today, -22),
            duration_min: 40,
            task_state: 'done',
            finished_at: isoAt(22, 21, 0),
            checkin: { checkin_date: addDays(today, -22), duration: 40, remark: null },
          },
        ],
      },
    ],
    today_tasks: [],
  }

  return { goals, plans: [plan, plan2, plan3] }
}

function seedMastery(): MasteryRow[] {
  return [
    {
      kp_id: 1,
      kp_name: '函数极限',
      subject: '数学',
      mastery: 0.32,
      answer_count: 18,
      correct_count: 6,
      mastery_state: 'ok',
    },
    {
      kp_id: 2,
      kp_name: '级数收敛',
      subject: '数学',
      mastery: 0.41,
      answer_count: 12,
      correct_count: 5,
      mastery_state: 'ok',
    },
    {
      kp_id: 3,
      kp_name: '概率分布',
      subject: '数学',
      mastery: 0.48,
      answer_count: 9,
      correct_count: 4,
      mastery_state: 'ok',
    },
    {
      kp_id: 4,
      kp_name: '矩阵',
      subject: '数学',
      mastery: 0.55,
      answer_count: 6,
      correct_count: 3,
      mastery_state: 'ok',
    },
    {
      kp_id: 5,
      kp_name: '不定积分',
      subject: '数学',
      mastery: 0.62,
      answer_count: 2,
      correct_count: 1,
      mastery_state: 'insufficient',
    },
    {
      kp_id: 6,
      kp_name: '连续',
      subject: '数学',
      mastery: 0,
      answer_count: 0,
      correct_count: 0,
      mastery_state: 'pending',
    },
  ]
}

function seedSessions(): { sessions: Session[]; messages: Message[] } {
  const sessions: Session[] = [
    {
      session_id: 'ses_blackred',
      session_type: 'text',
      title: '红黑树插入旋转',
      message_count: 4,
      start_time: atHourToday(10, 20),
      last_message_at: atHourToday(10, 24),
    },
    {
      session_id: 'ses_limit',
      session_type: 'text',
      title: '函数极限复习',
      message_count: 6,
      start_time: isoAt(1, 19, 40),
      last_message_at: isoAt(1, 19, 58),
    },
    {
      session_id: 'ses_prob',
      session_type: 'text',
      title: '概率论错题',
      message_count: 4,
      start_time: isoAt(3, 21, 0),
      last_message_at: isoAt(3, 21, 12),
    },
    {
      session_id: 'ses_linear',
      session_type: 'image',
      title: '线性代数讲义',
      message_count: 2,
      start_time: isoAt(5, 15, 30),
      last_message_at: isoAt(5, 15, 42),
    },
  ]

  const messages: Message[] = [
    {
      msg_id: 'msg_br_1',
      session_id: 'ses_blackred',
      role: 'user',
      msg_type: 'text',
      content: '红黑树插入后为什么要旋转？',
      agent_id: null,
      created_at: atHourToday(10, 21),
    },
    {
      msg_id: 'msg_br_2',
      session_id: 'ses_blackred',
      role: 'assistant',
      msg_type: 'text',
      content:
        '旋转是为了在插入或删除后恢复红黑性质：根为黑、红节点不相邻、黑高一致。\n\n插入节点先染红；若父节点也是红，就要通过变色和旋转把冲突向上转移。',
      agent_id: 'agt_patient',
      created_at: atHourToday(10, 22),
      citations: [
        {
          ref_no: 1,
          doc_id: 'doc_ds',
          doc_name: '数据结构讲义.pdf',
          hit_chunk: '红黑树的插入操作可能破坏红黑性质，需要通过变色与旋转恢复……',
          score: 0.87,
          page_no: 42,
        },
        {
          ref_no: 2,
          doc_id: 'doc_la',
          doc_name: '线性代数笔记.docx',
          hit_chunk: '旋转操作可视为对树结构的局部线性变换……',
          score: 0.81,
          page_no: 6,
        },
      ],
    },
    {
      msg_id: 'msg_br_3',
      session_id: 'ses_blackred',
      role: 'user',
      msg_type: 'text',
      content: '那删除的时候呢？',
      agent_id: null,
      created_at: atHourToday(10, 23),
    },
    {
      msg_id: 'msg_br_4',
      session_id: 'ses_blackred',
      role: 'assistant',
      msg_type: 'text',
      content: '删除更复杂：先按二叉搜索树删除，再用旋转修复双黑节点。',
      agent_id: 'agt_patient',
      created_at: atHourToday(10, 24),
      citations: [
        {
          ref_no: 1,
          doc_id: 'doc_algo',
          doc_name: '算法导论.pdf',
          hit_chunk: '删除节点后若黑高改变，需要通过一系列旋转与重新着色恢复平衡……',
          score: 0.78,
          page_no: 188,
        },
      ],
    },
  ]

  const extra = (sessionId: string, question: string, answer: string, daysAgo: number) => {
    const base = isoAt(daysAgo, 19, 45)
    const next = isoAt(daysAgo, 19, 52)
    messages.push(
      {
        msg_id: uid('msg'),
        session_id: sessionId,
        role: 'user',
        msg_type: 'text',
        content: question,
        agent_id: null,
        created_at: base,
      },
      {
        msg_id: uid('msg'),
        session_id: sessionId,
        role: 'assistant',
        msg_type: 'text',
        content: answer,
        agent_id: 'agt_patient',
        created_at: next,
      },
    )
  }

  extra('ses_limit', '函数极限的等价无穷小怎么记？', '常用等价无穷小可以按“乘除可换、加减慎换”来记：x→0 时 sin x ~ x，tan x ~ x，1-cos x ~ x²/2，ln(1+x) ~ x。', 1)
  extra('ses_prob', '条件概率和全概率公式怎么区分？', '条件概率是在已知事件发生的条件下求概率；全概率公式是按完备事件组把复杂事件拆分后加权求和。', 3)

  // 识图会话：用户上传题目图片（演示数据没有真实图片文件，界面显示“图片消息”占位），助手给出讲解
  messages.push(
    {
      msg_id: 'msg_la_1',
      session_id: 'ses_linear',
      role: 'user',
      msg_type: 'image',
      content: '求矩阵 A=[[2,1],[1,2]] 的特征值。',
      image_file: 'file_seed_linear',
      agent_id: null,
      created_at: isoAt(5, 15, 30),
    },
    {
      msg_id: 'msg_la_2',
      session_id: 'ses_linear',
      role: 'assistant',
      msg_type: 'text',
      content: '由特征方程 |A-λE|=0 得 (2-λ)²-1=0，解得 λ₁=1，λ₂=3。',
      agent_id: 'agt_patient',
      created_at: isoAt(5, 15, 42),
    },
  )

  // 会话的消息数与起止时间以实际消息为准，避免列表显示的条数与打开后看到的不一致
  for (const session of sessions) {
    const own = messages
      .filter((message) => message.session_id === session.session_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    session.message_count = own.length
    if (own.length) {
      session.start_time = own[0].created_at
      session.last_message_at = own[own.length - 1].created_at
    }
  }

  return { sessions, messages }
}

export function createSeedState(): MockState {
  const { sessions, messages } = seedSessions()
  const { goals, plans } = seedPlans()
  return {
    sessions,
    messages,
    documents: seedDocuments(),
    agents: seedAgents(),
    templates: seedTemplates(),
    currentAgentId: 'agt_patient',
    profile: {
      enabled: true,
      switch_time: isoAt(6, 9, 0),
      summary: '已记录提问、作答与文档访问三类行为。',
      adaptation: {
        enabled: true,
        explanation_depth: '详细',
        recommended_difficulty: 2,
        plan_load_minutes: 60,
      },
    },
    report: {
      overall_mastery: 0.68,
      strong_subject: '数学',
      weak_subject: '数学',
      study_time: 750,
      accuracy: 0.74,
      weak_points: [
        { kp_id: 1, kp_name: '函数极限', mastery: 0.32 },
        { kp_id: 2, kp_name: '级数收敛', mastery: 0.41 },
        { kp_id: 3, kp_name: '概率分布', mastery: 0.48 },
      ],
      suggestion:
        '先补函数极限的定义与常见等价无穷小，再做 10 道综合题。\n级数部分建议结合错题本中的 6 道错题复习。',
      generated_at: localDateTime(),
    },
    mastery: seedMastery(),
    mistakes: seedMistakes(),
    goals,
    plans,
    files: {},
    retrievalBySession: { ses_blackred: true },
  }
}

let state: MockState | null = null

function load(): MockState {
  if (state) return state
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      state = JSON.parse(raw) as MockState
      return state
    }
  } catch {
    /* 忽略损坏的本地数据，退回种子数据 */
  }
  state = createSeedState()
  save()
  return state
}

export function db(): MockState {
  return load()
}

export function save(): void {
  if (!state) return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* 本地存储满时不影响当前会话 */
  }
}

export function resetMock(): void {
  state = createSeedState()
  save()
}

export function generateChunks(doc: DocumentItem): DocChunk[] {
  const chunks: DocChunk[] = []
  const total = doc.chunk_count || 0
  const subjects: Record<string, string> = {
    数据结构讲义: '树是一种非线性结构，红黑树通过颜色约束与旋转维持近似平衡。',
    线性代数笔记: '矩阵的初等变换不改变矩阵的秩，可用于求解线性方程组。',
    离散数学: '命题逻辑中的蕴含式在前件为假时恒为真，这是推理规则的基矗',
    算法导论: '分治算法把问题分解为规模更小的子问题，再合并子问题的解。',
  }
  const stem =
    Object.entries(subjects).find(([key]) => doc.doc_name.includes(key))?.[1] ??
    '文档内容按标题路径与句子边界切分，每块保留来源页码。'
  for (let index = 1; index <= total; index += 1) {
    const page = doc.file_type === 'pdf' ? 40 + index : null
    const text = `${stem}（第 ${index} 块）本块用于演示文本块预览与全文展开，实际内容由后端解析生成。`
    chunks.push({
      chunk_id: `chk_${doc.doc_id}_${index}`,
      chunk_no: index,
      page_no: page,
      char_count: 600 + (index % 40),
      preview: text.slice(0, 80),
      chunk_text: text,
    })
  }
  return chunks
}

export function resetDateDependentState(): void {
  // 种子数据按“今天”生成；跨天后由使用者在设置中重置，故此处只暴露重置入口。
  void dateOnly
}
