import { useEffect, useMemo, useState } from 'react'
import {
  ApiError,
  createKnowledgePoint,
  createMistake,
  errorMessage,
  listKnowledgePoints,
  updateMistake,
} from '../api'
import type { Difficulty, ErrReason, KnowledgePoint, Mistake, MistakeInput } from '../api'
import { Dialog } from './Dialog'
import { Icon } from './Icon'
import { Button, CharCount, Field, InlineError, Input, Select, Textarea } from './ui'

const ERR_REASONS: ErrReason[] = ['概念不清', '计算失误', '审题错误', '其他']
const MAX_POINTS = 5

interface Draft {
  question_text: string
  stu_answer: string
  right_answer: string
  err_reason: '' | ErrReason
  difficulty: Difficulty
  kp_ids: number[]
}

function toDraft(source?: Partial<MistakeInput> | Mistake | null): Draft {
  return {
    question_text: source?.question_text ?? '',
    stu_answer: source?.stu_answer ?? '',
    right_answer: source?.right_answer ?? '',
    err_reason: (source?.err_reason as ErrReason | null | undefined) ?? '',
    difficulty: source?.difficulty ?? 2,
    kp_ids: source?.kp_ids ?? [],
  }
}

interface MistakeFormDialogProps {
  open: boolean
  /** 传入时为编辑模式，否则为新建 */
  mistake?: Mistake | null
  /** 新建时的预填内容，例如来自对话回答或识图结果 */
  initial?: Partial<MistakeInput>
  /** 新建时提示来源，例如“来自对话回答” */
  sourceLabel?: string
  onClose: () => void
  onSaved: (mistake: Mistake, action: 'created' | 'merged' | 'updated') => void
}

