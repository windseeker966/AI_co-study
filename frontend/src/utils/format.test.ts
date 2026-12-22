import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addDays,
  charLength,
  dateOnly,
  daysBetween,
  formatBytes,
  formatDateTime,
  formatShortDate,
  localDateTime,
  pad2,
  percent,
  progressPercent,
  relativeTime,
  todayStr,
  uid,
  voiceSummary,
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

  it('覆盖各个时间区间分支', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2025, 5, 10, 12, 0, 0))
    // 同一天、超过 1 小时 → 显示时:分
    expect(relativeTime(new Date(2025, 5, 10, 8, 5, 0).toISOString())).toBe('08:05')
    // 不足 24 小时但跨天 → 昨天
    expect(relativeTime(new Date(2025, 5, 9, 20, 0, 0).toISOString())).toBe('昨天')
    // 超过 7 天 → 月-日
    expect(relativeTime(new Date(2025, 4, 1, 12, 0, 0).toISOString())).toBe('05-01')
  })

  it('边界值：恰好 1 分钟、恰好 7 天', () => {
    vi.useFakeTimers()
    const now = new Date(2025, 5, 10, 12, 0, 0)
    vi.setSystemTime(now)
    expect(relativeTime(new Date(now.getTime() - 60 * 1000).toISOString())).toBe('1 分钟前')
    expect(relativeTime(new Date(now.getTime() - 7 * 86400000).toISOString())).toBe('06-03')
  })

  it('空值返回空串，非法日期原样返回', () => {
    expect(relativeTime(null)).toBe('')
    expect(relativeTime('')).toBe('')
    expect(relativeTime('not-a-date')).toBe('not-a-date')
  })
})

describe('pad2', () => {
  it('一位数补零，两位数不变', () => {
    expect(pad2(0)).toBe('00')
    expect(pad2(9)).toBe('09')
    expect(pad2(10)).toBe('10')
  })
})

describe('localDateTime / todayStr', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('输出本地时间 YYYY-MM-DDTHH:mm:ss', () => {
    expect(localDateTime(new Date(2025, 0, 2, 3, 4, 5))).toBe('2025-01-02T03:04:05')
  })

  it('不传参数时使用当前时间', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2025, 11, 31, 23, 59, 59))
    expect(localDateTime()).toBe('2025-12-31T23:59:59')
    expect(todayStr()).toBe('2025-12-31')
  })
})

describe('addDays（补充）', () => {
  it('支持 Date 输入且不修改原对象', () => {
    const base = new Date(2024, 1, 28)
    expect(addDays(base, 1)).toBe('2024-02-29') // 闰年
    expect(base.getDate()).toBe(28)
  })

  it('支持负数天数与跨年', () => {
    expect(addDays('2025-01-01', -1)).toBe('2024-12-31')
  })
})

describe('formatDateTime', () => {
  it('格式化为 YYYY-MM-DD HH:mm', () => {
    expect(formatDateTime('2025-03-08T09:07:00')).toBe('2025-03-08 09:07')
  })

  it('空值显示占位符，非法值原样返回', () => {
    expect(formatDateTime(undefined)).toBe('—')
    expect(formatDateTime('abc')).toBe('abc')
  })
})

describe('formatShortDate（补充）', () => {
  it('不是 YYYY-MM-DD 格式时原样返回', () => {
    expect(formatShortDate('2025/03/08')).toBe('2025/03/08')
  })
})

describe('formatBytes 边界值', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1024 * 1024 - 1, '1024.0 KB'],
    [1024 * 1024, '1.0 MB'],
  ])('%i 字节 → %s', (input, expected) => {
    expect(formatBytes(input)).toBe(expected)
  })
})

describe('percent / progressPercent 边界值', () => {
  it('Infinity 按 0 处理', () => {
    expect(percent(Number.POSITIVE_INFINITY)).toBe('0%')
  })

  it.each([
    [0, 0],
    [100, 100],
    [99.5, 100],
    [-0.4, 0],
  ])('progressPercent(%f) → %i', (input, expected) => {
    expect(progressPercent(input)).toBe(expected)
  })
})

describe('uid', () => {
  it('格式为 前缀_8 位十六进制', () => {
    expect(uid('msg')).toMatch(/^msg_[0-9a-f]{8}$/)
  })

  it('多次生成互不相同', () => {
    const ids = new Set(Array.from({ length: 200 }, () => uid('x')))
    expect(ids.size).toBe(200)
  })
})

describe('daysBetween（补充）', () => {
  it('忽略时间部分，同一天为 0', () => {
    expect(daysBetween('2025-01-01T23:00:00', '2025-01-01T01:00:00')).toBe(0)
  })
})

describe('voiceSummary', () => {
  it('置信度缺失或为 null 时不显示百分比', () => {
    expect(voiceSummary(null)).toBe('已转写语音')
    expect(voiceSummary(undefined)).toBe('已转写语音')
  })

  it('置信度为数字时显示百分比', () => {
    expect(voiceSummary(0.92)).toBe('已转写语音（置信度 92%）')
    expect(voiceSummary(0)).toBe('已转写语音（置信度 0%）')
  })
})
