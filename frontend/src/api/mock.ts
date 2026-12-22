import { ApiError } from './errors'
import { db, generateChunks, save } from './mockDb'
import type {
  Agent,
  AgentList,
  ChunkPage,
  Citation,
  DocPage,
  DocumentItem,
  Explanation,
  Goal,
  GradingResult,
  MasteryPage,
  Message,
  MessagePage,
  KnowledgePoint,
  KnowledgePointPage,
  Mistake,
  MistakeInput,
  MistakePage,
  MistakeStats,
  PlanDetail,
  PlanPage,
  ProfileOverview,
  ProfileReport,
  Recognition,
  Session,
  SessionPage,
  StreamEvent,
  Task,
  VisionUpload,
} from './types'
import { addDays, localDateTime, todayStr, uid } from '../utils/format'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function nowIso(): string {
  return localDateTime()
}

function findSession(id: string): Session {
  const session = db().sessions.find((item) => item.session_id === id)
  if (!session) throw new ApiError('E_NOT_FOUND', '会话不存在或已被删除', 404)
  return session
}

/* ---------------- 会话 ---------------- */
export async function listSessions(params: {
  page?: number
  page_size?: number
  type?: string
  keyword?: string
}): Promise<SessionPage> {
  await wait(120)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 50
  let items = [...db().sessions].sort((a, b) => b.last_message_at.localeCompare(a.last_message_at))
  if (params.type) items = items.filter((item) => item.session_type === params.type)
  if (params.keyword?.trim()) {
    const keyword = params.keyword.trim().toLowerCase()
    items = items.filter((item) => item.title.toLowerCase().includes(keyword))
  }
  const total = items.length
  items = items.slice((page - 1) * pageSize, page * pageSize)
  return { items, total, page, page_size: pageSize }
}

export async function createSession(title?: string): Promise<Session> {
  await wait(100)
  const timestamp = nowIso()
  const session: Session = {
    session_id: uid('ses'),
    session_type: 'text',
    title: title?.trim() || '新会话',
    message_count: 0,
    start_time: timestamp,
    last_message_at: timestamp,
  }
  db().sessions.unshift(session)
  save()
  return session
}

export async function renameSession(sessionId: string, title: string): Promise<Session> {
  await wait(100)
  const session = findSession(sessionId)
  const trimmed = title.trim()
  if (!trimmed) throw new ApiError('E_VALIDATION', '会话标题不能为空', 422)
  if (trimmed.length > 60) throw new ApiError('E_VALIDATION', '会话标题不能超过 60 字', 422)
  session.title = trimmed
  save()
  return session
}

export async function deleteSession(sessionId: string): Promise<void> {
  await wait(140)
  const state = db()
  const index = state.sessions.findIndex((item) => item.session_id === sessionId)
  if (index < 0) throw new ApiError('E_NOT_FOUND', '会话不存在或已被删除', 404)
  state.sessions.splice(index, 1)
  state.messages = state.messages.filter((item) => item.session_id !== sessionId)
  save()
}

