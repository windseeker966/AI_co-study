import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ApiError,
  createSession,
  deleteSession,
  errorMessage,
  fileUrl,
  isAbortError,
  isModelConfigError,
  listAgents,
  listDocuments,
  listMessages,
  listSessions,
  renameSession,
  sendMessageStream,
  transcribeAudio,
  uploadVisionImage,
} from '../api'
import type {
  Agent,
  Citation,
  Message,
  MistakeInput,
  Session,
  StreamMeta,
} from '../api'
import { Icon } from '../components/Icon'
import { Markdown, MathText } from '../components/Markdown'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { MistakeFormDialog } from '../components/MistakeFormDialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  EmptyState,
  InlineError,
  Input,
  SkeletonLines,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { blobToWav } from '../utils/audio'
import { formatBytes, localDateTime, relativeTime, voiceSummary } from '../utils/format'

const SAMPLE_QUESTIONS = [
  '红黑树插入后为什么要旋转？',
  '函数极限的等价无穷小怎么记？',
  '条件概率和全概率公式怎么区分？',
]

const DRAFT_CACHE = new Map<string, string>()

interface StreamState {
  user: Message
  text: string
  citations: Citation[]
  meta: StreamMeta | null
  phase: 'sending' | 'streaming' | 'done'
  mode: 'kb' | 'general' | null
}

interface Attachment {
  image_file: string
  url: string
  name: string
}

