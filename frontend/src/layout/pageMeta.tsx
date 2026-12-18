import { createContext, useContext, useEffect, type ReactNode } from 'react'

export interface PageMeta {
  title: string
  context?: string
}

const PageMetaContext = createContext<(meta: PageMeta) => void>(() => undefined)

export function PageMetaProvider({
  setMeta,
  children,
}: {
  setMeta: (meta: PageMeta) => void
  children: ReactNode
}) {
  return <PageMetaContext.Provider value={setMeta}>{children}</PageMetaContext.Provider>
}

export function usePageMeta(title: string, context?: string): void {
  const setMeta = useContext(PageMetaContext)
  useEffect(() => {
    setMeta({ title, context })
  }, [setMeta, title, context])
}