export async function listMessages(
  sessionId: string,
  params: { before?: string | null; limit?: number } = {},
): Promise<MessagePage> {
  await wait(120)
  findSession(sessionId)
  const limit = params.limit ?? 50
  const all = db()
    .messages.filter((item) => item.session_id === sessionId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  let end = all.length
  if (params.before) {
    const index = all.findIndex((item) => item.msg_id === params.before)
    if (index >= 0) end = index
  }
  const start = Math.max(0, end - limit)
  const items = all.slice(start, end)
  return {
    items,
    has_more: start > 0,
    next_before: start > 0 && items.length ? items[0].msg_id : null,
  }
}

function buildAnswer(question: string): string {
  if (/红黑树/.test(question) && /删除/.test(question)) {
    return [
      '删除比插入更复杂：先按二叉搜索树删除，再修复被破坏的红黑性质。',
      '',
      '1. **删除节点有两个孩子**：用后继节点替换，转化为删除后继；',
      '2. **删除的是红节点**：红黑性质不受影响，直接结束；',
      '3. **删除的是黑节点**：产生“双黑”，需要看兄弟节点的颜色与孩子颜色；',
      '4. **兄弟为红**：先旋转转换为兄弟为黑的情形；',
      '5. **兄弟为黑**：按兄弟孩子颜色分别做变色、单旋或双旋，最多向根上移。',
      '',
      '因此删除最多 O(log n) 次旋转，关键是把双黑节点不断向上转移。',
    ].join('\n')
  }
  if (/红黑树/.test(question)) {
    return [
      '旋转的目的是在插入或删除后恢复红黑性质：根为黑、红节点不相邻、黑高一致。',
      '',
      '插入时先把新节点染红，此时只有“红节点不能相邻”可能被破坏。若父节点也是红，就要看叔叔节点的颜色：',
      '',
      '1. 叔叔为红：父与叔变黑，祖父变红，把冲突向上转移；',
      '2. 叔叔为黑且当前节点在内侧：先对父节点旋转，转为外侧情形；',
      '3. 叔叔为黑且当前节点在外侧：祖父与父换色，再对祖父旋转。',
      '',
      '整个过程最多两次旋转，因此插入仍是 O(log n)。',
    ].join('\n')
  }
  if (/极限|无穷小/.test(question)) {
    return [
      '求极限时先判断类型，再选方法：',
      '',
      '1. **直接代入**：函数连续时，极限等于函数值；',
      '2. **等价无穷小**：乘除可换，加减要谨慎；',
      '3. **洛必达**：只适用于 0/0 或 ∞/∞，且求导后极限存在。',
      '',
      '以本题为例，先确认在趋近点附近函数有定义，再代入或化简。若出现 0/0，优先考虑因式分解或等价无穷小。',
    ].join('\n')
  }
  if (/概率|条件概率/.test(question)) {
    return [
      '条件概率描述的是“在已知 B 发生的条件下 A 发生的概率”：',
      '',
      '$$P(A|B)=\\frac{P(A\\cap B)}{P(B)},\\quad P(B)>0$$',
      '',
      '解题时先明确样本空间与条件事件，再区分条件概率、乘法公式和全概率公式的适用场景。',
    ].join('\n')
  }
  return [
    `关于“${question}”，可以分三步理解：`,
    '',
    '1. 先确认题目给出的条件与要求解的对象；',
    '2. 找到与之对应的定义、公式或定理；',
    '3. 按步骤代入并检查边界情况。',
    '',
    '如果你能补充具体的题目条件，我可以给出更精确的推导。',
  ].join('\n')
}

function pickCitations(input: { retrieval_enabled: boolean; document_ids?: string[] }): Citation[] {
  if (!input.retrieval_enabled) return []
  const docs = db().documents.filter(
    (doc) =>
      doc.doc_state === 'indexed' &&
      (!input.document_ids?.length || input.document_ids.includes(doc.doc_id)),
  )
  return docs.slice(0, 3).map((doc, index) => ({
    ref_no: index + 1,
    doc_id: doc.doc_id,
    doc_name: doc.doc_name,
    hit_chunk: `${doc.doc_name} 中与问题相关的段落：旋转与平衡的维护需要结合具体条件分析……`,
    score: Number((0.87 - index * 0.04).toFixed(2)),
    page_no: doc.file_type === 'pdf' ? 42 + index * 12 : null,
  }))
}

export async function* sendMessageStream(
  sessionId: string,
  input: {
    content: string
    msg_type: 'text' | 'voice' | 'image'
    voice_file?: string | null
    image_file?: string | null
    retrieval_enabled: boolean
    document_ids?: string[]
    agent_id?: string | null
  },
  signal?: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const session = findSession(sessionId)
  if (input.content.length > 4000) {
    throw new ApiError('E_VALIDATION', '提问超过 4000 字', 422)
  }
  if (input.msg_type === 'text' && !input.content.trim()) {
    throw new ApiError('E_VALIDATION', '提问内容不能为空', 422)
  }
  if (input.msg_type === 'voice' && !input.voice_file) {
    throw new ApiError('E_VALIDATION', '语音消息缺少录音文件', 422)
  }
  if (input.msg_type === 'image' && !input.image_file) {
    throw new ApiError('E_VALIDATION', '图片消息缺少图片文件', 422)
  }

  await wait(180)
  if (signal?.aborted) return

  const meta = {
    session_id: sessionId,
    user_msg_id: uid('msg'),
    assistant_msg_id: uid('msg'),
    agent_id: input.agent_id || db().currentAgentId,
  }
  yield { event: 'meta', data: meta }

  const answer = buildAnswer(input.content || '这道题')
  const citations = pickCitations(input)
  const chunks = answer.match(/[\s\S]{1,18}/g) ?? [answer]
  const started = Date.now()
  for (const chunk of chunks) {
    await wait(28)
    if (signal?.aborted) return
    yield { event: 'delta', data: { text: chunk } }
  }
  if (signal?.aborted) return

  yield { event: 'citations', data: { citations } }

  const timestamp = nowIso()
  const state = db()
  const userMessage: Message = {
    msg_id: meta.user_msg_id,
    session_id: sessionId,
    role: 'user',
    msg_type: input.msg_type,
    content: input.content,
    image_file: input.image_file ?? null,
    voice_file: input.voice_file ?? null,
    agent_id: null,
    created_at: timestamp,
  }
  const assistantMessage: Message = {
    msg_id: meta.assistant_msg_id,
    session_id: sessionId,
    role: 'assistant',
    msg_type: 'text',
    content: answer,
    agent_id: meta.agent_id,
    created_at: timestamp,
    citations,
  }
  state.messages.push(userMessage, assistantMessage)
  session.message_count = state.messages.filter((item) => item.session_id === sessionId).length
  session.last_message_at = timestamp
  if (session.title === '新会话' && input.content.trim()) {
    session.title = Array.from(input.content.trim()).slice(0, 20).join('')
  }
  state.retrievalBySession[sessionId] = input.retrieval_enabled
  save()

  yield {
    event: 'done',
    data: {
      assistant_msg_id: meta.assistant_msg_id,
      finish_reason: 'stop',
      model: 'mock-deepseek',
      mode: citations.length ? 'kb' : 'general',
      elapsed_ms: Date.now() - started,
    },
  }
}

/* ---------------- 语音 ---------------- */
export async function transcribeAudio(_file: Blob, durationMs: number) {
  await wait(900)
  const text = '请讲解这道题的解题思路。'
  const voiceFile = uid('file')
  return {
    text,
    confidence: 0.92,
    duration_ms: durationMs,
    voice_file: voiceFile,
  }
}

/* ---------------- 识图 ---------------- */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

export async function uploadVisionImage(file: File): Promise<VisionUpload> {
  if (!/^image\/(png|jpe?g)$/.test(file.type)) {
    throw new ApiError('E_FILE_TYPE', '仅支持 JPG、PNG 图片', 400)
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new ApiError('E_FILE_SIZE', '图片超过 10MB', 400)
  }
  const url = await readAsDataUrl(file)
  await wait(500)
  const imageFile = uid('file')
  db().files[imageFile] = url
  save()
  return { image_file: imageFile, width: 1024, height: 768, url }
}

export async function recognizeVision(_imageFile: string): Promise<Recognition> {
  await wait(1100)
  return {
    text: '求方程 x^2+2x+1=0 的根，并说明判别式的含义。',
    formulas: [
      { latex: 'x^2+2x+1=0', confidence: 0.93 },
      { latex: '\\frac{1}{2}', confidence: 0.88 },
      { latex: '\\sqrt{3}', confidence: 0.86 },
    ],
    confidence: 0.91,
  }
}

export async function explainVision(input: {
  image_file: string
  recognized_text: string
  formulas: Array<{ latex: string; confidence: number }>
  question?: string
  agent_id?: string
}): Promise<Explanation> {
  await wait(1400)
  const citations = pickCitations({ retrieval_enabled: true })
  const explanation = [
    '**题意**：解一元二次方程，并解释判别式的作用。',
    '**思路**：先计算判别式 Δ=b²-4ac，再由 Δ 的符号判断根的个数；本题可配方为 (x+1)²=0。',
    '**步骤**：判别式 Δ=4-4=0 → 方程有两个相等实根 → x₁=x₂=-1 → 代回验算。',
    '**易错点**：判别式的符号决定根的个数，Δ=0 时不要写成“无解”。',
  ].join('\n')
  return { explanation, citations }
}

export async function saveVisionSession(input: {
  image_file: string
  recognized_text: string
  explanation: string
  citations: Citation[]
}): Promise<{ session_id: string; msg_id: string }> {
  await wait(500)
  const timestamp = nowIso()
  const session: Session = {
    session_id: uid('ses'),
    session_type: 'image',
    title: Array.from(input.recognized_text || '识图会话').slice(0, 20).join(''),
    message_count: 2,
    start_time: timestamp,
    last_message_at: timestamp,
  }
  const msgId = uid('msg')
  db().sessions.unshift(session)
  db().messages.push(
    {
      msg_id: uid('msg'),
      session_id: session.session_id,
      role: 'user',
      msg_type: 'image',
      content: input.recognized_text,
      image_file: input.image_file,
      agent_id: null,
      created_at: timestamp,
    },
    {
      msg_id: msgId,
      session_id: session.session_id,
      role: 'assistant',
      msg_type: 'text',
      content: input.explanation,
      agent_id: db().currentAgentId,
      citations: input.citations,
      created_at: timestamp,
    },
  )
  save()
  return { session_id: session.session_id, msg_id: msgId }
}

/* ---------------- 文档 ---------------- */
export async function listDocuments(params: {
  state?: string
  keyword?: string
  page?: number
  page_size?: number
}): Promise<DocPage> {
  await wait(140)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 10
  let items = [...db().documents].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))
  if (params.state) items = items.filter((doc) => doc.doc_state === params.state)
  if (params.keyword?.trim()) {
    const keyword = params.keyword.trim().toLowerCase()
    items = items.filter((doc) => doc.doc_name.toLowerCase().includes(keyword))
  }
  const total = items.length
  items = items.slice((page - 1) * pageSize, page * pageSize)
  return { items, total, page, page_size: pageSize }
}

