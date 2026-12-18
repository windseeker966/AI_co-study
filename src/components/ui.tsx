import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cx } from '../utils/cx'
import { Icon, type IconName } from './Icon'

/* ---------------- 按钮 ---------------- */
type ButtonVariant = 'primary' | 'secondary' | 'text' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  loading?: boolean
  loadingText?: string
  icon?: IconName
  block?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  loadingText,
  icon,
  block,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'btn',
        `btn--${variant}`,
        size === 'sm' && 'btn--sm',
        block && 'btn--block',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <>
          <span className="btn__spinner" aria-hidden="true" />
          {loadingText ?? children}
        </>
      ) : (
        <>
          {icon && <Icon name={icon} size={16} />}
          {children}
        </>
      )}
    </button>
  )
}

/* ---------------- 字段与输入 ---------------- */
interface FieldProps {
  label?: ReactNode
  htmlFor?: string
  hint?: ReactNode
  error?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}

export function Field({ label, htmlFor, hint, error, aside, children, className }: FieldProps) {
  return (
    <div className={cx('field', className)}>
      {(label || aside) && (
        <div className="field__row">
          {label && (
            <label className="field__label" htmlFor={htmlFor}>
              {label}
            </label>
          )}
          {aside}
        </div>
      )}
      {children}
      {error ? (
        <div className="field__error" role="alert">
          {error}
        </div>
      ) : hint ? (
        <div className="field__hint">{hint}</div>
      ) : null}
    </div>
  )
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, className, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      className={cx('input', invalid && 'input--invalid', className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  )
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cx('textarea', invalid && 'textarea--invalid', className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  )
})

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid, className, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cx('select', invalid && 'input--invalid', className)}
      aria-invalid={invalid || undefined}
      {...rest}
    >
      {children}
    </select>
  )
})

export function CharCount({ value, max }: { value: number; max: number }) {
  return (
    <span className={cx('char-count', value > max && 'char-count--over')}>
      {value} / {max}
    </span>
  )
}

/* ---------------- 开关 ---------------- */
interface SwitchProps {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  busy?: boolean
}

export function Switch({ checked, onChange, label, disabled, busy }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      className={cx('switch', checked && 'switch--on')}
      disabled={disabled || busy}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__thumb" />
    </button>
  )
}

/* ---------------- 徽标 ---------------- */
export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'primary' | 'outline'

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}) {
  return <span className={cx('badge', `badge--${tone}`, className)}>{children}</span>
}

/* ---------------- 统计卡 ---------------- */
export function StatCard({
  label,
  value,
  unit,
  caption,
}: {
  label: ReactNode
  value: ReactNode
  unit?: ReactNode
  caption?: ReactNode
}) {
  return (
    <div className="stat-card">
      <div className="stat-card__label">{label}</div>
      <div className="stat-card__value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {caption && <div className="stat-card__caption">{caption}</div>}
    </div>
  )
}

/* ---------------- 标签页 ---------------- */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: Array<{ key: T; label: ReactNode }>
  value: T
  onChange: (key: T) => void
  ariaLabel?: string
}) {
  return (
    <div className="tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          className={cx('tab', value === item.key && 'tab--active')}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

/* ---------------- 分段选择 ---------------- */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  disabled,
}: {
  items: Array<{ key: T; label: ReactNode }>
  value: T
  onChange: (key: T) => void
  ariaLabel?: string
  disabled?: boolean
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={cx('segmented__item', value === item.key && 'segmented__item--active')}
          aria-pressed={value === item.key}
          disabled={disabled}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

/* ---------------- 滑块 ---------------- */
export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  id,
}: {
  label: ReactNode
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  display?: ReactNode
  id?: string
}) {
  const fallbackId = useId()
  const inputId = id ?? fallbackId
  return (
    <div className="slider">
      <div className="slider__head">
        <label htmlFor={inputId} className="field__label">
          {label}
        </label>
        <span className="slider__value">{display ?? value}</span>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}

/* ---------------- 进度条 ---------------- */
export function ProgressBar({
  value,
  label,
  thin,
}: {
  value: number
  label?: string
  thin?: boolean
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div
      className={cx('progress', thin && 'progress--thin')}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-label={label}
    >
      <div className="progress__bar" style={{ width: `${clamped}%` }} />
    </div>
  )
}

/* ---------------- 空状态 / 错误 / 骨架 ---------------- */
export function EmptyState({
  title,
  hint,
  action,
  icon,
}: {
  title: ReactNode
  hint?: ReactNode
  action?: ReactNode
  icon?: IconName
}) {
  return (
    <div className="empty-state">
      {icon && <Icon name={icon} size={28} />}
      <div className="empty-state__title">{title}</div>
      {hint && <div className="empty-state__hint">{hint}</div>}
      {action}
    </div>
  )
}

export function InlineError({
  message,
  onRetry,
  retryText = '重试',
  onDismiss,
}: {
  message: ReactNode
  onRetry?: () => void
  retryText?: string
  onDismiss?: () => void
}) {
  return (
    <div className="inline-error" role="alert">
      <Icon name="help" size={16} style={{ marginTop: 2, flex: 'none' }} />
      <span style={{ flex: 1 }}>{message}</span>
      {onRetry && (
        <Button variant="text" size="sm" onClick={onRetry}>
          {retryText}
        </Button>
      )}
      {onDismiss && (
        <button type="button" className="icon-button" onClick={onDismiss} aria-label="关闭提示">
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  )
}

export function SkeletonLines({ rows = 4, width = '100%' }: { rows?: number; width?: string }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="skeleton skeleton-line"
          style={{ width: index === rows - 1 ? '62%' : width }}
        />
      ))}
    </div>
  )
}

/* ---------------- 分页 ---------------- */
export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  disabled,
}: {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
  disabled?: boolean
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="pagination">
      <span>
        第 {page} / {totalPages} 页 · 共 {total} 条
      </span>
      <div className="pagination__actions">
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          上一页
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          下一页
        </Button>
      </div>
    </div>
  )
}

/* ---------------- 可复制芯片 ---------------- */
export function CopyChip({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1200)
    } catch {
      /* 剪贴板不可用时保留原文，不打断操作 */
    }
  }
  return (
    <button
      type="button"
      className="copy-chip mono"
      onClick={copy}
      title={copied ? '已复制' : `复制：${text}`}
      aria-label={`复制公式 ${text}`}
    >
      {copied ? '已复制' : (label ?? text)}
    </button>
  )
}

/* ---------------- 折叠区 ---------------- */
export function Collapsible({
  summary,
  children,
  defaultOpen,
}: {
  summary: ReactNode
  children: ReactNode
  defaultOpen?: boolean
}) {
  return (
    <details className="collapsible" open={defaultOpen}>
      <summary>{summary}</summary>
      <div className="collapsible__body">{children}</div>
    </details>
  )
}

/* ---------------- 页面标题行 ---------------- */
export function PageHeading({
  title,
  hint,
  actions,
}: {
  title: ReactNode
  hint?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="page-heading">
      <div className="page-heading__main">
        <div className="page-heading__title">{title}</div>
        {hint && <div className="page-heading__hint">{hint}</div>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  )
}
