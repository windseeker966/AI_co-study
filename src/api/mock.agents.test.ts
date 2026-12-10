import { describe, expect, it } from 'vitest'
import {
  clearProfile,
  createAgent,
  deleteAgent,
  getProfile,
  getProfileReport,
  listAgents,
  listMastery,
  listPersonas,
  patchAdaptation,
  setCurrentAgent,
  setProfileSwitch,
  updateAgent,
} from './mock'
import { db } from './mockDb'
import { settle, useMockDb } from '../test/mockHelpers'

useMockDb()

const params = (temperature: number, max_tokens: number) => ({ model_params: { temperature, max_tokens } })

describe('listPersonas / listAgents', () => {
  it('返回 5 个人设模板（副本）', async () => {
    const list = await settle(listPersonas())
    expect(list).toHaveLength(5)
    list.pop()
    expect(db().templates).toHaveLength(5)
  })

  it('只有当前智能体的 is_current 为 true', async () => {
    const { items, current_agent_id } = await settle(listAgents())
    expect(current_agent_id).toBe('agt_patient')
    expect(items.filter((agent) => agent.is_current).map((agent) => agent.agent_id)).toEqual(['agt_patient'])
  })
})

describe('createAgent 校验（等价类 + 边界值）', () => {
  const create = (patch: Record<string, unknown> = {}) =>
    settle(createAgent({ agent_name: '新助手', tpl_id: 'tpl_patient', ...patch }))

  it('名称为空或全是空格', async () => {
    await expect(create({ agent_name: '   ' })).rejects.toMatchObject({ code: 'E_VALIDATION', message: '名称不能为空' })
  })

  it('名称长度：30 字可以，31 字报错（按 Unicode 字符计数）', async () => {
    await expect(create({ agent_name: '名'.repeat(30) })).resolves.toBeTruthy()
    await expect(create({ agent_name: '😀'.repeat(31) })).rejects.toMatchObject({ message: '名称不能超过 30 字' })
  })

  it('名称与已有智能体重复', async () => {
    await expect(create({ agent_name: '耐心讲解型' })).rejects.toMatchObject({ code: 'E_CONFLICT' })
  })

  it('提示词：2000 字可以，2001 字报错', async () => {
    await expect(create({ agent_name: 'a', prompt: 'x'.repeat(2000) })).resolves.toBeTruthy()
    await expect(create({ agent_name: 'b', prompt: 'x'.repeat(2001) })).rejects.toMatchObject({
      message: '提示词不能超过 2000 字',
    })
  })

  it.each([
    [0, 256],
    [1.5, 4096],
  ])('合法边界：temperature=%f, max_tokens=%i', async (temperature, maxTokens) => {
    await expect(create(params(temperature, maxTokens))).resolves.toBeTruthy()
  })

  it.each([-0.1, 1.6])('温度越界 %f', async (temperature) => {
    await expect(create(params(temperature, 2048))).rejects.toMatchObject({ message: '温度需在 0 至 1.5 之间' })
  })

  it.each([255, 4097])('最大输出越界 %i', async (maxTokens) => {
    await expect(create(params(0.7, maxTokens))).rejects.toMatchObject({
      message: '最大输出需在 256 至 4096 之间',
    })
  })
})

describe('createAgent 正常流程', () => {
  it('未指定提示词和参数时使用模板的默认值', async () => {
    const agent = await settle(createAgent({ agent_name: ' 简洁版 ', tpl_id: 'tpl_concise' }))
    const template = db().templates.find((item) => item.tpl_id === 'tpl_concise')!
    expect(agent).toMatchObject({
      agent_name: '简洁版',
      prompt: template.prompt,
      model_params: template.model_params,
      enabled: true,
      built_in: false,
    })
    expect(db().agents[db().agents.length - 1]).toBe(agent)
  })

  it('模板不存在时使用空提示词与默认参数', async () => {
    const agent = await settle(createAgent({ agent_name: 'x', tpl_id: 'tpl_unknown' }))
    expect(agent.prompt).toBe('')
    expect(agent.model_params).toEqual({ temperature: 0.7, max_tokens: 2048 })
  })
})

describe('updateAgent', () => {
  it('允许保留自己原来的名字（不与自身冲突）', async () => {
    await expect(settle(updateAgent('agt_coach', { agent_name: '我的错题教练' }))).resolves.toBeTruthy()
  })

  it('改成其他智能体的名字时报冲突', async () => {
    await expect(settle(updateAgent('agt_coach', { agent_name: '论文阅读助手' }))).rejects.toMatchObject({
      code: 'E_CONFLICT',
    })
  })

  it('智能体不存在时报 404', async () => {
    await expect(settle(updateAgent('nope', { enabled: false }))).rejects.toMatchObject({ status: 404 })
  })

  it('停用当前智能体后，当前智能体切换为内置智能体', async () => {
    db().currentAgentId = 'agt_coach'
    await settle(updateAgent('agt_coach', { enabled: false }))
    expect(db().currentAgentId).toBe('agt_patient')
  })

  it('停用当前的内置智能体后，切换到另一个启用中的内置智能体', async () => {
    await settle(updateAgent('agt_patient', { enabled: false }))
    expect(db().currentAgentId).toBe('agt_concise')
  })

  it('回退时跳过已停用的智能体', async () => {
    db().agents.find((agent) => agent.agent_id === 'agt_concise')!.enabled = false
    await settle(updateAgent('agt_patient', { enabled: false }))
    expect(db().currentAgentId).toBe('agt_exam')
  })

  it('没有其他启用中的智能体时拒绝停用当前智能体', async () => {
    db().agents.forEach((agent) => {
      if (agent.agent_id !== 'agt_patient') agent.enabled = false
    })
    await expect(settle(updateAgent('agt_patient', { enabled: false }))).rejects.toMatchObject({
      code: 'E_CONFLICT',
      message: '至少需要保留一个启用的智能体',
    })
    expect(db().agents.find((agent) => agent.agent_id === 'agt_patient')!.enabled).toBe(true)
  })

  it('停用非当前智能体不影响当前智能体', async () => {
    await settle(updateAgent('agt_exam', { enabled: false }))
    expect(db().currentAgentId).toBe('agt_patient')
  })
})