const SUPPORTED_TYPES = ['pdf', 'docx', 'pptx', 'txt', 'md']

export async function uploadDocument(
  file: File,
  onDuplicate: 'reject' | 'keep' | 'overwrite' = 'reject',
): Promise<DocumentItem> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!SUPPORTED_TYPES.includes(extension)) {
    throw new ApiError('E_FILE_TYPE', '仅支持 PDF、DOCX、PPTX、TXT、MD 文件', 400)
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new ApiError('E_FILE_SIZE', '文件超过 30MB', 400)
  }
  const state = db()
  const duplicate = state.documents.find((doc) => doc.doc_name === file.name)
  if (duplicate && onDuplicate === 'reject') {
    throw new ApiError('E_CONFLICT', `已存在同名文档“${file.name}”`, 400)
  }

  await wait(1100)

  if (duplicate && onDuplicate === 'overwrite') {
    duplicate.file_size = file.size
    duplicate.doc_state = 'indexed'
    duplicate.chunk_count = Math.max(8, Math.round(file.size / 60000))
    duplicate.fail_reason = null
    duplicate.uploaded_at = nowIso()
    save()
    return duplicate
  }

  let docName = file.name
  if (duplicate && onDuplicate === 'keep') {
    const base = file.name.replace(/\.[^.]+$/, '')
    let index = 2
    while (state.documents.some((doc) => doc.doc_name === `${base} (${index}).${extension}`)) {
      index += 1
    }
    docName = `${base} (${index}).${extension}`
  }

  const doc: DocumentItem = {
    doc_id: uid('doc'),
    doc_name: docName,
    file_type: extension as DocumentItem['file_type'],
    file_size: file.size,
    doc_state: 'indexed',
    chunk_count: Math.max(6, Math.round(file.size / 60000)),
    fail_reason: null,
    uploaded_at: nowIso(),
  }
  state.documents.unshift(doc)
  save()
  return doc
}

export async function getDocument(docId: string): Promise<DocumentItem> {
  await wait(90)
  const doc = db().documents.find((item) => item.doc_id === docId)
  if (!doc) throw new ApiError('E_NOT_FOUND', '文档不存在或已被删除', 404)
  return doc
}

export async function listChunks(
  docId: string,
  params: { page?: number; page_size?: number } = {},
): Promise<ChunkPage> {
  await wait(160)
  const doc = db().documents.find((item) => item.doc_id === docId)
  if (!doc) throw new ApiError('E_NOT_FOUND', '文档不存在或已被删除', 404)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const chunks = generateChunks(doc)
  return {
    items: chunks.slice((page - 1) * pageSize, page * pageSize),
    total: chunks.length,
    page,
    page_size: pageSize,
  }
}

export async function reindexDocument(docId: string): Promise<DocumentItem> {
  const doc = db().documents.find((item) => item.doc_id === docId)
  if (!doc) throw new ApiError('E_NOT_FOUND', '文档不存在或已被删除', 404)
  await wait(1500)
  doc.doc_state = 'indexed'
  doc.chunk_count = Math.max(6, Math.round(doc.file_size / 60000))
  doc.fail_reason = null
  save()
  return doc
}

export async function deleteDocument(docId: string): Promise<void> {
  await wait(300)
  const state = db()
  const index = state.documents.findIndex((item) => item.doc_id === docId)
  if (index < 0) throw new ApiError('E_NOT_FOUND', '文档不存在或已被删除', 404)
  state.documents.splice(index, 1)
  state.messages = state.messages.map((message) => ({
    ...message,
    citations: message.citations?.map((citation) =>
      citation.doc_id === docId ? { ...citation, doc_id: null } : citation,
    ),
  }))
  save()
}

/* ---------------- 智能体 ---------------- */
export async function listPersonas() {
  await wait(90)
  return [...db().templates]
}

