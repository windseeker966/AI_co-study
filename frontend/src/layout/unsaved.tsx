import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'

interface UnsavedApi {
  register: (guard: (() => boolean) | null) => void
  canLeave: () => boolean
}

const UnsavedContext = createContext<UnsavedApi>({
  register: () => undefined,
  canLeave: () => true,
})

export function UnsavedProvider({ children }: { children: ReactNode }) {
  const guardRef = useRef<(() => boolean) | null>(null)
  const api = useMemo<UnsavedApi>(
    () => ({
      register: (guard) => {
        guardRef.current = guard
      },
      canLeave: () => (guardRef.current ? guardRef.current() : true),
    }),
    [],
  )
  return <UnsavedContext.Provider value={api}>{children}</UnsavedContext.Provider>
}

/** 页面登记未保存守卫：dirty 为 true 时阻止切换页面。 */
export function useUnsavedGuard(dirty: boolean) {
  const { register } = useContext(UnsavedContext)
  useEffect(() => {
    register(dirty ? () => false : null)
    return () => register(null)
  }, [dirty, register])
}

export function useUnsavedCheck(): UnsavedApi {
  return useContext(UnsavedContext)
}