export function ChatPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()

  const [sessions, setSessions] = useState<Session[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [sessionsError, setSessionsError] = useState<string | null>(null)
  const [sessionKeyword, setSessionKeyword] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)

  const [messages, setMessages] = useState<Message[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [messagesError, setMessagesError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const [draft, setDraft] = useState('')
  const [composerError, setComposerError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [stream, setStream] = useState<StreamState | null>(null)
  const [recording, setRecording] = useState<{ seconds: number } | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const [voice, setVoice] = useState<{
    voice_file: string
    confidence: number | null
  } | null>(null)
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const [imageUploading, setImageUploading] = useState(false)

  const [agents, setAgents] = useState<Agent[]>([])
  const [agentId, setAgentId] = useState<string>('')
  const [retrieval, setRetrieval] = useState(true)
  const [docCount, setDocCount] = useState(0)
  const [mistakeInitial, setMistakeInitial] = useState<MistakeInput | null>(null)

  const [citationView, setCitationView] = useState<{
    citations: Citation[]
    title: string
    selectedRef?: number
  } | null>(null)
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 1200)
  const [citationDetail, setCitationDetail] = useState<Citation | null>(null)

  const [renameTarget, setRenameTarget] = useState<Session | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [pendingSwitch, setPendingSwitch] = useState<Session | null>(null)

  const listRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const restoreRef = useRef<number | null>(null)
  const [showJump, setShowJump] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recorderChunks = useRef<Blob[]>([])
  const recorderMime = useRef('audio/webm')
  const recordStartedAt = useRef(0)
  const recordTimer = useRef<number>()

  const activeSession = useMemo(
    () => sessions.find((item) => item.session_id === activeId) ?? null,
    [sessions, activeId],
  )
  usePageMeta('对话', activeSession ? `会话 / ${activeSession.title}` : '文字与识图会话')

  const loadSessions = useCallback(async () => {
    try {
      const page = await listSessions({ page_size: 100 })
      setSessions(page.items)
      setSessionsError(null)
      return page.items
    } catch (error) {
      setSessionsError(errorMessage(error))
      return []
    } finally {
      setSessionsLoading(false)
    }
  }, [])

  /* 首次进入：恢复 URL 中的会话，没有则选中最近会话 */
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const items = await loadSessions()
      if (cancelled) return
      const param = new URLSearchParams(window.location.search).get('session')
      if (param && items.some((item) => item.session_id === param)) {
        setActiveId(param)
        return
      }
      if (param) {
        toast.show('会话不存在或已被删除，已回到会话列表')
        navigate('/chat', { replace: true })
      }
      if (items[0]) {
        setActiveId(items[0].session_id)
        navigate(`/chat?session=${items[0].session_id}`, { replace: true })
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 智能体列表：返回所选智能体是否已不可用（停用或删除），不可用时切回当前智能体 */
  const agentIdRef = useRef(agentId)
  agentIdRef.current = agentId
  const refreshAgents = useCallback(async (): Promise<Agent | null> => {
    const result = await listAgents()
    const enabled = result.items.filter((agent) => agent.enabled)
    setAgents(enabled)
    const selected = agentIdRef.current
    if (!selected) {
      setAgentId(result.current_agent_id)
      return null
    }
    if (enabled.some((agent) => agent.agent_id === selected)) return null
    const fallback =
      enabled.find((agent) => agent.agent_id === result.current_agent_id) ?? enabled[0]
    setAgentId(fallback?.agent_id ?? '')
    return fallback ?? null
  }, [])

  /* 回到页面时同步智能体状态，避免继续使用已在 A5 停用或删除的智能体 */
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === 'visible') void refreshAgents().catch(() => undefined)
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [refreshAgents])

  /* 智能体、知识库数量 */
  useEffect(() => {
    let cancelled = false
    void refreshAgents().catch(() => undefined)
    listDocuments({ page_size: 1 })
      .then((page) => {
        if (!cancelled) setDocCount(page.total)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  /* 切换会话：加载历史消息与检索开关 */
  useEffect(() => {
    if (!activeId) {
      setMessages([])
      setHasMore(false)
      setNextBefore(null)
      return
    }
    let cancelled = false
    setMessagesLoading(true)
    setMessagesError(null)
    setCitationView(null)
    setComposerError(null)
    stickRef.current = true
    const stored = window.localStorage.getItem(`retrieval:${activeId}`)
    setRetrieval(stored === null ? true : stored === '1')
    setDraft(DRAFT_CACHE.get(activeId) ?? '')
    listMessages(activeId, { limit: 50 })
      .then((page) => {
        if (cancelled) return
        setMessages(page.items)
        setHasMore(page.has_more)
        setNextBefore(page.next_before)
        const lastWithCitations = [...page.items]
          .reverse()
          .find((message) => message.role === 'assistant' && message.citations?.length)
        if (lastWithCitations?.citations?.length) {
          setCitationView({ citations: lastWithCitations.citations, title: '历史引用' })
        }
      })
      .catch((error) => {
        if (!cancelled) setMessagesError(errorMessage(error))
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeId])

  /* 草稿缓存 */
  useEffect(() => {
    if (activeId) DRAFT_CACHE.set(activeId, draft)
  }, [activeId, draft])

  /* 播报内容短暂保留，便于下一次生成再次触发 aria-live */
  useEffect(() => {
    if (!announcement) return
    const timer = window.setTimeout(() => setAnnouncement(''), 1500)
    return () => window.clearTimeout(timer)
  }, [announcement])

  /* 输入框自适应高度 */
  useEffect(() => {
    const element = composerRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`
  }, [draft])

  /* 消息滚动：新消息与流式增量 */
  useLayoutEffect(() => {
    const element = listRef.current
    if (!element) return
    if (restoreRef.current != null) {
      element.scrollTop = element.scrollHeight - restoreRef.current
      restoreRef.current = null
      return
    }
    if (stickRef.current) {
      element.scrollTop = element.scrollHeight
      setShowJump(false)
    }
  }, [messages, stream?.text, messagesLoading])

  const reloadMessages = useCallback(async (sessionId: string) => {
    const page = await listMessages(sessionId, { limit: 50 })
    setMessages(page.items)
    setHasMore(page.has_more)
    setNextBefore(page.next_before)
  }, [])

  const loadEarlier = useCallback(async () => {
    if (!activeId || !nextBefore || loadingMore) return
    restoreRef.current = listRef.current?.scrollHeight ?? null
    setLoadingMore(true)
    try {
      const page = await listMessages(activeId, { before: nextBefore, limit: 50 })
      setMessages((previous) => [...page.items, ...previous])
      setHasMore(page.has_more)
      setNextBefore(page.next_before)
    } catch (error) {
      setComposerError(errorMessage(error))
    } finally {
      setLoadingMore(false)
    }
  }, [activeId, nextBefore, loadingMore])

  function handleScroll() {
    const element = listRef.current
    if (!element) return
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    stickRef.current = nearBottom
    setShowJump(!nearBottom && messages.length > 0)
    if (element.scrollTop < 36 && hasMore && !loadingMore) void loadEarlier()
  }

  function scrollToLatest() {
    const element = listRef.current
    if (!element) return
    stickRef.current = true
    element.scrollTop = element.scrollHeight
    setShowJump(false)
  }

  async function ensureSession(): Promise<Session> {
    const session = await createSession()
    setSessions((previous) => [session, ...previous])
    setActiveId(session.session_id)
    navigate(`/chat?session=${session.session_id}`, { replace: true })
    return session
  }

  async function handleSend(overrideText?: string) {
    if (stream) return
    const text = (overrideText ?? draft).trim()
    if (!text && !attachment) return
    if (Array.from(text).length > 4000) return

    setComposerError(null)
    let session: Session
    try {
      session = activeSession ?? (await ensureSession())
    } catch (error) {
      setComposerError(`无法创建会话：${errorMessage(error)}`)
      return
    }

    const msgType = attachment ? 'image' : voice ? 'voice' : 'text'
    const tempUser: Message = {
      msg_id: 'temp-user',
      session_id: session.session_id,
      role: 'user',
      msg_type: msgType,
      content: text,
      image_file: attachment?.image_file ?? null,
      voice_file: voice?.voice_file ?? null,
      created_at: localDateTime(),
    }
    const sentDraft = text
    const sentAttachment = attachment
    const sentVoice = voice

    setStream({
      user: tempUser,
      text: '',
      citations: [],
      meta: null,
      phase: 'sending',
      mode: null,
    })
    setDraft('')
    setAttachment(null)
    setVoice(null)
    stickRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    let doneReceived = false
    let meta: StreamMeta | null = null

    try {
      const iterator = sendMessageStream(
        session.session_id,
        {
          content: text,
          msg_type: msgType,
          voice_file: sentVoice?.voice_file ?? null,
          image_file: sentAttachment?.image_file ?? null,
          retrieval_enabled: retrieval,
          agent_id: agentId || null,
        },
        controller.signal,
      )
      for await (const event of iterator) {
        if (event.event === 'meta') {
          meta = event.data
          setStream((current) =>
            current ? { ...current, meta: event.data, phase: 'streaming' } : current,
          )
        } else if (event.event === 'delta') {
          setStream((current) =>
            current
              ? { ...current, text: current.text + event.data.text, phase: 'streaming' }
              : current,
          )
        } else if (event.event === 'citations') {
          const citations = event.data.citations
          setStream((current) => (current ? { ...current, citations } : current))
          if (citations.length) {
            setCitationView({ citations, title: '本轮引用' })
            setPanelOpen(true)
          }
        } else if (event.event === 'done') {
          doneReceived = true
          setStream((current) => (current ? { ...current, mode: event.data.mode } : current))
        } else if (event.event === 'error') {
          throw new ApiError(event.data.code, event.data.message, 502)
        }
      }

      if (doneReceived) {
        await reloadMessages(session.session_id)
        await loadSessions()
        setAnnouncement('回答已生成')
        setStream(null)
      } else {
        /* 停止或连接中断：以历史接口确认是否已提交 */
        const page = await listMessages(session.session_id, { limit: 50 }).catch(() => null)
        const committed =
          page?.items.some((item) => item.msg_id === meta?.assistant_msg_id) ?? false
        setStream(null)
        if (committed && page) {
          setMessages(page.items)
          setHasMore(page.has_more)
          setNextBefore(page.next_before)
        } else {
          setDraft(sentDraft)
          setAttachment(sentAttachment)
          setVoice(sentVoice)
          setComposerError('已停止生成，问题已放回输入框')
          setAnnouncement('已停止生成')
        }
      }
    } catch (error) {
      setStream(null)
      if (isAbortError(error)) {
        await reloadMessages(session.session_id).catch(() => undefined)
        setAnnouncement('已停止生成')
        setDraft(sentDraft)
        setAttachment(sentAttachment)
        setVoice(sentVoice)
        setComposerError('已停止生成，问题已放回输入框')
      } else {
        setDraft(sentDraft)
        setAttachment(sentAttachment)
        setVoice(sentVoice)
        const agentUnavailable =
          error instanceof ApiError &&
          (error.code === 'E_CONFLICT' || error.code === 'E_NOT_FOUND') &&
          Boolean(agentId)
        const fallbackAgent = agentUnavailable
          ? await refreshAgents().catch(() => null)
          : null
        setComposerError(
          fallbackAgent
            ? `所选智能体已停用或已删除，已切换为“${fallbackAgent.agent_name}”，请重新发送`
            : error instanceof ApiError && isModelConfigError(error)
            ? `模型服务未配置：${error.message}，请先在 backend/.env 中完成配置后重试`
            : error instanceof ApiError && error.status === 502
              ? '模型服务暂时不可用，本轮未生成回答，可重试'
              : '本轮未生成回答，可重试',
        )
        setAnnouncement('回答生成失败')
        await reloadMessages(session.session_id).catch(() => undefined)
      }
    } finally {
      abortRef.current = null
      await loadSessions()
    }
  }

  /* 从助手回答加入错题：题干取上一条提问，标准答案预填回答内容，供用户修改 */
  function openMistakeFromAnswer(answer: Message, question?: Message) {
    const asked = question?.role === 'user' ? question : undefined
    setMistakeInitial({
      question_text: asked?.content ?? '',
      right_answer: answer.content ?? '',
      question_image: asked?.image_file ?? null,
      source_msg_id: answer.msg_id,
    })
  }

  function stopGenerating() {
    abortRef.current?.abort()
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setComposerError('当前浏览器不支持录音，请改用文字输入')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      recorderMime.current = recorder.mimeType || 'audio/webm'
      recorderChunks.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) recorderChunks.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        void finishRecording()
      }
      recorder.start()
      recorderRef.current = recorder
      recordStartedAt.current = Date.now()
      setRecording({ seconds: 0 })
      recordTimer.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - recordStartedAt.current) / 1000)
        setRecording({ seconds })
        if (seconds >= 60) stopRecording()
      }, 500)
    } catch {
      setComposerError('无法访问麦克风，请检查浏览器权限或改用文字')
    }
  }

  function stopRecording() {
    window.clearInterval(recordTimer.current)
    setRecording(null)
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    recorderRef.current = null
  }

  async function finishRecording() {
    const duration = Date.now() - recordStartedAt.current
    const raw = new Blob(recorderChunks.current, { type: recorderMime.current })
    if (!raw.size) {
      setComposerError('未录制到声音，请重新录音')
      return
    }
    /* 不同系统/浏览器的录音编码不同（WebM、MP4 等），统一转成 WAV 再上传 */
    const wav = await blobToWav(raw).catch(() => null)
    const blob = wav ?? raw
    if (blob.size > 5 * 1024 * 1024) {
      setComposerError(
        `录音文件过大（${formatBytes(blob.size)}），超过 5MB 上限，请缩短录音后重试`,
      )
      return
    }
    setTranscribing(true)
    try {
      const result = await transcribeAudio(blob, duration)
      setDraft((current) => (current ? `${current} ${result.text}` : result.text))
      setVoice({ voice_file: result.voice_file, confidence: result.confidence })
      if (result.confidence != null && result.confidence < 0.6) {
        toast.show('识别置信度较低，请核对转写文本')
      }
      composerRef.current?.focus()
    } catch (error) {
      setComposerError(
        error instanceof ApiError && error.code === 'E_ASR_FAILED'
          ? '语音识别失败，请改用文字输入'
          : errorMessage(error),
      )
    } finally {
      setTranscribing(false)
    }
  }

  async function handleImageSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImageUploading(true)
    setComposerError(null)
    try {
      const uploaded = await uploadVisionImage(file)
      setAttachment({ image_file: uploaded.image_file, url: uploaded.url ?? '', name: file.name })
    } catch (error) {
      setComposerError(errorMessage(error))
    } finally {
      setImageUploading(false)
    }
  }

  function chooseSession(session: Session) {
    if (stream && session.session_id !== activeId) {
      setPendingSwitch(session)
      return
    }
    setActiveId(session.session_id)
    navigate(`/chat?session=${session.session_id}`)
  }

  function confirmSwitch() {
    if (!pendingSwitch) return
    abortRef.current?.abort()
    setStream(null)
    setActiveId(pendingSwitch.session_id)
    navigate(`/chat?session=${pendingSwitch.session_id}`)
    setPendingSwitch(null)
  }

  async function submitRename() {
    if (!renameTarget) return
    if (!renameText.trim()) return
    setRenameBusy(true)
    try {
      const updated = await renameSession(renameTarget.session_id, renameText.trim())
      setSessions((previous) =>
        previous.map((item) => (item.session_id === updated.session_id ? updated : item)),
      )
      setRenameTarget(null)
      toast.show('会话已重命名')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setRenameBusy(false)
    }
  }

  async function submitDelete() {
    if (!deleteTarget) return
    setDeleteBusy(true)
    try {
      await deleteSession(deleteTarget.session_id)
      const remaining = sessions.filter((item) => item.session_id !== deleteTarget.session_id)
      setSessions(remaining)
      if (deleteTarget.session_id === activeId) {
        const next = remaining[0]
        setActiveId(next?.session_id ?? null)
        if (next) navigate(`/chat?session=${next.session_id}`, { replace: true })
        else navigate('/chat', { replace: true })
      }
      setDeleteTarget(null)
      toast.show('会话已删除')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setDeleteBusy(false)
    }
  }

  const filteredSessions = sessions.filter((session) =>
    (session.title ?? '').toLowerCase().includes(sessionKeyword.trim().toLowerCase()),
  )
  const selectedAgent = agents.find((agent) => agent.agent_id === agentId)
  const overLimit = Array.from(draft).length > 4000
  const canSend =
    !stream && !transcribing && !imageUploading && (draft.trim().length > 0 || Boolean(attachment)) && !overLimit

  return (
    <div
      className={cx(
        'chat-page',
        !panelOpen && 'chat-page--no-citations',
      )}
    >
      {/* 左：会话列表 */}
      <section className="chat-pane sessions-panel" aria-label="会话列表">
        <div className="chat-pane__header">
          <span className="chat-pane__title">会话</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await ensureSession()
                setSessionKeyword('')
                composerRef.current?.focus()
              } catch (error) {
                toast.show(errorMessage(error))
              }
            }}
          >
            新建
          </Button>
        </div>
        <div className="sessions-panel__search">
          <div className="search-box">
            <Icon name="search" size={16} />
            <input
              className="search-box__input"
              placeholder="搜索会话"
              value={sessionKeyword}
              onChange={(event) => setSessionKeyword(event.target.value)}
              aria-label="搜索会话"
            />
          </div>
        </div>
        <div className="sessions-panel__list">
          {sessionsLoading ? (
            <div style={{ padding: 12 }}>
              <SkeletonLines rows={4} />
            </div>
          ) : sessionsError ? (
            <div style={{ padding: 12 }}>
              <InlineError message={sessionsError} onRetry={() => void loadSessions()} />
            </div>
          ) : filteredSessions.length === 0 ? (
            <EmptyState
              title={sessionKeyword ? '没有符合条件的会话' : '还没有会话'}
              hint={sessionKeyword ? '换一个关键词试试，或清空搜索。' : '从下方输入框开始提问。'}
            />
          ) : (
            filteredSessions.map((session) => (
              <div
                key={session.session_id}
                className={cx(
                  'session-item',
                  session.session_id === activeId && 'is-active',
                )}
                role="button"
                tabIndex={0}
                onClick={() => chooseSession(session)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    chooseSession(session)
                  }
                }}
              >
                <div className="session-item__title">{session.title}</div>
                <div className="session-item__meta">
                  {session.session_type === 'image' ? '识图 · ' : ''}
                  {relativeTime(session.last_message_at)}
                </div>
                <div className="session-item__actions">
                  <button
                    type="button"
                    className="text-button"
                    onClick={(event) => {
                      event.stopPropagation()
                      setRenameTarget(session)
                      setRenameText(session.title)
                    }}
                  >
                    重命名
                  </button>
                  <button
                    type="button"
                    className="text-button text-button--danger"
                    onClick={(event) => {
                      event.stopPropagation()
                      setDeleteTarget(session)
                    }}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="sessions-panel__footer">按最后消息时间倒序</div>
      </section>

      {/* 中：消息与输入 */}
      <section className="chat-pane chat-main" aria-label="消息区">
        <div className="chat-pane__header chat-main__header">
          <span className="chat-main__title">{activeSession?.title ?? '新会话'}</span>
          {activeSession && (
            <div className="chat-main__actions">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setRenameTarget(activeSession)
                  setRenameText(activeSession.title)
                }}
              >
                重命名
              </button>
              <button
                type="button"
                className="text-button text-button--danger"
                onClick={() => setDeleteTarget(activeSession)}
              >
                删除
              </button>
            </div>
          )}
        </div>

        <div className="visually-hidden" aria-live="polite">
          {announcement}
        </div>
        <div className="msg-list" ref={listRef} onScroll={handleScroll} aria-label="消息记录">
          {loadingMore && (
            <div className="msg-list__loading aux" role="status">
              正在加载更早消息…
            </div>
          )}
          {messagesLoading ? (
            <div className="msg-list__skeleton">
              <SkeletonLines rows={5} />
              <SkeletonLines rows={3} width="72%" />
            </div>
          ) : messagesError ? (
            <InlineError
              message={messagesError}
              onRetry={() => {
                if (activeId) void reloadMessages(activeId)
              }}
            />
          ) : messages.length === 0 && !stream ? (
            <div className="chat-empty">
              <div className="chat-empty__title">开始一次新的提问</div>
              <div className="chat-empty__hint">
                可以输入问题，或从下面的示例进入。回答会标注命中的资料出处。
              </div>
              <div className="chat-empty__samples">
                {SAMPLE_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    className="sample-question"
                    onClick={() => {
                      setDraft(question)
                      composerRef.current?.focus()
                    }}
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((message, index) => (
                <MessageBubble
                  key={message.msg_id}
                  message={message}
                  onAddMistake={
                    message.role === 'assistant'
                      ? () => openMistakeFromAnswer(message, messages[index - 1])
                      : undefined
                  }
                  onCitation={(ref) => {
                    if (!message.citations?.length) return
                    setCitationView({
                      citations: message.citations,
                      title: '历史引用',
                      selectedRef: ref,
                    })
                    setPanelOpen(true)
                  }}
                />
              ))}
              {stream && (
                <>
                  <MessageBubble message={stream.user} />
                  <div className="msg msg--assistant">
                    <div className="msg__role">助手</div>
                    {stream.phase === 'sending' ? (
                      <div className="msg__thinking aux">正在思考…</div>
                    ) : (
                      <Markdown>{stream.text || ' '}</Markdown>
                    )}
                    {stream.phase === 'streaming' && <span className="stream-cursor" aria-hidden />}
                    {stream.citations.length > 0 && (
                      <CitationLine
                        citations={stream.citations}
                        onCitation={(ref) => {
                          setCitationView({
                            citations: stream.citations,
                            title: '本轮引用',
                            selectedRef: ref,
                          })
                          setPanelOpen(true)
                        }}
                      />
                    )}
                    {stream.mode === 'general' && stream.phase === 'done' && (
                      <div className="aux">本次未使用知识库</div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {showJump && (
          <button type="button" className="jump-latest" onClick={scrollToLatest}>
            回到最新
          </button>
        )}

        {composerError && (
          <div className="composer-error">
            <InlineError message={composerError} onDismiss={() => setComposerError(null)} />
          </div>
        )}

        <div className="composer">
          {attachment && (
            <div className="attachment-chip">
              {attachment.url ? (
                <img src={attachment.url} alt={`${attachment.name} 题图预览`} />
              ) : (
                <Icon name="image" size={16} />
              )}
              <span>{attachment.name}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="移除图片"
                onClick={() => setAttachment(null)}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          )}
          {voice && (
            <div className="attachment-chip">
              <Icon name="mic" size={16} />
              <span>{voiceSummary(voice.confidence)}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="移除语音"
                onClick={() => setVoice(null)}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          )}
          <div className="composer__box">
            <label className="visually-hidden" htmlFor="chat-input">
              输入问题
            </label>
            <textarea
              id="chat-input"
              ref={composerRef}
              className="composer__textarea"
              placeholder={stream ? '回答生成中…' : '继续追问…'}
              rows={1}
              value={draft}
              disabled={Boolean(stream)}
              onChange={(event) => setDraft(event.target.value)}
              onCompositionStart={() => {
                composingRef.current = true
              }}
              onCompositionEnd={() => {
                composingRef.current = false
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !composingRef.current &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  void handleSend()
                }
              }}
            />
            <div className="composer__toolbar">
              <button
                type="button"
                className={cx('composer__tool', recording && 'composer__tool--recording')}
                onClick={recording ? stopRecording : startRecording}
                disabled={Boolean(stream) || transcribing}
                title="语音输入（最长 60 秒）"
              >
                <Icon name="mic" size={16} />
                {transcribing ? '转写中…' : recording ? `停止录音 ${recording.seconds}s` : '语音'}
              </button>
              <button
                type="button"
                className="composer__tool"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(stream) || imageUploading}
              >
                <Icon name="image" size={16} />
                {imageUploading ? '上传中…' : '图片'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg"
                className="visually-hidden"
                onChange={handleImageSelected}
                aria-label="选择题目图片"
              />
              <button
                type="button"
                className="composer__tool"
                aria-pressed={retrieval}
                title={retrieval ? '关闭知识库检索' : '开启知识库检索'}
                onClick={() => {
                  const next = !retrieval
                  setRetrieval(next)
                  if (activeId) {
                    window.localStorage.setItem(`retrieval:${activeId}`, next ? '1' : '0')
                  }
                }}
                disabled={Boolean(stream)}
              >
                检索：{retrieval ? '开' : '关'}
              </button>
              <label className="composer__tool composer__tool--agent" title="选择智能体">
                <Icon name="bot" size={16} />
                <select
                  value={agentId}
                  onChange={(event) => setAgentId(event.target.value)}
                  aria-label="选择智能体"
                  disabled={Boolean(stream)}
                >
                  {agents.map((agent) => (
                    <option key={agent.agent_id} value={agent.agent_id}>
                      {agent.agent_name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="spacer" />
              {overLimit && (
                <span className="char-count char-count--over">{Array.from(draft).length} / 4000</span>
              )}
              {stream ? (
                <Button variant="secondary" onClick={stopGenerating}>
                  <Icon name="stop" size={14} />
                  停止
                </Button>
              ) : (
                <Button variant="primary" onClick={() => void handleSend()} disabled={!canSend}>
                  发送
                </Button>
              )}
            </div>
          </div>
          <div className="composer__hint">
            {recording
              ? '录音中，最长 60 秒；再次点击按钮结束并转写。'
              : retrieval && docCount === 0
                ? '知识库中还没有资料，检索不会命中，将按通用讲解回答。Enter 发送，Shift+Enter 换行。'
                : 'Enter 发送，Shift+Enter 换行；生成时按钮变为“停止”。'}
          </div>
        </div>
      </section>

      {/* 右：引用 */}
      <aside
        className={cx(
          'chat-pane chat-citations side-panel',
          panelOpen && 'is-open',
        )}
        aria-label="引用栏"
      >
        <div className="chat-pane__header">
          <span className="chat-pane__title">引用</span>
          <Badge tone="neutral">
            {citationView ? `${citationView.citations.length} 条` : '0 条'}
          </Badge>
          <button
            type="button"
            className="icon-button"
            onClick={() => setPanelOpen(false)}
            aria-label="关闭引用栏"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="chat-citations__body">
          {!citationView || citationView.citations.length === 0 ? (
            <EmptyState
              icon="book"
              title="本轮没有引用"
              hint="检索关闭或未命中资料时，回答不附引用。"
            />
          ) : (
            <div className="cite-list">
              {citationView.citations.map((citation) => (
                <button
                  key={`${citation.ref_no}-${citation.doc_name}`}
                  type="button"
                  className={cx(
                    'cite-card',
                    citationView.selectedRef === citation.ref_no && 'is-selected',
                  )}
                  onClick={() => setCitationDetail(citation)}
                >
                  <div className="cite-card__head">
                    <span className="cite-card__no">[{citation.ref_no}]</span>
                    <span className="cite-card__title">{citation.doc_name}</span>
                  </div>
                  <div className="cite-card__meta">
                    {citation.doc_id === null
                      ? '原文已删除'
                      : `${citation.page_no ? `第 ${citation.page_no} 页 · ` : ''}相似度 ${(
                          citation.score * 100
                        ).toFixed(0)}%`}
                  </div>
                  <div className="cite-card__quote">“{citation.hit_chunk}”</div>
                  <div className="cite-card__link">
                    <span>{citation.doc_id === null ? '原文已删除' : '查看原文'}</span>
                    <Icon name="chevron-right" size={14} />
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="chat-settings">
            <div className="chat-settings__title">本轮设置</div>
            <div className="chat-settings__row">
              <span>检索</span>
              <span>
                {retrieval ? '开启（Top-5）' : '关闭'}
              </span>
            </div>
            <div className="chat-settings__row">
              <span>智能体</span>
              <span>{selectedAgent?.agent_name ?? '默认智能体'}</span>
            </div>
            <div className="chat-settings__row">
              <span>知识库</span>
              <span>{docCount} 份文档</span>
            </div>
            <div className="chat-settings__hint">生成中可随时停止；停止后本轮不保留半条记录。</div>
          </div>
        </div>
      </aside>
      {panelOpen && (
        <button
          type="button"
          className="side-panel-backdrop"
          aria-label="关闭引用栏"
          onClick={() => setPanelOpen(false)}
        />
      )}

      {/* 重命名 */}
      <Dialog
        open={Boolean(renameTarget)}
        title="重命名会话"
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameTarget(null)} autoFocus>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void submitRename()}
              loading={renameBusy}
              loadingText="保存中…"
              disabled={!renameText.trim() || Array.from(renameText).length > 60}
            >
              保存
            </Button>
          </>
        }
      >
        <Input
          value={renameText}
          onChange={(event) => setRenameText(event.target.value)}
          maxLength={60}
          aria-label="会话标题"
          autoFocus
        />
      </Dialog>

      {/* 删除确认 */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除会话"
        danger
        confirmText="删除"
        loading={deleteBusy}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void submitDelete()}
      >
        删除会话“<strong>{deleteTarget?.title}</strong>”会同时删除其中的消息和引用记录，且无法恢复。
      </ConfirmDialog>

      {/* 生成中切换会话 */}
      <ConfirmDialog
        open={Boolean(pendingSwitch)}
        title="回答仍在生成"
        confirmText="停止并离开"
        onClose={() => setPendingSwitch(null)}
        onConfirm={confirmSwitch}
      >
        当前会话的回答仍在生成。离开将停止本轮生成，未提交的内容不会保留。
      </ConfirmDialog>

      {/* 引用原文 */}
      <Dialog
        open={Boolean(citationDetail)}
        title="引用原文"
        onClose={() => setCitationDetail(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCitationDetail(null)} autoFocus>
              关闭
            </Button>
            {citationDetail?.doc_id && (
              <Button
                variant="primary"
                onClick={() => {
                  const docId = citationDetail?.doc_id
                  if (!docId) return
                  setCitationDetail(null)
                  navigate(`/library?doc=${docId}`)
                }}
              >
                去知识库查看
              </Button>
            )}
          </>
        }
      >
        {citationDetail && (
          <div className="stack">
            <div>
              <strong>{citationDetail.doc_name}</strong>
              <div className="aux">
                {citationDetail.doc_id === null
                  ? '原文已删除，仅保留文档名与命中片段。'
                  : `${citationDetail.page_no ? `第 ${citationDetail.page_no} 页 · ` : ''}相似度 ${(
                      citationDetail.score * 100
                    ).toFixed(0)}%`}
              </div>
            </div>
            <div className="citation-full">“{citationDetail.hit_chunk}”</div>
          </div>
        )}
      </Dialog>

      <MistakeFormDialog
        open={Boolean(mistakeInitial)}
        initial={mistakeInitial ?? undefined}
        sourceLabel="来自对话回答：题干取自上一条提问，标准答案预填为本条回答，可按需修改。"
        onClose={() => setMistakeInitial(null)}
        onSaved={(_mistake, action) => {
          setMistakeInitial(null)
          toast.show(action === 'merged' ? '已合并到已有错题' : '已加入错题本')
        }}
      />
    </div>
  )
}

function MessageBubble({
  message,
  onCitation,
  onAddMistake,
}: {
  message: Message
  onCitation?: (ref: number) => void
  onAddMistake?: () => void
}) {
  if (message.role === 'user') {
    return (
      <div className="msg msg--user">
        <div className="msg__role">我</div>
        {message.image_file &&
          (fileUrl(message.image_file) ? (
            <img
              className="msg__image-preview"
              src={fileUrl(message.image_file)}
              alt="题目图片"
            />
          ) : (
            <div className="msg__image">
              <Icon name="image" size={16} />
              图片消息
            </div>
          ))}
        {message.content && (
          <div className="msg__bubble">
            {message.image_file ? <MathText>{message.content}</MathText> : message.content}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="msg msg--assistant">
      <div className="msg__role">助手</div>
      <Markdown>{message.content}</Markdown>
      {message.citations && message.citations.length > 0 && (
        <CitationLine citations={message.citations} onCitation={onCitation} />
      )}
      {onAddMistake && (
        <div className="msg__actions">
          <button type="button" className="text-button" onClick={onAddMistake}>
            <Icon name="plus" size={14} />
            加入错题
          </button>
        </div>
      )}
    </div>
  )
}

function CitationLine({
  citations,
  onCitation,
}: {
  citations: Citation[]
  onCitation?: (ref: number) => void
}) {
  const first = citations[0]
  return (
    <div className="msg__citations">
      {citations.map((citation) => (
        <button
          key={citation.ref_no}
          type="button"
          className="cite-ref"
          onClick={() => onCitation?.(citation.ref_no)}
          title={citation.doc_name}
        >
          [{citation.ref_no}]
        </button>
      ))}
      <span className="cite-summary">
        {first.doc_name}
        {first.page_no ? ` · 第 ${first.page_no} 页` : ''}
      </span>
    </div>
  )
}