export async function listAgents(): Promise<AgentList> {
  await wait(120)
  const state = db()
  return {
    items: state.agents.map((agent) => ({
      ...agent,
      is_current: agent.agent_id === state.currentAgentId,
    })),
    current_agent_id: state.currentAgentId,
  }
}

function validateAgent(input: {
  agent_name?: string
  prompt?: string
  model_params?: { temperature: number; max_tokens: number }
  excludeId?: string
}) {
  const state = db()
  if (input.agent_name !== undefined) {
    const name = input.agent_name.trim()
    if (!name) throw new ApiError('E_VALIDATION', '名称不能为空', 422)
    if (Array.from(name).length > 30) throw new ApiError('E_VALIDATION', '名称不能超过 30 字', 422)
    if (state.agents.some((agent) => agent.agent_name === name && agent.agent_id !== input.excludeId)) {
      throw new ApiError('E_CONFLICT', '已存在同名智能体', 400)
    }
  }
  if (input.prompt !== undefined && Array.from(input.prompt).length > 2000) {
    throw new ApiError('E_VALIDATION', '提示词不能超过 2000 字', 422)
  }
  if (input.model_params) {
    const { temperature, max_tokens } = input.model_params
    if (temperature < 0 || temperature > 1.5) {
      throw new ApiError('E_VALIDATION', '温度需在 0 至 1.5 之间', 422)
    }
    if (max_tokens < 256 || max_tokens > 4096) {
      throw new ApiError('E_VALIDATION', '最大输出需在 256 至 4096 之间', 422)
    }
  }
}

export async function createAgent(input: {
  agent_name: string
  tpl_id: string
  prompt?: string
  model_params?: { temperature: number; max_tokens: number }
}): Promise<Agent> {
  validateAgent({ agent_name: input.agent_name, prompt: input.prompt, model_params: input.model_params })
  await wait(300)
  const state = db()
  const template = state.templates.find((item) => item.tpl_id === input.tpl_id)
  const timestamp = nowIso()
  const agent: Agent = {
    agent_id: uid('agt'),
    agent_name: input.agent_name.trim(),
    tpl_id: input.tpl_id,
    prompt: input.prompt ?? template?.prompt ?? '',
    model_params: input.model_params ?? template?.model_params ?? { temperature: 0.7, max_tokens: 2048 },
    enabled: true,
    built_in: false,
    created_at: timestamp,
    updated_at: timestamp,
  }
  state.agents.push(agent)
  save()
  return agent
}

export async function updateAgent(
  agentId: string,
  patch: Partial<Pick<Agent, 'agent_name' | 'tpl_id' | 'prompt' | 'model_params' | 'enabled'>>,
): Promise<Agent> {
  validateAgent({
    agent_name: patch.agent_name,
    prompt: patch.prompt,
    model_params: patch.model_params,
    excludeId: agentId,
  })
  await wait(300)
  const state = db()
  const agent = state.agents.find((item) => item.agent_id === agentId)
  if (!agent) throw new ApiError('E_NOT_FOUND', '智能体不存在', 404)
  // 停用当前智能体时需要先找到可切换的对象，找不到则拒绝停用，避免“当前智能体已停用”
  const disablingCurrent = patch.enabled === false && state.currentAgentId === agentId
  const fallback = disablingCurrent ? pickFallbackAgent(agentId) : undefined
  if (disablingCurrent && !fallback) {
    throw new ApiError('E_CONFLICT', '至少需要保留一个启用的智能体', 400)
  }
  Object.assign(agent, patch, { updated_at: nowIso() })
  if (fallback) state.currentAgentId = fallback.agent_id
  save()
  return agent
}

/** 当前智能体被停用或删除时的回退对象：优先启用中的内置智能体，其次任意启用中的智能体。 */
function pickFallbackAgent(excludeId: string): Agent | undefined {
  const candidates = db().agents.filter((item) => item.agent_id !== excludeId && item.enabled)
  return candidates.find((item) => item.built_in) ?? candidates[0]
}

export async function deleteAgent(agentId: string): Promise<void> {
  await wait(240)
  const state = db()
  const agent = state.agents.find((item) => item.agent_id === agentId)
  if (!agent) throw new ApiError('E_NOT_FOUND', '智能体不存在', 404)
  if (agent.built_in) throw new ApiError('E_CONFLICT', '内置智能体不可删除', 400)
  if (state.currentAgentId === agentId) {
    const fallback = pickFallbackAgent(agentId)
    if (!fallback) throw new ApiError('E_CONFLICT', '至少需要保留一个启用的智能体', 400)
    state.currentAgentId = fallback.agent_id
  }
  state.agents = state.agents.filter((item) => item.agent_id !== agentId)
  save()
}

export async function setCurrentAgent(agentId: string) {
  await wait(200)
  const state = db()
  const agent = state.agents.find((item) => item.agent_id === agentId)
  if (!agent) throw new ApiError('E_NOT_FOUND', '智能体不存在', 404)
  if (!agent.enabled) throw new ApiError('E_AGENT_DISABLED', '智能体已停用，不能设为当前', 400)
  state.currentAgentId = agentId
  save()
  return { current_agent_id: agentId, config: agent }
}

/* ---------------- 画像 ---------------- */
export async function getProfile(): Promise<ProfileOverview> {
  await wait(120)
  const profile = db().profile
  if (!profile.enabled) return { enabled: false, switch_time: profile.switch_time }
  return { ...profile }
}

export async function setProfileSwitch(enabled: boolean): Promise<ProfileOverview> {
  await wait(260)
  const profile = db().profile
  profile.enabled = enabled
  profile.switch_time = nowIso()
  save()
  return enabled ? { ...profile } : { enabled: false, switch_time: profile.switch_time }
}

export async function clearProfile(): Promise<void> {
  await wait(400)
  const state = db()
  state.profile = { enabled: false, switch_time: null }
  state.mastery = []
  state.report = {
    overall_mastery: 0,
    strong_subject: '',
    weak_subject: '',
    study_time: 0,
    accuracy: 0,
    weak_points: [],
    suggestion: '',
    generated_at: nowIso(),
  }
  save()
}

