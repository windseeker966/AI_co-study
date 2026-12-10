import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Icon } from './Icon'

interface ToastApi {
  show: (message: string) => void
}

const ToastContext = createContext<ToastApi>({ show: () => undefined })

export function useToast(): ToastApi {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<number>()

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current)
    setMessage(null)
  }, [])

  const show = useCallback((next: string) => {
    window.clearTimeout(timer.current)
    setMessage(next)
    timer.current = window.setTimeout(() => setMessage(null), 3000)
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {message && (
        <div className="toast" role="status" aria-live="polite">
          <Icon name="check" size={16} style={{ color: 'var(--success)' }} />
          <span style={{ flex: 1 }}>{message}</span>
          <button type="button" onClick={dismiss} aria-label="关闭提示">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  )
}
