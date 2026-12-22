export type SessionType = 'text' | 'image'
export type MessageRole = 'user' | 'assistant'
export type MsgType = 'text' | 'voice' | 'image'
export type DocState = 'pending' | 'parsed' | 'indexed' | 'failed'
export type MasterState = 'unmastered' | 'vague' | 'mastered'
export type TaskState = 'todo' | 'done' | 'skipped'
export type MasteryState = 'pending' | 'insufficient' | 'ok'
export type Difficulty = 1 | 2 | 3
export type Priority = 1 | 2 | 3

export interface Session {
  session_id: string
  session_type: SessionType
  title: string
  message_count: number
  start_time: string
  last_message_at: string
}

export interface Citation {
  ref_no: number
  doc_id: string | null
  doc_name: string
  hit_chunk: string
  score: number
  page_no: number | null
}

export interface Message {
  msg_id: string
  session_id?: string
  role: MessageRole
  msg_type: MsgType
  content: string
  image_file?: string | null
  voice_file?: string | null
  agent_id?: string | null
  citations?: Citation[]
  created_at: string
}

export interface MessagePage {
  items: Message[]
  has_more: boolean
  next_before: string | null
}

export interface SessionPage {
  items: Session[]
  total: number
  page: number
  page_size: number
}

export interface VisionUpload {
  image_file: string
  width: number
  height: number
  url?: string
}

export interface Formula {
  latex: string
  confidence: number
}

export interface Recognition {
  text: string
  formulas: Formula[]
  confidence: number
}

export interface Explanation {
  explanation: string
  citations: Citation[]
}

export interface DocumentItem {
  doc_id: string
  doc_name: string
  file_type: 'pdf' | 'docx' | 'pptx' | 'txt' | 'md'
  file_size: number
  doc_state: DocState
  chunk_count: number
  fail_reason: string | null
  uploaded_at: string
}

export interface DocChunk {
  chunk_id: string
  chunk_no: number
  page_no: number | null
  char_count: number
  preview: string
  chunk_text: string
}

export interface DocPage {
  items: DocumentItem[]
  total: number
  page: number
  page_size: number
}

export interface ChunkPage {
  items: DocChunk[]
  total: number
  page: number
  page_size: number
}

export interface ModelParams {
  temperature: number
  max_tokens: number
}

export interface Agent {
  agent_id: string
  agent_name: string
  tpl_id: string
  prompt: string
  model_params: ModelParams
  enabled: boolean
  built_in: boolean
  created_at: string
  updated_at: string
  is_current?: boolean
}

export interface AgentList {
  items: Agent[]
  current_agent_id: string
}

export interface PersonaTemplate {
  tpl_id: string
  tpl_name: string
  prompt: string
  model_params: ModelParams
  subject: string
}

export interface Adaptation {
  enabled: boolean
  explanation_depth: string
  recommended_difficulty: number
  plan_load_minutes: number
}

export interface ProfileOverview {
  enabled: boolean
  switch_time: string | null
  summary?: string
  adaptation?: Adaptation
}

export interface WeakPoint {
  kp_id: number
  kp_name: string
  mastery: number
}

export interface ProfileReport {
  overall_mastery: number
  strong_subject: string
  weak_subject: string
  study_time: number
  accuracy: number
  /** 作答样本数：同一道错题同一天的多次作答合并为 1 个样本 */
  samples?: number
  weak_points: WeakPoint[]
  suggestion: string
  generated_at: string
}

export interface MasteryRow {
  kp_id: number
  kp_name: string
  subject: string
  mastery: number
  answer_count: number
  correct_count: number
  mastery_state: MasteryState
}

export interface MasteryPage {
  items: MasteryRow[]
  total: number
  page: number
  page_size: number
}

export interface Attempt {
  stu_answer: string
  is_correct: boolean
  duration: number
  answered_at: string
  remark?: string | null
}

export interface Mistake {
  wrong_id: string
  question_text: string
  question_image: string | null
  stu_answer?: string | null
  right_answer: string | null
  kp_ids: number[]
  kp_names?: string[]
  err_reason: string | null
  difficulty: Difficulty
  master_state: MasterState
  review_count: number
  next_review: string | null
  source_msg_id: string | null
  created_at: string
  attempts?: Attempt[]
}

export interface KnowledgePoint {
  kp_id: number
  kp_name: string
  subject: string
}

export interface KnowledgePointPage {
  items: KnowledgePoint[]
  total: number
  page: number
  page_size: number
}

export type ErrReason = '概念不清' | '计算失误' | '审题错误' | '其他'

export interface MistakeInput {
  question_text: string
  stu_answer?: string | null
  right_answer?: string | null
  err_reason?: ErrReason | null
  difficulty?: Difficulty
  kp_ids?: number[]
  question_image?: string | null
  source_msg_id?: string | null
}

export interface MistakePage {
  items: Mistake[]
  total: number
  page: number
  page_size: number
}

export interface MistakeStats {
  total: number
  due_today: number
  mastered: number
  accuracy: number
  top_points: Array<{ kp_id: number; kp_name: string; wrong_count: number }>
}

export interface GradingResult {
  is_correct: boolean
  right_answer: string
  explanation: string
  master_state: MasterState
  next_review: string | null
}

export interface Goal {
  goal_id: number
  subject: string
  goal_desc: string
  target_date: string
  priority: Priority
}

export interface Checkin {
  checkin_date: string
  duration: number
  remark: string | null
}

export interface Task {
  task_id: string
  phase_no: number
  task_text: string
  due_date: string
  duration_min: number
  task_state: TaskState
  finished_at: string | null
  checkin: Checkin | null
}

export interface Phase {
  phase_no: number
  phase_name: string
  start_date: string
  end_date: string
  tasks: Task[]
}

export interface PlanDetail {
  plan_id: string
  goal_id: number
  plan_name: string
  subject: string | null
  create_mode: 'ai' | 'manual'
  based_on_documents: boolean
  progress: number
  start_date: string
  end_date: string
  phases: Phase[]
  today_tasks: Task[]
}

export interface PlanSummary {
  plan_id: string
  plan_name: string
  subject: string | null
  progress: number
  start_date: string
  end_date: string
  create_mode: 'ai' | 'manual'
}

export interface PlanPage {
  items: PlanSummary[]
  total: number
  page: number
  page_size: number
}

export interface SendMessageInput {
  content: string
  msg_type: MsgType
  voice_file?: string | null
  image_file?: string | null
  retrieval_enabled: boolean
  document_ids?: string[]
  agent_id?: string | null
}

export interface StreamMeta {
  session_id: string
  user_msg_id: string
  assistant_msg_id: string
  agent_id: string
}

export interface StreamDone {
  assistant_msg_id: string
  finish_reason: 'stop' | 'length'
  model: string
  mode: 'kb' | 'general'
  elapsed_ms: number
}

export type StreamEvent =
  | { event: 'meta'; data: StreamMeta }
  | { event: 'delta'; data: { text: string } }
  | { event: 'citations'; data: { citations: Citation[] } }
  | { event: 'done'; data: StreamDone }
  | { event: 'error'; data: { code: string; message: string } }