export async function getProfileReport(range: '7d' | '30d' | 'all'): Promise<ProfileReport> {
  await wait(200)
  if (!db().profile.enabled) throw new ApiError('E_PROFILE_OFF', '画像未开启，请先开启画像采集', 400)
  const report = { ...db().report }
  const factor = range === '7d' ? 0.35 : 1
  report.study_time = Math.round(report.study_time * factor)
  return report
}

export async function listMastery(params: {
  subject?: string
  page?: number
  page_size?: number
}): Promise<MasteryPage> {
  await wait(160)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  let items = [...db().mastery].sort((a, b) => a.mastery - b.mastery)
  if (params.subject) items = items.filter((row) => row.subject === params.subject)
  const total = items.length
  items = items.slice((page - 1) * pageSize, page * pageSize)
  return { items, total, page, page_size: pageSize }
}

export async function patchAdaptation(enabled: boolean) {
  await wait(200)
  const profile = db().profile
  profile.adaptation = {
    ...(profile.adaptation ?? {
      enabled: false,
      explanation_depth: '详细',
      recommended_difficulty: 2,
      plan_load_minutes: 60,
    }),
    enabled,
  }
  save()
  return profile.adaptation
}

/* ---------------- 错题 ---------------- */
export async function listMistakes(params: {
  subject?: string
  kp_id?: number
  difficulty?: number
  master_state?: string
  due?: 'today'
  keyword?: string
  page?: number
  page_size?: number
}): Promise<MistakePage> {
  await wait(150)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  let items = [...db().mistakes].sort((a, b) => b.created_at.localeCompare(a.created_at))
  if (params.difficulty) items = items.filter((item) => item.difficulty === params.difficulty)
  if (params.master_state) items = items.filter((item) => item.master_state === params.master_state)
  if (params.kp_id) items = items.filter((item) => item.kp_ids.includes(params.kp_id as number))
  if (params.subject) items = items.filter((item) => subjectOfMistake(item) === params.subject)
  if (params.due === 'today') {
    const today = todayStr()
    items = items.filter(
      (item) =>
        item.master_state !== 'mastered' && item.next_review !== null && item.next_review <= today,
    )
  }
  if (params.keyword?.trim()) {
    const keyword = params.keyword.trim().toLowerCase()
    items = items.filter((item) => item.question_text.toLowerCase().includes(keyword))
  }
  const total = items.length
  items = items.slice((page - 1) * pageSize, page * pageSize)
  return { items, total, page, page_size: pageSize }
}

function knowledgePoints(): KnowledgePoint[] {
  const state = db()
  if (!state.knowledgePoints) {
    const points = new Map<number, KnowledgePoint>()
    for (const row of state.mastery) {
      points.set(row.kp_id, { kp_id: row.kp_id, kp_name: row.kp_name, subject: row.subject })
    }
    for (const item of state.mistakes) {
      item.kp_ids.forEach((kpId, index) => {
        if (!points.has(kpId)) {
          points.set(kpId, {
            kp_id: kpId,
            kp_name: item.kp_names?.[index] ?? `知识点 ${kpId}`,
            subject: '数学',
          })
        }
      })
    }
    state.knowledgePoints = [...points.values()]
    save()
  }
  return state.knowledgePoints
}

export async function listKnowledgePoints(
  params: { subject?: string; page?: number; page_size?: number } = {},
): Promise<KnowledgePointPage> {
  await wait(80)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const items = knowledgePoints()
    .filter((point) => !params.subject || point.subject === params.subject)
    .sort((a, b) => a.subject.localeCompare(b.subject) || a.kp_name.localeCompare(b.kp_name))
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    page_size: pageSize,
  }
}

export async function createKnowledgePoint(input: {
  subject: string
  kp_name: string
}): Promise<KnowledgePoint> {
  await wait(120)
  const subject = input.subject.trim()
  const name = input.kp_name.trim()
  if (!subject || !name || subject.length > 10 || name.length > 60) {
    throw new ApiError('E_VALIDATION', '请填写学科（≤10 字）与知识点名称（≤60 字）', 422)
  }
  const points = knowledgePoints()
  if (points.some((point) => point.subject === subject && point.kp_name === name)) {
    throw new ApiError('E_CONFLICT', '数据重复或不符合约束', 400)
  }
  const point = {
    kp_id: points.reduce((max, item) => Math.max(max, item.kp_id), 0) + 1,
    kp_name: name,
    subject,
  }
  points.push(point)
  save()
  return point
}

function subjectOfMistake(item: Mistake): string | undefined {
  const first = item.kp_ids[0]
  return knowledgePoints().find((point) => point.kp_id === first)?.subject
}

export async function getMistake(wrongId: string): Promise<Mistake> {
  await wait(100)
  const item = db().mistakes.find((mistake) => mistake.wrong_id === wrongId)
  if (!item) throw new ApiError('E_NOT_FOUND', '错题不存在或已被移除', 404)
  return item
}

function normalizedQuestion(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s。，、！？；：,!?;]/g, '')
}

function checkMistakeFields(input: Partial<MistakeInput>) {
  if (input.question_text !== undefined && !input.question_text?.trim()) {
    throw new ApiError('E_VALIDATION', '题干不能为空', 422)
  }
  if ((input.question_text?.length ?? 0) > 2000) {
    throw new ApiError('E_VALIDATION', '题干不能超过 2000 字', 422)
  }
  if ((input.kp_ids?.length ?? 0) > 5) {
    throw new ApiError('E_VALIDATION', '知识点最多选择5个', 422)
  }
  const points = knowledgePoints()
  for (const kpId of input.kp_ids ?? []) {
    if (!points.some((point) => point.kp_id === kpId)) {
      throw new ApiError('E_NOT_FOUND', '知识点不存在', 404)
    }
  }
}

function pointNames(kpIds: number[]): string[] {
  const points = knowledgePoints()
  return kpIds.map((id) => points.find((point) => point.kp_id === id)?.kp_name ?? `知识点 ${id}`)
}

