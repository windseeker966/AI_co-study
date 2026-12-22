import { describe, expect, it } from 'vitest'
import { phaseTitle } from './PlansPage'

describe('phaseTitle', () => {
  it('AI 计划阶段名追加“阶段”', () => {
    expect(phaseTitle('基础')).toBe('基础阶段')
  })

  it('已以“阶段”结尾的名称不重复拼接', () => {
    expect(phaseTitle('默认阶段')).toBe('默认阶段')
  })
})
