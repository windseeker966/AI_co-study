export class ApiError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function errorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return fallback
}

export function isOfflineError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 502 || error.status === 504)
}

export function isModelConfigError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'E_MODEL_CONFIG'
}
