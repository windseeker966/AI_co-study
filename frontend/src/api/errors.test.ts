import { describe, expect, it } from 'vitest'
import { ApiError, errorMessage, isAbortError, isModelConfigError, isOfflineError } from './errors'

describe('ApiError', () => {
  it('携带错误码、文案与 HTTP 状态码', () => {
    const error = new ApiError('E_NOT_FOUND', '资源不存在', 404)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('ApiError')
    expect(error.code).toBe('E_NOT_FOUND')
    expect(error.message).toBe('资源不存在')
    expect(error.status).toBe(404)
  })
})

describe('isAbortError', () => {
  it('识别 AbortError', () => {
    expect(isAbortError(new DOMException('aborted', 'AbortError'))).toBe(true)
  })

  it('其他错误返回 false', () => {
    expect(isAbortError(new DOMException('x', 'NotFoundError'))).toBe(false)
    expect(isAbortError(new Error('AbortError'))).toBe(false)
    expect(isAbortError(null)).toBe(false)
  })
})

describe('errorMessage', () => {
  it('ApiError 使用后端文案', () => {
    expect(errorMessage(new ApiError('E', '名称不能为空', 422))).toBe('名称不能为空')
  })

  it('普通 Error 使用其 message', () => {
    expect(errorMessage(new Error('网络断开'))).toBe('网络断开')
  })

  it('无法识别的值使用默认或自定义兜底文案', () => {
    expect(errorMessage('oops')).toBe('操作失败，请稍后重试')
    expect(errorMessage(new Error(''), '上传失败')).toBe('上传失败')
    expect(errorMessage(undefined, '上传失败')).toBe('上传失败')
  })
})

describe('isOfflineError', () => {
  it.each([
    [502, true],
    [504, true],
    [500, false],
    [404, false],
  ])('状态码 %i → %s', (status, expected) => {
    expect(isOfflineError(new ApiError('E', 'x', status))).toBe(expected)
  })

  it('非 ApiError 不视为离线', () => {
    expect(isOfflineError(new Error('x'))).toBe(false)
  })
})

describe('isModelConfigError', () => {
  it('只识别模型未配置错误码', () => {
    expect(isModelConfigError(new ApiError('E_MODEL_CONFIG', '请配置对话模型或本地代理', 502))).toBe(true)
    expect(isModelConfigError(new ApiError('E_MODEL_ERROR', '模型服务暂时不可用', 502))).toBe(false)
    expect(isModelConfigError(new Error('x'))).toBe(false)
  })
})
