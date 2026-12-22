export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function dateOnly(input: Date | string): string {
  if (typeof input === 'string') return input.slice(0, 10)
  return `${input.getFullYear()}-${pad2(input.getMonth() + 1)}-${pad2(input.getDate())}`
}

export function localDateTime(input: Date = new Date()): string {
  return `${dateOnly(input)}T${pad2(input.getHours())}:${pad2(input.getMinutes())}:${pad2(
    input.getSeconds(),
  )}`
}

export function todayStr(): string {
  return dateOnly(new Date())
}

export function addDays(base: Date | string, days: number): string {
  const date = typeof base === 'string' ? new Date(`${base}T00:00:00`) : new Date(base)
  date.setDate(date.getDate() + days)
  return dateOnly(date)
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${dateOnly(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatShortDate(value?: string | null): string {
  if (!value) return '—'
  const date = value.slice(0, 10).split('-')
  if (date.length !== 3) return value
  return `${date[1]}-${date[2]}`
}

export function relativeTime(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day && date.getDate() === now.getDate()) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  }
  if (diff < 2 * day) return '昨天'
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function percent(value: number, digits = 0): string {
  const safe = Number.isFinite(value) ? value : 0
  return `${(safe * 100).toFixed(digits)}%`
}

/** 语音条文案：ASR 未返回置信度时不显示百分比。 */
export function voiceSummary(confidence?: number | null): string {
  if (confidence == null) return '已转写语音'
  return `已转写语音（置信度 ${(confidence * 100).toFixed(0)}%）`
}

export function progressPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function uid(prefix: string): string {
  const hex = Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${prefix}_${hex}`
}

export function charLength(value: string): number {
  return Array.from(value).length
}

export function daysBetween(start: string, end: string): number {
  const a = new Date(`${start.slice(0, 10)}T00:00:00`).getTime()
  const b = new Date(`${end.slice(0, 10)}T00:00:00`).getTime()
  return Math.round((b - a) / (24 * 60 * 60 * 1000))
}