export function MistakeFormDialog({
  open,
  mistake,
  initial,
  sourceLabel,
  onClose,
  onSaved,
}: MistakeFormDialogProps) {
  const editing = Boolean(mistake)
  const [draft, setDraft] = useState<Draft>(() => toDraft(mistake ?? initial))
  const [points, setPoints] = useState<KnowledgePoint[]>([])
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState(false)
  const [newSubject, setNewSubject] = useState('数学')
  const [newPoint, setNewPoint] = useState('')
  const [addingPoint, setAddingPoint] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(toDraft(mistake ?? initial))
    setTouched(false)
    setError(null)
    setDuplicate(false)
    setNewPoint('')
    listKnowledgePoints({ page_size: 100 })
      .then((page) => setPoints(page.items))
      .catch(() => setPoints([]))
    // 只在打开时按传入内容重置表单
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const questionLength = Array.from(draft.question_text).length
  const questionError = !draft.question_text.trim()
    ? '请填写题干'
    : questionLength > 2000
      ? '题干不能超过 2000 字'
      : ''

  const selectedPoints = useMemo(
    () =>
      draft.kp_ids.map(
        (id) =>
          points.find((point) => point.kp_id === id) ?? {
            kp_id: id,
            kp_name: mistake?.kp_names?.[mistake.kp_ids.indexOf(id)] ?? `知识点 ${id}`,
            subject: '',
          },
      ),
    [draft.kp_ids, points, mistake],
  )
  const availablePoints = points.filter((point) => !draft.kp_ids.includes(point.kp_id))
  const pointsFull = draft.kp_ids.length >= MAX_POINTS

  function togglePoint(kpId: number) {
    setDraft((current) => ({
      ...current,
      kp_ids: current.kp_ids.includes(kpId)
        ? current.kp_ids.filter((id) => id !== kpId)
        : current.kp_ids.length >= MAX_POINTS
          ? current.kp_ids
          : [...current.kp_ids, kpId],
    }))
  }

  async function addPoint() {
    const subject = newSubject.trim()
    const name = newPoint.trim()
    if (!subject || !name || pointsFull) return
    const existing = points.find((point) => point.subject === subject && point.kp_name === name)
    if (existing) {
      if (!draft.kp_ids.includes(existing.kp_id)) togglePoint(existing.kp_id)
      setNewPoint('')
      return
    }
    setAddingPoint(true)
    try {
      const created = await createKnowledgePoint({ subject, kp_name: name })
      setPoints((current) => [...current, created])
      togglePoint(created.kp_id)
      setNewPoint('')
    } catch (exception) {
      setError(errorMessage(exception))
    } finally {
      setAddingPoint(false)
    }
  }

  function payload(): MistakeInput {
    const optional = (value: string) => (value.trim() ? value.trim() : null)
    return {
      question_text: draft.question_text.trim(),
      stu_answer: optional(draft.stu_answer),
      right_answer: optional(draft.right_answer),
      err_reason: draft.err_reason || null,
      difficulty: draft.difficulty,
      kp_ids: draft.kp_ids,
    }
  }

  async function save(onDuplicate: 'reject' | 'merge' | 'create' = 'reject') {
    setTouched(true)
    if (questionError || saving) return
    setSaving(true)
    setError(null)
    try {
      if (mistake) {
        const original = toDraft(mistake)
        const body = payload()
        const patch: Partial<MistakeInput> = {}
        if (draft.question_text !== original.question_text) patch.question_text = body.question_text
        if (draft.stu_answer !== original.stu_answer) patch.stu_answer = body.stu_answer
        if (draft.right_answer !== original.right_answer) patch.right_answer = body.right_answer
        if (draft.err_reason !== original.err_reason) patch.err_reason = body.err_reason
        if (draft.difficulty !== original.difficulty) patch.difficulty = body.difficulty
        if (draft.kp_ids.join(',') !== original.kp_ids.join(',')) patch.kp_ids = body.kp_ids
        const updated = Object.keys(patch).length ? await updateMistake(mistake.wrong_id, patch) : mistake
        onSaved(updated, 'updated')
      } else {
        const created = await createMistake({
          ...payload(),
          question_image: initial?.question_image ?? null,
          source_msg_id: initial?.source_msg_id ?? null,
          on_duplicate: onDuplicate,
        })
        onSaved(created, onDuplicate === 'merge' ? 'merged' : 'created')
      }
    } catch (exception) {
      if (exception instanceof ApiError && exception.code === 'E_CONFLICT' && !mistake) {
        setDuplicate(true)
      } else {
        setError(errorMessage(exception))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      title={editing ? '编辑错题' : '录入错题'}
      onClose={() => {
        if (!saving) onClose()
      }}
      className="dialog--wide"
      footer={
        duplicate ? (
          <>
            <span className="danger-left aux">已收录相同题目</span>
            <Button variant="secondary" onClick={() => setDuplicate(false)} disabled={saving}>
              返回修改
            </Button>
            <Button variant="secondary" onClick={() => void save('create')} loading={saving}>
              仍然新建
            </Button>
            <Button variant="primary" onClick={() => void save('merge')} loading={saving}>
              合并到已有错题
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={saving} autoFocus>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={saving}
              loadingText="保存中…"
            >
              {editing ? '保存修改' : '加入错题本'}
            </Button>
          </>
        )
      }
    >
      <div className="stack mistake-form">
        {sourceLabel && !editing && <div className="aux">{sourceLabel}</div>}
        {error && <InlineError message={error} onDismiss={() => setError(null)} />}
        {duplicate && (
          <InlineError message="错题本中已有相同题目（同一知识点）。可以合并到已有错题（不覆盖已有答案），或仍然作为新题收录。" />
        )}
        {initial?.question_image && !editing && (
          <div className="aux">
            <Icon name="image" size={14} /> 将同时保存题图
          </div>
        )}
        <Field
          label="题干（必填）"
          htmlFor="mistake-question"
          error={touched ? questionError : ''}
          aside={<CharCount value={questionLength} max={2000} />}
        >
          <Textarea
            id="mistake-question"
            value={draft.question_text}
            onChange={(event) => setDraft({ ...draft, question_text: event.target.value })}
            rows={4}
            invalid={touched && Boolean(questionError)}
            placeholder="输入题目内容，公式可用 LaTeX"
          />
        </Field>
        <div className="mistake-form__grid">
          <Field label="我的答案" htmlFor="mistake-stu-answer">
            <Textarea
              id="mistake-stu-answer"
              value={draft.stu_answer}
              onChange={(event) => setDraft({ ...draft, stu_answer: event.target.value })}
              rows={2}
              placeholder="当时的作答（可选）"
            />
          </Field>
          <Field label="标准答案" htmlFor="mistake-right-answer" hint="留空时重做无法自动判分">
            <Textarea
              id="mistake-right-answer"
              value={draft.right_answer}
              onChange={(event) => setDraft({ ...draft, right_answer: event.target.value })}
              rows={2}
              placeholder="选择题填选项字母，解答题可写步骤"
            />
          </Field>
        </div>
        <div className="mistake-form__grid">
          <Field label="错因" htmlFor="mistake-reason">
            <Select
              id="mistake-reason"
              value={draft.err_reason}
              onChange={(event) =>
                setDraft({ ...draft, err_reason: event.target.value as Draft['err_reason'] })
              }
            >
              <option value="">未填写</option>
              {ERR_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="难度" htmlFor="mistake-difficulty">
            <Select
              id="mistake-difficulty"
              value={draft.difficulty}
              onChange={(event) =>
                setDraft({ ...draft, difficulty: Number(event.target.value) as Difficulty })
              }
            >
              <option value={1}>易</option>
              <option value={2}>中</option>
              <option value={3}>难</option>
            </Select>
          </Field>
        </div>
        <Field
          label="知识点"
          htmlFor="mistake-point"
          aside={<span className="char-count">{draft.kp_ids.length} / {MAX_POINTS}</span>}
        >
          <div className="stack">
            {selectedPoints.length > 0 && (
              <div className="filter-chips mistake-form__chips">
                {selectedPoints.map((point) => (
                  <button
                    key={point.kp_id}
                    type="button"
                    className="filter-chip"
                    onClick={() => togglePoint(point.kp_id)}
                    title={`移除知识点：${point.kp_name}`}
                  >
                    {point.kp_name}
                    <Icon name="close" size={12} />
                  </button>
                ))}
              </div>
            )}
            <Select
              id="mistake-point"
              value=""
              onChange={(event) => {
                if (event.target.value) togglePoint(Number(event.target.value))
              }}
              disabled={pointsFull || availablePoints.length === 0}
            >
              <option value="">
                {pointsFull
                  ? '最多选择 5 个知识点'
                  : availablePoints.length
                    ? '选择已有知识点'
                    : '暂无可选知识点，可在下方新建'}
              </option>
              {availablePoints.map((point) => (
                <option key={point.kp_id} value={point.kp_id}>
                  {point.subject} · {point.kp_name}
                </option>
              ))}
            </Select>
            <div className="row mistake-form__new-point">
              <Input
                value={newSubject}
                onChange={(event) => setNewSubject(event.target.value)}
                maxLength={10}
                aria-label="新知识点学科"
                placeholder="学科"
                style={{ width: 88 }}
              />
              <Input
                value={newPoint}
                onChange={(event) => setNewPoint(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    void addPoint()
                  }
                }}
                maxLength={60}
                aria-label="新知识点名称"
                placeholder="新建知识点，例如：一元二次方程"
                style={{ flex: 1 }}
              />
              <Button
                variant="secondary"
                onClick={() => void addPoint()}
                loading={addingPoint}
                disabled={!newSubject.trim() || !newPoint.trim() || pointsFull}
              >
                添加
              </Button>
            </div>
          </div>
        </Field>
      </div>
    </Dialog>
  )
}
