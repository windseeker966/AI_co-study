import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addDays,
  charLength,
  dateOnly,
  daysBetween,
  formatBytes,
  formatShortDate,
  percent,
  progressPercent,
  relativeTime,
} from './format'

describe('dateOnly', () => {
  it('字符串直接截取日期部分', () => {
    expect(dateOnly('2025-03-08T12:34:56')).toBe('2025-03-08')
  })

  it('Date 对象按本地时间补零格式化', () => {
    expect(dateOnly(new Date(2025, 0, 5))).toBe('2025-01-05')
  })
})

describe('addDays / daysBetween', () => {
  it('跨月加天数', () => {
    expect(addDays('2025-01-30', 3)).toBe('2025-02-02')
  })

  it('计算两个日期相差天数', () => {
    expect(daysBetween('2025-01-01', '2025-01-31')).toBe(30)
    expect(daysBetween('2025-01-31', '2025-01-01')).toBe(-30)
  })
})

describe('formatShortDate', () => {
  it('空值显示占位符', () => {
    expect(formatShortDate(null)).toBe('—')
  })

  it('只保留月-日', () => {
    expect(formatShortDate('2025-11-09T08:00:00')).toBe('11-09')
  })
})

describe('formatBytes', () => {
  it.each([
    [512, '512 B'],
    [2048, '2.0 KB'],
    [5 * 1024 * 1024, '5.0 MB'],
  ])('%i 字节 → %s', (input, expected) => {
    expect(formatBytes(input)).toBe(expected)
  })
})

describe('percent / progressPercent', () => {
  it('非有限数按 0 处理', () => {
    expect(percent(Number.NaN)).toBe('0%')
    expect(percent(0.1234, 1)).toBe('12.3%')
  })

  it('进度值被限制在 0~100', () => {
    expect(progressPercent(-5)).toBe(0)
    expect(progressPercent(150)).toBe(100)
    expect(progressPercent(42.6)).toBe(43)
  })
})

describe('charLength', () => {
  it('按 Unicode 字符计数（emoji 算 1 个）', () => {
    expect(charLength('你好😀')).toBe(3)
  })
})

describe('relativeTime', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('依赖当前时间的函数用假时钟测试', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2025, 5, 10, 12, 0, 0))
    expect(relativeTime(new Date(2025, 5, 10, 11, 59, 30).toISOString())).toBe('刚刚')
    expect(relativeTime(new Date(2025, 5, 10, 11, 55, 0).toISOString())).toBe('5 分钟前')
    expect(relativeTime(new Date(2025, 5, 7, 12, 0, 0).toISOString())).toBe('3 天前')
  })
})
