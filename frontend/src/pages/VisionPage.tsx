import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  errorMessage,
  explainVision,
  recognizeVision,
  saveVisionSession,
  uploadVisionImage,
} from '../api'
import type { Citation, Formula, Recognition, VisionUpload } from '../api'
import { Icon } from '../components/Icon'
import { InlineMath, Markdown, MathText } from '../components/Markdown'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { MistakeFormDialog } from '../components/MistakeFormDialog'
import { useToast } from '../components/Toast'
import { Button, InlineError, SkeletonLines, Textarea } from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { cx } from '../utils/cx'
import { wrapBareLatex } from '../utils/math'

const STEPS = ['上传题图', '识别题干', '生成讲解', '保存并追问']

interface LocalImage extends VisionUpload {
  name: string
  local_url: string
}

export function VisionPage() {
  const navigate = useNavigate()
  const toast = useToast()
  usePageMeta('识图问答', '上传题图 → 识别 → 讲解 → 保存并追问')

  const [image, setImage] = useState<LocalImage | null>(null)
  const [uploading, setUploading] = useState(false)
  const [recognizing, setRecognizing] = useState(false)
  const [recognized, setRecognized] = useState<Recognition | null>(null)
  const [text, setText] = useState('')
  const [formulas, setFormulas] = useState<Formula[]>([])
  const [explaining, setExplaining] = useState(false)
  const [explanation, setExplanation] = useState('')
  const [citations, setCitations] = useState<Citation[]>([])
  const [savedSession, setSavedSession] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [tab, setTab] = useState<'recognize' | 'explain'>('recognize')
  const [fitMode, setFitMode] = useState<'fit' | 'actual'>('fit')
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [citationDetail, setCitationDetail] = useState<Citation | null>(null)
  const [mistakeOpen, setMistakeOpen] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const explainRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find((entry) =>
        entry.type.startsWith('image/'),
      )
      const file = item?.getAsFile()
      if (file) {
        event.preventDefault()
        acceptFile(file)
      }
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  })

  function acceptFile(file: File) {
    if (!/^image\/(png|jpe?g)$/.test(file.type)) {
      setError('仅支持 JPG、PNG 图片')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('图片超过 10MB，请压缩后重试')
      return
    }
    if (recognized || explanation) {
      setPendingFile(file)
      return
    }
    void uploadFile(file)
  }

  async function uploadFile(file: File) {
    const localUrl = URL.createObjectURL(file)
    setError(null)
    setSaveError(null)
    setUploading(true)
    setImage({
      image_file: '',
      width: 0,
      height: 0,
      url: localUrl,
      local_url: localUrl,
      name: file.name,
    })
    setRecognized(null)
    setText('')
    setFormulas([])
    setExplanation('')
    setCitations([])
    setSavedSession(null)
    setTab('recognize')
    setFitMode('fit')
    try {
      const uploaded = await uploadVisionImage(file)
      setImage({
        ...uploaded,
        url: uploaded.url || localUrl,
        local_url: localUrl,
        name: file.name,
      })
      await runRecognition(uploaded.image_file)
    } catch (uploadError) {
      setError(errorMessage(uploadError))
    } finally {
      setUploading(false)
    }
  }

  async function runRecognition(imageFile: string) {
    setRecognizing(true)
    setError(null)
    try {
      const result = await recognizeVision(imageFile)
      setRecognized(result)
      setText(result.text)
      setFormulas(result.formulas)
      setExplanation('')
      setCitations([])
      setSavedSession(null)
    } catch (recognitionError) {
      setError(
        errorMessage(
          recognitionError,
          '未识别到文字，请重拍或手动输入题干',
        ),
      )
    } finally {
      setRecognizing(false)
    }
  }

  async function runExplain() {
    if (!image?.image_file) return
    if (!text.trim()) {
      setError('请先确认或填写题干')
      return
    }
    setExplaining(true)
    setError(null)
    try {
      const result = await explainVision({
        image_file: image.image_file,
        recognized_text: text,
        formulas,
      })
      setExplanation(result.explanation)
      setCitations(result.citations)
      setSavedSession(null)
      setTab('explain')
      window.setTimeout(() => explainRef.current?.scrollIntoView({ block: 'nearest' }), 0)
    } catch (explainError) {
      setError(errorMessage(explainError, '讲解生成失败，题干与公式已保留，可重试'))
    } finally {
      setExplaining(false)
    }
  }

  async function saveAndFollow() {
    if (savedSession) {
      navigate(`/chat?session=${savedSession}`)
      return
    }
    if (!image?.image_file || !explanation) return
    setSaving(true)
    setSaveError(null)
    try {
      const result = await saveVisionSession({
        image_file: image.image_file,
        recognized_text: text,
        explanation,
        citations,
      })
      setSavedSession(result.session_id)
      toast.show('识图会话已保存')
      navigate(`/chat?session=${result.session_id}`)
    } catch (saveException) {
      setSaveError(errorMessage(saveException, '保存失败，当前识别与讲解已保留，可重试'))
    } finally {
      setSaving(false)
    }
  }

  function updateText(value: string) {
    setText(value)
    if (explanation) {
      setExplanation('')
      setCitations([])
    }
    if (savedSession) setSavedSession(null)
  }

  function mutateFormulas(updater: (previous: Formula[]) => Formula[]) {
    setFormulas(updater)
    if (explanation) {
      setExplanation('')
      setCitations([])
    }
    if (savedSession) setSavedSession(null)
  }

  function updateFormula(index: number, latex: string) {
    mutateFormulas((previous) =>
      previous.map((formula, formulaIndex) =>
        formulaIndex === index ? { ...formula, latex } : formula,
      ),
    )
  }

  const currentStep = explanation || savedSession ? 4 : recognized ? 3 : image ? 2 : 1
  const allDone = Boolean(savedSession)

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    const file = event.dataTransfer.files?.[0]
    if (file) acceptFile(file)
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) acceptFile(file)
  }

  return (
    <div className="page-stack vision-page">
      <ol className="stepbar" aria-label="识图步骤">
        {STEPS.map((label, index) => {
          const number = index + 1
          const state = allDone
            ? 'done'
            : number < currentStep
              ? 'done'
              : number === currentStep
                ? 'active'
                : 'pending'
          return (
            <li key={label} className={cx('step', `step--${state}`)}>
              <span className="step__num">{state === 'done' ? <Icon name="check" size={14} /> : number}</span>
              <span className="step__label">{label}</span>
              {index < STEPS.length - 1 && <span className="step__line" aria-hidden="true" />}
            </li>
          )
        })}
      </ol>

      <div className="vision-layout">
        <section className="card vision-image">
          <div className="card__header">
            <span className="card__title">题图</span>
            <div className="row" style={{ marginLeft: 'auto' }}>
              {image && (
                <>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setFitMode((mode) => (mode === 'fit' ? 'actual' : 'fit'))}
                  >
                    {fitMode === 'fit' ? '适应窗口' : '1:1 查看'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    替换
                  </button>
                </>
              )}
            </div>
          </div>
          <div className={cx('vision-image__body', image && fitMode === 'actual' && 'is-actual')}>
            {image ? (
              <img
                src={image.url}
                alt={`${image.name} 题图预览`}
                className="vision-image__preview"
              />
            ) : (
              <div
                className={cx('upload-zone', uploading && 'is-busy')}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    fileInputRef.current?.click()
                  }
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={onDrop}
              >
                <span className="upload-zone__icon">
                  <Icon name="upload" size={24} />
                </span>
                <div className="upload-zone__title">拖入 JPG / PNG，或点击选择</div>
                <div className="upload-zone__hint">单张不超过 10MB；长边压缩到 2048 像素</div>
                <Button
                  variant="secondary"
                  onClick={(event) => {
                    event.stopPropagation()
                    fileInputRef.current?.click()
                  }}
                >
                  选择文件
                </Button>
              </div>
            )}
            {uploading && (
              <div className="vision-image__mask" role="status">
                正在上传并处理图片…
              </div>
            )}
          </div>
          <div className="vision-image__footer">
            支持 Ctrl+V / ⌘V 粘贴截图；上传后可缩放查看。
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="visually-hidden"
            onChange={onFileChange}
            aria-label="选择题图"
          />
        </section>

        <section className="card vision-detail">
          <div className="vision-tabs" role="tablist" aria-label="识别与讲解">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'recognize'}
              className={cx('tab', tab === 'recognize' && 'tab--active')}
              onClick={() => setTab('recognize')}
            >
              识别结果
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'explain'}
              className={cx('tab', tab === 'explain' && 'tab--active')}
              onClick={() => {
                setTab('explain')
                explainRef.current?.scrollIntoView({ block: 'nearest' })
              }}
            >
              讲解
            </button>
          </div>

          <div className="vision-detail__body">
            {error && <InlineError message={error} onDismiss={() => setError(null)} />}

            {!image ? (
              <div className="vision-placeholder">
                <Icon name="image" size={28} />
                <div>先上传题图，识别结果会显示在这里。</div>
              </div>
            ) : recognizing ? (
              <div className="vision-loading" role="status">
                <div className="aux">正在识别题干与公式…</div>
                <SkeletonLines rows={4} />
              </div>
            ) : (
              <>
                <h2 className="vision-section-title">题干</h2>
                <Textarea
                  value={text}
                  onChange={(event) => updateText(event.target.value)}
                  placeholder="识别出的题干文字，可直接修改…"
                  rows={4}
                  aria-label="题干文字"
                />
                {text.trim() && (
                  <div className="vision-text-preview">
                    <div className="vision-preview-label aux">题干预览</div>
                    <MathText>{text}</MathText>
                  </div>
                )}

                <div className="vision-formulas">
                  <div className="field__row">
                    <h2 className="vision-section-title">公式</h2>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => mutateFormulas((previous) => [...previous, { latex: '', confidence: 0 }])}
                    >
                      <Icon name="plus" size={14} />
                      添加公式
                    </button>
                  </div>
                  {formulas.length === 0 ? (
                    <div className="aux">未识别到公式。</div>
                  ) : (
                    <div className="formula-list">
                      {formulas.map((formula, index) => (
                        <div className="formula-chip" key={index}>
                          <div className="formula-chip__preview">
                            {formula.latex.trim() ? (
                              <InlineMath latex={formula.latex} />
                            ) : (
                              <span className="aux">公式预览</span>
                            )}
                          </div>
                          <div className="formula-chip__edit">
                            <input
                              className="formula-chip__input mono"
                              value={formula.latex}
                              onChange={(event) => updateFormula(index, event.target.value)}
                              aria-label={`公式 ${index + 1}`}
                              spellCheck={false}
                            />
                            <span className="formula-chip__confidence">
                              {(formula.confidence * 100).toFixed(0)}%
                            </span>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`删除公式 ${index + 1}`}
                              onClick={() => mutateFormulas((previous) => previous.filter((_, i) => i !== index))}
                            >
                              <Icon name="close" size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="vision-recognize-row">
                  <span className="aux">
                    识别置信度 <span className="num">{recognized?.confidence.toFixed(2) ?? '—'}</span>
                  </span>
                  <div className="row" style={{ marginLeft: 'auto' }}>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (image?.image_file) void runRecognition(image.image_file)
                      }}
                      disabled={recognizing || !image?.image_file}
                    >
                      重新识别
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => void runExplain()}
                      loading={explaining}
                      loadingText="生成中…"
                      disabled={!text.trim()}
                    >
                      生成讲解
                    </Button>
                  </div>
                </div>

                <hr className="divider" />

                <div ref={explainRef} className="vision-explanation">
                  <h2 className="vision-section-title">讲解</h2>
                  {explaining ? (
                    <div className="vision-loading" role="status">
                      <div className="aux">正在组织题意、思路、步骤与易错点…</div>
                      <SkeletonLines rows={4} />
                    </div>
                  ) : explanation ? (
                    <>
                      <ExplanationBody text={explanation} />
                      {citations.length > 0 && (
                        <div className="msg__citations" style={{ marginTop: 10 }}>
                          {citations.map((citation) => (
                            <button
                              key={citation.ref_no}
                              type="button"
                              className="cite-ref"
                              onClick={() => setCitationDetail(citation)}
                            >
                              [{citation.ref_no}]
                            </button>
                          ))}
                          <span className="cite-summary">
                            {citations[0].doc_name}
                            {citations[0].page_no ? ` · 第 ${citations[0].page_no} 页` : ''}
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="aux">
                      生成讲解后，将按题意、思路、步骤、易错点分节展示；命中知识库时附引用。
                    </div>
                  )}
                </div>

                {saveError && <InlineError message={saveError} />}

                <div className="vision-actions">
                  <Button
                    variant="secondary"
                    onClick={() => setMistakeOpen(true)}
                    disabled={!text.trim() || !image?.image_file}
                    title="把识别出的题目和题图收录到错题本"
                  >
                    加入错题
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void runExplain()}
                    disabled={!explanation || explaining}
                    loading={explaining}
                    loadingText="生成中…"
                  >
                    重新生成
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void saveAndFollow()}
                    loading={saving}
                    loadingText="保存中…"
                    disabled={!explanation}
                  >
                    {savedSession ? '已保存' : '保存并追问'}
                  </Button>
                </div>
                <div className="vision-note">保存后进入对话页，以本题文字为上下文继续追问。</div>
              </>
            )}
          </div>
        </section>
      </div>

      <MistakeFormDialog
        open={mistakeOpen}
        initial={{
          question_text: text.trim(),
          right_answer: explanation || null,
          question_image: image?.image_file ?? null,
        }}
        sourceLabel={
          explanation
            ? '来自识图结果：题干为识别文字，标准答案预填为讲解内容，可按需修改。'
            : '来自识图结果：题干为识别文字，可补充标准答案以便重做判分。'
        }
        onClose={() => setMistakeOpen(false)}
        onSaved={(_mistake, action) => {
          setMistakeOpen(false)
          toast.show(action === 'merged' ? '已合并到已有错题' : '已加入错题本')
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingFile)}
        title="替换题图"
        confirmText="替换"
        onClose={() => setPendingFile(null)}
        onConfirm={() => {
          const file = pendingFile
          setPendingFile(null)
          if (file) void uploadFile(file)
        }}
      >
        替换图片会清空已识别题干、公式与讲解，需要重新识别。
      </ConfirmDialog>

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
    </div>
  )
}

export function normalizeExplanation(text: string): string {
  return wrapBareLatex(
    text
      .replace(/\r\n/g, '\n')
      .replace(/\n+(?=\s*(?:#{1,6}\s|\*\*[^*\n]+\*\*\s*[：:]))/g, '\n\n'),
  )
}

export function ExplanationBody({ text }: { text: string }) {
  return (
    <div className="vision-explanation__text">
      <Markdown>{normalizeExplanation(text)}</Markdown>
    </div>
  )
}