export async function createMistake(
  input: MistakeInput & { on_duplicate?: 'reject' | 'merge' | 'create' },
): Promise<Mistake> {
  await wait(300)
  checkMistakeFields(input)
  const state = db()
  const kpIds = Array.from(new Set(input.kp_ids ?? []))
  const key = normalizedQuestion(input.question_text)
  const duplicate = state.mistakes.find(
    (item) =>
      normalizedQuestion(item.question_text) === key &&
      item.kp_ids.some((id) => kpIds.includes(id)),
  )
  const mode = input.on_duplicate ?? 'reject'
  if (duplicate && mode === 'reject') throw new ApiError('E_CONFLICT', '相同题目已收录', 400)
  if (duplicate && mode === 'merge') {
    const merged = Array.from(new Set([...duplicate.kp_ids, ...kpIds]))
    if (merged.length > 5) throw new ApiError('E_VALIDATION', '知识点最多选择5个', 422)
    duplicate.kp_ids = merged
    duplicate.kp_names = pointNames(merged)
    duplicate.stu_answer = duplicate.stu_answer ?? input.stu_answer ?? null
    duplicate.right_answer = duplicate.right_answer ?? input.right_answer ?? null
    duplicate.err_reason = duplicate.err_reason ?? input.err_reason ?? null
    save()
    return duplicate
  }
  const mistake: Mistake = {
    wrong_id: uid('wrg'),
    question_text: input.question_text,
    question_image: input.question_image ?? null,
    stu_answer: input.stu_answer ?? null,
    right_answer: input.right_answer ?? null,
    kp_ids: kpIds,
    kp_names: pointNames(kpIds),
    err_reason: input.err_reason ?? null,
    difficulty: input.difficulty ?? 2,
    master_state: 'unmastered',
    review_count: 0,
    next_review: addDays(todayStr(), 1),
    source_msg_id: input.source_msg_id ?? null,
    created_at: localDateTime(),
    attempts: [],
  }
  state.mistakes.unshift(mistake)
  save()
  return mistake
}

export async function updateMistake(
  wrongId: string,
  patch: Partial<Omit<MistakeInput, 'source_msg_id'>>,
): Promise<Mistake> {
  await wait(250)
  const mistake = db().mistakes.find((item) => item.wrong_id === wrongId)
  if (!mistake) throw new ApiError('E_NOT_FOUND', '错题不存在或已被移除', 404)
  checkMistakeFields(patch)
  const { kp_ids: kpIds, ...rest } = patch
  Object.assign(mistake, rest)
  if (kpIds) {
    mistake.kp_ids = Array.from(new Set(kpIds))
    mistake.kp_names = pointNames(mistake.kp_ids)
  }
  save()
  return mistake
}

export async function deleteMistake(wrongId: string): Promise<void> {
  await wait(200)
  const state = db()
  const index = state.mistakes.findIndex((item) => item.wrong_id === wrongId)
  if (index < 0) throw new ApiError('E_NOT_FOUND', '错题不存在或已被移除', 404)
  state.mistakes.splice(index, 1)
  save()
}

export async function getMistakeStats(): Promise<MistakeStats> {
  await wait(120)
  const mistakes = db().mistakes
  const today = todayStr()
  const attempts = mistakes.flatMap((item) => item.attempts ?? [])
  const correct = attempts.filter((attempt) => attempt.is_correct).length
  const pointCount = new Map<number, { kp_id: number; kp_name: string; wrong_count: number }>()
  for (const item of mistakes) {
    item.kp_ids.forEach((kpId, index) => {
      const current = pointCount.get(kpId) ?? {
        kp_id: kpId,
        kp_name: item.kp_names?.[index] ?? `知识点 ${kpId}`,
        wrong_count: 0,
      }
      current.wrong_count += 1
      pointCount.set(kpId, current)
    })
  }
  return {
    total: mistakes.length,
    due_today: mistakes.filter(
      (item) =>
        item.master_state !== 'mastered' && item.next_review !== null && item.next_review <= today,
    ).length,
    mastered: mistakes.filter((item) => item.master_state === 'mastered').length,
    accuracy: attempts.length ? correct / attempts.length : 0,
    top_points: [...pointCount.values()]
      .sort((a, b) => b.wrong_count - a.wrong_count)
      .slice(0, 5),
  }
}

function grade(
  mistake: Mistake,
  stuAnswer: string,
  duration: number,
): GradingResult {
  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, '').replace(/[。；;，,]/g, '')
  const expected = normalize(mistake.right_answer ?? '')
  const actual = normalize(stuAnswer)
  // 判对条件：与标准答案一致，或作答中完整包含标准答案（如“这个级数发散”）。
  // 不能反过来用“标准答案包含作答”判对，否则只写出答案的一部分（如“发”）也会被判为正确。
  const isCorrect =
    actual.length > 0 &&
    (actual === expected || (expected.length > 1 && actual.includes(expected)))
  const interval = [1, 2, 4, 7, 15, 30]
  if (isCorrect) {
    mistake.review_count += 1
    mistake.master_state = mistake.review_count >= 3 ? 'mastered' : 'vague'
    mistake.next_review =
      mistake.master_state === 'mastered'
        ? addDays(todayStr(), 30)
        : addDays(todayStr(), interval[Math.min(mistake.review_count, interval.length - 1)])
  } else {
    mistake.review_count = 0
    mistake.master_state = 'unmastered'
    mistake.next_review = addDays(todayStr(), 1)
  }
  mistake.attempts = [
    ...(mistake.attempts ?? []),
    {
      stu_answer: stuAnswer,
      is_correct: isCorrect,
      duration,
      answered_at: nowIso(),
    },
  ]
  return {
    is_correct: isCorrect,
    right_answer: mistake.right_answer ?? '暂无标准答案',
    explanation: isCorrect
      ? `作答正确。${explanationFor(mistake.question_text)}`
      : `本题的标准答案是“${mistake.right_answer ?? '暂无'}”。建议回到定义与关键步骤，逐项核对条件。`,
    master_state: mistake.master_state,
    next_review: mistake.next_review,
  }
}

