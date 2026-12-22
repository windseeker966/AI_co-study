import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../components/Icon'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { Button } from '../components/ui'
import { PageMetaProvider, usePageMeta, type PageMeta } from './pageMeta'
import { UnsavedProvider, useUnsavedCheck } from './unsaved'
import { currentModelStatus, getHealth } from '../api'

interface NavEntry {
  path: string
  label: string
  icon: IconName
  title: string
  context: string
}

const NAV: NavEntry[] = [
  { path: '/chat', label: '对话', icon: 'chat', title: '对话', context: '文字与识图会话' },
  { path: '/vision', label: '识图', icon: 'image', title: '识图问答', context: '上传题图 → 识别 → 讲解 → 保存并追问' },
  { path: '/library', label: '知识库', icon: 'book', title: '知识库', context: '上传、查看解析状态、预览文本块' },
  { path: '/agents', label: '智能体', icon: 'bot', title: '智能体', context: '人格模板 + 提示词 + 模型参数' },
  { path: '/profile', label: '学情画像', icon: 'chart', title: '学情画像', context: '画像授权、报告与知识点掌握度' },
  { path: '/mistakes', label: '错题本', icon: 'list', title: '错题本', context: '按学科、知识点与掌握状态筛选' },
  { path: '/plans', label: '学习计划', icon: 'calendar', title: '学习计划', context: '目标、阶段、任务与打卡' },
]

const MODEL_LABEL = {
  ok: '可用',
  degraded: '降级',
  offline: '不可用',
} as const

export function AppShell() {
  return (
    <UnsavedProvider>
      <Shell />
    </UnsavedProvider>
  )
}

function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const unsaved = useUnsavedCheck()
  const entry = NAV.find((item) => location.pathname.startsWith(item.path))
  const [meta, setMeta] = useState<PageMeta>({
    title: entry?.title ?? 'AI 智能学习助手',
    context: entry?.context,
  })
  const [helpOpen, setHelpOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [pendingPath, setPendingPath] = useState('/chat')
  const [modelStatus, setModelStatus] = useState<'ok' | 'degraded' | 'offline'>(() =>
    currentModelStatus(),
  )

  useEffect(() => {
    let cancelled = false
    getHealth()
      .then((health) => {
        if (!cancelled && health.model_status) setModelStatus(health.model_status)
      })
      .catch(() => {
        if (!cancelled) setModelStatus('offline')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const next = NAV.find((item) => location.pathname.startsWith(item.path))
    setMeta({ title: next?.title ?? '页面不存在', context: next?.context })
  }, [location.pathname])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return
      }
      const match = /^Digit([1-7])$/.exec(event.code)
      if (!match) return
      const item = NAV[Number(match[1]) - 1]
      if (item) {
        event.preventDefault()
        if (!unsaved.canLeave()) {
          setPendingPath(item.path)
          setLeaveOpen(true)
          return
        }
        navigate(item.path)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate, unsaved])

  const flush = location.pathname.startsWith('/chat')

  return (
    <PageMetaProvider setMeta={setMeta}>
      <div className="resize-hint" role="status">
        窗口宽度不足 1024px，请放大浏览器窗口以获得完整桌面布局。
      </div>
      <div className="shell">
        <aside className="sidebar" aria-label="主导航">
          <div className="sidebar__brand">
            <span className="sidebar__logo" aria-hidden="true">
              <Icon name="book" size={19} />
            </span>
            <div>
              <div className="sidebar__product">AI 学习助手</div>
              <div className="sidebar__tagline">本机学习档案</div>
            </div>
          </div>
          <div className="sidebar__divider" />
          <nav className="sidebar__nav">
            {NAV.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => `nav-item${isActive ? ' nav-item--active' : ''}`}
                onClick={(event) => {
                  if (unsaved.canLeave()) return
                  event.preventDefault()
                  setPendingPath(item.path)
                  setLeaveOpen(true)
                }}
              >
                <span className="nav-item__icon">
                  <Icon name={item.icon} size={19} />
                </span>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar__footer">
            <div className="sidebar__footer-row">
              <Icon name="user" size={16} />
              单用户
            </div>
            <div>数据仅存本机</div>
            <div>第 4 组 · 2026.11</div>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="topbar__title-wrap">
              <h1 className="topbar__title">{meta.title}</h1>
              {meta.context && <div className="topbar__context">{meta.context}</div>}
            </div>
            <div className="topbar__actions">
              <Button variant="text" onClick={() => setHelpOpen(true)} aria-haspopup="dialog">
                <Icon name="help" size={16} />
                帮助
              </Button>
              <span className="topbar__divider" aria-hidden="true" />
              <span
                className={`model-status${
                  modelStatus === 'degraded'
                    ? ' model-status--degraded'
                    : modelStatus === 'offline'
                      ? ' model-status--offline'
                      : ''
                }`}
                title={
                  modelStatus === 'ok'
                    ? '模型服务正常'
                    : modelStatus === 'degraded'
                      ? '模型服务异常，部分功能降级'
                      : '模型服务未配置或不可用'
                }
              >
                <span className="model-status__dot" aria-hidden="true" />
                模型：{MODEL_LABEL[modelStatus]}
              </span>
            </div>
          </header>

          <main className={`content${flush ? ' content--flush' : ''}`}>
            {flush ? <Outlet /> : (
              <div className="content__inner">
                <Outlet />
              </div>
            )}
          </main>
        </div>
      </div>

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ConfirmDialog
        open={leaveOpen}
        title="有未保存的修改"
        confirmText="放弃修改并离开"
        onClose={() => setLeaveOpen(false)}
        onConfirm={() => {
          setLeaveOpen(false)
          navigate(pendingPath)
        }}
      >
        当前页面有未保存的修改，离开后这些内容将丢失。
      </ConfirmDialog>
    </PageMetaProvider>
  )
}

function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      title="帮助与快捷键"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose} autoFocus>
          知道了
        </Button>
      }
    >
      <dl className="help-list">
        <div>
          <dt>页面切换</dt>
          <dd>
            <span className="kbd">Alt</span> + <span className="kbd">1</span> 至{' '}
            <span className="kbd">7</span> 依次进入对话、识图、知识库、智能体、学情画像、错题本、学习计划；macOS 使用
            Option + 数字；输入框内不响应。
          </dd>
        </div>
        <div>
          <dt>对话输入</dt>
          <dd>
            <span className="kbd">Enter</span> 发送，<span className="kbd">Shift</span> +{' '}
            <span className="kbd">Enter</span> 换行；中文输入法组合期间不会发送。
          </dd>
        </div>
        <div>
          <dt>对话框与抽屉</dt>
          <dd>
            <span className="kbd">Esc</span> 关闭；焦点会回到触发按钮。
          </dd>
        </div>
        <div>
          <dt>数据与隐私</dt>
          <dd>系统单机运行，会话、资料、错题与计划只保存在本机，不设登录与云同步。</dd>
        </div>
      </dl>
    </Dialog>
  )
}

/** 页面可通过该 hook 更新顶栏标题与上下文。 */
export { usePageMeta }