describe('deleteAgent', () => {
  it('内置智能体不可删除', async () => {
    await expect(settle(deleteAgent('agt_patient'))).rejects.toMatchObject({ message: '内置智能体不可删除' })
  })

  it('删除当前的自定义智能体后，当前智能体回退为内置智能体', async () => {
    db().currentAgentId = 'agt_paper'
    await settle(deleteAgent('agt_paper'))
    expect(db().agents.some((agent) => agent.agent_id === 'agt_paper')).toBe(false)
    expect(db().currentAgentId).toBe('agt_patient')
  })

  it('删除当前智能体且内置智能体都已停用时，回退到启用中的自定义智能体', async () => {
    db().currentAgentId = 'agt_paper'
    db().agents.forEach((agent) => {
      if (agent.built_in) agent.enabled = false
    })
    await settle(deleteAgent('agt_paper'))
    expect(db().currentAgentId).toBe('agt_coach')
  })

  it('智能体不存在时报 404', async () => {
    await expect(settle(deleteAgent('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('setCurrentAgent', () => {
  it('切换成功并返回其配置', async () => {
    const result = await settle(setCurrentAgent('agt_exam'))
    expect(result.current_agent_id).toBe('agt_exam')
    expect(result.config.agent_name).toBe('考试冲刺型')
    expect(db().currentAgentId).toBe('agt_exam')
  })

  it('已停用的智能体不能设为当前', async () => {
    db().agents.find((agent) => agent.agent_id === 'agt_exam')!.enabled = false
    await expect(settle(setCurrentAgent('agt_exam'))).rejects.toMatchObject({ code: 'E_AGENT_DISABLED' })
  })

  it('智能体不存在时报 404', async () => {
    await expect(settle(setCurrentAgent('nope'))).rejects.toMatchObject({ status: 404 })
  })
})

describe('学习画像', () => {
  it('开启时返回完整画像', async () => {
    const profile = await settle(getProfile())
    expect(profile.enabled).toBe(true)
    expect(profile.summary).toBeTruthy()
  })

  it('关闭后只返回开关状态与切换时间', async () => {
    const result = await settle(setProfileSwitch(false))
    expect(result).toEqual({ enabled: false, switch_time: '2025-06-10T12:00:00' })
    expect(await settle(getProfile())).toEqual({ enabled: false, switch_time: '2025-06-10T12:00:00' })
  })

  it('重新开启后返回完整画像', async () => {
    await settle(setProfileSwitch(false))
    expect((await settle(setProfileSwitch(true))).summary).toBeTruthy()
  })

  it('clearProfile 清空画像、掌握度和报告', async () => {
    await settle(clearProfile())
    const state = db()
    expect(state.profile).toEqual({ enabled: false, switch_time: null })
    expect(state.mastery).toEqual([])
    expect(state.report).toMatchObject({ overall_mastery: 0, study_time: 0, weak_points: [] })
  })

  it('画像关闭时获取报告报 E_PROFILE_OFF', async () => {
    await settle(setProfileSwitch(false))
    await expect(settle(getProfileReport('30d'))).rejects.toMatchObject({ code: 'E_PROFILE_OFF' })
  })

  it('7 天报告的学习时长按 35% 折算，且不修改原始数据', async () => {
    expect((await settle(getProfileReport('7d'))).study_time).toBe(Math.round(750 * 0.35))
    expect((await settle(getProfileReport('30d'))).study_time).toBe(750)
    expect((await settle(getProfileReport('all'))).study_time).toBe(750)
    expect(db().report.study_time).toBe(750)
  })

  it('listMastery 按掌握度从低到高排序，可按学科筛选', async () => {
    const page = await settle(listMastery({}))
    const values = page.items.map((row) => row.mastery)
    expect(values).toEqual([...values].sort((a, b) => a - b))

    const subject = page.items[0].subject
    const filtered = await settle(listMastery({ subject }))
    expect(filtered.items.every((row) => row.subject === subject)).toBe(true)
  })

  it('patchAdaptation 只切换 enabled，保留其他设置', async () => {
    const result = await settle(patchAdaptation(false))
    expect(result).toEqual({
      enabled: false,
      explanation_depth: '详细',
      recommended_difficulty: 2,
      plan_load_minutes: 60,
    })
  })

  it('patchAdaptation 在没有自适应设置时使用默认值', async () => {
    delete db().profile.adaptation
    expect(await settle(patchAdaptation(true))).toMatchObject({ enabled: true, plan_load_minutes: 60 })
  })
})