function explanationFor(question: string): string {
  if (question.includes('极限')) return '直接代入 x=1，得 1；函数在该点连续。'
  if (question.includes('级数')) return '调和级数 p=1，属于发散级数。'
  return '关键步骤完整，继续保持。'
}

export async function submitAttempt(
  wrongId: string,
  stuAnswer: string,
  duration: number,
): Promise<GradingResult> {
  await wait(700)
  const mistake = db().mistakes.find((item) => item.wrong_id === wrongId)
  if (!mistake) throw new ApiError('E_NOT_FOUND', '错题不存在或已被移除', 404)
  const result = grade(mistake, stuAnswer, duration)
  save()
  return result
}

export async function correctLatestAttempt(
  wrongId: string,
  isCorrect: boolean,
  remark: string,
): Promise<GradingResult> {
  await wait(500)
  remark = remark.trim()
  if (!remark || remark.length > 200) {
    throw new ApiError('E_VALIDATION', '修正说明需为 1 至 200 字', 422)
  }
  const mistake = db().mistakes.find((item) => item.wrong_id === wrongId)
  if (!mistake) throw new ApiError('E_NOT_FOUND', '错题不存在或已被移除', 404)
  const attempts = mistake.attempts ?? []
  const latest = attempts[attempts.length - 1]
  if (latest) {
    latest.is_correct = isCorrect
    latest.remark = remark || null
  }
  if (isCorrect) {
    mistake.master_state = 'vague'
    mistake.next_review = addDays(todayStr(), 4)
  } else {
    mistake.master_state = 'unmastered'
    mistake.next_review = addDays(todayStr(), 1)
  }
  save()
  return {
    is_correct: isCorrect,
    right_answer: mistake.right_answer ?? '暂无标准答案',
    explanation: '已按修正结果更新最近一次作答，并重新计算掌握状态与复习日期。',
    master_state: mistake.master_state,
    next_review: mistake.next_review,
  }
}

/* ---------------- 学习计划 ---------------- */
export async function listGoals(): Promise<Goal[]> {
  await wait(100)
  return [...db().goals].sort((a, b) => a.priority - b.priority)
}

export async function createGoal(input: {
  subject: string
  goal_desc: string
  target_date: string
  priority: 1 | 2 | 3
}): Promise<Goal> {
  if (!input.subject.trim()) throw new ApiError('E_VALIDATION', '学科不能为空', 422)
  if (Array.from(input.goal_desc).length > 200) {
    throw new ApiError('E_VALIDATION', '目标描述不能超过 200 字', 422)
  }
  if (input.target_date < todayStr()) {
    throw new ApiError('E_PLAN_INVALID', '目标日期不能早于今天', 400)
  }
  await wait(300)
  const state = db()
  const goal: Goal = {
    goal_id: Math.max(0, ...state.goals.map((item) => item.goal_id)) + 1,
    ...input,
    goal_desc: input.goal_desc.trim(),
    subject: input.subject.trim(),
  }
  state.goals.push(goal)
  save()
  return goal
}

export async function updateGoal(goalId: number, patch: Partial<Goal>): Promise<Goal> {
  await wait(200)
  const goal = db().goals.find((item) => item.goal_id === goalId)
  if (!goal) throw new ApiError('E_NOT_FOUND', '学习目标不存在', 404)
  Object.assign(goal, patch)
  save()
  return goal
}

export async function listPlans(params: { page?: number; page_size?: number } = {}): Promise<PlanPage> {
  await wait(120)
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const items = db().plans.map((plan) => ({
    plan_id: plan.plan_id,
    plan_name: plan.plan_name,
    subject: plan.subject,
    progress: plan.progress,
    start_date: plan.start_date,
    end_date: plan.end_date,
    create_mode: plan.create_mode,
  }))
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    page_size: pageSize,
  }
}

export async function getPlan(planId: string): Promise<PlanDetail> {
  await wait(150)
  const plan = db().plans.find((item) => item.plan_id === planId)
  if (!plan) throw new ApiError('E_NOT_FOUND', '计划不存在或已被删除', 404)
  return JSON.parse(JSON.stringify(plan)) as PlanDetail
}

function recalculate(plan: PlanDetail): void {
  const tasks = plan.phases.flatMap((phase) => phase.tasks)
  plan.progress = tasks.length
    ? Math.round((tasks.filter((task) => task.task_state === 'done').length / tasks.length) * 100)
    : 0
  plan.today_tasks = tasks.filter((task) => task.due_date === todayStr())
}

export async function generatePlan(input: {
  goal_id: number
  daily_minutes: number
  document_ids?: string[]
}): Promise<PlanDetail> {
  const goal = db().goals.find((item) => item.goal_id === input.goal_id)
  if (!goal) throw new ApiError('E_NOT_FOUND', '请先创建学习目标', 404)
  if (input.daily_minutes < 15 || input.daily_minutes > 240) {
    throw new ApiError('E_PLAN_INVALID', '每日可用时长需在 15 至 240 分钟之间', 400)
  }
  await wait(1800)
  const state = db()
  const totalDays = Math.max(1, Math.round((new Date(goal.target_date).getTime() - Date.now()) / 86400000))
  const phaseNames = totalDays < 3 ? ['冲刺'] : ['基础', '强化', '冲刺']
  const perPhase = Math.max(1, Math.floor(totalDays / phaseNames.length))
  let cursor = 0
  const phases = phaseNames.map((name, index) => {
    const start = addDays(todayStr(), cursor)
    const end = addDays(todayStr(), cursor + perPhase - 1)
    cursor += perPhase
    const taskCount = Math.max(1, Math.round((phaseNames.length - index) * 1.5))
    const tasks: Task[] = Array.from({ length: taskCount }, (_, taskIndex) => ({
      task_id: uid('task'),
      phase_no: index + 1,
      task_text: `${name}阶段 · ${goal.subject || '课程'}任务 ${taskIndex + 1}`,
      due_date: addDays(start, Math.min(taskIndex, perPhase - 1)),
      duration_min: Math.max(15, Math.min(60, Math.round(input.daily_minutes / taskCount))),
      task_state: 'todo',
      finished_at: null,
      checkin: null,
    }))
    return {
      phase_no: index + 1,
      phase_name: name,
      start_date: start,
      end_date: end,
      tasks,
    }
  })
  const plan: PlanDetail = {
    plan_id: uid('plan'),
    goal_id: goal.goal_id,
    plan_name: `${goal.subject || '学习'} · ${phaseNames.length === 3 ? '三阶段' : '冲刺'}计划`,
    subject: goal.subject,
    create_mode: 'ai',
    based_on_documents:
      input.document_ids === undefined
        ? state.documents.some((doc) => doc.doc_state === 'indexed')
        : input.document_ids.length > 0,
    progress: 0,
    start_date: addDays(todayStr(), 0),
    end_date: goal.target_date,
    phases,
    today_tasks: [],
  }
  recalculate(plan)
  state.plans.unshift(plan)
  save()
  return plan
}

