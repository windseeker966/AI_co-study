import { API_BASE, query, request, streamEvents, uploadFile } from './http'
import type {
  Agent,
  AgentList,
  ChunkPage,
  DocPage,
  DocumentItem,
  Explanation,
  Goal,
  GradingResult,
  KnowledgePoint,
  KnowledgePointPage,
  MasteryPage,
  MessagePage,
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

export async function listSessions(params: {
  page?: number
  page_size?: number
  type?: string
  keyword?: string
}): Promise<SessionPage> {
  const page = await request<SessionPage>(`/sessions${query(params)}`)
  return {
    ...page,
    items: page.items.map((item) => ({ ...item, title: item.title || '新会话' })),
  }
}

export async function createSession(title?: string): Promise<Session> {
  const session = await request<Session>('/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  })
  return { ...session, title: session.title || '新会话' }
}

export function renameSession(sessionId: string, title: string): Promise<Session> {
  return request(`/sessions/${sessionId}`, { method: 'PATCH', body: JSON.stringify({ title }) })
}

export function deleteSession(sessionId: string): Promise<void> {
  return request(`/sessions/${sessionId}`, { method: 'DELETE' })
}

export function listMessages(
  sessionId: string,
  params: { before?: string | null; limit?: number } = {},
): Promise<MessagePage> {
  return request(`/sessions/${sessionId}/messages${query(params)}`)
}

export function sendMessageStream(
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
  return streamEvents(`/sessions/${sessionId}/messages`, input, signal)
}

export async function transcribeAudio(file: Blob, durationMs: number) {
  const extension = file.type.includes('wav')
    ? 'wav'
    : file.type.includes('mp4')
      ? 'mp4'
      : file.type.includes('ogg')
        ? 'ogg'
        : file.type.includes('mpeg')
          ? 'mp3'
          : 'webm'
  const form = new FormData()
  form.append('file', file, `recording.${extension}`)
  const result = await request<{
    text: string
    confidence: number | null
    duration_ms: number
    voice_file: string
  }>('/asr', { method: 'POST', body: form }, 120000)
  return { ...result, duration_ms: result.duration_ms ?? durationMs }
}

export async function uploadVisionImage(file: File): Promise<VisionUpload> {
  const result = await uploadFile<VisionUpload>('/vision/images', file)
  return { ...result, url: `${API_BASE}/files/${result.image_file}` }
}

export function recognizeVision(imageFile: string): Promise<Recognition> {
  return request('/vision/recognitions', {
    method: 'POST',
    body: JSON.stringify({ image_file: imageFile }),
  })
}

export function explainVision(input: {
  image_file: string
  recognized_text: string
  formulas: Array<{ latex: string; confidence: number }>
  question?: string
  agent_id?: string
}): Promise<Explanation> {
  return request(
    '/vision/explainments',
    { method: 'POST', body: JSON.stringify(input) },
    90000,
  )
}

export function saveVisionSession(input: {
  image_file: string
  recognized_text: string
  explanation: string
  citations: Explanation['citations']
}): Promise<{ session_id: string; msg_id: string }> {
  return request('/vision/sessions', { method: 'POST', body: JSON.stringify(input) })
}

export function listDocuments(params: {
  state?: string
  keyword?: string
  page?: number
  page_size?: number
}): Promise<DocPage> {
  return request(`/documents${query(params)}`)
}

export function uploadDocument(
  file: File,
  onDuplicate: 'reject' | 'keep' | 'overwrite' = 'reject',
): Promise<DocumentItem> {
  return uploadFile('/documents', file, { on_duplicate: onDuplicate })
}

export function getDocument(docId: string): Promise<DocumentItem> {
  return request(`/documents/${docId}`)
}

export function listChunks(
  docId: string,
  params: { page?: number; page_size?: number } = {},
): Promise<ChunkPage> {
  return request(`/documents/${docId}/chunks${query(params)}`)
}

export function reindexDocument(docId: string): Promise<DocumentItem> {
  return request(`/documents/${docId}/reindex`, { method: 'POST' })
}

export function deleteDocument(docId: string): Promise<void> {
  return request(`/documents/${docId}`, { method: 'DELETE' })
}

export function listPersonas(): Promise<import('./types').PersonaTemplate[]> {
  return request('/personas')
}

export function listAgents(): Promise<AgentList> {
  return request('/agents')
}

export function createAgent(input: {
  agent_name: string
  tpl_id: string
  prompt?: string
  model_params?: { temperature: number; max_tokens: number }
}): Promise<Agent> {
  return request('/agents', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAgent(
  agentId: string,
  patch: Partial<Pick<Agent, 'agent_name' | 'tpl_id' | 'prompt' | 'model_params' | 'enabled'>>,
): Promise<Agent> {
  return request(`/agents/${agentId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function deleteAgent(agentId: string): Promise<void> {
  return request(`/agents/${agentId}`, { method: 'DELETE' })
}

export function setCurrentAgent(agentId: string) {
  return request<{ current_agent_id: string; config: Agent }>('/agents/current', {
    method: 'PUT',
    body: JSON.stringify({ agent_id: agentId }),
  })
}

export function getProfile(): Promise<ProfileOverview> {
  return request('/profile')
}

export function setProfileSwitch(enabled: boolean): Promise<ProfileOverview> {
  return request('/profile/switch', { method: 'PUT', body: JSON.stringify({ enabled }) })
}

export function clearProfile(): Promise<void> {
  return request('/profile/data', { method: 'DELETE' })
}

export function getProfileReport(range: '7d' | '30d' | 'all'): Promise<ProfileReport> {
  return request(`/profile/report${query({ range })}`)
}

export function listMastery(params: {
  subject?: string
  page?: number
  page_size?: number
}): Promise<MasteryPage> {
  return request(`/profile/mastery${query(params)}`)
}

export function patchAdaptation(enabled: boolean) {
  return request<import('./types').Adaptation>('/profile/adaptation', {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  })
}

export function listMistakes(params: {
  subject?: string
  kp_id?: number
  difficulty?: number
  master_state?: string
  due?: 'today'
  keyword?: string
  page?: number
  page_size?: number
}): Promise<MistakePage> {
  return request(`/mistakes${query(params)}`)
}

export function listKnowledgePoints(
  params: { subject?: string; page?: number; page_size?: number } = {},
): Promise<KnowledgePointPage> {
  return request(`/knowledge-points${query(params)}`)
}

export function createKnowledgePoint(input: {
  subject: string
  kp_name: string
}): Promise<KnowledgePoint> {
  return request('/knowledge-points', { method: 'POST', body: JSON.stringify(input) })
}

export function getMistake(wrongId: string): Promise<Mistake> {
  return request(`/mistakes/${wrongId}`)
}

export function createMistake(
  input: MistakeInput & { on_duplicate?: 'reject' | 'merge' | 'create' },
): Promise<Mistake> {
  return request('/mistakes', { method: 'POST', body: JSON.stringify(input) })
}

export function updateMistake(
  wrongId: string,
  patch: Partial<Omit<MistakeInput, 'source_msg_id'>>,
): Promise<Mistake> {
  return request(`/mistakes/${wrongId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function deleteMistake(wrongId: string): Promise<void> {
  return request(`/mistakes/${wrongId}`, { method: 'DELETE' })
}

export function getMistakeStats(): Promise<MistakeStats> {
  return request('/mistakes/statistics')
}

export function submitAttempt(
  wrongId: string,
  stuAnswer: string,
  duration: number,
): Promise<GradingResult> {
  return request(`/mistakes/${wrongId}/attempts`, {
    method: 'POST',
    body: JSON.stringify({ stu_answer: stuAnswer, duration }),
  })
}

export function correctLatestAttempt(
  wrongId: string,
  isCorrect: boolean,
  remark: string,
): Promise<GradingResult> {
  return request(`/mistakes/${wrongId}/attempts/latest`, {
    method: 'PATCH',
    body: JSON.stringify({ is_correct: isCorrect, remark }),
  })
}

export function listGoals(): Promise<Goal[]> {
  return request('/goals')
}

export function createGoal(input: {
  subject: string
  goal_desc: string
  target_date: string
  priority: 1 | 2 | 3
}): Promise<Goal> {
  return request('/goals', { method: 'POST', body: JSON.stringify(input) })
}

export function updateGoal(goalId: number, patch: Partial<Goal>): Promise<Goal> {
  return request(`/goals/${goalId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function listPlans(params: { page?: number; page_size?: number } = {}): Promise<PlanPage> {
  return request(`/plans${query(params)}`)
}

export function getPlan(planId: string): Promise<PlanDetail> {
  return request(`/plans/${planId}`)
}

export function generatePlan(input: {
  goal_id: number
  daily_minutes: number
  document_ids?: string[]
}): Promise<PlanDetail> {
  return request('/plans/generate', { method: 'POST', body: JSON.stringify(input) }, 90000)
}

export function createPlan(input: {
  plan_name: string
  subject: string
  start_date: string
  end_date: string
  goal_id?: number
  tasks: Array<{ task_text: string; due_date: string; duration_min: number }>
}): Promise<PlanDetail> {
  return request('/plans', { method: 'POST', body: JSON.stringify(input) })
}

export function updatePlan(
  planId: string,
  patch: Partial<Pick<PlanDetail, 'plan_name' | 'start_date' | 'end_date'>>,
): Promise<PlanDetail> {
  return request(`/plans/${planId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function deletePlan(planId: string): Promise<void> {
  return request(`/plans/${planId}`, { method: 'DELETE' })
}

export function addTask(
  planId: string,
  input: { task_text: string; due_date: string; duration_min: number; phase_no?: number },
): Promise<Task> {
  return request(`/plans/${planId}/tasks`, { method: 'POST', body: JSON.stringify(input) })
}

export function updateTask(
  taskId: string,
  patch: Partial<Pick<Task, 'task_text' | 'due_date' | 'task_state' | 'duration_min'>>,
): Promise<{ task: Task; progress: number }> {
  return request(`/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function deleteTask(taskId: string): Promise<void> {
  return request(`/tasks/${taskId}`, { method: 'DELETE' })
}

export function fileUrl(fileId: string): string {
  return `${API_BASE}/files/${fileId}`
}

export function currentModelStatus(): 'ok' | 'degraded' | 'offline' {
  return 'ok'
}

export function getHealth(): Promise<{
  status: string
  model_status?: 'ok' | 'degraded' | 'offline'
}> {
  return request('/health')
}
