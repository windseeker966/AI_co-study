import { describe, expect, it } from 'vitest'
import { cx } from './cx'

describe('cx', () => {
  it('用空格拼接所有有效类名', () => {
    expect(cx('btn', 'btn--primary')).toBe('btn btn--primary')
  })

  it('过滤 false / null / undefined / 空字符串', () => {
    expect(cx('btn', false, null, undefined, '', 'active')).toBe('btn active')
  })

  it('没有有效类名时返回空字符串', () => {
    expect(cx()).toBe('')
    expect(cx(false, null)).toBe('')
  })
})
