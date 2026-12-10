import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  createAgent,
  deleteAgent,
  errorMessage,
  listAgents,
  listPersonas,
  setCurrentAgent,
  updateAgent,
} from '../api'
import type { Agent, PersonaTemplate } from '../api'
import { Icon } from '../components/Icon'
import { ConfirmDialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  CharCount,
  EmptyState,
  Field,
  InlineError,
  Input,
  SkeletonLines,
  SliderRow,
  Switch,
  Textarea,
} from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'
import { useUnsavedGuard } from '../layout/unsaved'
import { cx } from '../utils/cx'
import { charLength } from '../utils/format'

interface Draft {
  agent_id: string | null
  agent_name: string
  tpl_id: string
  prompt: string
  temperature: number
  max_tokens: number
  enabled: boolean
  built_in: boolean
}

function toDraft(agent: Agent): Draft {
  return {
    agent_id: agent.agent_id,
    agent_name: agent.agent_name,
    tpl_id: agent.tpl_id,
    prompt: agent.prompt,
    temperature: agent.model_params.temperature,
    max_tokens: agent.model_params.max_tokens,
    enabled: agent.enabled,
    built_in: agent.built_in,
  }
}

export function AgentsPage() {
  const navigate = useNavigate()
  const toast = useToast()
  usePageMeta('智能体', '人格模板 + 提示词 + 模型参数')

  const [agents, setAgents] = useState<Agent[]>([])
  const [templates, setTemplates] = useState<PersonaTemplate[]>([])
  const [currentId, setCurrentId] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [original, setOriginal] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [pendingAgent, setPendingAgent] = useState<Agent | null>(null)
  const [pendingNew, setPendingNew] = useState(false)
  const [pendingTemplate, setPendingTemplate] = useState<PersonaTemplate | null>(null)
  const [settingCurrent, setSettingCurrent] = useState(false)

  const dirty = useMemo(
    () => Boolean(draft && JSON.stringify(draft) !== JSON.stringify(original)),
    [draft, original],
  )
  useUnsavedGuard(dirty)

  useEffect(() => {
    if (!dirty) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [agentList, templateList] = await Promise.all([listAgents(), listPersonas()])
      setAgents(agentList.items)
      setCurrentId(agentList.current_agent_id)
      setTemplates(templateList)
      const param = new URLSearchParams(window.location.search).get('agent')
      const target =
        agentList.items.find((agent) => agent.agent_id === param) ??
        agentList.items.find((agent) => agent.agent_id === agentList.current_agent_id) ??
        agentList.items[0]
      if (target) {
        setSelectedId(target.agent_id)
        setDraft(toDraft(target))
        setOriginal(toDraft(target))
      }
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const currentAgent = agents.find((agent) => agent.agent_id === selectedId)
  const selectedTemplate = templates.find((template) => template.tpl_id === draft?.tpl_id)
  const isNew = draft?.agent_id === null

  const nameError = useMemo(() => {
    if (!draft) return ''
    const name = draft.agent_name.trim()
    if (!name) return '名称不能为空'
    if (charLength(name) > 30) return '名称不能超过 30 字'
    if (
      agents.some(
        (agent) => agent.agent_name === name && agent.agent_id !== draft.agent_id,
      )
    ) {
      return '已存在同名智能体'
    }
    return ''
  }, [draft, agents])

  const promptError = useMemo(() => {
    if (!draft) return ''
    return charLength(draft.prompt) > 2000 ? '提示词不能超过 2000 字' : ''
  }, [draft])

  const paramsError = useMemo(() => {
    if (!draft) return ''
    if (draft.temperature < 0 || draft.temperature > 1.5) return '温度需在 0 至 1.5 之间'
    if (draft.max_tokens < 256 || draft.max_tokens > 4096) return '最大输出需在 256 至 4096 之间'
    return ''
  }, [draft])

  const canSave = Boolean(draft) && !nameError && !promptError && !paramsError && !saving

  function applyAgent(agent: Agent) {
    setSelectedId(agent.agent_id)
    setDraft(toDraft(agent))
    setOriginal(toDraft(agent))
    setServerError(null)
    navigate(`/agents?agent=${agent.agent_id}`, { replace: true })
  }

  function chooseAgent(agent: Agent) {
    if (agent.agent_id === selectedId && !isNew) return
    if (dirty) {
      setPendingAgent(agent)
      return
    }
    applyAgent(agent)
  }

  function startNew() {
    if (dirty) {
      setPendingNew(true)
      return
    }
    const template = templates[0]
    if (!template) return
    const next: Draft = {
      agent_id: null,
      agent_name: '',
      tpl_id: template.tpl_id,
      prompt: template.prompt,
      temperature: 0.7,
      max_tokens: 2048,
      enabled: true,
      built_in: false,
    }
    setSelectedId(null)
    setDraft(next)
    setOriginal(next)
    setServerError(null)
    navigate('/agents', { replace: true })
  }

  function resetDraft() {
    if (!draft) return
    if (draft.agent_id === null) {
      const fallback =
        agents.find((agent) => agent.agent_id === currentId) ?? agents[0]
      if (fallback) applyAgent(fallback)
      return
    }
    const source = agents.find((agent) => agent.agent_id === draft.agent_id)
    if (source) {
      setDraft(toDraft(source))
      setOriginal(toDraft(source))
      setServerError(null)
    }
  }

  function chooseTemplate(template: PersonaTemplate) {
    if (!draft || template.tpl_id === draft.tpl_id) return
    const currentTemplate = templates.find((item) => item.tpl_id === draft.tpl_id)
    const promptModified = Boolean(currentTemplate && draft.prompt !== currentTemplate.prompt)
    if (promptModified) {
      setPendingTemplate(template)
      return
    }
    setDraft({ ...draft, tpl_id: template.tpl_id, prompt: template.prompt })
  }

  function applyTemplate() {
    if (!pendingTemplate || !draft) return
    setDraft({ ...draft, tpl_id: pendingTemplate.tpl_id, prompt: pendingTemplate.prompt })
    setPendingTemplate(null)
  }

  async function save() {
    if (!draft || !canSave) return
    setSaving(true)
    setServerError(null)
    const payload = {
      agent_name: draft.agent_name.trim(),
      tpl_id: draft.tpl_id,
      prompt: draft.prompt,
      model_params: { temperature: draft.temperature, max_tokens: draft.max_tokens },
    }
    try {
      if (draft.agent_id) {
        const updated = await updateAgent(draft.agent_id, { ...payload, enabled: draft.enabled })
        const refreshed = await listAgents()
        setAgents(refreshed.items)
        setCurrentId(refreshed.current_agent_id)
        setSelectedId(updated.agent_id)
        setDraft(toDraft(updated))
        setOriginal(toDraft(updated))
        toast.show('智能体已保存')
      } else {
        let created = await createAgent(payload)
        if (!draft.enabled) {
          created = await updateAgent(created.agent_id, { enabled: false })
        }
        const refreshed = await listAgents()
        setAgents(refreshed.items)
        setCurrentId(refreshed.current_agent_id)
        setSelectedId(created.agent_id)
        setDraft(toDraft(created))
        setOriginal(toDraft(created))
        navigate(`/agents?agent=${created.agent_id}`, { replace: true })
        toast.show('智能体已创建')
      }
    } catch (error) {
      setServerError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function makeCurrent() {
    if (!draft?.agent_id || !draft.enabled) return
    setSettingCurrent(true)
    try {
      await setCurrentAgent(draft.agent_id)
      setCurrentId(draft.agent_id)
      setAgents((previous) =>
        previous.map((agent) => ({ ...agent, is_current: agent.agent_id === draft.agent_id })),
      )
      toast.show('已设为当前智能体')
    } catch (error) {
      setServerError(errorMessage(error))
    } finally {
      setSettingCurrent(false)
    }
  }

  async function confirmDelete() {
    if (!draft?.agent_id) return
    setDeleting(true)
    try {
      await deleteAgent(draft.agent_id)
      const refreshed = await listAgents()
      setAgents(refreshed.items)
      setCurrentId(refreshed.current_agent_id)
      setDeleteOpen(false)
      const fallback =
        refreshed.items.find((agent) => agent.agent_id === refreshed.current_agent_id) ??
        refreshed.items[0]
      if (fallback) applyAgent(fallback)
      toast.show('智能体已删除')
    } catch (error) {
      toast.show(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="page-stack agents-page">
      <div className="agents-layout">
        <section className="card agents-list-card" aria-label="智能体列表">
          <div className="chat-pane__header">
            <span className="chat-pane__title">智能体</span>
            <Button variant="secondary" size="sm" onClick={startNew}>
              新建
            </Button>
          </div>
          <div className="agents-list">
            {loading ? (
              <div style={{ padding: 12 }}>
                <SkeletonLines rows={5} />
              </div>
            ) : loadError ? (
              <div style={{ padding: 12 }}>
                <InlineError message={loadError} onRetry={() => void load()} />
              </div>
            ) : agents.length === 0 ? (
              <EmptyState title="还没有智能体" hint="点击“新建”创建第一个智能体。" />
            ) : (
              agents.map((agent) => {
                const active = agent.agent_id === selectedId && !isNew
                return (
                  <button
                    key={agent.agent_id}
                    type="button"
                    className={cx(
                      'agent-item',
                      active && 'is-active',
                      !agent.enabled && 'is-disabled',
                    )}
                    onClick={() => chooseAgent(agent)}
                  >
                    <span className="agent-item__name">{agent.agent_name}</span>
                    <span className="agent-item__badges">
                      <Badge tone="outline">{agent.built_in ? '内置' : '自建'}</Badge>
                      {agent.agent_id === currentId && <Badge tone="primary">当前</Badge>}
                      {!agent.enabled && <Badge tone="warning">已停用</Badge>}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </section>

        <section className="card agents-editor" aria-label="编辑智能体">
          <div className="chat-pane__header">
            <span className="chat-pane__title">{isNew ? '新建智能体' : '编辑智能体'}</span>
            {!isNew && currentAgent && (
              <span className="aux">{currentAgent.is_current ? '当前生效' : '未设为当前'}</span>
            )}
          </div>
          {draft ? (
            <>
              <div className="agents-editor__body">
                {serverError && <InlineError message={serverError} onDismiss={() => setServerError(null)} />}
                <Field label="名称" htmlFor="agent-name" error={nameError}>
                  <Input
                    id="agent-name"
                    value={draft.agent_name}
                    onChange={(event) => setDraft({ ...draft, agent_name: event.target.value })}
                    placeholder="例如：我的错题教练"
                    invalid={Boolean(nameError)}
                    maxLength={30}
                    style={{ width: 320, maxWidth: '100%' }}
                  />
                </Field>

                <div className="agents-field">
                  <div className="field__label">人格模板</div>
                  <div className="template-grid" role="radiogroup" aria-label="人格模板">
                    {templates.map((template) => (
                      <button
                        key={template.tpl_id}
                        type="button"
                        role="radio"
                        aria-checked={draft.tpl_id === template.tpl_id}
                        className={cx(
                          'template-card',
                          draft.tpl_id === template.tpl_id && 'is-selected',
                        )}
                        onClick={() => chooseTemplate(template)}
                      >
                        {template.tpl_name}
                      </button>
                    ))}
                  </div>
                </div>

                <Field
                  label="提示词"
                  htmlFor="agent-prompt"
                  error={promptError}
                  aside={<CharCount value={charLength(draft.prompt)} max={2000} />}
                >
                  <Textarea
                    id="agent-prompt"
                    value={draft.prompt}
                    onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                    rows={6}
                    invalid={Boolean(promptError)}
                    placeholder="描述智能体的讲解方式、语气与边界。"
                  />
                </Field>

                <div className="agent-params">
                  <SliderRow
                    label="温度"
                    value={draft.temperature}
                    min={0}
                    max={1.5}
                    step={0.1}
                    onChange={(value) => setDraft({ ...draft, temperature: value })}
                    display={draft.temperature.toFixed(1)}
                  />
                  <SliderRow
                    label="最大输出"
                    value={draft.max_tokens}
                    min={256}
                    max={4096}
                    step={128}
                    onChange={(value) => setDraft({ ...draft, max_tokens: value })}
                    display={`${draft.max_tokens} tokens`}
                  />
                </div>
                {paramsError && <div className="field__error">{paramsError}</div>}

                <div className="agent-enable-row">
                  <span className="field__label">启用</span>
                  <Switch
                    checked={draft.enabled}
                    onChange={(next) => setDraft({ ...draft, enabled: next })}
                    label="启用智能体"
                  />
                  <span className="aux">停用后不可切换到该智能体</span>
                </div>

                <div className="agents-footnote">
                  内置智能体不可删除；删除当前智能体会自动切回默认智能体。切换只影响后续回答，历史消息保留原 agent_id。
                </div>
              </div>

              <div className="agents-editor__footer">
                <div className="row">
                  {!isNew && !draft.built_in && (
                    <Button
                      variant="text"
                      className="text-button--danger"
                      onClick={() => setDeleteOpen(true)}
                      disabled={saving}
                    >
                      删除智能体
                    </Button>
                  )}
                  {!isNew && !currentAgent?.is_current && (
                    <Button
                      variant="secondary"
                      onClick={() => void makeCurrent()}
                      loading={settingCurrent}
                      loadingText="切换中…"
                      disabled={!draft.enabled || saving}
                      title={!draft.enabled ? '停用的智能体不可设为当前' : undefined}
                    >
                      设为当前
                    </Button>
                  )}
                </div>
                <div className="row">
                  <Button variant="secondary" onClick={resetDraft} disabled={saving}>
                    取消
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void save()}
                    loading={saving}
                    loadingText="保存中…"
                    disabled={!canSave}
                  >
                    保存
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="agents-editor__body">
              {loading ? <SkeletonLines rows={8} /> : <EmptyState title="请选择或新建智能体" />}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingAgent) || pendingNew}
        title="有未保存的修改"
        confirmText="放弃修改"
        onClose={() => {
          setPendingAgent(null)
          setPendingNew(false)
        }}
        onConfirm={() => {
          const target = pendingAgent
          setPendingAgent(null)
          const wasNew = pendingNew
          setPendingNew(false)
          if (target) {
            applyAgent(target)
          } else if (wasNew) {
            const template = templates[0]
            if (!template) return
            const next: Draft = {
              agent_id: null,
              agent_name: '',
              tpl_id: template.tpl_id,
              prompt: template.prompt,
              temperature: 0.7,
              max_tokens: 2048,
              enabled: true,
              built_in: false,
            }
            setSelectedId(null)
            setDraft(next)
            setOriginal(next)
            setServerError(null)
            navigate('/agents', { replace: true })
          }
        }}
      >
        当前编辑内容尚未保存，切换后将丢失这些修改。
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(pendingTemplate)}
        title="切换人格模板"
        confirmText="切换模板"
        onClose={() => setPendingTemplate(null)}
        onConfirm={applyTemplate}
      >
        切换模板会用“{pendingTemplate?.tpl_name}”的预设提示词替换当前提示词，你已经修改的内容将不会保留。
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        title="删除智能体"
        danger
        confirmText="删除"
        loading={deleting}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      >
        删除“<strong>{draft?.agent_name}</strong>”后无法恢复。若它是当前智能体，会自动切回默认智能体；历史消息保留原 agent_id。
      </ConfirmDialog>

      {selectedTemplate && !dirty && (
        <span className="visually-hidden" aria-live="polite">
          当前模板：{selectedTemplate.tpl_name}
        </span>
      )}
    </div>
  )
}