export async function createPlan(input: {
  plan_name: string
  subject: string
  start_date: string
  end_date: string
  goal_id?: number
  tasks: Array<{ task_text: string; due_date: string; duration_min: number }>
}): Promise<PlanDetail> {
  const name = input.plan_name.trim()
  if (!name) throw new ApiError('E_VALIDATION', '计划名称不能为空', 422)
  if (Array.from(name).length > 60) throw new ApiError('E_VALIDATION', '计划名称不能超过 60 字', 422)
  if (input.start_date > input.end_date) {
    throw new ApiError('E_PLAN_INVALID', '结束日期不能早于开始日期', 400)
  }
  await wait(600)
  const state = db()
  let goalId = input.goal_id
  if (!goalId) {
    const goal: Goal = {
      goal_id: Math.max(0, ...state.goals.map((item) => item.goal_id)) + 1,
      subject: input.subject || '通用',
      goal_desc: `${name}（手工创建）`,
      target_date: input.end_date,
      priority: 3,
    }
    state.goals.push(goal)
    goalId = goal.goal_id
  }
  const tasks: Task[] = input.tasks.map((task) => ({
    task_id: uid('task'),
    phase_no: 1,
    task_text: task.task_text,
    due_date: task.due_date,
    duration_min: task.duration_min,
    task_state: 'todo',
    finished_at: null,
    checkin: null,
  }))
  const plan: PlanDetail = {
    plan_id: uid('plan'),
    goal_id: goalId,
    plan_name: name,
    subject: input.subject || null,
    create_mode: 'manual',
    based_on_documents: false,
    progress: 0,
    start_date: input.start_date,
    end_date: input.end_date,
    phases: [
      {
        phase_no: 1,
        phase_name: '基础',
        start_date: input.start_date,
        end_date: input.end_date,
        tasks,
      },
    ],
    today_tasks: [],
  }
  recalculate(plan)
  state.plans.unshift(plan)
  save()
  return plan
}

export async function updatePlan(
  planId: string,
  patch: Partial<Pick<PlanDetail, 'plan_name' | 'start_date' | 'end_date'>>,
): Promise<PlanDetail> {
  await wait(240)
  const plan = db().plans.find((item) => item.plan_id === planId)
  if (!plan) throw new ApiError('E_NOT_FOUND', '计划不存在或已被删除', 404)
  Object.assign(plan, patch)
  save()
  return plan
}

export async function deletePlan(planId: string): Promise<void> {
  await wait(300)
  const state = db()
  state.plans = state.plans.filter((item) => item.plan_id !== planId)
  save()
}

export async function addTask(
  planId: string,
  input: { task_text: string; due_date: string; duration_min: number; phase_no?: number },
): Promise<Task> {
  await wait(260)
  const plan = db().plans.find((item) => item.plan_id === planId)
  if (!plan) throw new ApiError('E_NOT_FOUND', '计划不存在或已被删除', 404)
  const phase = plan.phases.find((item) => item.phase_no === (input.phase_no ?? 1)) ?? plan.phases[0]
  const task: Task = {
    task_id: uid('task'),
    phase_no: phase.phase_no,
    task_text: input.task_text,
    due_date: input.due_date,
    duration_min: input.duration_min,
    task_state: 'todo',
    finished_at: null,
    checkin: null,
  }
  phase.tasks.push(task)
  recalculate(plan)
  save()
  return task
}

export async function updateTask(
  taskId: string,
  patch: Partial<Pick<Task, 'task_text' | 'due_date' | 'task_state' | 'duration_min'>>,
): Promise<{ task: Task; progress: number }> {
  await wait(260)
  for (const plan of db().plans) {
    for (const phase of plan.phases) {
      const task = phase.tasks.find((item) => item.task_id === taskId)
      if (!task) continue
      Object.assign(task, patch)
      if (patch.task_state === 'done') {
        const today = todayStr()
        task.finished_at = nowIso()
        task.checkin = { checkin_date: today, duration: task.duration_min, remark: null }
      } else if (patch.task_state === 'todo') {
        task.finished_at = null
        task.checkin = null
      }
      recalculate(plan)
      save()
      return { task: { ...task }, progress: plan.progress }
    }
  }
  throw new ApiError('E_NOT_FOUND', '任务不存在', 404)
}

export async function deleteTask(taskId: string): Promise<void> {
  await wait(200)
  for (const plan of db().plans) {
    for (const phase of plan.phases) {
      const index = phase.tasks.findIndex((item) => item.task_id === taskId)
      if (index >= 0) {
        phase.tasks.splice(index, 1)
        recalculate(plan)
        save()
        return
      }
    }
  }
  throw new ApiError('E_NOT_FOUND', '任务不存在', 404)
}

/* ---------------- 文件 ---------------- */
export function fileUrl(fileId: string): string {
  return db().files[fileId] ?? ''
}

export function currentModelStatus(): 'ok' | 'degraded' | 'offline' {
  return 'ok'
}

export async function getHealth(): Promise<{
  status: string
  model_status?: 'ok' | 'degraded' | 'offline'
}> {
  await wait(40)
  return { status: 'ok', model_status: currentModelStatus() }
}

